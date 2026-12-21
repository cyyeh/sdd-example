## MODIFIED Requirements

### Requirement: 冪等種子資料
種子匯入 SHALL 只建立缺少的種子紀錄，MUST NOT 產生重複資料，也 MUST NOT 覆寫使用者已修改的既有紀錄。種子資料 MUST 包含：
- 至少 2 個專案。
- 數則評論。
- 工單：涵蓋全部七種審批狀態（每種至少一張）、四種優先度與兩種類型，其中須包含：
  - 至少一張經歷「送審 → 退回補件（附原因）→ 重新送審」的工單。
  - 至少一張已駁回（附原因）的工單。
  - 至少一張歷程從 `draft` 完整走到 `done` 的工單。
- 與上述歷程對應的審批歷程與稽核紀錄範例，涵蓋登入、建立、更新、狀態轉換與評論事件。

#### Scenario: 重複執行種子匯入
- **WHEN** 連續執行兩次種子匯入
- **THEN** 使用者、專案、工單、評論、審批歷程、稽核紀錄的筆數與第一次執行後相同

#### Scenario: 不覆寫已修改的資料
- **WHEN** 使用者修改某張種子工單的標題後重新啟動服務
- **THEN** 該工單保留修改後的標題

#### Scenario: 種子涵蓋所有審批狀態
- **WHEN** 種子匯入後，以七種狀態分別呼叫 `GET /api/tickets?status=<狀態>`
- **THEN** 每種狀態的 `total` 皆至少為 1

#### Scenario: 種子含退回重送歷程
- **WHEN** 種子匯入後，讀取退回重送範例工單的 `GET /api/tickets/:id/transitions`
- **THEN** `items` 依序含 `submit`、`return`（`reason` 不為 null）、`submit`

### Requirement: 統一錯誤格式
所有 API 錯誤回應 SHALL 為 `{ error: { code, message, details? } }`，`message` 為繁體中文。`code` MUST 為下列之一：
- `VALIDATION_ERROR`（400）
- `INVALID_CREDENTIALS`（401）
- `UNAUTHENTICATED`（401）
- `FORBIDDEN`（403）
- `NOT_FOUND`（404）
- `CONFLICT`（409）
- `INVALID_TRANSITION`（409，目前狀態不允許此轉換或未滿足前置條件）
- `TICKET_LOCKED`（409，目前狀態不允許修改或刪除）
- `INTERNAL_ERROR`（500）

500 錯誤 MUST NOT 回傳堆疊或內部細節。

#### Scenario: 驗證錯誤帶欄位細節
- **WHEN** 送出欄位不合法的請求
- **THEN** 回應 400，`error.details` 為陣列，每筆含欄位路徑 `path` 與 `message`

#### Scenario: 不存在的 API 路徑
- **WHEN** 呼叫 `GET /api/does-not-exist`
- **THEN** 回應 404 JSON，`error.code` 為 `NOT_FOUND`

#### Scenario: 未預期錯誤不洩漏細節
- **WHEN** 伺服器處理請求時發生未預期例外
- **THEN** 回應 500，`error.code` 為 `INTERNAL_ERROR`，body 不含堆疊追蹤

#### Scenario: 非法轉換的錯誤格式
- **WHEN** 對 `done` 工單執行 `approve`
- **THEN** 回應 409，`error.code` 為 `INVALID_TRANSITION`，`error.message` 為繁體中文，`error.details[0].path` 為 `status`
