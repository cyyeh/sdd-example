import { z } from 'zod'
import { ROLES } from '../enums.js'
import { idSchema } from './common.js'

export const userRefSchema = z.object({ id: idSchema, name: z.string() })
export const userSummarySchema = userRefSchema.extend({
  email: z.email(),
  role: z.enum(ROLES),
})
export type UserRef = z.infer<typeof userRefSchema>
export type UserSummary = z.infer<typeof userSummarySchema>
