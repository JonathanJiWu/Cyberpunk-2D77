#!/usr/bin/env python3
"""
THE LEGEND for Cyberpunk 2D77 v3.3, rendered with the IC pipeline
(tools/art_ics.py: signed-distance shapes on a 3D model, ray-marched, cel-shaded
with the top-left key light, reduced to pixel art with a 1px selective outline)
so the narrator matches the cast. An original character: a weathered mentor
hologram with shoulder-length dark hair swept back and a silver streak, a short
salt-and-pepper beard, tired, amused eyes, a black suit with an open collar and
a cyan temple implant; his rim light and scanlines are hologram cyan.

The model is rendered once per sheet and only the face is repainted per frame,
so the talking frames never jitter. Deterministic (no randomness, integer
hashes only): re-running writes byte-identical PNGs. Needs Pillow and numpy.

Usage:
    python3 tools/art_legend.py                 # writes the PNGs into img/
    python3 tools/art_legend.py --preview DIR   # also writes enlarged previews

Writes (the layouts the game and the comm panel expect):
    legend2.png      576x96   6 frames of 96x96, a close-up talking head facing
                              right: 0 idle, 1 blink, 2 talk (mouth open),
                              3 talk (half), 4 smirk, 5 one eyebrow raised
    legend-bust.png  192x240  head-and-shoulders bust, 3/4 view (as the IC busts)
"""

import argparse
import math
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import art_ics as A  # noqa: E402
from art_ics import (MAT, MATS, Frame, Mat, Model, Render, body_coords, brow, chain, disc, eye, face_left,  # noqa: E402
                     face_x, facing, human_head, ihash, line_px, pal, poly_fill, proj, put, rot_x, rot_y, rot_z,
                     stroke, unit)

IMG_DIR = A.IMG_DIR
CYAN = "#19f5ff"

# ------------------------------------------------------------ materials ----
L = {}
L["skin"] = Mat(["#2e1a1e", "#58333a", "#835048", "#a66e5c", "#c28c72", "#d9aa8e"], th=[0.08, 0.22, 0.42, 0.66, 0.88],
                rim=["#3fd9e8", "#b4f8ff"], line="#4a262c", outline="#1c0c12", ao=0.35)
L["hair"] = Mat(["#07070b", "#101016", "#1a1a22", "#262630", "#353542", "#474756"], kind="hair",
                th=[0.1, 0.24, 0.42, 0.62, 0.84], hi="#56607a", sheen=0.7, gloss=60, rim=["#2fb8c8", "#9af4ff"],
                outline="#030306", line="#08080c", ao=0.7)
L["silver"] = Mat(["#3c404e", "#5c6274", "#868ca0", "#b0b6c8", "#d6dce8", "#f2f4fa"], kind="hair",
                  th=[0.1, 0.24, 0.42, 0.62, 0.84], hi="#ffffff", sheen=0.62, gloss=60, rim=["#9af4ff"],
                  outline="#14161e", line="#22242e", ao=0.6)
L["beard"] = Mat(["#141418", "#24242a", "#36363e", "#4c4c56", "#64646e"], th=[0.14, 0.34, 0.58, 0.82],
                 rim=["#2fb8c8"], outline="#08080c", line="#0e0e12", ao=0.5)
L["grey"] = Mat(["#3e3e46", "#56565f", "#70707a", "#8c8c96"], th=[0.2, 0.5, 0.8], rim=["#9af4ff"], outline="#08080c")
L["suit"] = Mat(["#05060a", "#0c0e15", "#141722", "#1e2230", "#2a2f42", "#3a4058"], kind="leather", wrap=0.45,
                th=[0.1, 0.26, 0.46, 0.68, 0.88], sheen=0.82, gloss=40, hi="#5a6688", rim=["#1a8a98", CYAN],
                outline="#020306", line="#020306")
L["shirt"] = Mat(["#16222a", "#203038", "#2c4048", "#3c545c", "#526c74"], th=[0.14, 0.34, 0.58, 0.82],
                 rim=["#2fb8c8", "#9af4ff"], outline="#05070a", line="#05070a")
L["metal"] = Mat(["#141822", "#262c3a", "#3e4658", "#5e687e", "#8e98ae", "#c8d0e0"], kind="leather", sheen=0.7,
                 gloss=40, rim=["#9af4ff"], outline="#05070a")
L["glow"] = Mat([CYAN], kind="flat", lineable=False, outline="#04363c")
L["glowhot"] = Mat(["#d8feff"], kind="flat", lineable=False, outline="#04363c")

FACE = {"white": pal("#e6dcd6"), "white_sh": pal("#a89490"), "iris": pal("#6e8a7a"), "iris_dk": pal("#3a5046"),
        "pupil": pal("#0a0608"), "spark": pal("#ffffff"), "liner": pal("#1c0e12"), "lid_lo": pal("#835048"),
        "crease": pal("#6a3c38"), "lip": pal("#9a5a54"), "lip_dk": pal("#6e3a38"), "lip_hi": pal("#b8786c"),
        "mouth": pal("#2a1014"), "teeth": pal("#e8e0d8"), "nose_sh": pal("#835048"), "nostril": pal("#4a262c"),
        "nose_hi": pal("#e6bc9e"), "lid": pal("#835048"), "line": pal("#6a3c38"), "brow": pal("#1a1a22"),
        "brow_hi": pal("#8e8e9a")}


# ---------------------------------------------------------------- model ----
def legend_model(s, T):
    """THE LEGEND at scale s (1 = the bust), his body frame placed at T."""
    m = Model()
    B = Frame(face_left(30), T, s)
    # the head turned a little toward us, chin a touch down, a weary tilt
    H = B.sub(rot_y(math.radians(15)) @ rot_z(math.radians(-6)) @ rot_x(math.radians(4)), (10, 152, 0))
    hc = lambda P: (P - H.T) @ H.R / H.s
    sk, bd = L["skin"], L["beard"]

    def head_paint(P, n, mats):
        Q = hc(P)
        out = mats.copy()
        on = mats == sk.id
        # a short boxed beard along the jaw and chin, and a moustache; the cheeks
        # stay bare above a soft line. Salt and pepper: grey flecks (hashed cells)
        jaw = (Q[:, 1] < -17.0 - 0.4 * np.maximum(Q[:, 0], 0)) & (Q[:, 0] > -10) & (Q[:, 1] > -54)
        stache = (Q[:, 1] < -14.5) & (Q[:, 1] > -21.5) & (Q[:, 0] > 26) & (np.abs(Q[:, 2]) < 15)
        lips = (Q[:, 1] < -20.0) & (Q[:, 1] > -27.5) & (Q[:, 0] > 30) & (np.abs(Q[:, 2]) < 9.5)
        beard = on & (jaw | stache) & ~lips
        out[beard] = bd.id
        cell = np.floor(Q / 2.4).astype(np.int64)
        fleck = ihash(cell[:, 0] * 73856093 ^ cell[:, 1] * 19349663 ^ cell[:, 2] * 83492791) < 0.2
        out[beard & fleck] = L["grey"].id
        return out

    head = m.part(1, paint=head_paint)
    human_head(head, H, sk, jaw=1.06, chin=1.0, nose=1.12, cheek=0.96, face=1.02)
    head.ell(H, (26, -32, 0), (12, 10, 17), sk, k=6)  # the beard's volume at the chin
    head.cone(B, (0, 92, 0), (8, 132, 0), 17, 16, sk, k=6)  # neck
    # hair: swept straight back from the brow, shoulder length, one silver streak
    hm, sv = L["hair"], L["silver"]
    hair = m.part(2)
    nape = H.p((-46, -20, 0))
    hair.ell(H, (-7, 12, 0), (46, 46, 41), hm, tan=lambda Q: nape[None, :] - Q,
             sfn=lambda Q: np.arctan2(Q[:, 2] - nape[2], Q[:, 1] - nape[1]) * 15.0)
    hair.plane(H, (28, 34, 0), (1, -0.62, 0), k=4)  # the swept-back hairline (a little high)
    hair.box(H, (-2, -18, -44), (30, 24, 12), None, sub=True, k=6)  # the near ear shows
    for z0 in (-24, -8, 8, 24):  # locks combed back over the crown, ending on the collar
        chain(hair, H, [(22, 44, z0 * 0.8), (-10, 51, z0), (-38, 30, z0 * 1.02), (-47, -4, z0 * 1.04),
                        (-44, -38, z0 * 1.08), (-36, -62, z0 * 1.12)], [5, 6, 6.5, 6, 4.5, 2.5], hm, k=5, sw=1.8)
    streak = m.part(3)
    chain(streak, H, [(20, 33, -35), (0, 34, -41), (-24, 26, -43), (-40, 8, -40), (-44, -20, -34)],
          [2.6, 3.3, 3.6, 3.1, 2.0], sv, k=3, sw=1.6)
    # the cyan implant at his near temple
    imp = m.part(4)
    imp.box(H, (8, 6, -40.5), (5.5, 4.0, 2.2), L["metal"], R=rot_y(-0.25), rr=1.4)
    # the suit: black, an open-collared shirt, peaked lapels
    bc = body_coords(B)
    suit, shirt = L["suit"], L["shirt"]

    def torso_paint(P, n, mats):
        Q = bc(P)
        out = mats.copy()
        # the open collar: a V of shirt, the throat's skin inside it
        v = (Q[:, 0] > 8) & (np.abs(Q[:, 2]) < 6 + 0.8 * (Q[:, 1] - 36))
        out[(mats == suit.id) & v] = shirt.id
        throat = (Q[:, 0] > 10) & (np.abs(Q[:, 2]) < -6 + 0.5 * (Q[:, 1] - 52))
        out[(mats == shirt.id) & throat] = sk.id
        return out

    T_ = m.part(5, paint=torso_paint)
    T_.ell(B, (0, 40, 0), (40, 58, 50), suit)
    for zs in (-1, 1):
        T_.cone(B, (-4, 96, 14 * zs), (-6, 86, 48 * zs), 13, 20, suit, k=12)
        T_.ell(B, (-5, 78, 51 * zs), (22, 23, 20), suit, k=10)
        T_.cone(B, (-6, 72, 55 * zs), (-10, 0, 57 * zs), 19, 17, suit, k=8)
    lap = m.part(6)
    for zs in (-1, 1):
        lap.box(B, (30, 66, 20 * zs), (3.5, 26, 9), suit, R=rot_x(0.42 * zs) @ rot_z(-0.2), rr=2.5)
    col = m.part(7)  # the shirt's collar points, standing open
    for zs in (-1, 1):
        col.box(B, (22, 104, 13 * zs), (5, 9, 7), shirt, R=rot_x(0.5 * zs) @ rot_z(-0.5), rr=2)
    return m, B, H


# ---------------------------------------------------------------- frames ----
def render_model(w, h, s, T, ss=3):
    m, B, H = legend_model(s, T)
    R = Render(w, h, ss, w / 2, h, mirror=True)  # (mirrored: he faces right, lit from the top left)
    R.render(m)
    R.shade(ao_radius=4 * ss, smooth=ss)
    R.reduce()
    R.cleanup()
    R.inner_lines(dz=3 * s)
    return R, B, H


def copy_render(R):
    C = Render.__new__(Render)
    C.__dict__.update(R.__dict__)
    C.img = R.img.copy()
    return C


def paint_face(R, H, s, kind):
    """The face for one frame: 'idle', 'blink', 'open', 'half', 'smirk', 'brow'."""
    F = FACE
    for side in (-1, 1):  # -1: the near eye
        z = 14.0 * side
        cx, cy, _ = proj(R, H, (face_x(z) + 0.5, 1.0, z))
        k = facing(H, (0.8, 0.05, 0.6 * side))
        w = 14.0 * s * float(np.clip(k * 1.15, 0.45, 1.0))
        h = 5.4 * s
        outer = 1 if side < 0 else -1
        if kind == "blink":
            pts = [(cx + outer * (t - 0.5) * w, cy + 0.6 * s * math.sin(math.pi * t)) for t in np.linspace(0, 1, 9)]
            stroke(R, pts, F["liner"], width=2 if s > 0.8 else 1)
        else:
            eye(R, cx, cy, w, h, outer, 0.8 * s if side < 0 else 0.4 * s, F, tilt=-0.6 * s, liner=2 if s > 0.8 else 1,
                wing=0, lashes=False)
            # tired, amused: a heavy upper lid over the top of the eye
            lid = [(cx + outer * (t - 0.5) * w * 1.08, cy - h * 0.62 * math.sin(math.pi * t) ** 0.8) for t in np.linspace(0, 1, 9)]
            lid2 = [(x, y + h * (0.38 + 0.12 * math.sin(math.pi * i / 8))) for i, (x, y) in enumerate(lid)]
            poly_fill(R, lid + lid2[::-1], F["lid"], front="on")
            stroke(R, lid2, F["liner"])
        # crow's feet at the outer corner, a line under the eye
        ex = cx + outer * w * 0.62
        for dy in (-1.2, 1.0, 3.0):
            put(R, ex + outer * 1.0, cy + dy * s, F["line"], front="on")
            put(R, ex + outer * 2.0, cy + dy * s * 1.3, F["line"], front="on")
        stroke(R, [(cx - w * 0.3, cy + h * 0.95), (cx + w * 0.3, cy + h * 0.95)], F["line"])
        # brows: dark with grey hairs; the far one lifts on 'brow'
        lift = (4.5 if (kind == "brow" and side > 0) else 0.0) + (0.6 if side > 0 else 0.0)
        pts = [proj(R, H, (face_x((3 + 17 * t) * side, 10) + 1.5, 10.5 + lift + 1.6 * math.sin(math.pi * t) * (1.6 if kind == "brow" and side > 0 else 1.0),
                           (3 + 17 * t) * side))[:2] for t in np.linspace(0, 1, 12)]
        brow(R, pts, (3.4 if side < 0 else 2.8) * s, F["brow"], F["brow_hi"])
    A.paint_nose(R, H, F, nose=1.12)
    smirk = {"smirk": 3.2, "idle": 0.9, "brow": 0.6}.get(kind, 0.5)
    opn = {"open": 5.0, "half": 2.4}.get(kind, 0.0)
    A.paint_lips(R, H, F, width=8.5, smirk=smirk, open_=opn, y=-24.0, up_h=1.0, lo_h=2.2)
    # a forehead line and the folds of a long career
    pts = [proj(R, H, (face_x(z, 24) + 1.0, 24.0 - 0.02 * z * z, z))[:2] for z in np.linspace(-12, 12, 7)]
    stroke(R, pts, F["line"])


def implant(R, H, s):
    """The temple implant's light: a cyan line and a hot node."""
    pts = [proj(R, H, p)[:2] for p in ((14, 9, -43.5), (6, 7, -43.5), (0, 4, -43.0))]
    stroke(R, pts, pal(CYAN))
    x, y, _ = proj(R, H, (14, 9, -43.5))
    disc(R, x, y, 1.2 * s + 0.3, 1.2 * s + 0.3, pal("#d8feff"))


def hologram(im):
    """Scanlines: every third row leans a little toward cyan (opaque pixels only)."""
    a = np.asarray(im).copy()
    rows = np.arange(a.shape[0]) % 3 == 2
    op = a[..., 3] > 0
    sel = op & rows[:, None]
    tint = np.array([25, 245, 255], np.float64)
    a[..., :3][sel] = np.clip(a[..., :3][sel] * 0.86 + tint * 0.14, 0, 255).astype(np.uint8)
    return Image.fromarray(a, "RGBA")


def finish(R, H, s, kind):
    C = copy_render(R)
    paint_face(C, H, s, kind)
    implant(C, H, s)
    C.outline()
    return hologram(C.to_image())


def make_legend_bust():
    R, B, H = render_model(192, 240, 1.0, (8, -4, 0))
    return finish(R, H, 1.0, "idle")


FRAMES = ("idle", "blink", "open", "half", "smirk", "brow")


def make_legend2():
    s = 0.66
    R, B, H = render_model(96, 96, s, (-4, 46 - 152 * s, 0))
    sheet = Image.new("RGBA", (96 * len(FRAMES), 96), (0, 0, 0, 0))
    for i, kind in enumerate(FRAMES):
        sheet.alpha_composite(finish(R, H, s, kind), (96 * i, 0))
    return sheet


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    ap.add_argument("--preview", default=None, help="also write enlarged previews into this folder")
    args = ap.parse_args()
    for name, im in (("legend2.png", make_legend2()), ("legend-bust.png", make_legend_bust())):
        im.save(os.path.join(IMG_DIR, name))
        print("wrote img/%s %dx%d" % (name, im.width, im.height))
        if args.preview:
            os.makedirs(args.preview, exist_ok=True)
            bg = Image.new("RGBA", im.size, (24, 20, 40, 255))
            bg.alpha_composite(im)
            bg.resize((im.width * 2, im.height * 2), Image.NEAREST).save(os.path.join(args.preview, name))


if __name__ == "__main__":
    main()
