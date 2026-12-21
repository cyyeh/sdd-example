import { TRANSITION_LABELS, TRANSITIONS, transitionBodySchema } from '@sdd/shared'
import type { TicketTransitionDTO, TransitionAction, TransitionBody } from '@sdd/shared'
import { useId, useState } from 'react'
import { formatDateTime } from '../lib/format'
import { RoleBadge, StatusBadge } from './Badge'
import { ConfirmDialog } from './ConfirmDialog'

const actionTone = (action: TransitionAction) => action === 'reject' || action === 'return' ? 'danger' : 'primary'

export function TransitionPanel({ actions, assigned, onSelect }: {
  actions: TransitionAction[]
  assigned: boolean
  onSelect: (action: TransitionAction) => void
}) {
  return (
    <section className="surface-card" aria-labelledby="workflow-actions">
      <h2 className="section-title" id="workflow-actions">審批操作</h2>
      <div className="workflow-actions">
        {actions.map((action) => (
          <button key={action} type="button" className={`btn btn-${actionTone(action)}`}
            disabled={action === 'start_work' && !assigned}
            aria-describedby={action === 'start_work' && !assigned ? 'workflow-assignee-hint' : undefined}
            onClick={() => onSelect(action)}>
            {TRANSITION_LABELS[action]}
          </button>
        ))}
      </div>
      {actions.includes('start_work') && !assigned ? <p className="field-hint" id="workflow-assignee-hint">請先指派負責人</p> : null}
      {actions.length === 0 ? <p className="page-subtitle">目前沒有可用的審批操作。</p> : null}
    </section>
  )
}

export function TransitionDialog({ action, pending, onConfirm, onCancel }: {
  action: TransitionAction
  pending: boolean
  onConfirm: (body: TransitionBody) => void
  onCancel: () => void
}) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string>()
  const id = useId()
  const label = TRANSITION_LABELS[action]
  const required = TRANSITIONS[action].reasonRequired

  return (
    <ConfirmDialog open title={`確認${label}`} description={`確定要執行「${label}」嗎？`}
      confirmLabel="確認" tone={actionTone(action)} isPending={pending} onCancel={onCancel}
      onConfirm={() => {
        const parsed = transitionBodySchema(action).safeParse({ reason })
        if (!parsed.success) {
          setError(parsed.error.issues[0].message)
          return
        }
        onConfirm(parsed.data)
      }}>
      <div className="form-field">
        <label htmlFor={id}>{required ? '原因（必填）' : '原因（選填）'}</label>
        <textarea id={id} data-dialog-focus className="textarea" value={reason}
          required={required} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}
          disabled={pending} onChange={(event) => { setReason(event.target.value); setError(undefined) }} />
        {error ? <span className="field-error" id={`${id}-error`} role="alert">{error}</span> : null}
      </div>
    </ConfirmDialog>
  )
}

export function TransitionTimeline({ items, pending, failed }: {
  items: TicketTransitionDTO[]
  pending: boolean
  failed: boolean
}) {
  return (
    <section className="surface-card" aria-labelledby="workflow-history">
      <h2 className="section-title" id="workflow-history">審批歷程</h2>
      {pending ? <p role="status">載入審批歷程中...</p>
        : failed ? <p className="alert alert-error" role="alert">無法載入審批歷程</p>
        : items.length === 0 ? <p className="page-subtitle">尚無審批紀錄</p>
        : (
          <ol className="workflow-timeline">
            {items.map((item) => (
              <li key={item.id}>
                <strong>{TRANSITION_LABELS[item.action]}</strong>
                <div className="workflow-statuses">
                  <StatusBadge status={item.fromStatus} /><span aria-label="轉為">→</span><StatusBadge status={item.toStatus} />
                </div>
                <div className="workflow-statuses">
                  <span>{item.actor.name}</span><RoleBadge role={item.actor.role} />
                  <time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time>
                </div>
                {item.reason ? <p className="plain-text-body">{item.reason}</p> : null}
              </li>
            ))}
          </ol>
        )}
    </section>
  )
}

export function ReturnedBanner({ transition }: { transition: TicketTransitionDTO }) {
  return (
    <aside className="surface-card workflow-returned" aria-labelledby="workflow-returned">
      <h2 className="section-title" id="workflow-returned">此工單已被退回補件</h2>
      <p className="plain-text-body">{transition.reason}</p>
      <div className="workflow-statuses">
        <span>{transition.actor.name}</span><RoleBadge role={transition.actor.role} />
        <time dateTime={transition.createdAt}>{formatDateTime(transition.createdAt)}</time>
      </div>
    </aside>
  )
}
