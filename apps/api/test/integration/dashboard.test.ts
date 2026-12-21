import { dashboardSummarySchema, TICKET_STATUSES } from '@sdd/shared'
import type { DashboardSummary } from '@sdd/shared'
import { asc, desc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { auditLogs, notifications, projects, tickets, ticketTransitions } from '../../src/db/schema.js'
import { seedProjects, seedTickets, seedUsers } from '../../src/db/seed-data.js'
import { login, makeApp } from '../helpers/app.js'

let f: Awaited<ReturnType<typeof makeApp>>
let actors: Awaited<ReturnType<typeof login>>[]
const [, manager, member, member2] = seedUsers

beforeAll(async () => {
  f = await makeApp()
  actors = await Promise.all(seedUsers.map(({ email }) => login(f.app, email)))
})
afterAll(async () => { await f?.close() })

async function summary(actorIndex: number): Promise<DashboardSummary> {
  const response = await f.app.inject({ url: '/api/dashboard/summary', headers: actors[actorIndex].header })
  expect(response.statusCode, response.body).toBe(200)
  return dashboardSummarySchema.parse(response.json())
}

it.each(seedUsers.map((user, index) => ({ user, index })))('$user.email 依角色統計工單與專案', async ({ user, index }) => {
  const scoped = user.role === 'member'
    ? seedTickets.filter(({ reporterId, assigneeId }) => [reporterId, assigneeId].includes(user.id))
    : seedTickets
  const result = await summary(index)
  const statusCounts = (rows: typeof seedTickets) => TICKET_STATUSES.map((status) => ({
    status, count: rows.filter((ticket) => (ticket.status ?? 'draft') === status).length,
  }))
  expect(result.ticketTotal).toBe(scoped.length)
  if (user.role === 'member') expect(result.ticketTotal).toBeLessThan(seedTickets.length)
  expect(result.statusDistribution).toEqual(statusCounts(scoped))
  const expected = seedProjects.flatMap((project) => {
    const rows = scoped.filter(({ projectId }) => projectId === project.id)
    return rows.length ? [{
      projectId: project.id, projectKey: project.key, projectName: project.name, total: rows.length, byStatus: statusCounts(rows),
    }] : []
  }).sort((a, b) => a.projectKey.localeCompare(b.projectKey))
  expect(result.projectProgress).toEqual(expected)
})

it('核准率依範圍內審批轉換計算，退回補件不計入駁回', async () => {
  expect((await summary(0)).approvalRatio).toEqual({ approved: 3, rejected: 1, approvalRate: 0.75 })
  expect((await summary(2)).approvalRatio).toEqual({ approved: 3, rejected: 0, approvalRate: 1 })
  expect((await summary(3)).approvalRatio).toEqual({ approved: 1, rejected: 1, approvalRate: 0.5 })
})

it('近期活動依角色選取稽核或本人通知，最多十筆且不回傳原始稽核細節', async () => {
  const auditRows = await f.db.select().from(auditLogs).orderBy(desc(auditLogs.occurredAt), desc(auditLogs.id)).limit(10)
  for (const i of [0, 1]) {
    const result = await summary(i)
    expect(result.recentActivity.map(({ id }) => id)).toEqual(auditRows.map(({ id }) => id))
    expect(result.recentActivity.every(({ summary }) => /\p{Script=Han}/u.test(summary))).toBe(true)
    for (const activity of result.recentActivity) {
      expect(Object.keys(activity).sort()).toEqual(['action', 'id', 'occurredAt', 'summary', 'ticketId'])
    }
  }

  for (const i of [2, 3, 4]) {
    const rows = await f.db.select().from(notifications).where(eq(notifications.recipientId, actors[i].user.id))
      .orderBy(desc(notifications.createdAt), desc(notifications.id)).limit(10)
    expect((await summary(i)).recentActivity).toEqual(rows.map((row) => ({
      id: row.id, occurredAt: row.createdAt.toISOString(), summary: row.title, ticketId: row.ticketId, action: row.eventType,
    })))
  }
})

it('成員待辦只含自己的待執行工單及最新歷程為退回的自建草稿', async () => {
  const result = await summary(2)
  expect(result.pendingItems.map(({ ticketId }) => ticketId)).toEqual([seedTickets[19].id, seedTickets[17].id])
  expect(result.pendingItems).toMatchObject([
    { status: 'draft', projectKey: 'HR', priority: 'low' },
    { status: 'in_progress', projectKey: 'WEB', priority: 'high' },
  ])
  const [returned] = await f.db.select().from(ticketTransitions).where(eq(ticketTransitions.ticketId, seedTickets[19].id))
    .orderBy(asc(ticketTransitions.createdAt)).limit(1)
  await f.db.insert(ticketTransitions).values({
    ...returned, id: undefined, createdAt: new Date('2030-12-24T08:00:00Z'),
  })
  expect((await summary(2)).pendingItems.map(({ ticketId }) => ticketId)).toEqual([seedTickets[17].id])
})

it('審批者先排除自己建立的工單再限制十筆，檢視者待辦為空', async () => {
  const [project] = await f.db.insert(projects).values({ key: 'PENDING', name: '待審測試', ownerId: manager.id }).returning()
  const rows = await f.db.insert(tickets).values(Array.from({ length: 12 }, (_, index) => ({
    projectId: project.id, title: `待審測試 ${index}`, reporterId: index === 11 ? manager.id : member.id,
    status: 'submitted' as const, updatedAt: new Date(Date.UTC(2030, 11, 22, 8, index)),
  }))).returning()
  try {
    const result = await summary(1)
    expect(result.pendingItems.map(({ ticketId }) => ticketId)).toEqual(rows.slice(1, 11).reverse().map(({ id }) => id))
    expect((await summary(4)).pendingItems).toEqual([])
  } finally {
    await f.db.delete(projects).where(eq(projects.id, project.id))
  }
})

it('沒有審批轉換時分母為零，仍回傳七種狀態', async () => {
  await f.db.delete(ticketTransitions).where(eq(ticketTransitions.ticketId, seedTickets[15].id))
  const result = await summary(3)
  expect(result.approvalRatio).toEqual({ approved: 1, rejected: 0, approvalRate: 1 })
  await f.db.delete(ticketTransitions).where(eq(ticketTransitions.ticketId, seedTickets[18].id))
  const noDecisions = await summary(3)
  expect(noDecisions.approvalRatio).toEqual({ approved: 0, rejected: 0, approvalRate: null })
  expect(noDecisions.statusDistribution).toHaveLength(7)
})

it('未登入取不到儀表板', async () => {
  const response = await f.app.inject('/api/dashboard/summary')
  expect(response.statusCode).toBe(401)
  expect(response.json().error.code).toBe('UNAUTHENTICATED')
})
