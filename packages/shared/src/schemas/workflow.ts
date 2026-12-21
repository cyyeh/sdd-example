import { z } from 'zod'
import { ROLES, TRANSITION_ACTIONS } from '../enums.js'
import type { TransitionAction } from '../enums.js'
import { TRANSITIONS } from '../workflow.js'
import { idSchema, plainText, strictBodyError, timestampSchema } from './common.js'
import { ticketDTOSchema, ticketStatusSchema } from './ticket.js'
import { userRefSchema } from './user.js'

export function transitionBodySchema(action: TransitionAction) {
  return z.strictObject({
    reason: plainText('原因').trim().max(1000, '原因最多 1000 字')
      .transform((value) => value || undefined).optional(),
  }, strictBodyError).prefault({}).superRefine(({ reason }, ctx) => {
    if (TRANSITIONS[action].reasonRequired && !reason) {
      ctx.addIssue({ code: 'custom', path: ['reason'], message: '請輸入原因' })
    }
  })
}

export const ticketTransitionDTOSchema = z.object({
  id: idSchema,
  ticketId: idSchema,
  action: z.enum(TRANSITION_ACTIONS),
  fromStatus: ticketStatusSchema,
  toStatus: ticketStatusSchema,
  reason: z.string().nullable(),
  actor: userRefSchema.extend({ role: z.enum(ROLES) }),
  createdAt: timestampSchema,
})

export const transitionResultSchema = z.object({
  ticket: ticketDTOSchema,
  transition: ticketTransitionDTOSchema,
})
export type TransitionBody = z.output<ReturnType<typeof transitionBodySchema>>
export type TicketTransitionDTO = z.infer<typeof ticketTransitionDTOSchema>
export type TransitionResult = z.infer<typeof transitionResultSchema>
