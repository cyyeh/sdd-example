// @vitest-environment jsdom
import './setup'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TICKET_STATUS_LABELS, TICKET_STATUSES } from '@sdd/shared'
import type { TicketDTO, TicketTransitionDTO, TransitionAction } from '@sdd/shared'
import { describe, expect, it } from 'vitest'
import { renderApp } from './helpers/renderApp'
import { MOCK_IDS, MOCK_USERS, mockDb } from './msw/handlers'

const [admin, manager, member, , viewer] = MOCK_USERS
const location = () => screen.getByTestId('current-location').textContent ?? ''
const kpi = (id: string) => within(screen.getByTestId(id))

function ticket(id: string): TicketDTO {
  return mockDb.tickets.find((item) => item.id === id)!
}

function decision(seq: number, ticketId: string, action: TransitionAction): TicketTransitionDTO {
  return {
    id: `00000000-0000-4000-8005-${String(seq).padStart(12, '0')}`, ticketId, action,
    fromStatus: 'in_review', toStatus: action === 'approve' ? 'approved' : 'rejected', reason: null,
    actor: { id: manager.id, name: manager.name, role: 'manager' }, createdAt: '2026-12-12T08:00:00.000Z',
  }
}

describe('統計儀表板（web-ui）', () => {
  it('管理員看到與彙總 API 一致的 KPI、七種狀態分佈、核准率、專案進度與待審核清單', async () => {
    const user = userEvent.setup()
    renderApp({ initialPath: '/dashboard', userEmail: admin.email })
    ticket(MOCK_IDS.ticketAssignedToMember).status = 'submitted'
    mockDb.transitions.push(
      decision(1, MOCK_IDS.ticketOwnMember, 'approve'), decision(2, MOCK_IDS.ticketOwnMember, 'approve'),
      decision(3, MOCK_IDS.ticketInProgressHigh, 'approve'), decision(4, MOCK_IDS.ticketOtherUnassigned, 'reject'),
    )
    mockDb.auditLogs.push({
      id: '00000000-0000-4000-8006-000000000001', actor: manager, occurredAt: '2026-12-12T08:00:00.000Z',
      action: 'ticket.transition', targetType: 'ticket', targetId: MOCK_IDS.ticketOwnMember, targetLabel: '更新備份排程',
      projectId: MOCK_IDS.opsProject, fromStatus: 'in_progress', toStatus: 'done', reason: null, details: {}, ip: null,
    })

    expect(await screen.findByRole('heading', { name: '統計儀表板' })).toBeInTheDocument()
    await waitFor(() => expect(kpi('kpi-total').getByText(String(mockDb.tickets.length))).toBeInTheDocument())
    expect(screen.getByTestId('dashboard-scope')).toHaveTextContent('統計範圍：全部工單')
    expect(kpi('kpi-pending').getByText('待我審核')).toBeInTheDocument()
    expect(kpi('kpi-pending').getByText('1')).toBeInTheDocument()
    expect(kpi('kpi-in-approval').getByText('1')).toBeInTheDocument()
    expect(kpi('kpi-approval-rate').getByText('75%')).toBeInTheDocument()
    expect(kpi('kpi-approval-rate').getByText('核准 3 次／駁回 1 次')).toBeInTheDocument()

    const bars = within(screen.getByRole('list', { name: '各審批狀態工單數' }))
    expect(bars.getAllByRole('listitem')).toHaveLength(TICKET_STATUSES.length)
    for (const status of TICKET_STATUSES) {
      const count = mockDb.tickets.filter((item) => item.status === status).length
      expect(bars.getByRole('listitem', { name: new RegExp(`^${TICKET_STATUS_LABELS[status]} ${count} 張`) })).toBeInTheDocument()
    }
    expect(bars.getByRole('listitem', { name: '草稿 1 張（25%）' })).toBeInTheDocument()
    expect(screen.getByRole('meter', { name: '核准率' })).toHaveAttribute('aria-valuenow', '75')

    const projects = within(screen.getByRole('list', { name: '各專案進度' }))
    expect(projects.getByRole('link', { name: /維運專案/ })).toHaveAttribute('href', `/projects/${MOCK_IDS.opsProject}`)
    expect(projects.getByText('已完成 1 / 3')).toBeInTheDocument()
    expect(projects.getByText('已完成 0 / 1')).toBeInTheDocument()

    expect(screen.getByText('來自稽核日誌的最新 10 筆操作')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: '近期活動' }))
      .getByRole('link', { name: '林美華（審批主管）｜工單狀態轉換「更新備份排程」' })).toBeInTheDocument()

    const pending = within(screen.getByRole('list', { name: '待審核項目' }))
    await user.click(pending.getByRole('link', { name: /VPN 連線異常/ }))
    await waitFor(() => expect(location()).toBe(`/tickets/${MOCK_IDS.ticketAssignedToMember}`))
  })

  it('主管看不到自己建立的送審工單（職責分離），待處理達 10 筆上限時顯示「10+」', async () => {
    renderApp({ initialPath: '/dashboard', userEmail: manager.email })
    ticket(MOCK_IDS.ticketOtherUnassigned).status = 'submitted'
    const base = ticket(MOCK_IDS.ticketAssignedToMember)
    for (let index = 0; index < 11; index += 1) {
      mockDb.tickets.push({
        ...base, id: `00000000-0000-4000-8003-${String(500 + index).padStart(12, '0')}`,
        title: `待審工單 ${index + 1}`, status: 'in_review', updatedAt: `2026-12-1${index % 10}T08:00:00.000Z`,
      })
    }

    const pending = within(await screen.findByRole('list', { name: '待審核項目' }))
    expect(pending.getAllByRole('listitem')).toHaveLength(10)
    expect(pending.queryByText('安排教育訓練')).not.toBeInTheDocument()
    expect(kpi('kpi-pending').getByText('10+')).toBeInTheDocument()
    expect(screen.getByText('最多顯示 10 筆，依更新時間排序。')).toBeInTheDocument()
  })

  it('成員只統計自己建立或負責的工單，待處理僅含相關項目，近期活動來自自己的通知', async () => {
    renderApp({ initialPath: '/dashboard', userEmail: member.email })
    ticket(MOCK_IDS.ticketAssignedToMember).status = 'approved'
    ticket(MOCK_IDS.ticketInProgressHigh).status = 'approved'

    expect(await screen.findByTestId('dashboard-scope')).toHaveTextContent('僅統計您建立或負責的工單')
    await waitFor(() => expect(kpi('kpi-total').getByText('2')).toBeInTheDocument())
    const total = Number(screen.getByTestId('kpi-total').querySelector('.stat-value')?.textContent)
    expect(total).toBeLessThan(mockDb.tickets.length)
    expect(kpi('kpi-pending').getByText('待我處理')).toBeInTheDocument()

    const pending = within(screen.getByRole('list', { name: '待我處理' }))
    expect(pending.getAllByRole('listitem')).toHaveLength(1)
    expect(pending.getByRole('link', { name: /VPN 連線異常/ })).toHaveAttribute('href', `/tickets/${MOCK_IDS.ticketAssignedToMember}`)
    expect(pending.queryByText('調整手機版選單')).not.toBeInTheDocument()

    expect(screen.getByText('來自您收到的最新 10 則通知')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: '近期活動' })).getByText('新增評論｜VPN 連線異常')).toBeInTheDocument()
    expect(screen.queryByText('人資行政')).not.toBeInTheDocument()
  })

  it('檢視者待處理清單為空並顯示說明，無審批結果時核准率顯示「—」', async () => {
    renderApp({ initialPath: '/dashboard', userEmail: viewer.email })

    expect(await screen.findByText('檢視者不需處理審批或工單，因此沒有待辦項目')).toBeInTheDocument()
    expect(kpi('kpi-pending').getByText('0')).toBeInTheDocument()
    expect(kpi('kpi-approval-rate').getByText('—')).toBeInTheDocument()
    expect(kpi('kpi-approval-rate').getByText('尚無核准或駁回紀錄')).toBeInTheDocument()
    expect(kpi('kpi-total').getByText(String(mockDb.tickets.length))).toBeInTheDocument()
    expect(screen.getByText('目前沒有近期活動')).toBeInTheDocument()
  })

  it('375px 行動版：KPI、區塊與專案進度改為單欄，長條不設固定寬度', async () => {
    renderApp({ initialPath: '/dashboard', userEmail: admin.email })
    const kpis = await screen.findByRole('region', { name: '關鍵指標' })
    expect(within(kpis).getAllByTestId(/^kpi-/)).toHaveLength(4)

    const css = readFileSync(resolve(import.meta.dirname, '../src/styles/global.css'), 'utf8')
    const mobile = [...css.matchAll(/@media \(max-width: 767px\) \{([\s\S]*?)\n\}/g)].map(([, body]) => body).join('\n')
    expect(mobile).toMatch(/\.stat-row,\s*\.dashboard-grid,\s*\.project-progress \{\s*grid-template-columns: minmax\(0, 1fr\);/)
    expect(css).toMatch(/\.status-bar-row \{[^}]*grid-template-columns: 64px minmax\(0, 1fr\) 36px;/)
    expect(css).toMatch(/\.dashboard-card \{\s*min-width: 0;/)
  })
})
