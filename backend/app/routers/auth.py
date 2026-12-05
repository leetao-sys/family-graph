from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit
from ..config import settings
from ..db import get_db
from ..deps import current_user_allow_pending
from ..models import Person, User, WechatUser, utcnow
from ..schemas import ChangePasswordIn, LoginIn, WechatClaimIn, WechatLoginIn
from ..security import (
    COOKIE_NAME,
    create_token,
    hash_password,
    validate_password_strength,
    verify_password,
)
from ..services import person_brief, visible_person_ids
from ..wechat import app_credentials, exchange_code, new_bind_code, normalize_bind_code

router = APIRouter(prefix="/api/auth", tags=["认证"])

UNBOUND_MESSAGE = "该微信尚未绑定家族账号，请联系家族管理员绑定后再登录"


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


def _unique_bind_code(db: Session) -> str:
    for _ in range(30):
        code = new_bind_code()
        if not db.scalar(select(WechatUser.id).where(WechatUser.bind_code == code)):
            return code
    raise HTTPException(500, "绑定码生成失败，请重试")


def _unbound(row: WechatUser, message: str = UNBOUND_MESSAGE) -> dict:
    """未绑定账号的微信：返回绑定码，由用户告知管理员在网页端完成绑定。"""
    return {
        "bound": False,
        "bind_code": row.bind_code,
        "message": message,
    }


def _wechat_session(db: Session, response: Response, row: WechatUser, openid: str,
                    unionid: str | None) -> dict:
    if not row.user_id:
        db.commit()
        return _unbound(row)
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
    """wx.login 的 code 换 openid：已绑定直接登录；未绑定返回绑定码，提示联系管理员。"""
    appid, secret = app_credentials(db)
    info, error = exchange_code(body.code, appid, secret)
    if not info:
        raise HTTPException(400, error or "微信登录失败")
    openid = info["openid"]
    row = db.scalar(select(WechatUser).where(WechatUser.openid == openid))
    if not row:
        row = WechatUser(openid=openid, unionid=info.get("unionid"), bind_code=_unique_bind_code(db))
        db.add(row)
        db.flush()
    elif not row.is_active:
        raise HTTPException(403, "该微信已被管理员停用，请联系管理员")
    elif info.get("unionid") and not row.unionid:
        row.unionid = info["unionid"]
    if row.user_id:
        return _wechat_session(db, response, row, openid, info.get("unionid"))
    db.commit()
    return _unbound(row)


@router.post("/wechat/claim")
def wechat_claim(body: WechatClaimIn, response: Response, db: Session = Depends(get_db)):
    """输入管理员预先给出的绑定码，把当前微信认领到那条微信用户记录。

    管理员如果已经在这条记录上绑定了家族账号，认领后立即登录；
    只建了记录还没绑定账号时，认领后仍需管理员绑定。
    """
    appid, secret = app_credentials(db)
    info, error = exchange_code(body.code, appid, secret)
    if not info:
        raise HTTPException(400, error or "微信登录失败")
    openid = info["openid"]
    code = normalize_bind_code(body.bind_code)
    if len(code) < 4:
        raise HTTPException(400, "绑定码格式不正确")
    row = db.scalar(select(WechatUser).where(WechatUser.bind_code == code))
    if not row or not row.is_active:
        raise HTTPException(400, "绑定码无效或已停用，请联系管理员")
    if row.openid and row.openid != openid:
        raise HTTPException(409, "该绑定码已被其他微信使用，请向管理员重新索取")

    other = db.scalar(select(WechatUser).where(WechatUser.openid == openid))
    if other and other.id != row.id:
        if other.user_id is not None:
            raise HTTPException(409, "该微信已绑定家族账号，请直接微信登录")
        # 首次登录时自动生成、尚未绑定的临时记录：认领时合并备注并删除，避免一个微信两条记录
        if other.remark and not row.remark:
            row.remark = other.remark
        db.delete(other)
        db.flush()

    row.openid = openid
    if info.get("unionid"):
        row.unionid = info["unionid"]
    audit.record(db, None, "update", "wechat_user", row.id, "微信输入绑定码认领")
    db.commit()
    return _wechat_session(db, response, row, openid, info.get("unionid"))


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
