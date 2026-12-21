# Tasks

> 負責人標記：〔BD〕Builder，〔RV〕Reviewer。
> - 規格見 `specs/`，做法見 `design.md`，以 D1–D12 引用；Change 1 的設計以 C1-Dn 引用。
> - 安裝依賴一律用 `npm ci --include=dev`，因為環境預設 `NODE_ENV=production`。
> - 不可修改 `apps/api/drizzle/0000_mvp_baseline.sql`。
> - 新檔名不可含 password、secret 等字樣。

## 1. 共用層：狀態機、權限矩陣、schema〔BD〕

- [x] 1.1 依 D8 更新 `enums.ts`：
  - 7 種狀態與繁中標籤。
  - `TRANSITION_ACTIONS` 與 `TRANSITION_LABELS`。
  - `AUDIT_ACTIONS` 與 `AUDIT_ACTION_LABELS`。
  - `AUDIT_TARGET_TYPES` 與 `AUDIT_TARGET_TYPE_LABELS`。

  `ERROR_CODES` 新增 `INVALID_TRANSITION`、`TICKET_LOCKED`。驗證：單元測試斷言每個新列舉值都有中文標籤。
- [x] 1.2 依 D2 擴充 `permissions.ts`：
  - 新增 4 個動作，總數 16。
  - `can()` 加入 `ticket:submit`（reporter）、`ticket:work`（assignee）的擁有權判斷。
  - `ticket:review` 加入職責分離：reporter 為本人時回傳 false。

  驗證：單元測試以表格逐一斷言 16 個動作 × 4 個角色，並涵蓋 `can()` 的 submit、work 擁有權與 review 職責分離。
- [x] 1.3 依 D1 新增 `workflow.ts`，包含 `TRANSITIONS`、`EDITABLE_FIELDS`、`TERMINAL_STATUSES`、`canTransitionFrom`、`availableTransitions`、`lockedFields`、`canEditTicket`、`canDeleteTicket`。驗證：單元測試涵蓋
  - 7 動作 × 7 狀態的 `canTransitionFrom`。
  - 4 角色 × 7 狀態 × 3 關係的 `availableTransitions`，對照 D2 轉換權限表。
  - 依狀態的可修改欄位。
  - member 只能在 `draft` 刪除。
- [x] 1.4 依 D8 新增 `schemas/workflow.ts`（`transitionBodySchema(action)`、`ticketTransitionDTOSchema`）與 `schemas/audit.ts`（`auditQuerySchema`、`auditLogDTOSchema`），並從 `updateTicketSchema` 移除 `status`。驗證：單元測試涵蓋
  - reject 與 return 的原因必填，空白經 trim 後視為未填。
  - 長度上限 1000。
  - 未知欄位回 400。
  - `action` 與 `targetType` 的逗號多值。
  - `from` 晚於 `to` 時回 400。
  - `PATCH` 含 `status` 時回 400。

## 2. 資料庫 schema 與 migration〔BD〕

- [x] 2.1 依 D5 更新 `apps/api/src/db/schema.ts`：
  - `tickets.status` 預設 `draft`，CHECK 改為 7 個值。
  - 新增 `ticket_transitions` 與 `audit_logs`，含具名 CHECK、FK 刪除行為與索引。

  以 `drizzle-kit generate --name approval_workflow_audit_log` 產生 `0001` SQL 與 snapshot，再依 D5 手動調整語句順序：DROP CHECK → UPDATE open→draft → SET DEFAULT → ADD CHECK → 建立新表。驗證：`0001_*.sql` 含上述順序與 `ON DELETE CASCADE`／`SET NULL` 子句，`npm run typecheck` 通過。
- [x] 2.2 新增 `test/integration/migration-0001.test.ts`：以只含 0000 的暫存 journal 遷移，寫入 `open`、`in_progress`、`done` 三張工單，再套用完整資料夾。驗證：狀態依序為 `draft`、`in_progress`、`done`，歷程為空，`status` 預設值為 `draft`，CHECK 拒絕 `open`；重複執行 migrate 時遷移紀錄筆數不變。

## 3. 稽核寫入基礎與既有寫入流程埋點〔BD〕

- [x] 3.1 依 D6 新增 `services/audit.ts`（`recordAudit`），並在 `plugins/auth.ts` 新增 `auditActor(request)`。把 projects、tickets、comments 服務的操作者參數改為 `AuditActor`。驗證：`npm run typecheck` 通過，Change 1 既有測試不需修改語意即可通過。
- [x] 3.2 在 `routes/auth.ts` 埋點：
  - `auth.login`、`auth.login_failed`（`details.email`）。
  - `auth.logout`：只在權杖有效且使用者存在時記錄。

  在 projects、tickets、comments 服務的同一交易內埋點：
  - `create`、`update`、`delete`。
  - update 的 `details.changes` 只收錄實際變更的欄位，`description` 截斷為 200 字；沒有變更時不記錄。
  - `updateProject` 改為先以 `FOR UPDATE` 讀出前值。

  驗證：新增 `test/integration/audit-log.test.ts`，涵蓋「稽核事件範圍」「稽核紀錄欄位」「稽核事件細節」「稽核與資料變更同交易」的全部 scenario，其中回滾以 `CHECK (false) NOT VALID` 模擬稽核寫入失敗；並斷言任何紀錄都不含密碼字串與權杖。

## 4. 審批轉換 API、欄位鎖定與歷程〔BD〕

- [x] 4.1 依 D3 實作 `services/workflow.ts` 的 `transitionTicket`：
  - 以 `FOR UPDATE` 鎖定工單後，再次檢查權限。
  - 狀態不符時回 409 `INVALID_TRANSITION`，`path` 為 `status`。
  - `start_work` 未指派負責人時回 409，`path` 為 `assigneeId`。
  - 更新狀態與 `updated_at`，寫入 `ticket_transitions`，含 `actor_role` 快照。
  - 呼叫 `recordAudit`，動作為 `ticket.transition`。

  在 `routes/` 以迴圈註冊 7 條 `POST /api/tickets/:id/transitions/:action`，沒有 body 時視為 `{}`。新增 `GET /api/tickets/:id/transitions`。`plugins/errors.ts` 新增兩個 409 錯誤碼。驗證：新增 `test/integration/workflow.test.ts`，涵蓋
  - ticket-workflow 的「狀態轉換矩陣」「轉換端點」「退回補件與重新送審」「駁回」「開始處理需已指派負責人」「審批歷程查詢」「並行轉換一致性」全部 scenario。
  - 「無 body」與 `{}` 兩種請求。
- [x] 4.2 依 D4 實作 `updateTicket` 的欄位鎖定（409 `TICKET_LOCKED`，details 逐欄列出，且不做部分更新），以及 `deleteTicket` 的 member 狀態限制。刪除工單時須連帶刪除歷程，但保留稽核紀錄。驗證：`workflow.test.ts` 涵蓋 ticket-workflow「依狀態鎖定欄位」，以及 ticket-management「更新工單」「刪除工單」「狀態僅能經由審批轉換變更」「建立工單」的全部 scenario；`audit-log.test.ts` 涵蓋「稽核紀錄僅可新增」。
- [x] 4.3 更新 `rbac-matrix.test.ts`：
  - 加入 7 個轉換端點 × admin、manager、member、member2、viewer、未登入，涵蓋 reporter、assignee、他人與職責分離的情境。
  - 被拒絕時，工單、歷程、稽核的筆數皆不變。
  - 加入 access-control「審批操作權限」與「授權檢查順序」新增的 scenario。

  同時更新 `project-ticket.test.ts` 等既有測試中使用 `open` 或 `PATCH status` 的部分。驗證：`npm run test:integration` 全數通過。

## 5. 稽核查詢 API〔BD〕

- [x] 5.1 依 D7 實作 `GET /api/audit-logs`：
  - 權限為 `audit:read`。
  - 篩選參數：`actorId`、`action`、`targetType`、`targetId`、`projectId`、`from`、`to`、`q`。
  - 排序為 `occurred_at DESC, id DESC`，含分頁。
  - 回應為 `AuditLogDTO`。

  驗證：`audit-log.test.ts` 涵蓋「稽核日誌查詢與篩選」「稽核日誌讀取權限」的全部 scenario，包括 member 與 viewer 回 403、未登入回 401、`%` 依字面比對、`DELETE /api/audit-logs/:id` 回 404。

## 6. 冪等種子資料〔BD〕

- [x] 6.1 依 D10 更新 `seed-data.ts` 與 `seed.ts`：
  - 既有工單的 `open` 改為 `draft`。
  - 新增第 13–20 張工單、對應的歷程、2 則評論與稽核範例，皆使用固定 ID。
  - 寫入順序為 users → projects → tickets → comments → transitions → audit_logs，全部使用 `onConflictDoNothing`。

  驗證：更新 `bootstrap.test.ts`，涵蓋 platform-bootstrap「冪等種子資料」的全部 scenario，包括新表的筆數、七種狀態皆有資料、第 17 張的歷程為 submit → return → submit。

## 7. 前端：狀態模型、審批操作與歷程〔BD〕

- [x] 7.1 依 D9 更新以下項目：
  - 7 種狀態的徽章樣式。
  - 工單列表的狀態篩選選項與中文標籤。
  - `TicketFormPage`：移除狀態欄位，依 `EDITABLE_FIELDS` 停用欄位並顯示「此狀態下無法修改」，只送出可修改的欄位。
  - API client 與 MSW handlers 新增轉換、歷程、稽核端點。
  - 導覽列新增「待審核」捷徑。

  驗證：既有前端測試更新為新的狀態值與標籤後全數通過；新增測試涵蓋 web-ui「繁體中文介面」「工單表單」，含核准後編輯表單停用欄位的 scenario。
- [x] 7.2 依 D9 在工單詳情頁新增 `TransitionPanel`、`TransitionDialog`、`TransitionTimeline`、`ReturnedBanner`，並把「編輯」「刪除」改用 `canEditTicket`、`canDeleteTicket`。轉換遇到 409 時顯示提示並重新載入工單。驗證：新增 `apps/web/test/workflow.test.tsx`，涵蓋 web-ui「審批操作介面」「審批歷程時間軸」「依角色顯示操作」的全部 scenario。
- [x] 7.3 依 D9 新增 `/audit-logs` 頁面：
  - 篩選條件同步至網址，日期以本地整日範圍換算 `from`、`to`。
  - ≥768px 以表格、<768px 以卡片呈現，欄位差異可展開。
  - 導覽入口只在具 `audit:read` 權限時顯示；遇到 403 時顯示無權限訊息。

  驗證：新增 `apps/web/test/audit-logs.test.tsx`，涵蓋 web-ui「稽核日誌頁面」的全部 scenario。

## 8. 文件〔BD〕

- [x] 8.1 更新 `README.md`：
  - 狀態機圖與轉換表，或指向主規格。
  - 四角色可執行的審批操作。
  - 新增的 API：轉換、歷程、稽核查詢。
  - 稽核日誌頁面與種子示範工單：第 13–20 張的標題與情境。
  - 已知限制：`ip` 為代理位址，資料庫層沒有防竄改。

  驗證：README 列出的端點與 design.md D3、D7 一致，且其中描述的示範情境可以用種子帳號操作。

## 9. 驗證〔RV〕

- [x] 9.1 執行 `npm ci --include=dev && npm run typecheck && npm run build && npm test`。驗證：Change 1 的既有測試（已依新狀態模型更新）與本輪新增的單元、整合、前端測試全數通過，回報各類通過數。
- [x] 9.2 執行 `npx openspec validate add-approval-workflow-audit-log --strict` 與 `npm run spec:validate`。驗證：皆通過，且 tasks.md 第 1–8 組已全部勾選。
- [x] 9.3 依 D12 執行 Compose 煙霧測試：
  1. 從空卷 `docker compose up -d --build`。
  2. 以 curl 走完「建立 → 送審 → 開始審核 → 退回 → 修改 → 重送 → 開始審核 → 核准 → 指派 → 開始處理 → 完成」。
  3. admin 以 `targetId` 查詢稽核，預期包含全部轉換與更新紀錄。
  4. member 查詢稽核，預期 403。
  5. `restart app`，確認不重複遷移、不重複種子。
  6. 在保留 Change 1 資料卷的情況下升級，確認 `open` 轉為 `draft`。
  7. `down -v`。

  驗證：每一步的狀態碼與預期相符。
- [x] 9.4 在預覽環境以 320、375、1280px 檢查工單詳情（審批面板、對話框、時間軸）與稽核日誌頁。驗證：沒有水平捲動、觸控目標 ≥44px、主控台沒有錯誤，且 RBAC 與狀態機邊界沒有越權路徑。

## Workflow follow-up

- 〔Architect〕Reviewer 確認第 9 組全部通過後，執行 sync：把 delta specs 同步回 `openspec/specs/`，預期新增 `ticket-workflow`、`audit-log`，並更新 4 份既有規格。
- 〔Architect〕執行 `openspec archive add-approval-workflow-audit-log`，再以 `openspec validate --all --strict` 與 `--archived` 確認無誤。
- 〔Architect〕分享成果到專案，並通知「站內通知與統計儀表板演進（Change 3）」：說明更新後的主規格、審批事件點（D11）、稽核資料結構（D5、D6）與新增的 API。
