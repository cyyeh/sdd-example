# user-auth Specification

## Purpose

提供本機帳號密碼認證：使用者以 Email 與密碼登入取得具時效的工作階段，系統據此辨識每個 API 請求的身分，並支援登出與查詢目前使用者；不依賴任何外部身分提供者。

## Requirements

### Requirement: 帳號密碼登入
系統 SHALL 提供 `POST /api/auth/login`，接受 `{ email, password }`。Email 比對 MUST 不分大小寫且忽略前後空白。驗證成功時回應 200 與使用者摘要 `{ user: { id, email, name, role } }`，並以 Cookie 建立工作階段。回應內容 MUST NOT 包含密碼或密碼雜湊。

#### Scenario: 正確帳密登入成功
- **WHEN** 已存在的使用者以正確 Email 與密碼呼叫 `POST /api/auth/login`
- **THEN** 回應 200，body 含 `user.id`、`user.email`、`user.name`、`user.role`
- **AND** 回應帶有 `Set-Cookie: sdd_session=<token>`，屬性含 `HttpOnly`、`SameSite=Lax`、`Path=/`
- **AND** body 中不存在 `password` 或 `passwordHash` 欄位

#### Scenario: Email 大小寫不同仍可登入
- **WHEN** 使用者以 `ADMIN@Example.com` 登入，而帳號登記為 `admin@example.com`
- **THEN** 回應 200 並登入該帳號

#### Scenario: 密碼錯誤
- **WHEN** 以存在的 Email 搭配錯誤密碼登入
- **THEN** 回應 401，`error.code` 為 `INVALID_CREDENTIALS`，且不設定工作階段 Cookie

#### Scenario: 帳號不存在時不洩漏帳號是否存在
- **WHEN** 以不存在的 Email 登入
- **THEN** 回應 401，`error.code` 與 `error.message` 和「密碼錯誤」情境完全相同

#### Scenario: 欄位格式錯誤
- **WHEN** 請求缺少 `password` 或 `email` 不是合法 Email
- **THEN** 回應 400，`error.code` 為 `VALIDATION_ERROR`

### Requirement: 工作階段權杖驗證
系統 SHALL 以伺服器簽章的權杖識別工作階段，有效期 8 小時。受保護的 API MUST 依序從 `Authorization: Bearer <token>` 標頭或 `sdd_session` Cookie 取得權杖；權杖缺少、簽章不符或已過期時 MUST 回應 401 `UNAUTHENTICATED`。

#### Scenario: 以 Cookie 存取受保護 API
- **WHEN** 已登入的客戶端帶著 `sdd_session` Cookie 呼叫 `GET /api/projects`
- **THEN** 請求以該使用者身分處理並回應 200

#### Scenario: 以 Bearer 標頭存取受保護 API
- **WHEN** 客戶端帶著 `Authorization: Bearer <登入取得的權杖>` 呼叫受保護 API
- **THEN** 請求以該使用者身分處理

#### Scenario: 權杖遭竄改
- **WHEN** 客戶端送出簽章被修改過的權杖
- **THEN** 回應 401，`error.code` 為 `UNAUTHENTICATED`

#### Scenario: 權杖過期
- **WHEN** 客戶端送出簽發超過 8 小時的權杖
- **THEN** 回應 401，`error.code` 為 `UNAUTHENTICATED`

### Requirement: 身分以資料庫現況為準
每個已認證請求 SHALL 以權杖中的使用者 ID 重新讀取資料庫中的使用者與角色；使用者已不存在時 MUST 回應 401，角色變更 MUST 在下一個請求立即生效，不需重新登入。

#### Scenario: 角色變更立即生效
- **WHEN** 使用者以 `member` 角色登入後，其角色在資料庫中被改為 `viewer`，接著以同一權杖建立工單
- **THEN** 回應 403，`error.code` 為 `FORBIDDEN`

#### Scenario: 使用者已被刪除
- **WHEN** 權杖對應的使用者已從資料庫刪除後再呼叫受保護 API
- **THEN** 回應 401，`error.code` 為 `UNAUTHENTICATED`

### Requirement: 登出
系統 SHALL 提供 `POST /api/auth/logout`，回應 204 並以過期 Cookie 清除 `sdd_session`。此端點 MUST 在未登入時也回應 204（冪等）。

#### Scenario: 登出清除工作階段
- **WHEN** 已登入的客戶端呼叫 `POST /api/auth/logout`
- **THEN** 回應 204，`Set-Cookie` 將 `sdd_session` 設為空值並已過期
- **AND** 客戶端接著僅以 Cookie 呼叫 `GET /api/auth/me` 時回應 401

#### Scenario: 未登入時登出
- **WHEN** 未帶任何權杖呼叫 `POST /api/auth/logout`
- **THEN** 回應 204

### Requirement: 查詢目前使用者
系統 SHALL 提供 `GET /api/auth/me`，已登入時回應 200 `{ user: { id, email, name, role } }`，未登入時回應 401 `UNAUTHENTICATED`。

#### Scenario: 已登入查詢自己
- **WHEN** 以 `manager@example.com` 登入後呼叫 `GET /api/auth/me`
- **THEN** 回應 200，`user.email` 為 `manager@example.com`、`user.role` 為 `manager`

#### Scenario: 未登入查詢
- **WHEN** 未帶權杖呼叫 `GET /api/auth/me`
- **THEN** 回應 401，`error.code` 為 `UNAUTHENTICATED`

### Requirement: 密碼安全儲存
系統 SHALL 僅儲存加鹽的單向密碼雜湊，MUST NOT 儲存或記錄明文密碼；任何 API 回應與應用程式日誌 MUST NOT 出現密碼或其雜湊。

#### Scenario: 資料庫不含明文密碼
- **WHEN** 種子資料建立測試帳號後檢查 `users` 資料
- **THEN** 密碼欄位內容不等於明文密碼，且同一密碼的兩個帳號雜湊值不同

#### Scenario: 使用者清單不含雜湊
- **WHEN** 已登入使用者呼叫 `GET /api/users`
- **THEN** 每筆資料只含 `id`、`email`、`name`、`role`，不含任何密碼相關欄位

### Requirement: 使用者清單
系統 SHALL 提供 `GET /api/users`，供任何已登入使用者取得全部使用者摘要（用於指派負責人與顯示名稱），依 `name` 排序，回應 `{ items: [{ id, email, name, role }] }`；未登入 MUST 回應 401。

#### Scenario: 檢視者也可取得使用者清單
- **WHEN** 以 `viewer` 角色登入後呼叫 `GET /api/users`
- **THEN** 回應 200，`items` 包含所有種子使用者

#### Scenario: 未登入取得使用者清單
- **WHEN** 未帶權杖呼叫 `GET /api/users`
- **THEN** 回應 401，`error.code` 為 `UNAUTHENTICATED`
