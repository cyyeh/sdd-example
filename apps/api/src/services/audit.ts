import type { AuditLogDTO, AuditQuery, Page, Role } from '@sdd/shared'
import { and, desc, eq, gte, inArray, lt, or } from 'drizzle-orm'
import type { Database } from '../db/client.js'
import { auditLogs } from '../db/schema.js'
import { containsText } from '../lib/like.js'

export interface AuditActor {
  id: string
  name: string
  role: Role
  ip: string | null
}

type AuditEntry = Omit<typeof auditLogs.$inferInsert, 'id' | 'occurredAt' | 'actorId' | 'actorName' | 'actorRole' | 'ip'>

export async function recordAudit(tx: Database, actor: AuditActor | null, entry: AuditEntry, ip = actor?.ip ?? null) {
  const [row] = await tx.insert(auditLogs).values({
    ...entry, actorId: actor?.id, actorName: actor?.name, actorRole: actor?.role, ip,
  }).returning()
  return row
}

export function auditChanges<T extends object>(before: T, values: Partial<T>) {
  const changes: Record<string, { from: unknown; to: unknown }> = {}
  for (const key of Object.keys(values) as Array<keyof T & string>) {
    const from = before[key]
    const to = values[key]
    if (to === undefined || from === to) continue
    changes[key] = {
      from: key === 'description' && typeof from === 'string' ? clipText(from, 200) : from,
      to: key === 'description' && typeof to === 'string' ? clipText(to, 200) : to,
    }
  }
  return changes
}

export function clipText(value: string, length: number): string {
  return [...value].slice(0, length).join('')
}

function toDTO({ actorId, actorName, actorRole, occurredAt, ...row }: typeof auditLogs.$inferSelect): AuditLogDTO {
  return {
    ...row,
    occurredAt: occurredAt.toISOString(),
    actor: actorName !== null && actorRole !== null ? { id: actorId, name: actorName, role: actorRole } : null,
  }
}

export function listAuditLogs(db: Database, query: AuditQuery): Promise<Page<AuditLogDTO>> {
  const { actorId, action, targetType, targetId, projectId, from, to, q, page, pageSize } = query
  const where = and(
    actorId ? eq(auditLogs.actorId, actorId) : undefined,
    action ? inArray(auditLogs.action, action) : undefined,
    targetType ? inArray(auditLogs.targetType, targetType) : undefined,
    targetId ? eq(auditLogs.targetId, targetId) : undefined,
    projectId ? eq(auditLogs.projectId, projectId) : undefined,
    from ? gte(auditLogs.occurredAt, new Date(from)) : undefined,
    to ? lt(auditLogs.occurredAt, new Date(to)) : undefined,
    q ? or(containsText(auditLogs.targetLabel, q), containsText(auditLogs.actorName, q), containsText(auditLogs.reason, q)) : undefined,
  )
  return db.transaction(async (tx) => {
    const total = await tx.$count(auditLogs, where)
    const offset = (page - 1) * pageSize
    const rows = offset >= total ? [] : await tx.select().from(auditLogs).where(where)
      .orderBy(desc(auditLogs.occurredAt), desc(auditLogs.id)).limit(pageSize).offset(offset)
    return { items: rows.map(toDTO), total, page, pageSize }
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' })
}
