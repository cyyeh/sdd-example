import { z } from 'zod'
import { NOTIFICATION_CHANNELS, NOTIFICATION_DELIVERY_STATUSES, NOTIFICATION_EVENT_TYPES } from '../enums.js'
import { idSchema, paginationSchema, timestampSchema } from './common.js'

const channelSchema = z.enum(NOTIFICATION_CHANNELS, { error: '請選擇有效的投遞通道' })
const deliveryStatusSchema = z.enum(NOTIFICATION_DELIVERY_STATUSES, { error: '請選擇有效的投遞狀態' })
const filterTime = z.iso.datetime({ offset: true, error: '請輸入含時區的 ISO 時間' }).optional()

export const notificationQuerySchema = paginationSchema.extend({
  unreadOnly: z.stringbool({
    truthy: ['true'], falsy: ['false'], case: 'sensitive', error: '未讀篩選須為 true 或 false',
  }).default(false),
})

export const notificationDeliveryQuerySchema = paginationSchema.extend({
  notificationId: idSchema.optional(),
  channel: channelSchema.optional(),
  status: deliveryStatusSchema.optional(),
  from: filterTime,
  to: filterTime,
}).refine(({ from, to }) => !from || !to || Date.parse(from) <= Date.parse(to), {
  path: ['from'], message: '開始時間不可晚於結束時間',
})

export const notificationDTOSchema = z.object({
  id: idSchema,
  recipientId: idSchema,
  eventType: z.enum(NOTIFICATION_EVENT_TYPES),
  title: z.string(),
  body: z.string(),
  ticketId: idSchema.nullable(),
  projectId: idSchema.nullable(),
  actorId: idSchema.nullable(),
  readAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
})

export const notificationDeliveryDTOSchema = z.object({
  id: idSchema,
  notificationId: idSchema,
  channel: channelSchema,
  status: deliveryStatusSchema,
  provider: z.literal('local-simulator'),
  recipientAddress: z.string(),
  error: z.string().nullable(),
  createdAt: timestampSchema,
})

export const notificationUnreadCountSchema = z.object({ count: z.int().nonnegative() })
export const notificationReadAllSchema = z.object({ updated: z.int().nonnegative() })

export type NotificationQuery = z.output<typeof notificationQuerySchema>
export type NotificationDeliveryQuery = z.output<typeof notificationDeliveryQuerySchema>
export type NotificationDTO = z.infer<typeof notificationDTOSchema>
export type NotificationDeliveryDTO = z.infer<typeof notificationDeliveryDTOSchema>
