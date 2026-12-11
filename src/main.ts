import './portal/style.css'
import './exhibition/style.css'
import { renderAbout, showAboutSection } from './documents/about'
import { isPublic, pageFor, pageHref, pagesFor } from './portal/routes'
import { api, ApiError, workbenchOrigin } from './workbench/api'
import type { Account } from '../shared/workbench'

const exhibition = document.querySelector<HTMLElement>('#exhibition')!
const hero = document.querySelector<HTMLElement>('#portal-hero')!
const entranceMenu = document.querySelector<HTMLElement>('#entrance-menu')!
const navigation = document.querySelector<HTMLElement>('#portal-nav')!
const sitePage = document.querySelector<HTMLElement>('#site-page')!
const workspaceNav = document.querySelector<HTMLElement>('#workspace-nav')!
const content = document.querySelector<HTMLElement>('#page-body')!
const poster = document.querySelector<HTMLTemplateElement>('#arrival-template')!
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const museumName = document.title
const navigationType = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type
let account: Account | null = null
let tour: Promise<ReturnType<typeof import('./exhibition').startExhibition> | undefined> | undefined
let routeRequest: AbortController | undefined
let currentPage: string | undefined
let paintedHash = ''
let departing = false
let returnFocus: HTMLAnchorElement | undefined

function renderEntranceMenu() {
  navigation.querySelectorAll('a').forEach((link) => link.remove())
  for (const { id, title } of pagesFor(account?.role ?? 'anonymous')) {
    const link = document.createElement('a')
    link.href = pageHref(id)
    if (workbenchOrigin && !isPublic(id)) {
      link.href = new URL(link.hash, workbenchOrigin).href
      link.dataset.workbenchLink = ''
    }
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
  workspaceNav.replaceChildren()
  workspaceNav.hidden = !account || !id || id === 'about'
  sitePage.classList.toggle('has-workspace-nav', !workspaceNav.hidden)
  if (!account || workspaceNav.hidden) return
  for (const page of pagesFor(account.role)) {
    if (page.id === 'about' || page.id === 'login' || page.id === 'register') continue
    const item = document.createElement('a')
    item.href = pageHref(page.id)
    item.textContent = page.title
    if (page.id === id) item.setAttribute('aria-current', 'page')
    workspaceNav.append(item)
  }
  const logout = document.createElement('button')
  logout.type = 'button'
  logout.textContent = '退出'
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
  workspaceNav.append(logout, status)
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

function go(hash: string, replace = false, smooth = false) {
  const state = hash === pageHref() ? { entranceMenu: true } : null
  if (replace) history.replaceState(state, '', hash)
  else history.pushState(state, '', hash)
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
  const hash = location.hash
  const [path = '', query = ''] = hash.startsWith('#/') ? hash.slice(2).split('?') : []
  const [id, ...trail] = path.split('/')
  const page = pageFor(id)
  if (id && !page) history.replaceState(null, '', pageHref())
  if (page && workbenchOrigin && !isPublic(page.id)) {
    location.replace(new URL(hash, workbenchOrigin))
    return
  }

  const nextPage = page?.id ?? ''
  const changed = currentPage !== nextPage
  const fromExhibition = currentPage === ''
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
  }

  if (!page) {
    if (changed) {
      paintedHash = ''
      content.replaceChildren()
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    const atMenu = history.state?.entranceMenu === true && (focus || navigationType === 'back_forward')
    showEntrance(atMenu, changed, focus)
    return
  }

  if (page.id === 'about') {
    if (changed || !content.querySelector('.museum-document')) {
      renderAbout(content, (anchor) => pageHref('about', anchor))
      content.firstElementChild?.classList.add('work-in')
    }
    paintedHash = hash
    const target = showAboutSection(content, trail[0] ?? '')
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
  const transition = paintedHash !== hash
  try {
    const [{ workspace }] = await Promise.all([import('./workbench'), session])
    if (signal.aborted) return
    const view = await workspace(page.id, trail, new URLSearchParams(query), { account, signal, go, setAccount })
    if (signal.aborted) return
    if (transition) {
      view.classList.add('work-in')
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    content.replaceChildren(view)
    paintedHash = hash
  } catch (error) {
    if (signal.aborted) return
    if (error instanceof ApiError && error.status === 401) {
      const params = new URLSearchParams({ role: account?.role ?? 'visitor', next: hash })
      setAccount(null)
      go(`#/login?${params}`, true)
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
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="#/"], a[data-workbench-link]')
  if (!link) return
  event.preventDefault()
  if (departing || link.hash === location.hash) return
  const fromEntrance = exhibition.contains(link)
  if (fromEntrance) {
    if (!link.hasAttribute('data-workbench-link') && link.hash !== pageHref('about')) void import('./workbench').catch(() => {})
    returnFocus = link
    departing = true
    const originalHash = location.hash
    const gallery = await tour
    if (location.hash === originalHash && !exhibition.hidden) await gallery?.dissolve()
    departing = false
    if (location.hash !== originalHash) {
      if (!exhibition.hidden) gallery?.resume(true)
      return
    }
    history.replaceState({ entranceMenu: true }, '')
  }
  if (link.hasAttribute('data-workbench-link')) location.assign(link.href)
  else go(link.hash, false, !fromEntrance)
})

renderEntranceMenu()
const session = workbenchOrigin ? Promise.resolve() : api<{ account: Account | null }>('session')
  .then(({ account }) => setAccount(account))
  .catch(() => {})
hero.querySelector<HTMLButtonElement>('#approach')!.addEventListener('click', async (event) => {
  const gallery = await tour
  if (!exhibition.hidden) gallery?.approach(event.detail === 0)
})
window.addEventListener('hashchange', () => void showLocation(true))
window.addEventListener('pageshow', (event) => {
  if (event.persisted && !exhibition.hidden && history.state?.entranceMenu === true) showEntrance(true, true, false)
})
void showLocation()
