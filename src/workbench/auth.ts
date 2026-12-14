import './auth.css'
import { formatVolunteerCode, normalizeVolunteerCode, registrationChoiceFields, roles, type Account, type RegistrationOptions, type Role } from '../../shared/workbench'
import { pageHref, readRoute } from '../portal/routes'
import { api, ApiError, crossOriginApi, type WorkbenchContext } from './api'
import { button, el, field, link, message, modal, page, problem, roleName, value, workForm } from './ui'
import { wheelField, wheelGroup, wheelOptions } from './wheel'

let registrationOptions: RegistrationOptions | undefined

function authorizedDestination(account: Account, params: URLSearchParams) {
  const next = params.get('next')
  const destinations = account.role === 'admin' ? ['profile','guides','knowledge','team']
    : account.role === 'volunteer' ? ['profile','guides','knowledge'] : ['profile']
  const localPath = next?.startsWith('#/') ? pageHref() + next : next
  const route = localPath?.startsWith('/') ? readRoute(new URL(location.origin + localPath)) : undefined
  return route && destinations.includes(route.id) ? route.href : pageHref('profile')
}

function authPage(title: string, description?: string) {
  const frame = page(title, description)
  frame.classList.add('work-auth')
  const grid = el('div','work-auth-grid')
  const panel = el('div','work-auth-panel')
  panel.append(frame.firstElementChild!)

  const feature = el('figure','work-auth-feature')
  const image = el('img','work-auth-image')
  image.src = `${import.meta.env.BASE_URL}about/gallery.webp`
  image.alt = '斜阳照进艺博馆玻璃长廊，在石地上投下窗影'
  image.width = 720
  image.height = 480
  image.decoding = 'async'
  const caption = el('figcaption','work-auth-caption')
  caption.append(el('span','','浙江大学艺术与考古博物馆'), el('span','','馆内长廊'))
  feature.append(image, caption)
  grid.append(panel, feature)
  frame.append(grid)
  return { frame, panel }
}

function passwordField(registering: boolean, name = 'password', labelText = '密码') {
  const wrapper = el('div','work-password-field')
  const label = field({ name,label:labelText,type:'password',autocomplete:registering ? 'new-password' : 'current-password',min:8,max:128 })
  const password = label.querySelector('input')!
  const toggle = button('显示密码',() => {
    const revealing = password.type === 'password'
    password.type = revealing ? 'text' : 'password'
    toggle.textContent = revealing ? '隐藏密码' : '显示密码'
  },'work-password-toggle')
  wrapper.append(label, toggle)
  return wrapper
}

function codeInput(recovery = false) {
  const codeField = field({ name:'volunteerCode',label:'志愿码',required:recovery,autocomplete:'one-time-code',max:19 })
  const code = codeField.querySelector('input')!
  const hint = el('p','work-meta',recovery ? '请私信管理员，核实身份后领取找回密码用的志愿码。' : '在队成员必填，名单外申请可留空。')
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
  return group
}

export async function authentication(mode: 'login' | 'register' | 'pending', params: URLSearchParams, ctx: WorkbenchContext) {
  const proposed = params.get('role') as Role | null
  const role = proposed && roles.includes(proposed) ? proposed : 'visitor'
  const next = params.get('next')
  const continuation = next ? { next } : undefined
  if (mode === 'pending') {
    const { frame, panel } = authPage('注册审核', '管理员确认身份后可以登录原账号。')
    panel.append(link('返回登录', pageHref('login',continuation), 'work-button work-primary'))
    return frame
  }
  const registering = mode === 'register'
  const title = registering ? '注册' : '登录'
  const { frame, panel } = authPage(registering ? '创建账号' : '登录工作台')
  const switchMode = el('p','work-auth-switch')
  switchMode.append(registering ? '已有账号？' : '还没有账号？',
    link(registering ? '登录' : '注册',pageHref(registering ? 'login' : 'register',continuation),'work-text-link'))
  if (registering) {
    const choices = el('nav','work-tabs')
    choices.setAttribute('aria-label','选择注册身份')
    for (const choice of roles) {
      const query = new URLSearchParams(params)
      query.set('role',choice)
      const item = link(roleName[choice], pageHref('register',query))
      if (choice === role) item.setAttribute('aria-current','page')
      choices.append(item)
    }
    panel.append(choices)
  }
  const fields = []
  if (registering && role !== 'visitor') {
    try {
      const options = registrationOptions ?? await api<RegistrationOptions>('registration-options', { signal: ctx.signal })
      if (!registrationChoiceFields.every(({ name }) => options[name].length)) {
        throw new ApiError(503, undefined, '团队注册选项暂未配置')
      }
      registrationOptions = options
      fields.push(field({ name:'name',label:'真实姓名',autocomplete:'name',max:80 }),
        wheelGroup(...registrationChoiceFields.map(({ name, label }) => wheelField(name,label,wheelOptions(options[name])))))
    } catch (error) {
      if (ctx.signal.aborted) throw error
      panel.append(el('p','work-feedback work-error',problem(error)),
        button('重试',() => ctx.go(pageHref('register',params),true)), switchMode)
      return frame
    }
    fields.push(codeInput())
  } else {
    const identifier = field({ name:'identifier',label: registering ? '用户名' : '用户名、姓名或六位 UID', autocomplete:'username',max:80 })
    const input = identifier.querySelector('input')!
    input.autocapitalize = 'none'
    input.spellcheck = false
    fields.push(identifier)
  }
  fields.push(passwordField(registering))
  const form = workForm(fields,title,async (values) => {
    const password = value(values,'password')
    if (registering) {
      const details = role === 'visitor' ? { username:value(values,'identifier') } : {
        name:value(values,'name'), volunteerCode:value(values,'volunteerCode'),
        ...Object.fromEntries(registrationChoiceFields.map(({ name }) => [name,value(values,name)])),
      }
      const result = await api<{ state: 'active' | 'pending'; uid?: string }>('register',{ method:'POST',data:{ role,password,...details },signal:ctx.signal })
      if (result.state === 'pending') return ctx.go(pageHref('pending',continuation),true)
      const complete = el('div','work-auth-complete work-in')
      const heading = el('header','work-heading')
      const summary = el('h1','','注册成功')
      summary.tabIndex = -1
      heading.append(summary, el('p','work-uid',`UID ${result.uid}`))
      complete.append(heading, link('前往登录',pageHref('login',continuation),'work-button work-primary'))
      panel.replaceChildren(complete)
      summary.focus({ preventScroll:true })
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
      if (error instanceof ApiError && error.code === 'pending') return ctx.go(pageHref('pending',continuation),true)
      throw error
    }
  })
  if (!registering) {
    const identifier = form.querySelector<HTMLInputElement>('[name=identifier]')!
    switchMode.append(button('找回密码',()=>modal('志愿者与管理员找回密码',dialog=>{
      const uidField = field({name:'uid',label:'六位 UID',max:6,autocomplete:'username',
        value:/^1\d{5}$/.test(identifier.value) ? identifier.value : ''})
      uidField.querySelector('input')!.inputMode = 'numeric'
      return workForm([uidField,codeInput(true),passwordField(true,'password','新密码（至少 8 位）'),
        passwordField(true,'confirm','确认新密码')],'重设密码',async (data,output)=>{
        const password = value(data,'password')
        if (password !== value(data,'confirm')) return message(output,'两次输入的密码不一致',true)
        const uid = value(data,'uid')
        await api('recover-password',{method:'POST',data:{uid,volunteerCode:value(data,'volunteerCode'),password}})
        dialog.close()
        form.reset()
        identifier.value = uid
        message(form.querySelector('.work-feedback')!,'密码已重设，请使用新密码登录')
        form.querySelector<HTMLInputElement>('[name=password]')!.focus()
      })
    }),'work-row-action'))
  }
  panel.append(form, switchMode)
  return frame
}
