import { z } from 'zod'
import { TICKET_PRIORITIES, TICKET_STATUSES, TICKET_TYPES } from '../enums.js'
import { commaSeparated, descriptionField, idSchema, searchQuerySchema, strictBodyError, textField, timestampSchema } from './common.js'
import { projectRefSchema } from './project.js'
import { userRefSchema } from './user.js'

export const TICKET_SORTS = ['createdAt', '-createdAt', 'updatedAt', '-updatedAt', 'priority', '-priority', 'dueDate', '-dueDate'] as const
export const ticketTypeSchema = z.enum(TICKET_TYPES, { error: '請選擇有效的工單類型' })
export const ticketPrioritySchema = z.enum(TICKET_PRIORITIES, { error: '請選擇有效的優先度' })
export const ticketStatusSchema = z.enum(TICKET_STATUSES, { error: '請選擇有效的工單狀態' })
export const dueDateSchema = z.iso.date({ error: '請輸入有效的日期，格式為 YYYY-MM-DD' })
  .refine((value) => !value.startsWith('0000-'), '年份必須大於 0000').nullable()

const title = textField('標題', 200)
const description = descriptionField(10_000)
const assigneeId = idSchema.nullable().optional()

export const createTicketSchema = z.strictObject({
  projectId: idSchema, title, description: description.default(''),
  type: ticketTypeSchema.default('task'), priority: ticketPrioritySchema.default('medium'),
  assigneeId, dueDate: dueDateSchema.optional(),
}, strictBodyError)

export const updateTicketSchema = z.strictObject({
  title: title.optional(), description: description.optional(),
  type: ticketTypeSchema.optional(), priority: ticketPrioritySchema.optional(),
  assigneeId, dueDate: dueDateSchema.optional(),
}, strictBodyError)

export const ticketQuerySchema = searchQuerySchema.extend({
  projectId: idSchema.optional(),
  status: commaSeparated(ticketStatusSchema),
  priority: commaSeparated(ticketPrioritySchema),
  type: commaSeparated(ticketTypeSchema),
  assigneeId: z.union([z.literal('none'), idSchema], { error: '請選擇有效的負責人' }).optional(),
  reporterId: idSchema.optional(),
  sort: z.enum(TICKET_SORTS, { error: '請選擇有效的排序方式' }).default('-updatedAt'),
})

export const ticketDTOSchema = z.object({
  id: idSchema,
  project: projectRefSchema,
  title: z.string(),
  description: z.string(),
  type: ticketTypeSchema,
  priority: ticketPrioritySchema,
  status: ticketStatusSchema,
  reporter: userRefSchema,
  assignee: userRefSchema.nullable(),
  dueDate: dueDateSchema,
  commentCount: z.int(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
})

export type CreateTicketInput = z.input<typeof createTicketSchema>
export type UpdateTicketInput = z.input<typeof updateTicketSchema>
export type TicketQuery = z.output<typeof ticketQuerySchema>
export type TicketDTO = z.infer<typeof ticketDTOSchema>
