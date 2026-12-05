"""Generate documentation figures from the source skin and the built packs."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SKIN = ROOT / 'assets' / 'skins' / 'red_boy_skin.png'
OUT = ROOT / 'docs' / 'images'
OUT.mkdir(parents=True, exist_ok=True)

SCALE = 8
MARGIN = 96

LAYOUT = {
    'head':      dict(u=0,  v=0,  w=8, h=8,  d=8, ou=32, ov=0),
    'body':      dict(u=16, v=16, w=8, h=12, d=4, ou=16, ov=32),
    'right_arm': dict(u=40, v=16, w=4, h=12, d=4, ou=40, ov=32),
    'right_leg': dict(u=0,  v=16, w=4, h=12, d=4, ou=0,  ov=32),
    'left_arm':  dict(u=32, v=48, w=4, h=12, d=4, ou=48, ov=48),
    'left_leg':  dict(u=16, v=48, w=4, h=12, d=4, ou=0,  ov=48),
}


def font(size):
    for p in ('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
              '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'):
        if Path(p).exists():
            try:
                return ImageFont.truetype(p, size)
            except OSError:
                pass
    return ImageFont.load_default()


def uv_map():
    skin = Image.open(SKIN).convert('RGBA')
    MS = 8
    W = 40 + 64 * MS + 40
    H = 52 + 64 * MS + 118
    canvas = Image.new('RGBA', (W, H), (250, 248, 243, 255))
    d = ImageDraw.Draw(canvas)
    f_small = font(10)
    f_tiny = font(8)
    f_title = font(15)
    f_legend = font(11)

    ox, oy = 40, 52
    big = skin.resize((64 * MS, 64 * MS), Image.NEAREST)
    bg = Image.new('RGBA', big.size, (235, 233, 228, 255))
    d0 = ImageDraw.Draw(bg)
    for y in range(0, 64, 4):
        for x in range(0, 64, 4):
            if (x // 4 + y // 4) % 2 == 0:
                d0.rectangle([x * MS, y * MS, (x + 4) * MS - 1, (y + 4) * MS - 1], fill=(223, 220, 214, 255))
    bg.alpha_composite(big)
    canvas.alpha_composite(bg, (ox, oy))

    # texel grid
    for i in range(65):
        c = (205, 202, 196, 110) if i % 8 else (150, 146, 140, 190)
        d.line([(ox + i * MS, oy), (ox + i * MS, oy + 64 * MS)], fill=c)
        d.line([(ox, oy + i * MS), (ox + 64 * MS, oy + i * MS)], fill=c)

    colors = {
        'head': (31, 119, 180), 'body': (44, 160, 44), 'right_arm': (214, 39, 40),
        'right_leg': (148, 103, 189), 'left_arm': (255, 127, 14), 'left_leg': (140, 86, 75),
    }
    order = ['head', 'body', 'right_arm', 'right_leg', 'left_arm', 'left_leg']
    names = {'head': 'head', 'body': 'body', 'right_arm': 'R arm', 'right_leg': 'R leg',
             'left_arm': 'L arm', 'left_leg': 'L leg'}

    def chip(x, y, text, fill, fg=(255, 255, 255)):
        w = d.textlength(text, font=f_tiny)
        d.rectangle([x, y, x + w + 6, y + 12], fill=fill)
        d.text((x + 3, y + 1), text, fill=fg, font=f_tiny)

    def block(u, v, w, h, dd, color, label, overlay=False):
        x0, y0 = ox + u * MS, oy + v * MS
        x1, y1 = x0 + (2 * w + 2 * dd) * MS, y0 + (h + dd) * MS
        if overlay:
            # dashed outline
            for xx in range(x0, x1, 8):
                d.line([(xx, y0), (min(xx + 4, x1), y0)], fill=color, width=2)
                d.line([(xx, y1), (min(xx + 4, x1), y1)], fill=color, width=2)
            for yy in range(y0, y1, 8):
                d.line([(x0, yy), (x0, min(yy + 4, y1))], fill=color, width=2)
                d.line([(x1, yy), (x1, min(yy + 4, y1))], fill=color, width=2)
            chip(x1 - 18, y0 + 1, label, color)
        else:
            d.rectangle([x0, y0, x1, y1], outline=color, width=3)
            chip(x0 + 1, y0 + 1, label, color)
            # face separators (right | front | left | back)
            for fx in (u + dd, u + dd + w, u + dd + w + dd):
                d.line([(ox + fx * MS, y0 + dd * MS), (ox + fx * MS, y1)], fill=(255, 255, 255, 200), width=1)

    for i, name in enumerate(order, 1):
        lay = LAYOUT[name]
        block(lay['u'], lay['v'], lay['w'], lay['h'], lay['d'], colors[name], f'{i} {names[name]}')
        if lay['ou'] is not None:
            block(lay['ou'], lay['ov'], lay['w'], lay['h'], lay['d'], (222, 110, 20), f'{i}o')

    d.text((40, 14), 'Minecraft 64x64 skin UV atlas (8x, 1 grid = 1 texel)', fill=(40, 30, 30), font=f_title)

    # legend
    ly = oy + 64 * MS + 12
    d.text((40, ly), 'Base layer (solid frame)                 Second layer / overlay (dashed, orange)',
           fill=(80, 70, 70), font=f_legend)
    ly += 20
    legend = [('1 head 8x8x8', 'head'), ('2 body 8x12x4', 'body'), ('3 right arm 4x12x4', 'right_arm'),
              ('4 right leg 4x12x4', 'right_leg'), ('5 left arm 4x12x4', 'left_arm'), ('6 left leg 4x12x4', 'left_leg')]
    for i, (t, k) in enumerate(legend):
        x = 40 + (i % 3) * 175
        y = ly + (i // 3) * 17
        d.rectangle([x, y + 3, x + 8, y + 11], fill=colors[k])
        d.text((x + 13, y), t, fill=(70, 60, 60), font=f_small)
    d.text((40, H - 18), 'Only the head has overlay pixels in this skin; body/arm/leg overlay layers are empty (transparent).',
           fill=(120, 60, 30), font=f_small)
    canvas.convert('RGB').save(OUT / 'skin_uv_map.png')
    big.save(OUT / 'skin_uv_raw.png')


def palette():
    skin = np.array(Image.open(SKIN).convert('RGBA'))
    flat = skin.reshape(-1, 4)
    flat = flat[flat[:, 3] > 0]
    colors, counts = np.unique(flat, axis=0, return_counts=True)
    order = np.argsort(-counts)
    names = {
        (112, 73, 73): '頭髮 hair', (254, 246, 213): '膚色 skin', (180, 6, 6): '上衣 red',
        (146, 7, 7): '陰影 dark red', (0, 0, 0): '長袖/長褲 black', (216, 216, 216): '條紋/鞋底 grey',
        (81, 80, 80): '金屬扣 metal', (213, 0, 0): '眼睛 eye',
    }
    rows = len(colors)
    W, H = 520, 46 * rows + 20
    img = Image.new('RGB', (W, H), (250, 248, 243))
    d = ImageDraw.Draw(img)
    f = font(13)
    fb = font(14)
    for i, idx in enumerate(order):
        c = tuple(int(x) for x in colors[idx][:3])
        n = int(counts[idx])
        y = 10 + i * 46
        d.rectangle([14, y, 70, y + 34], fill=c, outline=(60, 50, 50))
        d.text((84, y + 2), '#%02X%02X%02X' % c, fill=(40, 30, 30), font=fb)
        d.text((190, y + 3), names.get(c, ''), fill=(70, 60, 60), font=f)
        d.text((400, y + 3), f'{n} px', fill=(120, 110, 110), font=f)
    img.save(OUT / 'palette.png')


def pack_sheet(pack_dir, title, out_name, scale=2, views=('front', 'side', 'back'), clip='idle'):
    m = json.load(open(Path(pack_dir) / 'character.json'))
    cw, ch = m['cell']['w'], m['cell']['h']
    W = cw * len(views) * scale
    H = ch * scale + 40
    img = Image.new('RGBA', (W, H), (246, 243, 237, 255))
    d = ImageDraw.Draw(img)
    d.text((10, 10), title, fill=(50, 35, 35), font=font(14))
    for i, v in enumerate(views):
        c = m['clips'][f'{clip}/{v}']
        s = Image.open(Path(pack_dir) / c['sheet']).convert('RGBA')
        tile = s.crop((0, 0, cw, ch)).resize((cw * scale, ch * scale), Image.NEAREST)
        img.alpha_composite(tile, (i * cw * scale, 40))
        d.text((i * cw * scale + 6, 24), v, fill=(90, 70, 70), font=font(11))
    img.convert('RGB').save(OUT / out_name)


def strip(pack_dir, clips, out_name, scale=2):
    m = json.load(open(Path(pack_dir) / 'character.json'))
    cw, ch = m['cell']['w'], m['cell']['h']
    rows = []
    for c in clips:
        key = f'{c}/side'
        s = Image.open(Path(pack_dir) / m['clips'][key]['sheet']).convert('RGBA')
        n = m['clips'][key]['frames']
        rows.append((c, s.crop((0, 0, cw * n, ch)), n))
    maxn = max(r[2] for r in rows)
    W = cw * maxn * scale
    H = len(rows) * (ch * scale + 26) + 10
    img = Image.new('RGBA', (W, H), (246, 243, 237, 255))
    d = ImageDraw.Draw(img)
    for i, (name, tile, n) in enumerate(rows):
        y = 8 + i * (ch * scale + 26)
        d.text((8, y), name, fill=(70, 55, 55), font=font(12))
        t = tile.resize((tile.width * scale, tile.height * scale), Image.NEAREST)
        img.alpha_composite(t, (0, y + 18))
    img.convert('RGB').save(OUT / out_name)


if __name__ == '__main__':
    uv_map()
    palette()
    pack_sheet(ROOT / 'assets/characters/red_boy', 'red_boy (classic)', 'turnaround.png')
    pack_sheet(ROOT / 'assets/characters/red_boy_chibi', 'red_boy_chibi', 'turnaround_chibi.png')
    strip(ROOT / 'assets/characters/red_boy', ['idle', 'walk', 'wave', 'happy', 'sleep', 'drag'], 'animations.png')
    print('docs images ->', OUT)


def pipeline_figure():
    W, H = 1020, 300
    img = Image.new('RGB', (W, H), (250, 248, 243))
    d = ImageDraw.Draw(img)
    f_title = font(13)
    f_body = font(10)
    steps = [
        ('1  Skin PNG', ['64×64 RGBA', 'base + overlay']),
        ('2  UV parser', ['6 parts × 6 faces', 'front/side/back/top/bottom']),
        ('3  Box model', ['8×8×8 head', '8×12×4 torso, 4×12×4 limbs']),
        ('4  Pose & anim', ['7 clips', 'idle/walk/wave/…']),
        ('5  Ray caster', ['orthographic', 'yaw 0° / -90° / 180°']),
        ('6  Sprite sheets', ['3 views × 7 clips', 'transparent PNG']),
        ('7  character.json', ['cell / anchor / clips', 'per-clip fps & loop']),
        ('8  Electron pet', ['transparent window', 'drag / walk / click']),
    ]
    bw, bh, gx, gy = 218, 96, 36, 62
    x0, y0 = 24, 24
    boxes = []
    for i, (t, lines) in enumerate(steps):
        col, row = i % 4, i // 4
        x = x0 + col * (bw + gx)
        y = y0 + row * (bh + gy)
        boxes.append((x, y))
        d.rounded_rectangle([x, y, x + bw, y + bh], radius=10, fill=(255, 253, 247), outline=(120, 96, 96), width=2)
        d.rectangle([x, y, x + 6, y + bh], fill=(180, 6, 6) if row == 0 else (112, 73, 73))
        d.text((x + 14, y + 12), t, fill=(50, 36, 36), font=f_title)
        for j, line in enumerate(lines):
            d.text((x + 14, y + 40 + j * 18), line, fill=(110, 96, 96), font=f_body)

    def arrow(p, q):
        d.line([p, q], fill=(120, 96, 96), width=3)
        ex, ey = q
        d.polygon([(ex, ey), (ex - 10, ey - 6), (ex - 10, ey + 6)], fill=(120, 96, 96))

    for i in range(3):
        x, y = boxes[i]
        arrow((x + bw + 6, y + bh / 2), (x + bw + gx - 4, y + bh / 2))
    # wrap: end of row 1 -> start of row 2
    ex, ey = boxes[3]
    sx, sy = boxes[4]
    d.line([(ex + bw / 2, ey + bh + 4), (ex + bw / 2, ey + bh + gy / 2)], fill=(120, 96, 96), width=3)
    d.line([(ex + bw / 2, ey + bh + gy / 2), (sx + bw / 2, ey + bh + gy / 2)], fill=(120, 96, 96), width=3)
    arrow((sx + bw / 2, ey + bh + gy / 2), (sx + bw / 2, sy - 4))
    for i in range(4, 7):
        x, y = boxes[i]
        arrow((x + bw + 6, y + bh / 2), (x + bw + gx - 4, y + bh / 2))
    img.save(OUT / 'pipeline.png')
