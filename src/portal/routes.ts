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

export function pagesFor(role: Role | 'anonymous') {
  if (role === 'admin') return [...publicPages, ...volunteerPages, teamPage]
  if (role === 'volunteer') return [...publicPages, ...volunteerPages]
  if (role === 'visitor') return [...publicPages, ...accountPages, profile]
  return [...publicPages, ...accountPages]
}

export const pageFor = (id: string) => pages.find((page) => page.id === id)
export const isPublic = (id: string) => publicPages.some((page) => page.id === id)

export function pageHref(id = '', section = '') {
  return '#/' + id + (section ? '/' + section : '')
}
