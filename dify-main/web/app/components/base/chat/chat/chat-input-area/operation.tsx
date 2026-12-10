import type { FC, Ref } from 'react'
import type { Theme } from '../../embedded-chatbot/theme/theme'
import type { EnableType } from '../../types'
import type { FileUpload } from '@/app/components/base/features/types'
import { Button } from '@langgenius/dify-ui/button'
import { cn } from '@langgenius/dify-ui/cn'
import { IconButton } from '@langgenius/dify-ui/icon-button'
import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { FileUploaderInChatInput } from '@/app/components/base/file-uploader'

type OperationProps = {
  readonly?: boolean
  fileConfig?: FileUpload
  speechToTextConfig?: EnableType
  onShowVoiceInput?: () => void
  onSend: () => void
  sendButtonLabel?: string
  sendButtonLoading?: boolean
  disabled?: boolean
  theme?: Theme | null
  sessionAppearance?: boolean
  ref?: Ref<HTMLDivElement>
}
const Operation: FC<OperationProps> = ({
  readonly,
  ref,
  fileConfig,
  speechToTextConfig,
  onShowVoiceInput,
  onSend,
  sendButtonLabel,
  sendButtonLoading,
  disabled,
  theme,
  sessionAppearance,
}) => {
  const { t } = useTranslation(['common'])

  return (
    <div className={cn('flex shrink-0 items-center justify-end')}>
      <div
        className={cn(
          'flex items-center',
          sessionAppearance
            ? '[--color-components-button-primary-bg-disabled:color-mix(in_srgb,var(--color-red-600)_40%,transparent)] [--color-components-button-primary-bg-hover:var(--color-red-700)] [--color-components-button-primary-bg:var(--color-red-600)] [--color-components-button-primary-text-disabled:white]'
            : 'ps-1',
        )}
        ref={ref}
      >
        <div className="flex items-center gap-1">
          {fileConfig?.enabled && (
            <FileUploaderInChatInput readonly={readonly} fileConfig={fileConfig} />
          )}
          {speechToTextConfig?.enabled && onShowVoiceInput && (
            <IconButton
              className="shrink-0"
              size="lg"
              aria-label={t(($) => $['voiceInput.start'], { ns: 'common' })}
              disabled={readonly}
              onClick={onShowVoiceInput}
            >
              <span className="i-ri-mic-line size-5" aria-hidden="true" />
            </IconButton>
          )}
        </div>
        <Button
          aria-label={sendButtonLabel ? undefined : t(($) => $['operation.send'], { ns: 'common' })}
          className={cn(
            'focus-visible:ring-inset',
            sessionAppearance ? 'h-12 min-w-12 rounded-xl px-4 sm:min-w-16' : 'ms-3',
            !sessionAppearance && (sendButtonLabel ? 'px-3' : 'w-8 px-0'),
          )}
          variant="primary"
          disabled={readonly || disabled}
          loading={sendButtonLoading}
          onClick={onSend}
          style={
            theme
              ? {
                  backgroundColor: theme.primaryColor,
                }
              : {}
          }
        >
          {sendButtonLabel || (
            <span
              className={cn(
                'size-4',
                sessionAppearance ? 'i-custom-vender-lucide-send' : 'i-ri-send-plane-2-fill',
              )}
              aria-hidden
            />
          )}
        </Button>
      </div>
    </div>
  )
}
Operation.displayName = 'Operation'

export default memo(Operation)
