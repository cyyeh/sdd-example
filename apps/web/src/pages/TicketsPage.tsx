import {
  hasRolePermission,
  TICKET_PRIORITIES,
  TICKET_PRIORITY_LABELS,
  TICKET_STATUS_LABELS,
  TICKET_STATUSES,
  TICKET_TYPE_LABELS,
  TICKET_TYPES,
} from '@sdd/shared'
import type { TicketPriority, TicketStatus, TicketType } from '@sdd/shared'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { PriorityBadge, StatusBadge, TypeBadge } from '../components/Badge'
import { EmptyState } from '../components/EmptyState'
import { Pagination } from '../components/Pagination'
import { formatDate } from '../lib/format'

const PAGE_SIZE = 20

const SORT_OPTIONS = [
  { value: '-updatedAt', label: '最近更新（預設）' },
  { value: 'updatedAt', label: '最早更新' },
  { value: '-createdAt', label: '最新建立' },
  { value: 'createdAt', label: '最早建立' },
  { value: '-priority', label: '優先度由高到低' },
  { value: 'priority', label: '優先度由低到高' },
  { value: 'dueDate', label: '到期日由近到遠' },
  { value: '-dueDate', label: '到期日由遠到近' },
] as const

function parseMulti<T extends string>(raw: string | null, allowed: readonly T[]): T[] {
  if (!raw) return []
  const set = new Set(allowed)
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item): item is T => set.has(item as T))
}

export function TicketsPage() {
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()

  const projectId = searchParams.get('projectId') ?? ''
  const statuses = parseMulti<TicketStatus>(searchParams.get('status'), TICKET_STATUSES)
  const priorities = parseMulti<TicketPriority>(searchParams.get('priority'), TICKET_PRIORITIES)
  const types = parseMulti<TicketType>(searchParams.get('type'), TICKET_TYPES)
  const assigneeId = searchParams.get('assigneeId') ?? ''
  const reporterId = searchParams.get('reporterId') ?? ''
  const urlQ = searchParams.get('q') ?? ''
  const sort = searchParams.get('sort') ?? '-updatedAt'
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1)

  const [keyword, setKeyword] = useState(urlQ)

  useEffect(() => {
    setKeyword(urlQ)
  }, [urlQ])

  useEffect(() => {
    const trimmed = keyword.trim()
    if (trimmed === urlQ) return
    const timer = window.setTimeout(() => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev)
        if (trimmed) next.set('q', trimmed)
        else next.delete('q')
        next.delete('page')
        return next
      }, { replace: true })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [keyword, urlQ, setSearchParams])

  const projectsQuery = useQuery({
    queryKey: ['projects', { pageSize: 100 }],
    queryFn: () => api.projects.list({ pageSize: 100 }),
  })

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: () => api.users.list(),
  })

  const ticketsQuery = useQuery({
    queryKey: [
      'tickets',
      { projectId, statuses, priorities, types, assigneeId, reporterId, q: urlQ, sort, page },
    ],
    queryFn: () =>
      api.tickets.list({
        projectId: projectId || undefined,
        status: statuses.length > 0 ? statuses : undefined,
        priority: priorities.length > 0 ? priorities : undefined,
        type: types.length > 0 ? types : undefined,
        assigneeId: assigneeId || undefined,
        reporterId: reporterId || undefined,
        q: urlQ || undefined,
        sort,
        page,
        pageSize: PAGE_SIZE,
      }),
  })

  if (!user) return null

  const canCreate = hasRolePermission(user.role, 'ticket:create')
  const projects = projectsQuery.data?.items ?? []
  const users = usersQuery.data?.items ?? []
  const data = ticketsQuery.data

  const hasActiveFilters = Boolean(
    projectId ||
      statuses.length > 0 ||
      priorities.length > 0 ||
      types.length > 0 ||
      assigneeId ||
      reporterId ||
      urlQ ||
      sort !== '-updatedAt',
  )

  const updateParam = (key: string, value: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      if (value && !(key === 'sort' && value === '-updatedAt')) {
        next.set(key, value)
      } else {
        next.delete(key)
      }
      next.delete('page')
      return next
    })
  }

  const toggleMulti = <T extends string>(key: string, current: T[], target: T, ordered: readonly T[]) => {
    const exists = current.includes(target)
    const nextList = exists
      ? current.filter((item) => item !== target)
      : ordered.filter((item) => item === target || current.includes(item))
    updateParam(key, nextList.join(','))
  }

  const handlePageChange = (nextPage: number) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      if (nextPage <= 1) next.delete('page')
      else next.set('page', String(nextPage))
      return next
    })
  }

  const handleClearFilters = () => {
    setKeyword('')
    setSearchParams(new URLSearchParams())
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>工單列表</h1>
          <p className="page-subtitle">透過多條件篩選與關鍵字快速定位工單與申請單，網址會同步保存目前條件。</p>
        </div>
        {canCreate ? (
          <div className="page-actions">
            <Link
              to={projectId ? `/tickets/new?projectId=${projectId}` : '/tickets/new'}
              className="btn btn-primary"
            >
              新增工單
            </Link>
          </div>
        ) : null}
      </div>

      <section className="filter-panel" aria-label="工單篩選與搜尋">
        <div className="filter-row">
          <div className="filter-group">
            <label htmlFor="ticket-search" className="filter-group-label">
              關鍵字搜尋
            </label>
            <input
              id="ticket-search"
              type="search"
              className="input"
              placeholder="搜尋標題或描述..."
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
            />
          </div>

          <div className="filter-group">
            <label htmlFor="filter-project" className="filter-group-label">
              專案
            </label>
            <select
              id="filter-project"
              className="select"
              value={projectId}
              onChange={(event) => updateParam('projectId', event.target.value)}
            >
              <option value="">全部專案</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.key} · {project.name}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-group">
            <label htmlFor="filter-assignee" className="filter-group-label">
              負責人
            </label>
            <select
              id="filter-assignee"
              className="select"
              value={assigneeId}
              onChange={(event) => updateParam('assigneeId', event.target.value)}
            >
              <option value="">全部負責人</option>
              <option value="none">未指派</option>
              {users
                .filter((member) => member.role !== 'viewer')
                .map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
            </select>
          </div>

          <div className="filter-group">
            <label htmlFor="filter-reporter" className="filter-group-label">
              建立者
            </label>
            <select
              id="filter-reporter"
              className="select"
              value={reporterId}
              onChange={(event) => updateParam('reporterId', event.target.value)}
            >
              <option value="">全部建立者</option>
              {users.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-group">
            <label htmlFor="filter-sort" className="filter-group-label">
              排序方式
            </label>
            <select
              id="filter-sort"
              className="select"
              value={sort}
              onChange={(event) => updateParam('sort', event.target.value)}
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="filter-row">
          <div className="filter-group">
            <span className="filter-group-label">狀態（可複選）</span>
            <div className="chip-group" role="group" aria-label="狀態篩選">
              {TICKET_STATUSES.map((value) => {
                const checked = statuses.includes(value)
                return (
                  <label key={value} className={`filter-chip${checked ? ' selected' : ''}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMulti('status', statuses, value, TICKET_STATUSES)}
                    />
                    <span>{TICKET_STATUS_LABELS[value]}</span>
                  </label>
                )
              })}
            </div>
          </div>

          <div className="filter-group">
            <span className="filter-group-label">優先度（可複選）</span>
            <div className="chip-group" role="group" aria-label="優先度篩選">
              {TICKET_PRIORITIES.map((value) => {
                const checked = priorities.includes(value)
                return (
                  <label key={value} className={`filter-chip${checked ? ' selected' : ''}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMulti('priority', priorities, value, TICKET_PRIORITIES)}
                    />
                    <span>{TICKET_PRIORITY_LABELS[value]}</span>
                  </label>
                )
              })}
            </div>
          </div>

          <div className="filter-group">
            <span className="filter-group-label">類型（可複選）</span>
            <div className="chip-group" role="group" aria-label="類型篩選">
              {TICKET_TYPES.map((value) => {
                const checked = types.includes(value)
                return (
                  <label key={value} className={`filter-chip${checked ? ' selected' : ''}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMulti('type', types, value, TICKET_TYPES)}
                    />
                    <span>{TICKET_TYPE_LABELS[value]}</span>
                  </label>
                )
              })}
            </div>
          </div>
        </div>

        <div className="filter-footer">
          <span className="cell-num">
            {data ? `共找到 ${data.total} 張工單` : '查詢中...'}
          </span>
          {hasActiveFilters ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleClearFilters}>
              清除篩選
            </button>
          ) : null}
        </div>
      </section>

      {ticketsQuery.isPending ? (
        <div className="loading-state" role="status">
          載入工單清單中...
        </div>
      ) : ticketsQuery.isError ? (
        <div className="alert alert-error" role="alert">
          {ticketsQuery.error instanceof ApiError ? ticketsQuery.error.message : '無法載入工單清單'}
        </div>
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title="找不到符合條件的工單"
          description={hasActiveFilters ? '請嘗試放寬篩選條件或清除篩選重新檢視。' : '目前尚無任何工單。'}
          action={
            hasActiveFilters ? (
              <button type="button" className="btn btn-secondary" onClick={handleClearFilters}>
                清除篩選
              </button>
            ) : canCreate ? (
              <Link to="/tickets/new" className="btn btn-primary">
                新增工單
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="ticket-results">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>專案</th>
                  <th>標題</th>
                  <th>類型</th>
                  <th>狀態</th>
                  <th>優先度</th>
                  <th>負責人</th>
                  <th>到期日</th>
                  <th>評論</th>
                  <th>更新日期</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((ticket) => (
                  <tr key={ticket.id}>
                    <td>
                      <Link to={`/projects/${ticket.project.id}`} className="code-chip">
                        {ticket.project.key}
                      </Link>
                    </td>
                    <td>
                      <Link to={`/tickets/${ticket.id}`} className="cell-title">
                        {ticket.title}
                      </Link>
                    </td>
                    <td>
                      <TypeBadge type={ticket.type} />
                    </td>
                    <td>
                      <StatusBadge status={ticket.status} />
                    </td>
                    <td>
                      <PriorityBadge priority={ticket.priority} />
                    </td>
                    <td>{ticket.assignee?.name ?? '未指派'}</td>
                    <td className="cell-num">{formatDate(ticket.dueDate)}</td>
                    <td className="cell-num">{ticket.commentCount}</td>
                    <td className="cell-num">{formatDate(ticket.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card-list" aria-label="工單卡片列表">
            {data.items.map((ticket) => (
              <article key={ticket.id} className="item-card">
                <div className="item-card-top">
                  <Link to={`/projects/${ticket.project.id}`} className="code-chip">
                    {ticket.project.key}
                  </Link>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <TypeBadge type={ticket.type} />
                    <StatusBadge status={ticket.status} />
                    <PriorityBadge priority={ticket.priority} />
                  </div>
                </div>
                <Link to={`/tickets/${ticket.id}`} className="item-card-title">
                  {ticket.title}
                </Link>
                <div className="item-card-meta">
                  <span>負責人：{ticket.assignee?.name ?? '未指派'}</span>
                  <span>到期日：{formatDate(ticket.dueDate)}</span>
                  <span>評論：{ticket.commentCount}</span>
                  <span>更新：{formatDate(ticket.updatedAt)}</span>
                </div>
              </article>
            ))}
          </div>

          <Pagination
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            onPageChange={handlePageChange}
          />
        </div>
      )}
    </div>
  )
}
