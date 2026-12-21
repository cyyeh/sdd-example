import { dueDateSchema } from '@sdd/shared'
import type { ErrorCode, ErrorDetail } from '@sdd/shared'
import type { z } from 'zod'

const DEFAULT_ERROR_MESSAGES: Record<ErrorCode, string> = {
  VALIDATION_ERROR: '輸入資料有誤，請檢查欄位內容',
  INVALID_CREDENTIALS: '帳號或密碼錯誤',
  UNAUTHENTICATED: '請先登入',
  FORBIDDEN: '您沒有執行此操作的權限',
  NOT_FOUND: '找不到指定的資料',
  CONFLICT: '資料重複，請調整後再試',
  INVALID_TRANSITION: '目前狀態無法執行此操作',
  TICKET_LOCKED: '目前狀態不允許修改此工單',
  INTERNAL_ERROR: '伺服器發生錯誤，請稍後再試',
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '未設定'
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (dateOnly) {
    return `${dateOnly[1]}/${dateOnly[2]}/${dateOnly[3]}`
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}/${month}/${day}`
}

export function formatDateTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${formatDate(value)} ${hours}:${minutes}`
}

/** 將 YYYY-MM-DD 轉為本地午夜的 ISO 時間；nextDay 用於半開區間的結束邊界。 */
export function localBoundary(value: string, nextDay = false): string | undefined {
  if (!value || !dueDateSchema.safeParse(value).success) return undefined
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(0)
  date.setFullYear(year, month - 1, day + Number(nextDay))
  date.setHours(0, 0, 0, 0)
  return date.toISOString()
}

export function formatPercent(ratio: number | null): string {
  return ratio === null ? '—' : `${Math.round(ratio * 100)}%`
}

export function defaultErrorMessage(code?: ErrorCode, fallback?: string): string {
  if (fallback) return fallback
  if (code && code in DEFAULT_ERROR_MESSAGES) return DEFAULT_ERROR_MESSAGES[code]
  return '操作失敗，請稍後再試'
}

export function mapZodIssues(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_form'
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message
    }
  }
  return fieldErrors
}

export function mapApiDetails(details?: ErrorDetail[]): Record<string, string> {
  const fieldErrors: Record<string, string> = {}
  if (!details) return fieldErrors
  for (const detail of details) {
    const key = detail.path || '_form'
    if (!fieldErrors[key]) {
      fieldErrors[key] = detail.message
    }
  }
  return fieldErrors
}

export function isSafeRedirect(target: string | null): target is string {
  return Boolean(target && target.startsWith('/') && !target.startsWith('//') && !target.startsWith('/login'))
}
