#!/usr/bin/env python3
"""
Individual Contributor art for Cyberpunk 2D77 (v3.3): PAINE (techwear archer,
a compound bow that aims with the shot), TETSU (kasa, oni menpo, twin glowing
katanas) and SUDO (leather jacket, battery pack, EMP Blaster); v3.4 adds
CHROME (a heavy hitter: chrome cyberware, a platinum mohawk, the Piledriver
hydraulic hammer) and FLYER (a petite pilot in a jump-jet skiff with two
swivelling burner pods).

Each hero is a small 3D model made of signed-distance shapes (ellipsoids,
round cones, rounded boxes, capped cones, blended where flesh or cloth should
flow) hung on a posable skeleton. A frame is ray-marched at 3-4x, cel-shaded
with one fixed top-left key light, a rim light in the IC's colour and a little
ambient occlusion, then turned into pixel art: majority-vote downsampling,
cleanup of lone pixels, hand-placed face details, depth-tested 1px neon lines
and a 1px selective dark outline. One model for every pose keeps proportions
consistent between frames. Left-facing frames are the right-facing ones
mirrored, shaded so the light still lands top-left: props stay in the same
hand on screen and every effect anchor mirrors exactly.

Deterministic (no randomness, integer hashes only; frames render
independently, so --jobs doesn't change a byte): re-running writes
byte-identical PNGs. Needs Pillow and numpy.

Usage:
    python3 tools/art_ics.py                    # writes the PNGs into img/
    python3 tools/art_ics.py --only landing     # some of them (sheets, landing, or ICs: chrome,flyer)
    python3 tools/art_ics.py --preview DIR      # also writes enlarged previews to DIR
    python3 tools/art_ics.py --anchors          # prints CHARACTERS[id].art for js/database.js

Writes:
    widow3.png        480x2880 PAINE  24 rows x 6 frames of 80x120
    tetsu3.png        480x1200 TETSU  10 rows
    hackerman3.png    480x720  SUDO    6 rows
        rows: 0 front, 1 facing left, 2 facing right, 3 back (frame 0 looks up),
              4 attack facing left, 5 attack facing right
        cols: 0-3 run cycle (contact, passing, contact, passing), 4 idle, 5 airborne;
              attack rows: 0-3 (Paine: draw, full draw, release, recover at the
              level aim; Tetsu: the main blade's wind-up, cut, follow-through,
              recover, col 4 the Iaido Dash; Sudo: fire, recoil, pump, recover)
        Paine rows 6-14 / 15-23: the bow at 9 angles (straight up to straight
              down, 22.5 degrees apart), facing left / right
        Tetsu rows 6/7: the off-hand blade's swing, 8/9: the finisher (both)
        soles on y=113, outline on y=114 (drawn at -40, -115 like the old 32x48 x2.5)
    v3.4:
    chrome3.png       672x720  CHROME  6 rows x 6 frames of 112x120 (wider: the
                               hammer's swing); attack cols 0-3: wind-up,
                               overhead, SMASH (the ram fires into the street),
                               recover. Drawn centred on the feet (-56, -115).
    flyer3.png        480x960  FLYER   8 rows of 80x120; attack cols 0-3: the
                               "drones, fire!" command; rows 6/7 (left/right):
                               the Shock Stomp: rise, dive, SLAM, recover.
                               v3.5.3: no longer written: img/flyer3.png is
                               her painted art (art/characters/flyer,
                               tools/art_import.cjs). Her builders stay for
                               the model reference and her landing stand-in.
    hero-landing3.png 320x600  rows Paine / Tetsu / Sudo / Chrome / Flyer x 4
                               frames of 80x120: leap, impact, hold, rise
                               (facing right; Chrome's hammer stays inside 80)

The select busts (bust-<id>.png) and the 64px HUD portraits (portraits3.png)
now come from tools/art_portraits.cjs (2D character art). The low-poly bust
builders below stay as the model reference; `--only busts,portraits` skips
them rather than overwrite the new art.
"""

import argparse
import math
import os

import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG_DIR = os.path.join(ROOT, "img")


# =============================================================== vectors ====
def unit(v):
    v = np.asarray(v, dtype=np.float64)
    n = float(np.linalg.norm(v))
    return v / n if n > 1e-12 else v


def rot_x(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]], dtype=np.float64)


def rot_y(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], dtype=np.float64)


def rot_z(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]], dtype=np.float64)


def lerp(a, b, t):
    return np.asarray(a, float) * (1 - t) + np.asarray(b, float) * t


def basis_from(axis, up=(0, 1, 0)):
    """Rotation whose local x points along `axis` (y as close to `up` as possible)."""
    x = unit(axis)
    u = np.asarray(up, float)
    if abs(float(np.dot(x, unit(u)))) > 0.98:
        u = np.array([0.0, 0.0, 1.0])
    z = unit(np.cross(x, u))
    y = np.cross(z, x)
    return np.stack([x, y, z], axis=1)


class Frame:
    """Local -> world transform: p_world = R @ (p * s) + T."""

    def __init__(self, R=None, T=(0, 0, 0), s=1.0):
        self.R = np.eye(3) if R is None else np.asarray(R, dtype=np.float64)
        self.T = np.asarray(T, dtype=np.float64)
        self.s = float(s)

    def p(self, v):
        return self.R @ (np.asarray(v, dtype=np.float64) * self.s) + self.T

    def d(self, v):
        return self.R @ np.asarray(v, dtype=np.float64)

    def sub(self, R=None, T=(0, 0, 0), s=1.0):
        R = np.eye(3) if R is None else np.asarray(R, dtype=np.float64)
        return Frame(self.R @ R, self.p(T), self.s * s)


def ihash(i):
    """Deterministic integer hash -> [0, 1)."""
    i = np.asarray(i, dtype=np.int64) & 0xFFFFFFFF
    i = (i ^ (i >> 16)) * 0x45D9F3B & 0xFFFFFFFF
    i = (i ^ (i >> 16)) * 0x45D9F3B & 0xFFFFFFFF
    i = i ^ (i >> 16)
    return (i & 0xFFFF) / 65536.0


# ===================================================== distance functions ===
def sd_ell(P, c, r, A):
    q = (P - c) @ A
    q0 = q / r
    q1 = q / (r * r)
    k0 = np.sqrt((q0 * q0).sum(1))
    k1 = np.sqrt((q1 * q1).sum(1))
    return k0 * (k0 - 1.0) / np.maximum(k1, 1e-9)


def sd_cone(P, a, b, r1, r2):
    ba = b - a
    l2 = float(ba @ ba)
    rr = r1 - r2
    a2 = l2 - rr * rr
    il2 = 1.0 / l2
    pa = P - a
    y = pa @ ba
    z = y - l2
    w = pa * l2 - np.outer(y, ba)
    x2 = (w * w).sum(1)
    y2 = y * y * l2
    z2 = z * z * l2
    k = math.copysign(1.0, rr) * rr * rr * x2 if rr != 0 else np.zeros_like(x2)
    d1 = np.sqrt(x2 + z2) * il2 - r2
    d2 = np.sqrt(x2 + y2) * il2 - r1
    d3 = (np.sqrt(np.maximum(x2 * a2 * il2, 0)) + y * rr) * il2 - r1
    return np.where(np.sign(z) * a2 * z2 > k, d1, np.where(np.sign(y) * a2 * y2 < k, d2, d3))


def sd_box(P, c, half, A, rr):
    q = np.abs((P - c) @ A) - (half - rr)
    o = np.maximum(q, 0)
    return np.sqrt((o * o).sum(1)) + np.minimum(q.max(1), 0) - rr


def sd_plane(P, p0, n):
    return (P - p0) @ n


def sd_ccone(P, c, A, h, r1, r2, rr):
    """A capped cone (a kasa, a flared muzzle): axis = local y, from y=-h (radius
    r1) to y=+h (radius r2), centred on c, edges rounded by rr."""
    q = (P - c) @ A
    qx = np.sqrt(q[:, 0] ** 2 + q[:, 2] ** 2)
    qy = q[:, 1]
    k2x, k2y = r2 - r1, 2.0 * h
    cax = qx - np.minimum(qx, np.where(qy < 0, r1, r2))
    cay = np.abs(qy) - h
    t = np.clip(((r2 - qx) * k2x + (h - qy) * k2y) / (k2x * k2x + k2y * k2y), 0, 1)
    cbx = qx - r2 + k2x * t
    cby = qy - h + k2y * t
    sgn = np.where((cbx < 0) & (cay < 0), -1.0, 1.0)
    return sgn * np.sqrt(np.minimum(cax * cax + cay * cay, cbx * cbx + cby * cby)) - rr


def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def smax(a, b, k):
    return -smin(-a, -b, k)


# ============================================================== palette =====
PAL = {}
PAL_LIST = []


def pal(h):
    h = h.lower()
    if h not in PAL:
        PAL[h] = len(PAL_LIST)
        PAL_LIST.append((int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)))
    return PAL[h]


# Lights, in world space (x right, y up, z toward the viewer)
KEY = unit((-0.5, 0.66, 0.6))  # top-left key
RIMD = unit((0.95, 0.12, -0.3))  # the IC-coloured rim, from the right and behind
VIEW = np.array([0.0, 0.0, 1.0])
HALF = unit(KEY + VIEW)

MATS = [None]


class Mat:
    """A material: a dark-to-light ramp plus how light lands on it.

    kind: diffuse | leather (diffuse + a sharp sheen) | chrome (reflects a
    sky / horizon / street environment) | hair (strand highlights) | flat
    (emissive, unlit)."""

    def __init__(self, ramp, kind="diffuse", th=None, rim=None, outline=None, line=None, sheen=0.0, gloss=30,
                 ao=0.55, wrap=0.35, lineable=True, hi=None, bounce=None):
        self.ramp = np.array([pal(c) for c in ramp], dtype=np.int16)
        self.kind = kind
        n = len(ramp)
        if th is None:
            th = {1: [], 2: [0.45], 3: [0.3, 0.62], 4: [0.2, 0.45, 0.74], 5: [0.14, 0.36, 0.62, 0.86],
                  6: [0.12, 0.3, 0.5, 0.7, 0.88], 7: [0.1, 0.24, 0.4, 0.56, 0.72, 0.88]}[n]
        self.th = np.array(th, dtype=np.float64)
        self.rim = np.array([pal(c) for c in rim], dtype=np.int16) if rim else None
        self.outline = pal(outline) if outline else int(self.ramp[0])
        self.line = pal(line) if line else int(self.ramp[0])
        self.sheen = sheen
        self.gloss = gloss
        self.ao = ao
        self.wrap = wrap
        self.lineable = lineable
        self.hi = pal(hi) if hi else None
        self.bounce = pal(bounce) if bounce else None
        MATS.append(self)
        self.id = len(MATS) - 1


def shade(m, N, AO, T, S):
    """Palette index for each lit point of material m."""
    if m.kind == "flat":
        return np.full(len(N), m.ramp[-1], dtype=np.int16)
    nl = N @ KEY
    v = np.clip((nl + m.wrap) / (1 + m.wrap), 0, 1)
    v = v * (1 - m.ao * AO)
    if m.kind == "chrome":
        # reflect the view ray: bright sky, a dark horizon band, a dim street
        ry = 2 * N[:, 2] * N[:, 1]
        rx = 2 * N[:, 2] * N[:, 0]
        env = np.where(ry > 0.55, 0.9, np.where(ry > 0.16, 0.66, np.where(ry > -0.04, 0.1, 0.56 - 0.25 * np.clip(-ry, 0, 1))))
        env = env - 0.12 * np.clip(rx, 0, 1)
        v = np.clip(0.62 * env + 0.38 * v, 0, 1) * (1 - 0.5 * m.ao * AO)
    if m.kind == "hair" and S is not None:
        strand = ihash(np.floor(S).astype(np.int64))
        v = np.clip(v + (strand - 0.5) * 0.16, 0, 1)
    idx = np.searchsorted(m.th, v)
    out = m.ramp[np.clip(idx, 0, len(m.ramp) - 1)].copy()
    if m.kind == "hair" and T is not None:
        th_ = T @ HALF
        kk = np.sqrt(np.clip(1 - th_ * th_, 0, 1)) ** m.gloss
        strand = ihash(np.floor(S).astype(np.int64) * 7 + 3) if S is not None else 0.5
        lit = nl > -0.1
        spec = kk * (0.45 + 0.9 * strand) * lit
        if m.hi is not None:
            out[spec > m.sheen] = m.hi
    elif m.sheen > 0:
        s = np.clip(N @ HALF, 0, 1) ** m.gloss
        hi = m.hi if m.hi is not None else m.ramp[-1]
        out[s > m.sheen] = hi
    if m.bounce is not None:
        # a cool neon bounce from the street on surfaces facing down-left
        b = (N[:, 1] < -0.35) & (N[:, 0] < 0.2) & (v < 0.45)
        out[b] = m.bounce
    if m.rim is not None:
        r = N @ RIMD
        out[r > 0.74] = m.rim[0]
        if len(m.rim) > 1:
            out[r > 0.9] = m.rim[1]
    return out


# ============================================================== shapes ======
class Prim:
    __slots__ = ("kind", "args", "mat", "k", "sub", "bc", "br", "tan", "sfn", "tag")

    def __init__(self, kind, args, mat, k, sub, bc, br, tan=None, sfn=None, tag=None):
        self.kind, self.args, self.mat, self.k, self.sub = kind, args, mat, k, sub
        self.bc, self.br, self.tan, self.sfn, self.tag = bc, br, tan, sfn, tag

    def dist(self, P):
        if self.kind == "ell":
            return sd_ell(P, *self.args)
        if self.kind == "cone":
            return sd_cone(P, *self.args)
        if self.kind == "box":
            return sd_box(P, *self.args)
        if self.kind == "ccone":
            return sd_ccone(P, *self.args)
        return sd_plane(P, *self.args)


class Part:
    """Shapes blended into one surface; parts meet with a crease (and maybe a line)."""

    def __init__(self, group, paint=None, line=True):
        self.prims = []
        self.group = group
        self.paint = paint
        self.line = line

    def _add(self, kind, args, mat, k, sub, bc, br, tan=None, sfn=None, tag=None):
        self.prims.append(Prim(kind, args, mat, k, sub, np.asarray(bc, float), float(br), tan, sfn, tag))
        return self

    def ell(self, F, c, r, mat, R=None, k=0.0, sub=False, tan=None, sfn=None, tag=None):
        R = np.eye(3) if R is None else np.asarray(R, float)
        rw = np.asarray(r, float) * F.s
        return self._add("ell", (F.p(c), rw, F.R @ R), mat, k * F.s, sub, F.p(c), float(rw.max()), tan, sfn, tag)

    def cone(self, F, a, b, r1, r2, mat, k=0.0, sub=False, tan=None, sfn=None, tag=None):
        A, B = F.p(a), F.p(b)
        r1w, r2w = r1 * F.s, r2 * F.s
        L = float(np.linalg.norm(B - A))
        if L <= abs(r1w - r2w) + 1e-3:  # degenerate: just a ball
            return self.ell(F, a, (max(r1, r2),) * 3, mat, k=k, sub=sub, tan=tan, sfn=sfn, tag=tag)
        return self._add("cone", (A, B, r1w, r2w), mat, k * F.s, sub, (A + B) / 2, L / 2 + max(r1w, r2w), tan, sfn, tag)

    def box(self, F, c, half, mat, R=None, rr=0.5, k=0.0, sub=False, tag=None):
        R = np.eye(3) if R is None else np.asarray(R, float)
        hw = np.asarray(half, float) * F.s
        return self._add("box", (F.p(c), hw, F.R @ R, rr * F.s), mat, k * F.s, sub, F.p(c), float(np.linalg.norm(hw)), tag=tag)

    def ccone(self, F, c, h, r1, r2, mat, R=None, rr=0.3, k=0.0, sub=False):
        """Capped cone along the local y axis of R (bottom radius r1, top r2)."""
        R = np.eye(3) if R is None else np.asarray(R, float)
        return self._add("ccone", (F.p(c), F.R @ R, h * F.s, r1 * F.s, r2 * F.s, rr * F.s), mat, k * F.s, sub, F.p(c),
                         float(math.hypot(h, max(r1, r2)) * F.s + rr * F.s))

    def plane(self, F, p0, n, k=0.0):
        """Cut away everything on the +n side of the plane."""
        return self._add("plane", (F.p(p0), unit(F.d(n))), None, k * F.s, True, F.p(p0), 0.0)

    def sdf(self, P, want_mat=False):
        d = None
        best = None
        mat = None
        for pr in self.prims:
            di = pr.dist(P)
            if pr.sub:
                d = smax(d, di if pr.kind == "plane" else -di, pr.k) if d is not None else di
                continue
            if want_mat:
                if best is None:
                    best, mat = di.copy(), np.full(len(P), -1, np.int32)
                    mat[:] = self.prims.index(pr)
                else:
                    closer = di < best
                    best[closer] = di[closer]
                    mat[closer] = self.prims.index(pr)
            d = di if d is None else smin(d, di, pr.k)
        return (d, mat) if want_mat else d

    def bounds(self):
        bs = [(pr.bc, pr.br) for pr in self.prims if not pr.sub]
        lo = np.min([c - r for c, r in bs], axis=0)
        hi = np.max([c + r for c, r in bs], axis=0)
        return lo, hi


class Model:
    def __init__(self):
        self.parts = []
        self.feats = []  # 2D details drawn after the reduction: (kind, ...)

    def part(self, group, paint=None, line=True):
        p = Part(group, paint, line)
        self.parts.append(p)
        return p


# ============================================================= renderer =====
class Render:
    """Ray-march a Model into supersampled buffers, shade, reduce to pixels."""

    def __init__(self, w, h, ss, ox, oy, mirror=False):
        self.w, self.h, self.ss, self.ox, self.oy = w, h, ss, ox, oy
        # mirror: the image is flipped left-right at the end, so shade as if the
        # light came from the top-right (it lands top-left once flipped)
        self.mirror = mirror
        H, W = h * ss, w * ss
        self.Z = np.full((H, W), -1e9, np.float64)
        self.M = np.zeros((H, W), np.int16)
        self.G = np.zeros((H, W), np.int16)
        self.N = np.zeros((H, W, 3), np.float64)
        self.T = np.zeros((H, W, 3), np.float64)
        self.S = np.zeros((H, W), np.float64)
        self.hasT = np.zeros((H, W), bool)

    def trace_part(self, part):
        ss = self.ss
        lo, hi = part.bounds()
        j0 = max(0, int(math.floor((lo[0] + self.ox) * ss)))
        j1 = min(self.w * ss, int(math.ceil((hi[0] + self.ox) * ss)) + 1)
        i0 = max(0, int(math.floor((self.oy - hi[1]) * ss)))
        i1 = min(self.h * ss, int(math.ceil((self.oy - lo[1]) * ss)) + 1)
        if j1 <= j0 or i1 <= i0:
            return
        jj, ii = np.meshgrid(np.arange(j0, j1), np.arange(i0, i1))
        jj, ii = jj.ravel(), ii.ravel()
        xs = (jj + 0.5) / ss - self.ox
        ys = self.oy - (ii + 0.5) / ss
        # only rays that pass near some shape
        near = np.zeros(len(xs), bool)
        for pr in part.prims:
            if pr.sub:
                continue
            near |= (xs - pr.bc[0]) ** 2 + (ys - pr.bc[1]) ** 2 <= (pr.br + 0.5) ** 2
        xs, ys, jj, ii = xs[near], ys[near], jj[near], ii[near]
        if not len(xs):
            return
        z = np.full(len(xs), hi[2] + 1.0)
        zmin = lo[2] - 1.0
        alive = np.ones(len(xs), bool)
        hit = np.zeros(len(xs), bool)
        eps = 0.25 / ss
        for _ in range(96):
            idx = np.nonzero(alive)[0]
            if not len(idx):
                break
            P = np.stack([xs[idx], ys[idx], z[idx]], 1)
            d = part.sdf(P)
            h = d < eps
            hit[idx[h]] = True
            alive[idx[h]] = False
            step = np.maximum(d[~h] * 0.85, eps * 0.5)
            z[idx[~h]] -= step
            gone = idx[~h][z[idx[~h]] < zmin]
            alive[gone] = False
        if not hit.any():
            return
        xs, ys, z, jj, ii = xs[hit], ys[hit], z[hit], jj[hit], ii[hit]
        front = z > self.Z[ii, jj]
        if not front.any():
            return
        xs, ys, z, jj, ii = xs[front], ys[front], z[front], jj[front], ii[front]
        P = np.stack([xs, ys, z], 1)
        e = 0.08
        n = np.stack([
            part.sdf(P + [e, 0, 0]) - part.sdf(P - [e, 0, 0]),
            part.sdf(P + [0, e, 0]) - part.sdf(P - [0, e, 0]),
            part.sdf(P + [0, 0, e]) - part.sdf(P - [0, 0, e]),
        ], 1)
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        _, which = part.sdf(P, want_mat=True)
        mats = np.array([pr.mat.id if pr.mat is not None else 0 for pr in part.prims], np.int16)[which]
        if part.paint is not None:
            mats = part.paint(P, n, mats)
        self.Z[ii, jj] = z
        self.M[ii, jj] = mats
        self.G[ii, jj] = part.group
        self.N[ii, jj] = n
        self.hasT[ii, jj] = False
        for k, pr in enumerate(part.prims):
            if pr.tan is None:
                continue
            sel = which == k
            if not sel.any():
                continue
            t = pr.tan(P[sel]) if callable(pr.tan) else np.broadcast_to(np.asarray(pr.tan, float), (sel.sum(), 3))
            nn = n[sel]
            t = t - (t * nn).sum(1, keepdims=True) * nn
            t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)
            self.T[ii[sel], jj[sel]] = t
            self.S[ii[sel], jj[sel]] = pr.sfn(P[sel]) if pr.sfn is not None else 0
            self.hasT[ii[sel], jj[sel]] = True

    def render(self, model):
        for part in model.parts:
            self.trace_part(part)

    def ao(self, radius):
        """Crevice darkness from the depth buffer: neighbours in front -> darker."""
        cov = (self.M > 0).astype(np.float64)
        zc = np.where(cov > 0, self.Z, 0.0)
        r = max(1, int(radius))

        def box(a):
            c = np.cumsum(np.cumsum(np.pad(a, ((r + 1, r), (r + 1, r))), 0), 1)
            return c[2 * r + 1:, 2 * r + 1:] - c[:-2 * r - 1, 2 * r + 1:] - c[2 * r + 1:, :-2 * r - 1] + c[:-2 * r - 1, :-2 * r - 1]

        s = box(cov)
        mean = box(zc) / np.maximum(s, 1)
        return np.clip((mean - self.Z) / (radius / self.ss * 1.6), 0, 1) * (cov > 0)

    def smooth_normals(self, radius):
        """Blur normals within each group: blended shapes read as one surface."""
        r = max(1, int(radius))

        def box(a):
            c = np.cumsum(np.cumsum(np.pad(a, ((r + 1, r), (r + 1, r))), 0), 1)
            return c[2 * r + 1:, 2 * r + 1:] - c[:-2 * r - 1, 2 * r + 1:] - c[2 * r + 1:, :-2 * r - 1] + c[:-2 * r - 1, :-2 * r - 1]

        out = self.N.copy()
        for g in np.unique(self.G[self.M > 0]):
            mask = ((self.G == g) & (self.M > 0)).astype(np.float64)
            w = box(mask)
            for c in range(3):
                out[..., c] = np.where(mask > 0, box(self.N[..., c] * mask) / np.maximum(w, 1e-9), out[..., c])
        out /= np.maximum(np.linalg.norm(out, axis=2, keepdims=True), 1e-9)
        self.N = out

    def shade(self, ao_radius=None, smooth=0):
        if smooth:
            self.smooth_normals(smooth)
        ao = self.ao(ao_radius or 3 * self.ss)
        C = np.full(self.M.shape, -1, np.int16)
        N, Tn = self.N, self.T
        if self.mirror:
            N, Tn = N * np.array([-1.0, 1, 1]), Tn * np.array([-1.0, 1, 1])
        for mid in np.unique(self.M):
            if mid == 0:
                continue
            m = MATS[mid]
            sel = self.M == mid
            T = Tn[sel] if m.kind == "hair" else None
            S = self.S[sel] if m.kind == "hair" else None
            if T is not None:
                miss = ~self.hasT[sel]
                T = T.copy()
                T[miss] = (0, -1, 0)
            C[sel] = shade(m, N[sel], ao[sel], T, S)
        self.C = C
        return C

    def reduce(self):
        """Majority vote per output pixel -> index image, material, group, depth."""
        ss, h, w = self.ss, self.h, self.w
        n = ss * ss

        def blocks(a):
            return a.reshape(h, ss, w, ss).transpose(0, 2, 1, 3).reshape(h, w, n)

        C = blocks(self.C).astype(np.int32)
        M = blocks(self.M).astype(np.int32)
        G = blocks(self.G).astype(np.int32)
        Z = blocks(self.Z)
        covered = C >= 0
        cov = covered.sum(2)
        # count how many samples share each sample's colour; centre samples win ties
        cnt = np.zeros(C.shape, np.int32)
        for k in range(n):
            cnt[..., k] = (C == C[..., k:k + 1]).sum(2)
        cy, cx = np.divmod(np.arange(n), ss)
        centre = -((cy - (ss - 1) / 2) ** 2 + (cx - (ss - 1) / 2) ** 2)
        score = cnt * 100 + (centre - centre.min())[None, None, :]
        score[~covered] = -1
        k = score.argmax(2)
        take = lambda a: np.take_along_axis(a, k[..., None], 2)[..., 0]
        out = take(C)
        opaque = cov * 2 >= n
        self.img = np.where(opaque, out, -1).astype(np.int32)
        self.mat = np.where(opaque, take(M), 0)
        self.grp = np.where(opaque, take(G), 0)
        self.dep = np.where(opaque, np.where(covered, Z, -1e9).max(2), -1e9)
        return self.img

    # ------------------------------------------------------- 1x passes -----
    def project(self, p):
        """World point -> output pixel (x, y) floats."""
        return p[0] + self.ox, self.oy - p[1]

    def cleanup(self, keep=None):
        """Lone pixels inside a flat area take the area's colour."""
        img = self.img
        h, w = img.shape
        out = img.copy()
        for y in range(1, h - 1):
            for x in range(1, w - 1):
                c = img[y, x]
                if c < 0 or (keep is not None and keep[y, x]):
                    continue
                nb = [img[y - 1, x], img[y + 1, x], img[y, x - 1], img[y, x + 1]]
                if nb[0] >= 0 and nb.count(nb[0]) == 4 and nb[0] != c:
                    out[y, x] = nb[0]
                elif min(nb) >= 0:
                    same = sum(1 for v in nb if v == c)
                    if same == 0:
                        vals, cnts = np.unique(nb, return_counts=True)
                        if cnts.max() >= 3:
                            out[y, x] = vals[cnts.argmax()]
        self.img = out

    def inner_lines(self, dz=2.0, pairs=None):
        """Where a nearer part overlaps a farther one, darken the far side's edge."""
        img, grp, dep, mat = self.img, self.grp, self.dep, self.mat
        h, w = img.shape
        out = img.copy()
        for y in range(h):
            for x in range(w):
                if img[y, x] < 0:
                    continue
                m = MATS[mat[y, x]]
                if m is None or not m.lineable:
                    continue
                for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    yy, xx = y + dy, x + dx
                    if not (0 <= yy < h and 0 <= xx < w) or img[yy, xx] < 0:
                        continue
                    if grp[yy, xx] != grp[y, x] and dep[yy, xx] - dep[y, x] > dz:
                        if pairs is None or (grp[yy, xx], grp[y, x]) in pairs:
                            out[y, x] = m.line
                            break
        self.img = out

    def outline(self):
        img, dep, mat = self.img, self.dep, self.mat
        h, w = img.shape
        out = img.copy()
        for y in range(h):
            for x in range(w):
                if img[y, x] >= 0:
                    continue
                best, bz = None, -1e18
                for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < h and 0 <= xx < w and img[yy, xx] >= 0 and dep[yy, xx] > bz:
                        best, bz = (yy, xx), dep[yy, xx]
                if best is not None:
                    m = MATS[mat[best]]
                    out[y, x] = m.outline if m is not None else pal("#0b0416")
        self.img = out

    def to_image(self):
        lut = np.array(PAL_LIST + [(0, 0, 0)], dtype=np.uint8)
        idx = np.where(self.img >= 0, self.img, len(PAL_LIST))
        rgb = lut[idx]
        a = np.where(self.img >= 0, 255, 0).astype(np.uint8)
        im = Image.fromarray(np.dstack([rgb, a]), "RGBA")
        return im.transpose(Image.FLIP_LEFT_RIGHT) if self.mirror else im


# ======================================================= 1x feature paint ===
def put(R, x, y, c, front=None):
    """Set one output pixel (if inside, and optionally only on opaque pixels)."""
    x, y = int(math.floor(x)), int(math.floor(y))
    if 0 <= x < R.w and 0 <= y < R.h:
        if front == "on" and R.img[y, x] < 0:
            return
        R.img[y, x] = c


def line_px(x0, y0, x1, y1):
    x0, y0, x1, y1 = int(math.floor(x0)), int(math.floor(y0)), int(math.floor(x1)), int(math.floor(y1))
    pts = []
    dx, dy = abs(x1 - x0), -abs(y1 - y0)
    sx, sy = (1 if x0 < x1 else -1), (1 if y0 < y1 else -1)
    err = dx + dy
    while True:
        pts.append((x0, y0))
        if x0 == x1 and y0 == y1:
            break
        e2 = 2 * err
        if e2 >= dy:
            err += dy
            x0 += sx
        if e2 <= dx:
            err += dx
            y0 += sy
    return pts


def stamp(R, x, y, rows, key, flip=False, front="on"):
    """Paint an ASCII map with its top-left at (x, y); '.' is skipped."""
    x, y = int(round(x)), int(round(y))
    for j, row in enumerate(rows):
        for i, ch in enumerate(row[::-1] if flip else row):
            if ch == "." or ch == " ":
                continue
            put(R, x + i, y + j, key[ch], front)


def poly_fill(R, pts, c, front="on", ss=4):
    """Fill a polygon given in output-pixel coordinates (centre-sampled)."""
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    x0, x1 = int(math.floor(min(xs))), int(math.ceil(max(xs)))
    y0, y1 = int(math.floor(min(ys))), int(math.ceil(max(ys)))
    im = Image.new("L", ((x1 - x0 + 1) * ss, (y1 - y0 + 1) * ss), 0)
    ImageDraw.Draw(im).polygon([((px - x0) * ss, (py - y0) * ss) for px, py in pts], fill=255)
    a = np.asarray(im).reshape(y1 - y0 + 1, ss, x1 - x0 + 1, ss).mean((1, 3))
    for j in range(a.shape[0]):
        for i in range(a.shape[1]):
            if a[j, i] >= 128:
                put(R, x0 + i, y0 + j, c, front)


# ============================================================ materials =====
# One set per hero. Ramps run dark -> light and lean cool in the shadows,
# warm in the light; `rim` is the IC colour where the rim light grazes.
RED, BLUE, GREEN = "#ff2457", "#4da6ff", "#5aff7a"
MAGENTA, AMBER = "#ff4fd8", "#ffb02e"  # v3.4: CHROME, FLYER


def materials():
    M = {}
    # --- Paine: cherry-black hair, black techwear with neon-red trim, grey
    #     webbing, a gunmetal compound bow with glowing cams and cells
    M["p_skin"] = Mat(["#3a1724", "#7a3440", "#b0574f", "#d98068", "#f0a688", "#ffd2b4"],
                      th=[0.07, 0.22, 0.42, 0.68, 0.9], rim=["#ff5577", "#ff9aae"], line="#5a2232", outline="#2a0c18", ao=0.3)
    M["p_lips"] = Mat(["#5c1626", "#8e2738", "#b8414e", "#d8656b"], th=[0.15, 0.42, 0.75], rim=["#ff5577"], outline="#2a0c18")
    M["p_hair"] = Mat(["#0d0207", "#1a040b", "#2b0712", "#400b1c", "#581027", "#741733"], kind="hair",
                      th=[0.12, 0.28, 0.48, 0.68, 0.88], hi="#d8325a", sheen=0.66, gloss=70, rim=[RED, "#ff8aa6"],
                      outline="#0c0106", line="#160309", ao=0.7)
    M["p_stub"] = Mat(["#2e121c", "#4d1f2a", "#6e3236", "#8c4642"], th=[0.2, 0.45, 0.72], rim=[RED], outline="#1a020a")
    M["p_leather"] = Mat(["#09080d", "#121019", "#1c1928", "#29243a", "#3b3452"], kind="leather", wrap=0.5,
                         th=[0.1, 0.28, 0.52, 0.8], sheen=0.88, gloss=60, hi="#6e6694", rim=["#a6113e", RED],
                         outline="#040306", line="#040306", bounce="#1a1836")
    M["p_strap"] = Mat(["#1d1a22", "#2f2b37", "#45404f", "#5d5769"], th=[0.15, 0.4, 0.75], rim=["#a6113e", RED],
                       outline="#050308")
    M["p_pad"] = Mat(["#15141c", "#252430", "#383645", "#4f4c60", "#6c6880"], kind="leather", sheen=0.8, gloss=40,
                     hi="#9a96b4", rim=["#a6113e", RED], outline="#050408", line="#050408")
    M["p_trim"] = Mat(["#5c0a2b", "#a6113e", "#ff2457", "#ff6f8f"], th=[0.2, 0.5, 0.82], rim=["#ff8aa6"], outline="#2a0410")
    M["p_metal"] = Mat(["#1b1628", "#2f2843", "#4a4266", "#706893", "#a8a2cc", "#e2defa"], kind="leather",
                       sheen=0.75, gloss=40, rim=[RED, "#ff8aa6"], outline="#0b0814")
    M["p_bow"] = Mat(["#100e18", "#1e1b2a", "#2e2a3e", "#433e58", "#5f587a", "#8e86ac"], kind="leather",
                     th=[0.1, 0.26, 0.46, 0.68, 0.9], sheen=0.66, gloss=30, hi="#d4cef0", rim=[RED, "#ff8aa6"],
                     outline="#4a0620", line="#0a0810")
    M["p_glow"] = Mat(["#ffb03a"], kind="flat", lineable=False, outline="#7a2a08")
    M["p_glowhot"] = Mat(["#fff1c2"], kind="flat", lineable=False, outline="#7a2a08")
    M["p_neon"] = Mat([RED], kind="flat", lineable=False, outline="#3a0414")
    M["p_cell"] = Mat(["#ff5a7e"], kind="flat", lineable=False, outline="#3a0414")
    M["p_cellhot"] = Mat(["#ffd6e0"], kind="flat", lineable=False, outline="#3a0414")
    # --- Tetsu: mirror chrome, black under-suit, electric-blue trim and optic
    M["t_chrome"] = Mat(["#15172a", "#2a2e48", "#474d6e", "#6f7699", "#a3aacb", "#d6dbf2", "#ffffff"], kind="chrome",
                        th=[0.14, 0.3, 0.47, 0.66, 0.84, 0.97], rim=["#2d6fd6", BLUE], outline="#07081a", line="#0d0f22", ao=0.7,
                        bounce="#1d3f86")
    M["t_dark"] = Mat(["#0a0a12", "#13131f", "#1d1d2d", "#2a2a3f", "#3b3b55"], kind="leather", sheen=0.7, gloss=30,
                      hi="#56567a", rim=["#1d4a99", BLUE], outline="#040408", line="#040408")
    M["t_trim"] = Mat(["#0b2a66", "#1f5fc2", BLUE, "#a6d4ff"], th=[0.2, 0.5, 0.82], rim=["#cfe8ff"], outline="#05122e")
    M["t_cloth"] = Mat(["#07080f", "#0d1020", "#151a30", "#1f2742", "#2c3758"], th=[0.14, 0.34, 0.6, 0.86],
                       rim=["#1f5fc2", BLUE], outline="#04070f", line="#04070f")
    M["t_glow"] = Mat([BLUE], kind="flat", lineable=False, outline="#05122e")
    M["t_glowhot"] = Mat(["#dff0ff"], kind="flat", lineable=False, outline="#05122e")
    M["t_visor"] = Mat(["#03040a", "#070a16", "#0c1224"], th=[0.4, 0.8], kind="leather", sheen=0.8, gloss=50,
                       hi="#3c5a8a", outline="#020306")
    # the cyber menpo (black lacquer over steel), the kasa (weathered straw),
    # the coat (dark indigo) and the twin blades (electric-blue light)
    M["t_mask"] = Mat(["#060609", "#0f0f18", "#1a1a29", "#29293f", "#3e3e5c", "#5c5c84"], kind="leather",
                      th=[0.12, 0.3, 0.5, 0.7, 0.9], sheen=0.72, gloss=40, hi="#a6b4e0", rim=["#2d6fd6", BLUE],
                      outline="#020206", line="#020206")
    M["t_straw"] = Mat(["#1e1711", "#33281c", "#4c3c2a", "#68543b", "#86704f", "#a48c64"], th=[0.12, 0.3, 0.5, 0.7, 0.88],
                       rim=["#2d6fd6", BLUE], outline="#120c06", line="#1c140c", ao=0.6)
    M["t_coat"] = Mat(["#07070e", "#0e0f1c", "#16182b", "#20243d", "#2e3454", "#40496e"], th=[0.12, 0.3, 0.5, 0.7, 0.9],
                      rim=["#1d3f86"], outline="#030308", line="#030308", bounce="#18224a")
    M["t_blade"] = Mat([BLUE], kind="flat", lineable=False, outline="#123c86")
    M["t_bladehot"] = Mat(["#dff0ff"], kind="flat", lineable=False, outline="#123c86")
    # --- Sudo: purple hoodie, jeans, white sneakers, black battery, green LEDs
    M["s_skin"] = Mat(["#3b1f24", "#64343a", "#93524f", "#bd7865", "#dc9d81", "#f2c4a4", "#ffe6cf"],
                      th=[0.1, 0.22, 0.36, 0.52, 0.7, 0.9], rim=["#8cffa6", "#d4ffdc"], line="#4a2630", outline="#22101a")
    M["s_hair"] = Mat(["#1c120a", "#3a2614", "#5e4122", "#81602f", "#a37a41", "#c99a5c"], kind="hair",  # dark blond (the v3.3 portrait)
                      th=[0.1, 0.24, 0.42, 0.62, 0.84], hi="#f2d49c", sheen=0.55, gloss=22, rim=["#5aff7a", "#c8ffd2"],
                      outline="#140806", line="#24110c", ao=0.7)
    M["s_hood"] = Mat(["#170a2b", "#2a1450", "#40207a", "#5a2d91", "#7845bd", "#9a68dc"], th=[0.1, 0.25, 0.45, 0.68, 0.9],
                      rim=["#3fcf6a", GREEN], outline="#0a0418", line="#0d061c", bounce="#2a2f66")
    M["s_jeans"] = Mat(["#0b0e1e", "#141a33", "#1f294d", "#2d3a68", "#3e4f86"], rim=["#3fcf6a", GREEN], outline="#05060e")
    M["s_white"] = Mat(["#4a4a66", "#7d7d9c", "#b4b4cc", "#e4e4f2", "#ffffff"], rim=["#c8ffd2"], outline="#16162a")
    M["s_plastic"] = Mat(["#08080e", "#101018", "#1a1a26", "#262636", "#36364c"], kind="leather", sheen=0.72, gloss=30,
                         hi="#5a5a78", rim=["#2f9a4c", GREEN], outline="#030306", line="#030306")
    M["s_metal"] = Mat(["#1e1e2c", "#3a3a52", "#5c5c7a", "#8a8aa8", "#c0c0d8", "#ffffff"], kind="leather", sheen=0.7,
                       gloss=36, rim=["#3fcf6a", GREEN], outline="#0a0a14")
    M["s_copper"] = Mat(["#3a1606", "#6e2c0a", "#a8480f", "#d96a1a", "#ff9b3a", "#ffd08a"], kind="leather",
                        sheen=0.7, gloss=30, rim=[GREEN], outline="#1c0a02")
    M["s_led"] = Mat([GREEN], kind="flat", lineable=False, outline="#06200c")
    M["s_ledhot"] = Mat(["#d4ffdc"], kind="flat", lineable=False, outline="#06200c")
    M["s_screen"] = Mat(["#0b3b2c"], kind="flat", lineable=False, outline="#031a12")
    M["s_amber"] = Mat(["#ffe14d"], kind="flat", lineable=False, outline="#3a2a04")
    M["s_lips"] = Mat(["#4e1e26", "#7a3138", "#a24a4c", "#c46a64"], th=[0.15, 0.42, 0.75], outline="#22101a")
    # v3.3: a glossy black leather jacket over a heather tee, and the EMP Blaster
    M["s_jacket"] = Mat(["#050508", "#0c0c13", "#15151f", "#20202e", "#2e2e42", "#424260"], kind="leather", wrap=0.45,
                        th=[0.1, 0.26, 0.46, 0.68, 0.88], sheen=0.6, gloss=22, hi="#9aa4d0", rim=["#2f9a4c", GREEN],
                        outline="#020204", line="#020204", bounce="#1a2238")
    M["s_tee"] = Mat(["#2c2c3a", "#4a4a5c", "#6c6c82", "#9090a6", "#b2b2c6"], th=[0.14, 0.36, 0.6, 0.84],
                     rim=["#8cffa6"], outline="#12121c", line="#12121c")
    M["s_gun"] = Mat(["#12141c", "#20232f", "#323646", "#4a5064", "#6a728c", "#98a0be"], kind="leather",
                     th=[0.1, 0.26, 0.46, 0.68, 0.88], sheen=0.66, gloss=30, hi="#b8c0dc", rim=["#2f9a4c", GREEN],
                     outline="#030305", line="#030305")
    # --- v3.4 CHROME: deep brown skin, a platinum mohawk over shaved sides,
    #     mirror-chrome cyberware with magenta seams, a graphite armour vest,
    #     charcoal cargo pants, heavy boots; the Piledriver (gunmetal steel,
    #     chrome pistons, a magenta core)
    M["c_skin"] = Mat(["#1c0d10", "#36191a", "#552a25", "#743d30", "#94553f", "#b2704f", "#cf8f66"],
                      th=[0.08, 0.2, 0.36, 0.54, 0.72, 0.9], rim=[MAGENTA, "#ffb0f0"], line="#3a1a1c", outline="#160608",
                      ao=0.35)
    M["c_stub"] = Mat(["#120d12", "#1e161c", "#2b2028", "#3a2c34"], th=[0.2, 0.45, 0.72], rim=["#c2299e"], outline="#0a0608")
    M["c_hair"] = Mat(["#3a3848", "#5e5c72", "#8a889e", "#b4b2c8", "#dcdaea", "#ffffff"], kind="hair",
                      th=[0.12, 0.28, 0.46, 0.66, 0.86], hi="#ffffff", sheen=0.6, gloss=40, rim=[MAGENTA, "#ffc4f4"],
                      outline="#141220", line="#2a2838", ao=0.5)
    M["c_chrome"] = Mat(["#16121e", "#2c2638", "#4a4258", "#726a84", "#a49cb8", "#d8d2ea", "#ffffff"], kind="chrome",
                        th=[0.14, 0.3, 0.47, 0.66, 0.84, 0.97], rim=["#c2299e", MAGENTA], outline="#08060e", line="#0e0a16",
                        ao=0.7, bounce="#5a1a52")
    M["c_vest"] = Mat(["#09080c", "#121016", "#1c1922", "#28242f", "#383341", "#4c4658"], kind="leather", wrap=0.45,
                      th=[0.1, 0.26, 0.46, 0.68, 0.88], sheen=0.7, gloss=36, hi="#8a82a0", rim=["#a01c84", MAGENTA],
                      outline="#030204", line="#030204", bounce="#2a1430")
    M["c_pants"] = Mat(["#141722", "#202534", "#2e3548", "#40495f", "#56617a"], th=[0.14, 0.34, 0.6, 0.86],
                       rim=["#7a2a78"], outline="#040406", line="#040406", bounce="#22142c")
    M["c_boot"] = Mat(["#060508", "#0e0c12", "#18151e", "#24202c", "#36303f"], kind="leather", sheen=0.72, gloss=30,
                      hi="#6a6280", rim=["#a01c84", MAGENTA], outline="#020203", line="#020203")
    M["c_steel"] = Mat(["#0c0a12", "#16131e", "#221e2c", "#302a3e", "#423a54", "#5a5070"], kind="leather",
                       th=[0.1, 0.26, 0.46, 0.68, 0.88], sheen=0.7, gloss=30, hi="#b8b0d4", rim=["#c2299e", MAGENTA],
                       outline="#050408", line="#050408")
    M["c_grip"] = Mat(["#140a10", "#24121c", "#361a2a", "#4a2438"], th=[0.2, 0.46, 0.74], rim=["#c2299e"], outline="#060204")
    M["c_neon"] = Mat([MAGENTA], kind="flat", lineable=False, outline="#3a0632")
    M["c_neonhot"] = Mat(["#ffd8f6"], kind="flat", lineable=False, outline="#3a0632")
    # --- v3.4 FLYER: a petite pilot (warm tan skin, dark hair under a gunmetal
    #     flight helmet, amber goggles, a slate flight jacket, an amber scarf)
    #     standing in her jump-jet skiff (gunmetal hull, amber paint, two burner
    #     pods, smoked windscreen)
    M["f_skin"] = Mat(["#2e1712", "#56302a", "#83503d", "#ad7556", "#cf9a74", "#ecc29c", "#ffe3c8"],
                      th=[0.08, 0.2, 0.36, 0.54, 0.72, 0.9], rim=[AMBER, "#ffe0a0"], line="#5a2c22", outline="#24100c", ao=0.3)
    M["f_hair"] = Mat(["#0c0806", "#1a110c", "#2a1b12", "#3d2819", "#553823"], kind="hair",
                      th=[0.14, 0.34, 0.58, 0.82], hi="#a87a4a", sheen=0.62, gloss=40, rim=[AMBER, "#ffd890"],
                      outline="#060302", line="#0e0805", ao=0.7)
    M["f_helmet"] = Mat(["#121419", "#1d2028", "#2b2f3a", "#3e4350", "#565c6c", "#7a8294"], kind="leather",
                        th=[0.1, 0.26, 0.46, 0.68, 0.88], sheen=0.66, gloss=40, hi="#d2d8e8", rim=["#c77a12", AMBER],
                        outline="#050608", line="#050608")
    M["f_jacket"] = Mat(["#121822", "#1d2532", "#2a3546", "#3a495e", "#506279"], th=[0.12, 0.32, 0.58, 0.84],
                        rim=["#c77a12", AMBER], outline="#040508", line="#040508", bounce="#1a2238")
    M["f_scarf"] = Mat(["#5a2206", "#8e3a0a", "#c45a12", "#ea8020", "#ffa640"], th=[0.12, 0.32, 0.58, 0.84],
                       rim=["#ffd890"], outline="#2a0e02", line="#3a1404")
    M["f_glove"] = Mat(["#0e0b0a", "#1c1614", "#2c2220", "#3e302c"], th=[0.2, 0.46, 0.74], rim=["#c77a12"], outline="#050302")
    M["f_hull"] = Mat(["#111318", "#1b1e25", "#272b34", "#363b46", "#4a505d", "#626a7a", "#858ea0"], kind="leather",
                      th=[0.08, 0.2, 0.36, 0.54, 0.72, 0.9], sheen=0.6, gloss=26, hi="#d6dcea", rim=["#c77a12", AMBER],
                      outline="#05060a", line="#05060a", bounce="#2a2016")
    M["f_paint"] = Mat(["#5a2c04", "#8e4a08", "#c8720e", "#f29a1e", "#ffc04a", "#ffdc8e"], kind="leather",
                       th=[0.1, 0.26, 0.46, 0.68, 0.88], sheen=0.7, gloss=30, hi="#fff0c8", rim=["#ffe0a0"],
                       outline="#2a1402", line="#2a1402")
    M["f_dark"] = Mat(["#07080b", "#0e1015", "#171a21", "#22262f"], kind="leather", sheen=0.7, gloss=30,
                      hi="#4a5060", rim=["#8a5410", "#c77a12"], outline="#020203", line="#020203")
    M["f_glass"] = Mat(["#121a26", "#1c2838", "#2a3a50"], th=[0.4, 0.8], kind="leather", sheen=0.55, gloss=20,
                       hi="#d8ecff", rim=[AMBER], outline="#06080c", line="#06080c")
    M["f_glow"] = Mat([AMBER], kind="flat", lineable=False, outline="#3a2002")
    M["f_glowhot"] = Mat(["#fff0c8"], kind="flat", lineable=False, outline="#3a2002")
    M["f_flame"] = Mat(["#ff7a1a"], kind="flat", lineable=False, outline="#5a1a02")
    return M


MAT = materials()
FAR = {}


def far(m):
    """The same material one tone darker (limbs on the far side of the body)."""
    if m.id not in FAR:
        f = Mat.__new__(Mat)
        f.__dict__.update(m.__dict__)
        f.ramp = np.concatenate([m.ramp[:1], m.ramp[:-1]])
        f.rim = m.rim[:1] if m.rim is not None else None
        MATS.append(f)
        f.id = len(MATS) - 1
        FAR[m.id] = f
    return FAR[m.id]
INK = pal("#0b0416")  # generic darkest ink


# ======================================================= feature helpers ====
def proj(R, F, p):
    """Local point (frame F) -> output pixel coords + world z."""
    w = F.p(p)
    x, y = R.project(w)
    return x, y, float(w[2])


def visible(R, x, y, z, tol=1.5):
    xi, yi = int(math.floor(x)), int(math.floor(y))
    if not (0 <= xi < R.w and 0 <= yi < R.h):
        return False
    return R.img[yi, xi] >= 0 and z >= R.dep[yi, xi] - tol


def facing(F, n):
    """How much a local direction faces the viewer (0 = edge-on, 1 = straight at us)."""
    return float(unit(F.d(n))[2])


def stroke(R, pts, c, width=1, front="on"):
    """A polyline in output pixels."""
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        for (x, y) in line_px(x0, y0, x1, y1):
            put(R, x, y, c, front)
            if width > 1:
                put(R, x, y + 1, c, front)


def disc(R, cx, cy, rx, ry, c, front="on"):
    for y in range(int(math.floor(cy - ry - 1)), int(math.ceil(cy + ry + 1))):
        for x in range(int(math.floor(cx - rx - 1)), int(math.ceil(cx + rx + 1))):
            if ((x + 0.5 - cx) / max(rx, 0.01)) ** 2 + ((y + 0.5 - cy) / max(ry, 0.01)) ** 2 <= 1.0:
                put(R, x, y, c, front)


def neon_seg(R, a, b, col, tol=1.2, front="on"):
    """One 1px line between projected points (x, y, z), hidden where the model
    is in front of it (z is toward the viewer)."""
    seg = line_px(a[0], a[1], b[0], b[1])
    n = max(1, len(seg) - 1)
    for i, (x, y) in enumerate(seg):
        if not (0 <= x < R.w and 0 <= y < R.h):
            continue
        if front == "on" and R.img[y, x] < 0:
            continue
        z = a[2] + (b[2] - a[2]) * i / n
        if R.img[y, x] < 0 or z >= R.dep[y, x] - tol:
            R.img[y, x] = col


def neon_path(S, R, pts, col, tol=1.2, front="on", normal=None, face=0.08):
    """A glowing 1px line through body-space points (suit trim, blade edges).
    normal: the surface's outward direction (body space); a line on a side
    turned away from the viewer (or grazing it) isn't drawn at all."""
    if normal is not None and float((S.Bf.R @ np.asarray(normal, float))[2]) < face:
        return
    pp = [S.px(S.Bf, p) for p in pts]
    for a, b in zip(pp, pp[1:]):
        neon_seg(R, a, b, col, tol, front)


def limb_side(a, b, ra, rb, side, t0=0.0, t1=1.0, n=4):
    """Points along a limb's surface, on the side that faces `side` (body space),
    and that side's outward direction."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    ax = unit(b - a)
    sd = np.asarray(side, float)
    sd = unit(sd - ax * float(sd @ ax))
    return [a + (b - a) * t + sd * (ra + (rb - ra) * t) for t in np.linspace(t0, t1, n)], sd


# ================================================================ busts ======
# 192x240, ox=96, oy=240: world units are bust pixels, y up from the bottom.
BUST_W, BUST_H, BUST_SS = 192, 240, 3


def face_left(theta_deg):
    """Body rotation for a 3/4 view facing screen-left (the key light's side)."""
    return rot_y(math.pi + math.radians(theta_deg))


def human_head(P, H, skin, jaw=1.0, chin=1.0, nose=1.0, cheek=1.0, face=1.0):
    """A bust-scale human head in frame H (x forward, y up, z right; ~92 tall).
    Lips, eyes and brows are painted afterwards (cleaner than modelled ones)."""
    P.ell(H, (-3, 6, 0), (41, 42, 34), skin)
    P.ell(H, (12, -9, 0), np.array((25, 27, 25 * jaw)) * face, skin, k=14)
    for zs in (-1, 1):
        P.cone(H, (-7, -15, 23 * zs * jaw), (20, -34, 7.5 * zs * jaw), 8, 6.5, skin, k=10)
        P.ell(H, (22, -3, 19 * zs * cheek), (9, 7, 9), skin, k=8)
        P.ell(H, (31, 9, 12 * zs), (5, 3.5, 10), skin, k=6)
        P.ell(H, (-4, -3, 32 * zs), (8, 13, 4.5), skin, k=3)
        P.ell(H, (34.5 + 2 * (nose - 1), -12.5, 4.2 * zs * nose), (3, 2.6, 3), skin, k=2)
    P.ell(H, (25, -36, 0), np.array((7.5, 7.5, 9.5)) * chin, skin, k=8)
    P.cone(H, (33, 5, 0), (37.5 + 4 * (nose - 1), -9, 0), 2.4, 3.4 * nose, skin, k=3)
    P.ell(H, (37 + 4 * (nose - 1), -10.5, 0), np.array((3.6, 3.4, 4)) * nose, skin, k=2)
    P.ell(H, (32, -22, 0), (3.5, 4, 8.5), skin, k=6)  # the fullness around the mouth


def face_x(z, y=0.0):
    """Roughly where the face surface is (head-local x) at side offset z."""
    return 35.0 - 0.034 * z * z - 0.004 * y * y


def paint_lips(R, H, col, width=8.2, smirk=0.0, open_=0.0, y=-23.0, up_h=2.0, lo_h=2.6):
    """Lips on the face, from 3D contour points (so they turn with the head).
    smirk lifts the near (-z) corner; open_ parts them (teeth)."""
    def P(z, dy, dx=0.0):
        return proj(R, H, (face_x(z, y) + dx + 1.2, y + dy, z))[:2]

    zs = np.linspace(-width, width, 13)
    lift = lambda z: smirk * max(0.0, -z / width) ** 1.6
    mouth = [P(z, lift(z)) for z in zs]
    upper = [P(z, lift(z) + up_h * (1 - (z / width) ** 2) ** 0.7 + (0.6 if abs(abs(z) - 2.2) < 1.2 else 0)) for z in zs]
    lower = [P(z, lift(z) * 0.6 - open_ - lo_h * (1 - (z / width) ** 2) ** 0.8) for z in zs]
    poly_fill(R, upper + mouth[::-1], col["lip_dk"], front="on")
    poly_fill(R, mouth + lower[::-1], col["lip"], front="on")
    if open_ > 0.6:
        teeth = [P(z, lift(z) - 0.2) for z in zs[2:-2]] + [P(z, lift(z) * 0.6 - open_ + 0.4) for z in zs[2:-2][::-1]]
        poly_fill(R, teeth, col["teeth"], front="on")
    # a highlight on the lower lip, toward the light
    for z in zs[3:6]:
        x, yy = P(z, lift(z) * 0.6 - open_ - lo_h * 0.45)
        put(R, x, yy, col["lip_hi"])
    stroke(R, mouth, col["mouth"])
    if smirk > 0:
        x, yy = P(-width - 0.8, smirk + 0.8)
        put(R, x, yy, col["mouth"])


def paint_nose(R, H, col, nose=1.0):
    """The far side of the nose in shadow, a nostril and a lit tip."""
    pts = [proj(R, H, (34.5 + 3.5 * t * nose, 3 - 13.5 * t, 3.2 + 0.8 * t))[:2] for t in np.linspace(0, 1, 7)]
    stroke(R, pts[2:], col["nose_sh"])
    x, y, _ = proj(R, H, (35.5 + 2 * (nose - 1), -13.4, -3.6))
    put(R, x, y, col["nostril"])
    put(R, x + 1, y, col["nostril"])
    x, y, _ = proj(R, H, (38.5 + 4 * (nose - 1), -9.5, -1.2))
    put(R, x, y, col["nose_hi"])


def chain(P, F, pts, radii, mat, k=6, sw=2.6, sub=False):
    """Round cones through a list of local points (hair locks, tails, cables)."""
    for (a, ra), (b, rb) in zip(zip(pts, radii), zip(pts[1:], radii[1:])):
        A, B = F.p(a), F.p(b)
        axis = unit(B - A)
        bn = unit(np.cross(axis, VIEW))  # across the lock, in view

        def tan(Q, axis=axis):
            return np.broadcast_to(axis, Q.shape)

        def sfn(Q, A=A, bn=bn, sw=sw * F.s):
            return ((Q - A) @ bn) / sw

        P.cone(F, a, b, ra, rb, mat, k=k, sub=sub, tan=tan, sfn=sfn)


def body_coords(B):
    """World points -> body-frame coordinates (for paint functions)."""
    return lambda P: (P - B.T) @ B.R / B.s


def eye(R, cx, cy, w, h, outer, look, col, tilt=1.2, liner=2, wing=2, lashes=True, lower=True):
    """A painted eye: lids, sclera, iris, pupil and a catchlight from the key light.
    outer: +1 when the outer corner is to the right; look: iris shift (px)."""
    n = max(6, int(w * 2))
    up, lo = [], []
    for i in range(n + 1):
        t = i / n
        x = cx + outer * (t - 0.5) * w
        up.append((x, cy - h * 0.55 * math.sin(math.pi * t) ** 0.85 - tilt * t + tilt * 0.4))
        lo.append((x, cy + h * 0.42 * math.sin(math.pi * t) ** 1.1 - 0.5 * tilt * t + tilt * 0.3))
    poly_fill(R, up + lo[::-1], col["white"], front=None)
    # iris + pupil, kept inside the opening
    mask = R.img == col["white"]
    ix, iy = cx + look, cy + 0.2
    rx = min(h * 0.62, 3.3) * min(1.0, 0.55 + w / 24)
    ry = h * 0.66
    for y in range(int(iy - ry - 1), int(iy + ry + 2)):
        for x in range(int(ix - rx - 1), int(ix + rx + 2)):
            if not (0 <= y < R.h and 0 <= x < R.w) or not mask[y, x]:
                continue
            d = ((x + 0.5 - ix) / rx) ** 2 + ((y + 0.5 - iy) / ry) ** 2
            if d <= 1.0:
                R.img[y, x] = col["iris_dk"] if d > 0.55 or y + 0.5 < iy - ry * 0.2 else col["iris"]
            if ((x + 0.5 - ix) / max(rx * 0.42, 0.6)) ** 2 + ((y + 0.5 - iy) / max(ry * 0.42, 0.6)) ** 2 <= 1.0:
                R.img[y, x] = col["pupil"]
    # the lid's shadow on the top of the eyeball
    for (x, y) in up[1:-1]:
        xi, yi = int(math.floor(x)), int(math.floor(y)) + 1
        if 0 <= yi < R.h and 0 <= xi < R.w and R.img[yi, xi] == col["white"]:
            R.img[yi, xi] = col["white_sh"]
    put(R, ix - rx * 0.35, iy - ry * 0.45, col["spark"])
    if lower:
        stroke(R, lo[n // 3:], col["lid_lo"])
    stroke(R, up, col["liner"], width=liner)
    if wing:
        ex, ey = up[-1]
        stroke(R, [(ex, ey), (ex + outer * wing, ey - wing * 0.6), (ex + outer * (wing + 1.5), ey - wing * 0.9)], col["liner"])
    if lashes:
        for t in (0.62, 0.78, 0.9):
            x, y = up[int(t * n)]
            put(R, x + outer * 0.5, y - 1, col["liner"])
    stroke(R, [(x, y - 2.2 - 0.6 * math.sin(math.pi * i / n)) for i, (x, y) in enumerate(up)][1:-1], col["crease"])


def brow(R, pts, thick, col_dark, col_light=None):
    """A tapered brow along pts (inner -> outer), filled as a polygon."""
    n = len(pts)
    top = [(x, y) for (x, y) in pts]
    bot = [(x, y + thick * (1 - 0.7 * i / max(1, n - 1)) + 0.4) for i, (x, y) in enumerate(pts)]
    poly_fill(R, top + bot[::-1], col_dark, front="on")
    if col_light is not None:
        stroke(R, pts[: max(2, n // 2)], col_light)


def paine_bust():
    m = Model()
    B = Frame(face_left(34), (10, 0, 0))
    # head turned a little more toward us, chin down a touch, a slight tilt
    H = B.sub(rot_y(math.radians(16)) @ rot_z(math.radians(-5)) @ rot_x(math.radians(-3)), (8, 158, 0))
    S, L = MAT["p_skin"], MAT["p_lips"]
    head = m.part(1)
    human_head(head, H, S, jaw=0.92, chin=0.9, nose=0.9, cheek=1.0)
    head.cone(B, (-1, 96, 0), (5, 136, 0), 17, 16, S, k=6)  # neck
    # hair: a sleek cap, a sharp fringe, a lock by the near ear, the high ponytail
    hair = m.part(2)
    tie_w = H.p((-30.0, 46.0, 0.0))
    tx, ty = tie_w[0], tie_w[1]
    hm = MAT["p_hair"]
    hair.ell(H, (-6, 11, 0), (47, 47, 40), hm, tan=lambda Q: tie_w[None, :] - Q,
             sfn=lambda Q: np.arctan2(Q[:, 1] - ty, Q[:, 0] - tx) * 16.0)
    hair.plane(H, (31, 31, 0), (1, -1.15, 0), k=3)
    chain(hair, H, [(12, 49, -20), (29, 43, -8), (38, 32, 6), (38.5, 20, 18), (34, 7, 27), (27, -6, 31)],
          [7, 8.5, 7.5, 6, 4.5, 2.5], hm, k=8, sw=1.7)
    chain(hair, H, [(6, 50, -6), (22, 46, 8), (30, 36, 21), (28, 24, 31)], [6, 7, 5.5, 3.5], hm, k=8, sw=1.7)
    chain(hair, H, [(16, 32, -33), (21, 14, -38), (22, -6, -37), (19, -24, -33)], [7, 6.5, 5, 2.5], hm, k=6, sw=1.7)
    tie = m.part(9)
    tie.cone(H, (-30, 44, 0), (-41, 54, 0), 9.5, 9, MAT["p_neon"], k=1)
    t0 = B.R.T @ (H.p((-43, 58, 0)) - B.T)
    tail = [t0 + np.array(d, float) for d in ((0, 0, 0), (-10, 8, 2), (-24, 8, 4), (-36, -4, 6), (-42, -24, 6),
                                              (-42, -48, 4), (-38, -72, 2), (-32, -92, 0))]
    chain(hair, B, tail, [8, 12, 13, 12.5, 11.5, 10, 7.5, 4], hm, k=7, sw=1.7)
    # techwear: a black jacket, a high collar with a neon edge, harness straps
    bc = body_coords(B)
    lea = MAT["p_leather"]

    def torso_paint(P, n, mats):
        Q = bc(P)
        out = mats.copy()
        on = mats == lea.id
        # two harness straps over the shoulders and a sternum strap
        st = (np.abs(np.abs(Q[:, 2]) - 17) < 4.0) & (Q[:, 0] > 8) & (Q[:, 1] < 104)
        st |= (np.abs(Q[:, 1] - 62) < 3.6) & (np.abs(Q[:, 2]) < 18) & (Q[:, 0] > 14)
        out[on & st] = MAT["p_strap"].id
        # neon trim: down the outside of the sleeves and over the shoulders
        out[on & (np.abs(Q[:, 0] + 6) < 1.5) & (np.abs(Q[:, 2]) > 44) & (Q[:, 1] < 92)] = MAT["p_neon"].id
        out[on & (np.abs(Q[:, 1] - (99 - 0.32 * np.abs(Q[:, 2]))) < 1.3) & (np.abs(Q[:, 2]) > 26) & (Q[:, 0] > -12)] = MAT["p_neon"].id
        return out

    T = m.part(3, paint=torso_paint)
    T.ell(B, (0, 44, 0), (38, 56, 48), lea)
    for zs in (-1, 1):
        T.ell(B, (20, 50, 18 * zs), (14, 15, 15), lea, k=10)
        T.cone(B, (-4, 98, 14 * zs), (-6, 88, 46 * zs), 12, 19, lea, k=12)
        T.ell(B, (-5, 80, 50 * zs), (21, 22, 19), lea, k=10)
        T.cone(B, (-6, 74, 53 * zs), (-10, 0, 56 * zs), 18, 16, lea, k=8)
    buckle = m.part(6)
    buckle.box(B, (36, 62, 0), (3.5, 4.5, 6), MAT["p_metal"], R=rot_y(math.radians(-6)), rr=1.5)
    buckle.ell(B, (39.5, 62, 0), (1.4, 2.2, 3.2), MAT["p_cellhot"])

    def collar_paint(P, n, mats):
        Q = bc(P)
        out = mats.copy()
        out[Q[:, 1] > 118.5] = MAT["p_neon"].id
        return out

    col = m.part(5, paint=collar_paint)
    col.cone(B, (-3, 90, 0), (-1, 122, 0), 24, 22, lea)
    col.cone(B, (-3, 88, 0), (-1, 124, 0), 20.5, 18.5, None, sub=True, k=1)
    col.plane(B, (13, 0, 0), (1, 0, 0), k=2)
    # the back rig's cells, glowing over her far shoulder
    rig = m.part(7)
    rig.box(B, (-34, 112, 22), (12, 22, 20), MAT["p_pad"], rr=6)
    cells = m.part(8)
    for z in (12, 28):
        cells.cone(B, (-44, 100, z), (-44, 132, z), 4.2, 4.2, MAT["p_cell"])
    # the compound bow slung on her back: the upper limb curving up past the
    # ponytail, a glowing cam, a neon strip down the limb and the string
    toward = B.R.T @ np.array([0.0, 0.0, 1.0])  # the viewer, in body space
    limb_pts = [np.array(p_) for p_ in ((-30, 30, -44), (-36, 100, -36), (-36, 150, -30), (-28, 180, -27), (-18, 196, -25))]
    bow = m.part(4)
    chain(bow, B, limb_pts, [6.5, 6.0, 5.2, 4.4, 3.6], MAT["p_bow"], k=2)
    cam = np.array((-14.0, 203.0, -25.0))
    Rc = np.stack([np.array([1.0, 0, 0]), np.array([0, 1.0, 0]), np.array([0, 0, 1.0])], axis=1)
    bow.ell(B, cam, (11, 11, 4), MAT["p_bow"], R=basis_from(toward) @ rot_y(math.pi / 2), k=1)
    hub = m.part(10)
    hub.ell(B, cam + toward * 4.0, (6.5, 6.5, 1.6), MAT["p_cell"], R=basis_from(toward) @ rot_y(math.pi / 2))
    hub.ell(B, cam + toward * 5.2, (2.8, 2.8, 1.0), MAT["p_cellhot"], R=basis_from(toward) @ rot_y(math.pi / 2))
    strip = m.part(11)
    chain(strip, B, [p_ + toward * 5.4 for p_ in limb_pts[:4]], [1.6, 1.6, 1.5, 1.3], MAT["p_neon"], k=0.5)
    PAINE_BOW["string"] = [B.p(cam - np.array([8.0, 6.0, 0.0])), B.p(np.array((-10.0, -10.0, -40.0)))]
    return m, B, H


PAINE_BOW = {}


PAINE_FACE = {"white": pal("#f0dde0"), "white_sh": pal("#b99ea2"), "iris": pal("#ff3b6b"), "iris_dk": pal("#a8113e"),
              "pupil": pal("#3a0414"), "spark": pal("#ffffff"), "liner": pal("#1a0610"), "lid_lo": pal("#b0574f"),
              "crease": pal("#b0574f"), "lip": pal("#b8414e"), "lip_dk": pal("#8e2738"), "lip_hi": pal("#e07a7e"),
              "mouth": pal("#4a0f1e"), "teeth": pal("#f2e6e0"), "nose_sh": pal("#b0574f"), "nostril": pal("#5c2230"),
              "nose_hi": pal("#ffd2b4")}


def paine_bust_finish(R, m, B, H):
    R.cleanup()
    R.inner_lines(dz=3)
    F = PAINE_FACE
    for side in (-1, 1):  # -1: the near eye (her left), +1: the far one
        z = 14.0 * side
        cx, cy, _ = proj(R, H, (face_x(z) + 0.5, 1.0, z))
        k = facing(H, (0.8, 0.05, 0.6 * side))
        w = 15.0 * float(np.clip(k * 1.15, 0.45, 1.0))
        outer = 1 if side < 0 else -1
        eye(R, cx, cy, w, 6.0, outer, 1.6 if side < 0 else 0.8, F, tilt=1.4, liner=2, wing=3 if side < 0 else 1)
        # the glow: a faint red bloom on the lid and under the eye
        for dx in (-2, 0, 2):
            put(R, cx + dx * outer, cy + 4.5, pal("#c8546a"), front="on")
        lift = 1.2 if side > 0 else 0.0
        pts = [proj(R, H, (face_x((4 + 16 * t) * side, 10) + 1.5, 9.0 + lift + 2.2 * math.sin(math.pi * min(1, t * 1.25) * 0.85),
                           (4 + 16 * t) * side))[:2] for t in np.linspace(0, 1, 12)]
        brow(R, pts, 2.8 if side < 0 else 2.2, pal("#24060f"), pal("#521027"))
    paint_nose(R, H, F, nose=0.9)
    paint_lips(R, H, F, width=8.0, smirk=1.6, y=-22.5)
    R.outline()
    # the bow's neon string, from the cam down behind her shoulder
    a, b = (R.project(p_) for p_ in PAINE_BOW["string"])
    for (x, y) in line_px(a[0], a[1], b[0], b[1]):
        if 0 <= x < R.w and 0 <= y < R.h and (R.img[y, x] < 0 or MATS[R.mat[y, x]] in (MAT["p_bow"], MAT["p_hair"])):
            put(R, x, y, pal("#ffc8d6"))


def tetsu_bust():
    m = Model()
    B = Frame(face_left(30), (4, -6, 0))
    H = B.sub(rot_y(math.radians(14)) @ rot_z(math.radians(-6)), (10, 150, 0))
    ch, dk, tr, coat, mk = MAT["t_chrome"], MAT["t_dark"], MAT["t_trim"], MAT["t_coat"], MAT["t_mask"]
    hc = lambda P: (P - H.T) @ H.R / H.s
    bc = body_coords(B)

    def head_paint(P, n, mats):
        Q = hc(P)
        out = mats.copy()
        face = Q[:, 0] > 4.0
        out[~face & (mats == mk.id)] = dk.id  # the cowl
        # the menpo's glowing eye slit and the oni's grin (a row of fangs)
        out[face & (np.abs(Q[:, 1] - 1.5) < 2.6) & (Q[:, 0] > 24)] = MAT["t_glow"].id
        grin = face & (np.abs(Q[:, 1] + 23.0) < 2.2) & (Q[:, 0] > 22) & (np.abs(Q[:, 2]) < 15)
        out[grin] = MAT["t_glow"].id
        fang = face & (Q[:, 1] < -20.5) & (Q[:, 1] > -29) & (Q[:, 0] > 22) & (np.abs(np.abs(Q[:, 2]) - 7.0) < 1.6)
        out[fang] = MAT["t_glowhot"].id
        return out

    head = m.part(1, paint=head_paint)
    human_head(head, H, mk, jaw=1.1, chin=1.05, nose=0.7, cheek=1.2)
    for zs in (-1, 1):  # brow ridges and cheek plates of the oni menpo
        head.ell(H, (27, 14, 11 * zs), (6, 4, 12), mk, R=rot_x(0.45 * zs) @ rot_z(-0.3), k=4)
        head.ell(H, (20, -16, 23 * zs), (12, 12, 7), mk, R=rot_y(-0.5 * zs), k=5)
    # the kasa: wide, weathered straw, tipped forward; a band of blue light on top
    Fk = H.sub(rot_z(-0.1), (-2, 46, 0))

    def hat_paint(P, n, mats):
        Q = (P - Fk.T) @ Fk.R / Fk.s
        out = mats.copy()
        ang = np.arctan2(Q[:, 2], Q[:, 0])
        r = np.sqrt(Q[:, 0] ** 2 + Q[:, 2] ** 2)
        rib = np.mod(ang / (2 * math.pi) * 40.0, 1.0) < 0.14
        ring = np.mod(r, 13.0) < 1.8
        out[(rib | ring) & (r > 8.0)] = far(MAT["t_straw"]).id
        out[np.abs(r - 72.0) < 2.4] = MAT["t_glow"].id
        return out

    hat = m.part(2, paint=hat_paint)
    hat.ccone(Fk, (0, 0, 0), 15.0, 98.0, 7.0, MAT["t_straw"], rr=2.5)
    hat.ell(Fk, (0, 17, 0), (8, 6, 8), MAT["t_straw"], k=4)
    # the coat's high collar, a chrome gorget, lacquer sode edged in blue
    nk = m.part(3)
    nk.cone(B, (0, 96, 0), (6, 128, 0), 15, 13, dk)

    def collar_paint(P, n, mats):
        Q = bc(P)
        out = mats.copy()
        out[(Q[:, 1] > 118) & (mats == coat.id)] = tr.id
        return out

    col = m.part(4, paint=collar_paint)
    col.cone(B, (-3, 88, 0), (-1, 122, 0), 30, 27, coat)
    col.cone(B, (-3, 86, 0), (-1, 124, 0), 25, 22, None, sub=True, k=1)
    col.plane(B, (16, 0, 0), (1, 0, 0), k=2)

    def chest_paint(P, n, mats):
        Q = bc(P)
        out = mats.copy()
        out[(mats == ch.id) & (np.abs(Q[:, 2]) < 1.6) & (Q[:, 0] > 30) & (Q[:, 1] > 30) & (Q[:, 1] < 80)] = MAT["t_glow"].id
        return out

    T = m.part(5, paint=chest_paint)
    T.ell(B, (0, 40, 0), (44, 58, 52), coat)
    T.ell(B, (24, 56, 0), (18, 30, 20), ch, k=6)  # the plastron between the lapels
    T.cone(B, (-6, 0, 0), (-6, 26, 0), 46, 48, dk, k=6)
    for zs in (-1, 1):
        for i, (y, z, tilt) in enumerate(((92, 56, 0.32), (76, 64, 0.5))):
            Rp = rot_x(tilt * zs) @ rot_z(0.08)
            lame = m.part(8 + i * 2)
            lame.ell(B, (-4, y, z * zs), (34, 10, 27), mk, R=Rp)
            edge = m.part(9 + i * 2)
            edge.ell(B, (-4, y - 3, (z + 1) * zs), (34.5, 8.5, 27.5), tr, R=Rp)
        arm = m.part(12)
        arm.cone(B, (-6, 62, 62 * zs), (-8, 0, 64 * zs), 21, 19, ch)
    # the twin katanas crossed behind his shoulders, blades of blue light
    sw = m.part(13)
    for (a_, b_) in (((-40, 20, 46), (-58, 232, -58)), ((-40, 20, -46), (-58, 232, 58))):
        a_, b_ = np.array(a_, float), np.array(b_, float)
        d = unit(b_ - a_)
        sw.cone(B, a_, a_ + d * 26, 4.0, 4.0, dk)
        sw.ell(B, a_ + d * 27, (2.2, 9, 9), ch, R=basis_from(d))
        chain(sw, B, [a_ + d * 29, a_ + d * 120, b_], [3.6, 3.4, 1.6], MAT["t_blade"], k=1)
    return m, B, H


TETSU_FACE = {"glow": pal(BLUE), "core": pal("#dff0ff"), "halo": pal("#1f5fc2"), "scar": pal("#15172a"), "scar_hi": pal("#d6dbf2")}


def tetsu_bust_finish(R, m, B, H):
    R.cleanup()
    R.inner_lines(dz=3)
    F = TETSU_FACE
    # a hot core in the eye slit on the near side
    x, y, _ = proj(R, H, (face_x(-11.0) + 1.0, 1.5, -11.0))
    disc(R, x, y, 3.0, 1.2, F["core"])
    R.outline()


def sudo_bust():
    m = Model()
    B = Frame(face_left(28), (2, -4, 0))
    # the slouch: head pushed forward and down, a nervous tilt
    H = B.sub(rot_y(math.radians(18)) @ rot_z(math.radians(-7)) @ rot_x(math.radians(5)), (18, 150, 0))
    sk = MAT["s_skin"]
    bc = body_coords(B)
    head = m.part(1)
    human_head(head, H, sk, jaw=1.03, chin=0.92, nose=1.1, cheek=1.1)
    head.cone(B, (2, 92, 0), (14, 128, 0), 16, 15, sk, k=6)
    hair = m.part(2)
    hm = MAT["s_hair"]
    crown = H.p((-6, 30, 0))

    def cap_tan(Q):
        return Q - crown[None, :]

    def cap_s(Q):
        return np.arctan2(Q[:, 1] - crown[1], Q[:, 0] - crown[0]) * 14.0

    hair.ell(H, (-6, 13, 0), (47, 46, 40), hm, tan=cap_tan, sfn=cap_s)
    hair.plane(H, (30, 26, 0), (1, -1.0, 0), k=3)
    # messy clumps going every which way, a few falling over the forehead
    tufts = [((18, 40, -14), (32, 50, -22), (42, 44, -30)), ((6, 46, 2), (18, 58, 6), (30, 58, 2)),
             ((-10, 46, -12), (-16, 58, -22), (-12, 64, -32)), ((-22, 40, 10), (-36, 50, 16), (-44, 56, 10)),
             ((-30, 26, -18), (-46, 30, -28), (-56, 24, -36)), ((20, 38, 16), (34, 44, 26), (44, 38, 32)),
             ((-34, 8, 10), (-48, 2, 16), (-54, -8, 18)), ((26, 34, -4), (38, 26, -8), (43, 14, -10)),
             ((28, 32, 8), (40, 22, 12), (43, 10, 13)), ((22, 38, -22), (34, 32, -32), (37, 20, -38)),
             ((-4, 46, 18), (-12, 56, 30), (-8, 58, 40)), ((-36, 20, -4), (-52, 20, -6), (-60, 10, -4)),
             ((8, 44, -24), (14, 52, -36), (22, 48, -44)), ((-20, 42, -2), (-30, 56, -6), (-30, 64, -14))]
    for a_, m_, b_ in tufts:
        chain(hair, H, [a_, m_, b_], [8.5, 5, 1.4], hm, k=6, sw=1.8)
    # a black leather jacket (the keynote look) over a heather tee, collar up
    jk, tee, pl = MAT["s_jacket"], MAT["s_tee"], MAT["s_plastic"]

    def jacket_paint(P, n, mats):
        Q = bc(P)
        out = mats.copy()
        opening = (Q[:, 0] > 14) & (np.abs(Q[:, 2]) < 15 + 0.12 * (96 - Q[:, 1]))
        out[(mats == jk.id) & opening] = tee.id
        # a small green prompt on the tee, the pack's straps over the shoulders
        out[(mats == tee.id) & (np.abs(Q[:, 1] - 52) < 2.6) & (np.abs(Q[:, 2] - 3) < 6)] = MAT["s_led"].id
        out[(mats == jk.id) & (np.abs(np.abs(Q[:, 2]) - 33) < 5.5) & (Q[:, 0] > 4) & (Q[:, 1] > 30)] = pl.id
        return out

    T = m.part(4, paint=jacket_paint)
    T.ell(B, (0, 40, 0), (44, 60, 52), jk)
    for zs in (-1, 1):
        T.cone(B, (-2, 92, 14 * zs), (2, 80, 48 * zs), 14, 22, jk, k=12)
        T.ell(B, (0, 72, 50 * zs), (24, 24, 22), jk, k=10)
        T.cone(B, (0, 68, 54 * zs), (6, 0, 58 * zs), 22, 20, jk, k=8)
    # the turned-up collar and its lapels
    col = m.part(5)
    col.cone(B, (-4, 92, 0), (-6, 122, 0), 30, 33, jk)
    col.cone(B, (-4, 90, 0), (-6, 124, 0), 24, 27, None, sub=True, k=1)
    col.plane(B, (14, 0, 0), (1, 0, 0), k=2)
    lap = m.part(6)
    for zs in (-1, 1):
        lap.box(B, (26, 74, 22 * zs), (4, 22, 9), jk, R=rot_x(0.42 * zs) @ rot_z(-0.25), rr=3)

    # the battery pack's top over the shoulders, its charge LEDs
    def pack_paint(P, n, mats):
        Q = bc(P)
        out = mats.copy()
        bars = (Q[:, 2] < -40) & (np.abs(Q[:, 0] + 46) < 9) & (np.mod(Q[:, 0] + 46 + 9, 6.0) < 3.0) & (Q[:, 1] > 104) & (Q[:, 1] < 126)
        out[bars] = MAT["s_led"].id
        return out

    bp = m.part(7, paint=pack_paint)
    bp.box(B, (-46, 104, 0), (16, 32, 48), pl, rr=7)
    bp.cone(B, (-50, 134, -30), (-54, 172, -34), 2.2, 1.8, MAT["s_metal"])
    bp.ell(B, (-54, 174, -34), (4, 4, 4), MAT["s_led"])
    # the EMP Blaster resting on his near shoulder, the flared emitter up behind
    # him, glowing; its cable runs back into the pack
    # (up, toward screen-right and a little toward us, so the emitter's face shows)
    a = unit(np.array([0.0, 1.0, 0.0]) + B.R.T @ np.array([0.62, 0.0, 0.0]) + B.R.T @ np.array([0.0, 0.0, 0.55]))
    base = np.array([36.0, 30.0, -62.0])
    gun = m.part(12)
    up = unit(np.cross(a, np.array([0.0, 0.0, 1.0])))
    Rg = np.stack([a, up, np.cross(a, up)], axis=1)
    gun.box(B, base + a * 30, (30, 10, 9), MAT["s_gun"], R=Rg, rr=4)
    gun.cone(B, base + a * 58, base + a * 92, 7.5, 8, MAT["s_gun"])
    for t in (66, 75, 84):
        gun.ell(B, base + a * t, (3, 10.5, 10.5), MAT["s_copper"], R=Rg, k=1)
    fl = m.part(13)
    fl.ccone(B.sub(np.eye(3), base + a * 101), (0, 0, 0), 9, 8, 24, MAT["s_gun"], R=np.stack([up, a, -np.cross(a, up)], axis=1), rr=2)
    face = m.part(14)
    face.ell(B, base + a * 111, (1.6, 20, 20), MAT["s_led"], R=Rg)
    face.ell(B, base + a * 112, (1.4, 10, 10), MAT["s_ledhot"], R=Rg)
    cab = m.part(9)
    chain(cab, B, [(-34, 126, -36), (-30, 96, -58), (-6, 60, -66), (20, 36, -64)], [4, 4, 4, 4], pl, k=2)
    return m, B, H


SUDO_FACE = {"white": pal("#f4ece6"), "white_sh": pal("#c4aea6"), "iris": pal("#5f86c9"), "iris_dk": pal("#2a3f6e"),
             "pupil": pal("#0b0408"), "spark": pal("#ffffff"), "liner": pal("#2a1416"), "lid_lo": pal("#bd7865"),
             "crease": pal("#bd7865"), "lip": pal("#b25a56"), "lip_dk": pal("#8a3f40"), "lip_hi": pal("#e08a80"),
             "mouth": pal("#3a1416"), "teeth": pal("#fff6ee"), "nose_sh": pal("#bd7865"), "nostril": pal("#64343a"),
             "nose_hi": pal("#ffe6cf")}


def glasses(R, H, col, lens_r=11.0, glare_near=True):
    """Big round glasses: thick frames, the near lens flaring with screen glare."""
    centres = []
    for side in (-1, 1):
        z = 14.5 * side
        cx, cy, _ = proj(R, H, (face_x(z) + 4.5, 0.5, z))
        k = facing(H, (0.8, 0.05, 0.6 * side))
        rx, ry = lens_r * float(np.clip(k * 1.1, 0.4, 1.0)), lens_r
        centres.append((cx, cy, rx, ry))
        if side < 0 and glare_near:
            # glare: the lens turns into a bright screen reflection, diagonal bands
            for y in range(int(cy - ry - 1), int(cy + ry + 2)):
                for x in range(int(cx - rx - 1), int(cx + rx + 2)):
                    d = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2
                    if d <= 1.0:
                        band = (x - cx) + (y - cy) * 0.9
                        c = col["glare"] if -6 < band < 1 else (col["glare_hi"] if 2 < band < 4 else None)
                        if c is not None:
                            put(R, x, y, c, front=None)
        # frame ring
        n = 40
        pts = [(cx + rx * math.cos(2 * math.pi * i / n), cy + ry * math.sin(2 * math.pi * i / n)) for i in range(n + 1)]
        stroke(R, pts, col["frame"], width=2, front=None)
    (x0, y0, r0, _), (x1, y1, r1, _) = centres
    stroke(R, [(x0 - r0, y0 - 1), (x1 + r1, y1 - 1)], col["frame"], width=2, front=None)
    stroke(R, [(x0 + r0, y0 - 2), (x0 + r0 + 18, y0 - 4)], col["frame"], width=1)


def sudo_bust_finish(R, m, B, H):
    R.cleanup()
    R.inner_lines(dz=3)
    F = SUDO_FACE
    for side in (-1, 1):
        z = 14.0 * side
        cx, cy, _ = proj(R, H, (face_x(z) + 0.5, 1.0, z))
        k = facing(H, (0.8, 0.05, 0.6 * side))
        w = 13.0 * float(np.clip(k * 1.15, 0.45, 1.0))
        eye(R, cx, cy, w, 6.4, 1 if side < 0 else -1, 0.4, F, tilt=-0.4, liner=1, wing=0, lashes=False)
        # worried brows: inner ends up
        pts = [proj(R, H, (face_x((4 + 15 * t) * side, 10) + 1.5, 12.5 - 3.5 * t, (4 + 15 * t) * side))[:2] for t in np.linspace(0, 1, 10)]
        brow(R, pts, 2.4, pal("#45210f"), pal("#6e3716"))
    paint_nose(R, H, F, nose=1.1)
    paint_lips(R, H, F, width=11.5, smirk=1.2, open_=3.6, y=-22.0, up_h=1.2, lo_h=1.6)
    glasses(R, H, {"frame": pal("#120d18"), "glare": pal("#c8ffd2"), "glare_hi": pal("#ffffff")})
    # a nervous bead of sweat
    x, y, _ = proj(R, H, (14, 20, -30))
    stamp(R, x, y, [".a.", "aba", "bcb", ".b."], {"a": pal("#d4ffff"), "b": pal("#7fd8ff"), "c": pal("#ffffff")})
    R.outline()


def make_bust(name):
    R, m, B, H = render_bust(globals()[name + "_bust"])
    globals()[name + "_bust_finish"](R, m, B, H)
    return R.to_image()


def render_bust(build):
    m, B, H = build()
    R = Render(BUST_W, BUST_H, BUST_SS, BUST_W / 2, BUST_H)
    R.render(m)
    R.shade(ao_radius=4 * BUST_SS, smooth=BUST_SS)
    R.reduce()
    return R, m, B, H


# ============================================================== the rig =====
# Sprites: 80x120 frames, 4x supersampled; world units are output pixels,
# x = 0 is the frame's centre line, y = 0 the bottom of the soles (row 113),
# so the outline lands on row 114 like the old sheets (drawn at -40, -115).
FW, FH, SPR_SS, OX, OY = 80, 120, 4, 40, 114
D = math.radians

# Proportions (pixels). About 6.5-7 heads tall: Paine ~100, Tetsu ~108, Sudo ~95.
PROPS = {
    "paine": dict(hip=49.5, waist=8.5, chest=13.0, neck=7.5, headc=9.0, head_s=0.168, shw=9.0, shy=4.6, hipw=4.4,
                  uarm=15.0, farm=13.5, thigh=23.5, shin=23.0, foot=8.0, ankle=2.4),
    "tetsu": dict(hip=52.0, waist=9.5, chest=14.5, neck=7.0, headc=8.6, head_s=0.156, shw=13.6, shy=3.8, hipw=6.4,
                  uarm=15.5, farm=14.0, thigh=24.0, shin=24.0, foot=10.0, ankle=2.8),
    "sudo": dict(hip=44.0, waist=8.0, chest=12.0, neck=6.5, headc=8.8, head_s=0.165, shw=8.6, shy=4.2, hipw=4.2,
                 uarm=13.5, farm=12.5, thigh=21.0, shin=20.5, foot=8.6, ankle=2.4),
    # v3.4: Chrome is broad and heavy (~98 + the mohawk); Flyer petite (~84)
    "chrome": dict(hip=50.0, waist=9.5, chest=15.0, neck=6.0, headc=8.2, head_s=0.148, shw=14.2, shy=3.4, hipw=6.6,
                   uarm=15.0, farm=13.5, thigh=23.0, shin=23.0, foot=9.5, ankle=2.8),
    "flyer": dict(hip=41.0, waist=7.4, chest=11.4, neck=5.4, headc=7.8, head_s=0.142, shw=7.6, shy=3.9, hipw=3.8,
                  uarm=12.0, farm=11.0, thigh=19.2, shin=18.8, foot=7.0, ankle=2.2),
}


def ik2(a, t, l1, l2, pole):
    """Two-bone IK: joint and end positions reaching from a toward t, bending toward pole."""
    a, t, pole = (np.asarray(v, float) for v in (a, t, pole))
    d = t - a
    L = float(np.linalg.norm(d))
    dirv = d / max(L, 1e-9)
    L = min(max(L, abs(l1 - l2) + 0.05), l1 + l2 - 0.05)
    ca = (l1 * l1 + L * L - l2 * l2) / (2 * l1 * L)
    sa = math.sqrt(max(0.0, 1 - ca * ca))
    pv = pole - dirv * float(pole @ dirv)
    pv = unit(pv) if np.linalg.norm(pv) > 1e-6 else unit(np.cross(dirv, [0, 0, 1]))
    return a + dirv * (l1 * ca) + pv * (l1 * sa), a + dirv * L


def limb_dir(pitch, out, zs):
    """0 = straight down, +pitch swings forward, +out lifts it to the side."""
    return np.array([math.sin(pitch) * math.cos(out), -math.cos(pitch) * math.cos(out), zs * math.sin(out)])


def skeleton(pr, po):
    """Joint positions (body space) for pose po. Limbs take (pitch, out, bend) or ('ik', target, pole)."""
    J = {}
    lean = po.get("lean", 0.0)
    # tilt: a bend toward the facing direction in the body frame (lean is in the
    # twisted torso's own frame, so a side-on archer needs tilt to bow forward)
    tilt = po.get("tilt", 0.0)
    Rp = rot_z(-tilt * 0.35) @ rot_y(po.get("ptwist", 0.0)) @ rot_z(-lean * 0.45)
    Rt = rot_z(-tilt) @ rot_y(po.get("twist", 0.0)) @ rot_z(-lean)
    pel = np.array([po.get("px", 0.0), pr["hip"] + po.get("py", 0.0), 0.0])
    waist = pel + Rp @ np.array([0, pr["waist"], 0])
    chest = waist + Rt @ np.array([0, pr["chest"], 0])
    neck = chest + Rt @ np.array([0, pr["neck"], 0])
    Rn = Rt @ rot_z(-po.get("nlean", 0.0))
    Rh = Rn @ rot_y(po.get("hyaw", 0.0)) @ rot_z(po.get("hpitch", 0.0)) @ rot_x(po.get("hroll", 0.0))
    if "head_R" in po:  # an absolute head rotation (body space): look along the arrow
        Rh = np.asarray(po["head_R"], float)
    head = neck + Rn @ np.array([1.0, pr["headc"], 0])
    J.update(pel=pel, waist=waist, chest=chest, neck=neck, head=head, Rp=Rp, Rt=Rt, Rh=Rh)
    for side, zs in (("R", 1), ("L", -1)):
        sh = chest + Rt @ np.array([-0.6, pr["shy"], zs * pr["shw"]])
        hip = pel + Rp @ np.array([0, -1.0, zs * pr["hipw"]])
        J["sh" + side], J["hip" + side] = sh, hip
        arm = po.get("arm" + side, (0.05, 0.12, 0.25))
        if arm[0] == "ik":
            el, ha = ik2(sh, arm[1], pr["uarm"], pr["farm"], arm[2])
        else:
            pitch, out, bend = arm
            el = sh + Rt @ limb_dir(pitch, out, zs) * pr["uarm"]
            ha = el + Rt @ limb_dir(pitch + bend, out * 0.6, zs) * pr["farm"]
        J["el" + side], J["ha" + side] = el, ha
        leg = po.get("leg" + side, (0.0, 0.05, 0.1))
        if leg[0] == "ik":
            kn, an = ik2(hip, leg[1], pr["thigh"], pr["shin"], leg[2])
        else:
            pitch, out, bend = leg
            kn = hip + limb_dir(pitch, out, zs) * pr["thigh"]
            an = kn + limb_dir(pitch - bend, out * 0.5, zs) * pr["shin"]
        fp = po.get("foot" + side, 0.0)  # toe pitch: + points the toe down
        toe = an + np.array([math.cos(fp), -math.sin(fp) - 0.0, 0]) * pr["foot"] + np.array([0, -pr["ankle"] * 0.4, 0])
        J["kn" + side], J["an" + side], J["toe" + side] = kn, an, toe
    return J


def plant(pr, po, J, radius=1.8):
    """How far to lift the pose so the lowest sole touches y = 0 (airborne poses float)."""
    if po.get("air"):
        return po.get("lift", 18.0)
    low = min(J[k][1] for k in ("anR", "anL", "toeR", "toeL")) - radius
    low = min(low, min(J["knR"][1], J["knL"][1]) - 3.2)  # a knee on the ground
    return -low


def mirror(po):
    """Swap left and right in a pose."""
    out = {}
    for k, v in po.items():
        if k.endswith("R") and k[:-1] in ("arm", "leg", "foot"):
            out[k[:-1] + "L"] = v
        elif k.endswith("L") and k[:-1] in ("arm", "leg", "foot"):
            out[k[:-1] + "R"] = v
        elif k in ("twist", "ptwist", "hyaw", "hroll"):
            out[k] = -v
        else:
            out[k] = v
    return out


def run_cycle(base, contact, drive):
    """Four frames: contact R, drive (L knee up), contact L, drive (R knee up)."""
    f0 = dict(base, **contact)
    f1 = dict(base, **drive)
    return [f0, f1, mirror(f0), mirror(f1)]


# ========================================================= sprite views =====
VIEWS = {"right": rot_y(-D(32)), "left": rot_y(math.pi + D(32)), "front": rot_y(-math.pi / 2 + D(16)),
         "back": rot_y(math.pi / 2 + D(14))}


def rel(J, spec):
    """IK targets may be given relative to a joint: ('chest', (dx, dy, dz))."""
    if isinstance(spec, tuple) and len(spec) == 2 and isinstance(spec[0], str):
        return J[spec[0]] + np.asarray(spec[1], float)
    return np.asarray(spec, float)


def pose_joints(pr, po):
    """skeleton() with IK targets resolved against the torso first."""
    po2 = dict(po)
    for k in ("armR", "armL", "legR", "legL"):
        v = po.get(k)
        if v is not None and v[0] == "ik" and isinstance(v[1], tuple) and isinstance(v[1][0], str):
            po2[k] = ("ik", (0.0, 0.0, 0.0), v[2])
    J = skeleton(pr, po2)
    for k in ("armR", "armL", "legR", "legL"):
        v = po.get(k)
        if v is not None and v[0] == "ik":
            po2[k] = ("ik", rel(J, v[1]), np.asarray(v[2], float))
    return skeleton(pr, po2)


def limb(P, F, a, b, r1, r2, mat, k=0.8):
    P.cone(F, a, b, r1, r2, mat, k=k)


def tail_points(start, n, seg, a0, curl, wave, phase, side_drift=0.0):
    """A hanging chain (ponytail, scarf tail) in body space: angle 0 = down, + = toward the back."""
    pts = [np.asarray(start, float)]
    for i in range(n):
        a = a0 + curl * i + wave * math.sin(phase + i * 1.1) * (i / n)
        pts.append(pts[-1] + np.array([-math.sin(a), -math.cos(a), side_drift]) * seg)
    return pts


def to_body(Bf, w):
    return Bf.R.T @ (np.asarray(w, float) - Bf.T)


def tail_spec(spec, Bf, H, n, out=(-0.6, 0.8, 0.0), end=0.35):
    """A ponytail's (start angle, curl, wave): given, or "hang": it leaves the
    head along `out` (head space) and falls under gravity to hang at `end`."""
    if spec != "hang":
        return spec
    o = Bf.R.T @ unit(H.d(out))
    a0 = math.atan2(-o[0], -o[1])
    if a0 < -0.6:  # pointing up or forward: fall over the back, never over the face
        a0 += 2 * math.pi
    a0 = min(a0, 2.2)  # hair is heavy: it never stands up much past level
    return a0, (end - a0) / (n - 1), 0.0


class Sprite:
    """A frame being built: model, frames for body / head, and 1x finishing steps.

    "left" frames are the "right" frame mirrored (the light still lands top-left):
    the bow, blades and blaster stay in the same hand on screen, and every effect
    anchor mirrors exactly, so the game flips one set of anchors with the facing."""

    def __init__(self, pr, po, view, fw=FW):
        self.mirror = view == "left"
        view = "right" if self.mirror else view
        self.pr, self.po, self.view = pr, po, view
        # fw: the frame's width (v3.4: Chrome's hammer swings need a wider frame);
        # the feet stay on the centre line
        self.fw, self.ox = fw, fw / 2
        self.J = J = pose_joints(pr, po)
        lift = plant(pr, po, J)
        self.rebase(VIEWS[view], (po.get("dx", 0.0), lift, 0.0))
        self.m = Model()
        self.anchors = {}  # named body-space points (where the game's effects attach)
        self.after = []  # (fn(R)) run on the 1x image before the outline
        self.late = []  # run after the outline (thin glowing lines)

    def rebase(self, R, T):
        """Place the body frame (and the head / torso frames hung on it)."""
        J, pr = self.J, self.pr
        self.Bf = Frame(R, T)
        self.H = self.Bf.sub(J["Rh"], J["head"], pr["head_s"])
        self.Ft = self.Bf.sub(J["Rt"], J["chest"])
        self.Fw = self.Bf.sub(J["Rp"], J["waist"])
        self.Fp = self.Bf.sub(J["Rp"], J["pel"])

    def near(self):
        """+1 if the body's right side faces us, -1 if the left does."""
        return 1 if self.Bf.R[2, 2] > 0 else -1

    def px(self, F, p):
        w = F.p(p)
        return w[0] + self.ox, OY - w[1], float(w[2])

    def render(self):
        R = Render(self.fw, FH, SPR_SS, self.ox, OY, mirror=self.mirror)
        R.render(self.m)
        R.shade(ao_radius=2 * SPR_SS, smooth=1)
        R.reduce()
        R.cleanup()
        R.inner_lines(dz=2.0)
        for fn in self.after:
            fn(R)
        R.outline()
        for fn in self.late:
            fn(R)
        return R


def eyes_1x(S, R, F, styles):
    """Tiny 1x eyes from the head frame: styles['near'/'far'/'front'] are ASCII maps
    centred on the eye ('o' marks the anchor); maps face right and are mirrored."""
    H = S.H
    pts = []
    for side in (-1, 1):
        z = 14.0 * side
        x, y, wz = S.px(H, (face_x(z) + 1.0, 1.0, z))
        f = facing(H, (0.8, 0.05, 0.6 * side))
        pts.append((wz, x, y, f, side))
    pts.sort(reverse=True)
    front = S.view == "front"
    for rank, (wz, x, y, f, side) in enumerate(pts):
        if f < 0.12 or S.view == "back":
            continue
        key = "front" if front else ("near" if rank == 0 else "far")
        rows = styles[key]
        flip = (S.view == "left") or (front and side > 0)
        oy_ = [j for j, r in enumerate(rows) if "o" in r][0]
        r0 = rows[oy_][::-1] if flip else rows[oy_]
        ox_ = r0.index("o")
        for j, row in enumerate(rows):
            row = row[::-1] if flip else row
            for i, ch in enumerate(row):
                if ch in ". ":
                    continue
                put(R, x + i - ox_, y + j - oy_, styles["key"][ch.lower() if ch == "o" else ch], front="on")


def mouth_1x(S, R, cols, width=1, y=-23.0, smile=0):
    if S.view == "back":
        return
    x, yy, _ = S.px(S.H, (face_x(0, y) + 1.5, y, 0))
    d = -1 if S.view == "left" else 1
    if S.view == "front":
        for i in range(-width, width + 1):
            put(R, x + i, yy, cols[0], front="on")
        return
    put(R, x, yy, cols[0], front="on")
    put(R, x - d, yy - smile, cols[1], front="on")


# ================================================================ PAINE =====
PAINE_EYES = {
    # her eyes glow a little: a hot red iris instead of a coloured one
    "near": ["KKK", "wo."], "far": ["K", "o"], "front": ["KK", "ow"],
    "key": {"K": pal("#1a0610"), "w": pal("#f6dde2"), "o": pal("#ff3b6b")},
}


def paine_sprite(pr, po, view):
    S = Sprite(pr, po, view)
    J, Bf, H, Ft, Fw, Fp, m = S.J, S.Bf, S.H, S.Ft, S.Fw, S.Fp, S.m
    sk, suit, strap, pad = MAT["p_skin"], MAT["p_leather"], MAT["p_strap"], MAT["p_pad"]
    side_view = view in ("left", "right")
    nearside = S.near()
    head = m.part(1)
    human_head(head, H, sk, jaw=0.9, chin=0.9, nose=0.95)
    head.cone(Bf, J["neck"] + J["Rt"] @ np.array([0, -2.5, 0]), J["head"] + J["Rh"] @ np.array([-0.6, -4.5, 0]), 2.2, 2.0, sk, k=0.6)
    # hair: a sleek cap, a sharp fringe, a lock by the ear and the high ponytail
    hm = MAT["p_hair"]
    hair = m.part(2)
    tie_w = H.p((-30.0, 46.0, 0.0))
    hair.ell(H, (-5, 11, 0), (46.5, 46, 39.5), hm, tan=lambda Q: tie_w[None, :] - Q,
             sfn=lambda Q: np.arctan2(Q[:, 1] - tie_w[1], Q[:, 0] - tie_w[0]) * 5.0)
    hair.plane(H, (31, 31, 0), (1, -1.15, 0), k=3)
    chain(hair, H, [(12, 49, -20), (29, 43, -8), (38, 32, 6), (38.5, 20, 18), (34, 7, 27)], [7, 8.5, 7.5, 5.5, 2.5], hm, k=7, sw=5)
    chain(hair, H, [(16, 32, -33), (21, 14, -37), (21, -6, -35)], [6.5, 5.5, 2.5], hm, k=6, sw=5)
    tie = m.part(3)
    tie.cone(H, (-30, 44, 0), (-40, 53, 0), 9, 8.5, MAT["p_neon"])
    t0 = to_body(Bf, H.p((-43, 57, 0)))
    a0, curl, wave = tail_spec(po.get("tail", (2.2, -0.36, 0.0)), Bf, H, 7)
    tail = m.part(3)
    chain(tail, Bf, tail_points(t0, 7, 4.3, a0, curl, wave, po.get("phase", 0.0)),
          [2.0, 2.5, 2.5, 2.3, 2.0, 1.6, 1.1, 0.5], hm, k=0.8, sw=0.8)
    # techwear: a fitted jacket with a high collar, harness straps, a belt
    fc = lambda F: (lambda P: (P - F.T) @ F.R)

    def torso_paint(P, n, mats):
        Qt, Qp = fc(Ft)(P), fc(Fp)(P)
        out = mats.copy()
        on = mats == suit.id
        st = (np.abs(np.abs(Qt[:, 2]) - 3.1) < 0.75) & (Qt[:, 0] > 1.2) & (Qt[:, 1] > -5.0)
        st |= (np.abs(Qt[:, 1] + 0.6) < 0.65) & (np.abs(Qt[:, 2]) < 3.6) & (Qt[:, 0] > 2.0)
        out[on & st] = strap.id
        belt = (Qp[:, 1] > 2.9) & (Qp[:, 1] < 4.6)
        out[on & belt] = strap.id
        out[on & belt & (Qp[:, 0] > 3.0) & (np.abs(Qp[:, 2]) < 1.3)] = MAT["p_metal"].id
        return out

    T = m.part(4, paint=torso_paint)
    T.ell(Ft, (0.3, 0.4, 0), (4.2, 7.0, 6.1), suit)
    for zs in (-1, 1):
        T.ell(Ft, (2.5, 0.8, 2.6 * zs), (1.9, 2.0, 1.9), suit, k=1.2)
        T.ell(Ft, (-0.6, 4.6, 7.7 * zs), (2.6, 2.6, 2.6), suit, k=1.5)
        T.box(Fp, (0.4, 3.6, 5.2 * zs), (1.6, 1.5, 1.0), pad, R=rot_y(0.3 * zs), rr=0.5, k=0.3)  # belt pouches
    T.ell(Fw, (0.2, 0.6, 0), (3.4, 5.4, 4.6), suit, k=2.5)
    T.ell(Fp, (0.0, 0.4, 0), (4.1, 4.8, 5.9), suit, k=2.5)
    col = m.part(5)
    col.cone(Bf, J["neck"] + J["Rt"] @ np.array([0, -2.8, 0]), J["neck"] + J["Rt"] @ np.array([0.5, 1.2, 0]), 3.3, 3.0, suit, k=0.5)

    # the back rig: a compact power pack, glowing cells down its sides and back
    def rig_paint(P, n, mats):
        Q = fc(Ft)(P)
        out = mats.copy()
        rows = (np.abs(Q[:, 1] - 1.3) < 3.6) & (np.mod(Q[:, 1] + 20.0, 2.4) < 1.0)
        out[rows & (np.abs(Q[:, 2]) > 3.0) & (Q[:, 0] < -4.6) & (Q[:, 0] > -7.9)] = MAT["p_cell"].id
        return out

    rig = m.part(10, paint=rig_paint)
    rig.box(Ft, (-6.2, 1.3, 0), (2.3, 4.9, 3.7), pad, rr=1.1)
    rig.cone(Ft, (-6.4, 6.0, -2.4), (-7.0, 9.6, -2.8), 0.45, 0.4, MAT["p_metal"])  # a stub antenna
    rig.ell(Ft, (-7.0, 9.8, -2.8), (0.75, 0.75, 0.75), MAT["p_cellhot"])
    cells = m.part(13)
    for z in (-1.9, 1.9):  # two glowing cells standing out of the pack
        cells.cone(Ft, (-8.5, -1.8, z), (-8.5, 4.2, z), 0.75, 0.75, MAT["p_cell"])
    # arms (dark gloves; an archer's bracer on the bow arm) and legs (knee pads, boots)
    for side, g in (("R", 6), ("L", 7)):
        zs = 1 if side == "R" else -1
        isnear = zs == nearside or not side_view
        su, pd = (suit, pad) if isnear else (far(suit), far(pad))
        sh, el, ha = J["sh" + side], J["el" + side], J["ha" + side]
        A = m.part(g)
        A.ell(Bf, sh, (2.6, 2.8, 2.6), su)
        limb(A, Bf, sh, el, 2.4, 2.0, su)
        limb(A, Bf, el, ha, 2.05, 1.75, su)
        if side == "L":
            A.cone(Bf, el + (ha - el) * 0.3, el + (ha - el) * 0.86, 2.3, 2.05, pd, k=0.3)
        A.ell(Bf, ha + unit(ha - el) * 1.0, (1.65, 1.65, 1.55), pd, k=0.6)
        hip, kn, an, toe = J["hip" + side], J["kn" + side], J["an" + side], J["toe" + side]

        def leg_paint(P, n, mats, kn=kn, an=an, toe=toe, su=su, pd=pd):
            Q = to_body_pts(Bf, P)
            out = mats.copy()
            along = (Q - an) @ unit(kn - an)
            out[(mats == su.id) & (along < 5.2)] = pd.id  # boot shafts
            foot = np.minimum(np.linalg.norm(Q - an, axis=1), np.linalg.norm(Q - toe, axis=1)) < 3.0
            sole = (Q - an) @ unit(np.cross(toe - an, np.array([0, 0, 1.0])))
            out[foot & (sole > 1.1) & (Q[:, 1] < an[1] + 0.5)] = MAT["p_trim"].id
            return out

        Lg = m.part(g + 2, paint=leg_paint)
        limb(Lg, Bf, hip, kn, 3.7, 2.8, su)
        limb(Lg, Bf, kn, an, 2.7, 2.15, su)
        limb(Lg, Bf, an, toe, 2.2, 1.75, su, k=0.8)
        fwd = -unit(np.cross(np.array([0, 0, 1.0]), unit(an - hip)))  # the knee's front
        Lg.ell(Bf, kn + fwd * 1.9, (1.6, 2.2, 2.0), pd, R=basis_from(an - kn) @ rot_z(math.pi / 2), k=0.4)
        if side == "R":  # a thigh pouch on the near leg
            mid = hip + (kn - hip) * 0.5 + J["Rp"] @ np.array([0, 0, 3.3])
            Lg.box(Bf, mid, (2.2, 1.5, 0.9), pd, R=basis_from(kn - hip), rr=0.5, k=0.2)

    def neon(R):
        c = pal(RED)
        for side in ("R", "L"):
            zs = 1 if side == "R" else -1
            out = J["Rt"] @ np.array([0, 0.25, zs])
            sh, el, ha = J["sh" + side], J["el" + side], J["ha" + side]
            for pts, nrm in (limb_side(sh, el, 2.6, 2.15, out, 0.1, 1.0, 4), limb_side(el, ha, 2.15, 1.85, out, 0.0, 0.7, 3)):
                neon_path(S, R, pts, c, normal=nrm)
            outl = J["Rp"] @ np.array([0.15, 0, zs])
            hip, kn, an = J["hip" + side], J["kn" + side], J["an" + side]
            for pts, nrm in (limb_side(hip, kn, 3.85, 2.95, outl, 0.12, 0.9, 4), limb_side(kn, an, 2.85, 2.3, outl, 0.15, 0.62, 3)):
                neon_path(S, R, pts, c, normal=nrm)
            seam = [J["chest"] + J["Rt"] @ np.array([0.4, 2.0, zs * 6.2]), J["chest"] + J["Rt"] @ np.array([0.5, -3.0, zs * 5.9]),
                    J["waist"] + J["Rp"] @ np.array([0.4, 0.4, zs * 4.7]), J["pel"] + J["Rp"] @ np.array([0.3, 2.6, zs * 5.9])]
            neon_path(S, R, seam, c, normal=J["Rt"] @ np.array([0.2, 0, zs]))
        # the collar's edge
        ring = [J["neck"] + J["Rt"] @ np.array([3.3 * math.cos(t) + 0.5, 1.2, 3.3 * math.sin(t)]) for t in np.linspace(-1.9, 1.9, 9)]
        neon_path(S, R, ring, c)

    bow = po.get("bow")
    if bow is not None:
        compound_bow(S, bow)
    S.after.append(lambda R: paine_face(S, R))
    S.after.append(neon)
    return S


def to_body_pts(Bf, P):
    return (P - Bf.T) @ Bf.R


BOW_HALF = 25.5  # grip to cam centre (px): axle to axle ~51, cams included ~56
BOW_BRACE = 5.5  # grip to the string at rest


def bow_axes(dirv):
    """The bow's arrow direction d and limb axis u (d turned 90 degrees up)."""
    d = unit(np.asarray(dirv, float))
    return d, np.array([-d[1], d[0], 0.0])


def compound_bow(S, bow):
    """The cyber compound bow in her left hand: a reflex riser through the grip,
    short limbs, glowing cams at the tips, the neon string (drawn back to the nock)
    and the nocked arrow along `dir` (body space)."""
    J, Bf, m = S.J, S.Bf, S.m
    d, u = bow_axes(bow["dir"])
    G = J["haL"] + unit(J["haL"] - J["elL"]) * 0.8
    w = np.cross(d, u)
    metal = MAT["p_bow"]
    Bw = m.part(11)
    riser = [G - u * 15 + d * 3.4, G - u * 9 + d * 1.4, G - u * 3.0, G + u * 3.0, G + u * 9 + d * 1.4, G + u * 15 + d * 3.4]
    chain(Bw, Bf, riser, [1.1, 1.25, 1.7, 1.7, 1.25, 1.1], metal, k=0.4)
    cams, limbs = [], []
    for sg in (1, -1):
        lp = [G + sg * u * 15 + d * 3.4, G + sg * u * 20.5 + d * 1.8, G + sg * u * 24.2 - d * 0.6]
        chain(Bw, Bf, lp, [1.05, 0.9, 0.75], metal, k=0.3)
        limbs.append(lp)
        C = G + sg * u * BOW_HALF - d * 1.6
        Bw.ell(Bf, C, (3.0, 3.0, 1.0), metal, R=np.stack([d, u, w], axis=1), k=0.2)
        cams.append(C)
    hubs = m.part(12)
    for C in cams:
        hubs.ell(Bf, C + w * 0.85, (1.45, 1.45, 0.55), MAT["p_cell"], R=np.stack([d, u, w], axis=1))
        hubs.ell(Bf, C + w * 1.1, (0.7, 0.7, 0.4), MAT["p_cellhot"], R=np.stack([d, u, w], axis=1))
    S.anchors["grip"] = G
    draw = bow.get("draw", 0.0)  # 0 = at rest (brace), 1 = full draw
    full = bow.get("full", 28.0)  # the full draw length: grip to the anchor at her chin
    nock = G - d * (BOW_BRACE + (full - BOW_BRACE) * draw)
    tip = nock + d * (full + 3.2)
    if bow.get("arrow"):
        S.anchors["tip"] = tip
        S.anchors["nock"] = nock

    def strings(R):
        a, b = S.px(Bf, cams[0] - d * 2.8), S.px(Bf, cams[1] - d * 2.8)
        n_ = S.px(Bf, nock)
        neon_seg(R, a, n_, pal("#ffc8d6"), tol=1.6, front=None)
        neon_seg(R, n_, b, pal("#ffc8d6"), tol=1.6, front=None)
        # the neon strip down the riser's face and out along the limbs
        neon_path(S, R, [p + w * 1.2 for p in riser], pal(RED), tol=1.5)
        for lp in limbs:
            neon_path(S, R, [p + w * 0.95 for p in lp], pal(RED), tol=1.5)
        if bow.get("arrow"):
            neon_seg(R, n_, S.px(Bf, tip - d * 2.5), pal("#f4f4ff"), tol=1.6, front=None)
            pp = [S.px(Bf, q) for q in (tip - d * 2.4 + u * 0.9, tip - d * 2.4 - u * 0.9, tip)]
            for p0, p1 in ((pp[0], pp[2]), (pp[1], pp[2]), (pp[0], pp[1])):
                neon_seg(R, p0, p1, pal("#ff2457"), tol=1.6, front=None)
            t_ = S.px(Bf, tip)
            put(R, t_[0], t_[1], pal("#ffffff"))
            fl = S.px(Bf, nock + d * 1.5 + u * 0.9)
            put(R, fl[0], fl[1], pal("#ff86ac"))

    S.late.append(strings)


def paine_face(S, R):
    eyes_1x(S, R, S.H, PAINE_EYES)
    mouth_1x(S, R, (pal("#a8323e"), pal("#7a2232")), width=1, smile=1)
    if S.view != "back":
        for side in (-1, 1):
            x, y, wz = S.px(S.H, (face_x(14 * side) + 1.5, 10.5, 14 * side))
            if facing(S.H, (0.8, 0.05, 0.6 * side)) > 0.2:
                put(R, x, y, pal("#3a0a18"), front="on")
                put(R, x + (1 if side > 0 else -1), y, pal("#3a0a18"), front="on")


# ========================================================= Paine's poses ====
# The aim rows: the draw / full draw / release / recover poses at 9 angles,
# from straight up (-90) to straight down (+90) in 22.5 degree steps (screen
# angles: y points down), facing right; the left-facing rows are mirrors.
AIM_ANGLES = [-90.0 + 22.5 * i for i in range(9)]


def paine_aim_pose(pr, ang, f, py=None, rs=None):
    """Archery pose for screen angle `ang` (degrees, -90 = straight up) and frame f:
    0 draw, 1 full draw, 2 release, 3 recover. When the drawn bow would leave the
    80x120 frame, the bow arm bends a little (sideways) or the knees do (top)."""
    e = -D(ang)  # elevation: + is up
    d = np.array([math.cos(e), math.sin(e), 0.0])
    up, dn = max(0.0, math.sin(e)), max(0.0, -math.sin(e))
    if py is None:  # fit the draw and full-draw poses; the recover frame fits its own reach
        py, rs = -0.4 - 2.5 * dn, 1.0
        for _ in range(24):
            ext = [aim_extent(pr, ang, f_, py, rs) for f_ in (0, 1)]
            top, side = max(t for t, _ in ext), max(sd for _, sd in ext)
            if side > 37.5 and rs > 0.6:
                rs -= 0.03
            elif top > 111.0:
                py -= top - 111.0 + 0.1
            else:
                break
        if f == 3:
            while rs > 0.5 and (aim_extent(pr, ang, 3, py, rs)[1] > 37.5 or aim_extent(pr, ang, 3, py, rs)[0] > 111.0):
                rs -= 0.03
    po = dict(twist=-1.0, ptwist=-0.45, lean=0.0, tilt=0.6 * dn ** 1.4 - 0.36 * up, nlean=0.0,
              px=-4.0 * dn + 1.5 * up, py=py,
              legL=("ik", (8.0 + 2.0 * dn, 2.5, -2.8), (1.0, 0.2, -0.6)), footL=-0.1,
              legR=("ik", (-8.5 - 2.5 * dn, 2.5, 3.0), (0.5, 0.2, 1.0)), footR=0.15)
    po["head_R"] = rot_z(0.75 * e) @ rot_x(-0.12)
    po["tail"] = "hang"
    J = pose_joints(pr, po)
    Hf = Frame(J["Rh"], J["head"], pr["head_s"])
    A = Hf.p((23.0, -31.0, 9.0))  # the anchor: the corner of her chin
    shL = J["shL"]
    reach = 0.955 * (pr["uarm"] + pr["farm"]) * (rs or 1.0)
    off = A - shL
    b = float(d @ off)
    Dh = -b + math.sqrt(max(0.0, b * b - (float(off @ off) - reach * reach)))
    hand = A + d * Dh
    full = Dh + 0.8
    if f <= 2:
        po["armL"] = ("ik", hand, (0.0, -0.7, -1.0))
        bow = dict(dir=d, full=full, draw=(0.7, 1.0, 0.0)[f], arrow=f < 2)
    else:  # recover: the bow arm eases back toward level, the string at rest
        e3 = e * 0.6 - 0.12 if e >= 0 else max(e * 0.85 - 0.08, -0.62)
        d3 = np.array([math.cos(e3), math.sin(e3), 0.0])
        po["armL"] = ("ik", shL + d3 * reach * 0.93, (0.0, -0.7, -1.0))
        bow = dict(dir=d3, full=full, draw=0.0)
    if f <= 1:
        nock = hand + d * 0.8 - d * (BOW_BRACE + (full - BOW_BRACE) * bow["draw"])
        po["armR"] = ("ik", nock - d * 0.5 - np.array([0, 0.4, 0]), tuple(-d + np.array([0, 0.5, 0.9])))
    elif f == 2:  # the string hand flies back past the jaw
        po["armR"] = ("ik", A - d * 5.0 + np.array([0, 1.0, 1.2]), tuple(-d + np.array([0, 0.6, 1.0])))
    else:
        po["armR"] = ("ik", J["chest"] + np.array([3.5, -3.0, 3.6]), (-0.4, -1.0, 1.0))
    po["bow"] = bow
    return po


def aim_extent(pr, ang, f, py, rs):
    """How high (px above the soles) and how far out (px from the centre line, in
    the frame) the bow and the drawn arrow reach in an aim pose."""
    po = paine_aim_pose(pr, ang, f, py, rs)
    J = pose_joints(pr, po)
    lift = plant(pr, po, J)
    G = J["haL"] + unit(J["haL"] - J["elL"]) * 0.8
    b = po["bow"]
    d_, u_ = bow_axes(b["dir"])
    nock = G - d_ * (BOW_BRACE + (b["full"] - BOW_BRACE) * b["draw"])
    pts = [(G + sg * u_ * BOW_HALF - d_ * 1.6, 3.6) for sg in (1, -1)] + [(nock + d_ * (b["full"] + 3.2), 1.5)]
    Vr = VIEWS["right"]
    top = max(float(q[1]) + r_ + lift for q, r_ in pts)
    side = max(abs(float((Vr @ q)[0])) + r_ for q, r_ in pts)
    return top, side


def bow_rest(tilt_deg):
    """The bow held at rest: limbs tipped `tilt_deg` forward of vertical."""
    t = D(tilt_deg)
    return dict(dir=(math.cos(t), -math.sin(t), 0.0))


def paine_poses():
    pr = PROPS["paine"]
    run = run_cycle(dict(lean=0.2, hyaw=D(8), nlean=-0.12, tail=(1.75, -0.12, 0.3)),
                    contact=dict(legR=(0.52, 0.04, 0.16), legL=(-0.42, 0.04, 1.6), footR=-0.25, footL=0.95),
                    drive=dict(legR=(-0.5, 0.04, 0.45), legL=(1.0, 0.04, 1.8), footR=0.95, footL=0.5))
    for i, f in enumerate(run):
        f["phase"] = i * 1.6
        # the bow rides steady in her left hand, upright in front; the right arm pumps
        f["armL"] = ("ik", ("chest", (8.5, -9.0 + (0.0, 0.8, 0.0, 0.8)[i], -5.0)), (-0.3, -1.0, -0.6))
        f["armR"] = ((-0.7, 0.14, 0.7), (0.85, 0.1, 1.35), (0.95, 0.1, 1.35), (-0.2, 0.14, 0.9))[i]
        f["bow"] = bow_rest((18, 20, 18, 20)[i])
    idle = dict(lean=0.03, twist=0.12, hyaw=D(10), legR=(0.16, 0.07, 0.1), legL=(-0.12, 0.1, 0.14), footL=0.12,
                armR=(0.12, 0.22, 0.5), armL=(0.18, 0.2, 0.45), tail=(2.25, -0.36, 0.0), bow=bow_rest(8))
    air = dict(air=True, lift=6, lean=0.06, legR=(0.85, 0.06, 1.55), legL=(0.1, 0.06, 1.05), footR=0.5, footL=0.8,
               armR=(1.5, 0.4, 0.4), armL=(0.3, 0.35, 0.95), tail=(1.4, -0.06, 0.0), hpitch=0.08, bow=bow_rest(30))
    look = dict(idle, hpitch=0.55, nlean=-0.25, tail=(2.0, -0.3, 0.0))
    atk = [paine_aim_pose(pr, 0.0, f) for f in range(4)]
    aim = [[paine_aim_pose(pr, a, f) for f in range(4)] for a in AIM_ANGLES]
    return {"run": run, "idle": idle, "air": air, "look": look, "attack": atk, "aim": aim}


# ================================================================ TETSU =====
BLADE_LEN = 38.0  # px of glowing steel past the guard (the hilt adds ~8)


def panel(P, F, top, down, length, half_w, half_t, mat, side=(0, 0, 1.0), rr=0.7, k=0.4):
    """A hanging cloth panel (coat skirt): from `top` along `down`, `half_w` wide
    across `side`, `half_t` thick (body space points and directions)."""
    y = -unit(down)
    z = np.asarray(side, float)
    z = unit(z - y * float(z @ y))
    x = np.cross(y, z)
    P.box(F, np.asarray(top, float) - y * length / 2, (half_t, length / 2, half_w), mat, R=np.stack([x, y, z], axis=1), rr=rr, k=k)


def katana(S, side, dirv, edge=None, g=20):
    """A long katana in the `side` hand: a wrapped hilt, a chrome tsuba and a
    gently curved blade of electric-blue light along dirv (body space)."""
    J, Bf, m = S.J, S.Bf, S.m
    el, ha = J["el" + side], J["ha" + side]
    G = ha + unit(ha - el) * 1.0
    d = unit(np.asarray(dirv, float))
    if edge is None:  # the cutting edge faces down (or forward, for an upright blade)
        e = np.array([0.0, -1.0, 0.0]) if abs(d[1]) < 0.8 else np.array([1.0, 0.0, 0.0])
    else:
        e = np.asarray(edge, float)
    e = unit(e - d * float(e @ d))
    # a blade that would leave the 80x120 frame turns toward (or away from) the
    # viewer just enough to fit: it stays long, only foreshortened
    if S.view in ("left", "right"):
        best = None
        for k in np.linspace(0.0, 1.6, 17):
            for sg in (1.0, -1.0):
                dd = unit(d + np.array([0.0, 0.0, sg * k]))
                ee = unit(e - dd * float(e @ dd))
                x, y, _ = S.px(Bf, G + dd * (2.3 + BLADE_LEN) - ee * 2.0)
                if 2.0 <= x <= 77.0 and 3.0 <= y <= 111.0:
                    best = (dd, ee)
                    break
            if best:
                break
        if best:
            d, e = best
    hilt = m.part(g)
    limb(hilt, Bf, G - d * 4.6, G + d * 1.4, 0.85, 0.8, MAT["t_dark"])
    hilt.ell(Bf, G + d * 1.8, (0.45, 1.8, 1.8), MAT["t_chrome"], R=basis_from(d), k=0.2)
    hilt.ell(Bf, G - d * 4.8, (0.75, 0.75, 0.75), MAT["t_chrome"], k=0.2)
    pts = [G + d * (2.3 + BLADE_LEN * t) - e * (2.0 * t * t) for t in np.linspace(0, 1, 6)]
    blade = m.part(g + 1)
    chain(blade, Bf, pts, [0.8, 0.82, 0.8, 0.75, 0.6, 0.3], MAT["t_blade"], k=0.2)
    S.anchors["tip" + side] = pts[-1]

    def hot_edge(R):
        neon_path(S, R, [p + e * 0.45 for p in pts[:-1]], pal("#dff0ff"), tol=2.0)
        x, y, _ = S.px(Bf, pts[-1])
        put(R, x, y, pal("#ffffff"))

    S.late.append(hot_edge)


def tetsu_sprite(pr, po, view):
    S = Sprite(pr, po, view)
    J, Bf, H, Ft, Fw, Fp, m = S.J, S.Bf, S.H, S.Ft, S.Fw, S.Fp, S.m
    ch, dk, tr, coat, mk = MAT["t_chrome"], MAT["t_dark"], MAT["t_trim"], MAT["t_coat"], MAT["t_mask"]
    side_view = view in ("left", "right")
    nearside = S.near()
    hc = lambda P: (P - H.T) @ H.R / H.s

    def head_paint(P, n, mats):
        Q = hc(P)
        out = mats.copy()
        face = Q[:, 0] > 4.0
        out[~face] = dk.id  # a dark cowl round the back of the head
        out[face & (np.abs(Q[:, 1] - 1.5) < 3.6) & (Q[:, 0] > 22)] = MAT["t_glow"].id  # the eye slit
        out[face & (np.abs(Q[:, 1] + 24.0) < 2.6) & (Q[:, 0] > 24) & (np.abs(Q[:, 2]) < 11)] = MAT["t_glow"].id  # the oni's grin
        return out

    head = m.part(1, paint=head_paint)
    human_head(head, H, mk, jaw=1.1, chin=1.05, nose=0.7, cheek=1.2)
    for zs in (-1, 1):  # the menpo's brow ridges (above the slit) and cheek plates
        head.ell(H, (27, 14, 11 * zs), (6, 4, 12), mk, R=rot_x(0.45 * zs) @ rot_z(-0.3), k=4)
        head.ell(H, (20, -16, 23 * zs), (12, 12, 7), mk, R=rot_y(-0.5 * zs), k=5)
    head.cone(Bf, J["neck"] + J["Rt"] @ np.array([0, -2.5, 0]), J["head"] + J["Rh"] @ np.array([-0.6, -4.5, 0]), 2.7, 2.5, dk, k=0.5)
    # the kasa, tipped a little forward; weave ribs and rings
    Fk = Bf.sub(J["Rh"] @ rot_z(-0.08), J["head"] + J["Rh"] @ np.array([-0.4, 5.6, 0]))
    fk = lambda P: (P - Fk.T) @ Fk.R

    def hat_paint(P, n, mats):
        Q = fk(P)
        out = mats.copy()
        ang = np.arctan2(Q[:, 2], Q[:, 0])
        r = np.sqrt(Q[:, 0] ** 2 + Q[:, 2] ** 2)
        rib = np.mod(ang / (2 * math.pi) * 28.0, 1.0) < 0.16
        ring = np.mod(r + 0.8, 3.4) < 0.55
        out[(rib | ring) & (r > 2.0)] = far(MAT["t_straw"]).id
        return out

    hat = m.part(3, paint=hat_paint)
    hat.ccone(Fk, (0, 0, 0), 2.5, 16.5, 1.2, MAT["t_straw"], rr=0.55)
    hat.ell(Fk, (0, 3.0, 0), (1.3, 1.0, 1.3), MAT["t_straw"], k=0.6)  # the crown knot
    # the coat: sleeveless, dark indigo, over a chrome plastron; an obi sash
    fc = lambda F: (lambda P: (P - F.T) @ F.R)

    def torso_paint(P, n, mats):
        Qt, Qw = fc(Ft)(P), fc(Fw)(P)
        out = mats.copy()
        out[(mats == coat.id) & (np.abs(Qw[:, 1] + 0.6) < 1.9)] = dk.id  # obi
        out[(mats == ch.id) & (np.abs(Qt[:, 2]) < 0.5) & (Qt[:, 1] > -4) & (Qt[:, 1] < 5)] = MAT["t_glow"].id  # core seam
        return out

    T = m.part(4, paint=torso_paint)
    T.ell(Ft, (0.4, 0.6, 0), (6.4, 8.8, 9.4), coat)
    T.ell(Ft, (4.0, 0.8, 0), (3.2, 6.6, 4.4), ch, k=0.6)  # the plastron, between the lapels
    T.ell(Fw, (0.2, 0.4, 0), (5.0, 5.6, 7.0), coat, k=2.0)
    T.ell(Fp, (0, 0.6, 0), (5.2, 5.0, 7.6), coat, k=2.0)
    col = m.part(5)
    col.cone(Bf, J["neck"] + J["Rt"] @ np.array([-0.3, -3.2, 0]), J["neck"] + J["Rt"] @ np.array([0.2, 1.0, 0]), 4.4, 3.8, coat, k=0.5)
    # coat skirts: two front flaps that follow the thighs, a back panel that flows
    flow = po.get("flow", 0.15)
    sk = m.part(6)
    back_top = J["waist"] + J["Rp"] @ np.array([-2.6, -2.0, 0])
    panel(sk, Bf, back_top, np.array([-math.sin(flow), -math.cos(flow), 0]), 31.0, 7.6, 0.9, coat, rr=0.8)
    for side in ("R", "L"):
        zs = 1 if side == "R" else -1
        hip, kn = J["hip" + side], J["kn" + side]
        drape = unit(unit(kn - hip) * 0.55 + np.array([-0.1, -1.0, 0]) * 0.45)
        cm = coat if (zs == nearside or not side_view) else far(coat)
        panel(sk, Bf, J["waist"] + J["Rp"] @ np.array([1.6, -2.2, zs * 4.4]), drape, 28.0, 4.6, 0.8, cm, side=J["Rp"] @ np.array([0, 0, 1.0]), rr=0.7)
    # limbs: chrome arms (the coat has no sleeves) under heavy sode, chrome greaves
    for side, g in (("R", 7), ("L", 8)):
        zs = 1 if side == "R" else -1
        isnear = zs == nearside or not side_view
        c_, d_, t_ = (ch, dk, tr) if isnear else (far(ch), far(dk), far(tr))
        sh, el, ha = J["sh" + side], J["el" + side], J["ha" + side]
        A = m.part(g)
        limb(A, Bf, sh, el, 3.2, 2.8, c_)
        A.ell(Bf, el, (2.5, 2.5, 2.5), d_, k=0.4)
        limb(A, Bf, el, ha, 2.9, 2.5, c_)
        A.ell(Bf, ha + unit(ha - el) * 1.2, (2.3, 2.3, 2.2), d_, k=0.5)
        pa = m.part(g + 10)  # sode: black lacquer plates edged in blue
        Fs = Bf.sub(J["Rt"] @ rot_x(0.34 * zs), sh)
        lq = mk if isnear else far(mk)
        pa.ell(Fs, (-0.4, 1.5, 2.0 * zs), (5.4, 2.3, 4.8), lq)
        pe = m.part(g + 12)
        pe.ell(Fs, (-0.4, -0.3, 2.6 * zs), (5.7, 1.7, 5.1), t_)
        hip, kn, an, toe = J["hip" + side], J["kn" + side], J["an" + side], J["toe" + side]
        Lg = m.part(g + 2)
        limb(Lg, Bf, hip, kn, 4.8, 3.9, d_)
        Lg.ell(Bf, kn + np.array([1.2, 0, 0]), (3.0, 3.0, 3.0), c_, k=0.5)
        limb(Lg, Bf, kn, an, 3.8, 2.9, c_)
        limb(Lg, Bf, an, toe, 2.9, 2.3, d_, k=0.8)

    def neon(R):
        c = pal(BLUE)
        # the kasa's brim glows; a line round the obi
        ring = [Fk.p((13.4 * math.cos(t), -0.85, 13.4 * math.sin(t))) for t in np.linspace(0, 2 * math.pi, 49)]
        pp = [(w[0] + OX, OY - w[1], float(w[2])) for w in ring]
        for a, b in zip(pp, pp[1:]):
            neon_seg(R, a, b, c, tol=2.2)
        obi = [J["waist"] + J["Rp"] @ np.array([5.1 * math.cos(t), -1.4, 7.1 * math.sin(t)]) for t in np.linspace(-1.6, 1.6, 9)]
        neon_path(S, R, obi, c)

    S.after.append(neon)
    katana(S, "R", po.get("bladeR", (0.75, -0.6, 0.1)), po.get("edgeR"), g=20)
    katana(S, "L", po.get("bladeL", (-0.8, -0.55, -0.1)), po.get("edgeL"), g=22)
    S.after.append(lambda R: tetsu_face(S, R))
    return S


def tetsu_face(S, R):
    """The menpo's glowing eye slit and the oni's grin, as crisp 1x lines drawn on
    the mask's surface (a hot core on the near side)."""
    if S.view == "back":
        return

    def line(y, z0, z1, col, n=9):
        pts = [S.px(S.H, (face_x(z, y) + 1.2, y, z)) for z in np.linspace(z0, z1, n)]
        for a, b in zip(pts, pts[1:]):
            neon_seg(R, a, b, col, tol=6.0)

    line(2.0, -16.0, 16.0, pal(BLUE))
    line(-23.0, -7.0, 7.0, pal(BLUE), n=7)
    x, y, _ = S.px(S.H, (face_x(7.0 * S.near(), 2.0) + 1.2, 2.0, 7.0 * S.near()))
    put(R, x, y, pal("#dff0ff"), front="on")


def tetsu_pose(base, hR, hL, bR, bL, **extra):
    """Hands (offsets from the chest) and blade directions (body space)."""
    po = dict(base, bladeR=bR, bladeL=bL, **extra)
    po["armR"] = ("ik", ("chest", hR), (-0.3, -1.0, 1.0))
    po["armL"] = ("ik", ("chest", hL), (-0.3, -1.0, -1.0))
    return po


def tetsu_poses():
    stance = dict(lean=0.12, twist=-0.05, hyaw=D(4), legR=(0.35, 0.12, 0.35), legL=(-0.32, 0.16, 0.3), footL=0.3, flow=0.2)
    run = run_cycle(dict(lean=0.3, hyaw=D(6), nlean=-0.1, flow=0.85),
                    contact=dict(legR=(0.45, 0.07, 0.2), legL=(-0.38, 0.07, 1.4), footR=-0.2, footL=0.9),
                    drive=dict(legR=(-0.42, 0.07, 0.45), legL=(0.85, 0.07, 1.6), footR=0.9, footL=0.5))
    for i, f in enumerate(run):
        bob = (0.0, 1.0, 0.0, 1.0)[i]
        f.update(tetsu_pose(f, (-5.0, -10.0 + bob, 7.5), (-6.0, -9.0 + bob, -7.5), (-0.86, -0.34, 0.2), (-0.9, -0.2, -0.2)))
        f["phase"] = i * 1.6
        f["flow"] = (0.8, 0.95, 0.8, 0.95)[i]
    idle = tetsu_pose(dict(lean=0.06, twist=0.1, hyaw=D(6), legR=(0.2, 0.14, 0.16), legL=(-0.16, 0.16, 0.2), footL=0.1, flow=0.12),
                      (6.0, -12.0, 6.5), (-3.0, -13.0, -7.5), (0.72, -0.62, 0.15), (-0.72, -0.62, -0.15))
    air = tetsu_pose(dict(air=True, lift=6, lean=0.12, legR=(0.75, 0.1, 1.45), legL=(0.05, 0.1, 1.0), footR=0.4, footL=0.7, flow=-0.3),
                     (6.0, -4.0, 8.0), (-5.0, -6.0, -8.0), (0.72, 0.55, 0.2), (-0.75, -0.55, -0.2))
    look = dict(idle, hpitch=0.5, nlean=-0.25)
    # the three swings: A (main blade, a falling diagonal cut), B (off-hand, a
    # rising cut), X (the finisher: both blades spin and strike together)
    lowL = ((-3.0, -12.0, -7.5), (-0.75, -0.6, -0.15))
    A = [tetsu_pose(stance, (-1.0, 8.0, 6.0), lowL[0], (-0.72, 0.62, 0.2), lowL[1], twist=0.32, lean=0.02),
         tetsu_pose(stance, (5.0, -1.0, 5.0), lowL[0], (0.97, -0.08, 0.2), lowL[1], lean=0.3, py=-2.0, edgeR=(0, -1, 0)),
         tetsu_pose(stance, (9.0, -12.0, 0.0), lowL[0], (0.4, -0.88, -0.25), lowL[1], lean=0.38, twist=-0.3, py=-3.0),
         tetsu_pose(stance, (8.0, -7.0, 5.0), lowL[0], (0.85, -0.45, 0.1), lowL[1], lean=0.18)]
    hiR = ((1.0, -4.0, 7.5), (-0.35, 0.9, 0.25))
    B = [tetsu_pose(stance, hiR[0], (-5.0, -13.0, -6.0), hiR[1], (-0.6, -0.8, -0.1), twist=-0.35, lean=0.1),
         tetsu_pose(stance, hiR[0], (5.0, -5.0, -1.5), hiR[1], (0.97, 0.1, 0.22), lean=0.3, py=-2.0, twist=0.25),
         tetsu_pose(stance, hiR[0], (8.0, 7.0, -3.0), hiR[1], (0.42, 0.88, 0.2), lean=0.2, twist=0.4, py=-1.0),
         tetsu_pose(stance, hiR[0], (5.0, -8.0, -6.0), hiR[1], (0.8, -0.5, 0.0), lean=0.15)]
    X = [tetsu_pose(stance, (6.0, 2.0, 2.5), (6.5, 0.0, -2.5), (-0.45, 0.85, -0.25), (0.55, 0.8, 0.25), lean=0.05, py=-1.0),
         tetsu_pose(stance, (7.0, -1.0, 8.5), (-6.0, -2.0, -8.5), (0.92, 0.05, 0.38), (-0.92, 0.0, -0.38), twist=0.5, lean=0.15, py=-3.0),
         tetsu_pose(stance, (6.0, -5.0, 4.0), (5.0, -8.0, -2.0), (0.75, -0.62, 0.22), (0.82, -0.52, -0.1), lean=0.4, py=-3.5),
         tetsu_pose(stance, (7.0, -9.0, 6.0), (-3.0, -12.0, -7.0), (0.78, -0.55, 0.15), (-0.75, -0.6, -0.15), lean=0.15)]
    dash = tetsu_pose(dict(stance, lean=0.55, py=-6.0, legR=(0.75, 0.12, 0.6), legL=(-0.6, 0.14, 0.5), footL=0.6, flow=1.1),
                      (-6.0, -6.0, 8.0), (-7.0, -4.0, -8.0), (-0.92, -0.2, 0.3), (-0.95, 0.12, -0.25))
    return {"run": run, "idle": idle, "air": air, "look": look, "attack": A, "swing": [A, B, X], "dash": dash}


# ================================================================= SUDO =====
def gun_axes(aim):
    """The blaster's frame: a (the muzzle's direction), up, side."""
    a = unit(np.asarray(aim, float))
    up = unit(np.array([0.0, 1.0, 0.0]) - a * a[1])
    return a, up, np.cross(a, up)


GUN_FORE = 8.4  # grip to the pump fore-grip (px along the barrel)
GUN_MUZZLE = 18.9  # grip to the emitter's face


def emp_blaster(S, aim, fire=False, pump=0.0):
    """The EMP Blaster: a chunky two-handed emitter wired to his backpack battery:
    a pistol grip in his right fist, copper coils, a pump fore-grip (his left hand)
    and a wide flared muzzle with a face of green light."""
    J, Bf, m = S.J, S.Bf, S.m
    a, up, side = gun_axes(aim)
    G = J["haR"]
    B = G + up * 2.4  # the barrel's axis, over the fist
    Rg = np.stack([a, up, side], axis=1)
    gun = m.part(30)
    gun.box(Bf, B + a * 1.8, (6.0, 2.3, 2.0), MAT["s_gun"], R=Rg, rr=1.0)  # receiver
    gun.box(Bf, B - a * 5.2 - up * 0.4, (1.9, 1.8, 1.6), MAT["s_gun"], R=Rg, rr=0.7)  # the cell port (stock)
    gun.cone(Bf, B + a * 7.0, B + a * 14.2, 1.45, 1.55, MAT["s_gun"])  # barrel
    gun.cone(Bf, G - a * 0.3 + up * 0.8, G - a * 1.4 - up * 2.1, 1.05, 0.95, MAT["s_gun"])  # pistol grip
    coils = m.part(31)
    for t in (8.0, 9.9, 11.8):
        coils.ell(Bf, B + a * t, (0.6, 2.2, 2.2), MAT["s_copper"], R=Rg, k=0.15)
    fl = m.part(32)
    Rm = np.stack([up, a, -side], axis=1)  # local y along the barrel
    fl.ccone(Bf.sub(np.eye(3), B + a * 15.9), (0, 0, 0), 2.2, 1.8, 5.3, MAT["s_gun"], R=Rm, rr=0.4)
    face = m.part(33)
    face.ell(Bf, B + a * 18.75, (0.35, 4.6, 4.6), MAT["s_ledhot"] if fire else MAT["s_led"], R=Rg)
    face.ell(Bf, B + a * 18.95, (0.3, 2.4, 2.4), MAT["s_led"] if fire else MAT["s_screen"], R=Rg)
    pmp = m.part(34)
    pmp.box(Bf, B + a * (GUN_FORE - 2.6 * pump) - up * 2.3, (2.6, 1.0, 1.5), MAT["s_gun"], R=Rg, rr=0.5)
    scr = m.part(35)
    scr.box(Bf, B + a * 0.6 + up * 2.45, (1.5, 0.2, 1.3), MAT["s_screen"], R=Rg, rr=0.1)  # a little status screen
    S.anchors["muzzle"] = B + a * (GUN_MUZZLE + 0.4)
    S.anchors["keys"] = B + a * 0.6 + up * 2.9
    # the power cable, from the battery to the cell port
    nearside = S.near()
    back = J["chest"] + J["Rt"] @ np.array([-7.0, -10.5, nearside * 4.5])
    tail = B - a * 6.8
    sag = (back + tail) / 2 + np.array([0.0, -5.0, 0.0])
    cab = m.part(36)
    chain(cab, Bf, [back, sag, tail], [0.9, 0.9, 0.9], MAT["s_plastic"], k=0.2)

    def energy(R):  # a green line of charge along the top of the barrel
        neon_path(S, R, [B + up * 1.55 + a * t for t in (6.8, 10.0, 14.0)], pal(GREEN), tol=1.5)

    S.after.append(energy)


def sudo_sprite(pr, po, view):
    S = Sprite(pr, po, view)
    J, Bf, H, Ft, Fw, Fp, m = S.J, S.Bf, S.H, S.Ft, S.Fw, S.Fp, S.m
    sk, jk, tee, jeans, wh, pl = MAT["s_skin"], MAT["s_jacket"], MAT["s_tee"], MAT["s_jeans"], MAT["s_white"], MAT["s_plastic"]
    side_view = view in ("left", "right")
    nearside = S.near()
    head = m.part(1)
    human_head(head, H, sk, jaw=1.03, chin=0.92, nose=1.1, cheek=1.1)
    head.cone(Bf, J["neck"] + J["Rt"] @ np.array([0, -2.5, 0]), J["head"] + J["Rh"] @ np.array([-0.6, -4.5, 0]), 2.3, 2.1, sk, k=0.6)
    hm = MAT["s_hair"]
    hair = m.part(2)
    crown = H.p((-6, 30, 0))
    hair.ell(H, (-6, 13, 0), (47, 46, 40), hm, tan=lambda Q: Q - crown[None, :],
             sfn=lambda Q: np.arctan2(Q[:, 1] - crown[1], Q[:, 0] - crown[0]) * 5.0)
    hair.plane(H, (30, 26, 0), (1, -1.0, 0), k=3)
    for a_, m_, b_ in (((18, 40, -14), (32, 50, -22), (42, 44, -30)), ((6, 46, 2), (18, 58, 6), (30, 58, 2)),
                       ((-10, 46, -12), (-16, 58, -22), (-12, 64, -32)), ((-22, 40, 10), (-36, 50, 16), (-44, 56, 10)),
                       ((-30, 26, -18), (-46, 30, -28), (-56, 24, -36)), ((26, 34, -4), (38, 26, -8), (43, 14, -10)),
                       ((22, 38, 18), (34, 44, 28), (42, 38, 34)), ((-34, 8, 10), (-48, 2, 16), (-54, -8, 18))):
        chain(hair, H, [a_, m_, b_], [9, 5.5, 1.6], hm, k=6, sw=5)
    fc = lambda F: (lambda P: (P - F.T) @ F.R)

    def jacket_paint(P, n, mats):
        Qt, Qw = fc(Ft)(P), fc(Fw)(P)
        out = mats.copy()
        # the jacket hangs open over the tee (a strip down the front); a green
        # prompt on the tee; the backpack's straps over the shoulders
        opening = (Qt[:, 0] > 1.5) & (np.abs(Qt[:, 2]) < 3.4 - 0.08 * Qt[:, 1]) & (Qt[:, 1] < 7.0)
        opening |= (Qw[:, 0] > 1.2) & (np.abs(Qw[:, 2]) < 3.4)
        out[(mats == jk.id) & opening] = tee.id
        out[(mats == tee.id) & (np.abs(Qt[:, 1] + 1.0) < 0.6) & (np.abs(Qt[:, 2] - 0.4) < 0.9)] = MAT["s_led"].id
        strap = (np.abs(np.abs(Qt[:, 2]) - 4.6) < 0.8) & (Qt[:, 0] > 0.5) & (Qt[:, 1] > -6)
        out[(mats == jk.id) & strap] = pl.id
        return out

    T = m.part(4, paint=jacket_paint)
    T.ell(Ft, (0.8, 0.0, 0), (6.0, 8.6, 8.4), jk)
    T.ell(Fw, (0.9, 0.4, 0), (5.6, 6.2, 7.1), jk, k=2.0)
    for zs in (-1, 1):
        T.ell(Ft, (-0.4, 4.0, 8.0 * zs), (3.2, 3.3, 3.2), jk, k=1.5)
    T.ell(Fp, (0.7, 3.0, 0), (5.8, 2.6, 7.6), jk, k=1.2)  # the jacket's hem
    col = m.part(5)  # a turned-up leather collar
    col.cone(Bf, J["neck"] + J["Rt"] @ np.array([-0.6, -2.6, 0]), J["neck"] + J["Rt"] @ np.array([-0.9, 0.6, 0]), 3.9, 4.3, jk)
    col.cone(Bf, J["neck"] + J["Rt"] @ np.array([-0.5, -2.9, 0]), J["neck"] + J["Rt"] @ np.array([-0.8, 0.9, 0]), 3.0, 3.4, None, sub=True, k=0.3)
    col.plane(Bf, J["neck"] + J["Rt"] @ np.array([2.2, 0, 0]), J["Rt"] @ np.array([1.0, 0, 0]), k=0.4)
    pel = m.part(6)
    pel.ell(Fp, (0, -0.4, 0), (4.3, 4.0, 6.1), jeans)

    def pack_paint(P, n, mats):
        Q = fc(Ft)(P)
        out = mats.copy()
        leds = (np.abs(Q[:, 2]) > 6.9) & (Q[:, 1] > -5) & (Q[:, 1] < 9) & (np.mod(Q[:, 1] + 8, 2.8) < 1.3) & (np.abs(Q[:, 0] + 9.6) < 2.2)
        out[leds] = MAT["s_led"].id
        return out

    bp = m.part(7, paint=pack_paint)
    bp.box(Ft, (-9.8, 2.2, 0), (4.3, 11.8, 7.4), pl, rr=1.6)
    bp.cone(Ft, (-9.6, 13.8, -4.6), (-10.4, 18.8, -5.2), 0.5, 0.4, MAT["s_metal"])  # antenna
    bp.ell(Ft, (-10.4, 19.1, -5.2), (0.8, 0.8, 0.8), MAT["s_led"])
    for side, g in (("R", 8), ("L", 9)):
        zs = 1 if side == "R" else -1
        isnear = zs == nearside or not side_view
        j_, n_, w_, s_ = (jk, jeans, wh, sk) if isnear else (far(jk), far(jeans), far(wh), far(sk))
        sh, el, ha = J["sh" + side], J["el" + side], J["ha" + side]
        A = m.part(g)
        limb(A, Bf, sh, el, 3.0, 2.75, j_)
        limb(A, Bf, el, ha, 2.75, 2.45, j_)
        A.ell(Bf, ha + unit(ha - el) * 1.0, (1.5, 1.5, 1.4), s_, k=0.4)
        hip, kn, an, toe = J["hip" + side], J["kn" + side], J["an" + side], J["toe" + side]

        def shoe_paint(P, n, mats, an=an, w_=w_):
            Q = to_body_pts(Bf, P)
            out = mats.copy()
            out[(mats == w_.id) & (Q[:, 1] < 0.8)] = MAT["s_metal"].id
            out[(mats == w_.id) & (np.abs(Q[:, 1] - 2.2) < 0.45)] = MAT["s_led"].id
            return out

        Lg = m.part(g + 2, paint=shoe_paint)
        limb(Lg, Bf, hip, kn, 3.4, 2.7, n_)
        limb(Lg, Bf, kn, an, 2.6, 2.2, n_)
        Lg.cone(Bf, an + np.array([-0.6, -0.4, 0]), toe + np.array([0.4, 0.0, 0]), 2.4, 2.0, w_, k=0.6)
    emp_blaster(S, po.get("aim", (1.0, -0.3, 0.0)), fire=po.get("fire", False), pump=po.get("pump", 0.0))
    S.after.append(lambda R: sudo_face(S, R))
    return S


SUDO_EYES = {"near": ["KKKK", "KgwK", "KoKK", ".KK."], "far": ["KK", "go", "KK"], "front": ["KKKK", "KwoK", "KKKK"],
             "key": {"K": pal("#120d18"), "w": pal("#ffffff"), "g": pal("#c8ffd2"), "o": pal("#2a1416")}}


def sudo_face(S, R):
    eyes_1x(S, R, S.H, SUDO_EYES)
    mouth_1x(S, R, (pal("#fff6ee"), pal("#3a1416")), width=1, smile=0)


def sudo_pose(base, grip, aim, pump=0.0, **extra):
    """Both hands on the blaster: the right fist on the grip (an offset from the
    chest), the left on the pump, `pump` (0-1) racked back."""
    po = dict(base, aim=aim, pump=pump, **extra)
    a, up, _ = gun_axes(aim)
    fore = np.asarray(grip, float) + up * 2.4 + a * (GUN_FORE - 2.6 * pump) - up * 3.1
    po["armR"] = ("ik", ("chest", tuple(grip)), (-0.2, -1.0, 1.0))
    po["armL"] = ("ik", ("chest", tuple(fore)), (-0.2, -1.0, -1.0))
    return po


def sudo_poses():
    run = run_cycle(dict(lean=0.3, hyaw=D(10), nlean=-0.25),
                    contact=dict(legR=(0.42, 0.05, 0.2), legL=(-0.36, 0.05, 1.3), footR=-0.2, footL=0.9),
                    drive=dict(legR=(-0.4, 0.05, 0.4), legL=(0.75, 0.05, 1.5), footR=0.85, footL=0.4))
    for i, f in enumerate(run):
        bob = (0.0, 1.0, 0.0, 1.0)[i]
        f.update(sudo_pose(f, (5.0, -10.5 + bob, 5.0), (0.86, -0.48, 0.1)))
        f["phase"] = i * 1.6
    slouch = dict(lean=0.2, nlean=-0.22, hyaw=D(12), twist=0.1, legR=(0.12, 0.1, 0.22), legL=(-0.08, 0.1, 0.25))
    idle = sudo_pose(slouch, (5.0, -12.0, 4.5), (0.9, -0.42, 0.08))
    air = sudo_pose(dict(air=True, lift=8, lean=0.15, legR=(0.7, 0.08, 1.4), legL=(0.0, 0.08, 1.0), footR=0.4, footL=0.7),
                    (6.0, -5.0, 5.0), (0.8, 0.5, 0.08))
    look = dict(idle, hpitch=0.5, nlean=-0.1)
    stance = dict(slouch, legR=(0.3, 0.1, 0.3), legL=(-0.28, 0.12, 0.28))
    # 0 FIRE (the blast leaves the muzzle), 1 recoil, 2 rack the pump, 3 recover
    atk = [sudo_pose(stance, (6.0, -7.0, 4.5), (1.0, 0.0, 0.05), lean=0.1, fire=True),
           sudo_pose(stance, (3.5, -5.0, 4.5), (0.88, 0.47, 0.05), lean=-0.06, py=0.5, fire=True),
           sudo_pose(stance, (4.5, -7.0, 4.5), (0.98, 0.16, 0.05), pump=1.0, lean=0.05),
           sudo_pose(stance, (5.5, -9.5, 4.5), (0.95, -0.22, 0.05), lean=0.15)]
    return {"run": run, "idle": idle, "air": air, "look": look, "attack": atk}


# =============================================================== CHROME =====
# v3.4. The heavy hitter: a thick, very muscular woman; mirror-chrome
# cyberware (her right arm with a piston elbow, spiked pauldrons, a spiked
# gauntlet, knee guards, a spine rig) with magenta seams, a platinum mohawk
# over shaved sides, a graphite armour vest, cargo pants and heavy boots. Her
# hammer, the Piledriver, is a big hydraulic sledge whose striking face is a
# piston ram that fires out on the smash. Her frames are 112 wide so the
# swing fits (the landing poses keep the hammer inside 80).
CHROME_FW = 112
HAMMER_L = 40.0  # px from her right fist (at the butt end) to the head's centre
HAMMER_HEAD = (10.0, 6.4, 5.6)  # the head's half sizes: along the strike, along the haft, across
HAMMER_BUTT = 5.0  # the haft past her fist


def hammer_axes(alpha, tilt=0.0):
    """The hammer for a swing angle `alpha` (degrees, body space, the haft's
    direction from the fist: 0 = forward, 90 = up): d along the haft, f the
    striking direction (d turned 90 degrees clockwise, so f leads the swing
    down in front) and s across; tilt leans the swing plane toward the near side."""
    a = D(alpha)
    d = unit(np.array([math.cos(a), math.sin(a), tilt]))
    f = np.array([math.sin(a), -math.cos(a), 0.0])
    f = unit(f - d * float(f @ d))
    return d, f, np.cross(f, d)


def piledriver(S, po, g=40):
    """The Piledriver in her fists (po: alpha, tilt, ram 0-1 = the piston out)."""
    J, Bf, m = S.J, S.Bf, S.m
    d, f, s = hammer_axes(po["alpha"], po.get("tilt", 0.0))
    ram = po.get("ram", 0.0)
    G = J["haR"] + unit(J["haR"] - J["elR"]) * 0.8  # in the right fist
    C = G + d * HAMMER_L
    st, chm, grip, hose = MAT["c_steel"], MAT["c_chrome"], MAT["c_grip"], MAT["c_boot"]
    hx, hy, hz = HAMMER_HEAD
    haft = m.part(g)
    limb(haft, Bf, G - d * HAMMER_BUTT, C - d * (hy - 0.5), 1.45, 1.35, st, k=0.2)
    haft.cone(Bf, G - d * (HAMMER_BUTT - 0.6), G + d * 12.5, 1.75, 1.65, grip, k=0.2)  # the wrapped grip
    haft.ell(Bf, G - d * (HAMMER_BUTT + 0.4), (1.7, 1.7, 1.7), chm, k=0.3)  # pommel
    haft.ell(Bf, C - d * (hy + 0.6), (1.2, 2.1, 2.1), chm, R=basis_from(d), k=0.3)  # collar
    # the hydraulic cylinder along the haft, on the side away from the strike
    cyl = m.part(g + 1)
    cyl.cone(Bf, C - d * (hy + 1.0) - f * 2.2, C - d * (hy + 11.0) - f * 2.2, 1.05, 1.0, chm, k=0.2)
    cyl.cone(Bf, C - d * (hy + 11.0) - f * 2.2, C - d * (hy + 16.0) - f * 1.6, 0.55, 0.5, chm)
    Rh = np.stack([f, d, s], axis=1)  # head-local: x along the strike, y along the haft
    hq = lambda P: (to_body_pts(Bf, P) - C) @ Rh

    def head_paint(P, n, mats):
        Q = hq(P)
        out = mats.copy()
        # the magenta core: a window through the middle of the head, both sides
        core = (np.abs(Q[:, 0]) < 1.7) & (np.abs(Q[:, 1]) < 2.6) & (np.abs(Q[:, 2]) > hz - 0.7)
        out[(mats == st.id) & core] = MAT["c_neon"].id
        out[(mats == st.id) & core & (np.abs(Q[:, 0]) < 0.6) & (np.abs(Q[:, 1]) < 1.2)] = MAT["c_neonhot"].id
        return out

    head = m.part(g + 2, paint=head_paint)
    head.box(Bf, C, (hx, hy, hz), st, R=Rh, rr=1.8)
    for k in (-1, 1):  # chrome bands round each end
        head.box(Bf, C + f * k * (hx - 2.4), (1.1, hy + 0.55, hz + 0.55), chm, R=Rh, rr=0.8, k=0.25)
    # the striking face: a chrome piston ram (it fires out on the smash), and
    # an exhaust housing on the back
    L = 1.6 + 3.8 * ram
    Rr = np.stack([d, f, np.cross(d, f)], axis=1)  # local y along the strike
    head.ccone(Bf, C + f * (hx + L / 2 - 0.5), L / 2, 4.4, 4.0, chm, R=Rr, rr=0.5, k=0.2)
    head.ccone(Bf, C - f * (hx + 0.6), 1.0, 4.2, 3.0, chm, R=Rr, rr=0.5, k=0.2)
    hs = m.part(g + 3)  # the hydraulic hoses: from the back of the head down to the cylinder
    for sg in (-1, 1):
        a_ = C - f * (hx - 1.5) + s * sg * 2.2 - d * (hy - 0.5)
        b_ = C - f * 2.6 + s * sg * 1.6 - d * (hy + 9.0)
        chain(hs, Bf, [a_, (a_ + b_) / 2 - f * 1.6 - d * 1.0, b_], [0.62, 0.62, 0.62], hose, k=0.2)
    S.anchors["hammer"] = C + f * (hx + L)  # the ram's face: where the smash lands
    S.anchors["head"] = C

    def glow(R):  # a magenta seam along the head's flank, on the side that faces us
        for sg in (-1, 1):
            pts = [C + f * t + s * sg * (hz + 0.05) - d * (hy - 1.2) for t in (-hx + 3.6, hx - 3.6)]
            neon_path(S, R, pts, pal(MAGENTA), tol=1.5, normal=s * sg, face=0.25)

    S.after.append(glow)


CHROME_EYES = {
    # cyber eyes: a magenta glow where the iris would be; heavy brows
    "near": ["KKK", "wo."], "far": ["K", "o"], "front": ["KK", "ow"],
    "key": {"K": pal("#120406"), "w": pal("#f4d6e8"), "o": pal(MAGENTA)},
}


def chrome_sprite(pr, po, view, fw=FW):
    S = Sprite(pr, po, view, fw=fw)
    J, Bf, H, Ft, Fw, Fp, m = S.J, S.Bf, S.H, S.Ft, S.Fw, S.Fp, S.m
    sk, ch, vest, pants, boot, st = MAT["c_skin"], MAT["c_chrome"], MAT["c_vest"], MAT["c_pants"], MAT["c_boot"], MAT["c_steel"]
    side_view = view in ("left", "right")
    nearside = S.near()
    hc = lambda P: (P - H.T) @ H.R / H.s

    def head_paint(P, n, mats):
        Q = hc(P)
        out = mats.copy()
        # shaved sides and back (the mohawk stands on top), a chrome plate on
        # her right temple
        scalp = (Q[:, 1] > 14.0 - 0.2 * np.maximum(Q[:, 0], 0.0)) | ((Q[:, 0] < -20.0) & (Q[:, 1] > -14.0))
        scalp &= ~((Q[:, 0] > 24.0) & (Q[:, 1] < 22.0))
        out[(mats == sk.id) & scalp] = MAT["c_stub"].id
        plate = (Q[:, 2] > 25.0) & (Q[:, 1] > 4.0) & (Q[:, 1] < 20.0) & (Q[:, 0] > -16.0) & (Q[:, 0] < 2.0)
        out[(mats == sk.id) & plate] = ch.id
        out[(mats == MAT["c_stub"].id) & plate] = ch.id
        return out

    head = m.part(1, paint=head_paint)
    human_head(head, H, sk, jaw=1.14, chin=1.08, nose=1.02, cheek=1.15)
    # the mohawk: a ridge of platinum spikes swept back over the crown
    hm = MAT["c_hair"]
    hair = m.part(2)
    for th_deg, L_, sw in ((58, 18, 0.2), (76, 25, 0.35), (94, 28, 0.5), (112, 27, 0.65), (130, 24, 0.8), (148, 18, 0.95)):
        th = D(th_deg)
        nrm = np.array([math.cos(th), math.sin(th), 0.0])
        base = np.array([-3.0, 6.0, 0.0]) + nrm * np.array([36.0, 37.0, 0.0])
        tip = base + unit(nrm + np.array([-1.0, 0.15, 0.0]) * sw) * (L_ + 6.0)
        hair.cone(H, base, tip, 9.5, 1.2, hm, k=5)
    # a thick neck and big trapezius, the vest's armoured collar
    nk = m.part(5)
    nk.cone(Bf, J["neck"] + J["Rt"] @ np.array([0, -2.5, 0]), J["head"] + J["Rh"] @ np.array([-0.8, -4.5, 0]), 3.3, 3.0, sk, k=0.6)
    for zs in (-1, 1):
        nk.ell(Ft, (-1.0, 6.8, 5.6 * zs), (3.4, 3.0, 5.6), sk, R=rot_x(-0.4 * zs), k=1.5)
    fc = lambda F: (lambda P: (P - F.T) @ F.R)

    def torso_paint(P, n, mats):
        Qw, Qp = fc(Fw)(P), fc(Fp)(P)
        out = mats.copy()
        # armour plates across the belly, the belt and its chrome buckle
        seam = (Qw[:, 0] > 1.0) & (np.mod(Qw[:, 1] + 30.0, 3.2) < 0.6) & (Qw[:, 1] < 3.5)
        out[(mats == vest.id) & seam] = boot.id
        belt = (Qp[:, 1] > 2.3) & (Qp[:, 1] < 4.6)
        out[(mats == pants.id) & belt] = boot.id
        out[(mats == pants.id) & belt & (Qp[:, 0] > 3.0) & (np.abs(Qp[:, 2]) < 1.8)] = ch.id
        return out

    T = m.part(4, paint=torso_paint)
    T.ell(Ft, (0.4, 0.2, 0), (7.4, 9.6, 11.8), vest)  # the ribcage under the vest
    T.ell(Ft, (3.8, 1.0, 0), (3.8, 6.2, 9.2), vest, k=1.6)  # the chest plate
    T.ell(Fw, (0.4, 0.4, 0), (6.4, 6.8, 9.8), vest, k=2.0)
    T.ell(Fp, (0.0, 0.6, 0), (6.2, 5.4, 9.4), pants, k=2.0)
    # the spine rig: chrome vertebra plates down her back
    rig = m.part(9)
    for y in (6.0, 2.6, -0.8):
        rig.box(Ft, (-6.4, y, 0), (1.2, 1.3, 2.2), ch, rr=0.6)
    rig.box(Fw, (-5.4, 0.6, 0), (1.1, 1.3, 2.0), ch, rr=0.6)
    # arms: the chrome cyber arm (right) and the flesh one under a spiked
    # chrome gauntlet (left); spiked pauldrons on both shoulders
    for side, g in (("R", 6), ("L", 7)):
        zs = 1 if side == "R" else -1
        isnear = zs == nearside or not side_view
        c_, s_, d_ = (ch, sk, st) if isnear else (far(ch), far(sk), far(st))
        sh, el, ha = J["sh" + side], J["el" + side], J["ha" + side]
        A = m.part(g)
        if side == "R":
            A.ell(Bf, sh, (4.2, 4.2, 4.2), c_)
            limb(A, Bf, sh, el, 4.2, 3.3, c_)
            A.ell(Bf, el, (3.0, 3.0, 3.0), d_, k=0.4)
            limb(A, Bf, el, ha, 3.8, 3.0, c_)
            A.ell(Bf, ha + unit(ha - el) * 1.6, (2.8, 2.8, 2.6), d_, k=0.4)
        else:
            A.ell(Bf, sh, (4.3, 4.3, 4.3), s_)
            limb(A, Bf, sh, el, 4.3, 3.3, s_)
            A.ell(Bf, sh + (el - sh) * 0.55, (3.2, 4.8, 3.4), s_, R=basis_from(el - sh) @ rot_z(math.pi / 2), k=1.0)
            limb(A, Bf, el, ha, 3.6, 2.9, s_)
            gt = m.part(g + 20)
            ax = unit(ha - el)
            gt.cone(Bf, el + (ha - el) * 0.3, el + (ha - el) * 0.97, 4.0, 3.4, c_, k=0.3)
            out_ = unit(J["Rt"] @ np.array([-0.4, 0.3, zs]) - ax * float((J["Rt"] @ np.array([-0.4, 0.3, zs])) @ ax))
            for t in (0.45, 0.75):
                b0 = el + (ha - el) * t + out_ * 3.2
                gt.cone(Bf, b0, b0 + out_ * 3.6 - ax * 1.2, 1.1, 0.15, c_)
            gt.ell(Bf, ha + ax * 1.6, (2.8, 2.8, 2.6), c_, k=0.4)
        pa = m.part(g + 10)
        Fs = Bf.sub(J["Rt"] @ rot_x(0.34 * zs), sh)
        pa.ell(Fs, (-0.2, 2.2, 1.4 * zs), (6.2, 4.0, 6.0), c_)
        for a_, b_ in (((2.0, 4.4, 2.6 * zs), (4.0, 11.6, 5.4 * zs)), ((-2.0, 4.6, 2.4 * zs), (-4.2, 11.8, 4.6 * zs)),
                       ((0.0, 3.0, 5.4 * zs), (0.4, 5.6, 12.2 * zs))):
            pa.cone(Fs, a_, b_, 1.7, 0.15, c_)
        hip, kn, an, toe = J["hip" + side], J["kn" + side], J["an" + side], J["toe" + side]
        p_, b_ = (pants, boot) if isnear else (far(pants), far(boot))

        def leg_paint(P, n, mats, kn=kn, an=an, toe=toe, p_=p_, b_=b_, c_=c_):
            Q = to_body_pts(Bf, P)
            out = mats.copy()
            along = (Q - an) @ unit(kn - an)
            out[(mats == p_.id) & (along < 7.0)] = b_.id  # tall boots
            cap = np.linalg.norm(Q - toe, axis=1) < 2.6  # chrome toe caps
            out[(mats == b_.id) & cap & (Q[:, 1] > toe[1] - 1.0)] = c_.id
            return out

        Lg = m.part(g + 2, paint=leg_paint)
        limb(Lg, Bf, hip, kn, 6.2, 4.6, p_)
        limb(Lg, Bf, kn, an, 4.6, 3.6, p_)
        limb(Lg, Bf, an, toe, 3.7, 3.1, b_, k=0.8)
        mid = hip + (kn - hip) * 0.5 + J["Rp"] @ np.array([0, 0, 5.4 * zs])  # a cargo pocket
        Lg.box(Bf, mid, (2.8, 2.0, 1.2), p_, R=basis_from(kn - hip), rr=0.6, k=0.2)
        kp = m.part(g + 14)  # chrome knee guard with a spike, a shin plate
        fwd = -unit(np.cross(np.array([0, 0, 1.0]), unit(an - hip)))
        kp.ell(Bf, kn + fwd * 3.3, (2.2, 3.2, 3.1), c_, R=basis_from(an - kn) @ rot_z(math.pi / 2), k=0.4)
        kp.cone(Bf, kn + fwd * 4.8, kn + fwd * 7.8 + np.array([0, 0.8, 0]), 1.1, 0.15, c_)
        kp.cone(Bf, kn + (an - kn) * 0.22 + fwd * 3.0, kn + (an - kn) * 0.62 + fwd * 2.6, 1.8, 1.5, c_, k=0.3)
    piledriver(S, po)

    def neon(R):
        c = pal(MAGENTA)
        # the vest's front seam and hem, the cyber arm's seam, the pauldron rims
        front = [J["neck"] + J["Rt"] @ np.array([4.2, -2.0, 0]), J["chest"] + J["Rt"] @ np.array([7.4, -4.0, 0]),
                 J["waist"] + J["Rp"] @ np.array([6.2, 0.0, 0])]
        neon_path(S, R, front, c)
        hem = [J["waist"] + J["Rp"] @ np.array([5.8 * math.cos(t), -3.6, 8.4 * math.sin(t)]) for t in np.linspace(-1.7, 1.7, 11)]
        neon_path(S, R, hem, c)
        el, ha = J["elR"], J["haR"]
        out = J["Rt"] @ np.array([0, 0.2, 1.0])
        pts, nrm = limb_side(el, ha, 3.3, 2.7, out, 0.12, 0.85, 4)
        neon_path(S, R, pts, c, normal=nrm)
        for side in ("R", "L"):
            zs = 1 if side == "R" else -1
            Fs = Bf.sub(J["Rt"] @ rot_x(0.34 * zs), J["sh" + side])
            ring = [Fs.p((5.3 * math.cos(t) - 0.2, 0.2, 5.1 * math.sin(t) + 1.2 * zs)) for t in np.linspace(0, 2 * math.pi, 25)]
            pp = [(w[0] + S.ox, OY - w[1], float(w[2])) for w in ring]
            for a_, b_ in zip(pp, pp[1:]):
                neon_seg(R, a_, b_, c, tol=1.6)

    def pistons(R):  # the cyber elbow's piston rods
        sh, el, ha = J["shR"], J["elR"], J["haR"]
        back = J["Rt"] @ np.array([-1.0, 0, 0.4])
        a_ = sh + (el - sh) * 0.35 + back * 3.2
        b_ = el + (ha - el) * 0.3 + back * 2.9
        neon_path(S, R, [a_, b_], pal("#d8d2ea"), tol=1.2)

    S.after.append(lambda R: chrome_face(S, R))
    S.after.append(neon)
    S.late.append(pistons)
    return S


def chrome_face(S, R):
    eyes_1x(S, R, S.H, CHROME_EYES)
    mouth_1x(S, R, (pal("#4a1a22"), pal("#2a0c12")), width=1, smile=0)
    if S.view != "back":  # heavy brows
        for side in (-1, 1):
            x, y, wz = S.px(S.H, (face_x(14 * side) + 1.5, 10.0, 14 * side))
            if facing(S.H, (0.8, 0.05, 0.6 * side)) > 0.2:
                put(R, x, y, pal("#1a080a"), front="on")
                put(R, x + (1 if side > 0 else -1), y, pal("#1a080a"), front="on")


def chrome_hammer_pose(base, alpha, grip=None, head=None, left=None, tilt=0.06, ram=0.0, ground=None, **extra):
    """Both hands (or the right) on the Piledriver at swing angle `alpha`.
    grip: the right fist (an offset from the chest), or head: where the head's
    centre should be (body space x, z, and y above the ground; the fist follows).
    left: where the left hand holds the haft (px from the right fist toward the head)."""
    po = dict(base, alpha=alpha, tilt=tilt, ram=ram, **extra)
    d, f, _ = hammer_axes(alpha, tilt)
    if head is not None:
        pr = PROPS["chrome"]
        J = pose_joints(pr, po)
        lift = plant(pr, po, J)
        reach = 0.97 * (pr["uarm"] + pr["farm"])

        def place(hx_):
            Cb = np.array([hx_, head[1] - lift, head[2]])
            if ground is not None:  # rest the ram's face on the street
                face = Cb + f * (HAMMER_HEAD[0] + 1.6 + 3.8 * ram)
                Cb[1] += ground - lift - face[1] + 0.3
            G = Cb - d * (HAMMER_L + 0.8)
            return G, float(np.linalg.norm(G - J["shR"]))

        hx_ = head[0]
        G, dist = place(hx_)
        for _ in range(80):  # slide the head until her fist can reach the haft
            if dist <= reach:
                break
            hx_ += 0.5 if place(hx_ + 0.5)[1] < place(hx_ - 0.5)[1] else -0.5
            G, dist = place(hx_)
        po["armR"] = ("ik", tuple(G), (-0.3, -1.0, 1.0))
        if left is not None:
            po["armL"] = ("ik", tuple(G + d * left), (-0.3, -1.0, -1.0))
        return po
    po["armR"] = ("ik", ("chest", tuple(grip)), (-0.3, -1.0, 1.0))
    if left is not None:
        po["armL"] = ("ik", ("chest", tuple(np.asarray(grip, float) + d * left)), (-0.3, -1.0, -1.0))
    return po


def chrome_poses():
    # a heavy jog, the Piledriver slung on her right shoulder
    run = run_cycle(dict(lean=0.2, hyaw=D(6), nlean=-0.1),
                    contact=dict(legR=(0.42, 0.12, 0.25), legL=(-0.36, 0.12, 1.2), footR=-0.2, footL=0.8),
                    drive=dict(legR=(-0.36, 0.12, 0.45), legL=(0.7, 0.12, 1.35), footR=0.8, footL=0.4))
    pump = ((-0.55, 0.3, 0.9), (0.6, 0.25, 1.4), (0.7, 0.25, 1.4), (-0.2, 0.3, 1.0))
    for i, f in enumerate(run):
        bob = (0.0, 1.0, 0.0, 1.0)[i]
        f.update(chrome_hammer_pose(f, 166.0, grip=(6.0, 4.0 + bob, 10.5), tilt=0.1))
        f["armL"] = pump[i]
        f["phase"] = i * 1.6
    stance = dict(lean=0.12, twist=0.08, hyaw=D(5), legR=(0.36, 0.2, 0.45), legL=(-0.34, 0.22, 0.4), footL=0.25)
    # idle: the hammer on her shoulder, her left fist on her hip
    idle = chrome_hammer_pose(dict(stance, lean=0.04), 164.0, grip=(5.5, 3.0, 10.5), tilt=0.1)
    idle["armL"] = ("ik", ("chest", (0.5, -15.0, -12.0)), (-0.6, 0.0, -1.0))
    air = chrome_hammer_pose(dict(air=True, lift=6, lean=0.1, legR=(0.8, 0.14, 1.5), legL=(0.1, 0.14, 1.1), footR=0.4, footL=0.7),
                             168.0, grip=(5.0, -1.0, 9.0), left=10.0, tilt=0.08)
    look = dict(idle, hpitch=0.5, nlean=-0.25)
    # the swing: wind-up (the head low behind her), overhead, SMASH (the ram
    # fires into the street in front), recover
    wide = dict(legR=(0.5, 0.22, 0.5), legL=(-0.45, 0.24, 0.45), footL=0.3)
    atk = [chrome_hammer_pose(dict(stance, **wide, lean=0.12, twist=-0.35, py=-5.0), -150.0, grip=(-3.0, -12.0, 8.0), left=11.0, tilt=0.12),
           chrome_hammer_pose(dict(stance, **wide, lean=-0.12, twist=0.1, py=-1.0, hpitch=0.15), 162.0, grip=(1.0, 12.0, 6.0), left=11.0, tilt=0.06),
           chrome_hammer_pose(dict(stance, lean=0.62, twist=0.2, py=-14.0, hpitch=-0.25, footR=-0.05, footL=0.35,
                                   legR=("ik", (13.0, 2.8, 6.5), (1.0, 0.3, 0.0)), legL=("ik", (-14.0, 2.6, -6.0), (0.3, -1.0, 0.0))),
                              -46.0, head=(46.0, 9.0, 5.0), left=10.0, tilt=0.04, ram=1.0, ground=0.0),
           chrome_hammer_pose(dict(stance, **wide, lean=0.3, py=-5.0), -58.0, head=(32.0, 22.0, 5.0), left=10.0, tilt=0.05, ram=0.4)]
    return {"run": run, "idle": idle, "air": air, "look": look, "attack": atk}


# ================================================================ FLYER =====
# v3.4. A petite pilot standing in her jump-jet skiff: an open hull (she shows
# from the hips up: a gunmetal flight helmet, amber goggles, a slate flight
# jacket, an amber scarf streaming behind), a windscreen and control yoke at
# the bow, two burner pods slung on pylons either side (they swivel: down to
# hover and jump, back to skim along, up for the stomp's dive), four stubby
# landing struts, a tail fin with the drones' dock on top. The whole craft
# pitches with her; it stands on its struts or hovers `hover` px up. The
# burner flames are painted at 1x (crisp layered teardrops).
FLYER_FW = 80
FLOOR = 12.0  # her soles stand this far above the struts' pads
POD_C = np.array([-2.0, 12.0, 15.5])  # the near pod's centre (z mirrors for the far one)
POD_HALF, POD_R = 8.5, 4.7
SKID_Z = 7.4  # the landing skids run along each side, this far out


def skid_y(po):
    """The skids' height (body space): down on the street, or tucked up."""
    return -FLOOR + 1.0 + (1.0 - po.get("strut", 1.0)) * 7.5


def pod_axes(pp):
    """A pod swivelled pp degrees (0: nozzle straight down; - tips the nozzle back)."""
    u = rot_z(D(pp)) @ np.array([0.0, 1.0, 0.0])  # toward the intake
    return u, -u  # axis, nozzle direction


def craft_points(po):
    """Points of the skiff that can touch the street first (body space)."""
    sy = skid_y(po) - 1.0
    pts = [np.array([x, sy, z]) for x in (-15.0, 15.0) for z in (SKID_Z, -SKID_Z)]
    pts += [np.array(p, float) for p in ((-18.0, -2.5, 6.0), (13.0, -2.5, 6.0), (30.0, 9.0, 0.0), (-22.0, 30.0, 0.0))]
    u, n = pod_axes(po.get("pod", 0.0))
    for zs in (1, -1):
        c = POD_C * np.array([1, 1, zs])
        pts += [c + u * (POD_HALF + 1.0), c + n * (POD_HALF + 2.0)]
    return pts


def flame_2d(S, R, N, n, L, w, tol=2.5):
    """A burner flame painted at 1x: three nested teardrops (orange, amber, a
    white-hot core) from the nozzle N along n (body space), L px long, w wide,
    hidden where the model is in front of the nozzle."""
    if L <= 0.5:
        return
    x0, y0, z0 = S.px(S.Bf, N)
    dv = S.Bf.R @ unit(n)
    vx, vy = float(dv[0]), float(-dv[1])
    ln = math.hypot(vx, vy)
    if ln < 0.25:  # pointing at / away from us: a round glow
        vx, vy, ln = 0.0, 1.0, 0.25
    flame_px(R, x0, y0, z0, vx / ln, vy / ln, L * max(ln, 0.45), w, tol)


def flame_px(R, x0, y0, z0, vx, vy, Lp, w, tol=2.5):
    """flame_2d's painter, in output pixels: from (x0, y0) along the unit (vx, vy)."""
    qx, qy = -vy, vx
    ss = 4
    for kL, kW, mat in ((1.0, 1.0, MAT["f_flame"]), (0.7, 0.66, MAT["f_glow"]), (0.38, 0.36, MAT["f_glowhot"])):
        side_a, side_b = [], []
        for t in np.linspace(0.0, 1.0, 10):
            hw = 0.5 * w * kW * (1.0 - t) ** 0.6 * (1.0 + 0.25 * math.sin(math.pi * t))
            cx, cy = x0 + vx * t * Lp * kL, y0 + vy * t * Lp * kL
            side_a.append((cx + qx * hw, cy + qy * hw))
            side_b.append((cx - qx * hw, cy - qy * hw))
        pts = side_a + side_b[::-1]
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        bx0, by0 = int(math.floor(min(xs))), int(math.floor(min(ys)))
        bx1, by1 = int(math.ceil(max(xs))), int(math.ceil(max(ys)))
        im = Image.new("L", ((bx1 - bx0 + 1) * ss, (by1 - by0 + 1) * ss), 0)
        ImageDraw.Draw(im).polygon([((px_ - bx0) * ss, (py_ - by0) * ss) for px_, py_ in pts], fill=255)
        a = np.asarray(im).reshape(by1 - by0 + 1, ss, bx1 - bx0 + 1, ss).mean((1, 3))
        col = int(mat.ramp[-1])
        for j in range(a.shape[0]):
            for i in range(a.shape[1]):
                if a[j, i] < 128:
                    continue
                x, y = bx0 + i, by0 + j
                if not (0 <= x < R.w and 0 <= y < R.h):
                    continue
                if R.img[y, x] >= 0 and z0 < R.dep[y, x] - tol and R.mat[y, x] not in (MAT["f_flame"].id, MAT["f_glow"].id):
                    continue
                R.img[y, x] = col
                R.mat[y, x] = mat.id
                R.dep[y, x] = max(R.dep[y, x], z0)


def flyer_sprite(pr, po, view, fw=FW):
    S = Sprite(pr, po, view, fw=fw)
    # the craft carries her: pitch the whole assembly, then set its lowest
    # point on the street (or `hover` px above it)
    Rv = VIEWS[S.view] @ rot_z(D(po.get("pitch", 0.0)))
    low = min(float((Rv @ p)[1]) for p in craft_points(po))
    S.rebase(Rv, (po.get("dx", 0.0), po.get("hover", 0.0) - low, 0.0))
    J, Bf, H, Ft, Fw, Fp, m = S.J, S.Bf, S.H, S.Ft, S.Fw, S.Fp, S.m
    sk, jk, gl, hl, dk = MAT["f_skin"], MAT["f_jacket"], MAT["f_glove"], MAT["f_hull"], MAT["f_dark"]
    side_view = view in ("left", "right")
    nearside = S.near()
    hc = lambda P: (P - H.T) @ H.R / H.s
    # ---- the pilot
    head = m.part(1)
    human_head(head, H, sk, jaw=0.88, chin=0.88, nose=0.9, cheek=1.0, face=0.95)
    head.cone(Bf, J["neck"] + J["Rt"] @ np.array([0, -2.5, 0]), J["head"] + J["Rh"] @ np.array([-0.6, -4.5, 0]), 2.0, 1.8, sk, k=0.6)
    hair = m.part(2)  # a dark bob under the helmet's rim
    hair.ell(H, (-14, -12, 0), (31, 24, 38), MAT["f_hair"])
    hair.ell(H, (8, -14, 0), (14, 20, 39), MAT["f_hair"], k=6)

    def helmet_paint(P, n, mats):
        Q = hc(P)
        out = mats.copy()
        out[(np.abs(Q[:, 2]) < 6.5) & (Q[:, 1] > 26.0)] = MAT["f_paint"].id  # an amber stripe over the crown
        out[np.abs(Q[:, 1] - 2.0) < 5.0] = dk.id  # the goggles' strap
        return out

    hel = m.part(3, paint=helmet_paint)
    hel.ell(H, (-5, 11, 0), (46, 45, 39.5), MAT["f_helmet"])
    hel.ell(H, (40, -20, 0), (30, 36, 30), None, sub=True, k=6)  # the open face
    for zs in (-1, 1):  # ear cups
        hel.ell(H, (-2, -6, 37 * zs), (11, 12, 6), MAT["f_helmet"], k=3)
    gog = m.part(3)
    for zs in (-1, 1):  # the goggles: dark frames, amber lenses
        gog.ell(H, (29, 3, 13 * zs), (8, 8.5, 10.5), dk)
        gog.ell(H, (34, 3.5, 13 * zs), (4.5, 6.2, 8.0), MAT["f_glow"])
    # the flight jacket, a harness; the scarf round her neck
    fc = lambda F: (lambda P: (P - F.T) @ F.R)

    def jacket_paint(P, n, mats):
        Qt = fc(Ft)(P)
        out = mats.copy()
        st = (np.abs(np.abs(Qt[:, 2]) - 2.6) < 0.75) & (Qt[:, 0] > 1.0) & (Qt[:, 1] > -6.0)
        out[(mats == jk.id) & st] = dk.id
        return out

    T = m.part(4, paint=jacket_paint)
    T.ell(Ft, (0.3, 0.4, 0), (4.4, 7.0, 6.2), jk)
    for zs in (-1, 1):
        T.ell(Ft, (-0.4, 4.4, 6.9 * zs), (2.5, 2.5, 2.5), jk, k=1.4)
    T.ell(Fw, (0.2, 0.6, 0), (3.6, 5.4, 4.8), jk, k=2.4)
    T.ell(Fp, (0.0, 0.4, 0), (4.0, 4.6, 5.6), far(jk), k=2.4)
    sc = m.part(5)
    sc.ell(Bf, J["neck"] + J["Rt"] @ np.array([0.0, -1.6, 0.0]), (3.6, 2.4, 3.8), MAT["f_scarf"], R=J["Rt"], k=0.6)
    tail0 = J["neck"] + J["Rt"] @ np.array([-3.0, -1.6, 0.0])
    a0, curl, wave = po.get("scarf", (1.5, 0.02, 0.35))
    chain(sc, Bf, tail_points(tail0, 5, 3.4, a0, curl, wave, po.get("phase", 0.0), side_drift=0.25 * nearside),
          [1.8, 1.7, 1.6, 1.4, 1.1, 0.5], MAT["f_scarf"], k=0.5, sw=0.8)
    for side, g in (("R", 6), ("L", 7)):
        zs = 1 if side == "R" else -1
        isnear = zs == nearside or not side_view
        j_, g_ = (jk, gl) if isnear else (far(jk), far(gl))
        sh, el, ha = J["sh" + side], J["el" + side], J["ha" + side]
        A = m.part(g)
        A.ell(Bf, sh, (2.4, 2.5, 2.4), j_)
        limb(A, Bf, sh, el, 2.3, 1.9, j_)
        limb(A, Bf, el, ha, 2.0, 1.7, j_)
        A.ell(Bf, ha + unit(ha - el) * 1.0, (1.6, 1.6, 1.5), g_, k=0.5)
        hip, kn = J["hip" + side], J["kn" + side]
        Lg = m.part(g + 2)
        limb(Lg, Bf, hip, kn, 3.4, 2.6, far(jk) if isnear else far(far(jk)))
    # ---- the skiff
    pp = po.get("pod", 0.0)
    u, nz = pod_axes(pp)

    def hull_paint(P, n, mats):
        Q = to_body_pts(Bf, P)
        out = mats.copy()
        on = mats == hl.id
        # an amber stripe down each flank (it follows the deck's slope), a
        # dark rubber rim round the cockpit, a dark belly, vents at the stern
        stripe = (Q[:, 1] > 12.5 - 0.3 * np.maximum(Q[:, 0] - 6.0, 0)) & (Q[:, 1] < 16.0 - 0.3 * np.maximum(Q[:, 0] - 6.0, 0))
        out[on & stripe & (np.abs(Q[:, 2]) > 3.5)] = MAT["f_paint"].id
        out[on & (Q[:, 1] > 24.6) & (Q[:, 0] < 8.0)] = dk.id
        out[on & (Q[:, 1] < 0.0)] = dk.id
        out[on & (Q[:, 0] < -19.0) & (np.mod(Q[:, 1] + 30.0, 2.6) < 1.0) & (Q[:, 1] > 6.0) & (Q[:, 1] < 20.0)] = dk.id
        return out

    hull = m.part(20, paint=hull_paint)
    hull.box(Bf, (5.0, 11.5, 0.0), (25.0, 14.5, 9.6), hl, rr=3.2)  # x -20..30, the keel to the rim
    hull.plane(Bf, (10.0, 26.0, 0.0), (0.62, 1.0, 0.0), k=2.0)  # the deck slopes down to the bow
    hull.plane(Bf, (12.0, -3.0, 0.0), (0.72, -1.0, 0.0), k=2.0)  # the belly sweeps up to it
    for zs in (-1, 1):  # and the bow narrows to a wedge
        hull.plane(Bf, (12.0, 0.0, 9.6 * zs), (0.34, 0.0, 1.0 * zs), k=2.0)
    hull.ell(Bf, (10.5, 25.0, 0.0), (6.5, 4.4, 7.2), hl, k=2.5)  # the cowl in front of her
    hull.box(Bf, (-19.0, 13.5, 0.0), (2.6, 9.0, 7.6), hl, rr=2.0, k=1.5)  # the stern's engine block
    lamp = m.part(20)
    lamp.ell(Bf, (29.6, 10.6, 0.0), (0.9, 1.4, 2.6), MAT["f_glowhot"])  # the nose lamp
    ws = m.part(21)  # the windscreen (smoked, an amber tint), the yoke
    ws.box(Bf, (15.2, 35.0, 0.0), (0.6, 5.0, 6.2), MAT["f_glass"], R=rot_z(0.62), rr=0.6)
    yk = m.part(22)
    yk.cone(Bf, (11.0, 28.0, 0.0), (9.6, 41.5, 0.0), 1.1, 0.9, dk)
    yk.cone(Bf, (9.6, 42.2, -5.2), (9.6, 42.2, 5.2), 0.95, 0.95, dk)
    fin = m.part(23)  # the tail fin and, on top, the drones' dock
    fin.box(Bf, (-18.5, 31.0, 0.0), (3.6, 8.0, 0.9), hl, R=rot_z(-0.36), rr=0.7)
    fin.box(Bf, (-21.4, 38.9, 0.0), (3.6, 0.9, 3.0), dk, rr=0.5, k=0.3)
    fin.ell(Bf, (-18.0, 40.1, 0.0), (0.9, 0.9, 0.9), MAT["f_glow"])
    S.anchors["dock"] = np.array([-21.4, 41.0, 0.0])
    for zs, g in ((1, 24), (-1, 26)):
        isnear = zs == nearside or not side_view
        h_, d_, p_ = (hl, dk, MAT["f_paint"]) if isnear else (far(hl), far(dk), far(MAT["f_paint"]))
        c = POD_C * np.array([1, 1, zs])

        def pod_paint(P, n, mats, c=c, h_=h_, d_=d_, p_=p_):
            t = (to_body_pts(Bf, P) - c) @ u
            out = mats.copy()
            out[(mats == h_.id) & (np.abs(t - 0.6) < 1.1)] = p_.id  # an amber band
            out[(mats == h_.id) & (t > POD_HALF - 1.4)] = d_.id  # the intake's grille
            return out

        pod = m.part(g, paint=pod_paint)
        pod.cone(Bf, c - u * (POD_HALF - 1.0), c + u * (POD_HALF - 1.6), POD_R, POD_R - 0.4, h_)  # the barrel
        pod.ell(Bf, c + u * (POD_HALF - 1.6), (POD_R - 0.4, 1.6, POD_R - 0.4), h_, R=basis_from(u) @ rot_z(math.pi / 2), k=0.8)
        pod.box(Bf, np.array([-2.0, 14.0, 11.6 * zs]), (3.4, 2.2, 2.6), h_, rr=0.8, k=0.8)  # the pylon
        Rn = np.stack([np.cross(u, [0, 0, 1.0]), u, [0, 0, 1.0]], axis=1)
        noz = m.part(g + 1)  # the nozzle: a flared dark bell, glowing inside
        noz.ccone(Bf, c - u * (POD_HALF + 0.4), 1.6, POD_R + 0.5, POD_R - 0.6, d_, R=Rn, rr=0.4)
        noz.ell(Bf, c - u * (POD_HALF + 2.05), (POD_R - 0.3, 0.35, POD_R - 0.3), MAT["f_glow"], R=Rn)
        S.anchors["burner" + ("R" if zs > 0 else "L")] = c + nz * (POD_HALF + 2.2)
    sy = skid_y(po)
    st = m.part(28)  # the landing gear: two short struts down to a skid, each side
    for zs in (1, -1):
        z = SKID_Z * zs
        for x in (9.0, -11.0):
            st.cone(Bf, (x, -1.0, z * 0.8), (x + 0.8, sy + 0.6, z), 1.0, 0.85, dk)
        st.cone(Bf, (-15.0, sy, z), (14.0, sy, z), 0.95, 0.95, hl)
        st.cone(Bf, (14.0, sy, z), (17.0, sy + 2.2, z), 0.95, 0.8, hl)

    def lines(R):
        c = pal(AMBER)
        # amber trim: the jacket's shoulder stripes, the rim of the cockpit
        for side in ("R", "L"):
            zs = 1 if side == "R" else -1
            pts, nrm = limb_side(J["sh" + side], J["el" + side], 2.4, 2.0, J["Rt"] @ np.array([0, 0.3, zs]), 0.1, 0.5, 3)
            neon_path(S, R, pts, c, normal=nrm)
        rim = [np.array([x, 26.8, 9.8 * zs]) for zs in (1,) for x in np.linspace(-14.0, 8.0, 7)]
        neon_path(S, R, rim, c, normal=np.array([0, 0.2, 1.0]))
        rim = [np.array([x, 26.8, -9.8]) for x in np.linspace(-14.0, 8.0, 7)]
        neon_path(S, R, rim, c, normal=np.array([0, 0.2, -1.0]))

    def flames(R):
        L, w = po.get("flame", 0.0), po.get("flare", 6.4)
        for k, zs in enumerate((1, -1)):
            c = POD_C * np.array([1, 1, zs])
            flame_2d(S, R, c + nz * (POD_HALF + 2.0), nz, L * (1.0 + 0.12 * k), w)
            if po.get("splash"):  # the blast hits the street and fans out both ways
                x0, _, z0 = S.px(Bf, c + nz * (POD_HALF + 2.0))
                for sg in (-1.0, 1.0):
                    flame_px(R, x0, OY - 2.5, z0, sg, -0.12, po["splash"] * (1.0 - 0.15 * k), 5.0)

    S.after.append(lambda R: flyer_face(S, R))
    S.after.append(lines)
    S.after.append(flames)
    return S


def flyer_face(S, R):
    mouth_1x(S, R, (pal("#8a3a36"), pal("#5a2224")), width=1, smile=1)


def flyer_pose(base, grip=(9.6, 42.2, 5.0), **extra):
    """Hands on the yoke (or as given), feet on the cockpit floor."""
    po = dict(base, **extra)
    gx, gy, gz = grip
    po.setdefault("armR", ("ik", (gx, gy, gz), (-0.3, -1.0, 1.0)))
    po.setdefault("armL", ("ik", (gx, gy, -gz), (-0.3, -1.0, -1.0)))
    po.setdefault("legR", ("ik", (2.2, 2.4, 3.4), (1.0, 0.0, 0.3)))
    po.setdefault("legL", ("ik", (-2.6, 2.4, -3.2), (1.0, 0.0, -0.3)))
    po.setdefault("py", -2.5)
    return po


def flyer_poses():
    # skimming along: nose down a touch, pods swivelled back, burners lit;
    # the scarf streams behind
    run = []
    for i in range(4):
        run.append(flyer_pose(dict(pitch=-7.0, pod=-30.0, hover=6.0 + (0.0, 1.0, 0.0, 1.0)[i], strut=0.0,
                                   flame=(11.0, 13.0, 10.5, 12.5)[i], lean=0.28, hyaw=D(6), nlean=-0.15,
                                   scarf=(1.65, 0.0, 0.4), phase=i * 1.6)))
    idle = flyer_pose(dict(lean=0.06, hyaw=D(8), scarf=(0.55, 0.12, 0.2)))
    air = flyer_pose(dict(pitch=8.0, pod=0.0, hover=8.0, strut=0.3, flame=16.0, lean=0.12, py=-4.0, scarf=(1.9, -0.1, 0.3)))
    look = dict(idle, hpitch=0.5, nlean=-0.2)
    # "drones, fire!": her right hand off the yoke, up to her goggles, then a
    # sharp point forward; the skiff hovers low
    hov = dict(pitch=-3.0, pod=-12.0, hover=2.0, strut=0.6, flame=6.0, lean=0.1, scarf=(1.2, 0.05, 0.3))
    atk = [flyer_pose(dict(hov, armR=("ik", (6.0, 66.0, 4.0), (-0.4, -1.0, 1.0)), hpitch=0.05)),
           flyer_pose(dict(hov, armR=("ik", (30.0, 62.0, 6.0), (0.0, -1.0, 1.0)), lean=0.2, flame=8.0)),
           flyer_pose(dict(hov, armR=("ik", (30.0, 64.0, 5.0), (0.0, -1.0, 1.0)), lean=0.24, pitch=-5.0, flame=7.0)),
           flyer_pose(dict(hov, armR=("ik", (16.0, 50.0, 6.0), (-0.3, -1.0, 1.0))))]
    # the stomp: rise (nose up, burners roaring), dive (nose down, burners up),
    # SLAM (on the street, struts squashed, burners flaring), recover
    stomp = [flyer_pose(dict(pitch=16.0, pod=4.0, hover=14.0, strut=0.2, flame=20.0, lean=0.1, py=-5.0, scarf=(0.6, 0.1, 0.3))),
             flyer_pose(dict(pitch=-34.0, pod=-146.0, hover=12.0, dx=-8.0, strut=0.2, flame=16.0, lean=0.25, py=-7.0, hpitch=-0.2,
                             scarf=(2.5, -0.05, 0.2))),
             flyer_pose(dict(pitch=-3.0, pod=-6.0, hover=0.0, strut=0.15, flame=7.0, flare=11.0, splash=14.0, lean=0.35, py=-7.0,
                             scarf=(2.0, 0.15, 0.3))),
             flyer_pose(dict(pitch=4.0, pod=0.0, hover=3.0, strut=0.5, flame=8.0, lean=0.1, py=-3.0, scarf=(1.0, 0.1, 0.3)))]
    return {"run": run, "idle": idle, "air": air, "look": look, "attack": atk, "stomp": stomp}


# ============================================================== landing =====
def landing_poses(who):
    """The superhero landing: leap, impact (knee and fist down), hold (look up), rise."""
    leap = dict(air=True, lift=5, lean=0.15, hpitch=-0.3, legR=(0.75, 0.12, 1.55), legL=(0.2, 0.12, 1.35),
                footR=0.6, footL=0.8, armR=(0.5, 1.15, 0.5), armL=(-0.5, 1.05, 0.4))
    low = dict(py=-20.0, lean=0.55, nlean=-0.1,
               legR=("ik", (10.0, 2.8, 5.0), (1.0, 0.4, 0.0)), footR=-0.05,
               legL=("ik", (-9.0, 2.6, -4.5), (0.4, -1.0, 0.0)), footL=0.25,
               armR=("ik", (7.0, 3.5, 3.0), (-0.3, 0.5, 1.0)), armL=(-0.8, 0.9, 0.2))
    impact = dict(low, hpitch=-0.35)
    hold = dict(low, hpitch=0.12, hyaw=D(8), glint=True)
    rise = dict(lean=0.3, py=-9.0, hpitch=0.05, legR=(0.55, 0.1, 1.0), legL=(-0.3, 0.12, 0.8), footL=0.6,
                armR=(0.25, 0.3, 0.5), armL=(-0.35, 0.3, 0.4))
    out = [dict(f) for f in (leap, impact, hold, rise)]
    if who == "paine":  # the ponytail floats on the way down; the bow in her left hand
        for f, t, b in zip(out, ((2.0, -0.08, 0.0), (1.9, -0.3, 0.0), (2.2, -0.36, 0.0), (2.2, -0.36, 0.0)), (55, 78, 78, 15)):
            f["tail"] = t
            f["bow"] = bow_rest(b)
    if who == "tetsu":  # the coat floats, then flares; the blades swept back
        blades = (((0.6, 0.75, 0.25), (-0.7, 0.6, -0.2)), ((-0.95, 0.15, 0.3), (-0.75, 0.62, -0.2)),
                  ((-0.95, 0.15, 0.3), (-0.75, 0.62, -0.2)), ((0.75, -0.6, 0.15), (-0.75, -0.6, -0.15)))
        for f, fl, (bR, bL) in zip(out, (-0.5, 0.6, 0.4, 0.2), blades):
            f.update(flow=fl, bladeR=bR, bladeL=bL)
    if who == "sudo":
        for f in out:
            f.setdefault("aim", (1.0, -0.3, 0.0))
    if who == "chrome":  # the Piledriver comes down with her: the ram fires into the street
        out[0] = chrome_hammer_pose(dict(leap, armR=None, armL=None), -55.0, grip=(6.0, -4.0, 8.0), left=10.0, tilt=0.06)
        for i in (1, 2):
            base = dict(out[i])
            base.pop("armR", None)
            out[i] = chrome_hammer_pose(base, -74.0, head=(15.0, 8.0, 5.0), tilt=0.04, ram=1.0 if i == 1 else 0.6, ground=0.0)
            out[i]["armL"] = (-0.25, 0.55, 0.6)
        out[3] = chrome_hammer_pose(dict(rise, armR=None, armL=None), 128.0, grip=(4.5, 2.0, 10.0), tilt=0.1)
        out[3]["armL"] = (-0.2, 0.3, 0.6)
    if who == "flyer":  # the skiff drops in on its burners, squashes its struts, settles
        out = [flyer_pose(dict(pitch=6.0, pod=0.0, hover=14.0, strut=0.7, flame=18.0, lean=0.12, py=-4.0, scarf=(2.6, -0.1, 0.2))),
               flyer_pose(dict(pitch=-3.0, pod=-4.0, hover=0.0, strut=0.1, flame=6.0, flare=11.0, splash=12.0, lean=0.35, py=-8.0, hpitch=-0.3,
                               scarf=(2.2, 0.1, 0.3))),
               flyer_pose(dict(pitch=0.0, pod=0.0, hover=0.0, strut=0.6, flame=3.0, lean=0.2, py=-5.0, hpitch=0.15, hyaw=D(8),
                               glint=True, scarf=(1.2, 0.1, 0.3))),
               flyer_pose(dict(pitch=2.0, pod=0.0, hover=2.0, strut=0.9, flame=6.0, lean=0.08, scarf=(0.8, 0.1, 0.3)))]
    return out


SHEET_COLS = 6
AIM_ROWS = (6, 15)  # Paine's aim rows: facing left, facing right (9 angles each)
SWING_ROWS = ((4, 5), (6, 7), (8, 9))  # Tetsu: main blade, off-hand blade, finisher (left, right)
DASH_COL = 4  # Tetsu's Iaido Dash pose, in the main blade's rows
STOMP_ROWS = (6, 7)  # v3.4 Flyer's Shock Stomp: facing left, facing right
JOBS = 1  # worker processes (--jobs); every frame renders on its own, so the output is the same


def sheet_frames(who):
    """[(row, col, view, pose)]: the 6x6 base layout, plus each hero's extra rows."""
    P = globals()[who + "_poses"]()
    run, idle, air = P["run"], P["idle"], P["air"]
    cells = []
    for row, view in ((0, "front"), (1, "left"), (2, "right"), (3, "back")):
        for col in range(4):
            po = run[col]
            if row == 3 and col == 0:
                po = P["look"]
            cells.append((row, col, view, po))
        cells.append((row, 4, view, idle))
        cells.append((row, 5, view, air))
    for row, view in ((4, "left"), (5, "right")):
        for col, po in enumerate(P["attack"]):
            cells.append((row, col, view, po))
    if who == "paine":
        for i, frames in enumerate(P["aim"]):
            for col, po in enumerate(frames):
                cells.append((AIM_ROWS[0] + i, col, "left", po))
                cells.append((AIM_ROWS[1] + i, col, "right", po))
    if who == "tetsu":
        # rows 4/5 already hold the main blade's swing; the off-hand and the
        # finisher follow, and the Iaido Dash pose sits in col 4 of rows 4/5
        for k, rows in enumerate(SWING_ROWS[1:], 1):
            for col, po in enumerate(P["swing"][k]):
                cells.append((rows[0], col, "left", po))
                cells.append((rows[1], col, "right", po))
        for row, view in zip(SWING_ROWS[0], ("left", "right")):
            cells.append((row, DASH_COL, view, P["dash"]))
    if who == "flyer":  # v3.4: the Shock Stomp (rise, dive, SLAM, recover)
        for row, view in zip(STOMP_ROWS, ("left", "right")):
            for col, po in enumerate(P["stomp"]):
                cells.append((row, col, view, po))
    return cells


def render_cell(job):
    who, view, po = job[:3]
    fw = job[3] if len(job) > 3 else FW  # (who, view, pose[, frame width])
    kw = {"fw": fw} if fw != FW else {}  # (only the v3.4 ICs take a frame width)
    S = globals()[who + "_sprite"](PROPS[who], po, view, **kw)
    if po.get("glint"):
        S.late.append(lambda R: glint(S, R, who))
    return S.render().to_image()


def render_cells(jobs):
    if JOBS > 1 and len(jobs) > 1:
        import multiprocessing as mp
        with mp.Pool(JOBS) as pool:
            return pool.map(render_cell, jobs, chunksize=1)
    return [render_cell(j) for j in jobs]


SHEETS = {"paine": "widow3.png", "tetsu": "tetsu3.png", "sudo": "hackerman3.png", "chrome": "chrome3.png", "flyer": "flyer3.png"}
LANDING_ORDER = ("paine", "tetsu", "sudo", "chrome", "flyer")  # hero-landing3.png's rows (LANDING_ROWS in js/lives.js)


def sheet_fw(who):
    """The frame width of an IC's sheet (80, or wider for Chrome's hammer)."""
    return {"chrome": CHROME_FW, "flyer": FLYER_FW}.get(who, FW)


def make_sheet(who):
    cells = sheet_frames(who)
    fw = sheet_fw(who)
    rows = max(c[0] for c in cells) + 1
    sheet = Image.new("RGBA", (fw * SHEET_COLS, FH * rows), (0, 0, 0, 0))
    jobs = [(who, view, po) + ((fw,) if fw != FW else ()) for _, _, view, po in cells]
    for (row, col, _, _), im in zip(cells, render_cells(jobs)):
        sheet.alpha_composite(im, (col * fw, row * FH))
    return sheet


# v3.5.3: ICs whose sheet is the owner's painted art now (imported by
# tools/art_import.cjs from art/characters/<id>): never overwritten here
PAINTED = {"flyer", "sudo"}
# v3.5.4: rows of hero-landing3.png that are imported painted art (Sudo's
# landing; Flyer's is in her own sheet): make_landing keeps today's pixels
LANDING_IMPORTED = ("sudo",)


def make_sheets(whos=None):
    whos = list(whos or SHEETS)
    for w in whos:
        if w in PAINTED:
            print("img/%s is %s's painted art (art/characters/%s): not overwritten" % (SHEETS[w], w, w))
    return {SHEETS[w]: make_sheet(w) for w in whos if w not in PAINTED}


def make_landing():
    """One row per IC (every landing frame is 80 wide: Chrome keeps her hammer in)."""
    sheet = Image.new("RGBA", (FW * 4, FH * len(LANDING_ORDER)), (0, 0, 0, 0))
    jobs = [(who, "right", po) for who in LANDING_ORDER for po in landing_poses(who)]
    for k, im in enumerate(render_cells(jobs)):
        sheet.alpha_composite(im, ((k % 4) * FW, (k // 4) * FH))
    today = os.path.join(IMG_DIR, "hero-landing3.png")
    if os.path.exists(today):
        old = Image.open(today).convert("RGBA")
        if old.size == sheet.size:
            for who in LANDING_IMPORTED:
                r = LANDING_ORDER.index(who)
                box = (0, r * FH, FW * 4, (r + 1) * FH)
                sheet.paste(old.crop(box), box[:2])
                print("kept img/hero-landing3.png row %d: %s's imported landing" % (r, who))
    return {"hero-landing3.png": sheet}


def glint(S, R, who):
    """The hold frame's flash: a star on the eye (the optic flares for Tetsu)."""
    x, y, _ = S.px(S.H, (face_x(-14.0 * S.near() * -1) + 2.0, 1.0, 14.0 * S.near()))
    c = {"paine": pal("#ffffff"), "tetsu": pal("#dff0ff"), "sudo": pal("#d4ffdc"), "chrome": pal("#ffd8f6"), "flyer": pal("#fff0c8")}[who]
    for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1), (2, 0), (-2, 0), (0, -2), (0, 2)):
        put(R, x + dx, y + dy, c)


# ============================================================ portraits =====
def halve(im):
    """2:1 pixel-art reduction: each 2x2 block keeps its most common colour
    (the darker one on ties, so outlines, eyes and brows survive)."""
    a = np.asarray(im.convert("RGBA")).astype(np.int64)
    h, w = a.shape[0] // 2, a.shape[1] // 2
    out = np.zeros((h, w, 4), np.uint8)
    for y in range(h):
        for x in range(w):
            blk = a[2 * y:2 * y + 2, 2 * x:2 * x + 2].reshape(4, 4)
            op = blk[blk[:, 3] > 0]
            if len(op) < 2:
                continue
            keys = [tuple(c) for c in op]
            best = max(set(keys), key=lambda c: (keys.count(c), -sum(c[:3])))
            out[y, x] = best
    return Image.fromarray(out, "RGBA")


def make_portraits():
    """HUD / co-op / menu portraits (64x64): the bust's head, framed in the IC's colour."""
    sheet = Image.new("RGBA", (64 * 3, 64), (0, 0, 0, 0))
    for i, (who, col) in enumerate((("paine", RED), ("tetsu", BLUE), ("sudo", GREEN))):
        R, m, B, H = render_bust(globals()[who + "_bust"])
        globals()[who + "_bust_finish"](R, m, B, H)
        im = R.to_image()
        hx, hy = R.project(H.p((8, -4, 0)))
        box = (int(round(hx - 64)), int(round(hy - 60)), int(round(hx + 64)), int(round(hy + 68)))
        head = halve(im.crop(box))
        cell = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
        px = cell.load()
        c = tuple(int(col[k:k + 2], 16) for k in (1, 3, 5))
        for y in range(64):
            for x in range(64):
                t = y / 63
                bg = (int(26 - 14 * t), int(11 - 7 * t), int(46 - 24 * t), 255)
                if y % 3 == 2:
                    bg = (bg[0] + 6, bg[1] + 3, bg[2] + 10, 255)
                px[x, y] = bg
        cell.alpha_composite(head, (0, 0))
        d = ImageDraw.Draw(cell)
        d.rectangle((0, 0, 63, 63), outline=(11, 4, 22, 255))
        d.rectangle((1, 1, 62, 62), outline=c + (255,))
        d.rectangle((2, 2, 61, 61), outline=(11, 4, 22, 255))
        sheet.alpha_composite(cell, (64 * i, 0))
    return {"portraits3.png": sheet}


# ============================================================== anchors =====
def anchor_off(S, p):
    """Body-space point -> (dx, dy) from (centre x, feet y), facing right."""
    w = S.Bf.p(p)
    return [round(float(w[0]), 1), round(-float(w[1]) - 1.0, 1)]


def anchors():
    """Where the game's effects attach, per IC (offsets from centre x / feet y when
    facing right; x mirrors when facing left): python3 tools/art_ics.py --anchors
    prints them as the `art` objects for CHARACTERS in js/database.js."""
    out = {}
    jobs = []
    P = paine_poses()
    for i in range(len(AIM_ANGLES)):
        for f in (0, 1):
            jobs.append(("paine", i, f, P["aim"][i][f]))
    res = {}
    for who, i, f, po in jobs:
        S = paine_sprite(PROPS[who], po, "right")
        res[(i, f)] = anchor_off(S, S.anchors["tip"])
    n = len(AIM_ANGLES)
    out["paine"] = dict(img="widow3", fw=FW, fh=FH, idle=4, air=5, fx=dict(bow=res[(4, 1)]),
                        aim=dict(rows=list(AIM_ROWS), n=n, from_=AIM_ANGLES[0], step=AIM_ANGLES[1] - AIM_ANGLES[0],
                                 tip=[res[(i, 1)] for i in range(n)], draw=[res[(i, 0)] for i in range(n)]))
    P = tetsu_poses()
    S = tetsu_sprite(PROPS["tetsu"], P["idle"], "right")
    out["tetsu"] = dict(img="tetsu3", fw=FW, fh=FH, idle=4, air=5, fx=dict(gleam=anchor_off(S, S.anchors["tipR"])),
                        swing=dict(rows=[list(r) for r in SWING_ROWS], dash=DASH_COL, height=SWING_ROWS[-1][1] + 1))
    P = sudo_poses()
    muz, keys = [], []
    for po in P["attack"]:
        S = sudo_sprite(PROPS["sudo"], po, "right")
        muz.append(anchor_off(S, S.anchors["muzzle"]))
        keys.append(anchor_off(S, S.anchors["keys"]))
    S = sudo_sprite(PROPS["sudo"], P["idle"], "right")
    glint = anchor_off(S, to_body(S.Bf, S.H.p((face_x(14) + 4.5, 0.5, 14.0 * S.near()))))
    out["sudo"] = dict(img="hackerman3", fw=FW, fh=FH, idle=4, air=5,
                       fx=dict(muzzle=muz[0], muzzles=muz, keys=keys[0], glint=glint, idleMuzzle=anchor_off(S, S.anchors["muzzle"])))
    # v3.4: Chrome's hammer (the ram's face at the SMASH frame: the blast's
    # centre; `heads`: the head's centre in each attack frame, for swing trails)
    P = chrome_poses()
    heads = []
    for f, po in enumerate(P["attack"]):
        S = chrome_sprite(PROPS["chrome"], po, "right")
        heads.append(anchor_off(S, S.anchors["head"]))
        if f == 2:
            smash = anchor_off(S, S.anchors["hammer"])
    out["chrome"] = dict(img="chrome3", fw=CHROME_FW, fh=FH, idle=4, air=5, fx=dict(hammer=smash, heads=heads))
    # Flyer: the burner nozzles [near pod, far pod] and the drones' dock, in
    # the idle frame; per pose too (the pods swivel and the craft pitches)
    P = flyer_poses()
    burn = lambda S: [anchor_off(S, S.anchors["burnerR"]), anchor_off(S, S.anchors["burnerL"])]
    S = flyer_sprite(PROPS["flyer"], P["idle"], "right")
    fx = dict(burners=burn(S), dock=anchor_off(S, S.anchors["dock"]))
    fx["burnersRun"] = burn(flyer_sprite(PROPS["flyer"], P["run"][0], "right"))
    fx["burnersAir"] = burn(flyer_sprite(PROPS["flyer"], P["air"], "right"))
    fx["burnersStomp"] = [burn(flyer_sprite(PROPS["flyer"], po, "right")) for po in P["stomp"]]
    fx["docks"] = [anchor_off(S2, S2.anchors["dock"]) for S2 in (flyer_sprite(PROPS["flyer"], po, "right") for po in
                                                                 (P["run"][0], P["air"]))]
    out["flyer"] = dict(img="flyer3", fw=FLYER_FW, fh=FH, idle=4, air=5, fx=fx, stomp=dict(rows=list(STOMP_ROWS), height=STOMP_ROWS[1] + 1))
    return out


def js_value(v):
    if isinstance(v, dict):
        return "{ " + ", ".join("%s: %s" % (k.rstrip("_"), js_value(x)) for k, x in v.items()) + " }"
    if isinstance(v, (list, tuple)):
        return "[" + ", ".join(js_value(x) for x in v) + "]"
    if isinstance(v, str):
        return '"%s"' % v
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


# ================================================================= main =====
def build_all(only):
    out = {}
    if only & {"busts", "portraits"}:
        print("busts and portraits3.png come from tools/art_portraits.cjs now: skipped")
    for key, fn in (("sheets", "make_sheets"), ("landing", "make_landing")):
        if key in only and fn in globals():
            out.update(globals()[fn]())
    one = [w for w in SHEETS if w in only and "sheets" not in only]  # --only chrome,flyer: just those sheets
    if one:
        out.update(make_sheets(one))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    ap.add_argument("--only", default="sheets,landing", help="comma list: sheets,landing (or ICs: paine,tetsu,sudo,chrome,flyer)")
    ap.add_argument("--preview", default=None, help="also write enlarged previews into this folder")
    ap.add_argument("--anchors", action="store_true", help="print where the game's effects should attach, and stop")
    ap.add_argument("--jobs", type=int, default=os.cpu_count() or 1, help="worker processes for the sheets")
    args = ap.parse_args()
    global JOBS
    JOBS = max(1, args.jobs)
    if args.anchors:
        for k, v in anchors().items():
            if k in PAINTED:  # (its anchors come from its spec: npm run art:check)
                print("%s: painted art, its anchors are printed by the importer" % k)
                continue
            print("%s.art = %s" % (k, js_value(v)))
        return
    out = build_all(set(args.only.split(",")))
    for fn, im in out.items():
        im.save(os.path.join(IMG_DIR, fn))
        print("wrote img/%s %dx%d" % (fn, im.width, im.height))
        if args.preview:
            os.makedirs(args.preview, exist_ok=True)
            bg = Image.new("RGBA", im.size, (30, 18, 48, 255))
            bg.alpha_composite(im)
            k = 2 if im.width >= 192 else 4
            bg.resize((im.width * k, im.height * k), Image.NEAREST).save(os.path.join(args.preview, fn))


if __name__ == "__main__":
    main()
