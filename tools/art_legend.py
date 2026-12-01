#!/usr/bin/env python3
"""
THE LEGEND for Cyberpunk 2D77 v3.3, rendered with the IC pipeline
(tools/art_ics.py: signed-distance shapes on a 3D model, ray-marched, cel-shaded
with the top-left key light, reduced to pixel art with a 1px selective outline)
so the narrator matches the cast. An original character: a weathered mentor
hologram with shoulder-length dark hair swept back in locks (one of them
silver), a short salt-and-pepper beard, tired, amused eyes, a black suit with
an open collar and a cyan temple implant; his rim light and scanlines are
hologram cyan. He faces right, 3/4 toward the viewer (both eyes show).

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
from art_ics import (Frame, Mat, Model, Render, body_coords, brow, chain, disc, eye, face_left, face_x,  # noqa: E402
                     facing, human_head, ihash, pal, poly_fill, proj, put, rot_x, rot_y, rot_z, stroke)

IMG_DIR = A.IMG_DIR
CYAN = "#19f5ff"

# ------------------------------------------------------------ materials ----
L = {}
L["skin"] = Mat(["#2e1a1e", "#58333a", "#835048", "#a66e5c", "#c28c72", "#d9aa8e"], th=[0.08, 0.22, 0.42, 0.66, 0.88],
                rim=["#3fd9e8", "#b4f8ff"], line="#4a262c", outline="#1c0c12", ao=0.35)
_hair = dict(kind="hair", th=[0.1, 0.24, 0.42, 0.62, 0.84], sheen=0.42, gloss=40, rim=["#2fb8c8", "#9af4ff"],
             outline="#030306", line="#050508", ao=0.7)
L["hair"] = Mat(["#07070b", "#111118", "#1c1c26", "#2a2a36", "#3c3c4c", "#525266"], hi="#7a86a0", **_hair)
L["hair2"] = Mat(["#09090e", "#15151d", "#21212c", "#30303e", "#444456", "#5c5c72"], hi="#8a96b0", **_hair)
L["silver"] = Mat(["#383c4a", "#545a6c", "#787e92", "#9ea4b8", "#c4cad8", "#e4e8f0"], kind="hair",
                  th=[0.1, 0.24, 0.42, 0.62, 0.84], hi="#ffffff", sheen=0.55, gloss=50, rim=["#9af4ff"],
                  outline="#14161e", line="#1c1e28", ao=0.6)
L["beard"] = Mat(["#121216", "#202026", "#30303a", "#44444e", "#5a5a66"], th=[0.14, 0.34, 0.58, 0.82],
                 rim=["#2fb8c8"], outline="#08080c", line="#0c0c10", ao=0.5)
L["salt"] = Mat(["#3c3c44", "#54545e", "#6e6e7a", "#8a8a96"], th=[0.2, 0.5, 0.8], rim=["#9af4ff"], outline="#08080c")
L["salt2"] = Mat(["#5c5c66", "#7c7c88", "#a0a0ac", "#c2c2cc"], th=[0.2, 0.5, 0.8], rim=["#b4f8ff"], outline="#08080c")
L["suit"] = Mat(["#05060a", "#0c0e15", "#141722", "#1e2230", "#2a2f42", "#3a4058"], kind="leather", wrap=0.45,
                th=[0.1, 0.26, 0.46, 0.68, 0.88], sheen=0.82, gloss=40, hi="#5a6688", rim=["#1a8a98", CYAN],
                outline="#020306", line="#020306")
L["lapel"] = Mat(["#0a0c14", "#151a26", "#202838", "#2e3a50", "#42506c", "#5c6c8c"], kind="leather", wrap=0.45,
                 th=[0.1, 0.26, 0.46, 0.68, 0.88], sheen=0.7, gloss=24, hi="#8ea0c8", rim=["#1a8a98", CYAN],
                 outline="#020306", line="#020306")
L["shirt"] = Mat(["#16222a", "#203038", "#2c4048", "#3c545c", "#526c74", "#6c888e"], th=[0.12, 0.3, 0.5, 0.7, 0.88],
                 rim=["#2fb8c8", "#9af4ff"], outline="#05070a", line="#05070a")
L["metal"] = Mat(["#141822", "#262c3a", "#3e4658", "#5e687e", "#8e98ae", "#c8d0e0"], kind="leather", sheen=0.7,
                 gloss=40, rim=["#9af4ff"], outline="#05070a")

FACE = {"white": pal("#e6dcd6"), "white_sh": pal("#a89490"), "iris": pal("#6e8a7a"), "iris_dk": pal("#3a5046"),
        "pupil": pal("#0a0608"), "spark": pal("#ffffff"), "liner": pal("#1c0e12"), "lid_lo": pal("#835048"),
        "crease": pal("#6a3c38"), "lip": pal("#a05e56"), "lip_dk": pal("#6e3a38"), "lip_hi": pal("#c08070"),
        "mouth": pal("#240c10"), "teeth": pal("#e8e0d8"), "nose_sh": pal("#835048"), "nostril": pal("#4a262c"),
        "nose_hi": pal("#e6bc9e"), "lid": pal("#8e5a4e"), "line": pal("#6a3c38"), "brow": pal("#16161e"),
        "brow_hi": pal("#7a7a88"), "fold": pal("#7a4640")}


# ---------------------------------------------------------------- model ----
def legend_model(s, T, body_deg, head_deg):
    """THE LEGEND at scale s (1 = the bust), his body frame placed at T; body_deg
    turns him from profile (0) toward the viewer (90), head_deg turns the head more."""
    m = Model()
    B = Frame(face_left(body_deg), T, s)
    H = B.sub(rot_y(math.radians(head_deg)) @ rot_z(math.radians(-5)) @ rot_x(math.radians(3)), (10, 152, 0))
    sk = L["skin"]
    head = m.part(1)
    human_head(head, H, sk, jaw=1.06, chin=1.0, nose=1.12, cheek=0.96, face=1.02)
    head.cone(B, (0, 92, 0), (8, 132, 0), 17, 16, sk, k=6)  # neck
    # a short, full beard with texture: salt-and-pepper flecks on a dark base
    hc = lambda P: (P - H.T) @ H.R / H.s

    def beard_paint(P, n, mats):
        Q = hc(P)
        out = mats.copy()
        c = np.floor(Q / 1.7).astype(np.int64)
        h = ihash(c[:, 0] * 73856093 ^ c[:, 1] * 19349663 ^ c[:, 2] * 83492791)
        out[h < 0.27] = L["salt"].id
        out[h < 0.06] = L["salt2"].id
        return out

    bd = m.part(2, paint=beard_paint)
    for zs in (-1, 1):  # along the jaw, ear to chin, and the moustache
        chain(bd, H, [(-4, -14, 33 * zs), (6, -28, 30 * zs), (17, -38, 22 * zs), (26, -44, 11 * zs), (29, -46, 0)],
              [5.5, 7.5, 8.5, 8.5, 8.0], L["beard"], k=6, sw=1.5)
        chain(bd, H, [(36, -17, 2 * zs), (36, -19.5, 7 * zs), (33, -24, 11.5 * zs)], [3.4, 3.4, 2.4], L["beard"], k=2, sw=1.5)
    bd.ell(H, (27, -38, 0), (9, 8, 13), L["beard"], k=5)  # the chin
    # hair: swept straight back in locks over a thin cap, down past the ears to
    # the collar; one lock is silver
    cap = m.part(3)
    nape = H.p((-46, -20, 0))
    cap.ell(H, (-6, 12, 0), (44, 44, 39.5), L["hair"], tan=lambda Q: nape[None, :] - Q,
            sfn=lambda Q: np.arctan2(Q[:, 2] - nape[2], Q[:, 1] - nape[1]) * 15.0)
    cap.plane(H, (28, 34, 0), (1, -0.62, 0), k=4)
    cap.box(H, (-2, -18, -44), (30, 22, 12), None, sub=True, k=6)  # the ears show
    cap.box(H, (-2, -18, 44), (30, 22, 12), None, sub=True, k=6)
    # a few low locks over the crown (the cap's highlights do the sweeping) ...
    for i, (z0, mat) in enumerate(((-15, "hair2"), (0, "hair"), (15, "hair2"))):
        lp = m.part(10 + i)
        chain(lp, H, [(16, 44, z0 * 0.9), (-6, 50, z0), (-30, 40, z0 * 1.05), (-46, 14, z0 * 1.1), (-50, -18, z0 * 1.12),
                      (-46, -50, z0 * 1.18), (-38, -70, z0 * 1.25)], [4.5, 5.5, 6.5, 7.0, 6.5, 5.0, 2.6], L[mat], k=2, sw=1.6)
    # ... and locks falling past the ears to the collar, flicking out at the ends
    for i, (z0, mat) in enumerate(((-33, "hair"), (-25, "hair2"), (25, "hair2"), (33, "hair"), (-7, "hair"), (7, "hair2"))):
        zs = 1 if z0 > 0 else -1
        lp = m.part(13 + i)
        chain(lp, H, [(-2, 40, z0 * 0.92), (-26, 32, z0 * 1.04), (-40, 8, z0 * 1.08), (-45, -24, z0 * 1.1),
                      (-42, -52, z0 * 1.16 + 3 * zs), (-34, -68, z0 * 1.22 + 7 * zs)], [5.0, 6.5, 7.0, 6.5, 5.0, 2.4],
              L[mat], k=2, sw=1.6)
    # the silver streak: one lock from the near temple, back over the ear
    sv = m.part(19)
    chain(sv, H, [(25, 35, -29), (6, 42, -37), (-18, 36, -41), (-36, 18, -41), (-44, -10, -38), (-42, -40, -36), (-36, -60, -36)],
          [3.6, 4.6, 5.2, 5.2, 4.6, 3.6, 2.0], L["silver"], k=2, sw=1.6)
    # the cyan implant at his near temple
    imp = m.part(4)
    imp.box(H, (8, 6, -40.5), (5.5, 4.0, 2.2), L["metal"], R=rot_y(-0.25), rr=1.4)
    # the suit: black, satin lapels, an open-collared shirt
    bc = body_coords(B)
    suit, shirt = L["suit"], L["shirt"]

    def torso_paint(P, n, mats):
        Q = bc(P)
        out = mats.copy()
        v = (Q[:, 0] > 8) & (np.abs(Q[:, 2]) < 7 + 0.85 * (Q[:, 1] - 36))
        out[(mats == suit.id) & v] = shirt.id
        throat = (Q[:, 0] > 8) & (np.abs(Q[:, 2]) < -7 + 0.55 * (Q[:, 1] - 50))
        out[(mats == shirt.id) & throat] = sk.id
        return out

    T_ = m.part(5, paint=torso_paint)
    T_.ell(B, (0, 40, 0), (40, 58, 50), suit)
    for zs in (-1, 1):
        T_.cone(B, (-4, 96, 14 * zs), (-6, 86, 48 * zs), 13, 20, suit, k=12)
        T_.ell(B, (-5, 78, 51 * zs), (22, 23, 20), suit, k=10)
        T_.cone(B, (-6, 72, 55 * zs), (-10, 0, 57 * zs), 19, 17, suit, k=8)
    for zs in (-1, 1):  # peaked lapels, their own pieces so their edges read
        lap = m.part(6 + (zs > 0))
        lap.box(B, (33, 66, 19 * zs), (3.2, 27, 8.5), L["lapel"], R=rot_x(0.44 * zs) @ rot_z(-0.2), rr=2.4)
        lap.box(B, (31, 92, 25 * zs), (3.0, 7, 7.5), L["lapel"], R=rot_x(-0.5 * zs) @ rot_z(-0.25), rr=2.2)
    for zs in (-1, 1):  # the shirt's collar points, standing open
        col = m.part(8 + (zs > 0))
        col.box(B, (22, 106, 14 * zs), (5, 9, 7), shirt, R=rot_x(0.55 * zs) @ rot_z(-0.5), rr=2)
    return m, B, H


# ---------------------------------------------------------------- frames ----
def render_model(w, h, s, T, body_deg, head_deg, ss=3):
    m, B, H = legend_model(s, T, body_deg, head_deg)
    R = Render(w, h, ss, w / 2, h, mirror=True)  # (mirrored: he faces right, lit from the top left)
    R.render(m)
    R.shade(ao_radius=4 * ss, smooth=ss)
    R.reduce()
    R.cleanup()
    R.inner_lines(dz=2.5 * s)
    return R, B, H


def copy_render(R):
    C = Render.__new__(Render)
    C.__dict__.update(R.__dict__)
    C.img = R.img.copy()
    return C


def paint_face(R, H, s, kind):
    """The face for one frame: 'idle', 'blink', 'open', 'half', 'smirk', 'brow'."""
    F = FACE
    thick = 2 if s > 0.85 else 1
    for side in (-1, 1):  # -1: the near eye
        z = 14.0 * side
        cx, cy, _ = proj(R, H, (face_x(z) + 0.5, 1.0, z))
        k = facing(H, (0.8, 0.05, 0.6 * side))
        w = 15.0 * s * float(np.clip(k * 1.15, 0.5, 1.0))
        h = 6.0 * s
        outer = 1 if side < 0 else -1
        if kind == "blink":
            pts = [(cx + outer * (t - 0.5) * w, cy + 0.9 * s * math.sin(math.pi * t)) for t in np.linspace(0, 1, 9)]
            stroke(R, pts, F["liner"], width=thick)
        else:
            eye(R, cx, cy, w, h, outer, 0.6 * s, F, tilt=-0.5 * s, liner=thick, wing=0, lashes=False)
            # tired, amused: a heavy upper lid over the top third of the eye
            lid = [(cx + outer * (t - 0.5) * w * 1.08, cy - h * 0.62 * math.sin(math.pi * t) ** 0.8) for t in np.linspace(0, 1, 9)]
            lid2 = [(x, y + h * (0.3 + 0.1 * math.sin(math.pi * i / 8))) for i, (x, y) in enumerate(lid)]
            poly_fill(R, lid + lid2[::-1], F["lid"], front="on")
            stroke(R, lid2, F["liner"], width=thick)
        # crow's feet, and the line under the eye
        ex = cx + outer * w * 0.6
        for dy in (-1.0, 0.8, 2.6):
            put(R, ex + outer * 1.0, cy + dy * s * 1.3, F["line"], front="on")
            put(R, ex + outer * 2.0, cy + dy * s * 1.7, F["line"], front="on")
        stroke(R, [(cx - w * 0.32, cy + h * 0.9), (cx + w * 0.32, cy + h * 0.9)], F["line"])
        # brows: dark with grey hairs; the far one shoots up on 'brow'
        up = kind == "brow" and side > 0
        lift = 7.0 if up else (0.6 if side > 0 else 0.0)
        arch = 3.4 if up else 1.6
        pts = [proj(R, H, (face_x((3 + 17 * t) * side, 10) + 1.5, 10.5 + lift + arch * math.sin(math.pi * min(1, t * 1.2)),
                           (3 + 17 * t) * side))[:2] for t in np.linspace(0, 1, 12)]
        brow(R, pts, (3.6 if side < 0 else 3.0) * s, F["brow"], F["brow_hi"])
    A.paint_nose(R, H, F, nose=1.12)
    smirk = {"smirk": 6.5, "idle": 1.2, "brow": 0.8}.get(kind, 0.5)
    opn = {"open": 7.5, "half": 3.2}.get(kind, 0.0)
    A.paint_lips(R, H, F, width=9.0, smirk=smirk, open_=opn, y=-25.0, up_h=0.8, lo_h=2.4)
    if kind == "smirk":  # the smirk creases the near cheek
        pts = [proj(R, H, (face_x(z, y) + 1.0, y, z))[:2] for z, y in ((-11, -12), (-13, -17), (-13, -22))]
        stroke(R, pts, F["fold"])
    # a forehead line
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
    sel = (a[..., 3] > 0) & rows[:, None]
    tint = np.array([25, 245, 255], np.float64)
    a[..., :3][sel] = np.clip(a[..., :3][sel] * 0.88 + tint * 0.12, 0, 255).astype(np.uint8)
    return Image.fromarray(a, "RGBA")


def finish(R, H, s, kind):
    C = copy_render(R)
    paint_face(C, H, s, kind)
    implant(C, H, s)
    C.outline()
    return hologram(C.to_image())


def make_legend_bust():
    R, B, H = render_model(192, 240, 1.0, (6, -6, 0), 40, 18)
    return finish(R, H, 1.0, "idle")


FRAMES = ("idle", "blink", "open", "half", "smirk", "brow")


def make_legend2():
    s = 0.75
    R, B, H = render_model(96, 96, s, (-3, 40 - 152 * s, 0), 52, 20)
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
