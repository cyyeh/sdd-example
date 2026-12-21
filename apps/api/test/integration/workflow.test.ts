import type { TicketStatus, TransitionAction, TransitionResult } from '@sdd/shared'
import { TRANSITION_ACTIONS } from '@sdd/shared'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { auditLogs, ticketTransitions } from '../../src/db/schema.js'
import { seedProjects, seedUsers } from '../../src/db/seed-data.js'
import { login, makeApp, missingId } from '../helpers/app.js'

type Actor = Awaited<ReturnType<typeof login>>
let f: Awaited<ReturnType<typeof makeApp>>
let admin: Actor, manager: Actor, member: Actor, viewer: Actor

beforeAll(async () => {
  f = await makeApp()
  const accounts = await Promise.all([0, 1, 2, 4].map((index) => login(f.app, seedUsers[index].email)))
  ;[admin, manager, member, viewer] = accounts
})
afterAll(async () => { await f?.close() })

const url = (id: string) => `/api/tickets/${id}`
const move = (id: string, action: string, actor?: Actor, payload?: object) =>
  f.app.inject({ method: 'POST', url: `${url(id)}/transitions/${action}`, headers: actor?.header, payload })
const history = (id: string, actor?: Actor) =>
  f.app.inject({ url: `${url(id)}/transitions`, headers: actor?.header })
const edit = (id: string, payload: object, actor = member) =>
  f.app.inject({ method: 'PATCH', url: url(id), headers: actor.header, payload })

async function createTicket() {
  const response = await f.app.inject({
    method: 'POST', url: '/api/tickets', headers: member.header,
    payload: { projectId: seedProjects[0].id, title: '審批測試' },
  })
  expect(response.statusCode, response.body).toBe(201)
  const { ticket } = response.json<TransitionResult>()
  expect(ticket.status).toBe('draft')
  return ticket
}

async function transition(id: string, action: TransitionAction, actor: Actor, status: TicketStatus, payload?: object) {
  const response = await move(id, action, actor, payload)
  expect(response.statusCode, response.body).toBe(200)
  const data = response.json<TransitionResult>()
  expect(data).toMatchObject({ ticket: { status }, transition: { action, toStatus: status } })
  return data
}

function failure(response: Awaited<ReturnType<typeof move>>, status: number, code: string, path?: string) {
  expect(response.statusCode, response.body).toBe(status)
  expect(response.json()).toMatchObject({ error: {
    code, ...(path ? { details: expect.arrayContaining([expect.objectContaining({ path })]) } : {}),
  } })
}

it('嚴格執行核准與完工流程，核准後需指派，終止狀態不可再轉換', async () => {
  const { id, updatedAt } = await createTicket()
  failure(await move(id, 'start_work', admin, {}), 409, 'INVALID_TRANSITION', 'status')
  failure(await move(id, 'submit', member, { status: 'done' }), 400, 'VALIDATION_ERROR', 'status')
  failure(await f.app.inject({
    method: 'POST', url: `${url(id)}/transitions/submit`,
    headers: { ...member.header, 'content-type': 'application/json' }, payload: 'null',
  }), 400, 'VALIDATION_ERROR')
  failure(await move(id, 'archive', member), 404, 'NOT_FOUND')
  failure(await move(id, 'submit'), 401, 'UNAUTHENTICATED')
  const submitted = await transition(id, 'submit', member, 'submitted')
  expect(submitted.transition.fromStatus).toBe('draft')
  expect(submitted.ticket.updatedAt).not.toBe(updatedAt)
  failure(await move(id, 'approve', manager, {}), 409, 'INVALID_TRANSITION', 'status')
  await transition(id, 'start_review', manager, 'in_review', { reason: '   ' })
  await transition(id, 'approve', manager, 'approved', {})
  failure(await move(id, 'approve', manager, {}), 409, 'INVALID_TRANSITION', 'status')
  failure(await move(id, 'start_work', manager, {}), 409, 'INVALID_TRANSITION', 'assigneeId')
  expect((await edit(id, { assigneeId: member.user.id }, manager)).json()).toMatchObject({ ticket: { assignee: { id: member.user.id } } })
  await transition(id, 'start_work', member, 'in_progress', {})
  await transition(id, 'complete', member, 'done', {})
  for (const action of TRANSITION_ACTIONS) {
    failure(await move(id, action, admin, { reason: '測試終止狀態' }), 409, 'INVALID_TRANSITION', 'status')
  }
  expect((await history(id, viewer)).json().items.map((item: { action: string }) => item.action))
    .toEqual(['submit', 'start_review', 'approve', 'start_work', 'complete'])
})

it('可退回兩種審批中的狀態，原因必填，退回後可修改並重送', async () => {
  const { id } = await createTicket()
  await transition(id, 'submit', member, 'submitted', {})
  const returned = await transition(id, 'return', manager, 'draft', { reason: ' 請補上預算金額 ' })
  expect(returned.transition).toMatchObject({ fromStatus: 'submitted', reason: '請補上預算金額', actor: { role: 'manager' } })
  expect((await edit(id, { description: '已補上預算' })).statusCode).toBe(200)
  await transition(id, 'submit', member, 'submitted', {})
  const entries = (await history(id, viewer)).json().items
  expect(entries.map((item: { action: string }) => item.action)).toEqual(['submit', 'return', 'submit'])
  failure(await history(id), 401, 'UNAUTHENTICATED')
  failure(await history(missingId, viewer), 404, 'NOT_FOUND')
  await transition(id, 'start_review', manager, 'in_review', {})
  failure(await move(id, 'return', manager), 400, 'VALIDATION_ERROR', 'reason')
  failure(await move(id, 'return', manager, { reason: '   ' }), 400, 'VALIDATION_ERROR', 'reason')
  await transition(id, 'return', manager, 'draft', { reason: '請附上報價' })
})

it('駁回需要原因，駁回後仍可讀取及評論', async () => {
  const { id } = await createTicket()
  await transition(id, 'submit', member, 'submitted', {})
  await transition(id, 'start_review', manager, 'in_review', {})
  failure(await move(id, 'reject', manager, {}), 400, 'VALIDATION_ERROR', 'reason')
  const result = await transition(id, 'reject', manager, 'rejected', { reason: '預算不足，本季不予採購' })
  expect(result.transition.reason).toBe('預算不足，本季不予採購')
  for (const action of TRANSITION_ACTIONS) {
    failure(await move(id, action, admin, { reason: '測試終止狀態' }), 409, 'INVALID_TRANSITION', 'status')
  }
  expect((await f.app.inject({ url: url(id), headers: viewer.header })).statusCode).toBe(200)
  expect((await f.app.inject({ method: 'POST', url: `${url(id)}/comments`, headers: member.header,
    payload: { body: '下季再提出申請' } })).statusCode).toBe(201)
})

it('鎖定整筆更新，優先驗證欄位，成員只能刪除自己的草稿', async () => {
  const { id } = await createTicket()
  failure(await edit(id, { status: 'done' }), 400, 'VALIDATION_ERROR', 'status')
  await transition(id, 'submit', member, 'submitted', {})
  failure(await edit(id, { title: '' }), 400, 'VALIDATION_ERROR', 'title')
  failure(await edit(id, { title: '不能改標題' }), 409, 'TICKET_LOCKED', 'title')
  failure(await f.app.inject({ method: 'DELETE', url: url(id), headers: member.header }), 409, 'TICKET_LOCKED')
  await transition(id, 'start_review', manager, 'in_review', {})
  await transition(id, 'approve', manager, 'approved', {})
  const mixed = await edit(id, { priority: 'urgent', description: '不能改內容' }, manager)
  failure(mixed, 409, 'TICKET_LOCKED', 'description')
  expect(mixed.json().error.details).toHaveLength(1)
  expect((await f.app.inject({ url: url(id), headers: viewer.header })).json().ticket)
    .toMatchObject({ title: '審批測試', priority: 'medium', description: '' })
  expect((await f.app.inject({ method: 'DELETE', url: url(id), headers: manager.header })).statusCode).toBe(204)
  expect(await f.db.$count(ticketTransitions, eq(ticketTransitions.ticketId, id))).toBe(0)
  expect(await f.db.$count(auditLogs, eq(auditLogs.targetId, id))).toBe(5)
  failure(await f.app.inject({ url: '/api/tickets?status=open', headers: member.header }), 400, 'VALIDATION_ERROR')
})

it('並行核准只有一筆成功，歷程與稽核各寫一筆', async () => {
  const { id } = await createTicket()
  await transition(id, 'submit', member, 'submitted', {})
  await transition(id, 'start_review', manager, 'in_review', {})
  const results = await Promise.all([move(id, 'approve', admin, {}), move(id, 'approve', manager, {})])
  expect(results.map((response) => response.statusCode).sort()).toEqual([200, 409])
  failure(results.find((response) => response.statusCode === 409)!, 409, 'INVALID_TRANSITION', 'status')
  expect(await f.db.$count(ticketTransitions, eq(ticketTransitions.ticketId, id))).toBe(3)
  expect(await f.db.$count(auditLogs, eq(auditLogs.targetId, id))).toBe(4)
})
