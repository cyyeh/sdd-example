# Tasks

> 負責人標記：〔BE〕Backend_Dev、〔FE〕Frontend_Dev、〔RV〕Reviewer。規格見 `specs/`，做法見 `design.md`（以 D1–D12 引用）。安裝依賴一律 `npm ci --include=dev` 或 `npm install --include=dev`（環境預設 `NODE_ENV=production`）。

## 1. Monorepo 骨架與工具鏈〔BE〕

- [x] 1.1 依 D1 建立 `packages/shared`、`apps/api`、`apps/web` 三個 workspace 與 `tsconfig.base.json`（strict、ESM），保留根 `package.json` 既有的 `@fission-ai/openspec` 與 `spec:*` 腳本；驗證 `npm install --include=dev` 成功且 `npm ls --workspaces` 列出三個套件
- [x] 1.2 加入根腳本 `build`、`typecheck`、`test`、`test:unit`、`test:integration`、`test:web`、`dev`，並設定 Vitest／Vite 對 `@sdd/shared` 的 src alias；驗證 `npm run typecheck` 與 `npm run build` 在空實作下通過
- [x] 1.3 新增 `.dockerignore`（排除 `node_modules`、`dist`、`.git`、`openspec`），驗證 `git status` 不出現建置產物

## 2. 共用套件 @sdd/shared〔BE〕

- [x] 2.1 實作 `enums.ts`：角色、工單狀態（`open`/`in_progress`/`done`）、優先度、類型及其繁中標籤；驗證單元測試斷言每個值都有中文標籤
- [x] 2.2 實作 `permissions.ts`（D6 矩陣、`hasRolePermission`、`can`）；驗證單元測試以表格逐一斷言 4 角色 × 12 動作，以及 member 對 reporter／assignee／他人工單、作者／非作者評論的 `can()` 結果
- [x] 2.3 實作 `schemas/`（auth、user、project、ticket、comment、common 錯誤與分頁），寫入 body 使用 `z.strictObject`，訊息為繁中；驗證單元測試涵蓋專案代碼正規化與格式、標題 trim、未知欄位拒絕、逗號多值解析、`assigneeId=none`、`pageSize` 範圍、`q` 長度

## 3. 資料庫 schema、migration 與種子〔BE〕

- [x] 3.1 依 D4 撰寫 `apps/api/src/db/schema.ts`（含具名 CHECK 約束、FK 刪除行為、索引），以 `drizzle-kit generate` 產生 `apps/api/drizzle/0000_*.sql` 並提交；驗證 SQL 檔含 `tickets_status_check` 與各 `ON DELETE` 子句
- [x] 3.2 實作 `db/client.ts`（`pg` Pool）、`db/migrate.ts`（node-postgres 與 PGlite 兩種 migrator）與測試輔助 `test/helpers/db.ts`（建立 PGlite + migrate + seed）；驗證整合測試「重複執行 migrate 後遷移紀錄筆數不變」通過
- [x] 3.3 依 D10 實作 `seed-data.ts`（固定 UUID）與 `seed.ts`（`onConflictDoNothing`）；驗證整合測試：連續 seed 兩次筆數不變、修改種子工單標題後再 seed 不被覆寫、資料庫中密碼雜湊不等於明文且兩帳號雜湊不同、角色 CHECK 拒絕 `superuser`

## 4. API 核心：app 工廠、錯誤處理、健康檢查、認證〔BE〕

- [x] 4.1 實作 `buildApp({ db, config })`、`config.ts`（含 `JWT_SECRET` 未設定時隨機產生並警告）與 `plugins/errors.ts`（統一錯誤格式、Zod／content-type 錯誤 → 400、未知 `/api/*` → 404、500 不洩漏堆疊、logger redact）；驗證 platform-bootstrap「統一錯誤格式」三個 scenario 的整合測試通過
- [x] 4.2 實作 `GET /api/health`（`SELECT 1`，失敗回 503）；驗證整合測試覆蓋 200 與注入失敗 db 時的 503
- [x] 4.3 實作 `lib/password.ts`（scrypt）與 `lib/token.ts`（jose HS256、8h）；驗證單元測試：雜湊驗證成功／失敗、權杖竄改與過期（以注入時間模擬）被拒
- [x] 4.4 實作 `plugins/auth.ts` 的 `authenticate`（Bearer → Cookie、每次重查使用者）與 `POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me`、`GET /api/users`；驗證 user-auth spec 全部 scenario 的整合測試通過（含 Cookie 屬性、帳號不存在與密碼錯誤回應相同、角色變更立即生效、使用者刪除後 401、未設定金鑰重啟後舊權杖 401）

## 5. 授權 hook 與專案 API〔BE〕

- [x] 5.1 實作 `authorize(action, loader?)` preValidation hook，落實 D6 檢查順序（角色 403 → 非 UUID／不存在 404 → 擁有權 403 → schema 400）；驗證 access-control「授權檢查順序」三個 scenario 的整合測試通過
- [x] 5.2 實作 `services/projects.ts` 與 `/api/projects` 五個端點（含 `ticketCount`、`q` 搜尋、分頁、代碼重複 409、刪除連帶工單／評論）；驗證 project-management spec 全部 scenario 的整合測試通過

## 6. 工單 API〔BE〕

- [x] 6.1 實作 `services/tickets.ts` 與 `POST/GET/PATCH/DELETE /api/tickets[/:id]`（預設值、strict 欄位、專案與負責人參照檢查回 400、`projectId`／`reporter` 不可變、`updated_at = clock_timestamp()`、`commentCount`）；驗證 ticket-management 建立／類型優先度／負責人／狀態／檢視／更新／刪除 scenario 的整合測試通過
- [x] 6.2 實作 `GET /api/tickets` 篩選（逗號多值、`assigneeId=none`）、關鍵字（ILIKE + 跳脫 `% _ \`）、排序（priority CASE、dueDate NULLS LAST、穩定次序）與分頁；驗證篩選、搜尋（中文、大小寫、`%` 字面）、排序、分頁 scenario 的整合測試與 `lib/like.ts` 單元測試通過

## 7. 評論 API〔BE〕

- [x] 7.1 實作 `services/comments.ts` 與 `GET/POST /api/tickets/:id/comments`、`DELETE /api/comments/:id`；驗證 ticket-comments spec 全部 scenario 的整合測試通過（含時間排序、HTML 字串原樣保存、作者／管理員刪除規則）

## 8. RBAC 矩陣整合測試〔BE〕

- [x] 8.1 新增 `test/integration/rbac-matrix.test.ts`，以 `it.each` 對 admin、manager、member、member2、viewer 與未登入 × 全部寫入端點（含擁有權情境）斷言狀態碼，且被拒請求前後資料筆數不變；驗證 access-control spec 全部 scenario 皆被覆蓋並通過

## 9. 容器化與一鍵啟動〔BE〕

- [x] 9.1 實作 `main.ts`（連線重試 → migrate → seed → listen）與 `plugins/spa.ts`（`@fastify/static` + SPA fallback，`/api/*` 保持 JSON 404）；驗證整合測試：`GET /tickets` 回傳 HTML、`GET /api/nope` 回 JSON 404
- [x] 9.2 依 D9 撰寫多階段 `Dockerfile` 與 `compose.yaml`（db 不發布埠、healthcheck、`depends_on: service_healthy`、app 對外 3000）；驗證 `docker compose up -d --build` 後 `curl /api/health` 為 200、五個測試帳號皆可登入，`docker compose restart app` 後仍正常（不重複遷移、不重複種子），最後 `docker compose down -v`

## 10. 前端 @sdd/web〔FE〕

- [x] 10.1 建立 Vite + React 19 + TypeScript 專案、`index.html` 的 `lang="zh-Hant-TW"`、React Router 路由（D8）、TanStack Query、`api/client.ts`（401 → 導向登入並帶 `redirect`）、Vitest + jsdom + Testing Library + MSW 測試環境；驗證 `npm run test:web` 可執行範例測試、`npm run build -w @sdd/web` 成功
- [x] 10.2 實作 `AuthContext`（啟動呼叫 `/api/auth/me`）、`RequireAuth`、登入頁（錯誤提示、五個測試帳號快速填入）、頁首使用者名稱與角色標籤、登出；驗證前端測試：登入成功導向、錯誤密碼顯示「帳號或密碼錯誤」、未登入造訪 `/tickets?status=open` 登入後回跳、點擊測試帳號自動填入
- [x] 10.3 實作響應式版面（≥768px 側欄、<768px 收合選單、列表表格↔卡片、觸控目標 ≥44px）與共用元件（狀態／優先度徽章、確認對話框、空狀態、Toast）；驗證於預覽以 375px 與 1280px 檢查無水平捲動，並以前端測試斷言確認對話框取消時不呼叫 API
- [x] 10.4 實作專案列表／搜尋、建立／編輯表單（代碼重複顯示「專案代碼已存在」）、專案詳情（該專案工單＋預選專案的新增工單）、admin 才顯示刪除；驗證前端測試覆蓋 web-ui「專案管理頁面」與「管理員看到刪除專案」scenario
- [x] 10.5 實作工單列表（篩選／複選、關鍵字 300ms debounce、排序、分頁，全部同步 `useSearchParams`，空狀態與清除篩選）；驗證前端測試：選擇「處理中」＋「高」後網址含 `status=in_progress&priority=high`、以含條件網址載入時控制項還原
- [x] 10.6 實作工單新增／編輯表單（共用 Zod schema、繁中欄位錯誤、負責人排除 viewer、成功後導向詳情並提示「工單已建立」）與工單詳情（評論串純文字＋保留換行、新增／刪除評論、依權限顯示編輯／刪除）；驗證前端測試：清空標題顯示「請輸入標題」且不呼叫 API、建立成功導向、viewer 看不到寫入操作、member 看不到他人工單的編輯／刪除、新增評論後即時出現

## 11. 文件〔BE〕

- [x] 11.1 撰寫 `README.md` 基本段落：一鍵啟動（`docker compose up --build`、網址 `http://localhost:3000`）、五個測試帳號與角色、開發與測試指令（含 `--include=dev` 注意事項）、目錄結構、OpenSpec 位置；驗證文件中的指令逐一可執行（完整 SDD 操作導覽由後續驗收執行緒補齊）

## 12. 整合驗證〔RV〕

- [x] 12.1 於乾淨 clone 執行 `npm ci --include=dev && npm run typecheck && npm run build && npm test`，確認後端單元、API 整合、前端測試全數通過並記錄測試數量
- [x] 12.2 執行 9.2 的 compose 煙霧流程，並於預覽以五個帳號各走一次關鍵流程（登入 → 篩選工單 → 建立／編輯／評論 → 權限受限操作被隱藏或回 403）
- [x] 12.3 逐一對照 `specs/` 每個 scenario 與測試名稱，確認無遺漏；執行 `npx openspec validate add-mvp-baseline --strict` 通過

## Workflow follow-up

- Reviewer 確認 12.x 全數通過後，由 Architect 執行 `npx openspec archive add-mvp-baseline -y`，建立 `openspec/specs/` 主規格並移至 `openspec/changes/archive/`。
- 歸檔後執行 `npx openspec validate --all --strict` 與 `npx openspec validate --archived`，確認主規格與歸檔紀錄有效。
- 通知「多階段審批與稽核日誌演進（Change 2）」執行緒據主規格展開。
