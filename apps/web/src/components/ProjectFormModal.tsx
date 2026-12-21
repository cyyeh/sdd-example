import { createProjectSchema, updateProjectSchema } from '@sdd/shared'
import type { ProjectDTO } from '@sdd/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api, ApiError } from '../api/client'
import { useToast } from '../components/Toast'
import { mapApiDetails, mapZodIssues } from '../lib/format'

interface ProjectFormModalProps {
  open: boolean
  project?: ProjectDTO | null
  onClose: () => void
  onSaved?: (project: ProjectDTO) => void
}

export function ProjectFormModal({ open, project, onClose, onSaved }: ProjectFormModalProps) {
  const isEdit = Boolean(project)
  const queryClient = useQueryClient()
  const { showToast } = useToast()

  const [keyValue, setKeyValue] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setKeyValue(project?.key ?? '')
    setName(project?.name ?? '')
    setDescription(project?.description ?? '')
    setFieldErrors({})
    setFormError(null)
  }, [open, project])

  const mutation = useMutation({
    mutationFn: async () => {
      if (isEdit && project) {
        const parsed = updateProjectSchema.parse({ name, description })
        const res = await api.projects.update(project.id, parsed)
        return res.project
      }
      const parsed = createProjectSchema.parse({ key: keyValue, name, description })
      const res = await api.projects.create(parsed)
      return res.project
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.invalidateQueries({ queryKey: ['project', saved.id] })
      showToast(isEdit ? '專案已更新' : '專案已建立')
      onSaved?.(saved)
      onClose()
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        if (error.code === 'CONFLICT') {
          const message = error.message || '專案代碼已存在'
          setFieldErrors((prev) => ({ ...prev, key: message }))
          setFormError(message)
          return
        }
        const details = mapApiDetails(error.details)
        if (Object.keys(details).length > 0) setFieldErrors(details)
        setFormError(error.message)
      } else {
        setFormError('儲存失敗，請稍後再試')
      }
    },
  })

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !mutation.isPending) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, mutation.isPending, onClose])

  if (!open) return null

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)

    const schema = isEdit ? updateProjectSchema : createProjectSchema
    const input = isEdit
      ? { name, description }
      : { key: keyValue, name, description }
    const parsed = schema.safeParse(input)
    if (!parsed.success) {
      setFieldErrors(mapZodIssues(parsed.error))
      return
    }
    setFieldErrors({})
    mutation.mutate()
  }

  return (
    <div
      className="dialog-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !mutation.isPending) onClose()
      }}
    >
      <div
        className="dialog-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-modal-title"
      >
        <h2 id="project-modal-title">{isEdit ? '編輯專案' : '新增專案'}</h2>

        {formError ? (
          <div className="alert alert-error" role="alert">
            {formError}
          </div>
        ) : null}

        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          <div className="form-field">
            <label htmlFor="project-key">
              專案代碼<span className="required-mark">*</span>
            </label>
            <input
              id="project-key"
              name="key"
              type="text"
              className="input"
              placeholder="例如：OPS"
              value={keyValue}
              disabled={isEdit}
              aria-invalid={Boolean(fieldErrors.key)}
              onChange={(event) => {
                setKeyValue(event.target.value)
                if (fieldErrors.key) setFieldErrors((prev) => ({ ...prev, key: '' }))
              }}
            />
            {isEdit ? (
              <span className="field-hint">專案代碼建立後不可變更</span>
            ) : (
              <span className="field-hint">以英文字母開頭，共 2 至 10 碼英數字（自動轉大寫）</span>
            )}
            {fieldErrors.key ? <span className="field-error">{fieldErrors.key}</span> : null}
          </div>

          <div className="form-field">
            <label htmlFor="project-name">
              專案名稱<span className="required-mark">*</span>
            </label>
            <input
              id="project-name"
              name="name"
              type="text"
              className="input"
              placeholder="請輸入專案名稱"
              value={name}
              aria-invalid={Boolean(fieldErrors.name)}
              onChange={(event) => {
                setName(event.target.value)
                if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: '' }))
              }}
            />
            {fieldErrors.name ? <span className="field-error">{fieldErrors.name}</span> : null}
          </div>

          <div className="form-field">
            <label htmlFor="project-description">專案描述</label>
            <textarea
              id="project-description"
              name="description"
              className="textarea"
              placeholder="選填，說明此專案的負責範圍"
              value={description}
              aria-invalid={Boolean(fieldErrors.description)}
              onChange={(event) => {
                setDescription(event.target.value)
                if (fieldErrors.description) setFieldErrors((prev) => ({ ...prev, description: '' }))
              }}
            />
            {fieldErrors.description ? <span className="field-error">{fieldErrors.description}</span> : null}
          </div>

          <div className="dialog-actions">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={mutation.isPending}
              onClick={onClose}
            >
              取消
            </button>
            <button type="submit" className="btn btn-primary" disabled={mutation.isPending}>
              {mutation.isPending ? '儲存中...' : isEdit ? '儲存變更' : '建立專案'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
