'use client'

import { Button } from '@langgenius/dify-ui/button'
import { Textarea } from '@langgenius/dify-ui/textarea'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAtomValue } from 'jotai'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { currentWorkspaceIdAtom, isCurrentWorkspaceManagerAtom } from '@/context/workspace-state'
import { deploymentEditionAtom } from '@/features/system-features/state'
import { consoleQuery } from '@/service/console'
import { getErrorMessage } from '@/utils/error-message'

const allowlist = consoleQuery.platform.urlImportAllowlist

function AllowlistSettings({ workspaceId }: { workspaceId: string }) {
  const { t } = useTranslation(['tools', 'common', 'deployments'])
  const headingId = useId()
  const originsId = useId()
  const helpId = useId()
  const queryClient = useQueryClient()
  const settingsOptions = allowlist.get.queryOptions({
    context: { silent: true },
    queryKey: [...allowlist.get.queryKey(), workspaceId],
    retry: false,
  })
  const settings = useQuery(settingsOptions)
  const save = useMutation(allowlist.put.mutationOptions({ context: { silent: true } }))
  const [draft, setDraft] = useState<string | null>(null)
  const savedOrigins = settings.data?.origins.join('\n')
  const displayedOrigins = draft ?? savedOrigins ?? ''

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-2xl border border-divider-subtle bg-components-panel-bg p-5 shadow-[0_8px_28px_rgba(23,28,24,0.035)] sm:p-6"
    >
      <h2 id={headingId} className="text-base font-semibold text-text-primary">
        {t(($) => $['platform.urlImportAllowlist.title'], { ns: 'tools' })}
      </h2>
      {settings.isPending && (
        <div className="mt-4 h-28 animate-pulse rounded-xl bg-background-section-burn">
          <span className="sr-only" role="status">
            {t(($) => $.loading, { ns: 'common' })}
          </span>
        </div>
      )}
      {settings.isError && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-text-destructive">
            {t(($) => $['common.loadFailed'], { ns: 'deployments' })}
          </p>
          <Button variant="secondary" onClick={() => void settings.refetch()}>
            {t(($) => $['operation.retry'], { ns: 'common' })}
          </Button>
        </div>
      )}
      {settings.isSuccess && (
        <form
          className="mt-4 max-w-2xl space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            const origins = displayedOrigins
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean)
            save.mutate(
              { body: { origins } },
              {
                onSuccess: (response) => {
                  queryClient.setQueryData(settingsOptions.queryKey, response)
                  setDraft(null)
                },
              },
            )
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor={originsId} className="block text-sm font-medium text-text-secondary">
              {t(($) => $['platform.urlImportAllowlist.origins'], { ns: 'tools' })}
            </label>
            <p id={helpId} className="text-sm text-text-tertiary">
              {t(($) => $['platform.urlImportAllowlist.help'], { ns: 'tools' })}
            </p>
            <Textarea
              id={originsId}
              aria-describedby={helpId}
              autoCapitalize="none"
              disabled={save.isPending}
              placeholder="https://files.example.com"
              rows={4}
              spellCheck={false}
              value={displayedOrigins}
              onValueChange={(value) => {
                setDraft(value)
                if (save.isError) save.reset()
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="submit"
              variant="primary"
              disabled={displayedOrigins === savedOrigins}
              loading={save.isPending}
            >
              {t(($) => $['operation.save'], { ns: 'common' })}
            </Button>
            {save.isError && (
              <p role="alert" className="text-sm text-text-destructive">
                {getErrorMessage(save.error) ?? t(($) => $['api.actionFailed'], { ns: 'common' })}
              </p>
            )}
            {save.isSuccess && draft === null && (
              <p role="status" className="text-sm text-text-success">
                {t(($) => $['actionMsg.modifiedSuccessfully'], { ns: 'common' })}
              </p>
            )}
          </div>
        </form>
      )}
    </section>
  )
}

function SelfHostedAllowlist({ workspaceId }: { workspaceId: string }) {
  const deploymentEdition = useAtomValue(deploymentEditionAtom)
  return deploymentEdition === 'CLOUD' ? null : <AllowlistSettings workspaceId={workspaceId} />
}

export default function UrlImportAllowlist() {
  const workspaceId = useAtomValue(currentWorkspaceIdAtom)
  const canManage = useAtomValue(isCurrentWorkspaceManagerAtom)
  if (!workspaceId || !canManage) return null
  return <SelfHostedAllowlist key={workspaceId} workspaceId={workspaceId} />
}
