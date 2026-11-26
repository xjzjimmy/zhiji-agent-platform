import { countCallsToday, findKeyByHash } from './store.js'
import { sha256 } from './util.js'

export interface AuthKey {
  id: string
  name: string
  scopes: string[] // 资产 id（如 rea / shannon），或 '*' 代表全部
  maxCallsPerDay?: number
  maxConcurrent?: number
}

const inflight = new Map<string, number>()

export function verifyBearer(header?: string): AuthKey | null {
  if (!header) return null
  const match = /^Bearer\s+(.+)$/i.exec(header)
  if (!match) return null
  const record = findKeyByHash(sha256(match[1].trim()))
  if (!record) return null
  return {
    id: record.id,
    name: record.name,
    scopes: record.scopes,
    maxCallsPerDay: record.maxCallsPerDay,
    maxConcurrent: record.maxConcurrent,
  }
}

// 该 Key 是否有权访问某个资产
export function scopeAllows(key: AuthKey, asset: string): boolean {
  return key.scopes.includes('*') || key.scopes.includes(asset)
}

export function quotaOk(key: AuthKey): { ok: boolean; reason?: string } {
  if (key.maxCallsPerDay && countCallsToday(key.id) >= key.maxCallsPerDay) {
    return { ok: false, reason: 'daily quota exceeded' }
  }
  const current = inflight.get(key.id) ?? 0
  if (key.maxConcurrent && current >= key.maxConcurrent) {
    return { ok: false, reason: 'concurrency quota exceeded' }
  }
  return { ok: true }
}

export function enter(key: AuthKey) {
  inflight.set(key.id, (inflight.get(key.id) ?? 0) + 1)
}

export function leave(key: AuthKey) {
  const next = (inflight.get(key.id) ?? 1) - 1
  inflight.set(key.id, Math.max(0, next))
}
