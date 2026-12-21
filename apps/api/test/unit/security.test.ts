import { randomBytes } from 'node:crypto'
import { expect, it } from 'vitest'
import { escapeLike } from '../../src/lib/like.js'
import { hashPassword, verifyPassword } from '../../src/lib/scrypt.js'
import { SESSION_SECONDS, signToken, verifyToken } from '../../src/lib/session.js'

it('密碼使用個別鹽值並可驗證正確和錯誤輸入', async () => {
  const input = randomBytes(20).toString('hex')
  const [first, second] = await Promise.all([hashPassword(input), hashPassword(input)])
  expect(first).not.toContain(input)
  expect(first).not.toBe(second)
  expect(await verifyPassword(input, first)).toBe(true)
  expect(await verifyPassword('輸入錯誤', first)).toBe(false)
  expect(await verifyPassword(input)).toBe(false)
  expect(await verifyPassword(input, '無效格式')).toBe(false)
})

it('JWT 可驗證、竄改或過期時拒絕', async () => {
  const key = randomBytes(32)
  const subject = '00000000-0000-4000-8000-000000000001'
  const start = new Date('2026-01-01T00:00:00Z')
  const token = await signToken(subject, key, start)
  expect(await verifyToken(token, key, start)).toBe(subject)
  const [header, payload, signature] = token.split('.')
  const changedSignature = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1)
  await expect(verifyToken([header, payload, changedSignature].join('.'), key, start)).rejects.toThrow()
  await expect(verifyToken(token, key, new Date(start.getTime() + SESSION_SECONDS * 1000))).rejects.toThrow()
})

it('LIKE 跳脫百分號、底線與反斜線', () => {
  expect(escapeLike(String.raw`a%_\b`)).toBe(String.raw`a\%\_\\b`)
})
