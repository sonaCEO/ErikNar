"""Every product is on the site: drop the publication flag and the archive date.

Products hidden or archived before this revision become visible.

Revision ID: 0010
Revises: 0009
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_column("products", "archived_at")
    op.drop_column("products", "is_published")


def downgrade() -> None:
    op.add_column(
        "products",
        sa.Column("is_published", sa.Boolean(), server_default="true", nullable=False),
    )
    op.alter_column("products", "is_published", server_default="false")
    op.add_column("products", sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True))
