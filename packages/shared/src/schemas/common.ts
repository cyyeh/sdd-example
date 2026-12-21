import { z } from 'zod'

export const idSchema = z.uuid({ error: '請輸入有效的識別碼' })
export const timestampSchema = z.iso.datetime({ error: '請輸入有效的時間' })

export const ERROR_CODES = [
  'VALIDATION_ERROR', 'INVALID_CREDENTIALS', 'UNAUTHENTICATED',
  'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'INVALID_TRANSITION', 'TICKET_LOCKED', 'INTERNAL_ERROR',
] as const

export const errorDetailSchema = z.object({ path: z.string(), message: z.string() })
export const errorResponseSchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    details: z.array(errorDetailSchema).optional(),
  }),
})
export type ErrorCode = typeof ERROR_CODES[number]
export type ErrorDetail = z.infer<typeof errorDetailSchema>
export type ErrorResponse = z.infer<typeof errorResponseSchema>

function positiveInteger(label: string, maximum: number) {
  return z.preprocess(
    (value) => typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value,
    z.int({ error: `${label}必須是整數` }).min(1, `${label}至少為 1`).max(maximum, `${label}最多為 ${maximum}`),
  )
}

export const paginationSchema = z.object({
  page: positiveInteger('頁碼', Number.MAX_SAFE_INTEGER).default(1),
  pageSize: positiveInteger('每頁筆數', 100).default(20),
})

export const searchQuerySchema = z.object({
  ...paginationSchema.shape,
  q: plainText('文字').trim().max(100, '關鍵字最多 100 字')
    .transform((value) => value || undefined).optional(),
})

export interface Page<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

export const pageSchema = <Item extends z.ZodType>(item: Item) =>
  z.object({ items: z.array(item), total: z.int(), page: z.int(), pageSize: z.int() })

export const strictBodyError = { error: (issue: { code: string }) =>
  issue.code === 'unrecognized_keys' ? '包含不允許的欄位' : '請提供有效的 JSON 物件',
}

export function plainText(label: string) {
  return z.string({ error: `請輸入${label}` }).regex(/^[^\u0000]*$/, `${label}包含無法儲存的字元`)
}

export function textField(label: string, maximum: number) {
  return plainText(label).trim()
    .min(1, `請輸入${label}`).max(maximum, `${label}最多 ${maximum} 字`)
}

export function descriptionField(maximum: number) {
  return plainText('描述').max(maximum, `描述最多 ${maximum} 字`)
}

export function commaSeparated<T extends z.ZodType<string, string>>(item: T) {
  return z.string({ error: '請以逗號分隔篩選值' })
    .transform((value) => value.split(',').map((part) => part.trim()))
    .pipe(z.array(item)).optional()
}
