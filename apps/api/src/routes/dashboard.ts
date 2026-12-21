import { dashboardSummarySchema } from '@sdd/shared'
import type { ZodTypeProvider } from '@fastify/type-provider-zod'
import type { FastifyInstance } from 'fastify'
import type { Database } from '../db/client.js'
import { currentUser, protectedRoute } from '../plugins/auth.js'
import type { Authenticate } from '../plugins/auth.js'
import { getDashboardSummary } from '../services/dashboard.js'

export function registerDashboardRoutes(app: FastifyInstance, db: Database, authenticate: Authenticate) {
  app.withTypeProvider<ZodTypeProvider>().get('/api/dashboard/summary', {
    ...protectedRoute(authenticate, 'dashboard:read'),
    schema: { response: { 200: dashboardSummarySchema } },
  }, async (request) => getDashboardSummary(db, currentUser(request)))
}
