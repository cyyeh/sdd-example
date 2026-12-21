import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface AppConfig {
  jwtKey: Uint8Array
  ephemeralJwtKey: boolean
  cookieSecure: boolean
  logLevel: string
  webDistDir: string
}

export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  const secret = env.JWT_SECRET || undefined
  if (secret && Array.from(secret).length < 32) {
    throw new Error('JWT_SECRET 至少需要 32 個字元')
  }
  const port = Number(env.PORT ?? 3000)
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('PORT 必須是 1 至 65535 的整數')
  }

  return {
    jwtKey: secret ? Buffer.from(secret, 'utf8') : randomBytes(32),
    ephemeralJwtKey: !secret,
    cookieSecure: env.COOKIE_SECURE === 'true',
    logLevel: env.LOG_LEVEL || 'info',
    webDistDir: env.WEB_DIST_DIR
      ? resolve(env.WEB_DIST_DIR)
      : fileURLToPath(new URL('../../web/dist', import.meta.url)),
    databaseUrl: env.DATABASE_URL,
    seedOnStart: env.SEED_ON_START !== 'false',
    port,
  }
}
