from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .db import get_db
from .models import User
from .security import COOKIE_NAME, decode_token


def bearer_token(request: Request) -> str | None:
    """小程序等非浏览器客户端没有 Cookie，用请求头传会话。

    支持 `Authorization: Bearer <token>` 与 `X-Auth-Token: <token>` 两种写法；
    Web 端继续走 HttpOnly Cookie，两者互不影响。
    """
    raw = request.headers.get("authorization") or ""
    if raw[:7].lower() == "bearer ":
        token = raw[7:].strip()
        if token:
            return token
    return request.headers.get("x-auth-token") or None


def user_from_token(db: Session, token: str | None) -> User | None:
    """校验 token 并返回有效用户；失效、停用、改密后旧 token 一律返回 None。"""
    payload = decode_token(token) if token else None
    if not payload:
        return None
    try:
        user_id = int(payload["sub"])
    except (KeyError, TypeError, ValueError):
        return None
    user = db.get(User, user_id)
    if not user or not user.is_active or user.token_version != payload.get("tv"):
        return None
    return user


def _load_user(request: Request, db: Session) -> User:
    token = bearer_token(request) or request.cookies.get(COOKIE_NAME)
    user = user_from_token(db, token)
    if not user:
        raise HTTPException(401, "未登录或登录已过期")
    return user


def current_user_allow_pending(request: Request, db: Session = Depends(get_db)) -> User:
    """允许“需修改初始密码”状态的用户（仅用于认证相关接口）。"""
    return _load_user(request, db)


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    user = _load_user(request, db)
    if user.must_change_password:
        raise HTTPException(403, "请先修改初始密码")
    return user


def admin_user(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(403, "需要管理员权限")
    return user
