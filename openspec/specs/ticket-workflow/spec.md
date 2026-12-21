# ticket-workflow Specification

## Purpose

定義工單的多階段審批狀態機：七種狀態與嚴格的轉換矩陣、各轉換動作的端點與原因規則、退回補件後重新送審、駁回終止、開始處理的前置條件、依狀態鎖定可修改欄位、並行一致性與審批歷程查詢，作為站內通知與統計儀表板的事件來源。

## Requirements

### Requirement: 審批狀態集合
工單 `status` SHALL 為以下七值之一：`draft`（草稿）、`submitted`（已送審）、`in_review`（審核中）、`approved`（已核准）、`rejected`（已駁回）、`in_progress`（處理中）、`done`（已完成）。新建立的工單 MUST 為 `draft`；`rejected` 與 `done` 為終止狀態，MUST NOT 再轉換至任何狀態。資料庫 MUST 拒絕其他狀態值。

#### Scenario: 新工單為草稿
- **WHEN** `member` 建立工單
- **THEN** 回應 201，`ticket.status` 為 `draft`

#### Scenario: 資料庫拒絕未知狀態
- **WHEN** 直接寫入 `status` 為 `open` 的工單
- **THEN** 寫入失敗，資料表不新增該筆工單

### Requirement: 狀態轉換矩陣
狀態 SHALL 只能依下表轉換，每個轉換對應一個動作；不在表中的「動作 × 目前狀態」組合 MUST 回應 409 `INVALID_TRANSITION`，`error.details` 含 `path: "status"`，且工單與歷程皆不變。

| 動作 | 允許的目前狀態 | 轉換後狀態 |
|---|---|---|
| `submit` | `draft` | `submitted` |
| `start_review` | `submitted` | `in_review` |
| `approve` | `in_review` | `approved` |
| `reject` | `in_review` | `rejected` |
| `return` | `submitted`、`in_review` | `draft` |
| `start_work` | `approved` | `in_progress` |
| `complete` | `in_progress` | `done` |

#### Scenario: 依序走完核准流程
- **WHEN** 建立者對 `draft` 工單 `submit`，審批者接著依序執行 `start_review`、`approve`，負責人再執行 `start_work`、`complete`
- **THEN** 每次回應 200，`ticket.status` 依序為 `submitted`、`in_review`、`approved`、`in_progress`、`done`

#### Scenario: 跳過審核直接核准
- **WHEN** `manager` 對 `submitted` 工單執行 `approve`
- **THEN** 回應 409，`error.code` 為 `INVALID_TRANSITION`，`ticket.status` 仍為 `submitted`

#### Scenario: 草稿不可直接開始處理
- **WHEN** `admin` 對 `draft` 工單執行 `start_work`
- **THEN** 回應 409，`error.code` 為 `INVALID_TRANSITION`

#### Scenario: 終止狀態不可再轉換
- **WHEN** 對 `rejected` 或 `done` 工單執行任一轉換動作
- **THEN** 回應 409，`error.code` 為 `INVALID_TRANSITION`

#### Scenario: 重複核准
- **WHEN** 同一張工單已被核准後，再次對它執行 `approve`
- **THEN** 回應 409，歷程筆數不增加

### Requirement: 轉換端點
系統 SHALL 為每個轉換動作提供 `POST /api/tickets/:id/transitions/:action`，`:action` 為上表動作代碼。請求 body 為選填的 JSON 物件 `{ reason?: string }`：`reason` 去除前後空白後最長 1000 字，空字串視為未提供；`reject` 與 `return` 的 `reason` 為必填，其餘動作為選填備註；body 含其他欄位時 MUST 回應 400。成功時回應 200 `{ ticket, transition }`，`ticket` 為更新後的完整工單，`transition` 為本次寫入的歷程紀錄，並更新 `ticket.updatedAt`。未定義的 `:action` MUST 回應 404。

#### Scenario: 送出審批
- **WHEN** 建立者以空 body 呼叫 `POST /api/tickets/:id/transitions/submit`
- **THEN** 回應 200，`ticket.status` 為 `submitted`，`transition.action` 為 `submit`、`transition.fromStatus` 為 `draft`、`transition.toStatus` 為 `submitted`

#### Scenario: 未知動作
- **WHEN** 呼叫 `POST /api/tickets/:id/transitions/archive`
- **THEN** 回應 404，`error.code` 為 `NOT_FOUND`

#### Scenario: body 含未知欄位
- **WHEN** 以 `{ reason: "ok", status: "done" }` 呼叫 `submit`
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`，工單狀態不變

#### Scenario: 未登入呼叫轉換
- **WHEN** 未帶權杖呼叫任一轉換端點
- **THEN** 回應 401，`error.code` 為 `UNAUTHENTICATED`

### Requirement: 退回補件與重新送審
`return` SHALL 將 `submitted` 或 `in_review` 的工單退回 `draft`，`reason` 為必填（1–1000 字）。退回後工單 MUST 恢復草稿的可編輯規則，原建立者修改後 MUST 可再次 `submit`。每次退回與重送 MUST 各自保留在歷程中，不覆寫先前紀錄。

#### Scenario: 退回時未填原因
- **WHEN** `manager` 以空 body 或 `{ reason: "   " }` 對 `in_review` 工單執行 `return`
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`，`error.details` 指出 `reason`，狀態仍為 `in_review`

#### Scenario: 退回後修改並重送
- **WHEN** `manager` 以 `{ reason: "請補上預算金額" }` 退回工單，建立者接著修改 `description` 後再次 `submit`
- **THEN** 退回回應中 `ticket.status` 為 `draft`，修改回應 200，重送後 `ticket.status` 為 `submitted`
- **AND** 歷程依序含 `submit`、`return`（`reason` 為「請補上預算金額」）、`submit` 三筆

### Requirement: 駁回
`reject` SHALL 將 `in_review` 工單轉為 `rejected`，`reason` 為必填（1–1000 字）。駁回後工單 MUST NOT 再修改欄位或轉換狀態，但仍可讀取與評論。

#### Scenario: 駁回需填寫原因
- **WHEN** `manager` 以 `{ reason: "預算不足，本季不予採購" }` 駁回 `in_review` 工單
- **THEN** 回應 200，`ticket.status` 為 `rejected`，`transition.reason` 為送出的原因

#### Scenario: 駁回未填原因
- **WHEN** `manager` 以空 body 對 `in_review` 工單執行 `reject`
- **THEN** 回應 400，`error.details` 指出 `reason`

#### Scenario: 駁回後仍可評論
- **WHEN** `member` 對 `rejected` 工單新增評論
- **THEN** 回應 201

### Requirement: 開始處理需已指派負責人
`start_work` SHALL 僅在工單已指派負責人時成功；`assignee` 為 null 時 MUST 回應 409 `INVALID_TRANSITION`，`error.details` 含 `path: "assigneeId"`。

#### Scenario: 未指派負責人時開始處理
- **WHEN** `manager` 對 `assignee` 為 null 的 `approved` 工單執行 `start_work`
- **THEN** 回應 409，`error.code` 為 `INVALID_TRANSITION`，`error.details[0].path` 為 `assigneeId`

#### Scenario: 指派後開始處理
- **WHEN** `manager` 先以 `PATCH` 將 `approved` 工單指派給 `member`，再執行 `start_work`
- **THEN** 回應 200，`ticket.status` 為 `in_progress`

### Requirement: 依狀態鎖定欄位
`PATCH /api/tickets/:id` 可修改的欄位 SHALL 依工單目前狀態限制如下；請求含不允許的欄位時 MUST 回應 409 `TICKET_LOCKED`，`error.details` 逐一列出被鎖定的欄位路徑，且工單不變。

| 目前狀態 | 可修改欄位 |
|---|---|
| `draft` | `title`、`description`、`type`、`priority`、`assigneeId`、`dueDate` |
| `approved`、`in_progress` | `assigneeId`、`priority`、`dueDate` |
| `submitted`、`in_review`、`rejected`、`done` | （無） |

#### Scenario: 送審中的工單不可修改
- **WHEN** 建立者對 `submitted` 工單以 `{ title: "改標題" }` 呼叫 `PATCH`
- **THEN** 回應 409，`error.code` 為 `TICKET_LOCKED`，`error.details[0].path` 為 `title`，標題不變

#### Scenario: 核准後只能調整執行欄位
- **WHEN** `manager` 對 `approved` 工單以 `{ priority: "urgent", description: "改內容" }` 呼叫 `PATCH`
- **THEN** 回應 409，`error.details` 只列出 `description`，`priority` 也未被更新

#### Scenario: 核准後調整負責人
- **WHEN** `manager` 對 `approved` 工單以 `{ assigneeId: <member> }` 呼叫 `PATCH`
- **THEN** 回應 200，`assignee.id` 為該成員

### Requirement: 審批歷程查詢
系統 SHALL 提供 `GET /api/tickets/:id/transitions`，回應 `{ items }`，依時間由舊到新排列。每筆含 `id`、`ticketId`、`action`、`fromStatus`、`toStatus`、`reason`（未提供時為 null）、`actor { id, name, role }`、`createdAt`，其中 `actor.role` 為轉換當下的角色。所有已登入角色 SHALL 可讀取；工單不存在 MUST 回應 404，未登入 MUST 回應 401。刪除工單時 MUST 一併刪除其歷程。

#### Scenario: 檢視者讀取歷程
- **WHEN** `viewer` 對一張經過送審與退回的工單呼叫 `GET /api/tickets/:id/transitions`
- **THEN** 回應 200，`items` 依序為 `submit`、`return`，`return` 那筆的 `reason` 不為 null、`actor.role` 為 `manager`

#### Scenario: 未登入讀取歷程
- **WHEN** 未帶權杖呼叫 `GET /api/tickets/:id/transitions`
- **THEN** 回應 401

#### Scenario: 工單不存在
- **WHEN** 以不存在的工單 ID 呼叫
- **THEN** 回應 404，`error.code` 為 `NOT_FOUND`

### Requirement: 並行轉換一致性
同一張工單的轉換與欄位更新 SHALL 序列化處理：系統 MUST 在取得工單列鎖之後才判斷目前狀態與擁有權，確保兩個並行請求不會同時從同一狀態轉換成功。

#### Scenario: 兩位審批者同時核准
- **WHEN** `admin` 與 `manager` 幾乎同時對同一張 `in_review` 工單送出 `approve`
- **THEN** 一個回應 200，另一個回應 409 `INVALID_TRANSITION`，歷程只新增一筆 `approve`

### Requirement: 既有狀態資料遷移
升級至本版的資料庫遷移 SHALL 將既有工單狀態轉換為新狀態：`open` 轉為 `draft`，`in_progress` 與 `done` 維持原值；遷移後 `tickets.status` 預設值 MUST 為 `draft`。既有工單不補建歷史歷程。

#### Scenario: 舊狀態轉換
- **WHEN** 只套用第一版遷移並寫入狀態為 `open`、`in_progress`、`done` 的工單後，再套用本版遷移
- **THEN** 三張工單的狀態分別為 `draft`、`in_progress`、`done`，其歷程皆為空
