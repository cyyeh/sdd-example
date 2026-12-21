import { createProjectSchema, pageSchema, projectDTOSchema, projectQuerySchema, updateProjectSchema } from '@sdd/shared'
import type { ZodTypeProvider } from '@fastify/type-provider-zod'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Database } from '../db/client.js'
import { auditActor, protectedRoute, resourceId } from '../plugins/auth.js'
import type { Authenticate } from '../plugins/auth.js'
import { createProject, deleteProject, getProject, listProjects, loadProject, updateProject } from '../services/projects.js'

export function registerProjectRoutes(app: FastifyInstance, db: Database, authenticate: Authenticate) {
  const routes = app.withTypeProvider<ZodTypeProvider>()
  const load = (id: string) => loadProject(db, id)
  const projectResponse = z.object({ project: projectDTOSchema })

  routes.get('/api/projects', {
    ...protectedRoute(authenticate, 'project:read'),
    schema: { querystring: projectQuerySchema, response: { 200: pageSchema(projectDTOSchema) } },
  }, async (request) => listProjects(db, request.query))

  routes.post('/api/projects', {
    ...protectedRoute(authenticate, 'project:create'),
    schema: { body: createProjectSchema, response: { 201: projectResponse } },
  }, async (request, reply) => {
    const project = await createProject(db, auditActor(request), request.body)
    return reply.code(201).send({ project })
  })

  routes.get('/api/projects/:id', {
    ...protectedRoute(authenticate, 'project:read', load),
    schema: { response: { 200: projectResponse } },
  }, async (request) => ({ project: await getProject(db, resourceId(request)) }))

  routes.patch('/api/projects/:id', {
    ...protectedRoute(authenticate, 'project:update', load),
    schema: { body: updateProjectSchema, response: { 200: projectResponse } },
  }, async (request) => ({ project: await updateProject(db, resourceId(request), auditActor(request), request.body) }))

  routes.delete('/api/projects/:id', protectedRoute(authenticate, 'project:delete', load), async (request, reply) => {
    await deleteProject(db, resourceId(request), auditActor(request))
    return reply.code(204).send()
  })
}
