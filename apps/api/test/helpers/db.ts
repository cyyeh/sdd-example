import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { randomUUID } from 'node:crypto'
import { createDatabase } from '../../src/db/client.js'
import type { Database } from '../../src/db/client.js'
import { migratePglite, migratePostgres } from '../../src/db/migrate.js'
import { seed } from '../../src/db/seed.js'

interface Fixture {
  db: Database
  migrate: () => Promise<void>
  close: () => Promise<void>
}

async function fixtureDatabase(): Promise<Fixture> {
  const testUrl = process.env.TEST_DATABASE_URL
  if (!testUrl) {
    const client = new PGlite()
    const db = drizzle(client)
    return { db, migrate: () => migratePglite(db), close: () => client.close() }
  }

  const databaseName = `sdd_test_${randomUUID().replaceAll('-', '')}`
  const admin = createDatabase(testUrl)
  try {
    await admin.pool.query(`create database "${databaseName}"`)
  } catch (error) {
    await admin.pool.end()
    throw error
  }
  const databaseUrl = new URL(testUrl)
  databaseUrl.pathname = `/${databaseName}`
  const { db, pool } = createDatabase(databaseUrl.toString())
  return {
    db,
    migrate: () => migratePostgres(pool),
    close: async () => {
      await pool.end()
      try {
        await admin.pool.query(`drop database "${databaseName}"`)
      } finally {
        await admin.pool.end()
      }
    },
  }
}

export async function makeDb() {
  const fixture = await fixtureDatabase()
  try {
    await fixture.migrate()
    await seed(fixture.db)
    return fixture
  } catch (error) {
    await fixture.close()
    throw error
  }
}
