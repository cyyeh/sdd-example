import {
  hasRolePermission, idSchema, NOTIFICATION_CHANNEL_LABELS, NOTIFICATION_CHANNELS,
  NOTIFICATION_DELIVERY_STATUS_LABELS, NOTIFICATION_DELIVERY_STATUSES,
} from '@sdd/shared'
import type { NotificationChannel, NotificationDeliveryDTO, NotificationDeliveryStatus } from '@sdd/shared'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { EmptyState } from '../components/EmptyState'
import { Pagination } from '../components/Pagination'
import { formatDateTime, localBoundary } from '../lib/format'

const forbidden = '您沒有檢視模擬投遞紀錄的權限'

function pick<T extends string>(values: readonly T[], value: string | null): T | undefined {
  return values.find((item) => item === value)
}

function ChannelBadge({ channel }: { channel: NotificationChannel }) {
  return <span className={`badge badge-channel-${channel}`}>{NOTIFICATION_CHANNEL_LABELS[channel]}</span>
}

function StatusLabel({ item }: { item: NotificationDeliveryDTO }) {
  return (
    <span className="delivery-status">
      <span className="delivery-status-icon" aria-hidden="true">✓</span>
      {NOTIFICATION_DELIVERY_STATUS_LABELS[item.status]}
    </span>
  )
}

function shortId(id: string) {
  return id.slice(-8)
}

export function NotificationDeliveriesPage() {
  const { user } = useAuth()
  const allowed = Boolean(user && hasRolePermission(user.role, 'notification:delivery_read'))
  const [params, setParams] = useSearchParams()
  const channel = pick<NotificationChannel>(NOTIFICATION_CHANNELS, params.get('channel'))
  const status = pick<NotificationDeliveryStatus>(NOTIFICATION_DELIVERY_STATUSES, params.get('status'))
  const rawNotificationId = params.get('notificationId')
  const notificationId = idSchema.safeParse(rawNotificationId).success ? rawNotificationId! : undefined
  const fromDate = params.get('from') ?? ''
  const toDate = params.get('to') ?? ''
  const from = localBoundary(fromDate)
  const to = localBoundary(toDate, true)
  const badRange = Boolean((fromDate && !from) || (toDate && !to) || (fromDate && toDate && fromDate > toDate))
  const rawPage = Number(params.get('page'))
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1

  const filters = { notificationId, channel, status, from, to, page }
  const deliveries = useQuery({
    queryKey: ['notification-deliveries', filters],
    queryFn: () => api.notificationDeliveries.list(filters),
    enabled: allowed && !badRange,
  })

  function update(key: string, value: string) {
    setParams((previous) => {
      const next = new URLSearchParams(previous)
      if (value) next.set(key, value)
      else next.delete(key)
      if (key !== 'page') next.delete('page')
      return next
    })
  }

  if (!allowed || (deliveries.error instanceof ApiError && deliveries.error.status === 403)) {
    return (
      <div className="surface-card">
        <h1>模擬投遞紀錄</h1>
        <p className="alert alert-error" role="alert">{forbidden}</p>
      </div>
    )
  }

  const data = deliveries.data
  return (
    <div>
      <div className="breadcrumb"><Link to="/notifications">通知中心</Link><span aria-hidden="true">/</span><span>模擬投遞紀錄</span></div>
      <div className="page-header">
        <div>
          <h1>模擬投遞紀錄</h1>
          <p className="page-subtitle">每則通知皆以站內、模擬電子郵件與模擬簡訊三個通道記錄，由本機模擬器產生，未連線任何外部服務。</p>
        </div>
      </div>

      <section className="filter-panel" aria-label="投遞紀錄篩選">
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="delivery-channel">通道</label>
            <select id="delivery-channel" className="select" value={channel ?? ''} onChange={(event) => update('channel', event.target.value)}>
              <option value="">所有通道</option>
              {NOTIFICATION_CHANNELS.map((value) => <option key={value} value={value}>{NOTIFICATION_CHANNEL_LABELS[value]}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="delivery-status">狀態</label>
            <select id="delivery-status" className="select" value={status ?? ''} onChange={(event) => update('status', event.target.value)}>
              <option value="">所有狀態</option>
              {NOTIFICATION_DELIVERY_STATUSES.map((value) => (
                <option key={value} value={value}>{NOTIFICATION_DELIVERY_STATUS_LABELS[value]}</option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="delivery-from">開始日期</label>
            <input id="delivery-from" className="input" type="date" value={fromDate} onChange={(event) => update('from', event.target.value)} />
          </div>
          <div className="form-field">
            <label htmlFor="delivery-to">結束日期</label>
            <input id="delivery-to" className="input" type="date" value={toDate} onChange={(event) => update('to', event.target.value)} />
          </div>
        </div>
        {notificationId ? (
          <p className="filter-note">
            僅顯示通知 <code>…{shortId(notificationId)}</code> 的投遞
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => update('notificationId', '')}>顯示全部</button>
          </p>
        ) : null}
        {params.size ? (
          <div className="filter-footer">
            <button type="button" className="btn btn-secondary" onClick={() => setParams({})}>清除篩選</button>
          </div>
        ) : null}
      </section>

      {badRange ? <p className="alert alert-error" role="alert">請輸入有效的日期範圍，開始日期不可晚於結束日期。</p>
        : deliveries.isPending ? <div className="loading-state" role="status">載入投遞紀錄中...</div>
        : deliveries.isError ? <p className="alert alert-error" role="alert">{deliveries.error.message}</p>
        : data && data.items.length > 0 ? (
          <>
            <div className="table-wrap delivery-table">
              <table className="data-table" aria-label="模擬投遞紀錄">
                <thead>
                  <tr><th>時間</th><th>通道</th><th>狀態</th><th>收件對象</th><th>模擬器</th><th>通知編號</th></tr>
                </thead>
                <tbody>
                  {data.items.map((item) => (
                    <tr key={item.id}>
                      <td className="cell-num"><time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time></td>
                      <td><ChannelBadge channel={item.channel} /></td>
                      <td><StatusLabel item={item} /></td>
                      <td className="delivery-address">{item.recipientAddress}</td>
                      <td><code>{item.provider}</code></td>
                      <td><code title={item.notificationId}>…{shortId(item.notificationId)}</code></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="card-list delivery-cards" aria-label="模擬投遞紀錄">
              {data.items.map((item) => (
                <li className="item-card" key={item.id}>
                  <div className="item-card-top">
                    <ChannelBadge channel={item.channel} />
                    <StatusLabel item={item} />
                  </div>
                  <div className="delivery-address">{item.recipientAddress}</div>
                  <div className="item-card-meta">
                    <time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time>
                    <span>模擬器 <code>{item.provider}</code></span>
                    <span>通知 <code>…{shortId(item.notificationId)}</code></span>
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : <EmptyState title="沒有符合條件的投遞紀錄" />}
      {!badRange && data ? (
        <Pagination
          total={data.total}
          page={data.page}
          pageSize={data.pageSize}
          onPageChange={(value) => update('page', value > 1 ? String(value) : '')}
        />
      ) : null}
    </div>
  )
}
