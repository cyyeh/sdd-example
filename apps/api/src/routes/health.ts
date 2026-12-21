import { sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import type { Database } from '../db/client.js'

export async function checkDatabase(db: Database) {
  await db.execute(sql`select 1`)
}

export function registerHealth(app: FastifyInstance, db: Database) {
  app.get('/api/health', async (_request, reply) => {
    try {
      await checkDatabase(db)
      return { status: 'ok', db: 'ok' }
    } catch {
      return reply.code(503).send({ status: 'error', db: 'error' })
    }
  })
}
