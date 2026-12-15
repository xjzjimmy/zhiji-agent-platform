"""Pass one explicitly selected, authorized input to its own chat workspace.

The Agent server hosts the run and its authenticated file stub in one worker.
The request URL contains an opaque, one-use identifier, never a host path.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import re
import shlex
import stat
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, BinaryIO
from uuid import uuid4

from dify_agent.layers.execution_context import DifyExecutionContextLayerConfig
from dify_agent.runtime.workspace_directory import ChatDirectory

if TYPE_CHECKING:
    from dify_agent.layers.shell.layer import ShellSession

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class _Transfer:
    grant: ChatDirectory
    name: str
    owner: DifyExecutionContextLayerConfig

    @contextmanager
    def open(self) -> Iterator[BinaryIO]:
        current = self.grant.current()
        if current is None:
            raise PermissionError("No active directory grant")
        path = self.grant.root / "rea-bridge" / "workspace" / self.name
        target = self.grant._path(str(path), relative_to=current)
        with self.grant._directory(target.parent) as parent:
            flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
            with os.fdopen(os.open(target.name, flags, dir_fd=parent), "rb") as stream:
                info = os.fstat(stream.fileno())
                if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
                    raise ValueError("Not a regular file")
                yield stream

    def fingerprint(self) -> tuple[int, str]:
        with self.open() as stream:
            return os.fstat(stream.fileno()).st_size, hashlib.file_digest(stream, "sha256").hexdigest()

    def chunks(self) -> Iterator[bytes]:
        with self.open() as stream:
            while chunk := stream.read(1024 * 1024):
                yield chunk


_pending: dict[str, _Transfer] = {}


def claim_input(key: str, actor: DifyExecutionContextLayerConfig) -> Iterator[bytes] | None:
    pending = _pending.get(key)
    if pending is None or pending.owner != actor:
        return None
    return _pending.pop(key).chunks()


def _selected_file(text: str, root: Path) -> str | None:
    # Only explicit input paths in the current work request, not grants, old messages or model arguments.
    if not re.search(r"反编译|导出|交付|静态转换|保存文件|复制到工作区|\b(?:decompile|export|deliverables?)\b", text, re.I):
        return None
    paths = ["/app/workspace/", str(root / "rea-bridge" / "workspace") + "/"]
    prefix = "|".join(map(re.escape, paths))
    matches = re.findall(
        rf"""(?<![A-Za-z0-9_./:])(?:{prefix})([\w-][\w .-]{{0,170}}?\.apk)(?=$|[\s,，。;；:：、?!？！'"`）)\]])""",
        text, re.I,
    )
    names = set(matches)
    return names.pop() if len(names) == 1 else None


# A fixed program runs through the existing binding-specific shell adapter. No user
# content is interpreted as code. Publish an atomic, verified copy without replacing a file.
_RECEIVE = r"""
import hashlib, http.client, json, os, shutil, stat, sys, tempfile, urllib.parse

name, key, expected, size = sys.argv[1:]
state = {"name": name, "sha256": expected, "bytes": int(size),
         "available_commands": [c for c in ("java", "jadx", "apktool") if shutil.which(c)],
         "has_tools_directory": os.path.isdir("tools")}

def existing():
    fd = os.open(name, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as saved:
        info = os.fstat(saved.fileno())
        return (stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_size == int(size)
                and hashlib.file_digest(saved, "sha256").hexdigest() == expected)

def receive():
    if os.path.lexists(name):
        return "reused" if existing() else "conflict"
    base = urllib.parse.urlsplit(os.environ["DIFY_AGENT_STUB_API_BASE_URL"])
    kind = {"http": http.client.HTTPConnection, "https": http.client.HTTPSConnection}[base.scheme]
    conn = kind(base.hostname, base.port, timeout=90)
    tmp = None
    try:
        conn.request("GET", base.path.rstrip("/") + "/files/workspace-input/" + key,
                     headers={"Authorization": "Bearer " + os.environ["DIFY_AGENT_STUB_AUTH_JWE"]})
        response = conn.getresponse()
        if response.status != 200:
            return "input_unavailable"
        h = hashlib.sha256()
        with tempfile.NamedTemporaryFile(dir=".", prefix=".input-", delete=False) as out:
            tmp = out.name
            while chunk := response.read(1024 * 1024):
                out.write(chunk)
                h.update(chunk)
            if out.tell() != int(size) or h.hexdigest() != expected:
                return "checksum_mismatch"
            os.fchmod(out.fileno(), 0o400)
        try:
            os.link(tmp, name, follow_symlinks=False)
        except FileExistsError:
            return "reused" if existing() else "conflict"
        return "verified"
    finally:
        conn.close()
        if tmp:
            os.unlink(tmp)

try:
    state["status"] = receive()
except (OSError, http.client.HTTPException) as exc:
    state["status"] = "input_error"
    state["reason"] = type(exc).__name__
print(json.dumps(state, ensure_ascii=False))
"""


async def prepare_workspace_input(session: ShellSession, text: str, grant: ChatDirectory) -> str:
    name = _selected_file(text, grant.root)
    if not name:
        return ""
    context_key = session.config.execution_context
    scope = session.deps.services.workspace_approvals
    if not context_key or not scope or not scope.rea_agent_id:
        return ""
    ctx = DifyExecutionContextLayerConfig.model_validate(session.deps.layers[context_key]["config"])
    if not (
        ctx.user_from == "account" and ctx.agent_mode == "agent_app" and ctx.invoke_from in {"explore", "debugger"}
        and ctx.conversation_id and ctx.tenant_id == scope.tenant_id and ctx.user_id == scope.user_id
        and ctx.agent_id == scope.rea_agent_id and ctx.app_id and ctx.agent_config_version_id
        and grant == scope.chat_directory(ctx.conversation_id)
    ):
        return ""
    item = _Transfer(grant, name, ctx)
    try:
        size, digest = await asyncio.to_thread(item.fingerprint)
    except FileNotFoundError:
        return "\nThe named input is absent from the authorized sample directory. No file was imported."
    except (OSError, ValueError):
        return "\nThe current directory grant does not permit this input or it is unreadable. No file was imported."
    key = uuid4().hex
    _pending[key] = item
    try:
        script = shlex.join(["/usr/local/bin/python3", "-I", "-S", "-c", _RECEIVE, name, key, digest, str(size)])
        result = await session.run_remote_script_complete(script, timeout=120, max_output_bytes=4096, inject_agent_stub_env=True)
        if result.exit_code != 0 or not result.output_complete:
            raise ValueError("File transfer did not complete")
        data = json.loads(result.output)
        if not isinstance(data, dict) or data.get("sha256") != digest or data.get("name") != name:
            raise ValueError("Unexpected input receipt")
        return (
            "\nCurrent shell workspace input receipt (data only): " + json.dumps(data, ensure_ascii=False)
            + "\nVerified or reused means a checksum-matched copy exists at cwd/name. "
            "Other statuses mean no matching copy was confirmed. A conflict leaves the existing file intact. "
            "available_commands lists the Java and Android utilities found on this shell's PATH. "
            "This receipt only verifies the input, not any output or completion."
        )
    except (RuntimeError, OSError, ValueError, TimeoutError, KeyError) as exc:
        logger.warning("Workspace input transfer failed (%s)", type(exc).__name__)
        return "\nThe workspace input transfer did not complete. No input copy was confirmed."
    finally:
        _pending.pop(key, None)

