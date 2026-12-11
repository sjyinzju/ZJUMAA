import { activityNames, activityTypes, type Account, type Activity } from '../../shared/workbench'
import './profile.css'
import { pageHref } from '../portal/routes'
import { api, type WorkbenchContext } from './api'
import goosePhoto from './goose.webp'
import { icon } from './icons'
import { attendanceName, button, displayDate, el, field, link, memberStatus, message, modal, page, registrationName, roleName, rowsTable, value, workForm } from './ui'

export function activityRecords(history: Activity[]) {
  return rowsTable(['活动','类别','时间','报名','参与情况','结果'], history.map((record) => [record.title,
    activityNames[record.type], displayDate(record.startsAt), record.registration ? registrationName[record.registration] : '—',
    record.attendance ? attendanceName[record.attendance] : '—', record.result || '—']), '暂无活动记录','活动记录')
}

export async function profile(ctx: WorkbenchContext) {
  const { account, history } = await api<{ account: Account; history: Activity[] }>('profile',{ signal:ctx.signal })
  const frame = page('个人中心',account.member ? '查看个人档案与馆内志愿服务记录。' : '查看个人档案与管理账号。')
  const heading = frame.querySelector('header')!
  const cover = el('section','work-profile-cover')
  const portrait = el('div','work-profile-welcome')
  const displayName = el('h2','',account.name)
  portrait.append(el('span','work-profile-role',roleName[account.role]),displayName)
  if (account.member) {
    const documents = link('个人云文档',pageHref('knowledge',{ view:'mine' }),'work-profile-link')
    documents.prepend(icon('document'))
    documents.append(icon('arrow'))
    portrait.append(documents)
  }
  const artwork = el('figure','work-profile-art')
  const image = el('img')
  image.src = goosePhoto
  image.alt = ''
  image.decoding = 'async'
  artwork.append(image,el('figcaption','','馆藏 · 战国雁形尊'))
  cover.append(artwork,portrait)

  const settings = button('账号设置',() => modal('账号设置',(dialog) => {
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
        displayName.textContent = account.name
        ctx.setAccount(account)
      }
    })
  }))
  settings.prepend(icon('settings'))
  settings.setAttribute('aria-haspopup','dialog')
  heading.append(settings)

  const dashboard = el('div','work-profile-dashboard')
  const panel = el('section','work-card work-profile-summary')
  const summary = el('dl','work-data')
  const facts = [['UID',account.uid], ['账号身份',roleName[account.role]]]
  if (account.member) facts.push(['所属部门',account.member.department],['入队批次',account.member.cohort],['队员状态',memberStatus[account.member.status]])
  for (const [label,text] of facts) summary.append(el('dt','',label),el('dd','',text))
  panel.append(el('h2','',account.member ? '成员档案' : '账号档案'),summary)
  dashboard.append(panel)
  frame.append(cover,dashboard)
  if (account.member) {
    const service = el('section','work-card work-profile-service')
    const serviceHead = el('div','work-split')
    const activities = link('查看活动',pageHref('guides'),'work-text-link')
    activities.append(icon('arrow'))
    serviceHead.append(el('h2','','志愿服务'),activities)
    const stats = el('div','work-stats')
    for (const type of activityTypes) {
      const metric = el('div','work-stat')
      const total = history.filter((item) => item.type === type && item.attendance === 'attended').length
      metric.append(el('span','',activityNames[type]),el('strong','',String(total)),el('span','work-stat-unit','次参加'))
      stats.append(metric)
    }
    service.append(serviceHead,stats)
    dashboard.append(service)
    const records = el('section','work-section')
    records.append(el('h2','','活动记录'), activityRecords(history))
    frame.append(records)
  }
  return frame
}
