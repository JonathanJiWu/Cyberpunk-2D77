"use strict";
// =============================================================================
// The city (v3.3): the neon canyon behind the action, and how the world you
// stand on looks.
//   Backdrop: three layers of pixel art made by tools/art_city.py, far to
//   near (img/city-far.png, city-towers.png, city-canyon.png: one source
//   pixel is 2x2 game pixels). Each scrolls with the camera at its own rate,
//   sideways and up, and is drawn at whole device pixels without smoothing,
//   only the part on screen (a plain copy: no per-frame gradients, scaling
//   filters or new canvases). Its animated bits (screens, flickering signs,
//   blinking lights) sit where js/cityart.js says. Flying traffic runs
//   between the layers.
//   Performance mode: the same layers (they are cheap copies), without the
//   animated bits, the traffic or the drizzle.
// =============================================================================

loadImage("cityFar", "img/city-far.png"); // 1200x600, opaque, not repeated
loadImage("cityTowers", "img/city-towers.png"); // 1280x700, tiles sideways
loadImage("cityCanyon", "img/city-canyon.png"); // 1280x850, tiles sideways

// f: how fast a layer moves with the camera (both ways); the bottom of each
// image sits on the bottom of the screen while you're on the street.
const CITY_LAYERS = [
  { key: "far", img: "cityFar", f: 0.1, wrap: false },
  { key: "towers", img: "cityTowers", f: 0.3, wrap: true },
  { key: "canyon", img: "cityCanyon", f: 0.6, wrap: true },
];
const CITY_PX = 2; // game pixels per source pixel

// Where a layer is drawn this frame, in device pixels (written into L.at)
function cityLayerAt(L, m) {
  const img = IMG[L.img];
  const k = m.a; // device pixels per game pixel (render scale)
  const tw = img.naturalWidth * CITY_PX;
  const th = img.naturalHeight * CITY_PX;
  let x = -camera.x * L.f;
  if (L.wrap) x = -((camera.x * L.f) % tw);
  const y = H - th - camera.y * L.f;
  const at = L.at || (L.at = { x: 0, y: 0, s: 0, tw: 0 });
  at.x = Math.round(m.e + x * k);
  at.y = Math.round(m.f + y * k);
  at.s = CITY_PX * k;
  at.tw = Math.round(tw * k);
  return at;
}

// Copy the on-screen part of an image placed at device (dx, dy), each source
// pixel s device pixels wide (the canvas transform must be the identity)
function cityBlit(img, dx, dy, s) {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const sx0 = Math.max(0, Math.floor(-dx / s));
  const sy0 = Math.max(0, Math.floor(-dy / s));
  const sx1 = Math.min(iw, Math.ceil((canvas.width - dx) / s));
  const sy1 = Math.min(ih, Math.ceil((canvas.height - dy) / s));
  if (sx1 <= sx0 || sy1 <= sy0) return;
  const x0 = Math.round(dx + sx0 * s);
  const y0 = Math.round(dy + sy0 * s);
  ctx.drawImage(img, sx0, sy0, sx1 - sx0, sy1 - sy0, x0, y0, Math.round(dx + sx1 * s) - x0, Math.round(dy + sy1 * s) - y0);
}

function drawCityLayer(L, m, time, lite) {
  const img = IMG[L.img];
  if (!isReady(img)) return false;
  const at = cityLayerAt(L, m);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  if (L.wrap) for (let x = at.x; x < canvas.width; x += at.tw) cityBlit(img, x, at.y, at.s);
  else cityBlit(img, at.x, at.y, at.s);
  if (!lite) drawCityAnim(L, at, time);
  ctx.restore();
  return true;
}

// ------------------------------------------------------ Animated bits -------
// A cheap repeatable "random" number from two integers (0..1)
function cityHash(a, b) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// The screens, flickering signs and blinking lights of one layer (device
// space; at: where the layer is this frame)
function drawCityAnim(L, at, time) {
  const art = typeof CITY_ART !== "undefined" && CITY_ART[L.key];
  if (!art) return;
  const s = at.s;
  const cw = canvas.width;
  const ch = canvas.height;
  const copies = L.wrap ? Math.ceil((cw - at.x) / at.tw) : 1;
  for (let c = 0; c < copies; c++) {
    const ox = at.x + c * at.tw;
    // Flicker: now and then a sign browns out for a moment
    const slot = Math.floor(time * 7);
    for (let i = 0; i < art.flicker.length; i++) {
      const r = art.flicker[i];
      const x = ox + r[0] * s;
      const y = at.y + r[1] * s;
      if (x > cw || y > ch || x + r[2] * s < 0 || y + r[3] * s < 0) continue;
      const h = cityHash(i * 31 + L.f * 100, slot);
      if (h > 0.93) {
        ctx.fillStyle = h > 0.97 ? "rgba(6,3,16,0.8)" : "rgba(6,3,16,0.45)";
        ctx.fillRect(x, y, r[2] * s, r[3] * s);
      }
    }
    // Blinking aircraft lights on the masts
    const on = Math.sin(time * 3) > 0;
    if (!on) {
      ctx.fillStyle = "#2a0a18";
      for (const b of art.blinks) {
        const x = ox + b[0] * s;
        const y = at.y + b[1] * s;
        if (x > -s && x < cw && y > -s && y < ch) ctx.fillRect(x, y, s, s);
      }
    }
    // Screens: a bright bar sweeps down each picture, the news crawls along the bottom
    const ticker = cityStruct.ticker;
    for (let i = 0; i < art.screens.length; i++) {
      const r = art.screens[i];
      const x = ox + r[0] * s;
      const y = at.y + r[1] * s;
      const w = r[2] * s;
      const h = r[3] * s;
      if (x > cw || y > ch || x + w < 0 || y + h < 0) continue;
      const t = (time * 0.35 + i * 0.37) % 1;
      ctx.fillStyle = "rgba(255,255,255,0.13)";
      ctx.fillRect(x, y + Math.floor((t * (h - 7 * s)) / s) * s, w, 2 * s);
      if (!ticker) continue;
      const band = y + h - 6 * s;
      ctx.fillStyle = "#0a0618";
      ctx.fillRect(x, band, w, 6 * s);
      let sx = Math.floor(time * 16 + i * 97) % ticker.width;
      let dx = x;
      for (let left = r[2]; left > 0; ) {
        const n = Math.min(left, ticker.width - sx);
        ctx.drawImage(ticker, sx, 0, n, 6, dx, band + s, n * s, 6 * s);
        dx += n * s;
        left -= n;
        sx = 0;
      }
    }
  }
}

// What the screens' tickers say (then Verity's headlines and the Bureau's
// announcements: CITY_TEXT in database.js)
const CITY_TICKER = " VERITY NEWS: ALL IS WELL // GOLDHORN +12% // STAY CALM. STAY INSIDE. // CURFEW AT 22:00 // CLEAN AIR, NOW 20% OFF // WAKE UP // THE BOARD THANKS YOU // " + CITY_TEXT.headlines.concat(CITY_TEXT.calm).join(" // ") + " // ";

// -------------------------------------------------------------- Backdrop ----
// Flying traffic lanes between the layers. y: the lane's height on screen
// while you're on the street (it sinks with the layers as you climb);
// parallax: how fast it moves with the camera; kind: aero (img/aerodyne.png),
// taxi, police or hauler (city-props.png). Lanes 0-2 fly behind the towers,
// 3-5 between the towers and the canyon, 6 in front of the canyon.
const TRAFFIC = [
  { y: 150, speed: 170, parallax: 0.18, scale: 0.7, count: 3, kind: "aero", alpha: 0.6 },
  { y: 300, speed: -210, parallax: 0.18, scale: 0.6, count: 3, kind: "taxi", alpha: 0.55 },
  { y: -170, speed: 150, parallax: 0.2, scale: 0.7, count: 2, kind: "hauler", alpha: 0.6 },
  { y: 460, speed: 320, parallax: 0.45, scale: 1.2, count: 2, kind: "aero", alpha: 0.9 },
  { y: 330, speed: -280, parallax: 0.45, scale: 1.1, count: 2, kind: "police", alpha: 0.9 },
  { y: -80, speed: 240, parallax: 0.45, scale: 1.2, count: 2, kind: "hauler", alpha: 0.85 },
  { y: 120, speed: -420, parallax: 0.8, scale: 1.6, count: 1, kind: "taxi", alpha: 1 },
];
// where a car's headlight and tail light are (share of its width / height)
const TRAFFIC_LIGHTS = { aero: [0.95, 0.45, 0.02, 0.5], taxi: [0.98, 0.58, 0.04, 0.58], police: [0.98, 0.58, 0.04, 0.58], hauler: [0.99, 0.62, 0.02, 0.76] };

function drawParallax(time) {
  const lite = perfMode(); // Performance mode: no traffic, drizzle or animated bits
  const m = ctx.getTransform();
  // (above the far layer's sky, if the camera ever goes higher than it reaches)
  ctx.fillStyle = "#05021a";
  ctx.fillRect(0, 0, W, H);
  drawCityLayer(CITY_LAYERS[0], m, time, lite);
  drawMoon(); // easter egg: Edgerunners
  if (!lite) drawTraffic(time, 0, 3);
  drawCityLayer(CITY_LAYERS[1], m, time, lite);
  if (!lite) drawTraffic(time, 3, 6);
  drawCityLayer(CITY_LAYERS[2], m, time, lite);
  if (!lite) {
    drawTraffic(time, 6, 7);
    drawDrizzle(time);
  }
}

// Flying cars on traffic lanes between the backdrop layers
function drawTraffic(time, from, to) {
  for (let l = from; l < to; l++) {
    const lane = TRAFFIC[l];
    const span = W + 800;
    const y = lane.y - camera.y * lane.parallax;
    const big = lane.kind === "hauler";
    const w = (big ? 112 : 64) * lane.scale;
    const h = (big ? 34 : 24) * lane.scale;
    if (y > H || y + h < 0) continue;
    const lights = TRAFFIC_LIGHTS[lane.kind];
    for (let i = 0; i < lane.count; i++) {
      let pos = (i * span) / lane.count + time * lane.speed - camera.x * lane.parallax + l * 377;
      pos = ((pos % span) + span) % span;
      const x = pos - 400;
      const dir = lane.speed > 0 ? 1 : -1;
      ctx.globalAlpha = lane.alpha;
      // light trail, headlight and tail light
      ctx.fillStyle = "rgba(255,47,214,0.25)";
      ctx.fillRect(dir > 0 ? x - w * 1.6 : x + w, y + h * 0.55, w * 1.6, Math.max(2, h * 0.12));
      glow(x + (dir > 0 ? w * lights[0] : w * (1 - lights[0])), y + h * lights[1], 22 * lane.scale, "rgba(160,250,255,0.7)");
      glow(x + (dir > 0 ? w * lights[2] : w * (1 - lights[2])), y + h * lights[3], 14 * lane.scale, "rgba(255,40,60,0.7)");
      let drawn;
      if (lane.kind === "aero") drawn = drawFrame(IMG.aerodyne, (Math.floor(time * 3 + i) % 2) * 64, 0, 64, 24, x, y, w, h, null, dir < 0);
      else {
        const r = CITY_PROPS[lane.kind === "police" ? "car_police" + (Math.floor(time * 6) % 2) : "car_" + lane.kind];
        drawn = !!r && drawFrame(IMG.cityProps, r[0], r[1], r[2], r[3], x, y, w, h, null, dir < 0);
      }
      if (!drawn) {
        ctx.fillStyle = "#2a2440";
        ctx.fillRect(x, y, w, h);
      }
    }
  }
  ctx.globalAlpha = 1;
}

// A light drizzle in front of the canyon (Performance mode: none; the acid
// rain has its own drops)
const DRIZZLE = Array.from({ length: 70 }, (_, i) => ({ x: (i * 977) % W, y: (i * 613) % H, v: 900 + ((i * 131) % 500), len: 14 + ((i * 37) % 22) }));
function drawDrizzle(time) {
  if (weather.amount > 0.5) return;
  ctx.strokeStyle = "rgba(190,215,255,0.16)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  const ox = -camera.x * 0.7;
  const oy = -camera.y * 0.7;
  for (const d of DRIZZLE) {
    const y = ((((d.y + time * d.v + oy) % (H + 60)) + H + 60) % (H + 60)) - 30;
    const x = (((d.x - (time * d.v) / 5 + ox) % W) + W) % W;
    ctx.moveTo(x, y);
    ctx.lineTo(x - d.len * 0.2, y + d.len);
  }
  ctx.stroke();
}

// ------------------------------------------------------------ The world ----
// What you stand on belongs to the city: shop awnings along the street, sign
// ledges and scaffolds on lattice masts, balconies and fire escapes on the
// buildings, catwalks on pylons, lifts in their shafts, hover pads. Every
// standable surface has the same bright edge (two rows: white, cyan) on top
// of its deck, so you can tell where you can stand. Each structure is built
// once into a canvas at source resolution (1 px = 2x2 game px) from the
// pieces in img/city-props.png, then drawn as one copy a frame.
loadImage("cityProps", "img/city-props.png");
const CITY_PROPS = typeof CITY_ART !== "undefined" ? CITY_ART.props.rects : {};
const CITY_CHARS = typeof CITY_ART !== "undefined" ? CITY_ART.props.chars : "";

// How the platforms from before v3.3 look (by index; new ones say so in
// config.js): [look, sign text, colour]
const CITY_OLD_LOOKS = {
  0: ["awning", "RAMEN", "#ff2fd6"],
  2: ["awning", "REPAIR", "#19f5ff"],
  3: ["awning", "CHROME", "#ffe14d"],
  7: ["awning", "NOODLES", "#19f5ff"],
  9: ["awning", "BAR", "#a05cff"],
  13: ["awning", "24H", "#39ff8a"],
  16: ["awning", "HOTEL", "#ff9b21"],
  1: ["sign", "VERITY NEWS", "#ff9b21"],
  4: ["sign", "GOLDHORN", "#ffe14d"],
  5: ["sign", "STAY CALM", "#ff2457"],
  8: ["sign", "TRUTH", "#19f5ff"],
  11: ["sign", "DUMPLINGS", "#ff4f9a"],
  15: ["sign", "ARCADE", "#a05cff"],
  20: ["sign", "SAKE", "#2fffc8"],
  24: ["sign", "VERITY", "#ff9b21"],
  29: ["sign", "OPTICS", "#3f8cff"],
  31: ["sign", "PAWN", "#39ff8a"],
  26: ["balcony"],
  28: ["balcony"],
};

function cityLook(p, i) {
  if (p.look) return p.look;
  if (p.roof) return "roof";
  if (p.ax || p.ay) return "hover";
  const old = CITY_OLD_LOOKS[i];
  return old ? old[0] : "scaffold";
}
platforms.forEach((p, i) => {
  p.cityLook = cityLook(p, i);
  const old = CITY_OLD_LOOKS[i];
  p.citySign = p.sign || (old && old[1]) || null;
  p.cityColor = p.color || (old && old[2]) || "#19f5ff";
});

// ------------------------------------------------------------- Pieces ----
function cityCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = false;
  return c;
}
function prop(g, name, dx, dy, dw, dh) {
  const r = CITY_PROPS[name];
  if (r) g.drawImage(IMG.cityProps, r[0], r[1], r[2], r[3], dx, dy, dw === undefined ? r[2] : dw, dh === undefined ? r[3] : dh);
}
// A piece repeated along x (w source px), cut off at the end
function propRow(g, name, x, y, w) {
  const r = CITY_PROPS[name];
  if (!r) return;
  for (let k = 0; k < w; k += r[2]) {
    const cw = Math.min(r[2], w - k);
    g.drawImage(IMG.cityProps, r[0], r[1], cw, r[3], x + k, y, cw, r[3]);
  }
}
// A floor of a kind (metal, grate, slab, sign, lift, hover) w source px wide
function propDeck(g, kind, x, y, w) {
  const r = CITY_PROPS["deck_" + kind];
  if (!r) return;
  const img = IMG.cityProps;
  g.drawImage(img, r[0], r[1], 4, r[3], x, y, 4, r[3]);
  for (let k = 4; k < w - 4; k += 16) {
    const cw = Math.min(16, w - 4 - k);
    g.drawImage(img, r[0] + 4, r[1], cw, r[3], x + k, y, cw, r[3]);
  }
  g.drawImage(img, r[0] + 20, r[1], 4, r[3], x + w - 4, y, 4, r[3]);
}

// Text in the game's pixel font (8x8, or the tiny 3x5), in one colour
function cityText(text, color, tiny) {
  const r = CITY_PROPS[tiny ? "font4" : "font8"];
  const cw = tiny ? 4 : 8;
  const c = cityCanvas(text.length * cw, tiny ? 6 : 8);
  const g = c.getContext("2d");
  [...text.toUpperCase()].forEach((ch, i) => {
    const k = Math.max(0, CITY_CHARS.indexOf(ch));
    g.drawImage(IMG.cityProps, r[0] + k * cw, r[1], cw, r[3], i * cw, 0, cw, r[3]);
  });
  g.globalCompositeOperation = "source-in";
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

// A neon box sign w x h (source px) with a glow, its text centred
function citySignBox(g, x, y, w, h, color, text) {
  g.save();
  g.shadowColor = color;
  g.shadowBlur = 6;
  g.fillStyle = "#0a0618";
  g.fillRect(x, y, w, h);
  g.restore();
  g.fillStyle = color;
  g.fillRect(x, y, w, 1);
  g.fillRect(x, y + h - 1, w, 1);
  g.fillRect(x, y, 1, h);
  g.fillRect(x + w - 1, y, 1, h);
  if (!text) return;
  let t = cityText(text, color, false);
  if (t.width > w - 6) t = cityText(text, color, true);
  const tx = x + Math.floor((w - t.width) / 2);
  const ty = y + Math.floor((h - t.height) / 2);
  g.save();
  g.shadowColor = color;
  g.shadowBlur = 4;
  g.drawImage(t, tx, ty);
  g.restore();
  // the hot core of the tubes: the upper half of the letters, paler
  const core = cityText(text, "#ffffff", t.height < 8);
  g.globalAlpha = 0.45;
  g.drawImage(core, 0, 0, core.width, Math.ceil(core.height / 2), tx, ty, core.width, Math.ceil(core.height / 2));
  g.globalAlpha = 1;
}

// The same canvas with a 1 px dark outline all round (1 px bigger on every
// side): what you stand on stays readable against the busy canyon
function cityOutline(c) {
  const o = cityCanvas(c.width + 2, c.height + 2);
  const g = o.getContext("2d");
  for (const [dx, dy] of [[0, 1], [2, 1], [1, 0], [1, 2], [0, 0], [2, 0], [0, 2], [2, 2]]) g.drawImage(c, dx, dy);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = "rgba(4,2,10,0.85)";
  g.fillRect(0, 0, o.width, o.height);
  g.globalCompositeOperation = "source-over";
  g.drawImage(c, 1, 1);
  return o;
}

// Where a support from (x, y) down hits: the highest standing floor below, or the street
function citySupportFloor(x, y, self) {
  let best = GROUND_Y;
  for (const q of platforms) {
    if (q === self || q.ax || q.ay) continue;
    if (x >= q.x + 4 && x <= q.x + q.w - 4 && q.y > y && q.y < best) best = q.y;
  }
  return best;
}

// ---------------------------------------------------------- Structures ----
// Each static structure: { x, y, c (canvas), w, h } in game px, built once.
// Masts are drawn from one long strip (one copy each).
const cityStruct = { built: false, back: [], masts: [], lifts: [], lamps: [] };
const CITY_MAST_LEN = 1024;
let cityMastStrip = null;
let cityRailStrip = null;

function cityStrip(name, len) {
  const r = CITY_PROPS[name];
  const c = cityCanvas(r[2], len);
  const g = c.getContext("2d");
  for (let y = 0; y < len; y += r[3]) g.drawImage(IMG.cityProps, r[0], r[1], r[2], r[3], 0, y, r[2], r[3]);
  return c;
}

// A cheap repeatable random sequence per structure
function cityRng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CITY_WIN = ["#ffd36b", "#ffd36b", "#9ff6ff", "#ff8fe0", "#ffe8a8", "#c9a6ff"];
const ROOF_SIGNS = [
  ["BAR", "#ff2fd6"],
  ["RAMEN", "#19f5ff"],
  ["CHROME", "#ffe14d"],
  ["HOTEL", "#ff9b21"],
  ["NEON", "#5aff7a"],
  ["2D77", "#ff2457"],
];

// A building under a rooftop (or the Spire under the summit)
function cityBuilding(p, i, n) {
  const spire = p.cityLook === "summit";
  const bx = p.x + 10;
  const top = p.y + 12;
  const w = Math.round((p.w - 20) / 2);
  const h = Math.round((GROUND_Y + 8 - top) / 2);
  const c = cityCanvas(w, h);
  const g = c.getContext("2d");
  const rnd = cityRng(i * 977 + 13);
  if (spire) {
    // the Verity Spire: a glass curtain wall, lit floor by floor
    g.fillStyle = "#141230";
    g.fillRect(0, 0, w, h);
    for (let y = 4; y < h; y += 5) {
      const lit = rnd() < 0.55;
      g.fillStyle = lit ? (rnd() < 0.7 ? "#3b7fb8" : "#7a5cc8") : "#1c1a40";
      g.fillRect(2, y, w - 4, 3);
    }
    g.fillStyle = "#19f5ff";
    for (let x = 6; x < w - 4; x += 12) g.fillRect(x, 0, 1, h);
  } else {
    const kind = "abc"[n % 3];
    const r = CITY_PROPS["facade_" + kind];
    for (let y = 0; y < h; y += 32) for (let x = 0; x < w; x += 32) g.drawImage(IMG.cityProps, r[0], r[1], 32, 32, x, y, 32, 32);
    // light some of the windows (the tiles come dark): runs of rooms per floor
    const cell = kind === "a" ? [2, 2, 8, 5, 5] : kind === "b" ? [0, 3, 6, 6, 4] : [4, 4, 14, 4, 7];
    const [ox, oy, step, ww, wh] = cell;
    for (let y = oy; y < h - wh; y += kind === "c" ? 16 : 8) {
      let run = 0;
      const col = CITY_WIN[Math.floor(rnd() * CITY_WIN.length)];
      for (let x = ox; x < w - ww; x += step) {
        if (run <= 0 && rnd() < 0.16) run = 1 + Math.floor(rnd() * 4);
        if (run-- > 0) {
          g.fillStyle = col;
          g.globalAlpha = 0.85;
          g.fillRect(x, y, ww, kind === "b" ? 3 : wh);
          g.globalAlpha = 1;
        }
      }
    }
  }
  // shade toward the street, rim lights on both edges, a cornice
  const sh = g.createLinearGradient(0, 0, 0, h); // (once, at build time)
  sh.addColorStop(0, "rgba(10,2,24,0.1)");
  sh.addColorStop(1, "rgba(10,2,24,0.55)");
  g.fillStyle = sh;
  g.fillRect(0, 0, w, h);
  g.fillStyle = "rgba(255,47,214,0.75)";
  g.fillRect(0, 0, 1, h);
  g.fillStyle = "rgba(25,245,255,0.75)";
  g.fillRect(w - 1, 0, 1, h);
  g.fillStyle = "#30284e";
  g.fillRect(0, 0, w, 2);
  const b = { x: bx, y: top, c, w: w * 2, h: h * 2, p };
  // a vertical neon sign hung off the side (where it clears the street signs)
  if (!spire) {
    const [text, color] = ROOF_SIGNS[n % ROOF_SIGNS.length];
    b.sign = citySignVertical(text, color);
    b.signX = n % 2 ? bx - b.sign.width * 2 + 8 : bx + w * 2 - 8;
    b.signY = top + 50;
    if (b.signY + b.sign.height * 2 > GROUND_Y - 520) b.sign = null;
  } else {
    b.sign = citySignVertical("VERITY", "#ff9b21");
    b.signX = bx - b.sign.width * 2 + 6;
    b.signY = top + 140;
  }
  return b;
}

function citySignVertical(text, color) {
  const c = cityCanvas(16, text.length * 10 + 8);
  const g = c.getContext("2d");
  citySignBox(g, 2, 2, 12, c.height - 4, color, "");
  [...text].forEach((ch, k) => g.drawImage(cityText(ch, color, false), 4, 6 + k * 10));
  return c;
}

// The rooftop furniture on a roof deck (drawn into the deck's canvas)
function cityRoofProps(g, w, rnd) {
  const items = ["ac", "tank", "antenna", "dish", "ac"];
  let x = 6 + Math.floor(rnd() * 10);
  while (x < w - 18) {
    const name = items[Math.floor(rnd() * items.length)];
    const r = CITY_PROPS[name];
    if (x + r[2] > w - 6) break;
    prop(g, name, x, 40 - r[3]);
    x += r[2] + 8 + Math.floor(rnd() * 22);
  }
}

// One platform's structure: the deck on top, and what holds it up
function cityPlatform(p, i) {
  const look = p.cityLook;
  const w = Math.round(p.w / 2);
  const color = p.cityColor;
  const s = { p, look, ox: 0, oy: 0, c: null, masts: [] };
  // canvases are laid out with the deck's top at row `top`
  if (look === "roof" || look === "summit") {
    const c = cityCanvas(w, 48);
    const g = c.getContext("2d");
    cityRoofProps(g, w, cityRng(i * 131 + 7));
    if (look === "summit") prop(g, "antenna", 6, 6, 7, 34);
    propDeck(g, "slab", 0, 40, w);
    s.c = c;
    s.oy = -40;
  } else if (look === "awning") {
    // the awning on top, the shop front under it down to the street
    const h = Math.round((GROUND_Y - p.y) / 2) + 2;
    const c = cityCanvas(w, h);
    const g = c.getContext("2d");
    const wall = "#160f2a";
    g.fillStyle = wall;
    g.fillRect(4, 16, w - 8, h - 16);
    // the shop window, lit from inside, and the door
    const winW = Math.round((w - 8) * 0.62);
    g.fillStyle = color;
    g.globalAlpha = 0.28;
    g.fillRect(8, 26, winW - 6, h - 32);
    g.globalAlpha = 0.6;
    g.fillRect(8, 26, winW - 6, 1);
    g.globalAlpha = 1;
    g.fillStyle = wall;
    for (let x = 8 + 9; x < 8 + winW - 6; x += 10) g.fillRect(x, 26, 1, h - 32);
    g.fillStyle = "#0b0716";
    g.fillRect(8 + winW, 30, w - 16 - winW, h - 32);
    g.fillStyle = color;
    g.globalAlpha = 0.5;
    g.fillRect(8 + winW + 2, 32, w - 20 - winW, 10);
    g.globalAlpha = 1;
    // the striped canopy fascia with the shop's name
    const stripes = 10;
    for (let x = 0; x < w; x += 4) {
      g.fillStyle = (x / 4) % 2 ? color : "#2a1640";
      g.fillRect(x, 7, 4, stripes);
    }
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.fillRect(0, 7 + stripes - 2, w, 2);
    if (p.citySign) {
      const t = cityText(p.citySign, "#ffffff", false);
      const tw = t.width + 8;
      citySignBox(g, Math.floor((w - tw) / 2), 18, tw, 12, color, p.citySign);
    }
    propDeck(g, "metal", 0, 0, w);
    s.c = c;
  } else if (look === "sign") {
    const bh = 18;
    const c = cityCanvas(w, 7 + bh + 2);
    const g = c.getContext("2d");
    citySignBox(g, 4, 8, w - 8, bh, color, p.citySign || "");
    propDeck(g, "sign", 0, 0, w);
    s.c = c;
    // masts from the box down to whatever is below
    const legs = p.w >= 300 ? [0.22, 0.78] : [0.5];
    legs.forEach((k) => s.masts.push(cityMast(p.x + p.w * k - 10, p.y + 54, p)));
  } else if (look === "scaffold") {
    const c = cityCanvas(w, 7);
    propDeck(c.getContext("2d"), "grate", 0, 0, w);
    s.c = c;
    s.masts.push(cityMast(p.x + 14, p.y + 14, p), cityMast(p.x + p.w - 34, p.y + 14, p));
  } else if (look === "balcony") {
    const c = cityCanvas(w, 20);
    const g = c.getContext("2d");
    g.fillStyle = "#241c3e";
    g.fillRect(2, 7, w - 4, 8);
    g.fillStyle = "#30284e";
    g.fillRect(2, 7, w - 4, 1);
    g.fillStyle = color;
    g.globalAlpha = 0.7;
    g.fillRect(4, 12, w - 8, 1);
    g.globalAlpha = 1;
    g.fillStyle = "#1c1630";
    for (const x of [6, w - 10]) g.fillRect(x, 15, 4, 5); // brackets
    propDeck(g, "slab", 0, 0, w);
    s.c = c;
  } else if (look === "fire") {
    // a fire-escape landing with a railing and a stair down
    const down = Math.min(160, citySupportFloor(p.x + p.w - 20, p.y + 10, p) - p.y);
    const c = cityCanvas(w, 9 + 7 + Math.max(10, down / 2));
    const g = c.getContext("2d");
    propRow(g, "rail", 0, 0, w);
    propDeck(g, "grate", 0, 9, w);
    g.fillStyle = "#3a3160";
    const steps = Math.floor(down / 2 / 4);
    for (let k = 0; k < steps; k++) g.fillRect(w - 10 - k * 3, 16 + k * 4, 6, 1);
    g.fillStyle = "#2a2244";
    for (let k = 0; k < down / 2; k++) g.fillRect(w - 6 - Math.floor(k * 0.75), 16 + k, 1, 1);
    s.c = c;
    s.oy = -18;
  } else if (look === "catwalk") {
    const c = cityCanvas(w, 9 + 7 + 10);
    const g = c.getContext("2d");
    propRow(g, "rail", 0, 0, w);
    propDeck(g, "metal", 0, 9, w);
    propRow(g, "truss", 0, 16, w);
    s.c = c;
    s.oy = -18;
    // pylons: at each end and every ~420 px between
    const n = Math.max(1, Math.round(p.w / 420));
    for (let k = 0; k <= n; k++) {
      const x = p.x + 12 + ((p.w - 44) * k) / n;
      s.masts.push(cityMast(x, p.y + 52, p));
    }
  } else if (look === "lift") {
    const c = cityCanvas(w, 46 + 7);
    const g = c.getContext("2d");
    prop(g, "liftcar", 0, 0, w, 46);
    propDeck(g, "lift", 0, 46, w);
    s.c = c;
    s.oy = -92;
  } else {
    // a hover pad (the moving platforms): thrusters are drawn live
    const c = cityCanvas(w, 7);
    propDeck(c.getContext("2d"), "hover", 0, 0, w);
    s.c = c;
  }
  return s;
}

// A lattice mast from (x, y) down to the floor below
function cityMast(x, y, self) {
  const bottom = citySupportFloor(x + 10, y, self);
  return { x: Math.round(x), y: Math.round(y), h: Math.max(0, bottom - y) };
}

function cityBuild() {
  if (cityStruct.built || !isReady(IMG.cityProps)) return cityStruct.built;
  cityStruct.lamp = cityLampSprite();
  cityStruct.ventGlow = cityVentGlow();
  cityStruct.poleSigns = LEVEL.signs.map((s) => cityPoleSprite(s.text, s.color));
  cityStruct.ticker = cityText(CITY_TICKER, "#ffe9a8", true);
  cityMastStrip = cityOutline(cityStrip("mast", CITY_MAST_LEN));
  cityRailStrip = cityOutline(cityStrip("railv", CITY_MAST_LEN));
  let n = 0;
  // buildings, lowest roofs first so taller towers stand in front
  platforms
    .map((p, i) => [p, i])
    .filter(([p]) => p.roof)
    .sort((a, b) => b[0].y - a[0].y)
    .forEach(([p, i]) => cityStruct.back.push(cityBuilding(p, i, n++)));
  platforms.forEach((p, i) => {
    p.city = cityPlatform(p, i);
    p.city.c = cityOutline(p.city.c);
    p.city.ox -= 2;
    p.city.oy -= 2;
    p.city.masts.forEach((m) => cityStruct.masts.push(m));
    if (p.cityLook === "lift") cityStruct.lifts.push(p);
  });
  cityStruct.built = true;
  return true;
}

// ------------------------------------------------------------- Drawing -----
// (world coordinates: the camera transform is set)
function cityVisible(x, y, w, h) {
  return x < camera.x + W + 40 && x + w > camera.x - 40 && y < camera.y + H + 40 && y + h > camera.y - 40;
}

function drawBuildings(time) {
  ctx.imageSmoothingEnabled = false;
  for (const b of cityStruct.back) {
    if (!cityVisible(b.x - 40, b.y - 80, b.w + 80, b.h + 80)) continue;
    ctx.drawImage(b.c, b.x, b.y, b.w, b.h);
    if (b.sign) {
      const flicker = Math.sin(time * 5 + b.x) > 0.96 ? 0.4 : 1;
      ctx.globalAlpha = flicker;
      ctx.drawImage(b.sign, b.signX, b.signY, b.sign.width * 2, b.sign.height * 2);
      ctx.globalAlpha = 1;
    }
  }
}

function drawMasts() {
  if (!cityMastStrip) return;
  for (const m of cityStruct.masts) {
    if (m.h <= 0 || !cityVisible(m.x, m.y, 20, m.h)) continue;
    // (only the part on screen)
    const y0 = Math.max(m.y, camera.y - 40);
    const y1 = Math.min(m.y + m.h, camera.y + H + 40);
    if (y1 <= y0) continue;
    const sy = ((y0 - m.y) / 2) % 16;
    const len = Math.min(CITY_MAST_LEN - 16, (y1 - y0) / 2);
    ctx.drawImage(cityMastStrip, 0, 1 + sy, 12, len, m.x - 2, y0, 24, len * 2);
  }
  // the lifts' guide rails, top to bottom of their travel
  for (const p of cityStruct.lifts) {
    const top = p.baseY - (p.ay || 0) - 120;
    const bottom = Math.min(GROUND_Y, p.baseY + (p.ay || 0) + 20);
    if (!cityVisible(p.x - 20, top, p.w + 40, bottom - top)) continue;
    const y0 = Math.max(top, camera.y - 40);
    const y1 = Math.min(bottom, camera.y + H + 40);
    if (y1 <= y0) continue;
    const len = Math.min(CITY_MAST_LEN - 16, (y1 - y0) / 2);
    const sy = ((y0 - top) / 2) % 16;
    ctx.drawImage(cityRailStrip, 0, 1 + sy, 8, len, p.x - 14, y0, 16, len * 2);
    ctx.drawImage(cityRailStrip, 0, 1 + sy, 8, len, p.x + p.w - 2, y0, 16, len * 2);
    // the head frame and the cable down to the car
    ctx.fillStyle = "#3a3160";
    ctx.fillRect(p.x - 16, top, p.w + 32, 10);
    ctx.fillStyle = "#120c22";
    ctx.fillRect(p.x + p.w / 2 - 1, top + 10, 2, Math.max(0, p.y - 92 - top - 10));
  }
}

// Everything behind the platforms: buildings, masts, street lamps and signs
function drawDecor(time) {
  if (!cityBuild()) return drawDecorFallback();
  drawBuildings(time);
  drawMasts();
  const left = camera.x - 200;
  const right = camera.x + W + 200;
  if (camera.y + H < GROUND_Y - 480) return; // (the street is out of view)
  // Street lamps (their light baked into the sprite)
  for (let x = 160; x < WORLD_W; x += 640) {
    if (x < left || x > right) continue;
    ctx.drawImage(cityStruct.lamp, x - 8, GROUND_Y - 340, cityStruct.lamp.width * 2, cityStruct.lamp.height * 2);
  }
  // Signs on poles
  LEVEL.signs.forEach((s, i) => {
    if (s.x < left - 300 || s.x > right) return;
    const sprite = cityStruct.poleSigns[i];
    ctx.fillStyle = "#1d0d36";
    ctx.fillRect(s.x - 5, GROUND_Y - 440, 10, 440);
    ctx.globalAlpha = Math.sin(time * 3 + i * 7) > 0.97 ? 0.4 : 1; // (a flicker now and then)
    ctx.drawImage(sprite, s.x - sprite.width, GROUND_Y - 470, sprite.width * 2, sprite.height * 2);
    ctx.globalAlpha = 1;
  });
}

// The light over a vent: cyan, fading upward (baked once)
function cityVentGlow() {
  const c = cityCanvas(24, 75);
  const g = c.getContext("2d");
  const fade = g.createLinearGradient(0, 0, 0, 75); // (once, at build time)
  fade.addColorStop(0, "rgba(159,252,255,0)");
  fade.addColorStop(1, "rgba(159,252,255,0.3)");
  g.fillStyle = fade;
  g.fillRect(2, 0, 20, 75);
  return c;
}

// A street lamp: pole, arm, a warm head and the cone of light under it
function cityLampSprite() {
  const c = cityCanvas(64, 170);
  const g = c.getContext("2d");
  const cone = g.createLinearGradient(0, 12, 0, 170); // (once, at build time)
  cone.addColorStop(0, "rgba(255,214,140,0.34)");
  cone.addColorStop(1, "rgba(255,214,140,0)");
  g.fillStyle = cone;
  g.beginPath();
  g.moveTo(27, 11);
  g.lineTo(37, 11);
  g.lineTo(62, 170);
  g.lineTo(4, 170);
  g.closePath();
  g.fill();
  g.fillStyle = "#241040";
  g.fillRect(2, 5, 4, 165);
  g.fillRect(2, 5, 34, 3);
  g.fillRect(0, 166, 8, 4);
  g.fillStyle = "#3a2a5e";
  g.fillRect(2, 5, 1, 165);
  g.fillStyle = "#2a1a48";
  g.fillRect(25, 8, 13, 3);
  g.fillStyle = "#ffe9a8";
  g.fillRect(26, 11, 11, 2);
  g.fillStyle = "rgba(255,233,168,0.5)";
  g.fillRect(24, 10, 15, 4);
  return c;
}

// A street sign on a pole (LEVEL.signs): the pixel font in a neon box
function cityPoleSprite(text, color) {
  const t = cityText(text, color, false);
  const c = cityCanvas(t.width + 16, 24);
  citySignBox(c.getContext("2d"), 4, 4, t.width + 8, 16, color, text);
  const g = c.getContext("2d");
  g.strokeStyle = color; // a second, inner tube
  g.globalAlpha = 0.45;
  g.strokeRect(5.5, 5.5, t.width + 5, 13);
  g.globalAlpha = 1;
  return c;
}

// (before the props sheet has loaded)
function drawDecorFallback() {}

function drawPlatforms() {
  const time = performance.now() / 1000;
  if (!cityBuild()) return drawPlatformsFallback();
  ctx.imageSmoothingEnabled = false;
  platforms.forEach((p) => {
    const s = p.city;
    if (!s || !cityVisible(p.x, p.y - 100, p.w, s.c.height * 2 + 100)) return;
    ctx.drawImage(s.c, p.x + s.ox, p.y + s.oy, s.c.width * 2, s.c.height * 2);
    if (s.look === "hover") {
      const f = Math.floor(time * 12 + p.x) % 2;
      for (const k of [0.25, 0.75]) prop2(ctx, "thruster" + f, p.x + p.w * k - 12, p.y + 12);
    }
  });
  drawVents(time);
}

// a prop at 2x straight onto the world
function prop2(g, name, x, y) {
  const r = CITY_PROPS[name];
  if (r) g.drawImage(IMG.cityProps, r[0], r[1], r[2], r[3], x, y, r[2] * 2, r[3] * 2);
}

function drawPlatformsFallback() {
  ctx.fillStyle = "#3d3560";
  platforms.forEach((p) => {
    ctx.fillRect(p.x, p.y, p.w, p.h);
  });
}

// Updraft vents: a glowing grate, heat shimmer rising, a gust after a launch
function drawVents(time) {
  for (const v of vents) {
    const fy = v.floor.ground ? GROUND_Y : v.floor.y;
    if (!cityVisible(v.x - 40, fy - 400, v.w + 80, 420)) continue;
    ctx.drawImage(cityStruct.ventGlow, v.x, fy - 150, v.w, 150); // the column of warm air
    prop2(ctx, "vent", v.x, fy - 4);
    if (!perfMode()) {
      // rising streaks of hot air
      ctx.fillStyle = "rgba(159,252,255,0.35)";
      for (let k = 0; k < 6; k++) {
        const t = (time * 0.9 + k / 6) % 1;
        const x = v.x + 10 + ((k * 37) % (v.w - 20));
        ctx.globalAlpha = 0.5 * (1 - t);
        ctx.fillRect(x, fy - 12 - t * 220, 3, 26);
      }
      ctx.globalAlpha = 1;
    }
    if (v.gust > 0) {
      ctx.fillStyle = `rgba(159,252,255,${0.35 * v.gust})`;
      ctx.fillRect(v.x + 6, fy - 520 * (1 - v.gust * 0.5), v.w - 12, 520 * (1 - v.gust * 0.5));
    }
    // the sign: UP arrows on a post beside the grate
    ctx.fillStyle = "#241040";
    ctx.fillRect(v.x + v.w + 13, fy - 70, 4, 70);
    prop2(ctx, "chevron", v.x + v.w + 6, fy - 100);
    prop2(ctx, "chevron", v.x + v.w + 6, fy - 82);
  }
}

// Neon light reflected on the wet street
function drawReflections() {
  if (perfMode()) return; // decoration
  const left = camera.x - 300;
  const right = camera.x + W + 300;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.imageSmoothingEnabled = true;
  LEVEL.signs.forEach((s) => {
    if (s.x < left || s.x > right) return;
    ctx.globalAlpha = 0.5;
    ctx.drawImage(glowSprite(s.color), s.x - 180, GROUND_Y + 2, 360, 80);
  });
  for (let x = 160; x < WORLD_W; x += 640) {
    if (x < left || x > right) continue;
    ctx.globalAlpha = 0.35;
    ctx.drawImage(glowSprite("rgba(255,200,120,0.9)"), x - 60, GROUND_Y + 2, 240, 60);
  }
  platforms.forEach((p) => {
    if (!p.roof || p.x > right || p.x + p.w < left) return;
    ctx.globalAlpha = 0.3;
    ctx.drawImage(glowSprite("rgba(25,245,255,0.9)"), p.x - 20, GROUND_Y + 2, 60, 90);
    ctx.drawImage(glowSprite("rgba(255,47,214,0.9)"), p.x + p.w - 40, GROUND_Y + 2, 60, 90);
  });
  ctx.restore();
}

function drawGround() {
  const img = IMG.ground;
  const start = Math.floor(camera.x / 128) * 128;
  if (isReady(img)) {
    ctx.imageSmoothingEnabled = false;
    for (let x = start; x < camera.x + W + 128; x += 128) ctx.drawImage(img, x, GROUND_Y - 4, 128, 96);
  } else {
    ctx.fillStyle = "#1a0b2e";
    ctx.fillRect(camera.x, GROUND_Y, W, H - GROUND_Y);
    ctx.fillStyle = "#ff2fd6";
    ctx.fillRect(camera.x, GROUND_Y, W, 4);
  }
  drawReflections();
  // World edges
  ctx.fillStyle = "rgba(255,36,87,0.25)";
  if (camera.x < 40) ctx.fillRect(0, camera.y, 8, H);
  if (camera.x + W > WORLD_W - 40) ctx.fillRect(WORLD_W - 8, camera.y, 8, H);
}

// In front of the action: "JUMP: UPDRAFT" over whoever stands on a vent
// (until the vents have been used twice this run)
function drawCityFront() {
  if ((game.ventUses || 0) >= 2 || game.state !== "playing") return;
  forEachPlayer((pc) => {
    if (!inWorld(pc) || !ventUnder(player)) return;
    const label = touchMode ? "FLICK UP: UPDRAFT" : "JUMP: UPDRAFT";
    hudText(label, player.x + player.w / 2, player.y - 64, 18, "#9ffcff", "center");
  });
}
