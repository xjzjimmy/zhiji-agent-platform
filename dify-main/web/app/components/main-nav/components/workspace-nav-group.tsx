'use client'

import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@langgenius/dify-ui/collapsible'
import { useAtomValue } from 'jotai'
import { useQueryState } from 'nuqs'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  settingsQueryParamName,
  settingsQueryParser,
} from '@/app/components/header/account-setting/query-params'
import { workspacePermissionKeysAtom } from '@/context/permission-state'
import { hasPermission } from '@/utils/permission'

export function WorkspaceNavGroup() {
  const { t } = useTranslation(['common', 'navigation'])
  const [open, setOpen] = useState(false)
  const [, setSettingsDestination] = useQueryState(settingsQueryParamName, settingsQueryParser)
  const workspacePermissionKeys = useAtomValue(workspacePermissionKeysAtom)
  const showInviteMembers = hasPermission(workspacePermissionKeys, 'workspace.member.manage')

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        title="Workspace"
        className="platform-sidebar-link group relative flex min-h-10 w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium outline-hidden transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-state-accent-solid focus-visible:outline-solid"
      >
        <span aria-hidden className="i-custom-vender-lucide-folder-open size-5 shrink-0" />
        <span className="min-w-0 flex-1 truncate text-start">Workspace</span>
        <span
          aria-hidden
          className="i-custom-vender-lucide-chevron-down size-3.5 shrink-0 transition-transform duration-100 group-data-panel-open:rotate-180"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel className="space-y-0.5 py-0.5 ps-5">
        <button
          type="button"
          className="platform-sidebar-link flex min-h-8 w-full items-center rounded-lg px-3 system-sm-regular transition-colors"
          onClick={() => setSettingsDestination('members')}
        >
          <span className="truncate">
            {t(($) => $['mainNav.workspace.settings'], { ns: 'navigation' })}
          </span>
        </button>
        {showInviteMembers && (
          <button
            type="button"
            className="platform-sidebar-link flex min-h-8 w-full items-center rounded-lg px-3 system-sm-regular transition-colors"
            onClick={() => setSettingsDestination('members')}
          >
            <span className="truncate">
              {t(($) => $['mainNav.workspace.inviteMembers'], {
                ns: 'navigation',
              })}
            </span>
          </button>
        )}
      </CollapsiblePanel>
    </Collapsible>
  )
}
