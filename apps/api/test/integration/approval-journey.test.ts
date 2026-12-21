import { NOTIFICATION_CHANNELS } from '@sdd/shared'
import type {
  AuditLogDTO, DashboardSummary, NotificationDeliveryDTO, NotificationDTO, Page,
  TicketDTO, TicketStatus, TicketTransitionDTO, TransitionAction, TransitionResult,
} from '@sdd/shared'
import type { InjectOptions } from 'fastify'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { seedProjects, seedUsers } from '../../src/db/seed-data.js'
import { login, makeApp } from '../helpers/app.js'

type Actor = Awaited<ReturnType<typeof login>>
let fixture: Awaited<ReturnType<typeof makeApp>>

beforeAll(async () => { fixture = await makeApp() })
afterAll(async () => { await fixture?.close() })

async function request<T>(actor: Actor, options: InjectOptions, status = 200) {
  const response = await fixture.app.inject({ ...options, headers: actor.header })
  expect(response.statusCode, response.body).toBe(status)
  return response.json<T>()
}

const summary = (actor: Actor) => request<DashboardSummary>(actor, { url: '/api/dashboard/summary' })
const inbox = (actor: Actor) => request<Page<NotificationDTO>>(actor, { url: '/api/notifications?unreadOnly=true' })
const countStatus = (dashboard: DashboardSummary, status: TicketStatus) =>
  dashboard.statusDistribution.find((item) => item.status === status)?.count

it('申請經退回補件、重新送審、核准至完成，稽核、通知及儀表板同步反映結果', async () => {
  const [admin, manager, member] = await Promise.all(
    seedUsers.slice(0, 3).map(({ email }) => login(fixture.app, email)),
  )
  const [adminBefore, memberBefore] = await Promise.all([summary(admin), summary(member)])
  const projectId = seedProjects[0].id
  const { ticket } = await request<{ ticket: TicketDTO }>(member, {
    method: 'POST', url: '/api/tickets', payload: { projectId, title: '採購設備申請', type: 'request' },
  }, 201)
  expect(ticket).toMatchObject({ status: 'draft', reporter: { id: member.user.id } })
  const ticketUrl = `/api/tickets/${ticket.id}`

  const transitions: TicketTransitionDTO[] = []
  async function transition(actor: Actor, action: TransitionAction, status: TicketStatus, reason?: string) {
    const result = await request<TransitionResult>(actor, {
      method: 'POST', url: `${ticketUrl}/transitions/${action}`, payload: reason ? { reason } : {},
    })
    expect(result).toMatchObject({ ticket: { status }, transition: { action, toStatus: status } })
    transitions.push(result.transition)
  }

  await transition(member, 'submit', 'submitted')
  expect((await summary(manager)).pendingItems).toContainEqual(expect.objectContaining({
    ticketId: ticket.id, status: 'submitted',
  }))
  expect((await inbox(manager)).items).toContainEqual(expect.objectContaining({
    ticketId: ticket.id, eventType: 'ticket.submitted', actorId: member.user.id,
  }))
  await transition(manager, 'start_review', 'in_review')
  const reason = '請補上設備報價單'
  await transition(manager, 'return', 'draft', reason)

  const returned = await summary(member)
  expect(returned.pendingItems).toContainEqual(expect.objectContaining({ ticketId: ticket.id, status: 'draft' }))
  expect(returned.approvalRatio).toEqual(memberBefore.approvalRatio)
  const notification = (await inbox(member)).items.find((item) =>
    item.ticketId === ticket.id && item.eventType === 'ticket.returned')
  expect(notification).toMatchObject({
    recipientId: member.user.id, actorId: manager.user.id, body: expect.stringContaining(reason),
  })
  expect(returned.recentActivity).toContainEqual(expect.objectContaining({
    id: notification!.id, ticketId: ticket.id, action: 'ticket.returned',
  }))
  const read = await request<NotificationDTO>(member, { method: 'PATCH', url: `/api/notifications/${notification!.id}/read` })
  expect(read.readAt).toEqual(expect.any(String))
  expect((await inbox(member)).items.map(({ id }) => id)).not.toContain(read.id)
  const deliveries = await request<Page<NotificationDeliveryDTO>>(admin, {
    url: `/api/notification-deliveries?notificationId=${read.id}`,
  })
  expect(deliveries.total).toBe(NOTIFICATION_CHANNELS.length)
  expect(deliveries.items.map(({ channel }) => channel).sort()).toEqual([...NOTIFICATION_CHANNELS].sort())
  for (const delivery of deliveries.items) {
    expect(delivery).toMatchObject({ notificationId: read.id, provider: 'local-simulator', status: 'simulated_sent' })
  }

  const description = '已補上報價單'
  const edited = await request<{ ticket: TicketDTO }>(member, {
    method: 'PATCH', url: ticketUrl, payload: { description },
  })
  expect(edited.ticket.description).toBe(description)
  await transition(member, 'submit', 'submitted')
  await transition(manager, 'start_review', 'in_review')
  await transition(manager, 'approve', 'approved')
  await request<{ ticket: TicketDTO }>(manager, {
    method: 'PATCH', url: ticketUrl, payload: { assigneeId: member.user.id },
  })
  await transition(member, 'start_work', 'in_progress')
  await transition(member, 'complete', 'done')
  expect((await inbox(member)).items).toContainEqual(expect.objectContaining({
    ticketId: ticket.id, eventType: 'ticket.approved', actorId: manager.user.id,
  }))

  const history = await request<{ items: TicketTransitionDTO[] }>(member, { url: `${ticketUrl}/transitions` })
  expect(history.items).toEqual(transitions)
  const audit = await request<Page<AuditLogDTO>>(admin, { url: `/api/audit-logs?targetId=${ticket.id}` })
  const auditTransitions = audit.items.filter(({ action }) => action === 'ticket.transition')
  expect(auditTransitions).toHaveLength(transitions.length)
  for (const { id, action, actor, fromStatus, toStatus, reason } of transitions) {
    expect(auditTransitions).toContainEqual(expect.objectContaining({
      projectId, targetId: ticket.id, actor, fromStatus, toStatus, reason,
      details: { transition: action, transitionId: id },
    }))
  }
  expect(audit.items).toContainEqual(expect.objectContaining({ action: 'ticket.create', targetId: ticket.id }))

  const [adminAfter, memberAfter] = await Promise.all([summary(admin), summary(member)])
  for (const [before, after] of [[adminBefore, adminAfter], [memberBefore, memberAfter]]) {
    expect(after.ticketTotal).toBe(before.ticketTotal + 1)
    expect(countStatus(after, 'done')).toBe(countStatus(before, 'done')! + 1)
    expect(countStatus(after, 'draft')).toBe(countStatus(before, 'draft'))
    const approved = before.approvalRatio.approved + 1
    const { rejected } = before.approvalRatio
    expect(after.approvalRatio).toEqual({ approved, rejected, approvalRate: approved / (approved + rejected) })
    expect(after.pendingItems.map(({ ticketId }) => ticketId)).not.toContain(ticket.id)
  }
  expect(adminAfter.recentActivity).toContainEqual(expect.objectContaining({
    ticketId: ticket.id, action: 'ticket.transition',
  }))
})
