# Design

## Context

- 空白倉庫起步（動機見 proposal.md「Why」）；需求契約見本變更 `specs/` 下 7 個 capability。
- 執行環境：Node.js 22、npm 10（`pnpm` 未安裝）、Docker Compose v2。**注意：代理環境預設 `NODE_ENV=production`，`npm install`／`npm ci` 必須加 `--include=dev`，否則 devDependencies 不會安裝。**
- 預覽環境以 `compose.yaml` 啟動，需單一對外 HTTP 埠即可操作全部功能。
- 本設計同時是 Change 2（審批狀態機、稽核日誌）與 Change 3（通知、儀表板）的基準，必須預留擴充點但不預先實作。

## Goals / Non-Goals

**Goals:**
- 前後端共用一份 Zod schema、列舉值、中文標籤與權限矩陣，避免規則分歧。
- 所有寫入在伺服器端授權，順序固定（401 → 角色 403 → 404 → 擁有權 403 → 400）。
- API 整合測試不依賴 Docker 即可執行，且與正式環境使用同一套 SQL migration。
- `docker compose up` 一鍵完成 migration、seed 並提供前端與 API。

**Non-Goals:**
- 不做權杖撤銷清單、refresh token、登入速率限制（以 8 小時短效權杖與登出清 Cookie 為限）。
- 不做全文檢索索引（`ILIKE` 對種子規模足夠）。
- 不做 E2E 瀏覽器測試（Playwright）；前端以元件層關鍵流程測試覆蓋，響應式版面於預覽人工驗收。
- 不做 i18n 框架；繁中文字集中於共用標籤與前端常數。

## Decisions

### D1. Monorepo：npm workspaces，三個套件

```
sdd-example/
├── package.json              # workspaces: ["packages/*", "apps/*"]；根腳本
├── package-lock.json
├── tsconfig.base.json        # strict、ES2022、ESM
├── Dockerfile  compose.yaml  .dockerignore
├── packages/shared/          # @sdd/shared
│   └── src/
│       ├── enums.ts          # ROLES / TICKET_STATUSES / TICKET_PRIORITIES / TICKET_TYPES + *_LABELS（繁中）
│       ├── permissions.ts    # ACTIONS、PERMISSION_MATRIX、hasRolePermission()、can()
│       ├── schemas/          # common.ts（錯誤、分頁）、auth.ts、user.ts、project.ts、ticket.ts、comment.ts
│       └── index.ts
├── apps/api/                 # @sdd/api
│   ├── drizzle/              # drizzle-kit 產生的 SQL migration（提交進版控，唯一 schema 來源）
│   ├── drizzle.config.ts
│   ├── src/
│   │   ├── app.ts            # buildApp({ db, config })：測試與正式共用的工廠
│   │   ├── main.ts           # 進入點：connect → migrate → seed → listen
│   │   ├── config.ts         # 讀取環境變數
│   │   ├── db/               # schema.ts、client.ts、migrate.ts、seed.ts、seed-data.ts
│   │   ├── plugins/          # errors.ts、auth.ts（authenticate / authorize hooks）、spa.ts
│   │   ├── services/         # projects.ts、tickets.ts、comments.ts（寫入皆在單一交易內）
│   │   ├── routes/           # health、auth、users、projects、tickets、comments
│   │   └── lib/              # password.ts、token.ts、like.ts（LIKE 跳脫）
│   └── test/{unit,integration,helpers}/
└── apps/web/                 # @sdd/web
    ├── index.html            # <html lang="zh-Hant-TW">
    ├── src/                  # main.tsx、App.tsx、api/、auth/、layout/、pages/、components/、styles/
    └── test/                 # *.test.tsx、msw/handlers.ts
```

- **模組格式**：全部 ESM（`"type": "module"`）。shared 與 api 使用 `module/moduleResolution: NodeNext`（相對 import 需帶 `.js`），web 使用 `Bundler`。
- **shared 消費方式**：shared 以 `tsc` 輸出 `dist/`（含 `.d.ts`），`package.json` 的 `exports` 指向 `dist`；根 `npm run build` 依 workspaces 宣告順序先建 shared 再建 apps。Vitest 與 Vite 以 alias 直接指向 `packages/shared/src`，開發與測試不需先 build。
- *替代方案*：pnpm / Turborepo（環境未安裝、預覽要求 package-lock.json，不採用）；Nx（過重）。

### D2. 後端：Fastify 5 + `@fastify/type-provider-zod`

- 套件：`fastify@^5`、`@fastify/type-provider-zod`（需 `zod >= 4.2`）、`@fastify/cookie`、`@fastify/static`、`jose`（HS256 簽章）。
- 路由 body／query 以 shared 的 Zod schema 驗證；寫入 body 一律 `z.strictObject`（未知欄位 → 400）。
- 測試以 `app.inject()` 直接呼叫，不需開埠、不需 supertest。
- *替代方案*：Express（型別與 schema 整合需自行拼接）、Hono（Node 生態 plugin 較少）、NestJS（對本規模過重）。

### D3. ORM：Drizzle ORM + drizzle-kit；正式 `pg`、測試 PGlite

- `drizzle-kit generate` 由 `src/db/schema.ts` 產生 SQL 至 `apps/api/drizzle/`；執行期以 `drizzle-orm/node-postgres/migrator` 的 `migrate()` 套用，Drizzle 以 `__drizzle_migrations` 記錄已套用版本（滿足「不重複遷移」）。
- `buildApp` 接受型別為 `PgDatabase` 基底的 `db`，正式注入 `drizzle(pg.Pool)`，整合測試注入 `drizzle(new PGlite())` 並以 `drizzle-orm/pglite/migrator` 套用**同一個** `drizzle/` 資料夾。
- 可選：設定 `TEST_DATABASE_URL` 時整合測試改連真實 PostgreSQL（驗收執行緒可用）。
- *替代方案*：Prisma（需 query engine 二進位、Docker 映像大、PGlite 支援不完整）；Kysely（無內建 migration 產生器）。

### D4. 資料庫 Schema（PostgreSQL 17）

所有主鍵為 `uuid DEFAULT gen_random_uuid()`；時間欄位為 `timestamptz NOT NULL DEFAULT now()`；更新時 `updated_at = clock_timestamp()`。列舉值以 `varchar` + **具名 CHECK 約束**表達（不用 PG enum，便於 Change 2 置換狀態集合）。

| 資料表 | 欄位 | 約束／索引 |
|---|---|---|
| `users` | `id`、`email varchar(254)`（存小寫）、`name varchar(100)`、`password_hash text`、`role varchar(16)`、`created_at`、`updated_at` | `UNIQUE(email)`；`users_role_check: role IN ('admin','manager','member','viewer')` |
| `projects` | `id`、`key varchar(10)`（存大寫）、`name varchar(100)`、`description text DEFAULT ''`、`owner_id uuid`、`created_at`、`updated_at` | `UNIQUE(key)`；`owner_id → users(id) ON DELETE RESTRICT` |
| `tickets` | `id`、`project_id uuid`、`title varchar(200)`、`description text DEFAULT ''`、`type varchar(16) DEFAULT 'task'`、`priority varchar(16) DEFAULT 'medium'`、`status varchar(32) DEFAULT 'open'`、`reporter_id uuid`、`assignee_id uuid NULL`、`due_date date NULL`、`created_at`、`updated_at` | `project_id → projects ON DELETE CASCADE`；`reporter_id → users ON DELETE RESTRICT`；`assignee_id → users ON DELETE SET NULL`；`tickets_type_check`、`tickets_priority_check`、`tickets_status_check: status IN ('open','in_progress','done')`；索引 `(project_id)`、`(status)`、`(assignee_id)`、`(reporter_id)`、`(updated_at DESC)` |
| `ticket_comments` | `id`、`ticket_id uuid`、`author_id uuid`、`body text`、`created_at` | `ticket_id → tickets ON DELETE CASCADE`；`author_id → users ON DELETE RESTRICT`；索引 `(ticket_id, created_at)` |

```mermaid
erDiagram
  users ||--o{ projects : owns
  users ||--o{ tickets : reports
  users |o--o{ tickets : "assigned to"
  projects ||--o{ tickets : contains
  tickets ||--o{ ticket_comments : has
  users ||--o{ ticket_comments : writes
```

- 「專案不存在／負責人為 viewer」等參照檢查於 service 層完成並回 400（規格要求），FK 僅作最後防線。
- 排序：`priority` 以 `CASE low→1, medium→2, high→3, urgent→4` 排序；`dueDate` 一律 `NULLS LAST`；所有排序以 `created_at DESC, id` 作為穩定次序。
- 關鍵字：`(title ILIKE $q OR description ILIKE $q) ESCAPE '\'`，`$q` 先以 `lib/like.ts` 跳脫 `\ % _`。

### D5. 認證：HS256 JWT 置於 HttpOnly Cookie

- 登入成功簽發 `{ sub: userId }`、`exp = 8h` 的 JWT，以 `Set-Cookie: sdd_session=…; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800`（`COOKIE_SECURE=true` 時加 `Secure`）回傳；body 不回傳權杖。前端只靠 Cookie（`fetch` 同源），JS 不持有權杖。
- 驗證順序：`Authorization: Bearer` → `sdd_session` Cookie。每次請求以 `sub` 查 `users`（角色以資料庫現況為準）。
- 整合測試可從登入回應的 `set-cookie` 取出權杖，以 Cookie 或 Bearer 兩種方式呼叫。
- 密碼：`node:crypto` `scrypt`（N=16384, r=8, p=1, 16-byte 隨機鹽, 64-byte 金鑰），存為 `scrypt$16384$8$1$<salt_b64>$<hash_b64>`，以 `timingSafeEqual` 比對；查無帳號時仍對假雜湊執行一次 scrypt 以拉平時間差。無原生相依，Docker 映像不需編譯工具。
- CSRF：SameSite=Lax 擋住跨站 Cookie 寫入；寫入端點只接受 `application/json`（Fastify 拒絕其他 content-type，錯誤轉為 400 `VALIDATION_ERROR`）。
- `JWT_SECRET` 未設定時以 `crypto.randomBytes(32)` 產生並 `log.warn`；倉庫與 compose 不寫入任何金鑰值。
- 日誌：Fastify logger `redact` 掉 `req.headers.authorization`、`req.headers.cookie`、`res.headers["set-cookie"]`。
- *替代方案*：伺服器端 session 表（需清理排程，Change 1 不必要）；`localStorage` 存權杖（XSS 可竊取，不採用）；`@fastify/jwt`（Bearer／Cookie 優先序需另行處理，直接用 `jose` 更透明）。

### D6. RBAC：共用權限矩陣 + 擁有權規則

`packages/shared/src/permissions.ts` 為唯一來源。值為 `'all'`（不限資源）、`'own'`（需擁有權）或 `false`。

| 動作 | admin | manager | member | viewer |
|---|---|---|---|---|
| `user:read` | all | all | all | all |
| `project:read` | all | all | all | all |
| `project:create` | all | all | ✗ | ✗ |
| `project:update` | all | all | ✗ | ✗ |
| `project:delete` | all | ✗ | ✗ | ✗ |
| `ticket:read` | all | all | all | all |
| `ticket:create` | all | all | all | ✗ |
| `ticket:update` | all | all | own（reporter 或 assignee） | ✗ |
| `ticket:delete` | all | all | own（reporter） | ✗ |
| `comment:read` | all | all | all | all |
| `comment:create` | all | all | all | ✗ |
| `comment:delete` | all | own（author） | own（author） | ✗ |

- API：`hasRolePermission(role, action)`（值不為 `false`）與 `can(user, action, resource?)`（`'own'` 時套用上表擁有權條件）。前端以同兩個函式決定按鈕顯示。
- 後端以 Fastify route hooks 落實檢查順序：`onRequest: authenticate`（401）→ `preValidation: authorize(action, loader?)`：先 `hasRolePermission`（403）→ loader 依 `:id` 載入資源，`:id` 非 UUID 或查無資料皆為 404 → `can()`（403）→ Fastify 再做 body／query schema 驗證（400）→ handler 內參照檢查（400）。
- *替代方案*：CASL 等 ABAC 函式庫（規則量小，自寫矩陣更易測、更易在 Change 2 加入 `ticket:submit/approve/reject`、`audit:read`）；per-project membership（超出範圍）。

### D7. API 契約（前綴 `/api`，JSON，時間為 ISO 8601 字串）

共用型別：`UserSummary {id,email,name,role}`、`UserRef {id,name}`、`ProjectDTO {id,key,name,description,owner:UserRef,ticketCount,createdAt,updatedAt}`、`TicketDTO {id,project:{id,key,name},title,description,type,priority,status,reporter:UserRef,assignee:UserRef|null,dueDate:"YYYY-MM-DD"|null,commentCount,createdAt,updatedAt}`、`CommentDTO {id,ticketId,body,author:UserRef,createdAt}`、`Page<T> {items:T[],total,page,pageSize}`。

| 方法 | 路徑 | 權限 | 請求 | 成功回應 | 主要錯誤 |
|---|---|---|---|---|---|
| GET | `/api/health` | 公開 | — | 200 `{status,db}` | 503 |
| POST | `/api/auth/login` | 公開 | `{email,password}` | 200 `{user:UserSummary}` + Cookie | 400、401 `INVALID_CREDENTIALS` |
| POST | `/api/auth/logout` | 公開 | — | 204 + 清 Cookie | — |
| GET | `/api/auth/me` | 已登入 | — | 200 `{user}` | 401 |
| GET | `/api/users` | `user:read` | — | 200 `{items:UserSummary[]}` | 401 |
| GET | `/api/projects` | `project:read` | `?q&page&pageSize` | 200 `Page<ProjectDTO>` | 400、401 |
| POST | `/api/projects` | `project:create` | `{key,name,description?}` | 201 `{project}` | 400、403、409 |
| GET | `/api/projects/:id` | `project:read` | — | 200 `{project}` | 401、404 |
| PATCH | `/api/projects/:id` | `project:update` | `{name?,description?}` | 200 `{project}` | 400、403、404 |
| DELETE | `/api/projects/:id` | `project:delete` | — | 204 | 403、404 |
| GET | `/api/tickets` | `ticket:read` | `?projectId&status&priority&type&assigneeId(uuid｜none)&reporterId&q&sort&page&pageSize` | 200 `Page<TicketDTO>` | 400、401 |
| POST | `/api/tickets` | `ticket:create` | `{projectId,title,description?,type?,priority?,assigneeId?,dueDate?}` | 201 `{ticket}` | 400、403 |
| GET | `/api/tickets/:id` | `ticket:read` | — | 200 `{ticket}` | 401、404 |
| PATCH | `/api/tickets/:id` | `ticket:update` | `{title?,description?,type?,priority?,status?,assigneeId?,dueDate?}` | 200 `{ticket}` | 400、403、404 |
| DELETE | `/api/tickets/:id` | `ticket:delete` | — | 204 | 403、404 |
| GET | `/api/tickets/:id/comments` | `comment:read` | — | 200 `{items:CommentDTO[]}` | 401、404 |
| POST | `/api/tickets/:id/comments` | `comment:create` | `{body}` | 201 `{comment}` | 400、403、404 |
| DELETE | `/api/comments/:id` | `comment:delete` | — | 204 | 403、404 |

- 錯誤格式：`{ error: { code, message, details?: [{ path: string, message: string }] } }`；`path` 為點分隔欄位路徑（如 `title`）。Zod 錯誤、Fastify content-type／JSON 解析錯誤皆轉為 400 `VALIDATION_ERROR`；未知 `/api/*` 路徑 404 `NOT_FOUND`；其餘例外 500 `INTERNAL_ERROR`（只記錄日誌，不回傳堆疊）。
- 列表 query：`status`／`priority`／`type` 以逗號分隔多值（Zod `preprocess` split → enum array）；`q` trim 後空字串視為未提供，上限 100 字。

### D8. 前端：React 19 + Vite + React Router + TanStack Query

- `fetch` 封裝 `api/client.ts`：`credentials: 'same-origin'`、JSON、錯誤轉為 `ApiError(code,status,details)`；任一 401 → 清除 `AuthContext` 並導向 `/login?redirect=<原路徑>`。
- 啟動時呼叫 `GET /api/auth/me` 還原登入狀態；`<RequireAuth>` 包住受保護路由。
- 路由：`/login`、`/projects`、`/projects/:id`、`/tickets`、`/tickets/new`、`/tickets/:id`、`/tickets/:id/edit`；`/` 導向 `/tickets`。
- 篩選狀態以 `useSearchParams` 為唯一來源；關鍵字 300ms debounce。
- 表單用 shared 的 Zod schema（`react-hook-form` + `@hookform/resolvers/zod` 或自寫皆可），錯誤訊息於 schema 以繁中撰寫。
- 樣式：原生 CSS + CSS 變數，斷點 768px（側欄 ↔ 收合選單、表格 ↔ 卡片）、行動觸控目標 ≥ 44px；不引入 UI 元件庫以控制體積。
- 開發模式 Vite `server.proxy` 將 `/api` 轉發至 `http://localhost:3000`。

### D9. 執行與部署：單一映像、單一埠

- `Dockerfile` 多階段：`deps`（`npm ci --include=dev`）→ `build`（`npm run build`：shared → api → web）→ `runtime`（`node:22-alpine`、`NODE_ENV=production`、`npm ci --omit=dev` 後複製 `packages/shared/dist`、`apps/api/dist`、`apps/api/drizzle`、`apps/web/dist`），`CMD ["node","apps/api/dist/main.js"]`。
- `main.ts`：連線（最多重試 30 次、間隔 1s）→ `migrate()` → `seed()`（`SEED_ON_START` 預設 `true`）→ `listen({ host: '0.0.0.0', port: PORT })`；任一步失敗 `process.exit(1)`。
- API 以 `@fastify/static` 提供 `apps/web/dist`；`setNotFoundHandler`：`/api/*` → JSON 404，其餘 GET → `index.html`（SPA fallback）。
- `compose.yaml`：
  - `db`：`postgres:17-alpine`，`POSTGRES_USER/DB=sdd`、`POSTGRES_HOST_AUTH_METHOD=trust`，**不對外發布埠**，具名 volume `pgdata`，healthcheck `pg_isready -U sdd`。
  - `app`：`build: .`，`depends_on: db (service_healthy)`，`ports: "3000:3000"`，環境 `DATABASE_URL=postgres://sdd@db:5432/sdd`、`PORT=3000`、`JWT_SECRET=${JWT_SECRET:-}`，healthcheck `wget -qO- http://127.0.0.1:3000/api/health`。
- 環境變數：`DATABASE_URL`、`PORT`（3000）、`JWT_SECRET`（選填）、`COOKIE_SECURE`（false）、`SEED_ON_START`（true）、`WEB_DIST_DIR`（預設 `apps/web/dist`）、`LOG_LEVEL`（info）。

### D10. 冪等種子資料

- `seed-data.ts` 以**固定 UUID** 定義全部種子紀錄；`seed()` 逐表 `insert … onConflictDoNothing()`（users 以 `email`、projects 以 `key`、tickets／comments 以 `id`），只補缺、不覆寫。
- 帳號（密碼皆 `demo1234`，僅供本機示範）：

| Email | 角色 | 顯示名稱 |
|---|---|---|
| `admin@example.com` | admin | 王大明（系統管理員） |
| `manager@example.com` | manager | 林美華（審批主管） |
| `member@example.com` | member | 陳小安 |
| `member2@example.com` | member | 張志豪 |
| `viewer@example.com` | viewer | 李怡君（檢視者） |

- 專案：`OPS` 維運專案（owner manager）、`HR` 人資行政（owner admin）、`WEB` 官網改版（owner manager）。
- 工單 12 張：涵蓋三種狀態、四種優先度、兩種類型、已指派／未指派、有／無到期日；至少一張 reporter 為 `member2`、assignee 為 `member`（測擁有權），一張標題含 `%`（如「CPU 使用率超過 90%」，測 LIKE 跳脫），一張含英文「VPN」（測大小寫）；評論 6 則以上，作者涵蓋多角色。

### D11. 測試策略

| 層級 | 工具 | 位置 | 涵蓋 |
|---|---|---|---|
| 單元 | Vitest | `packages/shared/test`、`apps/api/test/unit` | 權限矩陣 4 角色 × 12 動作全組合（對照 D6 表）、`can()` 擁有權、Zod schema（代碼正規化、strict 未知欄位、逗號多值、分頁範圍）、scrypt 雜湊／驗證、JWT 簽發／過期／竄改、LIKE 跳脫 |
| API 整合 | Vitest + `app.inject` + PGlite | `apps/api/test/integration` | 每個 spec scenario 至少一個測試；`rbac-matrix.test.ts` 以 `it.each` 對 5 個種子帳號 × 全部寫入端點驗證狀態碼；seed 冪等；migration 不重複 |
| 前端關鍵流程 | Vitest + jsdom + Testing Library + MSW | `apps/web/test` | 登入成功／失敗、未登入導向並回跳、測試帳號快速填入、viewer 隱藏寫入操作、member 擁有權按鈕、篩選同步網址、表單驗證與建立成功導向、新增評論、刪除確認取消 |
| 系統煙霧 | Docker Compose | 手動／驗收腳本 | `docker compose up -d --build` → health 200 → 5 帳號登入 → `down -v` |

- 每個整合測試檔建立獨立 PGlite 實例並執行 migration + seed，檔案間互不干擾；`vitest` 以 `pool: 'forks'` 執行。
- 根腳本：`npm test`（全部）、`npm run test:unit`、`npm run test:integration`、`npm run test:web`、`npm run typecheck`、`npm run build`、`npm run spec:validate`。

### D12. 給 Change 2／Change 3 的擴充點（本輪不實作）

- `tickets.status` 為 `varchar(32)` + 具名約束 `tickets_status_check`：Change 2 以新 migration 置換約束並將 `open → draft` 等舊值轉換，同時以 `ticket-management` 的 **MODIFIED「工單狀態」** delta 取代本輪自由切換規則。
- `type = 'request'`（申請單）已存在，Change 2 可限定審批流程適用的類型。
- 所有寫入經 `services/*` 並在單一 DB 交易內完成：Change 2 可在同一交易寫入 `audit_logs`；Change 3 可於交易提交後發出站內通知。
- 權限動作為字串聯集：Change 2 新增 `ticket:submit`、`ticket:approve`、`ticket:reject`、`audit:read` 只需擴充矩陣與測試。
- 錯誤碼列舉集中於 shared：Change 2 可新增如 `INVALID_TRANSITION`。

## Risks / Trade-offs

- [PGlite 與正式 PostgreSQL 行為差異] → 兩者套用同一份 SQL migration；只使用標準 SQL（無擴充套件）；提供 `TEST_DATABASE_URL` 以真實 PG 執行同一套整合測試，並以 compose 煙霧測試覆蓋。
- [`NODE_ENV=production` 導致 devDependencies 未安裝] → 文件與腳本一律使用 `npm ci --include=dev`；Dockerfile build 階段明確設定。
- [無狀態 JWT 無法即時撤銷] → 8 小時效期 + 每次請求重查使用者與角色（刪除或降權即時生效）；撤銷清單列為範圍外。
- [未設定 `JWT_SECRET` 時重啟即登出] → 預覽環境可接受並記錄警告；需要持久登入時於 compose 環境設定 `JWT_SECRET`。
- [DB 使用 `trust` 驗證] → 僅限 compose 內部網路、不發布埠，避免在倉庫提交密碼；README 註明不得用於正式環境。
- [示範密碼公開] → 僅為本機測試帳號，README 與登入頁明示用途。
- [ILIKE 無索引] → 種子規模下可忽略；資料量成長時再以新 Change 引入 `pg_trgm`。
- [授權在 `preValidation` 執行，早於 body schema 驗證] → 需確保 loader 自行處理非 UUID 的 `:id`（回 404），已列入任務與測試。

## Migration Plan

- 全新部署：`docker compose up --build` 自動建立第一版 schema（`apps/api/drizzle/0000_*.sql`）與種子資料。
- 回滾：`docker compose down -v` 清除資料卷後重啟即可回到乾淨基線。
- 後續 Change 只新增 migration 檔，不修改已提交的 `0000_*`。
