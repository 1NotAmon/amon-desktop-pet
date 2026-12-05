"""Animation clips expressed as pose functions (angles in degrees, units in texels).

Every clip is a pure function of the pose count, so the sprite pipeline can
render identical-looking characters for any view and any clip.  Clip metadata
(fps / loop) is declared in ``CLIPS`` at the bottom; the runtime clip registry
in ``src/renderer/clips.js`` adds priorities and interruption rules on top.
"""
from __future__ import annotations

import math

from .model import Pose, lerp_pose

TAU = math.tau


def _t(i, n):
    return TAU * i / n


def idle(leg_h=8.6, n=6):
    frames = []
    for i in range(n):
        t = _t(i, n)
        bob = 0.30 * math.sin(t)
        frames.append(Pose(
            bob=bob,
            head=(1.2 * math.sin(t + 0.6), 2.2 * math.sin(t), 0),
            body=(0, 0, 0.8 * math.sin(t + 1.2)),
            arm_r=(2.5 * math.sin(t + 0.4), 0, -3.0 - 1.2 * math.sin(t)),
            arm_l=(2.5 * math.sin(t + 0.4), 0, 3.0 + 1.2 * math.sin(t)),
            leg_r=(0, 0, -1.0), leg_l=(0, 0, 1.0),
        ))
    return frames


def blink():
    return [Pose(face="normal"), Pose(face="blink"), Pose(face="blink"), Pose(face="normal")]


def walk(leg_h=8.6, n=8, amp=30.0):
    frames = []
    for i in range(n):
        t = _t(i, n)
        s = math.sin(t)
        bob = 0.55 * abs(math.sin(t * 2)) - 0.15
        frames.append(Pose(
            bob=bob,
            lean=2.0,
            head=(-1.0 + 1.0 * math.cos(t * 2), 2.0 * s, 0),
            body=(0, 2.0 * s, 0),
            leg_r=(amp * s, 0, -1.0),
            leg_l=(-amp * s, 0, 1.0),
            arm_r=(-0.8 * amp * s, 0, -3.0),
            arm_l=(0.8 * amp * s, 0, 3.0),
        ))
    return frames


def run(leg_h=8.6, n=8, amp=46.0):
    """Faster, wider stride than walk plus a forward lean."""
    frames = []
    for i in range(n):
        t = _t(i, n)
        s = math.sin(t)
        bob = 0.95 * abs(math.sin(t * 2)) - 0.25
        frames.append(Pose(
            bob=bob,
            lean=8.0,
            head=(-3.0 + 2.0 * math.cos(t * 2), 3.0 * s, 0),
            body=(0, 3.0 * s, 0),
            leg_r=(amp * s, 0, -2.0),
            leg_l=(-amp * s, 0, 2.0),
            arm_r=(-0.9 * amp * s, 0, -10.0),
            arm_l=(0.9 * amp * s, 0, 10.0),
        ))
    return frames


def wave(n=8):
    frames = []
    for i in range(n):
        t = _t(i, n)
        swing = 12 * math.sin(t * 2)
        frames.append(Pose(
            bob=0.15 * math.sin(t),
            head=(2.0, -6.0, -4.0),
            body=(0, 0, -2.0),
            arm_r=(0, 0, -4.0),
            arm_l=(swing, 0, 122.0 + 4 * math.sin(t)),
            leg_r=(0, 0, -1.0), leg_l=(0, 0, 1.0),
        ))
    return frames


def dance(n=8):
    """Two-step dance: hips sway, arms alternate up, head bobs to the beat."""
    frames = []
    for i in range(n):
        t = _t(i, n)
        s, c = math.sin(t), math.cos(t)
        frames.append(Pose(
            bob=0.55 * abs(s) - 0.2,
            lean=3.0 * s,
            head=(2.0 * c, 10.0 * s, -5.0 * s),
            body=(0, 7.0 * s, 4.0 * s),
            arm_r=(-15.0 + 20.0 * s, 0, -(72.0 - 46.0 * s)),
            arm_l=(-15.0 - 20.0 * s, 0, 72.0 + 46.0 * s),
            leg_r=(10.0 * s, 0, -7.0),
            leg_l=(-10.0 * s, 0, 7.0),
        ))
    return frames


def crouch(n=4):
    """Low profile: the whole body tips forward while the knees fold a little."""
    frames = []
    for i in range(n):
        t = _t(i, n)
        frames.append(Pose(
            bob=-1.5 + 0.15 * math.sin(t),
            lean=20.0,
            head=(10.0, 0, 0),
            arm_r=(-34.0, 0, -14.0),
            arm_l=(-34.0, 0, 14.0),
            leg_r=(9.0, 0, -13.0),
            leg_l=(9.0, 0, 13.0),
        ))
    return frames


def yawn(n=8):
    """One-shot: arms drift up, head tilts back and the mouth opens."""
    frames = []
    for i in range(n):
        u = i / (n - 1)
        k = math.sin(math.pi * u)
        frames.append(Pose(
            bob=0.2 * k,
            head=(-10.0 * k, 0, 0),
            arm_r=(-10.0 * k, 0, -(30.0 + 95.0 * k)),
            arm_l=(-10.0 * k, 0, 30.0 + 95.0 * k),
            leg_r=(0, 0, -1.0), leg_l=(0, 0, 1.0),
            face="yawn" if k > 0.25 else "normal",
        ))
    return frames


def lookaround(n=8):
    """Head sweeps left and right while the shoulders follow slightly."""
    frames = []
    for i in range(n):
        t = _t(i, n)
        s = math.sin(t)
        frames.append(Pose(
            bob=0.10 * math.sin(t * 2),
            head=(0, 32.0 * s, 3.0 * s),
            body=(0, 6.0 * s, 0),
            arm_r=(0, 0, -3.0), arm_l=(0, 0, 3.0),
            leg_r=(0, 0, -1.0), leg_l=(0, 0, 1.0),
        ))
    return frames


def stretch(n=8):
    """One-shot stretch: arms straight up, back arched, small rise on the toes."""
    frames = []
    for i in range(n):
        u = i / (n - 1)
        k = math.sin(math.pi * u)
        frames.append(Pose(
            bob=0.35 * k,
            lean=-4.0 * k,
            head=(-6.0 * k, 0, 0),
            arm_r=(0, 0, -(10.0 + 140.0 * k)),
            arm_l=(0, 0, 10.0 + 140.0 * k),
            leg_r=(0, 0, -3.0), leg_l=(0, 0, 3.0),
            face="yawn" if k > 0.55 else "normal",
        ))
    return frames


def fall(n=4):
    """Airborne: arms flail overhead, legs splayed."""
    frames = []
    for i in range(n):
        t = _t(i, n)
        s = math.sin(t)
        frames.append(Pose(
            head=(-8.0, 0, 0),
            arm_r=(-20.0 * s, 0, -150.0 - 8.0 * s),
            arm_l=(20.0 * s, 0, 150.0 + 8.0 * s),
            leg_r=(22.0 + 8.0 * s, 0, -6.0),
            leg_l=(-22.0 - 8.0 * s, 0, 6.0),
        ))
    return frames


def recover(leg_h=8.6, n=6):
    """One-shot get-up: seated -> half crouch -> standing."""
    sit = sit_pose(leg_h)
    mid = Pose(bob=-(leg_h * 0.35), lean=14.0, head=(12.0, 0, 0),
               arm_r=(-30.0, 0, -8.0), arm_l=(-30.0, 0, 8.0),
               leg_r=(30.0, 0, -3.0), leg_l=(30.0, 0, 3.0))
    stand = Pose(leg_r=(0, 0, -1.0), leg_l=(0, 0, 1.0),
                 arm_r=(0, 0, -3.0), arm_l=(0, 0, 3.0))
    frames = []
    for i in range(n):
        u = i / (n - 1)
        if u < 0.55:
            frames.append(lerp_pose(sit, mid, min(1.0, u / 0.55)))
        else:
            frames.append(lerp_pose(mid, stand, (u - 0.55) / 0.45))
    return frames


def peek(n=6):
    """Leaning out from behind a screen edge, hand shading the eyes."""
    frames = []
    for i in range(n):
        t = _t(i, n)
        s = math.sin(t)
        frames.append(Pose(
            bob=-0.2,
            head=(2.0, 28.0 + 6.0 * s, -10.0),
            body=(0, 10.0, -6.0),
            arm_r=(0, 0, -4.0),
            arm_l=(-35.0, 0, 20.0),
            leg_r=(0, 0, -2.0), leg_l=(0, 0, 2.0),
        ))
    return frames


def sit_pose(leg_h=8.6):
    return Pose(
        bob=-(leg_h - 1.0),
        lean=-3.0,
        head=(7.0, 0, 0),
        arm_r=(-38.0, 0, -10.0),
        arm_l=(-38.0, 0, 10.0),
        leg_r=(84.0, 0, -10.0),
        leg_l=(84.0, 0, 10.0),
    )


def sit(leg_h=8.6, n=4):
    """Relaxed seated pose, eyes open, gentle breathing."""
    base = sit_pose(leg_h)
    frames = []
    for i in range(n):
        t = _t(i, n)
        p = Pose(**{**base.__dict__})
        p.bob = base.bob + 0.18 * math.sin(t)
        p.head = (base.head[0] + 1.2 * math.sin(t + 0.4), 4.0 * math.sin(t), 0)
        frames.append(p)
    return frames


def sleep(leg_h=8.6, n=4):
    base = sit_pose(leg_h)
    frames = []
    for i in range(n):
        t = _t(i, n)
        p = Pose(**{**base.__dict__})
        p.bob = base.bob + 0.22 * math.sin(t)
        p.head = (base.head[0] + 3.0 * math.sin(t + 0.5), 0, 3.0)
        p.face = "sleep"
        frames.append(p)
    return frames


def sleepdeep(leg_h=8.6, n=6):
    """Curled up, head down, arms hugging the knees, very slow breathing."""
    base = sit_pose(leg_h)
    frames = []
    for i in range(n):
        t = _t(i, n)
        p = Pose(**{**base.__dict__})
        p.bob = base.bob - 0.5 + 0.12 * math.sin(t)
        p.head = (24.0 + 2.0 * math.sin(t), 6.0, 6.0)
        p.arm_r = (-70.0, 0, -12.0)
        p.arm_l = (-70.0, 0, 12.0)
        p.leg_r = (88.0, 0, -12.0)
        p.leg_l = (88.0, 0, 12.0)
        p.face = "sleep"
        frames.append(p)
    return frames


def sitedge(leg_h=8.6, n=6):
    """Sitting on the taskbar edge with the legs dangling over the side."""
    base = sit_pose(leg_h)
    frames = []
    for i in range(n):
        t = _t(i, n)
        s = math.sin(t)
        p = Pose(**{**base.__dict__})
        p.bob = base.bob + 0.15 * s
        p.head = (4.0, 8.0 * s, 0)
        p.leg_r = (84.0 + 6.0 * s, 0, -4.0)
        p.leg_l = (84.0 - 6.0 * s, 0, 4.0)
        frames.append(p)
    return frames


def drag(leg_h=8.6, n=4):
    frames = []
    for i in range(n):
        t = _t(i, n)
        frames.append(Pose(
            bob=0.0,
            head=(-4.0, 0, 3.0 * math.sin(t)),
            arm_r=(0, 0, -138.0 - 4 * math.sin(t)),
            arm_l=(0, 0, 138.0 + 4 * math.sin(t)),
            leg_r=(18.0 * math.sin(t), 0, -4.0),
            leg_l=(-18.0 * math.sin(t), 0, 4.0),
        ))
    return frames


def happy(leg_h=8.6, n=8):
    """Little jump used when the pet is clicked."""
    keys = []
    for i in range(n):
        u = i / (n - 1)
        if u < 0.2:
            bob, legs = -0.9 * (u / 0.2), 6.0
        elif u < 0.6:
            k = (u - 0.2) / 0.4
            bob, legs = 3.2 * math.sin(math.pi * k), 10.0
        else:
            k = (u - 0.6) / 0.4
            bob, legs = 0.6 * math.sin(math.pi * k), 4.0
        arms = 70.0 * max(0.0, math.sin(math.pi * u))
        keys.append(Pose(
            bob=bob,
            head=(-4.0 * math.sin(math.pi * u), 0, 0),
            arm_r=(0, 0, -arms - 3), arm_l=(0, 0, arms + 3),
            leg_r=(legs, 0, -2.0), leg_l=(-legs, 0, 2.0),
        ))
    return keys


CLIPS = {
    "idle":       dict(frames=idle,       fps=6,  loop=True),
    "walk":       dict(frames=walk,       fps=12, loop=True),
    "run":        dict(frames=run,        fps=15, loop=True),
    "wave":       dict(frames=wave,       fps=12, loop=False),
    "dance":      dict(frames=dance,      fps=10, loop=True),
    "crouch":     dict(frames=crouch,     fps=6,  loop=True),
    "yawn":       dict(frames=yawn,       fps=6,  loop=False),
    "lookaround": dict(frames=lookaround, fps=6,  loop=True),
    "stretch":    dict(frames=stretch,    fps=8,  loop=False),
    "fall":       dict(frames=fall,       fps=10, loop=True),
    "recover":    dict(frames=recover,    fps=9,  loop=False),
    "peek":       dict(frames=peek,       fps=5,  loop=True),
    "sit":        dict(frames=sit,        fps=4,  loop=True),
    "sitedge":    dict(frames=sitedge,    fps=5,  loop=True),
    "sleep":      dict(frames=sleep,      fps=3,  loop=True),
    "sleepdeep":  dict(frames=sleepdeep,  fps=2,  loop=True),
    "drag":       dict(frames=drag,       fps=8,  loop=True),
    "happy":      dict(frames=happy,      fps=14, loop=False),
    "blink":      dict(frames=blink,      fps=12, loop=False),
}
