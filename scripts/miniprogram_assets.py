"""生成小程序用的静态图片资源（tabBar 图标、默认头像）。

只依赖 Pillow；生成结果提交到 miniprogram/images/，正常开发不需要重新执行。
用法： python scripts/miniprogram_assets.py
"""
from __future__ import annotations

import math
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "miniprogram", "images")
SCALE = 4  # 超采样后缩小，得到平滑边缘

INK = "#8c806d"       # 未选中：墨褐
ACTIVE = "#a53a29"    # 选中：朱砂


def _canvas(size: int) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    img = Image.new("RGBA", (size * SCALE, size * SCALE), (0, 0, 0, 0))
    return img, ImageDraw.Draw(img)


def _save(img: Image.Image, name: str, size: int) -> None:
    img = img.resize((size, size), Image.LANCZOS)
    path = os.path.join(OUT, name)
    img.save(path, "PNG", optimize=True)
    print("wrote", os.path.relpath(path, ROOT), img.size)


def _stroke(size: int) -> int:
    return max(2, round(size * SCALE * 0.055))


# ---------- tabBar 图标：族谱 ----------
def icon_tree(color: str, size: int = 81) -> Image.Image:
    img, d = _canvas(size)
    s = size * SCALE
    w = _stroke(size)
    # 顶部节点 → 主干 → 横向分叉 → 两个子节点
    cx = s // 2
    top_y, mid_y, leaf_y = s * 0.24, s * 0.50, s * 0.76
    d.line([(cx, top_y + w), (cx, mid_y)], fill=color, width=w)
    d.line([(s * 0.26, mid_y), (s * 0.74, mid_y)], fill=color, width=w)
    d.line([(s * 0.26, mid_y), (s * 0.26, leaf_y - s * 0.10)], fill=color, width=w)
    d.line([(s * 0.74, mid_y), (s * 0.74, leaf_y - s * 0.10)], fill=color, width=w)
    r = s * 0.10
    for x, y in ((cx, top_y), (s * 0.26, leaf_y), (s * 0.74, leaf_y)):
        d.ellipse([x - r, y - r, x + r, y + r], fill=color)
    return img


# ---------- tabBar 图标：人物 ----------
def icon_person(color: str, size: int = 81) -> Image.Image:
    img, d = _canvas(size)
    s = size * SCALE
    w = _stroke(size)
    head_r = s * 0.15
    hx, hy = s * 0.5, s * 0.33
    d.ellipse([hx - head_r, hy - head_r, hx + head_r, hy + head_r], outline=color, width=w)
    # 肩部弧线
    box = [s * 0.20, s * 0.58, s * 0.80, s * 1.10]
    d.arc(box, 180, 360, fill=color, width=w)
    return img


# ---------- tabBar 图标：文章 ----------
def icon_article(color: str, size: int = 81) -> Image.Image:
    img, d = _canvas(size)
    s = size * SCALE
    w = _stroke(size)
    # 一张纸：左上折角
    left, top, right, bottom = s * 0.24, s * 0.14, s * 0.76, s * 0.86
    fold = s * 0.16
    d.line([(left, top), (right - fold, top), (right, top + fold), (right, bottom), (left, bottom), (left, top)],
           fill=color, width=w, joint="curve")
    for i, y in enumerate((0.42, 0.55, 0.68)):
        d.line([(left + s * 0.12, s * y), (right - s * (0.12 if i < 2 else 0.24), s * y)], fill=color, width=w)
    return img


# ---------- tabBar 图标：我的 ----------
def icon_me(color: str, size: int = 81) -> Image.Image:
    img, d = _canvas(size)
    s = size * SCALE
    w = _stroke(size)
    r = s * 0.34
    d.ellipse([s / 2 - r, s / 2 - r, s / 2 + r, s / 2 + r], outline=color, width=w)
    head_r = s * 0.10
    d.ellipse([s / 2 - head_r, s * 0.34 - head_r, s / 2 + head_r, s * 0.34 + head_r], fill=color)
    d.arc([s * 0.34, s * 0.50, s * 0.66, s * 0.78], 180, 360, fill=color, width=w)
    return img


# ---------- tabBar 图标：关系（中心节点 + 三条连线） ----------
def icon_network(color: str, size: int = 81) -> Image.Image:
    img, d = _canvas(size)
    s = size * SCALE
    w = _stroke(size)
    cx, cy = s * 0.5, s * 0.5
    center_r = s * 0.10
    orbit = s * 0.32
    node_r = s * 0.075
    for angle in (-90, 30, 150):
        rad = math.radians(angle)
        x = cx + math.cos(rad) * orbit
        y = cy + math.sin(rad) * orbit
        d.line([(cx, cy), (x, y)], fill=color, width=w)
        d.ellipse([x - node_r, y - node_r, x + node_r, y + node_r], fill=color)
    d.ellipse([cx - center_r, cy - center_r, cx + center_r, cy + center_r], fill=color)
    return img


# ---------- 默认头像 ----------
def default_avatar(bg: str, ink: str, ring: str, size: int = 96) -> Image.Image:
    img = Image.new("RGBA", (size * SCALE, size * SCALE), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    s = size * SCALE
    d.ellipse([0, 0, s - 1, s - 1], fill=bg)
    inset = s * 0.045
    d.ellipse([inset, inset, s - inset, s - inset], outline=ring, width=max(1, round(s * 0.023)))
    # 头
    hr = s * 0.146
    cx, cy = s * 0.5, s * 0.385
    d.ellipse([cx - hr, cy - hr, cx + hr, cy + hr], fill=ink)
    # 肩：半椭圆 + 向下补齐，最后用圆形蒙版裁掉溢出
    d.pieslice([s * 0.17, s * 0.63, s * 0.83, s * 1.06], 180, 360, fill=ink)
    d.rectangle([s * 0.17, s * 0.845, s * 0.83, s * 1.02], fill=ink)
    # 衣领缺口
    d.arc([s * 0.36, s * 0.70, s * 0.64, s * 0.88], 200, 340, fill=bg, width=max(1, round(s * 0.017)))
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, s - 1, s - 1], fill=255)
    img.putalpha(mask)
    return img


AVATARS = {
    "avatar-male.png": ("#3f5d82", "#f3e8d4", "#a9c7e8"),
    "avatar-female.png": ("#9a4c5d", "#f8ebe1", "#e7b9c6"),
    "avatar-unknown.png": ("#8a7a62", "#f2e9d9", "#d1c3ab"),
    "avatar-male-deceased.png": ("#466077", "#e9e3d7", "#a8bed0"),
    "avatar-female-deceased.png": ("#835a66", "#f0e5df", "#cfb0bb"),
    "avatar-unknown-deceased.png": ("#706d65", "#eee6d8", "#b8b1a5"),
}


def map_pin(size: int = 64) -> Image.Image:
    """地图标记：朱砂水滴 + 纸色圆心。"""
    img, d = _canvas(size)
    s = size * SCALE
    d.polygon(
        [(s * 0.30, s * 0.50), (s * 0.70, s * 0.50), (s * 0.50, s * 0.94)],
        fill=ACTIVE,
    )
    d.ellipse((s * 0.14, s * 0.06, s * 0.86, s * 0.70), fill=ACTIVE)
    d.ellipse((s * 0.34, s * 0.26, s * 0.66, s * 0.58), fill="#fbf6ea")
    return img


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    for name, fn in (("tab-tree", icon_tree), ("tab-network", icon_network), ("tab-person", icon_person),
                     ("tab-article", icon_article), ("tab-me", icon_me)):
        _save(fn(INK), f"{name}.png", 81)
        _save(fn(ACTIVE), f"{name}-on.png", 81)
    for name, colors in AVATARS.items():
        _save(default_avatar(*colors), name, 96)
    _save(map_pin(), "map-pin.png", 64)


if __name__ == "__main__":
    main()
