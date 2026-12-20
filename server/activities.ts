import type { FastifyInstance } from 'fastify'
import writeXlsxFile, { type SheetData } from 'write-excel-file/node'
import { z } from 'zod'
import { addDays, hallLabel, nextMonday, periods, posts, scheduleDays, scheduleRows, seasons,
  type Schedule, type Season, type Shift } from '../shared/schedule.ts'
import { attendances, registrationStatuses, type Activity, type Registration, type ServiceHistory } from '../shared/workbench.ts'
import { requireAdmin, requireStaff } from './auth.ts'
import { pool, transaction } from './db.ts'
import { drawGuides } from './guide-draw.ts'
import { HttpError, id, memberUid } from './http.ts'

const monday = z.iso.date().refine(date => new Date(date).getUTCDay() === 1, '请选择周一作为起始日期')
const weekQuery = z.object({ week:monday.optional() })
const midnight = (day: string) => `${day}T00:00:00+08:00`
const jobs = "type IN ('guide','duty')"

export async function activityHistory(memberId: string | null): Promise<ServiceHistory> {
  if (!memberId) return { history:[], imported:null }
  const [records,counts] = await Promise.all([
    pool.query<Activity>(`SELECT a.id,a.type,a.title,a.starts_at AS "startsAt",
      r.status AS registration,r.attendance,r.result FROM registrations r
      JOIN activities a ON a.id=r.activity_id WHERE r.member_id=$1 ORDER BY a.starts_at DESC,a.id DESC`,[memberId]),
    pool.query('SELECT guide,duty FROM imported_service_totals WHERE member_id=$1',[memberId]),
  ])
  return { history:records.rows, imported:counts.rows[0] ?? null }
}

export async function activitySummary() {
  return (await pool.query(`SELECT a.type,count(DISTINCT a.id)::int AS activities,
    count(r.member_id) FILTER (WHERE r.status='registered')::int AS registered,
    count(r.member_id) FILTER (WHERE r.attendance='attended')::int AS attended
    FROM activities a LEFT JOIN registrations r ON r.activity_id=a.id
    WHERE a.published AND NOT a.closed AND ${jobs} GROUP BY a.type`)).rows
}

async function schedule(week = nextMonday(), memberId?: string, admin = false): Promise<Schedule> {
  const { rows:shifts } = await pool.query<Shift>(`
    SELECT a.id,to_char(a.starts_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD') AS date,
      (extract(hour FROM a.starts_at AT TIME ZONE 'Asia/Shanghai') >= 12)::int AS period,
      a.location,a.closed,coalesce(array_agg(m.name ORDER BY m.uid) FILTER (WHERE m.id IS NOT NULL),'{}') AS names,
      CASE WHEN $3 THEN array_agg(m.uid ORDER BY m.uid) FILTER (WHERE m.id IS NOT NULL) END AS uids,
      coalesce(bool_or(r.member_id=$2),false) AS mine
    FROM activities a
    LEFT JOIN registrations r ON r.activity_id=a.id AND r.status='registered'
    LEFT JOIN members m ON m.id=r.member_id
    WHERE a.signup_until=$1 AND a.published AND ${jobs} GROUP BY a.id ORDER BY a.id`, [midnight(week),memberId,admin])
  const friday = addDays(week,4)
  const vacation = shifts.some(shift => shift.date < friday)
  return { week, nextWeek:nextMonday(), season:vacation ? 'vacation' : 'term', shifts }
}

async function publish(week: string, season: Season, creator: string, redraw: boolean) {
  if (week !== nextMonday()) throw new HttpError(409,'已跨周，请刷新后发布下周班次')
  const slots = scheduleDays(week,season).flatMap(({ date }) =>
    periods.flatMap(({ name, start, end }) => posts.map(location => {
      const duty = location === '坐班'
      return { type:duty ? 'duty' : 'guide', location, title:duty ? `${name}坐班` : `${location}导览`,
        start_time:`${date}T${start}+08:00`, end_time:duty ? null : `${date}T${end}+08:00` }
    })))
  await transaction(async db => {
    const cutoff = midnight(week)
    // Serialize publications and lock the same slots that administrators edit.
    await db.query('SELECT pg_advisory_xact_lock(90512)')
    await db.query(`SELECT id FROM activities WHERE signup_until=$1 AND type='guide' ORDER BY id FOR UPDATE`,[cutoff])
    if (redraw) return drawGuides(db,cutoff)
    if (season === 'term') {
      // Lock before checking the roster so a concurrent signup cannot be hidden.
      const { rows:early } = await db.query<{ id:string }>(`SELECT id FROM activities
        WHERE signup_until=$1 AND starts_at<$2 AND published AND ${jobs} ORDER BY id FOR UPDATE`,[cutoff,midnight(addDays(week,4))])
      const ids = early.map(row => row.id)
      if (ids.length && (await db.query(`SELECT 1 FROM registrations
        WHERE activity_id=ANY($1) AND status='registered' LIMIT 1`,[ids])).rowCount) {
        throw new HttpError(409,'周二至周四已有排班，请先调整这些班次的名单')
      }
      if (ids.length) await db.query('UPDATE activities SET published=false WHERE id=ANY($1)',[ids])
    }
    const {rows} = await db.query<{id:string;type:string}>(`INSERT INTO activities (type,title,location,starts_at,ends_at,signup_until,published,created_by)
      SELECT type,title,location,start_time,end_time,$2,true,$3
      FROM jsonb_to_recordset($1) AS s(type text,title text,location text,start_time timestamptz,end_time timestamptz)
      ON CONFLICT (signup_until,starts_at,type,location) WHERE ${jobs}
      DO UPDATE SET published=true WHERE NOT activities.published RETURNING id,type`,[JSON.stringify(slots),cutoff,creator])
    await drawGuides(db,cutoff,rows.filter(row=>row.type==='guide').map(row=>row.id))
  })
}

async function exportSchedule(sheet: Schedule) {
  if (!sheet.shifts.length) throw new HttpError(409,'该周还未发布')
  const data: SheetData = [['日期','星期','时段','导览时间',...posts.map(hallLabel)].map(value => ({
    type:String, value, fontWeight:'bold', backgroundColor:'#214C41', textColor:'#FFFFFF', align:'center', height:28,
  }))]
  for (const { date, weekday, period, time, cells } of scheduleRows(sheet)) {
    const names = cells.map(cell => cell && !cell.closed ?
      cell.names.join('、') || (cell.location === '坐班' ? '' : '待安排') : '未开放')
    data.push([date,weekday,period,time,...names].map(value => ({
      type:String, value, align:'center', alignVertical:'center', wrap:true, borderColor:'#CEDBD3', borderStyle:'thin',
      backgroundColor:period === '上午' ? '#F0F5EF' : '#FFFFFF',
    })))
  }
  return writeXlsxFile(data,{ sheet:'志愿者排班表', orientation:'landscape', stickyRowsCount:1, stickyColumnsCount:2,
    columns:[15,9,9,17,...posts.map(()=>24)].map(width => ({width})) }).toBuffer()
}

const signup = z.object({ status:z.enum(registrationStatuses) })
const record = signup.extend({ attendance:z.enum(attendances), result:z.string().trim().max(1000), replaceUid:memberUid.optional() })

async function register(activity: string, uid: string, input: z.infer<typeof signup> | z.infer<typeof record>) {
  const { status } = input
  const edit = 'attendance' in input ? input : undefined
  return transaction(async db => {
    const { rows:[slot] } = await db.query(`SELECT type,location,starts_at,signup_until > now() AS open
      FROM activities WHERE id=$1 AND published AND NOT closed AND ${jobs} FOR UPDATE`,[activity])
    if (!slot) throw new HttpError(409,'该班次未开放')
    if (!edit && slot.type === 'guide') throw new HttpError(403,'导览由抽签安排，调班请私信管理员')
    if (!edit && !slot.open) throw new HttpError(409,'本周报名已截止')
    // One member can take both roles, but only one hall per tour.
    const { rows:[member] } = await db.query('SELECT id,enabled FROM members WHERE uid=$1 FOR UPDATE',[uid])
    if (!member || (!member.enabled && status === 'registered')) throw new HttpError(409,'该成员已停用')
    if (edit && (status === 'cancelled' || edit.replaceUid)) {
      const removed = await db.query(`UPDATE registrations r SET status='cancelled',attendance='pending'
        FROM members m WHERE r.member_id=m.id AND m.uid=$2 AND r.activity_id=$1 AND r.status='registered'`,
        [activity,status === 'cancelled' ? uid : edit.replaceUid])
      if (!removed.rowCount) throw new HttpError(409,'排班已变动，请刷新后重试')
      if (status === 'cancelled') return { status }
      if (uid === edit.replaceUid || (await db.query(`SELECT 1 FROM registrations
        WHERE activity_id=$1 AND member_id=$2 AND status='registered'`,[activity,member.id])).rowCount) {
        throw new HttpError(409,'该成员已在本班次')
      }
    }
    if (status === 'registered' && slot.type === 'guide') {
      if ((await db.query(`SELECT 1 FROM registrations WHERE activity_id=$1 AND member_id<>$2
        AND status='registered'`,[activity,member.id])).rowCount) throw new HttpError(409,'导览人选已变动，请刷新后重试')
      // Keep attendance editable for an existing booking after a score correction.
      const eligibility = await db.query(`SELECT 1 FROM guide_qualifications
        WHERE member_id=$1 AND hall=$2 AND qualified_at<=$3
        UNION ALL SELECT 1 FROM registrations WHERE $4 AND member_id=$1 AND activity_id=$5 AND status='registered'`,
        [member.id,slot.location,slot.starts_at,!!edit,activity])
      if (!eligibility.rowCount) throw new HttpError(409,`请先通过${hallLabel(slot.location)}考核`)
      const other = await db.query(`SELECT a.location FROM registrations r JOIN activities a ON a.id=r.activity_id
        WHERE r.member_id=$1 AND r.status='registered' AND a.type='guide' AND a.starts_at=$2 AND a.id<>$3`,
        [member.id,slot.starts_at,activity])
      if (other.rowCount) throw new HttpError(409,`同一时段已安排${hallLabel(other.rows[0].location)}，请先调整原导览`)
    }
    if (edit) {
      await db.query(`INSERT INTO registrations (activity_id,member_id,status,attendance,result) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (activity_id,member_id) DO UPDATE SET status=$3,attendance=$4,result=$5`,
        [activity,member.id,status,edit.attendance,edit.result])
    } else if (status === 'registered') {
      await db.query(`INSERT INTO registrations (activity_id,member_id) VALUES ($1,$2)
        ON CONFLICT (activity_id,member_id) DO UPDATE SET status='registered' WHERE registrations.attendance='pending'`,[activity,member.id])
    } else {
      const result = await db.query(`UPDATE registrations SET status='cancelled'
        WHERE activity_id=$1 AND member_id=$2 AND attendance='pending'`,[activity,member.id])
      if (!result.rowCount) throw new HttpError(409,'报名记录已变动，请刷新后重试')
    }
    return { status }
  })
}

export function activityRoutes(app: FastifyInstance) {
  const staff = { preHandler: requireStaff }
  const admin = { preHandler: requireAdmin }
  app.get('/activities', staff, request =>
    schedule(weekQuery.parse(request.query).week,request.account!.memberId!,request.account!.role === 'admin'))

  app.put<{ Params: { id:string } }>('/activities/:id/registration', staff, request =>
    register(id.parse(request.params.id),request.account!.uid,signup.parse(request.body)))

  app.post('/team/activities', admin, async request => {
    const { week, season, redraw } = z.object({
      week:monday, season:z.enum(Object.keys(seasons) as Season[]), redraw:z.boolean().default(false),
    }).parse(request.body)
    await publish(week,season,request.account!.id,redraw)
    return schedule(week,request.account!.memberId!,true)
  })

  app.get('/team/activities/export', admin, async (request,reply) => {
    const sheet = await schedule(weekQuery.parse(request.query).week)
    const file = await exportSchedule(sheet)
    return reply.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition',`attachment; filename="volunteers-${sheet.week}.xlsx"`).send(file)
  })

  app.put<{ Params: { id:string } }>('/team/activities/:id', admin, async request => {
    const activity = id.parse(request.params.id)
    const { closed } = z.object({ closed:z.boolean() }).parse(request.body)
    return transaction(async db => {
      const slot = await db.query(`SELECT id FROM activities WHERE id=$1 AND published AND ${jobs} FOR UPDATE`,[activity])
      if (!slot.rowCount) throw new HttpError(404,'没有找到班次')
      if (closed && (await db.query("SELECT 1 FROM registrations WHERE activity_id=$1 AND status='registered' LIMIT 1",[activity])).rowCount) {
        throw new HttpError(409,'请先移除该班次的成员')
      }
      await db.query('UPDATE activities SET closed=$2 WHERE id=$1',[activity,closed])
      return { ok:true }
    })
  })

  app.get<{ Params: { id:string } }>('/team/activities/:id/registrations', admin, async request => {
    const activity = id.parse(request.params.id)
    const { rows } = await pool.query<Registration>(`SELECT m.uid,m.name,m.department,m.cohort,m.enabled,r.status,r.attendance,r.result
      FROM activities a CROSS JOIN members m
      LEFT JOIN registrations r ON r.member_id=m.id AND r.activity_id=a.id
      WHERE a.id=$1 AND (r.status='registered' OR (m.enabled AND (a.type='duty' OR EXISTS (
        SELECT 1 FROM guide_qualifications q WHERE q.member_id=m.id AND q.hall=a.location AND q.qualified_at<=a.starts_at))))
      ORDER BY m.uid`,[activity])
    return rows
  })

  app.put<{ Params: { id:string; uid:string } }>('/team/activities/:id/registrations/:uid', admin, request => {
    const data = record.parse(request.body)
    return register(id.parse(request.params.id),memberUid.parse(request.params.uid),data)
  })
}
