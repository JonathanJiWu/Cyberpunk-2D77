#!/usr/bin/env node
// =============================================================================
// The IC select portraits for Cyberpunk 2D77: PAINE, TETSU and SUDO as 2D
// character art (anime / comic cel shading), drawn as layered vector art.
//
// Each portrait is an SVG built here from smooth point lists (Catmull-Rom
// curves; a point with a third value is a sharp corner) and brush strokes
// (tapered fills along a centre line). Every part is a flat base colour with
// cel shades and highlights clipped to it; each part group gets a dark ink
// outline and a rim light in the IC's colour from one shared SVG filter, so
// the line art and the light stay consistent across the cast. Chromium
// (Playwright) renders it at 2x and boxes it down.
//
// Deterministic (no randomness): the same Chromium writes the same PNGs.
//
// Usage:
//   node tools/art_portraits.cjs                  writes the PNGs into img/
//   node tools/art_portraits.cjs --only paine     some of them
//   node tools/art_portraits.cjs --preview DIR    also writes previews (on a
//                                                 dark stage, --grid adds a
//                                                 coordinate grid) to DIR;
//                                                 --zoom x,y,size a close-up
//                                                 of that square, --svg the SVG
// (portraits3.png only on a full run; it prints CHARACTERS[id].bustFace, the
// face squares the select tiles and the DATABASE crop, for js/database.js)
// Writes:
//   bust-paine.png, bust-tetsu.png, bust-sudo.png   576x720, transparent, a
//       waist-up 3/4 view rim-lit in the IC's colour (the select stage, the
//       co-op join screen, the DATABASE)
//   portraits3.png  192x64: 3 HUD portraits of 64x64 cut from the same art
//       (the head, smoothly downscaled and sharpened, framed in the IC colour)
// =============================================================================
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const VW = 800; // the design space every portrait is drawn in (4:5)
const VH = 1000;
const OUT_W = 576; // the bust PNGs
const OUT_H = 720;

// ------------------------------------------------------------- Geometry ---
const n1 = (v) => Math.round(v * 10) / 10;
const pt = (p) => `${n1(p[0])},${n1(p[1])}`;

// Cubic Bezier segments through the points (Catmull-Rom tangents; a point
// [x, y, 1] is a corner: no tangent, so the curve comes to a point there)
function segments(pts, closed) {
  const n = pts.length;
  const P = (i) => pts[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))];
  const out = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = P(i - 1);
    const p1 = P(i);
    const p2 = P(i + 1);
    const p3 = P(i + 2);
    const k1 = p1[2] ? 0 : 1 / 6;
    const k2 = p2[2] ? 0 : 1 / 6;
    out.push([p1, [p1[0] + (p2[0] - p0[0]) * k1, p1[1] + (p2[1] - p0[1]) * k1], [p2[0] - (p3[0] - p1[0]) * k2, p2[1] - (p3[1] - p1[1]) * k2], p2]);
  }
  return out;
}

// A smooth path (closed unless told otherwise)
function sm(pts, closed = true) {
  const segs = segments(pts, closed);
  return `M${pt(pts[0])}` + segs.map((s) => `C${pt(s[1])} ${pt(s[2])} ${pt(s[3])}`).join("") + (closed ? "Z" : "");
}

// Straight lines
const poly = (pts, closed = true) => "M" + pts.map(pt).join("L") + (closed ? "Z" : "");

function bez(s, t) {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * s[0][k] + 3 * u * u * t * s[1][k] + 3 * u * t * t * s[2][k] + t * t * t * s[3][k]);
}

// Points spaced evenly along the smooth curve through pts
function sample(pts, n, closed = false) {
  const dense = [];
  segments(pts, closed).forEach((s, i) => {
    for (let k = i ? 1 : 0; k <= 24; k++) dense.push(bez(s, k / 24));
  });
  const len = [0];
  for (let i = 1; i < dense.length; i++) len.push(len[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
  const total = len[len.length - 1] || 1;
  const out = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const want = (total * i) / (n - 1);
    while (j < dense.length - 2 && len[j + 1] < want) j++;
    const f = (want - len[j]) / (len[j + 1] - len[j] || 1);
    out.push([dense[j][0] + (dense[j + 1][0] - dense[j][0]) * f, dense[j][1] + (dense[j + 1][1] - dense[j][1]) * f]);
  }
  return out;
}

// A brush stroke: a filled outline around the smooth centre line through pts,
// w wide, ramping in over the first `a` and out over the last `b` of its
// length (w0 / w1: the width kept at the very start / end, 0-1)
function brush(pts, w, o = {}) {
  const a = o.a === undefined ? 0.2 : o.a;
  const b = o.b === undefined ? 0.35 : o.b;
  const w0 = o.w0 || 0;
  const w1 = o.w1 || 0;
  const n = o.n || 28;
  const c = sample(pts, n);
  const ease = (t) => t * t * (3 - 2 * t);
  const L = [];
  const R = [];
  c.forEach((p, i) => {
    const t = i / (n - 1);
    let k = 1;
    if (a > 0 && t < a) k = w0 + (1 - w0) * ease(t / a);
    if (b > 0 && t > 1 - b) k = Math.min(k, w1 + (1 - w1) * ease((1 - t) / b));
    if (o.bulge) k *= 1 + o.bulge * Math.sin(Math.PI * t);
    const q = c[Math.min(n - 1, i + 1)];
    const r = c[Math.max(0, i - 1)];
    const dx = q[0] - r[0];
    const dy = q[1] - r[1];
    const d = Math.hypot(dx, dy) || 1;
    const hw = (w * k) / 2;
    L.push([p[0] - (dy / d) * hw, p[1] + (dx / d) * hw]);
    R.push([p[0] + (dy / d) * hw, p[1] - (dx / d) * hw]);
  });
  return poly(L.concat(R.reverse()));
}

// A hair lock: blunt at the root, a sharp tip (a brush that only tapers out)
const lock = (pts, w, o = {}) => brush(pts, w, { a: 0, b: 0.75, w0: 1, ...o });

const ellipse = (cx, cy, rx, ry, rot = 0) => {
  const out = [];
  for (let i = 0; i < 12; i++) {
    const t = (i / 12) * Math.PI * 2;
    const x = Math.cos(t) * rx;
    const y = Math.sin(t) * ry;
    const c = Math.cos((rot * Math.PI) / 180);
    const s = Math.sin((rot * Math.PI) / 180);
    out.push([cx + x * c - y * s, cy + x * s + y * c]);
  }
  return sm(out);
};

// ------------------------------------------------------------------ SVG ---
let uid = 0;
const attrs = (a) =>
  Object.entries(a)
    .filter(([, v]) => v !== undefined && v !== null && v !== false)
    .map(([k, v]) => ` ${k}="${v}"`)
    .join("");
const tag = (name, a = {}, kids) => (kids === undefined ? `<${name}${attrs(a)}/>` : `<${name}${attrs(a)}>${[].concat(kids).join("")}</${name}>`);
const fill = (d, color, a = {}) => tag("path", { d, fill: color, ...a });
const line = (d, color, width, a = {}) => tag("path", { d, fill: "none", stroke: color, "stroke-width": width, "stroke-linecap": "round", "stroke-linejoin": "round", ...a });
const group = (kids, a = {}) => tag("g", a, kids);

// A part: a base colour, cel shades / highlights clipped to its shape, and a
// thin inner line. cels: [[d, colour, opacity?], ...] (or ready-made SVG strings)
function part(d, base, cels = [], ink = null, inkW = 2.6) {
  const id = "p" + uid++;
  const inner = cels.map((c) => (typeof c === "string" ? c : fill(c[0], c[1], c[2] === undefined ? {} : { opacity: c[2] }))).join("");
  return (
    tag("clipPath", { id }, fill(d, "#000")) +
    fill(d, base) +
    (inner ? group(inner, { "clip-path": `url(#${id})` }) : "") +
    (ink ? line(d, ink, inkW) : "")
  );
}

// Anything clipped to a shape
const clip = (d, kids) => {
  const id = "c" + uid++;
  return tag("clipPath", { id }, fill(d, "#000")) + group(kids, { "clip-path": `url(#${id})` });
};

// The shared filters, per IC:
//   ink*: a dark outline around the group's silhouette (the thick outer line)
//   rim*: that, plus a band of the IC's colour just inside the silhouette's
//         right / top edges (light from behind on the right) and its bloom
//   glow: neon (the shape plus two blurred halos), soft: a blur, aura: the
//         figure's silhouette as a coloured haze behind it
function inkRim(id, o) {
  const kids = [];
  const merge = [];
  if (o.ink) {
    kids.push(
      tag("feMorphology", { in: "SourceAlpha", operator: "dilate", radius: o.r, result: "fat" }),
      tag("feFlood", { "flood-color": o.ink }),
      tag("feComposite", { in2: "fat", operator: "in", result: "ink" })
    );
    merge.push("ink");
  }
  let src = "SourceGraphic";
  // a band of light just inside the edges that face (dx, -dy): an offset
  // copy of the shape cut away from it, screened over the colours
  const band = (name, dx, dy, color, alpha) => {
    kids.push(
      tag("feMorphology", { in: "SourceAlpha", operator: "erode", radius: o.inset || 1.2, result: name + "t" }),
      tag("feOffset", { in: name + "t", dx: -dx, dy: dy, result: name + "s" }),
      tag("feComposite", { in: name + "t", in2: name + "s", operator: "out", result: name + "b0" }),
      tag("feGaussianBlur", { in: name + "b0", stdDeviation: 0.7, result: name + "b" }),
      tag("feFlood", { "flood-color": color, "flood-opacity": alpha }),
      tag("feComposite", { in2: name + "b", operator: "in", result: name + "c" }),
      tag("feBlend", { in: name + "c", in2: src, mode: "screen", result: name + "l" }),
      tag("feComposite", { in: name + "l", in2: "SourceAlpha", operator: "in", result: name + "lc" })
    );
    src = name + "lc";
  };
  if (o.kx) band("key", o.kx, o.ky, o.key, o.keyA);
  if (o.dx) band("rim", o.dx, o.dy, o.rim, o.alpha || 1);
  merge.push(src);
  if (o.dx && o.bloomA) {
    kids.push(
      tag("feGaussianBlur", { in: "rimb0", stdDeviation: o.bloom || 5, result: "bloom0" }),
      tag("feFlood", { "flood-color": o.color, "flood-opacity": o.bloomA }),
      tag("feComposite", { in2: "bloom0", operator: "in", result: "bloom" })
    );
    merge.push("bloom");
  }
  kids.push(tag("feMerge", {}, merge.map((m) => tag("feMergeNode", { in: m }))));
  return tag("filter", { id, x: "-20%", y: "-20%", width: "140%", height: "140%", "color-interpolation-filters": "sRGB" }, kids);
}

function defs(ic) {
  const rim = { rim: ic.rim, color: ic.color, key: ic.key || "#c9b8ff", kx: -5, ky: -3, keyA: 0.3 };
  return tag("defs", {}, [
    // part outlines: the thick dark line round each part's silhouette
    inkRim("ink", { ink: ic.ink, r: 2.4 }),
    inkRim("inkThin", { ink: ic.ink, r: 1.5 }),
    inkRim("inkSkin", { ink: ic.skin.ink, r: 1.7 }),
    inkRim("inkHair", { ink: ic.hair.ink, r: 1.8 }),
    // the light on each unit's outer silhouette (head, body, arm, prop)
    inkRim("rim", { ...rim, dx: 7, dy: 3, bloomA: 0.32 }),
    inkRim("rimHair", { ...rim, dx: 8, dy: 3, bloomA: 0.45 }),
    inkRim("rimS", { ...rim, dx: 4, dy: 2, bloom: 3, bloomA: 0.3, kx: 0 }),
    tag("filter", { id: "glow", x: "-50%", y: "-50%", width: "200%", height: "200%" }, [
      tag("feGaussianBlur", { in: "SourceGraphic", stdDeviation: 4, result: "b1" }),
      tag("feGaussianBlur", { in: "SourceGraphic", stdDeviation: 12, result: "b2" }),
      tag("feMerge", {}, [tag("feMergeNode", { in: "b2" }), tag("feMergeNode", { in: "b1" }), tag("feMergeNode", { in: "SourceGraphic" })]),
    ]),
    tag("filter", { id: "soft", x: "-50%", y: "-50%", width: "200%", height: "200%" }, [tag("feGaussianBlur", { stdDeviation: 6 })]),
    tag("filter", { id: "aura", x: "-30%", y: "-30%", width: "160%", height: "160%" }, [
      tag("feGaussianBlur", { in: "SourceAlpha", stdDeviation: 20, result: "b" }),
      tag("feFlood", { "flood-color": ic.color, "flood-opacity": 0.5 }),
      tag("feComposite", { in2: "b", operator: "in" }),
    ]),
    tag("radialGradient", { id: "halo", cx: "50%", cy: "50%", r: "50%" }, [
      tag("stop", { offset: "0", "stop-color": ic.color, "stop-opacity": 0.36 }),
      tag("stop", { offset: "0.55", "stop-color": ic.color, "stop-opacity": 0.1 }),
      tag("stop", { offset: "1", "stop-color": ic.color, "stop-opacity": 0 }),
    ]),
  ]);
}

// Shorthands: a group outlined in ink, and a unit lit on its silhouette
const inked = (kids, f = "ink") => group(kids, { filter: `url(#${f})` });
const lit = (kids, f = "rim") => group(kids, { filter: `url(#${f})` });

// Neon: a glowing tube (a colour halo with a near-white core)
const neon = (d, color, core, w = 4) => group([line(d, color, w * 2), line(d, core, w * 0.8)], { filter: "url(#glow)" });

// The figure, with its silhouette as a haze of the IC's colour behind it
const figure = (kids) => tag("use", { href: "#fig", filter: "url(#aura)" }) + group(kids, { id: "fig" });

function svgDoc(ic, body, view = [0, 0, VW, VH], size = [OUT_W, OUT_H]) {
  uid = 0;
  return tag("svg", { xmlns: "http://www.w3.org/2000/svg", width: size[0], height: size[1], viewBox: view.join(" ") }, [defs(ic), body]);
}

// An anime eye: the opening (white), the iris (a gradient, pupil, catch
// lights) clipped to it, the lid's shadow, the lash line and the lower lid.
// o: { open, iris: [cx, cy, rx, ry], grad, pupil, upper, lower, lash, glow }
function animeEye(o) {
  const [cx, cy, rx, ry] = o.iris;
  return [
    o.glow ? tag("ellipse", { cx, cy, rx: rx * 2, ry: ry * 1.2, fill: o.glow, opacity: 0.4, filter: "url(#soft)" }) : "",
    clip(o.open, [
      fill(o.open, o.white || "#fdf3f4"),
      tag("ellipse", { cx, cy, rx, ry, fill: `url(#${o.grad})` }),
      tag("ellipse", { cx, cy: cy + ry * 0.05, rx: rx * 0.45, ry: ry * 0.55, fill: o.pupil }),
      tag("ellipse", { cx, cy, rx, ry, fill: "none", stroke: o.ring, "stroke-width": 1.8 }),
      fill(o.lid, o.lidColor || "#6a1a30", { opacity: 0.45 }),
      tag("ellipse", { cx: cx - rx * 0.38, cy: cy - ry * 0.32, rx: rx * 0.3, ry: ry * 0.22, fill: "#fff" }),
      tag("circle", { cx: cx + rx * 0.38, cy: cy + ry * 0.45, r: rx * 0.14, fill: "#fff", opacity: 0.85 }),
    ]),
    fill(o.upper, o.lash),
    o.lower ? fill(o.lower, o.lowerColor || o.lash, { opacity: 0.85 }) : "",
    o.crease ? fill(o.crease, o.creaseColor, { opacity: 0.7 }) : "",
  ].join("");
}

// ================================================================ PAINE =====
// The neon archer: a dark cherry-red high ponytail, glowing red eyes and a
// confident smirk; black techwear with red neon trim, a harness, a high
// collar and a shoulder plate; a hand on her hip, her compound bow upright
// in the other. Light: a soft key from the top left, the red rim from behind
// on the right.
const PAINE = {
  id: "paine",
  color: "#ff2457",
  rim: "#ff6d8d",
  ink: "#13050d",
  skin: { base: "#f8d5c6", sh: "#d998a6", deep: "#a8607a", hi: "#fff5ef", line: "#7a2a38", ink: "#4a1322" },
  hair: { base: "#7a1130", sh: "#520a25", deep: "#31061a", hi: "#a8244b", spec: "#ff8fa8", line: "#220310", ink: "#2a0413" },
  suit: { base: "#24203a", sh: "#141122", deep: "#0a0812", hi: "#4a4370", spec: "#ddd6ff" },
  strap: { base: "#2e2836", sh: "#1a1520", hi: "#4f4760", line: "#0b070e" },
  metal: { base: "#4a4558", sh: "#25212e", hi: "#9c96b4", spec: "#f0ecff" },
  plate: { base: "#2c2840", sh: "#1a1727", hi: "#625b82", spec: "#d4ceff" },
  neon: "#ff2457",
  core: "#ffd9e2",
  // the HUD portrait's crop (the head), in design units: x, y, size
  face: [236, 106, 370],
};

// A rectangle centred on (cx, cy), turned rot degrees (sharp corners)
function box(cx, cy, w, h, rot = 0) {
  const c = Math.cos((rot * Math.PI) / 180);
  const s = Math.sin((rot * Math.PI) / 180);
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c, 1]);
}

// The same shape moved: with a part's base colour over a shade (or a shade
// over the base), it leaves a band along the edges facing away from the move
const moved = (d, dx, dy, color, a = {}) => fill(d, color, { transform: `translate(${dx},${dy})`, ...a });

function paineDefs() {
  return tag("defs", {}, [
    // soft volume over the cels: the key's light, and the shade low down
    tag("radialGradient", { id: "litP", cx: "50%", cy: "50%", r: "50%" }, [
      tag("stop", { offset: "0", "stop-color": "#b9a8ff", "stop-opacity": 0.3 }),
      tag("stop", { offset: "1", "stop-color": "#b9a8ff", "stop-opacity": 0 }),
    ]),
    tag("linearGradient", { id: "lowP", x1: 0, y1: 0, x2: 0, y2: 1 }, [
      tag("stop", { offset: "0", "stop-color": "#05030a", "stop-opacity": 0 }),
      tag("stop", { offset: "1", "stop-color": "#05030a", "stop-opacity": 0.55 }),
    ]),
    tag("radialGradient", { id: "redP", cx: "50%", cy: "50%", r: "50%" }, [
      tag("stop", { offset: "0", "stop-color": "#ff2457", "stop-opacity": 0.55 }),
      tag("stop", { offset: "1", "stop-color": "#ff2457", "stop-opacity": 0 }),
    ]),
    tag("linearGradient", { id: "irisP", x1: 0, y1: 0, x2: 0, y2: 1 }, [
      tag("stop", { offset: "0", "stop-color": "#5a001a" }),
      tag("stop", { offset: "0.4", "stop-color": "#e8103f" }),
      tag("stop", { offset: "0.75", "stop-color": "#ff4f75" }),
      tag("stop", { offset: "1", "stop-color": "#ffc2cf" }),
    ]),
  ]);
}

function paineHair() {
  const H = PAINE.hair;
  // the ponytail: gathered in a clasp on her crown, up and back, then down
  // past her near shoulder in a full S, three tips
  const tail = sm([
    [318, 150],
    [292, 104],
    [246, 76],
    [190, 70],
    [138, 94],
    [102, 146],
    [82, 222],
    [72, 312],
    [72, 410],
    [66, 500],
    [50, 580],
    [22, 660, 1],
    [62, 630],
    [84, 604],
    [88, 664],
    [72, 742, 1],
    [112, 688],
    [126, 642],
    [136, 690],
    [142, 716, 1],
    [152, 640],
    [160, 560],
    [172, 470],
    [186, 380],
    [196, 300],
    [210, 236],
    [240, 188],
    [280, 168],
    [312, 178, 1],
  ]);
  const ponytail = part(
    tail,
    H.sh,
    [
      moved(tail, -30, -6, H.base),
      [sm([[160, 520], [140, 620], [110, 700], [72, 742], [100, 690], [90, 640], [70, 640], [30, 660], [60, 590], [120, 560]]), H.deep, 0.8],
      // light along the top of the curl, streaks down the tail
      [brush([[300, 118], [256, 86], [200, 80], [150, 104], [118, 150]], 24, { a: 0.3, b: 0.3 }), H.hi],
      [brush([[268, 92], [226, 80], [184, 86]], 6, { a: 0.3, b: 0.4 }), H.spec],
      [brush([[100, 200], [90, 270], [88, 350]], 14, { a: 0.3, b: 0.5 }), H.hi, 0.85],
      [brush([[96, 226], [92, 280]], 4, { a: 0.3, b: 0.5 }), H.spec, 0.8],
      // strands
      ...[
        [[280, 130], [226, 106], [176, 120], [138, 186], [124, 300], [124, 420], [112, 540], [86, 640]],
        [[262, 160], [214, 166], [178, 222], [166, 330], [158, 450], [140, 560], [120, 660]],
        [[220, 96], [160, 122], [118, 206], [104, 330], [100, 450], [84, 560], [50, 640]],
        [[150, 450], [136, 560], [128, 650]],
      ].map((s) => [brush(s, 3.4, { a: 0.1, b: 0.4 }), H.line, 0.7]),
    ],
    H.line,
    2
  );
  // the clasp: a metal cuff with a red ring
  const clasp = inked(
    [
      part(sm(box(314, 160, 40, 30, -38)), PAINE.metal.base, [[sm(box(322, 168, 40, 18, -38)), PAINE.metal.sh], [brush([[300, 160], [318, 140]], 4, { a: 0.2, b: 0.2 }), PAINE.metal.hi]], "#0b070e", 2),
      neon(sm([[300, 150], [314, 176]], false), PAINE.neon, PAINE.core, 2.6),
    ],
    "inkThin"
  );
  return lit([inked(ponytail, "inkHair"), clasp], "rimHair");
}

// The far lock (behind her cheek), the near lock framing her face, and the
// cap and bangs as one shape: the hair pulled back to the clasp, sharp
// locks swept toward her far side
function paineHairFar() {
  const H = PAINE.hair;
  return inked(part(lock([[502, 232], [522, 300], [518, 362], [502, 416]], 30), H.sh, [[lock([[496, 232], [512, 300], [506, 350]], 14), H.base]], H.line, 2), "inkHair");
}

function paineHairFront() {
  const H = PAINE.hair;
  const sideSpine = [[316, 236], [320, 300], [330, 370], [344, 428], [338, 480]];
  const sideLock = lock(sideSpine, 44);
  const side = part(sideLock, H.sh, [moved(sideLock, -10, -3, H.base), [lock([[312, 250], [314, 320]], 8, { b: 1 }), H.hi, 0.8], [brush([[326, 300], [334, 380], [340, 440]], 2.6, { a: 0.2, b: 0.4 }), H.line, 0.6]], H.line, 2);
  const front = sm([
    [310, 300],
    [300, 250],
    [304, 196],
    [328, 154],
    [370, 128],
    [426, 120],
    [478, 138],
    [510, 178],
    [524, 228],
    [530, 280],
    [526, 318, 1],
    [514, 286],
    [502, 266],
    [498, 282],
    [494, 298, 1],
    [486, 272],
    [474, 256],
    [472, 300],
    [462, 342, 1],
    [452, 298],
    [436, 262],
    [428, 290],
    [418, 318, 1],
    [410, 284],
    [396, 258],
    [388, 282],
    [380, 306, 1],
    [372, 282],
    [360, 266],
    [354, 282],
    [346, 298, 1],
    [336, 280],
    [322, 278],
  ]);
  const notchLine = (pts, w = 3.2) => [brush(pts, w, { a: 0.05, b: 0.7, w0: 1 }), H.line, 0.85];
  const cap = part(
    front,
    H.sh,
    [
      moved(front, -9, -3, H.base),
      // the far side of her head turns into shadow
      [sm([[480, 140], [534, 200], [538, 300], [504, 300], [500, 230]]), H.sh, 0.85],
      // the angel ring: a band of light across the dome, ragged underneath
      [sm([[316, 196], [346, 160], [402, 140], [458, 146], [500, 170], [512, 200, 1], [490, 192], [480, 210, 1], [462, 190], [446, 208, 1], [426, 186], [404, 204, 1], [384, 184], [362, 202, 1], [346, 190], [326, 212, 1]]), H.hi],
      [brush([[346, 168], [400, 150], [456, 156], [490, 172]], 5, { a: 0.3, b: 0.3 }), H.spec, 0.9],
      tag("ellipse", { cx: 380, cy: 170, rx: 110, ry: 70, fill: "url(#litP)" }),
      // a little light on each lock
      ...[[[340, 232], [344, 262]], [[380, 226], [386, 262]], [[422, 224], [430, 270]], [[464, 228], [470, 270]], [[496, 236], [502, 262]]].map((s) => [brush(s, 6, { a: 0.3, b: 0.5 }), H.hi, 0.7]),
      // where the locks part, and strands running back to the clasp
      notchLine([[502, 270], [488, 216], [468, 190]]),
      notchLine([[474, 260], [456, 214], [434, 186]]),
      notchLine([[436, 266], [418, 220], [398, 190]]),
      notchLine([[396, 262], [380, 222], [362, 196]]),
      notchLine([[360, 270], [348, 236], [338, 212]]),
      [brush([[466, 270], [470, 310], [462, 336]], 2.4, { a: 0.3, b: 0.4 }), H.line, 0.6],
      ...[
        [[496, 220], [460, 176], [400, 152], [330, 158]],
        [[440, 236], [410, 196], [360, 172], [322, 170]],
      ].map((s) => [brush(s, 2.6, { a: 0.2, b: 0.4 }), H.line, 0.5]),
    ],
    H.line,
    2
  );
  // a couple of flyaway strands on the crown
  const wisps = [lock([[412, 128], [404, 112], [388, 106]], 6, { b: 0.9 }), lock([[446, 130], [452, 114], [466, 110]], 5, { b: 0.9 })].map((d) => part(d, H.base, [], H.line, 1.4));
  return inked([...wisps, side, cap], "inkHair");
}

function paineHead() {
  const S = PAINE.skin;
  const face = sm([
    [316, 230],
    [400, 214],
    [482, 236],
    [497, 298],
    [489, 328],
    [497, 352],
    [488, 394],
    [468, 424],
    [449, 448, 1],
    [428, 445],
    [398, 433],
    [364, 410],
    [338, 382],
    [322, 344],
    [312, 290],
  ]);
  const neck = sm([[334, 360], [348, 420], [350, 452, 1], [404, 464], [452, 466, 1], [456, 450], [452, 444], [428, 445], [396, 432]]);
  const neckPart = inked(part(neck, S.sh, [[sm([[320, 380], [370, 420], [368, 470], [330, 470]]), S.base, 0.5], [sm([[340, 396], [452, 434], [450, 452], [380, 450]]), S.deep, 0.7], tag("ellipse", { cx: 410, cy: 472, rx: 60, ry: 22, fill: "url(#redP)" })], S.line, 1.6), "inkSkin");
  const facePart = inked(
    part(face, S.base, [
      // the far side turns away from the key light
      [sm([[540, 230], [484, 238], [475, 292], [480, 326], [475, 352], [479, 384], [466, 416], [450, 448], [540, 480]]), S.sh],
      // the bangs' shadow on her forehead and the side lock's on her cheek
      [sm([[300, 236], [530, 236], [530, 300], [522, 324, 1], [508, 296], [496, 314, 1], [482, 292], [464, 350, 1], [448, 308], [420, 330, 1], [402, 300], [382, 318, 1], [362, 300], [348, 314, 1], [330, 330]]), S.sh],
      [sm([[318, 260], [350, 290], [356, 350], [366, 400], [376, 424], [340, 408], [312, 350]]), S.sh],
      [sm([[440, 420], [462, 424], [452, 436]]), S.sh, 0.6],
      // the collar's neon lights her jaw from below
      tag("ellipse", { cx: 420, cy: 470, rx: 70, ry: 34, fill: "url(#redP)" }),
      // blush
      tag("ellipse", { cx: 394, cy: 374, rx: 30, ry: 11, fill: "#ff7d92", opacity: 0.35, filter: "url(#soft)" }),
      tag("ellipse", { cx: 482, cy: 370, rx: 9, ry: 7, fill: "#ff7d92", opacity: 0.3, filter: "url(#soft)" }),
    ]),
    "inkSkin"
  );
  // eyes: the near one wide, the far one narrow; glowing red irises
  const eyes = group([
    animeEye({
      open: sm([[432, 346, 1], [421, 327], [398, 317], [372, 320], [354, 334, 1], [370, 350], [396, 357], [419, 353]]),
      iris: [396, 339, 16, 20],
      grad: "irisP",
      pupil: "#2a000c",
      ring: "#45000f",
      lid: sm([[340, 300], [440, 300], [440, 333], [400, 326], [360, 334]]),
      upper: brush([[436, 348], [422, 326], [398, 315], [371, 318], [352, 332], [338, 327]], 8.5, { a: 0.45, b: 0.22, w0: 0.25, w1: 0.35 }),
      lower: brush([[360, 340], [374, 352], [398, 358], [418, 354]], 2.6, { a: 0.4, b: 0.4 }),
      lash: "#1b060f",
      lowerColor: "#8a3040",
      crease: brush([[424, 317], [400, 307], [372, 311]], 2.2, { a: 0.3, b: 0.4 }),
      creaseColor: S.line,
      glow: PAINE.neon,
    }),
    animeEye({
      open: sm([[461, 346, 1], [466, 328], [480, 320], [494, 326, 1], [491, 342], [479, 352], [467, 350]]),
      iris: [481, 339, 9, 18],
      grad: "irisP",
      pupil: "#2a000c",
      ring: "#45000f",
      lid: sm([[450, 300], [500, 300], [500, 332], [480, 326], [460, 334]]),
      upper: brush([[458, 348], [465, 327], [480, 318], [495, 323], [501, 318]], 6.5, { a: 0.3, b: 0.2, w0: 0.4, w1: 0.5 }),
      lower: brush([[469, 352], [482, 353], [491, 346]], 2.2, { a: 0.4, b: 0.4 }),
      lash: "#1b060f",
      lowerColor: "#8a3040",
      glow: PAINE.neon,
    }),
    // a few lashes at her near eye's outer corner
    fill(lock([[354, 336], [344, 342]], 3, { b: 1 }), "#1b060f"),
    fill(lock([[350, 328], [336, 330]], 3, { b: 1 }), "#1b060f"),
  ]);
  const features = group([
    // brows: the near one arched, the far one short
    fill(brush([[438, 310], [412, 299], [382, 294], [356, 299]], 6.5, { a: 0.1, b: 0.6, w0: 0.8 }), "#4c1022"),
    fill(brush([[461, 308], [480, 299], [497, 301]], 5, { a: 0.1, b: 0.5, w0: 0.8 }), "#4c1022"),
    eyes,
    // nose: the bridge's shade and a small wedge under the tip
    fill(brush([[468, 350], [474, 366], [479, 380]], 5, { a: 0.4, b: 0.3 }), S.sh, { opacity: 0.8 }),
    fill(sm([[470, 385, 1], [482, 382, 1], [474, 390]]), S.deep),
    tag("circle", { cx: 479, cy: 379, r: 1.4, fill: "#fff", opacity: 0.85 }),
    // the smirk: her near corner pulled up
    fill(brush([[423, 396], [430, 405], [446, 410], [461, 408], [470, 403]], 3, { a: 0.35, b: 0.3, w0: 0.2 }), "#6c1a2c"),
    fill(lock([[442, 419], [456, 418]], 3, { b: 1 }), "#c97482", { opacity: 0.8 }),
  ]);
  return { neck: neckPart, face: facePart, features };
}

function paineBody() {
  const U = PAINE.suit;
  const T = PAINE.strap;
  const M = PAINE.metal;
  const P = PAINE.plate;
  const out = {};
  // the torso: black techwear, the far side in shadow
  const torso = sm([
    [304, 498],
    [252, 506],
    [200, 520],
    [168, 548],
    [160, 600],
    [164, 680],
    [178, 760],
    [202, 850],
    [214, 930],
    [216, 1012, 1],
    [534, 1012, 1],
    [522, 940],
    [506, 880],
    [514, 800],
    [540, 730],
    [562, 660],
    [578, 600],
    [584, 556],
    [554, 520],
    [488, 508],
  ]);
  const buckle = (cx, cy, rot, w = 30) => part(sm(box(cx, cy, w, 22, rot)), M.base, [[sm(box(cx + 2, cy + 4, w, 10, rot)), M.sh], [brush([[cx - w / 3, cy - 7], [cx + w / 3, cy - 7]], 3, { a: 0, b: 0 }), M.hi]], "#0b070e", 2);
  const strap = (spine, w) => part(brush(spine, w, { a: 0, b: 0, n: 16 }), T.base, [[brush(spine.map((p) => [p[0] + 8, p[1] + 2]), w * 0.4, { a: 0, b: 0 }), T.sh], [brush(spine.map((p) => [p[0] - 7, p[1]]), w * 0.18, { a: 0, b: 0 }), T.hi, 0.7]], T.line, 2);
  out.torso = lit([
    inked(
      part(torso, U.base, [
        [sm([[480, 512], [600, 512], [600, 1012], [482, 1012], [494, 920], [490, 850], [498, 760], [520, 690], [508, 610]]), U.sh],
        [sm([[492, 688], [566, 680], [544, 770], [500, 758]]), U.deep],
        [sm([[150, 540], [206, 590], [216, 700], [232, 820], [246, 1012], [150, 1012]]), U.sh],
        // the chest's form and gloss
        [brush([[284, 566], [334, 592], [376, 646], [384, 690]], 34, { a: 0.4, b: 0.5 }), U.hi],
        [brush([[300, 576], [338, 602], [362, 636]], 7, { a: 0.4, b: 0.5 }), U.spec, 0.9],
        [brush([[350, 704], [396, 718], [446, 714]], 5, { a: 0.3, b: 0.5 }), U.deep, 0.9],
        [brush([[292, 744], [304, 810], [310, 870]], 28, { a: 0.4, b: 0.5 }), U.hi, 0.9],
        [brush([[298, 764], [306, 826]], 6, { a: 0.4, b: 0.5 }), U.spec, 0.7],
        [brush([[362, 940], [420, 950], [470, 940]], 18, { a: 0.4, b: 0.5 }), U.hi, 0.6],
        [brush([[520, 560], [540, 600]], 8, { a: 0.4, b: 0.5 }), U.hi, 0.6],
        [brush([[516, 540], [548, 552], [568, 572]], 4, { a: 0.4, b: 0.5 }), U.spec, 0.75],
        [brush([[318, 650], [340, 676]], 3.5, { a: 0.4, b: 0.5 }), U.spec, 0.8],
        // folds at the waist
        [brush([[440, 830], [470, 856], [494, 900]], 4, { a: 0.3, b: 0.5 }), U.deep],
        [brush([[352, 940], [400, 956], [450, 950]], 4, { a: 0.3, b: 0.5 }), U.deep],
        [brush([[240, 930], [270, 960]], 4, { a: 0.3, b: 0.5 }), U.deep],
        // volume: the key's soft light on her near chest, the shade low down
        tag("ellipse", { cx: 320, cy: 620, rx: 190, ry: 230, fill: "url(#litP)" }),
        tag("rect", { x: 140, y: 800, width: 480, height: 220, fill: "url(#lowP)" }),
      ])
    ),
    // neon trim down her near side and across her far side
    neon(sm([[340, 532], [306, 600], [296, 700], [306, 790], [318, 868]], false), PAINE.neon, PAINE.core, 2.8),
    neon(sm([[324, 912], [330, 1012]], false), PAINE.neon, PAINE.core, 2.8),
    neon(sm([[492, 528], [530, 584], [548, 646]], false), PAINE.neon, PAINE.core, 2.8),
    // the Y harness: two shoulder straps to a ring, one strap down to the belt
    strap([[252, 512], [320, 600], [400, 676]], 26),
    strap([[530, 514], [480, 600], [432, 672]], 24),
    strap([[418, 704], [414, 800], [410, 880]], 24),
    strap([[206, 876], [300, 902], [420, 904], [512, 880]], 28),
    buckle(318, 578, 50),
    buckle(474, 610, -58),
    buckle(412, 900, 2, 44),
    tag("circle", { cx: 412, cy: 902, r: 3.5, fill: PAINE.core, filter: "url(#glow)" }),
    part(ellipse(418, 688, 22, 22), M.base, [[ellipse(424, 694, 18, 18), M.sh], [ellipse(412, 682, 9, 7), M.hi]], "#0b070e", 2),
    part(ellipse(418, 688, 10, 10), "#0b070e", [], null),
    tag("circle", { cx: 418, cy: 688, r: 3.5, fill: PAINE.core, filter: "url(#glow)" }),
  ]);
  // the high collar
  const collar = sm([[304, 446, 1], [350, 454], [404, 462], [450, 464], [478, 458, 1], [486, 494], [490, 530, 1], [400, 538], [298, 532, 1], [296, 490]]);
  out.collarBack = part(sm([[304, 446], [330, 426], [366, 424], [384, 444], [376, 470], [310, 470]]), "#0c0a13", [], null);
  out.collar = lit([
    inked(
      part(collar, U.base, [
        [sm([[440, 450], [500, 450], [500, 540], [430, 540]]), U.sh],
        [brush([[312, 472], [370, 484], [430, 488]], 10, { a: 0.3, b: 0.4 }), U.hi],
        [brush([[322, 476], [370, 486]], 3, { a: 0.3, b: 0.4 }), U.spec, 0.7],
        [brush([[320, 506], [380, 514], [440, 516]], 3, { a: 0.3, b: 0.4 }), U.deep],
      ])
    ),
    neon(sm([[306, 449], [360, 458], [420, 465], [476, 461]], false), PAINE.neon, PAINE.core, 2.6),
    part(sm(box(472, 494, 18, 30, 4)), M.base, [], "#0b070e", 1.6),
    tag("circle", { cx: 472, cy: 494, r: 3.2, fill: PAINE.core, filter: "url(#glow)" }),
  ]);
  // her near arm, the hand on her hip, under the shoulder plate
  const upper = sm([[186, 590], [228, 620], [210, 700], [176, 772], [142, 840], [118, 880], [76, 872], [62, 840], [80, 760], [102, 680], [126, 612]]);
  const fore = sm([[74, 852], [118, 844], [160, 886], [206, 924], [240, 944], [226, 992], [190, 984], [140, 944], [96, 904], [68, 878]]);
  const hand = sm([[212, 934], [244, 922], [268, 940], [272, 978], [254, 1006], [218, 1008], [204, 978]]);
  const lame = (pts, trim) =>
    part(sm(pts), P.base, [[brush(pts.slice(1, 5).map((p) => [p[0], p[1] + 8]), 7, { a: 0.3, b: 0.3 }), P.hi], [brush(pts.slice(1, 4).map((p) => [p[0], p[1] + 6]), 2.4, { a: 0.3, b: 0.3 }), P.spec, 0.8]], "#08050c", 2) +
    neon(sm(trim, false), PAINE.neon, PAINE.core, 2.2);
  out.arm = lit([
    inked([
      part(upper, U.base, [
        [sm([[150, 600], [240, 620], [220, 720], [160, 860], [120, 900], [110, 860], [150, 760], [176, 680]]), U.sh],
        tag("ellipse", { cx: 110, cy: 690, rx: 70, ry: 120, fill: "url(#litP)" }),
        [brush([[110, 640], [92, 720], [80, 800]], 16, { a: 0.3, b: 0.4 }), U.hi],
        [brush([[106, 650], [94, 712], [86, 760]], 4.5, { a: 0.3, b: 0.4 }), U.spec],
      ]),
      part(fore, U.base, [
        [sm([[60, 890], [130, 950], [200, 1000], [240, 1000], [240, 960], [150, 920], [90, 880]]), U.sh],
        [brush([[96, 860], [140, 890], [190, 924]], 12, { a: 0.3, b: 0.4 }), U.hi],
      ]),
      part(hand, "#26222f", [[sm([[230, 960], [280, 960], [280, 1010], [220, 1010]]), "#16131e"], [brush([[220, 942], [248, 932]], 6, { a: 0.3, b: 0.3 }), "#4f4868"]], "#08050c", 2),
    ]),
    neon(sm([[130, 640], [112, 720], [94, 800], [86, 846]], false), PAINE.neon, PAINE.core, 2.2),
    neon(sm([[96, 872], [138, 906], [184, 944], [212, 962]], false), PAINE.neon, PAINE.core, 2.2),
    inked([
      lame([[240, 594], [190, 594], [140, 612], [114, 638], [112, 664, 1], [142, 648], [190, 638], [236, 636, 1]], [[116, 660], [150, 646], [200, 636], [234, 634]]),
      lame([[264, 554], [200, 548], [144, 568], [112, 598], [108, 630, 1], [142, 608], [200, 594], [258, 596, 1]], [[110, 626], [150, 606], [206, 594], [256, 594]]),
      lame([[294, 512], [248, 490], [190, 488], [140, 510], [110, 548], [106, 588, 1], [140, 564], [192, 548], [246, 546], [290, 556, 1]], [[108, 584], [142, 562], [200, 546], [288, 554]]),
      part(ellipse(206, 520, 7, 6), M.hi, [], "#08050c", 1.5),
      part(ellipse(256, 524, 6, 5), M.hi, [], "#08050c", 1.5),
    ]),
    // a chevron on the plate
    neon(poly([[166, 522], [182, 510], [198, 522]], false), PAINE.neon, PAINE.core, 1.8),
  ]);
  return out;
}

function paineBow() {
  const M = PAINE.metal;
  const U = PAINE.suit;
  // her far arm: the upper arm hangs in shadow, the forearm comes up to the grip
  const upperArm = inked(
    part(sm([[556, 526], [598, 534], [622, 590], [640, 690], [652, 790], [650, 860], [608, 870], [588, 790], [574, 690], [560, 610]]), U.sh, [[brush([[566, 560], [578, 660], [592, 760]], 10, { a: 0.3, b: 0.4 }), U.hi, 0.7], [brush([[566, 566], [574, 630]], 3.5, { a: 0.3, b: 0.4 }), U.spec, 0.7]])
  );
  // the bow: limbs, riser, cam, sight; then the string and a cable
  const riser = brush([[706, 436], [694, 520], [686, 600], [684, 680], [688, 760], [698, 850], [704, 934]], 30, { a: 0.08, b: 0.08, w0: 0.6, w1: 0.6 });
  const bow = inked(
    [
      part(brush([[706, 452], [694, 360], [672, 288], [652, 234]], 22, { a: 0, b: 0.2, w0: 1, w1: 0.7 }), "#1e1b29", [[brush([[712, 452], [700, 360], [678, 288]], 8, { a: 0, b: 0.3 }), "#3c3754"], [brush([[702, 440], [688, 350], [666, 284]], 3, { a: 0.1, b: 0.2 }), PAINE.neon]], "#08050c", 2),
      part(brush([[704, 918], [694, 1000], [674, 1060], [654, 1112]], 22, { a: 0, b: 0, w0: 1, w1: 0.7 }), "#1e1b29", [[brush([[710, 918], [700, 1000], [680, 1060]], 8, { a: 0, b: 0 }), "#3c3754"], [brush([[700, 930], [690, 1000], [670, 1056]], 3, { a: 0.1, b: 0 }), PAINE.neon]], "#08050c", 2),
      part(riser, M.sh, [
        [brush([[710, 436], [700, 520], [692, 600], [690, 680], [694, 760], [704, 850], [710, 934]], 10, { a: 0, b: 0 }), M.base],
        [brush([[712, 470], [702, 540]], 3, { a: 0.2, b: 0.2 }), M.spec],
        [brush([[704, 780], [712, 860]], 3, { a: 0.2, b: 0.2 }), M.hi],
        [ellipse(696, 540, 5, 36, 3), "#0b0710"],
        [ellipse(696, 828, 5, 36, -4), "#0b0710"],
      ], "#08050c", 2),
      // the cam, with a glowing ring
      part(ellipse(646, 228, 30, 26, -25), "#26222f", [[ellipse(652, 234, 26, 22, -25), "#15121c"], [brush([[624, 214], [646, 202]], 5, { a: 0.3, b: 0.3 }), M.hi]], "#08050c", 2),
      neon(ellipse(646, 228, 17, 14, -25), PAINE.neon, PAINE.core, 2.6),
      tag("circle", { cx: 646, cy: 228, r: 4.5, fill: M.hi }),
      // a ring sight with a red fibre pin
      part(sm(box(714, 604, 26, 8, -4)), M.base, [], "#08050c", 1.6),
      part(ellipse(742, 600, 17, 17), "#25212e", [[ellipse(746, 604, 13, 13), "#15121c"]], "#08050c", 2),
      tag("circle", { cx: 742, cy: 600, r: 4, fill: PAINE.core, filter: "url(#glow)" }),
    ],
    "inkThin"
  );
  const string = line(sm([[656, 252], [662, 640], [670, 1060]], false), "#0d0a12", 3) + neon(sm([[620, 236], [616, 1120]], false), PAINE.neon, PAINE.core, 2.2);
  // the forearm with an armoured bracer, and her gloved fist round the grip
  const fist = inked([
    part(sm([[606, 868], [654, 874], [676, 810], [692, 750], [702, 716], [654, 706], [638, 770], [618, 830]]), U.base, [[sm([[664, 700], [716, 700], [696, 880], [656, 880]]), U.sh], [brush([[618, 846], [632, 790], [648, 736]], 8, { a: 0.3, b: 0.4 }), U.hi]]),
    part(sm([[622, 846, 1], [660, 852, 1], [680, 792], [694, 744, 1], [660, 736, 1], [644, 786]]), PAINE.plate.base, [[sm([[668, 736], [700, 740], [680, 860], [656, 860]]), PAINE.plate.sh], [brush([[630, 830], [642, 790], [656, 750]], 5, { a: 0.3, b: 0.3 }), PAINE.plate.hi]], "#08050c", 2),
    part(sm([[646, 652], [672, 632], [702, 628], [724, 644], [730, 676], [726, 712], [708, 730], [668, 732], [650, 714], [642, 682]]), "#26222f", [
      [sm([[700, 626], [736, 640], [736, 740], [700, 740]]), "#16131e"],
      [brush([[656, 660], [680, 642], [700, 638]], 7, { a: 0.3, b: 0.3 }), "#4f4868"],
      ...[662, 684, 706].map((y) => [brush([[702, y], [728, y + 2]], 2.2, { a: 0, b: 0.3 }), "#07050a"]),
      [brush([[700, 640], [698, 690], [702, 726]], 2.2, { a: 0.2, b: 0.2 }), "#07050a"],
    ], "#08050c", 2),
    part(sm([[652, 662], [668, 636], [694, 626], [712, 632], [706, 646], [682, 650], [664, 670]]), "#2e2a3a", [[brush([[662, 650], [690, 634]], 4, { a: 0.3, b: 0.3 }), "#5a5376"]], "#08050c", 2),
  ]);
  return lit([upperArm, bow, string, fist, neon(sm([[628, 840], [646, 790], [662, 742]], false), PAINE.neon, PAINE.core, 2), neon(sm([[664, 690], [690, 690]], false), PAINE.neon, PAINE.core, 1.8)]);
}

function paineArt() {
  const head = paineHead();
  const body = paineBody();
  return (
    fill(ellipse(420, 520, 340, 440), "url(#halo)") +
    figure([
      group(paineHair(), { transform: "rotate(3 410 460)" }),
      body.torso,
      body.collarBack,
      body.collar,
      group(lit([paineHairFar(), head.neck, head.face, head.features, paineHairFront()], "rimHair"), { transform: "rotate(3 410 460)" }),
      body.arm,
      paineBow(),
    ])
  );
}

// ================================================================ TETSU =====
// The Chrome Ronin: a wide straw kasa with a blue neon band, a black
// cyber-oni menpo with one glowing visor slit and chrome fangs, a scarf, a
// patched cloak, a chrome pauldron and arm. One of his twin katanas rests
// drawn on his chrome shoulder, its blade glowing; the other's hilt rises
// over his far shoulder.
const TETSU = {
  id: "tetsu",
  color: "#4da6ff",
  rim: "#8cc8ff",
  key: "#b8c8ff",
  ink: "#060912",
  skin: { ink: "#060912" },
  hair: { ink: "#060912" },
  straw: { base: "#b39a63", sh: "#7d673c", deep: "#463920", hi: "#dcc58e", line: "#3a2d15", under: "#241c11" },
  lacq: { base: "#191b26", sh: "#0c0d14", hi: "#3b4260", spec: "#c9d8ff" },
  chrome: { base: "#9aa7bf", sh: "#5d6883", deep: "#30374a", hi: "#dbe5f6", spec: "#ffffff" },
  cloth: { base: "#2a303f", sh: "#1a1e29", deep: "#10131a", hi: "#424b62", patch: "#333b4f", patch2: "#252a36", stitch: "#7a86a6" },
  scarf: { base: "#1f2c48", sh: "#131c30", hi: "#3a4d78" },
  neon: "#4da6ff",
  core: "#e2f1ff",
  face: [236, 150, 370],
};

function tetsuDefs() {
  return tag("defs", {}, [
    tag("radialGradient", { id: "litT", cx: "50%", cy: "50%", r: "50%" }, [
      tag("stop", { offset: "0", "stop-color": "#c4d4ff", "stop-opacity": 0.3 }),
      tag("stop", { offset: "1", "stop-color": "#c4d4ff", "stop-opacity": 0 }),
    ]),
    tag("radialGradient", { id: "blueT", cx: "50%", cy: "50%", r: "50%" }, [
      tag("stop", { offset: "0", "stop-color": "#4da6ff", "stop-opacity": 0.75 }),
      tag("stop", { offset: "1", "stop-color": "#4da6ff", "stop-opacity": 0 }),
    ]),
    tag("linearGradient", { id: "lowT", x1: 0, y1: 0, x2: 0, y2: 1 }, [
      tag("stop", { offset: "0", "stop-color": "#03050a", "stop-opacity": 0 }),
      tag("stop", { offset: "1", "stop-color": "#03050a", "stop-opacity": 0.55 }),
    ]),
    // chrome: banded reflections of a bright sky and a dark street
    tag("linearGradient", { id: "chromeT", x1: 0, y1: 0, x2: 0.35, y2: 1 }, [
      tag("stop", { offset: "0", "stop-color": "#eef4ff" }),
      tag("stop", { offset: "0.32", "stop-color": "#a7b4cc" }),
      tag("stop", { offset: "0.48", "stop-color": "#3b4358" }),
      tag("stop", { offset: "0.62", "stop-color": "#7f8ca8" }),
      tag("stop", { offset: "1", "stop-color": "#c5d0e6" }),
    ]),
  ]);
}

// A point along a straight line, and a hilt / blade between two points
const lerpPt = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

// A katana's hilt from its guard to its pommel: wrapped grip (dark braid
// with light diamonds), a disc guard, a metal cap; and the glowing blade
// showing below the guard
function katanaHilt(guard, pommel, bladeLen) {
  const T = TETSU;
  const dx = pommel[0] - guard[0];
  const dy = pommel[1] - guard[1];
  const L = Math.hypot(dx, dy);
  const ux = dx / L;
  const uy = dy / L;
  const nx = -uy;
  const ny = ux;
  const at = (t, s) => [guard[0] + ux * t + nx * s, guard[1] + uy * t + ny * s];
  const out = [];
  // the blade showing below the guard (a sheathed one: before its scabbard)
  if (bladeLen) {
    out.push(neon(poly([at(-4, -9), at(-bladeLen, -7), at(-bladeLen, 7), at(-4, 9)]), T.neon, T.core, 5));
    out.push(fill(poly([at(-6, -3), at(-bladeLen, 0), at(-6, 4)]), "#ffffff", { opacity: 0.9 }));
  }
  // grip: braid diamonds along it
  const grip = poly([at(14, -15), at(L - 16, -13), at(L - 16, 13), at(14, 15)]);
  const diamonds = [];
  for (let t = 24; t < L - 24; t += 22) diamonds.push(fill(poly([at(t - 9, 0), at(t, -9), at(t + 9, 0), at(t, 9)]), "#c8d2e8", { opacity: 0.85 }));
  out.push(
    inked(
      [
        part(grip, "#121726", [...diamonds, [poly([at(0, 4), at(L, 4), at(L, 20), at(0, 20)]), "#05070d", 0.45]], "#03050a", 2),
        part(poly([at(L - 18, -15), at(L + 4, -13), at(L + 8, -6, 1), at(L + 8, 6, 1), at(L + 4, 13), at(L - 18, 15)].map((p) => [p[0], p[1], 1])), T.chrome.base, [[poly([at(L - 18, 2), at(L + 8, 2), at(L + 8, 16), at(L - 18, 16)]), T.chrome.sh]], "#03050a", 2),
        part(ellipse(...at(6, 0), 26, 9, (Math.atan2(uy, ux) * 180) / Math.PI + 90), "#262b3a", [[ellipse(...at(8, 4), 24, 6, (Math.atan2(uy, ux) * 180) / Math.PI + 90), "#121520"]], "#03050a", 2),
        part(poly([at(10, -12), at(16, -12), at(16, 12), at(10, 12)]), T.chrome.hi, [], "#03050a", 1.4),
      ],
      "inkThin"
    )
  );
  return out.join("");
}

function tetsuHat() {
  const T = TETSU.straw;
  // the kasa: a shallow cone seen from just below its rim, so the rim's
  // near half is its upper edge and the dark underside shows round his head
  const C = [398, 252];
  const RX = 292;
  const RY = 40;
  const apex = [388, 58];
  const E = (th, k = 1) => [C[0] + (Math.cos(th) * RX) * k + (apex[0] - C[0]) * (1 - k), C[1] + Math.sin(th) * RY * k + (apex[1] - C[1]) * (1 - k)];
  const arc = (k, a0 = Math.PI, a1 = 2 * Math.PI, n = 24) => Array.from({ length: n + 1 }, (_, i) => E(a0 + ((a1 - a0) * i) / n, k));
  const top = sm([apex.concat(1), ...arc(1).map((p, i, a) => (i === 0 || i === a.length - 1 ? [p[0], p[1], 1] : p))]);
  const under = ellipse(C[0], C[1], RX, RY);
  const rings = [0.3, 0.42, 0.53, 0.63, 0.72, 0.8, 0.87, 0.935].map((k) => [brush(arc(k, Math.PI * 1.03, Math.PI * 1.97, 20), 2.4, { a: 0.05, b: 0.05, w0: 0.6, w1: 0.6, n: 40 }), T.line, 0.55]);
  const ribs = [];
  for (let i = 1; i < 18; i++) {
    const th = Math.PI + (Math.PI * i) / 18;
    ribs.push([brush([lerpPt(apex, E(th), 0.12), E(th, 0.99)], 1.6, { a: 0.1, b: 0.05, w1: 1 }), T.line, 0.35]);
  }
  const hat = part(top, T.base, [
    // the key lights its left flank; the right flank turns away
    [sm([[388, 50], [480, 120], [600, 200], [700, 270], [420, 300]]), T.sh],
    [sm([[388, 50], [560, 170], [700, 262], [700, 300], [560, 260]]), T.deep, 0.5],
    [sm([[384, 60], [300, 130], [150, 230], [200, 236], [330, 160]]), T.hi, 0.8],
    ...ribs,
    ...rings,
    tag("ellipse", { cx: 300, cy: 170, rx: 120, ry: 50, fill: "url(#litT)" }),
  ], T.line, 2);
  const band = arc(0.52, Math.PI * 1.02, Math.PI * 1.98, 30);
  return {
    under: inked(part(under, T.under, [[ellipse(C[0] + 10, C[1] + 14, RX * 0.94, RY * 0.8), "#120e09"], tag("ellipse", { cx: 424, cy: 262, rx: 120, ry: 26, fill: "url(#blueT)", opacity: 0.6 })], T.line, 2), "inkThin"),
    top: lit([inked(hat), neon(sm(band, false), TETSU.neon, TETSU.core, 3.2)], "rimHair"),
  };
}

function tetsuMask() {
  const L = TETSU.lacq;
  // the cowl hugs the back of his head, then falls into the scarf
  const hood = sm([[372, 236], [470, 238], [504, 290], [516, 370], [534, 440], [506, 482], [332, 486], [290, 470], [300, 420], [296, 360], [308, 296], [336, 252]]);
  const mask = sm([[344, 262], [470, 256], [496, 278], [504, 306], [498, 326], [512, 352], [522, 380], [516, 408], [494, 434], [466, 452], [440, 458, 1], [400, 448], [368, 426], [346, 392], [336, 346], [336, 300]]);
  // the brows: heavy wedges sloping down to the nose (the oni's scowl)
  const brows = [sm([[342, 290, 1], [446, 302, 1], [442, 314, 1], [346, 304, 1]]), sm([[458, 304, 1], [506, 290, 1], [506, 302, 1], [462, 314, 1]])];
  const slit = sm([[348, 312, 1], [446, 318], [460, 320], [500, 314, 1], [498, 325, 1], [460, 331], [446, 329], [348, 323, 1]]);
  const nose = sm([[466, 332], [480, 334], [508, 358], [512, 370, 1], [494, 374], [480, 364], [470, 348]]);
  const mouth = sm([[392, 394, 1], [430, 404], [472, 402], [512, 386, 1], [508, 406], [486, 424], [450, 430], [414, 420]]);
  const fang = (a, b, c) => part(poly([a, b, c]), TETSU.chrome.hi, [[poly([b, c, lerpPt(a, c, 0.5)]), TETSU.chrome.sh]], "#03050a", 1.4);
  return [
    inked(
      part(hood, "#232a3c", [
        [sm([[296, 250], [362, 250], [350, 490], [296, 490]]), "#323b54"],
        [sm([[486, 240], [550, 240], [550, 490], [470, 490]]), "#141824"],
        // folds of the cowl
        [brush([[326, 300], [316, 380], [326, 456]], 3, { a: 0.2, b: 0.3 }), "#0c0e15"],
        [brush([[318, 420], [340, 466], [372, 480]], 3, { a: 0.2, b: 0.3 }), "#0c0e15"],
        [brush([[512, 330], [524, 410], [520, 460]], 3, { a: 0.2, b: 0.3 }), "#05060a"],
      ])
    ),
    inked(
      [
        part(mask, L.base, [
          [sm([[480, 250], [540, 260], [540, 470], [440, 470], [492, 420], [508, 380], [496, 340]]), L.sh],
          // the lit planes of his near cheek and brow
          [sm([[340, 330], [380, 332], [400, 390], [386, 430], [356, 410], [340, 370]]), "#2c3350"],
          [sm([[344, 300], [444, 306], [444, 314], [344, 312]]), "#2c3350"],
          // the hat's shadow across his brow
          [sm([[320, 250], [520, 250], [520, 296], [420, 288], [320, 298]]), "#06070c", 0.7],
          // gloss on the lacquer: brow, cheekbone, chin
          [brush([[350, 340], [366, 380], [390, 410]], 14, { a: 0.4, b: 0.4 }), L.hi],
          [brush([[356, 352], [370, 380]], 4, { a: 0.4, b: 0.4 }), L.spec, 0.85],
          [brush([[420, 438], [446, 446]], 4, { a: 0.4, b: 0.4 }), L.spec, 0.7],
          // the visor's light on the plates round it
          tag("ellipse", { cx: 424, cy: 318, rx: 110, ry: 30, fill: "url(#blueT)" }),
          // cheek grooves
          [brush([[372, 334], [384, 362], [400, 388]], 3.4, { a: 0.2, b: 0.3 }), "#05060a"],
          [brush([[376, 334], [388, 362], [404, 386]], 1.6, { a: 0.2, b: 0.3 }), L.hi],
          [brush([[456, 336], [462, 362], [470, 386]], 3, { a: 0.2, b: 0.3 }), "#05060a"],
          // its near edge catches the light, apart from the cowl
          [brush([[344, 290], [338, 346], [348, 392], [370, 426], [404, 448]], 4, { a: 0.2, b: 0.3 }), "#6a77a0"],
        ], "#03050a", 2),
        ...brows.map((d) => part(d, "#252a3e", [[brush([[346, 292], [444, 304]], 3, { a: 0.1, b: 0.2 }), L.spec, 0.9], [brush([[460, 306], [504, 292]], 3, { a: 0.1, b: 0.2 }), L.spec, 0.9]], "#03050a", 2)),
        part(nose, "#202435", [[brush([[470, 336], [492, 352], [506, 364]], 3, { a: 0.2, b: 0.3 }), L.spec, 0.85]], "#03050a", 2),
        part(mouth, "#04050a", [tag("ellipse", { cx: 452, cy: 414, rx: 46, ry: 12, fill: "url(#blueT)", opacity: 0.6 })], "#03050a", 2),
        // fangs and teeth
        part(sm([[398, 398, 1], [430, 406], [472, 404], [508, 390, 1], [506, 398, 1], [472, 412], [430, 414], [400, 406, 1]]), TETSU.chrome.base, [[brush([[404, 402], [470, 408]], 2, { a: 0.2, b: 0.2 }), TETSU.chrome.spec]], "#03050a", 1.4),
        fang([408, 404], [424, 408], [418, 428]),
        fang([480, 404], [494, 398], [490, 420]),
        fang([432, 426], [446, 428], [436, 410]),
        fang([462, 426], [476, 422], [472, 406]),
        // the visor slit
        part(slit, "#081226", [], "#03050a", 2),
      ],
      "ink"
    ),
    neon(sm([[352, 318], [446, 324], [460, 325], [496, 320]], false), TETSU.neon, TETSU.core, 4.2),
    tag("circle", { cx: 404, cy: 321, r: 4, fill: "#ffffff", filter: "url(#glow)" }),
    tag("circle", { cx: 476, cy: 323, r: 3.4, fill: "#ffffff", filter: "url(#glow)" }),
    // a thin neon line down each cheek
    neon(sm([[360, 334], [370, 372], [388, 398]], false), TETSU.neon, TETSU.core, 1.6),
  ].join("");
}

function tetsuBody() {
  const C = TETSU.cloth;
  const S = TETSU.scarf;
  const out = {};
  // the cloak's back falling behind his chrome shoulder, and the scarf's
  // end blowing back
  out.back = lit([
    inked([
      part(sm([[96, 500], [190, 470], [250, 486], [214, 600], [168, 760], [138, 1012, 1], [30, 1012, 1], [50, 820], [64, 640]]), C.sh, [[sm([[60, 600], [120, 560], [100, 1012], [40, 1012]]), C.deep]], null),
      part(sm([[318, 470], [256, 438], [190, 418], [112, 424, 1], [150, 446], [96, 470, 1], [164, 476], [118, 506, 1], [196, 496], [250, 498], [306, 508]]), S.sh, [[brush([[300, 480], [220, 456], [150, 450]], 8, { a: 0.3, b: 0.4 }), S.hi, 0.7]], null),
    ]),
  ]);
  // the torso: a dark kimono with a crossed collar and armoured lames,
  // the cloak hanging off his far shoulder
  const torso = sm([[240, 500], [560, 498], [624, 560], [640, 700], [642, 1012, 1], [170, 1012, 1], [164, 820], [160, 640], [196, 540]]);
  const lameAt = (y) => sm([[200, y, 1], [440, y + 10], [620, y - 4, 1], [622, y + 30, 1], [440, y + 44], [200, y + 34, 1]]);
  out.torso = lit([
    inked([
      part(torso, "#1b1f2c", [
        [sm([[480, 500], [660, 520], [660, 1012], [470, 1012], [500, 800]]), "#11141d"],
        tag("ellipse", { cx: 300, cy: 640, rx: 160, ry: 200, fill: "url(#litT)" }),
      ]),
      // the crossed collar: his left lapel over his right
      part(sm([[520, 520], [474, 600], [432, 720], [404, 780], [374, 770], [410, 690], [470, 560], [500, 506]]), "#2b3754", [[brush([[506, 520], [462, 600], [420, 720]], 6, { a: 0.2, b: 0.2 }), "#4a5f8e"]], "#03050a", 2),
      part(sm([[330, 520], [372, 580], [420, 690], [440, 760], [410, 772], [386, 700], [340, 600], [304, 530]]), "#25304a", [], "#03050a", 2),
      // armoured lames over his belly
      ...[800, 846, 892, 938].map((y) => part(lameAt(y), "#232838", [[brush([[220, y + 8], [440, y + 18], [600, y + 4]], 5, { a: 0.1, b: 0.1 }), "#4a5370"], [sm([[200, y + 22], [620, y + 18], [620, y + 40], [200, y + 40]]), "#141824"]], "#03050a", 2)),
      tag("rect", { x: 150, y: 820, width: 520, height: 200, fill: "url(#lowT)" }),
    ]),
    ...[808, 854, 900, 946].map((y) => neon(sm([[214, y + 2], [440, y + 12], [606, y - 2]], false), TETSU.neon, TETSU.core, 1.6)),
  ]);
  // the cloak's front, patched and stitched, off his far shoulder
  const cloak = sm([[512, 468], [600, 452], [684, 492], [724, 590], [742, 760], [758, 1012, 1], [548, 1012, 1], [562, 860], [578, 720], [566, 600], [540, 520]]);
  const stitches = (pts) => line(sm(pts, false), C.stitch, 2, { "stroke-dasharray": "6 6", opacity: 0.8 });
  out.cloak = lit([
    inked(
      part(cloak, C.base, [
        [sm([[640, 470], [760, 560], [780, 1012], [660, 1012], [680, 760], [660, 600]]), C.sh],
        [sm([[566, 600], [600, 720], [596, 900], [580, 1012], [548, 1012], [562, 860], [578, 720]]), C.deep, 0.7],
        [brush([[560, 500], [610, 492], [660, 512]], 14, { a: 0.3, b: 0.4 }), C.hi],
        // patches
        [sm([[600, 640, 1], [668, 630, 1], [676, 716, 1], [606, 724, 1]]), C.patch],
        [sm([[620, 820, 1], [700, 812, 1], [706, 880, 1], [626, 890, 1]]), C.patch2],
        // folds
        [brush([[610, 560], [640, 700], [660, 860], [668, 1000]], 5, { a: 0.2, b: 0.3 }), C.deep],
        [brush([[690, 600], [712, 760], [728, 940]], 4, { a: 0.2, b: 0.3 }), C.deep],
        [brush([[586, 760], [600, 900]], 4, { a: 0.2, b: 0.3 }), C.hi, 0.7],
        stitches([[600, 640], [668, 630], [676, 716], [606, 724], [600, 640]]),
        stitches([[620, 820], [700, 812], [706, 880], [626, 890], [620, 820]]),
      ])
    ),
  ]);
  // the scarf, wrapped round his neck, one end hanging down his chest
  const wrap = sm([[318, 424], [372, 444], [440, 456], [502, 444], [532, 432], [550, 472], [542, 520], [500, 550], [420, 558], [340, 550], [298, 520], [296, 470]]);
  out.scarf = lit([
    inked([
      part(sm([[334, 520], [378, 530], [388, 600], [380, 680], [362, 724, 1], [350, 700], [344, 730, 1], [330, 694], [320, 640], [316, 580]]), S.base, [[sm([[360, 520], [400, 530], [400, 730], [350, 730]]), S.sh], [brush([[332, 550], [328, 620], [334, 680]], 8, { a: 0.3, b: 0.4 }), S.hi, 0.8]], null),
      part(wrap, S.base, [
        [sm([[470, 430], [560, 430], [560, 560], [460, 560], [500, 500]]), S.sh],
        [brush([[306, 478], [380, 496], [460, 494], [536, 474]], 5, { a: 0.2, b: 0.2 }), S.sh],
        [brush([[306, 512], [380, 530], [460, 528], [530, 506]], 5, { a: 0.2, b: 0.2 }), S.sh],
        [brush([[320, 462], [380, 480], [440, 482]], 10, { a: 0.3, b: 0.4 }), S.hi],
        [brush([[316, 496], [380, 514], [440, 516]], 8, { a: 0.3, b: 0.4 }), S.hi, 0.8],
      ]),
    ]),
  ]);
  return out;
}

// A drawn katana blade from its guard along dir (a unit vector): a long,
// slightly curved, glowing edge with a white core
function katanaBlade(guard, dir, len, w) {
  const n = [-dir[1], dir[0]];
  const spine = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const sag = 14 * Math.sin(Math.PI * t * 0.9);
    spine.push([guard[0] + dir[0] * len * t + n[0] * sag, guard[1] + dir[1] * len * t + n[1] * sag]);
  }
  const blade = brush(spine, w, { a: 0, b: 0.07, w0: 1, n: 40 });
  const core = brush(spine.map((p) => [p[0] - n[0] * 2, p[1] - n[1] * 2]), w * 0.34, { a: 0, b: 0.09, w0: 1, n: 40 });
  return (
    fill(brush(spine, w * 4, { a: 0.02, b: 0.12, w0: 1, n: 30 }), TETSU.neon, { opacity: 0.35, filter: "url(#soft)" }) +
    group([fill(blade, "#6fb9ff"), fill(core, "#ffffff")], { filter: "url(#glow)" })
  );
}

function tetsuArm() {
  const M = TETSU.chrome;
  const chrome = (d, extra = []) => part(d, "url(#chromeT)", extra, "#03050a", 2);
  // the shoulder: three angular chrome plates, the top one widest
  const pauldron = [
    sm([[96, 610, 1], [150, 628], [222, 630], [270, 612, 1], [262, 650, 1], [214, 668], [146, 664], [104, 640, 1]]),
    sm([[92, 562, 1], [150, 590], [226, 592], [286, 566, 1], [276, 610, 1], [222, 630], [148, 626], [98, 602, 1]]),
    sm([[90, 548, 1], [120, 500], [180, 470], [250, 468], [300, 494, 1], [290, 562, 1], [226, 590], [150, 588], [92, 562, 1]]),
  ];
  // the arm hangs from it, the forearm comes up to the hilt in his fist
  const upper = brush([[176, 620], [172, 720], [184, 812]], 86, { a: 0, b: 0, w1: 0.9, n: 20 });
  const fore = brush([[190, 820], [262, 760], [330, 706]], 74, { a: 0, b: 0, w1: 0.85, n: 20 });
  const dir = [-0.62, -0.785]; // the blade, up and back over his shoulder
  const guard = [300, 610];
  const hilt = katanaHilt(guard, [guard[0] - dir[0] * 165, guard[1] - dir[1] * 165], 0);
  const fist = sm([[312, 640], [344, 620], [378, 640], [392, 680], [380, 716], [346, 730], [314, 712], [302, 676]]);
  return lit([
    inked([
      chrome(upper, [[brush([[196, 630], [196, 720], [206, 800]], 26, { a: 0.1, b: 0.1 }), M.deep, 0.7], [brush([[150, 640], [146, 720], [156, 790]], 7, { a: 0.2, b: 0.2 }), M.spec, 0.9]]),
      part(ellipse(186, 816, 42, 38), "#262c3c", [[ellipse(194, 824, 36, 32), "#141824"], [ellipse(176, 804, 14, 10), "#6c7894"]], "#03050a", 2),
      chrome(fore, [[brush([[206, 846], [270, 790], [336, 736]], 22, { a: 0.1, b: 0.1 }), M.deep, 0.6], [brush([[180, 800], [246, 744], [312, 690]], 6, { a: 0.2, b: 0.2 }), M.spec, 0.9]]),
      ...pauldron.map((d) => chrome(d, [[brush([[112, 520], [184, 482], [270, 486]], 6, { a: 0.2, b: 0.3 }), M.spec, 0.9], [sm([[200, 560], [320, 540], [320, 680], [200, 680]]), M.deep, 0.45]])),
    ]),
    neon(sm([[104, 600], [180, 616], [276, 600]], false), TETSU.neon, TETSU.core, 1.8),
    neon(sm([[106, 646], [180, 660], [256, 646]], false), TETSU.neon, TETSU.core, 1.6),
    neon(sm([[214, 640], [218, 720], [226, 790]], false), TETSU.neon, TETSU.core, 1.8),
    tag("circle", { cx: 186, cy: 816, r: 8, fill: TETSU.core, filter: "url(#glow)" }),
    hilt,
    katanaBlade(guard, dir, 640, 17),
    inked(
      chrome(fist, [
        [sm([[350, 700], [400, 660], [400, 740], [340, 740]]), M.deep, 0.6],
        ...[[[322, 650], [372, 690]], [[316, 670], [364, 708]], [[318, 692], [352, 722]]].map((s) => [brush(s, 2.6, { a: 0, b: 0 }), "#151a26"]),
        [brush([[318, 648], [344, 630]], 4, { a: 0.2, b: 0.2 }), M.spec],
      ])
    ),
  ]);
}

function tetsuArt() {
  const hat = tetsuHat();
  const body = tetsuBody();
  return (
    fill(ellipse(410, 520, 350, 450), "url(#halo)") +
    figure([
      body.back,
      // the other katana's hilt over his far shoulder
      lit([katanaHilt([622, 452], [702, 300], 60)], "rimS"),
      body.torso,
      body.cloak,
      body.scarf,
      group(hat.under, { transform: "translate(0 16)" }),
      lit([tetsuMask()], "rim"),
      group(hat.top, { transform: "translate(0 16)" }),
      tetsuArm(),
    ])
  );
}

// ================================================================= SUDO =====
// Hackerman: a young hacker with messy dark-blond hair, round glasses
// catching a screen's glare and a nervous-cocky grin; a glossy black leather
// jacket over a tee with a terminal print, 80s headphones round his neck,
// his battery pack on his back, and the hand-built EMP Blaster (copper
// coils, a flared emitter glowing green) resting on his shoulder.
const SUDO = {
  id: "sudo",
  color: "#5aff7a",
  rim: "#a8ffba",
  key: "#c8d0ff",
  ink: "#07080c",
  skin: { base: "#f1cbb5", sh: "#d39e9c", deep: "#a86a6e", hi: "#fff5ee", line: "#7a3a36", ink: "#3e1a18" },
  hair: { base: "#9c6f3c", sh: "#6c4824", deep: "#3f2913", hi: "#c99a5c", spec: "#f2d49c", line: "#2c1a0a", ink: "#2a180a" },
  leather: { base: "#1f1f29", sh: "#0f0f15", deep: "#07070b", hi: "#484859", spec: "#d4d7ec" },
  tee: { base: "#535866", sh: "#393d48", hi: "#6c7282" },
  metal: { base: "#4a4e5c", sh: "#2a2d36", hi: "#9aa0b4", spec: "#eef0ff" },
  copper: { base: "#c46f2e", sh: "#7c3d14", hi: "#f2a865", spec: "#ffe2bf" },
  neon: "#5aff7a",
  core: "#e4ffe9",
  face: [226, 96, 372],
};

function sudoDefs() {
  return tag("defs", {}, [
    tag("linearGradient", { id: "irisS", x1: 0, y1: 0, x2: 0, y2: 1 }, [
      tag("stop", { offset: "0", "stop-color": "#1e2f55" }),
      tag("stop", { offset: "0.5", "stop-color": "#4f78c4" }),
      tag("stop", { offset: "1", "stop-color": "#a9c6f2" }),
    ]),
    tag("radialGradient", { id: "litS", cx: "50%", cy: "50%", r: "50%" }, [
      tag("stop", { offset: "0", "stop-color": "#c8d0ff", "stop-opacity": 0.28 }),
      tag("stop", { offset: "1", "stop-color": "#c8d0ff", "stop-opacity": 0 }),
    ]),
    tag("radialGradient", { id: "greenS", cx: "50%", cy: "50%", r: "50%" }, [
      tag("stop", { offset: "0", "stop-color": "#5aff7a", "stop-opacity": 0.7 }),
      tag("stop", { offset: "1", "stop-color": "#5aff7a", "stop-opacity": 0 }),
    ]),
    tag("linearGradient", { id: "lowS", x1: 0, y1: 0, x2: 0, y2: 1 }, [
      tag("stop", { offset: "0", "stop-color": "#030405", "stop-opacity": 0 }),
      tag("stop", { offset: "1", "stop-color": "#030405", "stop-opacity": 0.55 }),
    ]),
    // the lenses' glare: a monitor's light
    tag("linearGradient", { id: "glareS", x1: 0, y1: 0, x2: 1, y2: 1 }, [
      tag("stop", { offset: "0", "stop-color": "#eafff0", "stop-opacity": 0.9 }),
      tag("stop", { offset: "1", "stop-color": "#7dffa0", "stop-opacity": 0.35 }),
    ]),
  ]);
}

// Hair clumps: blunt at the crown, tips falling down and out (no spikes up)
function sudoHair() {
  const H = SUDO.hair;
  // (leaf shapes: they taper into the crown too, so no blunt root shows)
  const clump = (spine, w, o = {}) => {
    const d = brush(spine, w, { a: 0.3, b: 0.6, w0: 0.25, bulge: 0.1, ...o });
    return part(d, H.sh, [moved(d, -8, -4, H.base), [brush(spine.slice(0, 3).map((p) => [p[0] - w * 0.1, p[1] - 3]), w * 0.3, { a: 0.4, b: 0.5 }), H.hi, 0.8], [brush(spine.slice(1).map((p) => [p[0] + w * 0.12, p[1] + 2]), 2, { a: 0.3, b: 0.4 }), H.line, 0.5]], H.line, 1.6);
  };
  const back = [
    part(sm([[302, 300], [290, 220], [314, 146], [390, 100], [470, 106], [524, 160], [534, 250], [520, 300], [420, 246], [340, 262]]), H.sh, [[sm([[320, 150], [390, 104], [460, 110], [400, 170], [330, 220]]), H.base]], null),
    clump([[372, 160], [310, 178], [268, 226], [258, 276]], 70),
    clump([[364, 176], [312, 230], [290, 290], [300, 330]], 58),
    clump([[392, 134], [330, 122], [276, 150], [248, 200]], 60),
    clump([[476, 170], [520, 212], [534, 256], [526, 296]], 42),
    clump([[372, 150], [400, 96], [452, 80], [500, 96]], 64),
  ];
  const front = [
    clump([[392, 146], [436, 104], [490, 108], [530, 146]], 70),
    clump([[380, 150], [392, 100], [444, 78], [504, 90]], 52),
    clump([[410, 150], [476, 142], [522, 186], [538, 238]], 64),
    clump([[372, 170], [346, 220], [328, 270], [330, 318]], 44),
    clump([[384, 160], [386, 222], [372, 270], [354, 298]], 50),
    clump([[420, 156], [470, 200], [500, 254], [498, 296]], 52),
    clump([[396, 164], [434, 214], [454, 262], [458, 304]], 56),
    clump([[412, 170], [424, 230], [414, 280], [402, 304]], 40),
  ];
  return { back: inked(back, "inkHair"), front: inked(front, "inkHair") };
}

function sudoHead() {
  const S = SUDO.skin;
  const face = sm([[318, 236], [404, 216], [484, 238], [498, 296], [492, 326], [500, 352], [494, 390], [478, 420], [454, 446, 1], [424, 450], [392, 438], [360, 414], [338, 384], [322, 340], [314, 290]]);
  const neck = sm([[336, 372], [350, 430], [352, 470, 1], [460, 476, 1], [458, 446], [424, 450], [392, 438]]);
  const ear = sm([[340, 318], [318, 314], [306, 334], [310, 360], [326, 378], [344, 372]]);
  const skin = inked(
    [
      part(neck, S.sh, [[sm([[330, 380], [380, 430], [376, 480], [330, 480]]), S.base, 0.5], [sm([[340, 396], [456, 436], [456, 458], [380, 452]]), S.deep, 0.7]], S.line, 1.6),
      part(face, S.base, [
        [sm([[540, 230], [486, 240], [478, 292], [482, 326], [478, 352], [482, 386], [468, 416], [452, 446], [540, 480]]), S.sh],
        [sm([[300, 236], [540, 236], [540, 296], [500, 300], [468, 312], [440, 300], [404, 316], [372, 300], [340, 318], [330, 330]]), S.sh],
        [sm([[318, 300], [346, 320], [350, 380], [370, 420], [340, 408], [312, 350]]), S.sh, 0.8],
        tag("ellipse", { cx: 386, cy: 378, rx: 26, ry: 10, fill: "#ff8a8a", opacity: 0.28, filter: "url(#soft)" }),
        // the blaster's glow on his near jaw
        tag("ellipse", { cx: 318, cy: 420, rx: 44, ry: 50, fill: "url(#greenS)", opacity: 0.22 }),
      ]),
      part(ear, S.base, [[sm([[336, 326], [322, 328], [318, 350], [330, 366], [340, 360]]), S.sh], [brush([[330, 330], [322, 344], [328, 360]], 3, { a: 0.3, b: 0.3 }), S.deep]], S.line, 1.6),
    ],
    "inkSkin"
  );
  const eyes = group([
    animeEye({
      open: sm([[430, 344, 1], [420, 328], [398, 320], [374, 324], [358, 338, 1], [374, 350], [398, 355], [418, 351]]),
      iris: [396, 339, 15, 17],
      grad: "irisS",
      pupil: "#0d1426",
      ring: "#16213d",
      lid: sm([[340, 300], [440, 300], [440, 334], [400, 328], [360, 338]]),
      lidColor: "#5a3036",
      upper: brush([[434, 346], [421, 327], [398, 318], [372, 322], [356, 338]], 7, { a: 0.4, b: 0.25, w0: 0.3, w1: 0.6 }),
      lower: brush([[362, 343], [378, 352], [400, 356], [418, 352]], 2.2, { a: 0.4, b: 0.4 }),
      lash: "#1a0e0c",
      lowerColor: "#7a4a44",
      white: "#fbf4ef",
    }),
    animeEye({
      open: sm([[462, 344, 1], [467, 328], [480, 322], [494, 328, 1], [491, 342], [480, 350], [468, 348]]),
      iris: [481, 338, 8.5, 16],
      grad: "irisS",
      pupil: "#0d1426",
      ring: "#16213d",
      lid: sm([[450, 300], [500, 300], [500, 332], [480, 328], [460, 336]]),
      lidColor: "#5a3036",
      upper: brush([[459, 346], [466, 328], [480, 320], [496, 327]], 6, { a: 0.3, b: 0.25, w0: 0.4, w1: 0.6 }),
      lower: brush([[470, 350], [482, 351], [490, 345]], 2, { a: 0.4, b: 0.4 }),
      lash: "#1a0e0c",
      lowerColor: "#7a4a44",
      white: "#fbf4ef",
    }),
  ]);
  const features = group([
    // brows: the far one cocked up
    fill(brush([[434, 308], [406, 299], [376, 299], [354, 306]], 7.5, { a: 0.1, b: 0.5, w0: 0.85 }), "#4a2e16"),
    fill(brush([[460, 300], [478, 288], [498, 290]], 6.5, { a: 0.1, b: 0.5, w0: 0.85 }), "#4a2e16"),
    eyes,
    fill(brush([[468, 350], [474, 368], [480, 382]], 5, { a: 0.4, b: 0.3 }), S.sh, { opacity: 0.8 }),
    fill(sm([[470, 386, 1], [484, 383, 1], [476, 392]]), S.deep),
    // the grin: lopsided, up at his far corner, teeth showing
    part(sm([[420, 402, 1], [444, 410], [466, 406], [482, 392, 1], [480, 404], [466, 418], [444, 424], [426, 414]]), "#5a1a1e", [[sm([[420, 400], [444, 408], [466, 404], [482, 390], [482, 400], [466, 412], [444, 415], [422, 408]]), "#fbf6f0"], [sm([[430, 418], [460, 420], [470, 430], [430, 430]]), "#c0505a", 0.8]], "#4a1414", 2),
    fill(brush([[414, 396], [420, 403]], 2.2, { a: 0.3, b: 0.3 }), "#7a3a36", { opacity: 0.8 }),
    fill(lock([[440, 432], [456, 431]], 3, { b: 1 }), "#c88a84", { opacity: 0.7 }),
  ]);
  // round glasses: thin frames, lenses catching a screen's green glare
  const lensN = ellipse(394, 338, 37, 35);
  const lensF = ellipse(479, 336, 22, 33, 4);
  const glasses = group([
    clip(lensN, [fill(lensN, "#cfe8ff", { opacity: 0.1 }), fill(poly([[412, 296], [440, 304], [416, 352], [392, 346]]), "url(#glareS)", { opacity: 0.42 }), fill(poly([[420, 300], [428, 302], [406, 350], [400, 348]]), "#ffffff", { opacity: 0.55 })]),
    clip(lensF, [fill(lensF, "#cfe8ff", { opacity: 0.1 }), fill(poly([[486, 298], [504, 302], [490, 350], [476, 346]]), "url(#glareS)", { opacity: 0.4 })]),
    line(lensN, "#1c1d24", 4.2),
    line(lensF, "#1c1d24", 3.6),
    line(lensN, "#8f95ab", 1.2, { transform: "translate(-1.5 -1.5)", opacity: 0.8 }),
    line(sm([[430, 330], [442, 324], [458, 330]], false), "#1c1d24", 3.6),
    line(sm([[357, 334], [340, 330], [326, 334]], false), "#1c1d24", 3.6),
  ]);
  return { skin, features, glasses };
}

function sudoBody() {
  const L = SUDO.leather;
  const M = SUDO.metal;
  const out = {};
  // the battery pack on his back, its antenna, and the strap over his shoulder
  out.pack = lit([
    inked([
      part(sm([[530, 462, 1], [652, 448, 1], [676, 600, 1], [570, 640, 1]]), "#2c3038", [[sm([[610, 450], [690, 450], [690, 640], [630, 640]]), "#1a1d24"], [brush([[538, 472], [640, 460]], 6, { a: 0.2, b: 0.2 }), "#5a606e"]], "#03040a", 2),
      part(sm([[626, 454], [634, 454], [652, 318], [646, 318]]), M.base, [], "#03040a", 1.6),
    ]),
    ...[486, 506, 526].map((y) => neon(sm([[582, y + 10], [624, y + 4]], false), SUDO.neon, SUDO.core, 2)),
    tag("circle", { cx: 649, cy: 316, r: 7, fill: SUDO.core, filter: "url(#glow)" }),
  ]);
  // the jacket: black leather, wide 80s lapels, open over the tee
  const jacket = sm([[300, 486], [240, 500], [184, 524], [150, 560], [136, 640], [140, 760], [150, 880], [156, 1012, 1], [584, 1012, 1], [576, 900], [582, 780], [598, 660], [614, 590], [608, 548], [572, 520], [500, 498]]);
  const tee = sm([[352, 500], [470, 500], [494, 600], [488, 760], [482, 1012, 1], [370, 1012, 1], [362, 760], [348, 600]]);
  const lapelN = sm([[300, 480], [352, 498], [374, 560], [362, 640], [342, 712, 1], [312, 640], [278, 560], [262, 512]]);
  const lapelF = sm([[478, 494], [532, 484], [564, 528], [544, 604], [504, 668, 1], [490, 600], [478, 540]]);
  out.jacket = lit([
    inked([
      part(jacket, L.base, [
        [sm([[500, 500], [640, 520], [640, 1012], [500, 1012], [520, 800]]), L.sh],
        [sm([[150, 560], [210, 600], [220, 760], [230, 1012], [150, 1012]]), L.sh],
        // glossy leather: broad light on his near chest, sharp highlights
        [brush([[250, 560], [290, 640], [300, 740]], 30, { a: 0.4, b: 0.5 }), L.hi],
        [brush([[262, 590], [290, 660]], 6, { a: 0.4, b: 0.5 }), L.spec, 0.9],
        [brush([[530, 560], [560, 640], [566, 720]], 14, { a: 0.4, b: 0.5 }), L.hi, 0.7],
        [brush([[540, 580], [556, 640]], 4, { a: 0.4, b: 0.5 }), L.spec, 0.7],
        [brush([[230, 860], [270, 900], [330, 916]], 4, { a: 0.3, b: 0.5 }), L.deep],
        // more of the leather's shine: creases catching the light
        [brush([[196, 700], [214, 780], [222, 860]], 12, { a: 0.4, b: 0.5 }), L.hi, 0.8],
        [brush([[200, 720], [214, 790]], 3.5, { a: 0.4, b: 0.5 }), L.spec, 0.8],
        [brush([[256, 760], [300, 800], [330, 860]], 3, { a: 0.4, b: 0.5 }), L.spec, 0.55],
        [brush([[520, 760], [536, 840], [540, 920]], 10, { a: 0.4, b: 0.5 }), L.hi, 0.6],
        [brush([[520, 860], [540, 920]], 4, { a: 0.3, b: 0.5 }), L.deep],
        tag("ellipse", { cx: 280, cy: 640, rx: 160, ry: 200, fill: "url(#litS)" }),
        tag("rect", { x: 130, y: 820, width: 500, height: 200, fill: "url(#lowS)" }),
      ]),
      // the tee and its print: a terminal window with a prompt
      part(tee, SUDO.tee.base, [
        [sm([[440, 500], [500, 500], [496, 1012], [450, 1012]]), SUDO.tee.sh],
        [brush([[372, 540], [376, 640]], 10, { a: 0.3, b: 0.4 }), SUDO.tee.hi, 0.8],
        tag("rect", { x: 384, y: 608, width: 84, height: 66, rx: 6, fill: "#16181d" }),
        tag("rect", { x: 384, y: 608, width: 84, height: 13, rx: 4, fill: "#2b2f38" }),
        ...[394, 404, 414].map((x) => tag("circle", { cx: x, cy: 614.5, r: 2.4, fill: SUDO.neon })),
        line(poly([[396, 636], [408, 645], [396, 654]], false), SUDO.neon, 3.4),
        fill(poly([[414, 652, 1], [432, 652, 1], [432, 657, 1], [414, 657, 1]]), SUDO.neon),
        tag("rect", { x: 130, y: 820, width: 500, height: 200, fill: "url(#lowS)" }),
      ], "#03040a", 2),
      part(lapelN, "#25252f", [[brush([[296, 500], [320, 560], [334, 630]], 9, { a: 0.3, b: 0.4 }), L.spec, 0.85], [sm([[340, 520], [380, 540], [360, 700], [330, 640]]), L.sh]], "#03040a", 2),
      part(lapelF, "#202029", [[brush([[490, 510], [520, 498], [548, 520]], 6, { a: 0.3, b: 0.4 }), L.hi], [sm([[500, 540], [560, 540], [530, 640], [500, 660]]), L.sh]], "#03040a", 2),
      // the strap over his far shoulder, and its clip
      part(brush([[548, 500], [536, 600], [530, 720]], 30, { a: 0, b: 0, n: 16 }), "#2a2c34", [[brush([[556, 500], [544, 600], [538, 720]], 10, { a: 0, b: 0 }), "#16181e"]], "#03040a", 2),
      part(sm(box(532, 640, 40, 30, -4)), M.base, [[sm(box(534, 646, 40, 12, -4)), M.sh]], "#03040a", 2),
    ]),
    // the zip down the jacket's open edge
    line(sm([[364, 720], [368, 860], [372, 1010]], false), "#9aa0b4", 4, { "stroke-dasharray": "3 4" }),
    neon(sm([[520, 640], [544, 640]], false), SUDO.neon, SUDO.core, 2),
    // a pin on his lapel: a prompt in a little green square
    part(sm(box(312, 586, 26, 26, -14)), "#0f1a12", [], "#03040a", 1.6),
    line(poly([[304, 582], [311, 588], [303, 593]], false), SUDO.neon, 2.4),
  ]);
  // 80s headphones round his neck: a thin band, foam pads
  const cup = (cx, cy, rx, ry, rot) => [
    part(ellipse(cx, cy, rx, ry, rot), "#ff8a2e", [[ellipse(cx + 5, cy + 5, rx, ry, rot), "#c45a14"], [ellipse(cx - 6, cy - 8, rx * 0.4, ry * 0.3, rot), "#ffc08a"]], "#03040a", 2),
    part(ellipse(cx + rx * 0.5, cy, rx * 0.5, ry * 0.8, rot), M.base, [[ellipse(cx + rx * 0.6, cy + 4, rx * 0.4, ry * 0.6, rot), M.sh]], "#03040a", 1.6),
  ];
  out.phones = lit([inked([line(sm([[318, 486], [360, 462], [430, 468], [490, 488]], false), "#8a90a4", 6), ...cup(316, 504, 26, 34, -12), ...cup(494, 510, 20, 32, 8)])], "rimS");
  return out;
}

function sudoBlaster() {
  const M = SUDO.metal;
  const Cu = SUDO.copper;
  const L = SUDO.leather;
  // the blaster lies on his near shoulder, emitter up and back
  const back = [360, 690];
  const dir = [-0.572, -0.82];
  const nrm = [0.82, -0.572];
  const at = (t, s) => [back[0] + dir[0] * t + nrm[0] * s, back[1] + dir[1] * t + nrm[1] * s];
  const tube = (t0, t1, w0, w1) => poly([at(t0, -w0), at(t1, -w1), at(t1, w1), at(t0, w0)]);
  // a coil of copper wire round the barrel: shade, a band of light, the turns
  const coil = (t) =>
    part(tube(t - 9, t + 9, 34, 34), Cu.base, [
      [poly([at(t - 9, -34), at(t + 9, -34), at(t + 9, -14), at(t - 9, -14)]), Cu.sh],
      [poly([at(t - 9, 6), at(t + 9, 6), at(t + 9, 18), at(t - 9, 18)]), Cu.hi],
      [poly([at(t - 9, 10), at(t + 9, 10), at(t + 9, 13), at(t - 9, 13)]), Cu.spec],
      ...[-6, 0, 6].map((k) => [brush([at(t + k, -34), at(t + k, 34)], 1.4, { a: 0, b: 0 }), Cu.sh, 0.8]),
    ], "#03040a", 1.8);
  // the near arm: sleeve down to the elbow, forearm up to the grip
  const upper = brush([[196, 560], [178, 680], [180, 800]], 92, { a: 0, b: 0, w1: 0.9, n: 20 });
  const fore = brush([[184, 812], [246, 752], [300, 690]], 76, { a: 0, b: 0, w1: 0.85, n: 20 });
  const grip = poly([at(56, -6), at(86, -6), at(96, -76), at(64, -80)].map((p) => [p[0], p[1], 1]));
  const fist = sm([[280, 650], [312, 632], [342, 648], [348, 690], [326, 716], [292, 714], [274, 690]]);
  const dish = [at(318, 0), at(372, 0)];
  return lit([
    inked([
      part(upper, L.base, [[brush([[214, 570], [206, 680], [210, 790]], 30, { a: 0.1, b: 0.1 }), L.sh], [brush([[166, 590], [152, 680], [156, 770]], 14, { a: 0.3, b: 0.4 }), L.hi], [brush([[162, 610], [154, 680]], 4, { a: 0.3, b: 0.4 }), L.spec, 0.9]]),
      part(fore, L.base, [[brush([[200, 836], [260, 782], [316, 716]], 24, { a: 0.1, b: 0.1 }), L.sh], [brush([[176, 790], [232, 734], [284, 676]], 6, { a: 0.2, b: 0.3 }), L.spec, 0.8]]),
    ]),
    inked([
      // body, coils, neck, the flared emitter
      part(tube(-6, 210, 30, 30), M.base, [[poly([at(-6, -30), at(210, -30), at(210, -8), at(-6, -8)]), M.sh], [poly([at(-6, 12), at(210, 12), at(210, 20), at(-6, 20)]), M.hi]], "#03040a", 2),
      part(grip, "#22252d", [], "#03040a", 2),
      part(tube(210, 320, 20, 18), M.sh, [[poly([at(210, 6), at(320, 6), at(320, 12), at(210, 12)]), M.hi]], "#03040a", 2),
      part(poly([at(196, -36), at(214, -36), at(214, 36), at(196, 36)]), "#8a8f9c", [[poly([at(196, -36), at(214, -36), at(214, -14), at(196, -14)]), "#5a5e6a"]], "#03040a", 1.6),
      coil(70),
      coil(110),
      coil(150),
      part(poly([at(316, -20), at(372, -58), at(380, -58), at(380, 58), at(372, 58), at(316, 20)]), "#3a3e4a", [[poly([at(316, -20), at(372, -58), at(380, -58), at(380, -20)]), "#22252d"], [brush([at(326, 14), at(370, 44)], 4, { a: 0.2, b: 0.2 }), M.hi]], "#03040a", 2),
      part(ellipse(...at(378, 0), 14, 58, (Math.atan2(dir[1], dir[0]) * 180) / Math.PI), "#0d1a12", [], "#03040a", 2),
      // a little meter on its side
      part(poly([at(20, 10), at(50, 10), at(50, 28), at(20, 28)].map((p) => [p[0], p[1], 1])), "#0b120d", [], "#03040a", 1.4),
    ]),
    neon(ellipse(...at(378, 0), 9, 44, (Math.atan2(dir[1], dir[0]) * 180) / Math.PI), SUDO.neon, SUDO.core, 4),
    tag("ellipse", { cx: at(380, 0)[0], cy: at(380, 0)[1], rx: 30, ry: 30, fill: SUDO.core, filter: "url(#glow)", opacity: 0.9 }),
    fill(brush([dish[0], dish[1], at(470, 0)], 120, { a: 0.1, b: 0.6, w0: 0.3 }), SUDO.neon, { opacity: 0.18, filter: "url(#soft)" }),
    neon(sm([at(28, 19), at(44, 19)], false), SUDO.neon, SUDO.core, 2),
    // a coiled cable from its back to the pack
    line(sm([at(-6, 0), [384, 740], [430, 760], [480, 740], [520, 700]], false), "#15171c", 7),
    inked(part(fist, "#202128", [[sm([[320, 640], [356, 660], [350, 716], [320, 716]]), "#121318"], [brush([[288, 652], [312, 640]], 5, { a: 0.3, b: 0.3 }), "#4a4c5a"], ...[664, 682, 700].map((y) => [brush([[300, y], [334, y + 6]], 2.2, { a: 0, b: 0.3 }), "#07070a"])], "#03040a", 2)),
  ]);
}

function sudoArt() {
  const hair = sudoHair();
  const head = sudoHead();
  const body = sudoBody();
  return (
    fill(ellipse(410, 520, 350, 450), "url(#halo)") +
    figure([
      body.pack,
      body.jacket,
      lit([hair.back, head.skin, head.features, head.glasses, hair.front], "rimHair"),
      body.phones,
      sudoBlaster(),
    ])
  );
}

// =============================================================== CHROME =====
// v3.4. The heavy hitter: deep brown skin, a platinum mohawk of swept-back
// spikes over shaved sides, magenta cyber eyes, a chrome plate on her temple
// and cables down her neck; a graphite armour vest, a spiked chrome pauldron
// over her chrome cyber arm, whose fist holds the Piledriver resting on her
// shoulder (the big hydraulic head up behind her, its piston ram out to the
// left); her far shoulder bare, muscle and a spiked gauntlet. Light: the key
// from the top left, the magenta rim from behind on the right.
const CHROME = {
  id: "chrome",
  color: "#ff4fd8",
  rim: "#ff9be8",
  key: "#d4c8ff",
  ink: "#0e060c",
  skin: { base: "#a2643f", sh: "#76432b", deep: "#4e2618", hi: "#cb8c60", line: "#3a160c", ink: "#22100a" },
  stub: { base: "#3c2c34", sh: "#2a1c22", hi: "#6e5a68", line: "#2a1a20" },
  hair: { base: "#e6e4f4", sh: "#aaa6ca", deep: "#6e6a94", hi: "#ffffff", spec: "#ffffff", line: "#3c3862", ink: "#221e3a" },
  chrome: { base: "#aeb0c8", sh: "#6a6a88", deep: "#34324c", hi: "#eceaff", spec: "#ffffff", line: "#141222" },
  vest: { base: "#2a2632", sh: "#17141d", deep: "#0b090f", hi: "#4e4860", spec: "#cfc8e8" },
  steel: { base: "#3e3850", sh: "#231f2e", deep: "#121018", hi: "#6e6688", spec: "#e0dcf4" },
  grip: { base: "#4a2438", sh: "#2a1220", hi: "#6e3a54" },
  neon: "#ff4fd8",
  core: "#ffe0f8",
  face: [232, 92, 376],
};

function chromeDefs() {
  return tag("defs", {}, [
    tag("radialGradient", { id: "litC", cx: "50%", cy: "50%", r: "50%" }, [
      tag("stop", { offset: "0", "stop-color": "#d4c8ff", "stop-opacity": 0.3 }),
      tag("stop", { offset: "1", "stop-color": "#d4c8ff", "stop-opacity": 0 }),
    ]),
    tag("linearGradient", { id: "lowC", x1: 0, y1: 0, x2: 0, y2: 1 }, [
      tag("stop", { offset: "0", "stop-color": "#05030a", "stop-opacity": 0 }),
      tag("stop", { offset: "1", "stop-color": "#05030a", "stop-opacity": 0.55 }),
    ]),
    tag("radialGradient", { id: "magC", cx: "50%", cy: "50%", r: "50%" }, [
      tag("stop", { offset: "0", "stop-color": "#ff4fd8", "stop-opacity": 0.6 }),
      tag("stop", { offset: "1", "stop-color": "#ff4fd8", "stop-opacity": 0 }),
    ]),
    tag("linearGradient", { id: "irisC", x1: 0, y1: 0, x2: 0, y2: 1 }, [
      tag("stop", { offset: "0", "stop-color": "#4a0040" }),
      tag("stop", { offset: "0.45", "stop-color": "#d8209e" }),
      tag("stop", { offset: "0.8", "stop-color": "#ff6ee0" }),
      tag("stop", { offset: "1", "stop-color": "#ffd0f4" }),
    ]),
    // chrome: a bright sky above a dark horizon band, the street's glow below
    tag("linearGradient", { id: "chromeC", x1: 0, y1: 0, x2: 0, y2: 1 }, [
      tag("stop", { offset: "0", "stop-color": "#f4f2ff" }),
      tag("stop", { offset: "0.38", "stop-color": "#b8b8d2" }),
      tag("stop", { offset: "0.5", "stop-color": "#3a3852" }),
      tag("stop", { offset: "0.62", "stop-color": "#6a6888" }),
      tag("stop", { offset: "1", "stop-color": "#8a5a8e" }),
    ]),
  ]);
}

// A chrome part: the environment gradient, a dark rim on the shadow side,
// one sharp highlight
function chromePart(d, ox = 6, oy = 6, hiPts = null, hiW = 8) {
  const C = CHROME.chrome;
  return part(d, "url(#chromeC)", [moved(d, ox, oy, C.deep, { opacity: 0.55 }), ...(hiPts ? [[brush(hiPts, hiW, { a: 0.3, b: 0.4 }), C.spec, 0.9]] : [])], C.line, 2.2);
}

// A spike: a sharp chrome cone (a lock shape: a blunt root, a point)
function spike(pts, w) {
  const d = lock(pts, w, { b: 1 });
  const C = CHROME.chrome;
  return part(d, C.base, [moved(d, w * 0.18, w * 0.1, C.sh), [lock(pts.map((p) => [p[0] - w * 0.12, p[1] - 2]), w * 0.3, { b: 1 }), C.spec, 0.9]], C.line, 2);
}

function chromeHair() {
  const H = CHROME.hair;
  // the mohawk: locks rooted along her head's centre line, swept up and
  // back into points (leaf shapes, like Sudo's clumps), over a darker root
  const clump = (spine, w) => {
    const d = brush(spine, w, { a: 0.28, b: 0.62, w0: 0.3, bulge: 0.12 });
    return part(d, H.sh, [
      moved(d, -w * 0.16, -w * 0.1, H.base),
      [brush(spine.slice(0, 3).map((p) => [p[0] - w * 0.14, p[1] - 4]), w * 0.28, { a: 0.4, b: 0.5 }), H.hi, 0.9],
      [brush(spine.slice(1).map((p) => [p[0] + w * 0.14, p[1] + 3]), 2.4, { a: 0.3, b: 0.4 }), H.line, 0.55],
      [brush(spine.map((p) => [p[0] + w * 0.22, p[1] + w * 0.12]), w * 0.3, { a: 0.3, b: 0.5 }), H.deep, 0.55],
    ], H.line, 1.8);
  };
  const root = sm([[300, 236], [304, 196], [332, 160], [380, 140], [428, 144], [458, 172], [464, 216], [440, 200], [400, 178], [350, 182], [318, 212]]);
  return inked(
    [
      part(root, H.deep, [[brush([[316, 206], [346, 172], [396, 156], [440, 170]], 10, { a: 0.3, b: 0.3 }), H.sh, 0.9]], H.line, 1.8),
      clump([[318, 214], [290, 216], [262, 236]], 36),
      clump([[336, 190], [298, 170], [254, 164]], 46),
      clump([[360, 172], [324, 138], [282, 114]], 54),
      clump([[390, 164], [366, 118], [332, 80]], 58),
      clump([[418, 168], [410, 120], [392, 68]], 58),
      clump([[440, 186], [450, 140], [446, 94]], 50),
      clump([[456, 214], [472, 172], [488, 132]], 40),
    ],
    "inkHair"
  );
}

function chromeHead() {
  const S = CHROME.skin;
  const T = CHROME.stub;
  const face = sm([[316, 238], [404, 216], [486, 238], [500, 296], [494, 326], [502, 352], [498, 392], [484, 424], [462, 452, 1], [430, 460], [396, 450], [362, 426], [338, 394], [322, 346], [312, 292]]);
  const skull = sm([[312, 334], [298, 272], [304, 208], [334, 162], [390, 134], [448, 132], [492, 150], [512, 182], [510, 224], [494, 248], [462, 238], [404, 222], [340, 240]]);
  const neck = sm([[332, 380], [346, 440], [338, 492, 1], [478, 498, 1], [474, 454], [462, 452], [430, 460], [396, 450]]);
  const ear = sm([[340, 318], [318, 312], [304, 334], [308, 362], [326, 380], [346, 372]]);
  const plate = sm([[312, 248, 1], [362, 236, 1], [378, 268, 1], [372, 302, 1], [330, 308, 1], [306, 290, 1]]);
  const skin = inked(
    [
      // the shaved scalp: skin under a soft-edged haze of platinum stubble
      part(skull, S.base, [
        [sm([[480, 150], [540, 200], [540, 300], [500, 270], [470, 200]]), S.sh],
        fill(sm([[290, 330], [292, 200], [340, 140], [420, 116], [500, 136], [540, 200], [540, 250], [480, 236], [404, 226], [340, 248], [318, 300]]), T.base, { opacity: 0.85, filter: "url(#soft)" }),
        [brush([[316, 226], [336, 180], [384, 150], [432, 144]], 22, { a: 0.3, b: 0.4 }), T.hi, 0.6],
        tag("ellipse", { cx: 380, cy: 190, rx: 90, ry: 60, fill: "url(#litC)" }),
      ]),
      part(neck, S.sh, [[sm([[326, 384], [376, 432], [372, 500], [326, 500]]), S.base, 0.5], [sm([[340, 400], [474, 440], [474, 470], [380, 462]]), S.deep, 0.7], tag("ellipse", { cx: 410, cy: 490, rx: 70, ry: 26, fill: "url(#magC)" })], S.line, 1.6),
      part(face, S.base, [
        // the far side turns away from the key; brow and cheekbone shadows
        [sm([[540, 230], [488, 240], [480, 292], [484, 326], [480, 352], [484, 388], [472, 420], [456, 450], [540, 480]]), S.sh],
        [sm([[316, 238], [404, 220], [486, 240], [500, 296], [470, 300], [440, 296], [404, 300], [370, 296], [340, 306], [322, 320]]), S.sh, 0.45],
        [sm([[318, 300], [346, 320], [352, 380], [372, 424], [340, 410], [312, 352]]), S.sh, 0.85],
        [brush([[352, 364], [384, 376], [414, 376]], 10, { a: 0.4, b: 0.4 }), S.hi, 0.6],
        [brush([[440, 236], [470, 246], [488, 268]], 8, { a: 0.4, b: 0.5 }), S.hi, 0.5],
        // her magenta collar lights her jaw from below
        tag("ellipse", { cx: 424, cy: 474, rx: 74, ry: 34, fill: "url(#magC)" }),
      ]),
      part(ear, S.base, [[sm([[336, 326], [322, 328], [318, 350], [330, 366], [340, 360]]), S.sh], [brush([[330, 330], [322, 344], [328, 360]], 3, { a: 0.3, b: 0.3 }), S.deep]], S.line, 1.6),
    ],
    "inkSkin"
  );
  // cyberware: a chrome plate on her temple (bolts, a magenta seam), a cuff
  // on her ear, two cables from behind her ear down into her shoulder
  const cyber = group([
    inked([
      chromePart(plate, 4, 5, [[322, 254], [356, 244]], 5),
      part(ellipse(326, 262, 4.5, 4.5), CHROME.chrome.hi, [], CHROME.chrome.line, 1.4),
      part(ellipse(360, 292, 4.5, 4.5), CHROME.chrome.hi, [], CHROME.chrome.line, 1.4),
      chromePart(sm([[322, 312], [340, 308], [346, 326], [330, 334], [318, 326]]), 3, 3),
      part(brush([[318, 372], [308, 420], [290, 470], [262, 506]], 12, { a: 0, b: 0, n: 16 }), "#2a2632", [[brush([[320, 372], [310, 420], [292, 470]], 4, { a: 0, b: 0 }), "#4e4860"]], "#0e060c", 1.8),
      part(brush([[334, 380], [328, 430], [318, 478], [300, 512]], 10, { a: 0, b: 0, n: 16 }), "#2a2632", [[brush([[336, 380], [330, 430], [320, 478]], 3, { a: 0, b: 0 }), "#4e4860"]], "#0e060c", 1.8),
    ], "inkThin"),
    neon(sm([[312, 300], [340, 304], [370, 298]], false), CHROME.neon, CHROME.core, 2.2),
    neon(sm([[312, 430], [302, 462]], false), CHROME.neon, CHROME.core, 2),
    neon(sm([[326, 440], [318, 470]], false), CHROME.neon, CHROME.core, 2),
  ]);
  // cyber eyes (magenta irises with a glowing ring), a narrow hard look
  const eyes = group([
    animeEye({
      open: sm([[432, 346, 1], [420, 331], [398, 325], [374, 328], [358, 341, 1], [374, 351], [398, 355], [418, 351]]),
      iris: [397, 340, 13.5, 14.5],
      grad: "irisC",
      pupil: "#2a0024",
      ring: "#4a0040",
      lid: sm([[340, 300], [440, 300], [440, 336], [400, 330], [360, 340]]),
      lidColor: "#3a1410",
      upper: brush([[436, 348], [422, 330], [398, 323], [372, 326], [356, 340], [346, 338]], 8, { a: 0.4, b: 0.2, w0: 0.3, w1: 0.4 }),
      lower: brush([[362, 345], [378, 353], [400, 357], [418, 353]], 2.4, { a: 0.4, b: 0.4 }),
      lash: "#140608",
      lowerColor: "#5a2a22",
      white: "#f6ecef",
      glow: CHROME.neon,
    }),
    animeEye({
      open: sm([[462, 346, 1], [467, 332], [480, 327], [493, 331, 1], [490, 343], [480, 350], [468, 349]]),
      iris: [481, 339, 8, 13.5],
      grad: "irisC",
      pupil: "#2a0024",
      ring: "#4a0040",
      lid: sm([[450, 300], [500, 300], [500, 334], [480, 330], [460, 338]]),
      lidColor: "#3a1410",
      upper: brush([[459, 348], [466, 330], [480, 324], [496, 329], [502, 325]], 6.5, { a: 0.3, b: 0.2, w0: 0.4, w1: 0.5 }),
      lower: brush([[470, 351], [482, 352], [491, 346]], 2, { a: 0.4, b: 0.4 }),
      lash: "#140608",
      lowerColor: "#5a2a22",
      white: "#f6ecef",
      glow: CHROME.neon,
    }),
  ]);
  const features = group([
    // heavy, level brows; a small scar through the near one
    fill(brush([[438, 314], [410, 303], [380, 300], [352, 306]], 11, { a: 0.1, b: 0.4, w0: 0.9 }), "#24100c"),
    fill(brush([[460, 309], [480, 300], [500, 302]], 8.5, { a: 0.1, b: 0.4, w0: 0.9 }), "#24100c"),
    line(sm([[388, 292], [394, 314]], false), "#d89a78", 2.4),
    eyes,
    // nose: a broad bridge's shade, the nostrils
    fill(brush([[466, 350], [473, 368], [480, 384]], 6.5, { a: 0.4, b: 0.3 }), S.sh, { opacity: 0.85 }),
    fill(sm([[466, 389, 1], [486, 385, 1], [478, 395]]), S.deep),
    fill(brush([[450, 384], [458, 392]], 3.4, { a: 0.3, b: 0.3 }), S.deep, { opacity: 0.8 }),
    tag("circle", { cx: 480, cy: 380, r: 1.6, fill: "#fff", opacity: 0.7 }),
    // full lips, a sure half-smile (up at her far corner)
    fill(sm([[424, 406, 1], [442, 403], [454, 406], [466, 402], [482, 396, 1], [468, 410], [448, 413], [432, 411]]), "#5a2024"),
    fill(sm([[430, 413], [450, 415], [470, 410], [474, 418], [452, 428], [434, 423]]), "#8c3c38"),
    fill(lock([[440, 420], [456, 419]], 3.4, { b: 1 }), "#c87664", { opacity: 0.85 }),
    fill(brush([[420, 405], [446, 411], [470, 405], [484, 395]], 3.2, { a: 0.2, b: 0.2, w0: 0.4 }), "#24080a"),
  ]);
  return { skin, cyber, features };
}

// The Piledriver, drawn in its own frame: x along the head's long axis (the
// ram at -x), y down the haft. Placed with its head up-left behind her.
const HAMMER_AT = { x: 165, y: 215, rot: -19.2 };

function chromeHammer() {
  const T = CHROME.steel;
  const C = CHROME.chrome;
  const G = CHROME.grip;
  const H = HAMMER_AT;
  const local = (kids) => group(kids, { transform: `translate(${H.x} ${H.y}) rotate(${H.rot})` });
  const haft = poly([[-13, 60, 1], [13, 60, 1], [13, 700, 1], [-13, 700, 1]]);
  const grip = poly([[-15, 450, 1], [15, 450, 1], [15, 660, 1], [-15, 660, 1]]);
  const head = sm([[-104, -62, 1], [104, -62, 1], [104, 62, 1], [-104, 62, 1]]);
  const band = (x) => sm([[x - 10, -68, 1], [x + 10, -68, 1], [x + 10, 68, 1], [x - 10, 68, 1]]);
  const hammer = lit([
    inked(
      local([
        // hydraulic hoses from the back of the head down to the cylinder
        line(sm([[70, 58], [60, 120], [30, 160], [16, 200]], false), "#0e060c", 13),
        line(sm([[70, 58], [60, 120], [30, 160], [16, 200]], false), "#2e2a36", 8),
        line(sm([[86, 58], [80, 130], [44, 176], [18, 220]], false), "#0e060c", 11),
        line(sm([[86, 58], [80, 130], [44, 176], [18, 220]], false), "#24202c", 6),
        part(haft, T.base, [[poly([[2, 60], [13, 60], [13, 700], [2, 700]]), T.sh], [poly([[-11, 60], [-5, 60], [-5, 700], [-11, 700]]), T.hi, 0.8]], "#0e060c", 2.4),
        // the hydraulic cylinder along the haft
        chromePart(sm([[-30, 70, 1], [-14, 70, 1], [-14, 200, 1], [-30, 200, 1]]), 4, 0, [[-26, 80], [-26, 190]], 3),
        part(poly([[-24, 200, 1], [-20, 200, 1], [-20, 260, 1], [-24, 260, 1]]), C.hi, [], "#0e060c", 1.6),
        part(grip, G.base, [
          ...[470, 500, 530, 560, 590, 620, 650].map((y) => [poly([[-15, y, 1], [15, y + 8, 1], [15, y + 14, 1], [-15, y + 6, 1]]), G.sh]),
          [poly([[-13, 450], [-7, 450], [-7, 660], [-13, 660]]), G.hi, 0.7],
        ], "#0e060c", 2.2),
        chromePart(sm([[-20, 694, 1], [20, 694, 1], [24, 716, 1], [0, 728], [-24, 716, 1]]), 3, 4),
        // the head: gunmetal, chrome bands at each end, the collar
        part(head, T.base, [
          [sm([[-104, 10], [104, 10], [104, 62], [-104, 62]]), T.sh],
          [sm([[-104, 36], [104, 36], [104, 62], [-104, 62]]), T.deep, 0.8],
          [brush([[-88, -44], [80, -44]], 10, { a: 0.1, b: 0.1 }), T.hi, 0.9],
          [brush([[-80, -48], [-10, -48]], 3, { a: 0.1, b: 0.3 }), T.spec, 0.8],
          tag("ellipse", { cx: -40, cy: -30, rx: 90, ry: 40, fill: "url(#litC)" }),
        ], "#0e060c", 2.6),
        chromePart(band(-74), 4, 8, [[-80, -56], [-80, 30]], 3),
        chromePart(band(74), 4, 8, [[68, -56], [68, 30]], 3),
        chromePart(sm([[-24, 58, 1], [24, 58, 1], [20, 84, 1], [-20, 84, 1]]), 3, 5),
        // the striking face: a piston ram (out), and the exhaust on the back
        chromePart(sm([[-104, -44, 1], [-132, -44, 1], [-138, -36, 1], [-138, 36, 1], [-132, 44, 1], [-104, 44, 1]]), 5, 6, [[-126, -34], [-126, 20]], 4),
        part(sm([[-138, -30, 1], [-150, -30, 1], [-150, 30, 1], [-138, 30, 1]]), C.sh, [[poly([[-150, -30], [-144, -30], [-144, 30], [-150, 30]]), C.hi, 0.8]], "#0e060c", 2),
        chromePart(sm([[104, -36, 1], [124, -30, 1], [128, 0], [124, 30, 1], [104, 36, 1]]), 4, 5),
        part(sm([[110, -18, 1], [122, -14, 1], [122, 14, 1], [110, 18, 1]]), "#0e060c", [], null),
      ])
    ),
    // the magenta core through the head, and its seams
    local([
      tag("rect", { x: -22, y: -40, width: 44, height: 80, rx: 8, fill: "#16081a", stroke: "#0e060c", "stroke-width": 2.4 }),
      neon(sm([[-12, -28, 1], [12, -28, 1], [12, 28, 1], [-12, 28, 1]]), CHROME.neon, CHROME.core, 3.6),
      tag("rect", { x: -6, y: -20, width: 12, height: 40, rx: 4, fill: CHROME.core, filter: "url(#glow)" }),
      neon(sm([[-96, 24], [-30, 24]], false), CHROME.neon, CHROME.core, 2),
      neon(sm([[30, 24], [96, 24]], false), CHROME.neon, CHROME.core, 2),
      neon(sm([[116, -10], [116, 10]], false), CHROME.neon, CHROME.core, 2.4),
    ]),
  ]);
  return hammer;
}

function chromeBody() {
  const V = CHROME.vest;
  const S = CHROME.skin;
  const C = CHROME.chrome;
  const out = {};
  // her far side: the bare shoulder and arm (muscle), the spiked gauntlet
  const delt = sm([[500, 498], [574, 494], [640, 522], [676, 590], [668, 668], [620, 704], [566, 668], [538, 600]]);
  const upper = sm([[588, 640], [672, 612], [712, 700], [718, 800], [694, 892], [612, 904], [596, 800], [586, 700]]);
  const gaunt = sm([[598, 866], [690, 856], [714, 940], [716, 1012, 1], [588, 1012, 1], [588, 940]]);
  out.far = lit([
    inked([
      part(upper, S.sh, [
        [sm([[588, 640], [640, 628], [656, 700], [640, 800], [620, 900], [600, 900]]), S.base, 0.75],
        // the biceps' bulge and the triceps' edge
        [brush([[604, 676], [626, 740], [628, 820]], 16, { a: 0.4, b: 0.4 }), S.hi, 0.55],
        [brush([[676, 660], [694, 760], [684, 860]], 5, { a: 0.3, b: 0.4 }), S.deep, 0.8],
        [sm([[666, 640], [720, 640], [720, 900], [676, 900]]), S.deep, 0.55],
      ], S.line, 2),
      part(gaunt, "url(#chromeC)", [moved(gaunt, 8, 6, C.deep, { opacity: 0.55 }), [brush([[606, 880], [604, 960]], 6, { a: 0.3, b: 0.4 }), C.spec, 0.9]], C.line, 2.2),
      spike([[690, 896], [736, 880], [772, 874]], 26),
      spike([[700, 956], [746, 946], [778, 944]], 24),
      part(delt, S.base, [[sm([[560, 500], [640, 520], [670, 600], [650, 680], [610, 690], [600, 600]]), S.sh], [brush([[528, 520], [560, 520], [600, 540]], 12, { a: 0.4, b: 0.4 }), S.hi, 0.6]], S.line, 2),
    ]),
    inked([
      chromePart(sm([[506, 520], [536, 486], [588, 470], [640, 482], [672, 516], [668, 560], [622, 548], [560, 548]]), 6, 8, [[540, 496], [590, 482], [630, 490]], 6),
      spike([[576, 486], [596, 430], [614, 392]], 32),
      spike([[628, 500], [666, 452], [700, 428]], 28),
    ]),
    neon(sm([[512, 528], [560, 556], [622, 556], [664, 566]], false), CHROME.neon, CHROME.core, 2.2),
  ]);
  // the vest: graphite armour plates, magenta seams; a raised collar
  const torso = sm([[300, 498], [242, 512], [192, 540], [162, 600], [166, 700], [182, 800], [198, 900], [206, 1012, 1], [584, 1012, 1], [590, 900], [604, 800], [616, 700], [618, 612], [600, 560], [560, 520], [480, 500]]);
  const collar = sm([[308, 484, 1], [356, 494], [410, 500], [460, 498], [486, 488, 1], [494, 520], [496, 548, 1], [400, 556], [300, 548, 1], [300, 516]]);
  const plate = (y) => sm([[204, y], [300, y + 10], [400, y + 14], [500, y + 10], [600, y], [600, y + 8], [500, y + 18], [400, y + 22], [300, y + 18], [204, y + 8]]);
  out.torso = lit([
    inked([
      part(torso, V.base, [
        [sm([[486, 512], [620, 520], [620, 1012], [486, 1012], [500, 900], [496, 800], [506, 700], [520, 620]]), V.sh],
        [sm([[150, 540], [212, 590], [222, 700], [238, 820], [250, 1012], [150, 1012]]), V.sh],
        // the chest plates' form and gloss
        [brush([[268, 586], [330, 610], [380, 650], [392, 700]], 36, { a: 0.4, b: 0.5 }), V.hi],
        [brush([[286, 596], [334, 622], [362, 656]], 7, { a: 0.4, b: 0.5 }), V.spec, 0.85],
        [brush([[430, 610], [470, 640], [486, 690]], 22, { a: 0.4, b: 0.5 }), V.hi, 0.6],
        [brush([[392, 560], [398, 640], [404, 720]], 5, { a: 0.2, b: 0.2 }), V.deep],
        // segmented belly plates
        ...[760, 820, 880, 940].map((y) => [plate(y), V.deep, 0.9]),
        ...[770, 830, 890].map((y) => [brush([[240, y + 22], [320, y + 30], [380, y + 32]], 5, { a: 0.3, b: 0.4 }), V.hi, 0.7]),
        tag("ellipse", { cx: 320, cy: 640, rx: 190, ry: 220, fill: "url(#litC)" }),
        tag("rect", { x: 140, y: 800, width: 480, height: 220, fill: "url(#lowC)" }),
      ]),
      part(collar, V.base, [[sm([[446, 488], [500, 488], [500, 556], [440, 556]]), V.sh], [brush([[316, 506], [372, 516], [430, 520]], 9, { a: 0.3, b: 0.4 }), V.hi]], "#0b090f", 2.2),
    ]),
    // magenta seams: the collar's edge, down the chest, the armholes
    neon(sm([[310, 488], [360, 498], [420, 503], [482, 492]], false), CHROME.neon, CHROME.core, 2.6),
    neon(sm([[402, 560], [406, 660], [410, 740]], false), CHROME.neon, CHROME.core, 2.4),
    neon(sm([[520, 530], [568, 580], [592, 660]], false), CHROME.neon, CHROME.core, 2.4),
    ...[760, 820, 880, 940].map((y) => neon(sm([[226, y + 4], [300, y + 13]], false), CHROME.neon, CHROME.core, 1.6)),
  ]);
  // her near arm: the chrome cyber arm, a piston at the elbow, the fist round
  // the Piledriver's grip; the big spiked pauldron over it
  const up = sm([[126, 590], [262, 590], [270, 700], [272, 800], [262, 866], [204, 884], [158, 846], [134, 760], [122, 680]]);
  const fore = sm([[198, 888], [224, 830], [272, 774], [318, 730], [372, 742], [358, 806], [306, 862], [260, 914]]);
  const fist = sm([[300, 690], [346, 668], [394, 686], [404, 734], [380, 772], [324, 778], [296, 744]]);
  out.arm = lit([
    inked([
      part(up, "url(#chromeC)", [moved(up, 10, 4, C.deep, { opacity: 0.5 }), [brush([[150, 620], [142, 720], [150, 820]], 10, { a: 0.3, b: 0.4 }), C.spec, 0.9], [brush([[200, 640], [214, 760], [210, 850]], 4, { a: 0.2, b: 0.2 }), C.line, 0.8]], C.line, 2.4),
      part(ellipse(232, 866, 40, 36, -20), "#1e1a28", [[ellipse(240, 874, 30, 26, -20), "#0e0c14"]], C.line, 2.2),
      chromePart(ellipse(228, 862, 20, 18, -20), 3, 3, [[220, 852], [232, 848]], 4),
      // the piston: a sleeve on the upper arm, a bright rod across the elbow
      part(sm([[250, 760, 1], [268, 760, 1], [272, 830, 1], [254, 830, 1]]), "#3a3650", [], C.line, 1.6),
      line(sm([[262, 830], [292, 860]], false), C.line, 9),
      line(sm([[262, 830], [292, 860]], false), C.spec, 4),
      part(fore, "url(#chromeC)", [moved(fore, 6, 10, C.deep, { opacity: 0.55 }), [brush([[226, 846], [270, 796], [312, 752]], 7, { a: 0.3, b: 0.4 }), C.spec, 0.9], [brush([[246, 880], [290, 836], [330, 800]], 3, { a: 0.2, b: 0.2 }), C.line, 0.8]], C.line, 2.4),
      part(fist, "url(#chromeC)", [moved(fist, 6, 8, C.deep, { opacity: 0.6 }), ...[[300, 712, 398, 714], [298, 734, 392, 740], [304, 756, 380, 762]].map(([x0, y0, x1, y1]) => [brush([[x0, y0], [(x0 + x1) / 2, y0 - 6], [x1, y1]], 3.4, { a: 0.15, b: 0.15 }), C.line, 0.95]), [brush([[316, 688], [352, 676]], 5, { a: 0.3, b: 0.4 }), C.spec, 0.9]], C.line, 2.4),
      chromePart(sm([[326, 676], [362, 664], [394, 678], [388, 696], [356, 700], [330, 696]]), 3, 4, [[338, 676], [364, 670]], 3.5),
    ]),
    neon(sm([[238, 850], [282, 800], [328, 758]], false), CHROME.neon, CHROME.core, 2.2),
    ...[[356, 682], [380, 694], [392, 718]].map(([x, y]) => tag("circle", { cx: x, cy: y, r: 3, fill: CHROME.core, filter: "url(#glow)" })),
  ]);
  const pd = sm([[302, 524], [278, 484], [220, 462], [158, 468], [112, 500], [94, 552], [108, 604], [150, 616], [212, 600], [266, 588], [302, 560]]);
  out.pauldron = lit([
    inked([
      spike([[116, 508], [74, 452], [44, 414]], 40),
      spike([[162, 478], [144, 404], [138, 350]], 42),
      spike([[214, 470], [222, 404], [236, 362]], 36),
      part(pd, "url(#chromeC)", [moved(pd, 8, 10, C.deep, { opacity: 0.55 }), [brush([[128, 512], [176, 482], [236, 476]], 9, { a: 0.3, b: 0.4 }), C.spec, 0.95], [brush([[110, 590], [180, 600], [260, 578]], 4, { a: 0.2, b: 0.2 }), C.line, 0.8]], C.line, 2.6),
      part(ellipse(132, 596, 5, 5), C.hi, [], C.line, 1.4),
      part(ellipse(250, 580, 5, 5), C.hi, [], C.line, 1.4),
    ]),
    neon(sm([[100, 588], [150, 604], [214, 592], [274, 572]], false), CHROME.neon, CHROME.core, 2.6),
  ]);
  return out;
}

function chromeArt() {
  const head = chromeHead();
  const body = chromeBody();
  return (
    fill(ellipse(410, 520, 360, 460), "url(#halo)") +
    figure([body.far, body.torso, chromeHammer(), body.pauldron, body.arm, lit([head.skin, head.cyber, head.features, chromeHair()], "rimHair")])
  );
}

// ================================================================ FLYER =====
// v3.4. The pilot: a petite woman with a quick, sure grin, a dark bob under
// a gunmetal flight helmet, its amber goggles pushed up on the brow, an ear
// cup with a mic boom; an amber scarf streaming back in the wind; a slate
// bomber jacket with a shearling collar, a harness and a hornet patch. Two
// of her Hornet Drones hover at her shoulder, eyes lit. Light: the key from
// the top left, the amber rim from behind on the right.
const FLYER = {
  id: "flyer",
  color: "#ffb02e",
  rim: "#ffd27a",
  key: "#cfdcff",
  ink: "#0a0806",
  skin: { base: "#ecb890", sh: "#c98a6a", deep: "#9c5a46", hi: "#fde6d0", line: "#7a3a28", ink: "#4a2014" },
  hair: { base: "#2e2420", sh: "#1c1512", deep: "#0e0a08", hi: "#5e4a3c", spec: "#a88a74", line: "#080504", ink: "#0a0605" },
  helmet: { base: "#4c5464", sh: "#2c323e", deep: "#181c24", hi: "#7c869a", spec: "#e8eeff" },
  jacket: { base: "#36425c", sh: "#222a3c", deep: "#141a26", hi: "#58688c", spec: "#cad6f2" },
  fleece: { base: "#eee0c4", sh: "#c8b292", hi: "#fff8ec", line: "#6a5236" },
  scarf: { base: "#f28a24", sh: "#c4580e", deep: "#8a3608", hi: "#ffc274", line: "#5a1e04" },
  metal: { base: "#5a6070", sh: "#343a46", hi: "#a8b0c4", spec: "#f4f6ff" },
  neon: "#ffb02e",
  core: "#fff2cc",
  face: [236, 100, 372],
};

function flyerDefs() {
  return tag("defs", {}, [
    tag("radialGradient", { id: "litF", cx: "50%", cy: "50%", r: "50%" }, [
      tag("stop", { offset: "0", "stop-color": "#cfdcff", "stop-opacity": 0.3 }),
      tag("stop", { offset: "1", "stop-color": "#cfdcff", "stop-opacity": 0 }),
    ]),
    tag("linearGradient", { id: "lowF", x1: 0, y1: 0, x2: 0, y2: 1 }, [
      tag("stop", { offset: "0", "stop-color": "#040306", "stop-opacity": 0 }),
      tag("stop", { offset: "1", "stop-color": "#040306", "stop-opacity": 0.55 }),
    ]),
    tag("radialGradient", { id: "ambF", cx: "50%", cy: "50%", r: "50%" }, [
      tag("stop", { offset: "0", "stop-color": "#ffb02e", "stop-opacity": 0.6 }),
      tag("stop", { offset: "1", "stop-color": "#ffb02e", "stop-opacity": 0 }),
    ]),
    tag("linearGradient", { id: "irisF", x1: 0, y1: 0, x2: 0, y2: 1 }, [
      tag("stop", { offset: "0", "stop-color": "#2a1206" }),
      tag("stop", { offset: "0.45", "stop-color": "#7a3e14" }),
      tag("stop", { offset: "0.8", "stop-color": "#c87a2a" }),
      tag("stop", { offset: "1", "stop-color": "#f4c27a" }),
    ]),
    // the goggles' amber glass: the sky in the top, the city's glow below
    tag("linearGradient", { id: "lensF", x1: 0, y1: 0, x2: 0.4, y2: 1 }, [
      tag("stop", { offset: "0", "stop-color": "#fff2c8" }),
      tag("stop", { offset: "0.35", "stop-color": "#ffb02e" }),
      tag("stop", { offset: "0.7", "stop-color": "#b8600c" }),
      tag("stop", { offset: "1", "stop-color": "#5a2a06" }),
    ]),
  ]);
}

// A Hornet Drone (facing right), centred on (cx, cy), k times the base size
function hornet(cx, cy, k) {
  const H = FLYER.helmet;
  const P = (x, y) => [cx + x * k, cy + y * k];
  const pts = (list) => list.map(([x, y, c]) => (c ? [...P(x, y), 1] : P(x, y)));
  const thorax = sm(pts([[-30, -4], [-10, -26], [24, -24], [42, -6], [36, 18], [6, 26], [-24, 18]]));
  const abdomen = sm(pts([[-24, -14], [-62, -22], [-100, -10], [-112, 6], [-96, 22], [-56, 26], [-24, 16]]));
  const headD = sm(pts([[30, -16], [56, -20], [74, -4], [70, 16], [46, 22], [30, 12]]));
  const gun = sm(pts([[44, 16, 1], [104, 14, 1], [106, 24, 1], [46, 30, 1]]));
  const stripe = (x) => sm(pts([[x, -24], [x + 12, -24], [x + 16, 26], [x + 4, 26]]));
  const rotor = (x, y, rx) => tag("ellipse", { cx: P(x, y)[0], cy: P(x, y)[1], rx: rx * k, ry: 7 * k, fill: "#e8ecf8", opacity: 0.55 });
  return lit(
    [
      inked([
        line(sm(pts([[-14, -18], [-24, -42]]), false), "#0a0806", 7 * k),
        line(sm(pts([[16, -20], [24, -44]]), false), "#0a0806", 7 * k),
        part(ellipse(...P(-26, -46), 38 * k, 8 * k), "#1c2028", [], "#0a0806", 2),
        part(ellipse(...P(26, -48), 34 * k, 8 * k), "#1c2028", [], "#0a0806", 2),
        part(abdomen, "#ffb02e", [moved(abdomen, 6 * k, 8 * k, "#c06a10"), ...[-90, -70, -50].map((x) => [stripe(x), "#141010"]), [brush(pts([[-96, -8], [-40, -16]]), 6 * k, { a: 0.3, b: 0.3 }), "#ffe2a0", 0.9]], "#0a0806", 2.2),
        part(gun, "#1c2028", [[brush(pts([[50, 18], [100, 17]]), 3 * k, { a: 0, b: 0 }), "#5a6274"]], "#0a0806", 2),
        part(thorax, H.base, [moved(thorax, 8 * k, 10 * k, H.sh), [brush(pts([[-14, -18], [20, -18]]), 7 * k, { a: 0.3, b: 0.3 }), H.hi], [brush(pts([[-6, -20], [12, -20]]), 2.6 * k, { a: 0.3, b: 0.3 }), H.spec, 0.9]], "#0a0806", 2.2),
        part(headD, "#1a1e26", [[brush(pts([[38, -12], [62, -14]]), 4 * k, { a: 0.3, b: 0.3 }), "#4a5262"]], "#0a0806", 2),
      ], "inkThin"),
      rotor(-26, -50, 40),
      rotor(26, -52, 36),
      tag("ellipse", { cx: P(62, 0)[0], cy: P(62, 0)[1], rx: 9 * k, ry: 11 * k, fill: FLYER.core, filter: "url(#glow)" }),
      tag("circle", { cx: P(64, -3)[0], cy: P(64, -3)[1], r: 3 * k, fill: "#ffffff" }),
    ],
    "rimS"
  );
}

function flyerHelmet() {
  const H = FLYER.helmet;
  const R = FLYER.hair;
  const out = {};
  // the bob behind her: dark hair falling from under the helmet to her jaw
  out.hairBack = inked(
    part(sm([[296, 260], [296, 340], [304, 410], [326, 452], [352, 446], [340, 400], [340, 330], [330, 270]]), R.sh, [[brush([[306, 300], [312, 380], [328, 430]], 10, { a: 0.3, b: 0.5 }), R.hi, 0.7]], R.line, 2),
    "inkHair"
  );
  const shell = sm([[300, 330], [290, 262], [302, 196], [334, 150], [388, 120], [452, 118], [504, 140], [536, 184], [546, 236], [538, 270], [500, 252], [452, 240], [396, 242], [350, 256], [322, 290]]);
  out.shell = inked(
    part(shell, H.base, [
      [sm([[480, 130], [550, 190], [550, 270], [500, 256], [470, 200]]), H.sh],
      [sm([[290, 280], [330, 270], [350, 256], [330, 330], [296, 340]]), H.sh, 0.8],
      // the amber stripe over the crown, the shell's gloss
      [brush([[318, 170], [372, 132], [440, 122], [500, 142]], 18, { a: 0, b: 0 }), "#ffb02e"],
      [brush([[318, 170], [372, 132], [440, 122], [500, 142]], 5, { a: 0, b: 0 }), "#ffe0a0", 0.9],
      [brush([[310, 220], [330, 176], [372, 150]], 16, { a: 0.3, b: 0.4 }), H.hi, 0.9],
      [brush([[318, 214], [338, 180]], 4, { a: 0.3, b: 0.4 }), H.spec, 0.9],
      tag("ellipse", { cx: 380, cy: 180, rx: 100, ry: 60, fill: "url(#litF)" }),
      // the brow rim
      [brush([[322, 292], [350, 262], [400, 246], [456, 246], [500, 256], [540, 272]], 9, { a: 0, b: 0 }), H.deep],
    ], "#0a0806", 2.4),
    "ink"
  );
  // the goggles, pushed up on the brow: amber lenses in dark frames, the strap
  const lensN = ellipse(384, 214, 36, 30, -6);
  const lensF = ellipse(470, 220, 22, 28, 4);
  const frame = (d, cx, cy) => [
    part(d, "#16181e", [], "#0a0806", 2.4),
    clip(d, [
      tag("ellipse", { cx, cy, rx: 30, ry: 26, fill: "url(#lensF)" }),
      fill(poly([[cx - 22, cy - 26], [cx - 4, cy - 26], [cx - 22, cy + 14], [cx - 34, cy + 8]]), "#ffffff", { opacity: 0.55 }),
    ]),
  ];
  out.goggles = lit(
    [
      inked([
        part(brush([[300, 250], [326, 222], [352, 210]], 14, { a: 0, b: 0 }), "#1c1e24", [], "#0a0806", 2),
        ...frame(lensN, 384, 214),
        ...frame(lensF, 470, 220),
        part(sm(box(428, 220, 22, 12, 4)), "#16181e", [], "#0a0806", 2),
      ], "inkThin"),
      tag("ellipse", { cx: 384, cy: 214, rx: 40, ry: 34, fill: "none", stroke: "#ffb02e", "stroke-width": 2, opacity: 0.7 }),
    ],
    "rimS"
  );
  // the ear cup (an amber ring light) and the mic boom to her mouth
  out.cup = lit(
    [
      inked([
        part(ellipse(318, 342, 40, 46, 8), H.base, [[ellipse(326, 350, 36, 42, 8), H.sh], [brush([[296, 318], [306, 304]], 6, { a: 0.3, b: 0.3 }), H.spec, 0.8]], "#0a0806", 2.4),
        part(ellipse(320, 344, 20, 24, 8), "#16181e", [], "#0a0806", 2),
        part(brush([[334, 372], [372, 410], [412, 420]], 7, { a: 0, b: 0 }), "#1c1e24", [], "#0a0806", 1.6),
        part(ellipse(418, 420, 7, 6), "#1c1e24", [], "#0a0806", 1.6),
      ], "inkThin"),
      neon(ellipse(320, 344, 24, 28, 8), FLYER.neon, FLYER.core, 2.4),
      tag("circle", { cx: 420, cy: 420, r: 3, fill: FLYER.core, filter: "url(#glow)" }),
    ],
    "rimS"
  );
  // the fringe under the helmet's rim, and the locks by her cheeks
  const lockF = (spine, w) => {
    const d = lock(spine, w, { b: 0.85 });
    return part(d, R.sh, [moved(d, -w * 0.2, -3, R.base), [lock(spine.map((p) => [p[0] - w * 0.18, p[1]]), w * 0.25, { b: 0.85 }), R.hi, 0.8]], R.line, 1.8);
  };
  out.fringe = inked([
    lockF([[350, 262], [360, 292], [356, 318]], 30),
    lockF([[392, 248], [398, 280], [392, 304]], 34),
    lockF([[434, 246], [444, 274], [446, 296]], 30),
    lockF([[474, 252], [486, 276], [492, 296]], 24),
    lockF([[506, 262], [512, 296], [508, 330]], 20),
    lockF([[350, 300], [352, 360], [366, 420]], 26),
  ], "inkHair");
  return out;
}

function flyerHead() {
  const S = FLYER.skin;
  const face = sm([[318, 238], [400, 220], [480, 240], [494, 296], [488, 326], [496, 352], [492, 392], [478, 426], [458, 454, 1], [432, 458], [400, 444], [368, 418], [342, 386], [324, 342], [314, 292]]);
  const neck = sm([[344, 380], [356, 430], [356, 476, 1], [446, 480, 1], [446, 446], [428, 448], [398, 436]]);
  const skin = inked(
    [
      part(neck, S.sh, [[sm([[340, 390], [380, 430], [376, 480], [340, 480]]), S.base, 0.5], [sm([[350, 400], [446, 436], [446, 458], [380, 452]]), S.deep, 0.7]], S.line, 1.6),
      part(face, S.base, [
        [sm([[540, 230], [484, 240], [476, 292], [480, 326], [476, 352], [480, 384], [466, 416], [450, 444], [540, 480]]), S.sh],
        [sm([[300, 236], [540, 236], [540, 290], [500, 284], [460, 300], [420, 290], [380, 302], [340, 300], [320, 320]]), S.sh, 0.9],
        [sm([[318, 300], [346, 320], [350, 380], [370, 420], [340, 408], [312, 350]]), S.sh, 0.8],
        // freckles across her nose and cheeks; warm blush
        ...[[386, 376], [398, 380], [462, 372]].map(([x, y]) => tag("circle", { cx: x, cy: y, r: 1.6, fill: S.deep, opacity: 0.45 })),
        [brush([[350, 372], [382, 392], [420, 400]], 9, { a: 0.4, b: 0.4 }), S.sh, 0.45],
        tag("ellipse", { cx: 392, cy: 378, rx: 28, ry: 10, fill: "#ff8a6a", opacity: 0.3, filter: "url(#soft)" }),
        tag("ellipse", { cx: 478, cy: 372, rx: 9, ry: 7, fill: "#ff8a6a", opacity: 0.25, filter: "url(#soft)" }),
        tag("ellipse", { cx: 420, cy: 470, rx: 70, ry: 30, fill: "url(#ambF)" }),
      ]),
    ],
    "inkSkin"
  );
  const eyes = group([
    animeEye({
      open: sm([[432, 346, 1], [421, 330], [398, 323], [374, 326], [356, 338, 1], [372, 350], [398, 355], [419, 351]]),
      iris: [397, 339, 15, 18],
      grad: "irisF",
      pupil: "#140804",
      ring: "#2a1206",
      lid: sm([[340, 300], [440, 300], [440, 334], [400, 327], [360, 336]]),
      lidColor: "#6a2e1e",
      upper: brush([[436, 348], [422, 328], [398, 320], [371, 323], [354, 336], [336, 326]], 8.5, { a: 0.45, b: 0.2, w0: 0.25, w1: 0.3 }),
      lower: brush([[360, 341], [374, 352], [398, 358], [418, 354]], 2.4, { a: 0.4, b: 0.4 }),
      lash: "#120806",
      lowerColor: "#7a4030",
      white: "#fdf6ef",
    }),
    animeEye({
      open: sm([[461, 346, 1], [466, 329], [480, 322], [494, 327, 1], [491, 342], [479, 351], [467, 350]]),
      iris: [481, 339, 8.5, 16.5],
      grad: "irisF",
      pupil: "#140804",
      ring: "#2a1206",
      lid: sm([[450, 300], [500, 300], [500, 332], [480, 327], [460, 336]]),
      lidColor: "#6a2e1e",
      upper: brush([[458, 348], [465, 327], [480, 319], [495, 324], [501, 319]], 6.5, { a: 0.3, b: 0.2, w0: 0.4, w1: 0.5 }),
      lower: brush([[469, 352], [482, 353], [491, 346]], 2.2, { a: 0.4, b: 0.4 }),
      lash: "#120806",
      lowerColor: "#7a4030",
      white: "#fdf6ef",
    }),
    fill(lock([[354, 336], [342, 342]], 3, { b: 1 }), "#120806"),
  ]);
  const features = group([
    // brows: one up (that quick, sure look)
    fill(brush([[436, 306], [410, 296], [380, 292], [356, 298]], 6.5, { a: 0.1, b: 0.6, w0: 0.8 }), "#2a1a12"),
    fill(brush([[460, 302], [478, 290], [496, 290]], 5.5, { a: 0.1, b: 0.5, w0: 0.8 }), "#2a1a12"),
    eyes,
    fill(brush([[468, 350], [474, 366], [479, 380]], 5, { a: 0.4, b: 0.3 }), S.sh, { opacity: 0.8 }),
    fill(sm([[470, 385, 1], [482, 382, 1], [474, 390]]), S.deep),
    tag("circle", { cx: 479, cy: 379, r: 1.4, fill: "#fff", opacity: 0.85 }),
    // the grin: open, teeth showing, up at both corners
    part(sm([[424, 404, 1], [446, 410], [468, 406], [482, 397, 1], [478, 408], [462, 416], [444, 418], [428, 412]]), "#5a1a1e", [[sm([[424, 403], [446, 409], [468, 405], [482, 396], [480, 403], [464, 409], [446, 411], [428, 408]]), "#fbf6f0"]], "#4a1414", 2),
    fill(sm([[436, 421], [456, 422], [468, 417], [462, 428], [442, 430]]), "#c25c62", { opacity: 0.85 }),
    fill(lock([[444, 425], [456, 424]], 2.6, { b: 1 }), "#f0a8a0", { opacity: 0.8 }),
    fill(brush([[412, 394], [418, 401]], 2.2, { a: 0.3, b: 0.3 }), "#7a3a36", { opacity: 0.8 }),
  ]);
  return { skin, features };
}

function flyerBody() {
  const J = FLYER.jacket;
  const F = FLYER.fleece;
  const C = FLYER.scarf;
  const M = FLYER.metal;
  const out = {};
  // the scarf's tail, streaming back on the wind (behind her)
  const tail = sm([[330, 470], [270, 452], [200, 440], [130, 456], [60, 446], [20, 470, 1], [70, 482], [120, 500], [60, 528], [24, 560, 1], [100, 552], [170, 530], [240, 520], [300, 512]]);
  out.tail = lit([
    inked(part(tail, C.base, [moved(tail, 6, 10, C.sh), [brush([[300, 476], [220, 462], [140, 470], [70, 462]], 10, { a: 0.3, b: 0.3 }), C.hi, 0.9], [brush([[260, 506], [180, 520], [110, 540]], 5, { a: 0.3, b: 0.4 }), C.deep, 0.8], ...[[[60, 456], [30, 470]], [[70, 530], [36, 556]]].map((s) => [brush(s, 2.4, { a: 0, b: 0 }), C.line, 0.8])], C.line, 2)),
  ], "rimS");
  // the jacket: slate nylon, a shearling collar, amber stripes, a harness
  const torso = sm([[300, 506], [244, 518], [196, 544], [166, 600], [168, 700], [182, 800], [196, 900], [204, 1012, 1], [566, 1012, 1], [570, 900], [582, 800], [594, 700], [596, 610], [580, 560], [544, 526], [480, 506]]);
  const collar = sm([[300, 470], [250, 488], [210, 520], [196, 560], [236, 586], [290, 566], [340, 530], [400, 520], [458, 528], [512, 560], [560, 590], [588, 560], [572, 516], [526, 486], [470, 470], [400, 476]]);
  const strap = (spine, w) => part(brush(spine, w, { a: 0, b: 0, n: 16 }), "#1c2028", [[brush(spine.map((p) => [p[0] + 6, p[1] + 2]), w * 0.4, { a: 0, b: 0 }), "#0e1016"], [brush(spine.map((p) => [p[0] - 6, p[1]]), w * 0.18, { a: 0, b: 0 }), "#4a5262", 0.8]], "#0a0806", 2);
  out.torso = lit([
    inked([
      part(torso, J.base, [
        [sm([[470, 520], [600, 520], [600, 1012], [470, 1012], [486, 900], [482, 800], [492, 700], [506, 620]]), J.sh],
        [sm([[150, 540], [206, 590], [216, 700], [232, 820], [246, 1012], [150, 1012]]), J.sh],
        [brush([[262, 600], [300, 680], [312, 780]], 34, { a: 0.4, b: 0.5 }), J.hi],
        [brush([[270, 620], [296, 700]], 6, { a: 0.4, b: 0.5 }), J.spec, 0.7],
        // quilted seams
        ...[680, 760, 840, 920].map((y) => [brush([[244, y + 4], [300, y + 10], [380, y + 12], [470, y + 6]], 3, { a: 0.2, b: 0.2 }), J.deep, 0.8]),
        // her arms at her sides: the sleeves part from the body
        [brush([[236, 596], [226, 760], [226, 1012]], 5, { a: 0.1, b: 0 }), J.deep],
        [sm([[150, 600], [228, 600], [220, 760], [222, 1012], [150, 1012]]), J.sh, 0.45],
        [brush([[536, 610], [546, 760], [552, 1012]], 5, { a: 0.1, b: 0 }), J.deep],
        [brush([[196, 620], [190, 760], [194, 900]], 10, { a: 0.3, b: 0.4 }), J.hi, 0.6],
        tag("ellipse", { cx: 300, cy: 640, rx: 190, ry: 220, fill: "url(#litF)" }),
        tag("rect", { x: 140, y: 800, width: 480, height: 220, fill: "url(#lowF)" }),
      ]),
      // the zip down the front, the harness and its buckle
      line(sm([[404, 540], [410, 700], [416, 1010]], false), "#8a92a8", 4, { "stroke-dasharray": "3 4" }),
      strap([[236, 560], [330, 680], [440, 800], [520, 900]], 26),
      part(sm(box(386, 740, 40, 30, 40)), M.base, [[sm(box(390, 746, 40, 12, 40)), M.sh], [brush([[372, 726], [394, 740]], 3, { a: 0, b: 0 }), M.hi]], "#0a0806", 2),
      part(collar, F.base, [
        [sm([[470, 470], [580, 520], [590, 590], [520, 570], [460, 530]]), F.sh],
        [sm([[300, 470], [220, 520], [200, 570], [240, 586], [296, 560]]), F.sh, 0.5],
        ...[[[230, 540], [260, 520]], [[262, 552], [292, 534]], [[520, 540], [548, 560]], [[490, 520], [522, 540]]].map((s) => [brush(s, 3, { a: 0.3, b: 0.3 }), F.line, 0.5]),
        [brush([[250, 500], [300, 484], [360, 480]], 10, { a: 0.3, b: 0.3 }), F.hi, 0.9],
      ], F.line, 2),
    ]),
    // amber stripes on the shoulders
    neon(sm([[180, 600], [170, 700]], false), FLYER.neon, FLYER.core, 2.6),
    neon(sm([[196, 594], [188, 690]], false), FLYER.neon, FLYER.core, 2),
    neon(sm([[578, 600], [586, 690]], false), FLYER.neon, FLYER.core, 2.4),
    // the patch on her near shoulder: a hornet on a dark roundel
    part(ellipse(232, 660, 34, 34), "#141820", [], "#0a0806", 2.4),
    tag("ellipse", { cx: 232, cy: 660, rx: 30, ry: 30, fill: "none", stroke: "#ffb02e", "stroke-width": 3 }),
    part(ellipse(222, 666, 14, 9, -20), "#ffb02e", [...[214, 222].map((x) => [poly([[x, 654], [x + 3, 654], [x + 6, 678], [x + 3, 678]]), "#141010"])], "#0a0806", 1.4),
    part(ellipse(244, 654, 9, 8), "#4c5464", [], "#0a0806", 1.4),
    tag("ellipse", { cx: 228, cy: 640, rx: 12, ry: 4, fill: "#e8ecf8", opacity: 0.7 }),
    tag("ellipse", { cx: 252, cy: 638, rx: 10, ry: 4, fill: "#e8ecf8", opacity: 0.7 }),
  ]);
  // the scarf's wrap round her neck, its knot at her near side
  const wrap = sm([[330, 446], [380, 466], [440, 470], [474, 452], [490, 476], [470, 506], [420, 520], [370, 516], [330, 500], [312, 476]]);
  const knot = sm([[318, 478], [356, 488], [372, 520], [360, 560], [334, 590, 1], [326, 548], [300, 520]]);
  out.scarf = lit([
    inked([
      part(wrap, C.base, [[sm([[440, 470], [500, 470], [490, 520], [430, 520]]), C.sh], [brush([[340, 470], [400, 486], [450, 484]], 10, { a: 0.3, b: 0.3 }), C.hi, 0.9], [brush([[350, 504], [410, 512], [460, 500]], 3, { a: 0.3, b: 0.3 }), C.line, 0.6]], C.line, 2),
      part(knot, C.base, [moved(knot, 8, 6, C.sh), [brush([[322, 494], [348, 520], [344, 560]], 6, { a: 0.3, b: 0.3 }), C.hi, 0.8]], C.line, 2),
    ]),
  ], "rimS");
  return out;
}

function flyerArt() {
  const helmet = flyerHelmet();
  const head = flyerHead();
  const body = flyerBody();
  return (
    fill(ellipse(410, 520, 360, 460), "url(#halo)") +
    figure([
      body.tail,
      hornet(650, 176, 0.62),
      body.torso,
      body.scarf,
      lit([helmet.hairBack, head.skin, head.features, helmet.fringe, helmet.shell, helmet.cup], "rimHair"),
      helmet.goggles,
      hornet(640, 380, 1.0),
    ])
  );
}

// ============================================================== Render =====
const CAST = {
  paine: { ic: PAINE, art: () => paineDefs() + paineArt() },
  tetsu: { ic: TETSU, art: () => tetsuDefs() + tetsuArt() },
  sudo: { ic: SUDO, art: () => sudoDefs() + sudoArt() },
  chrome: { ic: CHROME, art: () => chromeDefs() + chromeArt() },
  flyer: { ic: FLYER, art: () => flyerDefs() + flyerArt() },
};

// The page that turns SVG into PNG: render big, box it down (2x2 average)
async function renderPNG(page, svg, w, h, ss = 2) {
  const url = await page.evaluate(
    async ({ svg, w, h, ss }) => {
      const img = new Image();
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      await img.decode();
      const big = document.createElement("canvas");
      big.width = w * ss;
      big.height = h * ss;
      big.getContext("2d").drawImage(img, 0, 0, big.width, big.height);
      let c = big;
      while (c.width > w) {
        const half = document.createElement("canvas");
        half.width = c.width / 2;
        half.height = c.height / 2;
        const g = half.getContext("2d");
        g.imageSmoothingQuality = "high";
        g.drawImage(c, 0, 0, half.width, half.height);
        c = half;
      }
      return c.toDataURL("image/png");
    },
    { svg, w, h, ss }
  );
  return Buffer.from(url.split(",")[1], "base64");
}

// The HUD portraits: each IC's face square (ic.face) rendered at 4x, halved
// twice, laid on the old portraits' striped backdrop, sharpened a little
// (an unsharp mask, so the line art survives at 64px) and framed in the IC's
// colour. One row of 64x64 cells.
async function portraitSheetPNG(page, ids) {
  const cells = ids.map((id) => {
    const { ic, art } = CAST[id];
    const [x, y, s] = ic.face;
    return { svg: svgDoc(ic, art(), [x, y, s, s], [256, 256]), color: ic.color };
  });
  const url = await page.evaluate(async (cells) => {
    const N = 64;
    const sheet = document.createElement("canvas");
    sheet.width = N * cells.length;
    sheet.height = N;
    const g = sheet.getContext("2d");
    for (let i = 0; i < cells.length; i++) {
      const img = new Image();
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(cells[i].svg);
      await img.decode();
      let c = document.createElement("canvas");
      c.width = c.height = 256;
      c.getContext("2d").drawImage(img, 0, 0);
      while (c.width > N) {
        const h = document.createElement("canvas");
        h.width = h.height = c.width / 2;
        const hg = h.getContext("2d");
        hg.imageSmoothingQuality = "high";
        hg.drawImage(c, 0, 0, h.width, h.height);
        c = h;
      }
      const cell = document.createElement("canvas");
      cell.width = cell.height = N;
      const cg = cell.getContext("2d");
      for (let y = 0; y < N; y++) {
        const t = y / (N - 1);
        const s = y % 3 === 2 ? [6, 3, 10] : [0, 0, 0];
        cg.fillStyle = `rgb(${Math.round(26 - 14 * t) + s[0]},${Math.round(11 - 7 * t) + s[1]},${Math.round(46 - 24 * t) + s[2]})`;
        cg.fillRect(0, y, N, 1);
      }
      cg.drawImage(c, 0, 0);
      const d = cg.getImageData(0, 0, N, N);
      const src = new Uint8ClampedArray(d.data);
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++)
          for (let k = 0; k < 3; k++) {
            let sum = 0;
            for (let j = -1; j <= 1; j++)
              for (let m = -1; m <= 1; m++) sum += src[(Math.min(N - 1, Math.max(0, y + j)) * N + Math.min(N - 1, Math.max(0, x + m))) * 4 + k];
            const v = src[(y * N + x) * 4 + k];
            d.data[(y * N + x) * 4 + k] = v + 0.55 * (v - sum / 9);
          }
      cg.putImageData(d, 0, 0);
      cg.lineWidth = 1;
      [["#0b0416", 0.5], [cells[i].color, 1.5], ["#0b0416", 2.5]].forEach(([col, o]) => {
        cg.strokeStyle = col;
        cg.strokeRect(o, o, N - 2 * o, N - 2 * o);
      });
      g.drawImage(cell, N * i, 0);
    }
    return sheet.toDataURL("image/png");
  }, cells);
  return Buffer.from(url.split(",")[1], "base64");
}

// A preview: the PNG on a dark stage, with an optional design-unit grid
async function previewPNG(page, png, color, grid) {
  const url = await page.evaluate(
    async ({ src, color, grid, VW }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext("2d");
      const bg = g.createLinearGradient(0, 0, 0, c.height);
      bg.addColorStop(0, "#0a0418");
      bg.addColorStop(1, "#1a0c2c");
      g.fillStyle = bg;
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0);
      if (grid) {
        const k = c.width / VW;
        g.font = "9px monospace";
        for (let v = 50; v < VW * 1.25; v += 50) {
          g.strokeStyle = v % 100 ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.2)";
          g.beginPath();
          g.moveTo(v * k, 0);
          g.lineTo(v * k, c.height);
          g.moveTo(0, v * k);
          g.lineTo(c.width, v * k);
          g.stroke();
          if (!(v % 100)) {
            g.fillStyle = "rgba(255,255,255,0.6)";
            g.fillText(v, v * k + 2, 10);
            g.fillText(v, 2, v * k - 2);
          }
        }
      }
      return c.toDataURL("image/png");
    },
    { src: "data:image/png;base64," + png.toString("base64"), color, grid, VW }
  );
  return Buffer.from(url.split(",")[1], "base64");
}

// Chromium writes lightly compressed PNGs: re-save them losslessly with
// Pillow's optimizer when it's there (the other art tools need it anyway).
// The pixels don't change; the busts get about a quarter smaller.
function optimizePNGs(files) {
  const code = "import sys\nfrom PIL import Image\nfor f in sys.argv[1:]:\n    im = Image.open(f)\n    im.load()\n    im.save(f, optimize=True)\n";
  const r = require("child_process").spawnSync("python3", ["-c", code, ...files], { encoding: "utf8" });
  if (r.status !== 0) console.log("(no Pillow: the PNGs stay as Chromium wrote them)");
  else files.forEach((f) => console.log(`optimized img/${path.basename(f)} (${Math.round(fs.statSync(f).size / 1024)} KB)`));
}

// portraits3.png cells that are the owner's painted art now (imported by
// tools/art_import.cjs from art/characters/<id>): a full run keeps today's
// pixels there
const IMPORTED_CELLS = { sudo: 2, flyer: 4 };
function keepImportedCells(png) {
  const file = path.join(ROOT, "img", "portraits3.png");
  if (!fs.existsSync(file)) return png;
  const { decodePNG, encodePNG } = require("./art_import.cjs");
  const today = decodePNG(fs.readFileSync(file));
  const next = decodePNG(png);
  for (const [id, cell] of Object.entries(IMPORTED_CELLS)) {
    const x = cell * 64;
    if (today.w < x + 64 || next.w < x + 64 || today.h < 64 || next.h < 64) continue;
    for (let y = 0; y < 64; y++) next.data.set(today.data.subarray((y * today.w + x) * 4, (y * today.w + x + 64) * 4), (y * next.w + x) * 4);
    console.log(`kept img/portraits3.png cell ${cell}: ${id}'s imported face`);
  }
  return encodePNG(next);
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : null;
  };
  const only = (opt("--only") || Object.keys(CAST).join(",")).split(",");
  const written = [];
  const preview = opt("--preview");
  const grid = args.includes("--grid");
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent("<!doctype html><title>portraits</title>");
  for (const id of only) {
    const { ic, art } = CAST[id];
    const svg = svgDoc(ic, art(), [0, 0, VW, VH], [OUT_W * 2, OUT_H * 2]);
    const png = await renderPNG(page, svg, OUT_W, OUT_H);
    const file = path.join(ROOT, "img", `bust-${id}.png`);
    fs.writeFileSync(file, png);
    written.push(file);
    console.log(`wrote img/bust-${id}.png ${OUT_W}x${OUT_H} (${Math.round(png.length / 1024)} KB)`);
    if (preview) {
      fs.mkdirSync(preview, { recursive: true });
      fs.writeFileSync(path.join(preview, `bust-${id}.png`), await previewPNG(page, png, ic.color, grid));
      if (args.includes("--svg")) fs.writeFileSync(path.join(preview, `bust-${id}.svg`), svg);
      // --zoom x,y,size: a close-up of that square (design units) at 720px
      const zoom = opt("--zoom");
      if (zoom) {
        const [zx, zy, zs] = zoom.split(",").map(Number);
        const zsvg = svgDoc(ic, art(), [zx, zy, zs, zs], [1440, 1440]);
        const zpng = await renderPNG(page, zsvg, 720, 720);
        fs.writeFileSync(path.join(preview, `zoom-${id}.png`), await previewPNG(page, zpng, ic.color, false));
      }
    }
  }
  // the HUD portraits come from all three, so only a full run writes them
  // (v3.5.3: keeping the cells that are imported art: IMPORTED_CELLS)
  if (only.length === Object.keys(CAST).length) {
    const png = keepImportedCells(await portraitSheetPNG(page, Object.keys(CAST)));
    fs.writeFileSync(path.join(ROOT, "img", "portraits3.png"), png);
    written.push(path.join(ROOT, "img", "portraits3.png"));
    console.log(`wrote img/portraits3.png ${64 * only.length}x64`);
    if (preview) fs.writeFileSync(path.join(preview, "portraits3.png"), png);
  }
  optimizePNGs(written);
  // where each face is, for CHARACTERS[id].bustFace in js/database.js
  for (const id of only) {
    const [x, y, s] = CAST[id].ic.face;
    console.log(`${id}.bustFace = [${+(x / VW).toFixed(3)}, ${+(y / VH).toFixed(3)}, ${+(s / VW).toFixed(3)}]`);
  }
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
