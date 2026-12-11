import type { Role } from '../../shared/workbench'
import { ApiError } from './api'

export const roleName = { visitor: '游客', volunteer: '志愿者', admin: '管理员' } satisfies Record<Role, string>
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

export function button(text: string, action: () => void, className = 'work-button') {
  const control = el('button', className, text)
  control.type = 'button'
  control.addEventListener('click', action)
  return control
}

export function page(title: string, description?: string) {
  const frame = el('section', 'workbench')
  const heading = el('header', 'work-heading')
  heading.append(el('h1', '', title))
  if (description) heading.append(el('p', '', description))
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

type Field = { name: string; label: string; value?: string; type?: string; required?: boolean; autocomplete?: string; options?: readonly (readonly [string,string])[]; max?: number; min?: number; accept?: string }
export function field(data: Field) {
  const wrapper = el('label', 'work-field')
  const control = data.options ? el('select') : data.type === 'textarea' ? el('textarea') : el('input')
  control.name = data.name
  control.required = data.required !== false
  if (control instanceof HTMLSelectElement) {
    for (const [value, text] of data.options ?? []) control.add(new Option(text,value))
  }
  if (control instanceof HTMLInputElement) {
    control.type = data.type ?? 'text'
    if (data.min) control.minLength = data.min
    if (data.accept) control.accept = data.accept
    if (data.autocomplete) control.setAttribute('autocomplete',data.autocomplete)
  }
  if (!(control instanceof HTMLSelectElement) && data.max) control.maxLength = data.max
  if (data.value !== undefined) control.value = data.value
  wrapper.append(el('span','',data.label),control)
  return wrapper
}

export function workForm(fields: HTMLElement[], label: string, run: (values: FormData, output: HTMLElement, form: HTMLFormElement) => Promise<void>) {
  const form = el('form','work-form')
  const output = flash()
  const actions = el('div','work-actions')
  const submit = el('button','work-button work-primary',label)
  submit.type = 'submit'
  actions.append(submit)
  form.append(...fields, actions, output)
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (submit.disabled) return
    submit.disabled = true
    message(output,'')
    try { await run(new FormData(form),output,form) }
    catch (error) { message(output,problem(error),true) }
    finally { submit.disabled = false }
  })
  return form
}

export const value = (form: FormData, key: string) => String(form.get(key) ?? '')

export function rowsTable(headers: string[], rows: (Node|string)[][], empty = '暂无记录') {
  if (!rows.length) return el('p','work-empty',empty)
  const wrap = el('div','work-table-wrap')
  const table = el('table','work-table')
  const header = table.createTHead().insertRow()
  for (const name of headers) {
    const cell = el('th','',name)
    cell.scope = 'col'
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

export function modal(title: string, build: (dialog: HTMLDialogElement) => HTMLElement) {
  const dialog = el('dialog','work-dialog')
  const heading = el('h2','',title)
  heading.id = 'work-dialog-title'
  dialog.setAttribute('aria-labelledby',heading.id)
  const header = el('header','work-split')
  header.append(heading, button('关闭', () => dialog.close(),'work-button work-quiet'))
  dialog.append(header,build(dialog))
  dialog.addEventListener('close', () => dialog.remove(), { once: true })
  document.body.append(dialog)
  dialog.showModal()
  return dialog
}

export function confirmAction(title: string, label: string, run: () => Promise<void>) {
  modal(title, (dialog) => workForm([],label,async () => { await run(); dialog.close() }))
}
