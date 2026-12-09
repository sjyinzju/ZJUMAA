/** Give input and pending paint priority over the next asset upload. */
export function idle(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function')
      requestIdleCallback(() => resolve(), { timeout: 350 })
    else setTimeout(resolve, 24)
  })
}
