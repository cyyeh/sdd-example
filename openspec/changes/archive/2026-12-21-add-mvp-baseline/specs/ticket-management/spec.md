# Spec Delta

## Purpose

管理專案底下的工單與申請單：提供建立、檢視、更新、刪除與欄位驗證，並支援多條件篩選、關鍵字搜尋、排序與分頁，作為後續審批流程與統計功能的資料基礎。

## ADDED Requirements

### Requirement: 建立工單
系統 SHALL 提供 `POST /api/tickets`，接受 `projectId`（必填）、`title`（去除前後空白後 1–200 字）、`description`（最長 10000，預設空字串）、`type`、`priority`、`assigneeId`（可為 null）、`dueDate`（`YYYY-MM-DD` 或 null）。建立者記為 `reporter`，初始 `status` 為 `open`，成功回應 201 與完整工單。

#### Scenario: 以預設值建立工單
- **WHEN** `member` 只帶 `projectId` 與 `title` 建立工單
- **THEN** 回應 201，`type` 為 `task`、`priority` 為 `medium`、`status` 為 `open`、`assignee` 為 null、`reporter.id` 為該成員

#### Scenario: 專案不存在
- **WHEN** `projectId` 指向不存在的專案
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`，`error.details` 指出 `projectId`

#### Scenario: 標題空白
- **WHEN** `title` 為只含空白的字串
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`

#### Scenario: 不允許由用戶端指定狀態或建立者
- **WHEN** 建立請求含 `status` 或 `reporterId` 欄位
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`

### Requirement: 工單類型與優先度
`type` SHALL 為 `task`（工單）或 `request`（申請單），預設 `task`；`priority` SHALL 為 `low`、`medium`、`high`、`urgent` 之一，預設 `medium`。其他值 MUST 回應 400。

#### Scenario: 建立申請單
- **WHEN** 以 `type: "request"`、`priority: "urgent"` 建立工單
- **THEN** 回應 201，回傳值保留這兩個欄位

#### Scenario: 不合法的優先度
- **WHEN** 以 `priority: "critical"` 建立工單
- **THEN** 回應 400

### Requirement: 負責人指派
`assigneeId` SHALL 為 null 或一位存在且角色不是 `viewer` 的使用者 ID；否則 MUST 回應 400 `VALIDATION_ERROR`。

#### Scenario: 指派給檢視者被拒
- **WHEN** 建立或更新工單時將 `assigneeId` 設為 `viewer` 使用者
- **THEN** 回應 400，`error.details` 指出 `assigneeId`

#### Scenario: 取消指派
- **WHEN** 有權使用者以 `{ assigneeId: null }` 更新工單
- **THEN** 回應 200，`assignee` 為 null

### Requirement: 工單狀態
`status` SHALL 為 `open`（待處理）、`in_progress`（處理中）、`done`（已完成）之一。系統 SHALL 允許具更新權限者透過 `PATCH /api/tickets/:id` 在三個值之間直接切換，不限轉換順序；其他值 MUST 回應 400。

#### Scenario: 直接將待處理改為已完成
- **WHEN** 有權使用者以 `{ status: "done" }` 更新狀態為 `open` 的工單
- **THEN** 回應 200，`status` 為 `done`

#### Scenario: 不合法的狀態
- **WHEN** 以 `{ status: "approved" }` 更新工單
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`

### Requirement: 檢視工單
系統 SHALL 提供 `GET /api/tickets/:id`，回應 200 與工單完整資料：`id`、`project { id, key, name }`、`title`、`description`、`type`、`priority`、`status`、`reporter { id, name }`、`assignee { id, name } | null`、`dueDate`、`commentCount`、`createdAt`、`updatedAt`。不存在或 ID 格式錯誤時 MUST 回應 404。

#### Scenario: 檢視工單詳情
- **WHEN** 已登入使用者檢視一張有 2 則評論的工單
- **THEN** 回應 200，含 `project.key`、`reporter.name`，`commentCount` 為 2

#### Scenario: 工單不存在
- **WHEN** 以不存在的 ID 呼叫 `GET /api/tickets/:id`
- **THEN** 回應 404，`error.code` 為 `NOT_FOUND`

### Requirement: 更新工單
系統 SHALL 提供 `PATCH /api/tickets/:id`，可部分更新 `title`、`description`、`type`、`priority`、`status`、`assigneeId`、`dueDate`，驗證規則同建立。`projectId` 與 `reporter` MUST 不可變更，請求含其他欄位時 MUST 回應 400；成功回應 200 並更新 `updatedAt`。

#### Scenario: 部分更新
- **WHEN** 有權使用者以 `{ priority: "high" }` 更新工單
- **THEN** 回應 200，僅 `priority` 與 `updatedAt` 改變，其餘欄位不變

#### Scenario: 嘗試移動到其他專案
- **WHEN** 更新請求含 `projectId`
- **THEN** 回應 400，工單仍屬原專案

### Requirement: 刪除工單
系統 SHALL 提供 `DELETE /api/tickets/:id`，成功回應 204，並 MUST 一併刪除該工單的所有評論。

#### Scenario: 刪除工單連帶刪除評論
- **WHEN** 有權使用者刪除一張含評論的工單
- **THEN** 回應 204，之後 `GET /api/tickets/:id` 回應 404

### Requirement: 工單多條件篩選
`GET /api/tickets` SHALL 支援篩選參數 `projectId`、`status`、`priority`、`type`、`assigneeId`、`reporterId`。`status`、`priority`、`type` MUST 接受以逗號分隔的多個值；同一參數內為 OR、不同參數之間為 AND。`assigneeId=none` MUST 篩選未指派工單；參數值不合法時 MUST 回應 400。

#### Scenario: 組合篩選
- **WHEN** 呼叫 `GET /api/tickets?projectId=<P>&status=open,in_progress&priority=high`
- **THEN** 每筆結果皆屬專案 P、狀態為 `open` 或 `in_progress`、優先度為 `high`

#### Scenario: 篩選未指派工單
- **WHEN** 呼叫 `GET /api/tickets?assigneeId=none`
- **THEN** 每筆結果的 `assignee` 皆為 null

#### Scenario: 不合法的篩選值
- **WHEN** 呼叫 `GET /api/tickets?status=unknown`
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`

### Requirement: 工單關鍵字搜尋
`GET /api/tickets` 的 `q` 參數 SHALL 去除前後空白後，對 `title` 與 `description` 做不分大小寫的部分字串比對（最長 100 字）；`q` 為空時視為未提供。搜尋 MUST 可與篩選條件同時使用，且輸入中的 `%`、`_` MUST 依字面比對而非萬用字元。

#### Scenario: 中文關鍵字搜尋
- **WHEN** 呼叫 `GET /api/tickets?q=登入`
- **THEN** 結果只包含標題或描述含「登入」的工單

#### Scenario: 英文搜尋不分大小寫
- **WHEN** 存在標題為「VPN 連線異常」的工單，呼叫 `GET /api/tickets?q=vpn`
- **THEN** 該工單出現在結果中

#### Scenario: 萬用字元依字面比對
- **WHEN** 呼叫 `GET /api/tickets?q=%25`（即 `%`）
- **THEN** 只回傳標題或描述實際含 `%` 字元的工單

### Requirement: 工單排序與分頁
`GET /api/tickets` SHALL 回應 `{ items, total, page, pageSize }`。`sort` 接受 `createdAt`、`updatedAt`、`priority`、`dueDate`，前綴 `-` 表示降冪，預設 `-updatedAt`；`priority` 依 low < medium < high < urgent 排序，`dueDate` 為空者排在最後。`page` 預設 1，`pageSize` 預設 20、範圍 1–100；超出範圍 MUST 回應 400。

#### Scenario: 預設排序
- **WHEN** 不帶 `sort` 呼叫 `GET /api/tickets`
- **THEN** `items` 依 `updatedAt` 由新到舊排列

#### Scenario: 依優先度降冪
- **WHEN** 呼叫 `GET /api/tickets?sort=-priority`
- **THEN** `urgent` 工單排在 `low` 工單之前

#### Scenario: 分頁與總數
- **WHEN** 共有 25 張符合條件的工單時呼叫 `GET /api/tickets?page=2&pageSize=10`
- **THEN** `items` 有 10 筆、`total` 為 25、`page` 為 2

#### Scenario: 分頁大小超出範圍
- **WHEN** 呼叫 `GET /api/tickets?pageSize=500`
- **THEN** 回應 400
