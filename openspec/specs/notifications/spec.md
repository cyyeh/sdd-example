# notifications Specification

## Purpose

定義站內模擬通知與模擬投遞紀錄：在關鍵工單事件發生時產生對應收件人的通知、提供列表／未讀／已讀 API，並以本機模擬通道記錄投遞結果，絕不呼叫真實第三方 Email 或簡訊服務。

## Requirements

### Requirement: 通知觸發事件與收件人
系統 SHALL 在下列業務操作成功寫入時，於同一交易內為每位收件人各建立一筆站內通知；操作者本人 MUST NOT 收到自己觸發的通知；收件人集合去重後若為空則不建立通知。觸發與收件人規則如下：
- `submit`：所有 `admin` 與 `manager`，排除操作者與 reporter
- `start_review`、`start_work`、`complete`、`reject`、`return`：reporter（排除操作者）
- `approve`：reporter 與 assignee（排除操作者與空值）
- 指派變更（`assigneeId` 實際改變且新值非 null）：新 assignee（排除操作者）
- `comment.create`：reporter 與 assignee（排除作者與空值）

#### Scenario: 送審通知審批者
- **WHEN** `member` 對自己的 `draft` 工單執行 `submit`
- **THEN** `admin` 與 `manager` 各新增一筆未讀通知（`eventType` 為 `ticket.submitted`），`member` 本人不新增

#### Scenario: 核准通知建立者與負責人
- **WHEN** `manager` 核准一張已指派負責人的 `in_review` 工單
- **THEN** reporter 與 assignee 各新增一筆未讀通知（`eventType` 為 `ticket.approved`），`manager` 本人不新增

#### Scenario: 退回通知建立者
- **WHEN** `manager` 以原因退回一張 `in_review` 工單
- **THEN** reporter 新增一筆未讀通知（`eventType` 為 `ticket.returned`），內文可讀取退回原因摘要

#### Scenario: 新評論通知相關人員
- **WHEN** `member2` 在一張 reporter 為 `member`、assignee 為 `admin` 的工單新增評論
- **THEN** `member` 與 `admin` 各新增一筆未讀通知（`eventType` 為 `ticket.commented`），`member2` 不新增

#### Scenario: 操作者不通知自己
- **WHEN** `member` 對指派給自己的工單新增評論，且自己同時為 reporter
- **THEN** 不為 `member` 建立任何通知

### Requirement: 通知與資料變更同交易
通知與對應模擬投遞紀錄 SHALL 與其觸發的業務寫入在同一個資料庫交易中完成；任一步失敗時，業務變更、通知與投遞紀錄 MUST 一併回滾。

#### Scenario: 通知寫入失敗時回滾
- **WHEN** 在測試中讓通知資料表拒絕新增後，`member` 執行 `submit`
- **THEN** 回應 500，工單狀態仍為 `draft`，通知與投遞紀錄筆數不變

### Requirement: 通知資料欄位
每筆通知 SHALL 包含：`id`、`recipientId`、`eventType`、`title`、`body`、`ticketId`（可為 null）、`projectId`（可為 null）、`actorId`（可為 null）、`readAt`（未讀為 null）、`createdAt`。`title` 與 `body` MUST 為繁體中文可讀摘要；MUST NOT 包含密碼或權杖。

#### Scenario: 通知可指向工單
- **WHEN** 使用者查詢因審批事件產生的通知
- **THEN** 該筆 `ticketId` 為觸發事件的工單 ID，`title` 含工單標題摘要

### Requirement: 模擬投遞紀錄
每筆站內通知成功建立時，系統 SHALL 同步寫入至少一筆模擬投遞紀錄：`channel` 為 `in_app`，`status` 為 `simulated_sent`，`provider` 為 `local-simulator`，`error` 為 null。系統 MAY 另為同一通知寫入 `email` 與 `sms` 模擬紀錄（同樣為 `simulated_sent`），但 MUST NOT 對外部網路發起任何 Email／簡訊請求。投遞紀錄 MUST 含 `id`、`notificationId`、`channel`、`status`、`provider`、`recipientAddress`（模擬位址或使用者 Email／電話占位）、`createdAt`。

#### Scenario: 站內通知伴隨模擬投遞
- **WHEN** 產生一筆站內通知
- **THEN** 至少新增一筆 `channel=in_app`、`status=simulated_sent` 的投遞紀錄，且過程中無對外 HTTP／SMTP 呼叫

#### Scenario: 模擬 Email 不外送
- **WHEN** 系統為同一通知建立 `channel=email` 的模擬投遞
- **THEN** 紀錄狀態為 `simulated_sent`，且不連線任何外部郵件主機

### Requirement: 通知列表與未讀計數
系統 SHALL 提供：
- `GET /api/notifications`：回傳目前使用者的通知 `{ items, total, page, pageSize }`，預設依 `createdAt` 由新到舊；支援 `unreadOnly=true` 與分頁（規則同工單列表）。
- `GET /api/notifications/unread-count`：回傳 `{ count }` 為目前使用者 `readAt` 為 null 的筆數。

未登入 MUST 回應 401。使用者 MUST NOT 看到他人的通知。

#### Scenario: 使用者只看到自己的通知
- **WHEN** `member` 呼叫 `GET /api/notifications`
- **THEN** 每筆 `recipientId` 皆為該成員，且不含其他使用者的通知

#### Scenario: 未讀計數
- **WHEN** `manager` 有 3 筆未讀與 2 筆已讀通知
- **THEN** `GET /api/notifications/unread-count` 回應 `{ count: 3 }`

#### Scenario: 未登入查詢通知被拒
- **WHEN** 未帶權杖呼叫 `GET /api/notifications` 或 `GET /api/notifications/unread-count`
- **THEN** 回應 401，`error.code` 為 `UNAUTHENTICATED`

### Requirement: 標記通知已讀
系統 SHALL 提供：
- `PATCH /api/notifications/:id/read`：將自己的未讀通知標記已讀，回傳更新後的通知；已讀再呼叫仍回 200 且 `readAt` 不變（冪等）。
- `POST /api/notifications/read-all`：將目前使用者全部未讀標記已讀，回傳 `{ updated: <筆數> }`。

標記他人通知或不存在且無權的 ID 時：角色具讀取權但非本人 MUST 回應 404（避免探測）；未登入 401。

#### Scenario: 單筆標記已讀
- **WHEN** `member` 對自己的未讀通知呼叫 `PATCH /api/notifications/:id/read`
- **THEN** 回應 200，`readAt` 不為 null，未讀計數減 1

#### Scenario: 全部標記已讀
- **WHEN** `manager` 呼叫 `POST /api/notifications/read-all` 且當時有 4 筆未讀
- **THEN** 回應 `{ updated: 4 }`，之後未讀計數為 0

#### Scenario: 標記他人通知被拒
- **WHEN** `member` 對屬於 `manager` 的通知 ID 呼叫 `PATCH /api/notifications/:id/read`
- **THEN** 回應 404，該通知 `readAt` 仍為 null

### Requirement: 模擬投遞紀錄查詢
系統 SHALL 提供 `GET /api/notification-deliveries`，回應 `{ items, total, page, pageSize }`，可依 `notificationId`、`channel`、`status`、`from`、`to` 篩選，依 `createdAt` 由新到舊。僅 `admin` 與 `manager` 可查；`member`／`viewer` 回應 403；未登入 401。

#### Scenario: 主管查詢模擬投遞
- **WHEN** `manager` 呼叫 `GET /api/notification-deliveries?channel=in_app`
- **THEN** 回應 200，每筆 `channel` 皆為 `in_app`

#### Scenario: 成員查詢投遞被拒
- **WHEN** `member` 呼叫 `GET /api/notification-deliveries`
- **THEN** 回應 403，`error.code` 為 `FORBIDDEN`

#### Scenario: 未登入查詢投遞被拒
- **WHEN** 未帶權杖呼叫 `GET /api/notification-deliveries`
- **THEN** 回應 401，`error.code` 為 `UNAUTHENTICATED`
