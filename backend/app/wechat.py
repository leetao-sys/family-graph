"""微信小程序登录：code → openid，以及首次登录选择账号用的短期凭证。"""
import json
import os
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

import jwt
from sqlalchemy.orm import Session

from .config import settings
from .models import Setting

JSCODE_URL = "https://api.weixin.qq.com/sns/jscode2session"
SELECT_SCOPE = "wechat_select"
SELECT_MINUTES = 10


def app_credentials(db: Session) -> tuple[str, str]:
    """AppID / AppSecret 只从环境变量或管理端设置读取，不下发前端。"""
    appid = os.environ.get("WECHAT_APPID", "").strip()
    secret = os.environ.get("WECHAT_SECRET", "").strip()
    if not appid:
        row = db.get(Setting, "wechat_appid")
        appid = (row.value if row else "").strip()
    if not secret:
        row = db.get(Setting, "wechat_secret")
        secret = (row.value if row else "").strip()
    return appid, secret


def exchange_code(code: str, appid: str, secret: str, timeout: float = 8) -> tuple[dict | None, str]:
    """用 wx.login 的 code 换 openid；失败返回 (None, 可展示的错误)。"""
    if not code:
        return None, "缺少微信登录 code"
    if not appid or not secret:
        return None, "微信登录尚未配置 AppID/AppSecret"
    query = urllib.parse.urlencode(
        {
            "appid": appid,
            "secret": secret,
            "js_code": code,
            "grant_type": "authorization_code",
        }
    )
    request = urllib.request.Request(
        JSCODE_URL + "?" + query,
        headers={"User-Agent": "family-graph/1.0"},
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            data = json.loads(response.read().decode("utf-8"))
    except Exception:
        return None, "微信服务暂时不可用，请稍后重试"
    if data.get("errcode"):
        # 不要把微信原始错误码直接展示给用户；日志/排错时可查服务端
        return None, "微信登录失败，请稍后重试"
    openid = str(data.get("openid") or "").strip()
    if not openid:
        return None, "微信登录失败，请稍后重试"
    return {
        "openid": openid,
        "unionid": (data.get("unionid") or "").strip() or None,
    }, ""


def create_select_token(openid: str, unionid: str | None) -> str:
    exp = datetime.now(timezone.utc) + timedelta(minutes=SELECT_MINUTES)
    return jwt.encode(
        {
            "scope": SELECT_SCOPE,
            "openid": openid,
            "unionid": unionid or "",
            "exp": exp,
        },
        settings.secret_key,
        "HS256",
    )


def read_select_token(token: str) -> dict | None:
    try:
        data = jwt.decode(token, settings.secret_key, algorithms=["HS256"])
    except jwt.PyJWTError:
        return None
    if data.get("scope") != SELECT_SCOPE or not data.get("openid"):
        return None
    return data
