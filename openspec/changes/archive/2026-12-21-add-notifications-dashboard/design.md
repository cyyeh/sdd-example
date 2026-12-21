# Design

## Context

- 動機見 proposal.md「Why」；行為契約見本變更 `specs/` 下 5 個 capability。新增 `notifications`、`dashboard`；修改 `access-control`、`platform-bootstrap`、`web-ui`。
- 基線為 Change 2 歸檔設計 `openspec/changes/archive/2026-12-21-add-approval-workflow-audit-log/design.md`（下稱 C2-Dn）與主規格 9 份。沿用：monorepo／Fastify 5＋Zod／Drizzle／JWT Cookie／授權順序／冪等種子／狀態機 `packages/shared/src/workflow.ts`。
- Change 2 預留的事件點（C2-D11）為本輪唯一通知掛載處：`transitionTicket`（`recordAudit` 之後）、`updateTicket`（`assigneeId` 變更）、`createComment`。本輪不引入事件匯流排。
- 下一個 migration 編號為 `0002`；不可改 `0000`／`0001`。種子已用表號 1–6；通知用 `seedId(7, n)`、投遞用 `seedId(8, n)`。
- 環境：`NODE_ENV=production` 時安裝須 `--include=dev`。

## Goals / Non-Goals

**Goals:**
- 通知與模擬投遞與業務寫入同交易，成功或回滾一致。
- 明確本機模擬：channel 可含 `email`／`sms`，但 `provider=local-simulator`，零外網。
- 儀表板單一彙總端點，統計範圍依角色，前端只負責呈現。
- 權限動作進入共用矩陣，前後端同一來源。

**Non-Goals:**
- 不做 WebSocket／SSE、真實 SMTP／SMS、使用者通知偏好。
- 不做儀表板自訂小工具、CSV 匯出、審批 SLA 告警。
- 不改審批狀態機轉換表本身。

## Decisions

### D1. 資料模型與 migration `0002_notifications_dashboard.sql`

| 資料表 | 欄位 | 約束／索引 |
|---|---|---|
| `notifications` | `id uuid`、`recipient_id uuid`、`event_type varchar(64)`、`title varchar(200)`、`body text`、`ticket_id uuid NULL`、`project_id uuid NULL`、`actor_id uuid NULL`、`read_at timestamptz NULL`、`created_at timestamptz DEFAULT clock_timestamp()` | `recipient_id → users ON DELETE CASCADE`；`ticket_id`／`project_id`／`actor_id` **不設外鍵**（對象刪除後通知仍可讀）；CHECK `notifications_event_type_check`；索引 `(recipient_id, created_at DESC, id DESC)`、`(recipient_id, read_at)` WHERE `read_at IS NULL`（或部分索引等價） |
| `notification_deliveries` | `id uuid`、`notification_id uuid`、`channel varchar(16)`、`status varchar(32)`、`provider varchar(64)`、`recipient_address varchar(254)`、`error text NULL`、`created_at timestamptz DEFAULT clock_timestamp()` | `notification_id → notifications ON DELETE CASCADE`；CHECK channel ∈ `in_app,email,sms`、status ∈ `simulated_sent`（本輪僅此值）；索引 `(created_at DESC, id DESC)`、`(notification_id)`、`(channel)` |

```mermaid
erDiagram
  users ||--o{ notifications : receives
  notifications ||--o{ notification_deliveries : "has (cascade)"
```

- 產生方式：更新 `schema.ts` → `drizzle-kit generate --name notifications_dashboard` → 人工確認 SQL 僅新增兩表與索引，不碰既有表。
- `event_type` 列舉（shared）：`ticket.submitted`、`ticket.review_started`、`ticket.approved`、`ticket.rejected`、`ticket.returned`、`ticket.work_started`、`ticket.completed`、`ticket.assigned`、`ticket.commented`。

### D2. 通知服務單一入口 `services/notifications.ts`

```ts
notifyEvent(tx, {
  eventType, actor, ticket, reason?: string | null,
  extraRecipients?: string[], // 覆寫／追加前先走規則函式
}): Promise<void>
```

- `resolveRecipients(eventType, actor, ticket): Set<userId>` 實作 specs「通知觸發事件與收件人」；查詢 admin／manager 用一次 `SELECT id FROM users WHERE role IN ('admin','manager')`。
- 對每位收件人 `INSERT notifications`，再 `INSERT` 三筆投遞（`in_app`、`email`、`sms`），`recipient_address` 分別為 `in_app:<userId>`、使用者 email、`sms:demo:<userId>`（占位，非真實門號）。
- `title`／`body`：以事件與工單標題組繁中字串，`body` 含原因時截斷 200 字。
- 掛載點（皆在既有 `tx`、且在 `recordAudit` 成功之後）：

| 位置 | 呼叫 |
|---|---|
| `workflow.transitionTicket` | 依 `action` 對應 `eventType` |
| `tickets.updateTicket` | 當 `changes.assigneeId` 存在且 `to` 非 null → `ticket.assigned` |
| `comments.createComment` | `ticket.commented` |

- *替代方案*：DB trigger／outbox 非同步 → 增加複雜度且與 C2 同交易原則不一致，不採用。

### D3. 通知與投遞 API

| 方法 | 路徑 | 權限 | 備註 |
|---|---|---|---|
| GET | `/api/notifications` | `notification:read` | query：`unreadOnly`、`page`、`pageSize`；強制 `recipient_id = me` |
| GET | `/api/notifications/unread-count` | `notification:read` | `{ count }` |
| PATCH | `/api/notifications/:id/read` | `notification:mark_read` | 僅本人；非本人或不存在 → 404 |
| POST | `/api/notifications/read-all` | `notification:mark_read` | `{ updated }` |
| GET | `/api/notification-deliveries` | `notification:delivery_read` | 篩選 `notificationId`、`channel`、`status`、`from`、`to` |

- 路由註冊順序：`unread-count`、`read-all` 靜態路徑須在 `/:id/read` 之前。
- DTO：`NotificationDTO`、`NotificationDeliveryDTO` 放 shared schemas。

### D4. 儀表板彙總 `services/dashboard.ts` + `GET /api/dashboard/summary`

- 權限：`dashboard:read`（四角色皆 `all`）。
- 工單範圍 CTE／WHERE：
  - admin／manager／viewer：無額外過濾
  - member：`reporter_id = me OR assignee_id = me`
- 查詢在 `repeatable read` + `read only` 交易（同 listTickets）。
- `pendingItems`：套用 specs 規則，並對 admin／manager 以 `can(user,'ticket:review',ticket)` 過濾（職責分離）。
- `approvalRatio`：對範圍內工單 `ticket_transitions` 計 `action IN ('approve','reject')`。
- `recentActivity`：admin／manager 從 `audit_logs` 取最新 10；member／viewer 從自己的 `notifications` 組摘要。
- *替代方案*：多個微端點 → 前端瀑布請求，改為單一 summary。

### D5. 權限矩陣擴充（16 → 20）

`ACTIONS` 新增四項；既有 16 項值不變。`notification:read`／`mark_read` 的 `'own'` 在 `can()` 以 `resource.recipient?.id === user.id` 判定（列表 API 不走 resource，直接 WHERE；單筆 mark 載入後 `assertPermission`）。

| 動作 | admin | manager | member | viewer |
|---|---|---|---|---|
| `notification:read` | own | own | own | own |
| `notification:mark_read` | own | own | own | own |
| `notification:delivery_read` | all | all | ✗ | ✗ |
| `dashboard:read` | all | all | all | all |

### D6. 共用層

- `enums.ts`：事件、通道、投遞狀態＋繁中標籤。
- `schemas/notifications.ts`、`schemas/dashboard.ts`。
- `permissions.ts`：如上。
- 前端 `format.ts` 重用標籤表。

### D7. 前端

- `AppShell`：通知鈴＋未讀徽章（登入後與路由變更時拉 unread-count；間隔可選 60s polling）。
- 路由：`/dashboard`（建議登入後預設落地或導覽首項）、`/notifications`、`/notification-deliveries`（僅 delivery_read）。
- 頁面：`DashboardPage`（KPI、分佈條、專案表、待辦、活動）、`NotificationsPage`、`NotificationDeliveriesPage`。
- 點擊通知：先 `PATCH .../read` 再 `navigate(/tickets/:id)`。
- 響應式：沿用 C1 的 card／table 斷點與 `global.css` token。

### D8. 種子資料

- 依既有 demo 工單／轉換／評論，為各收件人寫入對應通知與三通道投遞，固定 ID `seedId(7,*)`、`seedId(8,*)`，`onConflictDoNothing`。
- 確保五個帳號皆 ≥1 通知；事件類型至少含 submitted／approved／returned／commented。
- 寫入順序追加：… → audit_logs → **notifications → notification_deliveries**。
- `read_at`：部分設為已讀、部分 null，方便驗收徽章。

### D9. 測試策略

| 層級 | 內容 |
|---|---|
| 單元 | `resolveRecipients` 各事件；權限 20×4；dashboard 範圍純函式（若抽出）；schema 驗證 |
| 整合 | `notifications.test.ts`：觸發、同交易回滾、已讀冪等、RBAC；`dashboard.test.ts`：四角色範圍、pending、ratio；更新 `rbac-matrix`、`bootstrap`；`migration-0002.test.ts` 可選（空庫套用 0000→0002） |
| 前端 | `notifications.test.tsx`、`dashboard.test.tsx`：徽章、跳轉、全部已讀、無權投遞頁、375px 儀表板 |
| 回歸 | 既有 448 測試全過 |

## Risks / Trade-offs

- [通知與業務同交易，通知失敗會讓審批失敗] → 與 C2 稽核一致；以整合測試驗證回滾；INSERT 簡單失敗率低。
- [模擬 email／sms 可能被誤認為真送達] → UI 與 API 標示「模擬」；README 註明零外送。
- [member 儀表板範圍較窄，數字與 admin 不同] → specs 明示；UI 可加「僅顯示與我相關」說明。
- [輪詢未讀而非即時] → 範圍內可接受；避免 SSE 複雜度。
- [ticket／project 刪除後通知仍在但詳情 404] → 前端跳轉時顯示工單不存在；不級聯刪通知以保留歷史。

## Migration Plan

- 全新：`0000`→`0001`→`0002` 自動套用後 seed。
- 既有 C2 卷：`up --build` 套用 `0002`，seed 只補通知／投遞。
- 回滾：`docker compose down -v` 後切回 C2 映像重建；不提供 down migration。
