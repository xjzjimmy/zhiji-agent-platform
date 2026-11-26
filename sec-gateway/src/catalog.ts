import { config } from './config.js'
import { rea, type UpstreamTool } from './upstream.js'
import { matchAllow } from './util.js'

export interface ExposedTool {
  name: string
  description?: string
  inputSchema: unknown
  asset: string
}

// Shannon（agent）对外以异步 task 工具表达
const SHANNON_TOOL_DEFS: Array<Omit<ExposedTool, 'asset'>> = [
  {
    name: 'shannon_create_task',
    description: '创建一次异步渗透测试任务（Shannon 智能体）。返回 task_id，用 shannon_get_task 轮询。目标必须已获授权。',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: '目标 URL / 资产（需已授权）' },
        description: { type: 'string' },
        roe: { type: 'object', description: 'Rules of Engagement' },
        source_path: { type: 'string' },
        model: { type: 'string' },
      },
      required: ['target'],
    },
  },
  {
    name: 'shannon_get_task',
    description: '查询 Shannon 任务状态/阶段/进度。',
    inputSchema: { type: 'object', properties: { task_id: { type: 'string' } }, required: ['task_id'] },
  },
  {
    name: 'shannon_list_tasks',
    description: '列出最近的 Shannon 任务。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'shannon_cancel_task',
    description: '取消运行中的 Shannon 任务。',
    inputSchema: { type: 'object', properties: { task_id: { type: 'string' } }, required: ['task_id'] },
  },
  {
    name: 'shannon_get_artifacts',
    description: '获取 Shannon 任务产物（报告 / SARIF）。',
    inputSchema: { type: 'object', properties: { task_id: { type: 'string' } }, required: ['task_id'] },
  },
]

const SHANNON_TOOLS: ExposedTool[] = SHANNON_TOOL_DEFS.map((tool) => ({ ...tool, asset: 'shannon' }))

// REA 对外白名单（读/分析类），并排除设备/运行时/写盘类
const REA_DENY = [
  'adb',
  'frida',
  'jeb',
  'cutter',
  'browser',
  'electron',
  'javascript',
  'native_ui',
  'observe_',
  'annotate_',
  'goto_',
  'push_',
  'pull_',
  'start_',
  'stop_',
  'uninstall_',
]

export function reaTools(): ExposedTool[] {
  return rea.tools
    .filter((tool: UpstreamTool) => matchAllow(tool.name, config.reaAllowlist))
    .filter((tool: UpstreamTool) => !REA_DENY.some((deny) => tool.name.includes(deny)))
    .map((tool: UpstreamTool) => ({
      name: 'rea__' + tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema ?? { type: 'object', properties: {} },
      asset: 'rea',
    }))
}

export function shannonTools(): ExposedTool[] {
  return SHANNON_TOOLS
}

export function allTools(): ExposedTool[] {
  return [...reaTools(), ...SHANNON_TOOLS]
}

export function toolsForAssets(assets?: string[]): ExposedTool[] {
  const tools = allTools()
  return assets ? tools.filter((tool) => assets.includes(tool.asset)) : tools
}

export function assetOfTool(name: string): string | null {
  if (name.startsWith('rea__')) return 'rea'
  if (name.startsWith('shannon_')) return 'shannon'
  return null
}
