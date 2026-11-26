import express, { type Request, type Response } from 'express'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn, type ChildProcess } from 'node:child_process'

const PORT = Number(process.env.PORT ?? 18200)
const DATA_DIR = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data')
const TASKS_DIR = path.join(DATA_DIR, 'tasks')
const STORE_FILE = path.join(DATA_DIR, 'tasks.json')
// 真实 Shannon 命令模板；可用 ${TASK_ID} ${TARGET} ${ROE_FILE} ${SOURCE_PATH} ${MODEL} ${OUTPUT_DIR} 等环境变量
const SHANNON_CMD = process.env.SHANNON_CMD ?? ''

type TaskStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled'

interface Artifact {
  name: string
  type: string
  size: number
}

interface Task {
  id: string
  status: TaskStatus
  target: string
  description?: string
  source_path?: string
  model?: string
  phase: string
  progress: number
  createdAt: number
  startedAt?: number
  finishedAt?: number
  pid?: number
  exitCode?: number
  artifacts: Artifact[]
  error?: string
  dir: string
}

const tasks: Record<string, Task> = {}
const children = new Map<string, ChildProcess>()

function ensureDirs() {
  fs.mkdirSync(TASKS_DIR, { recursive: true })
}

function persist() {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify({ tasks }, null, 2))
  } catch (err) {
    console.error('[shannon-adapter] persist failed:', err)
  }
}

function load() {
  ensureDirs()
  if (fs.existsSync(STORE_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as { tasks?: Record<string, Task> }
      Object.assign(tasks, parsed.tasks ?? {})
    } catch (err) {
      console.error('[shannon-adapter] load failed:', err)
    }
  }
  // 进程已不在，之前运行中的任务标记失败；已取消的任务不再展示旧阶段
  for (const task of Object.values(tasks)) {
    if (task.status === 'running' || task.status === 'queued') {
      task.status = 'failed'
      task.phase = 'failed'
      task.error = 'adapter restarted before completion'
      task.finishedAt = Date.now()
    } else if (task.status === 'canceled') {
      task.phase = 'canceled'
    }
  }
  persist()
}

// Shannon 真实流水线：pre-recon → recon → exploitation → reporting
// 只认日志里的显式阶段标记，避免命令参数（如 report.md）误触发阶段跳变。
const PHASE_RANK: Record<string, { rank: number; from: number; to: number }> = {
  'pre-recon': { rank: 1, from: 8, to: 30 },
  recon: { rank: 2, from: 30, to: 55 },
  exploitation: { rank: 3, from: 55, to: 85 },
  reporting: { rank: 4, from: 85, to: 99 },
}

const PHASE_ALIASES: Record<string, string> = {
  'pre-recon': 'pre-recon',
  prerecon: 'pre-recon',
  recon: 'recon',
  exploitation: 'exploitation',
  exploit: 'exploitation',
  vuln: 'exploitation',
  reporting: 'reporting',
  report: 'reporting',
}

function normalizePhase(raw: string): string | undefined {
  return PHASE_ALIASES[raw.trim().toLowerCase()]
}

function updatePhase(task: Task, chunk: string) {
  let rank = PHASE_RANK[task.phase]?.rank ?? 0
  let label = task.phase
  let progress = task.progress

  for (const line of chunk.split(/\r?\n/)) {
    // `Phase: pre-recon | Agent: ... | Completed: 1/13`
    const declared = /Phase:\s*([a-z-]+)/i.exec(line)
    // `[AGENT] pre-recon: Starting` / `[pre-recon] ...` / `[pre-recon > entry point mapping] ...`
    const tagged =
      /\[AGENT\]\s*([a-z-]+):/i.exec(line) ?? /\]\s*\[([a-z-]+)(?:\s*>|\])/i.exec(line)
    const phase = normalizePhase(declared?.[1] ?? tagged?.[1] ?? '')
    if (!phase) continue
    const meta = PHASE_RANK[phase]
    if (!meta || meta.rank < rank) continue

    const completed = /Completed:\s*(\d+)\s*\/\s*(\d+)/i.exec(line)
    const within = completed
      ? Math.min(1, Number(completed[1]) / Math.max(1, Number(completed[2])))
      : 0
    const candidate = Math.min(meta.to - 1, Math.round(meta.from + (meta.to - meta.from) * within))
    if (meta.rank > rank || candidate > progress) {
      rank = meta.rank
      label = phase
      progress = Math.max(candidate, meta.from)
    }
  }

  if (label !== task.phase || progress > task.progress) {
    task.phase = label
    task.progress = Math.min(99, progress)
    persist()
  }
}

function artifactType(name: string): string {
  const ext = path.extname(name).toLowerCase()
  const map: Record<string, string> = {
    '.md': 'markdown',
    '.pdf': 'pdf',
    '.json': 'json',
    '.sarif': 'sarif',
    '.html': 'html',
    '.txt': 'text',
    '.png': 'image',
    '.zip': 'archive',
  }
  return map[ext] ?? 'file'
}

function collectArtifacts(task: Task) {
  const skip = new Set(['stdout.log', 'roe.json'])
  try {
    task.artifacts = fs
      .readdirSync(task.dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && !skip.has(entry.name))
      .map((entry) => {
        const stat = fs.statSync(path.join(task.dir, entry.name))
        return { name: entry.name, type: artifactType(entry.name), size: stat.size }
      })
  } catch {
    task.artifacts = []
  }
}

function spawnTask(task: Task) {
  const logPath = path.join(task.dir, 'stdout.log')
  const logStream = fs.createWriteStream(logPath, { flags: 'a' })
  const env = {
    ...process.env,
    TASK_ID: task.id,
    TARGET: task.target,
    SOURCE_PATH: task.source_path ?? '',
    MODEL: task.model ?? '',
    OUTPUT_DIR: task.dir,
    ROE_FILE: task.dir + '/roe.json',
  }
  task.status = 'running'
  task.startedAt = Date.now()
  task.phase = 'starting'
  task.progress = 5
  persist()

  const child = spawn('/bin/sh', ['-c', SHANNON_CMD], { cwd: task.dir, env })
  children.set(task.id, child)
  task.pid = child.pid
  persist()

  child.stdout?.on('data', (data: Buffer) => {
    logStream.write(data)
    updatePhase(task, data.toString())
  })
  child.stderr?.on('data', (data: Buffer) => logStream.write(data))

  child.on('error', (err) => {
    task.status = 'failed'
    task.error = err.message
    task.finishedAt = Date.now()
    children.delete(task.id)
    logStream.end()
    persist()
  })

  child.on('close', (code) => {
    children.delete(task.id)
    logStream.end()
    if (task.status === 'canceled') {
      task.finishedAt = task.finishedAt ?? Date.now()
    } else {
      task.exitCode = code ?? undefined
      task.status = code === 0 ? 'succeeded' : 'failed'
      task.progress = code === 0 ? 100 : task.progress
      task.phase = code === 0 ? 'done' : 'failed'
      task.finishedAt = Date.now()
      if (code !== 0) task.error = `shannon exited with code ${code}`
      collectArtifacts(task)
    }
    persist()
  })
}

function createTask(input: {
  target?: string
  description?: string
  roe?: unknown
  source_path?: string
  model?: string
}): Task {
  if (!input?.target) throw new Error('target is required')
  const id = 'task_' + crypto.randomUUID().slice(0, 8)
  const dir = path.join(TASKS_DIR, id)
  fs.mkdirSync(dir, { recursive: true })
  if (input.roe) {
    fs.writeFileSync(path.join(dir, 'roe.json'), JSON.stringify(input.roe, null, 2))
  }
  const task: Task = {
    id,
    status: 'queued',
    target: input.target,
    description: input.description,
    source_path: input.source_path,
    model: input.model,
    phase: 'queued',
    progress: 0,
    createdAt: Date.now(),
    artifacts: [],
    dir,
  }
  tasks[id] = task

  if (!SHANNON_CMD) {
    task.status = 'failed'
    task.error = 'shannon_not_configured: set SHANNON_CMD in the adapter launchd script'
    task.finishedAt = Date.now()
    persist()
    return task
  }
  spawnTask(task)
  return task
}

function summary(task: Task) {
  return {
    task_id: task.id,
    id: task.id,
    status: task.status,
    target: task.target,
    phase: task.phase,
    // 失败/取消的任务不再暴露中途的启发式百分比，避免误导
    progress:
      task.status === 'succeeded'
        ? 100
        : task.status === 'running'
          ? task.progress
          : 0,
    createdAt: task.createdAt,
    startedAt: task.startedAt,
    finishedAt: task.finishedAt,
    exitCode: task.exitCode,
    error: task.error,
    artifacts: task.artifacts,
    configured: Boolean(SHANNON_CMD),
  }
}

load()

const app = express()
app.use(express.json({ limit: '5mb' }))

app.get('/health', (_req, res) => {
  res.json({ ok: true, configured: Boolean(SHANNON_CMD), tasks: Object.keys(tasks).length })
})

app.post('/tasks', (req: Request, res: Response) => {
  try {
    const task = createTask(req.body ?? {})
    res.status(201).json(summary(task))
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) })
  }
})

app.get('/tasks', (_req, res) => {
  const list = Object.values(tasks)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(summary)
  res.json(list)
})

app.get('/tasks/:id', (req, res) => {
  const task = tasks[req.params.id]
  if (!task) return res.status(404).json({ error: 'task not found' })
  res.json(summary(task))
})

app.get('/tasks/:id/artifacts', (req, res) => {
  const task = tasks[req.params.id]
  if (!task) return res.status(404).json({ error: 'task not found' })
  res.json(task.artifacts)
})

app.get('/tasks/:id/log', (req, res) => {
  const task = tasks[req.params.id]
  if (!task) return res.status(404).json({ error: 'task not found' })
  const logPath = path.join(task.dir, 'stdout.log')
  if (!fs.existsSync(logPath)) return res.type('text/plain').send('')
  res.type('text/plain').send(fs.readFileSync(logPath, 'utf8'))
})

app.get('/tasks/:id/files/:name', (req, res) => {
  const task = tasks[req.params.id]
  if (!task) return res.status(404).json({ error: 'task not found' })
  const safe = path.basename(req.params.name)
  const filePath = path.join(task.dir, safe)
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'file not found' })
  res.download(filePath, safe)
})

app.post('/tasks/:id/cancel', (req, res) => {
  const task = tasks[req.params.id]
  if (!task) return res.status(404).json({ error: 'task not found' })
  const child = children.get(task.id)
  if (child) {
    child.kill('SIGTERM')
    setTimeout(() => {
      if (!children.has(task.id)) return
      try {
        child.kill('SIGKILL')
      } catch {
        // ignore
      }
    }, 5000)
  }
  task.status = 'canceled'
  task.phase = 'canceled'
  task.finishedAt = Date.now()
  task.error = 'canceled by request'
  persist()
  res.json(summary(task))
})

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[shannon-adapter] listening on :${PORT} (configured=${Boolean(SHANNON_CMD)})`)
})
