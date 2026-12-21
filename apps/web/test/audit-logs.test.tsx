// @vitest-environment jsdom
import './setup'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect, it } from 'vitest'
import type { AuditLogDTO } from '@sdd/shared'
import { renderApp } from './helpers/renderApp'
import { MOCK_IDS, MOCK_USERS, mockDb } from './msw/handlers'
import { server } from './msw/server'

const [admin, manager, member] = MOCK_USERS
const base: AuditLogDTO = {
  id: '00000000-0000-4000-8006-000000000001', actor: manager, occurredAt: '2026-12-12T08:00:00.000Z',
  action: 'ticket.transition', targetType: 'ticket', targetId: MOCK_IDS.ticketOwnMember,
  targetLabel: '年度經費申請', projectId: MOCK_IDS.opsProject,
  fromStatus: 'in_review', toStatus: 'draft', reason: '請補上預算', details: { transition: 'return' }, ip: null,
}

it('稽核篩選同步網址，複選動作和本地整日日期區間送往 API', async () => {
  const user = userEvent.setup()
  renderApp({ initialPath: '/audit-logs', userEmail: admin.email })
  mockDb.auditLogs.push(base, {
    ...base, id: '00000000-0000-4000-8006-000000000002', action: 'ticket.update', targetLabel: '其他工單',
    fromStatus: null, toStatus: null, reason: null, details: { changes: { priority: { from: 'low', to: 'high' } } },
  })
  const table = within(await screen.findByRole('table', { name: '稽核日誌' }))
  expect(table.getByText('其他工單')).toBeInTheDocument()
  await user.click(screen.getByRole('checkbox', { name: '工單狀態轉換' }))
  await waitFor(() => expect(screen.getByTestId('current-location')).toHaveTextContent('action=ticket.transition'))
  const result = within(await screen.findByRole('table', { name: '稽核日誌' }))
  expect(result.getByText('審核中')).toBeInTheDocument()
  expect(result.getByText('草稿')).toBeInTheDocument()
  expect(result.queryByText('其他工單')).not.toBeInTheDocument()

  await user.click(screen.getByRole('checkbox', { name: '更新工單' }))
  await user.selectOptions(screen.getByLabelText('操作者'), manager.id)
  fireEvent.change(screen.getByLabelText('開始日期'), { target: { value: '2026-12-12' } })
  fireEvent.change(screen.getByLabelText('結束日期'), { target: { value: '2026-12-12' } })
  await user.type(screen.getByLabelText('關鍵字'), '預算')
  await waitFor(() => {
    const location = screen.getByTestId('current-location').textContent ?? ''
    const params = new URLSearchParams(location.split('?')[1])
    expect(params.get('q')).toBe('預算')
    expect(params.get('action')).toBe('ticket.transition,ticket.update')
    expect(params.get('actorId')).toBe(manager.id)
    expect(params.get('from')).toBe('2026-12-12')
    expect(params.get('to')).toBe('2026-12-12')
    const request = new URL(mockDb.calls.filter(({ url }) => url.includes('/api/audit-logs')).at(-1)!.url)
    expect(request.searchParams.get('from')).toBe(new Date(2026, 11, 12).toISOString())
    expect(request.searchParams.get('to')).toBe(new Date(2026, 11, 13).toISOString())
    expect(request.searchParams.get('q')).toBe('預算')
  })
})

it('成員看不到稽核入口，直接造訪也不能查詢或看到資料', async () => {
  renderApp({ initialPath: '/audit-logs', userEmail: member.email })
  mockDb.auditLogs.push(base)
  expect(await screen.findByRole('alert')).toHaveTextContent('您沒有檢視稽核日誌的權限')
  expect(screen.queryByRole('link', { name: '稽核日誌' })).not.toBeInTheDocument()
  expect(screen.queryByText(base.targetLabel)).not.toBeInTheDocument()
  expect(mockDb.calls.some(({ url }) => url.includes('/api/audit-logs'))).toBe(false)
})

it('稽核搜尋更新網址時保留已開啟的導覽選單，切換至投遞紀錄後關閉', async () => {
  const user = userEvent.setup()
  renderApp({ initialPath: '/audit-logs', userEmail: admin.email })

  mockDb.auditLogs.push(base)
  await screen.findByRole('table', { name: '稽核日誌' })
  const search = await screen.findByLabelText('關鍵字')
  const toggle = screen.getByRole('button', { name: '開啟導覽選單' })
  fireEvent.change(search, { target: { value: '設備' } })
  await user.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')

  await waitFor(() => expect(screen.getByTestId('current-location'))
    .toHaveTextContent(`/audit-logs?q=${encodeURIComponent('設備')}`))
  await screen.findByText('沒有符合條件的稽核紀錄')
  expect(toggle).toHaveAttribute('aria-expanded', 'true')

  const menu = within(screen.getByRole('navigation', { name: '功能選單' }))
  await user.click(menu.getByRole('link', { name: '模擬投遞紀錄' }))
  expect(screen.getByTestId('current-location')).toHaveTextContent('/notification-deliveries')
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
})

it('API 回 403 顯示稽核權限錯誤', async () => {
  server.use(http.get('/api/audit-logs', () => HttpResponse.json({
    error: { code: 'FORBIDDEN', message: '無權讀取' },
  }, { status: 403 })))
  renderApp({ initialPath: '/audit-logs', userEmail: manager.email })
  expect(await screen.findByRole('alert')).toHaveTextContent('您沒有檢視稽核日誌的權限')
})

it('桌面表格與行動卡片呈現同一筆稽核資料與可展開的差異', async () => {
  const user = userEvent.setup()
  const { container } = renderApp({ initialPath: '/audit-logs', userEmail: manager.email })
  mockDb.auditLogs.push({
    ...base, action: 'ticket.update', fromStatus: null, toStatus: null, reason: null,
    details: { changes: { priority: { from: 'low', to: 'high' } } },
  })
  await waitFor(() => expect(container.querySelector('.table-wrap.audit-table')).toBeInTheDocument())
  const table = within(container.querySelector<HTMLElement>('.table-wrap.audit-table')!)
  const card = within(container.querySelector<HTMLElement>('.card-list.audit-cards')!)
  for (const layout of [table, card]) {
    expect(layout.getByText(base.targetLabel)).toBeInTheDocument()
    const summary = layout.getByText('欄位差異')
    await user.click(summary)
    expect(summary.closest('details')).toHaveAttribute('open')
    expect(layout.getByText('低 → 高')).toBeInTheDocument()
  }
})
