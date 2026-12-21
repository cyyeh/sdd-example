import {
  ROLE_LABELS,
  TICKET_PRIORITY_LABELS,
  TICKET_STATUS_LABELS,
  TICKET_TYPE_LABELS,
} from '@sdd/shared'
import type { Role, TicketPriority, TicketStatus, TicketType } from '@sdd/shared'

export function StatusBadge({ status }: { status: TicketStatus }) {
  return <span className={`badge badge-status-${status}`}>{TICKET_STATUS_LABELS[status]}</span>
}

export function PriorityBadge({ priority }: { priority: TicketPriority }) {
  return <span className={`badge badge-priority-${priority}`}>{TICKET_PRIORITY_LABELS[priority]}</span>
}

export function TypeBadge({ type }: { type: TicketType }) {
  return <span className={`badge badge-type-${type}`}>{TICKET_TYPE_LABELS[type]}</span>
}

export function RoleBadge({ role }: { role: Role }) {
  return <span className={`badge badge-role-${role}`}>{ROLE_LABELS[role]}</span>
}
