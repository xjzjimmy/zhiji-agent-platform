"""Hand off local workspace file operations to a host operator for approval."""

import json
import re
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Literal
from uuid import uuid4

from dify_agent.runtime.workspace_directory import ChatDirectory


WorkspaceOperation = Literal["list", "read", "write"]
_APPROVAL_TTL_SECONDS = 15 * 60
_MAX_TEXT_BYTES = 64 * 1024
_REQUEST_ID = re.compile(r"[0-9a-f]{32}")


@dataclass(frozen=True)
class WorkspaceApprovals:
    directory: Path
    tenant_id: str
    user_id: str
    chat_root: Path | None = None
    rea_dependency_directory: Path | None = None
    rea_agent_id: str = ""
    rea_offline_directory: str = ""

    def chat_directory(self, conversation_id: str) -> ChatDirectory | None:
        if self.chat_root is None:
            return None
        return ChatDirectory.for_conversation(
            self.chat_root, self.directory, self.tenant_id, self.user_id, conversation_id
        )

    def request(
        self,
        conversation_id: str,
        operation: WorkspaceOperation,
        path: str,
        reason: str,
        content: str | None,
    ) -> dict[str, object]:
        chat = self.chat_directory(conversation_id)
        if chat is not None and operation in {"list", "read"}:
            if content is not None:
                raise ValueError("Provide content for write requests only.")
            return chat.access(operation, path, _MAX_TEXT_BYTES)
        if len(path.encode("utf-8")) > 512 or "\\" in path or ":" in path or "\x00" in path:
            raise ValueError("Use a workspace-relative path with forward slashes.")
        if not (path == "." and operation == "list") and any(part in {"", ".", ".."} for part in path.split("/")):
            raise ValueError("Use a workspace-relative file or directory path, or '.' to list the workspace root.")
        if not reason.strip() or len(reason.encode("utf-8")) > 4096:
            raise ValueError("Provide a short reason for the host operator.")
        if (operation == "write") != (content is not None):
            raise ValueError("Provide content for write requests only.")
        if content is not None and len(content.encode("utf-8")) > _MAX_TEXT_BYTES:
            raise ValueError("Workspace writes are limited to 64 KiB of UTF-8 text.")

        request_id = uuid4().hex
        expires_at = int(time.time()) + _APPROVAL_TTL_SECONDS
        request = {
            "id": request_id,
            "tenant_id": self.tenant_id,
            "user_id": self.user_id,
            "conversation_id": conversation_id,
            "operation": operation,
            "path": path,
            "reason": reason,
            "content": content,
            "expires_at": expires_at,
        }
        destination = self.directory / f"{request_id}.request.json"
        stream = tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=self.directory, delete=False)
        temporary = Path(stream.name)
        try:
            with stream:
                json.dump(request, stream)
            temporary.chmod(0o644)
            temporary.replace(destination)
        finally:
            temporary.unlink(missing_ok=True)
        return {"request_id": request_id, "status": "pending", "expires_at": expires_at}

    def status(self, conversation_id: str, request_id: str) -> dict[str, object]:
        unknown = "Unknown workspace request for this conversation."
        if not _REQUEST_ID.fullmatch(request_id):
            raise ValueError(unknown)
        try:
            request = json.loads((self.directory / f"{request_id}.request.json").read_text(encoding="utf-8"))
        except FileNotFoundError as exc:
            raise ValueError(unknown) from exc
        if (request["tenant_id"], request["user_id"], request["conversation_id"]) != (
            self.tenant_id,
            self.user_id,
            conversation_id,
        ):
            raise ValueError(unknown)

        try:
            result = json.loads((self.directory / f"{request_id}.result.json").read_text(encoding="utf-8"))
        except FileNotFoundError:
            # A crashed operator can leave a claim behind. A published result
            # still wins, but a claim alone must not keep a request alive forever.
            if time.time() >= request["expires_at"]:
                return {"request_id": request_id, "status": "expired"}
            claimed = (self.directory / f"{request_id}.claim").exists()
            return {
                "request_id": request_id,
                "status": "processing" if claimed else "pending",
                "expires_at": request["expires_at"],
            }
        return {**result, "request_id": request_id}
