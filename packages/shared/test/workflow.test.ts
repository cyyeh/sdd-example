import { expect, it } from 'vitest'
import {
  AUDIT_ACTIONS, AUDIT_ACTION_LABELS, AUDIT_TARGET_TYPES, AUDIT_TARGET_TYPE_LABELS,
  ROLES, TERMINAL_STATUSES, TICKET_STATUSES, TRANSITION_ACTIONS, TRANSITION_LABELS,
  auditQuerySchema, availableTransitions, can, canDeleteTicket, canEditTicket, canTransitionFrom,
  lockedFields, transitionBodySchema, updateTicketSchema,
} from '@sdd/shared'
import type { EditableField, TicketStatus, TransitionAction } from '@sdd/shared'

const byStatus: Record<TicketStatus, TransitionAction[]> = {
  draft: ['submit'], submitted: ['start_review', 'return'], in_review: ['approve', 'reject', 'return'],
  approved: ['start_work'], rejected: [], in_progress: ['complete'], done: [],
}

it.each(TICKET_STATUSES.flatMap((status) => TRANSITION_ACTIONS.map((action) => ({ status, action }))))(
  '$status → $action', ({ status, action }) => expect(canTransitionFrom(action, status)).toBe(byStatus[status].includes(action)),
)

const relations = ['reporter', 'assignee', 'other', 'both'] as const
it.each(ROLES.flatMap((role) => TICKET_STATUSES.flatMap((status) => relations.map((relation) => ({ role, status, relation })))))(
  '$role $status $relation',
  ({ role, status, relation }) => {
    const user = { id: 'user', role }
    const own = relation === 'reporter' || relation === 'both'
    const assigned = relation === 'assignee' || relation === 'both'
    const reporter = { id: own ? user.id : 'other' }
    const assignee = assigned ? { id: user.id } : null
    const isReviewer = role === 'admin' || role === 'manager'
    const canSubmit = role === 'admin' || (role !== 'viewer' && own)
    const canWork = isReviewer || (role === 'member' && assigned)
    const canReview = isReviewer && !own
    const expected = byStatus[status].filter((action) => {
      if (action === 'submit') return canSubmit
      if (action === 'start_work' || action === 'complete') return canWork
      return canReview
    })
    const ticket = { status, reporter, assignee }
    expect(can(user, 'ticket:submit', ticket)).toBe(canSubmit)
    expect(can(user, 'ticket:work', ticket)).toBe(canWork)
    expect(can(user, 'ticket:review', ticket)).toBe(canReview)
    expect(availableTransitions(user, ticket)).toEqual(expected)
    expect(canDeleteTicket(user, ticket)).toBe(isReviewer || (role === 'member' && own && status === 'draft'))
    expect(canEditTicket(user, ticket)).toBe(
      (isReviewer || (role === 'member' && (own || assigned))) && ['draft', 'approved', 'in_progress'].includes(status),
    )
  },
)

it.each(TICKET_STATUSES)('依狀態限制欄位 %s', (status) => {
  const content: EditableField[] = ['title', 'description', 'type']
  const execution: EditableField[] = ['priority', 'assigneeId', 'dueDate']
  const locked = status === 'draft' ? [] : ['approved', 'in_progress'].includes(status) ? content : [...content, ...execution]
  expect(lockedFields(status, [...content, ...execution])).toEqual(locked)
})

it('終止狀態與繁體中文標籤', () => {
  expect(TERMINAL_STATUSES).toEqual(['rejected', 'done'])
  for (const label of [
    ...TRANSITION_ACTIONS.map((key) => TRANSITION_LABELS[key]),
    ...AUDIT_ACTIONS.map((key) => AUDIT_ACTION_LABELS[key]),
    ...AUDIT_TARGET_TYPES.map((key) => AUDIT_TARGET_TYPE_LABELS[key]),
  ]) expect(label).toMatch(/\p{Script=Han}/u)
})

it.each(TRANSITION_ACTIONS)('驗證轉換原因 %s', (action) => {
  const schema = transitionBodySchema(action)
  const required = action === 'reject' || action === 'return'
  for (const value of [undefined, {}, { reason: '  ' }]) {
    const parsed = schema.safeParse(value)
    expect(parsed.success).toBe(!required)
    if (parsed.success) expect(parsed.data.reason).toBeUndefined()
    else expect(parsed.error.issues[0].path).toEqual(['reason'])
  }
  expect(schema.parse({ reason: ' 補充說明 ' }).reason).toBe('補充說明')
  expect(schema.safeParse({ reason: '字'.repeat(1000) }).success).toBe(true)
  for (const value of [null, { reason: '字'.repeat(1001) }, { reason: '有效', status: 'done' }, { reason: '\u0000' }]) {
    expect(schema.safeParse(value).success).toBe(false)
  }
})

it('稽核查詢支援多選、時區與分頁，PATCH 拒絕狀態', () => {
  expect(auditQuerySchema.parse({
    action: 'auth.login,ticket.transition', targetType: 'user, ticket', q: ' 審批 ',
    from: '2026-12-20T12:00:00+08:00', to: '2026-12-20T06:00:00Z',
  })).toMatchObject({
    action: ['auth.login', 'ticket.transition'], targetType: ['user', 'ticket'], q: '審批', page: 1, pageSize: 20,
  })
  for (const query of [
    { action: 'unknown' }, { targetType: 'unknown' }, { from: '2026-12-20T12:00:00' },
    { from: '2026-12-20T12:00:00Z', to: '2026-12-20T12:00:00+08:00' },
  ]) expect(auditQuerySchema.safeParse(query).success).toBe(false)
  expect(updateTicketSchema.safeParse({ status: 'draft' }).success).toBe(false)
})
