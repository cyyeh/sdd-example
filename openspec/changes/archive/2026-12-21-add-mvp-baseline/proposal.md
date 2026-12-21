# Proposal

## Why

`sdd-example` 目前是空白倉庫，後續兩輪增量演進（Change 2 審批／稽核、Change 3 通知／儀表板）都需要一個可運作、可測試、且已寫入 `openspec/specs/` 的 MVP 基線作為 brownfield 起點。本變更一次建立專案骨架、認證與四角色 RBAC、專案與工單核心工作流，並讓 Docker Compose 一鍵啟動即可操作。

## What Changes

- 建立 TypeScript monorepo：共用型別／驗證 schema 與權限矩陣、Node.js API 後端、React + Vite 繁體中文響應式前端。
- 本機帳號密碼登入、簽章權杖（JWT）存於 HttpOnly Cookie 的工作階段、登出與「目前使用者」查詢；不接外部 OAuth/SSO。
- 四種預設角色 `admin`（系統管理員）、`manager`（審批者／主管）、`member`（一般成員）、`viewer`（檢視者）的 RBAC，含「本人資源」擁有權規則，前後端共用同一份權限矩陣。
- 專案 CRUD（含唯一專案代碼）。
- 工單／申請單 CRUD（類型、優先度、簡易狀態、負責人、到期日）。
- 工單評論：新增、列表、刪除。
- 工單多條件篩選（專案、狀態、優先度、類型、負責人、建立者）、關鍵字搜尋、排序與分頁。
- PostgreSQL schema 與 migration、冪等種子資料（多角色測試帳號、範例專案／工單／評論）。
- `Dockerfile` 與 `compose.yaml`：啟動時自動等待資料庫、執行 migration 與 seed 後提供服務。
- 自動化測試：後端單元測試、API 整合測試（含 RBAC 角色 × 端點矩陣）、前端關鍵流程測試。

### Out of Scope

- 多階段審批狀態機（Draft → Submitted → In Review → Approved/Rejected → In Progress → Done）、退回機制 → **Change 2**。本輪工單狀態僅為 `open`／`in_progress`／`done` 三值且可自由切換，Change 2 將以 MODIFIED delta 取代。
- 操作稽核日誌（Audit Log）→ **Change 2**。
- 站內模擬通知與通知紀錄 → **Change 3**。
- 統計儀表板 → **Change 3**。
- 使用者管理介面（新增帳號、變更角色）、自助註冊、忘記密碼、權杖撤銷清單、登入速率限制 → 未排入本專案三輪範圍，必要時另提 Change。
- 專案層級成員資格（per-project membership）：本輪角色為全域角色。
- 真實 Email／簡訊／金流、外部 OAuth/SSO、雲端部署、壓力測試（專案非目標）。

## Capabilities

### New Capabilities

- `user-auth`: 本機帳密登入、工作階段權杖簽發與驗證、登出、目前使用者查詢、密碼雜湊儲存。
- `access-control`: 四種預設角色、角色 × 動作權限矩陣、本人資源擁有權規則、401／403 錯誤語意。
- `project-management`: 專案的建立、列表搜尋、檢視、更新、刪除與專案代碼唯一性。
- `ticket-management`: 工單／申請單的建立、檢視、更新、刪除，欄位驗證，以及多條件篩選、關鍵字搜尋、排序與分頁。
- `ticket-comments`: 工單評論的新增、依時間列出與刪除。
- `platform-bootstrap`: 一鍵啟動、自動 migration、冪等種子資料與預設測試帳號、健康檢查、統一錯誤格式。
- `web-ui`: 繁體中文介面、桌面與行動響應式版面、依角色顯示可用操作、登入保護路由與關鍵操作流程。

### Modified Capabilities

（無：本變更為初始基線，`openspec/specs/` 尚無既有規格。）

## Impact

- **新增程式碼**：`packages/shared`、`apps/api`、`apps/web`、根目錄 `package.json`（npm workspaces）、`tsconfig.base.json`、`Dockerfile`、`compose.yaml`。
- **API**：新增 `/api/health`、`/api/auth/*`、`/api/users`、`/api/projects/*`、`/api/tickets/*`、`/api/comments/:id`（契約見 design.md）。
- **資料庫**：新增 `users`、`projects`、`tickets`、`ticket_comments` 四張表與第一版 migration。
- **相依套件**：Fastify 5、Drizzle ORM／drizzle-kit、pg、PGlite（測試）、Zod 4、React、Vite、Vitest、Testing Library、MSW。
- **後續變更**：Change 2 將以 `ticket-management` 的 MODIFIED delta 變更工單狀態模型，並新增審批與稽核能力；本輪 schema 與權限矩陣設計須保留此擴充點（見 design.md）。
