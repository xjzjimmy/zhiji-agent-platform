"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Cookies from "js-cookie";
import { API_PREFIX, CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from "@/config";

interface AuditRow {
  id: string;
  ts: number;
  keyName?: string;
  tool: string;
  asset?: string;
  ok: boolean;
  ms: number;
}
interface ShannonTaskRow {
  task_id: string;
  status: string;
  target: string;
  phase?: string;
  progress?: number;
  error?: string;
  artifacts?: Array<{ name: string; type: string; size: number }>;
}
interface Status {
  shannonTasks?: ShannonTaskRow[];
}

const TASK_PAGE_SIZE = 10;
const AUDIT_PAGE_SIZE = 20;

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

function artifactHref(taskId: string, name: string) {
  return `/platform-files/tasks/shannon/${taskId}/files/${encodeURIComponent(name)}`;
}

function Pager({
  page,
  total,
  pageSize,
  onChange,
}: {
  page: number;
  total: number;
  pageSize: number;
  onChange: (next: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="mt-3 flex items-center justify-end gap-3 text-xs text-gray-500">
      <span>
        共 {total} 条 · 第 {page}/{pages} 页
      </span>
      <button
        className="rounded-md border px-2 py-1 disabled:opacity-40"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
      >
        上一页
      </button>
      <button
        className="rounded-md border px-2 py-1 disabled:opacity-40"
        disabled={page >= pages}
        onClick={() => onChange(page + 1)}
      >
        下一页
      </button>
    </div>
  );
}

export default function TaskCenterPage() {
  const [tasks, setTasks] = useState<ShannonTaskRow[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [taskQuery, setTaskQuery] = useState("");
  const [auditQuery, setAuditQuery] = useState("");
  const [taskPage, setTaskPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [s, a] = await Promise.all([
        api<Status>("/platform/gateway/status"),
        api<{ audit: AuditRow[] }>("/platform/gateway/audit?limit=1000"),
      ]);
      setTasks(s.shannonTasks ?? []);
      setAudit(a.audit ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      void api<Status>("/platform/gateway/status")
        .then((s) => setTasks(s.shannonTasks ?? []))
        .catch(() => undefined);
    }, 10000);
    return () => clearInterval(timer);
  }, [load]);

  const filteredTasks = useMemo(() => {
    const q = taskQuery.trim().toLowerCase();
    if (!q) return tasks;
    return tasks.filter((task) =>
      [task.task_id, task.target, task.status, task.phase ?? ""].some((v) =>
        v.toLowerCase().includes(q),
      ),
    );
  }, [tasks, taskQuery]);

  const filteredAudit = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    if (!q) return audit;
    return audit.filter((row) =>
      [
        row.keyName ?? "",
        row.tool,
        row.asset ?? "",
        row.ok ? "成功" : "失败",
      ].some((v) => v.toLowerCase().includes(q)),
    );
  }, [audit, auditQuery]);

  const pagedTasks = filteredTasks.slice(
    (taskPage - 1) * TASK_PAGE_SIZE,
    taskPage * TASK_PAGE_SIZE,
  );
  const pagedAudit = filteredAudit.slice(
    (auditPage - 1) * AUDIT_PAGE_SIZE,
    auditPage * AUDIT_PAGE_SIZE,
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-6">
      <div className="mb-5 flex items-end justify-between">
        <div>
          <h1 className="text-xl font-semibold">任务中心</h1>
          <p className="mt-1 text-sm text-gray-500">智能体任务与调用审计。</p>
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
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium">智能体任务（Shannon）</h2>
          <input
            className="w-64 rounded-lg border px-3 py-1.5 text-xs"
            placeholder="按任务 ID / 目标 / 状态搜索"
            value={taskQuery}
            onChange={(e) => {
              setTaskQuery(e.target.value);
              setTaskPage(1);
            }}
          />
        </div>
        <div className="overflow-hidden rounded-xl border">
          <table className="w-full text-left text-xs">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-3 py-2">任务</th>
                <th className="px-3 py-2">目标</th>
                <th className="px-3 py-2">状态</th>
                <th className="px-3 py-2">阶段/进度</th>
                <th className="px-3 py-2">产物</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {pagedTasks.length === 0 ? (
                <tr>
                  <td className="px-3 py-3 text-gray-400" colSpan={5}>
                    暂无任务
                  </td>
                </tr>
              ) : (
                pagedTasks.map((task) => (
                  <tr key={task.task_id}>
                    <td className="px-3 py-2 font-mono">{task.task_id}</td>
                    <td className="px-3 py-2">{task.target}</td>
                    <td className="px-3 py-2">
                      {task.status}
                      {task.error ? (
                        <span className="text-red-500"> · {task.error}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">
                      {task.phase ?? "-"} · {task.progress ?? 0}%
                    </td>
                    <td className="px-3 py-2">
                      {task.artifacts && task.artifacts.length > 0
                        ? task.artifacts.map((artifact, idx) => (
                            <span key={artifact.name}>
                              {idx > 0 ? ", " : ""}
                              <a
                                className="text-blue-600 underline"
                                href={artifactHref(task.task_id, artifact.name)}
                              >
                                {artifact.name}
                              </a>
                            </span>
                          ))
                        : "-"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pager
          page={taskPage}
          total={filteredTasks.length}
          pageSize={TASK_PAGE_SIZE}
          onChange={setTaskPage}
        />
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium">调用审计</h2>
          <input
            className="w-64 rounded-lg border px-3 py-1.5 text-xs"
            placeholder="按 Key / 资产 / 工具搜索"
            value={auditQuery}
            onChange={(e) => {
              setAuditQuery(e.target.value);
              setAuditPage(1);
            }}
          />
        </div>
        <div className="overflow-hidden rounded-xl border">
          <table className="w-full text-left text-xs">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-3 py-2">时间</th>
                <th className="px-3 py-2">Key</th>
                <th className="px-3 py-2">资产</th>
                <th className="px-3 py-2">工具</th>
                <th className="px-3 py-2">结果</th>
                <th className="px-3 py-2">耗时</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {pagedAudit.length === 0 ? (
                <tr>
                  <td className="px-3 py-3 text-gray-400" colSpan={6}>
                    暂无
                  </td>
                </tr>
              ) : (
                pagedAudit.map((a) => (
                  <tr key={a.id}>
                    <td className="px-3 py-2">
                      {new Date(a.ts).toLocaleString()}
                    </td>
                    <td className="px-3 py-2">{a.keyName ?? "-"}</td>
                    <td className="px-3 py-2">{a.asset ?? "-"}</td>
                    <td className="px-3 py-2 font-mono">{a.tool}</td>
                    <td className="px-3 py-2">{a.ok ? "成功" : "失败"}</td>
                    <td className="px-3 py-2">{a.ms}ms</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pager
          page={auditPage}
          total={filteredAudit.length}
          pageSize={AUDIT_PAGE_SIZE}
          onChange={setAuditPage}
        />
      </section>
    </div>
  );
}
