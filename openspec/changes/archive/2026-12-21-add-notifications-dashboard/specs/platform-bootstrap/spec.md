## ADDED Requirements

### Requirement: 種子含通知與儀表板範例
種子資料 SHALL 另含站內通知與模擬投遞範例，且匯入後儀表板可立即檢視。MUST 涵蓋事件 `ticket.submitted`、`ticket.approved`、`ticket.returned`、`ticket.commented`；五個預設測試帳號各至少一筆通知；每筆通知至少一筆 `in_app` 投遞。重複種子 MUST NOT 增加筆數。

#### Scenario: 種子含通知與模擬投遞
- **WHEN** 種子匯入後，以 `member@example.com` 登入並呼叫 `GET /api/notifications` 與以 `admin` 呼叫 `GET /api/notification-deliveries`
- **THEN** 成員通知 `total` ≥ 1，投遞紀錄 `total` ≥ 1 且存在 `channel=in_app`

#### Scenario: 種子後儀表板有資料
- **WHEN** 種子匯入後 `admin` 呼叫 `GET /api/dashboard/summary`
- **THEN** `ticketTotal` ≥ 1，且 `statusDistribution` 中至少一項 `count` ≥ 1

#### Scenario: 通知種子冪等
- **WHEN** 連續執行兩次種子匯入
- **THEN** 通知與模擬投遞紀錄筆數與第一次執行後相同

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
- 站內通知與模擬投遞範例見「種子含通知與儀表板範例」。

#### Scenario: 重複執行種子匯入
- **WHEN** 連續執行兩次種子匯入
- **THEN** 使用者、專案、工單、評論、審批歷程、稽核紀錄、通知、模擬投遞紀錄的筆數與第一次執行後相同

#### Scenario: 不覆寫已修改的資料
- **WHEN** 使用者修改某張種子工單的標題後重新啟動服務
- **THEN** 該工單保留修改後的標題

#### Scenario: 種子涵蓋所有審批狀態
- **WHEN** 種子匯入後，以七種狀態分別呼叫 `GET /api/tickets?status=<狀態>`
- **THEN** 每種狀態的 `total` 皆至少為 1

#### Scenario: 種子含退回重送歷程
- **WHEN** 種子匯入後，讀取退回重送範例工單的 `GET /api/tickets/:id/transitions`
- **THEN** `items` 依序含 `submit`、`return`（`reason` 不為 null）、`submit`
