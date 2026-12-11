import { registrationChoiceFields, roles, type Account, type RegistrationOptions, type Role } from '../../shared/workbench'
import { pageHref, readRoute } from '../portal/routes'
import { api, apiBase, ApiError, crossOriginApi, type WorkbenchContext } from './api'
import { el, field, link, message, page, roleName, value, workForm } from './ui'
import { wheelField } from './wheel'

let registrationOptions: RegistrationOptions | undefined

function authorizedDestination(account: Account, params: URLSearchParams) {
  const next = params.get('next')
  const destinations = account.role === 'admin' ? ['profile','guides','knowledge','team']
    : account.role === 'volunteer' ? ['profile','guides','knowledge'] : ['profile']
  const localPath = next?.startsWith('#/') ? pageHref() + next : next
  const route = localPath?.startsWith('/') ? readRoute(new URL(location.origin + localPath)) : undefined
  return route && destinations.includes(route.id) ? route.href : pageHref('profile')
}

export async function authentication(mode: 'login' | 'register' | 'pending', params: URLSearchParams, ctx: WorkbenchContext, invite?: string) {
  const proposed = params.get('role') as Role | null
  const role = proposed && roles.includes(proposed) ? proposed : invite ? 'volunteer' : 'visitor'
  if (mode === 'pending') {
    const frame = page('暂未审核通过', '管理员确认身份后可以登录原账号。')
    frame.classList.add('work-narrow')
    frame.append(link('返回登录', pageHref('login',{ role }), 'work-button work-primary'))
    return frame
  }
  const registering = mode === 'register'
  const title = registering ? '注册' : '登录'
  const frame = page(title)
  frame.classList.add('work-auth')
  if (registering) frame.classList.add('work-register')
  const grid = el('div','work-auth-grid')
  const panel = el('div','work-auth-panel')
  const choices = el('nav','work-tabs')
  choices.setAttribute('aria-label','选择身份')
  for (const choice of roles) {
    const query = new URLSearchParams(params)
    query.set('role',choice)
    const item = link(`${roleName[choice]}${title}`, pageHref(mode,query,invite))
    if (choice === role) item.setAttribute('aria-current','page')
    choices.append(item)
  }
  const fields = []
  if (registering && role !== 'visitor') {
    const options = registrationOptions ?? await api<RegistrationOptions>('registration-options', { signal: ctx.signal })
    fields.push(field({ name:'name',label:'真实姓名',autocomplete:'name',max:80 }))
    if (registrationChoiceFields.every(({ name }) => options[name].length)) {
      registrationOptions = options
      const wheels = el('div', 'work-register-wheels')
      wheels.append(...registrationChoiceFields.map(({ name, label }) => wheelField(name,label,options[name])))
      fields.push(wheels)
    } else {
      throw new ApiError(503, undefined, '团队注册选项暂未配置')
    }
  } else {
    fields.push(field({ name:'identifier',label: role === 'visitor' ? '用户名' : '姓名或六位 UID', autocomplete:'username',max:80 }))
  }
  fields.push(field({ name:'password',label:'密码',type:'password',autocomplete:registering ? 'new-password' : 'current-password',min:8,max:128 }))
  const form = workForm(fields,title,async (values,output) => {
    const password = value(values,'password')
    if (registering) {
      const details = role === 'visitor' ? { username:value(values,'identifier') } : {
        name:value(values,'name'), invite,
        ...Object.fromEntries(registrationChoiceFields.map(({ name }) => [name,value(values,name)])),
      }
      const result = await api<{ state: 'active' | 'pending'; uid?: string }>('register',{ method:'POST',data:{ role,password,...details },signal:ctx.signal })
      if (result.state === 'pending') return ctx.go(pageHref('pending',{ role }),true)
      panel.replaceChildren(el('h2','',role === 'visitor' ? '注册成功' : '审核通过'),
        el('p','work-uid',`UID ${result.uid}`), link('前往登录',pageHref('login',{ role }),'work-button work-primary'))
      panel.classList.remove('work-in')
      requestAnimationFrame(() => panel.classList.add('work-in'))
      return
    }
    try {
      const result = await api<{ account: Account }>('login',{ method:'POST',data:{ role,identifier:value(values,'identifier'),password },signal:ctx.signal })
      if (crossOriginApi) {
        const { account } = await api<{ account: Account | null }>('session',{ signal:ctx.signal })
        if (!account) {
          const directLogin = new URL('login',apiBase)
          directLogin.searchParams.set('role',role)
          message(output,'当前浏览器阻止了登录会话。',true)
          output.append(' ',link('打开独立工作台',directLogin.href,'work-text-link'))
          return
        }
      }
      ctx.setAccount(result.account)
      ctx.go(authorizedDestination(result.account,params),true)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'pending') return ctx.go(pageHref('pending',{ role }),true)
      throw error
    }
  })
  const after = registering ? '已注册？登录' : '没有账号？注册'
  panel.append(choices, form, link(after,pageHref(registering ? 'login' : 'register',{ role }),'work-text-link'))
  const image = el('img','work-auth-image')
  image.src = `${import.meta.env.BASE_URL}about/museum.webp`
  image.alt = '浙江大学艺术与考古博物馆外景'
  image.decoding = 'async'
  grid.append(panel,image)
  frame.append(grid)
  return frame
}
