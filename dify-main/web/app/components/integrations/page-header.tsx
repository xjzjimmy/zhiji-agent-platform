import type { ReactNode } from 'react'
import { cn } from '@langgenius/dify-ui/cn'

type IntegrationPageHeaderProps = {
  align?: 'start' | 'center'
  description?: ReactNode
  descriptionClassName?: string
  frameClassName: string
  icon?: string
  title?: ReactNode
  toolbar?: ReactNode
}

export function IntegrationPageHeader({
  align = 'start',
  description,
  descriptionClassName,
  frameClassName,
  icon,
  title,
  toolbar,
}: IntegrationPageHeaderProps) {
  const showDescription = description !== undefined && description !== null
  const showToolbar = toolbar !== undefined && toolbar !== null

  return (
    <div
      className={cn(
        'flex shrink-0',
        align === 'start' ? 'items-start' : 'min-h-14 items-center justify-between',
      )}
    >
      <div
        className={cn(
          'flex min-w-0 flex-1',
          showToolbar ? 'flex-col gap-3' : 'justify-between',
          align === 'start' ? 'items-start pt-4 pb-3 sm:pt-6' : 'items-center py-2',
          frameClassName,
        )}
      >
        <div className="flex w-full min-w-0 items-center gap-3">
          {icon && (
            <span aria-hidden className="platform-page-icon">
              <span className={cn('size-5', icon)} />
            </span>
          )}
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-[26px]">
              {title}
            </h1>
            {showDescription && (
              <div
                className={cn(
                  descriptionClassName ?? 'system-sm-regular',
                  'mt-1 max-w-full min-w-0 text-text-tertiary',
                )}
              >
                {description}
              </div>
            )}
          </div>
        </div>
        {showToolbar && (
          <div className="flex w-full min-w-0 items-center justify-between">{toolbar}</div>
        )}
      </div>
    </div>
  )
}
