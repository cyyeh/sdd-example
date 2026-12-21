// @vitest-environment jsdom
import './setup'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { renderApp } from './helpers/renderApp'
import { MOCK_IDS, MOCK_USERS, mockDb } from './msw/handlers'
import { server } from './msw/server'

const [admin, manager, member, , viewer] = MOCK_USERS
const commentNotificationId = '00000000-0000-4000-8007-000000000001'
const location = () => screen.getByTestId('current-location').textContent ?? ''
const calls = (method: string, path: string) =>
  mockDb.calls.filter((call) => call.method === method && new URL(call.url).pathname === path)

describe('導覽未讀通知提示（web-ui）', () => {
  it('有 2 則未讀時，頂部通知鈴與側欄入口都顯示「2」，成員看不到模擬投遞入口', async () => {
    renderApp({ initialPath: '/tickets', userEmail: member.email })

    expect(await screen.findByTestId('unread-badge')).toHaveTextContent('2')
    const banner = within(screen.getByRole('banner'))
    expect(banner.getByRole('link', { name: '通知，2 則未讀' })).toHaveAttribute('href', '/notifications')
    const sidebar = within(screen.getByRole('complementary', { name: '主導覽列' }))
    expect(sidebar.getByRole('link', { name: '通知中心，2 則未讀' })).toHaveTextContent('2')
    expect(sidebar.getByRole('link', { name: '儀表板' })).toHaveAttribute('href', '/dashboard')
    expect(screen.queryByRole('link', { name: '模擬投遞紀錄' })).not.toBeInTheDocument()
  })

  it('沒有未讀時不顯示徽章', async () => {
    renderApp({ initialPath: '/tickets', userEmail: viewer.email })
    expect(await screen.findByRole('link', { name: '通知，沒有未讀通知' })).toBeInTheDocument()
    expect(screen.queryByTestId('unread-badge')).not.toBeInTheDocument()
  })
})

describe('站內通知中心（web-ui）', () => {
  it('列表顯示中文事件名稱，點擊未讀通知會標記已讀、導向工單並更新徽章', async () => {
    const user = userEvent.setup()
    renderApp({ initialPath: '/notifications', userEmail: member.email })

    const list = within(await screen.findByRole('list', { name: '通知列表' }))
    expect(list.getByText('新增評論')).toBeInTheDocument()
    expect(list.getByText('工單已指派')).toBeInTheDocument()
    expect(list.getByText('工單已核准')).toBeInTheDocument()
    expect(screen.queryByText('ticket.commented')).not.toBeInTheDocument()
    expect(list.getAllByText('未讀')).toHaveLength(2)

    await user.click(list.getByRole('link', { name: '未讀：新增評論｜VPN 連線異常' }))

    await waitFor(() => expect(location()).toBe(`/tickets/${MOCK_IDS.ticketAssignedToMember}`))
    expect(calls('PATCH', `/api/notifications/${commentNotificationId}/read`)).toHaveLength(1)
    expect(mockDb.notifications.find(({ id }) => id === commentNotificationId)?.readAt).not.toBeNull()
    await waitFor(() => expect(screen.getByTestId('unread-badge')).toHaveTextContent('1'))
  })

  it('點擊已讀通知只導向工單，不重複呼叫標記 API', async () => {
    const user = userEvent.setup()
    renderApp({ initialPath: '/notifications', userEmail: member.email })

    await user.click(await screen.findByRole('link', { name: '工單已核准｜更新備份排程' }))
    await waitFor(() => expect(location()).toBe(`/tickets/${MOCK_IDS.ticketOwnMember}`))
    expect(mockDb.calls.some(({ method }) => method === 'PATCH')).toBe(false)
  })

  it('全部標為已讀後清除未讀樣式，導覽未讀提示消失', async () => {
    const user = userEvent.setup()
    renderApp({ initialPath: '/notifications', userEmail: member.email })

    const list = within(await screen.findByRole('list', { name: '通知列表' }))
    expect(await screen.findByTestId('unread-badge')).toHaveTextContent('2')
    await user.click(screen.getByRole('button', { name: '全部標為已讀' }))

    await waitFor(() => expect(list.queryAllByText('未讀')).toHaveLength(0))
    expect(list.getAllByText('已讀')).toHaveLength(3)
    expect(calls('POST', '/api/notifications/read-all')).toHaveLength(1)
    await waitFor(() => expect(screen.queryByTestId('unread-badge')).not.toBeInTheDocument())
    expect(screen.getByRole('link', { name: '通知，沒有未讀通知' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '全部標為已讀' })).toBeDisabled()
    expect(await screen.findByText('已將 2 則通知標為已讀')).toBeInTheDocument()
  })

  it('「僅未讀」篩選同步網址並以 unreadOnly=true 查詢', async () => {
    const user = userEvent.setup()
    renderApp({ initialPath: '/notifications', userEmail: member.email })

    await screen.findByRole('list', { name: '通知列表' })
    await user.click(screen.getByRole('button', { name: '僅未讀（2）' }))
    await waitFor(() => expect(location()).toBe('/notifications?filter=unread'))
    const list = within(await screen.findByRole('list', { name: '通知列表' }))
    await waitFor(() => expect(list.getAllByRole('listitem')).toHaveLength(2))
    const request = calls('GET', '/api/notifications').at(-1)!
    expect(new URL(request.url).searchParams.get('unreadOnly')).toBe('true')
  })

  it('沒有通知時顯示繁體中文空狀態', async () => {
    renderApp({ initialPath: '/notifications', userEmail: viewer.email })
    expect(await screen.findByText('目前沒有通知')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '全部標為已讀' })).toBeDisabled()
  })
})

describe('模擬投遞紀錄檢視（web-ui）', () => {
  it('主管可由導覽開啟，看到中文通道、狀態與本機模擬器，並可依通道篩選', async () => {
    const user = userEvent.setup()
    renderApp({ initialPath: '/tickets', userEmail: manager.email })

    await user.click(await screen.findByRole('link', { name: '模擬投遞紀錄' }))
    const table = within(await screen.findByRole('table', { name: '模擬投遞紀錄' }))
    // 主管可檢視全部收件人的投遞：5 則通知 × 3 通道。
    const total = mockDb.deliveries.length
    expect(total).toBe(mockDb.notifications.length * 3)
    for (const label of ['站內', '模擬電子郵件', '模擬簡訊']) {
      expect(table.getAllByText(label)).toHaveLength(mockDb.notifications.length)
    }
    expect(table.getAllByText('模擬投遞成功')).toHaveLength(total)
    expect(table.getAllByText('local-simulator')).toHaveLength(total)
    expect(table.getByText(manager.email)).toBeInTheDocument()
    expect(table.queryByText('email')).not.toBeInTheDocument()
    expect(screen.getByText(/未連線任何外部服務/)).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('通道'), 'email')
    await waitFor(() => expect(location()).toBe('/notification-deliveries?channel=email'))
    await waitFor(() => expect(within(screen.getByRole('table', { name: '模擬投遞紀錄' })).queryByText('站內')).not.toBeInTheDocument())
    const request = calls('GET', '/api/notification-deliveries').at(-1)!
    expect(new URL(request.url).searchParams.get('channel')).toBe('email')
  })

  it('管理員從通知中心點「投遞紀錄」只看該通知的三筆投遞', async () => {
    const user = userEvent.setup()
    renderApp({ initialPath: '/notifications', userEmail: admin.email })

    await user.click(await screen.findByRole('link', { name: '檢視「VPN 連線異常」的模擬投遞' }))
    const adminNotification = mockDb.notifications.find(({ recipientId }) => recipientId === admin.id)!
    await waitFor(() => expect(location()).toBe(`/notification-deliveries?notificationId=${adminNotification.id}`))
    expect(await screen.findByText(/僅顯示通知/)).toBeInTheDocument()
    const request = calls('GET', '/api/notification-deliveries').at(-1)!
    expect(new URL(request.url).searchParams.get('notificationId')).toBe(adminNotification.id)
    const table = within(screen.getByRole('table', { name: '模擬投遞紀錄' }))
    expect(table.getAllByRole('row')).toHaveLength(4)
  })

  it('成員直接造訪投遞頁顯示無權限訊息，不查詢也不顯示紀錄', async () => {
    renderApp({ initialPath: '/notification-deliveries', userEmail: member.email })
    expect(await screen.findByRole('alert')).toHaveTextContent('您沒有檢視模擬投遞紀錄的權限')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByText('local-simulator')).not.toBeInTheDocument()
    expect(mockDb.calls.some(({ url }) => url.includes('/api/notification-deliveries'))).toBe(false)
  })

  it('API 回 403 時同樣顯示無權限訊息', async () => {
    server.use(http.get('/api/notification-deliveries', () => HttpResponse.json({
      error: { code: 'FORBIDDEN', message: '無權讀取' },
    }, { status: 403 })))
    renderApp({ initialPath: '/notification-deliveries', userEmail: manager.email })
    expect(await screen.findByRole('alert')).toHaveTextContent('您沒有檢視模擬投遞紀錄的權限')
  })
})

describe('通知與投遞的行動版面（< 768px）', () => {
  const css = readFileSync(resolve(import.meta.dirname, '../src/styles/global.css'), 'utf8')
  const mobileBlocks = [...css.matchAll(/@media \(max-width: 767px\) \{([\s\S]*?)\n\}/g)].map(([, body]) => body).join('\n')

  it('投遞紀錄同時輸出桌面表格與行動卡片，行動斷點隱藏表格、改顯示卡片', async () => {
    const { container } = renderApp({ initialPath: '/notification-deliveries', userEmail: manager.email })
    await screen.findByRole('table', { name: '模擬投遞紀錄' })
    const cards = container.querySelector<HTMLElement>('.card-list.delivery-cards')!
    expect(within(cards).getAllByRole('listitem')).toHaveLength(mockDb.deliveries.length)
    expect(within(cards).getAllByText('模擬簡訊')).toHaveLength(mockDb.notifications.length)
    expect(mobileBlocks).toMatch(/\.table-wrap \{\s*display: none;/)
    expect(mobileBlocks).toMatch(/\.card-list \{\s*display: flex;/)
  })

  it('通知鈴觸控區至少 44px，通知卡片於行動版可換行且無固定寬度', () => {
    expect(css).toMatch(/\.header-icon-btn \{[^}]*width: var\(--touch-min\);[^}]*height: var\(--touch-min\);/)
    expect(css).toMatch(/\.notification-main \{[^}]*min-width: 0;[^}]*min-height: var\(--touch-min\);/)
    expect(mobileBlocks).toMatch(/\.notification-item \{\s*flex-wrap: wrap;/)
    expect(mobileBlocks).toMatch(/\.segmented-btn \{[^}]*min-height: var\(--touch-min\);/)
  })
})
