# FLYER — Complete Playable Cast Art Kit (v3.4.0)

Full 9-file source delivery plus pre-cut derived game assets, transparent RGBA sheets, 52 sliced standalone frames, and native high-resolution lossless PNG masters.

## Quick Import

Copy `art/characters/flyer/source/` directly into your repository and run:

```bash
npm run art:check -- art/characters/flyer
npm run art -- art/characters/flyer --out /tmp/try --debug /tmp/try-debug
```

## Folder Layout

- `art/characters/flyer/source/` — **All 9 exact importer-ready files** (8-bit sRGB PNG):
  - `portrait-default.png` (`896x1200`) — Confident grin, rooftop landing pad
  - `portrait-attack.png` (`896x1200`) — Calling out and pointing right; both quad-rotor drones face and fire right
  - `portrait-special.png` (`896x1200`) — Shock Stomp, teeth bared, roaring triple underside VTOL thrusters
  - `portrait-hurt.png` (`896x1200`) — Defiant forced grin, cracked windscreen, sparking turbine, smoking red-eye drone (PG)
  - `portrait-victory.png` (`896x1200`) — Big open grin, raised fist pump, undamaged craft & escort drones
  - `movement.png` (`1200x896`, `6x4`, `200x224` cells, flat `#00b140`) — 22 frames: side, back, front 3/4, landing + 2 empty
  - `combat.png` (`1200x896`, `5x4`, `240x224` cells, flat `#00b140`) — 9 frames: Row 0 Command (5), Row 1 Shock Stomp (4 + 1 empty), Rows 2–3 empty
  - `actions.png` (`1200x896`, `6x4`, `200x224` cells, flat `#00b140`) — 16 frames: Row 0 Crouch (6), Row 1 Hurt (5 + 1 empty), Row 2 Victory (5 + 1 empty), Row 3 empty
  - `drones.png` (`1200x896`, `3x2`, `400x448` cells, flat `#00b140`) — 5 Hornet Drone frames (hover, blink, firing, damaged, docked) + 1 empty; checkerboard normalized to `#00b140`, hover muzzle unlit, belly aligned to `y = 269` (60% down cell)
- `art/characters/flyer/spec.json` — Full grid, palette, timing, measured face box, and design metadata.
- `game_ready_derived/` — Ready-to-drop `bust-flyer.webp` (`576x720`), `flyer-portraits.png` (`320x64` strip + amber-framed variant), `flyer-victory.webp` (`448x600`), and individual `64x64` HUD icons.
- `sprites_transparent_rgba/` — Aligned `1200x896` RGBA transparent PNG versions of all 4 sprite sheets.
- `sprites_individual_frames/` — All 52 standalone high-res transparent RGBA frames (`movement/`, `combat/`, `actions/`, `drones/`).
- `highres_masters/` — Full native `1752x2336` portraits (including alternate left-arm pointing `portrait-attack-alt-left-arm.png`), `2336x1752` flat `#00b140` & RGBA sprite sheets, full-cell `1200x896` drones sheet (`~356px` wide), and the `2048x2048` standalone hero + drone sample.

## Technical Notes for `tools/art_import.cjs`

1. **Portrait Face Box:** Because all 5 portraits frame Flyer seated full-body inside her open-sided hover-skiff (showing her hinged leg braces, pedal-less footrests, and triple underside VTOL thrusters), her face is locked across all 5 files at **`(458, 357)`** (`896x1200` scale) within ±2 px. Pre-cut `64x64` HUD crops centered at `(458, 308)` with a `305x305` square capture her full mechanical helmet brow optic through chin-guard cage cleanly.
2. **Landing Row Width:** Because the redesigned wedge hover-skiff is slightly longer nose-to-booster than a compact tub, uniform `138 px` standing height yields `~156 px` width in `movement.png` Row 3 (well inside the `200x224` cell with `>16 px` horizontal margins). Widen the landing row crop window from `120x180` to `168x180` if needed during import.
3. **Chroma-Key Purity:** Every background pixel on all four `source/` sprite sheets is exact flat `#00b140` (`rgb(0, 177, 64)`) with zero compression artifacts.
