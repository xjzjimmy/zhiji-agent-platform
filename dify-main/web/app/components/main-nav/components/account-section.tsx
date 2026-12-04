'use client'

import { Avatar, AvatarFallback, AvatarImage } from '@langgenius/dify-ui/avatar'
import { cn } from '@langgenius/dify-ui/cn'
import { useSuspenseQuery } from '@tanstack/react-query'
import AccountMenu from '@/app/components/header/account-menu'
import { userProfileQueryOptions } from '@/features/account-profile/client'
import { getAvatarInitial } from '@/utils/avatar'

type AccountSectionProps = {
  compact?: boolean
}

const AccountSection = ({ compact = false }: AccountSectionProps) => {
  const { data: userProfile } = useSuspenseQuery({
    ...userProfileQueryOptions(),
    select: (data) => data.profile,
  })

  return (
    <AccountMenu
      trigger={({ ariaLabel }) => (
        <button
          type="button"
          title={userProfile.name}
          className={cn(
            'flex min-w-0 shrink items-center rounded-xl text-start text-components-main-nav-text transition-colors hover:bg-state-base-hover focus-visible:ring-inset disabled:cursor-default disabled:hover:bg-transparent',
            compact ? 'justify-center p-1' : 'w-full gap-3 p-2',
            'data-popup-open:bg-state-base-hover',
          )}
        >
          <Avatar
            size="md"
            className={compact ? 'size-7 rounded-lg' : 'size-9 rounded-xl'}
            aria-hidden="true"
          >
            <AvatarFallback className="bg-linear-to-br from-blue-500 to-indigo-500">
              {getAvatarInitial(userProfile.name)}
            </AvatarFallback>
            <AvatarImage src={userProfile.avatar_url || undefined} alt="" />
          </Avatar>
          {!compact && (
            <span
              className="min-w-0 flex-1 truncate text-xs font-semibold text-white/80"
              title={userProfile.name}
            >
              {userProfile.name}
            </span>
          )}
          <span className="sr-only">
            {compact ? `${userProfile.name} ${ariaLabel}` : ariaLabel}
          </span>
        </button>
      )}
    />
  )
}

export default AccountSection
