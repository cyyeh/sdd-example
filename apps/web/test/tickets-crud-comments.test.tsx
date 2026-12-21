// @vitest-environment jsdom
import './setup'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { renderApp } from './helpers/renderApp'
import { MOCK_IDS, mockDb } from './msw/handlers'

describe('工單表單、詳情、評論與角色權限（web-ui）', () => {
  it('清空標題送出時顯示「請輸入標題」且不呼叫 API；負責人選單排除檢視者', async () => {
    const user = userEvent.setup()
    renderApp({
      initialPath: `/tickets/new?projectId=${MOCK_IDS.opsProject}`,
      userEmail: 'member@example.com',
    })

    const titleInput = await screen.findByLabelText(/標題/)
    await user.clear(titleInput)

    await waitFor(() => {
      const assigneeSelect = screen.getByLabelText('負責人')
      expect(within(assigneeSelect).getByRole('option', { name: '陳小安' })).toBeInTheDocument()
      expect(within(assigneeSelect).queryByRole('option', { name: /李怡君/ })).not.toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: '建立工單' }))

    expect(await screen.findByText('請輸入標題')).toBeInTheDocument()
    expect(mockDb.calls.some((c) => c.method === 'POST' && c.url.endsWith('/api/tickets'))).toBe(false)
  })

  it('填寫合法資料建立工單後導向詳情頁並顯示「工單已建立」', async () => {
    const user = userEvent.setup()
    renderApp({
      initialPath: `/tickets/new?projectId=${MOCK_IDS.opsProject}`,
      userEmail: 'member@example.com',
    })

    await waitFor(() => {
      const select = screen.getByLabelText(/所屬專案/) as HTMLSelectElement
      expect(select.value).toBe(MOCK_IDS.opsProject)
    })

    await user.type(screen.getByLabelText(/標題/), '新增監控告警規則')
    await user.type(screen.getByLabelText('詳細描述'), '第一行說明\n第二行說明')
    await user.click(screen.getByRole('button', { name: '建立工單' }))

    await waitFor(() => {
      expect(screen.getByTestId('current-location').textContent).toMatch(/^\/tickets\/00000000-/)
    })
    expect(await screen.findByText('工單已建立')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: '新增監控告警規則' })).toBeInTheDocument()
  })

  it('檢視者在工單詳情看不到編輯、刪除與評論輸入框', async () => {
    renderApp({
      initialPath: `/tickets/${MOCK_IDS.ticketAssignedToMember}`,
      userEmail: 'viewer@example.com',
    })

    expect(await screen.findByRole('heading', { name: 'VPN 連線異常' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '編輯' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '刪除' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('新增評論')).not.toBeInTheDocument()
  })

  it('成員開啟他人工單看不到編輯與刪除，但可新增評論且純文字呈現不解析 HTML', async () => {
    const user = userEvent.setup()
    renderApp({
      initialPath: `/tickets/${MOCK_IDS.ticketOtherUnassigned}`,
      userEmail: 'member@example.com',
    })

    expect(await screen.findByRole('heading', { name: '安排教育訓練' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '編輯' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '刪除' })).not.toBeInTheDocument()

    const commentInput = screen.getByLabelText('新增評論') as HTMLTextAreaElement
    const payload = '<script>alert(1)</script>\n已協助確認場地'
    await user.type(commentInput, payload)
    await user.click(screen.getByRole('button', { name: '送出評論' }))

    expect(await screen.findByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument()
    expect(document.querySelector('script')).toBeNull()
    expect(commentInput.value).toBe('')
  })

  it('成員對他人建立但指派給自己的工單看到編輯但不看到刪除；對自己建立的工單取消刪除確認不呼叫 API', async () => {
    const user = userEvent.setup()
    const { unmount } = renderApp({
      initialPath: `/tickets/${MOCK_IDS.ticketAssignedToMember}`,
      userEmail: 'member@example.com',
    })

    expect(await screen.findByRole('heading', { name: 'VPN 連線異常' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '編輯' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '刪除' })).not.toBeInTheDocument()
    // 僅自己的評論有刪除按鈕
    expect(screen.getByRole('button', { name: '刪除 陳小安 的評論' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '刪除 林美華（審批主管） 的評論' })).not.toBeInTheDocument()

    unmount()

    renderApp({
      initialPath: `/tickets/${MOCK_IDS.ticketOwnMember}`,
      userEmail: 'member@example.com',
    })

    mockDb.tickets.find(({ id }) => id === MOCK_IDS.ticketOwnMember)!.status = 'draft'
    expect(await screen.findByRole('heading', { name: '更新備份排程' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '刪除' }))

    const dialog = screen.getByRole('dialog', { name: '確認刪除工單' })
    await user.click(within(dialog).getByRole('button', { name: '取消' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(mockDb.calls.some((c) => c.method === 'DELETE' && c.url.includes('/api/tickets/'))).toBe(false)
    expect(screen.getByRole('heading', { name: '更新備份排程' })).toBeInTheDocument()
  })

  it('可透過確認對話框刪除自己撰寫的評論並即時從列表移除', async () => {
    const user = userEvent.setup()
    renderApp({
      initialPath: `/tickets/${MOCK_IDS.ticketAssignedToMember}`,
      userEmail: 'member@example.com',
    })

    expect(await screen.findByText('已檢查客戶端設定。')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '刪除 陳小安 的評論' }))

    const dialog = screen.getByRole('dialog', { name: '確認刪除評論' })
    await user.click(within(dialog).getByRole('button', { name: '確認刪除' }))

    await waitFor(() => {
      expect(screen.queryByText('已檢查客戶端設定。')).not.toBeInTheDocument()
    })
    expect(mockDb.calls.some((c) => c.method === 'DELETE' && c.url.includes('/api/comments/'))).toBe(true)
  })
})
