import { hasRolePermission } from '@sdd/shared'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { RoleBadge } from '../components/Badge'
import { formatUnread, notificationKeys, useUnreadCount } from '../notifications/useNotifications'

function BellIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M10 2.5a5 5 0 0 0-5 5v2.7c0 .6-.2 1.2-.6 1.7L3.3 13.3c-.5.6-.1 1.5.7 1.5h12c.8 0 1.2-.9.7-1.5l-1.1-1.4c-.4-.5-.6-1.1-.6-1.7V7.5a5 5 0 0 0-5-5Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path d="M8 16.8a2.1 2.1 0 0 0 4 0" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  )
}

export function AppShell() {
  const { user, logout } = useAuth()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const location = useLocation()
  const queryClient = useQueryClient()
  const unread = useUnreadCount(Boolean(user && hasRolePermission(user.role, 'notification:read')))
  const firstRoute = useRef(true)

  useEffect(() => {
    setDrawerOpen(false)
  }, [location.pathname])

  // 路由變更時重新取得未讀數（首次掛載已由查詢本身載入）。
  useEffect(() => {
    if (firstRoute.current) {
      firstRoute.current = false
      return
    }
    void queryClient.invalidateQueries({ queryKey: notificationKeys.unreadCount })
  }, [location.pathname, queryClient])

  useEffect(() => {
    if (!drawerOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [drawerOpen])

  if (!user) return null

  const canCreateTicket = hasRolePermission(user.role, 'ticket:create')
  const unreadCount = unread.data?.count ?? 0
  const unreadText = unreadCount > 0 ? `，${formatUnread(unreadCount)} 則未讀` : ''
  const navClass = ({ isActive }: { isActive: boolean }) => `nav-link${isActive ? ' active' : ''}`

  const handleLogout = async () => {
    setLoggingOut(true)
    try {
      await logout()
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <div className="app-shell">
      <div
        className={`drawer-backdrop${drawerOpen ? ' open' : ''}`}
        aria-hidden="true"
        onClick={() => setDrawerOpen(false)}
      />

      <aside className={`sidebar${drawerOpen ? ' open' : ''}`} aria-label="主導覽列">
        <Link to="/tickets" className="sidebar-brand" onClick={() => setDrawerOpen(false)}>
          <span className="sidebar-brand-mark" aria-hidden="true">SD</span>
          <span>專案工單平台</span>
        </Link>

        <nav className="sidebar-nav" aria-label="功能選單">
          <NavLink to="/dashboard" className={navClass} onClick={() => setDrawerOpen(false)}>
            儀表板
          </NavLink>
          <NavLink
            to="/tickets"
            className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            onClick={() => setDrawerOpen(false)}
          >
            工單列表
          </NavLink>
          <NavLink
            to="/projects"
            className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            onClick={() => setDrawerOpen(false)}
          >
            專案管理
          </NavLink>
          {hasRolePermission(user.role, 'ticket:review') ? (
            <Link to="/tickets?status=submitted,in_review" className="nav-link" onClick={() => setDrawerOpen(false)}>
              待審核
            </Link>
          ) : null}
          <NavLink
            to="/notifications"
            className={navClass}
            aria-label={`通知中心${unreadText}`}
            onClick={() => setDrawerOpen(false)}
          >
            通知中心
            {unreadCount > 0 ? <span className="nav-count" aria-hidden="true">{formatUnread(unreadCount)}</span> : null}
          </NavLink>
          {hasRolePermission(user.role, 'notification:delivery_read') ? (
            <NavLink to="/notification-deliveries" className={navClass} onClick={() => setDrawerOpen(false)}>
              模擬投遞紀錄
            </NavLink>
          ) : null}
          {hasRolePermission(user.role, 'audit:read') ? (
            <NavLink to="/audit-logs" className={navClass} onClick={() => setDrawerOpen(false)}>
              稽核日誌
            </NavLink>
          ) : null}
          {canCreateTicket ? (
            <NavLink
              to="/tickets/new"
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
              onClick={() => setDrawerOpen(false)}
            >
              新增工單
            </NavLink>
          ) : null}
        </nav>

        <div className="sidebar-footer">
          OpenSpec SDD
        </div>
      </aside>

      <div className="main-column">
        <header className="top-header">
          <div className="header-left">
            <button
              type="button"
              className="menu-toggle-btn"
              aria-label="開啟導覽選單"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen((prev) => !prev)}
            >
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path
                  d="M3 5h14M3 10h14M3 15h14"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
            <span className="header-title">多角色協作專案與工單系統</span>
          </div>

          <div className="header-user">
            <Link
              to="/notifications"
              className="header-icon-btn"
              aria-label={`通知${unreadText || '，沒有未讀通知'}`}
              title={unreadCount > 0 ? `${unreadCount} 則未讀通知` : '沒有未讀通知'}
            >
              <BellIcon />
              {unreadCount > 0 ? (
                <span className="notification-badge" data-testid="unread-badge" aria-hidden="true">
                  {formatUnread(unreadCount)}
                </span>
              ) : null}
            </Link>
            <div className="header-user-info">
              <span className="header-user-name">{user.name}</span>
              <RoleBadge role={user.role} />
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={loggingOut}
              onClick={handleLogout}
            >
              {loggingOut ? '登出中...' : '登出'}
            </button>
          </div>
        </header>

        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
