import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js'
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

const version = '6.10.1'
const port = 18090
const host = '0.0.0.0'
const timeout = 15000
const emptyInputSchema = { type: 'object', properties: {}, additionalProperties: false }
const permittedTools = new Map([
  ['binary_session', { arguments: { detail: 'summary', expected_package_version: version } }],
  ['current_document', { arguments: {} }],
  ['list_documents', { arguments: {} }],
  ['inspect_elf_notes', {
    description: '使用 REA 检查管理容器内置系统程序的 ELF 注记和构建标识。',
    arguments: { path: '/usr/bin/true', max_file_bytes: 1024 * 1024, max_entries: 32 },
  }],
])

const entrypoint = fileURLToPath(new URL('./node_modules/rea-agents/scripts/rea.mjs', import.meta.url))
const upstream = new StdioClientTransport({
  command: process.execPath,
  args: [entrypoint, '--mcp'],
  env: { REA_MCP_TOOL_FAMILIES: 'direct,session,native' },
  stderr: 'inherit',
})
const client = new Client({ name: 'zhiji-rea-management', version: '1.0.0' })
await client.connect(upstream, { timeout })
const identity = client.getServerVersion()
if (identity?.version !== version) {
  await upstream.close()
  throw new Error(`REA MCP version mismatch: ${identity?.version ?? 'unknown'}`)
}

const { tools } = await client.listTools({}, { timeout })
const exposed = tools.filter(tool => permittedTools.has(tool.name)).map(tool => ({
  ...tool,
  description: permittedTools.get(tool.name).description ?? tool.description,
  inputSchema: emptyInputSchema,
}))
if (exposed.length !== permittedTools.size) {
  await upstream.close()
  throw new Error('REA MCP did not advertise all management tools')
}

const sessions = new Map()
const app = createMcpExpressApp({ host, allowedHosts: ['rea-management', 'localhost', '127.0.0.1'] })

app.get('/health', (_req, res) => res.json({ ok: true, upstream: identity, tools: exposed.map(tool => tool.name) }))

app.get('/sse', async (_req, res) => {
  const transport = new SSEServerTransport('/message', res)
  const server = new Server({ name: 'zhiji-rea-management', version }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: exposed }))
  server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
    const tool = permittedTools.get(params.name)
    if (!tool || Object.keys(params.arguments ?? {}).length > 0) {
      return { content: [{ type: 'text', text: '只可调用已登记的 REA 管理工具，且无须提供参数。' }], isError: true }
    }
    return client.callTool({ name: params.name, arguments: tool.arguments }, undefined, { timeout })
  })

  sessions.set(transport.sessionId, transport)
  res.on('close', () => sessions.delete(transport.sessionId))
  try {
    await server.connect(transport)
  } catch (error) {
    console.error('[rea-management] SSE connection failed:', error.message)
    res.end()
  }
})

app.post('/message', async (req, res) => {
  const transport = sessions.get(req.query.sessionId)
  if (!transport) return res.status(400).send('unknown session')
  await transport.handlePostMessage(req, res, req.body)
})

const listener = app.listen(port, host, () => {
  console.log(`[rea-management] ${identity.name} ${identity.version} listening on :${port} (${exposed.length} tools)`)
})

async function stop(exitCode = 0) {
  client.onclose = undefined
  process.exitCode = exitCode
  listener.close()
  await Promise.allSettled(Array.from(sessions.values(), transport => transport.close()))
  await upstream.close()
}

client.onclose = () => void stop(1)
process.once('SIGINT', () => void stop())
process.once('SIGTERM', () => void stop())
