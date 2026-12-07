SUDO ("HACKERMAN") - ART KIT: START HERE
Cyberpunk 2D77 v3.5.4 (2026-12-07). Everything needed to make the new
art for one playable hero, SUDO, is in this folder: who he is, his
look, the style, every pose, the exact layouts, ready prompts, a
checker and his art from before the new set. Nothing outside it is
needed.

STATUS (v3.5.4, 2026-12-07): DELIVERED AND IN THE GAME
- The owner's 8 images are in source/ (with the artist's extras in
  source/extras/ and DELIVERY-README.txt) and imported: every pose,
  the crouch, hurt, victory, Time Dilation, the landing, the HUD
  faces, the bust and the win painting are in play.
- Known: the crouch row stands taller than rule 7 below (the top of
  his hair 124 px above the ground line, 133 with the antenna):
  check_delivery.py's 1 FAIL and 6 WARN are all on that row. A lower
  crouch row (105-120 px) can be redelivered on its own; the rest of
  this kit stays for that and any later redraw (aim.png).

THE JOB
Paint 8 images (3 sprite sheets, 5 portraits) in the game's painted
style, to the exact layouts in templates/, and put them in source/.
The game imports them from there as they are.

WHAT TO MAKE (PNG, THESE EXACT NAMES, INTO source/)
  FILE                   SIZE      WHAT IT IS
  portrait-default.png   896x1200  painting: his everyday look (first)
  movement.png           1200x896  sheet: run, idle, jump, back view,
                                   front 3/4 (optional), the landing
  combat.png             1200x896  sheet: the blaster's 4 attack frames
  actions.png            1200x896  sheet: crouch, hurt, victory, his
                                   special (Time Dilation)
  portrait-attack.png    896x1200  painting: firing
  portrait-special.png   896x1200  painting: Time Dilation
  portrait-hurt.png      896x1200  painting: hurt (PG)
  portrait-victory.png   896x1200  painting: he won
Not now: aim.png (the owner's decision; its template is kept for
later).

THE ORDER
1. portrait-default: it fixes his face, hair, glasses, outfit, colours
   and the blaster in his hands. Get it approved before the rest.
2. movement.png, then combat.png, with portrait-default as the
   reference.
3. actions.png, the crouch row first.
4. The other 4 portraits, made from portrait-default: the same
   street, framing, outfit and light.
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
  reference/         his art before the new set, his palette, the game
                     around him (REFERENCE.txt says what each shows)
  source/            deliver here
  spec.json          the game's import recipe (the developer's; leave
                     it as it is)
  INTEGRATION.txt    for the developer: putting the delivery into the
                     game

THE RULES THAT MATTER MOST (BRIEF.txt has them all)
 1. Exact sizes and names; PNG, never JPEG.
 2. Sheets: a flat background of exactly #ff00ff, edge to edge.
 3. Facing right in every sheet cell. Generate it facing right; never
    mirror a render (the blaster would switch hands).
 4. One scale for every pose: the standing idle is 142 px from soles
    to the top of the hair; nothing resized to fit its cell.
 5. Feet on the cell's ground line, on the feet mark; jumps drawn
    lifted.
 6. Every pose inside its cell's dashed box.
 7. The crouch is low: the top of his head 105-120 px above the ground
    line (the idle's is 142).
 8. Never paint effects: no muzzle flashes, pellets, glows, rings,
    smoke, motion lines, shadows or text. The game draws them.
 9. Portraits: his face inside the face box (x 355-575, y 105-325),
    the same street and light in all 5.
10. Original and PG: his own face, no real person, no character from
    a film or game; never the 80s parody hacker (no mullet, no power
    glove); no headphones; green his only accent colour.

DELIVERY
- The 8 PNGs in source/, under the exact names.
- Extras (high-resolution masters, transparent versions, single
  frames) are welcome in source/extras/; the game reads only the 8.
- Run python3 check_delivery.py: no FAIL, every WARN explained. Then
  tick CHECKLIST.txt.
