import './document.css'

interface MuseumDocument {
  article: HTMLElement
  cover?: HTMLElement
  navigation?: HTMLElement
  sectionHref: (id: string) => string
}

export function renderDocument(container: HTMLElement, options: MuseumDocument) {
  const frame = document.createElement('div')
  frame.className = 'museum-document'

  if (options.navigation) {
    const library = document.createElement('details')
    library.className = 'document-library'
    library.open = true
    const summary = document.createElement('summary')
    summary.textContent = '文档导航'
    library.append(summary, options.navigation)
    frame.append(library)
  }

  const page = document.createElement('div')
  page.className = 'document-page'
  if (options.cover) {
    options.cover.classList.add('document-cover')
    page.append(options.cover)
  }

  const layout = document.createElement('div')
  layout.className = 'document-layout'
  const outline = document.createElement('nav')
  outline.className = 'document-outline'
  outline.setAttribute('aria-label', '文档目录')
  const label = document.createElement('p')
  label.textContent = '目录'
  const outlineList = document.createElement('ul')

  outline.append(label, outlineList)
  options.article.classList.add('document-article')
  layout.append(options.article)
  page.append(layout)
  frame.append(page)
  container.replaceChildren(frame)

  function refreshOutline() {
    outlineList.replaceChildren()
    for (const heading of options.article.querySelectorAll<HTMLHeadingElement>('h2[id]')) {
      heading.tabIndex = -1
      const item = document.createElement('li')
      const link = document.createElement('a')
      link.href = options.sectionHref(heading.id)
      link.dataset.section = heading.id
      link.textContent = heading.textContent
      item.append(link)
      outlineList.append(item)
    }
    if (outlineList.childElementCount) layout.prepend(outline)
    else outline.remove()
  }
  refreshOutline()
  return refreshOutline
}

export function showDocumentSection(container: HTMLElement, section: string) {
  for (const link of container.querySelectorAll<HTMLAnchorElement>('.document-outline a')) {
    if (link.dataset.section === section) {
      link.setAttribute('aria-current', 'location')
    } else {
      link.removeAttribute('aria-current')
    }
  }
  return Array.from(container.querySelectorAll<HTMLHeadingElement>('.document-article h2[id]'))
    .find(heading => heading.id === section) ?? null
}
