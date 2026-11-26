import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { config } from './config.js'

export interface UpstreamTool {
  name: string
  description?: string
  inputSchema?: unknown
}

export class ReaUpstream {
  private client: Client | null = null
  tools: UpstreamTool[] = []
  connected = false
  lastError: string | null = null

  async connect(): Promise<void> {
    try {
      const transport = new SSEClientTransport(new URL(config.reaUpstreamUrl))
      const client = new Client({ name: 'sec-gateway', version: '0.1.0' }, { capabilities: {} })
      await client.connect(transport)
      const result = await client.listTools()
      this.tools = (result.tools ?? []) as UpstreamTool[]
      this.client = client
      this.connected = true
      this.lastError = null
    } catch (err) {
      this.connected = false
      this.lastError = err instanceof Error ? err.message : String(err)
      throw err
    }
  }

  async refresh(): Promise<UpstreamTool[]> {
    if (!this.client) {
      await this.connect()
      return this.tools
    }
    const result = await this.client.listTools()
    this.tools = (result.tools ?? []) as UpstreamTool[]
    return this.tools
  }

  async call(name: string, args: Record<string, unknown>) {
    if (!this.client) await this.connect()
    return await this.client!.callTool({ name, arguments: args ?? {} })
  }
}

export const rea = new ReaUpstream()
