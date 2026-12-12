import { icon } from '../workbench/icons'
import { button, el } from '../workbench/ui'
import { pageHref } from '../portal/routes'
import { halls, type Hall } from './copy'
import { choiceEnd, choiceStart, entranceMenuStop, entryButtonStop, exhibitStop, hallArrival, hallStart, range, stations } from './route'

export function tourNavigation(root: HTMLElement, visit: (position: number, hall?: Hall) => void, magnify: () => void, setScale: (value:number) => void) {
  let current = -1, beforeFirst = false
  const bar = el('nav','tour-nav')
  bar.hidden = true
  bar.setAttribute('aria-label','三维展览导览')
  const list = el('div','tour-list')
  list.id = 'tour-list'
  list.popover = 'auto'
  const index = el('span','tour-index')
  const title = el('span','tour-title')
  const progressLine = el('span','tour-progress')
  const menu = el('button','tour-menu')
  menu.type = 'button'
  menu.popoverTargetElement = list
  menu.title = '展品目录'
  menu.append(index,title,icon('chevron'))

  function go(position: number, params = new URLSearchParams(), hall?: Hall) {
    list.hidePopover()
    if (root.classList.contains('twilight')) params.set('light','dusk')
    history.replaceState({ entranceMenu:position === entranceMenuStop },'',pageHref('',params))
    visit(position,hall)
  }
  function jump(i: number) {
    const s = stations[i]
    go(exhibitStop(s),new URLSearchParams({ exhibit:s.file }),s.hall)
  }
  function choose(id: Hall) {
    go(hallArrival,new URLSearchParams({ hall:String(id) }),id)
  }
  const foyer = () => go(entryButtonStop,new URLSearchParams({ hall:'foyer' }))
  const home = () => go(entranceMenuStop)
  const choices = el('nav','hall-choices')
  choices.setAttribute('aria-label','选择展厅')
  choices.hidden = true
  const number = (n: number) => String(n).padStart(2,'0')
  const entries = stations.map(({name,number:n},i) => {
    const entry = button(name,() => jump(i),'tour-entry')
    entry.prepend(el('span','',number(n)))
    return entry
  })
  const entrance = button('回到正门',home,'tour-entry')
  entrance.prepend(icon('museum'))
  const junction = button('返回门厅选展',foyer,'tour-entry')
  junction.prepend(icon('arrow'))
  list.append(entrance,junction)
  for (const { id,label,title } of halls) {
    const sign = button('',() => choose(id),'hall-sign')
    const caption = el('span')
    caption.append(el('small','',label),el('strong','',title))
    sign.append(icon('arrow'),caption)
    choices.append(sign)
    list.append(button(label + ' · ' + title,() => choose(id),'tour-entry tour-heading'),
      ...entries.filter((_,i) => stations[i].hall === id))
  }
  const prev = button('',() => {
    if (beforeFirst) home()
    else if (stations[current].number === 1) foyer()
    else jump(current-1)
  },'tour-prev')
  const last = () => stations[current+1]?.hall !== stations[current].hall
  const next = button('',() => {
    if (beforeFirst) jump(current)
    else if (last()) foyer()
    else jump(current+1)
  },'tour-next')
  prev.append(icon('arrow'))
  const start = el('span')
  next.append(start,icon('arrow'))
  const zoom = button('细看',magnify,'tour-zoom')
  zoom.prepend(icon('search'))
  const lens = el('label','tour-lens')
  lens.hidden = true
  const scale = el('input')
  Object.assign(scale,{ type:'range', min:'1', max:'2.6', step:'.01' })
  scale.setAttribute('aria-label','文物放大倍数')
  const amount = el('output')
  scale.oninput = () => setScale(scale.valueAsNumber)
  lens.append(el('span','','移光细看'),scale,amount)
  bar.append(menu,prev,next,zoom,progressLine)
  root.append(choices,bar,list,lens)

  function render(progress: number, i: number, focused: boolean, enlarged: boolean, zoomFactor: number) {
    const visible = progress > hallStart
    const choosing = progress >= choiceStart && progress <= choiceEnd
    if (choices.hidden === choosing) choices.hidden = !choosing
    const showLens = visible && enlarged && focused
    if (lens.hidden === showLens) lens.hidden = !showLens
    if (showLens && amount.value !== zoomFactor.toFixed(2)+'×') {
      amount.value = zoomFactor.toFixed(2)+'×'
      scale.valueAsNumber = zoomFactor
    }
    if (bar.hidden === visible) {
      bar.hidden = !visible
      if (!visible) list.hidePopover()
    }
    if (!visible) return
    const fraction = range(progress,hallStart,1)
    progressLine.style.transform = 'scaleX(' + fraction + ')'
    const atDoor = progress < hallArrival - .0001
    if (i !== current || beforeFirst !== atDoor) {
      beforeFirst = atDoor
      entries[current]?.removeAttribute('aria-current')
      current = i
      start.hidden = !atDoor && !last()
      start.textContent = atDoor ? '鉴赏' : '换厅'
      if (!atDoor) entries[i].setAttribute('aria-current','step')
      index.textContent = atDoor ? '序' : number(stations[i].number)
      title.textContent = atDoor ? '展品目录' : stations[i].name
      menu.setAttribute('aria-label',atDoor ? '展品目录' : '展品目录 · ' + stations[i].name)
      prev.title = atDoor ? '回到正门' : stations[i].number === 1 ? '返回门厅选展' : '上一件'
      next.title = atDoor ? '鉴赏第一件' : last() ? '返回门厅选展' : '下一件'
      prev.setAttribute('aria-label',prev.title)
      next.setAttribute('aria-label',next.title)
    }
    if (zoom.hidden === focused) zoom.hidden = !focused
    if (zoom.getAttribute('aria-pressed') !== String(enlarged)) {
      zoom.setAttribute('aria-pressed',String(enlarged))
      zoom.lastChild!.textContent = enlarged ? '还原' : '细看'
    }
  }
  return { render, jump }
}
