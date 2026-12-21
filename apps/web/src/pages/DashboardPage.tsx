import { hasRolePermission, TICKET_STATUS_LABELS } from '@sdd/shared'
import type { DashboardSummary, Role, TicketStatus } from '@sdd/shared'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { PriorityBadge, StatusBadge } from '../components/Badge'
import { EmptyState } from '../components/EmptyState'
import { formatDateTime, formatPercent } from '../lib/format'

type Distribution = DashboardSummary['statusDistribution']

const PENDING_LIMIT = 10

const PENDING_COPY: Record<Role, { kpi: string; title: string; empty: string; hint: string }> = {
  admin: { kpi: '待我審核', title: '待審核項目', empty: '目前沒有待您審核的工單', hint: '已送審與審核中，排除自己建立的工單' },
  manager: { kpi: '待我審核', title: '待審核項目', empty: '目前沒有待您審核的工單', hint: '已送審與審核中，排除自己建立的工單' },
  member: { kpi: '待我處理', title: '待我處理', empty: '目前沒有需要您處理的工單', hint: '指派給您待處理，或被退回待補件的工單' },
  viewer: { kpi: '待處理', title: '待處理項目', empty: '檢視者不需處理審批或工單，因此沒有待辦項目', hint: '檢視者僅能瀏覽，不會有待辦' },
}

function share(count: number, total: number) {
  return total === 0 ? 0 : count / total
}

function countOf(distribution: Distribution, status: TicketStatus) {
  return distribution.find((item) => item.status === status)?.count ?? 0
}

function StatTile({ label, value, hint, testId }: { label: string; value: string; hint: string; testId: string }) {
  return (
    <div className="stat-tile" data-testid={testId}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      <span className="stat-hint">{hint}</span>
    </div>
  )
}

/** 單一序列（各狀態工單數）：一個色相的水平長條，依審批流程順序排列，數值標在條末。 */
function StatusBars({ distribution, total }: { distribution: Distribution; total: number }) {
  const max = Math.max(1, ...distribution.map(({ count }) => count))
  return (
    <ul className="status-bars" aria-label="各審批狀態工單數">
      {distribution.map(({ status, count }) => {
        const label = `${TICKET_STATUS_LABELS[status]} ${count} 張（${formatPercent(share(count, total))}）`
        return (
          <li key={status} className="status-bar-row" aria-label={label} title={label}>
            <span className="status-bar-name">{TICKET_STATUS_LABELS[status]}</span>
            <span className="status-bar-track" aria-hidden="true">
              {count > 0 ? <span className="status-bar-fill" style={{ width: `${(count / max) * 100}%` }} /> : null}
            </span>
            <span className="status-bar-value">{count}</span>
          </li>
        )
      })}
    </ul>
  )
}

function Meter({ ratio, label }: { ratio: number | null; label: string }) {
  const value = ratio ?? 0
  return (
    <span
      className="meter"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      aria-valuetext={formatPercent(ratio)}
      title={`${label}：${formatPercent(ratio)}`}
    >
      {value > 0 ? <span className="meter-fill" style={{ width: `${value * 100}%` }} /> : null}
    </span>
  )
}

function ProjectProgress({ projects }: { projects: DashboardSummary['projectProgress'] }) {
  if (projects.length === 0) return <EmptyState title="統計範圍內尚無專案工單" />
  return (
    <ul className="project-progress" aria-label="各專案進度">
      {projects.map((project) => {
        const done = countOf(project.byStatus, 'done')
        const active = project.byStatus.filter(({ count }) => count > 0)
        return (
          <li key={project.projectId} className="project-progress-row">
            <div className="project-progress-head">
              <Link to={`/projects/${project.projectId}`} className="project-progress-name">
                <span className="project-key">{project.projectKey}</span>
                {project.projectName}
              </Link>
              <span className="project-progress-figure">已完成 {done} / {project.total}</span>
            </div>
            <Meter ratio={share(done, project.total)} label={`${project.projectName} 完成率`} />
            <div className="project-progress-statuses">
              {active.map(({ status, count }) => (
                <span key={status} className="status-count"><StatusBadge status={status} />{count}</span>
              ))}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function DashboardPage() {
  const { user } = useAuth()
  const allowed = Boolean(user && hasRolePermission(user.role, 'dashboard:read'))
  const summary = useQuery({ queryKey: ['dashboard', 'summary'], queryFn: api.dashboard.summary, enabled: allowed })

  if (!user || !allowed || (summary.error instanceof ApiError && summary.error.status === 403)) {
    return <div className="surface-card"><h1>統計儀表板</h1><p className="alert alert-error" role="alert">您沒有檢視儀表板的權限</p></div>
  }

  const copy = PENDING_COPY[user.role]
  const scoped = user.role === 'member'
  const auditSource = hasRolePermission(user.role, 'audit:read')
  const data = summary.data

  return (
    <div className="dashboard">
      <div className="page-header">
        <div>
          <h1>統計儀表板</h1>
          <p className="page-subtitle" data-testid="dashboard-scope">
            {scoped ? '僅統計您建立或負責的工單' : '統計範圍：全部工單'}
            {data ? `・資料更新於 ${formatDateTime(data.generatedAt)}` : ''}
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" disabled={summary.isFetching} onClick={() => summary.refetch()}>
            {summary.isFetching && data ? '更新中...' : '重新整理'}
          </button>
        </div>
      </div>

      {summary.isPending ? <div className="loading-state" role="status">載入儀表板中...</div>
        : summary.isError || !data ? <p className="alert alert-error" role="alert">{summary.error?.message ?? '無法載入儀表板'}</p>
        : (() => {
          const inApproval = countOf(data.statusDistribution, 'submitted') + countOf(data.statusDistribution, 'in_review')
          const { approved, rejected, approvalRate } = data.approvalRatio
          const pendingCount = data.pendingItems.length
          return (
            <>
              <section className="stat-row" aria-label="關鍵指標">
                <StatTile testId="kpi-total" label="工單總數" value={String(data.ticketTotal)}
                  hint={scoped ? '您建立或負責的工單' : '所有專案工單'} />
                <StatTile testId="kpi-pending" label={copy.kpi}
                  value={pendingCount >= PENDING_LIMIT ? `${PENDING_LIMIT}+` : String(pendingCount)} hint={copy.hint} />
                <StatTile testId="kpi-in-approval" label="審批中" value={String(inApproval)} hint="已送審＋審核中" />
                <StatTile testId="kpi-approval-rate" label="核准率" value={formatPercent(approvalRate)}
                  hint={approved + rejected === 0 ? '尚無核准或駁回紀錄' : `核准 ${approved} 次／駁回 ${rejected} 次`} />
              </section>

              <div className="dashboard-grid">
                <section className="surface-card dashboard-card" aria-labelledby="dash-status">
                  <h2 className="section-title" id="dash-status">狀態分佈</h2>
                  <StatusBars distribution={data.statusDistribution} total={data.ticketTotal} />
                </section>

                <section className="surface-card dashboard-card" aria-labelledby="dash-ratio">
                  <h2 className="section-title" id="dash-ratio">核准／駁回比例</h2>
                  <p className="ratio-figure">{formatPercent(approvalRate)}<span>核准率</span></p>
                  <Meter ratio={approvalRate} label="核准率" />
                  <dl className="ratio-legend">
                    <div><dt><span className="swatch swatch-approved" aria-hidden="true" />核准</dt><dd>{approved} 次</dd></div>
                    <div><dt><span className="swatch swatch-rejected" aria-hidden="true" />駁回</dt><dd>{rejected} 次</dd></div>
                  </dl>
                  <p className="card-note">依審批轉換次數計算，非工單張數。</p>
                </section>

                <section className="surface-card dashboard-card dashboard-wide" aria-labelledby="dash-projects">
                  <h2 className="section-title" id="dash-projects">各專案進度</h2>
                  <ProjectProgress projects={data.projectProgress} />
                </section>

                <section className="surface-card dashboard-card" aria-labelledby="dash-pending">
                  <h2 className="section-title" id="dash-pending">{copy.title}</h2>
                  {data.pendingItems.length > 0 ? (
                    <ul className="dashboard-list" aria-label={copy.title}>
                      {data.pendingItems.map((item) => (
                        <li key={item.ticketId}>
                          <Link to={`/tickets/${item.ticketId}`} className="dashboard-list-link">
                            <span className="dashboard-list-title">{item.title}</span>
                            <span className="dashboard-list-meta">
                              <span className="project-key">{item.projectKey}</span>
                              <StatusBadge status={item.status} />
                              <PriorityBadge priority={item.priority} />
                              <time dateTime={item.updatedAt}>{formatDateTime(item.updatedAt)}</time>
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : <EmptyState title={copy.empty} />}
                  {pendingCount >= PENDING_LIMIT ? <p className="card-note">最多顯示 {PENDING_LIMIT} 筆，依更新時間排序。</p> : null}
                </section>

                <section className="surface-card dashboard-card" aria-labelledby="dash-activity">
                  <h2 className="section-title" id="dash-activity">近期活動</h2>
                  <p className="card-note">{auditSource ? '來自稽核日誌的最新 10 筆操作' : '來自您收到的最新 10 則通知'}</p>
                  {data.recentActivity.length > 0 ? (
                    <ol className="activity-list" aria-label="近期活動">
                      {data.recentActivity.map((item) => (
                        <li key={item.id}>
                          <time dateTime={item.occurredAt}>{formatDateTime(item.occurredAt)}</time>
                          {item.ticketId
                            ? <Link to={`/tickets/${item.ticketId}`} className="activity-summary">{item.summary}</Link>
                            : <span className="activity-summary">{item.summary}</span>}
                        </li>
                      ))}
                    </ol>
                  ) : <EmptyState title="目前沒有近期活動" />}
                </section>
              </div>
            </>
          )
        })()}
    </div>
  )
}
