import type { ErrorCode, ErrorDetail } from '@sdd/shared'
import { hasZodFastifySchemaValidationErrors } from '@fastify/type-provider-zod'
import type { FastifyInstance } from 'fastify'

const errors = {
  VALIDATION_ERROR: [400, '輸入資料有誤'],
  INVALID_CREDENTIALS: [401, '帳號或密碼錯誤'],
  UNAUTHENTICATED: [401, '請先登入'],
  FORBIDDEN: [403, '您沒有執行此操作的權限'],
  NOT_FOUND: [404, '找不到指定資源'],
  CONFLICT: [409, '資料已存在'],
  INVALID_TRANSITION: [409, '目前狀態無法執行此操作'],
  TICKET_LOCKED: [409, '目前狀態不允許修改此工單'],
  INTERNAL_ERROR: [500, '伺服器發生錯誤'],
} as const satisfies Record<ErrorCode, readonly [number, string]>

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string = errors[code][1],
    readonly details?: ErrorDetail[],
  ) {
    super(message)
  }
}

export function invalidField(path: string, message: string) {
  return new ApiError('VALIDATION_ERROR', undefined, [{ path, message }])
}

export function required<T>(row: T | undefined): T {
  if (!row) throw new ApiError('NOT_FOUND')
  return row
}

export function hasConstraint(error: unknown, constraint: string): boolean {
  if (!(error instanceof Error)) return false
  if ('constraint' in error && error.constraint === constraint) return true
  return hasConstraint(error.cause, constraint)
}

export function registerErrors(app: FastifyInstance) {
  app.setErrorHandler((error, request, reply) => {
    let response: ApiError
    if (error instanceof ApiError) {
      response = error
    } else if (hasZodFastifySchemaValidationErrors(error)) {
      const details = error.validation.flatMap(({ instancePath, message, params, keyword }) => {
        const path = instancePath.slice(1).replaceAll('/', '.')
        const text = message ?? '欄位格式不正確'
        if (keyword === 'unrecognized_keys' && Array.isArray(params.keys)) {
          return params.keys.map((key) => ({ path: [path, key].filter(Boolean).join('.'), message: text }))
        }
        return [{ path: path || error.validationContext || '', message: text }]
      })
      response = new ApiError('VALIDATION_ERROR', undefined, details)
    } else if (typeof error === 'object' && error && 'code' in error &&
      typeof error.code === 'string' && error.code.startsWith('FST_ERR_CTP_')) {
      response = invalidField('body', '請使用有效的 application/json 內容')
    } else {
      request.log.error({ errorType: error instanceof Error ? error.name : typeof error }, '處理請求時發生未預期的錯誤')
      response = new ApiError('INTERNAL_ERROR')
    }
    return reply.code(errors[response.code][0]).send({
      error: { code: response.code, message: response.message, details: response.details },
    })
  })
}
