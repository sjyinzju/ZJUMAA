import { createHash } from 'node:crypto'
import readXlsxFile, { readSheetNames } from 'read-excel-file/node'
import type { ImportSummary, Member } from '../shared/workbench.ts'
import { allocateUid, transaction, type Connection } from './db.ts'
import { HttpError } from './http.ts'

type Identity = Pick<Member, 'name' | 'department' | 'cohort' | 'role' | 'status'>
type Source = { sheet: string; row: number; values: Record<string, string> }
type RosterRow = { source: Source; number: number | null; member: Identity | null }
const keys = {
  number: ['UID', '编号'], name: ['姓名', '真实姓名'], department: ['部门', '所属部门'], cohort: ['批次', '入队批次'],
  status: ['正式1/实习0', '志愿者状态', '正式/实习'], role: ['是否为管理员', '是否管理员', '系统身份'],
}

const cell = (value: unknown) => value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? '').trim().normalize('NFKC')
const identityKey = (identity: Identity) => JSON.stringify([identity.name, identity.department, identity.cohort])

export function lockMemberRoster(db: Connection) {
  // UID allocation and roster import both take this lock before inserting members.
  return db.query("SELECT 1 FROM uid_counters WHERE scope='member' FOR UPDATE")
}

export async function hasRosterMember(db: Connection, name: string, organization?: [department: string, cohort: string]) {
  const match = organization ? ' AND department=$2 AND cohort=$3' : ''
  const result = await db.query(`SELECT 1 FROM members WHERE name=$1${match} LIMIT 1`, [name,...(organization ?? [])])
  return Boolean(result.rowCount)
}

export async function readRoster(input: string | Buffer) {
  const sheets: string[] = []
  const rows: RosterRow[] = []
  for (const sheet of await readSheetNames(input)) {
    const table = await readXlsxFile(input, { sheet })
    const headerIndex = table.findIndex((row) => ['name', 'department', 'cohort', 'status'].every((key) =>
      row.some((value) => keys[key as keyof typeof keys].includes(cell(value)))))
    if (headerIndex < 0) continue
    sheets.push(sheet)
    const headers = table[headerIndex].map(cell)
    const normalizedHeaders = headers.map((header) => header.replace(/\s*\([^)]*\)\s*$/, '').toUpperCase().trim())
    const columns = Object.fromEntries(Object.entries(keys).map(([name, aliases]) => [name, normalizedHeaders.findIndex((header) => aliases.includes(header))]))
    for (const [offset, row] of table.slice(headerIndex + 1).entries()) {
      const source = { sheet, row: headerIndex + offset + 2, values: Object.fromEntries(headers.flatMap((title, i) => title ? [[title, cell(row[i])]] : [])) }
      const get = (key: keyof typeof keys) => cell(row[columns[key]])
      if (!Object.values(source.values).some(Boolean)) continue
      const name = get('name'), department = get('department'), cohort = get('cohort')
      const rawStatus = get('status'), rawRole = get('role'), rawNumber = get('number')
      const status = ['1', '正式', '正式志愿者'].includes(rawStatus) ? 'formal' : ['0', '实习', '实习志愿者'].includes(rawStatus) ? 'intern' : null
      const role = ['1', '是', '管理员', 'admin'].includes(rawRole) ? 'admin' : ['', '0', '否', '志愿者', 'volunteer'].includes(rawRole) ? 'volunteer' : null
      const candidate = /^\d+$/.test(rawNumber) ? Number(rawNumber) : NaN
      const number = candidate >= 100001 && candidate <= 199999 ? candidate - 100000 : candidate
      const validNumber = !rawNumber || Number.isSafeInteger(number) && number >= 1 && number <= 99999
      const member = name && department && cohort && status && role && validNumber
        ? { name, department, cohort, status, role } as Identity : null
      rows.push({ source, member, number: validNumber && rawNumber ? number : null })
    }
  }
  if (!sheets.length) throw new HttpError(400, '没有找到包含姓名、部门、批次及正式/实习状态的工作表')
  return { sheets, rows }
}

export async function addMember(db: Connection, data: Identity, source?: { number: number | null; fields: Source }) {
  const uid = source?.number ? String(100000 + source.number) : await allocateUid(db, 'member')
  const { rows: [member] } = await db.query(`INSERT INTO members(uid,name,department,cohort,status,role,source_number,source_data)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,uid`, [uid, data.name, data.department, data.cohort, data.status, data.role,
    source?.number ?? null, source ? JSON.stringify(source.fields) : null])
  await db.query('INSERT INTO folders (owner_member_id,name) VALUES ($1,$2)', [member.id, data.name])
  return member as { id: string; uid: string }
}

export async function importRoster(workbook: Awaited<ReturnType<typeof readRoster>>) {
  return transaction(async (db) => {
    const summary: ImportSummary = { sheets: workbook.sheets, rows: workbook.rows.length, added: 0, existing: 0, issues: 0, formal: 0, intern: 0, admins: 0 }
    const max = workbook.rows.reduce((value, row) => Math.max(value, row.member ? row.number ?? 0 : 0), 0)
    // Reserve source numbers before allocating any continuation UIDs, under the same counter lock.
    await db.query("UPDATE uid_counters SET last_number=greatest(last_number,$1) WHERE scope='member'", [100000 + max])
    const { rows: members } = await db.query<Identity & { uid: string; source_number: number | null; source_data: Source | null }>('SELECT * FROM members')
    const numberOwners = new Map(members.map((row) => [row.uid, row]))
    const repeated = new Map<string, number>()
    for (const row of workbook.rows) {
      if (row.member) {
        const identity = identityKey(row.member)
        repeated.set(identity, (repeated.get(identity) ?? 0) + 1)
        if (row.number !== null) {
          const uid = `uid:${row.number}`
          repeated.set(uid, (repeated.get(uid) ?? 0) + 1)
        }
      }
    }
    async function preserve(row: RosterRow, reason: string) {
      const source = JSON.stringify(row.source)
      const fingerprint = createHash('sha256').update(source).digest('hex')
      await db.query(`INSERT INTO roster_issues(fingerprint,reason,source_data) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [fingerprint, reason, source])
      summary.issues++
    }
    for (const row of workbook.rows) {
      const { member, number, source } = row
      if (!member) {
        await preserve(row, '姓名、部门、批次、状态、角色或原编号需要核对')
        continue
      }
      const key = identityKey(member)
      if ((repeated.get(number === null ? key : `uid:${number}`) ?? 0) > 1) {
        await preserve(row, number === null ? '有同名同部门同批次的记录，请用原编号区分' : '工作簿内原编号重复')
        continue
      }
      const matches = number === null ? members.filter((candidate) => identityKey(candidate) === key) : []
      if (matches.length > 1) {
        await preserve(row, '同名同部门同批次对应多位成员，请提供原编号')
        continue
      }
      const old = number === null ? matches[0] : numberOwners.get(String(100000 + number))
      if (old) {
        const fromSource = old.source_data && (['name','department','cohort'] as const).every((field) =>
          keys[field].some((header) => old.source_data!.values[header] === member[field]))
        if (identityKey(old) !== key && !fromSource) {
          await preserve(row, '原编号与现有人员冲突')
          continue
        }
        if (number !== null && !old.source_number) await db.query('UPDATE members SET source_number=$1,source_data=$2 WHERE uid=$3', [number, JSON.stringify(source), old.uid])
        summary.existing++
      } else {
        const added = await addMember(db, member, { number, fields: source })
        const entry = { ...member, uid: added.uid, source_number: number, source_data: source }
        numberOwners.set(added.uid, entry)
        members.push(entry)
        summary.added++
      }
      if (number !== null && (repeated.get(key) ?? 0) > 1) {
        await preserve(row, '同名同部门同批次，请核对人员档案')
      }
      summary[member.status]++
      if (member.role === 'admin') summary.admins++
    }
    return summary
  })
}
