import { hasRolePermission } from '@sdd/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { PriorityBadge, StatusBadge, TypeBadge } from '../components/Badge'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { EmptyState } from '../components/EmptyState'
import { Pagination } from '../components/Pagination'
import { ProjectFormModal } from '../components/ProjectFormModal'
import { useToast } from '../components/Toast'
import { formatDate } from '../lib/format'

export function ProjectDetailPage() {
  const { id = '' } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { showToast } = useToast()

  const [ticketPage, setTicketPage] = useState(1)
  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  const projectQuery = useQuery({
    queryKey: ['project', id],
    queryFn: () => api.projects.get(id),
    enabled: Boolean(id),
  })

  const ticketsQuery = useQuery({
    queryKey: ['tickets', { projectId: id, page: ticketPage, pageSize: 20 }],
    queryFn: () => api.tickets.list({ projectId: id, page: ticketPage, pageSize: 20 }),
    enabled: Boolean(id),
  })

  const deleteMutation = useMutation({
    mutationFn: () => api.projects.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      showToast('專案已刪除')
      navigate('/projects', { replace: true })
    },
    onError: (error) => {
      setDeleteOpen(false)
      showToast(error instanceof ApiError ? error.message : '刪除專案失敗', 'error')
    },
  })

  if (!user) return null

  if (projectQuery.isPending) {
    return (
      <div className="loading-state" role="status">
        載入專案詳情中...
      </div>
    )
  }

  if (projectQuery.isError || !projectQuery.data) {
    return (
      <div className="surface-card">
        <div className="alert alert-error" role="alert">
          {projectQuery.error instanceof ApiError ? projectQuery.error.message : '找不到此專案'}
        </div>
        <div className="form-actions">
          <Link to="/projects" className="btn btn-secondary">
            返回專案列表
          </Link>
        </div>
      </div>
    )
  }

  const { project } = projectQuery.data
  const canUpdate = hasRolePermission(user.role, 'project:update')
  const canDelete = hasRolePermission(user.role, 'project:delete')
  const canCreateTicket = hasRolePermission(user.role, 'ticket:create')
  const ticketsData = ticketsQuery.data

  return (
    <div>
      <nav className="breadcrumb" aria-label="麵包屑導覽">
        <Link to="/projects">專案管理</Link>
        <span aria-hidden="true">/</span>
        <span>{project.key}</span>
      </nav>

      <div className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="code-chip">{project.key}</span>
            <h1>{project.name}</h1>
          </div>
          <p className="page-subtitle">
            負責人：{project.owner.name} · 共 {project.ticketCount} 張工單 · 更新於 {formatDate(project.updatedAt)}
          </p>
        </div>

        <div className="page-actions">
          {canCreateTicket ? (
            <Link to={`/tickets/new?projectId=${project.id}`} className="btn btn-primary">
              新增工單
            </Link>
          ) : null}
          {canUpdate ? (
            <button type="button" className="btn btn-secondary" onClick={() => setEditOpen(true)}>
              編輯專案
            </button>
          ) : null}
          {canDelete ? (
            <button type="button" className="btn btn-danger" onClick={() => setDeleteOpen(true)}>
              刪除專案
            </button>
          ) : null}
        </div>
      </div>

      <section className="surface-card">
        <h2 className="section-title">專案說明</h2>
        <p className="plain-text-body">{project.description || '尚未填寫專案說明。'}</p>
      </section>

      <section className="surface-card" aria-labelledby="project-tickets-heading">
        <div className="page-header" style={{ marginBottom: 14 }}>
          <h2 id="project-tickets-heading" className="section-title" style={{ margin: 0 }}>
            專案工單（{ticketsData?.total ?? project.ticketCount}）
          </h2>
          <Link to={`/tickets?projectId=${project.id}`} className="btn btn-ghost btn-sm">
            在工單列表篩選檢視
          </Link>
        </div>

        {ticketsQuery.isPending ? (
          <div className="loading-state" role="status">
            載入工單中...
          </div>
        ) : !ticketsData || ticketsData.items.length === 0 ? (
          <EmptyState
            title="此專案目前尚無工單"
            action={
              canCreateTicket ? (
                <Link to={`/tickets/new?projectId=${project.id}`} className="btn btn-primary">
                  新增工單
                </Link>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>標題</th>
                    <th>類型</th>
                    <th>狀態</th>
                    <th>優先度</th>
                    <th>負責人</th>
                    <th>到期日</th>
                  </tr>
                </thead>
                <tbody>
                  {ticketsData.items.map((ticket) => (
                    <tr key={ticket.id}>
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
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card-list">
              {ticketsData.items.map((ticket) => (
                <article key={ticket.id} className="item-card">
                  <div className="item-card-top">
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
                  </div>
                </article>
              ))}
            </div>

            <Pagination
              page={ticketsData.page}
              pageSize={ticketsData.pageSize}
              total={ticketsData.total}
              onPageChange={setTicketPage}
            />
          </>
        )}
      </section>

      <ProjectFormModal
        open={editOpen}
        project={project}
        onClose={() => setEditOpen(false)}
      />

      <ConfirmDialog
        open={deleteOpen}
        title="確認刪除專案"
        description={`確定要刪除專案「${project.key} ${project.name}」嗎？此操作將一併刪除該專案下所有工單與評論，且無法復原。`}
        confirmLabel="刪除專案"
        isPending={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate()}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  )
}
