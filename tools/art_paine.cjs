"use strict";

const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const DIR = path.join(ROOT, "img", "paine");
const FILES = {
  movement: "273cb3dd-d8a9-4c74-a31d-3860e2f99084.webp",
  combat: "6aba0198-455f-4873-8341-6a3fe99a7abb.webp",
  reactions: "a00c935c-4900-483a-81a5-32929131152d.webp",
  portraits: [
    "81f2cbea-999e-4e28-8d89-e29edbddad09.webp",
    "228527c3-6854-40f0-8e72-3d127f4403c4.webp",
    "eed0866a-3d98-4546-976e-46951c7a517c.webp",
    "a8073840-1159-4ae4-b3c7-99d28278cbfe.webp",
    "1c1d1698-0daa-4ef1-b17c-c4fc0c19d833.webp",
  ],
};

async function main() {
  const inputs = {};
  for (const [key, file] of Object.entries(FILES)) {
    const list = Array.isArray(file) ? file : [file];
    inputs[key] = list.map((name) => {
      const source = path.join(DIR, name);
      if (!fs.existsSync(source)) throw new Error(`Missing Paine art source: ${source}`);
      return fs.readFileSync(source).toString("base64");
    });
  }

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const outputs = await page.evaluate(async (assets) => {
      const images = {};
      for (const [key, files] of Object.entries(assets)) {
        images[key] = await Promise.all(
          files.map(async (base64) => {
            const image = new Image();
            image.src = `data:image/webp;base64,${base64}`;
            await image.decode();
            if (image.naturalWidth !== 896 || image.naturalHeight !== 1200) {
              throw new Error(`${key} source must be 896x1200, got ${image.naturalWidth}x${image.naturalHeight}`);
            }
            return image;
          })
        );
      }

      const CELL_W = 80;
      const CELL_H = 120;
      const COLS = 6;
      const ROWS = 27;
      const sheet = document.createElement("canvas");
      sheet.width = CELL_W * COLS;
      sheet.height = CELL_H * ROWS;
      const out = sheet.getContext("2d");
      out.imageSmoothingEnabled = true;
      out.imageSmoothingQuality = "high";

      function makeFrame(image, x0, y0, x1, y1) {
        const w = Math.max(1, x1 - x0);
        const h = Math.max(1, y1 - y0);
        const tile = document.createElement("canvas");
        tile.width = w;
        tile.height = h;
        const g = tile.getContext("2d", { willReadFrequently: true });
        g.drawImage(image, x0, y0, w, h, 0, 0, w, h);
        const frame = g.getImageData(0, 0, w, h);
        const pixels = frame.data;
        const bg = image._bg || (image._bg = (() => {
          const sample = document.createElement("canvas");
          sample.width = sample.height = 1;
          const sg = sample.getContext("2d", { willReadFrequently: true });
          sg.drawImage(image, 0, 0, 1, 1, 0, 0, 1, 1);
          return Array.from(sg.getImageData(0, 0, 1, 1).data);
        })());
        let minX = w, minY = h, maxX = -1, maxY = -1;
        for (let i = 0; i < pixels.length; i += 4) {
          const distance = Math.hypot(pixels[i] - bg[0], pixels[i + 1] - bg[1], pixels[i + 2] - bg[2]);
          if (distance < 22) pixels[i + 3] = 0;
          else if (distance < 48) pixels[i + 3] = Math.round(pixels[i + 3] * ((distance - 22) / 26));
          if (pixels[i + 3] > 16) {
            const p = i / 4;
            const x = p % w;
            const y = Math.floor(p / w);
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
          }
        }
        if (maxX < minX || maxY < minY) return null;
        g.putImageData(frame, 0, 0);
        const bounds = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
        const scale = Math.min(74 / bounds.w, 108 / bounds.h);
        const dw = bounds.w * scale;
        const dh = bounds.h * scale;
        const sprite = document.createElement("canvas");
        sprite.width = CELL_W;
        sprite.height = CELL_H;
        const sg = sprite.getContext("2d");
        sg.imageSmoothingEnabled = true;
        sg.imageSmoothingQuality = "high";
        sg.drawImage(tile, bounds.x, bounds.y, bounds.w, bounds.h, (CELL_W - dw) / 2, CELL_H - 7 - dh, dw, dh);
        return sprite;
      }

      function gridFrame(image, cols, rows, col, row) {
        const x0 = Math.floor((col * image.naturalWidth) / cols);
        const x1 = Math.floor(((col + 1) * image.naturalWidth) / cols);
        const y0 = Math.floor((row * image.naturalHeight) / rows);
        const y1 = Math.floor(((row + 1) * image.naturalHeight) / rows);
        return makeFrame(image, x0, y0, x1, y1);
      }

      function bandFrame(image, col, y0, y1) {
        const x0 = Math.floor((col * image.naturalWidth) / 5);
        const x1 = Math.floor(((col + 1) * image.naturalWidth) / 5);
        return makeFrame(image, x0, y0, x1, y1);
      }

      const movement = images.movement[0];
      const combat = images.combat[0];
      const reactions = images.reactions[0];
      const movementFrames = Array.from({ length: 4 }, (_, row) => Array.from({ length: COLS }, (_, col) => gridFrame(movement, 6, 4, col, row)));
      const combatFrames = Array.from({ length: 4 }, (_, row) => Array.from({ length: 5 }, (_, col) => gridFrame(combat, 5, 4, col, row)));
      const reactionFrames = [
        Array.from({ length: 5 }, (_, col) => bandFrame(reactions, col, 0, 320)),
        Array.from({ length: 5 }, (_, col) => bandFrame(reactions, col, 720, 1120)),
      ];

      function put(row, col, frame, mirror = false) {
        if (!frame) return;
        out.save();
        if (mirror) {
          out.translate((col + 1) * CELL_W, row * CELL_H);
          out.scale(-1, 1);
          out.drawImage(frame, 0, 0);
        } else out.drawImage(frame, col * CELL_W, row * CELL_H);
        out.restore();
      }

      for (let col = 0; col < COLS; col++) {
        put(0, col, movementFrames[0][col]);
        put(1, col, movementFrames[1][col], true);
        put(2, col, movementFrames[1][col]);
        put(3, col, movementFrames[3][col]);
      }
      for (let col = 0; col < 5; col++) {
        put(4, col, combatFrames[0][col], true);
        put(5, col, combatFrames[0][col]);
      }
      put(4, 5, combatFrames[0][4], true);
      put(5, 5, combatFrames[0][4]);

      const angleRows = [1, 1, 1, 0, 0, 0, 2, 2, 2];
      for (let step = 0; step < 9; step++) {
        const sourceRow = angleRows[step];
        const leftRow = 6 + step;
        const rightRow = 15 + step;
        for (let col = 0; col < 5; col++) {
          const frame = combatFrames[sourceRow][col];
          put(leftRow, col, frame, true);
          put(rightRow, col, frame);
        }
        const last = combatFrames[sourceRow][4];
        put(leftRow, 5, last, true);
        put(rightRow, 5, last);
      }
      for (let col = 0; col < 5; col++) {
        put(24, col, combatFrames[3][col]);
        put(25, col, reactionFrames[0][col]);
        put(26, col, reactionFrames[1][col]);
      }

      const portraitSheet = document.createElement("canvas");
      portraitSheet.width = 64 * 5;
      portraitSheet.height = 64;
      const pg = portraitSheet.getContext("2d");
      pg.imageSmoothingEnabled = true;
      pg.imageSmoothingQuality = "high";
      const faceCenters = [
        [0.49, 0.21, 0.34],
        [0.50, 0.21, 0.34],
        [0.56, 0.19, 0.34],
        [0.49, 0.21, 0.34],
        [0.49, 0.21, 0.34],
      ];
      images.portraits.forEach((image, i) => {
        const [cx, cy, side] = faceCenters[i];
        const crop = side * image.naturalWidth;
        const sx = Math.max(0, Math.min(image.naturalWidth - crop, cx * image.naturalWidth - crop / 2));
        const sy = Math.max(0, Math.min(image.naturalHeight - crop, cy * image.naturalHeight - crop / 2));
        pg.drawImage(image, sx, sy, crop, crop, i * 64, 0, 64, 64);
      });

      const bust = document.createElement("canvas");
      bust.width = 576;
      bust.height = 720;
      const bustContext = bust.getContext("2d");
      bustContext.imageSmoothingEnabled = true;
      bustContext.imageSmoothingQuality = "high";
      bustContext.drawImage(images.portraits[0], 0, 0, bust.width, bust.height);

      return {
        sheet: sheet.toDataURL("image/png").split(",")[1],
        portraits: portraitSheet.toDataURL("image/png").split(",")[1],
        bust: bust.toDataURL("image/png").split(",")[1],
      };
    }, inputs);

    fs.writeFileSync(path.join(DIR, "paine3.png"), Buffer.from(outputs.sheet, "base64"));
    fs.writeFileSync(path.join(DIR, "paine-portraits.png"), Buffer.from(outputs.portraits, "base64"));
    fs.writeFileSync(path.join(DIR, "paine-bust.png"), Buffer.from(outputs.bust, "base64"));
    console.log("Generated img/paine/paine3.png (480x3240; movement, aim, special, hurt and victory rows)");
    console.log("Generated img/paine/paine-portraits.png (320x64; default, aim, flame, hurt and victory)");
    console.log("Generated img/paine/paine-bust.png (576x720)");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
