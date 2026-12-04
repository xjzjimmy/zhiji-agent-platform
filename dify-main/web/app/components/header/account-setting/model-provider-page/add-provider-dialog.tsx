import type { ModelProviderSummaryResponse } from '@dify/contracts/api/console/workspaces/types.gen'
import type { RefObject } from 'react'
import type { Plugin } from '@/app/components/plugins/types'
import type { MarketplaceLinks } from '@/features/marketplace/links'
import { Button } from '@langgenius/dify-ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogHeaderCloseButton,
  DialogTitle,
} from '@langgenius/dify-ui/dialog'
import { skipToken, useQuery } from '@tanstack/react-query'
import { useDebounce } from 'ahooks'
import { useAtomValue } from 'jotai'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LoadingPlaceholder } from '@/app/components/base/loading-placeholder'
import { SearchInput } from '@/app/components/base/search-input'
import PluginIcon from '@/app/components/plugins/card/base/card-icon'
import InstallFromMarketplace from '@/app/components/plugins/install-plugin/install-from-marketplace'
import { useMarketplacePlugins } from '@/app/components/plugins/marketplace/query'
import { usePluginSettingsAccess } from '@/app/components/plugins/plugin-page/use-reference-setting'
import { PluginCategoryEnum, TaskStatus } from '@/app/components/plugins/types'
import { workspacePermissionKeysAtom } from '@/context/permission-state'
import { useResolvedTheme } from '@/features/theme/hooks'
import { useCredentialPermissions } from '@/hooks/use-credential-permissions'
import { renderI18nObject } from '@/i18n/metadata'
import Link from '@/next/link'
import { consoleQuery } from '@/service/console'
import { hasPermission } from '@/utils/permission'
import { ConfigurationMethodEnum } from './declarations'
import { useLanguage } from './hooks'

const SUMMARY_POLL_INTERVAL = 1_000
const SUMMARY_WAIT_TIMEOUT = 30_000

type AddProviderDialogProps = {
  marketplace: MarketplaceLinks | null
  onConfigure: (providerId: string) => void
  onOpenMarketplace?: () => void
  onOpenChange: (open: boolean) => void
  open: boolean
  providers: readonly ModelProviderSummaryResponse[]
  triggerRef?: RefObject<HTMLButtonElement | null>
}

type InstallProgress = {
  plugin: Plugin
  taskId?: string
}

function ProviderOption({
  description,
  icon,
  label,
  onSelect,
  action,
}: {
  description: string
  icon?: string
  label: string
  onSelect: () => void
  action: string
}) {
  return (
    <li className="flex items-center gap-3 rounded-xl border border-divider-regular p-3">
      {icon && <PluginIcon src={icon} size="small" />}
      <div className="min-w-0 flex-1">
        <div className="system-sm-semibold wrap-break-word text-text-primary">{label}</div>
        <div className="system-xs-regular wrap-break-word text-text-tertiary">{description}</div>
      </div>
      <Button
        aria-label={`${action} ${label}`}
        className="shrink-0"
        size="small"
        onClick={onSelect}
      >
        {action}
      </Button>
    </li>
  )
}

function AddProviderContent({
  marketplace,
  onConfigure,
  onOpenMarketplace,
  open,
  providers,
  searchInputRef,
}: Pick<
  AddProviderDialogProps,
  'marketplace' | 'onConfigure' | 'onOpenMarketplace' | 'open' | 'providers'
> & {
  searchInputRef: RefObject<HTMLInputElement | null>
}) {
  const { t } = useTranslation(['common', 'modelProvider', 'plugin', 'workflow'])
  const language = useLanguage()
  const theme = useResolvedTheme()
  const [search, setSearch] = useState('')
  const [installingPlugin, setInstallingPlugin] = useState<Plugin>()
  const [installProgress, setInstallProgress] = useState<InstallProgress>()
  const [waitExpired, setWaitExpired] = useState(false)
  const canConfigureModels = hasPermission(
    useAtomValue(workspacePermissionKeysAtom),
    'plugin.model_config',
  )
  const { canCreateCredential, canManageCredential } = useCredentialPermissions()
  const { canInstallPlugin, isPermissionLoading, permissionError } = usePluginSettingsAccess()
  const canConfigureCredentials = canCreateCredential || canManageCredential
  const canInstallFromMarketplace = marketplace !== null && canInstallPlugin
  const searchTerm = search.trim()
  const marketplaceSearchTerm = useDebounce(searchTerm, { wait: 250 })

  const installedIds = useQuery(
    consoleQuery.workspaces.current.plugin.installedIds.get.queryOptions({
      input: { query: { category: 'model' } },
      enabled: open && canInstallFromMarketplace && !installProgress,
      select: (data) => data.plugin_ids,
    }),
  )
  const marketplacePlugins = useMarketplacePlugins(
    open && canInstallFromMarketplace && !installProgress && installedIds.isSuccess
      ? {
          category: PluginCategoryEnum.model,
          query: marketplaceSearchTerm,
          type: 'plugin',
          page_size: 30,
          sort_by: 'install_count',
          sort_order: 'DESC',
        }
      : undefined,
  )
  const installedPluginIds = new Set([
    ...providers.map((provider) => provider.plugin_id),
    ...(installedIds.data ?? []),
  ])
  const allMarketplacePlugins = marketplacePlugins.data?.pages.flatMap((page) => page.plugins) ?? []
  const marketplaceOptions = Array.from(
    new Map(
      allMarketplacePlugins
        .filter(
          (plugin) =>
            plugin.category === PluginCategoryEnum.model &&
            plugin.type !== 'bundle' &&
            !installedPluginIds.has(plugin.plugin_id),
        )
        .map((plugin) => [plugin.plugin_id, plugin]),
    ).values(),
  )
  const unconfiguredProviders = providers.filter((provider) => {
    if (provider.is_configured) return false
    const supportsConfiguration =
      (canConfigureCredentials &&
        provider.configurate_methods.includes(ConfigurationMethodEnum.predefinedModel)) ||
      (canConfigureModels &&
        provider.configurate_methods.includes(ConfigurationMethodEnum.customizableModel))
    return (
      supportsConfiguration &&
      [
        provider.provider,
        renderI18nObject(provider.label, language),
        provider.description && renderI18nObject(provider.description, language),
      ].some((value) => value?.toLowerCase().includes(searchTerm.toLowerCase()))
    )
  })

  const task = useQuery(
    consoleQuery.workspaces.current.plugin.tasks.byTaskId.get.queryOptions({
      input: installProgress?.taskId ? { params: { task_id: installProgress.taskId } } : skipToken,
      enabled: open && !installingPlugin,
      refetchInterval: ({ state }) => {
        if (state.status === 'error') return false
        const status = state.data?.task.plugins.find(
          (plugin) =>
            plugin.plugin_unique_identifier === installProgress?.plugin.latest_package_identifier,
        )?.status
        return status === TaskStatus.pending || status === TaskStatus.running ? 2_000 : false
      },
      retry: false,
    }),
  )
  const taskPlugin = task.data?.task.plugins.find(
    (plugin) =>
      plugin.plugin_unique_identifier === installProgress?.plugin.latest_package_identifier,
  )
  const taskFailed =
    !!installProgress?.taskId &&
    !!task.data &&
    (!taskPlugin || taskPlugin.status === TaskStatus.failed)
  const installed =
    !!installProgress && (!installProgress.taskId || taskPlugin?.status === TaskStatus.success)
  const summary = useQuery(
    consoleQuery.workspaces.current.modelProviders.summary.get.queryOptions({
      enabled: open && installed && !installingPlugin && !waitExpired,
      refetchInterval: ({ state }) =>
        state.status === 'error' ||
        state.data?.data.some(
          (provider) => provider.plugin_id === installProgress?.plugin.plugin_id,
        )
          ? false
          : SUMMARY_POLL_INTERVAL,
      retry: false,
    }),
  )
  const installedProviders = installed
    ? (summary.data?.data.filter(
        (provider) => provider.plugin_id === installProgress.plugin.plugin_id,
      ) ?? [])
    : []
  const singleProviderId =
    installedProviders.length === 1 ? installedProviders[0]?.provider : undefined
  const waitingForProvider =
    open && installed && installedProviders.length === 0 && !summary.isError && !waitExpired

  useEffect(() => {
    if (!singleProviderId || !open || installingPlugin) return
    onConfigure(singleProviderId)
  }, [singleProviderId, open, installingPlugin, onConfigure])

  useEffect(() => {
    if (!waitingForProvider) return
    const timer = window.setTimeout(() => setWaitExpired(true), SUMMARY_WAIT_TIMEOUT)
    return () => window.clearTimeout(timer)
  }, [waitingForProvider])

  const renderInstalledProvider = (provider: ModelProviderSummaryResponse) => (
    <ProviderOption
      key={provider.provider}
      description={provider.provider}
      icon={provider.icon_small ? renderI18nObject(provider.icon_small, language) : undefined}
      label={renderI18nObject(provider.label, language) || provider.provider}
      action={t(($) => $['modelProvider.selector.configure'], { ns: 'modelProvider' })}
      onSelect={() => onConfigure(provider.provider)}
    />
  )

  if (installProgress && !installingPlugin) {
    return (
      <DialogBody className="flex flex-col gap-3">
        {installedProviders.length > 1 && (
          <>
            <p className="system-sm-medium text-text-secondary">
              {t(($) => $['modelProvider.chooseInstalledProvider'], { ns: 'modelProvider' })}
            </p>
            <ul className="flex flex-col gap-2">
              {installedProviders.map(renderInstalledProvider)}
            </ul>
          </>
        )}
        {taskFailed && (
          <p role="alert" className="system-sm-regular wrap-break-word text-text-destructive">
            {taskPlugin?.message || t(($) => $['installModal.installFailedDesc'], { ns: 'plugin' })}
          </p>
        )}
        {!installed && !taskFailed && !task.isError && (
          <LoadingPlaceholder label={t(($) => $['installModal.installing'], { ns: 'plugin' })} />
        )}
        {waitingForProvider && (
          <LoadingPlaceholder
            label={t(($) => $['modelProvider.waitingForProvider'], { ns: 'modelProvider' })}
          />
        )}
        {(task.isError || (installed && (summary.isError || waitExpired))) &&
          installedProviders.length === 0 && (
            <div className="flex items-center justify-between gap-2">
              <p role="alert" className="system-sm-regular text-text-secondary">
                {waitExpired
                  ? t(($) => $['modelProvider.providerNotAvailableAfterInstall'], {
                      ns: 'modelProvider',
                    })
                  : t(($) => $['errorBoundary.title'], { ns: 'common' })}
              </p>
              <Button
                onClick={() => {
                  if (installed) {
                    setWaitExpired(false)
                    void summary.refetch()
                  } else {
                    void task.refetch()
                  }
                }}
              >
                {t(($) => $['operation.retry'], { ns: 'common' })}
              </Button>
            </div>
          )}
        <Button
          className="self-start"
          onClick={() => {
            setInstallProgress(undefined)
            setWaitExpired(false)
          }}
        >
          {t(($) => $['operation.back'], { ns: 'common' })}
        </Button>
      </DialogBody>
    )
  }

  const catalogError =
    canInstallFromMarketplace &&
    (installedIds.isError || (marketplacePlugins.isError && !marketplacePlugins.data))
  const catalogLoading =
    canInstallFromMarketplace &&
    !catalogError &&
    (installedIds.isPending ||
      marketplacePlugins.isPending ||
      marketplacePlugins.isPlaceholderData ||
      marketplaceSearchTerm !== searchTerm)
  const catalogReady = canInstallFromMarketplace && !catalogLoading && !catalogError
  const showPermissionError = permissionError && !!marketplace
  const noPermissions =
    !canInstallFromMarketplace && !canConfigureCredentials && !canConfigureModels
  const noResults =
    !isPermissionLoading &&
    !catalogLoading &&
    !catalogError &&
    !showPermissionError &&
    !noPermissions &&
    unconfiguredProviders.length === 0 &&
    (!catalogReady || marketplaceOptions.length === 0)

  return (
    <DialogBody className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          ref={searchInputRef}
          className="min-w-40 grow"
          placeholder={t(($) => $['modelProvider.searchProviders'], { ns: 'modelProvider' })}
          aria-label={t(($) => $['modelProvider.searchProviders'], { ns: 'modelProvider' })}
          value={search}
          onValueChange={setSearch}
        />
        {marketplace &&
          (onOpenMarketplace ? (
            <Button variant="ghost" onClick={onOpenMarketplace}>
              {t(($) => $['marketplace.difyMarketplace'], { ns: 'plugin' })}
            </Button>
          ) : (
            <Link
              className="inline-flex items-center gap-0.5 system-sm-medium text-text-accent"
              href={marketplace.category(PluginCategoryEnum.model, { theme })}
              rel="noopener noreferrer"
              target="_blank"
            >
              {t(($) => $['marketplace.difyMarketplace'], { ns: 'plugin' })}
              <span
                aria-hidden="true"
                className="i-ri-arrow-right-up-line size-4 rtl:-scale-x-100"
              />
            </Link>
          ))}
      </div>
      {unconfiguredProviders.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="system-sm-semibold text-text-secondary">
            {t(($) => $['modelProvider.toBeConfigured'], { ns: 'modelProvider' })}
          </h3>
          <ul className="flex flex-col gap-2">
            {unconfiguredProviders.map(renderInstalledProvider)}
          </ul>
        </div>
      )}
      {(isPermissionLoading || catalogLoading) && <LoadingPlaceholder className="py-4" />}
      {showPermissionError && (
        <p role="alert" className="system-sm-regular text-text-secondary">
          {t(($) => $['errorBoundary.title'], { ns: 'common' })}
        </p>
      )}
      {catalogError && (
        <div className="flex items-center justify-between gap-2">
          <p role="alert" className="system-sm-regular text-text-secondary">
            {t(($) => $['errorBoundary.title'], { ns: 'common' })}
          </p>
          <Button
            onClick={() => {
              if (installedIds.isError) void installedIds.refetch()
              else void marketplacePlugins.refetch()
            }}
          >
            {t(($) => $['operation.retry'], { ns: 'common' })}
          </Button>
        </div>
      )}
      {catalogReady && (marketplaceOptions.length > 0 || marketplacePlugins.hasNextPage) && (
        <div className="flex flex-col gap-2">
          <h3 className="system-sm-semibold text-text-secondary">
            {t(($) => $['list.source.marketplace'], { ns: 'plugin' })}
          </h3>
          <ul className="flex flex-col gap-2">
            {marketplaceOptions.map((plugin) => (
              <ProviderOption
                key={plugin.plugin_id}
                description={plugin.plugin_id}
                icon={plugin.icon}
                label={renderI18nObject(plugin.label, language) || plugin.plugin_id}
                action={t(($) => $['detailPanel.operation.install'], { ns: 'plugin' })}
                onSelect={() => setInstallingPlugin(plugin)}
              />
            ))}
          </ul>
          {marketplacePlugins.isFetchNextPageError && (
            <p role="alert" className="system-sm-regular text-text-secondary">
              {t(($) => $['marketplace.creatorProfile.loadMoreFailed'], { ns: 'plugin' })}
            </p>
          )}
          {marketplacePlugins.hasNextPage && (
            <Button
              className="self-center"
              loading={marketplacePlugins.isFetchingNextPage}
              onClick={() => marketplacePlugins.fetchNextPage()}
            >
              {t(($) => $['common.loadMore'], { ns: 'workflow' })}
            </Button>
          )}
        </div>
      )}
      {!isPermissionLoading && !showPermissionError && noPermissions && (
        <p className="py-4 text-center system-sm-regular text-text-secondary">
          {t(($) => $['modelProvider.addProviderPermission'], { ns: 'modelProvider' })}
        </p>
      )}
      {noResults && (
        <p className="py-4 text-center system-sm-regular text-text-tertiary">
          {t(($) => $['modelProvider.noMatchingProviders'], { ns: 'modelProvider' })}
        </p>
      )}
      {installingPlugin && (
        <InstallFromMarketplace
          manifest={installingPlugin}
          uniqueIdentifier={installingPlugin.latest_package_identifier}
          installContextCategory={PluginCategoryEnum.model}
          onInstalled={() => {
            setInstallProgress((progress) => progress ?? { plugin: installingPlugin })
            setInstallingPlugin(undefined)
          }}
          onInstallTaskStarted={(taskId) =>
            setInstallProgress({ plugin: installingPlugin, taskId })
          }
          onClose={() => setInstallingPlugin(undefined)}
          onSuccess={() => setInstallingPlugin(undefined)}
        />
      )}
    </DialogBody>
  )
}

export default function AddProviderDialog({
  marketplace,
  onConfigure,
  onOpenMarketplace,
  onOpenChange,
  open,
  providers,
  triggerRef,
}: AddProviderDialogProps) {
  const { t } = useTranslation(['common', 'modelProvider'])
  const afterCloseRef = useRef<(() => void) | undefined>(undefined)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const handleConfigure = useCallback(
    (providerId: string) => {
      afterCloseRef.current = () => onConfigure(providerId)
      onOpenChange(false)
    },
    [onConfigure, onOpenChange],
  )

  const handleBrowse = onOpenMarketplace
    ? () => {
        onOpenMarketplace()
        onOpenChange(false)
      }
    : undefined

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={(isOpen) => {
        if (isOpen) return
        const action = afterCloseRef.current
        afterCloseRef.current = undefined
        action?.()
      }}
    >
      <DialogContent
        className="w-154"
        initialFocus={searchInputRef}
        finalFocus={() => (afterCloseRef.current ? false : triggerRef?.current)}
      >
        <DialogHeader>
          <DialogTitle>
            {t(($) => $['modelProvider.addProvider'], { ns: 'modelProvider' })}
          </DialogTitle>
          <DialogHeaderCloseButton aria-label={t(($) => $['operation.close'], { ns: 'common' })} />
        </DialogHeader>
        <AddProviderContent
          marketplace={marketplace}
          onConfigure={handleConfigure}
          onOpenMarketplace={handleBrowse}
          open={open}
          providers={providers}
          searchInputRef={searchInputRef}
        />
      </DialogContent>
    </Dialog>
  )
}
