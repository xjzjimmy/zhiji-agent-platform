import path from 'node:path'

// 默认对外暴露的 REA 只读/分析类子集（可用 REA_ALLOWLIST 覆盖，支持 name 或 prefix*）
const DEFAULT_REA_ALLOWLIST = [
  'providers',
  'current_document',
  'current_procedure',
  'current_address',
  'address_name',
  'comment',
  'inline_comment',
  'list_*',
  'inspect_*',
  'search',
  'xrefs',
  'trace',
  'procedure_references',
  'resolve_*',
  'read_*',
  // 允许打开/关闭本机样本以进行分析（只读分析前置步骤）
  'open_binary',
  'close_binary',
]

export const config = {
  port: Number(process.env.PORT ?? 18100),
  adminToken: process.env.ADMIN_TOKEN ?? 'dev-admin-token',
  dataDir: process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data'),
  // REA 的 stdio→SSE 桥（launchd com.ingeek.rea-gateway）地址，网关作为其 MCP 客户端
  reaUpstreamUrl: process.env.REA_UPSTREAM_URL ?? 'http://127.0.0.1:18090/sse',
  reaAllowlist: (process.env.REA_ALLOWLIST ? process.env.REA_ALLOWLIST.split(',') : DEFAULT_REA_ALLOWLIST)
    .map((s) => s.trim())
    .filter(Boolean),
  // 可选：真实 Shannon 异步任务适配器；为空则用内置模拟任务
  shannonAdapterUrl: process.env.SHANNON_ADAPTER_URL ?? '',
}
