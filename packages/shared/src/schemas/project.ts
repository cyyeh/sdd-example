import { z } from 'zod'
import { descriptionField, idSchema, searchQuerySchema, strictBodyError, textField, timestampSchema } from './common.js'
import { userRefSchema } from './user.js'

const key = z.string({ error: '請輸入專案代碼' }).trim().toUpperCase()
  .regex(/^[A-Z][A-Z0-9]{1,9}$/, '專案代碼須以英文字母開頭，共 2 至 10 碼英數字')
const name = textField('專案名稱', 100)
const description = descriptionField(2_000)

export const createProjectSchema = z.strictObject({
  key, name, description: description.default(''),
}, strictBodyError)

export const updateProjectSchema = z.strictObject({
  name: name.optional(), description: description.optional(),
}, strictBodyError)

export const projectQuerySchema = searchQuerySchema
export const projectRefSchema = z.object({ id: idSchema, key: z.string(), name: z.string() })
export const projectDTOSchema = projectRefSchema.extend({
  description: z.string(),
  owner: userRefSchema,
  ticketCount: z.int(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
})

export type CreateProjectInput = z.input<typeof createProjectSchema>
export type UpdateProjectInput = z.input<typeof updateProjectSchema>
export type ProjectQuery = z.output<typeof projectQuerySchema>
export type ProjectDTO = z.infer<typeof projectDTOSchema>
