# Tasks

> 負責人標記：〔BE〕Backend_Builder，〔FE〕Frontend_Builder，〔RV〕Reviewer，〔AR〕Architect。
> - 規格見 `specs/`，做法見 `design.md`（D1–D9）；Change 2 設計以 C2-Dn 引用。
> - 安裝依賴一律用 `npm ci --include=dev`（或 `npm install --include=dev`），因環境預設 `NODE_ENV=production`。
> - 不可修改 `apps/api/drizzle/0000_*.sql`、`0001_*.sql`。
> - 新檔名不可含 password、secret 等字樣。
> - 種子固定 ID：通知 `seedId(7, n)`、投遞 `seedId(8, n)`。

## 1. 共用層：列舉、權限、schema〔BE〕

- [x] 1.1 依 D6／D5 更新 `packages/shared`：`NOTIFICATION_EVENT_TYPES`、通道、投遞狀態與繁中標籤；`ACTIONS` 增為 20（新增 `notification:read`、`notification:mark_read`、`notification:delivery_read`、`dashboard:read`）；`can()` 支援 `recipient` 擁有權。驗證：單元測試斷言每個新列舉有中文標籤，且 20×4 權限表與 delivery_read／dashboard:read 情境通過。
- [x] 1.2 新增 `schemas/notifications.ts`、`schemas/dashboard.ts`（query／DTO），並匯出。驗證：單元測試涵蓋 `unreadOnly`、分頁、投遞篩選非法值、dashboard summary 必要欄位形狀。

## 2. 資料庫 schema 與 migration〔BE〕

- [x] 2.1 依 D1 更新 `apps/api/src/db/schema.ts`，新增 `notifications`、`notification_deliveries`；以 drizzle-kit 產生 `0002_notifications_dashboard`，確認僅新增兩表與索引。驗證：`npm run typecheck` 通過；SQL 含 CASCADE／CHECK／索引。
- [x] 2.2 （建議）新增 `migration-0002.test.ts`：自空庫套用至 0002 後兩表存在且可插入一筆通知＋投遞。驗證：該測試通過；重複 migrate 筆數不變。

## 3. 通知服務、觸發與 API〔BE〕

- [x] 3.1 依 D2 實作 `services/notifications.ts`（`resolveRecipients`、`notifyEvent`），於 `workflow.transitionTicket`、`tickets.updateTicket`（assignee 變更）、`comments.createComment` 同交易呼叫。驗證：整合測試涵蓋 specs「通知觸發事件與收件人」「同交易回滾」「模擬投遞」全部 scenario（回滾可用 CHECK false NOT VALID）。
- [x] 3.2 依 D3 新增 `routes/notifications.ts`（列表、未讀計數、單筆／全部已讀、投遞查詢），掛入 `app.ts`；靜態路徑優先於 `/:id`。驗證：`notifications.test.ts` 涵蓋列表隔離、未讀計數、已讀冪等、標記他人 404、投遞 RBAC（403／401）。
- [x] 3.3 更新 `rbac-matrix.test.ts`：通知與投遞端點 × 五帳號＋未登入。驗證：被拒時通知／投遞筆數不變；`npm run test:integration` 相關檔通過。

## 4. 儀表板彙總 API〔BE〕

- [x] 4.1 依 D4 實作 `services/dashboard.ts` 與 `GET /api/dashboard/summary`。驗證：`dashboard.test.ts` 涵蓋四角色範圍、狀態分佈七鍵、pending 規則、approvalRate null／數值、recentActivity 來源差異。
- [x] 4.2 依 D8 擴充冪等 seed（通知＋三通道投遞）；更新 `bootstrap.test.ts`。驗證：連續兩次 seed 筆數不變；五帳號皆有通知；admin summary `ticketTotal` ≥ 1。

## 5. 前端：通知中心與導覽〔FE〕

- [x] 5.1 擴充 `api/client.ts` 與 MSW handlers；`AppShell` 加入通知入口與未讀徽章（含行動選單 44px）。驗證：`notifications.test.tsx` 涵蓋有未讀徽章、全部已讀後更新。
- [x] 5.2 實作 `NotificationsPage`（列表、空狀態、點擊已讀並跳轉工單、全部已讀）與投遞檢視頁（RBAC 入口／無權提示）。驗證：前端測試涵蓋跳轉、空狀態、member 無投遞入口與直接造訪拒絕；375px 無水平捲動斷言（沿用既有方式）。

## 6. 前端：統計儀表板〔FE〕

- [x] 6.1 實作 `DashboardPage`（KPI、狀態分佈、專案進度、待處理、近期活動），導覽加入「儀表板」；標籤用 shared 繁中。驗證：`dashboard.test.tsx` 涵蓋 admin KPI／分佈、member 範圍說明或數值、viewer 待處理空、375px 單欄。
- [x] 6.2 更新 README API／功能段落（通知、儀表板、模擬投遞非真實外送）。驗證：文件路徑與指令可對照實際路由。完整 SDD 迭代導覽仍由下一對話撰寫。

## 7. 驗證〔RV〕

- [x] 7.1 執行 `npm run typecheck`、`npm test`（含前兩輪回歸）、`npx openspec validate add-notifications-dashboard --strict`。驗證：全部通過；記錄測試總數。
- [x] 7.2 Compose 煙霧（空卷 up）：登入 → 觸發送審／評論產生通知 → 通知中心已讀 → 儀表板有數 → 投遞頁（admin）→ restart 不重複 seed。驗證：步驟可完成且無主控台致命錯誤。Reviewer 以空卷 API 走完功能步驟；本環境 headless Chrome 無法取得瀏覽器主控台，不阻擋歸檔。

## Workflow follow-up

- 〔AR〕Reviewer 通過後：OpenSpec sync／archive Change 3，分享至專案資料夾，並通知「一鍵啟動驗收、全流程測試與 SDD 文件」（附三輪歸檔路徑、新增 API、種子與測試指令）。
