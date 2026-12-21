import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// 代理環境預設 NODE_ENV=production，React 19 測試需使用非 production 模式以提供 React.act
if (process.env.NODE_ENV === 'production') {
  process.env.NODE_ENV = 'test'
}

export default defineConfig({
  resolve: {
    alias: { '@sdd/shared': fileURLToPath(new URL('./packages/shared/src/index.ts', import.meta.url)) },
  },
  test: {
    include: ['{apps,packages}/**/test/**/*.test.{ts,tsx}'],
    pool: 'forks',
    maxWorkers: 2,
    hookTimeout: 30_000,
  },
})
