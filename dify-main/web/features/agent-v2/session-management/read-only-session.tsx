'use client'

import { Button } from '@langgenius/dify-ui/button'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import Chat from '@/app/components/base/chat/chat'
import { LoadingPlaceholder } from '@/app/components/base/loading-placeholder'
import useTimestamp from '@/hooks/use-timestamp'
import { consoleQuery } from '@/service/console'
import { formatAgentLogMessages } from '../agent-detail/logs/format-agent-log-messages'

export function ReadOnlySession({
  agentId,
  agentName,
  conversationId,
}: {
  agentId: string
  agentName?: string
  conversationId: string
}) {
  const { t } = useTranslation(['agentV2', 'agentRoster', 'common', 'app'])
  const { formatTime } = useTimestamp()
  const history = useInfiniteQuery(
    consoleQuery.agent.byAgentId.sessions.byConversationId.messages.get.infiniteOptions({
      input: (page) => ({
        params: { agent_id: agentId, conversation_id: conversationId },
        query: { page: Number(page), limit: 100 },
      }),
      initialPageParam: 1,
      getNextPageParam: (lastPage) => (lastPage.has_more ? lastPage.page + 1 : undefined),
    }),
  )
  if (history.isPending) return <LoadingPlaceholder className="h-full" />
  const messages = history.data?.pages.flatMap((page) => page.data) ?? []
  const retry = history.isFetchNextPageError ? history.fetchNextPage : history.refetch
  return (
    <div className="flex min-h-0 grow flex-col overflow-y-auto">
      {messages.length > 0 && (
        <Chat
          chatList={formatAgentLogMessages({
            conversationId,
            formatLogTime: (value) =>
              formatTime(
                value,
                t(($) => $['roster.dateTimeFormat'], { ns: 'agentRoster' }),
              ),
            messages,
          })}
          noChatInput
          hideProcessDetail
          sessionAppearance={{ agentName: agentName ?? t(($) => $['types.agent'], { ns: 'app' }) }}
        />
      )}
      {history.isError && (
        <div role="alert" className="flex items-center justify-center gap-2 p-3">
          {t(($) => $['agentDetail.logs.loadFailed'])}
          <Button onClick={() => void retry()}>
            {t(($) => $['operation.retry'], { ns: 'common' })}
          </Button>
        </div>
      )}
      {history.isSuccess && messages.length === 0 && (
        <p className="p-4 text-center text-text-tertiary">
          {t(($) => $['agentDetail.logs.empty'])}
        </p>
      )}
      {history.hasNextPage && !history.isFetchNextPageError && (
        <Button
          className="mx-auto my-2 shrink-0"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {t(($) => $['roster.loadMore'], { ns: 'agentRoster' })}
        </Button>
      )}
    </div>
  )
}
