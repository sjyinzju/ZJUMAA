import Quill from 'quill'
import 'quill/dist/quill.snow.css'
import type { CloudDocument } from '../../shared/workbench'
import { showDocumentSection } from '../documents/document'
import { pageHref, readRoute } from '../portal/routes'
import { api, type WorkbenchContext } from './api'
import { button, displayDate, el, flash, message, problem } from './ui'

function labelFormattingControls(toolbar: Element) {
  toolbar.setAttribute('role','group')
  toolbar.setAttribute('aria-label','正文格式')
  const labels = {
    '.ql-header': '小标题', '.ql-bold': '加粗', '.ql-italic': '斜体', '.ql-underline': '下划线',
    '.ql-list[value="ordered"]': '编号列表', '.ql-list[value="bullet"]': '项目列表',
    '.ql-link': '插入链接', '.ql-clean': '清除格式',
  }
  for (const [selector,label] of Object.entries(labels)) {
    const control = toolbar.querySelector<HTMLButtonElement>(selector)!
    control.setAttribute('aria-label',label)
    control.title = label
  }
}

export function showDocument(frame: HTMLElement, article: HTMLElement, data: CloudDocument, params: URLSearchParams,
  ctx: WorkbenchContext, refreshOutline: () => void, rename: (name: string) => void) {
  article.classList.add('work-library-paper')
  const status = el('span','work-meta',`更新于 ${displayDate(data.updatedAt)}`)
  status.setAttribute('role','status')
  const actions = el('div','work-actions')
  const notice = flash()
  const title = el('h1','',data.title)
  const editor = el('div','work-editor')
  const top = el('header','work-split work-doc-actions')
  const copy = button('复制链接',async () => {
    try {
      const query = new URLSearchParams({ document:data.id })
      const section = new URLSearchParams(location.search).get('section')
      if (section) query.set('section',section)
      await navigator.clipboard.writeText(new URL(pageHref('knowledge',query),location.origin).href)
      copy.textContent = '已复制'
      window.setTimeout(() => { copy.textContent = '复制链接' },1800)
    } catch {
      message(notice,'请从浏览器地址栏复制链接',true)
    }
  },'work-button work-small work-quiet')
  actions.append(copy)
  top.append(status,actions)
  article.append(top,notice,title,editor)
  const quill = new Quill(editor,{
    theme:'snow',bounds:article,readOnly:true,formats:['header','bold','italic','underline','list','link'],
    modules:{toolbar:data.canEdit ? [[{header:2}],['bold','italic','underline'],[{list:'ordered'},{list:'bullet'}],['link','clean']] : false},
  })
  quill.setContents(data.body.ops)
  quill.root.setAttribute('aria-label','文档正文')
  function updateOutline() {
    quill.root.querySelectorAll('h2').forEach((heading,index) => { heading.id = `document-section-${index+1}` })
    refreshOutline()
    showDocumentSection(frame,new URLSearchParams(location.search).get('section') ?? '')
  }
  updateOutline()
  if (data.canEdit) {
    const input = el('input','work-doc-title')
    input.value = data.title
    input.maxLength = 120
    input.placeholder = '文档标题'
    input.setAttribute('aria-label','文档标题')
    input.autocomplete = 'off'
    title.after(input)
    const toolbar = editor.previousElementSibling!
    labelFormattingControls(toolbar)
    editor.querySelector<HTMLInputElement>('.ql-tooltip input')?.setAttribute('aria-label','链接网址')
    const toggle = button('编辑',async () => {
      if (quill.isEnabled() && !await save()) return
      if (ctx.signal.aborted) return
      setMode(!quill.isEnabled())
      const query = new URLSearchParams(location.search)
      if (quill.isEnabled()) query.set('edit','1')
      else query.delete('edit')
      history.replaceState(history.state,'',pageHref('knowledge',query))
    },'work-button work-small')
    const commit = button('保存',() => void save(),'work-button work-small work-primary')
    commit.setAttribute('aria-label','保存文档')
    commit.title = '保存文档 (Ctrl+S)'
    actions.append(toggle,commit)

    let timer: number | undefined
    let changes = 0
    let saved = 0
    let pending: Promise<boolean> | undefined

    function setMode(edit: boolean) {
      frame.classList.toggle('work-cloud-editable',edit)
      quill.enable(edit)
      title.classList.toggle('accessible',edit)
      input.hidden = commit.hidden = !edit
      toggle.textContent = edit ? '阅读' : '编辑'
      toggle.classList.toggle('work-primary',!edit)
      if (edit) {
        quill.root.setAttribute('role','textbox')
        quill.root.setAttribute('aria-multiline','true')
        quill.root.dataset.placeholder = '撰写正文…'
        quill.focus({preventScroll:true})
      } else {
        quill.root.removeAttribute('role')
        quill.root.removeAttribute('aria-multiline')
        delete quill.root.dataset.placeholder
      }
    }

    function changed() {
      changes++
      status.textContent = '未保存'
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void save(),1000)
    }

    async function write() {
      try {
        while (saved !== changes) {
          const version = changes
          const name = input.value.trim()
          if (!name) {
            message(notice,'请输入文档标题',true)
            input.focus()
            return false
          }
          status.textContent = '保存中…'
          const updated = await api<{revision:number;updatedAt:string}>(`library/documents/${data.id}`,{
            method:'PUT', data:{title:name,body:{ ops:quill.getContents().ops },revision:data.revision},
          })
          data.revision = updated.revision
          data.updatedAt = updated.updatedAt
          saved = version
          if (name !== data.title) {
            data.title = name
            title.textContent = name
            rename(name)
          }
        }
        updateOutline()
        message(notice,'')
        status.textContent = `已保存 · ${displayDate(data.updatedAt)}`
        return true
      } catch (error) {
        status.textContent = '未保存'
        message(notice,problem(error),true)
        return false
      }
    }
    function save() {
      window.clearTimeout(timer)
      if (!pending) pending = write().finally(() => { pending = undefined })
      return pending
    }

    input.addEventListener('input',changed)
    quill.on('text-change',changed)
    article.addEventListener('keydown',(event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && quill.isEnabled()) {
        event.preventDefault()
        void save()
      }
    })
    const {signal} = ctx
    window.addEventListener('beforeunload',(event) => {
      if (saved !== changes) event.preventDefault()
    },{ signal })
    document.addEventListener('click',async (event) => {
      if (saved === changes || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      const anchor = (event.target as Element).closest<HTMLAnchorElement>('a[href]')
      if (!anchor || anchor.dataset.section || anchor.target || anchor.hasAttribute('download')) return
      const target = readRoute(new URL(anchor.href))
      if (!target) return
      event.preventDefault()
      if (await save() && !signal.aborted) ctx.go(target.href)
    },{ capture:true,signal })
    signal.addEventListener('abort',() => {
      window.clearTimeout(timer)
      if (saved !== changes) void save()
    },{ once:true })
    setMode(params.get('edit') === '1')
  } else actions.prepend(el('span','work-tag','只读'))

  frame.addEventListener('click',(event) => {
    const anchor = (event.target as Element).closest<HTMLAnchorElement>('a[data-section]')
    if (!anchor || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    const heading = showDocumentSection(frame,anchor.dataset.section!)
    if (!heading) return
    const query = new URLSearchParams(location.search)
    query.set('section',heading.id)
    history.replaceState(history.state,'',pageHref('knowledge',query))
    heading.focus({ preventScroll:true })
    heading.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
  })
  const section = params.get('section')
  if (section) requestAnimationFrame(() => {
    if (!ctx.signal.aborted) showDocumentSection(frame,section)?.scrollIntoView({block:'start'})
  })
}
