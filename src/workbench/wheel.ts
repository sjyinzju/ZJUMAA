import { el } from './ui'

export function wheelField(name: string, caption: string, options: string[]) {
  const group = el('fieldset', 'work-wheel')
  const label = el('legend', '', caption)
  const viewport = el('div', 'work-wheel-window')
  const track = el('div', 'work-wheel-track')
  const placeholder = el('span', 'work-wheel-option work-wheel-placeholder', '请选择')
  placeholder.setAttribute('aria-hidden', 'true')
  track.append(placeholder)

  const rowHeight = () => placeholder.getBoundingClientRect().height
  const radios = options.map((value, index) => {
    const option = el('label', 'work-wheel-option')
    option.title = value
    const radio = el('input', 'accessible')
    radio.type = 'radio'
    radio.name = name
    radio.value = value
    radio.required = true
    radio.addEventListener('change', () => track.scrollTo({ top: (index + 1) * rowHeight() }))
    option.append(radio, el('span', '', value))
    track.append(option)
    return radio
  })

  function settle() {
    const index = Math.max(0, Math.min(radios.length, Math.round(track.scrollTop / rowHeight())))
    if (index) radios[index - 1].checked = true
    else {
      const checked = radios.find((radio) => radio.checked)
      if (checked) checked.checked = false
    }
  }
  if ('onscrollend' in HTMLElement.prototype) track.addEventListener('scrollend', settle)
  else {
    let timer = 0
    track.addEventListener('scroll', () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(settle, 110)
    }, { passive: true })
  }

  viewport.append(track)
  group.append(label, viewport)
  return group
}
