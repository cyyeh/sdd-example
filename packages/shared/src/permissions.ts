import type { Role } from './enums.js'

export const ACTIONS = [
  'user:read',
  'project:read', 'project:create', 'project:update', 'project:delete',
  'ticket:read', 'ticket:create', 'ticket:update', 'ticket:delete',
  'ticket:submit', 'ticket:review', 'ticket:work', 'audit:read',
  'comment:read', 'comment:create', 'comment:delete',
  'notification:read', 'notification:mark_read', 'notification:delivery_read', 'dashboard:read',
] as const

export type Action = typeof ACTIONS[number]
export type Permission = 'all' | 'own' | false

export const PERMISSION_MATRIX = {
  admin: {
    'user:read': 'all',
    'project:read': 'all', 'project:create': 'all', 'project:update': 'all', 'project:delete': 'all',
    'ticket:read': 'all', 'ticket:create': 'all', 'ticket:update': 'all', 'ticket:delete': 'all',
    'ticket:submit': 'all', 'ticket:review': 'all', 'ticket:work': 'all', 'audit:read': 'all',
    'comment:read': 'all', 'comment:create': 'all', 'comment:delete': 'all',
    'notification:read': 'own', 'notification:mark_read': 'own', 'notification:delivery_read': 'all', 'dashboard:read': 'all',
  },
  manager: {
    'user:read': 'all',
    'project:read': 'all', 'project:create': 'all', 'project:update': 'all', 'project:delete': false,
    'ticket:read': 'all', 'ticket:create': 'all', 'ticket:update': 'all', 'ticket:delete': 'all',
    'ticket:submit': 'own', 'ticket:review': 'all', 'ticket:work': 'all', 'audit:read': 'all',
    'comment:read': 'all', 'comment:create': 'all', 'comment:delete': 'own',
    'notification:read': 'own', 'notification:mark_read': 'own', 'notification:delivery_read': 'all', 'dashboard:read': 'all',
  },
  member: {
    'user:read': 'all',
    'project:read': 'all', 'project:create': false, 'project:update': false, 'project:delete': false,
    'ticket:read': 'all', 'ticket:create': 'all', 'ticket:update': 'own', 'ticket:delete': 'own',
    'ticket:submit': 'own', 'ticket:review': false, 'ticket:work': 'own', 'audit:read': false,
    'comment:read': 'all', 'comment:create': 'all', 'comment:delete': 'own',
    'notification:read': 'own', 'notification:mark_read': 'own', 'notification:delivery_read': false, 'dashboard:read': 'all',
  },
  viewer: {
    'user:read': 'all',
    'project:read': 'all', 'project:create': false, 'project:update': false, 'project:delete': false,
    'ticket:read': 'all', 'ticket:create': false, 'ticket:update': false, 'ticket:delete': false,
    'ticket:submit': false, 'ticket:review': false, 'ticket:work': false, 'audit:read': false,
    'comment:read': 'all', 'comment:create': false, 'comment:delete': false,
    'notification:read': 'own', 'notification:mark_read': 'own', 'notification:delivery_read': false, 'dashboard:read': 'all',
  },
} as const satisfies Record<Role, Record<Action, Permission>>

export interface PermissionResource {
  reporter?: { id: string }
  assignee?: { id: string } | null
  author?: { id: string }
  recipient?: { id: string }
}

export function hasRolePermission(role: Role, action: Action): boolean {
  return PERMISSION_MATRIX[role][action] !== false
}

export function can(user: { id: string; role: Role }, action: Action, resource?: PermissionResource): boolean {
  if (action === 'ticket:review' && resource?.reporter?.id === user.id) return false
  const permission = PERMISSION_MATRIX[user.role][action]
  if (permission !== 'own') return permission === 'all'

  switch (action) {
    case 'ticket:update':
      return resource?.reporter?.id === user.id || resource?.assignee?.id === user.id
    case 'ticket:work':
      return resource?.assignee?.id === user.id
    case 'ticket:submit':
    case 'ticket:delete':
      return resource?.reporter?.id === user.id
    case 'comment:delete':
      return resource?.author?.id === user.id
    case 'notification:read':
    case 'notification:mark_read':
      return resource?.recipient?.id === user.id
    default:
      return false
  }
}
