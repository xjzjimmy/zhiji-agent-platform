'use client'

import { Button } from '@langgenius/dify-ui/button'
import { Checkbox } from '@langgenius/dify-ui/checkbox'
import { CheckboxGroup } from '@langgenius/dify-ui/checkbox-group'
import { cn } from '@langgenius/dify-ui/cn'
import { Field, FieldItem, FieldLabel } from '@langgenius/dify-ui/field'
import { Fieldset, FieldsetLegend } from '@langgenius/dify-ui/fieldset'
import { Input } from '@langgenius/dify-ui/input'
import { StatusDot } from '@langgenius/dify-ui/status-dot'
import Cookies from 'js-cookie'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { API_PREFIX, CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from '@/config'
import UrlImportAllowlist from './url-import-allowlist'

type AssetEndpoints = {
  mcp: string
  sse: string
  rest_tasks?: string
}
type Asset = {
  id: string
  kind: 'tool' | 'agent'
  name: string
  description: string
  health: {
    connected?: boolean
    tools?: number
    mode?: string
    error?: string | null
  }
  toolCount: number
  endpoints: AssetEndpoints
}
type GatewayKey = {
  id: string
  name: string
  prefix: string
  scopes: string[]
  maxCallsPerDay?: number
  maxConcurrent?: number
  revoked: boolean
  createdAt: number
}
type AssetSummary = Pick<Asset, 'id' | 'kind' | 'name' | 'description'>
type GatewayState = 'checking' | 'connected' | 'unreachable'

const assetKindLabels = { tool: '工具', agent: '智能体' }

const connectionStyles = {
  checking: { dot: 'normal', color: 'text-text-secondary' },
  connected: { dot: 'success', color: 'text-text-success' },
  disconnected: { dot: 'warning', color: 'text-text-warning' },
  unknown: { dot: 'disabled', color: 'text-text-secondary' },
} as const

function csrf(): string {
  try {
    return Cookies.get(CSRF_COOKIE_NAME()) ?? ''
  } catch {
    return ''
  }
}
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  // oxlint-disable-next-line eslint/no-restricted-globals -- These existing gateway routes have no generated Console operations.
  const res = await fetch(API_PREFIX + path, {
    credentials: 'include',
    ...init,
    headers: { 'Content-Type': 'application/json', [CSRF_HEADER_NAME]: csrf() },
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as T
}

function AssetCard({
  asset,
  origin,
  gatewayState,
}: {
  asset: Asset | AssetSummary
  origin: string
  gatewayState: GatewayState
}) {
  const { t } = useTranslation(['tools'])
  const titleId = useId()
  const details = 'health' in asset ? asset : null
  const connection = details?.health.connected
  const reportedStatus =
    connection === true ? 'connected' : connection === false ? 'disconnected' : 'unknown'
  const status =
    gatewayState === 'connected'
      ? reportedStatus
      : gatewayState === 'checking'
        ? 'checking'
        : 'unknown'
  const labels = {
    checking: t(($) => $['platform.gateway.checking']),
    connected: t(($) => $['platform.gateway.connected']),
    disconnected: t(($) => $['platform.gateway.disconnected']),
    unknown: t(($) => $['platform.gateway.unknown']),
  }
  const statusStyle = connectionStyles[status]

  return (
    <article
      aria-labelledby={titleId}
      className="min-w-0 rounded-2xl border border-divider-subtle bg-components-panel-bg p-5 shadow-[0_8px_28px_rgba(23,28,24,0.035)]"
    >
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-background-section-burn text-text-secondary">
          {asset.kind === 'tool' ? (
            <span aria-hidden className="i-ri-tools-line size-4" />
          ) : (
            <span aria-hidden className="i-ri-robot-2-line size-4" />
          )}
        </span>
        <h3
          id={titleId}
          className="min-w-0 flex-1 text-sm font-semibold wrap-break-word text-text-primary"
        >
          {asset.name}
        </h3>
        <span className="shrink-0 rounded-full border border-divider-subtle bg-background-section-burn px-2 py-0.5 text-xs font-medium text-text-secondary">
          {assetKindLabels[asset.kind]}
        </span>
      </div>
      <p className="mt-3 text-sm text-text-secondary">{asset.description}</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-text-tertiary">
        <span className={cn('inline-flex items-center gap-1.5 font-medium', statusStyle.color)}>
          <StatusDot size="small" status={statusStyle.dot} />
          {labels[status]}
        </span>
        {gatewayState === 'unreachable' && reportedStatus !== 'unknown' && (
          <span>
            {t(($) => $['platform.gateway.lastReported'], { status: labels[reportedStatus] })}
          </span>
        )}
        {asset.kind === 'agent' && details?.health.mode && (
          <span>{t(($) => $['platform.gateway.agentMode'], { mode: details.health.mode })}</span>
        )}
        {details?.health.tools !== undefined && (
          <span>
            {t(($) => $['platform.gateway.upstreamTools'], { total: details.health.tools })}
          </span>
        )}
        {details && (
          <span>{t(($) => $['platform.gateway.exposedTools'], { total: details.toolCount })}</span>
        )}
      </div>
      {details ? (
        <pre className="mt-3 overflow-auto rounded-xl border border-divider-subtle bg-background-section-burn p-3 text-xs leading-relaxed text-text-secondary">{`MCP:  http://${origin}:18100${details.endpoints.mcp}
SSE:  http://${origin}:18100${details.endpoints.sse}${details.endpoints.rest_tasks ? `\nREST: http://${origin}:18100${details.endpoints.rest_tasks}` : ''}`}</pre>
      ) : (
        <p className="mt-3 text-xs text-text-tertiary">
          {t(($) => $['platform.gateway.endpointsUnavailable'])}
        </p>
      )}
    </article>
  )
}

export default function PlatformGatewayPage() {
  const { t } = useTranslation(['common', 'deployments', 'tools', 'accountSettings'])
  const refreshLabelId = useId()
  const keyNameId = useId()
  const requestRef = useRef<AbortController | null>(null)
  const [catalog, setCatalog] = useState<{ assets: Asset[]; origin: string } | null>(null)
  const [keys, setKeys] = useState<GatewayKey[] | null>(null)
  const [statusUnavailable, setStatusUnavailable] = useState(false)
  const [keysUnavailable, setKeysUnavailable] = useState(false)
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<string[]>(['rea'])
  const [newKey, setNewKey] = useState('')
  const [keyActionError, setKeyActionError] = useState<'issue' | 'revoke' | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    requestRef.current?.abort()
    const request = new AbortController()
    requestRef.current = request
    const { signal } = request
    const timeout = setTimeout(() => request.abort(), 25_000)
    setLoading(true)
    await Promise.all([
      api<{ assets: Asset[] }>('/platform/gateway/status', { signal })
        .then((data) => {
          if (requestRef.current !== request) return
          if (!Array.isArray(data?.assets)) {
            setStatusUnavailable(true)
            return
          }
          const assetIds = new Set(data.assets.map((asset) => asset.id))
          setScopes((prev) => prev.filter((id) => assetIds.has(id)))
          setCatalog({ assets: data.assets, origin: window.location.hostname || '127.0.0.1' })
          setStatusUnavailable(false)
        })
        .catch(() => {
          if (requestRef.current === request) setStatusUnavailable(true)
        }),
      api<{ keys: GatewayKey[] }>('/platform/gateway/keys', { signal })
        .then((data) => {
          if (requestRef.current !== request) return
          if (!Array.isArray(data?.keys)) {
            setKeysUnavailable(true)
            return
          }
          setKeys(data.keys)
          setKeysUnavailable(false)
        })
        .catch(() => {
          if (requestRef.current === request) setKeysUnavailable(true)
        }),
    ])
    clearTimeout(timeout)
    if (requestRef.current !== request) return
    requestRef.current = null
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
    const timer = setInterval(() => {
      if (!requestRef.current) void load()
    }, 30000)
    return () => {
      clearInterval(timer)
      requestRef.current?.abort()
      requestRef.current = null
    }
  }, [load])

  const canManageKeys = keys !== null && !keysUnavailable
  const canIssueKey = canManageKeys && catalog !== null && !statusUnavailable && scopes.length > 0
  const loadFailed = t(($) => $['common.loadFailed'], { ns: 'deployments' })
  const actionFailed = t(($) => $['api.actionFailed'], { ns: 'common' })
  const loadingLabel = t(($) => $.loading, { ns: 'common' })

  async function createKey() {
    if (!canIssueKey || !name.trim()) return
    setKeyActionError(null)
    try {
      const res = await api<{ key: string }>('/platform/gateway/keys', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), scopes }),
      })
      setNewKey(res.key)
      setName('')
      await load()
    } catch {
      setKeyActionError('issue')
    }
  }

  async function revoke(id: string) {
    if (!canManageKeys) return
    setKeyActionError(null)
    try {
      await api(`/platform/gateway/keys/${id}`, { method: 'DELETE' })
      await load()
    } catch {
      setKeyActionError('revoke')
    }
  }

  const gatewayState: GatewayState = statusUnavailable
    ? 'unreachable'
    : catalog
      ? 'connected'
      : 'checking'
  const gatewayLabels = {
    checking: t(($) => $['platform.gateway.checking'], { ns: 'tools' }),
    connected: t(($) => $['platform.gateway.connected'], { ns: 'tools' }),
    unreachable: t(($) => $['platform.gateway.unreachable'], { ns: 'tools' }),
  }
  const gatewayStyle =
    connectionStyles[gatewayState === 'unreachable' ? 'disconnected' : gatewayState]
  const displayedAssets: (Asset | AssetSummary)[] = catalog?.assets ?? [
    {
      id: 'shannon',
      kind: 'agent',
      name: 'Shannon AI',
      description: t(($) => $['platform.asset.shannon'], { ns: 'tools' }),
    },
    {
      id: 'rea',
      kind: 'tool',
      name: 'REA (Reverse Engineer Anything)',
      description: t(($) => $['platform.asset.rea'], { ns: 'tools' }),
    },
  ]
  const origin = catalog?.origin ?? '127.0.0.1'
  const toolAssets = displayedAssets.filter((a) => a.kind === 'tool')
  const agentAssets = displayedAssets.filter((a) => a.kind === 'agent')
  const scopeAssets = catalog ? [...agentAssets, ...toolAssets] : []

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-384 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3.5">
            <span className="platform-page-icon">
              <span aria-hidden className="i-ri-plug-line size-5" />
            </span>
            <div className="min-w-0">
              <h1 className="text-[26px] leading-8 font-semibold tracking-[-0.035em] text-text-primary">
                接入与凭据
              </h1>
              <p className="mt-1 max-w-3xl text-sm leading-6 text-text-tertiary">
                平台即 MCP Server：工具（如 REA）与智能体（如 Shannon）分开管理、分端点暴露；外部
                Harness 凭 API Key 接入，统一鉴权 / 审计 / 配额。任务与调用审计请前往「任务中心」。
              </p>
            </div>
          </div>
          <Button
            variant="secondary"
            size="large"
            className="h-9.5 shrink-0 rounded-xl"
            onClick={() => void load()}
            loading={loading}
            aria-labelledby={refreshLabelId}
          >
            {!loading && <span aria-hidden className="i-ri-refresh-line size-4" />}
            <span id={refreshLabelId}>{loading ? '刷新中…' : '刷新'}</span>
          </Button>
        </div>

        <div
          role="status"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-divider-subtle bg-background-section-burn px-4 py-3 text-sm"
        >
          <span className="font-medium text-text-primary">
            {t(($) => $['platform.gateway.title'], { ns: 'tools' })}
          </span>
          <span className={cn('inline-flex items-center gap-1.5', gatewayStyle.color)}>
            <StatusDot size="small" status={gatewayStyle.dot} />
            {gatewayLabels[gatewayState]}
          </span>
        </div>

        <section aria-labelledby="gateway-agents-heading">
          <h2
            id="gateway-agents-heading"
            className="mb-3 flex items-center gap-2 text-base font-semibold text-text-primary"
          >
            <span aria-hidden className="i-ri-robot-2-line size-4 text-text-tertiary" />
            智能体（Agent）
          </h2>
          {agentAssets.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-divider-regular bg-components-panel-bg px-4 py-8 text-center text-sm text-text-tertiary">
              暂无
            </div>
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {agentAssets.map((asset) => (
                <AssetCard
                  key={asset.id}
                  asset={asset}
                  origin={origin}
                  gatewayState={gatewayState}
                />
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="gateway-tools-heading">
          <h2
            id="gateway-tools-heading"
            className="mb-3 flex items-center gap-2 text-base font-semibold text-text-primary"
          >
            <span aria-hidden className="i-ri-tools-line size-4 text-text-tertiary" />
            工具集（Tools）
          </h2>
          {toolAssets.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-divider-regular bg-components-panel-bg px-4 py-8 text-center text-sm text-text-tertiary">
              暂无
            </div>
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {toolAssets.map((asset) => (
                <AssetCard
                  key={asset.id}
                  asset={asset}
                  origin={origin}
                  gatewayState={gatewayState}
                />
              ))}
            </div>
          )}
        </section>

        <UrlImportAllowlist />

        <section
          className="rounded-2xl border border-divider-subtle bg-components-panel-bg p-5 shadow-[0_8px_28px_rgba(23,28,24,0.035)] sm:p-6"
          aria-labelledby="gateway-issue-heading"
        >
          <h2
            id="gateway-issue-heading"
            className="mb-4 flex items-center gap-2 text-base font-semibold text-text-primary"
          >
            <span aria-hidden className="i-ri-key-2-line size-4 text-text-tertiary" />
            签发 API Key
          </h2>
          <form
            className="flex flex-wrap items-start gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              void createKey()
            }}
          >
            <label
              htmlFor={keyNameId}
              className="flex min-w-0 grow flex-col gap-1.5 text-sm font-medium text-text-secondary sm:max-w-72"
            >
              名称
              <Input
                id={keyNameId}
                className="h-9.5 rounded-xl"
                placeholder="名称，如 claude-code"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <Field name="scopes" className="grow basis-80">
              <Fieldset
                render={
                  <CheckboxGroup
                    value={scopes}
                    onValueChange={setScopes}
                    disabled={statusUnavailable}
                  />
                }
              >
                <FieldsetLegend className="mb-1.5 py-0 leading-5">
                  {t(($) => $['personalAccessToken.scopeTitle'], { ns: 'accountSettings' })}
                </FieldsetLegend>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:min-h-9.5">
                  {scopeAssets.map((asset) => (
                    <FieldItem key={asset.id}>
                      <FieldLabel className="flex cursor-pointer items-center gap-2">
                        <Checkbox value={asset.id} />
                        <span className="wrap-anywhere">
                          {asset.name}（{assetKindLabels[asset.kind]}）
                        </span>
                      </FieldLabel>
                    </FieldItem>
                  ))}
                  {scopeAssets.length === 0 && (
                    <span className="text-sm text-text-tertiary">
                      {gatewayState === 'connected'
                        ? t(($) => $.noData, { ns: 'common' })
                        : gatewayLabels[gatewayState]}
                    </span>
                  )}
                </div>
              </Fieldset>
            </Field>
            <Button
              type="submit"
              variant="primary"
              size="large"
              className="h-9.5 self-end rounded-xl"
              disabled={!canIssueKey}
            >
              <span aria-hidden className="i-ri-add-line size-4 text-[#c8f36a]" />
              签发
            </Button>
          </form>
          {keyActionError === 'issue' && (
            <p role="alert" className="mt-3 text-sm text-text-destructive">
              {actionFailed}
            </p>
          )}
          {newKey ? (
            <div className="mt-4 rounded-xl border border-divider-subtle bg-background-section-burn p-3 text-sm text-text-secondary">
              <div className="font-medium text-text-warning">
                新 Key（仅显示一次，请立即保存）：
              </div>
              <code className="mt-1 block break-all">{newKey}</code>
            </div>
          ) : null}
        </section>

        <section
          className="overflow-hidden rounded-2xl border border-divider-subtle bg-components-panel-bg shadow-[0_8px_28px_rgba(23,28,24,0.035)]"
          aria-labelledby="gateway-keys-heading"
        >
          <h2
            id="gateway-keys-heading"
            className="px-5 py-4 text-base font-semibold text-text-primary sm:px-6"
          >
            已签发 Key
          </h2>
          {(keysUnavailable || keyActionError === 'revoke') && (
            <p role="status" className="px-5 pb-4 text-sm text-text-secondary sm:px-6">
              {keysUnavailable ? loadFailed : actionFailed}
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-144 text-start text-xs">
              <thead className="border-y border-divider-subtle bg-background-section-burn text-text-tertiary">
                <tr>
                  <th className="px-4 py-3 ps-5 font-medium sm:ps-6" scope="col">
                    名称
                  </th>
                  <th className="px-4 py-3 font-medium" scope="col">
                    前缀
                  </th>
                  <th className="px-4 py-3 font-medium" scope="col">
                    资产权限
                  </th>
                  <th className="px-4 py-3 font-medium" scope="col">
                    配额
                  </th>
                  <th className="px-4 py-3 font-medium" scope="col">
                    状态
                  </th>
                  <th className="px-4 py-3 pe-5 font-medium sm:pe-6" scope="col">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider-subtle text-text-secondary">
                {!keys?.length ? (
                  <tr>
                    <td className="px-4 py-10 text-center text-sm text-text-tertiary" colSpan={6}>
                      {keysUnavailable ? '—' : keys === null ? loadingLabel : '暂无'}
                    </td>
                  </tr>
                ) : (
                  keys.map((k) => (
                    <tr key={k.id} className="hover:bg-state-base-hover">
                      <td className="px-4 py-3 ps-5 font-medium break-all text-text-primary sm:ps-6">
                        {k.name}
                      </td>
                      <td className="px-4 py-3 font-mono">{k.prefix}…</td>
                      <td className="px-4 py-3">{k.scopes.join(', ')}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {k.maxCallsPerDay ? `${k.maxCallsPerDay}/天` : '不限'} ·{' '}
                        {k.maxConcurrent ?? '不限'}并发
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={k.revoked ? 'text-text-tertiary' : 'text-text-success'}>
                          {k.revoked ? '已吊销' : '有效'}
                        </span>
                      </td>
                      <td className="px-4 py-3 pe-5 sm:pe-6">
                        {k.revoked ? null : (
                          <Button
                            variant="ghost"
                            tone="destructive"
                            size="small"
                            disabled={!canManageKeys}
                            onClick={() => void revoke(k.id)}
                          >
                            吊销
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  )
}
