import type { ShannonTaskRow } from '../task-table'
import { QueryClientProvider } from '@tanstack/react-query'
import { render } from 'vitest-browser-react'
import { createAccountProfileQueryClient } from '@/test/console/account-profile'
import TaskCenterPage from '../page'

// boundary: the agent roster normally comes from the Console API.
vi.mock('@/service/console', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/service/console')>()
  const { withConsoleResponses } = await import('@/test/console/service-responses')
  return {
    ...actual,
    consoleQuery: withConsoleResponses(actual.consoleQuery, {
      'agent.get': () => ({ data: [], has_more: false }),
    }),
  }
})

async function renderTasks(tasks: ShannonTaskRow[]) {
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
