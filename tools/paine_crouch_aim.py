#!/usr/bin/env python3
"""
Paine's crouch shot follows the aim (Cyberpunk 2D77 v3.6).

Her crouch art (img/paine/paine3.png rows 27/28, the owner's "crouch shot")
holds the bow flat at her hips with the string on top: drawn like that, it
points at the floor whatever she aims at. Until the owner's crouch draw row
arrives (art/characters/paine/BRIEF.txt, BOW AIMS: actions.png row 0), this
tool builds her crouch aim rows from her own painted frames:

  - up and level: her standing aim at that angle (paine3.png aim rows: draw,
    full draw, release, recover) from the hips up, lowered DY px onto the
    legs of her crouch's enter frame (the superhero landing's squat): a
    squatting archer, the bow upright and drawn along the aim. Below the
    hips, what lies outside her standing legs (the bow's lower limb, the
    ponytail's tip) comes along with the torso
  - down: her standing down aim's draw and full draw as they are (already a
    low lunge); its release and recover (painted standing) on the squat too

Nothing is resampled or recoloured: every pixel is one of paine3.png's, on
its palette, so the two sheets match. Each facing is built from that
facing's own rows (the left rows aren't exact mirrors of the right ones).
No randomness: re-running writes a byte-identical PNG.

Usage:
    python3 tools/paine_crouch_aim.py                  # writes img/paine/paine3-crouch-aim.png,
                                                       # prints the anchors for js/database.js
    python3 tools/paine_crouch_aim.py --preview x.png  # also a 3x contact sheet

Sheet: img/paine/paine3-crouch-aim.png, 4 x 6 frames of 112x144 (draw, full
draw, release, recover), feet on row 137 like paine3.png. Rows 0-2 face
left, 3-5 right; in each, up, level, down (CHARACTERS.paine.art.crouch.aim).
"""

import argparse
import os

import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHEET = os.path.join(ROOT, "img/paine/paine3.png")
OUT = os.path.join(ROOT, "img/paine/paine3-crouch-aim.png")

FW, FH = 112, 144  # paine3.png's frames
COLS = 4  # draw, full draw, release, recover (the aim rows' cols 0-3)
# paine3.png rows (left, right): the crouch, and the standing aims used
CROUCH = (27, 28)  # col 0: the enter, her superhero landing's squat
AIMS = (  # the angle's name, its standing aim row (left, right), which cols go on the squat
    ("up", (9, 18), (0, 1, 2, 3)),  # (rows 6-9 / 15-18 all hold the up art)
    ("level", (10, 19), (0, 1, 2, 3)),
    ("down", (11, 20), (2, 3)),  # (rows 11-14 / 20-23 all hold the down art)
)
# The art's anchors for those rows (js/database.js art.aim tip / draw:
# the drawn arrow's tip at full draw / mid draw, from the feet, facing right)
TIP = {"up": (32.2, -101.5), "level": (43.7, -79.5), "down": (43.2, -23)}
DRAW = {"up": (26.8, -100.6), "level": (39.2, -75), "down": (36.7, -35.6)}

# The composite, in a right-facing frame's pixels
LEGS_TOP = 104  # the squat's legs: this row down (its torso and reaching arm are above)
CUT = 95  # the standing aim's torso: above this row (her hips)...
LEGS_X = (37, 77)  # ...and, down to CUT_LOW, anything outside her standing legs
CUT_LOW = 112
DY = 22  # how far the torso drops: a level crouch arrow 57.5 px up, under a
# Glitch Crawler's top (48) plus the arrow's reach (12)


def load():
    """paine3.png as palette indices, its palette's alpha per entry, the image."""
    im = Image.open(SHEET)
    if im.mode != "P":
        raise SystemExit(f"{SHEET} isn't a palette PNG")
    idx = np.array(im)
    t = im.info.get("transparency")
    alpha = np.full(256, 255, np.uint8)
    if isinstance(t, bytes):
        alpha[: len(t)] = np.frombuffer(t, np.uint8)
    elif isinstance(t, int):
        alpha[t] = 0
    return idx, alpha, im


def frame(idx, row, col, flip):
    f = idx[row * FH:(row + 1) * FH, col * FW:(col + 1) * FW]
    return f[:, ::-1] if flip else f


def composite(torso, legs, alpha, clear):
    """The standing aim's torso, lowered DY, over the squat's legs (indices)."""
    out = np.full((FH, FW), clear, np.uint8)
    out[LEGS_TOP:] = legs[LEGS_TOP:]
    ys, xs = np.mgrid[0:FH, 0:FW]
    keep = (ys < CUT) | (((xs < LEGS_X[0]) | (xs > LEGS_X[1])) & (ys < CUT_LOW))
    piece = np.where(keep, torso, clear)
    moved = np.full((FH, FW), clear, np.uint8)
    moved[DY:] = piece[:-DY]
    a_top = alpha[moved].astype(int)
    a_low = alpha[out].astype(int)
    # the torso's pixel wins where it's mostly solid or the legs' is fainter
    # (no blending: the colours stay paine3.png's own)
    take = (a_top >= 128) | (a_top > a_low)
    return np.where(take, moved, out)


def build():
    idx, alpha, im = load()
    clear = int(np.argmin(alpha))
    sheet = np.full((FH * 2 * len(AIMS), FW * COLS), clear, np.uint8)
    for side in (0, 1):  # left, right
        flip = side == 0  # (built facing right, then turned back)
        legs = frame(idx, CROUCH[side], 0, flip)
        for k, (name, rows, mix) in enumerate(AIMS):
            for c in range(COLS):
                aim = frame(idx, rows[side], c, flip)
                f = composite(aim, legs, alpha, clear) if c in mix else aim
                y = (side * len(AIMS) + k) * FH
                sheet[y:y + FH, c * FW:(c + 1) * FW] = f[:, ::-1] if flip else f
    return sheet, im


def anchors():
    """art.crouch.aim's tip and draw per angle (frames on the squat drop DY:
    full draw, col 1, and draw, col 0)."""
    tip, draw = [], []
    for name, _, mix in AIMS:
        dy = DY if 1 in mix else 0
        tip.append([TIP[name][0], round(TIP[name][1] + dy, 1)])
        draw.append([DRAW[name][0], round(DRAW[name][1] + (DY if 0 in mix else 0), 1)])
    return tip, draw


def save(sheet, im):
    out = Image.fromarray(sheet, "P")
    out.putpalette(im.getpalette())
    out.save(OUT, optimize=True, transparency=im.info["transparency"])


def preview(path, z=3):
    sheet = Image.open(OUT).convert("RGBA")
    out = Image.new("RGBA", (sheet.width * z, sheet.height * z), (34, 34, 54, 255))
    out.alpha_composite(sheet.resize((sheet.width * z, sheet.height * z), Image.NEAREST))
    d = ImageDraw.Draw(out)
    tip, _ = anchors()
    for r in range(sheet.height // FH):
        side, k = divmod(r, len(AIMS))
        d.text((4, r * FH * z + 4), f"{'LR'[side]} {AIMS[k][0]}", fill=(255, 255, 0, 255))
        d.line([(0, (r * FH + 137) * z), (out.width, (r * FH + 137) * z)], fill=(90, 200, 90, 255))
        for c in (1,):  # the full draw's arrow tip
            x = (c * FW + 56 + tip[k][0] * (1 if side else -1)) * z
            y = (r * FH + 137 + tip[k][1]) * z
            d.ellipse([x - 6, y - 6, x + 6, y + 6], outline=(0, 255, 120, 255), width=2)
    out.convert("RGB").save(path)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--preview", help="also write a 3x contact sheet here")
    args = ap.parse_args()
    sheet, im = build()
    save(sheet, im)
    print(f"wrote {os.path.relpath(OUT, ROOT)} ({sheet.shape[1]}x{sheet.shape[0]}, {os.path.getsize(OUT) // 1024} KB)")
    if args.preview:
        preview(args.preview)
    tip, draw = anchors()
    fmt = lambda pts: ", ".join(f"[{x}, {y}]" for x, y in pts)
    print("CHARACTERS.paine.art.crouch.aim in js/database.js:")
    print(f'        aim: {{ img: "paine3CrouchAim", rows: [0, {len(AIMS)}], n: {len(AIMS)}, from: -22.5, step: 22.5,')
    print(f"          tip: [{fmt(tip)}],")
    print(f"          draw: [{fmt(draw)}] }},")


if __name__ == "__main__":
    main()
