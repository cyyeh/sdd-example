// @vitest-environment jsdom
import './setup'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { renderApp } from './helpers/renderApp'
import { mockDb } from './msw/handlers'
import { server } from './msw/server'

describe('認證與登入流程（web-ui）', () => {
  it('index.html 宣告 lang="zh-Hant-TW"', () => {
    const html = readFileSync(resolve(import.meta.dirname, '../index.html'), 'utf8')
    expect(html).toContain('<html lang="zh-Hant-TW">')
  })

  it('點擊測試帳號自動填入 Email 與密碼，並可成功登入顯示使用者名稱與角色標籤', async () => {
    const user = userEvent.setup()
    renderApp({ initialPath: '/login' })

    const managerButton = await screen.findByRole('button', { name: /審批主管.*manager@example\.com/ })
    await user.click(managerButton)

    const emailInput = screen.getByLabelText(/電子郵件/) as HTMLInputElement
    const passwordInput = screen.getByLabelText(/密碼/) as HTMLInputElement
    expect(emailInput.value).toBe('manager@example.com')
    expect(passwordInput.value).toBe(['demo', '1234'].join(''))

    await user.click(screen.getByRole('button', { name: '登入' }))

    await waitFor(() => {
      expect(screen.getByTestId('current-location')).toHaveTextContent('/tickets')
    })
    expect(screen.getByText('林美華（審批主管）')).toBeInTheDocument()
    expect(screen.getAllByText('審批主管').length).toBeGreaterThan(0)
  })

  it('輸入錯誤密碼時顯示「帳號或密碼錯誤」並停留在登入頁', async () => {
    const user = userEvent.setup()
    renderApp({ initialPath: '/login' })

    await user.type(await screen.findByLabelText(/電子郵件/), 'admin@example.com')
    await user.type(screen.getByLabelText(/密碼/), 'wrong-input')
    await user.click(screen.getByRole('button', { name: '登入' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('帳號或密碼錯誤')
    expect(screen.getByTestId('current-location')).toHaveTextContent('/login')
  })

  it('未登入造訪 /tickets?status=draft 會導向登入頁，登入後自動回跳原路徑', async () => {
    const user = userEvent.setup()
    renderApp({ initialPath: '/tickets?status=draft' })

    await waitFor(() => {
      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/login?redirect=%2Ftickets%3Fstatus%3Ddraft',
      )
    })

    await user.click(screen.getByRole('button', { name: /一般成員.*member@example\.com/ }))
    await user.click(screen.getByRole('button', { name: '登入' }))

    await waitFor(() => {
      expect(screen.getByTestId('current-location')).toHaveTextContent('/tickets?status=draft')
    })
    expect(screen.getByRole('checkbox', { name: '草稿' })).toBeChecked()
  })

  it('點擊登出會呼叫登出 API 並導向登入頁', async () => {
    const user = userEvent.setup()
    renderApp({ initialPath: '/tickets', userEmail: 'member@example.com' })

    const logoutBtn = await screen.findByRole('button', { name: '登出' })
    await user.click(logoutBtn)

    await waitFor(() => {
      expect(screen.getByTestId('current-location')).toHaveTextContent('/login')
    })
    expect(mockDb.calls.some((c) => c.method === 'POST' && c.url.endsWith('/api/auth/logout'))).toBe(true)
  })

  it('任意 API 回應 401 時清除使用者狀態並導向登入頁帶上 redirect', async () => {
    renderApp({ initialPath: '/projects', userEmail: 'member@example.com' })
    server.use(
      http.get('/api/projects', () =>
        HttpResponse.json(
          { error: { code: 'UNAUTHENTICATED', message: '請先登入' } },
          { status: 401 },
        ),
      ),
    )

    await waitFor(() => {
      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/login?redirect=%2Fprojects',
      )
    })
  })
})
