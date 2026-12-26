"use strict";
// =============================================================================
// Signature kits, and the status effects they put on enemies.
//   PAINE                Cyber Bow: draw, then release heavy arrows. They
//                        knock enemies back, have a chance to pierce (grows
//                        with level), shoot flyers out of the sky (fall
//                        damage!) and make bosses bleed.
//                        FLAME ON: a radial heat wave from her heat-proof suit.
//   RONIN (tetsu)        Verdict: a slash can crit for double damage (heroes.js).
//   HACKERMAN (sudo)     EMP Blaster: a shotgun blast of EM pellets.
//                        System Glitch: hits can glitch a whole area.
//                        TIME DILATION: bullet time: the world slows, he doesn't.
//   CHROME (v3.4)        Piledriver: a hydraulic hammer, slow and heavy, an area
//                        smash that can stun (Concussion, her passive).
//                        MIRROR STEEL: passive, returns part of every hit.
//   FLYER (v3.4)         Hornet Drones and Shock Stomp: js/flyer.js.
// Enemy side: downed flyers, fall damage, bleeding/burning, glitch stutter.
// =============================================================================

// (per player in co-op: coop.js points these at the player being updated)
let heatWaves = []; // expanding Flame On rings
let codeRain = []; // Time Dilation glyph streams
let kitFx = []; // short one-off effects (reflect lines, glitch fields)

function resetKits() {
  heatWaves.length = 0;
  codeRain.length = 0;
  kitFx.length = 0;
}

// --------------------------------------------------------------- Stats ------
const playerLevel = () => (typeof progress === "undefined" ? 1 : progress.level);
// Values that grow with your level (shown on the HUD and in the DATABASE).
// v3.3: a run has about half as many levels as in v3.2, so each one grows
// them twice as much (same values at the same point of a run).
// (cap raised 0.65 -> 0.9 so the balance sheet's +60-80% bow bonus still grows with level)
const pierceChance = () => Math.min(0.9, 0.15 + 0.04 * (playerLevel() - 1) + (stats.bow ? stats.bow.pierceBonus : 0));
const glitchChance = () => Math.min(0.18, 0.06 + 0.01 * (playerLevel() - 1)); // per EMP pellet that hits
const glitchRadius = () => Math.min(280, 150 + 10 * (playerLevel() - 1));
const glitchTime = () => Math.min(1.1, 0.55 + 0.04 * (playerLevel() - 1));
// v3.4 passives (the same growth per level as the others)
const verdictChance = () => Math.min(0.4, 0.1 + 0.02 * (playerLevel() - 1)); // Tetsu: a slash crits
const stunChance = () => Math.min(0.5, 0.2 + 0.02 * (playerLevel() - 1)); // Chrome: Concussion, per minion a smash hits
const ricochetChance = () => Math.min(0.4, 0.12 + 0.02 * (playerLevel() - 1)); // Flyer: a drone round bounces on
// Chrome's Mirror Steel: the share of a hit returned (her special weapon's
// level, stats.mirror), plus a resource pickup's surge
const reflectPct = () => (stats.mirror ? stats.mirror.pct : 0.15) + (player.mirrorSurge > 0 ? MIRROR.surge : 0);

// Called from computeStats(): z = primary level, f = special level
function computeKitStats(z, f, cdMul, costMul) {
  stats.bow = {
    // (balance sheet, 2026-11-19: one heavy arrow at every level; slower
    // draws early; a big pierce bonus)
    damage: 15 + (z >= 2 ? 5 : 0) + (z >= 5 ? 6 : 0) + (z >= 8 ? 8 : 0),
    draw: byLevel([0.5, 0.5, 0.5, 0.5, 0.4, 0.4, 0.4, 0.35, 0.33], z) * cdMul,
    arrows: 1,
    knock: 400 * (z >= 7 ? 1.4 : 1),
    bleed: 6 + (z >= 5 ? 4 : 0),
    bleedTime: z >= 6 ? 6 : 4, // level 6: bosses bleed 50% longer
    speed: z >= 3 ? 2125 : 1700, // level 3: arrows fly 25% faster
    pierceBonus: byLevel([0.6, 0.6, 0.6, 0.6, 0.7, 0.7, 0.7, 0.8, 0.8], z),
  };
  // v3.4: weapons level up only after a boss or from a weapon crate, so the
  // first boss is fought with level 1-2 weapons: Flame On costs less heat
  // (36, 30 from level 3; was 44 / 36) so Paine can panic-button the
  // Overseer's bullets more often (bot sims at 1 life: 50/67% -> 67/67%)
  stats.heatwave = {
    radius: 300 * (1 + 0.12 * (f - 1)),
    damage: 30 * (1 + 0.25 * (f - 1)),
    cost: (f >= 3 ? 30 : 36) * costMul,
    burn: f >= 4,
    echo: f >= 6,
  };
  // v3.3 EMP Blaster, a shotgun (kits.js fireEmpBlast). The balance sheet
  // (2026-11-19) mapped onto it: a pellet hits for half a wave; 1/2/3 waves
  // -> 5/7/9 pellets; wave height 100-140 -> the cone's width and the
  // pellets' size; the cooldown and range as they were. v3.4: +1 pellet
  // damage at every level (5/6/9: a point-blank blast, every pellet on one
  // target, is 30 at level 2 and 81 at level 7) and pellets keep 60% of it at
  // full range (was 45%): Sudo's level-1 blaster has to carry the Overseer
  // fight now (it took 95-100 s against Tetsu's 63)
  const height = byLevel([100, 100, 100, 110, 120, 125, 130, 135, 140], z);
  stats.em = {
    pellets: 5 + (z >= 3 ? 2 : 0) + (z >= 6 ? 2 : 0),
    damage: 5 + (z >= 2 ? 1 : 0) + (z >= 7 ? 3 : 0), // per pellet, up close
    cooldown: byLevel([0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.6, 0.6, 0.6], z) * cdMul,
    range: 640 * (z >= 5 ? 1.25 : 1),
    spread: height / 500, // rad each side of the aim: the cone
    pellet: Math.round(height / 6), // px: a pellet's hit radius at full size
    falloff: 0.6, // the damage a pellet keeps at full range
    slow: z >= 8 ? 0.45 : 0.6,
  };
  // v3.4: longer (2.5 s from level 1, 3 s at level 6; was 1.5 / 2 / 2.5) and a
  // lot cheaper (30 RAM, 22 from level 3; was 45 / 34): the glass cannon's
  // only shield in a boss fight, so it has to come round often. Bot sims at 1
  // life, 32 runs a cell: ~31/38% -> 50/44% (cost, 2 s) -> 66/66% (with 2.5 s
  // and 95 HP); 3 lives stays 100%
  stats.dilation = {
    duration: byLevel([2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 3], f), // v3.4 lead: 2.5 s from level 1 (1-life sims)
    cost: (f >= 3 ? 22 : 30) * costMul,
    scale: f >= 4 ? 0.18 : 0.25,
    dmgMul: 1.4 + 0.08 * (f - 1),
    freezeShots: f >= 6,
  };
  // v3.4 CHROME: the Piledriver (z) and Mirror Steel (f). A swing is the
  // wind-up, then the recovery after the smash (the time between two smashes).
  const swing = (z >= 4 ? 0.85 : 1) * (z >= 7 ? 0.85 : 1) * cdMul;
  stats.hammer = {
    damage: 34 + (z >= 2 ? 8 : 0) + (z >= 5 ? 10 : 0) + (z >= 8 ? 14 : 0),
    radius: 120 * (z >= 3 ? 1.25 : 1) * (z >= 7 ? 1.15 : 1),
    windup: 0.36 * swing,
    recover: 0.5 * swing,
    shatter: z >= 5, // the smash knocks enemy shots near the impact out of the air
    crush: z >= 6 ? 1.3 : 1, // stunned enemies take this much more
    quake: z >= 8, // shockwaves roll out along the floor
  };
  stats.mirror = {
    pct: byLevel([0.15, 0.15, 0.2, 0.2, 0.25, 0.25, 0.35], f),
    stagger: f >= 3, // reflections stagger minions
    splash: f >= 5, // ...and splash to two more enemies
    charge: f >= 6, // ...and charge her next smash
  };
  computeFlyerStats(z, f, cdMul, costMul); // v3.4 FLYER: drones and Shock Stomp (flyer.js)
}

// The passive on the HUD: one line, or two for Hackerman (glitch, then the
// hijack chance of each glitch); passiveLine() joins them for small panels
function passiveLines() {
  const p = player;
  const pct = (k) => Math.round(k * 100) + "%";
  if (p.char === "paine") return [`PIERCE ${pct(pierceChance())}`];
  if (p.char === "tetsu") return [`VERDICT ${pct(verdictChance())}`];
  if (p.char === "chrome") return [`STUN ${pct(stunChance())}`]; // (Mirror Steel's share sits in the meter: drawKitMeter)
  if (p.char === "flyer") return [`RICOCHET ${pct(ricochetChance())}`];
  return [`GLITCH ${pct(glitchChance())}`, `HIJACK ${pct(hijackChance())}`]; // (radius, caps: see the DATABASE)
}
const passiveLine = () => passiveLines().join(" ");

// =============================================================== PAINE ======
// Cyber Bow: hold to draw (the aim keeps tracking), release at full draw
// Like primaryAim(), but a queued tap is only peeked at: one tap = one arrow,
// consumed on release (so quick taps aren't swallowed by a single draw)
function bowAim() {
  if (input.shots.length) {
    const t = input.shots[0];
    const pc = centerOf(player);
    return { x: t.x - pc.x, y: t.y - (pc.y - 10), assist: false };
  }
  if (zapHeld()) return holdAim();
  if (settings.autoFire) return autoAim(1000, 1700);
  return null;
}

function updateBow(dt) {
  const p = player;
  const B = stats.bow;
  p.zapCd -= dt;
  p.releaseT = Math.max(0, (p.releaseT || 0) - dt);
  if (p.draw) {
    // let go of fire mid-draw (with auto-fire off): the arrow is never loosed
    if (!input.shots.length && !zapHeld() && !settings.autoFire) {
      p.draw = null;
      return;
    }
    const aim = bowAim() || p.draw.aim;
    p.draw.aim = aim;
    p.draw.t += dt;
    faceToward(aim.x, bowAngle(aim.x, aim.y, aim.assist, aim.cone)); // (the art aims where the arrow will go)
    if (p.draw.t >= B.draw * (p.overdrive > 0 ? 0.55 : 1)) {
      p.draw = null;
      if (input.shots.length) input.shots.shift();
      fireZap(aim.x, aim.y, aim.assist, aim.cone); // release!
    }
    return;
  }
  if (p.zapCd > 0) return;
  const aim = bowAim();
  if (!aim) return;
  p.draw = { t: 0, aim };
  faceToward(aim.x, bowAngle(aim.x, aim.y, aim.assist, aim.cone));
  synth.play("bowDraw");
}

// Which attack frame to show: drawing (0-1), then release (2-3)
function bowFrame() {
  const p = player;
  if (p.pierceFlash > 0) return 4;
  if (p.draw) return p.draw.t / stats.bow.draw < 0.45 ? 0 : 1;
  return p.releaseT > 0.1 ? 2 : 3;
}

// The shot's angle: the aim, snapped onto an enemy inside the assist cone
// (twin-stick, keys). The bow art shows this angle while she draws, too.
function bowAngle(ax, ay, assist, cone) {
  const pc = centerOf(player);
  const sy = pc.y - 14;
  let a = Math.atan2(ay, ax);
  if (assist) {
    const t = nearestEnemy(pc.x, sy, 1300, (e) => onScreen(e) && Math.abs(angleDiff(Math.atan2(centerOf(e).y - sy, centerOf(e).x - pc.x), a)) < (cone || 0.35));
    if (t) a = Math.atan2(centerOf(t).y - sy, centerOf(t).x - pc.x);
  }
  return a;
}

function releaseArrows(ax, ay, assist, cone) {
  const p = player;
  const B = stats.bow;
  const pc = centerOf(p);
  const a = bowAngle(ax, ay, assist, cone);
  faceToward(Math.cos(a), a);
  p.releaseT = 0.2;
  p.zapCd = 0.08;
  // the arrow leaves from the tip of the arrow drawn in the art for this angle
  // (player.js bowTip); without the aim art, 40px out from her chest as before
  const tip = bowTip(a);
  const n = B.arrows;
  let pierced = false;
  for (let i = 0; i < n; i++) {
    const aa = a + (i - (n - 1) / 2) * 0.09;
    const pierce = Math.random() < pierceChance();
    pierced = pierced || pierce;
    const x = tip ? tip.x : pc.x + Math.cos(aa) * 40;
    const y = tip ? tip.y : pc.y - 14 + Math.sin(aa) * 40;
    playerShots.push({ x, y, vx: Math.cos(aa) * B.speed, vy: Math.sin(aa) * B.speed, r: 12, angle: aa, life: 1.1, damage: B.damage, pierce: pierce ? 3 : 0, piercing: pierce, hit: new Set(), kind: "arrow" });
  }
  if (pierced) p.pierceFlash = 0.25;
  p.vx -= Math.cos(a) * 60; // a little recoil
  camera.shake = Math.max(camera.shake, 2);
  synth.play("bowRelease");
}

function arrowHit(s, e) {
  const dir = Math.sign(s.vx) || 1;
  const c = centerOf(e);
  if (e.boss) {
    // bosses don't budge, but they bleed
    damageEnemy(e, s.damage, { source: "arrow", fromX: s.x - s.vx });
    applyDot(e, "bleed", stats.bow.bleed, stats.bow.bleedTime);
  } else {
    damageEnemy(e, s.damage, { source: "arrow", kbX: dir * stats.bow.knock, kbY: -140, fromX: s.x - s.vx, knock: true, pierce: s.piercing });
    if (!e.dead && !e.def.walker) downEnemy(e, dir);
  }
  burst(c.x, c.y, s.piercing ? 8 : 5, s.piercing ? "#ffffff" : "#ff4a6a", 280);
  synth.play(s.piercing ? "arrowPierce" : "arrowHit");
}

// FLAME ON: a ring of heat rolls out from her suit
function updateHeatWave(dt) {
  const p = player;
  const H = stats.heatwave;
  p.specialCd -= dt;
  p.flameFlash = Math.max(0, (p.flameFlash || 0) - dt);
  p.flamePortraitT = Math.max(0, (p.flamePortraitT || 0) - dt);
  const pressed = specialPressed();
  let want = pressed;
  if (!want && settings.autoFlame && !bossLocked() && p.specialCd <= 0 && p.heat >= H.cost) {
    const pc = centerOf(p);
    const close = enemies.filter((e) => !e.dead && circleHitsBox(pc.x, pc.y, H.radius * 0.7, e)).length;
    const shots = enemyShots.some((s) => s.kind !== "meteor" && Math.hypot(s.x - pc.x, s.y - pc.y) < 220);
    const point = nearestEnemy(pc.x, pc.y, 150); // something right on top of her
    want = close >= 2 || (close >= 1 && (shots || !!point)) || (!!game.boss && close >= 1 && p.hp < stats.maxHp * 0.5);
  }
  if (!want || p.specialCd > 0) return;
  if (p.heat < H.cost) {
    if (pressed) popup("NEED HEAT", p.x + p.w / 2, p.y - 20, "#ff9b21", 22);
    return;
  }
  p.heat -= H.cost;
  p.specialCd = 3.5; // a real cooldown: Flame On is a panic button, not a stance
  flameOn(H.damage);
}

function flameOn(damage) {
  const p = player;
  const pc = centerOf(p);
  heatWaves.push({ x: pc.x, y: pc.y, r: 20, max: stats.heatwave.radius, t: 0, dur: 0.45, hit: new Set(), damage, echo: stats.heatwave.echo });
  p.invuln = Math.max(p.invuln, 0.15);
  p.flameFlash = 0.6;
  p.flamePortraitT = 0.35;
  slowMo(0.35, 0.2);
  squash(1.25, 0.8);
  dust(pc.x, p.y + p.h, 14, 2);
  burst(pc.x, pc.y, 24, "#ff9b21", 520);
  camera.shake = Math.max(camera.shake, 10);
  synth.play("flameOn");
  synth.play("heatWave");
  if (Math.random() < 0.4) say("special");
}

function updateHeatWaves(dt) {
  for (let i = heatWaves.length - 1; i >= 0; i--) {
    const w = heatWaves[i];
    w.t += dt;
    const k = Math.min(1, w.t / w.dur);
    w.r = 20 + (w.max - 20) * (1 - (1 - k) * (1 - k));
    if (k < 1) {
      enemies.forEach((e) => {
        if (e.dead || e.hijackT > 0 || w.hit.has(e)) return; // (it doesn't shove your hijacked ones)
        const c = centerOf(e);
        if (Math.hypot(c.x - w.x, c.y - w.y) - Math.min(e.w, e.h) * 0.4 > w.r) return;
        w.hit.add(e);
        const dir = Math.sign(c.x - w.x) || 1;
        if (e.boss) damageEnemy(e, w.damage, { source: "heat" });
        else damageEnemy(e, w.damage, { source: "heat", kbX: dir * 760, kbY: -280, knock: true });
        if (stats.heatwave.burn) applyDot(e, "burn", w.damage * 0.25, 2.5);
      });
      // it's defensive too: the heat burns bullets out of the air
      for (let j = enemyShots.length - 1; j >= 0; j--) {
        const s = enemyShots[j];
        if (s.kind === "meteor" || s.kind === "snipe") continue;
        if (Math.hypot(s.x - w.x, s.y - w.y) < w.r) {
          burst(s.x, s.y, 4, "#ffb35a", 160);
          enemyShots.splice(j, 1);
        }
      }
      crates.forEach((c) => c.alive && circleHitsBox(w.x, w.y, w.r, c) && damageCrate(c, w.damage));
    } else if (w.echo) {
      w.echo = false; // level 6: a second, weaker wave
      const pc = centerOf(player);
      heatWaves.push({ x: pc.x, y: pc.y, r: 20, max: w.max * 0.8, t: -0.05, dur: 0.4, hit: new Set(), damage: w.damage * 0.6, echo: false });
    }
    if (w.t > w.dur + 0.3) heatWaves.splice(i, 1);
  }
}

// ============================================================= CHROME =======
// (v3.4) Piledriver: a hydraulic hammer. Fire to swing: a visible wind-up
// (the aim keeps tracking, like the bow's draw), then the SMASH lands at a
// point in front of her, toward the aim, and hits everything within the
// impact's radius (on the floor when the point is near it). Each minion it
// hits rolls Concussion, her passive, for a 1 s stun. Bosses never stun: any
// stun cancels the Overseer's laser and the vent window that rewards dodging
// it (the same rule as Mirror Steel's stagger).
const HAMMER = {
  reach: 90, // px from her chest to the impact, when the art has no fx.hammer anchor
  pitch: [-1.2, 1.25], // rad: how far up / down from level she can aim it
  ground: 110, // an impact this close above a floor lands on it
  bossMul: 0.6, // bosses are huge melee targets (Tetsu's blade: 0.55)
  stun: 1, // s
  kb: 560, // the shove, away from the impact
  lift: -340,
  slow: 0.55, // her run speed while she winds up
  pose: 0.3, // s the smash / recover frames hold after the impact
};
// Mirror Steel (her special weapon, passive): see stats.mirror for the levels
const MIRROR = {
  max: 0.5, // the share the HUD meter's bar is scaled to
  surge: 0.15, // a resource pickup's surge adds this share...
  surgeTime: 8, // ...for this long (she has no meter to fill)
  charge: 1.4, // level 6: a reflection charges the next smash
  splash: 260, // px: level 5's splash reaches this far
};

// Like bowAim(): a queued tap is only peeked at, consumed by the smash
function hammerAim() {
  if (input.shots.length) {
    const t = input.shots[0];
    const pc = centerOf(player);
    return { x: t.x - pc.x, y: t.y - (pc.y - 10), assist: false };
  }
  if (zapHeld()) return holdAim();
  if (settings.autoFire) return autoAim(HAMMER.reach + stats.hammer.radius + 60, 0);
  return null;
}

function updateHammer(dt) {
  const p = player;
  const S = stats.hammer;
  p.zapCd -= dt;
  p.smashT = Math.max(0, (p.smashT || 0) - dt);
  if (p.smash) {
    // let go of fire mid-swing (auto-fire off): she lowers the hammer
    if (!input.shots.length && !zapHeld() && !settings.autoFire) {
      p.smash = null;
      p.fireAnim = 0;
      return;
    }
    const aim = hammerAim() || p.smash.aim;
    p.smash.aim = aim;
    p.smash.t += dt;
    faceToward(aim.x, Math.atan2(aim.y, aim.x));
    if (p.smash.t >= p.smash.dur) {
      p.smash = null;
      if (input.shots.length) input.shots.shift();
      hammerSmash(aim);
    }
    return;
  }
  if (p.zapCd > 0) return;
  const aim = hammerAim();
  if (!aim) return;
  const dur = S.windup * (p.overdrive > 0 ? 0.6 : 1);
  p.smash = { t: 0, dur, aim };
  faceToward(aim.x, Math.atan2(aim.y, aim.x));
  startAttackAnim(dur + HAMMER.pose);
  synth.play("hammerWindup");
}

// Which attack frame to show: wind-up and overhead (0-1), the SMASH, then
// the recovery (2-3)
function hammerFrame() {
  const p = player;
  if (p.smash) return p.smash.t / p.smash.dur < 0.55 ? 0 : 1;
  return p.smashT > HAMMER.pose * 0.45 ? 2 : 3;
}

// Where a smash toward `aim` lands: { x, y, a, grounded }. How far ahead:
// where the art's hammer head lands on the smash frame (the art contract's
// fx.hammer, kept to a sane range), else HAMMER.reach.
function hammerImpact(aim) {
  const p = player;
  const pc = centerOf(p);
  const dir = p.facing;
  const fx = heroFx() || {}; // (crouched: the crouch smash's reach)
  const reach = fx.hammer ? clamp(fx.hammer[0], 60, 110) : HAMMER.reach;
  // the front half only: level, tipped up or down by the aim
  const pitch = clamp(Math.atan2(aim.y, Math.abs(aim.x) < 1e-3 ? 1e-3 : Math.abs(aim.x)), HAMMER.pitch[0], HAMMER.pitch[1]);
  const x = pc.x + dir * Math.cos(pitch) * reach;
  let y = pc.y - 6 + Math.sin(pitch) * reach;
  const floor = surfaceBelow(x, Math.min(y, p.y + p.h) - 4);
  const grounded = floor - y < HAMMER.ground;
  if (grounded) y = floor - 14;
  return { x, y, a: Math.atan2(Math.sin(pitch), dir * Math.cos(pitch)), grounded, floor };
}

function hammerSmash(aim) {
  const p = player;
  const S = stats.hammer;
  const at = hammerImpact(aim);
  const R = S.radius;
  const charged = p.mirrorCharge > 0;
  p.mirrorCharge = 0;
  const dmg = S.damage * (charged ? MIRROR.charge : 1);
  p.smashT = HAMMER.pose;
  p.zapCd = S.recover * (p.overdrive > 0 ? 0.6 : 1);
  p.fireAngle = at.a;
  let stunned = 0;
  let landed = 0;
  for (const e of enemies) {
    if (e.dead || e.hijackT > 0 || !circleHitsBox(at.x, at.y, R, e)) continue; // (your hijacked ones are spared)
    landed++;
    const c = centerOf(e);
    const dir = Math.sign(c.x - at.x) || p.facing;
    let d = dmg * (e.stun > 0 ? S.crush : 1);
    if (e.boss) {
      damageEnemy(e, d * HAMMER.bossMul, { source: "hammer", fromX: at.x });
      continue;
    }
    // Concussion: a roll for every minion hit (bosses never stun, see HAMMER)
    const stun = Math.random() < stunChance();
    damageEnemy(e, d, { source: "hammer", kbX: dir * HAMMER.kb, kbY: HAMMER.lift, fromX: at.x, breaksGuard: true, knock: true });
    if (stun && !e.dead) {
      e.stun = Math.max(e.stun || 0, HAMMER.stun);
      stunned++;
      if (stunned <= 3) popup("STUN", c.x, e.y - 36, "#ff4fd8", 18, 0.6);
    }
    burst(c.x, c.y, 6, "#ff4fd8", 300);
  }
  crates.forEach((c) => c.alive && circleHitsBox(at.x, at.y, R, c) && damageCrate(c, dmg));
  // level 5: the blast knocks enemy shots out of the air around the impact
  if (S.shatter) {
    for (let j = enemyShots.length - 1; j >= 0; j--) {
      const s = enemyShots[j];
      if (s.tick || s.kind === "meteor" || s.kind === "snipe" || Math.hypot(s.x - at.x, s.y - at.y) > R * 0.85) continue;
      burst(s.x, s.y, 5, "#ffd1f4", 200);
      enemyShots.splice(j, 1);
    }
  }
  // level 8: shockwaves roll out both ways along the floor it hit (flyer.js)
  if (S.quake && at.grounded) [-1, 1].forEach((d) => spawnGroundWave(at.x, at.floor, d, { damage: dmg * 0.5, color: "#ff4fd8", source: "hammer" }));
  kitFx.push({ type: "smash", x: at.x, y: at.y, r: R, grounded: at.grounded, charged, life: 0.4, max: 0.4 });
  ring(at.x, at.y, R, charged ? "#ffffff" : "#ff4fd8");
  burst(at.x, at.y, charged ? 22 : 14, charged ? "#ffffff" : "#ffb3ef", 420);
  if (at.grounded) dust(at.x, at.y + 12, 14, 2);
  p.vx *= 0.25; // planted
  squash(1.2, 0.85);
  camera.shake = Math.max(camera.shake, charged ? 12 : 8);
  if (landed) hitStop(TUNING.hitStop.smash); // (main.js: the hammer's weight)
  if (coop.active.id) gamepads.rumble(coop.active.slot, 0.5, 0.4, 120);
  synth.play("hammerSmash", { rate: charged ? 0.85 : 1 });
  if (stunned) synth.play("stun");
}

// (heroes.js: on top of the run speed) she slows down to wind the hammer up
const kitSpeedMul = () => (player.smash ? HAMMER.slow : 1);

// MIRROR STEEL (her special weapon, passive): a share of every hit goes
// straight back to whoever dealt it. Reflected damage never comes back
// (enemies don't reflect), so no loops. Its levels: stats.mirror.
function mirrorSteel(src, incoming) {
  const p = player;
  p.mirrorFlash = 0.35; // (the HUD meter and the touch button light up)
  if (!src || src === p || src.dead || !(src.hp > 0) || src.hijackT > 0) return;
  const M = stats.mirror;
  const dmg = incoming * reflectPct();
  if (dmg <= 0) return;
  const pc = centerOf(p);
  const c = centerOf(src);
  damageEnemy(src, dmg, { source: "reflect" });
  // level 3: staggers minions. Not bosses: any stun cancels the Overseer's
  // laser, and with it the vent window that rewards dodging it.
  if (M.stagger && !src.boss) src.stun = Math.max(src.stun || 0, 0.4);
  if (M.splash) {
    // level 5: the reflection splashes to two more enemies nearby
    let n = 0;
    for (const e of enemies) {
      if (n >= 2 || e.dead || e === src || e.hijackT > 0) continue;
      const o = centerOf(e);
      if (Math.hypot(o.x - c.x, o.y - c.y) >= MIRROR.splash) continue;
      damageEnemy(e, dmg * 0.5, { source: "reflect" });
      kitFx.push({ type: "reflect", x1: c.x, y1: c.y, x2: o.x, y2: o.y, life: 0.25, max: 0.25 });
      n++;
    }
  }
  if (M.charge) p.mirrorCharge = 1; // level 6: the next smash hits 40% harder
  kitFx.push({ type: "reflect", x1: pc.x, y1: pc.y - 10, x2: c.x, y2: c.y, life: 0.3, max: 0.3 });
  burst(c.x, c.y, 8, "#e8ecff", 320);
  popup(`REFLECT ${Math.round(dmg)}`, c.x, src.y - 20, "#e8ecff", 20, 0.8);
  synth.play("reflect");
  if (dmg >= 6 && Math.random() < 0.2) say("special");
}

// The special button for an IC whose special weapon is passive (Chrome): it
// does nothing but say so, now and then
function passiveSpecial(dt) {
  const p = player;
  p.mirrorFlash = Math.max(0, (p.mirrorFlash || 0) - dt);
  p.mirrorSurge = Math.max(0, (p.mirrorSurge || 0) - dt);
  p.passiveHint = Math.max(0, (p.passiveHint || 0) - dt);
  if (specialPressed() && p.passiveHint <= 0) {
    p.passiveHint = 3;
    popup(`${CH().special.name.toUpperCase()}: ALWAYS ON`, p.x + p.w / 2, p.y - 24, "#e8ecff", 18, 0.9);
  }
}

// ------------------------------------------------- Resource, HUD, buttons ---
// An IC whose special weapon is passive has no resource (Chrome)
const passiveSpecialIC = (ic) => !!(CHARACTERS[ic] && CHARACTERS[ic].special.passive);

// The resource pickup (pickups.js applyPowerup): Chrome has no meter to fill,
// so hers is a MIRROR SURGE instead. True when it was handled here.
function kitResourcePickup() {
  const p = player;
  if (!passiveSpecialIC(p.char)) return false;
  const pc = centerOf(p);
  p.mirrorSurge = MIRROR.surgeTime;
  p.mirrorFlash = 0.6;
  popup(`MIRROR SURGE +${Math.round(MIRROR.surge * 100)}%`, pc.x, p.y - 30, "#e8ecff", 28, 1.2);
  burst(pc.x, pc.y, 18, "#e8ecff", 340);
  ring(pc.x, pc.y, 140, "#ff4fd8");
  synth.play("mirrorSurge");
  legendFirst("legend.ic.chrome.surge");
  return true;
}

// Is a skill offered at all (level-ups, the loadout wall)? Shock Stomp is
// Flyer's special weapon now: the old shared card never is (its UPGRADES
// entry is the weapons rework's to remove). Heat Sink fills a resource and
// cheapens a special: no use to a team with nothing but passive specials.
const skillUseful = (u) => u.id !== "stomp" && (u.id !== "sink" || teamICs().some((ic) => !passiveSpecialIC(ic)));

// THE LEGEND's line for an IC's moment, once a session (a neon note)
const legendSaid = new Set();
function legendFirst(group) {
  if (legendSaid.has(group) || typeof narrator === "undefined" || !narrator.group(group).length) return;
  legendSaid.add(group);
  narrator.say(narrator.variant(group), null, { note: true, context: { screen: "game", event: group.split(".").pop() } });
}

// The resource area of a HUD panel: the IC's meter and its name, or for a
// passive special weapon its state (Chrome: "MIRROR" with the share returned
// in the bar, lit when it reflects or surges); Flyer's drones under it.
// Returns the x where the label ends (the passive line goes after it).
function kitMeter() {
  const p = player;
  const ch = CH();
  if (!ch.special.passive) return { label: ch.resource.name, value: "", frac: p.heat / TUNING.heat.max, color: ch.resource.color, bar: ch.resource.color, lit: 0 };
  const pct = reflectPct();
  const surge = p.mirrorSurge > 0;
  return { label: "MIRROR", value: `${Math.round(pct * 100)}%`, frac: clamp(pct / MIRROR.max, 0, 1), color: surge ? "#ffffff" : "#e8ecff", bar: surge ? "#ff4fd8" : "#e8ecff", lit: Math.max(p.mirrorFlash || 0, surge ? 0.25 + 0.15 * Math.sin(game.time * 10) : 0) };
}
function drawKitMeter(x, y, w, h, labelX, size) {
  const m = kitMeter();
  drawBar(x, y, w, h, m.frac, 0, m.bar);
  if (m.lit > 0) {
    ctx.fillStyle = `rgba(255,255,255,${Math.min(0.8, m.lit * 1.6)})`;
    ctx.fillRect(x, y, w * m.frac, h);
  }
  if (m.value) hudText(m.value, x + w * m.frac + 8, y + h / 2, Math.max(10, h - 4), "#ffffff", "left", "middle"); // (Chrome: the share returned)
  hudText(m.label, labelX, y, size, m.color);
  if (player.char === "flyer") drawDronePips(x, y + h + 6, w); // (flyer.js)
  ctx.font = fontPx(size);
  return labelX + ctx.measureText(m.label).width;
}

// The touch SPECIAL button (main.js syncSpecialButton): its label, the ring
// (the resource) and its state. A passive special weapon shows its state on
// a button that can't be pressed: Mirror Steel's share, lit when it reflects.
function specialButtonView() {
  const ch = CH();
  const p = player;
  if (ch.special.passive) return { label: `${ch.special.label} ${Math.round(reflectPct() * 100)}%`, fill: clamp(reflectPct() / MIRROR.max, 0, 1), on: p.mirrorFlash > 0 || p.mirrorSurge > 0, passive: true };
  return { label: ch.special.label, fill: clamp(p.heat / TUNING.heat.max, 0, 1), on: ch.special.hold ? input.buttons.flame : false, passive: false };
}

// ========================================================== HACKERMAN =======
// EMP Blaster (v3.3): a shotgun. Each blast fans EM pellets out in a cone
// that widens as they fly. Point-blank the whole blast lands on one target;
// far off it covers a crowd, but fewer pellets find each enemy and each one
// hits softer (the damage falls off with the distance flown). Pellets slow
// what they hit, can System Glitch it and get the Time Dilation bonus.
// Tuning (the per-level numbers are in computeKitStats):
const EMP = {
  speed: 1250, // px/s
  near: 170, // px flown at full damage...
  // (falloff: the share left at full range, stats.em.falloff)
  pierce: 1, // enemies a pellet passes through (EM shrugs off the first; the next one stops it)
  jitter: 0.05, // rad of random scatter per pellet: a shotgun, not a laser
  grow: 0.3, // s for a pellet to swell to full size
};

// Where the blast leaves the EMP Blaster: the hero art's muzzle (or dish)
// anchor, read live so a redrawn prop just works; the old sheets fire from
// his chest. v3.5.6: standing, the muzzle of the aim row for `angle` (the
// blaster turned that way: player.js aimPose), when his aim rows are loaded.
function empMuzzle(angle) {
  const p = player;
  const pc = centerOf(p);
  const fx = heroFx() || {}; // (crouched: the muzzle down low)
  const art = heroArt();
  const A = art && art.aim;
  const k = A && A.img && A.muzzles && !p.crouch && angle !== undefined ? aimStep(art, angle, p.facing, A) : -1;
  const a = k >= 0 ? A.muzzles[k][0] : fx.muzzle || fx.dish || fx.blaster;
  return a ? { x: pc.x + p.facing * a[0], y: p.y + p.h + a[1] } : { x: pc.x + p.facing * 30, y: pc.y - 10 };
}

function updateEmitter(dt) {
  const p = player;
  const M = stats.em;
  trackAim(p, dt); // v3.5.6: the blaster follows a held aim between blasts (player.js)
  p.zapCd -= dt;
  if (p.zapCd > 0) return;
  const aim = primaryAim(M.range + 200, EMP.speed);
  if (!aim) return;
  const pc = centerOf(p);
  const sy = pc.y - 10;
  // aim is a point (mouse, tap, auto-aim: an offset from his chest) or a
  // direction (keys, stick); keys and sticks get a little help finding a target
  let tx = pc.x + aim.x;
  let ty = sy + aim.y;
  if (Math.hypot(aim.x, aim.y) < 40) {
    tx = pc.x + aim.x * 400;
    ty = sy + aim.y * 400;
  }
  if (aim.assist) {
    const want = Math.atan2(ty - sy, tx - pc.x);
    const t = nearestEnemy(pc.x, sy, M.range + 200, (e) => onScreen(e) && Math.abs(angleDiff(Math.atan2(centerOf(e).y - sy, centerOf(e).x - pc.x), want)) < (aim.cone || 0.4));
    if (t) ({ x: tx, y: ty } = centerOf(t));
  }
  const a0 = Math.atan2(ty - sy, tx - pc.x);
  faceToward(Math.cos(a0), a0);
  // v3.5.6: a steep shot stands him up as it fires (canCrouch would, a
  // frame later): it leaves the standing blaster, turned to its aim
  if (p.crouch && Math.abs(aimPitch(a0, p.facing)) > CROUCH.band) setCrouch(p, false);
  p.aimAngle = a0; // v3.5.6: the aim row the blast plays on (and the hold after it)
  p.aimRaw = Math.atan2(aim.y, aim.x); // (before the assist: trackAim)
  p.aimHoldT = AIM_POSE.hold;
  const mz = empMuzzle(a0);
  // from the muzzle to the target (anything closer than the muzzle: from his chest)
  const a = Math.hypot(tx - pc.x, ty - sy) > 70 ? Math.atan2(ty - mz.y, tx - mz.x) : Math.atan2(ty - sy, tx - pc.x);
  p.fireAngle = a;
  startAttackAnim(0.26);
  fireEmpBlast(mz.x, mz.y, a);
  p.zapCd = M.cooldown * (p.overdrive > 0 ? 0.5 : 1);
  p.vx -= Math.cos(a) * 90; // the kick
  camera.shake = Math.max(camera.shake, 2);
  synth.play("emDischarge");
  if (Math.random() < 0.25) synth.play("laptop", { volume: 0.5 });
}

// One blast: the pellets fan evenly across the cone, a little scattered.
// They share `blast` (one damage number per enemy, adding up as they land).
function fireEmpBlast(x, y, a) {
  const M = stats.em;
  const n = M.pellets;
  const blast = { hits: new Map() };
  for (let i = 0; i < n; i++) {
    const k = n > 1 ? (i / (n - 1)) * 2 - 1 : 0; // -1..1 across the fan
    const aa = a + k * M.spread + rand(-EMP.jitter, EMP.jitter);
    const sp = EMP.speed * rand(0.94, 1.06);
    playerShots.push({ x, y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, r: M.pellet * 0.55, angle: aa, life: M.range / sp, damage: M.damage, pierce: EMP.pierce, hit: new Set(), kind: "em", age: 0, flown: 0, blast });
  }
  // the muzzle flash and the faint wavefront rolling out (drawKitFx)
  kitFx.push({ type: "empFlash", x, y, a, spread: M.spread, life: 0.09, max: 0.09 });
  kitFx.push({ type: "empArc", x, y, a, spread: M.spread, range: M.range, life: M.range / EMP.speed, max: M.range / EMP.speed });
}

// Called by updatePlayerShots (player.js): the pellet swells as it flies
function updateEmPellet(s, dt) {
  s.age += dt;
  s.flown += Math.hypot(s.vx, s.vy) * dt;
  s.r = stats.em.pellet * (0.55 + 0.45 * Math.min(1, s.age / EMP.grow));
}

// The damage a pellet deals after flying `flown` px: full up close, then
// down to stats.em.falloff at full range
const empDamage = (base, flown) => base * (1 - (1 - stats.em.falloff) * clamp((flown - EMP.near) / Math.max(1, stats.em.range - EMP.near), 0, 1));

function emHit(s, e) {
  const before = e.hp;
  damageEnemy(e, empDamage(s.damage, s.flown), { source: "em", fromX: s.x - s.vx, quiet: true });
  slowEnemy(e, stats.em.slow, 1);
  const c = centerOf(e);
  burst(s.x, s.y, 3, "#b06cff", 200);
  // one damage number per enemy per blast that adds up (not a pellet's worth each)
  const dealt = before - e.hp;
  if (dealt > 0 && s.blast) {
    let n = s.blast.hits.get(e);
    if (!n || !(n.life > 0)) {
      popup("", c.x + rand(-14, 14), e.y - 6, e.vulnT > 0 ? "#5aff7a" : "#ffffff", 22, 0.6);
      n = popups[popups.length - 1];
      n.total = 0;
      n.pellets = 0;
      s.blast.hits.set(e, n);
    }
    n.total += dealt;
    n.pellets++;
    n.text = String(n.total >= 1 ? Math.round(n.total) : Math.round(n.total * 10) / 10);
    n.life = n.max;
    if (n.pellets === 5) ring(c.x, c.y, 70, "#e9d9ff"); // most of a blast on one target: a point-blank BURST
  }
  if (Math.random() < glitchChance()) systemGlitch(c.x, c.y); // (each pellet: glitchChance is per pellet)
}

// System Glitch: everything near the hit stutters for a moment. The cooldown
// is per Hackerman (the bound player: emHit runs for the shooter).
function systemGlitch(x, y) {
  if (player.glitchCd > 0) return;
  player.glitchCd = 0.25;
  const r = glitchRadius();
  const t = glitchTime();
  let n = 0;
  enemies.forEach((e) => {
    if (e.dead || e.hijackT > 0) return; // (your hijacked ones don't stutter)
    const c = centerOf(e);
    if (Math.hypot(c.x - x, c.y - y) > r) return;
    if (e.boss && !hijackBossGlitch(e)) return; // (a boss stutters every so often, not all fight long)
    e.glitchT = Math.max(e.glitchT || 0, e.boss ? t * 0.4 : t);
    n++;
  });
  // ...and it's an EMP: a chance to hijack the nearest ones (hijack.js)
  tryHijack(x, y, r);
  kitFx.push({ type: "glitch", x, y, r, life: 0.4, max: 0.4 });
  glyphBurst(x, y, 6);
  synth.play("glitch");
  if (n >= 3) popup("SYSTEM GLITCH", x, y - 60, "#b06cff", 20, 0.7);
}

// TIME DILATION: the world slows down; Hackerman doesn't (and hits harder)
function updateDilation(dt) {
  const p = player;
  const D = stats.dilation;
  p.specialCd -= dt;
  p.glitchCd = (p.glitchCd || 0) - dt;
  if (p.dilation > 0) {
    p.dilation -= dt;
    if (p.dilation <= 0) endDilation();
  }
  const pressed = specialPressed();
  let want = pressed;
  if (!want && settings.autoFlame && !bossLocked() && !(p.dilation > 0) && p.specialCd <= 0 && p.heat >= D.cost) {
    const pc = centerOf(p);
    const near = enemies.filter((e) => !e.dead && Math.hypot(centerOf(e).x - pc.x, centerOf(e).y - pc.y) < 520).length;
    const danger = enemyShots.filter((s) => Math.hypot(s.x - pc.x, s.y - pc.y) < 400).length >= 3 || !!(game.boss && game.boss.beam && game.boss.beam.on);
    want = near >= 5 || danger || (!!game.boss && p.hp < stats.maxHp * 0.6);
  }
  if (!want || p.dilation > 0 || p.specialCd > 0) return;
  if (p.heat < D.cost) {
    if (pressed) popup("NEED RAM", p.x + p.w / 2, p.y - 20, "#b06cff", 22);
    return;
  }
  p.heat -= D.cost;
  p.dilation = p.dilationMax = D.duration;
  p.specialPoseT = SPECIAL_POSE; // v3.5.4: his special row (heroFrame), where his art has it
  p.specialCd = 1;
  game.dilationFlash = 0.45;
  const pc = centerOf(p);
  ring(pc.x, pc.y, 420, "#5aff7a");
  ring(pc.x, pc.y, 260, "#ffffff");
  camera.shake = Math.max(camera.shake, 8);
  synth.play("dilationIn");
  synth.loop("dilationLoop");
  if (Math.random() < 0.5) say("special");
}

// A hero who goes down or swaps out drops whatever the kit was doing.
// (updateDilation only runs for Hackerman, so a Time Dilation left running
// by a hot-swap or a death would otherwise slow the world forever.)
function resetKitState() {
  const p = player;
  if (p.dilation > 0) endDilation();
  p.specialPoseT = 0;
  p.draw = null;
  p.releaseT = 0;
  // v3.4: Chrome's swing and charge, Flyer's dive and drones (flyer.js)
  p.smash = null;
  p.smashT = 0;
  p.mirrorCharge = 0;
  resetFlyerKit();
}

function endDilation() {
  const p = player;
  p.dilation = 0;
  p.specialCd = Math.max(p.specialCd, 0.8);
  game.dilationFlash = 0.3;
  synth.stop("dilationLoop");
  synth.play("dilationOut");
}

// ======================================================= Enemy effects ======
// Damage over time: "bleed" (arrows on bosses) and "burn" (heat wave)
function applyDot(e, kind, dps, dur) {
  // (a stronger DoT that is still running keeps its strength; an expired
  // one doesn't, so check before refreshing the timer)
  if (kind === "bleed") {
    e.bleedDps = Math.max(e.bleedT > 0 ? e.bleedDps || 0 : 0, dps);
    e.bleedT = dur;
  } else {
    e.burnDps = Math.max(e.burnT > 0 ? e.burnDps || 0 : 0, dps);
    e.burnT = dur;
  }
}

// Ticks every enemy's status effects; returns the dt its AI should run on
// (System Glitch makes it stutter: only every third frame gets through)
function enemyStatus(e, dt) {
  if (e.bleedT > 0) {
    e.bleedT -= dt;
    e.bleedAcc = (e.bleedAcc || 0) + e.bleedDps * dt;
    if (Math.random() < dt * 6) {
      const c = centerOf(e);
      particles.push({ x: c.x + rand(-e.w / 3, e.w / 3), y: c.y, vx: rand(-30, 30), vy: rand(40, 120), life: 0.5, size: 6, color: "#ff3b6b" });
    }
  }
  if (e.burnT > 0) {
    e.burnT -= dt;
    e.bleedAcc = (e.bleedAcc || 0) + e.burnDps * dt;
  }
  if (e.bleedAcc >= 4) {
    const amount = e.bleedAcc;
    e.bleedAcc = 0;
    damageEnemy(e, amount, { source: "bleed", quiet: true });
    if (Math.random() < 0.3) synth.play("bleed", { volume: 0.6 });
  }
  if (e.knockT > 0) e.knockT -= dt;
  if (e.glitchT > 0) {
    e.glitchT -= dt;
    return Math.floor(game.time * 30) % 3 === 0 ? dt : 0;
  }
  return dt;
}

// Fall damage: grows with the height of the drop
function fallDamage(e, height) {
  if (height < 140 || e.dead) return;
  const dmg = Math.round((height - 120) * 0.12 + 8);
  const c = centerOf(e);
  damageEnemy(e, dmg, { source: "fall" });
  dust(c.x, e.y + e.h, 10, 1.6);
  burst(c.x, e.y + e.h, 6, "#ffe14d", 220);
  synth.play("fallThud");
}

// A Widow arrow knocks a flyer out of the sky
function downEnemy(e, dir) {
  if (e.boss || e.def.walker || e.downed) return;
  e.downed = { fromY: e.y, landed: false, t: 0, vy: -120 };
  e.vx = dir * 160;
  synth.play("enemyFall");
}

// Falling (and then lying stunned on the ground); returns true while downed
function updateDowned(e, dt) {
  const d = e.downed;
  if (!d) return false;
  const c = centerOf(e);
  if (!d.landed) {
    const prevBottom = e.y + e.h;
    d.vy = Math.min(d.vy + 2600 * dt, 1800);
    e.x = clamp(e.x + (e.vx + e.kbX) * dt, 0, WORLD_W - e.w);
    e.kbX *= Math.exp(-6 * dt);
    e.y += d.vy * dt;
    d.spin = (d.spin || 0) + dt * 9;
    const floor = surfaceBelow(c.x, prevBottom - 2);
    if (e.y + e.h >= floor) {
      e.y = floor - e.h;
      d.landed = true;
      d.t = 1.6;
      // flyers that hit the ground take extra damage on top of the drop
      fallDamage(e, Math.max(160, floor - (d.fromY + e.h)) + 120);
      if (e.type === "bomber" && !e.dead) damageEnemy(e, e.hp + 1, { source: "fall" }); // boom
    }
  } else if ((d.t -= dt) <= 0) {
    e.downed = null; // back up into the air
    e.vy = -500;
  }
  return true;
}

// ============================================================ Effects =======
// Runs per player (main.js); the screen flash fades in update()
function updateKits(dt) {
  updateHeatWaves(dt);
  updateGroundWaves(dt); // v3.4: Flyer's and Chrome's floor shockwaves (flyer.js)
  for (let i = kitFx.length - 1; i >= 0; i--) if ((kitFx[i].life -= dt) <= 0) kitFx.splice(i, 1);
  updateDrones(dt); // v3.4: Flyer's Hornet Drones (flyer.js), also while she's down
  // Time Dilation: green code streams fall around Hackerman
  const p = player;
  if (p.dilation > 0) {
    const want = typeof perfMode !== "undefined" && perfMode() ? 10 : 26;
    while (codeRain.length < want) codeRain.push({ dx: rand(-520, 520), y: rand(-500, 200), v: rand(260, 520), len: Math.floor(rand(5, 12)), seed: Math.floor(rand(0, 1000)) });
  }
  for (let i = codeRain.length - 1; i >= 0; i--) {
    const r = codeRain[i];
    r.y += r.v * dt;
    if (r.y > 420 || !(p.dilation > 0)) codeRain.splice(i, 1);
  }
}

const RAIN_GLYPHS = "01アイウエオカキクケコｱｲｳｴｵ<>{}#$%&";
function drawKitFx(time) {
  const lite = perfMode(); // Performance mode: lighter rings, shorter code rain
  // Flame On rings: wobbling heat shimmer, flame tongues, a warm core
  heatWaves.forEach((w) => {
    if (w.t < 0) return;
    const fade = Math.max(0, 1 - Math.max(0, w.t - w.dur) / 0.3);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let band = 0; band < 3; band++) {
      if (lite && band === 1) continue; // the outer edge and the white core still show the reach
      ctx.strokeStyle = ["rgba(255,120,30,0.55)", "rgba(255,220,140,0.45)", "rgba(255,255,255,0.35)"][band];
      ctx.lineWidth = [26, 12, 4][band];
      ctx.globalAlpha = fade;
      ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const rr = w.r - band * 10 + Math.sin(a * 9 + time * 24 + band) * 7;
        const x = w.x + Math.cos(a) * rr;
        const y = w.y + Math.sin(a) * rr * 0.75;
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
    if (fade > 0.3) {
      const n = lite ? 5 : 10;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + w.t * 2;
        drawCell("fx2", 6, 32, w.x + Math.cos(a) * w.r, w.y + Math.sin(a) * w.r * 0.75, 44, 44, a + Math.PI / 2);
      }
    }
    decorGlow(w.x, w.y, w.r * 0.8, "rgba(255,140,40,0.25)", fade);
  });
  kitFx.forEach((f) => {
    const k = f.life / f.max;
    if (f.type === "empFlash" || f.type === "empArc") return drawEmpFx(f, k, lite);
    if (f.type === "smash") return drawSmashFx(f, k, lite);
    if (f.type === "groundWave" || f.type === "slam") return drawFlyerFx(f, k, lite); // (flyer.js)
    if (f.type === "tether") {
      // the hijack: a green line from the burst to its new pawn
      if (f.e.dead) return;
      ctx.strokeStyle = `rgba(90,255,122,${0.9 * k})`;
      ctx.lineWidth = 2 + 4 * k;
      ctx.beginPath();
      ctx.moveTo(f.x, f.y);
      ctx.lineTo(f.e.x + f.e.w / 2, f.e.y + f.e.h / 2);
      ctx.stroke();
      return;
    }
    if (f.type === "reflect") {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = `rgba(232,236,255,${k})`;
      ctx.lineWidth = 6 * k + 2;
      ctx.beginPath();
      ctx.moveTo(f.x1, f.y1);
      ctx.lineTo(f.x2, f.y2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,36,87,${k * 0.8})`;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      drawCell("fx2", 7, 32, f.x2, f.y2, 60 * (1.4 - k * 0.4), 60 * (1.4 - k * 0.4), k * 4);
    } else if (f.type === "glitch") {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = k;
      ctx.strokeStyle = "#b06cff";
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r * (1.2 - k * 0.2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      for (let i = 0; i < 4; i++) drawCell("fx2", 4, 32, f.x + rand(-f.r, f.r) * 0.7, f.y + rand(-f.r, f.r) * 0.5, 36, 36, 0);
      ctx.globalAlpha = 1;
    }
  });
  // Time Dilation code rain around Hackerman
  if (codeRain.length) {
    const pc = centerOf(player);
    ctx.save();
    ctx.font = fontPx(20);
    ctx.textAlign = "center";
    codeRain.forEach((r) => {
      const len = lite ? Math.min(r.len, 6) : r.len;
      for (let j = 0; j < len; j++) {
        const g = RAIN_GLYPHS[(r.seed + j + Math.floor(time * 12)) % RAIN_GLYPHS.length];
        ctx.globalAlpha = j === 0 ? 0.95 : 0.6 * (1 - j / len);
        ctx.fillStyle = j === 0 ? "#e9ffef" : "#5aff7a";
        ctx.fillText(g, pc.x + r.dx, pc.y + r.y - j * 22);
      }
    });
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// EMP Blaster: a pellet is a white-hot streak in a violet glow; it dims as it
// loses punch over distance
function drawEmPellet(s) {
  const fade = 1 - 0.5 * Math.min(1, s.flown / Math.max(1, stats.em.range));
  glow(s.x, s.y, s.r * 2, "rgba(176,108,255,0.6)", fade);
  const dx = Math.cos(s.angle);
  const dy = Math.sin(s.angle);
  const len = 8 + s.r;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  ctx.globalAlpha = fade;
  if (!perfMode()) {
    ctx.strokeStyle = "rgba(25,245,255,0.75)";
    ctx.lineWidth = s.r * 0.6;
    ctx.beginPath();
    ctx.moveTo(s.x - dx * len * 1.4, s.y - dy * len * 1.4);
    ctx.lineTo(s.x, s.y);
    ctx.stroke();
  }
  ctx.strokeStyle = "#f4ecff";
  ctx.lineWidth = Math.max(3, s.r * 0.28);
  ctx.beginPath();
  ctx.moveTo(s.x - dx * len, s.y - dy * len);
  ctx.lineTo(s.x + dx * 2, s.y + dy * 2);
  ctx.stroke();
  ctx.restore();
}

// The muzzle flash (a bright wedge down the cone) and the wavefront: a faint
// arc that rolls out with the pellets, wider the farther it goes
function drawEmpFx(f, k, lite) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  if (f.type === "empFlash") {
    ctx.globalAlpha = k;
    ctx.fillStyle = "rgba(214,190,255,0.75)";
    ctx.beginPath();
    ctx.moveTo(f.x, f.y);
    ctx.arc(f.x, f.y, 96, f.a - f.spread * 1.3, f.a + f.spread * 1.3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    glow(f.x, f.y, 52, "rgba(240,230,255,0.95)", k);
    return;
  }
  const r = Math.min(f.range, 30 + EMP.speed * (f.max - f.life));
  ctx.globalAlpha = 0.55 * k;
  ctx.strokeStyle = "rgba(176,108,255,0.9)";
  ctx.lineWidth = 3 + 7 * (1 - k);
  ctx.beginPath();
  ctx.arc(f.x, f.y, r, f.a - f.spread * 1.15, f.a + f.spread * 1.15);
  ctx.stroke();
  if (!lite) {
    ctx.strokeStyle = "rgba(25,245,255,0.8)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(f.x, f.y, Math.max(1, r - 10), f.a - f.spread, f.a + f.spread);
    ctx.stroke();
  }
  ctx.restore();
}

// Chrome's smash: a crater flash, cracks radiating along the floor it hit, a
// shock ring (white when Mirror Steel charged it)
function drawSmashFx(f, k, lite) {
  const t = 1 - k; // 0 -> 1
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = k;
  ctx.strokeStyle = f.charged ? "rgba(255,255,255,0.9)" : "rgba(255,79,216,0.85)";
  ctx.lineWidth = 10 * k + 2;
  ctx.beginPath();
  ctx.ellipse(f.x, f.y, f.r * (0.4 + 0.6 * t), f.r * (f.grounded ? 0.32 : 1) * (0.4 + 0.6 * t), 0, 0, Math.PI * 2);
  ctx.stroke();
  if (f.grounded) {
    // cracks along the floor
    ctx.strokeStyle = "rgba(255,200,245,0.9)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < (lite ? 4 : 7); i++) {
      const side = i % 2 ? 1 : -1;
      const len = f.r * (0.45 + ((i * 37) % 50) / 100);
      ctx.moveTo(f.x, f.y + 10);
      ctx.lineTo(f.x + side * len * 0.5, f.y + 10 - ((i * 13) % 9));
      ctx.lineTo(f.x + side * len, f.y + 12);
    }
    ctx.stroke();
  }
  ctx.restore();
  glow(f.x, f.y, f.r * 0.9, f.charged ? "rgba(255,255,255,0.55)" : "rgba(255,79,216,0.45)", k);
}

// Screen-space: the bullet-time tint and the in/out flash
function drawDilationOverlay(time) {
  if (somePlayer(() => player.dilation > 0) && game.state !== "over") {
    if (perfMode()) {
      // Performance mode: a flat tint and dark green edges instead of a
      // full-screen gradient (several ms without a GPU)
      const t = H * 0.14;
      ctx.fillStyle = "rgba(40,255,120,0.06)";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "rgba(10,60,20,0.38)";
      ctx.fillRect(0, 0, W, t);
      ctx.fillRect(0, H - t, W, t);
      ctx.fillRect(0, t, t, H - 2 * t);
      ctx.fillRect(W - t, t, t, H - 2 * t);
    } else {
      const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.9);
      g.addColorStop(0, "rgba(40,255,120,0.04)");
      g.addColorStop(1, "rgba(10,60,20,0.45)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    // a thin scan line sweeping down
    const y = ((time * 400) % (H + 40)) - 20;
    ctx.fillStyle = "rgba(90,255,122,0.12)";
    ctx.fillRect(0, y, W, 6);
  }
  if (game.dilationFlash > 0) {
    ctx.fillStyle = `rgba(200,255,220,${game.dilationFlash * 0.6 * flashScale()})`;
    ctx.fillRect(0, 0, W, H);
  }
}
