# Design

## Context

- 動機見 proposal.md「Why」；行為契約見本變更 `specs/` 下 6 個 capability。新增的是 `ticket-workflow`、`audit-log`；修改的是 `ticket-management`、`access-control`、`platform-bootstrap`、`web-ui`。
- 基線為 Change 1 歸檔設計 `openspec/changes/archive/2026-12-21-add-mvp-baseline/design.md`，以下以「C1-Dn」引用。沿用的部分：
  - monorepo：C1-D1。
  - Fastify 5 + `@fastify/type-provider-zod`：C1-D2。
  - Drizzle，正式 `pg`、測試 PGlite：C1-D3。
  - HS256 JWT Cookie：C1-D5。
  - 授權 hook 順序：C1-D6。
  - 冪等種子資料：C1-D10。
- 現況要點：
  - `tickets.status` 為 `varchar(32)` + `tickets_status_check`。
  - 所有寫入都經過 `apps/api/src/services/*`，並在 `db.transaction` 內完成。
  - `updateTicket`、`deleteTicket` 已以 `selectOwnership(tx, id, true)`（`FOR UPDATE`）在交易內重新檢查擁有權。
  - `authorize(action, load)` 為 `preValidation` hook，在 body schema 驗證之前執行。
- 執行環境限制不變：`NODE_ENV=production`，安裝依賴必須加 `--include=dev`。不可修改 `0000_mvp_baseline.sql`。分享的檔名不可含 password、secret 等字樣。

## Goals / Non-Goals

**Goals:**
- 狀態機只有一份宣告式定義，放在 `@sdd/shared`：後端用來強制規則，前端用來決定按鈕與鎖定欄位，單元測試則能窮舉全部組合。
- 所有授權與狀態檢查都沿用固定順序：401 → 角色 403 → 404 → 擁有權／職責分離 403 → 400 → 409。
- 稽核寫入和業務寫入在同一交易內完成，不會出現「資料變了卻沒有紀錄」或「有紀錄但資料沒變」的情況。
- 為 Change 3 留下明確的事件點與統計資料來源（D11），但本輪不實作通知或儀表板。

**Non-Goals:**
- 不引入狀態機函式庫（例如 XState），也不引入事件匯流排或訊息佇列。
- 不在資料庫層以觸發器實作狀態規則或稽核，也不做防竄改的雜湊鏈。
- 不做稽核分區、封存或保存期限；不對 GET 請求做稽核。
- 不做 E2E 瀏覽器測試，沿用 C1-D11 的元件層關鍵流程測試。

## Decisions

### D1. 狀態機：共用層的宣告式轉換表（`packages/shared/src/workflow.ts`）

```ts
TICKET_STATUSES = ['draft','submitted','in_review','approved','rejected','in_progress','done']
TRANSITION_ACTIONS = ['submit','start_review','approve','reject','return','start_work','complete']
TRANSITIONS: Record<TransitionAction, {
  from: readonly TicketStatus[]; to: TicketStatus
  permission: 'ticket:submit' | 'ticket:review' | 'ticket:work'
  reasonRequired: boolean
}>
EDITABLE_FIELDS: Record<TicketStatus, readonly EditableField[]>   // 見 ticket-workflow「依狀態鎖定欄位」
TERMINAL_STATUSES = ['rejected','done']
```

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> submitted: submit
  submitted --> in_review: start_review
  submitted --> draft: return（必填原因）
  in_review --> approved: approve
  in_review --> rejected: reject（必填原因）
  in_review --> draft: return（必填原因）
  approved --> in_progress: start_work（需負責人）
  in_progress --> done: complete
  rejected --> [*]
  done --> [*]
```

匯出的純函式（前後端共用，皆有單元測試）：
- `canTransitionFrom(action, status): boolean`：只判斷狀態。
- `availableTransitions(user, ticket): TransitionAction[]`：同時滿足 `canTransitionFrom` 與 `can(user, TRANSITIONS[a].permission, ticket)` 的動作。前端依此顯示按鈕。`start_work` 在 `assignee` 為 null 時仍列出，由前端停用並提示「請先指派負責人」。
- `lockedFields(status, keys): EditableField[]`：回傳 `keys` 中不在 `EDITABLE_FIELDS[status]` 的欄位。
- `canEditTicket(user, ticket)`：條件為 `can(user,'ticket:update',ticket) && EDITABLE_FIELDS[ticket.status].length > 0`。
- `canDeleteTicket(user, ticket)`：條件為 `can(user,'ticket:delete',ticket)`，且當 `user.role === 'member'` 時另須 `ticket.status === 'draft'`。

單一狀態機套用於 `task` 與 `request` 兩種類型。*替代方案*：
- 讓 `task` 走較短的流程：轉換表需要依類型分支，矩陣與測試量加倍，不採用，可日後另提 Change。
- XState：本規模只是查表，引入函式庫與序列化成本不划算。
- DB 觸發器：無法與前端共用，PGlite 與 PG 都要驗證，不採用。

### D2. 權限矩陣擴充為 16 個動作與職責分離

`permissions.ts` 新增 4 個動作，`ACTIONS` 由 12 個增為 16 個。既有 12 個動作的值不變。

| 動作 | admin | manager | member | viewer |
|---|---|---|---|---|
| `ticket:submit` | all | own（reporter） | own（reporter） | ✗ |
| `ticket:review` | all | all | ✗ | ✗ |
| `ticket:work` | all | all | own（assignee） | ✗ |
| `audit:read` | all | all | ✗ | ✗ |

- `can()` 的 `'own'` 分支加入兩個條件：`ticket:submit` 為 `resource.reporter.id === user.id`；`ticket:work` 為 `resource.assignee?.id === user.id`。
- **職責分離**：`can(user, 'ticket:review', resource)` 在 `resource.reporter.id === user.id` 時一律回傳 `false`，即使權限值為 `'all'` 也一樣。如此 authorize hook 的擁有權步驟（403）與前端按鈕判斷會自動一致，不需要另一套規則。
- 轉換權限表（spec「可執行轉換與伺服器判斷一致」的對照基準）：「目前狀態 ∈ from」且下表為 ✓ 時，`availableTransitions` 才包含該動作。

| 轉換 | admin | manager（非 reporter） | manager（reporter） | member（reporter） | member（assignee） | member（他人） | viewer |
|---|---|---|---|---|---|---|---|
| `submit` | ✓ | ✗ | ✓ | ✓ | ✗ | ✗ | ✗ |
| `start_review`／`approve`／`reject`／`return` | ✓（非 reporter 時） | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ |
| `start_work`／`complete` | ✓ | ✓ | ✓ | ✗（除非同時為 assignee） | ✓ | ✗ | ✗ |

*替代方案*：
- 把 approve、reject、return 拆成三個權限動作：四個角色的值完全相同，拆開只會增加矩陣雜訊。
- 在矩陣加入 `'others'` 值來表達職責分離：會改變 `Permission` 型別，影響所有呼叫點，不採用。

### D3. 轉換 API：每個動作一條路由

- 迴圈註冊 7 條 `POST /api/tickets/:id/transitions/${action}`，每條為 `protectedRoute(authenticate, TRANSITIONS[action].permission, loadTicket)`。授權順序因此與 C1-D6 完全相同：角色 403 → `:id` 非 UUID 或不存在時 404 → `can()` 擁有權與職責分離 403 → body schema 400。未定義的動作沒有路由，自然回 404 `NOT_FOUND`。
- body schema 為 `transitionBodySchema(action)`：`z.strictObject({ reason: z.string().trim().max(1000).optional() })`，空字串轉為 `undefined`；`reasonRequired` 為 true 時以 `superRefine` 產生 `path: ['reason']`、訊息「請輸入原因」。Fastify 沒有 body 時 `request.body` 為 `undefined`，路由要把 `undefined` 視為 `{}` 再驗證；前端一律送出 JSON 物件。整合測試須同時涵蓋「無 body」與 `{}`。
- `services/workflow.ts` 的 `transitionTicket(db, id, actor, action, reason)` 在單一交易內依序執行：
  1. `SELECT status, reporter_id, assignee_id, title, project_id … FOR UPDATE`。
  2. 取得鎖之後再次執行 `assertPermission`，避免在檢查與鎖之間有並行的指派變更。
  3. 檢查 `canTransitionFrom`，不符時回 409 `INVALID_TRANSITION`，details 為 `[{ path: 'status', message: '「已核准」狀態無法執行「核准」' }]`。
  4. 若動作為 `start_work` 且 `assignee_id` 為 null，回 409 `INVALID_TRANSITION`，details 為 `[{ path: 'assigneeId', message: '開始處理前請先指派負責人' }]`。
  5. `UPDATE tickets SET status, updated_at = clock_timestamp()`。
  6. `INSERT ticket_transitions`，含 `actor_role` 快照。
  7. `recordAudit(tx, { action: 'ticket.transition', … })`，見 D6。
  8. 回傳 `{ ticket: await getTicket(tx, id), transition }`。
- `GET /api/tickets/:id/transitions` 的權限為 `ticket:read`，loader 為 `loadTicket`。依 `(created_at, id)` 升冪排序，並 join `users` 取 `name`；`role` 取快照欄位。
- 並行：步驟 1 的列鎖讓同一工單的轉換、PATCH、DELETE 依序執行。PGlite 為單一連線，交易本來就序列化；以 `TEST_DATABASE_URL` 連真實 PG 時，由列鎖保證一致。
- *替代方案*：單一 `POST /api/tickets/:id/transitions`，以 body 的 `{ action }` 決定動作。所需權限取決於 body，角色檢查只能等到 schema 驗證之後，會打破「角色 403 先於 404 與 400」的既有順序，因此不採用。

### D4. 欄位鎖定與刪除限制（沿用既有服務）

- `updateTicketSchema` 移除 `status`。strict object 會把它當成未知欄位，回 400，details 的 `path` 為 `status`，符合 ticket-management「狀態僅能經由審批轉換變更」。
- `updateTicket` 在取得列鎖、重新檢查擁有權之後，計算 `lockedFields(status, 請求中值不為 undefined 的欄位)`。結果非空時，回 409 `TICKET_LOCKED`，details 逐欄列出 `{ path, message: '「已送審」狀態下無法修改此欄位' }`，且不做任何部分更新。
- `deleteTicket` 在取得列鎖之後，若 `user.role === 'member'` 且狀態不是 `draft`，回 409 `TICKET_LOCKED`。
- 錯誤碼：shared 的 `ERROR_CODES` 與 `plugins/errors.ts` 對照表新增兩項：
  - `INVALID_TRANSITION`：`[409, '目前狀態無法執行此操作']`。
  - `TICKET_LOCKED`：`[409, '目前狀態不允許修改此工單']`。

### D5. 資料模型與 migration `0001_approval_workflow_audit_log.sql`

| 資料表 | 欄位 | 約束／索引 |
|---|---|---|
| `tickets`（修改） | `status varchar(32) DEFAULT 'draft'` | 置換 `tickets_status_check`，改為 7 個值 |
| `ticket_transitions` | `id uuid`、`ticket_id uuid`、`action varchar(32)`、`from_status varchar(32)`、`to_status varchar(32)`、`reason text NULL`、`actor_id uuid`、`actor_role varchar(16)`、`created_at timestamptz DEFAULT clock_timestamp()` | `ticket_id → tickets ON DELETE CASCADE`；`actor_id → users ON DELETE RESTRICT`；CHECK `ticket_transitions_action_check`、`…_from_status_check`、`…_to_status_check`、`…_actor_role_check`；索引 `(ticket_id, created_at)` |
| `audit_logs` | `id uuid`、`occurred_at timestamptz DEFAULT clock_timestamp()`、`actor_id uuid NULL`、`actor_name varchar(100) NULL`、`actor_role varchar(16) NULL`、`action varchar(64)`、`target_type varchar(16)`、`target_id uuid NULL`、`target_label varchar(254)`、`project_id uuid NULL`、`from_status varchar(32) NULL`、`to_status varchar(32) NULL`、`reason text NULL`、`details jsonb NOT NULL DEFAULT '{}'`、`ip varchar(64) NULL` | `actor_id → users ON DELETE SET NULL`；`target_id`、`project_id` **不設外鍵**，對象刪除後紀錄仍保留；CHECK `audit_logs_action_check`、`audit_logs_target_type_check`；索引 `(occurred_at DESC, id DESC)`、`(target_type, target_id)`、`(actor_id)`、`(project_id)`、`(action)` |

```mermaid
erDiagram
  tickets ||--o{ ticket_transitions : "has (cascade)"
  users ||--o{ ticket_transitions : performs
  users |o--o{ audit_logs : "actor (set null)"
```

- **Migration 順序（須手動調整）**：先修改 `schema.ts`，再執行 `drizzle-kit generate --name approval_workflow_audit_log`，產生 SQL 與 `meta/0001_snapshot.json`。之後手動確認 SQL 依下列順序執行，否則既有的 `open` 資料會讓新的 CHECK 失敗：
  1. `ALTER TABLE tickets DROP CONSTRAINT tickets_status_check;`
  2. `UPDATE tickets SET status = 'draft' WHERE status = 'open';`
  3. `ALTER TABLE tickets ALTER COLUMN status SET DEFAULT 'draft';`
  4. `ADD CONSTRAINT tickets_status_check CHECK (status IN (…7 值…))`
  5. 建立 `ticket_transitions`、`audit_logs` 與其索引。

  步驟之間保留 `--> statement-breakpoint`。
- `clock_timestamp()` 讓同一交易內的多筆紀錄依實際寫入順序排序；排序一律附加 `id`，確保次序穩定。
- 列舉值 CHECK 的 SQL 由 shared 常數生成，沿用 C1-D4 的 `enumList`。

### D6. 稽核寫入：`services/audit.ts` 單一入口，與業務寫入同交易

```ts
interface AuditActor { id: string; name: string; role: Role; ip: string | null }
recordAudit(tx, actor: AuditActor | null, entry: {
  action: AuditAction; targetType: AuditTargetType; targetId: string | null; targetLabel: string
  projectId?: string | null; fromStatus?: TicketStatus | null; toStatus?: TicketStatus | null
  reason?: string | null; details?: Record<string, unknown>
}): Promise<AuditLogRow>
```

- `plugins/auth.ts` 新增 `auditActor(request)`，由 `request.user` 與 `request.ip` 組成。`request.user` 已含 `name`，C1 的 `userSummary` 有選取這個欄位。服務函式的參數由 `user: UserSummary` 改為 `actor: AuditActor`，因為 `AuditActor` 是 `UserSummary` 的超集合，現有的擁有權檢查不受影響。
- 各事件寫入點：

| 事件 | 位置 | `targetLabel` | `projectId` | 狀態／原因 | `details` |
|---|---|---|---|---|---|
| `auth.login` | `routes/auth.ts` 登入成功後 | email | null | — | `{}` |
| `auth.login_failed` | 登入失敗、丟出 401 前 | 正規化 email | null | — | `{ email }` |
| `auth.logout` | logout：選擇性驗證權杖，有效且使用者存在時才記錄 | email | null | — | `{}` |
| `project.create`／`update`／`delete` | `services/projects.ts` | key | 專案 id | — | create `{ name }`；update `{ changes }`；delete `{ name, ticketCount }` |
| `ticket.create` | `createTicket` | title | project_id | `toStatus: 'draft'` | `{ type, priority, assigneeId }` |
| `ticket.update` | `updateTicket`（有實際變更時） | title（更新後） | project_id | — | `{ changes }` |
| `ticket.delete` | `deleteTicket` | title | project_id | `fromStatus` | `{}` |
| `ticket.transition` | `transitionTicket` | title | project_id | from／to／reason | `{ transition: action, transitionId }` |
| `comment.create`／`delete` | `services/comments.ts` | body 前 50 字 | 所屬工單的 project_id | — | `{ ticketId }` |

- `changes` 計算方式：比較鎖定時讀到的前值與請求值，只收錄 `!==` 的欄位（`dueDate` 以字串比較）；`description` 的前後值各截斷為前 200 字。`changes` 為空時不寫入紀錄，但仍照常更新。`updateProject` 需要先以 `FOR UPDATE` 讀出前值，目前是直接 `update … returning`，要調整。
- 連帶刪除（專案刪除時的工單、評論與歷程，以及工單刪除時的評論與歷程）只記錄最上層事件，不逐筆記錄。
- 只能新增的保證：不註冊任何 `PUT`／`PATCH`／`DELETE /api/audit-logs*` 路由，未註冊的方法與路徑組合由 Fastify 回 404。資料庫層不加觸發器（見 Risks）。
- *替代方案*：
  - Fastify `onResponse` hook 統一記錄：在交易之外執行，取不到前後值，也可能漏記或誤記，不採用。
  - DB 觸發器：取不到操作者與 IP，且 PGlite 需另外驗證 plpgsql，不採用。
  - Outbox 加非同步寫入：本規模不需要。

### D7. 稽核查詢 API

- `GET /api/audit-logs`：`protectedRoute(authenticate, 'audit:read')`，query 為 `auditQuerySchema`。這個 schema 延伸自 `searchQuerySchema`，`page`、`pageSize`、`q` 的規則相同。
  - `actorId`、`targetId`、`projectId` 為 UUID。
  - `action`、`targetType` 以逗號分隔多值，重用 C1 的 `commaSeparated` 並 enum 化。
  - `from`、`to` 為 `z.iso.datetime({ offset: true })`，以 `refine` 檢查 `from <= to`；違反時 `path` 為 `from`。
- 查詢：`and(...)` 組合條件，`q` 以 `or(containsText(target_label), containsText(actor_name), containsText(reason))` 比對，重用 `lib/like.ts`。排序為 `occurred_at DESC, id DESC`。交易設定與 `listTickets` 相同：`repeatable read`、`read only`。
- `AuditLogDTO`：`{ id, occurredAt, actor: { id, name, role } | null, action, targetType, targetId, targetLabel, projectId, fromStatus, toStatus, reason, details, ip }`。`actor` 由快照欄位組成；`actor_id` 為 null 且 `actor_name` 也為 null 時（登入失敗），`actor` 回傳 null。

### D8. 共用層新增內容（`@sdd/shared`）

- `enums.ts`：
  - `TICKET_STATUSES` 改為 7 個值，`TICKET_STATUS_LABELS` 為：草稿、已送審、審核中、已核准、已駁回、處理中、已完成。
  - 新增 `TRANSITION_ACTIONS` 與 `TRANSITION_LABELS`：送出審批、開始審核、核准、駁回、退回補件、開始處理、標記完成。
  - 新增 `AUDIT_ACTIONS` 與 `AUDIT_ACTION_LABELS`：
    - `auth.login` 登入成功、`auth.login_failed` 登入失敗、`auth.logout` 登出
    - `project.create` 建立專案、`project.update` 更新專案、`project.delete` 刪除專案
    - `ticket.create` 建立工單、`ticket.update` 更新工單、`ticket.delete` 刪除工單、`ticket.transition` 工單狀態轉換
    - `comment.create` 新增評論、`comment.delete` 刪除評論
  - 新增 `AUDIT_TARGET_TYPES` 與 `AUDIT_TARGET_TYPE_LABELS`：使用者、專案、工單、評論。
- `workflow.ts`：見 D1。
- `schemas/workflow.ts`：`transitionBodySchema(action)`、`ticketTransitionDTOSchema`。
- `schemas/audit.ts`：`auditQuerySchema`、`auditLogDTOSchema`。
- `schemas/common.ts`：`ERROR_CODES` 新增 `INVALID_TRANSITION`、`TICKET_LOCKED`。
- `schemas/ticket.ts`：`updateTicketSchema` 移除 `status`。

### D9. 前端（`apps/web`）

- **狀態呈現**：`Badge.tsx` 與 `global.css` 新增 7 種 `badge-status-*` 樣式，移除 `open`，色彩須通過對比檢查。工單列表的狀態複選篩選直接列舉 `TICKET_STATUSES`。
- **工單表單**：`TicketFormPage` 移除狀態欄位。編輯模式依 `EDITABLE_FIELDS[ticket.status]` 停用其他欄位，並顯示「此狀態下無法修改」；送出時只帶可修改且已變更的欄位。
- **工單詳情**：`TicketDetailPage` 新增以下元件：
  - `TransitionPanel`：依 `availableTransitions` 顯示按鈕。主要動作用 primary 樣式，駁回與退回用 danger 樣式。行動版按鈕寬度 100%，觸控目標 ≥44px。
  - `TransitionDialog`：沿用 `ConfirmDialog` 的樣式與焦點管理，另有原因 textarea。必填時先在前端驗證，失敗顯示「請輸入原因」。
  - `TransitionTimeline`：使用 `<ol>`，每筆含動作標籤、`StatusBadge` 前後狀態、操作者與 `RoleBadge`、`formatDateTime`、純文字原因。
  - `ReturnedBanner`：狀態為 `draft` 且最後一筆歷程為 `return` 時顯示。
  - 「編輯」「刪除」改用 `canEditTicket`、`canDeleteTicket`。
- **資料流**：
  - 新增 query key `['transitions', id]`。
  - 轉換成功後以回應的 `ticket` 更新 `['ticket', id]`，並 invalidate `['transitions', id]`、`['tickets']`、`['audit-logs']`。
  - 遇到 409 時顯示 toast，並 refetch 工單與歷程。
- **稽核日誌頁**：
  - 路由 `/audit-logs`，對應 `AuditLogsPage`。導覽項目以 `hasRolePermission(user.role, 'audit:read')` 決定是否顯示。
  - 篩選狀態以 `useSearchParams` 為唯一來源，關鍵字 300ms debounce，與 C1-D8 相同。
  - 日期換算：日期輸入以本地時區換算，`from = new Date(y, m, d).toISOString()`，`to = 結束日 + 1 天 00:00 的 ISO 字串`。
  - 版面：≥768px 用表格，<768px 用卡片。欄位差異以 `<details>` 展開。
  - API 回 403 時顯示「您沒有檢視稽核日誌的權限」。
- **「待審核」捷徑**：具 `ticket:review` 的角色，導覽多一個「待審核」，連到 `/tickets?status=submitted,in_review`，不需新增 API。
- **API client**：新增 `api.tickets.transition(id, action, body)`、`api.tickets.transitions(id)`、`api.auditLogs.list(params)`；MSW handlers 對應擴充。

### D10. 冪等種子資料擴充

- 既有 12 張工單：`seed-data.ts` 中原本的 `open` 改為 `draft`，或省略、讓預設值生效；`in_progress` 與 `done` 不變。這樣新環境的種子結果，會與「從 C1 資料庫遷移」的結果一致。既有工單不補建歷程。
- 新增 8 張工單 `seedId(3, 13..20)`，各附歷程。歷程 ID 為 `seedId(5, n)`，時間固定在 2026-12-12 至 2026-12-18。

| # | 專案 | 標題 | 類型／優先度 | reporter → assignee | 最終狀態 | 歷程（操作者） |
|---|---|---|---|---|---|---|
| 13 | OPS | 申請採購備援伺服器 | request／high | member → — | `submitted` | submit（member） |
| 14 | HR | 申請年度教育訓練預算 | request／medium | member2 → — | `in_review` | submit（member2）、start_review（manager） |
| 15 | WEB | 新增無障礙檢測流程 | task／medium | member → —（未指派，示範 start_work 前置條件） | `approved` | submit、start_review（manager）、approve（manager） |
| 16 | HR | 申請購買專業軟體授權 | request／high | member2 → — | `rejected` | submit、start_review（manager）、reject（manager，「預算不足，本季不予採購」） |
| 17 | OPS | 申請增加雲端儲存空間 | request／urgent | member → — | `submitted` | submit、return（manager，「請補上預估用量與費用」）、submit |
| 18 | WEB | 首頁載入效能優化 | task／high | manager → member | `in_progress` | submit（manager）、start_review（admin）、approve（admin，示範職責分離）、start_work（member） |
| 19 | OPS | 更新防火牆規則 | task／medium | member2 → member | `done` | submit、start_review（manager）、approve（manager）、start_work（member）、complete（member） |
| 20 | HR | 申請遠端辦公設備 | request／low | member → — | `draft`（被退回） | submit、start_review（manager）、return（manager，「請附上設備規格與報價」） |

- 稽核範例（`seedId(6, n)`，固定時間）：
  - 第 13–20 張各一筆 `ticket.create`。
  - 上表每筆歷程對應一筆 `ticket.transition`。
  - `auth.login`：admin、manager、member 各一筆。
  - `auth.login_failed` 一筆，email 為 `member@example.com`。
  - `ticket.update` 一筆：第 20 張的 `priority` 由 `medium` 改為 `low`。
  - 新增評論 2 則（第 16、20 張）及對應的 `comment.create`。
- 寫入順序：users → projects → tickets → comments → ticket_transitions → audit_logs。全部以 `onConflictDoNothing({ target: id })` 寫入；`actor_id` 與 `author_id` 以既有的 `resolveSeedId` 對應。使用者若已手動轉換某張種子工單，不會被覆寫，對應的種子歷程也已存在，不會重複寫入。

### D11. 給 Change 3（通知與儀表板）的擴充點

| 事件點 | 程式位置（同一交易內） | 可取得資料 | 建議通知對象 |
|---|---|---|---|
| `submit` | `transitionTicket` 第 7 步之後 | `ticket`、`transition`、`actor` | 全部 admin 與 manager，排除操作者與 reporter |
| `start_review` | 同上 | 同上 | reporter |
| `approve`、`reject`、`return` | 同上 | 同上，含 `reason` | reporter；`approve` 另通知 assignee |
| `start_work`、`complete` | 同上 | 同上 | reporter |
| 指派變更（`changes.assigneeId`） | `updateTicket` 的 `recordAudit` 之後 | `changes.assigneeId.to` | 新 assignee |
| `comment.create` | `createComment` | `ticketId`、作者 | reporter 與 assignee，排除作者 |

- 建議做法：Change 3 新增 `services/notifications.ts`，在上述位置於同一個 `tx` 內呼叫 `notify(tx, …)`，也可以讓 `recordAudit` 回傳的紀錄作為輸入。通知與資料變更同時成功或同時回滾。本輪**不**預先建立 hook 或事件匯流排。
- 儀表板資料來源：
  - 各狀態數量：`tickets.status`。
  - 審批時效：`ticket_transitions` 中同一工單 `submit` 到 `approve`／`reject` 的 `created_at` 差值；有退回時以最後一次 `submit` 起算。
  - 活動量：`audit_logs` 以 `occurred_at::date` 與 `action` 分組。
  - 待審數：`status IN ('submitted','in_review')`。

### D12. 測試策略

| 層級 | 位置 | 新增／更新 |
|---|---|---|
| 單元 | `packages/shared/test` | 新增：<br>- 16 動作 × 4 角色矩陣表。<br>- `can()` 的 submit 與 work 擁有權、review 職責分離。<br>- `canTransitionFrom` 7 動作 × 7 狀態。<br>- `availableTransitions` 4 角色 × 7 狀態 × 3 關係，對照 D2 表。<br>- `EDITABLE_FIELDS` 與 `lockedFields`。<br>- `canEditTicket`、`canDeleteTicket`。<br>- `transitionBodySchema` 的必填與選填、trim、長度、strict。<br>- `auditQuerySchema` 的多值、時間區間與 from > to。<br>- 每個新列舉都有中文標籤。 |
| API 整合 | `apps/api/test/integration` | 新增 `workflow.test.ts`：ticket-workflow 每個 scenario，以及 access-control「審批操作權限」與「授權檢查順序」新增的 scenario。<br>新增 `audit-log.test.ts`：audit-log 每個 scenario，含同交易回滾，做法是測試中對 `audit_logs` 加上 `CHECK (false) NOT VALID` 約束，讓稽核寫入失敗。<br>新增 `migration-0001.test.ts`：先以只含 0000 的暫存 journal 遷移並寫入舊狀態，再套用完整資料夾。<br>更新 `rbac-matrix.test.ts`：加入 7 個轉換端點 × 5 個帳號加上未登入，並檢查被拒絕時工單、歷程、稽核的筆數不變。<br>更新 `bootstrap.test.ts`：種子冪等（含新表）與七種狀態皆有資料。<br>更新 `project-ticket.test.ts`：移除 `open` 與 PATCH `status` 的用法。 |
| 前端 | `apps/web/test` | 新增 `workflow.test.tsx`：<br>- 依角色與狀態顯示按鈕，含職責分離。<br>- 退回原因必填。<br>- 送出審批成功後的徽章、按鈕與 toast。<br>- 對話框取消。<br>- 時間軸與退回提示。<br>- 無歷程。<br>- 核准後的編輯表單停用欄位。<br>新增 `audit-logs.test.tsx`：<br>- 篩選同步網址。<br>- member 看不到入口，直接造訪時顯示無權限。<br>- 卡片與表格的 class 依 viewport 切換，方式沿用 C1 的作法。<br>更新既有測試的狀態值與標籤。 |
| 系統煙霧 | Compose | 從空卷 `up` 後執行：<br>1. member 登入，建立工單並 `submit`。<br>2. manager `start_review`，接著 `return`。<br>3. member 修改後再 `submit`。<br>4. manager `start_review`，接著 `approve`。<br>5. 指派負責人後，執行 `start_work`、`complete`。<br>6. admin 查詢 `GET /api/audit-logs?targetId=…`，預期 8 筆轉換加 1 筆建立加 1 筆更新等。<br>7. `restart app`，確認不重複遷移、不重複種子。<br>8. `down -v`。 |

## Risks / Trade-offs

- [**BREAKING** API：`PATCH status` 與 `?status=open` 失效] → 本專案唯一的客戶端是同倉庫前端，與後端同步更新；README 的 API 表也一併更新；Change 1 測試在本輪改寫。
- [Migration 由 drizzle-kit 產生的語句順序可能先加 CHECK 再轉資料] → D5 規定手動調整順序，並以 `migration-0001.test.ts` 驗證舊資料轉換；C1 的 compose 資料卷升級也列入煙霧測試。
- [稽核與業務同交易，稽核失敗會讓業務操作失敗] → 選擇一致性優先於可用性，並以整合測試驗證回滾；稽核表只有簡單 INSERT，失敗機率低。
- [稽核表只能新增，但資料庫層沒有防竄改] → API 層不提供修改與刪除；DB 觸發器或雜湊鏈列為範圍外（proposal Out of Scope）。README 註明有資料庫存取權的人仍可修改。
- [稽核資料量成長] → 已建立 `occurred_at` 與篩選欄位索引，分頁上限 100；保存期限與封存列為範圍外。
- [`ip` 在 Compose 與預覽代理後方是代理位址] → 本輪不啟用 `trustProxy`，避免 `X-Forwarded-For` 被偽造；README 註明此限制。
- [職責分離讓「只有一位審批者」的情境卡住，例如 manager 自己的工單] → 種子資料有 admin 與 manager 兩位審批者可以互審；admin 不例外，維持規則一致。
- [登入失敗記錄嘗試的 Email，可能包含使用者打錯的個資] → 只有 admin 與 manager 可讀；長度截斷為 254；不記錄密碼。
- [前端依 `availableTransitions` 顯示按鈕，但狀態可能被他人改變] → 伺服器在取得列鎖之後重新判斷；前端收到 409 時重新載入工單。

## Migration Plan

- 升級既有環境：在 C1 的 compose 資料卷上 `docker compose up --build`，`main.ts` 會自動套用 `0001`（`open` 轉為 `draft`，建立新表），seed 只補上第 13–20 張工單、歷程與稽核範例，不改動既有紀錄。
- 全新環境：`0000`、`0001` 依序套用，結果與升級環境相同。
- 回滾：本專案只有本機與預覽環境，以 `docker compose down -v` 清除資料卷，再切回 Change 1 版本重建即可。不提供 down migration，因為 `draft` 無法無損還原為 `open`。
