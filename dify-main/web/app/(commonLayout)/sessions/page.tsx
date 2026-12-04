import { getRouteMetadata } from '@/app/route-metadata'
import { SessionManagementPage } from '@/features/agent-v2/session-management/session-management-page'
import { guardAgentV2Route } from '../agents/feature-guard'

export function generateMetadata() {
  return getRouteMetadata('agentRoster', ($) => $['sessionManagement.title'])
}

export default function Page() {
  guardAgentV2Route()
  return <SessionManagementPage />
}
