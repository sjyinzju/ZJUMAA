import { formatVolunteerCode, normalizeVolunteerCode, registrationChoiceFields, roles, type Account, type RegistrationOptions, type Role } from '../../shared/workbench'
import { pageHref, readRoute } from '../portal/routes'
import { api, ApiError, crossOriginApi, type WorkbenchContext } from './api'
import { el, field, link, page, roleName, value, workForm } from './ui'
import { wheelField, wheelOptions } from './wheel'

let registrationOptions: RegistrationOptions | undefined

function authorizedDestination(account: Account, params: URLSearchParams) {
  const next = params.get('next')
  const destinations = account.role === 'admin' ? ['profile','guides','knowledge','team']
    : account.role === 'volunteer' ? ['profile','guides','knowledge'] : ['profile']
  const localPath = next?.startsWith('#/') ? pageHref() + next : next
  const route = localPath?.startsWith('/') ? readRoute(new URL(location.origin + localPath)) : undefined
  return route && destinations.includes(route.id) ? route.href : pageHref('profile')
}

export async function authentication(mode: 'login' | 'register' | 'pending', params: URLSearchParams, ctx: WorkbenchContext) {
  const proposed = params.get('role') as Role | null
  const role = proposed && roles.includes(proposed) ? proposed : 'visitor'
  if (mode === 'pending') {
    const frame = page('暂未审核通过', '管理员确认身份后可以登录原账号。')
    frame.classList.add('work-narrow')
    frame.append(link('返回登录', pageHref('login'), 'work-button work-primary'))
    return frame
  }
  const registering = mode === 'register'
  const title = registering ? '注册' : '登录'
  const frame = page(title)
  frame.classList.add('work-auth')
  const grid = el('div','work-auth-grid')
  const panel = el('div','work-auth-panel')
  if (registering) {
    const choices = el('nav','work-tabs')
    choices.setAttribute('aria-label','选择注册身份')
    for (const choice of roles) {
      const query = new URLSearchParams(params)
      query.set('role',choice)
      const item = link(`${roleName[choice]}注册`, pageHref('register',query))
      if (choice === role) item.setAttribute('aria-current','page')
      choices.append(item)
    }
    panel.append(choices)
  }
  const fields = []
  if (registering && role !== 'visitor') {
    const options = registrationOptions ?? await api<RegistrationOptions>('registration-options', { signal: ctx.signal })
    fields.push(field({ name:'name',label:'真实姓名',autocomplete:'name',max:80 }))
    if (registrationChoiceFields.every(({ name }) => options[name].length)) {
      registrationOptions = options
      const wheels = el('div', 'work-register-wheels')
      wheels.append(...registrationChoiceFields.map(({ name, label }) => wheelField(name,label,wheelOptions(options[name]))))
      fields.push(wheels)
    } else {
      throw new ApiError(503, undefined, '团队注册选项暂未配置')
    }
    const codeField = field({ name:'volunteerCode',label:'志愿码',required:false,autocomplete:'one-time-code',max:19 })
    const code = codeField.querySelector('input')!
    const hint = el('p','work-meta','在队成员必填，名单外申请可留空。')
    hint.id = 'volunteer-code-hint'
    code.placeholder = 'XXXX-XXXX-XXXX-XXXX'
    code.autocapitalize = 'none'
    code.spellcheck = false
    code.setAttribute('autocorrect','off')
    code.setAttribute('aria-describedby',hint.id)
    code.addEventListener('blur', () => {
      const input = normalizeVolunteerCode(code.value)
      if (input.length === 16) code.value = formatVolunteerCode(input)
    })
    const group = el('div')
    group.append(codeField,hint)
    fields.push(group)
  } else {
    fields.push(field({ name:'identifier',label: registering ? '用户名' : '用户名、姓名或六位 UID', autocomplete:'username',max:80 }))
  }
  fields.push(field({ name:'password',label:'密码',type:'password',autocomplete:registering ? 'new-password' : 'current-password',min:8,max:128 }))
  const form = workForm(fields,title,async (values) => {
    const password = value(values,'password')
    if (registering) {
      const details = role === 'visitor' ? { username:value(values,'identifier') } : {
        name:value(values,'name'), volunteerCode:value(values,'volunteerCode'),
        ...Object.fromEntries(registrationChoiceFields.map(({ name }) => [name,value(values,name)])),
      }
      const result = await api<{ state: 'active' | 'pending'; uid?: string }>('register',{ method:'POST',data:{ role,password,...details },signal:ctx.signal })
      if (result.state === 'pending') return ctx.go(pageHref('pending'),true)
      panel.replaceChildren(el('h2','','注册成功'),
        el('p','work-uid',`UID ${result.uid}`), link('前往登录',pageHref('login'),'work-button work-primary'))
      panel.classList.remove('work-in')
      requestAnimationFrame(() => panel.classList.add('work-in'))
      return
    }
    try {
      const { account } = await api<{ account: Account }>('login',{ method:'POST',data:{ identifier:value(values,'identifier'),password },signal:ctx.signal })
      if (crossOriginApi) {
        const session = await api<{ account: Account | null }>('session',{ signal:ctx.signal })
        if (session.account?.uid !== account.uid) throw new ApiError(403,undefined,'浏览器未能保存登录会话，请更新浏览器后重试。')
      }
      ctx.setAccount(account)
      ctx.go(authorizedDestination(account,params),true)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'pending') return ctx.go(pageHref('pending'),true)
      throw error
    }
  })
  const after = registering ? '已注册？登录' : '没有账号？注册'
  panel.append(form, link(after,pageHref(registering ? 'login' : 'register'),'work-text-link'))
  const image = el('img','work-auth-image')
  image.src = `${import.meta.env.BASE_URL}about/museum.webp`
  image.alt = '浙江大学艺术与考古博物馆外景'
  image.decoding = 'async'
  grid.append(panel,image)
  frame.append(grid)
  return frame
}
