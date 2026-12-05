"""Build a posed box model from parsed skin textures."""
from __future__ import annotations

from dataclasses import dataclass
import math
import numpy as np

from .skinparse import Skin
from .render import Box, euler

PROFILES = {
    # true-to-skin proportions (1 texel = 1 unit)
    "classic": dict(leg_h=12.0, body_h=12.0, arm_h=12.0, head=8.0, shoulder_drop=1.0),
    # desktop-pet proportions: bigger head, shorter limbs
    "chibi":   dict(leg_h=10.2, body_h=8.6, arm_h=9.2, head=10.6, shoulder_drop=0.8),
}


@dataclass
class Pose:
    bob: float = 0.0            # vertical offset of the whole body (units)
    lean: float = 0.0           # whole-body tilt, degrees around x
    head: tuple[float, float, float] = (0.0, 0.0, 0.0)
    body: tuple[float, float, float] = (0.0, 0.0, 0.0)
    arm_r: tuple[float, float, float] = (0.0, 0.0, 0.0)
    arm_l: tuple[float, float, float] = (0.0, 0.0, 0.0)
    leg_r: tuple[float, float, float] = (0.0, 0.0, 0.0)
    leg_l: tuple[float, float, float] = (0.0, 0.0, 0.0)
    face: str = "normal"        # normal | blink | sleep


class CharacterModel:
    def __init__(self, skin: Skin, profile: str = "chibi", blink: bool = True, sleep: bool = True):
        self.skin = skin
        self.profile_name = profile
        self.p = PROFILES[profile]
        self.blink = blink
        self.sleep = sleep
        self._prepare_faces()

    # ------------------------------------------------------------------
    def _prepare_faces(self):
        from .skinparse import make_blink_face, make_sleep_face, make_yawn_face
        self.faces = {}
        for name, part in self.skin.parts.items():
            base = dict(part.base)
            overlay = dict(part.overlay) if part.has_overlay() else None
            if name == "head":
                base["front@blink"] = make_blink_face(base["front"])
                base["front@sleep"] = make_sleep_face(base["front"])
                base["front@yawn"] = make_yawn_face(base["front"])
            self.faces[name] = (base, overlay)

    def boxes(self, pose: Pose) -> list[Box]:
        p = self.p
        leg_h, body_h, arm_h, head = p["leg_h"], p["body_h"], p["arm_h"], p["head"]
        s = head / 8.0
        bob = pose.bob
        out: list[Box] = []

        def add(name, size, center, pivot, rot, tint=1.0):
            base, overlay = self.faces[name]
            if pose.face != "normal" and f"front@{pose.face}" in base:
                base = dict(base)
                base["front"] = base[f"front@{pose.face}"]
            b = Box(name=name, half=np.array(size, dtype=float) / 2.0,
                    center=np.array(center, dtype=float) + np.array([0, bob, 0]),
                    pivot=np.array(pivot, dtype=float) + np.array([0, bob, 0]),
                    rot=euler(*rot), base=base, overlay=overlay,
                    inflate=self.skin.parts[name].overlay_inflate, tint=tint)
            out.append(b)

        shoulder = leg_h + body_h - p["shoulder_drop"]
        add("right_leg", (4, leg_h, 4), (-2, leg_h / 2, 0), (-2, leg_h, 0), pose.leg_r)
        add("left_leg", (4, leg_h, 4), (2, leg_h / 2, 0), (2, leg_h, 0), pose.leg_l)
        add("body", (8, body_h, 4), (0, leg_h + body_h / 2, 0), (0, leg_h, 0), pose.body)
        add("right_arm", (4, arm_h, 4), (-6, shoulder - arm_h / 2, 0), (-4.2, shoulder, 0), pose.arm_r, 0.97)
        add("left_arm", (4, arm_h, 4), (6, shoulder - arm_h / 2, 0), (4.2, shoulder, 0), pose.arm_l, 0.97)
        add("head", (8 * s, 8 * s, 8 * s), (0, leg_h + body_h + 4 * s, 0), (0, leg_h + body_h, 0), pose.head)

        if pose.lean:
            r = euler(pose.lean, 0, 0)
            foot = np.array([0.0, 0.0, 0.0])
            for b in out:
                b.center = foot + r @ (b.center - foot)
                b.pivot = foot + r @ (b.pivot - foot)
                b.rot = r @ b.rot
        return out


def lerp_pose(a: Pose, b: Pose, t: float) -> Pose:
    """Linear blend used for transitions / eased idle."""
    def mix(x, y):
        return x + (y - x) * t
    out = Pose()
    for f in ("bob", "lean"):
        setattr(out, f, mix(getattr(a, f), getattr(b, f)))
    for f in ("head", "body", "arm_r", "arm_l", "leg_r", "leg_l"):
        setattr(out, f, tuple(mix(u, v) for u, v in zip(getattr(a, f), getattr(b, f))))
    out.face = b.face
    return out
