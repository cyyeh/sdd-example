// @vitest-environment jsdom
import './setup'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { renderApp } from './helpers/renderApp'
import { MOCK_IDS, mockDb } from './msw/handlers'

describe('專案管理頁面（web-ui）', () => {
  it('主管建立代碼重複的專案時顯示「專案代碼已存在」', async () => {
    const user = userEvent.setup()
    renderApp({ initialPath: '/projects', userEmail: 'manager@example.com' })

    await user.click(await screen.findByRole('button', { name: '新增專案' }))
    const dialog = screen.getByRole('dialog', { name: '新增專案' })

    await user.type(within(dialog).getByLabelText(/專案代碼/), 'ops')
    await user.type(within(dialog).getByLabelText(/專案名稱/), '重複維運')
    await user.click(within(dialog).getByRole('button', { name: '建立專案' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('專案代碼已存在')
  })

  it('由專案 OPS 詳情頁點擊「新增工單」時，工單表單會預選該專案', async () => {
    const user = userEvent.setup()
    renderApp({ initialPath: `/projects/${MOCK_IDS.opsProject}`, userEmail: 'member@example.com' })

    expect(await screen.findByRole('heading', { name: '維運專案' })).toBeInTheDocument()
    const main = screen.getByRole('main')
    const createLink = within(main).getByRole('link', { name: '新增工單' })
    await user.click(createLink)

    await waitFor(() => {
      expect(screen.getByTestId('current-location')).toHaveTextContent(
        `/tickets/new?projectId=${MOCK_IDS.opsProject}`,
      )
    })

    await waitFor(() => {
      const projectSelect = screen.getByLabelText(/所屬專案/) as HTMLSelectElement
      expect(projectSelect.value).toBe(MOCK_IDS.opsProject)
    })
  })

  it('專案列表支援關鍵字搜尋並顯示專案代碼與工單數', async () => {
    const user = userEvent.setup()
    renderApp({ initialPath: '/projects', userEmail: 'member@example.com' })

    expect((await screen.findAllByText('維運專案')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('OPS').length).toBeGreaterThan(0)
    expect(screen.getAllByText('人資行政').length).toBeGreaterThan(0)

    await user.type(screen.getByLabelText(/關鍵字搜尋/), '人資')

    await waitFor(() => {
      expect(screen.getAllByText('人資行政').length).toBeGreaterThan(0)
      expect(screen.queryByText('維運專案')).not.toBeInTheDocument()
    })
  })

  it('管理員在專案詳情頁看到「刪除專案」，取消確認對話框不呼叫刪除 API；主管看不到該按鈕', async () => {
    const user = userEvent.setup()
    const { unmount } = renderApp({
      initialPath: `/projects/${MOCK_IDS.opsProject}`,
      userEmail: 'admin@example.com',
    })

    const deleteBtn = await screen.findByRole('button', { name: '刪除專案' })
    await user.click(deleteBtn)

    const dialog = screen.getByRole('dialog', { name: '確認刪除專案' })
    await user.click(within(dialog).getByRole('button', { name: '取消' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(mockDb.calls.some((c) => c.method === 'DELETE' && c.url.includes('/api/projects/'))).toBe(false)

    unmount()

    renderApp({
      initialPath: `/projects/${MOCK_IDS.opsProject}`,
      userEmail: 'manager@example.com',
    })

    expect(await screen.findByRole('heading', { name: '維運專案' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '編輯專案' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '刪除專案' })).not.toBeInTheDocument()
  })

  it('一般成員在專案列表看不到新增與編輯專案操作', async () => {
    renderApp({ initialPath: '/projects', userEmail: 'member@example.com' })

    expect((await screen.findAllByText('維運專案')).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: '新增專案' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '編輯' })).not.toBeInTheDocument()
  })
})
