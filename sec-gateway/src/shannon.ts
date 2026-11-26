import { config } from './config.js'
import { rid } from './util.js'

export type TaskStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled'

export interface ShannonTask {
  id: string
  status: TaskStatus
  target: string
  description?: string
  roe?: unknown
  phase: string
  progress: number
  createdAt: number
  updatedAt: number
  artifacts: Array<{ name: string; type: string; url?: string }>
  log: string[]
  simulated: boolean
  error?: string
}

const tasks = new Map<string, ShannonTask>()
const timers = new Map<string, NodeJS.Timeout>()

async function adapter(path: string, init?: RequestInit) {
  const base = config.shannonAdapterUrl.replace(/\/$/, '')
  const res = await fetch(base + path, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  })
  if (!res.ok) throw new Error(`shannon adapter ${res.status}`)
  return await res.json()
}

export async function createTask(input: {
  target: string
  description?: string
  roe?: unknown
  source_path?: string
  model?: string
}) {
  if (config.shannonAdapterUrl) {
    return await adapter('/tasks', { method: 'POST', body: JSON.stringify(input) })
  }
  if (!input?.target) throw new Error('target is required')
  const task: ShannonTask = {
    id: 'task_' + rid().slice(0, 8),
    status: 'queued',
    target: input.target,
    description: input.description,
    roe: input.roe,
    phase: 'queued',
    progress: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    artifacts: [],
    log: ['task created (simulated)'],
    simulated: true,
  }
  tasks.set(task.id, task)

  const phases: Array<[string, number]> = [
    ['recon', 25],
    ['exploit', 60],
    ['report', 90],
  ]
  let index = 0
  const tick = () => {
    const current = tasks.get(task.id)
    if (!current || current.status === 'canceled') return
    current.status = 'running'
    if (index < phases.length) {
      const next = phases[index]
      current.phase = next[0]
      current.progress = next[1]
      current.log.push(`phase: ${next[0]}`)
      current.updatedAt = Date.now()
      index += 1
      timers.set(task.id, setTimeout(tick, 4000))
    } else {
      current.status = 'succeeded'
      current.phase = 'done'
      current.progress = 100
      current.updatedAt = Date.now()
      current.artifacts = [
        { name: 'report.md', type: 'markdown' },
        { name: 'results.sarif', type: 'sarif' },
      ]
      current.log.push('completed (simulated)')
    }
  }
  timers.set(task.id, setTimeout(tick, 1500))
  return { task_id: task.id, status: task.status, simulated: true, target: task.target }
}

export async function getTask(id: string) {
  if (config.shannonAdapterUrl) return await adapter('/tasks/' + encodeURIComponent(id))
  return tasks.get(id) ?? null
}

export async function listTasks() {
  if (config.shannonAdapterUrl) return await adapter('/tasks')
  return Array.from(tasks.values()).reverse()
}

export async function cancelTask(id: string) {
  if (config.shannonAdapterUrl) {
    return await adapter('/tasks/' + encodeURIComponent(id) + '/cancel', { method: 'POST' })
  }
  const task = tasks.get(id)
  if (!task) return null
  task.status = 'canceled'
  task.updatedAt = Date.now()
  const timer = timers.get(id)
  if (timer) clearTimeout(timer)
  return task
}

export async function getArtifacts(id: string) {
  if (config.shannonAdapterUrl) return await adapter('/tasks/' + encodeURIComponent(id) + '/artifacts')
  const task = tasks.get(id)
  return task ? task.artifacts : null
}
