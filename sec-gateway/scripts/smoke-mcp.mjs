// 真实 MCP 客户端冒烟测试：模拟外部 Harness 连接平台 MCP Server
// 用法: node scripts/smoke-mcp.mjs <API_KEY> [endpoint] [transport]
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'

const key = process.argv[2]
const endpoint = process.argv[3] || 'http://127.0.0.1:18100/mcp'
const transportKind = process.argv[4] || 'http'
if (!key) {
  console.error('usage: node scripts/smoke-mcp.mjs <API_KEY> [endpoint] [http|sse]')
  process.exit(1)
}

const headers = { Authorization: `Bearer ${key}` }
const transport =
  transportKind === 'sse'
    ? new SSEClientTransport(new URL(endpoint), { requestInit: { headers }, eventSourceInit: { headers } })
    : new StreamableHTTPClientTransport(new URL(endpoint), { requestInit: { headers } })

const client = new Client({ name: 'smoke-client', version: '0.0.1' }, { capabilities: {} })

try {
  await client.connect(transport)
  const listed = await client.listTools()
  console.log(`[ok] connected (${transportKind}); tools = ${listed.tools.length}`)
  console.log('sample:', listed.tools.slice(0, 5).map((t) => t.name).join(', '))

  const call = await client.callTool({ name: 'shannon_list_tasks', arguments: {} })
  console.log('[ok] shannon_list_tasks =>', JSON.stringify(call).slice(0, 200))

  const create = await client.callTool({
    name: 'shannon_create_task',
    arguments: { target: 'https://example.com', description: 'smoke' },
  })
  console.log('[ok] shannon_create_task =>', JSON.stringify(create).slice(0, 240))
} catch (err) {
  console.error('[fail]', err instanceof Error ? err.message : err)
  process.exitCode = 1
} finally {
  await transport.close().catch(() => undefined)
}
