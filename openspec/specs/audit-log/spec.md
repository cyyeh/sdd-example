# audit-log Specification

## Purpose

記錄登入、專案／工單／評論異動與審批狀態轉換等操作的稽核日誌：規範記錄範圍、欄位與事件細節、與資料變更同交易寫入、僅可新增的保證，以及僅限管理角色的查詢與篩選 API。

## Requirements

### Requirement: 稽核事件範圍
系統 SHALL 在下列操作成功時寫入一筆稽核紀錄（依對象類型 `targetType` 分組）；讀取操作（GET）與被拒絕的請求（400、401、403、404、409）MUST NOT 產生稽核紀錄，唯一例外是登入失敗。
- `user`：`auth.login`（登入成功）、`auth.login_failed`（帳號不存在或密碼錯誤）、`auth.logout`（帶有有效工作階段的登出）
- `project`：`project.create`、`project.update`、`project.delete`
- `ticket`：`ticket.create`、`ticket.update`（欄位更新）、`ticket.delete`、`ticket.transition`（審批狀態轉換）
- `comment`：`comment.create`、`comment.delete`

#### Scenario: 登入成功與失敗皆留紀錄
- **WHEN** `member@example.com` 先以錯誤密碼登入一次，再以正確密碼登入
- **THEN** 稽核紀錄新增 `auth.login_failed` 與 `auth.login` 各一筆，`auth.login` 的 `actor.id` 為該成員

#### Scenario: 被拒絕的寫入不留紀錄
- **WHEN** `viewer` 呼叫 `POST /api/tickets` 被拒（403）
- **THEN** 稽核紀錄筆數不變

#### Scenario: 讀取不留紀錄
- **WHEN** 已登入使用者呼叫 `GET /api/tickets` 與 `GET /api/tickets/:id`
- **THEN** 稽核紀錄筆數不變

#### Scenario: 未登入登出不留紀錄
- **WHEN** 未帶權杖呼叫 `POST /api/auth/logout`
- **THEN** 回應 204，稽核紀錄筆數不變

### Requirement: 稽核紀錄欄位
每筆稽核紀錄 SHALL 包含：`id`、`occurredAt`（伺服器時間戳）、`actor { id, name, role }`（操作當下的快照，登入失敗時為 null）、`action`、`targetType`、`targetId`（登入失敗時為 null）、`targetLabel`（對象的可讀快照：專案代碼、工單標題、評論前 50 字或使用者 Email）、`projectId`（專案、工單、評論相關事件時填入，其餘為 null）、`fromStatus`、`toStatus`、`reason`（只用於狀態相關事件，其餘為 null）、`details`（JSON 物件）與 `ip`。任何紀錄 MUST NOT 包含密碼、密碼雜湊或工作階段權杖。

#### Scenario: 登入失敗不含密碼
- **WHEN** 以 `Member@Example.com` 與錯誤密碼登入
- **THEN** `auth.login_failed` 紀錄的 `actor` 為 null、`targetId` 為 null、`details.email` 為 `member@example.com`，紀錄任何欄位皆不含送出的密碼字串

#### Scenario: 刪除事件保留對象快照
- **WHEN** `admin` 刪除專案 `OPS`
- **THEN** 新增一筆 `project.delete`，`targetLabel` 為 `OPS`、`actor.role` 為 `admin`

### Requirement: 稽核事件細節
各事件的 `details` 與狀態欄位 SHALL 依下列規則填寫：
- `ticket.update`、`project.update`：MUST 以 `details.changes` 記錄實際變更的欄位與前後值 `{ <欄位>: { from, to } }`，`description` 前後值各截斷為前 200 字；沒有任何欄位實際改變時 MUST NOT 寫入紀錄。
- `ticket.transition`：MUST 記錄 `fromStatus`、`toStatus`、`reason`（未填為 null），並以 `details.transition` 記錄轉換動作代碼。
- `ticket.create`、`ticket.delete`：分別以 `toStatus`、`fromStatus` 記錄當時狀態。
- `auth.login_failed`：MUST 以 `details.email` 記錄正規化後的嘗試 Email。

#### Scenario: 退回轉換的紀錄
- **WHEN** `manager` 以原因「請補上預算金額」退回一張 `in_review` 工單
- **THEN** 新增一筆 `ticket.transition` 紀錄，`actor.role` 為 `manager`、`fromStatus` 為 `in_review`、`toStatus` 為 `draft`、`reason` 為「請補上預算金額」、`details.transition` 為 `return`、`targetLabel` 為工單標題、`projectId` 為工單所屬專案

#### Scenario: 欄位更新記錄差異
- **WHEN** 建立者將 `draft` 工單的 `priority` 由 `medium` 改為 `high`，並送出相同的 `title`
- **THEN** 新增一筆 `ticket.update`，`details.changes` 只含 `priority: { from: "medium", to: "high" }`

#### Scenario: 無實際變更不留紀錄
- **WHEN** 以與目前值完全相同的欄位呼叫 `PATCH /api/tickets/:id`
- **THEN** 回應 200，稽核紀錄筆數不變

### Requirement: 稽核與資料變更同交易
稽核紀錄 SHALL 與其對應的資料變更在同一個資料庫交易中寫入；稽核寫入失敗時，資料變更 MUST 一併回滾，請求回應 500 `INTERNAL_ERROR`。

#### Scenario: 稽核寫入失敗時回滾
- **WHEN** 在測試中讓稽核資料表拒絕新增後，`admin` 建立專案
- **THEN** 回應 500，專案數量不變

### Requirement: 稽核紀錄僅可新增
系統 MUST NOT 提供修改或刪除稽核紀錄的 API。刪除專案、工單或評論時，相關稽核紀錄 MUST 保留，且仍可依原 `targetId` 查詢。

#### Scenario: 刪除工單後紀錄仍在
- **WHEN** `admin` 刪除一張曾經送審的工單後，以 `targetId=<該工單>` 查詢稽核紀錄
- **THEN** 回傳該工單的 `ticket.create`、`ticket.transition` 與 `ticket.delete` 紀錄

#### Scenario: 無刪除端點
- **WHEN** `admin` 呼叫 `DELETE /api/audit-logs/<任一紀錄 ID>`
- **THEN** 回應 404，稽核紀錄筆數不變

### Requirement: 稽核日誌查詢與篩選
系統 SHALL 提供 `GET /api/audit-logs`，回應 `{ items, total, page, pageSize }`，依 `occurredAt` 由新到舊排列（同時間以 `id` 決定穩定次序）。支援的篩選參數如下，不同參數之間為 AND，參數值不合法時 MUST 回應 400：
- `actorId`
- `action`、`targetType`：可用逗號分隔多個值，值之間為 OR
- `targetId`、`projectId`
- `from`、`to`：ISO 8601 含時區的時間；`from` 包含、`to` 不包含，`from` 晚於 `to` 時回應 400
- `q`：去除前後空白後，對 `targetLabel`、`actor.name`、`reason` 做不分大小寫的部分比對，最長 100 字，`%`、`_` 依字面比對

分頁規則與工單列表相同。

#### Scenario: 依動作與對象篩選
- **WHEN** `admin` 呼叫 `GET /api/audit-logs?action=ticket.transition&targetId=<工單>`
- **THEN** 每筆結果的 `action` 皆為 `ticket.transition`、`targetId` 皆為該工單，且依時間由新到舊

#### Scenario: 依時間區間篩選
- **WHEN** 呼叫 `GET /api/audit-logs?from=2026-12-01T00:00:00%2B08:00&to=2026-12-02T00:00:00%2B08:00`
- **THEN** 每筆結果的 `occurredAt` 皆不早於 `from` 且早於 `to`

#### Scenario: 不合法的篩選值
- **WHEN** 呼叫 `GET /api/audit-logs?action=ticket.archive` 或 `from` 晚於 `to`
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`

#### Scenario: 關鍵字比對原因
- **WHEN** 呼叫 `GET /api/audit-logs?q=預算`
- **THEN** 結果只包含 `targetLabel`、`actor.name` 或 `reason` 含「預算」的紀錄

### Requirement: 稽核日誌讀取權限
`GET /api/audit-logs` SHALL 僅限 `admin` 與 `manager`；`member` 與 `viewer` MUST 回應 403 `FORBIDDEN`，未登入 MUST 回應 401。

#### Scenario: 主管查詢稽核日誌
- **WHEN** `manager` 呼叫 `GET /api/audit-logs`
- **THEN** 回應 200

#### Scenario: 成員查詢被拒
- **WHEN** `member` 或 `viewer` 呼叫 `GET /api/audit-logs`
- **THEN** 回應 403，`error.code` 為 `FORBIDDEN`

#### Scenario: 未登入查詢被拒
- **WHEN** 未帶權杖呼叫 `GET /api/audit-logs`
- **THEN** 回應 401，`error.code` 為 `UNAUTHENTICATED`
