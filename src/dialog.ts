export function dismissOnOutsideClick(dialog: HTMLDialogElement) {
  if ('closedBy' in HTMLDialogElement.prototype) {
    dialog.setAttribute('closedby', 'any')
    return
  }

  const outside = (event: PointerEvent) => {
    const { left, right, top, bottom } = dialog.getBoundingClientRect()
    return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom
  }
  let pressedOutside = false
  dialog.addEventListener('pointerdown', (event) => {
    pressedOutside = event.button === 0 && outside(event)
  })
  dialog.addEventListener('pointerup', (event) => {
    if (pressedOutside && event.button === 0 && outside(event)) dialog.close()
    pressedOutside = false
  })
}
