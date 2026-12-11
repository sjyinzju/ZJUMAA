import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { issueInvitation } from './auth.ts'
import { allowRosterImport, pagesUrl, publicUrl } from './config.ts'
import { migrate, pool } from './db.ts'
import { label, memberUid } from './http.ts'
import { importRoster, readRoster } from './roster.ts'

const [command, argument] = process.argv.slice(2)
try {
  await migrate()
  if (command === 'migrate') console.log('数据库迁移已应用')
  else if (command === 'import' && argument) {
    if (!allowRosterImport) throw new Error('此服务器的名单导入尚未启用')
    const source = argument === '-' ? readFileSync(0) : argument
    console.log(JSON.stringify(await importRoster(await readRoster(source))))
  } else if (command === 'invite' && argument) {
    const uid = memberUid.parse(argument)
    const { token, role } = await issueInvitation(uid)
    const link = new URL(pagesUrl ?? publicUrl)
    link.pathname = link.pathname.replace(/\/+$/, '') + '/register'
    link.searchParams.set('role', role)
    link.hash = new URLSearchParams({ invite: token }).toString()
    console.log(link.href)
  } else if (command === 'registration-options' && argument) {
    const raw = readFileSync(argument === '-' ? 0 : argument, 'utf8')
    const values = z.record(z.string().regex(/^[a-z][a-z0-9_]*$/), z.array(label(80))).parse(JSON.parse(raw))
    const choices = Object.entries(values).flatMap(([field, options]) => options.map((value) => ({ field, value })))
    const result = await pool.query(`
      INSERT INTO registration_options(field, value)
      SELECT field, value FROM jsonb_to_recordset($1::jsonb) AS options(field text,value text)
      ON CONFLICT DO NOTHING`, [JSON.stringify(choices)])
    console.log(`新增 ${result.rowCount} 个注册选项`)
  } else throw new Error('用法：npm run data -- migrate | import <xlsx 路径> | invite <UID> | registration-options <JSON 路径或 ->')
} catch (error) {
  console.error(error instanceof Error ? error.message : '操作失败')
  process.exitCode = 1
} finally {
  await pool.end()
}
