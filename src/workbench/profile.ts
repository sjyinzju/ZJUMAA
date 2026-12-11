import { activityNames, activityTypes, type Account, type Activity } from '../../shared/workbench'
import { pageHref } from '../portal/routes'
import { api, type WorkbenchContext } from './api'
import { attendanceName, displayDate, el, field, link, memberStatus, message, operationButton, page, registrationName, roleName, rowsTable, value, workForm } from './ui'

export function activityRecords(history: Activity[]) {
  return rowsTable(['活动','类别','时间','报名','参与情况','结果'], history.map((record) => [record.title,
    activityNames[record.type], displayDate(record.startsAt), record.registration ? registrationName[record.registration] : '—',
    record.attendance ? attendanceName[record.attendance] : '—', record.result || '—']), '暂无活动记录')
}

export async function profile(ctx: WorkbenchContext) {
  const { account, history } = await api<{ account: Account; history: Activity[] }>('profile',{ signal:ctx.signal })
  const frame = page('个人中心')
  const panel = el('section','work-card')
  const head = el('div','work-split')
  const controls = el('div','work-actions work-operations-end')
  controls.append(el('span','work-tag',roleName[account.role]))
  if (account.member) controls.append(link('个人云文档',pageHref('knowledge',{ view:'mine' }),'work-text-link'))
  head.append(el('h2','',account.name),controls)
  const summary = el('dl','work-data')
  const facts = [['UID',account.uid], ['账号身份',roleName[account.role]]]
  if (account.member) facts.push(['所属部门',account.member.department],['入队批次',account.member.cohort],['队员状态',memberStatus[account.member.status]])
  for (const [name,text] of facts) summary.append(el('dt','',name),el('dd','',text))
  controls.append(operationButton('账号设置',(dialog) => {
    const fields = [field({ name:'currentPassword',label:'当前密码',type:'password',autocomplete:'current-password',min:8,max:128 })]
    if (account.role === 'visitor') fields.unshift(field({ name:'username',label:'用户名',autocomplete:'username',value:account.name,max:48 }))
    fields.push(field({ name:'newPassword',label:'新密码',type:'password',autocomplete:'new-password',required:false,min:8,max:128 }))
    return workForm(fields,'保存',async (data,notice) => {
      const username = value(data,'username') || undefined
      const newPassword = value(data,'newPassword') || undefined
      if (!newPassword && (!username || account.name === username)) { message(notice,'请填写要更改的内容'); return }
      const changed = await api<{ loginAgain: boolean }>('account',{ method:'PATCH',data:{ currentPassword:value(data,'currentPassword'),username,newPassword } })
      dialog.close()
      if (changed.loginAgain) { ctx.setAccount(null); ctx.go(pageHref('login'),true) }
      else {
        account.name = username ?? account.name
        head.querySelector('h2')!.textContent = account.name
        ctx.setAccount(account)
      }
    })
  },'账号设置'))
  panel.append(head,summary)
  frame.append(panel)
  if (account.member) {
    const stats = el('div','work-stats')
    for (const type of activityTypes) {
      const metric = el('div','work-stat')
      metric.append(el('strong','',String(history.filter((item) => item.type === type && item.attendance === 'attended').length)), el('span','',`${activityNames[type]}已参加`))
      stats.append(metric)
    }
    const records = el('section','work-section')
    records.append(el('h2','','活动记录'), activityRecords(history))
    frame.append(stats,records)
  }
  return frame
}
