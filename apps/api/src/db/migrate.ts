import { fileURLToPath } from 'node:url'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate as migrateNodePostgres } from 'drizzle-orm/node-postgres/migrator'
import type { PgliteDatabase } from 'drizzle-orm/pglite'
import type { Pool } from 'pg'

const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url))

export async function migratePostgres(pool: Pool, migrationsSchema = 'drizzle') {
  const client = await pool.connect()
  try {
    // 避免兩個應用實例同時判斷同一版遷移尚未套用。
    await client.query('select pg_advisory_lock(7295701)')
    await migrateNodePostgres(drizzle(client), { migrationsFolder, migrationsSchema })
  } finally {
    // 關閉專用連線以釋放 session 層級的鎖，即使套用遷移失敗。
    client.release(true)
  }
}

export async function migratePglite(db: PgliteDatabase) {
  const { migrate } = await import('drizzle-orm/pglite/migrator')
  await migrate(db, { migrationsFolder })
}
