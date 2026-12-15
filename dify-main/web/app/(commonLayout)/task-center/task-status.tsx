import type { AgentTaskRunResponse } from '@dify/contracts/api/console/agent/types.gen'
import type { StatusDotStatus } from '@langgenius/dify-ui/status-dot'
import { cn } from '@langgenius/dify-ui/cn'
import { StatusDot } from '@langgenius/dify-ui/status-dot'
import { useTranslation } from 'react-i18next'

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

export function RunStatus({ run }: { run: AgentTaskRunResponse }) {
  const { t } = useTranslation(['evaluation', 'agentRoster'])
  switch (run.status) {
    case 'running':
      return <StatusBadge tone="normal" label={t(($) => $['history.status.running'])} />
    case 'succeeded':
      return <StatusBadge tone="success" label={t(($) => $['history.status.completed'])} />
    case 'failed':
      return <StatusBadge tone="error" label={t(($) => $['history.status.failed'])} />
    case 'canceled':
      return <StatusBadge tone="disabled" label={t(($) => $['history.status.cancelled'])} />
    case 'interrupted':
      return (
        <StatusBadge
          tone="warning"
          label={t(($) => $['taskCenter.interrupted'], { ns: 'agentRoster' })}
        />
      )
  }
}

export function RunProgress({ run }: { run: AgentTaskRunResponse }) {
  const { t } = useTranslation(['agentRoster'])
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 system-xs-regular text-text-tertiary tabular-nums">
      {run.status === 'running' && (
        <span className="system-xs-medium text-text-accent">
          {run.calls > run.returned
            ? t(($) => $['taskCenter.executingTools'])
            : t(($) => $['taskCenter.processing'])}
        </span>
      )}
      <span>
        {t(($) => $['taskCenter.toolCalls'])} {run.calls} ·{' '}
        {t(($) => $['taskCenter.returned'], { returned: run.returned })}
      </span>
    </span>
  )
}
