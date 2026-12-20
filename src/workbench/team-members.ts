import { roleLabel, assessmentGroups, canApplyMemberAction, memberActions, volunteerCodeSummaryHeader,
  type ServiceHistory, type Member, type MemberAction, type VolunteerCodeSummary } from '../../shared/workbench'
import { currentHref, pageHref } from '../portal/routes'
import { api, apiResponse, type WorkbenchContext } from './api'
import { icon } from './icons'
import { activityRecords, serviceSummary } from './activity-calendar'
import { button, confirmAction, downloadFile, el, field, link, memberStatus, message, modal, operationButton, operationTable, value, workForm } from './ui'
import { wheelField, wheelGroup } from './wheel'

const actionLabels = { formalize:'转正', promote:'设为管理员', remove:'删除' } satisfies Record<MemberAction, string>

function applicableActions(members: Member[]) {
  return memberActions.filter((action) => members.every((member) => canApplyMemberAction(member,action)))
}

function applyMemberAction(members: Member[], action: string, organization?: Partial<Pick<Member,'department'|'cohort'>>) {
  return api('team/members/actions', { method:'POST', data:{ action, uids:members.map(({ uid }) => uid), ...organization } })
}

function confirmMemberAction(action: MemberAction, member: Member, changed: () => void) {
  const label = actionLabels[action]
  confirmAction(`${label} · ${member.name}`, `确认${label}`, async () => {
    await applyMemberAction([member],action)
    changed()
  }, action === 'remove' ? '移出团队并关闭账号访问。' : undefined)
}

function memberForm(dialog: HTMLDialogElement, member: Member | undefined, changed: () => void, actions?: HTMLElement[]) {
  return workForm([
    field({ name:'name',label:'真实姓名',value:member?.name,max:80 }),
    field({ name:'department',label:'所属部门',value:member?.department,max:80 }),
    field({ name:'cohort',label:'入队批次',value:member?.cohort,max:80 }),
    wheelGroup(
      wheelField('status','志愿者状态',Object.entries(memberStatus),member?.status ?? 'intern'),
      ...(member ? [wheelField('enabled','在队状态',[['true','在队'],['false','停用账号']],String(member.enabled))] : []),
    ),
    ...(member ? [wheelGroup(
      wheelField('assessmentGroup','考核分组',assessmentGroups.map(g=>[g,g || '未分组']),member.assessmentGroup),
      wheelField('examiner','考核者',[['false','否'],['true','是']],String(!!member.examiner)),
    )] : []),
  ],member ? '确认保存' : '确认新增',async (data) => {
    await api(member ? `team/members/${member.uid}` : 'team/members', { method:member ? 'PUT' : 'POST', data:{
      name:value(data,'name'),department:value(data,'department'),cohort:value(data,'cohort'),status:value(data,'status'),
      ...(member ? {assessmentGroup:value(data,'assessmentGroup'),examiner:value(data,'examiner')==='true'} : {}),
      enabled:member ? value(data,'enabled') === 'true' : true,
    } })
    dialog.close()
    changed()
  },actions)
}

function batchMemberActions(members: Member[], changed: () => void) {
  const eligible = applicableActions(members)
  const names = members.slice(0,6).map(({ name }) => name).join('、')
  modal(`批量操作 · ${members.length} 名成员`, (dialog) => {
    const content = el('div')
    content.append(workForm([
      el('p','work-meta',members.length > 6 ? `${names}等 ${members.length} 人` : names),
      field({ name:'department',label:'新部门',required:false,max:80 }),
      field({ name:'cohort',label:'新批次',required:false,max:80 }),
      ...(eligible.includes('remove') ? [el('p','work-meta','删除会将选中的成员移出团队并关闭账号访问。')] : []),
    ],[
      { label:'确认调整部门或批次',value:'organization' },
      ...eligible.map((action) => ({ label:`确认${actionLabels[action]}`,value:action,destructive:action === 'remove' })),
    ],async (data) => {
      const action = value(data,'action')
      await applyMemberAction(members,action,action === 'organization' ? {
        department:value(data,'department').trim() || undefined, cohort:value(data,'cohort').trim() || undefined,
      } : undefined)
      dialog.close()
      changed()
    }),workForm([], '导出未注册成员志愿码', async (_values,output) => {
      const { generated, registered, existing } = await downloadVolunteerCodes('team/members/volunteer-codes/export',members.map(({ uid }) => uid))
      message(output, `新生成 ${generated} 人 · 已注册跳过 ${registered} 人 · 已有有效码 ${existing} 人`)
    }))
    return content
  },true)
}

async function downloadVolunteerCodes(path: string, uids?: string[]) {
  const response = await apiResponse(path,{ method:'POST', data:uids ? { uids } : undefined })
  const summary = response.headers.get(volunteerCodeSummaryHeader)
  if (!summary) throw new Error('Missing volunteer-code export summary')
  if (response.status !== 204) {
    const filename = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'volunteer-codes.xlsx'
    await downloadFile(response,filename)
  }
  return JSON.parse(summary) as VolunteerCodeSummary
}

function resetVolunteerCode(member: Member) {
  if (member.bound) {
    modal(`找回密码 · ${member.name}（${member.uid}）`,()=>workForm([
      el('p','work-prose','请先核实私信人的身份。新志愿码有效期 30 分钟，生成后旧码立即失效。'),
    ],'生成志愿码',async (_data,_output,form)=>{
      const {code} = await api<{code:string}>(`team/members/${member.uid}/volunteer-code/recovery`,{method:'POST'})
      const text = `找回密码志愿码 ${code}，30 分钟内有效。请在登录页点击「找回密码」，填写姓名和志愿码。`
      const copy = button('复制私信内容',async ()=>{
        try { await navigator.clipboard.writeText(text); copy.textContent = '已复制' }
        catch { copy.textContent = '请手动复制上方内容' }
      },'work-button work-primary')
      form.replaceWith(el('p','work-prose',text),copy)
      copy.focus()
    }))
    return
  }
  confirmAction(`重新生成志愿码 · ${member.name}`, '确认重新生成', async () => {
    await downloadVolunteerCodes(`team/members/${member.uid}/volunteer-code/reset`)
  }, '新码下载为 Excel 文件，旧码立即失效。')
}

function memberOperation(member: Member, changed: () => void, removed = changed) {
  return operationButton(`${member.name} · ${member.uid}`,(dialog,next) => {
    const actions = applicableActions([member]).map((action) => button(actionLabels[action],
      () => next(() => confirmMemberAction(action,member,action === 'remove' ? removed : changed)),
      action === 'remove' ? 'work-row-action work-destructive' : 'work-row-action'))
    if (member.enabled) actions.unshift(button(member.bound ? '找回密码志愿码' : '重新生成志愿码',() => next(() => resetVolunteerCode(member)),'work-row-action'))
    return memberForm(dialog,member,changed,actions)
  },`操作 ${member.name}（${member.uid}）`)
}

export async function memberDetails(frame: HTMLElement, uid: string, ctx: WorkbenchContext) {
  const { member, history, imported } = await api<ServiceHistory & {member: Member}>(`team/members/${encodeURIComponent(uid)}`,{ signal:ctx.signal })
  const changed = () => ctx.go(currentHref(),true)
  const head = el('div','work-split')
  const controls = el('div','work-actions work-operations-end')
  controls.append(memberOperation(member,changed,() => ctx.go(pageHref('team'),true)))
  const identity = el('div','work-actions')
  identity.append(el('h2','',member.name),el('span','work-tag',roleLabel(member.role,member)))
  head.append(identity,controls)
  const card = el('section','work-card')
  const facts = el('dl','work-data')
  for (const [label, detail] of [
    ['UID',member.uid],
    ['所属部门',member.department],
    ['入队批次',member.cohort],
    ['队员状态',memberStatus[member.status]],
  ]) facts.append(el('dt','',label),el('dd','',detail))
  card.append(head,facts)
  const section = el('section','work-section')
  section.append(el('h2','','活动记录'),activityRecords(history))
  frame.append(link('返回成员档案',pageHref('team'),'work-team-back work-text-link'),card,serviceSummary(history,imported),section)
  return frame
}

function checkBox(caption: string) {
  const input = el('input','work-select-member')
  input.type = 'checkbox'
  input.setAttribute('aria-label',caption)
  return input
}

export function memberList(frame: HTMLElement, roster: Member[], changed: () => void) {
  const section = el('section','work-section')
  const heading = el('div','work-split')
  const add = button('新增成员',() => modal('新增成员',(dialog) => memberForm(dialog,undefined,changed)),'work-button work-primary')
  add.prepend(icon('plus'))
  heading.append(el('h2','','成员名册'),add)
  const filters = el('div','work-toolbar work-team-filters')
  const searchField = el('label','work-team-search work-field')
  const search = el('input','work-team-search-input')
  search.type = 'search'
  search.placeholder = '搜索姓名或 UID'
  searchField.append(el('span','accessible','搜索姓名或 UID'),icon('search'),search)
  const filterField = (key: 'department'|'cohort', label: string) => {
    const select = el('select')
    select.setAttribute('aria-label',label)
    select.add(new Option(`全部${label}`,''))
    for (const option of new Set(roster.map((member) => member[key]))) select.add(new Option(option,option))
    return select
  }
  const department = filterField('department','部门')
  const cohort = filterField('cohort','批次')
  filters.append(searchField,department,cohort)

  const selected = new Set<string>()
  const selectAll = checkBox('全选当前结果')
  const summary = el('div','work-split work-team-results')
  const results = el('span','work-meta')
  results.setAttribute('role','status')
  const clear = button('清除筛选',() => {
    search.value = department.value = cohort.value = ''
    search.focus()
    filter()
  },'work-row-action')
  const selection = el('div','work-actions work-member-selection')
  const count = el('span','work-selection-count')
  count.setAttribute('role','status')
  selection.append(count,button('批量操作',() => batchMemberActions(roster.filter(({ uid }) => selected.has(uid)),changed),'work-button work-primary work-small'),
    button('取消选择',() => { selectAll.focus(); chooseAll(false) },'work-row-action'))
  summary.append(results,clear,selection)

  const checkBoxes = roster.map((member) => {
    const select = checkBox(`选择 ${member.name}（${member.uid}）`)
    select.value = member.uid
    select.addEventListener('change',() => {
      if (select.checked) selected.add(member.uid)
      else selected.delete(member.uid)
      updateSelection()
    })
    return select
  })
  const table = operationTable([selectAll,'UID','姓名','部门','批次','队员状态','角色','账号'],roster.map((member,index) => {
    const status = el('span','work-tag',!member.enabled ? '已停用' : member.bound ? '已绑定' : '待认领')
    status.dataset.tone = !member.enabled ? 'muted' : member.bound ? 'accent' : 'warning'
    return [checkBoxes[index],member.uid,link(member.name,pageHref('team',{ member:member.uid }),'work-text-link'),
      member.department,member.cohort,memberStatus[member.status],roleLabel(member.role,member),status,memberOperation(member,changed)]
  }),'暂无成员档案')
  if (roster.length) {
    table.classList.add('work-member-table')
    table.setAttribute('aria-label','成员档案表')
  }
  const rows = table.querySelectorAll<HTMLTableRowElement>('tbody tr')
  const keys = roster.map(({ name, uid }) => `${name} ${uid}`.toLowerCase())
  const empty = el('p','work-empty','暂无符合筛选条件的成员')
  let visible = checkBoxes

  function updateSelection() {
    const hasSelection = selected.size > 0
    selectAll.checked = hasSelection && selected.size === visible.length
    selectAll.indeterminate = hasSelection && !selectAll.checked
    selection.hidden = !hasSelection
    count.textContent = `已选 ${selected.size} 名`
  }

  function chooseAll(checked: boolean) {
    selected.clear()
    for (const input of visible) {
      input.checked = checked
      if (checked) selected.add(input.value)
    }
    updateSelection()
  }

  function filter() {
    const keyword = search.value.trim().toLowerCase()
    const selectedDepartment = department.value
    const selectedCohort = cohort.value
    visible = checkBoxes.filter((select,index) => {
      const member = roster[index]
      const matches = (!selectedDepartment || selectedDepartment === member.department)
        && (!selectedCohort || selectedCohort === member.cohort) && (!keyword || keys[index].includes(keyword))
      rows[index].hidden = !matches
      if (!matches && selected.delete(member.uid)) select.checked = false
      return matches
    })
    const filtering = Boolean(keyword || selectedDepartment || selectedCohort)
    results.textContent = filtering ? `找到 ${visible.length} 名成员` : `共 ${roster.length} 名成员`
    clear.hidden = !filtering
    empty.hidden = !filtering || visible.length > 0
    table.hidden = !empty.hidden
    updateSelection()
  }

  selectAll.addEventListener('change',() => chooseAll(selectAll.checked))
  search.addEventListener('input',filter)
  department.addEventListener('change',filter)
  cohort.addEventListener('change',filter)
  section.append(heading,filters,summary,table,empty)
  frame.append(section)
  filter()
}
