export type Role = 'anonymous' | 'visitor' | 'volunteer' | 'admin'

const publicPages = [
  { id: 'about', title: '关于博物馆' },
  { id: 'exhibitions', title: '展览信息' },
]
const accountPages = [
  { id: 'login', title: '登录' },
  { id: 'register', title: '注册' },
]
const volunteerPages = [
  { id: 'knowledge', title: '知识库' },
  { id: 'guides', title: '考核与导览' },
  { id: 'profile', title: '个人中心' },
]
const teamPage = { id: 'team', title: '团队管理' }

export function pagesFor(role: Role) {
  if (role === 'admin') return [...publicPages, ...volunteerPages, teamPage]
  if (role === 'volunteer') return [...publicPages, ...volunteerPages]
  return [...publicPages, ...accountPages]
}

export function currentRole(): Role {
  if (import.meta.env.DEV) {
    const role = new URLSearchParams(location.search).get('role')
    if (role === 'visitor' || role === 'volunteer' || role === 'admin') return role
  }
  return 'anonymous'
}

export function pageHref(id = '', section = '') {
  return '#/' + id + (section ? '/' + section : '')
}
