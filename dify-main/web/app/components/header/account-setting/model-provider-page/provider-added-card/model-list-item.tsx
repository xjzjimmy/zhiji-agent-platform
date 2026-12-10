import type { ModelProviderSummaryResponse } from '@dify/contracts/api/console/workspaces/types.gen'
import type { ModelItem, ModelProvider } from '../declarations'
import { cn } from '@langgenius/dify-ui/cn'
import { Popover, PopoverContent, PopoverTrigger } from '@langgenius/dify-ui/popover'
import { Switch } from '@langgenius/dify-ui/switch'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useDebounceFn } from 'ahooks'
import { useAtomValue } from 'jotai'
import { memo, useCallback, useId } from 'react'
import { useTranslation } from 'react-i18next'
import Badge from '@/app/components/base/badge'
import { workspacePermissionKeysAtom } from '@/context/permission-state'
import { deploymentEditionAtom } from '@/features/system-features/state'
import { renderI18nObject } from '@/i18n/metadata'
import { consoleClient, consoleQuery } from '@/service/console'
import { hasPermission } from '@/utils/permission'
import { ModelStatusEnum } from '../declarations'
import { useLanguage, useUpdateModelList } from '../hooks'
import { ConfigModel } from '../model-auth'
import ModelIcon from '../model-icon'
import ModelName from '../model-name'

type ModelListItemProps = {
  model: ModelItem
  provider: ModelProvider | ModelProviderSummaryResponse
  isConfigurable: boolean
  detail?: boolean
  isLoadingLoadBalancing?: boolean
  isLoadBalancingDisabled?: boolean
  onChange?: (provider: string) => void
  onModifyLoadBalancing?: (model: ModelItem) => void
}

const ModelListItem = ({
  model,
  provider,
  isConfigurable,
  detail,
  isLoadingLoadBalancing,
  isLoadBalancingDisabled,
  onChange,
  onModifyLoadBalancing,
}: ModelListItemProps) => {
  const { t } = useTranslation(['modelProvider'])
  const language = useLanguage()
  const modelNameId = useId()
  const deploymentEdition = useAtomValue(deploymentEditionAtom)
  const { data: features } = useQuery(
    consoleQuery.features.get.queryOptions({
      select: (features) => ({
        plan: features.billing.subscription.plan,
        model_load_balancing_enabled: features.model_load_balancing_enabled,
      }),
    }),
  )
  const workspacePermissionKeys = useAtomValue(workspacePermissionKeysAtom)
  const configurableStatuses: ModelStatusEnum[] = [ModelStatusEnum.active, ModelStatusEnum.disabled]
  const canConfigureModels = hasPermission(workspacePermissionKeys, 'plugin.model_config')
  const queryClient = useQueryClient()
  const updateModelList = useUpdateModelList()
  const modelProviderModelListQueryKey =
    consoleQuery.workspaces.current.modelProviders.byProvider.models.get.queryKey({
      input: {
        params: {
          provider: provider.provider,
        },
      },
    })

  const toggleModelEnablingStatus = useCallback(
    async (enabled: boolean) => {
      if (enabled)
        await consoleClient.workspaces.current.modelProviders.byProvider.models.enable.patch({
          params: { provider: provider.provider },
          body: { model: model.model, model_type: model.model_type },
        })
      else
        await consoleClient.workspaces.current.modelProviders.byProvider.models.disable.patch({
          params: { provider: provider.provider },
          body: { model: model.model, model_type: model.model_type },
        })

      queryClient.invalidateQueries({
        queryKey: modelProviderModelListQueryKey,
        exact: true,
        refetchType: 'none',
      })
      updateModelList(model.model_type)
      onChange?.(provider.provider)
    },
    [
      model.model,
      model.model_type,
      modelProviderModelListQueryKey,
      onChange,
      provider.provider,
      queryClient,
      updateModelList,
    ],
  )

  const { run: debouncedToggleModelEnablingStatus } = useDebounceFn(toggleModelEnablingStatus, {
    wait: 500,
  })

  const onEnablingStateChange = useCallback(
    async (value: boolean) => {
      debouncedToggleModelEnablingStatus(value)
    },
    [debouncedToggleModelEnablingStatus],
  )

  const statusLabels = {
    [ModelStatusEnum.active]: t(($) => $['modelProvider.detail.available'], {
      ns: 'modelProvider',
    }),
    [ModelStatusEnum.noConfigure]: t(($) => $['modelProvider.selector.configureRequired'], {
      ns: 'modelProvider',
    }),
    [ModelStatusEnum.quotaExceeded]: t(($) => $['modelProvider.selector.creditsExhausted'], {
      ns: 'modelProvider',
    }),
    [ModelStatusEnum.noPermission]: t(($) => $['modelProvider.card.unavailable'], {
      ns: 'modelProvider',
    }),
    [ModelStatusEnum.disabled]: t(($) => $['modelProvider.selector.disabled'], {
      ns: 'modelProvider',
    }),
    [ModelStatusEnum.credentialRemoved]: t(($) => $['modelProvider.auth.credentialRemoved'], {
      ns: 'modelProvider',
    }),
  }

  return (
    <div
      key={`${model.model}-${model.fetch_from}`}
      className={cn(
        'group flex items-center rounded-lg ps-2 pe-2.5',
        detail ? 'min-h-11 gap-2 border-b border-divider-subtle py-1.5' : 'h-8',
        isConfigurable && 'hover:bg-components-panel-on-panel-item-bg-hover',
        model.deprecated && 'opacity-60',
      )}
    >
      <ModelIcon
        className={cn('shrink-0', !detail && 'me-2')}
        provider={provider}
        modelName={model.model}
      />
      <div className="min-w-0 grow">
        <ModelName
          className="system-md-regular text-text-secondary"
          modelItem={model}
          nameId={modelNameId}
          nameClassName={model.deprecated ? 'line-through' : undefined}
          showModelType
          showMode
          showContextSize
          showFeatures
          showFeaturesLabel
        />
        {detail && renderI18nObject(model.label, language) !== model.model && (
          <div className="truncate system-xs-regular text-text-tertiary" title={model.model}>
            {model.model}
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center">
        {detail && (
          <span
            className={cn(
              'max-w-24 text-end system-xs-regular text-text-tertiary sm:max-w-none',
              model.status === ModelStatusEnum.active && !model.deprecated && 'text-text-success',
            )}
          >
            {model.deprecated
              ? t(($) => $['modelProvider.modelHasBeenDeprecated'], { ns: 'modelProvider' })
              : statusLabels[model.status]}
          </span>
        )}
        {features?.model_load_balancing_enabled &&
          !model.deprecated &&
          model.load_balancing_enabled &&
          !model.has_invalid_load_balancing_configs && (
            <Badge className="me-1 h-4.5 w-4.5 items-center justify-center border-text-accent-secondary p-0">
              <span
                aria-hidden
                className="i-custom-vender-line-financeAndECommerce-balance size-3 text-text-accent-secondary"
              />
            </Badge>
          )}
        {canConfigureModels &&
          (deploymentEdition !== 'CLOUD' ||
            features?.model_load_balancing_enabled ||
            features?.plan === 'sandbox') &&
          !model.deprecated &&
          configurableStatuses.includes(model.status) && (
            <ConfigModel
              onClick={() => onModifyLoadBalancing?.(model)}
              loading={isLoadingLoadBalancing}
              disabled={isLoadBalancingDisabled}
              loadBalancingEnabled={model.load_balancing_enabled}
              loadBalancingInvalid={model.has_invalid_load_balancing_configs}
              credentialRemoved={model.status === ModelStatusEnum.credentialRemoved}
            />
          )}
        {model.deprecated ? (
          <Popover>
            <PopoverTrigger
              nativeButton={false}
              openOnHover
              render={
                <span>
                  <Switch aria-labelledby={modelNameId} checked={false} disabled size="md" />
                </span>
              }
            />
            <PopoverContent className="px-3 py-2 system-xs-regular font-semibold text-text-tertiary">
              {t(($) => $['modelProvider.modelHasBeenDeprecated'], { ns: 'modelProvider' })}
            </PopoverContent>
          </Popover>
        ) : (
          canConfigureModels && (
            <Switch
              aria-labelledby={modelNameId}
              className="ms-2"
              checked={model?.status === ModelStatusEnum.active}
              disabled={!configurableStatuses.includes(model.status)}
              size="md"
              onCheckedChange={onEnablingStateChange}
            />
          )
        )}
      </div>
    </div>
  )
}

export default memo(ModelListItem)
