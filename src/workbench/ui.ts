import { dismissOnOutsideClick } from '../dialog'
import { ApiError } from './api'
import { icon } from './icons'

export { roleName } from '../../shared/workbench'
export const memberStatus = { formal: '正式志愿者', intern: '实习志愿者' }
export const attendanceName = { pending: '待登记', attended: '已参加', absent: '缺席' }
export const registrationName = { registered: '已报名', cancelled: '已取消' }
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' })

export const displayDate = (date: string | null) => date ? dateFormat.format(new Date(date)) : '—'
export const localDate = (date: string | null) => date ? new Date(Date.parse(date) + 8 * 3600000).toISOString().slice(0,16) : ''
export const fromLocalDate = (value: string) => value ? new Date(`${value}+08:00`).toISOString() : null

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

export function link(text: string, href: string, className = '') {
  const node = el('a', className, text)
  node.href = href
  return node
}

export async function downloadFile(response: Response, filename: string) {
  const url = URL.createObjectURL(await response.blob())
  const download = link('',url)
  download.download = filename
  download.click()
  window.setTimeout(() => URL.revokeObjectURL(url),1000)
}

export function button(text: string, action: () => void, className = 'work-button') {
  const control = el('button', className, text)
  control.type = 'button'
  control.addEventListener('click', action)
  return control
}

export function page(title: string, description?: string) {
  const frame = el('section', 'workbench')
  const heading = el('header', 'work-heading')
  const copy = el('div')
  copy.append(el('h1', '', title))
  if (description) copy.append(el('p', '', description))
  heading.append(copy)
  frame.append(heading)
  return frame
}

export function flash() {
  const output = el('p', 'work-feedback')
  output.setAttribute('role','status')
  return output
}

export function message(output: HTMLElement, text: string, failed = false) {
  output.textContent = text
  output.classList.toggle('work-error', failed)
}

export function problem(error: unknown) {
  return error instanceof ApiError ? error.message : '暂时无法完成操作，请重试'
}

type Field = { name: string; label: string; value?: string; type?: string; required?: boolean; autocomplete?: string; max?: number; min?: number; accept?: string }
export function field(data: Field) {
  const wrapper = el('label', 'work-field')
  const control = data.type === 'textarea' ? el('textarea') : el('input')
  control.name = data.name
  control.required = data.required !== false
  if (control instanceof HTMLInputElement) {
    control.type = data.type ?? 'text'
    if (data.min) control.minLength = data.min
    if (data.accept) control.accept = data.accept
    if (data.autocomplete) control.setAttribute('autocomplete',data.autocomplete)
  }
  if (data.max) control.maxLength = data.max
  if (data.value !== undefined) control.value = data.value
  wrapper.append(el('span','',data.label),control)
  return wrapper
}

type SubmitAction = { label: string; value?: string; destructive?: boolean }

export function workForm(fields: HTMLElement[], submitActions: string | [SubmitAction, ...SubmitAction[]], run: (values: FormData, output: HTMLElement, form: HTMLFormElement) => Promise<void>,
  secondaryActions: HTMLElement[] = []) {
  const form = el('form','work-form')
  form.method = 'post'
  const output = flash()
  const actions = el('div','work-actions')
  const choices: SubmitAction[] = typeof submitActions === 'string' ? [{ label:submitActions }] : submitActions
  const submits = choices.map((action, index) => {
    const style = index === 0 ? ' work-primary' : action.destructive ? ' work-destructive' : ''
    const submit = el('button',`work-button${style}`,action.label)
    submit.type = 'submit'
    if (action.value) {
      submit.name = 'action'
      submit.value = action.value
    }
    return submit
  })
  actions.append(...secondaryActions,...submits)
  form.append(...fields, actions, output)
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (submits[0].disabled) return
    const values = new FormData(form,event.submitter)
    for (const submit of submits) submit.disabled = true
    form.classList.add('work-submitting')
    message(output,'')
    try { await run(values,output,form) }
    catch (error) { message(output,problem(error),true) }
    finally {
      for (const submit of submits) submit.disabled = false
      form.classList.remove('work-submitting')
    }
  })
  return form
}

export const value = (form: FormData, key: string) => String(form.get(key) ?? '')

export function rowsTable(headers: (Node|string)[], rows: (Node|string)[][], empty = '暂无记录', label = '数据表格') {
  if (!rows.length) return el('p','work-empty',empty)
  const wrap = el('div','work-table-wrap')
  wrap.tabIndex = 0
  wrap.setAttribute('role','region')
  wrap.setAttribute('aria-label',label)
  const table = el('table','work-table')
  const header = table.createTHead().insertRow()
  for (const title of headers) {
    const cell = el('th')
    cell.scope = 'col'
    cell.append(title)
    header.append(cell)
  }
  const tbody = table.createTBody()
  for (const row of rows) {
    const tr = tbody.insertRow()
    for (const value of row) tr.insertCell().append(value)
  }
  wrap.append(table)
  return wrap
}

export function operationTable(headers: (Node|string)[], rows: (Node|string)[][], empty?: string) {
  const table = rowsTable([...headers,'操作'],rows,empty)
  table.classList.add('work-operation-table')
  return table
}

let dialogCount = 0

export function modal(title: string, build: (dialog: HTMLDialogElement) => HTMLElement, confirming = false) {
  const dialog = el('dialog','work-dialog')
  const heading = el('h2','',title)
  heading.id = `work-dialog-title-${++dialogCount}`
  dialog.setAttribute('aria-labelledby',heading.id)
  const header = el('header','work-split')
  const close = button(confirming ? '取消' : '', () => dialog.close(),'work-button work-quiet')
  if (!confirming) {
    close.append(icon('close'))
    close.setAttribute('aria-label','关闭')
  }
  close.autofocus = confirming
  header.append(heading, close)
  dialog.append(header,build(dialog))
  dismissOnOutsideClick(dialog)
  dialog.addEventListener('close', () => dialog.remove(), { once: true })
  document.body.append(dialog)
  dialog.showModal()
  return dialog
}

export function confirmAction(title: string, label: string, run: () => Promise<void>, detail?: string) {
  modal(title, (dialog) => workForm(detail ? [el('p','work-prose',detail)] : [],label,async () => { await run(); dialog.close() }), true)
}

export function operationButton(title: string, build: (dialog: HTMLDialogElement, next: (open: () => void) => void) => HTMLElement,
  label = `操作 ${title}`) {
  const trigger = button('',() => modal(title,(dialog) => build(dialog,(open) => {
    dialog.addEventListener('close',open,{ once:true })
    dialog.close()
  })),'work-row-action work-operation-trigger')
  trigger.append(icon('more'))
  trigger.title = label
  trigger.setAttribute('aria-label',label)
  trigger.setAttribute('aria-haspopup','dialog')
  return trigger
}
