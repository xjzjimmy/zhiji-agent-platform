// 列出某个 MCP 端点暴露的工具（streamable http）。用法: node scripts/list-tools.mjs <API_KEY> <endpoint>
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const key = process.argv[2]
const endpoint = process.argv[3] || 'http://127.0.0.1:18100/mcp'
if (!key) {
  console.error('usage: node scripts/list-tools.mjs <API_KEY> [endpoint]')
  process.exit(1)
}
const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
  requestInit: { headers: { Authorization: `Bearer ${key}` } },
})
const client = new Client({ name: 'list-tools', version: '0' }, { capabilities: {} })
try {
  await client.connect(transport)
  const res = await client.listTools()
  console.log(`endpoint=${endpoint} tools=${res.tools.length}`)
  console.log('names:', res.tools.slice(0, 6).map((t) => t.name).join(', '))
} catch (err) {
  console.error('fail:', err instanceof Error ? err.message : err)
  process.exitCode = 1
} finally {
  await transport.close().catch(() => undefined)
}
