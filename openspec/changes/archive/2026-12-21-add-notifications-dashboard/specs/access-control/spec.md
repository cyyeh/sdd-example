## ADDED Requirements

### Requirement: 通知與儀表板權限
權限矩陣 SHALL 新增下列動作；角色不具該權限時 MUST 回應 403，且資料不變。使用者對通知的讀取與已讀標記 MUST 僅限自己的通知（擁有權以 `recipientId` 判定）。

| 權限動作 | admin | manager | member | viewer |
|---|---|---|---|---|
| `notification:read` | 本人 | 本人 | 本人 | 本人 |
| `notification:mark_read` | 本人 | 本人 | 本人 | 本人 |
| `notification:delivery_read` | 全部 | 全部 | ✗ | ✗ |
| `dashboard:read` | 全部 | 全部 | 全部 | 全部 |

#### Scenario: 所有角色可讀自己的通知
- **WHEN** `viewer` 呼叫 `GET /api/notifications`
- **THEN** 回應 200

#### Scenario: 成員讀取模擬投遞被拒
- **WHEN** `member` 呼叫 `GET /api/notification-deliveries`
- **THEN** 回應 403，`error.code` 為 `FORBIDDEN`

#### Scenario: 檢視者可讀儀表板
- **WHEN** `viewer` 呼叫 `GET /api/dashboard/summary`
- **THEN** 回應 200

#### Scenario: 未登入讀取儀表板被拒
- **WHEN** 未帶權杖呼叫 `GET /api/dashboard/summary`
- **THEN** 回應 401，`error.code` 為 `UNAUTHENTICATED`

## MODIFIED Requirements

### Requirement: 單一權限矩陣來源
前端與後端 SHALL 依據同一份權限矩陣與審批轉換規則判斷授權，內容涵蓋角色 × 動作、擁有權、職責分離、轉換矩陣、依狀態可修改的欄位，以及通知與儀表板動作。前端隱藏操作只是介面提示，伺服器端授權 MUST 獨立生效；繞過介面直接呼叫 API 時，仍受相同規則約束。

#### Scenario: 繞過介面直接呼叫 API
- **WHEN** `viewer` 不經前端、直接以其權杖呼叫 `PATCH /api/projects/:id`
- **THEN** 回應 403，專案內容不變

#### Scenario: 矩陣定義涵蓋所有角色與動作
- **WHEN** 單元測試對每個角色 × 每個動作查詢權限矩陣
- **THEN** 每個組合都有明確的允許或拒絕結果，且與 design.md 的權限矩陣表一致

#### Scenario: 可執行轉換與伺服器判斷一致
- **WHEN** 單元測試對四種角色 × 七種狀態 × 三種關係（建立者、負責人、他人），列舉共用規則判定可執行的轉換
- **THEN** 結果與 design.md 的轉換權限表一致；整合測試以五個種子帳號對代表性組合呼叫轉換端點，回應的允許（200）或拒絕（403／409）與共用規則的判定相同

#### Scenario: 通知權限與伺服器一致
- **WHEN** 單元測試對四種角色查詢 `notification:delivery_read` 與 `dashboard:read`
- **THEN** 結果與「通知與儀表板權限」中的權限表一致；整合測試以 `member` 呼叫投遞 API 得 403、呼叫儀表板得 200
