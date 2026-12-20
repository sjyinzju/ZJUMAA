import { randomInt } from 'node:crypto'
import type { Connection } from './db.ts'
import { HttpError } from './http.ts'

interface Candidate {
  id: string
  hall: string
  qualified: Date
  previous: boolean
  total: number
  last: string | null
  visits: number
}

interface Seat {
  start: string
  hall: string
  closed: boolean
  member?: string
}

interface Plan {
  seats: Seat[]
  cost: number[]
}

function better(a: Plan, b: Plan | undefined) {
  if (!b) return true
  for (let i=0;i<a.cost.length;i++) {
    if (a.cost[i] !== b.cost[i]) return a.cost[i]<b.cost[i]
  }
  return false
}

// Each mask covers a subset of the six sessions. Process each person once,
// so a multi-hall qualification can never produce a second weekend assignment.
function allocate(seats: Seat[], members: Map<string,Candidate[]>) {
  const plans = new Map<number,Plan>([[0,{seats,cost:[0,0,0,0,0,0]}]])
  for (const options of members.values()) {
    const before = [...plans]
    for (const c of options) {
      const cost = [-1,Number(c.previous),c.total,Number(c.last===c.hall),c.visits,randomInt(0x100000000)]
      seats.forEach((seat,i)=>{
        if (seat.closed || seat.hall!==c.hall || c.qualified.getTime()>Date.parse(seat.start)) return
        const bit = 1<<i
        for (const [mask,plan] of before) {
          if (mask & bit) continue
          const next = {seats:plan.seats.slice(),cost:plan.cost.map((value,j)=>value+cost[j])}
          if (!better(next,plans.get(mask|bit))) continue
          next.seats[i] = {...seat,member:c.id}
          plans.set(mask|bit,next)
        }
      })
    }
  }
  return [...plans.values()].reduce((best,plan)=>better(plan,best) ? plan : best)
}

export async function drawGuides(db: Connection, cutoff: string, starts: string[], closed: Map<number,string>) {
  const { rows } = await db.query<Candidate>(`
    WITH history AS (
      SELECT r.member_id,a.location,a.starts_at FROM registrations r JOIN activities a ON a.id=r.activity_id
      WHERE a.type='guide' AND a.published AND NOT a.closed AND a.starts_at<$1
        AND r.status='registered' AND r.attendance<>'absent'
    ), summary AS (
      SELECT member_id,count(*)::int AS total,max(starts_at) >= $1::timestamptz - interval '7 days' AS previous,
        (array_agg(location ORDER BY starts_at DESC))[1] AS last
      FROM history GROUP BY member_id
    )
    SELECT m.id,q.hall,q.qualified_at AS qualified,coalesce(s.previous,false) AS previous,
      coalesce(s.total,0)+coalesce(t.guide,0) AS total,s.last,
      coalesce(i.times,0)+(SELECT count(*)::int FROM history h WHERE h.member_id=m.id AND h.location=q.hall) AS visits
    FROM members m JOIN guide_qualifications q ON q.member_id=m.id
    LEFT JOIN summary s ON s.member_id=m.id
    LEFT JOIN imported_service_totals t ON t.member_id=m.id
    LEFT JOIN imported_service i ON i.member_id=m.id AND i.location=q.hall
    WHERE m.enabled`,[cutoff])
  const members = new Map<string,Candidate[]>()
  for (const row of rows) {
    if (!members.has(row.id)) members.set(row.id,[])
    members.get(row.id)!.push(row)
  }

  let best: Plan | undefined
  for (const extra of ['一展厅','四展厅']) {
    const halls = ['一展厅','一展厅','二展厅','四展厅','四展厅',extra]
    for (const hall of closed.values()) {
      const index = halls.indexOf(hall)
      if (index>=0) halls.splice(index,1)
    }
    if (halls.length+closed.size!==starts.length) continue
    const seats = starts.map(start=>{
      const fixed = closed.get(Date.parse(start))
      return {start,hall:fixed ?? halls.splice(randomInt(halls.length),1)[0],closed:!!fixed}
    })
    const plan = allocate(seats,members)
    if (better(plan,best)) best = plan
  }
  if (!best) throw new HttpError(409,'已关闭的班次与展厅配额冲突，请先重新开放')
  return best.seats
}
