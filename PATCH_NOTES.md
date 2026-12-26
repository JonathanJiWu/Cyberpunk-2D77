# Patch Notes

## v3.6.1: Release audit (2026-12-26)

A full audit before a wider release: the game, the website, the desktop app and how releases are made. How the game plays doesn't change. It fails safer, loads lighter and works better from a keyboard and with a screen reader, and the desktop app and its updates are locked down further. The audit report: [docs/AUDIT-2026-12.md](docs/AUDIT-2026-12.md).

### Fixed
- **A bug in one frame no longer freezes the game.** The screen used to stop (or keep drawing wrongly) until a reload. Now the error is reported once and the game carries on; if a run keeps failing, it pauses and says so.
- **Held keys:** holding Escape or P no longer flips the pause on and off, and holding Enter on Reroll no longer spends every reroll.
- **Enter or Space on a focused HUD button** (Mute, Fullscreen) or a volume slider works that control. On the menu it used to start the game; during a level-up it installed the first card.
- The HUD's pause button no longer resumes the run behind the leaderboard (phones held upright).
- Picking a perk and switching tabs at once no longer leaves the run playing while you're away.
- The hacking terminal's beeps follow the SFX volume.
- Two open tabs no longer overwrite each other's found secrets and DATABASE entries.
- A saved IC setting that isn't one of the five can no longer break the game for good, and the secrets counter can't pass 8/8.
- After a long stall, the soundtrack skips ahead instead of playing all the missed notes at once.
- The leaderboard says when it could only keep your score for this session (private browsing), instead of "SAVED".

### Faster to load
- The menu no longer downloads the three painted heroes' stand-in portraits (about 1 MB) unless a painting fails to load. The first load is 13% smaller (7.3 MB to 6.3 MB).
- The font and Paine's portrait load first, the sound samples last.
- The page says "Loading..." until the menu is built. Before, a half-built menu jumped about while the scripts filled it in, and its buttons did nothing.

### Accessibility
- **A visible focus ring** for keyboard players on every button.
- **Small menu text never goes below 8 px** on phones (the settings' hints were under 6 px).
- **Screen readers:**
  - each setting's buttons are named by their setting;
  - the DATABASE's sections and its list are proper groups and regions;
  - the respec's - and + buttons name their perk, and its level pips read "Level 2 of 5";
  - Mute and Fullscreen keep one name and say whether they're on;
  - the DATABASE, the loadout and the respec give the focus back to what opened them.
- **"Reduce motion":** full-screen flashes are softer, and THE LEGEND's flicker, the cards' LEDs, the rare cards' running edge and the reroll's shake stop.
- **Contrast:** the score rules, the terminal's next steps and the name field's hint are easier to read.

### Desktop app
- Electron 45.8.2 (Chromium security fixes).
- The `app://` scheme refuses encoded slashes and backslashes (on Windows they reached files outside its list), and the page's security policy no longer allows `blob:` or `data:`.
- No permission but fullscreen is granted, or reported as granted; no downloads and no new windows.
- The updater says it out loud: no pre-releases, never a downgrade.

### Under the hood
- **Dependencies:** what ships in the desktop app has no known vulnerabilities (`npm audit --omit=dev`: 0, was 2 moderate). The critical one in the build tools is fixed. The rest (`tar`, `minimatch`, a `semver` inside electron-builder) only run on the build machine and wait on electron-builder.
- **CI:**
  - `npm ci` everywhere;
  - a desktop release runs the browser tests before it builds anything;
  - the release action is pinned to a commit, and checkouts keep no token on disk;
  - the website leaves out the two files the game never loads (10.7 MB).
- **Tests:** 188 browser tests (3 new: a broken frame, keys and screens, stored data), the 6 desktop tests (with the encoded paths and the CSP), and `tests/desktop-paths.test.cjs`.
- Dead code removed: the gradient strips, `teamCard`, `hackFlash`, `controlsHelp`. `game.dilationFlash` resets between runs.
- **Docs:** the game guide (all 7 squads, the co-op join timer, saving scores, Tap mode), the developer guide (a release checklist, rolling back, dependencies), and the README (privacy, reduced motion).

## v3.6.0: Perks (2026-12-09)

The level-up upgrades are now **perks**, and they climb half as fast. Every IC turns to your aim and has their own hurt voice, every enemy sounds like what it's made of, Flyer's drones fight for real, and Paine runs at the ground's pace and aims her bow from the crouch.

### Perks
- **Skills are now perks**, everywhere you read them: the level-up, the loadout, the DATABASE, the help and THE LEGEND.
- **Perks climb half as fast:**
  - a card installs one level (it was two), a RARE card two (it was three);
  - a loadout pick starts one level up (it was two);
  - every 4th level is still a milestone where every card is rare.
- **Restart picks your perks again.** The pause menu's Restart opens the pre-drop loadout, like Play Again and Try Again:
  - DROP IN starts the new run;
  - Back, Escape or a pad's B returns to the pause menu.
- **Six perks:** Cyber Heart, Servo Legs, Magnet Coil, Nano Armor, Heat Sink and Overclock. The loadout wall is 3 × 2.
- **The three attack perks are parked.** Each will come back as one IC's own upgrade path:
  - Orbit Shards: the Ronin's (Tetsu);
  - Seeker Missiles: Flyer's (her drones);
  - Chain Lightning: Hackerman's (Sudo).

  Nothing offers them now. A saved loadout holding one keeps its other pick and fills the gap from the default (Cyber Heart and Nano Armor).
- **Overclock** now speeds up only your primary weapon (there are no attack perks left to speed up), so its role is OFFENSE.
- **The DATABASE has separate Weapons and Perks tabs:** each IC's two weapons, then the six perks every IC can install.

### Every IC
- **They turn to your aim.** Standing, your IC turns toward:
  - the mouse when it moves, and for 1.5 s after;
  - the aim stick;
  - a firing finger on a touchscreen.

  Running, the legs lead. Mid-attack, mid-dash or in a stomp, they keep their way. A mouse at rest, or the keys alone, leave them be.
- **Paine's bow and Hackerman's blaster follow your aim between shots.** She holds the draw frame of the aim row (crouched, of her new crouch aim rows); he holds his aim sheet's hold frame.
- **Each IC has their own hurt sound,** a short cry and their gear:
  - Paine: a sharp "ah!" and her bowstring rattling;
  - Tetsu: a grunt muffled by his mask, and his twin blades clinking;
  - Hackerman: an "oof", and his deck beeping an error;
  - Chrome: a low, gritty grunt, her armor ringing and its hydraulics hissing;
  - Flyer: a quick "hah!", her hull rattling and the master caution.
- **Fixed: the hero sometimes turned see-through.** A double jump on the street (Paine's, Flyer's) went higher than the Ghost in the Shell dive and switched on 8 s of thermoptic camo. The dive now counts from the rooftop you left, and a real one still works.

### Enemy sounds
- **Every enemy sounds like what it's made of,** when it's hit and when it dies. They all used to share one hit sample and one death sample.
  - Glitch Crawlers and Fork Bombs: a crunchy digital squelch; they derez in falling blips.
  - Drones (Security, Bomber, Hotfix): a thin shell clanking and sparks; shot down, a pop, a falling whine and parts clattering.
  - Chrome Reapers: a bright metal "shing"; they shatter.
  - Cyber Ninjas and NULL: a body blow and a servo squeal; a ninja drops with a thud as its servos wind down.
  - Armor (Enforcers, Packet Lobbers, Legacy Monoliths, Mecha Wyrms, the Overseer): a deep clunk and a rattle; wrecked, a crunch and a boom.
  - Sniper Sentries and Rate Limiters: a hollow "tonk" and an electric fizz; they short out.
  - The Demon GOAT: a blow on armored hide, and a growl.
- **How the hit landed adds its own sound:**
  - a shield block: an energy "tching" (instead of the hit);
  - a burn: a hiss and crackle;
  - a heavy blow (a finisher, a hammer, a stomp, a dash, or 45+ damage): a deep punch;
  - a hacked enemy taking its extra damage: its code cracking.
- Bosses and elites sound deeper, and every hit pans with where the enemy is. Falls and bleeding keep their own sounds.
- **Fixed: picking a perk played enemy hit sounds.** The level-up, loadout and respec screens used pitched-up hit samples. They now play their own UI sounds: the level-up jingle, the install, select and back.

### Flyer
- **Fixed: her drones didn't attack.** They fired only while you fired. Now they fight on their own (a little slower than on command), and firing sends them all at your aim.
- **Her craft has a nose gun.** While you fire, it shoots light red rounds from under the nose at your aim, along with the drones:
  - it fires forward, so aimed behind her, she turns round;
  - it tilts up to about 66° up or down;
  - it doesn't fire in the stomp's dive;
  - it levels with the drones, from 4 to 10 damage a round.
- **Tougher drones:** 70 HP, 105 from level 4 (they had 40 and 60: a crowd shot them down in seconds).
- **Spread out:** the drones fly about twice as far out (ahead, behind and overhead). Each one roams round its spot and leans in toward its target, and never drops down into the street.
- **50% larger:** 72×54 in flight (they were 48×36), with a 45×33 hitbox (30×22).

### Paine
- **Her run keeps pace with the ground.** Her run cycle is one stride where the others' is two, so at their 10 fps her feet slid. It plays at 20 fps now. Her body dips as the foot takes her weight, and dust puffs up where it lands.
- **Crouched, her bow aims where you aim.** It was drawn flat, pointing at the floor whatever she aimed at.
  - Her crouch shot now plays on its own aim rows: up, level and down. The arrow leaves the drawn tip.
  - A level arrow still hits a Glitch Crawler.
  - Aimed past the crouch band (about 26°), she stands to shoot as before.

### Menus
- **The pre-drop loadout on a phone or tablet held sideways:** the wider 3 × 2 wall had left the sidebar too narrow for THE LEGEND's bubble, which changed size from line to line (on small phones, his lines ran out of it). The sidebar keeps the room it needs and the wall gives way.
- **The HUD's pause button** no longer resumes the run while a screen opened from the pause menu is up (the Restart's loadout, the respec, the DATABASE). On a phone held upright it sits above the game, where those screens don't cover it.

### Under the hood
- **Perks:**
  - `UPGRADES` (config.js) holds the six perks.
  - The attack perks moved to `PARKED_PERKS`, each with the IC it's for (`for`), and joined `RETIRED_SKILLS`.
  - Their mechanics, card art, guide and THE LEGEND's lines are kept for later. At level 0 their mechanics do nothing.
  - In upgrades.js, `CARD_STEP` is 1, `RARE_STEP` 2 and `LOADOUT_STEP` 1.
  - The code still calls perks skills.
- **Sounds:**
  - synthfx.js has 23 new procedural sounds, with no samples:
    - the five IC hurt sounds, built on a new `vocal` voice (formant bands over one pitch curve);
    - Flyer's nose gun;
    - 7 hit materials, 6 deaths and 4 kinds of hit.
  - `ENEMY_MATERIAL` (enemies.js) gives each enemy type its material. Open the game with `?sounds` to hear them all.
  - The weapon crate's drop sound (`weaponCrate`) plays at gain 1.1, down from 1.2. Its noise is random, and a rare draw peaked past the tests' 0.98 limit.
- **Paine's crouch aim rows, `img/paine/paine3-crouch-aim.png`:**
  - 6 rows × 4 frames of 112×144: up, level and down, facing left, then right;
  - on paine3.png's palette, 66 KB.
  - `tools/paine_crouch_aim.py` builds it from her own frames: her standing up, level and down shots set on the landing's squat. It prints the arrow anchors for `js/database.js`.
  - It stands in until her painted crouch row (`actions.png`, art/characters/paine/BRIEF.txt) lands.
- **The run:** `art.run` (database.js) sets an IC's run fps, a bob per frame and the frames a foot lands on (`runCycle`, player.js). The others keep 10 fps.
- **Aim tracking:** `updateLook` (player.js) keeps where you aim (`p.look`); a mouse move (`input.mouse.moved`, input.js) starts the 1.5 s linger.
- **The camo:** the dive counts from your last ground (`footY` and `airTop`, secrets.js).
- **Tests:**
  - 6 new tests: the sounds, Flyer, Paine, the aim, the camo and Restart;
  - the older perk, loadout, card, DATABASE, Flyer, crouch and city-band tests updated;
  - 185 tests in all.

## v3.5.6: Hackerman aims his blaster (2026-12-08)

Hackerman now swings his EMP Blaster round to wherever you aim, with both hands on it.

### Hackerman
- **The blaster follows your aim**, from straight up to straight down in 15° steps, whatever aims it: the mouse, a finger, the aim stick, the keys or auto-fire.
  - His right hand stays on the rear grip, and the arm bends to follow it.
  - His left hand holds the front bar, or slides back along the barrel when the bar is out of reach. Aimed nearly straight up or down, it drops behind him.
  - Aimed up, the emitter rises past his face; aimed down, it points at his feet. His face is never covered.
- **Each blast plays at its angle:** fire, recoil, pump and recover. The lens flashes white-hot and cools.
  - The blast leaves the ring wherever it points.
  - The status readout rides on the barrel.
- **He holds his aim between blasts:**
  - While you hold fire, the blaster stays up and tracks the aim.
  - With the keys or a stick, a blast snaps to a target near your aim. Between blasts the blaster stays on that target until you change direction.
  - It stays up 0.9 s after the last blast. That's longer than the cooldown, so steady fire (auto-fire too) never drops it.
  - Standing still, aiming behind him turns him round.
  - Running on the ground, he carries it at the hip as before. In the air he keeps it up.
  - The glint on his glasses sits on the lens: his head is lower in the firing stance.
- **Level shots look exactly as before:** the level aim is his painted attack. Shots from the crouch still use his crouch frames.
- **A steep shot from the crouch stands him up as it fires.** It used to stand him up a frame later, so that blast left from the crouched emitter at his knees. Now it leaves the raised blaster.

### Under the hood
- **His aim sheet, `img/hackerman-aim.png`:**
  - 13 aims × 5 frames (fire, recoil, pump, recover and a hold), 112×144 each;
  - drawn facing right, mirrored for left;
  - on his main sheet's own 256 colours, 133 KB.
- **`tools/sudo_aim_rig.py` builds it from his painted firing frame:**
  - It cuts the frame into a 2D rig and turns the emitter about the rear grip, his right hand with it.
  - It bends the painted right sleeve to the new wrist and reaches the left hand for the front bar.
  - It fills in the jacket, shirt, belt and jeans the emitter used to cover, and hangs the pack's hose.
  - It scales to game size as the importer does, and prints each frame's muzzle and readout spots for `js/database.js`.
  - The art kit's optional hand-painted `aim.png` would still replace it.
- **The aim code is generic.** `art.aim` can name its own image (with a mirror, a hold frame, and muzzles per frame and readout spots per row):
  - `aimPose` (player.js) picks the frame to show;
  - `trackAim` keeps the held aim between blasts;
  - the blast's muzzle, the muzzle glow and the readout follow the aim row on show.
  - If the aim sheet hasn't loaded, he uses his level frames as before. Paine's bow rows are unchanged.
- **Tests:**
  - a new test checks his aim sheet (the level row is his painted attack, pixel for pixel; the feet never move);
  - it checks the blast at 7 aims in both facings (row, mirror, muzzle, pellets and readout);
  - it checks the hold while fire is held (and turning round to a mouse behind him), no hold while running on the ground, the 0.9 s hold after a blast, auto-fire keeping it up, the crouch (a steep shot standing him up), the keys' snapped target held and the glint, and the level frames when the aim sheet is missing;
  - the older blaster tests now expect the aim row's muzzle.

## v3.5.5: Hackerman's lower crouch (2026-12-07)

Hackerman's crouch is redone lower, and the look of his new art is now his official design.

### Hackerman
- **His crouch is lower.** The crouch frames are rebuilt from his own superhero-landing crouch, down on one knee: about 72 px to his hair (82 to the backpack's antenna tip), the height of the crouched hitbox. Before, his head stood above it (83 px to his hair). Going down and coming up passes through the old crouch pose.
- **A blast from the crouch leaves the emitter resting low**, about 13 px off the street, and still hits a Glitch Crawler head-on. The lens flashes white-hot and cools as he fires; the game's recoil kick does the rest.
- **His look follows the new art:** black swept-back hair, big rounded-square glasses full of green glare, the winged-skull band tee, white running shoes and the round EMP emitter carried at the hip, with the blast leaving it at hip height. His DATABASE lore now says "big glare-green glasses" instead of "round glasses".

### Under the hood
- **The new crouch row** replaces row 0 of `art/characters/sudo/source/actions.png`; the row as delivered is kept in `source/extras/actions-as-delivered.png`. Its anchors were measured again and the sheet re-imported (`img/hackerman3.png`, 242 KB, from 271).
- **His art kit describes the delivered design:**
  - the brief, prompts, checklist, agent instructions and design notes describe the delivered look, style and palette (sampled from the art);
  - the crouch shot's emitter may sit 15-69 px above the ground line (it was 57-69), so `check_delivery.py` passes the delivery with no FAIL and no WARN;
  - the reference folder has a new palette, fresh in-game shots (one of them the crouch blast) and the old look's images, renamed `old-*.png`;
  - the layout templates show the delivered poses' names and the measured anchors.
- **Tests:**
  - a new test checks the crouch's height, its enter frame, the crouch blast's emitter and that the delivered sheet is kept;
  - the art-in-play test now checks that the standing and the crouched blasts both hit;
  - the test that keeps old looks out of the game's text also catches "round glasses" and "blond".

## v3.5.4: Hackerman's new art (2026-12-07)

Hackerman is redrawn with the owner's painted art, and every animation it brings is in play.

### Hackerman
- **Every pose is new:** running, idle, the jump, the back view, and the EMP Blaster's fire, recoil, pump and recover. His blaster is now a big circular EMP emitter, carried at the hip and wired to a battery backpack.
- **The blast leaves the emitter's ring.** It's carried lower than the old blaster, so his blasts start lower, at hip height. The little status readout floats over the circuit board on the barrel.
- **He can crouch now.** His old art had no crouch frames, so he couldn't. It works as it does for the others: a 72 px hitbox on the same feet, and a blast from the crouch leaves the lowered emitter.
- **Time Dilation plays his special animation as it starts:** a touch of the glasses, hands to the keyboard, Enter. It turns with his facing.
- **Heavy hits play his hurt animation and a win plays his victory loop.** Both turn with his facing.
- **His own superhero landing**, at the start of a run and on every respawn.
- **His HUD face changes with what he's doing:** a lopsided grin by default, gritted teeth while he fires, a calm smirk in Time Dilation, a cracked lens after a heavy hit or below 30% HP, and a big grin when he wins.
- **His painted bust** is on the select screen, the tiles, the co-op join card and the DATABASE.
- **The win screen shows his victory painting.**
- Known: his crouch frames stand taller than the brief asked: 83 px to his hair, 89 to the backpack's antenna tip, where 70-80 was asked. Crouched, his head shows above the 72 px hitbox.

### Under the hood
- **Any character's special animation can play now**, not only Paine's. Time Dilation starts a special-pose clock (`specialPoseT`); her Flame On keeps its own.
- **The old art generators no longer overwrite his painted files:**
  - `tools/art_ics.py` skips his sheet and keeps his imported row of `hero-landing3.png`;
  - a full `tools/art_portraits.cjs` run keeps his face cell in `portraits3.png`.
- **His sheet keeps room for aim rows:** 21 rows of 112x144. The 10 aim rows stay empty until an aim sheet is made (the owner's call: not for now).
- **His delivery came in one folder too deep.** The 8 source images now sit in `art/characters/sudo/source/`, with the artist's extras beside them; copies of the kit's own files were removed.
- **Hackerman's art kit is one standalone folder** (`art/characters/sudo/`), ready to hand to an artist on its own. It holds:
  - a start-here `README.txt` and a brief that needs no other file;
  - ready prompts and a checklist;
  - `check_delivery.py`, which checks a delivery's sizes, background, frame windows, ground lines, idle and crouch heights and the emitter;
  - reference images of his art before this delivery, his palette and the effects the game draws round him;
  - the developer's import, code and test steps (`INTEGRATION.txt`).

## v3.5.3: Flyer's new art (2026-12-07)

Flyer is redrawn with the owner's painted art, and every animation it brings is in play.

### Flyer
- **Every pose is new:** skimming, idle, the jump, the "drones, fire" command, and Shock Stomp's rise, dive, SLAM and recover.
- **She can crouch now.** Her old art had no crouch frames, so she couldn't. It works as it does for the others: a 72 px hitbox on the same feet. Docked drones ride on the lowered craft, and the flying ones keep firing.
- **Heavy hits play her hurt animation and a win plays her victory loop.** Both turn with her facing. A Shock Stomp started mid-flinch shows over the flinch.
- **Her own superhero landing**, at the start of a run and on every respawn.
- **Her HUD face changes with what she's doing:** calm by default, shouting while her drones fire, gritted teeth in a Shock Stomp, a grimace after a heavy hit or below 30% HP, and a grin when she wins.
- **Her painted bust** is on the select screen, the tiles, the co-op join card and the DATABASE.
- **The win screen shows her victory painting.**
- **Her Hornet Drones are redrawn and bigger** (48x36, from 32x24), so all four rotors read. Docked on the craft they're drawn a little smaller.
- **The burner glows and the drone dock follow the new art in every pose**, crouched included.

### Under the hood
- **Every character's art plugs in the same way now:**
  - the HUD faces come from a `faces` field;
  - the win painting comes from a `victory` field;
  - a heavy hit plays the hurt row of any character whose sheet has one.

  Before, all three were Paine's alone.
- **The art importer's round-trip check handles a sheet with its own transparency** (Flyer's drones). It used to see the whole sheet as one shape.
- **The old art generators no longer overwrite Flyer's painted files:**
  - `tools/art_ics.py` skips her sheet;
  - `tools/art_props.py` draws the old drones only into a preview folder;
  - a full `tools/art_portraits.cjs` run keeps her face cell in `portraits3.png`.

## v3.5.2: Polish, part 2 (2026-12-06)

An audit of the controls, combat and progression, and fixes for what it found.

### Controls
- **Your controls stay with you through a boss's entrance and your landing.** Both lock your controls for a moment, and the lock used to let go of everything you held: on a phone the touch stick went dead under your thumb until you lifted it, and a held key or mouse button stopped counting. Now you stand still while it lasts and carry on the moment it ends. A jump or a shot tapped meanwhile is dropped, not saved up.
- **No more accidental drops through platforms:**
  - an analog stick wobbling at the edge of "down" (running diagonally down, say) used to count as tapping down twice. A held down now lets go a little further up than it takes hold;
  - the double tap only counts when both taps are on the platform (a tap in the air, then one as you land, dropped you through).
- **A flick of the touch stick jumps about 80% as high as holding it up.** The thumb springing back used to cut the jump short: a flick reached 40 to 67%, lower the quicker it was. Holding it up still jumps highest, and a quick tap of a key is still a short hop.
- **Clicking another window pauses the run.** It used to play on, with your keys let go.
- **Touchscreen laptops:** after a touch, the mouse or trackpad takes the controls back. The on-screen sticks no longer catch its clicks.
- **The arrow keys move between a menu's buttons**, as the D-pad does. They used to do nothing from the button a menu opens on (Start, Drop In). Sliders and the name field keep their own arrows.
- **With a controller, the prompts name its buttons:** HOLD DOWN at a terminal or the Ripperdoc (it said HOLD S), A TO ADD in the loadout, and the hacking screen's hints and Jack out button.
- **The mouse:**
  - Tetsu's right-click dash goes toward the cursor; it went the way he faced;
  - right-clicking while firing works, and firing no longer sticks on after letting go of one of two buttons.
- **Menus:**
  - a direction still held on the pad as a screen opens (a level-up mid-fight) waits to be let go before it moves the focus, and a held key's repeats no longer spin the cards round;
  - a pick counts once the cards are all in (0.5 s; it was 0.35 s), so a button still being mashed doesn't install a card;
  - after a game over, the screen waits a second before a press counts, and Drop In waits a moment too, so a jump mashed through a death can't skip your score and start a new run.

### Combat
- **The Overseer's laser shows where it will sweep.** The red line used to point at you, half a sweep from where the beam came on, and flip its way every frame. Now it marks the edge the beam comes on at, a dashed line marks where it stops, and the arc between them is shaded. The arc flashes once it stops tracking you.
- **Shooting down a Bomber Drone next to you no longer hurts you.** Its blast still hits the enemies around it. (Its own dive still does.)
- **EMP BLAST no longer stuns bosses**, as no other stun does.
- **Chain Lightning's jumps and Seeker Missiles that lose their target stay on screen.** The first target always had to be on screen; the jumps and retargets didn't.
- **Seeker Missiles' blasts make a sound and push enemies back; Orbit Shards' hits make a sound.** Both were silent.
- **Orbit Shards hit an enemy caught in Sudo's System Glitch or Time Dilation as often as any other.** They ran on the enemy's slowed clock: a third as often in a glitch, a quarter or less in Time Dilation.
- **Enemies fire only from where you can see them.** A drone or a Mecha Wyrm that charged its shot on screen and then left it used to fire from off screen. (The Sniper Sentry still can: its laser sight shows on screen first.)
- **A Rate Limiter's field slows Chrome's hammer wind-up too,** as it does Paine's bow draw.

### Progression
- **A level-up waits for a boss's entrance to finish** instead of opening over it.
- **A boss's DATA CORE flies straight to you**, wherever the boss fell, and its WEAPON UPGRADE waits until it reaches you: the level-up comes first, then the weapon.
- **A reroll isn't spent when no other cards can come up** (a milestone with only three skills left that can take it): the button says NO OTHER CARDS.
- **No squad lands as a boss goes down.** The squad timer waits out the fight; the next squad comes 15 s after it.
- **Near either end of the street, enemies come from the other side** instead of appearing on screen.

### Feel
- **The run cycle keeps pace with your speed:** slower on a half-tilted stick, quicker with Legs upgrades. The feet used to slide.
- **With "reduce motion" on in your system settings, the screen shakes a quarter as much.**

## v3.5.1: Polish (2026-12-06)

- **A steadier camera:**
  - it looks ahead the way you **run**, not the way you face. Auto-fire turns you toward each target, about once a second in a crowd, and the view used to swing 280 px with every turn, even while you stood still. Standing between two crowds, it now holds still.
  - It holds its height while you jump around a floor and follows when you land higher or lower, drop, or launch well above it (a vent, a double jump to a rooftop). Jumping on a rooftop used to bob the view about 235 px a jump; now it's under 50.
- **Hit-stop:** the big hits land with a split second of freeze, the screen still shaking through it:
  - a hit you take (not chip damage);
  - an elite going down, and a boss (a beat before its slow-mo);
  - Chrome's smash, Tetsu's finisher and Flyer's Shock Stomp when they connect.

  A stream of hits stops it at most once every 0.3 s, so a crowd never stutters.
- **A rim light:** a faint outline in your IC's colour keeps you readable against the neon city and apart from look-alike enemies (Tetsu and the Cyber Ninjas). In co-op the P1 / P2 outlines stand in.
- **Crouching by a data terminal no longer jacks you in.** Since v3.5 holding down crouches, and 0.8 s of it next to a terminal opened the hacking screen mid-fight; at the Ripperdoc it installed the Mantis Blades. Now the hold only counts while you're not firing (the fire button, a tap, auto-fire at a target, or a shot from the last 0.6 s). Meanwhile the prompt says CEASE FIRE.

## v3.5: The Crouch Update (2026-12-05)

- **Crouch:** hold down on the ground (S, ↓, the left stick or the D-pad):
  - you duck: the hitbox drops from 104 px to 72 px tall, feet where they were;
  - you stop running: left / right only turn you round;
  - your weapon fires dead level from low down: Paine's arrow hits a Glitch Crawler (the robot dog) head-on instead of at an angle;
  - a mouse, finger or aim-stick shot aimed more than about 26° off level stands you up to fire, and so does a jump or a hit's hop.
  - Paine crouches now. The other ICs crouch once their crouch art is in; until then down aims down as before.
- **Dropping through a platform:** down + jump as before, or down twice quickly. On a phone, flick the stick down twice; holding it down crouches.
- **Flyer:** her burner glow and drone dock now follow her pose (run, jump, Shock Stomp). Since she arrived in v3.4 they stayed where her idle pose has them.
- **For artists:**
  - an art kit for Tetsu, Sudo, Chrome and Flyer: posters, full sprite sets, the crouch and the new action rows (art/characters/ART-KIT.txt and each IC's BRIEF.txt);
  - Paine's bow at all 9 aim angles and her crouch shot: the sheets, poses, timing and transitions (art/characters/paine/BRIEF.txt, BOW AIMS), with templates to paint on;
  - the importer fills a row from a stand-in (`"else"`) until its new source image is painted, so a sheet takes new art row by row.

## v3.4.1: Paine's new art, optimized (2026-12-04)

- **Paine's new art** (the owner's) is re-imported through the new art importer:
  - one size across every frame, feet on the ground, and jumps that stay in the air;
  - no slivers of neighbouring frames, and no painted arrows on top of the game's own;
  - arrows leave from the drawn bow at all 9 aim angles;
  - her rooftop drop and respawn landing use the new art;
  - Flame On, hurt and victory face the way she does;
  - the select-screen portrait fills its frame (a crop, not a stretch), and the DATABASE shows her face;
  - the win panel uses an image sized for it;
  - 0.56 MB of Paine art ships instead of 4.79 MB; the source images no longer ship.
- **Desktop app:** images in subfolders of img/ load (Paine's new art didn't).
- **For artists:** art/ holds a design directory for every piece of art in the game, 42 in all. Each has a brief, an import recipe and layout templates; `npm run art` turns new source images into game files (art/README.txt, art/SPEC.txt).

## v3.4: The Arsenal Update (2026-12-02)

> *"Upgraded. Weapons are the one thing in this city you don't rent."* (THE LEGEND)

### Weapons
- **Each IC's primary and special are now weapons:** Paine's Cyber Bow and Flame On, Tetsu's Twin Monoblades and Iaido Dash, Sudo's EMP Blaster and Time Dilation, and the new ICs' (below). They are no longer level-up cards or loadout picks.
- **They level up in two ways only:**
  - **After the Overseer and after NULL:** a WEAPON UPGRADE screen offers PRIMARY +2, SPECIAL +2 or BOTH +1.
  - **From the rare WEAPON CRATE**, a black-and-gold case: PRIMARY +1 or SPECIAL +1.
    - It drops from 0.4% of kills, 5% of elite kills and 8% of breakable crates.
    - Never before 0:45, and at least 50 s apart. One is guaranteed after 110 s without one.
    - It waits 60 s on the floor; a gold arrow on the HUD points to it when it's off screen.
    - Expect 3-5 in a winning run.
  - A maxed weapon is swapped for a **SUPPLY CACHE**: heal 40% and half a level of XP.
- **The HUD** shows both weapon levels (gold at MAX). A winning run upgrades its weapons about 7 times.
- **Skills:** level-ups and the pre-drop loadout now offer 9 skills.
  - ATTACK: Orbit Shards, Seeker Missiles, Chain Lightning.
  - PASSIVE: Cyber Heart, Servo Legs, Magnet Coil, Nano Armor, Heat Sink, Overclock.
  - Shock Stomp is no longer a skill: it's Flyer's special weapon.
  - Respec moves skill levels only.
- **Stronger starts:** with weapons leveling only from bosses and crates, the first boss is fought with level 1-2 weapons, so:
  - Flame On costs 36 heat, 30 from level 3 (was 44 / 36).
  - EMP Blaster pellets do +1 damage at every level and keep 60% of it at full range (was 45%).
  - Time Dilation lasts 2.5 s (3 s at level 6) and costs 30 RAM, 22 from level 3 (was 45 / 34).
  - Sudo has 95 HP (was 80).

### New IC: CHROME, the Ironclad
A thick, muscled bruiser in chrome plating and spikes, with a hydraulic hammer.
- **Stats:** 180 HP, blocks 40% of damage, the slowest mover (350).
- **Piledriver** (primary weapon): a slow wind-up (she slows down), then a smash that hits everything near the impact.
  - Bosses take 60% and are never stunned.
  - Later levels add damage, a wider impact and faster swings. At level 5 the smash shatters enemy shots; at level 6 stunned enemies take 30% more; at level 8 it sends shockwaves rolling along the floor.
- **Mirror Steel** (special weapon): passive and always on. 15% of the damage she takes goes straight back to the attacker, rising to 20%, 25% and 35%.
  - Level 3: reflections stagger minions.
  - Level 5: they splash to 2 nearby enemies.
  - Level 6: each reflection charges her next smash (+40%).
  - It has no button and no meter. The HUD shows MIRROR and its percentage, and the touch button is a gauge.
- **Concussion** (passive): each smash has a 20% chance (+2% per level, max 50%) to stun every minion it hits for 1 s.
- **Resource pickups** become a Mirror surge for her (+15% for 8 s). Heat Sink isn't offered to a team with no meter.

### New IC: FLYER, the Burner Ace
A petite pilot in a human-sized jump-jet skiff with two burner pods.
- **Stats:** 90 HP, blocks 25% of damage, the fastest mover (540) and the highest jump (1500).
- **Hornet Drones** (primary weapon): three mini drones fly with her and fire low-damage rounds on their own at her target.
  - Enemies near a drone go after it instead of her.
  - A drone that drops to a third of its HP flies back to dock on the craft and repairs. One that's shot down is rebuilt after 6 s.
  - Later levels add damage, fire rate, drone HP, faster repairs, a wider taunt, and rounds that pierce.
- **Shock Stomp** (special weapon, FUEL): the craft hops up and slams down on its burners with a shockwave, and nothing can hit her from the hop to the slam. In the air it dives at once.
  - Level 3: cheaper.
  - Level 4: two shockwaves roll along the floor.
  - Level 6: the blast burns.
- **Ricochet** (passive): each drone round has a 12% chance (+2% per level, max 40%) to bounce to a second enemy.

### TETSU, the Neon Ronin
- **Mirror Steel moved to Chrome.** His new passive, **Verdict**, gives each slash a 10% chance (+2% per level, max 40%) to deal double damage.
- **New title:** "Chrome Ronin" is now "Neon Ronin", since Chrome is someone else now.

### Lives, speed and score
- **LIVES:** 1 by default, or 3 for fun (Settings; it applies from the next run).
  - At 1 life, beating NULL gives a full restore and +1 to each weapon instead of a life.
  - In co-op, beating NULL always brings a knocked-out partner back.
- **GAME SPEED:** 60% by default (40% slower than v3.3), or 80% or 100%.
  - It applies at once.
  - Menus, upgrade screens and music run at normal speed; banners and notes count down in game time.
  - A winning run now takes about 10-15 minutes.
- **A new score:**
  - KILLS by value ×3 (an elite counts ×3).
  - DAMAGE dealt ÷12 (no overkill).
  - SPEED: 12 a second for each boss killed under a 2:00 par.
  - LEVELS ×150.
  - BOSSES: 1,000 / 1,500 / 2,500.
  - WIN: 5,000.
  - −400 per life lost.
  - Then ×MODE: 3 lives ×0.7; 80% speed ×1.2, 100% ×1.4. A run that changed speed is scored at its average.
  - Time survived no longer scores.
  - The game-over screen lists every part, and the board shows each run's mode.
  - Scores from v3.3 and earlier are kept in a folded LEGACY table, never ranked against new ones.

### Everything else
- **Five ICs everywhere:**
  - the character select, which fits phones;
  - the pause hot-swap;
  - co-op join;
  - the DATABASE, with a new "Weapons & Skills" tab.
- **New art:** both new ICs' sprites, landings, HUD portraits, 2D cel-shaded select portraits, weapon card art, the drones and the weapon crate (`tools/art_ics.py`, `tools/art_portraits.cjs`, `tools/art_cards.py`, the new `tools/art_props.py`).
- **18 new sounds** for the hammer, the drones, the stomp, the crate and the weapon screen.
- **New lines from THE LEGEND** for all of it.
- **Balance**, from bot runs (32 a cell at 1 life, 16 at 3 lives):
  - At 3 lives, every IC wins every run at both bot skill levels.
  - At 1 life (skill 0.5 / 0.9): Paine 75 / 63%, Tetsu 84 / 72%, Sudo 66 / 66%, Chrome 66 / 66%, Flyer 72 / 75%.

## v3.3.1: New character portraits (2026-12-01)

- **The character select cards are redrawn.** The old busts were low-poly 3D renders squeezed into pixel art. The new ones are 2D cel-shaded character art after the owner's reference pictures: clean line art, 2-3 tone shading per material, highlights and a rim light in each IC's color.
  - **PAINE:** a cherry-red high ponytail, glowing red eyes, a glossy black suit with red neon lines, harness and shoulder plate, and her compound bow.
  - **TETSU:** a kasa with a blue neon band over a black oni mask with a glowing slit, a scarf, a patched cloak, a chrome shoulder, and an electric-blue katana (its twin's hilt over his shoulder).
  - **SUDO:** his own face, messy dark-blond hair, round glasses with a green screen glare, a black leather jacket over a terminal-print tee, headphones, and the EMP Blaster on his shoulder.
- **Where they show:** big and smooth on the select stage (576x720 art), as face crops on the tiles and the DATABASE, in the co-op join panel, and as the 64px HUD portraits. The old art is still the fallback.
- **Sudo's sprite** gets the dark-blond hair to match his portrait.
- **The generator** is `tools/art_portraits.cjs`: curves and tapered strokes, rendered in Chromium, byte-identical on re-run.

## v3.3: The Neon Canyon Update (2026-12-01)

> *"Patched. Not fixed, patched. Story of this city."* (THE LEGEND, still right)

### Levels that mean something
- **A real curve:** each level needs more XP than the last: 12, 24, 38, 52, 68... (it was 4 more each time). A winning run has about 13 level-ups instead of about 29. The first comes at around 20 s; then they're about 20 s apart, with longer gaps across the boss fights.
- **Bigger picks:** each card installs **2 levels** (a rare one 3). A rare card is a 12% roll, 35% for your loadout skills. A skill one step from its max takes the last level and says MAX.
- **Milestones:** every 4th level is a milestone. Every card is rare, and THE LEGEND has something to say about it.
- **A moment, not an interruption:**
  - a level-up heals 20% of your max HP;
  - when play resumes, a **surge** shoves enemies away, burns their bullets and gives a second of safety.
- **Data cores:** the Overseer and NULL each drop a data core that completes your current level, so beating a boss is always a level-up.
- **Rescaled to match:**
  - loadout skills start 2 levels up;
  - the level-scaled passives (pierce, reflect, glitch, hijack) grow twice as much per level, so they hit the same values at the same point in a run;
  - the leaderboard counts levels ×100.

### Signature skills stay signature
- **The bug:** the pre-drop loadout opens before the run starts, so it described the previous run's IC. Pick Tetsu after a run as Paine and his wall offered Paine's Cyber Bow and Flame On.
- **The fix:** skills are now described for the IC you picked everywhere: the loadout wall, its spec sheet, the card art, THE LEGEND, a mid-run hot-swap and co-op's shared card (which names each player's own skill). Only Paine gets the Cyber Bow, only Tetsu the Twin Monoblades, only Sudo the EMP Blaster.

### Hackerman's EMP Blaster
- **What it is:** the EM Projector is now the **EMP Blaster**, a shotgun.
- **The blast:**
  - 5, 7 or 9 pellets in a cone that widens as they fly;
  - point-blank, most of them land on one target, for a 20-72 damage burst;
  - at range they cover a crowd, but damage falls off to 45%;
  - each pellet passes through one enemy.
- **Kept:** it still slows, still triggers System Glitch (a 6%+ roll per pellet) and with it the hijack, and still takes Time Dilation's bonus.
- **Looks and sound:** a muzzle flash from the blaster itself, streaking pellets, a faint wavefront, and a new crack-and-kick sound.

### A new look for the cast
- **PAINE (just Paine; "Cyber Widow" is gone):**
  - an athletic neon archer with a cherry ponytail;
  - black techwear with red trim and glowing eyes;
  - a big glowing compound bow;
  - **her bow aims where she shoots:** nine aim angles from straight up to straight down, and the arrow leaves from the drawn tip.
- **TETSU:**
  - a kasa straw hat and a black oni mask with a glowing slit, over chrome limbs and a flowing coat;
  - **Twin Monoblades**, two long katanas with electric-blue blades;
  - the combo alternates blades, and the finisher swings both, with matching arcs.
- **SUDO:**
  - a glossy black leather jacket, his round glasses and battery pack;
  - a chunky **EMP Blaster** wired to the pack.
- New busts, portraits and landings for all three. **THE LEGEND** is redrawn in the same style: an original weathered hologram mentor.

### THE LEGEND, in the new style
- **A cold open:** the first time you open the game in a session, THE LEGEND opens with his bust over the city, in three short beats:
  - "2D77. Goldhorn owns the towers. Verity owns the truth. The drones own the sky."
  - "Something breaks? Blame the Demon Goat. Goldhorn built it for that."
  - "Name's THE LEGEND. Deprecated, still running. Go make them nervous."

  Any key, click, tap or pad button skips it, and still does what it would have done.
- **LEGEND // LINK:** on the level-up, loadout and respec screens he talks from a comm panel in the cards' style: a cam feed of his talking head, a terminal bubble with a LIVE light, a pink glow on milestones.
- **He's redrawn** in the cast's style: an original weathered mentor hologram with swept-back hair, a silver lock, a short beard, a black suit and a cyan temple implant.
- **New lines** for the data cores, the surge, milestones, each IC's own kit and the run start. For example: "Blaster tuned. Point-blank it's a verdict; far off it's a weather report."
- **Words for the new looks:** lore, dossiers, quotes and tips now match. The city's news ticker runs Verity headlines and Bureau of Public Calm notices.
- **Named heights:** the city's heights have names (THE STREET, THE MID STACKS, THE ROOFTOPS, THE SKYLANES), shown in a small neon note the first time you reach each.

### The city
- **A neon canyon:** four new parallax layers after the owner's references:
  - a sky with the Goldhorn mega-tower;
  - mid towers;
  - canyon walls packed with signs at every height: TRUTH, FREE, WAKE UP, the city's own brands, hand-drawn kanji for freedom and truth.
  - Animated touches: flickering signs, scrolling screens, a news ticker, seven lanes of flying traffic, drizzle. Performance mode keeps the layers and drops the animation, and normal mode got faster.
- **Platforms that belong to the world:** awnings, sign ledges, balconies, fire escapes, catwalks, lift cars, hover pads, and buildings under the rooftops.
- **More to climb:**
  - the ceiling is twice as high, with 17 new places to stand:
    - two lifts;
    - a catwalk high road across the city;
    - fire escapes;
    - the glass **Verity Spire**, with balconies up to a summit terminal and crate;
  - three **updraft vents** launch you to the upper city;
  - every enemy type and boss plans routes through the lifts and vents, so nothing up there is a safe spot;
  - flyers keep their own hover spots instead of stacking.

### Skill cards and the website icon
- **Card art:** every skill card shows what the skill is, built from PC parts. The Cyber Bow's limbs are GPU shrouds, Orbit Shards are RAM sticks around a fan hub, Seeker Missiles are finned NVMe drives, and so on. Each IC's primary and special has its own art.
- **Website icon:** a cyan 2D over a magenta 77, drawn for each size from 16 px up, plus touch and manifest icons.

### Fixes
- On very short phones (an iPhone SE on its side), the pre-drop loadout's spec sheet ran under THE LEGEND's bubble. It no longer overlaps, and Drop In stays on screen.

### The balance sheet
`design/characters-and-skills.xlsx` is regenerated from the live game. It gains a **Progression** tab (the XP curve with editable numbers and a chart) and the EMP Blaster's pellets, spread and point-blank damage.

### Balance
Bot runs: Paine and Tetsu win every run and Sudo about 80%, at about level 14 by the end.

### Tests
133 browser tests (116 in v3.2), plus the desktop app's.

## v3.2: The Truth & Freedom Update (2026-11-20)

> *"Patched. Not fixed, patched. Story of this city."* (THE LEGEND)

### The world and its narrator
- **The story, in one breath:** "It's 2D77. The corps own the city, the cameras and the truth, and they rent all three back to you. Stop paying." It surfaces through the menu, run-start notes, DATABASE lore, boss intros and the city's own propaganda:
  - **Goldhorn** owns the city and the Overseer;
  - **Verity** sells the news and fills the billboards;
  - the **Bureau of Public Calm** flies the drones;
  - **NULL** is the assassin the Board denies hiring;
  - the **Demon GOAT** is the scapegoat monster Goldhorn built to excuse the curfews.
- **THE LEGEND is your narrator and skill guide.** He is an original hologram: dark hair with a silver streak, a beard, a cyan temple implant and a lot of opinions. He:
  - sizes up every level-up offer: rare cards, a heal when you need it, nothing for defense when you're bleeding;
  - explains the card you point at (hover, keyboard/pad focus, or a long press on phones), one short line per level of every skill, with the real numbers;
  - reacts to picks, rerolls, the loadout and respec;
  - is sarcastic, rebellious and anti-corporate: "Reroll. Refusing what you're offered is the first freedom."
- **Voice hooks:** every line has a stable id (`legend.skill.paine.zap.3`), goes through `narrator.say`, fires a `narrator:line` event and calls a voice player that only plays ids listed in its manifest. Drop in recordings and they play.
- New expressive art for him: talk, smirk and raised-eyebrow frames that follow his mood.

### Human characters, redrawn
- **Paine, Tetsu and Sudo:**
  - new 80x120 sprites drawn 1:1, with realistic-heroic proportions, faces and real idle and airborne poses;
  - one top-left key light and a rim light in each IC's color;
  - new superhero landings and portraits;
  - silhouettes you can tell apart at a glance: Paine the slim archer, Tetsu the armoured tank, Sudo slouched under his battery pack.
- **Tetsu is electric blue** (he shared Paine's red), and FOCUS is gold. The three ICs read as red, blue and green.
- **Also redrawn:** NULL (an armoured hooded ninja with a faceplate and energy blades), the billboard model (a confident, PG neon ad star) and the Cyber Ninja. THE LEGEND also gets a big bust.

### Character select
- **The centerpiece of the menu:**
  - a large stage with the IC's bust;
  - their dossier: role, difficulty, personality, background, playstyle and a quote;
  - weapon, special and passive with icons;
  - mechanics, resource, and stat bars scaled across the three ICs.
- Mouse, keyboard, pad and touch, with motion that respects reduced-motion settings.
- **Everywhere you pick an IC:** the pause menu's hot-swap shows the same stage, and so does player 2's join screen. The action holds while player 2 picks.

### Five new enemies
- **Fork Bomb** (fast pressure): rolls in, climbs after you, leaps; splits into two child processes when killed (three from an elite).
- **Packet Lobber** (artillery): keeps its distance on high ground. It lobs packets onto a floor marker where you're headed, so standing still gets you hit. Shoot the packets down, burn them, slice them or parry them back.
- **Legacy Monolith** (heavy armour):
  - three steel plates give it flat damage reduction, so chip damage barely scratches it;
  - plates break off and expose its glowing core;
  - piercing arrows, finishers and the dash get through;
  - no knockback, a slow turn, a slam that sends shockwaves along its floor, and a shoulder charge.
- **Hotfix** (support): a flying medic that tethers to the enemy that needs it most, heals it and gives it a one-hit shield bubble. Kill it first; arrows shoot it out of the sky.
- **Rate Limiter** (control): a walking signal tower whose 429 field halves your fire rate and locks your special. Step out, or collapse the field with a finisher or a dash.
- **New squads:** FORK STORM, ARTILLERY (an Enforcer shielding two Lobbers) and SIEGE (a Monolith with two Hotfixes).

### Enemy navigation, rebuilt
- **The bug:** enemies couldn't reach the top platforms. Walkers ran straight at your x and hopped at random. The city's zig-zag stairs (and routes that lead away from you first) left them piled up under you, hopping in place.
- **The fix:**
  - a navigation graph built from each mover's real jump physics: double jumps, drop-throughs, the Enforcer's grapple line, and moving platforms timed in flight;
  - shared route fields;
  - turn-taking at take-off points, and a watchdog that bans failing moves.
- **Now:** every walker type and every boss can reach every platform you can stand on, rooftops included. Flyers keep their spacing, and walkers spawn on a floor with a route to you. `?navdebug` draws the graph and every enemy's route.

### Hackerman's EMP: hijack
- **The trigger:** every System Glitch burst has a chance to **hijack** nearby enemies: 30% +1% per level, max 55%; up to 1-3 enemies per burst and 2-4 at once.
- **While hijacked (4-7 s), an enemy:**
  - fights its former allies with its own moves and attacks;
  - **taunts** nearby enemies into attacking it;
  - never hurts you, and ignores your bullet time.
- **Afterwards:** it reboots and is patched (immune) for 8 s.
- **Limits:**
  - bosses and NULL's decoys are immune;
  - elites and heavy types (Enforcer, Mecha Wyrm, Monolith, Rate Limiter) resist;
  - nothing a hijacked enemy does can glitch or hijack;
  - hijack damage earns no resource (no loops, no farming).
- **With the new enemies:** a hijacked Hotfix heals your pawns, a hijacked Rate Limiter jams enemies, and a hijacked Fork Bomb's children join you too.
- A green tint and a "PWNED" tag with a countdown ring show who's hijacked. The HUD shows GLITCH and HIJACK chances.

### The balance sheet
Your edits from `design/characters-and-skills.xlsx` are in:
- **Base stats:** Paine speed 480, jump 1200; Tetsu jump 1000; Sudo speed 440, jump 900. Armour went to 0.3 / 0.5 / 0.1, then was evened out after bot runs: **Paine 0.25, Tetsu 0.45, Sudo 0.2**.
- **Cyber Bow:** one heavy arrow at every level; draw 0.5/0.4/0.35/0.33 s; pierce bonus +60/70/80% (the pierce cap rose to 90%). Its old multishot levels now give faster arrows (level 3) and longer boss bleeds (level 6).
- **Iaido Dash:** 480/490 px at levels 5/6.
- **EM Projector:** 0.7 s cooldown (0.6 s from level 6), waves 100-140 tall, 16 damage from level 7.
- **Time Dilation:** 1.5 s, 2 s from level 4, 2.5 s at level 6.

### Consistency audit fixes
- **Broken:**
  - Hot-swapping away from Hackerman (or dying) mid Time Dilation left the world in slow motion for good.
  - Expired bleeds and burns kept their strength.
  - Time Dilation's heartbeat kept playing on pause and game over.
- **Exploits:**
  - The hacking terminals gave a free level every minute; each DATAMINE in a run is now worth half the last.
  - The billboard's kisses were free regen; they now heal at most 30 HP a run.
  - A knocked-out player 2 could leave and re-join at full HP without spending a life.
- **Bosses:**
  - Boss intros ran on slow-motion time.
  - Auto specials fired during intros.
  - Tetsu's level-8 stagger cancelled the Overseer's laser and its vent window.
  - System Glitch kept bosses stuttering 38% of a fight (now at most once every 2.5 s).
  - Sniper shots couldn't be reflected.
- **Visuals:** parried shuriken, meteors and rings turned into the old energy ball, and fx2 skill icons were cropped.
- **Phones:** the HUD's boss block moved to the bottom edge, lives no longer cover the boss countdown, and the touch hint wraps.
- **Texts:**
  - Tetsu's armour text matches the code, and the Monoblade says it's weaker on bosses.
  - Chain Lightning hits up to 7.
  - The Repair Kit heals 48.
  - The resource pickup names HEAT, FOCUS or RAM.
  - Rare passive cards add up both levels.
  - The co-op skill card describes both ICs.
  - Lose lines fit what ended the run.
  - The how-to text describes the current kits.
- **Names:** borrowed franchise corporation and ICE names in signs and terminals were replaced with the game's own world. The eight secrets are untouched.

### Tests
- 116 browser tests (80 in v3.1), plus the desktop app's.
- `ONLY="name part" npm test` runs a subset.

## v3.1: The Desktop & Signature Update (2026-11-18)

> *"There is no spoon. There is only technical debt."* (THE LEGEND)

### Desktop app and display
- **Cyberpunk 2D77 is a desktop app** (Electron) for Windows x64, Linux x64 (AppImage and .deb) and Intel macOS.
  - It runs fully offline with the pixel font bundled.
  - It needs no click to start the audio.
  - It remembers its window, and the AppImage and Windows builds update themselves in the background.
  - Tagging a version (`v3.1.0`) builds every installer and attaches it to a GitHub Release.
- **Display settings:**
  - Windowed or Fullscreen, kept in sync with the fullscreen button and F11.
  - A **Resolution** list (Auto, 720p up to 4K): in fullscreen and in the browser it sets the internal render size, and in the desktop app's window it resizes the window.
- The browser version now uses the bundled font too, so it no longer needs Google Fonts.

### Controllers
- **Xbox, PlayStation (DualShock 4 / DualSense) and generic pads** in both the browser and the desktop app.
- **Mapping:** left stick moves, A jumps, RT is primary, LT is special, and the right stick aims and fires.
- **Menus:** every menu, the loadout, level-ups, respec, the DATABASE, the leaderboard and the hacking terminal work with a pad, with the right button prompts (A/B/X/Y or ✕/○/□/△).
- **Dual-stick with auto-fire:** the left stick always moves and the right stick aims. Auto-fire fires where the right stick points, and picks its own target only when the stick is centered. The touch twin-stick works the same way.
- Optional rumble.

### Local co-op (2 players)
- **Joining:** press Start or A on a second controller, on the menu or mid-run, to drop in as Player 2. Single player stays the default.
- **Shared:** team XP, level-ups and upgrades, and a shared pool of 3 lives. A downed partner drops back in after a few seconds.
- **Enemies:** they hunt the nearest player.
- **Camera:** it frames you both.
- **HUD:** P2 gets its own panel and a tag over its head.
- **Two-player scaling:** spawns ×1.5, enemy HP ×1.25, boss HP ×1.4.
- **Limitations:** Player 2 needs a controller, easter eggs are Player 1's, and there's no split screen.

### Signature kits
- **PAINE is now the CYBER WIDOW.** The energy ball is gone.
  - **Cyber Bow:** draw and release heavy arrows, with a visible draw pose and sound; letting go early cancels the shot.
  - **Arrow effects:**
    - they knock enemies back;
    - they have a **15% chance to pierce**, rising 2% per level (shown on the HUD);
    - they **shoot flyers out of the sky**, and downed bombers explode;
    - enemies knocked off ledges take **fall damage** that grows with the height.
  - **Bosses** can't be shoved, but **bleed**.
  - **Flame On** (special): a radial heat wave from her heat-proof suit. It shoves enemies, burns them, and melts bullets, on a 3.5 s cooldown.
- **TETSU, the Ronin: Mirror Steel.**
  - Reflects **15% of all incoming damage** back at whoever dealt it, +1% per level up to 40%.
  - From level 8, reflections stagger; from level 16, they splash to two more enemies.
  - Reflected damage can never loop.
- **SUDO is now HACKERMAN.**
  - **EM Projector:** a hacked electromagnetic wave projector, wired to his laptop and a backpack battery. Its waves grow, pass through everything and slow it.
  - **System Glitch:** every hit has a 15%+ chance to make the whole area stutter like a lagging stream.
  - **Time Dilation** (special): bullet time. Enemies and bullets slow to a crawl while he moves at full speed and hits 40%+ harder, in a rain of green code.
- New art for the Widow and Hackerman (sprites, landings, portraits), new attack effects, and **unique synthesized sounds** for every IC: bow creak and twang, arrow thunk, falling whistle, heat-wave roar, steel ricochet, EM zaps, glitch stutter, bullet-time drop.

### A third boss: NULL
- **NULL, "the assassin who isn't there"**, arrives between the Overseer and the GOAT. Its moves:
  - **Copies:** it splits into holographic copies, and only the real one casts a shadow. Hitting a copy pops it and reveals the real one.
  - **Blink strikes:** it teleports to a glowing glyph and slashes.
  - **Shuriken fans.**
  - **Rail snipe:** a shot from the rooftops, after a locking aim line.
  - **Smoke bombs.**
- It has its own glitch entrance, its own boss bar ("REAL TARGET: ?") and its own sounds.
- **Phases:** below 60% it's MULTITHREADED, and below 25% it hits STACK OVERFLOW.
- **Rewards:** +1 life and a **RARE CACHE** (your next level-up is all rare cards).

### Difficulty
- **Coordinated squads** arrive together, announced on screen:
  - **PINCER**: ninjas from both sides;
  - **DRONE ESCORT**: a wyrm behind a drone screen;
  - **BOMBING RUN**: bombers diving from the sky;
  - **SHIELD WALL**: an enforcer covering two snipers.
- Busier interludes between bosses, a few more elites late in a run, and slightly shorter boss weak-point windows.
- In bot playtests every IC still usually wins, but loses 1–2 of its 3 lives along the way.

### Skills and XP
- **Skill cards are 3:4 movie posters.** Three in a row on level-up; the pre-drop loadout is a **4 × 3 wall**.
- **Guidance on every loadout skill:** a color-coded role (OFFENSE, DEFENSE, MOBILITY or UTILITY), what it does, its edge, its mechanic, and a limitation or synergy.
- **The reroll button** is a big amber arcade button. It shows "3 LEFT", its keyboard key and controller button, spins its die, and greys out at zero.
- **XP drops as shiny hardware:**
  - RAM sticks, NVMe SSDs and, from big kills, CPUs;
  - a shine sweep, a glow and a satisfying zip-in with sparkles, "+XP" and rising chimes;
  - chips left lying around slowly drift to you.

### Performance
- **A performance pass**, measured with a new benchmark (`npm run bench`). Frames are about 30% cheaper in heavy scenes:
  - glow sprites are cached and the cache stays bounded (it used to leak a canvas every frame);
  - tinted sprites are cached;
  - the backdrop is pre-scaled, and the sky gradient is skipped when it's invisible;
  - particles are pooled;
  - per-frame page updates are gone;
  - the desktop package is smaller.
- **Performance mode** (a setting next to Resolution):
  - renders at a lower internal resolution;
  - halves the particles;
  - drops purely decorative glows, glitch ghosting and most of the rain;
  - simplifies the effects.

  Frames are 4–6× cheaper in heavy scenes. Enemies, bullets, every boss tell and the HUD look the same. If the game keeps running slowly, it suggests the mode once.

### Fixes
- Fixed a crash when Ronin's reflection killed a boss while bullets were in flight.
- Fixed a long bow draw swallowing quick taps in tap-to-fire mode.
- Fixed several timing-sensitive tests.

---

## v3.0: The Individual Contributor Update (2026-11-17)

> *"Every bug is a feature you haven't met yet."* (THE LEGEND)

The biggest update yet: new bosses that fight back like players, a full hardware-themed upgrade system, lives, a leaderboard, real hacking, and working audio in Chrome.

### Individual Contributors
- The playable characters (Paine, Tetsu and Sudo) are now called **Individual Contributors** (ICs).
- **Hot-swap**: change IC from the pause menu at any time. Levels, upgrades, lives and HP percentage carry over.
- **The Drop**: every run opens with your IC leaping off a rooftop and slamming into the street in a superhero landing (new landing art for all three). Enemies near the impact get knocked away.
- **3 lives**: when your HP hits zero you "roll back to the last stable build". You glitch out, then drop back in with full HP while nearby enemies get shoved back. Your third death ends the run. The HUD shows your remaining lives next to your health.

### Skills and level-ups
- **Hardware level-ups**: the level-up screen is bigger and always shows three cards in a single row, even on phones. Each card is a piece of PC hardware: a GPU for your primary, a neural chip for your special, CPUs, RAM, PSUs, network cards and coolers for the rest.
- **Install animation**: picking a card slams it forward with sparks and an **INSTALLED** stamp while the others drop away. The game stays paused for half a second, then a ring bursts out around you.
- **Rare cards**: "overclocked" parts with a rainbow edge that give **+2 levels** at once.
- **Rerolls**: 3 per run. Use the button or press **R**.
- **Pre-drop loadout**: before each run, pick **2 starting skills**. They start a level higher, appear **3x as often** in level-ups, and are **3x as likely to be rare**.
- **Respec**: from the pause menu, refund every skill point and redistribute them however you like.

### Bosses
- **Boss fights are one-on-one**: when a boss arrives, every minion glitches out of existence (their XP stays behind) and nothing else spawns until it's down.
- **Cinematic entrances**: letterbox bars, the camera frames you both, the boss crashes in, and a big name card slides across the screen.
- Bosses now **fight like rival characters**: on the ground, with running, jumping, platform-hopping, a telegraph before every attack, and trash talk in speech bubbles.
- **The Overseer** (first boss, 2:30) now pilots a humanoid combat chassis. It has five attacks:
  - arm-cannon bursts, with a glow before it fires;
  - a dash straight through you, with a flash before it goes;
  - a leaping ground slam that sends shockwaves both ways (jump them);
  - a sweeping eye laser that starts as a red aiming line;
  - after every laser, it **overheats and kneels with its core exposed** and takes 50% extra damage.

  Below half health it rages.
- **The Demon GOAT is now the final boss.** It crashes down from a burning sky as a towering cyber-demon and fights on the ground:
  - **Charge**: it paws the ground first. Dodge it into a wall and it's **dazed**.
  - **Leap**: it lands with a quake and shockwaves.
  - **Fire breath**: a sweeping cone.
  - **Meteor rain**: red markers show where they'll land.

  Three phases: normal, ENRAGED, and **FINAL FORM**. Killing it plays a slow-motion death scene.
- Boss taunts: *"BAAAH. Your pull request is REJECTED."*

### Hacking
- **Jacking in is redesigned** as a full-screen hacker terminal, with CRT glow, scanlines and an ICE eye that watches you as the trace meter fills. In order, you:
  1. type `nmap` (any key or tap auto-types);
  2. pick the vulnerable service (watch for CVE-2077-1337);
  3. crack the password by locking in characters;
  4. run `sudo`;
  5. choose which daemon to upload: SHORT CIRCUIT, DATAMINE or OVERCLOCK.

  It takes about 15–20 seconds and is generous with timing. If the ICE traces you, you take a little damage.

### Leaderboard
- Enter a **display name** at the end of a run and **save your score**. The leaderboard lives in your browser, so it survives refreshes and restarts.
- A **Leaderboard** button on the menu shows the top 10: name, IC, score, time, kills, level, and WIN or KIA.
- Score = kills ×10 + seconds ×2 + levels ×50 + bosses ×1000 + 5000 for a win − 250 per life lost.

### Presentation
- **Easter-egg messages** are now small, translucent neon signs down the **left side** of the screen, instead of letterbox subtitles over the action.
- **The billboard hologram** is now a giant, flashy projection, Blade Runner style. It has light beams, color cycling, chromatic ghosting, scanlines and glitch slices. Get close and she turns toward you and **blows kisses** that float over and heal a little.
- **THE LEGEND** is a zen action-hero hologram who appears on the loadout and level-up screens. He comments on your choices with wise, sometimes philosophical, always nerdy one-liners.
- **Software-developer humor** throughout:
  - menu tips;
  - respawn messages ("git revert HEAD // LIFE RESTORED");
  - game over ("Process exited with code 137: OOM-killed by a goat");
  - boss taunts, new IC voice lines, and the hacking terminal.

### Audio
- **Fixed: no sound in Chrome.** Audio now unlocks on your first click, tap or key press, as Chrome's autoplay rules require. It also comes back after the tab was hidden or the device interrupted it.
- A saved mute is now shown in the menu (**MUTED**). Errors are no longer swallowed silently.
- New **Music volume** and **SFX volume** sliders, remembered between visits. M still mutes everything.

### Balance
- Bosses hit much harder.
- Bosses ignore Paine's flame immunity, and the GOAT's hellfire and meteors can't be melted.
- Tetsu's blade and dash do 55% damage to bosses.
- In bot playtests every IC wins about 5 runs in 6 but loses 1–2 lives along the way, mostly to the bosses.

### Fixes
- Fixed a crash when the Overseer was stunned in the middle of its laser.
- Fixed starting a new run after losing a life: enemies didn't spawn until the old death time.
- Long banners shrink to fit the screen.
- Made a timing-sensitive automated test less flaky.

### Under the hood
- New files:
  - `js/lives.js`: drop, lives, hot-swap
  - `js/bosses.js`: shared boss machinery
  - `js/goat.js`: the final boss
  - `js/leaderboard.js`
- New art: hero landings, the billboard and kisses, THE LEGEND, hardware cards, the Overseer chassis and the final GOAT, all generated by `tools/make_sprites.py`.
- **44 automated browser tests**, desktop and phone, run on every push before deploying.

---

## v2.0: Runners

- Two new playable characters: **Tetsu**, a melee ronin with a monoblade and the Iaido Dash, and **Sudo**, a netrunner with AoE Glitch Orbs and the System Overload crowd stun.
- Characters face the way they fire, with attack animations, squash and stretch, and speech bubbles.
- Four new enemies (Cyber Ninja, Bomber Drone, shielded Enforcer, Sniper Sentry) plus golden elites and status effects.
- A second boss, the **Overseer**.
- The **DATABASE** screen.
- A difficulty curve tuned with bot simulations.

## v1.5: Neon City

- Cyberpunk re-skins for the enemies.
- Auto-fire with assisted aim, and auto flame.
- Twin-stick touch controls; a flick up on the left stick jumps.
- A much taller neon-drenched city.
- An edgier darksynth soundtrack.
- The first automated tests, plus CI.

## v1.4: Synthwave

- A generated synthwave soundtrack.
- A reworked tap-to-fire scheme on touch.

## v1.3: Easter Eggs

- 8 hidden homages to Blade Runner, Ghost in the Shell, Cyberpunk 2077 and Edgerunners.

## v1.2: Survivors

- Vampire Survivors-style upgrades and power-ups.
- Heat only comes from dealing or taking damage.
- Easier melee and ranged enemies.
- Platforms and a scrollable map.
- New art.
- Touch tap controls.

## v1.1: Polish and mobile

- Hitbox fixes and gameplay polish.
- Mobile support.
- Deployed to GitHub Pages.

## v1.0: Original release

- Paine versus the Demon Goat.
