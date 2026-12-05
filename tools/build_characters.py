#!/usr/bin/env python3
"""Rebuild every character pack + documentation figures from source assets.

    python3 tools/build_characters.py
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))

from petrender.build import build          # noqa: E402
from make_test_char import build as build_test   # noqa: E402

SKIN = ROOT / 'assets' / 'skins' / 'red_boy_skin.png'
CHARS = ROOT / 'assets' / 'characters'


def main():
    print('== red_boy (classic, 1:1 skin proportions)')
    build(SKIN, 'red_boy', '阿孟', 'classic', CHARS / 'red_boy', order=1)
    print('== red_boy_chibi (desktop-pet proportions)')
    build(SKIN, 'red_boy_chibi', '阿孟（Q版）', 'chibi', CHARS / 'red_boy_chibi', order=2)
    print('== test_slime (placeholder)')
    build_test(str(CHARS / 'test_slime'))
    print('done')


if __name__ == '__main__':
    main()
