#!/usr/bin/env python3
"""
The website icon for Cyberpunk 2D77: a neon "2D / 77" monogram (cyan "2D"
over magenta "77") on a dark rounded tile, as pixel art. Each small size is
drawn at its own pixel size (no blurry downscaling); the big ones are an
integer upscale of a 60 or 64 px drawing. Deterministic: re-running writes
byte-identical files.

Usage:
    python3 tools/art_favicon.py                  # writes the files into img/
    python3 tools/art_favicon.py --preview x.png  # also a contact sheet

Files (all in img/, linked from index.html; the desktop app serves img/):
    favicon.ico           16, 32 and 48 px
    favicon-32.png        32x32
    apple-touch-icon.png  180x180, opaque (iOS rounds the corners itself)
    icon-192.png          192x192   (web manifest)
    icon-512.png          512x512   (web manifest)
    site.webmanifest      name, colours, icons (paths relative to img/)
"""
import argparse
import json
import os

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG_DIR = os.path.join(ROOT, "img")

BG_TOP = (26, 11, 46)  # #1a0b2e
BG_BOTTOM = (11, 4, 22)  # #0b0416, the page's theme colour
CYAN, CYAN_HI, CYAN_LO = (25, 245, 255), (181, 252, 255), (14, 159, 198)
PINK, PINK_HI, PINK_LO = (255, 47, 214), (255, 166, 240), (168, 24, 156)
BORDER = (255, 47, 214)
DEPTH_CYAN, DEPTH_PINK = (11, 85, 120), (90, 14, 94)
GLOW_CYAN = (25, 245, 255)
GLOW_PINK = (255, 47, 214)

# 6 x 7 glyphs with 2 px strokes, segment-display style: bold enough to read
# at 16 px
GLYPHS = {
    "2": ["#####.",
          "....##",
          "....##",
          ".####.",
          "##....",
          "##....",
          "######"],
    "D": ["#####.",
          "##..##",
          "##..##",
          "##..##",
          "##..##",
          "##..##",
          "#####."],
    "7": ["######",
          "....##",
          "....##",
          "....##",
          "....##",
          "....##",
          "....##"],
}


def mix(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def tile(size, radius, border):
    """The dark tile: a stepped vertical gradient, rounded corners (radius in
    px, 0 = square and opaque), an optional neon border."""
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    px = im.load()
    r = radius

    def inside(x, y):
        cx = min(max(x + 0.5, r), size - r)
        cy = min(max(y + 0.5, r), size - r)
        return (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r if r else True

    steps = max(2, size // 8)
    for y in range(size):
        t = min(steps - 1, y * steps // size) / (steps - 1)
        for x in range(size):
            if inside(x, y):
                px[x, y] = mix(BG_TOP, BG_BOTTOM, t) + (255,)
    if border:
        n4 = ((1, 0), (-1, 0), (0, 1), (0, -1))
        edge = [(x, y) for y in range(size) for x in range(size)
                if px[x, y][3] and any(not (0 <= x + dx < size and 0 <= y + dy < size) or not inside(x + dx, y + dy) for dx, dy in n4)]
        for (x, y) in edge:
            px[x, y] = BORDER + (255,)
        for (x, y) in edge:  # a thicker border fades inwards
            for dx, dy in n4:
                for k in range(1, border):
                    nx, ny = x + dx * k, y + dy * k
                    if 0 <= nx < size and 0 <= ny < size and px[nx, ny][3] and px[nx, ny][:3] != BORDER:
                        px[nx, ny] = mix(BORDER, BG_TOP, 0.45) + (255,)
    return im


def glyph_pts(ch, s):
    pts = set()
    for y, row in enumerate(GLYPHS[ch]):
        for x, c in enumerate(row):
            if c == "#":
                for dy in range(s):
                    for dx in range(s):
                        pts.add((x * s + dx, y * s + dy))
    return pts


def draw_word(im, text, x0, y0, s, gap, col, hi, depth):
    """Two glyphs side by side at scale s. From 32 px up they get a dark
    extrusion (down-right) and, from 48 px, a lit top edge."""
    px = im.load()
    x = x0
    for ch in text:
        pts = glyph_pts(ch, s)
        if s >= 2:
            for (gx, gy) in pts:
                for k in range(1, max(1, s // 2) + 1):
                    if (gx + k, gy + k) not in pts:
                        px[x + gx + k, y0 + gy + k] = depth + (255,)
        for (gx, gy) in pts:
            lit = s >= 3 and (gx, gy - 1) not in pts
            px[x + gx, y0 + gy] = (hi if lit else col) + (255,)
        x += 6 * s + gap


def glow(im, rad, strength):
    """A soft pixel halo around the glyphs (in their own colours), only on
    the dark tile."""
    src = im.copy().load()
    px = im.load()
    w, h = im.size
    lit = [(x, y, src[x, y][:3]) for y in range(h) for x in range(w)
           if src[x, y][:3] in (CYAN, CYAN_HI, CYAN_LO, PINK, PINK_HI, PINK_LO)]
    best = {}
    for (x, y, c) in lit:
        for dy in range(-rad, rad + 1):
            for dx in range(-rad, rad + 1):
                d = (dx * dx + dy * dy) ** 0.5
                if 0 < d <= rad:
                    k = (x + dx, y + dy)
                    if d < best.get(k, (99, None))[0]:
                        best[k] = (d, GLOW_CYAN if c in (CYAN, CYAN_HI, CYAN_LO) else GLOW_PINK)
    for (x, y), (d, c) in best.items():
        if 0 <= x < w and 0 <= y < h and src[x, y][3] and src[x, y][:3] not in (CYAN, CYAN_HI, CYAN_LO, PINK, PINK_HI, PINK_LO, BORDER):
            t = strength * (1 - (d - 1) / rad)
            px[x, y] = mix(src[x, y][:3], c, max(0.0, t)) + (255,)


def emblem(size, s, radius, border, gaps, halo=(0, 0.0)):
    """The monogram: "2D" over "77", glyphs at scale s, centred; gaps =
    (between the glyphs, between the rows)."""
    im = tile(size, radius, border)
    gx, gy = gaps
    w = 12 * s + gx
    h = 14 * s + gy
    x0 = (size - w + 1) // 2
    y0 = (size - h + 1) // 2  # a spare pixel goes on top: the 7s are open at the bottom
    draw_word(im, "2D", x0, y0, s, gx, CYAN, CYAN_HI, DEPTH_CYAN)
    draw_word(im, "77", x0, y0 + 7 * s + gy, s, gx, PINK, PINK_HI, DEPTH_PINK)
    if halo[0]:
        glow(im, *halo)
    return im


def up(im, k):
    return im.resize((im.width * k, im.height * k), Image.NEAREST)


def build():
    ico16 = emblem(16, 1, 2, 0, (2, 1))
    ico32 = emblem(32, 2, 4, 0, (2, 1))
    ico48 = emblem(48, 3, 6, 0, (3, 2), halo=(2, 0.3))
    big60 = emblem(60, 3, 0, 0, (3, 3), halo=(3, 0.35))  # apple-touch: opaque and square
    big64 = emblem(64, 3, 10, 2, (3, 3), halo=(3, 0.35))
    return {
        "ico": (ico48, [ico16, ico32]),
        "favicon-32.png": ico32,
        "apple-touch-icon.png": up(big60, 3),
        "icon-192.png": up(big64, 3),
        "icon-512.png": up(big64, 8),
    }


MANIFEST = {
    "name": "Cyberpunk 2D77",
    "short_name": "Cyberpunk 2D77",
    "description": "A neon side-scrolling action game: survive the streets, level up and take down the Demon Goat.",
    "start_url": "../",
    "scope": "../",
    "display": "fullscreen",
    "background_color": "#0b0416",
    "theme_color": "#0b0416",
    "icons": [
        {"src": "icon-192.png", "sizes": "192x192", "type": "image/png"},
        {"src": "icon-512.png", "sizes": "512x512", "type": "image/png"},
    ],
}


def preview(files, path):
    """Each icon at 1x next to a 4x zoom of the small ones, on light and dark."""
    ico48, (ico16, ico32) = files["ico"]
    smalls = [ico16, ico32, ico48]
    out = Image.new("RGBA", (16 * 4 + 32 * 4 + 48 * 4 + 512 + 70, 560), (40, 40, 48, 255))
    x = 10
    for im in smalls:
        out.alpha_composite(up(im, 4), (x, 10))
        out.alpha_composite(im, (x, 10 + im.height * 4 + 10))
        light = Image.new("RGBA", (im.width + 8, im.height + 8), (236, 236, 240, 255))
        light.alpha_composite(im, (4, 4))
        out.alpha_composite(light, (x, 10 + im.height * 5 + 20))
        x += im.width * 4 + 20
    out.alpha_composite(files["apple-touch-icon.png"], (10, 300))
    out.alpha_composite(files["icon-192.png"], (200, 300))
    out.alpha_composite(files["icon-512.png"].resize((256, 256), Image.NEAREST), (x - 10, 10))
    out.save(path)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=IMG_DIR)
    ap.add_argument("--preview")
    args = ap.parse_args()
    files = build()
    ico48, extra = files["ico"]
    ico48.save(os.path.join(args.out, "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)], append_images=extra)
    print("wrote favicon.ico          16, 32, 48")
    for name, im in files.items():
        if name == "ico":
            continue
        im.save(os.path.join(args.out, name), optimize=True)
        print(f"wrote {name:20s} {im.width}x{im.height}")
    with open(os.path.join(args.out, "site.webmanifest"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(MANIFEST, f, indent=2)
        f.write("\n")
    print("wrote site.webmanifest")
    if args.preview:
        preview(files, args.preview)


if __name__ == "__main__":
    main()
