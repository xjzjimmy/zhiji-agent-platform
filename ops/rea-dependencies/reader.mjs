// Private, offline companion for one read-only operation. No TCP or Docker socket.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, copyFile, lstat, mkdtemp, readFile, rename, rm, unlink } from 'node:fs/promises'
import { createServer } from 'node:http'
import { promisify } from 'node:util'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const exec = promisify(execFile)
const releases = JSON.parse(await readFile(new URL('./releases.json', import.meta.url)))
const root = '/opt/reader'
const active = root + '/active'
const ipc = '/run/rea-deps'
const socket = ipc + '/reader.sock'
const jar = active + '/' + releases[0].file
const timeout = 120000
process.umask(0o077)

async function checksum(path) {
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(path)) digest.update(chunk)
  return digest.digest('hex')
}

async function verify(dir) {
  const { stdout } = await exec(dir + '/bin/java', ['--list-modules'], { timeout: 15000 })
  if (!stdout.includes('jdk.compiler@21.') ||
      await checksum(dir + '/' + releases[0].file) !== releases[0].sha256) {
    throw new Error('verification')
  }
}

async function source(release) {
  for (const base of ['/packages', ipc]) {
    const path = base + '/' + release.file
    const info = await lstat(path).catch(() => null)
    if (info?.isFile() && info.size === release.size && await checksum(path) === release.sha256) return path
  }
  return null
}

let ready = await verify(active).then(() => true, () => false)
let installation
async function install() {
  if (ready) return { status: 'ready' }
  const files = await Promise.all(releases.map(source))
  const missing = releases.filter((_, i) => !files[i]).map(r => r.file)
  if (missing.length) return { status: 'missing', missing }
  const dir = await mkdtemp(root + '/prepare-')
  try {
    for (const [i, release] of releases.entries()) {
      const target = dir + '/' + release.file
      await copyFile(files[i], target)
      if (await checksum(target) !== release.sha256) return { status: 'checksum_failed' }
    }
    const archive = dir + '/' + releases[1].file
    await exec('/bin/tar', ['-xzf', archive, '-C', dir, '--strip-components=1', '--no-same-owner'], { timeout: 90000 })
    await unlink(archive)
    await verify(dir)
    const previous = dir + '-previous'
    const hadPrevious = await rename(active, previous).then(() => true, e => {
      if (e.code !== 'ENOENT') throw e
      return false
    })
    try {
      await rename(dir, active)
    } catch (e) {
      if (hadPrevious) await rename(previous, active)
      throw e
    }
    ready = true
    if (hadPrevious) await rm(previous, { recursive: true, force: true })
    return { status: 'ready' }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function sample(name) {
  if (typeof name !== 'string' || !/^[\p{L}\p{N}_-][\p{L}\p{N} ._-]{0,170}\.apk$/iu.test(name)) return null
  const path = '/app/workspace/' + name
  const info = await lstat(path).catch(() => null)
  if (!info?.isFile() || info.nlink !== 1 || info.size > 512 * 1024 * 1024) return null
  await access(path, 4)
  return { path, sha256: await checksum(path) }
}

let busy = false
async function inspect(file) {
  if (busy) return { status: 'busy' }
  busy = true
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['/app/node_modules/rea-agents/scripts/rea.mjs', '--mcp'],
    env: {
      HOME: '/tmp', JAVA_HOME: active, PATH: active + '/bin:/usr/local/bin:/usr/bin:/bin',
      REA_JADX_MCP_JAR: jar, REA_JADX_HEAP_MIB: '1536', REA_JADX_ACTIVE_PROCESSOR_COUNT: '2',
    },
    stderr: 'ignore',
  })
  const client = new Client({ name: 'zhiji-apk-metadata', version: '1.0.0' })
  try {
    await client.connect(transport, { timeout: 15000 })
    const result = await client.callTool({
      name: 'inspect_android_package', arguments: { path: file.path, detail: 'summary' },
    }, undefined, { timeout })
    const value = result.structuredContent ?? JSON.parse(result.content[0].text)
    if (result.isError || value.error) {
      const error = value.error || {}
      console.warn('metadata failed', error.code, error.category, error.details?.diagnostics?.failure_code)
      return { status: 'read_failed', code: error.code }
    }
    const evidence = value.result ?? value
    if (evidence.normalized_result?.artifact?.sha256 !== file.sha256) return { status: 'file_changed' }
    const report = evidence.normalized_result.summary
    if (!report) return { status: 'summary_unavailable' }
    const summary = {
      package_name: report.package_name, version_name: report.version_name, version_code: report.version_code,
      min_sdk: report.min_sdk, target_sdk: report.target_sdk, permission_count: report.permissions?.length,
      class_count: report.class_count, resource_count: report.resource_count,
      manifest_status: report.manifest?.status, signature_verification: report.signature_verification,
    }
    if (JSON.stringify(summary).length > 8192) return { status: 'summary_unavailable' }
    return { status: 'completed', sha256: file.sha256, summary }
  } finally {
    await client.close().catch(() => undefined)
    busy = false
  }
}

async function handle(req) {
  if (req.method === 'GET' && req.url === '/health') return { status: ready ? 'ready' : 'pending' }
  if (req.method !== 'POST') return { status: 'invalid' }
  if (req.url === '/install') {
    installation ??= install().finally(() => { installation = undefined })
    return installation
  }
  if (!['/check', '/metadata'].includes(req.url)) return { status: 'invalid' }
  let raw = ''
  for await (const chunk of req) {
    raw += chunk.toString('utf8')
    if (raw.length > 2048) return { status: 'invalid' }
  }
  const { name, sha256 } = JSON.parse(raw)
  const file = await sample(name)
  if (!file) return { status: 'not_found' }
  if (sha256 && sha256 !== file.sha256) return { status: 'file_changed' }
  if (!ready || req.url === '/check') return { status: ready ? 'ready' : 'pending', sha256: file.sha256 }
  return inspect(file)
}

await unlink(socket).catch(e => { if (e.code !== 'ENOENT') throw e })
const server = createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json')
  try {
    res.end(JSON.stringify(await handle(req)))
  } catch (e) {
    console.error('reader operation failed', e.name, e.code ?? 'internal')
    res.end(JSON.stringify({ status: 'failed' }))
  }
})
server.listen(socket)
