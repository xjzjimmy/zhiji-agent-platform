import type { ReactNode } from 'react'

type StudioListHeaderProps = {
  title: ReactNode
  children: ReactNode
}

export function StudioListHeader({ title, children }: StudioListHeaderProps) {
  return (
    <div className="sticky top-0 z-10 flex flex-col gap-4 bg-background-body px-4 pt-4 pb-3 sm:px-8 sm:pt-6">
      <div className="flex min-h-11 min-w-0 items-center">{title}</div>
      {children}
    </div>
  )
}
