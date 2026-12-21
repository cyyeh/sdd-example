# Proposal

## Why

Change 1 的工單狀態只有 `open`／`in_progress`／`done` 三值，有更新權限的人可以任意切換，沒有送審、核准、駁回，也沒有人留下操作紀錄，「工單與審批 SaaS」的治理需求因此無法落實。本變更在既有主規格上，以 delta 加入嚴格的多階段審批狀態機、附原因的退回重送機制與完整的操作稽核日誌，作為 Change 3 通知與儀表板的事件與資料來源。

## What Changes

- **BREAKING** 工單狀態由三值改為七值：`draft`（草稿）→ `submitted`（已送審）→ `in_review`（審核中）→ `approved`（已核准）／`rejected`（已駁回）→ `in_progress`（處理中）→ `done`（已完成）。新工單初始為 `draft`。
- **BREAKING** `PATCH /api/tickets/:id` 不再接受 `status`，狀態只能透過審批轉換端點 `POST /api/tickets/:id/transitions/:action` 變更。轉換動作共七個：`submit`、`start_review`、`approve`、`reject`、`return`、`start_work`、`complete`。未列在轉換矩陣中的轉換一律回 409 `INVALID_TRANSITION`。
- 退回重送：審批者可對 `submitted`、`in_review` 的工單執行 `return`（退回補件），必須填寫原因。工單回到可編輯的 `draft`，原建立者修改後可再次 `submit`，每一次轉換都保留在歷程中。`reject`（駁回）同樣必須填寫原因，駁回後為終止狀態。
- 狀態與欄位鎖定：工單送審後內容即鎖定。`draft` 可修改全部欄位；`approved`、`in_progress` 只能修改負責人、優先度、到期日；其餘狀態不可修改，違反時回 409 `TICKET_LOCKED`。`member` 只能刪除仍為 `draft` 的自建工單。
- 四角色 RBAC 擴充：權限矩陣新增 `ticket:submit`、`ticket:review`、`ticket:work`、`audit:read` 四個動作，並加入職責分離規則：審批者不得審核自己建立的工單。共用層與後端都強制執行這些規則。
- 審批歷程：新增 `GET /api/tickets/:id/transitions`，依時間列出每次轉換的操作者、角色、前後狀態、原因與時間。
- 操作稽核日誌：新增 `audit_logs` 資料表與 migration。登入成功與失敗、登出、專案與工單的建立／更新／刪除、評論新增與刪除、審批狀態轉換，都會和資料變更在同一交易內寫入稽核紀錄，內容包含操作者、角色、對象、動作、前後狀態或原因、欄位差異與時間戳。稽核紀錄只能新增，不提供修改或刪除 API。
- 稽核查詢：新增 `GET /api/audit-logs`，可依操作者、動作、對象類型與 ID、專案、時間區間、關鍵字篩選並分頁，僅限 `admin`、`manager` 查詢。
- 資料遷移：新增 migration 置換 `tickets_status_check`，既有 `open` 轉為 `draft`，`in_progress`、`done` 維持原值。
- 冪等種子資料擴充：每種狀態至少一張工單，並附上退回後重送、駁回、從草稿到完成的完整歷程與對應稽核範例。
- 前端：
  - 工單詳情頁依角色與當前狀態顯示審批操作按鈕。
  - 新增原因輸入對話框，退回與駁回時原因為必填。
  - 新增審批歷程時間軸，退回後在草稿上方顯示退回原因提示。
  - 編輯表單移除狀態欄位，並依狀態鎖定欄位。
  - 狀態篩選與標籤改為七種狀態。
  - 新增 `/audit-logs` 稽核日誌頁，可篩選且狀態同步至網址，只對 `admin`、`manager` 顯示。
  - 全部維持繁體中文，並支援桌機與行動版面。
- 自動化測試：
  - 狀態機與權限的單元測試，涵蓋完整轉換矩陣 × 四角色。
  - 審批、退回、鎖定、稽核的 API 整合測試。
  - 審批操作、退回原因、時間軸、稽核頁的前端關鍵流程測試。
  - Change 1 既有測試依新狀態模型更新後須全數通過。

### Out of Scope

- 站內模擬通知（送審、核准、駁回、退回時通知相關人員）與通知紀錄 → **Change 3**。本輪只提供轉換事件點與稽核資料，供 Change 3 接上。
- 統計儀表板（各狀態工單數、審批時效、稽核活動量）→ **Change 3**。
- 送審者自行撤回（`submitted → draft` 由建立者發起）、駁回後重新開啟、多層級或依金額分流的審批鏈、指定特定審批人、per-project 審批者 → 未排入本專案三輪範圍。
- 稽核紀錄匯出（CSV）、保存期限與自動清除、資料庫層級防竄改（觸發器或雜湊鏈）→ 未排入本專案三輪範圍。
- 讀取操作（GET）的稽核 → 不記錄，避免產生大量雜訊。
- 使用者管理介面與角色變更 → 未排入本專案三輪範圍（沿用 Change 1）。
- 真實 Email／簡訊、外部 OAuth/SSO、雲端部署、壓力測試 → 專案非目標。

## Capabilities

### New Capabilities

- `ticket-workflow`：工單審批狀態機，包含七種狀態、轉換矩陣、轉換端點、退回與駁回原因、職責分離、狀態欄位鎖定、審批歷程查詢，以及既有狀態資料的遷移。
- `audit-log`：操作稽核日誌，負責記錄事件的範圍、紀錄內容、同交易寫入、只能新增的保證，以及具權限控管的查詢與篩選 API。

### Modified Capabilities

- `ticket-management`：建立工單的初始狀態改為 `draft`；REMOVED「工單狀態」（三值自由切換），改為 ADDED「狀態僅能經由審批轉換變更」；更新工單不再接受 `status`，且受狀態鎖定約束；刪除工單加入狀態限制；篩選情境改用新狀態值。
- `access-control`：新增「審批操作權限」，包含 `ticket:submit`、`ticket:review`、`ticket:work` 與職責分離；授權檢查順序在最後加上狀態規則（409）；單一權限矩陣來源擴及轉換規則。`audit:read` 的權限規則由 `audit-log` 規格定義。
- `platform-bootstrap`：統一錯誤格式新增 `INVALID_TRANSITION`、`TICKET_LOCKED`（409）；冪等種子資料加入多階段審批與稽核範例。
- `web-ui`：狀態中文標籤改為七種；依角色顯示操作改為同時考慮狀態；工單表單移除狀態欄位，並依狀態鎖定欄位；工單詳情加入審批操作、原因對話框與歷程時間軸；新增稽核日誌頁面。

## Impact

- **共用層 `packages/shared`**：
  - `enums.ts`：狀態、轉換動作、稽核動作與對象類型，以及各自的繁中標籤。
  - `permissions.ts`：矩陣由 12 個動作擴充為 16 個。
  - 新增 `workflow.ts`：轉換矩陣、可編輯欄位、可執行轉換判斷。
  - `schemas/`：ticket、transition、audit。
  - `common.ts`：新增錯誤碼。
- **後端 `apps/api`**：
  - 新增 migration `0001_*`。
  - `schema.ts` 新增 `ticket_transitions`、`audit_logs`。
  - 新增 `services/workflow.ts`、`services/audit.ts`，並在既有 auth、projects、tickets、comments 寫入流程中寫入稽核紀錄。
  - 新增路由 `transitions`、`audit-logs`。
  - 更新 seed。
- **API**：
  - 新增 `POST /api/tickets/:id/transitions/:action`、`GET /api/tickets/:id/transitions`、`GET /api/audit-logs`。
  - **BREAKING**：`PATCH /api/tickets/:id` 移除 `status`；`GET /api/tickets?status=` 的合法值改為七種新狀態。
- **前端 `apps/web`**：
  - 工單詳情新增審批面板、原因對話框與時間軸。
  - 工單表單與列表更新為新狀態模型。
  - 新增稽核日誌頁與導覽項目。
- **測試**：
  - 新增 workflow、audit 單元與整合測試，以及前端審批與稽核流程測試。
  - 更新 `rbac-matrix.test.ts` 與既有使用 `open` 狀態的測試。
- **後續變更**：Change 3 可在 `transitionTicket` 與 `recordAudit` 的同一交易內產生站內通知，儀表板則以 `tickets.status`、`ticket_transitions` 與 `audit_logs` 作為統計來源。介接點見 design.md D11。
