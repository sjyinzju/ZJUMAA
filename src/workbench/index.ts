import './workbench.css'
import { pageHref, type SiteRoute } from '../portal/routes'
import type { WorkbenchContext } from './api'
import { el, link, page } from './ui'

export async function workspace({ id, params, invite, href }: SiteRoute, ctx: WorkbenchContext): Promise<HTMLElement> {
  if (id === 'login' || id === 'register' || id === 'pending') return (await import('./auth')).authentication(id,params,ctx,invite)
  if (!ctx.account) {
    ctx.go(pageHref('login',{ next:href }),true)
    return el('div')
  }
  if (id === 'profile') return (await import('./profile')).profile(ctx)
  if (ctx.account.member && id === 'guides') return (await import('./activities')).activities(ctx)
  if (ctx.account.member && id === 'knowledge') return (await import('./library')).library(ctx,params)
  if (ctx.account.role === 'admin' && id === 'team') return (await import('./team')).team(ctx,params)
  const frame = page(id === 'team' ? '团队管理面向管理员' : '此栏目面向志愿者')
  frame.append(link('返回个人中心',pageHref('profile'),'work-button'))
  return frame
}
