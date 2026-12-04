"""Workspace administration of read-only file import destinations."""

from http import HTTPStatus

from flask_restx import Resource
from pydantic import BaseModel, Field, field_validator
from werkzeug.exceptions import Forbidden, NotFound

from controllers.common.schema import register_response_schema_models, register_schema_models
from controllers.console import console_ns
from controllers.console.flask_admission import console_account_admission
from controllers.console.wraps import model_validate
from core.helper.approved_url_import import normalize_origin
from extensions.ext_application_services import application_services
from fields.base import ResponseModel
from libs.helper import dump_response
from machinery.context import RequestContext
from services.errors.workspace import WorkspaceArchivedError, WorkspaceNotFoundError, WorkspaceUrlImportForbiddenError
from services.system_feature_service import SystemFeatureService


class UrlImportAllowlistPayload(BaseModel):
    origins: list[str] = Field(max_length=64, description="Exact HTTP(S) origins for file imports.")

    @field_validator("origins")
    @classmethod
    def validate_origins(cls, origins: list[str]) -> list[str]:
        """Normalize each entry and preserve the order of distinct origins."""
        return list(dict.fromkeys(normalize_origin(origin) for origin in origins))


class UrlImportAllowlistResponse(ResponseModel):
    origins: list[str]


register_schema_models(console_ns, UrlImportAllowlistPayload)
register_response_schema_models(console_ns, UrlImportAllowlistResponse)


@console_ns.route("/platform/url-import-allowlist")
class PlatformUrlImportAllowlistApi(Resource):
    @console_ns.response(HTTPStatus.OK, "Success", console_ns.models[UrlImportAllowlistResponse.__name__])
    @console_account_admission()
    def get(self, context: RequestContext):
        """Return the active workspace's list to an authorized administrator."""
        if not SystemFeatureService.is_url_import_allowlist_allowed():
            raise NotFound()
        try:
            origins = application_services().workspaces.management.url_import_origins(context)
        except WorkspaceUrlImportForbiddenError as error:
            raise Forbidden() from error
        except (WorkspaceNotFoundError, WorkspaceArchivedError) as error:
            raise NotFound() from error
        return dump_response(UrlImportAllowlistResponse, {"origins": list(origins)})

    @console_ns.expect(console_ns.models[UrlImportAllowlistPayload.__name__])
    @console_ns.response(HTTPStatus.OK, "Success", console_ns.models[UrlImportAllowlistResponse.__name__])
    @console_account_admission()
    @model_validate(UrlImportAllowlistPayload)
    def put(self, payload: UrlImportAllowlistPayload, context: RequestContext):
        """Persist the list for the active workspace and return the normalized origin values."""
        if not SystemFeatureService.is_url_import_allowlist_allowed():
            raise NotFound()
        try:
            origins = application_services().workspaces.management.replace_url_import_origins(
                context, tuple(payload.origins)
            )
        except WorkspaceUrlImportForbiddenError as error:
            raise Forbidden() from error
        except (WorkspaceNotFoundError, WorkspaceArchivedError) as error:
            raise NotFound() from error
        return dump_response(UrlImportAllowlistResponse, {"origins": list(origins)})
