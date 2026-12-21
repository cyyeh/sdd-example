import { expect } from 'vitest'
import type { FastifyInstance } from 'fastify'
import type { UserSummary } from '@sdd/shared'
import { buildApp } from '../../src/app.js'
import { readConfig } from '../../src/config.js'
import { DEMO_PASSWORD } from '../../src/db/seed-data.js'
import { makeDb } from './db.js'

export const missingId = 'ffffffff-ffff-4fff-8fff-ffffffffffff'

export async function makeApp() {
  const fixture = await makeDb()
  const config = readConfig({ LOG_LEVEL: 'silent' })
  const app = buildApp({ db: fixture.db, config })
  return {
    ...fixture, config, app,
    close: async () => {
      await app.close()
      await fixture.close()
    },
  }
}

export async function login(app: FastifyInstance, email: string) {
  const response = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEMO_PASSWORD } })
  expect(response.statusCode, response.body).toBe(200)
  const setCookie = response.headers['set-cookie']
  expect(typeof setCookie).toBe('string')
  const cookie = String(setCookie).split(';', 1)[0]
  return {
    header: { cookie },
    token: cookie.slice('sdd_session='.length),
    user: response.json<{ user: UserSummary }>().user,
    setCookie: String(setCookie),
  }
}
