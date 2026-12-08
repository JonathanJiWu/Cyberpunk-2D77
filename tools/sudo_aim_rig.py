#!/usr/bin/env python3
"""
Hackerman's aim rows (Cyberpunk 2D77 v3.5.6): his EMP Blaster follows the aim.

The artist painted one firing pose: the emitter level at his hip, his right
hand on its rear grip, his left hand on the U-bar. This tool cuts the 512x512
master of that frame into a 2D rig and poses it at 13 pitches, from straight
up (-90) to straight down (+90) in 15 degree steps, measured toward his facing:

  - the emitter turns about its rear grip, with his right hand on the grip.
    Aimed up, the grip rises toward his chest (beside his ear straight up),
    so the ring goes up past his face; aimed down, it stays at his hip
  - his right sleeve is the painted one, bent to the new wrist (two bones,
    the painted texture carried along them)
  - his left hand stays on the U-bar while it can reach; past that it slides
    back along the barrel, and where even that is out of reach (aimed
    nearly straight up or straight down) it drops behind him. His left arm
    is behind his body
  - his head is drawn last: aimed steeply up, the emitter passes behind it
    and his face stays clear
  - where the emitter and his hands covered his body, the jacket, the shirt,
    the belt and the jeans are filled in from the art around them

Level (row 6) is the painted attack row itself (img/hackerman3.png row 5).
Each row holds 5 frames: fire, recoil, pump, recover (the attack, like the
level row) and hold (the pose between shots, the lens cooled down). The game
mirrors the rows for facing left (js/player.js aimPose). The sheet is written
on img/hackerman3.png's own 256 colours (as the importer quantized it, with
the same 0.5 dithering), so the two sheets match and the level row stays
pixel for pixel his. No randomness: re-running writes a byte-identical PNG.

Usage:
    python3 tools/sudo_aim_rig.py                  # writes img/hackerman-aim.png,
                                                   # prints the anchors for js/database.js
    python3 tools/sudo_aim_rig.py --preview x.png  # also a 3x contact sheet
    python3 tools/sudo_aim_rig.py --hires x.png --angles=-90,-45 [--frame 4]
                                                   # the hi-res compositions (to check;
                                                   # the = keeps argparse off the minus)

Sheet: img/hackerman-aim.png, 5 x 13 frames of 112x144, facing right, feet at
(56, 139) like img/hackerman3.png. Row k is the pitch -90 + 15k.
"""

import argparse
import math
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "art/characters/sudo/source/extras/individual_frames/combat/attack_0_fire.png")
SHEET = os.path.join(ROOT, "img/hackerman3.png")
OUT = os.path.join(ROOT, "img/hackerman-aim.png")

FW, FH = 112, 144  # game frame
FEET = (56, 139)  # the feet in a game frame
ATTACK_ROW = 5  # hackerman3.png: the level attack, facing right
PITCHES = list(range(-90, 91, 15))
LEVEL = PITCHES.index(0)

# The 512x512 master sits on a 591x759 canvas at (80, 237); a box filter takes
# that canvas down to the 112x144 game frame. This matches the importer's own
# frame (tools/art_import.cjs) to within a few levels per channel.
CW, CH = 591, 759
OX, OY = 80, 237
SX, SY = FW / CW, FH / CH

# ------------------------------------------------------------------ the rig --
# Shapes and joints in the 512x512 master's pixels (x right, y down).
EMITTER = [  # the emitter, its keyboard, the U-bar and both handles (not the hose)
    (126, 300), (146, 288), (200, 283), (203, 262), (236, 260), (240, 282),
    (300, 282), (316, 280), (321, 238), (318, 214), (328, 203),
    (392, 200), (404, 214), (414, 234), (426, 240), (446, 252), (460, 280),
    (468, 312), (462, 350), (446, 378), (414, 394), (376, 394), (346, 380),
    (334, 364), (318, 352), (284, 350), (279, 386), (240, 394), (166, 400),
    (159, 398), (156, 352), (146, 348), (128, 346), (122, 322),
]
RIGHT_HAND = [  # on the rear grip: part of the emitter piece
    (156, 262), (166, 250), (190, 248), (210, 256), (222, 268), (224, 284),
    (216, 296), (200, 302), (178, 302), (160, 294), (152, 280),
]
LEFT_HAND = [  # on the U-bar
    (334, 214), (346, 200), (366, 196), (388, 198), (400, 210), (402, 228),
    (394, 242), (376, 250), (352, 254), (338, 250), (330, 232),
]
RIGHT_SLEEVE = [  # shoulder to cuff: the texture the rig bends
    (106, 176), (128, 160), (160, 156), (176, 168), (174, 200), (168, 236),
    (176, 250), (170, 266), (150, 270), (128, 262), (110, 242), (102, 206),
]
RIGHT_CAP = [  # the top of his right shoulder, drawn over the sleeve's root
    (108, 176), (126, 160), (158, 154), (178, 166), (178, 192), (160, 202),
    (132, 204), (112, 196),
]
LEFT_SLEEVE = [  # his left forearm, out from behind the jacket to the cuff
    (306, 200), (326, 190), (338, 198), (348, 214), (344, 240), (336, 256),
    (320, 256), (312, 236), (302, 222), (300, 208),
]
HEAD = [  # hair, face and ears, down to the jaw (the collar stays with the body)
    (206, 66), (216, 50), (234, 38), (256, 28), (282, 28), (304, 34),
    (322, 44), (336, 60), (341, 80), (340, 98), (332, 112), (328, 128),
    (320, 140), (313, 152), (306, 164), (294, 171), (278, 171), (262, 165),
    (250, 157), (241, 147), (232, 138), (220, 132), (210, 117), (203, 100),
    (201, 84),
]
# The body behind the emitter and his hands, filled where they leave it:
HIPS = [  # belt, crotch and the tops of both thighs
    (146, 283), (322, 279), (327, 300), (327, 332), (321, 356), (313, 372),
    (276, 373), (266, 361), (254, 353), (240, 357), (222, 370), (200, 384),
    (178, 396), (162, 405), (138, 402), (118, 386), (112, 360), (120, 330),
    (134, 302),
]
JACKET = [  # the jacket's lower front and the shirt above the belt (under his right hand)
    (150, 236), (230, 236), (300, 246), (322, 279), (146, 283), (140, 260),
]
SIDE = [  # his jacket's side behind his right sleeve
    (104, 172), (130, 156), (168, 160), (176, 200), (172, 240), (176, 258),
    (152, 274), (120, 266), (100, 230), (98, 200),
]
JACKET_EDGE = [  # the front edge of his jacket, where his left forearm comes out of it
    (298, 196), (316, 190), (322, 212), (321, 238), (316, 258), (304, 258), (300, 230),
]
BELT_Y = 284  # the belt's top edge (it runs level, 12 px tall)
BUCKLE_X = (252, 268)

GRIP = (212, 282)  # the rear grip in his right hand: the emitter's pivot
UBAR = (362, 226)  # the U-bar under his left hand
RIGHT_WRIST = (156, 262)  # where the right sleeve meets the hand
LEFT_WRIST = (338, 236)
RIGHT_SHOULDER = (128, 176)
RIGHT_ELBOW = (137, 220)  # the painted sleeve's bones: shoulder, elbow, wrist
LEFT_SHOULDER = (306, 192)
LEFT_ARM = (62, 58)  # upper arm, forearm (px): the left arm is behind the body
MUZZLE = (408, 313)  # the lens centre, where the blast leaves
KEYS = (247, 320)  # the circuit board on the barrel, where the readout floats
LENS = ((407, 320), (35, 50))  # the white-hot lens: centre, radii (the emitter's frame)
HOSE_FROM = (112, 324)  # the hose leaves the backpack...
HOSE_END = (128, 318)  # ...and plugs into the emitter's rear cap
GLASSES = (274.9, 117.3)  # the near lens of his glasses (its glare's centre): the idle glint's spot

# The poses: where the rear grip goes at each pitch (- up, + down), the rest of
# the emitter turning about it. Between keys the path is smooth.
GRIP_KEYS = [
    (-90, (200, 162)), (-75, (212, 190)), (-60, (226, 214)), (-45, (232, 228)),
    (-30, (224, 248)), (-15, (216, 266)), (0, GRIP), (15, (210, 276)),
    (30, (206, 264)), (45, (200, 250)), (60, (194, 240)), (75, (188, 236)),
    (90, (184, 236)),
]
# where his left hand may hold the emitter, U-bar first (the emitter's frame)
LEFT_HOLDS = [UBAR, (340, 222), (318, 230), (296, 236), (276, 238)]
LEFT_REACH = 116
# the frames: fire, recoil, pump, recover, hold: (kick up in degrees, pulled
# back along the barrel in px, how hot the lens is)
FRAMES = [(0, 0, 1.0), (-9, 14, 1.0), (-4, 7, 0.4), (0, 2, 0.0), (0, 0, 0.0)]
# the level row is the painted attack row: its anchors are the ones the
# importer measured on it (js/database.js, Sudo's art.fx: muzzles, keys)
LEVEL_MUZZLES = [[36.7, -34.7], [37.5, -49.3], [31.2, -39.7], [26.1, -24.7]]
LEVEL_KEYS = [6.1, -33.4]


def lerp_keys(keys, x):
    ks = sorted(keys)
    if x <= ks[0][0]:
        return ks[0][1]
    if x >= ks[-1][0]:
        return ks[-1][1]
    for (a, va), (b, vb) in zip(ks, ks[1:]):
        if a <= x <= b:
            t = (x - a) / (b - a)
            t = t * t * (3 - 2 * t)
            return tuple(u + (v - u) * t for u, v in zip(va, vb))


def rot(v, deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return (v[0] * c - v[1] * s, v[0] * s + v[1] * c)


def add(a, b):
    return (a[0] + b[0], a[1] + b[1])


def sub(a, b):
    return (a[0] - b[0], a[1] - b[1])


def dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def cross(a, b):
    return a[0] * b[1] - a[1] * b[0]


# ------------------------------------------------------------ pixel helpers --
# Images are float32 arrays (CH, CW, 4), premultiplied alpha, on the canvas.

def canvas_pt(p):
    return (p[0] + OX, p[1] + OY)


def poly_mask(poly):
    """A hard-edged mask: the pieces and the holes they leave fit exactly
    (the turned pieces are smoothed by the sampling, and the box filter
    smooths everything on the way down)."""
    m = Image.new("L", (CW, CH), 0)
    ImageDraw.Draw(m).polygon([(x + OX, y + OY) for x, y in poly], fill=255)
    return (np.asarray(m) > 127).astype(np.float32)


def load_master():
    im = Image.open(SRC).convert("RGBA")
    a = np.asarray(im).astype(np.float32) / 255
    pm = np.dstack([a[..., :3] * a[..., 3:4], a[..., 3:4]])
    out = np.zeros((CH, CW, 4), np.float32)
    h, w = min(im.height, CH - OY), min(im.width, CW - OX)  # (its last column is empty)
    out[OY:OY + h, OX:OX + w] = pm[:h, :w]
    return out


def over(dst, src):
    return src + dst * (1 - src[..., 3:4])


def masked(img, m):
    return img * m[..., None]


def sample(img, xs, ys):
    """Bilinear lookup of img at float coords (transparent outside)."""
    h, w = img.shape[:2]
    x0 = np.floor(xs).astype(np.int64)
    y0 = np.floor(ys).astype(np.int64)
    fx = (xs - x0).astype(np.float32)[..., None]
    fy = (ys - y0).astype(np.float32)[..., None]
    out = np.zeros(xs.shape + (4,), np.float32)
    for dx, dy, wgt in ((0, 0, (1 - fx) * (1 - fy)), (1, 0, fx * (1 - fy)), (0, 1, (1 - fx) * fy), (1, 1, fx * fy)):
        X, Y = x0 + dx, y0 + dy
        ok = (X >= 0) & (Y >= 0) & (X < w) & (Y < h)
        v = np.zeros(xs.shape + (4,), np.float32)
        v[ok] = img[Y[ok], X[ok]]
        out += v * wgt
    return out


GY, GX = np.mgrid[0:CH, 0:CW].astype(np.float32)


def resize_f(a, w, h):
    return np.asarray(Image.fromarray(np.ascontiguousarray(a, np.float32), "F").resize((w, h), Image.BILINEAR))


def pullpush(rgb, w):
    """Every pixel's colour, filled smoothly in from the known ones (weights
    w, 0..1) by the pull-push pyramid: halve, average, then fill each level's
    gaps from the level below. rgb: straight colours (CH, CW, 3)."""
    levels = []
    c = rgb * w[..., None]
    ww = w.astype(np.float32)
    while min(ww.shape) > 2:
        levels.append((c, ww))
        h, wd = ww.shape
        h2, w2 = (h + 1) // 2, (wd + 1) // 2
        cp = np.zeros((h2 * 2, w2 * 2, 3), np.float32)
        wp = np.zeros((h2 * 2, w2 * 2), np.float32)
        cp[:h, :wd] = c
        wp[:h, :wd] = ww
        c = cp.reshape(h2, 2, w2, 2, 3).sum(axis=(1, 3))
        ww = wp.reshape(h2, 2, w2, 2).sum(axis=(1, 3))
        k = 1 / np.maximum(ww, 1)  # a weight saturates at 1
        c = c * k[..., None]
        ww = ww * k
    for cl, wl in reversed(levels):
        h, wd = wl.shape
        up_c = np.dstack([resize_f(c[..., i], wd, h) for i in range(3)])
        c = cl + (1 - wl)[..., None] * up_c
        ww = wl + (1 - wl) * resize_f(ww, wd, h)
    return c / np.maximum(ww, 1e-6)[..., None]


def place(img, pivot, to, deg):
    """img turned by deg about pivot (master px), the pivot moved to `to`."""
    p, t = canvas_pt(pivot), canvas_pt(to)
    a = math.radians(-deg)  # the inverse turn: canvas -> source
    c, s = math.cos(a), math.sin(a)
    dx, dy = GX - t[0], GY - t[1]
    return sample(img, p[0] + dx * c - dy * s, p[1] + dx * s + dy * c)


def ik(s, w, l1, l2, sign):
    """The elbow of a 2-bone arm from shoulder s to wrist w, on the side of
    s->w given by sign (+: cross(w - s, e - s) > 0). Past full reach both
    bones stretch alike (returned as the scale)."""
    d = max(1e-3, dist(s, w))
    k = max(1.0, d / (l1 + l2 - 1e-3))
    l1, l2 = l1 * k, l2 * k
    d = max(d, abs(l1 - l2) + 1e-3)
    base = math.atan2(w[1] - s[1], w[0] - s[0])
    A = math.acos(max(-1.0, min(1.0, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))))
    for ang in (base + A, base - A):
        e = (s[0] + l1 * math.cos(ang), s[1] + l1 * math.sin(ang))
        if cross(sub(w, s), sub(e, s)) * sign >= 0:
            return e, k
    return e, k


# ----------------------------------------------------------------- the rig --
class Rig:
    def __init__(self):
        A = load_master()
        self.A = A
        m = {name: poly_mask(poly) for name, poly in [
            ("E", EMITTER), ("RH", RIGHT_HAND), ("LH", LEFT_HAND), ("RS", RIGHT_SLEEVE),
            ("CAP", RIGHT_CAP), ("LS", LEFT_SLEEVE), ("HEAD", HEAD), ("HIPS", HIPS),
            ("JACKET", JACKET), ("SIDE", SIDE), ("EDGE", JACKET_EDGE)]}
        self.m = m
        # the emitter with his right hand; the U-bar's handle under his left
        # hand painted back in (a dark bar)
        rgb = np.where(A[..., 3:4] > 1e-4, A[..., :3] / np.maximum(A[..., 3:4], 1e-4), 0)
        denim = (rgb[..., 2] > rgb[..., 0] + 0.1) & (rgb[..., 2] > rgb[..., 1] + 0.03) & (GY - OY > 340)
        m["E"] = m["E"] * (1 - denim)  # (never the jeans behind it)
        em = masked(A, np.clip(np.maximum(m["E"], m["RH"]) * (1 - m["LH"]), 0, 1))
        bar = Image.new("L", (CW * 4, CH * 4), 0)
        (x0, y0), (x1, y1) = canvas_pt((328, 230)), canvas_pt((392, 222))
        ImageDraw.Draw(bar).line([(x0 * 4, y0 * 4), (x1 * 4, y1 * 4)], fill=255, width=64)
        bar = np.asarray(bar.resize((CW, CH), Image.BOX)).astype(np.float32) / 255 * m["LH"]
        handle = np.zeros_like(A)
        handle[..., 0] = handle[..., 1] = 0.15 * bar
        handle[..., 2] = 0.17 * bar
        handle[..., 3] = bar
        self.emitter_hot = over(handle, em)
        self.emitter_cool = self.cool_lens(self.emitter_hot)
        self.left_hand = masked(A, m["LH"])
        self.head = masked(A, m["HEAD"])
        self.cap = masked(A, m["CAP"])
        self.sleeve_src = masked(A, m["RS"])
        self.body = self.make_body()

    # The lens, white hot as he fires; cooled it's the idle frames' dark
    # green core inside a ring of green LEDs
    def cool_lens(self, em):
        (cx, cy), (rx, ry) = LENS
        cx, cy = canvas_pt((cx, cy))
        r = np.sqrt(((GX - cx) / rx) ** 2 + ((GY - cy) / ry) ** 2)
        core = np.array([0.03, 0.13, 0.08], np.float32)
        led = np.array([0.30, 0.95, 0.45], np.float32)
        t = np.clip((r - 0.5) / 0.45, 0, 1)
        t = t * t * (3 - 2 * t)
        col = core * (1 - t[..., None]) + led * t[..., None]
        ring = np.exp(-((r - 0.3) / 0.06) ** 2)[..., None]  # the focusing core's rim
        col = col * (1 - ring * 0.6) + np.array([0.22, 0.30, 0.27], np.float32) * ring * 0.6
        lum = em[..., :3].mean(axis=2)
        a = em[..., 3]
        hot = np.clip((lum / np.maximum(a, 1e-4) - 0.55) / 0.35, 0, 1)  # only the glare
        w = (np.clip((1.02 - r) / 0.08, 0, 1) * hot * a)[..., None]
        out = em.copy()
        out[..., :3] = em[..., :3] * (1 - w) + col * a[..., None] * w
        return out

    def make_body(self):
        """His body without the emitter, his hands and sleeves: where they
        were, the jacket, the shirt, the belt and the jeans, filled in."""
        A, m = self.A, self.m
        cut = np.clip(np.maximum.reduce([m["E"], m["RH"], m["LH"], m["RS"], m["LS"]]), 0, 1)
        cut = np.maximum(cut, ((GX - OX > 345) & (GY - OY < 440)).astype(np.float32))  # (only the emitter is out there)
        body = masked(A, (1 - cut) * (1 - m["HEAD"]) * (1 - m["CAP"]))  # (the head and the cap go on top)
        rgb = np.where(A[..., 3:4] > 1e-4, A[..., :3] / np.maximum(A[..., 3:4], 1e-4), 0)
        open_ = (A[..., 3] > 0.5) & (cut < 0.02)  # painted pixels the rig never moves
        xb, yb = GX - OX, GY - OY

        def box(x0, y0, x1, y1):
            return (xb >= x0) & (xb < x1) & (yb >= y0) & (yb < y1)

        def seam(points, width):
            """1 on a polyline, fading out over `width` px."""
            d = np.full(GX.shape, np.inf, np.float32)
            for a, b in zip(points, points[1:]):
                v = sub(b, a)
                L2 = max(1e-6, v[0] ** 2 + v[1] ** 2)
                t = np.clip(((xb - a[0]) * v[0] + (yb - a[1]) * v[1]) / L2, 0, 1)
                d = np.minimum(d, np.hypot(xb - a[0] - t * v[0], yb - a[1] - t * v[1]))
            return np.exp(-((d / width) ** 2))

        # the jeans: the colours of the thighs around, carried smoothly in;
        # a seam down the fly into the crotch, the inner thighs in shadow, the
        # light from the top left
        lum = rgb.mean(axis=2)
        jeans = open_ & (rgb[..., 2] > rgb[..., 0] + 0.08) & (lum > 0.2) & box(60, 300, 360, 470)
        hips = m["HIPS"] * cut
        denim = pullpush(rgb, jeans.astype(np.float32))
        crotch = [(250, BELT_Y + 12), (253, 352)]
        inner = [(222, 370), (240, 357), (254, 353), (266, 361), (276, 373)]
        shade = 1 - 0.3 * np.maximum(seam(crotch, 5), seam(inner, 12))
        shade *= 1 - 0.1 * np.clip((yb - BELT_Y) / 80, 0, 1)
        shade *= 1 + 0.12 * np.clip((246 - xb) / 100, 0, 1) * np.clip((330 - yb) / 40, 0, 1)
        denim = denim * shade[..., None]
        # the belt and its buckle
        belt = box(0, BELT_Y, CW, BELT_Y + 12)
        denim[belt] = (0.08, 0.065, 0.06)
        denim[belt & box(0, BELT_Y, CW, BELT_Y + 2)] = (0.17, 0.15, 0.14)
        buckle = box(BUCKLE_X[0], BELT_Y + 1, BUCKLE_X[1], BELT_Y + 11)
        denim[buckle] = (0.60, 0.61, 0.66)
        denim[box(BUCKLE_X[0] + 3, BELT_Y + 4, BUCKLE_X[1] - 3, BELT_Y + 8)] = (0.10, 0.10, 0.12)
        # the jacket and the shirt under his right hand, from the leather and
        # cotton around; his jacket's side under the sleeve, in its shadow;
        # the edge of his jacket where his left forearm came out of it
        jacket = m["JACKET"] * cut * (yb < BELT_Y)
        leather = open_ & (lum < 0.3)
        cloth = pullpush(rgb, (leather & box(130, 200, 330, BELT_Y)).astype(np.float32)) * 0.9
        side = m["SIDE"] * cut * (1 - m["JACKET"])
        dark = pullpush(rgb, (leather & box(80, 140, 210, 300)).astype(np.float32)) * 0.8
        edge = m["EDGE"] * cut
        flap = pullpush(rgb, (leather & box(260, 180, 330, 270)).astype(np.float32))
        filled = np.zeros_like(A)
        for col, a in ((denim, hips), (cloth, jacket), (dark, side), (flap, edge)):
            a = np.clip(a, 0, 1)[..., None]
            filled = over(filled, np.dstack([col * a, a]))
        body = over(filled, body)
        # an ink line where the filling meets the open background (the art's outline)
        fa = filled[..., 3]
        bga = Image.fromarray(((body[..., 3] < 0.25) * 255).astype(np.uint8), "L").filter(ImageFilter.MaxFilter(5))
        line = (np.asarray(bga) > 0) & (fa > 0.5)
        ink = np.zeros_like(A)
        ink[..., :3] = (0.04, 0.05, 0.09)
        ink[..., 3] = 1
        return over(body, ink * (line * 0.9)[..., None])

    # His right sleeve, bent: each pixel near the new bones finds its spot on
    # the painted bones, in the frame of the nearer bone: the same share along
    # it (past either end, the same distance past it) and the same offset across
    def sleeve(self, s, e, w):
        src = [(RIGHT_SHOULDER, RIGHT_ELBOW), (RIGHT_ELBOW, RIGHT_WRIST)]
        dst = [(s, e), (e, w)]
        best_d = np.full(GX.shape, np.inf, np.float32)
        sx = np.zeros(GX.shape, np.float32)
        sy = np.zeros(GX.shape, np.float32)
        x = GX - OX
        y = GY - OY
        for (a0, b0), (a1, b1) in zip(src, dst):
            L1 = max(1e-6, dist(a1, b1))
            e1 = ((b1[0] - a1[0]) / L1, (b1[1] - a1[1]) / L1)
            L0 = dist(a0, b0)
            e0 = ((b0[0] - a0[0]) / L0, (b0[1] - a0[1]) / L0)
            u = (x - a1[0]) * e1[0] + (y - a1[1]) * e1[1]  # along the bone
            v = -(x - a1[0]) * e1[1] + (y - a1[1]) * e1[0]  # across it
            uc = np.clip(u, 0, L1)
            d = np.hypot(u - uc, v)  # the distance to the bone
            u0 = np.where(u < 0, u, np.where(u > L1, L0 + (u - L1), u * L0 / L1))
            px = a0[0] + u0 * e0[0] - v * e0[1]
            py = a0[1] + u0 * e0[1] + v * e0[0]
            closer = d < best_d
            best_d = np.where(closer, d, best_d)
            sx = np.where(closer, px, sx)
            sy = np.where(closer, py, sy)
        near = best_d < 48
        out = np.zeros_like(self.A)
        out[near] = sample(self.sleeve_src, sx[near] + OX, sy[near] + OY)
        return out

    def left_arm(self, wrist):
        """His left sleeve (behind his body): leather, lit from the top left."""
        e, _ = ik(LEFT_SHOULDER, wrist, LEFT_ARM[0], LEFT_ARM[1], +1)
        pts = [canvas_pt(p) for p in (LEFT_SHOULDER, e, wrist)]
        ss = 4
        layer = Image.new("RGBA", (CW * ss, CH * ss), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        P = [(x * ss, y * ss) for x, y in pts]
        for grow, col in ((8, (8, 8, 12, 255)), (0, (26, 26, 34, 255))):
            for (a, b), wd in zip(zip(P, P[1:]), (26, 22)):
                d.line([a, b], fill=col, width=(wd + grow) * ss)
            for p, wd in zip(P, (26, 24, 22)):
                r = (wd + grow) / 2 * ss
                d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=col)
        for (a, b), wd in zip(zip(P, P[1:]), (26, 22)):
            ang = math.atan2(b[1] - a[1], b[0] - a[0])
            n = (math.sin(ang), -math.cos(ang))
            if n[1] > 0:
                n = (-n[0], -n[1])
            o = (n[0] * wd * 0.22 * ss, n[1] * wd * 0.22 * ss)
            d.line([add(a, o), add(b, o)], fill=(96, 96, 112, 255), width=4 * ss)
            o = (-n[0] * wd * 0.4 * ss, -n[1] * wd * 0.4 * ss)
            d.line([add(a, o), add(b, o)], fill=(120, 230, 150, 200), width=2 * ss)  # the green rim
        a = np.asarray(layer.resize((CW, CH), Image.BOX)).astype(np.float32) / 255
        return np.dstack([a[..., :3] * a[..., 3:4], a[..., 3:4]])

    def hose(self, end, phi):
        """The ribbed hose from the backpack to the emitter's rear cap: it
        hangs from the pack and comes out of the cap backward."""
        L = dist(HOSE_FROM, end)
        p0, p3 = canvas_pt(HOSE_FROM), canvas_pt(end)
        p1 = add(p0, (0, 0.35 * L))
        p2 = add(p3, rot((-0.35 * L, 0.1 * L), phi))
        pts = []
        for i in range(41):
            t = i / 40
            u = 1 - t
            pts.append(tuple(u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * d for a, b, c, d in zip(p0, p1, p2, p3)))
        ss = 4
        layer = Image.new("RGBA", (CW * ss, CH * ss), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        P = [(x * ss, y * ss) for x, y in pts]
        for wd, col in ((18, (10, 10, 13, 255)), (12, (30, 31, 36, 255))):
            d.line(P, fill=col, width=wd * ss, joint="curve")
            for q in (P[0], P[-1]):
                r = wd / 2 * ss
                d.ellipse([q[0] - r, q[1] - r, q[0] + r, q[1] + r], fill=col)
        run = 0.0
        for a, b in zip(P, P[1:]):  # a rib every 7 px
            seg = dist(a, b) / ss
            n = ((b[1] - a[1]) / max(seg * ss, 1e-6), -(b[0] - a[0]) / max(seg * ss, 1e-6))
            while run < seg:
                c = (a[0] + (b[0] - a[0]) * run / max(seg, 1e-6), a[1] + (b[1] - a[1]) * run / max(seg, 1e-6))
                d.line([(c[0] - n[0] * 6 * ss, c[1] - n[1] * 6 * ss), (c[0] + n[0] * 6 * ss, c[1] + n[1] * 6 * ss)], fill=(64, 64, 72, 255), width=2 * ss)
                run += 7
            run -= seg
        arr = np.asarray(layer.resize((CW, CH), Image.BOX)).astype(np.float32) / 255
        return np.dstack([arr[..., :3] * arr[..., 3:4], arr[..., 3:4]])

    def pose(self, pitch, frame=0):
        """The hi-res composition at `pitch` (deg, - up) for attack frame
        `frame` (0 fire .. 4 hold), with its anchors (master px)."""
        kick, back, heat = FRAMES[frame]
        phi = pitch + kick
        g = lerp_keys(GRIP_KEYS, pitch)
        g = sub(g, rot((back, 0), phi))  # the recoil pulls it back along the barrel
        emitter = self.emitter_hot if heat >= 1 else self.emitter_cool if heat <= 0 else self.emitter_hot * heat + self.emitter_cool * (1 - heat)
        at = lambda p: add(g, rot(sub(p, GRIP), phi))  # an emitter point, posed
        # his left hand: the first hold it reaches, U-bar first. Aimed steeply
        # up the emitter is behind his head: his hand reaches for it there
        lw_off = sub(LEFT_WRIST, UBAR)  # his wrist from where he grips (the emitter's frame)
        wrist_at = lambda h: at(add(h, lw_off))
        hold = next((h for h in LEFT_HOLDS if dist(LEFT_SHOULDER, wrist_at(h)) <= LEFT_REACH), None)
        if hold is not None:
            lgrip, lwrist, left = at(hold), wrist_at(hold), "on"
        else:
            want = min((wrist_at(h) for h in LEFT_HOLDS), key=lambda w: dist(LEFT_SHOULDER, w))
            v = sub(want, LEFT_SHOULDER)
            k = LEFT_REACH / max(1e-6, math.hypot(*v))
            lwrist = add(LEFT_SHOULDER, (v[0] * k, v[1] * k))
            lgrip = sub(lwrist, rot(lw_off, phi))
            left = "behind"
        # his right arm
        rwrist = at(RIGHT_WRIST)
        l1 = dist(RIGHT_SHOULDER, RIGHT_ELBOW)
        l2 = dist(RIGHT_ELBOW, RIGHT_WRIST)
        sign = 1 if cross(sub(RIGHT_WRIST, RIGHT_SHOULDER), sub(RIGHT_ELBOW, RIGHT_SHOULDER)) > 0 else -1
        relbow, stretch = ik(RIGHT_SHOULDER, rwrist, l1, l2, sign)

        img = self.left_arm(lwrist)
        lh = place(self.left_hand, UBAR, lgrip, phi)
        if left == "behind":
            img = over(img, lh)
        img = over(img, self.body)
        img = over(img, self.hose(at(HOSE_END), phi))
        img = over(img, place(emitter, GRIP, g, phi))
        if left == "on":
            img = over(img, lh)
        img = over(img, self.sleeve(RIGHT_SHOULDER, relbow, rwrist))
        img = over(img, self.cap)
        img = over(img, self.head)
        anchors = {"muzzle": at(MUZZLE), "keys": at(KEYS), "stretch": stretch,
                   "reach": dist(LEFT_SHOULDER, lwrist), "left": left}
        return img, anchors


def to_game(img):
    """The canvas down to a 112x144 game frame (straight alpha, 8-bit)."""
    pm = Image.fromarray((np.clip(img, 0, 1) * 255).round().astype(np.uint8), "RGBA")
    small = np.asarray(pm.resize((FW, FH), Image.BOX)).astype(np.float32) / 255
    a = small[..., 3:4]
    rgb = np.where(a > 1e-4, small[..., :3] / np.maximum(a, 1e-4), 0)
    out = np.dstack([np.clip(rgb, 0, 1), a])
    out[..., 3] = np.where(out[..., 3] < 2 / 255, 0, out[..., 3])
    return Image.fromarray((out * 255).round().astype(np.uint8), "RGBA")


def game_anchor(p):
    """A master point as the game's [dx, dy] from the feet (facing right)."""
    c = canvas_pt(p)
    return [round(c[0] * SX - FEET[0], 1), round(c[1] * SY - FEET[1], 1)]


def build(rig, pitches=PITCHES):
    """The sheet, and per row the muzzle of each frame and the keys."""
    sheet = Image.new("RGBA", (FW * 5, FH * len(PITCHES)), (0, 0, 0, 0))
    painted = Image.open(SHEET).convert("RGBA")
    muzzles, keys, notes = [], [], []
    for k, pitch in enumerate(PITCHES):
        row_m, row_k = [], None
        for f in range(5):
            if pitch == 0:  # level: the painted attack row; its hold is the firing frame, cooled
                if f < 4:
                    tile = painted.crop((f * FW, ATTACK_ROW * FH, (f + 1) * FW, (ATTACK_ROW + 1) * FH))
                else:
                    tile = to_game(rig.cool_lens(rig.A))
                sheet.paste(tile, (f * FW, k * FH))
                row_m.append(LEVEL_MUZZLES[min(f, 3) if f < 4 else 0])
                row_k = LEVEL_KEYS
                continue
            if pitch not in pitches:
                row_m.append(None)
                continue
            img, an = rig.pose(pitch, f)
            sheet.paste(to_game(img), (f * FW, k * FH))
            row_m.append(game_anchor(an["muzzle"]))
            if f == 0:
                row_k = game_anchor(an["keys"])
                notes.append((pitch, an))
        muzzles.append(row_m)
        keys.append(row_k)
    return sheet, muzzles, keys, notes


def sheet_palette(path):
    """A palette PNG's colours as straight RGBA, (n, 4) floats 0-255."""
    im = Image.open(path)
    rgb = np.array(im.getpalette(), np.float32).reshape(-1, 3)
    alpha = np.full(len(rgb), 255, np.float32)
    t = im.info.get("transparency")
    if isinstance(t, bytes):
        alpha[: len(t)] = np.frombuffer(t, np.uint8)
    elif isinstance(t, int):
        alpha[t] = 0
    return np.hstack([rgb, alpha[:, None]])


def to_palette(sheet, pal, exact=(), dither=0.5):
    """The RGBA sheet as palette indices into `pal` (his painted sheet's
    colours, so the two sheets match): each pixel the nearest entry by
    premultiplied colour plus alpha (as tools/art_import.cjs measures), the
    error diffused (Floyd-Steinberg x `dither`, the importer's 0.5 for his
    sheet) within its frame. Clear pixels stay clear. `exact`: (col, row)
    frames copied from the painted sheet, mapped back to their own entries."""
    src = np.asarray(sheet.convert("RGBA")).astype(np.float32)
    ppal = np.hstack([pal[:, :3] * pal[:, 3:4] / 255, pal[:, 3:4]])
    clear = int(np.argmin(pal[:, 3]))
    own = {tuple(int(v) for v in c): i for i, c in reversed(list(enumerate(pal)))}
    out = np.full(src.shape[:2], clear, np.uint8)
    for ty in range(0, src.shape[0], FH):
        for tx in range(0, src.shape[1], FW):
            tile = src[ty:ty + FH, tx:tx + FW]
            idx = out[ty:ty + FH, tx:tx + FW]
            if (tx // FW, ty // FH) in exact:
                for y, x in zip(*np.nonzero(tile[..., 3] > 0)):
                    idx[y, x] = own[tuple(int(v) for v in tile[y, x])]
                continue
            pm = np.dstack([tile[..., :3] * tile[..., 3:4] / 255, tile[..., 3:4]])
            for y in range(FH):
                for x in range(FW):
                    if tile[y, x, 3] == 0:
                        continue
                    v = np.clip(pm[y, x], 0, 255)
                    v[:3] = np.minimum(v[:3], v[3])
                    k = int(((ppal - v) ** 2).sum(1).argmin())
                    idx[y, x] = k
                    e = (v - ppal[k]) * dither
                    if x + 1 < FW:
                        pm[y, x + 1] += e * 7 / 16
                    if y + 1 < FH:
                        if x > 0:
                            pm[y + 1, x - 1] += e * 3 / 16
                        pm[y + 1, x] += e * 5 / 16
                        if x + 1 < FW:
                            pm[y + 1, x + 1] += e * 1 / 16
    return out


def save_sheet(sheet, path, exact):
    """Write the sheet as a palette PNG on his painted sheet's colours."""
    pal = sheet_palette(SHEET)
    im = Image.fromarray(to_palette(sheet, pal, exact), "P")
    im.putpalette([int(v) for v in pal[:, :3].reshape(-1)])
    alpha = bytes(int(v) for v in pal[:, 3])
    last = max((i for i, a in enumerate(alpha) if a < 255), default=-1)
    im.save(path, optimize=True, transparency=alpha[: last + 1])


def js_block(muzzles, keys, glint):
    """The art.aim entry for js/database.js (Sudo's art). glint: his near
    lens in the hold frames (the firing stance holds his head lower than
    the idle; the head is the same in every aim)."""
    fmt = lambda v: "null" if v is None else f"[{v[0]}, {v[1]}]"
    lines = ['      aim: {',
             f'        img: "hackermanAim", rows: [0, 0], flip: true, n: {len(PITCHES)}, from: {PITCHES[0]}, step: {PITCHES[1] - PITCHES[0]}, hold: 4,',
             '        muzzles: [']
    for pitch, row in zip(PITCHES, muzzles):
        lines.append(f'          [{", ".join(fmt(v) for v in row)}], // {pitch:+d}')
    lines.append('        ],')
    lines.append(f'        keys: [{", ".join(fmt(v) for v in keys)}],')
    lines.append(f'        glint: {fmt(glint)},')
    lines.append('      },')
    return "\n".join(lines)


def preview(sheet, path, z=3):
    rows = sheet.height // FH
    out = Image.new("RGBA", (5 * FW * z, rows * FH * z), (34, 34, 54, 255))
    big = sheet.resize((sheet.width * z, sheet.height * z), Image.NEAREST)
    out.alpha_composite(big)
    d = ImageDraw.Draw(out)
    for k in range(rows):
        d.text((4, k * FH * z + 4), f"{PITCHES[k]:+d}", fill=(255, 255, 0, 255))
    out.convert("RGB").save(path)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--preview", help="also write a 3x contact sheet here")
    ap.add_argument("--hires", help="write the hi-res compositions here (with --angles)")
    ap.add_argument("--angles", help="only these pitches, e.g. -90,-45 (a check: no sheet written)")
    ap.add_argument("--frame", type=int, default=0, help="the frame for --hires (0 fire .. 4 hold)")
    args = ap.parse_args()
    rig = Rig()
    if args.hires:
        angles = [int(a) for a in (args.angles or "-90,-45,0,45,90").split(",")]
        tiles = [rig.pose(a, args.frame)[0] for a in angles]
        out = Image.new("RGBA", (CW * len(tiles), CH), (34, 34, 54, 255))
        for i, t in enumerate(tiles):
            out.alpha_composite(Image.fromarray((np.clip(t, 0, 1) * 255).round().astype(np.uint8), "RGBA").convert("RGBA"), (i * CW, 0))
        out.convert("RGB").save(args.hires)
        return
    pitches = [int(a) for a in args.angles.split(",")] if args.angles else PITCHES
    sheet, muzzles, keys, notes = build(rig, pitches)
    if not args.angles:
        level = PITCHES.index(0)
        save_sheet(sheet, OUT, exact={(f, level) for f in range(4)})
        print(f"wrote {os.path.relpath(OUT, ROOT)} ({sheet.width}x{sheet.height}, {os.path.getsize(OUT) // 1024} KB)")
    if args.preview:
        preview(sheet, args.preview)
    for pitch, an in notes:
        print(f"  {pitch:+3d}: right arm x{an['stretch']:.2f}, left hand {an['left']} (reach {an['reach']:.0f})")
    print("Sudo's art in js/database.js:")
    print(js_block(muzzles, keys, game_anchor(GLASSES)))


if __name__ == "__main__":
    main()
