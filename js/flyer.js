"use strict";
// =============================================================================
// FLYER (v3.4): a petite pilot in a jump-jet skiff with two burner pods.
//   HORNET DRONES, her primary weapon: three mini drones fly with her, spread
//     out round her, and fight on their own (v3.6: they used to fire only
//     while you fired): firing commands them onto your aim, and her craft's
//     own NOSE GUN fires there too (light rounds). They draw the crowd: an enemy near a deployed
//     drone goes after IT instead of her (the taunt, e.lure, which enemyTarget
//     in enemies.js reads after Hackerman's e.forcedTarget: a hijacked enemy
//     and the enemies taunted by one never chase drones). Enemy attacks hit
//     drones: body contact, shots, shockwaves, bomber and packet blasts and the
//     bosses' slashes, beams, rails and bodies (the dronesHit* helpers below,
//     called from those attacks). A drone under a third of its HP flies home,
//     docks on the craft and repairs, then redeploys; one shot down is rebuilt
//     in the dock. Her rounds can RICOCHET to a second enemy (her passive).
//   SHOCK STOMP, her special weapon (FUEL): the craft hops up on its burners
//     (in the air it dives at once), dives untouchable and slams down: a
//     shockwave around the landing; at level 4 two more roll along the floor
//     (spawnGroundWave, also Chrome's level 8 quake).
// Per player: the drones live on the player body (player.drones), so each
// Flyer in co-op has her own three, and everything here runs with that
// player bound (coop.js withPlayer).
// =============================================================================

// Every number in one place, for balancing (bot sims). The per-level ones are
// in computeFlyerStats.
const DRONE = {
  count: 3,
  w: 45, // its hitbox (a body enemies can chase: enemyTarget). v3.6: 1.5x (30x22)
  h: 33,
  // where each drone flies, from her chest, facing right (mirrored with her
  // facing): out in front, behind, overhead. v3.6: twice as far out (they
  // hugged the craft), and each roams round its spot (`roam`, x and y) and
  // leans in toward its target (`engage`)
  slots: [
    [165, -30],
    [-150, -62],
    [12, -190],
  ],
  roam: [44, 30],
  engage: 90,
  autoCd: 1.45, // v3.6: fighting on their own (you're not firing), they fire this much slower
  speed: 1300, // px/s it flies at, at most (much faster on the way home)
  homeSpeed: 1700,
  leash: 1100, // px: a drone this far from its slot (off screen) rejoins her at once
  homeAt: 0.34, // below this share of its HP it flies home to repair
  deploy: 0.4, // s untouchable after it redeploys
  rebuild: 6, // s a drone shot down waits in the dock before it starts repairing
  invuln: 0.45, // s between two hits on one drone
  roundSpeed: 1500,
  roundLife: 0.62, // s (about 930 px)
  range: 780, // px: how far from a drone auto-fire picks targets
  assist: 140, // px: a round aimed at a spot snaps to an enemy this close to it
  reach: [70, 90], // px: a taunted enemy hits its drone this close (sideways, below)
  stick: 1.3, // a taunted enemy keeps its drone until this many radii away
  ricochet: 380, // px: a ricochet looks for a second enemy this close
  command: 1.1, // s between two "drones, fire" command poses
};
const STOMP = {
  hop: 980, // px/s up: the burner hop from the ground
  dive: 2300, // px/s down
  hopTime: 0.32, // s at most before the dive starts
  diveHit: 0.5, // the dive scorches what it passes through for this share of the damage
  bossMul: 0.8, // bosses take this share of the slam
  kb: 660,
  lift: -380,
  guard: 0.3, // s untouchable after the slam
  pose: 0.32, // s the slam / recover frames hold
  cd: 0.75, // s between two stomps
  waveSpeed: 900,
  waveLife: 0.75,
};
const FLYER_RED = "#ff5a3c";

// computeKitStats (kits.js): z = primary level, f = special level
function computeFlyerStats(z, f, cdMul, costMul) {
  // (bot sims: rounds of 4 and 30 HP drones left her boss fights dragging)
  stats.drones = {
    damage: 6 + (z >= 2 ? 1 : 0) + (z >= 5 ? 2 : 0) + (z >= 8 ? 3 : 0), // a round
    cooldown: byLevel([0.42, 0.42, 0.42, 0.35, 0.35, 0.35, 0.35, 0.29, 0.29], z) * cdMul, // per drone
    hp: 70 * (z >= 4 ? 1.5 : 1), // (v3.6: 40: a crowd shot them down in seconds)
    repair: z >= 4 ? 3 : 4, // s from empty to full in the dock
    taunt: z >= 5 ? 300 : 220, // px
    pierce: z >= 6 ? 1 : 0,
  };
  // v3.6 her NOSE GUN: light rounds where you aim (a drone's are heavier); it
  // levels with the drones' rounds and rate
  stats.nose = {
    damage: 4 + (z >= 2 ? 1 : 0) + (z >= 5 ? 2 : 0) + (z >= 8 ? 3 : 0),
    cooldown: byLevel([0.24, 0.24, 0.24, 0.2, 0.2, 0.2, 0.2, 0.17, 0.17], z) * cdMul,
  };
  stats.slam = {
    damage: 34 * (f >= 2 ? 1.3 : 1) * (f >= 5 ? 1.3 : 1),
    radius: 210 * (f >= 2 ? 1.15 : 1) * (f >= 5 ? 1.15 : 1),
    cost: (f >= 3 ? 26 : 32) * costMul,
    waves: f >= 4,
    burn: f >= 6,
  };
}

// ============================================================== DRONES ======
const droneLures = (d) => !!d && d.alive && d.state === "fly";
const droneHittable = (d) => !!d && d.alive && (d.state === "fly" || d.state === "home") && !d.owner.hidden;

// (it starts docked and whole: out a moment later, one after the other)
function makeDrone(p, i) {
  const pc = centerOf(p);
  const hp = stats.drones ? stats.drones.hp : 30;
  return { i, owner: p, alive: true, x: pc.x - DRONE.w / 2, y: pc.y - DRONE.h / 2, w: DRONE.w, h: DRONE.h, vx: 0, vy: 0, onGround: false, standingOn: null, hp, maxHp: hp, state: "dock", t: 0.1 + i * 0.15, cd: 0.1 + i * 0.13, invuln: 0, hurt: 0, flash: 0, face: p.facing || 1, bob: i * 2.1, taunt: 220, aimA: 0, target: null };
}

// A hot-swap, a death, the end of a run: the drones are packed away (any
// enemy they taunted lets go: droneLures is false from now on)
function resetFlyerKit() {
  const p = player;
  if (p.drones) p.drones.forEach((d) => (d.alive = false));
  p.drones = null;
  p.stomp = null;
  p.slamT = 0;
  p.firingT = 0;
}

// Every frame, per player (kits.js updateKits): formation, repairs, fire
function updateDrones(dt) {
  const p = player;
  if (p.char !== "flyer") {
    if (p.drones) resetFlyerKit();
    return;
  }
  const S = stats.drones;
  if (!p.drones) p.drones = Array.from({ length: DRONE.count }, (_, i) => makeDrone(p, i));
  const away = p.hidden || intro.active || !inWorld(coop.active) || game.state !== "playing";
  p.commandT = Math.max(0, (p.commandT || 0) - dt);
  p.firingT = Math.max(0, (p.firingT || 0) - dt); // v3.5.3: the HUD's attack face (render.js) holds through a volley's gaps
  // what you fire at (a spot, a direction, auto-fire's targets; null: you
  // aren't firing): the drones fight on their own without it (v3.6)
  const cmd = away ? null : droneAim();
  const aim = away ? null : cmd || { auto: true, idle: true };
  let fired = false;
  for (const d of p.drones) {
    // (a level-up can raise their HP: they keep their share)
    if (d.maxHp !== S.hp) {
      d.hp = (d.hp / (d.maxHp || 1)) * S.hp;
      d.maxHp = S.hp;
    }
    d.taunt = S.taunt;
    d.invuln = Math.max(0, d.invuln - dt);
    d.hurt = Math.max(0, d.hurt - dt);
    d.flash = Math.max(0, d.flash - dt);
    if (away) {
      // she's down, landing or picking an IC: stowed, and fixed for her next life
      d.state = "dock";
      d.hp = d.maxHp;
      d.wreck = false;
      d.t = 0.1 + d.i * 0.15; // (out one after the other)
      dronePark(d, 0);
      continue;
    }
    if (d.state === "dock") updateDocked(d, dt, S);
    else if (d.state === "home") droneFlyHome(d, dt);
    else {
      droneFollow(d, dt);
      if (aim && droneShoot(d, dt, aim, S)) fired = true;
    }
  }
  const nose = cmd ? fireNoseGun(dt, cmd) : (coolNoseGun(dt), false);
  if (cmd && (fired || nose)) {
    p.firingT = 0.5;
    if (p.commandT <= 0) {
      p.commandT = DRONE.command;
      startAttackAnim(0.3); // the "drones, fire" command
    }
  }
  if (cmd && cmd.tap && (fired || nose)) input.shots.shift(); // (a tap fires one volley)
}

// Where the drones shoot this frame: a tapped spot, the aim (mouse, stick,
// keys) or, with auto-fire, each drone's own target; null: hold fire
function droneAim() {
  const pc = centerOf(player);
  if (input.shots.length) {
    const t = input.shots[0];
    return { tap: true, x: t.x, y: t.y };
  }
  if (zapHeld()) {
    const a = holdAim();
    if (!a.assist) return { x: pc.x + a.x, y: pc.y - 10 + a.y }; // a spot (mouse, finger)
    return { dir: Math.atan2(a.y, a.x), cone: a.cone || 0.35 }; // a direction (stick, keys)
  }
  if (settings.autoFire) return { auto: true };
  return null;
}

// Docked: repairing on the craft (after a wait if it was shot down), then out
function updateDocked(d, dt, S) {
  dronePark(d, dt);
  if (d.t > 0) {
    d.t -= dt; // being rebuilt (or waiting its turn to deploy)
    return;
  }
  d.wreck = false;
  d.hp = Math.min(d.maxHp, d.hp + (d.maxHp / S.repair) * dt);
  if (d.hp >= d.maxHp) {
    d.state = "fly";
    d.invuln = DRONE.deploy;
    d.vy = -420;
    d.vx = player.facing * rand(-120, 220);
    burst(d.x + d.w / 2, d.y + d.h / 2, 8, "#ffb02e", 220);
    synth.play("droneDeploy");
  }
}

// The dock: on the craft (the art's dock anchor for the pose drawn), side by side
function dockPoint(d) {
  const p = player;
  const a = flyerAnchor("dock");
  const x = a ? a.x : p.x + p.w / 2;
  const y = a ? a.y : p.y + p.h - 64;
  return { x: x + (d.i - 1) * 15 * p.facing, y: y - (d.i === 1 ? 4 : 0) };
}
function dronePark(d, dt) {
  const at = dockPoint(d);
  d.x = at.x - d.w / 2;
  d.y = at.y - d.h / 2;
  d.vx = player.vx;
  d.vy = player.vy;
  d.face = player.facing;
}

// Formation: each drone springs toward its slot round her, bobbing a little.
// Left far behind (off screen: a vent launch, a co-op warp) it rejoins her.
function droneFollow(d, dt) {
  const p = player;
  const pc = centerOf(p);
  const s = DRONE.slots[d.i % DRONE.slots.length];
  const t = game.time * 2.2 + d.bob;
  let tx = pc.x + s[0] * p.facing + Math.cos(t * 0.75) * DRONE.roam[0] - d.w / 2;
  let ty = pc.y + s[1] + Math.sin(t * 1.1) * DRONE.roam[1] - d.h / 2;
  const e = d.target;
  if (e && !e.dead) {
    // leaning in toward its target
    const c = centerOf(e);
    const dx = c.x - tx - d.w / 2;
    const dy = c.y - ty - d.h / 2;
    const k = Math.min(DRONE.engage, Math.hypot(dx, dy) * 0.3) / (Math.hypot(dx, dy) || 1);
    tx += dx * k;
    ty += dy * k;
  }
  ty = Math.min(ty, surfaceBelow(pc.x, p.y + p.h - 2) - d.h - 30); // (never down in the street)
  if (Math.abs(tx - d.x) > DRONE.leash || Math.abs(ty - d.y) > DRONE.leash) {
    Object.assign(d, { x: tx, y: ty, vx: p.vx, vy: p.vy });
    burst(d.x + d.w / 2, d.y + d.h / 2, 6, "#ffb02e", 200);
  }
  steerDrone(d, tx, ty, DRONE.speed, dt);
  if (d.flash <= 0) d.face = p.facing;
}

function steerDrone(d, tx, ty, top, dt) {
  let wx = (tx - d.x) * 7;
  let wy = (ty - d.y) * 7;
  const sp = Math.hypot(wx, wy);
  if (sp > top) {
    wx *= top / sp;
    wy *= top / sp;
  }
  const k = Math.min(1, 10 * dt);
  d.vx += (wx - d.vx) * k;
  d.vy += (wy - d.vy) * k;
  d.x += d.vx * dt;
  d.y += d.vy * dt;
}

// Hurt: back to the dock, fast (it can still be shot down on the way)
function droneFlyHome(d, dt) {
  const at = dockPoint(d);
  steerDrone(d, at.x - d.w / 2, at.y - d.h / 2, DRONE.homeSpeed, dt);
  if (Math.random() < dt * 14 && particles.length < particleCap()) particles.push(makeParticle(d.x + d.w / 2, d.y + d.h / 2, rand(-40, 40), rand(-80, -20), 0.4, 6, "#6b6478")); // smoking
  if (Math.hypot(at.x - d.x - d.w / 2, at.y - d.y - d.h / 2) < 22) {
    d.state = "dock";
    d.t = 0;
    synth.play("droneDock");
    legendFirst("legend.ic.flyer.dock");
  }
}

// One drone's gun: its own cooldown (a 429 field halves the rate, Overdrive
// speeds it up), its own target. True when it fired.
function droneShoot(d, dt, aim, S) {
  const p = player;
  d.cd -= dt * (p.throttleT > 0 ? 0.5 : 1);
  if (d.cd > 0) return false;
  const c = centerOf(d);
  let tx;
  let ty;
  if (aim.auto) {
    const t = droneTarget(d);
    if (!t) {
      d.cd = 0.1;
      return false;
    }
    ({ x: tx, y: ty } = centerOf(t));
  } else if (aim.dir !== undefined) {
    const t = nearestEnemy(c.x, c.y, DRONE.range, (e) => onScreen(e) && Math.abs(angleDiff(Math.atan2(centerOf(e).y - c.y, centerOf(e).x - c.x), aim.dir)) < aim.cone + 0.1);
    d.target = t;
    if (t) ({ x: tx, y: ty } = centerOf(t));
    else {
      tx = c.x + Math.cos(aim.dir) * 600;
      ty = c.y + Math.sin(aim.dir) * 600;
    }
  } else {
    const t = nearestEnemy(aim.x, aim.y, DRONE.assist);
    d.target = t;
    ({ x: tx, y: ty } = t ? centerOf(t) : aim);
  }
  const a = Math.atan2(ty - c.y, tx - c.x);
  fireDroneRound(c.x + Math.cos(a) * 14, c.y + Math.sin(a) * 14, a, S.damage, S.pierce, false);
  d.cd = S.cooldown * (p.overdrive > 0 ? 0.6 : 1) * (aim.idle ? DRONE.autoCd : 1);
  d.face = Math.cos(a) >= 0 ? 1 : -1;
  d.aimA = a;
  d.flash = 0.08;
  d.vx -= Math.cos(a) * 60; // a little kick
  synth.play("droneShot", { volume: 0.7 });
  return true;
}

// v3.6 THE NOSE GUN: the craft's own light blaster, under the nose (the
// art's fx.nose, per pose like the burners). It fires where you aim (a spot,
// snapped to an enemy near it; a direction, to the enemy in its cone; auto-
// fire's target), forward: aimed behind her, she turns round (faceToward), and
// it tilts at most NOSE.pitch up or down. Its rounds are the drones' (dartHit:
// they ricochet too), lighter and red (s.nose).
const NOSE = { speed: 1650, life: 0.56, pitch: 1.15, assist: 140 };
function noseMuzzle() {
  const p = player;
  const a = flyerAnchorList("nose");
  if (a) return heroPoint(a);
  return { x: p.x + p.w / 2 + p.facing * 46, y: p.y + p.h - 28 };
}
function coolNoseGun(dt) {
  const p = player;
  p.noseCd = Math.max(0, (p.noseCd || 0) - dt * (p.throttleT > 0 ? 0.5 : 1));
}
function fireNoseGun(dt, aim) {
  const p = player;
  coolNoseGun(dt);
  if (p.noseCd > 0 || (p.stomp && p.stomp.phase === "dive")) return false;
  let m = noseMuzzle();
  let tx;
  let ty;
  if (aim.auto) {
    const a = autoAim(DRONE.range, NOSE.speed);
    if (!a) return false;
    const pc = centerOf(p);
    tx = pc.x + a.x;
    ty = pc.y - 10 + a.y;
  } else if (aim.dir !== undefined) {
    const t = nearestEnemy(m.x, m.y, DRONE.range, (e) => onScreen(e) && Math.abs(angleDiff(Math.atan2(centerOf(e).y - m.y, centerOf(e).x - m.x), aim.dir)) < aim.cone + 0.1);
    if (t) ({ x: tx, y: ty } = centerOf(t));
    else {
      tx = m.x + Math.cos(aim.dir) * 600;
      ty = m.y + Math.sin(aim.dir) * 600;
    }
  } else {
    const t = nearestEnemy(aim.x, aim.y, NOSE.assist);
    ({ x: tx, y: ty } = t ? centerOf(t) : aim);
  }
  let a = Math.atan2(ty - m.y, tx - m.x);
  if (!p.stomp && Math.abs(Math.cos(a)) > 0.15 && Math.sign(Math.cos(a)) !== p.facing) {
    faceToward(Math.cos(a), a); // aimed behind her: she turns round
    m = noseMuzzle();
    a = Math.atan2(ty - m.y, tx - m.x);
  }
  // forward only: a nose gun tilts, it doesn't turn
  const pitch = clamp(aimPitch(a, p.facing), -NOSE.pitch, NOSE.pitch);
  a = p.facing > 0 ? pitch : Math.PI - pitch;
  p.fireAngle = a;
  const v = NOSE.speed;
  playerShots.push({ x: m.x, y: m.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 8, angle: a, life: NOSE.life, damage: stats.nose.damage, pierce: 0, hit: new Set(), kind: "dart", nose: true });
  p.noseCd = stats.nose.cooldown * (p.overdrive > 0 ? 0.6 : 1);
  burst(m.x, m.y, 3, "#ff8a5c", 160);
  p.vx -= Math.cos(a) * 25; // a little recoil
  synth.play("noseGun", { volume: 0.8 });
  return true;
}

// Auto-fire: each drone picks the enemy nearest to it, the first drone the
// boss when one is close; the others spread out over a crowd
function droneTarget(d) {
  const c = centerOf(d);
  const boss = game.boss;
  if (boss && !boss.dead && !boss.cloaked && onScreen(boss) && Math.hypot(centerOf(boss).x - c.x, centerOf(boss).y - c.y) < DRONE.range) return boss;
  const taken = player.drones.filter((o) => o !== d && o.target && !o.target.dead).map((o) => o.target);
  let best = null;
  let bestD = DRONE.range;
  for (const e of enemies) {
    if (e.dead || e.hijackT > 0 || !onScreen(e)) continue;
    const o = centerOf(e);
    const dist = Math.hypot(o.x - c.x, o.y - c.y) * (taken.includes(e) ? 1.35 : 1);
    if (dist < bestD) {
      bestD = dist;
      best = e;
    }
  }
  d.target = best;
  return best;
}

function fireDroneRound(x, y, a, damage, pierce, bounced) {
  const v = DRONE.roundSpeed;
  playerShots.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 9, angle: a, life: DRONE.roundLife, damage, pierce, hit: new Set(), kind: "dart", bounced });
}

// updatePlayerShots (player.js): a drone round hit an enemy. RICOCHET (her
// passive): it may bounce on to the nearest enemy it hasn't hit.
function dartHit(s, e) {
  damageEnemy(e, s.damage, { source: "drone", kbX: Math.sign(s.vx) * 70, fromX: s.x - s.vx * 0.02 });
  burst(s.x, s.y, 4, "#ffd27a", 200);
  if (s.bounced || e.boss || Math.random() >= ricochetChance()) return;
  let next = null;
  let bd = DRONE.ricochet;
  for (const o of enemies) {
    if (o.dead || o === e || o.hijackT > 0 || s.hit.has(o)) continue;
    const c = centerOf(o);
    const dd = Math.hypot(c.x - s.x, c.y - s.y);
    if (dd < bd) {
      bd = dd;
      next = o;
    }
  }
  if (!next) return;
  const c = centerOf(next);
  fireDroneRound(s.x, s.y, Math.atan2(c.y - s.y, c.x - s.x), s.damage, 0, true);
  playerShots[playerShots.length - 1].hit.add(e);
  kitFx.push({ type: "ricochet", x1: s.x, y1: s.y, x2: c.x, y2: c.y, life: 0.15, max: 0.15 });
  synth.play("ricochet", { volume: 0.6 });
}

// ---------------------------------------------------------- The taunt ------
// Once a frame (updateEnemies): every enemy near a deployed drone of any
// Flyer goes after the nearest one (e.lure), and keeps it until the drone
// leaves (docks, falls) or gets well away. Bosses, Hackerman's pawns and the
// enemies a pawn taunts (e.forcedTarget, hijack.js) aren't taunted.
const lureDrones = [];
function updateDroneLures() {
  lureDrones.length = 0;
  for (const c of coop.players) {
    const ds = c.player.drones;
    if (!ds || !inWorld(c) || c.player.hidden) continue;
    for (const d of ds) if (droneLures(d)) lureDrones.push(d);
  }
  for (const e of enemies) {
    if (e.dead) continue;
    if (!lureDrones.length || e.boss || e.decoy || e.hijackT > 0 || (e.forcedTarget && !e.forcedTarget.dead)) {
      e.lure = null;
      continue;
    }
    const cur = e.lure;
    if (cur && droneLures(cur) && droneDist(e, cur) < cur.taunt * DRONE.stick) continue;
    let best = null;
    let bd = Infinity;
    for (const d of lureDrones) {
      const dd = droneDist(e, d);
      if (dd < d.taunt && dd < bd) {
        bd = dd;
        best = d;
      }
    }
    e.lure = best;
  }
}
const droneDist = (e, d) => Math.hypot(e.x + e.w / 2 - d.x - d.w / 2, e.y + e.h / 2 - d.y - d.h / 2);

// ------------------------------------------------- Enemy attacks on drones --
// Every drone an enemy attack can reach (each Flyer's, in the world)
function forEachDrone(fn) {
  for (const c of coop.players) {
    const ds = c.player.drones;
    if (!ds || !inWorld(c)) continue;
    for (const d of ds) if (droneHittable(d)) fn(d);
  }
}

// A drone takes a hit (false: it couldn't be hit right now)
function hurtDrone(d, dmg) {
  if (!droneHittable(d) || d.invuln > 0 || !(dmg > 0)) return false;
  d.hp -= dmg;
  d.invuln = DRONE.invuln;
  d.hurt = 0.12;
  const c = centerOf(d);
  burst(c.x, c.y, 6, "#ffd27a", 240);
  synth.play("droneHit");
  if (d.hp <= 0) droneDown(d);
  else if (d.state === "fly" && d.hp < d.maxHp * DRONE.homeAt) {
    d.state = "home"; // near death: back to the dock to repair
    popup("DOCKING", c.x, d.y - 12, "#ffb02e", 15, 0.6);
  }
  return true;
}

// Shot down: it tumbles out of the sky; the dock rebuilds it
function droneDown(d) {
  const c = centerOf(d);
  d.hp = 0;
  d.state = "dock";
  d.t = DRONE.rebuild;
  d.wreck = true;
  burst(c.x, c.y, 16, "#ffb02e", 360);
  burst(c.x, c.y, 8, "#ffffff", 220);
  ring(c.x, c.y, 60, "#ffb02e");
  popup("DRONE DOWN", c.x, c.y - 24, FLYER_RED, 18, 0.9);
  synth.play("droneDown");
}

// A team-aware attack: anything a hijacked enemy does stays on your side
const droneFoe = (owner) => !(owner && isHijacked(owner));

// Blasts and slashes: a circle (bomber and packet blasts, NULL's slash)
function dronesHitCircle(x, y, r, dmg, owner) {
  if (!droneFoe(owner)) return;
  forEachDrone((d) => circleHitsBox(x, y, r, d) && hurtDrone(d, dmg));
}

// A body (a boss's contact, a monolith's shoulder): every drone it overlaps
function dronesHitBody(b, dmg) {
  if (!droneFoe(b)) return false;
  let hit = false;
  forEachDrone((d) => {
    if (overlaps(b, d) && hurtDrone(d, dmg)) hit = true;
  });
  return hit;
}

// Body contact (updateEnemy): a taunted enemy hits its own drone when it's
// close enough to swipe at it (a little above it too: drones hover)
function droneContact(e, dmg) {
  const d = e.lure;
  if (!droneLures(d) || !droneFoe(e)) return false;
  const [side, below] = DRONE.reach;
  const reach = { x: d.x - side / 2, y: d.y, w: d.w + side, h: d.h + below };
  return overlaps(e, reach) && hurtDrone(d, dmg);
}

// An enemy shot (updateEnemyShots): the first drone in its way stops it.
// (Every shot, every frame: plain loops, no closures)
function droneShotHit(s) {
  if (!droneFoe(s.owner)) return false;
  for (let i = 0; i < coop.players.length; i++) {
    const c = coop.players[i];
    const ds = c.player.drones;
    if (!ds || !inWorld(c)) continue;
    for (let j = 0; j < ds.length; j++) {
      const d = ds[j];
      if (droneHittable(d) && circleHitsBox(s.x, s.y, s.r, d) && hurtDrone(d, s.damage)) return true;
    }
  }
  return false;
}

// A shockwave rolling along a floor (bosses.js updateShockwaves): drones low
// enough to be in it, once each (s.hit)
function dronesHitWave(s) {
  if (!droneFoe(s.owner)) return;
  forEachDrone((d) => {
    const bottom = d.y + d.h;
    if (s.hit.has(d) || Math.abs(d.x + d.w / 2 - s.x) > 34 + d.w / 2 || bottom <= s.y - s.h * 0.6 || d.y > s.y + 6) return;
    if (hurtDrone(d, s.damage)) s.hit.add(d);
  });
}

// A beam or a rail: the segment from (x, y) along (ux, uy), `from` to `to`
// px along it, `width` px either side (the Overseer's eye laser, NULL's rail)
function dronesHitLine(x, y, ux, uy, from, to, width, dmg, owner, hitSet) {
  if (!droneFoe(owner)) return;
  forEachDrone((d) => {
    if (hitSet && hitSet.has(d)) return;
    const c = centerOf(d);
    const along = (c.x - x) * ux + (c.y - y) * uy;
    if (along < from || along > to) return;
    if (Math.abs((c.x - x) * uy - (c.y - y) * ux) > width + d.h / 2) return;
    if (hurtDrone(d, dmg) && hitSet) hitSet.add(d);
  });
}

// ======================================================== SHOCK STOMP ======
// Per player (player.js, Flyer's kit): the button (or auto special) starts a
// hop or a dive; landing from the dive slams
function updateStomp(dt) {
  const p = player;
  const S = stats.slam;
  p.specialCd -= dt;
  p.slamT = Math.max(0, (p.slamT || 0) - dt);
  burnerFlare(dt);
  const pressed = specialPressed();
  let want = pressed;
  if (!want && settings.autoFlame && !bossLocked() && !p.stomp && p.specialCd <= 0 && p.heat >= S.cost) want = stompWanted(S);
  if (want && !p.stomp && p.specialCd <= 0) {
    if (p.heat < S.cost) {
      if (pressed) popup("NEED FUEL", p.x + p.w / 2, p.y - 20, CH().resource.color, 22);
    } else {
      p.heat -= S.cost;
      p.specialCd = STOMP.cd;
      p.stomp = { phase: p.onGround ? "hop" : "dive", t: 0, hit: new Set() };
      if (p.onGround) {
        p.vy = -STOMP.hop;
        p.onGround = false;
        p.standingOn = null;
        p.jumpCut = true; // (letting go of jump doesn't cut the hop short)
        squash(0.8, 1.25);
        dust(p.x + p.w / 2, p.y + p.h, 8, 1.4);
        synth.play("burnerHop");
      }
      startAttackAnim(0.2);
      if (Math.random() < 0.5) say("special");
    }
  }
  const st = p.stomp;
  if (!st) return;
  st.t += dt;
  p.invuln = Math.max(p.invuln, 0.08); // untouchable from the hop to the slam (her way out of a laser or a volley)
  if (st.phase === "hop") {
    if (p.vy <= -160 && st.t <= STOMP.hopTime) return;
    st.phase = "dive"; // (untouchable from its first frame, below)
    st.t = 0;
    synth.play("stompDive");
  }
  // the dive: straight down, scorching what it passes through
  p.vy = STOMP.dive;
  p.vx *= Math.exp(-6 * dt);
  const sweep = { x: p.x - 16, y: p.y, w: p.w + 32, h: p.h + 20 };
  for (const e of enemies) {
    if (e.dead || e.hijackT > 0 || st.hit.has(e) || !overlaps(sweep, e)) continue;
    st.hit.add(e);
    damageEnemy(e, S.damage * STOMP.diveHit * (e.boss ? STOMP.bossMul : 1), { source: "stomp", kbX: e.boss ? 0 : Math.sign(e.x + e.w / 2 - p.x - p.w / 2 || 1) * 300 });
  }
  if (p.onGround) stompSlam();
}

// The landing: a shockwave round her feet (and along the floor at level 4)
function stompSlam() {
  const p = player;
  const S = stats.slam;
  const fx = p.x + p.w / 2;
  const fy = p.y + p.h;
  const R = S.radius;
  p.stomp = null;
  p.slamT = STOMP.pose;
  p.invuln = Math.max(p.invuln, STOMP.guard);
  let landed = 0;
  for (const e of enemies) {
    if (e.dead || e.hijackT > 0 || !circleHitsBox(fx, fy - 20, R, e)) continue; // (your hijacked ones are spared)
    landed++;
    const c = centerOf(e);
    const dir = Math.sign(c.x - fx) || p.facing;
    if (e.boss) damageEnemy(e, S.damage * STOMP.bossMul, { source: "stomp" });
    else damageEnemy(e, S.damage, { source: "stomp", kbX: dir * STOMP.kb, kbY: STOMP.lift, knock: true });
    if (S.burn && !e.dead) applyDot(e, "burn", S.damage * 0.2, 3);
  }
  crates.forEach((c) => c.alive && circleHitsBox(fx, fy - 20, R, c) && damageCrate(c, S.damage));
  if (S.waves) [-1, 1].forEach((d) => spawnGroundWave(fx, fy, d, { damage: S.damage * 0.5, color: "#ffb02e", source: "stomp" }));
  kitFx.push({ type: "slam", x: fx, y: fy, r: R, life: 0.45, max: 0.45 });
  ring(fx, fy - 10, R, "#ffb02e");
  ring(fx, fy - 10, R * 0.6, "#ffffff");
  burst(fx, fy - 10, 22, "#ffb02e", 460);
  dust(fx, fy, 18, 2.2);
  squash(1.35, 0.7);
  camera.shake = Math.max(camera.shake, 12);
  if (landed) hitStop(TUNING.hitStop.slam); // (main.js)
  if (coop.active.id) gamepads.rumble(coop.active.slot, 0.8, 0.6, 200);
  synth.play("stompSlam");
}

// Auto special: slam a crowd around her (on or below her floor), or a boss
// right next to her, or anything on top of her when she's hurt; or ride out
// a laser or a volley untouchable
function stompWanted(S) {
  const p = player;
  const boss = game.boss;
  if (boss && boss.beam && boss.beam.on) return true;
  if (enemyShots.reduce((n, s) => n + (s.kind !== "meteor" && Math.hypot(s.x - p.x - p.w / 2, s.y - p.y - p.h / 2) < 260 ? 1 : 0), 0) >= 3) return true;
  return stompCrowd(S);
}
function stompCrowd(S) {
  const p = player;
  const pc = centerOf(p);
  const feet = p.y + p.h;
  const reach = S.radius * 0.85;
  let near = 0;
  for (const e of enemies) {
    if (e.dead || e.hijackT > 0) continue;
    const c = centerOf(e);
    if (Math.abs(c.x - pc.x) > reach || c.y < pc.y - 160 || c.y > feet + (p.onGround ? 60 : 700)) continue;
    near += e.boss ? 3 : 1;
  }
  const shots = enemyShots.some((s) => s.kind !== "meteor" && Math.hypot(s.x - pc.x, s.y - pc.y) < 200);
  return near >= 3 || (near >= 1 && (shots || p.hp < stats.maxHp * 0.5));
}

// The burners flare when she jumps (a jump is a velocity kick upward)
function burnerFlare(dt) {
  const p = player;
  p.flare = Math.max(0, (p.flare || 0) - dt);
  const kick = (p.lastVy || 0) - p.vy > 600 && p.vy < -600;
  p.lastVy = p.vy;
  if (!kick) return;
  p.flare = 0.35;
  const pts = burnerPoints();
  pts.forEach((b) => burst(b.x, b.y, 5, "#ffb02e", 200));
  synth.play("burnerHop", { volume: 0.6 });
}

// The two nozzles in the world (the art's fx.burners, else under the craft)
function burnerPoints() {
  const p = player;
  const list = flyerAnchorList("burners");
  if (list) return list.map((a) => heroPoint(a));
  const x = p.x + p.w / 2;
  const y = p.y + p.h - 16;
  return [
    { x: x - 22, y },
    { x: x + 22, y },
  ];
}

// The art's anchors move with the pose (the burner pods swivel, the craft
// pitches): fx.burners / fx.dock are the idle frame's; the sheet also gives
// them for the run cycle (burnersRun, docks[0]), airborne (burnersAir,
// docks[1]) and each Shock Stomp frame (burnersStomp[f]), when it has them;
// v3.5: crouched, the crouch's own (art.crouch.fx, through heroFx)
function flyerPose(art) {
  const f = heroFrame();
  if (!f || f.sheet !== IMG[art.img]) return { kind: "idle" }; // (the landing poses)
  if (art.stomp && art.stomp.rows.includes(f.row)) return { kind: "stomp", f: f.fx };
  if (art.crouch && art.crouch.rows.includes(f.row)) return { kind: "crouch" };
  if (f.fx === art.air) return { kind: "air" };
  if (f.row < 4 && f.fx < 4) return { kind: "run" };
  return { kind: "idle" };
}
function flyerAnchorList(name) {
  const art = heroArt();
  const fx = heroFx(art);
  if (!fx || !fx[name]) return null;
  const pose = flyerPose(art);
  const by = { run: fx[name + "Run"], air: fx[name + "Air"], stomp: fx[name + "Stomp"] && fx[name + "Stomp"][pose.f] };
  return by[pose.kind] || fx[name];
}
function flyerAnchor(name) {
  const art = heroArt();
  const fx = heroFx(art);
  if (!fx || !fx[name]) return null;
  const pose = flyerPose(art);
  const docks = name === "dock" && fx.docks;
  const a = (docks && pose.kind === "run" && docks[0]) || (docks && pose.kind === "air" && docks[1]) || fx[name];
  return heroPoint(a);
}

// ------------------------------------------------- Floor shockwaves --------
// A wall of force rolling along the floor it starts on (stops at its edge),
// hitting each enemy once: Flyer's level-4 stomp, Chrome's level-8 smash.
// It lives in the player's kitFx (life counts down there).
function spawnGroundWave(x, y, dir, opts) {
  kitFx.push({ type: "groundWave", x, y, dir, speed: opts.speed || STOMP.waveSpeed, life: opts.life || STOMP.waveLife, max: opts.life || STOMP.waveLife, h: opts.h || 64, damage: opts.damage, color: opts.color || "#ffb02e", source: opts.source || "stomp", hit: new Set() });
}

function updateGroundWaves(dt) {
  for (const f of kitFx) {
    if (f.type !== "groundWave" || f.life <= 0) continue;
    f.x += f.dir * f.speed * dt;
    if (f.x < 0 || f.x > WORLD_W || Math.abs(surfaceBelow(f.x, f.y - 8) - f.y) > 4) {
      f.life = Math.min(f.life, 0.12); // off the edge: it fades out
      continue;
    }
    if (Math.random() < 0.5) dust(f.x, f.y, 1, 0.8);
    for (const e of enemies) {
      if (e.dead || e.hijackT > 0 || f.hit.has(e)) continue;
      const feet = e.y + e.h;
      if (Math.abs(e.x + e.w / 2 - f.x) > 30 + e.w / 2 || feet <= f.y - f.h || feet > f.y + 8) continue;
      f.hit.add(e);
      if (e.boss) damageEnemy(e, f.damage * 0.6, { source: f.source });
      else damageEnemy(e, f.damage, { source: f.source, kbX: f.dir * 380, kbY: -260, knock: true });
    }
    crates.forEach((c) => c.alive && !f.hit.has(c) && Math.abs(c.x + c.w / 2 - f.x) < 40 && Math.abs(c.y + c.h - f.y) < 10 && (f.hit.add(c), damageCrate(c, f.damage)));
  }
}

// ============================================================= Drawing =====
// The drones (drawPlayer, after the hero): the sheet's frames (img/drones3.png:
// hover, blink, firing, damaged, docked, facing right) or the stand-in from
// icart.js; a docked one shows its repair as a ring
const DRONE_STAND_IN = { fw: 32, fh: 24 }; // (icart.js fallbackDroneSheet's frames)
const DRONE_DOCKED = 0.75; // v3.5.3: the real sheet's docked drones are drawn this big (three share the rear deck)
const DRONE_FLIGHT = 1.5; // v3.6: ...and in flight this big (they were 1:1)
function drawDrones(time) {
  const p = player;
  if (!p.drones || p.hidden) return;
  const spec = CHARACTERS.flyer.drones;
  // in flight the real sheet is drawn 1.5x (v3.6: 72x54, 1:1 before; bigger
  // than the 45x33 hitbox: the four rotors), the painted stand-in 3x
  const real = isReady(IMG[spec.img]);
  const sheet = real ? IMG[spec.img] : fallbackDroneSheet();
  const cells = real ? spec : DRONE_STAND_IN;
  const k = (real ? 1 : 2) * DRONE_FLIGHT;
  for (const d of p.drones) {
    if (!d.alive) continue;
    const c = centerOf(d);
    if (d.state === "dock") {
      if (intro.active) continue;
      const fix = d.wreck ? 1 - d.t / DRONE.rebuild : d.hp / d.maxHp; // (it grows back as it's repaired)
      const s = fix * (real ? DRONE_DOCKED : 0.8);
      drawDroneFrame(sheet, cells, 4, c.x, c.y, d.face, s, null);
      if (fix >= 1) continue;
      ctx.strokeStyle = d.wreck ? "rgba(255,90,60,0.7)" : "rgba(255,176,46,0.85)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(fix, 0, 1));
      ctx.stroke();
      continue;
    }
    const low = d.hp < d.maxHp * DRONE.homeAt;
    const frame = d.flash > 0 ? 2 : low || d.state === "home" ? 3 : Math.floor(time * 8 + d.i) % 2;
    glow(c.x, c.y, 26 * DRONE_FLIGHT, d.flash > 0 ? "rgba(255,220,140,0.8)" : "rgba(255,176,46,0.35)");
    const blink = d.invuln > 0 && d.state === "fly" && Math.floor(d.invuln * 20) % 2 === 0;
    ctx.globalAlpha = blink ? 0.45 : 1;
    drawDroneFrame(sheet, cells, frame, c.x, c.y + Math.sin(time * 9 + d.bob) * 1.5, d.face, k, d.hurt > 0 ? "rgba(255,255,255,0.85)" : null);
    ctx.globalAlpha = 1;
    if (d.hp < d.maxHp) {
      const top = Math.min(d.y - 9, c.y - (cells.fh * k) / 2 - 3); // (over the rotors)
      ctx.fillStyle = "rgba(0,0,0,0.6)";
      ctx.fillRect(c.x - 22, top, 44, 5);
      ctx.fillStyle = low ? FLYER_RED : "#ffb02e";
      ctx.fillRect(c.x - 22, top, 44 * Math.max(0, d.hp / d.maxHp), 5);
    }
  }
}

// One frame of a drone sheet (`spec`: its frame size), centred, flipped for
// facing left, `scale`x
function drawDroneFrame(sheet, spec, frame, x, y, face, scale, tint) {
  const w = spec.fw * scale;
  const h = spec.fh * scale;
  if (!drawFrame(sheet, frame * spec.fw, 0, spec.fw, spec.fh, x - w / 2, y - h / 2, w, h, tint, face < 0)) {
    ctx.fillStyle = "#ffb02e";
    ctx.fillRect(x - 12, y - 8, 24, 16);
  }
}

// The HUD (drawKitMeter): one pip per drone under the FUEL bar, amber when
// out, red when hurt, a blinking outline while it docks and repairs
function drawDronePips(x, y, w) {
  const p = player;
  if (!p.drones) return;
  const pw = Math.min(42, (w - 16) / DRONE.count);
  p.drones.forEach((d, i) => {
    const px = x + i * (pw + 8);
    const k = d.wreck ? 0 : d.hp / d.maxHp;
    ctx.fillStyle = "rgba(10,3,24,0.8)";
    ctx.fillRect(px, y, pw, 6);
    ctx.fillStyle = d.state === "dock" ? (Math.floor(game.time * 6) % 2 ? "#ffd27a" : "#8a6a3a") : k < DRONE.homeAt ? FLYER_RED : "#ffb02e";
    ctx.fillRect(px, y, pw * clamp(k, 0, 1), 6);
  });
}

// Flyer's effects in kitFx: the floor shockwaves, the slam's flare and a
// ricochet's streak
function drawFlyerFx(f, k, lite) {
  if (f.type === "groundWave") {
    const fade = Math.min(1, f.life / 0.2);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.85 * fade;
    ctx.fillStyle = f.color;
    ctx.beginPath();
    ctx.moveTo(f.x - f.dir * 60, f.y);
    ctx.quadraticCurveTo(f.x - f.dir * 8, f.y - f.h * 1.15, f.x + f.dir * 20, f.y);
    ctx.fill();
    ctx.restore();
    glow(f.x, f.y - f.h * 0.4, 50, "rgba(255,200,120,0.5)", fade);
    return;
  }
  // the slam: burner flames flaring out sideways along the floor
  const t = 1 - k;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = k;
  ctx.fillStyle = "rgba(255,176,46,0.8)";
  [-1, 1].forEach((dir) => {
    ctx.beginPath();
    ctx.moveTo(f.x, f.y - 6);
    ctx.quadraticCurveTo(f.x + dir * f.r * 0.5 * (0.5 + t), f.y - 40 * k, f.x + dir * f.r * (0.4 + 0.6 * t), f.y);
    ctx.lineTo(f.x, f.y);
    ctx.fill();
  });
  ctx.restore();
  glow(f.x, f.y - 20, f.r * 0.7, "rgba(255,176,46,0.5)", k);
}

// Her burners: a flame under each nozzle, bigger in a jump, a hop or the dive
// (pointing up in the dive: the craft is nose down). The real sheet has its
// flames painted in (tools/art_ics.py): then only their glow is added here.
function drawBurners(time) {
  const p = player;
  if (p.char !== "flyer" || p.hidden) return;
  const diving = p.stomp && p.stomp.phase === "dive";
  const hop = p.stomp && p.stomp.phase === "hop";
  const air = !p.onGround;
  const size = diving ? 1.6 : hop || p.flare > 0 ? 1.4 : air ? 0.95 : p.moving ? 0.6 : 0.4;
  const flick = 0.85 + 0.15 * Math.sin(time * 40 + p.x);
  const painted = heroArt() === CH().art;
  burnerPoints().forEach((b, i) => {
    const len = 26 * size * (flick + i * 0.05);
    const dir = diving ? -1 : 1;
    glow(b.x, b.y + dir * len * 0.4, 18 + len * 0.6, "rgba(255,170,60,0.55)");
    if (painted) return;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = "rgba(255,190,80,0.85)";
    ctx.beginPath();
    ctx.moveTo(b.x - 6, b.y);
    ctx.quadraticCurveTo(b.x, b.y + dir * len * 1.3, b.x + 6, b.y);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,230,0.9)";
    ctx.beginPath();
    ctx.moveTo(b.x - 3, b.y);
    ctx.quadraticCurveTo(b.x, b.y + dir * len * 0.7, b.x + 3, b.y);
    ctx.fill();
    ctx.restore();
  });
}
