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
// Vacation schedules include Tuesday through Thursday, even when a shift is closed.
const vacationWeek = `EXISTS(SELECT 1 FROM activities early WHERE early.signup_until=a.signup_until
  AND early.published AND early.type='duty' AND early.starts_at<a.signup_until + interval '4 days')`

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
      (a.type='duty' OR EXISTS(SELECT 1 FROM guide_qualifications q
        WHERE q.member_id=$2 AND q.hall=a.location AND q.qualified_at<=a.starts_at)) AS eligible,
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
  const cutoff = midnight(week)
  const friday = midnight(addDays(week,4))
  const sessions = scheduleDays(week,season).flatMap(({date})=>periods.map(({name,start,end})=>({
    name, start_time:`${date}T${start}+08:00`, end_time:`${date}T${end}+08:00`,
  })))
  await transaction(async db=>{
    await db.query('SELECT pg_advisory_xact_lock(90512)')
    const {rows:existing} = await db.query(`SELECT id,type,location,starts_at,closed FROM activities
      WHERE signup_until=$1 AND published AND ${jobs} ORDER BY id FOR UPDATE`,[cutoff])
    const vacation = existing.some(a=>a.starts_at.getTime()<Date.parse(friday))
    if (redraw && (season!=='term' || vacation || !existing.length)) throw new HttpError(409,'仅已发布的学期周可重新抽签')
    if (!redraw && existing.length && vacation===(season==='vacation')) return

    const replaced = existing.filter(a=>a.type==='guide' || (season==='term' && a.starts_at.getTime()<Date.parse(friday)))
    if (replaced.length) {
      const ids = replaced.map(a=>a.id)
      const protectedRows = await db.query(`SELECT 1 FROM registrations r JOIN activities a ON a.id=r.activity_id
        WHERE a.id=ANY($1) AND r.status='registered' AND (a.type='duty' OR r.attendance<>'pending' OR r.result<>'') LIMIT 1`,[ids])
      if (protectedRows.rowCount) throw new HttpError(409,'拟撤下的班次已有坐班报名或出勤记录，请先调整名单')
      await db.query("DELETE FROM registrations WHERE activity_id=ANY($1) AND status='registered'",[ids])
      await db.query('UPDATE activities SET published=false WHERE id=ANY($1)',[ids])
    }

    const closed = new Map<number,string>()
    if (redraw) for (const a of replaced) {
      if (a.closed) closed.set(a.starts_at.getTime(),a.location)
    }
    const draw = season==='term' ? await drawGuides(db,cutoff,sessions.map(s=>s.start_time),closed) : []
    const slots = sessions.flatMap(({name,start_time,end_time},index)=>{
      const selected = draw[index]
      return (selected ? [selected.hall,'坐班'] : posts).map(location=>{
        const duty = location==='坐班'
        return {type:duty?'duty':'guide',location,title:duty?`${name}坐班`:`${location}导览`,
          start_time,end_time:duty?null:end_time,member:duty?null:selected?.member,closed:!duty && !!selected?.closed}
      })
    })
    await db.query(`WITH slots AS (
        SELECT * FROM jsonb_to_recordset($1) AS s(type text,title text,location text,
          start_time timestamptz,end_time timestamptz,member bigint,closed boolean)
      ), published AS (
        INSERT INTO activities (type,title,location,starts_at,ends_at,signup_until,published,created_by,closed)
        SELECT type,title,location,start_time,end_time,$2,true,$3,closed FROM slots
        ON CONFLICT (signup_until,starts_at,type,location) WHERE ${jobs}
        DO UPDATE SET published=true,closed=excluded.closed WHERE NOT activities.published
        RETURNING id,starts_at,location
      )
      INSERT INTO registrations(activity_id,member_id)
      SELECT p.id,s.member FROM published p JOIN slots s ON p.starts_at=s.start_time AND p.location=s.location
      WHERE s.member IS NOT NULL
      ON CONFLICT (activity_id,member_id) DO UPDATE SET status='registered',registered_at=now()`,
      [JSON.stringify(slots),cutoff,creator])
  })
}

async function exportSchedule(sheet: Schedule) {
  if (!sheet.shifts.length) throw new HttpError(409,'该周还未发布')
  const data: SheetData = [['日期','星期','时段','导览时间',...posts.map(hallLabel)].map(value => ({
    type:String, value, fontWeight:'bold', backgroundColor:'#214C41', textColor:'#FFFFFF', align:'center', height:28,
  }))]
  for (const { date, weekday, period, time, cells } of scheduleRows(sheet)) {
    const names = cells.map(cell => !cell ? '—' : cell.closed ? '未开放' :
      cell.names.join('、') || (cell.location === '坐班' || sheet.season==='vacation' ? '' : '待安排'))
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
    const { rows:[slot] } = await db.query(`SELECT type,location,starts_at,signup_until,signup_until > now() AS open,
      ${vacationWeek} AS vacation FROM activities a WHERE id=$1 AND published AND NOT closed AND ${jobs} FOR UPDATE`,[activity])
    if (!slot) throw new HttpError(409,'该班次未开放')
    if (!edit && slot.type === 'guide' && !slot.vacation) throw new HttpError(403,'学期导览由抽签安排，调班请私信管理员')
    if (!edit && !slot.open) throw new HttpError(409,'本周报名已截止')
    // Serialize cross-slot checks for the same member. Duty never consumes a guide slot.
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
        WHERE r.member_id=$1 AND r.status='registered' AND a.type='guide' AND a.signup_until=$2 AND a.id<>$3
          AND a.published AND NOT a.closed AND (NOT $4 OR a.starts_at=$5)`,
        [member.id,slot.signup_until,activity,slot.vacation,slot.starts_at])
      if (other.rowCount) throw new HttpError(409,`${slot.vacation?'同一时段':'本周末'}已安排${hallLabel(other.rows[0].location)}导览`)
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
      WHERE a.id=$1 AND (r.status='registered' OR (m.enabled AND (a.type='duty' OR (EXISTS (
        SELECT 1 FROM guide_qualifications q WHERE q.member_id=m.id AND q.hall=a.location AND q.qualified_at<=a.starts_at)
        AND NOT EXISTS (SELECT 1 FROM activities b JOIN registrations other ON other.activity_id=b.id
          WHERE b.type='guide' AND b.published AND NOT b.closed AND b.signup_until=a.signup_until
            AND other.member_id=m.id AND other.status='registered' AND (NOT ${vacationWeek} OR b.starts_at=a.starts_at))))))
      ORDER BY m.uid`,[activity])
    return rows
  })

  app.put<{ Params: { id:string; uid:string } }>('/team/activities/:id/registrations/:uid', admin, request => {
    const data = record.parse(request.body)
    return register(id.parse(request.params.id),memberUid.parse(request.params.uid),data)
  })
}
