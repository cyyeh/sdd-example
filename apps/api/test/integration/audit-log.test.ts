import type { AuditLogDTO, Page, TicketDTO } from '@sdd/shared'
import { and, eq, sql } from 'drizzle-orm'
import type { InjectOptions } from 'fastify'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { auditLogs, projects, tickets, ticketTransitions } from '../../src/db/schema.js'
import { DEMO_PASSWORD, seedProjects, seedTickets, seedUsers } from '../../src/db/seed-data.js'
import { login, makeApp } from '../helpers/app.js'

type Actor = Awaited<ReturnType<typeof login>>
let f: Awaited<ReturnType<typeof makeApp>>
let admin: Actor, manager: Actor, member: Actor, viewer: Actor

beforeAll(async () => {
  f = await makeApp()
  const accounts = await Promise.all([0, 1, 2, 4].map((index) => login(f.app, seedUsers[index].email)))
  ;[admin, manager, member, viewer] = accounts
})
afterAll(async () => { await f?.close() })

const send = (actor: Actor | undefined, method: InjectOptions['method'], url: string, payload?: object) =>
  f.app.inject({ method, url, headers: actor?.header, payload })
const audit = (actor: Actor | undefined, query = '') => send(actor, 'GET', `/api/audit-logs?${query}`)
async function readLogs(query = '') {
  const response = await audit(admin, query)
  expect(response.statusCode, response.body).toBe(200)
  return response.json<Page<AuditLogDTO>>()
}
async function newTicket(title: string) {
  const response = await send(member, 'POST', '/api/tickets', { projectId: seedProjects[0].id, title })
  expect(response.statusCode, response.body).toBe(201)
  return response.json<{ ticket: TicketDTO }>().ticket
}

it('登入成功、錯誤帳密與有效登出留下稽核，沒有秘密且查詢不寫入', async () => {
  const count = await f.db.$count(auditLogs)
  const submittedValue = 'wrong-login-value-test'
  const invalid = await send(undefined, 'POST', '/api/auth/login', { email: '  Member@Example.com ', password: submittedValue })
  expect(invalid.statusCode, invalid.body).toBe(401)
  const unknown = await send(undefined, 'POST', '/api/auth/login', { email: 'missing@example.com', password: submittedValue })
  expect(unknown.statusCode).toBe(401)
  const session = await login(f.app, member.user.email)
  expect((await send(session, 'POST', '/api/auth/logout')).statusCode).toBe(204)
  expect((await send(undefined, 'POST', '/api/auth/logout')).statusCode).toBe(204)
  expect((await f.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie: 'sdd_session=invalid' } })).statusCode).toBe(204)
  expect((await send(member, 'GET', '/api/tickets')).statusCode).toBe(200)
  expect((await send(member, 'GET', `/api/tickets/${seedTickets[0].id}`)).statusCode).toBe(200)
  expect((await send(viewer, 'POST', '/api/tickets', {})).statusCode).toBe(403)
  const { items } = await readLogs('targetType=user&pageSize=100')
  expect(await f.db.$count(auditLogs)).toBe(count + 4)
  expect(items.slice(0, 4)).toMatchObject([
    { action: 'auth.logout', actor: { id: member.user.id }, targetId: member.user.id, targetLabel: member.user.email },
    { action: 'auth.login', actor: { id: member.user.id, role: 'member' }, targetLabel: member.user.email },
    { action: 'auth.login_failed', actor: null, targetId: null, details: { email: 'missing@example.com' } },
    { action: 'auth.login_failed', actor: null, targetId: null, projectId: null, details: { email: 'member@example.com' } },
  ])
  expect(items[0].ip).toBeTruthy()
  const serialized = JSON.stringify(items)
  for (const value of [submittedValue, DEMO_PASSWORD, session.token, 'scrypt$']) expect(serialized).not.toContain(value)
})

it('專案與評論的新增、差異、刪除留下快照，連帶刪除不逐筆記錄', async () => {
  const creation = await send(manager, 'POST', '/api/projects', { key: 'AUDIT', name: '稽核專案', description: '甲'.repeat(220) })
  expect(creation.statusCode, creation.body).toBe(201)
  const id = creation.json().project.id
  const path = `/api/projects/${id}`
  expect((await send(manager, 'PATCH', path, { name: '稽核專案', description: '乙'.repeat(220) })).statusCode).toBe(200)
  expect((await send(manager, 'PATCH', path, { name: '稽核專案' })).statusCode).toBe(200)
  const response = await send(member, 'POST', '/api/tickets', { projectId: id, title: '應保留稽核的工單' })
  expect(response.statusCode, response.body).toBe(201)
  const ticket = response.json().ticket
  const commentUrl = `/api/tickets/${ticket.id}/comments`
  const comment = await send(member, 'POST', commentUrl, { body: '📝'.repeat(55) })
  expect(comment.statusCode, comment.body).toBe(201)
  expect((await send(member, 'DELETE', `/api/comments/${comment.json().comment.id}`)).statusCode).toBe(204)
  expect((await send(member, 'POST', commentUrl, { body: '隨專案刪除的評論' })).statusCode).toBe(201)
  expect((await send(admin, 'DELETE', path)).statusCode).toBe(204)

  const { items } = await readLogs(`projectId=${id}`)
  expect(items).toMatchObject([
    { action: 'project.delete', targetLabel: 'AUDIT', actor: { role: 'admin' }, details: { name: '稽核專案', ticketCount: 1 } },
    { action: 'comment.create', details: { ticketId: ticket.id } },
    { action: 'comment.delete', targetLabel: '📝'.repeat(50), details: { ticketId: ticket.id } },
    { action: 'comment.create', targetLabel: '📝'.repeat(50) },
    { action: 'ticket.create', toStatus: 'draft' },
    { action: 'project.update', details: { changes: { description: { from: '甲'.repeat(200), to: '乙'.repeat(200) } } } },
    { action: 'project.create', actor: { role: 'manager' }, targetLabel: 'AUDIT' },
  ])
  expect(Object.keys(items[5].details.changes as object)).toEqual(['description'])
})

it('退回、欄位更新與刪除各留紀錄，刪除工單後仍可篩選', async () => {
  const ticket = await newTicket('Q2 100% 審批')
  const url = `/api/tickets/${ticket.id}`
  expect((await send(member, 'PATCH', url, { title: ticket.title, priority: 'high' })).statusCode).toBe(200)
  const count = await f.db.$count(auditLogs)
  expect((await send(member, 'PATCH', url, { priority: 'high' })).statusCode).toBe(200)
  expect(await f.db.$count(auditLogs)).toBe(count)
  for (const [actor, action, payload] of [
    [member, 'submit', {}], [manager, 'start_review', {}], [manager, 'return', { reason: '請補上預算金額' }],
  ] as const) {
    const response = await send(actor, 'POST', `${url}/transitions/${action}`, payload)
    expect(response.statusCode, response.body).toBe(200)
  }
  expect((await send(admin, 'DELETE', url)).statusCode).toBe(204)
  const { items } = await readLogs(`targetId=${ticket.id}`)
  expect(items.map(({ action }) => action)).toEqual([
    'ticket.delete', 'ticket.transition', 'ticket.transition', 'ticket.transition', 'ticket.update', 'ticket.create',
  ])
  expect(items[0]).toMatchObject({ fromStatus: 'draft', toStatus: null })
  expect(items[1]).toMatchObject({
    actor: { role: 'manager' }, fromStatus: 'in_review', toStatus: 'draft', reason: '請補上預算金額',
    details: { transition: 'return', transitionId: expect.any(String) }, projectId: ticket.project.id, targetLabel: ticket.title,
  })
  expect(items[4].details).toEqual({ changes: { priority: { from: 'medium', to: 'high' } } })
  expect((await readLogs(`targetId=${ticket.id}&action=ticket.transition`)).total).toBe(3)
  expect((await readLogs('q=%25')).items.every(({ targetLabel }) => targetLabel.includes('%'))).toBe(true)
  expect((await readLogs('q=%25')).total).toBeGreaterThan(0)
  expect((await readLogs('q=預算')).items.every(({ reason, targetLabel }) => reason?.includes('預算') || targetLabel.includes('預算'))).toBe(true)
  expect((await send(admin, 'DELETE', `/api/audit-logs/${items[0].id}`)).statusCode).toBe(404)
  expect((await readLogs(`targetId=${ticket.id}`)).total).toBe(items.length)
})

it('稽核寫入失敗時一起回滾專案與審批歷程', async () => {
  const ticket = await newTicket('稽核交易回滾')
  const before = await f.db.$count(projects)
  await f.db.execute(sql`alter table audit_logs add constraint reject_audit_test check (false) not valid`)
  try {
    for (const response of [
      await send(admin, 'POST', '/api/projects', { key: 'ROLLBACK', name: '應回滾' }),
      await send(member, 'POST', `/api/tickets/${ticket.id}/transitions/submit`, {}),
    ]) {
      expect(response.statusCode, response.body).toBe(500)
      expect(response.json()).toMatchObject({ error: { code: 'INTERNAL_ERROR' } })
    }
    expect(await f.db.$count(projects)).toBe(before)
    expect(await f.db.$count(ticketTransitions, eq(ticketTransitions.ticketId, ticket.id))).toBe(0)
    expect(await f.db.$count(tickets, and(eq(tickets.id, ticket.id), eq(tickets.status, 'draft')))).toBe(1)
  } finally {
    await f.db.execute(sql`alter table audit_logs drop constraint reject_audit_test`)
  }
})

it('稽核查詢維持角色權限、半開時間區間、多選與穩定分頁', async () => {
  expect((await audit(manager)).statusCode).toBe(200)
  for (const [actor, status, code] of [
    [member, 403, 'FORBIDDEN'], [viewer, 403, 'FORBIDDEN'], [undefined, 401, 'UNAUTHENTICATED'],
  ] as const) {
    const response = await audit(actor, 'action=invalid')
    expect(response.statusCode).toBe(status)
    expect(response.json().error.code).toBe(code)
  }
  const since = '2026-12-10T16:00:00+08:00'
  const until = '2026-12-10T16:01:00+08:00'
  const tiedIds = [1, 2, 3].map((n) => `10000000-0000-4000-8000-00000000000${n}`)
  const first = { action: 'ticket.create', targetType: 'ticket', targetLabel: '時區邊界', actorId: member.user.id } as const
  await f.db.insert(auditLogs).values([
    { ...first, id: tiedIds[0], occurredAt: new Date(since) },
    { ...first, id: tiedIds[1], occurredAt: new Date(since) },
    { ...first, id: tiedIds[2], occurredAt: new Date(until) },
  ])
  const range = new URLSearchParams({
    from: since, to: until, actorId: member.user.id, action: 'ticket.create,auth.login', targetType: 'ticket,user', pageSize: '1',
  })
  const page1 = await readLogs(range.toString())
  const page2 = await readLogs(`${range}&page=2`)
  expect(page1).toMatchObject({ total: 2, page: 1, pageSize: 1, items: [{ id: tiedIds[1] }] })
  expect(page2).toMatchObject({ total: 2, page: 2, pageSize: 1, items: [{ id: tiedIds[0] }] })
  for (const query of ['action=ticket.archive', 'pageSize=101', 'targetId=bad',
    new URLSearchParams({ from: until, to: since }).toString()]) {
    const response = await audit(admin, query)
    expect(response.statusCode, response.body).toBe(400)
    expect(response.json().error.code).toBe('VALIDATION_ERROR')
  }
})
