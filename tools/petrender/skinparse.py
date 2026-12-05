"""Parse a 64x64 Minecraft skin into per-part, per-face textures (base + overlay).

Coordinate conventions used everywhere in this project
-----------------------------------------------------
* 1 unit == 1 skin texel (a Minecraft "pixel").
* x = right, y = up, z = towards the viewer (the character faces +z).
* Feet rest on y = 0.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import numpy as np
from PIL import Image

# u, v, w, h, d and overlay u, v for the classic 64x64 layout.
SKIN_LAYOUT = {
    "head":      dict(u=0,  v=0,  w=8, h=8,  d=8, ou=32, ov=0),
    "body":      dict(u=16, v=16, w=8, h=12, d=4, ou=16, ov=32),
    "right_arm": dict(u=40, v=16, w=4, h=12, d=4, ou=40, ov=32),
    "right_leg": dict(u=0,  v=16, w=4, h=12, d=4, ou=0,  ov=32),
    "left_arm":  dict(u=32, v=48, w=4, h=12, d=4, ou=48, ov=48),
    "left_leg":  dict(u=16, v=48, w=4, h=12, d=4, ou=0,  ov=48),
}

FACE_ORDER = ("top", "bottom", "right", "front", "left", "back")


def face_boxes(u: int, v: int, w: int, h: int, d: int) -> dict[str, tuple[int, int, int, int]]:
    return {
        "top":    (u + d,         v,     w, d),
        "bottom": (u + d + w,     v,     w, d),
        "right":  (u,             v + d, d, h),
        "front":  (u + d,         v + d, w, h),
        "left":   (u + d + w,     v + d, d, h),
        "back":   (u + d + w + d, v + d, w, h),
    }


@dataclass
class PartTextures:
    name: str
    size: tuple[int, int, int]          # w, h, d in texels
    base: dict[str, np.ndarray]         # face -> (h, w, 4) uint8
    overlay: dict[str, np.ndarray] | None = None
    overlay_inflate: float = 0.5

    def has_overlay(self) -> bool:
        if not self.overlay:
            return False
        return any(np.asarray(img)[..., 3].max() > 0 for img in self.overlay.values())


@dataclass
class Skin:
    path: str
    image: np.ndarray
    parts: dict[str, PartTextures] = field(default_factory=dict)
    palette: list[tuple[tuple[int, int, int], int]] = field(default_factory=list)


def _crop(arr: np.ndarray, box: tuple[int, int, int, int]) -> np.ndarray:
    x, y, w, h = box
    return arr[y:y + h, x:x + w].copy()


def load_skin(path: str) -> Skin:
    img = Image.open(path).convert("RGBA")
    if img.size not in ((64, 64), (64, 32)):
        raise ValueError(f"Unsupported skin size {img.size}; expected 64x64 or 64x32")
    arr = np.array(img, dtype=np.uint8)
    skin = Skin(path=path, image=arr)

    for name, lay in SKIN_LAYOUT.items():
        base = {f: _crop(arr, b) for f, b in face_boxes(lay["u"], lay["v"], lay["w"], lay["h"], lay["d"]).items()}
        overlay = None
        if arr.shape[0] >= 64:  # modern skin with overlay layer
            overlay = {f: _crop(arr, b) for f, b in face_boxes(lay["ou"], lay["ov"], lay["w"], lay["h"], lay["d"]).items()}
        skin.parts[name] = PartTextures(name=name, size=(lay["w"], lay["h"], lay["d"]),
                                        base=base, overlay=overlay,
                                        overlay_inflate=0.5 if name == "head" else 0.25)

    # Global palette (opaque texels only, sorted by frequency).
    flat = arr.reshape(-1, 4)
    flat = flat[flat[:, 3] > 0]
    colors, counts = np.unique(flat, axis=0, return_counts=True)
    order = np.argsort(-counts)
    skin.palette = [(tuple(int(c) for c in colors[i][:3]), int(counts[i])) for i in order]
    return skin


# ---------------------------------------------------------------------------
# Face texture variants (blink / sleep) generated from the base head texture.
# ---------------------------------------------------------------------------

def eye_pixels(front: np.ndarray, bg=(254, 246, 213, 255)) -> list[tuple[int, int]]:
    """Locate eye texels on the face: non-background texels in the lower half."""
    h, w = front.shape[:2]
    bg = np.array(bg, dtype=np.uint8)
    eyes = []
    for y in range(h // 2, h):
        for x in range(w):
            px = front[y, x]
            if px[3] > 0 and not np.array_equal(px, bg):
                eyes.append((x, y))
    return eyes


def make_blink_face(front: np.ndarray, bg=(254, 246, 213, 255), line=(58, 36, 36, 255)) -> np.ndarray:
    """Return a copy of the face with the eyes replaced by closed-eye lines."""
    out = front.copy()
    eyes = eye_pixels(front, bg)
    for x, y in eyes:
        out[y, x] = np.array(bg, dtype=np.uint8)
    # draw a 1px line at the lowest eye row of each eye column
    cols = sorted({x for x, _ in eyes})
    if cols:
        yline = max(y for _, y in eyes)
        for x in cols:
            out[yline, x] = np.array(line, dtype=np.uint8)
    return out


def make_sleep_face(front: np.ndarray, bg=(254, 246, 213, 255), line=(58, 36, 36, 255)) -> np.ndarray:
    out = make_blink_face(front, bg, line)
    # add a small mouth (2 px) under the eyes
    h, w = front.shape[:2]
    cx = w // 2
    out[h - 2, cx - 1] = np.array(line, dtype=np.uint8)
    out[h - 2, cx] = np.array(line, dtype=np.uint8)
    return out


def make_yawn_face(front: np.ndarray, bg=(254, 246, 213, 255), line=(58, 36, 36, 255),
                   mouth=(146, 7, 7, 255)) -> np.ndarray:
    """Closed eyes plus an open mouth, used by the yawn / stretch clips."""
    out = make_blink_face(front, bg, line)
    h, w = front.shape[:2]
    cx = w // 2
    # 2x2 open mouth sitting on the last two face rows
    out[h - 3, cx - 1] = np.array(mouth, dtype=np.uint8)
    out[h - 3, cx] = np.array(mouth, dtype=np.uint8)
    out[h - 2, cx - 1] = np.array(line, dtype=np.uint8)
    out[h - 2, cx] = np.array(line, dtype=np.uint8)
    return out
