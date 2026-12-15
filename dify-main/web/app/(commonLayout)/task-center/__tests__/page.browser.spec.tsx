import type { ShannonTaskRow } from '../task-table'
import { QueryClientProvider } from '@tanstack/react-query'
import { page } from 'vite-plus/test/browser'
import { render } from 'vitest-browser-react'
import { createAccountProfileQueryClient } from '@/test/console/account-profile'
import TaskCenterPage from '../page'

type SessionInput = {
  params: { agent_id: string; conversation_id?: string }
  query: { page: number; limit: number; keyword?: string; gateway_only?: boolean }
}

const api = vi.hoisted(() => ({
  roster: vi.fn(),
  sessions: vi.fn(),
  turns: vi.fn(),
  logs: vi.fn(),
}))

// boundary: the roster, visible sessions and logs use generated Console operations.
vi.mock('@/service/console', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/service/console')>()
  const { withConsoleResponses } = await import('@/test/console/service-responses')
  return {
    ...actual,
    consoleQuery: withConsoleResponses(actual.consoleQuery, {
      'agent.get': api.roster,
      'agent.byAgentId.sessions.get': api.sessions,
      'agent.byAgentId.sessions.byConversationId.messages.get': api.turns,
      'agent.byAgentId.logs.get': api.logs,
    }),
  }
})

const permissions = ['agent.acl.log_manage']
const analyst = { id: 'a-rea', name: 'REA', permission_keys: permissions }
const writer = { id: 'a-writing', name: 'Writer', permission_keys: permissions }
const session = {
  title: 'Weekly inventory',
  conversation_id: 'inventory',
  source: 'workbench',
  identity: 'self',
  updated_at: 1797241600,
}
const turn = {
  query: 'What changed?',
  answer: 'Updated the checklist',
  status: 'success',
  message_id: 'first',
}

beforeEach(() => {
  api.roster.mockReset().mockReturnValue({ data: [], page: 1, has_more: false })
  api.sessions.mockReset().mockReturnValue({ data: [], total: 0 })
  api.turns.mockReset().mockReturnValue({ data: [], total: 0 })
  api.logs.mockReset().mockReturnValue({ data: [], total: 0 })
})

async function renderCenter(tasks: ShannonTaskRow[] = []) {
  const client = createAccountProfileQueryClient()
  onTestFinished(() => client.clear())
  // boundary: task and audit lists use the gateway's existing JSON endpoints.
  const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.endsWith('/platform/gateway/status')) return Response.json({ shannonTasks: tasks })
    if (url.includes('/platform/gateway/audit?')) return Response.json({ audit: [] })
    throw new Error(`Unexpected request: ${url}`)
  })
  onTestFinished(() => transport.mockRestore())
  const screen = await render(
    <QueryClientProvider client={client}>
      <TaskCenterPage />
    </QueryClientProvider>,
  )
  return screen.getByRole('region', { name: /智能体任务/ })
}

async function renderTasks(tasks: ShannonTaskRow[]) {
  const list = await renderCenter(tasks)
  await list.getByRole('button', { name: /taskCenter.gateway/ }).click()
  return list
}

const task = {
  task_id: 'weekly-summary',
  target: 'https://example.com/reports',
  status: 'succeeded',
  createdAt: 1797241600000,
}

it('orders tasks by creation time before paging and keeps undated records last', async () => {
  const tasks = Array.from({ length: 10 }, (_, i) => ({
    ...task,
    task_id: `summary-${i}`,
    createdAt: task.createdAt + i * 1000,
  }))
  const list = await renderTasks([{ ...task, createdAt: undefined }, ...tasks])
  await expect.element(list.getByRole('row').nth(1)).toMatchTextContent('summary-9')
  await expect.element(list.getByText(task.task_id)).not.toBeInTheDocument()
  await list.getByRole('button', { name: '下一页' }).click()
  await expect.element(list.getByText(task.task_id)).toBeVisible()
})

it('keeps files folded until requested and lists the most recently modified first', async () => {
  const file = { type: 'file', size: 2048 }
  const list = await renderTasks([
    {
      ...task,
      artifacts: [
        { ...file, name: 'archive.txt' },
        { ...file, name: 'a.txt', mtimeMs: task.createdAt },
        { ...file, name: 'z new.txt', mtimeMs: task.createdAt + 1000 },
      ],
    },
  ])
  const toggle = list.getByRole('button', { name: /fileCount/ })
  await expect.element(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect.element(list.getByRole('link')).not.toBeInTheDocument()
  await toggle.click()
  const links = list.getByRole('link')
  await expect
    .element(links.nth(0))
    .toHaveAttribute('href', '/platform-files/tasks/shannon/weekly-summary/files/z%20new.txt')
  await expect.element(links.nth(1)).toMatchTextContent('a.txt')
  await expect.element(links.nth(2)).toMatchTextContent('archive.txt')
  await list.getByRole('button', { name: /^weekly-summary/ }).click()
  await expect.element(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect.element(links).not.toBeInTheDocument()
})

it('shows visible workbench conversations across all roster pages, newest first, and reads turns only on expansion', async () => {
  api.roster.mockImplementation(({ query }: SessionInput) =>
    query.page === 1
      ? {
          data: [writer, { id: 'blocked', name: 'Private', permission_keys: [] }],
          page: 1,
          has_more: true,
        }
      : { data: [analyst], page: 2, has_more: false },
  )
  api.sessions.mockImplementation(({ params }: SessionInput) => ({
    data: [
      params.agent_id === analyst.id
        ? session
        : { ...session, title: 'Notes', conversation_id: 'notes', updated_at: 100 },
    ],
    total: 1,
  }))
  api.turns.mockReturnValue({
    data: [turn, { ...turn, message_id: 'last', query: 'Review the draft', answer: '' }],
    total: 2,
  })
  const list = await renderCenter()
  const button = list.getByRole('button', { name: /Weekly inventory/ })
  await expect.element(button).toBeVisible()
  await expect.element(list.getByRole('listitem').first()).toMatchTextContent('REA')
  await expect.element(list.getByRole('button', { name: /Notes/ })).toBeVisible()
  expect(api.sessions.mock.calls.some(([input]) => input.params.agent_id === 'blocked')).toBe(false)
  expect(api.logs).not.toHaveBeenCalled()
  expect(api.turns).not.toHaveBeenCalled()
  await button.click()
  await expect.element(list.getByText('Review the draft')).toBeVisible()
  await expect.element(list.getByText(/taskCenter.noReply/)).toBeVisible()
  await expect.element(list.getByText(/taskCenter.replied/)).toBeVisible()
  expect(api.turns).toHaveBeenCalledWith(
    expect.objectContaining({
      params: { agent_id: analyst.id, conversation_id: session.conversation_id },
    }),
  )
  const requests = list.getByRole('listitem').first().getByRole('listitem')
  await expect.element(requests.nth(0)).toMatchTextContent('Review the draft')
  await expect.element(requests.nth(1)).toMatchTextContent('What changed?')
  await button.click()
  await expect.element(list.getByText('Review the draft')).not.toBeInTheDocument()
})

it('isolates the selected Agent, search, log and gateway views', async () => {
  api.roster.mockReturnValue({ data: [analyst, writer], page: 1, has_more: false })
  api.sessions.mockImplementation(({ params, query }: SessionInput) => ({
    data: [
      {
        ...session,
        title: params.agent_id === analyst.id ? 'Inventory' : query.keyword || 'Draft',
      },
    ],
    total: 1,
  }))
  const list = await renderCenter([task])
  await expect.element(list.getByText('Inventory')).toBeVisible()
  await list.getByRole('combobox').click()
  await page.getByRole('option', { name: writer.name }).click()
  await expect.element(list.getByText('Draft')).toBeVisible()
  await expect.element(list.getByText('Inventory')).not.toBeInTheDocument()
  await list.getByLabelText('搜索会话标题或内容').fill('Budget')
  await expect.element(list.getByText('Budget')).toBeVisible()
  await list.getByRole('button', { name: /taskCenter.logs/ }).click()
  await vi.waitFor(() =>
    expect(api.logs).toHaveBeenCalledWith(
      expect.objectContaining({ params: { agent_id: writer.id } }),
    ),
  )
  await expect.element(list.getByText('Budget')).not.toBeInTheDocument()
  await list.getByRole('button', { name: /taskCenter.gateway/ }).click()
  await expect.element(list.getByRole('combobox')).toMatchTextContent(writer.name)
  await expect.element(list.getByText(task.task_id)).not.toBeInTheDocument()
  await list.getByRole('combobox').click()
  await page.getByRole('option', { name: /taskCenter.allAgents/ }).click()
  await expect.element(list.getByText(task.task_id)).toBeVisible()
  await expect.element(list.getByRole('combobox')).toMatchTextContent('taskCenter.allAgents')
  await expect.element(list.getByText('Inventory')).not.toBeInTheDocument()
})

it('merges real MCP activity with native tasks, scopes by Agent and never estimates progress from calls', async () => {
  api.roster.mockReturnValue({
    data: [writer, analyst, { id: 'hidden', name: 'Private', permission_keys: [] }],
    has_more: false,
  })
  const report = {
    task_id: 'inventory-42',
    phase: 'Inventory',
    status: 'running',
    completed: 3,
    total: 10,
    origin: 'agent',
    reported_at: 1797241800,
  }
  api.sessions.mockImplementation(({ params, query }: SessionInput) => {
    if (!query.gateway_only) return { data: [], total: 0 }
    const recent = params.agent_id === analyst.id
    return {
      data: [
        {
          ...session,
          title: recent ? 'Latest review' : 'Earlier review',
          gateway: {
            calls: 12,
            turns: 3,
            last_call_at: recent ? 1797241800 : 1797241000,
            reports: recent
              ? [
                  report,
                  {
                    ...report,
                    task_id: 'archive-41',
                    origin: 'verified',
                    status: 'succeeded',
                    completed: null,
                    total: null,
                  },
                ]
              : [],
          },
        },
      ],
      total: 1,
    }
  })
  const list = await renderTasks([task])
  const rows = list.getByRole('row')
  await expect.element(rows.nth(1)).toMatchTextContent('inventory-42')
  await expect.element(rows.nth(2)).toMatchTextContent('weekly-summary')
  await expect.element(rows.nth(3)).toMatchTextContent('Earlier review')
  await expect.element(rows.nth(3)).toMatchTextContent('taskCenter.unknownProgress')
  await expect.element(rows.nth(1)).toMatchTextContent('taskCenter.toolCalls 12')
  await expect.element(rows.nth(1)).toMatchTextContent('taskCenter.turns 3')
  await expect.element(list.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '30')
  await list.getByRole('button', { name: /^inventory-42/ }).click()
  await expect.element(list.getByText('archive-41')).toBeVisible()
  await expect.element(list.getByText(/taskCenter.verified/)).toBeVisible()
  await list.getByRole('combobox').click()
  await page.getByRole('option', { name: writer.name }).click()
  await expect.element(list.getByText('Earlier review')).toBeVisible()
  await expect.element(list.getByText('inventory-42')).not.toBeInTheDocument()
  await expect.element(list.getByText(task.task_id)).not.toBeInTheDocument()
  await expect.element(list.getByRole('progressbar')).not.toBeInTheDocument()
  expect(api.sessions.mock.calls.some(([input]) => input.params.agent_id === 'hidden')).toBe(false)
  expect(api.turns).not.toHaveBeenCalled()
})

it('retains native tasks if one gateway activity feed fails and exposes retry', async () => {
  api.roster.mockReturnValue({ data: [analyst], has_more: false })
  let down = true
  api.sessions.mockImplementation(({ query }: SessionInput) => {
    if (query.gateway_only && down) throw new Error('Unavailable')
    return { data: [], total: 0 }
  })
  const list = await renderTasks([task])
  await expect.element(list.getByRole('alert')).toMatchTextContent(analyst.name)
  await expect.element(list.getByText(task.task_id)).toBeVisible()
  down = false
  await list.getByRole('button', { name: /operation.retry/ }).click()
  await expect.element(list.getByRole('alert')).not.toBeInTheDocument()
})

it('opens the latest message page before older replies in long sessions', async () => {
  api.roster.mockReturnValue({ data: [analyst], has_more: false })
  api.sessions.mockReturnValue({ data: [session], total: 1 })
  api.turns.mockImplementation(({ query }: SessionInput) => ({
    data:
      query.page === 1
        ? [turn]
        : [
            {
              ...turn,
              query: 'Latest request',
              message_id: 'last',
              status: 'failed',
              error: 'No available data',
            },
          ],
    total: 11,
  }))
  const list = await renderCenter()
  await list.getByRole('button', { name: /Weekly inventory/ }).click()
  await expect.element(list.getByText('No available data')).toBeVisible()
  await expect.element(list.getByText(turn.query)).not.toBeInTheDocument()
  await list.getByRole('button', { name: /pagination.next/ }).click()
  await expect.element(list.getByText(turn.query)).toBeVisible()
  await expect.element(list.getByText('No available data')).not.toBeInTheDocument()
})

it('merges the next server page without dropping or repeating sessions from a second Agent', async () => {
  api.roster.mockReturnValue({ data: [analyst, writer], has_more: false })
  const reports = Array.from({ length: 31 }, (_, i) => ({
    ...session,
    conversation_id: `report-${i}`,
    title: `Report ${i}`,
    updated_at: session.updated_at - i,
  }))
  api.sessions.mockImplementation(({ params, query }: SessionInput) => {
    if (params.agent_id === writer.id)
      return {
        data: [{ ...session, title: 'Newest note', updated_at: session.updated_at + 1 }],
        total: 1,
      }
    const offset = (query.page - 1) * query.limit
    return { data: reports.slice(offset, offset + query.limit), total: reports.length }
  })
  const list = await renderCenter()
  await expect.element(list.getByRole('listitem').first()).toMatchTextContent('Newest note')
  for (const title of ['Report 9', 'Report 19', 'Report 29']) {
    await list.getByRole('button', { name: '下一页' }).click()
    await expect.element(list.getByRole('listitem').first()).toMatchTextContent(title)
  }
  await expect.element(list.getByText('Report 30')).toBeVisible()
  await expect.element(list.getByRole('button', { name: '下一页' })).toBeDisabled()
  await list.getByRole('combobox').click()
  await page.getByRole('option', { name: analyst.name }).click()
  await expect.element(list.getByRole('listitem').first()).toMatchTextContent('Report 0')
  await expect.element(list.getByRole('button', { name: '上一页' })).toBeDisabled()
})

it('keeps the other sessions visible when an Agent fails and lets the user retry', async () => {
  api.roster.mockReturnValue({ data: [analyst, writer], has_more: false })
  let unavailable = true
  api.sessions.mockImplementation(({ params }: SessionInput) => {
    if (params.agent_id === writer.id) {
      if (unavailable) throw new Error('Service unavailable')
      return { data: [{ ...session, title: 'Recovered note' }], total: 1 }
    }
    return { data: [session], total: 1 }
  })
  const list = await renderCenter()
  await expect.element(list.getByText(session.title)).toBeVisible()
  await expect.element(list.getByRole('alert')).toMatchTextContent(writer.name)
  unavailable = false
  await list.getByRole('button', { name: /operation.retry/ }).click()
  await expect.element(list.getByText('Recovered note')).toBeVisible()
  await expect.element(list.getByRole('alert')).not.toBeInTheDocument()
})
