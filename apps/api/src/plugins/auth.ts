import { can, hasRolePermission, idSchema } from '@sdd/shared'
import type { Action, PermissionResource, UserSummary } from '@sdd/shared'
import { eq } from 'drizzle-orm'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { AppConfig } from '../config.js'
import type { Database } from '../db/client.js'
import { users } from '../db/schema.js'
import { verifyToken } from '../lib/session.js'
import { ApiError } from './errors.js'
import type { AuditActor } from '../services/audit.js'
import { validateJson } from './json.js'

export const SESSION_COOKIE = 'sdd_session'
export const userSummary = { id: users.id, email: users.email, name: users.name, role: users.role }

declare module 'fastify' {
  interface FastifyRequest {
    user: UserSummary | null
    resourceId: string | null
  }
}

export function currentUser(request: FastifyRequest): UserSummary {
  if (!request.user) throw new ApiError('UNAUTHENTICATED')
  return request.user
}

export function auditActor(request: FastifyRequest): AuditActor {
  const { id, name, role } = currentUser(request)
  return { id, name, role, ip: request.ip }
}

export function resourceId(request: FastifyRequest): string {
  if (!request.resourceId) throw new ApiError('NOT_FOUND')
  return request.resourceId
}

export function assertPermission(user: Pick<UserSummary, 'id' | 'role'>, action: Action, resource?: PermissionResource) {
  if (!can(user, action, resource)) throw new ApiError('FORBIDDEN')
}

export function registerAuth(app: FastifyInstance, db: Database, config: AppConfig) {
  app.decorateRequest('user', null)
  app.decorateRequest('resourceId', null)

  return async function authenticate(request: FastifyRequest) {
    const authorization = request.headers.authorization
    const bearer = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
    const token = authorization && /^Bearer\b/i.test(authorization)
      ? bearer
      : request.cookies[SESSION_COOKIE]
    if (!token) throw new ApiError('UNAUTHENTICATED')

    let subject: string
    try {
      subject = await verifyToken(token, config.jwtKey)
    } catch {
      throw new ApiError('UNAUTHENTICATED')
    }

    const [user] = await db.select(userSummary).from(users).where(eq(users.id, subject))
    if (!user) throw new ApiError('UNAUTHENTICATED')
    request.user = user
  }
}

type ResourceLoader = (id: string) => Promise<PermissionResource | undefined>

export function authorize(action: Action, load?: ResourceLoader) {
  return async (request: FastifyRequest) => {
    const user = currentUser(request)
    if (!hasRolePermission(user.role, action)) throw new ApiError('FORBIDDEN')
    let resource: PermissionResource | undefined
    if (load) {
      const parsed = idSchema.safeParse((request.params as { id?: string }).id)
      if (!parsed.success) throw new ApiError('NOT_FOUND')
      resource = await load(parsed.data)
      if (!resource) throw new ApiError('NOT_FOUND')
      request.resourceId = parsed.data
    }
    assertPermission(user, action, resource)
  }
}

export type Authenticate = ReturnType<typeof registerAuth>

export function protectedRoute(authenticate: Authenticate, action: Action, load?: ResourceLoader) {
  return { onRequest: authenticate, preValidation: [authorize(action, load), validateJson] }
}
