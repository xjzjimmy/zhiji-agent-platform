import type { ModelProviderSummaryResponse } from '@dify/contracts/api/console/workspaces/types.gen'
import type { ModelProviderPluginSummary } from './index'
import { Button } from '@langgenius/dify-ui/button'
import { cn } from '@langgenius/dify-ui/cn'
import { useQuery } from '@tanstack/react-query'
import { Suspense, useId } from 'react'
import { useTranslation } from 'react-i18next'
import { SearchInput } from '@/app/components/base/search-input'
import { STEP_BY_STEP_TOUR_TARGETS } from '@/app/components/step-by-step-tour/target-registry'
import { systemFeaturesQueryOptions } from '@/features/system-features/client'
import { renderI18nObject } from '@/i18n/metadata'
import { consoleQuery } from '@/service/console'
import { ModelStatusEnum, ModelTypeEnum } from './declarations'
import { useLanguage } from './hooks'
import ProviderAddedCard from './provider-added-card'
import QuotaPanel from './provider-added-card/quota-panel'
import ProviderIcon from './provider-icon'
import SystemModelSelector from './system-model-selector'

type Props = {
  providers: ModelProviderSummaryResponse[]
  visibleProviders: ModelProviderSummaryResponse[]
  selectedProvider?: ModelProviderSummaryResponse
  pluginSummary?: ModelProviderPluginSummary
  configureRequest?: number
  onConfigureRequestHandled: (request: number) => void
  onSelectProvider: (provider: string) => void
  searchText: string
  onSearchTextChange: (value: string) => void
  isLoading: boolean
  isError: boolean
  onRetry: () => void
  canSetPluginPreferences: boolean
  hideSystemModelSelectorProviderSettingsFooter?: boolean
  onOpenMarketplace?: () => void
}

function ProviderListSkeleton() {
  const { t } = useTranslation(['common'])

  return (
    <div
      role="status"
      aria-label={t(($) => $.loading)}
      className="flex flex-col gap-2 p-3 motion-safe:animate-pulse"
    >
      <div className="h-12 rounded-lg bg-background-default-subtle" />
      <div className="h-12 rounded-lg bg-background-default-subtle" />
      <div className="h-12 rounded-lg bg-background-default-subtle" />
    </div>
  )
}

function ProviderOverview({
  providers,
  isLoading,
  isError,
  canSetPluginPreferences,
  hideSystemModelSelectorProviderSettingsFooter,
  onOpenMarketplace,
}: Pick<
  Props,
  | 'providers'
  | 'isLoading'
  | 'isError'
  | 'canSetPluginPreferences'
  | 'hideSystemModelSelectorProviderSettingsFooter'
  | 'onOpenMarketplace'
>) {
  const { t } = useTranslation(['modelProvider'])
  const language = useLanguage()
  const {
    data: defaultModel,
    isPending: defaultPending,
    isError: defaultError,
  } = useQuery(
    consoleQuery.workspaces.current.defaultModel.get.queryOptions({
      input: { query: { model_type: ModelTypeEnum.textGeneration } },
      select: (response) => response.data,
    }),
  )
  const {
    data: llmModels,
    isPending: modelsPending,
    isError: modelsError,
  } = useQuery(
    consoleQuery.workspaces.current.models.modelTypes.byModelType.get.queryOptions({
      input: { params: { model_type: ModelTypeEnum.textGeneration } },
      select: (response) => response.data,
    }),
  )
  const defaultModelLabel = defaultModel
    ? llmModels
        ?.find((provider) => provider.provider === defaultModel.provider.provider)
        ?.models.find((model) => model.model === defaultModel.model)?.label
    : undefined
  const activeLanguageModelCount = llmModels?.reduce(
    (count, provider) =>
      count + provider.models.filter((model) => model.status === ModelStatusEnum.active).length,
    0,
  )
  const metricClassName =
    'flex min-w-0 flex-col items-start gap-2 rounded-xl border border-components-panel-border bg-components-card-bg p-4'
  const countClassName = 'system-xl-semibold text-text-primary tabular-nums'

  return (
    <dl className="grid gap-3 sm:grid-cols-3">
      <div className={metricClassName}>
        <dt className="system-sm-medium text-text-tertiary">
          {t(($) => $['modelProvider.overview.defaultLanguageModel'])}
        </dt>
        <dd className="w-full min-w-0 system-md-semibold wrap-break-word text-text-primary">
          {defaultPending || defaultError
            ? '—'
            : defaultModelLabel
              ? renderI18nObject(defaultModelLabel, language)
              : (defaultModel?.model ?? t(($) => $['modelProvider.toBeConfigured']))}
        </dd>
        {canSetPluginPreferences && (
          <dd>
            <SystemModelSelector
              isLoading={defaultPending}
              notConfigured={!defaultPending && !defaultError && !defaultModel}
              hideProviderSettingsFooter={hideSystemModelSelectorProviderSettingsFooter}
              onOpenMarketplace={onOpenMarketplace}
            />
          </dd>
        )}
      </div>
      <div className={metricClassName}>
        <dt className="system-sm-medium text-text-tertiary">
          {t(($) => $['modelProvider.overview.configuredProviders'])}
        </dt>
        <dd className={countClassName}>
          {isLoading || isError
            ? '—'
            : providers.filter((provider) => provider.is_configured).length}
        </dd>
      </div>
      <div className={metricClassName}>
        <dt className="system-sm-medium text-text-tertiary">
          {t(($) => $['modelProvider.overview.availableLanguageModels'])}
        </dt>
        <dd className={countClassName}>
          {modelsPending || modelsError ? '—' : (activeLanguageModelCount ?? 0)}
        </dd>
      </div>
    </dl>
  )
}

export default function ModelProviderPageBody({
  providers,
  visibleProviders,
  selectedProvider,
  pluginSummary,
  configureRequest,
  onConfigureRequestHandled,
  onSelectProvider,
  searchText,
  onSearchTextChange,
  isLoading,
  isError,
  onRetry,
  canSetPluginPreferences,
  hideSystemModelSelectorProviderSettingsFooter,
  onOpenMarketplace,
}: Props) {
  const { t } = useTranslation(['modelProvider', 'common'])
  const language = useLanguage()
  const providerListId = useId()
  const { data: deploymentEdition } = useQuery({
    ...systemFeaturesQueryOptions(),
    select: (data) => data.deployment_edition,
  })
  const searchLabel = t(($) => $['modelProvider.searchProviders'], { ns: 'modelProvider' })

  return (
    <div className="flex min-w-0 flex-col gap-4 pb-5">
      <ProviderOverview
        providers={providers}
        isLoading={isLoading}
        isError={isError}
        canSetPluginPreferences={canSetPluginPreferences}
        hideSystemModelSelectorProviderSettingsFooter={
          hideSystemModelSelectorProviderSettingsFooter
        }
        onOpenMarketplace={onOpenMarketplace}
      />
      {deploymentEdition === 'CLOUD' && (
        <div
          data-step-by-step-tour-target={STEP_BY_STEP_TOUR_TARGETS.integrationModelProviderCredits}
        >
          <QuotaPanel providers={providers} />
        </div>
      )}
      <div className="grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(14rem,18rem)_minmax(0,1fr)]">
        <section
          aria-labelledby={providerListId}
          className="min-w-0 rounded-xl border border-components-panel-border bg-components-card-bg"
          data-step-by-step-tour-target={
            STEP_BY_STEP_TOUR_TARGETS.integrationModelProviderProduction
          }
        >
          <div className="flex flex-col gap-3 border-b border-divider-subtle p-3">
            <h2 id={providerListId} className="system-md-semibold text-text-primary">
              {t(($) => $['modelProvider.providerList'], { ns: 'modelProvider' })}
            </h2>
            <SearchInput
              value={searchText}
              onValueChange={onSearchTextChange}
              aria-label={searchLabel}
              placeholder={searchLabel}
            />
          </div>
          {isLoading ? (
            <ProviderListSkeleton />
          ) : isError ? (
            <div className="flex flex-col items-start gap-2 p-3">
              <p role="alert" className="system-sm-regular text-text-tertiary">
                {t(($) => $['api.actionFailed'], { ns: 'common' })}
              </p>
              <Button onClick={onRetry} size="small">
                {t(($) => $['operation.retry'], { ns: 'common' })}
              </Button>
            </div>
          ) : visibleProviders.length ? (
            <ul className="flex flex-col gap-1 p-2">
              {visibleProviders.map((provider) => (
                <li key={provider.provider}>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={renderI18nObject(provider.label, language)}
                    aria-pressed={provider.provider === selectedProvider?.provider}
                    className={cn(
                      'h-auto w-full justify-start gap-2 px-2 py-2 text-start',
                      provider.provider === selectedProvider?.provider && 'bg-state-accent-hover',
                    )}
                    onClick={() => onSelectProvider(provider.provider)}
                  >
                    <div className="min-w-0 grow overflow-hidden">
                      <ProviderIcon provider={provider} className="max-w-full min-w-0" />
                    </div>
                    <span
                      className={cn(
                        'shrink-0 rounded-md px-1.5 py-0.5 system-xs-medium',
                        provider.is_configured
                          ? 'bg-state-success-hover text-text-success'
                          : 'bg-background-default-subtle text-text-tertiary',
                      )}
                    >
                      {provider.is_configured
                        ? t(($) => $['modelProvider.configured'], { ns: 'modelProvider' })
                        : t(($) => $['modelProvider.toBeConfigured'], { ns: 'modelProvider' })}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" className="p-3 system-sm-regular text-text-tertiary">
              {searchText.trim()
                ? t(($) => $['modelProvider.noMatchingProviders'], { ns: 'modelProvider' })
                : t(($) => $['modelProvider.emptyProviderTitle'], { ns: 'modelProvider' })}
            </p>
          )}
        </section>
        {selectedProvider ? (
          <Suspense fallback={<ProviderListSkeleton />}>
            <ProviderAddedCard
              key={selectedProvider.provider}
              layout="detail"
              provider={selectedProvider}
              pluginSummary={pluginSummary}
              notConfigured={!selectedProvider.is_configured}
              configureRequest={configureRequest}
              onConfigureRequestHandled={onConfigureRequestHandled}
            />
          </Suspense>
        ) : !isLoading && !isError && !providers.length ? (
          <div className="flex min-h-32 items-center justify-center rounded-xl border border-components-panel-border bg-components-card-bg p-4 text-center system-sm-regular text-text-tertiary">
            {t(($) => $['modelProvider.emptyProviderTip'], { ns: 'modelProvider' })}
          </div>
        ) : null}
      </div>
    </div>
  )
}
