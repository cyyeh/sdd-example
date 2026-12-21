import { TRANSITION_ACTIONS } from './enums.js'
import type { Role, TicketStatus, TransitionAction } from './enums.js'
import { can } from './permissions.js'
import type { PermissionResource } from './permissions.js'
import type { UpdateTicketInput } from './schemas/ticket.js'

export const TRANSITIONS: Record<TransitionAction, {
  from: readonly TicketStatus[]
  to: TicketStatus
  permission: 'ticket:submit' | 'ticket:review' | 'ticket:work'
  reasonRequired: boolean
}> = {
  submit: { from: ['draft'], to: 'submitted', permission: 'ticket:submit', reasonRequired: false },
  start_review: { from: ['submitted'], to: 'in_review', permission: 'ticket:review', reasonRequired: false },
  approve: { from: ['in_review'], to: 'approved', permission: 'ticket:review', reasonRequired: false },
  reject: { from: ['in_review'], to: 'rejected', permission: 'ticket:review', reasonRequired: true },
  return: { from: ['submitted', 'in_review'], to: 'draft', permission: 'ticket:review', reasonRequired: true },
  start_work: { from: ['approved'], to: 'in_progress', permission: 'ticket:work', reasonRequired: false },
  complete: { from: ['in_progress'], to: 'done', permission: 'ticket:work', reasonRequired: false },
}

export type EditableField = keyof UpdateTicketInput
const workFields = ['assigneeId', 'priority', 'dueDate'] as const
export const EDITABLE_FIELDS: Record<TicketStatus, readonly EditableField[]> = {
  draft: ['title', 'description', 'type', ...workFields],
  submitted: [],
  in_review: [],
  approved: workFields,
  rejected: [],
  in_progress: workFields,
  done: [],
}

export const TERMINAL_STATUSES = ['rejected', 'done'] as const

type Actor = { id: string; role: Role }
type TicketResource = PermissionResource & { status: TicketStatus }

export function canTransitionFrom(action: TransitionAction, status: TicketStatus): boolean {
  return TRANSITIONS[action].from.includes(status)
}

export function availableTransitions(user: Actor, ticket: TicketResource): TransitionAction[] {
  return TRANSITION_ACTIONS.filter((action) =>
    canTransitionFrom(action, ticket.status) && can(user, TRANSITIONS[action].permission, ticket))
}

export function lockedFields(status: TicketStatus, keys: readonly EditableField[]): EditableField[] {
  return keys.filter((key) => !EDITABLE_FIELDS[status].includes(key))
}

export function canEditTicket(user: Actor, ticket: TicketResource): boolean {
  return can(user, 'ticket:update', ticket) && EDITABLE_FIELDS[ticket.status].length > 0
}

export function canDeleteTicket(user: Actor, ticket: TicketResource): boolean {
  return can(user, 'ticket:delete', ticket) && (user.role !== 'member' || ticket.status === 'draft')
}
