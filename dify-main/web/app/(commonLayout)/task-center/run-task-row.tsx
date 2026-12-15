import type { AgentTaskRunResponse } from '@dify/contracts/api/console/agent/types.gen'
import type { Session } from './use-session-tasks'
import { Button } from '@langgenius/dify-ui/button'
import { cn } from '@langgenius/dify-ui/cn'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useTimestamp from '@/hooks/use-timestamp'
import { SessionTurns } from './session-tasks'
import { RunProgress, RunStatus } from './task-status'

export function RunTaskRow({ session, run }: { session: Session; run: AgentTaskRunResponse }) {
  const { t } = useTranslation(['common', 'appLog'])
  const { formatTime } = useTimestamp()
  const [open, setOpen] = useState(false)
  const id = useId()
  const disclosure = {
    'aria-expanded': open,
    'aria-controls': open ? id : undefined,
    onClick: () => setOpen(!open),
  }
  const title = session.title || session.conversation_id
  return (
    <>
      <tr
        className={cn(
          'border-t border-divider-subtle transition-colors hover:bg-background-section @max-3xl:grid @max-3xl:grid-cols-[minmax(0,1fr)_auto] @max-3xl:items-center @max-3xl:gap-x-3 @max-3xl:gap-y-2 @max-3xl:px-4 @max-3xl:py-4 @3xl:h-16',
          open && 'bg-background-section',
        )}
      >
        <td className="min-w-0 @3xl:py-3.5 @3xl:ps-5 @3xl:pe-3">
          <button
            type="button"
            {...disclosure}
            className="flex w-full cursor-pointer items-center gap-2 rounded-md text-start focus-visible:outline-2 focus-visible:outline-state-accent-solid"
          >
            <span
              aria-hidden
              className={cn(
                'i-ri-arrow-right-s-line size-4 shrink-0 text-text-tertiary',
                open && 'rotate-90',
              )}
            />
            <span className="min-w-0">
              <span
                title={run.task_id}
                className="block truncate font-mono font-medium text-text-primary"
              >
                {run.task_id}
              </span>
              <span className="mt-1 block system-xs-regular text-text-tertiary tabular-nums">
                {formatTime(run.updated_at, 'YYYY-MM-DD HH:mm')}
              </span>
            </span>
          </button>
        </td>
        <td className="min-w-0 @max-3xl:col-span-2 @max-3xl:row-start-2 @3xl:px-3">
          <div className="truncate system-sm-medium text-text-primary">{session.agent.name}</div>
          <div className="mt-1 truncate system-xs-regular text-text-tertiary" title={title}>
            {title}
          </div>
        </td>
        <td className="min-w-0 @max-3xl:col-start-2 @max-3xl:row-start-1 @max-3xl:text-end @3xl:px-3">
          <RunStatus run={run} />
        </td>
        <td className="min-w-0 @3xl:ps-3 @3xl:pe-4">
          <RunProgress run={run} />
        </td>
        <td className="text-end @3xl:pe-6">
          <Button size="small" {...disclosure}>
            {t(($) => $['operation.viewDetails'])}
          </Button>
        </td>
      </tr>
      {open && (
        <tr id={id} className="bg-background-section @max-3xl:block">
          <td colSpan={5} className="space-y-2 px-4 pb-4 @max-3xl:block @3xl:ps-11 @3xl:pe-6">
            <div className="flex flex-wrap gap-x-5 system-xs-regular text-text-tertiary tabular-nums">
              <span>
                {t(($) => $['table.header.startTime'], { ns: 'appLog' })}{' '}
                {formatTime(run.started_at, 'YYYY-MM-DD HH:mm:ss')}
              </span>
              <span>
                {t(($) => $['table.header.updatedTime'], { ns: 'appLog' })}{' '}
                {formatTime(run.updated_at, 'YYYY-MM-DD HH:mm:ss')}
              </span>
            </div>
            <SessionTurns session={session} taskId={run.task_id} />
          </td>
        </tr>
      )}
    </>
  )
}
