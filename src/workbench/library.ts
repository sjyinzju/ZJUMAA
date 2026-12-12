import './library.css'
import type { Account, CloudDocument, DocumentEntry, Folder, FolderContents } from '../../shared/workbench'
import { renderDocument } from '../documents/document'
import { currentHref, pageHref } from '../portal/routes'
import { api, apiResponse, type WorkbenchContext } from './api'
import { icon } from './icons'
import { button, confirmAction, displayDate, downloadFile, el, field, flash, link, message, modal, operationButton, operationTable, page, problem, rowsTable, value, workForm } from './ui'

const folderHref = (id: string) => pageHref('knowledge',{ folder:id })
const docHref = (id: string) => pageHref('knowledge',{ document:id })
const folderName = (folder: Folder) => folder.ownerUid && !folder.parentId ? '个人云文档' : folder.name
type LoadFolder = (id: string) => Promise<FolderContents>
type Recent = Pick<DocumentEntry,'id'|'title'>[]
const sessions = new WeakMap<Account,{recent: Recent; sidebarOpen: boolean}>()

function entryControl<T extends HTMLElement>(control: T, symbol: 'folder' | 'team' | 'document' | 'download') {
  control.classList.add('work-library-entry')
  control.replaceChildren(icon(symbol),el('span','',control.textContent ?? ''))
  return control
}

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

function searchLibrary(roots: Folder[], recent: Recent, loadFolder: LoadFolder, signal: AbortSignal) {
  const dialog = modal('搜索知识库',(dialog) => {
    const body = el('div','work-library-search')
    const input = el('input')
    input.type = 'search'
    input.placeholder = '搜索文档、文件夹和附件…'
    input.setAttribute('aria-label','按名称搜索')
    input.autofocus = true
    const status = flash()
    const feedback = flash()
    const results = el('div','work-search-results')
    body.append(input,status,results,feedback)
    const folders: FolderContents[] = []
    const queue = [...roots]
    let indexing = false

    function render(added?: FolderContents) {
      const query = input.value.trim().toLowerCase()
      if (!query) {
        message(status,'')
        results.replaceChildren()
        if (recent.length) results.append(el('strong','work-library-note','最近访问'),
          ...recent.map((item) => entryControl(link(item.title,docHref(item.id)),'document')))
        return
      }
      const matches = document.createDocumentFragment()
      const add = (item: HTMLElement, path: string) => {
        item.append(el('small','',path))
        matches.append(item)
      }
      for (const group of added ? [added] : folders) {
        const path = group.path.map((part) => part.name).join(' / ')
        if (folderName(group.folder).toLowerCase().includes(query)) {
          add(entryControl(link(folderName(group.folder),folderHref(group.folder.id)),'folder'),path)
        }
        for (const doc of group.documents) {
          if (doc.title.toLowerCase().includes(query)) add(entryControl(link(doc.title,docHref(doc.id)),'document'),path)
        }
        for (const attachment of group.attachments) {
          if (attachment.name.toLowerCase().includes(query)) add(downloadControl(attachment,signal,feedback),path)
        }
      }
      if (added) results.append(matches)
      else results.replaceChildren(matches)
      message(status,indexing && queue.length ? '正在搜索…' : results.childElementCount ? '' : '未找到匹配的内容')
    }

    async function search() {
      if (indexing || !queue.length || !input.value.trim()) return render()
      indexing = true
      render()
      try {
        while (queue.length && dialog.open && input.value.trim()) {
          const group = await loadFolder(queue[0].id)
          queue.shift()
          folders.push(group)
          queue.push(...group.folders)
          if (dialog.open) render(group)
        }
        indexing = false
      } catch (error) {
        indexing = false
        if (!signal.aborted) message(status,problem(error),true)
      }
    }
    results.addEventListener('click',(event) => {
      if ((event.target as Element).closest('a')) dialog.close()
    })
    input.addEventListener('input',search)
    input.addEventListener('keydown',(event) => {
      if (event.key === 'Enter' && !event.isComposing) results.querySelector<HTMLElement>('.work-library-entry')?.click()
    })
    render()
    return body
  })
  const close = () => dialog.close()
  signal.addEventListener('abort',close,{ once:true })
  dialog.addEventListener('close',() => signal.removeEventListener('abort',close),{ once:true })
}

function documentTree(roots: Folder[], current: FolderContents, doc: CloudDocument | undefined, recent: Recent, loadFolder: LoadFolder, signal: AbortSignal) {
  const nav = el('nav','work-doc-nav')
  nav.setAttribute('aria-label','知识库目录')
  const search = button('搜索知识库',() => searchLibrary(roots,recent,loadFolder,signal),'work-button work-library-find')
  search.prepend(icon('search'))
  search.append(el('kbd','',navigator.platform.includes('Mac') ? '⌘ K' : 'Ctrl K'))
  nav.append(search)
  document.addEventListener('keydown',(event) => {
    if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey) &&
      !(event.target as Element).closest('input,textarea,[contenteditable=true],dialog') && !document.querySelector('dialog[open]')) {
      event.preventDefault()
      search.click()
    }
  },{ signal })

  function docLink(item: Recent[number]) {
    const row = entryControl(link(item.title,docHref(item.id)),'document')
    if (item.id === doc?.id) row.setAttribute('aria-current','page')
    return row
  }

  function branch(item: Folder) {
    const section = el('div','work-library-branch')
    const row = el('div','work-library-row')
    const title = folderName(item)
    const target = entryControl(link(title,folderHref(item.id)),item.parentId || item.ownerUid ? 'folder' : 'team')
    if (!doc && item.id === current.folder.id) target.setAttribute('aria-current','page')
    const children = el('div','work-library-children')
    children.hidden = true
    const toggle = button('',() => void expand(children.hidden),'work-row-action work-library-toggle')
    toggle.append(icon('chevron'))
    toggle.setAttribute('aria-label',title + '的子目录')
    toggle.setAttribute('aria-expanded','false')
    row.append(toggle,target)
    section.append(row,children)
    async function expand(open: boolean) {
      toggle.setAttribute('aria-expanded',String(open))
      children.hidden = !open
      if (!open || children.childElementCount || children.hasAttribute('aria-busy')) return
      children.setAttribute('aria-busy','true')
      try {
        const items = await loadFolder(item.id)
        if (signal.aborted) return
        children.replaceChildren(...items.folders.map(branch),...items.documents.map(docLink))
        if (!children.childElementCount) children.append(el('span','work-library-note',items.attachments.length ? '仅含附件' : '空文件夹'))
      } catch (error) {
        if (!signal.aborted) children.textContent = problem(error)
      } finally {
        children.removeAttribute('aria-busy')
      }
    }
    if (current.path.some((part) => part.id === item.id)) void expand(true)
    return section
  }

  nav.append(el('strong','work-library-note','文档空间'), ...roots.map(branch))
  const last = recent.filter((item) => item.id !== doc?.id)
  if (last.length) nav.append(el('strong','work-library-note','最近访问'),...last.map(docLink))
  return nav
}

function breadcrumb(current: FolderContents, document?: CloudDocument) {
  const nav = el('nav','work-breadcrumb')
  nav.setAttribute('aria-label','文件路径')
  nav.append(link('知识库',pageHref('knowledge')))
  current.path.forEach((item,index) => {
    const title = !index && current.folder.ownerUid ? '个人云文档' : item.name
    const crumb = !document && item.id === current.folder.id ? el('span','',title) : link(title,folderHref(item.id))
    nav.append(icon('chevron'),crumb)
  })
  if (document) nav.append(icon('chevron'),el('span','',document.title))
  nav.lastElementChild!.setAttribute('aria-current','page')
  return nav
}

function askName(title: string, name: string, apply: (name: string) => Promise<void>, max = 120) {
  modal(title,(dialog) => workForm([field({ name:'name',label:'名称',value:name,max })], name ? '保存' : '创建',async (data) => {
    await apply(value(data,'name'))
    dialog.close()
  }))
}

function controlRow(...controls: Node[]) {
  const row = el('div','work-actions')
  row.append(...controls)
  return row
}

function folderTools(id: string, ctx: WorkbenchContext) {
  const collection = `library/folders/${id}`
  const create = button('新建文档',() => askName('新建文档','',async (title) => {
    const created = await api<{ id:string }>(`${collection}/documents`,{method:'POST',data:{title}})
    ctx.go(pageHref('knowledge',{ document:created.id,edit:'1' }))
  }),'work-button work-primary')
  create.prepend(icon('plus'))
  const newFolder = button('新建文件夹',() => askName('新建文件夹','',async (name) => {
    await api(`${collection}/folders`,{method:'POST',data:{name}})
    ctx.go(currentHref(),true)
  }))
  newFolder.prepend(icon('folder'))
  const upload = button('上传附件',() => modal('上传附件',(dialog) => workForm([
    field({name:'file',label:'文件',type:'file',accept:'.doc,.docx,.xlsx,.pdf,.png,.jpg,.jpeg'}),
  ],'上传',async (data) => {
    await api(`${collection}/attachments`,{method:'POST',data})
    dialog.close()
    ctx.go(currentHref(),true)
  })))
  upload.prepend(icon('upload'))
  return controlRow(create,newFolder,upload)
}

function showFolder(article: HTMLElement, current: FolderContents, ctx: WorkbenchContext, recent: Recent) {
  const { folder, folders, documents, attachments } = current
  article.classList.add('work-library-contents')
  const header = el('header','work-split')
  header.append(el('h1','',folderName(folder)))
  if (folder.canEdit) header.append(folderTools(folder.id,ctx))
  else header.append(el('span','work-tag','只读'))
  const notice = flash()
  const reload = () => ctx.go(currentHref(),true)

  function operations(type: 'folders'|'documents'|'attachments', id: string, name: string) {
    if (!folder.canEdit) return ''
    const path = `library/${type}/${id}`
    return operationButton(name,(dialog,next) => {
      const actions = controlRow()
      if (type !== 'documents') {
        actions.append(button('重命名',() => next(() => askName('重命名',name,async (value) => {
          await api(path,{method:'PATCH', data:{ name:value }})
          reload()
        },type === 'attachments' ? 180 : 120)),'work-row-action'))
      } else {
        const edit = link('编辑文档',pageHref('knowledge',{ document:id,edit:'1' }),'work-text-link')
        edit.addEventListener('click',() => dialog.close())
        actions.append(edit)
      }
      actions.append(button('删除',() => next(() => confirmAction(`删除「${name}」`,'确认删除',async () => {
        await api(path,{method:'DELETE'})
        const index = recent.findIndex((item) => item.id === id)
        if (index !== -1) recent.splice(index,1)
        reload()
      })),'work-row-action work-destructive'))
      return actions
    })
  }
  const folderRows = folders.map((item) => [entryControl(link(item.name,folderHref(item.id)),'folder'),'文件夹','—',operations('folders',item.id,item.name)])
  const docRows = documents.slice().sort((a,b) => b.updatedAt.localeCompare(a.updatedAt)).map((item) => [
    entryControl(link(item.title,docHref(item.id)),'document'),'云文档',displayDate(item.updatedAt),operations('documents',item.id,item.title),
  ])
  const fileRows = attachments.map((item) => {
    const size = item.bytes >= 1024 * 1024 ? `${(item.bytes/1024/1024).toFixed(1)} MB` : `${Math.max(1,Math.ceil(item.bytes/1024))} KB`
    return [downloadControl(item,ctx.signal,notice),'附件',size,operations('attachments',item.id,item.name)]
  })
  const columns = ['名称','类型','更新或大小']
  const rows = [...folderRows,...docRows,...fileRows]
  const table = folder.canEdit
    ? operationTable(columns,rows,'这个文件夹暂时为空')
    : rowsTable(columns,rows.map((row) => row.slice(0,3)),'这个文件夹暂时为空',folderName(folder))
  article.append(header)
  if (rows.length) {
    const filters = el('nav','work-tabs')
    filters.setAttribute('aria-label','文件类型')
    const list = table.querySelectorAll('tbody tr')
    for (const label of ['全部','云文档','文件夹','附件']) {
      const count = label === '全部' ? rows.length : rows.filter((row) => row[1] === label).length
      if (!count) continue
      const filter = button(label,() => {
        for (const item of filters.children) item.setAttribute('aria-pressed',String(item === filter))
        list.forEach((row,index) => { (row as HTMLTableRowElement).hidden = label !== '全部' && rows[index][1] !== label })
      },'')
      filter.setAttribute('aria-pressed',String(label === '全部'))
      filter.append(el('span','',String(count)))
      filters.append(filter)
    }
    article.append(filters)
  }
  article.append(table,notice)
}

export async function library(ctx: WorkbenchContext, params: URLSearchParams) {
  const { signal } = ctx
  const id = params.get('document')
  const [roots,doc,editor] = await Promise.all([
    api<Folder[]>('library',{signal}),
    id ? api<CloudDocument>(`library/documents/${encodeURIComponent(id)}`,{signal}) : null,
    id ? import('./library-editor') : null,
  ])
  const selected = roots.find((item) => params.get('view') === 'mine' ? item.ownerUid === ctx.account!.uid : !item.ownerUid)
  const folderId = doc?.folderId ?? (params.get('folder') || selected?.id || roots[0]?.id)
  if (!folderId) return page('知识库','暂无知识库目录')
  const cache = new Map<string,Promise<FolderContents>>()
  function loadFolder(id: string) {
    let pending = cache.get(id)
    if (!pending) {
      pending = api<FolderContents>(`library/folders/${encodeURIComponent(id)}`,{signal})
      cache.set(id,pending)
      pending.catch(() => cache.delete(id))
    }
    return pending
  }
  const current = await loadFolder(folderId)
  const session = sessions.get(ctx.account!) ?? { recent:[] as Recent,sidebarOpen:true }
  sessions.set(ctx.account!,session)
  const { recent } = session
  if (doc && !signal.aborted) {
    const previous = recent.findIndex((item) => item.id === doc.id)
    if (previous !== -1) recent.splice(previous,1)
    recent.unshift({id:doc.id,title:doc.title})
    recent.length = Math.min(5,recent.length)
  }
  const frame = el('div','workbench work-cloud work-library')
  const article = el('article')
  const nav = documentTree(roots,current,doc ?? undefined,recent,loadFolder,signal)
  const refresh = renderDocument(frame,{ article,navigation:nav,sectionHref:(section) => doc ? pageHref('knowledge',{ document:doc.id,section }) : '' })
  const sidebar = frame.querySelector<HTMLDetailsElement>('.document-library')!
  const compact = matchMedia('(max-width: 960px)')
  const syncSidebar = () => { sidebar.open = !compact.matches && session.sidebarOpen }
  syncSidebar()
  compact.addEventListener('change',syncSidebar,{ signal })
  sidebar.addEventListener('toggle',() => { if (!compact.matches) session.sidebarOpen = sidebar.open },{ signal })
  const summary = sidebar.querySelector('summary')!
  summary.replaceChildren(icon('chevron'),el('span','','知识库目录'))
  summary.setAttribute('aria-label','知识库目录')
  article.append(breadcrumb(current,doc ?? undefined))
  if (doc && editor) {
    editor.showDocument(frame,article,doc,params,ctx,refresh,(title) => {
      article.querySelector('.work-breadcrumb [aria-current]')!.textContent = title
      const sidebarLink = nav.querySelector('[aria-current] span')
      if (sidebarLink) sidebarLink.textContent = title
      const ref = recent.find((item) => item.id === doc.id)
      if (ref) ref.title = title
      const item = current.documents.find((item) => item.id === doc.id)
      if (item) item.title = title
    })
  } else showFolder(article,current,ctx,recent)
  return frame
}
