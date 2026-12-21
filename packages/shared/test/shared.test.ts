import { describe, expect, it } from 'vitest'
import {
  ACTIONS, PERMISSION_MATRIX, ROLES, ROLE_LABELS, TICKET_PRIORITIES, TICKET_PRIORITY_LABELS,
  TICKET_STATUSES, TICKET_STATUS_LABELS, TICKET_TYPES, TICKET_TYPE_LABELS,
  can, createProjectSchema, createTicketSchema, hasRolePermission, ticketQuerySchema,
} from '@sdd/shared'

const expected = {
  admin:   ['all', 'all', 'all', 'all', 'all', 'all', 'all', 'all', 'all', 'all', 'all', 'all', 'all', 'all', 'all', 'all', 'own', 'own', 'all', 'all'],
  manager: ['all', 'all', 'all', 'all', false, 'all', 'all', 'all', 'all', 'own', 'all', 'all', 'all', 'all', 'all', 'own', 'own', 'own', 'all', 'all'],
  member:  ['all', 'all', false, false, false, 'all', 'all', 'own', 'own', 'own', false, 'own', false, 'all', 'all', 'own', 'own', 'own', false, 'all'],
  viewer:  ['all', 'all', false, false, false, 'all', false, false, false, false, false, false, false, 'all', false, false, 'own', 'own', false, 'all'],
} as const

describe('共用列舉與權限', () => {
  it('所有列舉值皆有中文標籤', () => {
    expect(ROLES.map((value) => ROLE_LABELS[value])).toEqual(['系統管理員', '審批主管', '一般成員', '檢視者'])
    expect(TICKET_STATUSES.map((value) => TICKET_STATUS_LABELS[value])).toEqual(['草稿', '已送審', '審核中', '已核准', '已駁回', '處理中', '已完成'])
    expect(TICKET_PRIORITIES.map((value) => TICKET_PRIORITY_LABELS[value])).toEqual(['低', '中', '高', '緊急'])
    expect(TICKET_TYPES.map((value) => TICKET_TYPE_LABELS[value])).toEqual(['工單', '申請單'])
  })
  it.each(ROLES.flatMap((role) => ACTIONS.map((action, i) => ({ role, action, result: expected[role][i] }))))(
    '$role $action → $result',
    ({ role, action, result }) => {
      expect(PERMISSION_MATRIX[role][action]).toBe(result)
      expect(hasRolePermission(role, action)).toBe(result !== false)
    },
  )
  it('檢查工單建立者、負責人與評論作者', () => {
    const member = { role: 'member', id: 'alice' } as const
    const bob = { id: 'bob' }
    expect(can(member, 'ticket:update', { reporter: member })).toBe(true)
    expect(can(member, 'ticket:update', { reporter: bob, assignee: member })).toBe(true)
    expect(can(member, 'ticket:update', { reporter: bob, assignee: null })).toBe(false)
    expect(can(member, 'ticket:delete', { reporter: member })).toBe(true)
    expect(can(member, 'ticket:delete', { reporter: bob, assignee: member })).toBe(false)
    expect(can(member, 'comment:delete', { author: member })).toBe(true)
    expect(can(member, 'comment:delete', { author: bob })).toBe(false)
    expect(can(member, 'comment:delete')).toBe(false)
  })
})

describe('共用驗證 schema', () => {
  const projectId = '00000000-0000-4000-8000-000000000001'
  it('正規化專案代碼並拒絕錯誤格式', () => {
    expect(createProjectSchema.parse({ key: ' ops ', name: ' 維運 ' })).toEqual({
      key: 'OPS', name: '維運', description: '',
    })
    expect(createProjectSchema.safeParse({ key: '1AB', name: '維運' }).success).toBe(false)
  })
  it('修剪標題、提示空白並拒絕未知欄位', () => {
    expect(createTicketSchema.parse({ projectId, title: '  工單  ' }).title).toBe('工單')
    expect(createTicketSchema.safeParse({ projectId, title: '  ' }).error?.issues[0].message).toBe('請輸入標題')
    expect(createTicketSchema.safeParse({ projectId, title: '工單', status: 'done' }).success).toBe(false)
  })
  it('解析多值及未指派篩選並套用分頁預設', () => {
    expect(ticketQuerySchema.parse({ status: 'draft, in_progress', priority: 'high,urgent', type: 'task,request', assigneeId: 'none', q: '   ' }))
      .toMatchObject({
        status: ['draft', 'in_progress'], priority: ['high', 'urgent'], type: ['task', 'request'],
        assigneeId: 'none', page: 1, pageSize: 20, sort: '-updatedAt', q: undefined,
      })
  })
  it.each([{ pageSize: '0' }, { pageSize: '101' }, { page: '1.5' }, { q: '字'.repeat(101) }, { status: 'open,unknown' }])(
    '拒絕無效查詢值 %j', (query) => {
      expect(ticketQuerySchema.safeParse(query).success).toBe(false)
    },
  )
})
