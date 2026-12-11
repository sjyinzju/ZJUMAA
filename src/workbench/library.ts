import type { CloudDocument, Folder, FolderContents } from '../../shared/workbench'
import { renderDocument, showDocumentSection } from '../documents/document'
import { currentHref, pageHref } from '../portal/routes'
import { api, apiUrl, attachmentBlob, crossOriginApi, type WorkbenchContext } from './api'
import { button, confirmAction, displayDate, el, field, flash, link, message, modal, operationButton, operationTable, page, problem, value, workForm } from './ui'

const folderHref = (id: string) => pageHref('knowledge',{ folder:id })
const docHref = (id: string) => pageHref('knowledge',{ document:id })

function downloadControl(item: FolderContents['attachments'][number], signal: AbortSignal, status: HTMLElement) {
  const path = `library/attachments/${item.id}/download`
  const anchor = link('下载',apiUrl(path),'work-text-link')
  anchor.download = item.name
  if (!crossOriginApi) return anchor
  const control = button('下载',async () => {
    control.disabled = true
    message(status,'')
    try {
      const data = await attachmentBlob(path,signal)
      const url = URL.createObjectURL(data)
      anchor.href = url
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url),1000)
    } catch (error) {
      if (!signal.aborted) message(status,problem(error),true)
    } finally {
      control.disabled = false
    }
  },'work-button work-small')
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
  const frame = page('知识库')
  const list = el('div','work-library-grid')
  for (const root of roots) {
    const item = link(root.name,folderHref(root.id),'work-card work-folder-link')
    if (root.canEdit && root.ownerUid) item.append(el('span','work-tag','我的文件夹'))
    list.append(item)
  }
  frame.append(list)
  return frame
}

async function openFolder(id: string, ctx: WorkbenchContext) {
  const { folder, path, folders, documents, attachments } = await api<FolderContents>(`library/folders/${encodeURIComponent(id)}`,{ signal:ctx.signal })
  const frame = page(folder.name)
  const breadcrumb = el('nav','work-breadcrumb')
  breadcrumb.setAttribute('aria-label','文件夹路径')
  breadcrumb.append(link('知识库',pageHref('knowledge')))
  for (const item of path) breadcrumb.append(el('span','','/'),item.id === folder.id ? el('span','',item.name) : link(item.name,folderHref(item.id)))
  frame.prepend(breadcrumb)
  const collection = `library/folders/${folder.id}`
  const reload = () => ctx.go(currentHref(),true)
  if (folder.canEdit) {
    const toolbar = el('div','work-actions work-operations-end')
    toolbar.append(operationButton('文件夹操作',(_dialog,next) => controlRow(
      button('新建文档',() => next(() => askName('新建文档','',async (title) => {
        const created = await api<{ id:string }>(`${collection}/documents`,{method:'POST',data:{title}})
        ctx.go(docHref(created.id))
      })),'work-row-action'),
      button('新建文件夹',() => next(() => askName('新建文件夹','',async (name) => {
        await api(`${collection}/folders`,{method:'POST',data:{name}})
        reload()
      })),'work-row-action'),
      button('上传附件',() => next(() => modal('上传附件',(dialog) => workForm([
        field({name:'file',label:'文件',type:'file',accept:'.doc,.docx,.xlsx,.pdf,.png,.jpg,.jpeg'}),
      ],'上传',async (data) => { await api(`${collection}/attachments`,{method:'POST',data}); dialog.close(); reload() }))),
      'work-row-action'),
    ),'文件夹操作'))
    frame.append(toolbar)
  }
  const folderRows = folders.map((item) => [link(item.name,folderHref(item.id),'work-text-link'),'文件夹','—',folder.canEdit ? operationButton(item.name,(_dialog,next) => controlRow(
    button('重命名',() => next(() => askName('重命名文件夹',item.name,async (name) => {
      await api(`library/folders/${item.id}`,{method:'PATCH',data:{name}}); reload()
    })),'work-row-action'),
    button('删除',() => next(() => confirmAction(`删除文件夹 ${item.name}`,'确认删除',async () => {
      await api(`library/folders/${item.id}`,{method:'DELETE'}); reload()
    })),'work-row-action work-destructive'),
  )) : ''])
  const docRows = documents.map((item) => [link(item.title,docHref(item.id),'work-text-link'),'云文档',displayDate(item.updatedAt),folder.canEdit
    ? operationButton(item.title,(_dialog,next) => controlRow(button('删除',() => next(() => confirmAction(`删除《${item.title}》`,'确认删除',async () => {
      await api(`library/documents/${item.id}`,{method:'DELETE'}); reload()
    })),'work-row-action work-destructive'))) : ''])
  const fileRows = attachments.map((item) => {
    const size = item.bytes >= 1024 * 1024 ? `${(item.bytes/1024/1024).toFixed(1)} MB` : `${Math.max(1,Math.ceil(item.bytes/1024))} KB`
    return [item.name,'附件',size,operationButton(item.name,(_dialog,next) => {
      const status = flash()
      const controls = controlRow(downloadControl(item,ctx.signal,status))
      if (folder.canEdit) controls.append(
        button('重命名',() => next(() => askName('重命名附件',item.name,async (name) => {
          await api(`library/attachments/${item.id}`,{method:'PATCH',data:{name}}); reload()
        },180)),'work-row-action'),
        button('删除',() => next(() => confirmAction(`删除 ${item.name}`,'确认删除',async () => {
          await api(`library/attachments/${item.id}`,{method:'DELETE'}); reload()
        })),'work-row-action work-destructive'),
      )
      const content = el('div')
      content.append(controls,status)
      return content
    })]
  })
  const library = el('section','work-section')
  library.append(operationTable(['名称','类型','更新或大小'],[...folderRows,...docRows,...fileRows],'这个文件夹暂时为空'))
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
  const frame = el('div','work-cloud')
  const article = el('article')
  const nav = el('nav','work-doc-nav')
  nav.append(link('知识库',pageHref('knowledge')),link('返回文件夹',folderHref(data.folderId)))
  const title = el('h1','',data.title)
  const update = el('p','work-meta',`更新于 ${displayDate(data.updatedAt)}`)
  const editor = el('div','work-editor')
  article.append(title,update)
  if (data.canEdit) article.append(workForm([field({name:'title',label:'文档标题',value:data.title,max:120}),editor],'保存文档',async (values,notice)=>{
    const input = { title:value(values,'title'),body:{ops:quill.getContents().ops},revision:data.revision }
    const saved = await api<{revision:number;updatedAt:string}>(`library/documents/${data.id}`,{method:'PUT',data:input})
    data.revision = saved.revision
    title.textContent = input.title
    update.textContent = `更新于 ${displayDate(saved.updatedAt)}`
    updateOutline()
    message(notice,'已保存')
  }))
  else article.append(editor)
  const quill = new Quill(editor,{
    theme:'snow', readOnly:!data.canEdit, formats:['header','bold','italic','underline','list','link'],
    modules:{ toolbar:data.canEdit ? [[{header:[2,false]}],['bold','italic','underline'],[{list:'ordered'},{list:'bullet'}],['link','clean']] : false },
  })
  quill.root.setAttribute('aria-label','文档正文')
  quill.setContents(data.body.ops)
  const refreshOutline = renderDocument(frame,{ article,navigation:nav,sectionHref:(section)=>pageHref('knowledge',{ document:data.id,section }) })
  function updateOutline() {
    quill.root.querySelectorAll('h2').forEach((heading,index) => { heading.id = `document-section-${index+1}` })
    refreshOutline()
  }
  updateOutline()
  frame.addEventListener('click',(event)=>{
    const anchor=(event.target as Element).closest<HTMLAnchorElement>('a[data-section]')
    if (!anchor || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    showDocumentSection(frame,anchor.dataset.section!)?.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
  })
  const section=params.get('section')
  if (section) requestAnimationFrame(()=>showDocumentSection(frame,section)?.scrollIntoView({block:'start'}))
  return frame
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
