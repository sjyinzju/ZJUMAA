import './activity-calendar.css'
import { icon } from './icons'
import { activityNames, activityTypes, type Activity, type ServiceHistory } from '../../shared/workbench'
import { periods, shanghaiTime, weekdays } from '../../shared/schedule'
import { attendanceName, button, el, registrationName, modal, rowsTable } from './ui'

const marks = {
  attended: '参加 1 次', multiple: '参加多次', pending: '待登记', absent: '缺席', cancelled: '已取消',
}
const dayKey = (iso: string) => shanghaiTime(iso).slice(0,10)

function activityTime(item: Activity) {
  const time = shanghaiTime(item.startsAt).slice(11)
  if (item.type === 'assessment') return time
  const period = periods[time < '12:00' ? 0 : 1]
  return item.type === 'duty' ? period.name : `${period.start}–${period.end}`
}

function status(record: Activity) {
  if (record.attendance === 'attended' || record.attendance === 'absent') return record.attendance
  return record.registration === 'cancelled' ? 'cancelled' : 'pending'
}

function dailyMark(records: Activity[]) {
  const attended = records.filter(item => item.attendance === 'attended').length
  if (attended) return attended > 1 ? 'multiple' : 'attended'
  if (records.some(item => item.attendance === 'absent')) return 'absent'
  return records.some(item => status(item) === 'pending') ? 'pending' : 'cancelled'
}

function dayDetail(date: string, records: Activity[]) {
  const detail = el('div','work-day-detail')
  detail.append(el('strong','',date))
  if (!records.length) detail.append(el('span','work-day-empty','当天暂无活动记录'))
  for (const item of records) {
    const row = el('div','work-day-record')
    const time = el('time','',activityTime(item))
    time.dateTime = item.startsAt
    const name = el('div','work-day-title',item.title)
    if (item.result) name.append(el('p','work-meta',item.result))
    const state = status(item)
    const tag = el('span','work-tag',state === 'cancelled' ? registrationName.cancelled : attendanceName[state])
    if (state !== 'attended') tag.dataset.tone = state === 'absent' ? 'warning' : 'muted'
    row.append(time,el('span','',activityNames[item.type]),name,tag)
    detail.append(row)
  }
  return detail
}

function calendar(year: number, entries: Map<string,Activity[]>, selected: string) {
  const view = el('div','work-year-view')
  const board = el('div','work-year-grid')
  board.setAttribute('role','group')
  board.setAttribute('aria-label',`${year} 年活动日历，使用方向键选择日期`)
  const start = Date.UTC(year,0,1)
  const days = (Date.UTC(year + 1,0,1) - start) / 86400000
  const offset = (new Date(start).getUTCDay() + 6) % 7
  board.style.setProperty('--work-weeks',String(Math.ceil((offset + days) / 7)))
  const labels = el('div','work-weekdays')
  labels.setAttribute('aria-hidden','true')
  for (const day of weekdays) labels.append(el('span','',day))
  board.append(labels)

  const detail = el('div','work-day-live')
  detail.setAttribute('aria-live','polite')
  const cells: HTMLButtonElement[] = []
  let active: HTMLButtonElement

  function select(cell: HTMLButtonElement) {
    if (cell === active) return
    if (active) {
      active.tabIndex = -1
      active.setAttribute('aria-pressed','false')
    }
    active = cell
    cell.tabIndex = 0
    cell.setAttribute('aria-pressed','true')
    detail.replaceChildren(dayDetail(cell.value, entries.get(cell.name) ?? []))
  }

  for (let day = 0; day < days; day++) {
    const date = new Date(start + day * 86400000)
    const key = date.toISOString().slice(0,10)
    const row = (day + offset) % 7
    const column = Math.floor((day + offset) / 7) + 2
    const month = date.getUTCMonth() + 1
    if (date.getUTCDate() === 1) {
      const label = el('span','work-month',`${month}月`)
      label.style.gridArea = `1 / ${column} / auto / span 3`
      board.append(label)
    }
    const cell = el('button','work-calendar-cell')
    cell.type = 'button'
    cell.name = key
    cell.value = `${month}月${date.getUTCDate()}日 ${weekdays[row]}`
    cell.style.gridArea = `${row + 2} / ${column}`
    cell.tabIndex = -1
    const records = entries.get(key)
    if (records) cell.dataset.mark = dailyMark(records)
    const caption = records?.map(item => `${activityNames[item.type]} ${marks[status(item)]}`).join('，')
    cell.title = `${year}年${cell.value}，${caption || '无活动记录'}`
    cell.setAttribute('aria-label',cell.title)
    cell.setAttribute('aria-pressed','false')
    cells.push(cell)
    board.append(cell)
    if (key === selected) select(cell)
  }
  board.addEventListener('click', event => {
    if (event.target instanceof HTMLButtonElement) select(event.target)
  })
  board.addEventListener('keydown', event => {
    const moves: Record<string,number> = { ArrowLeft:-7, ArrowRight:7, ArrowUp:-1, ArrowDown:1 }
    const distance = moves[event.key]
    if (!distance) return
    event.preventDefault()
    const next = cells[cells.indexOf(active) + distance]
    if (next) {
      select(next)
      next.focus()
    }
  })
  const legend = el('div','work-year-legend')
  for (const [mark, text] of Object.entries(marks)) {
    const entry = el('span','',text)
    entry.dataset.mark = mark
    legend.append(entry)
  }
  view.append(board,legend,detail)
  requestAnimationFrame(() => { board.scrollLeft = active.offsetLeft - board.clientWidth / 2 })
  return view
}

function activityTable(records: Activity[], empty = '本年度暂无活动记录') {
  return rowsTable(['活动','类别','时间','状态','参与情况','结果'], records.map(record => [record.title,
    activityNames[record.type], `${dayKey(record.startsAt)} ${activityTime(record)}`,
    record.type === 'guide' && record.registration === 'registered' ? '已排班' : record.registration ? registrationName[record.registration] : '—',
    record.attendance ? attendanceName[record.attendance] : '—', record.result || '—']), empty,'活动记录')
}

export function serviceSummary(history: Activity[], imported: ServiceHistory['imported']) {
  const service = el('section','work-card')
  const header = el('div','work-split')
  const show = button('查看活动',()=>modal('活动明细',dialog=>{
    dialog.classList.add('work-service-details')
    const body = el('div')
    if (imported) body.append(el('p','work-meta',`导入 · 导览 ${imported.guide} 次 · 坐班 ${imported.duty} 次`))
    if (history.length || !imported) body.append(activityTable(history,'暂无活动记录'))
    return body
  }),'work-row-action work-text-link')
  show.append(icon('arrow'))
  header.append(el('h2','','志愿服务'),show)
  const stats = el('div','work-stats')
  for (const type of activityTypes) {
    const metric = el('div','work-stat')
    const attended = history.filter(item=>item.type === type && item.attendance === 'attended').length
    const total = attended + (imported?.[type] ?? 0)
    metric.append(el('span','',activityNames[type]),el('strong','',String(total)),el('span','work-stat-unit','次'))
    if (imported) metric.append(el('small','',`导入 ${imported[type]} 次`))
    stats.append(metric)
  }
  service.append(header,stats)
  return service
}

export function activityRecords(history: Activity[]) {
  const today = dayKey(new Date().toISOString())
  const currentYear = today.slice(0,4)
  const entries = new Map<string,Activity[]>()
  for (const record of history) {
    const key = dayKey(record.startsAt)
    const day = entries.get(key)
    if (day) day.push(record)
    else entries.set(key,[record])
  }
  const dates = [...entries.keys()].sort().reverse()
  const years = new Set([currentYear,...dates.map(key => key.slice(0,4))])
  const card = el('div','work-card work-calendar')
  const header = el('div','work-split')
  const summary = el('div','work-actions')
  const count = el('span','work-calendar-count')
  const year = el('select','work-button work-small')
  year.setAttribute('aria-label','活动年份')
  for (const number of [...years].sort().reverse()) year.add(new Option(`${number} 年`,number))
  const latestDate = dates.find(key => key <= today) ?? dates.at(-1) ?? today
  year.value = latestDate.slice(0,4)
  summary.append(year,count)
  let list = false
  let board: HTMLElement | undefined
  const toggle = button('全年明细',() => {
    list = !list
    render()
  },'work-button work-small')
  header.append(summary,toggle)
  const content = el('div')
  function render() {
    const visible = dates.filter(key => key.startsWith(year.value))
    const records = visible.flatMap(key => entries.get(key)!)
    const attended = records.filter(record => record.attendance === 'attended').length
    count.textContent = `已参加 ${attended} 次`
    const selected = visible.find(key => key <= today) ?? visible.at(-1) ?? today
    toggle.textContent = list ? '返回日历' : '全年明细'
    if (list) {
      content.replaceChildren(activityTable(records))
    } else {
      board ??= calendar(Number(year.value),entries,selected)
      content.replaceChildren(board)
    }
  }
  year.addEventListener('change',() => {
    board = undefined
    render()
  })
  card.append(header,content)
  render()
  return card
}
