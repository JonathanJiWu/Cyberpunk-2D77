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

// ============================================================== Render =====
const CAST = {
  paine: { ic: PAINE, art: () => paineDefs() + paineArt() },
  tetsu: { ic: TETSU, art: () => tetsuDefs() + tetsuArt() },
  sudo: { ic: SUDO, art: () => sudoDefs() + sudoArt() },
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
  if (only.length === Object.keys(CAST).length) {
    const png = await portraitSheetPNG(page, Object.keys(CAST));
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
