import { canApplyMemberAction, memberActions, volunteerCodeSummaryHeader,
  type Activity, type Member, type MemberAction, type VolunteerCodeSummary } from '../../shared/workbench'
import { currentHref, pageHref } from '../portal/routes'
import { api, apiResponse, type WorkbenchContext } from './api'
import { activityRecords } from './profile'
import { button, confirmAction, el, field, link, memberStatus, message, modal, operationButton, operationTable, roleName, value, workForm } from './ui'
import { wheelField, wheelGroup, wheelOptions } from './wheel'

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
  ],member ? '确认保存' : '确认新增',async (data) => {
    await api(member ? `team/members/${member.uid}` : 'team/members', { method:member ? 'PUT' : 'POST', data:{
      name:value(data,'name'),department:value(data,'department'),cohort:value(data,'cohort'),status:value(data,'status'),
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
    const url = URL.createObjectURL(await response.blob())
    const download = link('',url)
    download.download = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'volunteer-codes.xlsx'
    download.click()
    window.setTimeout(() => URL.revokeObjectURL(url),1000)
  }
  return JSON.parse(summary) as VolunteerCodeSummary
}

function resetVolunteerCode(member: Member) {
  confirmAction(`重新生成志愿码 · ${member.name}`, '确认重新生成', async () => {
    await downloadVolunteerCodes(`team/members/${member.uid}/volunteer-code/reset`)
  }, '新码下载为 Excel 文件，旧码立即失效。')
}

function memberOperation(member: Member, changed: () => void, removed = changed) {
  return operationButton(`${member.name} · ${member.uid}`,(dialog,next) => {
    const actions = applicableActions([member]).map((action) => button(actionLabels[action],
      () => next(() => confirmMemberAction(action,member,action === 'remove' ? removed : changed)),
      action === 'remove' ? 'work-row-action work-destructive' : 'work-row-action'))
    if (member.enabled && !member.bound) actions.unshift(button('重新生成志愿码',() => next(() => resetVolunteerCode(member)),'work-row-action'))
    return memberForm(dialog,member,changed,actions)
  },`操作 ${member.name}（${member.uid}）`)
}

export async function memberDetails(frame: HTMLElement, uid: string, ctx: WorkbenchContext) {
  const { member, history } = await api<{ member: Member; history: Activity[] }>(`team/members/${encodeURIComponent(uid)}`,{ signal:ctx.signal })
  const changed = () => ctx.go(currentHref(),true)
  const head = el('div','work-split')
  const controls = el('div','work-actions work-operations-end')
  controls.append(link('返回成员档案',pageHref('team'),'work-button'),memberOperation(member,changed,() => ctx.go(pageHref('team'),true)))
  head.append(el('h2','',member.name),controls)
  const card = el('section','work-card')
  card.append(head,el('p','work-meta',`${member.uid} · ${member.department} · ${member.cohort} · ${memberStatus[member.status]} · ${roleName[member.role]}`))
  const section = el('section','work-section')
  section.append(el('h2','','考核、导览与坐班记录'),activityRecords(history))
  frame.append(card,section)
  return frame
}

function checkBox(caption: string) {
  const input = el('input','work-select-member')
  input.type = 'checkbox'
  input.setAttribute('aria-label',caption)
  return input
}

export function memberList(frame: HTMLElement, roster: Member[], changed: () => void) {
  const filters = el('div','work-toolbar work-member-filters')
  const search = el('input')
  search.type = 'search'
  search.placeholder = '搜索姓名或 UID'
  search.setAttribute('aria-label','搜索姓名或 UID')
  const filterWheel = (key: 'department'|'cohort', label: string) => {
    const wheel = wheelField(key,label,[['',`全部${label}`],...wheelOptions(new Set(roster.map((member) => member[key])))], '')
    wheel.querySelector('legend')?.classList.add('accessible')
    return wheel
  }
  const department = filterWheel('department','部门')
  const cohort = filterWheel('cohort','批次')
  const selected = new Set<string>()
  const selectAll = checkBox('全选当前结果')
  const selection = el('div','work-actions work-member-selection')
  const count = el('span','work-selection-count')
  count.setAttribute('role','status')
  const list = el('div')
  let visible = roster
  let checkBoxes: HTMLInputElement[] = []
  const selectedMembers = () => visible.filter(({ uid }) => selected.has(uid))
  const add = operationButton('新增成员',(dialog) => memberForm(dialog,undefined,changed),'新增成员')
  selection.append(button('批量操作',() => batchMemberActions(selectedMembers(),changed),'work-button work-primary work-small'),count,
    button('取消选择',() => { chooseAll(false); selectAll.focus() },'work-row-action'))
  filters.append(search,wheelGroup(department,cohort),add)

  function updateSelection() {
    const members = selectedMembers()
    const hasSelection = members.length > 0
    selectAll.checked = visible.length > 0 && members.length === visible.length
    selectAll.indeterminate = hasSelection && !selectAll.checked
    selection.hidden = !hasSelection
    count.textContent = `已选 ${members.length} 名`
  }

  function chooseAll(checked: boolean) {
    selected.clear()
    for (const input of checkBoxes) {
      input.checked = checked
      if (checked) selected.add(input.value)
    }
    updateSelection()
  }

  function filter() {
    const keyword = search.value.trim().toLowerCase()
    const selectedDepartment = department.querySelector<HTMLInputElement>('input:checked')?.value
    const selectedCohort = cohort.querySelector<HTMLInputElement>('input:checked')?.value
    visible = roster.filter((member) => (!selectedDepartment || selectedDepartment === member.department)
      && (!selectedCohort || selectedCohort === member.cohort) && (!keyword || `${member.name} ${member.uid}`.toLowerCase().includes(keyword)))
    const visibleUids = new Set(visible.map(({ uid }) => uid))
    for (const uid of selected) if (!visibleUids.has(uid)) selected.delete(uid)
    checkBoxes = []
    const rows = visible.map((member) => {
      const select = checkBox(`选择 ${member.name}（${member.uid}）`)
      select.value = member.uid
      select.checked = selected.has(member.uid)
      select.addEventListener('change',() => {
        if (select.checked) selected.add(member.uid)
        else selected.delete(member.uid)
        updateSelection()
      })
      checkBoxes.push(select)
      return [select,member.uid,link(member.name,pageHref('team',{ member:member.uid }),'work-text-link'),member.department,member.cohort,
        memberStatus[member.status],roleName[member.role],!member.enabled ? '已停用' : member.bound ? '已绑定' : '待认领',memberOperation(member,changed)]
    })
    const table = operationTable([selectAll,'UID','姓名','部门','批次','队员状态','角色','账号'],rows,'暂无符合条件的成员')
    if (rows.length) {
      table.classList.add('work-member-table')
      table.tabIndex = 0
      table.setAttribute('role','region')
      table.setAttribute('aria-label','成员档案表')
    }
    list.replaceChildren(table)
    updateSelection()
  }

  selectAll.addEventListener('change',() => chooseAll(selectAll.checked))
  search.addEventListener('input',filter)
  for (const wheel of [department,cohort]) wheel.addEventListener('change',filter)
  frame.append(filters,selection,list)
  filter()
}
