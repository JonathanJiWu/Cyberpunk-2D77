"use strict";
// =============================================================================
// The art importer: turns an artwork's design directory
//   art/<category>/<id>/spec.json + source/*.webp|png|jpg
// into the image files the game loads (img/...). Every replacement artwork
// goes through it, so the game keeps reading the same sheet layouts.
//
//   node tools/art_import.cjs art/characters/paine        import: write the outputs
//   node tools/art_import.cjs --check [dir...]             validate specs, list sources
//   node tools/art_import.cjs --templates [dir...]         write templates/*.png (layout guides)
//   node tools/art_import.cjs --roundtrip [dir...]         validate a spec without real art:
//                                                          fake sources from today's outputs
// Options: --out <dir> writes the outputs under another root (a dry run),
// --debug <dir> writes previews of what was kept and dropped. No dir: every
// art/*/*/spec.json. The spec format and the workflow: art/SPEC.txt.
//
// What it does to a sheet source (a grid of poses on a flat background):
//   - keys out the background (soft edges, the background's tint removed);
//   - finds each pose: whole connected shapes, given to the cell holding
//     most of them, so a pose that crosses a grid line stays whole and the
//     neighbours' slivers stay out; detached painted projectiles and flashes
//     are dropped where the spec says so ("strip", "erase");
//   - ONE scale per source image (a reference pose's height = its height in
//     the game), never a per-frame auto-fit, so the size never jumps;
//   - grounded poses: the centre of the lowest opaque rows (the feet) goes on
//     the frame's baseline; airborne and effect poses keep their place in the
//     cell relative to the row's ground line, so jumps stay lifted;
//   - left-facing rows are mirrors; an output may rewrite one region of a
//     shared sheet and leave every other pixel as it was;
//   - PNGs are written small (best filters, palette when it fits, optional
//     quantizing); opaque paintings can go out as WebP or JPEG.
// Node does the pixel work (deterministic); headless Chromium (Playwright,
// already a dev dependency) only decodes WebP/JPEG, encodes them, and draws
// the templates' text.
// =============================================================================

const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");

const ROOT = path.resolve(__dirname, "..");
const ART = path.join(ROOT, "art");

// ------------------------------------------------------------------ PNG ----
// A small PNG codec: exact decoding (a shared sheet's untouched pixels must
// stay identical, which a browser canvas can't promise for soft alpha) and an
// encoder that tries the usual tricks for small files.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

// -> { w, h, data: Uint8Array RGBA }
function decodePNG(buf) {
  if (!buf.subarray(0, 8).equals(PNG_SIG)) throw new Error("not a PNG");
  let pos = 8;
  let ihdr = null;
  let palette = null;
  let trns = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === "IHDR") ihdr = { w: data.readUInt32BE(0), h: data.readUInt32BE(4), depth: data[8], ctype: data[9], interlace: data[12] };
    else if (type === "PLTE") palette = data;
    else if (type === "tRNS") trns = data;
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
  }
  const { w, h, depth, ctype, interlace } = ihdr;
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  if (!channels) throw new Error("unsupported PNG colour type " + ctype);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = Math.max(1, (channels * depth) >> 3);
  const out = new Uint8Array(w * h * 4);
  const maxv = (1 << depth) - 1;
  const sample = (line, i) => {
    // the i-th sample of a line, as 0-255 (indices stay raw)
    if (depth === 8) return line[i];
    if (depth === 16) return line[i * 2];
    const bits = i * depth;
    return (line[bits >> 3] >> (8 - depth - (bits & 7))) & maxv;
  };
  const scale = (v) => (ctype === 3 || depth >= 8 ? v : Math.round((v * 255) / maxv));
  let off = 0;
  for (const [x0, y0, dx, dy] of interlace ? ADAM7 : [[0, 0, 1, 1]]) {
    const pw = Math.ceil((w - x0) / dx);
    const ph = Math.ceil((h - y0) / dy);
    if (pw <= 0 || ph <= 0) continue;
    const stride = Math.ceil((pw * channels * depth) / 8);
    let prev = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      const ft = raw[off++];
      const line = Uint8Array.from(raw.subarray(off, off + stride));
      off += stride;
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? line[i - bpp] : 0;
        const b = prev[i];
        const c = i >= bpp ? prev[i - bpp] : 0;
        if (ft === 1) line[i] = (line[i] + a) & 255;
        else if (ft === 2) line[i] = (line[i] + b) & 255;
        else if (ft === 3) line[i] = (line[i] + ((a + b) >> 1)) & 255;
        else if (ft === 4) line[i] = (line[i] + paeth(a, b, c)) & 255;
      }
      for (let x = 0; x < pw; x++) {
        const o = ((y0 + y * dy) * w + x0 + x * dx) * 4;
        let r, g, b, a;
        if (ctype === 3) {
          const k = sample(line, x);
          r = palette[k * 3];
          g = palette[k * 3 + 1];
          b = palette[k * 3 + 2];
          a = trns && k < trns.length ? trns[k] : 255;
        } else if (ctype === 0 || ctype === 4) {
          const v = sample(line, x * channels);
          r = g = b = scale(v);
          a = ctype === 4 ? scale(sample(line, x * 2 + 1)) : 255;
          if (ctype === 0 && trns && sample(line, x) === (depth === 16 ? trns[0] : trns.readUInt16BE(0))) a = 0;
        } else {
          r = sample(line, x * channels);
          g = sample(line, x * channels + 1);
          b = sample(line, x * channels + 2);
          a = ctype === 6 ? sample(line, x * 4 + 3) : 255;
          if (ctype === 2 && trns && depth === 8 && r === trns[1] && g === trns[3] && b === trns[5]) a = 0;
        }
        out[o] = r;
        out[o + 1] = g;
        out[o + 2] = b;
        out[o + 3] = a;
      }
      prev = line;
    }
  }
  return { w, h, data: out };
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

// The filtered scanlines of `rows` (each a Uint8Array of `stride` bytes):
// filter "none", "paeth", or "adaptive" (per row, the smallest sum of
// absolute values, the classic heuristic)
function filterRows(rows, stride, bpp, mode) {
  const out = Buffer.alloc(rows.length * (stride + 1));
  let prev = new Uint8Array(stride);
  const tmp = [0, 1, 2, 3, 4].map(() => new Uint8Array(stride));
  rows.forEach((line, y) => {
    let best = mode === "paeth" ? 4 : 0;
    if (mode === "adaptive") {
      let bestSum = Infinity;
      for (let f = 0; f < 5; f++) {
        const t = tmp[f];
        let sum = 0;
        for (let i = 0; i < stride; i++) {
          const a = i >= bpp ? line[i - bpp] : 0;
          const b = prev[i];
          const c = i >= bpp ? prev[i - bpp] : 0;
          const v = f === 0 ? line[i] : f === 1 ? line[i] - a : f === 2 ? line[i] - b : f === 3 ? line[i] - ((a + b) >> 1) : line[i] - paeth(a, b, c);
          t[i] = v & 255;
          sum += t[i] < 128 ? t[i] : 256 - t[i];
        }
        if (sum < bestSum) {
          bestSum = sum;
          best = f;
        }
      }
    } else if (best === 4) {
      const t = tmp[4];
      for (let i = 0; i < stride; i++) t[i] = (line[i] - paeth(i >= bpp ? line[i - bpp] : 0, prev[i], i >= bpp ? prev[i - bpp] : 0)) & 255;
    } else tmp[0].set(line);
    out[y * (stride + 1)] = best;
    out.set(best === 0 ? line : tmp[best], y * (stride + 1) + 1);
    prev = line;
  });
  return out;
}

// Encode RGBA as a small PNG. opts.colors (2-256) quantizes to a palette
// (lossy); opts.dither (0-1) is its error diffusion. Lossless otherwise: a
// palette when the image has 256 colours or fewer, RGB when it is opaque.
function encodePNG(img, opts = {}) {
  const { w, h, data } = img;
  let pal = opts.colors ? quantize(img, opts.colors, opts.dither || 0) : exactPalette(img);
  let ctype;
  let channels;
  let depth = 8;
  let rows = [];
  if (pal) {
    ctype = 3;
    channels = 1;
    const n = pal.colors.length / 4;
    depth = n <= 2 ? 1 : n <= 4 ? 2 : n <= 16 ? 4 : 8;
    const per = 8 / depth;
    const stride = Math.ceil(w / per);
    for (let y = 0; y < h; y++) {
      const line = new Uint8Array(stride);
      for (let x = 0; x < w; x++) {
        const k = pal.index[y * w + x];
        if (depth === 8) line[x] = k;
        else line[(x / per) | 0] |= k << (8 - depth - (x % per) * depth);
      }
      rows.push(line);
    }
  } else {
    let opaque = true;
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) { opaque = false; break; }
    ctype = opaque ? 2 : 6;
    channels = opaque ? 3 : 4;
    for (let y = 0; y < h; y++) {
      const line = new Uint8Array(w * channels);
      for (let x = 0; x < w; x++) for (let c = 0; c < channels; c++) line[x * channels + c] = data[(y * w + x) * 4 + c];
      rows.push(line);
    }
  }
  const stride = rows[0].length;
  const bpp = Math.max(1, (channels * depth) >> 3);
  // try a few filter / deflate strategies and keep the smallest
  const modes = ctype === 3 ? ["none", "adaptive"] : ["adaptive", "paeth", "none"];
  let best = null;
  for (const mode of modes) {
    const filtered = filterRows(rows, stride, bpp, mode);
    for (const strategy of [zlib.constants.Z_DEFAULT_STRATEGY, zlib.constants.Z_FILTERED]) {
      const z = zlib.deflateSync(filtered, { level: 9, memLevel: 9, strategy });
      if (!best || z.length < best.length) best = z;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = depth;
  ihdr[9] = ctype;
  const parts = [PNG_SIG, chunk("IHDR", ihdr)];
  if (pal) {
    const n = pal.colors.length / 4;
    const plte = Buffer.alloc(n * 3);
    let lastAlpha = -1;
    for (let i = 0; i < n; i++) {
      plte[i * 3] = pal.colors[i * 4];
      plte[i * 3 + 1] = pal.colors[i * 4 + 1];
      plte[i * 3 + 2] = pal.colors[i * 4 + 2];
      if (pal.colors[i * 4 + 3] !== 255) lastAlpha = i;
    }
    parts.push(chunk("PLTE", plte));
    if (lastAlpha >= 0) parts.push(chunk("tRNS", Buffer.from(Array.from({ length: lastAlpha + 1 }, (_, i) => pal.colors[i * 4 + 3]))));
  }
  parts.push(chunk("IDAT", best), chunk("IEND", Buffer.alloc(0)));
  return Buffer.concat(parts);
}

// The image's own palette when it has 256 colours or fewer, ordered so the
// transparent ones come first (a short tRNS chunk). Null when there are more.
// (Exact: even a clear pixel keeps its colour, so a region rewrite leaves the
// rest of a shared sheet identical.)
function exactPalette(img) {
  const { data } = img;
  const map = new Map();
  const index = new Uint8Array(data.length / 4);
  const keys = [];
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const key = ((data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | data[i + 3]) >>> 0;
    let k = map.get(key);
    if (k === undefined) {
      if (keys.length === 256) return null;
      k = keys.length;
      map.set(key, k);
      keys.push(key);
    }
    index[p] = k;
  }
  return orderPalette(keys.map((key) => [key >>> 24, (key >>> 16) & 255, (key >>> 8) & 255, key & 255]), index);
}

// Put the translucent palette entries first (tRNS only lists those)
function orderPalette(cols, index) {
  const order = cols.map((c, i) => i).sort((a, b) => (cols[a][3] === 255) - (cols[b][3] === 255) || a - b);
  const remap = new Uint8Array(cols.length);
  order.forEach((old, i) => (remap[old] = i));
  const colors = new Uint8Array(cols.length * 4);
  order.forEach((old, i) => colors.set(cols[old], i * 4));
  for (let p = 0; p < index.length; p++) index[p] = remap[index[p]];
  return { colors, index };
}

// ------------------------------------------------------------ Quantizer ----
// Reduce RGBA to at most `max` colours: variance-based median cut on the
// colour histogram, refined by k-means, then mapped with optional
// Floyd-Steinberg dithering. Distances are measured on premultiplied colour
// (what you see over any background) plus alpha, so soft edges keep their
// shape. Fully transparent pixels share one entry.
function quantize(img, max, dither) {
  const { w, h, data } = img;
  const hist = new Map();
  let clear = false;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 0) {
      clear = true;
      continue;
    }
    const key = ((data[i] >> 2) << 18) | ((data[i + 1] >> 2) << 12) | ((data[i + 2] >> 2) << 6) | (a >> 2);
    let e = hist.get(key);
    if (!e) hist.set(key, (e = [0, 0, 0, 0, 0]));
    const k = a / 255;
    e[0] += data[i] * k;
    e[1] += data[i + 1] * k;
    e[2] += data[i + 2] * k;
    e[3] += a;
    e[4]++;
  }
  // points: premultiplied r, g, b, alpha (0-255 each), weight
  const pts = [...hist.values()].map((e) => [e[0] / e[4], e[1] / e[4], e[2] / e[4], e[3] / e[4], e[4]]);
  const slots = Math.max(1, max - (clear ? 1 : 0));
  let pal;
  if (pts.length <= slots) pal = pts.map((p) => p.slice(0, 4));
  else {
    const boxes = [makeBox(pts)];
    while (boxes.length < slots) {
      let bi = -1;
      for (let i = 0; i < boxes.length; i++) if (boxes[i].pts.length > 1 && (bi < 0 || boxes[i].sse > boxes[bi].sse)) bi = i;
      if (bi < 0) break;
      const [a, b] = splitBox(boxes[bi]);
      boxes.splice(bi, 1, a, b);
    }
    pal = boxes.map((b) => b.mean);
    // k-means refinement on the histogram
    for (let it = 0; it < 5; it++) {
      const sums = pal.map(() => [0, 0, 0, 0, 0]);
      for (const p of pts) {
        const k = nearest(pal, p[0], p[1], p[2], p[3]);
        const s = sums[k];
        for (let c = 0; c < 4; c++) s[c] += p[c] * p[4];
        s[4] += p[4];
      }
      pal = pal.map((c, i) => (sums[i][4] ? sums[i].slice(0, 4).map((v) => v / sums[i][4]) : c));
    }
  }
  if (clear) pal.unshift([0, 0, 0, 0]);
  // map every pixel (a cache for exact colours; diffusion makes new ones)
  const index = new Uint8Array(w * h);
  const cache = new Map();
  const err = dither ? new Float32Array((w + 2) * 2 * 4) : null;
  for (let y = 0; y < h; y++) {
    if (err) err.fill(0, ((y + 1) % 2) * (w + 2) * 4, ((y + 1) % 2 + 1) * (w + 2) * 4);
    const cur = (y % 2) * (w + 2) * 4;
    const nxt = ((y + 1) % 2) * (w + 2) * 4;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const a = data[i + 3];
      if (a === 0 && clear) {
        index[y * w + x] = 0;
        continue;
      }
      const k = a / 255;
      let v0 = data[i] * k;
      let v1 = data[i + 1] * k;
      let v2 = data[i + 2] * k;
      let v3 = a;
      let q;
      if (err) {
        const e = cur + (x + 1) * 4;
        v0 += err[e];
        v1 += err[e + 1];
        v2 += err[e + 2];
        v3 = Math.max(1, Math.min(255, v3 + err[e + 3]));
        q = nearest(pal, v0, v1, v2, v3, clear ? 1 : 0);
        const p = pal[q];
        const d = [(v0 - p[0]) * dither, (v1 - p[1]) * dither, (v2 - p[2]) * dither, (v3 - p[3]) * dither * 0.5];
        for (let c = 0; c < 4; c++) {
          err[e + 4 + c] += (d[c] * 7) / 16;
          err[nxt + x * 4 + c] += (d[c] * 3) / 16;
          err[nxt + (x + 1) * 4 + c] += (d[c] * 5) / 16;
          err[nxt + (x + 2) * 4 + c] += d[c] / 16;
        }
      } else {
        const key = (data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | a;
        q = cache.get(key);
        if (q === undefined) cache.set(key, (q = nearest(pal, v0, v1, v2, v3, clear ? 1 : 0)));
      }
      index[y * w + x] = q;
    }
  }
  // back to straight alpha, 8 bits
  const cols = pal.map((p) => {
    const a = Math.round(Math.max(0, Math.min(255, p[3])));
    if (!a) return [0, 0, 0, 0];
    return [...[0, 1, 2].map((c) => Math.round(Math.max(0, Math.min(255, (p[c] * 255) / a)))), a];
  });
  return orderPalette(cols, index);
}

function nearest(pal, r, g, b, a, from = 0) {
  let best = from;
  let bd = Infinity;
  for (let i = from; i < pal.length; i++) {
    const p = pal[i];
    const d = (p[0] - r) ** 2 + (p[1] - g) ** 2 + (p[2] - b) ** 2 + (p[3] - a) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

function makeBox(pts) {
  const mean = [0, 0, 0, 0];
  let wsum = 0;
  for (const p of pts) {
    for (let c = 0; c < 4; c++) mean[c] += p[c] * p[4];
    wsum += p[4];
  }
  for (let c = 0; c < 4; c++) mean[c] /= wsum;
  let sse = 0;
  const vars = [0, 0, 0, 0];
  for (const p of pts) {
    for (let c = 0; c < 4; c++) {
      const d = (p[c] - mean[c]) ** 2 * p[4];
      vars[c] += d;
      sse += d;
    }
  }
  return { pts, mean, sse, vars };
}

// Split along the axis with the most variance, where the two halves' summed
// squared error is smallest
function splitBox(box) {
  const axis = box.vars.indexOf(Math.max(...box.vars));
  const pts = box.pts.slice().sort((a, b) => a[axis] - b[axis]);
  const n = pts.length;
  const pw = new Float64Array(n + 1);
  const ps = new Float64Array(n + 1);
  const pq = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    pw[i + 1] = pw[i] + p[4];
    ps[i + 1] = ps[i] + p[axis] * p[4];
    pq[i + 1] = pq[i] + p[axis] * p[axis] * p[4];
  }
  let cut = 1;
  let bestErr = Infinity;
  for (let i = 1; i < n; i++) {
    const w1 = pw[i];
    const w2 = pw[n] - w1;
    const e1 = pq[i] - (ps[i] * ps[i]) / w1;
    const e2 = pq[n] - pq[i] - ((ps[n] - ps[i]) ** 2) / w2;
    if (e1 + e2 < bestErr) {
      bestErr = e1 + e2;
      cut = i;
    }
  }
  return [makeBox(pts.slice(0, cut)), makeBox(pts.slice(cut))];
}

// ----------------------------------------------------------- Resampling ----
// Separable resampling of premultiplied colour (so transparent pixels never
// bleed their colour into the edges). Downscaling widens the kernel by 1/scale,
// which is what keeps the painted detail from aliasing.
const KERNELS = {
  lanczos3: { r: 3, f: (x) => (x === 0 ? 1 : Math.abs(x) >= 3 ? 0 : (3 * Math.sin(Math.PI * x) * Math.sin((Math.PI * x) / 3)) / (Math.PI * Math.PI * x * x)) },
  mitchell: { r: 2, f: (x) => cubicBC(Math.abs(x), 1 / 3, 1 / 3) },
  catrom: { r: 2, f: (x) => cubicBC(Math.abs(x), 0, 0.5) },
  box: { r: 0.5, f: (x) => (Math.abs(x) <= 0.5 ? 1 : 0) },
};
function cubicBC(x, B, C) {
  if (x < 1) return ((12 - 9 * B - 6 * C) * x ** 3 + (-18 + 12 * B + 6 * C) * x * x + (6 - 2 * B)) / 6;
  if (x < 2) return ((-B - 6 * C) * x ** 3 + (6 * B + 30 * C) * x * x + (-12 * B - 48 * C) * x + (8 * B + 24 * C)) / 6;
  return 0;
}

// Weights for output pixels o0..o1-1 of a mapping out = src * s + t, over
// source pixels 0..n-1: [{ i0, w: Float32Array }]
function weights(o0, o1, s, t, n, kernel) {
  const K = KERNELS[kernel] || KERNELS.lanczos3;
  const k = Math.min(1, s); // downscaling: stretch the kernel over the source
  const support = K.r / k;
  const out = [];
  for (let o = o0; o < o1; o++) {
    const c = (o + 0.5 - t) / s; // the output pixel's centre in source coordinates
    const i0 = Math.max(0, Math.floor(c - support));
    const i1 = Math.min(n - 1, Math.ceil(c + support));
    const w = new Float32Array(Math.max(0, i1 - i0 + 1));
    let sum = 0;
    for (let i = i0; i <= i1; i++) sum += w[i - i0] = K.f((i + 0.5 - c) * k);
    if (sum) for (let i = 0; i < w.length; i++) w[i] /= sum;
    out.push({ i0, w });
  }
  return out;
}

// Draw `src` (premultiplied float RGBA, sw x sh) scaled by s (sy: a different
// vertical scale) and moved by (tx, ty) into `dst` (premultiplied float RGBA,
// dw x dh). It replaces what is inside the drawn area, or with `blend` goes
// over it. mirror: flip the result inside dst.
function resampleInto(src, sw, sh, s, tx, ty, dst, dw, dh, kernel, mirror, sy = s, blend = false) {
  const K = KERNELS[kernel] || KERNELS.lanczos3;
  const pad = K.r + 1;
  const ox0 = Math.max(0, Math.floor(tx - pad));
  const ox1 = Math.min(dw, Math.ceil(sw * s + tx + pad));
  const oy0 = Math.max(0, Math.floor(ty - pad));
  const oy1 = Math.min(dh, Math.ceil(sh * sy + ty + pad));
  if (ox1 <= ox0 || oy1 <= oy0) return;
  const wx = weights(ox0, ox1, s, tx, sw, kernel);
  const wy = weights(oy0, oy1, sy, ty, sh, kernel);
  const ow = ox1 - ox0;
  const tmp = new Float32Array(ow * sh * 4); // horizontal pass
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < ow; x++) {
      const { i0, w } = wx[x];
      let r = 0, g = 0, b = 0, a = 0;
      let p = (y * sw + i0) * 4;
      for (let k = 0; k < w.length; k++, p += 4) {
        const wk = w[k];
        r += src[p] * wk;
        g += src[p + 1] * wk;
        b += src[p + 2] * wk;
        a += src[p + 3] * wk;
      }
      const q = (y * ow + x) * 4;
      tmp[q] = r;
      tmp[q + 1] = g;
      tmp[q + 2] = b;
      tmp[q + 3] = a;
    }
  }
  for (let y = oy0; y < oy1; y++) {
    const { i0, w } = wy[y - oy0];
    for (let x = 0; x < ow; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < w.length; k++) {
        const q = ((i0 + k) * ow + x) * 4;
        const wk = w[k];
        r += tmp[q] * wk;
        g += tmp[q + 1] * wk;
        b += tmp[q + 2] * wk;
        a += tmp[q + 3] * wk;
      }
      a = Math.max(0, Math.min(1, a));
      r = Math.max(0, Math.min(255 * a, r));
      g = Math.max(0, Math.min(255 * a, g));
      b = Math.max(0, Math.min(255 * a, b));
      const dx = mirror ? dw - 1 - (ox0 + x) : ox0 + x;
      const d = (y * dw + dx) * 4;
      const keep = blend ? 1 - a : 0;
      dst[d] = r + dst[d] * keep;
      dst[d + 1] = g + dst[d + 1] * keep;
      dst[d + 2] = b + dst[d + 2] * keep;
      dst[d + 3] = a + dst[d + 3] * keep;
    }
  }
}

// premultiplied float RGBA -> 8-bit straight RGBA
function toRGBA8(buf, w, h) {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h * 4; i += 4) {
    const a = buf[i + 3];
    if (a <= 0.5 / 255) continue;
    out[i] = Math.round(Math.min(255, buf[i] / a));
    out[i + 1] = Math.round(Math.min(255, buf[i + 1] / a));
    out[i + 2] = Math.round(Math.min(255, buf[i + 2] / a));
    out[i + 3] = Math.round(a * 255);
  }
  return out;
}


// ----------------------------------------------------------- Image files ----
const MIME = { ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif" };

// An image file's size from its header (no decoding): PNG, WebP, JPEG, GIF
function imageSize(file) {
  const b = fs.readFileSync(file);
  if (b.subarray(0, 8).equals(PNG_SIG)) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    const kind = b.toString("ascii", 12, 16);
    if (kind === "VP8 ") return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    if (kind === "VP8L") {
      const v = b.readUInt32LE(21);
      return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1];
    }
    if (kind === "VP8X") return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i < b.length - 9; ) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  if (b.toString("ascii", 0, 3) === "GIF") return [b.readUInt16LE(6), b.readUInt16LE(8)];
  throw new Error("unknown image format: " + file);
}

// Headless Chromium, started once and only when needed (WebP / JPEG in or
// out, template text)
let browserBox = null;
async function browserPage() {
  if (!browserBox) {
    browserBox = (async () => {
      const { chromium } = require("playwright");
      const browser = await chromium.launch({ headless: true });
      const page = await browser.newPage();
      return { browser, page };
    })();
  }
  return (await browserBox).page;
}
async function closeBrowser() {
  if (browserBox) (await browserBox).browser.close();
  browserBox = null;
}

const RGBA_TO_B64 = `(d) => { let s = ""; for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode.apply(null, d.subarray(i, i + 0x8000)); return btoa(s); }`;
const B64_TO_BYTES = `(b64) => { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }`;

// Any image file -> { w, h, data: RGBA }. PNGs are decoded here, exactly;
// the rest by the browser (colour converted to sRGB, as the game shows it)
async function readImage(file) {
  const buf = fs.readFileSync(file);
  if (buf.subarray(0, 8).equals(PNG_SIG)) return decodePNG(buf);
  const page = await browserPage();
  const r = await page.evaluate(
    async ({ b64, mime, toB64, toBytes }) => {
      const bytes = eval(toBytes)(b64);
      const bmp = await createImageBitmap(new Blob([bytes], { type: mime }), { premultiplyAlpha: "none" });
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const g = c.getContext("2d");
      g.drawImage(bmp, 0, 0);
      return { w: bmp.width, h: bmp.height, b64: eval(toB64)(g.getImageData(0, 0, bmp.width, bmp.height).data) };
    },
    { b64: buf.toString("base64"), mime: MIME[path.extname(file).toLowerCase()] || "image/webp", toB64: RGBA_TO_B64, toBytes: B64_TO_BYTES }
  );
  return { w: r.w, h: r.h, data: new Uint8Array(Buffer.from(r.b64, "base64")) };
}

// RGBA -> file bytes: PNG here (opts.png: { colors, dither }), WebP / JPEG by
// the browser at opts.quality (0-1)
async function encodeImage(img, ext, opts = {}) {
  if (ext === ".png") return encodePNG(img, opts.png || {});
  const page = await browserPage();
  const b64 = await page.evaluate(
    async ({ w, h, b64, mime, quality, toB64, toBytes }) => {
      const c = new OffscreenCanvas(w, h);
      const g = c.getContext("2d");
      g.putImageData(new ImageData(new Uint8ClampedArray(eval(toBytes)(b64).buffer), w, h), 0, 0);
      const blob = await c.convertToBlob({ type: mime, quality });
      return eval(toB64)(new Uint8Array(await blob.arrayBuffer()));
    },
    { w: img.w, h: img.h, b64: Buffer.from(img.data).toString("base64"), mime: MIME[ext], quality: opts.quality || 0.85, toB64: RGBA_TO_B64, toBytes: B64_TO_BYTES }
  );
  return Buffer.from(b64, "base64");
}

// ----------------------------------------------------------------- Spec ----
const hex = (s) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(s || ""));
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isPair = (v) => Array.isArray(v) && v.length === 2 && v.every(isNum);
const isRect = (v) => Array.isArray(v) && v.length === 4 && v.every(isNum);
const DEFAULT_KEY = { lo: 14, hi: 44 }; // colour distance: below lo = background, lo..hi = soft edge
const DEFAULT_GUIDE = { baseline: 0.92, height: 0.78 }; // a source's ground line and figure height (fractions of a cell): templates, lifted poses
// How a cell's pose goes into its frame (SPEC.txt CELL MODES)
const MODES = ["ground", "air", "fx", "fit", "centred", "cut", "panel"];
const FEET_BAND = 6; // game px: the lowest rows that count as the feet (both soles of a stance)

// Read and check art/<category>/<id>/spec.json. Returns { spec, sources,
// outputs, errors, warnings }; nothing throws on a bad spec, so --check can
// list every problem at once.
function loadSpec(dirOrFile) {
  const file = dirOrFile.endsWith(".json") ? path.resolve(dirOrFile) : path.resolve(dirOrFile, "spec.json");
  const dir = path.dirname(file);
  const errors = [];
  const warnings = [];
  let spec = {};
  try {
    spec = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    errors.push(`spec.json: ${err.message}`);
    return { file, dir, spec, sources: {}, outputs: [], code: {}, errors, warnings, rel: path.relative(ROOT, dir) };
  }
  const sources = {};
  for (const [name, s] of Object.entries(spec.sources || {})) {
    const where = `sources.${name}`;
    if (!s || typeof s.file !== "string") {
      errors.push(`${where}: needs "file" (a name in source/)`);
      continue;
    }
    if (!isPair(s.size)) errors.push(`${where}: needs "size": [width, height]`);
    // (source/ is where images go; one found next to spec.json is used too,
    // with a note to move it)
    const inSource = path.join(dir, "source", s.file);
    const beside = path.join(dir, s.file);
    const src = {
      name,
      file: s.file,
      path: !fs.existsSync(inSource) && fs.existsSync(beside) ? beside : inSource,
      size: isPair(s.size) ? s.size : [0, 0],
      bg: s.background === "none" ? null : s.background === "auto" ? "auto" : hex(s.background || spec.background) || (s.grid ? "auto" : null),
      bgText: s.background || spec.background || (s.grid ? "auto" : "none"),
      key: { ...DEFAULT_KEY, ...(s.key || {}) },
      facing: s.facing || spec.facing || "right",
      optional: !!s.optional,
      fitMargin: isNum(s.fitMargin) ? s.fitMargin : isNum(spec.fitMargin) ? spec.fitMargin : 2,
      // where the ground line sits in each cell and how tall a standing pose
      // is drawn (fractions of the cell height; per source, else the spec's)
      guide: {
        baseline: isNum(s.baseline) ? s.baseline : isNum(spec.baseline) ? spec.baseline : DEFAULT_GUIDE.baseline,
        height: isNum(s.figureHeight) ? s.figureHeight : isNum(spec.figureHeight) ? spec.figureHeight : DEFAULT_GUIDE.height,
      },
      scale: s.scale || null,
      label: s.label || name,
      anchors: s.anchors || {},
      cells: [],
      grid: null,
      rows: [],
    };
    if (!(src.guide.baseline > 0 && src.guide.baseline <= 1) || !(src.guide.height > 0 && src.guide.height < src.guide.baseline + 1e-9)) errors.push(`${where}: "baseline" (0-1, default 0.92) and "figureHeight" (below it, default 0.78) are fractions of a cell's height`);
    if (src.path === beside) warnings.push(`${s.file} is next to spec.json: move it into source/`);
    if (!["right", "left", "front"].includes(src.facing)) errors.push(`${where}.facing: "right", "left" or "front"`);
    if (s.grid) {
      if (!isPair(s.grid)) errors.push(`${where}.grid: [cols, rows]`);
      else {
        src.grid = s.grid;
        buildCells(src, s, errors, where);
      }
      if (!src.scale) errors.push(`${where}: a sheet needs "scale": { "ref": [row, col], "height": px } or { "factor": f } or "fit"`);
      else if (src.scale !== "fit" && !(isNum(src.scale.factor) || isNum(src.scale.sourcePx) || ((isPair(src.scale.ref) || isPair(src.scale.span)) && isNum(src.scale.height)))) errors.push(`${where}.scale: { "sourcePx": n }, { "ref": [row, col], "height": px } (optional "top": y), { "span": [y0, y1], "height": px }, { "factor": f } or "fit"`);
      else if (src.scale.ref && !src.cells.find((c) => c.r === src.scale.ref[0] && c.c === src.scale.ref[1])) errors.push(`${where}.scale.ref: no cell ${src.scale.ref}`);
    }
    sources[name] = src;
  }
  const outputs = [];
  const seen = new Set();
  (spec.outputs || []).forEach((o, i) => {
    const where = `outputs[${i}] ${o && o.file}`;
    if (!o || typeof o.file !== "string") return errors.push(`outputs[${i}]: needs "file" (a path from the repo root, e.g. img/x.png)`);
    if (seen.has(o.file)) errors.push(`${where}: listed twice`);
    seen.add(o.file);
    const ext = path.extname(o.file).toLowerCase();
    if (![".png", ".webp", ".jpg", ".jpeg"].includes(ext)) errors.push(`${where}: write .png, .webp or .jpg`);
    if (!isPair(o.size)) errors.push(`${where}: needs "size": [width, height] (the whole file)`);
    const out = { ...o, index: i, ext, path: path.join(ROOT, o.file), type: o.type || (o.rows ? "sheet" : o.cells ? "cells" : "image") };
    if (o.region && !isRect(o.region)) errors.push(`${where}.region: [x, y, width, height]`);
    if (o.region && o.png && o.png.colors) errors.push(`${where}: a region output is saved lossless (the rest of the shared sheet must not change), so no "png.colors"`);
    if (o.region && isPair(o.size) && (o.region[0] < 0 || o.region[1] < 0 || o.region[0] + o.region[2] > o.size[0] || o.region[1] + o.region[3] > o.size[1])) errors.push(`${where}.region: outside the ${o.size.join("x")} file`);
    if (out.drawScale !== undefined && out.drawScale !== 1) warnings.push(`${where}: drawn at ${out.drawScale}x; new art is drawn at 1x (art/STYLE.txt: 1 art px = 1 game px)`);
    if (out.type === "sheet") checkSheetOutput(out, sources, errors, warnings, where);
    else if (out.type === "cells") checkCellsOutput(out, sources, errors, where);
    else if (out.type === "image") {
      if (!sources[o.from]) errors.push(`${where}.from: no source "${o.from}"`);
      if (o.fit && !["cover", "contain", "stretch"].includes(o.fit)) errors.push(`${where}.fit: cover, contain or stretch`);
    } else errors.push(`${where}.type: sheet, cells or image`);
    outputs.push(out);
  });
  if (!outputs.length) errors.push("no outputs");
  const code = spec.code || {};
  for (const [field, c] of Object.entries(code)) {
    const out = outputs.find((o) => o.file === (c.output || (outputs.find((x) => x.type === "sheet") || {}).file));
    if (!out) errors.push(`code.${field}: no output ${c.output}`);
    if (!c.anchor) errors.push(`code.${field}: needs "anchor"`);
  }
  return { file, dir, rel: path.relative(ROOT, dir), spec, sources, outputs, code, errors, warnings };
}

// The source's cells: an even grid, unless rows[r].y / rows[r].x or
// cells["r,c"].rect say where a pose really is
function buildCells(src, s, errors, where) {
  const [cols, rows] = src.grid;
  const [W, H] = src.size;
  const cellMeta = s.cells || {};
  for (const key of Object.keys(cellMeta)) {
    const [r, c] = key.split(",").map(Number);
    if (!(r >= 0 && r < rows && c >= 0 && c < cols)) errors.push(`${where}.cells["${key}"]: not a cell of the ${cols}x${rows} grid`);
  }
  for (let r = 0; r < rows; r++) {
    const row = (s.rows || [])[r] || {};
    const y = row.y || [Math.floor((r * H) / rows), Math.floor(((r + 1) * H) / rows)];
    const xs = row.x || null;
    if (xs && (!Array.isArray(xs) || xs.length > cols)) errors.push(`${where}.rows[${r}].x: up to ${cols} [x0, x1] ranges`);
    const list = (k) => (Array.isArray(row[k]) ? row[k] : []);
    const rowInfo = { r, label: row.label || `row ${r}`, y, groundY: isNum(row.groundY) ? row.groundY : null, cells: [] };
    for (let c = 0; c < cols; c++) {
      const meta = cellMeta[`${r},${c}`] || {};
      let rect;
      if (meta.rect) rect = meta.rect;
      else if (xs) {
        if (!xs[c]) continue; // (a row with fewer poses)
        rect = [xs[c][0], y[0], xs[c][1], y[1]];
      } else rect = [Math.floor((c * W) / cols), y[0], Math.floor(((c + 1) * W) / cols), y[1]];
      if (!isRect(rect) || rect[2] <= rect[0] || rect[3] <= rect[1]) {
        errors.push(`${where}: cell ${r},${c} has a bad rect ${JSON.stringify(rect)}`);
        continue;
      }
      let mode = meta.mode || MODES.slice(1).find((m) => list(m).includes(c)) || "ground";
      if (src.scale === "fit") mode = "fit";
      if (!MODES.includes(mode)) errors.push(`${where}: cell ${r},${c} mode "${mode}" (${MODES.join(", ")})`);
      const anchorX = meta.anchorX || row.anchorX || s.anchorX || "feet";
      if (!["feet", "body", "cell"].includes(anchorX)) errors.push(`${where}: cell ${r},${c} anchorX "${anchorX}" (feet, body or cell)`);
      const cell = {
        r,
        c,
        key: `${r},${c}`,
        rect,
        label: (row.poses || [])[c] || meta.label || "",
        mode,
        anchorX,
        strip: !!(meta.strip || list("strip").includes(c)),
        keep: meta.keep === "all" || mode === "fx" || mode === "panel",
        fitMargin: isNum(meta.fitMargin) ? meta.fitMargin : isNum(row.fitMargin) ? row.fitMargin : src.fitMargin,
        erase: meta.erase || [],
        region: Array.isArray(meta.region) && meta.region.length >= 3 ? meta.region : null,
        anchors: meta.anchors || {},
        empty: !!(meta.empty || list("empty").includes(c)),
        row: rowInfo,
      };
      for (const e of cell.erase) if (!isRect(e) && !(e && (Array.isArray(e.poly) || (Array.isArray(e.line) && e.line.length === 4)))) errors.push(`${where}.cells["${cell.key}"].erase: [x0, y0, x1, y1], { "poly": [[x, y], ...] } or { "line": [x0, y0, x1, y1], "width": px }`);
      rowInfo.cells.push(cell);
      src.cells.push(cell);
    }
    src.rows.push(rowInfo);
  }
}

const cellOf = (src, r, c) => src && src.cells.find((x) => x.r === r && x.c === c);

// Each output frame of a sheet: { row, col, from, cell, mirror, alt } or null.
// A row's "else" (the same shape: from/src/cols or frames, mirror) is where
// each frame comes from while its own source isn't there yet: alt.
function sheetFrames(out, sources) {
  const frames = [];
  const listOf = (r) => {
    const list = r.frames || (r.cols || []).map((c) => (c === null ? null : typeof c === "object" ? c : { from: r.from, cell: [r.src, c] }));
    if (!r.frames && !r.cols && r.from) {
      const src = sources[r.from];
      if (src) for (const cell of src.cells.filter((x) => x.r === r.src)) list[cell.c] = { from: r.from, cell: [r.src, cell.c] };
    }
    return list;
  };
  for (const row of out.rows || []) {
    const list = listOf(row);
    const E = row.else && typeof row.else === "object" ? row.else : null;
    const alts = E ? listOf(E) : [];
    const mirrorOf = (f, r, dflt) => (f.mirror !== undefined ? !!f.mirror : r.mirror !== undefined ? !!r.mirror : dflt);
    list.forEach((f, col) => {
      if (!f) return;
      const a = alts[col];
      const mirror = mirrorOf(f, row, false);
      const alt = a ? { from: a.from || E.from, cell: a.cell, mirror: mirrorOf(a, E, mirror) } : null;
      frames.push({ row: row.row, col, from: f.from || row.from, cell: f.cell, mirror, optional: !!(f.optional || row.optional), alt, rowSpec: row });
    });
  }
  return frames;
}

function checkSheetOutput(out, sources, errors, warnings, where) {
  if (!isPair(out.frame)) return errors.push(`${where}: a sheet needs "frame": [width, height]`);
  const [fw, fh] = out.frame;
  out.baseline = isNum(out.baseline) ? out.baseline : fh - 5;
  const [W, H] = isPair(out.size) ? out.size : [0, 0];
  if (W % fw || H % fh) warnings.push(`${where}: ${W}x${H} is not a whole number of ${fw}x${fh} frames`);
  const region = out.region || [0, 0, W, H];
  const rowsSeen = new Set();
  for (const row of out.rows || []) {
    if (!Number.isInteger(row.row)) errors.push(`${where}: every rows[] entry needs "row" (the sheet row it fills)`);
    if (rowsSeen.has(row.row)) errors.push(`${where}: row ${row.row} is filled twice`);
    rowsSeen.add(row.row);
  }
  for (const row of out.rows || []) if (row.else !== undefined && !(row.else && typeof row.else === "object" && (row.else.from || row.else.frames))) errors.push(`${where} row ${row.row}: "else" is { "from", "src", "cols" } or { "frames" }, like a row`);
  const t = out.today;
  if (t !== undefined && !(t && isPair(t.frame) && t.frame.every((v) => v > 0) && (t.baseline === undefined || isNum(t.baseline)) && (t.drawScale === undefined || t.drawScale > 0) && !out.region)) errors.push(`${where}: "today" is { "frame": [w, h] } (optional "baseline", "drawScale"): today's frames while img/ has the old layout (not on a region output)`);
  for (const f of sheetFrames(out, sources)) {
    const at = `${where} row ${f.row} col ${f.col}`;
    const src = sources[f.from];
    if (!src) {
      errors.push(`${at}: no source "${f.from}"`);
      continue;
    }
    if (!src.grid) errors.push(`${at}: "${f.from}" is not a sheet (no grid)`);
    else if (!isPair(f.cell) || !cellOf(src, f.cell[0], f.cell[1])) errors.push(`${at}: no cell ${JSON.stringify(f.cell)} in "${f.from}"`);
    if (f.alt) {
      const alt = sources[f.alt.from];
      if (!alt) errors.push(`${at} (else): no source "${f.alt.from}"`);
      else if (!alt.grid) errors.push(`${at} (else): "${f.alt.from}" is not a sheet (no grid)`);
      else if (!isPair(f.alt.cell) || !cellOf(alt, f.alt.cell[0], f.alt.cell[1])) errors.push(`${at} (else): no cell ${JSON.stringify(f.alt.cell)} in "${f.alt.from}"`);
      if (alt && alt.optional) errors.push(`${at} (else): "${f.alt.from}" is optional; an else needs a source that is there`);
    }
    const x = f.col * fw;
    const y = f.row * fh;
    if (x < region[0] || y < region[1] || x + fw > region[0] + region[2] || y + fh > region[1] + region[3]) errors.push(`${at}: outside the ${out.region ? "region" : "file"}`);
  }
}

function checkCellsOutput(out, sources, errors, where) {
  if (!isPair(out.cell)) return errors.push(`${where}: needs "cell": [width, height]`);
  const per = Math.max(1, Math.floor(out.size[0] / out.cell[0]));
  (out.cells || []).forEach((c, i) => {
    c.at = isPair(c.at) ? c.at : [i % per, Math.floor(i / per)];
    if (!sources[c.from]) errors.push(`${where}.cells[${i}]: no source "${c.from}"`);
    if (!(isRect(c.rect) || (Array.isArray(c.crop) && c.crop.length === 3))) errors.push(`${where}.cells[${i}]: needs "crop": [centreX, centreY, side] (fractions) or "rect"`);
  });
}

// -------------------------------------------------------------- Keying ----
// Background -> transparent. Pixels closer than key.lo to the background
// colour are cleared; next to them (within 2 px), up to key.hi, alpha ramps
// up and the background's tint is taken back out of the colour. Inside the
// figure nothing is touched, so a dark-blue highlight never turns see-through.
function keyImage(img, bg, key, erase) {
  const { w, h, data } = img;
  const n = w * h;
  const alpha = new Float32Array(n);
  const rgb = new Uint8ClampedArray(n * 3);
  if (!bg) {
    for (let p = 0; p < n; p++) {
      alpha[p] = data[p * 4 + 3] / 255;
      rgb[p * 3] = data[p * 4];
      rgb[p * 3 + 1] = data[p * 4 + 1];
      rgb[p * 3 + 2] = data[p * 4 + 2];
    }
  } else {
    const dist = new Float32Array(n);
    const clear = new Uint8Array(n);
    for (let p = 0; p < n; p++) {
      const d = Math.hypot(data[p * 4] - bg[0], data[p * 4 + 1] - bg[1], data[p * 4 + 2] - bg[2]);
      dist[p] = d;
      if (d < key.lo || data[p * 4 + 3] === 0) clear[p] = 1;
    }
    const near = dilate(clear, w, h, 2);
    for (let p = 0; p < n; p++) {
      let k = 1;
      if (clear[p]) k = 0;
      else if (near[p] && dist[p] < key.hi) k = (dist[p] - key.lo) / (key.hi - key.lo);
      alpha[p] = k * (data[p * 4 + 3] / 255);
      for (let c = 0; c < 3; c++) rgb[p * 3 + c] = k > 0 && k < 1 ? (data[p * 4 + c] - bg[c] * (1 - k)) / k : data[p * 4 + c];
    }
  }
  for (const e of erase || []) eraseShape(alpha, w, h, e);
  return { alpha, rgb };
}

// Clear a rect [x0, y0, x1, y1], a polygon { poly: [[x, y], ...] } or a thick
// line { line: [x0, y0, x1, y1], width } (a painted arrow, say)
function eraseShape(alpha, w, h, e) {
  let box;
  let inside;
  if (Array.isArray(e)) {
    box = e;
    inside = () => true;
  } else if (e.poly) {
    const P = e.poly;
    box = [Math.min(...P.map((p) => p[0])), Math.min(...P.map((p) => p[1])), Math.max(...P.map((p) => p[0])) + 1, Math.max(...P.map((p) => p[1])) + 1];
    inside = (x, y) => {
      let c = false;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        if (P[i][1] > y !== P[j][1] > y && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
      }
      return c;
    };
  } else if (e.line) {
    const [ax, ay, bx, by] = e.line;
    const r = (e.width || 4) / 2;
    box = [Math.min(ax, bx) - r, Math.min(ay, by) - r, Math.max(ax, bx) + r + 1, Math.max(ay, by) + r + 1];
    const L = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
    inside = (x, y) => {
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L));
      return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) <= r;
    };
  } else return;
  for (let y = Math.max(0, Math.floor(box[1])); y < Math.min(h, Math.ceil(box[3])); y++) {
    for (let x = Math.max(0, Math.floor(box[0])); x < Math.min(w, Math.ceil(box[2])); x++) if (inside(x + 0.5, y + 0.5)) alpha[y * w + x] = 0;
  }
}

// A square max filter (radius r) of a 0/1 mask
function dilate(mask, w, h, r) {
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r) && !v; k++) v = mask[y * w + k];
      tmp[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r) && !v; k++) v = tmp[k * w + x];
      out[y * w + x] = v;
    }
  }
  return out;
}

// The background colour of a sheet: the median of its border pixels
function borderColour(img) {
  const { w, h, data } = img;
  const ch = [[], [], []];
  const take = (x, y) => {
    for (let c = 0; c < 3; c++) ch[c].push(data[(y * w + x) * 4 + c]);
  };
  for (let x = 0; x < w; x += 2) {
    take(x, 0);
    take(x, h - 1);
  }
  for (let y = 0; y < h; y += 2) {
    take(0, y);
    take(w - 1, y);
  }
  return ch.map((v) => v.sort((a, b) => a - b)[v.length >> 1]);
}

// ---------------------------------------------------------- Components ----
// Connected shapes (8-connected): solid pixels (alpha >= 0.5) first, then the
// soft edges and glows join the shape they touch; a glow touching nothing
// is a shape of its own. Returns labels (0 = background) and per-shape stats.
function labelShapes(alpha, w, h) {
  const n = w * h;
  const labels = new Int32Array(n);
  const queue = new Int32Array(n);
  let count = 0;
  const flood = (start, ok) => {
    count++;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    labels[start] = count;
    while (head < tail) {
      const p = queue[head++];
      const x = p % w;
      const y = (p / w) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const q = yy * w + xx;
          if (!labels[q] && ok(q)) {
            labels[q] = count;
            queue[tail++] = q;
          }
        }
      }
    }
  };
  const solid = (q) => alpha[q] >= 0.5;
  for (let p = 0; p < n; p++) if (!labels[p] && solid(p)) flood(p, solid);
  // grow the solid shapes into their soft edges, breadth first
  let tail = 0;
  for (let p = 0; p < n; p++) if (labels[p]) queue[tail++] = p;
  for (let head = 0; head < tail; head++) {
    const p = queue[head];
    const x = p % w;
    const y = (p / w) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= h) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= w) continue;
        const q = yy * w + xx;
        if (!labels[q] && alpha[q] >= 0.03) {
          labels[q] = labels[p];
          queue[tail++] = q;
        }
      }
    }
  }
  const faint = (q) => alpha[q] >= 0.03 && !labels[q];
  for (let p = 0; p < n; p++) if (faint(p)) flood(p, faint);
  return shapeStats({ labels, count }, alpha, w, h);
}

// mass (summed alpha) and bounding box of every shape
function shapeStats(shapes, alpha, w, h) {
  const { labels, count } = shapes;
  const mass = new Float64Array(count + 1);
  const box = new Int32Array((count + 1) * 4);
  for (let i = 1; i <= count; i++) box.set([w, h, -1, -1], i * 4);
  for (let p = 0; p < w * h; p++) {
    const l = labels[p];
    if (!l) continue;
    mass[l] += alpha[p];
    const x = p % w;
    const y = (p / w) | 0;
    const b = l * 4;
    if (x < box[b]) box[b] = x;
    if (y < box[b + 1]) box[b + 1] = y;
    if (x > box[b + 2]) box[b + 2] = x;
    if (y > box[b + 3]) box[b + 3] = y;
  }
  return { labels, count, mass, box };
}

// Two poses that touch (a ponytail tip on the next pose's fist) are one
// shape. Shrink that shape's solid part a pixel at a time until it falls
// apart into pieces that sit in different cells, then give every pixel back
// to the nearest piece: the cut lands on the thinnest link. Returns the
// number of new labels made, or 0 when no small shrink separates them.
function splitThinLinks(shapes, l, alpha, w, h, cellAt) {
  const { labels, box } = shapes;
  const [x0, y0, x1, y1] = box.subarray(l * 4, l * 4 + 4);
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const solid = new Uint8Array(bw * bh);
  let total = 0;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const p = (y0 + y) * w + x0 + x;
      if (labels[p] === l && alpha[p] >= 0.5) {
        solid[y * bw + x] = 1;
        total++;
      }
    }
  }
  // the cells that hold a real share of it
  const share = new Map();
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (solid[y * bw + x]) {
    const k = cellAt[(y0 + y) * w + x0 + x];
    share.set(k, (share.get(k) || 0) + 1);
  }
  const major = [...share.entries()].filter(([k, n]) => k >= 0 && n >= total * 0.12).map(([k]) => k);
  if (major.length < 2) return 0;
  let mask = solid;
  for (let r = 1; r <= 6; r++) {
    mask = erode1(mask, bw, bh);
    const piece = new Int32Array(bw * bh);
    const stack = [];
    const pieces = [];
    for (let i = 0; i < bw * bh; i++) {
      if (!mask[i] || piece[i]) continue;
      const id = pieces.length + 1;
      const cells = new Map();
      let size = 0;
      stack.push(i);
      piece[i] = id;
      while (stack.length) {
        const q = stack.pop();
        size++;
        const k = cellAt[(y0 + ((q / bw) | 0)) * w + x0 + (q % bw)];
        cells.set(k, (cells.get(k) || 0) + 1);
        const qx = q % bw;
        const qy = (q / bw) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = qx + dx;
          const yy = qy + dy;
          if (xx < 0 || yy < 0 || xx >= bw || yy >= bh) continue;
          const o = yy * bw + xx;
          if (mask[o] && !piece[o]) {
            piece[o] = id;
            stack.push(o);
          }
        }
      }
      const cell = [...cells.entries()].sort((a, b) => b[1] - a[1])[0][0];
      pieces.push({ id, size, cell });
    }
    const big = pieces.filter((p) => p.size >= Math.max(20, total * 0.02));
    const covered = new Set(big.map((p) => p.cell));
    if (!major.every((k) => covered.has(k))) continue;
    // grow the big pieces back over the whole shape, breadth first
    const owner = new Int32Array(bw * bh);
    const queue = [];
    for (let i = 0; i < bw * bh; i++) {
      const pc = piece[i] && big.find((b) => b.id === piece[i]);
      if (pc) {
        owner[i] = pc.id;
        queue.push(i);
      }
    }
    for (let head = 0; head < queue.length; head++) {
      const q = queue[head];
      const qx = q % bw;
      const qy = (q / bw) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = qx + dx;
        const yy = qy + dy;
        if (xx < 0 || yy < 0 || xx >= bw || yy >= bh) continue;
        const o = yy * bw + xx;
        if (!owner[o] && labels[(y0 + yy) * w + x0 + xx] === l) {
          owner[o] = owner[q];
          queue.push(o);
        }
      }
    }
    // trust the cut only if every piece now sits almost wholly in one cell (a
    // cut through a pose's own ponytail root would hand the ponytail to the
    // pose it overlaps); otherwise the caller cuts along the grid lines
    const inCell = new Map(big.map((b) => [b.id, [0, 0]]));
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const o = owner[y * bw + x];
      if (!o) continue;
      const t = inCell.get(o);
      t[1]++;
      if (cellAt[(y0 + y) * w + x0 + x] === big.find((b) => b.id === o).cell) t[0]++;
    }
    if ([...inCell.values()].some(([n, all]) => n < all * 0.92)) return 0;
    // pieces in the same cell stay one shape; each other cell's get a new label
    const byCell = new Map();
    for (const b of big) if (!byCell.has(b.cell)) byCell.set(b.cell, byCell.size === 0 ? l : ++shapes.count);
    const labelOf = new Map(big.map((b) => [b.id, byCell.get(b.cell)]));
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const o = owner[y * bw + x];
      if (o) labels[(y0 + y) * w + x0 + x] = labelOf.get(o);
    }
    return { made: byCell.size - 1, r };
  }
  return 0;
}

function erode1(mask, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      out[i] = mask[i] & mask[i - 1] & mask[i + 1] & mask[i - w] & mask[i + w] & mask[i - w - 1] & mask[i - w + 1] & mask[i + w - 1] & mask[i + w + 1];
    }
  }
  return out;
}

// ---------------------------------------------------------- A sheet ----
// Key a sheet source, find every cell's pose, measure it. Returns
// { src, img, alpha, rgb, figures: Map(cellKey -> figure), scale, notes }
function analyzeSheet(src, img, notes) {
  const { w, h } = img;
  const bg = src.bg === "auto" ? borderColour(img) : src.bg;
  src.bgUsed = bg;
  const erase = src.cells.flatMap((c) => c.erase);
  const { alpha, rgb } = keyImage(img, bg, src.key, erase);
  let shapes = labelShapes(alpha, w, h);
  const cells = src.cells;
  const nc = cells.length;
  const cellAt = new Int16Array(w * h).fill(-1);
  cells.forEach((cell, k) => {
    const [x0, y0, x1, y1] = cell.rect;
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) cellAt.fill(k, y * w + Math.max(0, x0), y * w + Math.min(w, x1));
  });
  // a cell with a "region" polygon owns exactly that area (poses that
  // interlock across a grid line: a back foot under the next pose's bow)
  cells.forEach((cell, k) => {
    if (!cell.region) return;
    const P = cell.region;
    const xs = P.map((p) => p[0]);
    const ys = P.map((p) => p[1]);
    for (let y = Math.max(0, Math.min(...ys)); y < Math.min(h, Math.max(...ys)); y++) {
      for (let x = Math.max(0, Math.min(...xs)); x < Math.min(w, Math.max(...xs)); x++) {
        let c = false;
        for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
          if (P[i][1] > y + 0.5 !== P[j][1] > y + 0.5 && x + 0.5 < ((P[j][0] - P[i][0]) * (y + 0.5 - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
        }
        if (c) cellAt[y * w + x] = k;
        else if (cellAt[y * w + x] === k) cellAt[y * w + x] = -1;
      }
    }
  });
  // how much of each shape lies in each cell
  const massPerCell = () => {
    const per = new Float64Array((shapes.count + 1) * (nc + 1));
    for (let p = 0; p < w * h; p++) {
      const l = shapes.labels[p];
      if (l) per[l * (nc + 1) + (cellAt[p] < 0 ? nc : cellAt[p])] += alpha[p];
    }
    return per;
  };
  let per = massPerCell();
  // shapes that run over several cells: poses touching each other? cut them
  // apart at their thinnest link
  const before = shapes.count;
  for (let l = 1; l <= before; l++) {
    let cellsWith = 0;
    for (let k = 0; k < nc; k++) if (per[l * (nc + 1) + k] >= Math.max(150, shapes.mass[l] * 0.12)) cellsWith++;
    if (cellsWith < 2) continue;
    const r = splitThinLinks(shapes, l, alpha, w, h, cellAt);
    if (r) notes.push(`${src.name}: poses touching across a cell edge were cut apart at a ${r.r}px link (${r.made + 1} pieces)`);
  }
  if (shapes.count !== before) {
    shapes = shapeStats(shapes, alpha, w, h);
    per = massPerCell();
  }
  // a shape belongs to the cell holding most of it; one with a fifth or more
  // in another cell (two poses still touching) is cut along the grid line
  const parts = cells.map(() => []); // [{ l, split, mass }]
  for (let l = 1; l <= shapes.count; l++) {
    let best = -1;
    let second = -1;
    let total = 0;
    for (let k = 0; k < nc; k++) {
      const m = per[l * (nc + 1) + k];
      total += m;
      if (best < 0 || m > per[l * (nc + 1) + best]) {
        second = best;
        best = k;
      } else if (second < 0 || m > per[l * (nc + 1) + second]) second = k;
    }
    if (!total) continue;
    if (second >= 0 && per[l * (nc + 1) + second] >= 0.2 * total) {
      for (let k = 0; k < nc; k++) if (per[l * (nc + 1) + k] > 0) parts[k].push({ l, split: true, mass: per[l * (nc + 1) + k] });
    } else parts[best].push({ l, split: false, mass: shapes.mass[l] });
  }
  const figures = new Map();
  cells.forEach((cell, k) => {
    const list = parts[k].sort((a, b) => b.mass - a.mass);
    const main = list[0];
    const fig = { cell, k, keep: new Map(), dropped: [], main: main ? main.l : 0 };
    if (!main || cell.empty) {
      figures.set(cell.key, fig);
      return;
    }
    const [cx0, cy0, cx1, cy1] = cell.rect;
    const mb = shapes.box.subarray(main.l * 4, main.l * 4 + 4);
    for (const part of list) {
      const b = shapes.box.subarray(part.l * 4, part.l * 4 + 4);
      let why = null;
      if (part !== main && !cell.keep) {
        const touches = part.split || b[0] <= cx0 || b[1] <= cy0 || b[2] >= cx1 - 1 || b[3] >= cy1 - 1;
        const cxm = (b[0] + b[2]) / 2;
        const cym = (b[1] + b[3]) / 2;
        const outside = cxm < mb[0] || cxm > mb[2] || cym < mb[1] || cym > mb[3];
        if (part.mass < 12) why = "speck";
        else if (touches) why = "sliver";
        else if (cell.strip && outside) why = "strip";
      } else if (part !== main && part.mass < 12) why = "speck";
      if (why) fig.dropped.push({ l: part.l, why, mass: part.mass });
      else fig.keep.set(part.l, part.split);
    }
    figures.set(cell.key, fig);
  });
  // measure each pose: bounding box of everything kept, and of the solid part
  const keptAt = (fig, p) => {
    const l = shapes.labels[p];
    if (!l || !fig.keep.has(l)) return false;
    return !fig.keep.get(l) || cellAt[p] === fig.k;
  };
  for (const fig of figures.values()) {
    if (!fig.keep.size) continue;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (const l of fig.keep.keys()) {
      const b = shapes.box.subarray(l * 4, l * 4 + 4);
      x0 = Math.min(x0, b[0]);
      y0 = Math.min(y0, b[1]);
      x1 = Math.max(x1, b[2]);
      y1 = Math.max(y1, b[3]);
    }
    const solid = [w, h, -1, -1];
    const all = [w, h, -1, -1];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const p = y * w + x;
        if (!alpha[p] || !keptAt(fig, p)) continue;
        if (x < all[0]) all[0] = x;
        if (y < all[1]) all[1] = y;
        if (x > all[2]) all[2] = x;
        if (y > all[3]) all[3] = y;
        if (alpha[p] >= 0.5) {
          if (x < solid[0]) solid[0] = x;
          if (y < solid[1]) solid[1] = y;
          if (x > solid[2]) solid[2] = x;
          if (y > solid[3]) solid[3] = y;
        }
      }
    }
    if (all[2] < 0) continue;
    fig.box = [all[0], all[1], all[2] + 1, all[3] + 1]; // (exclusive ends)
    fig.solid = solid[2] < 0 ? fig.box : [solid[0], solid[1], solid[2] + 1, solid[3] + 1];
    fig.height = fig.solid[3] - fig.solid[1];
  }
  // one scale for the whole source: a reference pose's height (its solid
  // box, or from `top`, e.g. the crown of the head, down to its soles) is
  // `height` game px; or a fixed factor
  let scale = 1;
  const S = src.scale || {};
  if (isNum(S.factor)) scale = S.factor;
  else if (isNum(S.sourcePx)) scale = 1 / S.sourcePx;
  else if (isPair(S.span)) scale = S.height / (S.span[1] - S.span[0]);
  else if (S.ref) {
    const ref = figures.get(`${S.ref[0]},${S.ref[1]}`);
    if (!ref || !ref.height) throw new Error(`${src.name}: the scale's reference cell ${S.ref} is empty`);
    scale = S.height / (isNum(S.top) ? ref.solid[3] - S.top : ref.height);
  }
  // the feet: the middle of the lowest solid rows (FEET_BAND game px); the
  // body: the middle of the hips and chest (35-70% of the height up), which
  // holds a run cycle steadier than its swapping feet
  const band = Math.max(1, Math.round(FEET_BAND / scale));
  for (const fig of figures.values()) {
    if (!fig.box) continue;
    const bottom = fig.solid[3] - 1;
    const centre = (ya, yb) => {
      let sx = 0;
      let sw = 0;
      for (let y = Math.max(fig.box[1], Math.round(ya)); y <= Math.min(bottom, Math.round(yb)); y++) {
        for (let x = fig.box[0]; x < fig.box[2]; x++) {
          const p = y * w + x;
          if (alpha[p] >= 0.5 && keptAt(fig, p)) {
            sx += (x + 0.5) * alpha[p];
            sw += alpha[p];
          }
        }
      }
      return sw ? sx / sw : (fig.box[0] + fig.box[2]) / 2;
    };
    fig.feet = [centre(bottom - band + 1, bottom), bottom + 1];
    fig.body = centre(bottom - fig.height * 0.7, bottom - fig.height * 0.35);
  }
  // each row's ground line: where its grounded poses stand (median), else
  // the template's line
  for (const row of src.rows) {
    const feet = row.cells.filter((c) => c.mode === "ground" && figures.get(c.key) && figures.get(c.key).feet).map((c) => figures.get(c.key).feet[1]).sort((a, b) => a - b);
    row.ground = row.groundY !== null ? row.groundY : feet.length ? feet[feet.length >> 1] : row.y[0] + (row.y[1] - row.y[0]) * src.guide.baseline;
  }
  for (const fig of figures.values()) {
    if (!fig.box) continue;
    const drop = fig.dropped.filter((d) => d.why !== "speck");
    if (drop.length) notes.push(`${src.name} ${fig.cell.key}${fig.cell.label ? " (" + fig.cell.label + ")" : ""}: dropped ${drop.map((d) => `${d.why} ${Math.round(d.mass)}px`).join(", ")}`);
  }
  return { src, img, alpha, rgb, shapes, figures, scale, keptAt, bg };
}

// A pose (or any source rect) as a premultiplied float buffer, padded with
// clear pixels so the resampler fades out instead of smearing the edge
function figureBuffer(an, fig, pad) {
  const { w, h } = an.img;
  const [bx0, by0, bx1, by1] = fig ? fig.box : [0, 0, w, h];
  const x0 = bx0 - pad;
  const y0 = by0 - pad;
  const bw = bx1 - bx0 + pad * 2;
  const bh = by1 - by0 + pad * 2;
  const buf = new Float32Array(bw * bh * 4);
  for (let y = 0; y < bh; y++) {
    const sy = y0 + y;
    if (sy < 0 || sy >= h) continue;
    for (let x = 0; x < bw; x++) {
      const sx = x0 + x;
      if (sx < 0 || sx >= w) continue;
      const p = sy * w + sx;
      if (fig && !an.keptAt(fig, p)) continue;
      const a = an.alpha[p];
      if (!a) continue;
      const q = (y * bw + x) * 4;
      buf[q] = an.rgb[p * 3] * a;
      buf[q + 1] = an.rgb[p * 3 + 1] * a;
      buf[q + 2] = an.rgb[p * 3 + 2] * a;
      buf[q + 3] = a;
    }
  }
  return { buf, x0, y0, w: bw, h: bh };
}

// Where a pose goes in its frame: out = src * s + t (before any mirroring).
// ground: its feet (or body, or the cell's centre) on the baseline; air, fx
// and cut: the cell's centre over the row's ground line at the frame's
// centre and baseline (a jump keeps its height; a figure cut by the frame's
// edge is cut where the line is); centred: the same with the cell's own
// guide line (a flyer centred on the template's cross); panel: the cell's
// centre at the frame's centre (a whole picture); fit: scaled into the frame
function placement(an, fig, fw, fh, baseline) {
  const s = an.scale;
  const cell = fig.cell;
  const [x0, y0, x1, y1] = cell.rect;
  const cx = (x0 + x1) / 2;
  if (cell.mode === "fit") {
    const m = cell.fitMargin;
    const [bx0, by0, bx1, by1] = fig.box;
    const k = Math.min((fw - 2 * m) / (bx1 - bx0), (fh - 2 * m) / (by1 - by0));
    return { s: k, tx: (fw - (bx1 - bx0) * k) / 2 - bx0 * k, ty: (fh - (by1 - by0) * k) / 2 - by0 * k };
  }
  if (cell.mode === "ground") {
    const ax = cell.anchorX === "body" ? fig.body : cell.anchorX === "cell" ? cx : fig.feet[0];
    return { s, tx: fw / 2 - ax * s, ty: baseline - fig.feet[1] * s };
  }
  if (cell.mode === "panel") return { s, tx: fw / 2 - cx * s, ty: fh / 2 - ((y0 + y1) / 2) * s };
  const line = cell.mode === "centred" ? guideLine(an.src, cell) : cell.row.ground;
  return { s, tx: fw / 2 - cx * s, ty: baseline - line * s };
}

// The template's ground line in a cell (source px): the row's groundY, or
// the source's baseline fraction of the cell
function guideLine(src, cell) {
  if (cell.row.groundY !== null) return cell.row.groundY;
  return cell.rect[1] + (cell.rect[3] - cell.rect[1]) * src.guide.baseline;
}

// ------------------------------------------------------------- Outputs ----
const KERNEL_PAD = (kernel, s) => Math.ceil(((KERNELS[kernel] || KERNELS.lanczos3).r + 1) / Math.min(1, s)) + 1;

// Build a sheet (or one region of a shared one). Returns { img, frames }
// with each frame's placement, for anchors and the report.
async function buildSheet(out, sources, analyses, base, notes) {
  const [W, H] = out.size;
  const [fw, fh] = out.frame;
  const kernel = out.kernel || "lanczos3";
  const img = { w: W, h: H, data: base ? Uint8Array.from(base.data) : new Uint8Array(W * H * 4) };
  const region = out.region || [0, 0, W, H];
  for (let y = region[1]; y < region[1] + region[3]; y++) img.data.fill(0, (y * W + region[0]) * 4, (y * W + region[0] + region[2]) * 4);
  const frames = [];
  const skipped = new Set();
  const fellBack = new Map(); // source name -> rows built from their "else"
  for (const f0 of sheetFrames(out, sources)) {
    let f = f0;
    if (!analyses[f.from] && f.alt && analyses[f.alt.from]) {
      // (its own source isn't there yet: today's frame, from the row's "else")
      if (!fellBack.has(f.from)) fellBack.set(f.from, new Set());
      fellBack.get(f.from).add(f.row);
      f = { ...f, from: f.alt.from, cell: f.alt.cell, mirror: f.alt.mirror, alt: null };
    }
    const an = analyses[f.from];
    if (!an) {
      skipped.add(f.from);
      continue;
    }
    const fig = an.figures.get(`${f.cell[0]},${f.cell[1]}`);
    if (!fig || !fig.box) {
      notes.push(`${out.file} row ${f.row} col ${f.col}: ${f.from} ${f.cell} is empty`);
      continue;
    }
    const pl = placement(an, fig, fw, fh, out.baseline);
    const pad = KERNEL_PAD(kernel, pl.s);
    const fb = figureBuffer(an, fig, pad);
    const frame = new Float32Array(fw * fh * 4);
    resampleInto(fb.buf, fb.w, fb.h, pl.s, pl.tx + fb.x0 * pl.s, pl.ty + fb.y0 * pl.s, frame, fw, fh, kernel, f.mirror);
    const px = toRGBA8(frame, fw, fh);
    for (let y = 0; y < fh; y++) img.data.set(px.subarray(y * fw * 4, (y + 1) * fw * 4), ((f.row * fh + y) * W + f.col * fw) * 4);
    // what fell outside the frame
    const [x0, y0, x1, y1] = fig.box.map((v, i) => v * pl.s + (i % 2 ? pl.ty : pl.tx));
    const over = { left: -x0, top: -y0, right: x1 - fw, bottom: y1 - fh };
    const cut = Object.entries(over).filter(([, v]) => v > 1).map(([k, v]) => `${k} ${Math.round(v)}px`);
    if (cut.length) notes.push(`${out.file} row ${f.row} col ${f.col} (${f.from} ${fig.cell.key} ${fig.cell.label}): cut off ${cut.join(", ")}`);
    frames.push({ ...f, fig, an, pl });
  }
  for (const name of skipped) notes.push(`${out.file}: the frames from "${name}" are skipped (no source/${sources[name].file} yet; optional)`);
  for (const [name, rows] of fellBack) notes.push(`${out.file}: rows ${[...rows].join(", ")} use their "else" frames (no source/${sources[name].file} yet)`);
  return { img, frames };
}

// Cells cut from illustrations (HUD portraits, icons): crop [cx, cy, side]
// as fractions of the source's width, height, width, or rect in pixels
function buildCellsOutput(out, analyses, base) {
  const [W, H] = out.size;
  const [cw, chh] = out.cell;
  const kernel = out.kernel || "lanczos3";
  const img = { w: W, h: H, data: base ? Uint8Array.from(base.data) : new Uint8Array(W * H * 4) };
  const frames = [];
  for (const c of out.cells) {
    const an = analyses[c.from];
    if (!an) continue; // (an optional source not there yet)
    const { w, h } = an.img;
    let rect = c.rect;
    if (!rect) {
      const side = c.crop[2] * w;
      const x0 = Math.max(0, Math.min(w - side, c.crop[0] * w - side / 2));
      const y0 = Math.max(0, Math.min(h - side, c.crop[1] * h - side / 2));
      rect = [x0, y0, x0 + side, y0 + side];
    }
    const s = Math.min(cw / (rect[2] - rect[0]), chh / (rect[3] - rect[1]));
    const cell = new Float32Array(cw * chh * 4);
    const fb = figureBuffer(an, null, 0);
    resampleInto(fb.buf, fb.w, fb.h, s, -rect[0] * s, -rect[1] * s, cell, cw, chh, kernel, false);
    const px = toRGBA8(cell, cw, chh);
    const [ax, ay] = c.at;
    for (let y = 0; y < chh; y++) img.data.set(px.subarray(y * cw * 4, (y + 1) * cw * 4), ((ay * chh + y) * W + ax * cw) * 4);
    frames.push({ ...c, rect, s });
  }
  return { img, frames };
}

// How a picture maps into an image output: out = src * (sx, sy) + (tx, ty).
// fit: cover (fills the output, cropping), contain (fits inside it) or
// stretch; crop: the source rect to start from; focus: which part of a
// cover crop stays in view, [fx, fy] (0-1: [0.5, 0] keeps the top middle) or
// the name of an anchor of the source ("face"), centred as far as it can be
function imageTransform(out, src) {
  const [w, h] = src.size;
  const [W, H] = out.size;
  const crop = out.crop || [0, 0, w, h];
  const cw = crop[2] - crop[0];
  const chh = crop[3] - crop[1];
  const fit = out.fit || "cover";
  let sx = W / cw;
  let sy = H / chh;
  if (fit === "cover") sx = sy = Math.max(sx, sy);
  else if (fit === "contain") sx = sy = Math.min(sx, sy);
  let focus = out.focus || [0.5, 0.5];
  if (typeof focus === "string") {
    const a = src.anchors[focus] || [w / 2, h / 2];
    const fx = a.length === 4 ? (a[0] + a[2]) / 2 : a[0];
    const fy = a.length === 4 ? (a[1] + a[3]) / 2 : a[1];
    // the window's top-left in the crop, centred on the anchor, kept inside
    const roomX = Math.max(0, cw - W / sx);
    const roomY = Math.max(0, chh - H / sy);
    const wx = Math.min(roomX, Math.max(0, fx - crop[0] - W / sx / 2));
    const wy = Math.min(roomY, Math.max(0, fy - crop[1] - H / sy / 2));
    focus = [roomX ? wx / roomX : 0.5, roomY ? wy / roomY : 0.5];
  }
  return { sx, sy, tx: (W - cw * sx) * focus[0] - crop[0] * sx, ty: (H - chh * sy) * focus[1] - crop[1] * sy };
}

// One picture fitted into the output size (imageTransform)
function buildImage(out, analyses) {
  const an = analyses[out.from];
  const [W, H] = out.size;
  const { sx, sy, tx, ty } = imageTransform(out, an.src);
  const fb = figureBuffer(an, null, 0);
  const buf = new Float32Array(W * H * 4);
  resampleInto(fb.buf, fb.w, fb.h, sx, tx, ty, buf, W, H, out.kernel || "lanczos3", false, sy);
  const data = toRGBA8(buf, W, H);
  if (out.opaque !== false && !an.src.bg) for (let i = 3; i < data.length; i += 4) data[i] = 255; // (an opaque painting stays opaque)
  return { img: { w: W, h: H, data }, frames: [{ s: sx, sy, tx, ty }] };
}

// ------------------------------------------------------------- Anchors ----
// An anchor of a source cell ([x, y] or [x0, y0, x1, y1] in source pixels)
// where it lands in an output frame, relative to the frame's feet point
// (frame width / 2, baseline), facing as drawn: what the game's anchors are
function frameAnchor(frame, name, out) {
  const cell = frame.fig.cell;
  const a = cell.anchors[name];
  if (!a) return null;
  const [fw] = out.frame;
  const pt = (x, y) => {
    let fx = (x + 0.5) * frame.pl.s + frame.pl.tx;
    const fy = (y + 0.5) * frame.pl.s + frame.pl.ty;
    if (frame.mirror) fx = fw - fx;
    return [round1(fx - fw / 2), round1(fy - out.baseline)];
  };
  return a.length === 4 ? [...pt(a[0], a[1]), ...pt(a[2], a[3])] : pt(a[0], a[1]);
}
const round1 = (v) => Math.round(v * 10) / 10 || 0;
const round3 = (v) => Math.round(v * 1000) / 1000 || 0;

// The code fields a spec lists, from the outputs just built
function codeFields(spec, built) {
  const fields = {};
  for (const [field, c] of Object.entries(spec.code)) {
    const outFile = c.output || (spec.outputs.find((o) => o.type === "sheet") || {}).file;
    const b = built.find((x) => x.out.file === outFile);
    if (!b) continue;
    if (b.out.type === "sheet") {
      const one = (rc) => {
        const fr = b.frames.find((f) => f.row === rc[0] && f.col === rc[1]);
        const v = fr && frameAnchor(fr, c.anchor, b.out);
        if (!v) spec.warnings.push(`code.${field}: no "${c.anchor}" anchor in output frame ${rc}`);
        return v;
      };
      fields[field] = c.frames && Array.isArray(c.frames[0]) ? c.frames.map(one) : one(c.frame || c.frames);
    } else if (b.out.type === "image") {
      const src = spec.sources[b.out.from];
      const a = src.anchors[c.anchor];
      if (!a) {
        spec.warnings.push(`code.${field}: no "${c.anchor}" anchor in source ${src.name}`);
        continue;
      }
      const f = b.frames[0];
      const [W, H] = b.out.size;
      const X = (x) => x * f.s + f.tx;
      const Y = (y) => y * f.sy + f.ty;
      if (c.as === "square" && a.length === 4) {
        const side = Math.max(X(a[2]) - X(a[0]), Y(a[3]) - Y(a[1]));
        fields[field] = [round3(X(a[0]) / W), round3(Y(a[1]) / H), round3(side / W)];
      } else if (a.length === 4) fields[field] = [round3(X(a[0]) / W), round3(Y(a[1]) / H), round3(X(a[2]) / W), round3(Y(a[3]) / H)];
      else fields[field] = [round3(X(a[0]) / W), round3(Y(a[1]) / H)];
    }
  }
  return fields;
}

// --------------------------------------------------------------- Import ----
// The sources an output reads
function sourcesOf(out, spec) {
  if (out.type === "sheet") return [...new Set(sheetFrames(out, spec.sources).flatMap((f) => (f.alt ? [f.from, f.alt.from] : [f.from])))];
  if (out.type === "cells") return [...new Set(out.cells.map((c) => c.from))];
  return [out.from];
}

// Decode and analyse the sources the outputs need (a source whose size
// differs from the spec but has the same shape is resized to it first)
async function analyseSources(spec, names, notes, files = {}) {
  const analyses = {};
  for (const name of names) {
    const src = spec.sources[name];
    let img = await readImage(files[name] || src.path);
    const [W, H] = src.size;
    if (img.w !== W || img.h !== H) {
      if (Math.abs(img.w / img.h - W / H) > 0.01) throw new Error(`source ${src.file} is ${img.w}x${img.h}; the spec's layout is ${W}x${H}`);
      notes.push(`source ${src.file} is ${img.w}x${img.h}: resized to the spec's ${W}x${H}`);
      const buf = new Float32Array(W * H * 4);
      const pre = new Float32Array(img.w * img.h * 4);
      for (let i = 0; i < pre.length; i += 4) {
        const a = img.data[i + 3] / 255;
        pre[i] = img.data[i] * a;
        pre[i + 1] = img.data[i + 1] * a;
        pre[i + 2] = img.data[i + 2] * a;
        pre[i + 3] = a;
      }
      resampleInto(pre, img.w, img.h, W / img.w, 0, 0, buf, W, H, "lanczos3", false, H / img.h);
      img = { w: W, h: H, data: toRGBA8(buf, W, H) };
    }
    if (src.grid) analyses[name] = analyzeSheet(src, img, notes);
    else {
      const bg = src.bg === "auto" ? borderColour(img) : src.bg;
      const { alpha, rgb } = keyImage(img, bg, src.key, []);
      analyses[name] = { src, img, alpha, rgb, keptAt: () => true, scale: 1, figures: new Map(), bg };
    }
  }
  return analyses;
}

// Build every output of a spec in memory: [{ out, img, frames }]. A region
// output draws into the existing file (or bases[file] when given)
async function buildOutputs(spec, analyses, notes, bases = null) {
  const built = [];
  for (const out of spec.outputs) {
    if (!sourcesOf(out, spec).some((n) => analyses[n])) {
      notes.push(`${out.file}: not written (no source images for it yet; optional)`);
      continue;
    }
    let base = null;
    if (out.region) {
      if (!(bases && bases[out.file]) && !fs.existsSync(out.path)) throw new Error(`${out.file}: a region output needs the existing file to write into`);
      base = bases && bases[out.file] ? bases[out.file] : await readImage(out.path);
      if (base.w !== out.size[0] || base.h !== out.size[1]) throw new Error(`${out.file} is ${base.w}x${base.h}, the spec says ${out.size.join("x")}`);
    }
    const b = out.type === "sheet" ? await buildSheet(out, spec.sources, analyses, base, notes) : out.type === "cells" ? buildCellsOutput(out, analyses, base) : buildImage(out, analyses);
    if (base) {
      // the rest of a shared sheet must not change, pixel for pixel
      const [rx, ry, rw, rh] = out.region;
      for (let y = 0; y < base.h; y++) {
        for (let x = 0; x < base.w; x++) {
          if (x >= rx && x < rx + rw && y >= ry && y < ry + rh) continue;
          const i = (y * base.w + x) * 4;
          if (b.img.data[i] !== base.data[i] || b.img.data[i + 1] !== base.data[i + 1] || b.img.data[i + 2] !== base.data[i + 2] || b.img.data[i + 3] !== base.data[i + 3]) throw new Error(`${out.file}: a pixel outside the region changed at ${x},${y}`);
        }
      }
    }
    built.push({ out, ...b });
  }
  return built;
}

async function runImport(spec, opts) {
  const notes = [];
  const needed = [...new Set(spec.outputs.flatMap((o) => sourcesOf(o, spec)))];
  const missing = needed.filter((n) => !fs.existsSync(spec.sources[n].path));
  if (missing.length === needed.length) return { ok: true, notes: ["no source images yet: nothing to import (see --check)"] };
  // a missing source stops the import, unless it is optional (or everything
  // that reads it is): then what depends on it is skipped
  const blocking = missing.filter((n) => !spec.sources[n].optional && !spec.outputs.every((o) => optionalUse(o, n, spec)));
  if (blocking.length) return { ok: false, error: `missing source images: ${blocking.map((n) => "source/" + spec.sources[n].file).join(", ")} (see --check)` };
  const analyses = await analyseSources(spec, needed.filter((n) => !missing.includes(n)), notes);
  const built = await buildOutputs(spec, analyses, notes);
  const written = [];
  for (const b of built) {
    const bytes = await encodeImage(b.img, b.out.ext, { png: b.out.png, quality: b.out.quality });
    const target = path.join(opts.out || ROOT, b.out.file);
    const before = fs.existsSync(target) ? fs.statSync(target).size : 0;
    // the owner's own file (keepOriginal): saved in original/ before the first
    // overwrite (with --out, under that root: a dry run touches nothing else)
    const keep = keptOriginal(spec, b.out, opts.out);
    if (keep && before && !fs.existsSync(keep)) {
      fs.mkdirSync(path.dirname(keep), { recursive: true });
      fs.copyFileSync(target, keep);
      notes.push(`kept the original ${b.out.file} as ${path.relative(ROOT, keep)}`);
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, bytes);
    written.push({ file: b.out.file, size: `${b.img.w}x${b.img.h}`, before, after: bytes.length });
  }
  if (opts.debug) await writeDebug(spec, analyses, built, opts.debug);
  const scales = Object.values(analyses).filter((a) => a.src.grid).map((a) => `${a.src.name} x${round3(a.scale)}`);
  return { ok: true, written, notes, scales, code: codeFields(spec, built) };
}

// Does output `out` read source `name` only where that's optional?
function optionalUse(out, name, spec) {
  if (!sourcesOf(out, spec).includes(name)) return true;
  if (out.optional) return true;
  if (out.type === "sheet") return sheetFrames(out, spec.sources).every((f) => f.from !== name || f.optional || f.alt);
  if (out.type === "cells") return out.cells.every((c) => c.from !== name || c.optional);
  return false;
}

// Where an output with "keepOriginal" keeps the file it replaces
const keptOriginal = (spec, out, root) => (out.keepOriginal ? path.join(root || spec.dir, "original", path.basename(out.file)) : null);

// ---------------------------------------------------------------- Check ----
function runCheck(spec) {
  const lines = [];
  for (const src of Object.values(spec.sources)) {
    const used = spec.outputs.some((o) => sourcesOf(o, spec).includes(src.name));
    let state = "missing";
    if (fs.existsSync(src.path)) {
      try {
        const [w, h] = imageSize(src.path);
        state = w === src.size[0] && h === src.size[1] ? "present" : Math.abs(w / h - src.size[0] / src.size[1]) <= 0.01 ? `present (${w}x${h}: will be resized)` : `WRONG SIZE ${w}x${h}`;
        if (state.startsWith("WRONG")) spec.errors.push(`source/${src.file} is ${w}x${h}; the layout is ${src.size.join("x")}`);
      } catch (err) {
        state = "unreadable";
        spec.errors.push(`source/${src.file}: ${err.message}`);
      }
    }
    const what = src.grid ? `${src.grid[0]}x${src.grid[1]} sheet, ${src.cells.length} cells` : "illustration";
    lines.push(`  source/${src.file.padEnd(26)} ${src.size.join("x").padEnd(10)} ${what.padEnd(24)} ${used ? "" : "(unused) "}${src.optional ? "(optional) " : ""}${state}`);
  }
  for (const out of spec.outputs) {
    let state = "new file";
    if (fs.existsSync(out.path)) {
      try {
        const [w, h] = imageSize(out.path);
        state = w === out.size[0] && h === out.size[1] ? "exists" : `exists as ${w}x${h}`;
        if (w !== out.size[0] || h !== out.size[1]) (out.region ? spec.errors : spec.warnings).push(`${out.file} is ${w}x${h}; the spec says ${out.size.join("x")}`);
      } catch (err) {
        state = "unreadable";
      }
    } else if (out.region) spec.errors.push(`${out.file}: a region output needs the existing file`);
    const what = out.type === "sheet" ? `${sheetFrames(out, spec.sources).length} frames of ${out.frame.join("x")}, drawn at ${out.drawScale || 1}x` : out.type === "cells" ? `${out.cells.length} cells of ${out.cell.join("x")}` : `${out.fit || "cover"} from ${out.from}`;
    lines.push(`  -> ${out.file.padEnd(34)} ${out.size.join("x").padEnd(10)} ${(what + (out.region ? `, region ${out.region.join(",")}` : "")).padEnd(40)} ${state}`);
    const keep = keptOriginal(spec, out);
    if (keep) lines.push(`     keepOriginal: ${path.relative(ROOT, keep)} ${fs.existsSync(keep) ? "(kept)" : "(kept on the first import)"}`);
  }
  for (const field of Object.keys(spec.code)) lines.push(`  code: ${field}`);
  return { ok: !spec.errors.length, lines };
}

// ------------------------------------------------------------ Templates ----
// Layout guides, one per source, the source's exact size: the flat
// background to paint on, the cells and their poses, the ground line, how
// tall the character stands, which way it faces, and what each output takes
// from an illustration. Drawn by the browser (text), saved as small PNGs.
// Guide colours that show on the key: a colour too close to the background
// in lightness and hue (red on magenta, cyan on teal) gives way to the next
function hsl([r, g, b]) {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const mx = Math.max(R, G, B);
  const mn = Math.min(R, G, B);
  const l = (mx + mn) / 2;
  const d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === R ? ((G - B) / d + 6) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h * 60, s, l];
}
function showsOn(rgb, bg) {
  const [h1, s1, l1] = hsl(rgb);
  const [h2, s2, l2] = hsl(bg);
  const dh = Math.min(Math.abs(h1 - h2), 360 - Math.abs(h1 - h2));
  return Math.abs(l1 - l2) > 0.3 || (s1 > 0.4 && s2 > 0.35 && dh >= 75) || (s2 <= 0.35 && s1 > 0.5 && Math.abs(l1 - l2) > 0.12);
}
function guideColour(prefs, bg, alpha) {
  const pick = prefs.find((c) => showsOn(c, bg)) || [255, 255, 255];
  return `rgba(${pick.join(",")},${alpha})`;
}

// The scale a template is drawn for: source px per game px (null: "fit")
function templateScale(src) {
  const S = src.scale;
  if (!S || S === "fit") return null;
  if (isNum(S.sourcePx)) return S.sourcePx;
  if (isNum(S.factor)) return 1 / S.factor;
  if (isPair(S.span) && isNum(S.height)) return (S.span[1] - S.span[0]) / S.height;
  if (isNum(S.height)) {
    const ref = S.ref && cellOf(src, S.ref[0], S.ref[1]);
    const h = ref ? ref.rect[3] - ref.rect[1] : src.size[1] / (src.grid ? src.grid[1] : 1);
    return (h * src.guide.height) / S.height;
  }
  return null;
}

function templateList(spec, src) {
  const ops = [];
  const [W, H] = src.size;
  const bg = Array.isArray(src.bg) ? src.bg : hex(spec.spec.background) || [62, 77, 93];
  const bgHex = "#" + bg.map((v) => v.toString(16).padStart(2, "0")).join("");
  const ink = "rgba(255,255,255,0.9)";
  const dim = "rgba(255,255,255,0.45)";
  const RED = [255, 36, 87];
  const CYAN = [25, 245, 255];
  const YELLOW = [255, 225, 77];
  const WHITE = [255, 255, 255];
  const ORANGE = [255, 150, 40];
  const VIOLET = [190, 120, 255];
  const line = guideColour([CYAN, WHITE, YELLOW], bg, 0.95); // ground lines, feet
  const bar = guideColour([RED, YELLOW, WHITE], bg, 0.95); // the height bar
  const tag = guideColour([YELLOW, WHITE, CYAN], bg, 0.95); // mode tags
  const box = guideColour([WHITE, YELLOW, CYAN], bg, 0.75); // output frame boxes
  const pin = guideColour([ORANGE, VIOLET, WHITE, YELLOW], bg, 0.95); // anchors
  ops.push({ op: "fill", rect: [0, 0, W, H], color: bgHex });
  // labels never print on top of each other: each moves down past the ones placed
  const placed = [];
  const label = (x, y, text, size, color, maxW, opts = {}) => {
    const w = Math.min(maxW || W, text.length * size * 0.6);
    let yy = y;
    for (let i = 0; i < 8; i++) {
      const hit = placed.find((p) => x < p[0] + p[2] && x + w > p[0] && yy < p[1] + p[3] && yy + size + 2 > p[1]);
      if (!hit) break;
      yy = hit[1] + hit[3] + 1;
    }
    placed.push([x, yy, w, size + 2]);
    ops.push({ op: "text", at: [x, yy], text, color, size, max: maxW, ...opts });
  };
  const cross = (x, y, r, color, name, size) => {
    ops.push({ op: "line", from: [x - r, y], to: [x + r, y], color, width: 2 });
    ops.push({ op: "line", from: [x, y - r], to: [x, y + r], color, width: 2 });
    if (name) label(x + r * 0.5 + 3, y - size - 3, name, size, color, 220);
  };
  const legend = (lines, size, top) => {
    const lh = size + 4;
    const y0 = top ? 0 : H - lines.length * lh - 4;
    ops.push({ op: "band", rect: [0, y0, W, lines.length * lh + 4], color: "rgba(0,0,0,0.6)" });
    lines.forEach((t, i) => ops.push({ op: "text", at: [6, y0 + 3 + i * lh], text: t, color: ink, size, max: W - 12, shadow: false }));
    return lines.length * lh + 4;
  };
  if (src.grid) {
    // one text size for the sheet, from its nominal cell
    const f = Math.max(9, Math.min(15, Math.round(Math.min(W / src.grid[0], H / src.grid[1]) / 13)));
    const sp = templateScale(src);
    // every output frame cut from each cell: its box at the source's scale
    const framesOf = new Map();
    for (const out of spec.outputs.filter((o) => o.type === "sheet" && isPair(o.frame))) {
      // (a row's "else" cells too: they still feed the sheet until the new art comes)
      for (const fr of sheetFrames(out, spec.sources).flatMap((x) => [x, x.alt]).filter((x) => x && x.from === src.name)) {
        const key = `${fr.cell[0]},${fr.cell[1]}`;
        const list = framesOf.get(key) || [];
        const id = `${out.file} ${out.frame} ${out.baseline}`;
        if (!list.some((x) => x.id === id)) list.push({ id, file: path.basename(out.file), frame: out.frame, baseline: isNum(out.baseline) ? out.baseline : out.frame[1] - 5 });
        framesOf.set(key, list);
      }
    }
    const modes = new Set();
    let lowest = 0;
    for (const cell of src.cells) {
      const [x0, y0, x1, y1] = cell.rect;
      const cw = x1 - x0;
      const chh = y1 - y0;
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const ground = guideLine(src, cell);
      const top = ground - chh * src.guide.height;
      const tx = x0 + 14; // (text clear of the height bar)
      ops.push({ op: "stroke", rect: [x0 + 0.5, y0 + 0.5, cw - 1, chh - 1], color: dim, width: 1 });
      label(tx, y0 + 3, `${cell.r},${cell.c}  ${cell.label || ""}`, f, ink, cw - 18);
      if (cell.empty) {
        ops.push({ op: "text", at: [cx, cy], text: "(unused)", color: dim, size: f, align: "center" });
        continue;
      }
      const mode = cell.mode;
      modes.add(mode);
      const tags = [
        { air: "AIR: draw it lifted", fx: "FX: effects allowed", fit: "FILLS THE CELL", centred: "CENTRED: on the cross", cut: "CUT: the frame ends at the line", panel: "PANEL: the whole picture" }[mode],
        cell.strip ? "no painted arrows / flashes" : "",
      ].filter(Boolean);
      tags.forEach((t) => label(tx, y0 + 6 + f, t, Math.max(9, f - 2), tag, cw - 18));
      const standing = mode === "ground" || mode === "air" || mode === "fx" || mode === "cut";
      if (standing) {
        lowest = Math.max(lowest, ground);
        // the ground line (dashed for poses off the ground; solid and labelled
        // where the frame cuts the figure) and where the feet go
        ops.push({ op: "line", from: [x0 + 2, ground], to: [x1 - 2, ground], color: line, width: mode === "cut" ? 3 : 2, dash: mode === "ground" || mode === "cut" ? null : [6, 5] });
        if (mode !== "cut") ops.push({ op: "line", from: [cx, ground - 8], to: [cx, ground + 8], color: line, width: 2 });
        ops.push({ op: "line", from: [cx, top], to: [cx, ground], color: "rgba(255,255,255,0.18)", width: 1, dash: [3, 4] });
        // the height guide: soles (or the cut) to the crown of the head
        const hx = x0 + 6;
        ops.push({ op: "line", from: [hx, top], to: [hx, ground], color: bar, width: 3 });
        ops.push({ op: "line", from: [hx - 4, top], to: [hx + 6, top], color: bar, width: 3 });
      } else if (mode === "centred") {
        // a flyer: centred on the cross, the dashed guides through it
        lowest = Math.max(lowest, ground);
        ops.push({ op: "line", from: [x0 + 2, ground], to: [x1 - 2, ground], color: line, width: 1, dash: [6, 5] });
        ops.push({ op: "line", from: [cx, y0 + 2], to: [cx, y1 - 2], color: line, width: 1, dash: [6, 5] });
        cross(cx, ground, 14, line);
      }
      // the output frames: the import cuts each pose at its box
      if (sp && mode !== "fit") {
        (framesOf.get(cell.key) || []).forEach((fr, i) => {
          const [fw, fh] = fr.frame;
          const ay = mode === "panel" ? cy : ground;
          const by = mode === "panel" ? fh / 2 : fr.baseline;
          const r = [cx - (fw / 2) * sp, ay - by * sp, fw * sp, fh * sp];
          ops.push({ op: "stroke", rect: r, color: box, width: 1, dash: i ? [2, 4] : [8, 5] });
          label(r[0] + 3, Math.max(y0 + 4, r[1] + 3), `${fr.file} ${fw}x${fh}`, Math.max(9, f - 3), box, Math.max(60, r[2] - 6));
        });
      }
      // named points the code reads (muzzles, eyes, lips...)
      for (const [name, a] of Object.entries(cell.anchors)) {
        if (a.length === 4) {
          ops.push({ op: "stroke", rect: [a[0], a[1], a[2] - a[0], a[3] - a[1]], color: pin, width: 2, dash: [5, 4] });
          label(a[0] + 3, a[1] + 3, name, Math.max(9, f - 3), pin, 200);
        } else cross(a[0], a[1], 9, pin, name, Math.max(9, f - 3));
      }
      // which way the pose faces ("front": no arrow)
      if (src.facing !== "front" && mode !== "panel" && mode !== "fit") {
        const dir = src.facing === "left" ? -1 : 1;
        const ay = y0 + chh * (mode === "centred" ? 0.22 : 0.5); // (off a flyer's centre line)
        const ax = x1 - Math.max(14, cw * 0.12);
        ops.push({ op: "arrow", from: [ax - dir * 10, ay], to: [ax + dir * 10, ay], color: "rgba(255,255,255,0.6)", width: 2 });
      }
    }
    // the legend: what this sheet's marks mean
    const nominal = H / src.grid[1];
    const px = Math.round(nominal * src.guide.height);
    const S = src.scale || {};
    const factor = isNum(S.factor) ? S.factor : isNum(S.sourcePx) ? 1 / S.sourcePx : null;
    const game = isNum(S.height) ? ` = ${S.height} px in game` : factor ? ` = ${Math.round(px * factor)} px in game` : "";
    const parts = [`BG ${bgHex}, flat`];
    if (src.facing === "front") parts.push("faces us");
    else if ([...modes].some((m) => m !== "panel" && m !== "fit")) parts.push(`faces ${src.facing}`);
    if (modes.has("ground") || modes.has("air") || modes.has("fx")) parts.push("feet on the line (dashed: lifted)");
    if (modes.has("cut")) parts.push("the frame cuts the figure at the solid line");
    if (modes.has("centred")) parts.push("centred on the cross");
    if (modes.has("ground") || modes.has("air") || modes.has("fx") || modes.has("cut")) parts.push(`crown at the bar: ${px} px${game}`);
    if (modes.has("panel")) parts.push("one whole picture per panel");
    if (sp && framesOf.size) parts.push("dashed box: the frame, nothing outside it shows");
    parts.push("one size", "stay inside the cell");
    const lines = [];
    for (const p of parts) {
      const cur = lines[lines.length - 1];
      if (cur !== undefined && (cur + " · " + p).length <= 120) lines[lines.length - 1] = cur + " · " + p;
      else lines.push(p);
    }
    const room = H - lowest - 4;
    const need = (size) => lines.length * (size + 4) + 4;
    if (room >= need(9)) legend(lines, Math.max(9, Math.min(13, Math.floor((room - 4) / lines.length) - 4)), false);
    else {
      // no room under the last ground line: on top, the first row's labels below it
      const firstRow = Math.min(...src.cells.map((c) => c.rect[1]));
      const shift = need(11);
      for (const o of ops) if (o.op === "text" && o.at[1] < firstRow + 60 + shift) o.at = [o.at[0], o.at[1] + shift];
      legend(lines, 11, true);
    }
  } else {
    // an illustration: where each output's crop falls, its named points
    const f = Math.max(11, Math.round(Math.min(W, H) / 60));
    const marks = [];
    for (const out of spec.outputs) {
      if (out.type === "image" && out.from === src.name) {
        const t = imageTransform(out, src);
        marks.push({ rect: [-t.tx / t.sx, -t.ty / t.sy, out.size[0] / t.sx, out.size[1] / t.sy], text: `${path.basename(out.file)} ${out.size.join("x")}: what's in this box shows`, color: line, at: "top" });
      }
      if (out.type === "cells") {
        for (const c of out.cells.filter((x) => x.from === src.name)) {
          const side = c.crop ? c.crop[2] * W : c.rect[2] - c.rect[0];
          const x0 = c.crop ? Math.max(0, Math.min(W - side, c.crop[0] * W - side / 2)) : c.rect[0];
          const y0 = c.crop ? Math.max(0, Math.min(H - side, c.crop[1] * H - side / 2)) : c.rect[1];
          const h = c.crop ? side : c.rect[3] - c.rect[1];
          marks.push({ rect: [x0, y0, side, h], text: `${path.basename(out.file)} ${c.label || "cell " + c.at}: this box`, color: tag, at: "top" });
        }
      }
    }
    for (const [name, a] of Object.entries(src.anchors)) if (a.length === 4) marks.push({ rect: [a[0], a[1], a[2] - a[0], a[3] - a[1]], text: `${name}: keep it here`, color: bar, at: "bottom" });
    marks.forEach((m) => {
      ops.push({ op: "stroke", rect: m.rect, color: m.color, width: 3, dash: [10, 6] });
      const y = m.at === "bottom" ? m.rect[1] + m.rect[3] - f - 6 : m.rect[1] + 6;
      label(m.rect[0] + 6, y, m.text, f, m.color, Math.max(80, m.rect[2] - 12));
    });
    for (const [name, a] of Object.entries(src.anchors)) if (a.length === 2) cross(a[0], a[1], 12, pin, name, f);
    legend([`${src.label}: ${W}x${H} · ${src.bg ? `background ${bgHex}, one flat colour` : "a full painting with its own background (opaque)"}${src.facing === "front" ? " · facing us" : ` · facing ${src.facing}`}`], f, false);
  }
  return ops;
}

async function drawOps(W, H, ops) {
  const page = await browserPage();
  const b64 = await page.evaluate(
    ({ W, H, ops, toB64 }) => {
      const c = new OffscreenCanvas(W, H);
      const g = c.getContext("2d");
      g.textBaseline = "top";
      for (const o of ops) {
        g.setLineDash(o.dash || []);
        if (o.op === "fill" || o.op === "band") {
          g.fillStyle = o.color;
          g.fillRect(...o.rect);
        } else if (o.op === "stroke") {
          g.strokeStyle = o.color;
          g.lineWidth = o.width;
          g.strokeRect(...o.rect);
        } else if (o.op === "line" || o.op === "arrow") {
          // (a dark underlay first, so a guide shows on any key colour)
          for (const [color, width] of [["rgba(0,0,0,0.55)", o.width + 2], [o.color, o.width]]) {
            g.strokeStyle = color;
            g.lineWidth = width;
            g.beginPath();
            g.moveTo(...o.from);
            g.lineTo(...o.to);
            if (o.op === "arrow") {
              const a = Math.atan2(o.to[1] - o.from[1], o.to[0] - o.from[0]);
              for (const s of [-1, 1]) {
                g.moveTo(...o.to);
                g.lineTo(o.to[0] - Math.cos(a + s * 0.5) * 8, o.to[1] - Math.sin(a + s * 0.5) * 8);
              }
            }
            g.stroke();
          }
        } else if (o.op === "text") {
          g.font = `bold ${o.size}px sans-serif`;
          g.textAlign = o.align || "left";
          if (o.shadow !== false) {
            g.fillStyle = "rgba(0,0,0,0.75)";
            g.fillText(o.text, o.at[0] + 1, o.at[1] + 1, o.max);
          }
          g.fillStyle = o.color;
          g.fillText(o.text, o.at[0], o.at[1], o.max);
        }
      }
      return eval(toB64)(g.getImageData(0, 0, W, H).data);
    },
    { W, H, ops, toB64: RGBA_TO_B64 }
  );
  return { w: W, h: H, data: new Uint8Array(Buffer.from(b64, "base64")) };
}

async function runTemplates(spec) {
  const written = [];
  for (const src of Object.values(spec.sources)) {
    const img = await drawOps(src.size[0], src.size[1], templateList(spec, src));
    const file = path.join(spec.dir, "templates", src.file.replace(/\.[a-z]+$/i, "") + ".png");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const bytes = encodePNG(img, { colors: 48 });
    fs.writeFileSync(file, bytes);
    written.push({ file: path.relative(ROOT, file), size: `${img.w}x${img.h}`, after: bytes.length });
  }
  return { ok: true, written };
}

// ------------------------------------------------------------ Roundtrip ----
// Validate a spec before its real art exists: paint today's output frames
// back into the spec's source layout (scaled up to the template's size, on
// the flat background, where the template says), import those fake sources
// into a temp folder and compare with today's outputs. A wrong cell, row,
// mirror, baseline or crop shows up as a frame that doesn't come back.
async function runRoundtrip(spec, opts) {
  const notes = [];
  const planned = []; // what waits for its new art: "img/x.png" or "img/x.png rows 10-14"
  const current = {};
  const outputs = []; // as compared: a planned layout's sheet cut to the rows today's file has
  for (const out of spec.outputs) {
    if (!fs.existsSync(out.path)) {
      notes.push(`${out.file} doesn't exist yet: not compared`);
      continue;
    }
    let cur = await readImage(out.path);
    let use = out;
    const [W, H] = out.size;
    if (cur.w !== W || cur.h !== H) {
      const uniform = Math.abs(W / cur.w - H / cur.h) <= 0.01;
      // (a region is drawn into today's file, which must be the spec's size)
      if (out.region) return { ok: false, error: `${out.file} is ${cur.w}x${cur.h}, the spec says ${W}x${H}: a region output writes into today's file` };
      const today = out.today ? todayFrames(cur, out, spec.sources) : null;
      if (today && today.error) return { ok: false, error: today.error };
      const padded = today || uniform ? null : padFrames(cur, out);
      if (today) {
        // a new layout that keeps today's rows (Tetsu's 80x120 frames, 10
        // rows -> 112x144, 15 rows): the rows today's file has
        notes.push(today.note);
        if (today.planned) planned.push(today.planned);
        cur = today.img;
        use = today.out;
      } else if (padded) {
        // frames that grew sideways: today's scaled to the new height, centred
        notes.push(`${out.file} is ${cur.w}x${cur.h} today: its frames scaled x${round3(padded.k)} and padded to ${out.frame.join("x")}`);
        cur = padded.img;
      } else if (uniform) {
        // a sheet redrawn bigger (1 art px = 1 game px): compare at the new size
        notes.push(`${out.file} is ${cur.w}x${cur.h} today: compared at the spec's ${W}x${H} (x${round3(W / cur.w)})`);
        const buf = new Float32Array(W * H * 4);
        resampleInto(premul(cur), cur.w, cur.h, W / cur.w, 0, 0, buf, W, H, upKernel(W / cur.w), false, H / cur.h);
        cur = { w: W, h: H, data: toRGBA8(buf, W, H) };
      } else {
        // a planned layout no rule maps today's file onto: wait for the art
        notes.push(`${out.file} is ${cur.w}x${cur.h} today, the spec plans ${W}x${H}: a planned layout, not comparable until the new art lands (an output's "today" gives today's frames, to compare the rows both have)`);
        planned.push(out.file);
        continue;
      }
    }
    current[out.file] = cur;
    outputs.push(use);
  }
  if (!outputs.length) return { ok: true, results: [], notes: [...notes, "no outputs to compare yet"], planned };
  const tmp = fs.mkdtempSync(path.join(opts.tmp || os.tmpdir(), "art-roundtrip-"));
  // the sheets' sources are painted once, from every sheet that reads them (a
  // cell holds one pose, whatever reads it); an illustration is painted for
  // one output at a time (one painting's outputs may be different drawings
  // today: the app icons, THE LEGEND's head strip and bust)
  const scaleFor = {};
  const sheetFakes = paintFakes(spec, outputs.filter((o) => o.type === "sheet"), current, (src) => !!src.grid, tmp, "", scaleFor);
  const groups = [outputs.filter((o) => o.type === "sheet"), ...outputs.filter((o) => o.type !== "sheet").map((o) => [o])].filter((g) => g.length);
  const byFile = new Map();
  let ok = true;
  for (const group of groups) {
    const fakes = { ...sheetFakes };
    if (group[0].type !== "sheet") Object.assign(fakes, paintFakes(spec, group, current, (src) => !src.grid, tmp, "-" + path.basename(group[0].file).replace(/\.\w+$/, ""), scaleFor));
    const names = [...new Set(group.flatMap((o) => sourcesOf(o, spec)))].filter((n) => fakes[n]);
    const fakeSpec = { ...spec, sources: fakeSources(spec, scaleFor), outputs: group };
    const analyses = await analyseSources(fakeSpec, names, notes, fakes);
    for (const b of await buildOutputs(fakeSpec, analyses, notes, current)) {
      // (an opaque painting's outputs come back opaque: only what today's shows is compared)
      const opaque = b.out.type !== "sheet" && sourcesOf(b.out, spec).every((n) => !spec.sources[n].bg);
      const r = compareOutput(b, current[b.out.file], opts, opaque);
      ok = ok && r.ok;
      byFile.set(b.out.file, r.lines);
    }
  }
  const results = outputs.flatMap((o) => byFile.get(o.file) || []);
  if (!opts.keep) fs.rmSync(tmp, { recursive: true, force: true });
  const scales = Object.entries(scaleFor).map(([n, s]) => `${n} x${round3(s)} (painted at x${round3(1 / s)})`);
  return { ok, results, notes, scales, planned, tmp: opts.keep ? tmp : null };
}

// Paint the fake sources (those `which` picks) from what `outputs` take from
// them: a sheet source gets every cell's first frame (an unmirrored one if
// there is one), at one scale; an illustration gets each output's picture
// mapped back where its crop or fit took it from. The fakes are crisp: what
// is solid is opaque in its own colour, the rest is the flat background (a
// glow or soft edge over a key colour comes back as an opaque fringe of the
// mix, which art painted on the key doesn't have). Returns { name: file }.
function paintFakes(spec, outputs, current, which, dir, suffix, scaleFor) {
  const fakes = {};
  for (const src of Object.values(spec.sources)) {
    if (!which(src)) continue;
    const used = outputs.filter((o) => sourcesOf(o, spec).includes(src.name));
    if (!used.length) continue;
    const [W, H] = src.size;
    const canvas = new Float32Array(W * H * 4);
    if (src.grid) {
      const plans = [];
      const seen = new Set();
      for (const out of used.filter((o) => o.type === "sheet")) {
        const frames = sheetFrames(out, spec.sources).filter((f) => f.from === src.name).sort((a, b) => a.mirror - b.mirror);
        for (const f of frames) {
          const key = `${f.cell[0]},${f.cell[1]}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const plan = framePlan(src, cellOf(src, f.cell[0], f.cell[1]), current[out.file], out, f);
          if (plan) plans.push(plan);
        }
      }
      // one scale for the source: the biggest that keeps every frame's
      // drawing inside its cell around its anchor
      let k = Infinity;
      for (const p of plans) {
        const [x0, y0, x1, y1] = p.cell.rect;
        const [l, t, r, b] = p.content;
        const gx = (x0 + x1) / 2;
        const gy = p.groundY;
        k = Math.min(k, (gx - x0) / Math.max(1, p.ax - l), (x1 - gx) / Math.max(1, r - p.ax), (gy - y0) / Math.max(1, p.ay - t), b > p.ay ? (y1 - gy) / (b - p.ay) : Infinity);
      }
      k = Number.isFinite(k) ? k * 0.97 : 1;
      scaleFor[src.name] = 1 / k;
      for (const p of plans) {
        const cx = (p.cell.rect[0] + p.cell.rect[2]) / 2;
        resampleInto(premul(p.frame), p.frame.w, p.frame.h, k, cx - p.ax * k, p.groundY - p.ay * k, canvas, W, H, "mitchell", false, undefined, true);
      }
    } else {
      for (const out of used) {
        const cur = current[out.file];
        if (out.type === "cells") {
          for (const c of out.cells.filter((x) => x.from === src.name)) {
            const side = c.crop ? c.crop[2] * W : c.rect[2] - c.rect[0];
            const x0 = c.crop ? Math.max(0, Math.min(W - side, c.crop[0] * W - side / 2)) : c.rect[0];
            const y0 = c.crop ? Math.max(0, Math.min(H - side, c.crop[1] * H - side / 2)) : c.rect[1];
            const k = side / out.cell[0];
            const sub = crop(cur, c.at[0] * out.cell[0], c.at[1] * out.cell[1], out.cell[0], out.cell[1]);
            resampleInto(premul(sub), sub.w, sub.h, k, x0, y0, canvas, W, H, "mitchell", false, undefined, true);
          }
        } else if (out.type === "image") {
          const t = imageTransform(out, src);
          resampleInto(premul(cur), cur.w, cur.h, 1 / t.sx, -t.tx / t.sx, -t.ty / t.sy, canvas, W, H, "mitchell", false, 1 / t.sy, true);
        }
      }
    }
    // crisp, on the flat background (an illustration without one: dark grey;
    // a sheet without one, "background": "none", stays clear: its own alpha
    // is what the import keys)
    const clear = !!src.grid && !src.bg;
    const bg = Array.isArray(src.bg) ? src.bg : src.bg === "auto" ? hex(spec.spec.background) || [62, 77, 93] : [40, 40, 48];
    const img = { w: W, h: H, data: new Uint8Array(W * H * 4) };
    for (let p = 0; p < W * H; p++) {
      const a = canvas[p * 4 + 3];
      const solid = a >= 0.5;
      for (let c = 0; c < 3; c++) img.data[p * 4 + c] = solid ? Math.round(Math.min(255, canvas[p * 4 + c] / a)) : clear ? 0 : bg[c];
      img.data[p * 4 + 3] = solid || !clear ? 255 : 0;
    }
    const file = path.join(dir, src.name + suffix + ".png");
    fs.writeFileSync(file, encodePNG(img));
    fakes[src.name] = file;
  }
  return fakes;
}

// The sources as the fakes are imported: at the scale they were painted at,
// each pose placed where the fake put it (a grounded pose by its cell's
// centre, under which its frame's centre went; a fitted one as a panel, at
// that scale). What the spec measures on the real art isn't used: its scale
// rule ("top", "span"), anchorX "feet" / "body" (where the feet and hips
// are), "fit" (the pose's box), erase shapes and region polygons.
function fakeSources(spec, scaleFor) {
  const sources = {};
  for (const [name, src] of Object.entries(spec.sources)) {
    if (!scaleFor[name]) sources[name] = src;
    else sources[name] = { ...src, scale: { factor: scaleFor[name] }, cells: src.cells.map((c) => ({ ...c, erase: [], region: null, anchorX: "cell", mode: c.mode === "fit" ? "panel" : c.mode })) };
  }
  return sources;
}

// Compare one rebuilt output with today's: a sheet row by row (the overlap of
// the solid parts at the best alignment within 6 px, that offset, the colour
// difference there), anything else as one picture (the colour difference of
// the solid parts; `opaque`: of the parts today's file shows). Returns
// { ok, lines }.
function compareOutput(b, cur, opts, opaque) {
  const lines = [];
  let ok = true;
  if (b.out.type === "sheet") {
    const [fw, fh] = b.out.frame;
    const rows = new Map();
    for (const f of b.frames) {
      const A = crop(cur, f.col * fw, f.row * fh, fw, fh);
      const B = crop(b.img, f.col * fw, f.row * fh, fw, fh);
      const m = compareFrames(A, B, 6);
      const r = rows.get(f.row) || { row: f.row, n: 0, iou: 1, diff: 0, shift: 0, worst: 0 };
      r.n++;
      if (m.iou < r.iou) r.worst = f.col;
      r.iou = Math.min(r.iou, m.iou);
      r.diff = Math.max(r.diff, m.diff);
      r.shift = Math.max(r.shift, m.shift);
      rows.set(f.row, r);
      if (opts.verbose) lines.push(`     row ${f.row} col ${f.col} (${f.from} ${f.cell}, ${f.fig.cell.mode}): overlap ${Math.round(m.iou * 100)}%, moved ${m.dx},${m.dy}, colour diff ${round1(m.diff)}`);
    }
    for (const r of rows.values()) {
      const pass = r.iou >= 0.85 && r.shift <= 5;
      ok = ok && pass;
      lines.push(`${pass ? "ok  " : "FAIL"} ${b.out.file} row ${r.row}: ${r.n} frames, worst overlap ${Math.round(r.iou * 100)}% (col ${r.worst}), moved up to ${round1(r.shift)}px, colour diff ${round1(r.diff)}`);
    }
  } else {
    const m = compareFrames(cur, b.img, 0, opaque);
    const pass = m.diff <= 14;
    ok = ok && pass;
    lines.push(`${pass ? "ok  " : "FAIL"} ${b.out.file}: colour diff ${round1(m.diff)}`);
  }
  return { ok, lines };
}

// A sheet whose new layout isn't in img/ yet and whose output says what
// today's file is ("today": { "frame": [w, h], "baseline", "drawScale" }):
// the same rows and columns, as far as today's file goes. Today's frames are
// laid out on the spec's grid, each with its baseline on the spec's and its
// centre on the frame's (scaled by today's drawScale over the spec's), and
// the output is cut to the frames today's file has; the rest is planned.
// Returns { img, out, note, planned } or { error }.
function todayFrames(cur, out, sources) {
  const t = out.today;
  if (out.type !== "sheet" || !t || !isPair(t.frame)) return { error: `${out.file}: "today" is { "frame": [w, h] } (optional "baseline", "drawScale"): today's frames, for a sheet` };
  const [fw0, fh0] = t.frame;
  if (cur.w % fw0 || cur.h % fh0) return { error: `${out.file} is ${cur.w}x${cur.h}: not a whole number of today's ${fw0}x${fh0} frames ("today")` };
  const [W, H] = out.size;
  const [fw, fh] = out.frame;
  const cols = Math.min(cur.w / fw0, Math.floor(W / fw));
  const rows = Math.min(cur.h / fh0, Math.floor(H / fh));
  const base0 = isNum(t.baseline) ? t.baseline : fh0 - 5;
  const k = (isNum(t.drawScale) ? t.drawScale : 1) / (isNum(out.drawScale) ? out.drawScale : 1);
  const data = new Uint8Array(W * H * 4);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const sub = crop(cur, c * fw0, r * fh0, fw0, fh0);
      let px = null;
      if (k === 1) {
        // the same drawing size: today's pixels as they are
        const tx = Math.round((fw - fw0) / 2);
        const ty = Math.round(out.baseline - base0);
        px = new Uint8Array(fw * fh * 4);
        for (let y = Math.max(0, -ty); y < fh0 && y + ty < fh; y++) {
          const x0 = Math.max(0, -tx);
          const x1 = Math.min(fw0, fw - tx);
          if (x1 > x0) px.set(sub.data.subarray((y * fw0 + x0) * 4, (y * fw0 + x1) * 4), ((y + ty) * fw + x0 + tx) * 4);
        }
      } else {
        const frame = new Float32Array(fw * fh * 4);
        resampleInto(premul(sub), fw0, fh0, k, (fw - fw0 * k) / 2, out.baseline - base0 * k, frame, fw, fh, upKernel(k), false);
        px = toRGBA8(frame, fw, fh);
      }
      for (let y = 0; y < fh; y++) data.set(px.subarray(y * fw * 4, (y + 1) * fw * 4), ((r * fh + y) * W + c * fw) * 4);
    }
  }
  // the output cut to today's rows and columns; what's beyond is planned
  const kept = [];
  const later = [];
  for (const row of out.rows || []) {
    const frames = [];
    for (const f of sheetFrames({ rows: [row] }, sources)) {
      if (f.row < rows && f.col < cols) frames[f.col] = { from: f.from, cell: f.cell, mirror: f.mirror, optional: f.optional };
      else later.push(f);
    }
    if (frames.length) kept.push({ row: row.row, label: row.label, frames: Array.from(frames, (f) => f || null) });
  }
  const laterRows = [...new Set(later.map((f) => f.row))].sort((a, b) => a - b);
  const keptRows = kept.map((r) => r.row).sort((a, b) => a - b);
  const what = `${out.file} is ${cur.w}x${cur.h} today ("today": ${fw0}x${fh0} frames${k !== 1 ? `, drawn at x${round3(k)} the spec's` : ""})`;
  const plannedText = laterRows.length ? `rows ${spans(laterRows)} (${[...new Set(later.map((f) => f.from))].join(", ")})` : "";
  const note = `${what}: ${keptRows.length ? `rows ${spans(keptRows)} compared, today's frames on the spec's ${fw}x${fh} baseline, centred` : "no rows to compare"}${plannedText ? `; ${plannedText} planned: not compared until the new art lands` : ""}`;
  return { img: { w: W, h: H, data }, out: { ...out, rows: kept }, note, planned: plannedText ? `${out.file} ${plannedText}` : null };
}

// [0, 1, 2, 5, 7, 8] -> "0-2, 5, 7-8"
function spans(list) {
  const parts = [];
  for (let i = 0; i < list.length; i++) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
    parts.push(j > i ? `${list[i]}-${list[j]}` : `${list[i]}`);
    i = j;
  }
  return parts.join(", ");
}

// The kernel that scales today's file to the spec's size for the comparison:
// up, the box (nearest: pixel art as the game draws it, crisp, which a
// smooth kernel would blur into colours the rebuilt frames don't have); down,
// Mitchell
const upKernel = (k) => (k > 1 ? "box" : "mitchell");

// Today's sheet laid out on the spec's grid when its frames grew wider than
// a uniform resize (the same rows and columns, scaled to the new frame height,
// centred in the new width), or null
function padFrames(cur, out) {
  if (out.type !== "sheet" || !isPair(out.frame)) return null;
  const [W, H] = out.size;
  const [fw, fh] = out.frame;
  const cols = Math.round(W / fw);
  const rows = Math.round(H / fh);
  if (cur.w % cols || cur.h % rows) return null;
  const fw0 = cur.w / cols;
  const fh0 = cur.h / rows;
  const k = fh / fh0;
  if (fw0 * k > fw + 0.5) return null;
  const buf = new Float32Array(W * H * 4);
  const frame = new Float32Array(fw * fh * 4);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      frame.fill(0);
      const sub = crop(cur, c * fw0, r * fh0, fw0, fh0);
      resampleInto(premul(sub), fw0, fh0, k, (fw - fw0 * k) / 2, 0, frame, fw, fh, upKernel(k), false);
      for (let y = 0; y < fh; y++) buf.set(frame.subarray(y * fw * 4, (y + 1) * fw * 4), ((r * fh + y) * W + c * fw) * 4);
    }
  }
  return { img: { w: W, h: H, data: toRGBA8(buf, W, H) }, k };
}

function crop(img, x0, y0, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y0 + y) * img.w + x0) * 4, ((y0 + y) * img.w + x0 + w) * 4), y * w * 4);
  return { w, h, data };
}
function premul(img) {
  const buf = new Float32Array(img.w * img.h * 4);
  for (let i = 0; i < buf.length; i += 4) {
    const a = img.data[i + 3] / 255;
    buf[i] = img.data[i] * a;
    buf[i + 1] = img.data[i + 1] * a;
    buf[i + 2] = img.data[i + 2] * a;
    buf[i + 3] = a;
  }
  return buf;
}

// The feet of a drawn frame: the middle of its lowest solid rows
function frameFeet(img) {
  let bottom = -1;
  for (let y = img.h - 1; y >= 0 && bottom < 0; y--) for (let x = 0; x < img.w; x++) if (img.data[(y * img.w + x) * 4 + 3] >= 128) bottom = y;
  if (bottom < 0) return null;
  let sx = 0;
  let n = 0;
  for (let y = Math.max(0, bottom - 2); y <= bottom; y++) {
    for (let x = 0; x < img.w; x++) {
      if (img.data[(y * img.w + x) * 4 + 3] >= 128) {
        sx += x + 0.5;
        n++;
      }
    }
  }
  return [sx / n, bottom + 1];
}

// How today's frame goes back into its source cell: unmirrored, its anchor
// (the frame's centre over the soles for a grounded pose; its feet point for
// a lifted one; its middle for a fitted one) on the cell's ground line
function framePlan(src, cell, cur, out, f) {
  const [fw, fh] = out.frame;
  let frame = crop(cur, f.col * fw, f.row * fh, fw, fh);
  if (f.mirror) {
    const flipped = new Uint8Array(frame.data.length);
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) flipped.set(frame.data.subarray((y * fw + x) * 4, (y * fw + x) * 4 + 4), (y * fw + fw - 1 - x) * 4);
    frame = { w: fw, h: fh, data: flipped };
  }
  const content = [fw, fh, 0, 0];
  for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) if (frame.data[(y * fw + x) * 4 + 3]) {
    content[0] = Math.min(content[0], x);
    content[1] = Math.min(content[1], y);
    content[2] = Math.max(content[2], x + 1);
    content[3] = Math.max(content[3], y + 1);
  }
  if (content[2] <= content[0]) return null;
  const [, y0, , y1] = cell.rect;
  let ax = fw / 2;
  let ay = out.baseline;
  const middle = cell.mode === "fit" || cell.mode === "panel";
  if (middle) ay = fh / 2;
  else if (cell.mode === "ground") {
    const feet = frameFeet(frame);
    if (feet) ay = feet[1];
  }
  const groundY = middle ? (y0 + y1) / 2 : guideLine(src, cell);
  return { cell, frame, content, ax, ay, groundY };
}

// How well B reproduces A: the overlap of their solid parts at the best
// alignment within `slack` px (anchors measured on a re-rendered picture
// wander a pixel or three), that offset, and the mean colour difference of
// the solid parts there (what a flat key gives back: a see-through glow in
// A can't come back; with `todayOnly`, only A's: an opaque painting comes
// back opaque, so where A is clear isn't compared). A wrong cell, row,
// mirror or scale still overlaps badly.
function compareFrames(A, B, slack = 0, todayOnly = false) {
  const { w, h } = A;
  const solidA = new Uint8Array(w * h);
  const solidB = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) {
    solidA[p] = A.data[p * 4 + 3] >= 128;
    solidB[p] = B.data[p * 4 + 3] >= 128;
  }
  const overlap = (dx, dy) => {
    let inter = 0;
    let union = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const a = solidA[y * w + x];
        const xx = x + dx;
        const yy = y + dy;
        const b = xx >= 0 && yy >= 0 && xx < w && yy < h ? solidB[yy * w + xx] : 0;
        if (a && b) inter++;
        if (a || b) union++;
      }
    }
    return union ? inter / union : 1;
  };
  let best = { iou: overlap(0, 0), dx: 0, dy: 0 };
  for (let dy = -slack; dy <= slack; dy++) {
    for (let dx = -slack; dx <= slack; dx++) {
      if (!dx && !dy) continue;
      const iou = overlap(dx, dy);
      if (iou > best.iou + 1e-9) best = { iou, dx, dy };
    }
  }
  let diff = 0;
  let n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const xx = x + best.dx;
      const yy = y + best.dy;
      const j = xx >= 0 && yy >= 0 && xx < w && yy < h ? (yy * w + xx) * 4 : -1;
      const ab = j >= 0 ? B.data[j + 3] : 0;
      if (A.data[i + 3] < 128 && (todayOnly || ab < 128)) continue;
      let d = 0;
      for (let c = 0; c < 3; c++) d += Math.abs((A.data[i + c] * A.data[i + 3]) / 255 - (j >= 0 ? (B.data[j + c] * ab) / 255 : 0));
      diff += d / 3 + Math.abs(A.data[i + 3] - ab) / 3;
      n++;
    }
  }
  return { iou: best.iou, shift: Math.hypot(best.dx, best.dy), dx: best.dx, dy: best.dy, diff: n ? diff / n : 0 };
}

// ---------------------------------------------------------------- Debug ----
// Previews for a spec's author: each sheet source keyed, with its cells
// (yellow), the row ground lines (cyan), every pose's feet (cyan cross),
// anchors (magenta) and what was dropped (red); and each output at 2x.
async function writeDebug(spec, analyses, built, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const id = spec.spec.id || path.basename(spec.dir);
  for (const an of Object.values(analyses)) {
    if (!an.src.grid) continue;
    const { w, h } = an.img;
    const img = { w, h, data: new Uint8Array(w * h * 4) };
    const dropped = new Set();
    for (const fig of an.figures.values()) for (const d of fig.dropped) dropped.add(d.l);
    for (let p = 0; p < w * h; p++) {
      const a = an.alpha[p];
      const l = an.shapes.labels[p];
      let r = 24, g = 24, b = 30;
      if (a > 0) {
        const red = dropped.has(l);
        const k = red ? 0.35 : 1;
        r = r * (1 - a) + (red ? 255 : an.rgb[p * 3]) * a * (red ? 1 : k);
        g = g * (1 - a) + (red ? 40 : an.rgb[p * 3 + 1]) * a;
        b = b * (1 - a) + (red ? 40 : an.rgb[p * 3 + 2]) * a;
      }
      img.data.set([r, g, b, 255], p * 4);
    }
    const put = (x, y, c) => {
      x = Math.round(x);
      y = Math.round(y);
      if (x >= 0 && y >= 0 && x < w && y < h) img.data.set(c, (y * w + x) * 4);
    };
    for (const cell of an.src.cells) {
      const [x0, y0, x1, y1] = cell.rect;
      for (let x = x0; x < x1; x++) {
        put(x, y0, [255, 225, 77, 255]);
        put(x, y1 - 1, [255, 225, 77, 255]);
        if (x % 4 < 2) put(x, cell.row.ground, [25, 245, 255, 255]);
      }
      for (let y = y0; y < y1; y++) {
        put(x0, y, [255, 225, 77, 255]);
        put(x1 - 1, y, [255, 225, 77, 255]);
      }
      const fig = an.figures.get(cell.key);
      if (fig && fig.feet) for (let d = -6; d <= 6; d++) {
        put(fig.feet[0] + d, fig.feet[1], [25, 245, 255, 255]);
        put(fig.feet[0], fig.feet[1] + d, [25, 245, 255, 255]);
      }
      for (const a of Object.values(cell.anchors)) for (let d = -5; d <= 5; d++) {
        put(a[0] + d, a[1] + d, [255, 60, 255, 255]);
        put(a[0] + d, a[1] - d, [255, 60, 255, 255]);
      }
    }
    fs.writeFileSync(path.join(dir, `${id}-source-${an.src.name}.png`), encodePNG(img));
  }
  for (const b of built) {
    if (b.out.type !== "sheet") continue;
    const k = 2;
    const { w, h } = b.img;
    const [fw, fh] = b.out.frame;
    const img = { w: w * k, h: h * k, data: new Uint8Array(w * k * h * k * 4) };
    for (let y = 0; y < h * k; y++) {
      for (let x = 0; x < w * k; x++) {
        const i = (((y / k) | 0) * w + ((x / k) | 0)) * 4;
        const a = b.img.data[i + 3] / 255;
        const fx = Math.floor(x / k / fw);
        const fy = Math.floor(y / k / fh);
        const base = (fx + fy) % 2 ? 58 : 70;
        const c = [0, 1, 2].map((ch) => Math.round(b.img.data[i + ch] * a + (base + ch * 8) * (1 - a)));
        const ly = (y / k) % fh;
        const lx = (x / k) % fw;
        if (Math.floor(ly) === b.out.baseline && a < 0.5) c.splice(0, 3, 25, 200, 210);
        if (Math.floor(lx) === fw / 2 && Math.abs(ly - b.out.baseline) < 3) c.splice(0, 3, 25, 200, 210);
        img.data.set([...c, 255], (y * w * k + x) * 4);
      }
    }
    fs.writeFileSync(path.join(dir, `${id}-output-${path.basename(b.out.file)}`), encodePNG(img, { colors: 256 }));
  }
}

// ------------------------------------------------------------------ CLI ----
function findSpecs() {
  const out = [];
  if (!fs.existsSync(ART)) return out;
  for (const cat of fs.readdirSync(ART)) {
    const cdir = path.join(ART, cat);
    if (!fs.statSync(cdir).isDirectory()) continue;
    for (const id of fs.readdirSync(cdir)) if (fs.existsSync(path.join(cdir, id, "spec.json"))) out.push(path.join(cdir, id));
  }
  return out.sort();
}

const kb = (n) => (n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(2) + " MB" : (n / 1024).toFixed(1) + " KB");

async function main(argv) {
  const flags = { mode: "import", out: null, debug: null, json: false, keep: false };
  const dirs = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--check" || a === "--templates" || a === "--roundtrip") flags.mode = a.slice(2);
    else if (a === "--out") flags.out = path.resolve(argv[++i]);
    else if (a === "--debug") flags.debug = path.resolve(argv[++i]);
    else if (a === "--json") flags.json = true;
    else if (a === "--keep") flags.keep = true;
    else if (a === "--verbose") flags.verbose = true;
    else if (a === "--help" || a === "-h") {
      console.log(fs.readFileSync(__filename, "utf8").split("\n").slice(2, 16).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
      return 0;
    } else dirs.push(a);
  }
  const list = dirs.length ? dirs : findSpecs();
  if (!list.length) {
    console.log("no specs found (art/<category>/<id>/spec.json)");
    return 1;
  }
  let failed = 0;
  const reports = [];
  try {
    for (const dir of list) {
      const spec = loadSpec(dir);
      const report = { spec: spec.rel, mode: flags.mode };
      reports.push(report);
      if (!flags.json) console.log(`\n${spec.rel} (${flags.mode})`);
      if (spec.errors.length && flags.mode !== "check") {
        report.ok = false;
        report.errors = spec.errors;
        failed++;
        if (!flags.json) spec.errors.forEach((e) => console.log("  ERROR " + e));
        continue;
      }
      let r;
      try {
        if (flags.mode === "check") r = runCheck(spec);
        else if (flags.mode === "templates") r = await runTemplates(spec);
        else if (flags.mode === "roundtrip") r = await runRoundtrip(spec, flags);
        else r = await runImport(spec, flags);
      } catch (err) {
        r = { ok: false, error: err.message };
      }
      Object.assign(report, r, { errors: spec.errors, warnings: spec.warnings });
      if (!r.ok) failed++;
      if (flags.json) continue;
      (r.lines || []).forEach((l) => console.log(l));
      for (const wr of r.written || []) console.log(`  wrote ${wr.file} (${wr.size}) ${wr.before ? kb(wr.before) + " -> " : ""}${kb(wr.after)}`);
      if (r.scales && r.scales.length) console.log(`  scale: ${r.scales.join(", ")}`);
      (r.results || []).forEach((l) => console.log("  " + l));
      (r.notes || []).forEach((n) => console.log("  note: " + n));
      if (r.code && Object.keys(r.code).length) {
        console.log("  code fields (paste where the spec's code section says):");
        for (const [k, v] of Object.entries(r.code)) console.log(`    ${k}: ${JSON.stringify(v)}`);
      }
      spec.warnings.forEach((w) => console.log("  warning: " + w));
      spec.errors.forEach((e) => console.log("  ERROR " + e));
      if (r.error) console.log("  ERROR " + r.error);
      if (r.tmp) console.log("  kept " + r.tmp);
    }
  } finally {
    await closeBrowser();
  }
  if (flags.json) console.log(JSON.stringify(reports, null, 1));
  else {
    console.log(failed ? `\n${failed} of ${list.length} failed` : `\nall ${list.length} ok`);
    // (a roundtrip names the specs whose new layouts wait for their art)
    const waiting = reports.filter((r) => r.planned && r.planned.length);
    if (waiting.length) console.log(`planned layouts, not compared until the new art lands: ${waiting.map((r) => `${r.spec} (${r.planned.join("; ")})`).join(", ")}`);
  }
  return failed ? 1 : 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (err) => {
      console.error(err);
      process.exitCode = 1;
    }
  );
}

module.exports = { decodePNG, encodePNG, quantize, imageSize, readImage, encodeImage, closeBrowser, loadSpec, analyseSources, buildOutputs, runImport, runCheck, runTemplates, runRoundtrip, templateList, main };
