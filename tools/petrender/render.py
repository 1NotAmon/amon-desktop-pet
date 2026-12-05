"""Orthographic box-model renderer (ray casting) used to turn a Minecraft skin
into crisp 2D desktop-pet sprites.

Every body part is a cuboid carrying six face textures.  Rays are cast through
every pixel, so occlusion between parts, the inflated overlay layer and posed
limbs are all resolved correctly, which is what keeps the front / side / back
views consistent with each other.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import math
import numpy as np
from PIL import Image

FACE_SHADE = {
    "top": 1.02, "bottom": 0.66, "front": 0.98,
    "right": 0.88, "left": 0.82, "back": 0.92,
}
EPS = 1e-9


@dataclass
class Box:
    name: str
    half: np.ndarray                 # (3,) half extents
    center: np.ndarray               # (3,) rest center in model space
    pivot: np.ndarray                # (3,) rotation origin
    rot: np.ndarray = field(default_factory=lambda: np.eye(3))
    base: dict[str, np.ndarray] = field(default_factory=dict)
    overlay: dict[str, np.ndarray] | None = None
    inflate: float = 0.5
    tint: float = 1.0                # extra brightness multiplier (per part)

    # -- geometry helpers ---------------------------------------------------
    def world_matrix(self) -> tuple[np.ndarray, np.ndarray]:
        """Return (R, T) so that world = R @ local + T for local coords centred
        on the box centre."""
        r = self.rot
        t = self.pivot + r @ (self.center - self.pivot)
        return r, t

    def corners(self) -> np.ndarray:
        r, t = self.world_matrix()
        signs = np.array([[sx, sy, sz] for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)], dtype=float)
        return (signs * self.half) @ r.T + t


def euler(x=0.0, y=0.0, z=0.0) -> np.ndarray:
    """Rotation matrix (degrees), applied Z * Y * X."""
    rx, ry, rz = map(math.radians, (x, y, z))
    cx, sx, cy, sy, cz, sz = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
    mx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    my = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    mz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return mz @ my @ mx


def camera(yaw_deg: float, pitch_deg: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    yaw, pitch = math.radians(yaw_deg), math.radians(pitch_deg)
    fwd = np.array([-math.sin(yaw) * math.cos(pitch), -math.sin(pitch), -math.cos(yaw) * math.cos(pitch)])
    right = np.cross(fwd, np.array([0.0, 1.0, 0.0]))
    right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    return fwd, right, up


def _ray_box(o: np.ndarray, d: np.ndarray, half: np.ndarray):
    """Vectorised slab intersection. Returns t, axis index, sign of normal."""
    inv = 1.0 / np.where(np.abs(d) < EPS, EPS * np.sign(d + EPS), d)
    t1 = (-half - o) * inv
    t2 = (half - o) * inv
    tmin = np.minimum(t1, t2)
    tmax = np.maximum(t1, t2)
    t_enter = tmin.max(axis=1)
    t_exit = tmax.min(axis=1)
    hit = (t_exit >= t_enter) & (t_exit > 0)
    axis = tmin.argmax(axis=1)
    sign = -np.sign(d[np.arange(len(d)), axis])
    t = np.where(t_enter > 0, t_enter, t_exit)
    return t, axis, sign, hit


def _sample(tex: np.ndarray, face: str, p: np.ndarray, half: np.ndarray) -> np.ndarray:
    h, w = tex.shape[:2]
    hx, hy, hz = half
    if face == "front":
        u = (p[:, 0] + hx) / (2 * hx); v = (hy - p[:, 1]) / (2 * hy)
    elif face == "back":
        u = (hx - p[:, 0]) / (2 * hx); v = (hy - p[:, 1]) / (2 * hy)
    elif face == "right":
        u = (p[:, 2] + hz) / (2 * hz); v = (hy - p[:, 1]) / (2 * hy)
    elif face == "left":
        u = (hz - p[:, 2]) / (2 * hz); v = (hy - p[:, 1]) / (2 * hy)
    elif face == "top":
        u = (p[:, 0] + hx) / (2 * hx); v = (hz - p[:, 2]) / (2 * hz)
    else:  # bottom
        u = (p[:, 0] + hx) / (2 * hx); v = (p[:, 2] + hz) / (2 * hz)
    xi = np.clip((u * w).astype(int), 0, w - 1)
    yi = np.clip((v * h).astype(int), 0, h - 1)
    return tex[yi, xi].astype(float) / 255.0


FACES = ("right", "left", "front", "back", "top", "bottom")
AXIS_FACE = {0: ("right", "left"), 1: ("top", "bottom"), 2: ("front", "back")}


def render_boxes(boxes: list[Box], cell_w: int, cell_h: int, ppu: float,
                 origin_x: float, origin_y: float, yaw: float, pitch: float,
                 ss: int = 2, outline: int = 2,
                 outline_color=(38, 24, 24)) -> np.ndarray:
    """Render to an RGBA uint8 array of (cell_h, cell_w).

    origin_x / origin_y are the screen coordinates (in output pixels) of the
    world origin (0,0,0), measured from the cell's bottom-left corner.
    """
    W, H = cell_w * ss, cell_h * ss
    fwd, right, up = camera(yaw, pitch)
    pix = 1.0 / (ppu * ss)

    xs = (np.arange(W) + 0.5) * pix - origin_x / ppu
    ys = cell_h / ppu - origin_y / ppu - (np.arange(H) + 0.5) * pix
    gx, gy = np.meshgrid(xs, ys)
    o = right[None, :] * gx.reshape(-1, 1) + up[None, :] * gy.reshape(-1, 1) - fwd[None, :] * 200.0
    d = np.broadcast_to(fwd, o.shape).copy()

    n = o.shape[0]
    best_t = np.full(n, np.inf)
    out = np.zeros((n, 4))

    for box in boxes:
        r, t0 = box.world_matrix()
        for layer, tex, inflate in (("base", box.base, 0.0), ("overlay", box.overlay, box.inflate)):
            if not tex:
                continue
            half = box.half + inflate
            ol = (o - t0) @ r
            dl = d @ r
            t, axis, sign, hit = _ray_box(ol, dl, half)
            if not hit.any():
                continue
            idx = np.nonzero(hit)[0]
            p = ol[idx] + t[idx, None] * dl[idx]
            rgba = np.zeros((len(idx), 4))
            for a in (0, 1, 2):
                sel = axis[idx] == a
                if not sel.any():
                    continue
                pos, neg = AXIS_FACE[a]
                # split by normal sign
                sp = sel & (sign[idx] > 0)
                sn = sel & (sign[idx] < 0)
                if sp.any():
                    f = pos
                    rgba[sp] = _sample(tex[f], f, p[sp], half)
                    rgba[sp, :3] *= FACE_SHADE[f] * box.tint
                if sn.any():
                    f = neg
                    rgba[sn] = _sample(tex[f], f, p[sn], half)
                    rgba[sn, :3] *= FACE_SHADE[f] * box.tint
            keep = (rgba[:, 3] > 0.02) & (t[idx] < best_t[idx])
            kidx = idx[keep]
            best_t[kidx] = t[idx][keep]
            out[kidx] = rgba[keep]

    img = out.reshape(H, W, 4)
    # supersample downsample
    if ss > 1:
        img = img.reshape(cell_h, ss, cell_w, ss, 4).mean(axis=(1, 3))
    img[..., :3] = np.clip(img[..., :3], 0, 1)
    img[..., 3] = np.clip(img[..., 3], 0, 1)

    alpha = img[..., 3]
    if outline > 0:
        mask = alpha > 0.35
        grown = mask.copy()
        for _ in range(outline):
            g = grown.copy()
            g[1:, :] |= grown[:-1, :]
            g[:-1, :] |= grown[1:, :]
            g[:, 1:] |= grown[:, :-1]
            g[:, :-1] |= grown[:, 1:]
            grown = g
        ring = grown & ~mask
        oc = np.array(outline_color, dtype=float) / 255.0
        img[ring, :3] = oc
        img[ring, 3] = 1.0
        # soften anti-aliased edge alpha only where the outline is absent
    rgba8 = (np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)
    return rgba8


def project_bounds(boxes: list[Box], yaw: float, pitch: float) -> tuple[float, float, float, float]:
    """Return (min_x, max_x, min_y, max_y) of the projected model in world units."""
    fwd, right, up = camera(yaw, pitch)
    pts = np.concatenate([b.corners() for b in boxes], axis=0)
    sx = pts @ right
    sy = pts @ up
    return float(sx.min()), float(sx.max()), float(sy.min()), float(sy.max())


def save_png(arr: np.ndarray, path: str) -> None:
    Image.fromarray(arr, mode="RGBA").save(path)
