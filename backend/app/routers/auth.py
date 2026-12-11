from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit
from ..config import settings
from ..db import get_db
from ..deps import current_user_allow_pending
from ..models import Person, User, WechatUser, utcnow
from ..schemas import ChangePasswordIn, LoginIn, WechatBindAccountIn, WechatLoginIn
from ..security import (
    COOKIE_NAME,
    create_token,
    hash_password,
    validate_password_strength,
    verify_password,
)
from ..services import person_brief, visible_person_ids
from ..wechat import app_credentials, create_select_token, exchange_code, read_select_token

router = APIRouter(prefix="/api/auth", tags=["认证"])


def _issue_session(response: Response, user: User, wechat: bool = False,
                   wechat_user_id: int | None = None) -> str:
    """签发会话：Web 端写 HttpOnly Cookie，同时在响应体返回 token 供小程序使用。

    wechat=True 的会话不受「首次登录必须改密」限制：微信登录没有输入密码的入口，
    账号是由管理员核验后绑定的。wechat_user_id 用于在解绑/停用后立即让旧会话失效。
    """
    token = create_token(user.id, user.token_version, wechat=wechat, wechat_user_id=wechat_user_id)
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


def user_out(db: Session, user: User, force_person: bool = False) -> dict:
    scope = (user.person_scope or "all").lower()
    visible = visible_person_ids(db, user) if not force_person and user.role != "admin" else None
    show_person = force_person or user.role == "admin" or (
        bool(user.person_id) and (visible is None or user.person_id in visible)
    )
    person = db.get(Person, user.person_id) if user.person_id and show_person else None
    wechat_count = db.scalar(
        select(func.count(WechatUser.id)).where(
            WechatUser.user_id == user.id, WechatUser.is_active.is_(True)
        )
    )
    return {
        "id": user.id,
        "username": user.username,
        "role": user.role,
        "person_id": user.person_id if show_person else None,
        "person": person_brief(person) if person else None,
        "person_bound": bool(user.person_id),
        "must_change_password": user.must_change_password,
        "can_use_social": user.role == "admin" or bool(user.can_use_social),
        "person_scope": scope,
        "person_access_ids": user.person_access_ids or [],
        "wechat_bound": bool(wechat_count),
    }


def _wechat_candidates(db: Session) -> list[dict]:
    """可绑定的账号：有绑定人物、非管理员、启用中、尚未绑定任何微信。"""
    used = select(WechatUser.user_id).where(WechatUser.user_id.isnot(None))
    rows = db.execute(
        select(User, Person)
        .join(Person, Person.id == User.person_id)
        .where(
            User.role == "member",
            User.is_active.is_(True),
            User.person_id.isnot(None),
            User.id.notin_(used),
        )
        .order_by(User.username)
    ).all()
    return [
        {
            "id": user.id,
            "username": user.username,
            "person_name": person.name,
            "label": f"{person.name}（{user.username}）",
        }
        for user, person in rows
    ]


def _wechat_session(db: Session, response: Response, row: WechatUser, openid: str,
                    unionid: str | None) -> dict:
    if not row.user_id:
        raise HTTPException(403, "该微信尚未绑定账号")
    user = db.get(User, row.user_id)
    if not user or not user.is_active:
        raise HTTPException(403, "绑定的家族账号已停用，请联系管理员")
    if row.openid != openid:
        row.openid = openid
    if unionid and not row.unionid:
        row.unionid = unionid
    now = utcnow()
    row.last_login_at = now
    user.last_login_at = now
    audit.record(db, user, "login", "user", user.id, "微信一键登录")
    db.commit()
    token = _issue_session(response, user, wechat=True, wechat_user_id=row.id)
    return {**user_out(db, user), "bound": True, "token": token}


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
    """wx.login 的 code 换 openid：已绑定直接登录；未绑定返回可选账号列表。"""
    appid, secret = app_credentials(db)
    info, error = exchange_code(body.code, appid, secret)
    if not info:
        raise HTTPException(400, error or "微信登录失败")
    openid = info["openid"]
    row = db.scalar(select(WechatUser).where(WechatUser.openid == openid))
    if row:
        if not row.is_active:
            raise HTTPException(403, "该微信已被管理员停用，请联系管理员")
        if info.get("unionid") and not row.unionid:
            row.unionid = info["unionid"]
        if row.user_id:
            return _wechat_session(db, response, row, openid, info.get("unionid"))
        db.commit()
    return {
        "bound": False,
        "select_token": create_select_token(openid, info.get("unionid")),
        "accounts": _wechat_candidates(db),
    }


@router.post("/wechat/bind-account")
def wechat_bind_account(body: WechatBindAccountIn, response: Response, db: Session = Depends(get_db)):
    """未绑定微信选择一个“已绑定人物、未绑定微信”的账号，二次确认后绑定并登录。"""
    info = read_select_token(body.select_token)
    if not info:
        raise HTTPException(400, "选择已过期，请重新微信登录")
    if not body.confirm:
        raise HTTPException(400, "请再次确认绑定")
    openid = info["openid"]
    unionid = info.get("unionid") or None

    row = db.scalar(select(WechatUser).where(WechatUser.openid == openid))
    if row and not row.is_active:
        raise HTTPException(403, "该微信已被管理员停用，请联系管理员")
    target = db.scalar(select(User).where(User.id == body.user_id).with_for_update())
    if not target or not target.is_active or target.role != "member" or not target.person_id:
        raise HTTPException(409, "该账号不可绑定")
    if row and row.user_id and row.user_id != target.id:
        raise HTTPException(409, "该微信已绑定其他账号")
    other = db.scalar(
        select(WechatUser.id).where(
            WechatUser.user_id == target.id,
            WechatUser.id != (row.id if row else 0),
        )
    )
    if other:
        raise HTTPException(409, "该账号已绑定微信")
    if not row:
        row = WechatUser(openid=openid, unionid=unionid, user_id=target.id)
        db.add(row)
        db.flush()
    else:
        row.user_id = target.id
        if unionid and not row.unionid:
            row.unionid = unionid
    audit.record(db, target, "update", "wechat_user", row.id, f"微信选择账号 {target.username} 绑定")
    db.commit()
    return _wechat_session(db, response, row, openid, unionid)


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
