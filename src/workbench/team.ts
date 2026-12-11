import './team.css'
import { activityNames, activityTypes, attendances, registrationStatuses, type Activity, type ImportSummary, type Member, type RegistrationApplication, type Registration, type RosterIssue } from '../../shared/workbench'
import { currentHref, pageHref } from '../portal/routes'
import { api, type WorkbenchContext } from './api'
import { icon } from './icons'
import { memberDetails, memberList } from './team-members'
import { attendanceName, button, confirmAction, displayDate, el, field, fromLocalDate, link, localDate, message, modal, operationButton, operationTable, page, registrationName, roleName, value, workForm } from './ui'
import { wheelField, wheelGroup } from './wheel'

interface Team {
  members: Member[]
  pending: RegistrationApplication[]
  rejected: RegistrationApplication[]
  issues: RosterIssue[]
  summary: { type: Activity['type']; activities: number; registered: number; attended: number }[]
  allowImport: boolean
}

function frameAt(selected: string) {
  const frame = page('团队管理','维护成员档案、处理入队申请和安排志愿活动。')
  const tabs = el('nav','work-tabs')
  tabs.setAttribute('aria-label','团队管理栏目')
  for (const [id,title] of [['','成员档案'],['review','名单与审核'],['activities','活动管理']]) {
    const item = link(title,pageHref('team',id ? { view:id } : undefined))
    if (id === selected) item.setAttribute('aria-current','page')
    tabs.append(item)
  }
  frame.append(tabs)
  return frame
}

function state(text: string, tone: 'accent' | 'warning' | 'muted') {
  const tag = el('span','work-tag',text)
  tag.dataset.tone = tone
  return tag
}

function approve(item: RegistrationApplication, members: Member[], changed: () => void) {
  modal(`审核 ${item.name}`, (dialog) => {
    if (item.role === 'admin') return el('p','work-prose','请先在成员档案授予管理员资格，再发放个人志愿码。')
    if (members.some(({ name }) => name === item.name)) {
      return el('p','work-prose','名册已有同名档案，请先核对身份。确属不同成员时，可在成员档案新增后发码。')
    }
    return workForm([
      el('p','work-meta',`${item.department} · ${item.cohort}`),
      el('p','work-prose','通过后将创建实习志愿者档案，分配 UID 并开通个人文件夹。'),
    ], '确认通过', async () => {
      await api(`team/pending/${item.id}/approve`,{ method:'POST' })
      dialog.close()
      changed()
    })
  },true)
}

function applicationActions(item: RegistrationApplication, members: Member[], changed: () => void) {
  return operationButton(`${item.name}的注册申请`,(_dialog,next) => {
    const actions = el('div','work-actions')
    const request = `team/pending/${item.id}`
    if (item.state === 'pending') {
      actions.append(button('通过',() => next(() => approve(item,members,changed)),'work-row-action'),
        button('拒绝',() => next(() => confirmAction(`拒绝 ${item.name} 的申请`,'确认拒绝',async () => {
          await api(`${request}/reject`,{ method:'POST' })
          changed()
        })),'work-row-action'))
    }
    actions.append(button('删除',() => next(() => confirmAction(`删除 ${item.name} 的申请`,'确认删除',async () => {
      await api(request,{ method:'DELETE' })
      changed()
    })),'work-row-action work-destructive'))
    return actions
  })
}

function review(frame: HTMLElement, data: Team, ctx: WorkbenchContext, changed: () => void) {
  const pending = el('section','work-section')
  const heading = el('div','work-split')
  heading.append(el('h2','','待审核申请'))
  if (data.allowImport) {
    const importRoster = button('导入 Excel 名单',() => modal('导入 Excel 名单',() => workForm([
      field({ name:'file',label:'名单文件',type:'file',accept:'.xlsx' }),
    ],'导入名单',async (input,output,form) => {
      const result = await api<ImportSummary>('team/roster',{ method:'POST',data:input })
      message(output,`新增 ${result.added} 人，已有 ${result.existing} 人，待核对 ${result.issues} 条。`)
      form.reset()
      if (result.added || result.issues) renderRecords(await api<Team>('team',{ signal:ctx.signal }))
    })),'work-button work-primary')
    importRoster.prepend(icon('upload'))
    heading.append(importRoster)
  }
  const pendingList = el('div')
  pending.append(heading,pendingList)
  const issues = el('section','work-section')
  const rejected = el('details','work-card work-team-history')
  const rejectedHeading = el('summary')
  const rejectedList = el('div')
  rejectedHeading.append(el('span','','已拒绝申请'))
  const rejectedCount = el('span','work-tag')
  rejectedCount.dataset.tone = 'muted'
  rejectedHeading.append(rejectedCount)
  rejected.append(rejectedHeading,rejectedList)

  function renderRecords(team: Team) {
    const applications = (list: RegistrationApplication[], empty: string) => operationTable(['姓名','部门','批次','申请身份','申请时间'],
      list.map((item) => [
        item.name,item.department,item.cohort,roleName[item.role],displayDate(item.createdAt),
        applicationActions(item,team.members,changed),
      ]),empty)
    pendingList.replaceChildren(applications(team.pending,'暂无待审核的注册申请'))
    rejected.hidden = !team.rejected.length
    rejectedCount.textContent = String(team.rejected.length)
    rejectedList.replaceChildren(applications(team.rejected,'暂无已拒绝的申请'))
    issues.hidden = !team.issues.length
    const issuesTable = operationTable(['来源','原值','原因'],team.issues.map((issue) => [
      `${issue.source.sheet} · 第 ${issue.source.row} 行`,Object.entries(issue.source.values).filter(([,text])=>text).map(([key,text])=>`${key} ${text}`).join(' · '),issue.reason,
      operationButton('标记为已处理',(dialog) => workForm([el('p','work-prose',`${issue.source.sheet} · 第 ${issue.source.row} 行`)],'确认',async () => {
        await api(`team/roster/issues/${issue.fingerprint}/resolve`,{method:'POST'})
        dialog.close()
        changed()
      }),`操作第 ${issue.source.row} 行名单记录`),
    ]))
    issuesTable.classList.add('work-team-issues-table')
    issues.replaceChildren(el('h2','','待核对的名单记录'),issuesTable)
  }
  renderRecords(data)
  frame.append(pending,issues,rejected)
}

function activityForm(dialog: HTMLDialogElement, activity: Activity | undefined, changed: () => void) {
  return workForm([
    wheelField('type','活动类别',Object.entries(activityNames),activity?.type ?? activityTypes[0]),
    field({ name:'title',label:'标题',value:activity?.title,max:120 }),
    field({ name:'description',label:'活动说明',type:'textarea',value:activity?.description,required:false,max:4000 }),
    field({ name:'location',label:'地点',value:activity?.location,max:180 }),
    field({ name:'startsAt',label:'开始时间（北京时间）',type:'datetime-local',value:localDate(activity?.startsAt ?? null) }),
    field({ name:'endsAt',label:'结束时间',type:'datetime-local',required:false,value:localDate(activity?.endsAt ?? null) }),
    field({ name:'signupUntil',label:'报名截止',type:'datetime-local',required:false,value:localDate(activity?.signupUntil ?? null) }),
    wheelField('published','发布状态',[['false','草稿'],['true','已发布']],String(activity?.published ?? true)),
  ],'保存活动',async (data) => {
    await api(activity ? `team/activities/${activity.id}` : 'team/activities',{ method:activity ? 'PUT' : 'POST',data:{
      type:value(data,'type'),title:value(data,'title'),description:value(data,'description'),location:value(data,'location'),
      startsAt:fromLocalDate(value(data,'startsAt')),endsAt:fromLocalDate(value(data,'endsAt')),signupUntil:fromLocalDate(value(data,'signupUntil')),
      published:value(data,'published') === 'true',
    } })
    dialog.close()
    changed()
  })
}

function registrationForm(dialog: HTMLDialogElement, activity: string, row: Registration, changed: () => void) {
  return workForm([
    wheelGroup(
      wheelField('status','报名状态',registrationStatuses.map((status)=>[status,registrationName[status]]),row.status),
      wheelField('attendance','参与情况',attendances.map((status)=>[status,attendanceName[status]]),row.attendance),
    ),
    field({name:'result',label:'结果与备注',type:'textarea',required:false,value:row.result,max:1000}),
  ],'保存记录',async (data)=>{
    await api(`team/activities/${activity}/registrations/${row.uid}`,{method:'PUT',data:{
      status:value(data,'status'),attendance:value(data,'attendance'),result:value(data,'result'),
    }})
    dialog.close()
    changed()
  })
}

async function teamActivities(ctx: WorkbenchContext, id: string | undefined, changed: () => void) {
  const frame = frameAt('activities')
  const section = el('section','work-section')
  const heading = el('div','work-split')
  section.append(heading)
  if (id) {
    const list = await api<Registration[]>(`team/activities/${encodeURIComponent(id)}/registrations`,{signal:ctx.signal})
    heading.append(el('h2','','报名与参与记录'))
    section.append(operationTable(['UID','姓名','部门','报名','参与情况','结果'],list.map((row)=>[row.uid,row.name,row.department,
      state(registrationName[row.status],row.status === 'registered' ? 'accent' : 'muted'),
      state(attendanceName[row.attendance],row.attendance === 'attended' ? 'accent' : row.attendance === 'pending' ? 'warning' : 'muted'),row.result || '—',
      button('登记',() => modal(`登记 ${row.name}`,(dialog) => registrationForm(dialog,id,row,changed)),'work-button work-small'),
    ]),'暂无报名记录'))
    frame.append(link('返回活动管理',pageHref('team',{ view:'activities' }),'work-team-back work-text-link'),section)
    return frame
  }
  const list = await api<Activity[]>('team/activities',{ signal:ctx.signal })
  const create = button('新建活动',() => modal('新建活动',(dialog) => activityForm(dialog,undefined,changed)),'work-button work-primary')
  create.prepend(icon('plus'))
  heading.append(el('h2','','志愿活动'),create)
  section.append(operationTable(['活动','类别','开始时间','发布状态','报名名单'],list.map((row) => {
    const registrations = link(`${row.count ?? 0} 人`,pageHref('team',{ view:'activities',activity:row.id }),'work-text-link')
    registrations.setAttribute('aria-label',`查看${row.title}的报名名单，${row.count ?? 0} 人`)
    const edit = button('编辑',() => modal(`编辑活动 · ${row.title}`,(dialog) => activityForm(dialog,row,changed)),'work-button work-small')
    edit.setAttribute('aria-label',`编辑活动 ${row.title}`)
    return [row.title,activityNames[row.type],displayDate(row.startsAt),state(row.published ? '已发布' : '草稿',row.published ? 'accent' : 'muted'),registrations,edit]
  }),'暂无活动，创建后可在这里查看报名。'))
  frame.append(section)
  return frame
}

export async function team(ctx: WorkbenchContext, params: URLSearchParams) {
  const changed = () => ctx.go(currentHref(),true)
  const member = params.get('member')
  const view = params.get('view')
  if (member) return memberDetails(frameAt(''),member,ctx)
  if (view === 'activities') return teamActivities(ctx,params.get('activity') ?? undefined,changed)
  const data = await api<Team>('team',{signal:ctx.signal})
  const frame = frameAt(view === 'review' ? 'review' : '')
  if (view === 'review') review(frame,data,ctx,changed)
  else {
    const stats = el('div','work-stats')
    for (const type of activityTypes) {
      const item = data.summary.find((row)=>row.type===type)
      const metric = el('div','work-stat')
      metric.append(el('span','',`${activityNames[type]}活动`),el('strong','',String(item?.activities ?? 0)),
        el('small','',`报名 ${item?.registered ?? 0} · 参加 ${item?.attended ?? 0}`))
      stats.append(metric)
    }
    frame.append(stats)
    memberList(frame,data.members,changed)
  }
  return frame
}
