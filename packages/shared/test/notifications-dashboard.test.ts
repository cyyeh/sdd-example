import { describe, expect, it } from 'vitest'
import {
  NOTIFICATION_CHANNELS, NOTIFICATION_CHANNEL_LABELS, NOTIFICATION_DELIVERY_STATUSES,
  NOTIFICATION_DELIVERY_STATUS_LABELS, NOTIFICATION_EVENT_TYPES, NOTIFICATION_EVENT_LABELS,
  ROLES, TICKET_STATUSES, can, dashboardSummarySchema, notificationDeliveryQuerySchema, notificationQuerySchema,
} from '@sdd/shared'

it('通知列舉均有繁中標籤', () => {
  const labels = [
    ...NOTIFICATION_EVENT_TYPES.map((key) => NOTIFICATION_EVENT_LABELS[key]),
    ...NOTIFICATION_CHANNELS.map((key) => NOTIFICATION_CHANNEL_LABELS[key]),
    ...NOTIFICATION_DELIVERY_STATUSES.map((key) => NOTIFICATION_DELIVERY_STATUS_LABELS[key]),
  ]
  for (const label of labels) expect(label).toMatch(/\p{Script=Han}/u)
})

it.each(ROLES)('%s 只能讀取與標記自己的通知', (role) => {
  const user = { id: '本人', role }
  for (const action of ['notification:read', 'notification:mark_read'] as const) {
    expect(can(user, action, { recipient: user })).toBe(true)
    expect(can(user, action, { recipient: { id: '他人' } })).toBe(false)
    expect(can(user, action)).toBe(false)
  }
})

describe('通知查詢與儀表板契約', () => {
  it('解析未讀篩選與分頁，不將字串 false 當成 true', () => {
    expect(notificationQuerySchema.parse({})).toEqual({ unreadOnly: false, page: 1, pageSize: 20 })
    expect(notificationQuerySchema.parse({ unreadOnly: 'true', page: '2', pageSize: '100' }))
      .toEqual({ unreadOnly: true, page: 2, pageSize: 100 })
    expect(notificationQuerySchema.parse({ unreadOnly: 'false' }).unreadOnly).toBe(false)
  })

  it.each([{ unreadOnly: 'yes' }, { page: '0' }, { pageSize: '101' }])('拒絕通知查詢 %j', (query) => {
    expect(notificationQuerySchema.safeParse(query).success).toBe(false)
  })

  it.each([
    { notificationId: '1' }, { channel: 'push' }, { status: 'sent' }, { from: '2026-12-01T00:00:00' },
    { from: '2026-12-02T00:00:00+08:00', to: '2026-12-01T02:00:00Z' }, { pageSize: '101' },
  ])('拒絕投遞查詢 %j', (query) => {
    expect(notificationDeliveryQuerySchema.safeParse(query).success).toBe(false)
  })

  it('要求彙總完整欄位並接受空結果', () => {
    const summary = {
      generatedAt: '2026-12-21T08:00:00Z', ticketTotal: 0,
      statusDistribution: TICKET_STATUSES.map((status) => ({ status, count: 0 })),
      projectProgress: [], pendingItems: [], approvalRatio: { approved: 0, rejected: 0, approvalRate: null },
      recentActivity: [],
    }
    expect(dashboardSummarySchema.parse(summary)).toEqual(summary)
    for (const statusDistribution of [[], Array(7).fill(summary.statusDistribution[0])]) {
      expect(dashboardSummarySchema.safeParse({ ...summary, statusDistribution }).success).toBe(false)
    }
    for (const key of Object.keys(summary)) {
      expect(dashboardSummarySchema.safeParse({ ...summary, [key]: undefined }).success).toBe(false)
    }
  })
})
