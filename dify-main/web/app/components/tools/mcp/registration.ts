import type { Collection } from '@/app/components/tools/types'

export type MCPNameRegistration = Pick<Collection, 'name' | 'is_team_authorization'>

export function isShannonMCPRegistration(provider: Collection) {
  return provider.type === 'mcp' && provider.server_identifier === 'shannon'
}
