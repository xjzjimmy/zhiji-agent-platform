'use client'

import type { AgentAppPartial } from '@dify/contracts/api/console/agent/types.gen'
import type { ComponentProps } from 'react'
import { Button } from '@langgenius/dify-ui/button'
import { cn } from '@langgenius/dify-ui/cn'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useDebounce, useSessionStorageState } from 'ahooks'
import { useAtomValue } from 'jotai'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SearchInput } from '@/app/components/base/search-input'
import { currentWorkspaceIdAtom } from '@/context/workspace-state'
import { userProfileQueryOptions } from '@/features/account-profile/client'
import useDocumentTitle from '@/hooks/use-document-title'
import useTimestamp from '@/hooks/use-timestamp'
import { consoleQuery } from '@/service/console'
import { getAgentACLCapabilities } from '../acl'
import { ReadOnlySession } from './read-only-session'
import { WorkbenchChat } from './workbench-chat'

const sourceKeys = {
  workbench: 'sessionManagement.workbench',
  webapp: 'sessionManagement.webapp',
} as const
const identityKeys = {
  self: 'sessionManagement.self',
  guest: 'sessionManagement.guest',
  authenticated: 'sessionManagement.authenticated',
  unknown: 'sessionManagement.unknown',
} as const

function SessionSelect({
  className,
  children,
  showAgentIcon = false,
  ...props
}: ComponentProps<'select'> & { showAgentIcon?: boolean }) {
  return (
    <div className="relative min-w-0">
      {showAgentIcon && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute start-3 top-1/2 i-custom-vender-lucide-bot size-4 -translate-y-1/2"
        />
      )}
      <select
        {...props}
        className={cn(
          'h-9 w-full min-w-0 cursor-pointer appearance-none rounded-lg border border-divider-regular bg-background-default ps-2.5 pe-7 text-sm text-text-primary transition-colors hover:bg-background-default-hover focus-visible:ring-2 focus-visible:ring-state-accent-solid focus-visible:outline-hidden',
          showAgentIcon && 'ps-9 font-medium',
          className,
        )}
      >
        {children}
      </select>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute end-2.5 top-1/2 i-custom-vender-lucide-chevron-down size-4 -translate-y-1/2"
      />
    </div>
  )
}

type ListView = {
  page: number
  keyword: string
  source?: keyof typeof sourceKeys
  identity?: keyof typeof identityKeys
  conversationId?: string
}
const initialView: ListView = { page: 1, keyword: '' }

function AgentSessions({ agent, storageKey }: { agent: AgentAppPartial; storageKey: string }) {
  const { t } = useTranslation(['agentRoster', 'common', 'share'])
  const { formatTime } = useTimestamp()
  const [view, setView] = useSessionStorageState<ListView>(storageKey, {
    defaultValue: initialView,
  })
  const { page, keyword, source, identity, conversationId } = view ?? initialView
  const search = useDebounce(keyword.trim(), { wait: 300 })
  const sessions = useQuery(
    consoleQuery.agent.byAgentId.sessions.get.queryOptions({
      input: {
        params: { agent_id: agent.id },
        query: { page, limit: 25, keyword: search || undefined, source, identity },
      },
    }),
  )
  const rows = sessions.data?.data ?? []
  const [newChat, setNewChat] = useState(false)
  const [chatKey, setChatKey] = useState(0)
  const selected =
    rows.find((row) => row.conversation_id === conversationId) ?? (newChat ? undefined : rows[0])
  const activeId = newChat ? conversationId : selected?.conversation_id
  const canChat =
    sessions.data?.can_start === true &&
    getAgentACLCapabilities(agent.permission_keys).canTestAndRun
  const writable = canChat && (newChat || selected?.can_resume)
  const updateList = (change: Partial<ListView>) => {
    setNewChat(false)
    setView({ ...(view ?? initialView), page: 1, conversationId: undefined, ...change })
  }
  const startChat = () => {
    setView(initialView)
    setChatKey((key) => key + 1)
    setNewChat(true)
  }
  const sourceLabel = t(($) => $['sessionManagement.source'])
  const identityLabel = t(($) => $['sessionManagement.identity'])
  const title =
    selected?.title ||
    (newChat || selected ? t(($) => $['chat.newChatDefaultName'], { ns: 'share' }) : '')

  return (
    <>
      <section
        aria-label={t(($) => $['chat.unpinnedTitle'], { ns: 'share' })}
        className="flex min-w-0 shrink-0 flex-col border-b border-divider-regular lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:min-h-0 lg:border-e lg:border-b-0"
      >
        {canChat && (
          <div className="flex min-h-16 items-center border-b border-divider-regular px-4">
            <Button
              variant="secondary"
              size="large"
              className="h-11 w-full gap-2 rounded-xl border border-divider-regular bg-background-default font-medium text-text-secondary inset-ring-0 hover:bg-background-default-hover"
              onClick={startChat}
            >
              <span aria-hidden="true" className="i-custom-vender-lucide-plus size-5" />
              {t(($) => $['sessionManagement.new'])}
            </Button>
          </div>
        )}
        <div className="space-y-2 px-4 pt-4 pb-2">
          <SearchInput
            className="min-h-9 border-divider-regular bg-background-default"
            searchIconClassName="i-custom-vender-lucide-search"
            value={keyword}
            onValueChange={(value) => updateList({ keyword: value })}
          />
          <div className="grid grid-cols-2 gap-2 text-text-secondary">
            <SessionSelect
              aria-label={sourceLabel}
              value={source ?? ''}
              onChange={(event) => {
                const value = event.target.value
                updateList({
                  source: value === 'workbench' || value === 'webapp' ? value : undefined,
                })
              }}
            >
              <option value="">
                {sourceLabel} · {t(($) => $['roster.filters.all'])}
              </option>
              {Object.entries(sourceKeys).map(([value, key]) => (
                <option key={value} value={value}>
                  {t(($) => $[key])}
                </option>
              ))}
            </SessionSelect>
            <SessionSelect
              aria-label={identityLabel}
              value={identity ?? ''}
              onChange={(event) => {
                const value = event.target.value
                updateList({
                  identity:
                    value === 'self' ||
                    value === 'guest' ||
                    value === 'authenticated' ||
                    value === 'unknown'
                      ? value
                      : undefined,
                })
              }}
            >
              <option value="">
                {identityLabel} · {t(($) => $['roster.filters.all'])}
              </option>
              {Object.entries(identityKeys).map(([value, key]) => (
                <option key={value} value={value}>
                  {t(($) => $[key])}
                </option>
              ))}
            </SessionSelect>
          </div>
        </div>
        <div
          className="max-h-52 space-y-2 overflow-x-hidden overflow-y-auto px-4 pb-4 lg:max-h-none lg:flex-1"
          aria-busy={sessions.isPending}
        >
          {sessions.isError ? (
            <Button variant="secondary" onClick={() => void sessions.refetch()}>
              {t(($) => $['operation.retry'], { ns: 'common' })}
            </Button>
          ) : sessions.isPending ? (
            <p role="status" className="p-2 text-sm text-text-tertiary">
              {t(($) => $.loading, { ns: 'common' })}
            </p>
          ) : (
            rows.length === 0 && (
              <p role="status" className="p-2 text-sm text-text-tertiary">
                {t(($) => $['sessionManagement.empty'])}
              </p>
            )
          )}
          {rows.map((row) => (
            <button
              type="button"
              key={row.conversation_id}
              aria-current={activeId === row.conversation_id ? 'true' : undefined}
              className="flex w-full flex-col gap-1 rounded-xl border-2 border-transparent px-3 py-3 text-start text-text-primary transition-colors hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-state-accent-solid focus-visible:outline-hidden focus-visible:ring-inset aria-current:border-gray-300 aria-current:bg-gray-100 aria-current:shadow-xs dark:hover:bg-background-default-hover dark:aria-current:border-divider-regular dark:aria-current:bg-background-section-burn"
              onClick={() => {
                if (newChat && row.conversation_id === activeId) return
                setNewChat(false)
                setView({ ...(view ?? initialView), conversationId: row.conversation_id })
              }}
            >
              <span className="system-sm-semibold wrap-anywhere">
                {row.title || t(($) => $['chat.newChatDefaultName'], { ns: 'share' })}
              </span>
              <span className="text-xs text-text-secondary">
                {t(($) => $[sourceKeys[row.source]])} · {t(($) => $[identityKeys[row.identity]])}
              </span>
              {row.updated_at != null && (
                <span className="text-xs text-text-tertiary">
                  {formatTime(
                    row.updated_at,
                    t(($) => $['roster.dateTimeFormat']),
                  )}
                </span>
              )}
            </button>
          ))}
        </div>
        {(page > 1 || sessions.data?.has_more) && (
          <div className="flex items-center justify-between gap-2 border-t border-divider-regular px-4 py-2">
            <Button
              size="small"
              disabled={page <= 1}
              onClick={() => updateList({ page: page - 1 })}
            >
              {t(($) => $['pagination.previous'], { ns: 'common' })}
            </Button>
            <span className="text-xs text-text-secondary">{page}</span>
            <Button
              size="small"
              disabled={!sessions.data?.has_more}
              onClick={() => updateList({ page: page + 1 })}
            >
              {t(($) => $['pagination.next'], { ns: 'common' })}
            </Button>
          </div>
        )}
      </section>
      <div
        className={cn(
          'flex min-h-16 min-w-0 flex-col justify-center border-b border-divider-regular px-4 py-2 lg:col-start-2 lg:row-start-1 lg:px-6',
          !newChat && !selected && 'max-lg:hidden',
        )}
      >
        {(newChat || selected) && (
          <>
            <h2 className="text-lg font-semibold wrap-anywhere text-text-primary">{title}</h2>
            <p className="text-xs text-text-tertiary">
              {t(($) => $[sourceKeys[selected?.source ?? 'workbench']])} ·{' '}
              {t(($) => $[identityKeys[selected?.identity ?? 'self']])}
              {!writable && <> · {t(($) => $['sessionManagement.readOnly'])}</>}
            </p>
          </>
        )}
      </div>
      {(newChat || selected) && (
        <section
          aria-label={title}
          className="flex min-h-96 min-w-0 flex-1 flex-col lg:col-span-2 lg:col-start-2 lg:row-start-2 lg:min-h-0"
        >
          {writable ? (
            <WorkbenchChat
              key={newChat ? `new-${chatKey}` : activeId}
              agentId={agent.id}
              agentName={agent.name}
              conversationId={activeId}
              onConversationIdChange={(id) => {
                // Preserve the mounted stream when the server assigns an ID to its first turn.
                setView((previous) => ({ ...(previous ?? initialView), conversationId: id }))
              }}
              onConversationComplete={() => {
                void sessions.refetch()
              }}
            />
          ) : (
            activeId && (
              <ReadOnlySession
                key={activeId}
                agentId={agent.id}
                agentName={agent.name}
                conversationId={activeId}
              />
            )
          )}
        </section>
      )}
    </>
  )
}

export function SessionManagementPage() {
  const { t } = useTranslation(['agentRoster', 'common'])
  const workspaceId = useAtomValue(currentWorkspaceIdAtom)
  const { data: account } = useQuery(userProfileQueryOptions())
  const scope = `workbench-sessions:${workspaceId}:${account?.profile.id ?? ''}`
  const [chosenId, setChosenId] = useSessionStorageState<string>(scope, {
    getInitialValueInEffect: true,
  })
  const roster = useInfiniteQuery(
    consoleQuery.agent.get.infiniteOptions({
      input: (page) => ({ query: { page: Number(page), limit: 50, mode: 'agent' } }),
      initialPageParam: 1,
      getNextPageParam: (last) => (last.has_more ? last.page + 1 : undefined),
    }),
  )
  const agents =
    roster.data?.pages
      .flatMap((page) => page.data)
      .filter((agent) => getAgentACLCapabilities(agent.permission_keys).canManageLogs) ?? []
  const chosen = agents.find((agent) => agent.id === chosenId)
  const needsMore = !chosen && (Boolean(chosenId) || !agents.length) && roster.hasNextPage
  const { fetchNextPage, isFetching, isFetchNextPageError } = roster
  useEffect(() => {
    if (needsMore && !isFetching && !isFetchNextPageError) void fetchNextPage()
  }, [needsMore, isFetching, isFetchNextPageError, fetchNextPage])
  const agent = chosen ?? (needsMore ? undefined : agents[0])
  const title = t(($) => $['sessionManagement.title'])
  const showSessions = !roster.isPending && !needsMore && Boolean(workspaceId && account && agent)
  useDocumentTitle(title)
  return (
    <div
      className={cn(
        'flex h-full min-w-0 flex-1 flex-col overflow-y-auto bg-background-default',
        showSessions &&
          'lg:grid lg:grid-cols-[20rem_minmax(0,1fr)_auto] lg:grid-rows-[auto_minmax(0,1fr)] lg:overflow-hidden',
      )}
    >
      <div
        className={cn(
          'flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-divider-regular px-4 py-2',
          showSessions && 'lg:col-start-3 lg:row-start-1 lg:justify-end lg:px-6',
        )}
      >
        <h1 className={cn('text-lg font-semibold text-text-primary', showSessions && 'lg:sr-only')}>
          {title}
        </h1>
        {agents.length > 0 && (
          <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2 text-text-secondary">
            <SessionSelect
              showAgentIcon
              className="max-w-48"
              aria-label={t(($) => $['roster.nodeSelector.dialogLabel'])}
              value={agent?.id ?? ''}
              onChange={(event) => setChosenId(event.target.value)}
            >
              {!agent && <option value="">{t(($) => $.loading, { ns: 'common' })}</option>}
              {agents.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </SessionSelect>
            {roster.hasNextPage && (
              <Button
                size="small"
                disabled={roster.isFetchingNextPage}
                onClick={() => void roster.fetchNextPage()}
              >
                {t(($) => $['roster.loadMore'])}
              </Button>
            )}
          </div>
        )}
      </div>
      {roster.isError && (
        <div
          role="alert"
          className="col-span-full flex items-center gap-2 p-4 text-sm lg:row-start-3"
        >
          {t(($) => $['roster.loadingError'])}
          <Button
            onClick={() =>
              void (roster.isFetchNextPageError ? roster.fetchNextPage() : roster.refetch())
            }
          >
            {t(($) => $['operation.retry'], { ns: 'common' })}
          </Button>
        </div>
      )}
      {roster.isPending || needsMore || !workspaceId || !account ? (
        <p role="status" className="p-4 text-sm text-text-tertiary">
          {t(($) => $.loading, { ns: 'common' })}
        </p>
      ) : agent ? (
        <AgentSessions
          key={`${scope}:${agent.id}`}
          storageKey={`${scope}:${agent.id}`}
          agent={agent}
        />
      ) : (
        !roster.isError && (
          <p role="status" className="p-4 text-sm text-text-tertiary">
            {t(($) => $['roster.empty'])}
          </p>
        )
      )}
    </div>
  )
}
