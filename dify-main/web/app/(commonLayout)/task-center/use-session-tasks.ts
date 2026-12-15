import type {
  AgentAppPartial,
  AgentSessionItemResponse,
} from '@dify/contracts/api/console/agent/types.gen'
import { useQueries } from '@tanstack/react-query'
import { consoleQuery } from '@/service/console'

type Agent = Pick<AgentAppPartial, 'id' | 'name'>
export type Session = AgentSessionItemResponse & { agent: Agent }

export const TASK_PAGE_SIZE = 10

function sessionOptions(
  agent: Agent,
  keyword: string,
  page: number,
  limit: number,
  gateway: boolean,
) {
  return {
    ...consoleQuery.agent.byAgentId.sessions.get.queryOptions({
      input: {
        params: { agent_id: agent.id },
        query: { page, limit, keyword: keyword || undefined, gateway_only: gateway || undefined },
      },
    }),
    refetchInterval: agent.name.trim().toLowerCase() === 'rea' ? 5000 : gateway ? 10000 : 30000,
  }
}

export function useSessionTasks(agents: Agent[], keyword: string, page: number, gateway = false) {
  // Each Agent is paged independently. Merge the ordered prefixes before slicing a global page.
  const merged = gateway || agents.length > 1
  const limit = merged ? TASK_PAGE_SIZE * 3 : TASK_PAGE_SIZE
  const first = useQueries({
    queries: agents.map((agent) =>
      sessionOptions(agent, keyword, merged ? 1 : page, limit, gateway),
    ),
  })
  const end = page * TASK_PAGE_SIZE
  const extra =
    merged && end > limit
      ? agents.flatMap((agent, index) => {
          const needed = Math.min(end, first[index]?.data?.total ?? 0)
          return Array.from({ length: Math.max(0, Math.ceil(needed / limit) - 1) }, (_, i) => ({
            agent,
            page: i + 2,
          }))
        })
      : []
  const later = useQueries({
    queries: extra.map((item) => sessionOptions(item.agent, keyword, item.page, limit, gateway)),
  })
  const rows = new Map<string, Session>()
  const feeds = first.concat(later)
  const sources = [...agents, ...extra.map((item) => item.agent)]
  const failed = new Set<string>()
  feeds.forEach((feed, i) => {
    const agent = sources[i]
    if (!agent) return
    if (feed.isError) failed.add(agent.name)
    for (const row of feed.data?.data ?? []) {
      if (gateway && !row.gateway) continue
      const key = gateway && row.task ? row.task.task_id : row.conversation_id
      rows.set(`${agent.id}:${key}`, { ...row, agent })
    }
  })
  const totals = new Map<string, number>()
  first.forEach(({ data }, index) => {
    const agent = agents[index]
    if (!agent || !data || (gateway && data.data.length && !data.data[0]?.gateway)) return
    totals.set(agent.id, data.total)
  })
  const ordered = Array.from(rows.values()).sort(
    (a, b) => b.updated_at - a.updated_at || b.conversation_id.localeCompare(a.conversation_id),
  )
  return {
    // Gateway rows must share one global page with the gateway's native tasks.
    rows: merged && !gateway ? ordered.slice(end - TASK_PAGE_SIZE, end) : ordered,
    totals,
    total: Array.from(totals.values()).reduce((sum, count) => sum + count, 0),
    pending: feeds.some((feed) => feed.isPending),
    failed: Array.from(failed),
    retry: () =>
      feeds.forEach((feed) => {
        if (feed.isError) void feed.refetch()
      }),
  }
}
