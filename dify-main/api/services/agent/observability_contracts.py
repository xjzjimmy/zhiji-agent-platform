"""Framework-independent inputs and query port for Agent observability."""

from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from typing import Protocol

from machinery.context import RequestContext


class AgentObservabilityNotFoundError(Exception):
    """The requested Agent or its runtime App is unavailable in the admitted workspace."""


@dataclass(frozen=True, slots=True, kw_only=True)
class AgentLogQuery:
    page: int
    limit: int
    keyword: str | None
    statuses: tuple[str, ...]
    sources: tuple[str, ...]
    sort_by: str
    sort_order: str
    start: str | None
    end: str | None


@dataclass(frozen=True, slots=True, kw_only=True)
class AgentStatisticsQuery:
    source: str | None
    start: str | None
    end: str | None


class AgentSessionSource(StrEnum):
    WORKBENCH = "workbench"
    WEBAPP = "webapp"


class AgentSessionIdentity(StrEnum):
    SELF = "self"
    GUEST = "guest"
    AUTHENTICATED = "authenticated"
    UNKNOWN = "unknown"


class AgentTaskStatus(StrEnum):
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    CANCELED = "canceled"
    INTERRUPTED = "interrupted"


@dataclass(frozen=True, slots=True, kw_only=True)
class AgentTaskUpdate:
    """Absolute counters permit replay. Only a terminal event carries a result or a safe error."""

    tenant_id: str
    app_id: str
    message_id: str
    run_id: str
    started_at: datetime
    status: AgentTaskStatus = AgentTaskStatus.RUNNING
    calls: int = 0
    returned: int = 0
    result: str | None = None


@dataclass(frozen=True, slots=True, kw_only=True)
class AgentSessionFilters:
    page: int
    limit: int
    keyword: str | None
    source: AgentSessionSource | None
    identity: AgentSessionIdentity | None
    gateway_only: bool = False


class AgentObservability(Protocol):
    """Query a tenant-owned Agent's runtime logs and statistics."""

    def record_task(self, update: AgentTaskUpdate) -> None:
        """Serialize updates on the owning message. Never replace a different run or regress a terminal."""
        ...

    def list_sessions(self, context: RequestContext, agent_id: str, filters: AgentSessionFilters) -> dict[str, object]:
        """Return the manager's own workbench sessions and this Agent's published WebApp sessions."""
        ...

    def list_session_messages(
        self,
        context: RequestContext,
        agent_id: str,
        conversation_id: str,
        *,
        page: int,
        limit: int,
        task_id: str | None = None,
    ) -> dict[str, object]:
        """Read a chronological page from a conversation visible in this Agent's management scope."""
        ...

    def list_logs(self, context: RequestContext, agent_id: str, query: AgentLogQuery) -> dict[str, object]:
        """Return a detached page of matching conversations."""
        ...

    def list_log_messages(
        self, context: RequestContext, agent_id: str, conversation_id: str, query: AgentLogQuery
    ) -> dict[str, object]:
        """Return a detached page of matching messages for a conversation."""
        ...

    def list_log_sources(self, context: RequestContext, agent_id: str) -> dict[str, object]:
        """Return the Agent's available runtime sources."""
        ...

    def statistics(self, context: RequestContext, agent_id: str, query: AgentStatisticsQuery) -> dict[str, object]:
        """Return the requested summary in the admitted account's timezone."""
        ...
