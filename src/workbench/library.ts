import './library.css'
import type { CloudDocument, Folder, FolderContents } from '../../shared/workbench'
import { renderDocument, showDocumentSection } from '../documents/document'
import { currentHref, pageHref } from '../portal/routes'
import { api, apiResponse, type WorkbenchContext } from './api'
import { icon } from './icons'
import { button, confirmAction, displayDate, downloadFile, el, field, flash, link, message, modal, operationButton, operationTable, page, problem, rowsTable, value, workForm } from './ui'

const folderHref = (id: string) => pageHref('knowledge',{ folder:id })
const docHref = (id: string) => pageHref('knowledge',{ document:id })

function downloadControl(item: FolderContents['attachments'][number], signal: AbortSignal, status: HTMLElement) {
  const path = `library/attachments/${item.id}/download`
  const control = button(item.name,async () => {
    control.disabled = true
    message(status,'')
    try {
      await downloadFile(await apiResponse(path,{ signal }),item.name)
    } catch (error) {
      if (!signal.aborted) message(status,problem(error),true)
    } finally {
      control.disabled = false
    }
  },'work-row-action')
  control.setAttribute('aria-label',`下载 ${item.name}`)
  return entryControl(control,'download')
}

function entryControl(control: HTMLElement, symbol: 'folder' | 'document' | 'download') {
  control.classList.add('work-library-entry')
  control.replaceChildren(icon(symbol),el('span','',control.textContent ?? ''))
  return control
}

function askName(title: string, name: string, apply: (name: string) => Promise<void>, max = 120) {
  modal(title,(dialog) => workForm([field({ name:'name',label:'名称',value:name,max })],'保存',async (data) => {
    await apply(value(data,'name'))
    dialog.close()
  }))
}

function controlRow(...controls: Node[]) {
  const row = el('div','work-actions')
  row.append(...controls)
  return row
}

function listFolders(roots: Folder[]) {
  const frame = page('知识库','查阅团队资料，整理个人文档。')
  frame.classList.add('work-library')
  const list = el('div','work-library-grid')
  for (const root of roots) {
    const item = link('',folderHref(root.id),'work-card work-library-volume')
    const mark = el('span','work-library-mark')
    mark.append(icon(root.ownerUid ? 'folder' : 'team'))
    const text = el('div','work-library-volume-text')
    text.append(el('span','',root.ownerUid ? '个人云文档' : '团队共享'),el('h2','',root.name))
    item.append(mark,text,icon('arrow'))
    list.append(item)
  }
  frame.append(roots.length ? list : el('p','work-empty','暂无知识库目录'))
  return frame
}

async function openFolder(id: string, ctx: WorkbenchContext) {
  const { folder, path, folders, documents, attachments } = await api<FolderContents>(`library/folders/${encodeURIComponent(id)}`,{ signal:ctx.signal })
  const frame = page(folder.name)
  frame.classList.add('work-library')
  const breadcrumb = el('nav','work-breadcrumb')
  breadcrumb.setAttribute('aria-label','文件夹路径')
  breadcrumb.append(link('知识库',pageHref('knowledge')))
  for (const item of path) {
    const crumb = item.id === folder.id ? el('span','',item.name) : link(item.name,folderHref(item.id))
    if (item.id === folder.id) crumb.setAttribute('aria-current','page')
    breadcrumb.append(icon('chevron'),crumb)
  }
  frame.prepend(breadcrumb)
  const collection = `library/folders/${folder.id}`
  const reload = () => ctx.go(currentHref(),true)
  const library = el('section','work-section work-library-contents')
  const header = el('header','work-split')
  header.append(el('h2','','文件夹内容'))
  if (folder.canEdit) {
    const create = button('新建文档',() => askName('新建文档','',async (title) => {
      const created = await api<{ id:string }>(`${collection}/documents`,{method:'POST',data:{title}})
      ctx.go(docHref(created.id))
    }),'work-button work-primary')
    create.prepend(icon('plus'))
    const newFolder = button('新建文件夹',() => askName('新建文件夹','',async (name) => {
      await api(`${collection}/folders`,{method:'POST',data:{name}})
      reload()
    }))
    const upload = button('上传附件',() => modal('上传附件',(dialog) => workForm([
      field({name:'file',label:'文件',type:'file',accept:'.doc,.docx,.xlsx,.pdf,.png,.jpg,.jpeg'}),
    ],'上传',async (data) => { await api(`${collection}/attachments`,{method:'POST',data}); dialog.close(); reload() })))
    upload.prepend(icon('upload'))
    header.append(controlRow(create,newFolder,upload))
  }
  const folderRows = folders.map((item) => [entryControl(link(item.name,folderHref(item.id),'work-text-link'),'folder'),'文件夹','—',folder.canEdit ? operationButton(item.name,(_dialog,next) => controlRow(
    button('重命名',() => next(() => askName('重命名文件夹',item.name,async (name) => {
      await api(`library/folders/${item.id}`,{method:'PATCH',data:{name}}); reload()
    })),'work-row-action'),
    button('删除',() => next(() => confirmAction(`删除文件夹 ${item.name}`,'确认删除',async () => {
      await api(`library/folders/${item.id}`,{method:'DELETE'}); reload()
    })),'work-row-action work-destructive'),
  )) : ''])
  const docRows = documents.map((item) => [entryControl(link(item.title,docHref(item.id),'work-text-link'),'document'),'云文档',displayDate(item.updatedAt),folder.canEdit
    ? operationButton(item.title,(_dialog,next) => controlRow(button('删除',() => next(() => confirmAction(`删除《${item.title}》`,'确认删除',async () => {
      await api(`library/documents/${item.id}`,{method:'DELETE'}); reload()
    })),'work-row-action work-destructive'))) : ''])
  const status = flash()
  const fileRows = attachments.map((item) => {
    const size = item.bytes >= 1024 * 1024 ? `${(item.bytes/1024/1024).toFixed(1)} MB` : `${Math.max(1,Math.ceil(item.bytes/1024))} KB`
    return [downloadControl(item,ctx.signal,status),'附件',size,folder.canEdit ? operationButton(item.name,(_dialog,next) => controlRow(
        button('重命名',() => next(() => askName('重命名附件',item.name,async (name) => {
          await api(`library/attachments/${item.id}`,{method:'PATCH',data:{name}}); reload()
        },180)),'work-row-action'),
        button('删除',() => next(() => confirmAction(`删除 ${item.name}`,'确认删除',async () => {
          await api(`library/attachments/${item.id}`,{method:'DELETE'}); reload()
        })),'work-row-action work-destructive'),
    )) : '']
  })
  const columns = ['名称','类型','更新或大小']
  const rows = [...folderRows,...docRows,...fileRows]
  const table = folder.canEdit
    ? operationTable(columns,rows,'这个文件夹暂时为空')
    : rowsTable(columns,rows.map((row) => row.slice(0,3)),'这个文件夹暂时为空')
  library.append(header,table,status)
  frame.append(library)
  return frame
}

async function editorModule() {
  const module = await import('quill')
  await import('quill/dist/quill.snow.css')
  return module
}

async function openDocument(id: string, ctx: WorkbenchContext, params: URLSearchParams) {
  const [data, { default: Quill }] = await Promise.all([
    api<CloudDocument>(`library/documents/${encodeURIComponent(id)}`,{ signal:ctx.signal }),editorModule(),
  ])
  const frame = el('div',`workbench work-cloud${data.canEdit ? ' work-cloud-editable' : ''}`)
  const article = el('article')
  const nav = el('nav','work-doc-nav')
  nav.setAttribute('aria-label','文件位置')
  nav.append(link('知识库',pageHref('knowledge')),link('返回文件夹',folderHref(data.folderId)))
  const title = el('h1','',data.title)
  const update = el('p','work-meta',`更新于 ${displayDate(data.updatedAt)}`)
  const editor = el('div','work-editor')
  article.append(title,update)
  if (data.canEdit) {
    const panel = el('div')
    panel.append(editor)
    article.append(workForm([field({name:'title',label:'文档标题',value:data.title,max:120}),panel],'保存文档',async (values,notice)=>{
      const input = { title:value(values,'title'),body:{ops:quill.getContents().ops},revision:data.revision }
      const saved = await api<{revision:number;updatedAt:string}>(`library/documents/${data.id}`,{method:'PUT',data:input})
      data.revision = saved.revision
      title.textContent = input.title
      update.textContent = `更新于 ${displayDate(saved.updatedAt)}`
      updateOutline()
      message(notice,'已保存')
    }))
  } else article.append(editor)
  const quill = new Quill(editor,{
    theme:'snow', bounds:editor, readOnly:!data.canEdit, formats:['header','bold','italic','underline','list','link'],
    modules:{ toolbar:data.canEdit ? [[{header:2}],['bold','italic','underline'],[{list:'ordered'},{list:'bullet'}],['link','clean']] : false },
    placeholder:data.canEdit ? '撰写正文…' : undefined,
  })
  quill.root.setAttribute('aria-label','文档正文')
  if (data.canEdit) {
    quill.root.setAttribute('role','textbox')
    quill.root.setAttribute('aria-multiline','true')
    labelFormattingControls(editor.previousElementSibling!)
    editor.querySelector<HTMLInputElement>('.ql-tooltip input')?.setAttribute('aria-label','链接网址')
  }
  quill.setContents(data.body.ops)
  const refreshOutline = renderDocument(frame,{ article,navigation:nav,sectionHref:(section)=>pageHref('knowledge',{ document:data.id,section }) })
  function updateOutline() {
    quill.root.querySelectorAll('h2').forEach((heading,index) => { heading.id = `document-section-${index+1}` })
    refreshOutline()
    showDocumentSection(frame,new URLSearchParams(location.search).get('section') ?? '')
  }
  updateOutline()
  frame.addEventListener('click',(event)=>{
    const anchor=(event.target as Element).closest<HTMLAnchorElement>('a[data-section]')
    if (!anchor || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    const heading = showDocumentSection(frame,anchor.dataset.section!)
    if (!heading) return
    history.replaceState(history.state,'',anchor.href)
    heading.focus({ preventScroll:true })
    heading.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
  })
  const section=params.get('section')
  if (section) requestAnimationFrame(()=>{
    if (!ctx.signal.aborted) showDocumentSection(frame,section)?.scrollIntoView({block:'start'})
  })
  return frame
}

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

export async function library(ctx: WorkbenchContext, params: URLSearchParams) {
  const folder = params.get('folder')
  const document = params.get('document')
  if (folder) return openFolder(folder,ctx)
  if (document) return openDocument(document,ctx,params)
  const roots = await api<Folder[]>('library',{ signal:ctx.signal })
  if (params.get('view') === 'mine') {
    const mine = roots.find((root)=>root.ownerUid===ctx.account!.uid)
    if (mine) return openFolder(mine.id,ctx)
  }
  return listFolders(roots)
}
