import './portal/style.css'
import './exhibition/style.css'
import { renderAbout, showAboutSection } from './documents/about'
import { currentRole, pageHref, pagesFor } from './portal/routes'

const exhibition = document.querySelector<HTMLElement>('#exhibition')!
const hero = document.querySelector<HTMLElement>('#portal-hero')!
const entranceMenu = document.querySelector<HTMLElement>('#entrance-menu')!
const navigation = document.querySelector<HTMLElement>('#portal-nav')!
const sitePage = document.querySelector<HTMLElement>('#site-page')!
const content = document.querySelector<HTMLElement>('#page-body')!
const poster = document.querySelector<HTMLTemplateElement>('#arrival-template')!
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const museumName = document.title
const pages = pagesFor(currentRole())
let tour: Promise<ReturnType<typeof import('./exhibition').startExhibition> | undefined> | undefined
let currentPage: string | undefined
let departing = false
let returnFocus: HTMLAnchorElement | undefined

for (const { id, title } of pages) {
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

function showLocation(focus = false, smooth = false) {
  const [id, section = ''] = location.hash.startsWith('#/') ? location.hash.slice(2).split('/') : []
  const page = pages.find((entry) => entry.id === id)
  if (id && !page) history.replaceState(null, '', pageHref())
  const nextPage = page?.id ?? ''
  const changed = currentPage !== nextPage
  currentPage = nextPage
  const atEntrance = !page

  if (changed) {
    document.title = page ? `${page.title} · ${museumName}` : museumName
    exhibition.hidden = !atEntrance
    sitePage.hidden = atEntrance
    document.documentElement.classList.toggle('exhibition-open', atEntrance)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  if (atEntrance) {
    const atMenu = focus && history.state?.entranceMenu === true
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
      if (focus) (atMenu ? returnFocus ?? navigation.querySelector('a') : hero.querySelector('h1'))?.focus({ preventScroll: true })
    })
    return
  }

  if (changed) {
    if (page.id === 'about') renderAbout(content, (anchor) => pageHref('about', anchor))
    else {
      const title = document.createElement('h1')
      title.className = 'page-title'
      title.textContent = page.title
      content.replaceChildren(title)
    }
  }
  const target = page.id === 'about' ? showAboutSection(content, section) : null
  if (target) {
    target.scrollIntoView({ block: 'start', behavior: smooth && !reducedMotion.matches ? 'smooth' : 'instant' })
  } else if (!changed) window.scrollTo({ top: 0, behavior: 'instant' })
  const heading = target ?? content.querySelector('h1')
  if (focus && heading) {
    heading.tabIndex = -1
    heading.focus({ preventScroll: true })
  }
}

document.addEventListener('click', async (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="#/"]')
  if (!link) return
  event.preventDefault()
  if (departing || link.hash === location.hash) return
  const fromEntrance = exhibition.contains(link)
  if (fromEntrance) {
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
  history.pushState(link.hash === pageHref() ? { entranceMenu: true } : null, '', link.hash)
  showLocation(true, !fromEntrance)
})

// Direct fragment edits and browser Back/Forward use the same page resolution.
window.addEventListener('hashchange', () => showLocation(true))
showLocation()
