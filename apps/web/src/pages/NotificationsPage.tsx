import { hasRolePermission, NOTIFICATION_EVENT_LABELS } from '@sdd/shared'
import type { NotificationDTO } from '@sdd/shared'
import { useQuery } from '@tanstack/react-query'
import type { MouseEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { EmptyState } from '../components/EmptyState'
import { Pagination } from '../components/Pagination'
import { useToast } from '../components/Toast'
import { formatDateTime } from '../lib/format'
import {
  notificationKeys, useMarkAllNotificationsRead, useMarkNotificationRead, useUnreadCount,
} from '../notifications/useNotifications'

const PAGE_SIZE = 20

/** 後端標題格式為「事件｜工單標題」，事件已用標籤呈現，標題只留工單名稱。 */
function headline(item: NotificationDTO): string {
  const prefix = `${NOTIFICATION_EVENT_LABELS[item.eventType]}｜`
  return item.title.startsWith(prefix) ? item.title.slice(prefix.length) : item.title
}

function NotificationContent({ item }: { item: NotificationDTO }) {
  const unread = item.readAt === null
  return (
    <>
      <span className="notification-meta">
        <span className={`badge badge-event badge-event-${item.eventType.replace('ticket.', '')}`}>
          {NOTIFICATION_EVENT_LABELS[item.eventType]}
        </span>
        {unread ? <span className="unread-pill">未讀</span> : <span className="read-label">已讀</span>}
        <time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time>
      </span>
      <span className="notification-title">{headline(item)}</span>
      <span className="notification-body">{item.body}</span>
    </>
  )
}

export function NotificationsPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [params, setParams] = useSearchParams()
  const unreadOnly = params.get('filter') === 'unread'
  const rawPage = Number(params.get('page'))
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1
  const canDeliveries = Boolean(user && hasRolePermission(user.role, 'notification:delivery_read'))

  const list = useQuery({
    queryKey: notificationKeys.list({ unreadOnly, page }),
    queryFn: () => api.notifications.list({ unreadOnly, page, pageSize: PAGE_SIZE }),
  })
  const unread = useUnreadCount()
  const markRead = useMarkNotificationRead()
  const markAll = useMarkAllNotificationsRead()
  const unreadCount = unread.data?.count ?? 0

  function setFilter(next: 'all' | 'unread') {
    setParams(next === 'unread' ? { filter: 'unread' } : {})
  }

  async function open(event: MouseEvent, item: NotificationDTO) {
    event.preventDefault()
    if (item.readAt === null) {
      try {
        await markRead.mutateAsync(item.id)
      } catch (error) {
        showToast(error instanceof ApiError ? error.message : '標記已讀失敗，請稍後再試', 'error')
        if (!item.ticketId) return
      }
    }
    if (item.ticketId) navigate(`/tickets/${item.ticketId}`)
  }

  async function readAll() {
    try {
      const { updated } = await markAll.mutateAsync()
      showToast(updated > 0 ? `已將 ${updated} 則通知標為已讀` : '沒有需要標記的通知', 'info')
    } catch (error) {
      showToast(error instanceof ApiError ? error.message : '操作失敗，請稍後再試', 'error')
    }
  }

  const data = list.data
  return (
    <div>
      <div className="page-header">
        <div>
          <h1>通知中心</h1>
          <p className="page-subtitle">
            {unreadCount > 0 ? `您有 ${unreadCount} 則未讀通知` : '所有通知皆已讀取'}
            ，通知為站內模擬，不會實際寄送電子郵件或簡訊。
          </p>
        </div>
        <div className="page-actions">
          {canDeliveries ? (
            <Link to="/notification-deliveries" className="btn btn-secondary">模擬投遞紀錄</Link>
          ) : null}
          <button
            type="button"
            className="btn btn-primary"
            disabled={unreadCount === 0 || markAll.isPending}
            onClick={readAll}
          >
            {markAll.isPending ? '標記中...' : '全部標為已讀'}
          </button>
        </div>
      </div>

      <div className="segmented" role="group" aria-label="通知篩選">
        <button type="button" className="segmented-btn" aria-pressed={!unreadOnly} onClick={() => setFilter('all')}>
          全部
        </button>
        <button type="button" className="segmented-btn" aria-pressed={unreadOnly} onClick={() => setFilter('unread')}>
          僅未讀{unreadCount > 0 ? `（${unreadCount}）` : ''}
        </button>
      </div>

      {list.isPending ? <div className="loading-state" role="status">載入通知中...</div>
        : list.isError ? <p className="alert alert-error" role="alert">{list.error.message}</p>
        : data && data.items.length > 0 ? (
          <ul className="notification-list" aria-label="通知列表">
            {data.items.map((item) => {
              const unreadItem = item.readAt === null
              const label = `${unreadItem ? '未讀：' : ''}${item.title}`
              return (
                <li key={item.id} className={`notification-item${unreadItem ? ' unread' : ''}`}>
                  {item.ticketId ? (
                    <Link
                      to={`/tickets/${item.ticketId}`}
                      className="notification-main"
                      aria-label={label}
                      onClick={(event) => open(event, item)}
                    >
                      <NotificationContent item={item} />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className="notification-main"
                      aria-label={label}
                      disabled={!unreadItem}
                      onClick={(event) => open(event, item)}
                    >
                      <NotificationContent item={item} />
                    </button>
                  )}
                  {canDeliveries ? (
                    <Link
                      to={`/notification-deliveries?notificationId=${item.id}`}
                      className="btn btn-ghost btn-sm notification-side-action"
                      aria-label={`檢視「${headline(item)}」的模擬投遞`}
                    >
                      投遞紀錄
                    </Link>
                  ) : null}
                </li>
              )
            })}
          </ul>
        ) : (
          <EmptyState
            title={unreadOnly ? '沒有未讀通知' : '目前沒有通知'}
            description={unreadOnly ? '所有通知都已讀取。' : '工單送審、審核結果、指派與新評論會在這裡通知您。'}
          />
        )}
      {data ? (
        <Pagination
          total={data.total}
          page={data.page}
          pageSize={data.pageSize}
          onPageChange={(value) => setParams((previous) => {
            const next = new URLSearchParams(previous)
            if (value > 1) next.set('page', String(value))
            else next.delete('page')
            return next
          })}
        />
      ) : null}
    </div>
  )
}
