# Spec Delta

## Purpose

定義四種預設角色與角色 × 動作的權限矩陣，以及「本人資源」擁有權規則與 401／403 錯誤語意，確保所有寫入操作在伺服器端一致授權，前端僅據同一矩陣決定操作是否可見。

## ADDED Requirements

### Requirement: 四種預設角色
每位使用者 SHALL 恰好擁有一個全域角色，值 MUST 為 `admin`（系統管理員）、`manager`（審批者／主管）、`member`（一般成員）、`viewer`（檢視者）之一；資料庫 MUST 拒絕其他角色值。

#### Scenario: 角色值受限
- **WHEN** 嘗試寫入角色為 `superuser` 的使用者
- **THEN** 寫入失敗，資料庫不新增該筆使用者

#### Scenario: 登入回應包含角色
- **WHEN** 任一種子帳號登入
- **THEN** `user.role` 為四種角色值之一，且與該帳號登記的角色相同

### Requirement: 讀取權限
所有已登入角色（含 `viewer`）SHALL 可讀取專案、工單、評論與使用者清單；未登入的請求 MUST 回應 401 `UNAUTHENTICATED`。

#### Scenario: 檢視者讀取工單
- **WHEN** `viewer` 呼叫 `GET /api/tickets` 與 `GET /api/tickets/:id`
- **THEN** 兩者皆回應 200

#### Scenario: 未登入讀取被拒
- **WHEN** 未帶權杖呼叫 `GET /api/projects`、`GET /api/tickets`、`GET /api/tickets/:id/comments`
- **THEN** 皆回應 401，`error.code` 為 `UNAUTHENTICATED`

### Requirement: 專案寫入權限
建立與更新專案 SHALL 僅限 `admin` 與 `manager`；刪除專案 SHALL 僅限 `admin`。其他角色呼叫時 MUST 回應 403 `FORBIDDEN` 且資料不變。

#### Scenario: 主管建立專案
- **WHEN** `manager` 呼叫 `POST /api/projects` 並帶合法資料
- **THEN** 回應 201

#### Scenario: 成員建立專案被拒
- **WHEN** `member` 呼叫 `POST /api/projects`
- **THEN** 回應 403，`error.code` 為 `FORBIDDEN`，專案數量不變

#### Scenario: 主管刪除專案被拒
- **WHEN** `manager` 呼叫 `DELETE /api/projects/:id`
- **THEN** 回應 403，專案仍存在

#### Scenario: 管理員刪除專案
- **WHEN** `admin` 呼叫 `DELETE /api/projects/:id`
- **THEN** 回應 204

### Requirement: 工單寫入權限
建立工單 SHALL 限 `admin`、`manager`、`member`。`admin` 與 `manager` 可更新與刪除任何工單；`member` 僅可更新自己建立或被指派的工單，且僅可刪除自己建立的工單；`viewer` MUST NOT 建立、更新或刪除工單。

#### Scenario: 檢視者建立工單被拒
- **WHEN** `viewer` 呼叫 `POST /api/tickets`
- **THEN** 回應 403，`error.code` 為 `FORBIDDEN`

#### Scenario: 成員更新自己建立的工單
- **WHEN** `member` 對自己為建立者的工單呼叫 `PATCH /api/tickets/:id`
- **THEN** 回應 200 且欄位已更新

#### Scenario: 成員更新被指派的工單
- **WHEN** `member` 對他人建立但指派給自己的工單呼叫 `PATCH /api/tickets/:id`
- **THEN** 回應 200

#### Scenario: 成員更新他人工單被拒
- **WHEN** `member` 對既非建立者也非負責人的工單呼叫 `PATCH /api/tickets/:id`
- **THEN** 回應 403，工單內容不變

#### Scenario: 成員刪除被指派但非自己建立的工單被拒
- **WHEN** `member` 對他人建立、指派給自己的工單呼叫 `DELETE /api/tickets/:id`
- **THEN** 回應 403，工單仍存在

#### Scenario: 主管更新任意工單
- **WHEN** `manager` 對任何人建立的工單呼叫 `PATCH /api/tickets/:id`
- **THEN** 回應 200

### Requirement: 評論寫入權限
新增評論 SHALL 限 `admin`、`manager`、`member`。刪除評論時 `admin` 可刪除任何評論，其他角色僅可刪除自己撰寫的評論；`viewer` MUST NOT 新增評論。

#### Scenario: 檢視者新增評論被拒
- **WHEN** `viewer` 呼叫 `POST /api/tickets/:id/comments`
- **THEN** 回應 403，評論數量不變

#### Scenario: 成員刪除他人評論被拒
- **WHEN** `member` 刪除另一位使用者撰寫的評論
- **THEN** 回應 403，評論仍存在

#### Scenario: 主管刪除他人評論被拒
- **WHEN** `manager` 刪除另一位使用者撰寫的評論
- **THEN** 回應 403

#### Scenario: 管理員刪除任意評論
- **WHEN** `admin` 刪除任何人撰寫的評論
- **THEN** 回應 204

### Requirement: 授權檢查順序
寫入請求 SHALL 依序檢查：認證（401）→ 角色是否具備該動作（403）→ 目標資源是否存在（404）→ 擁有權（403）→ 欄位驗證（400）。被拒絕的請求 MUST NOT 產生任何資料變更。

#### Scenario: 無權角色操作不存在的資源
- **WHEN** `viewer` 對不存在的工單 ID 呼叫 `DELETE /api/tickets/:id`
- **THEN** 回應 403（角色本身不具刪除權限，優先於 404）

#### Scenario: 有權角色操作不存在的資源
- **WHEN** `admin` 對不存在的工單 ID 呼叫 `DELETE /api/tickets/:id`
- **THEN** 回應 404，`error.code` 為 `NOT_FOUND`

#### Scenario: 擁有權不符優先於欄位驗證
- **WHEN** `member` 對他人工單送出欄位不合法的 `PATCH`
- **THEN** 回應 403 而非 400

### Requirement: 單一權限矩陣來源
前端與後端 SHALL 依據同一份權限矩陣定義判斷授權；前端隱藏操作僅為介面提示，伺服器端授權 MUST 獨立生效，繞過介面直接呼叫 API 仍受相同規則約束。

#### Scenario: 繞過介面直接呼叫 API
- **WHEN** `viewer` 不經前端、直接以其權杖呼叫 `PATCH /api/projects/:id`
- **THEN** 回應 403，專案內容不變

#### Scenario: 矩陣定義涵蓋所有角色與動作
- **WHEN** 單元測試對每個角色 × 每個動作查詢權限矩陣
- **THEN** 每個組合都有明確的允許／拒絕結果，且與 design.md 的權限矩陣表一致
