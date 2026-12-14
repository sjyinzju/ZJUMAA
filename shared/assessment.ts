import type { halls } from './schedule.ts'

export const criteria = [
  {
    title:'发音吐字清晰',
    bands:['吐字不清晰，难以辨别所讲内容','吐字较为清晰，个别语句含混不清','吐字十分清晰，每句话都能被听众准确听清'],
  },
  {
    title:'表述逻辑明朗',
    bands:['表述前后逻辑不通顺，上下不能很好衔接，使人难以理解','大致逻辑通顺，前后衔接得当，使人能够理解','逻辑流畅通顺，能够使人清晰地明白讲解内容'],
  },
  {
    title:'仪容干净整洁',
    bands:['仪容十分不整洁，着装十分不合适，如拖鞋、背心等','仪容比较整洁，着装比较合适，干净卫生，精神面貌良好','仪容十分整洁，着装十分合适，干净卫生'],
    note:'无需着正装，但不过于休闲随意。',
  },
  {
    title:'肢体手势得当',
    bands:['肢体语言和手势过多，且不恰当','肢体语言和手势较多，无不恰当手势','肢体语言及手势使用到位，无多余'],
  },
  {
    title:'讲解内容准确',
    bands:['有明显的对作品的误读或不准确信息','对作品有一定了解，能够大概将内容讲解到位','对作品讲解准确到位，并且生动有趣'],
  },
]

export const outcomes = {
  failed:'未通过', expand:'通过（需扩充）', practice:'通过（需熟练）', passed:'通过',
}
export type Outcome = keyof typeof outcomes
export type Hall = typeof halls[number]

export function average(scores: number[]) {
  return scores.reduce((sum,score)=>sum+score,0) / criteria.length
}

export function availableOutcomes(scores: number[]): Outcome[] {
  const score = average(scores)
  if (score < 6) return ['failed']
  if (score < 7) return ['expand','practice']
  return ['passed']
}

export interface Assessment {
  id: string
  assessedAt: string
  hall: Hall
  uid: string
  name: string
  examinerUid: string
  examiner: string
  scores: number[]
  outcome: Outcome
  note: string
}

export interface Candidate {
  assessmentGroup: string
  examiner: boolean
  uid: string
  name: string
  department: string
  cohort: string
  halls: Hall[]
}

export interface AssessmentBook {
  records: Assessment[]
  members: Candidate[]
}
