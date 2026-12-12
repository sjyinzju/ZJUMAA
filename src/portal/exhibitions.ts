import { halls } from '../exhibition/copy'
import { api } from '../workbench/api'
import { museumCover } from '../workbench/cover'
import { icon } from '../workbench/icons'
import { el, link, page } from '../workbench/ui'
import shows from './current-exhibitions.json'
import { pageHref } from './routes'
import './exhibitions.css'

export function renderExhibitions(signal: AbortSignal) {
  const frame = page('展览信息')
  frame.classList.add('museum-shows')
  const enter = link('进入数字博物馆',pageHref('',{ hall:'foyer' }),'work-button work-primary')
  enter.prepend(icon('museum'))
  enter.append(icon('arrow'))
  frame.querySelector('header')!.append(enter)

  for (const show of shows) {
    const [name, subtitle] = show.title.split(/(?:：|——)(.+)/)
    const { cover, body, title } = museumCover(name,show.venue,import.meta.env.BASE_URL + show.image)
    const date = el('span','show-date',show.date)
    title.before(date)
    if (subtitle) title.append(el('span','',subtitle))
    const details = link('查看展览',show.href,'work-cover-link')
    details.setAttribute('aria-label','查看展览 · ' + show.title)
    details.append(icon('arrow'))
    const hall = halls.find(h => show.title.includes(h.title))
    if (hall) {
      const visit = link('进入' + hall.label,pageHref('',{ hall:String(hall.id) }),'work-cover-link')
      visit.prepend(icon('museum'))
      const actions = el('div','show-actions')
      actions.append(details,visit)
      body.append(actions)
    } else body.append(details)
    frame.append(cover)
  }
  const official = link('馆方当前展览','https://zjumaa.zju.edu.cn/dqzl/list.htm','work-text-link')
  official.append(icon('arrow'))
  frame.append(official)

  // Additional announcements are independent of the public catalogue.
  void api<{ title: string; summary: string }[]>('public/exhibition',{ signal }).then(items => {
    for (const item of items) {
      if (shows.some(show => show.title === item.title)) continue
      const card = el('article','work-card')
      card.append(el('h2','',item.title),el('p','work-prose',item.summary))
      official.before(card)
    }
  }).catch(() => {})
  return frame
}
