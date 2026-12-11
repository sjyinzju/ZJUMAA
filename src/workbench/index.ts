import './workbench.css'
import { pageHref, type SiteRoute } from '../portal/routes'
import { api, crossOriginApi, type WorkbenchContext } from './api'
import { el, link, page } from './ui'

export async function workspace({ id, params, invite, href }: SiteRoute, ctx: WorkbenchContext): Promise<HTMLElement> {
  if (id === 'exhibitions') {
    const frame=page('展览信息')
    const featured=el('section','work-card')
    featured.append(el('h2','','线上数字展览'),el('p','work-prose','从馆前走进长廊，驻足欣赏青铜器、碑刻和书画。'),link('进入数字博物馆',pageHref(),'work-button work-primary'))
    frame.append(featured)
    if (!crossOriginApi) {
      const list=await api<{ title:string; summary:string }[]>('public/exhibition',{ signal:ctx.signal }).catch(()=>[])
      for (const item of list) {
        const card=el('article','work-card')
        card.append(el('h2','',item.title),el('p','work-prose',item.summary))
        frame.append(card)
      }
    }
    const official=link('查看馆方展览资讯','https://zjumaa.zju.edu.cn/','work-text-link')
    frame.append(official)
    return frame
  }
  if (id === 'login' || id === 'register' || id === 'pending') return (await import('./auth')).authentication(id,params,ctx,invite)
  if (!ctx.account) {
    const role = id === 'team' ? 'admin' : id === 'profile' ? 'visitor' : 'volunteer'
    ctx.go(pageHref('login',{ role, next:href }),true)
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
