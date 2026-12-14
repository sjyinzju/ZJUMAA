import type { FastifyInstance } from 'fastify'
import writeXlsxFile, { type SheetData } from 'write-excel-file/node'
import { z } from 'zod'
import { availableOutcomes, average, criteria, outcomes, type Assessment, type AssessmentBook,
  type Candidate, type Outcome } from '../shared/assessment.ts'
import { halls, shanghaiTime } from '../shared/schedule.ts'
import { requireAdmin, requireStaff } from './auth.ts'
import { pool, transaction } from './db.ts'
import { HttpError, id, memberUid } from './http.ts'

const assessmentInput = z.object({
  note:z.string().trim().max(1000).optional(),
  uid:memberUid, hall:z.enum(halls),
  assessedAt:z.iso.datetime({ offset:true }).refine(date => Date.parse(date) <= Date.now(),'请选择已完成的考核时间'),
  scores:z.array(z.int().min(1).max(10)).length(criteria.length),
  outcome:z.enum(Object.keys(outcomes) as Outcome[]),
}).refine(({ scores, outcome }) => availableOutcomes(scores).includes(outcome),'考核结论与综合分不符')

async function records(memberId?: string) {
  return (await pool.query<Assessment>(`SELECT a.id,a.hall,a.assessed_at AS "assessedAt",a.scores,a.outcome,
    CASE WHEN $1::bigint IS NULL THEN a.note ELSE '' END AS note,
    m.uid,m.name,e.uid AS "examinerUid",e.name AS examiner
    FROM guide_assessments a JOIN members m ON m.id=a.member_id JOIN members e ON e.id=a.examiner_id
    WHERE ($1::bigint IS NULL OR a.member_id=$1) ORDER BY a.assessed_at DESC,a.id DESC`,[memberId])).rows
}

async function scoreBook(): Promise<AssessmentBook> {
  const [history,members] = await Promise.all([
    records(),
    pool.query<Candidate>(`SELECT m.uid,m.name,m.department,m.cohort,
      coalesce(array_agg(q.hall) FILTER (WHERE q.hall IS NOT NULL),'{}') AS halls
      FROM members m LEFT JOIN guide_qualifications q ON q.member_id=m.id
      WHERE m.enabled GROUP BY m.id ORDER BY m.uid`),
  ])
  return { records:history, members:members.rows }
}

async function saveAssessment(examiner: string, body: unknown, assessmentId?: string) {
  const input = assessmentInput.parse(body)
  return transaction(async db => {
    const { rows:[candidate] } = await db.query('SELECT id FROM members WHERE uid=$1 AND enabled FOR UPDATE',[input.uid])
    if (!candidate) throw new HttpError(404,'请选择在队成员')
    if (candidate.id === examiner) throw new HttpError(403,'请由另一位管理员为你考核')
    const data = [candidate.id,examiner,input.assessedAt,input.hall,input.scores,input.outcome,input.note]
    const result = assessmentId
      ? await db.query(`UPDATE guide_assessments SET member_id=$1,assessed_at=$3,hall=$4,scores=$5,outcome=$6,note=coalesce($7,note)
          WHERE id=$8 AND examiner_id=$2 RETURNING id`,[...data,assessmentId])
      : await db.query(`INSERT INTO guide_assessments (member_id,examiner_id,assessed_at,hall,scores,outcome,note)
          VALUES ($1,$2,$3,$4,$5,$6,coalesce($7,'')) RETURNING id`,data)
    if (!result.rowCount) throw new HttpError(403,'只能修改本人评定的考核')
    return result.rows[0]
  })
}

function worksheet(sheet: string, titles: string[], widths: number[], rows: (string|number)[][]) {
  const data: SheetData = [titles.map(value => ({
    type:String, value, fontWeight:'bold', backgroundColor:'#214C41', textColor:'#FFFFFF', height:26,
  })),...rows]
  return { sheet, data, columns:widths.map(width=>({width})), stickyRowsCount:1, stickyColumnsCount:2 }
}

async function exportAssessments() {
  const { records, members } = await scoreBook()
  const detail = worksheet('考核记录',
    ['被考核者','UID','考核时间','考核展厅','考核者','考核者 UID',...criteria.map(item=>item.title),'综合分','是否通过','考核备注'],
    [16,12,22,13,16,14,...criteria.map(()=>17),10,22,45],
    records.map(row=>[row.name,row.uid,shanghaiTime(row.assessedAt).replace('T',' '),row.hall,row.examiner,row.examinerUid,
      ...row.scores,average(row.scores),outcomes[row.outcome],row.note]))
  const matrix = worksheet('展厅资格',['姓名','UID','部门','入队批次',...halls],[16,12,18,20,...halls.map(()=>14)],
    members.map(m=>[m.name,m.uid,m.department,m.cohort,...halls.map(hall=>m.halls.includes(hall) ? '已通过' : '未取得')]))
  return writeXlsxFile([detail,matrix]).toBuffer()
}

export function assessmentRoutes(app: FastifyInstance) {
  const admin = { preHandler:requireAdmin }
  app.get('/assessments',{ preHandler:requireStaff },request=>records(request.account!.memberId!))
  app.get('/team/assessments',admin,scoreBook)
  app.post('/team/assessments',admin,request=>saveAssessment(request.account!.memberId!,request.body))
  app.put<{ Params:{ id:string } }>('/team/assessments/:id',admin,request=>
    saveAssessment(request.account!.memberId!,request.body,id.parse(request.params.id)))
  app.get('/team/assessments/export',admin,async (_request,reply) =>
    reply.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition','attachment; filename="guide-assessments.xlsx"').send(await exportAssessments()))
}
