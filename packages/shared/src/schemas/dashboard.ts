import { z } from 'zod'
import { AUDIT_ACTIONS, NOTIFICATION_EVENT_TYPES, TICKET_STATUSES } from '../enums.js'
import { idSchema, timestampSchema } from './common.js'
import { ticketPrioritySchema, ticketStatusSchema } from './ticket.js'

const count = z.int().nonnegative()
const distribution = z.array(z.object({ status: ticketStatusSchema, count }))
  .length(TICKET_STATUSES.length, '狀態分佈須涵蓋七種狀態')
  .refine((items) => new Set(items.map(({ status }) => status)).size === items.length, '狀態不可重複')

export const dashboardSummarySchema = z.object({
  generatedAt: timestampSchema,
  ticketTotal: count,
  statusDistribution: distribution,
  projectProgress: z.array(z.object({
    projectId: idSchema,
    projectKey: z.string(),
    projectName: z.string(),
    total: count,
    byStatus: distribution,
  })),
  pendingItems: z.array(z.object({
    ticketId: idSchema,
    title: z.string(),
    status: ticketStatusSchema,
    projectKey: z.string(),
    priority: ticketPrioritySchema,
    updatedAt: timestampSchema,
  })).max(10),
  approvalRatio: z.object({
    approved: count,
    rejected: count,
    approvalRate: z.number().min(0).max(1).nullable(),
  }),
  recentActivity: z.array(z.object({
    id: idSchema,
    occurredAt: timestampSchema,
    summary: z.string(),
    ticketId: idSchema.nullable(),
    action: z.union([z.enum(AUDIT_ACTIONS), z.enum(NOTIFICATION_EVENT_TYPES)]).nullable(),
  })).max(10),
})

export type DashboardSummary = z.infer<typeof dashboardSummarySchema>
