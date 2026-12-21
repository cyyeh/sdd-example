import { idSchema, NOTIFICATION_CHANNELS, NOTIFICATION_EVENT_LABELS } from '@sdd/shared'
import type {
  NotificationDeliveryDTO, NotificationDeliveryQuery, NotificationDTO, NotificationEventType,
  NotificationQuery, Page, TransitionAction, UserSummary,
} from '@sdd/shared'
import { and, desc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm'
import type { Database } from '../db/client.js'
import { notificationDeliveries, notifications, users } from '../db/schema.js'
import { assertPermission } from '../plugins/auth.js'
import { ApiError, required } from '../plugins/errors.js'
import { clipText } from './audit.js'

export const TRANSITION_NOTIFICATION_EVENTS = {
  submit: 'ticket.submitted',
  start_review: 'ticket.review_started',
  approve: 'ticket.approved',
  reject: 'ticket.rejected',
  return: 'ticket.returned',
  start_work: 'ticket.work_started',
  complete: 'ticket.completed',
} as const satisfies Record<TransitionAction, NotificationEventType>

type NotificationTicket = {
  id: string
  projectId: string
  title: string
  reporterId: string
  assigneeId?: string | null
}
type NotificationActor = { id: string; name: string }
type Event = {
  eventType: NotificationEventType
  actor: NotificationActor
  ticket: NotificationTicket
  reason?: string | null
}

export function resolveRecipients(
  eventType: NotificationEventType, actorId: string, ticket: Pick<NotificationTicket, 'reporterId' | 'assigneeId'>,
  reviewerIds: readonly string[] = [],
): Set<string> {
  const { reporterId, assigneeId } = ticket
  let candidates: readonly (string | null | undefined)[]
  switch (eventType) {
    case 'ticket.submitted':
      candidates = reviewerIds.filter((id) => id !== reporterId)
      break
    case 'ticket.approved':
    case 'ticket.commented':
      candidates = [reporterId, assigneeId]
      break
    case 'ticket.assigned':
      candidates = [assigneeId]
      break
    default:
      candidates = [reporterId]
  }
  return new Set(candidates.filter((id): id is string => Boolean(id) && id !== actorId))
}

export function notificationValues({ eventType, actor, ticket, reason }: Event, recipientId: string) {
  const label = NOTIFICATION_EVENT_LABELS[eventType]
  return {
    recipientId, eventType, actorId: actor.id, ticketId: ticket.id, projectId: ticket.projectId,
    title: clipText(`${label}｜${ticket.title}`, 200),
    body: `「${ticket.title}」：${label}。操作人：${actor.name}。${reason ? `原因：${clipText(reason, 200)}` : ''}`,
  }
}

export function simulatedDeliveries(notificationId: string, recipient: { id: string; email: string }) {
  const addresses = { in_app: `in_app:${recipient.id}`, email: recipient.email, sms: `sms:demo:${recipient.id}` }
  return NOTIFICATION_CHANNELS.map((channel) => ({
    notificationId, channel, status: 'simulated_sent' as const, provider: 'local-simulator' as const,
    recipientAddress: addresses[channel], error: null,
  }))
}

export async function notifyEvent(tx: Database, event: Event) {
  const { eventType, actor, ticket } = event
  const recipientFields = { id: users.id, email: users.email }
  const recipientRows = tx.select(recipientFields).from(users)
  let recipients: { id: string; email: string }[]
  if (eventType === 'ticket.submitted') {
    const reviewers = await recipientRows.where(inArray(users.role, ['admin', 'manager']))
    const ids = resolveRecipients(eventType, actor.id, ticket, reviewers.map(({ id }) => id))
    recipients = reviewers.filter(({ id }) => ids.has(id))
  } else {
    const ids = resolveRecipients(eventType, actor.id, ticket)
    if (ids.size === 0) return
    recipients = await recipientRows.where(inArray(users.id, [...ids]))
  }
  if (recipients.length === 0) return

  const inserted = await tx.insert(notifications).values(recipients.map(({ id }) => notificationValues(event, id)))
    .returning({ id: notifications.id, recipientId: notifications.recipientId })
  const byId = new Map(recipients.map((recipient) => [recipient.id, recipient]))
  await tx.insert(notificationDeliveries).values(inserted.flatMap(({ id, recipientId }) =>
    simulatedDeliveries(id, required(byId.get(recipientId)))))
}

function toDTO(row: typeof notifications.$inferSelect): NotificationDTO {
  return { ...row, createdAt: row.createdAt.toISOString(), readAt: row.readAt?.toISOString() ?? null }
}

function unreadByRecipient(recipientId: string) {
  return and(eq(notifications.recipientId, recipientId), isNull(notifications.readAt))
}

export function listNotifications(
  db: Database, recipientId: string, { page, pageSize, unreadOnly }: NotificationQuery,
): Promise<Page<NotificationDTO>> {
  const where = unreadOnly ? unreadByRecipient(recipientId) : eq(notifications.recipientId, recipientId)
  return db.transaction(async (tx) => {
    const total = await tx.$count(notifications, where)
    const offset = (page - 1) * pageSize
    const rows = offset >= total ? [] : await tx.select().from(notifications).where(where)
      .orderBy(desc(notifications.createdAt), desc(notifications.id)).limit(pageSize).offset(offset)
    return { items: rows.map(toDTO), total, page, pageSize }
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' })
}

export async function unreadNotificationCount(db: Database, recipientId: string) {
  return { count: await db.$count(notifications, unreadByRecipient(recipientId)) }
}

export async function markNotificationRead(db: Database, user: UserSummary, id: string): Promise<NotificationDTO> {
  if (!idSchema.safeParse(id).success) throw new ApiError('NOT_FOUND')
  const where = and(eq(notifications.id, id), eq(notifications.recipientId, user.id))
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(notifications).where(where).for('update')
    const owned = required(row)
    assertPermission(user, 'notification:mark_read', { recipient: { id: owned.recipientId } })
    if (owned.readAt) return toDTO(owned)

    const [updated] = await tx.update(notifications).set({ readAt: sql`clock_timestamp()` }).where(where).returning()
    return toDTO(updated)
  })
}

export async function markAllNotificationsRead(db: Database, recipientId: string) {
  const updated = await db.update(notifications).set({ readAt: sql`statement_timestamp()` })
    .where(unreadByRecipient(recipientId)).returning({ id: notifications.id })
  return { updated: updated.length }
}

export function listNotificationDeliveries(
  db: Database, { page, pageSize, notificationId, channel, status, from, to }: NotificationDeliveryQuery,
): Promise<Page<NotificationDeliveryDTO>> {
  const where = and(
    notificationId ? eq(notificationDeliveries.notificationId, notificationId) : undefined,
    channel ? eq(notificationDeliveries.channel, channel) : undefined,
    status ? eq(notificationDeliveries.status, status) : undefined,
    from ? gte(notificationDeliveries.createdAt, new Date(from)) : undefined,
    to ? lt(notificationDeliveries.createdAt, new Date(to)) : undefined,
  )
  return db.transaction(async (tx) => {
    const total = await tx.$count(notificationDeliveries, where)
    const offset = (page - 1) * pageSize
    const rows = offset >= total ? [] : await tx.select().from(notificationDeliveries).where(where)
      .orderBy(desc(notificationDeliveries.createdAt), desc(notificationDeliveries.id)).limit(pageSize).offset(offset)
    return { items: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })), total, page, pageSize }
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' })
}
