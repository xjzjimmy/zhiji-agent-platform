import express, { type NextFunction, type Request, type Response } from 'express'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js'
import { config } from './config.js'
import { createKey, listAudit, listKeys, loadStore, revokeKey } from './store.js'
import { scopeAllows, verifyBearer, type AuthKey } from './auth.js'
import { rea } from './upstream.js'
import { ASSETS, assetsByKind, getAsset } from './assets.js'
import { allTools, reaTools, shannonTools, toolsForAssets } from './catalog.js'
import { createMcpServer, routeCall } from './mcp.js'

loadStore()

const app = express()
app.use(express.json({ limit: '20mb' }))

type AuthedRequest = Request & { mcpKey?: AuthKey }

function auth(req: Request, res: Response, next: NextFunction) {
  const key = verifyBearer(req.headers.authorization)
  if (!key) return res.status(401).json({ error: 'missing or invalid API key' })
  ;(req as AuthedRequest).mcpKey = key
  next()
}

function admin(req: Request, res: Response, next: NextFunction) {
  if (req.headers['x-admin-token'] !== config.adminToken) {
    return res.status(401).json({ error: 'admin token required' })
  }
  next()
}

function assetGuard(kind: 'tool' | 'agent') {
  return (req: Request, res: Response, next: NextFunction) => {
    const asset = getAsset(req.params.asset)
    if (!asset || asset.kind !== kind) {
      return res.status(404).json({ error: `${kind} asset not found: ${req.params.asset}` })
    }
    next()
  }
}

function resultStatus(result: { isError?: boolean }) {
  return result.isError ? 400 : 200
}

// ---------------- MCP Streamable HTTP（按 scope 暴露资产） ----------------
function streamableHandler(scope?: string[]) {
  return async (req: Request, res: Response) => {
    const key = (req as AuthedRequest).mcpKey!
    try {
      const server = createMcpServer(key, scope)
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
      res.on('close', () => {
        void transport.close()
        void server.close()
      })
      await server.connect(transport)
      await transport.handleRequest(req as never, res as never, req.body)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message } })
    }
  }
}

app.post('/mcp', auth, streamableHandler())
app.post('/tools/:asset/mcp', auth, assetGuard('tool'), (req, res) =>
  streamableHandler([req.params.asset])(req, res),
)
app.post('/agents/:asset/mcp', auth, assetGuard('agent'), (req, res) =>
  streamableHandler([req.params.asset])(req, res),
)
app.get('/mcp', (_req, res) => res.status(405).json({ error: 'use POST /mcp (streamable) or an SSE endpoint' }))
app.delete('/mcp', (_req, res) => res.status(200).end())

// ---------------- MCP SSE（按 scope 暴露资产） ----------------
const sseTransports = new Map<string, SSEServerTransport>()

async function sseConnect(req: Request, res: Response, scope: string[] | undefined, messagePath: string) {
  const key = (req as AuthedRequest).mcpKey!
  const transport = new SSEServerTransport(messagePath, res as never)
  sseTransports.set(transport.sessionId, transport)
  res.on('close', () => sseTransports.delete(transport.sessionId))
  const server = createMcpServer(key, scope)
  await server.connect(transport)
}

app.get('/sse', auth, (req, res) => void sseConnect(req, res, undefined, '/message'))
app.get('/tools/:asset/sse', auth, assetGuard('tool'), (req, res) =>
  void sseConnect(req, res, [req.params.asset], `/tools/${req.params.asset}/message`),
)
app.get('/agents/:asset/sse', auth, assetGuard('agent'), (req, res) =>
  void sseConnect(req, res, [req.params.asset], `/agents/${req.params.asset}/message`),
)

async function handleMessage(req: Request, res: Response) {
  const sessionId = String(req.query.sessionId ?? '')
  const transport = sseTransports.get(sessionId)
  if (!transport) return res.status(400).send('unknown session')
  await transport.handlePostMessage(req as never, res as never, req.body)
}
app.post('/message', auth, handleMessage)
app.post('/tools/:asset/message', auth, assetGuard('tool'), handleMessage)
app.post('/agents/:asset/message', auth, assetGuard('agent'), handleMessage)

// ---------------- REST facade ----------------
// 工具（tool 资产）
app.get('/v1/tools', auth, (req: Request, res: Response) => {
  const key = (req as AuthedRequest).mcpKey!
  res.json({ tools: reaTools().filter((tool) => scopeAllows(key, tool.asset)) })
})
app.post('/v1/tools/:name/invoke', auth, async (req: Request, res: Response) => {
  const key = (req as AuthedRequest).mcpKey!
  const args = (req.body?.arguments ?? req.body ?? {}) as Record<string, unknown>
  const result = await routeCall(req.params.name, args, key)
  res.status(resultStatus(result)).json(result)
})

// 智能体（agent 资产）：以“任务”语义对外
app.get('/v1/agents', auth, (req: Request, res: Response) => {
  const key = (req as AuthedRequest).mcpKey!
  const agents = assetsByKind('agent')
    .filter((asset) => scopeAllows(key, asset.id))
    .map((asset) => ({
      id: asset.id,
      name: asset.name,
      description: asset.description,
      endpoint_sse: `/agents/${asset.id}/sse`,
      endpoint_mcp: `/agents/${asset.id}/mcp`,
      rest_tasks: `/v1/agents/${asset.id}/tasks`,
    }))
  res.json({ agents })
})
app.post('/v1/agents/:asset/tasks', auth, assetGuard('agent'), async (req: Request, res: Response) => {
  const key = (req as AuthedRequest).mcpKey!
  const result = await routeCall('shannon_create_task', (req.body ?? {}) as Record<string, unknown>, key)
  res.status(resultStatus(result)).json(result)
})
app.get('/v1/agents/:asset/tasks', auth, assetGuard('agent'), async (req: Request, res: Response) => {
  const key = (req as AuthedRequest).mcpKey!
  const result = await routeCall('shannon_list_tasks', {}, key)
  res.status(resultStatus(result)).json(result)
})
app.get('/v1/agents/:asset/tasks/:id', auth, assetGuard('agent'), async (req: Request, res: Response) => {
  const key = (req as AuthedRequest).mcpKey!
  const result = await routeCall('shannon_get_task', { task_id: req.params.id }, key)
  res.status(resultStatus(result)).json(result)
})
app.post('/v1/agents/:asset/tasks/:id/cancel', auth, assetGuard('agent'), async (req: Request, res: Response) => {
  const key = (req as AuthedRequest).mcpKey!
  const result = await routeCall('shannon_cancel_task', { task_id: req.params.id }, key)
  res.status(resultStatus(result)).json(result)
})
app.get('/v1/agents/:asset/tasks/:id/artifacts', auth, assetGuard('agent'), async (req: Request, res: Response) => {
  const key = (req as AuthedRequest).mcpKey!
  const result = await routeCall('shannon_get_artifacts', { task_id: req.params.id }, key)
  res.status(resultStatus(result)).json(result)
})

// ---------------- 健康 & Admin ----------------
function assetsView() {
  return ASSETS.map((asset) => {
    const toolCount = toolsForAssets([asset.id]).length
    const endpoints =
      asset.kind === 'tool'
        ? { mcp: `/tools/${asset.id}/mcp`, sse: `/tools/${asset.id}/sse` }
        : { mcp: `/agents/${asset.id}/mcp`, sse: `/agents/${asset.id}/sse`, rest_tasks: `/v1/agents/${asset.id}/tasks` }
    const health =
      asset.id === 'rea'
        ? { connected: rea.connected, tools: rea.tools.length, error: rea.lastError }
        : { mode: config.shannonAdapterUrl ? 'adapter' : 'simulated' }
    return { id: asset.id, kind: asset.kind, name: asset.name, description: asset.description, health, toolCount, endpoints }
  })
}

app.get('/health', (_req, res) => {
  res.json({ ok: true, assets: assetsView().map((a) => ({ id: a.id, kind: a.kind, toolCount: a.toolCount, health: a.health })) })
})

async function fetchShannonTasks() {
  if (!config.shannonAdapterUrl) return []
  try {
    const base = config.shannonAdapterUrl.replace(/\/$/, '')
    const resp = await fetch(base + '/tasks')
    if (!resp.ok) return []
    const data = (await resp.json()) as unknown
    return Array.isArray(data) ? data.slice(0, 20) : []
  } catch {
    return []
  }
}

app.get('/admin/status', admin, async (_req, res) => {
  res.json({
    assets: assetsView(),
    rea: { connected: rea.connected, tools: rea.tools.length, error: rea.lastError, upstream: config.reaUpstreamUrl },
    allowlist: config.reaAllowlist,
    exposed: allTools().length,
    keys: listKeys().length,
    shannonMode: config.shannonAdapterUrl ? 'adapter' : 'simulated',
    shannonTasks: await fetchShannonTasks(),
  })
})
app.post('/admin/rea/refresh', admin, async (_req, res) => {
  try {
    await rea.refresh()
    res.json({ ok: true, tools: rea.tools.length })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) })
  }
})
app.get('/admin/tools', admin, (_req, res) => {
  res.json({ tools: allTools() })
})
app.get('/admin/keys', admin, (_req, res) => {
  res.json({
    keys: listKeys().map((k) => ({
      id: k.id,
      name: k.name,
      prefix: k.keyPrefix,
      scopes: k.scopes,
      maxCallsPerDay: k.maxCallsPerDay,
      maxConcurrent: k.maxConcurrent,
      createdAt: k.createdAt,
      revoked: k.revoked,
    })),
  })
})
app.post('/admin/keys', admin, (req, res) => {
  const body = (req.body ?? {}) as {
    name?: string
    scopes?: string[]
    maxCallsPerDay?: number
    maxConcurrent?: number
  }
  if (!body.name) return res.status(400).json({ error: 'name required' })
  const { record, plain } = createKey({
    name: body.name,
    scopes: body.scopes ?? ['rea', 'shannon'],
    maxCallsPerDay: body.maxCallsPerDay,
    maxConcurrent: body.maxConcurrent,
  })
  res.status(201).json({
    id: record.id,
    name: record.name,
    key: plain,
    scopes: record.scopes,
    note: 'store this key now; it is shown only once',
  })
})
app.delete('/admin/keys/:id', admin, (req, res) => {
  const key = revokeKey(req.params.id)
  res.json({ ok: Boolean(key), id: req.params.id })
})
app.get('/admin/audit', admin, (req, res) => {
  const limit = Number(req.query.limit ?? 100)
  res.json({ audit: listAudit(limit) })
})

// 下载某个智能体任务的产物文件（经适配器）
app.get('/admin/tasks/:asset/:id/files/:name', admin, async (req: Request, res: Response) => {
  if (req.params.asset !== 'shannon') return res.status(404).json({ error: 'unknown asset' })
  if (!config.shannonAdapterUrl) return res.status(400).json({ error: 'shannon adapter not configured' })
  const base = config.shannonAdapterUrl.replace(/\/$/, '')
  const url = `${base}/tasks/${encodeURIComponent(req.params.id)}/files/${encodeURIComponent(req.params.name)}`
  try {
    const upstream = await fetch(url)
    if (!upstream.ok) return res.status(upstream.status).json({ error: 'file not found' })
    res.setHeader('content-type', upstream.headers.get('content-type') || 'application/octet-stream')
    res.setHeader(
      'content-disposition',
      `attachment; filename="${req.params.name.replace(/["\\]/g, '')}"`,
    )
    if (upstream.body) {
      for await (const chunk of upstream.body as unknown as AsyncIterable<Uint8Array>) {
        res.write(chunk)
      }
    }
    res.end()
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) })
  }
})

app.listen(config.port, '0.0.0.0', async () => {
  console.log(`[sec-gateway] listening on :${config.port}`)
  try {
    await rea.connect()
    console.log(`[sec-gateway] REA connected (${rea.tools.length} upstream tools)`)
  } catch (err) {
    console.error('[sec-gateway] REA connect failed:', err instanceof Error ? err.message : err)
  }
})

setInterval(() => {
  if (!rea.connected) {
    rea.connect().catch(() => undefined)
  }
}, 15000)
