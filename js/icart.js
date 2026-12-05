"use strict";
// =============================================================================
// Stand-in art for the v3.4 ICs, painted on canvases at run time (nothing to
// download, so nothing can 404 or show blank): CHROME and FLYER in the art
// contract's sheet layout, Flyer's drone sheet, and a bust and HUD portrait
// for each. The real art (img/chrome3.png, flyer3.png, drones3.png, the busts,
// portraits3.png cells 3 and 4) replaces each piece as soon as it is loaded:
//   heroArt (player.js)         CHARACTERS[id].art once IMG[art.img] is ready,
//                               else fallbackArt(id)
//   drawDrones (flyer.js)       IMG.drones3, else fallbackDroneSheet()
//   portraits / busts           a portrait sheet cell or ch.bust when there is
//                               one, else icFallbackBust / icFallbackPortrait
// Each frame is painted at half size and doubled (crisp 2x2 pixels, the
// hero art's chunky look), facing right; the left rows are mirrored.
// Rows: 0 front, 1 left, 2 right, 3 back (col 0 looks up), 4/5 attack left /
// right, Flyer 6/7 Shock Stomp left / right. Cols 0-3 run, 4 idle, 5 air;
// attack and stomp cols 0-3 are the 4 phases. Soles 7 px above the bottom.
// =============================================================================

const ICART = { sheets: {}, busts: {}, portraits: {}, drones: null };

// Chrome: chrome plate, magenta neon, a platinum crop. Flyer: amber, gunmetal.
const PAL = {
  outline: "#0b0714",
  chromeL: "#e6eaf7",
  chrome: "#a9b1cb",
  chromeD: "#636a89",
  chromeDD: "#343955",
  mag: "#ff4fd8",
  magL: "#ffb8f0",
  vest: "#45255c",
  vestL: "#6a3a8c",
  pants: "#30253f",
  pantsL: "#4a3b63",
  boot: "#16101f",
  skin: "#a86a4b",
  skinD: "#7a472f",
  hair: "#f2f5ff",
  hairD: "#aab4d4",
  haft: "#3b3652",
  amber: "#ffb02e",
  amberD: "#b86a14",
  gun: "#4b5166",
  gunL: "#79829b",
  gunD: "#2c303f",
  glass: "#7fe9ff",
  jacket: "#4b3b2c",
  jacketL: "#6b5640",
  flyerSkin: "#e0a98a",
};

// ------------------------------------------------------------ Helpers ------
function artCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

// Pixel edges: every pixel either opaque or empty
function crispAlpha(c) {
  const g = c.getContext("2d");
  try {
    const data = g.getImageData(0, 0, c.width, c.height);
    const px = data.data;
    for (let i = 3; i < px.length; i += 4) px[i] = px[i] < 110 ? 0 : 255;
    g.putImageData(data, 0, 0);
  } catch (err) {
    /* a canvas we can't read back: keep the soft edges */
  }
}

// A limb: a thick round-capped line with a dark outline
function limb(g, a, b, w, color) {
  g.lineCap = "round";
  g.strokeStyle = PAL.outline;
  g.lineWidth = w + 1.6;
  g.beginPath();
  g.moveTo(a.x, a.y);
  g.lineTo(b.x, b.y);
  g.stroke();
  g.strokeStyle = color;
  g.lineWidth = w;
  g.stroke();
}

function poly(g, pts, fill, outline = true) {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  if (outline) {
    g.strokeStyle = PAL.outline;
    g.lineWidth = 0.9;
    g.stroke();
  }
}

function blob(g, x, y, rx, ry, fill, outline = true) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
  if (outline) {
    g.strokeStyle = PAL.outline;
    g.lineWidth = 0.9;
    g.stroke();
  }
}

function line(g, x1, y1, x2, y2, w, color) {
  g.lineCap = "round";
  g.strokeStyle = color;
  g.lineWidth = w;
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
}

// Two-bone arm: the elbow bends down / back
function elbowFor(s, h, len) {
  const dx = h.x - s.x;
  const dy = h.y - s.y;
  const d = Math.hypot(dx, dy) || 1;
  if (d >= len * 2 - 0.01) return { x: s.x + dx / 2, y: s.y + dy / 2 };
  const k = Math.sqrt(len * len - (d / 2) * (d / 2));
  const mx = s.x + dx / 2;
  const my = s.y + dy / 2;
  let nx = -dy / d;
  let ny = dx / d;
  if (ny < 0 || (Math.abs(ny) < 0.2 && nx > 0)) {
    nx = -nx;
    ny = -ny;
  }
  return { x: mx + nx * k, y: my + ny * k };
}

// A sheet: rows x cols frames of fw x fh; paint(g, row, col) paints one
// frame facing right at half size, (0, 0) at the feet; it returns false for
// an empty cell. Left rows (1, 4, 6) are the right ones mirrored.
function buildHeroSheet(fw, fh, rows, cols, paint) {
  const hw = fw / 2;
  const hh = fh / 2;
  const tmp = artCanvas(hw, hh);
  const tg = tmp.getContext("2d");
  const sheet = artCanvas(fw * cols, fh * rows);
  const sg = sheet.getContext("2d");
  sg.imageSmoothingEnabled = false;
  for (let r = 0; r < rows; r++) {
    const left = r === 1 || r === 4 || r === 6;
    const right = left ? r + 1 : r;
    for (let c = 0; c < cols; c++) {
      tg.setTransform(1, 0, 0, 1, 0, 0);
      tg.clearRect(0, 0, hw, hh);
      tg.translate(hw / 2, (fh - 7) / 2);
      if (paint(tg, right, c) === false) continue;
      crispAlpha(tmp);
      sg.save();
      if (left) {
        sg.translate(c * fw + fw, r * fh);
        sg.scale(-1, 1);
        sg.drawImage(tmp, 0, 0, hw, hh, 0, 0, fw, fh);
      } else sg.drawImage(tmp, 0, 0, hw, hh, c * fw, r * fh, fw, fh);
      sg.restore();
    }
  }
  return sheet;
}

// The stand-in art for an IC (an art spec like CHARACTERS[id].art, its
// sheet painted on first use into IMG[spec.img]), or null for an IC that
// has none
function fallbackArt(id) {
  const make = FALLBACK_ART[id];
  if (!make) return null;
  let spec = ICART.sheets[id];
  if (!spec) {
    spec = ICART.sheets[id] = make.spec;
    IMG[spec.img] = buildHeroSheet(spec.fw, spec.fh, spec.rows, 6, make.paint);
  }
  return spec;
}

// ============================================================= CHROME ======
// Legs: [back, front], each [thigh, shin] angles from straight down
// (+ toward the facing). Grip: the rear hand on the hammer (from the feet);
// th: the haft's direction from the grip to the head.
const C_STAND = [[-0.12, 0.02], [0.14, -0.02]];
const C_BRACE = [[-0.38, -0.08], [0.36, 0.12]];
const C_LUNGE = [[-0.55, -0.12], [0.62, 0.02]];
const C_AIR = [[-0.35, -1.25], [0.55, -0.45]];
const C_RUN = [
  [[-0.45, -1.1], [0.55, 0.2]],
  [[-0.1, -1.3], [0.2, 0.05]],
  [[0.55, 0.2], [-0.45, -1.1]],
  [[0.2, 0.05], [-0.1, -1.3]],
];
const CHROME_POSES = {
  idle: { lean: 0.02, legs: C_STAND, grip: [6, -33], th: -2.3 },
  air: { lean: 0.06, legs: C_AIR, grip: [7, -35], th: -2.1, air: true },
  windup: { lean: -0.16, crouch: 1, legs: C_BRACE, grip: [-3, -32], th: 2.85 },
  overhead: { lean: -0.04, legs: C_BRACE, grip: [3, -45], th: -2.45 },
  smash: { lean: 0.36, crouch: 4, legs: C_LUNGE, grip: [21, -25], th: 0.84 },
  recover: { lean: 0.16, crouch: 2, legs: C_LUNGE, grip: [12, -29], th: -0.42 },
};
const HAFT = 26; // half-size units from the grip to the head

function chromePose(row, col) {
  if (row === 4 || row === 5) return [CHROME_POSES.windup, CHROME_POSES.overhead, CHROME_POSES.smash, CHROME_POSES.recover][col] || null;
  if (col === 5) return CHROME_POSES.air;
  if (col < 4 && row !== 0 && row !== 3) return Object.assign({}, CHROME_POSES.idle, { lean: 0.12, legs: C_RUN[col], bob: col % 2 ? -0.6 : 0.4 });
  const look = row === 3 && col === 0;
  return Object.assign({}, CHROME_POSES.idle, { look });
}

function paintChrome(g, row, col) {
  const pose = chromePose(row, col);
  if (!pose) return false;
  const crouch = (pose.crouch || 0) + (pose.bob || 0);
  const hip = { x: 0, y: -22 + crouch };
  const lean = pose.lean;
  const knee = (h, a) => ({ x: h.x + Math.sin(a) * 11, y: h.y + Math.cos(a) * 11 });
  const legs = pose.legs.map(([a, b], i) => {
    const h = { x: hip.x + (i ? 3 : -3), y: hip.y };
    const k = knee(h, a);
    return { h, k, f: knee(k, b) };
  });
  // stand on the lower foot (unless airborne)
  const drop = pose.air ? -6 : -Math.max(legs[0].f.y, legs[1].f.y);
  g.translate(0, drop);
  // torso space -> frame space
  const T = (x, y) => ({ x: hip.x + x * Math.cos(lean) - y * Math.sin(lean), y: hip.y + x * Math.sin(lean) + y * Math.cos(lean) });
  const shB = T(-8, -15);
  const shF = T(8, -15);
  const dir = { x: Math.cos(pose.th), y: Math.sin(pose.th) };
  const grip = { x: pose.grip[0], y: pose.grip[1] - drop };
  const handF = { x: grip.x + dir.x * 8, y: grip.y + dir.y * 8 };
  const head = { x: grip.x + dir.x * HAFT, y: grip.y + dir.y * HAFT };

  const leg = (L, dark) => {
    limb(g, L.h, L.k, 6.2, dark ? PAL.pants : PAL.pantsL);
    limb(g, L.k, L.f, 5.4, dark ? PAL.chromeDD : PAL.chromeD); // chrome greaves
    blob(g, L.k.x, L.k.y, 2.6, 2.4, dark ? PAL.chromeD : PAL.chrome); // knee plate
    poly(g, [[L.f.x - 3.2, L.f.y - 2.6], [L.f.x + 4.6, L.f.y - 2.6], [L.f.x + 5.2, L.f.y + 0.6], [L.f.x - 3.4, L.f.y + 0.6]], PAL.boot); // boot
    line(g, L.f.x - 2.6, L.f.y + 0.2, L.f.x + 4.4, L.f.y + 0.2, 0.9, PAL.mag);
  };
  const arm = (s, h, dark) => {
    const e = elbowFor(s, h, 9);
    limb(g, s, e, 5.4, dark ? PAL.chromeD : PAL.chrome);
    limb(g, e, h, 4.8, dark ? PAL.chromeDD : PAL.chromeD);
    line(g, s.x, s.y + 1, e.x, e.y, 0.8, PAL.mag); // the glowing seam
    blob(g, h.x, h.y, 2.6, 2.4, dark ? PAL.chromeDD : PAL.chromeD); // gauntlet
    poly(g, [[h.x - 1, h.y - 2.4], [h.x + 0.5, h.y - 4.4], [h.x + 1.5, h.y - 2.2]], PAL.chromeL); // knuckle spike
  };
  const pauldron = (s, dark) => {
    blob(g, s.x, s.y + 0.5, 5.2, 4.2, dark ? PAL.chromeD : PAL.chrome);
    const spikes = [[-3.4, -2.6, -5.6, -7.4], [0, -3.6, 0, -9], [3.4, -2.6, 5.6, -7.4]];
    spikes.forEach(([x, y, tx, ty]) => poly(g, [[s.x + x - 1.3, s.y + y + 0.8], [s.x + tx, s.y + ty], [s.x + x + 1.3, s.y + y + 0.8]], dark ? PAL.chrome : PAL.chromeL));
    line(g, s.x - 3.6, s.y + 2.6, s.x + 3.6, s.y + 2.6, 0.8, PAL.mag);
  };

  leg(legs[0], true);
  arm(shB, grip, true);
  pauldron(shB, true);
  // torso: a broad armored vest over a chrome core
  const tp = [[-7.5, 1], [7.5, 1], [6.5, -5], [11, -13.5], [9, -17], [-9, -17], [-11, -13.5], [-6.5, -5]].map(([x, y]) => T(x, y));
  poly(g, tp.map((p) => [p.x, p.y]), PAL.vest);
  const plate = [[-4, -15], [4, -15], [3, -6], [-3, -6]].map(([x, y]) => T(x, y));
  poly(g, plate.map((p) => [p.x, p.y]), PAL.vestL, false);
  const seamA = T(0, -16);
  const seamB = T(0, -2);
  line(g, seamA.x, seamA.y, seamB.x, seamB.y, 0.9, PAL.mag);
  const b1 = T(-7.5, -0.5);
  const b2 = T(7.5, -0.5);
  line(g, b1.x, b1.y, b2.x, b2.y, 2.2, PAL.outline); // belt
  const buckle = T(1, -0.5);
  blob(g, buckle.x, buckle.y, 1.5, 1.2, PAL.mag, false);
  leg(legs[1], false);
  // head: shaved sides, a platinum spiked crop, a chrome jaw, one magenta eye
  const neck = T(0.5, -18.5);
  const hc = T(1.2, -23.5);
  limb(g, neck, hc, 4.6, PAL.skinD);
  blob(g, hc.x, hc.y, 4.3, 4.9, PAL.skin);
  const up = pose.look ? -0.5 : 0;
  poly(g, [[hc.x + 0.5, hc.y + 1.4], [hc.x + 4.4, hc.y + 1.1 + up], [hc.x + 3.6, hc.y + 4.2], [hc.x - 0.2, hc.y + 4.4]], PAL.chrome); // jaw plate
  line(g, hc.x + 1.4, hc.y - 1.2 + up, hc.x + 4.4, hc.y - 1.4 + up * 2, 1.2, PAL.mag); // the eye
  blob(g, hc.x - 1.6, hc.y + 0.2, 1.3, 1.3, PAL.chromeD, false); // the implant
  for (let i = 0; i < 5; i++) {
    const bx = hc.x - 3.2 + i * 1.7;
    const by = hc.y - 3.6 + Math.abs(i - 2) * 0.5;
    poly(g, [[bx - 1.2, by + 0.6], [bx + (i - 2) * 0.5 - 0.6, by - 4.2 - (i === 2 ? 0.8 : 0) + up], [bx + 1.2, by + 0.6]], i % 2 ? PAL.hairD : PAL.hair);
  }
  // the hammer: a long haft, a heavy head across it with a magenta core
  limb(g, { x: grip.x - dir.x * 3, y: grip.y - dir.y * 3 }, head, 2.2, PAL.haft);
  g.save();
  g.translate(head.x, head.y);
  g.rotate(pose.th);
  poly(g, [[-4.5, -7.5], [4.5, -7.5], [4.5, 7.5], [-4.5, 7.5]], PAL.chromeD);
  poly(g, [[-3.5, -6.5], [3.5, -6.5], [3.5, 6.5], [-3.5, 6.5]], PAL.chrome, false);
  poly(g, [[-4.8, -7.8], [4.8, -7.8], [3.8, -5.4], [-3.8, -5.4]], PAL.chromeL, false);
  line(g, -2.2, -4.5, -2.2, 4.5, 1.1, PAL.chromeDD); // pistons
  line(g, 2.2, -4.5, 2.2, 4.5, 1.1, PAL.chromeDD);
  line(g, 0, -5.5, 0, 5.5, 1.4, PAL.mag); // the core
  g.restore();
  arm(shF, handF, false);
  pauldron(shF, false);
  return true;
}

// ============================================================== FLYER ======
// The skiff: a gunmetal hull with an amber stripe, an open cockpit (her helmet,
// goggles and scarf), a burner pod under each end and stubby struts.
const FLYER_SCALE = 1.3;
const FLYER_POSES = {
  idle: { tilt: 0, lift: 0, struts: 1 },
  air: { tilt: 0.05, lift: 0, struts: 0.4, air: true },
  rise: { tilt: -0.3, lift: 0, struts: 0.3, air: true },
  dive: { tilt: 1.15, lift: 0, struts: 0.2, air: true },
  slam: { tilt: 0, lift: 0, struts: 1.3, squash: 0.82 },
  recover: { tilt: -0.08, lift: 1, struts: 1 },
};

function flyerPaintPose(row, col) {
  if (row === 6 || row === 7) return [FLYER_POSES.rise, FLYER_POSES.dive, FLYER_POSES.slam, FLYER_POSES.recover][col] || null;
  if (row === 4 || row === 5) return col < 4 ? Object.assign({}, FLYER_POSES.idle, { lift: 1, command: [0.4, 1, 1, 0.5][col], flash: col === 2 }) : null;
  if (col === 5) return FLYER_POSES.air;
  if (col < 4 && row !== 0 && row !== 3) return { tilt: 0.14, lift: 2 + (col % 2), struts: 0.55 };
  return Object.assign({}, FLYER_POSES.idle, { look: row === 3 && col === 0 });
}

function paintFlyer(g, row, col) {
  const pose = flyerPaintPose(row, col);
  if (!pose) return false;
  g.save();
  g.scale(FLYER_SCALE, FLYER_SCALE); // (a human-sized craft)
  g.translate(0, -(pose.lift || 0) - (pose.air ? 3 : 0));
  if (pose.squash) g.scale(1.08, pose.squash);
  // everything tilts about the craft's middle, 13 units up (half size)
  g.translate(0, -13);
  g.rotate(pose.tilt);
  // landing skids: down to the floor when it stands, tucked in the air
  const k = pose.struts;
  [-11, 11].forEach((x) => {
    const fx = x + Math.sign(x) * (k > 1 ? 3 : 1.5);
    const fy = 4 + 9 * Math.min(k, 1.1);
    line(g, x, 3.5, fx, fy, 1.7, PAL.gunD);
    line(g, fx - 2.6, fy, fx + 2.6, fy, 1.6, PAL.gun);
  });
  // the burner pods under the hull (the flames are drawn live, flyer.js)
  [-9, 9].forEach((x) => {
    poly(g, [[x - 3.3, 1], [x + 3.3, 1], [x + 2.4, 9.2], [x - 2.4, 9.2]], PAL.gunD);
    line(g, x - 2, 9.4, x + 2, 9.4, 1.3, PAL.amberD);
  });
  // the hull: a sleek skiff, nose forward, a tail fin, an amber stripe
  poly(g, [[-14, -6], [-20, -13.5], [-16.8, -13.5], [-10.5, -6]], PAL.amber); // fin
  poly(g, [[21, -1], [13, -6], [-12, -6], [-20, -7.5], [-21, -1], [-17, 4], [17, 3]], PAL.gun);
  poly(g, [[19, -1.4], [12.5, -5.2], [-12, -5.2], [-18.5, -6], [-19.5, -2]], PAL.gunL, false);
  line(g, -18, 0.6, 18.5, 0.6, 1.3, PAL.amber);
  line(g, 4, -1, 4, 2.6, 0.7, PAL.gunD); // panel lines
  line(g, -8, -1, -8, 3, 0.7, PAL.gunD);
  // the open cockpit and the pilot: scarf, flight jacket, helmet, goggles
  poly(g, [[7, -6], [-7, -6], [-6, -2.5], [6, -2.5]], PAL.gunD, false);
  const wave = Math.sin(col * 1.7) * 1.1;
  poly(g, [[-2, -11.5], [-10, -12 + wave], [-12.5, -10.5 + wave], [-2.5, -10]], PAL.amber); // scarf
  poly(g, [[-3.4, -6], [3.6, -6], [3, -12.2], [-2.8, -12.2]], PAL.jacket); // torso
  line(g, -2.6, -11.6, 2.8, -11.6, 1.1, PAL.jacketL); // collar
  if (pose.command) {
    // "drones, fire!": an arm thrown forward, a signal light on the glove
    const ax = 2.5 + 8 * pose.command;
    const ay = -11 - 4 * pose.command;
    line(g, 2, -10.5, ax, ay, 2, PAL.jacketL);
    blob(g, ax, ay, 1.4, 1.4, pose.flash ? "#ffffff" : PAL.glass, false);
  } else line(g, 2, -9.5, 7.5, -7.5, 1.8, PAL.jacketL); // hands on the stick
  const hy = -15.5 - (pose.look ? 0.6 : 0);
  blob(g, 0.3, hy, 3.7, 3.5, PAL.amber); // helmet
  poly(g, [[0.2, hy + 0.2], [3.9, hy + 0.2], [3.6, hy + 3.2], [0.6, hy + 3.5]], PAL.flyerSkin, false); // face
  line(g, -2.6, hy - 1.4, 2.4, hy - 2.8, 0.9, "#ffffff"); // helmet stripe
  const gy = hy + 0.3 + (pose.look ? -0.8 : 0);
  line(g, 0.8, gy, 4.3, gy, 1.9, PAL.outline); // goggles
  line(g, 1.6, gy, 3.9, gy, 1.1, PAL.glass);
  poly(g, [[7, -6], [9.4, -11.5], [11, -11], [9.2, -5.6]], "rgba(127,233,255,0.8)", false); // windscreen
  g.restore();
  return true;
}

// The two art specs (like CHARACTERS[id].art) and their painters. Wider
// frames than the contract's 80: the hammer reaches far, the craft is long.
const FALLBACK_ART = {
  chrome: { spec: { img: "chromeStandIn", fw: 192, fh: 144, rows: 6, idle: 4, air: 5, fx: { hammer: [80, -10] } }, paint: paintChrome },
  flyer: { spec: { img: "flyerStandIn", fw: 144, fh: 144, rows: 8, idle: 4, air: 5, fx: { burners: [[-23, -10], [23, -10]], dock: [-31, -52] }, stomp: { rows: [6, 7] } }, paint: paintFlyer },
};

// ============================================================== Drones =====
// 5 frames of 32x24, facing right: hover, hover (blink), firing, damaged, docked
function fallbackDroneSheet() {
  if (ICART.drones) return ICART.drones;
  const c = artCanvas(32 * 5, 24);
  const g = c.getContext("2d");
  for (let f = 0; f < 5; f++) {
    g.setTransform(1, 0, 0, 1, f * 32, 0);
    const docked = f === 4;
    // rotors (a blur on top), folded when docked
    if (!docked) {
      line(g, 5, 5, 27, 5, 1.6, "rgba(220,225,240,0.75)");
      line(g, 15, 5, 15, 8, 1.6, PAL.gunD);
    }
    poly(g, [[6, 10], [10, 7], [22, 7], [26, 11], [23, 16], [9, 16]], f === 3 ? "#3e3a44" : PAL.gun);
    poly(g, [[9, 9], [11, 8], [21, 8], [23, 10]], PAL.gunL, false);
    line(g, 8, 13, 24, 13, 1.2, PAL.amber); // the stripe
    line(g, 24, 15, 29, 15, 1.8, PAL.gunD); // the gun
    const eye = f === 1 ? PAL.amberD : docked ? PAL.glass : "#fff0c2";
    blob(g, 22, 11, 2, 2, eye, false);
    if (f === 2) {
      poly(g, [[29, 15], [32, 12], [31, 15], [32, 18]], "#fff3b0", false); // the muzzle flash
    }
    if (f === 3) {
      line(g, 12, 8, 15, 12, 0.9, PAL.outline); // cracks and sparks
      blob(g, 7, 7, 1.1, 1.1, "#ffb02e", false);
      blob(g, 25, 6, 0.9, 0.9, "#ff5a3c", false);
    }
  }
  crispAlpha(c);
  return (ICART.drones = c);
}

// ====================================================== Busts, portraits ====
// A pixel-art head and shoulders, 96x120 (the select shows pixel art at whole
// device-pixel scales): Chrome's crop, chrome jaw and spiked pauldrons;
// Flyer's helmet, goggles up, headset and scarf. Lit in the IC's colour.
function icFallbackBust(id) {
  if (!FALLBACK_ART[id]) return null;
  if (ICART.busts[id]) return ICART.busts[id];
  const c = artCanvas(96, 120);
  const g = c.getContext("2d");
  if (id === "chrome") paintChromeBust(g);
  else paintFlyerBust(g);
  crispAlpha(c);
  return (ICART.busts[id] = c);
}

function paintChromeBust(g) {
  // shoulders: the vest, huge spiked pauldrons
  poly(g, [[14, 120], [18, 92], [34, 82], [62, 82], [78, 92], [82, 120]], PAL.vest);
  poly(g, [[38, 84], [58, 84], [55, 120], [41, 120]], PAL.vestL, false);
  line(g, 48, 86, 48, 120, 1.6, PAL.mag);
  [[18, 92, -1], [78, 92, 1]].forEach(([x, y, s]) => {
    blob(g, x, y, 15, 11, s > 0 ? PAL.chrome : PAL.chromeD);
    [[-9, -5, -13, -19], [0, -8, 1 * s, -24], [9, -5, 13, -19]].forEach(([dx, dy, tx, ty]) => poly(g, [[x + dx - 3, y + dy + 2], [x + tx, y + ty], [x + dx + 3, y + dy + 2]], PAL.chromeL));
    line(g, x - 10, y + 6, x + 10, y + 6, 1.4, PAL.mag);
  });
  // neck and head
  poly(g, [[38, 86], [58, 86], [56, 66], [40, 66]], PAL.skinD);
  blob(g, 48, 50, 16, 19, PAL.skin);
  // a chrome plate along her jaw (her right), bolted on; a set mouth
  poly(g, [[50, 54], [63, 49], [62, 60], [55, 67], [48, 69], [48, 63]], PAL.chrome);
  poly(g, [[52, 55], [61, 51], [60, 56], [52, 59]], PAL.chromeL, false);
  blob(g, 59, 58, 1.2, 1.2, PAL.chromeDD, false);
  blob(g, 53, 64, 1.2, 1.2, PAL.chromeDD, false);
  line(g, 41, 62, 48, 61.5, 1.6, PAL.skinD); // the mouth
  line(g, 40, 67, 47, 68, 1, PAL.skinD); // the chin
  // eyes: one natural, one magenta optic
  line(g, 38, 46, 45, 46, 2.4, PAL.outline);
  line(g, 51, 46, 59, 45, 3, PAL.mag);
  line(g, 52, 46, 58, 45, 1.2, PAL.magL);
  line(g, 37, 42, 45, 43, 1.4, PAL.skinD); // brows
  line(g, 51, 43, 59, 41, 1.4, PAL.skinD);
  blob(g, 33, 50, 2.6, 3.4, PAL.chromeD); // implant at the temple
  // the platinum crop, spiked up the middle, the sides shaved
  for (let i = 0; i < 7; i++) {
    const x = 36 + i * 4;
    const h = 14 + (3 - Math.abs(i - 3)) * 3;
    poly(g, [[x - 4, 36], [x + (i - 3) * 0.8, 36 - h], [x + 4, 36]], i % 2 ? PAL.hairD : PAL.hair);
  }
  poly(g, [[33, 38], [63, 38], [60, 32], [36, 32]], PAL.hair);
  // magenta rim light down her right
  line(g, 64, 40, 63, 62, 1.4, "rgba(255,79,216,0.9)");
}

function paintFlyerBust(g) {
  // flight jacket, collar, scarf
  poly(g, [[16, 120], [20, 94], [36, 86], [60, 86], [76, 94], [80, 120]], PAL.jacket);
  poly(g, [[36, 86], [48, 100], [60, 86], [56, 84], [48, 92], [40, 84]], PAL.jacketL);
  poly(g, [[30, 88], [66, 88], [62, 96], [34, 96]], PAL.amber);
  poly(g, [[30, 92], [20, 104], [26, 106], [36, 96]], PAL.amberD);
  line(g, 24, 104, 30, 120, 1.4, PAL.gunD); // straps
  line(g, 72, 104, 66, 120, 1.4, PAL.gunD);
  // neck, face, a strand of dark hair under the helmet
  poly(g, [[42, 88], [54, 88], [53, 72], [43, 72]], "#c78d70");
  blob(g, 48, 58, 13, 16, PAL.flyerSkin);
  poly(g, [[35, 54], [37, 70], [40, 64], [39, 52]], "#2a1d2b");
  // eyes, a grin
  blob(g, 43, 58, 1.8, 2.2, PAL.outline, false);
  blob(g, 54, 58, 1.8, 2.2, PAL.outline, false);
  line(g, 44, 66, 52, 65, 1.4, "#8a4a3a");
  line(g, 40, 53, 46, 54, 1.2, "#5a3a2a"); // brows
  line(g, 51, 54, 57, 52, 1.2, "#5a3a2a");
  // the helmet: amber shell, a white stripe, goggles pushed up on it
  poly(g, [[33, 54], [32, 42], [38, 32], [48, 29], [58, 32], [64, 42], [63, 54], [58, 48], [38, 48]], PAL.amber);
  line(g, 40, 34, 56, 33, 2, "#ffffff");
  poly(g, [[33, 46], [63, 46], [62, 51], [34, 51]], PAL.gunD);
  blob(g, 41, 48, 5, 4, PAL.glass);
  blob(g, 55, 48, 5, 4, PAL.glass);
  blob(g, 40, 47, 1.6, 1.2, "#ffffff", false);
  blob(g, 54, 47, 1.6, 1.2, "#ffffff", false);
  // the headset and its mic
  blob(g, 34, 60, 3.5, 5, PAL.gun);
  line(g, 34, 64, 42, 69, 1.4, PAL.gunD);
  blob(g, 42, 69, 1.4, 1.4, PAL.amber, false);
  // amber rim light down her left
  line(g, 31, 44, 33, 64, 1.4, "rgba(255,176,46,0.9)");
}

// The HUD portrait (64x64 like portraits3.png's cells): the bust's head on a
// dark backdrop in the IC's colour, framed like the others
function icFallbackPortrait(id) {
  if (!FALLBACK_ART[id]) return null;
  if (ICART.portraits[id]) return ICART.portraits[id];
  const ch = CHARACTERS[id];
  const c = artCanvas(64, 64);
  const g = c.getContext("2d");
  g.fillStyle = "#0d0619";
  g.fillRect(0, 0, 64, 64);
  const grad = g.createRadialGradient(32, 40, 4, 32, 40, 40);
  grad.addColorStop(0, `rgba(${hexRgbOf(ch.color)},0.45)`);
  grad.addColorStop(1, "rgba(13,6,25,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  for (let y = 1; y < 64; y += 3) {
    g.fillStyle = "rgba(255,255,255,0.04)";
    g.fillRect(0, y, 64, 1);
  }
  g.imageSmoothingEnabled = false;
  g.drawImage(icFallbackBust(id), 16, 18, 64, 64, 2, 2, 60, 60);
  g.strokeStyle = ch.color;
  g.lineWidth = 2;
  g.strokeRect(1, 1, 62, 62);
  return (ICART.portraits[id] = c);
}

// The face from the stand-in bust, full bleed (the select's tiles and the
// DATABASE, where the painted busts show their faces): `grow` widens the
// square round the face, like bustFaceArt's (1: the head, 1.7: head and shoulders)
function icFallbackFace(id, size, grow = 1) {
  const bust = icFallbackBust(id);
  if (!bust) return null;
  const c = artCanvas(size, size);
  c.className = "codex-sprite";
  const side = Math.min(96, 48 * grow);
  const cx = 48;
  const cy = Math.min(120 - side / 2, 46 + (side - 48) * 0.45);
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = false;
  g.drawImage(bust, cx - side / 2, cy - side / 2, side, side, 0, 0, size, size);
  return c;
}

const hexRgbOf = (hex) => {
  const n = parseInt(String(hex).replace("#", "").slice(0, 6), 16) || 0;
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
};

// Is cell `cell` of a portrait sheet there? (portraits3.png has 3 cells until
// the new ICs' are appended)
const portraitCellReady = (sheet, size, cell) => isReady(IMG[sheet]) && (IMG[sheet].naturalWidth || IMG[sheet].width) >= (cell + 1) * size;
// The IC whose HUD portrait is cell `cell`
const icOfPortrait = (cell) => CHARACTER_ORDER.find((id) => CHARACTERS[id].portrait === cell);
