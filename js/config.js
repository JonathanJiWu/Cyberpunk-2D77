"use strict";
// =============================================================================
// Game data: sizes, balance numbers, enemies, upgrades, power-ups and the map.
// Tweak the numbers here to change how the game plays.
// =============================================================================

// The camera always shows a 1920x1080 "logical" view; the canvas scales it to
// fit the device. The world itself is wider and scrolls horizontally.
const W = 1920;
const H = 1080;
const WORLD_W = 6400;
const GROUND_Y = 990; // top surface of the street
const WORLD_TOP = -1200; // the city goes this high above the screen; the camera follows

const TUNING = {
  player: {
    maxHp: 100,
    accel: 5200, // how quickly you reach full speed
    gravity: 2700,
    maxFall: 1500,
    maxJumps: 2,
    coyoteTime: 0.1, // you can still jump this long after walking off a ledge
    jumpBuffer: 0.12, // a jump pressed this long before landing still counts
    flickHold: 0.22, // v3.5.2: a touch stick's flick counts as held this long (letting go after cuts the jump short, as with the keys)
    hurtInvuln: 1.0,
    knockback: 520,
  },
  // Each IC's resource (HEAT, FOCUS or RAM) powers their special. It does NOT
  // refill on its own: you earn it by dealing damage and by taking damage.
  heat: { max: 100, start: 30, perDamageDealt: 0.1, perDamageTaken: 1.2, perKill: 0.6 },
  zap: { speed: 1300, radius: 22, life: 1.1, spread: 0.17, aimAssist: 0.4 },
  pickupRadius: 150,
  spawn: {
    startRate: 0.75, // enemies per second at the start
    ratePerSecond: 0.012, // how much faster spawning gets every second
    maxRate: 3.5,
    maxAlive: 40,
    hpGrowth: 1 / 100, // enemy HP multiplier grows by this much per second
  },
  // v3.5.1 Hit-stop (main.js hitStop): the game holds still this many
  // seconds (real time) on a heavy impact. Hits under minHurt damage don't
  // stop it; after a stop, another can't start for `gap` s.
  hitStop: { hurt: 0.06, bigHurt: 0.09, minHurt: 4, bigHurtAt: 20, elite: 0.045, boss: 0.14, smash: 0.04, finisher: 0.035, slam: 0.05, gap: 0.3 },
  // v3.5.1 The hero's rim light (player.js heroRim): an outline `px` wide in
  // the IC's colour at this alpha (0 turns it off)
  heroRim: { alpha: 0.32, px: 2 },
  boss: {
    at: 150, // seconds into the run when the Overseer shows up (boss HP is in database.js)
    overseerDelay: 35, // NULL arrives this long after the Overseer falls...
    nullDelay: 35, // ...and the final boss (the GOAT) this long after NULL
  },
};

// Enemies, bosses and the playable characters live in js/database.js.

// --------------------------------------------------------------- Weapons -----
// v3.4: every IC has two WEAPONS, a PRIMARY and a SPECIAL. Their name, icon,
// text and max level always come from CHARACTERS in js/database.js
// (upgradeInfo in upgrades.js); these two entries only name the slots. The
// team's levels live in upg.zap and upg.flame (both start at 1) and the kits
// read them with lv("zap") / lv("flame"). Weapons are not skills: they never
// show up on a level-up card or the loadout wall. They level up only on the
// WEAPON UPGRADE screen, after the Overseer and NULL go down, and from the
// rare WEAPON CRATE (upgrades.js, pickups.js).
const WEAPONS = [
  { id: "zap", slot: "PRIMARY", name: "Primary Weapon", icon: 0, max: 8, desc: [] },
  { id: "flame", slot: "SPECIAL", name: "Special Weapon", icon: 1, max: 6, desc: [] },
];
const WEAPON_UP = {
  boss: 2, // a boss's screen: PRIMARY +2 / SPECIAL +2 / BOTH +1
  both: 1,
  crate: 1, // a crate's: PRIMARY +1 / SPECIAL +1
  bossDelay: 1.6, // seconds after the kill (its slow-mo and banner play first)
  cacheHeal: 0.4, // a weapon that's maxed is swapped for a SUPPLY CACHE: heal 40% of max HP...
  cacheXp: 0.5, // ...and an XP chip worth half of the current level
};
// The WEAPON CRATE: a rare drop (pickups.js). The chance is per kill (an
// elite's or a breakable crate's is higher); the pity timer makes sure one
// turns up every so often. Tuned with the balance bot: 3-5 in a winning run.
const WEAPON_CRATE = {
  chance: 0.004,
  eliteChance: 0.05,
  crateChance: 0.08,
  firstAfter: 45, // seconds into the run before the first can drop
  minGap: 50, // seconds between two drops
  pity: 110, // this long without one: the next kill drops it
  life: 60, // seconds it waits on the floor (it blinks for the last 8)
};

// ----------------------------------------------------------------- Perks -----
// v3.6: the level-up upgrades are PERKS on screen (the code still calls them
// skills, and this list UPGRADES). Vampire Survivors style: every level-up
// you pick 1 of 3 random perks. desc[n] describes what level n+1 gives.
// `attack`: a perk that hits things on its own (the rest are passive stat
// boosts; v3.6: none left, see PARKED_PERKS). v3.4: the IC weapons (above)
// and Shock Stomp (now Flyer's special weapon) left this list.
const UPGRADES = [
  { id: "heart", name: "Cyber Heart", icon: 6, max: 5, desc: ["Max HP +20 and heal 20."] },
  { id: "legs", name: "Servo Legs", icon: 7, max: 5, desc: ["Move 8% faster and jump a bit higher."] },
  { id: "magnet", name: "Magnet Coil", icon: 8, max: 5, desc: ["Pick up XP from 40% further away."] },
  { id: "armor", name: "Nano Armor", icon: 9, max: 5, desc: ["Take 8% less damage."] },
  { id: "sink", name: "Heat Sink", icon: 10, max: 5, desc: ["Earn 25% more {resource}; your special costs less."] },
  { id: "clock", name: "Overclock", icon: 11, max: 5, desc: ["Your primary weapon recharges 7% faster."] },
];

// v3.6: the three attack perks left the pool. Each comes back later as one
// IC's own upgrade path (`for`): Orbit Shards the Ronin's (tetsu), Seeker
// Missiles Flyer's (her drones), Chain Lightning Hackerman's (sudo). Until
// then they're parked here: nothing offers them (level-ups, the loadout, the
// respec, the DATABASE), so they stay at level 0, where their mechanics in
// player.js (stats.orbit / missile / chain) do nothing. Their cards' art and
// guide (database.js HARDWARE, CARD_ART, SKILL_GUIDE) and THE LEGEND's lines
// (narrator.js legend.skill.*) are kept for then.
const PARKED_PERKS = [
  {
    id: "orbit",
    for: "tetsu",
    name: "Orbit Shards",
    icon: 2,
    max: 6,
    attack: true,
    desc: [
      "A neon shard circles you, slicing enemies.",
      "+1 shard.",
      "+50% shard damage.",
      "+1 shard.",
      "+33% damage and a wider orbit.",
      "+1 shard and a faster spin.",
    ],
  },
  {
    id: "missile",
    for: "flyer",
    name: "Seeker Missiles",
    icon: 3,
    max: 6,
    attack: true,
    desc: [
      "Auto-fires a homing missile at the nearest enemy.",
      "Faster reload, +2 damage.",
      "+1 missile per volley.",
      "Faster reload, +4 damage.",
      "+1 missile per volley, faster reload.",
      "Much faster reload, +6 damage.",
    ],
  },
  {
    id: "chain",
    for: "sudo",
    name: "Chain Lightning",
    icon: 5,
    max: 6,
    attack: true,
    desc: [
      "Lightning arcs between nearby enemies.",
      "+1 jump, recharges faster.",
      "+3 damage, recharges faster.",
      "+1 jump, recharges faster.",
      "+1 jump, +3 damage.",
      "+1 jump, +3 damage, recharges faster.",
    ],
  },
];

// The perks that left the pool (v3.4: the weapons and Shock Stomp; v3.6: the
// parked attack perks): a saved loadout holding one keeps its other pick and
// fills the gap from the default (upgrades.js validLoadout)
const RETIRED_SKILLS = ["zap", "flame", "stomp", ...PARKED_PERKS.map((u) => u.id)];

// XP needed to go from level n to n+1: 12, 24, 38, 52, 68, 84, 102, 120...
// each level asks for a bit more than the one before (+12, +14, +14, +16...).
// v3.3: about half as many level-ups as v3.2's 4 + 3n (13 or so in a winning
// run, the first after ~20 s, then a little further apart each time). A
// card installed two levels of a perk until v3.6, one now (upgrades.js
// CARD_STEP): the perks climb half as fast.
const xpForLevel = (n) => 12 + 12 * (n - 1) + Math.floor((n - 1) ** 2 / 2);

// ------------------------------------------------------------- Power-ups -----
// icon = cell in img/pickups.png
const POWERUPS = {
  heal: { name: "+30 HP", icon: 2, weight: 26, color: "#ff2f6d" },
  heat: { name: "+50 HEAT", icon: 3, weight: 24, color: "#ff9b21" },
  overdrive: { name: "OVERDRIVE", icon: 4, weight: 16, duration: 8, color: "#ffe14d" },
  shield: { name: "SHIELD", icon: 5, weight: 12, duration: 6, color: "#19f5ff" },
  magnet: { name: "MAGNET", icon: 6, weight: 12, color: "#ff5a5a" },
  emp: { name: "EMP BLAST", icon: 7, weight: 10, color: "#b06cff" },
};
const POWERUP_DROP_CHANCE = 0.05;
const LEVEL_UP_HEAL = 0.2; // every level-up heals 20% of your max HP (upgrades.js levelUpHeal)

// ------------------------------------------------------------------- Map -----
// One-way platforms: you can jump up through them and drop down with
// Down + Jump. Moving platforms swing by (ax, ay) pixels with the given period.
// Widths are multiples of 64 (the platform tile is 32px drawn at 2x).
const LEVEL = {
  platforms: [
    // Zone 1: the street
    { x: 380, y: 800, w: 256 },
    { x: 760, y: 640, w: 320 },
    { x: 1220, y: 800, w: 256 },
    // Zone 2: stairs up
    { x: 1700, y: 820, w: 256 },
    { x: 2000, y: 660, w: 256 },
    { x: 2300, y: 500, w: 320 },
    { x: 2700, y: 660, w: 192, ax: 220, period: 5 },
    { x: 3080, y: 800, w: 256 },
    // Zone 3: the towers
    { x: 3330, y: 690, w: 320 },
    { x: 3720, y: 840, w: 256 },
    { x: 3720, y: 540, w: 256 },
    { x: 4120, y: 690, w: 320 },
    { x: 4500, y: 560, w: 192, ay: 150, period: 4 },
    // Zone 4: the arena
    { x: 4900, y: 800, w: 384 },
    { x: 5320, y: 470, w: 256, ax: 260, period: 6 },
    { x: 5450, y: 640, w: 384 },
    { x: 5980, y: 800, w: 320 },
    // Up into the skyline (new entries go at the end so the indices above stay
    // put). "roof" platforms are rooftops: a building is drawn underneath.
    { x: 520, y: 470, w: 256 },
    { x: 900, y: 320, w: 320, roof: true },
    { x: 560, y: 150, w: 192 },
    { x: 850, y: -20, w: 256 },
    { x: 1250, y: -180, w: 320, roof: true },
    { x: 2050, y: 330, w: 256 },
    { x: 2400, y: 170, w: 320, roof: true },
    { x: 2850, y: 20, w: 256 },
    { x: 2500, y: -160, w: 256, ax: 200, period: 6 },
    { x: 3950, y: 380, w: 256 },
    { x: 4250, y: 220, w: 320, roof: true },
    { x: 3900, y: 60, w: 256 },
    { x: 4300, y: -110, w: 256 },
    { x: 3850, y: -280, w: 320, roof: true },
    { x: 5750, y: 320, w: 256 },
    { x: 6050, y: 160, w: 256, roof: true },
    { x: 5650, y: 0, w: 256 },
    { x: 5200, y: -170, w: 320, roof: true },
    // v3.3: the high road. Lifts at both ends of the city, catwalks between
    // the towers, fire escapes and the Verity Spire up to the summit.
    // "look" is only how it is drawn (js/city.js): lift, catwalk, fire
    // (escape landing), balcony, sign (the top of a sign box). A lift is a
    // moving platform like any other (ay / period).
    { x: 24, y: 275, w: 128, ay: 605, period: 9, look: "lift" }, // 35: west lift, street to the high road
    { x: 216, y: -390, w: 640, look: "catwalk" },
    { x: 960, y: -390, w: 576, look: "catwalk" },
    { x: 1600, y: -300, w: 128, look: "fire" },
    { x: 1664, y: -480, w: 256, roof: true },
    { x: 1984, y: -440, w: 640, look: "catwalk" }, // 40
    { x: 2752, y: -440, w: 448, look: "catwalk" },
    { x: 3264, y: -440, w: 448, look: "catwalk" },
    { x: 3776, y: -420, w: 192, look: "balcony" }, // the Verity Spire
    { x: 4064, y: -570, w: 192, look: "balcony" },
    { x: 3872, y: -720, w: 256, roof: true, look: "summit" }, // 45: the summit
    { x: 4320, y: -480, w: 384, look: "catwalk" },
    { x: 4736, y: 230, w: 128, ay: 640, period: 9, look: "lift" }, // east lift
    { x: 4928, y: -480, w: 448, look: "catwalk" },
    { x: 5440, y: -330, w: 128, look: "fire" },
    { x: 5824, y: -330, w: 256, look: "sign" }, // 50
    { x: 6080, y: -170, w: 192, look: "sign" },
  ],
  // Updraft vents: jump while standing on one for a big boost (on: the
  // platform it sits on, -1 = the street). Enemies use them too (nav.js).
  vents: [
    { x: 2304, w: 96, on: -1, power: 2140 }, // the plaza: street to the Goldhorn roof
    { x: 2608, w: 96, on: 23, power: 1880 }, // the Goldhorn roof to the high road
    { x: 4304, w: 96, on: 27, power: 1700 }, // up to the Spire's terrace
  ],
  // Breakable crates drop power-ups or XP; they come back after a while.
  crates: [
    { x: 640, onGround: true },
    { x: 1300, platform: 2 },
    { x: 2420, platform: 5 },
    { x: 3400, platform: 8 },
    { x: 3780, platform: 9 },
    { x: 4600, onGround: true },
    { x: 5560, platform: 15 },
    { x: 6150, onGround: true },
    { x: 1360, platform: 21 },
    { x: 2500, platform: 23 },
    { x: 3960, platform: 30 },
    { x: 5320, platform: 34 },
    // the high road
    { x: 520, platform: 36 },
    { x: 1760, platform: 39 },
    { x: 2950, platform: 41 },
    { x: 3960, platform: 45 },
    { x: 5150, platform: 48 },
    { x: 5950, platform: 50 },
  ],
  crateRespawn: 45,
  // Neon signs along the street (pure decoration)
  signs: [
    { x: 520, text: "2D77", color: "#ff2fd6" },
    { x: 1000, text: "RIPPERDOC", color: "#5aff7a" },
    { x: 1640, text: "NOODLES", color: "#19f5ff" },
    { x: 2700, text: "GOLDHORN", color: "#ffe14d" },
    { x: 4250, text: "VERITY NEWS", color: "#ff9b21" },
    { x: 5150, text: "WAKE UP, SAMURAI", color: "#ff2457" }, // (the owner's homage easter egg: keep it)
    { x: 6250, text: "TO THE MOON", color: "#19f5ff" },
  ],
};

// --------------------------------------------------------- Easter eggs -----
// Little homages to cyberpunk classics. Found secrets are remembered between
// runs and listed in the menu (with a hint for the ones you haven't found).
const SECRETS = [
  {
    id: "tears",
    name: "Tears in Rain",
    icon: 5,
    desc: "You stood still in the acid rain and let the moment pass. +25 HP.",
    hint: "When the acid rain falls, stop and take it all in.",
  },
  {
    id: "interlinked",
    name: "Interlinked",
    icon: 6,
    desc: "You looked up at the giant hologram. She noticed. +XP.",
    hint: "A giant hologram towers over the street. Stand still under her and look up.",
  },
  {
    id: "mantis",
    name: "Mantis Blades",
    icon: 0,
    desc: "Installed at the ripperdoc: arm blades slash anything that gets close.",
    hint: "Every Individual Contributor needs a good ripperdoc.",
  },
  {
    id: "katana",
    name: "Katana",
    icon: 1,
    desc: "Deflects enemy shots straight back at them.",
    hint: "Something sharp rides the moving platform above the arena.",
  },
  {
    id: "sandevistan",
    name: "Sandevistan",
    icon: 2,
    desc: "When you're badly hurt, time slows down around you.",
    hint: "Rack up a very familiar number of kills in one run.",
  },
  {
    id: "ghost",
    name: "Ghost in the Shell",
    icon: 3,
    desc: "You dove off a rooftop and vanished with thermoptic camo.",
    hint: "Dive from the highest rooftops all the way down to the street.",
  },
  {
    id: "jackin",
    name: "Jack In",
    icon: 4,
    desc: "You breached a data terminal.",
    hint: "Data terminals stand along the street. Jack in.",
  },
  {
    id: "moon",
    name: "To the Moon",
    icon: 7,
    desc: "You made it to the end of the street.",
    hint: "Follow the street as far east as it goes.",
  },
];

const EASTER = {
  ripperdoc: { x: 1000 },
  hologram: { x: 3460 },
  terminals: [2150, 4380, 5820],
  roofTerminals: [{ platform: 45, offset: 196 }], // v3.3: one more on the Verity Spire's summit
  katana: { platform: 14, offset: 96 }, // the high moving platform in the arena
  rain: { firstAt: 25, duration: 26, gap: [45, 75] },
  sandevistanKills: 77,
  diveHeight: 440, // dive off a rooftop at least this high onto the street for thermoptic camo (v3.6: from the rooftop, not a jump's top)
};
