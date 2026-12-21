import {
  can,
  createTicketSchema,
  hasRolePermission,
  TICKET_PRIORITIES,
  TICKET_PRIORITY_LABELS,
  EDITABLE_FIELDS,
  TICKET_TYPE_LABELS,
  TICKET_TYPES,
  updateTicketSchema,
} from '@sdd/shared'
import type { CreateTicketInput, EditableField, TicketPriority, TicketType, UpdateTicketInput } from '@sdd/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { useToast } from '../components/Toast'
import { mapApiDetails, mapZodIssues } from '../lib/format'

export function TicketFormPage() {
  const { id } = useParams()
  const isEdit = Boolean(id)
  const [searchParams] = useSearchParams()
  const preselectedProjectId = searchParams.get('projectId') ?? ''

  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { showToast } = useToast()

  const [projectId, setProjectId] = useState(preselectedProjectId)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [type, setType] = useState<TicketType>('task')
  const [priority, setPriority] = useState<TicketPriority>('medium')
  const [assigneeId, setAssigneeId] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [initialValues, setInitialValues] = useState<UpdateTicketInput>()

  const projectsQuery = useQuery({
    queryKey: ['projects', { pageSize: 100 }],
    queryFn: () => api.projects.list({ pageSize: 100 }),
  })

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: () => api.users.list(),
  })

  const ticketQuery = useQuery({
    queryKey: ['ticket', id],
    queryFn: () => api.tickets.get(id!),
    enabled: isEdit && Boolean(id),
  })

  useEffect(() => {
    if (!isEdit && preselectedProjectId) {
      setProjectId(preselectedProjectId)
    }
  }, [isEdit, preselectedProjectId])

  useEffect(() => {
    if (isEdit && ticketQuery.data?.ticket && !initialValues) {
      const existing = ticketQuery.data.ticket
      setProjectId(existing.project.id)
      setTitle(existing.title)
      setDescription(existing.description)
      setType(existing.type)
      setPriority(existing.priority)
      setAssigneeId(existing.assignee?.id ?? '')
      setDueDate(existing.dueDate ?? '')
      setInitialValues({
        title: existing.title, description: existing.description, type: existing.type, priority: existing.priority,
        assigneeId: existing.assignee?.id ?? null, dueDate: existing.dueDate,
      })
    }
  }, [isEdit, ticketQuery.data, initialValues])

  const saveMutation = useMutation({
    mutationFn: async (input: { edit: UpdateTicketInput } | { create: CreateTicketInput }) => {
      const result = 'edit' in input ? await api.tickets.update(id!, input.edit) : await api.tickets.create(input.create)
      return result.ticket
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.setQueryData(['ticket', saved.id], { ticket: saved })
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] })
      showToast(isEdit ? '工單已更新' : '工單已建立')
      navigate(`/tickets/${saved.id}`, { replace: isEdit })
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        const details = mapApiDetails(error.details)
        if (Object.keys(details).length > 0) setFieldErrors(details)
        setFormError(error.message)
        if (error.status === 409) void ticketQuery.refetch()
      } else {
        setFormError('儲存工單失敗，請稍後再試')
      }
    },
  })

  if (!user) return null

  if (!isEdit && !hasRolePermission(user.role, 'ticket:create')) {
    return (
      <div className="surface-card">
        <div className="alert alert-error" role="alert">
          您沒有執行此操作的權限
        </div>
        <div className="form-actions">
          <Link to="/tickets" className="btn btn-secondary">
            返回工單列表
          </Link>
        </div>
      </div>
    )
  }

  if (isEdit && ticketQuery.isPending) {
    return (
      <div className="loading-state" role="status">
        載入工單資料中...
      </div>
    )
  }

  if (isEdit && (ticketQuery.isError || !ticketQuery.data)) {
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

  const existingTicket = ticketQuery.data?.ticket
  if (isEdit && existingTicket && !can(user, 'ticket:update', existingTicket)) {
    return (
      <div className="surface-card">
        <div className="alert alert-error" role="alert">
          您沒有執行此操作的權限
        </div>
        <div className="form-actions">
          <Link to={`/tickets/${existingTicket.id}`} className="btn btn-secondary">
            返回工單詳情
          </Link>
        </div>
      </div>
    )
  }

  const projects = projectsQuery.data?.items ?? []
  const assignableUsers = (usersQuery.data?.items ?? []).filter((member) => member.role !== 'viewer')

  const editable = existingTicket ? EDITABLE_FIELDS[existingTicket.status] : undefined
  const isLocked = (field: EditableField) => editable?.includes(field) === false
  const lockedHint = (field: EditableField) =>
    isLocked(field) ? <span className="field-hint" id={`ticket-lock-${field}`}>此狀態下無法修改</span> : null

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)
    const values = { title: title.trim(), description, type, priority, assigneeId: assigneeId || null, dueDate: dueDate || null }

    if (isEdit) {
      if (!initialValues || !editable?.length) return
      const changes = Object.fromEntries(editable
        .filter((field) => values[field] !== initialValues[field])
        .map((field) => [field, values[field]]))
      const parsed = updateTicketSchema.safeParse(changes)
      if (!parsed.success) {
        setFieldErrors(mapZodIssues(parsed.error))
        return
      }
      setFieldErrors({})
      saveMutation.mutate({ edit: parsed.data })
      return
    }

    const parsed = createTicketSchema.safeParse({ ...values, projectId })
    if (!parsed.success) {
      const errors = mapZodIssues(parsed.error)
      if (!projectId) errors.projectId = '請選擇所屬專案'
      setFieldErrors(errors)
      return
    }
    setFieldErrors({})
    saveMutation.mutate({ create: parsed.data })
  }

  return (
    <div>
      <nav className="breadcrumb" aria-label="麵包屑導覽">
        <Link to="/tickets">工單列表</Link>
        <span aria-hidden="true">/</span>
        {isEdit && existingTicket ? (
          <>
            <Link to={`/tickets/${existingTicket.id}`}>{existingTicket.title}</Link>
            <span aria-hidden="true">/</span>
            <span>編輯</span>
          </>
        ) : (
          <span>新增工單</span>
        )}
      </nav>

      <div className="page-header">
        <div>
          <h1>{isEdit ? '編輯工單' : '新增工單'}</h1>
          <p className="page-subtitle">
            {isEdit ? '調整目前狀態允許修改的工單欄位。' : '填寫工單或申請單資訊，建立後將導向詳情頁。'}
          </p>
        </div>
      </div>

      <section className="surface-card">
        {formError ? (
          <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
            {formError}
          </div>
        ) : null}

        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="ticket-project">
                所屬專案<span className="required-mark">*</span>
              </label>
              <select
                id="ticket-project"
                name="projectId"
                className="select"
                value={projectId}
                disabled={isEdit}
                aria-invalid={Boolean(fieldErrors.projectId)}
                onChange={(event) => {
                  setProjectId(event.target.value)
                  if (fieldErrors.projectId) setFieldErrors((prev) => ({ ...prev, projectId: '' }))
                }}
              >
                <option value="">請選擇專案</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.key} · {project.name}
                  </option>
                ))}
              </select>
              {isEdit ? <span className="field-hint">工單建立後不可變更所屬專案</span> : null}
              {fieldErrors.projectId ? <span className="field-error">{fieldErrors.projectId}</span> : null}
            </div>

            <div className="form-field">
              <label htmlFor="ticket-type">工單類型</label>
              <select
                id="ticket-type"
                name="type"
                disabled={isLocked('type')}
                aria-describedby={isLocked('type') ? 'ticket-lock-type' : undefined}
                className="select"
                value={type}
                onChange={(event) => setType(event.target.value as TicketType)}
              >
                {TICKET_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {TICKET_TYPE_LABELS[value]}
                  </option>
                ))}
              </select>
              {lockedHint('type')}
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="ticket-title">
              標題<span className="required-mark">*</span>
            </label>
            <input
              id="ticket-title"
              name="title"
              disabled={isLocked('title')}
              aria-describedby={isLocked('title') ? 'ticket-lock-title' : undefined}
              type="text"
              className="input"
              placeholder="請簡要描述工作或申請項目"
              value={title}
              aria-invalid={Boolean(fieldErrors.title)}
              onChange={(event) => {
                setTitle(event.target.value)
                if (fieldErrors.title) setFieldErrors((prev) => ({ ...prev, title: '' }))
              }}
            />
            {lockedHint('title')}
            {fieldErrors.title ? <span className="field-error">{fieldErrors.title}</span> : null}
          </div>

          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="ticket-priority">優先度</label>
              <select
                id="ticket-priority"
                name="priority"
                disabled={isLocked('priority')}
                aria-describedby={isLocked('priority') ? 'ticket-lock-priority' : undefined}
                className="select"
                value={priority}
                onChange={(event) => setPriority(event.target.value as TicketPriority)}
              >
                {TICKET_PRIORITIES.map((value) => (
                  <option key={value} value={value}>
                    {TICKET_PRIORITY_LABELS[value]}
                  </option>
                ))}
              </select>
              {lockedHint('priority')}
            </div>

            <div className="form-field">
              <label htmlFor="ticket-assignee">負責人</label>
              <select
                id="ticket-assignee"
                name="assigneeId"
                disabled={isLocked('assigneeId')}
                aria-describedby={isLocked('assigneeId') ? 'ticket-lock-assigneeId' : undefined}
                className="select"
                value={assigneeId}
                aria-invalid={Boolean(fieldErrors.assigneeId)}
                onChange={(event) => {
                  setAssigneeId(event.target.value)
                  if (fieldErrors.assigneeId) setFieldErrors((prev) => ({ ...prev, assigneeId: '' }))
                }}
              >
                <option value="">未指派</option>
                {assignableUsers.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
              {lockedHint('assigneeId')}
              {fieldErrors.assigneeId ? <span className="field-error">{fieldErrors.assigneeId}</span> : null}
            </div>

            <div className="form-field">
              <label htmlFor="ticket-due-date">到期日</label>
              <input
                id="ticket-due-date"
                name="dueDate"
                disabled={isLocked('dueDate')}
                aria-describedby={isLocked('dueDate') ? 'ticket-lock-dueDate' : undefined}
                type="date"
                className="input"
                value={dueDate}
                aria-invalid={Boolean(fieldErrors.dueDate)}
                onChange={(event) => {
                  setDueDate(event.target.value)
                  if (fieldErrors.dueDate) setFieldErrors((prev) => ({ ...prev, dueDate: '' }))
                }}
              />
              {lockedHint('dueDate')}
              {fieldErrors.dueDate ? <span className="field-error">{fieldErrors.dueDate}</span> : null}
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="ticket-description">詳細描述</label>
            <textarea
              id="ticket-description"
              name="description"
              disabled={isLocked('description')}
              aria-describedby={isLocked('description') ? 'ticket-lock-description' : undefined}
              className="textarea"
              placeholder="補充背景說明、重現步驟或申請原因（選填）"
              value={description}
              aria-invalid={Boolean(fieldErrors.description)}
              onChange={(event) => {
                setDescription(event.target.value)
                if (fieldErrors.description) setFieldErrors((prev) => ({ ...prev, description: '' }))
              }}
            />
            {lockedHint('description')}
            {fieldErrors.description ? <span className="field-error">{fieldErrors.description}</span> : null}
          </div>

          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={saveMutation.isPending || (isEdit && (!initialValues || editable?.length === 0))}>
              {saveMutation.isPending ? '送出中...' : isEdit ? '儲存變更' : '建立工單'}
            </button>
            <Link
              to={isEdit && existingTicket ? `/tickets/${existingTicket.id}` : '/tickets'}
              className="btn btn-secondary"
            >
              取消
            </Link>
          </div>
        </form>
      </section>
    </div>
  )
}
