"""高德 Web 服务地理编码：地址 → 经纬度，并写入 places 缓存。

与浏览器端的 JS API 不同，这里的 Key 只保存在后端，不下发页面。
"""
import json
import os
import urllib.parse
import urllib.request

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Person, Place, Setting

AMAP_GEOCODE_URL = "https://restapi.amap.com/v3/geocode/geo"

# 与地图接口的地址优先级一致；只用于“需要提前解析哪些地址”
ADDRESS_FIELDS = (
    "burial_place",
    "residence",
    "marriage_place",
    "birth_place_modern",
    "birth_place",
    "native_place",
)


def web_key(db: Session) -> str:
    """环境变量优先，其次管理端保存的 Web 服务 Key。"""
    env = os.environ.get("AMAP_WEB_KEY", "").strip()
    if env:
        return env
    row = db.get(Setting, "amap_web_key")
    return (row.value if row else "").strip()


def has_key(db: Session) -> bool:
    return bool(web_key(db))


def person_addresses(p: Person) -> list[str]:
    """按地图实际会展示的字段收集地址，去重并保持优先级。"""
    out: list[str] = []
    for field in ADDRESS_FIELDS:
        if field == "burial_place" and p.is_living:
            continue
        if field == "marriage_place" and p.gender != "female":
            continue
        value = (getattr(p, field) or "").strip()
        if value and value not in out:
            out.append(value)
    return out


def geocode(address: str, key: str, timeout: float = 6) -> dict | None:
    """调用高德 Web 服务。成功返回 {lat,lng,formatted}，失败/无结果返回 None。"""
    address = (address or "").strip()
    key = (key or "").strip()
    if not address or not key:
        return None
    query = urllib.parse.urlencode({"key": key, "address": address, "output": "JSON"})
    request = urllib.request.Request(
        AMAP_GEOCODE_URL + "?" + query,
        headers={"User-Agent": "family-graph/1.0"},
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            data = json.loads(response.read().decode("utf-8"))
    except Exception:
        return None
    if str(data.get("status")) != "1":
        return None
    rows = data.get("geocodes") or []
    if not rows:
        return None
    location = str(rows[0].get("location") or "")
    try:
        lng_text, lat_text = location.split(",", 1)
        lng, lat = float(lng_text), float(lat_text)
    except (TypeError, ValueError):
        return None
    if not (-180 <= lng <= 180 and -90 <= lat <= 90):
        return None
    return {
        "lat": lat,
        "lng": lng,
        "formatted": rows[0].get("formatted_address") or address,
    }


def cache_address(db: Session, address: str, key: str, user_id: int | None = None) -> Place | None:
    """解析并缓存一个地址；已有坐标直接复用。"""
    address = (address or "").strip()
    if not address:
        return None
    row = db.scalar(select(Place).where(Place.address == address))
    if row and row.lat is not None and row.lng is not None:
        return row
    result = geocode(address, key)
    if not result:
        return None
    if not row:
        row = Place(address=address)
        db.add(row)
    row.lat = result["lat"]
    row.lng = result["lng"]
    row.formatted = result["formatted"]
    row.updated_by = user_id
    db.flush()
    return row


def geocode_addresses(addresses: list[str], user_id: int | None = None) -> dict:
    """后台任务：逐个解析并提交。每次失败不影响其他地址。"""
    from .db import SessionLocal

    unique: list[str] = []
    for address in addresses:
        address = (address or "").strip()
        if address and address not in unique:
            unique.append(address)
    result = {"total": len(unique), "geocoded": 0, "failed": 0, "skipped": 0}
    if not unique:
        return result
    db = SessionLocal()
    try:
        key = web_key(db)
        if not key:
            result["skipped"] = len(unique)
            return result
        for address in unique:
            try:
                row = db.scalar(select(Place).where(Place.address == address))
                if row and row.lat is not None and row.lng is not None:
                    result["skipped"] += 1
                    continue
                if cache_address(db, address, key, user_id):
                    db.commit()
                    result["geocoded"] += 1
                else:
                    db.rollback()
                    result["failed"] += 1
            except Exception:
                db.rollback()
                result["failed"] += 1
        return result
    finally:
        db.close()


def missing_addresses(db: Session) -> list[str]:
    """所有人物地址里，尚未缓存经纬度的地址。"""
    addresses: list[str] = []
    for p in db.scalars(select(Person)):
        for address in person_addresses(p):
            if address not in addresses:
                addresses.append(address)
    if not addresses:
        return []
    known = {
        pl.address
        for pl in db.scalars(
            select(Place).where(
                Place.address.in_(addresses),
                Place.lat.is_not(None),
                Place.lng.is_not(None),
            )
        )
    }
    return [a for a in addresses if a not in known]
