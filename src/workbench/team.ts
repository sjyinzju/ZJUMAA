import { activityNames, activityTypes, attendances, registrationStatuses, type Activity, type ImportSummary, type Member, type PendingAccount, type Registration, type Role, type RosterIssue } from '../../shared/workbench'
import { currentHref, pageHref } from '../portal/routes'
import { api, type WorkbenchContext } from './api'
import { activityRecords } from './profile'
import { attendanceName, button, displayDate, el, field, fromLocalDate, link, localDate, memberStatus, message, modal, page, registrationName, roleName, rowsTable, value, workForm } from './ui'
import { wheelField, wheelGroup, wheelOptions } from './wheel'

interface Team {
  members: Member[]
  pending: PendingAccount[]
  issues: RosterIssue[]
  summary: { type: Activity['type']; activities: number; registered: number; attended: number }[]
  allowImport: boolean
}

function frameAt(selected: string) {
  const frame = page('团队管理')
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

function editMember(member: Member | undefined, changed: () => void) {
  modal(member ? `编辑 ${member.uid}` : '新增成员', (dialog) => {
    const valueOr = (key: 'name'|'department'|'cohort') => member?.[key] ?? ''
    return workForm([
      field({ name:'name',label:'真实姓名',value:valueOr('name'),max:80 }),
      field({ name:'department',label:'所属部门',value:valueOr('department'),max:80 }),
      field({ name:'cohort',label:'入队批次',value:valueOr('cohort'),max:80 }),
      wheelGroup(
        wheelField('status','志愿者状态',Object.entries(memberStatus),member?.status ?? 'intern'),
        wheelField('role','系统身份',[['volunteer','志愿者'],['admin','管理员']],member?.role ?? 'volunteer'),
        ...(member ? [wheelField('enabled','在队状态',[['true','在队'],['false','停用账号']],String(member.enabled))] : []),
      ),
    ],'保存档案',async (data) => {
      await api(member ? `team/members/${member.uid}` : 'team/members', { method:member ? 'PUT' : 'POST', data:{
        name:value(data,'name'),department:value(data,'department'),cohort:value(data,'cohort'),status:value(data,'status'),role:value(data,'role'),
        enabled:member ? value(data,'enabled') === 'true' : true,
      } })
      dialog.close()
      changed()
    })
  })
}

function invitation(member: Member) {
  modal(`邀请 ${member.name} 认领`, (dialog) => workForm([], '生成私有链接', async (_data,output,form) => {
    const { token, role } = await api<{ token: string; role: Role }>(`team/members/${member.uid}/invitation`,{ method:'POST' })
    const code = el('input','work-invite')
    code.value = new URL(pageHref('register',{ role },token),location.origin).href
    code.readOnly = true
    code.setAttribute('aria-label','认领链接')
    const copy = button('复制链接',async () => {
      try {
        await navigator.clipboard.writeText(code.value)
        copy.textContent = '已复制'
      } catch {
        code.focus()
        code.select()
        message(output,'已选中链接')
      }
    },'work-button work-primary')
    form.replaceChildren(el('p','','私下发给成员本人，三天内使用。'),code,copy,output)
    code.focus()
    code.select()
    dialog.addEventListener('close',() => { code.value = '' }, { once:true })
  }))
}

async function memberDetails(uid: string, ctx: WorkbenchContext) {
  const { member, history } = await api<{ member: Member; history: Activity[] }>(`team/members/${encodeURIComponent(uid)}`,{ signal:ctx.signal })
  const frame = frameAt('')
  const head = el('div','work-split')
  const controls = el('div','work-actions')
  controls.append(link('返回成员档案',pageHref('team'),'work-button'),button('编辑档案',() => editMember(member,() => ctx.go(currentHref(),true))))
  if (member.enabled && !member.bound) controls.append(button('生成认领链接',() => invitation(member),'work-button work-primary'))
  head.append(el('h2','',member.name),controls)
  const card = el('section','work-card')
  card.append(head,el('p','work-meta',`${member.uid} · ${member.department} · ${member.cohort} · ${memberStatus[member.status]} · ${roleName[member.role]}`))
  const section = el('section','work-section')
  section.append(el('h2','','考核、导览与坐班记录'),activityRecords(history))
  frame.append(card,section)
  return frame
}

function approve(item: PendingAccount, members: Member[], changed: () => void) {
  const open = members.filter((member) => member.enabled && !member.bound && (item.role !== 'admin' || member.role === 'admin'))
  const matches = open.filter((member) => item.name === member.name && item.department === member.department && item.cohort === member.cohort)
  modal(`审核 ${item.name}`, (dialog) => {
    if (!open.length) return el('p','work-empty','请先补录可绑定的成员档案')
    const records = open.map((m) => [m.uid,`${m.uid}　${m.name} · ${m.department} · ${m.cohort}`] as const)
    const member = wheelField('uid','确认本人档案',records,matches.length === 1 ? matches[0].uid : undefined)
    return workForm([member], '审核通过', async (data) => {
      await api(`team/pending/${item.id}/approve`,{ method:'POST',data:{ uid:value(data,'uid') } })
      dialog.close()
      changed()
    })
  })
}

function review(frame: HTMLElement, data: Team, ctx: WorkbenchContext, changed: () => void) {
  const pending = el('section','work-section')
  const issues = el('section','work-section')
  function renderRecords(team: Team) {
    pending.replaceChildren(el('h2','','待审核账号'), rowsTable(['姓名','部门','批次','申请身份','操作'],team.pending.map((item) => [
      item.name,item.department,item.cohort,roleName[item.role],button('审核',() => approve(item,team.members,changed),'work-button work-small'),
    ])))
    issues.hidden = !team.issues.length
    issues.replaceChildren(el('h2','','待核对的名单记录'), rowsTable(['来源','原值','原因','操作'],team.issues.map((issue) => [
      `${issue.source.sheet} · 第 ${issue.source.row} 行`,Object.entries(issue.source.values).filter(([,text])=>text).map(([key,text])=>`${key} ${text}`).join(' · '),issue.reason,
      button('标记已处理',()=>modal('标记为已处理',(dialog)=>workForm([],'确认',async ()=>{
        await api(`team/roster/issues/${issue.fingerprint}/resolve`,{method:'POST'}); dialog.close(); changed()
      })),'work-button work-small'),
    ])))
  }
  renderRecords(data)
  frame.append(pending)
  if (data.allowImport) {
    const roster = el('section','work-card work-section')
    roster.append(el('h2','','Excel 名单导入'),workForm([field({ name:'file',label:'名单文件',type:'file',accept:'.xlsx' })],'导入名单',async (input,output,form) => {
      const result = await api<ImportSummary>('team/roster',{ method:'POST',data:input })
      message(output,`新增 ${result.added} 人，已有 ${result.existing} 人，待核对 ${result.issues} 条。`)
      form.reset()
      if (result.added || result.issues) renderRecords(await api<Team>('team',{signal:ctx.signal}))
    }))
    frame.append(roster)
  }
  frame.append(issues)
}

function members(frame: HTMLElement, data: Team, changed: () => void) {
  const controls = el('div','work-toolbar')
  const search = el('input')
  search.type = 'search'
  search.placeholder = '搜索姓名或 UID'
  search.setAttribute('aria-label','搜索姓名或 UID')
  const filterWheel = (key: 'department'|'cohort', label: string) => wheelField(key,label,
    [['',`全部${label}`],...wheelOptions(new Set(data.members.map((member) => member[key])))], '')
  const department = filterWheel('department','部门')
  const cohort = filterWheel('cohort','批次')
  controls.append(search,wheelGroup(department,cohort),button('新增成员',() => editMember(undefined,changed),'work-button work-primary'))
  const list = el('div')
  function filter() {
    const keyword = search.value.trim().toLowerCase()
    const selectedDepartment = department.querySelector<HTMLInputElement>('input:checked')?.value
    const selectedCohort = cohort.querySelector<HTMLInputElement>('input:checked')?.value
    const rows = data.members.filter((m) => (!selectedDepartment || selectedDepartment === m.department) && (!selectedCohort || selectedCohort === m.cohort)
      && (!keyword || `${m.name} ${m.uid}`.toLowerCase().includes(keyword)))
    list.replaceChildren(rowsTable(['UID','姓名','部门','批次','队员状态','角色','账号'],rows.map((m) => [m.uid,
      link(m.name,pageHref('team',{ member:m.uid }),'work-text-link'),m.department,m.cohort,memberStatus[m.status],roleName[m.role],
      !m.enabled ? '已停用' : m.bound ? '已绑定' : '待认领',
    ]), '暂无符合条件的成员'))
  }
  search.addEventListener('input',filter)
  for (const wheel of [department,cohort]) wheel.addEventListener('change',filter)
  frame.append(controls,list)
  filter()
}

function editActivity(activity: Activity | undefined, changed: () => void) {
  modal(activity ? '编辑活动' : '创建活动',(dialog) => workForm([
    wheelField('type','活动类别',Object.entries(activityNames),activity?.type ?? activityTypes[0]),
    field({ name:'title',label:'标题',value:activity?.title,max:120 }),
    field({ name:'description',label:'活动说明',type:'textarea',value:activity?.description,required:false,max:4000 }),
    field({ name:'location',label:'地点',value:activity?.location,max:180 }),
    field({ name:'startsAt',label:'开始时间（北京时间）',type:'datetime-local',value:localDate(activity?.startsAt ?? null) }),
    field({ name:'endsAt',label:'结束时间',type:'datetime-local',required:false,value:localDate(activity?.endsAt ?? null) }),
    field({ name:'signupUntil',label:'报名截止',type:'datetime-local',required:false,value:localDate(activity?.signupUntil ?? null) }),
    wheelField('published','发布状态',[['false','草稿'],['true','已发布']],String(activity?.published ?? false)),
  ],'保存活动',async (data) => {
    await api(activity ? `team/activities/${activity.id}` : 'team/activities',{ method:activity ? 'PUT' : 'POST',data:{
      type:value(data,'type'),title:value(data,'title'),description:value(data,'description'),location:value(data,'location'),
      startsAt:fromLocalDate(value(data,'startsAt')),endsAt:fromLocalDate(value(data,'endsAt')),signupUntil:fromLocalDate(value(data,'signupUntil')),
      published:value(data,'published') === 'true',
    } })
    dialog.close()
    changed()
  }))
}

function manageRegistration(activity: string, row: Registration, changed: () => void) {
  modal(`登记 ${row.name}`,(dialog) => workForm([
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
  }))
}

async function teamActivities(ctx: WorkbenchContext, id: string | undefined, changed: () => void) {
  const frame = frameAt('activities')
  if (id) {
    const list = await api<Registration[]>(`team/activities/${encodeURIComponent(id)}/registrations`,{signal:ctx.signal})
    const toolbar = el('div','work-split')
    toolbar.append(el('h2','','报名与参与记录'),link('返回活动管理',pageHref('team',{ view:'activities' }),'work-button'))
    frame.append(toolbar,rowsTable(['UID','姓名','部门','报名','参与情况','结果','操作'],list.map((row)=>[row.uid,row.name,row.department,
      registrationName[row.status],attendanceName[row.attendance],row.result || '—',button('登记',()=>manageRegistration(id,row,changed),'work-button work-small'),
    ])))
    return frame
  }
  const list = await api<Activity[]>('team/activities',{ signal:ctx.signal })
  const toolbar = el('div','work-toolbar')
  toolbar.append(button('新建活动',()=>editActivity(undefined,changed),'work-button work-primary'))
  frame.append(toolbar,rowsTable(['活动','类别','开始时间','发布状态','报名','操作'],list.map((row)=>{
    const actions=el('div','work-actions')
    actions.append(link('报名名单',pageHref('team',{ view:'activities',activity:row.id }),'work-text-link'),button('编辑',()=>editActivity(row,changed),'work-button work-small'))
    return [row.title,activityNames[row.type],displayDate(row.startsAt),row.published ? '已发布':'草稿',String(row.count ?? 0),actions]
  })))
  return frame
}

export async function team(ctx: WorkbenchContext, params: URLSearchParams) {
  const changed = () => ctx.go(currentHref(),true)
  const member = params.get('member')
  const view = params.get('view')
  if (member) return memberDetails(member,ctx)
  if (view === 'activities') return teamActivities(ctx,params.get('activity') ?? undefined,changed)
  const data = await api<Team>('team',{signal:ctx.signal})
  const frame = frameAt(view === 'review' ? 'review' : '')
  if (view === 'review') review(frame,data,ctx,changed)
  else {
    const stats = el('div','work-stats')
    for (const type of activityTypes) {
      const item = data.summary.find((row)=>row.type===type)
      const metric = el('div','work-stat')
      metric.append(el('strong','',String(item?.activities ?? 0)),el('span','',`${activityNames[type]}活动 · ${item?.registered ?? 0} 报名 · ${item?.attended ?? 0} 参加`))
      stats.append(metric)
    }
    frame.append(stats)
    members(frame,data,changed)
  }
  return frame
}
