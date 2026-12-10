'use client'

import type { ReactNode } from 'react'
import type { MainNavItem } from '../types'
import { cn } from '@langgenius/dify-ui/cn'
import { useStudioListHref } from '@/app/components/apps/list-navigation-state'
import Link from '@/next/link'

type MainNavLinkProps = {
  item: MainNavItem
  pathname: string
  children?: ReactNode
}

const MainNavLink = ({ item, pathname, children }: MainNavLinkProps) => {
  const activated = item.active(pathname)
  const appsHref = useStudioListHref('/apps')

  return (
    <Link
      href={item.href === '/apps' ? appsHref : item.href}
      scroll={false}
      aria-current={activated ? 'page' : undefined}
      title={item.label}
      className="platform-sidebar-link relative flex min-h-10 w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium outline-hidden transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-state-accent-solid focus-visible:outline-solid"
    >
      <span aria-hidden className={cn(item.icon, 'size-5 shrink-0')} />
      <span className="min-w-0 truncate">{item.label}</span>
      {children}
    </Link>
  )
}

export default MainNavLink
