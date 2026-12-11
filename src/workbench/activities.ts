import './activities.css'
import { activityNames, activityTypes, type Activity, type ActivityType } from '../../shared/workbench'
import { pageHref } from '../portal/routes'
import { api, type WorkbenchContext } from './api'
import { icon } from './icons'
import { attendanceName, button, displayDate, el, link, message, modal, page, registrationName, workForm } from './ui'

const dayFormat = new Intl.DateTimeFormat('zh-CN',{ year:'numeric',month:'long',day:'numeric',timeZone:'Asia/Shanghai' })
const timeFormat = new Intl.DateTimeFormat('zh-CN',{ hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Shanghai' })

function activityCard(item: Activity, open: boolean, ctx: WorkbenchContext, feedback: HTMLElement) {
  const card = el('article','work-card work-activity-card')
  const start = new Date(item.startsAt)
  const dayParts = dayFormat.formatToParts(start)
  const day = el('time','work-activity-day')
  day.dateTime = item.startsAt
  const month = dayParts.find((part) => part.type === 'month')?.value
  const year = dayParts.find((part) => part.type === 'year')?.value
  day.append(el('span','',`${year}年${month}月`), el('strong','',dayParts.find((part) => part.type === 'day')?.value))

  const info = el('div','work-activity-info')
  const tags = el('div','work-activity-tags')
  const category = el('span','work-tag',activityNames[item.type])
  function updateStatus() {
    tags.replaceChildren(category)
    if (item.registration) {
      const status = el('span','work-tag',registrationName[item.registration])
      if (item.registration === 'cancelled') status.dataset.tone = 'muted'
      tags.append(status)
    }
    if (item.attendance && (item.attendance !== 'pending' || item.registration === 'registered')) {
      const attendance = el('span','work-tag',attendanceName[item.attendance])
      attendance.dataset.tone = item.attendance === 'absent' ? 'warning' : 'muted'
      tags.append(attendance)
    }
  }
  updateStatus()

  const schedule = el('p','work-meta work-activity-schedule')
  const time = el('time','',timeFormat.format(start))
  time.dateTime = item.startsAt
  schedule.append(time)
  if (item.endsAt) {
    const end = new Date(item.endsAt)
    const finish = el('time','',dayFormat.format(end) === dayFormat.format(start) ? timeFormat.format(end) : displayDate(item.endsAt))
    finish.dateTime = item.endsAt
    schedule.append('–', finish)
  }
  if (item.location) schedule.append(el('span','work-activity-location',item.location))
  info.append(tags,el('h3','',item.title),schedule)
  if (item.description) info.append(el('p','work-prose',item.description))
  if (item.result) info.append(el('p','work-activity-result',`结果　${item.result}`))
  card.append(day,info)

  if (open) {
    const actions = el('div','work-activity-signup')
    const actionText = () => item.registration === 'registered' ? '取消报名' : '报名参加'
    const action = button(actionText(),() => {
      const next = item.registration === 'registered' ? 'cancelled' : 'registered'
      const actionLabel = next === 'cancelled' ? '取消报名' : '报名'
      const detail = `${item.title}\n${[displayDate(item.startsAt),item.location].filter(Boolean).join(' · ')}`
      modal(`确认${actionLabel}`, (dialog) => workForm([el('p','work-prose',detail)],`确认${actionLabel}`,async () => {
        const changed = await api<{ status: Activity['registration'] }>(`activities/${item.id}/registration`,{
          method:'PUT', data:{ status:next }, signal:ctx.signal
        })
        item.registration = changed.status
        if (item.registration) item.attendance ??= 'pending'
        updateStatus()
        updateAction()
        dialog.close()
        message(feedback,`${item.title} ${item.registration ? registrationName[item.registration] : '未报名'}`)
      }), next === 'cancelled')
    })
    function updateAction() {
      action.textContent = actionText()
      action.classList.toggle('work-primary', item.registration !== 'registered')
      action.setAttribute('aria-label',`${actionText()}：${item.title}`)
    }
    updateAction()
    action.setAttribute('aria-haspopup','dialog')
    actions.append(action,el('span','work-meta',`报名截止 ${displayDate(item.signupUntil ?? item.startsAt)}`))
    card.append(actions)
  }
  return card
}

export async function activities(ctx: WorkbenchContext) {
  const all = await api<Activity[]>('activities',{ signal:ctx.signal })
  const frame = page('考核与导览')
  frame.classList.add('work-activities')
  if (ctx.account?.role === 'admin') {
    const manage = link('活动管理',pageHref('team',{ view:'activities' }),'work-button')
    manage.prepend(icon('settings'))
    frame.querySelector('.work-heading')!.append(manage)
  }
  const tabs = el('div','work-tabs')
  tabs.setAttribute('role','group')
  tabs.setAttribute('aria-label','活动类别')
  const list = el('div','work-activities-list')
  list.id = 'work-activities-list'
  const feedback = el('p','accessible')
  feedback.setAttribute('role','status')
  let selected: ActivityType | 'all' = 'all'

  function render(animate = false) {
    const open: Activity[] = []
    const closed: Activity[] = []
    const now = Date.now()
    for (const item of all) {
      if (selected !== 'all' && item.type !== selected) continue
      const available = Date.parse(item.signupUntil ?? item.startsAt) >= now && (!item.attendance || item.attendance === 'pending')
      const group = available ? open : closed
      group.push(item)
    }
    open.sort((a,b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
    const results = el('div',animate ? 'work-in' : '')
    for (const [title, group, accepting] of [['报名中',open,true],['报名已结束',closed,false]] as const) {
      if (!group.length) continue
      const section = el('section','work-activity-group')
      section.append(el('h2','',title), ...group.map((item) => activityCard(item,accepting,ctx,feedback)))
      results.append(section)
    }
    if (!results.childElementCount) {
      const empty = el('div','work-card work-activity-empty')
      empty.append(icon('calendar'),el('h2','',selected === 'all' ? '暂无已发布活动' : `暂无${activityNames[selected]}活动`))
      results.append(empty)
    }
    list.replaceChildren(results)
  }
  for (const type of ['all', ...activityTypes] as const) {
    const item = button(type === 'all' ? '全部活动' : activityNames[type],() => {
      if (selected === type) return
      selected = type
      for (const child of tabs.children) child.setAttribute('aria-pressed',String(child === item))
      render(true)
    },'')
    item.setAttribute('aria-pressed',String(type === selected))
    item.setAttribute('aria-controls',list.id)
    tabs.append(item)
  }
  frame.append(tabs,feedback,list)
  render()
  return frame
}
