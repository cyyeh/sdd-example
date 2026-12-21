import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'

interface ConfirmDialogProps {
  open: boolean
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
  children?: ReactNode
  tone?: 'danger' | 'primary'
  isPending?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = '確認刪除',
  cancelLabel = '取消',
  children,
  tone = 'danger',
  isPending = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement
    const initial = panel.current?.querySelector<HTMLElement>('[data-dialog-focus]')
      ?? panel.current?.querySelector<HTMLElement>('.dialog-actions button')
    initial?.focus()
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isPending) onCancel()
      if (event.key !== 'Tab') return
      const focusable = panel.current?.querySelectorAll<HTMLElement>('textarea:not(:disabled), button:not(:disabled)')
      const first = focusable?.[0]
      const last = focusable?.[focusable.length - 1]
      const active = document.activeElement
      if (!first || !panel.current?.contains(active) || active === (event.shiftKey ? first : last)) {
        event.preventDefault()
        const target = event.shiftKey ? last : first
        target?.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, isPending, onCancel])

  if (!open) return null

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isPending) onCancel()
      }}
    >
      <div
        className="dialog-panel"
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-desc`}
      >
        <h2 id={`${id}-title`}>{title}</h2>
        <p id={`${id}-desc`}>{description}</p>
        {children}
        <div className="dialog-actions">
          <button type="button" className="btn btn-secondary" disabled={isPending} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" className={`btn btn-${tone}`} disabled={isPending} onClick={onConfirm}>
            {isPending ? '處理中...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
