"use strict";
// =============================================================================
// The player: platformer movement, aiming, the attack perks (orbit,
// missiles, chain: v3.6 parked, config.js PARKED_PERKS), damage and drawing.
// The IC kits live in heroes.js (Tetsu), kits.js (Paine, Sudo, Chrome) and
// flyer.js (Flyer); base stats in database.js; stand-in art in icart.js.
// =============================================================================

// The player object IS its hitbox (x, y, w, h). The hero is drawn 80x120
// around it: a v3.2 80x120 frame 1:1, or an older 32x48 frame at 2.5x.
// `player`, `stats`, `playerShots` and `missiles` are `let`: in local co-op
// (coop.js) they point at whichever player a per-player system runs for.
const PLAYER_H = 104; // the standing hitbox's height

// v3.5 CROUCH: hold down on the ground. The hitbox gets shorter with the feet
// kept where they are; you stop running (left / right turn you round); your
// weapon fires from low down: a level shot from the crouch hits a Glitch
// Crawler (48 px tall) head-on. Down + jump, or down twice quickly, on a
// platform still drops through it. The art: each IC's two crouch rows
// (CHARACTERS[id].art.crouch: cols enter, idle, attack x4; anchors in its fx).
// An IC whose loaded sheet has no crouch rows yet doesn't crouch: down aims
// and drops as before (art/characters/<id>/BRIEF.txt: the rows to paint).
const CROUCH = {
  h: 72, // the crouched hitbox's height (the crouch art stands about 76 px)
  push: 0.5, // how far down the stick (or the keys) must point...
  cone: 1.05, // ...and how close to straight down: |x| <= y * cone (keys' S + D crouches facing right)
  shift: 0.08, // s the transition frame shows, going down and coming up
  band: 0.45, // rad: a pointer aim (mouse, finger, aim stick) this close to level fires from the crouch; steeper stands you up to shoot
  doubleTap: 0.3, // s: down pressed twice this quickly on a platform drops through it
  give: 0.15, // v3.5.2: once down is held it lets go this much further up (and wider), so an analog stick's wobble isn't a second tap
};

function makePlayerBody() {
  return {
    char: "paine",
    x: 200,
    y: GROUND_Y - PLAYER_H,
    w: 44,
    h: PLAYER_H,
    vx: 0,
    vy: 0,
    kbX: 0,
    onGround: true,
    standingOn: GROUND,
    facing: 1,
    frameX: 0,
    frameY: 2,
    animTime: 0,
    moving: false,
    jumps: 0,
    jumped: false,
    jumpCut: false,
    coyote: 0,
    jumpBuffer: 0,
    dropTimer: 0,
    crouch: false, // v3.5 (setCrouch)
    crouchShift: 0, // the transition frame's time left
    downWas: false, // down held last frame (the double tap)
    downTapT: 0, // time left for a second tap of down
    hp: TUNING.player.maxHp,
    ghostHp: TUNING.player.maxHp,
    heat: TUNING.heat.start,
    invuln: 0,
    shield: 0,
    overdrive: 0,
    zapCd: 0,
    missileCd: 1,
    chainCd: 1,
    orbitAngle: 0,
    // feel / animation
    sx: 1,
    sy: 1,
    faceLock: 0,
    fireAnim: 0,
    fireAnimMax: 1,
    hurtAnimT: 0,
    pierceFlash: 0,
    flamePortraitT: 0,
    specialPoseT: 0, // v3.5.4: the special row's clock (specialPoseLeft; Sudo's Time Dilation)
    aimHoldT: 0, // v3.5.6: Sudo keeps his blaster up this long more (aimPose, trackAim)
    lookT: 0, // v3.6: the IC looks at the cursor this long more (updateLook)
    look: null, // v3.6: where you aim, from the IC's centre (lookVector)
    aimAngle: 0, // ...pointed this way (the shot's, or the held aim between shots)
    aimRaw: 0, // the aim the last blast had before the assist snapped it to a target
    speech: null,
    speechCd: 0,
    trail: [],
  };
}
let player = makePlayerBody();

let playerShots = []; // energy balls
let missiles = [];

// --------------------------------------------------------------- Stats ------
// Everything upgrades can change is derived from the upgrade levels here.
// The upgrades belong to the team (shared in co-op); stats are per player.
const upg = {}; // upgrade id -> level
let stats = {};
const lv = (id) => upg[id] || 0;
const byLevel = (table, level) => table[Math.min(level, table.length - 1)];

function computeStats() {
  const ch = CH();
  const z = lv("zap");
  const f = Math.max(1, lv("flame"));
  const cdMul = 1 - 0.07 * lv("clock");
  stats.maxHp = ch.hp + 20 * lv("heart");
  stats.speed = ch.speed * (1 + 0.08 * lv("legs"));
  stats.jump = ch.jump * (1 + 0.03 * lv("legs"));
  stats.magnetMul = 1 + 0.4 * lv("magnet");
  stats.armorMul = (1 - ch.armor) * (1 - 0.08 * lv("armor"));
  stats.heatGainMul = 1 + 0.25 * lv("sink");
  const costMul = 1 - 0.06 * lv("sink");
  // Tetsu
  stats.blade = {
    damage: 10 + (z >= 2 ? 3 : 0) + (z >= 6 ? 4 : 0) + (z >= 8 ? 5 : 0),
    range: 145 * (z >= 3 ? 1.2 : 1) * (z >= 8 ? 1.25 : 1),
    cooldown: 0.38 * (z >= 4 ? 0.8 : 1) * cdMul,
    finisherEvery: z >= 7 ? 2 : 3,
    reflect: z >= 5,
  };
  stats.dash = {
    damage: 26 + (f >= 2 ? 8 : 0) + (f >= 5 ? 12 : 0),
    distance: byLevel([380, 380, 437, 437, 437, 480, 490], f), // (balance sheet: levels 5-6 trimmed)
    cost: (f >= 3 ? 26 : 35) * costMul,
    guard: f >= 4 ? 3.2 : 2,
    wave: f >= 6,
  };
  stats.cdMul = cdMul;
  computeKitStats(z, f, cdMul, costMul); // Widow / Hackerman (kits.js)
  const o = lv("orbit");
  stats.orbit = {
    count: byLevel([0, 1, 2, 2, 3, 3, 4], o),
    damage: byLevel([0, 6, 6, 9, 9, 12, 14], o),
    radius: byLevel([0, 120, 125, 130, 140, 150, 160], o),
    spin: byLevel([0, 3, 3.2, 3.4, 3.6, 3.8, 4.2], o),
  };
  const m = lv("missile");
  stats.missile = {
    cooldown: byLevel([0, 2.4, 2.1, 2.1, 1.8, 1.6, 1.3], m) * cdMul,
    count: byLevel([0, 1, 1, 2, 2, 3, 3], m),
    damage: byLevel([0, 12, 14, 14, 18, 18, 24], m),
  };
  const c = lv("chain");
  stats.chain = {
    cooldown: byLevel([0, 2, 1.8, 1.6, 1.4, 1.2, 1.0], c) * cdMul,
    jumps: byLevel([0, 2, 3, 3, 4, 5, 6], c),
    damage: byLevel([0, 9, 9, 12, 12, 15, 18], c),
  };
}

function resetPlayer() {
  Object.keys(upg).forEach((k) => delete upg[k]);
  upg.zap = 1;
  upg.flame = 1;
  freshPlayer(CHARACTER_ORDER.includes(settings.character) ? settings.character : "paine");
}

// The current player's body and kit, fresh and at full HP, as IC `char`.
// The team's upgrades are kept (co-op's player 2 joins with them).
function freshPlayer(char) {
  resetFlyerKit(); // (v3.4: the old body's drones go)
  player.char = char;
  computeStats();
  setCrouch(player, false); // (standing: the y below uses the full height)
  Object.assign(player, {
    x: 200,
    y: GROUND_Y - player.h,
    vx: 0,
    vy: 0,
    kbX: 0,
    onGround: true,
    standingOn: GROUND,
    facing: 1,
    frameX: 0,
    frameY: 2,
    jumps: 0,
    jumped: false,
    coyote: 0,
    jumpBuffer: 0,
    dropTimer: 0,
    crouchShift: 0,
    downWas: false,
    downTapT: 0,
    hp: stats.maxHp,
    ghostHp: stats.maxHp,
    heat: TUNING.heat.start,
    invuln: 0,
    shield: 0,
    overdrive: 0,
    zapCd: 0,
    missileCd: 1,
    chainCd: 1,
    sx: 1,
    sy: 1,
    faceLock: 0,
    fireAnim: 0,
    fireAngle: 0,
    hurtAnimT: 0,
    pierceFlash: 0,
    flamePortraitT: 0,
    specialPoseT: 0, // v3.5.4: the special row's clock (specialPoseLeft; Sudo's Time Dilation)
    aimHoldT: 0, // v3.5.6: Sudo keeps his blaster up this long more (aimPose, trackAim)
    lookT: 0, // v3.6: the IC looks at the cursor this long more (updateLook)
    look: null, // v3.6: where you aim, from the IC's centre (lookVector)
    aimAngle: 0, // ...pointed this way (the shot's, or the held aim between shots)
    aimRaw: 0, // the aim the last blast had before the assist snapped it to a target
    speech: null,
    speechCd: 0,
    combo: 0,
    swing: 0, // which of Tetsu's blades the last swing used (heroes.js)
    dash: null,
    guard: 0,
    specialCd: 0,
    draw: null, // the Widow's bow
    releaseT: 0,
    flameFlash: 0,
    dilation: 0, // Hackerman's Time Dilation
    dilationMax: 0,
    smash: null, // v3.4 Chrome: the hammer's wind-up (kits.js)
    smashT: 0,
    mirrorCharge: 0,
    mirrorFlash: 0,
    mirrorSurge: 0,
    stomp: null, // v3.4 Flyer: Shock Stomp's hop / dive (flyer.js)
    slamT: 0,
    specialWasHeld: false,
    lowHpSaid: false,
    runDust: 0,
  });
  playerShots.length = 0;
  missiles.length = 0;
  slashFx.length = 0;
  input.buttons.flame = false;
}

function gainHeat(amount) {
  if (CH().special.passive) return; // (v3.4 Chrome: a passive special weapon, no resource)
  player.heat = Math.min(TUNING.heat.max, player.heat + amount * stats.heatGainMul * (CH().resource.gain || 1));
}

// -------------------------------------------------------------- Update ------
function updatePlayer(dt) {
  const p = player;
  const T = TUNING.player;
  const move = moveAxis();
  p.hurtAnimT = Math.max(0, p.hurtAnimT - dt);
  p.specialPoseT = Math.max(0, (p.specialPoseT || 0) - dt);
  p.pierceFlash = Math.max(0, p.pierceFlash - dt);

  // v3.5 Crouch: hold down on the ground (see CROUCH)
  const down = downHeld(move, p.downWas);
  p.crouchShift = Math.max(0, p.crouchShift - dt);
  setCrouch(p, down && p.onGround && canCrouch(p));

  // Run (Chrome slows down to wind up her hammer: kitSpeedMul); crouched, you
  // stay put and left / right only turn you round
  const target = p.crouch ? 0 : move.x * stats.speed * kitSpeedMul();
  const a = T.accel * dt;
  p.vx = p.vx < target ? Math.min(target, p.vx + a) : Math.max(target, p.vx - a);
  p.moving = !p.crouch && Math.abs(move.x) > 0.1;
  // You keep facing the way you fired for a moment, even running backwards
  p.faceLock -= dt;
  if (Math.abs(move.x) > 0.1 && p.faceLock <= 0) p.facing = move.x > 0 ? 1 : -1;
  updateLook(p, dt, move); // v3.6: standing, they face where you aim

  // Jump (with coyote time, buffering, double jump and drop-through)
  p.coyote -= dt;
  p.jumpBuffer -= dt;
  p.dropTimer -= dt;
  if (input.jumpQueued) {
    input.jumpQueued = false;
    p.jumpBuffer = T.jumpBuffer;
    p.flickT = input.stick.id !== null && input.stick.y < -0.4 ? T.flickHold : 0; // (the thumb springs back from a flick: not a short hop)
  }
  p.flickT = (p.flickT || 0) - dt;
  // Drop through a platform: down + jump, or down twice quickly (on a phone:
  // flick the stick down twice; holding it down crouches)
  const onPlatform = p.onGround && p.standingOn && !p.standingOn.ground;
  p.downTapT -= dt;
  if (down && !p.downWas) {
    if (p.downTapT > 0 && onPlatform) dropThrough(p);
    else p.downTapT = onPlatform ? CROUCH.doubleTap : 0; // (v3.5.2: both taps on the platform)
  }
  p.downWas = down;
  if (p.jumpBuffer > 0) {
    if (onPlatform && down) {
      dropThrough(p);
    } else if (p.onGround || p.coyote > 0) {
      const vent = ventUnder(p); // an updraft vent: a much bigger launch
      doJump(vent ? Math.max(stats.jump, vent.power) : stats.jump, 1);
      squash(0.8, 1.2);
      dust(p.x + p.w / 2, p.y + p.h, 6);
      if (vent) {
        ventLaunch(p, vent);
        p.jumpCut = true; // (letting go of jump doesn't cut a launch short)
        synth.play("ventGust");
        game.ventUses = (game.ventUses || 0) + 1; // (the prompt on the grate stops after two)
      }
    } else if (p.jumps < T.maxJumps) {
      doJump(stats.jump * 0.92, T.maxJumps);
      squash(0.85, 1.15);
      ring(p.x + p.w / 2, p.y + p.h, 70, CH().color);
      burst(p.x + p.w / 2, p.y + p.h, 10, CH().color, 240);
    }
  }
  // Let go of jump early for a short hop
  if (!jumpHeld() && p.flickT <= 0 && !p.jumpCut && p.vy < -380) {
    p.vy *= 0.5;
    p.jumpCut = true;
  }

  p.x += p.kbX * dt;
  p.kbX *= Math.exp(-9 * dt);
  const fallSpeed = p.vy;
  if (p.dash) {
    // Tetsu's dash ignores gravity
    p.vx = p.dash.vx;
    p.vy = p.dash.vy;
  }
  const landed = moveBody(p, dt, p.dash ? 0 : T.gravity, p.stomp && p.stomp.phase === "dive" ? STOMP.dive : T.maxFall); // (Flyer's dive outruns the fall cap)
  if (!p.onGround) setCrouch(p, false); // (a jump, a hit's hop, a platform's edge: up you get)
  if (p.onGround) {
    p.jumps = 0;
    p.coyote = T.coyoteTime;
  }
  if (landed) {
    if (fallSpeed > 700) burst(p.x + p.w / 2, p.y + p.h, 6, "#ff2fd6", 160);
    const k = clamp(fallSpeed / 1500, 0.15, 0.45);
    squash(1 + k, 1 - k * 0.8);
    if (fallSpeed > 300) dust(p.x + p.w / 2, p.y + p.h, Math.round(4 + k * 12));
    p.jumped = false;
  }
  // Squash & stretch relax back; a puff of dust now and then while running
  const relax = 1 - Math.exp(-12 * dt);
  p.sx += (1 - p.sx) * relax;
  p.sy += (1 - p.sy) * relax;
  const run = runCycle();
  if (!run.contacts && p.onGround && Math.abs(p.vx) > 200 && (p.runDust -= dt) <= 0) {
    p.runDust = 0.22;
    dust(p.x + p.w / 2 - Math.sign(p.vx) * 14, p.y + p.h, 1, 0.5);
  }

  // Animation (rows: 1 = left, 2 = right)
  p.frameY = p.facing > 0 ? 2 : 1;
  if (!p.onGround) p.frameX = 1;
  else if (p.moving) {
    p.animTime += dt * clamp(Math.abs(p.vx) / CH().speed, 0.5, 1.6); // v3.5.2: the legs keep pace with the ground (a half-tilted stick, a slow, Legs Mk upgrades)
    const fx = Math.floor(p.animTime * run.fps) % 4;
    // v3.6 a puff where the foot lands (art.run.contacts), not on a timer
    if (run.contacts && fx !== p.frameX && run.contacts.includes(fx) && Math.abs(p.vx) > 200) dust(p.x + p.w / 2 + p.facing * 18, p.y + p.h, 1, 0.5);
    p.frameX = fx;
  } else {
    p.animTime = 0;
    p.frameX = 0;
  }

  // The character's own kit: primary + special (both can run at once)
  if (p.char === "tetsu") {
    updateDash(dt);
    updateBlade(dt);
  } else if (p.char === "sudo") {
    updateDilation(dt);
    updateEmitter(dt);
  } else if (p.char === "chrome") {
    passiveSpecial(dt); // Mirror Steel is passive (kits.js mirrorSteel, from hurtPlayer)
    updateHammer(dt);
  } else if (p.char === "flyer") {
    updateStomp(dt); // (her drones: flyer.js updateDrones, from updateKits)
  } else {
    updateHeatWave(dt);
    updateBow(dt);
  }
  updateAutoWeapons(dt);
  p.fireAnim = Math.max(0, p.fireAnim - dt);
  p.speechCd -= dt;
  if (p.speech && (p.speech.time -= dt) <= 0) p.speech = null;


  if (p.hp / stats.maxHp > 0.5) p.lowHpSaid = false;
  p.invuln = Math.max(0, p.invuln - dt);
  p.shield = Math.max(0, p.shield - dt);
  p.overdrive = Math.max(0, p.overdrive - dt);
  p.ghostHp = Math.max(p.hp, p.ghostHp - 40 * dt);
}

// ------------------------------------------------------------- Crouch -------
// Down held: the stick (or the keys) pointing down, within CROUCH.cone of
// straight down, so a diagonal still runs on an analog stick
function downHeld(move, was) {
  const give = was ? CROUCH.give : 0;
  return move.y > CROUCH.push - give && Math.abs(move.x) <= move.y * (CROUCH.cone + give);
}

// Crouch or stand, keeping the feet where they are
function setCrouch(p, on) {
  if (!!p.crouch === on) return;
  const feet = p.y + p.h;
  p.crouch = on;
  p.h = on ? CROUCH.h : PLAYER_H;
  p.y = feet - p.h;
  p.crouchShift = CROUCH.shift; // the transition frame (heroFrame)
  if (on) {
    p.sx = 1.08; // a little give in the knees
    p.sy = 0.92;
  }
}

// What stands you up (or keeps you up) while down is held: Tetsu's dash,
// Flyer's Shock Stomp, and a shot aimed steeply with a pointer (the mouse,
// a finger, the aim stick; the keys always fire level from the crouch)
function canCrouch(p) {
  if (p.dash || p.stomp || p.hidden) return false;
  if (!crouchRows(heroArt(CHARACTERS[p.char]))) return false; // (no crouch frames yet)
  return !(midAttack(p) && p.char !== "flyer" && Math.abs(aimPitch(p.fireAngle || 0, p.facing)) > CROUCH.band);
}

// Mid-attack: an arrow drawn or just loosed, a swing or a shot still
// playing, the hammer winding up (auto-fire's shots too)
function midAttack(p) {
  return !!(p.draw || p.releaseT > 0 || p.smash || p.fireAnim > 0);
}

// An angle as a pitch from level toward the facing: 0 level, + down, - up
function aimPitch(angle, facing) {
  return Math.atan2(Math.sin(angle), Math.cos(angle) * (facing < 0 ? -1 : 1));
}

// Off the platform you're on: it lets you through for a moment
function dropThrough(p) {
  setCrouch(p, false);
  p.dropTimer = 0.25;
  p.jumpBuffer = 0;
  p.downTapT = 0;
  p.onGround = false;
  p.standingOn = null;
  p.vy = 80;
}

function doJump(velocity, jumpsAfter) {
  const p = player;
  p.vy = -velocity;
  p.jumps = jumpsAfter;
  p.jumpBuffer = 0;
  p.coyote = 0;
  p.jumped = true;
  p.jumpCut = false;
  p.onGround = false;
  p.standingOn = null;
}

// The flame burns heat. Heat never refills by itself: deal or take damage.
// ----------------------------------------------------------- Aiming --------
function holdAim() {
  const pc = centerOf(player);
  if (input.mouse.zap) return { x: input.mouse.x - pc.x, y: input.mouse.y - pc.y, assist: false };
  const finger = fingerAim(); // tap mode: aim exactly where the finger is
  if (finger) return { x: finger.x - pc.x, y: finger.y - (pc.y - 10), assist: false };
  if (aimStickActive()) return { x: input.aim.x, y: input.aim.y, assist: true, cone: 0.22 }; // twin-stick
  // crouched: dead level from the low weapon line, no snapping up or down
  // (Flyer's drones still pick their targets that way)
  if (player.crouch) return { x: player.facing, y: 0, assist: player.char === "flyer" };
  const m = moveAxis();
  if (!m.analog && (m.x || m.y)) return { x: m.x, y: m.y, assist: true }; // keys
  return { x: player.facing, y: 0, assist: true };
}

// v3.5.6 Where Sudo's blaster points between blasts (aimPose): while fire is
// held, the live aim; standing still, a held aim behind him turns him round.
// A blast sets its own aim and holds it while it plays (kits.js
// updateEmitter). Keys and sticks snap a blast to a target near their aim
// (aim.assist): while they still point as they did, it stays on the target.
// v3.6: and while you aim without firing (updateLook), where you aim.
function trackAim(p, dt) {
  p.aimHoldT = Math.max(0, (p.aimHoldT || 0) - dt);
  if (p.fireAnim > 0) return;
  if (!zapHeld()) {
    if (p.look) {
      p.aimAngle = p.look.angle;
      p.aimHoldT = Math.max(p.aimHoldT, 0.15);
    }
    return;
  }
  const aim = holdAim();
  let angle = Math.atan2(aim.y, aim.x);
  if (aim.assist && p.aimHoldT > 0 && Math.abs(angleDiff(p.aimRaw || 0, angle)) < 0.05) angle = p.aimAngle;
  if (!p.moving && p.faceLock <= 0 && Math.abs(aimPitch(angle, p.facing)) > AIM_POSE.behind) p.facing = -p.facing;
  p.aimAngle = angle;
  p.aimHoldT = Math.max(p.aimHoldT, 0.15);
}

// v3.6 The IC looks where you aim: the aim stick (twin-stick), a firing
// finger, or the mouse while it moves (and AIM_TRACK.linger s after it
// stops) or fires. Not moving (left / right not held), they turn to face it
// (unless the cursor is nearly straight above or below them: AIM_TRACK.dead);
// running, the legs lead. Their weapon follows it where the art can show
// that: Sudo's blaster (his aim rows' hold frame: trackAim), Paine's bow (her
// aim rows' draw frame, crouched her crouch aim rows': lookPose). p.look:
// { x, y, angle } from the IC's centre, or null when you aren't aiming. Keys
// alone aim only as they fire: the IC faces the way it moves, as before.
const AIM_TRACK = { linger: 1.5, dead: 14 };
function updateLook(p, dt, move) {
  if (input.mouse.moved) {
    input.mouse.moved = false;
    p.lookT = AIM_TRACK.linger;
  }
  p.lookT = Math.max(0, (p.lookT || 0) - dt);
  p.look = lookVector(p);
  const busy = midAttack(p) || p.dash || p.stomp || p.slamT > 0 || p.smashT > 0; // (a swing, dash or dive keeps its way)
  if (p.look && !busy && p.faceLock <= 0 && Math.abs(move.x) <= 0.1 && Math.abs(p.look.x) > AIM_TRACK.dead) p.facing = p.look.x > 0 ? 1 : -1;
}
function lookVector(p) {
  const pc = centerOf(p);
  let v = null;
  if (aimStickActive()) v = { x: input.aim.x * 100, y: input.aim.y * 100 };
  else if (fingerAim()) {
    const f = fingerAim();
    v = { x: f.x - pc.x, y: f.y - pc.y };
  } else if (input.mouse.clientX !== undefined && (p.lookT > 0 || input.mouse.zap)) v = { x: input.mouse.x - pc.x, y: input.mouse.y - pc.y };
  if (!v || Math.hypot(v.x, v.y) < 1) return null;
  v.angle = Math.atan2(v.y, v.x);
  return v;
}

// v3.6 Paine's bow on her aim while you aim without firing (updateLook): the
// aim row's draw frame (crouched, the crouch aim row's), unless she's running
// on the ground or the aim is behind her; null otherwise (or without the art)
function lookPose(art, sheet) {
  const p = player;
  if (p.char !== "paine" || !p.look || p.lookUp || (p.onGround && p.moving) || Math.abs(aimPitch(p.look.angle, p.facing)) > Math.PI / 2) return null;
  const side = p.facing < 0 ? 0 : 1;
  const C = art.crouch;
  if (p.crouch && C && C.aim && crouchRows(art)) {
    const k = aimStep(art, p.look.angle, p.facing, C.aim);
    if (k >= 0) return { sheet: C.aim.img ? IMG[C.aim.img] : sheet, row: C.aim.rows[side] + k, fx: C.aim.attack !== undefined ? C.aim.attack : C.attack, tint: null, fw: art.fw, fh: art.fh };
  }
  if (p.crouch) return null;
  const k = aimStep(art, p.look.angle, p.facing);
  return k < 0 ? null : { sheet, row: art.aim.rows[side] + k, fx: 0, tint: null, fw: art.fw, fh: art.fh };
}

// Auto-fire: pick the nearest enemy on screen and lead it a little
function autoAim(range = 1150, projSpeed = TUNING.zap.speed) {
  const pc = centerOf(player);
  let target = nearestEnemy(pc.x, pc.y, range, onScreen);
  // A boss takes priority, unless a minion is right on top of you
  const boss = game.boss;
  if (boss && !boss.dead && !boss.cloaked && target !== boss && onScreen(boss)) { // (NULL among its copies: no peeking)
    const bc = centerOf(boss);
    const tc = target && centerOf(target);
    const close = tc && Math.hypot(tc.x - pc.x, tc.y - pc.y) < 280;
    if (!close && Math.hypot(bc.x - pc.x, bc.y - pc.y) < range) target = boss;
  }
  if (!target) return null;
  const c = centerOf(target);
  const t = projSpeed ? Math.min(0.6, Math.hypot(c.x - pc.x, c.y - pc.y) / projSpeed) : 0;
  const tx = c.x + (target.vx || 0) * t;
  const ty = c.y + (target.def && target.def.walker ? 0 : (target.vy || 0) * t);
  return { x: tx - pc.x, y: ty - (pc.y - 10), assist: false };
}

function nearestEnemy(x, y, maxDist, filter) {
  let best = null;
  let bestD = maxDist;
  for (const e of enemies) {
    if (e.dead || e.hijackT > 0 || (filter && !filter(e))) continue; // (never your hijacked ones)
    const c = centerOf(e);
    const d = Math.hypot(c.x - x, c.y - y);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

// The Widow's arrow release (kept as fireZap: "fire the primary toward ax, ay")
function fireZap(ax, ay, assist, cone) {
  releaseArrows(ax, ay, assist, cone);
}

function updatePlayerShots(dt) {
  for (let i = playerShots.length - 1; i >= 0; i--) {
    const s = playerShots[i];
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.life -= dt;
    if (s.kind === "em") updateEmPellet(s, dt); // EMP Blaster pellets swell as they fly (kits.js)
    let gone = s.life <= 0 || s.y > GROUND_Y + 10 || s.y < camera.y - 200 || s.x < camera.x - 200 || s.x > camera.x + W + 200;
    if (!gone) {
      for (const e of enemies) {
        if (e.dead || e.hijackT > 0 || s.hit.has(e) || !circleHitsBox(s.x, s.y, s.r, e)) continue; // (shots pass through your hijacked ones)
        if (s.kind === "arrow" || s.kind === "em" || s.kind === "dart") {
          if (s.kind === "arrow") arrowHit(s, e);
          else if (s.kind === "dart") dartHit(s, e); // v3.4: a Hornet Drone's round (flyer.js)
          else emHit(s, e);
          s.hit.add(e);
          if (s.pierce-- <= 0) {
            gone = true;
            break;
          }
          continue;
        }
        damageEnemy(e, s.damage, { source: "zap", kbX: Math.sign(s.vx) * 160, fromX: s.x - s.vx }); // (v3.6: its hit sound is the enemy's own, enemies.js)
        burst(s.x, s.y, 6, "#5fd8ff", 260);
        s.hit.add(e);
        if (s.pierce-- <= 0) {
          gone = true;
          break;
        }
      }
    }
    if (!gone) {
      for (const c of crates) {
        if (c.alive && circleHitsBox(s.x, s.y, s.r, c) && !s.hit.has(c)) {
          damageCrate(c, s.damage);
          s.hit.add(c);
          if (s.kind !== "em") gone = true; // EMP pellets pass through
          break;
        }
      }
    }
    if (gone) {
      if (s.y > GROUND_Y) burst(s.x, GROUND_Y, 4, s.kind === "em" ? "#b06cff" : "#ff4a6a", 160);
      playerShots.splice(i, 1);
    }
  }
}

// --------------------------------------------------------- Auto weapons -----
// The attack perks. v3.6: parked (config.js PARKED_PERKS) until they come
// back as the Ronin's (orbit), Flyer's (missiles) and Hackerman's (chain)
// upgrade paths: at level 0 (nothing offers them now) none of this runs.
function updateAutoWeapons(dt) {
  const p = player;
  const pc = centerOf(p);
  const od = p.overdrive > 0 ? 1 / 0.6 : 1; // overdrive speeds up reloads

  // Orbit shards
  if (stats.orbit.count) {
    p.orbitAngle += stats.orbit.spin * dt;
    for (let i = 0; i < stats.orbit.count; i++) {
      const a = p.orbitAngle + (i / stats.orbit.count) * Math.PI * 2;
      const sx = pc.x + Math.cos(a) * stats.orbit.radius;
      const sy = pc.y + Math.sin(a) * stats.orbit.radius;
      for (const e of enemies) {
        // (v3.5.2: by the game clock: a glitched or dilated enemy's own clock
        // used to stretch it, so the shards hit those up to 3x less often)
        if (e.dead || game.time < (e.orbitAt || 0) || !circleHitsBox(sx, sy, 28, e)) continue;
        e.orbitAt = game.time + 0.35;
        damageEnemy(e, stats.orbit.damage, { source: "orbit", kbX: Math.cos(a) * 200 });
        burst(sx, sy, 4, "#ff2fd6", 200);
      }
      crates.forEach((c) => c.alive && circleHitsBox(sx, sy, 28, c) && damageCrate(c, 30 * dt));
    }
  }

  // Seeker missiles
  if (stats.missile.count) {
    p.missileCd -= dt * od;
    if (p.missileCd <= 0) {
      const target = nearestEnemy(pc.x, pc.y, 1100, onScreen);
      if (target) {
        for (let i = 0; i < stats.missile.count; i++) {
          const a = -Math.PI / 2 + (i - (stats.missile.count - 1) / 2) * 0.5 + (p.facing > 0 ? 0.35 : -0.35);
          missiles.push({ x: pc.x, y: pc.y - 30, vx: Math.cos(a) * 520, vy: Math.sin(a) * 520, target, life: 3, damage: stats.missile.damage });
        }
        sfx.missile.play({ rate: 1.4 });
        p.missileCd = stats.missile.cooldown;
      } else {
        p.missileCd = 0.2;
      }
    }
  }

  // Chain lightning
  if (stats.chain.jumps) {
    p.chainCd -= dt * od;
    if (p.chainCd <= 0) {
      const first = nearestEnemy(pc.x, pc.y, 650, onScreen);
      if (first) {
        const hit = new Set([first]);
        const points = [{ x: pc.x, y: pc.y - 10 }];
        let cur = first;
        for (let j = 0; j <= stats.chain.jumps && cur; j++) {
          const c = centerOf(cur);
          points.push(c);
          damageEnemy(cur, stats.chain.damage, { source: "chain" });
          burst(c.x, c.y, 5, "#9ffcff", 220);
          cur = nearestEnemy(c.x, c.y, 330, (e) => !hit.has(e) && onScreen(e)); // (v3.5.2: on screen, like its first)
          if (cur) hit.add(cur);
        }
        arc(points);
        sfx.chain.play({ rate: 1.6 });
        p.chainCd = stats.chain.cooldown;
      } else {
        p.chainCd = 0.2;
      }
    }
  }
}

function updateMissiles(dt) {
  for (let i = missiles.length - 1; i >= 0; i--) {
    const m = missiles[i];
    if (!m.target || m.target.dead) m.target = nearestEnemy(m.x, m.y, 900, onScreen); // (v3.5.2: one you can see, like its first)
    const speed = 780;
    if (m.target) {
      const c = centerOf(m.target);
      const want = Math.atan2(c.y - m.y, c.x - m.x);
      let cur = Math.atan2(m.vy, m.vx);
      let diff = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
      cur += clamp(diff, -7 * dt, 7 * dt);
      m.vx = Math.cos(cur) * speed;
      m.vy = Math.sin(cur) * speed;
    }
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    m.life -= dt;
    if (Math.random() < 0.5) particles.push({ x: m.x, y: m.y, vx: rand(-30, 30), vy: rand(-30, 30), life: 0.25, size: 5, color: "#19f5ff" });
    const hitEnemy = enemies.find((e) => !e.dead && !(e.hijackT > 0) && circleHitsBox(m.x, m.y, 14, e));
    if (hitEnemy || m.life <= 0 || m.y > GROUND_Y) {
      // Small explosion
      // (v3.5.2: the blast pushes them back a little and makes a sound)
      const kb = (e, k) => Math.sign(centerOf(e).x - m.x || m.vx) * k;
      enemies.forEach((e) => {
        if (e.dead) return;
        if (e === hitEnemy) damageEnemy(e, m.damage, { source: "missile", kbX: kb(e, 200) });
        else if (circleHitsBox(m.x, m.y, 70, e)) damageEnemy(e, m.damage * 0.5, { source: "missile", kbX: kb(e, 120) });
      });
      if (hitEnemy) sfx.stomp.play({ rate: 1.9, volume: 0.45 });
      burst(m.x, m.y, 12, "#ff9b21", 300);
      ring(m.x, m.y, 70, "#ff9b21");
      missiles.splice(i, 1);
    }
  }
}

// --------------------------------------------------------------- Damage -----
const HURT_SOUND = { paine: "hurtPaine", tetsu: "hurtTetsu", sudo: "hurtSudo", chrome: "hurtChrome", flyer: "hurtFlyer" };

// src: the attacker (an enemy), so Ronin can reflect damage back at it
function hurtPlayer(damage, fromX, fromY, src) {
  const p = player;
  if (p.invuln > 0 || game.state !== "playing") return false;
  const pc = centerOf(p);
  if (p.shield > 0) {
    burst(pc.x, pc.y, 6, "#19f5ff", 200);
    return true; // blocked, but the attack is used up
  }
  const incoming = damage;
  damage *= stats.armorMul;
  if (p.guard > 0) damage *= 0.5; // Tetsu's guard stance
  if (CH().special.passive) mirrorSteel(src, incoming); // v3.4 Chrome's Mirror Steel (kits.js)
  if (p.char === "paine" && (p.draw || p.releaseT > 0 || p.fireAnim > 0)) {
    p.draw = null;
    p.releaseT = 0;
    p.fireAnim = 0;
    p.pierceFlash = 0;
    input.shots.length = 0;
  }
  if (damage >= 25) p.hurtAnimT = 0.625; // every IC: its hurt row and HUD face, where its art has them (Paine, v3.5.3 Flyer, v3.5.4 Sudo)
  p.hp = Math.max(0, p.hp - damage);
  p.invuln = TUNING.player.hurtInvuln;
  gainHeat(damage * TUNING.heat.perDamageTaken);
  const dir = Math.sign(pc.x - fromX) || -p.facing;
  p.kbX = dir * TUNING.player.knockback;
  if (p.vy > -300) p.vy = -320;
  camera.shake = Math.max(camera.shake, 14);
  const HS = TUNING.hitStop;
  if (damage >= HS.minHurt) hitStop(damage >= HS.bigHurtAt ? HS.bigHurt : HS.hurt); // (main.js)
  if (coop.active.id) gamepads.rumble(coop.active.slot, 0.45, 0.9, 180); // co-op player 2: their own pad (the red flash rumbles player 1's)
  else game.hurtFlash = 0.35;
  burst(pc.x, pc.y, 12, "#ff2f6d", 360);
  damageNumber(damage, pc.x, p.y - 10, "#ff4b6e");
  // v3.6: every IC has their own hurt sound (synthfx.js "v3.6 IC HURT"); the
  // old shared sample only where there's no Web Audio for the synth
  synth.play(HURT_SOUND[p.char] || "hurtPaine", { volume: damage >= 25 ? 1 : 0.85 });
  if (SoundSystem.failed) sfx.damage.play();
  if (!coop.active.id) vibrate(60); // (player 1's phone)
  onPlayerHurt(); // Sandevistan (easter egg)
  squash(1.15, 0.88);
  if (p.hp > 0 && p.hp / stats.maxHp < 0.3 && !p.lowHpSaid) {
    p.lowHpSaid = true;
    say("lowHp", null, true);
  }
  return true;
}

// ------------------------------------------------------------- Drawing ------
function drawPlayer(time) {
  const p = player;
  if (p.hidden) return; // between lives
  const cx = p.x + p.w / 2;
  const bottom = p.y + p.h;
  // Shadow on whatever is below
  const floor = surfaceBelow(cx, bottom - 2);
  const height = floor - bottom;
  ctx.fillStyle = `rgba(0,0,0,${0.4 * Math.max(0.2, 1 - height / 400)})`;
  ctx.beginPath();
  ctx.ellipse(cx, floor, 26 * Math.max(0.4, 1 - height / 600), 7, 0, 0, Math.PI * 2);
  ctx.fill();

  if (p.flameFlash > 0) glow(cx, p.y + p.h / 2, 120, "rgba(255,120,30,0.7)", p.flameFlash / 0.6); // her suit vents heat
  if (p.char === "sudo" && p.dilation > 0) glow(cx, p.y + p.h / 2, 110, "rgba(90,255,122,0.4)");
  if (p.overdrive > 0) glow(cx, p.y + p.h / 2, 90, "rgba(255,225,77,0.45)");
  if (p.char === "chrome" && (p.mirrorSurge > 0 || p.mirrorFlash > 0)) glow(cx, p.y + p.h / 2, 100, "rgba(232,236,255,0.45)", p.mirrorSurge > 0 ? 0.7 + 0.3 * Math.sin(time * 9) : p.mirrorFlash / 0.35); // the chrome shines
  if (p.char === "chrome" && p.mirrorCharge > 0) glow(cx, p.y + p.h / 2, 70, "rgba(255,79,216,0.55)", 0.6 + 0.4 * Math.sin(time * 14)); // the next smash is charged
  drawBurners(time); // v3.4 Flyer's burner flames (flyer.js)

  drawPlayerTrail(); // Sandevistan afterimages
  // Katana on your back
  if (p.katana && isReady(IMG.katana)) {
    ctx.save();
    ctx.translate(cx - p.facing * 8, p.y + 40);
    ctx.rotate(p.facing > 0 ? -2.3 : -0.85);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = p.camo > 0 ? 0.25 : 1;
    ctx.drawImage(IMG.katana, -40, -10, 80, 24);
    ctx.restore();
  }
  const blink = p.invuln > 0 && !p.dash && Math.floor(p.invuln * 18) % 2 === 0;
  let alpha = blink ? 0.3 : 1;
  if (p.camo > 0) alpha = 0.18 + 0.08 * Math.sin(time * 20); // thermoptic camo
  ctx.globalAlpha = alpha;
  if (!(p.camo > 0)) {
    coopOutline(cx, bottom, time); // co-op: P1 / P2 outline colours
    heroRim(cx, bottom, time); // (solo)
  }
  if (!drawHeroSprite(cx, bottom, time)) {
    ctx.fillStyle = CH().color;
    ctx.fillRect(p.x, p.y, p.w, p.h);
  }
  if (p.camo > 0) {
    // the shimmer of the camo's edge
    ctx.globalAlpha = 0.25;
    drawHeroSprite(cx + Math.sin(time * 30) * 3, bottom, time, "rgba(25,245,255,0.9)");
  }
  ctx.globalAlpha = 1;
  drawAttackFx(cx, time);
  drawHeroAura(cx, p.y + p.h / 2, time);
  drawDrones(time); // v3.4 Flyer's Hornet Drones (flyer.js)

  if (p.shield > 0) {
    const a = p.shield < 1.5 && Math.floor(p.shield * 8) % 2 === 0 ? 0.3 : 0.8;
    ctx.strokeStyle = `rgba(25,245,255,${a})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, p.y + p.h / 2, 82, 0, Math.PI * 2);
    ctx.stroke();
    glow(cx, p.y + p.h / 2, 100, "rgba(25,245,255,0.25)");
  }

  drawSpeech();
  coopTag(cx, p.y);

  // Orbit shards
  if (stats.orbit.count) {
    const pc = centerOf(p);
    for (let i = 0; i < stats.orbit.count; i++) {
      const a = p.orbitAngle + (i / stats.orbit.count) * Math.PI * 2;
      const sx = pc.x + Math.cos(a) * stats.orbit.radius;
      const sy = pc.y + Math.sin(a) * stats.orbit.radius;
      glow(sx, sy, 34, "rgba(255,47,214,0.6)");
      if (!drawCell("projectiles", 0, 16, sx, sy, 40, 40, a * 2)) {
        ctx.fillStyle = "#ff2fd6";
        ctx.fillRect(sx - 10, sy - 10, 20, 20);
      }
    }
  }
}

// The hero's v3.2 sheet (80x120 frames, drawn 1:1) once it has loaded; for
// an IC whose sheet isn't in yet (v3.4: Chrome, Flyer), its painted stand-in
// in the same layout (icart.js); else null
function heroArt(ch = CH()) {
  if (ch.art && isReady(IMG[ch.art.img])) return ch.art;
  return fallbackArtOf(ch);
}
function fallbackArtOf(ch) {
  for (const id in FALLBACK_ART) if (CHARACTERS[id] === ch) return fallbackArt(id);
  return null;
}

// How a frame of fw x fh is drawn: 1:1 (the v3.2 sheets, any width: centred
// on the feet, soles 7 px above the bottom), or an old 32x48 frame at 2.5x
function heroDrawSize(fw, fh) {
  const k = fh >= 100 ? 1 : 120 / fh;
  return { w: fw * k, h: fh * k };
}

// One walk cell of the current hero's sheet, whichever is loaded (afterimages)
function heroCell(fx, row) {
  const art = heroArt();
  if (art) return { img: IMG[art.img], sx: fx * art.fw, sy: row * art.fh, sw: art.fw, sh: art.fh };
  const img = isReady(IMG[CH().sprite.img]) ? IMG[CH().sprite.img] : IMG.player;
  return { img, sx: fx * 32, sy: row * 48, sw: 32, sh: 48 };
}

// How many rows of frames a loaded sheet (an image or a canvas) holds
const sheetRows = (img, fh) => Math.floor((img.naturalHeight || img.height || 0) / fh);

// Paine's bow follows the shot: the art's aim row closest to `angle` (straight
// up to straight down, measured toward the facing), or -1 when the sheet has no
// aim rows (an older sheet: the level attack rows are used instead)
// (A: another set of aim rows in the same shape, e.g. art.crouch.aim)
function aimStep(art, angle, facing, A = art && art.aim) {
  if (!A || sheetRows(IMG[A.img || art.img], art.fh) < Math.max(A.rows[0], A.rows[1]) + A.n) return -1; // (v3.5.6: rows on their own sheet, A.img)
  const pitch = (aimPitch(angle, facing) * 180) / Math.PI; // + is down
  return clamp(Math.round((pitch - A.from) / A.step), 0, A.n - 1);
}

// v3.5: does the loaded sheet have the art's crouch rows? (An IC without them,
// or a fallback sheet, doesn't crouch at all: canCrouch.)
function crouchRows(art) {
  const C = art && art.crouch;
  return !!C && sheetRows(IMG[art.img], art.fh) > Math.max(C.rows[0], C.rows[1]);
}

// The art's heavy-hit and victory rows (art.reactions) when the loaded sheet
// has them, else null: Paine's, v3.5.3 Flyer's, v3.5.4 Sudo's (they face
// right: mirrored for the facing)
function reactionRows(art) {
  const R = art && art.reactions;
  return R && sheetRows(IMG[art.img], art.fh) > Math.max(R.hurtRow, R.victoryRow) ? R : null;
}

// The special row (art.special: 5 frames, facing right) plays once, for
// SPECIAL_POSE s, as the IC's special starts: Paine's Flame On (its clock is
// her HUD face's, flamePortraitT), v3.5.4 Sudo's Time Dilation (specialPoseT,
// set in kits.js). The time it has left, or 0 (no special row loaded).
const SPECIAL_POSE = 0.35;
function specialPoseLeft(p, art) {
  const S = art && art.special;
  if (!S || sheetRows(IMG[art.img], art.fh) <= S.row) return 0;
  return (p.char === "paine" ? p.flamePortraitT : p.specialPoseT) || 0;
}

// Where the current attack is, as one of the 4 attack phases its art has
// (the bow: draw, full draw, release, recover; the pierce flash holds the
// release), or -1 between attacks
function attackPhase(p) {
  if (p.char === "paine") {
    if (!p.draw && !(p.releaseT > 0)) return -1;
    const f = bowFrame();
    return f === 4 ? 2 : Math.min(3, f);
  }
  if (p.char === "chrome") return p.smash || p.smashT > 0 ? hammerFrame() : -1;
  return p.fireAnim > 0 ? Math.min(3, Math.floor((1 - p.fireAnim / p.fireAnimMax) * 4)) : -1;
}

// The crouch frame to show (or null): going down / coming up, the held
// crouch, or the attack from the crouch. Paine's art also has crouch aim
// rows (art.crouch.aim, like art.aim: v3.6, on their own sheet, A.img, its
// attack from col A.attack); else the one crouch row serves every angle the
// crouch fires at (CROUCH.band).
function crouchFrame(art, sheet) {
  const p = player;
  const C = art.crouch;
  const rising = !p.crouch && p.crouchShift > 0 && p.onGround;
  if ((!p.crouch && !rising) || !crouchRows(art)) return null;
  const phase = attackPhase(p);
  if (rising && phase >= 0) return null; // (stood up to shoot: the standing attack)
  const side = p.facing < 0 ? 0 : 1;
  if (phase >= 0 && C.aim) {
    const A = C.aim;
    const k = aimStep(art, p.fireAngle || 0, p.facing, A);
    if (k >= 0) return { sheet: A.img ? IMG[A.img] : sheet, row: A.rows[side] + k, fx: (A.attack !== undefined ? A.attack : C.attack) + phase, tint: null, fw: art.fw, fh: art.fh };
  }
  const fx = phase >= 0 ? C.attack + phase : p.crouchShift > 0 ? C.enter : C.idle;
  return { sheet, row: C.rows[side], fx, tint: null, fw: art.fw, fh: art.fh };
}

// v3.5.6 Sudo's EMP Blaster follows the aim, his arms on it: the aim rows on
// their own sheet (art.aim.img; Paine's aim rows are her bow's). The frame
// to show (or null): the blast's 4 frames at the shot's aim, then the hold
// frame at the live aim while fire is held (or AIM_POSE.hold s after a
// blast), unless he's running on the ground or the aim is behind him.
// `aim`: the aim row (its muzzle and keys anchors, heroAnchor).
const AIM_POSE = {
  hold: 0.9, // s the blaster stays up after a blast (more than the cooldown: steady fire never drops it)
  behind: (100 * Math.PI) / 180, // a held aim this far from level is behind him: no hold pose (standing still, it turns him round: trackAim)
};
function aimPose(art) {
  const A = art.aim;
  const p = player;
  if (!A || !A.img || p.lookUp) return null;
  const phase = p.fireAnim > 0 ? attackPhase(p) : -1;
  const angle = p.aimAngle || 0;
  if (phase < 0 && (!(p.aimHoldT > 0) || (p.onGround && p.moving) || Math.abs(aimPitch(angle, p.facing)) > AIM_POSE.behind)) return null;
  const k = aimStep(art, angle, p.facing, A);
  if (k < 0) return null;
  const side = p.facing < 0 ? 0 : 1;
  return { sheet: IMG[A.img], row: A.rows[side] + k, fx: phase >= 0 ? phase : A.hold, tint: null, flip: !!A.flip && side === 0, fw: art.fw, fh: art.fh, aim: k };
}

// Which sheet / row / frame to draw: walking, or the attack pose while firing
// (fw/fh: the sheet's frame size; the hero is always drawn 80x120)
function heroFrame() {
  const landing = introFrame(); // the superhero landing poses
  if (landing) return landing;
  const p = player;
  const ch = CH();
  const art = heroArt(ch);
  if (art) {
    // The victory, special (Flame On, Time Dilation) and heavy-hit rows face
    // right: mirrored when facing left
    const flip = p.facing < 0;
    const R = reactionRows(art); // (Paine's; v3.5.3 Flyer's, v3.5.4 Sudo's too)
    if (R && game.state === "over" && game.won) {
      return { sheet: IMG[art.img], row: R.victoryRow, fx: Math.floor((game.overTime || 0) * R.fps) % R.frames, tint: null, flip, fw: art.fw, fh: art.fh };
    }
    const sp = specialPoseLeft(p, art);
    if (sp > 0) {
      const fx = Math.min(art.special.frames - 1, Math.floor((SPECIAL_POSE - sp) * art.special.fps));
      return { sheet: IMG[art.img], row: art.special.row, fx, tint: null, flip, fw: art.fw, fh: art.fh };
    }
    // (a Shock Stomp or Chrome's smash started inside the reaction plays out over it)
    if (R && p.hurtAnimT > 0 && !p.smash && !(art.stomp && (p.stomp || p.slamT > 0))) {
      const fx = Math.min(R.frames - 1, Math.floor((0.625 - p.hurtAnimT) * R.fps));
      return { sheet: IMG[art.img], row: R.hurtRow, fx, tint: null, flip, fw: art.fw, fh: art.fh };
    }
    const bow = p.char === "paine" && (p.draw || p.releaseT > 0);
    const sheet = IMG[art.img];
    // v3.4: Flyer's Shock Stomp has its own rows (rise, dive, SLAM, recover),
    // Chrome's swing its 4 phases (wind-up, overhead, SMASH, recover)
    const st = art.stomp;
    if (st && (p.stomp || p.slamT > 0) && sheetRows(sheet, art.fh) > Math.max(st.rows[0], st.rows[1])) {
      const fx = p.stomp ? (p.stomp.phase === "hop" ? 0 : 1) : p.slamT > STOMP.pose * 0.5 ? 2 : 3;
      return { sheet, row: st.rows[p.facing < 0 ? 0 : 1], fx, tint: null, fw: art.fw, fh: art.fh };
    }
    const looking = !bow && p.crouchShift <= 0 ? lookPose(art, sheet) : null; // v3.6 (Paine's bow on your aim)
    if (looking) return looking;
    const crouched = crouchFrame(art, sheet); // v3.5
    if (crouched) return crouched;
    const aimed = aimPose(art); // v3.5.6 (Sudo's blaster on his aim rows)
    if (aimed) return aimed;
    const hammer = p.char === "chrome" && (p.smash || p.smashT > 0);
    if (hammer && !p.lookUp) return { sheet, row: ch.sprite.attackRows[p.facing < 0 ? 0 : 1], fx: hammerFrame(), tint: null, fw: art.fw, fh: art.fh };
    if ((p.fireAnim > 0 || bow) && !p.lookUp && p.char !== "chrome") {
      const fx = bow ? bowFrame() : Math.min(3, Math.floor((1 - p.fireAnim / p.fireAnimMax) * 4));
      const side = p.facing < 0 ? 0 : 1;
      const k = bow ? aimStep(art, p.fireAngle || 0, p.facing) : -1;
      let row = k >= 0 ? art.aim.rows[side] + k : ch.sprite.attackRows[side];
      // Tetsu's twin katanas: rows per blade (main, off-hand, both on the
      // finisher) and a dash pose, when the sheet has them
      const sw = art.swing;
      if (sw && sheetRows(sheet, art.fh) >= sw.height) {
        if (p.dash) return { sheet, row: sw.rows[0][side], fx: sw.dash, tint: null, fw: art.fw, fh: art.fh };
        row = sw.rows[p.swing || 0][side];
      }
      return { sheet, row, fx, tint: null, fw: art.fw, fh: art.fh };
    }
    // the new sheets have their own idle and airborne frames (the run cycle is 0-3)
    let fx = p.frameX;
    if (p.lookUp) fx = 0;
    else if (!p.onGround) fx = art.air;
    else if (!p.moving) fx = art.idle;
    const running = !p.lookUp && p.onGround && p.moving; // (v3.6: drawHeroSprite bobs a run frame, art.run.bob)
    return { sheet, row: p.lookUp ? 3 : p.frameY, fx, tint: null, fw: art.fw, fh: art.fh, run: running };
  }
  let img = IMG[ch.sprite.img];
  let tint = null;
  let own = isReady(img);
  if (!own && ch.sprite.fallback && isReady(IMG[ch.sprite.fallback])) {
    img = IMG[ch.sprite.fallback]; // an older sheet with the same layout
    own = !!ch.sprite.fallbackSameLayout;
  } else if (!own) {
    img = IMG.player; // until a hero's own sheet loads
    tint = ch.sprite.tint || null;
  }
  let sheet = img;
  let row = p.lookUp ? 3 : p.frameY;
  let fx = p.lookUp ? 0 : p.frameX;
  const bowPose = p.char === "paine" && (p.draw || p.releaseT > 0);
  if ((p.fireAnim > 0 || bowPose) && !p.lookUp) {
    const atk = ch.sprite.attack ? IMG[ch.sprite.attack] : own ? img : null;
    if (isReady(atk)) {
      sheet = atk;
      row = ch.sprite.attackRows[p.facing < 0 ? 0 : 1];
      fx = bowPose ? bowFrame() : Math.min(3, Math.floor((1 - p.fireAnim / p.fireAnimMax) * 4));
    }
  }
  return { sheet, row, fx, tint, fw: 32, fh: 48 };
}

// How drawHeroSprite moves the sprite: an air tilt and a recoil kick
const heroTilt = (p) => (p.onGround ? 0 : clamp(p.vx / 4200, -0.12, 0.12));
// v3.6 The run cycle's pace and weight (art.run): its 4 frames' rate (10 fps
// when the art doesn't say), the body's rise and fall per frame (bob, px,
// + is down) and the frames a foot lands on (contacts: a puff of dust).
// Paine's run takes one stride in 4 frames where the others take two: at 10
// fps her feet slid (she glided over the ground), at 20 they keep pace.
const RUN_DEFAULT = { fps: 10 };
function runCycle(ch = CH()) {
  const art = heroArt(ch);
  return (art && art.run) || RUN_DEFAULT;
}
const heroRecoil = (p) => (p.fireAnim > 0 ? -Math.cos(p.fireAngle || 0) * 6 * (p.fireAnim / p.fireAnimMax) : 0);

// A point of the art ([dx, dy] from the feet, facing right; x mirrors with the
// facing) in the world, tilted, squashed and kicked like the drawn sprite
function heroPoint(a) {
  const p = player;
  const t = heroTilt(p);
  const x = p.facing * a[0] * p.sx;
  const y = a[1] * p.sy;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return { x: p.x + p.w / 2 + heroRecoil(p) + x * c - y * s, y: p.y + p.h + x * s + y * c };
}

// An effect anchor of the hero's current frame in the world, or null when the
// art (or that anchor) isn't there. "muzzle": Sudo's EMP Blaster, per attack
// frame (`frame` picks one, e.g. 0 = the firing frame; else the frame on show,
// or idleMuzzle out of an attack); "tip": Paine's nocked arrow; any other fx key.
function heroAnchor(name, frame) {
  const fx = heroFx();
  if (!fx) return null;
  const p = player;
  if (name === "tip") return bowTip(p.fireAngle || 0, p.draw ? bowFrame() : 1);
  if (name === "muzzle" && fx.muzzles) {
    const shown = heroFrame();
    if (shown.aim >= 0) return heroPoint(heroArt().aim.muzzles[shown.aim][frame !== undefined ? frame : shown.fx]); // v3.5.6: the aim row's
    const f = frame !== undefined ? frame : p.fireAnim > 0 ? Math.min(3, Math.floor((1 - p.fireAnim / p.fireAnimMax) * 4)) : -1;
    return heroPoint(f >= 0 ? fx.muzzles[f] : fx.idleMuzzle || fx.muzzle);
  }
  if (name === "keys") {
    const shown = heroFrame();
    if (shown.aim >= 0) return heroPoint(heroArt().aim.keys[shown.aim]);
  }
  return fx[name] ? heroPoint(fx[name]) : null;
}

// The effect anchors of the pose on show: the art's fx, with the crouch's
// own (art.crouch.fx: the muzzle, the hammer, the burners down low) over
// them while crouched on a sheet that has the crouch rows
const crouchFxs = new WeakMap();
function heroFx(art = heroArt()) {
  const fx = art && art.fx;
  const C = art && art.crouch;
  if (!fx || !C || !C.fx || !player.crouch || !crouchRows(art)) return fx || null;
  if (!crouchFxs.has(C)) crouchFxs.set(C, { ...fx, ...C.fx });
  return crouchFxs.get(C);
}

// The tip of Paine's nocked arrow at the aim row for `angle`: full draw
// (frame 1, where the arrow leaves from) or mid-draw (frame 0). Null without aim art.
// Crouched: the crouch row's arrow (art.crouch.tip / draw, or per crouch aim row).
function bowTip(angle, frame = 1) {
  const art = player.char === "paine" ? heroArt() : null;
  const C = art && player.crouch && crouchRows(art) ? art.crouch : null;
  if (C && C.tip) {
    const k = C.aim ? aimStep(art, angle, player.facing, C.aim) : -1;
    const set = k >= 0 ? C.aim : C;
    const at = frame === 0 ? set.draw || set.tip : set.tip;
    return heroPoint(k >= 0 ? at[k] : at);
  }
  const k = aimStep(art, angle, player.facing);
  return k < 0 ? null : heroPoint((frame === 0 ? art.aim.draw : art.aim.tip)[k]);
}

// v3.5.1 Rim light: a faint outline in the IC's colour (TUNING.heroRim), so
// the hero reads against the neon city and apart from the look-alike
// enemies. Solo only: co-op draws its P1 / P2 outlines instead. Its tinted
// frames have their own cache (core.js RIM_TINTS).
function heroRim(cx, bottom, time) {
  const R = TUNING.heroRim;
  if (!R || !(R.alpha > 0) || coop.players.length > 1) return;
  const a = ctx.globalAlpha;
  ctx.globalAlpha = a * R.alpha;
  const color = CH().color;
  for (const [dx, dy] of [[-R.px, 0], [R.px, 0], [0, -R.px], [0, R.px]]) drawHeroSprite(cx + dx, bottom + dy, time, color, RIM_TINTS);
  ctx.globalAlpha = a;
}

// The hero sprite with squash & stretch, an air tilt, idle breathing and recoil
function drawHeroSprite(cx, bottom, time, tintOverride, tintStore) {
  const p = player;
  const f = heroFrame();
  const idle = p.onGround && !p.moving && p.fireAnim <= 0;
  const breathe = idle ? 1 + 0.025 * Math.sin(time * 3 + (p.char === "sudo" ? 1 : 0)) : 1;
  const tilt = heroTilt(p);
  const recoil = heroRecoil(p);
  const bob = f.run ? (runCycle().bob || [])[f.fx] || 0 : 0; // v3.6 (art.run)
  ctx.save();
  ctx.translate(cx + recoil, bottom + bob);
  ctx.rotate(tilt);
  ctx.scale(p.sx, p.sy * breathe);
  const fw = f.fw || 32;
  const fh = f.fh || 48;
  const d = heroDrawSize(fw, fh); // (v3.4: a frame wider than 80 stays centred on the feet)
  const ok = drawFrame(f.sheet, f.fx * fw, f.row * fh, fw, fh, -d.w / 2, 5 - d.h, d.w, d.h, tintOverride || f.tint, f.flip, tintStore);
  ctx.restore();
  return ok;
}

// Muzzle flashes, Sudo's hologram keyboard, Paine's idle hand flame
function drawAttackFx(cx, time) {
  const p = player;
  const hand = { x: cx + Math.cos(p.fireAngle || 0) * 40, y: p.y + p.h / 2 - 10 + Math.sin(p.fireAngle || 0) * 40 };
  const fresh = p.fireAnim > p.fireAnimMax - 0.09;
  // The v3.2 art says where its arrow tip, dish, laptop and blade are
  // (offsets from the feet, facing right); the old sheets keep the old spots
  const art = heroFx() || {}; // (crouched: the crouch pose's anchors)
  const spot = (a, x, y) => (a ? { x: cx + p.facing * a[0], y: p.y + p.h + a[1] } : { x, y });
  if (p.char === "paine") {
    // (the aim art: the tip of the arrow as drawn at this angle and frame)
    const tip = bowTip(p.fireAngle || 0, p.draw ? bowFrame() : 1) || spot(art.bow, hand.x, hand.y);
    if (p.draw) {
      // the drawn arrow's tip glows brighter as the string comes back
      const k = Math.min(1, p.draw.t / stats.bow.draw);
      glow(tip.x, tip.y, 16 + 26 * k, `rgba(255,60,90,${0.4 + 0.5 * k})`);
    } else if (p.releaseT > 0.1) {
      glow(tip.x, tip.y, 34, "rgba(255,200,210,0.8)");
    }
  } else if (p.char === "sudo") {
    if (p.fireAnim > 0) {
      // a little holographic readout over the blaster's status screen (the
      // older sheets: a keyboard over the laptop on his arm); v3.5.6: on the
      // aim rows, the spots of the row on show
      const shown = heroFrame();
      const A = shown.aim >= 0 ? heroArt().aim : null;
      const keys = A ? heroPoint(A.keys[shown.aim]) : spot(art.keys, cx + p.facing * 34, p.y + 58);
      const kw = art.muzzles ? 18 : 36;
      const kx = keys.x;
      const ky = keys.y - (art.muzzles ? 9 : 0);
      ctx.fillStyle = "rgba(90,255,122,0.25)";
      ctx.fillRect(kx - kw / 2, ky - 6, kw, 12);
      ctx.strokeStyle = "rgba(90,255,122,0.8)";
      ctx.lineWidth = 2;
      ctx.strokeRect(kx - kw / 2, ky - 6, kw, 12);
      const dish = A ? heroPoint(A.muzzles[shown.aim][0]) : spot(art.muzzle, hand.x, hand.y);
      if (fresh) glow(dish.x, dish.y, 40, "rgba(90,255,122,0.9)");
    } else if (p.onGround && !p.moving && Math.sin(time * 0.7) > 0.92) {
      const shown = heroFrame();
      const A = shown.aim >= 0 ? heroArt().aim : null; // (v3.5.6: holding his aim, the firing stance's lens)
      const lens = A && A.glint ? heroPoint(A.glint) : spot(art.glint, cx + p.facing * 20, p.y + 30);
      glow(lens.x, lens.y, 10, "rgba(25,245,255,0.9)"); // glasses glint
    }
  } else if (p.char === "tetsu" && p.onGround && !p.moving && p.fireAnim <= 0 && Math.sin(time * 0.9) > 0.95) {
    const hilt = spot(art.gleam, cx - p.facing * 10, p.y + 20);
    glow(hilt.x, hilt.y, 14, "rgba(160,250,255,0.9)"); // the blade gleams
  }
}

function drawPlayerProjectiles() {
  const blue = smallOr("blueFlame");
  ctx.imageSmoothingEnabled = true;
  const flame = smallOr("fire");
  playerShots.forEach((s) => {
    // Shots parried with the katana keep their look
    if (s.kind === "packet") return drawPacket2(s); // a parried Lobber packet (enemies2.js)
    if (s.kind === "laser") {
      glow(s.x, s.y, 40, "rgba(255,47,109,0.6)");
      drawCell("projectiles", 2, 16, s.x, s.y, 44, 44, s.angle);
      return;
    }
    if (s.kind === "fireball") {
      glow(s.x, s.y, 60, "rgba(255,90,20,0.6)");
      if (flame) {
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.angle - Math.PI / 2);
        ctx.drawImage(flame, -29, -54, 58, 80);
        ctx.restore();
      }
      return;
    }
    if (s.kind === "arrow") {
      glow(s.x, s.y, s.piercing ? 40 : 26, s.piercing ? "rgba(255,255,255,0.8)" : "rgba(255,60,90,0.6)");
      if (!drawCell("fx2", s.piercing ? 1 : 0, 32, s.x, s.y, 64, 64, s.angle)) {
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.angle);
        ctx.fillStyle = "#f4f4ff";
        ctx.fillRect(-26, -2, 40, 4);
        ctx.fillStyle = s.piercing ? "#ffffff" : "#ff3b5c";
        ctx.fillRect(12, -4, 10, 8);
        ctx.restore();
      }
      return;
    }
    if (s.kind === "em") return drawEmPellet(s); // an EMP Blaster pellet (kits.js)
    if (s.kind === "dart") {
      // v3.4: a Hornet Drone's round, an amber tracer (white when it ricochets;
      // v3.6 red from Flyer's nose gun, flyer.js)
      glow(s.x, s.y, 20, s.bounced ? "rgba(255,255,255,0.7)" : s.nose ? "rgba(255,90,60,0.7)" : "rgba(255,176,46,0.7)");
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";
      ctx.strokeStyle = s.bounced ? "#ffffff" : s.nose ? "#ffb39a" : "#ffd27a";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(s.x - Math.cos(s.angle) * 22, s.y - Math.sin(s.angle) * 22);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
      ctx.restore();
      return;
    }
    // Enemy shots parried back (Monoblade / katana) keep the look they came in with
    if (s.kind === "shuriken") {
      if (s.spin === undefined) s.spin = 0; // (the parry copies no spin)
      drawShuriken(s); // null.js
      return;
    }
    if (s.kind === "meteor") {
      glow(s.x, s.y, 70, "rgba(255,90,20,0.6)");
      if (flame) {
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.angle - Math.PI / 2);
        ctx.drawImage(flame, -36, -66, 72, 100);
        ctx.restore();
      }
      return;
    }
    if (s.kind === "ring") {
      glow(s.x, s.y, 34, "rgba(25,245,255,0.75)");
      ctx.fillStyle = "#e9ffff";
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r * 0.6, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    glow(s.x, s.y, 55 * (s.r / 22), "rgba(40,160,255,0.5)");
    if (!blue) return;
    const k = s.r / 22;
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle);
    ctx.drawImage(blue, -76 * 0.66 * k, -68 * 0.46 * k, 76 * k, 68 * k);
    ctx.restore();
  });
  missiles.forEach((m) => {
    glow(m.x, m.y, 30, "rgba(25,245,255,0.5)");
    if (!drawCell("projectiles", 1, 16, m.x, m.y, 44, 44, Math.atan2(m.vy, m.vx))) {
      ctx.fillStyle = "#19f5ff";
      ctx.fillRect(m.x - 8, m.y - 4, 16, 8);
    }
  });
}
