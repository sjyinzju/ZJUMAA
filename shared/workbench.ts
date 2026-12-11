export const roles = ['visitor', 'volunteer', 'admin'] as const
export type Role = typeof roles[number]

export const registrationChoiceFields = [
  { name: 'department', label: '所属部门' },
  { name: 'cohort', label: '入队批次' },
] as const
export type RegistrationChoiceField = typeof registrationChoiceFields[number]['name']
export type RegistrationOptions = Record<RegistrationChoiceField, string[]>

export const activityTypes = ['assessment', 'guide', 'duty'] as const
export type ActivityType = typeof activityTypes[number]
export const activityNames = { assessment: '考核', guide: '导览', duty: '坐班' }
export const memberStatuses = ['formal', 'intern'] as const
export type MemberStatus = typeof memberStatuses[number]
export const registrationStatuses = ['registered', 'cancelled'] as const
export const attendances = ['pending', 'attended', 'absent'] as const

export interface Member {
  uid: string
  name: string
  department: string
  cohort: string
  status: MemberStatus
  role: 'volunteer' | 'admin'
  enabled: boolean
  bound?: boolean
}

export interface Account {
  uid: string
  name: string
  role: Role
  member: Member | null
}

export interface Activity {
  id: string
  type: ActivityType
  title: string
  description: string
  location: string
  startsAt: string
  endsAt: string | null
  signupUntil: string | null
  published: boolean
  registration: typeof registrationStatuses[number] | null
  attendance: typeof attendances[number] | null
  result: string | null
  count?: number
}

export interface Registration {
  uid: string
  name: string
  department: string
  cohort: string
  status: typeof registrationStatuses[number]
  attendance: typeof attendances[number]
  result: string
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

export interface PendingAccount {
  id: string
  name: string
  department: string
  cohort: string
  role: 'volunteer' | 'admin'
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
