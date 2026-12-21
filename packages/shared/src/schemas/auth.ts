import { z } from 'zod'
import { strictBodyError } from './common.js'
import { userSummarySchema } from './user.js'

export const loginSchema = z.strictObject({
  email: z.string({ error: '請輸入電子郵件' }).trim().toLowerCase()
    .max(254, '電子郵件最多 254 字').pipe(z.email({ error: '請輸入有效的電子郵件' })),
  password: z.string({ error: '請輸入密碼' }).min(1, '請輸入密碼'),
}, strictBodyError)

export const authResponseSchema = z.object({ user: userSummarySchema })
export type LoginInput = z.input<typeof loginSchema>
