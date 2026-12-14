import './assessments.css'
import { availableOutcomes, average, criteria, outcomes, type Assessment, type AssessmentBook,
  type Candidate, type Hall, type Outcome } from '../../shared/assessment'
import { hallLabel, halls, shanghaiTime } from '../../shared/schedule'
import { api, apiResponse, type WorkbenchContext } from './api'
import { icon } from './icons'
import { button, displayDate, downloadFile, el, field, flash, message, modal, problem, rowsTable, value, workForm } from './ui'

const bandLabels = ['1–3 分','4–6 分','7–10 分']
const bandOf = (score: number) => score <= 3 ? 0 : score <= 6 ? 1 : 2

function slider(index: number, scores: number[], changed: () => void) {
  const item = criteria[index]
  const line = el('div','score-line')
  const heading = el('div','work-split')
  const points = el('strong','score-points')
  const range = el('input','score-range')
  range.type = 'range'
  range.min = '1'
  range.max = '10'
  // Let the thumb follow the pointer between ticks, then settle on an integer.
  range.step = '0.01'
  range.value = String(scores[index])
  range.id = `score-${index}`
  const label = el('label','',item.title)
  label.htmlFor = range.id
  heading.append(label,points)
  const guide = el('details','score-guide')
  const current = el('summary')
  guide.append(current)
  const descriptions = item.bands.map((text,i) => {
    const row = el('p','',`${bandLabels[i]}　${text}`)
    guide.append(row)
    return row
  })
  if (item.note) guide.append(el('p','',item.note))
  current.id = `score-help-${index}`
  range.setAttribute('aria-describedby',current.id)

  function paint() {
    const score = Math.round(range.valueAsNumber)
    range.style.setProperty('--position',String((range.valueAsNumber-1)/9))
    if (scores[index] === score && points.textContent) return
    scores[index] = score
    const band = bandOf(score)
    points.textContent = `${score} 分`
    range.setAttribute('aria-valuetext',points.textContent)
    current.textContent = descriptions[band].textContent
    descriptions.forEach((row,i)=>{ row.hidden = i === band })
    changed()
  }

  range.addEventListener('input',paint)
  range.addEventListener('change',()=>{ range.value = String(Math.round(range.valueAsNumber)); paint() })
  range.addEventListener('keydown',event=>{
    const step = {ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1}[event.key]
    if (!step) return
    event.preventDefault()
    range.value = String(scores[index]+step)
    paint()
  })
  line.append(heading,range,guide)
  paint()
  return line
}

function scoring(ctx: WorkbenchContext, candidates: Candidate[], saved: () => Promise<void>,
  {record,member,hall}: {record?:Assessment; member?:Candidate; hall?:Hall} = {}) {
  const examiner = ctx.account!
  const dialog = modal(record ? '修改考核' : '录入考核',dialog=>{
    dialog.classList.add('score-dialog')
    const people = candidates.filter(m=>m.uid !== examiner.uid)
    const candidate = field({ name:'candidate', label:'被考核者', autocomplete:'off' })
    const search = candidate.querySelector('input')!
    const format = (m: Pick<Candidate,'name'|'uid'>) => `${m.name} · ${m.uid}`
    search.placeholder = '姓名或 UID'
    const suggestions = el('datalist')
    suggestions.id = 'score-candidates'
    for (const m of people) suggestions.append(new Option(`${m.department} · ${m.cohort}`,format(m)))
    search.setAttribute('list',suggestions.id)
    candidate.append(suggestions)
    if (member) search.value = format(member)
    if (record) search.value = format(record)

    const location = el('label','work-field')
    const select = el('select')
    select.name = 'hall'
    for (const name of halls) select.add(new Option(hallLabel(name),name))
    select.value = record?.hall ?? hall ?? halls[0]
    location.append(el('span','','考核展厅'),select)
    const now = shanghaiTime(new Date().toISOString())
    const assessedAt = field({ name:'assessedAt',type:'datetime-local',label:'考核时间',value:record ? shanghaiTime(record.assessedAt) : now })
    const meta = el('div','score-meta')
    meta.append(candidate,location,assessedAt)

    const scores = record ? [...record.scores] : criteria.map(()=>5)
    const mean = el('strong','score-mean')
    const outcome = el('select','work-button')
    outcome.name = 'outcome'
    outcome.required = true
    outcome.setAttribute('aria-label','考核结论')
    const summary = el('div','work-actions score-summary')
    const result = el('span')
    summary.append(el('span','','综合分'),mean,outcome,result)
    function total() {
      mean.textContent = average(scores).toFixed(1)
      const choices = availableOutcomes(scores)
      if (outcome.options[0]?.value === (choices.length === 1 ? choices[0] : '')) return
      outcome.replaceChildren()
      outcome.hidden = choices.length === 1
      result.replaceChildren(...(outcome.hidden ? [verdict(choices[0])] : []))
      if (choices.length > 1) outcome.add(new Option('通过 · 选择改进项',''))
      for (const option of choices) outcome.add(new Option(outcomes[option],option))
    }
    const lines = el('div','score-lines')
    criteria.forEach((_,i)=>lines.append(slider(i,scores,total)))
    if (record) outcome.value = record.outcome
    const note = field({ name:'note',label:'考核备注（选填，考核者本人和管理员可见）',type:'textarea',required:false,max:1000,value:record?.note })
    return workForm([meta,lines,note],'确认记录',async (data,notice)=>{
      const input = value(data,'candidate').trim()
      const selected = people.filter(m=>input === format(m) || input === m.uid || input === m.name)
      if (examiner.role === 'admin' && selected.length !== 1) {
        message(notice,selected.length ? '有同名成员，请用 UID 选择' : '请从名单选择另一位在队成员',true)
        search.focus()
        return
      }
      await api(record ? `team/assessments/${record.id}` : 'team/assessments',{
        method:record ? 'PUT' : 'POST',data:{ uid:selected[0]?.uid ?? (record && input===format(record) ? record.uid : input),hall:value(data,'hall'),scores,
          assessedAt:value(data,'assessedAt') + ':00+08:00',outcome:value(data,'outcome'),note:value(data,'note') },
      })
      dialog.close()
      await saved()
    },[summary])
  })
  dialog.querySelector('h2')!.append(el('span','score-examiner',`考核者　${examiner.name} · ${examiner.member?.assessmentGroup}`))
}

function verdict(outcome: Outcome) {
  const tag = el('span','work-tag',outcomes[outcome])
  if (outcome === 'failed') tag.dataset.tone = 'warning'
  return tag
}

function details(row: Assessment) {
  modal(`${row.name} · ${hallLabel(row.hall)}`,()=>{
    const list = el('div','score-details')
    list.append(el('p','work-meta',`${displayDate(row.assessedAt)}　考核者 ${row.examiner}`))
    criteria.forEach((item,i)=>{
      const score = row.scores[i]
      const head = el('div','work-split')
      head.append(el('strong','',item.title),el('strong','score-points',`${score} 分`))
      list.append(head,el('p','work-meta',item.bands[bandOf(score)]))
    })
    const result = el('div','work-split')
    result.append(el('strong','',`综合分　${average(row.scores).toFixed(1)}`),verdict(row.outcome))
    list.append(result)
    if (row.note) list.append(el('strong','','考核备注'),el('p','score-note',row.note))
    return list
  })
}

function history(records: Assessment[], admin?: { uid:string; edit:(item:Assessment)=>void }) {
  const headers = [...(admin ? ['被考核者','UID'] : []),'考核展厅','综合分','考核结论','考核时间','考核者','操作']
  return rowsTable(headers,records.map(row=>{
    const actions = el('div','work-actions')
    actions.append(button('评分明细',()=>details(row),'work-row-action'))
    if (admin && row.examinerUid === admin.uid) actions.append(button('修改',()=>admin.edit(row),'work-row-action'))
    return [...(admin ? [row.name,row.uid] : []),hallLabel(row.hall),average(row.scores).toFixed(1),verdict(row.outcome),
      displayDate(row.assessedAt),row.examiner,actions]
  }),'暂无考核记录','考核记录')
}

export async function myAssessments(ctx: WorkbenchContext, frame: HTMLElement) {
  const {records,halls:qualified} = await api<{records:Assessment[];halls:Hall[]}>('assessments',{signal:ctx.signal})
  const passed = new Set(qualified)
  const section = el('section','work-section')
  const badges = el('div','work-actions')
  for (const hall of halls) {
    const tag = el('span','work-tag',`${hallLabel(hall)} · ${passed.has(hall) ? '已通过' : '未取得资格'}`)
    if (!passed.has(hall)) tag.dataset.tone = 'muted'
    badges.append(tag)
  }
  section.append(badges,history(records))
  frame.append(section)
  return frame
}

export async function assessmentBook(ctx: WorkbenchContext, frame: HTMLElement) {
  const read = () => api<AssessmentBook>('team/assessments',{signal:ctx.signal})
  let book = await read()
  const admin = ctx.account!.role === 'admin'
  const uid = ctx.account!.member?.examiner ? ctx.account!.uid : ''
  const feedback = flash()
  const main = el('section','work-section score-book')
  const top = el('div','work-split')
  const views = el('div','work-actions work-switch')
  const actions = el('div','work-actions')
  const filters = el('div','work-toolbar')
  const search = el('input')
  search.type = 'search'
  const hall = el('select')
  hall.setAttribute('aria-label','筛选展厅')
  hall.add(new Option('全部展厅',''))
  for (const location of halls) hall.add(new Option(hallLabel(location),location))
  const outcome = el('select')
  outcome.setAttribute('aria-label','筛选考核结论')
  outcome.add(new Option('全部结论',''))
  for (const [key,name] of Object.entries(outcomes)) outcome.add(new Option(name,key))
  const table = el('div')

  async function saved() {
    try {
      book = await read()
      message(feedback,'')
      render()
    } catch (error) { message(feedback,problem(error),true) }
  }
  let matrix = false
  const historyTab = button('考核记录',()=>{ matrix=false; render() },'work-button work-small')
  const matrixTab = button('展厅资格',()=>{ matrix=true; render() },'work-button work-small')
  views.append(historyTab)
  if (admin) views.append(matrixTab)
  const create = button('录入考核',()=>scoring(ctx,book.members,saved,{hall:halls.find(item=>item===hall.value)}),'work-button work-primary')
  create.prepend(icon('plus'))
  const download = button('导出 Excel',async ()=>{
    download.disabled = true
    try {
      const file = await apiResponse('team/assessments/export',{signal:ctx.signal})
      await downloadFile(file,'导览考核与展厅资格.xlsx')
    } catch (error) { message(feedback,problem(error),true) }
    finally { download.disabled = false }
  })
  download.prepend(icon('download'))
  if (admin) actions.append(download)
  if (uid) actions.append(create)
  top.append(views,actions)
  filters.append(search,hall,outcome)
  main.append(top,filters,feedback,table)
  frame.append(main)

  function render() {
    historyTab.setAttribute('aria-pressed',String(!matrix))
    matrixTab.setAttribute('aria-pressed',String(matrix))
    hall.hidden = outcome.hidden = matrix
    search.placeholder = matrix ? '搜索姓名、UID、分组或考核者' : '姓名、UID 或考核者'
    search.setAttribute('aria-label',search.placeholder)
    const query = search.value.trim().toLowerCase()
    const matches = (text: string) => text.toLowerCase().includes(query)
    if (matrix) {
      const members = book.members.filter(m=>matches(`${m.name} ${m.uid} ${m.assessmentGroup} ${m.examiner?"考核者":""}`))
      table.replaceChildren(rowsTable(['姓名','UID','部门','考核分组','考核者',...halls.map(hallLabel)],members.map(m=>[
        m.name,m.uid,m.department,m.assessmentGroup || '—',m.examiner ? '是' : '—',...halls.map(location=>{
          if (m.halls.includes(location)) {
            if (!book.records.some(r=>r.uid===m.uid && r.hall===location && r.outcome!=='failed')) return '已通过（导入）'
            const passed = button('已通过',()=>{
              matrix = false
              search.value = m.uid
              hall.value = location
              outcome.value = ''
              render()
            },'work-tag')
            passed.setAttribute('aria-label',`查看${m.name}的${hallLabel(location)}考核记录`)
            return passed
          }
          if (!uid || m.uid === uid) return '—'
          const add = button('＋ 评分',()=>scoring(ctx,book.members,saved,{member:m,hall:location}),'work-row-action')
          add.setAttribute('aria-label',`为${m.name}录入${hallLabel(location)}考核`)
          return add
        }),
      ]),'暂无匹配成员','展厅资格'))
    } else {
      const entries = book.records.filter(row=>(!hall.value || hall.value === row.hall) &&
        (!outcome.value || outcome.value === row.outcome) && matches(`${row.name} ${row.uid} ${row.examiner}`))
      table.replaceChildren(history(entries,{uid,edit:record=>scoring(ctx,book.members,saved,{record})}))
    }
  }
  filters.addEventListener('input',render)
  render()
  return frame
}
