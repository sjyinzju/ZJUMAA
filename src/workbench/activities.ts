import { activityNames, activityTypes, type Activity, type ActivityType } from '../../shared/workbench'
import { api, type WorkbenchContext } from './api'
import { attendanceName, button, displayDate, el, flash, message, operationButton, page, registrationName, workForm } from './ui'

export async function activities(ctx: WorkbenchContext) {
  const all = await api<Activity[]>('activities',{ signal:ctx.signal })
  const frame = page('考核与导览')
  const tabs = el('div','work-tabs')
  let list = el('div','work-list')
  const feedback = flash()
  let selected: ActivityType | 'all' = 'all'
  function render(animate = false) {
    const cards = all.filter((item) => selected === 'all' || item.type === selected).map((item) => {
      const card = el('article','work-card')
      const head = el('div','work-split')
      const controls = el('div','work-actions work-operations-end')
      controls.append(el('span','work-tag',activityNames[item.type]))
      head.append(el('h2','',item.title),controls)
      const schedule = `${displayDate(item.startsAt)}  ·  ${item.location}`
      const status = el('p','work-meta',item.registration ? `${registrationName[item.registration]}${item.attendance ? ' · ' + attendanceName[item.attendance] : ''}` : '')
      card.append(head,el('p','work-meta',schedule))
      if (item.description) card.append(el('p','work-prose',item.description))
      if (item.result) card.append(el('p','','结果 · '+item.result))
      if (status.textContent) card.append(status)
      if (Date.parse(item.signupUntil ?? item.startsAt) >= Date.now() && (!item.attendance || item.attendance === 'pending')) {
        const registered = item.registration === 'registered'
        const action = registered ? '取消报名' : '报名'
        controls.append(operationButton(item.title,(dialog) => workForm([el('p','work-prose',schedule)],`确认${action}`,async () => {
          const changed = await api<{ status: Activity['registration'] }>(`activities/${item.id}/registration`,{ method:'PUT',
            data:{ status:registered ? 'cancelled' : 'registered' },signal:ctx.signal })
          item.registration = changed.status
          dialog.close()
          message(feedback,item.registration === 'registered' ? '已报名' : '已取消报名')
          render()
        }),`${action} ${item.title}`))
      }
      return card
    })
    const next = el('div',animate ? 'work-list work-in' : 'work-list')
    next.append(...(cards.length ? cards : [el('p','work-empty','暂无已发布活动')]))
    list.replaceWith(next)
    list = next
  }
  for (const type of ['all', ...activityTypes] as const) {
    const item = button(type === 'all' ? '全部' : activityNames[type],() => {
      if (selected === type) return
      selected = type
      for (const child of tabs.children) child.setAttribute('aria-pressed',String(child === item))
      render(true)
    },'')
    item.setAttribute('aria-pressed',String(type === selected))
    tabs.append(item)
  }
  frame.append(tabs,feedback,list)
  render()
  return frame
}
