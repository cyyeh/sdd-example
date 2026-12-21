import { z } from 'zod'
import { idSchema, strictBodyError, textField, timestampSchema } from './common.js'
import { userRefSchema } from './user.js'

export const createCommentSchema = z.strictObject({ body: textField('評論內容', 5_000) }, strictBodyError)
export const commentDTOSchema = z.object({
  id: idSchema,
  ticketId: idSchema,
  body: z.string(),
  author: userRefSchema,
  createdAt: timestampSchema,
})

export type CreateCommentInput = z.input<typeof createCommentSchema>
export type CommentDTO = z.infer<typeof commentDTOSchema>
