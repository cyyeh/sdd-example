import type { Page, ProjectDTO, ProjectQuery } from '@sdd/shared'
import { asc, eq, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import type { Database } from '../db/client.js'
import { projects, tickets, users } from '../db/schema.js'
import { containsText } from '../lib/like.js'
import { auditChanges, recordAudit } from './audit.js'
import type { AuditActor } from './audit.js'
import { ApiError, hasConstraint, required } from '../plugins/errors.js'

function selectProjects(db: Database, where?: SQL) {
  return db.select({
    id: projects.id,
    key: projects.key,
    name: projects.name,
    description: projects.description,
    owner: { id: users.id, name: users.name },
    ticketCount: db.$count(tickets, eq(tickets.projectId, projects.id)),
    createdAt: projects.createdAt,
    updatedAt: projects.updatedAt,
  }).from(projects).innerJoin(users, eq(users.id, projects.ownerId)).where(where)
}

type ProjectRow = Awaited<ReturnType<typeof selectProjects>>[number]
const toDTO = (row: ProjectRow): ProjectDTO => ({
  ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
})

export async function loadProject(db: Database, id: string) {
  const [row] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, id))
  return row ? {} : undefined
}

export async function getProject(db: Database, id: string): Promise<ProjectDTO> {
  const [row] = await selectProjects(db, eq(projects.id, id))
  return toDTO(required(row))
}

export async function listProjects(db: Database, { q, page, pageSize }: ProjectQuery): Promise<Page<ProjectDTO>> {
  const where = q ? or(containsText(projects.key, q), containsText(projects.name, q)) : undefined
  return db.transaction(async (tx) => {
    const total = await tx.$count(projects, where)
    const offset = (page - 1) * pageSize
    const rows = offset >= total ? [] : await selectProjects(tx, where).orderBy(asc(projects.key)).limit(pageSize).offset(offset)
    return { items: rows.map(toDTO), total, page, pageSize }
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' })
}

export async function createProject(
  db: Database, actor: AuditActor, values: { key: string; name: string; description: string },
) {
  try {
    return await db.transaction(async (tx) => {
      const [project] = await tx.insert(projects).values({ ...values, ownerId: actor.id }).returning({ id: projects.id })
      await recordAudit(tx, actor, {
        action: 'project.create', targetType: 'project', targetId: project.id, projectId: project.id,
        targetLabel: values.key, details: { name: values.name },
      })
      return getProject(tx, project.id)
    })
  } catch (error) {
    if (hasConstraint(error, 'projects_key_unique')) throw new ApiError('CONFLICT', '專案代碼已存在')
    throw error
  }
}

export function updateProject(db: Database, id: string, actor: AuditActor, values: { name?: string; description?: string }) {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(projects).where(eq(projects.id, id)).for('update')
    const project = required(row)
    await tx.update(projects).set({ ...values, updatedAt: sql`clock_timestamp()` }).where(eq(projects.id, id))
    const changes = auditChanges(project, values)
    if (Object.keys(changes).length) {
      await recordAudit(tx, actor, {
        action: 'project.update', targetType: 'project', targetId: id, projectId: id,
        targetLabel: project.key, details: { changes },
      })
    }
    return getProject(tx, id)
  })
}

export async function deleteProject(db: Database, id: string, actor: AuditActor) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(projects).where(eq(projects.id, id)).for('update')
    const project = required(row)
    const ticketCount = await tx.$count(tickets, eq(tickets.projectId, id))
    await tx.delete(projects).where(eq(projects.id, id))
    await recordAudit(tx, actor, {
      action: 'project.delete', targetType: 'project', targetId: id, projectId: id,
      targetLabel: project.key, details: { name: project.name, ticketCount },
    })
  })
}
