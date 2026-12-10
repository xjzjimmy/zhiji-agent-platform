'use client'

import type {
  ModelProviderPluginSummaryResponse,
  ModelProviderSummaryListResponse,
} from '@dify/contracts/api/console/workspaces/types.gen'
import type { ReactNode } from 'react'
import { Button } from '@langgenius/dify-ui/button'
import { useQuery } from '@tanstack/react-query'
import { useAtomValue } from 'jotai'
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { usePluginSettingsAccess } from '@/app/components/plugins/plugin-page/use-reference-setting'
import { PluginCategoryEnum } from '@/app/components/plugins/types'
import { STEP_BY_STEP_TOUR_TARGETS } from '@/app/components/step-by-step-tour/target-registry'
import { workspacePermissionKeysAtom } from '@/context/permission-state'
import { useMarketplace } from '@/features/marketplace/client'
import { useCredentialPermissions } from '@/hooks/use-credential-permissions'
import { consoleQuery } from '@/service/console'
import { hasPermission } from '@/utils/permission'
import { UpdateSettingDialog } from '../update-setting-dialog'
import AddProviderDialog from './add-provider-dialog'
import ModelProviderPageBody from './model-provider-page-body'

const EMPTY_PROVIDERS: ModelProviderSummaryListResponse['data'] = []
const EMPTY_PLUGINS: ModelProviderSummaryListResponse['plugins'] = {}

type Props = Readonly<{
  layout?: (parts: { body: ReactNode; toolbar: ReactNode }) => ReactNode
  onOpenMarketplace?: () => void
  onSearchTextChange?: (value: string) => void
  searchText: string
  hideSystemModelSelectorProviderSettingsFooter?: boolean
}>

export type ModelProviderPluginSummary = ModelProviderPluginSummaryResponse & {
  latestVersion?: string
  latestUniqueIdentifier?: string
}

export default function ModelProviderPage({
  layout,
  onOpenMarketplace,
  onSearchTextChange,
  searchText,
  hideSystemModelSelectorProviderSettingsFooter,
}: Props) {
  const { t } = useTranslation(['modelProvider'])
  const marketplace = useMarketplace()
  const { canInstallPlugin, canSetPluginPreferences } = usePluginSettingsAccess()
  const permissions = useAtomValue(workspacePermissionKeysAtom)
  const { canCreateCredential, canManageCredential } = useCredentialPermissions()
  const canAddProvider =
    (marketplace && canInstallPlugin) ||
    canCreateCredential ||
    canManageCredential ||
    hasPermission(permissions, 'plugin.model_config')
  const [addProviderOpen, setAddProviderOpen] = useState(false)
  const [selection, setSelection] = useState<{ provider: string; configureRequest?: number }>()
  const configureSequenceRef = useRef(0)
  const addProviderTriggerRef = useRef<HTMLButtonElement>(null)
  const summaryQuery = useQuery(
    consoleQuery.workspaces.current.modelProviders.summary.get.queryOptions(),
  )
  const providers = summaryQuery.data?.data ?? EMPTY_PROVIDERS
  const plugins = summaryQuery.data?.plugins ?? EMPTY_PLUGINS
  const marketplacePluginIds = useMemo(
    () =>
      Object.values(plugins)
        .filter((plugin) => plugin.source === 'marketplace')
        .map((plugin) => plugin.plugin_id),
    [plugins],
  )
  const { data: latestVersions } = useQuery(
    consoleQuery.workspaces.current.plugin.list.latestVersions.post.queryOptions({
      input: { body: { plugin_ids: marketplacePluginIds } },
      enabled: marketplacePluginIds.length > 0 && canInstallPlugin,
    }),
  )

  const visibleProviders = useMemo(() => {
    const query = searchText.trim().toLowerCase()
    return providers
      .filter(
        (provider) =>
          provider.provider.toLowerCase().includes(query) ||
          Object.values(provider.label).some((label) => label?.toLowerCase().includes(query)),
      )
      .sort(
        (a, b) =>
          Number(b.is_configured) - Number(a.is_configured) ||
          Number(plugins[b.plugin_id]?.source === 'remote') -
            Number(plugins[a.plugin_id]?.source === 'remote'),
      )
  }, [plugins, providers, searchText])
  const selectedProvider =
    visibleProviders.find((provider) => provider.provider === selection?.provider) ??
    visibleProviders[0]
  const plugin = selectedProvider ? plugins[selectedProvider.plugin_id] : undefined
  const latestVersion = plugin && latestVersions?.versions[plugin.plugin_id]
  const pluginSummary = plugin
    ? {
        ...plugin,
        latestVersion: latestVersion?.version,
        latestUniqueIdentifier: latestVersion?.unique_identifier,
      }
    : undefined

  const toolbar = (
    <div className="flex w-full flex-wrap items-center justify-end gap-2">
      {canSetPluginPreferences && <UpdateSettingDialog category={PluginCategoryEnum.model} />}
      {canAddProvider && (
        <Button
          ref={addProviderTriggerRef}
          variant="primary"
          onClick={() => setAddProviderOpen(true)}
          data-step-by-step-tour-target={STEP_BY_STEP_TOUR_TARGETS.integrationModelProviderInstall}
        >
          <span aria-hidden className="i-ri-add-line size-4" />
          {t(($) => $['modelProvider.addProvider'])}
        </Button>
      )}
    </div>
  )

  const body = (
    <ModelProviderPageBody
      providers={providers}
      visibleProviders={visibleProviders}
      selectedProvider={selectedProvider}
      pluginSummary={pluginSummary}
      configureRequest={
        selectedProvider?.provider === selection?.provider ? selection?.configureRequest : undefined
      }
      onConfigureRequestHandled={(request) =>
        setSelection((current) =>
          current?.configureRequest === request ? { provider: current.provider } : current,
        )
      }
      onSelectProvider={(provider) => setSelection({ provider })}
      searchText={searchText}
      onSearchTextChange={onSearchTextChange ?? (() => {})}
      isLoading={summaryQuery.isPending}
      isError={summaryQuery.isError && !summaryQuery.data}
      onRetry={() => void summaryQuery.refetch()}
      canSetPluginPreferences={canSetPluginPreferences}
      hideSystemModelSelectorProviderSettingsFooter={hideSystemModelSelectorProviderSettingsFooter}
      onOpenMarketplace={onOpenMarketplace}
    />
  )

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {layout ? (
        layout({ body, toolbar })
      ) : (
        <>
          {toolbar}
          {body}
        </>
      )}
      {canAddProvider && (
        <AddProviderDialog
          triggerRef={addProviderTriggerRef}
          marketplace={marketplace}
          onOpenMarketplace={onOpenMarketplace}
          providers={providers}
          open={addProviderOpen}
          onOpenChange={setAddProviderOpen}
          onConfigure={(provider) => {
            onSearchTextChange?.('')
            setSelection({ provider, configureRequest: ++configureSequenceRef.current })
          }}
        />
      )}
    </div>
  )
}
