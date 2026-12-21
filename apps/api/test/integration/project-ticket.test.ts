import type { CommentDTO, Page, ProjectDTO, TicketDTO } from '@sdd/shared'
import { eq } from 'drizzle-orm'
import type { InjectOptions } from 'fastify'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { projects, ticketComments, tickets } from '../../src/db/schema.js'
import { seedProjects, seedTickets, seedUsers } from '../../src/db/seed-data.js'
import { login, makeApp, missingId } from '../helpers/app.js'

let f: Awaited<ReturnType<typeof makeApp>>
let admin: Awaited<ReturnType<typeof login>>
let manager: Awaited<ReturnType<typeof login>>
let member: Awaited<ReturnType<typeof login>>
let viewer: Awaited<ReturnType<typeof login>>
const [ops, hr] = seedProjects
const primary = seedTickets[0]

beforeAll(async () => {
  f = await makeApp()
  const accounts = await Promise.all([0, 1, 2, 4].map((i) => login(f.app, seedUsers[i].email)))
  admin = accounts[0]
  manager = accounts[1]
  member = accounts[2]
  viewer = accounts[3]
})
afterAll(async () => { await f?.close() })

async function request(method: InjectOptions['method'], url: string, payload?: object, actor = member) {
  return f.app.inject({ method, url, payload, headers: actor.header })
}

it('專案 CRUD 保留 owner、代碼與更新時間，檢查重複及欄位內容', async () => {
  const created = await request('POST', '/api/projects', { key: ' lab ', name: '  專案測試 ' }, admin)
  expect(created.statusCode, created.body).toBe(201)
  const { project } = created.json<{ project: ProjectDTO }>()
  const url = `/api/projects/${project.id}`
  expect(project).toMatchObject({ key: 'LAB', name: '專案測試', description: '', owner: { id: admin.user.id }, ticketCount: 0 })
  expect((await request('GET', url)).json()).toEqual({ project })
  expect((await request('POST', '/api/projects', { key: 'Lab', name: '重複專案' }, manager)).json())
    .toEqual({ error: { code: 'CONFLICT', message: '專案代碼已存在' } })
  expect((await request('POST', '/api/projects', { key: 'lab', name: '重複專案' }, manager)).statusCode).toBe(409)
  const invalid = await request('POST', '/api/projects', { key: '1AB', name: '  ' }, manager)
  expect(invalid.statusCode).toBe(400)
  expect(invalid.json().error.details.map(({ path }: { path: string }) => path)).toEqual(['key', 'name'])
  const updated = await request('PATCH', url, { name: '新名稱' }, manager)
  expect(updated.statusCode).toBe(200)
  expect(updated.json().project.name).toBe('新名稱')
  expect(updated.json().project.updatedAt > project.updatedAt).toBe(true)
  expect((await request('PATCH', url, { key: 'NEW' }, admin)).statusCode).toBe(400)
  expect((await request('GET', url)).json().project.key).toBe('LAB')
  expect((await request('DELETE', url, undefined, admin)).statusCode).toBe(204)
  for (const id of [project.id, 'not-a-uuid']) {
    expect((await request('GET', `/api/projects/${id}`)).statusCode).toBe(404)
  }
})

it('專案搜尋、分頁與工單計數', async () => {
  for (const q of ['維運', 'ops']) {
    const page = (await request('GET', `/api/projects?q=${encodeURIComponent(q)}`)).json<Page<ProjectDTO>>()
    expect(page.items.map(({ id, ticketCount }) => [id, ticketCount])).toEqual([[ops.id, 7]])
  }
  const page = (await request('GET', '/api/projects?page=2&pageSize=1')).json<Page<ProjectDTO>>()
  expect(page).toMatchObject({ total: 3, page: 2, pageSize: 1, items: [{ key: 'OPS' }] })
  expect((await f.app.inject('/api/projects')).statusCode).toBe(401)
})

it('工單建立的預設值、指派、部分更新與不可變欄位', async () => {
  const created = await request('POST', '/api/tickets', { projectId: ops.id, title: ' 新測試工單 ' })
  expect(created.statusCode, created.body).toBe(201)
  const { ticket } = created.json<{ ticket: TicketDTO }>()
  expect(ticket).toMatchObject({
    project: { id: ops.id }, title: '新測試工單', status: 'draft',
    reporter: { id: member.user.id }, assignee: null, dueDate: null,
    type: 'task', priority: 'medium', commentCount: 0,
  })
  const url = `/api/tickets/${ticket.id}`
  const patch = await request('PATCH', url, { priority: 'high' })
  expect(patch.statusCode, patch.body).toBe(200)
  expect(patch.json().ticket).toEqual({ ...ticket, priority: 'high', updatedAt: expect.any(String) })
  expect(patch.json().ticket.updatedAt > ticket.updatedAt).toBe(true)
  expect((await request('PATCH', url, { assigneeId: manager.user.id, dueDate: '2027-01-01' })).json())
    .toMatchObject({ ticket: { status: 'draft', assignee: { id: manager.user.id }, dueDate: '2027-01-01' } })
  expect((await request('PATCH', url, { assigneeId: null })).json()).toMatchObject({ ticket: { assignee: null } })
  for (const payload of [{ status: 'approved' }, { projectId: hr.id }, { reporterId: admin.user.id }, { dueDate: '2026-02-30' }, { dueDate: '0000-01-01' }]) {
    const response = await request('PATCH', url, payload)
    expect(response.statusCode).toBe(400)
    expect(response.json().error.code).toBe('VALIDATION_ERROR')
  }
  const rejected = await request('PATCH', url, { assigneeId: viewer.user.id })
  expect(rejected.statusCode).toBe(400)
  expect(rejected.json().error.details[0].path).toBe('assigneeId')
  expect((await request('GET', url)).json().ticket.project.id).toBe(ops.id)
  const reply = await request('POST', '/api/tickets', { projectId: ops.id, title: '申請單', type: 'request', priority: 'urgent' })
  expect(reply.statusCode).toBe(201)
  expect(reply.json().ticket).toMatchObject({ type: 'request', priority: 'urgent' })
  for (const id of [ticket.id, reply.json().ticket.id]) {
    expect((await request('DELETE', `/api/tickets/${id}`)).statusCode).toBe(204)
  }
})

it('欄位與參照錯誤帶繁中錯誤代碼及對應欄位', async () => {
  for (const [payload, field] of [
    [{ projectId: missingId }, 'projectId'], [{ assigneeId: viewer.user.id }, 'assigneeId'],
    [{ assigneeId: missingId }, 'assigneeId'], [{ status: 'draft' }, 'status'],
    [{ reporterId: member.user.id }, 'reporterId'], [{ title: '  ' }, 'title'], [{ title: '工單\u0000' }, 'title'], [{ priority: 'critical' }, 'priority'],
  ] as const) {
    const response = await request('POST', '/api/tickets', Object.assign({ title: '工單', projectId: ops.id }, payload))
    expect(response.statusCode, response.body).toBe(400)
    expect(response.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR', details: [{ path: field }] } })
  }
})

it('工單詳情包含專案、使用者與評論數，未知工單回 404', async () => {
  const result = await request('GET', `/api/tickets/${primary.id}`, undefined, viewer)
  expect(result.statusCode).toBe(200)
  expect(result.json()).toMatchObject({ ticket: { project: { key: 'OPS' }, reporter: { name: seedUsers[3].name }, commentCount: 2 } })
  const missing = await request('GET', `/api/tickets/${missingId}`)
  expect(missing.statusCode).toBe(404)
  expect(missing.json().error.code).toBe('NOT_FOUND')
})

it('工單篩選同欄 OR、跨欄 AND，支援未指派與建立者', async () => {
  const query = `projectId=${ops.id}&status=draft,in_progress&priority=high&type=task,request`
  const getPage = async (filters: string) =>
    (await request('GET', `/api/tickets?${filters}`)).json<Page<TicketDTO>>()
  const combined = await getPage(query)
  expect(combined.items.map(({ id }) => id).sort()).toEqual([primary.id, seedTickets[3].id].sort())
  const unassigned = await getPage('assigneeId=none')
  expect(unassigned.items.length).toBeGreaterThan(0)
  expect(unassigned.items.every(({ assignee }) => assignee === null)).toBe(true)
  const reporter = await getPage(`assigneeId=${member.user.id}&reporterId=${seedUsers[3].id}`)
  expect(reporter.items.map(({ id }) => id).sort()).toEqual([primary.id, seedTickets[9].id, seedTickets[18].id].sort())
  const invalid = await request('GET', '/api/tickets?status=unknown')
  expect(invalid.statusCode).toBe(400)
  expect(invalid.json().error.code).toBe('VALIDATION_ERROR')
})

it('關鍵字搜尋可搭配篩選，支援中文、大小寫與萬用字元字面比對', async () => {
  for (const [q, expected] of [
    ['登入', [primary.id, seedTickets[9].id]], [' vpn ', [primary.id]], ['%', [seedTickets[1].id]], ['_', []], ['\\', []],
  ] as const) {
    const response = await request('GET', `/api/tickets?q=${encodeURIComponent(q)}`)
    expect(response.statusCode, response.body).toBe(200)
    expect(response.json<Page<TicketDTO>>().items.map(({ id }) => id).sort()).toEqual([...expected].sort())
  }
  const combined = await request('GET', `/api/tickets?projectId=${hr.id}&q=vpn`)
  expect(combined.json()).toMatchObject({ total: 0, items: [] })
})

it('工單排序與分頁回傳穩定結果，兩種到期日排序皆將空值放最後', async () => {
  const get = async (query = '') => (await request('GET', `/api/tickets?${query}`)).json<Page<TicketDTO>>()
  const { items } = await get()
  const times = items.map(({ updatedAt }) => updatedAt)
  expect(times).toEqual([...times].sort().reverse())
  const priorities = (await get('sort=-priority')).items.map(({ priority }) => priority)
  expect(priorities[0]).toBe('urgent')
  expect(priorities.at(-1)).toBe('low')
  for (const sort of ['dueDate', '-dueDate']) {
    const dates = (await get(`sort=${sort}`)).items.map(({ dueDate }) => dueDate)
    const nonempty = dates.filter((value) => value !== null).sort()
    if (sort.startsWith('-')) nonempty.reverse()
    expect(dates).toEqual([...nonempty, ...Array(dates.length - nonempty.length).fill(null)])
  }
  const inserted = await f.db.insert(tickets).values(Array.from({ length: 13 }, (_, index) => ({
    projectId: hr.id, reporterId: member.user.id, title: `分頁測試 ${index}`,
  }))).returning({ id: tickets.id })
  try {
    const page = await get('page=2&pageSize=10')
    expect(page).toMatchObject({ page: 2, pageSize: 10, total: 33 })
    expect(page.items).toHaveLength(10)
    const first = await get('pageSize=10')
    expect(first.items.some(({ id }) => page.items.some((row) => row.id === id))).toBe(false)
    expect((await request('GET', '/api/tickets?pageSize=500')).statusCode).toBe(400)
  } finally {
    for (const { id } of inserted) await f.db.delete(tickets).where(eq(tickets.id, id))
  }
})

it('評論依時間排列、保留原字串，可依權限刪除並隨工單或專案刪除', async () => {
  const [project] = await f.db.insert(projects).values({ key: 'CMT', name: '評論測試', ownerId: admin.user.id }).returning()
  const [ticket, sibling] = await f.db.insert(tickets).values(['評論', '其他評論'].map((title) => ({
    title, projectId: project.id, reporterId: member.user.id,
  }))).returning()
  const url = `/api/tickets/${ticket.id}/comments`
  const html = '<script>alert(1)</script>\n保留換行'
  const first = await request('POST', url, { body: `  ${html}  ` })
  const second = await request('POST', url, { body: '第二則' }, manager)
  expect(first.statusCode, first.body).toBe(201)
  expect(second.statusCode, second.body).toBe(201)
  const firstItem = first.json<{ comment: CommentDTO }>().comment
  const secondItem = second.json<{ comment: CommentDTO }>().comment
  expect(firstItem).toMatchObject({ ticketId: ticket.id, body: html, author: { id: member.user.id } })
  expect((await request('GET', url, undefined, viewer)).json()).toEqual({ items: [firstItem, secondItem] })
  expect((await f.app.inject(url)).statusCode).toBe(401)
  expect((await request('POST', url, { body: '  ' })).statusCode).toBe(400)
  expect((await request('POST', `/api/tickets/${missingId}/comments`, { body: '沒有工單' })).statusCode).toBe(404)
  expect((await request('GET', `/api/tickets/${missingId}/comments`)).statusCode).toBe(404)
  expect((await request('DELETE', `/api/comments/${secondItem.id}`)).statusCode).toBe(403)
  expect((await request('DELETE', `/api/comments/${firstItem.id}`)).statusCode).toBe(204)
  expect((await request('GET', url)).json()).toEqual({ items: [secondItem] })
  expect((await request('DELETE', `/api/comments/${missingId}`, undefined, admin)).statusCode).toBe(404)
  expect((await request('DELETE', `/api/tickets/${ticket.id}`)).statusCode).toBe(204)
  expect((await request('GET', `/api/tickets/${ticket.id}`)).statusCode).toBe(404)
  expect(await f.db.$count(ticketComments, eq(ticketComments.id, secondItem.id))).toBe(0)

  const siblingComment = await request('POST', `/api/tickets/${sibling.id}/comments`, { body: '隨專案刪除' })
  expect(siblingComment.statusCode).toBe(201)
  expect((await request('DELETE', `/api/projects/${project.id}`, undefined, admin)).statusCode).toBe(204)
  expect((await request('GET', `/api/projects/${project.id}`)).statusCode).toBe(404)
  expect((await request('GET', `/api/tickets/${sibling.id}`)).statusCode).toBe(404)
  expect(await f.db.$count(ticketComments, eq(ticketComments.ticketId, sibling.id))).toBe(0)
})
