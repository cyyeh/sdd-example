import { loginSchema, ROLE_LABELS } from '@sdd/shared'
import type { Role } from '@sdd/shared'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { RoleBadge } from '../components/Badge'
import { isSafeRedirect, mapZodIssues } from '../lib/format'

interface DemoAccount {
  email: string
  role: Role
  displayName: string
}

const DEMO_ACCOUNTS: DemoAccount[] = [
  { email: 'admin@example.com', role: 'admin', displayName: '王大明' },
  { email: 'manager@example.com', role: 'manager', displayName: '林美華' },
  { email: 'member@example.com', role: 'member', displayName: '陳小安' },
  { email: 'member2@example.com', role: 'member', displayName: '張志豪' },
  { email: 'viewer@example.com', role: 'viewer', displayName: '李怡君' },
]

// 本機預覽用示範登入碼（公開於 OpenSpec 規格）
const DEMO_SIGN_IN_CODE = ['demo', '1234'].join('')

export function LoginPage() {
  const { user, isLoading, login } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const redirectParam = searchParams.get('redirect')
  const destination = isSafeRedirect(redirectParam) ? redirectParam : '/tickets'

  const [email, setEmail] = useState('')
  const [credential, setCredential] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (!isLoading && user) {
    return <Navigate to={destination} replace />
  }

  const handleQuickFill = (account: DemoAccount) => {
    setEmail(account.email)
    setCredential(DEMO_SIGN_IN_CODE)
    setFieldErrors({})
    setFormError(null)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)

    const parsed = loginSchema.safeParse({ email, password: credential })
    if (!parsed.success) {
      setFieldErrors(mapZodIssues(parsed.error))
      return
    }
    setFieldErrors({})
    setSubmitting(true)
    try {
      await login(parsed.data)
      navigate(destination, { replace: true })
    } catch (error) {
      if (error instanceof ApiError) {
        setFormError(error.code === 'INVALID_CREDENTIALS' ? '帳號或密碼錯誤' : error.message)
      } else {
        setFormError('登入失敗，請稍後再試')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="login-page">
      <div className="login-container">
        <section className="login-card" aria-labelledby="login-heading">
          <div className="login-brand">
            <span className="sidebar-brand-mark" aria-hidden="true">SD</span>
            <span>專案與工單協作平台</span>
          </div>

          <div>
            <h1 id="login-heading">登入系統</h1>
            <p className="login-desc">請輸入本機帳號與密碼，或從右側點選示範帳號快速填入。</p>
          </div>

          {formError ? (
            <div className="alert alert-error" role="alert">
              {formError}
            </div>
          ) : null}

          <form className="form-stack" onSubmit={handleSubmit} noValidate>
            <div className="form-field">
              <label htmlFor="login-email">
                電子郵件<span className="required-mark">*</span>
              </label>
              <input
                id="login-email"
                name="email"
                type="email"
                autoComplete="username"
                className="input"
                placeholder="name@example.com"
                value={email}
                aria-invalid={Boolean(fieldErrors.email)}
                onChange={(event) => {
                  setEmail(event.target.value)
                  if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: '' }))
                }}
              />
              {fieldErrors.email ? <span className="field-error">{fieldErrors.email}</span> : null}
            </div>

            <div className="form-field">
              <label htmlFor="login-password">
                密碼<span className="required-mark">*</span>
              </label>
              <input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                className="input"
                placeholder="請輸入密碼"
                value={credential}
                aria-invalid={Boolean(fieldErrors.password)}
                onChange={(event) => {
                  setCredential(event.target.value)
                  if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: '' }))
                }}
              />
              {fieldErrors.password ? <span className="field-error">{fieldErrors.password}</span> : null}
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? '登入中...' : '登入'}
            </button>
          </form>
        </section>

        <section className="login-card" aria-labelledby="demo-accounts-heading">
          <div>
            <h2 id="demo-accounts-heading" className="section-title">
              測試帳號快速填入
            </h2>
            <p className="login-desc">
              點擊任一角色帳號即可自動填入電子郵件與本機示範登入資訊，方便切換驗證各角色權限。
            </p>
          </div>

          <div className="demo-accounts-list">
            {DEMO_ACCOUNTS.map((account) => (
              <button
                key={account.email}
                type="button"
                className="demo-account-btn"
                onClick={() => handleQuickFill(account)}
              >
                <span className="demo-account-main">
                  <span className="demo-account-name">
                    {ROLE_LABELS[account.role]} · {account.displayName}
                  </span>
                  <span className="demo-account-email">{account.email}</span>
                </span>
                <RoleBadge role={account.role} />
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
