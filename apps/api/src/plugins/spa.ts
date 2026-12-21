import fastifyStatic from '@fastify/static'
import type { FastifyInstance } from 'fastify'
import { existsSync } from 'node:fs'
import { extname, join } from 'node:path'
import { ApiError } from './errors.js'

export function registerSpa(app: FastifyInstance, root: string) {
  const hasIndex = existsSync(join(root, 'index.html'))
  if (hasIndex) {
    app.register(fastifyStatic, { root, serve: false })
    const assets = join(root, 'assets')
    if (existsSync(assets)) {
      app.register(fastifyStatic, { root: assets, prefix: '/assets/', decorateReply: false })
    }
  }

  app.setNotFoundHandler(async (request, reply) => {
    const path = request.url.split('?', 1)[0]
    if (path === '/api' || path.startsWith('/api/')) throw new ApiError('NOT_FOUND')
    if (hasIndex && (request.method === 'GET' || request.method === 'HEAD') && !extname(path)) {
      return reply.sendFile('index.html', { maxAge: 0, immutable: false })
    }
    throw new ApiError('NOT_FOUND')
  })
}
