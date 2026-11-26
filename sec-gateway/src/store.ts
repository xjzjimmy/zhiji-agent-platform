import fs from 'node:fs'
import path from 'node:path'
import { config } from './config.js'
import { newApiKey, rid } from './util.js'

export interface KeyRecord {
  id: string
  name: string
  keyHash: string
  keyPrefix: string
  scopes: string[]
  maxCallsPerDay?: number
  maxConcurrent?: number
  createdAt: number
  revoked: boolean
}

export interface AuditRecord {
  id: string
  ts: number
  keyId?: string
  keyName?: string
  tool: string
  asset?: string
  ok: boolean
  ms: number
  error?: string
}

interface StoreData {
  keys: KeyRecord[]
  audit: AuditRecord[]
}

const file = () => path.join(config.dataDir, 'store.json')
let data: StoreData = { keys: [], audit: [] }

export function loadStore() {
  fs.mkdirSync(config.dataDir, { recursive: true })
  if (fs.existsSync(file())) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file(), 'utf8')) as Partial<StoreData>
      data = { keys: parsed.keys ?? [], audit: parsed.audit ?? [] }
    } catch (err) {
      console.error('[store] failed to read store.json:', err)
    }
  }
}

let saveTimer: NodeJS.Timeout | null = null
export function persist() {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    try {
      fs.writeFileSync(file(), JSON.stringify(data, null, 2))
    } catch (err) {
      console.error('[store] failed to write store.json:', err)
    }
  }, 80)
}

export function listKeys(): KeyRecord[] {
  return data.keys
}

export function findKeyByHash(hash: string): KeyRecord | undefined {
  return data.keys.find((k) => k.keyHash === hash && !k.revoked)
}

export function findKeyById(id: string): KeyRecord | undefined {
  return data.keys.find((k) => k.id === id)
}

export function createKey(input: {
  name: string
  scopes: string[]
  maxCallsPerDay?: number
  maxConcurrent?: number
}): { record: KeyRecord; plain: string } {
  const key = newApiKey()
  const record: KeyRecord = {
    id: rid(),
    name: input.name,
    keyHash: key.hash,
    keyPrefix: key.prefix,
    scopes: input.scopes && input.scopes.length ? input.scopes : ['rea', 'shannon'],
    maxCallsPerDay: input.maxCallsPerDay,
    maxConcurrent: input.maxConcurrent,
    createdAt: Date.now(),
    revoked: false,
  }
  data.keys.push(record)
  persist()
  return { record, plain: key.plain }
}

export function revokeKey(id: string): KeyRecord | undefined {
  const key = findKeyById(id)
  if (key) {
    key.revoked = true
    persist()
  }
  return key
}

export function addAudit(entry: Omit<AuditRecord, 'id' | 'ts'>): AuditRecord {
  const record: AuditRecord = { id: rid(), ts: Date.now(), ...entry }
  data.audit.push(record)
  if (data.audit.length > 5000) data.audit.splice(0, data.audit.length - 5000)
  persist()
  return record
}

export function listAudit(limit = 100): AuditRecord[] {
  return data.audit.slice(-limit).reverse()
}

export function countCallsToday(keyId: string): number {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const since = start.getTime()
  return data.audit.filter((a) => a.keyId === keyId && a.ts >= since).length
}
