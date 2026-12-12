import { icon } from '../workbench/icons'
import { button, el } from '../workbench/ui'
import { pageHref } from '../portal/routes'
import { entranceMenuStop, exhibitStop, hallStart, quizEntrance, range, stations } from './route'

export function tourNavigation(root: HTMLElement, visit: (position: number) => void, magnify: () => void, setScale: (value:number) => void) {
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

  function jump(i: number) {
    list.hidePopover()
    const station = stations[i]
    const params = new URLSearchParams()
    if (station) params.set('exhibit',station.file)
    if (root.classList.contains('twilight')) params.set('light','dusk')
    history.replaceState({ entranceMenu:i < 0 },'',pageHref('',params))
    if (i < 0) visit(entranceMenuStop)
    else if (!station) visit(1)
    else visit(exhibitStop(station))
  }
  const number = (i: number) => String(i+1).padStart(2,'0')
  const entries = stations.map(({name},i) => {
    const entry = button(name,() => jump(i),'tour-entry')
    entry.prepend(el('span','',number(i)))
    return entry
  })
  const home = button('回到正门',() => jump(-1),'tour-entry')
  home.prepend(icon('museum'))
  list.append(home,...entries,button('馆中问答',() => jump(stations.length),'tour-entry'))
  const prev = button('',() => jump(current-1),'tour-prev')
  const next = button('',() => jump(beforeFirst ? 0 : current+1),'tour-next')
  prev.append(icon('arrow'))
  const start = el('span','','鉴赏')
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
  root.append(bar,list,lens)

  function render(progress: number, i: number, focused: boolean, enlarged: boolean, zoomFactor: number) {
    const visible = progress > hallStart && progress < quizEntrance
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
    const fraction = range(progress,hallStart,quizEntrance)
    progressLine.style.transform = 'scaleX(' + fraction + ')'
    const atDoor = progress < stations[0].start
    if (i !== current || beforeFirst !== atDoor) {
      beforeFirst = atDoor
      start.hidden = !atDoor
      entries[current]?.removeAttribute('aria-current')
      current = i
      if (!atDoor) entries[i].setAttribute('aria-current','step')
      index.textContent = atDoor ? '序' : number(i)
      title.textContent = atDoor ? '展品目录' : stations[i].name
      menu.setAttribute('aria-label',atDoor ? '展品目录' : '展品目录 · ' + stations[i].name)
      prev.title = i === 0 ? '回到正门' : '上一件'
      next.title = atDoor ? '鉴赏第一件' : i === stations.length - 1 ? '馆中问答' : '下一件'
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
