import { authResponseSchema, loginSchema, userSummarySchema } from '@sdd/shared'
import type { ZodTypeProvider } from '@fastify/type-provider-zod'
import { asc, eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { AppConfig } from '../config.js'
import type { Database } from '../db/client.js'
import { users } from '../db/schema.js'
import { verifyPassword } from '../lib/scrypt.js'
import { SESSION_SECONDS, signToken } from '../lib/session.js'
import { auditActor, currentUser, protectedRoute, SESSION_COOKIE, userSummary } from '../plugins/auth.js'
import type { Authenticate } from '../plugins/auth.js'
import { ApiError } from '../plugins/errors.js'
import { validateJson } from '../plugins/json.js'
import { recordAudit } from '../services/audit.js'

export function registerAuthRoutes(app: FastifyInstance, db: Database, config: AppConfig, authenticate: Authenticate) {
  const routes = app.withTypeProvider<ZodTypeProvider>()
  const cookieOptions = { path: '/', httpOnly: true, sameSite: 'lax', secure: config.cookieSecure } as const

  routes.post('/api/auth/login', {
    schema: { body: loginSchema, response: { 200: authResponseSchema } },
    preValidation: validateJson,
  }, async (request, reply) => {
    const { email, password } = request.body
    const [account] = await db.select({ ...userSummary, passwordHash: users.passwordHash }).from(users)
      .where(eq(users.email, email))
    const valid = await verifyPassword(password, account?.passwordHash)
    if (!account || !valid) {
      await recordAudit(db, null, {
        action: 'auth.login_failed', targetType: 'user', targetId: null, targetLabel: email,
        details: { email },
      }, request.ip)
      throw new ApiError('INVALID_CREDENTIALS')
    }

    const { id, name, role } = account
    const token = await signToken(id, config.jwtKey)
    await recordAudit(db, { id, name, role, ip: request.ip }, {
      action: 'auth.login', targetType: 'user', targetId: id, targetLabel: email,
    })
    reply.setCookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_SECONDS })
    return { user: { id, email, name, role } }
  })

  routes.post('/api/auth/logout', { preValidation: validateJson }, async (request, reply) => {
    try {
      await authenticate(request)
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'UNAUTHENTICATED') throw error
    }
    if (request.user) {
      await recordAudit(db, auditActor(request), {
        action: 'auth.logout', targetType: 'user', targetId: request.user.id, targetLabel: request.user.email,
      })
    }
    return reply.clearCookie(SESSION_COOKIE, cookieOptions).code(204).send()
  })

  routes.get('/api/auth/me', {
    onRequest: authenticate, schema: { response: { 200: authResponseSchema } },
  }, async (request) => ({ user: currentUser(request) }))

  routes.get('/api/users', {
    ...protectedRoute(authenticate, 'user:read'),
    schema: { response: { 200: z.object({ items: z.array(userSummarySchema) }) } },
  }, async () => ({ items: await db.select(userSummary).from(users).orderBy(asc(users.name), asc(users.id)) }))
}
