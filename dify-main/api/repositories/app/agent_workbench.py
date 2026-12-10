"""Scope workbench reads and writes to the selected Agent and the signed-in account."""

from sqlalchemy import and_, select
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from machinery.context import RequestContext
from models.enums import ConversationFromSource, InvokeFrom
from models.model import App, Conversation, Message
from repositories.app.agent_app_queries import get_roster_agent_app
from services.agent.errors import AgentNotFoundError
from services.errors.conversation import ConversationNotExistsError


def own_workbench_session_filter(account_id: str) -> ColumnElement[bool]:
    """Match the account's published console sessions; callers supply the App and live-row restrictions."""
    return and_(
        Conversation.from_account_id == account_id,
        Conversation.from_end_user_id.is_(None),
        Conversation.from_source == ConversationFromSource.CONSOLE,
        Conversation.invoke_from == InvokeFrom.EXPLORE,
    )


def resolve_workbench_app(
    session: Session, context: RequestContext, agent_id: str, conversation_id: str | None, parent_message_id: str | None
) -> App:
    """Resolve the active roster App and reject conversation or parent IDs outside the caller's published chat."""
    app = get_roster_agent_app(session, tenant_id=context.active_workspace_id, agent_id=agent_id)
    if app is None:
        raise AgentNotFoundError()
    if conversation_id is not None:
        # Console preview also uses an account identity. Only published workbench turns may be continued here.
        owned = session.scalar(
            select(Conversation.id).where(
                Conversation.app_id == app.id,
                Conversation.id == conversation_id,
                own_workbench_session_filter(context.account_id),
                Conversation.is_deleted.is_(False),
            )
        )
        if owned is None:
            raise ConversationNotExistsError()
    if parent_message_id and (
        conversation_id is None
        or session.scalar(
            select(Message.id).where(
                Message.id == parent_message_id, Message.app_id == app.id, Message.conversation_id == conversation_id
            )
        )
        is None
    ):
        raise ConversationNotExistsError()
    return app
