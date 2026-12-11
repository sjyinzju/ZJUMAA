import { canApplyMemberAction, memberActions, type Activity, type Member, type MemberAction, type Role } from '../../shared/workbench'
import { currentHref, pageHref } from '../portal/routes'
import { api, type WorkbenchContext } from './api'
import { activityRecords } from './profile'
import { button, confirmAction, el, field, link, memberStatus, message, modal, operationButton, operationTable, roleName, value, workForm } from './ui'
import { wheelField, wheelGroup, wheelOptions } from './wheel'

const actionLabels = { formalize:'转正', promote:'设为管理员', remove:'删除' } satisfies Record<MemberAction, string>

function runMemberAction(action: MemberAction, members: Member[], changed: () => void) {
  const label = actionLabels[action]
  const target = members.length === 1 ? members[0].name : `${members.length} 名成员`
  const names = members.slice(0, 6).map(({ name }) => name).join('、')
  const people = members.length > 6 ? `${names}等 ${members.length} 人。` : `${names}。`
  const detail = action === 'remove' ? `移出团队并关闭账号访问。${people}` : members.length > 1 ? people : undefined
  confirmAction(`${label} · ${target}`, `确认${label}`, async () => {
    await api('team/members/actions', { method:'POST', data:{ action, uids:members.map(({ uid }) => uid) } })
    changed()
  }, detail)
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

function editOrganization(members: Member[], changed: () => void) {
  modal(`调整组织 · ${members.length} 名成员`, (dialog) => workForm([
    el('p','work-prose','填写要调整的部门或批次。'),
    field({ name:'department',label:'新部门',required:false,max:80 }),
    field({ name:'cohort',label:'新批次',required:false,max:80 }),
  ],'确认调整',async (data) => {
    await api('team/members/actions', { method:'POST', data:{ action:'organization', uids:members.map(({ uid }) => uid),
      department:value(data,'department').trim() || undefined, cohort:value(data,'cohort').trim() || undefined,
    } })
    dialog.close()
    changed()
  }))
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

function actionButtons(members: Member[], run: (action: MemberAction) => void) {
  return memberActions.filter((action) => members.every((member) => canApplyMemberAction(member,action))).map((action) =>
    button(actionLabels[action], () => run(action), action === 'remove' ? 'work-row-action work-destructive' : 'work-row-action'))
}

function memberOperation(member: Member, changed: () => void, removed = changed) {
  return operationButton(`${member.name} · ${member.uid}`,(dialog,next) => {
    const actions = actionButtons([member],(action) => next(() => runMemberAction(action,[member],action === 'remove' ? removed : changed)))
    if (member.enabled && !member.bound) actions.unshift(button('生成认领链接',() => next(() => invitation(member)),'work-row-action'))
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
  const controls = el('div','work-actions work-operations-end')
  const count = el('span','work-selection-count')
  count.setAttribute('role','status')
  const list = el('div')
  let visible = roster
  let checkBoxes: HTMLInputElement[] = []
  const selectedMembers = () => visible.filter(({ uid }) => selected.has(uid))
  const add = operationButton('新增成员',(dialog) => memberForm(dialog,undefined,changed),'新增成员')
  const batch = operationButton('批量操作',(dialog,next) => {
    const members = selectedMembers()
    const actions = el('div','work-actions')
    actions.append(button('调整部门或批次',() => next(() => editOrganization(members,changed)),'work-row-action'),
      ...actionButtons(members,(action) => next(() => runMemberAction(action,members,changed))),
      button('取消选择',() => { dialog.close(); chooseAll(false); add.focus() },'work-row-action'))
    return actions
  },'批量操作')
  controls.append(count,add,batch)
  filters.append(search,wheelGroup(department,cohort),controls)

  function updateSelection() {
    const members = selectedMembers()
    const hasSelection = members.length > 0
    selectAll.checked = visible.length > 0 && members.length === visible.length
    selectAll.indeterminate = hasSelection && !selectAll.checked
    add.hidden = hasSelection
    batch.hidden = !hasSelection
    count.hidden = !hasSelection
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
  frame.append(filters,list)
  filter()
}
