"use client";

import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@langgenius/dify-ui/collapsible";
import { useAtomValue } from "jotai";
import { useQueryState } from "nuqs";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  settingsQueryParamName,
  settingsQueryParser,
} from "@/app/components/header/account-setting/query-params";
import { workspacePermissionKeysAtom } from "@/context/permission-state";
import { hasPermission } from "@/utils/permission";

export function WorkspaceNavGroup() {
  const { t } = useTranslation(["common", "navigation"]);
  const [open, setOpen] = useState(false);
  const [, setSettingsDestination] = useQueryState(
    settingsQueryParamName,
    settingsQueryParser,
  );
  const workspacePermissionKeys = useAtomValue(workspacePermissionKeysAtom);
  const showInviteMembers = hasPermission(
    workspacePermissionKeys,
    "workspace.member.manage",
  );

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        title="Workspace"
        className="group flex h-8 w-full items-center gap-2 rounded-[10px] px-2 py-1.5 ps-8 system-sm-regular text-components-main-nav-nav-button-text outline-hidden transition-colors hover:bg-components-main-nav-nav-button-bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-state-accent-solid"
      >
        <span className="min-w-0 flex-1 truncate text-start system-md-medium">
          Workspace
        </span>
        <span
          aria-hidden
          className="i-ri-arrow-down-s-line size-4 shrink-0 transition-transform duration-100 group-data-panel-open:rotate-180"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel className="space-y-px py-0.5">
        <button
          type="button"
          className="flex h-8 w-full items-center rounded-[10px] px-2 py-1.5 ps-12 system-sm-regular text-components-main-nav-nav-button-text transition-colors hover:bg-components-main-nav-nav-button-bg-hover"
          onClick={() => setSettingsDestination("members")}
        >
          <span className="truncate">
            {t(($) => $["mainNav.workspace.settings"], { ns: "navigation" })}
          </span>
        </button>
        {showInviteMembers && (
          <button
            type="button"
            className="flex h-8 w-full items-center rounded-[10px] px-2 py-1.5 ps-12 system-sm-regular text-components-main-nav-nav-button-text transition-colors hover:bg-components-main-nav-nav-button-bg-hover"
            onClick={() => setSettingsDestination("members")}
          >
            <span className="truncate">
              {t(($) => $["mainNav.workspace.inviteMembers"], {
                ns: "navigation",
              })}
            </span>
          </button>
        )}
      </CollapsiblePanel>
    </Collapsible>
  );
}
