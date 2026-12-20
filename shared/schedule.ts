export const weekdays = ['周一','周二','周三','周四','周五','周六','周日']
export const halls = ['一展厅','二展厅','三展厅','四展厅'] as const
const exhibitionByHall = new Map([
  ['一展厅','制器尚象'], ['二展厅','梅花知己'], ['四展厅','吴门四家'],
])

export function hallLabel(location: string) {
  const exhibition = exhibitionByHall.get(location)
  return exhibition ? `${location} · ${exhibition}` : location
}

export const posts = [...halls,'坐班']
export const periods = [
  { name:'上午', start:'10:30', end:'11:30' },
  { name:'下午', start:'15:00', end:'16:00' },
] as const
export const seasons = { term:'学期中', vacation:'寒暑假' }
export type Season = keyof typeof seasons

export function shanghaiTime(iso: string) {
  return new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(0,16)
}

export function addDays(date: string, days: number) {
  return new Date(Date.parse(date) + days * 86400000).toISOString().slice(0,10)
}

export function nextMonday(now = new Date()) {
  const today = shanghaiTime(now.toISOString()).slice(0,10)
  return addDays(today, 8 - (new Date(today).getUTCDay() || 7))
}

export function scheduleDays(week: string, season: Season) {
  const first = season === 'term' ? 4 : 1
  return weekdays.slice(first).map((weekday, i) => ({ date:addDays(week,first+i), weekday }))
}

export interface Shift {
  id: string
  date: string
  period: number
  location: string
  closed: boolean
  names: string[]
  uids: string[] | null
  mine: boolean
  eligible: boolean
}

export interface Schedule {
  week: string
  nextWeek: string
  season: Season
  shifts: Shift[]
}

export function scheduleRows({ week, season, shifts }: Schedule) {
  return scheduleDays(week,season).flatMap(({ date, weekday }) =>
    periods.map(({ name, start, end }, period) => {
      const row = shifts.filter(shift => shift.date === date && shift.period === period)
      return { date, weekday, period:name, time:`${start}–${end}`,
        cells:posts.map(location => row.find(shift => shift.location === location)) }
    }))
}
