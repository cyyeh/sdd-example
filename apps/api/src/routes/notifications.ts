import {
  hasRolePermission, notificationDeliveryDTOSchema, notificationDeliveryQuerySchema, notificationDTOSchema,
  notificationQuerySchema, notificationReadAllSchema, notificationUnreadCountSchema, pageSchema,
} from '@sdd/shared'
import type { ZodTypeProvider } from '@fastify/type-provider-zod'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Database } from '../db/client.js'
import { currentUser, protectedRoute } from '../plugins/auth.js'
import type { Authenticate } from '../plugins/auth.js'
import { ApiError } from '../plugins/errors.js'
import { validateJson } from '../plugins/json.js'
import {
  listNotificationDeliveries, listNotifications, markAllNotificationsRead, markNotificationRead, unreadNotificationCount,
} from '../services/notifications.js'

export function registerNotificationRoutes(app: FastifyInstance, db: Database, authenticate: Authenticate) {
  const api = app.withTypeProvider<ZodTypeProvider>()
  // 收件人範圍由每項服務的查詢限制，單筆讀取時也不能探測他人的通知。
  const ownRoute = (action: 'notification:read' | 'notification:mark_read') => ({
    onRequest: authenticate,
    preValidation: [async (request: FastifyRequest) => {
      if (!hasRolePermission(currentUser(request).role, action)) throw new ApiError('FORBIDDEN')
    }, validateJson],
  })

  api.get('/api/notifications', {
    ...ownRoute('notification:read'),
    schema: { querystring: notificationQuerySchema, response: { 200: pageSchema(notificationDTOSchema) } },
  }, async (request) => listNotifications(db, currentUser(request).id, request.query))

  api.get('/api/notifications/unread-count', {
    ...ownRoute('notification:read'),
    schema: { response: { 200: notificationUnreadCountSchema } },
  }, async (request) => unreadNotificationCount(db, currentUser(request).id))

  api.post('/api/notifications/read-all', {
    ...ownRoute('notification:mark_read'),
    schema: { response: { 200: notificationReadAllSchema } },
  }, async (request) => markAllNotificationsRead(db, currentUser(request).id))

  api.patch<{ Params: { id: string } }>('/api/notifications/:id/read', {
    ...ownRoute('notification:mark_read'),
    schema: { response: { 200: notificationDTOSchema } },
  }, async (request) => markNotificationRead(db, currentUser(request), request.params.id))

  api.get('/api/notification-deliveries', {
    ...protectedRoute(authenticate, 'notification:delivery_read'),
    schema: { querystring: notificationDeliveryQuerySchema, response: { 200: pageSchema(notificationDeliveryDTOSchema) } },
  }, async (request) => listNotificationDeliveries(db, request.query))
}
