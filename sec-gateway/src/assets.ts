// 资产注册表：区分工具(tool)与智能体(agent)。两者对外都通过 MCP 暴露，但类型与端点不同。
export type AssetKind = 'tool' | 'agent'

export interface AssetDef {
  id: string
  kind: AssetKind
  name: string
  description: string
}

export const ASSETS: AssetDef[] = [
  {
    id: 'rea',
    kind: 'tool',
    name: 'REA (Reverse Engineer Anything)',
    description: '逆向分析工具集（对外以 MCP tools 暴露）',
  },
  {
    id: 'shannon',
    kind: 'agent',
    name: 'Shannon AI',
    description: 'AI 渗透测试智能体（对外以 MCP 异步 task 暴露）',
  },
]

export function getAsset(id: string): AssetDef | undefined {
  return ASSETS.find((asset) => asset.id === id)
}

export function assetsByKind(kind: AssetKind): AssetDef[] {
  return ASSETS.filter((asset) => asset.kind === kind)
}
