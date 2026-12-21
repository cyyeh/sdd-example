import type {
  AuditLogDTO,
  AuditQuery,
  CommentDTO,
  CreateCommentInput,
  CreateProjectInput,
  CreateTicketInput,
  DashboardSummary,
  ErrorCode,
  ErrorDetail,
  ErrorResponse,
  LoginInput,
  NotificationChannel,
  NotificationDeliveryDTO,
  NotificationDeliveryStatus,
  NotificationDTO,
  Page,
  ProjectDTO,
  TicketDTO,
  TicketTransitionDTO,
  TransitionAction,
  TransitionBody,
  TransitionResult,
  UpdateProjectInput,
  UpdateTicketInput,
  UserSummary,
} from '@sdd/shared'
import { defaultErrorMessage } from '../lib/format'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: ErrorDetail[],
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

type UnauthorizedHandler = () => void

let unauthorizedHandler: UnauthorizedHandler | null = null

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  unauthorizedHandler = handler
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  skipUnauthorizedRedirect?: boolean
  signal?: AbortSignal
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, skipUnauthorizedRedirect = false, signal } = options
  const headers: Record<string, string> = { Accept: 'application/json' }
  const init: RequestInit = {
    method,
    credentials: 'same-origin',
    headers,
    signal,
  }

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(body)
  }

  let response: Response
  try {
    response = await fetch(path, init)
  } catch {
    throw new ApiError(0, 'INTERNAL_ERROR', '無法連線至伺服器，請檢查網路狀態')
  }

  if (response.status === 204) {
    return undefined as T
  }

  let payload: unknown = null
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.includes('application/json')) {
    try {
      payload = await response.json()
    } catch {
      payload = null
    }
  }

  if (!response.ok) {
    const errBody = (payload && typeof payload === 'object' && 'error' in payload)
      ? (payload as ErrorResponse).error
      : undefined
    const code: ErrorCode = errBody?.code ?? (
      response.status === 401
        ? 'UNAUTHENTICATED'
        : response.status === 403
          ? 'FORBIDDEN'
          : response.status === 404
            ? 'NOT_FOUND'
            : response.status === 409
              ? 'CONFLICT'
              : response.status === 400
                ? 'VALIDATION_ERROR'
                : 'INTERNAL_ERROR'
    )
    const message = defaultErrorMessage(code, errBody?.message)
    if (response.status === 401 && !skipUnauthorizedRedirect) {
      unauthorizedHandler?.()
    }
    throw new ApiError(response.status, code, message, errBody?.details)
  }

  return payload as T
}

function buildQuery(params: Record<string, string | number | string[] | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue
    if (Array.isArray(value)) {
      if (value.length > 0) search.set(key, value.join(','))
    } else {
      search.set(key, String(value))
    }
  }
  const serialized = search.toString()
  return serialized ? `?${serialized}` : ''
}

export interface ListProjectsParams {
  q?: string
  page?: number
  pageSize?: number
}

export interface ListTicketsParams {
  projectId?: string
  status?: string[]
  priority?: string[]
  type?: string[]
  assigneeId?: string
  reporterId?: string
  q?: string
  sort?: string
  page?: number
  pageSize?: number
}

export interface ListNotificationsParams {
  unreadOnly?: boolean
  page?: number
  pageSize?: number
}

export interface ListNotificationDeliveriesParams {
  notificationId?: string
  channel?: NotificationChannel
  status?: NotificationDeliveryStatus
  from?: string
  to?: string
  page?: number
  pageSize?: number
}

export const api = {
  dashboard: {
    summary: () => request<DashboardSummary>('/api/dashboard/summary'),
  },
  notifications: {
    list: ({ unreadOnly, ...params }: ListNotificationsParams = {}) =>
      request<Page<NotificationDTO>>(`/api/notifications${buildQuery({ ...params, unreadOnly: unreadOnly ? 'true' : undefined })}`),
    unreadCount: () => request<{ count: number }>('/api/notifications/unread-count'),
    markRead: (id: string) =>
      request<NotificationDTO>(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }),
    markAllRead: () => request<{ updated: number }>('/api/notifications/read-all', { method: 'POST' }),
  },
  notificationDeliveries: {
    list: (params: ListNotificationDeliveriesParams = {}) =>
      request<Page<NotificationDeliveryDTO>>(`/api/notification-deliveries${buildQuery({ ...params })}`),
  },
  auditLogs: {
    list: (params: Partial<AuditQuery> = {}) =>
      request<Page<AuditLogDTO>>(`/api/audit-logs${buildQuery({ ...params })}`),
  },
  auth: {
    me: () =>
      request<{ user: UserSummary }>('/api/auth/me', { skipUnauthorizedRedirect: true }),
    login: (input: LoginInput) =>
      request<{ user: UserSummary }>('/api/auth/login', {
        method: 'POST',
        body: input,
        skipUnauthorizedRedirect: true,
      }),
    logout: () =>
      request<void>('/api/auth/logout', { method: 'POST', skipUnauthorizedRedirect: true }),
  },
  users: {
    list: () => request<{ items: UserSummary[] }>('/api/users'),
  },
  projects: {
    list: (params: ListProjectsParams = {}) =>
      request<Page<ProjectDTO>>(`/api/projects${buildQuery({ ...params })}`),
    get: (id: string) => request<{ project: ProjectDTO }>(`/api/projects/${id}`),
    create: (input: CreateProjectInput) =>
      request<{ project: ProjectDTO }>('/api/projects', { method: 'POST', body: input }),
    update: (id: string, input: UpdateProjectInput) =>
      request<{ project: ProjectDTO }>(`/api/projects/${id}`, { method: 'PATCH', body: input }),
    delete: (id: string) => request<void>(`/api/projects/${id}`, { method: 'DELETE' }),
  },
  tickets: {
    transition: (id: string, action: TransitionAction, body: TransitionBody) =>
      request<TransitionResult>(`/api/tickets/${id}/transitions/${action}`, { method: 'POST', body }),
    transitions: (id: string) =>
      request<{ items: TicketTransitionDTO[] }>(`/api/tickets/${id}/transitions`),
    list: (params: ListTicketsParams = {}) =>
      request<Page<TicketDTO>>(`/api/tickets${buildQuery({ ...params })}`),
    get: (id: string) => request<{ ticket: TicketDTO }>(`/api/tickets/${id}`),
    create: (input: CreateTicketInput) =>
      request<{ ticket: TicketDTO }>('/api/tickets', { method: 'POST', body: input }),
    update: (id: string, input: UpdateTicketInput) =>
      request<{ ticket: TicketDTO }>(`/api/tickets/${id}`, { method: 'PATCH', body: input }),
    delete: (id: string) => request<void>(`/api/tickets/${id}`, { method: 'DELETE' }),
  },
  comments: {
    list: (ticketId: string) =>
      request<{ items: CommentDTO[] }>(`/api/tickets/${ticketId}/comments`),
    create: (ticketId: string, input: CreateCommentInput) =>
      request<{ comment: CommentDTO }>(`/api/tickets/${ticketId}/comments`, {
        method: 'POST',
        body: input,
      }),
    delete: (commentId: string) =>
      request<void>(`/api/comments/${commentId}`, { method: 'DELETE' }),
  },
}
