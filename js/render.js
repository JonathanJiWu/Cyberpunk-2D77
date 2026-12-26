"use strict";
// =============================================================================
// Drawing: the scene (world space, scrolled by the camera) and the HUD.
// =============================================================================

const FONT = '"Press Start 2P", ui-monospace, monospace';

// v3.5.2: with the system's "reduce motion" on, the screen shakes a quarter as
// much (the menus' CSS already calms down for it)
const reduceMotion = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
const shakeScale = () => (reduceMotion.matches ? 0.25 : 1);
// v3.6.1: and the full-screen flashes (landing, hurt, Time Dilation) are softer
const flashScale = () => (reduceMotion.matches ? 0.35 : 1);

function render(time) {
  ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
  ctx.save();
  if (camera.shake > 0) {
    const s = camera.shake * shakeScale();
    ctx.translate(rand(-1, 1) * s, rand(-1, 1) * s);
  }
  drawParallax(time);

  // World space. Snap the camera to whole device pixels so tiles don't shimmer.
  ctx.save();
  ctx.translate(-Math.round(camera.x * renderScale) / renderScale, -Math.round(camera.y * renderScale) / renderScale);
  drawDecor(time);
  drawSecretsBack(time);
  drawGround();
  drawPlatforms();
  drawCrates();
  drawPickups(time);
  drawEnemies(time);
  drawNavDebug(); // ?navdebug: the platform graph and every enemy's route
  drawGoatDeath(time);
  drawNullFx(time);
  drawShockwaves(time);
  forEachPlayer(() => {
    // (each player in co-op, with its own projectiles and effects)
    drawPlayer(time);
    drawPlayerProjectiles();
    drawHeroFx(time);
    drawKitFx(time);
  });
  drawEnemyShots();
  drawEffects();
  drawSecretsFront(time);
  drawCityFront(); // v3.3: the updraft vent prompt
  if (game.debug) drawDebug();
  ctx.restore();
  ctx.restore();
  drawRain();

  drawDilationOverlay(time); // Hackerman's bullet time
  // Sandevistan: the world turns green and slow
  if (player.sandyTime > 0 && game.state !== "over") {
    ctx.fillStyle = `rgba(60,255,120,${0.1 + 0.04 * Math.sin(time * 20)})`;
    ctx.fillRect(0, 0, W, H);
  }

  // Red sky while a boss is alive (violet for NULL); the GOAT sets it on fire
  if (game.boss && !game.boss.dead && game.state !== "over") {
    ctx.fillStyle = game.boss.type === "nullptr" ? `rgba(90,30,200,${0.09 + 0.04 * Math.sin(time * 2)})` : `rgba(255,20,60,${0.08 + 0.04 * Math.sin(time * 2)})`;
    ctx.fillRect(0, 0, W, H);
  }
  if (game.goatSky && game.state !== "over") {
    ctx.fillStyle = `rgba(70,0,8,${0.22 * game.goatSky})`;
    ctx.fillRect(0, 0, W, H);
    if (Math.sin(time * 1.3) * Math.sin(time * 7.1) > 0.96) {
      ctx.fillStyle = "rgba(255,220,240,0.22)";
      ctx.fillRect(0, 0, W, H);
    }
  }
  if (game.landFlash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${game.landFlash * 1.6 * flashScale()})`; // hero landing impact
    ctx.fillRect(0, 0, W, H);
  }
  if (game.hurtFlash > 0) drawHurtFlash(game.hurtFlash * flashScale());
  if (game.state === "over") {
    ctx.globalAlpha = clamp(game.overTime / 0.8, 0, 1);
    if (isReady(IMG.endGame)) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(IMG.endGame, 0, 0, W, H);
    } else {
      ctx.fillStyle = "#14051f";
      ctx.fillRect(0, 0, W, H);
    }
    ctx.globalAlpha = 1;
  } else {
    drawLetterbox();
    drawHUD(time);
  }
}

// Red edges when you get hit. A full-screen radial gradient costs several ms
// without a GPU, so Performance mode draws four translucent bars instead.
function drawHurtFlash(k) {
  if (perfMode()) {
    const t = H * 0.16;
    ctx.fillStyle = `rgba(255,0,60,${Math.min(1, k) * 0.55})`;
    ctx.fillRect(0, 0, W, t);
    ctx.fillRect(0, H - t, W, t);
    ctx.fillRect(0, t, t, H - 2 * t);
    ctx.fillRect(W - t, t, t, H - 2 * t);
    return;
  }
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.95);
  g.addColorStop(0, "rgba(255,0,60,0)");
  g.addColorStop(1, `rgba(255,0,60,${k})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function drawEffects() {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  particles.forEach((p) => {
    ctx.globalAlpha = Math.min(1, p.life / 0.3);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  });
  rings.forEach((r) => {
    const t = 1 - r.life / r.max;
    ctx.globalAlpha = 1 - t;
    ctx.strokeStyle = r.color;
    ctx.lineWidth = 10 * (1 - t) + 2;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.radius * (0.3 + 0.7 * t), 0, Math.PI * 2);
    ctx.stroke();
  });
  arcs.forEach((a) => {
    ctx.globalAlpha = a.life / a.max;
    ctx.strokeStyle = a.color;
    ctx.lineJoin = "round";
    [10, 3].forEach((width, pass) => {
      ctx.lineWidth = width;
      ctx.strokeStyle = pass ? "#ffffff" : "rgba(25,245,255,0.5)";
      ctx.beginPath();
      a.segs.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    });
  });
  ctx.restore();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  popups.forEach((p) => {
    ctx.globalAlpha = Math.min(1, p.life / 0.3);
    ctx.font = fontPx(p.size);
    ctx.fillStyle = "#000";
    ctx.fillText(p.text, p.x + 3, p.y + 3);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, p.x, p.y);
  });
  ctx.globalAlpha = 1;
}

function drawDebug() {
  ctx.lineWidth = 3;
  const box = (b, color) => {
    ctx.strokeStyle = color;
    ctx.strokeRect(b.x, b.y, b.w, b.h);
  };
  box(player, "#19f5ff");
  enemies.forEach((e) => !e.dead && box(e, "#ff2457"));
  crates.forEach((c) => c.alive && box(c, "#ffe14d"));
  platforms.forEach((p) => box(p, "#5aff7a"));
  gems.forEach((g) => box(g, "#ffffff"));
  ctx.strokeStyle = "#ffffff";
  [...playerShots, ...enemyShots].forEach((s) => {
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.stroke();
  });
}

// ------------------------------------------------------------------ HUD -----
function hudText(text, x, y, size, color, align = "left", baseline = "top") {
  ctx.font = fontPx(size);
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillStyle = "rgba(0,0,0,0.75)";
  ctx.fillText(text, x + 3, y + 3);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawBar(x, y, w, h, frac, ghostFrac, color) {
  frac = clamp(frac, 0, 1);
  ctx.fillStyle = "rgba(10,3,24,0.8)";
  ctx.fillRect(x, y, w, h);
  if (ghostFrac) {
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.fillRect(x, y, w * clamp(ghostFrac, 0, 1), h);
  }
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * frac, h);
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.fillRect(x, y, w * frac, h * 0.35);
  ctx.lineWidth = 4;
  ctx.strokeStyle = color;
  ctx.strokeRect(x - 2, y - 2, w + 4, h + 4);
}

// Pixel size of one square cell in each icon sheet (most are 24x24). The
// v3.1 kit icons live on fx2, whose cells are 32x32 like fx.
const ICON_CELL = { fx: 32, fx2: 32, pickups: 16 };
const iconCell = (sheet) => ICON_CELL[sheet] || 24;

function drawIcon(sheet, size, cell, x, y, s) {
  if (!drawCell(sheet, cell, size, x + s / 2, y + s / 2, s, s)) {
    ctx.fillStyle = "#3d3560";
    ctx.fillRect(x, y, s, s);
  }
}

// An IC's HUD face: the cell of its 5-face strip (CHARACTERS[id].faces:
// default, attack, special, hurt, victory) for its state, or null (no strip:
// its cell of the shared portraits sheet). Attack and special are each IC's
// own; hurt is a heavy hit or low HP.
const FACE_SPECIAL = {
  paine: (p) => p.flamePortraitT > 0,
  tetsu: (p) => !!p.dash || p.guard > 0,
  sudo: (p) => p.dilation > 0,
  chrome: (p) => p.mirrorFlash > 0 || p.mirrorSurge > 0,
  flyer: (p) => !!p.stomp || p.slamT > 0,
};
const FACE_ATTACK = {
  paine: (p) => !!p.draw || p.releaseT > 0,
  chrome: (p) => !!p.smash || p.smashT > 0,
  flyer: (p) => p.firingT > 0, // her drones firing (flyer.js: it holds through a volley's gaps)
};
function faceIndex(p, maxHp, won = false) {
  const ch = CHARACTERS[p.char];
  if (!ch || !ch.faces) return null;
  if (won) return 4;
  if (FACE_SPECIAL[p.char] && FACE_SPECIAL[p.char](p)) return 2;
  if (p.hurtAnimT > 0 || p.hp / maxHp <= 0.3) return 3;
  if (FACE_ATTACK[p.char] ? FACE_ATTACK[p.char](p) : p.fireAnim > 0) return 1;
  return 0;
}

// An IC's HUD portrait. The 64px v3.2 portraits are shown smaller than that,
// so they're smoothed rather than having whole pixel rows dropped.
function drawPortrait(cell, x, y, s, p = player, maxHp = stats.maxHp, won = false) {
  const face = faceIndex(p, maxHp, won);
  const strip = IMG[p.char + "Portraits"];
  if (face !== null && strip && isReady(strip)) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(strip, face * 64, 0, 64, 64, x, y, s, s);
    ctx.imageSmoothingEnabled = false;
    return;
  }
  const [sheet, size] = portraitSheet();
  // v3.4: an IC whose cell isn't in the sheet yet gets its painted stand-in (icart.js)
  const stand = !portraitCellReady(sheet, size, cell) && icFallbackPortrait(icOfPortrait(cell));
  if (stand) {
    ctx.imageSmoothingEnabled = s < 64;
    ctx.drawImage(stand, x, y, s, s);
    ctx.imageSmoothingEnabled = false;
    return;
  }
  if (size <= s || !isReady(IMG[sheet])) return drawIcon(sheet, size, cell, x, y, s);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(IMG[sheet], cell * size, 0, size, size, x, y, s, s);
  ctx.imageSmoothingEnabled = false;
}

// On small screens the HUD is drawn bigger so it stays readable.
const hudLayout = { scale: 1, killsY: 132 };

function drawHUD(time) {
  const p = player;
  const k = hudLayout.scale;
  const VW = W / k;
  ctx.save();
  ctx.scale(k, k);

  // XP bar across the very top
  const need = xpForLevel(progress.level + progress.pending);
  const xpFrac = clamp(progress.xp / need, 0, 1);
  ctx.fillStyle = "rgba(10,3,24,0.85)";
  ctx.fillRect(0, 0, VW, 16);
  ctx.fillStyle = "#19f5ff";
  ctx.fillRect(0, 0, VW * xpFrac, 16);
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.fillRect(0, 0, VW * xpFrac, 5);

  // Health + heat
  const lowHp = p.hp / stats.maxHp <= 0.3;
  const hpColor = lowHp && Math.sin(time * 12) > 0 ? "#ff2f6d" : "#19f5ff";
  drawPortrait(CH().portrait, 44, 22, 40, p, stats.maxHp, game.won);
  const team = coopActive(); // co-op: tag player 1's panel, show when they're down
  const nameText = `${team ? "P1 " : ""}${CH().name}  LV ${progress.level}`;
  hudText(nameText, 94, 32, 24, team ? coop.players[0].color : "#ffe14d");
  // Narrow screens (phones, where the HUD is scaled up) have no room for the
  // boss bar between the left panel and the right edge: see the boss block
  const narrow = VW < 1500;
  ctx.font = fontPx(24);
  const livesX = narrow ? 94 + ctx.measureText(nameText).width + 18 : 504;
  const livesY = narrow ? 32 : 72; // (top of the chips)
  const chip = narrow ? 0.8 : 1;
  const down = coopStatus(coop.players[0]);
  drawBar(44, 70, 440, 34, down ? 0 : p.hp / stats.maxHp, down ? 0 : p.ghostHp / stats.maxHp, hpColor);
  hudText(down || `${Math.ceil(p.hp)}/${stats.maxHp}`, 58, 77, 22, "#ffffff");
  // Lives: one chip per backup (v3.4: as many as the LIVES setting gave this run)
  for (let i = 0; i < Math.max(MAX_LIVES, game.lives); i++) {
    const on = i < game.lives;
    const lx = livesX + i * 34 * chip;
    const cy = livesY + 15 * chip;
    ctx.fillStyle = on ? CH().color : "rgba(255,255,255,0.15)";
    ctx.beginPath();
    ctx.moveTo(lx + 13 * chip, livesY);
    ctx.lineTo(lx + 26 * chip, cy);
    ctx.lineTo(lx + 13 * chip, livesY + 30 * chip);
    ctx.lineTo(lx, cy);
    ctx.closePath();
    ctx.fill();
    if (on) glow(lx + 13 * chip, cy, 18 * chip, "rgba(255,255,255,0.35)");
  }
  // the resource meter (v3.4: or Chrome's MIRROR, and Flyer's drones: kits.js)
  const resRight = drawKitMeter(44, 120, 300, 18, 360, 18);
  // the IC's passive, as it grows with level (ends before the boss bar at x 640;
  // Hackerman's second line, the hijack chance, goes just below it)
  passiveLines().forEach((line, i) => hudText(line, Math.max(460, resRight + 18), 122 + i * 19, 15, i ? "#5aff7a" : "#c9b6ff"));
  drawEnemiesHud2(VW, time); // v3.2: "429 THROTTLED" (enemies2.js)

  // Active power-ups
  let ix = 44;
  [
    ["overdrive", p.overdrive],
    ["shield", p.shield],
  ].forEach(([type, left]) => {
    if (left <= 0) return;
    const def = POWERUPS[type];
    drawIcon("pickups", 16, def.icon, ix, 156, 44);
    ctx.fillStyle = def.color;
    ctx.fillRect(ix, 204, 44 * (left / def.duration), 5);
    ix += 56;
  });
  // Chrome from easter eggs
  [
    [player.mantis, 0, 0],
    [player.katana, 1, 0],
    [player.sandy, 2, player.sandyCd / 35],
    [player.camo > 0, 3, 0],
  ].forEach(([owned, icon, cooling]) => {
    if (!owned) return;
    drawIcon("secrets", 24, icon, ix, 156, 44);
    if (cooling > 0) {
      ctx.fillStyle = "rgba(0,0,0,0.6)";
      ctx.fillRect(ix, 156, 44, 44 * cooling);
    }
    ix += 56;
  });

  // v3.4: the two WEAPONS first, framed in the IC's colour with their level
  // (gold MAX when maxed), then the skills you own with theirs
  const uy = ix > 44 ? 222 : 160;
  let ux = drawWeaponLevels(44, uy);
  UPGRADES.forEach((u) => {
    const level = lv(u.id);
    if (!level) return;
    const icon = upgradeInfo(u).icon;
    drawIcon(icon.sheet, iconCell(icon.sheet), icon.cell, ux, uy, 44);
    hudText(String(level), ux + 40, uy + 30, 14, "#ffe14d", "right");
    ux += 50;
  });

  // Run timer / boss
  hudText(formatTime(game.time), VW / 2, 34, 40, "#ffffff", "center");
  const boss = game.boss;
  // (on narrow screens the whole boss block moves to the bottom edge, below
  // the action and between the touch sticks)
  const bossDy = narrow ? H / k - 194 : 0;
  ctx.save();
  ctx.translate(0, bossDy);
  if (boss && !boss.dead && boss.type === "nullptr") drawNullBar(boss, VW, time);
  else if (boss && !boss.dead) {
    const name = BOSSES[boss.type].name.toUpperCase();
    const color = boss.type === "overseer" ? "#19f5ff" : "#ff2457";
    hudText(boss.enraged ? `${name} !!` : name, VW / 2, 92, 22, boss.enraged ? color : "#ffffff", "center");
    drawBar(VW / 2 - 320, 124, 640, 26, boss.hp / boss.maxHp, boss.ghostHp / boss.maxHp, color);
  } else if (director.stage === STAGE.start || director.stage === STAGE.interlude1 || director.stage === STAGE.interlude2) {
    const left = director.nextBossAt - game.time;
    const urgent = left < 10 && Math.sin(time * 10) > 0;
    const label = { [STAGE.start]: "BOSS IN", [STAGE.interlude1]: "NEXT BOSS IN", [STAGE.interlude2]: "FINAL BOSS IN" }[director.stage];
    ctx.restore(); // the countdown stays up top, under the run timer
    ctx.save();
    hudText(`${label} ${formatTime(left)}`, VW / 2, narrow ? 80 : 92, narrow ? 16 : 20, urgent ? "#ff2457" : "#c9b6ff", "center");
  }
  ctx.restore();

  // Kills (just under the pause / mute / fullscreen buttons)
  hudText(`KILLS ${game.kills}`, VW - 44, hudLayout.killsY / k, 22, "#ffffff", "right");
  drawCoopHud(VW, time); // co-op: player 2's panel (or their join panel)

  drawHints(VW, H / k);

  if (game.toast) {
    ctx.globalAlpha = clamp(game.toast.time / 0.5, 0, 1);
    // (below the Rate Limiter's "429 THROTTLED" banner when it's up: enemies2.js)
    const throttled = coop.players[0].player.throttleT > 0;
    hudText(game.toast.text, VW / 2, throttled ? 206 : 190, 24, "#ffe14d", "center");
    ctx.globalAlpha = 1;
  }

  if (game.banner) {
    ctx.globalAlpha = clamp(game.banner.time / 0.4, 0, 1);
    // shrink long banners so they always fit the screen
    ctx.font = fontPx(52);
    const size = Math.min(52, Math.floor((52 * (VW - 80)) / ctx.measureText(game.banner.text).width));
    hudText(game.banner.text, VW / 2, H / k / 2 - 180, size, game.banner.color || "#ff2457", "center", "middle");
    ctx.globalAlpha = 1;
  }
  drawBossCard(VW, H / k);
  drawNullTear(VW, H / k);
  drawCoopJoin(VW, H / k, time); // co-op: player 2's IC select, over everything
  ctx.restore();

  if (boss && !boss.dead && !boss.cloaked && !onScreen(boss)) drawBossArrow(boss, time);
  drawCrateArrow(time);
  drawCinematic();
}

// v3.4: the IC's two weapons on the HUD: icon, a frame in the IC's colour and
// the level in the corner ("MAX" in gold once maxed). Returns where the
// skills row goes on.
function drawWeaponLevels(x, y) {
  const color = CH().color;
  WEAPONS.forEach((u) => {
    const info = upgradeInfo(u);
    const level = lv(u.id);
    const max = level >= info.max;
    ctx.fillStyle = "rgba(10,3,24,0.8)";
    ctx.fillRect(x - 3, y - 3, 50, 50);
    drawIcon(info.icon.sheet, iconCell(info.icon.sheet), info.icon.cell, x, y, 44);
    ctx.lineWidth = 3;
    ctx.strokeStyle = max ? "#ffd166" : color;
    ctx.strokeRect(x - 3, y - 3, 50, 50);
    hudText(max ? "MAX" : String(level), x + 46, y + 30, max ? 12 : 16, max ? "#ffd166" : "#ffffff", "right");
    x += 56;
  });
  return x + 12; // (a gap before the skills)
}

// A WEAPON CRATE off screen: a gold arrow at the edge pointing at it
function drawCrateArrow(time) {
  const c = weaponCrates[0];
  if (!c || game.state !== "playing") return;
  const cx = c.x + c.w / 2;
  const cy = c.y + c.h / 2;
  const sx = cx - camera.x;
  const sy = cy - camera.y;
  if (sx > -20 && sx < W + 20 && sy > -20 && sy < H + 20) return;
  const x = clamp(sx, 70, W - 70);
  const y = clamp(sy, 220, H - 140);
  const a = Math.atan2(sy - y, sx - x);
  const bob = 6 * Math.sin(time * 8);
  ctx.save();
  ctx.translate(x + Math.cos(a) * bob, y + Math.sin(a) * bob);
  ctx.rotate(a);
  ctx.fillStyle = "#ffd166";
  ctx.strokeStyle = "#ff2fd6";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(30, 0);
  ctx.lineTo(-12, -24);
  ctx.lineTo(-4, 0);
  ctx.lineTo(-12, 24);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}

function drawBossArrow(boss, time) {
  const c = centerOf(boss);
  const right = c.x > camera.x + W / 2;
  const x = right ? W - 60 : 60;
  const y = clamp(c.y - camera.y, 200, H - 200);
  const bob = Math.sin(time * 8) * 8;
  ctx.fillStyle = "#ff2457";
  ctx.beginPath();
  const dir = right ? 1 : -1;
  ctx.moveTo(x + dir * (30 + bob), y);
  ctx.lineTo(x - dir * (10 - bob), y - 30);
  ctx.lineTo(x - dir * (10 - bob), y + 30);
  ctx.closePath();
  ctx.fill();
}

function drawHints(VW, VH) {
  if (game.state !== "playing" || game.time > 10) return;
  const alpha = clamp((10 - game.time) / 1.5, 0, 1);
  ctx.globalAlpha = alpha;
  const pad = typeof padHintRows === "function" ? padHintRows() : null; // gamepad.js: controller prompts while a pad is in use
  if (touchMode && !pad) {
    // with auto-fire on, the right stick still aims and fires (twin-stick)
    const right = settings.touchAim === "tap" && !settings.autoFire ? "TAP: FIRE   HOLD: RAPID FIRE" : "RIGHT STICK: AIM + FIRE";
    hudText(`LEFT STICK: MOVE (FLICK UP: JUMP)`, VW / 2, VH - 176, 20, "#ffffff", "center");
    hudText(`${right}   ${CH().special.passive ? `${CH().special.name.toUpperCase()}: ALWAYS ON` : `CORNER: ${CH().special.label}`}`, VW / 2, VH - 150, 20, "#ffffff", "center");
  } else {
    const rows = pad || [
      ["A D", "MOVE    W S  AIM"],
      ["SPACE", "JUMP x2  (S+SPACE: DROP)"],
      ["J", `${CH().primary.name.toUpperCase()} (L-CLICK)`],
      ["K", `${CH().special.name.toUpperCase()} (${CH().special.passive ? "PASSIVE: ALWAYS ON" : "R-CLICK"})`],
    ];
    const box = { x: VW / 2 - 430, y: 250, w: 860, h: 40 + rows.length * 40 };
    ctx.fillStyle = "rgba(10,3,24,0.75)";
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.strokeStyle = "rgba(255,47,214,0.8)";
    ctx.lineWidth = 3;
    ctx.strokeRect(box.x, box.y, box.w, box.h);
    if (isReady(IMG.wasd) && !pad) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(IMG.wasd, box.x + 24, box.y + 22, 145, 157);
    }
    rows.forEach(([key, label], i) => {
      const sym = pad && padIsSymbol(key); // ✕ ○ □ △ come from a fallback font: draw them bigger
      hudText(key, box.x + (pad ? 40 : 200), box.y + 26 + i * 40 - (sym ? 7 : 0), sym ? 32 : 20, "#ff9b21");
      hudText(label, box.x + (pad ? 240 : 340), box.y + 26 + i * 40, 20, "#ffffff");
    });
  }
  ctx.globalAlpha = 1;
}
