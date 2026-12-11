import { el } from './ui'

type WheelOption = readonly [value: string, label: string]

export const wheelOptions = (values: Iterable<string>): WheelOption[] => Array.from(values, (value) => [value, value])

export function wheelGroup(...fields: HTMLFieldSetElement[]) {
  const group = el('div', 'work-wheel-group')
  group.append(...fields)
  return group
}

export function wheelField(name: string, caption: string, options: readonly WheelOption[], value?: string) {
  const group = el('fieldset', 'work-wheel')
  const viewport = el('div', 'work-wheel-window')
  const track = el('div', 'work-wheel-track')
  const initial = options.findIndex(([key]) => key === value)
  let selected = Math.max(0, initial)
  let lastWheel = -Infinity
  let frame = 0
  let settleTimer = 0
  let movingToSelection = false

  const choices: readonly (readonly [string | null, string])[] = initial < 0 ? [[null, '请选择'], ...options] : options
  const rows = choices.map(([key, title], index) => {
    const row = el(key === null ? 'div' : 'label', 'work-wheel-option')
    const text = el('span', '', title)
    row.title = title
    let radio = null
    if (key !== null) {
      radio = el('input', 'accessible')
      radio.type = 'radio'
      radio.name = name
      radio.value = key
      radio.required = true
      radio.defaultChecked = index === initial
      radio.addEventListener('change', () => {
        select(index)
        move()
      })
      row.append(radio)
    } else {
      row.setAttribute('aria-hidden', 'true')
    }
    row.append(text)
    track.append(row)
    return { row, radio, text }
  })

  const rowHeight = () => rows[0].row.getBoundingClientRect().height

  function select(index: number, notify = false) {
    if (selected === index) return
    const previous = rows[selected].radio
    const next = rows[index].radio
    if (previous) previous.checked = false
    if (next) next.checked = true
    selected = index
    if (notify) group.dispatchEvent(new Event('change', { bubbles:true }))
  }

  function move(behavior: ScrollBehavior = 'auto') {
    const top = selected * rowHeight()
    if (Math.abs(track.scrollTop - top) < 1) return
    movingToSelection = true
    track.scrollTo({ top, behavior })
  }

  function draw() {
    frame = 0
    const height = rowHeight()
    if (!height) return
    const center = track.scrollTop / height
    const middle = Math.round(center)
    for (let index = Math.max(0, middle - 2); index <= Math.min(rows.length - 1, middle + 2); index++) {
      const offset = Math.max(-2, Math.min(2, index - center))
      rows[index].text.style.setProperty('--wheel-tilt', `${-offset * 39}deg`)
      rows[index].text.style.setProperty('--wheel-depth', String(Math.abs(offset)))
    }
  }

  function settle() {
    const height = rowHeight()
    if (!height) return
    const index = Math.max(0, Math.min(rows.length - 1, Math.round(track.scrollTop / height)))
    if (movingToSelection) {
      movingToSelection = false
      if (index !== selected) move('instant')
    } else {
      select(index, true)
    }
  }

  const scrollEnd = 'onscrollend' in HTMLElement.prototype
  track.addEventListener('scroll', () => {
    if (!frame) frame = requestAnimationFrame(draw)
    if (!scrollEnd) {
      window.clearTimeout(settleTimer)
      settleTimer = window.setTimeout(settle, 120)
    }
  }, { passive:true })
  if (scrollEnd) track.addEventListener('scrollend', settle)
  track.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'mouse') movingToSelection = false
  })

  track.addEventListener('wheel', (event) => {
    if (event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX) || !event.cancelable) return
    event.preventDefault()
    // Group small pixel deltas from the same trackpad gesture. Mouse notches may arrive in quick succession.
    const step = (event.deltaMode !== 0 || Math.abs(event.deltaY) >= 100 || event.timeStamp - lastWheel > 100)
    lastWheel = event.timeStamp
    const next = selected + Math.sign(event.deltaY)
    if (!step || next < 0 || next >= rows.length) return
    select(next, true)
    move()
  }, { passive:false })

  viewport.append(track)
  group.append(el('legend', '', caption), viewport)
  requestAnimationFrame(() => {
    move('instant')
    draw()
  })
  return group
}
