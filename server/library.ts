import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { CloudDocument, Folder, FolderContents } from '../shared/workbench.ts'
import { requireStaff } from './auth.ts'
import { uploads } from './config.ts'
import { pool } from './db.ts'
import { HttpError, id, label } from './http.ts'

const folderFields = `f.id, coalesce(CASE WHEN f.parent_id IS NULL THEN m.name END,f.name) AS name,
  f.parent_id AS "parentId", f.owner_member_id, m.uid AS "ownerUid"`
const folderFrom = 'FROM folders f LEFT JOIN members m ON m.id=f.owner_member_id'
interface FolderRow extends Omit<Folder, 'canEdit'> { owner_member_id: string | null }

function readable(request: FastifyRequest, owner: string | null) {
  return owner === null || owner === request.account!.memberId
}

function editable(request: FastifyRequest, owner: string | null) {
  return owner === null ? request.account!.role === 'admin' : owner === request.account!.memberId
}

function folderView(request: FastifyRequest, row: FolderRow): Folder {
  const { owner_member_id, ...folder } = row
  return { ...folder, canEdit: editable(request, owner_member_id) }
}

async function folderAt(request: FastifyRequest, folder: string, write = false) {
  const { rows: [row] } = await pool.query<FolderRow>(`SELECT ${folderFields} ${folderFrom} WHERE f.id=$1`, [folder])
  if (!row || !readable(request, row.owner_member_id)) throw new HttpError(404, '没有找到文件夹')
  if (write && !editable(request, row.owner_member_id)) throw new HttpError(403, '你可以阅读这个文件夹')
  return row
}

const bodySchema = z.object({ ops: z.array(z.object({
  insert: z.string().max(240000),
  attributes: z.object({
    bold: z.literal(true).optional(), italic: z.literal(true).optional(), underline: z.literal(true).optional(),
    header: z.union([z.literal(1), z.literal(2)]).optional(), list: z.enum(['ordered','bullet']).optional(),
    link: z.string().max(2048).url().regex(/^https?:\/\//i).optional(),
  }).optional(),
})).max(12000) })
const attachmentLimit = 16 * 1024 * 1024
const kinds = {
  '.pdf': ['application/pdf', '%PDF-'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '504b0304'],
  '.doc': ['application/msword', 'd0cf11e0a1b11ae1'],
  '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '504b0304'],
  '.png': ['image/png', '89504e470d0a1a0a'],
  '.jpg': ['image/jpeg', 'ffd8ff'],
  '.jpeg': ['image/jpeg', 'ffd8ff'],
} as const

async function documentAt(request: FastifyRequest, doc: string, write = false) {
  const { rows: [row] } = await pool.query<CloudDocument & { owner_member_id: string | null }>(`
    SELECT d.id,d.title,d.body,d.revision,d.folder_id AS "folderId",d.updated_at AS "updatedAt",f.owner_member_id
    FROM documents d JOIN folders f ON f.id=d.folder_id WHERE d.id=$1`, [doc])
  if (!row || !readable(request, row.owner_member_id)) throw new HttpError(404, '没有找到文档')
  const { owner_member_id, ...value } = row
  const canEdit = editable(request, owner_member_id)
  if (write && !canEdit) throw new HttpError(403, '你可以阅读这篇文档')
  return { ...value, canEdit }
}

async function attachmentAt(request: FastifyRequest, file: string, write = false) {
  const { rows: [row] } = await pool.query(`SELECT a.*, f.owner_member_id FROM attachments a JOIN folders f ON f.id=a.folder_id WHERE a.id=$1`, [file])
  if (!row || !readable(request, row.owner_member_id)) throw new HttpError(404, '没有找到附件')
  if (write && !editable(request, row.owner_member_id)) throw new HttpError(403, '你可以下载这个附件')
  return row
}

export function libraryRoutes(app: FastifyInstance) {
  const staff = { preHandler: requireStaff }
  app.get('/library', staff, async (request) => {
    const { rows } = await pool.query<FolderRow>(`SELECT ${folderFields} ${folderFrom}
      WHERE f.parent_id IS NULL AND (f.owner_member_id IS NULL OR f.owner_member_id=$1) ORDER BY m.uid NULLS FIRST`,
    [request.account!.memberId])
    return rows.map((row) => folderView(request, row))
  })

  app.get<{ Params: { id: string } }>('/library/folders/:id', staff, async (request): Promise<FolderContents> => {
    const folderId = id.parse(request.params.id)
    const folder = await folderAt(request, folderId)
    const [path, children, docs, files] = await Promise.all([
      pool.query<FolderContents['path'][number]>(`WITH RECURSIVE path AS (
        SELECT id,parent_id,0 AS depth FROM folders WHERE id=$1 UNION ALL
        SELECT f.id,f.parent_id,p.depth+1 FROM folders f JOIN path p ON f.id=p.parent_id)
        SELECT p.id,coalesce(CASE WHEN f.parent_id IS NULL THEN m.name END,f.name) AS name
        FROM path p JOIN folders f ON f.id=p.id LEFT JOIN members m ON m.id=f.owner_member_id ORDER BY depth DESC`, [folderId]),
      pool.query<FolderRow>(`SELECT ${folderFields} ${folderFrom} WHERE parent_id=$1 ORDER BY f.name,f.id`, [folderId]),
      pool.query<FolderContents['documents'][number]>(`SELECT id,title,updated_at AS "updatedAt" FROM documents WHERE folder_id=$1 ORDER BY title,id`, [folderId]),
      pool.query<FolderContents['attachments'][number]>('SELECT id,name,size_bytes AS bytes FROM attachments WHERE folder_id=$1 ORDER BY name,id', [folderId]),
    ])
    return { path: path.rows, folder: folderView(request, folder), folders: children.rows.map((row) => folderView(request, row)), documents: docs.rows, attachments: files.rows }
  })

  app.post<{ Params: { id: string } }>('/library/folders/:id/folders', staff, async (request, reply) => {
    const folder = await folderAt(request, id.parse(request.params.id), true)
    const { name } = z.object({ name: label(120) }).parse(request.body)
    const { rows: [row] } = await pool.query('INSERT INTO folders(parent_id,owner_member_id,name) VALUES ($1,$2,$3) RETURNING id', [folder.id, folder.owner_member_id, name])
    return reply.code(201).send(row)
  })

  app.patch<{ Params: { id: string } }>('/library/folders/:id', staff, async (request) => {
    const folder = await folderAt(request, id.parse(request.params.id), true)
    if (!folder.parentId) throw new HttpError(409, '根文件夹使用成员姓名')
    const { name } = z.object({ name: label(120) }).parse(request.body)
    await pool.query('UPDATE folders SET name=$2 WHERE id=$1', [folder.id, name])
    return { ok: true }
  })

  app.delete<{ Params: { id: string } }>('/library/folders/:id', staff, async (request) => {
    const folder = await folderAt(request, id.parse(request.params.id), true)
    if (!folder.parentId) throw new HttpError(409, '根文件夹需要保留')
    try { await pool.query('DELETE FROM folders WHERE id=$1', [folder.id]) }
    catch (error) {
      if ((error as { code?: string }).code === '23503') throw new HttpError(409, '请先清空这个文件夹')
      throw error
    }
    return { ok: true }
  })

  app.post<{ Params: { id: string } }>('/library/folders/:id/documents', staff, async (request, reply) => {
    const folder = await folderAt(request, id.parse(request.params.id), true)
    const { title } = z.object({ title: label(120) }).parse(request.body)
    const { rows: [row] } = await pool.query('INSERT INTO documents(folder_id,title,slug,author_id) VALUES ($1,$2,$3,$4) RETURNING id',
      [folder.id, title, randomUUID(), request.account!.id])
    return reply.code(201).send(row)
  })

  app.get<{ Params: { id: string } }>('/library/documents/:id', staff, (request) => documentAt(request, id.parse(request.params.id)))

  app.put<{ Params: { id: string } }>('/library/documents/:id', staff, async (request) => {
    const doc = await documentAt(request, id.parse(request.params.id), true)
    const input = z.object({ title: label(120), body: bodySchema, revision: z.number().int().positive() }).parse(request.body)
    const { rows: [result] } = await pool.query(`UPDATE documents SET title=$2,body=$3,updated_at=now(),revision=revision+1
      WHERE id=$1 AND revision=$4 RETURNING revision,updated_at AS "updatedAt"`, [doc.id, input.title, JSON.stringify(input.body), input.revision])
    if (!result) throw new HttpError(409, '这个文档已有新保存，请刷新后再编辑')
    return result
  })

  app.delete<{ Params: { id: string } }>('/library/documents/:id', staff, async (request) => {
    const doc = await documentAt(request, id.parse(request.params.id), true)
    await pool.query('DELETE FROM documents WHERE id=$1', [doc.id])
    return { ok: true }
  })

  app.post<{ Params: { id: string } }>('/library/folders/:id/attachments', { ...staff, config: { rateLimit: { max: 12, timeWindow: '1 minute' } } }, async (request, reply) => {
    const folder = await folderAt(request, id.parse(request.params.id), true)
    const part = await request.file({ limits: { fileSize: attachmentLimit } })
    if (!part) throw new HttpError(400, '请选择附件')
    const name = label(180).parse(part.filename.split(/[\\/]/).at(-1))
    const ext = extname(name).toLowerCase() as keyof typeof kinds
    const kind = kinds[ext]
    if (!kind) {
      part.file.resume()
      throw new HttpError(415, '支持 Word、PDF、Excel、PNG 和 JPEG 附件')
    }
    const bytes = await part.toBuffer()
    const magic = ext === '.pdf' ? Buffer.from(kind[1]) : Buffer.from(kind[1], 'hex')
    if (!bytes.subarray(0, magic.length).equals(magic)) throw new HttpError(415, '文件内容与扩展名不匹配')
    const key = randomUUID()
    const path = join(uploads, key)
    await writeFile(path, bytes, { flag: 'wx', mode: 0o600 })
    try {
      const { rows: [row] } = await pool.query(`INSERT INTO attachments(folder_id,storage_key,name,media_type,size_bytes)
        VALUES ($1,$2,$3,$4,$5) RETURNING id`, [folder.id,key,name,kind[0],bytes.length])
      return reply.code(201).send(row)
    } catch (error) {
      await rm(path, { force: true })
      throw error
    }
  })

  app.get<{ Params: { id: string } }>('/library/attachments/:id/download', staff, async (request, reply) => {
    const file = await attachmentAt(request, id.parse(request.params.id))
    const name = encodeURIComponent(file.name).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)
    return reply.type('application/octet-stream').header('Content-Length',file.size_bytes)
      .header('Content-Disposition', `attachment; filename*=UTF-8''${name}`).send(createReadStream(join(uploads, file.storage_key)))
  })

  app.patch<{ Params: { id: string } }>('/library/attachments/:id', staff, async (request) => {
    const file = await attachmentAt(request, id.parse(request.params.id), true)
    const { name } = z.object({ name: label(180) }).parse(request.body)
    if (/[\\/]/.test(name) || extname(name).toLowerCase() !== extname(file.name).toLowerCase()) throw new HttpError(400, '请保留原文件扩展名')
    await pool.query('UPDATE attachments SET name=$2 WHERE id=$1',[file.id,name])
    return { ok: true }
  })

  app.delete<{ Params: { id: string } }>('/library/attachments/:id', staff, async (request) => {
    const file = await attachmentAt(request, id.parse(request.params.id), true)
    await pool.query('DELETE FROM attachments WHERE id=$1', [file.id])
    await rm(join(uploads, file.storage_key), { force: true })
    return { ok: true }
  })
}
