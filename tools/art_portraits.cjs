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
//                                                 coordinate grid) to DIR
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
    tag("filter", { id: "soft2", x: "-50%", y: "-50%", width: "200%", height: "200%" }, [tag("feGaussianBlur", { stdDeviation: 2 })]),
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
  face: [262, 140, 290],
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
  face: [268, 170, 290],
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
  const hood = sm([[352, 240], [478, 240], [510, 296], [522, 374], [538, 446], [506, 482], [332, 484], [298, 446], [304, 364], [320, 290]]);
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

// ============================================================== Render =====
const CAST = {
  paine: { ic: PAINE, art: () => paineDefs() + paineArt() },
  tetsu: { ic: TETSU, art: () => tetsuDefs() + tetsuArt() },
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

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : null;
  };
  const only = (opt("--only") || Object.keys(CAST).join(",")).split(",");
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
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
