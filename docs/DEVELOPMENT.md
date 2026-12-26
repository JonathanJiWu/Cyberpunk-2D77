# Cyberpunk 2D77: the developer guide

How to run, test, build and change the game. For the game itself, see the [README](../README.md) and the [game guide](GAME_GUIDE.md). The latest release audit (what was checked, fixed and left open): [AUDIT-2026-12.md](AUDIT-2026-12.md).

**Contents:** [Run it from the source](#run-it-from-the-source) · [Tests](#tests) · [Art pipeline](#art-pipeline) · [Performance](#performance) · [Desktop app](#desktop-app) · [Deploying](#deploying-github-pages) · [Code structure](#code-structure) · [Controllers](#controllers-the-hooks) · [Local co-op](#local-co-op-how-it-works) · [README pictures](#readme-pictures) · [Credits](#credits)

## Run it from the source
1. Clone or download the repository.
2. Open `index.html` in a browser, or serve the folder with any static server (for example `npx serve .` or `python3 -m http.server`) for the best audio on mobile. Nothing is loaded from the internet: the font is in `fonts/`.

Or install the desktop app from the [Releases](https://github.com/JonathanJiWu/Cyberpunk-2D77/releases) page.

## Tests
Run `npm install`, then `npm test`. This plays the game in headless Chromium, on desktop and an emulated phone, through 188 tests:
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

`ONLY="part of a test name" npm test` runs just the matching tests (`ONLY="a|b"` runs either). `SHARD=2/4 npm test` runs every 4th test from the 2nd, so the suite can be split across machines: CI runs the 4 shards at once (`.github/workflows/pages.yml`), about a minute and a half each instead of one five-minute run. On one machine, run at most as many shards at once as it has spare cores: a few timing-sensitive tests can fail when four browsers fight over four cores, and pass on their own.

`node tests/desktop-paths.test.cjs` checks what the desktop app's `app://` scheme may serve (`desktop/paths.js`), with both POSIX and Windows path rules. It needs neither Electron nor a browser; CI runs it in the build job.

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

GitHub Actions runs the same tests on every push to `main` and on every pull request, and only deploys if they pass. The desktop app has its own tests, see [Desktop app](#desktop-app).

## Performance
The normal mode got faster too, with the same look. The backdrop photo is scaled once instead of every frame, and the sky gradient is skipped on the street, where it is invisible. Tinted sprites (hit flashes, stuns, ghosts) are cached, and glow sprites no longer pile up a new canvas every frame for animated colours. Particles are recycled, and the neon notes are painted once. The touch SPECIAL button only touches the page when its state changes.

**Benchmark**: `npm run bench` plays heavy scenes in headless Chromium in both modes: a late-game swarm, each boss (the Overseer's laser, NULL with copies, the GOAT's meteors and fire breath), Hackerman's Time Dilation, Paine's Flame On, and rain with the billboard. For each it prints per-frame update, render and raster times (mean / p95 / worst), the expensive canvas calls per frame (gradients, shadow blur, text, images, save/restore, new canvases) and the allocation rate. Options:
- `--scene=swarm,goat` and `--mode=normal|perf`;
- `--viewport=1280x720`, `--frames=300`, `--repeat=3` (medians);
- `--baseline=<another checkout>` runs an older copy side by side and prints before → after;
- `--sites` (top allocation sites), `--profile` (CPU time per function), `--ablate=drawRain` (stub a function out to see what it costs), `--json=out.json`.

Headless Chromium has no GPU, so "raster" is the software pixel cost; compare runs from the same machine.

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
| `npm run dist:linux` | `Cyberpunk-2D77-3.6.1-linux-x86_64.AppImage` and `Cyberpunk-2D77-3.6.1-linux-amd64.deb` (x64) | Linux |
| `npm run dist:win` | `Cyberpunk-2D77-3.6.1-win-x64.exe`, an NSIS installer (x64) | Windows (elsewhere it needs Wine) |
| `npm run dist:mac` | `Cyberpunk-2D77-3.6.1-mac-x64.dmg` (Intel x64) | macOS |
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

If there is an AppImage in `dist/` (from `npm run dist:linux`), it is launched too, with the update check running offline. `node tests/electron.test.cjs` tests an existing build, and `node tests/electron.test.cjs --dev` tests `npm run desktop` instead. Run as root (a container, say), the tests start the app with `--no-sandbox`: Chromium won't start as root without it.

**Release a version**
1. Bump the version: `npm version 3.6.1 --no-git-tag-version`, then commit.
2. Tag it and push the tag: `git tag v3.6.1 && git push origin v3.6.1`. The tag must match `package.json`.
3. `.github/workflows/desktop.yml` then:
   - runs the browser tests (4 shards); nothing is built if one fails;
   - builds the installers on Linux, Windows and macOS (Intel);
   - smoke-tests the packaged Linux app;
   - attaches the installers to the tag's GitHub Release, on the [Releases](https://github.com/JonathanJiWu/Cyberpunk-2D77/releases) page. Tags with a `-` (`v3.6.1-beta.1`) become pre-releases.

   Run it by hand from the Actions tab to only build: the installers are then under that run's **Artifacts**.

**Before you tag.** The Windows and AppImage builds install whatever the newest release holds the next time a player quits, without asking, and they are unsigned. So a release is as trustworthy as the repository:
- tag only a commit that is on `main` with a green Pages run;
- protect `v*` tags in the repository settings (a ruleset: only you may create them), and turn on immutable releases if GitHub offers them;
- keep `softprops/action-gh-release` (the step that gets write access) pinned to a commit, as it is in `desktop.yml`, and update the pin on purpose;
- sign the Windows build when you can: electron-updater then also checks the publisher's signature.

**Rolling back.** The website: revert the bad commit on `main` and push; the Pages workflow redeploys the old game. The desktop app never downgrades itself (`allowDowngrade` is off), so ship the fix as a newer version (3.6.2 after a bad 3.6.1). A release you published by mistake can be deleted from the Releases page before players update to it.

**Dependencies.** `npm ci` installs exactly the lockfile everywhere (CI too). `package.json` "overrides" lifts the `semver` inside `electron-updater` (which ships in the app) to a fixed release; take it out once electron-updater allows it itself. `npm audit --omit=dev` is the list that matters for players; the rest only runs on the build machine.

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
| `js/core.js` | Canvas, asset loading, drawing helpers (cached glows, tinted sprites), visual effects, `perfMode()` and the focus helpers for screens opened over others |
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
| `desktop/paths.js` | What the desktop app's `app://` scheme may serve, and where it is on disk (no Electron in it, so `tests/desktop-paths.test.cjs` can check it with POSIX and Windows paths) |
| `tests/electron.test.cjs` | Tests that play the packaged desktop app |
| `tools/make_icon.py` | Makes the desktop app's icon, `desktop/icon.png`, from Paine's portrait |
| `tools/art_cards.py` | Draws the perk and weapon card art, `img/cards.png`: each one pictured, built from PC parts |
| `tools/art_props.py` | Draws the weapon crate (`img/weapon-crate.png`); Flyer's old Hornet Drones only into a preview folder (her painted ones are in `img/drones3.png`) |
| `tools/art_favicon.py` | Draws the website icon (`img/favicon.ico`, the touch and web-manifest icons) and `img/site.webmanifest` |
| `.github/workflows/desktop.yml` | Builds the desktop installers and attaches them to a release |

## Controllers: the hooks
In `js/gamepad.js`:
- `padPrompt("A")` returns the label for the pad in use (`"A"`, `"✕"` or `"1"`), or `null` when the player isn't on a pad.
- `<body>` gets `pad-xbox`, `pad-ps`, `pad-generic` or `pad-none`, following the last-used input device.
- Elements with `data-pad="Y"` are relabelled automatically, and `window` gets a `padchange` event when the device changes.
- `gamepads.slots`, `gamepads.read(slot)`, `gamepads.onJoinRequest = (padIndex) => {}` and `gamepads.onSlotPoll = (screen, dt) => {}` are the hooks `js/coop.js` uses.

## Local co-op: how it works
In `js/coop.js`: the game was written around one global `player`, with `stats`, `input`, `intro` and the hero effect arrays (`playerShots`, `missiles`, `slashFx`, `heatWaves`, `kitFx`...) next to it. Those are now `let` bindings, and each player has a context with its own copies. `withPlayer(ctx, fn)` points the globals at a player while a per-player system runs. `forEachPlayer(fn)` loops over every player, and `eachTarget(fn)` over the players an attack can reach. Enemies think with their target bound (`coopTargetFor`). Outside those calls the globals are player 1's, so single player runs the same code paths as before. `upg` and `progress` stay global: they are the team's.

## README pictures
`docs/readme/` holds the README's pictures (they don't ship with the game). The gameplay shots are moments staged in the real game, rendered at 4K and cropped. The heroes' art comes from the character select, and the banner and the Play button use the game's own font and neon colours.

## Credits
- The Player, Demon Goat, Reaper and Dragon sprites, the backgrounds and the sounds are the original assets from this repository.
- Paine's art (her sprite sheet, her landing frames, HUD faces, select bust and win-screen image, in `img/paine/` and row 0 of `img/hero-landing3.png`) is the owner's own painted art, made with AI image tools; its sources are in `art/characters/paine/`, imported by `tools/art_import.cjs`.
- Flyer's art (her sprite sheet `img/flyer3.png`, her Hornet Drones `img/drones3.png`, her HUD faces `img/flyer-portraits.png` and cell 4 of `img/portraits3.png`, her select bust `img/bust-flyer.webp` and win-screen image `img/flyer-victory.webp`) is the owner's own painted art; its sources are in `art/characters/flyer/`, imported by `tools/art_import.cjs`.
- Sudo's art (his sprite sheet `img/hackerman3.png` and his aim sheet `img/hackerman-aim.png`, which `tools/sudo_aim_rig.py` builds from its firing frame, his landing frames in row 2 of `img/hero-landing3.png`, his HUD faces `img/sudo-portraits.png` and cell 2 of `img/portraits3.png`, his select bust `img/bust-sudo.webp` and win-screen image `img/sudo-victory.webp`) is the owner's own painted art; its sources are in `art/characters/sudo/`, imported by `tools/art_import.cjs`.
- All other pixel art in `img/` is generated by the tools in `tools/`: `tools/make_sprites.py` (the original pixel art: enemies, both bosses, the billboard, hardware cards), `tools/art_ics.py` (the other ICs' sprites and landings), `tools/art_portraits.cjs` (their select portraits), `tools/art_npcs.py`, `tools/art_legend.py` (THE LEGEND), `tools/art_enemies.py`, `tools/art_city.py`, `tools/art_cards.py`, `tools/art_props.py` and `tools/art_favicon.py`.
- THE LEGEND and the billboard are original characters: homages to the genre, not likenesses of real people.
- The font is [Press Start 2P](https://fonts.google.com/specimen/Press+Start+2P) by CodeMan38, under the SIL Open Font License 1.1 (`fonts/OFL.txt`).
