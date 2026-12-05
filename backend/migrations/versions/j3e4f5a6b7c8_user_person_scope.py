"""users: 账号人物可见范围（全部 / 白名单 / 黑名单 / 不可见）

Revision ID: j3e4f5a6b7c8
Revises: i2d3e4f5a6b7
Create Date: 2026-12-05 23:50:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'j3e4f5a6b7c8'
down_revision: Union[str, Sequence[str], None] = 'i2d3e4f5a6b7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('users') as b:
        b.add_column(sa.Column('person_scope', sa.String(length=16), nullable=False, server_default='all'))
        b.add_column(sa.Column('person_access_ids', sa.JSON(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('users') as b:
        b.drop_column('person_access_ids')
        b.drop_column('person_scope')
