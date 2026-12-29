#!/usr/bin/env python3
"""
Draws the 20 RuffNeck billboard pictures (1024 x 512, WebP) from public/assets/ads/ads.json.

This is a developer tool (the scripts/ folder is not deployed). The game only ever reads the finished .webp files and ads.json.

    python3 scripts/make-ruffneck-ads.py          # redraw all 20
    python3 scripts/make-ruffneck-ads.py cv seo   # redraw just those ids

Logo: the project has no official RuffNeck logo file. Until one is supplied the ads carry a RuffNeck wordmark drawn here in the
brand colours. To use the real logo, put it at public/assets/ads/ruffneck-logo.png (transparent PNG, any size) and run this again.

Palette (brand): navy, cyan, electric blue, gold, white. Text sizes are chosen so the headline still reads when a phone halves the
picture to 512 x 256.
"""
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ADS_DIR = os.path.join(ROOT, 'public', 'assets', 'ads')
W, H, SS = 1024, 512, 2
FOOT_Y = 388
PHONE_W = 640          # phones get a 640 x 320 copy: low-end phones shrink every texture to 512 anyway
QUALITY_FULL = 66
QUALITY_PHONE = 62

NAVY = (8, 26, 66)
NAVY_DEEP = (5, 15, 43)
NAVY_2 = (13, 44, 108)
BLUE = (37, 99, 255)
BLUE_DK = (22, 62, 190)
CYAN = (18, 212, 240)
GOLD = (246, 201, 69)
WHITE = (255, 255, 255)
PAPER = (232, 240, 255)
GREY = (170, 190, 230)

TONES = {  # background gradient (top-left, bottom-right) and the accent used for the chip, card border and glow
    'navy': ((8, 26, 66), (14, 52, 124), CYAN),
    'blue': ((20, 56, 176), (8, 26, 80), CYAN),
    'cyan': ((6, 28, 74), (10, 82, 130), CYAN),
    'gold': ((8, 24, 62), (16, 44, 104), GOLD),
}

FONT_DIR = '/usr/share/fonts/opentype/inter/'
FALLBACK = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
_fonts = {}


def font(weight, size):
    key = (weight, int(size * SS))
    if key not in _fonts:
        path = os.path.join(FONT_DIR, f'Inter-{weight}.otf')
        _fonts[key] = ImageFont.truetype(path if os.path.exists(path) else FALLBACK, int(size * SS))
    return _fonts[key]


class G:
    """Drawing surface in 1024 x 512 units, painted at 2x and shrunk at the end for clean edges."""

    def __init__(self):
        self.im = Image.new('RGB', (W * SS, H * SS), NAVY)
        self.d = ImageDraw.Draw(self.im, 'RGBA')

    def s(self, v):
        return int(round(v * SS))

    def pts(self, points):
        return [(self.s(x), self.s(y)) for x, y in points]

    def rect(self, x0, y0, x1, y1, fill=None, r=0, outline=None, width=0):
        box = [self.s(x0), self.s(y0), self.s(x1), self.s(y1)]
        if r:
            self.d.rounded_rectangle(box, radius=self.s(r), fill=fill, outline=outline, width=self.s(width))
        else:
            self.d.rectangle(box, fill=fill, outline=outline, width=self.s(width))

    def ellipse(self, cx, cy, rx, ry=None, fill=None, outline=None, width=0):
        ry = rx if ry is None else ry
        self.d.ellipse([self.s(cx - rx), self.s(cy - ry), self.s(cx + rx), self.s(cy + ry)], fill=fill, outline=outline, width=self.s(width))

    def poly(self, points, fill=None, outline=None):
        self.d.polygon(self.pts(points), fill=fill, outline=outline)

    def line(self, points, fill, width, round_caps=True):
        p = self.pts(points)
        self.d.line(p, fill=fill, width=self.s(width), joint='curve')
        if round_caps:
            r = self.s(width) / 2
            for x, y in (p[0], p[-1]):
                self.d.ellipse([x - r, y - r, x + r, y + r], fill=fill)

    def arc(self, cx, cy, r, a0, a1, fill, width):
        self.d.arc([self.s(cx - r), self.s(cy - r), self.s(cx + r), self.s(cy + r)], a0, a1, fill=fill, width=self.s(width))

    def text(self, x, y, txt, weight, size, fill, anchor='la'):
        self.d.text((self.s(x), self.s(y)), txt, font=font(weight, size), fill=fill, anchor=anchor)

    def width_of(self, txt, weight, size):
        return self.d.textlength(txt, font=font(weight, size)) / SS

    def fit(self, txt, weight, max_w, max_size, min_size=18):
        size = max_size
        while size > min_size and self.width_of(txt, weight, size) > max_w:
            size -= 1
        return size

    def done(self):
        return self.im.resize((W, H), Image.LANCZOS)


def mix(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def rgba(c, a):
    return (c[0], c[1], c[2], int(a * 255))


def gradient(g, c0, c1):
    w, h = W * SS, H * SS
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    t = np.clip((xx / w * 0.55 + yy / h * 0.75), 0, 1)[..., None]
    arr = np.array(c0, np.float32) * (1 - t) + np.array(c1, np.float32) * t
    g.im.paste(Image.fromarray(arr.astype(np.uint8), 'RGB'))
    g.d = ImageDraw.Draw(g.im, 'RGBA')


# --------------------------------------------------------------------------------------------------------------------
# Background patterns (each ad uses a different one, so the boards do not look alike)
# --------------------------------------------------------------------------------------------------------------------

def bg_pattern(g, name, acc, seed, card):
    rnd = np.random.default_rng(seed)
    cx = card[0] + card[2] / 2
    cy = card[1] + card[3] / 2
    if name == 'diagonal':
        for i, (off, wd, a) in enumerate(((-120, 150, 0.10), (60, 70, 0.14), (200, 220, 0.07))):
            x = off + (cx - 512) * 0.1
            g.poly([(x + 380, 0), (x + 380 + wd, 0), (x + 380 + wd - 360, FOOT_Y), (x + 380 - 360, FOOT_Y)], rgba(acc if i == 1 else WHITE, a))
    elif name == 'dots':
        for gx in range(24, W, 32):
            for gy in range(24, FOOT_Y, 32):
                g.ellipse(gx, gy, 2.2, fill=rgba(WHITE, 0.13))
        g.ellipse(cx, cy, 190, fill=rgba(acc, 0.10))
    elif name == 'circuit':
        for _ in range(16):
            x, y = int(rnd.integers(0, W // 32)) * 32, int(rnd.integers(0, FOOT_Y // 32)) * 32
            pts = [(x, y)]
            for _ in range(int(rnd.integers(2, 5))):
                if rnd.random() < 0.5:
                    x += int(rnd.integers(-4, 5)) * 32
                else:
                    y += int(rnd.integers(-3, 4)) * 32
                x, y = max(0, min(W, x)), max(0, min(FOOT_Y, y))
                pts.append((x, y))
            g.line(pts, rgba(acc, 0.20), 2.5, round_caps=False)
            g.ellipse(pts[-1][0], pts[-1][1], 5, fill=rgba(acc, 0.35))
    elif name == 'stripe':
        for i in range(7):
            x = 0 if card[0] > 300 else W - 140
            g.poly([(x + i * 20, 0), (x + i * 20 + 10, 0), (x + i * 20 - 90, FOOT_Y), (x + i * 20 - 100, FOOT_Y)], rgba(acc, 0.20 if i % 2 == 0 else 0.08))
    elif name == 'glow':
        for r, a in ((330, 0.07), (250, 0.10), (170, 0.14)):
            g.ellipse(cx, cy, r, fill=rgba(acc, a))
        for r in (210, 290, 370):
            g.ellipse(cx, cy, r, outline=rgba(WHITE, 0.08), width=2)
    elif name == 'hex':
        size = 44
        for row in range(-1, 12):
            for col in range(-1, 26):
                hx = col * size * 1.5
                hy = row * size * 1.732 + (size * 0.866 if col % 2 else 0)
                pts = [(hx + size * math.cos(math.pi / 3 * k), hy + size * math.sin(math.pi / 3 * k)) for k in range(6)]
                g.d.polygon(g.pts(pts), outline=rgba(WHITE, 0.07), width=g.s(2))
    elif name == 'waves':
        for k in range(7):
            pts = [(x, 250 + k * 22 + 34 * math.sin(x / 90 + k * 0.7)) for x in range(0, W + 16, 16)]
            g.line(pts, rgba(acc if k % 2 else WHITE, 0.16 if k % 2 else 0.08), 3, round_caps=False)
    elif name == 'grid':
        for x in range(0, W, 48):
            g.line([(x, 0), (x, FOOT_Y)], rgba(WHITE, 0.06), 1.5, round_caps=False)
        for y in range(0, FOOT_Y, 48):
            g.line([(0, y), (W, y)], rgba(WHITE, 0.06), 1.5, round_caps=False)
        g.ellipse(cx, cy, 200, fill=rgba(acc, 0.10))
    elif name == 'burst':
        n = 22
        for k in range(n):
            if k % 2:
                continue
            a0 = 2 * math.pi * k / n
            a1 = 2 * math.pi * (k + 1) / n
            g.poly([(cx, cy), (cx + 900 * math.cos(a0), cy + 900 * math.sin(a0)), (cx + 900 * math.cos(a1), cy + 900 * math.sin(a1))], rgba(acc, 0.09))


# --------------------------------------------------------------------------------------------------------------------
# Little shapes the icons are built from
# --------------------------------------------------------------------------------------------------------------------

def check(g, cx, cy, s, color=WHITE, w=9):
    g.line([(cx - s * 0.5, cy), (cx - s * 0.12, cy + s * 0.4), (cx + s * 0.55, cy - s * 0.42)], color, w)


def star(g, cx, cy, r, fill, points=5, inner=0.45, rot=-math.pi / 2):
    pts = []
    for k in range(points * 2):
        rr = r if k % 2 == 0 else r * inner
        a = rot + math.pi * k / points
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    g.poly(pts, fill)


def lines(g, x0, y, x1, n, gap, color, h=7, short_last=True):
    for i in range(n):
        end = x1 if not (short_last and i == n - 1) else x0 + (x1 - x0) * 0.6
        g.rect(x0, y + i * gap, end, y + i * gap + h, color, r=h / 2)


def bubble(g, x0, y0, x1, y1, fill, tail='left'):
    g.rect(x0, y0, x1, y1, fill, r=(y1 - y0) * 0.28)
    if tail == 'left':
        g.poly([(x0 + 18, y1 - 4), (x0 + 6, y1 + 22), (x0 + 44, y1 - 4)], fill)
    else:
        g.poly([(x1 - 18, y1 - 4), (x1 - 6, y1 + 22), (x1 - 44, y1 - 4)], fill)


def gear(g, cx, cy, r, fill, hole=None, teeth=8):
    pts = []
    for k in range(teeth * 2):
        a = math.pi * k / teeth
        rr = r if k % 2 == 0 else r * 0.74
        for da in (-0.12, 0.12) if k % 2 == 0 else (-0.25, 0.25):
            pts.append((cx + rr * math.cos(a + da * math.pi / teeth * 2), cy + rr * math.sin(a + da * math.pi / teeth * 2)))
    g.poly(pts, fill)
    g.ellipse(cx, cy, r * 0.72, fill=fill)
    if hole:
        g.ellipse(cx, cy, r * 0.32, fill=hole)


def magnifier(g, cx, cy, r, ring=WHITE, glass=None, w=14):
    if glass:
        g.ellipse(cx, cy, r, fill=glass)
    g.ellipse(cx, cy, r, outline=ring, width=w)
    a = math.pi / 4
    g.line([(cx + r * math.cos(a) * 1.02, cy + r * math.sin(a) * 1.02), (cx + r * 1.85 * math.cos(a), cy + r * 1.85 * math.sin(a))], ring, w * 1.15)


def monitor(g, x0, y0, x1, y1, screen=NAVY_DEEP, frame=WHITE):
    g.rect(x0, y0, x1, y1, frame, r=14)
    g.rect(x0 + 10, y0 + 10, x1 - 10, y1 - 10, screen, r=7)
    mx = (x0 + x1) / 2
    g.rect(mx - 12, y1, mx + 12, y1 + 24, frame)
    g.rect(mx - 52, y1 + 22, mx + 52, y1 + 36, frame, r=7)


def person(g, cx, cy, s, skin=GOLD, body=BLUE):
    g.ellipse(cx, cy - s * 0.55, s * 0.32, fill=skin)
    g.rect(cx - s * 0.55, cy - s * 0.12, cx + s * 0.55, cy + s * 0.8, body, r=s * 0.34)


# --------------------------------------------------------------------------------------------------------------------
# The 20 icons. Every one is drawn inside a box about 260 x 260 around (cx, cy).
# --------------------------------------------------------------------------------------------------------------------

def icon_cv(g, cx, cy):
    g.rect(cx - 82, cy - 118, cx + 82, cy + 118, PAPER, r=12)
    g.ellipse(cx - 38, cy - 72, 24, fill=BLUE)
    g.rect(cx - 62, cy - 42, cx - 14, cy - 28, BLUE, r=7)
    g.rect(cx + 2, cy - 88, cx + 58, cy - 76, NAVY, r=6)
    g.rect(cx + 2, cy - 64, cx + 44, cy - 56, GREY, r=4)
    for i in range(3):
        y = cy - 8 + i * 38
        g.rect(cx - 62, y, cx - 20, y + 11, BLUE, r=5)
        lines(g, cx - 62, y + 20, cx + 62, 1, 0, GREY, 6, False)
    g.rect(cx + 24, cy - 134, cx + 110, cy - 100, CYAN, r=17)
    g.text(cx + 67, cy - 117, 'ATS', 'Black', 22, NAVY, 'mm')
    g.ellipse(cx + 74, cy + 92, 46, fill=GOLD)
    g.ellipse(cx + 74, cy + 92, 46, outline=NAVY, width=6)
    check(g, cx + 74, cy + 92, 52, NAVY, 11)


def icon_office(g, cx, cy):
    # three different office files, no letters or logos
    g.rect(cx - 130, cy - 20, cx - 22, cy + 122, WHITE, r=10)
    g.rect(cx - 130, cy - 20, cx - 22, cy + 6, BLUE, r=10)
    lines(g, cx - 114, cy + 26, cx - 38, 4, 22, GREY, 8)
    g.rect(cx - 58, cy - 70, cx + 50, cy + 72, WHITE, r=10)
    g.rect(cx - 58, cy - 70, cx + 50, cy - 44, CYAN, r=10)
    for i in range(4):
        g.line([(cx - 58, cy - 20 + i * 22), (cx + 50, cy - 20 + i * 22)], GREY, 3, False)
    for i in range(3):
        g.line([(cx - 22 + i * 36 * 0.5 + 18, cy - 44), (cx - 22 + i * 36 * 0.5 + 18, cy + 72)], GREY, 3, False)
    g.rect(cx - 22, cy + 2, cx + 14, cy + 22, GOLD)
    g.rect(cx + 8, cy - 112, cx + 124, cy + 10, WHITE, r=10)
    g.rect(cx + 8, cy - 112, cx + 124, cy - 86, GOLD, r=10)
    for i, hh in enumerate((34, 58, 44)):
        g.rect(cx + 28 + i * 30, cy - 12 - hh, cx + 50 + i * 30, cy - 12, BLUE if i != 1 else CYAN, r=4)


def icon_excel(g, cx, cy):
    g.rect(cx - 124, cy - 104, cx + 108, cy + 92, WHITE, r=14)
    g.rect(cx - 124, cy - 104, cx + 108, cy - 66, BLUE, r=14)
    g.rect(cx - 124, cy - 80, cx + 108, cy - 66, BLUE)
    for i in range(1, 4):
        g.line([(cx - 124 + i * 58, cy - 104), (cx - 124 + i * 58, cy + 92)], GREY, 3, False)
    for j in range(1, 5):
        g.line([(cx - 124, cy - 66 + j * 31), (cx + 108, cy - 66 + j * 31)], GREY, 3, False)
    g.rect(cx - 66 + 3, cy - 62, cx - 8, cy + 90, rgba(CYAN, 0.35))
    for k, (x, y, c) in enumerate(((-100, -45, NAVY), (-40, -14, NAVY), (18, 17, NAVY), (-100, 48, NAVY))):
        g.rect(cx + x, cy + y, cx + x + 40, cy + y + 10, c, r=5)
    g.ellipse(cx + 96, cy + 84, 50, fill=GOLD)
    for i, hh in enumerate((24, 44, 34)):
        g.rect(cx + 74 + i * 20, cy + 98 - hh, cx + 88 + i * 20, cy + 98, NAVY, r=3)
    star(g, cx - 120, cy - 118, 20, CYAN, 4, 0.35)


def icon_records(g, cx, cy):
    for k, y in enumerate((-96, -34, 28)):
        g.rect(cx - 88, cy + y, cx + 56, cy + y + 50, BLUE if k % 2 == 0 else BLUE_DK)
        g.ellipse(cx - 16, cy + y, 72, 20, fill=CYAN if k == 0 else mix(CYAN, BLUE, 0.5))
        g.ellipse(cx - 16, cy + y + 50, 72, 20, fill=BLUE if k % 2 == 0 else BLUE_DK)
        g.rect(cx - 88, cy + y, cx + 56, cy + y + 50, BLUE if k % 2 == 0 else BLUE_DK)
        g.ellipse(cx - 16, cy + y, 72, 20, fill=CYAN if k == 0 else mix(CYAN, BLUE, 0.6))
        g.ellipse(cx + 30, cy + y + 28, 6, fill=GOLD)
    g.rect(cx - 124, cy + 80, cx + 124, cy + 128, WHITE, r=10)
    for i in range(9):
        g.rect(cx - 110 + i * 25, cy + 90, cx - 90 + i * 25, cy + 106, NAVY if i % 3 else BLUE, r=3)
    g.rect(cx - 90, cy + 112, cx + 90, cy + 120, NAVY, r=3)
    g.rect(cx + 70, cy - 118, cx + 124, cy - 14, WHITE, r=8)
    lines(g, cx + 80, cy - 100, cx + 114, 4, 20, GREY, 6)
    g.ellipse(cx + 98, cy - 16, 22, fill=GOLD)
    check(g, cx + 98, cy - 16, 22, NAVY, 6)


def icon_mining(g, cx, cy):
    nodes = [(-100, -70), (-30, -100), (60, -60), (100, 10), (30, 60), (-70, 40), (-20, -20)]
    for a, b in ((0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 0), (6, 1), (6, 2), (6, 4), (6, 5)):
        g.line([(cx + nodes[a][0], cy + nodes[a][1]), (cx + nodes[b][0], cy + nodes[b][1])], rgba(WHITE, 0.45), 4)
    for i, (x, y) in enumerate(nodes):
        g.ellipse(cx + x, cy + y, 15 if i != 6 else 20, fill=CYAN if i % 2 else WHITE)
    magnifier(g, cx - 4, cy + 4, 64, GOLD, rgba(NAVY, 0.55), 16)
    g.rect(cx + 72, cy + 62, cx + 126, cy + 74, CYAN, r=6)
    g.poly([(cx + 76, cy + 76), (cx + 122, cy + 76), (cx + 106, cy + 98), (cx + 106, cy + 118), (cx + 92, cy + 110), (cx + 92, cy + 98)], CYAN)


def icon_plan(g, cx, cy):
    g.rect(cx - 118, cy - 112, cx + 40, cy + 120, WHITE, r=12)
    g.rect(cx - 62, cy - 126, cx - 16, cy - 98, GOLD, r=10)
    lines(g, cx - 96, cy - 74, cx + 18, 3, 20, GREY, 7)
    for i, hh in enumerate((40, 70, 104)):
        g.rect(cx - 96 + i * 38, cy + 90 - hh, cx - 66 + i * 38, cy + 90, BLUE if i < 2 else CYAN, r=5)
    g.line([(cx + 10, cy + 40), (cx + 60, cy - 6), (cx + 92, cy + 10), (cx + 130, cy - 56)], GOLD, 12)
    g.poly([(cx + 142, cy - 82), (cx + 108, cy - 70), (cx + 136, cy - 40)], GOLD)
    g.line([(cx + 70, cy + 120), (cx + 70, cy + 70)], WHITE, 7)
    g.poly([(cx + 70, cy + 70), (cx + 112, cy + 82), (cx + 70, cy + 96)], CYAN)
    g.ellipse(cx + 112, cy + 40, 0.1, fill=None)


def icon_va(g, cx, cy):
    g.arc(cx - 20, cy - 24, 78, 180, 360, WHITE, 16)
    g.rect(cx - 106, cy - 34, cx - 80, cy + 32, CYAN, r=12)
    g.rect(cx + 66, cy - 34, cx + 92, cy + 32, CYAN, r=12)
    g.line([(cx + 79, cy + 32), (cx + 66, cy + 70), (cx + 8, cy + 78)], WHITE, 8)
    g.ellipse(cx - 2, cy + 78, 12, fill=GOLD)
    g.ellipse(cx - 20, cy - 12, 38, fill=GOLD)
    g.rect(cx - 70, cy + 34, cx + 30, cy + 124, BLUE, r=34)
    g.rect(cx + 40, cy + 30, cx + 134, cy + 116, WHITE, r=10)
    g.rect(cx + 40, cy + 30, cx + 134, cy + 52, GOLD, r=10)
    for i in range(3):
        g.ellipse(cx + 62 + i * 24, cy + 74, 5, fill=NAVY)
        g.ellipse(cx + 62 + i * 24, cy + 96, 5, fill=BLUE if i != 1 else CYAN)
    check(g, cx + 108, cy + 74, 24, NAVY, 6)


def icon_transcribe(g, cx, cy):
    g.rect(cx - 120, cy - 100, cx - 20, cy + 100, rgba(WHITE, 0.10), r=16)
    for i, hh in enumerate((26, 60, 100, 70, 120, 84, 44, 70, 30)):
        g.rect(cx - 114 + i * 11, cy - hh / 2, cx - 108 + i * 11, cy + hh / 2, CYAN if i % 2 else WHITE, r=3)
    g.poly([(cx - 4, cy - 28), (cx + 34, cy), (cx - 4, cy + 28)], GOLD)
    g.rect(cx + 20, cy - 110, cx + 130, cy + 110, WHITE, r=12)
    lines(g, cx + 36, cy - 84, cx + 114, 6, 28, BLUE, 8)
    g.rect(cx + 36, cy - 84, cx + 70, cy - 76, GOLD, r=4)
    g.rect(cx - 82, cy + 66, cx - 58, cy + 106, GOLD, r=12)
    g.arc(cx - 70, cy + 94, 24, 0, 180, WHITE, 6)
    g.line([(cx - 70, cy + 118), (cx - 70, cy + 128)], WHITE, 6)
    g.rect(cx - 88, cy + 126, cx - 52, cy + 134, WHITE, r=4)


def icon_content(g, cx, cy):
    g.rect(cx - 112, cy - 104, cx + 78, cy + 112, WHITE, r=14)
    g.rect(cx - 90, cy - 84, cx - 6, cy - 70, NAVY, r=7)
    lines(g, cx - 90, cy - 48, cx + 56, 6, 24, GREY, 8)
    g.rect(cx - 90, cy + 80, cx - 40, cy + 92, GOLD, r=6)
    pen = [(cx + 36, cy + 80), (cx + 126, cy - 56), (cx + 148, cy - 40), (cx + 58, cy + 98)]
    g.poly(pen, GOLD)
    g.poly([(cx + 126, cy - 56), (cx + 138, cy - 74), (cx + 160, cy - 58), (cx + 148, cy - 40)], CYAN)
    g.poly([(cx + 36, cy + 80), (cx + 58, cy + 98), (cx + 20, cy + 116)], WHITE)
    bubble(g, cx + 46, cy - 128, cx + 134, cy - 82, CYAN, 'left')
    for i in range(3):
        g.ellipse(cx + 70 + i * 20, cy - 105, 5, fill=NAVY)


def icon_web(g, cx, cy):
    g.rect(cx - 126, cy - 96, cx + 126, cy + 100, WHITE, r=14)
    g.rect(cx - 126, cy - 96, cx + 126, cy - 56, BLUE, r=14)
    g.rect(cx - 126, cy - 72, cx + 126, cy - 56, BLUE)
    for i, c in enumerate((GOLD, CYAN, WHITE)):
        g.ellipse(cx - 104 + i * 22, cy - 76, 7, fill=c)
    g.rect(cx - 36, cy - 84, cx + 112, cy - 68, rgba(WHITE, 0.35), r=8)
    g.line([(cx - 60, cy - 12), (cx - 90, cy + 20), (cx - 60, cy + 52)], BLUE_DK, 12)
    g.line([(cx + 60, cy - 12), (cx + 90, cy + 20), (cx + 60, cy + 52)], BLUE_DK, 12)
    g.line([(cx + 12, cy - 22), (cx - 14, cy + 62)], GOLD, 12)
    g.rect(cx + 78, cy + 66, cx + 118, cy + 90, CYAN, r=8)
    g.rect(cx - 118, cy + 66, cx - 66, cy + 90, GREY, r=8)


def icon_seo(g, cx, cy):
    g.rect(cx - 128, cy - 8, cx - 98, cy + 104, rgba(WHITE, 0.30), r=6)
    g.rect(cx - 88, cy - 36, cx - 58, cy + 104, rgba(WHITE, 0.45), r=6)
    g.line([(cx - 120, cy + 20), (cx - 70, cy - 20), (cx - 20, cy - 4), (cx + 50, cy - 68)], GOLD, 10)
    g.poly([(cx + 68, cy - 88), (cx + 30, cy - 80), (cx + 58, cy - 48)], GOLD)
    magnifier(g, cx + 20, cy + 22, 62, WHITE, rgba(CYAN, 0.35), 15)
    star(g, cx + 20, cy + 22, 34, GOLD, 4, 0.32)
    g.ellipse(cx + 98, cy - 100, 30, fill=CYAN)
    g.text(cx + 98, cy - 100, '#1', 'Black', 28, NAVY, 'mm')
    star(g, cx - 96, cy - 92, 18, CYAN, 4, 0.32)


def icon_design(g, cx, cy):
    g.ellipse(cx - 40, cy - 8, 96, fill=GOLD)
    for dx, dy, c in ((-82, -56, WHITE), (-24, -86, BLUE), (36, -62, CYAN), (-92, 14, NAVY)):
        g.ellipse(cx + dx - 4, cy + dy - 4, 20, fill=c)
    g.ellipse(cx + 30, cy + 40, 30, fill=NAVY_DEEP)
    g.rect(cx + 64, cy - 112, cx + 92, cy + 64, WHITE, r=10)
    g.poly([(cx + 64, cy + 62), (cx + 92, cy + 62), (cx + 78, cy + 106)], GOLD)
    g.rect(cx + 64, cy - 112, cx + 92, cy - 82, CYAN, r=10)
    g.rect(cx - 126, cy + 82, cx - 70, cy + 130, BLUE, r=6)
    g.ellipse(cx - 30, cy + 106, 26, fill=CYAN)
    g.poly([(cx + 40, cy + 130), (cx + 66, cy + 84), (cx + 92, cy + 130)], WHITE)


def icon_ai(g, cx, cy):
    g.rect(cx - 76, cy - 76, cx + 76, cy + 76, BLUE, r=22)
    g.rect(cx - 76, cy - 76, cx + 76, cy + 76, outline=WHITE, r=22, width=6)
    for k in range(4):
        o = -48 + k * 32
        for dx, dy, hx, hy in ((o, -76, o, -112), (o, 76, o, 112), (-76, o, -112, o), (76, o, 112, o)):
            g.line([(cx + dx, cy + dy), (cx + hx, cy + hy)], CYAN, 7)
            g.ellipse(cx + hx, cy + hy, 8, fill=GOLD)
    g.text(cx, cy + 2, 'AI', 'Black', 88, WHITE, 'mm')
    star(g, cx + 54, cy - 52, 20, GOLD, 4, 0.3)
    star(g, cx - 56, cy + 54, 14, CYAN, 4, 0.3)


def icon_training(g, cx, cy):
    monitor(g, cx - 120, cy - 56, cx + 100, cy + 84, screen=NAVY_DEEP)
    g.poly([(cx - 14, cy - 124), (cx + 76, cy - 94), (cx - 14, cy - 64), (cx - 104, cy - 94)], GOLD)
    g.rect(cx - 62, cy - 84, cx + 34, cy - 54, NAVY, r=8)
    g.line([(cx + 76, cy - 94), (cx + 76, cy - 52)], GOLD, 7)
    g.ellipse(cx + 76, cy - 46, 9, fill=GOLD)
    for i, w in enumerate((100, 70, 86)):
        g.rect(cx - 98, cy - 28 + i * 26, cx - 98 + w, cy - 16 + i * 26, CYAN if i != 1 else WHITE, r=6)
    g.poly([(cx + 40, cy + 22), (cx + 40, cy + 64), (cx + 54, cy + 52), (cx + 66, cy + 74), (cx + 76, cy + 69), (cx + 64, cy + 48), (cx + 82, cy + 46)], WHITE)


def icon_it(g, cx, cy):
    monitor(g, cx - 118, cy - 96, cx + 70, cy + 40, screen=NAVY_DEEP)
    g.line([(cx - 84, cy - 58), (cx - 56, cy - 36), (cx - 84, cy - 14)], CYAN, 8)
    g.rect(cx - 44, cy - 20, cx + 14, cy - 10, WHITE, r=5)
    gear(g, cx + 70, cy + 40, 64, GOLD, NAVY_2, 8)
    g.line([(cx - 96, cy + 128), (cx - 8, cy + 56)], WHITE, 22)
    g.ellipse(cx - 8, cy + 52, 28, fill=WHITE)
    g.ellipse(cx - 2, cy + 46, 14, fill=NAVY_2)
    g.rect(cx + 108, cy + 106, cx + 142, cy + 120, CYAN, r=6)


def icon_support(g, cx, cy):
    g.arc(cx - 20, cy - 4, 82, 180, 360, WHITE, 16)
    g.ellipse(cx - 20, cy + 8, 52, fill=GOLD)
    g.rect(cx - 112, cy - 8, cx - 88, cy + 56, CYAN, r=12)
    g.rect(cx + 48, cy - 8, cx + 72, cy + 56, CYAN, r=12)
    g.rect(cx - 82, cy + 64, cx + 42, cy + 130, BLUE, r=30)
    bubble(g, cx + 56, cy - 118, cx + 144, cy - 56, WHITE, 'left')
    for i in range(3):
        g.ellipse(cx + 80 + i * 22, cy - 87, 6, fill=BLUE)
    bubble(g, cx + 70, cy + 14, cx + 150, cy + 66, CYAN, 'right')
    check(g, cx + 110, cy + 40, 24, NAVY, 7)
    for i in range(5):
        star(g, cx - 96 + i * 30, cy - 112, 13, GOLD)


def icon_ebook(g, cx, cy):
    g.rect(cx - 92, cy - 118, cx + 62, cy + 118, WHITE, r=18)
    g.rect(cx - 74, cy - 98, cx + 44, cy + 62, BLUE, r=8)
    g.poly([(cx - 74, cy + 62), (cx - 74, cy - 40), (cx - 14, cy - 98), (cx + 44, cy - 98), (cx + 44, cy + 62)], BLUE_DK)
    g.line([(cx - 55, cy + 40), (cx - 20, cy - 4), (cx + 4, cy + 20), (cx + 32, cy - 46)], GOLD, 8)
    g.rect(cx - 60, cy + 80, cx + 8, cy + 90, GREY, r=5)
    g.rect(cx - 60, cy + 98, cx - 14, cy + 108, GREY, r=5)
    g.ellipse(cx + 70, cy + 72, 54, fill=GOLD)
    g.line([(cx + 70, cy + 40), (cx + 70, cy + 80)], NAVY, 11)
    g.poly([(cx + 46, cy + 76), (cx + 94, cy + 76), (cx + 70, cy + 102)], NAVY)
    g.rect(cx + 70, cy - 124, cx + 140, cy - 92, CYAN, r=16)
    g.text(cx + 105, cy - 108, 'PDF', 'Black', 22, NAVY, 'mm')


def icon_logistics(g, cx, cy):
    g.rect(cx - 126, cy - 24, cx + 20, cy + 82, WHITE, r=10)
    g.rect(cx - 126, cy - 24, cx + 20, cy - 4, BLUE, r=10)
    g.poly([(cx + 20, cy + 6), (cx + 72, cy + 6), (cx + 108, cy + 42), (cx + 108, cy + 82), (cx + 20, cy + 82)], GOLD)
    g.poly([(cx + 50, cy + 18), (cx + 70, cy + 18), (cx + 92, cy + 42), (cx + 50, cy + 42)], NAVY_DEEP)
    for x in (-86, 44):
        g.ellipse(cx + x, cy + 90, 26, fill=NAVY_DEEP)
        g.ellipse(cx + x, cy + 90, 26, outline=WHITE, width=7)
        g.ellipse(cx + x, cy + 90, 7, fill=WHITE)
    for x, y, c in ((-118, -74, GOLD), (-58, -74, CYAN), (-88, -124, WHITE)):
        g.rect(cx + x, cy + y, cx + x + 54, cy + y + 50, c, r=6)
        g.line([(cx + x + 27, cy + y), (cx + x + 27, cy + y + 50)], NAVY, 5, False)
    g.ellipse(cx + 92, cy - 80, 30, fill=GOLD)
    g.poly([(cx + 70, cy - 66), (cx + 114, cy - 66), (cx + 92, cy - 30)], GOLD)
    g.ellipse(cx + 92, cy - 80, 11, fill=NAVY)
    g.line([(cx + 20, cy - 40), (cx + 52, cy - 52)], rgba(WHITE, 0.7), 5)


def icon_platforms(g, cx, cy):
    g.rect(cx - 126, cy - 100, cx + 44, cy + 18, WHITE, r=12)
    g.rect(cx - 126, cy - 100, cx + 44, cy - 68, BLUE, r=12)
    g.rect(cx - 126, cy - 82, cx + 44, cy - 68, BLUE)
    g.ellipse(cx - 106, cy - 84, 6, fill=GOLD)
    g.ellipse(cx - 88, cy - 84, 6, fill=WHITE)
    lines(g, cx - 106, cy - 52, cx + 20, 3, 22, GREY, 8)
    g.rect(cx + 62, cy - 112, cx + 134, cy + 28, NAVY_DEEP, r=16)
    g.rect(cx + 62, cy - 112, cx + 134, cy + 28, outline=WHITE, r=16, width=6)
    g.rect(cx + 74, cy - 92, cx + 122, cy - 12, CYAN, r=6)
    star(g, cx + 98, cy - 52, 16, NAVY, 4, 0.3)
    g.rect(cx - 126, cy + 50, cx - 24, cy + 126, GOLD, r=34)
    g.rect(cx - 96, cy + 70, cx - 54, cy + 84, NAVY, r=4)
    g.rect(cx - 82, cy + 62, cx - 68, cy + 92, NAVY, r=4)
    g.ellipse(cx - 46, cy + 80, 7, fill=NAVY)
    g.ellipse(cx - 38, cy + 92, 7, fill=NAVY)
    g.ellipse(cx + 70, cy + 92, 40, fill=CYAN)
    g.ellipse(cx + 70, cy + 92, 40, outline=NAVY, width=5)
    g.ellipse(cx + 70, cy + 92, 17, 40, outline=NAVY, width=4)
    g.line([(cx + 30, cy + 92), (cx + 110, cy + 92)], NAVY, 4, False)


def icon_gift(g, cx, cy):
    g.rect(cx - 100, cy - 36, cx + 100, cy + 118, WHITE, r=10)
    g.rect(cx - 116, cy - 76, cx + 116, cy - 30, GOLD, r=10)
    g.rect(cx - 18, cy - 76, cx + 18, cy + 118, BLUE)
    g.ellipse(cx - 44, cy - 98, 44, 28, outline=GOLD, width=12)
    g.ellipse(cx + 44, cy - 98, 44, 28, outline=GOLD, width=12)
    g.ellipse(cx, cy - 78, 18, fill=GOLD)
    star(g, cx + 108, cy - 92, 62, CYAN, 12, 0.72, 0)
    g.text(cx + 108, cy - 92, 'FREE', 'Black', 30, NAVY, 'mm')
    bubble(g, cx - 130, cy + 2, cx - 52, cy + 48, NAVY, 'left')
    g.text(cx - 91, cy + 25, '20', 'Black', 28, GOLD, 'mm')
    g.rect(cx - 62, cy + 62, cx - 36, cy + 74, BLUE, r=5)
    g.rect(cx + 36, cy + 62, cx + 84, cy + 74, GREY, r=5)
    g.rect(cx + 36, cy + 84, cx + 70, cy + 96, GREY, r=5)


ICONS = {
    'cv': icon_cv, 'office': icon_office, 'excel': icon_excel, 'records': icon_records, 'mining': icon_mining,
    'plan': icon_plan, 'va': icon_va, 'transcribe': icon_transcribe, 'content': icon_content, 'web': icon_web,
    'seo': icon_seo, 'design': icon_design, 'ai': icon_ai, 'training': icon_training, 'it': icon_it,
    'support': icon_support, 'ebook': icon_ebook, 'logistics': icon_logistics, 'platforms': icon_platforms, 'gift': icon_gift,
}

# --------------------------------------------------------------------------------------------------------------------
# Logo, text, footer
# --------------------------------------------------------------------------------------------------------------------


def draw_logo(g, x, y):
    """A RuffNeck wordmark. Replaced by public/assets/ads/ruffneck-logo.png when that file exists."""
    path = os.path.join(ADS_DIR, 'ruffneck-logo.png')
    if os.path.exists(path):
        logo = Image.open(path).convert('RGBA')
        h = 44 * SS
        logo = logo.resize((int(logo.width * h / logo.height), h), Image.LANCZOS)
        g.im.paste(logo, (g.s(x), g.s(y)), logo)
        return x + logo.width / SS
    hexa = [(x + 22 + 22 * math.cos(math.pi / 6 + k * math.pi / 3), y + 22 + 22 * math.sin(math.pi / 6 + k * math.pi / 3)) for k in range(6)]
    g.poly(hexa, BLUE)
    g.d.polygon(g.pts(hexa), outline=WHITE, width=g.s(3))
    g.text(x + 22, y + 24, 'R', 'Black', 28, GOLD, 'mm')
    g.text(x + 54, y + 20, 'RUFFNECK', 'Black', 25, WHITE, 'ls')
    g.text(x + 54, y + 42, 'ENTERTAINMENT', 'Bold', 14, CYAN, 'ls')
    return x + 54 + g.width_of('ENTERTAINMENT', 'Bold', 14) + 4


def draw_footer(g, brand, acc):
    g.rect(0, FOOT_Y, W, H, NAVY_DEEP)
    g.rect(0, FOOT_Y, W, FOOT_Y + 6, acc)
    g.text(40, FOOT_Y + 52, brand['website'], 'Black', g.fit(brand['website'], 'Black', 944, 47), GOLD, 'ls')
    line = f"WhatsApp {brand['whatsapp']}   |   {brand['email']}"
    g.text(40, FOOT_Y + 98, line, 'Bold', g.fit(line, 'Bold', 944, 32), WHITE, 'ls')


def draw_ad(ad, brand):
    tone = TONES[ad['tone']]
    acc = tone[2]
    g = G()
    gradient(g, tone[0], tone[1])
    left = ad['layout'] == 'icon-left'
    card = (36, 78, 330, 292) if left else (654, 78, 330, 292)  # x, y, w, h
    seed = sum(ord(c) for c in ad['id'])
    bg_pattern(g, ad['bg'], acc, seed, card)
    # the icon card
    cx0, cy0, cw, ch = card
    g.rect(cx0 + 8, cy0 + 10, cx0 + cw + 8, cy0 + ch + 10, rgba(NAVY_DEEP, 0.45), r=34)
    g.rect(cx0, cy0, cx0 + cw, cy0 + ch, rgba(NAVY_DEEP, 0.55) if ad['tone'] != 'blue' else rgba(NAVY, 0.6), r=34)
    g.rect(cx0, cy0, cx0 + cw, cy0 + ch, outline=acc, r=34, width=5)
    ICONS[ad['icon']](g, cx0 + cw / 2, cy0 + ch / 2 - 2)
    # top row: logo left, category chip right
    draw_logo(g, 36, 20)
    chip = ad['chip']
    cwid = g.width_of(chip, 'ExtraBold', 21) + 36
    g.rect(W - 36 - cwid, 28, W - 36, 62, acc, r=17)
    g.text(W - 36 - cwid / 2, 45, chip, 'ExtraBold', 21, NAVY, 'mm')
    # text column: headline, services line and tagline (or the free-guide address) are centred as one block
    tx = 400 if left else 40
    col = 584 if left else 590
    lines_ = ad['headline']
    top, bottom = 72, FOOT_Y - 10
    tail = 38 + 10 + 38 + 8                    # services line + gap + tagline + gap
    size = min(96, int((bottom - top - tail - 14) / (len(lines_) * 1.04)))
    for ln in lines_:
        size = min(size, g.fit(ln, 'Black', col, size, 40))
    head_h = int(size * 1.04) * len(lines_)
    stack = head_h + 12 + 38 + 10 + (44 if ad.get('cta') else 36)
    y = top + max(0, (bottom - top - stack) // 2)
    for i, ln in enumerate(lines_):
        shade = GOLD if i == len(lines_) - 1 else WHITE
        g.text(tx + 3, y + 4, ln, 'Black', size, rgba(NAVY_DEEP, 0.55), 'la')
        g.text(tx, y, ln, 'Black', size, shade, 'la')
        y += int(size * 1.04)
    y += 12
    sv = '  •  '.join(ad['services'])
    g.text(tx, y, sv, 'Bold', g.fit(sv, 'Bold', col, 32, 22), acc, 'la')
    y += 48
    if ad.get('cta') == 'guide':
        label = brand['guide']
        fs = g.fit(label, 'ExtraBold', col - 28, 26, 18)
        wd = g.width_of(label, 'ExtraBold', fs) + 28
        g.rect(tx, y - 4, tx + wd, y + 42, GOLD, r=23)
        g.text(tx + wd / 2, y + 19, label, 'ExtraBold', fs, NAVY, 'mm')
    else:
        tg = ad['tagline']
        g.text(tx, y, tg, 'SemiBold', g.fit(tg, 'SemiBold', col, 28, 20), PAPER, 'la')
    draw_footer(g, brand, acc)
    return g.done()


def main(only):
    spec = json.load(open(os.path.join(ADS_DIR, 'ads.json'), encoding='utf-8'))
    brand = spec['brand']
    total = 0
    for ad in spec['ads']:
        if only and ad['id'] not in only:
            continue
        img = draw_ad(ad, brand)
        path = os.path.join(ADS_DIR, ad['file'])
        img.save(path, 'WEBP', quality=QUALITY_FULL, method=6)
        phone = os.path.join(ADS_DIR, ad['file'].replace('.webp', '-m.webp'))
        img.resize((PHONE_W, PHONE_W // 2), Image.LANCZOS).save(phone, 'WEBP', quality=QUALITY_PHONE, method=6)
        a, b = os.path.getsize(path), os.path.getsize(phone)
        total += a + b
        print(f"{ad['file']:34s} {a / 1024:6.1f} KB   phone {b / 1024:5.1f} KB")
    print(f'total {total / 1024:.0f} KB')


if __name__ == '__main__':
    main(set(sys.argv[1:]))
