import { setTimeout } from 'node:timers/promises'
import { buildApp } from './app.js'
import { readConfig } from './config.js'
import { createDatabase } from './db/client.js'
import type { Database } from './db/client.js'
import { migratePostgres } from './db/migrate.js'
import { seed } from './db/seed.js'
import { checkDatabase } from './routes/health.js'

async function waitForDatabase(db: Database) {
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      await checkDatabase(db)
      return
    } catch {
      if (attempt === 30) throw new Error('資料庫連線重試已達上限')
      await setTimeout(1_000)
    }
  }
}

async function main() {
  const config = readConfig()
  if (!config.databaseUrl) throw new Error('請設定 DATABASE_URL')
  const { db, pool } = createDatabase(config.databaseUrl)
  const app = buildApp({ db, config })

  pool.on('error', () => app.log.error('資料庫的閒置連線中斷'))
  app.addHook('onClose', () => pool.end())

  let phase = '連線'
  try {
    await waitForDatabase(db)
    phase = '遷移'
    await migratePostgres(pool)
    phase = '種子匯入'
    if (config.seedOnStart) await seed(db)
    phase = '啟動 HTTP 服務'
    await app.listen({ host: '0.0.0.0', port: config.port })
  } catch {
    await app.close()
    throw new Error(`啟動失敗（${phase}）`)
  }

  const shutdown = () => {
    app.close().catch(() => {
      process.exitCode = 1
      app.log.error('服務關閉失敗')
    })
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : '啟動服務時發生未預期的錯誤')
  process.exitCode = 1
})
