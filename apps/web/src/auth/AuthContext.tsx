import type { LoginInput, UserSummary } from '@sdd/shared'
import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { api, setUnauthorizedHandler } from '../api/client'

interface AuthContextValue {
  user: UserSummary | null
  isLoading: boolean
  login: (input: LoginInput) => Promise<UserSummary>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserSummary | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const locationRef = useRef(location)
  locationRef.current = location

  useEffect(() => {
    let active = true
    api.auth.me()
      .then(({ user: current }) => {
        if (active) setUser(current)
      })
      .catch(() => {
        if (active) setUser(null)
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null)
      queryClient.clear()
      const current = locationRef.current
      if (current.pathname !== '/login') {
        const target = `${current.pathname}${current.search}`
        navigate(`/login?redirect=${encodeURIComponent(target)}`, { replace: true })
      }
    })
    return () => {
      setUnauthorizedHandler(null)
    }
  }, [navigate, queryClient])

  const login = useCallback(async (input: LoginInput) => {
    const { user: signedIn } = await api.auth.login(input)
    queryClient.clear()
    setUser(signedIn)
    return signedIn
  }, [queryClient])

  const logout = useCallback(async () => {
    try {
      await api.auth.logout()
    } finally {
      setUser(null)
      queryClient.clear()
      navigate('/login', { replace: true })
    }
  }, [navigate, queryClient])

  const value = useMemo(
    () => ({ user, isLoading, login, logout }),
    [user, isLoading, login, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth 必須在 AuthProvider 內使用')
  return ctx
}
