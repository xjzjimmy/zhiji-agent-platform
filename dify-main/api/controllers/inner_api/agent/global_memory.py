"""Trusted Agent access to a workspace member's cross-session memory."""

from http import HTTPStatus
from uuid import UUID

from flask import request
from flask_restx import Resource
from pydantic import BaseModel, ConfigDict, ValidationError
from sqlalchemy.exc import SQLAlchemyError

from controllers.common.errors import InvalidArgumentError, NotFoundError
from controllers.common.schema import query_params_from_model, register_response_schema_models, register_schema_models
from controllers.inner_api import inner_api_ns
from controllers.inner_api.wraps import agent_inner_api_only
from extensions.ext_application_services import application_services
from fields.base import ResponseModel
from libs.exception import BaseHTTPException
from services.agent.global_memory import (
    GlobalMemoryAction,
    GlobalMemoryLimitError,
    GlobalMemoryNote,
    GlobalMemoryScope,
    GlobalMemoryService,
    GlobalMemoryUnavailableError,
)


class AgentGlobalMemoryQuery(BaseModel):
    tenant_id: UUID
    account_id: UUID

    model_config = ConfigDict(extra="forbid")


class AgentGlobalMemoryUpdatePayload(AgentGlobalMemoryQuery):
    action: GlobalMemoryAction
    note: GlobalMemoryNote


class AgentGlobalMemoryResponse(ResponseModel):
    notes: list[str]


class AgentGlobalMemoryUpdateResponse(AgentGlobalMemoryResponse):
    changed: bool


class AgentGlobalMemoryUnavailableHttpError(BaseHTTPException):
    error_code = "global_memory_unavailable"
    description = "Global memory is temporarily unavailable."
    code = HTTPStatus.SERVICE_UNAVAILABLE


class AgentGlobalMemoryLimitHttpError(BaseHTTPException):
    error_code = "global_memory_full"
    description = "Global memory is full. Forget a saved note before adding another."
    code = HTTPStatus.CONFLICT


register_schema_models(inner_api_ns, AgentGlobalMemoryUpdatePayload)
register_response_schema_models(inner_api_ns, AgentGlobalMemoryResponse, AgentGlobalMemoryUpdateResponse)


def _admit_scope(query: AgentGlobalMemoryQuery) -> GlobalMemoryScope:
    """Resolve a bound workspace membership before any memory store operation."""
    try:
        role = application_services().workspaces.members.get_role(str(query.tenant_id), str(query.account_id))
    except SQLAlchemyError:
        raise AgentGlobalMemoryUnavailableHttpError() from None
    if role is None:
        raise NotFoundError("Workspace membership was not found.")
    return GlobalMemoryScope(tenant_id=query.tenant_id, account_id=query.account_id)


@inner_api_ns.route("/agent/global-memory")
class AgentGlobalMemoryApi(Resource):
    @agent_inner_api_only
    @inner_api_ns.doc("inner_agent_global_memory_get", params=query_params_from_model(AgentGlobalMemoryQuery))
    @inner_api_ns.response(200, "Saved memory notes", inner_api_ns.models[AgentGlobalMemoryResponse.__name__])
    def get(self) -> dict[str, object]:
        """Return saved notes after admitting the workspace and account."""
        try:
            query = AgentGlobalMemoryQuery.model_validate(request.args.to_dict(flat=True))
        except ValidationError:
            raise InvalidArgumentError("Invalid global memory owner.") from None
        scope = _admit_scope(query)
        try:
            notes = GlobalMemoryService().read(scope)
        except GlobalMemoryUnavailableError:
            raise AgentGlobalMemoryUnavailableHttpError() from None
        return AgentGlobalMemoryResponse(notes=list(notes)).model_dump(mode="json")

    @agent_inner_api_only
    @inner_api_ns.doc("inner_agent_global_memory_update")
    @inner_api_ns.expect(inner_api_ns.models[AgentGlobalMemoryUpdatePayload.__name__])
    @inner_api_ns.response(200, "Updated memory notes", inner_api_ns.models[AgentGlobalMemoryUpdateResponse.__name__])
    def post(self) -> dict[str, object]:
        """Remember or forget one exact note for an admitted workspace member."""
        request.max_content_length = 16 * 1024
        try:
            payload = AgentGlobalMemoryUpdatePayload.model_validate(request.get_json(silent=True))
        except ValidationError:
            raise InvalidArgumentError("Invalid global memory update.") from None
        scope = _admit_scope(payload)
        try:
            result = GlobalMemoryService().update(scope=scope, action=payload.action, note=payload.note)
        except GlobalMemoryLimitError:
            raise AgentGlobalMemoryLimitHttpError() from None
        except GlobalMemoryUnavailableError:
            raise AgentGlobalMemoryUnavailableHttpError() from None
        return AgentGlobalMemoryUpdateResponse(notes=list(result.notes), changed=result.changed).model_dump(mode="json")
