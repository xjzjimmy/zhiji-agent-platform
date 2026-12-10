"""Snapshot message data in the caller's session before file or extra-content I/O."""

from collections.abc import Iterable, Mapping, Sequence
from copy import deepcopy
from typing import cast

from pydantic import JsonValue
from sqlalchemy import select
from sqlalchemy.orm import Session

from models.account import Account
from models.enums import FeedbackFromSource
from models.model import (
    AppAnnotationHitHistory,
    Message,
    MessageAgentThought,
    MessageAnnotation,
    MessageFeedback,
    MessageFile,
)
from services.entities.message_entities import (
    ConsoleMessageFeedbackRecord,
    ConsoleMessageRecord,
    MessageAccountRecord,
    MessageAgentThoughtRecord,
    MessageAnnotationHitRecord,
    MessageAnnotationRecord,
    MessageFileReference,
    MessageInputValue,
    MessageRating,
    MessageRecord,
    MessageSource,
)


def snapshot_message(*, message: Message, session: Session) -> MessageSource[MessageRecord]:
    """Borrow the caller's session and return detached data plus raw file references."""
    record = _message_record(
        message=message,
        feedback=message.user_feedback_with_session(session=session),
        thoughts=message.agent_thoughts_with_session(session=session),
    )
    files = session.scalars(select(MessageFile).where(MessageFile.message_id == message.id))
    return _message_source(record=record, files=files)


def snapshot_console_message(*, message: Message, session: Session) -> MessageSource[ConsoleMessageRecord]:
    """Materialize Console fields without restoring files or signing URLs."""
    return snapshot_console_messages(messages=(message,), session=session)[0]


def snapshot_console_messages(
    *, messages: Sequence[Message], session: Session
) -> tuple[MessageSource[ConsoleMessageRecord], ...]:
    """Batch related rows for already-admitted messages and return detached snapshots in input order."""
    if not messages:
        return ()

    message_ids = [message.id for message in messages]
    files_by_message = _group_by_message(
        session.scalars(select(MessageFile).where(MessageFile.message_id.in_(message_ids)))
    )
    thoughts_by_message = _group_by_message(
        session.scalars(
            select(MessageAgentThought)
            .where(MessageAgentThought.message_id.in_(message_ids))
            .order_by(MessageAgentThought.position)
        )
    )
    feedbacks_by_message = _group_by_message(
        session.scalars(select(MessageFeedback).where(MessageFeedback.message_id.in_(message_ids)))
    )

    annotations_by_message: dict[str, MessageAnnotation] = {}
    for annotation in session.scalars(select(MessageAnnotation).where(MessageAnnotation.message_id.in_(message_ids))):
        if annotation.message_id is not None:
            annotations_by_message.setdefault(annotation.message_id, annotation)

    hits_by_message: dict[str, MessageAnnotation | None] = {}
    for message_id, annotation in session.execute(
        select(AppAnnotationHitHistory.message_id, MessageAnnotation)
        .select_from(AppAnnotationHitHistory)
        .outerjoin(MessageAnnotation, MessageAnnotation.id == AppAnnotationHitHistory.annotation_id)
        .where(AppAnnotationHitHistory.message_id.in_(message_ids))
    ):
        hits_by_message.setdefault(message_id, annotation)

    account_ids = {
        feedback.from_account_id
        for feedbacks in feedbacks_by_message.values()
        for feedback in feedbacks
        if feedback.from_account_id is not None
    }
    account_ids.update(annotation.account_id for annotation in annotations_by_message.values())
    account_ids.update(annotation.account_id for annotation in hits_by_message.values() if annotation is not None)
    accounts = (
        {
            account.id: MessageAccountRecord(id=account.id, name=account.name, email=account.email)
            for account in session.scalars(select(Account).where(Account.id.in_(account_ids)))
        }
        if account_ids
        else {}
    )

    return tuple(
        _message_source(
            record=_console_message_record(
                message=message,
                thoughts=thoughts_by_message.get(message.id, ()),
                feedbacks=feedbacks_by_message.get(message.id, ()),
                annotation=annotations_by_message.get(message.id),
                annotation_hit=hits_by_message.get(message.id),
                accounts=accounts,
            ),
            files=files_by_message.get(message.id, ()),
        )
        for message in messages
    )


def _group_by_message[RowT: (MessageFile, MessageAgentThought, MessageFeedback)](
    rows: Iterable[RowT],
) -> dict[str, list[RowT]]:
    """Index related rows by message ID, retaining database order within each message."""
    rows_by_message: dict[str, list[RowT]] = {}
    for row in rows:
        rows_by_message.setdefault(row.message_id, []).append(row)
    return rows_by_message


def _message_source[RecordT: MessageRecord](*, record: RecordT, files: Iterable[MessageFile]) -> MessageSource[RecordT]:
    """Snapshot file references without restoring files or signing URLs."""
    return MessageSource(
        record=record,
        files=tuple(
            MessageFileReference(
                id=file.id,
                type=file.type.value,
                transfer_method=file.transfer_method.value,
                url=file.url,
                upload_file_id=file.upload_file_id,
                belongs_to=file.belongs_to.value if file.belongs_to is not None else None,
            )
            for file in files
        ),
    )


def _message_record(
    *, message: Message, feedback: MessageFeedback | None, thoughts: Sequence[MessageAgentThought]
) -> MessageRecord:
    """Snapshot a message and its related feedback and thoughts from loaded rows."""
    # Snapshot stored JSON; restoration and URL signing belong to the query
    # service's file adapter after this database session has closed.
    inputs = deepcopy(cast(dict[str, MessageInputValue], message._inputs))
    return MessageRecord(
        id=message.id,
        conversation_id=message.conversation_id,
        parent_message_id=message.parent_message_id,
        inputs=inputs,
        query=message.query,
        answer=message.answer,
        feedback=MessageRating(rating=feedback.rating.value) if feedback is not None else None,
        retriever_resources=cast(list[dict[str, JsonValue]] | None, message.retriever_resources),
        created_at=message.created_at,
        agent_thoughts=[_thought_record(thought) for thought in thoughts],
        message_files=[],
        message_tokens=message.message_tokens,
        answer_tokens=message.answer_tokens,
        provider_response_latency=message.provider_response_latency,
        total_price=message.total_price,
        currency=message.currency,
        status=message.status.value,
        error=message.error,
        metadata=cast(JsonValue, message.message_metadata_dict),
    )


def _thought_record(thought: MessageAgentThought) -> MessageAgentThoughtRecord:
    return MessageAgentThoughtRecord(
        id=thought.id,
        message_id=thought.message_id,
        message_chain_id=thought.message_chain_id,
        position=thought.position,
        thought=thought.thought,
        answer=thought.answer,
        tool=thought.tool,
        tool_labels=cast(JsonValue, thought.tool_labels),
        tool_input=thought.tool_input,
        created_at=thought.created_at,
        observation=thought.observation,
        files=cast(list[str], thought.files),
    )


def _console_message_record(
    *,
    message: Message,
    thoughts: Sequence[MessageAgentThought],
    feedbacks: Sequence[MessageFeedback],
    annotation: MessageAnnotation | None,
    annotation_hit: MessageAnnotation | None,
    accounts: Mapping[str, MessageAccountRecord],
) -> ConsoleMessageRecord:
    """Build a detached Console record using the loaded message and related rows."""
    user_feedback = next((feedback for feedback in feedbacks if feedback.from_source == FeedbackFromSource.USER), None)
    record = _message_record(message=message, feedback=user_feedback, thoughts=thoughts)
    return ConsoleMessageRecord(
        id=record.id,
        conversation_id=record.conversation_id,
        parent_message_id=record.parent_message_id,
        inputs=record.inputs,
        query=record.query,
        answer=record.answer,
        feedback=record.feedback,
        retriever_resources=record.retriever_resources or [],
        created_at=record.created_at,
        agent_thoughts=record.agent_thoughts,
        message_files=record.message_files,
        message_tokens=record.message_tokens,
        answer_tokens=record.answer_tokens,
        provider_response_latency=record.provider_response_latency,
        total_price=record.total_price,
        currency=record.currency,
        status=record.status,
        error=record.error,
        metadata=record.metadata,
        message=deepcopy(cast(JsonValue, message.message)),
        from_source=message.from_source,
        from_end_user_id=message.from_end_user_id,
        from_account_id=message.from_account_id,
        workflow_run_id=message.workflow_run_id,
        feedbacks=[
            ConsoleMessageFeedbackRecord(
                rating=feedback.rating.value,
                content=feedback.content,
                from_source=feedback.from_source.value,
                from_end_user_id=feedback.from_end_user_id,
                from_account=accounts.get(feedback.from_account_id) if feedback.from_account_id is not None else None,
            )
            for feedback in feedbacks
        ],
        annotation=MessageAnnotationRecord(
            id=annotation.id,
            question=annotation.question,
            content=annotation.content,
            account=accounts.get(annotation.account_id),
            created_at=annotation.created_at,
        )
        if annotation
        else None,
        annotation_hit_history=MessageAnnotationHitRecord(
            id=annotation_hit.id,
            annotation_create_account=accounts.get(annotation_hit.account_id),
            created_at=annotation_hit.created_at,
        )
        if annotation_hit
        else None,
    )
