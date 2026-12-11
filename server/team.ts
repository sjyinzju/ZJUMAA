import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { memberStatuses, type Member, type PendingAccount, type RosterIssue } from '../shared/workbench.ts'
import { activityHistory, activitySummary } from './activities.ts'
import { issueInvitation, requireAdmin } from './auth.ts'
import { allowRosterImport } from './config.ts'
import { pool, transaction } from './db.ts'
import { HttpError, id, label, memberUid } from './http.ts'
import { addMember, importRoster, readRoster } from './roster.ts'

const memberInput = z.object({ name: label(80), department: label(80), cohort: label(80),
  status: z.enum(memberStatuses), role: z.enum(['volunteer', 'admin']), enabled: z.boolean().default(true) })
const displayedMember = `m.uid,m.name,m.department,m.cohort,m.status,m.role,m.enabled,
  EXISTS(SELECT 1 FROM users WHERE member_id=m.id) AS bound`

export function teamRoutes(app: FastifyInstance) {
  const admin = { preHandler: requireAdmin }
  app.get('/team', admin, async () => {
    const [members,pending,issues,summary] = await Promise.all([
      pool.query<Member>(`SELECT ${displayedMember} FROM members m ORDER BY uid`),
      pool.query<PendingAccount>(`SELECT id,display_name AS name,requested_department AS department,requested_cohort AS cohort,
        registration_role AS role FROM users WHERE state='pending' AND registration_role IN ('volunteer','admin') AND password_hash IS NOT NULL ORDER BY id DESC`),
      pool.query<RosterIssue>('SELECT fingerprint,reason,source_data AS source FROM roster_issues WHERE resolved_at IS NULL ORDER BY fingerprint'),
      activitySummary(),
    ])
    return { members: members.rows, pending: pending.rows, issues: issues.rows, summary, allowImport: allowRosterImport }
  })

  app.post('/team/members', admin, async (request, reply) => {
    const data = memberInput.parse(request.body)
    const { uid } = await transaction((db) => addMember(db, data))
    return reply.code(201).send({ uid })
  })

  app.get<{ Params: { uid: string } }>('/team/members/:uid', admin, async (request) => {
    const { rows: [row] } = await pool.query<Member & { id: string }>(`SELECT ${displayedMember},m.id FROM members m WHERE m.uid=$1`, [memberUid.parse(request.params.uid)])
    if (!row) throw new HttpError(404, '没有找到这位成员')
    const { id, ...member } = row
    return { member, history: await activityHistory(id) }
  })

  app.put<{ Params: { uid: string } }>('/team/members/:uid', admin, async (request) => {
    const uid = memberUid.parse(request.params.uid)
    const data = memberInput.parse(request.body)
    if (request.account!.uid === uid && (!data.enabled || data.role !== 'admin')) throw new HttpError(409, '请由另一位管理员修改你的权限')
    await transaction(async (db) => {
      const { rows: [old] } = await db.query('SELECT id,role,enabled FROM members WHERE uid=$1 FOR UPDATE', [uid])
      if (!old) throw new HttpError(404, '没有找到这位成员')
      await db.query('UPDATE members SET name=$2,department=$3,cohort=$4,status=$5,role=$6,enabled=$7 WHERE uid=$1',
        [uid,data.name,data.department,data.cohort,data.status,data.role,data.enabled])
      if (!data.enabled || data.role !== old.role) {
        await db.query('DELETE FROM sessions USING users WHERE sessions.user_id=users.id AND users.member_id=$1', [old.id])
        await db.query('DELETE FROM member_invitations WHERE member_id=$1', [old.id])
      }
    })
    return { ok: true }
  })

  app.post<{ Params: { uid: string } }>('/team/members/:uid/invitation', admin, (request) => issueInvitation(memberUid.parse(request.params.uid)))

  app.post<{ Params: { id: string } }>('/team/pending/:id/approve', admin, async (request) => {
    const accountId = id.parse(request.params.id)
    const { uid } = z.object({ uid: memberUid }).parse(request.body)
    await transaction(async (db) => {
      const { rows: [member] } = await db.query('SELECT id,role,enabled FROM members WHERE uid=$1 FOR UPDATE', [uid])
      if (!member?.enabled) throw new HttpError(404, '请选择在队成员')
      const { rows: [pending] } = await db.query(`SELECT registration_role FROM users WHERE id=$1 AND state='pending'
        AND registration_role IN ('volunteer','admin') AND password_hash IS NOT NULL FOR UPDATE`, [accountId])
      if (!pending) throw new HttpError(404, '没有找到待审核账号')
      if (pending.registration_role === 'admin' && member.role !== 'admin') throw new HttpError(403, '这位成员未获管理员预授权')
      if ((await db.query('SELECT 1 FROM users WHERE member_id=$1', [member.id])).rowCount) throw new HttpError(409, '这位成员已经绑定账号')
      await db.query("UPDATE users SET member_id=$1,state='active' WHERE id=$2", [member.id, accountId])
      await db.query('DELETE FROM member_invitations WHERE member_id=$1', [member.id])
    })
    return { uid }
  })

  app.post('/team/roster', admin, async (request) => {
    if (!allowRosterImport) throw new HttpError(403, '此服务器的名单导入尚未启用')
    const part = await request.file({ limits: { fileSize: 2 * 1024 * 1024 } })
    if (!part || !part.filename.toLowerCase().endsWith('.xlsx')) throw new HttpError(400, '请选择 .xlsx 名单')
    const bytes = await part.toBuffer()
    let workbook: Awaited<ReturnType<typeof readRoster>>
    try { workbook = await readRoster(bytes) }
    catch (error) {
      if (error instanceof HttpError) throw error
      throw new HttpError(400, '无法读取这个 Excel 文件')
    }
    return importRoster(workbook)
  })

  app.post<{ Params: { key: string } }>('/team/roster/issues/:key/resolve', admin, async (request) => {
    const key = z.string().regex(/^[\da-f]{64}$/).parse(request.params.key)
    await pool.query('UPDATE roster_issues SET resolved_at=now() WHERE fingerprint=$1', [key])
    return { ok: true }
  })
}
