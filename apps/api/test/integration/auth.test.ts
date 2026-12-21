import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { users } from '../../src/db/schema.js'
import { DEMO_PASSWORD, seedUsers, seedProjects } from '../../src/db/seed-data.js'
import { hashPassword } from '../../src/lib/scrypt.js'
import { SESSION_SECONDS, signToken } from '../../src/lib/session.js'
import { login, makeApp } from '../helpers/app.js'

let f: Awaited<ReturnType<typeof makeApp>>
beforeAll(async () => { f = await makeApp() })
afterAll(async () => { await f?.close() })
const [admin, manager, member, , viewer] = seedUsers

it.each(seedUsers)('$email 登入成功並取得八小時 HttpOnly Cookie', async ({ id, email, name, role }) => {
  const response = await login(f.app, `  ${email.toUpperCase()} `)
  expect(response.user).toEqual({ id, email, name, role })
  for (const part of ['HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=28800']) {
    expect(response.setCookie).toContain(part)
  }
})

it('不存在帳號與密碼錯誤回應相同，不會設定 Cookie', async () => {
  const results = await Promise.all([admin.email, 'missing@example.com'].map((email) =>
    f.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: '輸入錯誤' } }),
  ))
  for (const result of results) {
    expect(result.statusCode).toBe(401)
    expect(result.headers['set-cookie']).toBeUndefined()
    expect(result.json()).toEqual({ error: { code: 'INVALID_CREDENTIALS', message: '帳號或密碼錯誤' } })
  }
})

it('登入欄位、Content-Type 與 JSON 格式錯誤回一致的驗證格式', async () => {
  const invalid = await f.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'bad' } })
  expect(invalid.statusCode).toBe(400)
  expect(invalid.json()).toMatchObject({ error: {
    code: 'VALIDATION_ERROR', details: [{ path: 'email', message: expect.any(String) }, { path: 'password', message: expect.any(String) }],
  } })
  for (const [type, payload] of [['application/json', '{'], ['text/plain', '{}'], ['application/x-www-form-urlencoded', 'email=none']]) {
    const response = await f.app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'content-type': type }, payload })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR', details: [{ path: 'body' }] } })
  }
})

it('Cookie 與 Bearer 皆可認證，Bearer 優先並拒絕竄改或過期的權杖', async () => {
  const { header, token } = await login(f.app, manager.email)
  expect((await f.app.inject({ url: '/api/projects', headers: header })).statusCode).toBe(200)
  for (const headers of [header, { authorization: `Bearer ${token}` }]) {
    const response = await f.app.inject({ url: '/api/auth/me', headers })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ user: { email: manager.email, role: manager.role } })
  }
  const [part1, part2, signature] = token.split('.')
  const tampered = [part1, part2, (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1)].join('.')
  const expired = await signToken(manager.id, f.config.jwtKey, new Date(Date.now() - (SESSION_SECONDS + 2) * 1000))
  for (const bearer of [tampered, expired, '']) {
    const response = await f.app.inject({ url: '/api/auth/me', headers: { ...header, authorization: `Bearer ${bearer}` } })
    expect(response.statusCode).toBe(401)
    expect(response.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } })
  }
})

it('角色變更於下一個請求生效，使用者刪除後原權杖失效', async () => {
  const { header } = await login(f.app, member.email)
  await f.db.update(users).set({ role: 'viewer' }).where(eq(users.id, member.id))
  try {
    const response = await f.app.inject({
      method: 'POST', url: '/api/tickets', headers: header,
      payload: { projectId: seedProjects[0].id, title: '應遭拒絕' },
    })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toMatchObject({ error: { code: 'FORBIDDEN' } })
  } finally {
    await f.db.update(users).set({ role: member.role }).where(eq(users.id, member.id))
  }
  const email = 'removed@example.com'
  const [created] = await f.db.insert(users)
    .values({ email, name: '暫時帳號', role: 'viewer', passwordHash: await hashPassword(DEMO_PASSWORD) })
    .returning({ id: users.id })
  const removed = await login(f.app, email)
  await f.db.delete(users).where(eq(users.id, created.id))
  const response = await f.app.inject({ url: '/api/auth/me', headers: removed.header })
  expect(response.statusCode).toBe(401)
  expect(response.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } })
})

it('有無登入皆可登出，回應清空並過期 Cookie', async () => {
  const { header } = await login(f.app, admin.email)
  for (const headers of [header, {}]) {
    const response = await f.app.inject({ method: 'POST', url: '/api/auth/logout', headers })
    expect(response.statusCode).toBe(204)
    const cleared = String(response.headers['set-cookie'])
    expect(cleared).toMatch(/^sdd_session=;/)
    expect(cleared).toContain('Thu, 01 Jan 1970 00:00:00 GMT')
    expect((await f.app.inject({ url: '/api/auth/me', headers: { cookie: cleared.split(';', 1)[0] } })).statusCode).toBe(401)
  }
})

it('viewer 可存取排序後的使用者摘要；未登入回 401', async () => {
  const { header } = await login(f.app, viewer.email)
  const result = await f.app.inject({ url: '/api/users', headers: header })
  expect(result.statusCode).toBe(200)
  expect(result.json().items).toEqual([...seedUsers].sort((a, b) => a.name < b.name ? -1 : 1))
  for (const url of ['/api/users', '/api/auth/me']) {
    const response = await f.app.inject(url)
    expect(response.statusCode).toBe(401)
    expect(response.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } })
  }
})
