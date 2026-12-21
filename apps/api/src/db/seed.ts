import { inArray } from 'drizzle-orm'
import { hashPassword } from '../lib/scrypt.js'
import type { Database } from './client.js'
import { auditLogs, notificationDeliveries, notifications, projects, ticketComments, tickets, ticketTransitions, users } from './schema.js'
import {
  DEMO_PASSWORD, seedAuditLogs, seedComments, seedDeliveries, seedNotifications, seedProjects, seedTickets, seedTransitions, seedUsers,
} from './seed-data.js'

function resolveSeedId(ids: Map<string, string>, id: string): string {
  const resolved = ids.get(id)
  if (!resolved) throw new Error('找不到種子資料的關聯紀錄')
  return resolved
}

export async function seed(db: Database) {
  await db.transaction(async (tx) => {
    const existing = await tx.select({ email: users.email }).from(users)
      .where(inArray(users.email, seedUsers.map(({ email }) => email)))
    const existingEmails = new Set(existing.map(({ email }) => email))
    const missing = seedUsers.filter(({ email }) => !existingEmails.has(email))
    if (missing.length) {
      const rows = await Promise.all(missing.map(async (user) => ({
        ...user, passwordHash: await hashPassword(DEMO_PASSWORD),
      })))
      await tx.insert(users).values(rows).onConflictDoNothing({ target: users.email })
    }

    const userRows = await tx.select({ id: users.id, email: users.email }).from(users)
      .where(inArray(users.email, seedUsers.map(({ email }) => email)))
    const usersByEmail = new Map(userRows.map((user) => [user.email, user.id]))
    const userIds = new Map(seedUsers.map((user) => [user.id, resolveSeedId(usersByEmail, user.email)]))
    await tx.insert(projects).values(seedProjects.map((project) => ({
      ...project, ownerId: resolveSeedId(userIds, project.ownerId),
    }))).onConflictDoNothing({ target: projects.key })

    const projectRows = await tx.select({ id: projects.id, key: projects.key }).from(projects)
      .where(inArray(projects.key, seedProjects.map(({ key }) => key)))
    const projectsByKey = new Map(projectRows.map((project) => [project.key, project.id]))
    const projectIds = new Map(seedProjects.map((project) => [project.id, resolveSeedId(projectsByKey, project.key)]))
    await tx.insert(tickets).values(seedTickets.map((ticket) => ({
      ...ticket,
      projectId: resolveSeedId(projectIds, ticket.projectId),
      reporterId: resolveSeedId(userIds, ticket.reporterId),
      assigneeId: ticket.assigneeId ? resolveSeedId(userIds, ticket.assigneeId) : null,
    }))).onConflictDoNothing({ target: tickets.id })

    await tx.insert(ticketComments).values(seedComments.map((comment) => ({
      ...comment, authorId: resolveSeedId(userIds, comment.authorId),
    }))).onConflictDoNothing({ target: ticketComments.id })

    await tx.insert(ticketTransitions).values(seedTransitions.map((transition) => ({
      ...transition, actorId: resolveSeedId(userIds, transition.actorId),
    }))).onConflictDoNothing({ target: ticketTransitions.id })

    await tx.insert(auditLogs).values(seedAuditLogs.map((entry) => {
      const actorId = entry.actorId ? resolveSeedId(userIds, entry.actorId) : null
      return {
        ...entry, actorId,
        targetId: entry.targetType === 'user' ? actorId : entry.targetId,
        projectId: entry.projectId ? resolveSeedId(projectIds, entry.projectId) : null,
      }
    })).onConflictDoNothing({ target: auditLogs.id })

    await tx.insert(notifications).values(seedNotifications.map((entry) => ({
      ...entry,
      recipientId: resolveSeedId(userIds, entry.recipientId),
      actorId: resolveSeedId(userIds, entry.actorId),
      projectId: resolveSeedId(projectIds, entry.projectId),
    }))).onConflictDoNothing({ target: notifications.id })

    const recipients = new Map(seedUsers.map(({ id, email }) => [id, { id: resolveSeedId(userIds, id), email }]))
    await tx.insert(notificationDeliveries).values(seedDeliveries(recipients))
      .onConflictDoNothing({ target: notificationDeliveries.id })
  })
}
