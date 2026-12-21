import { AUDIT_ACTION_LABELS, can, idSchema, TICKET_STATUSES } from '@sdd/shared'
import type { DashboardSummary, TicketStatus, UserSummary } from '@sdd/shared'
import { and, asc, count, desc, eq, inArray, ne, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import type { Database } from '../db/client.js'
import { auditLogs, notifications, projects, tickets, ticketTransitions } from '../db/schema.js'
import { clipText } from './audit.js'

type Actor = Pick<UserSummary, 'id' | 'role'>

function distribution(counts: ReadonlyMap<TicketStatus, number>) {
  return TICKET_STATUSES.map((status) => ({ status, count: counts.get(status) ?? 0 }))
}

async function ticketProgress(db: Database, scope: SQL | undefined) {
  const rows = await db.select({
    projectId: projects.id, projectKey: projects.key, projectName: projects.name,
    status: tickets.status, count: count(),
  }).from(tickets).innerJoin(projects, eq(tickets.projectId, projects.id)).where(scope)
    .groupBy(projects.id, projects.key, projects.name, tickets.status).orderBy(asc(projects.key))

  let ticketTotal = 0
  const statusCounts = new Map<TicketStatus, number>()
  const byProject = new Map<string, { projectId: string; projectKey: string; projectName: string; counts: Map<TicketStatus, number> }>()
  for (const { projectId, projectKey, projectName, status, count } of rows) {
    ticketTotal += count
    statusCounts.set(status, (statusCounts.get(status) ?? 0) + count)

    let project = byProject.get(projectId)
    if (!project) {
      project = { projectId, projectKey, projectName, counts: new Map() }
      byProject.set(projectId, project)
    }
    project.counts.set(status, count)
  }

  const projectProgress = Array.from(byProject.values(), ({ counts, ...project }) => ({
    ...project,
    total: Array.from(counts.values()).reduce((total, count) => total + count, 0),
    byStatus: distribution(counts),
  }))
  return { ticketTotal, statusDistribution: distribution(statusCounts), projectProgress }
}

async function pendingItems(
  db: Database, actor: Actor, scope: SQL | undefined,
): Promise<DashboardSummary['pendingItems']> {
  if (actor.role === 'viewer') return []

  const member = actor.role === 'member'
  const latestAction = db.select({ action: ticketTransitions.action }).from(ticketTransitions)
    .where(eq(ticketTransitions.ticketId, tickets.id))
    .orderBy(desc(ticketTransitions.createdAt), desc(ticketTransitions.id)).limit(1)

  const pending = member ? or(
    and(inArray(tickets.status, ['approved', 'in_progress']), eq(tickets.assigneeId, actor.id)),
    and(eq(tickets.status, 'draft'), eq(tickets.reporterId, actor.id), sql`(${latestAction}) = 'return'`),
  ) : and(inArray(tickets.status, ['submitted', 'in_review']), ne(tickets.reporterId, actor.id))

  const rows = await db.select({
    ticketId: tickets.id, title: tickets.title, status: tickets.status, priority: tickets.priority,
    projectKey: projects.key, updatedAt: tickets.updatedAt, reporterId: tickets.reporterId,
  }).from(tickets).innerJoin(projects, eq(tickets.projectId, projects.id)).where(and(scope, pending))
    .orderBy(desc(tickets.updatedAt), desc(tickets.id)).limit(10)

  return rows.filter(({ reporterId }) => member || can(actor, 'ticket:review', { reporter: { id: reporterId } }))
    .map(({ reporterId: _reporter, updatedAt, ...item }) => ({ ...item, updatedAt: updatedAt.toISOString() }))
}

async function approvalRatio(db: Database, scope: SQL | undefined): Promise<DashboardSummary['approvalRatio']> {
  const decisions = await db.select({ action: ticketTransitions.action, count: count() })
    .from(ticketTransitions).innerJoin(tickets, eq(ticketTransitions.ticketId, tickets.id))
    .where(and(scope, inArray(ticketTransitions.action, ['approve', 'reject'])))
    .groupBy(ticketTransitions.action)
  const approved = decisions.find(({ action }) => action === 'approve')?.count ?? 0
  const rejected = decisions.find(({ action }) => action === 'reject')?.count ?? 0
  const total = approved + rejected
  return { approved, rejected, approvalRate: total === 0 ? null : approved / total }
}

async function recentActivity(db: Database, actor: Actor): Promise<DashboardSummary['recentActivity']> {
  if (can(actor, 'audit:read')) {
    const rows = await db.select({
      id: auditLogs.id, occurredAt: auditLogs.occurredAt, action: auditLogs.action, actorName: auditLogs.actorName,
      targetType: auditLogs.targetType, targetId: auditLogs.targetId, targetLabel: auditLogs.targetLabel,
      commentTicketId: sql<string | null>`${auditLogs.details} ->> 'ticketId'`,
    }).from(auditLogs).orderBy(desc(auditLogs.occurredAt), desc(auditLogs.id)).limit(10)
    return rows.map((row) => ({
      id: row.id, action: row.action, occurredAt: row.occurredAt.toISOString(),
      summary: `${row.actorName ?? '系統'}｜${AUDIT_ACTION_LABELS[row.action]}「${clipText(row.targetLabel, 100)}」`,
      ticketId: row.targetType === 'ticket'
        ? row.targetId
        : row.targetType === 'comment' ? idSchema.safeParse(row.commentTicketId).data ?? null : null,
    }))
  }

  const rows = await db.select({
    id: notifications.id, action: notifications.eventType, occurredAt: notifications.createdAt,
    summary: notifications.title, ticketId: notifications.ticketId,
  }).from(notifications).where(eq(notifications.recipientId, actor.id))
    .orderBy(desc(notifications.createdAt), desc(notifications.id)).limit(10)
  return rows.map(({ occurredAt, ...activity }) => ({ ...activity, occurredAt: occurredAt.toISOString() }))
}

export function getDashboardSummary(db: Database, actor: Actor): Promise<DashboardSummary> {
  const scope = actor.role === 'member'
    ? or(eq(tickets.reporterId, actor.id), eq(tickets.assigneeId, actor.id))
    : undefined

  return db.transaction(async (tx) => ({
    generatedAt: new Date().toISOString(),
    ...await ticketProgress(tx, scope),
    pendingItems: await pendingItems(tx, actor, scope),
    approvalRatio: await approvalRatio(tx, scope),
    recentActivity: await recentActivity(tx, actor),
  }), { isolationLevel: 'repeatable read', accessMode: 'read only' })
}
