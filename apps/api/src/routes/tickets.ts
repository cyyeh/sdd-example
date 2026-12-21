import { createTicketSchema, pageSchema, ticketDTOSchema, ticketQuerySchema, updateTicketSchema } from '@sdd/shared'
import type { ZodTypeProvider } from '@fastify/type-provider-zod'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Database } from '../db/client.js'
import { auditActor, protectedRoute, resourceId } from '../plugins/auth.js'
import type { Authenticate } from '../plugins/auth.js'
import { createTicket, deleteTicket, getTicket, listTickets, loadTicket, updateTicket } from '../services/tickets.js'

export function registerTicketRoutes(app: FastifyInstance, db: Database, authenticate: Authenticate) {
  const routes = app.withTypeProvider<ZodTypeProvider>()
  const load = (id: string) => loadTicket(db, id)
  const ticketResponse = z.object({ ticket: ticketDTOSchema })

  routes.get('/api/tickets', {
    ...protectedRoute(authenticate, 'ticket:read'),
    schema: { querystring: ticketQuerySchema, response: { 200: pageSchema(ticketDTOSchema) } },
  }, async (request) => listTickets(db, request.query))

  routes.post('/api/tickets', {
    ...protectedRoute(authenticate, 'ticket:create'),
    schema: { body: createTicketSchema, response: { 201: ticketResponse } },
  }, async (request, reply) => {
    const ticket = await createTicket(db, auditActor(request), request.body)
    return reply.code(201).send({ ticket })
  })

  routes.get('/api/tickets/:id', {
    ...protectedRoute(authenticate, 'ticket:read', load),
    schema: { response: { 200: ticketResponse } },
  }, async (request) => ({ ticket: await getTicket(db, resourceId(request)) }))

  routes.patch('/api/tickets/:id', {
    ...protectedRoute(authenticate, 'ticket:update', load),
    schema: { body: updateTicketSchema, response: { 200: ticketResponse } },
  }, async (request) => ({
    ticket: await updateTicket(db, resourceId(request), auditActor(request), request.body),
  }))

  routes.delete('/api/tickets/:id', protectedRoute(authenticate, 'ticket:delete', load), async (request, reply) => {
    await deleteTicket(db, resourceId(request), auditActor(request))
    return reply.code(204).send()
  })
}
