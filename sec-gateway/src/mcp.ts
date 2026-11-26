import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { assetOfTool, toolsForAssets } from './catalog.js'
import { rea } from './upstream.js'
import * as shannon from './shannon.js'
import { enter, leave, quotaOk, scopeAllows, type AuthKey } from './auth.js'
import { addAudit } from './store.js'

export interface ToolResult {
  content: Array<{ type: 'text'; text: string }>
  isError?: boolean
}

const textResult = (data: unknown): ToolResult => ({
  content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }],
})

const errorResult = (message: string): ToolResult => ({
  content: [{ type: 'text', text: 'ERROR: ' + message }],
  isError: true,
})

export async function routeCall(
  name: string,
  args: Record<string, unknown>,
  key: AuthKey,
): Promise<ToolResult> {
  const asset = assetOfTool(name)
  if (!asset) return errorResult(`unknown tool: ${name}`)
  if (!scopeAllows(key, asset)) return errorResult(`API key not permitted for asset: ${asset}`)

  const quota = quotaOk(key)
  if (!quota.ok) return errorResult(quota.reason ?? 'quota exceeded')

  enter(key)
  const started = Date.now()
  try {
    let result: unknown
    if (name.startsWith('rea__')) {
      result = await rea.call(name.slice('rea__'.length), args ?? {})
    } else if (name === 'shannon_create_task') {
      result = await shannon.createTask(args as never)
    } else if (name === 'shannon_get_task') {
      const task = await shannon.getTask(String(args.task_id))
      return task ? textResult(task) : errorResult('task not found')
    } else if (name === 'shannon_list_tasks') {
      result = await shannon.listTasks()
    } else if (name === 'shannon_cancel_task') {
      const task = await shannon.cancelTask(String(args.task_id))
      return task ? textResult(task) : errorResult('task not found')
    } else if (name === 'shannon_get_artifacts') {
      const artifacts = await shannon.getArtifacts(String(args.task_id))
      return artifacts ? textResult(artifacts) : errorResult('task not found')
    } else {
      return errorResult(`unknown tool: ${name}`)
    }

    const isError = Boolean(result && typeof result === 'object' && (result as ToolResult).isError)
    addAudit({ keyId: key.id, keyName: key.name, tool: name, asset, ok: !isError, ms: Date.now() - started })
    if (result && typeof result === 'object' && Array.isArray((result as ToolResult).content)) {
      return result as ToolResult
    }
    return textResult(result)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    addAudit({ keyId: key.id, keyName: key.name, tool: name, asset, ok: false, ms: Date.now() - started, error: message })
    return errorResult(message)
  } finally {
    leave(key)
  }
}

// scope: 该端点暴露哪些资产（undefined = 聚合全部）
export function createMcpServer(key: AuthKey, scope?: string[]): Server {
  const server = new Server({ name: 'sec-gateway', version: '0.1.0' }, { capabilities: { tools: {} } })

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const tools = toolsForAssets(scope).filter((tool) => scopeAllows(key, tool.asset))
    return { tools }
  })

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    return (await routeCall(
      request.params.name,
      (request.params.arguments ?? {}) as Record<string, unknown>,
      key,
    )) as never
  })

  return server
}
