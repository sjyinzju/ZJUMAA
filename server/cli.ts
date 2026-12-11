import { readFileSync } from 'node:fs'
import { issueInvitation } from './auth.ts'
import { allowRosterImport, origin } from './config.ts'
import { migrate, pool } from './db.ts'
import { memberUid } from './http.ts'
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
    console.log(`${origin}/#/register?role=${role}&invite=${token}`)
  } else throw new Error('用法：npm run data -- migrate | import <xlsx 路径> | invite <UID>')
} catch (error) {
  console.error(error instanceof Error ? error.message : '操作失败')
  process.exitCode = 1
} finally {
  await pool.end()
}
