# ticket-comments Specification

## Purpose

讓使用者在工單上留下討論紀錄：提供評論的新增、依時間順序列出與刪除，評論隨工單刪除而移除，作為協作與後續審批意見的基礎。

## Requirements

### Requirement: 新增評論
系統 SHALL 提供 `POST /api/tickets/:id/comments`，接受 `{ body }`，`body` 去除前後空白後長度 1–5000。作者記為目前使用者，成功回應 201 `{ comment: { id, ticketId, body, author { id, name }, createdAt } }`。工單不存在時 MUST 回應 404。

#### Scenario: 成員新增評論
- **WHEN** `member` 對存在的工單送出 `{ body: "已確認問題，處理中" }`
- **THEN** 回應 201，`comment.author.id` 為該成員，`comment.body` 與送出內容相同

#### Scenario: 評論內容空白
- **WHEN** `body` 為空字串或只含空白
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`

#### Scenario: 對不存在的工單評論
- **WHEN** 有權使用者對不存在的工單 ID 新增評論
- **THEN** 回應 404，`error.code` 為 `NOT_FOUND`

#### Scenario: 檢視者新增評論被拒
- **WHEN** `viewer` 呼叫 `POST /api/tickets/:id/comments`
- **THEN** 回應 403，`error.code` 為 `FORBIDDEN`

### Requirement: 列出評論
系統 SHALL 提供 `GET /api/tickets/:id/comments`，回應 `{ items }`，依 `createdAt` 由舊到新排列，每筆含 `id`、`ticketId`、`body`、`author { id, name }`、`createdAt`。工單不存在時 MUST 回應 404；未登入 MUST 回應 401。

#### Scenario: 依時間順序列出
- **WHEN** 同一工單先後新增評論 A、B 後呼叫列表
- **THEN** `items` 順序為 A、B

#### Scenario: 評論內容以純文字保存
- **WHEN** 新增內容為 `<script>alert(1)</script>` 的評論後列出
- **THEN** `body` 原樣回傳為字串，前端以純文字顯示而不執行

#### Scenario: 未登入列出評論
- **WHEN** 未帶權杖呼叫 `GET /api/tickets/:id/comments`
- **THEN** 回應 401

### Requirement: 刪除評論
系統 SHALL 提供 `DELETE /api/comments/:id`，成功回應 204。授權依 access-control 的評論寫入權限；評論不存在時 MUST 回應 404。

#### Scenario: 作者刪除自己的評論
- **WHEN** `member` 刪除自己撰寫的評論
- **THEN** 回應 204，之後該評論不再出現在列表

#### Scenario: 刪除不存在的評論
- **WHEN** `admin` 刪除不存在的評論 ID
- **THEN** 回應 404

#### Scenario: 非作者刪除被拒
- **WHEN** `member` 刪除他人撰寫的評論
- **THEN** 回應 403，評論仍存在
