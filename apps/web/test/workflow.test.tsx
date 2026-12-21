// @vitest-environment jsdom
import './setup'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect, it } from 'vitest'
import { renderApp } from './helpers/renderApp'
import { MOCK_IDS, MOCK_USERS, mockDb } from './msw/handlers'
import { server } from './msw/server'
import type { TicketStatus, TicketTransitionDTO } from '@sdd/shared'

const id = MOCK_IDS.ticketOwnMember
const url = `/tickets/${id}`
const [admin, manager, member] = MOCK_USERS

function show(status: TicketStatus, email = member.email, path = url) {
  renderApp({ initialPath: path, userEmail: email })
  const ticket = mockDb.tickets.find((item) => item.id === id)!
  ticket.status = status
  return ticket
}

function workflowPosts() {
  return mockDb.calls.filter(({ method, url }) => method === 'POST' && url.includes('/transitions/'))
}

it('審核中顯示主管操作，退回原因必填，並可取消', async () => {
  const user = userEvent.setup()
  show('in_review', manager.email)
  const panel = await screen.findByRole('region', { name: '審批操作' })
  const buttons = within(panel)
  expect(buttons.getAllByRole('button').map((button) => button.textContent)).toEqual(['核准', '駁回', '退回補件'])
  expect(screen.getByRole('link', { name: '待審核' })).toHaveAttribute('href', '/tickets?status=submitted,in_review')
  const trigger = buttons.getByRole('button', { name: '退回補件' })
  await user.click(trigger)
  const dialog = within(screen.getByRole('dialog', { name: '確認退回補件' }))
  expect(dialog.getByRole('textbox', { name: '原因（必填）' })).toHaveFocus()
  await user.click(dialog.getByRole('button', { name: '確認' }))
  expect(dialog.getByRole('alert')).toHaveTextContent('請輸入原因')
  expect(workflowPosts()).toHaveLength(0)
  await user.click(dialog.getByRole('button', { name: '取消' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(trigger).toHaveFocus()
  expect(workflowPosts()).toHaveLength(0)
})

it.each([admin, manager])('職責分離適用於 $role，無法自審', async (actor) => {
  show('in_review', actor.email).reporter = actor
  const panel = await screen.findByRole('region', { name: '審批操作' })
  expect(within(panel).queryByRole('button')).not.toBeInTheDocument()
})

it('送審更新徽章與歷程，並隱藏編輯、刪除與送審操作', async () => {
  const user = userEvent.setup()
  show('draft')
  expect(await screen.findByText('尚無審批紀錄')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: '編輯' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '送出審批' }))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByRole('textbox', { name: '原因（選填）' })).not.toBeRequired()
  await user.click(dialog.getByRole('button', { name: '確認' }))
  expect(await screen.findByText('已送出審批')).toBeInTheDocument()
  const timeline = within(screen.getByRole('region', { name: '審批歷程' }))
  expect(await timeline.findByText('已送審')).toBeInTheDocument()
  expect(timeline.getByText('送出審批')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '送出審批' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: '編輯' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '刪除' })).not.toBeInTheDocument()
})

function event(action: 'submit' | 'return', index: number): TicketTransitionDTO {
  const returned = action === 'return'
  return {
    id: `00000000-0000-4000-8005-00000000000${index}`, ticketId: id, action,
    fromStatus: returned ? 'submitted' : 'draft', toStatus: returned ? 'draft' : 'submitted',
    actor: returned ? manager : member, reason: returned ? '<b>請補上報價</b>' : null,
    createdAt: `2026-12-12T08:0${index}:00.000Z`,
  }
}

it('已退回草稿顯示原因、操作者及時間，重送後依序列出歷程', async () => {
  const user = userEvent.setup()
  show('draft')
  mockDb.transitions.push(event('submit', 1), event('return', 2))
  expect(await screen.findByRole('heading', { name: '此工單已被退回補件' })).toBeInTheDocument()
  const banner = within(screen.getByRole('complementary', { name: '此工單已被退回補件' }))
  expect(banner.getByText('<b>請補上報價</b>')).toBeInTheDocument()
  expect(banner.getByText(manager.name)).toBeInTheDocument()
  expect(banner.getByText(/2026\/12\/12/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '送出審批' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '確認' }))
  const timeline = within(screen.getByRole('region', { name: '審批歷程' }))
  await waitFor(() => expect(timeline.getAllByRole('listitem')).toHaveLength(3))
  const entries = timeline.getAllByRole('listitem')
  expect(entries.map((item) => item.querySelector('strong')?.textContent)).toEqual(['送出審批', '退回補件', '送出審批'])
  expect(within(entries[1]).getByText('審批主管')).toBeInTheDocument()
  expect(entries[1].querySelector('b')).toBeNull()
  expect(screen.queryByRole('heading', { name: '此工單已被退回補件' })).not.toBeInTheDocument()
})

it('收到 409 重新載入工單與歷程並顯示提示', async () => {
  const user = userEvent.setup()
  const ticket = show('draft')
  server.use(http.post(`/api/tickets/${id}/transitions/submit`, () => {
    ticket.status = 'submitted'
    mockDb.transitions.push(event('submit', 1))
    return HttpResponse.json({ error: { code: 'INVALID_TRANSITION', message: '目前狀態無法執行此操作' } }, { status: 409 })
  }))
  await user.click(await screen.findByRole('button', { name: '送出審批' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '確認' }))
  expect(await screen.findByText('目前狀態無法執行此操作')).toBeInTheDocument()
  expect(await within(screen.getByRole('region', { name: '審批歷程' })).findByText('送出審批')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '送出審批' })).not.toBeInTheDocument()
})

it('核准後只能修改優先度、負責人與到期日，提交只帶變更欄位', async () => {
  const user = userEvent.setup()
  show('approved', manager.email, `${url}/edit`)
  let sent: unknown
  server.use(http.patch(`/api/tickets/${id}`, async ({ request }) => {
    sent = await request.json()
    return HttpResponse.json({ ticket: { ...mockDb.tickets.find((item) => item.id === id), priority: 'high' } })
  }))
  expect(await screen.findByLabelText(/標題/)).toBeDisabled()
  expect(screen.getByLabelText('詳細描述')).toBeDisabled()
  expect(screen.getByLabelText('工單類型')).toBeDisabled()
  expect(screen.queryByLabelText('工單狀態')).not.toBeInTheDocument()
  expect(screen.getAllByText('此狀態下無法修改')).toHaveLength(3)
  expect(screen.getByLabelText('到期日')).toBeEnabled()
  expect(screen.getByLabelText('負責人')).toBeEnabled()
  await user.selectOptions(screen.getByLabelText('優先度'), 'high')
  await user.click(screen.getByRole('button', { name: '儲存變更' }))
  expect(await screen.findByText('工單已更新')).toBeInTheDocument()
  expect(sent).toEqual({ priority: 'high' })
  expect(await screen.findByRole('button', { name: '開始處理' })).toBeDisabled()
  expect(screen.getByText('請先指派負責人')).toBeInTheDocument()
})
