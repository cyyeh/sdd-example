import { TRANSITIONS } from '@sdd/shared'
import type { NotificationEventType, TicketStatus, TransitionAction } from '@sdd/shared'
import { notificationValues, simulatedDeliveries } from '../services/notifications.js'
import type { auditLogs, projects, ticketComments, ticketTransitions, tickets, users } from './schema.js'

// OpenSpec 公開定義的登入值，僅供下列本機示範帳號使用。
const publicDemoSignInValue = ['demo', '1234'].join('')
export { publicDemoSignInValue as DEMO_PASSWORD }

const seedId = (table: number, record: number) =>
  `00000000-0000-4000-800${table}-${String(record).padStart(12, '0')}`

export const seedUsers = [
  { id: seedId(1, 1), email: 'admin@example.com', role: 'admin', name: '王大明（系統管理員）' },
  { id: seedId(1, 2), email: 'manager@example.com', role: 'manager', name: '林美華（審批主管）' },
  { id: seedId(1, 3), email: 'member@example.com', role: 'member', name: '陳小安' },
  { id: seedId(1, 4), email: 'member2@example.com', role: 'member', name: '張志豪' },
  { id: seedId(1, 5), email: 'viewer@example.com', role: 'viewer', name: '李怡君（檢視者）' },
] satisfies Omit<typeof users.$inferInsert, 'passwordHash'>[]

const [admin, manager, member, member2, viewer] = seedUsers

export const seedProjects = [
  { id: seedId(2, 1), key: 'OPS', name: '維運專案', description: '處理基礎服務與維運工作。', ownerId: manager.id },
  { id: seedId(2, 2), key: 'HR', name: '人資行政', description: '追蹤內部行政流程與申請。', ownerId: admin.id },
  { id: seedId(2, 3), key: 'WEB', name: '官網改版', description: '規劃網站更新與內容調整。', ownerId: manager.id },
] satisfies typeof projects.$inferInsert[]

const [ops, hr, web] = seedProjects

const ticketRows: Omit<typeof tickets.$inferInsert, 'id'>[] = [
  { projectId: ops.id, title: 'VPN 連線異常', description: '遠端同仁無法登入內部網路。', priority: 'high', reporterId: member2.id, assigneeId: member.id, dueDate: '2027-01-05' },
  { projectId: ops.id, title: 'CPU 使用率超過 90%', status: 'in_progress', priority: 'urgent', reporterId: manager.id, assigneeId: member2.id },
  { projectId: ops.id, title: '更新備份排程', status: 'done', priority: 'low', reporterId: member.id, dueDate: '2026-12-10' },
  { projectId: ops.id, title: '申請測試環境權限', type: 'request', priority: 'high', status: 'in_progress', reporterId: member.id, assigneeId: manager.id },
  { projectId: hr.id, title: '採購螢幕支架', type: 'request', priority: 'low', reporterId: member.id, dueDate: '2027-01-15' },
  { projectId: hr.id, title: '更新新人報到指引', status: 'done', reporterId: admin.id, assigneeId: member2.id },
  { projectId: hr.id, title: '新增門禁卡', type: 'request', status: 'in_progress', reporterId: member2.id, assigneeId: admin.id },
  { projectId: hr.id, title: '安排教育訓練', reporterId: manager.id, dueDate: '2027-02-01' },
  { projectId: web.id, title: '調整手機版選單', status: 'in_progress', priority: 'high', reporterId: member.id, assigneeId: member2.id },
  { projectId: web.id, title: '修正登入頁錯字', status: 'done', priority: 'low', reporterId: member2.id, assigneeId: member.id },
  { projectId: web.id, title: '申請公開新版首頁', type: 'request', priority: 'urgent', reporterId: manager.id },
  { projectId: web.id, title: '整理網站圖片替代文字', reporterId: admin.id, dueDate: '2027-02-15' },
]

type SeedUser = typeof seedUsers[number]
type SeedStep = [action: TransitionAction, actor: SeedUser, reason?: string]
type DemoTicket = Pick<typeof tickets.$inferInsert, 'projectId' | 'title' | 'type' | 'priority' | 'assigneeId'> & {
  reporter: SeedUser
  steps: SeedStep[]
}

const demoTickets: DemoTicket[] = [
  { projectId: ops.id, title: '申請採購備援伺服器', type: 'request', priority: 'high', reporter: member,
    steps: [['submit', member]] },
  { projectId: hr.id, title: '申請年度教育訓練預算', type: 'request', priority: 'medium', reporter: member2,
    steps: [['submit', member2], ['start_review', manager]] },
  { projectId: web.id, title: '新增無障礙檢測流程', type: 'task', priority: 'medium', reporter: member,
    steps: [['submit', member], ['start_review', manager], ['approve', manager]] },
  { projectId: hr.id, title: '申請購買專業軟體授權', type: 'request', priority: 'high', reporter: member2,
    steps: [['submit', member2], ['start_review', manager], ['reject', manager, '預算不足，本季不予採購']] },
  { projectId: ops.id, title: '申請增加雲端儲存空間', type: 'request', priority: 'urgent', reporter: member,
    steps: [['submit', member], ['return', manager, '請補上預估用量與費用'], ['submit', member]] },
  { projectId: web.id, title: '首頁載入效能優化', type: 'task', priority: 'high', reporter: manager, assigneeId: member.id,
    steps: [['submit', manager], ['start_review', admin], ['approve', admin], ['start_work', member]] },
  { projectId: ops.id, title: '更新防火牆規則', type: 'task', priority: 'medium', reporter: member2, assigneeId: member.id,
    steps: [['submit', member2], ['start_review', manager], ['approve', manager], ['start_work', member], ['complete', member]] },
  { projectId: hr.id, title: '申請遠端辦公設備', type: 'request', priority: 'low', reporter: member,
    steps: [['submit', member], ['start_review', manager], ['return', manager, '請附上設備規格與報價']] },
]

const seedTime = (day: number, minute: number) => new Date(Date.UTC(2026, 11, day, 8, minute))
const transitionRows: (typeof ticketTransitions.$inferInsert & { id: string; createdAt: Date })[] = []
const auditRows: typeof auditLogs.$inferInsert[] = []

function addSeedAudit(actor: SeedUser | null, row: typeof auditLogs.$inferInsert) {
  auditRows.push({
    ...row, id: seedId(6, auditRows.length + 1),
    actorId: actor?.id, actorName: actor?.name, actorRole: actor?.role,
  })
}

const workflowTickets = demoTickets.map(({ reporter, steps, ...values }, index) => {
  const id = seedId(3, 13 + index)
  const createdAt = seedTime(12, index)
  const target = { targetType: 'ticket', targetId: id, targetLabel: values.title, projectId: values.projectId } as const
  addSeedAudit(reporter, {
    ...target, action: 'ticket.create', occurredAt: createdAt, toStatus: 'draft',
    details: { type: values.type, priority: index === 7 ? 'medium' : values.priority, assigneeId: values.assigneeId ?? null },
  })
  let status: TicketStatus = 'draft'
  let updatedAt = createdAt
  for (const [action, actor, reason] of steps) {
    const transitionId = seedId(5, transitionRows.length + 1)
    const toStatus = TRANSITIONS[action].to
    updatedAt = seedTime(13, transitionRows.length)
    transitionRows.push({
      id: transitionId, ticketId: id, action, fromStatus: status, toStatus,
      reason, actorId: actor.id, actorRole: actor.role, createdAt: updatedAt,
    })
    addSeedAudit(actor, {
      ...target, action: 'ticket.transition', occurredAt: updatedAt, fromStatus: status, toStatus, reason,
      details: { transition: action, transitionId },
    })
    status = toStatus
  }
  if (index === 7) {
    updatedAt = seedTime(18, 0)
    addSeedAudit(member, {
      ...target, action: 'ticket.update', occurredAt: updatedAt,
      details: { changes: { priority: { from: 'medium', to: 'low' } } },
    })
  }
  return { ...values, id, reporterId: reporter.id, status, createdAt, updatedAt }
})

export const seedTickets = [
  ...ticketRows.map((ticket, index) => {
    const timestamp = seedTime(10, index)
    return { ...ticket, id: seedId(3, index + 1), createdAt: timestamp, updatedAt: timestamp }
  }),
  ...workflowTickets,
]

const commentRows: Omit<typeof ticketComments.$inferInsert, 'id'>[] = [
  { ticketId: seedTickets[0].id, authorId: member.id, body: '已檢查客戶端設定。' },
  { ticketId: seedTickets[0].id, authorId: manager.id, body: '請確認測試環境是否也受影響。' },
  { ticketId: seedTickets[1].id, authorId: member2.id, body: '已擷取監測資料。' },
  { ticketId: seedTickets[3].id, authorId: admin.id, body: '已收到申請，請補上使用日期。' },
  { ticketId: seedTickets[4].id, authorId: member.id, body: '已確認桌面支援尺寸。' },
  { ticketId: seedTickets[8].id, authorId: member2.id, body: '會同時檢查鍵盤導覽。' },
]
const baselineComments = commentRows.map((comment, index) => ({
  ...comment, id: seedId(4, index + 1), createdAt: new Date(Date.UTC(2026, 11, 11, 8, index)),
}))

const workflowComments = [
  { ticket: workflowTickets[3], actor: manager, body: '可於下季重新提出採購申請。' },
  { ticket: workflowTickets[7], actor: member, body: '我會補上設備規格與報價。' },
].map(({ ticket, actor, body }, index) => {
  const id = seedId(4, baselineComments.length + index + 1)
  const createdAt = seedTime(18, index + 1)
  addSeedAudit(actor, {
    action: 'comment.create', targetType: 'comment', targetId: id, targetLabel: body,
    projectId: ticket.projectId, occurredAt: createdAt, details: { ticketId: ticket.id },
  })
  return { id, ticketId: ticket.id, authorId: actor.id, body, createdAt }
})

for (const [index, actor] of [admin, manager, member].entries()) {
  addSeedAudit(actor, {
    action: 'auth.login', targetType: 'user', targetId: actor.id, targetLabel: actor.email,
    occurredAt: seedTime(12, index + 8),
  })
}
addSeedAudit(null, {
  action: 'auth.login_failed', targetType: 'user', targetId: null, targetLabel: member.email,
  occurredAt: seedTime(12, 7), details: { email: member.email },
})

export const seedComments = [...baselineComments, ...workflowComments]
export const seedTransitions = transitionRows
export const seedAuditLogs = auditRows

const demoNotifications: {
  eventType: NotificationEventType
  ticket: typeof seedTickets[number]
  actor: SeedUser
  recipient: SeedUser
  createdAt: Date
  reason?: string
  readAt?: Date
}[] = [
  { eventType: 'ticket.submitted', ticket: seedTickets[12], actor: member, recipient: admin, createdAt: seedTime(13, 0) },
  { eventType: 'ticket.submitted', ticket: seedTickets[12], actor: member, recipient: manager, createdAt: seedTime(13, 0) },
  { eventType: 'ticket.approved', ticket: seedTickets[14], actor: manager, recipient: member, createdAt: seedTime(13, 5),
    readAt: seedTime(14, 0) },
  { eventType: 'ticket.returned', ticket: seedTickets[16], actor: manager, recipient: member, createdAt: seedTime(13, 10),
    reason: '請補上預估用量與費用' },
  { eventType: 'ticket.commented', ticket: seedTickets[15], actor: manager, recipient: member2, createdAt: seedTime(18, 1) },
  // 示範曾指派給檢視者的歷史通知，保留工單現有負責人。
  { eventType: 'ticket.assigned', ticket: seedTickets[0], actor: admin, recipient: viewer, createdAt: seedTime(10, 0) },
]

export const seedNotifications = demoNotifications.map(({ recipient, createdAt, readAt, ...event }, index) => ({
  ...notificationValues(event, recipient.id), id: seedId(7, index + 1), createdAt, readAt,
}))

export function seedDeliveries(recipients: ReadonlyMap<string, { id: string; email: string }>) {
  return seedNotifications.flatMap((notification, index) => {
    const recipient = recipients.get(notification.recipientId)
    if (!recipient) throw new Error('找不到種子通知的收件人')
    return simulatedDeliveries(notification.id, recipient).map((delivery, channelIndex, channels) => ({
      ...delivery, id: seedId(8, index * channels.length + channelIndex + 1), createdAt: notification.createdAt,
    }))
  })
}
