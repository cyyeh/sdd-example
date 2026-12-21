import type { FastifyInstance, FastifyRequest } from 'fastify'
import { invalidField } from './errors.js'

const invalidBody = Symbol('invalidBody')

export function registerJson(app: FastifyInstance) {
  // 延後回應解析錯誤，讓授權順序與欄位驗證一致。
  const parseJson = app.getDefaultJsonParser('error', 'error')
  app.removeAllContentTypeParsers()
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, payload, done) => {
    parseJson(request, payload.toString(), (error, body) => done(null, error ? invalidBody : body))
  })
  app.addContentTypeParser('*', { parseAs: 'string' }, (_request, _payload, done) => {
    done(null, invalidBody)
  })
}

export async function validateJson(request: FastifyRequest) {
  if (request.body === invalidBody) {
    throw invalidField('body', '請使用有效的 application/json 內容')
  }
}
