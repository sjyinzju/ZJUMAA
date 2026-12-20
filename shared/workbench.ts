export const roles = ['visitor', 'volunteer', 'admin'] as const
export type Role = typeof roles[number]
export const roleName = { visitor: '游客', volunteer: '志愿者', admin: '管理员' } satisfies Record<Role, string>

export const normalizeVolunteerCode = (code: string) => code.trim().replaceAll('-','').toUpperCase()
export const formatVolunteerCode = (code: string) => code.replace(/(.{4})(?=.)/g,'$1-')
export const volunteerCodeSummaryHeader = 'X-Volunteer-Code-Summary'
export interface VolunteerCodeSummary {
  generated: number
  registered: number
  existing: number
}

export const registrationChoiceFields = [
  { name: 'department', label: '所属部门' },
  { name: 'cohort', label: '入队批次' },
] as const
export type RegistrationChoiceField = typeof registrationChoiceFields[number]['name']
export type RegistrationOptions = Record<RegistrationChoiceField, string[]>

export const activityTypes = ['guide', 'duty'] as const
export type ActivityType = typeof activityTypes[number]
export const activityNames = { assessment: '考核', guide: '导览岗', duty: '坐班' }
export const memberStatuses = ['formal', 'intern'] as const
export type MemberStatus = typeof memberStatuses[number]
export const registrationStatuses = ['registered', 'cancelled'] as const
export const attendances = ['pending', 'attended', 'absent'] as const

export const assessmentGroups = ['', '周五上午','周五下午','周六上午','周六下午','周日上午','周日下午'] as const

export function roleLabel(role: Role, member?: Pick<Member,'examiner'|'assessmentGroup'> | null) {
  return member?.examiner ? `${roleName[role]} · 考核者（${member.assessmentGroup}）` : roleName[role]
}

export interface Member {
  assessmentGroup?: string
  examiner?: boolean
  uid: string
  name: string
  department: string
  cohort: string
  status: MemberStatus
  role: 'volunteer' | 'admin'
  enabled: boolean
  bound?: boolean
}

export const memberActions = ['formalize', 'promote', 'remove'] as const
export type MemberAction = typeof memberActions[number]

export function canApplyMemberAction(member: Pick<Member, 'status' | 'role' | 'enabled'>, action: MemberAction) {
  switch (action) {
    case 'formalize': return member.status === 'intern'
    case 'promote': return member.role === 'volunteer' && member.enabled
    case 'remove': return member.role === 'volunteer'
  }
}

export interface Account {
  uid: string
  name: string
  role: Role
  member: Member | null
}

export interface ServiceHistory {
  history: Activity[]
  imported: Record<ActivityType,number> | null
}

export interface Activity {
  id: string
  type: keyof typeof activityNames
  title: string
  startsAt: string
  registration: typeof registrationStatuses[number] | null
  attendance: typeof attendances[number] | null
  result: string | null
}

export interface Registration extends Pick<Member,'uid' | 'name' | 'department' | 'cohort' | 'enabled'> {
  status: Activity['registration']
  attendance: Activity['attendance']
  result: Activity['result']
}

export interface DocumentContent {
  ops: { insert: string; attributes?: Record<string, true | number | string> }[]
}

export interface Folder {
  id: string
  name: string
  canEdit: boolean
  ownerUid: string | null
  parentId: string | null
}

export interface DocumentEntry {
  id: string
  title: string
  updatedAt: string
}

export interface CloudDocument extends DocumentEntry {
  folderId: string
  body: DocumentContent
  revision: number
  canEdit: boolean
}

export interface FolderContents {
  path: Pick<Folder, 'id' | 'name'>[]
  folder: Folder
  folders: Folder[]
  documents: DocumentEntry[]
  attachments: { id: string; name: string; bytes: number }[]
}

export interface RegistrationApplication {
  id: string
  name: string
  department: string
  cohort: string
  role: 'volunteer' | 'admin'
  state: 'pending' | 'rejected'
  createdAt: string
}

export interface RosterIssue {
  fingerprint: string
  reason: string
  source: { sheet: string; row: number; values: Record<string, string> }
}

export interface ImportSummary {
  sheets: string[]
  rows: number
  added: number
  existing: number
  issues: number
  formal: number
  intern: number
  admins: number
}
