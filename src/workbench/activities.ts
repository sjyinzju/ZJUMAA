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

function shiftControls(shift: Shift, title: string, refresh: () => Promise<void>, feedback: HTMLElement) {
  const path = `team/activities/${shift.id}`
  const guide = shift.location !== '坐班'
  const group = el('div','work-shift-controls')
  group.setAttribute('role','group')
  group.setAttribute('aria-label',title)

  async function save(uid: string, status: 'registered' | 'cancelled', replaceUid?: string, data?: FormData) {
    await api(`${path}/registrations/${uid}`,{method:'PUT',data:{
      status, replaceUid, attendance:data ? value(data,'attendance') : 'pending', result:data ? value(data,'result') : '',
    }})
    await refresh()
  }

  async function open(uid?: string, replace = false) {
    try {
      const people = shift.closed ? [] : await api<Registration[]>(`${path}/registrations`)
      const active = people.filter(row=>row.status==='registered')
      const current = active.find(row=>row.uid===uid)
      if (uid && !current) {
        await refresh()
        return message(feedback,'排班已变动，请重新选择',true)
      }
      if (current && !replace) {
        modal(`登记 · ${current.name}`,dialog=>workForm([
          el('p','work-meta',title),
          wheelField('attendance','参与情况',attendances.map(item=>[item,attendanceName[item]]),current.attendance!),
          field({name:'result',label:'结果与备注',type:'textarea',required:false,value:current.result ?? '',max:1000}),
        ],'保存记录',async data=>{
          await save(current.uid,'registered',undefined,data)
          dialog.close()
        }))
        return
      }
      modal(current ? `替换 · ${current.name}` : title,dialog=>{
        const body = el('div','work-roster')
        const notice = flash()
        if (current) body.append(el('p','work-meta',title))
        if (!shift.closed) {
          const toolbar = el('div','work-toolbar')
          const search = el('input')
          search.type = 'search'
          search.placeholder = guide ? '搜索已通过本厅考核的成员' : '搜索姓名或 UID'
          search.setAttribute('aria-label',search.placeholder)
          const matches = el('div','work-roster-matches')
          const candidates = people.filter(row=>row.enabled && row.status!=='registered')
          function find() {
            const key = search.value.trim()
            matches.replaceChildren()
            const found = candidates.filter(row=>row.name.includes(key) || row.uid.includes(key))
            if (!found.length) matches.append(el('p','work-meta','暂无可选成员'))
            for (const row of found) {
              const line = el('div','work-split work-roster-member')
              const identity = el('div','',row.name)
              identity.append(el('div','work-meta',`${row.uid} · ${row.department} · ${row.cohort}`))
              const choose = button(current ? '替换' : '添加',async ()=>{
                const apply = async ()=>{
                  await save(row.uid,'registered',current?.uid)
                  dialog.close()
                }
                if (current) return confirmAction(`将${current.name}替换为${row.name}？`,'确认替换',apply,title)
                choose.disabled = true
                try { await apply() }
                catch (error) { message(notice,problem(error),true) }
                finally { choose.disabled = false }
              },'work-button work-small')
              line.append(identity,choose)
              matches.append(line)
            }
          }
          toolbar.append(search)
          search.addEventListener('input',find)
          body.append(toolbar,matches)
          find()
        }
        body.append(notice)
        if (!active.length) body.append(button(shift.closed ? '开放此班次' : '关闭此班次',async ()=>{
          try {
            await api(path,{method:'PUT',data:{closed:!shift.closed}})
            dialog.close()
            await refresh()
          } catch (error) { message(notice,problem(error),true) }
        },'work-button work-small'))
        return body
      })
    } catch (error) { message(feedback,problem(error),true) }
  }

  shift.names.forEach((name,i)=>{
    const uid = shift.uids![i]
    const member = el('div','work-shift-person')
    const who = button(name,()=>open(uid),'work-shift-name')
    who.title = `登记出勤 · ${name}（${uid}）`
    const actions = el('div','work-shift-actions')
    const remove = button('删除',()=>confirmAction(`从本班次删除${name}？`,'确认删除',
      ()=>save(uid,'cancelled'),title),'work-row-action work-destructive')
    const replace = button('替换',()=>open(uid,true),'work-row-action')
    actions.append(remove,replace)
    member.append(who,actions)
    group.append(member)
  })
  if (!guide || !shift.names.length) group.append(button(shift.closed ? '未开放' : '＋ 添加',()=>open(),'work-row-action'))
  return group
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
    const term = season === 'term'
    const redraw = published && term && sheet.season === season
    if (published && !term && season === sheet.season) {
      actions.append(select)
      return actions
    }
    const hasGuides = sheet.shifts.some(shift=>shift.location !== '坐班' && shift.names.length)
    const label = !term ? (published ? '改为自由报名' : '发布下周自由报名') :
      redraw ? (hasGuides ? '重新抽签' : '导览抽签') : published ? '更新排班并抽签' : '发布下周并抽签'
    const publish = button(label,() => {
      if (hasGuides) {
        confirmAction(redraw ? '重新抽取下周导览？' : '切换下周排班模式？',redraw ? '确认重新抽签' : '确认切换',run,
          term ? '下周导览名单将替换为 6 场抽签结果，坐班名单不变。' : '下周导览名单将清空，各展厅开放自由报名。坐班名单不变。')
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
        if (!term) return message(feedback,'下周导览和坐班已开放自由报名')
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

  function cell(shift: Shift | undefined, title: string, open: boolean, preview: boolean, guiding: boolean) {
    if (preview || !shift) return el('span','work-shift-empty','—')
    if (manage) return shiftControls(shift,title,load,feedback)
    const active = !shift.closed
    const guide = shift.location !== '坐班'
    const fixed = guide && sheet.season === 'term'
    const blocked = guide && !shift.mine && (shift.names.length > 0 || guiding || !shift.eligible)
    const label = !active ? '未开放' : fixed ? (shift.mine ? '我的导览' : shift.names.length ? '' : '待安排') :
      !open ? (shift.mine ? '已报名' : '') : shift.mine ? '取消报名' :
      blocked ? (shift.names.length ? '已满' : guiding ? '已报其他厅' : '需通过考核') : '＋ 报名'
    const target = button('',async () => {
      const path = `activities/${shift.id}`
      const signup = async () => {
        await api(`${path}/registration`,{method:'PUT',signal,data:{status:shift.mine ? 'cancelled' : 'registered'}})
        await load()
      }
      target.disabled = true
      try {
        if (shift.mine) {
          confirmAction('取消报名？','取消报名',signup,title)
        } else await signup()
      } catch (error) { if (!signal.aborted) message(feedback,problem(error),true) }
      finally { target.disabled = false }
    },'work-shift')
    target.disabled = fixed || blocked || !active || !open
    if (shift.mine) target.classList.add('is-mine')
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
    heading.append(el('h2','',range),el('span','work-tag',preview ? `预览 · ${rows.length} 个时段` : seasons[season]))
    details.replaceChildren(heading)
    if (!shifts.length && !preview) {
      board.replaceChildren(el('p','work-empty','该周尚未发布排班'))
      return
    }
    const term = season==='term'
    const note = (term ? '坐班报名' : '报名') + (next ? ` ${shortDate(addDays(week,-1))} 周日 24:00 截止` : '已截止')
    const mine = shifts.filter(shift => shift.mine)
    const tours = mine.filter(shift => shift.location !== '坐班').length
    const rule = term ? (manage ? '6 场不重复 · 二厅 1 场，一厅和四厅各 2–3 场' : '导览抽签安排，调班请私信管理员') :
      '导览自由报名，每厅每场 1 人'
    const personal = manage ? '' : `我的导览 ${tours} 场 · 坐班 ${mine.length-tours} 次 · `
    details.append(el('span','work-meta',`${personal}${rule} · ${note}`))
    const contents = rows.map(({date,weekday,period,time,cells}) => {
      const day = el('div','work-shift-date',weekday)
      day.append(el('small','',shortDate(date)))
      const half = el('div','work-shift-time',period)
      half.append(el('small','',time))
      const guiding = cells.some(item=>item?.mine && item.location!=='坐班')
      return [day,half,...cells.map((shift,i) => {
        const role = posts[i] === '坐班' ? `${period}坐班` : `${hallLabel(posts[i])} · ${time}`
        return cell(shift,`${shortDate(date)} ${weekday} · ${role}`,next,preview,guiding)
      })]
    })
    const headers = posts.map(location=>{
      const [hall,show] = hallLabel(location).split(' · ')
      if (!show) return hall
      const label = el('span','',hall)
      label.append(el('span','work-shift-exhibition',show))
      return label
    })
    const table = rowsTable(['日期','时段 / 导览时间',...headers],contents,'','志愿者排班表')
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
