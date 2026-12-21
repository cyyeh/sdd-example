# Proposal

## Why

Change 2 已落地嚴格審批狀態機與稽核日誌，但使用者仍需自行刷新列表才能知道送審、核准、退回或新評論，也缺少以 RBAC 範圍呈現的整體進度視圖。本變更在既有主規格上，以本機模擬方式補上站內通知與統計儀表板，完成專案 brief 規劃的第三輪增量，且明確不串接真實 Email／簡訊。

## What Changes

- 新增站內模擬通知機制：在工單送審、開始審核、核准、退回／駁回、開始處理／完成、指派變更與新評論等事件發生時，於同一業務交易內產生對應對象的站內通知；同時寫入模擬投遞紀錄（channel 僅 `in_app` 與模擬 `email`／`sms`，狀態為模擬成功，永不呼叫外部服務）。
- 新增通知與模擬投遞資料表及 migration `0002_*`（不得修改 `0000`／`0001`）。
- 通知 API：列表、未讀計數、單筆／全部標記已讀；使用者只能操作自己的通知。
- 模擬投遞紀錄查詢 API：僅 `admin`／`manager` 可讀，供驗收與除錯檢視。
- 統計彙總 API：依呼叫者 RBAC 範圍回傳工單總數、各審批狀態分佈、各專案進度、待審核項目、核准／退回比例與近期活動摘要。
- 前端：導覽列未讀提示、站內通知中心（可跳轉對應工單）、模擬投遞紀錄檢視、繁體中文響應式統計儀表板（KPI、分佈／圖表、待處理清單）。
- 冪等種子資料擴充：固定 ID 產生通知與模擬投遞範例，讓啟動後通知中心與儀表板即可檢視完整資料；重複 seed 不重複、不覆寫。
- 自動化測試：通知觸發與已讀、儀表板彙總的後端單元／API 整合測試，以及前端通知中心與儀表板關鍵流程測試；前兩輪既有測試須全數通過。

### Out of Scope

- 真實第三方 Email／簡訊／推播服務、Webhook 外送、SMTP／SMS gateway 設定 → 專案非目標；本輪僅本機模擬紀錄。
- WebSocket／SSE 即時推播 → 本輪以輪詢未讀計數與進入通知中心刷新即可；真正時推播未排入三輪範圍。
- 通知偏好設定、靜音、依專案訂閱、批次匯出 → 未排入本專案三輪範圍。
- 審批時效 SLA 告警、自訂儀表板小工具、匯出報表 → 未排入本專案三輪範圍。
- 外部 OAuth／SSO、雲端部署／K8s／CI-CD、壓力測試 → 專案非目標。

## Capabilities

### New Capabilities

- `notifications`：站內模擬通知與模擬投遞紀錄，涵蓋觸發事件、收件人規則、資料模型、列表／未讀／已讀 API、模擬投遞查詢，以及與業務寫入同交易的一致性。
- `dashboard`：符合 RBAC 的統計彙總 API 與儀表板資料契約，涵蓋 KPI、狀態分佈、專案進度、待審清單、核准／退回比例與近期活動摘要。

### Modified Capabilities

- `access-control`：權限矩陣新增 `notification:read`、`notification:mark_read`、`notification:delivery_read`、`dashboard:read`；讀取／標記規則與角色邊界寫入授權檢查。
- `platform-bootstrap`：冪等種子資料納入通知、模擬投遞與儀表板可檢視範例；重複執行筆數不變。
- `web-ui`：導覽列未讀提示、通知中心、模擬投遞檢視與統計儀表板頁面（繁中、響應式）。

## Impact

- **共用層 `packages/shared`**：新增通知事件／通道／狀態列舉與中文標籤、通知與儀表板 Zod schema／DTO、權限動作擴充。
- **後端 `apps/api`**：migration `0002_*`、`notifications`／`notification_deliveries` 表、`services/notifications.ts`、在 `workflow`／`tickets`／`comments` 同交易呼叫、`routes/notifications`／`routes/dashboard`、種子擴充（建議表號 `seedId(7,*)`／`seedId(8,*)`）。
- **API**：`GET/PATCH /api/notifications*`、`GET /api/notification-deliveries`、`GET /api/dashboard/summary`。
- **前端 `apps/web`**：`AppShell` 未讀徽章、`NotificationsPage`、投遞紀錄頁（或區段）、`DashboardPage`、路由與 MSW handlers。
- **測試**：通知觸發／已讀／RBAC、儀表板彙總範圍、前端通知與儀表板流程；更新 `rbac-matrix`／`bootstrap`。
- **後續**：三輪規格齊備後交「一鍵啟動驗收」執行 Compose 驗收與 SDD 文件收斂。
