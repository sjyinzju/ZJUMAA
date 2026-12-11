import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { activityTypes, attendances, registrationStatuses, type Activity, type Registration } from '../shared/workbench.ts'
import { requireAdmin, requireStaff } from './auth.ts'
import { pool, transaction } from './db.ts'
import { HttpError, id, label, memberUid } from './http.ts'

const activityFields = `a.id,a.type,a.title,a.description,a.location,a.starts_at AS "startsAt",
  a.ends_at AS "endsAt",a.signup_until AS "signupUntil",a.published`
const recordFields = `r.status AS registration,r.attendance,r.result`
const activityInput = z.object({
  type: z.enum(activityTypes), title: label(120), description: z.string().trim().max(4000), location: label(180),
  startsAt: z.iso.datetime({ offset: true }), endsAt: z.iso.datetime({ offset: true }).nullable(),
  signupUntil: z.iso.datetime({ offset: true }).nullable(), published: z.boolean(),
}).refine(({ startsAt, endsAt, signupUntil }) => (!endsAt || Date.parse(endsAt) > Date.parse(startsAt))
  && (!signupUntil || Date.parse(signupUntil) <= Date.parse(startsAt)), '请核对开始、结束和报名截止时间')

export async function activityHistory(memberId: string) {
  return (await pool.query<Activity>(`SELECT ${activityFields},${recordFields} FROM registrations r
    JOIN activities a ON a.id=r.activity_id WHERE r.member_id=$1 ORDER BY a.starts_at DESC,a.id DESC`, [memberId])).rows
}

export async function activitySummary() {
  return (await pool.query(`SELECT a.type,count(DISTINCT a.id)::int AS activities,
    count(r.member_id) FILTER (WHERE r.status='registered')::int AS registered,
    count(r.member_id) FILTER (WHERE r.attendance='attended')::int AS attended
    FROM activities a LEFT JOIN registrations r ON r.activity_id=a.id GROUP BY a.type`)).rows
}

export function activityRoutes(app: FastifyInstance) {
  const staff = { preHandler: requireStaff }
  const admin = { preHandler: requireAdmin }
  app.get('/activities', staff, async (request) => (await pool.query<Activity>(`SELECT ${activityFields},${recordFields}
    FROM activities a LEFT JOIN registrations r ON r.activity_id=a.id AND r.member_id=$1
    WHERE a.published ORDER BY a.starts_at DESC,a.id`, [request.account!.memberId])).rows)

  app.put<{ Params: { id: string } }>('/activities/:id/registration', staff, async (request) => {
    const activity = id.parse(request.params.id)
    const member = request.account!.memberId
    const { status } = z.object({ status: z.enum(registrationStatuses) }).parse(request.body)
    return transaction(async (db) => {
      const { rows: [row] } = await db.query(`SELECT published, coalesce(signup_until,starts_at) >= now() AS open
        FROM activities WHERE id=$1 FOR SHARE`, [activity])
      if (!row?.published) throw new HttpError(404, '活动尚未发布')
      if (!row.open) throw new HttpError(409, '活动报名已截止')
      if (status === 'registered') {
        await db.query(`INSERT INTO registrations (activity_id,member_id) VALUES ($1,$2)
          ON CONFLICT (activity_id,member_id) DO UPDATE SET status='registered'
          WHERE registrations.attendance='pending'`, [activity, member])
      } else {
        await db.query(`UPDATE registrations SET status='cancelled' WHERE activity_id=$1 AND member_id=$2 AND attendance='pending'`, [activity, member])
      }
      const result = await db.query('SELECT status FROM registrations WHERE activity_id=$1 AND member_id=$2', [activity, member])
      return { status: result.rows[0]?.status ?? null }
    })
  })

  app.get('/team/activities', admin, async () => (await pool.query<Activity>(`SELECT ${activityFields},
    (SELECT count(*)::int FROM registrations r WHERE r.activity_id=a.id AND r.status='registered') AS count
    FROM activities a ORDER BY a.starts_at DESC,a.id DESC`)).rows)

  app.post('/team/activities', admin, async (request, reply) => {
    const input = activityInput.parse(request.body)
    const { rows: [activity] } = await pool.query(`INSERT INTO activities
      (type,title,description,location,starts_at,ends_at,signup_until,published,created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [input.type, input.title, input.description, input.location,
      input.startsAt, input.endsAt, input.signupUntil, input.published, request.account!.id])
    return reply.code(201).send(activity)
  })

  app.put<{ Params: { id: string } }>('/team/activities/:id', admin, async (request) => {
    const input = activityInput.parse(request.body)
    const result = await pool.query(`UPDATE activities SET type=$2,title=$3,description=$4,location=$5,
      starts_at=$6,ends_at=$7,signup_until=$8,published=$9 WHERE id=$1`, [id.parse(request.params.id), input.type,
      input.title, input.description, input.location, input.startsAt, input.endsAt, input.signupUntil, input.published])
    if (!result.rowCount) throw new HttpError(404, '没有找到活动')
    return { ok: true }
  })

  app.get<{ Params: { id: string } }>('/team/activities/:id/registrations', admin, async (request) => (await pool.query<Registration>(`
    SELECT m.uid,m.name,m.department,m.cohort,r.status,r.attendance,r.result
    FROM registrations r JOIN members m ON m.id=r.member_id WHERE r.activity_id=$1 ORDER BY m.uid`, [id.parse(request.params.id)])).rows)

  app.put<{ Params: { id: string; uid: string } }>('/team/activities/:id/registrations/:uid', admin, async (request) => {
    const input = z.object({ status: z.enum(registrationStatuses), attendance: z.enum(attendances), result: z.string().trim().max(1000) })
      .parse(request.body)
    const { rowCount } = await pool.query(`UPDATE registrations r SET status=$3,attendance=$4,result=$5 FROM members m
      WHERE r.activity_id=$1 AND m.uid=$2 AND m.id=r.member_id`, [id.parse(request.params.id), memberUid.parse(request.params.uid),
      input.status, input.attendance, input.result])
    if (!rowCount) throw new HttpError(404, '没有找到报名记录')
    return { ok: true }
  })
}
