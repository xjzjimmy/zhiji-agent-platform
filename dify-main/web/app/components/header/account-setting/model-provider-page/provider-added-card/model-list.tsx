import type { ModelProviderSummaryResponse } from '@dify/contracts/api/console/workspaces/types.gen'
import type { ComponentType, FC } from 'react'
import type { Credential, ModelItem, ModelProvider } from '../declarations'
import type { ModelLoadBalancingModalProps } from './model-load-balancing-modal'
import { cn } from '@langgenius/dify-ui/cn'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@langgenius/dify-ui/dialog'
import { Pagination } from '@langgenius/dify-ui/pagination'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectTrigger,
  SelectValue,
} from '@langgenius/dify-ui/select'
import { useAtomValue } from 'jotai'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SearchInput } from '@/app/components/base/search-input'
import { toast } from '@/app/notifications'
import { workspacePermissionKeysAtom } from '@/context/permission-state'
import { hasPermission } from '@/utils/permission'
import { ConfigurationMethodEnum } from '../declarations'
import { useLanguage, useLazyModelProviderDetail } from '../hooks'
import { modelTypeFormat } from '../utils'
import LazyCustomModelActions from './lazy-custom-model-actions'
// import Tab from './tab'
import ModelListItem from './model-list-item'

const ModelLoadBalancingLoadingDialog = ({
  onClose,
}: Pick<ModelLoadBalancingModalProps, 'onClose'>) => {
  const { t } = useTranslation(['common', 'modelProvider'])

  return (
    <Dialog open onOpenChange={(open) => !open && onClose?.()}>
      <DialogContent className="w-160">
        <DialogHeader>
          <DialogTitle>
            {t(($) => $['modelProvider.auth.configModel'], { ns: 'modelProvider' })}
          </DialogTitle>
        </DialogHeader>
        <DialogBody>
          <div className="flex items-center gap-2 py-8" role="status" aria-busy="true">
            <span
              aria-hidden
              className="i-ri-loader-2-line size-4 animate-spin text-text-tertiary motion-reduce:animate-none"
            />
            <span className="system-sm-regular text-text-secondary">
              {t(($) => $.loading, { ns: 'common' })}
            </span>
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

type ModelListProps = {
  provider: ModelProvider | ModelProviderSummaryResponse
  models: ModelItem[]
  onCollapse?: () => void
  onChange?: (provider: string) => void
}

const getModelKey = (model: ModelItem) => `${model.model}-${model.model_type}-${model.fetch_from}`

const MODELS_PER_PAGE = 20
type ModelTypeFilter = 'all' | ModelItem['model_type']

let ModelLoadBalancingModal: ComponentType<ModelLoadBalancingModalProps> | undefined
let modelLoadBalancingModalPromise: Promise<void> | undefined

const loadModelLoadBalancingModal = () => {
  if (ModelLoadBalancingModal) return Promise.resolve()

  modelLoadBalancingModalPromise ??= import('./model-load-balancing-modal').then(
    ({ default: Modal }) => {
      ModelLoadBalancingModal = Modal
    },
  )

  return modelLoadBalancingModalPromise
}

const ModelList: FC<ModelListProps> = ({ provider, models, onCollapse, onChange }) => {
  const { t } = useTranslation(['common', 'modelProvider'])
  const isDetail = !onCollapse
  const language = useLanguage()
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<ModelTypeFilter>('all')
  const [page, setPage] = useState(1)
  const modelTypes = [...new Set(models.map((model) => model.model_type))]
  const selectedType = typeFilter === 'all' || modelTypes.includes(typeFilter) ? typeFilter : 'all'
  const searchTerm = search.trim().toLowerCase()
  const filteredModels = isDetail
    ? models.filter((model) => {
        if (selectedType !== 'all' && model.model_type !== selectedType) return false
        if (!searchTerm) return true

        return (
          model.model.toLowerCase().includes(searchTerm) ||
          [model.label[language], model.label.en_US].some((label) =>
            label?.toLowerCase().includes(searchTerm),
          )
        )
      })
    : models
  const totalPages = Math.ceil(filteredModels.length / MODELS_PER_PAGE)
  const currentPage = Math.min(page, Math.max(1, totalPages))
  const displayedModels = isDetail
    ? filteredModels.slice((currentPage - 1) * MODELS_PER_PAGE, currentPage * MODELS_PER_PAGE)
    : filteredModels
  const configurativeMethods = provider.configurate_methods.filter(
    (method) => method !== ConfigurationMethodEnum.fetchFromRemote,
  )
  const workspacePermissionKeys = useAtomValue(workspacePermissionKeysAtom)
  const canConfigureModels = hasPermission(workspacePermissionKeys, 'plugin.model_config')
  const isConfigurable = configurativeMethods.includes(ConfigurationMethodEnum.customizableModel)
  const [modelLoadBalancingModalProps, setModelLoadBalancingModalProps] =
    useState<ModelLoadBalancingModalProps | null>(null)
  const [loadingModelKey, setLoadingModelKey] = useState<string | null>(null)
  const [isModelLoadBalancingModalLoading, setIsModelLoadBalancingModalLoading] = useState(false)
  const { loadProviderDetail } = useLazyModelProviderDetail(provider.provider)
  const onModifyLoadBalancing = useCallback(
    async (model: ModelItem, credential?: Credential) => {
      if (loadingModelKey) return

      let providerDetail: ModelProvider | undefined
      if ('is_configured' in provider) {
        setLoadingModelKey(getModelKey(model))
        try {
          providerDetail = await loadProviderDetail()
        } finally {
          setLoadingModelKey(null)
        }
      } else {
        providerDetail = provider
      }

      if (!providerDetail) {
        toast.error(t(($) => $['api.actionFailed'], { ns: 'common' }))
        return
      }

      setModelLoadBalancingModalProps({
        provider: providerDetail,
        credential,
        configurateMethod: model.fetch_from,
        model,
        open: true,
        onSave: onChange,
      })

      if (ModelLoadBalancingModal) return

      setIsModelLoadBalancingModalLoading(true)
      try {
        await loadModelLoadBalancingModal()
      } catch {
        setModelLoadBalancingModalProps(null)
        toast.error(t(($) => $['api.actionFailed'], { ns: 'common' }))
      } finally {
        setIsModelLoadBalancingModalLoading(false)
      }
    },
    [loadingModelKey, loadProviderDetail, onChange, provider, t],
  )

  return (
    <>
      <div className={cn(!isDetail && 'rounded-b-xl px-2 pb-2')}>
        <div className={cn('rounded-lg bg-components-panel-bg', !isDetail && 'py-1')}>
          <div className={cn('flex items-center', isDetail ? 'min-h-8' : 'ps-1 pe-0.75')}>
            {onCollapse ? (
              <span className="me-2 flex shrink-0 items-center">
                <button
                  type="button"
                  className="inline-flex h-6 cursor-pointer items-center rounded-lg border-none bg-transparent ps-1 pe-1.5 system-xs-medium text-text-tertiary outline-hidden hover:bg-state-base-hover focus-visible:ring-2 focus-visible:ring-state-accent-solid"
                  aria-expanded="true"
                  onClick={onCollapse}
                >
                  {t(($) => $['modelProvider.modelsNum'], {
                    ns: 'modelProvider',
                    num: models.length,
                  })}
                  <span className="me-0.5 i-ri-arrow-right-s-line size-4 rotate-90" />
                </button>
              </span>
            ) : (
              <h3 className="system-md-semibold text-text-primary">
                {t(($) => $['modelProvider.models'], { ns: 'modelProvider' })}
              </h3>
            )}
            {isConfigurable && canConfigureModels && (
              <div className="flex grow justify-end">
                <LazyCustomModelActions provider={provider} />
              </div>
            )}
          </div>
          {isDetail && models.length > 0 && (
            <div className="my-3 flex flex-wrap items-center gap-2">
              <SearchInput
                className="w-full sm:w-64"
                aria-label={t(($) => $['modelProvider.searchModels'], { ns: 'modelProvider' })}
                placeholder={t(($) => $['modelProvider.searchModels'], { ns: 'modelProvider' })}
                value={search}
                onValueChange={(nextSearch) => {
                  setSearch(nextSearch)
                  setPage(1)
                }}
              />
              {modelTypes.length > 1 && (
                <ModelTypeSelect
                  modelTypes={modelTypes}
                  value={selectedType}
                  onValueChange={(nextType) => {
                    setTypeFilter(nextType)
                    setPage(1)
                  }}
                />
              )}
            </div>
          )}
          {isDetail && displayedModels.length === 0 && (
            <p role="status" className="px-2 py-5 system-sm-regular text-text-tertiary">
              {searchTerm
                ? t(($) => $['modelProvider.selector.noModelFoundForSearch'], {
                    ns: 'modelProvider',
                    query: search.trim(),
                  })
                : t(($) => $.noData, { ns: 'common' })}
            </p>
          )}
          {displayedModels.map((model) => (
            <ModelListItem
              key={getModelKey(model)}
              detail={isDetail}
              {...{
                model,
                provider,
                isConfigurable,
                isLoadingLoadBalancing: loadingModelKey === getModelKey(model),
                isLoadBalancingDisabled:
                  loadingModelKey !== null && loadingModelKey !== getModelKey(model),
                onChange,
                onModifyLoadBalancing,
              }}
            />
          ))}
          {isDetail && totalPages > 1 && (
            <Pagination
              className="mt-3 justify-end"
              page={currentPage}
              totalPages={totalPages}
              onPageChange={setPage}
              labels={{
                previous: t(($) => $['pagination.previous'], { ns: 'common' }),
                next: t(($) => $['pagination.next'], { ns: 'common' }),
                editPageNumber: (page, totalPages) =>
                  t(($) => $['pagination.editPageNumber'], { ns: 'common', page, totalPages }),
                pageNumberInput: t(($) => $['pagination.pageNumber'], { ns: 'common' }),
              }}
            />
          )}
        </div>
      </div>
      {isModelLoadBalancingModalLoading && modelLoadBalancingModalProps && (
        <ModelLoadBalancingLoadingDialog onClose={() => setModelLoadBalancingModalProps(null)} />
      )}
      {ModelLoadBalancingModal && modelLoadBalancingModalProps && (
        <ModelLoadBalancingModal
          {...modelLoadBalancingModalProps}
          onClose={() => setModelLoadBalancingModalProps(null)}
        />
      )}
    </>
  )
}

function ModelTypeSelect({
  modelTypes,
  value,
  onValueChange,
}: {
  modelTypes: ModelItem['model_type'][]
  value: ModelTypeFilter
  onValueChange: (value: ModelTypeFilter) => void
}) {
  const { t } = useTranslation(['modelProvider'])
  const items: { value: ModelTypeFilter; label: string }[] = [
    {
      value: 'all',
      label: t(($) => $['modelProvider.detail.allModelTypes'], { ns: 'modelProvider' }),
    },
    ...modelTypes.map((type) => ({ value: type, label: modelTypeFormat(type) })),
  ]

  return (
    <Select<ModelTypeFilter>
      items={items}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next)
      }}
    >
      <SelectTrigger
        aria-label={t(($) => $['modelProvider.detail.modelType'], { ns: 'modelProvider' })}
        className="w-auto"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem<ModelTypeFilter> key={item.value} value={item.value}>
            <SelectItemText>{item.label}</SelectItemText>
            <SelectItemIndicator />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export default ModelList
