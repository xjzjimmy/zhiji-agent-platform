'use client'

import type { AgentLogConversationItemResponse } from '@dify/contracts/api/console/agent/types.gen'
import type { GatewayRow, ShannonTaskRow } from './task-table'
import { Button } from '@langgenius/dify-ui/button'
import { cn } from '@langgenius/dify-ui/cn'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectTrigger,
  SelectValue,
} from '@langgenius/dify-ui/select'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { useDebounce } from 'ahooks'
import Cookies from 'js-cookie'
import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SearchInput } from '@/app/components/base/search-input'
import { API_PREFIX, CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from '@/config'
import { getAgentACLCapabilities } from '@/features/agent-v2/acl'
import useTimestamp from '@/hooks/use-timestamp'
import { consoleQuery } from '@/service/console'
import { SessionTasks } from './session-tasks'
import { StatusBadge } from './task-status'
import { SHANNON_NAME, TaskTable } from './task-table'
import { TASK_PAGE_SIZE, useSessionTasks } from './use-session-tasks'

type AuditRow = {
  id: string
  ts: number
  keyName?: string
  tool: string
  asset?: string
  ok: boolean
  ms: number
}
type Status = {
  shannonTasks?: ShannonTaskRow[]
}

type TaskView = 'sessions' | 'gateway' | 'logs'
const AUDIT_PAGE_SIZE = 20
const RECORD_ROW_CLASS =
  'transition-colors hover:bg-background-section @max-3xl:grid @max-3xl:grid-cols-[minmax(0,1fr)_auto] @max-3xl:items-center @max-3xl:gap-x-3 @max-3xl:gap-y-2 @max-3xl:px-4 @max-3xl:py-3 @3xl:[&>td]:px-3 @3xl:[&>td]:py-3 @3xl:[&>td:first-child]:ps-6 @3xl:[&>td:last-child]:pe-6'

function csrf(): string {
  try {
    return Cookies.get(CSRF_COOKIE_NAME()) ?? ''
  } catch {
    return ''
  }
}
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  // oxlint-disable-next-line eslint/no-restricted-globals -- These existing gateway routes have no generated Console operations.
  const res = await fetch(API_PREFIX + path, {
    credentials: 'include',
    ...init,
    headers: { 'Content-Type': 'application/json', [CSRF_HEADER_NAME]: csrf() },
  })
  const data = (await res.json().catch(() => ({}))) as T & { message?: string }
  if (!res.ok) throw new Error(data?.message ?? `HTTP ${res.status}`)
  return data
}

const AGENT_STATUS_LABELS: Record<AgentLogConversationItemResponse['status'], string> = {
  success: '成功',
  failed: '失败',
  paused: '暂停',
}
const AGENT_STATUS_TONES = {
  success: 'success',
  failed: 'error',
  paused: 'warning',
} as const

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
    <div className="flex flex-wrap items-center gap-2 border-t border-divider-subtle px-4 py-3 system-xs-regular text-text-tertiary @3xl:px-6">
      <span className="me-auto tabular-nums">
        共 {total} 条 · 第 {page}/{pages} 页
      </span>
      <Button
        variant="secondary"
        size="small"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
      >
        <span aria-hidden className="i-ri-arrow-left-s-line size-3.5" />
        上一页
      </Button>
      <Button
        variant="secondary"
        size="small"
        disabled={page >= pages}
        onClick={() => onChange(page + 1)}
      >
        下一页
        <span aria-hidden className="i-ri-arrow-right-s-line size-3.5" />
      </Button>
    </div>
  )
}

export default function TaskCenterPage() {
  const refreshLabelId = useId()
  const { t } = useTranslation(['evaluation', 'knowledgeSpace', 'agentRoster', 'common', 'agentV2'])
  const { formatTime } = useTimestamp()
  const [tasks, setTasks] = useState<ShannonTaskRow[]>([])
  const [audit, setAudit] = useState<AuditRow[]>([])
  const [taskQuery, setTaskQuery] = useState('')
  const [auditQuery, setAuditQuery] = useState('')
  const [taskPage, setTaskPage] = useState(1)
  const [auditPage, setAuditPage] = useState(1)
  const queryClient = useQueryClient()
  const [view, setView] = useState<TaskView>('sessions')
  const [scope, setScope] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const roster = useInfiniteQuery(
    consoleQuery.agent.get.infiniteOptions({
      input: (page) => ({ query: { page: Number(page), limit: 100, mode: 'agent' } }),
      initialPageParam: 1,
      getNextPageParam: (last) => (last.has_more ? last.page + 1 : undefined),
    }),
  )
  const { fetchNextPage, hasNextPage, isFetching, isFetchNextPageError } = roster
  useEffect(() => {
    if (hasNextPage && !isFetching && !isFetchNextPageError) void fetchNextPage()
  }, [fetchNextPage, hasNextPage, isFetching, isFetchNextPageError])
  const agents =
    roster.data?.pages
      .flatMap((page) => page.data)
      .filter((agent) => getAgentACLCapabilities(agent.permission_keys).canManageLogs) ?? []
  // Gateway tasks identify Shannon by source only. Use the roster ID whenever available.
  const shannonId =
    agents.find((agent) => agent.name.trim().toLowerCase() === SHANNON_NAME.toLowerCase())?.id ??
    'native'
  const options = agents.map((agent) => ({ value: agent.id, label: agent.name }))
  if (
    view === 'gateway' &&
    shannonId === 'native' &&
    !roster.isPending &&
    !hasNextPage &&
    tasks.length
  ) {
    options.push({ value: shannonId, label: SHANNON_NAME })
  }
  if (view !== 'logs') {
    options.unshift({
      value: '',
      label: t(($) => $['taskCenter.allAgents'], { ns: 'agentRoster' }),
    })
  }
  const selected = options.find((item) => item.value === scope) ?? options[0]
  const activeScope = selected?.value ?? ''
  const agentScope = view === 'logs' ? activeScope : ''
  const includeNative = view === 'gateway' && (!activeScope || activeScope === shannonId)
  const debouncedSearch = useDebounce(taskQuery.trim(), { wait: 300 })
  const debouncedTaskQuery = taskQuery.trim() ? debouncedSearch : ''
  const sessions = useSessionTasks(
    view === 'logs' ? [] : agents.filter((agent) => !activeScope || agent.id === activeScope),
    debouncedTaskQuery,
    taskPage,
    view === 'gateway',
  )
  const views = [
    { key: 'sessions', label: t(($) => $['taskCenter.sessions'], { ns: 'agentRoster' }) },
    { key: 'gateway', label: t(($) => $['taskCenter.gateway'], { ns: 'agentRoster' }) },
    { key: 'logs', label: t(($) => $['taskCenter.logs'], { ns: 'agentRoster' }) },
  ] as const
  const changeView = (next: TaskView) => {
    if (scope === 'native') setScope('')
    setView(next)
    setTaskQuery('')
    setTaskPage(1)
  }
  const agentLogs = useQuery({
    ...consoleQuery.agent.byAgentId.logs.get.queryOptions({
      input: {
        params: { agent_id: agentScope },
        query: {
          page: taskPage,
          limit: TASK_PAGE_SIZE,
          keyword: debouncedTaskQuery || undefined,
          sort_by: 'updated_at',
          sort_order: 'desc',
        },
      },
    }),
    enabled: Boolean(agentScope),
    refetchInterval: agentScope ? 10000 : undefined,
  })
  const agentRows = agentScope ? (agentLogs.data?.data ?? []) : []
  const agentTotal = agentScope ? (agentLogs.data?.total ?? 0) : 0

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [s, a] = await Promise.allSettled([
        api<Status>('/platform/gateway/status'),
        api<{ audit: AuditRow[] }>('/platform/gateway/audit?limit=1000'),
      ])
      if (s.status === 'fulfilled') setTasks(s.value.shannonTasks ?? [])
      if (a.status === 'fulfilled') setAudit(a.value.audit ?? [])
      const failed = [s, a].find((result) => result.status === 'rejected')
      if (failed?.status === 'rejected') setError(String(failed.reason))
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

  const taskLabels = useMemo<Record<string, string>>(
    () => ({
      queued: t(($) => $['documentStatus.queued'], { ns: 'knowledgeSpace' }),
      running: t(($) => $['history.status.running']),
      succeeded: t(($) => $['history.status.completed']),
      failed: t(($) => $['history.status.failed']),
      canceled: t(($) => $['history.status.cancelled']),
      paused: AGENT_STATUS_LABELS.paused,
    }),
    [t],
  )

  const filteredTasks = useMemo(() => {
    if (!includeNative) return []
    const q = debouncedTaskQuery.toLowerCase()
    return tasks.filter(
      (task) =>
        !q ||
        [
          task.task_id,
          task.target,
          task.status,
          taskLabels[task.status] ?? '',
          task.phase ?? '',
        ].some((v) => v.toLowerCase().includes(q)),
    )
  }, [tasks, debouncedTaskQuery, taskLabels, includeNative])

  const filteredAudit = useMemo(() => {
    const q = auditQuery.trim().toLowerCase()
    if (!q) return audit
    return audit.filter((row) =>
      [row.keyName ?? '', row.tool, row.asset ?? '', row.ok ? '成功' : '失败'].some((v) =>
        v.toLowerCase().includes(q),
      ),
    )
  }, [audit, auditQuery])

  const total = view === 'logs' ? agentTotal : sessions.total + filteredTasks.length
  const taskSearchLabel =
    view !== 'gateway'
      ? '搜索会话标题或内容'
      : t(($) => $['taskCenter.taskOrSession'], { ns: 'agentRoster' })
  const gatewayRows: GatewayRow[] = filteredTasks.map((task) => ({
    kind: 'native',
    task,
    timestamp: task.createdAt ?? 0,
    key: `native:${task.task_id}`,
  }))
  if (view === 'gateway') {
    for (const session of sessions.rows) {
      if (session.gateway) {
        gatewayRows.push({
          kind: 'activity',
          session,
          activity: session.gateway,
          key: `${session.agent.id}:${session.conversation_id}:${session.task?.task_id ?? ''}`,
          timestamp: session.gateway.last_call_at * 1000,
        })
      }
    }
  }
  const pagedTasks = gatewayRows
    .sort((a, b) => b.timestamp - a.timestamp || b.key.localeCompare(a.key))
    .slice((taskPage - 1) * TASK_PAGE_SIZE, taskPage * TASK_PAGE_SIZE)
  const pagedAudit = filteredAudit.slice(
    (auditPage - 1) * AUDIT_PAGE_SIZE,
    auditPage * AUDIT_PAGE_SIZE,
  )

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-background-section p-4 sm:p-6 xl:p-8">
      <div className="mx-auto max-w-384 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <span
              aria-hidden
              className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-state-accent-hover text-util-colors-blue-blue-700 ring-1 ring-state-accent-active ring-inset max-sm:hidden"
            >
              <span className="i-ri-list-check-3 size-6" />
            </span>
            <div className="min-w-0">
              <h1 className="text-2xl leading-8 font-semibold tracking-tight text-text-primary sm:text-[26px]">
                任务中心
              </h1>
              <p className="mt-0.5 system-sm-regular text-text-tertiary">智能体任务与调用审计</p>
            </div>
          </div>
          <Button
            variant="secondary"
            size="large"
            className="h-9 shrink-0 rounded-lg"
            onClick={() => {
              void load()
              void roster.refetch()
              if (agentScope) void agentLogs.refetch()
              if (view !== 'logs') {
                const sessionApi = consoleQuery.agent.byAgentId.sessions
                void queryClient.invalidateQueries({ queryKey: sessionApi.get.key() })
                void queryClient.invalidateQueries({
                  queryKey: sessionApi.byConversationId.messages.get.key(),
                })
              }
            }}
            loading={loading}
            aria-labelledby={refreshLabelId}
          >
            {!loading && <span aria-hidden className="i-ri-refresh-line size-4" />}
            <span id={refreshLabelId}>{loading ? '刷新中…' : '刷新'}</span>
          </Button>
        </div>

        {error && view === 'gateway' ? (
          <div
            role="alert"
            className="rounded-xl border border-divider-subtle bg-state-destructive-hover px-3 py-3 text-sm wrap-anywhere text-text-destructive"
          >
            {error}
          </div>
        ) : null}

        <section
          className="@container overflow-hidden rounded-2xl border border-divider-regular bg-components-panel-bg shadow-xs"
          aria-labelledby="task-center-tasks-heading"
        >
          <div className="flex flex-col gap-3 px-4 py-4 @2xl:flex-row @2xl:items-center @2xl:justify-between @3xl:px-6">
            <h2
              id="task-center-tasks-heading"
              className="flex shrink-0 items-center gap-2 text-base font-semibold text-text-primary"
            >
              <span
                aria-hidden
                className="i-ri-robot-2-line size-5 text-util-colors-blue-blue-600"
              />
              智能体任务
              <span className="rounded-md bg-state-base-hover px-1.5 py-0.5 system-xs-medium text-text-tertiary tabular-nums">
                {total}
              </span>
            </h2>
            <div className="flex min-w-0 flex-col gap-2 @lg:flex-row @lg:items-center">
              <Select<string>
                items={options}
                value={selected?.value ?? null}
                disabled={!options.length}
                onValueChange={(next) => {
                  if (next === null) return
                  setScope(next)
                  setTaskQuery('')
                  setTaskPage(1)
                }}
              >
                <SelectTrigger
                  aria-label="选择智能体"
                  className="h-9 min-w-0 border border-divider-regular bg-components-panel-bg @lg:w-52 @lg:shrink-0"
                >
                  <SelectValue className="font-medium text-text-primary" />
                </SelectTrigger>
                <SelectContent>
                  {options.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      <SelectItemText>{item.label}</SelectItemText>
                      <SelectItemIndicator />
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <SearchInput
                className="h-9 border-divider-regular bg-components-panel-bg @2xl:w-64"
                aria-label={taskSearchLabel}
                placeholder={taskSearchLabel}
                value={taskQuery}
                onValueChange={(value) => {
                  setTaskQuery(value)
                  setTaskPage(1)
                }}
              />
            </div>
          </div>
          <div
            className="flex gap-5 overflow-x-auto px-4 @3xl:px-6"
            role="group"
            aria-labelledby="task-center-tasks-heading"
          >
            {views.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={view === item.key}
                onClick={() => {
                  if (item.key !== view) changeView(item.key)
                }}
                className={cn(
                  'shrink-0 cursor-pointer border-b-2 px-0.5 pt-0.5 pb-3 system-sm-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-state-accent-solid',
                  view === item.key
                    ? 'border-state-accent-solid text-util-colors-blue-blue-700'
                    : 'border-transparent text-text-tertiary hover:text-text-primary',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          {roster.isError && (
            <div
              role="alert"
              className="flex items-center gap-2 px-4 py-3 text-sm text-text-destructive @3xl:px-6"
            >
              {t(($) => $['roster.loadingError'], { ns: 'agentRoster' })}
              <Button
                size="small"
                onClick={() => void (isFetchNextPageError ? fetchNextPage() : roster.refetch())}
              >
                {t(($) => $['operation.retry'], { ns: 'common' })}
              </Button>
            </div>
          )}
          {view !== 'gateway' && !agents.length ? (
            !roster.isError && (
              <p
                role="status"
                className="border-t border-divider-subtle py-10 text-center text-sm text-text-tertiary"
              >
                {roster.isPending || hasNextPage
                  ? t(($) => $.loading, { ns: 'common' })
                  : t(($) => $['roster.empty'], { ns: 'agentRoster' })}
              </p>
            )
          ) : view === 'sessions' ? (
            <SessionTasks result={sessions} pending={roster.isPending} />
          ) : view === 'logs' ? (
            <div className="overflow-x-auto">
              <table
                aria-labelledby="task-center-tasks-heading"
                className="w-full table-fixed system-sm-regular @max-3xl:block"
              >
                <colgroup className="@max-3xl:hidden">
                  <col />
                  <col className="w-1/5" />
                  <col className="w-28" />
                  <col className="w-22" />
                  <col className="w-40" />
                  <col className="w-20" />
                </colgroup>
                <thead className="border-y border-divider-subtle bg-background-section system-xs-medium text-text-tertiary @max-3xl:sr-only">
                  <tr>
                    <th className="px-3 py-3 ps-6 text-start font-medium" scope="col">
                      任务
                    </th>
                    <th className="px-3 py-3 text-start font-medium" scope="col">
                      来源
                    </th>
                    <th className="px-3 py-3 text-start font-medium" scope="col">
                      状态
                    </th>
                    <th className="px-3 py-3 text-start font-medium" scope="col">
                      消息数
                    </th>
                    <th className="px-3 py-3 text-start font-medium" scope="col">
                      更新时间
                    </th>
                    <th className="px-3 py-3 pe-6 text-end font-medium" scope="col">
                      详情
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider-subtle text-text-secondary @max-3xl:block @max-3xl:border-t @max-3xl:border-divider-subtle">
                  {agentLogs.isPending ? (
                    <tr className="@max-3xl:block">
                      <td
                        className="px-4 py-10 text-center text-sm text-text-tertiary @max-3xl:block"
                        colSpan={6}
                      >
                        加载中…
                      </td>
                    </tr>
                  ) : agentLogs.isError ? (
                    <tr className="@max-3xl:block">
                      <td className="px-4 py-10 text-center text-sm @max-3xl:block" colSpan={6}>
                        <div className="flex flex-col items-center gap-2">
                          <span className="text-text-destructive">
                            {t(($) => $['roster.loadingError'], { ns: 'agentRoster' })}
                          </span>
                          <Button
                            variant="secondary"
                            size="small"
                            onClick={() => void agentLogs.refetch()}
                          >
                            重试
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ) : agentRows.length === 0 ? (
                    <tr className="@max-3xl:block">
                      <td
                        className="px-4 py-10 text-center text-sm text-text-tertiary @max-3xl:block"
                        colSpan={6}
                      >
                        暂无任务
                      </td>
                    </tr>
                  ) : (
                    agentRows.map((row) => (
                      <tr
                        key={`${row.source?.id ?? ''}:${row.conversation_id}`}
                        className={RECORD_ROW_CLASS}
                      >
                        <td className="min-w-0">
                          <div className="font-medium wrap-anywhere text-text-primary">
                            {row.title || '未命名会话'}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] wrap-anywhere text-text-tertiary">
                            {row.conversation_id}
                          </div>
                        </td>
                        <td className="wrap-anywhere">
                          <span aria-hidden className="me-2 text-text-tertiary @3xl:hidden">
                            来源
                          </span>
                          {row.source?.app_name ?? '-'}
                        </td>
                        <td className="@max-3xl:col-start-2 @max-3xl:row-start-1 @max-3xl:text-end">
                          <StatusBadge
                            tone={AGENT_STATUS_TONES[row.status]}
                            label={AGENT_STATUS_LABELS[row.status]}
                          />
                        </td>
                        <td className="tabular-nums @max-3xl:text-end">
                          <span aria-hidden className="me-2 text-text-tertiary @3xl:hidden">
                            消息数
                          </span>
                          {row.message_count}
                        </td>
                        <td className="whitespace-nowrap tabular-nums @max-3xl:text-text-tertiary">
                          {row.updated_at != null
                            ? formatTime(row.updated_at, 'YYYY-MM-DD HH:mm')
                            : '-'}
                        </td>
                        <td className="text-end">
                          <a
                            className="text-util-colors-blue-blue-700 underline-offset-2 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-state-accent-solid"
                            href={`/agents/${agentScope}/logs`}
                          >
                            查看
                          </a>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <>
              {sessions.failed.length > 0 && (
                <div
                  role="alert"
                  className="flex items-center gap-2 px-4 py-3 text-sm text-text-destructive @3xl:px-6"
                >
                  {sessions.failed.join('、')} ·{' '}
                  {t(($) => $['agentDetail.logs.loadFailed'], { ns: 'agentV2' })}
                  <Button size="small" onClick={sessions.retry}>
                    {t(($) => $['operation.retry'], { ns: 'common' })}
                  </Button>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-divider-subtle px-4 py-2.5 system-xs-regular text-text-tertiary tabular-nums @3xl:px-6">
                {options.map(({ value, label }) => {
                  if (!value || (activeScope && value !== activeScope)) return null
                  const count =
                    (sessions.totals.get(value) ?? 0) +
                    (value === shannonId ? filteredTasks.length : 0)
                  return (
                    <span key={value}>
                      {label} · {count}
                    </span>
                  )
                })}
              </div>
              <TaskTable
                tasks={pagedTasks}
                loading={!pagedTasks.length && (loading || sessions.pending || roster.isPending)}
                labels={taskLabels}
              />
            </>
          )}
          <Pager page={taskPage} total={total} pageSize={TASK_PAGE_SIZE} onChange={setTaskPage} />
        </section>

        <section
          className="@container overflow-hidden rounded-2xl border border-divider-regular bg-components-panel-bg shadow-xs"
          aria-labelledby="task-center-audit-heading"
        >
          <div className="flex flex-col gap-3 px-4 py-4 @2xl:flex-row @2xl:items-center @2xl:justify-between @3xl:px-6">
            <h2
              id="task-center-audit-heading"
              className="flex shrink-0 items-center gap-2 text-base font-semibold text-text-primary"
            >
              <span
                aria-hidden
                className="i-ri-file-list-3-line size-5 text-util-colors-blue-blue-600"
              />
              调用审计
              <span className="rounded-md bg-state-base-hover px-1.5 py-0.5 system-xs-medium text-text-tertiary tabular-nums">
                {filteredAudit.length}
              </span>
            </h2>
            <SearchInput
              className="h-9 border-divider-regular bg-components-panel-bg @2xl:w-64"
              aria-label="按 Key / 资产 / 工具搜索"
              placeholder="按 Key / 资产 / 工具搜索"
              value={auditQuery}
              onValueChange={(value) => {
                setAuditQuery(value)
                setAuditPage(1)
              }}
            />
          </div>
          <div className="overflow-x-auto">
            <table
              aria-labelledby="task-center-audit-heading"
              className="w-full table-fixed system-sm-regular @max-3xl:block"
            >
              <colgroup className="@max-3xl:hidden">
                <col className="w-48" />
                <col className="w-[16%]" />
                <col />
                <col className="w-[22%]" />
                <col className="w-26" />
                <col className="w-24" />
              </colgroup>
              <thead className="border-y border-divider-subtle bg-background-section system-xs-medium text-text-tertiary @max-3xl:sr-only">
                <tr>
                  <th className="px-3 py-3 ps-6 text-start font-medium" scope="col">
                    时间
                  </th>
                  <th className="px-3 py-3 text-start font-medium" scope="col">
                    Key
                  </th>
                  <th className="px-3 py-3 text-start font-medium" scope="col">
                    资产
                  </th>
                  <th className="px-3 py-3 text-start font-medium" scope="col">
                    工具
                  </th>
                  <th className="px-3 py-3 text-start font-medium" scope="col">
                    结果
                  </th>
                  <th className="px-3 py-3 pe-6 text-end font-medium" scope="col">
                    耗时
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider-subtle text-text-secondary @max-3xl:block @max-3xl:border-t @max-3xl:border-divider-subtle">
                {pagedAudit.length === 0 ? (
                  <tr className="@max-3xl:block">
                    <td
                      className="px-4 py-10 text-center text-sm text-text-tertiary @max-3xl:block"
                      colSpan={6}
                    >
                      暂无
                    </td>
                  </tr>
                ) : (
                  pagedAudit.map((a) => (
                    <tr key={a.id} className={RECORD_ROW_CLASS}>
                      <td className="whitespace-nowrap tabular-nums @max-3xl:col-start-1 @max-3xl:row-start-4 @max-3xl:system-xs-regular @max-3xl:text-text-tertiary">
                        {formatTime(a.ts / 1000, 'YYYY-MM-DD HH:mm:ss')}
                      </td>
                      <td className="wrap-anywhere @max-3xl:col-span-2 @max-3xl:row-start-2">
                        <span aria-hidden className="me-2 text-text-tertiary @3xl:hidden">
                          Key
                        </span>
                        {a.keyName ?? '-'}
                      </td>
                      <td className="wrap-anywhere @max-3xl:col-span-2 @max-3xl:row-start-3">
                        <span aria-hidden className="me-2 text-text-tertiary @3xl:hidden">
                          资产
                        </span>
                        {a.asset ?? '-'}
                      </td>
                      <td className="font-mono wrap-anywhere text-text-primary @max-3xl:col-start-1 @max-3xl:row-start-1">
                        {a.tool}
                      </td>
                      <td className="@max-3xl:col-start-2 @max-3xl:row-start-1 @max-3xl:text-end">
                        <StatusBadge
                          tone={a.ok ? 'success' : 'error'}
                          label={a.ok ? '成功' : '失败'}
                        />
                      </td>
                      <td className="text-end tabular-nums @max-3xl:col-start-2 @max-3xl:row-start-4 @max-3xl:system-xs-regular @max-3xl:text-text-tertiary">
                        {a.ms} ms
                      </td>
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
