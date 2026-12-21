import { commentDTOSchema, createCommentSchema } from '@sdd/shared'
import type { ZodTypeProvider } from '@fastify/type-provider-zod'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Database } from '../db/client.js'
import { auditActor, protectedRoute, resourceId } from '../plugins/auth.js'
import type { Authenticate } from '../plugins/auth.js'
import { createComment, deleteComment, listComments, loadComment } from '../services/comments.js'
import { loadTicket } from '../services/tickets.js'

export function registerCommentRoutes(app: FastifyInstance, db: Database, authenticate: Authenticate) {
  const routes = app.withTypeProvider<ZodTypeProvider>()
  const ticket = (id: string) => loadTicket(db, id)
  const comment = (id: string) => loadComment(db, id)

  routes.get('/api/tickets/:id/comments', {
    ...protectedRoute(authenticate, 'comment:read', ticket),
    schema: { response: { 200: z.object({ items: z.array(commentDTOSchema) }) } },
  }, async (request) => ({ items: await listComments(db, resourceId(request)) }))

  routes.post('/api/tickets/:id/comments', {
    ...protectedRoute(authenticate, 'comment:create', ticket),
    schema: { body: createCommentSchema, response: { 201: z.object({ comment: commentDTOSchema }) } },
  }, async (request, reply) => {
    const created = await createComment(db, resourceId(request), auditActor(request), request.body.body)
    return reply.code(201).send({ comment: created })
  })

  routes.delete('/api/comments/:id', protectedRoute(authenticate, 'comment:delete', comment), async (request, reply) => {
    await deleteComment(db, resourceId(request), auditActor(request))
    return reply.code(204).send()
  })
}
