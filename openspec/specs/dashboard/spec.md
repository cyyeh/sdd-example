# dashboard Specification

## Purpose

定義符合 RBAC 範圍的統計彙總 API 與儀表板資料契約，讓各角色檢視工單總數、狀態分佈、專案進度、待處理項目、核准／退回比例與近期活動摘要。

## Requirements

### Requirement: 儀表板彙總端點
系統 SHALL 提供 `GET /api/dashboard/summary`，僅限已登入使用者；未登入 MUST 回應 401。成功回應 MUST 為單一 JSON 物件，至少含：`generatedAt`、`ticketTotal`、`statusDistribution`、`projectProgress`、`pendingItems`、`approvalRatio`、`recentActivity`。

#### Scenario: 已登入取得彙總
- **WHEN** 任一角色帳號呼叫 `GET /api/dashboard/summary`
- **THEN** 回應 200，且 body 含上列必要欄位

#### Scenario: 未登入查詢儀表板被拒
- **WHEN** 未帶權杖呼叫 `GET /api/dashboard/summary`
- **THEN** 回應 401，`error.code` 為 `UNAUTHENTICATED`

### Requirement: 統計範圍依角色
彙總所涵蓋的工單集合 SHALL 依角色決定：
- `admin`、`manager`、`viewer`：全部工單
- `member`：僅 `reporter` 或 `assignee` 為本人的工單

`statusDistribution` MUST 為七種審批狀態各一筆 `{ status, count }`（無資料時 count 為 0）。`projectProgress` MUST 列出範圍內各專案的 `{ projectId, projectKey, projectName, total, byStatus }`，`byStatus` 結構同狀態分佈。

#### Scenario: 管理員看到全部工單總數
- **WHEN** `admin` 呼叫 `GET /api/dashboard/summary`
- **THEN** `ticketTotal` 等於系統全部工單數，且 `statusDistribution` 七種狀態的 count 加總等於 `ticketTotal`

#### Scenario: 成員只統計相關工單
- **WHEN** `member` 呼叫 `GET /api/dashboard/summary`
- **THEN** `ticketTotal` 等於其為建立者或負責人的工單數，且小於系統全部工單數（種子資料環境下）

#### Scenario: 狀態分佈鍵完整
- **WHEN** 任意已登入使用者呼叫彙總 API
- **THEN** `statusDistribution` 恰好含七種狀態，缺少資料的狀態 `count` 為 0

### Requirement: 待處理清單
`pendingItems` SHALL 為陣列，每筆含 `ticketId`、`title`、`status`、`projectKey`、`priority`、`updatedAt`，最多 10 筆，依 `updatedAt` 由新到舊：
- `admin`／`manager`：狀態為 `submitted` 或 `in_review`，且呼叫者依審批規則可對該工單執行至少一個 `ticket:review` 轉換者
- `member`：狀態為 `approved` 或 `in_progress` 且 `assignee` 為本人，或狀態為 `draft` 且 `reporter` 為本人且最近一次轉換為 `return`
- `viewer`：MUST 為空陣列

#### Scenario: 主管看到待審核項目
- **WHEN** `manager` 呼叫彙總 API，且系統存在他人建立的 `submitted` 工單
- **THEN** `pendingItems` 含該工單，且不含 `manager` 自己建立而無法審核的工單

#### Scenario: 檢視者待處理為空
- **WHEN** `viewer` 呼叫彙總 API
- **THEN** `pendingItems` 為 `[]`

### Requirement: 核准退回比例
`approvalRatio` SHALL 為 `{ approved, rejected, approvalRate }`，計算來源為統計範圍內工單所發生的 `approve` 與 `reject` 轉換次數（非工單張數）；`approvalRate` 在分母為 0 時 MUST 為 `null`，否則為 `approved / (approved + rejected)` 的小數（介於 0 與 1）。

#### Scenario: 有核准與駁回時計算比率
- **WHEN** 範圍內 `approve` 轉換 3 次、`reject` 1 次
- **THEN** `approvalRatio` 為 `{ approved: 3, rejected: 1, approvalRate: 0.75 }`

#### Scenario: 無審批結果時比率為 null
- **WHEN** 範圍內尚無任何 `approve` 或 `reject` 轉換
- **THEN** `approvalRatio.approvalRate` 為 `null`，`approved` 與 `rejected` 為 0

### Requirement: 近期活動摘要
`recentActivity` SHALL 最多 10 筆，依時間由新到舊，每筆含 `id`、`occurredAt`、`summary`（繁中）、`ticketId`（可 null）、`action`（可 null）：
- `admin`／`manager`：取自稽核日誌（可見範圍不限專案）
- `member`／`viewer`：取自該使用者自己的通知（依通知 `createdAt`）

#### Scenario: 主管近期活動來自稽核
- **WHEN** `admin` 呼叫彙總 API
- **THEN** `recentActivity` 每筆可對應一筆稽核事件摘要，且筆數 ≤ 10

#### Scenario: 成員近期活動來自通知
- **WHEN** `member` 呼叫彙總 API
- **THEN** `recentActivity` 僅反映該成員收件的通知，不含他人通知內容
