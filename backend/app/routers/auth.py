from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..config import settings
from ..db import get_db
from ..deps import current_user_allow_pending
from ..models import Person, User, utcnow
from ..schemas import ChangePasswordIn, LoginIn, WechatBindIn, WechatLoginIn
from ..security import (
    COOKIE_NAME,
    create_token,
    hash_password,
    validate_password_strength,
    verify_password,
)
from ..services import person_brief
from ..wechat import app_credentials, create_bind_token, exchange_code, read_bind_token

router = APIRouter(prefix="/api/auth", tags=["认证"])


def _issue_session(response: Response, user: User) -> str:
    """签发会话：Web 端写 HttpOnly Cookie，同时在响应体返回 token 供小程序使用。"""
    token = create_token(user.id, user.token_version)
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=settings.token_hours * 3600,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        path="/",
    )
    return token


def user_out(db: Session, user: User) -> dict:
    person = db.get(Person, user.person_id) if user.person_id else None
    return {
        "id": user.id,
        "username": user.username,
        "role": user.role,
        "person_id": user.person_id,
        "person": person_brief(person) if person else None,
        "must_change_password": user.must_change_password,
        "can_use_social": user.role == "admin" or bool(user.can_use_social),
        "wechat_bound": bool(user.wechat_openid),
    }


@router.post("/login")
def login(body: LoginIn, response: Response, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.username == body.username.strip()))
    now = utcnow()
    if user and user.locked_until and user.locked_until > now:
        # 不把剩余锁定时长返回给客户端，避免暴露账号状态细节
        raise HTTPException(429, "登录失败次数过多，请稍后再试")
    if not user or not verify_password(body.password, user.password_hash):
        if user:
            user.failed_logins += 1
            if user.failed_logins >= settings.login_max_failures:
                user.locked_until = now + timedelta(minutes=settings.login_lock_minutes)
                user.failed_logins = 0
                audit.record(db, user, "lock", "user", user.id, "连续登录失败，账号临时锁定")
            db.commit()
        raise HTTPException(401, "用户名或密码错误")
    if not user.is_active:
        raise HTTPException(403, "账号已停用，请联系管理员")
    user.failed_logins = 0
    user.locked_until = None
    user.last_login_at = now
    audit.record(db, user, "login", "user", user.id, "登录")
    db.commit()
    token = _issue_session(response, user)
    return {**user_out(db, user), "token": token}


@router.post("/wechat/login")
def wechat_login(body: WechatLoginIn, response: Response, db: Session = Depends(get_db)):
    """wx.login 的 code 换 openid：已绑定直接登录，未绑定返回短期 bind_token。"""
    appid, secret = app_credentials(db)
    info, error = exchange_code(body.code, appid, secret)
    if not info:
        raise HTTPException(400, error or "微信登录失败")
    user = db.scalar(select(User).where(User.wechat_openid == info["openid"]))
    if not user:
        return {"bound": False, "bind_token": create_bind_token(info["openid"], info.get("unionid"))}
    if not user.is_active:
        raise HTTPException(403, "账号已停用，请联系管理员")
    if info.get("unionid") and not user.wechat_unionid:
        user.wechat_unionid = info["unionid"]
    user.last_login_at = utcnow()
    audit.record(db, user, "login", "user", user.id, "微信一键登录")
    db.commit()
    token = _issue_session(response, user)
    return {**user_out(db, user), "bound": True, "token": token}


@router.post("/wechat/bind")
def wechat_bind(body: WechatBindIn, response: Response, db: Session = Depends(get_db)):
    """首次微信登录：用现有账号密码把 openid 绑定到账号。"""
    bind = read_bind_token(body.bind_token)
    if not bind:
        raise HTTPException(400, "绑定已过期，请重新微信登录")
    user = db.scalar(select(User).where(User.username == body.username.strip()))
    now = utcnow()
    if user and user.locked_until and user.locked_until > now:
        raise HTTPException(429, "登录失败次数过多，请稍后再试")
    if not user or not verify_password(body.password, user.password_hash):
        if user:
            user.failed_logins += 1
            if user.failed_logins >= settings.login_max_failures:
                user.locked_until = now + timedelta(minutes=settings.login_lock_minutes)
                user.failed_logins = 0
                audit.record(db, user, "lock", "user", user.id, "微信绑定失败次数过多，账号临时锁定")
            db.commit()
        raise HTTPException(401, "用户名或密码错误")
    if not user.is_active:
        raise HTTPException(403, "账号已停用，请联系管理员")
    openid = bind["openid"]
    other = db.scalar(select(User).where(User.wechat_openid == openid, User.id != user.id))
    if other:
        raise HTTPException(409, "该微信已绑定其他账号")
    if user.wechat_openid and user.wechat_openid != openid:
        raise HTTPException(409, "该账号已绑定其他微信")
    user.wechat_openid = openid
    if bind.get("unionid") and not user.wechat_unionid:
        user.wechat_unionid = bind["unionid"]
    user.failed_logins = 0
    user.locked_until = None
    user.last_login_at = now
    audit.record(db, user, "update", "user", user.id, "绑定微信")
    db.commit()
    token = _issue_session(response, user)
    return {**user_out(db, user), "bound": True, "token": token}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE_NAME, path="/")
    return {"ok": True}


@router.get("/me")
def me(user: User = Depends(current_user_allow_pending), db: Session = Depends(get_db)):
    return user_out(db, user)


@router.post("/change-password")
def change_password(
    body: ChangePasswordIn,
    response: Response,
    user: User = Depends(current_user_allow_pending),
    db: Session = Depends(get_db),
):
    if not verify_password(body.old_password, user.password_hash):
        raise HTTPException(400, "原密码不正确")
    if body.old_password == body.new_password:
        raise HTTPException(400, "新密码不能与原密码相同")
    if err := validate_password_strength(body.new_password):
        raise HTTPException(400, err)
    user.password_hash = hash_password(body.new_password)
    user.must_change_password = False
    user.token_version += 1
    audit.record(db, user, "update", "user", user.id, "修改密码")
    db.commit()
    token = _issue_session(response, user)
    return {**user_out(db, user), "token": token}
