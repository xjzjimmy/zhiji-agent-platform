import type { StatusDotStatus } from '@langgenius/dify-ui/status-dot'
import { cn } from '@langgenius/dify-ui/cn'
import { StatusDot } from '@langgenius/dify-ui/status-dot'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SkeletonRectangle } from '@/app/components/base/skeleton'
import useTimestamp from '@/hooks/use-timestamp'
import { formatFileSize } from '@/utils/format'

export type ShannonTaskRow = {
  task_id: string
  createdAt?: number
  status: string
  target: string
  phase?: string
  progress?: number
  error?: string
  artifacts?: Array<{ name: string; type: string; size: number; mtimeMs?: number }>
}

const STATUS_STYLES = {
  success: 'bg-state-success-hover text-util-colors-green-green-700',
  error: 'bg-state-destructive-hover text-util-colors-red-red-700',
  normal: 'bg-state-accent-hover text-util-colors-blue-blue-700',
  warning: 'bg-state-warning-hover text-util-colors-orange-orange-700',
  disabled: 'bg-state-base-active text-text-secondary',
}

export function StatusBadge({ tone, label }: { tone: StatusDotStatus; label: string }) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 system-xs-medium',
        STATUS_STYLES[tone],
      )}
    >
      <StatusDot status={tone} size="small" className="rounded-full" />
      <span className="min-w-0 wrap-anywhere">{label}</span>
    </span>
  )
}

const TASK_TONES: Record<string, StatusDotStatus> = {
  succeeded: 'success',
  failed: 'error',
  running: 'normal',
  queued: 'warning',
  canceled: 'disabled',
}

const PROGRESS_COLORS = {
  success: 'bg-state-success-solid',
  error: 'bg-state-destructive-solid',
  normal: 'bg-state-accent-solid',
  warning: 'bg-state-warning-solid',
  disabled: 'bg-util-colors-gray-gray-400',
}

function artifactHref(taskId: string, name: string) {
  return `/platform-files/tasks/shannon/${taskId}/files/${encodeURIComponent(name)}`
}

function ArtifactList({ task }: { task: ShannonTaskRow }) {
  const { t } = useTranslation(['appLog'])
  const { formatTime } = useTimestamp()
  const files = [...(task.artifacts ?? [])].sort((a, b) => (b.mtimeMs ?? 0) - (a.mtimeMs ?? 0))

  return (
    <div className="overflow-hidden rounded-xl border border-divider-regular bg-components-panel-bg">
      <div className="flex items-center justify-between gap-2 border-b border-divider-subtle px-4 py-2.5 system-xs-medium text-text-tertiary">
        <span>{t(($) => $['runDetail.fileListLabel'])}</span>
        <span className="flex items-center gap-1">
          {t(($) => $['table.header.updatedTime'])}
          <span aria-hidden className="i-ri-arrow-down-line size-3.5" />
        </span>
      </div>
      <ul className="max-h-[min(16rem,45dvh)] divide-y divide-divider-subtle overflow-y-auto">
        {files.map((file) => (
          <li key={file.name}>
            <a
              href={artifactHref(task.task_id, file.name)}
              className="group/file flex items-center gap-3 px-3 py-2.5 text-text-secondary transition-colors hover:bg-state-accent-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-state-accent-solid @2xl:px-4"
            >
              <span
                aria-hidden
                className="i-ri-file-text-line size-4 shrink-0 text-util-colors-blue-blue-600"
              />
              <span className="flex min-w-0 grow flex-col gap-1 @2xl:flex-row @2xl:items-center @2xl:gap-5">
                <span className="min-w-0 grow leading-5 wrap-anywhere group-hover/file:text-util-colors-blue-blue-700">
                  {file.name}
                </span>
                <span className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-0.5 system-xs-regular text-text-tertiary tabular-nums @2xl:gap-x-6">
                  <span>{formatFileSize(file.size)}</span>
                  <span className="@2xl:w-32 @2xl:text-end">
                    {file.mtimeMs != null
                      ? formatTime(file.mtimeMs / 1000, 'YYYY-MM-DD HH:mm:ss')
                      : '—'}
                  </span>
                </span>
              </span>
              <span
                aria-hidden
                className="i-ri-arrow-right-up-line size-4 shrink-0 text-text-tertiary"
              />
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}

type TaskPanel = 'details' | 'files'

function TaskRow({ task, label }: { task: ShannonTaskRow; label: string }) {
  const { t } = useTranslation(['skill'])
  const { formatTime } = useTimestamp()
  const [panel, setPanel] = useState<TaskPanel | null>(null)
  const panelId = useId()
  const taskId = useId()
  const countId = useId()
  const count = task.artifacts?.length ?? 0
  const expanded = panel === 'files' && !count ? null : panel
  const tone = TASK_TONES[task.status] ?? 'disabled'
  const progress = Math.min(100, Math.max(0, task.progress ?? 0))
  const disclosure = (name: TaskPanel) => ({
    'aria-expanded': expanded === name,
    'aria-controls': expanded === name ? panelId : undefined,
    onClick: () => setPanel(expanded === name ? null : name),
  })

  return (
    <>
      <tr
        className={cn(
          'border-t border-divider-subtle transition-colors hover:bg-background-section @max-3xl:grid @max-3xl:grid-cols-[minmax(0,1fr)_auto] @max-3xl:items-center @max-3xl:gap-x-3 @max-3xl:gap-y-2 @max-3xl:px-4 @max-3xl:py-4 @3xl:h-16',
          expanded && 'bg-background-section',
        )}
      >
        <td className="min-w-0 @3xl:py-3.5 @3xl:ps-5 @3xl:pe-3">
          <button
            type="button"
            {...disclosure('details')}
            className="group/task flex w-full cursor-pointer items-center gap-2 rounded-md text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-state-accent-solid"
          >
            <span
              aria-hidden
              className={cn(
                'i-ri-arrow-right-s-line size-4 shrink-0 text-text-tertiary transition-transform group-hover/task:text-text-accent',
                expanded === 'details' && 'rotate-90',
              )}
            />
            <span className="min-w-0">
              <span
                id={taskId}
                className="block truncate font-mono font-medium text-text-primary group-hover/task:text-util-colors-blue-blue-700"
              >
                {task.task_id}
              </span>
              {task.createdAt != null && (
                <span className="mt-1 block system-xs-regular whitespace-nowrap text-text-tertiary tabular-nums">
                  {formatTime(task.createdAt / 1000, 'YYYY-MM-DD HH:mm')}
                </span>
              )}
            </span>
          </button>
        </td>
        <td className="min-w-0 @max-3xl:col-span-2 @max-3xl:row-start-2 @3xl:px-3">
          <div className="truncate">{task.target || '—'}</div>
        </td>
        <td className="min-w-0 @max-3xl:col-start-2 @max-3xl:row-start-1 @max-3xl:text-end @3xl:px-3">
          <StatusBadge tone={tone} label={label} />
          {task.error && (
            <button
              type="button"
              {...disclosure('details')}
              className="mt-1 block w-full cursor-pointer truncate rounded text-start system-xs-regular text-text-tertiary hover:underline focus-visible:outline-2 focus-visible:outline-state-accent-solid @max-3xl:hidden"
            >
              {task.error}
            </button>
          )}
        </td>
        <td className="min-w-0 @3xl:ps-3 @3xl:pe-4 @5xl:pe-8">
          <div className="flex items-center gap-2 system-xs-regular">
            <span className="grow truncate text-text-tertiary">{task.phase || '—'}</span>
            <span className="font-medium tabular-nums">{progress}%</span>
          </div>
          <div
            aria-hidden
            className="mt-1.5 h-1 overflow-hidden rounded-full bg-util-colors-gray-gray-200"
          >
            <div
              className={cn('h-full rounded-full', PROGRESS_COLORS[tone])}
              style={{ width: `${progress}%` }}
            />
          </div>
        </td>
        <td className="text-end @3xl:pe-6">
          {count ? (
            <button
              type="button"
              {...disclosure('files')}
              aria-labelledby={`${countId} ${taskId}`}
              className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-lg bg-state-accent-hover px-2.5 py-1.5 system-xs-medium text-util-colors-blue-blue-700 transition-colors hover:bg-state-accent-active focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-state-accent-solid"
            >
              <span aria-hidden className="i-ri-folder-3-line size-4 shrink-0" />
              <span id={countId}>{t(($) => $['skillManagement.detail.fileCount'], { count })}</span>
              <span
                aria-hidden
                className={cn(
                  'i-ri-arrow-down-s-line size-3.5 shrink-0',
                  expanded === 'files' && 'rotate-180',
                )}
              />
            </button>
          ) : (
            <span className="text-text-quaternary @max-3xl:hidden">—</span>
          )}
        </td>
      </tr>
      {expanded && (
        <tr id={panelId} className="bg-background-section @max-3xl:block">
          <td colSpan={5} className="space-y-3 px-4 pb-4 @max-3xl:block @3xl:ps-11 @3xl:pe-6">
            {expanded === 'files' ? (
              <ArtifactList task={task} />
            ) : (
              <>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 leading-5 wrap-anywhere">
                  <dt className="text-text-tertiary">任务</dt>
                  <dd className="font-mono">{task.task_id}</dd>
                  <dt className="text-text-tertiary">目标</dt>
                  <dd>{task.target || '—'}</dd>
                  {task.phase && (
                    <>
                      <dt className="text-text-tertiary">阶段/进度</dt>
                      <dd>
                        {task.phase} · {progress}%
                      </dd>
                    </>
                  )}
                </dl>
                {task.error && (
                  <div className="flex gap-2 rounded-lg border border-divider-subtle bg-components-panel-bg p-3 leading-5">
                    <span
                      aria-hidden
                      className={cn(
                        'mt-0.5 i-ri-information-line size-4 shrink-0',
                        tone === 'error' ? 'text-text-destructive' : 'text-text-tertiary',
                      )}
                    />
                    <p className="max-h-40 min-w-0 grow overflow-y-auto wrap-anywhere whitespace-pre-wrap">
                      {task.error}
                    </p>
                  </div>
                )}
              </>
            )}
          </td>
        </tr>
      )}
    </>
  )
}

export function TaskTable({
  tasks,
  loading,
  labels,
}: {
  tasks: ShannonTaskRow[]
  loading: boolean
  labels: Record<string, string>
}) {
  const { t } = useTranslation(['appLog'])
  return (
    <table
      aria-labelledby="task-center-tasks-heading"
      aria-busy={loading}
      className="w-full table-fixed text-start system-sm-regular text-text-secondary @max-3xl:block"
    >
      <colgroup className="@max-3xl:hidden">
        <col className="w-[22%]" />
        <col />
        <col className="w-[16%] @5xl:w-1/5" />
        <col className="w-[22%] @5xl:w-[24%]" />
        <col className="w-36" />
      </colgroup>
      <thead className="border-t border-divider-subtle bg-background-section system-xs-medium text-text-tertiary @max-3xl:sr-only">
        <tr className="h-10 [&>th]:font-medium">
          <th className="ps-11 text-start" scope="col" aria-sort="descending">
            <span className="flex items-center gap-1">
              任务 / {t(($) => $['table.header.time'])}
              <span aria-hidden className="i-ri-arrow-down-line size-3.5" />
            </span>
          </th>
          <th className="px-3 text-start" scope="col">
            目标
          </th>
          <th className="px-3 text-start" scope="col">
            状态
          </th>
          <th className="px-3 text-start" scope="col">
            阶段/进度
          </th>
          <th className="pe-6 text-end" scope="col">
            产物
          </th>
        </tr>
      </thead>
      <tbody className="@max-3xl:block">
        {loading ? (
          <tr className="border-t border-divider-subtle @max-3xl:block">
            <td colSpan={5} className="space-y-4 px-6 py-5 @max-3xl:block">
              <SkeletonRectangle className="h-8 rounded-lg motion-safe:animate-pulse" />
              <SkeletonRectangle className="h-8 rounded-lg motion-safe:animate-pulse" />
              <SkeletonRectangle className="h-8 rounded-lg motion-safe:animate-pulse" />
            </td>
          </tr>
        ) : tasks.length === 0 ? (
          <tr className="border-t border-divider-subtle @max-3xl:block">
            <td className="py-10 text-center text-text-tertiary @max-3xl:block" colSpan={5}>
              <span
                aria-hidden
                className="mx-auto mb-2 i-ri-inbox-2-line size-7 text-text-empty-state-icon"
              />
              暂无任务
            </td>
          </tr>
        ) : (
          tasks.map((task) => (
            <TaskRow key={task.task_id} task={task} label={labels[task.status] ?? task.status} />
          ))
        )}
      </tbody>
    </table>
  )
}
