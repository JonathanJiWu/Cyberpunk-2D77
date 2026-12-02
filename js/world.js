"use strict";
// =============================================================================
// The world: one-way platforms (some moving), the street, breakable crates and
// background decoration. Also the shared platformer physics used by the
// player, walking enemies and pickups.
// =============================================================================

const PLATFORM_H = 32; // platform tiles are 32x16 drawn at 2x
const GROUND = { ground: true };

const platforms = LEVEL.platforms.map((p) => ({ ...p, h: PLATFORM_H, baseX: p.x, baseY: p.y, prevX: p.x, prevY: p.y }));
const crates = [];

// Updraft vents: a jump from one launches you (or an enemy: nav.js plans
// the same launch) at `power` px/s instead of your own jump. `gust` is the
// burst of air drawn after a launch (js/city.js).
const vents = (LEVEL.vents || []).map((v, i) => ({ ...v, id: i, floor: v.on < 0 ? GROUND : platforms[v.on], gust: 0 }));

// The vent under a body standing still or running on its floor (its centre
// over the grate), or null
function ventUnder(b) {
  if (!b.onGround || !b.standingOn) return null;
  const cx = b.x + b.w / 2;
  for (const v of vents) if (v.floor === b.standingOn && cx >= v.x && cx <= v.x + v.w) return v;
  return null;
}

// Launch a body off a vent (the player's jump, or an enemy's planned move)
function ventLaunch(b, v) {
  b.vy = -v.power;
  b.onGround = false;
  b.standingOn = null;
  v.gust = 1;
  burst(v.x + v.w / 2, v.floor.ground ? GROUND_Y : v.floor.y, 14, "#9ffcff", 420);
}

function resetWorld() {
  platforms.forEach((p) => {
    p.x = p.prevX = p.baseX;
    p.y = p.prevY = p.baseY;
  });
  vents.forEach((v) => (v.gust = 0));
  game.ventUses = 0;
  crates.length = 0;
  LEVEL.crates.forEach((c, i) => {
    const plat = c.onGround ? null : platforms[c.platform];
    crates.push({
      id: i,
      x: c.x,
      w: 60,
      h: 60,
      platform: plat,
      y: (plat ? plat.y : GROUND_Y) - 60,
      hp: 10,
      alive: true,
      respawn: 0,
      hurt: 0,
    });
  });
}

function updateWorld(dt, time) {
  for (const v of vents) v.gust = Math.max(0, v.gust - dt * 2.5);
  platforms.forEach((p) => {
    p.prevX = p.x;
    p.prevY = p.y;
    if (p.ax || p.ay) {
      const s = Math.sin((time / p.period) * Math.PI * 2);
      p.x = p.baseX + (p.ax || 0) * s;
      p.y = p.baseY + (p.ay || 0) * s;
      // a lift chimes as it reaches either end with someone aboard
      const end = Math.abs(s) > 0.995;
      if (p.look === "lift" && end && !p.atEnd && somePlayer(() => player.standingOn === p)) synth.play("liftChime");
      p.atEnd = end;
    }
  });
  crates.forEach((c) => {
    c.hurt = Math.max(0, c.hurt - dt);
    if (c.platform) {
      c.x += c.platform.x - c.platform.prevX;
      c.y = c.platform.y - c.h;
    }
    if (!c.alive && (c.respawn -= dt) <= 0) {
      c.alive = true;
      c.hp = 10;
      burst(c.x + c.w / 2, c.y + c.h / 2, 10, "#19f5ff", 200);
    }
  });
}

// Move a body {x, y, w, h, vx, vy} with gravity and one-way platform landing.
// Sets body.onGround / body.standingOn. body.dropTimer > 0 lets it fall
// through platforms (Down + Jump).
function moveBody(b, dt, gravity, maxFall) {
  // Ride moving platforms
  if (b.standingOn && !b.standingOn.ground) {
    b.x += b.standingOn.x - b.standingOn.prevX;
    b.y += b.standingOn.y - b.standingOn.prevY;
  }
  b.x = clamp(b.x + b.vx * dt, 0, WORLD_W - b.w);

  const prevBottom = b.y + b.h;
  b.vy = Math.min(b.vy + gravity * dt, maxFall);
  b.y += b.vy * dt;
  const wasOnGround = b.onGround;
  b.onGround = false;
  b.standingOn = null;

  if (b.y + b.h >= GROUND_Y) {
    b.y = GROUND_Y - b.h;
    b.vy = 0;
    b.onGround = true;
    b.standingOn = GROUND;
  } else if (b.vy >= 0 && !(b.dropTimer > 0)) {
    for (const p of platforms) {
      if (b.x + b.w <= p.x + 6 || b.x >= p.x + p.w - 6) continue;
      // Was above the platform last frame and is now at/below its top
      if (prevBottom <= p.y + 6 + Math.max(0, p.y - p.prevY) && b.y + b.h >= p.y) {
        b.y = p.y - b.h;
        b.vy = 0;
        b.onGround = true;
        b.standingOn = p;
        break;
      }
    }
  }
  return !wasOnGround && b.onGround; // just landed
}

// Is there a platform (or the ground) under x within the given drop distance?
function surfaceBelow(x, y) {
  let best = GROUND_Y;
  for (const p of platforms) {
    if (x >= p.x && x <= p.x + p.w && p.y >= y && p.y < best) best = p.y;
  }
  return best;
}

// --------------------------------------------------------------- Crates -----
function damageCrate(c, amount) {
  if (!c.alive) return;
  c.hp -= amount;
  c.hurt = 0.1;
  if (c.hp > 0) return;
  c.alive = false;
  c.respawn = LEVEL.crateRespawn;
  const cx = c.x + c.w / 2;
  const cy = c.y + c.h / 2;
  burst(cx, cy, 18, "#19f5ff", 360);
  burst(cx, cy, 8, "#ff2fd6", 260);
  sfx.crate.play();
  // Now and then a WEAPON CRATE (pickups.js); usually a power-up, otherwise a handful of XP
  if (maybeWeaponCrate(cx, cy - 10, "crate")) return;
  if (Math.random() < 0.7) spawnPowerup(cx, cy - 10);
  else for (let i = 0; i < 4; i++) spawnGem(cx + rand(-20, 20), cy, 1);
}

// ------------------------------------------------------------ Rendering -----
// (The backdrop, the buildings and the platforms are drawn by js/city.js.)

// Neon signs are rendered once into small canvases (shadow blur is slow)
const signCache = new Map();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => signCache.clear());
function signSprite(text, color) {
  const key = text + color;
  let c = signCache.get(key);
  if (c) return c;
  c = document.createElement("canvas");
  const g = c.getContext("2d");
  const font = '34px "Press Start 2P", ui-monospace, monospace';
  g.font = font;
  const tw = Math.ceil(g.measureText(text).width);
  c.width = tw + 60;
  c.height = 90;
  g.font = font;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "rgba(10,3,24,0.85)";
  g.strokeStyle = color;
  g.lineWidth = 4;
  g.fillRect(8, 8, c.width - 16, c.height - 16);
  g.shadowColor = color;
  g.shadowBlur = 16;
  g.strokeRect(8, 8, c.width - 16, c.height - 16);
  g.fillStyle = color;
  g.fillText(text, c.width / 2, c.height / 2 + 2);
  g.shadowBlur = 6;
  g.fillStyle = "#ffffff";
  g.globalAlpha = 0.6;
  g.fillText(text, c.width / 2, c.height / 2 + 2);
  signCache.set(key, c);
  return c;
}

function drawCrates() {
  crates.forEach((c) => {
    if (!c.alive || c.x > camera.x + W || c.x + c.w < camera.x) return;
    const damaged = c.hp < 6 ? 1 : 0;
    const tint = c.hurt > 0 ? "rgba(255,255,255,0.8)" : null;
    if (!drawFrame(IMG.crate, damaged * 32, 0, 32, 32, c.x - 2, c.y - 4, 64, 64, tint)) {
      ctx.fillStyle = "#3d3560";
      ctx.fillRect(c.x, c.y, c.w, c.h);
    }
  });
}
