import { PGlite } from '@electric-sql/pglite'
import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/pglite'
import { expect, it } from 'vitest'
import { migratePglite } from '../../src/db/migrate.js'
import { notificationDeliveries, notifications, users } from '../../src/db/schema.js'

it('空庫可套用 0002，並維持通知與模擬投遞關聯及遷移冪等', async () => {
  const client = new PGlite()
  const db = drizzle(client)
  try {
    await migratePglite(db)
    const [recipient] = await db.insert(users).values({
      email: 'migration@example.com', name: '遷移測試', role: 'viewer', passwordHash: 'fixture',
    }).returning({ id: users.id })
    const [notification] = await db.insert(notifications).values({
      recipientId: recipient.id, eventType: 'ticket.commented', title: '新增評論', body: '遷移測試',
    }).returning()
    const delivery = {
      notificationId: notification.id, channel: 'in_app', status: 'simulated_sent',
      provider: 'local-simulator', recipientAddress: `in_app:${recipient.id}`,
    } as const
    await db.insert(notificationDeliveries).values(delivery)

    await expect(db.execute(sql`update notifications set event_type = 'invalid'`)).rejects.toMatchObject({
      cause: { constraint: 'notifications_event_type_check' },
    })
    await expect(db.execute(sql`update notification_deliveries set channel = 'invalid'`)).rejects.toMatchObject({
      cause: { constraint: 'notification_deliveries_channel_check' },
    })
    await expect(db.execute(sql`update notification_deliveries set status = 'sent'`)).rejects.toMatchObject({
      cause: { constraint: 'notification_deliveries_status_check' },
    })
    await migratePglite(db)
    expect(await db.$count(sql`drizzle.__drizzle_migrations`)).toBe(3)
    expect(await db.$count(notifications)).toBe(1)
    expect(await db.$count(notificationDeliveries)).toBe(1)

    await db.delete(users).where(eq(users.id, recipient.id))
    expect(await db.$count(notifications)).toBe(0)
    expect(await db.$count(notificationDeliveries)).toBe(0)
  } finally {
    await client.close()
  }
})
