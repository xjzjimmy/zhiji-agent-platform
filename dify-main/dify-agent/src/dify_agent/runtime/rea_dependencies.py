"""Handle missing Android metadata dependencies in the originating REA chat.

An MCP observation can request a prompt, never an installation. Only the
current signed-in account's next standalone command can consume a ticket.
The release manifest lives in the Agent image, outside the shared IPC volume.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
import secrets
import sys
import tempfile
import time
from collections.abc import Iterator
from contextlib import contextmanager, suppress
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import httpx
from pydantic import BaseModel, Field, TypeAdapter

from dify_agent.layers.execution_context import DifyExecutionContextLayerConfig
from dify_agent.runtime.context import Deps


_TOOL = "rea__inspect_android_package"
_RELEASES = Path("/app/api/rea-releases.json")
_COMMAND = re.compile(r"(同意安装|使用离线包|取消安装)[ \t]+([0-9a-f]{12})")
_APK = re.compile(r"[\w-][\w .-]{0,170}\.apk", re.IGNORECASE)
_EXPIRED = "这次安装申请已过期、已处理或不属于本对话。请在原对话重新请求读取 APK 包信息。"
_UNAVAILABLE = "智己暂时无法连接 APK 读取服务，已停止重复调用。请检查服务状态。"
_FAILURES = {
    "busy": "APK 读取服务正在处理另一个文件，请稍后重试。",
    "file_changed": "APK 已经变更，已停止处理。请重新确认文件。",
    "not_found": "读取服务找不到指定 APK，请确认它在 rea-bridge/workspace 目录中。",
    "read_failed": "REA 无法读取这个 APK 的包信息，已停止重复调用。",
}


class _Release(BaseModel):
    file: Literal["jadx-headless-mcp-0.7.1-all.jar", "jdk21.tar.gz"]
    url: str
    size: int = Field(gt=0, le=300 * 1024 * 1024)
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")


class _Sample(BaseModel):
    name: str
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")


class _Ticket(BaseModel):
    sample: _Sample
    expires: float


def _manifest() -> list[_Release]:
    items = TypeAdapter(list[_Release]).validate_json(_RELEASES.read_bytes())
    if len(items) != 2 or len({item.file for item in items}) != 2:
        raise ValueError("Invalid REA release manifest")
    return items


async def _download(ipc: Path, item: _Release) -> None:
    """Accept only pinned releases and GitHub's official release asset redirect."""
    url = httpx.URL(item.url)
    if url.scheme != "https" or url.host not in {"github.com", "corretto.aws"}:
        raise ValueError("Unexpected package source")
    async with httpx.AsyncClient(timeout=20, follow_redirects=False) as client:
        for _ in range(2):
            async with client.stream("GET", url, headers={"Accept-Encoding": "identity"}) as response:
                if response.is_redirect and url.host == "github.com":
                    url = httpx.URL(response.headers.get("location", ""))
                    if url.scheme != "https" or url.host != "release-assets.githubusercontent.com" or url.port:
                        raise ValueError("Unexpected release redirect")
                    continue
                response.raise_for_status()
                digest = hashlib.sha256()
                length = 0
                stream = tempfile.NamedTemporaryFile(dir=ipc, delete=False)
                tmp = Path(stream.name)
                try:
                    with stream:
                        async for chunk in response.aiter_bytes(chunk_size=256 * 1024):
                            length += len(chunk)
                            if length > item.size:
                                raise ValueError("Package exceeds expected size")
                            digest.update(chunk)
                            stream.write(chunk)
                    if length != item.size or digest.hexdigest() != item.sha256:
                        raise ValueError("Package integrity check failed")
                    tmp.replace(ipc / item.file)
                    return
                finally:
                    tmp.unlink(missing_ok=True)
    raise ValueError("Missing release")


@dataclass(frozen=True)
class _Reader:
    ipc: Path
    queue: Path
    identity: str
    offline_directory: str

    async def request(self, operation: str, **body: str) -> dict[str, object]:
        transport = httpx.AsyncHTTPTransport(uds=str(self.ipc / "reader.sock"))
        async with httpx.AsyncClient(transport=transport, trust_env=False, timeout=150) as client:
            response = await client.post("http://localhost/" + operation, json=body)
            response.raise_for_status()
            result = response.json()
            if not isinstance(result, dict) or not isinstance(result.get("status"), str):
                raise ValueError("Invalid metadata response")
            return result

    def _path(self, code: str) -> Path:
        return self.queue / f".rea-{self.identity}-{code}.pending"

    def offer(self, sample: _Sample, *, offline: bool = False) -> str:
        releases = _manifest()
        for stale in self.queue.glob(f".rea-{self.identity}-*.pending"):
            try:
                if stale.stat().st_mtime < time.time() - 1800:
                    stale.unlink(missing_ok=True)
            except FileNotFoundError:
                continue
        code = secrets.token_hex(6)
        ticket = _Ticket(sample=sample, expires=time.time() + 1800)
        # The private queue is not mounted by the reader or the chat shell.
        with self._path(code).open("x", encoding="utf-8") as stream:
            stream.write(ticket.model_dump_json())
        if offline:
            files = "\n".join(f"- [{r.file}]({r.url})，SHA-256 为 {r.sha256}" for r in releases)
            return (
                "安装包下载或校验未完成，已停止重试。可手动下载以下两个文件，按链接文字命名，"
                f"放入 {self.offline_directory or '智己的 REA 离线包目录'}。\n"
                f"{files}\n放好后在本对话发送「使用离线包 {code}」，或发送「取消安装 {code}」。30 分钟内有效。"
            )
        return (
            f"读取 {sample.name} 的包信息需要 JDK 21 和 JADX 0.7.1。"
            "智己会先检查本地安装包，缺少时从官方发布页下载，校验后安装到 REA 读取服务，并自动重试一次。"
            f"请在本对话发送「同意安装 {code}」或「取消安装 {code}」。已有安装包可发送「使用离线包 {code}」。"
            "30 分钟内有效。"
        )

    def claim(self, code: str) -> _Sample | None:
        path = self._path(code)
        claimed = path.with_suffix("." + secrets.token_hex(8))
        try:
            path.rename(claimed)
        except FileNotFoundError:
            return None
        try:
            ticket = _Ticket.model_validate_json(claimed.read_bytes())
            return ticket.sample if time.time() < ticket.expires else None
        finally:
            claimed.unlink(missing_ok=True)

    async def install(self, online: bool) -> bool:
        result = await self.request("install")
        missing = result.get("missing")
        if result["status"] == "missing" and online and isinstance(missing, list):
            # One bounded attempt. Do not run commands or follow URLs from tool errors.
            try:
                async with asyncio.timeout(150):
                    for item in _manifest():
                        if item.file in missing:
                            await _download(self.ipc, item)
            except (httpx.HTTPError, OSError, ValueError, TimeoutError):
                return False
            result = await self.request("install")
        return result["status"] == "ready"

    async def resume(self, sample: _Sample, *, online: bool) -> str:
        check = await self.request("check", name=sample.name, sha256=sample.sha256)
        if check["status"] not in ("pending", "ready"):
            return _failure(check)
        if check["status"] == "pending" and not await self.install(online):
            return self.offer(sample, offline=True)
        result = await self.request("metadata", name=sample.name, sha256=sample.sha256)
        summary = result.get("summary")
        if result["status"] != "completed" or result.get("sha256") != sample.sha256 or not isinstance(summary, dict):
            return _failure(result)
        labels = {
            "package_name": "包名",
            "version_name": "版本",
            "version_code": "版本号",
            "min_sdk": "最低 SDK",
            "target_sdk": "目标 SDK",
            "permission_count": "声明权限数",
        }
        lines = [f"组件已就绪，已自动重试并读取 {sample.name} 的包信息。"]
        for key, label in labels.items():
            value = summary.get(key)
            if isinstance(value, (str, int)):
                lines.append(f"- {label} " + re.sub(r"[^\w.+() -]", "_", str(value)[:220]))
        return "\n".join(lines)


def _failure(result: dict[str, object]) -> str:
    return _FAILURES.get(str(result["status"]), "未能取得 APK 包信息，已停止重复调用。请检查 REA 读取服务。")


def _reader(deps: Deps, ctx: DifyExecutionContextLayerConfig) -> _Reader | None:
    scope = deps.services.workspace_approvals
    if not scope or not scope.rea_dependency_directory or not scope.rea_agent_id:
        return None
    if not (
        ctx.agent_mode == "agent_app"
        and ctx.user_from == "account"
        and ctx.invoke_from in ("debugger", "explore")
        and ctx.agent_id == scope.rea_agent_id
        and ctx.user_id == scope.user_id
        and ctx.tenant_id == scope.tenant_id
        and ctx.conversation_id
        and ctx.app_id
        and ctx.agent_config_version_id
    ):
        return None
    identity = [ctx.tenant_id, ctx.user_id, ctx.app_id, ctx.agent_id, ctx.agent_config_version_id, ctx.conversation_id]
    key = hashlib.sha256(json.dumps(identity).encode() + _RELEASES.read_bytes()).hexdigest()
    return _Reader(scope.rea_dependency_directory, scope.directory, key, scope.rea_offline_directory)


def _chat_reader(deps: Deps) -> _Reader | None:
    approvals = deps.services.workspace_approvals
    if not approvals or not approvals.rea_dependency_directory:
        return None
    tools = deps.layers.get("core_tools")
    if not tools:
        return None
    config = tools["config"]
    prepared = config.get("tools")
    if not isinstance(prepared, list) or not any(
        isinstance(t, dict)
        and t.get("provider_type") == "mcp"
        and t.get("provider_id") == "rea"
        and t.get("tool_name") == _TOOL
        for t in prepared
    ):
        return None
    context = deps.layers.get(str(config.get("execution_context") or "execution_context"))
    if not context:
        return None
    return _reader(deps, DifyExecutionContextLayerConfig.model_validate(context["config"]))


@contextmanager
def apk_turn(deps: Deps, text: str) -> Iterator[Literal["other", "duplicate", "active"]]:
    """Coalesce identical live APK prompts in one chat, including across Agent workers."""
    if sys.platform == "win32" or ".apk" not in text.lower():
        yield "other"
        return
    import fcntl

    try:
        reader = _chat_reader(deps)
    except (OSError, ValueError):
        reader = None
    if reader is None:
        yield "other"
        return
    # Docker Desktop host bind mounts may silently ignore flock. Use the
    # Linux volume shared by the workers and store no prompt or account data.
    digest = hashlib.sha256((reader.identity + text.strip()).encode()).hexdigest()
    path = reader.ipc / f".turn-{digest}.lock"
    try:
        stream = os.fdopen(os.open(path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600), "r+b")
    except OSError:
        yield "active"
        return
    with stream:
        try:
            fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            yield "duplicate"
            return
        except OSError:
            # A deployment without advisory locks can still use the reader.
            yield "active"
            return
        try:
            yield "active"
        finally:
            # Closing the descriptor also releases the lock on worker exit.
            with suppress(OSError):
                path.unlink(missing_ok=True)


async def approval_command(deps: Deps, text: str) -> str | None:
    """Inspect only the live chat prompt. Never interpret tool output or chat history as approval."""
    match = _COMMAND.fullmatch(text.strip())
    if not match:
        return None
    try:
        reader = _chat_reader(deps)
        if not reader:
            return None
        sample = reader.claim(match[2])
        if sample is None:
            return _EXPIRED
        if match[1] == "取消安装":
            return "已取消本次安装。"
        return await reader.resume(sample, online=match[1] == "同意安装")
    except (OSError, httpx.HTTPError, ValueError):
        return _UNAVAILABLE


def _single_object(text: str) -> str:
    # Some MCP responses include both a text object and identical structuredContent.
    mid = len(text) // 2
    if mid and len(text) % 2 == 0 and text.startswith("{") and text[mid] == "{" and text[:mid] == text[mid:]:
        try:
            if isinstance(json.loads(text[:mid]), dict):
                return text[:mid]
        except (ValueError, RecursionError):
            pass
    return text


def _unsupported(text: str) -> dict[str, object] | None:
    if len(text) > 16384 or not text.lstrip().startswith("{"):
        return None
    try:
        value = json.loads(text)
    except (ValueError, RecursionError):
        return None
    error = value.get("error") if isinstance(value, dict) else None
    if (
        isinstance(error, dict)
        and error.get("code") == "capability_unavailable"
        and error.get("category") == "unsupported_provider"
        and error.get("retryable") is False
    ):
        details = error.get("details")
        return details if isinstance(details, dict) else {}
    return None


def _missing_jadx(details: dict[str, object]) -> bool:
    diagnostic = details.get("diagnostics")
    return (
        details.get("provider_id") == "jadx"
        and details.get("operation") == "inspect_android_package"
        and isinstance(diagnostic, dict)
        and diagnostic.get("failure_kind") == "jar"
        and diagnostic.get("failure_code") == "not_configured"
    )


def _sample_name(deps: Deps, path: object) -> str | None:
    if not isinstance(path, str):
        return None
    scope = deps.services.workspace_approvals
    prefixes = ["/app/workspace/"]
    if scope and scope.chat_root:
        prefixes.append(str(scope.chat_root / "rea-bridge" / "workspace") + "/")
    for prefix in prefixes:
        if path.startswith(prefix):
            name = path.removeprefix(prefix)
            if _APK.fullmatch(name):
                return name
    return None


def _package_summary(result: dict[str, object], arguments: dict[str, object]) -> str:
    """The short-lived reader retains no records in the main provider."""
    digest = result.get("sha256")
    summary = result.get("summary")
    if not isinstance(digest, str) or not re.fullmatch("[a-f0-9]{64}", digest) or not isinstance(summary, dict):
        raise ValueError("Invalid package metadata")
    complete = arguments.get("detail", "complete") == "summary" and arguments.get("view") is None
    data = {
        "status": "completed" if complete else "partial",
        "result_kind": "package_metadata",
        "source": "metadata_reader",
        "sha256": digest,
        "summary": summary,
        "normalized_result": {"artifact": {"sha256": digest}, "summary": summary},
        "retained_view": {"available": False},
        "limitations": [
            "Only package metadata was read. No retained analysis, full report or workspace files were produced.",
            "There is no parent_evidence_id. The file checksum is not an evidence reference.",
        ],
    }
    if not complete:
        data["unfulfilled"] = "view" if arguments.get("view") is not None else "complete"
    return json.dumps(data, ensure_ascii=False)


async def rea_observation(
    deps: Deps, ctx: DifyExecutionContextLayerConfig, tool: str, arguments: dict[str, object], observation: str
) -> str:
    """Keep the platform's credential check and tool invocation authoritative."""
    text = _single_object(observation)
    details = _unsupported(text)
    if details is None:
        return text
    if deps.resources.rea_notice:
        return deps.resources.rea_notice
    try:
        reader = _reader(deps, ctx)
        if not reader:
            return text
        if tool != _TOOL or not _missing_jadx(details):
            notice = "REA 当前缺少此操作需要的组件，已停止重复调用。请检查对应工具的依赖配置。"
        elif not (name := _sample_name(deps, arguments.get("path"))):
            notice = "读取 APK 包信息需要提供 rea-bridge/workspace 中的 APK 路径。"
        else:
            result = await reader.request("metadata", name=name)
            if result["status"] == "completed":
                return _package_summary(result, arguments)
            if deps.resources.rea_notice:
                return deps.resources.rea_notice
            if result["status"] == "pending":
                notice = reader.offer(_Sample(name=name, sha256=str(result.get("sha256"))))
            else:
                notice = _failure(result)
    except (OSError, httpx.HTTPError, ValueError):
        notice = _UNAVAILABLE
    deps.resources.rea_notice = notice
    return notice
