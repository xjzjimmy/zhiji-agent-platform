'use client'

import type { Collection } from '@/app/components/tools/types'
import { DrawerClose, DrawerTitle } from '@langgenius/dify-ui/drawer'
import { IconButton } from '@langgenius/dify-ui/icon-button'
import { useTranslation } from 'react-i18next'
import Icon from '@/app/components/plugins/card/base/card-icon'
import { useCanManageMCP } from '@/app/components/tools/hooks/use-tool-permissions'
import OperationMenu from './detail/operation-menu'

export function MCPRegistrationStatus({ registration }: { registration: Collection }) {
  const { t } = useTranslation(['tools'])
  const authorization = registration.is_team_authorization
    ? t(($) => $['auth.authorized'])
    : t(($) => $['auth.unauthorized'])

  return (
    <>
      {t(($) => $['mcp.registered'])} · {authorization} ·{' '}
      {t(($) => $['mcp.toolsCount'], { count: registration.tools?.length ?? 0 })}
    </>
  )
}

export function MCPRegistrationDetails({
  registration,
  onDelete,
}: {
  registration: Collection
  onDelete: () => void
}) {
  const { t } = useTranslation(['common', 'tools'])
  const canManageMCP = useCanManageMCP()

  return (
    <>
      <div className="flex items-start gap-3 border-b border-divider-subtle bg-components-panel-bg p-4 pb-3">
        <div className="shrink-0 overflow-hidden rounded-xl border border-components-panel-border-subtle">
          <Icon src={registration.icon} />
        </div>
        <div className="min-w-0 grow">
          <DrawerTitle className="system-md-semibold text-text-primary">
            {registration.name}
          </DrawerTitle>
          <p className="mt-1 system-xs-regular text-text-secondary">
            {t(($) => $['mcp.identifier'], { ns: 'tools' })} · {registration.server_identifier}
          </p>
        </div>
        <div className="flex gap-1">
          {canManageMCP && <OperationMenu onRemove={onDelete} />}
          <DrawerClose
            render={
              <IconButton aria-label={t(($) => $['operation.close'], { ns: 'common' })}>
                <span aria-hidden className="i-ri-close-line size-4" />
              </IconButton>
            }
          />
        </div>
      </div>
      <p className="p-4 system-sm-regular text-text-secondary">
        <MCPRegistrationStatus registration={registration} />
      </p>
    </>
  )
}
