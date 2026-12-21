import { expect, it } from 'vitest'
import type { NotificationEventType } from '@sdd/shared'
import { resolveRecipients } from '../../src/services/notifications.js'

const ticket = { reporterId: '建立者', assigneeId: '負責人' }

const recipientsByEvent: [NotificationEventType, string[]][] = [
  ['ticket.submitted', ['主管甲', '主管乙']],
  ['ticket.review_started', ['建立者']],
  ['ticket.approved', ['建立者', '負責人']],
  ['ticket.rejected', ['建立者']],
  ['ticket.returned', ['建立者']],
  ['ticket.work_started', ['建立者']],
  ['ticket.completed', ['建立者']],
  ['ticket.assigned', ['負責人']],
  ['ticket.commented', ['建立者', '負責人']],
]

it.each(recipientsByEvent)('%s 選出正確收件人', (event, expected) => {
  const reviewers = ['主管甲', ticket.reporterId, '操作者', '主管乙', '主管甲']
  expect(resolveRecipients(event, '操作者', ticket, reviewers)).toEqual(new Set(expected))
})

it('排除本人與空值，建立者與負責人為同一人時只通知一次', () => {
  const owned = { ...ticket, assigneeId: ticket.reporterId }
  expect(resolveRecipients('ticket.commented', '其他人', owned)).toEqual(new Set([ticket.reporterId]))
  expect(resolveRecipients('ticket.commented', ticket.reporterId, owned).size).toBe(0)
  expect(resolveRecipients('ticket.approved', '其他人', { ...ticket, assigneeId: null })).toEqual(new Set([ticket.reporterId]))
  expect(resolveRecipients('ticket.assigned', '其他人', { ...ticket, assigneeId: null }).size).toBe(0)
})
