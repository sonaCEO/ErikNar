"""Product power, material and mount type for the product card.

Revision ID: 0009
Revises: 0008
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("products", sa.Column("power_watts", sa.Integer(), nullable=True))
    op.add_column(
        "products",
        sa.Column("material", sa.String(length=200), nullable=False, server_default=""),
    )
    op.add_column(
        "products",
        sa.Column("mount_type", sa.String(length=80), nullable=False, server_default=""),
    )


def downgrade() -> None:
    op.drop_column("products", "mount_type")
    op.drop_column("products", "material")
    op.drop_column("products", "power_watts")
