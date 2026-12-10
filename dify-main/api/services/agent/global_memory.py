"""Persist the Native-style MEMORY.md separately for each workspace account."""

import json
from contextlib import AbstractContextManager
from dataclasses import dataclass
from enum import StrEnum
from typing import Annotated, Protocol
from uuid import UUID

from pydantic import StringConstraints, TypeAdapter
from redis.exceptions import RedisError

from extensions.ext_redis import redis_client
from extensions.ext_storage import storage

GlobalMemoryNote = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1_000)]

_HEADER = "# Global Memory"
_MAX_NOTES = 32
_MAX_DOCUMENT_BYTES = 16 * 1024
_NOTES = TypeAdapter(tuple[GlobalMemoryNote, ...])


class GlobalMemoryAction(StrEnum):
    REMEMBER = "remember"
    FORGET = "forget"


class GlobalMemoryLimitError(Exception):
    """The account's global memory is full."""


class GlobalMemoryUnavailableError(Exception):
    """Memory storage or its write lock is unavailable."""


@dataclass(frozen=True, slots=True)
class GlobalMemoryScope:
    """A workspace membership admitted by the caller, with IDs safe for object keys."""

    tenant_id: UUID
    account_id: UUID

    @property
    def storage_key(self) -> str:
        """Derive this member's storage path from canonical UUIDs."""
        return f"agent-global-memory/{self.tenant_id}/{self.account_id}/MEMORY.md"


@dataclass(frozen=True, slots=True)
class GlobalMemoryUpdate:
    notes: tuple[str, ...]
    changed: bool


class _Storage(Protocol):
    def load_once(self, filename: str) -> bytes: ...

    def save(self, filename: str, data: bytes) -> None: ...


class _LockFactory(Protocol):
    def __call__(self, name: str, *, timeout: float, blocking_timeout: float) -> AbstractContextManager[object]: ...


class GlobalMemoryService:
    """Read and update one bounded memory document for an admitted account."""

    def __init__(self, *, backend: _Storage = storage, lock_factory: _LockFactory = redis_client.lock) -> None:
        self._backend = backend
        self._lock_factory = lock_factory

    def read(self, scope: GlobalMemoryScope) -> tuple[str, ...]:
        """Return notes for an admitted member in insertion order, or no notes before the first write."""
        try:
            document = self._backend.load_once(scope.storage_key)
            if len(document) > _MAX_DOCUMENT_BYTES:
                raise ValueError("Oversized global memory document")
            header, *lines = document.decode("utf-8").split("\n")
            bullets = [line for line in lines if line]
            if header != _HEADER or len(bullets) > _MAX_NOTES or any(not line.startswith("- ") for line in bullets):
                raise ValueError("Invalid global memory document")
            return _NOTES.validate_python([json.loads(line[2:]) for line in bullets])
        except FileNotFoundError:
            return ()
        except Exception:
            raise GlobalMemoryUnavailableError("Unable to read global memory") from None

    def update(
        self, *, scope: GlobalMemoryScope, action: GlobalMemoryAction, note: GlobalMemoryNote
    ) -> GlobalMemoryUpdate:
        """Apply a validated note to an admitted account, serializing concurrent writers for that account."""
        try:
            with self._lock_factory(f"lock:{scope.storage_key}", timeout=90, blocking_timeout=3):
                notes = self.read(scope)
                if action is GlobalMemoryAction.REMEMBER:
                    updated = notes if note in notes else (*notes, note)
                else:
                    updated = tuple(stored for stored in notes if stored != note)
                changed = updated != notes
                if changed:
                    self._save(scope, updated)
                return GlobalMemoryUpdate(notes=updated, changed=changed)
        except (RedisError, RuntimeError):
            raise GlobalMemoryUnavailableError("Unable to lock global memory") from None

    def _save(self, scope: GlobalMemoryScope, notes: tuple[str, ...]) -> None:
        """Write one bounded Markdown document, escaping each note for exact round trips."""
        lines = [_HEADER, "", *(f"- {json.dumps(note, ensure_ascii=False)}" for note in notes), ""]
        document = "\n".join(lines).encode("utf-8")
        if len(notes) > _MAX_NOTES or len(document) > _MAX_DOCUMENT_BYTES:
            raise GlobalMemoryLimitError("Global memory is full")
        try:
            self._backend.save(scope.storage_key, document)
        except Exception:
            raise GlobalMemoryUnavailableError("Unable to save global memory") from None
