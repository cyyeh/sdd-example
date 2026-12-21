## ADDED Requirements

### Requirement: 狀態僅能經由審批轉換變更
工單 `status` SHALL 為 ticket-workflow 定義的七種審批狀態之一，且 MUST 只能透過審批轉換端點 `POST /api/tickets/:id/transitions/:action` 變更。`PATCH /api/tickets/:id` 的 body 含 `status` 時 MUST 回應 400 `VALIDATION_ERROR`，且工單不變。

#### Scenario: 不可透過更新端點改狀態
- **WHEN** 有權使用者以 `{ status: "done" }` 更新 `draft` 工單
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`，`error.details` 指出 `status`，狀態仍為 `draft`

#### Scenario: 舊狀態值不再合法
- **WHEN** 呼叫 `GET /api/tickets?status=open`
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`

## MODIFIED Requirements

### Requirement: 建立工單
系統 SHALL 提供 `POST /api/tickets`，接受以下欄位：
- `projectId`：必填。
- `title`：去除前後空白後 1–200 字。
- `description`：最長 10000，預設空字串。
- `type`、`priority`。
- `assigneeId`：可為 null。
- `dueDate`：`YYYY-MM-DD` 或 null。

建立者記為 `reporter`，初始 `status` MUST 為 `draft`（草稿）。成功時回應 201 與完整工單。

#### Scenario: 以預設值建立工單
- **WHEN** `member` 只帶 `projectId` 與 `title` 建立工單
- **THEN** 回應 201，`type` 為 `task`、`priority` 為 `medium`、`status` 為 `draft`、`assignee` 為 null、`reporter.id` 為該成員

#### Scenario: 專案不存在
- **WHEN** `projectId` 指向不存在的專案
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`，`error.details` 指出 `projectId`

#### Scenario: 標題空白
- **WHEN** `title` 為只含空白的字串
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`

#### Scenario: 不允許由用戶端指定狀態或建立者
- **WHEN** 建立請求含 `status` 或 `reporterId` 欄位
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`

### Requirement: 更新工單
系統 SHALL 提供 `PATCH /api/tickets/:id`，可部分更新 `title`、`description`、`type`、`priority`、`assigneeId`、`dueDate`，驗證規則同建立。可修改的欄位 MUST 另受 ticket-workflow「依狀態鎖定欄位」限制。`projectId`、`reporter`、`status` MUST NOT 透過此端點變更，請求含其他欄位時 MUST 回應 400。成功時回應 200 並更新 `updatedAt`。

#### Scenario: 部分更新
- **WHEN** 有權使用者以 `{ priority: "high" }` 更新 `draft` 工單
- **THEN** 回應 200，僅 `priority` 與 `updatedAt` 改變，其餘欄位不變

#### Scenario: 嘗試移動到其他專案
- **WHEN** 更新請求含 `projectId`
- **THEN** 回應 400，工單仍屬原專案

#### Scenario: 欄位驗證優先於狀態鎖定
- **WHEN** 建立者對 `submitted` 工單送出 `{ title: "" }`
- **THEN** 回應 400 `VALIDATION_ERROR`，而非 409

### Requirement: 刪除工單
系統 SHALL 提供 `DELETE /api/tickets/:id`，成功時回應 204，並 MUST 一併刪除該工單的所有評論與審批歷程；該工單的稽核紀錄 MUST 保留。`member` 刪除自己建立的工單時，工單 MUST 為 `draft`，否則回應 409 `TICKET_LOCKED`。`admin` 與 `manager` 不受狀態限制。

#### Scenario: 刪除工單連帶刪除評論
- **WHEN** 有權使用者刪除一張含評論的工單
- **THEN** 回應 204，之後 `GET /api/tickets/:id` 回應 404

#### Scenario: 成員刪除已送審的自建工單
- **WHEN** `member` 刪除自己建立、狀態為 `submitted` 的工單
- **THEN** 回應 409，`error.code` 為 `TICKET_LOCKED`，工單仍存在

#### Scenario: 主管刪除已核准工單
- **WHEN** `manager` 刪除狀態為 `approved` 的工單
- **THEN** 回應 204

### Requirement: 工單多條件篩選
`GET /api/tickets` SHALL 支援以下篩選參數：`projectId`、`status`、`priority`、`type`、`assigneeId`、`reporterId`。規則如下：
- `status`、`priority`、`type` MUST 接受以逗號分隔的多個值。
- 同一參數內為 OR，不同參數之間為 AND。
- `status` 的合法值為七種審批狀態。
- `assigneeId=none` MUST 篩選未指派的工單。
- 參數值不合法時 MUST 回應 400。

#### Scenario: 組合篩選
- **WHEN** 呼叫 `GET /api/tickets?projectId=<P>&status=submitted,in_review&priority=high`
- **THEN** 每筆結果皆屬專案 P、狀態為 `submitted` 或 `in_review`、優先度為 `high`

#### Scenario: 篩選未指派工單
- **WHEN** 呼叫 `GET /api/tickets?assigneeId=none`
- **THEN** 每筆結果的 `assignee` 皆為 null

#### Scenario: 不合法的篩選值
- **WHEN** 呼叫 `GET /api/tickets?status=unknown`
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`

## REMOVED Requirements

### Requirement: 工單狀態
**Reason**: Change 1 的三值狀態（`open`／`in_progress`／`done`）允許任意切換，與嚴格的多階段審批流程衝突；狀態集合與轉換規則改由 `ticket-workflow` 規格定義。
**Migration**: 狀態集合改看 ticket-workflow「審批狀態集合」與「狀態轉換矩陣」；變更狀態改用 `POST /api/tickets/:id/transitions/:action`；既有資料由 migration 將 `open` 轉為 `draft`，`in_progress`、`done` 維持原值。
