import cookie from '@fastify/cookie'
import { serializerCompiler, validatorCompiler } from '@fastify/type-provider-zod'
import Fastify from 'fastify'
import type { Writable } from 'node:stream'
import type { AppConfig } from './config.js'
import type { Database } from './db/client.js'
import { registerAuth } from './plugins/auth.js'
import { registerErrors } from './plugins/errors.js'
import { registerJson } from './plugins/json.js'
import { registerSpa } from './plugins/spa.js'
import { registerAuditLogRoutes } from './routes/audit-logs.js'
import { registerTransitionRoutes } from './routes/transitions.js'
import { registerAuthRoutes } from './routes/auth.js'
import { registerCommentRoutes } from './routes/comments.js'
import { registerNotificationRoutes } from './routes/notifications.js'
import { registerDashboardRoutes } from './routes/dashboard.js'
import { registerHealth } from './routes/health.js'
import { registerProjectRoutes } from './routes/projects.js'
import { registerTicketRoutes } from './routes/tickets.js'

export function buildApp({ db, config, logStream }: {
  db: Database
  config: AppConfig
  logStream?: Writable
}) {
  const app = Fastify({
    logger: {
      level: config.logLevel,
      stream: logStream,
      redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
    },
  })
  if (config.ephemeralJwtKey) {
    app.log.warn('未設定 JWT_SECRET，重啟後既有工作階段將失效')
  }

  app.register(cookie)
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  registerErrors(app)
  registerJson(app)

  const authenticate = registerAuth(app, db, config)
  registerHealth(app, db)
  registerAuthRoutes(app, db, config, authenticate)
  registerProjectRoutes(app, db, authenticate)
  registerTicketRoutes(app, db, authenticate)
  registerCommentRoutes(app, db, authenticate)
  registerTransitionRoutes(app, db, authenticate)
  registerAuditLogRoutes(app, db, authenticate)
  registerNotificationRoutes(app, db, authenticate)
  registerDashboardRoutes(app, db, authenticate)
  registerSpa(app, config.webDistDir)
  return app
}
