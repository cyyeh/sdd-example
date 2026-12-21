## ADDED Requirements

### Requirement: 審批操作權限
審批轉換動作 SHALL 依下列權限執行；角色不具該權限時 MUST 回應 403 `FORBIDDEN`，且工單、歷程、稽核紀錄皆不變。

| 權限動作 | 涵蓋的轉換 | admin | manager | member | viewer |
|---|---|---|---|---|---|
| `ticket:submit` | `submit` | 全部 | 僅自己建立的 | 僅自己建立的 | ✗ |
| `ticket:review` | `start_review`、`approve`、`reject`、`return` | 全部（受職責分離限制） | 全部（受職責分離限制） | ✗ | ✗ |
| `ticket:work` | `start_work`、`complete` | 全部 | 全部 | 僅被指派的 | ✗ |

職責分離：任何角色 MUST NOT 對自己建立（`reporter` 為本人）的工單執行 `ticket:review` 涵蓋的轉換，違反時回應 403。

#### Scenario: 成員送出自己的草稿
- **WHEN** `member` 對自己建立的 `draft` 工單執行 `submit`
- **THEN** 回應 200

#### Scenario: 成員送出他人工單被拒
- **WHEN** `member` 對他人建立、指派給自己的 `draft` 工單執行 `submit`
- **THEN** 回應 403，狀態仍為 `draft`

#### Scenario: 成員無法審核
- **WHEN** `member` 對 `submitted` 工單執行 `start_review`
- **THEN** 回應 403，`error.code` 為 `FORBIDDEN`

#### Scenario: 檢視者無法執行任何轉換
- **WHEN** `viewer` 對任一工單執行七個轉換動作中的任一個
- **THEN** 皆回應 403

#### Scenario: 審批者不得審核自己的工單
- **WHEN** `manager` 對自己建立的 `in_review` 工單執行 `approve`
- **THEN** 回應 403，狀態仍為 `in_review`

#### Scenario: 管理員核准主管建立的工單
- **WHEN** `admin` 對 `manager` 建立的 `in_review` 工單執行 `approve`
- **THEN** 回應 200，`ticket.status` 為 `approved`

#### Scenario: 負責人開始處理
- **WHEN** `member` 對指派給自己的 `approved` 工單執行 `start_work`
- **THEN** 回應 200

#### Scenario: 非負責人成員開始處理被拒
- **WHEN** `member` 對指派給他人的 `approved` 工單執行 `start_work`
- **THEN** 回應 403

## MODIFIED Requirements

### Requirement: 授權檢查順序
寫入請求 SHALL 依下列順序檢查，被拒絕的請求 MUST NOT 產生任何資料變更：
1. 認證（401）
2. 角色是否具備該動作（403）
3. 目標資源是否存在（404）
4. 擁有權與職責分離（403）
5. 欄位驗證（400）
6. 工單狀態規則，即非法轉換、欄位鎖定與開始處理前置條件（409）

#### Scenario: 無權角色操作不存在的資源
- **WHEN** `viewer` 對不存在的工單 ID 呼叫 `DELETE /api/tickets/:id`
- **THEN** 回應 403（角色本身不具刪除權限，優先於 404）

#### Scenario: 有權角色操作不存在的資源
- **WHEN** `admin` 對不存在的工單 ID 呼叫 `DELETE /api/tickets/:id`
- **THEN** 回應 404，`error.code` 為 `NOT_FOUND`

#### Scenario: 擁有權不符優先於欄位驗證
- **WHEN** `member` 對他人工單送出欄位不合法的 `PATCH`
- **THEN** 回應 403 而非 400

#### Scenario: 無審批權限優先於工單不存在
- **WHEN** `member` 對不存在的工單 ID 執行 `approve`
- **THEN** 回應 403

#### Scenario: 欄位驗證優先於非法轉換
- **WHEN** `manager` 以空 body 對 `submitted` 工單執行 `reject`（`reject` 只允許 `in_review`）
- **THEN** 回應 400，`error.details` 指出 `reason`

#### Scenario: 職責分離優先於非法轉換
- **WHEN** `manager` 對自己建立的 `draft` 工單執行 `approve`
- **THEN** 回應 403 而非 409

### Requirement: 單一權限矩陣來源
前端與後端 SHALL 依據同一份權限矩陣與審批轉換規則判斷授權，內容涵蓋角色 × 動作、擁有權、職責分離、轉換矩陣與依狀態可修改的欄位。前端隱藏操作只是介面提示，伺服器端授權 MUST 獨立生效；繞過介面直接呼叫 API 時，仍受相同規則約束。

#### Scenario: 繞過介面直接呼叫 API
- **WHEN** `viewer` 不經前端、直接以其權杖呼叫 `PATCH /api/projects/:id`
- **THEN** 回應 403，專案內容不變

#### Scenario: 矩陣定義涵蓋所有角色與動作
- **WHEN** 單元測試對每個角色 × 每個動作查詢權限矩陣
- **THEN** 每個組合都有明確的允許或拒絕結果，且與 design.md 的權限矩陣表一致

#### Scenario: 可執行轉換與伺服器判斷一致
- **WHEN** 單元測試對四種角色 × 七種狀態 × 三種關係（建立者、負責人、他人），列舉共用規則判定可執行的轉換
- **THEN** 結果與 design.md 的轉換權限表一致；整合測試以五個種子帳號對代表性組合呼叫轉換端點，回應的允許（200）或拒絕（403／409）與共用規則的判定相同
