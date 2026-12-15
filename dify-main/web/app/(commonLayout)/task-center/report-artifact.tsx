import type { AgentTaskReportResponse } from '@dify/contracts/api/console/agent/types.gen'
import { useTranslation } from 'react-i18next'
import { formatFileSize } from '@/utils/format'

export function ReportArtifact({ report }: { report: AgentTaskReportResponse }) {
  const { t } = useTranslation(['common'])
  const { artifact } = report
  if (report.origin !== 'verified' || report.status !== 'succeeded' || !artifact) return null

  return (
    <a
      href={artifact.download_url}
      download={artifact.name}
      className="mt-1 flex w-fit max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded text-start system-xs-medium text-util-colors-blue-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-state-accent-solid"
    >
      <span className="inline-flex items-center gap-1">
        <span aria-hidden className="i-ri-download-2-line size-3.5 shrink-0" />
        {t(($) => $['operation.download'])}
      </span>
      <span className="min-w-0 wrap-anywhere">{artifact.name}</span>
      <span className="system-xs-regular whitespace-nowrap text-text-tertiary tabular-nums">
        {formatFileSize(artifact.size)}
      </span>
    </a>
  )
}
