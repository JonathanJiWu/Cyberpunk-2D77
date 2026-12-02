#!/usr/bin/env python3
"""
Skill card art for Cyberpunk 2D77 (v3.3): one picture per skill, showing what
the skill IS, built from PC parts (a bow with GPU-shroud limbs and fan cams,
NVMe-drive missiles, a tower-cooler heat sink...). Drawn in the style of
make_sprites.py with its palette and shape helpers (imported, not edited).
No randomness: re-running writes a byte-identical PNG.

Usage:
    python3 tools/art_cards.py                  # writes img/cards.png
    python3 tools/art_cards.py --preview x.png  # also a 3x contact sheet

Sheet: cards.png, 21 cells of 112x56 in one row (2:1, light from the top
left, 1px dark outline, glows are translucent, the first and last column of
each cell left empty). The level-up shows a cell at about 2x on a 1280x720
screen and 3x at 1920x1080 (style.css .hw-art); the skill icon badge covers
the bottom-right corner, so nothing important goes there. Cells (CARD_ART in
js/database.js maps skills to them):
     0 Cyber Bow       PAINE's primary: compound bow, GPU-shroud limbs, fan cams
     1 Flame On        PAINE's special: a flame wave pouring out of a chip's heat pipes
     2 Twin katanas    TETSU's primary: crossed katanas with circuit-etched glowing blades
     3 Iaido Dash      TETSU's special: a dash streak off an NVMe-drive blade
     4 EMP Blaster     SUDO's primary: a flared scatter emitter on a PSU + capacitor bank
     5 Time Dilation   SUDO's special: a CPU whose die is a clock with slowed hands
     6 Orbit Shards    RAM sticks orbiting a fan hub
     7 Seeker Missiles NVMe drives with fins and exhaust, locking on
     8 Shock Stomp     a PSU-powered boot slamming down a shockwave
     9 Chain Lightning a CPU arcing lightning from foe to foe
    10 Cyber Heart     a heart-shaped PSU with cable arteries and a pulse line
    11 Servo Legs      running servo legs with SSD armour panels
    12 Magnet Coil     a horseshoe magnet wound with a WiFi coil, pulling XP in
    13 Nano Armor      a chest plate made of RAM modules, hex shield
    14 Heat Sink       a tower cooler soaking up heat
    15 Overclock       a CPU with a speedometer pegged in the red
    16 Repair Kit      a med-kit case packed like a PC repair kit, with more RAM
  v3.4 (appended; cells 0-16 stay pixel-identical):
    17 Piledriver      CHROME's primary: a PSU sledgehammer head, its piston ram
                       firing into the street, a magenta shockwave
    18 Mirror Steel    CHROME's special: a mirror-polished CPU heat spreader
                       bouncing an enemy bolt back magenta
    19 Hornet Drones   FLYER's primary: three drones (M.2 bodies striped like
                       hornets, case-fan rotors) firing amber tracers
    20 Shock Stomp     FLYER's special: her skiff slamming down on its burners,
                       the flames splashing out, an amber shockwave
"""
import argparse
import math
import os
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_sprites import (  # noqa: E402
    GLOW,
    IMG_DIR,
    RGBA,
    Grid,
    edge_pts,
    ellipse_pts,
    heart_pts,
    line_pts,
    poly_pts,
    shade_rim,
    stack,
    thick_pts,
)

CW, CH = 112, 56  # one cell
N_CELLS = 21

# Extra colours (added to make_sprites' palette at run time). Solid ramps go
# dark -> light; "~x" are translucent glows (never outlined): lower case is
# the strong inner band, upper case the faint outer one.
EXTRA = {
    "cu0": "#4a1d0c", "cu1": "#8c3f18", "cu2": "#cf7034", "cu3": "#ffb36b",  # copper
    "pg0": "#062016", "pg1": "#0d3f26", "pg2": "#156a3c", "pg3": "#2c9c55",  # PCB green
    "au0": "#6e4a08", "au1": "#b88412", "au2": "#ffd166", "au3": "#fff1b5",  # gold
    "nv0": "#101c52", "nv3": "#8fb6ff",  # NVMe blue (with b / U between)
    "rd0": "#3a0618",  # deepest red
    "sk0": "#14101f",  # near-black body
}
GLOWS = {
    "~c": ("#19f5ff", 150), "~C": ("#19f5ff", 60),
    "~m": ("#ff2fd6", 150), "~M": ("#ff2fd6", 60),
    "~o": ("#ff9b21", 160), "~O": ("#ff9b21", 65),
    "~y": ("#ffe14d", 160), "~Y": ("#ffe14d", 65),
    "~v": ("#9c4dff", 160), "~V": ("#9c4dff", 70),
    "~g": ("#39ff8a", 150), "~G": ("#39ff8a", 60),
    "~r": ("#ff2457", 150), "~R": ("#ff2457", 60),
    "~b": ("#3f7cff", 150), "~B": ("#3f7cff", 60),
    "~w": ("#ffffff", 170), "~W": ("#ffffff", 70),
    "~s": ("#cdc8ef", 120), "~S": ("#cdc8ef", 50),  # smoke
}


def _rgba(spec):
    s, a = (spec if isinstance(spec, tuple) else (spec, 255))
    return (int(s[1:3], 16), int(s[3:5], 16), int(s[5:7], 16), a)


for _k, _v in list(EXTRA.items()) + list(GLOWS.items()):
    RGBA[_k] = _rgba(_v)
GLOW.update(GLOWS)  # glows are never solid: no outline around them


# ------------------------------------------------------------- helpers ---
def rect(x0, y0, x1, y1):
    return {(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)}


def box(g, x0, y0, x1, y1, base, light=None, dark=None):
    """A shaded block: lit top-left rim, dark bottom-right rim."""
    pts = rect(x0, y0, x1, y1)
    shade_rim(g, pts, base, light=light, dark=dark)
    return pts


def disc(cx, cy, r, ry=None):
    return ellipse_pts(cx, cy, r, ry or r)


def ring(cx, cy, r, ry=None, w=1.0):
    ry = ry or r
    return ellipse_pts(cx, cy, r, ry) - ellipse_pts(cx, cy, r - w, ry - w)


def arc(cx, cy, rx, ry, a0, a1, w=1.0):
    """Part of an elliptical ring between angles a0..a1 (degrees, 0 = right,
    90 = down)."""
    out = set()
    for (x, y) in ring(cx, cy, rx, ry, w):
        a = math.degrees(math.atan2((y + 0.5 - cy) / ry, (x + 0.5 - cx) / rx)) % 360
        lo, hi = a0 % 360, a1 % 360
        if (lo <= a <= hi) if lo <= hi else (a >= lo or a <= hi):
            out.add((x, y))
    return out


def seg(a, b, r=0.0):
    pts = line_pts(a[0], a[1], b[0], b[1])
    return thick_pts(pts, r) if r else set(pts)


def poly_line(pts, r=0.0):
    out = set()
    for a, b in zip(pts, pts[1:]):
        out |= seg(a, b, r)
    return out


def curve(p0, c, p1, n=40):
    """Quadratic bezier as a list of points."""
    return [((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * c[0] + t * t * p1[0],
             (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * c[1] + t * t * p1[1])
            for t in (i / n for i in range(n + 1))]


def stamp(g, cx, cy, ang, w, h, tex):
    """Paint a w x h texture rotated by `ang` degrees around its centre
    (cx, cy). tex(u, v) -> palette char or None, u along the length (0..w-1),
    v across it (0..h-1). Returns the painted pixels."""
    a = math.radians(ang)
    ca, sa = math.cos(a), math.sin(a)
    r = math.hypot(w, h) / 2 + 1
    out = set()
    for y in range(int(cy - r) - 1, int(cy + r) + 2):
        for x in range(int(cx - r) - 1, int(cx + r) + 2):
            dx, dy = x + 0.5 - cx, y + 0.5 - cy
            u = dx * ca + dy * sa + w / 2
            v = -dx * sa + dy * ca + h / 2
            if 0 <= u < w and 0 <= v < h:
                ch = tex(int(u), int(v))
                if ch:
                    g.set(x, y, ch)
                    out.add((x, y))
    return out


def ribbon(g, path, half_w, tex, caps=False):
    """Paint a band along a polyline: half_w(s) is the half width at s (0..1
    along the path), tex(s, d) the colour at s and d (-1..1 across, negative
    on the left of the direction of travel). No round end caps unless asked."""
    segs = list(zip(path, path[1:]))
    lens = [math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in segs]
    total = sum(lens) or 1.0
    starts = [sum(lens[:i]) for i in range(len(lens))]
    wmax = max(half_w(i / 20) for i in range(21)) + 1
    xs = [p[0] for p in path]
    ys = [p[1] for p in path]
    out = set()
    for y in range(int(min(ys) - wmax) - 1, int(max(ys) + wmax) + 2):
        for x in range(int(min(xs) - wmax) - 1, int(max(xs) + wmax) + 2):
            px, py = x + 0.5, y + 0.5
            best = None
            for i, ((ax, ay), (bx, by)) in enumerate(segs):
                dx, dy = bx - ax, by - ay
                l2 = dx * dx + dy * dy or 1e-9
                t_raw = ((px - ax) * dx + (py - ay) * dy) / l2
                t = max(0.0, min(1.0, t_raw))
                qx, qy = ax + t * dx, ay + t * dy
                d2 = (px - qx) ** 2 + (py - qy) ** 2
                if best is None or d2 < best[0]:
                    side = 1 if (dx * (py - ay) - dy * (px - ax)) > 0 else -1
                    best = (d2, i, t, t_raw, side)
            d2, i, t, t_raw, side = best
            if not caps and ((i == 0 and t_raw < 0) or (i == len(segs) - 1 and t_raw > 1)):
                continue
            s = (starts[i] + t * lens[i]) / total
            w = half_w(s)
            d = math.sqrt(d2)
            if w > 0 and d <= w:
                ch = tex(s, side * d / w)
                if ch:
                    g.set(x, y, ch)
                    out.add((x, y))
    return out


def field(g, fn, ramp, levels, only_empty=False, box_=(0, 0, CW - 1, CH - 1)):
    """Contour a scalar field: pixels with fn(x, y) >= levels[k] get ramp[k]
    (levels rising, ramp from the outer colour to the core)."""
    out = set()
    x0, y0, x1, y1 = box_
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            v = fn(x + 0.5, y + 0.5)
            k = -1
            for i, lv in enumerate(levels):
                if v >= lv:
                    k = i
            if k >= 0 and (not only_empty or g.get(x, y) == "."):
                g.set(x, y, ramp[k])
                out.add((x, y))
    return out


def glow(g, sources, bands, only=None):
    """A stepped halo on the empty pixels near `sources` (palette chars):
    bands = [(radius, char), ...] from the inside out."""
    src = [(x, y) for y in range(g.h) for x in range(g.w) if g.px[y][x] in sources]
    if only is not None:
        src = [p for p in src if p in only]
    rmax = max(r for r, _ in bands)
    ri = int(math.ceil(rmax))
    best = {}
    for (sx, sy) in src:
        for dy in range(-ri, ri + 1):
            for dx in range(-ri, ri + 1):
                d = math.hypot(dx, dy)
                if d <= rmax:
                    p = (sx + dx, sy + dy)
                    if d < best.get(p, 99):
                        best[p] = d
    for (x, y), d in best.items():
        if g.get(x, y) != "." or not g.inb(x, y):
            continue
        for r, ch in bands:
            if d <= r:
                g.set(x, y, ch)
                break


def over(g, pts, ch):
    """Paint only on empty or glow pixels (effects behind the solid art)."""
    for (x, y) in pts:
        if g.get(x, y) == "." or g.get(x, y) in GLOWS:
            g.set(x, y, ch)


def fan(g, cx, cy, r, frame="2", rim="3", dark="P", blade="3", hub="C", blades=7, phase=0.0, rgb=None):
    """A PC fan seen from the front: frame ring, swept blades, glowing hub.
    rgb: palette chars for an RGB ring, cycled around the frame."""
    outer = disc(cx, cy, r)
    shade_rim(g, outer, frame, light=rim, dark="1")
    inner = disc(cx, cy, r - 1.3)
    g.fill(inner, dark)
    if r >= 4.5:
        for k in range(blades):
            a0 = phase + k * 2 * math.pi / blades
            s = r * 0.3
            while s < r - 1.3:
                a = a0 + 1.1 * s / r
                g.set(int(math.floor(cx + s * math.cos(a))), int(math.floor(cy + s * math.sin(a))), blade)
                s += 0.4
    else:
        g.set(int(cx) - 1, int(cy) - 1, blade)
        g.set(int(cx), int(cy) + 1 if r > 3 else int(cy), blade)
    if rgb:
        ring_pts = edge_pts(outer, ((1, 0), (-1, 0), (0, 1), (0, -1)))
        for (x, y) in ring_pts:
            a = (math.atan2(y + 0.5 - cy, x + 0.5 - cx) + math.pi) / (2 * math.pi)
            g.set(x, y, rgb[int(a * len(rgb)) % len(rgb)])
    hr = max(1.0, r * 0.28)
    g.fill(disc(cx, cy, hr), hub)
    g.set(int(math.floor(cx - hr * 0.5)), int(math.floor(cy - hr * 0.5)), "W" if r >= 4 else hub)
    return outer


def ram_tex(w, h, spreader=("M", "V", "C"), pcb=("pg1", "pg2", "pg3"), chips=True):
    """A RAM stick lying along u: RGB heat-spreader top, green PCB, black
    chips and gold contacts along the bottom edge (with the key notch)."""
    def tex(u, v):
        if v == 0:
            t = u / max(1, w - 1)
            return spreader[min(len(spreader) - 1, int(t * len(spreader)))]
        if v == 1 and h >= 6:
            return "5" if u % 4 else "4"
        if v >= h - 2:
            if abs(u - w * 0.4) < 1:
                return None  # key notch
            return ("au2" if u % 2 else "au1") if v == h - 2 else "au1"
        if chips and v >= 2 and v <= h - 3 and h >= 6:
            cell = (u - 1) % 5
            if 1 <= u <= w - 2 and cell < 4:
                return "sk0" if v > 2 else "1"
        return pcb[1] if (u + v) % 7 else pcb[2]
    return tex


def nvme_tex(w, h, label=True, connector=True, point=False):
    """An M.2 NVMe drive along u: gold connector at u=0 (with the key
    notch), blue PCB, controller + NAND chips, a pink label stripe."""
    def tex(u, v):
        if point and u > w - h and (v < (u - (w - h)) * 0.5 or v > h - 1 - (u - (w - h)) * 0.5):
            return None
        if connector and u < 3:
            if v == h // 2 and u < 2:
                return None
            return "au2" if v % 2 == 0 else "au1"
        if v == 0:
            return "nv3"
        if v == h - 1:
            return "nv0"
        if label and v == h // 2 and 5 <= u < w - 4:
            return "M" if u % 6 else "N"
        if 4 <= u <= 8 and 1 <= v <= h - 2:
            return "sk0" if v > 1 else "1"
        if 11 <= u < w - 5 and 1 <= v <= h - 2 and (u - 11) % 9 < 7:
            return "1" if v == 1 else "sk0"
        return "U" if v == 1 else "b"
    return tex


def speed_lines(g, rows, ch_hot="W", ch_cold="B", only_empty=True):
    """Horizontal motion streaks: rows = [(y, x0, x1), ...], hot at x1."""
    for (y, x0, x1) in rows:
        for x in range(x0, x1 + 1):
            t = (x - x0) / max(1, x1 - x0)
            ch = ch_hot if t > 0.66 else ch_cold
            if not only_empty or g.get(x, y) == ".":
                g.set(x, y, ch)


def bolt(a, b, jag, n, seed):
    """A jagged lightning polyline from a to b (deterministic zig-zag)."""
    pts = [a]
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dy) or 1
    nx, ny = -dy / L, dx / L
    for i in range(1, n):
        t = i / n
        k = ((i * 7 + seed * 13) % 11) / 10.0 - 0.5
        off = jag * k * (1 if i % 2 else -1)
        pts.append((a[0] + dx * t + nx * off, a[1] + dy * t + ny * off))
    pts.append(b)
    return pts


def sparkle(g, x, y, ch="W", arm="B", size=2):
    g.set(x, y, ch)
    for k in range(1, size + 1):
        c = arm if k > 1 or size == 1 else ch
        for (dx, dy) in ((k, 0), (-k, 0), (0, k), (0, -k)):
            if g.get(x + dx, y + dy) == "." or g.get(x + dx, y + dy) in GLOWS:
                g.set(x + dx, y + dy, c if k < size else arm)


def layer():
    return Grid(CW, CH)


# ============================================================ IC skills ===
def cyber_bow():
    """PAINE: a compound bow at full draw. Its limbs are GPU shrouds (an RGB
    strip down the front, vent slits), the cams are little fans, the grip
    has PCIe contacts, and the arrow is a neon broadhead."""
    bow = layer()
    path = curve((39, 50), (65, 28), (39, 6), 64)  # the ")" of the bow, bottom to top

    def limb_w(s):
        return 3.7 - 1.5 * abs(s - 0.5) * 2

    def limb_tex(s, d):
        m = abs(s - 0.5) * 2  # 0 at the grip, 1 at the tips
        if m < 0.2:  # the riser: grip wrap, RGB front, PCIe contacts at the back
            if d > 0.5:
                return "M"
            if d < -0.45:
                return "au2" if int(s * 64) % 2 else "au1"
            return "1" if int(s * 64) % 3 else "sk0"
        if d > 0.5:
            return ("M", "V", "C")[min(2, int((m - 0.2) / 0.8 * 3))]  # RGB strip
        if d < -0.55:
            return "1"
        if abs(d) < 0.3 and int(s * 64) % 4 == 0:
            return "P"  # vent slits
        return "3" if d > 0 else "2"
    ribbon(bow, path, limb_w, limb_tex)
    cams = layer()
    for cy in (6.5, 49.5):
        fan(cams, 37.5, cy, 5.6, frame="1", rim="2", blade="4", hub="C", blades=5, rgb=["M", "V", "C", "C", "V", "M"])
    # the string, drawn back to the nock in a V, and the buss cable
    strings = layer()
    nock = (16, 28)
    strings.fill(poly_line([(34, 9), nock, (34, 47)]), "N")
    strings.vline(42, 13, 43, "m")
    strings.hline(43, 47, 35, "3")  # cable guard
    # the arrow: chrome shaft, magenta fletching, red broadhead
    arrow = layer()
    arrow.hline(13, 94, 27, "E")
    arrow.hline(13, 94, 28, "H")
    for k in range(3):
        x = 15 + k * 3
        arrow.fill(poly_pts([(x, 27), (x + 4, 27), (x + 1, 22), (x - 1, 22)]), "M" if k % 2 == 0 else "m")
        arrow.fill(poly_pts([(x, 29), (x + 4, 29), (x + 1, 34), (x - 1, 34)]), "m" if k % 2 == 0 else "n")
    arrow.fill(poly_pts([(93, 21), (107, 28), (93, 35), (96, 28)]), "R")
    arrow.fill(poly_pts([(95, 24), (104, 28), (96, 27)]), "p")
    arrow.hline(97, 103, 28, "r")
    arrow.rect(91, 26, 93, 29, "au2")
    g = stack(CW, CH, bow, cams, arrow)
    for (x, y) in strings.solid_pts():
        if g.get(x, y) in (".", "K"):
            g.set(x, y, strings.get(x, y))
    # charge: the broadhead glows, sparks gather at the tip
    glow(g, {"R", "p"}, [(1.5, "~m"), (3.2, "~M")])
    glow(g, {"N"}, [(1.2, "~M")])
    for (x, y) in ((108, 23), (105, 34), (100, 19), (110, 29)):
        sparkle(g, x, y, "N", "~m", 1)
    return g


def flame_on():
    """PAINE: a neural chip venting a flame wave through its copper heat
    pipes: the wave pours out to the right and rolls up."""
    chip = layer()
    box(chip, 4, 28, 27, 51, "w", light="v", dark="P")
    for k in range(6, 27, 3):
        chip.set(k, 27, "au2")
        chip.set(k, 52, "au2")
        chip.set(3, k + 22 if k + 22 < 52 else 51, "au2")
    hexc = poly_pts([(15.5 + 7 * math.cos(math.radians(-90 + 60 * k)), 39.5 + 7 * math.sin(math.radians(-90 + 60 * k))) for k in range(6)])
    shade_rim(chip, hexc, "O", light="Y", dark="o")
    chip.fill(disc(15.5, 39.5, 3.2), "Y")
    chip.fill(disc(15.5, 39.5, 1.8), "y")
    for (a, b) in (((15, 39), (6, 31)), ((15, 39), (6, 48)), ((15, 39), (25, 48))):
        for p in line_pts(*a, *b):
            if chip.get(*p) == "w":
                chip.set(p[0], p[1], "C")
    # three copper heat pipes from the chip into a flared nozzle
    pipes = layer()
    for k, (y0, cx_) in enumerate(((31, 30), (37, 33), (43, 30))):
        pts = poly_line(curve((24, y0 + 4), (cx_, y0), (40, 30 + k * 4)), 1.1)
        shade_rim(pipes, pts, "cu2", light="cu3", dark="cu1")
    nozzle = layer()
    nz = poly_pts([(38, 27), (46, 20), (50, 20), (50, 48), (46, 48), (38, 41)])
    shade_rim(nozzle, nz, "2", light="3", dark="1")
    nozzle.rect(47, 21, 50, 47, "1")
    nozzle.vline(50, 21, 47, "O")
    # the flame wave: hot blobs streaming out of the nozzle, rising and
    # spreading as they go, plus tongues licking up off the crest; their
    # summed heat is contoured into flame bands
    blobs = []
    for i in range(24):
        t = i / 23
        x = 53 + t * 50
        y = 33 - 3 * t - 10 * t * t + 2.0 * math.sin(i * 1.7)
        blobs.append((x, y, 4.0 + 8.5 * t, 4.0 + 6.0 * t, 1.0 - 0.5 * t))
    for i in range(8):
        t = 0.12 + i * 0.105
        x = 53 + t * 50 + 1.5 * math.sin(i * 2.3)
        y = 33 - 3 * t - 10 * t * t - (5.5 + 7 * t) - 2.0 * (i % 3)
        blobs.append((x, y, 1.6 + 1.6 * t, 4.0 + 3.0 * t, 0.65))  # tall and thin

    def heat(x, y):
        v = 0.0
        for (bx, by, rx, ry, w) in blobs:
            d2 = ((x - bx) / rx) ** 2 + ((y - by) / ry) ** 2
            if d2 < 6:
                v += w * math.exp(-d2)
        return v

    flame = layer()
    field(flame, heat, ["rd0", "r", "R", "O", "a", "Y", "y"], [0.28, 0.45, 0.7, 1.05, 1.5, 2.0, 2.7])
    flame.rect(51, 25, 53, 43, "y")
    g = stack(CW, CH, flame, pipes, nozzle, chip)
    glow(g, {"Y", "y", "a", "O"}, [(1.5, "~o"), (3.5, "~O")])
    for (x, y, c) in ((92, 4, "Y"), (99, 9, "O"), (106, 3, "a"), (84, 2, "O"), (109, 13, "Y"), (75, 5, "a")):
        g.set(x, y, c)  # embers
    return g


def katana_path(hilt, tip, bend):
    """Points from the hilt end of the blade to its tip, bowed by `bend`."""
    mx, my = (hilt[0] + tip[0]) / 2, (hilt[1] + tip[1]) / 2
    dx, dy = tip[0] - hilt[0], tip[1] - hilt[1]
    L = math.hypot(dx, dy)
    c = (mx - dy / L * bend, my + dx / L * bend)
    return curve(hilt, c, tip, 48)


def katana(g, pommel, guard, tip, bend, edge_side):
    """One katana: wrapped grip, gold/fan tsuba, circuit-etched blade with a
    glowing edge on `edge_side` (+1 / -1 across the direction of travel)."""
    # grip (tsuka): dark wrap with blue diamonds
    grip_path = [pommel, guard]

    def grip_tex(s, d):
        k = int(s * 22)
        return "U" if (k + (1 if d > 0 else 0)) % 3 == 0 else ("1" if abs(d) < 0.6 else "P")
    ribbon(g, grip_path, lambda s: 1.9, grip_tex, caps=False)
    g.fill(disc(pommel[0], pommel[1], 1.6), "4")  # kashira (pommel cap)
    # blade
    path = katana_path(guard, tip, bend)

    def width(s):
        return 2.1 if s < 0.88 else 2.1 * max(0.0, (1 - s) / 0.12) ** 0.7

    def blade_tex(s, d):
        e = d * edge_side
        if s < 0.04:
            return "au2" if e > -0.3 else "au1"  # habaki collar
        if e > 0.45:
            return "B" if e > 0.75 else "C"  # glowing edge
        if e < -0.55:
            return "I"  # spine
        k = int(s * 60)
        if abs(e) < 0.2 and k % 7 not in (0, 1):
            return "C" if k % 7 == 3 else "U"  # etched circuit trace
        if abs(e + 0.3) < 0.2 and k % 9 == 4:
            return "B"  # via pad
        return "F" if e < 0 else "E"
    ribbon(g, path, width, blade_tex)
    # tsuba: a small fan-like guard across the blade
    dx, dy = tip[0] - guard[0], tip[1] - guard[1]
    L = math.hypot(dx, dy)
    nx, ny = -dy / L, dx / L
    tp = thick_pts(line_pts(guard[0] - nx * 3.2, guard[1] - ny * 3.2, guard[0] + nx * 3.2, guard[1] + ny * 3.2), 1.0)
    shade_rim(g, tp, "au1", light="au2", dark="au0")
    g.set(int(guard[0]), int(guard[1]), "C")


def twin_katanas():
    """TETSU: two long katanas crossed, their blades etched with glowing
    circuit traces."""
    back = layer()
    katana(back, (95, 50), (80, 42), (5, 9), -2.5, 1)
    front = layer()
    katana(front, (17, 50), (32, 42), (107, 9), 2.5, -1)
    g = stack(CW, CH, back, front)
    glow(g, {"B", "C"}, [(1.3, "~c"), (2.8, "~C")])
    sparkle(g, 56, 25, "W", "~c", 2)  # where the blades cross
    return g


def iaido_dash():
    """TETSU: an NVMe drive forged into a blade (gold connector at the
    guard, chips along the blade), drawn so fast it leaves a dash streak."""
    ang = -11
    a = math.radians(ang)
    ux, uy = math.cos(a), math.sin(a)  # along the blade
    nx, ny = -uy, ux  # across it (towards the edge, below)
    bx, by = 82.0, 28.0  # blade centre
    L, Hh = 48, 10
    blade = layer()

    def drive(u, v):
        # sharpened into a point at the far end, the edge along the bottom
        if u > L - 11 and v < (u - (L - 11)) * 0.9:
            return None
        if v >= Hh - 2:
            return "W" if v == Hh - 1 and u % 4 else "B"
        if u < 3:  # gold connector fingers (with the key notch)
            return None if v == 4 else ("au2" if v % 2 == 0 else "au1")
        if v == 0:
            return "nv3"
        if v == 4 and 5 <= u < L - 8:
            return "M" if u % 6 else "N"  # label stripe
        if 1 <= v <= 6 and ((5 <= u <= 10) or (13 <= u < L - 10 and (u - 13) % 8 < 6)):
            return "sk0" if v > 1 else "2"  # controller + NAND chips
        return "U" if v == 1 else "b"
    stamp(blade, bx, by, ang, L, Hh, drive)
    hilt = layer()
    hx, hy = bx - ux * (L / 2 + 8), by - uy * (L / 2 + 8)
    stamp(hilt, hx, hy, ang, 15, 6, lambda u, v: "U" if (u + v) % 3 == 0 else ("1" if 1 <= v <= 4 else "P"))
    gx, gy = bx - ux * (L / 2 + 0.5), by - uy * (L / 2 + 0.5)
    tsuba = thick_pts(line_pts(gx - nx * 7, gy - ny * 7, gx + nx * 7, gy + ny * 7), 1.0)
    shade_rim(hilt, tsuba, "au1", light="au2", dark="au0")
    g = stack(CW, CH, blade, hilt)

    # the dash streak: a tapered white-hot band and speed lines behind the hilt
    def streak(x, y):
        if x > 54:
            return 0.0
        t = x / 54.0
        axis = 36.0 - 1.5 * t
        w = 0.6 + 5.5 * t ** 1.4
        return max(0.0, 1.0 - abs(y - axis) / w) * (0.25 + 0.75 * t)

    fx = layer()
    field(fx, streak, ["~C", "~c", "B", "W"], [0.05, 0.2, 0.42, 0.62])
    for y in range(CH):
        for x in range(CW):
            if fx.get(x, y) != "." and g.get(x, y) == ".":
                g.set(x, y, fx.get(x, y))
    speed_lines(g, [(23, 12, 44), (28, 3, 38), (43, 8, 44), (47, 22, 48), (18, 28, 50), (51, 30, 52)], "B", "~c")
    # after-images of the blade
    for k, off in enumerate((15, 28)):
        ghost = layer()
        stamp(ghost, bx - off, by + off * 0.19, ang, L, Hh, lambda u, v: "x")
        for (x, y) in ghost.solid_pts():
            if g.get(x, y) == ".":
                g.set(x, y, "~B" if k else "~b")
    # the slash: a thin crescent sweeping past the tip
    for (x, y) in arc(70, 54, 44, 42, 283, 332, 1.2):
        over(g, {(x, y)}, "W")
    glow(g, {"W"}, [(1.2, "~c")])
    return g


def emp_blaster():
    """SUDO: a scatter gun built from a PSU (fan grille, label, switch)
    with a capacitor bank on top, a coil-wound barrel and a flared emitter
    firing a spread of EM pellets."""
    body = layer()
    box(body, 22, 20, 57, 41, "2", light="3", dark="1")
    body.hline(23, 56, 21, "4")
    fan_c = (33.5, 31)
    body.fill(disc(*fan_c, 8.2), "1")
    for r_ in (2.8, 5.0, 7.4):
        body.fill(ring(*fan_c, r_, w=1.0), "3")
    body.hline(26, 41, 31, "3")
    body.vline(33, 23, 39, "3")
    body.fill(disc(*fan_c, 1.6), "G")
    box(body, 45, 24, 54, 29, "Y", light="y", dark="O")  # the label
    body.hline(46, 52, 26, "o")
    body.rect(46, 33, 48, 36, "R")  # power switch
    body.set(46, 33, "p")
    for x in range(44, 56, 2):
        body.vline(x, 38, 40, "1")  # vents
    caps = layer()
    for k, x0 in enumerate((24, 32, 40)):
        box(caps, x0, 9, x0 + 6, 19, "b", light="U", dark="nv0")
        caps.rect(x0, 9, x0 + 6, 10, "5")
        caps.vline(x0 + 5, 11, 18, "4")  # the minus stripe
        caps.set(x0 + 2, 9, "4")
    grip = layer()
    gp = poly_pts([(27, 40), (36, 40), (33, 54), (24, 54)])
    shade_rim(grip, gp, "sk0", light="1", dark="P")
    for y in range(43, 53, 3):
        grip.hline(26, 33, y, "G")
    tg = poly_line([(37, 41), (40, 46), (35, 47)])
    grip.fill(tg, "3")
    cables = layer()
    for k, c in enumerate(("R", "Y", "1")):
        pts = poly_line(curve((22, 26 + k * 4), (10, 30 + k * 5), (3, 46 + k * 3)), 0.8)
        cables.fill(pts, c)
    barrel = layer()
    bp = rect(58, 25, 75, 36)
    shade_rim(barrel, bp, "1", light="2", dark="P")
    for x in range(59, 75, 3):
        for y in range(25, 37):
            if (x + y) % 3 == 0:
                barrel.set(x + (y - 25) // 4, y, "cu2" if y < 30 else "cu1")
    bell = layer()
    bl = poly_pts([(75, 26), (86, 17), (90, 17), (90, 45), (86, 45), (75, 36)])
    shade_rim(bell, bl, "2", light="3", dark="1")
    bell.rect(87, 19, 90, 43, "e")
    bell.rect(88, 21, 90, 41, "C")
    bell.rect(89, 24, 90, 38, "B")
    g = stack(CW, CH, cables, grip, body, caps, barrel, bell)
    # charge arcs between the capacitors
    for (a, b) in (((30, 12), (33, 14)), ((38, 13), (41, 11))):
        for p in poly_line(bolt(a, b, 2, 3, a[0])):
            if g.get(*p) in (".", "K"):
                g.set(p[0], p[1], "G")
    # the blast: a cone of EM pellets with short trails, and two wave fronts
    pellets = [(96, 13, 2.2), (101, 22, 2.6), (104, 31, 2.4), (97, 37, 2.0), (108, 15, 1.6), (93, 27, 1.8), (107, 40, 1.4), (100, 6, 1.4)]
    for (x, y, r_) in pellets:
        ang = math.atan2(y - 31, x - 88)
        for k in range(1, 7):
            tx, ty = x - math.cos(ang) * k * 1.3, y - math.sin(ang) * k * 1.3
            if g.get(int(tx), int(ty)) == ".":
                g.set(int(tx), int(ty), "~c" if k < 4 else "~C")
        g.fill(disc(x, y, r_), "C")
        g.fill(disc(x - 0.4, y - 0.4, r_ * 0.5), "W")
    for (x, y) in arc(84, 31, 15, 19, 300, 60, 1.0):
        over(g, {(x, y)}, "V")
    for (x, y) in arc(84, 31, 24, 27, 310, 50, 1.0):
        over(g, {(x, y)}, "u")
    glow(g, {"C", "W", "V"}, [(1.3, "~v"), (2.6, "~V")])
    return g


def time_dilation():
    """SUDO: a CPU whose die is a clock face. The minute hand drags a
    smeared sweep and ghost copies behind it (time slowed), ripples spread
    and two bullets hang in the air with long frozen trails."""
    chip = layer()
    box(chip, 34, 6, 77, 49, "w", light="v", dark="P")
    for k in range(37, 76, 3):  # gold pins on all four edges
        chip.set(k, 5, "au2")
        chip.set(k, 50, "au2")
    for k in range(9, 48, 3):
        chip.set(33, k, "au2")
        chip.set(78, k, "au2")
    chip.fill(poly_pts([(35, 45), (39, 49), (35, 49)]), "au2")  # pin-1 triangle
    face = layer()
    cx, cy, r = 55.5, 27.5, 17.0
    shade_rim(face, disc(cx, cy, r), "V", light="u", dark="v")
    face.fill(disc(cx, cy, r - 2.2), "P")
    face.fill(disc(cx, cy, r - 3.2), "sk0")
    for k in range(12):
        a = math.radians(k * 30 - 90)
        big = k % 3 == 0
        for rr in ((r - 4.0, r - 6.5) if big else (r - 4.0, r - 5.0)):
            face.set(int(math.floor(cx + rr * math.cos(a))), int(math.floor(cy + rr * math.sin(a))), "C" if big else "u")
    g = stack(CW, CH, chip, face)
    # the slowed sweep: a smear behind the minute hand, then ghost hands
    a_min = 14.0  # degrees clockwise from 12
    for (x, y) in disc(cx, cy, 12.4):
        ang = (math.degrees(math.atan2(y + 0.5 - cy, x + 0.5 - cx)) + 90) % 360
        lag = (a_min - ang) % 360
        if 0 < lag < 70 and g.get(x, y) == "sk0":
            g.set(x, y, "w" if lag > 35 else "v")
    for (deg, ch) in ((a_min - 58, "v"), (a_min - 34, "V"), (a_min - 14, "u")):
        a = math.radians(deg - 90)
        for p in line_pts(cx, cy, cx + 11.5 * math.cos(a), cy + 11.5 * math.sin(a)):
            g.set(p[0], p[1], ch)
    a = math.radians(a_min - 90)
    g.fill(thick_pts(line_pts(cx, cy, cx + 12 * math.cos(a), cy + 12 * math.sin(a)), 0.6), "W")
    a = math.radians(-50 - 90)
    g.fill(thick_pts(line_pts(cx, cy, cx + 7 * math.cos(a), cy + 7 * math.sin(a)), 0.9), "5")
    g.fill(disc(cx, cy, 1.8), "M")
    g.set(int(cx) - 1, int(cy) - 1, "N")
    # ripples of slowed time
    for (rx, ry, a0, a1) in ((30, 24, 120, 240), (30, 24, 300, 60), (38, 29, 140, 220), (38, 29, 320, 40)):
        over(g, arc(cx, cy, rx, ry, a0, a1, 1.0), "~v")
    # two bullets frozen mid-air with long trails
    for (bx, by) in ((16, 15), (99, 15)):
        sgn = 1 if bx < 50 else -1
        for k in range(1, 15):
            over(g, {(bx - sgn * k, by)}, "~V" if k > 7 else "~v")
        g.fill(rect(bx - 1, by - 1, bx + 1, by + 1), "au2")
        g.set(bx + sgn * 2, by, "au3")
        g.set(bx - sgn * 2, by - 1, "au1")
        g.set(bx - sgn * 2, by + 1, "au1")
        over(g, ring(bx + 0.5, by + 0.5, 4.5, 4.5, 1.0), "~V")
    glow(g, {"C", "W", "M"}, [(1.2, "~C")])
    return g


# ======================================================== shared skills ===
def orbit_shards():
    """RAM sticks circling a fan hub like neon shards, on a tilted orbit,
    with motion trails."""
    cx, cy, rx, ry, tilt = 56.0, 28.0, 43.0, 17.0, math.radians(-12)

    def at(th):
        t = math.radians(th)
        x, y = rx * math.cos(t), ry * math.sin(t)
        return (cx + x * math.cos(tilt) - y * math.sin(tilt), cy + x * math.sin(tilt) + y * math.cos(tilt))

    hub = layer()
    fan(hub, cx, cy, 12.5, frame="2", rim="3", blade="4", hub="C", blades=7, rgb=["M", "M", "V", "C", "C", "V"])
    sticks = layer()
    trails = []
    for th, ch in ((200, "~m"), (328, "~c"), (100, "~c")):
        x, y = at(th)
        x2, y2 = at(th + 1)
        stamp(sticks, x, y, math.degrees(math.atan2(y2 - y, x2 - x)), 26, 8, ram_tex(26, 8))
        trails.append((th, ch))
    g = stack(CW, CH, hub, sticks)
    # the orbit, and the trail each stick leaves behind it
    for k in range(0, 360, 4):
        x, y = at(k)
        over(g, {(int(x), int(y))}, "~C")
    for th, ch in trails:
        for k in range(16, 64):
            x, y = at(th - k)
            over(g, thick_pts([(int(x), int(y))], 1.0 if k > 40 else 1.5), ch)
            if k < 34:
                over(g, {(int(x), int(y))}, "W" if ch == "~c" else "N")
    glow(g, {"au2", "M", "C"}, [(1.0, "~C")])
    return g


def missile(g, cx, cy, ang, L, h):
    """An NVMe drive turned missile: red nose cone with a seeker eye, tail
    fins, the gold connector as the nozzle. Returns the nozzle point."""
    a = math.radians(ang)
    ux, uy = math.cos(a), math.sin(a)
    nx, ny = -uy, ux
    stamp(g, cx, cy, ang, L, h, nvme_tex(L, h))
    fx, fy = cx + ux * L / 2, cy + uy * L / 2  # front of the body
    nose = poly_pts([(fx - nx * h / 2, fy - ny * h / 2), (fx + ux * (h + 2), fy + uy * (h + 2)), (fx + nx * h / 2, fy + ny * h / 2)])
    shade_rim(g, nose, "R", light="p", dark="r")
    g.set(int(fx + ux * 2.5 - nx * 1), int(fy + uy * 2.5 - ny * 1), "C")
    bx, by = cx - ux * L / 2, cy - uy * L / 2  # back of the body
    for sgn in (-1, 1):
        fin = poly_pts([(bx + ux * 9 + sgn * nx * h / 2, by + uy * 9 + sgn * ny * h / 2),
                        (bx + ux * 1 + sgn * nx * (h / 2 + 5), by + uy * 1 + sgn * ny * (h / 2 + 5)),
                        (bx - ux * 1 + sgn * nx * (h / 2 + 5), by - uy * 1 + sgn * ny * (h / 2 + 5)),
                        (bx + ux * 1 + sgn * nx * h / 2, by + uy * 1 + sgn * ny * h / 2)])
        shade_rim(g, fin, "3", light="4", dark="2")
    return (bx, by, ux, uy)


def seeker_missiles():
    """Two NVMe-drive missiles with fins and exhaust, curving in on a
    locked target."""
    m = layer()
    back = missile(m, 34, 44, -10, 26, 7)
    front = missile(m, 59, 24, -18, 36, 9)
    g = stack(CW, CH, m)
    # exhaust flames and puffs of smoke along curling (homing) paths
    for (bx, by, ux, uy), size in ((back, 0.8), (front, 1.0)):
        flame = poly_pts([(bx + uy * 3 * size, by - ux * 3 * size), (bx - ux * 11 * size, by - uy * 11 * size), (bx - uy * 3 * size, by + ux * 3 * size)])
        over(g, flame, "O")
        core = poly_pts([(bx + uy * 1.6 * size, by - ux * 1.6 * size), (bx - ux * 7 * size, by - uy * 7 * size), (bx - uy * 1.6 * size, by + ux * 1.6 * size)])
        over(g, core, "y")
        sx, sy = bx - ux * 12 * size, by - uy * 12 * size
        path = curve((sx, sy), (sx - 10, sy + 8 * size), (2, sy + 4 + 4 * size), 6)
        for i in range(len(path) - 1, 0, -1):  # far to near: separate puffs, each with a lit rim
            r_ = (1.2 + (i - 1) * 0.45) * size
            puff = disc(path[i][0], path[i][1], r_)
            over(g, puff, "~s" if i < 4 else "~S")
            over(g, edge_pts(puff, ((-1, 0), (0, -1))), "~W" if i < 4 else "~s")
    glow(g, {"O", "y"}, [(1.5, "~o"), (2.8, "~O")])
    # the lock-on reticle
    tx, ty = 99.5, 10.5
    for (x, y) in ring(tx, ty, 8.0, 8.0, 1.2):
        ang = math.degrees(math.atan2(y + 0.5 - ty, x + 0.5 - tx)) % 90
        if 14 < ang < 76:
            g.set(x, y, "R")
    for (dx, dy) in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        for k in range(5, 11):
            g.set(int(tx + dx * k), int(ty + dy * k), "R" if k < 9 else "p")
    g.set(int(tx), int(ty), "W")
    glow(g, {"R", "p", "W"}, [(1.2, "~r")], only=rect(88, 0, 111, 22))
    return g


def shock_stomp():
    """A PSU-powered armoured boot slamming the street: cracks, a
    shockwave rolling out both ways, sparks and debris."""
    ground = layer()
    box(ground, 0, 48, CW - 1, 55, "1", light="2", dark="P")
    ground.hline(0, CW - 1, 48, "3")
    boot = layer()
    outline_ = [(49, 1), (65, 1), (66, 24), (69, 29), (76, 33), (82, 36), (85, 40), (85, 46), (43, 46), (43, 37), (46, 31), (49, 26)]
    shade_rim(boot, poly_pts(outline_), "3", light="4", dark="2")
    toe = poly_pts([(74, 32), (82, 36), (85, 40), (85, 46), (75, 46)])
    shade_rim(boot, toe, "4", light="5", dark="3")
    heel = rect(43, 38, 50, 46)
    shade_rim(boot, heel, "2", light="3", dark="1")
    box(boot, 48, 1, 66, 5, "4", light="5", dark="3")  # cuff
    for k in range(3):  # straps over the instep
        boot.fill(seg((65 + k * 4, 27 + k * 2), (61 + k * 4, 40), 0.6), "1")
    boot.fill(disc(55, 33, 2.8), "2")  # ankle servo
    boot.fill(disc(55, 33, 1.3), "C")
    box(boot, 42, 43, 86, 47, "1", light="2", dark="P")  # sole
    for x in range(44, 85, 4):
        boot.set(x, 47, "Y")
        boot.set(x + 1, 47, "Y")
    psu = layer()
    box(psu, 51, 8, 64, 22, "2", light="3", dark="1")  # the PSU on the shin
    psu.fill(disc(57.5, 15, 5.0), "1")
    for r_ in (1.8, 3.6):
        psu.fill(ring(57.5, 15, r_ + 0.6, w=1.0), "3")
    psu.fill(disc(57.5, 15, 1.2), "C")
    psu.hline(52, 63, 21, "C")
    psu.rect(49, 10, 50, 11, "1")
    psu.rect(49, 19, 50, 20, "1")
    cable = layer()
    cable.fill(poly_line(curve((51, 21), (40, 25), (46, 36)), 0.8), "R")
    g = stack(CW, CH, ground, boot, psu, cable)
    # cracks under the boot, glowing
    for (a, b) in (((62, 49), (52, 54)), ((62, 49), (74, 55)), ((62, 49), (62, 55)), ((52, 54), (46, 55)), ((74, 55), (80, 53))):
        for p in line_pts(*a, *b):
            g.set(p[0], p[1], "Y")
    # the shockwave: bright half-rings rolling out along the street
    for (rx, ry, ch) in ((32, 11, "y"), (33, 11.5, "Y"), (45, 16, "C"), (55, 20, "~c")):
        for (x, y) in arc(64, 48, rx, ry, 180, 360, 1.3):
            if y < 48:
                over(g, {(x, y)}, ch)
    glow(g, {"y", "Y"}, [(1.3, "~y"), (2.6, "~Y")])
    # sparks on the wave front and kicked-up debris
    for k, (x, y) in enumerate(((24, 40), (35, 33), (93, 38), (101, 42), (14, 45))):
        for p in poly_line(bolt((x, y), (x + 4, y - 4), 2, 3, k)):
            over(g, {p}, "B")
    for (x, y) in ((30, 22), (38, 14), (92, 20), (86, 12), (20, 32)):
        g.rect(x, y, x + 1, y + 1, "3")
        g.set(x, y, "4")
    return g


def drone(g, cx, cy):
    """A little security drone (the kind the lightning chains through)."""
    body = disc(cx, cy, 4.4, 3.4)
    shade_rim(g, body, "2", light="3", dark="1")
    g.rect(int(cx) - 1, int(cy) - 1, int(cx) + 1, int(cy), "R")
    g.set(int(cx), int(cy) - 1, "p")
    g.vline(int(cx) + 1, int(cy) - 6, int(cy) - 4, "3")
    g.set(int(cx) + 1, int(cy) - 7, "R")
    g.hline(int(cx) - 6, int(cx) - 4, int(cy), "3")
    g.hline(int(cx) + 4, int(cx) + 6, int(cy), "3")


def chain_lightning():
    """A CPU arcing lightning that chains from drone to drone."""
    cpu = layer()
    box(cpu, 3, 13, 32, 42, "pg1", light="pg2", dark="pg0")
    for k in range(5, 32, 2):
        cpu.set(k, 12, "au2")
        cpu.set(k, 43, "au2")
    for k in range(15, 42, 2):
        cpu.set(2, k, "au2")
        cpu.set(33, k, "au2")
    box(cpu, 7, 17, 28, 38, "F", light="E", dark="H")  # the heat spreader
    logo = poly_pts([(19, 20), (13, 28), (17, 28), (15, 35), (22, 26), (18, 26), (21, 20)])
    cpu.fill(logo, "C")
    cpu.fill(edge_pts(logo, ((1, 0), (0, 1))), "e")
    bots = layer()
    targets = [(60, 12), (80, 40), (101, 17)]
    for (x, y) in targets:
        drone(bots, x, y)
    g = stack(CW, CH, cpu, bots)
    # the chain: cpu -> drone -> drone -> drone
    hops = [(33, 25)] + targets
    zap = set()
    for k, (a, b) in enumerate(zip(hops, hops[1:])):
        pts = bolt(a, b, 7, 6, k + 2)
        zap |= poly_line(pts, 0.6)
        mid = pts[len(pts) // 2]
        zap |= poly_line(bolt(mid, (mid[0] + 5, mid[1] + (7 if k % 2 == 0 else -7)), 3, 3, k), 0.0)  # a fork
    for p in zap:
        if g.get(*p) in (".", "K") or g.get(*p) in GLOWS:
            g.set(p[0], p[1], "W")
    glow(g, {"W"}, [(1.2, "C"), (2.4, "~c"), (3.6, "~C")], only=zap)
    for (x, y) in targets:
        for (dx, dy) in ((-5, -4), (5, -4), (-5, 4), (5, 4)):
            over(g, {(x + dx, y + dy)}, "B")
    return g


def cyber_heart():
    """A heart-shaped PSU (fan grille for a core, a platinum label) fed by
    sleeved cables like arteries, over a pulse line."""
    g0 = layer()
    heart = layer()
    hp = heart_pts(56, 30, 12.4, 12.0)
    shade_rim(heart, hp, "R", light="p", dark="r")
    for (x, y) in hp:
        if x in (45, 67) and heart.get(x, y) == "R":
            heart.set(x, y, "r")  # panel seams
    fan(heart, 56, 30, 7.2, frame="r", rim="R", dark="rd0", blade="r", hub="W", blades=6)
    heart.fill(ring(56, 30, 4.6, w=1.0), "q")
    box(heart, 51, 41, 61, 42, "5", light="W", dark="4")  # PLATINUM label
    for (x, y) in ((44, 22), (68, 22)):
        heart.set(x, y, "5")
    cables = layer()
    for k, (p0, c, p1, col) in enumerate((((50, 19), (44, 8), (32, 0), "Y"), ((56, 19), (57, 9), (61, 0), "1"), ((62, 19), (72, 9), (84, 0), "R"))):
        pts = poly_line(curve(p0, c, p1), 1.0)
        shade_rim(cables, pts, col, light={"Y": "y", "1": "3", "R": "p"}[col], dark={"Y": "O", "1": "P", "R": "r"}[col])
    plug = layer()
    box(plug, 49, 16, 63, 20, "1", light="2", dark="P")
    for x in range(50, 63, 2):
        plug.set(x, 16, "au2")
    g = stack(CW, CH, cables, heart, plug)
    # the pulse line behind it: flat, a beat, flat
    ecg = [(0, 31), (30, 31), (34, 31), (36, 26), (38, 35), (40, 31), (44, 31)]
    ecg2 = [(68, 31), (76, 31), (79, 31), (82, 16), (86, 44), (89, 27), (91, 31), (CW - 1, 31)]
    line = poly_line(ecg) | poly_line(ecg2)
    for p in line:
        over(g, {p}, "G")
    glow(g, {"G"}, [(1.2, "~g"), (2.4, "~G")], only=line)
    for (x, y) in ((18, 12), (96, 8), (24, 46)):  # + heal
        g.hline(x - 2, x + 2, y, "G")
        g.vline(x, y - 2, y + 2, "G")
        g.set(x, y, "W")
    glow(g, {"W"}, [(1.0, "~r")], only=disc(56, 30, 3))
    return g


def servo_legs():
    """A pair of running servo legs: SSD armour panels on the thighs and
    shins, glowing knee servos, pistons, and carbon running blades."""
    def one_leg(hip, knee, ankle, toe_c, toe, dark):
        base, light, shade = ("I", "H", "S") if dark else ("H", "F", "I")
        leg = layer()
        shade_rim(leg, thick_pts(line_pts(*hip, *knee), 4.4), base, light=light, dark=shade)
        shade_rim(leg, thick_pts(line_pts(*knee, *ankle), 3.4), base, light=light, dark=shade)
        blade = layer()
        foot = curve(ankle, toe_c, toe, 30)
        ribbon(blade, foot, lambda s: 2.2 - 0.9 * s, lambda s, d: ("e" if dark else "C") if d > 0.45 else ("1" if d > -0.5 else "sk0"), caps=True)
        panels = layer()
        for (p, q) in ((hip, knee), (knee, ankle)):
            mx, my = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
            ang = math.degrees(math.atan2(q[1] - p[1], q[0] - p[0]))

            def ssd(u, v):
                if v in (0, 8):
                    return "1"
                if u < 2:
                    return "au2" if v % 2 else "1"  # SATA connector
                if v in (3, 4) and 4 <= u <= 14:
                    return ("b" if dark else "U") if u % 4 else ("U" if dark else "nv3")  # label
                return ("3" if v < 3 else "2") if dark else ("4" if v < 3 else "3")
            stamp(panels, mx, my, ang, 17, 9, ssd)
        joints = layer()
        fan(joints, knee[0], knee[1], 5.6, frame="2", rim="3", dark="1", blade="H", hub="e" if dark else "C", blades=5,
            rgb=None if dark else ["C", "B", "C", "e"])
        piston = layer()
        mx, my = (hip[0] + knee[0]) / 2, (hip[1] + knee[1]) / 2
        nx_, ny_ = (ankle[0] + knee[0]) / 2, (ankle[1] + knee[1]) / 2
        piston.fill(seg((mx - 3, my + 1), (nx_ - 3, ny_), 0.7), "5" if not dark else "4")
        return [piston, leg, panels, blade, joints]

    back = one_leg((44.0, 7.0), (35.0, 24.0), (21.0, 35.0), (12, 40), (8, 50), True)
    front = one_leg((47.0, 7.0), (63.0, 25.0), (51.0, 42.0), (46, 53), (70, 52), False)
    hipl = layer()
    fan(hipl, 46, 7, 5.0, frame="2", rim="3", dark="1", blade="H", hub="C", blades=4)
    g = stack(CW, CH, *back, *front, hipl)
    glow(g, {"C"}, [(1.2, "~c")], only=disc(63, 25, 8) | rect(44, 46, 74, 55))
    # speed: streaks behind, dust kicked up at the toe
    speed_lines(g, [(10, 14, 36), (16, 0, 30), (27, 2, 26), (46, 18, 40), (52, 26, 44)], "B", "~c")
    for (x, y, r_) in ((77, 51, 2.6), (83, 49, 2.0), (88, 52, 1.6), (73, 54, 2.2)):
        over(g, disc(x, y, r_), "~s")
    return g


def xp_bit(g, kind, x, y):
    """A tiny XP pickup (the game's RAM / NVMe / CPU drops)."""
    if kind == "ram":
        box(g, x, y, x + 8, y + 3, "pg2", light="pg3", dark="pg1")
        g.hline(x + 1, x + 7, y + 3, "au2")
        g.rect(x + 2, y + 1, x + 3, y + 2, "sk0")
        g.rect(x + 5, y + 1, x + 6, y + 2, "sk0")
    elif kind == "nvme":
        box(g, x, y, x + 9, y + 3, "b", light="U", dark="nv0")
        g.hline(x + 3, x + 8, y + 2, "M")
        g.vline(x, y, y + 3, "au2")
    else:
        box(g, x, y, x + 5, y + 5, "pg2", light="au2", dark="au1")
        box(g, x + 1, y + 1, x + 4, y + 4, "F", light="E", dark="H")
        g.set(x + 2, y + 2, "C")


def magnet_coil():
    """A horseshoe magnet wound with copper coil, radiating WiFi waves
    and pulling XP drops in from the right."""
    mag = layer()
    cx, cy = 40.0, 28.0
    u_pts = (disc(cx, cy, 19.5) - disc(cx, cy, 9.0))
    u_pts = {(x, y) for (x, y) in u_pts if x + 0.5 <= cx} | rect(40, 9, 57, 18) | rect(40, 38, 57, 47)
    shade_rim(mag, u_pts, "R", light="p", dark="r")
    for y0 in (9, 38):
        box(mag, 58, y0, 63, y0 + 9, "F", light="E", dark="H")  # pole tips
    coil = layer()
    for y0 in (8, 37):
        for x in range(42, 55, 2):
            for y in range(y0, y0 + 12):
                coil.set(x + (y - y0) // 6, y, "cu2" if (y - y0) < 4 else ("cu3" if (y - y0) < 6 else "cu1"))
    g = stack(CW, CH, mag, coil)
    # WiFi waves from the gap between the poles
    for k, r_ in enumerate((7, 12.5, 18)):
        for (x, y) in arc(61, 28, r_, r_, 318, 42, 1.5):
            over(g, {(x, y)}, "C" if k < 2 else "B")
    g.fill(disc(62, 28, 1.6), "W")
    glow(g, {"C", "B", "W"}, [(1.2, "~c")], only=rect(60, 6, 84, 50))
    # XP drops flying in
    bits = layer()
    for kind, x, y in (("ram", 86, 9), ("nvme", 95, 26), ("cpu", 88, 41), ("ram", 101, 16)):
        xp_bit(bits, kind, x, y)
    bits = stack(CW, CH, bits)
    for (x, y) in bits.solid_pts():
        g.set(x, y, bits.get(x, y))
    speed_lines(g, [(11, 96, 108), (28, 106, 111), (44, 95, 104), (18, 111, 111), (14, 93, 98)], "~c", "~C")
    return g


def nano_armor():
    """A chest plate made of RAM modules (heat spreaders for plates, gold
    contacts along the hem, a reactor core), inside a hex shield that's
    throwing off a shot."""
    shape = [(33, 8), (45, 3), (50, 11), (62, 11), (67, 3), (79, 8), (77, 22), (73, 40), (64, 50), (56, 53), (48, 50), (39, 40), (35, 22)]
    mask = poly_pts(shape)
    plate = layer()
    bottom = {}
    for (x, y) in mask:
        bottom[x] = max(bottom.get(x, 0), y)
    for (x, y) in mask:
        u = (x - 33) % 7
        stick = (x - 33) // 7
        if u == 0:
            ch = "1"
        elif y >= bottom[x] - 1:
            ch = "au2" if x % 2 else "au1"
        elif (y + stick * 3) % 9 == 0:
            ch = "sk0"  # chip seams
        else:
            ch = ("nv3" if u == 1 else "U" if u < 5 else "b") if stick % 2 == 0 else ("5" if u == 1 else "4" if u < 5 else "3")
        plate.set(x, y, ch)
    for (x, y) in edge_pts(mask, ((-1, 0), (0, -1))):
        if plate.get(x, y) not in ("au1", "au2"):
            plate.set(x, y, "W" if plate.get(x, y) in ("5", "4") else "nv3")
    core = layer()
    core.fill(disc(56, 24, 4.2), "5")
    core.fill(disc(56, 24, 3.0), "C")
    core.fill(disc(55.5, 23.5, 1.4), "W")
    g = stack(CW, CH, plate, core)
    glow(g, {"C"}, [(1.5, "~c")], only=disc(56, 24, 4))

    # the hex shield: a lattice of cyan cells around the plate
    def hexdist(dx, dy):
        return max(abs(dx), abs(0.5 * dx + 0.866 * dy), abs(-0.5 * dx + 0.866 * dy))
    s = 4.2
    for y in range(CH):
        for x in range(CW):
            e = ((x + 0.5 - 56) / 52) ** 2 + ((y + 0.5 - 28) / 28) ** 2
            if e > 1 or e < 0.42 or g.get(x, y) != ".":
                continue
            best = 99
            for q in range(-14, 15):
                for r in range(-8, 9):
                    hx = 56 + s * 1.732 * (q + r / 2)
                    hy = 28 + s * 1.5 * r
                    if abs(hx - x) < 8 and abs(hy - y) < 8:
                        best = min(best, hexdist(x + 0.5 - hx, y + 0.5 - hy))
            if best > s * 0.866 - 0.75:
                g.set(x, y, "~c" if e > 0.78 else "~C")
    # a shot hitting the shield and sparking off
    g.hline(0, 7, 20, "~y")
    g.hline(2, 7, 20, "Y")
    sparkle(g, 9, 20, "W", "Y", 2)
    for p in poly_line([(10, 19), (16, 12), (21, 10)]):
        over(g, {p}, "~y")
    sparkle(g, 103, 30, "W", "B", 2)
    return g


def heat_sink():
    """A tower cooler (fin stack, copper heat pipes, an RGB fan) soaking up
    heat from the left and blowing cool air out to the right."""
    tower = layer()
    for y in range(7, 45):
        tower.hline(41, 71, y, "F" if y % 2 else "H")
    tower.vline(41, 7, 44, "E")
    tower.vline(71, 7, 44, "I")
    for x0 in (46, 51, 60, 65):
        tower.rect(x0, 1, x0 + 1, 6, "cu2")
        tower.set(x0, 1, "cu3")
        tower.set(x0 + 1, 6, "cu1")
    box(tower, 44, 45, 68, 47, "cu2", light="cu3", dark="cu1")  # cold plate
    box(tower, 42, 48, 70, 51, "pg2", light="pg3", dark="pg1")  # the CPU
    for x in range(43, 70, 2):
        tower.set(x, 52, "au2")
    fanl = layer()
    box(fanl, 44, 13, 68, 39, "1", light="2", dark="P")
    fan(fanl, 56, 26, 11.5, frame="1", rim="2", blade="4", hub="2", blades=7, rgb=["C", "B", "C", "U", "b", "U"])
    fanl.fill(disc(56, 26, 2.4), "C")
    g = stack(CW, CH, tower, fanl)
    # heat streams in from the left, cooling as it's drawn into the fins
    for k in range(3):
        yb = 15 + k * 11
        pts = [(x, yb + 2.6 * math.sin(x / 4.2 + k * 2.1)) for x in range(1, 41)]
        band = poly_line(pts, 1.0)
        for (x, y) in band:
            t = x / 40
            over(g, {(x, y)}, "r" if t < 0.25 else "R" if t < 0.5 else "O" if t < 0.78 else "Y")
        for (x, y, c) in ((6 + k * 9, yb - 5, "O"), (14 + k * 7, yb + 5, "R")):
            g.set(x, y, c)  # embers
    glow(g, {"O", "Y", "R"}, [(1.4, "~o")], only=rect(0, 0, 40, CH - 1))
    # cool air out of the right
    for k, (y, x0, x1) in enumerate(((10, 74, 100), (20, 74, 108), (30, 74, 104), (40, 74, 94))):
        pts = [(x, y + 1.5 * math.sin(x / 5.0 + k)) for x in range(x0, x1)]
        for (x, yy) in poly_line(pts):
            over(g, {(x, yy)}, "B" if x < x1 - 8 else "~c")
    for (x, y) in ((106, 13), (99, 34), (110, 25)):
        sparkle(g, x, y, "W", "B", 1)
    return g


def overclock():
    """A CPU wearing a speedometer, the needle pegged in the red, running
    hot and fast."""
    chip = layer()
    box(chip, 28, 33, 83, 52, "pg1", light="pg2", dark="pg0")
    for x in range(30, 83, 2):
        chip.set(x, 32, "au2")
        chip.set(x, 53, "au2")
    box(chip, 34, 37, 77, 49, "F", light="E", dark="H")
    for x in range(38, 74, 6):
        chip.hline(x, x + 3, 44, "H")  # engraved model number
    gauge = layer()
    cx, cy, r_out, r_in = 55.5, 34.0, 25.0, 16.5
    for (x, y) in disc(cx, cy, r_out):
        if y + 0.5 > cy:
            continue
        d = math.hypot(x + 0.5 - cx, y + 0.5 - cy)
        ang = math.degrees(math.atan2(y + 0.5 - cy, x + 0.5 - cx)) % 360  # 180 = left, 270 = up
        if d > r_out - 1.2:
            gauge.set(x, y, "2")
        elif d > r_in:
            band = "G" if ang < 236 else "Y" if ang < 290 else "O" if ang < 318 else "R"
            gauge.set(x, y, band)
        else:
            gauge.set(x, y, "sk0")
    for k in range(9):  # ticks
        a = math.radians(180 + k * 22.5)
        for rr in (r_in - 1.0, r_in - 3.0):
            gauge.set(int(math.floor(cx + rr * math.cos(a))), int(math.floor(cy + rr * math.sin(a))), "W" if k < 6 else "p")
    g = stack(CW, CH, gauge, chip)
    a = math.radians(343)
    tip = (cx + 22 * math.cos(a), cy + 22 * math.sin(a))
    g.fill(thick_pts(line_pts(cx, cy, *tip), 1.5), "K")
    g.fill(thick_pts(line_pts(cx, cy, *tip), 0.7), "W")
    g.set(int(tip[0]), int(tip[1]), "R")
    g.fill(disc(cx, cy, 3.0), "5")
    g.fill(disc(cx, cy, 1.4), "R")
    glow(g, {"R", "O"}, [(1.3, "~r")], only=rect(64, 8, 84, 34))
    # running hot: flames off the side, speed lines behind
    for (fx, fy, fr, fh) in ((88, 46, 3.0, 13), (93, 47, 2.2, 9), (85, 40, 2.0, 8)):
        for (x, y) in flame_shape(fx, fy, fr, fh):
            d = math.hypot(x - fx, (y - fy) * 0.6)
            over(g, {(x, y)}, "Y" if d < fr * 0.6 else "O" if d < fr * 1.3 else "R")
    glow(g, {"Y", "O"}, [(1.3, "~o")], only=rect(80, 26, 100, 55))
    speed_lines(g, [(14, 4, 26), (22, 0, 24), (30, 8, 26), (40, 2, 24), (48, 10, 25)], "W", "~C")
    sparkle(g, int(tip[0]) + 3, int(tip[1]) - 3, "W", "Y", 2)
    return g


def flame_shape(cx, base, r, h):
    """A small upright flame tongue (pixel set)."""
    out = set()
    for y in range(int(base - h), int(base) + 1):
        t = (base - y) / h
        w = r * (1 - t) ** 0.8 if t > 0.3 else r * (0.7 + t)
        sway = 1.5 * t * t
        for x in range(int(cx - w - 2), int(cx + w + 3)):
            if abs(x + 0.5 - cx - sway) <= w:
                out.add((x, y))
    return out


def repair_kit():
    """A med-kit case built like a PC repair kit: a red cross with screw
    heads, a screwdriver, and a stick of freshly downloaded RAM."""
    case = layer()
    handle = poly_line([(42, 15), (44, 8), (58, 8), (60, 15)], 1.3)
    shade_rim(case, handle, "2", light="3", dark="1")
    box(case, 24, 15, 77, 50, "s", light="W", dark="t")
    case.hline(25, 76, 23, "t")
    case.hline(25, 76, 24, "x")
    for x0 in (30, 68):
        box(case, x0, 21, x0 + 3, 26, "au1", light="au2", dark="au0")  # latches
    for (x, y) in ((26, 17), (75, 17), (26, 48), (75, 48)):
        case.set(x, y, "H")  # corner screws
    cross = rect(46, 27, 55, 47) | rect(38, 32, 63, 42)
    shade_rim(case, cross, "R", light="p", dark="r")
    for (x, y) in ((48, 29), (53, 29), (48, 45), (53, 45), (40, 34), (61, 34), (40, 40), (61, 40)):
        case.set(x, y, "q")  # screw heads on the cross
    tool = layer()
    tool.fill(seg((5, 52), (12, 43), 2.4), "O")  # screwdriver grip
    tool.fill(seg((5, 52), (11, 44), 1.0), "a")
    tool.fill(seg((12, 43), (22, 30), 0.8), "E")
    tool.fill(seg((22, 30), (24, 27), 0.5), "H")
    ram = layer()
    stamp(ram, 90, 36, -72, 24, 8, ram_tex(24, 8, spreader=("G", "G", "C")))
    g = stack(CW, CH, case, tool, ram)
    # downloading: an arrow into the RAM, + sparks
    arrow = layer()
    arrow.rect(92, 2, 95, 9, "G")
    arrow.fill(poly_pts([(88, 9), (99, 9), (93.5, 16)]), "G")
    arrow = stack(CW, CH, arrow)
    for (x, y) in arrow.solid_pts():
        if g.get(x, y) == ".":
            g.set(x, y, arrow.get(x, y))
    for (x, y) in ((92, 3), (92, 4), (92, 5), (90, 10), (91, 11)):
        g.set(x, y, "y")
    glow(g, {"G"}, [(1.3, "~g"), (2.4, "~G")], only=rect(84, 0, 104, 20))
    for (x, y) in ((104, 22), (80, 10)):
        g.hline(x - 2, x + 2, y, "G")
        g.vline(x, y - 2, y + 2, "G")
    return g


# ============================================================ v3.4 ICs ===
def street(g_rows=(48, 55)):
    """The street the heavy cards slam into (a slab with a lit edge)."""
    ground = layer()
    box(ground, 0, g_rows[0], CW - 1, g_rows[1], "1", light="2", dark="P")
    ground.hline(0, CW - 1, g_rows[0], "3")
    return ground


def piledriver():
    """CHROME: the Piledriver: a sledgehammer whose head is a PSU (fan
    grille, label, chrome bands) with a piston ram for a face, coming down
    on the street: the ram fires, cracks glow, a magenta shockwave rolls out."""
    ground = street()
    haft = layer()
    hp = poly_line([(8, 3), (30, 15), (50, 26)], 1.6)
    shade_rim(haft, hp, "2", light="3", dark="1")
    for t in (0.18, 0.3, 0.42):  # the grip's magenta wraps
        x, y = 8 + 42 * t, 3 + 23 * t
        haft.fill(seg((x - 1.5, y + 1.6), (x + 1.5, y - 1.6), 0.6), "M")
    haft.fill(disc(7.5, 2.5, 2.2), "4")  # pommel
    head = layer()
    box(head, 44, 14, 80, 38, "2", light="3", dark="1")  # the PSU
    for bx in (47, 76):  # chrome bands at each end
        box(head, bx, 13, bx + 3, 39, "4", light="5", dark="3")
    fan_c = (60.5, 26)
    head.fill(disc(*fan_c, 8.4), "1")
    for r_ in (2.8, 5.0, 7.4):
        head.fill(ring(*fan_c, r_, w=1.0), "3")
    head.hline(53, 68, 26, "3")
    head.vline(60, 18, 34, "3")
    head.fill(disc(*fan_c, 1.8), "M")
    box(head, 70, 16, 75, 21, "N", light="W", dark="m")  # a label
    for x in range(70, 76, 2):
        head.vline(x, 30, 35, "1")  # vents
    ram = layer()  # the piston ram, fired down into the street
    box(ram, 55, 39, 66, 43, "4", light="5", dark="3")
    box(ram, 57, 43, 64, 47, "5", light="W", dark="4")
    g = stack(CW, CH, ground, haft, head, ram)
    # the swing's arc and speed lines
    for (x, y) in arc(62, 30, 40, 30, 200, 262, 1.2):
        over(g, {(x, y)}, "~M")
    for (x, y) in arc(62, 30, 34, 25, 205, 258, 1.0):
        over(g, {(x, y)}, "~m")
    # the impact: glowing cracks, a magenta shockwave both ways, sparks
    for (a, b) in (((60, 49), (50, 54)), ((60, 49), (72, 55)), ((60, 49), (60, 55)), ((50, 54), (44, 55)), ((72, 55), (79, 53))):
        for p in line_pts(*a, *b):
            g.set(p[0], p[1], "N")
    for (rx, ry, ch) in ((30, 10, "M"), (31, 10.5, "N"), (43, 15, "m"), (53, 19, "~m")):
        for (x, y) in arc(60, 48, rx, ry, 180, 360, 1.3):
            if y < 48:
                over(g, {(x, y)}, ch)
    glow(g, {"M", "N"}, [(1.3, "~m"), (2.6, "~M")])
    for k, (x, y) in enumerate(((24, 41), (33, 35), (90, 38), (99, 43), (14, 46))):
        for p in poly_line(bolt((x, y), (x + 4, y - 4), 2, 3, k)):
            over(g, {p}, "W")
    for (x, y) in ((28, 26), (36, 20), (92, 24), (86, 16), (102, 30)):
        g.rect(x, y, x + 1, y + 1, "3")
        g.set(x, y, "4")
    return g


def mirror_steel():
    """CHROME: Mirror Steel: a mirror-polished CPU heat spreader worn as a
    shield; an enemy bolt strikes it and flies back magenta."""
    plate = layer()
    poly = [(36, 6), (70, 6), (76, 12), (76, 44), (70, 50), (36, 50), (30, 44), (30, 12)]
    pts = poly_pts(poly)
    # the mirror: diagonal bands of sky, horizon and street in the chrome
    for (x, y) in pts:
        t = (x - 30) * 0.5 + (y - 6)
        band = "E" if t < 12 else "F" if t < 22 else "S" if t < 27 else "H" if t < 38 else "I" if t < 46 else "H"
        plate.set(x, y, band)
    for (x, y) in edge_pts(pts, ((-1, 0), (0, -1))):
        plate.set(x, y, "W")
    for (x, y) in edge_pts(pts, ((1, 0), (0, 1))):
        plate.set(x, y, "I")
    for (x0, y0) in ((33, 9), (71, 9), (33, 45), (71, 45)):  # the IHS's corner notches
        plate.rect(x0, y0, x0 + 1, y0 + 1, "S")
    die = layer()  # the die's outline glowing through the polish
    for (x, y) in edge_pts(rect(45, 20, 61, 36), ((1, 0), (-1, 0), (0, 1), (0, -1))):
        die.set(x, y, "m")
    g = stack(CW, CH, plate)
    for (x, y) in die.solid_pts():
        g.set(x, y, "M")
    for k in range(4):  # mirror glints
        for i in range(5 - k):
            g.set(38 + k * 3 + i, 14 + k * 2 - i, "W")
    # the bolt comes in (red), strikes, and goes back (magenta)
    hit = (77, 24)
    for p in poly_line([(110, 12), (96, 17), (hit[0] + 1, hit[1])], 0.6):
        over(g, {p}, "R")
    for p in poly_line([(110, 13), (100, 16)], 1.2):
        over(g, {p}, "~r")
    for p in poly_line([(hit[0] + 1, hit[1] + 2), (94, 34), (110, 42)], 0.8):
        over(g, {p}, "M")
    for p in poly_line([(hit[0] + 2, hit[1] + 3), (110, 43)], 0.2):
        over(g, {p}, "N")
    glow(g, {"M", "N"}, [(1.3, "~m"), (2.8, "~M")], only=rect(78, 20, 111, 55))
    sparkle(g, hit[0] + 1, hit[1] + 1, "W", "N", 3)
    glow(g, {"R"}, [(1.2, "~r")], only=rect(78, 0, 111, 26))
    return g


def hornet_drone(g, cx, cy, s):
    """One Hornet Drone (facing right): an M.2 drive for a body, striped
    amber and black like a hornet, a case fan for a rotor, an amber eye."""
    L, H = int(round(18 * s)), max(4, int(round(6 * s)))
    x0, y0 = int(cx - L // 2), int(cy - H // 2)
    # the abdomen: a tapered M.2 stick banded amber and black
    abd = poly_pts([(x0, y0 + H * 0.35), (x0 + L * 0.55, y0), (x0 + L * 0.55, y0 + H), (x0, y0 + H * 0.7)])
    for (x, y) in abd:
        u = x - x0
        g.set(x, y, "O" if (u // max(2, int(round(2.6 * s)))) % 2 == 0 else "sk0")
    for (x, y) in edge_pts(abd, ((0, -1),)):
        if g.get(x, y) == "O":
            g.set(x, y, "a")
    # the thorax and sensor head: gunmetal, lit on top, an amber eye
    th = rect(int(x0 + L * 0.55), y0, x0 + L - 1, y0 + H - 1)
    shade_rim(g, th, "2", light="3", dark="1")
    ex, ey = x0 + L - 2, y0 + max(1, H // 3)
    g.set(ex, ey, "Y")
    g.set(ex - 1, ey, "a")
    if s > 1.2:
        g.set(ex, ey + 1, "O")
    g.fill(seg((x0 + L - 1, y0 + H - 1), (x0 + L + int(4 * s), y0 + H - 1), 0.4 * s), "1")  # the stinger gun
    mx = int(x0 + L * 0.66)
    g.fill(seg((mx, y0), (mx - 1, y0 - int(3 * s)), 0.3), "3")  # rotor mast
    fan(g, mx - 1, y0 - 3.6 * s, max(2.6, 4.4 * s), frame="2", rim="4", dark="1", blade="5", hub="O", blades=5)
    return (x0 + L + int(4 * s), y0 + H - 1)


def hornet_drones():
    """FLYER: the Hornet Drones: three in a loose formation, firing amber
    tracer rounds."""
    d = layer()
    muzzles = [hornet_drone(d, 20, 14, 0.95), hornet_drone(d, 22, 44, 0.95), hornet_drone(d, 46, 30, 1.6)]
    g = stack(CW, CH, d)
    for k, (mx, my) in enumerate(muzzles):
        for j, x in enumerate(range(mx + 3, 108, 9)):
            if (j + k) % 2 == 0:
                for p in poly_line([(x, my), (x + 5, my)], 0.0):
                    over(g, {p}, "Y")
                over(g, {(x + 5, my)}, "W")
    glow(g, {"Y", "W"}, [(1.0, "~o"), (2.2, "~O")], only=rect(56, 0, 111, 55))
    for (x, y) in ((104, 16), (106, 42), (100, 29)):
        sparkle(g, x, y, "W", "a", 2)
    return g


def burner_stomp():
    """FLYER: the Shock Stomp: her skiff slams down on its burners (a GPU
    shroud of a hull, blower fans for intakes), struts squashed, the
    flames splash out along the street, an amber shockwave rolls out."""
    ground = street()
    hull = layer()
    hp = poly_pts([(30, 22), (66, 22), (84, 30), (88, 34), (80, 38), (34, 40), (28, 34)])
    shade_rim(hull, hp, "2", light="3", dark="1")
    for x in range(36, 78):  # the amber stripe down her flank
        y = 31 + (x - 36) * 0.05
        if (x, int(y)) in hp:
            hull.set(x, int(y), "O")
            hull.set(x, int(y) + 1, "o")
    for x in range(40, 64, 4):  # the shroud's vents
        hull.vline(x, 25, 28, "1")
    hull.set(86, 34, "y")  # the nose lamp
    pilot = layer()  # her helmet and goggles over the rim
    pilot.fill(disc(48, 17, 4.6), "2")
    pilot.fill(disc(47, 16, 2.4), "3")
    pilot.rect(50, 16, 53, 17, "O")
    pilot.set(52, 16, "y")
    box(pilot, 44, 20, 53, 23, "b", light="U", dark="nv0")
    pods = layer()  # the near burner pod: a blower fan on top, the nozzle below
    box(pods, 52, 28, 62, 41, "2", light="3", dark="1")
    pods.hline(53, 61, 34, "O")
    fan(pods, 57, 26.5, 3.4, frame="1", rim="3", dark="P", blade="4", hub="O", blades=5)
    box(pods, 51, 41, 63, 43, "1", light="2", dark="P")
    struts = layer()
    for x in (36, 76):
        struts.fill(seg((x, 40), (x - 2, 46), 0.6), "1")
    struts.hline(30, 82, 47, "3")
    g = stack(CW, CH, ground, struts, hull, pilot, pods)
    # the burners' blast: down into the street, then splashing out both ways
    flame = poly_pts([(52, 44), (62, 44), (66, 48), (48, 48)])
    over(g, flame, "O")
    for sg in (-1, 1):
        sp = poly_pts([(57, 45), (57 + sg * 22, 46), (57 + sg * 34, 47), (57 + sg * 22, 48), (57, 48)])
        over(g, sp, "O")
        core = poly_pts([(57, 46), (57 + sg * 14, 46.5), (57 + sg * 20, 47.2), (57, 47.6)])
        over(g, core, "y")
    for (rx, ry, ch) in ((36, 12, "a"), (37, 12.5, "O"), (50, 17, "o"), (58, 20, "~o")):
        for (x, y) in arc(57, 48, rx, ry, 180, 360, 1.3):
            if y < 48:
                over(g, {(x, y)}, ch)
    glow(g, {"O", "y", "a"}, [(1.4, "~o"), (2.8, "~O")])
    for k, (x, y) in enumerate(((16, 42), (24, 36), (92, 36), (102, 42), (10, 46))):
        for p in poly_line(bolt((x, y), (x + 4, y - 4), 2, 3, k)):
            over(g, {p}, "a")
    for (x, y) in ((20, 24), (30, 12), (88, 18), (96, 26), (82, 10)):
        g.rect(x, y, x + 1, y + 1, "3")
        g.set(x, y, "4")
    return g


# ------------------------------------------------------------------ main ---
CELLS = [
    cyber_bow, flame_on, twin_katanas, iaido_dash, emp_blaster, time_dilation,
    orbit_shards, seeker_missiles, shock_stomp, chain_lightning, cyber_heart, servo_legs,
    magnet_coil, nano_armor, heat_sink, overclock, repair_kit,
    piledriver, mirror_steel, hornet_drones, burner_stomp,  # v3.4: Chrome, Flyer
]


def make_cards():
    sheet = Image.new("RGBA", (CW * N_CELLS, CH), (0, 0, 0, 0))
    for i, fn in enumerate(CELLS):
        g = fn()
        assert (g.w, g.h) == (CW, CH), (fn.__name__, g.w, g.h)
        # the outermost columns stay empty, so a card drawn at a fractional
        # position never shows a sliver of the neighbouring cell
        g.rect(0, 0, 0, CH - 1, ".")
        g.rect(CW - 1, 0, CW - 1, CH - 1, ".")
        sheet.alpha_composite(g.image(), (i * CW, 0))
    return sheet


def preview(sheet, path, k=3, cols=3):
    """A contact sheet on card-coloured boards, k times bigger."""
    boards = [(22, 22, 30), (42, 11, 61), (43, 47, 58), (16, 33, 63), (46, 46, 46), (42, 11, 61)]
    rows = (N_CELLS + cols - 1) // cols
    pad = 8
    out = Image.new("RGBA", (cols * (CW * k + pad) + pad, rows * (CH * k + pad) + pad), (11, 4, 22, 255))
    for i in range(N_CELLS):
        cell = sheet.crop((i * CW, 0, (i + 1) * CW, CH)).resize((CW * k, CH * k), Image.NEAREST)
        x, y = pad + (i % cols) * (CW * k + pad), pad + (i // cols) * (CH * k + pad)
        bg = Image.new("RGBA", cell.size, boards[i % len(boards)] + (255,))
        bg.alpha_composite(cell)
        out.alpha_composite(bg, (x, y))
    out.save(path)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=IMG_DIR)
    ap.add_argument("--preview")
    args = ap.parse_args()
    sheet = make_cards()
    assert sheet.size == (CW * N_CELLS, CH)
    sheet.save(os.path.join(args.out, "cards.png"), optimize=True)
    print(f"wrote cards.png        {sheet.width}x{sheet.height}  ({N_CELLS} cells of {CW}x{CH})")
    if args.preview:
        preview(sheet, args.preview)


if __name__ == "__main__":
    main()
