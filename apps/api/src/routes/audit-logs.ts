import { auditLogDTOSchema, auditQuerySchema, pageSchema } from '@sdd/shared'
import type { ZodTypeProvider } from '@fastify/type-provider-zod'
import type { FastifyInstance } from 'fastify'
import type { Database } from '../db/client.js'
import { protectedRoute } from '../plugins/auth.js'
import type { Authenticate } from '../plugins/auth.js'
import { listAuditLogs } from '../services/audit.js'

export function registerAuditLogRoutes(app: FastifyInstance, db: Database, authenticate: Authenticate) {
  app.withTypeProvider<ZodTypeProvider>().get('/api/audit-logs', {
    ...protectedRoute(authenticate, 'audit:read'),
    schema: { querystring: auditQuerySchema, response: { 200: pageSchema(auditLogDTOSchema) } },
  }, async (request) => listAuditLogs(db, request.query))
}
