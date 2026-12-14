import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const port = 18300
const model = process.env.OPENCODE_REVIEW_MODEL || 'yian/Yian'
const timeout = 80_000
const maxBody = 128 * 1024
const maxConcurrentReviews = 2
const fields = new Set(['code', 'language', 'question'])
const prompt = 'Review the code in the attached submission. Address its review question when provided.'

class ReviewError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function json(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}

async function readSubmission(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ReviewError(415, 'application/json required')
  }
  let size = 0
  const chunks = []
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > maxBody) throw new ReviewError(413, 'review request is too large')
    chunks.push(chunk)
  }
  let value
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new ReviewError(400, 'invalid JSON')
  }
  const { code, language, question } = value ?? {}
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !fields.has(key))
    || typeof code !== 'string' || !code.trim() || code.length > 16_000
    || (language !== undefined && (typeof language !== 'string' || language.length > 80))
    || (question !== undefined && (typeof question !== 'string' || question.length > 2_000))) {
    throw new ReviewError(400, 'expected code and optional language and question within length limits')
  }
  return { code, language, question }
}

function runOpenCode(directory, submission, signal) {
  const args = ['run', prompt, '--standalone', '--format', 'json', '--agent', 'zhiji-review', '--model', model,
    '--file', submission]
  return new Promise((resolve, reject) => {
    const child = execFile('/usr/local/bin/opencode', args, {
      cwd: directory,
      env: {
        HOME: directory,
        XDG_CACHE_HOME: join(directory, 'cache'),
        XDG_CONFIG_HOME: join(directory, 'config'),
        XDG_DATA_HOME: join(directory, 'data'),
        XDG_STATE_HOME: join(directory, 'state'),
        PATH: process.env.PATH,
        OPENCODE_DISABLE_MODELS_FETCH: '1',
        OPENCODE_MODELS_PATH: '/etc/opencode/model-catalog.json',
        ZHIJI_OPENCODE_YIAN_API_KEY: process.env.ZHIJI_OPENCODE_YIAN_API_KEY || '',
        ZHIJI_OPENCODE_YIAN_BASE_URL: process.env.ZHIJI_OPENCODE_YIAN_BASE_URL || '',
        ZHIJI_OPENCODE_YIAN_MODEL_ID: process.env.ZHIJI_OPENCODE_YIAN_MODEL_ID || '',
      },
      timeout,
      maxBuffer: 512 * 1024,
      killSignal: 'SIGKILL',
      signal,
    }, (error, stdout) => {
      if (error) {
        const events = [...stdout.matchAll(/^\{"type":"(step_start|step_finish|text|tool_use|retry|error)"/gm)]
          .map((event) => event[1])
        console.error('[opencode-management] review failed', {
          timedOut: error.killed,
          exitCode: typeof error.code === 'number' ? error.code : undefined,
          events: [...new Set(events)].slice(-8),
        })
        reject(new ReviewError(error.killed ? 504 : 502,
          error.killed ? 'OpenCode review timed out' : 'OpenCode review failed'))
        return
      }
      resolve(stdout)
    })
    child.stdin.end()
  })
}

function readReview(output) {
  let text = ''
  let sessionId
  for (const line of output.split('\n')) {
    if (!line.trim()) continue
    const event = JSON.parse(line)
    if (event.type === 'error' || (event.type === 'tool_use' && event.part?.state?.status === 'completed')) {
      throw new ReviewError(502, 'OpenCode review failed')
    }
    if (event.type !== 'text' || typeof event.part?.text !== 'string') continue
    text += event.part.text
    sessionId = event.sessionID ?? sessionId
  }
  if (!text.trim()) throw new ReviewError(502, 'OpenCode returned no review text')
  return { text: text.trim(), model, session_id: sessionId }
}

let activeReviews = 0
const server = createServer({ headersTimeout: 10_000, requestTimeout: 15_000 }, async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') return json(res, 200, { ok: true })
  if (req.method !== 'POST' || req.url !== '/review') return json(res, 404, { error: 'not found' })
  if (activeReviews >= maxConcurrentReviews) return json(res, 503, { error: 'OpenCode review busy' })

  activeReviews++
  const controller = new AbortController()
  res.once('close', () => controller.abort())
  let directory
  try {
    const value = await readSubmission(req)
    directory = await mkdtemp(join(tmpdir(), 'opencode-review-'))
    const submission = join(directory, 'submission.json')
    await writeFile(submission, JSON.stringify(value), { mode: 0o600 })
    const review = readReview(await runOpenCode(directory, submission, controller.signal))
    return json(res, 200, review)
  } catch (error) {
    if (!res.destroyed) {
      req.resume()
      const status = error instanceof ReviewError ? error.status : 502
      const message = error instanceof ReviewError ? error.message : 'OpenCode review failed'
      return json(res, status, { error: message })
    }
  } finally {
    try {
      if (directory) await rm(directory, { recursive: true, force: true })
    } catch (error) {
      console.error('[opencode-management] temporary directory cleanup failed:', error.code)
    } finally {
      activeReviews--
    }
  }
})

server.listen(port, '0.0.0.0', () => {
  console.log(`[opencode-management] listening on :${port}`)
})
