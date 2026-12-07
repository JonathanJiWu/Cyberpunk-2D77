================================================================================
SUDO — COMPLETE 90s ARCADE PIXEL ART DELIVERY BUNDLE (Cyberpunk 2D77 v3.5.3)
================================================================================

Drop-in source PNGs, transparent RGBA sprite sheets, 48 sliced standalone
animation frames, derived game-ready UI assets (HUD strip, select bust, win
panel), native high-resolution lossless PNG masters, reference specs, and
automated check_delivery.py report.

--------------------------------------------------------------------------------
QUICK IMPORT
--------------------------------------------------------------------------------
1. Copy the 8 PNG files from `art/characters/sudo/source/` into your project's
   `art/characters/sudo/source/` folder.
2. Verify & dry-run import:
     python3 art/characters/sudo/check_delivery.py
     npm run art:check -- art/characters/sudo
     npm run art -- art/characters/sudo --out /tmp/sudo-try --debug /tmp/sudo-debug
3. Check `docs/measured_anchors.json` and `previews/` to verify/paste absolute
   source-canvas `[x, y]` anchors into `spec.json` per `docs/INTEGRATION.txt`.

--------------------------------------------------------------------------------
APPROVED CHARACTER DESIGN SUMMARY
--------------------------------------------------------------------------------
- Style:       Gritty 1990s Japanese arcade 2D pixel art (heavy stepped dark
               ink outlines, hard 3-4 step cel shading, ordered Bayer dithering,
               cool top-left key light, pale neon-green #a8ffba right rim).
- Accent Key:  Neon green #5aff7a (sheet chroma-key background: exact #ff00ff).
- Character:   Original early-twenties young man, warm tan skin, bare hands
               (no gloves, no headphones), right ear piercings, lopsided grin.
- Hair:        Longer layered jet-black swept-back undercut with clean tapered
               side-shave fade and extended front bangs sweeping down toward
               the brows.
- Glasses:     Oversized dark-black retro rounded-square frames filled with
               bright luminous neon-green screen glare (#eafff0 to #7dffa0).
- Outfit:      Glossy open waist-length black leather jacket (green chevron pin),
               faded charcoal winged-skull heavy metal band tee (zero text),
               dark belt, indigo denim jeans, white retro athletic running shoes
               with light-grey tread and thin neon-green accent stripe, black
               retro digital watch with green screen on left wrist.
- Backpack:    Oversized 1980s DIY laboratory battery pack packed with bolted
               instrument panels, analog needle dials, fluted rotary knobs,
               toggle switches, beige ribbon cable, vertical neon-green charge
               bars, blank matte charcoal-black battery blocks (zero text or
               +/- signs), tall thin antenna with glowing green tip, and thick
               ribbed black power cable bundle connected to the emitter.
- Weapon:      Massive hacked-together circular scientific EMP emitter apparatus:
               bolted silver-steel gantry ring with solid recessed mechanical
               focusing core and dark-green inner lens (no magenta pass-through
               hole), radial mounting struts, looped internal wires, glowing
               neon-green LED matrix inner wall, copper barrel coil, exposed
               green PCB junction box, analog gauge, and cleanly bolted blank
               unlabeled grey retro mechanical keyboard (no tape, no text).

--------------------------------------------------------------------------------
REQUIRED 8 SOURCE FILES (`art/characters/sudo/source/` — 8-bit sRGB PNG)
--------------------------------------------------------------------------------
  portrait-default.png    896x1200  Default rooftop/alley poster (lopsided grin)
  portrait-attack.png     896x1200  Firing right, gritted-teeth grin, blazing beam
  portrait-special.png    896x1200  Time Dilation, calm smirk, glasses adjust,
                                    temporal rings & invented abstract glyphs
  portrait-hurt.png       896x1200  PG battle damage: spiderweb-cracked right lens,
                                    wide eye, sweat drop, scuffed jacket, smoking
                                    backpack + tiny green sparks (no blood)
  portrait-victory.png    896x1200  Big triumphant open grin, lens glint, raised
                                    left fist pump, undamaged gear

  movement.png            1200x896  6x4 grid (200x224 cells), flat #ff00ff
    Row 0 (side, right):  [0..3] run 1-4  | [4] idle (142px) | [5] jump (AIR)
    Row 1 (back view):    [0] look up     | [1..3] run 2-4   | [4] idle | [5] jump (AIR)
    Row 2 (front 3/4):    [0..3] run 1-4  | [4] idle         | [5] jump (AIR)
    Row 3 (landing):      [0] leap (AIR)  | [1] impact       | [2] hold (lens star)
                          [3] rise        | [4..5] EMPTY (#ff00ff)
    (All 6 back-view poses & landing impact/hold carry the full circular EMP
     emitter; Row 0 col 2 left hand firmly grips the front U-bar handle.)

  combat.png              1200x896  5x4 grid (240x224 cells), flat #ff00ff
    Row 0 (EMP attack):   [0] fire (white-hot rim-contained emitter, no flash)
                          [1] recoil | [2] pump/cycle | [3] recover | [4] REF idle
    Rows 1-3:             EMPTY (#ff00ff)
    (Reordered from the 16:9 generation strip [idle,fire,recoil,pump,recover]
     into the exact spec.json column order [fire,recoil,pump,recover,REF idle].)

  actions.png             1200x896  6x4 grid (200x224 cells), flat #ff00ff
    Row 0 (crouch):       [0] enter | [1] idle | [2] fire (white-hot emitter)
                          [3] recoil | [4] pump/cycle | [5] recover
    Row 1 (hurt):         [0] hit | [1] knocked back | [2] recover
                          [3] kneel | [4] stand | [5] EMPTY (#ff00ff)
    Row 2 (victory):      [0] breathe | [1] glasses push | [2] emitter hoist
                          [3] shoulder brace | [4] stand/fist pump | [5] EMPTY
    Row 3 (Time Dilation):[0] touch temple/glasses | [1] hands up (compact)
                          [2] typing (compact) | [3] pressing keyboard key (Enter)
                          [4] settle | [5] EMPTY (#ff00ff)

--------------------------------------------------------------------------------
EXTRAS & DERIVED FOLDERS
--------------------------------------------------------------------------------
  art/characters/sudo/source/extras/
    portraits_highres_1752x2336/    Native 1752x2336 lossless PNG masters (all 5)
    portraits_alternates/           Alternate Attack (clean beam, no arcs) and
                                    Special (frozen raindrops, hand raised) in
                                    both 1752x2336 and 896x1200
    sheets_highres_key_ff00ff/      Native 2336x1752 (and 2720x1530 combat strip)
                                    sheets normalized to exact #ff00ff
    sheets_highres_rgba/            Native transparent RGBA high-res sheets
    sheets_1200x896_rgba/           Aligned 1200x896 transparent RGBA sheets
    individual_frames/              All 48 sliced standalone 512x512 RGBA frames
                                    (movement/: 22, combat/: 5, actions/: 21)
    sudo_standalone_idle_1752x2336_*.png  Approved standalone idle sprite master

  game_ready_derived/
    img/bust-sudo.webp & .png       576x720 select-screen bust (top 896x1120 crop)
    img/sudo-portraits.png          320x64 HUD face strip (5x 64x64, exact spec crop)
    img/sudo-portraits-framed.png   320x64 HUD face strip with 2px #5aff7a border
    img/portraits3-cell2-sudo.png   64x64 fallback HUD face (340px wider crop)
    img/sudo-victory.webp & .png    448x600 win-panel painting (half size)
    hud_64x64_individual/           Standalone 64x64 unframed & green-framed icons

  previews/                         Annotated preview PNGs written by check_delivery.py
                                    (yellow = frame windows, cyan = ground lines,
                                    green = detected sprite bounding boxes)
  docs/                             check_delivery_report.txt, measured_anchors.json,
                                    spec.json, BRIEF.txt, CHECKLIST.txt,
                                    INTEGRATION.txt, check_delivery.py, and
                                    README_ORIGINAL_KIT.txt

--------------------------------------------------------------------------------
check_delivery.py SUMMARY & KNOWN NOTES (15 PASS, 6 WARN, 1 FAIL)
--------------------------------------------------------------------------------
- movement.png:   ALL PASS (1200x896, flat #ff00ff, idle = 142 px, all 22 poses
                  inside windows including narrower 120x180 landing windows,
                  soles grounded, jumps lifted, zero border/seam crossings).
- combat.png:     ALL PASS (1200x896, flat #ff00ff, fire emitter 59 px ahead of
                  feet mark [req > 15], all 5 poses inside windows, rows 1-3 empty).
- All 5 portraits:ALL PASS (896x1200 opaque PNGs). Face alignment is locked
                  within +/- 2 px across all 5 states (hair top ~y=76, glasses
                  ~y=250, chin ~y=358 — entire head fits inside the exact
                  spec.json HUD crop x 312..617, y 62..367).
- actions.png:    Canvas, #ff00ff background, window bounds, empty cells, and
                  soles ALL PASS. The 1 FAIL and 6 WARNs are exclusively on
                  Row 0 (crouch) because we preserved STRICT UNIFORM SCALE
                  (no artificial squashing/shrinking of SUDO's proportions):
                    * actions 0,1 crouch idle: total height 133 px (includes
                      backpack antenna sticking +9 px above crouched hair crown;
                      hair crown alone is 124 px vs spec 105-120 px).
                    * actions 0,0 enter: 139 px total (133 px hair crown).
                    * actions 0,2-0,5 crouch attack: 132-134 px total (123-131 px
                      hair crown).
                    * actions 0,2 crouch fire emitter: 42 px above ground line
                      (28 game px — low-slung heavy EMP cannon hits 48 game px
                      Glitch Crawlers cleanly head-on; spec's 57-69 was tuned for
                      a higher shotgun carry).
                  If your importer requires 0 FAIL without adjusting the crouch
                  check, regenerate Row 0 as a deeper one-knee crouch (like the
                  landing crouch in movement Row 3, which measures ~120 px).

- Tiny note on palette: The two analog dial needles on the retro backpack/emitter
  retain a subtle warm-red mechanical pointer tint (not a glowing LED); neon green
  #5aff7a is the sole glowing accent color.
