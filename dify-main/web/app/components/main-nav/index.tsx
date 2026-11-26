"use client";

import type { ReactNode } from "react";
import type { MainNavItem, MainNavProps } from "./types";
import { cn } from "@langgenius/dify-ui/cn";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@langgenius/dify-ui/collapsible";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useStudioListHref } from "@/app/components/apps/list-navigation-state";
import EnvNav from "@/app/components/header/env-nav";
import StepByStepTourMount from "@/app/components/step-by-step-tour/mount";
import {
  isCurrentWorkspaceDatasetOperatorAtom,
  isCurrentWorkspaceManagerAtom,
} from "@/context/workspace-state";
import { userProfileQueryOptions } from "@/features/account-profile/client";
import { isAgentV2Enabled } from "@/features/agent-v2/feature-flag";
import { isContactsManagementEnabled } from "@/features/contacts/management/feature-flag";
import { useMarketplace } from "@/features/marketplace/client";
import { useCanViewSkills } from "@/features/skills/permissions";
import { systemFeaturesQueryOptions } from "@/features/system-features/client";
import Link from "@/next/link";
import { usePathname } from "@/next/navigation";
import { consoleQuery } from "@/service/console";
import AccountSection from "./components/account-section";
import ContactSupport from "./components/contact-support";
import MainNavLink from "./components/nav-link";
import { WorkspaceNavGroup } from "./components/workspace-nav-group";
import { isMainNavRouteVisible, MAIN_NAV_ROUTES } from "./routes";

const WebAppsSection = lazy(() => import("./components/web-apps-section"));

type NavGroupConfig = {
  key: string;
  label: string;
  icon: string;
  children: Array<{ key: string; label: string }>;
};

const NAV_GROUPS: NavGroupConfig[] = [
  {
    key: "workbench",
    label: "AI工作台",
    icon: "i-ri-sparkling-2-line",
    children: [{ key: "task-center", label: "任务中心" }],
  },
  {
    key: "studio",
    label: "AGENT工作室",
    icon: "i-ri-robot-2-line",
    children: [
      { key: "roster", label: "Agent智能体" },
      { key: "apps", label: "Workflow工作流" },
      { key: "skills", label: "Skills技能库" },
      { key: "tools", label: "工具集" },
    ],
  },
  {
    key: "capability",
    label: "能力中心",
    icon: "i-ri-apps-2-line",
    children: [
      { key: "models", label: "模型供应商" },
      { key: "datasets", label: "知识库" },
      { key: "platform", label: "开放接入" },
    ],
  },
];

export function MainNavLogo() {
  const { data: branding } = useSuspenseQuery({
    ...systemFeaturesQueryOptions(),
    select: (data) => data.branding,
  });
  const appTitle =
    branding.enabled && branding.application_title
      ? branding.application_title
      : "智己智能体管理平台";

  return (
    <Link
      href="/"
      className="flex h-8 min-w-0 shrink items-center gap-2 focus-visible:ring-2 focus-visible:ring-state-accent-solid focus-visible:outline-hidden"
      aria-label={appTitle}
      title={appTitle}
    >
      <svg
        aria-hidden
        viewBox="0 0 32 32"
        className="size-6 shrink-0 text-text-primary"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M2.16726 19.698C0.620204 21.4527 0.630103 22.8035 2.08354 24.197C3.55707 25.5692 4.90614 25.503 6.57057 23.8593C8.27913 22.1722 16.2226 13.7672 17.8104 11.9662C19.3574 10.2115 19.3475 8.86073 17.8941 7.46725C16.4205 6.09498 15.0715 6.16116 13.407 7.80494C11.6985 9.492 3.75504 17.897 2.16726 19.698ZM7.01118 9.50563C7.01118 7.49192 6.01931 6.50005 4.00559 6.50005C1.99187 6.50005 1 7.49192 1 9.50563C1 11.5194 1.99187 12.5112 4.00559 12.5112C6.01931 12.5112 7.01118 11.5194 7.01118 9.50563ZM24.9893 22.157C24.9893 24.1707 25.9811 25.1625 27.9948 25.1625C30.0086 25.1625 31.0004 24.1707 31.0004 22.157C31.0004 20.1432 30.0086 19.1514 27.9948 19.1514C25.9811 19.1514 24.9893 20.1432 24.9893 22.157ZM14.105 24.197C12.6515 22.8035 12.6416 21.4527 14.1887 19.698C15.7765 17.897 23.7199 9.492 25.4285 7.80494C27.0929 6.16116 28.442 6.09498 29.9155 7.46725C31.369 8.86073 31.3788 10.2115 29.8318 11.9662C28.244 13.7672 20.3006 22.1722 18.592 23.8593C16.9276 25.503 15.5785 25.5692 14.105 24.197Z"
          fill="currentColor"
        />
      </svg>
      <span className="truncate whitespace-nowrap title-sm-semibold">
        <span className="bg-linear-to-r from-[#1D4ED8] to-[#0891B2] bg-clip-text text-transparent">
          智己
        </span>
        <span className="text-text-primary">智能体管理平台</span>
      </span>
    </Link>
  );
}

function NavChildLink({
  item,
  label,
  pathname,
}: {
  item: MainNavItem;
  label: string;
  pathname: string;
}) {
  const activated = item.active(pathname);
  const appsHref = useStudioListHref("/apps");

  return (
    <Link
      href={item.href === "/apps" ? appsHref : item.href}
      scroll={false}
      aria-current={activated ? "page" : undefined}
      title={label}
      className={cn(
        "flex h-8 w-full items-center rounded-[10px] px-2 py-1.5 ps-8 outline-hidden transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-state-accent-solid",
        activated
          ? "bg-state-base-active system-sm-semibold text-components-menu-item-text-active"
          : "system-sm-regular text-components-main-nav-nav-button-text hover:bg-components-main-nav-nav-button-bg-hover",
      )}
    >
      <span className="min-w-0 truncate">{label}</span>
    </Link>
  );
}

function NavGroup({
  group,
  items,
  pathname,
  extra,
}: {
  group: NavGroupConfig;
  items: Record<string, MainNavItem>;
  pathname: string;
  extra?: ReactNode;
}) {
  const visibleChildren = group.children.filter((child) => items[child.key]);
  const childActive = visibleChildren.some((child) =>
    items[child.key].active(pathname),
  );
  const [open, setOpen] = useState(childActive);

  useEffect(() => {
    if (childActive) setOpen(true);
  }, [childActive]);

  if (visibleChildren.length === 0 && !extra) return null;

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        title={group.label}
        className={cn(
          "group flex h-8 w-full items-center gap-2 rounded-[10px] bg-components-main-nav-nav-button-bg px-2 py-1.5 text-components-main-nav-nav-button-text outline-hidden transition-colors hover:bg-components-main-nav-nav-button-bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-state-accent-solid",
          childActive && "system-md-semibold",
        )}
      >
        <span aria-hidden className={cn(group.icon, "size-5 shrink-0")} />
        <span className="min-w-0 flex-1 truncate text-start system-md-medium">
          {group.label}
        </span>
        <span
          aria-hidden
          className="i-ri-arrow-down-s-line size-4 shrink-0 transition-transform duration-100 group-data-panel-open:rotate-180"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel className="space-y-px py-0.5">
        {visibleChildren.map((child) => (
          <NavChildLink
            key={child.key}
            item={items[child.key]}
            label={child.label}
            pathname={pathname}
          />
        ))}
        {extra}
      </CollapsiblePanel>
    </Collapsible>
  );
}

export function MainNavPanel({ headerAction }: { headerAction: ReactNode }) {
  const { t } = useTranslation(["common", "navigation", "contacts"]);
  const pathname = usePathname();
  const isCurrentWorkspaceDatasetOperator = useAtomValue(
    isCurrentWorkspaceDatasetOperatorAtom,
  );
  const isCurrentWorkspaceManager = useAtomValue(isCurrentWorkspaceManagerAtom);
  const marketplaceEnabled = useMarketplace() !== null;
  const { data: currentEnv } = useSuspenseQuery({
    ...userProfileQueryOptions(),
    select: (data) => data.meta.currentEnv,
  });
  const agentV2Enabled = isAgentV2Enabled();
  const contactsEnabled = isContactsManagementEnabled();
  const canViewSkills = useCanViewSkills();
  const { data: enableSkill } = useQuery(
    consoleQuery.features.get.queryOptions({
      select: (features) => features.enable_skill,
    }),
  );
  const showEnvTag = currentEnv === "TESTING" || currentEnv === "DEVELOPMENT";

  const navItems = useMemo<Record<string, MainNavItem>>(() => {
    const entries = MAIN_NAV_ROUTES.filter((route) =>
      isMainNavRouteVisible(route, {
        agentV2Enabled,
        canViewContacts: isCurrentWorkspaceManager,
        contactsEnabled,
        canViewSkills,
        isCurrentWorkspaceDatasetOperator,
        marketplaceEnabled,
        skillEnabled: enableSkill === true,
      }),
    ).map((route) => {
      const label =
        "label" in route
          ? route.label
          : "ns" in route
            ? t(($) => $[route.labelKey], { ns: route.ns })
            : t(($) => $[route.labelKey], { ns: "navigation" });

      return [
        route.key,
        {
          href: route.href,
          label,
          active: route.active,
          icon: route.icon,
          activeIcon: route.activeIcon,
        },
      ] as const;
    });

    return Object.fromEntries(entries);
  }, [
    agentV2Enabled,
    contactsEnabled,
    canViewSkills,
    enableSkill,
    isCurrentWorkspaceDatasetOperator,
    isCurrentWorkspaceManager,
    marketplaceEnabled,
    t,
  ]);

  return (
    <div className="flex min-h-0 w-60 flex-1 flex-col overflow-hidden">
      <div className="flex items-center justify-between ps-4 pe-2 pt-3 pb-2">
        <MainNavLogo />
        {headerAction}
      </div>
      <nav
        aria-label={t(($) => $["navigation.primary"], { ns: "common" })}
        className="isolate flex flex-col gap-px p-2"
      >
        {navItems.home && (
          <MainNavLink item={navItems.home} pathname={pathname} />
        )}
        {NAV_GROUPS.map((group) => (
          <NavGroup
            key={group.key}
            group={group}
            items={navItems}
            pathname={pathname}
            extra={
              group.key === "capability" ? <WorkspaceNavGroup /> : undefined
            }
          />
        ))}
      </nav>
      {!isCurrentWorkspaceDatasetOperator && (
        <Suspense fallback={null}>
          <WebAppsSection />
        </Suspense>
      )}
      {showEnvTag && (
        <div className="mt-auto shrink-0 px-3 pb-2">
          <EnvNav />
        </div>
      )}
    </div>
  );
}

export function MainNavFooter() {
  return (
    <div className="w-60">
      <ContactSupport placement="sidebar" />
      <div className="flex items-center justify-between bg-linear-to-b from-background-body-transparent to-background-body to-50% py-3 ps-3 pe-1 backdrop-blur-[2px]">
        <div className="flex min-w-0 items-center gap-1 overflow-hidden">
          <AccountSection />
        </div>
      </div>
    </div>
  );
}

export function MainNav({ className }: MainNavProps) {
  return (
    <aside
      className={cn(
        "relative flex h-full w-60 shrink-0 flex-col overflow-hidden bg-background-body transition-all",
        className,
      )}
    >
      <MainNavPanel headerAction={null} />
      <div className="isolate w-60 shrink-0">
        <StepByStepTourMount className="relative z-1 ms-2.5 -mb-1 h-8 w-45.75 overflow-visible" />
        <MainNavFooter />
      </div>
    </aside>
  );
}
