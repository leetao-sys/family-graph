"""新增 wechat_users 微信用户表，并把 users.wechat_openid 的旧绑定迁入

Revision ID: i2d3e4f5a6b7
Revises: h1c2d3e4f5a6
Create Date: 2026-12-04 22:10:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'i2d3e4f5a6b7'
down_revision: Union[str, Sequence[str], None] = 'h1c2d3e4f5a6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# 与 app/wechat.py 的绑定码字母表一致（去掉 0/O、1/I），保证迁移出来的码也能被认领
_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def _legacy_bind_code(user_id: int) -> str:
    chars = []
    n = user_id
    for _ in range(5):
        chars.append(_ALPHABET[n % len(_ALPHABET)])
        n //= len(_ALPHABET)
    return "LEG" + "".join(chars)


def upgrade() -> None:
    op.create_table(
        'wechat_users',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('openid', sa.String(length=64), nullable=True),
        sa.Column('unionid', sa.String(length=64), nullable=True),
        sa.Column('user_id', sa.Integer(), nullable=True),
        sa.Column('remark', sa.String(length=128), nullable=True),
        sa.Column('bind_code', sa.String(length=16), nullable=False),
        sa.Column('is_active', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('last_login_at', sa.DateTime(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_wechat_users_openid', 'wechat_users', ['openid'], unique=True)
    op.create_index('ix_wechat_users_bind_code', 'wechat_users', ['bind_code'], unique=True)
    op.create_index('ix_wechat_users_user_id', 'wechat_users', ['user_id'], unique=False)

    # 旧版把 openid 直接存在 users 上（一个账号只能绑一个微信）。
    # 迁移时保留账号归属，生成一个仅用于该已绑定记录的绑定码。
    # users.wechat_openid / wechat_unionid 列保留不删，便于回退。
    bind = op.get_bind()
    rows = bind.execute(sa.text(
        "SELECT id, wechat_openid, wechat_unionid, last_login_at FROM users "
        "WHERE wechat_openid IS NOT NULL AND wechat_openid != ''"
    )).fetchall()
    for row in rows:
        bind.execute(
            sa.text(
                "INSERT INTO wechat_users "
                "(openid, unionid, user_id, remark, bind_code, is_active, last_login_at, created_at, updated_at) "
                "VALUES (:openid, :unionid, :user_id, :remark, :bind_code, :is_active, :last_login_at, "
                "CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
            ),
            {
                "openid": row.wechat_openid,
                "unionid": row.wechat_unionid,
                "user_id": row.id,
                "remark": "旧版微信绑定迁移",
                "bind_code": _legacy_bind_code(row.id),
                "is_active": True,
                "last_login_at": row.last_login_at,
            },
        )


def downgrade() -> None:
    op.drop_index('ix_wechat_users_user_id', table_name='wechat_users')
    op.drop_index('ix_wechat_users_bind_code', table_name='wechat_users')
    op.drop_index('ix_wechat_users_openid', table_name='wechat_users')
    op.drop_table('wechat_users')
