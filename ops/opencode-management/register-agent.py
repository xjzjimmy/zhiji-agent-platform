"""Register and verify OpenCode in the deployed 智己 management workspace.

Run from the Dify API container with its existing application environment.
Without --apply, inspect the current registration. Use --smoke after publishing.
"""

import argparse
import json
import logging
import os
import re
import uuid

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app_factory import create_app
from core.app.entities.app_invoke_entities import InvokeFrom
from core.entities.mcp_provider import MCPConfiguration
from core.model_manager import ModelManager
from extensions.ext_application_services import application_services
from extensions.ext_database import db
from graphon.model_runtime.entities.model_entities import ModelType
from machinery.context import RequestContext
from models.account import Account, Tenant, TenantAccountJoin
from models.agent import Agent, AgentScope
from models.agent_config_entities import AgentSoulConfig, AgentSoulModelConfig
from models.model import Message, MessageAgentThought
from models.provider_ids import ModelProviderID
from models.tools import MCPToolProvider
from repositories.app.agent_workbench import resolve_workbench_app
from services.agent.composer_service import AgentComposerService
from services.app_generate_service import AppGenerateService
from services.entities.agent_entities import ComposerSavePayload
from services.entities.app_entities import CreateAppParams
from services.tools.mcp_tools_manage_service import MCPToolManageService


BASE = "http://management-gateway:18100"
IDENTIFIER = "opencode"
PROVIDER_URL = BASE + "/agents/opencode/mcp"
NAME = "OpenCode"
ROLE = "代码审查"
DESCRIPTION = "通过 OpenCode 阅读并审查会话中提供的代码片段。"
TOOL_NAME = "opencode_review_code"
ICON = "🔍"
ICON_BACKGROUND = "#E2EFE8"
MCP_CONFIG = MCPConfiguration(timeout=10, sse_read_timeout=90)
SYSTEM_PROMPT = (
    "你是 OpenCode 代码审查助手。收到用户提供的代码片段后，调用 opencode_review_code，"
    "把片段完整传给 code，将语言和代码审查问题分别传给 language 和 question，"
    "然后根据该工具的实际结果回答用户。没有代码时，请用户粘贴片段。"
    "仅分析会话给出的代码文本。不能运行代码、读取设备或仓库、访问网址、扫描目标或生成漏洞利用步骤。"
    "工具返回错误时，报告错误并说明调用未完成。"
)


class RegistrationError(RuntimeError):
    pass


def require(condition, message):
    if not condition:
        raise RegistrationError(message)


def admin(method, path, **options):
    with httpx.Client(trust_env=False, timeout=10, follow_redirects=False) as client:
        response = client.request(
            method,
            BASE + path,
            headers={
                "x-admin-token": os.environ["PLATFORM_GATEWAY_ADMIN_TOKEN"],
                "X-OpenCode-Registration": "1",
            },
            **options,
        )
        response.raise_for_status()
        return response.json()


def provider_row(session, tenant_id):
    return session.scalars(
        select(MCPToolProvider).where(
            MCPToolProvider.tenant_id == tenant_id,
            MCPToolProvider.server_identifier == IDENTIFIER,
        )
    ).one_or_none()


def require_tool(tools):
    catalog = {item["name"]: item for item in tools}
    require(set(catalog) == {TOOL_NAME}, "Unexpected MCP tool inventory.")
    schema = catalog[TOOL_NAME]["inputSchema"]
    require(
        schema.get("type") == "object"
        and set(schema.get("required", [])) == {"code"}
        and set(schema.get("properties", {})) == {"code", "language", "question"}
        and all(
            field.get("type") == "string" for field in schema["properties"].values()
        ),
        "Unexpected OpenCode MCP input schema.",
    )


def register_provider(tenant_id, owner_id, apply):
    key_name = f"zhiji-management/{tenant_id}/{IDENTIFIER}"
    keys = [
        key
        for key in admin("GET", "/admin/keys")["keys"]
        if not key["revoked"] and key["name"] == key_name
    ]
    with Session(db.engine) as session:
        row = provider_row(session, tenant_id)
        if row is None:
            require(
                not keys,
                "An active OpenCode key already exists without a matching provider.",
            )
            if not apply:
                return None
            provider_id = None
        else:
            provider_id = row.id
            entity = row.to_entity()
            require(
                row.name == NAME and entity.decrypt_server_url() == PROVIDER_URL,
                "An existing MCP provider uses the OpenCode identifier with another destination.",
            )
            require(
                len(keys) == 1 and keys[0]["scopes"] == [IDENTIFIER],
                "OpenCode key scope does not match.",
            )
            headers = entity.decrypt_headers()
            require(
                row.encrypted_headers
                and headers.get("Authorization", "").startswith(
                    "Bearer " + keys[0]["prefix"]
                ),
                "The saved OpenCode credential does not match its scoped gateway key.",
            )
    created_key = None
    committed = False
    try:
        if provider_id is None:
            created_key = admin(
                "POST", "/admin/keys", json={"name": key_name, "scopes": [IDENTIFIER]}
            )
            require(
                created_key["scopes"] == [IDENTIFIER],
                "The gateway returned an unexpected key scope.",
            )
            headers = {"Authorization": "Bearer " + created_key["key"]}
        discovered = MCPToolManageService.reconnect_with_url(
            server_url=PROVIDER_URL,
            headers=headers,
            timeout=MCP_CONFIG.timeout,
            sse_read_timeout=MCP_CONFIG.sse_read_timeout,
        )
        require(
            discovered.authed,
            "The platform could not authenticate to the OpenCode MCP endpoint.",
        )
        require_tool(json.loads(discovered.tools))
        with Session(db.engine) as session, session.begin():
            if provider_id is None:
                MCPToolManageService(session).create_provider(
                    tenant_id=tenant_id,
                    user_id=owner_id,
                    name=NAME,
                    server_url=PROVIDER_URL,
                    server_identifier=IDENTIFIER,
                    headers=headers,
                    icon=ICON,
                    icon_type="emoji",
                    icon_background=ICON_BACKGROUND,
                    configuration=MCP_CONFIG,
                )
            row = provider_row(session, tenant_id)
            require(row is not None, "OpenCode MCP provider was not persisted.")
            require(
                row.encrypted_headers and row.to_entity().decrypt_headers() == headers,
                "The OpenCode credential was not saved in the platform vault.",
            )
            if apply:
                row.authed, row.tools = True, discovered.tools
            else:
                require(
                    row.authed,
                    "The workspace's OpenCode MCP provider is not authenticated.",
                )
                require_tool(row.tool_dict)
            provider_id = row.id
        committed = True
        return provider_id
    finally:
        if created_key is not None and not committed:
            admin("DELETE", f"/admin/keys/{created_key['id']}")


def default_model(tenant_id):
    provider, model = ModelManager.for_tenant(tenant_id=tenant_id).get_default_provider_model_name(
        tenant_id, ModelType.LLM
    )
    require(provider and model, "The workspace has no configured language model for the OpenCode Agent.")
    return AgentSoulModelConfig(
        plugin_id=ModelProviderID(provider).plugin_id, model_provider=provider, model=model
    )


def expected_soul(provider_id, model):
    return AgentSoulConfig.model_validate(
        {
            "prompt": {"system_prompt": SYSTEM_PROMPT},
            "tools": {
                "dify_tools": [
                    {
                        "provider_type": "mcp",
                        "provider_id": provider_id,
                        "tool_name": TOOL_NAME,
                        "enabled": True,
                        "credential_type": "unauthorized",
                    }
                ]
            },
            "model": model,
        }
    )


def roster_agent(session, tenant_id):
    return session.scalars(
        select(Agent).where(
            Agent.tenant_id == tenant_id,
            Agent.scope == AgentScope.ROSTER,
            Agent.name == NAME,
        )
    ).one_or_none()


def register_agent(tenant_id, owner_id, provider_id, apply):
    with Session(db.engine) as session:
        row = roster_agent(session, tenant_id)
        agent_id = row.id if row else None
    if agent_id is None:
        if not apply:
            return None
        model = default_model(tenant_id)
        context = RequestContext(
            request_id=str(uuid.uuid4()),
            trace_id=None,
            account_id=owner_id,
            active_workspace_id=tenant_id,
        )
        detail = application_services().agent_apps.collection.create(
            context,
            CreateAppParams(
                mode="agent",
                name=NAME,
                description=DESCRIPTION,
                agent_role=ROLE,
                icon_type="emoji",
                icon=ICON,
                icon_background=ICON_BACKGROUND,
            ),
        )
        agent_id = detail.agent_id
    else:
        model = None

    with Session(db.engine) as session, session.begin():
        row = session.scalars(
            select(Agent)
            .where(Agent.id == agent_id, Agent.tenant_id == tenant_id)
            .with_for_update()
        ).one()
        require(
            row.created_by == owner_id
            and row.role == ROLE
            and row.description == DESCRIPTION,
            "A different agent already uses the OpenCode name.",
        )
        state = AgentComposerService.load_agent_composer(
            session=session, tenant_id=tenant_id, agent_id=agent_id
        )
        current = AgentSoulConfig.model_validate(state["agent_soul"])
        target = expected_soul(
            provider_id, current.model or model or default_model(tenant_id)
        )
        if current != target:
            require(
                apply
                and not state["active_config_is_published"]
                and current == AgentSoulConfig(model=current.model),
                "The existing OpenCode draft was edited or published with a different configuration.",
            )
            AgentComposerService.save_agent_composer(
                session=session,
                tenant_id=tenant_id,
                agent_id=agent_id,
                account_id=owner_id,
                payload=ComposerSavePayload(
                    variant="agent_app",
                    save_strategy="save_to_current_version",
                    agent_soul=target,
                ),
            )
        if not state["active_config_is_published"]:
            require(apply, "OpenCode agent has not been published.")
            AgentComposerService.publish_agent_app_draft(
                session=session,
                tenant_id=tenant_id,
                agent_id=agent_id,
                account_id=owner_id,
                version_note="接入 OpenCode",
            )
    with Session(db.engine) as session:
        state = AgentComposerService.load_agent_composer(
            session=session, tenant_id=tenant_id, agent_id=agent_id
        )
        require(
            state["active_config_is_published"]
            and AgentSoulConfig.model_validate(state["agent_soul"]) == target,
            "The published OpenCode agent did not retain the expected configuration.",
        )
    return agent_id


def smoke(app, tenant_id, owner_id, agent_id):
    context = RequestContext(
        request_id=str(uuid.uuid4()),
        trace_id=None,
        account_id=owner_id,
        active_workspace_id=tenant_id,
    )
    query = (
        "请用 OpenCode 工具审查这段 JavaScript，说明最后打印什么。"
        "请在审查结果与计算一致时，保留 ZHIJI_OPENCODE_ 与十进制计算值拼成的标记。"
        "\n\nconst fees = [12, 19, 11];\nconsole.log(fees.reduce((sum, fee) => sum + fee, 0));"
    )
    answer = []
    conversation_id = None
    completed = False
    with app.test_request_context(
        f"/console/api/agent/{agent_id}/workbench/chat-messages", method="POST"
    ):
        with Session(db.engine) as session:
            account = session.get(Account, owner_id)
            runtime_app = resolve_workbench_app(session, context, agent_id, None, None)
            stream = AppGenerateService.generate(
                session=session,
                app_model=runtime_app,
                user=account,
                args={"inputs": {}, "query": query, "retriever_from": "explore_app"},
                invoke_from=InvokeFrom.EXPLORE,
                streaming=True,
            )
            for chunk in stream:
                for line in chunk.splitlines():
                    if not line.startswith("data: "):
                        continue
                    event = json.loads(line[6:])
                    if event.get("event") == "error":
                        code = str(event.get("code") or "unknown")
                        code = code if re.fullmatch(r"[a-z0-9_]+", code) else "unknown"
                        raise RegistrationError(
                            f"The published workbench run reported an error ({code})."
                        )
                    conversation_id = event.get("conversation_id") or conversation_id
                    if event.get("event") == "message":
                        answer.append(event.get("answer", ""))
                    if event.get("event") == "message_end":
                        completed = True
                        break
                if completed:
                    break
    require(conversation_id, "The workbench run did not produce a conversation.")
    with Session(db.engine) as session:
        message = session.scalars(
            select(Message).where(Message.conversation_id == conversation_id)
        ).one()
        thoughts = session.scalars(
            select(MessageAgentThought).where(
                MessageAgentThought.message_id == message.id
            )
        )
        tool_session = None
        for thought in thoughts:
            if TOOL_NAME in (thought.tool or "") and thought.observation:
                tool_session = re.search(r"\bses_[A-Za-z0-9_-]+\b", thought.observation)
                if tool_session:
                    break
        require(
            tool_session,
            "The workbench conversation has no live OpenCode session in its tool result.",
        )
        require(
            "ZHIJI_OPENCODE_42" in "".join(answer)
            or "ZHIJI_OPENCODE_42" in (message.answer or ""),
            "The workbench conversation did not return the expected review marker.",
        )
    print(
        json.dumps(
            {
                "conversation_id": conversation_id,
                "tool": TOOL_NAME,
                "opencode_session_id": tool_session.group(),
                "result": "ZHIJI_OPENCODE_42",
            }
        ),
        flush=True,
    )


def main(apply, run_smoke):
    require(
        os.environ.get("PLATFORM_GATEWAY_ADMIN_URL") == BASE,
        "This is not the 智己 management API container.",
    )
    status = admin("GET", "/admin/status")
    require(
        all(item["id"] != IDENTIFIER for item in status["assets"]),
        "The management gateway still exposes OpenCode as a public asset.",
    )
    _, app = create_app()
    with app.app_context():
        with Session(db.engine) as session:
            tenant_id = session.scalars(select(Tenant.id)).one()
            owner_id = session.scalars(
                select(TenantAccountJoin.account_id).where(
                    TenantAccountJoin.tenant_id == tenant_id,
                    TenantAccountJoin.role == "owner",
                )
            ).one()
        provider_id = register_provider(tenant_id, owner_id, apply)
        agent_id = (
            register_agent(tenant_id, owner_id, provider_id, apply)
            if provider_id
            else None
        )
        print(
            json.dumps(
                {
                    "agent": NAME,
                    "agent_id": agent_id,
                    "provider_id": provider_id,
                    "published": bool(agent_id),
                },
                ensure_ascii=False,
            ),
            flush=True,
        )
        if run_smoke:
            require(
                agent_id,
                "OpenCode must be published before running the workbench smoke test.",
            )
            smoke(app, tenant_id, owner_id, agent_id)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--smoke", action="store_true")
    args = parser.parse_args()
    logging.disable(logging.CRITICAL)
    try:
        main(args.apply, args.smoke)
    except RegistrationError as error:
        raise SystemExit(str(error)) from None
    except Exception as error:
        raise SystemExit(
            f"OpenCode registration failed: {type(error).__name__}"
        ) from None
