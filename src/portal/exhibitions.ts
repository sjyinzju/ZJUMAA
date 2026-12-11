import '../workbench/workbench.css'
import { pageHref } from './routes'
import { el, link, page } from '../workbench/ui'

export function renderExhibitions(items: { title: string; summary: string }[]) {
  const frame = page('展览信息')
  const featured = el('section','work-card')
  featured.append(el('h2','','线上数字展览'),el('p','work-prose','从馆前走进长廊，驻足欣赏青铜器、碑刻和书画。'),
    link('进入数字博物馆',pageHref(),'work-button work-primary'))
  frame.append(featured)
  for (const item of items) {
    const card = el('article','work-card')
    card.append(el('h2','',item.title),el('p','work-prose',item.summary))
    frame.append(card)
  }
  frame.append(link('查看馆方展览资讯','https://zjumaa.zju.edu.cn/','work-text-link'))
  return frame
}
