"""Read-only access to a host directory selected by the signed-in chat user."""

from __future__ import annotations

import hashlib
import json
import os
import re
import stat
import tempfile
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Literal


_GRANT = re.compile(r"(?:授权目录(?:[ \t]+|[：:])|(?:把工作区扩大到|扩大工作区到)[ \t]*)([^\r\n]+)")
_MAX_ENTRIES = 256
_PRIVATE_NAMES = {"approval-queue", "credentials", "id_rsa", "id_ed25519", "secrets", "store.json", "volumes"}


def _private(name: str) -> bool:
    name = name.casefold()
    return (
        name.startswith((".", "models.json", "opencode-private-", "credentials.", "secrets."))
        or name in _PRIVATE_NAMES
        or name.endswith((".env", ".key", ".pem", ".p12", ".pfx", ".jks", ".kdbx"))
        or ".env." in name
    )


@dataclass(frozen=True)
class ChatDirectory:
    """Only the current account's explicit command can replace its conversation grant.

    Keep grants in the private approval queue, outside model-controlled state. Replaying
    a history snapshot must never restore access that the user has already revoked.
    """

    root: Path
    grant_file: Path

    @classmethod
    def for_conversation(
        cls, root: Path, queue: Path, tenant_id: str, user_id: str, conversation_id: str
    ) -> ChatDirectory:
        identity = json.dumps([str(root), tenant_id, user_id, conversation_id]).encode()
        key = hashlib.sha256(identity).hexdigest()
        return cls(root=root, grant_file=queue / f".{key}.directory")

    def _path(self, text: str, *, relative_to: Path) -> Path:
        # Check raw components before Path can normalize them. A relative tool
        # path is based at the grant, while an explicit host path must match it.
        text = text.removesuffix("/")
        if text == ".":
            return relative_to
        if not text or len(text.encode()) > 1024 or re.search(r"[\\:\x00-\x1f]", text):
            raise ValueError("目录路径无效。")
        if any(part in {"", ".", ".."} for part in text.removeprefix("/").split("/")):
            raise ValueError("请使用完整目录名，不要包含空路径或相对跳转。")
        path = Path(text)
        if not path.is_absolute():
            path = (self.root.parent if path.parts[0] == self.root.name else relative_to) / path
        if not path.is_relative_to(self.root):
            raise ValueError(f"路径超出可授权的工作区 {self.root}。")
        if not path.is_relative_to(relative_to):
            raise ValueError(f"路径超出当前授权目录。可单独发送「授权目录 {self.root.name}」扩大范围。")
        if any(_private(part) for part in path.relative_to(self.root).parts):
            raise ValueError("此路径受保护，不能通过对话读取。")
        return path

    @contextmanager
    def _directory(self, path: Path) -> Iterator[int]:
        # Resolve each component through its parent descriptor, including the
        # last. A concurrent rename or symlink must not redirect a subsequent open.
        flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
        fd = os.open(self.root, flags)
        try:
            queue = self.grant_file.parent.stat()
            for part in path.relative_to(self.root).parts:
                child = os.open(part, flags, dir_fd=fd)
                os.close(fd)
                fd = child
                if os.path.samestat(queue, os.fstat(fd)):
                    raise ValueError("不能读取审批队列。")
            yield fd
        finally:
            os.close(fd)

    def current(self) -> Path | None:
        try:
            value = self.grant_file.read_text(encoding="utf-8")
        except FileNotFoundError:
            return None
        return self._path(value, relative_to=self.root)

    def command(self, query: str) -> str | None:
        """Handle a whole user message, never a tool argument, memory or history."""
        query = query.strip()
        if query == "撤销目录授权":
            self.grant_file.unlink(missing_ok=True)
            return "已撤销本会话的目录访问权限。"
        if query in {"查看目录授权", "查看工作区权限", "授权目录"}:
            current = self.current()
            return (
                f"本会话可以只读访问 {current} 及其子目录。发送「撤销目录授权」可关闭访问。"
                if current
                else self.help_text()
            )
        match = _GRANT.fullmatch(query)
        if not match:
            return None
        name = match[1].strip()
        if not name:
            return self.help_text()
        path = self._path(name, relative_to=self.root)
        with self._directory(path):
            stream = tempfile.NamedTemporaryFile(dir=self.grant_file.parent, delete=False)
            temp = Path(stream.name)
            try:
                with stream:
                    stream.write(str(path).encode())
                temp.replace(self.grant_file)
            finally:
                temp.unlink(missing_ok=True)
        return f"已授权本会话只读访问 {path} 及其子目录。写入仍需单独审批。发送「撤销目录授权」可关闭访问。"

    def help_text(self) -> str:
        return f"本会话尚未授权目录。请单独发送「授权目录 {self.root.name}」或指定其下的子目录。"

    def access(self, operation: Literal["read", "list"], path: str, limit: int) -> dict[str, object]:
        """Recheck the grant on each read. Never pass a host path to shellctl."""
        current = self.current()
        if current is None:
            return {"status": "authorization_required", "message": self.help_text()}
        try:
            target = self._path(path, relative_to=current)
        except ValueError as exc:
            return {"status": "access_denied", "message": str(exc)}
        if operation == "list":
            entries = []
            with self._directory(target) as fd, os.scandir(fd) as directory:
                for entry in directory:
                    if not _private(entry.name) and (
                        entry.is_file(follow_symlinks=False) or entry.is_dir(follow_symlinks=False)
                    ):
                        entries.append(entry.name)
                        if len(entries) > _MAX_ENTRIES:
                            break
            return {
                "status": "completed",
                "path": str(target),
                "entries": sorted(entries[:_MAX_ENTRIES]),
                "truncated": len(entries) > _MAX_ENTRIES,
            }
        if operation != "read" or target == current:
            raise ValueError("请指定授权目录内的文件。")
        with self._directory(target.parent) as fd:
            flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
            with os.fdopen(os.open(target.name, flags, dir_fd=fd), "rb") as source:
                info = os.fstat(source.fileno())
                if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
                    raise ValueError("只能读取普通文件。")
                data = source.read(limit + 1)
        if len(data) > limit:
            raise ValueError(f"文本文件超过 {limit // 1024} KiB 的读取上限。")
        try:
            text = data.decode()
        except UnicodeDecodeError as exc:
            raise ValueError("只能直接读取 UTF-8 文本文件。") from exc
        return {"status": "completed", "path": str(target), "content": text}
