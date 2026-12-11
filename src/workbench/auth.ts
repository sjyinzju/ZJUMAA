import { roles, type Account, type Role } from '../../shared/workbench'
import { api, ApiError, type WorkbenchContext } from './api'
import { el, field, link, page, roleName, value, workForm } from './ui'

function authorizedDestination(account: Account, params: URLSearchParams) {
  const next = params.get('next')
  const destinations = account.role === 'admin' ? ['profile','guides','knowledge','team']
    : account.role === 'volunteer' ? ['profile','guides','knowledge'] : ['profile']
  return next?.startsWith('#/') && destinations.includes(next.slice(2).split(/[/?]/)[0]) ? next : '#/profile'
}

export function authentication(mode: 'login' | 'register' | 'pending', params: URLSearchParams, ctx: WorkbenchContext) {
  const proposed = params.get('role') as Role | null
  const role = proposed && roles.includes(proposed) ? proposed : params.has('invite') ? 'volunteer' : 'visitor'
  if (mode === 'pending') {
    const frame = page('暂未审核通过', '管理员确认身份后可以登录原账号。')
    frame.classList.add('work-narrow')
    frame.append(link('返回登录', `#/login?role=${role}`, 'work-button work-primary'))
    return frame
  }
  const registering = mode === 'register'
  const title = registering ? '注册' : '登录'
  const frame = page(title)
  frame.classList.add('work-auth')
  const grid = el('div','work-auth-grid')
  const panel = el('div','work-auth-panel')
  const choices = el('nav','work-tabs')
  choices.setAttribute('aria-label','选择身份')
  for (const choice of roles) {
    const query = new URLSearchParams(params)
    query.set('role',choice)
    const item = link(`${roleName[choice]}${title}`, `#/${mode}?${query}`)
    if (choice === role) item.setAttribute('aria-current','page')
    choices.append(item)
  }
  const fields = registering && role !== 'visitor' ? [
    field({ name:'name',label:'真实姓名',autocomplete:'name',max:80 }),
    field({ name:'department',label:'所属部门',max:80 }),
    field({ name:'cohort',label:'入队批次',max:80 }),
  ] : [field({ name:'identifier',label: role === 'visitor' ? '用户名' : '姓名或六位 UID', autocomplete:'username',max:80 })]
  fields.push(field({ name:'password',label:'密码',type:'password',autocomplete:registering ? 'new-password' : 'current-password',min:8,max:128 }))
  const form = workForm(fields,title,async (values) => {
    const password = value(values,'password')
    if (registering) {
      const details = role === 'visitor' ? { username:value(values,'identifier') } : {
        name:value(values,'name'), department:value(values,'department'), cohort:value(values,'cohort'), invite:params.get('invite') ?? undefined,
      }
      const result = await api<{ state: 'active' | 'pending'; uid?: string }>('register',{ method:'POST',data:{ role,password,...details },signal:ctx.signal })
      if (result.state === 'pending') return ctx.go(`#/pending?role=${role}`,true)
      panel.replaceChildren(el('h2','',role === 'visitor' ? '注册成功' : '审核通过'),
        el('p','work-uid',`UID ${result.uid}`), link('前往登录',`#/login?role=${role}`,'work-button work-primary'))
      panel.classList.remove('work-in')
      requestAnimationFrame(() => panel.classList.add('work-in'))
      return
    }
    try {
      const result = await api<{ account: Account }>('login',{ method:'POST',data:{ role,identifier:value(values,'identifier'),password },signal:ctx.signal })
      ctx.setAccount(result.account)
      ctx.go(authorizedDestination(result.account,params),true)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'pending') return ctx.go(`#/pending?role=${role}`,true)
      throw error
    }
  })
  const after = registering ? '已注册？登录' : '没有账号？注册'
  const query = new URLSearchParams({ role })
  panel.append(choices, form, link(after,`#/${registering ? 'login' : 'register'}?${query}`,'work-text-link'))
  const image = el('img','work-auth-image')
  image.src = `${import.meta.env.BASE_URL}about/museum.webp`
  image.alt = '浙江大学艺术与考古博物馆外景'
  image.decoding = 'async'
  grid.append(panel,image)
  frame.append(grid)
  return frame
}
