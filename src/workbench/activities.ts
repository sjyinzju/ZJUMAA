import './activities.css'
import { addDays, hallLabel, posts, scheduleDays, scheduleRows, seasons, type Schedule, type Season, type Shift } from '../../shared/schedule'
import { attendances, type Registration } from '../../shared/workbench'
import { pageHref } from '../portal/routes'
import { api, apiResponse, type WorkbenchContext } from './api'
import { icon } from './icons'
import { attendanceName, button, confirmAction, downloadFile, el, field, flash, link, message, modal, page, problem,
  rowsTable, value, workForm } from './ui'
import { wheelField } from './wheel'

const shortDate = (day: string) => day.slice(5).replace('-','/')

function editShift(shift: Shift, title: string, people: Registration[], refresh: () => Promise<void>) {
  const path = `team/activities/${shift.id}`
  const guide = shift.location !== '坐班'
  modal(title, dialog => {
    const body = el('div','work-roster')
    const feedback = flash()
    const search = el('input')
    search.type = 'search'
    search.placeholder = shift.location === '坐班' ? '输入姓名或 UID 添加成员' : '按姓名或 UID 搜索已通过本厅考核的成员'
    search.setAttribute('aria-label',search.placeholder)
    const matches = el('div','work-roster-matches')
    const list = el('div')
    const toggle = button(shift.closed ? '开放此班次' : '关闭此班次', async () => {
      toggle.disabled = true
      try {
        await api(path,{ method:'PUT',data:{ closed:!shift.closed } })
        dialog.close()
        await refresh()
      } catch (error) { message(feedback,problem(error),true) }
      finally { toggle.disabled = false }
    },'work-button work-small')

    async function save(row: Registration, status: 'registered' | 'cancelled', attendance = 'pending', result = '', replace?: Registration) {
      await api(`${path}/registrations/${row.uid}`,{ method:'PUT',data:{ status, attendance, result, replaceUid:replace?.uid } })
      if (replace) replace.status = 'cancelled'
      Object.assign(row,{ status, attendance, result })
      message(feedback,'')
      search.value = ''
      render()
      await refresh()
    }

    function edit(row: Registration) {
      modal(`登记 · ${row.name}`, editor => workForm([
        wheelField('attendance','参与情况',attendances.map(item => [item,attendanceName[item]]),row.attendance!),
        field({name:'result',label:'结果与备注',type:'textarea',required:false,value:row.result ?? '',max:1000}),
      ],'保存记录',async data => {
        await save(row,'registered',value(data,'attendance'),value(data,'result'))
        editor.close()
      }))
    }

    function memberLine(row: Registration) {
      const line = el('div','work-split work-roster-member')
      const identity = el('div','',row.name)
      identity.append(el('div','work-meta',`${row.uid} · ${row.department} · ${row.cohort}`))
      line.append(identity)
      if (row.status === 'registered') {
        const actions = el('div','work-actions')
        actions.append(button(attendanceName[row.attendance!],()=>edit(row),'work-button work-small'),
          button('移除',()=>confirmAction(`从本班次移除${row.name}？`,'确认移除',()=>save(row,'cancelled','pending',row.result ?? '')),'work-row-action work-destructive'))
        line.append(actions)
      } else {
        const current = guide ? people.find(person=>person.status === 'registered') : undefined
        const add = button(current ? '换人' : '添加',async () => {
          if (current) return confirmAction(`将${current.name}换为${row.name}？`,'确认换人',
            ()=>save(row,'registered','pending','',current),title)
          add.disabled = true
          try { await save(row,'registered') }
          catch (error) { message(feedback,problem(error),true) }
          finally { add.disabled = false }
        },'work-button work-small')
        line.append(add)
      }
      return line
    }

    function find() {
      const key = search.value.trim()
      matches.replaceChildren()
      if (!key) return
      const found = people.filter(row => row.enabled && row.status !== 'registered' && (row.name.includes(key) || row.uid.includes(key)))
      matches.append(...found.map(memberLine))
      if (!found.length) matches.append(el('p','work-meta','未找到可添加的成员'))
    }
    function render() {
      const active = people.filter(row => row.status === 'registered')
      list.replaceChildren(el('strong','',guide ? (active.length ? '本场导览' : '待安排') : `已报名 · ${active.length} 人`), ...active.map(memberLine))
      toggle.hidden = !!active.length
      find()
    }
    if (!shift.closed) {
      const toolbar = el('div','work-toolbar')
      toolbar.append(search)
      search.addEventListener('input',find)
      body.append(toolbar,matches,list)
      render()
    }
    body.append(feedback,toggle)
    return body
  })
}

export async function activities(ctx: WorkbenchContext, params: URLSearchParams) {
  const frame = page('考核与导览')
  const history = params.get('view') === 'assessments'
  const tabs = el('nav','work-tabs')
  const shifts = link('导览与坐班',pageHref('guides'))
  const scores = link('我的考核',pageHref('guides',{view:'assessments'}))
  const selected = history ? scores : shifts
  selected.setAttribute('aria-current','page')
  tabs.append(shifts,scores)
  if (ctx.account?.member?.examiner) {
    const manage = link('考核管理',ctx.account.role === 'admin' ? pageHref('team',{view:'assessments'}) : pageHref('guides',{view:'manage'}))
    tabs.append(manage)
    if (params.get('view') === 'manage') {
      selected.removeAttribute('aria-current')
      manage.setAttribute('aria-current','page')
      frame.append(tabs)
      return (await import('./assessments')).assessmentBook(ctx,frame)
    }
  }
  frame.append(tabs)
  if (ctx.account?.role === 'admin' && !(history && ctx.account.member?.examiner)) {
    const manage = link(history ? '考核管理' : '活动管理',pageHref('team',{ view:history ? 'assessments' : 'activities' }),'work-button')
    manage.prepend(icon('settings'))
    frame.querySelector('.work-heading')!.append(manage)
  }
  if (history) return (await import('./assessments')).myAssessments(ctx,frame)
  return activitySheet(ctx,frame)
}

export async function activitySheet(ctx: WorkbenchContext, frame: HTMLElement, manage = false) {
  const { signal } = ctx
  let sheet = await api<Schedule>('activities',{signal})
  let season = sheet.season
  const section = el('section','work-schedule')
  const toolbar = el('div','work-split')
  const details = el('div','work-split work-schedule-details')
  const feedback = flash()
  const board = el('div')
  section.append(toolbar,details,feedback,board)
  frame.append(section)
  let revision = 0
  let loading = false

  async function load(week = sheet.week, background = false) {
    const request = ++revision
    loading = true
    try {
      const updated = await api<Schedule>(`activities?week=${week}`,{signal})
      if (request !== revision) return
      if (background && JSON.stringify(updated) === JSON.stringify(sheet)) return
      if (!background || updated.season !== sheet.season) season = updated.season
      message(feedback,'')
      sheet = updated
      render()
    } catch (error) { if (!signal.aborted && revision === request) message(feedback,problem(error),true) }
    finally { if (revision === request) loading = false }
  }

  function weekButton(label: string, week: string) {
    const control = button(label,() => { message(feedback,''); void load(week) },'work-button work-small')
    control.setAttribute('aria-pressed',String(sheet.week === week))
    return control
  }

  function publishControls() {
    const actions = el('div','work-actions')
    const select = el('select','work-button')
    select.setAttribute('aria-label','排班模式')
    for (const [key,name] of Object.entries(seasons)) {
      select.add(new Option(`${name} · ${key === 'term' ? '周五至周日' : '周二至周日'}`,key))
    }
    select.value = season
    select.addEventListener('change',() => {
      season = select.value as Season
      message(feedback,'')
      render()
    })
    const published = sheet.shifts.length > 0
    const redraw = published && season === sheet.season
    const hasGuides = sheet.shifts.some(shift=>shift.location !== '坐班' && shift.names.length)
    const label = redraw ? (hasGuides ? '重新抽签' : '导览抽签') : published ? '更新排班并抽签' : '发布下周并抽签'
    const publish = button(label,() => {
      if (redraw && hasGuides) {
        confirmAction('重新抽取下周导览？','确认重新抽签',run,
          '开放班次的导览名单将重新分配，包括手动调整的人选。坐班名单不变。')
      } else void run()
    },'work-button work-primary')
    async function run() {
      loading = publish.disabled = select.disabled = true
      const request = ++revision
      try {
        const updated = await api<Schedule>('team/activities',{method:'POST',signal,data:{week:sheet.week,season,redraw}})
        if (revision !== request) return
        sheet = updated
        render()
        const tours = sheet.shifts.filter(shift=>shift.location !== '坐班' && !shift.closed)
        const missing = tours.filter(shift=>!shift.names.length)
        const halls = [...new Set(missing.map(shift=>shift.location))].join('、')
        message(feedback,`已安排 ${tours.length-missing.length} 场导览` +
          (missing.length ? `，${halls} 共 ${missing.length} 场待安排` : ''))
      } catch (error) { message(feedback,problem(error),true) }
      finally {
        publish.disabled = select.disabled = false
        if (revision === request) loading = false
      }
    }
    actions.append(select,publish)
    return actions
  }

  function exportButton() {
    const { week, nextWeek } = sheet
    const download = button(week === nextWeek ? '导出下周排班表' : '导出排班表',async () => {
      download.disabled = true
      try {
        const file = await apiResponse(`team/activities/export?week=${week}`,{signal})
        await downloadFile(file,`志愿者排班表-${week}.xlsx`)
      } catch (error) { message(feedback,problem(error),true) }
      finally { download.disabled = false }
    },'work-button')
    download.prepend(icon('download'))
    return download
  }

  function cell(shift: Shift | undefined, title: string, open: boolean, preview: boolean) {
    if (preview || !shift) return el('span','work-shift-empty','—')
    const active = !shift.closed
    const guide = shift.location !== '坐班'
    const label = !active ? '未开放' : manage ? (shift.names.length ? '编辑' : '＋ 添加') :
      guide ? (shift.mine ? '我的导览' : shift.names.length ? '' : '待安排') :
      open ? (shift.mine ? '取消报名' : '＋ 报名') : shift.mine ? '已报名' : ''
    const target = button('',async () => {
      const path = `activities/${shift.id}`
      const signup = async () => {
        await api(`${path}/registration`,{method:'PUT',signal,data:{status:shift.mine ? 'cancelled' : 'registered'}})
        await load()
      }
      target.disabled = true
      try {
        if (manage) {
          const people = shift.closed ? [] : await api<Registration[]>(`team/${path}/registrations`,{signal})
          editShift(shift,title,people,load)
        } else if (shift.mine) {
          confirmAction('取消报名？','取消报名',signup,title)
        } else await signup()
      } catch (error) { if (!signal.aborted) message(feedback,problem(error),true) }
      finally { target.disabled = false }
    },'work-shift')
    target.disabled = !manage && (guide || !active || !open)
    if (shift.mine && !manage) target.classList.add('is-mine')
    if (shift.names.length) {
      const names = el('span','work-shift-names')
      for (const name of shift.names) names.append(el('span','',name))
      target.append(names)
    }
    if (label) target.append(el('small','',label))
    else if (!shift.names.length) target.append(el('small','','—'))
    target.setAttribute('aria-label',[title,shift.names.join('、'),label].filter(Boolean).join(' · '))
    return target
  }

  function render() {
    const {week,nextWeek,shifts} = sheet
    const current = addDays(nextWeek,-7)
    const next = week === nextWeek
    const preview = manage && next && (!shifts.length || season !== sheet.season)
    const dates = scheduleDays(week,season)
    const nav = el('div','work-actions work-switch')
    const previous = weekButton('上一周',addDays(week,-7))
    const forward = weekButton('后一周',addDays(week,7))
    forward.disabled = next
    nav.append(previous,weekButton('本周',current),weekButton('下周',nextWeek),forward)
    toolbar.replaceChildren(nav)
    if (manage) {
      const actions = el('div','work-actions')
      if (next) actions.append(publishControls())
      if (shifts.length && !preview) actions.append(exportButton())
      toolbar.append(actions)
    }
    const heading = el('div','work-actions')
    const first = dates[0].date
    const last = dates.at(-1)!.date
    const end = first.slice(0,4) === last.slice(0,4) ? shortDate(last) : last.replaceAll('-','/')
    const range = `${first.slice(0,4)} · ${shortDate(first)} – ${end}`
    const rows = scheduleRows({...sheet,season})
    heading.append(el('h2','',range),el('span','work-tag',preview ? `预览 · ${rows.length * posts.length} 个班次` : seasons[season]))
    details.replaceChildren(heading)
    if (!shifts.length && !preview) {
      board.replaceChildren(el('p','work-empty','该周尚未发布排班'))
      return
    }
    const note = next ? `坐班报名 ${shortDate(addDays(week,-1))} 周日 24:00 截止` : '坐班报名已截止'
    const mine = shifts.filter(shift => shift.mine)
    const tours = mine.filter(shift => shift.location !== '坐班').length
    details.append(el('span','work-meta',manage ? `导览每厅每场抽取 1 人 · ${note}` :
      `我的导览 ${tours} 场 · 坐班 ${mine.length-tours} 次 · 导览抽签安排，调班请私信管理员 · ${note}`))
    const contents = rows.map(({date,weekday,period,time,cells}) => {
      const day = el('div','work-shift-date',weekday)
      day.append(el('small','',shortDate(date)))
      const half = el('div','work-shift-time',period)
      half.append(el('small','',time))
      return [day,half,...cells.map((shift,i) => {
        const role = posts[i] === '坐班' ? `${period}坐班` : `${hallLabel(posts[i])} · ${time}`
        return cell(shift,`${shortDate(date)} ${weekday} · ${role}`,next,preview)
      })]
    })
    const table = rowsTable(['日期','时段 / 导览时间',...posts.map(hallLabel)],contents,'','志愿者排班表')
    const previousTable = board.firstElementChild
    const scrollTop = previousTable?.scrollTop ?? 0
    board.replaceChildren(table)
    table.scrollTop = scrollTop
  }

  render()
  const update = () => {
    if (!loading && !document.hidden && !document.querySelector('.work-dialog[open]')) void load(sheet.week,true)
  }
  const timer = window.setInterval(update,30000)
  document.addEventListener('visibilitychange',update,{signal})
  signal.addEventListener('abort',()=>clearInterval(timer),{once:true})
  return frame
}
