import type { FastifyInstance, FastifyReply } from 'fastify'
import writeXlsxFile from 'write-excel-file/node'
import { z } from 'zod'
import { assessmentGroups, canApplyMemberAction, memberActions, memberStatuses, roleName, volunteerCodeSummaryHeader,
  type Member, type RegistrationApplication, type RosterIssue } from '../shared/workbench.ts'
import { activityHistory, activitySummary } from './activities.ts'
import { activatePendingAccount, issueVolunteerCodes, requireAdmin } from './auth.ts'
import { allowRosterImport } from './config.ts'
import { pool, transaction, type Connection } from './db.ts'
import { HttpError, id, label, memberUid } from './http.ts'
import { addMember, hasRosterMember, importRoster, lockMemberRoster, readRoster } from './roster.ts'

const memberInput = z.object({ name: label(80), department: label(80), cohort: label(80),
  status: z.enum(memberStatuses), role: z.enum(['volunteer', 'admin']).optional(), enabled: z.boolean().default(true) })
const batchInput = z.object({ uids: z.array(memberUid).min(1), action: z.enum([...memberActions, 'organization']),
  department: label(80).optional(), cohort: label(80).optional() })
  .refine(({ action, department, cohort }) => action !== 'organization' || department || cohort, '请填写新的部门或批次')
const assignments = { formalize: "status='formal'", promote: "role='admin'", remove: 'enabled=false,removed_at=now()' }
const displayedMember = `m.uid,m.name,m.department,m.cohort,m.status,m.role,m.enabled,m.examiner,m.assessment_group AS "assessmentGroup",
  EXISTS(SELECT 1 FROM users WHERE member_id=m.id) AS bound`
const applicant = `member_id IS NULL AND registration_role IN ('volunteer','admin') AND password_hash IS NOT NULL`

async function revokeMemberAccess(db: Connection, memberIds: string[]) {
  await db.query('DELETE FROM sessions USING users WHERE sessions.user_id=users.id AND users.member_id=ANY($1::bigint[])', [memberIds])
  await db.query('DELETE FROM member_invitations WHERE member_id=ANY($1::bigint[])', [memberIds])
}

async function exportVolunteerCodes(reply: FastifyReply, uids: string[], reset = false) {
  const { summary, file } = await transaction(async (db) => {
    const { issued, summary } = await issueVolunteerCodes(db,uids,reset ? 'reset' : 'batch')
    if (!issued.length) {
      if (reset) throw new HttpError(409, '只有未绑定账号的在队成员可以重新生成志愿码')
      return { summary, file:null }
    }
    const rows = [['UID','姓名','部门','批次','角色','志愿码'],
      ...issued.map(({ uid, name, department, cohort, role, code }) => [uid,name,department,cohort,roleName[role],code])]
    const file = await writeXlsxFile(rows.map((row) => row.map((value) => ({ type:String, value }))), {
      sheet:'志愿码', columns:[12,18,24,24,14,25].map((width) => ({ width })),
    }).toBuffer()
    return { summary, file }
  })

  reply.header(volunteerCodeSummaryHeader, JSON.stringify(summary))
  if (!file) return reply.code(204).send()
  const filename = reset ? `volunteer-code-${uids[0]}.xlsx` : 'volunteer-codes.xlsx'
  return reply.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .header('Content-Disposition', `attachment; filename="${filename}"`).send(file)
}

export function teamRoutes(app: FastifyInstance) {
  const admin = { preHandler: requireAdmin }
  app.get('/team', admin, async () => {
    const [members,applications,issues,summary] = await Promise.all([
      pool.query<Member>(`SELECT ${displayedMember} FROM members m WHERE m.removed_at IS NULL ORDER BY uid`),
      pool.query<RegistrationApplication>(`SELECT id,display_name AS name,requested_department AS department,requested_cohort AS cohort,
        registration_role AS role,state,created_at AS "createdAt" FROM users
        WHERE ${applicant} AND state IN ('pending','rejected') ORDER BY created_at DESC,id DESC`),
      pool.query<RosterIssue>('SELECT fingerprint,reason,source_data AS source FROM roster_issues WHERE resolved_at IS NULL ORDER BY fingerprint'),
      activitySummary(),
    ])
    return { members: members.rows, pending: applications.rows.filter(({ state }) => state === 'pending'),
      rejected: applications.rows.filter(({ state }) => state === 'rejected'), issues: issues.rows, summary, allowImport: allowRosterImport }
  })

  app.post('/team/members', admin, async (request, reply) => {
    const data = memberInput.parse(request.body)
    if (data.role === 'admin') throw new HttpError(409, '请先添加志愿者，再设为管理员')
    const { uid } = await transaction((db) => addMember(db, { ...data, role:'volunteer' }))
    return reply.code(201).send({ uid })
  })

  app.post('/team/members/actions', admin, async (request) => {
    const { uids, action, department, cohort } = batchInput.parse(request.body)
    const selected = [...new Set(uids)]
    await transaction(async (db) => {
      const { rows } = await db.query<Pick<Member, 'status' | 'role' | 'enabled'> & { id: string }>(`
        SELECT id,status,role,enabled FROM members WHERE uid=ANY($1::text[]) AND removed_at IS NULL ORDER BY id FOR UPDATE`, [selected])
      if (rows.length !== selected.length) throw new HttpError(409, '部分成员已移出团队，请刷新后重试')
      const ids = rows.map(({ id }) => id)
      if (action === 'organization') {
        await db.query('UPDATE members SET department=coalesce($2,department),cohort=coalesce($3,cohort) WHERE id=ANY($1::bigint[])',
          [ids, department ?? null, cohort ?? null])
        return
      }
      if (!rows.every((member) => canApplyMemberAction(member, action))) throw new HttpError(409, '所选成员的身份或状态不适用此操作')
      await db.query(`UPDATE members SET ${assignments[action]} WHERE id=ANY($1::bigint[])`, [ids])
      if (action !== 'formalize') await revokeMemberAccess(db, ids)
    })
    return { ok: true }
  })

  app.get<{ Params: { uid: string } }>('/team/members/:uid', admin, async (request) => {
    const { rows: [row] } = await pool.query<Member & { id: string }>(`SELECT ${displayedMember},m.id FROM members m
      WHERE m.uid=$1 AND m.removed_at IS NULL`, [memberUid.parse(request.params.uid)])
    if (!row) throw new HttpError(404, '没有找到这位成员')
    const { id, ...member } = row
    return { member, history: await activityHistory(id) }
  })

  app.put<{ Params: { uid: string } }>('/team/members/:uid', admin, async (request) => {
    const uid = memberUid.parse(request.params.uid)
    const data = memberInput.extend({assessmentGroup:z.enum(assessmentGroups).optional(),examiner:z.boolean().optional()}).parse(request.body)
    if (data.examiner && !data.assessmentGroup) throw new HttpError(400,'请选择考核分组')
    if (request.account!.uid === uid && data.examiner && !request.account!.member?.examiner) throw new HttpError(403,'请由另一位管理员授予考核者权限')
    if (request.account!.uid === uid && !data.enabled) throw new HttpError(409, '请由另一位管理员停用你的账号')
    await transaction(async (db) => {
      const { rows: [old] } = await db.query<{ id: string; role: Member['role']; enabled: boolean }>(
        'SELECT id,role,enabled FROM members WHERE uid=$1 AND removed_at IS NULL FOR UPDATE', [uid])
      if (!old) throw new HttpError(404, '没有找到这位成员')
      if (data.role && data.role !== old.role) throw new HttpError(409, old.role === 'admin' ? '管理员不能降为志愿者' : '请使用设为管理员操作')
      await db.query('UPDATE members SET name=$2,department=$3,cohort=$4,status=$5,enabled=$6,assessment_group=coalesce($7,assessment_group),examiner=coalesce($8,examiner) WHERE id=$1',
        [old.id,data.name,data.department,data.cohort,data.status,data.enabled,data.assessmentGroup,data.examiner])
      if (old.enabled && !data.enabled) await revokeMemberAccess(db, [old.id])
    })
    return { ok: true }
  })

  app.post('/team/members/volunteer-codes/export', admin, (request, reply) => {
    const { uids } = z.object({ uids:z.array(memberUid).min(1) }).parse(request.body)
    return exportVolunteerCodes(reply,uids)
  })

  app.post<{ Params: { uid: string } }>('/team/members/:uid/volunteer-code/reset', admin, (request, reply) =>
    exportVolunteerCodes(reply,[memberUid.parse(request.params.uid)],true))

  app.post<{ Params: { uid: string } }>('/team/members/:uid/volunteer-code/recovery', admin, async request => {
    const uid = memberUid.parse(request.params.uid)
    const { issued } = await transaction(db=>issueVolunteerCodes(db,[uid],'recovery'))
    if (!issued.length) throw new HttpError(409,'请选择已绑定账号的在队成员')
    return { code:issued[0].code }
  })

  app.post<{ Params: { id: string } }>('/team/pending/:id/approve', admin, async (request) => {
    const accountId = id.parse(request.params.id)
    z.strictObject({}).parse(request.body ?? {})
    const uid = await transaction(async (db) => {
      await lockMemberRoster(db)
      const { rows: [pending] } = await db.query<Pick<RegistrationApplication,'name'|'department'|'cohort'|'role'>>(`SELECT display_name AS name,requested_department AS department,
        requested_cohort AS cohort,registration_role AS role FROM users WHERE id=$1 AND state='pending'
        AND ${applicant} FOR UPDATE`, [accountId])
      if (!pending) throw new HttpError(404, '没有找到待审核账号')
      if (pending.role === 'admin') throw new HttpError(403, '请先在成员档案授予管理员资格，再发放个人志愿码')
      const { name, department, cohort } = pending
      if (await hasRosterMember(db,name)) throw new HttpError(409, '名册已有同名档案，请先在成员档案核对身份')
      const member = await addMember(db,{ name, department, cohort, role:'volunteer', status:'intern' })
      await activatePendingAccount(db,accountId,member.id)
      return member.uid
    })
    return { uid }
  })

  app.post<{ Params: { id: string } }>('/team/pending/:id/reject', admin, async (request) => {
    const { rowCount } = await pool.query(`UPDATE users SET state='rejected' WHERE id=$1 AND ${applicant} AND state='pending'`,
      [id.parse(request.params.id)])
    if (!rowCount) throw new HttpError(404, '没有找到待审核申请')
    return { ok: true }
  })

  app.delete<{ Params: { id: string } }>('/team/pending/:id', admin, async (request) => {
    const { rowCount } = await pool.query(`DELETE FROM users WHERE id=$1 AND ${applicant} AND state IN ('pending','rejected')`,
      [id.parse(request.params.id)])
    if (!rowCount) throw new HttpError(404, '没有找到可删除的申请')
    return { ok: true }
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
