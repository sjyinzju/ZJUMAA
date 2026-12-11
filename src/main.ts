import './portal/style.css'
import './exhibition/style.css'
import { renderAbout, showAboutSection } from './documents/about'
import { currentHref, pageHref, pagesFor, readRoute } from './portal/routes'
import { api, ApiError } from './workbench/api'
import { roleName, type Account } from '../shared/workbench'
import { icon } from './workbench/icons'

const exhibition = document.querySelector<HTMLElement>('#exhibition')!
const hero = document.querySelector<HTMLElement>('#portal-hero')!
const entranceMenu = document.querySelector<HTMLElement>('#entrance-menu')!
const navigation = document.querySelector<HTMLElement>('#portal-nav')!
const sitePage = document.querySelector<HTMLElement>('#site-page')!
const workspaceNav = document.querySelector<HTMLElement>('#workspace-nav')!
const workspaceRail = document.querySelector<HTMLElement>('.work-rail')!
const workspaceBar = document.querySelector<HTMLElement>('.work-bar')!
const workspaceSkip = document.querySelector<HTMLButtonElement>('.work-skip')!
const publicBar = document.querySelector<HTMLElement>('.public-bar')!
const workspaceIdentity = document.querySelector<HTMLElement>('#workspace-identity')!
const workspaceLocation = document.querySelector<HTMLElement>('#workspace-location')!
const content = document.querySelector<HTMLElement>('#page-body')!
const poster = document.querySelector<HTMLTemplateElement>('#arrival-template')!
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const museumName = document.title
const navigationType = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type
let account: Account | null = null
let tour: Promise<ReturnType<typeof import('./exhibition').startExhibition> | undefined> | undefined
let routeRequest: AbortController | undefined
let currentPage: string | undefined
let paintedHref = ''
let departing = false
let returnFocus: HTMLAnchorElement | undefined
const workspaceIcons = { profile: 'profile', guides: 'calendar', knowledge: 'document', team: 'team' } as const
let displayedAccount: Account | null = null
let displayedName = ''

workspaceRail.querySelector('.work-brand')!.prepend(icon('museum'))
workspaceBar.querySelector('.work-exit')!.append(icon('arrow'))
workspaceLocation.before(icon('chevron'))
workspaceSkip.addEventListener('click', () => {
  const target = content.querySelector('h1') ?? content
  focusHeading(target)
  target.scrollIntoView({ block: 'start', behavior: 'instant' })
})

function renderEntranceMenu() {
  navigation.querySelectorAll('a').forEach((link) => link.remove())
  for (const { id, title } of pagesFor(account?.role ?? 'anonymous')) {
    const link = document.createElement('a')
    link.href = pageHref(id)
    const label = document.createElement('span')
    label.dataset.dissolveInk = ''
    label.textContent = title
    const arrow = document.createElement('span')
    arrow.dataset.dissolveInk = ''
    arrow.setAttribute('aria-hidden', 'true')
    arrow.textContent = '→'
    link.append(label, arrow)
    navigation.append(link)
  }
}

function renderWorkspaceNav(id: string) {
  const workPage = Boolean(id) && id !== 'about' && id !== 'exhibitions'
  workspaceBar.hidden = !workPage
  workspaceSkip.hidden = !workPage
  publicBar.hidden = workPage
  workspaceRail.hidden = !workPage || !account
  sitePage.classList.toggle('work-site',workPage)
  sitePage.classList.toggle('has-workspace-nav',!workspaceRail.hidden)
  workspaceLocation.textContent = workPage ? readRoute()?.page?.title ?? '' : ''

  if (displayedAccount === account && displayedName === (account?.name ?? '')) {
    for (const entry of workspaceNav.querySelectorAll('a')) {
      if (entry.dataset.page === id) entry.setAttribute('aria-current','page')
      else entry.removeAttribute('aria-current')
    }
    return
  }
  displayedAccount = account
  displayedName = account?.name ?? ''
  workspaceNav.replaceChildren()
  workspaceIdentity.replaceChildren()
  if (!account) return
  const pages = pagesFor(account.role)
  for (const key of Object.keys(workspaceIcons) as (keyof typeof workspaceIcons)[]) {
    const page = pages.find((item) => item.id === key)
    if (!page) continue
    const item = document.createElement('a')
    item.href = pageHref(page.id)
    item.dataset.page = page.id
    const label = document.createElement('span')
    label.textContent = page.title
    item.append(icon(workspaceIcons[key]),label)
    if (page.id === id) item.setAttribute('aria-current', 'page')
    workspaceNav.append(item)
  }
  const avatar = document.createElement('span')
  avatar.className = 'work-avatar'
  avatar.setAttribute('aria-hidden','true')
  avatar.textContent = Array.from(account.name.trim())[0] ?? '馆'
  const identity = document.createElement('div')
  identity.className = 'work-identity-copy'
  const name = document.createElement('strong')
  name.textContent = account.name
  const role = document.createElement('span')
  role.textContent = roleName[account.role]
  identity.append(name,role)
  const logout = document.createElement('button')
  logout.type = 'button'
  logout.append(icon('logout'))
  logout.setAttribute('aria-label','退出登录')
  logout.title = '退出登录'
  const status = document.createElement('span')
  status.setAttribute('role', 'status')
  status.className = 'workspace-nav-status'
  logout.addEventListener('click', async () => {
    logout.disabled = true
    status.textContent = ''
    try {
      await api('logout', { method: 'POST' })
      setAccount(null)
      go(pageHref('login'), true)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setAccount(null)
        go(pageHref('login'), true)
      } else {
        status.textContent = '退出失败，请重试'
        logout.disabled = false
      }
    }
  })
  workspaceIdentity.append(avatar, identity, logout, status)
}

function setAccount(next: Account | null) {
  const changed = account?.role !== next?.role
  account = next
  if (changed) {
    renderEntranceMenu()
    void tour?.then((gallery) => gallery?.refreshMenu())
  }
  renderWorkspaceNav(currentPage ?? '')
}

function go(href: string, replace = false, smooth = false) {
  const state = { entranceMenu: href === pageHref() }
  if (replace) history.replaceState(state, '', href)
  else history.pushState(state, '', href)
  void showLocation(true, smooth)
}

function focusHeading(target: HTMLElement | null) {
  if (!target) return
  target.tabIndex = -1
  target.focus({ preventScroll: true })
}

function showEntrance(atMenu: boolean, changed: boolean, focus: boolean) {
  if (!tour) {
    const opening = poster.content.cloneNode(true) as DocumentFragment
    const image = opening.querySelector('img')!
    image.addEventListener('load', () => { image.hidden = false }, { once: true })
    exhibition.prepend(opening)
    tour = import('./exhibition')
      .then(({ startExhibition }) => startExhibition(exhibition, hero, entranceMenu))
      .catch((error) => {
        console.error('Museum load failed', error)
        navigation.querySelector<HTMLButtonElement>('#enter')!.disabled = true
        hero.hidden = true
        entranceMenu.inert = false
        exhibition.classList.add('poster-only')
        return undefined
      })
  }
  if (changed) void tour.then((gallery) => {
    gallery?.resume(atMenu)
    if (focus && !exhibition.hidden) {
      const target = atMenu ? (returnFocus?.isConnected ? returnFocus : navigation.querySelector('a')) : hero.querySelector('h1')
      target?.focus({ preventScroll: true })
    }
  })
}

async function showLocation(focus = false, smooth = false) {
  let route = readRoute()
  if (!route) {
    history.replaceState(null, '', pageHref())
    route = readRoute()!
  }
  const { href, page, params } = route
  if (href !== currentHref()) history.replaceState(history.state, '', href)

  const nextPage = page?.id ?? ''
  const changed = currentPage !== nextPage
  const fromExhibition = currentPage === ''
  const wasWorkspace = sitePage.classList.contains('work-site')
  currentPage = nextPage
  routeRequest?.abort()
  content.inert = false
  content.removeAttribute('aria-busy')
  if (changed) {
    document.title = page ? `${page.title} · ${museumName}` : museumName
    exhibition.hidden = !!page
    sitePage.hidden = !page
    document.documentElement.classList.toggle('exhibition-open', !page)
    renderWorkspaceNav(nextPage)
    if (wasWorkspace !== sitePage.classList.contains('work-site')) content.replaceChildren()
  }

  if (!page) {
    if (changed) {
      paintedHref = ''
      content.replaceChildren()
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    const atMenu = history.state?.entranceMenu === true && (focus || navigationType === 'back_forward')
    showEntrance(atMenu, changed, focus)
    return
  }

  if (page.id === 'about') {
    if (changed || !content.querySelector('.museum-document')) {
      renderAbout(content, (anchor) => pageHref('about', { section: anchor }))
      content.firstElementChild?.classList.add('work-in')
    }
    paintedHref = href
    const target = showAboutSection(content, params.get('section') ?? '')
    if (target) target.scrollIntoView({ block: 'start', behavior: smooth && !reducedMotion.matches ? 'smooth' : 'instant' })
    else window.scrollTo({ top: 0, behavior: 'instant' })
    if (focus) focusHeading(target ?? content.querySelector('h1'))
    return
  }

  const request = routeRequest = new AbortController()
  const { signal } = request
  if (fromExhibition) window.scrollTo({ top: 0, behavior: 'instant' })
  content.inert = true
  content.setAttribute('aria-busy', 'true')
  const transition = paintedHref !== href
  try {
    let view: HTMLElement
    if (page.id === 'exhibitions') {
      const [{ renderExhibitions }, items] = await Promise.all([
        import('./portal/exhibitions'),
        api<{ title: string; summary: string }[]>('public/exhibition', { signal }).catch(() => []),
      ])
      view = renderExhibitions(items)
    } else {
      const [{ workspace }] = await Promise.all([import('./workbench'), session])
      if (signal.aborted) return
      view = await workspace(route, { account, signal, go, setAccount })
    }
    if (signal.aborted) return
    if (transition) {
      view.classList.add('work-in')
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    content.replaceChildren(view)
    paintedHref = href
  } catch (error) {
    if (signal.aborted) return
    if (error instanceof ApiError && error.status === 401) {
      setAccount(null)
      go(pageHref('login', { next: href }), true)
      return
    }
    const errorView = document.createElement('section')
    errorView.className = 'workbench work-in'
    const heading = document.createElement('h1')
    heading.textContent = page.title
    const message = document.createElement('p')
    message.textContent = error instanceof ApiError ? error.message : '页面加载失败，请重试'
    const retry = document.createElement('button')
    retry.type = 'button'
    retry.className = 'work-button'
    retry.textContent = '重试'
    retry.addEventListener('click', () => void showLocation(true))
    errorView.append(heading, message, retry)
    content.replaceChildren(errorView)
  } finally {
    if (!signal.aborted) {
      content.inert = false
      content.removeAttribute('aria-busy')
      if (focus && transition) focusHeading(content.querySelector('h1'))
    }
  }
}

document.addEventListener('click', async (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[href]')
  if (!link || link.hasAttribute('download') || link.target && link.target !== '_self') return
  const route = readRoute(new URL(link.href))
  if (!route) return
  const fromEntrance = exhibition.contains(link)
  const { href } = route
  event.preventDefault()
  if (departing || href === currentHref()) return
  if (fromEntrance) {
    if (route.id === 'exhibitions') void import('./portal/exhibitions').catch(() => {})
    else if (route.id !== 'about') void import('./workbench').catch(() => {})
    returnFocus = link
    departing = true
    const originalHref = currentHref()
    const gallery = await tour
    if (currentHref() === originalHref && !exhibition.hidden) await gallery?.dissolve()
    departing = false
    if (currentHref() !== originalHref) {
      if (!exhibition.hidden) gallery?.resume(true)
      return
    }
    history.replaceState({ entranceMenu: true }, '')
  }
  go(href, false, !fromEntrance)
})

renderEntranceMenu()
const session = api<{ account: Account | null }>('session', { signal: AbortSignal.timeout(7000) })
  .then(({ account }) => setAccount(account))
  .catch(() => {})
hero.querySelector<HTMLButtonElement>('#approach')!.addEventListener('click', async (event) => {
  const gallery = await tour
  if (!exhibition.hidden) gallery?.approach(event.detail === 0)
})
window.addEventListener('popstate', () => void showLocation(true))
window.addEventListener('pageshow', (event) => {
  if (event.persisted && !exhibition.hidden && history.state?.entranceMenu === true) showEntrance(true, true, false)
})
void showLocation()
