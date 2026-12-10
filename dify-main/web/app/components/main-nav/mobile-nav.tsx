'use client'

import type { MouseEvent } from 'react'
import type { MainNavProps } from './types'
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerPopup,
  DrawerPortal,
  DrawerTrigger,
  DrawerViewport,
} from '@langgenius/dify-ui/drawer'
import { IconButton } from '@langgenius/dify-ui/icon-button'
import { useMediaQuery } from '@langgenius/dify-ui/use-media-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { gotoAnythingDrawerHandle } from '@/app/components/goto-anything/handles'
import { usePathname } from '@/next/navigation'
import { MainNavBreadcrumb, MainNavFooter, MainNavPanel } from '.'
import { MainNavSearchButton } from './components/search-button'

function isPlainLinkClick(event: MouseEvent) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false
  return (
    event.target instanceof Element &&
    event.target.closest('a[href]:not([target="_blank"])') !== null
  )
}

export function MainNavMobileBar({ initialPlatform }: Pick<MainNavProps, 'initialPlatform'>) {
  const { t } = useTranslation(['common', 'app'])
  const pathname = usePathname()
  const [openedOn, setOpenedOn] = useState<{ pathname: string } | null>(null)
  const isDesktop = useMediaQuery('(width >= 64rem)', {})
  if (isDesktop && openedOn) setOpenedOn(null)
  const open = openedOn?.pathname === pathname
  const setOpen = (nextOpen: boolean) => setOpenedOn(nextOpen ? { pathname } : null)

  const menuLabel = t(($) => $['navigation.primary'], { ns: 'common' })

  return (
    <header className="platform-topbar flex h-16 shrink-0 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <Drawer swipeDirection="left" open={open} onOpenChange={setOpen}>
          <DrawerTrigger
            render={
              <IconButton
                className="platform-topbar-action lg:hidden"
                aria-label={menuLabel}
                size="lg"
              >
                <span aria-hidden="true" className="i-custom-vender-lucide-menu size-4" />
              </IconButton>
            }
          />
          <DrawerPortal>
            <DrawerBackdrop className="fixed" />
            <DrawerViewport>
              <DrawerPopup
                aria-label={menuLabel}
                className="platform-sidebar border-e border-slate-700 data-[swipe-direction=left]:w-62"
              >
                <DrawerContent
                  onClick={(event) => {
                    if (isPlainLinkClick(event)) setOpen(false)
                  }}
                >
                  <MainNavPanel
                    headerAction={
                      <DrawerClose
                        render={
                          <IconButton
                            aria-label={t(($) => $['operation.close'], { ns: 'common' })}
                            className="shrink-0"
                            size="lg"
                          >
                            <span aria-hidden="true" className="i-custom-vender-lucide-x size-4" />
                          </IconButton>
                        }
                      />
                    }
                  />
                  <MainNavFooter />
                </DrawerContent>
              </DrawerPopup>
            </DrawerViewport>
          </DrawerPortal>
        </Drawer>
        <MainNavBreadcrumb pathname={pathname} />
      </div>
      <div className="flex shrink-0 items-center">
        <DrawerTrigger
          handle={gotoAnythingDrawerHandle}
          render={
            <IconButton
              aria-label={t(($) => $['gotoAnything.searchTitle'], { ns: 'app' })}
              className="platform-topbar-action md:hidden"
              size="lg"
            >
              <span aria-hidden="true" className="i-custom-vender-lucide-search size-4" />
            </IconButton>
          }
        />
        <div className="hidden md:block">
          <MainNavSearchButton initialPlatform={initialPlatform} />
        </div>
      </div>
    </header>
  )
}
