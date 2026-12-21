import { lockedFields, TICKET_STATUS_LABELS } from '@sdd/shared'
import type { CreateTicketInput, Page, TicketDTO, TicketQuery, UpdateTicketInput, EditableField } from '@sdd/shared'
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Database } from '../db/client.js'
import { projects, ticketComments, tickets, users } from '../db/schema.js'
import { containsText } from '../lib/like.js'
import { assertPermission } from '../plugins/auth.js'
import { auditChanges, recordAudit } from './audit.js'
import type { AuditActor } from './audit.js'
import { notifyEvent } from './notifications.js'
import { ApiError, hasConstraint, invalidField, required } from '../plugins/errors.js'

const reporter = alias(users, 'reporter')
const assignee = alias(users, 'assignee')
const fields = {
  id: tickets.id, title: tickets.title, description: tickets.description, type: tickets.type,
  priority: tickets.priority, status: tickets.status, dueDate: tickets.dueDate,
  createdAt: tickets.createdAt, updatedAt: tickets.updatedAt,
  project: { id: projects.id, key: projects.key, name: projects.name },
  reporter: { id: reporter.id, name: reporter.name },
  assignee: { id: assignee.id, name: assignee.name },
}

function selectTickets(db: Database, where?: SQL) {
  return db.select({ ...fields, commentCount: db.$count(ticketComments, eq(ticketComments.ticketId, tickets.id)) })
    .from(tickets)
    .innerJoin(projects, eq(projects.id, tickets.projectId))
    .innerJoin(reporter, eq(reporter.id, tickets.reporterId))
    .leftJoin(assignee, eq(assignee.id, tickets.assigneeId))
    .where(where)
}

type TicketRow = Awaited<ReturnType<typeof selectTickets>>[number]
const toDTO = (row: TicketRow): TicketDTO => ({
  ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
})

type TicketOwnership = Pick<typeof tickets.$inferSelect, 'reporterId' | 'assigneeId'>

export function ticketOwnership(row: TicketOwnership) {
  return {
    reporter: { id: row.reporterId },
    assignee: row.assigneeId ? { id: row.assigneeId } : null,
  }
}

export async function loadTicket(db: Database, id: string) {
  const [row] = await db.select({ reporterId: tickets.reporterId, assigneeId: tickets.assigneeId })
    .from(tickets).where(eq(tickets.id, id))
  return row && ticketOwnership(row)
}

export async function lockTicket(db: Database, id: string) {
  const [row] = await db.select().from(tickets).where(eq(tickets.id, id)).for('update')
  return required(row)
}

export async function getTicket(db: Database, id: string): Promise<TicketDTO> {
  const [row] = await selectTickets(db, eq(tickets.id, id))
  return toDTO(required(row))
}

const priorityRank = sql`case ${tickets.priority} when 'low' then 1 when 'medium' then 2 when 'high' then 3 when 'urgent' then 4 end`
const orderBy = {
  createdAt: asc(tickets.createdAt),
  '-createdAt': desc(tickets.createdAt),
  updatedAt: asc(tickets.updatedAt),
  '-updatedAt': desc(tickets.updatedAt),
  priority: asc(priorityRank),
  '-priority': desc(priorityRank),
  dueDate: sql`${tickets.dueDate} asc nulls last`,
  '-dueDate': sql`${tickets.dueDate} desc nulls last`,
}

export async function listTickets(db: Database, query: TicketQuery): Promise<Page<TicketDTO>> {
  const { projectId, status, priority, type, assigneeId, reporterId, q, page, pageSize, sort } = query
  const where = and(
    projectId ? eq(tickets.projectId, projectId) : undefined,
    status ? inArray(tickets.status, status) : undefined,
    priority ? inArray(tickets.priority, priority) : undefined,
    type ? inArray(tickets.type, type) : undefined,
    assigneeId === 'none' ? isNull(tickets.assigneeId) : assigneeId ? eq(tickets.assigneeId, assigneeId) : undefined,
    reporterId ? eq(tickets.reporterId, reporterId) : undefined,
    q ? or(containsText(tickets.title, q), containsText(tickets.description, q)) : undefined,
  )
  return db.transaction(async (tx) => {
    const total = await tx.$count(tickets, where)
    const offset = (page - 1) * pageSize
    const rows = offset >= total ? [] : await selectTickets(tx, where)
      .orderBy(orderBy[sort], desc(tickets.createdAt), asc(tickets.id)).limit(pageSize).offset(offset)
    return { items: rows.map(toDTO), total, page, pageSize }
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' })
}

const invalidProject = () => invalidField('projectId', '指定的專案不存在')
const invalidAssignee = () => invalidField('assigneeId', '請選擇存在且具有工作權限的負責人')

async function checkAssignee(db: Database, id?: string | null) {
  if (!id) return
  const [user] = await db.select({ role: users.role }).from(users).where(eq(users.id, id)).for('share')
  if (!user || user.role === 'viewer') throw invalidAssignee()
}

export async function createTicket(db: Database, actor: AuditActor, values: CreateTicketInput) {
  try {
    return await db.transaction(async (tx) => {
      const [project] = await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, values.projectId))
      if (!project) throw invalidProject()
      await checkAssignee(tx, values.assigneeId)
      const [ticket] = await tx.insert(tickets).values({ ...values, reporterId: actor.id }).returning()
      await recordAudit(tx, actor, {
        action: 'ticket.create', targetType: 'ticket', targetId: ticket.id, targetLabel: ticket.title,
        projectId: ticket.projectId, toStatus: ticket.status,
        details: { type: ticket.type, priority: ticket.priority, assigneeId: ticket.assigneeId },
      })
      return getTicket(tx, ticket.id)
    })
  } catch (error) {
    if (hasConstraint(error, 'tickets_project_id_projects_id_fk')) throw invalidProject()
    if (hasConstraint(error, 'tickets_assignee_id_users_id_fk')) throw invalidAssignee()
    throw error
  }
}

export function updateTicket(db: Database, id: string, actor: AuditActor, values: UpdateTicketInput) {
  return db.transaction(async (tx) => {
    const before = await lockTicket(tx, id)
    assertPermission(actor, 'ticket:update', ticketOwnership(before))
    await checkAssignee(tx, values.assigneeId)
    const fields = Object.keys(values).filter((key) => values[key as EditableField] !== undefined) as EditableField[]
    const locked = lockedFields(before.status, fields)
    if (locked.length) {
      throw new ApiError('TICKET_LOCKED', undefined, locked.map((path) => ({
        path, message: `「${TICKET_STATUS_LABELS[before.status]}」狀態下無法修改此欄位`,
      })))
    }

    const [updated] = await tx.update(tickets).set({ ...values, updatedAt: sql`clock_timestamp()` }).where(eq(tickets.id, id))
      .returning({ assigneeId: tickets.assigneeId, title: tickets.title })
    const changes = auditChanges(before, { ...values, assigneeId: updated.assigneeId })
    if (Object.keys(changes).length) {
      await recordAudit(tx, actor, {
        action: 'ticket.update', targetType: 'ticket', targetId: id, targetLabel: values.title ?? before.title,
        projectId: before.projectId, details: { changes },
      })
    }
    if (changes.assigneeId && updated.assigneeId) {
      await notifyEvent(tx, {
        eventType: 'ticket.assigned', actor,
        ticket: { ...before, ...updated },
      })
    }
    return getTicket(tx, id)
  })
}

export async function deleteTicket(db: Database, id: string, actor: AuditActor) {
  await db.transaction(async (tx) => {
    const ticket = await lockTicket(tx, id)
    assertPermission(actor, 'ticket:delete', ticketOwnership(ticket))
    if (actor.role === 'member' && ticket.status !== 'draft') throw new ApiError('TICKET_LOCKED')
    await tx.delete(tickets).where(eq(tickets.id, id))
    await recordAudit(tx, actor, {
      action: 'ticket.delete', targetType: 'ticket', targetId: id, targetLabel: ticket.title,
      projectId: ticket.projectId, fromStatus: ticket.status,
    })
  })
}
