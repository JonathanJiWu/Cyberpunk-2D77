#!/usr/bin/env python3
"""
v3.4 props for Cyberpunk 2D77:

  drones3.png       160x24  FLYER's Hornet Drones (v3.5.3: no longer written
                            into img/: img/drones3.png is her painted
                            drones, art/characters/flyer; --only drones
                            --preview DIR still draws these): one row of 32x24 frames,
                            facing right (flip for left): 0-1 hover (the eye
                            blinks, the rotors flicker), 2 firing (a muzzle
                            flash on the stinger), 3 damaged (sparks, smoke,
                            the eye flickers red), 4 docked (rotors stopped,
                            a charging light). The body's centre is the
                            frame's centre (16, 12).
  weapon-crate.png  192x48  the rare WEAPON CRATE pickup: 4 frames of 48x48,
                            an idle glow loop (the emblem pulses, a glint
                            sweeps the lid). It stands on the frame's bottom
                            row (y = 45 is the street).

The drones are tiny 3D models rendered with tools/art_ics.py's pipeline
(ray-marched shapes, cel shading with the top-left key and the amber rim,
majority-vote pixel reduction, a 1px outline), so they share Flyer's
materials and light. The crate is placed pixel art with tools/make_sprites.py's
palette and tools/art_cards.py's helpers, like the other pickups: a black and
gold hazard case, unmistakable next to the cyan breakable crates.

No randomness: re-running writes byte-identical PNGs. Needs numpy + Pillow.

Usage:
    python3 tools/art_props.py                  # writes the crate into img/
    python3 tools/art_props.py --only drones    # the old drones (previews only)
    python3 tools/art_props.py --preview DIR    # also 6x previews
"""
import argparse
import math
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import art_ics as A  # noqa: E402
from art_cards import box, disc, glow, over, poly_line, ring  # noqa: E402
from make_sprites import IMG_DIR, Grid  # noqa: E402

# ============================================================== drones =====
DW, DH = 32, 24
DRONE_FRAMES = 5
BLUR = A.Mat(["#eef1f8"], kind="flat", lineable=False, outline="#262a34")  # spinning rotors
BLUR2 = A.Mat(["#b4bacb"], kind="flat", lineable=False, outline="#262a34")
EYE_RED = A.Mat(["#ff5a2e"], kind="flat", lineable=False, outline="#3a0a02")


def drone_frame(k):
    """One Hornet Drone frame: a gunmetal thorax, an amber abdomen banded in
    black (the hornet), a sensor head with an amber eye, a stinger gun under
    the nose and two ducted rotors on short arms."""
    M = A.MAT
    hl, dk, pt, gl, hot = M["f_hull"], M["f_dark"], M["f_paint"], M["f_glow"], M["f_glowhot"]
    tilt = (0.0, 0.0, 5.0, -16.0, 0.0)[k]
    F = A.Frame(A.VIEWS["right"] @ A.rot_z(A.D(tilt)), (0.0, (0.0, 0.5, 0.0, -0.5, -1.0)[k], 0.0))
    m = A.Model()

    def body_paint(P, n, mats):
        Q = (P - F.T) @ F.R
        out = mats.copy()
        band = (Q[:, 0] < -2.4) & (np.mod(Q[:, 0] + 40.0, 3.0) < 1.3)
        out[(mats == pt.id) & band] = dk.id
        return out

    body = m.part(1, paint=body_paint)
    body.ell(F, (1.4, 0.4, 0.0), (5.0, 3.4, 3.4), hl)  # thorax
    body.ell(F, (-5.3, -0.5, 0.0), (4.6, 2.9, 2.9), pt, k=1.2)  # the abdomen
    body.cone(F, (-9.3, -0.9, 0.0), (-11.6, -1.5, 0.0), 1.0, 0.3, dk)  # the tail's tip
    head = m.part(2)
    head.ell(F, (6.3, 0.8, 0.0), (2.6, 2.4, 2.5), dk)
    eye = m.part(3)
    eye_m = {1: dk, 2: hot, 3: EYE_RED, 4: A.far(gl)}.get(k, gl)
    eye.ell(F, (8.3, 1.0, 0.0), (0.9, 1.4, 1.6), eye_m)
    gun = m.part(4)
    gun.cone(F, (6.0, -1.8, 0.0), (12.4, -2.3, 0.0), 0.95, 0.7, dk)
    gun.ell(F, (12.5, -2.3, 0.0), (0.5, 0.9, 0.9), A.MAT["c_chrome"])
    for zs, g in ((1, 5), (-1, 7)):
        arm = m.part(g)
        arm.cone(F, (1.0, 2.0, 2.2 * zs), (0.6, 3.6, 4.6 * zs), 0.7, 0.6, hl)
        duct = m.part(g + 1)
        duct.ell(F, (0.6, 4.0, 5.0 * zs), (3.9, 0.95, 3.9), dk if k == 4 else hl)
        if k != 4:  # the rotor's blur: a pale disc that flickers between frames
            duct.ell(F, (0.6, 4.7, 5.0 * zs), (3.9, 0.45, 3.9), BLUR if (k + (zs > 0)) % 2 else BLUR2)
    R = A.Render(DW, DH, 4, DW / 2, DH / 2)
    R.render(m)
    R.shade(ao_radius=8, smooth=1)
    R.reduce()
    R.cleanup()
    R.inner_lines(dz=1.5)
    px = lambda p: (F.p(p)[0] + DW / 2, DH / 2 - F.p(p)[1])
    if k == 1:  # the blink: a tail light instead of the eye
        x, y = px((-11.4, -1.2, 0.0))
        A.put(R, x, y, A.pal("#ffb02e"))
    R.outline()
    if k == 2:  # the stinger fires: a white-hot star at the muzzle
        x, y = px((13.4, -2.4, 0.0))
        for dx, dy, c in ((0, 0, "#ffffff"), (1, 0, "#fff0c8"), (2, 0, "#ffb02e"), (3, 0, "#ff7a1a"), (-1, 0, "#fff0c8"),
                          (0, -1, "#fff0c8"), (0, 1, "#fff0c8"), (0, -2, "#ffb02e"), (0, 2, "#ffb02e"),
                          (1, -1, "#ff7a1a"), (1, 1, "#ff7a1a")):
            A.put(R, x + dx, y + dy, A.pal(c))
    if k == 3:  # damaged: sparks off the hull, a puff of smoke
        for (dx, dy, c) in ((4, -6, "#ffffff"), (5, -7, "#ffe0a0"), (-3, -5, "#ffb02e"), (8, 4, "#ffffff"), (9, 5, "#ffb02e"),
                            (-8, 3, "#ffe0a0")):
            A.put(R, DW / 2 + dx, DH / 2 + dy, A.pal(c))
        for (dx, dy, c) in ((-4, -8, "#5a5668"), (-3, -8, "#6e6a7e"), (-4, -9, "#6e6a7e"), (-5, -9, "#4a4658"), (-3, -9, "#4a4658"),
                            (-2, -10, "#5a5668"), (-4, -10, "#3e3a4a")):
            A.put(R, DW / 2 + dx, DH / 2 + dy, A.pal(c))
    if k == 4:  # docked: a charging pip on the back
        x, y = px((0.6, 3.8, 0.0))
        A.put(R, x, y - 1, A.pal("#ffb02e"))
    return R.to_image()


def make_drones():
    sheet = Image.new("RGBA", (DW * DRONE_FRAMES, DH), (0, 0, 0, 0))
    for k in range(DRONE_FRAMES):
        sheet.alpha_composite(drone_frame(k), (k * DW, 0))
    return {"drones3.png": sheet}


# ======================================================== weapon crate =====
CW_, CH_ = 48, 48
CRATE_FRAMES = 4


def crate_frame(k):
    """The WEAPON CRATE: a black hard case with gold corner guards, hazard
    stripes, a lid seam, latches and a glowing double-chevron emblem; a gold
    halo pulses round it (frames 0-3 loop) and a glint sweeps the lid."""
    g = Grid(CW_, CH_)
    x0, y0, x1, y1 = 7, 15, 40, 44  # the case
    box(g, x0, y0, x1, y1, "1", light="2", dark="P")
    box(g, x0, y0, x1, y0 + 8, "2", light="3", dark="1")  # the lid
    g.hline(x0, x1, y0 + 9, "K")  # the seam
    # hazard stripes along the bottom band
    for x in range(x0 + 1, x1):
        for y in range(y1 - 5, y1):
            g.set(x, y, "Y" if ((x + y) // 3) % 2 == 0 else "K")
    g.hline(x0 + 1, x1 - 1, y1 - 6, "1")
    # gold corner guards
    for (cx, cy, sx, sy) in ((x0, y0, 1, 1), (x1, y0, -1, 1), (x0, y1, 1, -1), (x1, y1, -1, -1)):
        for i in range(5):
            g.set(cx + sx * i, cy, "au2" if i < 4 else "au1")
            g.set(cx, cy + sy * i, "au2" if i < 4 else "au1")
        g.set(cx + sx, cy + sy, "au1")
        g.set(cx, cy, "au3")
    # latches on the seam
    for lx in (x0 + 7, x1 - 8):
        g.rect(lx, y0 + 8, lx + 2, y0 + 11, "3")
        g.set(lx + 1, y0 + 10, "5")
    # the emblem: a dark badge with a glowing double chevron (an upgrade)
    cx, cy = (x0 + x1) // 2, y0 + 16
    g.fill(disc(cx + 0.5, cy + 0.5, 7.2), "K")
    g.fill(ring(cx + 0.5, cy + 0.5, 7.2, w=1.0), "au1")
    hot = ("Y", "y", "W", "y")[k]
    for i, dy in enumerate((-3, 1)):
        pts = poly_line([(cx - 4, cy + dy + 3), (cx + 0.5, cy + dy - 1.5), (cx + 5, cy + dy + 3)], 0.7)
        g.fill(pts, hot if i == 0 else "Y")
    # handle on the lid
    g.hline(cx - 4, cx + 5, y0 - 2, "3")
    g.vline(cx - 4, y0 - 2, y0 - 1, "3")
    g.vline(cx + 5, y0 - 2, y0 - 1, "3")
    g.hline(cx - 3, cx + 4, y0 - 2, "4")
    # the glint sweeping across the lid (a diagonal of light)
    sx = x0 + 3 + k * 9
    for i in range(6):
        for w in (0, 1):
            x, y = sx + i + w, y0 + 7 - i
            if x0 < x < x1 and y0 < y < y0 + 9:
                g.set(x, y, "4" if w else "5")
    g.outline()
    # the halo: gold, pulsing (a bigger glow on frames 1-2)
    r = (1.6, 2.6, 3.4, 2.6)[k]
    glow(g, {"K"}, [(r * 0.55, "~y"), (r, "~Y")])
    # sparkles drifting up
    for (sx_, sy_, kk) in ((4, 10, 0), (43, 8, 1), (40, 4, 2), (6, 3, 3)):
        y = sy_ - (k - kk) % 4
        if 0 <= y < CH_:
            over(g, {(sx_, y)}, "y")
            over(g, {(sx_ - 1, y), (sx_ + 1, y), (sx_, y - 1), (sx_, y + 1)}, "~Y")
    return g.image()


def make_crate():
    sheet = Image.new("RGBA", (CW_ * CRATE_FRAMES, CH_), (0, 0, 0, 0))
    for k in range(CRATE_FRAMES):
        sheet.alpha_composite(crate_frame(k), (k * CW_, 0))
    return {"weapon-crate.png": sheet}


# v3.5.3: files that are the owner's painted art now (tools/art_import.cjs)
PAINTED = {"drones3.png"}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    ap.add_argument("--only", default="crate", help="comma list: drones,crate (drones: previews only, img/drones3.png is painted art)")
    ap.add_argument("--preview", default=None, help="also write 6x previews into this folder")
    args = ap.parse_args()
    only = set(args.only.split(","))
    out = {}
    if "drones" in only:
        out.update(make_drones())
    if "crate" in only:
        out.update(make_crate())
    for fn, im in out.items():
        if fn in PAINTED:
            print("img/%s is Flyer's painted art (art/characters/flyer): not overwritten" % fn)
        else:
            im.save(os.path.join(IMG_DIR, fn), optimize=True)
            print("wrote img/%s %dx%d" % (fn, im.width, im.height))
        if args.preview:
            os.makedirs(args.preview, exist_ok=True)
            bg = Image.new("RGBA", im.size, (30, 18, 48, 255))
            bg.alpha_composite(im)
            bg.resize((im.width * 6, im.height * 6), Image.NEAREST).save(os.path.join(args.preview, fn))


if __name__ == "__main__":
    main()
