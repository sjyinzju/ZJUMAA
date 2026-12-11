import type { Role } from '../../shared/workbench'

const publicPages = [
  { id: 'about', title: '关于博物馆' },
  { id: 'exhibitions', title: '展览信息' },
]
const accountPages = [
  { id: 'login', title: '登录' },
  { id: 'register', title: '注册' },
]
const profile = { id: 'profile', title: '个人中心' }
const volunteerPages = [
  { id: 'knowledge', title: '知识库' },
  { id: 'guides', title: '考核与导览' },
  profile,
]
const teamPage = { id: 'team', title: '团队管理' }
const pending = { id: 'pending', title: '注册审核' }
const pages = [...publicPages, ...accountPages, ...volunteerPages, teamPage, pending]
export const pageIds = pages.map(({ id }) => id)
export const publicPageIds = publicPages.map(({ id }) => id)
declare const __WORKBENCH_ORIGIN__: string

export function pagesFor(role: Role | 'anonymous') {
  if (role === 'admin') return [...publicPages, ...volunteerPages, teamPage]
  if (role === 'volunteer') return [...publicPages, ...volunteerPages]
  if (role === 'visitor') return [...publicPages, ...accountPages, profile]
  return [...publicPages, ...accountPages]
}

export function pageHref(id = '', params?: URLSearchParams | Record<string, string>, invite?: string) {
  const query = new URLSearchParams(params).toString()
  const fragment = invite ? '#' + new URLSearchParams({ invite }) : ''
  const origin = workbenchOrigin()
  const base = origin && id && !publicPageIds.includes(id) ? origin + '/' : import.meta.env.BASE_URL
  return base + id + (query ? '?' + query : '') + fragment
}

export const workbenchOrigin = () => __WORKBENCH_ORIGIN__

export const currentHref = () => location.pathname + location.search + location.hash

export function readRoute(url = new URL(location.href)) {
  const base = import.meta.env.BASE_URL
  if (url.origin !== location.origin || !url.pathname.startsWith(base)) return
  const legacy = url.hash.startsWith('#/')
  const destination = legacy ? new URL(url.origin + url.hash.slice(1)) : url
  const [id, detail, key] = destination.pathname.slice(legacy ? 1 : base.length).split('/')
  const page = pages.find((entry) => entry.id === id)
  if (id && !page || !legacy && detail) return

  const params = new URLSearchParams(destination.search)
  const invite = id === 'register'
    ? (legacy ? params.get('invite') : new URLSearchParams(url.hash.slice(1)).get('invite')) ?? undefined
    : undefined
  params.delete('invite')
  if (legacy && detail) {
    if (id === 'about') params.set('section', detail)
    if (id === 'knowledge' && key && (detail === 'folder' || detail === 'document')) params.set(detail, key)
    if (id === 'knowledge' && detail === 'mine') params.set('view', 'mine')
    if (id === 'team' && (detail === 'review' || detail === 'activities')) params.set('view', detail)
    if (id === 'team' && detail === 'activities' && key) params.set('activity', key)
    if (id === 'team' && detail === 'members' && key) params.set('member', key)
  }
  return { id, page, params, invite, href: pageHref(id, params, invite) }
}

export type SiteRoute = NonNullable<ReturnType<typeof readRoute>>
