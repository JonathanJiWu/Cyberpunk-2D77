SUDO ("HACKERMAN") - ART KIT: START HERE
Cyberpunk 2D77 v3.5.6 (2026-12-08). Everything about the art of one
playable hero, SUDO, is in this folder: who he is, his look, the
style, every pose, the exact layouts, ready prompts, a checker, the
delivered images and his retired look. Nothing outside it is needed.

STATUS (v3.5.5, 2026-12-07): DELIVERED AND IN THE GAME
- The owner's 8 images are in source/ (with the artist's extras in
  source/extras/ and DELIVERY-README.txt) and imported: every pose,
  the crouch, hurt, victory, Time Dilation, the landing, the HUD
  faces, the bust and the win painting are in play.
- DECIDED (2026-12-07): follow the art. The delivered look is his
  look: BRIEF.txt, PROMPTS.txt and CHECKLIST.txt describe it, and his
  blast leaves the emitter at hip height.
- v3.5.5: the crouch row redelivered lower, built from the delivery's
  own landing crouch (the top of his hair 108 px above the ground
  line; the row as delivered: source/extras/actions-as-delivered.png).
  check_delivery.py: no FAIL, no WARN.
- v3.5.6: his blaster follows the aim in game; the game builds those
  frames from the delivered firing frame (BRIEF.txt 13.).
- A hand-drawn crouch row, a replacement image or a later aim.png
  follows this kit.

THE JOB
8 images (3 sprite sheets, 5 portraits) in his style (90s arcade
pixel art, as delivered), to the exact layouts in templates/, in
source/. The game imports them from there as they are. A replacement
image follows the same rules and copies the delivered look.

WHAT TO MAKE (PNG, THESE EXACT NAMES, INTO source/)
  FILE                   SIZE      WHAT IT IS
  portrait-default.png   896x1200  painting: his everyday look (first)
  movement.png           1200x896  sheet: run, idle, jump, back view,
                                   front 3/4 (optional), the landing
  combat.png             1200x896  sheet: the EMP Blaster's 4 attack
                                   frames
  actions.png            1200x896  sheet: crouch, hurt, victory, his
                                   special (Time Dilation)
  portrait-attack.png    896x1200  painting: firing
  portrait-special.png   896x1200  painting: Time Dilation
  portrait-hurt.png      896x1200  painting: hurt (PG)
  portrait-victory.png   896x1200  painting: he won
Not now: aim.png (the owner's decision: the game builds his aims from
the firing frame, BRIEF.txt 13.; its template is kept for later).

THE ORDER
1. portrait-default: it fixes his face, hair, glasses, outfit, colours
   and the emitter in his hands (the delivered one is the reference).
2. movement.png, then combat.png, with portrait-default as the
   reference.
3. actions.png, the crouch row first.
4. The other 4 portraits, made from portrait-default: the same
   alley, framing, outfit and light.
A partial set can be delivered for review; the game takes the art
once all 8 are in.

THE FOLDER
  README.txt         this file
  BRIEF.txt          the full design: who he is, his look, style,
                     palette, sheet geometry, every pose cell by cell,
                     the portraits, how to make the images, mistakes
  PROMPTS.txt        prompts for an image tool, one per image
  CHECKLIST.txt      the checks before delivering
  check_delivery.py  checks the numbers: python3 check_delivery.py
                     (needs Python 3 and Pillow)
  templates/         the exact layout of each image: paint on it, or
                     give it to the image tool as the layout
  reference/         his palette, the game around him, his retired
                     look (REFERENCE.txt says what each shows)
  source/            deliver here
  spec.json          the game's import recipe (the developer's; leave
                     it as it is)
  INTEGRATION.txt    for the developer: putting the delivery into the
                     game

THE RULES THAT MATTER MOST (BRIEF.txt has them all)
 1. Exact sizes and names; PNG, never JPEG.
 2. Sheets: a flat background of exactly #ff00ff, edge to edge.
 3. Facing right in every sheet cell. Generate it facing right; never
    mirror a render (the emitter would switch hands).
 4. One scale for every pose: the standing idle is 142 px from soles
    to the top of the hair; nothing resized to fit its cell.
 5. Feet on the cell's ground line, on the feet mark; jumps drawn
    lifted.
 6. Every pose inside its cell's dashed box.
 7. The crouch is low: the top of his head 105-120 px above the ground
    line (the idle's is 142); the crouch shot's emitter 15-69 px up.
 8. Never paint effects: no muzzle flashes, pellets, glows, rings,
    smoke, motion lines, shadows or text. The game draws them.
 9. Portraits: his whole head inside the HUD square (x 312-617, y
    62-367), as delivered; the same alley and light in all 5.
10. Original and PG: his own face, no real person, no character from
    a film or game; never the 80s parody hacker (no mullet, no power
    glove); no headphones; green his only accent colour; the look as
    delivered (BRIEF.txt 3.).

DELIVERY
- The 8 PNGs in source/, under the exact names.
- Extras (high-resolution masters, transparent versions, single
  frames) are welcome in source/extras/; the game reads only the 8.
- Run python3 check_delivery.py: no FAIL, every WARN explained. Then
  tick CHECKLIST.txt.
