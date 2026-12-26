# Cyberpunk 2D77: the game guide

Everything about the game in full detail: the heroes (the game calls them **Individual Contributors**, or ICs), the enemies and bosses, every setting and control, co-op and the score. For the short version, see the [README](../README.md). For what changed in each version, see the [patch notes](../PATCH_NOTES.md).

**Contents:** [Individual Contributors](#individual-contributors) · [Features](#features) · [Settings](#settings) · [Controls](#controls) · [Controllers](#controllers) · [Local co-op](#local-co-op-2-players) · [How a run works](#how-a-run-works) · [Difficulty](#difficulty) · [Performance mode](#performance-mode) · [Scoring](#scoring) · [Easter eggs](#easter-eggs)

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
- **Leaderboard**: enter a display name at the end of a run and press **Save score** (a run you leave without saving isn't kept). Scores, with time, kills, level, IC, mode and result, are saved in your browser and survive refreshes and restarts. The end of each run shows how its score adds up, and scores from before v3.4 stay on a separate LEGACY board.
- **THE LEGEND**, a burned-out hologram rebel, narrates the menu, the run start and the loadout, level-up and respec screens: he sizes up every offer, explains each card (point at it, or hold it on a phone) and has an opinion about your pick. Every line has a stable id and a voice hook (`js/narrator.js`) for future voice acting.
- **The DATABASE** screen lists every IC, enemy and boss, then the weapons and the perks on tabs of their own. Enemies and bosses stay encrypted until you meet them.
- **Feel**: your IC faces the way they're firing. Standing, they turn to where you aim (the mouse, the aim stick or a finger), and Paine's bow and Hackerman's blaster follow it between shots. You get attack animations, squash and stretch, dust, muzzle flashes and speech bubbles. The big hits (one you take, an elite or boss going down, a hammer smash, a finisher, a slam) land with a split second of hit-stop. The camera looks ahead the way you run and holds still while you fight, and it doesn't bob when you jump around a rooftop. A faint rim light in your IC's colour keeps you readable against the neon.
- **Software-developer humor** throughout: tips, respawns, game over screens, bosses, ICs and the Legend.
- **Music**: "Neon Inferno", an original darksynth soundtrack generated live in the browser, which gets nastier during boss fights. The original "Disconnected" track is still available.
- **Audio**: every IC has their own hurt sound, and every enemy sounds like what it's made of when it's hit and when it dies (a shield, a burn, a heavy blow and a hacked enemy add theirs). It starts on your first click, tap or key press, recovers when the tab is hidden, and has music and SFX volume sliders.
- **Optional assists**: auto-fire with assisted aim, and auto special.
- **Screens**: it scales to any screen size, portrait or landscape, with fullscreen where available and a resolution setting (lower runs faster).
- **Desktop app** for Windows, macOS and Linux (see the [developer guide](DEVELOPMENT.md#desktop-app)). The web version needs no internet once loaded either: the font is bundled.
- **8 hidden easter eggs** (see below).
- **188 automated browser tests** run before every deploy, plus 6 tests that play the packaged desktop app.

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
| Performance mode | For slower computers and phones: fewer effects and, with Resolution on Auto, a lower render size. See [Performance mode](#performance-mode). |

## Controls
**Keyboard and mouse**

| Action | Keys |
|---|---|
| Run | A / D or ← / → |
| Aim | W / S or ↑ / ↓ (combine with A / D for diagonals) |
| Jump | Space (again in the air to double jump; S + Space, or S twice quickly, drops through a platform) |
| Crouch | Hold S or ↓ on the ground: a shorter hitbox, no running (A / D turn you round) and a level shot from low down that hits a Glitch Crawler head-on. A mouse shot aimed steeply stands you up to fire. Paine, Sudo and Flyer crouch; Tetsu and Chrome, whose crouch art hasn't landed yet, aim down instead. |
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
| Left stick (left half of the screen) | Run. Flick up to jump, and again in the air to double jump. Hold down to crouch (Paine, Sudo and Flyer); flick down twice on a platform to drop through. |
| Twin-stick (right half) | A second stick: push it in a direction to aim and fire that way. |
| Tap (the rest of the screen) | In Tap mode the stick covers only the lower left of the screen; tap anywhere else to fire toward that exact spot. Keep your finger down to rapid-fire, and drag to aim. |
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
| Crouch (Paine, Sudo and Flyer) | Hold down | Hold down | Hold down |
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

## Local co-op (2 players)
Optional: with one player nothing changes. A second player joins with a controller and you fight side by side on one screen.

**Joining**
- Press **Start** or **A** on a second controller (MENU / OPTIONS, A / ✕).
  - On a menu, player 2 is ready: a toast confirms it, a **P2** tag marks their IC on the cards, and they drop in with player 1 when the run starts.
  - Mid-run, a join panel opens at the top right. Left / right picks an IC, A or Start drops in (after 15 seconds it drops in by itself) and B backs out. Player 2 falls in next to player 1 with the hero landing.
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

## How a run works
1. Press **Start**, pick your two loadout perks, and **Drop In**. Your IC leaps off a rooftop and lands in the street.
2. Enemies come from both sides, more of them and tougher as time goes on. New types join along the way: Fork Bombs at 0:35, ninjas at 0:45, wyrms at 1:00, Packet Lobbers at 1:10, bombers at 1:20, Hotfixes at 1:40, enforcers at 1:50, Rate Limiters at 2:05, snipers at 2:20 and Legacy Monoliths at 2:45. Elites get more common.
   - From 0:55, **coordinated squads** arrive together, announced on screen:
     - **PINCER** (from 0:55): ninjas from both sides;
     - **FORK STORM** (from 1:00): Fork Bombs rolling in from both sides;
     - **DRONE ESCORT** (from 1:10): a wyrm behind a drone screen;
     - **BOMBING RUN** (from 1:35): bombers diving from the sky;
     - **SHIELD WALL** (from 2:00): an enforcer covering two snipers;
     - **ARTILLERY** (from 2:10): two Packet Lobbers shelling you from behind an enforcer's shield;
     - **SIEGE** (from 2:55): a Legacy Monolith (or a Rate Limiter) kept alive by two Hotfixes: kill the medics first.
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

## Performance mode
**Performance mode** (on the start and pause menus) is for slower computers and phones. Everything you need to read a fight looks the same: enemies, bullets, telegraphs (laser lines, NULL's glyphs and aim lines, meteor markers, wind-ups), hit flashes, boss tells and the HUD. It cuts the rest:
- **Resolution**: with Resolution on Auto it renders at two thirds of your screen's pixels across, up to 720p. A resolution you pick yourself is kept.
- **Particles**: half as many per burst, at most 90 at once (instead of 260), and fewer damage numbers.
- **Glows**: no decorative ones (street lamps, signs, platform under-glow, street reflections, boss auras, the moon), and no glitch ghosting on enemies.
- **Backdrop and weather**: no stars or flying traffic, and a third of the rain without splashes.
- **Effects**: a plainer billboard hologram, XP chips without their glow, shorter Time Dilation code rain, lighter Flame On rings, and cheap flat overlays instead of full-screen gradients for the hit flash and bullet time.

If frames stay slow (under about 45 fps for 5 seconds of play), the game suggests Performance mode, once.

## Scoring
**Leaderboard score** (v3.4) = (kill value ×3 + damage dealt ÷12 + 12 per second each boss fell under a 2:00 par + levels ×150 + bosses 1,000 / 1,500 / 2,500 + 5,000 for a win − 400 per life lost) × mode (3 lives ×0.7; game speed 80% ×1.2, 100% ×1.4). Kill value is the enemy's XP, ×3 for an elite; damage never counts overkill. Scores saved before v3.4 are kept on the LEGACY board.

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
