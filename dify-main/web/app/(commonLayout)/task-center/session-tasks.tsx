import type { AgentLogMessageItemResponse } from '@dify/contracts/api/console/agent/types.gen'
import type { Session, useSessionTasks } from './use-session-tasks'
import { Button } from '@langgenius/dify-ui/button'
import { cn } from '@langgenius/dify-ui/cn'
import { useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useTimestamp from '@/hooks/use-timestamp'
import { consoleQuery } from '@/service/console'
import { RunProgress, RunStatus, StatusBadge } from './task-status'
import { TASK_PAGE_SIZE } from './use-session-tasks'

function ReplyStatus({ message }: { message: AgentLogMessageItemResponse }) {
  const { t } = useTranslation(['agentRoster', 'appLog'])
  if (message.task) return <RunStatus run={message.task} />
  if (message.error || message.status === 'failed')
    return <StatusBadge tone="error" label={t(($) => $['status.failed'], { ns: 'appLog' })} />
  if (message.status === 'paused')
    return <StatusBadge tone="warning" label={t(($) => $['status.paused'], { ns: 'appLog' })} />
  // A reply confirms a conversation turn, not the outcome of any background job it mentions.
  return message.answer.trim() ? (
    <StatusBadge tone="normal" label={t(($) => $['taskCenter.replied'])} />
  ) : (
    <StatusBadge tone="disabled" label={t(($) => $['taskCenter.noReply'])} />
  )
}

export function SessionTurns({ session, taskId }: { session: Session; taskId?: string }) {
  const { t } = useTranslation(['agentRoster', 'agentV2', 'common'])
  const { formatTime } = useTimestamp()
  const [chosen, setChosen] = useState<number>()
  const params = { agent_id: session.agent.id, conversation_id: session.conversation_id }
  const queries = consoleQuery.agent.byAgentId.sessions.byConversationId.messages.get
  // This read-only API pages oldest first. Only load the count page and the page being viewed.
  const interval = session.task?.status === 'running' ? 5000 : 15000
  const first = useQuery({
    ...queries.queryOptions({
      input: { params, query: { page: 1, limit: taskId ? 1 : TASK_PAGE_SIZE, task_id: taskId } },
    }),
    refetchInterval: (query) => {
      if (!taskId) return interval
      return query.state.data?.data[0]?.task?.status === 'running' ? 5000 : false
    },
  })
  const pages = taskId ? 1 : Math.max(1, Math.ceil((first.data?.total ?? 0) / TASK_PAGE_SIZE))
  const page = Math.min(chosen ?? pages, pages)
  const other = useQuery({
    ...queries.queryOptions({ input: { params, query: { page, limit: TASK_PAGE_SIZE } } }),
    enabled: page > 1,
    refetchInterval: page === pages ? interval : false,
  })
  const current = page === 1 ? first : other
  const failed = first.isError ? first : current.isError ? current : null
  if (failed) {
    return (
      <div role="alert" className="flex items-center justify-center gap-3 py-4 text-text-secondary">
        {t(($) => $['agentDetail.logs.loadFailed'], { ns: 'agentV2' })}
        <Button size="small" onClick={() => void failed.refetch()}>
          {t(($) => $['operation.retry'], { ns: 'common' })}
        </Button>
      </div>
    )
  }
  if (current.isPending)
    return (
      <p role="status" className="py-4 text-center text-text-tertiary">
        {t(($) => $.loading, { ns: 'common' })}
      </p>
    )
  const messages = current.data?.data ?? []
  if (!messages.length)
    return (
      <p className="py-4 text-center text-text-tertiary">
        {t(($) => $['agentDetail.logs.empty'], { ns: 'agentV2' })}
      </p>
    )
  return (
    <div className="rounded-xl border border-divider-regular bg-components-panel-bg">
      <div className="flex flex-wrap items-center gap-2 border-b border-divider-subtle px-4 py-2.5 system-xs-medium text-text-tertiary">
        <span className="me-auto">
          {taskId ? (
            <span className="font-mono wrap-anywhere">{taskId}</span>
          ) : (
            <>
              {t(($) => $['agentDetail.logs.table.messageCount'], { ns: 'agentV2' })} ·{' '}
              {first.data?.total}
            </>
          )}
        </span>
        {pages > 1 && (
          <>
            <Button
              size="small"
              disabled={page === pages}
              onClick={() => setChosen(page + 1 === pages ? undefined : page + 1)}
            >
              {t(($) => $['pagination.previous'], { ns: 'common' })}
            </Button>
            <span className="tabular-nums">
              {pages - page + 1} / {pages}
            </span>
            <Button size="small" disabled={page === 1} onClick={() => setChosen(page - 1)}>
              {t(($) => $['pagination.next'], { ns: 'common' })}
            </Button>
          </>
        )}
      </div>
      <ol className="max-h-[min(30rem,55dvh)] divide-y divide-divider-subtle overflow-y-auto overscroll-contain">
        {[...messages].reverse().map((message) => (
          <li key={message.message_id} className="space-y-2 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 system-xs-regular text-text-tertiary tabular-nums">
              <ReplyStatus message={message} />
              {message.task && !taskId && (
                <>
                  <span className="font-mono wrap-anywhere">{message.task.task_id}</span>
                  <RunProgress run={message.task} />
                </>
              )}
              {message.created_at != null && formatTime(message.created_at, 'YYYY-MM-DD HH:mm:ss')}
            </div>
            <p className="system-sm-medium wrap-anywhere whitespace-pre-wrap text-text-primary">
              {message.query}
            </p>
            {message.answer && (
              <p className="system-sm-regular wrap-anywhere whitespace-pre-wrap text-text-secondary">
                {message.answer}
              </p>
            )}
            {message.error && (
              <p className="wrap-anywhere text-text-destructive">{message.error}</p>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}

function SessionRow({ session }: { session: Session }) {
  const { t } = useTranslation(['agentRoster', 'common'])
  const [open, setOpen] = useState(false)
  const id = useId()
  const { formatTime } = useTimestamp()
  return (
    <li className={cn('transition-colors', open && 'bg-background-section')}>
      <button
        type="button"
        className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3 text-start hover:bg-background-default-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-state-accent-solid @3xl:grid-cols-[minmax(0,1fr)_16%_14%_10rem_1.25rem] @3xl:gap-x-5 @3xl:px-6 @3xl:py-4"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        <span className="system-sm-medium wrap-anywhere text-text-primary @max-3xl:col-span-2">
          <span className={cn('block', !open && 'line-clamp-2')}>
            {session.title || t(($) => $['chat.conversationName'], { ns: 'common' })}
          </span>
          {session.task && (
            <span className="mt-1 flex flex-wrap items-center gap-2">
              <RunStatus run={session.task} />
              <RunProgress run={session.task} />
            </span>
          )}
        </span>
        <span className="flex min-w-0 items-center gap-2 system-sm-medium text-text-secondary">
          <span
            aria-hidden
            className="i-ri-robot-2-line size-4 shrink-0 text-util-colors-blue-blue-600"
          />
          <span className="wrap-anywhere">{session.agent.name}</span>
        </span>
        <span className="system-xs-medium text-text-tertiary @max-3xl:col-start-1">
          {session.source === 'workbench'
            ? t(($) => $['sessionManagement.workbench'])
            : t(($) => $['sessionManagement.webapp'])}
        </span>
        <span className="system-sm-regular whitespace-nowrap text-text-secondary tabular-nums @max-3xl:col-start-2 @max-3xl:row-start-2 @max-3xl:system-xs-regular">
          {formatTime(session.updated_at, 'YYYY-MM-DD HH:mm')}
        </span>
        <span
          aria-hidden
          className={cn(
            'i-ri-arrow-down-s-line size-5 justify-self-end text-text-tertiary transition-transform',
            open && 'rotate-180 text-util-colors-blue-blue-600',
          )}
        />
      </button>
      {open && (
        <div className="px-4 pb-4 @3xl:px-6" id={id}>
          <SessionTurns session={session} />
        </div>
      )}
    </li>
  )
}

export function SessionTasks({
  result,
  pending,
}: {
  result: ReturnType<typeof useSessionTasks>
  pending: boolean
}) {
  const { t } = useTranslation(['agentRoster', 'agentV2', 'common'])
  return (
    <>
      {result.failed.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm text-text-destructive @3xl:px-6"
        >
          {result.failed.join('、')} ·{' '}
          {t(($) => $['agentDetail.logs.loadFailed'], { ns: 'agentV2' })}
          <Button size="small" onClick={result.retry}>
            {t(($) => $['operation.retry'], { ns: 'common' })}
          </Button>
        </div>
      )}
      <div className="hidden grid-cols-[minmax(0,1fr)_16%_14%_10rem_1.25rem] gap-x-5 border-y border-divider-subtle bg-background-section px-6 py-3 system-xs-medium text-text-tertiary @3xl:grid">
        <span>
          {t(($) => $['chat.conversationName'], { ns: 'common' })} ·{' '}
          {t(($) => $['taskCenter.grouped'])}
        </span>
        <span>{t(($) => $['roster.title'])}</span>
        <span>{t(($) => $['sessionManagement.source'])}</span>
        <span className="flex items-center gap-1">
          {t(($) => $['agentDetail.logs.table.updatedTime'], { ns: 'agentV2' })}
          <span aria-hidden className="i-ri-arrow-down-line size-3.5" />
        </span>
      </div>
      {pending || result.pending ? (
        <p role="status" className="py-10 text-center text-sm text-text-tertiary">
          {t(($) => $.loading, { ns: 'common' })}
        </p>
      ) : result.rows.length ? (
        <ul className="divide-y divide-divider-subtle">
          {result.rows.map((session) => (
            <SessionRow key={`${session.agent.id}:${session.conversation_id}`} session={session} />
          ))}
        </ul>
      ) : (
        !result.failed.length && (
          <p className="py-10 text-center text-sm text-text-tertiary">
            {t(($) => $['sessionManagement.empty'])}
          </p>
        )
      )}
    </>
  )
}
