import { page } from 'vite-plus/test/browser'
import { render } from 'vitest-browser-react'
import { createConsoleQueryWrapper } from '@/test/console/query-data'
import { createToolProviderFixture } from '@/test/console/tool-provider-fixture'
import { guardUnexpectedFetch } from '@/test/unexpected-fetch'
import { selectToolsWithProvider } from '../../utils/query-select'
import MCPList from '../index'
import MCPModal from '../modal'

const removeMCP = vi.hoisted(() =>
  vi.fn<
    typeof import('@/service/console').consoleClient.workspaces.current.toolProvider.mcp.delete
  >(),
)

// boundary: keep the registration confirmation flow real while isolating the console API.
vi.mock('@/service/console', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/service/console')>()
  const { withConsoleResponses } = await import('@/test/console/service-responses')
  return {
    ...actual,
    consoleQuery: withConsoleResponses(actual.consoleQuery, {
      'workspaces.current.toolProvider.mcp.delete': removeMCP,
    }),
  }
})

const shannon = createToolProviderFixture({
  id: 'shannon-registration',
  name: 'shannon',
  type: 'mcp',
  server_identifier: 'shannon',
  is_team_authorization: false,
  tools: [],
})

const weather = createToolProviderFixture({
  id: 'weather-registration',
  name: 'Weather MCP',
  type: 'mcp',
  server_identifier: 'weather',
  is_team_authorization: true,
})

beforeEach(() => {
  removeMCP.mockReset().mockResolvedValue({ result: 'success' })
  onTestFinished(guardUnexpectedFetch())
})

it('lets a workspace manager delete the Shannon registration without authorizing it', async () => {
  const { wrapper: Wrapper } = createConsoleQueryWrapper({
    workspacePermissionKeys: ['mcp.manage'],
  })
  const onRefresh = vi.fn().mockResolvedValue(undefined)
  const list = (isLoading: boolean) => (
    <Wrapper>
      <MCPList
        providers={selectToolsWithProvider([shannon, weather])}
        isLoading={isLoading}
        searchText=""
        showCreateCard={false}
        onRefresh={onRefresh}
      />
    </Wrapper>
  )
  const view = await render(list(false))
  const registration = page.getByRole('button', { name: /^shannon/ })
  await expect.element(registration.getByText(/tools\.mcp\.registered/)).toBeVisible()
  await expect.element(registration.getByText(/tools\.auth\.unauthorized/)).toBeVisible()
  await expect.element(registration.getByText(/tools\.mcp\.toolsCount.*"count":0/)).toBeVisible()
  await view.rerender(list(true))
  await expect.element(registration).not.toBeInTheDocument()
  await view.rerender(list(false))

  await expect.element(registration).toBeVisible()
  await registration.click()

  const details = page.getByRole('dialog', { name: 'shannon' })
  await expect.element(details.getByText(/tools\.auth\.unauthorized/)).toBeVisible()
  await expect.element(details.getByText(/tools\.mcp\.toolsCount.*"count":0/)).toBeVisible()
  await expect
    .element(details.getByRole('button', { name: 'tools.mcp.authorize' }))
    .not.toBeInTheDocument()
  await details.getByRole('button', { name: 'common.operation.more' }).click()
  await expect
    .element(page.getByRole('menuitem', { name: 'tools.mcp.operation.edit' }))
    .not.toBeInTheDocument()
  await page.getByRole('menuitem', { name: 'tools.mcp.operation.remove' }).click()

  const confirm = page.getByRole('alertdialog', { name: 'tools.mcp.delete' })
  await expect.element(confirm.getByText(/tools\.mcp\.deleteConfirmTitle.*shannon/)).toBeVisible()
  await confirm.getByRole('button', { name: 'common.operation.confirm' }).click()
  await expect.element(confirm).not.toBeInTheDocument()

  expect(removeMCP).toHaveBeenCalledExactlyOnceWith({ body: { provider_id: shannon.id } })
  expect(onRefresh).toHaveBeenCalledOnce()
  await expect.element(page.getByRole('button', { name: /Weather MCP/ })).toBeEnabled()
})

it('keeps the Shannon registration read-only for workspace viewers', async () => {
  const { wrapper: Wrapper } = createConsoleQueryWrapper({ workspacePermissionKeys: [] })
  await render(
    <Wrapper>
      <MCPList
        providers={selectToolsWithProvider([shannon])}
        searchText=""
        showCreateCard={false}
      />
    </Wrapper>,
  )
  await page.getByRole('button', { name: /^shannon/ }).click()

  const details = page.getByRole('dialog', { name: 'shannon' })
  await expect
    .element(details.getByRole('button', { name: 'common.operation.close' }))
    .toBeVisible()
  await expect
    .element(details.getByRole('button', { name: 'common.operation.more' }))
    .not.toBeInTheDocument()
})

it('explains the duplicate name at its input and allows an ordinary name to be submitted', async () => {
  const { wrapper: Wrapper } = createConsoleQueryWrapper()
  const onConfirm = vi.fn().mockResolvedValue(undefined)
  await render(
    <Wrapper>
      <MCPModal show nameRegistration={shannon} onConfirm={onConfirm} onHide={vi.fn()} />
    </Wrapper>,
  )
  const dialog = page.getByRole('dialog', { name: 'tools.mcp.modal.title' })
  const name = dialog.getByRole('textbox', { name: 'tools.mcp.modal.name' })
  const submit = dialog.getByRole('button', { name: 'tools.mcp.modal.confirm' })
  await dialog
    .getByRole('textbox', { name: 'tools.mcp.modal.serverUrl' })
    .fill('http://127.0.0.1/mcp')
  await dialog.getByRole('textbox', { name: 'tools.mcp.modal.serverIdentifier' }).fill('weather')
  await name.fill('shannon')

  await expect.element(name).toHaveAttribute('aria-invalid', 'true')
  await expect
    .element(name)
    .toHaveAccessibleDescription(
      /tools\.mcp\.modal\.registeredNameConflict:.*shannon.*tools\.auth\.unauthorized/,
    )
  await expect.element(submit).toBeDisabled()
  expect(onConfirm).not.toHaveBeenCalled()

  await name.fill('Weather MCP')
  await expect.element(name).not.toHaveAttribute('aria-invalid', 'true')
  await expect.element(submit).toBeEnabled()
  await submit.click()
  expect(onConfirm).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: 'Weather MCP', server_identifier: 'weather' }),
  )
})
