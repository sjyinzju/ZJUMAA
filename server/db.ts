import { readdir, readFile } from 'node:fs/promises'
import pg from 'pg'

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 12, connectionTimeoutMillis: 5000 })
pool.on('error', (error: Error & { code?: string }) => {
  console.error('PostgreSQL connection closed', error.code ?? error.name)
})
export type Connection = Pick<pg.PoolClient, 'query'>

export async function transaction<T>(run: (db: pg.PoolClient) => Promise<T>) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const value = await run(db)
    await db.query('COMMIT')
    return value
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  } finally {
    db.release()
  }
}

export async function migrate() {
  const directory = new URL('../database/migrations/', import.meta.url)
  const files = (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort()
  await transaction(async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(90511)')
    await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())')
    const { rows } = await db.query<{ name: string }>('SELECT name FROM schema_migrations')
    const applied = new Set(rows.map(({ name }) => name))
    for (const name of files) {
      if (applied.has(name)) continue
      // The original empty tables were also supported as a standalone psql migration.
      const initial = name === '001_initial.sql' && (await db.query(
        "SELECT to_regclass('users') IS NOT NULL AND to_regclass('documents') IS NOT NULL AS exists",
      )).rows[0].exists
      if (!initial) {
        const sql = await readFile(new URL(name, directory), 'utf8')
        await db.query(sql.replace(/^\s*BEGIN;/i, '').replace(/COMMIT;\s*$/i, ''))
      }
      await db.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name])
    }
  })
}

export async function allocateUid(db: Connection, scope: 'visitor' | 'member') {
  const { rows } = await db.query<{ uid: string }>(`
    UPDATE uid_counters SET last_number = last_number + 1
    WHERE scope = $1 AND last_number < $2
    RETURNING lpad(last_number::text, 6, '0') AS uid`, [scope, scope === 'visitor' ? 99999 : 199999])
  if (!rows[0]) throw new Error(`UID counter exhausted: ${scope}`)
  return rows[0].uid
}
