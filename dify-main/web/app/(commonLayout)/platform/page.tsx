"use client";

import { useCallback, useEffect, useState } from "react";
import Cookies from "js-cookie";
import { API_PREFIX, CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from "@/config";

interface AssetEndpoints {
  mcp: string;
  sse: string;
  rest_tasks?: string;
}
interface Asset {
  id: string;
  kind: "tool" | "agent";
  name: string;
  description: string;
  health: {
    connected?: boolean;
    tools?: number;
    mode?: string;
    error?: string | null;
  };
  toolCount: number;
  endpoints: AssetEndpoints;
}
interface GatewayKey {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  maxCallsPerDay?: number;
  maxConcurrent?: number;
  revoked: boolean;
  createdAt: number;
}
interface Status {
  assets: Asset[];
  exposed: number;
  keys: number;
}

function csrf(): string {
  try {
    return Cookies.get(CSRF_COOKIE_NAME()) ?? "";
  } catch {
    return "";
  }
}
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(API_PREFIX + path, {
    credentials: "include",
    ...init,
    headers: { "Content-Type": "application/json", [CSRF_HEADER_NAME]: csrf() },
  });
  const data = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) throw new Error(data?.message ?? `HTTP ${res.status}`);
  return data;
}

function AssetCard({ asset, origin }: { asset: Asset; origin: string }) {
  const health =
    asset.kind === "tool"
      ? asset.health.connected
        ? `已连接 · ${asset.health.tools ?? 0} 上游工具`
        : "未连接"
      : `异步任务 · ${asset.health.mode ?? "-"}`;
  return (
    <div className="rounded-xl border p-4">
      <div className="flex items-center justify-between">
        <div className="text-sm font-semibold">{asset.name}</div>
        <span className="rounded-full border px-2 py-0.5 text-[11px] text-gray-500">
          {asset.kind === "tool" ? "工具" : "智能体"}
        </span>
      </div>
      <div className="mt-1 text-xs text-gray-500">{asset.description}</div>
      <div className="mt-2 text-xs text-gray-600">
        健康：{health} · 对外工具 {asset.toolCount}
      </div>
      <pre className="mt-2 overflow-auto rounded-lg bg-gray-50 p-2 text-[11px]">{`MCP:  http://${origin}:18100${asset.endpoints.mcp}
SSE:  http://${origin}:18100${asset.endpoints.sse}${asset.endpoints.rest_tasks ? `\nREST: http://${origin}:18100${asset.endpoints.rest_tasks}` : ""}`}</pre>
    </div>
  );
}

export default function PlatformGatewayPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [keys, setKeys] = useState<GatewayKey[]>([]);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>(["rea"]);
  const [newKey, setNewKey] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [origin, setOrigin] = useState("127.0.0.1");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [s, k] = await Promise.all([
        api<Status>("/platform/gateway/status"),
        api<{ keys: GatewayKey[] }>("/platform/gateway/keys"),
      ]);
      setStatus(s);
      setKeys(k.keys ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setOrigin(window.location.hostname || "127.0.0.1");
    void load();
    const timer = setInterval(() => {
      void load();
    }, 30000);
    return () => clearInterval(timer);
  }, [load]);

  async function createKey() {
    if (!name.trim() || scopes.length === 0) return;
    setError("");
    try {
      const res = await api<{ key: string }>("/platform/gateway/keys", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), scopes }),
      });
      setNewKey(res.key);
      setName("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function revoke(id: string) {
    setError("");
    try {
      await api("/platform/gateway/keys/" + id, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function toggleScope(value: string) {
    setScopes((prev) =>
      prev.includes(value) ? prev.filter((s) => s !== value) : [...prev, value],
    );
  }

  const assets = status?.assets ?? [];
  const toolAssets = assets.filter((a) => a.kind === "tool");
  const agentAssets = assets.filter((a) => a.kind === "agent");

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-6">
      <div className="mb-5 flex items-end justify-between">
        <div>
          <h1 className="text-xl font-semibold">接入与凭据</h1>
          <p className="mt-1 text-sm text-gray-500">
            平台即 MCP Server：工具（如 REA）与智能体（如
            Shannon）分开管理、分端点暴露；外部 Harness 凭 API Key
            接入，统一鉴权 / 审计 / 配额。任务与调用审计请前往「任务中心」。
          </p>
        </div>
        <button
          className="rounded-lg border px-3 py-1.5 text-sm"
          onClick={() => void load()}
          disabled={loading}
        >
          {loading ? "刷新中…" : "刷新"}
        </button>
      </div>

      {error ? (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-600">
          {error}
        </div>
      ) : null}

      <section className="mb-6">
        <h2 className="mb-2 text-sm font-medium">智能体（Agent）</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {agentAssets.length === 0 ? (
            <div className="text-xs text-gray-400">暂无</div>
          ) : (
            agentAssets.map((a) => (
              <AssetCard key={a.id} asset={a} origin={origin} />
            ))
          )}
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-medium">工具集（Tools）</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {toolAssets.length === 0 ? (
            <div className="text-xs text-gray-400">暂无</div>
          ) : (
            toolAssets.map((a) => (
              <AssetCard key={a.id} asset={a} origin={origin} />
            ))
          )}
        </div>
      </section>

      <section className="mt-6 rounded-xl border p-4">
        <h2 className="mb-3 text-sm font-medium">签发 API Key</h2>
        <div className="flex flex-wrap items-center gap-3">
          <input
            className="rounded-lg border px-3 py-2 text-sm"
            placeholder="名称，如 claude-code"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <label className="flex items-center gap-1 text-sm">
            <input
              type="checkbox"
              checked={scopes.includes("rea")}
              onChange={() => toggleScope("rea")}
            />{" "}
            REA（工具）
          </label>
          <label className="flex items-center gap-1 text-sm">
            <input
              type="checkbox"
              checked={scopes.includes("shannon")}
              onChange={() => toggleScope("shannon")}
            />{" "}
            Shannon（智能体）
          </label>
          <button
            className="rounded-lg bg-slate-900 px-3 py-2 text-sm text-white"
            onClick={() => void createKey()}
          >
            签发
          </button>
        </div>
        {newKey ? (
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs">
            <div className="font-medium text-amber-700">
              新 Key（仅显示一次，请立即保存）：
            </div>
            <code className="mt-1 block break-all">{newKey}</code>
          </div>
        ) : null}
      </section>

      <section className="mt-6">
        <h2 className="mb-2 text-sm font-medium">已签发 Key</h2>
        <div className="overflow-hidden rounded-xl border">
          <table className="w-full text-left text-xs">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-3 py-2">名称</th>
                <th className="px-3 py-2">前缀</th>
                <th className="px-3 py-2">资产权限</th>
                <th className="px-3 py-2">配额</th>
                <th className="px-3 py-2">状态</th>
                <th className="px-3 py-2">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {keys.length === 0 ? (
                <tr>
                  <td className="px-3 py-3 text-gray-400" colSpan={6}>
                    暂无
                  </td>
                </tr>
              ) : (
                keys.map((k) => (
                  <tr key={k.id}>
                    <td className="px-3 py-2">{k.name}</td>
                    <td className="px-3 py-2 font-mono">{k.prefix}…</td>
                    <td className="px-3 py-2">{k.scopes.join(", ")}</td>
                    <td className="px-3 py-2">
                      {k.maxCallsPerDay ? `${k.maxCallsPerDay}/天` : "不限"} ·{" "}
                      {k.maxConcurrent ?? "不限"}并发
                    </td>
                    <td className="px-3 py-2">
                      {k.revoked ? "已吊销" : "有效"}
                    </td>
                    <td className="px-3 py-2">
                      {k.revoked ? null : (
                        <button
                          className="text-red-600"
                          onClick={() => void revoke(k.id)}
                        >
                          吊销
                        </button>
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
  );
}
