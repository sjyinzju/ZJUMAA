import { createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { formatVolunteerCode, normalizeVolunteerCode, registrationChoiceFields,
  type Account, type Member, type RegistrationChoiceField, type Role, type VolunteerCodeSummary } from '../shared/workbench.ts'
import { pagesOrigin, secureCookie, sessionSecret } from './config.ts'
import { allocateUid, pool, transaction, type Connection } from './db.ts'
import { duplicate, HttpError, label, password } from './http.ts'
import { hasRosterMember, lockMemberRoster } from './roster.ts'

const deriveKey = promisify(scrypt) as (password: string, salt: Buffer, length: number, options: { N: number; r: number; p: number; maxmem: number }) => Promise<Buffer>
const scryptParameters = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }
const lifetime = 30 * 24 * 60 * 60
const siteCookie = {
  name: secureCookie ? '__Host-zjumaa' : 'zjumaa_session',
  options: { path: '/', secure: secureCookie, httpOnly: true, sameSite: 'lax' },
} as const
const pagesCookie = {
  name: '__Host-zjumaa-pages',
  options: { ...siteCookie.options, secure: true, sameSite: 'none', partitioned: true },
} as const
const rate = { config: { rateLimit: { max: 8, timeWindow: '1 minute' } } }

function sessionCookie(request: FastifyRequest) {
  return pagesOrigin && request.headers.origin === pagesOrigin ? pagesCookie : siteCookie
}

interface ActiveAccount extends Account { id: string; memberId: string | null }

declare module 'fastify' {
  interface FastifyRequest { account: ActiveAccount | null }
}

interface AccountRow {
  id: string
  member_id: string | null
  uid: string | null
  display_name: string
  role: Role
  state: string
  password_hash: string | null
  enabled: boolean | null
  member: Member | null
}

type StaffIdentity = [name: string, department: string, cohort: string, role: Member['role']]
type CodeMember = Pick<Member, 'uid' | 'name' | 'department' | 'cohort' | 'role'>
const codeAlphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
const codePattern = new RegExp(`^[${codeAlphabet}]{16}$`)

const accountFields = `u.id, u.member_id, coalesce(m.uid,u.visitor_uid) AS uid,
    coalesce(m.name,u.username,u.display_name) AS display_name, coalesce(m.role,u.registration_role) AS role,
    u.state, u.password_hash, m.enabled,
    CASE WHEN m.id IS NOT NULL THEN jsonb_build_object('uid',m.uid,'name',m.name,'department',m.department,
      'cohort',m.cohort,'status',m.status,'role',m.role,'enabled',m.enabled,'examiner',m.examiner,'assessmentGroup',m.assessment_group) END AS member`

export async function hashPassword(value: string) {
  const salt = randomBytes(16)
  const key = await deriveKey(value, salt, 64, scryptParameters)
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`
}

async function checksPassword(value: string, stored: string | null) {
  if (!stored) return false
  const [, salt, hash] = stored.split('$')
  const key = await deriveKey(value, Buffer.from(salt, 'base64url'), 64, scryptParameters)
  return timingSafeEqual(key, Buffer.from(hash, 'base64url'))
}

function tokenHash(token: string) {
  if (!sessionSecret || sessionSecret.length < 32) throw new Error('SESSION_SECRET must have at least 32 characters')
  return createHmac('sha256', sessionSecret).update(token).digest('hex')
}

const volunteerCodeHash = (code: string) => tokenHash(`volunteer:${code}`)
const recoveryHash = (code: string) => tokenHash(`recovery:${code}`)

function accountView(row: AccountRow): ActiveAccount {
  return { id: row.id, memberId: row.member_id, uid: row.uid!, name: row.display_name, role: row.role, member: row.member }
}

function publicAccount(account: ActiveAccount | null): Account | null {
  if (!account) return null
  const { uid, name, role, member } = account
  return { uid, name, role, member }
}

async function matchingMember(db: Connection, identity: StaffIdentity, code: string | undefined) {
  if (!code) {
    await lockMemberRoster(db)
    const [name, department, cohort] = identity
    if (await hasRosterMember(db,name,[department,cohort])) throw new HttpError(400, '已有成员请填写个人志愿码')
    return null
  }

  const digest = volunteerCodeHash(code)
  const { rows: [member] } = await db.query<{ id: string; uid: string }>(`
    SELECT m.id,m.uid FROM member_invitations i JOIN members m ON m.id=i.member_id
    WHERE m.name=$1 AND m.department=$2 AND m.cohort=$3 AND m.role=$4 AND m.enabled AND i.token_hash=$5 FOR UPDATE OF m`, [...identity,digest])
  if (member) {
    const consumed = await db.query(`DELETE FROM member_invitations WHERE member_id=$1 AND token_hash=$2 AND expires_at>statement_timestamp()
      AND NOT EXISTS (SELECT 1 FROM users WHERE member_id=$1)`, [member.id,digest])
    if (consumed.rowCount) return member
  }
  throw new HttpError(403, '志愿码无效、已使用，或与注册信息不匹配')
}

export async function activatePendingAccount(db: Connection, accountId: string, memberId: string) {
  const updated = await db.query("UPDATE users SET member_id=$1,state='active' WHERE id=$2 AND state='pending' AND member_id IS NULL", [memberId,accountId])
  if (!updated.rowCount) throw new HttpError(409, '这条注册申请已更新')
}

async function startSession(request: FastifyRequest, reply: FastifyReply, account: AccountRow) {
  const token = randomBytes(32).toString('base64url')
  const active = await transaction(async (db) => {
    const memberId = account.member_id
    if (memberId) {
      const member = await db.query('SELECT id FROM members WHERE id=$1 AND enabled AND role=$2 FOR SHARE', [memberId, account.role])
      if (!member.rowCount) throw new HttpError(403, '账号权限已更新，请重新登录')
    }
    const { rows: [user] } = await db.query<AccountRow>(`SELECT ${accountFields} FROM users u LEFT JOIN members m ON m.id=u.member_id
      WHERE u.id=$1 AND u.password_hash=$2 AND u.state='active' AND u.member_id IS NOT DISTINCT FROM $3 FOR UPDATE OF u`,
    [account.id, account.password_hash, memberId])
    if (!user) throw new HttpError(401, '账号已更新，请重新登录')
    await db.query("INSERT INTO sessions (token_hash,user_id,expires_at) VALUES ($1,$2,now() + interval '30 days')", [tokenHash(token), account.id])
    return user
  })
  const { name, options } = sessionCookie(request)
  reply.setCookie(name, token, { ...options, maxAge: lifetime })
  return active
}

async function session(request: FastifyRequest, reply: FastifyReply) {
  const { name, options } = sessionCookie(request)
  const token = request.cookies[name]
  if (!token) return null
  const digest = tokenHash(token)
  const { rows: [row] } = await pool.query<AccountRow & { renew: boolean }>(`
    SELECT ${accountFields}, s.expires_at < now() + interval '29 days' AS renew
    FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN members m ON m.id=u.member_id
    WHERE s.token_hash=$1 AND s.expires_at > now() AND u.state='active' AND m.enabled IS DISTINCT FROM false`, [digest])
  if (!row) {
    reply.clearCookie(name, options)
    return null
  }
  if (row.renew) {
    await pool.query("UPDATE sessions SET expires_at=now() + interval '30 days' WHERE token_hash=$1", [digest])
    reply.setCookie(name, token, { ...options, maxAge: lifetime })
  }
  return accountView(row)
}

export async function requireAccount(request: FastifyRequest, reply: FastifyReply) {
  request.account = await session(request, reply)
  if (!request.account) throw new HttpError(401, '请先登录', 'login_required')
}

export async function requireStaff(request: FastifyRequest, reply: FastifyReply) {
  await requireAccount(request, reply)
  if (!request.account?.memberId) throw new HttpError(403, '此栏目面向志愿者')
}

export async function requireExaminer(request: FastifyRequest, reply: FastifyReply) {
  await requireStaff(request,reply)
  if (!request.account?.member?.examiner) throw new HttpError(403,'此操作需要考核者权限')
}

export async function requireAdmin(request: FastifyRequest, reply: FastifyReply) {
  await requireAccount(request, reply)
  if (request.account?.role !== 'admin') throw new HttpError(403, '此操作需要管理员权限')
}

export async function issueVolunteerCodes(db: Connection, uids: string[], mode: 'batch' | 'reset' | 'recovery') {
  const recovery = mode === 'recovery'
  const { rows: locked } = await db.query<{ id: string }>('SELECT id FROM members WHERE uid=ANY($1::text[]) ORDER BY id FOR UPDATE', [uids])
  // Read account bindings and code state after the member locks have been acquired.
  const { rows: members } = await db.query<CodeMember & { id: string; enabled: boolean; bound: boolean; valid: boolean }>(`
    SELECT m.id,m.uid,m.name,m.department,m.cohort,m.role,m.enabled,
      EXISTS (SELECT 1 FROM users u WHERE u.member_id=m.id) AS bound,
      EXISTS (SELECT 1 FROM member_invitations i WHERE i.member_id=m.id AND i.expires_at>statement_timestamp()) AS valid
    FROM members m WHERE m.id=ANY($1::bigint[]) ORDER BY m.uid`, [locked.map(({ id }) => id)])
  const summary: VolunteerCodeSummary = { generated:0, registered:0, existing:0 }
  const issued: (CodeMember & { code: string })[] = []
  const ids: string[] = []
  const hashes: string[] = []
  for (const { id, enabled, bound, valid, ...member } of members) {
    if (bound !== recovery) {
      summary.registered++
      continue
    }
    if (!enabled) continue
    if (valid && mode === 'batch') {
      summary.existing++
      continue
    }
    const code = Array.from({ length:16 }, () => codeAlphabet[randomInt(codeAlphabet.length)]).join('')
    ids.push(id)
    hashes.push(recovery ? recoveryHash(code) : volunteerCodeHash(code))
    issued.push({ ...member, code:formatVolunteerCode(code) })
  }
  summary.generated = issued.length
  if (issued.length) await db.query(`INSERT INTO member_invitations(member_id,token_hash,expires_at)
    SELECT member_id,token_hash,statement_timestamp() + $3::interval FROM unnest($1::bigint[],$2::text[]) AS codes(member_id,token_hash)
    ON CONFLICT (member_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at`, [ids,hashes,recovery ? '30 minutes' : '30 days'])
  return { issued, summary }
}

const requiredCode = z.string().trim().max(19).transform(normalizeVolunteerCode)
  .refine(code => codePattern.test(code), '请填写 16 位志愿码')
const volunteerCode = z.union([z.string().trim().length(0),requiredCode]).optional()
const staffFields = { name: label(80), department: label(80), cohort: label(80), password, volunteerCode }
const registration = z.discriminatedUnion('role', [
  z.object({ role: z.literal('visitor'), username: label(48), password }),
  z.object({ role: z.literal('volunteer'), ...staffFields }),
  z.object({ role: z.literal('admin'), ...staffFields }),
])
const login = z.object({ identifier: label(80), password })
const optionOrder = new Intl.Collator('zh-CN', { numeric: true }).compare

export function authRoutes(app: FastifyInstance) {
  app.get('/session', async (request, reply) => ({ account: publicAccount(await session(request, reply)) }))

  app.get('/registration-options', async () => {
    const fields = registrationChoiceFields.map(({ name }) => name)
    const { rows } = await pool.query<{ field: RegistrationChoiceField; value: string }>(`
      SELECT field,value FROM registration_options WHERE field=ANY($1::text[])`, [fields])
    const choices: Record<string, string[]> = Object.fromEntries(fields.map((field) => [field, []]))
    for (const { field, value } of rows) choices[field].push(value)
    for (const options of Object.values(choices)) options.sort(optionOrder)
    return choices
  })

  app.post('/register', rate, async (request, reply) => {
    const data = registration.parse(request.body)
    const hash = await hashPassword(data.password)
    if (data.role === 'visitor') {
      try {
        const uid = await transaction(async (db) => {
          const uid = await allocateUid(db, 'visitor')
          await db.query(`INSERT INTO users (display_name,username,password_hash,state,visitor_uid)
            VALUES ($1,$1,$2,'active',$3)`, [data.username, hash, uid])
          return uid
        })
        return reply.code(201).send({ state: 'active', uid })
      } catch (error) {
        if (duplicate(error)) throw new HttpError(409, '这个用户名已被使用')
        throw error
      }
    }

    const result = await transaction(async (db) => {
      const identity: StaffIdentity = [data.name, data.department, data.cohort, data.role]
      const match = await matchingMember(db, identity, data.volunteerCode)
      const { rows: [previous] } = await db.query(`SELECT id,password_hash FROM users WHERE display_name=$1 AND requested_department=$2
        AND requested_cohort=$3 AND registration_role=$4 AND state='pending' AND member_id IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE`, identity)
      const same = previous && await checksPassword(data.password, previous.password_hash)
      if (match && same) await activatePendingAccount(db,previous.id,match.id)
      else if (!same) await db.query(`INSERT INTO users(display_name,requested_department,requested_cohort,registration_role,password_hash,state,member_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7)`, [...identity,hash,match ? 'active' : 'pending',match?.id ?? null])
      return match ? { state:'active', uid:match.uid } : { state:'pending' }
    })
    return reply.code(201).send(result)
  })

  app.post('/recover-password', rate, async request => {
    const input = z.object({ name:label(80), volunteerCode:requiredCode, password }).parse(request.body)
    return transaction(async db => {
      const { rows:[account] } = await db.query(`SELECT u.id,m.uid,m.id AS member_id FROM members m
        JOIN users u ON u.member_id=m.id JOIN member_invitations i ON i.member_id=m.id
        WHERE m.name=$1 AND m.enabled AND u.state='active' AND i.token_hash=$2
          AND i.expires_at>statement_timestamp() FOR UPDATE OF m,u,i`,[input.name,recoveryHash(input.volunteerCode)])
      if (!account) throw new HttpError(400,'姓名与志愿码不匹配，或志愿码已失效')
      await db.query('UPDATE users SET password_hash=$1 WHERE id=$2',[await hashPassword(input.password),account.id])
      await revokePasswordAccess(db,account.id,account.member_id)
      return { uid:account.uid }
    })
  })

  app.post('/login', rate, async (request, reply) => {
    const data = login.parse(request.body)
    const { rows } = await pool.query<AccountRow & { matched_uid: boolean }>(`
      SELECT ${accountFields},
        coalesce(m.uid,u.visitor_uid) IS NOT DISTINCT FROM $1 AS matched_uid
      FROM users u LEFT JOIN members m ON m.id=u.member_id
      WHERE u.password_hash IS NOT NULL AND (m.uid=$1 OR u.visitor_uid=$1 OR lower(u.username)=lower($1)
        OR (u.registration_role IN ('volunteer','admin') AND coalesce(m.name,u.display_name)=$1))
      ORDER BY matched_uid DESC, (u.state='active' AND m.enabled IS DISTINCT FROM false) DESC,
        (u.state='pending') DESC, u.id DESC LIMIT 2`, [data.identifier])
    let [row, other] = rows
    if (!row) throw new HttpError(404, '账号尚未注册，请先注册', 'unregistered')
    if (!row.matched_uid && row.state === 'active' && row.enabled !== false && other?.state === 'active' && other.enabled !== false) {
      throw new HttpError(400, '有同名账号，请使用六位 UID 登录')
    }
    if (!await checksPassword(data.password, row.password_hash)) {
      if (row.matched_uid || other?.state !== 'pending' || !await checksPassword(data.password, other.password_hash)) {
        throw new HttpError(401, '账号或密码有误')
      }
      row = other
    }
    if (row.state === 'disabled' || row.enabled === false) throw new HttpError(403, '账号已停用')
    if (row.state === 'rejected') throw new HttpError(403, '注册申请未通过，可以重新注册')
    if (row.state === 'pending') throw new HttpError(403, '暂未审核通过', 'pending')
    const active = await startSession(request, reply, row)
    return { account: publicAccount(accountView(active)) }
  })

  app.post('/logout', async (request, reply) => {
    const { name, options } = sessionCookie(request)
    const token = request.cookies[name]
    if (token) await pool.query('DELETE FROM sessions WHERE token_hash=$1', [tokenHash(token)])
    reply.clearCookie(name, options)
    return { ok: true }
  })

  app.patch('/account', { preHandler: requireAccount, ...rate }, async (request, reply) => {
    const account = request.account!
    const changes = z.object({ currentPassword: password, newPassword: password.optional(), username: label(48).optional() })
      .refine((data) => data.newPassword || data.username).parse(request.body)
    if (changes.username && account.role !== 'visitor') throw new HttpError(403, '人员姓名由团队管理')
    const { rows: [previous] } = await pool.query('SELECT password_hash FROM users WHERE id=$1', [account.id])
    if (!await checksPassword(changes.currentPassword, previous.password_hash)) throw new HttpError(401, '当前密码有误')
    const next = changes.newPassword ? await hashPassword(changes.newPassword) : previous.password_hash
    try {
      await transaction(async (db) => {
        const updated = await db.query(`UPDATE users SET username=coalesce($1,username), password_hash=$2
          WHERE id=$3 AND password_hash=$4`, [changes.username ?? null, next, account.id, previous.password_hash])
        if (!updated.rowCount) throw new HttpError(409, '账号已更新，请重新登录')
        if (changes.newPassword) await revokePasswordAccess(db,account.id,account.memberId)
      })
    } catch (error) {
      if (duplicate(error)) throw new HttpError(409, '这个用户名已被使用')
      throw error
    }
    if (changes.newPassword) {
      const { name, options } = sessionCookie(request)
      reply.clearCookie(name, options)
    }
    return { loginAgain: Boolean(changes.newPassword) }
  })
}

async function revokePasswordAccess(db: Connection, userId: string, memberId: string | null) {
  if (memberId) await db.query('DELETE FROM member_invitations WHERE member_id=$1',[memberId])
  await db.query('DELETE FROM sessions WHERE user_id=$1',[userId])
}
