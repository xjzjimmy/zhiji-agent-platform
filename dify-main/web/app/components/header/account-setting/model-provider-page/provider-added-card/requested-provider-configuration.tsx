import { Button } from '@langgenius/dify-ui/button'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ConfigurationMethodEnum, ModelModalModeEnum } from '../declarations'
import { modelCredentialDialog } from '../model-modal/handle'
import { modelProviderDetailsQueryOptions } from '../utils'

type RequestedProviderConfigurationProps = {
  provider: string
  configureRequest: number
  showProviderCredentials: boolean
  showCustomModelActions: boolean
  onConfigureRequestHandled?: (request: number) => void
}

export default function RequestedProviderConfiguration({
  provider,
  configureRequest,
  showProviderCredentials,
  showCustomModelActions,
  onConfigureRequestHandled,
}: RequestedProviderConfigurationProps) {
  const { t } = useTranslation(['common'])
  const handledRequestRef = useRef<number | undefined>(undefined)
  const canConfigure = showProviderCredentials || showCustomModelActions
  const details = useQuery({
    ...modelProviderDetailsQueryOptions(),
    enabled: canConfigure,
  })
  const providerDetail = details.data?.data.find((item) => item.provider === provider)
  const waitingForDetails = canConfigure && (details.isFetching || !details.isSuccess)

  useEffect(() => {
    if (waitingForDetails || handledRequestRef.current === configureRequest) return
    handledRequestRef.current = configureRequest

    if (providerDetail && providerDetail.allow_custom_token !== false) {
      if (showProviderCredentials && providerDetail.provider_credential_schema) {
        modelCredentialDialog.openWithPayload({
          provider: providerDetail,
          configurateMethod: ConfigurationMethodEnum.predefinedModel,
        })
      } else if (showCustomModelActions && providerDetail.model_credential_schema) {
        modelCredentialDialog.openWithPayload({
          provider: providerDetail,
          configurateMethod: ConfigurationMethodEnum.customizableModel,
          isModelCredential: true,
          mode: ModelModalModeEnum.configCustomModel,
        })
      }
    }
    onConfigureRequestHandled?.(configureRequest)
  }, [
    configureRequest,
    onConfigureRequestHandled,
    providerDetail,
    showCustomModelActions,
    showProviderCredentials,
    waitingForDetails,
  ])

  if (!canConfigure || !details.isError) return null

  return (
    <div className="flex flex-wrap items-center gap-3 px-4 pb-4" role="alert">
      <span className="system-sm-regular text-text-secondary">
        {t(($) => $['api.actionFailed'], { ns: 'common' })}
      </span>
      <Button size="small" variant="secondary" onClick={() => void details.refetch()}>
        {t(($) => $['operation.retry'], { ns: 'common' })}
      </Button>
    </div>
  )
}
