"""Validate task observations. A reply can report progress but cannot attest to verification."""

from __future__ import annotations

import logging
from dataclasses import replace
from typing import Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from services.agent.observability_contracts import AgentObservability, AgentTaskStatus, AgentTaskUpdate

logger = logging.getLogger(__name__)

REPORT_MARKER = "<!--gateway-task "
MAX_REPORT_SIZE = 600


class AgentTaskRecorder:
    """One server-owned projection per accepted run. A disconnected chat is not a terminal event."""

    def __init__(self, store: AgentObservability, initial: AgentTaskUpdate) -> None:
        """Register the accepted run before its first model or tool event, without blocking chat on storage errors."""
        self._store = store
        self._state = initial
        self._save()

    def _save(self) -> None:
        """Write an absolute snapshot. A later event can recover a missed write without replaying the task."""
        try:
            self._store.record_task(self._state)
        except Exception:
            logger.exception(
                "Could not record Agent task run_id=%s message_id=%s", self._state.run_id, self._state.message_id
            )

    def observe(self, kind: str | None) -> None:
        """Count dispatched tools and their returns once per stream event, never text chunks or tool argument deltas."""
        if self._state.status == AgentTaskStatus.RUNNING and kind in {"function_tool_call", "function_tool_result"}:
            self._state = replace(
                self._state,
                calls=self._state.calls + int(kind == "function_tool_call"),
                returned=self._state.returned + int(kind == "function_tool_result"),
            )
            self._save()

    def finish(self, status: AgentTaskStatus, result: str | None = None) -> None:
        """Seal the first observed outcome. An interrupted stream has no confirmed result."""
        if self._state.status == AgentTaskStatus.RUNNING:
            self._state = replace(self._state, status=status, result=result)
            self._save()


class TaskReport(BaseModel):
    """One explicitly identified task. With no denominator, progress remains unknown."""

    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)

    task_id: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$")
    status: Literal["queued", "running", "paused", "succeeded", "failed", "canceled"]
    phase: str = Field(default="", max_length=80, pattern=r"^[^<>\r\n]*$")
    completed: int | None = Field(default=None, ge=0, le=10**12)
    total: int | None = Field(default=None, gt=0, le=10**12)

    @model_validator(mode="after")
    def validate_units(self) -> Self:
        """Accept a consistent count pair or neither value. Reject impossible percentages."""
        if self.total is None and self.completed is None:
            return self
        if self.total is None or self.completed is None or self.completed > self.total:
            raise ValueError("Expected 0 <= completed <= total")
        if self.status == "succeeded" and self.completed != self.total:
            raise ValueError("A completed task cannot have remaining units")
        return self


class VerifiedTaskReport(TaskReport):
    """An operations receipt for a visible conversation. Only receipts may reference an archived upload."""

    conversation_id: str = Field(min_length=1, max_length=64)
    reported_at: int = Field(gt=0)
    artifact_file_id: UUID | None = None


def parse_task_report(tail: str) -> TaskReport | None:
    """Accept only a bounded final machine-readable line. Ignore prose and malformed reports."""
    line = tail.rstrip().rsplit("\n", 1)[-1].strip()
    if len(line) > MAX_REPORT_SIZE or not line.startswith(REPORT_MARKER) or not line.endswith("-->"):
        return None
    try:
        return TaskReport.model_validate_json(line[len(REPORT_MARKER) : -3])
    except ValidationError:
        return None
