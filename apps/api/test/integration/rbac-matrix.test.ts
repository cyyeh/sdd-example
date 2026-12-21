import type { TicketStatus, TransitionAction } from '@sdd/shared'
import { eq } from 'drizzle-orm'
import type { InjectOptions } from 'fastify'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { auditLogs, notificationDeliveries, notifications, projects, ticketComments, tickets, ticketTransitions, users } from '../../src/db/schema.js'
import { seedProjects, seedUsers } from '../../src/db/seed-data.js'
import { login, makeApp, missingId } from '../helpers/app.js'

let f: Awaited<ReturnType<typeof makeApp>>
let actors: (Awaited<ReturnType<typeof login>> | undefined)[]
const names = ['admin', 'manager', 'member', 'member2', 'viewer', '未登入']

beforeAll(async () => {
  f = await makeApp()
  actors = [...await Promise.all(seedUsers.map(({ email }) => login(f.app, email))), undefined]
})
afterAll(async () => { await f?.close() })

const actions = [
  { name: '建立專案', method: 'POST', path: '/api/projects', body: { key: 'NEW', name: '新專案' }, status: [201, 201, 403, 403, 403, 401] },
  { name: '編輯專案', method: 'PATCH', path: '/api/projects/:project', body: { name: '新名稱' }, status: [200, 200, 403, 403, 403, 401] },
  { name: '刪除專案', method: 'DELETE', path: '/api/projects/:project', status: [204, 403, 403, 403, 403, 401] },
  { name: '建立工單', method: 'POST', path: '/api/tickets', body: { projectId: ':project', title: '建立' }, status: [201, 201, 201, 201, 403, 401] },
  { name: '編輯自建工單', method: 'PATCH', path: '/api/tickets/:ownTicket', body: { title: '更新' }, status: [200, 200, 200, 200, 403, 401] },
  { name: '編輯受指派工單', method: 'PATCH', path: '/api/tickets/:assignedTicket', body: { title: '更新' }, status: [200, 200, 200, 200, 403, 401] },
  { name: '編輯他人工單', method: 'PATCH', path: '/api/tickets/:otherTicket', body: { title: '更新' }, status: [200, 200, 403, 403, 403, 401] },
  { name: '刪除自建工單', method: 'DELETE', path: '/api/tickets/:ownTicket', status: [204, 204, 204, 204, 403, 401] },
  { name: '刪除受指派工單', method: 'DELETE', path: '/api/tickets/:assignedTicket', status: [204, 204, 403, 403, 403, 401] },
  { name: '刪除他人工單', method: 'DELETE', path: '/api/tickets/:otherTicket', status: [204, 204, 403, 403, 403, 401] },
  { name: '新增評論', method: 'POST', path: '/api/tickets/:otherTicket/comments', body: { body: '評論' }, status: [201, 201, 201, 201, 403, 401] },
  { name: '刪除自己評論', method: 'DELETE', path: '/api/comments/:ownComment', status: [204, 204, 204, 204, 403, 401] },
  { name: '刪除他人評論', method: 'DELETE', path: '/api/comments/:otherComment', status: [204, 403, 403, 403, 403, 401] },
] satisfies { name: string; method: InjectOptions['method']; path: string; body?: object; status: number[] }[]

async function snapshot() {
  return Promise.all([
    f.db.select({ id: users.id, role: users.role }).from(users).orderBy(users.id),
    f.db.select().from(projects).orderBy(projects.id),
    f.db.select().from(tickets).orderBy(tickets.id),
    f.db.select().from(ticketComments).orderBy(ticketComments.id),
    f.db.select().from(ticketTransitions).orderBy(ticketTransitions.id),
    f.db.select().from(auditLogs).orderBy(auditLogs.id),
    f.db.select().from(notifications).orderBy(notifications.id),
    f.db.select().from(notificationDeliveries).orderBy(notificationDeliveries.id),
  ])
}

it.each(actions.flatMap((action) => names.map((role, i) =>
  ({ action, name: action.name, role, i, expected: action.status[i] }),
)))('$role：$name → $expected', async ({ action, i, expected }) => {
  const user = seedUsers[i] ?? seedUsers[0]
  const other = i === 0 || i === 5 ? seedUsers[1] : seedUsers[0]
  const [project] = await f.db.insert(projects).values({ key: 'MATRIX', name: '權限矩陣', ownerId: other.id }).returning()
  const [ownTicket, assignedTicket, otherTicket] = await f.db.insert(tickets).values([
    { projectId: project.id, title: '自建', reporterId: user.id },
    { projectId: project.id, title: '受指派', reporterId: other.id, assigneeId: user.id },
    { projectId: project.id, title: '他人', reporterId: other.id },
  ]).returning()
  const [ownComment, otherComment] = await f.db.insert(ticketComments).values([
    { ticketId: otherTicket.id, authorId: user.id, body: '自己的評論' },
    { ticketId: otherTicket.id, authorId: other.id, body: '他人的評論' },
  ]).returning()
  const resources = { project, ownTicket, assignedTicket, otherTicket, ownComment, otherComment }
  let url = action.path
  for (const [key, { id }] of Object.entries(resources)) url = url.replace(`:${key}`, id)
  const body = action.body && { ...action.body }
  if (body && 'projectId' in body) body.projectId = project.id

  try {
    const before = expected >= 400 ? await snapshot() : undefined
    const response = await f.app.inject({ method: action.method, url, payload: body, headers: actors[i]?.header })
    expect(response.statusCode, response.body).toBe(expected)
    if (before) {
      expect(response.json().error.code).toBe(expected === 401 ? 'UNAUTHENTICATED' : 'FORBIDDEN')
      expect(await snapshot()).toEqual(before)
    }
  } finally {
    await f.db.delete(projects).where(eq(projects.id, project.id))
    await f.db.delete(projects).where(eq(projects.key, 'NEW'))
  }
})

it('授權順序為認證、角色、資源、擁有權、驗證', async () => {
  const target = (id: string) => `/api/tickets/${id}`
  const [admin, , member, , viewer] = actors
  const before = await snapshot()
  for (const [actor, id, status] of [
    [undefined, missingId, 401], [viewer, missingId, 403], [admin, missingId, 404],
    [admin, 'not-a-uuid', 404],
  ] as const) {
    const response = await f.app.inject({ method: 'DELETE', url: target(id), headers: actor?.header })
    expect(response.statusCode).toBe(status)
  }
  const id = before[2].find((ticket) => ticket.reporterId !== member!.user.id && ticket.assigneeId !== member!.user.id)!.id
  for (const [actor, path, status] of [[viewer, missingId, 403], [admin, missingId, 404], [member, id, 403], [admin, id, 400]] as const) {
    for (const [contentType, payload] of [['application/json', '{"status":"illegal"}'], ['application/json', '{'], ['text/plain', '{}']]) {
      const response = await f.app.inject({
        method: 'PATCH', url: target(path), headers: { ...actor!.header, 'content-type': contentType }, payload,
      })
      expect(response.statusCode, response.body).toBe(status)
    }
  }
  expect(await snapshot()).toEqual(before)
})

it('所有已登入角色可讀取專案、工單、評論與使用者', async () => {
  const [ticket] = await f.db.select({ id: tickets.id }).from(tickets).limit(1)
  for (const url of ['/api/projects', '/api/tickets', `/api/tickets/${ticket.id}`, `/api/tickets/${ticket.id}/comments`, '/api/users']) {
    for (const actor of actors) {
      const response = await f.app.inject({ url, headers: actor?.header })
      expect(response.statusCode, `${url}: ${response.body}`).toBe(actor ? 200 : 401)
    }
  }
})


const transitionCases = [
  { action: 'submit', state: 'draft', reporter: 3, assignee: 2, codes: [200, 403, 403, 200, 403, 401] },
  { action: 'start_review', state: 'submitted', reporter: 1, codes: [200, 403, 403, 403, 403, 401] },
  { action: 'approve', state: 'in_review', reporter: 1, codes: [200, 403, 403, 403, 403, 401] },
  { action: 'reject', state: 'in_review', reporter: 0, codes: [403, 200, 403, 403, 403, 401] },
  { action: 'return', state: 'submitted', reporter: 2, codes: [200, 200, 403, 403, 403, 401] },
  { action: 'start_work', state: 'approved', reporter: 3, assignee: 2, codes: [200, 200, 200, 403, 403, 401] },
  { action: 'complete', state: 'in_progress', reporter: 2, assignee: 3, codes: [200, 200, 403, 200, 403, 401] },
] satisfies { action: TransitionAction; state: TicketStatus; reporter: number; assignee?: number; codes: number[] }[]

it.each(transitionCases.flatMap((row) => names.map((role, i) => ({
  ...row, role, i, expected: row.codes[i],
}))))('$role：$action → $expected', async ({ action, state, reporter, assignee, i, expected }) => {
  const [ticket] = await f.db.insert(tickets).values({
    projectId: seedProjects[0].id, title: '審批權限矩陣', status: state, reporterId: seedUsers[reporter].id,
    assigneeId: assignee === undefined ? null : seedUsers[assignee].id,
  }).returning()
  try {
    const before = expected >= 400 ? await snapshot() : undefined
    const response = await f.app.inject({
      method: 'POST', url: `/api/tickets/${ticket.id}/transitions/${action}`,
      headers: actors[i]?.header, payload: { reason: '審批權限驗證' },
    })
    expect(response.statusCode, response.body).toBe(expected)
    if (before) {
      expect(response.json().error.code).toBe(expected === 401 ? 'UNAUTHENTICATED' : 'FORBIDDEN')
      expect(await snapshot()).toEqual(before)
    }
  } finally {
    await f.db.delete(auditLogs).where(eq(auditLogs.targetId, ticket.id))
    await f.db.delete(tickets).where(eq(tickets.id, ticket.id))
  }
})

it('轉換路由依序驗證角色、資源、職責分離、欄位與狀態', async () => {
  const [admin, manager, member] = actors
  const [ticket] = await f.db.insert(tickets).values({
    projectId: seedProjects[0].id, title: '檢查順序', status: 'submitted', reporterId: seedUsers[1].id,
  }).returning()
  const before = await snapshot()
  for (const [actor, id, action, expected, payload] of [
    [member, missingId, 'approve', 403, { unknown: true }],
    [manager, missingId, 'approve', 404, { unknown: true }],
    [manager, ticket.id, 'approve', 403, { unknown: true }],
    [admin, ticket.id, 'reject', 400, {}],
    [admin, ticket.id, 'reject', 409, { reason: '已填原因' }],
  ] as const) {
    const response = await f.app.inject({
      method: 'POST', url: `/api/tickets/${id}/transitions/${action}`, headers: actor?.header, payload,
    })
    expect(response.statusCode, response.body).toBe(expected)
    if (expected === 400) expect(response.json().error.details[0].path).toBe('reason')
  }
  expect(await snapshot()).toEqual(before)
})

const notificationCases = [
  { method: 'GET', url: '/api/notifications', codes: [200, 200, 200, 200, 200, 401] },
  { method: 'GET', url: '/api/notifications/unread-count', codes: [200, 200, 200, 200, 200, 401] },
  { method: 'PATCH', url: '/api/notifications/:own/read', codes: [200, 200, 200, 200, 200, 401] },
  { method: 'PATCH', url: '/api/notifications/:foreign/read', codes: [404, 404, 404, 404, 404, 401] },
  { method: 'POST', url: '/api/notifications/read-all', codes: [200, 200, 200, 200, 200, 401] },
  { method: 'GET', url: '/api/notification-deliveries', codes: [200, 200, 403, 403, 403, 401] },
  { method: 'GET', url: '/api/dashboard/summary', codes: [200, 200, 200, 200, 200, 401] },
] satisfies { method: InjectOptions['method']; url: string; codes: number[] }[]

it.each(notificationCases.flatMap(({ method, url, codes }) => names.map((role, i) => ({
  role, i, method, url, statusCode: codes[i],
}))))('$role：$method $url → $statusCode', async ({ i, method, url, statusCode }) => {
  const [own] = await f.db.select({ id: notifications.id }).from(notifications)
    .where(eq(notifications.recipientId, (seedUsers[i] ?? seedUsers[0]).id)).limit(1)
  const [foreign] = await f.db.select({ id: notifications.id }).from(notifications)
    .where(eq(notifications.recipientId, seedUsers[i === 0 ? 1 : 0].id)).limit(1)
  const before = statusCode >= 400 ? await snapshot() : undefined

  const response = await f.app.inject({
    method, url: url.replace(':own', own.id).replace(':foreign', foreign.id), headers: actors[i]?.header,
  })
  expect(response.statusCode, response.body).toBe(statusCode)
  if (before) {
    const codes: Record<number, string> = { 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN', 404: 'NOT_FOUND' }
    expect(response.json().error.code).toBe(codes[statusCode])
    expect(await snapshot()).toEqual(before)
  }
})
