// @vitest-environment jsdom
import './setup'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { renderApp } from './helpers/renderApp'
import { mockDb } from './msw/handlers'
import { server } from './msw/server'

describe('工單列表篩選、搜尋與中文標籤（web-ui）', () => {
  it('列表顯示繁體中文狀態與優先度標籤及 YYYY/MM/DD 日期格式', async () => {
    renderApp({ initialPath: '/tickets', userEmail: 'member@example.com' })

    expect((await screen.findAllByText('VPN 連線異常')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('草稿').length).toBeGreaterThan(0)
    expect(screen.getAllByText('處理中').length).toBeGreaterThan(0)
    expect(screen.getAllByText('已完成').length).toBeGreaterThan(0)
    expect(screen.getAllByText('2027/01/05').length).toBeGreaterThan(0)
    expect(screen.queryByText('in_progress')).not.toBeInTheDocument()
  })

  it('選擇「處理中」與「高」後網址同步含 status=in_progress&priority=high 並只顯示符合的工單', async () => {
    const user = userEvent.setup()
    renderApp({ initialPath: '/tickets', userEmail: 'member@example.com' })

    await screen.findAllByText('VPN 連線異常')

    await user.click(screen.getByRole('checkbox', { name: '處理中' }))
    await user.click(screen.getByRole('checkbox', { name: '高' }))

    await waitFor(() => {
      const location = screen.getByTestId('current-location').textContent ?? ''
      expect(location).toContain('status=in_progress')
      expect(location).toContain('priority=high')
      expect(location).toBe('/tickets?status=in_progress&priority=high')
    })

    await waitFor(() => {
      expect(screen.getAllByText('調整手機版選單').length).toBeGreaterThan(0)
      expect(screen.queryByText('VPN 連線異常')).not.toBeInTheDocument()
    })
  })

  it('以含篩選條件的網址載入時還原篩選控制項狀態', async () => {
    renderApp({
      initialPath: '/tickets?status=in_progress&priority=high',
      userEmail: 'member@example.com',
    })

    expect(await screen.findByRole('checkbox', { name: '處理中' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: '高' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: '草稿' })).not.toBeChecked()
    expect((await screen.findAllByText('調整手機版選單')).length).toBeGreaterThan(0)
    expect(screen.queryByText('VPN 連線異常')).not.toBeInTheDocument()
  })

  it('關鍵字搜尋延遲約 300ms 才查詢，查無結果時顯示空狀態與「清除篩選」按鈕', async () => {
    const user = userEvent.setup()
    renderApp({ initialPath: '/tickets', userEmail: 'member@example.com' })

    await screen.findAllByText('VPN 連線異常')
    const searchInput = screen.getByLabelText('關鍵字搜尋')

    const callsBefore = mockDb.calls.filter((c) => c.url.includes('/api/tickets')).length
    await user.type(searchInput, '不存在的項目')

    // 剛打完字時尚未發出帶 q 的請求
    const immediateQCalls = mockDb.calls.filter((c) => c.url.includes('q='))
    expect(immediateQCalls.length).toBe(0)

    expect(await screen.findByText('找不到符合條件的工單')).toBeInTheDocument()
    const callsAfter = mockDb.calls.filter((c) => c.url.includes('/api/tickets')).length
    expect(callsAfter).toBeGreaterThan(callsBefore)

    const clearButtons = screen.getAllByRole('button', { name: '清除篩選' })
    await user.click(clearButtons[0])

    await waitFor(() => {
      expect(screen.getByTestId('current-location')).toHaveTextContent('/tickets')
      expect(screen.getAllByText('VPN 連線異常').length).toBeGreaterThan(0)
    })
  })

  it('檢視者在工單列表看不到「新增工單」操作，且收到 403 時顯示繁體中文錯誤訊息', async () => {
    renderApp({ initialPath: '/tickets', userEmail: 'viewer@example.com' })

    expect((await screen.findAllByText('VPN 連線異常')).length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: '新增工單' })).not.toBeInTheDocument()

    server.use(
      http.get('/api/tickets', () =>
        HttpResponse.json(
          { error: { code: 'FORBIDDEN', message: '您沒有執行此操作的權限' } },
          { status: 403 },
        ),
      ),
    )

    renderApp({ initialPath: '/tickets', userEmail: 'viewer@example.com' })
    expect(await screen.findByRole('alert')).toHaveTextContent('您沒有執行此操作的權限')
  })
})
