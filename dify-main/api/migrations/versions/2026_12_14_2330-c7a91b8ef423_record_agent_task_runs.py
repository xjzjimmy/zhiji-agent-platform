"""Record task lifecycle separately from the client-facing Agent message.

Revision ID: c7a91b8ef423
Revises: 4d72f1a8b6ce
"""

import sqlalchemy as sa
from alembic import op

import models.types

revision = "c7a91b8ef423"
down_revision = "4d72f1a8b6ce"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Add an empty task table to an existing Agent database without modifying messages."""
    op.create_table(
        "agent_task_runs",
        sa.Column("id", models.types.StringUUID(), primary_key=True),
        sa.Column("tenant_id", models.types.StringUUID(), nullable=False),
        sa.Column("app_id", models.types.StringUUID(), nullable=False),
        sa.Column(
            "message_id", models.types.StringUUID(), sa.ForeignKey("messages.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("calls", sa.Integer(), nullable=False),
        sa.Column("returned", sa.Integer(), nullable=False),
        sa.Column("result", models.types.LongText(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.current_timestamp(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.current_timestamp(), nullable=False),
        sa.UniqueConstraint("message_id", name="agent_task_runs_message_unique"),
    )
    op.create_index("agent_task_runs_app_updated_idx", "agent_task_runs", ["tenant_id", "app_id", "updated_at"])


def downgrade() -> None:
    """Remove the task projection and its indexes, keeping the original messages."""
    op.drop_table("agent_task_runs")
