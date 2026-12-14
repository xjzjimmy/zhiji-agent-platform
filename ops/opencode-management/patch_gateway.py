import argparse
import re
from pathlib import Path


def replace_once(source, original, replacement):
    if source.count(replacement) == 1:
        return source
    if source.count(original) != 1:
        raise ValueError(f"Unexpected gateway source near {original.splitlines()[0]}")
    return source.replace(original, replacement, 1)


def patch_assets(source):
    # Older builds added the workbench provider to the public asset registry.
    legacy = """  {
    id: 'opencode',
    kind: 'agent',
    name: 'OpenCode',
    description: '审查用户提供的代码片段并解释问题、给出修复建议',
  },
"""
    source = source.replace(legacy, "")
    if "'opencode'" in source or '"opencode"' in source:
        raise ValueError("Unexpected OpenCode asset registration")
    return source


def patch_catalog(source):
    source = source.replace(
        "return [...reaTools(), ...shannonTools(), OPENCODE_TOOL]",
        "return [...reaTools(), ...shannonTools()]",
    )
    source = replace_once(
        source,
        "export function allTools(): ExposedTool[] {\n  return [...reaTools(), ...shannonTools()]\n}",
        """const OPENCODE_TOOL: ExposedTool = {
  name: 'opencode_review_code',
  asset: 'opencode',
  description: '审查提供的代码片段，解释其行为，指出正确性或维护问题并给出修复建议。',
  inputSchema: {
    type: 'object',
    properties: {
      code: { type: 'string', description: '要审查的代码片段原文' },
      language: { type: 'string', description: '代码的编程语言' },
      question: { type: 'string', description: '对这段代码的具体问题' },
    },
    required: ['code'],
    additionalProperties: false,
  },
}

export function allTools(): ExposedTool[] {
  return [...reaTools(), ...shannonTools()]
}""",
    )
    source = replace_once(
        source,
        "export function toolsForAssets(assets?: string[]): ExposedTool[] {\n",
        "export function toolsForAssets(assets?: string[]): ExposedTool[] {\n"
        "  if (assets?.length === 1 && assets[0] === OPENCODE_TOOL.asset) return [OPENCODE_TOOL]\n",
    )
    return replace_once(
        source,
        "  if (SHANNON_TOOLS.some(tool => tool.name === name)) return 'shannon'\n",
        "  if (SHANNON_TOOLS.some(tool => tool.name === name)) return 'shannon'\n"
        "  if (name === OPENCODE_TOOL.name) return OPENCODE_TOOL.asset\n",
    )


def patch_config(source):
    return replace_once(
        source,
        "  shannonAdapterUrl: process.env.SHANNON_ADAPTER_URL ?? '',\n",
        "  shannonAdapterUrl: process.env.SHANNON_ADAPTER_URL ?? '',\n"
        "  opencodeReviewUrl: process.env.OPENCODE_REVIEW_URL ?? 'http://opencode-review:18300/review',\n",
    )


def patch_mcp(source):
    source = replace_once(
        source,
        "import { addAudit } from './store.js'\n",
        "import { addAudit } from './store.js'\nimport { config } from './config.js'\n",
    )
    return replace_once(
        source,
        "    } else if (name === 'shannon_create_task') {\n",
        """    } else if (name === 'opencode_review_code') {
      const { code, language, question } = args
      if (typeof code !== 'string' || !code.trim()) throw new Error('code is required')
      if (language !== undefined && typeof language !== 'string') throw new Error('language must be a string')
      if (question !== undefined && typeof question !== 'string') throw new Error('question must be a string')
      const response = await fetch(config.opencodeReviewUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, language, question }),
        redirect: 'error',
        signal: AbortSignal.timeout(115_000),
      })
      if (!response.ok) throw new Error(`OpenCode review failed (HTTP ${response.status})`)
      const review = await response.json() as { text?: unknown; model?: unknown; session_id?: unknown } | null
      if (typeof review?.text !== 'string' || !review.text.trim() || typeof review.model !== 'string') {
        throw new Error('Invalid OpenCode review response')
      }
      result = { text: review.text, model: review.model,
        ...(typeof review.session_id === 'string' ? { session_id: review.session_id } : {}) }
    } else if (name === 'shannon_create_task') {
""",
    )


def patch_auth(source):
    source = replace_once(
        source,
        "export interface AuthKey {\n",
        "export interface AuthKey {\n  openCodeWorkbench?: boolean\n",
    )
    return replace_once(
        source,
        "export function scopeAllows(key: AuthKey, asset: string): boolean {\n",
        "export function scopeAllows(key: AuthKey, asset: string): boolean {\n"
        "  if (asset === 'opencode') return key.openCodeWorkbench === true\n",
    )


def patch_index(source):
    source = replace_once(
        source,
        "function assetGuard(kind: 'tool' | 'agent') {",
        "function assetGuard(kind: 'tool' | 'agent', id?: string) {",
    )
    source = replace_once(
        source,
        "    if (!asset || asset.kind !== kind) {",
        "    if (!asset || asset.kind !== kind || (id && asset.id !== id)) {",
    )
    source, count = re.subn(
        r"(app\.(?:get|post)\('/v1/agents/:asset/tasks[^']*', auth, )assetGuard\('agent'\)",
        r"\1assetGuard('agent', 'shannon')",
        source,
    )
    if count not in (0, 5) or source.count("assetGuard('agent', 'shannon')") != 5:
        raise ValueError("Unexpected gateway task route definitions")
    source = replace_once(
        source,
        "\n      rest_tasks: `/v1/agents/${asset.id}/tasks`,\n",
        "\n      ...(asset.id === 'shannon' ? { rest_tasks: `/v1/agents/${asset.id}/tasks` } : {}),\n",
    )
    source = replace_once(
        source,
        "        : { mcp: `/agents/${asset.id}/mcp`, sse: `/agents/${asset.id}/sse`, rest_tasks: `/v1/agents/${asset.id}/tasks` }",
        """        : {
            mcp: `/agents/${asset.id}/mcp`,
            sse: `/agents/${asset.id}/sse`,
            ...(asset.id === 'shannon' ? { rest_tasks: `/v1/agents/${asset.id}/tasks` } : {}),
          }""",
    )
    source = source.replace(
        "        : asset.id === 'opencode'\n          ? { mode: 'review' }\n"
        "          : { mode: config.shannonAdapterUrl ? 'adapter' : 'simulated' }",
        "        : { mode: config.shannonAdapterUrl ? 'adapter' : 'simulated' }",
    )
    source = replace_once(
        source,
        "app.post('/mcp', auth, streamableHandler())",
        r"""// OpenCode is private to the workspace provider. It has no public asset or SSE endpoint.
function isOpenCodeBinding(name: string, scopes: string[]) {
  return /^zhiji-management\/[0-9a-f-]+\/opencode$/.test(name)
    && scopes.length === 1 && scopes[0] === 'opencode'
}

app.post('/agents/opencode/mcp', auth, (req, res) => {
  const key = (req as AuthedRequest).mcpKey!
  if (!isOpenCodeBinding(key.name, key.scopes)) return res.sendStatus(404)
  key.openCodeWorkbench = true
  return streamableHandler(['opencode'])(req, res)
})

app.post('/mcp', auth, streamableHandler())""",
    )
    source = replace_once(
        source,
        "function assetsView() {",
        """// Only the admin-authenticated registration script uses this header.
// The public reverse proxy removes it and the console never forwards it.
function isOpenCodeRegistration(req: Request) {
  return req.get('X-OpenCode-Registration') === '1'
}

function publicKeys() {
  return listKeys().filter((key) => key.scopes.some((scope) => scope !== 'opencode'))
}

function assetsView() {""",
    )
    source = replace_once(source, "    keys: listKeys().length,", "    keys: publicKeys().length,")
    source = replace_once(
        source,
        """app.get('/admin/keys', admin, (_req, res) => {
  res.json({
    keys: listKeys().map((k) => ({""",
        """app.get('/admin/keys', admin, (req, res) => {
  const registration = isOpenCodeRegistration(req)
  const keys = registration
    ? listKeys().filter((key) => isOpenCodeBinding(key.name, key.scopes))
    : publicKeys()
  res.json({
    keys: keys.map((k) => ({""",
    )
    source = replace_once(
        source,
        "      scopes: k.scopes,",
        "      scopes: registration ? k.scopes : k.scopes.filter((scope) => scope !== 'opencode'),",
    )
    source = replace_once(
        source,
        "  if (body.scopes !== undefined && (",
        """  if (isOpenCodeRegistration(req)) {
    if (typeof body.name !== 'string' || !Array.isArray(body.scopes) || !isOpenCodeBinding(body.name, body.scopes)) {
      return res.status(400).json({ error: 'invalid workspace binding' })
    }
  } else if (body.scopes !== undefined && (""",
    )
    return replace_once(
        source,
        "  const key = revokeKey(req.params.id)",
        """  const existing = listKeys().find((k) => k.id === req.params.id)
  if (existing && isOpenCodeBinding(existing.name, existing.scopes) !== isOpenCodeRegistration(req)) {
    return res.sendStatus(404)
  }
  const key = revokeKey(req.params.id)""",
    )


def main():
    parser = argparse.ArgumentParser(description="Keep OpenCode private to the management workbench")
    parser.add_argument("gateway_root", type=Path)
    args = parser.parse_args()
    patchers = {
        "assets.ts": patch_assets,
        "auth.ts": patch_auth,
        "catalog.ts": patch_catalog,
        "config.ts": patch_config,
        "index.ts": patch_index,
        "mcp.ts": patch_mcp,
    }
    updated = {}
    for filename, patch in patchers.items():
        source_path = args.gateway_root / "src" / filename
        source = source_path.read_text(encoding="utf-8")
        replacement = patch(source)
        if replacement != source:
            updated[source_path] = replacement
    for source_path, replacement in updated.items():
        with source_path.open("w", encoding="utf-8", newline="\n") as output:
            output.write(replacement)
        print(f"Updated {source_path.name}")


if __name__ == "__main__":
    main()
