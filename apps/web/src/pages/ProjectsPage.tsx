import { hasRolePermission } from '@sdd/shared'
import type { ProjectDTO } from '@sdd/shared'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { EmptyState } from '../components/EmptyState'
import { Pagination } from '../components/Pagination'
import { ProjectFormModal } from '../components/ProjectFormModal'
import { formatDate } from '../lib/format'

const PAGE_SIZE = 20

export function ProjectsPage() {
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const urlQ = searchParams.get('q') ?? ''
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1)

  const [searchInput, setSearchInput] = useState(urlQ)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingProject, setEditingProject] = useState<ProjectDTO | null>(null)

  useEffect(() => {
    setSearchInput(urlQ)
  }, [urlQ])

  useEffect(() => {
    const trimmed = searchInput.trim()
    if (trimmed === urlQ) return
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams(searchParams)
      if (trimmed) next.set('q', trimmed)
      else next.delete('q')
      next.delete('page')
      setSearchParams(next, { replace: true })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [searchInput, urlQ, searchParams, setSearchParams])

  const projectsQuery = useQuery({
    queryKey: ['projects', { q: urlQ, page, pageSize: PAGE_SIZE }],
    queryFn: () => api.projects.list({ q: urlQ || undefined, page, pageSize: PAGE_SIZE }),
  })

  if (!user) return null

  const canCreate = hasRolePermission(user.role, 'project:create')
  const canUpdate = hasRolePermission(user.role, 'project:update')
  const data = projectsQuery.data

  const handlePageChange = (nextPage: number) => {
    const next = new URLSearchParams(searchParams)
    if (nextPage <= 1) next.delete('page')
    else next.set('page', String(nextPage))
    setSearchParams(next)
  }

  const handleClearSearch = () => {
    setSearchInput('')
    setSearchParams(new URLSearchParams())
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>專案管理</h1>
          <p className="page-subtitle">集中檢視各專案代碼、負責人與所屬工單數。</p>
        </div>
        {canCreate ? (
          <div className="page-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingProject(null)
                setModalOpen(true)
              }}
            >
              新增專案
            </button>
          </div>
        ) : null}
      </div>

      <section className="filter-panel" aria-label="專案搜尋">
        <div className="filter-row">
          <div className="filter-group">
            <label htmlFor="project-search" className="filter-group-label">
              關鍵字搜尋（代碼或名稱）
            </label>
            <input
              id="project-search"
              type="search"
              className="input"
              placeholder="輸入專案代碼或名稱..."
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </div>
          {urlQ ? (
            <div className="filter-group">
              <button type="button" className="btn btn-secondary" onClick={handleClearSearch}>
                清除搜尋
              </button>
            </div>
          ) : null}
        </div>
      </section>

      {projectsQuery.isPending ? (
        <div className="loading-state" role="status">
          載入專案清單中...
        </div>
      ) : projectsQuery.isError ? (
        <div className="alert alert-error" role="alert">
          {projectsQuery.error instanceof ApiError ? projectsQuery.error.message : '無法載入專案清單'}
        </div>
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title={urlQ ? '找不到符合條件的專案' : '目前尚無專案'}
          description={urlQ ? '請嘗試調整關鍵字或清除搜尋條件。' : '建立第一個專案後即可開始追蹤工單。'}
          action={
            urlQ ? (
              <button type="button" className="btn btn-secondary" onClick={handleClearSearch}>
                清除篩選
              </button>
            ) : canCreate ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setEditingProject(null)
                  setModalOpen(true)
                }}
              >
                新增專案
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>代碼</th>
                  <th>專案名稱</th>
                  <th>負責人</th>
                  <th>工單數</th>
                  <th>更新日期</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((project) => (
                  <tr key={project.id}>
                    <td>
                      <span className="code-chip">{project.key}</span>
                    </td>
                    <td>
                      <Link to={`/projects/${project.id}`} className="cell-title">
                        {project.name}
                      </Link>
                    </td>
                    <td>{project.owner.name}</td>
                    <td className="cell-num">{project.ticketCount}</td>
                    <td className="cell-num">{formatDate(project.updatedAt)}</td>
                    <td>
                      <div className="page-actions">
                        <Link to={`/projects/${project.id}`} className="btn btn-secondary btn-sm">
                          檢視
                        </Link>
                        {canUpdate ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => {
                              setEditingProject(project)
                              setModalOpen(true)
                            }}
                          >
                            編輯
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card-list" aria-label="專案卡片列表">
            {data.items.map((project) => (
              <article key={project.id} className="item-card">
                <div className="item-card-top">
                  <span className="code-chip">{project.key}</span>
                  <span className="cell-num">{project.ticketCount} 張工單</span>
                </div>
                <Link to={`/projects/${project.id}`} className="item-card-title">
                  {project.name}
                </Link>
                <div className="item-card-meta">
                  <span>負責人：{project.owner.name}</span>
                  <span>更新：{formatDate(project.updatedAt)}</span>
                </div>
                <div className="item-card-actions">
                  <Link to={`/projects/${project.id}`} className="btn btn-secondary btn-sm">
                    檢視專案
                  </Link>
                  {canUpdate ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setEditingProject(project)
                        setModalOpen(true)
                      }}
                    >
                      編輯
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>

          <Pagination
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            onPageChange={handlePageChange}
          />
        </>
      )}

      <ProjectFormModal
        open={modalOpen}
        project={editingProject}
        onClose={() => setModalOpen(false)}
      />
    </div>
  )
}
