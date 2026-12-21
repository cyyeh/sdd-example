# sdd-example

以 [Fission-AI/OpenSpec](https://github.com/Fission-AI/openspec) 的 Spec-Driven Development（SDD）流程，從空白倉庫分三輪演進的「多角色協作專案／工單與審批 SaaS」。系統以 TypeScript 全端（React + Vite、Fastify、共用 Zod schema）搭配 PostgreSQL，透過 Docker Compose 一鍵啟動。介面為繁體中文，桌面與行動版面皆可操作。

本專案全程透過 [Harness Relay](https://harnessrelay.app/zh-TW/) 的專案功能建置，涵蓋需求釐清、三輪 OpenSpec SDD 演進、整合驗收到 GitHub 原始碼發布。

- 想先操作系統：看[快速開始](#3-快速開始docker-compose-一鍵啟動)與[測試帳號](#5-預設測試帳號與權限對照)。
- 想接手開發：看[本機開發](#4-本機開發)與[自動化測試](#7-自動化測試與驗證指令)。
- 想用 SDD 繼續演進：看 [OpenSpec SDD 迭代操作導覽](#8-openspec-sdd-迭代操作導覽)。

## 目錄

1. [專案簡介與非目標範圍](#1-專案簡介與非目標範圍)
2. [系統架構與 monorepo 結構](#2-系統架構與-monorepo-結構)
3. [快速開始：Docker Compose 一鍵啟動](#3-快速開始docker-compose-一鍵啟動)
4. [本機開發](#4-本機開發)
5. [預設測試帳號與權限對照](#5-預設測試帳號與權限對照)
6. [功能與 API 參考](#6-功能與-api-參考)
7. [自動化測試與驗證指令](#7-自動化測試與驗證指令)
8. [OpenSpec SDD 迭代操作導覽](#8-openspec-sdd-迭代操作導覽)
9. [疑難排解與已知限制](#9-疑難排解與已知限制)

---

## 1. 專案簡介與非目標範圍

### 功能範圍

| 領域 | 內容 | 引入輪次 |
| --- | --- | --- |
| 認證與 RBAC | 本機帳密登入、JWT 存於 HttpOnly Cookie、四種預設角色、前後端共用權限矩陣 | Change 1 |
| 專案與工單 | 專案 CRUD（唯一專案代碼）、工單／申請單 CRUD、評論、多條件篩選、關鍵字搜尋、排序與分頁 | Change 1 |
| 多階段審批 | 七狀態審批狀態機（草稿 → 已送審 → 審核中 → 已核准／已駁回 → 處理中 → 已完成）、退回補件、職責分離、依狀態鎖定欄位 | Change 2 |
| 稽核日誌 | 登入、CRUD、評論、審批轉換與業務寫入同交易記錄，只能新增、可篩選查詢 | Change 2 |
| 站內模擬通知 | 審批與評論事件產生站內通知、未讀徽章、通知中心，並寫入 `in_app`／`email`／`sms` 本機模擬投遞紀錄 | Change 3 |
| 統計儀表板 | 依角色範圍彙總工單總數、七狀態分佈、專案進度、待處理清單、核准／駁回比例與近期活動 | Change 3 |

### 非目標範圍（Non-Goals）

以下項目刻意不納入本專案，後續若要加入，請另提 OpenSpec 變更：

- **不串接真實第三方金流、簡訊或 Email 服務**：通知一律寫入本機模擬投遞紀錄（`provider = local-simulator`），不會對外連線。
- **不整合外部 OAuth／SSO**：只使用本機帳密、JWT 與預設多角色測試帳號。
- **不涵蓋雲端部署**：不含 K8s、CI/CD、正式監控與告警，只確保本機與預覽環境穩定運行。
- **不做大規模壓力測試**。
- 歷輪提案也將以下項目列為範圍外：使用者管理介面、自助註冊、忘記密碼、WebSocket／SSE 即時推播、通知偏好設定、SLA 告警與報表匯出。各輪的 Out of Scope 清單請見 `openspec/changes/archive/*/proposal.md`。

---

## 2. 系統架構與 monorepo 結構

### 執行架構

```mermaid
flowchart LR
    subgraph Browser["瀏覽器（桌面／行動）"]
        SPA["apps/web<br/>React 19 + Vite SPA"]
    end
    subgraph App["app 容器（Node.js 22，埠 3000）"]
        API["apps/api<br/>Fastify 5 REST API"]
        Static["apps/web/dist<br/>SPA 靜態檔"]
    end
    DB[("db 容器<br/>PostgreSQL 17")]
    Shared["packages/shared<br/>Zod schema・型別・RBAC 矩陣・審批轉換表"]

    SPA -- "/api/*（sdd_session HttpOnly Cookie）" --> API
    Static -. "同埠提供網頁" .-> SPA
    API -- "Drizzle ORM（pg）" --> DB
    Shared -. "編譯期共用" .-> SPA
    Shared -. "編譯期共用" .-> API
```

- **單一服務埠**：正式映像中，Fastify 同時提供 `/api/*` 與前端 SPA。非 `/api` 的 GET 路徑都回傳 `index.html`，交給 React Router 處理。
- **共用規則**：`packages/shared` 是權限矩陣（`permissions.ts`）、審批轉換表與 API 契約（Zod schema）的唯一來源。前端只用它決定要顯示哪些操作，後端則一律在伺服器端再檢查一次授權。
- **同交易一致性**：審批轉換、稽核紀錄、站內通知與模擬投遞，都和業務資料寫在同一個資料庫交易內。

### 技術選型

| 層 | 技術 |
| --- | --- |
| 前端 | React 19、Vite 7、React Router 7、TanStack Query 5、純 CSS 響應式版面 |
| 後端 | Node.js 22、Fastify 5、`@fastify/type-provider-zod`、jose（JWT）、scrypt 密碼雜湊 |
| 資料 | PostgreSQL 17、Drizzle ORM 與 drizzle-kit migration、冪等種子資料 |
| 共用 | TypeScript strict、Zod 4 |
| 測試 | Vitest 5、PGlite（整合測試的記憶體內 PostgreSQL）、React Testing Library、MSW |
| 規格 | `@fission-ai/openspec` 2.4（`schema: spec-driven`） |

### monorepo 結構

```text
sdd-example/
├── compose.yaml              # db（PostgreSQL 17，具名資料卷 pgdata）＋ app（健康檢查 /api/health）
├── Dockerfile                # 多階段建置：manifests → deps → build → runtime（只裝正式依賴）
├── package.json              # npm workspaces 與根目錄指令（dev、build、typecheck、test、spec:*）
├── vitest.config.ts          # 三個 workspace 共用的 Vitest 設定
├── packages/
│   └── shared/               # @sdd/shared：enums、schemas/、permissions.ts、審批轉換表、繁中標籤
├── apps/
│   ├── api/                  # @sdd/api
│   │   ├── src/routes/       # auth、projects、tickets、comments、transitions、audit-logs、notifications、dashboard、health
│   │   ├── src/services/     # workflow、audit、notifications、dashboard 等業務邏輯
│   │   ├── src/db/           # schema.ts、migrate.ts、seed.ts、seed-data.ts
│   │   ├── drizzle/          # 0000_mvp_baseline、0001_approval_workflow_audit_log、0002_notifications_dashboard
│   │   └── test/             # unit/ 與 integration/
│   └── web/                  # @sdd/web
│       ├── src/pages/        # 登入、專案、工單、稽核、通知、模擬投遞、儀表板
│       └── test/             # 前端關鍵流程測試（RTL + MSW）
└── openspec/
    ├── config.yaml           # 專案背景與產物規則（zh-TW）
    ├── specs/                # 11 份主規格：系統目前行為的真相來源
    └── changes/archive/      # 三輪已歸檔變更（proposal、delta specs、design、tasks）
```

資料表共 8 張：`users`、`projects`、`tickets`、`ticket_comments`（Change 1）、`ticket_transitions`、`audit_logs`（Change 2）、`notifications`、`notification_deliveries`（Change 3）。

---

## 3. 快速開始：Docker Compose 一鍵啟動

需要 Docker 與 Docker Compose v2。

```sh
docker compose up --build
```

啟動完成後開啟 <http://localhost:3000>，在登入頁點選任一示範帳號即可自動填入登入資料。

### 啟動時自動完成的步驟

1. `db` 容器以 `pg_isready` 檢查健康狀態，就緒後才啟動 `app` 容器。
2. API 最多重試 30 秒等待資料庫連線。
3. 依序套用 `apps/api/drizzle/` 的 migration `0000` → `0001` → `0002`，已套用的會略過。
4. 冪等匯入種子資料：5 個使用者、3 個專案、20 張工單、8 則評論、24 筆審批歷程、39 筆稽核紀錄、6 筆通知、18 筆模擬投遞。只補齊缺少的紀錄，不會覆寫既有資料，重啟後筆數不變。
5. 在 3000 埠提供網頁與 API，並以 `GET /api/health` 回報健康狀態，資料庫可用時回 200。

### 常用操作

```sh
docker compose up --build -d        # 背景啟動
docker compose logs -f app          # 查看啟動與 API 日誌
docker compose restart app          # 重啟應用（資料保留，種子不重複匯入）
docker compose down                 # 停止，保留資料卷
docker compose down -v              # 停止並刪除資料卷；下次啟動回到初始種子狀態
```

### 環境變數

Compose 已替 `app` 設定 `DATABASE_URL` 與 `PORT`，並從啟動 Compose 的殼層帶入 `JWT_SECRET`。

| 變數 | 預設 | 說明 |
| --- | --- | --- |
| `DATABASE_URL` | Compose：`postgres://sdd@db:5432/sdd` | PostgreSQL 連線字串，本機開發必填 |
| `PORT` | `3000` | API 監聽埠 |
| `JWT_SECRET` | 未設定 | 選填，至少 32 個字元。未設定時每次啟動會產生新金鑰，重啟後需重新登入 |
| `SEED_ON_START` | `true` | 設為 `false` 時啟動不匯入種子 |
| `COOKIE_SECURE` | `false` | 設為 `true` 時 Cookie 加上 `Secure`（需 HTTPS） |
| `LOG_LEVEL` | `info` | Fastify 日誌等級 |

若希望重啟後維持登入狀態，可在啟動時帶入金鑰，例如 `JWT_SECRET="$(openssl rand -hex 32)" docker compose up --build`。Compose 中的資料庫採 trust 驗證，只供本機示範使用，資料庫埠也只在 Compose 內部網路開放。

---

## 4. 本機開發

需要 Node.js 22（至少 22.12）與 npm。

```sh
npm ci --include=dev
```

> 若環境預設 `NODE_ENV=production`（部分代理與容器環境如此），一定要加 `--include=dev`，否則不會安裝 TypeScript、Vitest 與 OpenSpec CLI。

### 啟動開發伺服器

本機開發需要一個可連線的 PostgreSQL。Compose 的資料庫埠不對外開放，可另外啟動一個開發用容器：

```sh
docker run -d --name sdd-dev-db -p 127.0.0.1:5432:5432 \
  -e POSTGRES_USER=sdd -e POSTGRES_DB=sdd -e POSTGRES_HOST_AUTH_METHOD=trust \
  postgres:17-alpine

export DATABASE_URL=postgres://sdd@127.0.0.1:5432/sdd
npm run dev
```

`npm run dev` 會先建置 `@sdd/shared`，再同時執行：

- `@sdd/shared`：`tsc -w` 監看並重新編譯。
- `@sdd/api`：`tsx watch src/main.ts`，同樣會自動套用 migration 與種子，監聽 3000 埠。
- `@sdd/web`：Vite 開發伺服器 <http://localhost:5173>，把 `/api` 代理到 `http://127.0.0.1:3000`。

> Vite 代理固定轉送到 3000 埠。若殼層已設定其他 `PORT`，API 會改聽該埠而無法接到代理請求，請改用 `PORT=3000 npm run dev`。

### 修改資料表

修改 `apps/api/src/db/schema.ts` 後，用 drizzle-kit 產生新的 migration。既有的 `0000`～`0002` 已套用在各環境，不可修改：

```sh
npm run db:generate -w @sdd/api -- --name <變更名稱>
```

新 migration 會在下次啟動時自動套用。若種子需要新增資料，請在 `seed-data.ts` 使用固定 ID，維持冪等。

---

## 5. 預設測試帳號與權限對照

### 測試帳號

五個帳號的公開示範登入碼都是 `demo1234`，只供本機與預覽環境使用。登入頁可直接點選帳號自動填入。

| Email | 角色代碼 | 角色 | 顯示名稱 | 建議驗證情境 |
| --- | --- | --- | --- | --- |
| `admin@example.com` | `admin` | 系統管理員 | 王大明（系統管理員） | 全部管理功能、刪除專案、稽核與模擬投遞 |
| `manager@example.com` | `manager` | 審批主管（Approver／Manager） | 林美華（審批主管） | 審核、核准、駁回、退回他人工單 |
| `member@example.com` | `member` | 一般成員 | 陳小安 | 建立申請、送審、退回後補件重送、處理指派工單 |
| `member2@example.com` | `member` | 一般成員 | 張志豪 | 第二位成員，用於指派與跨人通知 |
| `viewer@example.com` | `viewer` | 檢視者 | 李怡君（檢視者） | 只能檢視；直連受限頁面會看到無權限提示 |

### 權限對照表

權限矩陣定義在 `packages/shared/src/permissions.ts`，前後端共用。表中「本人」代表自己建立、負責或收件的資源，「—」代表無權限，API 會回 403。表中有兩列是矩陣加上其他規則後的實際行為：member 刪除工單限草稿，規則在 `packages/shared/src/workflow.ts` 的 `canDeleteTicket`；儀表板的統計範圍由 `apps/api/src/services/dashboard.ts` 決定。

| 動作 | admin | manager | member | viewer |
| --- | --- | --- | --- | --- |
| 檢視使用者、專案、工單、評論、審批歷程 | ✅ | ✅ | ✅ | ✅ |
| 建立、更新專案 | ✅ | ✅ | — | — |
| 刪除專案 | ✅ | — | — | — |
| 建立工單 | ✅ | ✅ | ✅ | — |
| 更新工單 | 全部 | 全部 | 本人建立或負責 | — |
| 刪除工單 | 全部 | 全部 | 本人建立且仍為草稿 | — |
| 新增評論 | ✅ | ✅ | ✅ | — |
| 刪除評論 | 全部 | 本人 | 本人 | — |
| 送審（`submit`） | 全部 | 本人建立 | 本人建立 | — |
| 審核、核准、駁回、退回 | 他人建立 | 他人建立 | — | — |
| 開始處理、標記完成 | 全部 | 全部 | 指派給本人 | — |
| 查詢稽核日誌 | ✅ | ✅ | — | — |
| 站內通知：讀取、標記已讀 | 本人 | 本人 | 本人 | 本人 |
| 查詢模擬投遞紀錄 | ✅ | ✅ | — | — |
| 統計儀表板 | 全部工單 | 全部工單 | 本人建立或負責的工單 | 全部工單（待處理清單為空） |

補充規則：

- **職責分離**：任何角色都不能審核自己建立的工單。
- **欄位鎖定**：草稿可修改全部欄位。已核准與處理中只能修改負責人、優先度與到期日，其他狀態不可修改，違反時回 409 `TICKET_LOCKED`。
- **未登入**：除了登入與健康檢查，所有 API 都回 401。
- 前端依同一份矩陣隱藏無權限的導覽與按鈕。直接開啟受限頁面時，會顯示「您沒有…的權限」提示。

---

## 6. 功能與 API 參考

API 錯誤格式一律為 `{ error: { code, message, details? } }`，欄位驗證錯誤可包含 `path` 與 `message`。列表 API 回傳 `{ items, total, page, pageSize }`。

### 認證、專案、工單與評論（Change 1）

- `POST /api/auth/login` 以 `{ email, password }` 登入，回傳 `{ user }` 並設定 `sdd_session` HttpOnly Cookie。`GET /api/auth/me` 讀取本人摘要，`POST /api/auth/logout` 清除 Cookie。
- `GET /api/users` 取得可用於指派及顯示的使用者摘要。
- `/api/projects` 與 `/api/tickets` 提供 `GET`、`POST`，`/:id` 提供 `GET`、`PATCH`、`DELETE`。
- 工單列表支援 `projectId`、`status`、`priority`、`type`、`assigneeId`、`reporterId`、`q`、`sort` 與分頁。`status`、`priority`、`type` 可用逗號分隔多值，`assigneeId=none` 代表未指派。
- `GET /api/tickets/:id/comments` 列出評論，`POST` 新增評論，`DELETE /api/comments/:id` 刪除個別評論。

### 工單審批（Change 2）

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> submitted: 送出審批
    submitted --> in_review: 開始審核
    submitted --> draft: 退回補件
    in_review --> draft: 退回補件
    in_review --> approved: 核准
    in_review --> rejected: 駁回
    approved --> in_progress: 開始處理
    in_progress --> done: 標記完成
    rejected --> [*]
    done --> [*]
```

| 動作 | 起始狀態 | 結果 |
| --- | --- | --- |
| `submit` | 草稿 | 已送審 |
| `start_review` | 已送審 | 審核中 |
| `approve` | 審核中 | 已核准 |
| `reject` | 審核中 | 已駁回（終止狀態），原因必填 |
| `return` | 已送審、審核中 | 回到可編輯的草稿，原因必填 |
| `start_work` | 已核准且已指派 | 處理中 |
| `complete` | 處理中 | 已完成 |

- `POST /api/tickets/:id/transitions/:action` 執行上表的動作，可帶 JSON 物件 `{ reason?: string }`，原因去除首尾空白後最多 1000 字。成功回傳 `{ ticket, transition }`。不合法的轉換，或尚未指派就開始處理，會回 409 `INVALID_TRANSITION`。
- `GET /api/tickets/:id/transitions` 回傳 `{ items }`，所有已登入角色都可依時間由舊到新查詢。
- `PATCH /api/tickets/:id` 若帶 `status` 會回 400，狀態只能透過轉換端點變更。舊版 `status=open` 篩選請改用 `status=draft`。
- migration `0001` 會把既有資料的 `open` 轉為 `draft`，`in_progress` 與 `done` 維持原值。

### 稽核日誌（Change 2）

管理員與主管可在導覽列開啟「稽核日誌」，依動作、對象類型、操作者、日期與關鍵字篩選，並可展開查看欄位差異。桌面顯示表格，手機顯示卡片，篩選條件會同步到網址。

`GET /api/audit-logs` 預設每頁 20 筆，最多 100 筆，支援 `actorId`、`targetId`、`projectId`、`action`、`targetType`、`from`、`to`、`q`。動作與對象類型可用逗號分隔多值。日期須為含時區的 ISO 8601，區間包含 `from`、不含 `to`。API 只提供查詢；業務資料刪除後，稽核快照仍會保留。透過代理連線時，`ip` 記錄的是代理位址。

### 站內模擬通知（Change 3）

送審、開始審核、核准、駁回、退回、開始處理、完成、指派變更與新評論，都會在同一交易內寫入對應收件人的站內通知。每筆通知另外寫入本機模擬投遞紀錄：通道為 `in_app`、`email`、`sms`，`provider` 固定為 `local-simulator`，狀態為 `simulated_sent`，不會連線真實 Email 或簡訊服務。

導覽列顯示未讀徽章，每 60 秒更新一次。`/notifications` 可標記單筆或全部已讀，點擊通知會跳到對應工單。管理員與主管可開啟 `/notification-deliveries` 查看模擬投遞。

- `GET /api/notifications`：本人通知列表，支援 `unreadOnly` 與分頁。
- `GET /api/notifications/unread-count`：回傳本人未讀數 `{ count }`。
- `PATCH /api/notifications/:id/read`：標記本人通知已讀。重複呼叫會保留第一次的 `readAt`，他人或不存在的 ID 回 404。
- `POST /api/notifications/read-all`：標記本人全部未讀，回傳 `{ updated }`。
- `GET /api/notification-deliveries`：僅管理員與主管可查，可依通知 ID、通道、狀態與時間篩選。

### 統計儀表板（Change 3）

登入後可開啟 `/dashboard`。`GET /api/dashboard/summary` 回傳工單總數、七種狀態分佈、各專案進度、待處理清單（最多 10 筆）、核准／駁回比例與近期活動（最多 10 筆）。管理員、主管與檢視者統計全部工單，一般成員只統計自己建立或負責的工單。檢視者的待處理清單為空。

### 示範工單與建議走查流程

種子資料第 13～20 張工單涵蓋審批的各種情境：

| 編號 | 工單 | 可檢查的情境 |
| --- | --- | --- |
| 13 | 申請採購備援伺服器 | 已送審，主管可開始審核 |
| 14 | 申請年度教育訓練預算 | 審核中，主管可核准、駁回或退回 |
| 15 | 新增無障礙檢測流程 | 已核准，須先指派負責人才可開始處理 |
| 16 | 申請購買專業軟體授權 | 已駁回，歷程保留原因 |
| 17 | 申請增加雲端儲存空間 | 送審、退回、重送各有一筆歷程 |
| 18 | 首頁載入效能優化 | 主管建立、管理員審批、受指派成員處理 |
| 19 | 更新防火牆規則 | 從草稿到已完成的完整歷程 |
| 20 | 申請遠端辦公設備 | 已退回草稿，建立者可編輯後重送 |

完整走查「申請 → 審批／退回 → 稽核 → 通知 → 儀表板」：

1. 以 `member@example.com` 新增工單，儲存後送審。
2. 以 `manager@example.com` 開啟「通知中心」或工單，開始審核並退回，填寫原因。
3. 回到 member，從通知中心點進工單，依原因修改後重新送審。
4. 以 manager 再次審核並核准，指派負責人後由負責人開始處理、標記完成。
5. 以 `admin@example.com` 開啟「稽核日誌」，用工單標題搜尋，可看到每次轉換。開啟「模擬投遞紀錄」可看到對應的 `in_app`／`email`／`sms` 紀錄。
6. 開啟「儀表板」，確認工單總數、狀態分佈與近期活動已更新。也可以換成 `viewer@example.com`，確認新增、審批、稽核與投遞入口都不顯示。

---

## 7. 自動化測試與驗證指令

| 指令 | 範圍 | 2026-12-21 最終驗收結果 |
| --- | --- | --- |
| `npm run typecheck` | 三個 workspace 的 TypeScript 型別檢查 | 通過 |
| `npm run build` | 建置 shared、api 與 web | 通過 |
| `npm test` | 全部測試（24 個測試檔） | 580／580 通過 |
| `npm run test:unit` | 共用規則與後端單元測試（`packages/shared/test`、`apps/api/test/unit`） | 296 通過 |
| `npm run test:integration` | 後端 API 整合測試（`apps/api/test/integration`） | 232 通過 |
| `npm run test:web` | 前端關鍵流程測試（`apps/web/test`） | 52 通過 |
| `npx openspec validate --all --strict --no-interactive` | 主規格與進行中的變更（同 `npm run spec:validate`） | 11／11 通過 |
| `npx openspec validate --all --strict --no-interactive --archived` | 另外檢查歸檔變更的 tasks 是否全部完成 | 3／3 通過 |

一次跑完整套驗收：

```sh
npm ci --include=dev
npm run typecheck && npm run build && npm test
npx openspec validate --all --strict --no-interactive
npx openspec validate --all --strict --no-interactive --archived
```

測試說明：

- **API 整合測試**預設以 PGlite（記憶體內 PostgreSQL）執行，套用和正式環境相同的 migration，每個測試檔使用獨立資料庫。主要涵蓋：
  - 認證與 RBAC 角色 × 端點矩陣。
  - 專案、工單與評論。
  - 審批狀態機與稽核日誌。
  - 通知與儀表板。
  - migration `0001`／`0002` 升級。
  - 跨輪的端到端旅程：送審 → 退回 → 重送 → 核准 → 稽核 → 通知 → 儀表板（`approval-journey.test.ts`）。
- **以真實 PostgreSQL 執行整合測試**：設定 `TEST_DATABASE_URL`，帳號需要 `CREATEDB` 權限，測試會自行建立並清除暫時資料庫。

  ```sh
  TEST_DATABASE_URL=postgres://sdd@127.0.0.1:5432/sdd npm run test:integration
  ```

- **前端關鍵流程測試**以 React Testing Library 搭配 MSW 模擬 API，涵蓋登入、專案、工單列表與篩選、工單 CRUD 與評論、審批操作與時間軸、稽核頁、通知中心與儀表板。
- `vitest.config.ts` 會在 `NODE_ENV=production` 時自動改用 `test`，React 測試才能使用 `act`。

---

## 8. OpenSpec SDD 迭代操作導覽

### 8.1 核心觀念

| 位置 | 角色 |
| --- | --- |
| `openspec/specs/<capability>/spec.md` | **主規格**：系統目前行為的唯一真相來源，以 `### Requirement:` 搭配 `#### Scenario:`（WHEN／THEN）描述 |
| `openspec/changes/<change>/` | **進行中的變更**，含四份產物：`proposal.md`（為什麼、改什麼、範圍外）、`specs/`（delta 規格）、`design.md`（技術決策）、`tasks.md`（實作與驗證清單） |
| `openspec/changes/archive/YYYY-MM-DD-<change>/` | **歸檔紀錄**：delta 已合併進主規格後的完整歷史 |
| `openspec/config.yaml` | 專案背景與產物規則，所有產物都依此生成 |

delta 規格以四種區段描述對主規格的增減：

- `## ADDED Requirements`：新增需求。
- `## MODIFIED Requirements`：貼上**完整**的新版需求，歸檔時會整段取代主規格的同名需求。
- `## REMOVED Requirements`：須寫明 `**Reason**` 與 `**Migration**`。
- `## RENAMED Requirements`：重新命名需求。

本專案在 `openspec/config.yaml` 定下的規則：

- 產物一律以繁體中文撰寫，但 `### Requirement:`、`#### Scenario:` 等結構標題與 SHALL／MUST 關鍵字保留英文。
- 每個 Requirement 至少一個可轉成自動化測試的 Scenario。涉及權限的 Requirement 必須包含「被拒絕」（401 或 403）的 Scenario。
- proposal 必須列出 Out of Scope，並註明屬於後續哪一輪。
- tasks 的每個功能群組都要有對應的自動化測試任務，最後一組必須是驗證：測試全數通過，且 `openspec validate --strict` 通過。

### 8.2 一輪變更的生命週期

```mermaid
flowchart LR
    P["propose<br/>proposal・delta specs<br/>design・tasks"] --> A["apply<br/>依 tasks 實作<br/>並逐項勾選"]
    A --> V["verify<br/>測試・Compose・預覽<br/>validate --strict"]
    V -->|發現落差| A
    V --> S["sync／archive<br/>delta 合併進 specs/<br/>變更移入 archive/"]
    S -->|以新的主規格為基線| P
```

### 8.3 本專案三輪實際歸檔紀錄

| | Change 1：MVP 基線 | Change 2：多階段審批與稽核 | Change 3：站內通知與儀表板 |
| --- | --- | --- | --- |
| 歸檔目錄 | `2026-12-21-add-mvp-baseline/` | `2026-12-21-add-approval-workflow-audit-log/` | `2026-12-21-add-notifications-dashboard/` |
| 新增 capability | `user-auth`、`access-control`、`project-management`、`ticket-management`、`ticket-comments`、`platform-bootstrap`、`web-ui` | `ticket-workflow`、`audit-log` | `notifications`、`dashboard` |
| 修改 capability | 無（全新基線） | `access-control`、`ticket-management`、`platform-bootstrap`、`web-ui` | `access-control`、`platform-bootstrap`、`web-ui` |
| delta 操作 | 全部 ADDED（48 條需求） | ADDED、MODIFIED，以及 REMOVED「工單狀態」 | ADDED、MODIFIED |
| design 決策 | D1–D12 | D1–D12 | D1–D9 |
| tasks | 12 組 31 項 | 9 組 21 項 | 7 組 15 項 |
| migration | `0000_mvp_baseline` | `0001_approval_workflow_audit_log` | `0002_notifications_dashboard` |
| 歸檔時測試 | 189 項 | 448 項 | 578 項 |
| 歸檔後主規格 | 7 份、48 條需求 | 9 份、69 條需求 | 11 份、87 條需求 |

三輪示範了 brownfield 演進的三種典型手法：

1. **Change 1 建立基線**：在空白倉庫以全 ADDED 的 delta 寫下七個 capability。proposal 預告審批狀態機會在 Change 2「以 MODIFIED delta 取代」，因此本輪刻意只做 `open`／`in_progress`／`done` 三值狀態。
2. **Change 2 改寫既有行為**：在 `ticket-management` 以 REMOVED 移除舊的「工單狀態」需求，並寫明 Reason 與 Migration，把狀態規則移到新的 `ticket-workflow` 規格；同時以 MODIFIED 改寫建立、更新、刪除與篩選需求。程式面另外用 migration `0001` 把舊資料的 `open` 轉成 `draft`。
3. **Change 3 疊加新能力**：新增 `notifications` 與 `dashboard`，並以 MODIFIED 擴充 `access-control` 的「單一權限矩陣來源」，加入通知與儀表板動作。驗證時連同前兩輪的測試一起回歸。

可以這樣回顧歷史：

```sh
npx openspec list --specs                        # 11 份主規格與各自的需求數
npx openspec list --archived                     # 三輪歸檔與完成狀態
npx openspec show ticket-workflow --type spec    # 閱讀單一主規格
```

或直接閱讀 `openspec/changes/archive/<目錄>/` 的 `proposal.md` → `specs/` → `design.md` → `tasks.md`。

### 8.4 下一輪怎麼做：以 Change 4 為例

以 Change 3 proposal 列為範圍外的「審批時效 SLA 提醒」為例，示範完整流程。變更名稱使用 kebab-case，以動詞開頭，例如 `add-approval-sla-reminders`。

本專案已在 `.claude/skills/`、`.agents/skills/`、`.grok/skills/` 安裝 OpenSpec 技能，可以請 AI 代理執行，也可以只用 CLI 手動操作：

| 階段 | AI 代理技能（說出觸發語即可） | CLI 對應指令 |
| --- | --- | --- |
| 探索需求 | `openspec-explore`（「openspec explore」） | `npx openspec list --specs`、`npx openspec show <spec> --type spec` |
| propose | `openspec-propose`（「openspec propose」） | `npx openspec new change <name>`、`npx openspec status --change <name>`、`npx openspec instructions <artifact> --change <name>` |
| 修訂計畫 | `openspec-update-change`（「openspec update change」） | 編輯產物後執行 `npx openspec validate <name> --strict --no-interactive` |
| apply | `openspec-apply-change`（「openspec apply」） | `npx openspec instructions apply --change <name>` |
| sync | `openspec-sync-specs`（「openspec sync」） | 只合併 delta、不歸檔時使用 |
| archive | `openspec-archive-change`（「openspec archive」） | `npx openspec archive <name> --yes` |

**步驟 1：propose（提案）**

```sh
npx openspec list --specs
npx openspec new change add-approval-sla-reminders --description "審批時效 SLA 提醒"
npx openspec status --change add-approval-sla-reminders        # 產物依賴：proposal → specs、design → tasks
npx openspec instructions proposal --change add-approval-sla-reminders
```

1. 依 `instructions` 的指引寫 `proposal.md`：Why、What Changes、Out of Scope、Capabilities。
2. 在 `specs/<capability>/spec.md` 寫 delta。例如 `notifications` 用 MODIFIED 擴充觸發事件，或新增 `approval-sla` capability。
3. 寫 `design.md`，用 D1、D2… 編號列出技術決策。
4. 寫 `tasks.md`：每組附測試任務，最後一組是驗證。
5. 執行 `npx openspec validate add-approval-sla-reminders --strict --no-interactive`，必須通過。delta 解析有疑問時，可用 `npx openspec show add-approval-sla-reminders --json --deltas-only` 檢查。

**步驟 2：apply（實作）**

1. 依 `tasks.md` 的順序實作，每完成一項就把 `- [ ]` 改成 `- [x]`。
2. 權限規則加在 `packages/shared/src/permissions.ts`。
3. 資料表變更用 `npm run db:generate -w @sdd/api -- --name approval_sla` 產生 `0003_*`，不可修改舊的 migration。
4. 種子資料使用固定 ID，維持冪等。
5. 每個 Scenario 都要有對應的單元、整合或前端測試。

**步驟 3：verify（驗證）**

```sh
npm run typecheck && npm run build && npm test
npx openspec validate add-approval-sla-reminders --strict --no-interactive
docker compose down -v && docker compose up --build -d   # 空資料卷啟動，確認 migration 與種子
docker compose restart app                               # 確認重啟後種子冪等
```

接著在瀏覽器以 320、375、768、1280px 四種寬度，用四種角色走一遍新功能，並逐條對照 delta 的 Scenario 與測試名稱。發現落差就回到 apply 修正，或用 `openspec-update-change` 修訂計畫。

**步驟 4：sync／archive（同步與歸檔）**

```sh
npx openspec archive add-approval-sla-reminders --yes
npx openspec validate --all --strict --no-interactive
npx openspec validate --all --strict --no-interactive --archived
```

歸檔會把 delta 合併進 `openspec/specs/`，並把變更移到 `openspec/changes/archive/YYYY-MM-DD-add-approval-sla-reminders/`。之後下一輪即以更新後的主規格為基線。

- 若想先合併主規格、晚點再歸檔，使用 `openspec-sync-specs` 技能。
- OpenSpec 2.4 的 CLI 提示：與 AI 代理協作時建議改用 archive 技能，CLI 的確定性合併仍支援但已進入維護模式。
- 歸檔後檢查 `git diff openspec/specs/`，確認 MODIFIED 與 REMOVED 的合併結果符合預期。

### 8.5 實務提醒

- **先改規格再改程式**：需求變動時，先修 delta 規格與 tasks，再改程式碼，讓 `openspec/specs/` 始終反映實際行為。
- **MODIFIED 要貼完整需求**：只寫差異的部分會在歸檔時遺失原本的 Scenario。
- **歸檔紀錄視為歷史**：不要再改動歸檔目錄的內容，新的調整請另提變更。
- `--archived` 驗證會檢查歸檔變更的 tasks 是否全部勾選，可當作提交前檢查。

---

## 9. 疑難排解與已知限制

| 症狀 | 原因與處理 |
| --- | --- |
| `npm ci` 後找不到 `tsc`、`vitest` 或 `openspec` | 環境預設 `NODE_ENV=production`，請改用 `npm ci --include=dev` |
| `npm run dev` 的 API 顯示「啟動失敗（啟動 HTTP 服務）」 | 埠被占用，或殼層設了其他 `PORT`。Vite 代理固定轉到 3000，請用 `PORT=3000 npm run dev` |
| API 顯示「啟動失敗（連線）」或「資料庫連線重試已達上限」 | `DATABASE_URL` 錯誤，或資料庫尚未啟動 |
| 啟動時出現「JWT_SECRET 至少需要 32 個字元」 | 加長 `JWT_SECRET`，或不設定（改用每次啟動產生的臨時金鑰） |
| 重啟容器後被登出 | 未設定 `JWT_SECRET` 時屬正常現象，設定固定金鑰即可保留工作階段 |
| 本機 3000 埠已被占用 | 把 `compose.yaml` 的 `ports` 改為例如 `"3001:3000"`，再開啟 <http://localhost:3001> |
| 想回到初始示範資料 | `docker compose down -v && docker compose up --build` |

已知限制（不影響驗收）：

- 未讀通知以 60 秒輪詢更新，沒有即時推播。
- 儀表板的待處理清單與近期活動各最多 10 筆。
- 320 與 768px 寬度下，頂欄標題與使用者姓名以省略號縮短，不會產生水平捲動。
- 沒有使用者管理介面；角色與帳號由種子資料提供，為歷輪提案明列的範圍外項目。
