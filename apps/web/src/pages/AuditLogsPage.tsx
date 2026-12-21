import {
  AUDIT_ACTIONS, AUDIT_ACTION_LABELS, AUDIT_TARGET_TYPES, AUDIT_TARGET_TYPE_LABELS,
  TICKET_PRIORITY_LABELS, TICKET_TYPE_LABELS, hasRolePermission,
} from '@sdd/shared'
import type { AuditLogDTO } from '@sdd/shared'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { RoleBadge, StatusBadge } from '../components/Badge'
import { EmptyState } from '../components/EmptyState'
import { Pagination } from '../components/Pagination'
import { formatDateTime, localBoundary } from '../lib/format'

const forbidden = '您沒有檢視稽核日誌的權限'
const fieldLabels: Record<string, string> = {
  title: '標題', name: '名稱', description: '描述', priority: '優先度',
  type: '類型', assigneeId: '負責人', dueDate: '到期日',
}

function Actor({ actor }: { actor: AuditLogDTO['actor'] }) {
  return actor ? <div className="workflow-statuses"><span>{actor.name}</span><RoleBadge role={actor.role} /></div> : '—'
}

function changeValue(field: string, value: unknown): string {
  if (value === null || value === undefined) return '未設定'
  if (field === 'priority' && typeof value === 'string' && Object.hasOwn(TICKET_PRIORITY_LABELS, value)) {
    return TICKET_PRIORITY_LABELS[value as keyof typeof TICKET_PRIORITY_LABELS]
  }
  if (field === 'type' && typeof value === 'string' && Object.hasOwn(TICKET_TYPE_LABELS, value)) {
    return TICKET_TYPE_LABELS[value as keyof typeof TICKET_TYPE_LABELS]
  }
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function AuditDetails({ item }: { item: AuditLogDTO }) {
  const { fromStatus, toStatus, reason } = item
  const changes = item.details.changes
  const entries = changes && typeof changes === 'object' && !Array.isArray(changes) ? Object.entries(changes) : []
  return (
    <>
      {fromStatus || toStatus ? (
        <div className="workflow-statuses">
          {fromStatus ? <StatusBadge status={fromStatus} /> : null}
          {fromStatus && toStatus ? <span aria-label="轉為">→</span> : null}
          {toStatus ? <StatusBadge status={toStatus} /> : null}
        </div>
      ) : null}
      {reason ? <p className="plain-text-body">{reason}</p> : null}
      {entries.length ? (
        <details className="audit-changes">
          <summary>欄位差異</summary>
          <dl>
            {entries.map(([field, pair]) => (
              <div key={field}>
                <dt>{fieldLabels[field] ?? field}</dt>
                <dd>{changeValue(field, pair?.from)} → {changeValue(field, pair?.to)}</dd>
              </div>
            ))}
          </dl>
        </details>
      ) : null}
      {!fromStatus && !toStatus && !reason && !entries.length ? '—' : null}
    </>
  )
}

function Target({ item }: { item: AuditLogDTO }) {
  return <><span className="audit-target-type">{AUDIT_TARGET_TYPE_LABELS[item.targetType]}</span>{item.targetLabel}</>
}

export function AuditLogsPage() {
  const { user } = useAuth()
  const allowed = Boolean(user && hasRolePermission(user.role, 'audit:read'))
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const [keyword, setKeyword] = useState(q)
  const actions = AUDIT_ACTIONS.filter((action) => params.get('action')?.split(',').includes(action))
  const targetTypes = AUDIT_TARGET_TYPES.filter((target) => params.get('targetType')?.split(',').includes(target))
  const actorId = params.get('actorId') || undefined
  const fromDate = params.get('from') ?? ''
  const toDate = params.get('to') ?? ''
  const from = localBoundary(fromDate)
  const to = localBoundary(toDate, true)
  const badRange = Boolean((fromDate && !from) || (toDate && !to) || (fromDate && toDate && fromDate > toDate))
  const rawPage = Number(params.get('page'))
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1

  useEffect(() => setKeyword(q), [q])
  useEffect(() => {
    const trimmed = keyword.trim()
    if (trimmed === q) return
    const timer = window.setTimeout(() => {
      setParams((previous) => {
        const next = new URLSearchParams(previous)
        if (trimmed) next.set('q', trimmed)
        else next.delete('q')
        next.delete('page')
        return next
      }, { replace: true })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [keyword, q, setParams])

  const users = useQuery({ queryKey: ['users'], queryFn: api.users.list, enabled: allowed })
  const filters = { action: actions, targetType: targetTypes, actorId, from, to, q, page }
  const logs = useQuery({
    queryKey: ['audit-logs', filters], queryFn: () => api.auditLogs.list(filters), enabled: allowed && !badRange,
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

  if (!allowed || (logs.error instanceof ApiError && logs.error.status === 403)) {
    return <div className="surface-card"><h1>稽核日誌</h1><p className="alert alert-error" role="alert">{forbidden}</p></div>
  }

  const data = logs.data
  return (
    <div>
      <div className="page-header"><h1>稽核日誌</h1></div>
      <section className="filter-panel" aria-label="稽核日誌篩選">
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="audit-q">關鍵字</label>
            <input id="audit-q" className="input" type="search" maxLength={100}
              value={keyword} onChange={(event) => setKeyword(event.target.value)} />
          </div>
          <div className="form-field">
            <label htmlFor="audit-actor">操作者</label>
            <select id="audit-actor" className="select" value={actorId ?? ''} onChange={(event) => update('actorId', event.target.value)}>
              <option value="">所有操作者</option>
              {actorId && !users.data?.items.some(({ id }) => id === actorId) ? <option value={actorId}>指定的操作者</option> : null}
              {users.data?.items.map((actor) => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="audit-from">開始日期</label>
            <input id="audit-from" className="input" type="date" value={fromDate} onChange={(event) => update('from', event.target.value)} />
          </div>
          <div className="form-field">
            <label htmlFor="audit-to">結束日期</label>
            <input id="audit-to" className="input" type="date" value={toDate} onChange={(event) => update('to', event.target.value)} />
          </div>
        </div>
        <fieldset className="audit-filter-group">
          <legend>動作</legend>
          <div className="chip-group">
            {AUDIT_ACTIONS.map((action) => (
              <label className={`filter-chip${actions.includes(action) ? ' selected' : ''}`} key={action}>
                <input type="checkbox" checked={actions.includes(action)} onChange={({ target }) =>
                  update('action', (target.checked ? [...actions, action] : actions.filter((value) => value !== action)).join(','))} />
                {AUDIT_ACTION_LABELS[action]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="audit-filter-group">
          <legend>對象類型</legend>
          <div className="chip-group">
            {AUDIT_TARGET_TYPES.map((targetType) => (
              <label className={`filter-chip${targetTypes.includes(targetType) ? ' selected' : ''}`} key={targetType}>
                <input type="checkbox" checked={targetTypes.includes(targetType)} onChange={({ target }) =>
                  update('targetType', (target.checked ? [...targetTypes, targetType] : targetTypes.filter((value) => value !== targetType)).join(','))} />
                {AUDIT_TARGET_TYPE_LABELS[targetType]}
              </label>
            ))}
          </div>
        </fieldset>
        {params.size ? <div className="filter-footer"><button type="button" className="btn btn-secondary"
          onClick={() => { setKeyword(''); setParams({}) }}>清除篩選</button></div> : null}
      </section>

      {badRange ? <p className="alert alert-error" role="alert">請輸入有效的日期範圍，開始日期不可晚於結束日期。</p>
        : logs.isPending ? <div className="loading-state" role="status">載入稽核日誌中...</div>
        : logs.isError ? <p className="alert alert-error" role="alert">{logs.error.message}</p>
        : data && data.items.length > 0 ? (
          <>
            <div className="table-wrap audit-table">
              <table className="data-table" aria-label="稽核日誌">
                <thead><tr><th>時間</th><th>操作者</th><th>動作</th><th>對象</th><th>狀態與細節</th></tr></thead>
                <tbody>
                  {data.items.map((item) => (
                    <tr key={item.id}>
                      <td><time dateTime={item.occurredAt}>{formatDateTime(item.occurredAt)}</time></td>
                      <td><Actor actor={item.actor} /></td>
                      <td>{AUDIT_ACTION_LABELS[item.action]}</td>
                      <td><Target item={item} /></td>
                      <td><AuditDetails item={item} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="card-list audit-cards" aria-label="稽核日誌">
              {data.items.map((item) => (
                <li className="item-card" key={item.id}>
                  <strong>{AUDIT_ACTION_LABELS[item.action]}</strong>
                  <time dateTime={item.occurredAt}>{formatDateTime(item.occurredAt)}</time>
                  <Actor actor={item.actor} />
                  <div><Target item={item} /></div>
                  <AuditDetails item={item} />
                </li>
              ))}
            </ul>
          </>
        ) : <EmptyState title="沒有符合條件的稽核紀錄" />}
      {!badRange && data ? <Pagination total={data.total} page={data.page} pageSize={data.pageSize}
        onPageChange={(value) => update('page', value > 1 ? String(value) : '')} /> : null}
    </div>
  )
}
