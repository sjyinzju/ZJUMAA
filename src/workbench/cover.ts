import './cover.css'
import { el } from './ui'

export function museumCover(name: string, badge: string, src: string, caption?: string) {
  const cover = el('article','work-cover')
  const body = el('div','work-cover-body')
  const title = el('h2','',name)
  body.append(el('span','work-cover-role',badge),title)
  const artwork = el('figure','work-cover-art')
  const image = el('img')
  image.src = src
  image.alt = ''
  image.decoding = 'async'
  artwork.append(image)
  if (caption) artwork.append(el('figcaption','',caption))
  cover.append(artwork,body)
  return { cover, body, title }
}
