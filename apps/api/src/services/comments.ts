import type { CommentDTO } from '@sdd/shared'
import { asc, eq } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import type { Database } from '../db/client.js'
import { ticketComments, tickets, users } from '../db/schema.js'
import { assertPermission } from '../plugins/auth.js'
import { clipText, recordAudit } from './audit.js'
import type { AuditActor } from './audit.js'
import { notifyEvent } from './notifications.js'
import { ApiError, hasConstraint, required } from '../plugins/errors.js'

function selectComments(db: Database, where: SQL) {
  return db.select({
    id: ticketComments.id, ticketId: ticketComments.ticketId, body: ticketComments.body,
    createdAt: ticketComments.createdAt, author: { id: users.id, name: users.name },
  }).from(ticketComments).innerJoin(users, eq(users.id, ticketComments.authorId)).where(where)
}

type CommentRow = Awaited<ReturnType<typeof selectComments>>[number]
const toDTO = (row: CommentRow): CommentDTO => ({ ...row, createdAt: row.createdAt.toISOString() })

export async function loadComment(db: Database, id: string) {
  const [row] = await db.select({ authorId: ticketComments.authorId })
    .from(ticketComments).where(eq(ticketComments.id, id))
  return row && { author: { id: row.authorId } }
}

export async function listComments(db: Database, ticketId: string) {
  const rows = await selectComments(db, eq(ticketComments.ticketId, ticketId))
    .orderBy(asc(ticketComments.createdAt), asc(ticketComments.id))
  return rows.map(toDTO)
}

export async function createComment(db: Database, ticketId: string, actor: AuditActor, body: string) {
  try {
    return await db.transaction(async (tx) => {
      const [comment] = await tx.insert(ticketComments).values({ ticketId, authorId: actor.id, body }).returning({ id: ticketComments.id })
      const [row] = await selectComments(tx, eq(ticketComments.id, comment.id))
      const [ticketRow] = await tx.select({
        id: tickets.id, projectId: tickets.projectId, title: tickets.title,
        reporterId: tickets.reporterId, assigneeId: tickets.assigneeId,
      }).from(tickets).where(eq(tickets.id, ticketId))
      const ticket = required(ticketRow)
      await recordAudit(tx, actor, {
        action: 'comment.create', targetType: 'comment', targetId: comment.id, targetLabel: clipText(body, 50),
        projectId: ticket.projectId, details: { ticketId },
      })
      await notifyEvent(tx, { eventType: 'ticket.commented', actor, ticket })
      return toDTO(required(row))
    })
  } catch (error) {
    if (hasConstraint(error, 'ticket_comments_ticket_id_tickets_id_fk')) throw new ApiError('NOT_FOUND')
    throw error
  }
}

export async function deleteComment(db: Database, id: string, actor: AuditActor) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select({
      authorId: ticketComments.authorId, body: ticketComments.body, ticketId: tickets.id, projectId: tickets.projectId,
    }).from(ticketComments).innerJoin(tickets, eq(ticketComments.ticketId, tickets.id)).where(eq(ticketComments.id, id))
    const comment = required(row)
    assertPermission(actor, 'comment:delete', { author: { id: comment.authorId } })
    const [deleted] = await tx.delete(ticketComments).where(eq(ticketComments.id, id)).returning({ id: ticketComments.id })
    required(deleted)
    await recordAudit(tx, actor, {
      action: 'comment.delete', targetType: 'comment', targetId: id, targetLabel: clipText(comment.body, 50),
      projectId: comment.projectId, details: { ticketId: comment.ticketId },
    })
  })
}
