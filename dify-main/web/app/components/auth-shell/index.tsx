'use client'

import type { ReactNode } from 'react'
import { useSuspenseQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { systemFeaturesQueryOptions } from '@/features/system-features/client'
import Header from './header'

type AuthShellProps = {
  children: ReactNode
  header?: boolean
  wide?: boolean
}

export function AuthShell({ children, header = true, wide = false }: AuthShellProps) {
  const { data: systemFeatures } = useSuspenseQuery(systemFeaturesQueryOptions())
  // Read the clock per render: Cloudflare Workers freeze Date at module scope (it reports 1970).
  const [copyrightYear] = useState(() => new Date().getFullYear())

  return (
    <div className="platform-auth flex min-h-dvh w-full items-center justify-center p-4 sm:p-8">
      <div className="flex w-full max-w-4xl min-w-0 flex-col items-center rounded-3xl border border-components-panel-border bg-background-default-subtle py-3 shadow-2xl sm:py-4">
        {header && <Header />}
        <main className="flex w-full grow flex-col items-center justify-center px-5 py-6 sm:px-10 sm:py-10">
          <div
            className={
              wide
                ? 'flex w-full justify-center md:w-110 lg:w-150'
                : 'flex w-full flex-col md:w-100'
            }
          >
            {children}
          </div>
        </main>
        {!systemFeatures.branding.enabled && (
          <footer className="px-4 py-6 system-xs-regular text-text-tertiary sm:px-8">
            © {copyrightYear} LangGenius, Inc. All rights reserved.
          </footer>
        )}
      </div>
    </div>
  )
}
