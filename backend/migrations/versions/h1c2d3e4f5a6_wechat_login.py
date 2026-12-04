"""users: 微信小程序 openid 绑定

Revision ID: h1c2d3e4f5a6
Revises: g7b8c9d0e1f2
Create Date: 2026-12-01 23:30:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'h1c2d3e4f5a6'
down_revision: Union[str, Sequence[str], None] = 'g7b8c9d0e1f2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('users') as b:
        b.add_column(sa.Column('wechat_openid', sa.String(length=64), nullable=True))
        b.add_column(sa.Column('wechat_unionid', sa.String(length=64), nullable=True))
        b.create_unique_constraint('uq_users_wechat_openid', ['wechat_openid'])


def downgrade() -> None:
    with op.batch_alter_table('users') as b:
        b.drop_constraint('uq_users_wechat_openid', type_='unique')
        b.drop_column('wechat_unionid')
        b.drop_column('wechat_openid')
