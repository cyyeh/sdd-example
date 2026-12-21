# project-management Specification

## Purpose

管理專案作為工單的歸屬容器：提供專案的建立、列表搜尋、檢視、更新與刪除，並以唯一專案代碼識別專案，刪除時一併移除其下工單與評論。

## Requirements

### Requirement: 建立專案
系統 SHALL 提供 `POST /api/projects`，接受 `key`、`name`、`description`（選填）。`key` 先去除空白並轉為大寫，MUST 符合 `^[A-Z][A-Z0-9]{1,9}$`；`name` 去除前後空白後長度 1–100；`description` 最長 2000、預設空字串。建立者記為 `owner`，成功回應 201 與完整專案。

#### Scenario: 建立成功並正規化代碼
- **WHEN** `admin` 以 `{ key: "ops", name: "維運專案" }` 建立專案
- **THEN** 回應 201，`project.key` 為 `OPS`、`project.owner.id` 為該管理員、`project.description` 為空字串

#### Scenario: 專案代碼重複
- **WHEN** 以已存在的代碼（不分大小寫）建立專案
- **THEN** 回應 409，`error.code` 為 `CONFLICT`

#### Scenario: 欄位不合法
- **WHEN** `key` 為 `1AB` 或 `name` 為空白字串
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`，`error.details` 指出錯誤欄位

#### Scenario: 無權角色建立被拒
- **WHEN** `member` 或 `viewer` 呼叫 `POST /api/projects`
- **THEN** 回應 403

### Requirement: 專案列表與搜尋
系統 SHALL 提供 `GET /api/projects`，回應 `{ items, total, page, pageSize }`，每筆含 `id`、`key`、`name`、`description`、`owner`、`ticketCount`、`createdAt`、`updatedAt`，依 `key` 升冪排序。選填 `q` MUST 對 `key` 與 `name` 做不分大小寫的部分比對；分頁規則與工單列表相同。

#### Scenario: 關鍵字搜尋專案
- **WHEN** 呼叫 `GET /api/projects?q=維運`
- **THEN** `items` 只包含 `name` 或 `key` 含「維運」的專案

#### Scenario: 列表包含工單數
- **WHEN** 某專案底下有 3 張工單時呼叫 `GET /api/projects`
- **THEN** 該專案的 `ticketCount` 為 3

#### Scenario: 未登入列表被拒
- **WHEN** 未帶權杖呼叫 `GET /api/projects`
- **THEN** 回應 401

### Requirement: 檢視專案
系統 SHALL 提供 `GET /api/projects/:id`，回應 200 與專案完整資料（同列表欄位）。專案不存在或 `:id` 不是合法 UUID 時 MUST 回應 404 `NOT_FOUND`。

#### Scenario: 檢視存在的專案
- **WHEN** 已登入使用者呼叫 `GET /api/projects/:id`
- **THEN** 回應 200，包含 `owner.id` 與 `owner.name`

#### Scenario: 專案不存在
- **WHEN** 以不存在或格式錯誤的 ID 呼叫
- **THEN** 回應 404，`error.code` 為 `NOT_FOUND`

### Requirement: 更新專案
系統 SHALL 提供 `PATCH /api/projects/:id`，僅可部分更新 `name` 與 `description`（驗證規則同建立）；`key` 與 `owner` 建立後 MUST 不可變更，請求含其他欄位時 MUST 回應 400。成功回應 200 並更新 `updatedAt`。

#### Scenario: 更新名稱
- **WHEN** `manager` 以 `{ name: "新名稱" }` 更新專案
- **THEN** 回應 200，`name` 為「新名稱」，`updatedAt` 晚於更新前

#### Scenario: 嘗試修改代碼
- **WHEN** `admin` 以 `{ key: "NEW" }` 更新專案
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`，代碼不變

#### Scenario: 檢視者更新被拒
- **WHEN** `viewer` 呼叫 `PATCH /api/projects/:id`
- **THEN** 回應 403

### Requirement: 刪除專案
系統 SHALL 提供 `DELETE /api/projects/:id`，成功回應 204，並 MUST 一併刪除該專案下所有工單及其評論。

#### Scenario: 刪除專案連帶刪除工單與評論
- **WHEN** `admin` 刪除含工單與評論的專案
- **THEN** 回應 204，之後 `GET /api/projects/:id` 回應 404，該專案原有工單的 `GET /api/tickets/:id` 皆回應 404

#### Scenario: 主管刪除被拒
- **WHEN** `manager` 呼叫 `DELETE /api/projects/:id`
- **THEN** 回應 403，專案與其工單仍存在
