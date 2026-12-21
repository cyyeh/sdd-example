import { TRANSITION_ACTIONS, TRANSITIONS, ticketTransitionDTOSchema, transitionBodySchema, transitionResultSchema } from '@sdd/shared'
import type { ZodTypeProvider } from '@fastify/type-provider-zod'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Database } from '../db/client.js'
import { auditActor, protectedRoute, resourceId } from '../plugins/auth.js'
import type { Authenticate } from '../plugins/auth.js'
import { loadTicket } from '../services/tickets.js'
import { listTransitions, transitionTicket } from '../services/workflow.js'

export function registerTransitionRoutes(app: FastifyInstance, db: Database, authenticate: Authenticate) {
  const routes = app.withTypeProvider<ZodTypeProvider>()
  const load = (id: string) => loadTicket(db, id)

  for (const action of TRANSITION_ACTIONS) {
    const route = protectedRoute(authenticate, TRANSITIONS[action].permission, load)
    routes.post(`/api/tickets/:id/transitions/${action}`, {
      ...route,
      preValidation: [...route.preValidation, async (request) => {
        // Fastify 驗證時會將 undefined 當成 null，此處只補上未提供的 body。
        if (request.body === undefined) request.body = {}
      }],
      schema: { body: transitionBodySchema(action), response: { 200: transitionResultSchema } },
    }, async (request) => transitionTicket(db, resourceId(request), auditActor(request), action, request.body.reason))
  }

  routes.get('/api/tickets/:id/transitions', {
    ...protectedRoute(authenticate, 'ticket:read', load),
    schema: { response: { 200: z.object({ items: z.array(ticketTransitionDTOSchema) }) } },
  }, async (request) => ({ items: await listTransitions(db, resourceId(request)) }))
}
