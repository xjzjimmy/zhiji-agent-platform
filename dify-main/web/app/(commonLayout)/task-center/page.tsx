'use client'

import { Button } from '@langgenius/dify-ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@langgenius/dify-ui/input-group'
import Cookies from 'js-cookie'
import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { API_PREFIX, CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from '@/config'

interface AuditRow {
  id: string
  ts: number
  keyName?: string
  tool: string
  asset?: string
  ok: boolean
  ms: number
}
interface ShannonTaskRow {
  task_id: string
  status: string
  target: string
  phase?: string
  progress?: number
  error?: string
  artifacts?: Array<{ name: string; type: string; size: number }>
}
interface Status {
  shannonTasks?: ShannonTaskRow[]
}

const TASK_PAGE_SIZE = 10
const AUDIT_PAGE_SIZE = 20

function csrf(): string {
  try {
    return Cookies.get(CSRF_COOKIE_NAME()) ?? ''
  } catch {
    return ''
  }
}
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(API_PREFIX + path, {
    credentials: 'include',
    ...init,
    headers: { 'Content-Type': 'application/json', [CSRF_HEADER_NAME]: csrf() },
  })
  const data = (await res.json().catch(() => ({}))) as T & { message?: string }
  if (!res.ok) throw new Error(data?.message ?? `HTTP ${res.status}`)
  return data
}

function artifactHref(taskId: string, name: string) {
  return `/platform-files/tasks/shannon/${taskId}/files/${encodeURIComponent(name)}`
}

function Pager({
  page,
  total,
  pageSize,
  onChange,
}: {
  page: number
  total: number
  pageSize: number
  onChange: (next: number) => void
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-divider-subtle px-5 py-3 text-xs text-text-tertiary sm:px-6">
      <span className="me-1 tabular-nums">
        共 {total} 条 · 第 {page}/{pages} 页
      </span>
      <Button
        variant="secondary"
        size="small"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
      >
        上一页
      </Button>
      <Button
        variant="secondary"
        size="small"
        disabled={page >= pages}
        onClick={() => onChange(page + 1)}
      >
        下一页
      </Button>
    </div>
  )
}

export default function TaskCenterPage() {
  const refreshLabelId = useId()
  const [tasks, setTasks] = useState<ShannonTaskRow[]>([])
  const [audit, setAudit] = useState<AuditRow[]>([])
  const [taskQuery, setTaskQuery] = useState('')
  const [auditQuery, setAuditQuery] = useState('')
  const [taskPage, setTaskPage] = useState(1)
  const [auditPage, setAuditPage] = useState(1)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [s, a] = await Promise.all([
        api<Status>('/platform/gateway/status'),
        api<{ audit: AuditRow[] }>('/platform/gateway/audit?limit=1000'),
      ])
      setTasks(s.shannonTasks ?? [])
      setAudit(a.audit ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = setInterval(() => {
      void api<Status>('/platform/gateway/status')
        .then((s) => setTasks(s.shannonTasks ?? []))
        .catch(() => undefined)
    }, 10000)
    return () => clearInterval(timer)
  }, [load])

  const filteredTasks = useMemo(() => {
    const q = taskQuery.trim().toLowerCase()
    if (!q) return tasks
    return tasks.filter((task) =>
      [task.task_id, task.target, task.status, task.phase ?? ''].some((v) =>
        v.toLowerCase().includes(q),
      ),
    )
  }, [tasks, taskQuery])

  const filteredAudit = useMemo(() => {
    const q = auditQuery.trim().toLowerCase()
    if (!q) return audit
    return audit.filter((row) =>
      [row.keyName ?? '', row.tool, row.asset ?? '', row.ok ? '成功' : '失败'].some((v) =>
        v.toLowerCase().includes(q),
      ),
    )
  }, [audit, auditQuery])

  const pagedTasks = filteredTasks.slice((taskPage - 1) * TASK_PAGE_SIZE, taskPage * TASK_PAGE_SIZE)
  const pagedAudit = filteredAudit.slice(
    (auditPage - 1) * AUDIT_PAGE_SIZE,
    auditPage * AUDIT_PAGE_SIZE,
  )

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-384 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3.5">
            <span className="platform-page-icon">
              <span aria-hidden className="i-ri-task-line size-5" />
            </span>
            <div className="min-w-0">
              <h1 className="text-[26px] leading-8 font-semibold tracking-[-0.035em] text-text-primary">
                任务中心
              </h1>
              <p className="mt-1 text-sm leading-6 text-text-tertiary">智能体任务与调用审计。</p>
            </div>
          </div>
          <Button
            variant="secondary"
            size="large"
            className="h-9.5 shrink-0 rounded-xl"
            onClick={() => void load()}
            loading={loading}
            aria-labelledby={refreshLabelId}
          >
            {!loading && <span aria-hidden className="i-ri-refresh-line size-4" />}
            <span id={refreshLabelId}>{loading ? '刷新中…' : '刷新'}</span>
          </Button>
        </div>

        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-divider-subtle bg-state-destructive-hover px-4 py-3 text-sm text-text-destructive"
          >
            {error}
          </div>
        ) : null}

        <section
          className="overflow-hidden rounded-2xl border border-divider-subtle bg-components-panel-bg shadow-[0_8px_28px_rgba(23,28,24,0.035)]"
          aria-labelledby="task-center-tasks-heading"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
            <h2
              id="task-center-tasks-heading"
              className="flex items-center gap-2 text-base font-semibold text-text-primary"
            >
              <span aria-hidden className="i-ri-robot-2-line size-4 text-text-tertiary" />
              智能体任务（Shannon）
            </h2>
            <InputGroup className="h-9 rounded-xl sm:w-64">
              <InputGroupInput
                aria-label="按任务 ID / 目标 / 状态搜索"
                role="searchbox"
                placeholder="按任务 ID / 目标 / 状态搜索"
                value={taskQuery}
                onChange={(event) => {
                  setTaskQuery(event.target.value)
                  setTaskPage(1)
                }}
              />
              <InputGroupAddon>
                <span aria-hidden className="i-ri-search-line size-4 text-text-tertiary" />
              </InputGroupAddon>
            </InputGroup>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-160 text-start text-xs">
              <thead className="border-y border-divider-subtle bg-background-section-burn text-text-tertiary">
                <tr>
                  <th className="px-4 py-3 ps-5 font-medium sm:ps-6" scope="col">
                    任务
                  </th>
                  <th className="px-4 py-3 font-medium" scope="col">
                    目标
                  </th>
                  <th className="px-4 py-3 font-medium" scope="col">
                    状态
                  </th>
                  <th className="px-4 py-3 font-medium" scope="col">
                    阶段/进度
                  </th>
                  <th className="px-4 py-3 pe-5 font-medium sm:pe-6" scope="col">
                    产物
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider-subtle text-text-secondary">
                {pagedTasks.length === 0 ? (
                  <tr>
                    <td className="px-4 py-10 text-center text-sm text-text-tertiary" colSpan={5}>
                      暂无任务
                    </td>
                  </tr>
                ) : (
                  pagedTasks.map((task) => (
                    <tr key={task.task_id} className="align-top hover:bg-state-base-hover">
                      <td className="px-4 py-3 ps-5 font-mono break-all text-text-primary sm:ps-6">
                        {task.task_id}
                      </td>
                      <td className="px-4 py-3 break-all">{task.target}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex rounded-full border border-divider-subtle bg-background-section-burn px-2 py-0.5 font-medium">
                          {task.status}
                        </span>
                        {task.error ? (
                          <div className="mt-1 wrap-break-word text-text-destructive">
                            {task.error}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {task.phase ?? '-'} · {task.progress ?? 0}%
                      </td>
                      <td className="px-4 py-3 pe-5 sm:pe-6">
                        {task.artifacts && task.artifacts.length > 0
                          ? task.artifacts.map((artifact, idx) => (
                              <span key={artifact.name}>
                                {idx > 0 ? ', ' : ''}
                                <a
                                  className="break-all text-text-accent underline underline-offset-2 focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-state-accent-solid"
                                  href={artifactHref(task.task_id, artifact.name)}
                                >
                                  {artifact.name}
                                </a>
                              </span>
                            ))
                          : '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pager
            page={taskPage}
            total={filteredTasks.length}
            pageSize={TASK_PAGE_SIZE}
            onChange={setTaskPage}
          />
        </section>

        <section
          className="overflow-hidden rounded-2xl border border-divider-subtle bg-components-panel-bg shadow-[0_8px_28px_rgba(23,28,24,0.035)]"
          aria-labelledby="task-center-audit-heading"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
            <h2
              id="task-center-audit-heading"
              className="flex items-center gap-2 text-base font-semibold text-text-primary"
            >
              <span aria-hidden className="i-ri-file-list-3-line size-4 text-text-tertiary" />
              调用审计
            </h2>
            <InputGroup className="h-9 rounded-xl sm:w-64">
              <InputGroupInput
                aria-label="按 Key / 资产 / 工具搜索"
                role="searchbox"
                placeholder="按 Key / 资产 / 工具搜索"
                value={auditQuery}
                onChange={(event) => {
                  setAuditQuery(event.target.value)
                  setAuditPage(1)
                }}
              />
              <InputGroupAddon>
                <span aria-hidden className="i-ri-search-line size-4 text-text-tertiary" />
              </InputGroupAddon>
            </InputGroup>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-160 text-start text-xs">
              <thead className="border-y border-divider-subtle bg-background-section-burn text-text-tertiary">
                <tr>
                  <th className="px-4 py-3 ps-5 font-medium sm:ps-6" scope="col">
                    时间
                  </th>
                  <th className="px-4 py-3 font-medium" scope="col">
                    Key
                  </th>
                  <th className="px-4 py-3 font-medium" scope="col">
                    资产
                  </th>
                  <th className="px-4 py-3 font-medium" scope="col">
                    工具
                  </th>
                  <th className="px-4 py-3 font-medium" scope="col">
                    结果
                  </th>
                  <th className="px-4 py-3 pe-5 font-medium sm:pe-6" scope="col">
                    耗时
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider-subtle text-text-secondary">
                {pagedAudit.length === 0 ? (
                  <tr>
                    <td className="px-4 py-10 text-center text-sm text-text-tertiary" colSpan={6}>
                      暂无
                    </td>
                  </tr>
                ) : (
                  pagedAudit.map((a) => (
                    <tr key={a.id} className="hover:bg-state-base-hover">
                      <td className="px-4 py-3 ps-5 whitespace-nowrap tabular-nums sm:ps-6">
                        {new Date(a.ts).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 break-all">{a.keyName ?? '-'}</td>
                      <td className="px-4 py-3 break-all">{a.asset ?? '-'}</td>
                      <td className="px-4 py-3 font-mono break-all text-text-primary">{a.tool}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={a.ok ? 'text-text-success' : 'text-text-destructive'}>
                          {a.ok ? '成功' : '失败'}
                        </span>
                      </td>
                      <td className="px-4 py-3 pe-5 tabular-nums sm:pe-6">{a.ms}ms</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pager
            page={auditPage}
            total={filteredAudit.length}
            pageSize={AUDIT_PAGE_SIZE}
            onChange={setAuditPage}
          />
        </section>
      </div>
    </div>
  )
}
