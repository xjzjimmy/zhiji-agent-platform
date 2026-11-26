"""Console API proxy for the platform MCP gateway (sec-gateway admin).

The gateway is an independent service; these endpoints let Dify's native console
UI manage API keys / quota / audit / exposed tools without exposing the admin
token to the browser. Server-to-server calls use PLATFORM_GATEWAY_ADMIN_TOKEN.
"""

from __future__ import annotations

import os

from urllib.parse import quote

import httpx
from flask import Response, request, stream_with_context
from flask_restx import Resource

from controllers.console import console_ns
from controllers.console.wraps import account_initialization_required, setup_required
from libs.login import login_required


def _admin_base() -> str:
    # host.docker.internal is reachable from the api container and already allowed by ssrf_proxy
    return os.getenv("PLATFORM_GATEWAY_ADMIN_URL", "http://host.docker.internal:18100").rstrip("/")


def _admin_headers() -> dict[str, str]:
    return {"x-admin-token": os.getenv("PLATFORM_GATEWAY_ADMIN_TOKEN", "dev-admin-token")}


def _proxy(method: str, path: str):
    payload = request.get_json(silent=True) if method in ("POST", "PUT") else None
    try:
        with httpx.Client(timeout=30.0) as client:
            resp = client.request(method, _admin_base() + path, headers=_admin_headers(), json=payload)
    except Exception as exc:  # gateway unreachable
        return {"code": "gateway_unreachable", "message": str(exc)}, 502
    try:
        data = resp.json()
    except ValueError:
        data = {"raw": resp.text}
    return data, resp.status_code


@console_ns.route("/platform/gateway/status")
class PlatformGatewayStatusApi(Resource):
    @setup_required
    @login_required
    @account_initialization_required
    def get(self):
        return _proxy("GET", "/admin/status")


@console_ns.route("/platform/gateway/tools")
class PlatformGatewayToolsApi(Resource):
    @setup_required
    @login_required
    @account_initialization_required
    def get(self):
        return _proxy("GET", "/admin/tools")


@console_ns.route("/platform/gateway/keys")
class PlatformGatewayKeysApi(Resource):
    @setup_required
    @login_required
    @account_initialization_required
    def get(self):
        return _proxy("GET", "/admin/keys")

    @setup_required
    @login_required
    @account_initialization_required
    def post(self):
        return _proxy("POST", "/admin/keys")


@console_ns.route("/platform/gateway/keys/<string:key_id>")
class PlatformGatewayKeyApi(Resource):
    @setup_required
    @login_required
    @account_initialization_required
    def delete(self, key_id: str):
        return _proxy("DELETE", f"/admin/keys/{key_id}")


@console_ns.route("/platform/gateway/audit")
class PlatformGatewayAuditApi(Resource):
    @setup_required
    @login_required
    @account_initialization_required
    def get(self):
        return _proxy("GET", "/admin/audit")


@console_ns.route("/platform/gateway/tasks/<string:task_id>/files/<path:filename>")
class PlatformGatewayTaskFileApi(Resource):
    """Stream a Shannon task artifact (report/SARIF) from the gateway adapter."""

    @setup_required
    @login_required
    @account_initialization_required
    def get(self, task_id: str, filename: str):
        url = f"{_admin_base()}/admin/tasks/shannon/{task_id}/files/{quote(filename, safe='/')}"
        client = httpx.Client(timeout=120.0)
        try:
            upstream_request = client.build_request("GET", url, headers=_admin_headers())
            upstream = client.send(upstream_request, stream=True)
        except Exception as exc:
            client.close()
            return {"code": "gateway_unreachable", "message": str(exc)}, 502

        def generate():
            try:
                for chunk in upstream.iter_bytes():
                    yield chunk
            finally:
                upstream.close()
                client.close()

        headers = {
            key: upstream.headers[key]
            for key in ("content-type", "content-disposition")
            if key in upstream.headers
        }
        return Response(stream_with_context(generate()), status=upstream.status_code, headers=headers)
