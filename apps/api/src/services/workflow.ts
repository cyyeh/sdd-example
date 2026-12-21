import { canTransitionFrom, TICKET_STATUS_LABELS, TRANSITION_LABELS, TRANSITIONS } from '@sdd/shared'
import type { TicketTransitionDTO, TransitionAction, TransitionResult } from '@sdd/shared'
import { asc, eq, sql } from 'drizzle-orm'
import type { Database } from '../db/client.js'
import { tickets, ticketTransitions, users } from '../db/schema.js'
import { assertPermission } from '../plugins/auth.js'
import { ApiError } from '../plugins/errors.js'
import { recordAudit } from './audit.js'
import type { AuditActor } from './audit.js'
import { notifyEvent, TRANSITION_NOTIFICATION_EVENTS } from './notifications.js'
import { getTicket, lockTicket, ticketOwnership } from './tickets.js'

function toDTO(
  { actorId, actorRole, createdAt, ...row }: typeof ticketTransitions.$inferSelect,
  name: string,
): TicketTransitionDTO {
  return { ...row, actor: { id: actorId, name, role: actorRole }, createdAt: createdAt.toISOString() }
}

export async function listTransitions(db: Database, id: string) {
  const rows = await db.select({ transition: ticketTransitions, actorName: users.name })
    .from(ticketTransitions).innerJoin(users, eq(users.id, ticketTransitions.actorId))
    .where(eq(ticketTransitions.ticketId, id)).orderBy(asc(ticketTransitions.createdAt), asc(ticketTransitions.id))
  return rows.map(({ transition, actorName }) => toDTO(transition, actorName))
}

export function transitionTicket(
  db: Database, id: string, actor: AuditActor, action: TransitionAction, reason?: string,
): Promise<TransitionResult> {
  const rule = TRANSITIONS[action]
  return db.transaction(async (tx) => {
    const ticket = await lockTicket(tx, id)
    assertPermission(actor, rule.permission, ticketOwnership(ticket))
    if (!canTransitionFrom(action, ticket.status)) {
      throw new ApiError('INVALID_TRANSITION', undefined, [{
        path: 'status', message: `「${TICKET_STATUS_LABELS[ticket.status]}」狀態無法執行「${TRANSITION_LABELS[action]}」`,
      }])
    }
    if (action === 'start_work' && !ticket.assigneeId) {
      throw new ApiError('INVALID_TRANSITION', undefined, [{ path: 'assigneeId', message: '開始處理前請先指派負責人' }])
    }
    await tx.update(tickets).set({ status: rule.to, updatedAt: sql`clock_timestamp()` }).where(eq(tickets.id, id))
    const [transition] = await tx.insert(ticketTransitions).values({
      ticketId: id, action, fromStatus: ticket.status, toStatus: rule.to,
      actorId: actor.id, actorRole: actor.role, reason,
    }).returning()
    await recordAudit(tx, actor, {
      action: 'ticket.transition', targetType: 'ticket', targetId: id, targetLabel: ticket.title,
      projectId: ticket.projectId, fromStatus: ticket.status, toStatus: rule.to, reason,
      details: { transition: action, transitionId: transition.id },
    })
    await notifyEvent(tx, { eventType: TRANSITION_NOTIFICATION_EVENTS[action], actor, ticket, reason })
    return { ticket: await getTicket(tx, id), transition: toDTO(transition, actor.name) }
  })
}
