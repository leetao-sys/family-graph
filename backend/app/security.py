import base64
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

import jwt

from .config import settings

PBKDF2_ITERATIONS = 240_000
COOKIE_NAME = "fg_session"


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, PBKDF2_ITERATIONS)
    return "pbkdf2_sha256${}${}${}".format(
        PBKDF2_ITERATIONS, base64.b64encode(salt).decode(), base64.b64encode(digest).decode()
    )


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, iterations, salt_b64, digest_b64 = stored.split("$")
    except ValueError:
        return False
    if algo != "pbkdf2_sha256":
        return False
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode(), base64.b64decode(salt_b64), int(iterations)
    )
    return hmac.compare_digest(digest, base64.b64decode(digest_b64))


def validate_password_strength(password: str) -> str | None:
    if len(password) < 8:
        return "密码至少 8 位"
    if password.isdigit() or password.isalpha():
        return "密码需同时包含字母和数字"
    return None


def create_token(user_id: int, token_version: int, wechat: bool = False,
                 wechat_user_id: int | None = None) -> str:
    payload = {"sub": str(user_id), "tv": token_version, "exp": datetime.now(timezone.utc) + timedelta(hours=settings.token_hours)}
    if wechat:
        # 微信会话没有输入密码的入口，不受「首次登录必须改密」限制；
        # wuid 指向 wechat_users，解绑 / 停用后该会话立即失效。
        payload["wx"] = 1
        if wechat_user_id:
            payload["wuid"] = wechat_user_id
    return jwt.encode(payload, settings.secret_key, "HS256")


def decode_token(token: str) -> dict | None:
    try:
        return jwt.decode(token, settings.secret_key, algorithms=["HS256"])
    except jwt.PyJWTError:
        return None
