import { z } from 'zod'
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES, ROLES } from '../enums.js'
import { commaSeparated, idSchema, searchQuerySchema, timestampSchema } from './common.js'
import { ticketStatusSchema } from './ticket.js'

const filterTime = z.iso.datetime({ offset: true, error: '請輸入含時區的 ISO 時間' }).optional()

export const auditQuerySchema = searchQuerySchema.extend({
  actorId: idSchema.optional(),
  action: commaSeparated(z.enum(AUDIT_ACTIONS, { error: '請選擇有效的稽核動作' })),
  targetType: commaSeparated(z.enum(AUDIT_TARGET_TYPES, { error: '請選擇有效的對象類型' })),
  targetId: idSchema.optional(),
  projectId: idSchema.optional(),
  from: filterTime,
  to: filterTime,
}).refine(({ from, to }) => !from || !to || Date.parse(from) <= Date.parse(to), {
  path: ['from'], message: '開始時間不可晚於結束時間',
})

export const auditLogDTOSchema = z.object({
  id: idSchema,
  occurredAt: timestampSchema,
  actor: z.object({ id: idSchema.nullable(), name: z.string(), role: z.enum(ROLES) }).nullable(),
  action: z.enum(AUDIT_ACTIONS),
  targetType: z.enum(AUDIT_TARGET_TYPES),
  targetId: idSchema.nullable(),
  targetLabel: z.string(),
  projectId: idSchema.nullable(),
  fromStatus: ticketStatusSchema.nullable(),
  toStatus: ticketStatusSchema.nullable(),
  reason: z.string().nullable(),
  details: z.record(z.string(), z.unknown()),
  ip: z.string().nullable(),
})

export type AuditQuery = z.output<typeof auditQuerySchema>
export type AuditLogDTO = z.infer<typeof auditLogDTOSchema>
