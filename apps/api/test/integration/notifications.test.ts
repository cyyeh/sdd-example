import { NOTIFICATION_CHANNELS } from '@sdd/shared'
import type { NotificationDeliveryDTO, NotificationDTO, NotificationEventType, Page, TicketStatus, TransitionAction } from '@sdd/shared'
import { eq, inArray, sql } from 'drizzle-orm'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { auditLogs, notificationDeliveries, notifications, ticketComments, tickets, ticketTransitions, users } from '../../src/db/schema.js'
import { seedProjects, seedUsers } from '../../src/db/seed-data.js'
import { login, makeApp, missingId } from '../helpers/app.js'

let f: Awaited<ReturnType<typeof makeApp>>
let actors: Awaited<ReturnType<typeof login>>[]
const [admin, manager, member, member2, viewer] = seedUsers

beforeAll(async () => {
  f = await makeApp()
  actors = await Promise.all(seedUsers.map(({ email }) => login(f.app, email)))
})
afterAll(async () => { await f?.close() })

async function makeTicket(overrides: Partial<typeof tickets.$inferInsert> = {}) {
  const [ticket] = await f.db.insert(tickets).values({
    projectId: seedProjects[0].id, title: '通知情境測試', reporterId: member.id, assigneeId: member2.id, ...overrides,
  }).returning()
  return ticket
}

const transitions: {
  action: TransitionAction; status: TicketStatus; actorIndex: number
  eventType: NotificationEventType; recipients: string[]; reason?: string
}[] = [
  { action: 'submit', status: 'draft', actorIndex: 2, eventType: 'ticket.submitted', recipients: [admin.id, manager.id] },
  { action: 'start_review', status: 'submitted', actorIndex: 1, eventType: 'ticket.review_started', recipients: [member.id] },
  { action: 'approve', status: 'in_review', actorIndex: 1, eventType: 'ticket.approved', recipients: [member.id, member2.id] },
  { action: 'reject', status: 'in_review', actorIndex: 1, eventType: 'ticket.rejected', recipients: [member.id], reason: '預算不足' },
  { action: 'return', status: 'in_review', actorIndex: 1, eventType: 'ticket.returned', recipients: [member.id], reason: '請補上報價單' },
  { action: 'start_work', status: 'approved', actorIndex: 3, eventType: 'ticket.work_started', recipients: [member.id] },
  { action: 'complete', status: 'in_progress', actorIndex: 3, eventType: 'ticket.completed', recipients: [member.id] },
]

it.each(transitions)('$action 寫入正確收件人與三個本機通道', async ({ action, status, actorIndex, eventType, recipients, reason }) => {
  const ticket = await makeTicket({ status })
  const actor = actors[actorIndex]
  const fetch = vi.spyOn(globalThis, 'fetch')
  try {
    const response = await f.app.inject({
      method: 'POST', url: `/api/tickets/${ticket.id}/transitions/${action}`,
      headers: actor.header, payload: reason ? { reason } : {},
    })
    expect(response.statusCode, response.body).toBe(200)
    expect(fetch).not.toHaveBeenCalled()
    const rows = await f.db.select().from(notifications).where(eq(notifications.ticketId, ticket.id))
    expect(rows.map(({ recipientId }) => recipientId).sort()).toEqual([...recipients].sort())
    for (const row of rows) {
      expect(row).toMatchObject({ eventType, actorId: actor.user.id, projectId: ticket.projectId, readAt: null })
      expect(row.title).toContain(ticket.title)
      if (reason) expect(row.body).toContain(reason)
      const deliveries = await f.db.select().from(notificationDeliveries).where(eq(notificationDeliveries.notificationId, row.id))
      expect(deliveries).toHaveLength(3)
      expect(deliveries.map(({ channel }) => channel)).toEqual(expect.arrayContaining([...NOTIFICATION_CHANNELS]))
      for (const delivery of deliveries) {
        expect(delivery).toMatchObject({ status: 'simulated_sent', provider: 'local-simulator', error: null })
        const email = seedUsers.find(({ id }) => id === row.recipientId)?.email
        const addresses = { in_app: `in_app:${row.recipientId}`, email, sms: `sms:demo:${row.recipientId}` }
        expect(delivery.recipientAddress).toBe(addresses[delivery.channel])
      }
    }
  } finally {
    fetch.mockRestore()
  }
})

it('管理員代他人送審時排除建立者與操作者，涵蓋所有其他審批角色', async () => {
  const [other] = await f.db.insert(users).values({
    name: '另一位主管', email: 'notification-test@example.com', passwordHash: 'fixture', role: 'manager',
  }).returning()
  try {
    const ticket = await makeTicket({ reporterId: manager.id })
    const response = await f.app.inject({
      method: 'POST', url: `/api/tickets/${ticket.id}/transitions/submit`, headers: actors[0].header,
    })
    expect(response.statusCode, response.body).toBe(200)
    expect(await f.db.select({ recipientId: notifications.recipientId }).from(notifications)
      .where(eq(notifications.ticketId, ticket.id))).toEqual([{ recipientId: other.id }])
  } finally {
    await f.db.delete(users).where(eq(users.id, other.id))
  }
})

it('指派變更只通知新的負責人，重送相同值、取消與自我指派皆略過', async () => {
  const ticket = await makeTicket({ assigneeId: null })
  for (const assigneeId of [member.id, member.id, null, manager.id]) {
    const response = await f.app.inject({
      method: 'PATCH', url: `/api/tickets/${ticket.id}`, headers: actors[1].header, payload: { assigneeId },
    })
    expect(response.statusCode, response.body).toBe(200)
  }
  const rows = await f.db.select().from(notifications).where(eq(notifications.ticketId, ticket.id))
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ eventType: 'ticket.assigned', recipientId: member.id })
})

it('評論通知建立者及負責人，兩者相同時去重且作者不收自己的通知', async () => {
  const ticket = await makeTicket({ assigneeId: admin.id })
  const selfAssigned = await makeTicket({ assigneeId: member.id })
  for (const [id, actorIndex] of [[ticket.id, 3], [selfAssigned.id, 2], [selfAssigned.id, 3]] as const) {
    const response = await f.app.inject({
      method: 'POST', url: `/api/tickets/${id}/comments`, headers: actors[actorIndex].header, payload: { body: '補充說明' },
    })
    expect(response.statusCode, response.body).toBe(201)
  }
  const rows = await f.db.select().from(notifications).where(inArray(notifications.ticketId, [ticket.id, selfAssigned.id]))
  expect(rows).toHaveLength(3)
  expect(rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ ticketId: ticket.id, recipientId: admin.id, eventType: 'ticket.commented' }),
    expect.objectContaining({ ticketId: ticket.id, recipientId: member.id, eventType: 'ticket.commented' }),
    expect.objectContaining({ ticketId: selfAssigned.id, recipientId: member.id, eventType: 'ticket.commented', actorId: member2.id }),
  ]))
  // 工單連結可在工單刪除後保留於歷史通知。
  await f.db.delete(tickets).where(eq(tickets.id, ticket.id))
  expect(await f.db.$count(notifications, eq(notifications.ticketId, ticket.id))).toBe(2)
})

it.each(['notifications', 'notification_deliveries'] as const)('%s 寫入失敗時回滾送審、審批歷程與稽核', async (table) => {
  const ticket = await makeTicket()
  const counts = () => Promise.all([notifications, notificationDeliveries, ticketTransitions, auditLogs]
    .map((relation) => f.db.$count(relation)))
  const before = await counts()
  await f.db.execute(sql`alter table ${sql.identifier(table)} add constraint reject_test_write check (false) not valid`)
  try {
    const response = await f.app.inject({
      method: 'POST', url: `/api/tickets/${ticket.id}/transitions/submit`, headers: actors[2].header,
    })
    expect(response.statusCode, response.body).toBe(500)
    expect(response.json().error.code).toBe('INTERNAL_ERROR')
    expect(await f.db.select().from(tickets).where(eq(tickets.id, ticket.id))).toEqual([ticket])
    expect(await counts()).toEqual(before)
  } finally {
    await f.db.execute(sql`alter table ${sql.identifier(table)} drop constraint reject_test_write`)
  }
})

it('投遞失敗時一併回滾評論與指派事件', async () => {
  const ticket = await makeTicket()
  const counts = () => Promise.all([notifications, notificationDeliveries, ticketComments, auditLogs]
    .map((relation) => f.db.$count(relation)))
  const before = await counts()
  await f.db.execute(sql`alter table notification_deliveries add constraint reject_test_write check (false) not valid`)
  try {
    const route = `/api/tickets/${ticket.id}`
    const patch = await f.app.inject({
      method: 'PATCH', url: route, headers: actors[1].header, payload: { assigneeId: admin.id },
    })
    expect(patch.statusCode, patch.body).toBe(500)
    const comment = await f.app.inject({
      method: 'POST', url: `${route}/comments`, headers: actors[1].header, payload: { body: '補充說明' },
    })
    expect(comment.statusCode, comment.body).toBe(500)
    expect(await f.db.select().from(tickets).where(eq(tickets.id, ticket.id))).toEqual([ticket])
    expect(await counts()).toEqual(before)
  } finally {
    await f.db.execute(sql`alter table notification_deliveries drop constraint reject_test_write`)
  }
})

it('列表依時間及 ID 排序並分頁，只列出本人；已讀操作並行仍保留首次時間', async () => {
  const header = actors[4].header
  const get = (url: string) => f.app.inject({ url, headers: header })
  const createdAt = new Date('2030-12-21T08:00:00Z')
  const fixtures = await f.db.insert(notifications).values([1, 2, 3].map((i) => ({
    recipientId: viewer.id, title: `已讀測試 ${i}`, body: '通知', eventType: 'ticket.commented' as const,
    createdAt, readAt: i === 1 ? createdAt : null,
  }))).returning()
  const unreadCount = async () => (await get('/api/notifications/unread-count')).json<{ count: number }>().count
  const base = await unreadCount()
  const page = await get('/api/notifications?unreadOnly=true&page=2&pageSize=1')
  expect(page.statusCode, page.body).toBe(200)
  const { items, total, page: number, pageSize } = page.json<Page<NotificationDTO>>()
  expect({ total, number, pageSize }).toEqual({ total: base, number: 2, pageSize: 1 })
  const ids = fixtures.filter((row) => row.readAt === null).map(({ id }) => id).sort().reverse()
  expect(items).toMatchObject([{ id: ids[1], recipientId: viewer.id, readAt: null }])
  const all = await get('/api/notifications?unreadOnly=false')
  expect(all.json<Page<NotificationDTO>>().items.every(({ recipientId }) => recipientId === viewer.id)).toBe(true)
  expect(all.json<Page<NotificationDTO>>().total).toBe(base + 1)
  expect((await get('/api/notifications?pageSize=101')).statusCode).toBe(400)

  const mark = (id: string) => f.app.inject({ method: 'PATCH', url: `/api/notifications/${id}/read`, headers: header })
  const [marked, concurrent] = await Promise.all([mark(ids[0]), mark(ids[0])])
  expect(marked.statusCode, marked.body).toBe(200)
  expect(concurrent.statusCode, concurrent.body).toBe(200)
  expect(marked.json().readAt).toEqual(expect.any(String))
  expect(concurrent.json()).toEqual(marked.json())
  expect(await unreadCount()).toBe(base - 1)

  const [foreign] = await f.db.select().from(notifications).where(eq(notifications.recipientId, manager.id)).limit(1)
  for (const id of [foreign.id, missingId, 'bad-id']) {
    const response = await mark(id)
    expect(response.statusCode).toBe(404)
    expect(response.json().error.code).toBe('NOT_FOUND')
  }
  expect(await f.db.select().from(notifications).where(eq(notifications.id, foreign.id))).toEqual([foreign])

  const markAll = () => f.app.inject({ method: 'POST', url: '/api/notifications/read-all', headers: header })
  expect((await markAll()).json()).toEqual({ updated: base - 1 })
  expect((await markAll()).json()).toEqual({ updated: 0 })
  expect(await unreadCount()).toBe(0)
  expect((await mark(ids[0])).json()).toEqual(marked.json())
  expect((await mark(fixtures[0].id)).json().readAt).toBe(createdAt.toISOString())
})

it('模擬投遞依通知、通道、狀態與半開區間篩選，並驗證錯誤順序', async () => {
  const [delivery] = await f.db.select().from(notificationDeliveries)
    .where(eq(notificationDeliveries.channel, 'in_app')).orderBy(notificationDeliveries.createdAt).limit(1)
  const time = delivery.createdAt.toISOString()
  const headers = actors[1].header
  const url = '/api/notification-deliveries'
  const filter = `notificationId=${delivery.notificationId}&channel=in_app&status=simulated_sent`
  const inclusive = await f.app.inject({ url: `${url}?${filter}&from=${time}`, headers })
  expect(inclusive.statusCode, inclusive.body).toBe(200)
  expect(inclusive.json<Page<NotificationDeliveryDTO>>().items).toMatchObject([{ id: delivery.id, channel: 'in_app' }])
  const exclusive = await f.app.inject({ url: `${url}?${filter}&to=${time}`, headers })
  expect(exclusive.json<Page<NotificationDeliveryDTO>>().total).toBe(0)
  const invalid = `${url}?channel=push`
  for (const [header, status] of [[headers, 400], [actors[2].header, 403], [undefined, 401]] as const) {
    expect((await f.app.inject({ url: invalid, headers: header })).statusCode).toBe(status)
  }
})
