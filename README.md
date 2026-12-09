# Cyberpunk 2D77
*(don't sue me ProjectRed)*

**▶ Play it: https://jonathanjiwu.github.io/Cyberpunk-2D77/**
(old site: https://cyberpunk-2d77.netlify.app)

It's 2D77. The corps own the city, the cameras and the truth, and they rent all three back to you. Stop paying. **Cyberpunk 2D77** is a side-scrolling action platformer with a Vampire Survivors-style run. Each run goes like this:

1. Pick an **Individual Contributor** (IC) and two starting perks.
2. Drop into the city with a superhero landing.
3. Fight off hordes of enemies that drop XP chips. Every level-up lets you install one of three hardware upgrades (perks).
4. At **2:30** the **Overseer** arrives. Next comes **NULL**, the assassin who isn't there. Once it falls, the **Demon GOAT** comes for the final fight.
5. Your IC's two **weapons** level up only when a boss falls and from rare **weapon crates**.

You have **1 life** (3 with the LIVES setting), and the game runs at 60% speed unless you speed it up (GAME SPEED). The game plays on desktop (keyboard and mouse, or a game controller) and on phones and tablets (touch).

## What's new in v3.4: The Arsenal Update
- **Weapons:** each IC's primary and special are now weapons. They're no longer level-up cards: they level up after the Overseer and NULL fall (PRIMARY +2, SPECIAL +2 or BOTH +1) and from the rare black-and-gold **WEAPON CRATE** (+1). Level-ups and the loadout offer 9 skills.
- **Two new ICs:**
  - **CHROME, the Ironclad**: a slow, heavy bruiser with a hydraulic hammer that smashes an area and can stun. Her special weapon, Mirror Steel, is always on: 15% of the damage she takes goes back to the attacker.
  - **FLYER, the Burner Ace**: a pilot in a jump-jet skiff, the fastest IC with the highest jump. Three Hornet Drones fight for her, draw enemy fire and dock to repair. Her special weapon is Shock Stomp.
- **Tetsu, the Neon Ronin**, trades Mirror Steel for **Verdict**: slashes can land for double damage.
- **1 life by default** (3 lives is a setting), and **GAME SPEED** runs at 60% by default (80% and 100% are settings).
- **A new score** from kills, damage, boss-kill speed, levels, bosses and the win, times your mode, with a breakdown at the end of each run. Old scores stay on a LEGACY board.

v3.6 calls the level-up upgrades **perks**: six now, each card worth one level (they climbed too fast), with the attack perks parked to come back as IC upgrade paths. The pause menu's Restart picks them again. Every IC turns to your aim and has their own hurt voice, and every enemy sounds like what it's made of. Flyer's drones fight on their own and her craft has a nose gun. Paine's run keeps pace with the ground, and her crouched bow follows the aim. v3.5.3 to v3.5.6 brought Flyer's and Hackerman's painted art, his lower crouch and his blaster following the aim. v3.5.1 polishes how it plays: the camera holds still while you fight and looks ahead the way you run, the big hits land with a beat of hit-stop, a faint rim light keeps your IC readable in a crowd, and crouching by a data terminal no longer jacks you in mid-fight. v3.5 adds a **crouch**: hold down on the ground to duck and fire low and level, straight into a Glitch Crawler (Paine crouches now, the rest of the cast as their crouch art lands), plus art kits for the rest of the cast and a plan for Paine's bow at all 9 aim angles. v3.4.1 re-imports Paine's new art through the new art importer and adds a design directory for every other piece of art (art/README.txt). v3.3 brought the XP curve, signature skills, the EMP Blaster shotgun, the cast's new look and the neon canyon city; v3.2 the Goldhorn story and THE LEGEND as narrator, the character select, enemy navigation, five new enemies and the hijack. Full details are in **[PATCH_NOTES.md](PATCH_NOTES.md)**.

## Individual Contributors

| IC | HP | Primary | Special (resource) | Style |
|---|---|---|---|---|
| **PAINE** | 110, blocks 25% of damage | Cyber Bow | Flame On (HEAT) | Precision archer. Draw and release one heavy arrow at a time, aimed wherever she's looking (her bow and arms follow the shot): it knocks enemies back and usually pierces (15% + 4% per level + the bow's 60-80% bonus, max 90%). Arrows shoot flyers out of the sky, and enemies knocked off ledges take fall damage. Bosses can't be shoved but bleed. Flame On is a radial heat wave from her heat-proof suit: it shoves, burns and melts bullets, on a short cooldown. |
| **TETSU** // Neon Ronin | 150, blocks 45% of damage | Twin Monoblades | Iaido Dash (FOCUS) | Masked melee. Two long glowing katanas: a three-hit combo that alternates blades and a 360° shield-breaking finisher with both; swings parry bullets. The dash slices through everything and leaves him guarded. **Verdict**: every slash has a 10% chance (+2% per level, max 40%) to deal double damage. The blades and the dash are weaker on bosses. |
| **SUDO** // Hackerman | 95, blocks 20% of damage | EMP Blaster | Time Dilation (RAM) | Electronic warfare. A hand-built EMP Blaster wired to his backpack battery: a shotgun of 5-9 pellets that slows what it hits, in a cone that widens with distance (point-blank it all lands on one target; at range it covers a crowd for less). **System Glitch**: each pellet that hits has a 6%+ chance to make the whole area stutter, and each glitch burst can **hijack** nearby enemies (30%+ per burst): for 4-7 s they fight their former allies and draw their fire. Bosses are immune. Time Dilation is bullet time: the world slows to a crawl while he moves at full speed and hits 40%+ harder, in a rain of green code. |
| **CHROME** // Ironclad | 180, blocks 40% of damage | Piledriver | Mirror Steel (passive) | Heavy melee, the slowest IC. A hydraulic hammer: a slow wind-up (she slows down), then a smash that hits everything near the impact, for 60% on bosses. **Concussion**: each smash has a 20% chance (+2% per level, max 50%) to stun every minion it hits for 1 s; bosses never stun. **Mirror Steel** is always on, with no button or meter: 15% of the damage she takes goes back to the attacker (20%, 25%, 35% as it levels); later levels stagger minions, splash to 2 more enemies and charge her next smash. Resource pickups become a Mirror surge. |
| **FLYER** // Burner Ace | 90, blocks 25% of damage | Hornet Drones | Shock Stomp (FUEL) | A pilot in a jump-jet skiff: the fastest IC and the highest jump. Three mini drones fly round her and fight on their own; fire, and they shoot where you aim along with her craft's light nose gun. Enemies near a drone go after it, and a hurt drone docks on the craft to repair (one shot down is rebuilt after 6 s). **Ricochet**: each round has a 12% chance (+2% per level, max 40%) to bounce to a second enemy. Shock Stomp hops, dives and slams down on the burners with a shockwave, and nothing can hit her from the hop to the slam. |

Each IC has their own:
- sprite, attack animations and hero landing;
- portrait and voice lines;
- two **weapons**: 8 levels for the primary, 6 for the special. They level up only after the Overseer and NULL fall (PRIMARY +2, SPECIAL +2 or BOTH +1) and from the rare **weapon crate** (+1): a black-and-gold case that drops from about 1 kill in 250 (elites and breakable crates far more often), at least 50 s apart, with one guaranteed after 110 s without. A maxed weapon is swapped for a supply cache (heal and XP).

Swap ICs from the pause menu at any time: levels, upgrades, lives and resource carry over.

## Features
- **A tall, scrolling neon city**:
  - parallax skylines and flying-car traffic;
  - rooftops to climb and rain-slick reflections;
  - one-way and moving platforms, lifts, a catwalk high road, fire escapes and the glass Verity Spire, up a sky twice as high;
  - updraft vents that launch you to the upper city (enemies ride them too);
  - breakable supply crates, with the best ones up high.
- **Thirteen kinds of enemies**, joining as the run goes on:
  - Glitch Crawlers, Chrome Reapers, Security Drones and Mecha Wyrms;
  - Cyber Ninjas: wind up, then dash;
  - Bomber Drones: arm, then explode;
  - Enforcers: riot shield, so hit them from behind, stun them, or break the guard;
  - Sniper Sentries: laser sight, then a fast shot;
  - Fork Bombs: roll in fast and split into two child processes when killed;
  - Packet Lobbers: artillery that lands where you're headed (watch the floor marker; shoot the packets down);
  - Legacy Monoliths: flat armour from three plates that break off; piercing arrows, finishers and the dash get through;
  - Hotfixes: medic drones that heal and shield the enemy that needs it most (kill them first);
  - Rate Limiters: a 429 field that halves your fire rate and locks your special until you step out or break it.

  Walkers climb, drop through floors and route across the whole city to reach you (`?navdebug` draws their routes).

  Golden elites hit harder and drop more XP.
- **Three bosses that fight like rival ICs**, on the ground, with telegraphed attacks, trash talk and cinematic entrances (letterbox plus a name card).
  - When a boss arrives, every minion derezzes, leaving its XP behind, and nothing else spawns until the boss is down.
  - **The Overseer**:
    - runs and double-jumps onto rooftops;
    - fires arm-cannon bursts and dashes through you;
    - leaps and slams the ground (jump the shockwaves);
    - sweeps its eye laser, then overheats and kneels with its core exposed.
  - **NULL** // the assassin who isn't there: glitch fragments converge into a cyber-ninja, which splits into holographic copies. Then it:
    - fights among its copies: only the real one casts a shadow; hitting a copy pops it and reveals the real one;
    - blinks out and reappears where a glyph glows, behind you (a slash) or above you (a plunge);
    - throws fans of shuriken at different speeds;
    - double-jumps onto a rooftop and fires a rail shot down a telegraphed aim line;
    - vanishes in smoke and relocates.

    Below 60% it makes more copies; below 25%, STACK OVERFLOW: chained blinks, then a core dump. Beating it gives a life back (at 1 life: a full restore and +1 to each weapon) and a **RARE CACHE**: every card of your next level-up is rare.
  - **The Demon GOAT** (final boss) crashes down from a burning sky. Then it:
    - charges (make it hit the wall and it's dazed);
    - leaps and quakes the ground;
    - breathes fire;
    - calls down meteors.

    Three phases, the last one "FINAL FORM", and a proper death scene.
- **Lives**: 1 by default, or 3 with the LIVES setting. Dying with a life to spare rolls back to your last stable build and drops you back in.
- **Hardware level-ups**:
  - three cards in a row, each a piece of PC hardware (GPU, CPU, RAM, PSU, network card, cooler);
  - installing one plays a short animation while the game pauses for half a second;
  - each card installs one level, a rare one two;
  - 3 rerolls per run.
- **Pre-drop loadout**: pick 2 starting perks. They start a level up and appear 3x as often (and 3x as likely rare) in level-ups. The pause menu's Restart opens it again.
- **Respec** from the pause menu: refund every perk point and spend them again (weapons keep their levels).
- **Your IC's 2 weapons** (see above) and **6 perks**: Cyber Heart, Servo Legs, Magnet Coil, Nano Armor, Heat Sink and Overclock. The three attack perks (Orbit Shards, Seeker Missiles, Chain Lightning) are parked: they'll come back as the Ronin's, Flyer's and Hackerman's own upgrade paths.
- **Power-ups** from crates and enemies: health, heat cell, Overdrive (rapid fire), Shield, Magnet and an EMP blast.
- **Heat / Focus / RAM / Fuel**: each IC's special runs on a resource that only builds up when you deal or take damage. It never refills on its own. (Chrome's special is passive and needs none.)
- **Jacking in** is a real-feeling hack. In a full-screen terminal you:
  1. nmap the network;
  2. exploit the vulnerable service;
  3. crack the password;
  4. sudo;
  5. upload the daemon of your choice.

  All the while the ICE traces you.
- **Leaderboard**: enter a display name at the end of a run. Scores, with time, kills, level, IC, mode and result, are saved in your browser and survive refreshes and restarts. The end of each run shows how its score adds up, and scores from before v3.4 stay on a separate LEGACY board.
- **THE LEGEND**, a burned-out hologram rebel, narrates the menu, the run start and the loadout, level-up and respec screens: he sizes up every offer, explains each card (point at it, or hold it on a phone) and has an opinion about your pick. Every line has a stable id and a voice hook (`js/narrator.js`) for future voice acting.
- **The DATABASE** screen lists every IC, enemy and boss, then the weapons and the perks on tabs of their own. Enemies and bosses stay encrypted until you meet them.
- **Feel**: your IC faces the way they're firing. Standing, they turn to where you aim (the mouse, the aim stick or a finger), and Paine's bow and Hackerman's blaster follow it between shots. You get attack animations, squash and stretch, dust, muzzle flashes and speech bubbles. The big hits (one you take, an elite or boss going down, a hammer smash, a finisher, a slam) land with a split second of hit-stop. The camera looks ahead the way you run and holds still while you fight, and it doesn't bob when you jump around a rooftop. A faint rim light in your IC's colour keeps you readable against the neon.
- **Software-developer humor** throughout: tips, respawns, game over screens, bosses, ICs and the Legend.
- **Music**: "Neon Inferno", an original darksynth soundtrack generated live in the browser, which gets nastier during boss fights. The original "Disconnected" track is still available.
- **Audio**: every IC has their own hurt sound, and every enemy sounds like what it's made of when it's hit and when it dies (a shield, a burn, a heavy blow and a hacked enemy add theirs). It starts on your first click, tap or key press, recovers when the tab is hidden, and has music and SFX volume sliders.
- **Optional assists**: auto-fire with assisted aim, and auto special.
- **Screens**: it scales to any screen size, portrait or landscape, with fullscreen where available and a resolution setting (lower runs faster).
- **Desktop app** for Windows, macOS and Linux (see [Desktop app](#desktop-app)). The web version needs no internet once loaded either: the font is bundled.
- **8 hidden easter eggs** (see below).
- **185 automated browser tests** run before every deploy, plus 6 tests that play the packaged desktop app.

## Settings
These are on the start and pause menus and remembered between visits.

| Setting | What it does |
|---|---|
| Individual Contributor | Paine, Tetsu, Sudo, Chrome or Flyer. On the start screen, or in the pause menu to hot-swap mid-run. |
| Lives | 1 (default) or 3, for the next run. 3 lives scores ×0.7. |
| Game speed | 60% (default), 80% or 100%: how fast the whole game runs. It applies at once; faster scores more (×1.2, ×1.4). |
| Loadout | The two starting perks you pick on the pre-drop screen. |
| Auto-fire | Your primary attack fires on its own at the nearest enemy, leading moving targets. It prefers a boss unless a minion is right on top of you. Aiming yourself overrides it. |
| Manual aim (touch) | Twin-stick or Tap, when auto-fire is off. |
| Auto special | When you have enough of your resource: Paine's Flame On fires when enemies or bullets get close, Tetsu dashes into nearby enemies, Sudo's Time Dilation kicks in against crowds, bullet storms or a boss when he's hurt, and Flyer stomps a crowd or rides out a laser or a volley. It waits while a boss makes its entrance. |
| Music | Darksynth (generated) or Original. |
| Music / SFX volume | Sliders from 0 to 100. M or the speaker button still mutes everything. |
| Rumble | Controller rumble on hits and hero landings. Shown while a pad is in use. |
| Display | Windowed or Fullscreen, kept in sync with the fullscreen button at the top right. In the browser it uses the browser's fullscreen (hidden on iPhones, which have none), and a page always opens windowed. In the desktop app it is the real window, also on F11, and it is remembered. |
| Resolution | Auto, or 1280x720 up to 3840x2160 (4K). In the browser and in fullscreen it is the game's internal render size: the picture still fills the screen, so a lower one runs faster and a higher one looks sharper. Auto matches your screen, up to 1080p. In the desktop app's windowed mode it also resizes the window to that size, shrunk to fit your screen. The line under it says what it does and the size the game is rendering at. |
| Performance mode | For slower computers and phones: fewer effects and, with Resolution on Auto, a lower render size. See [Performance](#performance). |

## Controls

**Keyboard and mouse**

| Action | Keys |
|---|---|
| Run | A / D or ← / → |
| Aim | W / S or ↑ / ↓ (combine with A / D for diagonals) |
| Jump | Space (again in the air to double jump; S + Space, or S twice quickly, drops through a platform) |
| Crouch | Hold S or ↓ on the ground: a shorter hitbox, no running (A / D turn you round) and a level shot from low down that hits a Glitch Crawler head-on. A mouse shot aimed steeply stands you up to fire. Paine crouches now; until an IC's crouch art lands, S aims down as before. |
| Primary attack | J (hold to keep attacking) or left click (aims at the cursor) |
| Special | K or right click: Paine's Flame On, Tetsu's Iaido Dash (a right-click dash goes toward the cursor), Sudo's Time Dilation, Flyer's Shock Stomp. Chrome's Mirror Steel is always on. |
| Level-up cards | 1 / 2 / 3, arrows + Enter, or click. **R** rerolls (3 per run). |
| Menus | The arrow keys move between the buttons of the title, pause and game-over screens and the loadout; Enter or Space presses one. |
| Pause | P or Esc. The pause menu has Respec and the IC hot-swap. |
| Mute | M |
| Show hitboxes | B (or open the page with `?debug`) |

**Touch**

| Control | What it does |
|---|---|
| Left stick (left half of the screen) | Run. Flick up to jump, and again in the air to double jump. Hold down to crouch (Paine for now); flick down twice on a platform to drop through. |
| Twin-stick (right half) | A second stick: push it in a direction to aim and fire that way. |
| Tap (right half) | Tap to fire toward that exact spot. Keep your finger down to rapid-fire, and drag to aim. |
| SPECIAL (bottom-right corner) | FLAME ON, DASH, SLOW-MO or STOMP. The ring shows your heat, focus, RAM or fuel. |

## Controllers
Plug in a pad (USB or Bluetooth) and press any button. A toast confirms it (**CONTROLLER CONNECTED: Xbox**) and every prompt switches to that pad's buttons. It uses the standard Gamepad API, so it works the same in Chrome, Edge and the Electron app.

**Supported pads**
- **Xbox** 360, One and Series pads (XInput), and any pad that reports itself as one.
- **PlayStation** DualShock 4 and DualSense.
- **Generic** USB and Bluetooth pads. A pad without the browser's "standard" mapping gets a fallback: axes 0/1 run, axes 2/3 aim (3/4 on six-axis pads, whose triggers sit on 2 and 5), and buttons 0-3 are the face buttons.

| Action | Xbox | PlayStation | Generic |
|---|---|---|---|
| Run | Left stick or D-pad | Left stick or D-pad | Left stick or D-pad |
| Jump (again in the air to double jump) | A | ✕ | 1 |
| Crouch (Paine for now) | Hold down | Hold down | Hold down |
| Drop through a platform | Down + A, or down twice quickly | Down + ✕, or down twice quickly | Down + 1, or down twice quickly |
| Primary attack | RT (or RB, X) | R2 (or R1, □) | R2 (or R1, 3) |
| Special | LT (or LB, B) | L2 (or L1, ○) | L2 (or L1, 2) |
| Aim and fire that way | Right stick | Right stick | Right stick |
| Pause and resume | MENU | OPTIONS | START |
| DATABASE (from menus) | VIEW | SHARE | SELECT |

**Menus**: every screen works with a pad. The D-pad or left stick moves a neon focus ring, A selects, B goes back, Y rerolls the level-up cards, and LB / RB switch the DATABASE tabs. Start starts a run on the title screen, drops in from the loadout, and pauses or resumes. The right stick scrolls long panels. In the hacking terminal, A types (hold it to keep typing) and locks, and the D-pad picks. On the game-over screen, A on **Save score** saves the prefilled name (or an anonymous one), so there's no typing.

**Auto-fire**: the two sticks stay independent. The left stick only moves. While you push the right stick, it aims and fires that way; once it's centred, auto-fire picks the target again. The touch twin-stick works the same way.

**Rumble**: taking damage and hero landings rumble the pad. Turn it off with the Rumble setting, which shows while a pad is in use. Losing player 1's pad mid-run pauses the game.

**More than one pad**: the first pad you use is player 1, alongside the keyboard and touch. Another pad pressing Start or A joins as player 2 (see [Local co-op](#local-co-op-2-players)).

**For developers** (`js/gamepad.js`):
- `padPrompt("A")` returns the label for the pad in use (`"A"`, `"✕"` or `"1"`), or `null` when the player isn't on a pad.
- `<body>` gets `pad-xbox`, `pad-ps`, `pad-generic` or `pad-none`, following the last-used input device.
- Elements with `data-pad="Y"` are relabelled automatically, and `window` gets a `padchange` event when the device changes.
- `gamepads.slots`, `gamepads.read(slot)`, `gamepads.onJoinRequest = (padIndex) => {}` and `gamepads.onSlotPoll = (screen, dt) => {}` are the hooks `js/coop.js` uses.

## Local co-op (2 players)
Optional: with one player nothing changes. A second player joins with a controller and you fight side by side on one screen.

**Joining**
- Press **Start** or **A** on a second controller (MENU / OPTIONS, A / ✕).
  - On a menu, player 2 is ready: a toast confirms it, a **P2** tag marks their IC on the cards, and they drop in with player 1 when the run starts.
  - Mid-run, a join panel opens at the top right. Left / right picks an IC, A or Start drops in (after 12 seconds it drops in by itself) and B backs out. Player 2 falls in next to player 1 with the hero landing.
- Player 2 starts as a different IC from player 1. To change it later, pause and pick an IC card **with player 2's pad**: a hot-swap applies to the player whose controller clicked it.
- Keyboard plus one controller? Pause and pick **Pad to P2**. Player 1 keeps the keyboard, mouse and touch, and the pad becomes player 2's.
- **P2: Leave** (pause menu, game-over screen or title menu) takes player 2 out. Their pad can join again at any time.

**Controls**: player 1 keeps the keyboard, mouse, touch and pad 1. Player 2 uses only their own pad, with the same layout: left stick run, right stick aim and fire, A jump, RT / LT primary and special, Start pause. Either pad can drive the menus, including the level-up cards.

**Rules**
- **Shared by the team**: XP, levels, perks and weapon levels (one level-up screen, and one weapon screen whose PRIMARY / SPECIAL upgrade each player's own IC), the rerolls, respec and the lives.
- **Per player**: IC, HP, resource, stats, power-ups and specials.
- **Lives**: a downed player drops back in after 3 seconds, spending a life from the team's pool. With no life left to spend they're out until the team gets one back (beating NULL always brings a knocked-out partner back), while the other fights on. The run ends only when both are down with no life left.
- **Enemies** go after the nearest player (a boss commits to its target for a few seconds). Contact, shots, bomber blasts, shockwaves, the Overseer's laser and NULL's slashes and rail shot hit whichever player they reach. Chrome's reflection, Paine's Flame On, Hackerman's specials and Flyer's drones work per player (each Flyer has her own three). Time Dilation slows the enemies for both players, but only Hackerman gets its damage bonus.
- **Pickups**: XP chips fly to the nearest player, and a power-up goes to whoever touches it. Beating a boss heals both players.
- **Difficulty**: enemies spawn 1.5x as fast, up to 1.25x as many at once, with 1.25x HP. Bosses have 1.4x HP, rescaled if player 2 joins or leaves mid-fight. These were tuned with bot runs: each player takes about the damage a solo player does, the team loses about as many lives, and boss fights take about as long.
- **Camera**: it frames both players. Neither can walk out of view: whoever walks away is held at the edge. Climbing far above the other player is capped, and a player stranded high above their partner for 1.5 seconds is pulled down next to them.
- **HUD**: player 2's panel at the top right (portrait, HP, resource and passive), P1 / P2 tags over the heroes, and cyan / amber outlines.
- **Leaderboard**: co-op runs are marked **2P**.

**Limitations**
- Two players at most, and player 2 needs a controller: there is no second keyboard or touch player.
- The easter eggs, jacking in, and the chrome they give (Mantis Blades, the katana, Sandevistan, camo) are player 1's. Jacking in pauses the run for both.
- The assists (auto-fire, auto special) and the rumble setting are shared.
- On the title menu the first pad used is always player 1's, so joining there needs two pads. With one, use **Pad to P2** from the pause menu.
- One shared screen, no split screen.

**For developers** (`js/coop.js`): the game was written around one global `player`, with `stats`, `input`, `intro` and the hero effect arrays (`playerShots`, `missiles`, `slashFx`, `heatWaves`, `kitFx`...) next to it. Those are now `let` bindings, and each player has a context with its own copies. `withPlayer(ctx, fn)` points the globals at a player while a per-player system runs. `forEachPlayer(fn)` loops over every player, and `eachTarget(fn)` over the players an attack can reach. Enemies think with their target bound (`coopTargetFor`). Outside those calls the globals are player 1's, so single player runs the same code paths as before. `upg` and `progress` stay global: they are the team's.

## How a run works
1. Press **Start**, pick your two loadout perks, and **Drop In**. Your IC leaps off a rooftop and lands in the street.
2. Enemies come from both sides, more of them and tougher as time goes on. New types join along the way: Fork Bombs at 0:35, ninjas at 0:45, wyrms at 1:00, Packet Lobbers at 1:10, bombers at 1:20, Hotfixes at 1:40, enforcers at 1:50, Rate Limiters at 2:05, snipers at 2:20 and Legacy Monoliths at 2:45. Elites get more common.
   - From 0:55, **coordinated squads** arrive together, announced on screen:
     - **PINCER**: ninjas from both sides;
     - **DRONE ESCORT**: a wyrm behind a drone screen;
     - **BOMBING RUN**: bombers diving from the sky;
     - **SHIELD WALL**: an enforcer covering two snipers.
3. Kill enemies to drop XP, which lands as shiny hardware: RAM sticks, NVMe SSDs and, from the biggest kills, CPUs. Walk near it to pull it in. Anything left lying around for a few seconds slowly drifts toward you. Each level needs more XP than the last (about 13 level-ups in a winning run). A level-up pauses the game and offers three perks, each worth a level (a rare one 2; every 4th level is a milestone where all three are rare); reroll if you don't like them. It also heals 20% and releases a surge that shoves enemies and burns bullets. The Overseer and NULL drop a data core that completes your level.
4. Break crates for power-ups. Crates come back after a while. Now and then a kill (more often an elite or a crate) drops a black-and-gold **WEAPON CRATE**: grab it for +1 to your primary or special weapon. A gold arrow at the screen's edge points to one off screen.
5. At **2:30 the Overseer** arrives. Beat it and you get a breather (and some HP back) and a **WEAPON UPGRADE**: PRIMARY +2, SPECIAL +2 or BOTH +1.
6. 35 seconds later **NULL** materializes. Beat it for another weapon upgrade, the RARE CACHE and a life back (at 1 life: a full restore and +1 to each weapon).
7. 35 seconds after that the **Demon GOAT**, the final boss, crashes down. Destroy it to win.
8. If your HP hits zero with a life to spare, you drop back in with full HP. With no life left (the default: you have only 1), the run is over.
9. The score adds up kills (by enemy value), damage dealt, how fast each boss fell (against a 2:00 par), levels, bosses and the win, minus 400 per life lost, times your mode (3 lives ×0.7; game speed 80% ×1.2, 100% ×1.4). The game-over screen shows every part.

## Difficulty
The curve is tuned with bot runs that play full games for each IC, with auto-fire and auto special on and basic dodging.
- **The pressure ramps up** until the Overseer, and again in the interludes after each boss: faster spawns, tougher enemies, new types and golden elites.
- **Bots** (perfect aim, clumsy dodging) win every run with every IC on 3 lives. On 1 life, the default, they win about 2 runs in 3 (66-84% depending on the IC and the bot's skill), and most losses come at the Overseer, fought with level 1-2 weapons.

**Learn the tells:**
- **The Overseer**: its cannon glow, the flash before a dash, and the red laser line.
- **NULL**: the shadow (only the real one has one), the violet glyph where it will reappear, the glint before a shuriken fan, and the aim line turning white before the rail shot.
- **The GOAT**: pawing the ground, crouching before a leap, a glowing mouth, and the red markers where meteors will land.
- **Shockwaves**: jump them.

## Easter eggs
Cyber City hides 8 secrets, little homages to the cyberpunk classics: *Blade Runner*, *Blade Runner 2049*, *Ghost in the Shell*, *Cyberpunk 2077* and *Cyberpunk: Edgerunners*.
- The start and pause menus track the ones you've found across runs.
- Tap an undiscovered icon for a hint.
- When you find one, a small neon sign lights up on the left side of the screen.

<details>
<summary>Spoilers</summary>

- **Tears in Rain**: stand completely still in the acid rain for a few seconds.
- **Interlinked**: stand still under the giant billboard hologram (or hold Up) to look up at her. Get close and she blows you kisses, which heal a little.
- **Mantis Blades**: hold Down at the RIPPERDOC booth (not while you're firing) to install arm blades that auto-slash.
- **Katana**: ride the highest moving platform in the arena. It parries enemy shots back.
- **Sandevistan**: get 77 kills in a run. When you're badly hurt, time slows down.
- **Ghost in the Shell**: dive from a rooftop all the way down to the street for thermoptic camo.
- **Jack In**: hold Down at a data terminal (not while you're firing: the prompt says CEASE FIRE) and hack it before the ICE traces you, then pick your daemon.
- **To the Moon**: run to the far east end of the street.

</details>

## Tests
Run `npm install`, then `npm test`. This plays the game in headless Chromium, on desktop and an emulated phone, through 185 tests:
- controls, auto-fire and auto special;
- the pre-drop loadout and hero landing;
- perk weighting, rare cards, rerolls and the half-second install pause;
- respec, the LIVES setting (1 or 3, in solo and co-op) and the IC hot-swap;
- every IC's kit, facing and fire-plus-flame;
- the new enemies;
- all three bosses (entrances, no minions, the Overseer's vent, NULL's copies, blinks, shuriken, rail snipe and rewards, the GOAT's phases) through to a win;
- the DATABASE;
- the leaderboard (names, saving, persistence, keyboard safety);
- the hacking terminal on keyboard and phone;
- real audio under Chrome's autoplay policy, and the volume sliders;
- easter eggs, the billboard and the soundtrack;
- the touch controls, including the twin-stick with auto-fire on;
- game controllers (mocked pads): connecting, play, auto-fire with two sticks, every menu, the hacking terminal and the button prompts;
- local co-op (mocked pads): joining mid-run and on the menus, independent movement and kits, the camera, nearest-player targeting, hits on the right player, shared lives and respawns, a shared level-up, all three bosses;
- the bundled font (no internet, canvas text waits for it) and the display settings: fullscreen in sync with the HUD button, a refused fullscreen request, resolution, persistence and the phone layout;
- Performance mode: it persists and applies live, the slow-frame tip, far fewer expensive canvas calls in a heavy scene, and a frame-time check in both modes;
- enemy navigation: every walker type and every boss reaches a player on every platform (including the top rooftop and the moving ones), 15 walkers on one route, flyers, a long soak with no stuck enemies;
- the five new enemies and their interactions, Hackerman's hijack (caps, immunities, expiry, co-op, a soak), THE LEGEND's lines (one for every card level, numbers checked against the stats, the voice hook, the bubble fitting every screen), the character select, the new art and its fallbacks, and the audit's regressions;
- v3.4: weapons out of the card pool, the weapon screen after each boss and the weapon crate (drops, pity timer, pickup, maxed weapons), GAME SPEED applied only to the frame clock, the new score and its breakdown, the LEGACY board, Chrome's Piledriver, Concussion and Mirror Steel, Tetsu's Verdict, Flyer's drones (formation, fire, taunt, every enemy attack path, docking and repair) and Shock Stomp, five ICs on every menu, and the new art with its painted stand-ins;
- the art pipeline: `tools/art_import.cjs --check` and `--roundtrip` on Paine's spec, the roundtrip on a planned layout (Tetsu's new sheet: the rows today's file has compared, the rest named, not failed), the import reproducing the committed images (her landing row included), the arrow leaving the drawn arrowhead at all 9 aim angles, her Flame On, hurt and victory frames mirrored when she faces left, and her painted bust filling the select stage and the co-op card.
- v3.5.1: the camera holding still between two crowds, turning when you run and not bobbing on a rooftop; crouch-firing by a data terminal or the Ripperdoc never jacking you in (CEASE FIRE) while a calm hold still does; hit-stop on the real clock only (never in update()), skipped for chip damage, once per gap in a stream of hits, and every heavy hit that calls it; the rim light in its own tint cache, off in co-op and at alpha 0.
- v3.5.2: controls kept through a boss's entrance and the landing (a thumb on the touch stick runs her the moment the lock ends, a tap isn't saved up), an analog stick's wobble or a tap of down before landing not dropping you through, a touch flick's jump height, the run cycle's pace and pausing on a click away; the arrow keys in menus, a pad's button prompts and a touchscreen laptop's mouse; the Overseer's laser telegraph, chain jumps and missiles staying on screen, the missile blast's push, orbit shards on glitched enemies and no shots let go off screen; a level-up waiting out a boss's entrance, the DATA CORE flying to you before the weapon screen, a reroll with no other cards, the pick delay and held-key repeats; a boss still taking your hits during its entrance (its HP counts on them), the squad timer waiting out a boss fight, spawns near the street's ends, a shot-down bomber sparing you and an EMP BLAST not stunning bosses; the game-over and Drop In guards, a pad direction held as a level-up opens, Tetsu's dash toward the cursor and a mouse chord; and the reduce-motion shake.
- v3.5.3: Flyer's painted art in play: her HUD faces (the command while her drones fire, Shock Stomp, hurt, victory) from her own strip, her hurt, victory and landing rows mirrored facing left, a stomp over a hurt, her crouch rows with the burner glow and dock, the 48x36 drones (smaller docked), her win painting, and the importer's round trip on a sheet with its own transparency.
- v3.5.4: Sudo's painted art in play: his HUD faces (the blast, Time Dilation, hurt, victory) from his own strip, his hurt, victory and Time Dilation rows mirrored facing left, the special row playing once as Time Dilation starts, his crouch rows with the blast leaving the lowered emitter (standing and crouched, both hit), his landing row in the shared sheet, his win painting, and an IC on a sheet without crouch rows still not crouching.
- v3.5.5: Sudo's lower crouch: the crouch frames about the crouched hitbox's height (83 px at most, the antenna included), the enter frame between them and the idle, the crouch blast's emitter low but clear of the street, and the delivered sheet kept.
- v3.5.6: Sudo's blaster follows the aim: his aim sheet (13 aims × 5 frames, the level row his painted attack pixel for pixel, the feet still); a blast at 7 aims in both facings (its row, the mirror, the muzzle it leaves, the pellets' heading, the readout on the barrel); the hold on the live aim while fire is held (a mouse behind him turns him round), none while running on the ground, the hold after a blast, auto-fire keeping it up, the crouch rows, and the level rows when the aim sheet is missing.
- v3.6: the perks (six on offer, a level a card, the parked attack perks never offered and a saved loadout holding one falling back, Restart opening the loadout to pick them again, the Weapons and Perks tabs); each IC's own hurt sound, the enemies' hit and death sounds by what they're made of and how the hit landed, and no hit sounds on the perk screens; Flyer's drones fighting on their own, her nose gun (the muzzle, turning round, not in the dive) and the drones' HP, size and spread; Paine's run (20 fps, the bob, a puff where the foot lands) and her crouch aim rows (the row and the arrow at 3 aims in both facings, a level arrow hitting a Glitch Crawler, standing up past the band); every IC turning to the aim (the mouse and its linger, the stick, running, mid-attack) with Paine's bow and Hackerman's blaster on it; a double jump no longer switching on the camo while a rooftop dive still does; and THE LEGEND's loadout bubble keeping one size on phones held sideways.

`ONLY="part of a test name" npm test` runs just the matching tests (`ONLY="a|b"` runs either). `SHARD=2/4 npm test` runs every 4th test from the 2nd, so the suite can be split across machines: CI runs the 4 shards at once (`.github/workflows/pages.yml`), about a minute and a half each instead of one five-minute run.

## Art pipeline
The art is being replaced, piece by piece, by new painted art in the style of Paine's. Each artwork has a design directory, `art/<category>/<id>/` (Paine's is `art/characters/paine/`):
- `BRIEF.txt`: what to paint, the source images and their layouts, what the game needs and the checklist;
- `spec.json`: the importer's recipe, from the source images to the files in `img/`;
- `templates/`: layout guides for each source image (cells, poses, ground lines, the character's height, facing, the background colour), made from the spec;
- `source/`: the new source images.

Sudo's directory, `art/characters/sudo/`, is a standalone kit that can be handed to an artist on its own (his art from it is in the game since v3.5.4, the crouch row redone in v3.5.5; it describes the delivered look; since v3.5.6 his blaster's aims are built from his painted firing frame by `tools/sudo_aim_rig.py`). Besides those four, it holds:
- `README.txt` (start here); its `BRIEF.txt` needs no other file;
- `PROMPTS.txt` and `CHECKLIST.txt`;
- `check_delivery.py`, which checks a delivery's numbers (Python 3 and Pillow);
- `reference/`: his palette, the game's effects round him and his retired look;
- `INTEGRATION.txt`: the import, the code and the tests.

Paine's crouch shot aims up, level and down (v3.6) on stand-in rows, `img/paine/paine3-crouch-aim.png`. `tools/paine_crouch_aim.py` builds them from her own frames (her standing aims set on her landing's squat) until her painted crouch row lands (`art/characters/paine/BRIEF.txt`).

`tools/art_import.cjs` turns a directory's sources into the game's images: it keys out the flat background, finds each pose (whole, even if it crosses a grid line, without its neighbours' slivers), scales each sheet by one factor, puts the feet on the baseline (jumps stay lifted), mirrors the left-facing rows, fills a row from a stand-in (`"else"`) until its new source image is painted, can rewrite one region of a shared sheet and nothing else, crops portraits and busts, and writes small PNGs (or WebP for opaque paintings). It prints the code fields to update, such as Paine's arrow anchors.

| Command | What it does |
|---|---|
| `npm run art -- art/characters/paine` | Import: write the directory's images into `img/` (no directory: every one with sources) |
| `npm run art:check` | Check every spec and list which source images are there |
| `npm run art:templates` | Write the layout templates |
| `npm run art:roundtrip` | Prove a spec before its art exists: paint today's images into its layout and import them back |
| `npm run art:paine` | Import Paine's art |

`art/SPEC.txt` documents the spec format and the workflow, `art/README.txt` the directories and their status, and `art/STYLE.txt` the target style. Nothing in `art/` ships: the website and the desktop app take `img/`.

GitHub Actions runs the same tests on every push and only deploys if they pass. The desktop app has its own tests, see [Desktop app](#desktop-app).

## Performance
**Performance mode** (on the start and pause menus) is for slower computers and phones. Everything you need to read a fight looks the same: enemies, bullets, telegraphs (laser lines, NULL's glyphs and aim lines, meteor markers, wind-ups), hit flashes, boss tells and the HUD. It cuts the rest:
- **Resolution**: with Resolution on Auto it renders at two thirds of your screen's pixels across, up to 720p. A resolution you pick yourself is kept.
- **Particles**: half as many per burst, at most 90 at once (instead of 260), and fewer damage numbers.
- **Glows**: no decorative ones (street lamps, signs, platform under-glow, street reflections, boss auras, the moon), and no glitch ghosting on enemies.
- **Backdrop and weather**: no stars or flying traffic, and a third of the rain without splashes.
- **Effects**: a plainer billboard hologram, XP chips without their glow, shorter Time Dilation code rain, lighter Flame On rings, and cheap flat overlays instead of full-screen gradients for the hit flash and bullet time.

If frames stay slow (under about 45 fps for 5 seconds of play), the game suggests Performance mode, once.

The normal mode got faster too, with the same look. The backdrop photo is scaled once instead of every frame, the sky, haze and building shading come from cached gradient strips, and the sky gradient is skipped on the street, where it is invisible. Tinted sprites (hit flashes, stuns, ghosts) are cached, and glow sprites no longer pile up a new canvas every frame for animated colours. Particles are recycled, and the neon notes are painted once. The touch SPECIAL button only touches the page when its state changes.

**Benchmark**: `npm run bench` plays heavy scenes in headless Chromium in both modes: a late-game swarm, each boss (the Overseer's laser, NULL with copies, the GOAT's meteors and fire breath), Hackerman's Time Dilation, Paine's Flame On, and rain with the billboard. For each it prints per-frame update, render and raster times (mean / p95 / worst), the expensive canvas calls per frame (gradients, shadow blur, text, images, save/restore, new canvases) and the allocation rate. Options:
- `--scene=swarm,goat` and `--mode=normal|perf`;
- `--viewport=1280x720`, `--frames=300`, `--repeat=3` (medians);
- `--baseline=<another checkout>` runs an older copy side by side and prints before → after;
- `--sites` (top allocation sites), `--profile` (CPU time per function), `--ablate=drawRain` (stub a function out to see what it costs), `--json=out.json`.

Headless Chromium has no GPU, so "raster" is the software pixel cost; compare runs from the same machine.

## Installation and setup
1. Clone or download the repository.
2. Open `index.html` in a browser, or serve the folder with any static server (for example `npx serve .` or `python3 -m http.server`) for the best audio on mobile. Nothing is loaded from the internet: the font is in `fonts/`.

Or install the desktop app from the [Releases](https://github.com/JonathanJiWu/Cyberpunk-2D77/releases) page.

## Desktop app
The same game, packaged with Electron as a desktop app for Windows, macOS and Linux:
- it works offline;
- audio starts without a click;
- it remembers the window's size and position, and fullscreen;
- the menu has a **Quit** button;
- keys: **F11** fullscreen, **Ctrl+Q** quit. There is no menu bar (macOS keeps its usual app menu).

Settings, the leaderboard and the window state live in the app's own data folder, separate from the browser's: `~/.config/Cyberpunk 2D77` (Linux), `%APPDATA%\Cyberpunk 2D77` (Windows), `~/Library/Application Support/Cyberpunk 2D77` (macOS). Its log is `logs/main.log` in there.

**Run it from the source**

```sh
npm install
npm run desktop
```

In development, F12 (or Ctrl+Shift+I) opens the developer tools and Ctrl+R reloads.

**Build the installers.** They appear in `dist/`, named with the version and architecture:

| Command | Builds | Build it on |
|---|---|---|
| `npm run dist:linux` | `Cyberpunk-2D77-3.1.0-linux-x86_64.AppImage` and `Cyberpunk-2D77-3.1.0-linux-amd64.deb` (x64) | Linux |
| `npm run dist:win` | `Cyberpunk-2D77-3.1.0-win-x64.exe`, an NSIS installer (x64) | Windows (elsewhere it needs Wine) |
| `npm run dist:mac` | `Cyberpunk-2D77-3.1.0-mac-x64.dmg` (Intel x64) | macOS |
| `npm run dist` | the installers for the system you are on | |
| `npm run pack:linux` | just the unpacked app, `dist/linux-unpacked/cyberpunk-2d77` (the quickest, for testing) | Linux |

Only the game goes in: `index.html`, `style.css`, `js/`, `img/`, `sound/`, `fonts/` and `desktop/`, not the tests, tools or `art/`. The icon, `desktop/icon.png`, is Paine's portrait, made by `python3 tools/make_icon.py`.

**Test the packaged app.** `npm run test:electron` builds `dist/linux-unpacked` and plays it with Playwright, under `xvfb-run` when there is no display. It checks that:
- the menu renders offline with the bundled font and no console errors;
- the page has no Node.js and no devtools;
- audio runs without a click;
- a run starts (Start, loadout, Drop In) and takes input;
- fullscreen, F11 and the resolution apply live and stay in sync with the HUD button;
- everything comes back after a relaunch;
- Quit closes the app.

If there is an AppImage in `dist/` (from `npm run dist:linux`), it is launched too, with the update check running offline. `node tests/electron.test.cjs` tests an existing build, and `node tests/electron.test.cjs --dev` tests `npm run desktop` instead.

**Release a version**
1. Bump the version: `npm version 3.1.0 --no-git-tag-version`, then commit.
2. Tag it and push the tag: `git tag v3.1.0 && git push origin v3.1.0`. The tag must match `package.json`.
3. `.github/workflows/desktop.yml` then:
   - builds the installers on Linux, Windows and macOS (Intel);
   - smoke-tests the packaged Linux app;
   - attaches the installers to the tag's GitHub Release, on the [Releases](https://github.com/JonathanJiWu/Cyberpunk-2D77/releases) page. Tags with a `-` (`v3.1.0-beta.1`) become pre-releases.

   Run it by hand from the Actions tab to only build: the installers are then under that run's **Artifacts**.

**Updates.** The AppImage and the Windows version check the GitHub Releases a few seconds after they start. A newer version downloads in the background and installs when you quit. There are never any pop-ups. Offline or failed checks are only logged. The .dmg and the .deb don't update themselves: download the new version from Releases. (macOS only installs signed updates, and the .deb belongs to your package manager.) Set `CP2D77_NO_UPDATE=1` to turn updates off.

**Unsigned builds.** The repository has no code-signing certificates, so:
- **Windows**: SmartScreen may say "Windows protected your PC". Choose *More info*, then *Run anyway*.
- **macOS**: the app isn't signed or notarized. Right-click it and choose *Open* the first time, or run `xattr -dr com.apple.quarantine "/Applications/Cyberpunk 2D77.app"`.

To sign, add the certificates as repository secrets (`CSC_LINK` and `CSC_KEY_PASSWORD`; for macOS notarization, also `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID`), pass them to the build step, and remove `CSC_IDENTITY_AUTO_DISCOVERY: "false"` from the workflow.

**Security.** The game page runs sandboxed, with context isolation and no Node.js. It only sees `window.desktop`: display mode, window size and quit. It only loads files from the game folder (served as `app://cp2d77/`, with a strict Content-Security-Policy), and it can't navigate away or open windows.

## Deploying (GitHub Pages)
- The workflow in `.github/workflows/pages.yml` publishes the game to GitHub Pages on every push to `main`. You can also run it by hand from the Actions tab.
- Pull requests run the tests and a build check only.

## Code structure

| File | What's in it |
|---|---|
| `index.html` | The page, menus, level-up, loadout, respec, hacking terminal, leaderboard and touch controls |
| `style.css` | Responsive layout, menus, hardware cards, terminal, leaderboard and touch controls |
| `js/config.js` | Balance numbers, the weapon upgrade and weapon crate rules, the perks (and the parked attack perks), power-ups and the map layout |
| `js/database.js` | The DATABASE: ICs (stats, kits, voice lines, lore), enemy types, bosses (HP, taunts), each upgrade's hardware look, and all the jokes. **Start here to tweak characters and enemies.** |
| `js/core.js` | Canvas, asset loading, drawing helpers (cached glows, tinted sprites, gradient strips), visual effects and `perfMode()` |
| `js/sound.js` | Web Audio unlock (autoplay rules), music and SFX volume buses, sound effects, and the original mp3 soundtrack |
| `js/music.js` | The generated darksynth soundtrack and the music setting |
| `js/synthfx.js` | Procedural sound effects (every IC, enemy, boss, pickup and UI sound), synthesized live; open the game with `?sounds` for a sound lab |
| `js/input.js` | Keyboard, mouse, joysticks, buttons, tap gestures and settings |
| `js/gamepad.js` | Game controllers: pad types, deadzones, gameplay mapping, menu navigation, button prompts, rumble and player slots |
| `js/world.js` | Platforms, crates, updraft vents, the street and the shared platformer physics |
| `js/city.js` | The neon canyon backdrop (parallax layers, flickering signs, screens, traffic, drizzle) and the platforms' structures; `js/cityart.js` is generated data saying where its animated bits sit |
| `js/pickups.js` | XP chips, power-ups and the weapon crate |
| `js/player.js` | Movement, jumping, stats, the arrow/EM/shot projectiles, damage to the player (with Chrome's reflection, each IC's hurt sound), the parked attack perks' mechanics, turning to your aim and drawing the hero |
| `js/heroes.js` | Tetsu's blade, dash and Verdict, plus facing, animation, effects and speech bubbles for every IC |
| `js/lives.js` | The rooftop drop and hero landing, lives (the LIVES setting) and the IC hot-swap |
| `js/kits.js` | The signature weapons: Paine's aiming bow and Flame On, Hackerman's EMP Blaster shotgun, System Glitch and Time Dilation, Chrome's Piledriver, Concussion and Mirror Steel, and the enemy effects they cause (downed flyers, fall damage, bleeding, glitch stutter, stun) |
| `js/flyer.js` | Flyer's kit: the Hornet Drones (formation, fire, taunt, docking and repair, and the hooks that let every enemy attack hit them), her nose gun, Ricochet and Shock Stomp |
| `js/icart.js` | Painted stand-ins for Chrome's and Flyer's art (sheets, drones, portraits, busts) in the same layouts, used only when their images haven't loaded |
| `js/coop.js` | Local co-op: player contexts and binding, joining and leaving, targets, shared lives, the camera leash and player 2's HUD |
| `js/nav.js` | Enemy navigation: a platform graph per kind of mover (built from real jump physics), cached route fields, and the walker controller (`?navdebug` draws it) |
| `js/enemies.js` | The spawn director, enemy AI, status effects and enemy shots |
| `js/enemies2.js` | The v3.2 enemies: Fork Bomb, Packet Lobber, Legacy Monolith, Hotfix and Rate Limiter, and their squads |
| `js/hijack.js` | Hackerman's hijack: who can be turned, the HIJACK numbers, team-aware attacks, taunts and the PWNED tag |
| `js/bosses.js` | Shared boss machinery: cinematic entrances, minion derez, grounded movement, shockwaves, speech and the name card |
| `js/overseer.js` | The Overseer, the first boss |
| `js/null.js` | NULL, the second boss |
| `js/goat.js` | The Demon GOAT, the final boss |
| `js/upgrades.js` | XP, levels, hardware cards, the weapon upgrade screen, rerolls, the pre-drop loadout and respec |
| `js/narrator.js` | THE LEGEND: his lines (with stable ids), moods, the `narrator:line` event and the voice hook |
| `js/secrets.js` | The easter eggs, the billboard hologram, the hacking terminal and the neon notes |
| `js/codex.js` | The DATABASE screen |
| `js/select.js` | The character select stage (menu, pause hot-swap and player 2's join screen) |
| `js/leaderboard.js` | What a run did (kills by value, damage, boss times), its score and breakdown, name entry and the leaderboard panel with the LEGACY board (saved in localStorage) |
| `js/render.js` | Drawing the scene and the HUD |
| `js/main.js` | Game state, menus, layout, the camera, hit-stop and the main loop (where GAME SPEED applies) |
| `tests/game.test.cjs` | The automated browser tests |
| `tools/make_sprites.py` | Generates the original pixel art in `img/` |
| `tools/art_import.cjs` | The art importer: `art/<category>/<id>/spec.json` and its source images into the game's images (`npm run art`, `art/SPEC.txt`) |
| `art/` | The art's design directories: briefs, specs, templates and source images (not shipped) |
| `tools/art_ics.py` | Renders the ICs' sprites and landings (Tetsu's and Chrome's; Paine's, Sudo's and Flyer's old ones, which it no longer writes over their painted art) from small posable 3D models; needs Pillow and numpy |
| `tools/art_npcs.py` | Draws NULL, the billboard model and the Cyber Ninja |
| `tools/sudo_aim_rig.py` | Builds Hackerman's aim sheet, `img/hackerman-aim.png` (his EMP Blaster at 13 aims, straight up to straight down, his arms on it), from his painted firing frame: a 2D rig of the art, posed and scaled like the importer; prints the muzzle and readout anchors for `js/database.js` (needs Pillow and numpy) |
| `tools/paine_crouch_aim.py` | Builds Paine's crouch aim rows, `img/paine/paine3-crouch-aim.png` (her crouch shot aimed up, level and down, both facings), from her own frames: her standing aims set on her landing's squat, on her sheet's palette; prints the arrow anchors for `js/database.js` (needs Pillow and numpy) |
| `tools/art_portraits.cjs` | Draws the ICs' character select portraits (2D cel-shaded art from curves, rendered in Chromium): `img/bust-<id>.png` and the 64px `img/portraits3.png` (Paine's, Sudo's and Flyer's busts are the fallbacks for their painted ones; a full run keeps Sudo's and Flyer's imported `portraits3.png` cells) |
| `tools/art_legend.py` | Renders THE LEGEND (talking head and bust) with `art_ics.py`'s pipeline |
| `tools/art_city.py` | Paints the city's parallax layers, signs, structures and flying traffic (needs Pillow and numpy) |
| `tools/art_enemies.py` | Draws the five v3.2 enemies |
| `tools/bench.cjs` | The performance benchmark (`npm run bench`) |
| `js/display.js` | The display settings (fullscreen, resolution, Performance mode and its slow-frame tip) and the desktop app's Quit button |
| `fonts/` | Press Start 2P, bundled so the game needs no internet |
| `desktop/main.js` | The desktop app (Electron): the window and its saved state, keys, serving the game, auto-update |
| `desktop/preload.js` | The small `window.desktop` API the page gets in the desktop app |
| `tests/electron.test.cjs` | Tests that play the packaged desktop app |
| `tools/make_icon.py` | Makes the desktop app's icon, `desktop/icon.png`, from Paine's portrait |
| `tools/art_cards.py` | Draws the perk and weapon card art, `img/cards.png`: each one pictured, built from PC parts |
| `tools/art_props.py` | Draws the weapon crate (`img/weapon-crate.png`); Flyer's old Hornet Drones only into a preview folder (her painted ones are in `img/drones3.png`) |
| `tools/art_favicon.py` | Draws the website icon (`img/favicon.ico`, the touch and web-manifest icons) and `img/site.webmanifest` |
| `.github/workflows/desktop.yml` | Builds the desktop installers and attaches them to a release |

**Leaderboard score** (v3.4) = (kill value ×3 + damage dealt ÷12 + 12 per second each boss fell under a 2:00 par + levels ×150 + bosses 1,000 / 1,500 / 2,500 + 5,000 for a win − 400 per life lost) × mode (3 lives ×0.7; game speed 80% ×1.2, 100% ×1.4). Kill value is the enemy's XP, ×3 for an elite; damage never counts overkill. Scores saved before v3.4 are kept on the LEGACY board.

## Credits
- The Player, Demon Goat, Reaper and Dragon sprites, the backgrounds and the sounds are the original assets from this repository.
- Paine's art (her sprite sheet, her landing frames, HUD faces, select bust and win-screen image, in `img/paine/` and row 0 of `img/hero-landing3.png`) is the owner's own painted art, made with AI image tools; its sources are in `art/characters/paine/`, imported by `tools/art_import.cjs`.
- Flyer's art (her sprite sheet `img/flyer3.png`, her Hornet Drones `img/drones3.png`, her HUD faces `img/flyer-portraits.png` and cell 4 of `img/portraits3.png`, her select bust `img/bust-flyer.webp` and win-screen image `img/flyer-victory.webp`) is the owner's own painted art; its sources are in `art/characters/flyer/`, imported by `tools/art_import.cjs`.
- Sudo's art (his sprite sheet `img/hackerman3.png` and his aim sheet `img/hackerman-aim.png`, which `tools/sudo_aim_rig.py` builds from its firing frame, his landing frames in row 2 of `img/hero-landing3.png`, his HUD faces `img/sudo-portraits.png` and cell 2 of `img/portraits3.png`, his select bust `img/bust-sudo.webp` and win-screen image `img/sudo-victory.webp`) is the owner's own painted art; its sources are in `art/characters/sudo/`, imported by `tools/art_import.cjs`.
- All other pixel art in `img/` is generated by the tools in `tools/`: `tools/make_sprites.py` (the original pixel art: enemies, both bosses, the billboard, hardware cards), `tools/art_ics.py` (the other ICs' sprites and landings), `tools/art_portraits.cjs` (their select portraits), `tools/art_npcs.py`, `tools/art_legend.py` (THE LEGEND), `tools/art_enemies.py`, `tools/art_city.py`, `tools/art_cards.py`, `tools/art_props.py` and `tools/art_favicon.py`.
- THE LEGEND and the billboard are original characters: homages to the genre, not likenesses of real people.
- The font is [Press Start 2P](https://fonts.google.com/specimen/Press+Start+2P) by CodeMan38, under the SIL Open Font License 1.1 (`fonts/OFL.txt`).

## License
This project is open-source and available for modification. Have fun hacking and improving it!
