"""Build one character pack from a Minecraft skin (used by the settings centre).

    python tools/build_one.py --skin path/to/skin.png --id my_skin --name "阿孟"

The heavy lifting lives in tools/petrender/build.py; this wrapper only resolves
paths relative to the repository so the Electron main process can spawn it.
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

from petrender.build import build  # noqa: E402


def main() -> int:
    import argparse

    ap = argparse.ArgumentParser()
    ap.add_argument("--skin", required=True)
    ap.add_argument("--id", required=True)
    ap.add_argument("--name", required=True)
    ap.add_argument("--profile", default="chibi")
    ap.add_argument("--out", default=None)
    args = ap.parse_args()

    skin = Path(args.skin).resolve()
    if not skin.exists():
        print(f"skin not found: {skin}", file=sys.stderr)
        return 2

    out = Path(args.out).resolve() if args.out else (ROOT.parent / "assets" / "characters" / args.id)
    build(str(skin), args.id, args.name, args.profile, str(out), order=10)
    print(f"built {args.name} -> {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
