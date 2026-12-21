export const ROLES = ['admin', 'manager', 'member', 'viewer'] as const
export const TICKET_STATUSES = ['draft', 'submitted', 'in_review', 'approved', 'rejected', 'in_progress', 'done'] as const
export const TICKET_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const
export const TICKET_TYPES = ['task', 'request'] as const

export type Role = typeof ROLES[number]
export type TicketStatus = typeof TICKET_STATUSES[number]
export type TicketPriority = typeof TICKET_PRIORITIES[number]
export type TicketType = typeof TICKET_TYPES[number]

export const ROLE_LABELS = {
  admin: '系統管理員',
  manager: '審批主管',
  member: '一般成員',
  viewer: '檢視者',
} satisfies Record<Role, string>

export const TICKET_STATUS_LABELS = {
  draft: '草稿',
  submitted: '已送審',
  in_review: '審核中',
  approved: '已核准',
  rejected: '已駁回',
  in_progress: '處理中',
  done: '已完成',
} satisfies Record<TicketStatus, string>

export const TICKET_PRIORITY_LABELS = {
  low: '低',
  medium: '中',
  high: '高',
  urgent: '緊急',
} satisfies Record<TicketPriority, string>

export const TICKET_TYPE_LABELS = {
  task: '工單',
  request: '申請單',
} satisfies Record<TicketType, string>

export const TRANSITION_ACTIONS = ['submit', 'start_review', 'approve', 'reject', 'return', 'start_work', 'complete'] as const
export type TransitionAction = typeof TRANSITION_ACTIONS[number]

export const TRANSITION_LABELS = {
  submit: '送出審批',
  start_review: '開始審核',
  approve: '核准',
  reject: '駁回',
  return: '退回補件',
  start_work: '開始處理',
  complete: '標記完成',
} satisfies Record<TransitionAction, string>

export const AUDIT_ACTIONS = [
  'auth.login', 'auth.login_failed', 'auth.logout',
  'project.create', 'project.update', 'project.delete',
  'ticket.create', 'ticket.update', 'ticket.delete', 'ticket.transition',
  'comment.create', 'comment.delete',
] as const
export type AuditAction = typeof AUDIT_ACTIONS[number]

export const AUDIT_ACTION_LABELS = {
  'auth.login': '登入成功',
  'auth.login_failed': '登入失敗',
  'auth.logout': '登出',
  'project.create': '建立專案',
  'project.update': '更新專案',
  'project.delete': '刪除專案',
  'ticket.create': '建立工單',
  'ticket.update': '更新工單',
  'ticket.delete': '刪除工單',
  'ticket.transition': '工單狀態轉換',
  'comment.create': '新增評論',
  'comment.delete': '刪除評論',
} satisfies Record<AuditAction, string>

export const AUDIT_TARGET_TYPES = ['user', 'project', 'ticket', 'comment'] as const
export type AuditTargetType = typeof AUDIT_TARGET_TYPES[number]

export const AUDIT_TARGET_TYPE_LABELS = {
  user: '使用者',
  project: '專案',
  ticket: '工單',
  comment: '評論',
} satisfies Record<AuditTargetType, string>

export const NOTIFICATION_EVENT_TYPES = [
  'ticket.submitted', 'ticket.review_started', 'ticket.approved', 'ticket.rejected',
  'ticket.returned', 'ticket.work_started', 'ticket.completed', 'ticket.assigned', 'ticket.commented',
] as const
export type NotificationEventType = typeof NOTIFICATION_EVENT_TYPES[number]

export const NOTIFICATION_EVENT_LABELS = {
  'ticket.submitted': '工單已送審',
  'ticket.review_started': '工單開始審核',
  'ticket.approved': '工單已核准',
  'ticket.rejected': '工單已駁回',
  'ticket.returned': '工單已退回',
  'ticket.work_started': '工單開始處理',
  'ticket.completed': '工單已完成',
  'ticket.assigned': '工單已指派',
  'ticket.commented': '新增評論',
} satisfies Record<NotificationEventType, string>

export const NOTIFICATION_CHANNELS = ['in_app', 'email', 'sms'] as const
export type NotificationChannel = typeof NOTIFICATION_CHANNELS[number]

export const NOTIFICATION_CHANNEL_LABELS = {
  in_app: '站內',
  email: '模擬電子郵件',
  sms: '模擬簡訊',
} satisfies Record<NotificationChannel, string>

export const NOTIFICATION_DELIVERY_STATUSES = ['simulated_sent'] as const
export type NotificationDeliveryStatus = typeof NOTIFICATION_DELIVERY_STATUSES[number]

export const NOTIFICATION_DELIVERY_STATUS_LABELS = {
  simulated_sent: '模擬投遞成功',
} satisfies Record<NotificationDeliveryStatus, string>
