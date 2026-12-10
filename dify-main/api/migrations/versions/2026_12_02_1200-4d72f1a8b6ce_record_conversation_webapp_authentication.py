"""Record the initiating WebApp passport state on new Agent conversations.

Revision ID: 4d72f1a8b6ce
Revises: f8b6e2c4a901
"""

import sqlalchemy as sa
from alembic import op

revision = "4d72f1a8b6ce"
down_revision = "f8b6e2c4a901"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("conversations", sa.Column("webapp_authenticated", sa.Boolean(), nullable=True))


def downgrade() -> None:
    op.drop_column("conversations", "webapp_authenticated")
