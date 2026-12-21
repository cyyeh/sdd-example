import { availableTransitions, can, canDeleteTicket, canEditTicket, createCommentSchema, TRANSITION_LABELS } from '@sdd/shared'
import type { CommentDTO, TransitionAction, TransitionBody } from '@sdd/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { PriorityBadge, StatusBadge, TypeBadge } from '../components/Badge'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { ReturnedBanner, TransitionDialog, TransitionPanel, TransitionTimeline } from '../components/TicketWorkflow'
import { useToast } from '../components/Toast'
import { formatDate, formatDateTime, mapZodIssues } from '../lib/format'

export function TicketDetailPage() {
  const { id = '' } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { showToast } = useToast()

  const [action, setAction] = useState<TransitionAction | null>(null)
  const [deleteTicketOpen, setDeleteTicketOpen] = useState(false)
  const [commentToDelete, setCommentToDelete] = useState<CommentDTO | null>(null)
  const [commentBody, setCommentBody] = useState('')
  const [commentError, setCommentError] = useState<string | null>(null)

  const ticketQuery = useQuery({
    queryKey: ['ticket', id],
    queryFn: () => api.tickets.get(id),
    enabled: Boolean(id),
  })

  const commentsQuery = useQuery({
    queryKey: ['comments', id],
    queryFn: () => api.comments.list(id),
    enabled: Boolean(id),
  })

  const transitionsQuery = useQuery({
    queryKey: ['transitions', id],
    queryFn: () => api.tickets.transitions(id),
    enabled: Boolean(id),
  })

  const transitionMutation = useMutation({
    mutationFn: ({ action, body }: { action: TransitionAction; body: TransitionBody }) =>
      api.tickets.transition(id, action, body),
    onSuccess: ({ ticket }, { action }) => {
      setAction(null)
      queryClient.setQueryData(['ticket', id], { ticket })
      void queryClient.invalidateQueries({ queryKey: ['transitions', id] })
      void queryClient.invalidateQueries({ queryKey: ['tickets'] })
      void queryClient.invalidateQueries({ queryKey: ['audit-logs'] })
      showToast(action === 'submit' ? '已送出審批' : `已${TRANSITION_LABELS[action]}`)
    },
    onError: (error) => {
      showToast(error instanceof ApiError ? error.details?.[0]?.message ?? error.message : '審批操作失敗', 'error')
      if (error instanceof ApiError && error.status === 409) {
        setAction(null)
        void ticketQuery.refetch()
        void transitionsQuery.refetch()
      }
    },
  })

  const deleteTicketMutation = useMutation({
    mutationFn: () => api.tickets.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      showToast('工單已刪除')
      navigate('/tickets', { replace: true })
    },
    onError: (error) => {
      setDeleteTicketOpen(false)
      showToast(error instanceof ApiError ? error.message : '刪除工單失敗', 'error')
    },
  })

  const addCommentMutation = useMutation({
    mutationFn: (body: string) => api.comments.create(id, { body }),
    onSuccess: ({ comment }) => {
      setCommentBody('')
      setCommentError(null)
      queryClient.setQueryData<{ items: CommentDTO[] }>(['comments', id], (previous) => ({
        items: [...(previous?.items ?? []), comment],
      }))
      queryClient.invalidateQueries({ queryKey: ['comments', id] })
      queryClient.invalidateQueries({ queryKey: ['ticket', id] })
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      showToast('評論已新增')
    },
    onError: (error) => {
      setCommentError(error instanceof ApiError ? error.message : '新增評論失敗')
    },
  })

  const deleteCommentMutation = useMutation({
    mutationFn: (commentId: string) => api.comments.delete(commentId),
    onSuccess: (_data, commentId) => {
      setCommentToDelete(null)
      queryClient.setQueryData<{ items: CommentDTO[] }>(['comments', id], (previous) => ({
        items: (previous?.items ?? []).filter((item) => item.id !== commentId),
      }))
      queryClient.invalidateQueries({ queryKey: ['comments', id] })
      queryClient.invalidateQueries({ queryKey: ['ticket', id] })
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      showToast('評論已刪除')
    },
    onError: (error) => {
      setCommentToDelete(null)
      showToast(error instanceof ApiError ? error.message : '刪除評論失敗', 'error')
    },
  })

  if (!user) return null

  if (ticketQuery.isPending) {
    return (
      <div className="loading-state" role="status">
        載入工單詳情中...
      </div>
    )
  }

  if (ticketQuery.isError || !ticketQuery.data) {
    return (
      <div className="surface-card">
        <div className="alert alert-error" role="alert">
          {ticketQuery.error instanceof ApiError ? ticketQuery.error.message : '找不到此工單'}
        </div>
        <div className="form-actions">
          <Link to="/tickets" className="btn btn-secondary">
            返回工單列表
          </Link>
        </div>
      </div>
    )
  }

  const { ticket } = ticketQuery.data
  const comments = commentsQuery.data?.items ?? []

  const transitions = transitionsQuery.data?.items ?? []
  const lastTransition = transitions.at(-1)
  const canCreateComment = can(user, 'comment:create')

  const handleCommentSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const parsed = createCommentSchema.safeParse({ body: commentBody })
    if (!parsed.success) {
      const issues = mapZodIssues(parsed.error)
      setCommentError(issues.body ?? '請輸入評論內容')
      return
    }
    setCommentError(null)
    addCommentMutation.mutate(parsed.data.body)
  }

  return (
    <div>
      <nav className="breadcrumb" aria-label="麵包屑導覽">
        <Link to="/tickets">工單列表</Link>
        <span aria-hidden="true">/</span>
        <Link to={`/projects/${ticket.project.id}`}>{ticket.project.key}</Link>
        <span aria-hidden="true">/</span>
        <span>{ticket.title}</span>
      </nav>

      <div className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <Link to={`/projects/${ticket.project.id}`} className="code-chip">
              {ticket.project.key}
            </Link>
            <TypeBadge type={ticket.type} />
            <StatusBadge status={ticket.status} />
            <PriorityBadge priority={ticket.priority} />
          </div>
          <h1>{ticket.title}</h1>
        </div>

        <div className="page-actions">
          {canEditTicket(user, ticket) ? (
            <Link to={`/tickets/${ticket.id}/edit`} className="btn btn-secondary">
              編輯
            </Link>
          ) : null}
          {canDeleteTicket(user, ticket) ? (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => setDeleteTicketOpen(true)}
            >
              刪除
            </button>
          ) : null}
        </div>
      </div>

      {ticket.status === 'draft' && lastTransition?.action === 'return' ? <ReturnedBanner transition={lastTransition} /> : null}

      <div className="detail-grid">
        <div>
          <section className="surface-card">
            <h2 className="section-title">詳細描述</h2>
            <p className="plain-text-body">{ticket.description || '無詳細描述。'}</p>
          </section>

          <TransitionPanel actions={availableTransitions(user, ticket)} assigned={Boolean(ticket.assignee)} onSelect={setAction} />
          <TransitionTimeline items={transitions} pending={transitionsQuery.isPending} failed={transitionsQuery.isError} />

          <section className="surface-card" aria-labelledby="comments-heading">
            <h2 id="comments-heading" className="section-title">
              評論討論（{comments.length}）
            </h2>

            {commentsQuery.isPending ? (
              <div className="loading-state" role="status">
                載入評論中...
              </div>
            ) : comments.length === 0 ? (
              <p className="page-subtitle">目前尚無評論。</p>
            ) : (
              <ul className="comment-list">
                {comments.map((comment) => {
                  const canDeleteComment = can(user, 'comment:delete', comment)
                  return (
                    <li key={comment.id} className="comment-item">
                      <div className="comment-header">
                        <div>
                          <span className="comment-author">{comment.author.name}</span>
                          {' · '}
                          <span className="comment-time">{formatDateTime(comment.createdAt)}</span>
                        </div>
                        {canDeleteComment ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            aria-label={`刪除 ${comment.author.name} 的評論`}
                            onClick={() => setCommentToDelete(comment)}
                          >
                            刪除
                          </button>
                        ) : null}
                      </div>
                      <p className="plain-text-body">{comment.body}</p>
                    </li>
                  )
                })}
              </ul>
            )}

            {canCreateComment ? (
              <form className="comment-form form-stack" onSubmit={handleCommentSubmit} noValidate>
                <div className="form-field">
                  <label htmlFor="comment-body">新增評論</label>
                  <textarea
                    id="comment-body"
                    name="body"
                    className="textarea"
                    placeholder="輸入討論或進度說明（以純文字儲存並保留換行）..."
                    value={commentBody}
                    aria-invalid={Boolean(commentError)}
                    onChange={(event) => {
                      setCommentBody(event.target.value)
                      if (commentError) setCommentError(null)
                    }}
                  />
                  {commentError ? <span className="field-error">{commentError}</span> : null}
                </div>
                <div className="form-actions">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={addCommentMutation.isPending}
                  >
                    {addCommentMutation.isPending ? '送出中...' : '送出評論'}
                  </button>
                </div>
              </form>
            ) : null}
          </section>
        </div>

        <aside className="surface-card" aria-label="工單基本資訊">
          <h2 className="section-title">工單資訊</h2>
          <dl className="meta-list">
            <dt>所屬專案</dt>
            <dd>
              <Link to={`/projects/${ticket.project.id}`}>
                {ticket.project.key} · {ticket.project.name}
              </Link>
            </dd>
            <dt>狀態</dt>
            <dd>
              <StatusBadge status={ticket.status} />
            </dd>
            <dt>優先度</dt>
            <dd>
              <PriorityBadge priority={ticket.priority} />
            </dd>
            <dt>類型</dt>
            <dd>
              <TypeBadge type={ticket.type} />
            </dd>
            <dt>建立者</dt>
            <dd>{ticket.reporter.name}</dd>
            <dt>負責人</dt>
            <dd>{ticket.assignee?.name ?? '未指派'}</dd>
            <dt>到期日</dt>
            <dd className="cell-num">{formatDate(ticket.dueDate)}</dd>
            <dt>建立日期</dt>
            <dd className="cell-num">{formatDate(ticket.createdAt)}</dd>
            <dt>更新日期</dt>
            <dd className="cell-num">{formatDate(ticket.updatedAt)}</dd>
          </dl>
        </aside>
      </div>

      {action ? (
        <TransitionDialog key={action} action={action} pending={transitionMutation.isPending} onCancel={() => setAction(null)}
          onConfirm={(body) => transitionMutation.mutate({ action, body })} />
      ) : null}

      <ConfirmDialog
        open={deleteTicketOpen}
        title="確認刪除工單"
        description={`確定要刪除工單「${ticket.title}」嗎？該工單的所有評論與審批歷程也會一併移除，且無法復原。`}
        confirmLabel="確認刪除"
        isPending={deleteTicketMutation.isPending}
        onConfirm={() => deleteTicketMutation.mutate()}
        onCancel={() => setDeleteTicketOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(commentToDelete)}
        title="確認刪除評論"
        description="確定要刪除這則評論嗎？此操作無法復原。"
        confirmLabel="確認刪除"
        isPending={deleteCommentMutation.isPending}
        onConfirm={() => {
          if (commentToDelete) deleteCommentMutation.mutate(commentToDelete.id)
        }}
        onCancel={() => setCommentToDelete(null)}
      />
    </div>
  )
}
