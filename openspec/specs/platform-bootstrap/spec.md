# platform-bootstrap Specification

## Purpose

確保系統可在本機與預覽環境一鍵啟動：自動完成資料庫初始化、結構遷移與冪等種子資料匯入，提供預設多角色測試帳號、健康檢查與統一的 API 錯誤格式。

## Requirements

### Requirement: 一鍵啟動
系統 SHALL 能以單一指令 `docker compose up` 從乾淨環境啟動資料庫與應用服務；應用服務 MUST 等待資料庫就緒後依序執行結構遷移、種子匯入，再於單一 HTTP 埠同時提供前端頁面與 `/api` 路徑。

#### Scenario: 乾淨環境啟動
- **WHEN** 在沒有既有資料卷的環境執行 `docker compose up`
- **THEN** 應用服務就緒後，`GET /api/health` 回應 200，且可用任一預設測試帳號登入

#### Scenario: 同一埠提供前端與 API
- **WHEN** 服務就緒後以瀏覽器開啟根路徑 `/` 與任一前端路由（例如 `/tickets`）
- **THEN** 皆回傳前端頁面，而 `/api/*` 路徑回傳 JSON

### Requirement: 自動結構遷移
應用服務啟動時 SHALL 自動套用尚未執行的資料庫遷移，已套用的遷移 MUST NOT 重複執行；遷移失敗時服務 MUST 以非零狀態結束而不提供服務。

#### Scenario: 重新啟動不重複遷移
- **WHEN** 已完成遷移的環境重新啟動應用服務
- **THEN** 啟動成功，遷移紀錄筆數不變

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

### Requirement: 預設測試帳號
種子資料 SHALL 建立以下帳號，密碼皆為 `demo1234`：`admin@example.com`（admin）、`manager@example.com`（manager）、`member@example.com`（member）、`member2@example.com`（member）、`viewer@example.com`（viewer），顯示名稱為繁體中文。

#### Scenario: 每個測試帳號皆可登入
- **WHEN** 依序以五個測試帳號與密碼 `demo1234` 登入
- **THEN** 皆回應 200，且 `user.role` 與上列角色一致

### Requirement: 健康檢查
系統 SHALL 提供不需認證的 `GET /api/health`：資料庫可連線時回應 200 `{ status: "ok", db: "ok" }`，資料庫無法連線時回應 503 `{ status: "error", db: "error" }`。

#### Scenario: 服務健康
- **WHEN** 資料庫正常時呼叫 `GET /api/health`
- **THEN** 回應 200，`status` 為 `ok`

#### Scenario: 資料庫中斷
- **WHEN** 資料庫無法連線時呼叫 `GET /api/health`
- **THEN** 回應 503，`db` 為 `error`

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

### Requirement: 工作階段簽章金鑰設定
系統 SHALL 從環境變數 `JWT_SECRET` 讀取權杖簽章金鑰（長度至少 32 字元）；未設定時 MUST 於啟動時產生隨機金鑰並記錄警告，此時服務重啟後既有工作階段失效。倉庫內 MUST NOT 提交任何固定的簽章金鑰值。

#### Scenario: 未設定金鑰時仍可啟動
- **WHEN** 未設定 `JWT_SECRET` 啟動服務
- **THEN** 服務正常啟動並記錄警告，登入可正常運作

#### Scenario: 重啟後舊工作階段失效
- **WHEN** 未設定 `JWT_SECRET` 的服務重啟後，使用重啟前取得的權杖呼叫 `GET /api/auth/me`
- **THEN** 回應 401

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
