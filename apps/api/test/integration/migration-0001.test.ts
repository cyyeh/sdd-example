import { PGlite } from '@electric-sql/pglite'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { migratePglite } from '../../src/db/migrate.js'
import { tickets, ticketTransitions } from '../../src/db/schema.js'

it('在原資料庫套用 0001，保留既有工單且可重複執行', async () => {
  const baseline = await mkdtemp(join(tmpdir(), 'sdd-baseline-'))
  const source = fileURLToPath(new URL('../../drizzle', import.meta.url))
  const client = new PGlite()
  const db = drizzle(client)
  try {
    await mkdir(join(baseline, 'meta'))
    const journal = JSON.parse(await readFile(join(source, 'meta/_journal.json'), 'utf8'))
    journal.entries = journal.entries.slice(0, 1)
    await writeFile(join(baseline, 'meta/_journal.json'), JSON.stringify(journal))
    await copyFile(join(source, '0000_mvp_baseline.sql'), join(baseline, '0000_mvp_baseline.sql'))
    await migrate(db, { migrationsFolder: baseline })

    const { rows: [user] } = await db.execute<{ id: string }>(sql`
      insert into users (email, name, role, password_hash)
      values ('old@example.com', '舊使用者', 'member', 'fixture') returning id`)
    const { rows: [project] } = await db.execute<{ id: string }>(sql`
      insert into projects (key, name, owner_id) values ('OLD', '舊專案', ${user.id}) returning id`)
    for (const [index, status] of ['open', 'in_progress', 'done'].entries()) {
      await db.execute(sql`insert into tickets (project_id, title, status, reporter_id)
        values (${project.id}, ${String(index)}, ${status}, ${user.id})`)
    }

    await migratePglite(db)
    const rows = await db.select({ status: tickets.status }).from(tickets).orderBy(tickets.title)
    expect(rows.map(({ status }) => status)).toEqual(['draft', 'in_progress', 'done'])
    expect(await db.$count(ticketTransitions)).toBe(0)
    const [created] = await db.insert(tickets).values({ projectId: project.id, title: '新工單', reporterId: user.id }).returning()
    expect(created.status).toBe('draft')
    await expect(db.execute(sql`update tickets set status = 'open' where id = ${created.id}`)).rejects.toMatchObject({
      cause: { constraint: 'tickets_status_check' },
    })

    const journalTable = sql`drizzle.__drizzle_migrations`
    const migrationCount = await db.$count(journalTable)
    await migratePglite(db)
    expect(migrationCount).toBe(3)
    expect(await db.$count(journalTable)).toBe(migrationCount)
  } finally {
    await client.close()
    await rm(baseline, { recursive: true, force: true })
  }
})
