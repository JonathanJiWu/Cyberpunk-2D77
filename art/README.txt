art/ - ART SOURCES AND DESIGN DIRECTORIES
Cyberpunk 2D77. Where the game's art is designed and made, not where
it ships. The website copies index.html, style.css, js, img, sound
and fonts (.github/workflows/pages.yml); the desktop app packs the
same plus desktop/ (package.json build.files). Nothing in art/ ships:
the importer writes the images the game loads into img/.
The owner is replacing every piece of art in the game with new art
in the style of the new Paine art (commit d8eb835). This folder holds
one design directory per artwork, with its brief, its importer recipe,
its layout templates and the new source images.

FILES HERE
- README.txt: what art/ is, the map, the workflow, the status.
- STYLE.txt: the target style and the rules every new image follows.
- INVENTORY.txt: every file in img/: what it is, who uses it, which
  directory owns it, replace or retire.
- SPEC.txt: the spec.json format, the templates and the importer
  (how to run it). Where this file and SPEC.txt differ on the
  importer, SPEC.txt is right.
- characters/ART-KIT.txt: the rules the new Tetsu, Sudo, Chrome and
  Flyer sets share (v3.5): files, formats, layouts, the crouch, the
  posters, timings, what happens after delivery.
- characters/AGENT-INSTRUCTIONS.txt: the whole job for an AI agent
  making the five ICs' new art: generating and assembling the sources
  to spec, checking and importing them, and the code, field and test
  changes that plug them in, with the owner's decisions (2026-12-06).

THE MAP
art/<category>/<id>/ is one design directory:
- BRIEF.txt: the design direction (condensed like design/character-
  notes: established facts plain, G: guidance, ?: open), the source
  images to make and their layouts, the output targets, the
  acceptance checklist, the code fields to update after the import.
- spec.json: the importer's recipe, sources -> outputs (SPEC.txt).
- templates/: layout guides made from spec.json: cells, labels,
  baselines, the height guide, facing, the background colour.
- source/: the new source images go here (.gitkeep until then).
- G: original/: an owner's original file once nothing loads it.
The 42 directories:
- characters/  paine tetsu sudo chrome flyer
- bosses/      overseer null demon-goat
- npcs/        the-legend billboard-hologram
- enemies/     crawler reaper drone forkbomb ninja wyrm lobber
               bomber hotfix enforcer ratelimiter sniper monolith
- props/       supply-crate weapon-crate pickups xp-hardware
               projectiles effects easter-eggs ripperdoc-booth
               terminal
- ui/          cards icons app-icons controls
- city/        far towers canyon props ground game-over
INVENTORY.txt says which img/ files each one owns, and why some own
several.

WORKFLOW (ONE ARTWORK)
1. Read the directory's BRIEF.txt, then STYLE.txt, then the notes
   in design/character-notes/ the BRIEF names.
2. Make the source images on its templates/: the same canvas, grid,
   baseline, height guide and flat background colour.
3. Drop them in its source/ under the names the BRIEF gives.
4. Run the importer on the directory (SPEC.txt): it keys out the
   background, cuts the cells, scales them and writes img/.
5. Check it in the game: open index.html (or npm run desktop), at
   1x and phone size, against STYLE.txt CHECK EVERY IMPORT and the
   BRIEF's checklist. Fix the sources and import again until it
   passes.
6. Update the code fields the BRIEF lists (sizes, rows, anchors,
   fallbacks) and the tests that pin them; npm test must pass.
7. Retire what INVENTORY.txt marks RETIRE for the directory.
   Commit the sources, the outputs and the code together.
- Every replacement is drop-in: today's sheet sizes and layouts, or
  the BRIEF names each code and test change.
- Rules that never bend: original characters only, PG, readable at
  1x and phone size, the IC colours (STYLE.txt HARD RULES).

STATUS
Steps: TO DO (nothing yet) -> BRIEF (brief, spec.json and templates
in) -> SOURCES (new images in source/) -> IN GAME (imported, code and
tests updated) -> DONE (checked; old files retired). Keep it current.
DIRECTORY                 ART IN THE GAME NOW              STATUS
characters/paine          new AI art, re-imported          2ND PASS
characters/tetsu          art_ics.py, art_portraits.cjs    BRIEF
characters/sudo           the owner's art, imported        IN GAME
                          (v3.5.4; the crouch row redone
                          in v3.5.5; old files fallbacks; a
                          standalone kit: its README.txt)
characters/chrome         art_ics.py, art_portraits.cjs    BRIEF
characters/flyer          the owner's art, imported        IN GAME
                          (v3.5.3; old files fallbacks)
bosses/overseer           make_sprites.py                  BRIEF
bosses/null               art_npcs.py                      BRIEF
bosses/demon-goat         make_sprites.py                  BRIEF
npcs/the-legend           art_legend.py                    BRIEF
npcs/billboard-hologram   art_npcs.py, make_sprites.py     BRIEF
enemies/crawler           make_sprites.py                  BRIEF
enemies/reaper            make_sprites.py (a recolour)     BRIEF
enemies/drone             make_sprites.py                  BRIEF
enemies/forkbomb          art_enemies.py                   BRIEF
enemies/ninja             art_npcs.py                      BRIEF
enemies/wyrm              make_sprites.py (a recolour)     BRIEF
enemies/lobber            art_enemies.py                   BRIEF
enemies/bomber            make_sprites.py                  BRIEF
enemies/hotfix            art_enemies.py                   BRIEF
enemies/enforcer          make_sprites.py                  BRIEF
enemies/ratelimiter       art_enemies.py                   BRIEF
enemies/sniper            make_sprites.py                  BRIEF
enemies/monolith          art_enemies.py                   BRIEF
props/supply-crate        make_sprites.py                  BRIEF
props/weapon-crate        art_props.py                     BRIEF
props/pickups             make_sprites.py                  BRIEF
props/xp-hardware         make_sprites.py                  BRIEF
props/projectiles         make_sprites.py, 2021 flames     BRIEF
props/effects             make_sprites.py                  BRIEF
props/easter-eggs         make_sprites.py                  BRIEF
props/ripperdoc-booth     make_sprites.py                  BRIEF
props/terminal            make_sprites.py                  BRIEF
ui/cards                  art_cards.py                     BRIEF
ui/icons                  make_sprites.py                  BRIEF
ui/app-icons              art_favicon.py, make_icon.py     BRIEF
ui/controls               2021 original (wasd.png)         BRIEF
city/far                  art_city.py                      BRIEF
city/towers               art_city.py                      BRIEF
city/canyon               art_city.py                      BRIEF
city/props                art_city.py, make_sprites.py     BRIEF
city/ground               make_sprites.py                  BRIEF
city/game-over            2021 original (endgame.jpg)      BRIEF
- Paine: tools/art_import.cjs re-imported the owner's art (one
  scale, feet on the ground, no slivers or painted arrows, re-measured
  arrow anchors, a new landing row, a cropped bust, a sized win-panel
  image, 0.56 MB shipped instead of 4.79). Her 2nd pass needs new
  art: art/characters/paine/BRIEF.txt (first BOW AIMS: the 9 true aim
  angles and the crouch shot, wired in row by row as they come; then
  landing frames, front and back views, one bow hand). Her 8 sources
  are in source/ now.
- The tools named above made today's art. G: retire a tool's code
  for a file once that file's replacement is DONE.

NOTES
- Outputs go to img/ and are committed; the game never reads art/.
- Sources are ~200-400 KB per 896x1200 image. ?: if art/ grows past
  ~100 MB, move source/ to Git LFS.
- The owner's original assets (README Credits, git 2021) are never
  deleted: INVENTORY.txt marks them ORIG or 2021.
