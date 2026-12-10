'use client'

import type { ReactNode } from 'react'
import type { MainNavItem, MainNavProps } from './types'
import { cn } from '@langgenius/dify-ui/cn'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@langgenius/dify-ui/collapsible'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { useAtomValue } from 'jotai'
import { lazy, Suspense, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import EnvNav from '@/app/components/header/env-nav'
import StepByStepTourMount from '@/app/components/step-by-step-tour/mount'
import {
  isCurrentWorkspaceDatasetOperatorAtom,
  isCurrentWorkspaceManagerAtom,
} from '@/context/workspace-state'
import { userProfileQueryOptions } from '@/features/account-profile/client'
import { isAgentV2Enabled } from '@/features/agent-v2/feature-flag'
import { isContactsManagementEnabled } from '@/features/contacts/management/feature-flag'
import { useMarketplace } from '@/features/marketplace/client'
import { useCanViewSkills } from '@/features/skills/permissions'
import { systemFeaturesQueryOptions } from '@/features/system-features/client'
import Link from '@/next/link'
import { usePathname } from '@/next/navigation'
import { consoleQuery } from '@/service/console'
import AccountSection from './components/account-section'
import ContactSupport from './components/contact-support'
import MainNavLink from './components/nav-link'
import { WorkspaceNavGroup } from './components/workspace-nav-group'
import { isMainNavRouteVisible, MAIN_NAV_ROUTES } from './routes'

const WebAppsSection = lazy(() => import('./components/web-apps-section'))

type NavGroupConfig = {
  key: string
  label: string
  children: Array<{ key: string; label: string }>
}

const NAV_GROUPS: NavGroupConfig[] = [
  {
    key: 'workbench',
    label: 'AI工作台',
    children: [
      { key: 'sessions', label: '会话管理' },
      { key: 'task-center', label: '任务中心' },
    ],
  },
  {
    key: 'studio',
    label: 'AGENT工作室',
    children: [
      { key: 'roster', label: 'Agent智能体' },
      { key: 'apps', label: 'Workflow工作流' },
      { key: 'skills', label: 'Skills技能库' },
      { key: 'tools', label: '工具集' },
    ],
  },
  {
    key: 'capability',
    label: '能力中心',
    children: [
      { key: 'models', label: '模型供应商' },
      { key: 'datasets', label: '知识库' },
      { key: 'platform', label: '开放接入' },
    ],
  },
]

export function MainNavLogo() {
  const { data: branding } = useSuspenseQuery({
    ...systemFeaturesQueryOptions(),
    select: (data) => data.branding,
  })
  const appTitle =
    branding.enabled && branding.application_title
      ? branding.application_title
      : '智己智能体管理平台'

  return (
    <Link
      href="/"
      className="flex min-w-0 shrink items-center gap-2.5 rounded-lg focus-visible:ring-2 focus-visible:ring-state-accent-solid focus-visible:outline-hidden"
      aria-label={appTitle}
    >
      <svg
        aria-hidden
        viewBox="0 0 32 32"
        className="size-9 shrink-0 rounded-xl bg-linear-to-br from-blue-500 to-cyan-500 p-2 text-white shadow-[0_12px_28px_rgb(14_165_233/0.18)]"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M2.16726 19.698C0.620204 21.4527 0.630103 22.8035 2.08354 24.197C3.55707 25.5692 4.90614 25.503 6.57057 23.8593C8.27913 22.1722 16.2226 13.7672 17.8104 11.9662C19.3574 10.2115 19.3475 8.86073 17.8941 7.46725C16.4205 6.09498 15.0715 6.16116 13.407 7.80494C11.6985 9.492 3.75504 17.897 2.16726 19.698ZM7.01118 9.50563C7.01118 7.49192 6.01931 6.50005 4.00559 6.50005C1.99187 6.50005 1 7.49192 1 9.50563C1 11.5194 1.99187 12.5112 4.00559 12.5112C6.01931 12.5112 7.01118 11.5194 7.01118 9.50563ZM24.9893 22.157C24.9893 24.1707 25.9811 25.1625 27.9948 25.1625C30.0086 25.1625 31.0004 24.1707 31.0004 22.157C31.0004 20.1432 30.0086 19.1514 27.9948 19.1514C25.9811 19.1514 24.9893 20.1432 24.9893 22.157ZM14.105 24.197C12.6515 22.8035 12.6416 21.4527 14.1887 19.698C15.7765 17.897 23.7199 9.492 25.4285 7.80494C27.0929 6.16116 28.442 6.09498 29.9155 7.46725C31.369 8.86073 31.3788 10.2115 29.8318 11.9662C28.244 13.7672 20.3006 22.1722 18.592 23.8593C16.9276 25.503 15.5785 25.5692 14.105 24.197Z"
          fill="currentColor"
        />
      </svg>
      <span
        title={appTitle}
        className="truncate text-xs font-bold tracking-[0.05em] whitespace-nowrap text-white"
      >
        {appTitle}
      </span>
    </Link>
  )
}

function NavGroup({
  group,
  items,
  pathname,
  extra,
}: {
  group: NavGroupConfig
  items: Record<string, MainNavItem>
  pathname: string
  extra?: ReactNode
}) {
  const visibleChildren = group.children.flatMap((child) => {
    const item = items[child.key]
    return item ? [{ key: child.key, item: { ...item, label: child.label } }] : []
  })
  const activeChild = visibleChildren.find(({ item }) => item.active(pathname))?.key
  const [previousActiveChild, setPreviousActiveChild] = useState(activeChild)
  const [open, setOpen] = useState(true)
  if (activeChild !== previousActiveChild) {
    setPreviousActiveChild(activeChild)
    if (activeChild) setOpen(true)
  }

  if (visibleChildren.length === 0 && !extra) return null

  return (
    <Collapsible className="mt-5" open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        title={group.label}
        className="group mb-3 flex min-h-4 w-full items-center gap-2 rounded-lg px-3 text-start text-xs font-semibold tracking-wider text-slate-400 uppercase outline-hidden transition-colors hover:text-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-state-accent-solid focus-visible:outline-solid"
      >
        <span aria-hidden className="size-1 shrink-0 rounded-full bg-[#3b82f6]" />
        <span className="min-w-0 flex-1 truncate">{group.label}</span>
        <span
          aria-hidden
          className="i-custom-vender-lucide-chevron-down size-3.5 shrink-0 transition-transform duration-100 group-data-panel-open:rotate-180"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel className="space-y-1">
        {visibleChildren.map(({ key, item }) => (
          <MainNavLink key={key} item={item} pathname={pathname} />
        ))}
        {extra}
      </CollapsiblePanel>
    </Collapsible>
  )
}

export function MainNavBreadcrumb({ pathname }: { pathname: string }) {
  const route = MAIN_NAV_ROUTES.find((item) => item.active(pathname))
  const group = NAV_GROUPS.find((item) => item.children.some((child) => child.key === route?.key))
  const child = group?.children.find((item) => item.key === route?.key)
  const label = child?.label ?? (route && 'label' in route ? route.label : '')

  return (
    <div className="platform-breadcrumb flex min-w-0 items-center gap-2 text-[11px] font-medium">
      {group && (
        <>
          <span className="hidden shrink-0 sm:inline">{group.label}</span>
          <span
            aria-hidden
            className="i-custom-vender-lucide-chevron-right hidden size-3 shrink-0 sm:inline-block rtl:rotate-180"
          />
        </>
      )}
      <span
        className="platform-breadcrumb-current truncate"
        aria-current={label ? 'page' : undefined}
        title={label}
      >
        {label}
      </span>
    </div>
  )
}

export function MainNavPanel({ headerAction }: { headerAction: ReactNode }) {
  const { t } = useTranslation(['common', 'navigation'])
  const pathname = usePathname()
  const isCurrentWorkspaceDatasetOperator = useAtomValue(isCurrentWorkspaceDatasetOperatorAtom)
  const isCurrentWorkspaceManager = useAtomValue(isCurrentWorkspaceManagerAtom)
  const marketplaceEnabled = useMarketplace() !== null
  const { data: currentEnv } = useSuspenseQuery({
    ...userProfileQueryOptions(),
    select: (data) => data.meta.currentEnv,
  })
  const agentV2Enabled = isAgentV2Enabled()
  const contactsEnabled = isContactsManagementEnabled()
  const canViewSkills = useCanViewSkills()
  const { data: enableSkill } = useQuery(
    consoleQuery.features.get.queryOptions({
      select: (features) => features.enable_skill,
    }),
  )
  const showEnvTag = currentEnv === 'TESTING' || currentEnv === 'DEVELOPMENT'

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
        'label' in route ? route.label : t(($) => $[route.labelKey], { ns: 'navigation' })

      return [
        route.key,
        {
          href: route.href,
          label,
          active: route.active,
          icon: route.icon,
        },
      ] as const
    })

    return Object.fromEntries(entries)
  }, [
    agentV2Enabled,
    contactsEnabled,
    canViewSkills,
    enableSkill,
    isCurrentWorkspaceDatasetOperator,
    isCurrentWorkspaceManager,
    marketplaceEnabled,
    t,
  ])

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex h-19 shrink-0 items-center justify-between gap-1 border-b border-slate-700 px-3">
        <MainNavLogo />
        {headerAction}
      </div>
      <nav
        aria-label={t(($) => $['navigation.primary'], { ns: 'common' })}
        className="isolate overflow-y-auto overscroll-contain px-2.5 py-4"
      >
        {navItems.home && <MainNavLink item={navItems.home} pathname={pathname} />}
        {NAV_GROUPS.map((group) => (
          <NavGroup
            key={group.key}
            group={group}
            items={navItems}
            pathname={pathname}
            extra={group.key === 'capability' ? <WorkspaceNavGroup /> : undefined}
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
  )
}

export function MainNavFooter() {
  return (
    <div className="shrink-0 border-t border-slate-700">
      <ContactSupport placement="sidebar" />
      <div className="flex min-w-0 items-center p-3">
        <AccountSection />
      </div>
    </div>
  )
}

export function MainNav({ className }: MainNavProps) {
  return (
    <aside
      className={cn(
        'platform-sidebar relative flex h-full w-56 shrink-0 flex-col overflow-hidden border-e border-slate-700',
        className,
      )}
    >
      <MainNavPanel headerAction={null} />
      <div className="isolate shrink-0">
        <StepByStepTourMount className="relative z-1 ms-2.5 -mb-1 h-8 w-45.75 overflow-visible" />
        <MainNavFooter />
      </div>
    </aside>
  )
}
