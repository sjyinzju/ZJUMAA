import cookie from '@fastify/cookie'
import cors from '@fastify/cors'
import multipart from '@fastify/multipart'
import rateLimit from '@fastify/rate-limit'
import Fastify from 'fastify'
import { mkdir } from 'node:fs/promises'
import { z, ZodError } from 'zod'
import { volunteerCodeSummaryHeader } from '../shared/workbench.ts'
import { activityHistory, activityRoutes } from './activities.ts'
import { assessmentRoutes } from './assessments.ts'
import { authRoutes, requireAccount } from './auth.ts'
import { host, origin, pagesOrigin, port, previewOrigin, sessionSecret, uploads } from './config.ts'
import { migrate, pool } from './db.ts'
import { HttpError } from './http.ts'
import { libraryRoutes } from './library.ts'
import { teamRoutes } from './team.ts'

if (!sessionSecret || sessionSecret.length < 32) throw new Error('Configure SESSION_SECRET with at least 32 characters')
await migrate()
await mkdir(uploads, { recursive: true, mode: 0o700 })
await pool.query('DELETE FROM sessions WHERE expires_at < now()')

const app = Fastify({ logger: true, trustProxy: process.env.TRUST_PROXY === '1' ? (_address, hop) => hop === 0 : false, bodyLimit: 1024 * 1024 })
app.decorateRequest('account', null)
app.register(cookie)
app.register(multipart, { limits: { files: 1, fields: 0, parts: 2 } })
app.register(rateLimit, { global: false })
if (pagesOrigin) app.register(cors, {
  origin: [pagesOrigin],
  credentials: true,
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type'],
  exposedHeaders: ['Content-Disposition', volunteerCodeSummaryHeader],
  maxAge: 600,
})
app.addHook('onRequest', async (request, reply) => {
  reply.header('Cache-Control', 'no-store')
  reply.header('X-Content-Type-Options', 'nosniff')
  const sender = request.headers.origin
  if (!['GET','HEAD','OPTIONS'].includes(request.method) && (!sender || sender !== origin && sender !== previewOrigin && sender !== pagesOrigin)) {
    throw new HttpError(403, '请在本站提交请求')
  }
})

app.setErrorHandler((error, request, reply) => {
  if (error instanceof ZodError) {
    const issue = error.issues[0]
    const message = issue?.code === 'custom' ? issue.message : '请核对输入的内容和格式'
    return reply.code(400).send({ message })
  }
  if (error instanceof HttpError) return reply.code(error.statusCode).send({ message: error.message, code: error.code })
  const code = (error as { statusCode?: number }).statusCode
  if (code && code < 500) {
    const message = code === 413 ? '文件或请求超出大小限制' : code === 429 ? '操作太频繁，请稍后再试' : '请求格式有误'
    return reply.code(code).send({ message })
  }
  request.log.error({ route: request.routeOptions.url, code: (error as { code?: string }).code, name: (error as Error).name }, 'Request failed')
  return reply.code(500).send({ message: '服务暂时繁忙，请稍后再试' })
})
app.setNotFoundHandler((_request, reply) => reply.code(404).send({ message: '没有找到这个接口' }))

app.register(async (api) => {
  authRoutes(api)
  activityRoutes(api)
  assessmentRoutes(api)
  libraryRoutes(api)
  teamRoutes(api)
  api.get('/health', async () => {
    await pool.query('SELECT 1')
    return { status: 'ok' }
  })
  api.get('/profile', { preHandler: requireAccount }, async (request) => {
    const { name, uid, role, member, memberId } = request.account!
    return { account: { name, uid, role, member }, history: memberId ? await activityHistory(memberId) : [] }
  })
  api.get<{ Params: { type: string } }>('/public/:type', async (request) => {
    const type = z.enum(['collection','exhibition','introduction']).parse(request.params.type)
    return (await pool.query(`SELECT slug,title,summary,assets FROM public_content
      WHERE type=$1 AND published_at <= now() ORDER BY published_at DESC,id DESC`, [type])).rows
  })
}, { prefix: '/api' })

for (const signal of ['SIGTERM','SIGINT'] as const) process.once(signal, async () => { await app.close(); await pool.end() })
await app.listen({ host, port })
