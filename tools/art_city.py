#!/usr/bin/env python3
"""
City art for Cyberpunk 2D77 v3.3: the neon canyon.

The backdrop is three parallax layers of pixel art (one source pixel is
drawn as 2x2 game pixels), far to near, plus a sheet of pieces for the world
layer (the buildings, catwalks, lifts and vents you stand on). Everything is
drawn from code with fixed seeds, so re-running this script always writes
byte-identical files. Nothing here edits make_sprites.py or its PNGs.

Usage:
    python3 tools/art_city.py                   # writes the files below
    python3 tools/art_city.py --preview out.png # also a composited preview
                                                # (street / mid / top views)

Writes:
    img/city-far.png     1200x600  opaque: sky, clouds, searchlights, the far
                                   skyline and the Goldhorn mega-tower
    img/city-towers.png  1280x700  seamless: mid towers, window grids, glyph
                                   signs, screens, haze
    img/city-canyon.png  1280x850  seamless: the near canyon walls packed with
                                   signs at every height, cables, shopfronts
    img/city-props.png             world-layer pieces (see make_props)
    js/cityart.js                  where the animated bits sit in those images
                                   (screens, flickering signs, blinking lights)
                                   and the props atlas, for js/city.js
"""

import argparse
import json
import math
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG_DIR = os.path.join(ROOT, "img")
FONT_PATH = os.path.join(ROOT, "fonts", "PressStart2P-Regular.ttf")
SEED = 3377


def hexc(s, a=255):
    s = s.lstrip("#")
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16), a)


def mix(c1, c2, t):
    return tuple(int(round(a + (b - a) * t)) for a, b in zip(c1[:3], c2[:3])) + (255,)


def lift(c, k):
    return tuple(min(255, max(0, int(v + k))) for v in c[:3]) + (255,)


def scale(c, k):
    return tuple(min(255, max(0, int(v * k))) for v in c[:3]) + (255,)


# The neon palette (the references: magenta, cyan and violet first)
NEON = {
    "magenta": hexc("#ff2fd6"),
    "pink": hexc("#ff4f9a"),
    "cyan": hexc("#19f5ff"),
    "teal": hexc("#2fffc8"),
    "green": hexc("#39ff8a"),
    "violet": hexc("#a05cff"),
    "blue": hexc("#3f8cff"),
    "yellow": hexc("#ffe14d"),
    "orange": hexc("#ff9b21"),
    "red": hexc("#ff2457"),
    "white": hexc("#f4f0ff"),
}
NEON_MIX = ["magenta", "magenta", "cyan", "cyan", "pink", "violet", "teal", "yellow", "orange", "red", "green", "blue"]
DARK_INK = hexc("#07040f")


def pale(c):
    """The hot core of a neon tube: most of the way to white."""
    return mix(c, (255, 255, 255, 255), 0.55)


# ------------------------------------------------------------------ canvas ---
class Canvas:
    """A float RGBA image (straight alpha). With wrap=True every x wraps
    around, so whatever is drawn tiles seamlessly."""

    def __init__(self, w, h, wrap=False, fill=None):
        self.w, self.h, self.wrap = w, h, wrap
        self.a = np.zeros((h, w, 4), np.float32)
        if fill is not None:
            self.a[:, :] = fill

    def _cols(self, x0, x1):
        if self.wrap:
            if 0 <= x0 and x1 <= self.w:
                return slice(x0, x1)
            return np.arange(x0, x1) % self.w
        x0, x1 = max(0, x0), min(self.w, x1)
        return slice(x0, x1) if x1 > x0 else None

    def _rows(self, y0, y1):
        y0, y1 = max(0, y0), min(self.h, y1)
        return (y0, y1) if y1 > y0 else None

    def rect(self, x0, y0, x1, y1, col):
        """Solid paint over [x0, x1) x [y0, y1)."""
        r = self._rows(y0, y1)
        c = self._cols(x0, x1)
        if r is None or c is None:
            return
        self.a[r[0]:r[1], c] = col

    def put(self, x, y, col):
        if 0 <= y < self.h and (self.wrap or 0 <= x < self.w):
            self.a[y, x % self.w] = col

    def get(self, x, y):
        if 0 <= y < self.h and (self.wrap or 0 <= x < self.w):
            return tuple(self.a[y, x % self.w])
        return (0, 0, 0, 0)

    def over(self, x0, y0, mask, col, k=1.0):
        """Alpha-composite colour col over the canvas through mask (h, w) in 0..1."""
        mh, mw = mask.shape
        r = self._rows(y0, y0 + mh)
        c = self._cols(x0, x0 + mw)
        if r is None or c is None:
            return
        m = mask[r[0] - y0:r[1] - y0]
        if not self.wrap:
            m = m[:, max(0, -x0):max(0, -x0) + (c.stop - c.start)]
        sa = (m * (col[3] / 255.0) * k)[:, :, None]
        dst = self.a[r[0]:r[1], c]
        da = dst[:, :, 3:4] / 255.0
        oa = sa + da * (1 - sa)
        rgb = (np.array(col[:3], np.float32) * sa + dst[:, :, :3] * da * (1 - sa)) / np.maximum(oa, 1e-6)
        dst[:, :, :3] = rgb
        dst[:, :, 3:4] = oa * 255.0
        self.a[r[0]:r[1], c] = dst

    def light(self, x0, y0, mask, col, k=1.0, haze=0.0):
        """Additive light on whatever is there (signs lighting up walls). haze
        also lights up thin air (adds alpha) by that share."""
        mh, mw = mask.shape
        r = self._rows(y0, y0 + mh)
        c = self._cols(x0, x0 + mw)
        if r is None or c is None:
            return
        m = mask[r[0] - y0:r[1] - y0]
        if not self.wrap:
            m = m[:, max(0, -x0):max(0, -x0) + (c.stop - c.start)]
        dst = self.a[r[0]:r[1], c]
        da = dst[:, :, 3:4] / 255.0
        add = np.array(col[:3], np.float32) * (m * k)[:, :, None]
        dst[:, :, :3] = np.minimum(255.0, dst[:, :, :3] + add * da)
        if haze:
            ha = (m * k * haze)[:, :, None]
            oa = ha + da * (1 - ha)
            dst[:, :, :3] = (np.array(col[:3], np.float32) * ha + dst[:, :, :3] * da * (1 - ha)) / np.maximum(oa, 1e-6)
            dst[:, :, 3:4] = oa * 255.0
        self.a[r[0]:r[1], c] = dst

    def bitmap(self, x, y, bits, col, sx=1, sy=1):
        """Paint a bitmap (list of strings, '#' = on), each bit sx by sy."""
        for j, row in enumerate(bits):
            for i, ch in enumerate(row):
                if ch == "#":
                    self.rect(x + i * sx, y + j * sy, x + (i + 1) * sx, y + (j + 1) * sy, col)

    def image(self):
        return Image.fromarray(np.clip(np.round(self.a), 0, 255).astype(np.uint8), "RGBA")


def glow_mask(w, h, power=2.0):
    """A soft elliptical falloff filling a w x h box (1 in the middle, 0 at the edge)."""
    ys = (np.arange(h, dtype=np.float32) + 0.5 - h / 2) / (h / 2)
    xs = (np.arange(w, dtype=np.float32) + 0.5 - w / 2) / (w / 2)
    d = np.sqrt(ys[:, None] ** 2 + xs[None, :] ** 2)
    return np.clip(1 - d, 0, 1) ** power


def box_glow_mask(w, h, pad, power=1.6):
    """A rounded halo around a w x h box, `pad` px wide (for sign glows)."""
    W, H = w + 2 * pad, h + 2 * pad
    ys = np.arange(H, dtype=np.float32) + 0.5
    xs = np.arange(W, dtype=np.float32) + 0.5
    dy = np.maximum(0, np.maximum(pad - ys, ys - (H - pad)))
    dx = np.maximum(0, np.maximum(pad - xs, xs - (W - pad)))
    d = np.sqrt(dy[:, None] ** 2 + dx[None, :] ** 2) / pad
    return np.clip(1 - d, 0, 1) ** power


def vgrad(h, w, t0, t1):
    """A vertical ramp t0 -> t1 over h rows, w wide."""
    return np.repeat(np.linspace(t0, t1, h, dtype=np.float32)[:, None], w, axis=1)


# ------------------------------------------------------------------- fonts ---
# 3x5 pixel font for the small signs (an original, simple design)
TINY = {
    "A": "010101111101101", "B": "110101110101110", "C": "011100100100011", "D": "110101101101110",
    "E": "111100110100111", "F": "111100110100100", "G": "011100101101011", "H": "101101111101101",
    "I": "111010010010111", "J": "001001001101010", "K": "101101110101101", "L": "100100100100111",
    "M": "101111111101101", "N": "110101101101101", "O": "010101101101010", "P": "110101110100100",
    "Q": "010101101110011", "R": "110101110101101", "S": "011100010001110", "T": "111010010010010",
    "U": "101101101101111", "V": "101101101101010", "W": "101101111111101", "X": "101101010101101",
    "Y": "101101010010010", "Z": "111001010100111", "0": "111101101101111", "1": "010110010010111",
    "2": "110001010100111", "3": "110001010001110", "4": "101101111001001", "5": "111100110001110",
    "6": "011100111101111", "7": "111001010010010", "8": "111101111101111", "9": "111101111001110",
    " ": "000000000000000", "/": "001001010100100", "+": "000010111010000", "%": "101001010100101",
    ":": "000010000010000", "!": "010010010000010", "?": "110001010000010", "-": "000000111000000",
    ".": "000000000000010", "#": "101111101111101", "'": "010010000000000", "&": "010101010101011",
    ",": "000000000010100",
}


def tiny_bits(text):
    rows = ["" for _ in range(5)]
    for i, ch in enumerate(text.upper()):
        b = TINY.get(ch, TINY["?"])
        for r in range(5):
            rows[r] += b[r * 3:r * 3 + 3].replace("1", "#").replace("0", ".") + ("." if i < len(text) - 1 else "")
    return rows


_FONT8 = None


def font8_bits(text):
    """The game's own pixel font (Press Start 2P, bundled) at 8px, crisp."""
    global _FONT8
    if _FONT8 is None:
        _FONT8 = ImageFont.truetype(FONT_PATH, 8)
    w = 8 * len(text)
    im = Image.new("L", (w, 8), 0)
    d = ImageDraw.Draw(im)
    d.fontmode = "1"
    d.text((0, 0), text, font=_FONT8, fill=255)
    px = im.load()
    rows = ["".join("#" if px[x, y] > 127 else "." for x in range(w)) for y in range(8)]
    # trim the empty right column of the last letter
    while rows and all(r[-1] == "." for r in rows):
        rows = [r[:-1] for r in rows]
    return rows


# 9x9 glyphs, hand-drawn for this game: a few simple common words (in
# Japanese) and katakana, used on the vertical and panel signs.
#   自由 freedom, 真実 truth, 光 light, 雨 rain, 中 middle, 目 eye, 金 gold,
#   ラーメン ramen
KANJI = {
    "自": ["....#....", "...#.....", ".#######.", ".#.....#.", ".#######.", ".#.....#.", ".#######.", ".#.....#.", ".#######."],
    "由": ["....#....", "....#....", ".#######.", ".#..#..#.", ".#..#..#.", ".#######.", ".#..#..#.", ".#..#..#.", ".#######."],
    "真": ["....#....", ".#######.", "....#....", "..#####..", "..#...#..", "..#####..", "..#####..", "#########", ".##...##."],
    "実": ["....#....", "#########", "#.......#", ".#######.", "....#....", ".#######.", "#########", "...#.#...", ".##...##."],
    "光": ["#...#...#", ".#..#..#.", "....#....", "#########", "...#.#...", "...#.#...", "..#..#...", ".#...#..#", "#.....###"],
    "雨": ["#########", "....#....", "#########", "#...#...#", "#.#.#.#.#", "#...#...#", "#.#.#.#.#", "#...#...#", "#......##"],
    "中": ["....#....", "....#....", "#########", "#...#...#", "#...#...#", "#########", "....#....", "....#....", "....#...."],
    "目": [".#######.", ".#.....#.", ".#.....#.", ".#######.", ".#.....#.", ".#######.", ".#.....#.", ".#.....#.", ".#######."],
    "金": ["....#....", "...#.#...", "..#...#..", ".#######.", "....#....", ".#######.", "..#.#.#..", "...###...", "#########"],
    "ラ": ["..#####..", ".........", ".#######.", ".......#.", ".......#.", "......#..", ".....#...", "...##....", ".##......"],
    "ー": [".........", ".........", ".........", ".........", "#########", ".........", ".........", ".........", "........."],
    "メ": [".......#.", "......#..", ".##..#...", "...##....", "...##....", "..#..#...", ".#....##.", "#........", "........."],
    "ン": [".#.......", "..#......", "........#", ".......#.", "......#..", ".....#...", "...##....", ".##......", "#........"],
}
WORDS_JP = ["自由", "真実", "光", "雨", "中", "目", "金", "ラーメン"]


def invented_glyphs(rng, n, size=5):
    """Abstract stroke glyphs (deliberately not real letters)."""
    out = []
    while len(out) < n:
        g = set()
        for _ in range(rng.randint(2, 4)):
            kind = rng.choice(("h", "v", "box", "dot", "diag", "hook", "roof"))
            if kind == "h":
                r, a = rng.randint(0, size - 1), rng.randint(0, 2)
                g |= {(c, r) for c in range(a, min(size, a + rng.randint(3, size)))}
            elif kind == "v":
                c, a = rng.randint(0, size - 1), rng.randint(0, 2)
                g |= {(c, r) for r in range(a, min(size, a + rng.randint(3, size)))}
            elif kind == "box":
                ox, oy = rng.randint(0, size - 3), rng.randint(0, size - 3)
                g |= {(ox + i, oy + j) for i in range(3) for j in range(3) if i != 1 or j != 1}
            elif kind == "dot":
                g.add((rng.randint(0, size - 1), rng.randint(0, size - 1)))
            elif kind == "diag":
                ox, oy = rng.randint(0, size - 3), rng.randint(0, size - 3)
                g |= {(ox + i, oy + i) for i in range(3)}
            elif kind == "roof":
                g |= {(c, 0) for c in range(size)} | {(0, 1), (size - 1, 1)}
            else:
                c = rng.randint(1, size - 2)
                g |= {(c, r) for r in range(0, size - 1)} | {(c - 1, size - 1), (c + 1, 0)}
        if size * 1.4 <= len(g) <= size * size * 0.62:
            rows = ["".join("#" if (x, y) in g else "." for x in range(size)) for y in range(size)]
            out.append(rows)
    return out


def bits_size(bits):
    return (len(bits[0]) if bits else 0), len(bits)


# ------------------------------------------------------------------- signs ---
class Anim:
    """Animated bits of one layer, for js/city.js (source pixels)."""

    def __init__(self):
        self.screens = []  # [x, y, w, h, kind]
        self.flicker = []  # [x, y, w, h]
        self.blinks = []   # [x, y, colour]

    def data(self):
        return {"screens": self.screens, "flicker": self.flicker, "blinks": self.blinks}


def sign_halo(cv, x, y, w, h, col, pad=5, k=0.42):
    cv.over(x - pad, y - pad, box_glow_mask(w, h, pad), col, k)


def sign_box(cv, x, y, w, h, col, inner=None, double=False, fill=None, halo=0.42, pad=5):
    """A boxed neon sign: halo, dark panel, a tube border (bright core)."""
    if halo:
        sign_halo(cv, x, y, w, h, col, pad, halo)
    cv.rect(x, y, x + w, y + h, fill or hexc("#0a0618"))
    tube = col
    cv.rect(x, y, x + w, y + 1, tube)
    cv.rect(x, y + h - 1, x + w, y + h, tube)
    cv.rect(x, y, x + 1, y + h, tube)
    cv.rect(x + w - 1, y, x + w, y + h, tube)
    if double and w > 8 and h > 8:
        c2 = inner or scale(col, 0.55)
        cv.rect(x + 2, y + 2, x + w - 2, y + 3, c2)
        cv.rect(x + 2, y + h - 3, x + w - 2, y + h - 2, c2)
        cv.rect(x + 2, y + 2, x + 3, y + h - 2, c2)
        cv.rect(x + w - 3, y + 2, x + w - 2, y + h - 2, c2)


def text_sign(cv, rng, x, y, text, col, big=False, style="box", anim=None, halo=0.42, glow=0.0):
    """A horizontal text sign; returns (w, h). style: box | solid | bare.
    glow: how much light it spills on the wall around it."""
    bits = font8_bits(text) if big else tiny_bits(text)
    tw, th = bits_size(bits)
    padx, pady = (4, 3) if big else (3, 2)
    w, h = tw + 2 * padx, th + 2 * pady
    if glow:
        spill(cv, x, y, w, h, col, glow)
    if style == "solid":
        # a lit panel with dark letters (the references' white "THINK" boards)
        sign_halo(cv, x, y, w, h, col, 6, halo + 0.1)
        cv.rect(x, y, x + w, y + h, pale(col) if rng.random() < 0.5 else col)
        cv.bitmap(x + padx, y + pady, bits, hexc("#1a0a2e"))
    elif style == "bare":
        # letters only: neon tubes on the wall
        cv.over(x - 4, y - 4, box_glow_mask(w - 2 * padx + 2, h - 2 * pady + 2, 5), col, halo)
        cv.bitmap(x + padx, y + pady, bits, col)
        core = [r.replace("#", "#") for r in bits]
        cv.bitmap(x + padx, y + pady, core[: max(1, th // 2)], pale(col))
    else:
        sign_box(cv, x, y, w, h, col, double=big and rng.random() < 0.4, halo=halo)
        cv.bitmap(x + padx, y + pady, bits, col)
        # the bright core of the tubes: the upper half of each letter
        cv.bitmap(x + padx, y + pady, bits[: max(1, th // 2)], pale(col))
    if anim is not None and rng.random() < 0.18:
        anim.flicker.append([x, y, w, h])
    return w, h


def vertical_sign(cv, rng, x, y, glyphs, col, gsize=9, anim=None, halo=0.45, gap=2, glow=0.0):
    """A blade sign hung off a building: glyphs stacked top to bottom."""
    w = gsize + 4
    h = len(glyphs) * (gsize + gap) - gap + 4
    if glow:
        spill(cv, x, y, w, h, col, glow)
    sign_box(cv, x, y, w, h, col, halo=halo)
    for i, g in enumerate(glyphs):
        gy = y + 2 + i * (gsize + gap)
        cv.bitmap(x + 2, gy, g, col)
        cv.bitmap(x + 2, gy, g[: max(1, gsize // 2)], pale(col))
    if anim is not None and rng.random() < 0.2:
        anim.flicker.append([x, y, w, h])
    return w, h


def kanji_panel(cv, x, y, ch, col, k=2, halo=0.5, glow=0.35):
    """One big glyph in a square box (the references' big 樂 sign)."""
    g = KANJI[ch]
    s = 9 * k
    w = h = s + 6
    if glow:
        spill(cv, x, y, w, h, col, glow)
    sign_box(cv, x, y, w, h, col, double=True, halo=halo, pad=7)
    cv.bitmap(x + 3, y + 3, g, col, k, k)
    return w, h


def spill(cv, x, y, w, h, col, k=0.3, reach=None):
    """A sign's light spilling onto the wall around it."""
    r = reach if reach is not None else int(max(w, h) * 0.5) + 8
    cv.light(x - r, y - r, glow_mask(w + 2 * r, h + 2 * r, 1.8), col, k)


SCREEN_KINDS = ("noodle", "goldhorn", "calm", "verity", "glyphs", "bars")


def screen(cv, rng, x, y, w, h, col, kind, anim):
    """A big video screen with an ad on it. The game animates the bottom
    ticker / the picture (anim.screens); the image keeps a still frame."""
    spill(cv, x, y, w, h, col, 0.35)
    sign_halo(cv, x, y, w, h, col, 7, 0.5)
    cv.rect(x - 2, y - 2, x + w + 2, y + h + 2, hexc("#1c1430"))
    cv.rect(x - 2, y + h + 1, x + w + 2, y + h + 2, scale(col, 0.7))  # lit bezel edge
    screen_picture(cv, rng, x, y, w, h, col, kind)
    # scanlines over everything
    for yy in range(y + 1, y + h, 2):
        cv.over(x, yy, np.ones((1, w), np.float32), DARK_INK, 0.22)
    anim.screens.append([x, y, w, h, kind])


def screen_picture(cv, rng, x, y, w, h, col, kind):
    """The still frame of an ad (simple shapes and the tiny font)."""
    band = 7  # the ticker band along the bottom
    ph = h - band
    if kind == "noodle":
        bg0, bg1 = hexc("#ff7a2e"), hexc("#7a1030")
        cv.over(x, y, np.ones((ph, w), np.float32), bg1)
        cv.over(x, y, vgrad(ph, w, 1.0, 0.0), bg0, 0.85)
        cx, cy, r = x + w // 2, y + ph // 2 + 3, min(w // 3, ph // 2 - 2)
        for yy in range(cy, cy + r):
            hw = int(math.sqrt(max(0, r * r - (yy - cy) ** 2)))
            cv.rect(cx - hw, yy, cx + hw, yy + 1, hexc("#fff3e8") if yy < cy + 2 else hexc("#e8324a"))
        cv.rect(cx - r, cy - 1, cx + r, cy + 1, hexc("#ffd36b"))  # the broth
        for k in range(r + 4):
            cv.put(cx - 2 + k, cy - 3 - k // 2, hexc("#3a1a0a"))  # chopsticks
            cv.put(cx + k, cy - 4 - k // 2, hexc("#3a1a0a"))
        for sx in (cx - r // 2, cx, cx + r // 2):  # steam
            for k in range(6):
                cv.put(sx + (k % 2), cy - 3 - k, hexc("#ffffff", 150))
        word = "RAMEN"
    elif kind == "goldhorn":
        cv.rect(x, y, x + w, y + ph, hexc("#1a1206"))
        cv.over(x, y, glow_mask(w, ph, 1.2), hexc("#ffcf4d"), 0.45)
        cx, base = x + w // 2, y + ph - 3
        for side in (-1, 1):
            for k in range(14):
                t = k / 13
                hx = cx + side * int(2 + 7 * math.sin(t * 1.9))
                hy = base - int(t * (ph - 6))
                cv.rect(hx - 1, hy, hx + 1, hy + 1, hexc("#ffcf4d") if t < 0.85 else hexc("#fff3c4"))
        word = "GOLDHORN"
    elif kind == "calm":
        cv.rect(x, y, x + w, y + ph, hexc("#0a1a3a"))
        cx, cy = x + w // 2, y + ph // 2
        rx, ry = min(w // 3, 14), min(ph // 3, 6)
        for yy in range(-ry, ry + 1):
            hw = int(rx * math.sqrt(max(0, 1 - (yy / (ry + 0.5)) ** 2)))
            cv.rect(cx - hw, cy + yy, cx + hw, cy + yy + 1, hexc("#dff6ff"))
        for yy in range(-3, 4):
            hw = int(3.5 * math.sqrt(max(0, 1 - (yy / 3.5) ** 2)))
            cv.rect(cx - hw, cy + yy, cx + hw + 1, cy + yy + 1, hexc("#ff2457"))
        cv.rect(cx - 1, cy - 1, cx + 1, cy + 1, hexc("#1a0008"))
        word = "STAY CALM"
    elif kind == "verity":
        cv.rect(x, y, x + w, y + ph, hexc("#14081e"))
        cv.rect(x, y + 2, x + w, y + 9, hexc("#ff9b21"))
        bits = tiny_bits("VERITY")
        cv.bitmap(x + 2, y + 3, bits, hexc("#1a0a00"))
        for k in range(3):
            ly = y + 12 + k * 4
            if ly + 2 < y + ph:
                cv.rect(x + 2, ly, x + 2 + int((w - 4) * (0.9 - 0.2 * k)), ly + 2, hexc("#c9b6ff", 200))
        word = "ALL IS WELL"
    elif kind == "glyphs":
        cv.rect(x, y, x + w, y + ph, hexc("#03140f"))
        for gx in range(x + 1, x + w - 1, 3):
            y0 = y + rng.randint(0, ph)
            for gy in range(y, y + ph, 2):
                if (gy - y0) % 11 < 6:
                    t = ((gy - y0) % 11) / 6
                    cv.put(gx, gy, mix(hexc("#39ff8a"), hexc("#0b3b2c"), t))
        word = "JACK IN"
    else:  # bars: an equalizer
        cv.rect(x, y, x + w, y + ph, hexc("#120624"))
        for k, bx in enumerate(range(x + 2, x + w - 2, 3)):
            bh = int((0.3 + 0.7 * abs(math.sin(k * 1.7))) * (ph - 4))
            cv.rect(bx, y + ph - 2 - bh, bx + 2, y + ph - 2, mix(col, hexc("#ffffff"), 0.2))
        word = "2D77 FM"
    # the ticker band
    cv.rect(x, y + ph, x + w, y + h, hexc("#0a0618"))
    cv.rect(x, y + ph, x + w, y + ph + 1, col)
    bits = tiny_bits(word)
    tw, _ = bits_size(bits)
    if tw < w - 2:
        cv.bitmap(x + (w - tw) // 2, y + ph + 2, bits, pale(col))


# ---------------------------------------------------------------- buildings ---
WIN_LIT = [("#ffd36b", 34), ("#ffb860", 10), ("#9ff6ff", 22), ("#ff8fe0", 16), ("#c9a6ff", 10), ("#fff3c4", 8)]


def lit_colour(rng, dim=1.0):
    total = sum(w for _, w in WIN_LIT)
    r = rng.random() * total
    for c, w in WIN_LIT:
        r -= w
        if r <= 0:
            return scale(hexc(c), dim)
    return scale(hexc(WIN_LIT[0][0]), dim)


def windows(cv, rng, x0, x1, y0, y1, body, lit=0.25, dim=1.0, style=None):
    """Windows over the box [x0, x1) x [y0, y1): lit in runs (a few rooms
    awake on a floor) rather than as noise."""
    style = style or rng.choice(("grid", "grid", "pairs", "bands", "slits", "sparse"))
    unlit = lift(body, 7)
    frame = lift(body, 3)
    prim, sec = lit_colour(rng, dim), lit_colour(rng, dim)
    if style == "bands":
        # office floors: long glass bands with mullions, whole floors lit
        fy = rng.choice((6, 7, 8))
        for y in range(y0 + 3, y1 - 3, fy):
            on = rng.random() < lit * 2.4
            col = (prim if rng.random() < 0.7 else sec) if on else unlit
            cv.rect(x0 + 2, y, x1 - 2, y + 3, col)
            if on:
                cv.rect(x0 + 2, y, x1 - 2, y + 1, mix(col, hexc("#ffffff"), 0.25))
            step = rng.choice((5, 6, 8))
            for x in range(x0 + 2, x1 - 2, step):
                cv.rect(x, y, x + 1, y + 3, frame)
        return
    ww, wh, sx, sy = {
        "grid": (2, 2, 4, 5),
        "pairs": (3, 2, 5, 5),
        "slits": (1, 3, 3, 6),
        "sparse": (2, 3, 6, 7),
        "dots": (1, 1, 3, 3),  # (far away)
        "tall": (1, 2, 3, 4),
    }[style]
    cols = list(range(x0 + 2, x1 - 1 - ww, sx))
    for y in range(y0 + 3, y1 - 2 - wh, sy):
        # each floor: a few runs of lit rooms, the rest dark
        on = [False] * len(cols)
        floor_lit = lit * (2.2 if rng.random() < 0.45 else 0.35)
        i = 0
        while i < len(cols):
            if rng.random() < floor_lit:
                run = rng.randint(1, 5)
                for k in range(i, min(len(cols), i + run)):
                    on[k] = True
                i += run
            i += 1
        col = prim if rng.random() < 0.75 else sec
        for k, x in enumerate(cols):
            if on[k]:
                cv.rect(x, y, x + ww, y + wh, col)
                cv.rect(x, y + wh - 1, x + ww, y + wh, scale(col, 0.7))
            else:
                cv.rect(x, y, x + ww, y + wh, unlit)


def building_body(cv, x, top, w, bottom, body, rim_l, rim_r, cap=True):
    cv.rect(x, top, x + w, bottom, body)
    cv.rect(x, top, x + 1, bottom, rim_l)
    cv.rect(x + w - 1, top, x + w, bottom, rim_r)
    if cap:
        cv.rect(x, top, x + w, top + 1, lift(body, 26))
        cv.rect(x, top + 1, x + w, top + 2, lift(body, 10))


def antenna(cv, rng, x, top, body, anim, h=None):
    h = h or rng.randint(8, 26)
    mast = lift(body, 30)
    cv.rect(x, top - h, x + 1, top, mast)
    for yy in range(top - h + 3, top - 1, 5):
        cv.put(x - 1, yy, mast)
        cv.put(x + 1, yy, mast)
    red = NEON["red"]
    cv.put(x, top - h - 1, red)
    cv.over(x - 3, top - h - 4, glow_mask(7, 7), red, 0.6)
    anim.blinks.append([x, top - h - 1, "#ff2457"])


def water_tank(cv, x, top, body):
    tank = lift(body, 16)
    cv.rect(x + 1, top - 3, x + 2, top, lift(body, 24))
    cv.rect(x + 7, top - 3, x + 8, top, lift(body, 24))
    cv.rect(x, top - 11, x + 9, top - 3, tank)
    cv.rect(x + 1, top - 12, x + 8, top - 11, tank)
    cv.rect(x + 3, top - 13, x + 6, top - 12, tank)
    for yy in (top - 9, top - 6):
        cv.rect(x, yy, x + 9, yy + 1, lift(tank, -10))


def cable(cv, rng, xa, ya, xb, yb, sag, col=DARK_INK, lights=None):
    n = max(1, abs(xb - xa))
    for k in range(n + 1):
        t = k / n
        x = int(round(xa + (xb - xa) * t))
        y = int(round(ya + (yb - ya) * t + sag * 4 * t * (1 - t)))
        cv.put(x, y, col)
        if lights and k % 6 == 3:
            c = lights[(k // 6) % len(lights)]
            cv.put(x, y + 1, c)
            cv.over(x - 2, y - 1, glow_mask(5, 5), c, 0.5)


def ac_unit(cv, x, y, body):
    box = lift(body, 22)
    cv.rect(x, y, x + 4, y + 3, box)
    cv.rect(x, y, x + 4, y + 1, lift(box, 14))
    cv.put(x + 2, y + 2, lift(body, 4))


def fire_escape(cv, rng, x, w, y0, y1, body):
    """Zig-zag stairs with landings down a facade (dark metal)."""
    metal = lift(body, 20)
    rail = lift(body, 34)
    fy = rng.choice((14, 16, 18))
    left = True
    for y in range(y0, y1 - fy, fy):
        cv.rect(x, y, x + w, y + 1, rail)  # landing
        cv.rect(x, y + 1, x + w, y + 2, metal)
        for xx in range(x, x + w, 3):  # railing posts
            cv.put(xx, y - 1, metal)
        cv.rect(x, y - 3, x + w, y - 2, metal)
        # the stair down to the next landing
        for k in range(fy - 2):
            t = k / max(1, fy - 3)
            sx = int(x + 1 + t * (w - 3)) if left else int(x + w - 2 - t * (w - 3))
            cv.put(sx, y + 2 + k, rail)
        left = not left


# ------------------------------------------------------------------ the sky ---
def make_far():
    """The far layer: sky, stars, clouds, searchlights, the far skyline and
    the Goldhorn mega-tower. Opaque, 1200x600, drawn without repeating."""
    rng = random.Random(SEED + 1)
    W, H = 1200, 600
    cv = Canvas(W, H)
    anim = Anim()
    # Sky: deep violet at the top to a magenta glow at the horizon, in
    # dithered bands (an old-school gradient)
    stops = [(0, "#05021a"), (150, "#0e0730"), (300, "#1d0c4a"), (420, "#341463"), (520, "#4f1a74"), (600, "#6b2280")]
    sky = np.zeros((H, 4), np.float32)
    for (ya, ca), (yb, cb) in zip(stops, stops[1:]):
        a, b = hexc(ca), hexc(cb)
        for y in range(ya, yb):
            t = (y - ya) / (yb - ya)
            sky[y] = mix(a, b, t)
    bands = np.round(sky[:, :3] / 6) * 6  # bands of 6 levels...
    cv.a[:, :, :3] = bands[:, None, :]
    cv.a[:, :, 3] = 255
    # ...dithered where two bands meet (a 2x2 checker)
    for y in range(1, H):
        if not np.array_equal(bands[y], bands[y - 1]):
            for x in range(y % 2, W, 2):
                cv.a[y, x, :3] = bands[y - 1]
    # Stars
    for _ in range(420):
        x, y = rng.randrange(W), int(rng.random() ** 1.6 * 330)
        b = rng.choice((0.35, 0.5, 0.7, 1.0))
        c = mix(hexc("#2a1a5a"), hexc("#efe6ff"), b)
        cv.put(x, y, c)
        if b == 1.0 and rng.random() < 0.3:
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                cv.put(x + dx, y + dy, mix(c, hexc("#2a1a5a"), 0.5))
    # Clouds: soft banks with a teal / violet rim light (value noise)
    nrng = np.random.default_rng(SEED + 2)

    def noise(w, h, cell):
        gw, gh = w // cell + 3, h // cell + 3
        grid = nrng.random((gh, gw)).astype(np.float32)
        ys = np.arange(h) / cell
        xs = np.arange(w) / cell
        y0 = ys.astype(int)
        x0 = xs.astype(int)
        ty = (ys - y0)[:, None]
        tx = (xs - x0)[None, :]
        ty = ty * ty * (3 - 2 * ty)
        tx = tx * tx * (3 - 2 * tx)
        a = grid[y0][:, x0]
        b = grid[y0][:, x0 + 1]
        c = grid[y0 + 1][:, x0]
        d = grid[y0 + 1][:, x0 + 1]
        return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty

    ch = 230
    n = noise(W, ch, 56) * 0.55 + noise(W, ch, 22) * 0.3 + noise(W, ch, 9) * 0.15
    env = np.sin(np.linspace(0, math.pi, ch))[:, None] ** 0.8
    dens = n * env
    cloud = (dens > 0.4).astype(np.float32)
    cy0 = 90
    # bodies a touch lighter than the sky behind, darker underneath; the tops
    # catch teal light on the left of the city and violet on the right
    ys = np.arange(ch, dtype=np.float32)[:, None]
    shade = np.clip((dens - 0.4) / 0.25, 0, 1)
    body_hi = np.array(hexc("#3a2a78")[:3], np.float32)
    body_lo = np.array(hexc("#1e1450")[:3], np.float32)
    under = cloud * np.roll(1 - cloud, -4, axis=0)  # the last rows before open sky below
    ca = cv.a[cy0:cy0 + ch]
    m = cloud[:, :, None]
    body = body_lo + (body_hi - body_lo) * (shade[:, :, None] * 0.8)
    ca[:, :, :3] = ca[:, :, :3] * (1 - m) + body * m
    ca[:, :, :3] = ca[:, :, :3] * (1 - under[:, :, None] * 0.35) + np.array(hexc("#120a36")[:3], np.float32) * under[:, :, None] * 0.35
    top_edge = cloud * (1 - np.roll(cloud, 2, axis=0))
    top_edge[:2] = 0
    second = cloud * (1 - np.roll(cloud, 4, axis=0)) * (1 - top_edge)
    second[:4] = 0
    xs = np.arange(W)[None, :].astype(np.float32)
    k = np.clip((xs - W * 0.35) / (W * 0.4), 0, 1)[..., None]
    rim = np.array(hexc("#3ff0c4")[:3], np.float32) * (1 - k) + np.array(hexc("#a070ff")[:3], np.float32) * k
    te = top_edge[:, :, None]
    se = second[:, :, None]
    ca[:, :, :3] = ca[:, :, :3] * (1 - te * 0.9) + rim * te * 0.9
    ca[:, :, :3] = ca[:, :, :3] * (1 - se * 0.45) + rim * se * 0.45
    cv.a[cy0:cy0 + ch] = ca
    # Searchlights from the skyline into the clouds
    for (bx, ang, wdt) in ((180, -0.32, 10), (610, 0.22, 12), (980, -0.12, 9)):
        beam = np.zeros((H, W), np.float32)
        for y in range(80, 470):
            t = (470 - y) / 390.0
            cx = bx + math.tan(ang) * (470 - y)
            hw = wdt * (0.3 + t * 1.6)
            x0, x1 = int(cx - hw), int(cx + hw) + 1
            for x in range(max(0, x0), min(W, x1)):
                e = 1 - abs(x - cx) / hw
                if e > 0:
                    beam[y, x] = e * (1 - t) ** 0.8
        cv.light(0, 0, beam, hexc("#b8f4ff"), 0.22)
    # The far skyline: hazy violet towers with tiny windows
    far_body = [hexc("#251b52"), hexc("#2a1f5c"), hexc("#21184a")]
    x = -10
    tower_x = 350
    while x < W + 10:
        w = rng.randint(14, 46)
        if abs(x + w / 2 - tower_x) < 70:
            x += w + rng.randint(0, 4)
            continue
        tall = rng.random() < 0.12
        top = rng.randint(250, 330) if tall else rng.randint(320, 420)
        body = rng.choice(far_body)
        building_body(cv, x, top, w, H, body, lift(body, 18), lift(body, -6))
        windows(cv, rng, x, x + w, top, H, body, lit=0.16, dim=0.62, style=rng.choice(("dots", "dots", "tall", "bands")))
        if rng.random() < 0.3:
            antenna(cv, rng, x + rng.randint(2, max(3, w - 3)), top, body, anim, rng.randint(5, 14))
        if rng.random() < 0.18 and w > 18:
            col = NEON[rng.choice(NEON_MIX)]
            sy = top + rng.randint(8, 40)
            cv.rect(x + 3, sy, x + w - 3, sy + 2, scale(col, 0.7))
            cv.over(x, sy - 3, glow_mask(w, 8), col, 0.3)
        x += w + rng.randint(0, 5)
    # A domed arcology and a needle (landmarks in the haze)
    for (dx, dr) in ((820, 34),):
        dome_top = 352
        for yy in range(dome_top, dome_top + dr):
            hw = int(math.sqrt(max(0, dr * dr - (dome_top + dr - yy) ** 2)))
            cv.rect(dx - hw, yy, dx + hw, yy + 1, hexc("#2c2262"))
        for k in range(-dr + 4, dr - 3, 6):
            for yy in range(dome_top + 6, dome_top + dr):
                hw = int(math.sqrt(max(0, dr * dr - (dome_top + dr - yy) ** 2)))
                if abs(k) < hw - 1 and yy % 2 == 0:
                    cv.put(dx + k, yy, hexc("#5a7ad6"))
        cv.rect(dx - dr - 6, dome_top + dr, dx + dr + 6, H, hexc("#251b52"))
        windows(cv, rng, dx - dr - 6, dx + dr + 6, dome_top + dr, H, hexc("#251b52"), lit=0.3, dim=0.7, style="bands")
        cv.rect(dx - dr - 6, dome_top + dr, dx + dr + 6, dome_top + dr + 1, scale(NEON["cyan"], 0.7))
    needle_x = 1060
    cv.rect(needle_x - 2, 220, needle_x + 3, H, hexc("#2a1f5c"))
    cv.rect(needle_x - 9, 262, needle_x + 10, 274, hexc("#2a1f5c"))
    cv.rect(needle_x - 9, 268, needle_x + 10, 269, scale(NEON["magenta"], 0.8))
    cv.over(needle_x - 14, 258, glow_mask(30, 20), NEON["magenta"], 0.35)
    antenna(cv, rng, needle_x, 220, hexc("#2a1f5c"), anim, 30)
    goldhorn_tower(cv, rng, tower_x, anim)
    # City glow rising off the streets, and a low fog band
    glowm = vgrad(220, W, 0.0, 1.0) ** 1.6
    cv.light(0, H - 220, glowm, hexc("#ff3fae"), 0.32)
    fog = vgrad(140, W, 0.0, 1.0) ** 1.3
    cv.over(0, H - 140, fog, hexc("#7a2c8e"), 0.5)
    return cv, anim


def goldhorn_tower(cv, rng, cx, anim):
    """Goldhorn's headquarters: the tallest thing in Cyber City, crowned
    with the company's golden horns."""
    body = hexc("#2b1f5e")
    dark = hexc("#211750")
    gold = hexc("#ffcf4d")
    gold_d = hexc("#b8862a")
    H = cv.h
    tiers = [(62, 330), (52, 240), (40, 170), (28, 128)]  # (half width, top)
    for hw, top in tiers:
        cv.rect(cx - hw, top, cx + hw, H, body)
        cv.rect(cx - hw, top, cx - hw + 1, H, lift(body, 20))
        cv.rect(cx + hw - 1, top, cx + hw, H, dark)
        cv.rect(cx - hw, top, cx + hw, top + 1, gold_d)
    # vertical light strips and window columns
    for hw, top in tiers:
        for x in range(cx - hw + 4, cx + hw - 3, 6):
            for y in range(top + 4, H - 2, 3):
                if rng.random() < 0.42:
                    cv.put(x, y, scale(hexc("#ffe3a0"), rng.choice((0.55, 0.7, 0.9))))
                if rng.random() < 0.3:
                    cv.put(x + 2, y, scale(hexc("#9ff6ff"), 0.6))
    for sx in (cx - 20, cx + 19):
        cv.rect(sx, 140, sx + 1, H, scale(gold, 0.85))
        cv.over(sx - 3, 140, np.ones((H - 140, 7), np.float32) * 0.5, gold, 0.18)
    # the crown: two curved golden horns
    for side in (-1, 1):
        for k in range(46):
            t = k / 45
            x = cx + side * (10 + 26 * math.sin(t * 1.9))
            y = 126 - 40 * t
            r = 3.2 * (1 - t) + 0.6
            for yy in range(int(y - r), int(y + r) + 1):
                for xx in range(int(x - r), int(x + r) + 1):
                    if (xx - x) ** 2 + (yy - y) ** 2 <= r * r:
                        cv.put(xx, yy, gold if (xx - x) * side < 0.5 else gold_d)
        cv.over(cx + side * 30 - 22, 70, glow_mask(44, 70), gold, 0.32)
    cv.rect(cx - 2, 70, cx + 2, 128, body)
    cv.rect(cx - 1, 52, cx + 1, 72, lift(body, 30))
    cv.put(cx, 50, NEON["red"])
    cv.over(cx - 5, 45, glow_mask(11, 11), NEON["red"], 0.8)
    anim.blinks.append([cx, 50, "#ff2457"])
    # a giant screen on its face (animated by the game)
    screen(cv, rng, cx - 34, 268, 68, 40, gold, "goldhorn", anim)
    cv.over(cx - 80, 100, glow_mask(160, 220, 2.5), gold, 0.12)


# -------------------------------------------------------------- mid towers ---
MID_WORDS = ["HOTEL", "BAR", "24H", "TEA", "SAKE", "NEWS", "CALM", "DATA", "ARCADE", "CLINIC", "PAWN", "MOTEL", "BYTES", "OPEN", "VERITY", "SUSHI", "CAFE", "PING"]
CANYON_WORDS = ["RAMEN", "NOODLES", "REPAIR", "CHROME", "HOTEL", "BAR", "24H", "OPEN", "VERITY", "GOLDHORN", "STAY CALM", "TRUTH", "FREE", "SUDO", "2D77", "CLINIC", "PAWN", "ARCADE", "DUMPLINGS", "WAKE UP", "DATA", "MOTEL", "JACK IN", "HOTFIX", "404", "NULL CAFE", "KARAOKE", "TEA", "LOANS", "OPTICS"]
SLOGANS = ["ALL IS WELL", "PUBLIC CALM", "TRUST THE BOARD", "STAY INSIDE", "CLEAN AIR +20%", "OBEY CURFEW", "VERITY NEWS"]


def row_of_buildings(rng, W, widths, gaps, tops, tall=0.0, tall_tops=(0, 40)):
    """Buildings across one seamless tile: [(x, w, top)]."""
    x = rng.randint(0, 24)
    end = x + W
    out = []
    while x < end - widths[0] // 2:
        w = rng.randint(*widths)
        if x + w > end - min(gaps):
            w = max(widths[0] // 2, end - min(gaps) - x)
        top = rng.randint(*tall_tops) if rng.random() < tall else rng.randint(*tops)
        out.append((x, w, top))
        x += w + rng.choice(gaps)
    return out


def haze_existing(cv, col, t_rows):
    """Tint what is already drawn toward col, by t_rows[y] (0..1) per row."""
    a = cv.a
    m = (a[:, :, 3:4] > 0) * t_rows[:, None, None].astype(np.float32)
    a[:, :, :3] = a[:, :, :3] * (1 - m) + np.array(col[:3], np.float32) * m


def ramp(H, y0, y1, t0, t1, power=1.0):
    """Per-row values: t0 above y0, easing to t1 at y1 and below."""
    ys = np.arange(H, dtype=np.float32)
    t = np.clip((ys - y0) / max(1, y1 - y0), 0, 1) ** power
    return t0 + (t1 - t0) * t


def crown(cv, rng, bx, w, top, body, anim, tall_ok=True):
    """A building's roofline: a setback, a slanted cap or a flat roof with
    furniture. Returns (x, w, y) of the roof the furniture stands on."""
    r = rng.random()
    if r < 0.3 and w > 30:
        ins = rng.randint(4, max(5, w // 4))
        th = rng.randint(8, 22)
        building_body(cv, bx + ins, top - th, w - 2 * ins, top, body, lift(body, 22), lift(body, -6))
        roof = (bx + ins, w - 2 * ins, top - th)
    elif r < 0.42:
        for c in range(w):
            rise = (w - c) // 3
            cv.rect(bx + c, top - rise, bx + c + 1, top, body)
            cv.put(bx + c, top - rise, lift(body, 26))
        roof = (bx + w - 4, 4, top - 1)
    else:
        roof = (bx, w, top)
    rx, rw, ry = roof
    f = rng.random()
    if f < 0.45 and rw > 4:
        antenna(cv, rng, rx + rng.randint(1, max(2, rw - 2)), ry, body, anim, rng.randint(8, 30) if tall_ok else None)
    elif f < 0.65 and rw > 14:
        water_tank(cv, rx + rng.randint(1, rw - 11), ry, body)
    elif f < 0.8 and rw > 12:
        cv.rect(rx + 2, ry - 4, rx + 7, ry, lift(body, 18))  # a rooftop AC box and pipes
        cv.rect(rx + 7, ry - 2, rx + rw - 2, ry - 1, lift(body, 26))
    return roof


def make_towers():
    """The mid layer: hazy towers behind, lit office towers in front, glyph
    signs and screens, all melting into the city glow. Seamless, 1280x700."""
    rng = random.Random(SEED + 10)
    W, H = 1280, 700
    cv = Canvas(W, H, wrap=True)
    anim = Anim()
    glyphs = invented_glyphs(random.Random(SEED + 11), 30, 5)
    # the back row: tall, pale, far
    for (bx, w, top) in row_of_buildings(rng, W, (22, 58), (0, 2, 6, 14, 24), (90, 330), 0.08, (10, 50)):
        body = rng.choice((hexc("#221a52"), hexc("#261d58"), hexc("#1f174c")))
        building_body(cv, bx, top, w, H, body, lift(body, 16), lift(body, -6))
        windows(cv, rng, bx, bx + w, top, H, body, lit=0.2, dim=0.62, style=rng.choice(("dots", "dots", "tall", "bands")))
        crown(cv, rng, bx, w, top, body, anim)
        if rng.random() < 0.25:
            col = NEON[rng.choice(NEON_MIX)]
            cv.rect(bx + 2, top + 6, bx + w - 2, top + 7, scale(col, 0.6))
    haze_existing(cv, hexc("#36206a"), ramp(H, 0, H, 0.2, 0.45))
    # the front row: darker towers with signs
    bodies = [hexc("#1a1142"), hexc("#1d1348"), hexc("#160f3a"), hexc("#20154c")]
    for (bx, w, top) in row_of_buildings(rng, W, (34, 100), (0, 6, 12, 22, 34, 50), (110, 430), 0.12, (0, 40)):
        body = rng.choice(bodies)
        building_body(cv, bx, top, w, H, body, mix(body, NEON["magenta"], 0.2), mix(body, NEON["cyan"], 0.15))
        style = rng.choice(("grid", "bands", "bands", "slits", "pairs", "dots"))
        windows(cv, rng, bx, bx + w, top, H, body, lit=0.22, dim=0.9, style=style)
        roof = crown(cv, rng, bx, w, top, body, anim)
        if rng.random() < 0.35:  # neon roofline
            col = NEON[rng.choice(NEON_MIX)]
            rx, rw, ry = roof
            cv.rect(rx, ry, rx + rw, ry + 1, col)
            cv.over(rx - 3, ry - 4, glow_mask(rw + 6, 9), col, 0.4)
        if rng.random() < 0.3:  # a corner light strip
            col = NEON[rng.choice(NEON_MIX)]
            ex = bx + 1 if rng.random() < 0.5 else bx + w - 2
            y0 = top + rng.randint(4, 30)
            ln = rng.randint(40, 200)
            cv.rect(ex, y0, ex + 1, y0 + ln, col)
            cv.over(ex - 3, y0, np.ones((ln, 7), np.float32) * 0.5, col, 0.3)
        # signs down the front
        y = top + rng.randint(12, 50)
        while y < H - 200 and w > 18:
            r = rng.random()
            col = NEON[rng.choice(NEON_MIX)]
            if r < 0.4:
                gl = [rng.choice(glyphs) for _ in range(rng.randint(3, 7))]
                sx = bx - 3 if rng.random() < 0.5 else bx + w - 6
                _, h = vertical_sign(cv, rng, sx, y, gl, col, 5, anim, halo=0.35, gap=2, glow=0.2)
                y += h + rng.randint(20, 70)
            elif r < 0.7:
                word = rng.choice(MID_WORDS)
                tw = len(word) * 4 + 6
                if tw < w - 2:
                    _, h = text_sign(cv, rng, bx + rng.randint(1, max(2, w - tw - 1)), y, word, col, False, rng.choice(("box", "box", "solid", "bare")), anim, 0.38, 0.2)
                    y += h + rng.randint(20, 80)
                else:
                    y += 20
            else:
                y += rng.randint(30, 90)
    # (the signs and screens below stay bright; the walls recede)
    cv.a[:, :, :3] *= 0.8
    # big screens on solid wall
    placed = 0
    for _ in range(80):
        if placed >= 5:
            break
        x = rng.randint(0, W - 1)
        y = rng.randint(150, 360)
        w, h = rng.choice(((46, 28), (56, 34), (40, 26)))
        ok = all(cv.get(x + dx, y + dy)[3] > 250 and sum(cv.get(x + dx, y + dy)[:3]) < 170 for dx in (-3, w // 2, w + 3) for dy in (-3, h // 2, h + 3))
        if not ok:
            continue
        col = NEON[rng.choice(("cyan", "magenta", "pink", "teal", "violet"))]
        screen(cv, rng, x, y, w, h, col, rng.choice(SCREEN_KINDS), anim)
        placed += 1
    # searchlight beams through the haze
    for bx in (rng.randint(100, 500), rng.randint(700, 1150)):
        beam = np.zeros((H, W), np.float32)
        ang = rng.uniform(-0.35, 0.35)
        for y in range(0, 420):
            t = y / 420
            cx = bx + math.tan(ang) * (420 - y)
            hw = 3 + t * 9
            for x in range(int(cx - hw), int(cx + hw) + 1):
                e = 1 - abs(x - cx) / hw
                if e > 0:
                    beam[y, x % W] = e * t ** 1.5
        cv.light(0, 0, beam, hexc("#9ff6ff"), 0.18, haze=0.5)
    # the lower floors melt into the city glow
    haze_existing(cv, hexc("#4a2272"), ramp(H, 300, H, 0.0, 0.55, 1.3))
    cv.light(0, H - 320, vgrad(320, W, 0.0, 1.0) ** 1.6, hexc("#ff4fb4"), 0.26)
    return cv, anim


# ---------------------------------------------------------- canyon walls ---
def dress_canyon_building(cv, rng, b, ground, vglyphs, anim):
    """Signs at every height on one front building."""
    bx, w, top = b["x"], b["w"], b["top"]
    y = top + rng.randint(10, 30)
    while y < ground - 36:
        r = rng.random()
        col = NEON[rng.choice(NEON_MIX)]
        if r < 0.22:
            # a blade sign off one edge: a word in Japanese or invented glyphs
            if rng.random() < 0.5:
                gl = [KANJI[c] for c in rng.choice(WORDS_JP)]
            else:
                gl = [rng.choice(vglyphs) for _ in range(rng.randint(3, 6))]
            sx = bx - 7 if rng.random() < 0.5 else bx + w - 6
            _, h = vertical_sign(cv, rng, sx, y, gl, col, 9, anim, glow=0.3)
            y += h + rng.randint(4, 24)
        elif r < 0.5:
            big = rng.random() < 0.6
            word = rng.choice(CANYON_WORDS)
            tw = len(word) * (8 if big else 4) + (8 if big else 6)
            if tw > w - 6:
                big = False
                tw = len(word) * 4 + 6
            if tw > w - 6:
                y += 8
                continue
            sx = bx + rng.randint(3, max(4, w - tw - 3))
            _, h = text_sign(cv, rng, sx, y, word, col, big, rng.choice(("box", "box", "solid", "bare")), anim, glow=0.3)
            # a second, smaller sign beside it now and then (the clutter of the references)
            if rng.random() < 0.4 and sx + tw + 30 < bx + w:
                w2 = rng.choice(MID_WORDS)
                if sx + tw + 4 + len(w2) * 4 + 6 < bx + w - 2:
                    text_sign(cv, rng, sx + tw + 4, y + rng.randint(0, 6), w2, NEON[rng.choice(NEON_MIX)], False, "box", anim, glow=0.2)
            y += h + rng.randint(6, 26)
        elif r < 0.62 and w > 34:
            ch = rng.choice(list("自由真実光雨中目金"))
            k = 3 if w > 110 and rng.random() < 0.4 else 2 if w > 50 else 1
            pw = 9 * k + 6
            kanji_panel(cv, bx + rng.randint(3, max(4, w - pw - 3)), y, ch, col, k)
            y += pw + rng.randint(8, 26)
        elif r < 0.72 and w > 70:
            sw, sh = rng.choice(((56, 36), (64, 40), (50, 32), (72, 44)))
            if sw < w - 8:
                screen(cv, rng, bx + rng.randint(4, w - sw - 4), y, sw, sh, col, rng.choice(SCREEN_KINDS), anim)
                y += sh + rng.randint(10, 30)
            else:
                y += 10
        elif r < 0.8 and w > 60:
            # a huge lit panel with big letters (the references' THINK board)
            word = rng.choice(["TRUTH", "FREE", "THINK", "WAKE UP", "RAMEN", "CALM", "2D77", "SUDO"])
            bits = font8_bits(word)
            tw, th = bits_size(bits)
            pw, ph = tw * 2 + 10, th * 2 + 8
            if pw < w - 6:
                px = bx + rng.randint(3, w - pw - 3)
                spill(cv, px, y, pw, ph, col, 0.4)
                sign_halo(cv, px, y, pw, ph, col, 8, 0.55)
                cv.rect(px, y, px + pw, y + ph, pale(col))
                cv.rect(px, y, px + pw, y + 1, hexc("#ffffff"))
                cv.bitmap(px + 5, y + 4, bits, scale(col, 0.45), 2, 2)
                if rng.random() < 0.3:
                    anim.flicker.append([px, y, pw, ph])
                y += ph + rng.randint(10, 30)
            else:
                y += 10
        else:
            # rhythm between signs: a neon tube along a floor
            cv.rect(bx + 3, y, bx + w - 3, y + 1, col)
            cv.over(bx + 1, y - 4, glow_mask(w - 2, 9), col, 0.35)
            spill(cv, bx + 3, y, w - 6, 1, col, 0.15, 10)
            y += rng.randint(12, 34)


def make_canyon():
    """The near layer: big dark walls packed with signs at every height, hazy
    blocks behind them, cables across the gaps, shopfronts at street level.
    Seamless, 1280x850."""
    rng = random.Random(SEED + 20)
    W, H = 1280, 850
    cv = Canvas(W, H, wrap=True)
    anim = Anim()
    vglyphs = invented_glyphs(random.Random(SEED + 21), 36, 9)
    glyphs5 = invented_glyphs(random.Random(SEED + 22), 20, 5)
    ground = 742
    # Behind: hazy blocks seen through the gaps
    for (bx, w, top) in row_of_buildings(rng, W, (40, 100), (0, 6, 14, 30, 48), (70, 430), 0.1, (0, 30)):
        body = rng.choice((hexc("#181036"), hexc("#1b123c"), hexc("#150e32")))
        building_body(cv, bx, top, w, H, body, lift(body, 14), lift(body, -5))
        windows(cv, rng, bx, bx + w, top, ground, body, lit=0.2, dim=0.8, style=rng.choice(("grid", "bands", "slits", "pairs")))
        crown(cv, rng, bx, w, top, body, anim)
        if rng.random() < 0.45 and w > 20:
            col = NEON[rng.choice(NEON_MIX)]
            gl = [rng.choice(glyphs5) for _ in range(rng.randint(3, 6))]
            vertical_sign(cv, rng, bx + (2 if rng.random() < 0.5 else w - 11), top + rng.randint(10, 80), gl, col, 5, None, halo=0.3, glow=0.2)
    haze_existing(cv, hexc("#2c1856"), ramp(H, 0, H, 0.18, 0.45))
    # In front: the canyon walls
    bodies = [hexc("#0e0822"), hexc("#110a27"), hexc("#0c071e"), hexc("#130b2b")]
    blds = []
    for (bx, w, top) in row_of_buildings(rng, W, (70, 170), (12, 20, 30, 44, 60, 84), (120, 560), 0.14, (0, 40)):
        body = rng.choice(bodies)
        rim_l = mix(body, NEON["magenta"], 0.25)
        rim_r = mix(body, NEON["cyan"], 0.18)
        building_body(cv, bx, top, w, H, body, rim_l, rim_r)
        for y in range(top + rng.randint(30, 70), ground - 30, rng.randint(60, 110)):
            cv.rect(bx, y, bx + w, y + 2, lift(body, 12))  # cornices
            cv.rect(bx, y + 2, bx + w, y + 3, lift(body, -4))
        windows(cv, rng, bx + 4, bx + w - 4, top + 6, ground - 6, body, lit=0.1, dim=0.75)
        crown(cv, rng, bx, w, top, body, anim)
        if rng.random() < 0.35 and w > 70:
            fire_escape(cv, rng, bx + rng.randint(6, w - 30), rng.randint(18, 26), top + 40, ground - 40, body)
        for _ in range(rng.randint(2, 7)):
            ac_unit(cv, bx + rng.randint(3, w - 7), rng.randint(top + 10, ground - 20), body)
        blds.append(dict(x=bx, w=w, top=top, body=body))
    # the walls recede behind the action; the signs (drawn next) stay bright
    cv.a[:, :, :3] *= 0.7
    for b in blds:
        dress_canyon_building(cv, rng, b, ground, vglyphs, anim)
    # cables (and strings of lanterns) across the gaps
    for i, a in enumerate(blds):
        c = blds[(i + 1) % len(blds)]
        xa = a["x"] + a["w"] - 1
        xc = c["x"] + (W if c["x"] < a["x"] else 0)
        for _ in range(rng.randint(1, 3)):
            hi = max(a["top"], c["top"])
            if hi > ground - 80:
                continue
            ya = rng.randint(hi + 10, min(ground - 60, hi + 260))
            lights = [NEON["yellow"], NEON["red"], NEON["magenta"], NEON["cyan"]] if rng.random() < 0.55 else None
            cable(cv, rng, xa, ya, xc, ya + rng.randint(-8, 8), rng.randint(4, 14) if xc - xa > 20 else 2, lights=lights)
    # street level: dark ground floors, shop windows glowing under thin awnings
    for b in blds:
        bx, w, body = b["x"], b["w"], b["body"]
        floor = lift(body, -4)
        cv.rect(bx, ground, bx + w, H, floor)
        cv.rect(bx, ground, bx + w, ground + 1, lift(body, 20))
        x = bx + rng.randint(3, 10)
        while x < bx + w - 22:
            sw = rng.randint(14, 30)
            if x + sw > bx + w - 4:
                break
            col = rng.choice((hexc("#ffcf7a"), hexc("#9ff6ff"), hexc("#ff9fd8"), hexc("#ffe8a8"), hexc("#c9a6ff")))
            cv.light(x - 10, ground + 4, glow_mask(sw + 20, 50, 1.6), col, 0.22)
            cv.rect(x, ground + 14, x + sw, ground + 40, scale(col, 0.38))
            cv.rect(x, ground + 14, x + sw, ground + 15, scale(col, 0.7))
            for k in range(x + 4, x + sw - 2, 6):
                cv.rect(k, ground + 14, k + 1, ground + 40, floor)  # mullions
            aw = NEON[rng.choice(NEON_MIX)]
            cv.rect(x - 3, ground + 9, x + sw + 3, ground + 12, scale(aw, 0.3))
            cv.rect(x - 3, ground + 11, x + sw + 3, ground + 12, scale(aw, 0.8))
            x += sw + rng.randint(10, 24)
    # the canyon floor sinks into shadow, lit pink from the street below
    cv.over(0, ground - 60, vgrad(H - ground + 60, W, 0.0, 1.0) ** 1.4, hexc("#07030e"), 0.35)
    cv.light(0, ground - 160, vgrad(H - ground + 160, W, 0.0, 1.0) ** 2, hexc("#ff3fae"), 0.2)
    return cv, anim


# ------------------------------------------------------------- world props ---
# The world layer (what you stand on) is composed in js/city.js from these
# pieces, so any platform size works. One source pixel = 2x2 game pixels.
FONT_CHARS = " !#%&'+,-./0123456789:?ABCDEFGHIJKLMNOPQRSTUVWXYZ"
WALK_HI = hexc("#e9fdff")  # the top edge of everything you can stand on...
WALK = hexc("#19f5ff")  # ...always these two rows, so floors read at a glance
M0, M1, M2, M3, M4 = hexc("#120c22"), hexc("#1c1630"), hexc("#2a2244"), hexc("#3a3160"), hexc("#5a4f86")
CONC0, CONC1, CONC2 = hexc("#1a1430"), hexc("#241c3e"), hexc("#30284e")


class Atlas:
    """Shelf-packs pieces into one sheet; remembers where each one went."""

    def __init__(self, w):
        self.w = w
        self.rows = []  # [y, h, x]
        self.items = []  # (name, Canvas, x, y)
        self.rects = {}
        self.h = 0

    def add(self, name, cv):
        for row in self.rows:
            if cv.h <= row[1] and row[2] + cv.w <= self.w:
                x, y = row[2], row[0]
                row[2] += cv.w + 1
                break
        else:
            y = self.h
            self.rows.append([y, cv.h, cv.w + 1])
            self.h += cv.h + 1
            x = 0
        self.items.append((name, cv, x, y))
        self.rects[name] = [x, y, cv.w, cv.h]

    def image(self):
        sheet = Image.new("RGBA", (self.w, self.h), (0, 0, 0, 0))
        for _, cv, x, y in self.items:
            sheet.paste(cv.image(), (x, y))
        return sheet


def deck_piece(kind):
    """A floor: 4 px left cap, 16 px tile, 4 px right cap; 7 rows. The top two
    rows are the walk edge on every kind."""
    cv = Canvas(24, 7)
    cv.rect(0, 0, 24, 1, WALK_HI)
    cv.rect(0, 1, 24, 2, WALK)
    cv.rect(0, 2, 24, 3, scale(WALK, 0.55))
    if kind == "metal":  # a catwalk: grating over a box beam
        cv.rect(0, 3, 24, 6, M2)
        for x in range(1, 24, 2):
            cv.put(x, 3, M0)
            cv.put(x, 4, M1)
        cv.rect(0, 6, 24, 7, M1)
    elif kind == "grate":  # a fire-escape landing: open steel grate
        cv.rect(0, 3, 24, 4, M3)
        for x in range(0, 24, 3):
            cv.rect(x, 3, x + 1, 5, M0)
        cv.rect(0, 5, 24, 6, M2)
        cv.rect(0, 6, 24, 7, M1)
    elif kind == "slab":  # concrete: balconies and roofs
        cv.rect(0, 3, 24, 6, CONC1)
        for x in (3, 11, 19):
            cv.put(x, 4, CONC2)
        cv.rect(0, 6, 24, 7, CONC0)
    elif kind == "sign":  # the metal cap of a sign box
        cv.rect(0, 3, 24, 4, M3)
        cv.rect(0, 4, 24, 7, M1)
        for x in range(2, 24, 4):
            cv.put(x, 5, M4)  # rivets
    elif kind == "lift":  # diamond plate
        cv.rect(0, 3, 24, 7, hexc("#3d3566"))
        for x in range(0, 24, 4):
            cv.put(x + 1, 3, hexc("#6a5fa0"))
            cv.put(x + 3, 5, hexc("#6a5fa0"))
        cv.rect(0, 6, 24, 7, M1)
    elif kind == "hover":  # an anti-grav pad: dark with running lights
        cv.rect(0, 3, 24, 7, hexc("#221a3e"))
        for x in range(2, 24, 4):
            cv.put(x, 4, NEON["magenta"])
        cv.rect(0, 6, 24, 7, M0)
    # the caps: a bracket with a hazard stripe so the ends read clearly
    for x0 in (0, 20):
        cv.rect(x0, 3, x0 + 4, 7, M2)
        for k in range(4):
            cv.put(x0 + k, 3 + (k % 2), hexc("#ffcf3a") if (k % 2 == 0) else M0)
        cv.rect(x0, 6, x0 + 4, 7, M0)
    return cv


def tile(w, h, fn):
    cv = Canvas(w, h)
    fn(cv)
    return cv


def make_props():
    at = Atlas(400)
    # the game's own pixel font, white, one 8x8 cell per character
    f8 = Canvas(8 * len(FONT_CHARS), 8)
    for i, ch in enumerate(FONT_CHARS):
        if ch != " ":
            f8.bitmap(i * 8, 0, font8_bits(ch), (255, 255, 255, 255))
    at.add("font8", f8)
    f4 = Canvas(4 * len(FONT_CHARS), 6)
    for i, ch in enumerate(FONT_CHARS):
        f4.bitmap(i * 4, 0, tiny_bits(ch), (255, 255, 255, 255))
    at.add("font4", f4)
    for kind in ("metal", "grate", "slab", "sign", "lift", "hover"):
        at.add("deck_" + kind, deck_piece(kind))

    def truss(cv):  # under a catwalk: a box truss, 16 px repeat
        cv.rect(0, 0, 16, 1, M3)
        cv.rect(0, 9, 16, 10, M2)
        for k in range(8):
            cv.put(k, 1 + k, M2)
            cv.put(15 - k, 1 + k, M2)
        cv.rect(0, 1, 1, 9, M1)
        cv.rect(8, 1, 9, 9, M1)
    at.add("truss", tile(16, 10, truss))

    def rail(cv):  # a railing above a deck, 16 px repeat
        cv.rect(0, 0, 16, 1, M4)
        cv.rect(0, 4, 16, 5, M2)
        for x in (0, 8):
            cv.rect(x, 0, x + 1, 9, M3)
    at.add("rail", tile(16, 9, rail))

    def mast(cv):  # a lattice mast, repeats down
        cv.rect(0, 0, 1, 16, M3)
        cv.rect(9, 0, 10, 16, M2)
        for k in range(8):
            cv.put(1 + k, k, M1)
            cv.put(8 - k, 8 + k, M1)
        cv.rect(0, 0, 10, 1, M2)
    at.add("mast", tile(10, 16, mast))

    def railv(cv):  # a lift's guide rails, repeat down
        cv.rect(0, 0, 1, 16, M3)
        cv.rect(5, 0, 6, 16, M2)
        cv.rect(0, 7, 6, 8, M1)
        cv.put(2, 3, M4)
    at.add("railv", tile(6, 16, railv))

    def liftcar(cv):  # the lift's cage (its floor is a deck)
        amber = hexc("#ffb347")
        cv.rect(0, 0, 64, 2, M3)
        cv.rect(0, 2, 64, 3, M1)
        for x in (0, 62):
            cv.rect(x, 0, x + 2, 46, M3)
        for x in range(8, 58, 8):
            cv.rect(x, 3, x + 1, 46, hexc("#2a2244", 170))
        for k in range(0, 42, 2):  # a faint mesh on the back
            cv.put(2 + k, 4 + k, hexc("#2a2244", 120))
            cv.put(61 - k, 4 + k, hexc("#2a2244", 120))
        cv.rect(29, 0, 35, 2, M4)  # the pulley block
        for x in (3, 59):
            cv.rect(x, 3, x + 2, 5, amber)
    at.add("liftcar", tile(64, 46, liftcar))

    def thruster(f):
        def fn(cv):
            cv.rect(2, 0, 10, 3, M3)
            cv.rect(3, 3, 9, 4, M2)
            flame = [hexc("#ffffff"), hexc("#ff8fe0"), hexc("#ff2fd6")]
            for k in range(4 if f == 0 else 3):
                w = 3 - k * 0.6
                cv.rect(int(6 - w), 4 + k, int(6 + w), 5 + k, flame[min(2, k)])
        return fn
    for f in range(2):
        at.add("thruster%d" % f, tile(12, 8, thruster(f)))

    def vent(cv):  # an updraft vent: a grate in the floor, glowing from below
        cv.rect(0, 0, 48, 8, M1)
        cv.rect(0, 0, 48, 1, M4)
        cv.rect(2, 2, 46, 7, hexc("#0a3a44"))
        for x in range(3, 46, 3):
            cv.rect(x, 2, x + 1, 7, M2)
        cv.rect(2, 2, 46, 3, hexc("#9ffcff"))
        cv.rect(0, 7, 48, 8, M0)
    at.add("vent", tile(48, 8, vent))

    def chevron(cv):  # the UP arrows on a vent's sign
        for k in range(5):
            cv.put(4 - k, 4 + k, NEON["cyan"])
            cv.put(4 + k, 4 + k, NEON["cyan"])
            cv.put(4 - k, 0 + k + 1, scale(NEON["cyan"], 0.6))
            cv.put(4 + k, 0 + k + 1, scale(NEON["cyan"], 0.6))
    at.add("chevron", tile(9, 9, chevron))

    # facade tiles for the world's buildings (windows dark: city.js lights some)
    def facade(kind):
        def fn(cv):
            body = {"a": hexc("#191329"), "b": hexc("#16112a"), "c": hexc("#1b1226")}[kind]
            cv.rect(0, 0, 32, 32, body)
            if kind == "a":  # a window grid in deep frames
                for wy in range(2, 32, 8):
                    for wx in range(2, 32, 8):
                        cv.rect(wx, wy, wx + 5, wy + 5, lift(body, -6))
                        cv.rect(wx, wy, wx + 5, wy + 1, lift(body, 14))
                        cv.rect(wx + 2, wy, wx + 3, wy + 5, lift(body, 6))
                cv.rect(0, 30, 32, 31, lift(body, 10))
            elif kind == "b":  # office bands
                for wy in range(3, 32, 8):
                    cv.rect(0, wy, 32, wy + 4, lift(body, -5))
                    cv.rect(0, wy, 32, wy + 1, lift(body, 12))
                    for wx in range(0, 32, 6):
                        cv.rect(wx, wy, wx + 1, wy + 4, lift(body, 8))
            else:  # brick with small windows and a pipe
                for by in range(0, 32, 3):
                    for bx in range((by // 3) % 2 * 3, 32, 6):
                        cv.put(bx, by, lift(body, 7))
                for wy in (4, 20):
                    for wx in (4, 18):
                        cv.rect(wx, wy, wx + 4, wy + 7, lift(body, -7))
                        cv.rect(wx - 1, wy + 7, wx + 5, wy + 8, lift(body, 16))
                cv.rect(28, 0, 30, 32, lift(body, 12))
                cv.rect(29, 0, 30, 32, lift(body, 22))
        return fn
    for kind in "abc":
        at.add("facade_" + kind, tile(32, 32, facade(kind)))

    def ac(cv):
        cv.rect(0, 1, 14, 10, M2)
        cv.rect(0, 1, 14, 2, M4)
        for y in (4, 6, 8):
            cv.rect(1, y, 8, y + 1, M0)
        for yy in range(-2, 3):
            hw = int(math.sqrt(max(0, 6 - yy * yy)))
            cv.rect(11 - hw, 5 + yy, 11 + hw, 6 + yy, M1)
        cv.put(11, 5, M4)
    at.add("ac", tile(14, 10, ac))

    def tank(cv):
        t = hexc("#2e2650")
        for x in (2, 13):
            cv.rect(x, 14, x + 1, 20, M3)
        cv.rect(0, 3, 16, 14, t)
        cv.rect(0, 3, 1, 14, lift(t, 20))
        for y in (6, 10):
            cv.rect(0, y, 16, y + 1, lift(t, -10))
        cv.rect(1, 2, 15, 3, t)
        cv.rect(4, 0, 12, 2, t)
    at.add("tank", tile(16, 20, tank))

    def dish(cv):
        for k in range(9):
            cv.put(k + 1, 6 - int(4 * math.sin(k / 8 * math.pi)), M4)
            cv.rect(k + 1, 7 - int(3 * math.sin(k / 8 * math.pi)), k + 2, 7, M2)
        cv.rect(5, 6, 6, 10, M3)
        cv.rect(3, 9, 9, 10, M2)
        cv.put(5, 2, NEON["red"])
    at.add("dish", tile(12, 10, dish))

    def antenna(cv):
        cv.rect(3, 4, 4, 34, M3)
        for y in range(8, 32, 6):
            cv.rect(1, y, 6, y + 1, M2)
        cv.rect(2, 1, 5, 4, NEON["red"])
    at.add("antenna", tile(7, 34, antenna))

    # flying traffic (facing right; the game mirrors them)
    def car(body, shade, extra):
        def fn(cv):
            cv.rect(4, 4, 28, 9, body)  # hull
            cv.rect(2, 6, 31, 9, body)
            cv.rect(8, 1, 22, 4, shade)  # cabin
            cv.rect(10, 2, 20, 4, hexc("#3a6a9a"))  # glass
            cv.rect(15, 2, 16, 4, shade)
            cv.rect(2, 9, 31, 10, shade)
            cv.rect(6, 10, 12, 12, M2)  # thrusters
            cv.rect(20, 10, 26, 12, M2)
            cv.rect(30, 6, 32, 8, hexc("#e9fdff"))  # headlight
            cv.rect(1, 6, 3, 8, NEON["red"])  # tail light
            extra(cv)
        return fn
    at.add("car_taxi", tile(32, 12, car(hexc("#ffcf3a"), hexc("#b8861e"), lambda cv: cv.rect(12, 6, 20, 7, hexc("#1a1206")))))
    for f in range(2):
        def bar(cv, f=f):
            cv.rect(4, 6, 28, 7, hexc("#e9e6ff"))  # the stripe
            cv.rect(11, 0, 15, 1, NEON["red"] if f == 0 else hexc("#3a1020"))
            cv.rect(15, 0, 19, 1, NEON["blue"] if f == 1 else hexc("#10183a"))
        at.add("car_police%d" % f, tile(32, 12, car(hexc("#1c1c3e"), hexc("#10102a"), bar)))

    def hauler(cv):
        box = hexc("#b8501e")
        cv.rect(2, 2, 40, 14, box)  # the container
        cv.rect(2, 2, 40, 3, lift(box, 30))
        for x in range(6, 40, 5):
            cv.rect(x, 3, x + 1, 14, lift(box, -30))
        cv.bitmap(8, 6, tiny_bits("GOLDHORN"), hexc("#ffcf4d"))
        cv.rect(40, 5, 54, 14, hexc("#2a2244"))  # the cab
        cv.rect(46, 6, 53, 9, hexc("#3a6a9a"))
        cv.rect(53, 9, 56, 11, hexc("#e9fdff"))
        cv.rect(0, 12, 3, 14, NEON["red"])
        cv.rect(4, 14, 54, 15, M1)
        for x in (8, 22, 36, 48):
            cv.rect(x, 15, x + 5, 17, M2)
    at.add("car_hauler", tile(56, 17, hauler))
    return at


# --------------------------------------------------------------- preview ---
def composite(layers, cam_x, cam_y, scale_px=1):
    """What the game shows (960x540 source pixels) at a camera position.
    layers: [(Canvas, factor, anchor)] with anchor = layer height - 1080 / 2."""
    out = np.zeros((540, 960, 4), np.float32)
    out[:, :, 3] = 255
    for cv, f, anchor in layers:
        dx = int(round(cam_x * f / 2))
        dy = int(round(anchor - (-cam_y) * f / 2))  # source row at the top of the screen
        for sy in range(540):
            y = sy + dy
            if not (0 <= y < cv.h):
                continue
            xs = (np.arange(960) + dx) % cv.w
            src = cv.a[y, xs]
            a = src[:, 3:4] / 255.0
            out[sy, :, :3] = src[:, :3] * a + out[sy, :, :3] * (1 - a)
    im = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGBA")
    return im.resize((960 * scale_px, 540 * scale_px), Image.NEAREST) if scale_px != 1 else im


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview")
    ap.add_argument("--only", default="")
    args = ap.parse_args()
    far, far_anim = make_far()
    towers, towers_anim = make_towers()
    canyon, canyon_anim = make_canyon()
    far.image().save(os.path.join(IMG_DIR, "city-far.png"), optimize=True)
    towers.image().save(os.path.join(IMG_DIR, "city-towers.png"), optimize=True)
    canyon.image().save(os.path.join(IMG_DIR, "city-canyon.png"), optimize=True)
    props = make_props()
    props.image().save(os.path.join(IMG_DIR, "city-props.png"), optimize=True)
    data = {
        "props": dict(rects=props.rects, chars=FONT_CHARS),
        "far": dict(w=far.w, h=far.h, **far_anim.data()),
        "towers": dict(w=towers.w, h=towers.h, **towers_anim.data()),
        "canyon": dict(w=canyon.w, h=canyon.h, **canyon_anim.data()),
    }
    with open(os.path.join(ROOT, "js", "cityart.js"), "w") as f:
        f.write('"use strict";\n')
        f.write("// Generated by tools/art_city.py (do not edit): where the animated bits\n")
        f.write("// sit in the city layers, in source pixels of img/city-*.png.\n")
        f.write("const CITY_ART = " + json.dumps(data, separators=(",", ":")) + ";\n")
    if args.preview:
        layers = [(far, 0.1, (far.h * 2 - 1080) // 2), (towers, 0.3, (towers.h * 2 - 1080) // 2), (canyon, 0.6, (canyon.h * 2 - 1080) // 2)]
        views = [composite(layers, cx, cy) for cx, cy in ((0, 0), (1600, -500), (3200, -1000))]
        sheet = Image.new("RGBA", (960, 540 * 3))
        for i, v in enumerate(views):
            sheet.paste(v, (0, 540 * i))
        sheet.save(args.preview)


if __name__ == "__main__":
    main()
