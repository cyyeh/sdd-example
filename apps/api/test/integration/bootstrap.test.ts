import { NOTIFICATION_CHANNELS, TICKET_STATUSES } from '@sdd/shared'
import { eq, sql } from 'drizzle-orm'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { buildApp } from '../../src/app.js'
import { readConfig } from '../../src/config.js'
import { auditLogs, notificationDeliveries, notifications, projects, ticketComments, tickets, ticketTransitions, users } from '../../src/db/schema.js'
import { DEMO_PASSWORD, seedNotifications, seedTickets, seedUsers } from '../../src/db/seed-data.js'
import { seed } from '../../src/db/seed.js'
import { login, makeApp } from '../helpers/app.js'

let f: Awaited<ReturnType<typeof makeApp>>
beforeAll(async () => { f = await makeApp() })
afterAll(async () => { await f?.close() })

it('重複執行 migration，紀錄數維持三筆', async () => {
  const before = await f.db.$count(sql`drizzle.__drizzle_migrations`)
  await f.migrate()
  expect(before).toBe(3)
  expect(await f.db.$count(sql`drizzle.__drizzle_migrations`)).toBe(before)
})

it('種子筆數固定且不覆寫已修改的工單', async () => {
  const tables = [users, projects, tickets, ticketComments, ticketTransitions, auditLogs, notifications, notificationDeliveries]
  const snapshot = () => Promise.all(tables.map((table) => f.db.$count(table)))
  const expected = [5, 3, 20, 8, 24, 39, seedNotifications.length, seedNotifications.length * NOTIFICATION_CHANNELS.length]
  expect(await snapshot()).toEqual(expected)
  const id = seedTickets[0].id
  await f.db.update(tickets).set({ title: '已修改的標題' }).where(eq(tickets.id, id))
  const notificationId = seedNotifications[0].id
  const readAt = new Date('2026-12-21T08:00:00Z')
  await f.db.update(notifications).set({ readAt }).where(eq(notifications.id, notificationId))
  await seed(f.db)
  await seed(f.db)
  expect(await snapshot()).toEqual(expected)
  expect(await f.db.select({ readAt: notifications.readAt }).from(notifications)
    .where(eq(notifications.id, notificationId))).toEqual([{ readAt }])
  expect(await f.db.select({ title: tickets.title }).from(tickets).where(eq(tickets.id, id)))
    .toEqual([{ title: '已修改的標題' }])
})

it('種子涵蓋七種狀態與退回重送歷程', async () => {
  const member = await login(f.app, 'member@example.com')
  for (const status of TICKET_STATUSES) {
    const response = await f.app.inject({ url: `/api/tickets?status=${status}`, headers: member.header })
    expect(response.statusCode, response.body).toBe(200)
    expect(response.json().total).toBeGreaterThan(0)
  }
  const response = await f.app.inject({
    url: `/api/tickets/${seedTickets[16].id}/transitions`, headers: member.header,
  })
  expect(response.statusCode, response.body).toBe(200)
  expect(response.json().items).toMatchObject([
    { action: 'submit' }, { action: 'return', reason: '請補上預估用量與費用' }, { action: 'submit' },
  ])
})

it('種子密碼皆為不同的雜湊，資料庫拒絕不支援的角色', async () => {
  const rows = await f.db.select({ hash: users.passwordHash }).from(users)
  expect(rows.every(({ hash }) => hash !== DEMO_PASSWORD && hash.startsWith('scrypt$'))).toBe(true)
  expect(new Set(rows.map(({ hash }) => hash)).size).toBe(5)
  await expect(f.db.execute(sql`insert into users (email, name, password_hash, role)
    values ('other@example.com', '角色測試', 'fixture', 'superuser')`)).rejects.toMatchObject({
    cause: { constraint: 'users_role_check' },
  })
  expect(await f.db.$count(users)).toBe(5)
})

it('健康檢查回 200，資料庫中斷回 503；未知例外回通用 500', async () => {
  const getHealth = () => f.app.inject('/api/health')
  const healthy = await getHealth()
  expect(healthy.statusCode).toBe(200)
  expect(healthy.json()).toEqual({ status: 'ok', db: 'ok' })

  const execute = vi.spyOn(f.db, 'execute').mockImplementationOnce(() => { throw new Error('內部資料庫資訊') })
  const unhealthy = await getHealth()
  expect(unhealthy.statusCode).toBe(503)
  expect(unhealthy.json()).toEqual({ status: 'error', db: 'error' })
  execute.mockRestore()

  const select = vi.spyOn(f.db, 'select').mockImplementationOnce(() => { throw new Error('內部資料庫資訊') })
  const failure = await f.app.inject({
    method: 'POST', url: '/api/auth/login', payload: { email: 'admin@example.com', password: DEMO_PASSWORD },
  })
  expect(failure.statusCode).toBe(500)
  expect(failure.json()).toEqual({ error: { code: 'INTERNAL_ERROR', message: '伺服器發生錯誤' } })
  select.mockRestore()
})

it('SPA 深層連結與靜態資源可用，未知 API 路由維持 JSON 404', async () => {
  const webDistDir = await mkdtemp(join(tmpdir(), 'sdd-spa-'))
  await mkdir(join(webDistDir, 'assets'))
  await writeFile(join(webDistDir, 'index.html'), '<!doctype html><html lang="zh-Hant-TW"></html>')
  await writeFile(join(webDistDir, 'assets', 'test.js'), 'export {}')
  const app = buildApp({ db: f.db, config: { ...f.config, webDistDir } })
  try {
    for (const url of ['/', '/tickets', '/tickets/123/edit?from=list']) {
      const response = await app.inject(url)
      expect(response.statusCode, response.body).toBe(200)
      expect(response.headers['content-type']).toContain('text/html')
      expect(response.body).toContain('zh-Hant-TW')
    }
    expect((await app.inject('/assets/test.js')).body).toBe('export {}')
    for (const url of ['/api/does-not-exist', '/api']) {
      const response = await app.inject(url)
      expect(response.statusCode).toBe(404)
      expect(response.headers['content-type']).toContain('application/json')
      expect(response.json()).toMatchObject({ error: { code: 'NOT_FOUND' } })
    }
  } finally {
    await app.close()
    await rm(webDistDir, { recursive: true, force: true })
  }
})

it('未設定金鑰時警告但可登入，重啟隨機金鑰使舊工作階段失效', async () => {
  const logged: string[] = []
  const stream = new Writable({
    write(chunk, _encoding, done) {
      logged.push(chunk.toString())
      done()
    },
  })
  const config = readConfig({ LOG_LEVEL: 'info', COOKIE_SECURE: 'true' })
  const rebuilt = buildApp({ db: f.db, config, logStream: stream })
  try {
    const { header, setCookie, token } = await login(rebuilt, 'admin@example.com')
    expect(setCookie).toContain('Secure')
    expect(logged.some((line) => {
      const event = JSON.parse(line)
      return event.level === 40 && event.msg.includes('未設定 JWT_SECRET')
    })).toBe(true)
    expect(logged.join('')).not.toContain(DEMO_PASSWORD)
    expect(logged.join('')).not.toContain(token)
    const response = await f.app.inject({ url: '/api/auth/me', headers: header })
    expect(response.statusCode).toBe(401)
    expect(() => readConfig({ JWT_SECRET: '太短' })).toThrow('至少需要 32')
  } finally {
    await rebuilt.close()
  }
})

it('五個種子帳號各有通知，管理員可檢視模擬投遞與儀表板', async () => {
  for (const account of seedUsers) {
    const { header, user } = await login(f.app, account.email)
    const response = await f.app.inject({ url: '/api/notifications', headers: header })
    expect(response.statusCode, response.body).toBe(200)
    expect(response.json().total).toBeGreaterThan(0)
    expect(response.json().items.every(({ recipientId }: { recipientId: string }) => recipientId === user.id)).toBe(true)
  }

  const events = await f.db.selectDistinct({ eventType: notifications.eventType }).from(notifications)
  expect(events.map(({ eventType }) => eventType)).toEqual(expect.arrayContaining([
    'ticket.submitted', 'ticket.approved', 'ticket.returned', 'ticket.commented',
  ]))
  const { header } = await login(f.app, seedUsers[0].email)
  const deliveries = await f.app.inject({ url: '/api/notification-deliveries?channel=in_app', headers: header })
  expect(deliveries.statusCode, deliveries.body).toBe(200)
  expect(deliveries.json().total).toBe(seedNotifications.length)
  const { items } = deliveries.json()
  expect(items.map(({ notificationId }: { notificationId: string }) => notificationId).sort())
    .toEqual(seedNotifications.map(({ id }) => id).sort())
  const dashboard = await f.app.inject({ url: '/api/dashboard/summary', headers: header })
  expect(dashboard.statusCode, dashboard.body).toBe(200)
  expect(dashboard.json().ticketTotal).toBe(seedTickets.length)
  expect(dashboard.json().statusDistribution.some(({ count }: { count: number }) => count > 0)).toBe(true)
})
