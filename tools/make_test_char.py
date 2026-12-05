"""Procedurally build the placeholder "test" pet (a slime) with the same
renderer + manifest format as the skin-derived characters.

    python3 tools/make_test_char.py assets/characters/test_slime
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).parent))
from petrender.render import Box, render_boxes, project_bounds  # noqa: E402

T = 16  # texture size per face
GREEN = (106, 192, 74)
GREEN_D = (74, 150, 52)
GREEN_L = (150, 216, 120)
EYE = (24, 38, 24)
WHITE = (250, 255, 245)
MOUTH = (58, 110, 44)


def _rgba(img):
    return np.array(img.convert("RGBA"), dtype=np.uint8)


def make_textures():
    def blank(col):
        im = Image.new("RGBA", (T, T), col + (255,))
        return im

    # front face: eyes + smile
    f = blank(GREEN)
    d = ImageDraw.Draw(f)
    for y in range(T):
        d.line([(0, y), (T - 1, y)], fill=(int(GREEN[0] * (1 - 0.12 * y / T)),
                                           int(GREEN[1] * (1 - 0.10 * y / T)),
                                           int(GREEN[2] * (1 - 0.10 * y / T)), 255))
    d.rectangle([3, 4, 5, 8], fill=EYE + (255,))
    d.rectangle([10, 4, 12, 8], fill=EYE + (255,))
    d.rectangle([4, 5, 4, 6], fill=WHITE + (255,))
    d.rectangle([11, 5, 11, 6], fill=WHITE + (255,))
    d.rectangle([6, 11, 9, 11], fill=MOUTH + (255,))
    d.rectangle([5, 10, 5, 10], fill=MOUTH + (255,))
    d.rectangle([10, 10, 10, 10], fill=MOUTH + (255,))

    # sides / back: gradient + highlight
    def side(seed):
        s = blank(GREEN)
        dd = ImageDraw.Draw(s)
        for y in range(T):
            k = y / T
            col = tuple(int(GREEN[i] * (1 - 0.18 * k)) for i in range(3))
            dd.line([(0, y), (T - 1, y)], fill=col + (255,))
        dd.ellipse([3, 2, 9, 6], fill=GREEN_L + (255,))
        if seed:
            dd.rectangle([12, 12, 13, 13], fill=GREEN_D + (255,))
        return s

    top = blank(GREEN_L)
    dt = ImageDraw.Draw(top)
    dt.ellipse([3, 3, 10, 9], fill=(178, 232, 150, 255))
    bottom = blank(GREEN_D)

    faces = {
        "front": _rgba(f), "back": _rgba(side(0)), "right": _rgba(side(1)),
        "left": _rgba(side(0)), "top": _rgba(top), "bottom": _rgba(bottom),
    }
    return faces


def slime_box(faces, sx=1.0, sy=1.0, size=12.0):
    half = np.array([size * sx, size * sy, size * sx]) / 2
    return Box(name="slime", half=half, center=np.array([0, size * sy / 2, 0]),
               pivot=np.array([0.0, 0.0, 0.0]), base=faces, overlay=None)


def frames_for(clip):
    out = []
    if clip in ("idle", "lookaround", "sit", "crouch", "peek", "sitedge"):
        for i in range(4):
            t = math.tau * i / 4
            s = 1 + 0.05 * math.sin(t)
            out.append(dict(sx=1 / math.sqrt(s), sy=s))
    elif clip in ("walk", "run"):
        speed = 1.35 if clip == "run" else 1.0
        for i in range(6):
            t = math.tau * i / 6
            h = abs(math.sin(t))
            out.append(dict(sx=1 + 0.10 * (1 - h), sy=1 - 0.14 * (1 - h), hop=2.2 * h * speed))
    elif clip in ("happy", "dance", "fall", "recover", "wave", "yawn", "stretch"):
        for i in range(6):
            t = math.tau * i / 6
            out.append(dict(sx=1 + 0.12 * math.cos(t), sy=1 - 0.16 * math.cos(t), hop=3.5 * abs(math.sin(t))))
    else:  # sleep
        for i in range(4):
            t = math.tau * i / 4
            out.append(dict(sx=1.10 + 0.03 * math.sin(t), sy=0.82 + 0.02 * math.sin(t)))
    return out


CLIPS = {
    "idle": (6, True), "walk": (10, True), "run": (13, True), "happy": (12, False),
    "sleep": (2.5, True), "sleepdeep": (2, True), "sit": (4, True), "sitedge": (4, True),
    "dance": (10, True), "crouch": (5, True), "lookaround": (5, True), "peek": (4, True),
    "wave": (10, False), "yawn": (6, False), "stretch": (7, False), "fall": (9, True),
    "recover": (8, False), "drag": (8, True), "blink": (12, False),
}
VIEWS = {"front": 0.0, "side": -90.0, "back": 180.0}
PITCH, PPU, OUTLINE, PAD = 10.0, 4, 2, 3


def build(out_dir: str):
    faces = make_textures()
    out = Path(out_dir)
    (out / "sheets").mkdir(parents=True, exist_ok=True)

    boxes_by_clip = {}
    for cname in CLIPS:
        boxes_by_clip[cname] = []
        for f in frames_for(cname):
            b = slime_box(faces, f["sx"], f["sy"])
            b.center[1] += f.get("hop", 0.0)
            boxes_by_clip[cname].append([b])

    min_x = min_y = math.inf
    max_x = max_y = -math.inf
    for cname, fl in boxes_by_clip.items():
        for boxes in fl:
            for yaw in VIEWS.values():
                bb = project_bounds(boxes, yaw, PITCH)
                min_x, max_x = min(min_x, bb[0]), max(max_x, bb[1])
                min_y, max_y = min(min_y, bb[2]), max(max_y, bb[3])

    cw = int(math.ceil((max_x - min_x) * PPU)) + 2 * PAD
    ch = int(math.ceil((max_y - min_y) * PPU)) + 2 * PAD
    ox = (0 - min_x) * PPU + PAD
    oy = (0 - min_y) * PPU + PAD

    clips = {}
    for cname, (fps, loop) in CLIPS.items():
        for vname, yaw in VIEWS.items():
            tiles = [render_boxes(b, cw, ch, PPU, ox, oy, yaw, PITCH, outline=OUTLINE)
                     for b in boxes_by_clip[cname]]
            sheet = np.zeros((ch, cw * len(tiles), 4), dtype=np.uint8)
            for i, t in enumerate(tiles):
                sheet[:, i * cw:(i + 1) * cw] = t
            rel = f"sheets/{cname}_{vname}.png"
            Image.fromarray(sheet, "RGBA").save(out / rel)
            clips[f"{cname}/{vname}"] = {"sheet": rel, "frames": len(tiles), "fps": fps, "loop": loop}

    manifest = {
        "id": "test_slime", "name": "測試史萊姆", "order": 90, "version": 1,
        "generator": "petrender test-asset 1.0", "profile": "blob", "ppu": PPU,
        "cell": {"w": cw, "h": ch}, "anchor": {"x": round(ox, 1), "y": round(ch - oy, 1)},
        "views": list(VIEWS.keys()), "clips": clips,
        "palette": [{"hex": "#6ac04a", "count": 0}],
        "source": {"kind": "procedural", "note": "placeholder character"},
    }
    (out / "character.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"test character -> {out} cell={cw}x{ch} anchor=({ox:.0f},{ch-oy:.0f})")


if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 else "assets/characters/test_slime")
