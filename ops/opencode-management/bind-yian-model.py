"""Publish a workspace-owned Yian route only for the 智己 OpenCode Agent."""

import argparse
import json
import logging
import os
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app_factory import create_app
from core.model_manager import ModelManager
from extensions.ext_database import db
from graphon.model_runtime.entities.model_entities import ModelType
from models.account import Tenant, TenantAccountJoin
from models.agent import Agent, AgentScope
from models.agent_config_entities import AgentSoulConfig
from models.provider import ProviderModel, ProviderModelCredential
from models.provider_ids import ModelProviderID
from models.tools import MCPToolProvider
from services.agent.composer_service import AgentComposerService
from services.entities.agent_entities import ComposerSavePayload
from services.model_provider.service import ModelProviderService


AGENT_ID = "01a2404f-c42c-7915-8954-7f55bcef35cd"
NAME = "OpenCode"
ROLE = "代码审查"
DESCRIPTION = "通过 OpenCode 阅读并审查会话中提供的代码片段。"
GATEWAY = "http://management-gateway:18100"
MCP_URL = GATEWAY + "/agents/opencode/mcp"
TOOL_NAME = "opencode_review_code"
PROVIDER_PLUGIN = "langgenius/openai_api_compatible"
SOURCE_MODEL = "Yian"
SOURCE_ENDPOINT = "http://192.168.8.183:33333/v1"
MODEL_ALIAS = "OpenCode-Yian"
RELAY_ENDPOINT = "http://host.docker.internal:33334/v1"
CREDENTIAL_NAME = "Zhiji OpenCode Yian relay"


class BindingError(RuntimeError):
    pass


def require(condition, message):
    if not condition:
        raise BindingError(message)


def verified_agent(session, tenant_id, owner_id, agent_id):
    agent = session.scalars(
        select(Agent)
        .where(
            Agent.id == agent_id,
            Agent.tenant_id == tenant_id,
            Agent.scope == AgentScope.ROSTER,
        )
        .with_for_update()
    ).one_or_none()
    require(
        agent
        and agent.name == NAME
        and agent.role == ROLE
        and agent.description == DESCRIPTION
        and agent.created_by == owner_id,
        "The agent identity does not match the published 智己 OpenCode integration.",
    )
    provider = session.scalars(
        select(MCPToolProvider).where(
            MCPToolProvider.tenant_id == tenant_id,
            MCPToolProvider.server_identifier == "opencode",
        )
    ).one_or_none()
    require(
        provider
        and provider.authed
        and provider.to_entity().decrypt_server_url() == MCP_URL,
        "The OpenCode MCP provider is missing or points elsewhere.",
    )
    state = AgentComposerService.load_agent_composer(
        session=session, tenant_id=tenant_id, agent_id=agent_id
    )
    require(
        state["active_config_is_published"],
        "The OpenCode agent must be published and free of draft changes.",
    )
    soul = AgentSoulConfig.model_validate(state["agent_soul"])
    tools = soul.tools.dify_tools
    require(
        len(tools) == 1
        and tools[0].provider_type == "mcp"
        and tools[0].provider_id == provider.id
        and tools[0].tool_name == TOOL_NAME
        and tools[0].enabled
        and not soul.tools.cli_tools,
        "OpenCode is not bound solely to its code-review MCP tool.",
    )
    require(
        soul.model
        and soul.model.model in (SOURCE_MODEL, MODEL_ALIAS)
        and soul.model.plugin_id == PROVIDER_PLUGIN
        and ModelProviderID(soul.model.model_provider).plugin_id == PROVIDER_PLUGIN,
        "The OpenCode agent is using an unexpected model provider or model.",
    )
    return agent, soul


def credentials_for(tenant_id, provider, model):
    instance = ModelManager.for_tenant(tenant_id=tenant_id).get_model_instance(
        tenant_id=tenant_id,
        provider=provider,
        model_type=ModelType.LLM,
        model=model,
        require_custom_credentials=True,
    )
    return instance.credentials.copy()


def register_alias(tenant_id, provider):
    original = credentials_for(tenant_id, provider, SOURCE_MODEL)
    require(
        (original.get("endpoint_url") or "").rstrip("/") == SOURCE_ENDPOINT
        and original.get("api_key"),
        "The existing workspace-owned Yian credential has an unexpected endpoint or lacks a key.",
    )
    alias = original.copy()
    # The private relay translates the distinct model ID to the existing upstream ID.
    alias.pop("endpoint_model_name", None)
    alias["display_name"] = MODEL_ALIAS
    alias["endpoint_url"] = RELAY_ENDPOINT
    with Session(db.engine) as session:
        model = session.scalars(
            select(ProviderModel).where(
                ProviderModel.tenant_id == tenant_id,
                ProviderModel.provider_name == provider,
                ProviderModel.model_name == MODEL_ALIAS,
                ProviderModel.model_type == ModelType.LLM,
            )
        ).one_or_none()
        if model is not None:
            credential = (
                session.get(ProviderModelCredential, model.credential_id)
                if model.credential_id
                else None
            )
            require(
                model.is_valid
                and credential
                and credential.tenant_id == tenant_id
                and credential.provider_name == provider
                and credential.model_name == MODEL_ALIAS
                and credential.model_type == ModelType.LLM
                and credential.credential_name == CREDENTIAL_NAME,
                "A different credential already owns the OpenCode-Yian alias.",
            )
    if model is None:
        ModelProviderService().create_model_credential(
            tenant_id=tenant_id,
            provider=provider,
            model_type=ModelType.LLM.value,
            model=MODEL_ALIAS,
            credentials=alias,
            credential_name=CREDENTIAL_NAME,
        )
    saved = credentials_for(tenant_id, provider, MODEL_ALIAS)
    require(
        (saved.get("endpoint_url") or "").rstrip("/") == RELAY_ENDPOINT
        and saved.get("api_key") == original["api_key"]
        and saved.get("endpoint_model_name") in (None, "", MODEL_ALIAS),
        "The saved OpenCode-Yian credential does not match the dedicated route.",
    )


def main(agent_id):
    require(
        os.environ.get("PLATFORM_GATEWAY_ADMIN_URL") == GATEWAY,
        "This is not the 智己 management API container.",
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
            _, soul = verified_agent(session, tenant_id, owner_id, agent_id)
            provider = soul.model.model_provider
        register_alias(tenant_id, provider)

        with Session(db.engine) as session, session.begin():
            agent, current = verified_agent(session, tenant_id, owner_id, agent_id)
            require(
                current.model.model_provider == provider,
                "The agent model provider changed during registration.",
            )
            changed = current.model.model != MODEL_ALIAS
            if changed:
                target = current.model_copy(
                    update={
                        "model": current.model.model_copy(
                            update={"model": MODEL_ALIAS, "credential_ref": None}
                        )
                    }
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
                AgentComposerService.publish_agent_app_draft(
                    session=session,
                    tenant_id=tenant_id,
                    agent_id=agent_id,
                    account_id=owner_id,
                    version_note="OpenCode 专用模型路由",
                )
            version_id = agent.active_config_snapshot_id
        with Session(db.engine) as session:
            _, current = verified_agent(session, tenant_id, owner_id, agent_id)
            require(
                current.model.model == MODEL_ALIAS,
                "The published Agent did not retain the dedicated model.",
            )
        print(
            json.dumps(
                {
                    "agent_id": agent_id,
                    "model": MODEL_ALIAS,
                    "version_id": version_id,
                    "published": changed,
                }
            )
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--agent-id", type=UUID, default=AGENT_ID)
    args = parser.parse_args()
    logging.disable(logging.CRITICAL)
    try:
        main(str(args.agent_id))
    except BindingError as error:
        raise SystemExit(str(error)) from None
    except Exception as error:
        raise SystemExit(
            f"OpenCode model binding failed: {type(error).__name__}"
        ) from None
