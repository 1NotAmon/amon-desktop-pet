"""CLI: compile a Minecraft skin into a desktop-pet character pack.

    python3 -m petrender.build --skin skin.png --id red_boy --name "阿孟" \
        --profile chibi --out assets/characters/red_boy
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from .skinparse import load_skin
from .model import CharacterModel, PROFILES
from .render import render_boxes, project_bounds
from . import anim

VIEWS = {"front": 0.0, "side": -45.0, "back": 180.0}
PITCH = 8.0
PPU = 4          # output pixels per skin texel
OUTLINE = 2
PAD = OUTLINE + 1


def clip_frames(model: CharacterModel, name: str, leg_h: float):
    spec = anim.CLIPS[name]
    fn = spec["frames"]
    try:
        return fn(leg_h=leg_h), spec
    except TypeError:
        return fn(), spec


def build(skin_path: str, char_id: str, name: str, profile: str, out_dir: str,
          ppu: int = PPU, clips: list[str] | None = None, preview: bool = True, order: int = 50):
    skin = load_skin(skin_path)
    model = CharacterModel(skin, profile)
    leg_h = PROFILES[profile]["leg_h"]
    clip_names = clips or list(anim.CLIPS.keys())
    out = Path(out_dir)
    (out / "sheets").mkdir(parents=True, exist_ok=True)

    # ---- pass 1: bounds over every frame & view ---------------------------
    min_x = min_y = math.inf
    max_x = max_y = -math.inf
    rendered: dict[str, dict[str, list[np.ndarray]]] = {}
    for cname in clip_names:
        frames, _ = clip_frames(model, cname, leg_h)
        rendered[cname] = {}
        for vname, yaw in VIEWS.items():
            imgs = []
            for pose in frames:
                boxes = model.boxes(pose)
                b = project_bounds(boxes, yaw, PITCH)
                min_x, max_x = min(min_x, b[0]), max(max_x, b[1])
                min_y, max_y = min(min_y, b[2]), max(max_y, b[3])
                imgs.append(boxes)
            rendered[cname][vname] = imgs

    cell_w = int(math.ceil((max_x - min_x) * ppu)) + 2 * PAD
    cell_h = int(math.ceil((max_y - min_y) * ppu)) + 2 * PAD
    origin_x = (0 - min_x) * ppu + PAD
    origin_y = (0 - min_y) * ppu + PAD
    anchor_x = origin_x
    anchor_y = cell_h - origin_y

    # ---- pass 2: render ---------------------------------------------------
    manifest_clips = {}
    for cname in clip_names:
        frames, spec = clip_frames(model, cname, leg_h)
        for vname, yaw in VIEWS.items():
            tiles = []
            for boxes in rendered[cname][vname]:
                tiles.append(render_boxes(boxes, cell_w, cell_h, ppu, origin_x, origin_y,
                                          yaw, PITCH, outline=OUTLINE))
            sheet = np.zeros((cell_h, cell_w * len(tiles), 4), dtype=np.uint8)
            for i, t in enumerate(tiles):
                sheet[:, i * cell_w:(i + 1) * cell_w] = t
            rel = f"sheets/{cname}_{vname}.png"
            Image.fromarray(sheet, "RGBA").save(out / rel)
            manifest_clips[f"{cname}/{vname}"] = {
                "sheet": rel, "frames": len(tiles), "fps": spec["fps"], "loop": spec["loop"],
            }
            print(f"  {rel}  {cell_w}x{cell_h} x{len(tiles)}")

    palette = [{"hex": "#%02x%02x%02x" % c, "count": n} for c, n in skin.palette[:12]]
    with open(skin_path, "rb") as fh:
        digest = hashlib.sha256(fh.read()).hexdigest()[:16]

    manifest = {
        "id": char_id,
        "name": name,
        "order": order,
        "version": 1,
        "generator": "skin2pet 1.0",
        "profile": profile,
        "ppu": ppu,
        "cell": {"w": cell_w, "h": cell_h},
        "anchor": {"x": round(anchor_x, 1), "y": round(anchor_y, 1)},
        "views": list(VIEWS.keys()),
        "clips": manifest_clips,
        "palette": palette,
        "source": {"skin_sha256": digest, "skin_size": list(Image.open(skin_path).size)},
    }
    (out / "character.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    if preview:
        make_preview(out, manifest, cell_w, cell_h)
    print(f"  cell={cell_w}x{cell_h} anchor=({anchor_x:.0f},{anchor_y:.0f}) -> {out/'character.json'}")
    return manifest


def make_preview(out: Path, manifest: dict, cell_w: int, cell_h: int):
    """Contact sheet: turnaround row + one strip per clip (front view)."""
    rows = [("front", "side", "back")]
    items = []
    for v in rows[0]:
        items.append(manifest["clips"][f"idle/{v}"])
    labels = ["正面 front", "側面 side", "背面 back"]

    # turnaround strip
    W = cell_w * 3
    H = cell_h + 22
    img = Image.new("RGBA", (W, H), (245, 242, 236, 255))
    d = ImageDraw.Draw(img)
    for i, (clip, label) in enumerate(zip(items, labels)):
        sheet = Image.open(out / clip["sheet"]).convert("RGBA")
        img.alpha_composite(sheet.crop((0, 0, cell_w, cell_h)), (i * cell_w, 22))
        d.text((i * cell_w + 6, 6), label, fill=(60, 40, 40, 255))
    img.save(out / "preview_turnaround.png")

    # animation sheet (front + side)
    anim_rows = ["idle", "walk", "run", "wave", "dance", "crouch",
                 "lookaround", "sit", "sleep", "sleepdeep", "happy", "fall"]
    widths = []
    for a in anim_rows:
        c = manifest["clips"][f"{a}/side"]
        widths.append(c["frames"])
    maxf = max(widths)
    W = cell_w * maxf
    H = (cell_h + 22) * len(anim_rows) + 22
    img = Image.new("RGBA", (W, H), (245, 242, 236, 255))
    d = ImageDraw.Draw(img)
    d.text((6, 6), f"{manifest['name']}  ({manifest['id']}, {manifest['profile']})", fill=(40, 30, 30, 255))
    for r, a in enumerate(anim_rows):
        clip = manifest["clips"][f"{a}/side"]
        sheet = Image.open(out / clip["sheet"]).convert("RGBA")
        y = 22 + r * (cell_h + 22)
        d.text((6, y + 4), a, fill=(60, 40, 40, 255))
        for f in range(clip["frames"]):
            img.alpha_composite(sheet.crop((f * cell_w, 0, (f + 1) * cell_w, cell_h)), (f * cell_w, y + 18))
    img.save(out / "preview_animations.png")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--skin", required=True)
    ap.add_argument("--id", required=True)
    ap.add_argument("--name", required=True)
    ap.add_argument("--profile", default="chibi", choices=list(PROFILES))
    ap.add_argument("--out", required=True)
    ap.add_argument("--ppu", type=int, default=PPU)
    ap.add_argument("--clips", nargs="*", default=None)
    ap.add_argument("--order", type=int, default=50)
    args = ap.parse_args()
    build(args.skin, args.id, args.name, args.profile, args.out, args.ppu, args.clips, order=args.order)


if __name__ == "__main__":
    main()
