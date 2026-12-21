import {
  AUDIT_ACTIONS, AUDIT_TARGET_TYPES, NOTIFICATION_CHANNELS, NOTIFICATION_DELIVERY_STATUSES,
  NOTIFICATION_EVENT_TYPES, ROLES, TICKET_PRIORITIES, TICKET_STATUSES, TICKET_TYPES, TRANSITION_ACTIONS,
} from '@sdd/shared'
import { sql } from 'drizzle-orm'
import { check, date, index, jsonb, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core'

const id = () => uuid('id').defaultRandom().primaryKey()
const createdAt = () => timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
const enumList = (values: readonly string[]) => sql.join(values.map((value) => sql.raw(`'${value}'`)), sql`, `)

export const users = pgTable('users', {
  id: id(),
  email: varchar('email', { length: 254 }).notNull().unique('users_email_unique'),
  name: varchar('name', { length: 100 }).notNull(),
  passwordHash: text('password_hash').notNull(),
  role: varchar('role', { length: 16, enum: ROLES }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  check('users_role_check', sql`${table.role} in (${enumList(ROLES)})`),
])

export const projects = pgTable('projects', {
  id: id(),
  key: varchar('key', { length: 10 }).notNull().unique('projects_key_unique'),
  name: varchar('name', { length: 100 }).notNull(),
  description: text('description').default('').notNull(),
  ownerId: uuid('owner_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const tickets = pgTable('tickets', {
  id: id(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  title: varchar('title', { length: 200 }).notNull(),
  description: text('description').default('').notNull(),
  type: varchar('type', { length: 16, enum: TICKET_TYPES }).default('task').notNull(),
  priority: varchar('priority', { length: 16, enum: TICKET_PRIORITIES }).default('medium').notNull(),
  status: varchar('status', { length: 32, enum: TICKET_STATUSES }).default('draft').notNull(),
  reporterId: uuid('reporter_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  assigneeId: uuid('assignee_id').references(() => users.id, { onDelete: 'set null' }),
  dueDate: date('due_date'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  check('tickets_type_check', sql`${table.type} in (${enumList(TICKET_TYPES)})`),
  check('tickets_priority_check', sql`${table.priority} in (${enumList(TICKET_PRIORITIES)})`),
  check('tickets_status_check', sql`${table.status} in (${enumList(TICKET_STATUSES)})`),
  index('tickets_project_id_idx').on(table.projectId),
  index('tickets_status_idx').on(table.status),
  index('tickets_assignee_id_idx').on(table.assigneeId),
  index('tickets_reporter_id_idx').on(table.reporterId),
  index('tickets_updated_at_idx').on(table.updatedAt.desc()),
])

export const ticketComments = pgTable('ticket_comments', {
  id: id(),
  ticketId: uuid('ticket_id').notNull().references(() => tickets.id, { onDelete: 'cascade' }),
  authorId: uuid('author_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  body: text('body').notNull(),
  createdAt: createdAt(),
}, (table) => [
  index('ticket_comments_ticket_id_created_at_idx').on(table.ticketId, table.createdAt),
])

export const ticketTransitions = pgTable('ticket_transitions', {
  id: id(),
  ticketId: uuid('ticket_id').notNull().references(() => tickets.id, { onDelete: 'cascade' }),
  action: varchar('action', { length: 32, enum: TRANSITION_ACTIONS }).notNull(),
  fromStatus: varchar('from_status', { length: 32, enum: TICKET_STATUSES }).notNull(),
  toStatus: varchar('to_status', { length: 32, enum: TICKET_STATUSES }).notNull(),
  reason: text('reason'),
  actorId: uuid('actor_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  actorRole: varchar('actor_role', { length: 16, enum: ROLES }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).default(sql`clock_timestamp()`).notNull(),
}, (table) => [
  check('ticket_transitions_action_check', sql`${table.action} in (${enumList(TRANSITION_ACTIONS)})`),
  check('ticket_transitions_from_status_check', sql`${table.fromStatus} in (${enumList(TICKET_STATUSES)})`),
  check('ticket_transitions_to_status_check', sql`${table.toStatus} in (${enumList(TICKET_STATUSES)})`),
  check('ticket_transitions_actor_role_check', sql`${table.actorRole} in (${enumList(ROLES)})`),
  index('ticket_transitions_ticket_id_created_at_idx').on(table.ticketId, table.createdAt),
])

export const auditLogs = pgTable('audit_logs', {
  id: id(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).default(sql`clock_timestamp()`).notNull(),
  actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
  actorName: varchar('actor_name', { length: 100 }),
  actorRole: varchar('actor_role', { length: 16, enum: ROLES }),
  action: varchar('action', { length: 64, enum: AUDIT_ACTIONS }).notNull(),
  targetType: varchar('target_type', { length: 16, enum: AUDIT_TARGET_TYPES }).notNull(),
  targetId: uuid('target_id'),
  targetLabel: varchar('target_label', { length: 254 }).notNull(),
  projectId: uuid('project_id'),
  fromStatus: varchar('from_status', { length: 32, enum: TICKET_STATUSES }),
  toStatus: varchar('to_status', { length: 32, enum: TICKET_STATUSES }),
  reason: text('reason'),
  details: jsonb('details').$type<Record<string, unknown>>().default({}).notNull(),
  ip: varchar('ip', { length: 64 }),
}, (table) => [
  check('audit_logs_action_check', sql`${table.action} in (${enumList(AUDIT_ACTIONS)})`),
  check('audit_logs_target_type_check', sql`${table.targetType} in (${enumList(AUDIT_TARGET_TYPES)})`),
  index('audit_logs_occurred_at_id_idx').on(table.occurredAt.desc(), table.id.desc()),
  index('audit_logs_target_idx').on(table.targetType, table.targetId),
  index('audit_logs_actor_id_idx').on(table.actorId),
  index('audit_logs_project_id_idx').on(table.projectId),
  index('audit_logs_action_idx').on(table.action),
])

export const notifications = pgTable('notifications', {
  id: id(),
  recipientId: uuid('recipient_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  eventType: varchar('event_type', { length: 64, enum: NOTIFICATION_EVENT_TYPES }).notNull(),
  title: varchar('title', { length: 200 }).notNull(),
  body: text('body').notNull(),
  ticketId: uuid('ticket_id'),
  projectId: uuid('project_id'),
  actorId: uuid('actor_id'),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).default(sql`clock_timestamp()`).notNull(),
}, (table) => [
  check('notifications_event_type_check', sql`${table.eventType} in (${enumList(NOTIFICATION_EVENT_TYPES)})`),
  index('notifications_recipient_created_at_id_idx').on(table.recipientId, table.createdAt.desc(), table.id.desc()),
  index('notifications_unread_recipient_idx').on(table.recipientId).where(sql`${table.readAt} is null`),
])

export const notificationDeliveries = pgTable('notification_deliveries', {
  id: id(),
  notificationId: uuid('notification_id').notNull().references(() => notifications.id, { onDelete: 'cascade' }),
  channel: varchar('channel', { length: 16, enum: NOTIFICATION_CHANNELS }).notNull(),
  status: varchar('status', { length: 32, enum: NOTIFICATION_DELIVERY_STATUSES }).notNull(),
  provider: varchar('provider', { length: 64, enum: ['local-simulator'] }).notNull(),
  recipientAddress: varchar('recipient_address', { length: 254 }).notNull(),
  error: text('error'),
  createdAt: timestamp('created_at', { withTimezone: true }).default(sql`clock_timestamp()`).notNull(),
}, (table) => [
  check('notification_deliveries_channel_check', sql`${table.channel} in (${enumList(NOTIFICATION_CHANNELS)})`),
  check('notification_deliveries_status_check', sql`${table.status} in (${enumList(NOTIFICATION_DELIVERY_STATUSES)})`),
  check('notification_deliveries_provider_check', sql`${table.provider} = 'local-simulator'`),
  index('notification_deliveries_created_at_id_idx').on(table.createdAt.desc(), table.id.desc()),
  index('notification_deliveries_notification_id_idx').on(table.notificationId),
  index('notification_deliveries_channel_idx').on(table.channel),
])
