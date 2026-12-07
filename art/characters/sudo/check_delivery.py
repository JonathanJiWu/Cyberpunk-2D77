#!/usr/bin/env python3
"""check_delivery.py - checks SUDO's art delivery against this kit's numbers.

  python3 check_delivery.py                    checks source/ next to this file
  python3 check_delivery.py path/to/folder     checks the PNGs in that folder
  python3 check_delivery.py --preview DIR      also writes annotated previews

Needs Python 3 and Pillow (pip install Pillow). Prints one line per check:
PASS, WARN (look at it; explain it if it stays) or FAIL (fix it), then a
summary. Exit code 1 if anything FAILs. The numbers are BRIEF.txt's
sections 8, 10-12 and 15. What a script can't see (facing right, the
emitter's hands, the head in the HUD square, the look) is in
CHECKLIST.txt.
"""
import argparse
import os
import sys
from collections import deque

try:
    from PIL import Image, ImageDraw
except ImportError:
    sys.exit("check_delivery.py needs Pillow: pip install Pillow")

KEY = (255, 0, 255)          # the sheets' background, exactly
KEY_BG = 14                  # RGB distance under which a pixel is background
KEY_NEAR = 50                # a colour on him closer than this to the key gets holes or fringes
SHEET = (1200, 896)
PORTRAIT = (896, 1200)
ROW_H = 224
GROUND = [210 + ROW_H * r for r in range(4)]          # 210 434 658 882
WIN = (84, 208, 8)           # frame window: each side, above the line, below it
WIN_LAND = (60, 172, 8)      # the landing row's
IDLE_H, IDLE_TOL = 142, 3    # the standing idle, soles to crown
CROUCH_H = (105, 120)        # the crouch idle's crown above the line
CROUCH_MUZZLE = (15, 69)     # the crouch fire frame's emitter above the line (low: his hip carry)
FIRE_AHEAD = 15              # the standing fire frame's emitter ahead of the feet mark (10 game px)
SPECK = 0.02                 # a loose piece under 2% of the figure is a speck

# The layouts (BRIEF.txt sections 10-13). Each cell: (kind, label)
#   g = grounded, a = airborne (AIR), s = grounded strip cell (loose bits dropped),
#   r = REF (scale only), e = empty, o = optional (may stay empty)
SHEETS = {
    "movement.png": {"cols": 6, "rows": [
        [("g", "run 1"), ("g", "run 2"), ("g", "run 3"), ("g", "run 4"), ("g", "idle"), ("a", "jump")],
        [("g", "look up"), ("g", "run 2 (back)"), ("g", "run 3 (back)"), ("g", "run 4 (back)"), ("g", "idle (back)"), ("a", "jump (back)")],
        [("o", "run 1 (front)"), ("o", "run 2 (front)"), ("o", "run 3 (front)"), ("o", "run 4 (front)"), ("o", "idle (front)"), ("oa", "jump (front)")],
        [("a", "leap"), ("g", "impact"), ("g", "hold"), ("g", "rise"), ("e", ""), ("e", "")],
    ], "landing_row": 3},
    "combat.png": {"cols": 5, "rows": [
        [("s", "fire"), ("s", "recoil"), ("g", "pump"), ("g", "recover"), ("r", "REF idle")],
        [("e", "")] * 5, [("e", "")] * 5, [("e", "")] * 5,
    ]},
    "actions.png": {"cols": 6, "rows": [
        [("g", "crouch enter"), ("g", "crouch idle"), ("s", "crouch fire"), ("s", "crouch recoil"), ("g", "crouch pump"), ("g", "crouch recover")],
        [("g", "hurt: hit"), ("g", "hurt: knocked back"), ("g", "hurt: recover"), ("g", "hurt: kneel"), ("g", "hurt: stand"), ("e", "")],
        [("g", "victory: breathe"), ("g", "victory: glasses"), ("g", "victory: spin"), ("g", "victory: shoulder"), ("g", "victory: stand"), ("e", "")],
        [("g", "special: temple"), ("g", "special: hands up"), ("g", "special: typing"), ("g", "special: Enter"), ("g", "special: settle"), ("e", "")],
    ]},
}
AIM = {"cols": 4, "rows": [[("s", "fire"), ("s", "recoil"), ("g", "pump"), ("g", "recover")]] * 3
       + [[("a", "fire"), ("a", "recoil"), ("a", "pump"), ("a", "recover")]]}
PORTRAITS = ["portrait-default.png", "portrait-attack.png", "portrait-special.png", "portrait-hurt.png", "portrait-victory.png"]
REQUIRED = ["movement.png", "combat.png", "actions.png"] + PORTRAITS

results = []


def report(level, what, msg):
    results.append(level)
    print("%-4s  %-34s %s" % (level, what, msg))


def dist2(r, g, b):
    return (r - KEY[0]) ** 2 + (g - KEY[1]) ** 2 + (b - KEY[2]) ** 2


def load(path):
    im = Image.open(path)
    fmt, mode = im.format, im.mode
    return im.convert("RGBA"), fmt, mode


def figure_mask(im):
    """mask[i] = 1 where the pixel is him (not the key, not transparent); counts for the report."""
    w, h = im.size
    buf = im.tobytes()
    mask = bytearray(w * h)
    off_key = 0
    near = []
    for i in range(w * h):
        r, g, b, a = buf[4 * i], buf[4 * i + 1], buf[4 * i + 2], buf[4 * i + 3]
        if a < 128:
            continue
        d = dist2(r, g, b)
        if d < KEY_BG * KEY_BG:
            if d:
                off_key += 1
            continue
        mask[i] = 1
        if d < KEY_NEAR * KEY_NEAR:
            near.append(i)
    # near-key colours more than 2 px from the background are on him, not soft edges
    deep = 0
    for i in near:
        x, y = i % w, i // w
        edge = False
        for yy in range(max(0, y - 2), min(h, y + 3)):
            row = yy * w
            for xx in range(max(0, x - 2), min(w, x + 3)):
                if not mask[row + xx]:
                    edge = True
                    break
            if edge:
                break
        if not edge:
            deep += 1
    return mask, off_key, deep


def components(mask, w, x0, y0, x1, y1):
    """8-connected pieces of the mask inside the box: lists of (x, y)."""
    seen = set()
    out = []
    for y in range(y0, y1):
        for x in range(x0, x1):
            i = y * w + x
            if not mask[i] or i in seen:
                continue
            seen.add(i)
            q = deque([(x, y)])
            piece = []
            while q:
                cx, cy = q.popleft()
                piece.append((cx, cy))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        nx, ny = cx + dx, cy + dy
                        if x0 <= nx < x1 and y0 <= ny < y1:
                            j = ny * w + nx
                            if mask[j] and j not in seen:
                                seen.add(j)
                                q.append((nx, ny))
            out.append(piece)
    out.sort(key=len, reverse=True)
    return out


def bbox(points):
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    return min(xs), min(ys), max(xs), max(ys)


def bright_green(im, points):
    """His neon: the emitter's lens, charge bars, LEDs (#5aff7a, hot cores near white)."""
    px = im.load()
    out = []
    for x, y in points:
        r, g, b, _ = px[x, y]
        if g >= 200 and g - r >= 25 and g - b >= 15:
            out.append((x, y))
    return out


def emitter(im, points):
    """The emitter's centre: the largest cluster of bright green (the emitter's
    lens is his biggest green shape; the pack's bars, the antenna tip and the
    LEDs are small). None when there is no cluster of 40 px or more."""
    green = set(bright_green(im, points))
    if not green:
        return None
    clusters = []
    while green:
        seed = green.pop()
        q = deque([seed])
        cl = [seed]
        while q:
            cx, cy = q.popleft()
            for dy in (-2, -1, 0, 1, 2):
                for dx in (-2, -1, 0, 1, 2):
                    n = (cx + dx, cy + dy)
                    if n in green:
                        green.discard(n)
                        cl.append(n)
                        q.append(n)
        if len(cl) >= 40:
            clusters.append(cl)
    if not clusters:
        return None
    best = max(clusters, key=len)
    return sum(p[0] for p in best) / len(best), sum(p[1] for p in best) / len(best)


def check_sheet(path, name, layout, preview):
    im, fmt, mode = load(path)
    what = name
    if fmt != "PNG":
        report("FAIL" if fmt == "JPEG" else "WARN", what, "is %s, not PNG%s" % (fmt, " (JPEG smears the key into the outline)" if fmt == "JPEG" else ""))
    if mode not in ("RGB", "RGBA", "P", "L", "LA"):
        report("WARN", what, "mode %s: save as 8-bit RGB or RGBA" % mode)
    if im.size != SHEET:
        if im.width * 3 == im.height * 4 and im.width > SHEET[0]:
            report("WARN", what, "%dx%d: the same 4:3 shape, scaled down to 1200x896 on import (save 1200x896)" % im.size)
            im = im.resize(SHEET, Image.LANCZOS)
        else:
            report("FAIL", what, "%dx%d: must be 1200x896" % im.size)
            return
    else:
        report("PASS", what, "1200x896, %s" % fmt)
    w, h = im.size
    mask, off_key, deep = figure_mask(im)
    if off_key > 200:
        report("WARN", what, "%d background pixels are near #ff00ff but not exact (noise, a gradient or compression?)" % off_key)
    else:
        report("PASS", what, "background: flat #ff00ff (or transparent)")
    if deep > 30:
        report("WARN", what, "%d pixels on him are within distance 50 of #ff00ff (pink or purple tints, magenta spill on gloss?)" % deep)
    cols = layout["cols"]
    cw = SHEET[0] // cols
    draw = None
    if preview is not None:
        canvas = im.copy()
        draw = ImageDraw.Draw(canvas)
    heights = {}
    idle_h = None
    start = len(results)
    poses = 0
    for r, row in enumerate(layout["rows"]):
        line = GROUND[r]
        side, above, below = WIN_LAND if layout.get("landing_row") == r else WIN
        for c, (kind, label) in enumerate(row):
            cell = "%s %d,%d %s" % (name.replace(".png", ""), r, c, label)
            x0, y0, x1, y1 = c * cw, r * ROW_H, (c + 1) * cw, (r + 1) * ROW_H
            mark = x0 + cw // 2
            wx0, wy0, wx1, wy1 = mark - side, line - above, mark + side, line + below
            if draw:
                draw.rectangle((wx0, wy0, wx1, wy1), outline=(255, 230, 0))
                draw.line((x0, line, x1 - 1, line), fill=(0, 255, 255))
            pieces = components(mask, w, x0, y0, x1, y1)
            total = sum(len(p) for p in pieces)
            if kind == "e" or (kind in ("o", "oa") and total < 20):
                if total > 20:
                    report("FAIL", cell or "%s %d,%d" % (name, r, c), "should be empty (the key only): %d pixels painted" % total)
                elif kind in ("o", "oa"):
                    report("PASS", cell, "empty (allowed: the front 3/4 row isn't shown in play yet)")
                continue
            if not pieces or total < 200:
                report("FAIL", cell, "is empty: the pose is missing")
                continue
            poses += 1
            main = pieces[0]
            keep = [p for p in pieces if len(p) >= SPECK * len(main)]
            loose = [p for p in pieces if len(p) < SPECK * len(main)]
            body = [pt for p in keep for pt in p]
            bx0, by0, bx1, by1 = bbox(body)
            if draw:
                draw.rectangle((bx0, by0, bx1, by1), outline=(0, 255, 120))
            # loose bits: dropped in strip cells; elsewhere a speck that may be kept or lost
            loose_px = sum(len(p) for p in loose)
            if loose_px > 40 and kind != "s":
                report("WARN", cell, "%d px in loose bits not touching him (painted effects? they may be dropped)" % loose_px)
            elif loose_px > 40:
                report("PASS", cell, "loose bits (%d px) will be dropped (strip cell): paint none" % loose_px)
            # nothing on the cell lines
            touch = any(bx <= x0 + 1 or bx >= x1 - 2 or by <= y0 + 1 or by >= y1 - 2 for bx, by in ((bx0, by0), (bx1, by1)))
            if touch:
                report("FAIL", cell, "touches the cell line: keep 16 px clear of the cell's sides")
            # inside the frame window
            out = []
            if bx0 < wx0:
                out.append("left by %d" % (wx0 - bx0))
            if bx1 > wx1:
                out.append("right by %d" % (bx1 - wx1))
            if by0 < wy0:
                out.append("top by %d" % (wy0 - by0))
            if by1 > wy1:
                out.append("bottom by %d" % (by1 - wy1))
            if out:
                report("FAIL", cell, "outside the dashed frame window (%s px): re-pose it, never shrink it" % ", ".join(out))
            # feet on the line (grounded) or lifted (airborne)
            if kind in ("g", "s", "r"):
                off = by1 - line
                if abs(off) <= 1:
                    pass
                elif abs(off) <= 4:
                    report("WARN", cell, "soles %d px %s the ground line (put them on it)" % (abs(off), "below" if off > 0 else "above"))
                else:
                    report("FAIL", cell, "soles %d px %s the ground line y %d (grounded poses stand on it)" % (abs(off), "below" if off > 0 else "above", line))
            elif kind in ("a", "oa"):
                if line - by1 < 6:
                    report("WARN", cell, "airborne pose drawn on the line: draw it lifted (a jump's soles ~30 px up)")
            heights[(r, c)] = by1 - by0 + 1
            if name == "movement.png" and (r, c) == (0, 4):
                idle_h = by1 - by0 + 1
                if abs(idle_h - IDLE_H) <= IDLE_TOL:
                    report("PASS", cell, "idle %d px tall (142 +-3: 95 game px)" % idle_h)
                elif abs(idle_h - IDLE_H) <= 8:
                    report("WARN", cell, "idle %d px tall: aim for 142 (the height bar)" % idle_h)
                else:
                    report("FAIL", cell, "idle %d px tall: must be 142 (the height bar); it sets the scale of every pose" % idle_h)
            if name == "actions.png" and r == 0:
                crown = line - by0
                if c == 1:
                    if CROUCH_H[0] <= crown <= CROUCH_H[1]:
                        report("PASS", cell, "crouch crown %d px above the line (105-120)" % crown)
                    else:
                        report("FAIL", cell, "crouch crown %d px above the line: must be 105-120 (about 2/3 of the idle's 142)" % crown)
                elif c == 0:
                    if not (CROUCH_H[1] - 5 <= crown <= IDLE_H - 5):
                        report("WARN", cell, "crouch enter %d px tall: halfway between the idle (142) and the crouch (105-120)" % crown)
                elif crown > 126:
                    report("WARN", cell, "%d px above the line: is this still a crouch? (105-120; a raised muzzle may reach higher)" % crown)
                if c == 2:
                    e = emitter(im, body)
                    if e is None:
                        report("WARN", cell, "couldn't find the emitter's green lens: check by eye that it sits 15-69 px above the line")
                    else:
                        up = line - e[1]
                        lvl = "PASS" if CROUCH_MUZZLE[0] <= up <= CROUCH_MUZZLE[1] else "WARN"
                        report(lvl, cell, "emitter %.0f px above the line (15-69: clear of the street, and a level shot hits the smallest enemy)" % up)
            if name == "combat.png" and (r, c) == (0, 0):
                e = emitter(im, body)
                if e is None:
                    report("WARN", cell, "couldn't find the emitter's green lens: check by eye that it is white-hot and ahead of him")
                else:
                    ahead = e[0] - mark
                    lvl = "PASS" if ahead > FIRE_AHEAD else "FAIL"
                    report(lvl, cell, "emitter %.0f px ahead of the feet mark (must be > 15: the blast leaves from it; measured on the largest bright-green shape)" % ahead)
    # size pops: the standing run and idle frames against the idle (G: within ~5%)
    if name == "movement.png" and idle_h:
        for (r, c), hh in sorted(heights.items()):
            if r in (0, 1) and c <= 4 and (r, c) not in ((0, 4), (1, 0)) and abs(hh - idle_h) > 0.06 * idle_h:
                report("WARN", "movement %d,%d" % (r, c), "%d px tall against the idle's %d: a size pop? (one scale; G: within ~5%%)" % (hh, idle_h))
    mine = results[start:]
    if "FAIL" not in mine and "WARN" not in mine:
        report("PASS", what, "%d poses: inside their windows, clear of the cell lines, soles on the line, jumps lifted" % poses)
    if preview is not None:
        os.makedirs(preview, exist_ok=True)
        canvas.save(os.path.join(preview, "preview-" + name))
    return heights


def check_portrait(path, name):
    im = Image.open(path)
    fmt = im.format
    has_alpha = im.mode in ("RGBA", "LA", "PA") or (im.mode == "P" and "transparency" in im.info)
    rgba = im.convert("RGBA")
    if fmt != "PNG":
        report("WARN", name, "is %s: deliver PNG under this exact name" % fmt)
    if rgba.size == PORTRAIT:
        report("PASS", name, "896x1200")
    elif rgba.width * 4 == rgba.height * 3 and rgba.width > PORTRAIT[0]:
        report("WARN", name, "%dx%d: the same 3:4 shape, scaled to 896x1200 on import (save 896x1200 so the HUD square holds)" % rgba.size)
        rgba = rgba.resize(PORTRAIT, Image.LANCZOS)
    else:
        report("FAIL", name, "%dx%d: must be 896x1200 (3:4)" % rgba.size)
        return
    buf = rgba.tobytes()
    n = len(buf) // 4
    if has_alpha and min(buf[3::4]) < 255:
        report("FAIL", name, "has transparent pixels: portraits are opaque paintings with their own background")
    keyish = sum(1 for i in range(0, len(buf), 4) if dist2(buf[i], buf[i + 1], buf[i + 2]) < KEY_NEAR * KEY_NEAR)
    if keyish > 0.05 * n:
        report("WARN", name, "%.0f%% of it is near #ff00ff: portraits have a painted street, not the key" % (100.0 * keyish / n))
    # the head in the HUD square and the crops can't be checked by script: CHECKLIST.txt


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser(description="Check SUDO's art delivery against the kit's numbers.")
    ap.add_argument("folder", nargs="?", default=os.path.join(here, "source"), help="the folder with the PNGs (default: source/ next to this script)")
    ap.add_argument("--preview", default=None, help="write annotated sheet previews into this folder (windows yellow, ground lines cyan, his box green)")
    args = ap.parse_args()
    folder = args.folder
    if not os.path.isdir(folder):
        sys.exit("no such folder: " + folder)
    print("SUDO art delivery check: %s\n" % folder)
    present = set(os.listdir(folder))
    lower = {n.lower(): n for n in present}
    for n in REQUIRED:
        if n not in present:
            hint = " (found %s: rename it exactly)" % lower[n.lower()] if n.lower() in lower else ""
            report("FAIL", n, "missing%s" % hint)
    extra = sorted(n for n in present if n.lower().endswith((".png", ".jpg", ".jpeg", ".webp")) and n not in REQUIRED + ["aim.png"])
    for n in extra:
        report("WARN", n, "not a file the game reads (the 8 names are in README.txt; extras go in source/extras/)")
    for n, layout in SHEETS.items():
        if n in present:
            check_sheet(os.path.join(folder, n), n, layout, args.preview)
    if "aim.png" in present:
        report("WARN", "aim.png", "not wanted now (the owner's decision); checked anyway")
        check_sheet(os.path.join(folder, "aim.png"), "aim.png", AIM, args.preview)
    for n in PORTRAITS:
        if n in present:
            check_portrait(os.path.join(folder, n), n)
    fails, warns = results.count("FAIL"), results.count("WARN")
    print("\n%d FAIL, %d WARN, %d PASS." % (fails, warns, results.count("PASS")))
    print("Then the checks a script can't make: CHECKLIST.txt (facing right, his hands on the emitter,")
    print("the head in the HUD square, one look in every image, nothing painted that the game draws).")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
