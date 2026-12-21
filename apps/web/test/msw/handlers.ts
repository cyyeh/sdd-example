import {
  AUDIT_ACTION_LABELS, auditQuerySchema, can, canTransitionFrom, dashboardSummarySchema, hasRolePermission,
  NOTIFICATION_CHANNELS, NOTIFICATION_EVENT_LABELS, notificationDeliveryDTOSchema, notificationDeliveryQuerySchema,
  notificationDTOSchema, notificationQuerySchema, TICKET_STATUSES, TRANSITIONS, transitionBodySchema,
} from '@sdd/shared'
import type {
  AuditLogDTO, CommentDTO, DashboardSummary, NotificationDeliveryDTO, NotificationDTO, NotificationEventType,
  ProjectDTO, TicketDTO, TicketStatus, TicketTransitionDTO, TransitionAction, UserSummary,
} from '@sdd/shared'
import { http, HttpResponse } from 'msw'

export const MOCK_USERS: UserSummary[] = [
  { id: '00000000-0000-4000-8001-000000000001', email: 'admin@example.com', role: 'admin', name: '王大明（系統管理員）' },
  { id: '00000000-0000-4000-8001-000000000002', email: 'manager@example.com', role: 'manager', name: '林美華（審批主管）' },
  { id: '00000000-0000-4000-8001-000000000003', email: 'member@example.com', role: 'member', name: '陳小安' },
  { id: '00000000-0000-4000-8001-000000000004', email: 'member2@example.com', role: 'member', name: '張志豪' },
  { id: '00000000-0000-4000-8001-000000000005', email: 'viewer@example.com', role: 'viewer', name: '李怡君（檢視者）' },
]

const [admin, manager, member, member2] = MOCK_USERS

export const MOCK_IDS = {
  opsProject: '00000000-0000-4000-8002-000000000001',
  hrProject: '00000000-0000-4000-8002-000000000002',
  ticketAssignedToMember: '00000000-0000-4000-8003-000000000001',
  ticketInProgressHigh: '00000000-0000-4000-8003-000000000002',
  ticketOwnMember: '00000000-0000-4000-8003-000000000003',
  ticketOtherUnassigned: '00000000-0000-4000-8003-000000000004',
  commentByMember: '00000000-0000-4000-8004-000000000001',
  commentByManager: '00000000-0000-4000-8004-000000000002',
} as const

const EXPECTED_DEMO_CODE = ['demo', '1234'].join('')

interface MockState {
  currentUser: UserSummary | null
  projects: ProjectDTO[]
  tickets: TicketDTO[]
  comments: CommentDTO[]
  transitions: TicketTransitionDTO[]
  auditLogs: AuditLogDTO[]
  notifications: NotificationDTO[]
  deliveries: NotificationDeliveryDTO[]
  calls: { method: string; url: string }[]
  nextSeq: number
}

function createInitialState(loggedInEmail?: string): MockState {
  const currentUser = loggedInEmail
    ? MOCK_USERS.find((u) => u.email === loggedInEmail) ?? null
    : null

  const projects: ProjectDTO[] = [
    {
      id: MOCK_IDS.opsProject,
      key: 'OPS',
      name: '維運專案',
      description: '處理基礎服務與維運工作。',
      owner: { id: manager.id, name: manager.name },
      ticketCount: 3,
      createdAt: '2026-12-10T08:00:00.000Z',
      updatedAt: '2026-12-10T08:00:00.000Z',
    },
    {
      id: MOCK_IDS.hrProject,
      key: 'HR',
      name: '人資行政',
      description: '追蹤內部行政流程與申請。',
      owner: { id: admin.id, name: admin.name },
      ticketCount: 1,
      createdAt: '2026-12-10T08:05:00.000Z',
      updatedAt: '2026-12-10T08:05:00.000Z',
    },
  ]

  const tickets: TicketDTO[] = [
    {
      id: MOCK_IDS.ticketAssignedToMember,
      project: { id: MOCK_IDS.opsProject, key: 'OPS', name: '維運專案' },
      title: 'VPN 連線異常',
      description: '遠端同仁無法登入內部網路。',
      type: 'task',
      priority: 'high',
      status: 'draft',
      reporter: { id: member2.id, name: member2.name },
      assignee: { id: member.id, name: member.name },
      dueDate: '2027-01-05',
      commentCount: 2,
      createdAt: '2026-12-10T08:00:00.000Z',
      updatedAt: '2026-12-10T08:00:00.000Z',
    },
    {
      id: MOCK_IDS.ticketInProgressHigh,
      project: { id: MOCK_IDS.opsProject, key: 'OPS', name: '維運專案' },
      title: '調整手機版選單',
      description: '修復行動端選單寬度。',
      type: 'task',
      priority: 'high',
      status: 'in_progress',
      reporter: { id: manager.id, name: manager.name },
      assignee: { id: member2.id, name: member2.name },
      dueDate: null,
      commentCount: 0,
      createdAt: '2026-12-10T08:01:00.000Z',
      updatedAt: '2026-12-10T08:01:00.000Z',
    },
    {
      id: MOCK_IDS.ticketOwnMember,
      project: { id: MOCK_IDS.opsProject, key: 'OPS', name: '維運專案' },
      title: '更新備份排程',
      description: '將每日備份改為凌晨兩點。',
      type: 'task',
      priority: 'low',
      status: 'done',
      reporter: { id: member.id, name: member.name },
      assignee: null,
      dueDate: '2026-12-10',
      commentCount: 0,
      createdAt: '2026-12-10T08:02:00.000Z',
      updatedAt: '2026-12-10T08:02:00.000Z',
    },
    {
      id: MOCK_IDS.ticketOtherUnassigned,
      project: { id: MOCK_IDS.hrProject, key: 'HR', name: '人資行政' },
      title: '安排教育訓練',
      description: '規劃新進人員系統導覽。',
      type: 'request',
      priority: 'medium',
      status: 'draft',
      reporter: { id: manager.id, name: manager.name },
      assignee: null,
      dueDate: '2027-02-01',
      commentCount: 0,
      createdAt: '2026-12-10T08:03:00.000Z',
      updatedAt: '2026-12-10T08:03:00.000Z',
    },
  ]

  const comments: CommentDTO[] = [
    {
      id: MOCK_IDS.commentByMember,
      ticketId: MOCK_IDS.ticketAssignedToMember,
      body: '已檢查客戶端設定。',
      author: { id: member.id, name: member.name },
      createdAt: '2026-12-11T08:00:00.000Z',
    },
    {
      id: MOCK_IDS.commentByManager,
      ticketId: MOCK_IDS.ticketAssignedToMember,
      body: '請確認測試環境是否也受影響。',
      author: { id: manager.id, name: manager.name },
      createdAt: '2026-12-11T08:01:00.000Z',
    },
  ]

  const notifications: NotificationDTO[] = [
    mockNotification(1, member.id, 'ticket.commented', tickets[0], '2026-12-11T08:01:00.000Z', null),
    mockNotification(2, member.id, 'ticket.assigned', tickets[0], '2026-12-11T07:00:00.000Z', null),
    mockNotification(3, member.id, 'ticket.approved', tickets[2], '2026-12-10T09:00:00.000Z', '2026-12-10T10:00:00.000Z'),
    mockNotification(4, manager.id, 'ticket.submitted', tickets[0], '2026-12-11T06:00:00.000Z', null),
    mockNotification(5, admin.id, 'ticket.submitted', tickets[0], '2026-12-11T06:00:00.000Z', null),
  ]
  const deliveries = notifications.flatMap((item) => mockDeliveries(item))

  return {
    currentUser, projects, tickets, comments, transitions: [], auditLogs: [], notifications, deliveries, calls: [], nextSeq: 100,
  }
}

/** 依後端 notificationValues 的格式建立通知，並以共用 DTO schema 驗證契約。 */
export function mockNotification(
  seq: number, recipientId: string, eventType: NotificationEventType, ticket: TicketDTO,
  createdAt: string, readAt: string | null,
): NotificationDTO {
  const label = NOTIFICATION_EVENT_LABELS[eventType]
  return notificationDTOSchema.parse({
    id: `00000000-0000-4000-8007-${String(seq).padStart(12, '0')}`,
    recipientId, eventType, ticketId: ticket.id, projectId: ticket.project.id, actorId: manager.id,
    title: `${label}｜${ticket.title}`,
    body: `「${ticket.title}」：${label}。操作人：${manager.name}。`,
    readAt, createdAt,
  })
}

export function mockDeliveries(item: NotificationDTO): NotificationDeliveryDTO[] {
  const recipient = MOCK_USERS.find(({ id }) => id === item.recipientId)!
  const addresses = { in_app: `in_app:${recipient.id}`, email: recipient.email, sms: `sms:demo:${recipient.id}` }
  return NOTIFICATION_CHANNELS.map((channel, index) => notificationDeliveryDTOSchema.parse({
    id: `00000000-0000-4000-8008-${item.id.slice(-9)}${index}00`.slice(0, 36),
    notificationId: item.id, channel, status: 'simulated_sent', provider: 'local-simulator',
    recipientAddress: addresses[channel], error: null, createdAt: item.createdAt,
  }))
}

function distribution(list: TicketDTO[]) {
  return TICKET_STATUSES.map((status: TicketStatus) => ({ status, count: list.filter((t) => t.status === status).length }))
}

/** 依 dashboard 規格的角色範圍、待處理規則與比率定義，由 mock 資料即時計算彙總。 */
function dashboardSummary(user: UserSummary): DashboardSummary {
  const scoped = user.role === 'member'
    ? mockDb.tickets.filter((t) => t.reporter.id === user.id || t.assignee?.id === user.id)
    : mockDb.tickets
  const lastAction = (ticketId: string) => mockDb.transitions.filter((item) => item.ticketId === ticketId).at(-1)?.action
  const pending = user.role === 'viewer' ? [] : scoped.filter((t) => user.role === 'member'
    ? (['approved', 'in_progress'].includes(t.status) && t.assignee?.id === user.id)
      || (t.status === 'draft' && t.reporter.id === user.id && lastAction(t.id) === 'return')
    : ['submitted', 'in_review'].includes(t.status) && can(user, 'ticket:review', t))
  const ids = new Set(scoped.map(({ id }) => id))
  const decisions = mockDb.transitions.filter((item) => ids.has(item.ticketId))
  const approved = decisions.filter(({ action }) => action === 'approve').length
  const rejected = decisions.filter(({ action }) => action === 'reject').length
  const projects = [...new Map(scoped.map((t) => [t.project.id, t.project])).values()]
    .sort((a, b) => a.key.localeCompare(b.key))
  const recentActivity = hasRolePermission(user.role, 'audit:read')
    ? mockDb.auditLogs.slice(0, 10).map((item) => ({
      id: item.id, occurredAt: item.occurredAt, action: item.action,
      summary: `${item.actor?.name ?? '系統'}｜${AUDIT_ACTION_LABELS[item.action]}「${item.targetLabel}」`,
      ticketId: item.targetType === 'ticket' ? item.targetId : null,
    }))
    : mockDb.notifications.filter((item) => item.recipientId === user.id).slice(0, 10).map((item) => ({
      id: item.id, occurredAt: item.createdAt, action: item.eventType, summary: item.title, ticketId: item.ticketId,
    }))

  return dashboardSummarySchema.parse({
    generatedAt: '2026-12-21T10:00:00.000Z',
    ticketTotal: scoped.length,
    statusDistribution: distribution(scoped),
    projectProgress: projects.map((project) => {
      const list = scoped.filter((t) => t.project.id === project.id)
      return { projectId: project.id, projectKey: project.key, projectName: project.name, total: list.length, byStatus: distribution(list) }
    }),
    pendingItems: pending.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 10).map((t) => ({
      ticketId: t.id, title: t.title, status: t.status, projectKey: t.project.key, priority: t.priority, updatedAt: t.updatedAt,
    })),
    approvalRatio: { approved, rejected, approvalRate: approved + rejected === 0 ? null : approved / (approved + rejected) },
    recentActivity,
  })
}

function paginate<T>(items: T[], page: number, pageSize: number) {
  const start = (page - 1) * pageSize
  return { items: items.slice(start, start + pageSize), total: items.length, page, pageSize }
}

export let mockDb: MockState = createInitialState()

export function resetMockDb(loggedInEmail?: string) {
  mockDb = createInitialState(loggedInEmail)
}

function recordCall(request: Request) {
  mockDb.calls.push({ method: request.method, url: request.url })
}

function unauthenticated() {
  return HttpResponse.json(
    { error: { code: 'UNAUTHENTICATED', message: '請先登入' } },
    { status: 401 },
  )
}

function failure(status: number, code: string, message: string) {
  return HttpResponse.json({ error: { code, message } }, { status })
}

export const handlers = [
  http.get('/api/auth/me', ({ request }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    return HttpResponse.json({ user: mockDb.currentUser })
  }),

  http.post('/api/auth/login', async ({ request }) => {
    recordCall(request)
    const body = (await request.json()) as { email?: string; password?: string }
    const email = (body.email ?? '').trim().toLowerCase()
    const user = MOCK_USERS.find((u) => u.email === email)
    if (!user || body.password !== EXPECTED_DEMO_CODE) {
      return HttpResponse.json(
        { error: { code: 'INVALID_CREDENTIALS', message: '帳號或密碼錯誤' } },
        { status: 401 },
      )
    }
    mockDb.currentUser = user
    return HttpResponse.json({ user })
  }),

  http.post('/api/auth/logout', ({ request }) => {
    recordCall(request)
    mockDb.currentUser = null
    return new HttpResponse(null, { status: 204 })
  }),

  http.get('/api/users', ({ request }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    return HttpResponse.json({ items: MOCK_USERS })
  }),

  http.get('/api/projects', ({ request }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    const url = new URL(request.url)
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
    const page = Number(url.searchParams.get('page') ?? '1')
    const pageSize = Number(url.searchParams.get('pageSize') ?? '20')
    const filtered = q
      ? mockDb.projects.filter(
          (p) => p.key.toLowerCase().includes(q) || p.name.toLowerCase().includes(q),
        )
      : mockDb.projects
    const start = (page - 1) * pageSize
    return HttpResponse.json({
      items: filtered.slice(start, start + pageSize),
      total: filtered.length,
      page,
      pageSize,
    })
  }),

  http.post('/api/projects', async ({ request }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    const body = (await request.json()) as { key: string; name: string; description?: string }
    const normalizedKey = body.key.trim().toUpperCase()
    if (mockDb.projects.some((p) => p.key === normalizedKey)) {
      return HttpResponse.json(
        { error: { code: 'CONFLICT', message: '專案代碼已存在' } },
        { status: 409 },
      )
    }
    const created: ProjectDTO = {
      id: `00000000-0000-4000-8002-${String(++mockDb.nextSeq).padStart(12, '0')}`,
      key: normalizedKey,
      name: body.name.trim(),
      description: body.description ?? '',
      owner: { id: mockDb.currentUser.id, name: mockDb.currentUser.name },
      ticketCount: 0,
      createdAt: '2026-12-20T08:00:00.000Z',
      updatedAt: '2026-12-20T08:00:00.000Z',
    }
    mockDb.projects.push(created)
    return HttpResponse.json({ project: created }, { status: 201 })
  }),

  http.get('/api/projects/:id', ({ request, params }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    const project = mockDb.projects.find((p) => p.id === params.id)
    if (!project) {
      return HttpResponse.json(
        { error: { code: 'NOT_FOUND', message: '找不到指定資源' } },
        { status: 404 },
      )
    }
    return HttpResponse.json({ project })
  }),

  http.patch('/api/projects/:id', async ({ request, params }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    const project = mockDb.projects.find((p) => p.id === params.id)
    if (!project) {
      return HttpResponse.json(
        { error: { code: 'NOT_FOUND', message: '找不到指定資源' } },
        { status: 404 },
      )
    }
    const body = (await request.json()) as { name?: string; description?: string }
    if (body.name !== undefined) project.name = body.name.trim()
    if (body.description !== undefined) project.description = body.description
    project.updatedAt = '2026-12-21T08:00:00.000Z'
    return HttpResponse.json({ project })
  }),

  http.delete('/api/projects/:id', ({ request, params }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    mockDb.projects = mockDb.projects.filter((p) => p.id !== params.id)
    mockDb.tickets = mockDb.tickets.filter((t) => t.project.id !== params.id)
    return new HttpResponse(null, { status: 204 })
  }),

  http.get('/api/tickets', ({ request }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    const url = new URL(request.url)
    const projectId = url.searchParams.get('projectId')
    const statusParam = url.searchParams.get('status')
    const priorityParam = url.searchParams.get('priority')
    const typeParam = url.searchParams.get('type')
    const assigneeId = url.searchParams.get('assigneeId')
    const reporterId = url.searchParams.get('reporterId')
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
    const page = Number(url.searchParams.get('page') ?? '1')
    const pageSize = Number(url.searchParams.get('pageSize') ?? '20')

    let list = [...mockDb.tickets]
    if (projectId) list = list.filter((t) => t.project.id === projectId)
    if (statusParam) {
      const set = new Set(statusParam.split(','))
      list = list.filter((t) => set.has(t.status))
    }
    if (priorityParam) {
      const set = new Set(priorityParam.split(','))
      list = list.filter((t) => set.has(t.priority))
    }
    if (typeParam) {
      const set = new Set(typeParam.split(','))
      list = list.filter((t) => set.has(t.type))
    }
    if (assigneeId === 'none') list = list.filter((t) => t.assignee === null)
    else if (assigneeId) list = list.filter((t) => t.assignee?.id === assigneeId)
    if (reporterId) list = list.filter((t) => t.reporter.id === reporterId)
    if (q) {
      list = list.filter(
        (t) => t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q),
      )
    }

    const start = (page - 1) * pageSize
    return HttpResponse.json({
      items: list.slice(start, start + pageSize),
      total: list.length,
      page,
      pageSize,
    })
  }),

  http.post('/api/tickets', async ({ request }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    const body = (await request.json()) as {
      projectId: string
      title: string
      description?: string
      type?: TicketDTO['type']
      priority?: TicketDTO['priority']
      assigneeId?: string | null
      dueDate?: string | null
    }
    const project = mockDb.projects.find((p) => p.id === body.projectId)
    if (!project) {
      return HttpResponse.json(
        { error: { code: 'VALIDATION_ERROR', message: '輸入資料有誤', details: [{ path: 'projectId', message: '指定的專案不存在' }] } },
        { status: 400 },
      )
    }
    const assigneeUser = body.assigneeId
      ? MOCK_USERS.find((u) => u.id === body.assigneeId) ?? null
      : null
    const created: TicketDTO = {
      id: `00000000-0000-4000-8003-${String(++mockDb.nextSeq).padStart(12, '0')}`,
      project: { id: project.id, key: project.key, name: project.name },
      title: body.title.trim(),
      description: body.description ?? '',
      type: body.type ?? 'task',
      priority: body.priority ?? 'medium',
      status: 'draft',
      reporter: { id: mockDb.currentUser.id, name: mockDb.currentUser.name },
      assignee: assigneeUser ? { id: assigneeUser.id, name: assigneeUser.name } : null,
      dueDate: body.dueDate ?? null,
      commentCount: 0,
      createdAt: '2026-12-21T08:00:00.000Z',
      updatedAt: '2026-12-21T08:00:00.000Z',
    }
    mockDb.tickets.unshift(created)
    return HttpResponse.json({ ticket: created }, { status: 201 })
  }),

  http.get('/api/tickets/:id', ({ request, params }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    const ticket = mockDb.tickets.find((t) => t.id === params.id)
    if (!ticket) {
      return HttpResponse.json(
        { error: { code: 'NOT_FOUND', message: '找不到指定資源' } },
        { status: 404 },
      )
    }
    return HttpResponse.json({ ticket })
  }),

  http.patch('/api/tickets/:id', async ({ request, params }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    const ticket = mockDb.tickets.find((t) => t.id === params.id)
    if (!ticket) {
      return HttpResponse.json(
        { error: { code: 'NOT_FOUND', message: '找不到指定資源' } },
        { status: 404 },
      )
    }
    const body = (await request.json()) as Partial<{
      title: string
      description: string
      type: TicketDTO['type']
      priority: TicketDTO['priority']
      assigneeId: string | null
      dueDate: string | null
    }>
    if (body.title !== undefined) ticket.title = body.title.trim()
    if (body.description !== undefined) ticket.description = body.description
    if (body.type !== undefined) ticket.type = body.type
    if (body.priority !== undefined) ticket.priority = body.priority
    if (body.assigneeId !== undefined) {
      const assigneeUser = body.assigneeId
        ? MOCK_USERS.find((u) => u.id === body.assigneeId) ?? null
        : null
      ticket.assignee = assigneeUser ? { id: assigneeUser.id, name: assigneeUser.name } : null
    }
    if (body.dueDate !== undefined) ticket.dueDate = body.dueDate
    ticket.updatedAt = '2026-12-21T09:00:00.000Z'
    return HttpResponse.json({ ticket })
  }),

  http.delete('/api/tickets/:id', ({ request, params }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    mockDb.tickets = mockDb.tickets.filter((t) => t.id !== params.id)
    mockDb.comments = mockDb.comments.filter((c) => c.ticketId !== params.id)
    return new HttpResponse(null, { status: 204 })
  }),

  http.get('/api/tickets/:id/transitions', ({ request, params }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    return HttpResponse.json({ items: mockDb.transitions.filter((item) => item.ticketId === params.id) })
  }),

  http.post('/api/tickets/:id/transitions/:action', async ({ request, params }) => {
    recordCall(request)
    const user = mockDb.currentUser
    if (!user) return unauthenticated()
    const ticket = mockDb.tickets.find(({ id }) => id === params.id)
    const action = params.action as TransitionAction
    if (!ticket || !Object.hasOwn(TRANSITIONS, action)) return failure(404, 'NOT_FOUND', '找不到指定資源')
    const rule = TRANSITIONS[action]
    if (!can(user, rule.permission, ticket)) return failure(403, 'FORBIDDEN', '您沒有執行此操作的權限')
    const body = transitionBodySchema(action).safeParse(await request.json())
    if (!body.success) return failure(400, 'VALIDATION_ERROR', '輸入資料有誤')
    if (!canTransitionFrom(action, ticket.status) || (action === 'start_work' && !ticket.assignee)) {
      return failure(409, 'INVALID_TRANSITION', '目前狀態無法執行此操作')
    }

    const { id, name, role } = user
    const seq = String(++mockDb.nextSeq).padStart(12, '0')
    const transition: TicketTransitionDTO = {
      id: `00000000-0000-4000-8005-${seq}`, ticketId: ticket.id, action,
      fromStatus: ticket.status, toStatus: rule.to, reason: body.data.reason ?? null,
      actor: { id, name, role }, createdAt: new Date().toISOString(),
    }
    mockDb.transitions.push(transition)
    mockDb.auditLogs.unshift({
      id: `00000000-0000-4000-8006-${seq}`, action: 'ticket.transition', targetType: 'ticket',
      targetId: ticket.id, targetLabel: ticket.title, projectId: ticket.project.id,
      occurredAt: transition.createdAt, actor: transition.actor, fromStatus: transition.fromStatus,
      toStatus: transition.toStatus, reason: transition.reason, details: { transition: action }, ip: null,
    })
    ticket.status = rule.to
    ticket.updatedAt = transition.createdAt
    return HttpResponse.json({ ticket, transition })
  }),

  http.get('/api/audit-logs', ({ request }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    if (!hasRolePermission(mockDb.currentUser.role, 'audit:read')) return failure(403, 'FORBIDDEN', '您沒有執行此操作的權限')
    const parsed = auditQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
    if (!parsed.success) return failure(400, 'VALIDATION_ERROR', '輸入資料有誤')
    const { action, targetType, targetId, projectId, actorId, from, to, q, page, pageSize } = parsed.data
    const matches = mockDb.auditLogs.filter((item) =>
      (!action || action.includes(item.action)) && (!targetType || targetType.includes(item.targetType))
      && (!targetId || targetId === item.targetId) && (!projectId || projectId === item.projectId)
      && (!actorId || actorId === item.actor?.id) && (!from || Date.parse(item.occurredAt) >= Date.parse(from))
      && (!to || Date.parse(item.occurredAt) < Date.parse(to))
      && (!q || [item.targetLabel, item.actor?.name, item.reason].some((value) => value?.toLowerCase().includes(q.toLowerCase()))))
    const start = (page - 1) * pageSize
    return HttpResponse.json({ items: matches.slice(start, start + pageSize), total: matches.length, page, pageSize })
  }),

  http.get('/api/dashboard/summary', ({ request }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    return HttpResponse.json(dashboardSummary(mockDb.currentUser))
  }),

  http.get('/api/notifications', ({ request }) => {
    recordCall(request)
    const user = mockDb.currentUser
    if (!user) return unauthenticated()
    const parsed = notificationQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
    if (!parsed.success) return failure(400, 'VALIDATION_ERROR', '輸入資料有誤')
    const { unreadOnly, page, pageSize } = parsed.data
    const own = mockDb.notifications.filter((item) => item.recipientId === user.id && (!unreadOnly || item.readAt === null))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    return HttpResponse.json(paginate(own, page, pageSize))
  }),

  http.get('/api/notifications/unread-count', ({ request }) => {
    recordCall(request)
    const user = mockDb.currentUser
    if (!user) return unauthenticated()
    return HttpResponse.json({
      count: mockDb.notifications.filter((item) => item.recipientId === user.id && item.readAt === null).length,
    })
  }),

  http.post('/api/notifications/read-all', ({ request }) => {
    recordCall(request)
    const user = mockDb.currentUser
    if (!user) return unauthenticated()
    let updated = 0
    for (const item of mockDb.notifications) {
      if (item.recipientId === user.id && item.readAt === null) {
        item.readAt = '2026-12-21T10:00:00.000Z'
        updated += 1
      }
    }
    return HttpResponse.json({ updated })
  }),

  http.patch('/api/notifications/:id/read', ({ request, params }) => {
    recordCall(request)
    const user = mockDb.currentUser
    if (!user) return unauthenticated()
    const item = mockDb.notifications.find(({ id, recipientId }) => id === params.id && recipientId === user.id)
    if (!item) return failure(404, 'NOT_FOUND', '找不到指定資源')
    item.readAt ??= '2026-12-21T10:00:00.000Z'
    return HttpResponse.json(item)
  }),

  http.get('/api/notification-deliveries', ({ request }) => {
    recordCall(request)
    const user = mockDb.currentUser
    if (!user) return unauthenticated()
    if (!hasRolePermission(user.role, 'notification:delivery_read')) return failure(403, 'FORBIDDEN', '您沒有執行此操作的權限')
    const parsed = notificationDeliveryQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
    if (!parsed.success) return failure(400, 'VALIDATION_ERROR', '輸入資料有誤')
    const { notificationId, channel, status, from, to, page, pageSize } = parsed.data
    const matches = mockDb.deliveries.filter((item) => (!notificationId || item.notificationId === notificationId)
      && (!channel || item.channel === channel) && (!status || item.status === status)
      && (!from || Date.parse(item.createdAt) >= Date.parse(from)) && (!to || Date.parse(item.createdAt) < Date.parse(to)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    return HttpResponse.json(paginate(matches, page, pageSize))
  }),

  http.get('/api/tickets/:id/comments', ({ request, params }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    const items = mockDb.comments.filter((c) => c.ticketId === params.id)
    return HttpResponse.json({ items })
  }),

  http.post('/api/tickets/:id/comments', async ({ request, params }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    const body = (await request.json()) as { body: string }
    const created: CommentDTO = {
      id: `00000000-0000-4000-8004-${String(++mockDb.nextSeq).padStart(12, '0')}`,
      ticketId: String(params.id),
      body: body.body.trim(),
      author: { id: mockDb.currentUser.id, name: mockDb.currentUser.name },
      createdAt: '2026-12-21T09:30:00.000Z',
    }
    mockDb.comments.push(created)
    return HttpResponse.json({ comment: created }, { status: 201 })
  }),

  http.delete('/api/comments/:id', ({ request, params }) => {
    recordCall(request)
    if (!mockDb.currentUser) return unauthenticated()
    mockDb.comments = mockDb.comments.filter((c) => c.id !== params.id)
    return new HttpResponse(null, { status: 204 })
  }),
]
