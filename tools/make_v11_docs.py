#!/usr/bin/env python3
"""Documentation figures for v1.1: every clip of a character pack as a grid.

    python tools/make_v11_docs.py [character_id] [front|side|back]
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
CHARS = ROOT / "assets" / "characters"
OUT = ROOT / "docs" / "images"

ORDER = [
    "idle", "blink", "walk", "run", "crouch", "lookaround", "peek",
    "sit", "sitedge", "sleep", "sleepdeep", "yawn", "stretch",
    "wave", "dance", "happy", "fall", "recover", "drag",
]
LABEL = {
    "idle": "待機 Idle", "blink": "眨眼 Blink", "walk": "走動 Walk", "run": "奔跑 Run",
    "crouch": "蹲下 Crouch", "lookaround": "張望 LookAround", "peek": "探頭 Peek",
    "sit": "坐下 Sit", "sitedge": "坐邊緣 SitEdge", "sleep": "打瞌睡 Sleep",
    "sleepdeep": "熟睡 SleepDeep", "yawn": "打哈欠 Yawn", "stretch": "伸懶腰 Stretch",
    "wave": "揮手 Wave", "dance": "跳舞 Dance", "happy": "跳躍 Happy",
    "fall": "掉落 Fall", "recover": "爬起來 Recover", "drag": "拖曳 Drag",
}


def load_font(size: int):
    for name in ("msjh.ttc", "msyh.ttc", "segoeui.ttf"):
        try:
            return ImageFont.truetype(f"C:/Windows/Fonts/{name}", size)
        except Exception:
            continue
    return ImageFont.load_default()


def main(char_id: str = "red_boy", view: str = "front", scale: float = 0.72):
    pack = CHARS / char_id
    manifest = json.loads((pack / "character.json").read_text(encoding="utf-8"))
    cw, ch = manifest["cell"]["w"], manifest["cell"]["h"]
    tw, th = int(cw * scale), int(ch * scale)

    rows = [c for c in ORDER if f"{c}/{view}" in manifest["clips"]]
    cols = max(manifest["clips"][f"{c}/{view}"]["frames"] for c in rows)

    pad, gap = 14, 6
    label_w = 190
    W = label_w + cols * (tw + gap) + pad
    H = pad + len(rows) * (th + gap) + pad
    img = Image.new("RGB", (W, H), (247, 243, 236))
    d = ImageDraw.Draw(img)
    font = load_font(15)
    small = load_font(12)

    for r, clip in enumerate(rows):
        y = pad + r * (th + gap)
        meta = manifest["clips"][f"{clip}/{view}"]
        d.text((pad, y + th // 2 - 12), LABEL.get(clip, clip), fill=(52, 36, 36), font=font)
        d.text((pad, y + th // 2 + 6),
               f"{meta['frames']}f @ {meta['fps']}fps {'loop' if meta['loop'] else 'once'}",
               fill=(150, 130, 124), font=small)
        sheet = Image.open(pack / meta["sheet"]).convert("RGBA").resize(
            (tw * meta["frames"], th), Image.NEAREST)
        for f in range(meta["frames"]):
            tile = sheet.crop((f * tw, 0, (f + 1) * tw, th))
            x = label_w + f * (tw + gap)
            d.rectangle([x, y, x + tw - 1, y + th - 1], outline=(232, 222, 214))
            img.paste(tile, (x, y), tile)

    OUT.mkdir(parents=True, exist_ok=True)
    dest = OUT / f"v11_animations_{char_id}.png"
    img.save(dest)
    print("wrote", dest, img.size)


if __name__ == "__main__":
    cid = sys.argv[1] if len(sys.argv) > 1 else "red_boy"
    view = sys.argv[2] if len(sys.argv) > 2 else "front"
    main(cid, view)
