"""wechat_users: 移除微信绑定码（改为首次登录选择账号）

Revision ID: k5f6a7b8c9d0
Revises: j3e4f5a6b7c8
Create Date: 2026-12-11 18:45:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'k5f6a7b8c9d0'
down_revision: Union[str, Sequence[str], None] = 'j3e4f5a6b7c8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_index('ix_wechat_users_bind_code', table_name='wechat_users')
    with op.batch_alter_table('wechat_users') as b:
        b.drop_column('bind_code')


def downgrade() -> None:
    with op.batch_alter_table('wechat_users') as b:
        b.add_column(sa.Column('bind_code', sa.String(length=16), nullable=True))
    op.create_index('ix_wechat_users_bind_code', 'wechat_users', ['bind_code'], unique=True)
