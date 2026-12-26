"use strict";
// =============================================================================
// Game state, menus, layout and the main loop.
// =============================================================================

const game = {
  state: "menu", // menu | playing | paused | levelup | breach | over
  time: 0,
  overTime: 0,
  won: false,
  kills: 0,
  hurtFlash: 0,
  banner: null,
  boss: null,
  cinematic: null, // letterboxed subtitle for easter-egg moments
  toast: null,
  slowmo: null,
  debug: /[?&]debug\b/.test(location.search),
};

function resetGame() {
  coopReset(); // co-op: player 2 leaves the old run (their seat stays for the next)
  resetWorld();
  resetPlayer();
  resetEnemies();
  resetProgress();
  applyLoadout();
  resetLives();
  gems.length = 0;
  powerups.length = 0;
  resetWeaponCrates(); // (pickups.js)
  resetRunStats(); // what the score counts (leaderboard.js)
  clearEffects();
  Object.assign(game, { time: 0, overTime: 0, won: false, kills: 0, hurtFlash: 0, landFlash: 0, dilationFlash: 0, banner: null, boss: null, cinematic: null, toast: null, slowmo: null, bossesDefeated: 0, fault: false });
  player.hidden = false;
  intro.active = false;
  resetSecretsRun();
  resetBossFx();
  resetKits();
  resetGoat();
  breachEl.hidden = true;
  camera.x = 0;
  camera.y = 0;
  camera.shake = 0;
  aimCamera();
  hitStopState.t = hitStopState.cool = 0;
  clearInput();
}

// v3.5.1 Hit-stop: a few frames of freeze on a heavy impact: a real hit you
// take, an elite or a boss going down, Chrome's smash, Tetsu's finisher or
// Flyer's slam landing (TUNING.hitStop). It runs on the real clock in
// frame(), so update() (and the tests and the balance bot that call it
// straight) never sees it; the screen still shakes through it. After one,
// another can't start for TUNING.hitStop.gap s, so a crowd never stutters.
const hitStopState = { t: 0, cool: 0 };
function hitStop(seconds) {
  if (!(seconds > 0) || hitStopState.cool > 0 || game.state !== "playing") return;
  hitStopState.t = Math.max(hitStopState.t, seconds);
  hitStopState.cool = seconds + TUNING.hitStop.gap;
}

// v3.5.1 The camera. It looks ahead the way you're RUNNING (CAM.lead px),
// not the way you face: auto-fire turns you to each target, about once a
// second in a crowd, and a look-ahead that followed the facing swung the
// view 280 px every time, even standing still. A new direction takes over
// once you've run that way for CAM.runTurn s; standing, once you've faced
// it for CAM.standTurn s. Up and down it holds the height of the floor
// you're on while you jump (no bobbing), and follows when you land higher
// or lower, rise more than CAM.rise px above it (a vent launch, a double
// jump to a rooftop) or drop below it.
const CAM = { lead: 140, runTurn: 0.25, standTurn: 1.2, leadRate: 2.5, rise: 240, drop: 40, followX: 5, followY: 4 };

// The look-ahead and the floor height start from scratch (a new run, a drop in)
function aimCamera() {
  camera.leadDir = player.facing || 1;
  camera.lead = camera.leadDir * CAM.lead;
  camera.leadT = 0;
  camera.floorY = null;
}

function cameraLead(dt) {
  const p = player;
  const running = p.moving && Math.abs(p.vx) > 120;
  const want = running ? Math.sign(p.vx) : p.facing;
  if (want !== camera.leadDir) {
    camera.leadT += dt;
    if (camera.leadT >= (running ? CAM.runTurn : CAM.standTurn)) {
      camera.leadDir = want;
      camera.leadT = 0;
    }
  } else {
    camera.leadT = 0;
  }
  camera.lead += (camera.leadDir * CAM.lead - camera.lead) * (1 - Math.exp(-CAM.leadRate * dt));
  return camera.lead;
}

function updateCamera(dt) {
  const pair = coopFrame(); // co-op: the midpoint of both players
  const fx = pair ? pair.x : player.x + player.w / 2;
  const lead = cameraLead(dt);
  let target = pair ? fx - W / 2 : fx - W / 2 + lead;
  // During a boss entrance, frame both of you
  const focus = game.cinematic && game.cinematic.focus;
  if (focus && !focus.dead) target = (fx + focus.x + focus.w / 2) / 2 - W / 2;
  camera.x += (target - camera.x) * (1 - Math.exp(-CAM.followX * dt));
  camera.x = clamp(camera.x, 0, WORLD_W - W);
  // Follow climbs, keeping the player a bit below the middle of the screen
  const fy = pair ? pair.y : player.y + player.h - PLAYER_H / 2; // (from the feet: a crouch doesn't move the camera)
  if (pair || camera.floorY === null || player.onGround || intro.active) camera.floorY = fy;
  else if (fy < camera.floorY - CAM.rise) camera.floorY = fy + CAM.rise;
  else if (fy > camera.floorY + CAM.drop) camera.floorY = fy - CAM.drop;
  const targetY = clamp(camera.floorY - H * 0.58, WORLD_TOP, 0);
  camera.y += (targetY - camera.y) * (1 - Math.exp(-CAM.followY * dt));
}

// v3.5.2: a boss's entrance, or your own landing, locks your controls. For
// the frame you read a blank input while the real one (a thumb still on a
// touch stick, a held key or mouse button) carries on underneath, so they
// work the moment it ends. (Clearing the real one every frame let go of
// the sticks under your thumb until you lifted it.) Taps made meanwhile
// are dropped, not saved up.
function lockInputs() {
  let locked = null;
  const all = bossLocked();
  coop.players.forEach((ctx) => {
    if (!inWorld(ctx) || (!all && !ctx.intro.active)) return;
    const real = ctx.input;
    real.jumpQueued = real.specialQueued = false;
    real.shots.length = 0;
    ctx.input = Object.assign(makeInputState(), { real }); // (clearInput reaches through to it)
    (locked || (locked = [])).push([ctx, real]);
  });
  if (locked) input = coop.active.input;
  return locked;
}

// Per-player systems run once per player with the globals bound to them
// (coop.js); with one player that is simply player 1, as it always was.
function update(dt) {
  const locked = lockInputs();
  if (!locked) return updateSim(dt);
  try {
    updateSim(dt);
  } finally {
    locked.forEach(([ctx, real]) => (ctx.input = real));
    input = coop.active.input;
  }
}

function updateSim(dt) {
  if (coopJoinHold(dt)) return; // co-op: the world holds still while player 2 picks an IC
  game.time += dt;
  updateWorld(dt, game.time);
  refreshMouseWorld();
  coopUpdate(dt); // co-op: the join panel, respawns, a lost pad
  forEachPlayer((pc) => {
    if (!inWorld(pc)) return; // co-op: still picking an IC, or out of lives
    if (bossLocked()) player.invuln = Math.max(player.invuln, 0.4); // a boss is making its entrance
    if (intro.active) updateIntro(dt);
    else updatePlayer(dt);
  });
  coopLeash(dt); // co-op: both stay on one screen
  if (!P1().out) updateSecrets(dt); // (player 1's)
  cityZones.update(); // the first time up in a new height band, a note names it (narrator.js)
  if (game.state !== "playing") return; // jacked into a terminal
  const edt = dt * enemyTimeScale(); // Sandevistan / slow-mo
  withPlayer(coopLead(), () => updateDirector(dt));
  updateEnemies(edt);
  forEachPlayer(() => {
    updatePlayerShots(dt);
    updateMissiles(dt);
  });
  updateEnemyShots(edt);
  updateBossFx(edt, dt);
  updateGoatDeath(dt);
  updatePickups(dt);
  sweepDead();
  updateEffects(dt);
  forEachPlayer(() => {
    updateHeroFx(dt);
    updateKits(dt);
  });
  withPlayer(coopLead(), () => updateCamera(dt));
  game.hurtFlash = Math.max(0, game.hurtFlash - dt);
  game.landFlash = Math.max(0, (game.landFlash || 0) - dt);
  game.dilationFlash = Math.max(0, (game.dilationFlash || 0) - dt);
  if (game.banner && (game.banner.time -= dt) <= 0) game.banner = null;
  if (game.state !== "playing") return; // e.g. the boss just died
  let down = false;
  forEachPlayer((pc) => {
    if (game.state !== "playing" || !inWorld(pc) || player.hp > 0) return;
    down = true;
    playerDown();
  });
  // (v3.5.2: not over a boss's entrance: its minions' XP waits till it's done)
  if (!down && game.state === "playing" && progress.pending > 0 && !bossLocked()) openLevelUp();
  else if (!down && game.state === "playing" && weaponUpgradeDue() && !bossLocked()) openWeaponUpgrade(); // a boss's or a crate's WEAPON UPGRADE (upgrades.js)
}

// ------------------------------------------------------------ Game flow -----
function startGame() {
  SoundSystem.unlock();
  resetGame();
  levelUpEl.hidden = true;
  setState("playing");
  music.setIntensity(1);
  music.play(true); // from the top
  startIntro("drop"); // the superhero landing (says the start line)
  coopStartRun(); // co-op: player 2 (ready on the menus) drops in too
}

function pauseGame() {
  if (game.state !== "playing") return;
  setState("paused");
  synth.stop("dilationLoop"); // (resumeGame starts it again if a dilation is still running)
  music.pause();
}

function resumeGame() {
  if (game.state !== "paused") return;
  game.fault = false; // (frame(): it pauses the run when frames keep failing)
  forEachPlayer(() => clearInput());
  setState("playing");
  if (somePlayer(() => player.dilation > 0)) synth.loop("dilationLoop");
  music.play();
}

function endRun(won) {
  game.won = won;
  game.overTime = 0;
  forEachPlayer(() => resetKitState()); // a Time Dilation still running ends with the run (kits.js)
  clearInput();
  levelUpEl.hidden = true;
  setState("over");
  if (won) music.setIntensity(1);
  else {
    music.pause();
    sfx.gameOver.play();
  }
  vibrate(won ? [40, 60, 40] : 200);
  captureRun(); // leaderboard.js: score the run, ready the name entry
}
const win = () => endRun(true);
const lose = () => endRun(false);

// --------------------------------------------------------------- Overlay ----
const overlay = document.getElementById("overlay");
const overlayTitle = document.getElementById("overlay-title");
const overlayText = document.getElementById("overlay-text");
const overlayStats = document.getElementById("overlay-stats");
const overlayBtn = document.getElementById("overlay-btn");
const overlayBtn2 = document.getElementById("overlay-btn-2");
const victoryArtEl = document.getElementById("victory-art"); // the winner's painting (CHARACTERS[id].victory)
CHARACTER_ORDER.forEach((id) => {
  if (CHARACTERS[id].victory) new Image().src = CHARACTERS[id].victory; // (fetched up front: there when the panel opens)
});
let overlayShownAt = 0;

function setState(state) {
  game.state = state;
  document.body.className = document.body.className.replace(/\bstate-\w+/g, "").trim();
  document.body.classList.add("state-" + state);
  if (state === "playing" || state === "levelup" || state === "breach") {
    overlay.hidden = true;
    // v3.6.1: a picked card or the terminal hands back to the run on a timer;
    // if the player switched tabs meanwhile, the run waits for them, paused
    if (state === "playing" && document.hidden) setTimeout(pauseGame, 0);
    return;
  }
  if (state === "menu") {
    showOverlay({
      title: "Cyberpunk 2D77",
      text: "",
      button: "Start Game",
      help: true,
    });
    narrator.menuIntro(overlayText); // THE LEGEND sets the scene (narrator.js)
  } else if (state === "paused") {
    const text = game.fault ? "Something glitched and stopped the run (the details are in the browser console). Resume to try again, or Restart." : "Catch your breath. Hot-swap your Individual Contributor or respec below.";
    showOverlay({ title: "Paused", text, button: "Resume", secondary: "Restart", help: true });
  }
  // "over" shows its overlay after a short delay, see frame()
}

function showOverlay({ title, text, button, help, secondary, stats: lines }) {
  victoryArtEl.hidden = true;
  overlayTitle.textContent = title;
  overlayText.textContent = text;
  document.getElementById("settings").hidden = !help;
  document.getElementById("how-to").hidden = !help;
  // Pick an Individual Contributor on the start screen, after a run, and
  // (hot-swap) in the pause menu
  renderCharSelect();
  document.getElementById("ic-label").textContent = game.state === "paused" ? "HOT-SWAP INDIVIDUAL CONTRIBUTOR" : "CHOOSE YOUR INDIVIDUAL CONTRIBUTOR";
  document.getElementById("respec-btn").hidden = game.state !== "paused";
  coopRefreshMenu(); // co-op's join / leave buttons
  document.getElementById("overlay-tip").textContent = game.state === "paused" ? "" : "TIP: " + HUMOR.tips[Math.floor(Math.random() * HUMOR.tips.length)];
  document.getElementById("secrets").hidden = !help && !lines;
  renderSecretsList();
  overlayStats.hidden = !lines;
  if (lines) {
    overlayStats.textContent = "";
    lines.forEach(([label, value]) => {
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = label;
      dd.textContent = value;
      overlayStats.append(dt, dd);
    });
  }
  overlayBtn.textContent = button;
  overlayBtn2.hidden = !secondary;
  if (secondary) overlayBtn2.textContent = secondary;
  overlay.hidden = false;
  overlayShownAt = performance.now();
  if (!touchMode) overlayBtn.focus({ preventScroll: true });
}

function showGameOver() {
  // (the score's breakdown, with the kills, levels and bosses, is in the
  // name entry below: leaderboard.js)
  const lines = [
    ["Time", formatTime(game.time)],
    ["Lives used", `${Math.min(MAX_LIVES, game.livesLost + (game.won ? 0 : 1))}/${MAX_LIVES}`],
  ];
  if (game.coopRun) lines.push(["Mode", "2P co-op"]);
  if (runSecrets.size) lines.push(["Secrets", SECRETS.filter((s) => runSecrets.has(s.id)).map((s) => s.name).join(", ")]);
  if (game.won) {
    showOverlay({
      title: "Cyber City Is Free!",
      text: `${CH().name}: "${CH().quotes.win}" The Overseer is scrap, NULL is freed and the Demon GOAT is lamb chops. The cameras are off. For now.`,
      button: "Play Again",
      stats: lines,
    });
    // the first player whose IC has a victory painting (co-op: player 1 first)
    const winner = coop.players.map((c) => CHARACTERS[c.player.char]).find((ch) => ch && ch.victory);
    if (winner && victoryArtEl.getAttribute("src") !== winner.victory) victoryArtEl.src = winner.victory;
    victoryArtEl.hidden = !winner;
  } else {
    const boss = game.boss;
    if (boss && !boss.dead) lines.push([`${BOSSES[boss.type].name} HP left`, Math.ceil((boss.hp / boss.maxHp) * 100) + "%"]);
    const rain = weather.amount > 0.5;
    // A boss that ended the run gets its own joke (and the IC's line for it)
    const by = boss && !boss.dead ? boss.type : null;
    const jokes = (by && HUMOR.gameOverBy[by]) || HUMOR.gameOver;
    const joke = jokes[Math.floor(Math.random() * jokes.length)];
    const last = (by && CH().quotes.loseTo && CH().quotes.loseTo[by]) || CH().quotes.lose;
    showOverlay({
      title: rain ? "Like tears in rain..." : director.stage >= STAGE.goat ? "The GOAT Got Your Soul!" : director.stage === STAGE.nullptr ? "NullPointerException!" : "Process Terminated",
      text: rain ? "Time to die. The rain washes the street clean." : `${CH().name}: "${last}" // ${joke}`,
      button: "Try Again",
      stats: lines,
    });
  }
}

// Ignore presses that were meant for the game a split-second earlier. v3.5.2:
// a full second on the game-over screen, so jump still being mashed through
// a death can't skip the score (and its Save button) and start a new run
const OVERLAY_GUARD_MS = { over: 1000, other: 400 };
const overlayGuarded = () => performance.now() - overlayShownAt < (game.state === "over" ? OVERLAY_GUARD_MS.over : OVERLAY_GUARD_MS.other);
function overlayPrimary() {
  if (overlayGuarded()) return;
  if (game.state === "paused") resumeGame();
  else if (game.state === "menu" || game.state === "over") openLoadout();
}
overlayBtn.addEventListener("click", overlayPrimary);
document.getElementById("respec-btn").addEventListener("click", () => game.state === "paused" && openRespec());
// The pause menu's Restart. v3.6: it opens the loadout first, so the perks
// are picked again for the new run, like Play Again and Try Again (DROP IN
// starts it; Back returns to the pause menu)
overlayBtn2.addEventListener("click", () => {
  if (!overlayGuarded()) openLoadout();
});

// v3.5.2: arrow keys move the focus between a menu's buttons the way a pad's
// D-pad does (gamepad.js); they used to do nothing from the button a menu
// opens on. Sliders and text fields keep their own arrows.
function menuArrow(e) {
  const dir = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" }[e.code];
  const el = document.activeElement;
  if (!dir || (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable))) return false;
  const screen = padScreen();
  if (screen.name !== "overlay" && screen.name !== "loadout") return false;
  e.preventDefault();
  padMove(screen, dir, e.repeat);
  return true;
}

// Called by the keyboard handler first; returns true if a menu used the key
function handleMenuKey(e) {
  if (!loadoutEl.hidden) {
    handleLoadoutKey(e);
    return true;
  }
  if (!respecEl.hidden) {
    if (e.code === "Escape") {
      e.preventDefault();
      closeRespec();
    }
    return true;
  }
  if (!codexEl.hidden) {
    if (e.code === "Escape") {
      e.preventDefault();
      closeCodex();
    }
    return true;
  }
  if (handleLeaderboardKey(e)) return true; // leaderboard panel, name entry, its buttons
  if (game.state === "breach") {
    handleBreachKey(e);
    return true;
  }
  if (game.state === "levelup") {
    handleLevelUpKey(e);
    return true;
  }
  if (overlay.hidden) return false;
  if (charSelectKey(e)) return true; // arrows between the IC tiles (select.js)
  if (menuArrow(e)) return true;
  if (e.code === "Enter" || e.code === "Space") {
    // Enter / Space press the menu's main button, unless another control has
    // the focus: then that control does its own thing (v3.6.1: the HUD's
    // Mute and Fullscreen, the volume sliders... used to start the game)
    const el = document.activeElement;
    if (el && el !== document.body && el !== overlayBtn && el.matches("button, input, select, textarea, summary, a[href]")) return true; // let it click
    e.preventDefault();
    if (!e.repeat) overlayPrimary();
  } else if ((e.code === "Escape" || e.code === "KeyP") && game.state === "paused" && !e.repeat) {
    // (v3.6.1: a held key's repeats don't flip the pause back and forth)
    e.preventDefault();
    resumeGame();
  }
  return true;
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clearInput();
    pauseGame();
  }
});

// ----------------------------------------------------------- HUD buttons ----
const muteBtn = document.getElementById("btn-mute");
const fullscreenBtn = document.getElementById("btn-fullscreen");

function toggleMute() {
  SoundSystem.setMuted(!SoundSystem.muted);
  muteBtn.setAttribute("aria-pressed", String(SoundSystem.muted));
  // (v3.6.1: one name, "Mute", and aria-pressed says whether it's on)
  try {
    localStorage.setItem("cp2d77-muted", SoundSystem.muted ? "1" : "0");
  } catch (err) {
    /* storage unavailable */
  }
}
try {
  if (localStorage.getItem("cp2d77-muted") === "1") toggleMute();
} catch (err) {
  /* storage unavailable */
}

// (v3.6: not while a screen opened from the pause menu is up: the Restart's
// loadout, the respec, the DATABASE; phones in portrait show this button
// above the game, where those screens don't cover it, and it resumed the run
// behind them)
document.getElementById("btn-pause").addEventListener("click", () => {
  if (game.state === "paused" && [loadoutEl, respecEl, codexEl, lbEl].some((el) => !el.hidden)) return; // (v3.6.1: the leaderboard too)
  game.state === "paused" ? resumeGame() : pauseGame();
});
muteBtn.addEventListener("click", () => {
  SoundSystem.unlock();
  toggleMute();
});

const root = document.documentElement;
if (!(document.fullscreenEnabled || document.webkitFullscreenEnabled)) fullscreenBtn.hidden = true;
fullscreenBtn.addEventListener("click", () => toggleFullscreen()); // display.js: the Fullscreen API, or the desktop app's window
// Keep buttons from holding keyboard focus (Space would "click" them)
document.querySelectorAll(".icon-btn").forEach((b) => b.addEventListener("mouseup", () => b.blur()));

// ---------------------------------------------------------------- Layout ----
// Fit the largest 16:9 box into the window. On phones held upright the game
// sits at the top so the on-screen controls have room underneath.
function layout() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const portrait = vh > vw;
  document.body.classList.toggle("portrait", portrait);
  const w = Math.min(vw, (vh * 16) / 9);
  const h = (w * 9) / 16;
  let top = (vh - h) / 2;
  if (portrait && touchMode) top = Math.min(top, Math.max(64, vh * 0.12));
  gameEl.style.left = (vw - w) / 2 + "px";
  gameEl.style.top = top + "px";
  gameEl.style.width = w + "px";
  gameEl.style.height = h + "px";
  gameEl.style.setProperty("--u", w / 100 + "px");
  // Render at the screen's real resolution (capped at 1080p) for crisp pixels,
  // or at the resolution picked in the settings (display.js)
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const backingW = renderWidthFor(w, dpr);
  if (canvas.width !== backingW) {
    canvas.width = backingW;
    canvas.height = Math.round((backingW * 9) / 16);
  }
  renderScale = canvas.width / W;
  // Bigger HUD on small screens; keep the kill counter clear of the buttons
  hudLayout.scale = clamp(900 / w, 1, 1.6);
  const buttons = document.querySelector(".hud-buttons").getBoundingClientRect();
  const below = ((buttons.bottom - top) / h) * H + 14;
  hudLayout.killsY = buttons.bottom > top && buttons.bottom < top + h * 0.4 ? below : 132;
}
addEventListener("resize", layout);
addEventListener("orientationchange", () => setTimeout(layout, 150));
if (window.visualViewport) visualViewport.addEventListener("resize", layout);
layout();

// ------------------------------------------------------------- Main loop ----
// requestAnimationFrame + delta time: same speed at 60Hz, 120Hz or on a slow
// phone. Long frames are split so fast things never skip through walls.
// v3.4: GAME SPEED (settings.gameSpeed: 60, the default, 80 or 100 %). A
// frame of play advances the game by that share of the real time that
// passed, so everything in a run (heroes, enemies, shots, spawns, timers, the
// boss schedule) slows down together. Only here: update() itself, and the
// tests and the balance bot that call it straight, run in game time as
// before. Menus, pause, the upgrade screens, the hacking terminal, the
// game-over screen, music and the UI keep real time. (The world's idle
// shimmer, bobbing and neon flicker use the real clock too: ambience, not
// gameplay.) The score knows the speed a run was played at (leaderboard.js).
const SPEED_OPTIONS = [60, 80, 100];
const gameSpeed = () => (SPEED_OPTIONS.includes(Number(settings.gameSpeed)) ? Number(settings.gameSpeed) : SPEED_OPTIONS[0]) / 100;
let lastTime = performance.now();
// The touch SPECIAL button: its ring, state and label. The DOM is only
// touched when something changed (in 1% steps), not every frame.
const specialBtnState = { heat: "", hot: null, on: null, passive: null };
function syncSpecialButton() {
  const view = specialButtonView(); // kits.js (v3.4: a passive special weapon shows its state)
  const st = specialBtnState;
  const heat = view.fill.toFixed(2);
  if (heat !== st.heat) flameBtn.style.setProperty("--heat", (st.heat = heat));
  if (view.on !== st.on) flameBtn.classList.toggle("on", (st.on = view.on));
  if (view.passive !== st.passive) flameBtn.classList.toggle("passive", (st.passive = view.passive));
  if (flameBtn.textContent !== view.label) flameBtn.textContent = view.label;
}
// v3.6.1: one bad frame mustn't freeze or blank the game. An error in update()
// or render() is reported (once per message) and the loop goes on; after a
// drawing error the canvas state is reset (a throw between save() and
// restore() left every later frame clipped or blended). If frames keep
// failing for a second, the run pauses and says so instead of spinning.
// (The first of each error is still thrown, out of the loop, so it shows up as
// an uncaught error: in the console, and to the tests.)
const fault = { streak: 0, seen: new Set() };
function reportError(where, err) {
  const msg = `${where}: ${err && err.message ? err.message : String(err)}`;
  if (fault.seen.has(msg) || fault.seen.size >= 20) return;
  fault.seen.add(msg);
  if (where === "update" || where === "render") {
    setTimeout(() => {
      throw err;
    }, 0);
  } else console.error("[cp2d77] " + msg, err);
}
addEventListener("error", (e) => reportError("error", e.error || e.message));
addEventListener("unhandledrejection", (e) => reportError("promise", e.reason));
function resetCanvasState() {
  if (typeof ctx.reset === "function") ctx.reset();
  else {
    const w = canvas.width; // (older browsers: resizing resets the state)
    canvas.width = 0;
    canvas.width = w;
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  let failed = false;
  try {
    stepFrame(dt);
  } catch (err) {
    failed = true;
    reportError("update", err);
  }
  try {
    render(now / 1000);
  } catch (err) {
    failed = true;
    reportError("render", err);
    resetCanvasState();
  }
  fault.streak = failed ? fault.streak + 1 : 0;
  if (fault.streak >= 60 && game.state === "playing") {
    game.fault = true;
    pauseGame();
  }
}

function stepFrame(dt) {
  if (game.state === "playing") {
    const speed = gameSpeed();
    let left = dt * speed; // the game time this frame covers
    hitStopState.cool = Math.max(0, hitStopState.cool - dt);
    if (hitStopState.t > 0) {
      hitStopState.t -= dt; // a hit-stop: the world holds still this frame
      left = 0;
    }
    while (left > 0 && game.state === "playing") {
      const step = Math.min(left, 1 / 60);
      update(step);
      noteGameSpeed(step, speed); // (leaderboard.js)
      left -= step;
    }
    if (touchMode) syncSpecialButton();
  } else if (game.state === "breach") {
    updateBreach(dt);
  } else if (game.state === "over") {
    const before = game.overTime;
    game.overTime += dt;
    updateEffects(dt);
    if (before < 0.9 && game.overTime >= 0.9) showGameOver();
  }
}

resetGame();
// v3.6.1: the menu shows once it's built (the page said "Loading..." until
// now, instead of a half-built menu whose buttons did nothing and that
// jumped about as the scripts filled it in). Before setState: a hidden menu's
// buttons can't take the focus.
document.body.classList.remove("booting");
setState("menu");
requestAnimationFrame(frame);
