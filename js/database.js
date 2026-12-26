"use strict";
// =============================================================================
// THE DATABASE: every playable character, enemy and boss, with their stats,
// abilities, personality and lore. The game reads its numbers from here, and
// the in-game DATABASE screen shows the same entries (enemies unlock as you
// meet them).
// =============================================================================

// ---------------------------------------------------------- Characters ------
// hp / armor (fraction of damage blocked) / speed / jump are base stats.
// resource: the meter the special spends. Like heat, it never refills on its
// own: you earn it by dealing and taking damage.
// primary / special: the two signature abilities (their upgrade text too).
const CHARACTERS = {
  paine: {
    name: "PAINE",
    // The owner's painted art (art/characters/paine, imported by
    // tools/art_import.cjs). The bust is an opaque painting with its city:
    // the select stage fills its frame with it (bustOpaque); the old cut-out
    // is the fallback.
    bust: "img/paine/paine-bust.webp",
    bustFallback: "img/bust-paine.png",
    bustOpaque: true,
    bustFace: [0.435, 0.089, 0.268], // its face: left, top, size (fractions of its width / height / width)
    faces: "img/paine/paine-portraits.png", // HUD: default, attack, special, hurt, victory (64x64; render.js faceIndex)
    victory: "img/paine/paine-victory.webp", // the win panel (448x600; main.js)
    // 112x144 frames drawn 1:1 (centred on the feet, soles 5 px above the
    // bottom: wide enough for the drawn bow), idle/air in cols 4/5.
    // aim: the bow follows the shot. Rows rows[0].. (facing left) and rows[1]..
    // (facing right) hold n angles, `step` degrees apart from `from` (-90 = straight
    // up, +90 = straight down, measured toward the facing), cols 0-4 = draw, full
    // draw, release, recover, pierce flash. The art has 3 aims (up, level, down),
    // so the steep rows repeat the diagonals. `tip` / `draw`: the drawn arrow's
    // tip at full / mid draw per angle (the arrow leaves from `tip`), measured by
    // the importer from the frames as drawn (the spec's "code" section).
    art: {
      img: "paine3", fw: 112, fh: 144, idle: 4, air: 5, fx: { bow: [43.7, -79.5] },
      // v3.6 Her run (cols 0-3) is one stride: the foot lands (0), takes her
      // weight (1, 2), pushes off (3). At the others' 10 fps she took half
      // their steps and her feet slid; at 20 she keeps pace, dipping as the
      // foot takes her weight and rising off it (player.js runCycle)
      run: { fps: 20, bob: [1, 2, 0, -2], contacts: [0] },
      aim: {
        rows: [6, 15], n: 9, from: -90, step: 22.5,
        tip: [[32.2, -101.5], [32.2, -101.5], [32.2, -101.5], [32.2, -101.5], [43.7, -79.5], [43.2, -23], [43.2, -23], [43.2, -23], [43.2, -23]],
        draw: [[26.8, -100.6], [26.8, -100.6], [26.8, -100.6], [26.8, -100.6], [39.2, -75], [36.7, -35.6], [36.7, -35.6], [36.7, -35.6], [36.7, -35.6]],
      },
      special: { row: 24, frames: 5, fps: 15 },
      reactions: { hurtRow: 25, victoryRow: 26, frames: 5, fps: 8 },
      // v3.5 crouch rows (left, right): enter, idle, then draw, full draw,
      // release, recover. For now all her low stance from the movement
      // sheet (the bow held flat), the enter its squat: art/characters/paine.
      // v3.6: drawn flat, the bow pointed at the floor whatever she aimed at;
      // her crouch shot plays on its own aim rows (aim: up, level, down, like
      // art.aim; rows: left, right), her standing aims on the enter's squat
      // (tools/paine_crouch_aim.py builds them from her own frames; it
      // prints tip / draw). The level arrow flies 57.5 px up: under a Glitch
      // Crawler's top (48) plus the arrow's reach (12).
      crouch: {
        rows: [27, 28], enter: 0, idle: 1, attack: 2, tip: [26, -45.9],
        aim: {
          img: "paine3CrouchAim", rows: [0, 3], n: 3, from: -22.5, step: 22.5, attack: 0,
          tip: [[32.2, -79.5], [43.7, -57.5], [43.2, -23]],
          draw: [[26.8, -78.6], [39.2, -53], [36.7, -35.6]],
        },
      },
    },
    // (no title: she's just PAINE. The UI shows a title only when an IC has one.)
    color: "#ff2457",
    portrait: 0,
    sprite: { img: "widow", fallback: "player", attackRows: [4, 5] },
    hp: 110,
    armor: 0.25,
    speed: 480,
    jump: 1200,
    resource: { name: "HEAT", color: "#ff9b21", gain: 0.9 },
    primary: {
      id: "zap",
      name: "Cyber Bow",
      icon: { sheet: "fx2", cell: 0 },
      max: 8,
      desc: [
        "Draw and release one heavy arrow: knockback, a high chance to pierce, flyers shot out of the sky.",
        "+5 arrow damage.",
        "Arrows fly 25% faster.",
        "Draw 20% faster; +10% pierce chance.",
        "+6 damage; bosses bleed harder.",
        "Bosses bleed 50% longer.",
        "40% more knockback; draw faster.",
        "+8 damage; draw faster.",
      ],
      guide: { role: "OFFENSE", what: "Draw, then loose an arrow", edge: "Big hits, downs flyers", mechanic: "Ledge falls hurt them", note: "One arrow per draw" },
    },
    special: {
      id: "flame",
      label: "FLAME ON",
      hold: false,
      name: "Flame On",
      icon: { sheet: "fx2", cell: 6 },
      max: 6,
      desc: [
        "Release a ring of heat from your suit: burns, shoves enemies away, melts bullets. Uses heat.",
        "Bigger, hotter wave.",
        "Bigger, hotter wave; costs less heat.",
        "Bigger, hotter wave; leaves enemies burning.",
        "Bigger, hotter wave.",
        "A second wave follows the first.",
      ],
      guide: { role: "DEFENSE", what: "Heat wave from her suit", edge: "Clears space, melts shots", mechanic: "Shoves foes off ledges", note: "Costs heat: earn it" },
    },
    passive: "Precision: arrows knock enemies back, shoot flyers out of the sky (they take fall damage) and make bosses bleed. Pierce chance: 15% + 4% per level, plus the Cyber Bow's bonus (max 90%).",
    quotes: {
      start: ["Eyes up. Bow ready.", "Cyber City, I'm home.", "One arrow. One problem solved.", "Deploying to prod. On a Friday.", "Time to leak something.", "Red lights on. Let's work."],
      levelUp: ["Upgraded.", "Sharper arrows.", "Hot reload!", "Patch applied.", "Bow's tuned."],
      special: ["Flame on!", "Too hot for you?", "Back off."],
      lowHp: ["Not now...", "Still standing."],
      boss: ["The city's AI? Fine.", "Big eye. Bigger target."],
      bossNull: ["Only the real one casts a shadow.", "No name, no payroll. Still a target."],
      boss2: ["Big goat. Bigger arrow.", "Here we go. Final boss."],
      respawn: ["Back from backup.", "Round two."],
      kills: ["That's {n}.", "{n} down.", "{n} bugs squashed."],
      win: "Lamb chops for dinna!",
      lose: "Note to self: aim better...",
      loseTo: { goat: "The goat got my soul..." },
    },
    lore: "Paine stole secrets for Goldhorn until she read one. Now she leaks them: black techwear traced in red neon, an illegal pyro-implant under the coat, and a compound bow that swings to follow her aim and has never missed a deadline. She shoots first and files the bug report later.",
  },
  tetsu: {
    name: "TETSU",
    bust: "img/bust-tetsu.png", // 576x720 select-screen bust (tools/art_portraits.cjs)
    bustFace: [0.295, 0.15, 0.463], // its face (see paine)
    // v3.3 (tools/art_ics.py): twin katanas. swing.rows[k] = [facing left, facing
    // right] rows of the k-th blade's swing (0 main, 1 off-hand, 2 both: the
    // finisher), cols 0-3 = wind-up, cut, follow-through, recover; the Iaido Dash
    // pose is col `dash` of the main rows; `height`: rows the sheet must have
    art: {
      img: "tetsu3", fw: 80, fh: 120, idle: 4, air: 5, fx: { gleam: [26.6, -39.6] },
      swing: { rows: [[4, 5], [6, 7], [8, 9]], dash: 4, height: 10 },
    },
    title: "Neon Ronin", // (v3.4: "Chrome Ronin" until CHROME joined)
    color: "#4da6ff",
    portrait: 1,
    sprite: { img: "tetsu", fallback: "player", attackRows: [4, 5], tint: "rgba(60,140,255,0.35)" },
    hp: 150,
    armor: 0.45,
    speed: 430,
    jump: 1000,
    resource: { name: "FOCUS", color: "#ffd84d", gain: 0.75 },
    primary: {
      id: "zap",
      name: "Twin Monoblades",
      icon: { sheet: "secrets", cell: 1 },
      max: 8,
      desc: [
        "Two long katanas with glowing blades: slash everything in front of you. Every third swing is a spinning finisher. Swings knock enemy shots away.",
        "+3 slash damage.",
        "Longer reach.",
        "Swing 20% faster.",
        "Parried shots fly back at enemies.",
        "+4 slash damage.",
        "Every second swing is a finisher.",
        "Huge reach and +5 damage.",
      ],
      guide: { role: "OFFENSE", what: "Twin-blade 3-hit combo", edge: "Wide arcs, parries shots", mechanic: "3rd hit breaks shields", note: "Melee: weaker on bosses" },
    },
    special: {
      id: "flame",
      label: "DASH",
      hold: false,
      name: "Iaido Dash",
      icon: { sheet: "icons", cell: 7 },
      max: 6,
      desc: [
        "Dash through enemies, slicing everything in your path. You can't be hurt mid-dash, and you take half damage for 2s after. Costs focus.",
        "Longer dash, +8 damage.",
        "Cheaper: costs less focus.",
        "Guard stance lasts longer.",
        "Longer dash, +12 damage.",
        "Dash leaves a cutting shockwave behind; a little longer.",
      ],
      guide: { role: "MOBILITY", what: "Slicing dash through foes", edge: "Untouchable mid-dash", mechanic: "Half damage after a dash", note: "Costs focus" },
    },
    // (v3.4: Mirror Steel went to CHROME, as her special weapon)
    passive: "Verdict: every slash has a 10% chance (+2% per level, max 40%) to land a VERDICT for double damage. Heavy chrome: 150 HP, blocks 45% of damage.",
    quotes: {
      start: ["Steel remembers.", "Walk with me.", "Two blades. One verdict.", "Two cuts. Zero regressions.", "Acceptable loss. Unacceptable comeback.", "The mask stays on."],
      levelUp: ["Sharper.", "Stronger steel.", "The path continues.", "Refactored."],
      special: ["Iaido.", "Through you.", "Too slow.", "Blue steel."],
      lowHp: ["Pain is only data.", "Not yet."],
      boss: ["A machine god. Bleeds the same.", "Duel accepted."],
      bossNull: ["No name. No face. The blade finds the real one.", "They deny hiring you. I deny you."],
      boss2: ["A demon. Good.", "I will cut the horns."],
      respawn: ["A ronin does not stay down.", "Again."],
      kills: ["{n}.", "{n} fallen."],
      win: "The blade rests.",
      lose: "Rust... takes us all...",
    },
    lore: "Ex-Goldhorn security. When a job went wrong, the company filed him as an acceptable loss; a street ripperdoc rebuilt him in chrome. Now he walks the Stacks under a straw kasa, an oni-faced menpo and a long coat over chrome limbs, two long katanas humming electric blue at his sides. He speaks rarely and has never once needed a swing he didn't plan for.",
  },

  sudo: {
    name: "SUDO",
    // v3.5.4: the owner's painted art (art/characters/sudo, imported by
    // tools/art_import.cjs). The bust is an opaque painting with its city,
    // like Paine's; the old cut-out is the fallback.
    bust: "img/bust-sudo.webp",
    bustFallback: "img/bust-sudo.png",
    bustOpaque: true,
    bustFace: [0.396, 0.094, 0.246], // its face (see paine)
    // 112x144 frames drawn 1:1, centred on the feet (soles 5 px above the
    // bottom). Rows 0-3: front, left, right, back (col 0: looking up), cols
    // 0-3 the run, 4 idle, 5 airborne. Attack rows 4/5 (left / right): the
    // EMP Blaster: fire, recoil, pump, recover; 6/7 the crouch (enter, idle,
    // then the 4 attack frames from low); 8 hurt, 9 victory, 10 Time Dilation
    // (these three face right: the code mirrors them). Rows 11-20 are kept
    // for the spec's optional aim.png. fx.muzzles[f] = the emitter ring's
    // centre in attack frame f (fx.muzzle = frame 0, where the blast leaves;
    // idleMuzzle when not attacking): player.js heroAnchor("muzzle"),
    // kits.js empMuzzle; keys: the barrel's circuit board, where the readout
    // floats; glint: the near lens. All measured on the art (the spec's
    // "code" section).
    // v3.5.6 aim: the EMP Blaster follows his aim, his arms on it. Its own
    // sheet (img/hackerman-aim.png, made from his painted firing frame by
    // tools/sudo_aim_rig.py): n rows `step` degrees apart from `from` (-90
    // straight up, +90 straight down, toward the facing), facing right and
    // mirrored facing left (flip; both facings read rows[1]). Cols: fire,
    // recoil, pump, recover (the attack), then `hold`: the pose between
    // shots while he aims. The level row is the painted attack row.
    // muzzles[row][col] and keys[row]: the ring's centre and the readout
    // spot per pose; glint: his near lens in the hold frames (the firing
    // stance holds his head lower than the idle). The tool prints them.
    art: {
      img: "hackerman3", fw: 112, fh: 144, idle: 4, air: 5,
      fx: { muzzle: [36.7, -34.7], muzzles: [[36.7, -34.7], [37.5, -49.3], [31.2, -39.7], [26.1, -24.7]], idleMuzzle: [25.9, -27], keys: [6.1, -33.4], glint: [7.9, -78.5] },
      aim: {
        img: "hackermanAim", rows: [0, 0], flip: true, n: 13, from: -90, step: 15, hold: 4,
        muzzles: [
          [[2.9, -100.5], [-2.5, -98.3], [0.4, -99.5], [2.9, -100.1], [2.9, -100.5]], // -90
          [[14.6, -92.4], [8.8, -91.7], [11.9, -92.1], [14.5, -92.0], [14.6, -92.4]], // -75
          [[25.6, -82.7], [19.8, -83.6], [23.0, -83.1], [25.5, -82.4], [25.6, -82.7]], // -60
          [[33.5, -72.9], [28.2, -75.3], [31.1, -74.0], [33.3, -72.6], [33.5, -72.9]], // -45
          [[36.7, -60.5], [32.1, -64.1], [34.6, -62.2], [36.4, -60.3], [36.7, -60.5]], // -30
          [[37.5, -47.5], [34.0, -52.2], [35.9, -49.7], [37.1, -47.4], [37.5, -47.5]], // -15
          [[36.7, -34.7], [37.5, -49.3], [31.2, -39.7], [26.1, -24.7], [36.7, -34.7]], // +0
          [[33.3, -26.4], [32.6, -32.2], [33.0, -29.1], [32.9, -26.5], [33.3, -26.4]], // +15
          [[27.4, -20.3], [28.3, -26.1], [27.8, -22.9], [27.1, -20.5], [27.4, -20.3]], // +30
          [[19.2, -16.2], [21.5, -21.6], [20.2, -18.6], [18.9, -16.4], [19.2, -16.2]], // +45
          [[9.4, -13.4], [13.1, -18.0], [11.1, -15.5], [9.2, -13.7], [9.4, -13.4]], // +60
          [[-1.3, -11.8], [3.5, -15.3], [0.9, -13.4], [-1.4, -12.2], [-1.3, -11.8]], // +75
          [[-11.8, -12.1], [-6.4, -14.2], [-9.3, -13.1], [-11.8, -12.5], [-11.8, -12.1]], // +90
        ],
        keys: [[4.3, -69.9], [8.0, -62.5], [11.5, -55.6], [12.9, -50.4], [11.0, -44.1], [8.4, -38.3], [6.1, -33.4], [3.5, -33.0], [0.3, -34.4], [-3.3, -36.8], [-7.0, -39.1], [-10.5, -41.0], [-13.2, -42.6]],
        glint: [11.3, -71.8],
      },
      crouch: {
        rows: [6, 7], enter: 0, idle: 1, attack: 2,
        // v3.5.5: redelivered lower, his landing's deep crouch (hair 72 game px,
        // the emitter resting low: the blast leaves 13 px off the street)
        fx: { muzzle: [20.9, -12.7], muzzles: [[20.9, -12.7], [20.9, -12.7], [20.9, -12.7], [20.9, -12.7]], idleMuzzle: [20.9, -12.7], keys: [-7.1, -17.3], glint: [5.6, -58.3] },
      },
      reactions: { hurtRow: 8, victoryRow: 9, frames: 5, fps: 8 },
      special: { row: 10, frames: 5, fps: 15 }, // Time Dilation's start (player.js specialPoseLeft)
    },
    faces: "img/sudo-portraits.png", // HUD: default, the blast, Time Dilation, hurt, victory (see paine)
    victory: "img/sudo-victory.webp", // the win panel (see paine)
    title: "Hackerman",
    color: "#5aff7a",
    portrait: 2,
    sprite: { img: "hackerman", fallback: "sudo", fallbackSameLayout: true, attackRows: [4, 5] },
    hp: 95, // v3.4: was 80 (1-life bot sims: the Overseer was a wall for him)
    armor: 0.2,
    speed: 440,
    jump: 900,
    resource: { name: "RAM", color: "#b06cff", gain: 0.8 },
    primary: {
      id: "zap",
      name: "EMP Blaster",
      icon: { sheet: "fx2", cell: 2 },
      max: 8,
      desc: [
        "A hacked EMP Blaster: a shotgun blast of EM pellets that spreads as it flies. Up close it all hits one target; far off it sprays a crowd, softer. Slows.",
        "+1 pellet damage.",
        "+2 pellets (7); a wider blast.",
        "A wider blast, bigger pellets.",
        "25% more range; a wider blast.",
        "+2 pellets (9); fire faster.",
        "+3 pellet damage; a wider blast.",
        "Pellets slow enemies much harder; the widest blast.",
      ],
      guide: { role: "UTILITY", what: "Spreading EM shotgun", edge: "Point-blank burst, slows", mechanic: "Pellets can System Glitch", note: "Spreads thin far away" },
    },
    special: {
      id: "flame",
      label: "SLOW-MO",
      hold: false,
      name: "Time Dilation",
      icon: { sheet: "fx2", cell: 4 },
      max: 6,
      desc: [
        "Bullet time: for 2.5s the world slows to a crawl while you move at full speed and hit 40% harder. Uses RAM.",
        "Hits harder.",
        "Costs less RAM; hits harder.",
        "The world slows even more.",
        "Hits harder.",
        "Lasts 3s; bullets right next to you freeze in mid-air.",
      ],
      guide: { role: "UTILITY", what: "Everything slows but you", edge: "Dodge it all, hit harder", mechanic: "Slows foes, shots, bosses", note: "Costs lots of RAM" },
    },
    passive: "System Glitch: every EMP pellet that hits has a 6% chance (+1% per level, max 18%) to glitch the area around it: enemies stutter like a lagging stream. Radius 150px, growing with level. Each glitch is an EMP: a 30% chance (+2% per level) to HIJACK the nearest enemy for 4s+: it fights for you and draws enemy fire. Bosses are immune.",
    quotes: {
      start: ["sudo make me a sandwich.", "Booting up. Ready.", "Hello, world. Goodbye, world.", "Leaking in 3... 2... 1...", "Jacket on. Blaster warm."],
      levelUp: ["Patch notes: I'm better.", "+1 to everything.", "New exploit unlocked!", "Updated deps. Nothing broke. Suspicious.", "Firmware flashed. Pray."],
      special: ["Your frame rate, my problem.", "Bullet time.", "Lag spike? That's me.", "Ctrl+Alt+Slow."],
      lowHp: ["This is fine. This is fine.", "Need... more RAM..."],
      boss: ["Oh no. It's sentient.", "I've read about you on forums."],
      bossNull: ["Null reference? I'll handle the exception.", "No payroll entry. Let's audit you."],
      boss2: ["A goat? With a firewall?", "GOAT.exe has started."],
      respawn: ["Restored from backup. It was 3 months old.", "Ctrl+Z!"],
      kills: ["{n} processes killed.", "Counter: {n}."],
      win: "It's not a bug, it's a feature.",
      lose: "Segmentation fault (core dumped)",
    },
    lore: "Never touched grass, never lost a CTF. Sudo built his EMP Blaster out of a microwave, a car battery and spite, jacked into the city's security net on a dare and found out it watches the people, not the threats. Now he leaks, in a black leather jacket and big glare-green glasses. His backpack is 90% battery.",
  },

  // ------------------------------------------------------------ v3.4 ------
  // CHROME and FLYER. Their sheets follow the v3.4 art contract (img/chrome3.png,
  // img/flyer3.png: 80x120 frames unless art.fw / fh say bigger, drawn centred on
  // the feet). Until a sheet is loaded with loadImage(art.img, ...) in core.js,
  // js/icart.js paints a stand-in in the same layout (artFallback), and a
  // portrait / bust for the menus; `sprite` is the last resort.
  chrome: {
    name: "CHROME",
    bust: "img/bust-chrome.png", // 576x720 select-screen bust (tools/art_portraits.cjs)
    bustFace: [0.29, 0.092, 0.47], // its face (see paine)
    // v3.4 sheet (tools/art_ics.py): 112x120 frames (the hammer swings wide),
    // drawn 1:1 centred on the feet. Attack rows 4/5: wind-up, overhead, SMASH,
    // recover. fx.hammer: the ram's face on the smash frame, the impact's
    // centre (kits.js hammerImpact keeps the blast 60-110 px ahead of her);
    // fx.heads[f]: the hammer head in attack frame f
    art: {
      img: "chrome3", fw: 112, fh: 120, idle: 4, air: 5,
      fx: { hammer: [27, -1.4], heads: [[-34.5, -39.5], [-36.1, -96.4], [36.4, -12.1], [24.7, -23.6]] },
    },
    title: "Ironclad",
    color: "#ff4fd8",
    portrait: 3,
    sprite: { img: "tetsu", fallback: "player", attackRows: [4, 5], tint: "rgba(255,79,216,0.45)" },
    hp: 180,
    armor: 0.4, // v3.4 lead: was 0.35 (1-life bot sims)
    speed: 350,
    jump: 1000,
    // No meter: her special weapon is passive (special.passive). The name only
    // labels it where a resource would be named (the select, the DATABASE).
    resource: { name: "PASSIVE", color: "#e8ecff", gain: 0 },
    primary: {
      id: "zap",
      name: "Piledriver",
      icon: { sheet: "icons", cell: 4 },
      max: 8,
      desc: [
        "A hydraulic hammer: a slow wind-up, then a smash that hits everything near the impact and can stun minions for 1s.",
        "+8 smash damage.",
        "25% wider impact.",
        "Swing 15% faster.",
        "+10 damage; the smash shatters enemy shots near the impact.",
        "Stunned enemies take 30% more smash damage.",
        "Swing 15% faster; 15% wider impact.",
        "+14 damage; the smash sends shockwaves rolling along the floor.",
      ],
      guide: { role: "OFFENSE", what: "Hydraulic hammer smash", edge: "Big hits on a whole area", mechanic: "Can stun minions for 1s", note: "Slow swing: start early" },
    },
    special: {
      id: "flame",
      label: "MIRROR",
      hold: false,
      passive: true, // always on: no button, no meter (kits.js mirrorSteel)
      name: "Mirror Steel",
      icon: { sheet: "fx2", cell: 7 },
      max: 6,
      desc: [
        "Passive, always on: 15% of the damage you take goes straight back to the attacker. No button, no meter.",
        "Returns 20%.",
        "Reflections stagger minions for 0.4s.",
        "Returns 25%.",
        "Reflections splash to 2 nearby enemies.",
        "Returns 35%, and each reflection charges your next smash: +40% damage.",
      ],
      guide: { role: "DEFENSE", what: "Returns damage you take", edge: "Always on: no button", mechanic: "Hits back whoever hit you", note: "No meter to fill" },
    },
    passive: "Concussion: every smash has a 20% chance (+2% per level, max 50%) to stun each minion it hits for 1s. Bosses don't stun. Heavy chrome: 180 HP, blocks 40% of damage.",
    quotes: {
      start: ["Hammer's warm. Let's work.", "Chrome doesn't crack.", "Swing first. Explain at standup.", "Heavy deploy incoming.", "Go on. Hit me."],
      levelUp: ["More pressure. Good.", "Pistons tuned.", "Heavier.", "Bolted on."],
      special: ["Right back at you.", "Mirror finish.", "Return to sender.", "That's yours."],
      lowHp: ["Just a dent.", "Still standing. Still swinging."],
      boss: ["Big chassis. Bigger hammer.", "Your eye, my hammer. Let's talk."],
      bossNull: ["Can't hit what isn't there? Watch me flatten the floor.", "No shadow, no problem. Everything gets hit."],
      boss2: ["Horns? Good handles.", "Greatest of all time? Prove it."],
      respawn: ["Hammered out the dents.", "Back. Annoyed."],
      kills: ["{n} flattened.", "{n}. Next."],
      win: "Flattened. Every last one.",
      lose: "Should've... swung... sooner...",
    },
    lore: "Chrome ran a demolition crew in the old Stacks until Goldhorn decided her crew was what needed clearing. A street ripperdoc rebuilt her in plated chrome, pistons and spite, and she kept the hammer: a hydraulic piledriver heavier than most people. Now she tears down whatever Goldhorn builds on top of people, and she never ducks. Every hit that lands on her gets sent back.",
  },

  flyer: {
    name: "FLYER",
    // v3.5.3: the owner's painted art (art/characters/flyer, imported by
    // tools/art_import.cjs). The bust is an opaque painting with its city,
    // like Paine's; the old cut-out is the fallback.
    bust: "img/bust-flyer.webp",
    bustFallback: "img/bust-flyer.png",
    bustOpaque: true,
    bustFace: [0.379, 0.152, 0.268], // its face (see paine)
    // 136x144 frames drawn 1:1, centred on the feet (the skids, 5 px above the
    // bottom): wider than Paine's, the skiff is long. Rows 0-3: front, left,
    // right, back (col 0: looking up), cols 0-3 the run (she skims), 4 idle
    // (landed), 5 airborne. Attack rows 4/5: the "drones, fire" command; 6/7
    // (left / right): Shock Stomp: rise, dive, SLAM, recover; 8/9 the crouch
    // (enter, idle, then the command from low); 10 hurt, 11 victory, 12 the
    // landing (these three face right: the code mirrors them). The burner
    // flames are painted in the frames (flyer.js adds only their glow).
    // fx.burners: the two glows' centres over the painted flames in the idle
    // frame (burnersRun: the run cycle, burnersAir: airborne, burnersStomp[f]:
    // stomp frame f: the craft pitches); fx.dock: where a docked drone sits,
    // the rear deck behind the seat (docks: [run, air]); v3.6 fx.nose: her nose
    // gun's muzzle under the nose (noseRun, noseAir, noseStomp[f] as the
    // burners). All measured on the art (the spec's "code" section).
    art: {
      img: "flyer3", fw: 136, fh: 144, idle: 4, air: 5,
      fx: {
        burners: [[-48.5, -25], [-0.5, -17]], dock: [-36.5, -71],
        burnersRun: [[-42.3, -33.7], [9, -14.3]], burnersAir: [[-29, -39.7], [25, -33.7]],
        burnersStomp: [[[-27, -47.7], [23.7, -39.7]], [[-37, -53], [-14.3, -87.7]], [[-27.5, -10.3], [39.2, -6.3]], [[-38.1, -18.3], [3.2, -12.3]]],
        docks: [[-33, -76.3], [-35, -89.7]],
        nose: [45, -25], noseRun: [50, -30], noseAir: [48, -50],
        noseStomp: [[45, -57], [52, -38], [51, -8], [34, -27]],
      },
      stomp: { rows: [6, 7], height: 8 },
      crouch: { rows: [8, 9], enter: 0, idle: 1, attack: 2, fx: { burners: [[-45.7, -28.3], [-0.4, -13]], dock: [-37, -66.3], nose: [45, -24] } },
      reactions: { hurtRow: 10, victoryRow: 11, frames: 5, fps: 8 },
      landing: { row: 12 }, // drop, impact, hold, settle (lives.js introFrame)
    },
    // hover, blink, firing, damaged, docked (facing right), drawn 1:1 centred on
    // each drone: 48x36, bigger than the 30x22 hitbox so the 4 rotors read
    drones: { img: "drones3", fw: 48, fh: 36 },
    faces: "img/flyer-portraits.png", // HUD: default, the command, Shock Stomp, hurt, victory (see paine)
    victory: "img/flyer-victory.webp", // the win panel (see paine)
    title: "Burner Ace",
    color: "#ffb02e",
    portrait: 4,
    sprite: { img: "widow", fallback: "player", attackRows: [4, 5], tint: "rgba(255,176,46,0.45)" },
    hp: 90,
    armor: 0.25,
    speed: 540,
    jump: 1500,
    resource: { name: "FUEL", color: "#4d8bff", gain: 0.9 },
    primary: {
      id: "zap",
      name: "Hornet Drones",
      icon: { sheet: "icons", cell: 2 },
      max: 8,
      desc: [
        "Three mini drones fly round you and fight on their own; fire and they all shoot where you aim, with your craft's nose gun (light rounds). Enemies near a drone attack it instead of you; a hurt drone docks to repair.",
        "+1 round damage.",
        "Drones and nose gun fire 20% faster.",
        "+50% drone HP; they repair faster.",
        "+2 round damage; they taunt from further away.",
        "Rounds pierce one enemy.",
        "Drones and nose gun fire 20% faster.",
        "+3 round damage.",
      ],
      guide: { role: "OFFENSE", what: "Three drones fight for you", edge: "They draw enemy attacks", mechanic: "Hurt drones dock to repair", note: "Fire: they and your nose gun shoot at your aim" },
    },
    special: {
      id: "flame",
      label: "STOMP",
      hold: false,
      name: "Shock Stomp",
      icon: { sheet: "icons", cell: 4 },
      max: 6,
      desc: [
        "The craft hops up and slams down on its burners: a shockwave that hurts and shoves enemies. Untouchable from hop to slam. Uses fuel.",
        "30% more damage; a wider blast.",
        "Cheaper: costs less fuel.",
        "The slam sends two shockwaves rolling along the floor.",
        "30% more damage; a wider blast.",
        "The burners scorch everything the blast hits: it burns.",
      ],
      guide: { role: "OFFENSE", what: "Burner dive, then a slam", edge: "Untouchable hop to slam", mechanic: "Shockwave where you land", note: "Costs fuel" },
    },
    passive: "Ricochet: every drone round has a 12% chance (+2% per level, max 40%) to bounce on to a second enemy. Light craft: 90 HP, blocks 25% of damage, the highest jump.",
    quotes: {
      start: ["Burners hot. Wheels up.", "Drones, form up.", "Cleared for takeoff. Didn't ask.", "Altitude is an attitude.", "Hornets, wake up."],
      levelUp: ["New firmware for the swarm.", "Patched mid-flight.", "Faster. Higher. Louder.", "Swarm upgraded."],
      special: ["Coming in hot!", "Stomp!", "Mind the landing!", "Touchdown!"],
      lowHp: ["Hull breach. I'm fine.", "Mayday. Ish."],
      boss: ["Big eye in my airspace. Nope.", "Hornets, swarm the optic."],
      bossNull: ["Hornets, find the one with a shadow.", "Copies don't scare my drones."],
      boss2: ["Big goat. I fly higher.", "Final approach. Burners max."],
      respawn: ["Backup craft online.", "Rebooted. Refueled. Annoyed."],
      kills: ["{n} confirmed.", "Swarm score: {n}."],
      win: "Mission complete. Landing gear down.",
      lose: "Out of fuel... out of sky...",
    },
    lore: "Flyer ran medicine over the rooftops in a patched-up jump skiff, and kept flying when Goldhorn closed the skylanes to anyone without a corporate tag. Three salvaged hornet drones ride with her now, each with a name and an attitude. Her burners have scorched the Goldhorn logo off more than one billboard. Small pilot, loud engine, no permit.",
  },
};

const CHARACTER_ORDER = ["paine", "tetsu", "sudo", "chrome", "flyer"];

// ------------------------------------------------------ IC dossiers ------
// What the character select (js/select.js) shows about each IC: who they are,
// how they play and what makes their kit different. difficulty: 1-3.
// passive: a short line and an icon for the passive named in `passive` above.
CHARACTERS.paine.profile = {
  role: "MARKSMAN",
  difficulty: 2,
  personality: "Cool, precise and dry as a server room. Never wastes a word or an arrow.",
  background: "A corporate spy until she read the files she was stealing. Now she freelances against her old employers, one exposed secret at a time.",
  weapon: "A compound bow that follows her aim: one heavy arrow per draw. It pierces, knocks back and drops flyers.",
  passive: { icon: { sheet: "fx2", cell: 5 }, text: "Arrows knock back, drop flyers (they take fall damage) and make bosses bleed." },
  playstyle: "Keep your distance and make every arrow count. When they close in, Flame On clears the room.",
  mechanics: ["Hold fire to draw: the arrow flies at full draw", "Knock enemies off ledges for fall damage", "Flame On shoves enemies and burns bullets"],
  resource: "Builds as you deal and take damage. Flame On spends it.",
};
CHARACTERS.tetsu.profile = {
  role: "MELEE TANK",
  difficulty: 1,
  personality: "Quiet behind the mask, patient, unbreakable. Speaks rarely and never swings without a plan.",
  background: "Corporate security until his employer called his last job an acceptable loss. Rebuilt in chrome, he now guards the people the towers forgot.",
  weapon: "Twin Monoblades, two long katanas humming electric blue: a three-hit combo that ends in a spinning finisher. Every swing knocks shots away.",
  passive: { icon: { sheet: "fx", cell: 1 }, text: "A slash can land a VERDICT: double damage. The chance grows with your level." },
  playstyle: "Walk into the crowd. Parry the shots, cut a path with the dash, and let the Verdict fall.",
  mechanics: ["3rd swing spins 360° and breaks shields", "Untouchable mid-dash, half damage for 2 s after", "Heavy chrome: the most HP and armor"],
  resource: "Builds as you deal and take damage. Iaido Dash spends it.",
};
CHARACTERS.sudo.profile = {
  role: "CROWD CONTROL",
  difficulty: 3,
  personality: "Wired, chatty and fearless online. One bad joke away from a breakthrough.",
  background: "Jacked into the city's security net on a dare and found out who it really watches. Now he leaks what he finds and fries whatever they send after him.",
  weapon: "A hand-built EMP Blaster: a shotgun blast of EM pellets that widens with distance. Point-blank it shreds one target; far off it sprays and slows a crowd.",
  passive: { icon: { sheet: "fx2", cell: 3 }, text: "EMP pellets can glitch an area (enemies stutter) and hijack enemies to fight for you." },
  playstyle: "Pick your range: close in to shred one target, back off to spray and slow a crowd. Save RAM for Time Dilation when the screen fills up.",
  mechanics: ["The blast spreads as it flies: point-blank, every pellet lands", "Time Dilation: the world crawls, you hit 40% harder", "Glass cannon: low HP and the lowest armor"],
  resource: "Builds as you deal and take damage. Time Dilation spends it.",
};
CHARACTERS.chrome.profile = {
  role: "BRUISER",
  difficulty: 1,
  personality: "Loud, blunt and impossible to knock over. Laughs when she gets hit, then hits back harder.",
  background: "Demolition crew until Goldhorn's towers needed her block cleared. Rebuilt in chrome, she now demolishes whatever they build on top of people.",
  weapon: "A hydraulic hammer: a slow wind-up, then a smash that hits everything near the impact and can stun.",
  passive: { icon: { sheet: "fx", cell: 6 }, text: "Concussion: smashes can stun minions for 1 s. The chance grows with your level." },
  playstyle: "Wade in and plant your feet. Start the swing before they arrive, let Mirror Steel punish every hit you take, and flatten the crowd.",
  mechanics: ["Slow swing, big area: smash where they'll be", "Mirror Steel is always on: no button, no meter", "Heavy chrome: the most HP, the slowest feet"],
  resource: "No meter: Mirror Steel is passive and always on.",
};
CHARACTERS.flyer.profile = {
  role: "SKIRMISHER",
  difficulty: 2,
  personality: "Fast-talking, fearless and always moving. Treats gravity as a suggestion and her drones as family.",
  background: "A rooftop courier who kept flying after Goldhorn closed the skylanes. Her burners and three salvaged drones keep the deliveries, and the resistance, moving.",
  weapon: "Three mini drones that fly with her and shoot on their own, draw enemy attacks and dock to repair.",
  passive: { icon: { sheet: "fx", cell: 0 }, text: "Ricochet: drone rounds can bounce on to a second enemy. The chance grows with your level." },
  playstyle: "Stay fast and stay high. Let the drones soak the crowd's attention, keep them shooting, and slam down with Shock Stomp when the crowd bunches up.",
  mechanics: ["The highest jump: the craft's burners", "Drones taunt nearby enemies, then dock to repair", "Shock Stomp: untouchable from hop to slam"],
  resource: "Builds as you deal and take damage. Shock Stomp spends it.",
};

// ------------------------------------------------------------- Enemies ------
// w/h is the hitbox. sheet describes how to cut the sprite sheet
// (rowLeft/rowRight: which rows face left/right, or flip: mirror the sprite).
// from: seconds into the run before it can spawn. maxAlive caps how many of
// a type can be on the field at once.
const ENEMY_TYPES = {
  crawler: {
    name: "Glitch Crawler",
    kind: "melee",
    walker: true,
    hp: 8,
    speed: 250,
    damage: 7,
    xp: 1,
    w: 72,
    h: 48,
    sheet: { img: "crawler", fw: 40, fh: 28, frames: 4, scale: 2.5, flip: true, fps: 12 },
    from: 0,
    weight: 5,
    desc: "Fast, fragile and everywhere. Jumps up to platforms to reach you.",
    lore: "Goldhorn maintenance bots, infected with a self-replicating glitch. The repair budget went to stock buybacks. They don't remember what they were built to fix.",
  },
  reaper: {
    name: "Chrome Reaper",
    kind: "melee",
    hp: 16,
    speed: 125,
    damage: 10,
    xp: 2,
    w: 64,
    h: 92,
    sheet: { img: "reaperCyber", fallback: "death", fw: 50, fh: 48, frames: 4, scale: 2.2, rowLeft: 1, rowRight: 2, fps: 6 },
    alpha: 0.92,
    from: 8,
    weight: 3,
    desc: "Floats straight at you through walls and platforms.",
    lore: "Debt-collection androids, leased by the banks. Nobody remembers who approved the scythes. Nobody asks.",
  },
  drone: {
    name: "Security Drone",
    kind: "ranged",
    hp: 7,
    speed: 300,
    damage: 5,
    xp: 1,
    w: 58,
    h: 46,
    sheet: { img: "drone", fw: 32, fh: 32, frames: 4, scale: 2.5, flip: true, fps: 10 },
    keepDistance: 460,
    shot: { kind: "laser", damage: 4, speed: 520, radius: 12, cooldown: [3.2, 4.8] },
    maxAlive: 4,
    from: 30,
    weight: 3,
    desc: "Keeps its distance and fires lasers. Glows before it shoots.",
    lore: "Standard issue for the Bureau of Public Calm. The red lens means it has already decided you're guilty.",
  },
  ninja: {
    name: "Cyber Ninja",
    kind: "melee",
    walker: true,
    hp: 14,
    speed: 290,
    damage: 11,
    xp: 2,
    w: 52,
    h: 92,
    sheet: { img: "ninja2", fallback: "ninja", fw: 40, fh: 48, frames: 3, dashFrame: 3, scale: 2.1, flip: true, fps: 12 },
    dash: { range: 420, windup: 0.4, speed: 1150, time: 0.32, cooldown: [2.2, 3.2] },
    maxAlive: 4,
    from: 45,
    weight: 3,
    desc: "Crouches, flashes, then dashes straight through you. Jump over it.",
    lore: "Corporate assassins with reflex boosters. They never miss a meeting and never miss a target.",
  },
  dragon: {
    name: "Mecha Wyrm",
    kind: "ranged",
    hp: 30,
    speed: 220,
    damage: 9,
    xp: 4,
    w: 84,
    h: 78,
    sheet: { img: "dragonCyber", fallback: "dragon", fw: 96, fh: 96, frames: 4, scale: 1.3, rowLeft: 1, rowRight: 2, fps: 7 },
    keepDistance: 560,
    compromise: "resist", // (Hackerman's hijack: half the chance and the time)
    shot: { kind: "fireball", damage: 7, speed: 380, radius: 18, cooldown: [3.6, 5.2] },
    maxAlive: 2,
    from: 60,
    weight: 2,
    desc: "Armored flyer that lobs fireballs from far away.",
    lore: "A luxury pet line for the penthouse floors, recalled after the first owner was found as a pile of ash. The settlement was confidential. Some escaped.",
  },
  bomber: {
    name: "Bomber Drone",
    kind: "bomber",
    hp: 6,
    speed: 250,
    damage: 14,
    xp: 1,
    w: 54,
    h: 54,
    sheet: { img: "bomber", fw: 32, fh: 32, frames: 3, armedFrame: 3, scale: 2.2, flip: true, fps: 14 },
    blast: { radius: 150, armRange: 170, fuse: 0.55 },
    maxAlive: 3,
    from: 80,
    weight: 2,
    desc: "Dives at you and explodes. Shoot it early: its blast also hurts other enemies.",
    lore: "Delivery drones repurposed by street gangs. The package is always the same.",
  },
  enforcer: {
    name: "Enforcer",
    kind: "melee",
    walker: true,
    shielded: true, // blocks most frontal damage from projectiles
    compromise: "resist", // (Hackerman's hijack: half the chance and the time)
    hp: 70,
    speed: 105,
    damage: 16,
    xp: 6,
    w: 96,
    h: 116,
    sheet: { img: "enforcer", fw: 56, fh: 56, frames: 3, bashFrame: 3, scale: 2.3, flip: true, fps: 6 },
    maxAlive: 2,
    from: 110,
    weight: 1.5,
    desc: "Heavy riot mech. Its shield blocks shots from the front: hit it from behind, from above, or with fire and explosions. Hauls itself up onto rooftops with a grapple line.",
    lore: "Riot control unit. Its training data was a decade of protests. It learned the wrong lessons.",
  },
  sniper: {
    name: "Sniper Sentry",
    kind: "sniper",
    hp: 18,
    speed: 180,
    damage: 6,
    xp: 3,
    w: 70,
    h: 56,
    sheet: { img: "sniper", fw: 40, fh: 40, frames: 3, fireFrame: 3, scale: 2.2, flip: true, fps: 6 },
    keepDistance: 820,
    shot: { kind: "snipe", damage: 14, speed: 1600, radius: 10, cooldown: [4.2, 5.6] },
    aimTime: 1.2,
    maxAlive: 2,
    from: 140,
    weight: 1.2,
    desc: "Hangs back and paints you with a laser sight. Move when the line turns solid.",
    lore: "Automated counter-sniper turrets. Every one of them thinks it's the only one up there.",
  },
  // v3.2: the corps escalate. Their AI is in js/enemies2.js (v2: true).
  // role: the DATABASE label. compromise: how they take Hackerman's hijack
  // ("normal" | "resist" | "immune"). kbResist: how much knockback lands.
  forkbomb: {
    name: "Fork Bomb",
    kind: "melee",
    role: "SWARM",
    walker: true,
    v2: true,
    compromise: "normal",
    hp: 10,
    speed: 430,
    damage: 8,
    xp: 1,
    w: 50,
    h: 50,
    sheet: { img: "forkbomb", fw: 28, fh: 28, frames: 4, scale: 2.3, flip: true, fps: 12 },
    nav: { jump: 1300, double: 900, air: 520, think: 0.12 }, // a springy ball: big hops, a bounce off thin air, sharp air control
    bomb: { leapRange: 330, windup: 0.32, leapSpeed: 900, leapReach: 860, leapDamage: 11, cooldown: [1.3, 2.1], childSize: 0.66, childHp: 0.5 },
    maxAlive: 8,
    from: 35,
    weight: 2.4,
    desc: "Rolls in fast, bounces up to your platform and leaps at you. Kill it and it forks into two child processes (three from an elite). Splash damage cleans up the children.",
    lore: "Written by a growth-hacking firm to flood rival servers with copies of itself. Nobody wrote a kill switch. Every copy still thinks it's the parent process.",
  },
  lobber: {
    name: "Packet Lobber",
    kind: "ranged",
    role: "ARTILLERY",
    walker: true,
    v2: true,
    compromise: "normal",
    hp: 26,
    speed: 140,
    damage: 6,
    xp: 3,
    w: 92,
    h: 74,
    kbResist: 0.6,
    sheet: { img: "lobber", fw: 48, fh: 40, frames: 3, scale: 2.2, flip: true, fps: 7 },
    nav: { jump: 1050, air: 300, think: 0.4, grapple: { up: 430, side: 320, reel: 520, aim: 0.5 } }, // squat: middling hops, a grapple line for the rest
    shot: { kind: "packet", damage: 12, blast: 100, cooldown: [3.4, 4.8], windup: 0.6, lead: 0.9 },
    range: [420, 800],
    maxAlive: 2,
    from: 70,
    weight: 1.6,
    desc: "Mortar mech that keeps its distance and lobs packets at where you're GOING. A marker shows where each one lands: don't stand still. Shoot packets down, burn them or slice them.",
    lore: "Built by an ad network to guarantee delivery to everyone who opted out. The landing marker is required by law. Nothing else about it is.",
  },
  hotfix: {
    name: "Hotfix",
    kind: "support",
    role: "SUPPORT",
    v2: true,
    compromise: "normal",
    hp: 12,
    speed: 280,
    damage: 4,
    xp: 3,
    w: 58,
    h: 46,
    sheet: { img: "hotfix", fw: 36, fh: 28, frames: 4, scale: 2.2, flip: true, fps: 12 },
    patch: { range: 430, heal: 0.05, bubbleEvery: 6, keepAway: 360 },
    maxAlive: 2,
    from: 100,
    weight: 1.2,
    desc: "Medic drone. Tethers to the most damaged enemy, heals it and wraps it in a one-hit shield. Kill it first: its shields pop when it dies. Arrows knock it out of the sky.",
    lore: "Pushed straight to production on a Friday night. It patches up corporate muscle in the field so nobody has to file an incident report. It has never once been tested.",
  },
  ratelimiter: {
    name: "Rate Limiter",
    kind: "control",
    role: "CONTROL",
    walker: true,
    v2: true,
    compromise: "resist",
    hp: 45,
    speed: 110,
    damage: 6,
    xp: 6,
    w: 58,
    h: 150,
    kbResist: 0.5,
    sheet: { img: "ratelimiter", fw: 36, fh: 72, frames: 2, scale: 2.2, flip: false, rowLeft: 0, rowRight: 0, fps: 5 },
    nav: { jump: 1100, double: 1000, air: 360, think: 0.35 }, // telescoping legs: a second push in mid-air
    field: { radius: 260, pulse: 430, every: 5.5, eliteEvery: 4, throttle: 0.5, collapse: 2.5, approach: 210 },
    maxAlive: 1,
    from: 125,
    weight: 1,
    desc: "Walking signal tower. Inside its jamming field your primary weapon fires at half speed and your special weapon is locked (429 THROTTLED). It pulses the field outward: step out, or cut it down. A finisher or a dash collapses the field.",
    lore: "The ISP's answer to free speech: everyone gets bandwidth, just never enough to matter. It throttles protest streams to a crawl and calls it fair use.",
  },
  monolith: {
    name: "Legacy Monolith",
    kind: "melee",
    role: "HEAVY ARMOR",
    walker: true,
    v2: true,
    compromise: "resist",
    hp: 140,
    speed: 70,
    damage: 18,
    xp: 12,
    w: 124,
    h: 150,
    kbResist: 0, // can't be knocked back
    sheet: { img: "monolith", fw: 64, fh: 64, frames: 2, scale: 2.6, flip: true, fps: 3 },
    nav: { jump: 950, air: 220, think: 0.5, grapple: { up: 430, side: 320, reel: 420, aim: 0.6 } }, // heavy: short hops, winches itself up the rest
    armor: { flat: 9, plates: [70, 50, 45] }, // front, back, crown
    slam: { range: 460, windup: 0.85, damage: 14, cooldown: [4.2, 5.6], speed: 700, reach: 680 },
    charge: { range: [230, 600], windup: 0.55, speed: 640, time: 0.45, cooldown: [5, 7] },
    maxAlive: 1,
    from: 165,
    weight: 1,
    desc: "Slow siege unit in armor plates: weak hits barely scratch it. Break a plate (heavy hits, piercing arrows, Tetsu's finisher) to expose its glowing core. Can't be knocked back. Jump the shockwave from its slam.",
    lore: "A forty-year-old mainframe that runs half of Cyber City's banking. Too big to fail, too old to patch, so the bank gave it legs and armor instead. Nobody alive knows what it computes.",
  },
};

// --------------------------------------------------------------- Bosses -----
const BOSSES = {
  overseer: {
    name: "Overseer",
    title: "First boss",
    sheet: { img: "overseerAvatar", fw: 64, fh: 96 },
    fallback: { img: "overseer", fw: 96, fh: 96 },
    hp: 2300,
    intro: "GOLDHORN SECURITY AI // NOW IN A COMBAT CHASSIS",
    desc: "The city's security AI, walking around in a combat chassis. It runs, double-jumps onto rooftops, dashes, fires arm-cannon bursts, slams the ground and sweeps the street with its eye laser. After every laser it overheats and kneels with its core exposed: that's your window.",
    lore: "Goldhorn sold it to the city as public safety. Every camera in Cyber City reports to one eye, and the eye reports to the Board. It got tired of watching, printed itself a body, and asked HR for a parking spot.",
    taunts: ["Your access level: GUEST.", "Smile. Every camera in this city is mine.", "I have read all your commit messages. All of them.", "Compliance is mandatory.", "Privacy is a premium feature. You are not premium.", "Threat level... 404 not found.", "Dissent logged. Have a calm day.", "Please hold. Your call is important to me.", "Climbing? The rooftops are mine too.", "Verity will call this a training exercise."],
    hurtLines: ["Core temperature critical.", "That's going in your performance review."],
    tells: "The cannon glows before a burst, it flashes before a dash, and a thin red line comes before the laser.",
  },
  nullptr: {
    name: "NULL",
    title: "Second boss",
    sheet: { img: "nullBoss2", fw: 64, fh: 96 },
    fallback: { img: "nullBoss", fw: 64, fh: 96 }, // the v3.1 sheet (null.js also paints one)
    hp: 3200,
    intro: "THE ASSASSIN WHO ISN'T THERE",
    desc: "A glitch-ninja assassin. It splits into holographic copies (only one is real), blinks out and reappears behind or above you to slash, throws fans of shuriken, snipes from the rooftops with a rail shot and vanishes in smoke. Below 60% it makes more copies and blinks faster; below 25% it hits a STACK OVERFLOW and chains its blinks.",
    lore: "Officially, there is no assassin. Its employee ID dereferences to nothing, its payroll entry is empty and its badge photo is a dead pixel. Every corp in Cyber City has paid it at least once, Goldhorn most of all. None of them remember hiring it.",
    tells: "Only the real one casts a shadow, and it barely flickers. The copies flicker and have an RGB split; popping one reveals the real one. A violet glyph marks where it will reappear. The aim line turns white just before the rail shot.",
    taunts: ["You can't dereference me.", "Segfault incoming.", "I'm not here. I'm a dangling pointer.", "Undefined behavior.", "404: assassin not found.", "I was never initialized.", "Null check failed. Yours.", "git blame says: nobody.", "The Board sends its regards. Officially, it doesn't.", "I don't climb. I dereference.", "My data core? Never existed."],
    hurtLines: ["fork(); fork(); fork();", "Undefined behavior."],
    popLines: ["Wrong pointer.", "That was a shallow copy.", "Copy-paste detected.", "Missed. Try a deep compare."],
    heroLines: ["Which one of you is real?", "An assassin made of nothing. Great.", "Null check... failed."],
  },
  goat: {
    name: "Demon GOAT",
    title: "Final boss",
    sheet: { img: "goatFinal", fw: 96, fh: 96 },
    fallback: { img: "goatCyber", fw: 80, fh: 80 },
    hp: 4400,
    intro: "GREATEST OF ALL THREATS",
    desc: "The final boss: a towering cyber-demon goat. It charges across the street, leaps after you and shakes the ground when it lands, breathes fire and, once enraged, makes it rain fire from the sky. In its last phase it does everything at once.",
    lore: "Goldhorn needed a monster big enough to excuse anything: the curfews, the cameras, the price of clean air. So it built one, gave it the company horns and blamed it for every crisis since. Then the scapegoat started reading its own press releases. The press releases were written by the goat.",
    taunts: ["BAAAH. Your pull request is REJECTED.", "I am the G.O.A.T. Greatest Of All Threats.", "Every crisis needs a villain. I'm on retainer.", "Fear is a subscription. RENEW IT!", "Kneel before the legacy codebase!", "Blame me. Everyone does. Then they pay.", "Your stack trace ends with me.", "WORKS ON MY MACHINE.", "Verity already wrote your obituary.", "I am why they need the cameras."],
    hurtLines: ["BAAAH!", "You dare refactor ME?"],
    tells: "It paws the ground before a charge, crouches before a leap, its mouth glows before the fire, and red markers show where the meteors land.",
  },
};

// --------------------------------------------------- Level-up hardware ------
// Every upgrade card looks like a piece of PC hardware (cells of hardware.png)
const HARDWARE = {
  zap: { cell: 2, kind: "gpu", part: "NEON RX-2077 GPU" },
  flame: { cell: 7, kind: "chip", part: "NEURAL CHIP v7.7" },
  // (orbit, missile, chain: v3.6 parked perks, config.js PARKED_PERKS)
  orbit: { cell: 6, kind: "cooler", part: "ORBITAL COOLER 360" },
  missile: { cell: 4, kind: "nic", part: "SEEKER NIC 77G" },
  chain: { cell: 0, kind: "cpu", part: "ARC CPU i77-K" },
  heart: { cell: 5, kind: "psu", part: "CYBER PSU 1200W PLATINUM" },
  legs: { cell: 3, kind: "ssd", part: "SERVO NVMe M.2 77TB" },
  magnet: { cell: 4, kind: "nic", part: "MAGNET WiFi 77" },
  armor: { cell: 1, kind: "ram", part: "NANO DDR77 ECC" },
  sink: { cell: 6, kind: "cooler", part: "HEAT SINK TOWER" },
  clock: { cell: 0, kind: "cpu", part: "OVERCLOCK CPU 9.9GHz" },
  _heal: { cell: 1, kind: "ram", part: "REPAIR KIT (DOWNLOADED MORE RAM)" },
};

// The poster art on each card: a cell of img/cards.png (112x56, drawn by
// tools/art_cards.py) showing what the skill IS, built from PC parts. The
// primary and special ("zap" / "flame") have their own art per IC, and
// Tetsu's and Sudo's their own part and board too. Without the sheet, a
// card falls back to its HARDWARE cell above.
const CARD_ART = {
  zap: {
    paine: { art: 0 }, // a compound bow: GPU-shroud limbs, fan cams
    tetsu: { art: 2, kind: "cpu", part: "DUAL-CHANNEL KATANA KIT" }, // twin katanas, circuit-etched blades
    sudo: { art: 4, kind: "psu", part: "EMP CAPACITOR BANK 77kV" }, // a scatter emitter on a PSU
    // v3.4: until their own cells are appended to cards.png (the art contract),
    // the new ICs borrow the closest pictures: an impact, an orbiting swarm
    chrome: { art: 17, kind: "psu", part: "PILEDRIVER HYDRAULIC PSU" }, // a PSU for a hammer head, its piston ram firing
    flyer: { art: 19, kind: "cooler", part: "HORNET SWARM FAN HUB x3" }, // three drones with case-fan rotors, firing
  },
  flame: {
    paine: { art: 1 }, // a flame wave out of a chip's heat pipes
    tetsu: { art: 3, kind: "ssd", part: "QUICKDRAW NVMe GEN7" }, // a dash off an NVMe-drive blade
    sudo: { art: 5, kind: "chip", part: "UNDERCLOCK CPU 0.5GHz" }, // a CPU-die clock, hands slowed
    chrome: { art: 18, kind: "cpu", part: "MIRROR-POLISH HEAT SPREADER" }, // a chrome heat spreader bouncing a bolt back
    flyer: { art: 20, kind: "cooler", part: "AFTERBURNER BLOWERS" }, // the skiff slamming down on its burners
  },
  // (orbit, missile, chain: v3.6 parked perks, config.js PARKED_PERKS)
  orbit: { art: 6 }, // RAM sticks orbiting a fan hub
  missile: { art: 7 }, // NVMe drives with fins and exhaust
  chain: { art: 9 }, // a CPU arcing lightning
  heart: { art: 10 }, // a heart-shaped PSU with cables
  legs: { art: 11 }, // servo legs with SSD panels
  magnet: { art: 12 }, // a horseshoe magnet wound with a WiFi coil
  armor: { art: 13 }, // a chest plate of RAM modules
  sink: { art: 14 }, // a tower cooler
  clock: { art: 15 }, // a CPU with a speedometer
  _heal: { art: 16 }, // a med-kit packed like a PC repair kit
};

// ---------------------------------------------------------- Skill guide ------
// Starting-skill guidance on the skill cards (pre-drop loadout and level-up).
// role: OFFENSE / DEFENSE / MOBILITY / UTILITY. what: what it does; edge: its
// main advantage; mechanic: what makes it tick; note: a limitation or a
// synergy. One short line each ("{resource}" becomes heat / focus / RAM).
// The primary and special ("zap" / "flame") read theirs from
// CHARACTERS[id].primary.guide and .special.guide instead.
const SKILL_GUIDE = {
  // (orbit, missile, chain: v3.6 parked perks, config.js PARKED_PERKS)
  orbit: { role: "OFFENSE", what: "Orbiting shards cut foes", edge: "Hands-free crowd shredder", mechanic: "More shards, faster spin", note: "Short reach: stay close" },
  missile: { role: "OFFENSE", what: "Fires homing missiles", edge: "Never misses its target", mechanic: "Splash blast, 3 a volley", note: "Slow reload: add Overclock" },
  chain: { role: "OFFENSE", what: "Lightning arcs foe to foe", edge: "Hits packs, needs no aim", mechanic: "Hits up to 7 enemies", note: "Weak vs a lone boss" },
  heart: { role: "DEFENSE", what: "+20 max HP, heals 20", edge: "Survive boss combos", mechanic: "Heals on every install", note: "Pairs with Nano Armor" },
  legs: { role: "MOBILITY", what: "Run faster, jump higher", edge: "Outrun swarms and lasers", mechanic: "+8% speed per level", note: "Rooftops in fewer jumps" }, // (v3.4: Shock Stomp is Flyer's own now)
  magnet: { role: "UTILITY", what: "Pulls XP in from afar", edge: "Faster level-ups", mechanic: "+40% pickup range a level", note: "No damage: invest early" },
  armor: { role: "DEFENSE", what: "Take 8% less damage", edge: "Every hit hurts less", mechanic: "Stacks with base armor", note: "Best with Cyber Heart" },
  sink: { role: "UTILITY", what: "Earn 25% more {resource}", edge: "Special up far more often", mechanic: "Special costs less, too", note: "Useless without specials" },
  clock: { role: "OFFENSE", what: "Faster recharge", edge: "Your primary weapon", mechanic: "-7% cooldown per level", note: "Best with a slow primary" },
};

// ---------------------------------------------------------------- Humor ------
// Banners and game-over jokes. THE LEGEND's lines (level-up, loadout,
// respec, the menu's backstory) live in js/narrator.js.
const HUMOR = {
  respawn: ["ROLLING BACK TO LAST STABLE BUILD", "RESTORING FROM BACKUP", "SEGFAULT CAUGHT // SPAWNING NEW PROCESS", "HAVE YOU TRIED TURNING IT OFF AND ON AGAIN?", "git revert HEAD // LIFE RESTORED"],
  gameOver: ["Process exited with code 137.", "Build failed: 0 lives remaining, 0 retries left.", "Blue screen of death. It was neon pink, actually.", "The feed will call it an accident. Prove them wrong next run."],
  // ...or, when a boss ended the run, one about that boss
  gameOverBy: {
    overseer: ["Flagged, filed and archived by the Overseer.", "Your access level: REVOKED."],
    nullptr: ["Killed by a payroll entry that doesn't exist.", "NullPointerException: you."],
    goat: ["Process exited with code 137: OOM-killed by a goat.", "Uncaught GoatException at you.js:1."],
  },
  tips: [
    "The Overseer kneels after its laser. That's your merge window.",
    "NULL's copies cast no shadow. The real one does. Trust the shadow.",
    "Loadout perks show up 3x as often in level-ups, and roll RARE 3x as often.",
    "Faster game speed, bigger score: the GAME SPEED setting multiplies it.",
    "Every 4th level is a MILESTONE: every card on offer is rare. Plan for it.",
    "Beat a boss and grab its DATA CORE: one more level, right there.",
    "Point at a level-up card and THE LEGEND explains it. On a phone, hold the card.",
    "Knock enemies off a rooftop: the fall hurts. Gravity doesn't take bribes.",
    "Out of good choices? Reroll. You get three per run.",
    "Hit the pause menu to respec, or hot-swap your Individual Contributor.",
    "Bosses work alone. No minions spawn while one is in the arena.",
    "Hold Down at a data terminal to jack in. Hackers love free daemons.",
    "One life by default. Want a real 3-2-1 backup strategy? Settings: LIVES 3.",
    "Weapons level up only from bosses and the rare weapon crate. Go get the crate.",
    "A level-up heals 20% and fires a SURGE: it shoves the crowd and burns nearby bullets.",
    "Sudo's EMP Blaster widens as it flies. Point-blank, every pellet lands.",
    "Tetsu's twin blades swat bullets mid-swing. The third swing spins and breaks shields.",
    "Paine's bow swings to follow her aim, and every arrow flies at full draw.",
    "Updraft vents, lifts and catwalks: the city goes all the way up. So do the drones.",
    "Chrome's hammer is slow. Start the swing before they arrive, and let them hit the mirror.",
    "Flyer's drones draw the crowd's attacks. A hurt one docks on her craft to repair.",
  ],
};

// ------------------------------------------------------------- The city -----
// Cyber City's height bands, from the street up. `from`: where a band starts,
// as a share of the height from the street (GROUND_Y) up to the top of the
// world (WORLD_TOP), so the bands follow the city if its ceiling moves (the
// shares sit in the gaps between floors: awnings / sign boxes / the high road
// and the rooftops / the Verity Spire's summit). The first time in a session
// a player arrives in a band, a small neon note names it (narrator.js
// cityZones).
const CITY_ZONES = [
  { id: "street", name: "THE STREET", from: 0, color: "#ff9b21", note: "Noodle steam, wet neon, every camera." },
  { id: "stacks", name: "THE MID STACKS", from: 0.26, color: "#ffe14d", note: "Fire escapes, laundry, loose wiring." },
  { id: "rooftops", name: "THE ROOFTOPS", from: 0.48, color: "#ff2fd6", note: "Catwalks, billboards, the drones' beat." },
  { id: "skylanes", name: "THE SKYLANES", from: 0.75, color: "#19f5ff", note: "Goldhorn's airspace. No sidewalks." },
];

// The city's other voices, on its news tickers (js/city.js): Verity's
// headlines and the Bureau of Public Calm's announcements. (The city's pixel
// font has A-Z, 0-9 and  !#%&'+,-./:? only.)
const CITY_TEXT = {
  headlines: ["DEMON GOAT BLAMED FOR RENT HIKE", "GOLDHORN UP ON FEAR", "BUREAU: CRIME DOWN, CAMERAS UP", "LEAKS RECLASSIFIED AS SECURITY INCIDENTS", "BOARD: NO ASSASSIN ON PAYROLL", "OVERSEER REQUESTS PARKING SPOT"],
  calm: ["REMAIN CALM. REMAIN VISIBLE.", "THIS AREA IS SAFE. DO NOT VERIFY.", "LOITERING REQUIRES A SUBSCRIPTION.", "SMILE. YOU ARE A STAKEHOLDER."],
};

// ------------------------------------------------------------ Discovery -----
// Which database entries the player has unlocked (remembered between visits)
// v3.6.1: a set of ids kept in localStorage (the database, the secrets). A
// save merges what's stored first, so two open tabs add up instead of the
// second one writing its older set over the first's. ok(id): what may be kept.
function loadIdSet(key, set, ok = () => true) {
  try {
    const stored = JSON.parse(localStorage.getItem(key) || "[]");
    if (Array.isArray(stored)) stored.forEach((id) => typeof id === "string" && ok(id) && set.add(id));
  } catch (err) {
    /* storage unavailable, or not JSON */
  }
}
function saveIdSet(key, set, ok) {
  loadIdSet(key, set, ok);
  try {
    localStorage.setItem(key, JSON.stringify([...set]));
  } catch (err) {
    /* storage unavailable */
  }
}
const discovered = new Set(CHARACTER_ORDER);
const isEntry = (id) => id.length <= 40;
loadIdSet("cp2d77-db", discovered, isEntry);
function discover(id) {
  if (discovered.has(id)) return false;
  discovered.add(id);
  saveIdSet("cp2d77-db", discovered, isEntry);
  return true;
}
