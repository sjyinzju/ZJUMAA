import { randomInt } from 'node:crypto'
import type { Connection } from './db.ts'
import { HttpError } from './http.ts'

interface Tour {
  id: string
  time: string
  member: string | null
  candidates: string[]
}

interface History {
  id: string
  total: number
  previous: boolean
}

// Start with the smallest pools so multi-hall guides remain available where needed.
function allocate(tours: Tour[], history: History[], targets: Set<string>) {
  const past = new Map(history.map(row=>[row.id,row]))
  const week = new Map<string,number>()
  const taken = new Map<string,Map<string,Tour>>()
  function assign(tour: Tour, id: string) {
    if (!taken.has(tour.time)) taken.set(tour.time,new Map())
    taken.get(tour.time)!.set(id,tour)
    week.set(id,(week.get(id) ?? 0)+1)
  }
  for (const tour of tours) {
    if (tour.member && !targets.has(tour.id)) assign(tour,tour.member)
  }

  const choices = new Map<Tour,string>()
  function draw(tour: Tour, visited: Set<Tour>): boolean {
    if (visited.has(tour)) return false
    visited.add(tour)
    const busy = taken.get(tour.time)
    const ranked = tour.candidates.map(id=>({
      id, count:week.get(id) ?? 0, previous:Number(past.get(id)?.previous ?? false),
      total:past.get(id)?.total ?? 0, lot:randomInt(0x100000000),
    })).sort((a,b)=>a.count-b.count || a.previous-b.previous || a.total-b.total || a.lot-b.lot)
    let winner = ranked.find(person=>!busy?.has(person.id))
    // If all are busy, try moving a simultaneous draw, never a fixed assignment.
    if (!winner) winner = ranked.find(({id})=>{
      const other = busy?.get(id)
      return other && targets.has(other.id) && draw(other,visited)
    })
    if (!winner) return false
    const old = choices.get(tour)
    if (old) week.set(old,week.get(old)!-1)
    choices.set(tour,winner.id)
    assign(tour,winner.id)
    return true
  }
  const open = tours.filter(tour=>targets.has(tour.id))
  open.sort((a,b)=>a.candidates.length-b.candidates.length)
  for (const tour of open) draw(tour,new Set())
  return Array.from(choices,([tour,member])=>({activity:tour.id,member}))
}

export async function drawGuides(db: Connection, cutoff: string, added?: string[]) {
  if (added && !added.length) return
  const { rows:tours } = await db.query<Tour>(`
    SELECT a.id,a.starts_at::text AS time,r.member_id AS member,
      ARRAY(SELECT q.member_id FROM guide_qualifications q JOIN members m ON m.id=q.member_id
        WHERE m.enabled AND q.hall=a.location AND q.qualified_at<=a.starts_at) AS candidates
    FROM activities a LEFT JOIN registrations r ON r.activity_id=a.id AND r.status='registered'
    WHERE a.signup_until=$1 AND a.type='guide' AND a.published AND NOT a.closed
    ORDER BY a.starts_at,a.id`,[cutoff])
  if (!tours.length) throw new HttpError(409,'下周没有开放的导览班次')
  const targets = new Set(added ?? tours.map(tour=>tour.id))
  const { rows:history } = await db.query<History>(`
    WITH scheduled AS (
      SELECT r.member_id,count(*)::int AS total,
        bool_or(a.starts_at >= $1::timestamptz - interval '7 days') AS previous
      FROM registrations r JOIN activities a ON a.id=r.activity_id
      WHERE a.type='guide' AND a.published AND NOT a.closed AND a.starts_at<$1
        AND r.status='registered' AND r.attendance<>'absent'
      GROUP BY r.member_id
    )
    SELECT member_id AS id,coalesce(total,0)+coalesce(guide,0) AS total,coalesce(previous,false) AS previous
    FROM scheduled FULL JOIN imported_service_totals USING(member_id)`,[cutoff])
  const assignments = allocate(tours,history,targets)
  if (!added) {
    // Only replace next week's provisional assignments, never attendance records.
    const ids = [...targets]
    if ((await db.query(`SELECT 1 FROM registrations WHERE activity_id=ANY($1)
      AND status='registered' AND (attendance<>'pending' OR result<>'') LIMIT 1`,[ids])).rowCount) {
      throw new HttpError(409,'已有导览出勤或备注，请单独调整班次')
    }
    await db.query("DELETE FROM registrations WHERE activity_id=ANY($1) AND status='registered'",[ids])
  }
  await db.query(`INSERT INTO registrations(activity_id,member_id)
    SELECT activity,member FROM jsonb_to_recordset($1) AS picks(activity bigint,member bigint)
    ON CONFLICT (activity_id,member_id) DO UPDATE SET status='registered',registered_at=now()`,
    [JSON.stringify(assignments)])
}
