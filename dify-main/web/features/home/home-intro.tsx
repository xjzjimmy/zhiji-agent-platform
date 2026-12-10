'use client'

import { useSuspenseQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { SkeletonRectangle } from '@/app/components/base/skeleton'
import { userProfileQueryOptions } from '@/features/account-profile/client'

const introClassName =
  'relative mx-4 mt-4 mb-6 flex shrink-0 flex-col justify-center gap-3 overflow-hidden rounded-[26px] border border-blue-400/20 bg-[#1e293b] bg-[radial-gradient(circle_at_86%_20%,#3b82f62e,transparent_34%),radial-gradient(circle_at_10%_92%,#0ea5e91a,transparent_30%),linear-gradient(135deg,#1e293b_0%,#223550_52%,#24496e_100%)] px-6 py-8 shadow-[0_22px_50px_#1e293b29] sm:mx-8 sm:mt-6 sm:px-8 sm:py-10'

export function HomeIntroSkeleton() {
  return (
    <div className={introClassName}>
      <SkeletonRectangle className="my-0 h-9 w-60 max-w-full animate-pulse bg-white/20 opacity-100 sm:h-11" />
      <SkeletonRectangle className="my-0 h-6 w-72 max-w-full animate-pulse bg-white/10 opacity-100" />
    </div>
  )
}

export function HomeIntro() {
  const { t } = useTranslation(['explore'])
  const { data: userProfile } = useSuspenseQuery({
    ...userProfileQueryOptions(),
    select: (data) => data.profile,
  })

  return (
    <header className={introClassName}>
      <h1 className="text-3xl leading-tight font-semibold tracking-tight [overflow-wrap:anywhere] text-white sm:text-[38px]">
        {t(($) => $['banner.greeting'], { name: userProfile.name, ns: 'explore' })}
      </h1>
      <p className="max-w-2xl text-sm leading-6 text-blue-100/90">
        {t(($) => $['banner.tagline'], { ns: 'explore' })}
      </p>
    </header>
  )
}
