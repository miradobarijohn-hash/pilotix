"""comptes : mot de passe provisoire à changer et suppression (anonymisation)

Revision ID: 3c1a7e9d5b21
Revises: 2b4d04fa2e2e
Create Date: 2026-11-20 09:00:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "3c1a7e9d5b21"
down_revision: str | None = "2b4d04fa2e2e"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("must_change_password", sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column("users", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "deleted_at")
    op.drop_column("users", "must_change_password")
