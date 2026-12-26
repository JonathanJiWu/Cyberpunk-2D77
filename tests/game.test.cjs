// Automated tests for Cyberpunk 2D77.
// Runs the real game in headless Chromium (desktop + an emulated phone) and
// drives it like a player would.  Usage:  npm test   (or: node tests/game.test.cjs)
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium, devices } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".wav": "audio/wav", ".mp3": "audio/mpeg" };

// ------------------------------------------------------------ Tiny harness ---
const results = [];
// SHARD="k/n" runs every n-th test from the k-th (1-based), so CI can split
// the suite across n machines that run at the same time (.github/workflows/
// pages.yml); a test keeps its place in the file, so the n shards together
// run every test exactly once
const SHARD = (() => {
  const m = /^(\d+)\/(\d+)$/.exec(process.env.SHARD || "");
  if (!m) return null;
  const k = +m[1];
  const n = +m[2];
  if (n < 1 || k < 1 || k > n) throw new Error(`SHARD must be k/n with 1 <= k <= n, got ${process.env.SHARD}`);
  return { k: k - 1, n };
})();
let testIndex = 0;
async function test(name, fn) {
  const index = testIndex++;
  if (SHARD && index % SHARD.n !== SHARD.k) return;
  // ONLY="part of a test name" runs just the matching tests ("a|b": either)
  if (process.env.ONLY && !process.env.ONLY.split("|").some((part) => name.includes(part))) return;
  const started = Date.now();
  try {
    await fn();
    results.push({ ok: true, name });
    console.log(`ok   - ${name} (${Date.now() - started}ms)`);
  } catch (err) {
    results.push({ ok: false, name, err });
    console.log(`FAIL - ${name}\n       ${String(err && err.stack ? err.stack.split("\n").slice(0, 3).join("\n       ") : err)}`);
  }
}
function assert(cond, message) {
  if (!cond) throw new Error(message);
}

// --------------------------------------------------------- Static server ----
function serve() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]);
    if (p === "/") p = "/index.html";
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT)) {
      res.writeHead(403);
      res.end();
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

// Open the game; collect page errors and missing same-origin files
async function open(browser, url, contextOptions = {}) {
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push("page error: " + e.message));
  page.on("response", (r) => {
    if (r.status() >= 400 && r.url().startsWith(url)) problems.push(`${r.status()} ${r.url()}`);
  });
  await page.goto(url, { waitUntil: "load" });
  await page.waitForTimeout(500);
  return { context, page, problems };
}

// Start a run straight away, with sound silenced and no surprise enemies
async function startRun(page, opts = {}) {
  await page.evaluate((opts) => {
    Object.values(sfx).forEach((s) => {
      s.play = () => {};
      s.startLoop = () => {};
      s.stopLoop = () => {};
    });
    music.play = () => {};
    // a neutral loadout (no extra weapons) unless a test picks its own
    Object.assign(settings, { loadout: ["legs", "magnet"] }, opts.settings || {});
    applySettings();
    overlayShownAt = -1e9;
    startGame();
    if (opts.intro !== true) skipIntro(); // land straight away
    if (opts.quiet !== false) director.firstSpawn = 1e9;
  }, opts);
}

// Start/Try Again open the pre-drop loadout: drop in from there and skip
// the landing animation so the test can act right away
async function dropIn(page) {
  await page.waitForSelector("#loadout:not([hidden])", { timeout: 3000 });
  await page.waitForFunction(() => performance.now() >= loadoutGuardUntil); // (v3.5.2: after a game over Drop In waits a moment)
  await page.click("#drop-btn");
  await page.waitForTimeout(50);
  await page.evaluate(() => skipIntro());
}

// Advance the simulation quickly: n seconds at 60 updates per second
const fastForward = (page, seconds, bot) =>
  page.evaluate(
    ([seconds, bot]) => {
      const botFn = bot ? new Function(bot) : null;
      for (let t = 0; t < seconds && game.state !== "over"; t += 1 / 60) {
        if (game.state === "levelup") {
          chooseUpgrade(0, true);
        }
        if (game.state === "breach") closeBreach();
        if (botFn) botFn();
        update(1 / 60);
      }
      render(performance.now() / 1000);
      return game.state;
    },
    [seconds, bot]
  );

// ----------------------------------------------------------------- Tests ----
(async () => {
  const server = await serve();
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();

  await test("desktop: loads with no errors or missing files, menu shown", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    const state = await page.evaluate(() => ({ state: game.state, overlay: !document.getElementById("overlay").hidden }));
    assert(state.state === "menu" && state.overlay, "menu not shown: " + JSON.stringify(state));
    await page.waitForTimeout(800);
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("website icon: the favicon (16/32/48), touch icon and web manifest are linked by relative paths into img/ and load", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    const r = await page.evaluate(async () => {
      const links = [...document.head.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]')].map((l) => ({ rel: l.rel, href: l.getAttribute("href"), sizes: l.getAttribute("sizes") || "" }));
      const size = async (src) => {
        const res = await fetch(src);
        const bmp = await createImageBitmap(await res.blob());
        return `${res.status} ${bmp.width}x${bmp.height}`;
      };
      const out = { links, loaded: {} };
      for (const l of links) if (l.rel !== "manifest") out.loaded[l.href] = await size(l.href);
      // the .ico holds a 16, a 32 and a 48 px picture
      const ico = new DataView(await (await fetch("img/favicon.ico")).arrayBuffer());
      out.ico = [ico.getUint16(2, true), ...Array.from({ length: ico.getUint16(4, true) }, (_, i) => ico.getUint8(6 + i * 16) || 256)];
      const href = document.head.querySelector('link[rel="manifest"]').href;
      const m = await (await fetch(href)).json();
      out.manifest = { name: m.name, start: new URL(m.start_url, href).href, scope: new URL(m.scope, href).href, theme: m.theme_color, icons: [] };
      for (const i of m.icons) out.manifest.icons.push(`${i.sizes} ${await size(new URL(i.src, href).href)}`);
      // the touch icon is opaque (iOS paints transparent corners black)
      const c = document.createElement("canvas");
      c.width = c.height = 180;
      const g = c.getContext("2d");
      g.drawImage(await createImageBitmap(await (await fetch("img/apple-touch-icon.png")).blob()), 0, 0);
      out.opaque = g.getImageData(0, 0, 180, 180).data.every((v, k) => k % 4 !== 3 || v === 255);
      return out;
    });
    const rels = r.links.map((l) => l.rel).join();
    assert(rels.includes("icon") && rels.includes("apple-touch-icon") && rels.includes("manifest"), "icon links missing: " + rels);
    // relative paths straight into img/: they work under /Cyberpunk-2D77/ on GitHub Pages, and the desktop app serves img/*
    assert(r.links.every((l) => /^img\/[\w.-]+$/.test(l.href)), "icon links should be relative paths into img/: " + JSON.stringify(r.links));
    const ico = r.links.find((l) => l.href.endsWith(".ico"));
    assert(ico && ico.sizes === "16x16 32x32 48x48" && r.ico.join() === "1,16,32,48", "favicon.ico should hold 16, 32 and 48 px: " + JSON.stringify({ ico, dir: r.ico }));
    for (const l of r.links.filter((x) => x.rel !== "manifest")) {
      const want = l.sizes && !l.href.endsWith(".ico") ? l.sizes : l.rel === "apple-touch-icon" ? "180x180" : null;
      assert(r.loaded[l.href].startsWith("200 ") && (!want || r.loaded[l.href] === `200 ${want}`), `${l.href} did not load at its size: ${r.loaded[l.href]}`);
    }
    assert(r.opaque, "the touch icon should be opaque");
    assert(r.manifest.name === "Cyberpunk 2D77" && r.manifest.start === url && r.manifest.scope === url && r.manifest.theme === "#0b0416", "web manifest: " + JSON.stringify(r.manifest));
    assert(r.manifest.icons.join() === "192x192 200 192x192,512x512 200 512x512", "manifest icons: " + JSON.stringify(r.manifest.icons));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("desktop: keyboard runs, jumps and fires", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await page.keyboard.press("Enter"); // menu -> pre-drop loadout
    await page.waitForTimeout(500);
    await page.keyboard.press("Enter"); // loadout -> drop in
    await page.waitForTimeout(200);
    await page.evaluate(() => {
      skipIntro();
      director.firstSpawn = 1e9;
      window.__fired = 0; // count shots as they leave (a crate may absorb them)
      const f = fireZap;
      fireZap = function () {
        window.__fired++;
        return f.apply(this, arguments);
      };
    });
    const x0 = await page.evaluate(() => player.x);
    await page.keyboard.down("KeyD");
    await page.keyboard.down("KeyJ");
    await page.waitForTimeout(1000); // (v3.4: real time at the default 60% game speed: a full bow draw is 0.5 s of game time)
    await page.keyboard.press("Space");
    await page.waitForTimeout(150);
    const s = await page.evaluate(() => ({ x: player.x, air: !player.onGround, shots: window.__fired, state: game.state }));
    await page.keyboard.up("KeyD");
    await page.keyboard.up("KeyJ");
    assert(s.state === "playing", "not playing");
    assert(s.x > x0 + 150, `did not run right (${x0} -> ${s.x})`);
    assert(s.air, "did not jump");
    assert(s.shots > 0, "did not fire");
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("auto-fire shoots the nearest enemy without any input", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { autoFire: true } });
    const r = await page.evaluate(() => {
      const e = spawnEnemy("drone", player.x + 600, player.y - 200);
      e.shotCd = 99;
      e.stun = 99;
      const hp = e.hp;
      for (let i = 0; i < 90; i++) update(1 / 60);
      return { fired: playerShots.length + game.kills, hurt: e.hp < hp || e.dead };
    });
    assert(r.fired > 0 && r.hurt, "auto-fire did not hit: " + JSON.stringify(r));
    await context.close();
  });

  await test("auto-fire off: no shots without input", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { autoFire: false } });
    const shots = await page.evaluate(() => {
      spawnEnemy("drone", player.x + 600, player.y - 200).shotCd = 99;
      for (let i = 0; i < 90; i++) update(1 / 60);
      return playerShots.length;
    });
    assert(shots === 0, "fired on its own: " + shots);
    await context.close();
  });

  await test("auto special: Paine's Flame On fires a heat wave when enemies close in", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", autoFlame: true } });
    const r = await page.evaluate(() => {
      player.heat = 100;
      for (let i = 0; i < 20; i++) update(1 / 60);
      const idle = heatWaves.length;
      [-60, 50, 90].forEach((dx) => spawnEnemy("crawler", player.x + dx, GROUND_Y - 48));
      let waves = 0;
      let minHeat = player.heat; // (the lowest point: a kill can drop a heat cell that refills it right away)
      for (let i = 0; i < 30; i++) {
        update(1 / 60);
        waves = Math.max(waves, heatWaves.length);
        minHeat = Math.min(minHeat, player.heat);
      }
      return { idle, waves, heat: player.heat, minHeat };
    });
    assert(r.idle === 0, "a wave fired with no enemies around");
    assert(r.waves > 0 && r.minHeat < 100, "auto Flame On did not fire: " + JSON.stringify(r));
    await context.close();
  });

  await test("heat does not refill on its own", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    const r = await page.evaluate(() => {
      player.heat = 10;
      for (let i = 0; i < 300; i++) update(1 / 60);
      return player.heat;
    });
    assert(r === 10, "heat changed while idle: " + r);
    await context.close();
  });

  // ------------------------------------------- Loadout, level-ups, lives ----
  await test("pre-drop loadout: Start opens it, two picks start a level up (v3.6: one) and drop you in with a hero landing", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await page.click("#overlay-btn");
    await page.waitForTimeout(450);
    const shown = await page.evaluate(() => ({ open: !loadoutEl.hidden, cards: loadoutGrid.children.length, legend: document.querySelector("#legend-loadout .legend-line").textContent.length }));
    // pick Magnet Coil and Servo Legs (replacing the defaults)
    await page.click(`#loadout-grid .card[data-id="magnet"]`);
    await page.click(`#loadout-grid .card[data-id="legs"]`);
    const chosen = await page.evaluate(() => [...settings.loadout]);
    await page.click("#drop-btn");
    await page.waitForTimeout(200);
    const drop = await page.evaluate(() => ({ state: game.state, intro: intro.active, phase: intro.phase, magnet: lv("magnet"), legs: lv("legs"), high: player.y < GROUND_Y - 300 }));
    await page.waitForTimeout(5000); // (the landing in real time at the default 60% game speed: 2.6 s / 0.6, and a margin)
    const landed = await page.evaluate(() => ({ intro: intro.active, onGround: player.onGround, y: player.y + player.h }));
    assert(shown.open && shown.cards === 6 && shown.legend > 0, "loadout screen (v3.6: the 6 perks, no weapons, no parked attack perks): " + JSON.stringify(shown));
    assert(chosen.includes("magnet") && chosen.includes("legs") && chosen.length === 2, "loadout picks: " + chosen);
    assert(drop.state === "playing" && drop.intro && drop.magnet === 1 && drop.legs === 1 && drop.high, "drop: " + JSON.stringify(drop));
    assert(!landed.intro && landed.onGround && landed.y === 990, "did not land: " + JSON.stringify(landed));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("level-up: loadout perks are weighted up, a card adds 1 level (a rare one 2; v3.6: they were 2 and 3), 3 rerolls", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { loadout: ["legs", "magnet"] } });
    const r = await page.evaluate(() => {
      const counts = {};
      let rare = 0;
      let rareOk = true;
      for (let i = 0; i < 3000; i++) {
        rollChoices().forEach((c) => {
          counts[c.id] = (counts[c.id] || 0) + 1;
          if (c.rare) {
            rare++;
            rareOk = rareOk && upgradeInfo(c.u).max - lv(c.id) >= 2 && c.steps === 2;
          } else rareOk = rareOk && c.steps === Math.min(1, upgradeInfo(c.u).max - lv(c.id));
        });
      }
      const others = UPGRADES.filter((u) => !["legs", "magnet"].includes(u.id)).map((u) => counts[u.id] || 0);
      const avgOther = others.reduce((a, b) => a + b, 0) / others.length;
      // a rare pick really adds two levels, a plain one one
      const before = lv("heart");
      applyChoice({ id: "heart", u: UPGRADES.find((u) => u.id === "heart"), rare: true });
      const after = lv("heart");
      applyChoice({ id: "clock", u: UPGRADES.find((u) => u.id === "clock"), rare: false });
      const plain = lv("clock");
      // rerolls
      gainXp(xpForLevel(2));
      update(1 / 60);
      const first = currentChoices.map((c) => c.id).join();
      let changed = false;
      for (let i = 0; i < 4; i++) {
        rerollChoices();
        changed = changed || currentChoices.map((c) => c.id).join() !== first;
      }
      return { pref: (counts.legs + counts.magnet) / 2, avgOther, rare, rareOk, before, after, plain, rerolls: progress.rerolls, disabled: rerollBtn.disabled, changed, state: game.state };
    });
    assert(r.pref > r.avgOther * 2, "loadout perks not weighted up: " + JSON.stringify(r));
    assert(r.rare > 0 && r.rareOk, "rare cards wrong: " + JSON.stringify(r));
    assert(r.after === r.before + 2 && r.plain === 1, "a rare pick should add 2 levels, a plain one 1: " + JSON.stringify(r));
    assert(r.rerolls === 0 && r.disabled && r.changed && r.state === "levelup", "rerolls: " + JSON.stringify(r));
    await context.close();
  });

  await test("level-up: picking a card plays the install effect and holds the pause for ~0.5s", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    await page.evaluate(() => gainXp(xpForLevel(2)));
    await page.waitForTimeout(600);
    const r0 = await page.evaluate(() => {
      const id = currentChoices[1].id;
      const lv0 = lv(id);
      document.querySelectorAll("#cards .card")[1].click();
      return { id, lv0, lv1: lv(id), state: game.state, picked: document.querySelectorAll("#cards .card.picked").length, stamp: !!document.querySelector(".hw-installed") };
    });
    await page.waitForTimeout(250);
    const mid = await page.evaluate(() => game.state);
    await page.waitForTimeout(450);
    const end = await page.evaluate(() => ({ state: game.state, hidden: levelUpEl.hidden }));
    assert(r0.lv1 > r0.lv0 && r0.picked === 1 && r0.stamp, "pick did not apply/animate: " + JSON.stringify(r0));
    assert(r0.state === "levelup" && mid === "levelup", "game resumed too early: " + mid);
    assert(end.state === "playing" && end.hidden, "game did not resume: " + JSON.stringify(end));
    await context.close();
  });


  // ------------------------------------------- Skill posters, reroll, XP ----
  // Record synth.play() calls (works with or without js/synthfx.js loaded)
  const spySynth = (page) =>
    page.evaluate(() => {
      if (typeof synth === "undefined") window.synth = { play() {}, loop() {}, stop() {} };
      window.__synth = [];
      synth.play = (name, opts) => window.__synth.push([name, opts && opts.rate]);
    });

  // Measure a set of skill cards: size, ratio, grid and whether anything spills
  const measureCards = (page, selector) =>
    page.evaluate((selector) => {
      const cards = [...document.querySelectorAll(selector)];
      const r = cards.map((c) => {
        const b = c.getBoundingClientRect();
        const poster = c.querySelector(".poster");
        return { w: c.offsetWidth, h: c.offsetHeight, x: c.offsetLeft, y: c.offsetTop, l: b.left, t: b.top, r: b.right, b: b.bottom, spill: poster.scrollHeight - poster.clientHeight };
      });
      return {
        n: r.length,
        ratios: r.map((c) => c.w / c.h),
        sizes: [...new Set(r.map((c) => `${c.w}x${c.h}`))],
        cols: new Set(r.map((c) => c.x)).size,
        rows: new Set(r.map((c) => c.y)).size,
        outside: r.filter((c) => c.l < -1 || c.t < -1 || c.r > innerWidth + 1 || c.b > innerHeight + 1).length,
        spill: Math.max(...r.map((c) => c.spill)),
        minW: Math.min(...r.map((c) => c.w)),
        scrollX: document.documentElement.scrollWidth - innerWidth,
      };
    }, selector);

  await test("perk cards are 3:4 posters: a 3 x 2 loadout wall (v3.6: 6 perks; it was 3 x 3) and a row of 3 level-up cards, fitting desktop and phone screens", async () => {
    const sizes = {
      "1280x720": { viewport: { width: 1280, height: 720 } },
      "1920x1080": { viewport: { width: 1920, height: 1080 } },
      "phone 900x400": { viewport: { width: 900, height: 400 }, isMobile: true, hasTouch: true },
      "phone portrait": devices["Pixel 7"],
    };
    for (const [name, opts] of Object.entries(sizes)) {
      const { context, page, problems } = await open(browser, url, opts);
      await page.evaluate(() => openLoadout());
      await page.waitForTimeout(150);
      const wall = await measureCards(page, "#loadout-grid .card");
      const panel = await page.evaluate(() => {
        const p = document.querySelector("#loadout .levelup-panel");
        return { x: p.scrollWidth - p.clientWidth, y: p.scrollHeight - p.clientHeight };
      });
      await page.evaluate(() => (loadoutEl.hidden = true));
      await startRun(page);
      await page.evaluate(() => gainXp(xpForLevel(2)));
      await page.waitForTimeout(600);
      const deck = await measureCards(page, "#cards .card");
      const tag = `${name}: `;
      assert(wall.n === 6 && wall.cols === 3 && wall.rows === 2, tag + "loadout is not 3 x 2: " + JSON.stringify(wall));
      assert(wall.ratios.every((k) => Math.abs(k - 0.75) < 0.02) && wall.sizes.length === 1, tag + "loadout cards are not equal 3:4 posters: " + JSON.stringify(wall));
      assert(!wall.outside && wall.spill <= 1 && wall.scrollX <= 0 && panel.x <= 0 && panel.y <= 1, tag + "loadout overflows: " + JSON.stringify({ wall, panel }));
      assert(deck.n === 3 && deck.rows === 1 && deck.ratios.every((k) => Math.abs(k - 0.75) < 0.02), tag + "level-up cards are not one row of 3:4 posters: " + JSON.stringify(deck));
      assert(!deck.outside && deck.spill <= 1 && deck.scrollX <= 0, tag + "level-up cards overflow: " + JSON.stringify(deck));
      assert(!problems.length, tag + problems.join("; "));
      await context.close();
    }
  });

  await test("reroll button: big and labelled '3 LEFT', works with R, Enter and a click, spins and flips with a sound, greys out at 0", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    await spySynth(page);
    await page.evaluate(() => gainXp(xpForLevel(2)));
    await page.waitForTimeout(600);
    const btn = () =>
      page.evaluate(() => {
        const b = rerollBtn.getBoundingClientRect();
        const style = getComputedStyle(rerollBtn);
        return { w: b.width, h: b.height, text: rerollBtn.innerText.replace(/\s+/g, " ").trim(), disabled: rerollBtn.disabled, anim: style.animationName, key: document.querySelector(".reroll-key").offsetWidth > 0, spin: rerollBtn.classList.contains("spin"), flip: cardsEl.classList.contains("rerolled"), left: progress.rerolls, ids: currentChoices.map((c) => c.id).join(), state: game.state };
      });
    const b0 = await btn();
    // a controller shows its button next to the R key
    const pad = await page.evaluate(() => {
      const realPrompt = window.padPrompt; // gamepad.js's own (null with no pad in use)
      window.padPrompt = (b) => (b === "Y" ? "Y" : "");
      updateRerollBtn();
      const shown = { hidden: document.getElementById("reroll-pad").hidden, text: document.getElementById("reroll-pad").textContent };
      window.padPrompt = realPrompt;
      updateRerollBtn();
      return { shown, after: document.getElementById("reroll-pad").hidden };
    });
    await page.keyboard.press("r");
    await page.waitForTimeout(80);
    const b1 = await btn();
    await page.focus("#reroll-btn");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(80);
    const b2 = await btn();
    await page.click("#reroll-btn");
    await page.waitForTimeout(80);
    const b3 = await btn();
    await page.keyboard.press("r"); // nothing left: the button just shakes
    await page.waitForTimeout(80);
    const b4 = await btn();
    const sounds = await page.evaluate(() => window.__synth.filter(([n]) => n === "reroll").length);
    assert(b0.w >= 150 && b0.h >= 44 && /REROLL/.test(b0.text) && /3 LEFT/.test(b0.text) && b0.key && b0.anim === "reroll-pulse" && !b0.disabled, "reroll button not prominent: " + JSON.stringify(b0));
    assert(!pad.shown.hidden && pad.shown.text === "Y" && pad.after, "controller button not shown: " + JSON.stringify(pad));
    assert(b1.left === 2 && /2 LEFT/.test(b1.text) && b1.spin && b1.flip, "R did not reroll: " + JSON.stringify(b1));
    assert(b2.left === 1 && /1 LEFT/.test(b2.text), "Enter on the button did not reroll: " + JSON.stringify(b2));
    assert(b3.left === 0 && b3.disabled && b3.text === "NO REROLLS LEFT" && b3.anim !== "reroll-pulse", "not greyed out at 0: " + JSON.stringify(b3));
    assert(b4.left === 0 && b4.state === "levelup" && b4.ids === b3.ids, "R at 0 changed something: " + JSON.stringify(b4));
    assert(sounds === 3, "expected 3 reroll sounds, got " + sounds);
    await context.close();
  });

  await test("loadout cards show a colour-coded role and the guidance (does / edge / how / note); phones get a spec sheet", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await page.evaluate(() => openLoadout());
    await page.waitForTimeout(150);
    const r = await page.evaluate(() => {
      const shared = UPGRADES.map((u) => u.id); // (v3.6: the six perks)
      const guideOk = shared.length === 6 && shared.every((id) => {
        const g = SKILL_GUIDE[id];
        return g && ["OFFENSE", "DEFENSE", "MOBILITY", "UTILITY"].includes(g.role) && ["what", "edge", "mechanic", "note"].every((k) => typeof g[k] === "string" && g[k].length > 3 && g[k].length <= 70);
      });
      const visible = (el) => !!el && el.offsetWidth > 0 && el.offsetHeight > 0 && getComputedStyle(el).visibility !== "hidden";
      const cards = [...loadoutGrid.children].map((c) => {
        const tag = c.querySelector(".role-tag");
        const rows = [...c.querySelectorAll(".guide-row")];
        const guide = upgradeInfo(UPGRADES.find((u) => u.id === c.dataset.id)).guide;
        return {
          id: c.dataset.id,
          role: tag.textContent,
          roleShown: visible(tag),
          color: getComputedStyle(tag).backgroundColor,
          hasGuide: !!guide,
          rows: rows.map((row) => row.querySelector("b").textContent).join(),
          rowsShown: rows.every((row) => visible(row.querySelector("span")) && row.querySelector("span").textContent.length > 3),
          bits: ["hw-art", "card-name", "card-level", "card-desc"].every((k) => visible(c.querySelector("." + k)) && (k === "hw-art" || c.querySelector("." + k).textContent.trim())),
        };
      });
      const colors = {};
      cards.forEach((c) => (colors[c.role] = c.color));
      // a missing or partial guide must not break anything (the first card: Cyber Heart, a passive: v3.6)
      const first = loadoutGrid.children[0].dataset.id;
      const saved = SKILL_GUIDE[first];
      SKILL_GUIDE[first] = { what: "Throws energy balls" };
      renderLoadout();
      const partial = { role: loadoutGrid.children[0].dataset.role, rows: loadoutGrid.children[0].querySelectorAll(".guide-row").length };
      SKILL_GUIDE[first] = undefined;
      renderLoadout();
      const none = { role: loadoutGrid.children[0].dataset.role, rows: loadoutGrid.children[0].querySelectorAll(".guide-row").length };
      SKILL_GUIDE[first] = saved;
      renderLoadout();
      return { guideOk, cards, colors, partial, none, first };
    });
    assert(r.guideOk, "SKILL_GUIDE is incomplete");
    const bad = r.cards.filter((c) => !c.roleShown || !["OFFENSE", "DEFENSE", "MOBILITY", "UTILITY"].includes(c.role) || !c.bits || (c.hasGuide && (c.rows !== "DOES,EDGE,HOW,NOTE" || !c.rowsShown)));
    assert(!bad.length, "cards missing their role or guidance: " + JSON.stringify(bad));
    assert(r.cards.length === 6 && r.cards.every((c) => c.hasGuide), "every perk on the wall needs its guide: " + JSON.stringify(r.cards.map((c) => c.id)));
    assert(r.first === "heart", "the wall should start with Cyber Heart: " + r.first);
    assert(new Set(Object.values(r.colors)).size === Object.keys(r.colors).length && Object.keys(r.colors).length === 4, "roles are not colour-coded: " + JSON.stringify(r.colors));
    assert(r.partial.role === "UTILITY" && r.partial.rows === 1 && r.none.role === "UTILITY" && r.none.rows === 0, "missing guide not handled: " + JSON.stringify(r));
    // hovering a card puts its full guidance on the spec sheet
    await page.hover(`#loadout-grid .card[data-id="clock"]`);
    const spec = await page.evaluate(() => ({ name: loadoutSpec.querySelector(".spec-name").textContent, role: loadoutSpec.querySelector(".role-tag").textContent, rows: loadoutSpec.querySelectorAll(".guide-row").length }));
    assert(spec.name === "OVERCLOCK" && spec.role === "OFFENSE" && spec.rows === 4, "spec sheet does not follow the pointer (v3.6: Overclock, the weapon's perk, is OFFENSE): " + JSON.stringify(spec));
    assert(!problems.length, problems.join("; "));
    await context.close();

    // Phone: the posters are small, so the guidance is on the spec sheet of the tapped card
    const ph = await open(browser, url, devices["Pixel 7"]);
    await ph.page.evaluate(() => openLoadout());
    await ph.page.waitForTimeout(150);
    await ph.page.tap(`#loadout-grid .card[data-id="legs"]`);
    const p = await ph.page.evaluate(() => {
      const visible = (el) => !!el && el.offsetWidth > 0 && el.offsetHeight > 0;
      const b = loadoutSpec.getBoundingClientRect();
      return {
        roles: [...loadoutGrid.querySelectorAll(".role-tag")].filter(visible).length,
        name: loadoutSpec.querySelector(".spec-name").textContent,
        role: loadoutSpec.querySelector(".role-tag").textContent,
        rows: [...loadoutSpec.querySelectorAll(".guide-row span")].filter((s) => visible(s) && s.textContent).length,
        onScreen: b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth,
      };
    });
    assert(p.roles === 6 && p.name === "SERVO LEGS" && p.role === "MOBILITY" && p.rows === 4 && p.onScreen, "phone spec sheet: " + JSON.stringify(p));
    await ph.context.close();
  });

  await test("perk card art: every perk and the Repair Kit have their own picture on the loadout wall and the level-up, each IC's own weapons theirs on the weapon screen; co-op shows both ICs'; hardware.png is the fallback", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    const r = await page.evaluate(async () => {
      await new Promise((ok) => (IMG.cards.complete ? ok() : IMG.cards.addEventListener("load", ok)));
      const out = { sheet: [IMG.cards.naturalWidth, IMG.cards.naturalHeight], blank: [], edges: [], walls: {}, decks: {}, parts: {} };
      // every cell of the sheet has a picture in it, and empty first / last
      // columns (so a neighbouring cell never bleeds into a card's edge)
      const c = document.createElement("canvas");
      [c.width, c.height] = out.sheet;
      const g = c.getContext("2d");
      g.drawImage(IMG.cards, 0, 0);
      for (let i = 0; i < out.sheet[0] / 112; i++) {
        const d = g.getImageData(i * 112, 0, 112, 56).data;
        let n = 0;
        for (let k = 3; k < d.length; k += 4) n += d[k] > 200 ? 1 : 0;
        if (n < 112 * 56 * 0.08) out.blank.push(i);
        for (let y = 0; y < 56; y++) if (d[(y * 112) * 4 + 3] || d[(y * 112 + 111) * 4 + 3]) out.edges.push(`${i}@${y}`);
      }
      const art = (card) =>
        [...card.querySelectorAll(".hw-art")]
          .map((a) => {
            const s = getComputedStyle(a);
            return `${a.dataset.art} ${s.backgroundImage.split("/").pop().replace(/["')]/g, "")} ${s.backgroundPositionX} ${a.offsetWidth > 0 && a.offsetHeight > 0 ? "shown" : "hidden"}`;
          })
          .join(" + ");
      const all = [...UPGRADES, HEAL_CARD];
      // (v3.4: the weapons are on the WEAPON UPGRADE screen: each IC's primary
      // and special, both at once, and the supply cache)
      const weaponDeck = () => [...weaponChoices("overseer"), { id: "_cache", u: CACHE_CARD, weapon: true, rare: false, steps: 0 }];
      for (const ch of CHARACTER_ORDER) {
        player.char = ch;
        openLoadout();
        out.walls[ch] = Object.fromEntries([...loadoutGrid.children].map((card) => [card.dataset.id, art(card)]));
        out.parts[ch] = [...loadoutGrid.children].map((card) => card.querySelector(".hw-part").textContent);
        showLoadoutSpec(UPGRADES[0].id); // the spec sheet names the same part as the card
        out.parts[ch].push(loadoutSpec.querySelector(".spec-sub").textContent.startsWith(out.parts[ch][0] + " ·"));
        closeLoadout();
        levelUpEl.hidden = false; // (the deck is only laid out while a level-up is open)
        currentChoices = all.map((u) => ({ id: u.id, u, rare: false }));
        renderCards();
        out.decks[ch] = Object.fromEntries([...cardsEl.children].map((card) => [card.dataset.id, art(card)]));
        currentChoices = weaponDeck();
        renderCards();
        [...cardsEl.children].forEach((card) => (out.decks[ch][card.dataset.id] = art(card)));
        levelUpEl.hidden = true;
      }
      // co-op with two ICs: the weapon cards show both ICs' pictures (BOTH: each one's two); a skill's is one
      player.char = "paine";
      coop.seat = { char: "tetsu" };
      coopAddPlayer(false);
      currentChoices = [...weaponChoices("overseer"), { id: UPGRADES[0].id, u: UPGRADES[0], rare: false }];
      renderCards();
      out.coop = [...cardsEl.children].map((card) => [...card.querySelectorAll(".hw-art")].map((a) => a.dataset.art).join("+"));
      // the fallback: no sheet, or a sheet that failed to load
      const sheet = IMG.cards;
      delete IMG.cards;
      openLoadout();
      out.noSheet = [...loadoutGrid.children].map((card) => `${card.dataset.id}=${art(card)}${card.querySelector(".poster-art.is-fallback") ? " fallback" : ""}`);
      IMG.cards = new Image();
      await new Promise((ok) => {
        IMG.cards.onerror = ok;
        IMG.cards.src = "data:image/png;base64,AAAA";
      });
      renderLoadout();
      out.broken = [...loadoutGrid.children].map((card) => card.querySelector(".hw-art").dataset.art);
      IMG.cards = sheet;
      renderLoadout();
      out.restored = loadoutGrid.children[0].querySelector(".hw-art").dataset.art;
      closeLoadout();
      return out;
    });
    assert(r.sheet[0] === 21 * 112 && r.sheet[1] === 56 && !r.blank.length && !r.edges.length, "img/cards.png should be 21 filled cells of 112x56 with empty edge columns: " + JSON.stringify({ sheet: r.sheet, blank: r.blank, edges: r.edges.slice(0, 5) }));
    const cells = new Set();
    const cell = (a) => a.split(" ")[0];
    for (const ch of ["paine", "tetsu", "sudo"]) {
      const wall = Object.entries(r.walls[ch]);
      const deck = Object.entries(r.decks[ch]).filter(([id]) => id !== "_both"); // (BOTH shows the primary's and the special's)
      assert(wall.length === 6 && deck.length === 10, `${ch}: expected 6 loadout cards and 10 level-up / weapon cards (v3.6: 6 perks): ` + JSON.stringify({ wall: wall.length, deck: deck.length }));
      for (const [id, a] of [...wall, ...deck]) assert(/^cards:\d+ cards\.png \S+ shown$/.test(a), `${ch} ${id}: not its card art: ${a}`);
      assert(new Set(deck.filter(([id]) => id !== "_cache").map(([, a]) => a)).size === 9, `${ch}: two cards share a picture: ` + JSON.stringify(r.decks[ch]));
      assert(r.decks[ch]._cache === r.decks[ch]._heal, `${ch}: the supply cache wears the Repair Kit's art`);
      assert(r.decks[ch]._both === `${r.decks[ch].zap} + ${r.decks[ch].flame}`, `${ch}: BOTH should show the primary's and the special's art: ` + r.decks[ch]._both);
      for (const [id, a] of wall) assert(r.decks[ch][id] === a, `${ch} ${id}: the level-up and the loadout show different art`);
      deck.forEach(([, a]) => cells.add(cell(a)));
      assert(r.parts[ch].slice(0, 6).every((p) => p.length > 3) && r.parts[ch][6] === true, `${ch}: part numbers: ` + JSON.stringify(r.parts[ch]));
      assert(!("zap" in r.walls[ch]) && !("flame" in r.walls[ch]) && !("stomp" in r.walls[ch]), `${ch}: weapons or Shock Stomp on the loadout wall`);
    }
    for (const id of ["zap", "flame"]) assert(new Set(["paine", "tetsu", "sudo"].map((ch) => r.decks[ch][id])).size === 3, `each IC needs its own ${id} art: ` + JSON.stringify(["paine", "tetsu", "sudo"].map((ch) => r.decks[ch][id])));
    for (const id of ["heart", "legs", "magnet", "armor", "sink", "clock", "_heal"]) assert(r.decks.paine[id] === r.decks.tetsu[id] && r.decks.tetsu[id] === r.decks.sudo[id], `${id}: a shared perk should look the same for every IC`);
    // the first three ICs' decks use every cell of the sheet up to 16 once, but cell 8 (the retired Shock
    // Stomp card's art: v3.4 left it unused) and cells 6, 7 and 9 (the parked attack perks': v3.6); cells
    // 17-20 are Chrome's and Flyer's weapons
    const unused = ["cards:6", "cards:7", "cards:8", "cards:9"];
    assert(cells.size === 13 && !unused.some((c) => cells.has(c)), "every cell of the sheet (but the retired Shock Stomp's and the parked perks') should be used once: " + [...cells].join());
    const [zp, zt, fp, ft] = [r.decks.paine.zap, r.decks.tetsu.zap, r.decks.paine.flame, r.decks.tetsu.flame].map(cell);
    assert(r.coop[0] === `${zp}+${zt}` && r.coop[1] === `${fp}+${ft}` && r.coop[2] === `${zp}+${fp}+${zt}+${ft}` && !r.coop[3].includes("+"), "co-op cards: " + JSON.stringify(r.coop));
    assert(r.noSheet.every((s) => / hardware:\d+ hardware\.png \S+ shown fallback$/.test(s.replace(/^\w+=/, " "))), "no fallback to hardware.png: " + JSON.stringify(r.noSheet));
    const first = await page.evaluate(() => [UPGRADES[0].id, HARDWARE[UPGRADES[0].id].cell, CARD_ART[UPGRADES[0].id].art]);
    assert(r.noSheet[0].startsWith(`${first[0]}=hardware:${first[1]} `), "the fallback should use the HARDWARE cell: " + r.noSheet[0]);
    assert(r.broken.every((a) => a.startsWith("hardware:")) && r.restored === `cards:${first[2]}`, "a sheet that fails to load should fall back: " + JSON.stringify({ broken: r.broken, restored: r.restored }));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("XP pickups: RAM / NVMe / CPU by value, zip in with a stretch, sparkles, '+XP' and a combo-pitched, throttled chime", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    await spySynth(page);
    const r = await page.evaluate(() => {
      const kinds = [1, 3, 4, 9, 10, 40].map((v) => XP_TYPES[xpType(v)].id).join();
      gems.length = 0;
      [1, 5, 12].forEach((v) => spawnGem(player.x + 400, player.y, v));
      const spawned = gems.map((g) => XP_TYPES[g.type].id).join();
      // the art: 3 types x 4 frames, pre-rendered once
      const a = xpSprites();
      const sprites = { types: a.frames.length, frames: a.frames.every((f) => f.length === 4 && f.every((c) => c instanceof HTMLCanvasElement && c.width > 0)), cached: xpSprites().frames === a.frames, image: a.image, artReady: isReady(IMG.xpHardware) };
      // pull them in: each one zips to the player, faster and faster (RAM first, CPU last)
      const pc = centerOf(player);
      gems.forEach((g, i) => ((g.x = pc.x + 100 + 50 * i - 12), (g.y = pc.y - 12), (g.vx = g.vy = 0)));
      let gained = 0;
      const gain = gainXp;
      window.gainXp = (v) => {
        gained += v;
        gain(v);
      };
      updatePickups(1 / 60);
      const zipping = gems.every((g) => g.pulled && g.dx < -0.9 && g.speed > 300);
      render(performance.now() / 1000); // draws the stretched chips
      for (let i = 0; i < 40 && gems.length; i++) updatePickups(1 / 60);
      render(performance.now() / 1000);
      window.gainXp = gain;
      const sounds = window.__synth.filter(([n]) => n.startsWith("pickup")).map(([n]) => n);
      return { kinds, spawned, sprites, zipping, left: gems.length, gained, sounds, pops: xpFx.pops.length, flash: popups.some((p) => /^\+\d+ XP$/.test(p.text)) };
    });
    assert(r.kinds === "ram,ram,ssd,ssd,cpu,cpu" && r.spawned === "ram,ssd,cpu", "wrong hardware for the value: " + JSON.stringify(r));
    assert(r.sprites.types === 3 && r.sprites.frames && r.sprites.cached && !!r.sprites.image === r.sprites.artReady, "sprites not pre-rendered: " + JSON.stringify(r.sprites));
    assert(r.zipping && r.left === 0 && r.gained === 18, "chips were not pulled in and collected: " + JSON.stringify(r));
    assert(r.pops > 0 && r.flash, "no sparkle pop / +XP flash: " + JSON.stringify(r));
    assert(["pickupRam", "pickupSsd", "pickupCpu"].every((n) => r.sounds.includes(n)), "missing pickup sounds: " + JSON.stringify(r.sounds));
    // quick combos raise the pitch; a burst in one frame plays a single chime
    const c = await page.evaluate(() => {
      window.__synth.length = 0;
      xpFx.clock += 5; // a fresh combo
      const pc = centerOf(player);
      for (let i = 0; i < 4; i++) {
        spawnGem(pc.x, pc.y, 1);
        for (let k = 0; k < 6; k++) updatePickups(1 / 60); // 0.1 s apart
      }
      const rates = window.__synth.map(([, rate]) => rate);
      window.__synth.length = 0;
      for (let i = 0; i < 12; i++) spawnGem(pc.x, pc.y, 1);
      updatePickups(1 / 60);
      return { rates, burst: window.__synth.length, left: gems.length };
    });
    assert(c.rates.length === 4 && c.rates.every((x, i) => !i || x > c.rates[i - 1]), "combo pitch does not rise: " + JSON.stringify(c));
    assert(c.burst === 1 && c.left === 0, "pickup chimes not throttled: " + JSON.stringify(c));
    // the real art takes over once img/xp-hardware.png is registered
    const art = await page.evaluate(() => {
      const sheet = document.createElement("canvas");
      sheet.width = 128;
      sheet.height = 96;
      IMG.xpHardware = sheet;
      const withArt = xpSprites().image;
      delete IMG.xpHardware;
      return { withArt, fallback: !xpSprites().image };
    });
    assert(art.withArt && art.fallback, "xp-hardware.png is not picked up: " + JSON.stringify(art));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("XP pickups: 300 on screen stay fast (update + draw)", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    const r = await page.evaluate(async () => {
      window.gainXp = () => {}; // no level-ups while timing
      game.state = "paused"; // the main loop only renders; the frames below do the pickups
      gems.length = 0;
      const pc = centerOf(player);
      for (let i = 0; i < 400; i++) spawnGem(camera.x + 60 + (i % 50) * 36, camera.y + 200 + Math.floor(i / 50) * 70, [1, 1, 2, 5, 12][i % 5]);
      const spawned = gems.length;
      // a third of them flying at the player from far away
      gems.forEach((g, i) => {
        if (i % 3) return;
        g.pulled = true;
        g.x = pc.x + (i % 2 ? 1 : -1) * (700 + (i % 7) * 40);
      });
      // One timed update + draw per animation frame, so every frame gets
      // committed (and rasterized off the main thread) like in the game
      const times = [];
      for (let i = 0; i < 70; i++) {
        await new Promise((done) => requestAnimationFrame(done));
        const t0 = performance.now();
        updatePickups(1 / 60);
        ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
        ctx.save();
        ctx.translate(-camera.x, -camera.y);
        drawPickups(i / 60);
        ctx.restore();
        if (i >= 10) times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      return { spawned, left: gems.length, avg: times.reduce((a, b) => a + b, 0) / times.length, median: times[30], p90: times[54], worst: times[59] };
    });
    console.log(`       300 XP chips, update + draw per frame: avg ${r.avg.toFixed(2)} ms, median ${r.median.toFixed(2)} ms, p90 ${r.p90.toFixed(2)} ms, worst ${r.worst.toFixed(2)} ms (${r.left} chips left after 70 frames)`);
    assert(r.spawned === 300, "the chip cap is not 300: " + r.spawned);
    assert(r.avg < 8 && r.median < 4, "300 XP chips are too slow: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });
  await test("respec: refund every point and spend them again from the pause menu", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { loadout: ["magnet", "armor"] } });
    await page.evaluate(() => {
      upg.magnet = 4; // (+ Nano Armor's 1 from the loadout: 5 points)
      upg.zap = 2;
      computeStats();
      pauseGame();
    });
    await page.waitForTimeout(450);
    await page.click("#respec-btn");
    await page.click("#respec-reset");
    const before = await page.evaluate(() => ({ text: respecPoints.textContent, disabled: respecApply.disabled }));
    // put every point into Cyber Heart (max 5) and the rest into Servo Legs
    // (rows by skill: v3.4's respec lists only the skills on offer, and any you own)
    for (let i = 0; i < 7; i++) {
      const plusHeart = `#respec-list .respec-row[data-id="heart"] .respec-btn[data-d="1"]`;
      const plusLegs = `#respec-list .respec-row[data-id="legs"] .respec-btn[data-d="1"]`;
      const heartFull = await page.evaluate((sel) => document.querySelector(sel).disabled, plusHeart);
      const any = await page.evaluate(() => !respecApply.disabled);
      if (any) break;
      await page.click(heartFull ? plusLegs : plusHeart);
    }
    await page.click("#respec-apply");
    const r = await page.evaluate(() => ({ upg: { ...upg }, maxHp: stats.maxHp, hidden: respecEl.hidden, state: game.state, rows: [...respecList.querySelectorAll(".respec-name")].map((n) => n.textContent) }));
    // (v3.4: perks only: Magnet 4 + Nano Armor 1. The weapons keep their levels and aren't listed)
    assert(before.text.startsWith("5 / 5") && before.disabled, "respec reset: " + JSON.stringify(before));
    assert(r.hidden && r.state === "paused", "respec did not close: " + JSON.stringify(r));
    assert(r.upg.heart === 5 && !r.upg.magnet && !r.upg.armor && r.upg.zap === 2 && r.upg.flame === 1, "points not redistributed (or the weapons lost their levels): " + JSON.stringify(r.upg));
    assert(r.rows.length === 6 && !r.rows.includes("Cyber Bow") && !r.rows.includes("Flame On"), "the respec lists weapons: " + JSON.stringify(r.rows));
    await context.close();
  });

  await test("lives: dying rolls back to a backup twice, the third death ends the run", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { lives: 3 } }); // (v3.4: the LIVES setting; 1 is the default)
    const r = await page.evaluate(() => {
      const out = [];
      for (let life = 0; life < 3; life++) {
        player.hp = 0;
        update(1 / 60);
        const snap = { lives: game.lives, state: game.state, intro: intro.active, hidden: player.hidden };
        for (let i = 0; i < 60 * 4 && game.state === "playing"; i++) update(1 / 60);
        snap.after = { intro: intro.active, hp: player.hp, max: stats.maxHp, onGround: player.onGround };
        out.push(snap);
      }
      return { out, livesLost: game.livesLost, state: game.state };
    });
    const [a, b, c] = r.out;
    assert(a.lives === 2 && a.state === "playing" && a.intro, "first death: " + JSON.stringify(a));
    assert(!a.after.intro && a.after.hp === a.after.max && a.after.onGround, "did not redeploy: " + JSON.stringify(a.after));
    assert(b.lives === 1 && b.state === "playing", "second death: " + JSON.stringify(b));
    assert(c.lives === 0 && c.state === "over" && r.livesLost === 2, "third death: " + JSON.stringify(r));
    // a new run after dying spawns enemies again from the start
    const fresh = await page.evaluate(() => {
      startGame();
      skipIntro();
      for (let i = 0; i < 60 * 6; i++) update(1 / 60);
      return enemies.filter((e) => !e.dead).length;
    });
    assert(fresh > 0, "no enemies spawned in the run after a death");
    await context.close();
  });

  await test("pause menu: hot-swap the Individual Contributor mid-run, keeping levels and lives", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine" } });
    await page.evaluate(() => {
      upg.zap = 3;
      computeStats();
      game.lives = 2;
      player.hp = stats.maxHp / 2;
      pauseGame();
    });
    await page.waitForTimeout(450);
    const label = await page.evaluate(() => ({ text: document.getElementById("ic-label").textContent, cards: document.querySelectorAll(".char-card").length }));
    await page.click(".char-card:nth-child(2)");
    const r = await page.evaluate(() => ({ char: player.char, zap: lv("zap"), lives: game.lives, ratio: player.hp / stats.maxHp, max: stats.maxHp, saved: settings.character, state: game.state }));
    assert(label.cards === 5 && /INDIVIDUAL CONTRIBUTOR/.test(label.text), "no IC picker in pause (five ICs since v3.4): " + JSON.stringify(label));
    assert(r.char === "tetsu" && r.saved === "tetsu" && r.max === 150 && r.zap === 3 && r.lives === 2 && Math.abs(r.ratio - 0.5) < 0.02 && r.state === "paused", "hot-swap: " + JSON.stringify(r));
    await context.close();
  });

  await test("easter eggs talk in small neon notes on the left; the billboard blows kisses that heal", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    const r = await page.evaluate(() => {
      cinematic("All those moments...", 4);
      const notes = neonNotes.length;
      const letterbox = cinematicAmount();
      player.x = holo.x - 400;
      player.hp = 20;
      holo.kissCd = 0;
      let blown = 0;
      for (let i = 0; i < 60 * 5; i++) {
        update(1 / 60);
        blown = Math.max(blown, kisses.length);
      }
      return { notes, letterbox, blown, hp: player.hp };
    });
    assert(r.notes === 1 && r.letterbox === 0, "egg text should be a neon note, not a letterbox: " + JSON.stringify(r));
    assert(r.blown >= 3 && r.hp > 20, "billboard kisses: " + JSON.stringify(r));
    await context.close();
  });

  await test("v3.2 NPC art: the redrawn sheets load and are drawn (older sheets as fallbacks); THE LEGEND talks with legend2's 6 frames", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    const r = await page.evaluate(() => {
      const size = (n) => (isReady(IMG[n]) ? `${IMG[n].naturalWidth}x${IMG[n].naturalHeight}` : "missing");
      const out = { sizes: {}, defs: {} };
      ["legend2", "legendBust", "nullBoss2", "billboard2", "ninja2"].forEach((n) => (out.sizes[n] = size(n)));
      out.defs = { ninja: [ENEMY_TYPES.ninja.sheet.img, ENEMY_TYPES.ninja.sheet.fallback], nullptr: [BOSSES.nullptr.sheet.img, BOSSES.nullptr.fallback.img] };
      // which images a draw call hands to the canvas
      const drawn = (fn) => {
        const seen = new Set();
        const orig = ctx.drawImage;
        ctx.drawImage = function (img, ...rest) {
          seen.add(img);
          return orig.call(this, img, ...rest);
        };
        try {
          fn();
        } finally {
          ctx.drawImage = orig;
        }
        return seen;
      };
      // a fallback: the new sheet "fails to load", the older one is used
      const without = (name, fn) => {
        const keep = IMG[name];
        IMG[name] = new Image();
        try {
          return fn();
        } finally {
          IMG[name] = keep;
        }
      };
      out.billboard = drawn(() => drawBillboard(1)).has(IMG.billboard2);
      out.billboardOld = without("billboard2", () => drawn(() => drawBillboard(1)).has(IMG.billboard));
      out.null = nullImg() === IMG.nullBoss2;
      out.nullOld = without("nullBoss2", () => nullImg() === IMG.nullBoss);
      const n = spawnEnemy("ninja", player.x + 300, GROUND_Y - 92, { elite: false });
      n.hurt = n.stun = 0;
      out.ninja = drawn(() => drawEnemies(1)).has(IMG.ninja2);
      out.ninjaOld = without("ninja2", () => drawn(() => drawEnemies(1)).has(IMG.ninja));
      return out;
    });
    assert(r.sizes.legend2 === "576x96" && r.sizes.legendBust === "192x240" && r.sizes.nullBoss2 === "896x96", "sheet sizes: " + JSON.stringify(r.sizes));
    assert(r.sizes.billboard2 === "576x128" && r.sizes.ninja2 === "160x48", "sheet sizes: " + JSON.stringify(r.sizes));
    assert(r.defs.ninja.join() === "ninja2,ninja" && r.defs.nullptr.join() === "nullBoss2,nullBoss", "sheet defs: " + JSON.stringify(r.defs));
    assert(r.billboard && r.billboardOld && r.null && r.nullOld && r.ninja && r.ninjaOld, "drawn with the new sheets, else the old: " + JSON.stringify(r));
    // THE LEGEND: legend2.png, 6 frames wide; talking animates, done rests on frame 4 (the smirk)
    await page.evaluate(() => {
      progress.pending = 1;
      openLevelUp();
    });
    const legend = () =>
      page.evaluate(() => {
        const el = document.querySelector("#legend-levelup");
        const cs = getComputedStyle(el.querySelector(".legend-sprite"));
        const mood = ["neutral", "smirk", "skeptic"].find((m) => el.classList.contains("mood-" + m));
        return { talking: el.classList.contains("talking"), done: el.classList.contains("done"), mood, image: cs.backgroundImage, size: cs.backgroundSize, x: cs.backgroundPositionX, anim: cs.animationName };
      });
    const talking = await legend();
    await page.waitForFunction(() => document.querySelector("#legend-levelup").classList.contains("done"), null, { timeout: 8000 });
    const done = await legend();
    assert(talking.talking && /legend2\.png/.test(talking.image) && talking.size === "600% 100%" && /legend-talk/.test(talking.anim), "talking legend: " + JSON.stringify(talking));
    // at rest he wears the line's mood (narrator.js): idle, the smirk (frame 4) or the raised eyebrow (frame 5)
    const rest = { neutral: "0%", smirk: "80%", skeptic: "100%" }[done.mood];
    assert(done.done && /legend2\.png/.test(done.image) && done.x === rest && !/legend-talk|legend-blink/.test(done.anim), "legend at rest: " + JSON.stringify(done));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // ------------------------------------------------ THE LEGEND, narrator ---
  await test("THE LEGEND: every card the level-up can offer has a line for its level, accurate to the stats; ids are unique, stable and well-formed", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    const r = await page.evaluate(() => {
      const missing = [];
      const ids = Object.keys(LEGEND_LINES);
      // every IC's primary / special weapon at every level (the weapon screen), every skill, the heal card
      CHARACTER_ORDER.forEach((ch) => {
        player.char = ch;
        [...WEAPONS, ...UPGRADES].forEach((u) => {
          const max = upgradeInfo(u).max;
          for (let owned = 0; owned < max; owned++) {
            [false, true].forEach((rare) => {
              if (rare && max - owned < RARE_STEP) return;
              upg[u.id] = owned;
              const id = narrator.skillId(u.id, narrator.cardLevel({ id: u.id, u, rare }));
              if (!LEGEND_LINES[id]) missing.push(id);
            });
          }
          for (let level = 1; level <= max; level++) if (!LEGEND_LINES[narrator.skillId(u.id, level)]) missing.push(narrator.skillId(u.id, level));
          if (LEGEND_LINES[narrator.skillId(u.id, max + 1)]) missing.push("past max: " + u.id);
        });
      });
      player.char = "paine";
      Object.keys(upg).forEach((k) => delete upg[k]);
      upg.zap = upg.flame = 1;
      if (!LEGEND_LINES[narrator.skillId("_heal", 1)]) missing.push("heal");
      // the reactions: offers, rerolls, picks, loadout, respec, the world
      const groups = ["legend.open", "legend.open.rare", "legend.open.milestone", "legend.open.heal", "legend.open.hurt", "legend.open.max", "legend.reroll", "legend.reroll.none", "legend.reroll.last", "legend.pick", "legend.pick.rare", "legend.pick.max", "legend.pick.new", "legend.pick.heal", "legend.loadout.open", "legend.loadout.add", "legend.loadout.swap", "legend.loadout.remove", "legend.loadout.ready", "legend.respec.open", "legend.respec.reset", "legend.respec.apply", "legend.hint.hold", "legend.run", "legend.intro.menu", "legend.weapon.open.overseer", "legend.weapon.open.nullptr", "legend.weapon.open.crate", "legend.weapon.open.maxed", "legend.weapon.pick", "legend.weapon.both", "legend.weapon.cache", "legend.crate.first", "legend.lives.null"];
      const sizes = {};
      groups.forEach((g) => (sizes[g] = narrator.group(g).length));
      const texts = ids.map((id) => LEGEND_LINES[id].text);
      const bad = ids.filter((id) => !/^legend(\.[a-z_]+)+\.\d+$/.test(id) || !LEGEND_MOODS.includes(LEGEND_LINES[id].mood) || narrator.text(id).includes("{"));
      const long = ids.filter((id) => !id.startsWith("legend.intro") && narrator.text(id).length > 92);
      const dupes = texts.filter((t, i) => texts.indexOf(t) !== i);
      // ids are stable (voice files are named after them): spot checks
      const stable = {
        "legend.skill.paine.zap.3": "25% faster",
        "legend.skill.tetsu.zap.7": "Every second swing",
        "legend.skill.sudo.flame.6": "3s", // (v3.4: 0.5 s longer at every level; the id stays)
        "legend.skill.armor.5": "40%",
        "legend.open.rare.1": "rare card",
        "legend.intro.menu.1": "The corps own the city",
      };
      const unstable = Object.entries(stable).filter(([id, bit]) => !LEGEND_LINES[id] || !LEGEND_LINES[id].text.includes(bit));
      // the numbers he quotes are the game's (stats at that level)
      const at = (ch, levels) => {
        player.char = ch;
        Object.keys(upg).forEach((k) => delete upg[k]);
        Object.assign(upg, { zap: 1, flame: 1 }, levels);
        computeStats();
        return stats;
      };
      const checks = {
        bowDraw: at("paine", { zap: 4 }).bow.draw === 0.4 && at("paine", { zap: 3 }).bow.draw === 0.5,
        bowBleed: at("paine", { zap: 6 }).bow.bleedTime === 6 && at("paine", { zap: 5 }).bow.bleedTime === 4,
        flameCost: Math.round(at("paine", { flame: 3 }).heatwave.cost) === 30 && Math.round(at("paine", { flame: 2 }).heatwave.cost) === 36,
        dashCost: Math.round(at("tetsu", { flame: 3 }).dash.cost) === 26 && Math.round(at("tetsu", { flame: 2 }).dash.cost) === 35,
        guard: at("tetsu", { flame: 4 }).dash.guard === 3.2,
        reflect: at("tetsu", { zap: 5 }).blade.reflect && !at("tetsu", { zap: 4 }).blade.reflect,
        dilation: at("sudo", {}).dilation.duration === 2.5 && at("sudo", { flame: 4 }).dilation.duration === 2.5 && at("sudo", { flame: 6 }).dilation.duration === 3,
        dilationCost: Math.round(at("sudo", { flame: 3 }).dilation.cost) === 22 && Math.round(at("sudo", { flame: 2 }).dilation.cost) === 30,
        dilationHit: Math.abs(at("sudo", { flame: 5 }).dilation.dmgMul - 1.72) < 1e-9,
        em: at("sudo", { zap: 7 }).em.damage === 9 && stats.em.pellets * stats.em.damage === 81 && at("sudo", { zap: 2 }).em.damage === 6 && stats.em.pellets * stats.em.damage === 30 && at("sudo", { zap: 3 }).em.pellets === 7 && at("sudo", { zap: 6 }).em.pellets === 9 && stats.em.cooldown === 0.6 && at("sudo", { zap: 5 }).em.range === 800,
        chain: at("paine", { chain: 6 }).chain.jumps + 1 === 7 && stats.chain.damage === 18 && stats.chain.cooldown === 1,
        missile: at("paine", { missile: 6 }).missile.damage === 24 && stats.missile.cooldown === 1.3,
        maxed: at("paine", { armor: 5, legs: 5, magnet: 5, clock: 5, sink: 5 }) && Math.abs(stats.armorMul / (1 - CHARACTERS.paine.armor) - 0.6) < 1e-9 && Math.abs(stats.magnetMul - 3) < 1e-9 && Math.abs(stats.cdMul - 0.65) < 1e-9 && Math.abs(stats.heatGainMul - 2.25) < 1e-9,
        heal: narrator.text("legend.skill.heal.1").includes(`${REPAIR_HEAL} HP`) && HEAL_CARD.desc[0].includes(`${REPAIR_HEAL} HP`),
      };
      at("paine", {});
      return { n: ids.length, missing, sizes, bad, long, dupes, unstable, checks };
    });
    assert(r.n >= 150 && !r.missing.length, "cards without a line: " + JSON.stringify(r.missing));
    assert(Object.values(r.sizes).every((n) => n >= 1) && r.sizes["legend.open"] >= 8 && r.sizes["legend.pick"] >= 6 && r.sizes["legend.reroll"] >= 4, "too few variants: " + JSON.stringify(r.sizes));
    assert(!r.bad.length && !r.long.length && !r.dupes.length && !r.unstable.length, "line ids / texts: " + JSON.stringify({ bad: r.bad, long: r.long, dupes: r.dupes, unstable: r.unstable }));
    assert(Object.values(r.checks).every(Boolean), "a line quotes a number the game doesn't use: " + JSON.stringify(r.checks));
    await context.close();
  });

  await test("THE LEGEND on the level-up: narrator:line events (with ids) on open, hover / focus (debounced) and pick; the voice hook plays only manifest ids at the SFX volume", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    await page.evaluate(() => {
      window.__lines = [];
      window.__voice = [];
      document.addEventListener("narrator:line", (e) => __lines.push(e.detail));
      NARRATOR_VOICE.player = (id, src, volume) => __voice.push({ id, src, volume });
      NARRATOR_VOICE.enabled = true; // ...but nothing is in the manifest yet
      progress.pending = 1;
      openLevelUp();
    });
    const open1 = await page.evaluate(() => ({ lines: __lines.slice(), bubble: document.querySelector("#legend-levelup .legend-line").textContent, focused: document.activeElement === cardsEl.firstElementChild }));
    // sweep the mouse over all three cards: one explanation, for the card it stops on
    for (let i = 0; i < 3; i++) {
      const box = await page.locator("#cards .card").nth(i).boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(40);
    }
    await page.waitForFunction(() => __lines.some((l) => l.context.event === "focus"), null, { timeout: 6000 });
    await page.waitForTimeout(600);
    const hover = await page.evaluate(() => ({ focus: __lines.filter((l) => l.context.event === "focus"), third: currentChoices[2].id, level: narrator.cardLevel(currentChoices[2]) }));
    // the keyboard: an arrow key moves the focus, he explains that card
    await page.mouse.move(5, 5);
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => __lines.filter((l) => l.context.event === "focus").length >= 2, null, { timeout: 6000 });
    const key = await page.evaluate(() => {
      const l = __lines.filter((x) => x.context.event === "focus").pop();
      return { line: l, focused: [...cardsEl.children].indexOf(document.activeElement), ids: currentChoices.map((c) => c.id), bubble: document.querySelector("#legend-levelup .legend-line").textContent };
    });
    // the pick: a reaction, and the manifest decides what gets voiced
    const pick = await page.evaluate(() => {
      // (every pick line: the first pick of a session is the surge's)
      NARRATOR_VOICE.manifest = new Set(Object.keys(LEGEND_LINES).filter((id) => id.startsWith("legend.pick.")));
      SoundSystem.volume.sfx = 0.5;
      levelUpShownAt = -1e9;
      chooseUpgrade(1);
      const line = __lines[__lines.length - 1];
      return { line, voice: __voice.slice() };
    });
    await page.waitForTimeout(700);
    const after = await page.evaluate(() => {
      const valid = __lines.every((l) => LEGEND_LINES[l.id] && l.text && LEGEND_MOODS.includes(l.mood) && l.context && l.context.screen);
      NARRATOR_VOICE.enabled = false; // switched off: nothing plays, even for a manifest id
      narrator.say("legend.pick.1", null, { el: levelUpLegend, force: true, priority: 9 });
      return { state: game.state, voice: __voice.length, valid };
    });
    assert(open1.lines.length === 1 && /^legend\.open\./.test(open1.lines[0].id) && open1.lines[0].context.event === "open" && open1.bubble.includes(open1.lines[0].text) && open1.focused, "no reaction to the offer: " + JSON.stringify(open1));
    assert(hover.focus.length === 1 && hover.focus[0].context.card === hover.third && hover.focus[0].context.how === "hover" && hover.focus[0].id.endsWith("." + hover.level), "hover sweep should explain only the last card: " + JSON.stringify(hover));
    assert(key.line.context.how === "focus" && key.line.context.card === key.ids[key.focused] && key.bubble.includes(key.line.text), "keyboard focus explanation: " + JSON.stringify(key));
    assert(/^legend\.pick/.test(pick.line.id) && pick.line.context.event === "pick", "no pick reaction: " + JSON.stringify(pick.line));
    assert(pick.voice.length === 1 && pick.voice[0].id === pick.line.id && pick.voice[0].src === `sound/voice/legend/${pick.line.id}.ogg` && Math.abs(pick.voice[0].volume - 0.9 * 0.25) < 1e-6, "voice hook: " + JSON.stringify(pick.voice));
    assert(after.state === "playing" && after.voice === 1 && after.valid, "after the pick: " + JSON.stringify(after));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("THE LEGEND on a phone: a long press explains a card without installing it; a tap still installs; the hint shows once", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
    await startRun(page);
    await page.evaluate(() => {
      window.__lines = [];
      document.addEventListener("narrator:line", (e) => __lines.push(e.detail));
      progress.pending = 1;
      openLevelUp();
      levelUpShownAt = -1e9;
    });
    await page.waitForTimeout(3000); // the reaction, then the hint
    const hint = await page.evaluate(() => __lines.map((l) => l.id));
    await page.evaluate(() => {
      const card = cardsEl.children[1];
      const b = card.getBoundingClientRect();
      const at = { pointerType: "touch", bubbles: true, clientX: b.x + b.width / 2, clientY: b.y + b.height / 2 };
      card.dispatchEvent(new PointerEvent("pointerdown", at));
      setTimeout(() => {
        card.dispatchEvent(new PointerEvent("pointerup", at));
        card.click(); // the click that ends a long press
      }, 500);
    });
    await page.waitForTimeout(800);
    const held = await page.evaluate(() => ({ state: game.state, focus: __lines.filter((l) => l.context.event === "focus"), card: currentChoices[1].id }));
    const box = await page.locator("#cards .card").nth(0).boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(800);
    const tapped = await page.evaluate(() => ({ state: game.state, pick: __lines.some((l) => l.context.event === "pick") }));
    // a second level-up: no second hint
    await page.evaluate(() => {
      progress.pending = 1;
      openLevelUp();
    });
    await page.waitForTimeout(3500);
    const hints = await page.evaluate(() => __lines.filter((l) => l.id.startsWith("legend.hint")).length);
    assert(hint.length === 2 && /^legend\.open/.test(hint[0]) && hint[1] === "legend.hint.hold.1", "the reaction, then the touch hint: " + JSON.stringify(hint));
    assert(held.state === "levelup" && held.focus.length === 1 && held.focus[0].context.card === held.card && held.focus[0].context.how === "hold", "long press: " + JSON.stringify(held));
    assert(tapped.state === "playing" && tapped.pick, "a tap should still install: " + JSON.stringify(tapped));
    assert(hints === 1, "the touch hint should show once: " + hints);
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("THE LEGEND's bubble: every line fits at desktop and phone sizes, and the bubble keeps one size (the cards never shift)", async () => {
    const views = [
      ["desktop", { viewport: { width: 1280, height: 720 } }],
      ["phone landscape", { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true }],
      ["phone portrait", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
    ];
    for (const [name, opts] of views) {
      const { context, page, problems } = await open(browser, url, opts);
      await startRun(page);
      const fit = (screen) =>
        page.evaluate((screen) => {
          const el = { levelup: levelUpLegend, loadout: loadoutLegend, respec: respecLegend }[screen];
          const family = { levelup: /^legend\.(open|reroll|pick|hint|skill)\./, loadout: /^legend\.(loadout\.|skill\.[a-z_.]+\.1$)/, respec: /^legend\.respec\./ }[screen];
          const panel = el.closest(".levelup-panel");
          const sizes = new Set();
          const over = [];
          Object.keys(LEGEND_LINES)
            .filter((id) => family.test(id))
            .forEach((id) => {
              narrator.type(el, narrator.text(id), "smirk", true);
              const bubble = el.querySelector(".legend-bubble");
              const r = el.getBoundingClientRect();
              sizes.add(Math.round(r.height));
              if (bubble.scrollWidth > bubble.clientWidth + 1 || bubble.scrollHeight > bubble.clientHeight + 1 || panel.scrollHeight > panel.clientHeight + 1 || r.right > innerWidth + 1) over.push(id);
            });
          return { sizes: [...sizes], over };
        }, screen);
      await page.evaluate(() => {
        progress.pending = 1;
        openLevelUp();
      });
      const levelup = await fit("levelup");
      await page.evaluate(() => {
        levelUpEl.hidden = true;
        setState("menu");
        openLoadout();
      });
      const loadout = await fit("loadout");
      await page.evaluate(() => {
        loadoutEl.hidden = true;
        startGame();
        skipIntro();
        pauseGame();
        openRespec();
      });
      const respec = await fit("respec");
      const all = { levelup, loadout, respec };
      Object.entries(all).forEach(([screen, f]) => assert(!f.over.length && f.sizes.length === 1, `${name} ${screen}: lines overflow or resize the bubble: ` + JSON.stringify(f)));
      assert(!problems.length, problems.join("; "));
      await context.close();
    }
  });

  await test("THE LEGEND sets the scene: the v3.2 backstory on the menu, a line when the hero lands, the loadout and respec talk; lose lines fit what ended the run", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    const menu = await page.evaluate(() => {
      window.__lines = [];
      document.addEventListener("narrator:line", (e) => __lines.push(e.detail));
      const before = document.getElementById("overlay-text").textContent;
      setState("menu");
      return { before, text: document.getElementById("overlay-text").textContent, line: __lines[0], intro: narrator.text("legend.intro.menu.1") };
    });
    // the loadout: an opening line, then reactions to picks
    const loadout = await page.evaluate(() => {
      openLoadout();
      const opened = __lines[__lines.length - 1].id;
      const card = [...loadoutGrid.children].find((c) => c.getAttribute("aria-pressed") === "false");
      card.click();
      const toggled = __lines[__lines.length - 1].id;
      const first = [...loadoutGrid.children].find((c) => c.dataset.id === UPGRADES[0].id); // (v3.4: the first skill; no weapons on the wall)
      return { opened, toggled, zapDesc: first.querySelector(".card-desc").textContent, zapFull: descAt(UPGRADES[0], 1) };
    });
    // the drop: his line lands as a neon note with the hero
    await page.click("#drop-btn");
    await page.evaluate(() => {
      director.firstSpawn = 1e9;
      for (let i = 0; i < 60 * 5 && intro.active; i++) update(1 / 60);
    });
    const drop = await page.evaluate(() => ({ intro: intro.active, note: neonNotes.some((n) => n.legend && n.text.startsWith("THE LEGEND: ")), line: __lines.filter((l) => /^legend\.run\./.test(l.id)).length }));
    // respec: he talks on the panel; the apply line lands in the pause menu
    const respec = await page.evaluate(() => {
      upg.magnet = 2;
      pauseGame();
      openRespec();
      const opened = __lines[__lines.length - 1].id;
      document.getElementById("respec-apply").click();
      const applied = __lines[__lines.length - 1].id;
      return { opened, applied, shown: document.getElementById("overlay-text").textContent === narrator.text(applied) };
    });
    // the end: no goat jokes unless the goat did it (C9)
    const lose = await page.evaluate(() => {
      const out = {};
      const run = (boss) => {
        game.boss = boss ? { type: boss, dead: false, hp: 1, maxHp: 2 } : null;
        director.stage = boss === "goat" ? STAGE.goat : boss === "nullptr" ? STAGE.nullptr : STAGE.overseer;
        weather.amount = 0;
        showGameOver();
        return document.getElementById("overlay-text").textContent;
      };
      out.overseer = run("overseer");
      out.none = run(null);
      out.goat = run("goat");
      return out;
    });
    assert(menu.before === menu.intro && menu.text === menu.intro && /corps own the city/.test(menu.text) && /Demon Goat/.test(menu.text) && menu.line.id === "legend.intro.menu.1", "menu backstory: " + JSON.stringify(menu));
    assert(/^legend\.loadout\.open\.\d$/.test(loadout.opened) && /^legend\.loadout\.(add|ready|swap)\.\d$/.test(loadout.toggled), "loadout lines: " + JSON.stringify(loadout));
    assert(loadout.zapDesc === loadout.zapFull, "the first loadout card should say what it does: " + JSON.stringify(loadout));
    assert(!drop.intro && drop.note && drop.line === 1, "run start line: " + JSON.stringify(drop));
    assert(/^legend\.respec\.open\.\d$/.test(respec.opened) && /^legend\.respec\.apply\.\d$/.test(respec.applied) && respec.shown, "respec lines: " + JSON.stringify(respec));
    assert(!/goat/i.test(lose.overseer) && !/goat/i.test(lose.none) && /goat/i.test(lose.goat), "lose lines: " + JSON.stringify(lose));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("THE LEGEND // LINK: his cam feed and the LINK panel on the level-up, loadout and respec, sized and on screen on desktop and phones; the older sheet stands in if legend2.png fails", async () => {
    const views = [
      ["desktop", { viewport: { width: 1280, height: 720 } }, 60],
      ["phone landscape", { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true }, 30],
      ["phone portrait", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, 30],
    ];
    for (const [name, opts, minCam] of views) {
      const { context, page, problems } = await open(browser, url, opts);
      await startRun(page);
      const panel = (screen) =>
        page.evaluate((screen) => {
          const el = { levelup: levelUpLegend, loadout: loadoutLegend, respec: respecLegend }[screen];
          const cam = el.querySelector(".legend-cam");
          const sprite = cam && cam.querySelector(".legend-sprite");
          const bubble = el.querySelector(".legend-bubble");
          const r = (x) => x.getBoundingClientRect();
          const c = r(cam);
          const s = r(sprite);
          const b = r(bubble);
          const inside = (a, o) => a.left >= o.left - 1 && a.right <= o.right + 1 && a.top >= o.top - 1 && a.bottom <= o.bottom + 1;
          const view = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
          return {
            cam: [Math.round(c.width), Math.round(c.height)],
            spriteInCam: inside(s, c) && s.width > 0,
            onScreen: inside(c, view) && inside(b, view),
            side: c.right <= b.left + 1 || c.bottom <= b.top + 1, // the feed beside (or above) the panel
            head: bubble.querySelector("b").textContent,
            link: getComputedStyle(bubble.querySelector(".legend-link")).display !== "none",
            pins: /repeating-linear-gradient/.test(getComputedStyle(bubble, "::after").backgroundImage),
            scan: /linear-gradient/.test(getComputedStyle(cam, "::after").backgroundImage),
            image: getComputedStyle(sprite).backgroundImage,
          };
        }, screen);
      await page.evaluate(() => {
        progress.pending = 1;
        openLevelUp();
      });
      const levelup = await panel("levelup");
      await page.evaluate(() => {
        levelUpEl.hidden = true;
        setState("menu");
        openLoadout();
      });
      const loadout = await panel("loadout");
      await page.evaluate(() => {
        loadoutEl.hidden = true;
        startGame();
        skipIntro();
        pauseGame();
        openRespec();
      });
      const respec = await panel("respec");
      // legend2.png fails: the older 5-frame sheet (legend.png) stands in
      const old = await page.evaluate(() => {
        IMG.legend2.dispatchEvent(new Event("error"));
        const cs = getComputedStyle(respecLegend.querySelector(".legend-sprite"));
        return { v1: document.body.classList.contains("legend-v1"), image: cs.backgroundImage, size: cs.backgroundSize };
      });
      Object.entries({ levelup, loadout, respec }).forEach(([screen, p]) => {
        assert(p.cam[0] >= minCam && p.cam[1] >= minCam && p.spriteInCam && p.onScreen && p.side, `${name} ${screen}: the cam feed: ` + JSON.stringify(p));
        assert(/^THE LEGEND/.test(p.head) && /\/\/ LINK/.test(p.head) && p.link && p.pins && p.scan && /legend2\.png/.test(p.image), `${name} ${screen}: the LINK panel: ` + JSON.stringify(p));
      });
      assert(old.v1 && /img\/legend\.png/.test(old.image) && old.size === "500% 100%", `${name}: the older sheet should stand in: ` + JSON.stringify(old));
      assert(!problems.length, problems.join("; "));
      await context.close();
    }
  });

  await test("THE LEGEND's cold open: once a session his bust hails you over the city (three short beats, the menu keeps its one-liner); any key, click or tap skips it and still works; it fits phones and falls back to his talking head", async () => {
    // desktop: it plays over the dimmed menu without taking focus or input
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await page.waitForFunction(() => legendIntro.active && document.querySelector("#legend-intro .legend-line").textContent.length > 0, null, { timeout: 3000 });
    await page.waitForTimeout(900); // (he slides in)
    const shown = await page.evaluate(() => {
      const el = document.getElementById("legend-intro");
      const bust = el.querySelector(".li-bust");
      const b = bust.getBoundingClientRect();
      const stage = document.getElementById("game").getBoundingClientRect();
      return {
        visible: !el.hidden && el.classList.contains("li-in"),
        dimmed: document.body.classList.contains("legend-intro-on"),
        bust: [bust.naturalWidth, bust.naturalHeight, Math.round(b.width), Math.round(b.height)],
        bustIn: b.left >= stage.left - 1 && b.right <= stage.right + 1 && b.bottom <= stage.bottom + 1 && b.top >= stage.top - 1,
        line: el.querySelector(".legend-line").textContent,
        beat1: narrator.text("legend.intro.cold.1"),
        menu: document.getElementById("overlay-text").textContent === narrator.text("legend.intro.menu.1"),
        focus: document.activeElement === overlayBtn,
        inert: getComputedStyle(el).pointerEvents === "none",
        beats: narrator.group("legend.intro.cold").map((id) => narrator.text(id)),
      };
    });
    // a real click on Start goes through it: the loadout opens and the show stops
    await page.click("#overlay-btn");
    await page.waitForTimeout(600);
    const clicked = await page.evaluate(() => ({ loadout: !loadoutEl.hidden, active: legendIntro.active, hidden: document.getElementById("legend-intro").hidden, dimmed: document.body.classList.contains("legend-intro-on") }));
    // the same session: a reload doesn't play it again
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(900);
    const again = await page.evaluate(() => ({ played: legendIntro.played, active: legendIntro.active, hidden: document.getElementById("legend-intro").hidden }));
    assert(shown.visible && shown.dimmed && shown.inert && shown.menu && shown.focus, "the cold open: " + JSON.stringify(shown));
    assert(shown.bust.join() === "192,240,384,480" && shown.bustIn, "his bust at 2x on a 720p stage: " + JSON.stringify(shown.bust));
    assert(shown.beats.length === 3 && shown.beats.every((t) => t.length <= 80) && shown.line.includes(shown.beat1), "three short beats: " + JSON.stringify(shown));
    assert(clicked.loadout && !clicked.active && clicked.hidden && !clicked.dimmed, "a click goes through and ends it: " + JSON.stringify(clicked));
    assert(again.played && !again.active && again.hidden, "once a session: " + JSON.stringify(again));
    assert(!problems.length, problems.join("; "));
    await context.close();

    // a key skips it and still does its job (Enter on the focused Start); left alone it plays all three beats and ends by itself
    {
      const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
      await page.waitForFunction(() => legendIntro.active, null, { timeout: 3000 });
      await page.keyboard.press("Enter");
      await page.waitForTimeout(500);
      const keyed = await page.evaluate(() => ({ loadout: !loadoutEl.hidden, active: legendIntro.active, hidden: document.getElementById("legend-intro").hidden }));
      assert(keyed.loadout && !keyed.active && keyed.hidden, "a key skips it and still works: " + JSON.stringify(keyed));
      await context.close();
    }
    {
      const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
      await page.evaluate(() => {
        window.__lines = [];
        document.addEventListener("narrator:line", (e) => __lines.push(e.detail));
        LEGEND_INTRO.hold = () => 40; // (fast beats)
      });
      await page.waitForFunction(() => document.getElementById("legend-intro").hidden && !legendIntro.active, null, { timeout: 9000 });
      const ended = await page.evaluate(() => ({ ids: __lines.map((l) => l.id), events: __lines.map((l) => l.context.event), state: game.state, overlay: !overlay.hidden, dimmed: document.body.classList.contains("legend-intro-on") }));
      assert(ended.ids.includes("legend.intro.cold.3") && ended.events.every((e) => e === "cold-open") && ended.state === "menu" && ended.overlay && !ended.dimmed, "it ends by itself: " + JSON.stringify(ended));
      await context.close();
    }

    // phones: every beat fits his panel, on screen; a tap skips it and reaches the menu; the talking head stands in for a missing bust
    for (const [name, viewport] of [["phone landscape", { width: 844, height: 390 }], ["phone portrait", { width: 390, height: 844 }]]) {
      const { context, page, problems } = await open(browser, url, { viewport, isMobile: true, hasTouch: true });
      await page.waitForFunction(() => legendIntro.active, null, { timeout: 3000 });
      await page.waitForTimeout(900);
      const fit = await page.evaluate(() => {
        const el = document.getElementById("legend-intro");
        const bubble = el.querySelector(".legend-bubble");
        const art = el.querySelector(".li-bust").getBoundingClientRect();
        const inView = (r) => r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
        const over = narrator.group("legend.intro.cold").filter((id) => {
          narrator.type(el, narrator.text(id), "smirk", true);
          return bubble.scrollHeight > bubble.clientHeight + 1 || bubble.scrollWidth > bubble.clientWidth + 1 || !inView(bubble.getBoundingClientRect());
        });
        const b = bubble.getBoundingClientRect();
        const apart = b.bottom <= art.top + 1 || b.left >= art.right - 1; // the panel doesn't cover his face
        return { over, art: inView(art) && art.width >= 192, apart, scroll: document.documentElement.scrollWidth <= innerWidth };
      });
      const fallback = await page.evaluate(() => {
        legendIntro.bust.dispatchEvent(new Event("error"));
        const el = document.getElementById("legend-intro");
        const head = el.querySelector(".li-art .legend-sprite");
        const r = head.getBoundingClientRect();
        return { noBust: el.classList.contains("no-bust"), bustShown: getComputedStyle(el.querySelector(".li-bust")).display !== "none", head: [Math.round(r.width), Math.round(r.height)], image: getComputedStyle(head).backgroundImage };
      });
      const tile = await page.locator(".char-card").nth(1).boundingBox();
      await page.touchscreen.tap(tile.x + tile.width / 2, tile.y + tile.height / 2);
      await page.waitForTimeout(500);
      const tapped = await page.evaluate(() => ({ active: legendIntro.active, hidden: document.getElementById("legend-intro").hidden, picked: settings.character, want: CHARACTER_ORDER[1] }));
      assert(!fit.over.length && fit.art && fit.apart && fit.scroll, `${name}: the cold open fits: ` + JSON.stringify(fit));
      assert(fallback.noBust && !fallback.bustShown && fallback.head[0] >= 96 && fallback.head[0] === fallback.head[1] && /legend2\.png/.test(fallback.image), `${name}: his talking head stands in: ` + JSON.stringify(fallback));
      assert(!tapped.active && tapped.hidden && tapped.picked === tapped.want, `${name}: a tap skips it and picks the IC: ` + JSON.stringify(tapped));
      assert(!problems.length, problems.join("; "));
      await context.close();
    }
  });

  await test("THE LEGEND's v3.3 lines: data cores, the surge, milestones, each IC's own kit (level-up and loadout) and run lines; nothing describes the old looks", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    const r = await page.evaluate(() => {
      const out = { groups: {} };
      const lines = [];
      document.addEventListener("narrator:line", (e) => lines.push(e.detail));
      const last = () => lines[lines.length - 1];
      const groups = ["legend.intro.cold", "legend.open.core", "legend.open.core.overseer", "legend.open.core.nullptr", "legend.pick.surge", "legend.pick.milestone"];
      CHARACTER_ORDER.forEach((ch) => groups.push(`legend.run.${ch}`, `legend.loadout.own.${ch}`, `legend.pick.own.${ch}.zap`, `legend.pick.own.${ch}.flame`));
      groups.forEach((g) => (out.groups[g] = narrator.group(g).length));
      const open = () => {
        progress.pending = 1;
        openLevelUp();
        return last();
      };
      const pick = (c) => {
        currentChoices[0] = c;
        chooseUpgrade(0, true);
        return last();
      };
      const card = (id) => {
        const u = UPGRADES.find((x) => x.id === id);
        return { id, u, rare: false, steps: cardSteps(u, false) };
      };
      // the first pick of a session explains the surge (as a note too); later ones don't
      upg.heart = 1;
      open();
      out.first = pick(card("heart"));
      out.firstNote = neonNotes.some((n) => n.legend && n.text.includes(out.first.text));
      open();
      out.second = pick(card("heart"));
      // a boss down: the next offer is its data core's; the one after isn't
      game.bossesDefeated = 1;
      out.coreOverseer = open().id;
      pick(card("legs"));
      out.after = open().id;
      pick(card("legs"));
      game.bossesDefeated = 2;
      out.coreNull = open().id;
      pick(card("magnet"));
      // a milestone's pick
      progress.level = MILESTONE_EVERY * 3 - 1;
      open();
      out.milestone = pick(card("magnet")).id;
      // the IC's own kit: Tetsu's blades, on the weapon screen (v3.4) (no max reaction in the way)
      const random = Math.random;
      Math.random = () => 0;
      try {
        switchCharacter("tetsu");
        upg.zap = 2;
        progress.level = 5;
        open();
        out.own = pick({ id: "zap", u: WEAPON.zap, weapon: true, rare: false, steps: 2 }).id;
        // ...and each IC's run line
        out.run = CHARACTER_ORDER.map((ch) => {
          switchCharacter(ch);
          narrator.runStart();
          return last().id;
        });
        // the weapon screen (v3.4: your own kit is upgraded only there) can open with a line about that IC
        switchCharacter("sudo");
        queueWeaponUpgrade("crate");
        openWeaponUpgrade();
        out.loadout = last().id;
        chooseUpgrade(0, true);
      } finally {
        Math.random = random;
      }
      levelUpEl.hidden = true;
      setState("menu");
      // no text the player sees describes the old looks
      const texts = [
        ...Object.values(LEGEND_LINES).map((l) => l.text),
        ...Object.values(CHARACTERS).flatMap((ch) => [ch.name, ch.title || "", ch.lore, ch.passive, JSON.stringify(ch.profile), JSON.stringify(ch.quotes), ch.primary.name, ...ch.primary.desc, ch.special.name, ...ch.special.desc]),
        ...Object.values(BOSSES).flatMap((b) => [b.intro, b.desc, b.lore, ...b.taunts]),
        ...Object.values(ENEMY_TYPES).flatMap((e) => [e.desc, e.lore]),
        ...HUMOR.tips,
        ...LEVEL.signs.filter((s) => s.text !== "WAKE UP, SAMURAI").map((s) => s.text), // (that sign is the owner's homage easter egg)
        CITY_TICKER,
        document.body.innerText,
      ];
      out.old = texts.filter((t) => /widow|hoodie|helmet|single optic|visor|EM projector|laptop|samurai|kiroshi|round glasses|blond/i.test(t)).map((t) => t.slice(0, 80));
      // the level-up heal he and the tips quote is the game's
      const heal = Math.round(LEVEL_UP_HEAL * 100) + "%";
      out.heal = narrator.group("legend.pick.surge").every((id) => narrator.text(id).includes(heal)) && HUMOR.tips.some((t) => t.includes("heals " + heal));
      return out;
    });
    assert(Object.values(r.groups).every((n) => n >= 2) && r.groups["legend.intro.cold"] === 3, "v3.3 line groups: " + JSON.stringify(r.groups));
    assert(/^legend\.pick\.surge\.\d$/.test(r.first.id) && r.firstNote && !/surge/.test(r.second.id), "the surge line, once: " + JSON.stringify([r.first, r.second.id]));
    assert(/^legend\.open\.core\.overseer\.\d$/.test(r.coreOverseer) && !/core/.test(r.after) && /^legend\.open\.core\.nullptr\.\d$/.test(r.coreNull), "data core lines: " + JSON.stringify(r));
    assert(/^legend\.pick\.milestone\.\d$/.test(r.milestone) && /^legend\.pick\.own\.tetsu\.zap\.\d$/.test(r.own), "milestone and own-kit picks: " + JSON.stringify(r));
    assert(r.run.length === 5 && r.run.every((id, i) => id === `legend.run.${["paine", "tetsu", "sudo", "chrome", "flyer"][i]}.1`) && /^legend\.loadout\.own\.sudo\.\d$/.test(r.loadout), "run and loadout lines: " + JSON.stringify(r));
    assert(!r.old.length, "text describing the old looks: " + JSON.stringify(r.old));
    assert(r.heal, "the surge lines and the tip should quote the level-up heal (LEVEL_UP_HEAL)");
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("city height bands: arriving in a new band names it once a session in a small neon note (bands relative to GROUND_Y and WORLD_TOP); never where you land or during a landing", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    const r = await page.evaluate(() => {
      const out = {};
      const span = GROUND_Y - WORLD_TOP;
      out.order = CITY_ZONES.every((z, i) => i === 0 || z.from > CITY_ZONES[i - 1].from) && CITY_ZONES[0].from === 0;
      out.ends = [cityZoneAt(GROUND_Y).id, cityZoneAt(WORLD_TOP).id];
      out.mid = CITY_ZONES.map((z) => cityZoneAt(GROUND_Y - (z.from + 0.01) * span).id).join();
      out.ids = CITY_ZONES.map((z) => z.id).join();
      out.fields = CITY_ZONES.every((z) => z.id && z.name && z.note && /^#/.test(z.color) && `${z.name} // ${z.note}`.length <= 60);
      // every band has somewhere to stand (static platforms)
      const still = platforms.filter((p) => !p.ax && !p.ay);
      out.used = CITY_ZONES.map((z) => still.filter((p) => cityZoneAt(p.y).id === z.id).length);
      const stand = (p) => {
        neonNotes.length = 0;
        player.x = p.x + Math.min(40, p.w / 3);
        player.y = p.y - player.h - 1;
        player.vy = 0;
        player.footY = undefined; // (a teleport, not a dive: since v3.6 the Ghost in the Shell dive counts from the last ground under you, secrets.js, and its notes would hold the band's back)
        for (let i = 0; i < 30; i++) update(1 / 60);
        return neonNotes.filter((n) => n.zone).map((n) => n.zone);
      };
      const on = (id) => still.find((p) => cityZoneAt(p.y).id === id);
      // where you are when the run starts (the street) is no news
      neonNotes.length = 0;
      for (let i = 0; i < 20; i++) update(1 / 60);
      out.start = neonNotes.filter((n) => n.zone).length;
      out.up = stand(on("rooftops"));
      out.top = stand(on("skylanes"));
      out.again = stand(on("rooftops"));
      out.stacks = stand(on("stacks"));
      out.street = stand({ x: player.x, y: GROUND_Y, w: 200 });
      // a landing is never an arrival
      startIntro("drop");
      out.landing = stand(on("stacks"));
      return out;
    });
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(500);
    await startRun(page);
    const session = await page.evaluate(() => {
      for (let i = 0; i < 10; i++) update(1 / 60); // (on the street first: then the roof is an arrival)
      neonNotes.length = 0;
      const p = platforms.find((x) => !x.ax && !x.ay && cityZoneAt(x.y).id === "rooftops");
      player.x = p.x + 40;
      player.y = p.y - player.h - 1;
      player.vy = 0;
      for (let i = 0; i < 30; i++) update(1 / 60);
      return neonNotes.filter((n) => n.zone).length;
    });
    assert(r.order && r.ends.join() === "street,skylanes" && r.mid === r.ids && r.fields, "the bands: " + JSON.stringify(r));
    assert(r.used.every((n) => n >= 1), "every band has floors: " + JSON.stringify(r.used));
    assert(r.start === 0 && r.up.join() === "rooftops" && r.top.join() === "skylanes" && !r.again.length && r.stacks.join() === "stacks" && r.street.join() === "street", "arrivals: " + JSON.stringify(r));
    assert(!r.landing.length && session === 0, "no notes for a landing or twice a session: " + JSON.stringify({ landing: r.landing, session }));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("level-up text: rare one-line passives add up both levels; co-op's primary weapon card describes both ICs", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    const r = await page.evaluate(() => {
      const u = (id) => UPGRADES.find((x) => x.id === id);
      // (a multi-line perk: the parked Orbit Shards, v3.6: none on offer has more than one line now)
      const out = { armor: describe(u("armor"), 2), heart: describe(u("heart"), 2), sink: describe(u("sink"), 2), orbit: describe(PARKED_PERKS.find((x) => x.id === "orbit"), 2) };
      coop.seat = { char: "tetsu" };
      coopAddPlayer(false);
      currentChoices = [{ id: "zap", u: WEAPON.zap, weapon: true, rare: false, steps: 1 }]; // (v3.4: on the weapon screen)
      renderCards();
      out.name = cardsEl.children[0].querySelector(".card-name").textContent;
      out.desc = cardsEl.children[0].querySelector(".card-desc").textContent;
      return out;
    });
    assert(r.armor === "Take 16% less damage." && r.heart === "Max HP +40 and heal 40." && r.sink === "Earn 50% more heat; your special costs less.", "rare passives: " + JSON.stringify(r));
    assert(r.orbit === "A neon shard circles you, slicing enemies. + +1 shard.", "multi-line perks keep both lines: " + JSON.stringify(r));
    assert(r.name === "Cyber Bow + Twin Monoblades" && /^PAINE: \+5 arrow damage\. TETSU: \+3 slash damage\.$/.test(r.desc), "co-op primary card: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
    // the loadout wall: every IC's guide lines fit on one line, on a laptop and a 1080p screen
    for (const viewport of [{ width: 1280, height: 720 }, { width: 1920, height: 1080 }]) {
      const v = await open(browser, url, { viewport });
      const cut = await v.page.evaluate(() => {
        const out = [];
        CHARACTER_ORDER.forEach((ch) => {
          settings.character = ch; // (the loadout shows the IC picked for the next run)
          openLoadout();
          loadoutGrid.querySelectorAll(".guide-row span").forEach((s) => {
            if (s.scrollHeight > s.clientHeight + 1 || s.scrollWidth > s.clientWidth + 1) out.push(`${ch} ${s.closest(".card").dataset.id}: ${s.textContent}`);
          });
          closeLoadout();
        });
        settings.character = "paine";
        return out;
      });
      assert(!cut.length, `guide lines cut off at ${viewport.width}px: ` + JSON.stringify(cut));
      await v.context.close();
    }
  });

  // ------------------------------------------- v3.3 progression ----
  await test("level-up pacing: a growing XP curve (about a dozen level-ups a run), every 4th level a milestone of rare cards, a 20% heal and a surge on every level-up, a boss's DATA CORE is one more level", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", loadout: ["legs", "magnet"] } });
    const r = await page.evaluate(() => {
      const out = {};
      // the curve: each level needs more XP than the last, and the step keeps growing a little (a curve, not a wall)
      const need = [];
      for (let n = 1; n <= 20; n++) need.push(xpForLevel(n));
      const steps = need.slice(1).map((x, i) => x - need[i]);
      out.curve = { first: need[0], growing: steps.every((d, i) => d > 0 && (!i || d >= steps[i - 1])), gentle: Math.max(...steps) <= 3 * Math.min(...steps) };
      // the XP of a v3.2-sized winning run (~1400) buys about a dozen level-ups (v3.2: ~28)
      let level = 1;
      for (let xp = 1400; xp >= xpForLevel(level); level++) xp -= xpForLevel(level);
      out.levelAt1400 = level;
      // level 4 is a milestone: every card rare (+2 levels since v3.6, +3 before), the title and THE LEGEND say so
      // (NULL's RARE CACHE, picked up just before, keeps for the next level-up: this one was all rare anyway)
      window.__lines = [];
      document.addEventListener("narrator:line", (e) => __lines.push(e.detail.id));
      progress.rareCache = true;
      progress.level = 3;
      progress.xp = 0;
      gainXp(xpForLevel(3));
      update(1 / 60);
      out.milestone = { state: game.state, level: progress.level, title: document.getElementById("levelup-title").textContent, rare: currentChoices.length === 3 && currentChoices.every((c) => c.rare && c.steps === 2), line: __lines[__lines.length - 1] };
      // the pick: back in the fight with a surge (the crowd shoved off, bullets burned, a moment untouchable) and a 20% heal
      const pc = centerOf(player);
      const e = spawnEnemy("crawler", player.x + 140, GROUND_Y - ENEMY_TYPES.crawler.h);
      e.hp = e.maxHp = 999;
      enemyShots.push({ x: pc.x - 150, y: pc.y, vx: 50, vy: 0, r: 10, damage: 10, kind: "laser", angle: 0, life: 4 });
      player.hp = 30;
      player.invuln = 0;
      const id = currentChoices[0].id;
      chooseUpgrade(0, true);
      out.pick = { state: game.state, level: lv(id), hp: player.hp, max: stats.maxHp, shoved: e.kbX > 300 && e.knockT > 0, dmg: 999 - e.hp, shots: enemyShots.length, invuln: player.invuln, banner: game.banner && game.banner.text, cacheKept: progress.rareCache };
      // level 5: the cache makes every card rare, and is spent
      gainXp(xpForLevel(progress.level));
      update(1 / 60);
      out.cache = { level: progress.level, rare: currentChoices.every((c) => c.rare) };
      chooseUpgrade(0, true);
      out.cache.spent = !progress.rareCache;
      // the Overseer's DATA CORE: one chip worth the rest of the level
      const left = xpForLevel(progress.level) - progress.xp;
      const gems0 = gems.length;
      overseerDefeated({ x: player.x + 300, y: GROUND_Y - 300, w: 200, h: 200 });
      const core = gems[gems.length - 1];
      out.core = { dropped: gems.length === gems0 + 1, value: core && core.value, left };
      const level0 = progress.level;
      Object.assign(core, { x: player.x, y: player.y + 40, vx: 0, vy: 0 });
      for (let i = 0; i < 30 && game.state === "playing"; i++) update(1 / 60);
      out.core.levelUp = game.state === "levelup" && progress.level === level0 + 1;
      return out;
    });
    assert(r.curve.first >= 10 && r.curve.growing && r.curve.gentle, "the XP curve should grow steadily: " + JSON.stringify(r.curve));
    assert(r.levelAt1400 >= 12 && r.levelAt1400 <= 16, "a v3.2-sized run should reach about level 14: " + r.levelAt1400);
    assert(r.milestone.state === "levelup" && r.milestone.level === 4 && /MILESTONE/.test(r.milestone.title) && r.milestone.rare && /^legend\.open\.milestone\.\d$/.test(r.milestone.line), "milestone: " + JSON.stringify(r.milestone));
    assert(r.pick.state === "playing" && r.pick.level >= 2 && r.pick.hp >= 30 + Math.round(r.pick.max * 0.2), "pick / heal: " + JSON.stringify(r.pick));
    assert(r.pick.shoved && r.pick.dmg === 0 && r.pick.shots === 0 && r.pick.invuln >= 0.9 && /MILESTONE/.test(r.pick.banner), "surge: " + JSON.stringify(r.pick));
    assert(r.pick.cacheKept && r.cache.level === 5 && r.cache.rare && r.cache.spent, "rare cache: " + JSON.stringify({ pick: r.pick, cache: r.cache }));
    assert(r.core.dropped && r.core.value === r.core.left && r.core.levelUp, "the Overseer's data core: " + JSON.stringify(r.core));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // ------------------------------------------ IC-exclusive weapons ----
  // Each IC's primary and special weapon belong to that IC only: no other IC
  // may ever see them on a card or in THE LEGEND's lines. v3.4: they are not
  // skills any more: never on a level-up card, the loadout wall or the respec;
  // they're upgraded on the WEAPON UPGRADE screen, which shows the IC's own.
  const OWN_SKILLS = `
    window.__own = (ic) => [CHARACTERS[ic].primary.name, CHARACTERS[ic].special.name];
    window.__foreign = (ic, text) => CHARACTER_ORDER.filter((x) => x !== ic).flatMap(__own).filter((name) => text.includes(name));
    window.__anyWeapon = (text) => CHARACTER_ORDER.flatMap(__own).filter((name) => text.includes(name));
  `;

  await test("IC-exclusive weapons on the menu: the loadout wall is skills only, its Heat Sink names the picked IC's resource, THE LEGEND explains the picked IC's own weapons (also right after a run as another IC), and the wall re-renders when the pick changes", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await page.evaluate(OWN_SKILLS);
    const r = await page.evaluate(() => {
      const out = {};
      // the v3.3 bug: the last run was Paine's (player.char), the menu has another IC picked
      player.char = "paine";
      CHARACTER_ORDER.forEach((ic) => {
        pickIC(ic);
        openLoadout();
        const card = (id) => loadoutGrid.querySelector(`.card[data-id="${id}"]`);
        out[ic] = {
          weapons: ["zap", "flame", "stomp"].filter((id) => card(id)),
          named: __anyWeapon([...loadoutGrid.children].map((c) => c.textContent).join(" ")),
          foreign: __foreign(ic, loadoutEl.textContent),
          legend: narrator.text(narrator.skillId("zap", 1)),
          legendFlame: narrator.text(narrator.skillId("flame", 1)),
          sink: card("sink") ? card("sink").querySelector(".card-desc").textContent : null, // (v3.4: not offered to Chrome: no resource)
        };
        closeLoadout();
      });
      // the wall follows a pick made while it's open (Heat Sink: heat -> RAM)
      pickIC("paine");
      openLoadout();
      pickIC("sudo");
      out.live = { sink: loadoutGrid.querySelector('.card[data-id="sink"] .card-desc').textContent, foreign: __foreign("sudo", loadoutEl.textContent) };
      closeLoadout();
      pickIC("paine");
      return out;
    });
    for (const ic of ["paine", "tetsu", "sudo"]) {
      const x = r[ic];
      const own = await page.evaluate((ic) => __own(ic), ic);
      assert(!x.weapons.length && !x.named.length, `${ic}'s loadout wall shows weapons: ` + JSON.stringify(x));
      assert(!x.foreign.length, `${ic}'s loadout mentions: ` + x.foreign.join(", "));
      assert(x.legend.startsWith(own[0]) && x.legendFlame.startsWith(own[1]), `THE LEGEND explains another IC's weapon to ${ic}: ` + JSON.stringify(x));
      assert(x.sink.includes({ paine: "heat", tetsu: "focus", sudo: "RAM" }[ic]), `${ic}'s Heat Sink names another resource: ` + x.sink);
    }
    assert(r.live.sink.includes("RAM") && !r.live.foreign.length, "the open loadout did not follow the pick: " + JSON.stringify(r.live));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("IC-exclusive weapons in a run: level-up offers never hold a weapon, the weapon screen, a hot-swap and co-op's shared cards show each player's own IC's weapons, the respec keeps them out", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await page.evaluate(OWN_SKILLS);
    const solo = {};
    for (const ic of ["paine", "tetsu", "sudo"]) {
      await startRun(page, { settings: { character: ic, loadout: ["legs", "magnet"] } });
      solo[ic] = await page.evaluate((ic) => {
        const bad = [];
        // many offers, rare ones too (NULL's cache), each rendered as the level-up shows it
        for (let i = 0; i < 150; i++) {
          progress.rareCache = i % 3 === 0;
          currentChoices = rollChoices();
          renderCards();
          bad.push(...__anyWeapon(cardsEl.textContent), ...currentChoices.filter((c) => ["zap", "flame", "stomp"].includes(c.id)).map((c) => c.id));
        }
        progress.rareCache = false;
        // every weapon screen names this IC's own weapons, and no one else's
        ["overseer", "nullptr", "crate"].forEach((source) => {
          currentChoices = weaponChoices(source);
          renderCards();
          bad.push(...__foreign(ic, cardsEl.textContent));
          currentChoices.forEach((c, k) => {
            const name = cardsEl.children[k].querySelector(".card-name").textContent;
            if (c.id === "zap" && name !== __own(ic)[0]) bad.push(name);
            if (c.id === "flame" && name !== __own(ic)[1]) bad.push(name);
          });
        });
        return bad;
      }, ic);
    }
    // hot-swap mid-run (Paine -> Sudo): the weapon screen and THE LEGEND are Sudo's; the respec has no weapons
    await startRun(page, { settings: { character: "paine", loadout: ["legs", "magnet"] } });
    const swap = await page.evaluate(() => {
      pauseGame();
      switchCharacter("sudo");
      openRespec();
      const respec = respecList.textContent;
      closeRespec();
      resumeGame();
      queueWeaponUpgrade("crate");
      update(1 / 60);
      return { char: player.char, state: game.state, names: [...cardsEl.querySelectorAll(".card-name")].map((n) => n.textContent), foreign: __foreign("sudo", cardsEl.textContent + respec), respecWeapons: __anyWeapon(respec), legend: narrator.text(narrator.skillId("zap", 3)) };
    });
    // co-op: Paine and Tetsu share one weapon card that names each player's own weapon; player 2 swaps to Sudo
    const coopR = await page.evaluate(() => {
      chooseUpgrade(0, true);
      switchCharacter("paine"); // (player 1 back to Paine)
      coop.seat = { char: "tetsu" };
      coopAddPlayer(false);
      const card = () => {
        currentChoices = [{ id: "zap", u: WEAPON.zap, weapon: true, rare: false, steps: 2 }];
        renderCards();
        const c = cardsEl.children[0];
        return { name: c.querySelector(".card-name").textContent, desc: c.querySelector(".card-desc").textContent, tag: c.querySelector(".hw-tag").textContent };
      };
      const out = { both: card() };
      withPlayer(coop.players[1], () => switchCharacter("sudo"));
      out.swapped = card();
      out.respec = (openRespec(), __anyWeapon(respecList.textContent));
      closeRespec();
      // the install: each player sees their own weapon's name over their head
      game.state = "levelup";
      popups.length = 0;
      chooseUpgrade(0, true);
      out.popups = popups.map((p) => p.text);
      return out;
    });
    for (const ic of ["paine", "tetsu", "sudo"]) assert(!solo[ic].length, `${ic}'s level-up offered a weapon, or a weapon screen another IC's: ` + [...new Set(solo[ic])].join(", "));
    assert(swap.char === "sudo" && swap.state === "levelup" && swap.names.join() === "EMP Blaster,Time Dilation" && !swap.foreign.length && !swap.respecWeapons.length && swap.legend.startsWith("Seven pellets"), "after a hot-swap: " + JSON.stringify(swap));
    assert(coopR.both.name === "Cyber Bow + Twin Monoblades" && /^PAINE: .*TETSU: /.test(coopR.both.desc) && coopR.both.tag === "PRIMARY WEAPON +2", "co-op card: " + JSON.stringify(coopR.both));
    assert(coopR.swapped.name === "Cyber Bow + EMP Blaster" && /^PAINE: .*SUDO: /.test(coopR.swapped.desc) && !/Monoblade/.test(coopR.swapped.desc), "co-op card after player 2's hot-swap: " + JSON.stringify(coopR.swapped));
    assert(!coopR.respec.length, "the co-op respec lists weapons: " + coopR.respec);
    assert(coopR.popups.includes("CYBER BOW +2") && coopR.popups.includes("EMP BLASTER +2"), "each player's own install popup: " + JSON.stringify(coopR.popups));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("the camera follows the player up to the rooftops", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    const r = await page.evaluate(() => {
      const roof = platforms.reduce((a, b) => (b.y < a.y ? b : a));
      player.x = roof.x + 40;
      player.y = roof.y - player.h - 1;
      player.vy = 0;
      for (let i = 0; i < 180; i++) update(1 / 60);
      return { camY: camera.y, onRoof: player.standingOn === roof, top: WORLD_TOP };
    });
    assert(r.onRoof, "player did not land on the highest rooftop");
    assert(r.camY < -300 && r.camY >= r.top, "camera did not follow up: " + r.camY);
    await context.close();
  });

  // ------------------------------------------------------ Performance mode ----
  // A heavy scene for the Performance mode tests: Hackerman's Time Dilation
  // with code rain and glitch fields, a glitched crowd, rain, the
  // billboard in view, a hurt flash and plenty of particles
  function setupHeavyScene() {
    window.gainXp = () => {};
    player.x = holo.x - 300;
    camera.x = clamp(player.x - W / 2, 0, WORLD_W - W);
    upg.zap = 7;
    upg.flame = 6;
    computeStats();
    weather.raining = true;
    weather.timer = 1e9;
    for (let i = 0; i < 24; i++) {
      const type = ["crawler", "drone", "reaper", "enforcer"][i % 4];
      const def = ENEMY_TYPES[type];
      const e = spawnEnemy(type, player.x + (i % 2 ? 1 : -1) * (200 + i * 30), def.walker ? GROUND_Y - def.h : camera.y + 200 + (i % 5) * 80);
      e.hp = e.maxHp = 1e6;
    }
    window.__heavyTick = (i) => {
      weather.amount = 1;
      player.hp = stats.maxHp;
      player.heat = 100;
      if (!(player.dilation > 0)) {
        player.specialCd = 0;
        input.specialQueued = true;
      }
      game.hurtFlash = 0.4;
      enemies.forEach((e) => (e.glitchT = 0.5));
      if (i % 3 === 0) burst(player.x, player.y, 40, "#19f5ff", 400);
      if (i % 10 === 0) {
        player.glitchCd = 0;
        systemGlitch(player.x + 300, player.y);
      }
    };
  }

  await test("Performance mode: the setting persists, applies live (render size, effects) and leaves a picked resolution alone", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    const read = () =>
      page.evaluate(() => ({
        on: perfMode(),
        canvas: canvas.width,
        body: document.body.classList.contains("perf-mode"),
        pressed: document.querySelector('[data-setting="perfMode"][aria-pressed="true"]').dataset.value,
        saved: JSON.parse(localStorage.getItem("cp2d77-settings") || "{}").perfMode,
        hint: document.getElementById("display-hint").textContent,
        particles: particles.length,
      }));
    let r = await read();
    assert(!r.on && r.canvas === 1280 && !r.body && r.pressed === "false", "off by default: " + JSON.stringify(r));
    // Mid-run, from the pause menu
    await startRun(page, { settings: { character: "sudo" } });
    await page.evaluate(() => {
      for (let i = 0; i < 12; i++) burst(player.x, player.y, 30, "#19f5ff", 400);
      pauseGame();
    });
    const before = (await read()).particles;
    await page.click('[data-setting="perfMode"][data-value="true"]');
    r = await read();
    assert(r.on && r.body && r.pressed === "true" && r.saved === true, "did not switch on: " + JSON.stringify(r));
    assert(r.canvas === 858, "Auto in Performance mode should render at 2/3 (858 px wide): " + r.canvas);
    assert(/Performance mode/.test(r.hint) && /720p/.test(r.hint), "the display hint does not explain it: " + r.hint);
    assert(before > 200 && r.particles <= 90, `particles not trimmed: ${before} -> ${r.particles}`);
    // fewer particles per burst from now on, under a lower cap
    const caps = await page.evaluate(() => {
      particles.length = 0;
      burst(0, 0, 20, "#fff", 100);
      const one = particles.length;
      for (let i = 0; i < 20; i++) burst(0, 0, 30, "#fff", 100);
      return { one, max: particles.length };
    });
    assert(caps.one === 10 && caps.max === 90, "Performance mode particle budget: " + JSON.stringify(caps));
    // It survives a reload
    await page.reload();
    await page.waitForTimeout(300);
    r = await read();
    assert(r.on && r.canvas === 858 && r.body && r.pressed === "true", "not restored after a reload: " + JSON.stringify(r));
    // A resolution you pick wins (Performance mode only lowers Auto)
    await page.selectOption("#resolution", "1600x900");
    r = await read();
    assert(r.on && r.canvas === 1600, "Performance mode fought the picked resolution: " + JSON.stringify(r));
    await page.selectOption("#resolution", "auto");
    await page.click('[data-setting="perfMode"][data-value="false"]');
    r = await read();
    assert(!r.on && r.canvas === 1280 && !r.body && r.saved === false && /1080p/.test(r.hint), "did not switch off: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("Performance mode: slow frames suggest it once; fast frames never do", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    const r = await page.evaluate(() => {
      // feed the monitor synthetic frame times (as its rAF loop does); each
      // feed starts after a pause, which starts the 5 s window over
      let clock = performance.now() + 1e6;
      const feed = (ms, seconds) => {
        let shown = perfHintSample((clock += 1000));
        for (let i = 0; i < (seconds * 1000) / ms; i++) shown = perfHintSample((clock += ms)) || shown;
        return shown;
      };
      settings.perfHintShown = false;
      game.toast = null;
      const fast = feed(16.7, 8);
      const slowFor3s = feed(30, 3);
      const slow = feed(30, 5.5);
      const toast = game.toast && game.toast.text;
      const saved = JSON.parse(localStorage.getItem("cp2d77-settings")).perfHintShown;
      game.toast = null;
      const again = feed(40, 12);
      settings.perfHintShown = false;
      settings.perfMode = true; // already on: no tip
      const whenOn = feed(40, 12);
      settings.perfMode = false;
      return { fast, slowFor3s, slow, toast, saved, again, whenOn };
    });
    assert(!r.fast && !r.slowFor3s, "tip shown too early: " + JSON.stringify(r));
    assert(r.slow && /PERFORMANCE MODE/.test(r.toast) && r.saved === true, "no tip after 5 s of slow frames: " + JSON.stringify(r));
    assert(!r.again && !r.whenOn, "the tip should show once, and never with Performance mode on: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("Performance mode: a heavy scene makes far fewer expensive canvas calls (no radial gradients, fewer particles)", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "sudo", autoFire: true } });
    await page.evaluate(`(${setupHeavyScene})()`);
    const run = (perf) =>
      page.evaluate((perf) => {
        setPerfMode(perf);
        const frame = (i) => {
          __heavyTick(i);
          update(1 / 60);
          render(game.time);
        };
        for (let i = 0; i < 40; i++) frame(i); // warm the sprite caches
        const counts = { radial: 0, linear: 0, drawImage: 0, fillText: 0, canvases: 0, particles: 0 };
        const P = CanvasRenderingContext2D.prototype;
        const wrap = (name, key) => {
          const orig = P[name];
          P[name] = function () {
            counts[key]++;
            return orig.apply(this, arguments);
          };
          return () => (P[name] = orig);
        };
        const undo = [wrap("createRadialGradient", "radial"), wrap("createLinearGradient", "linear"), wrap("drawImage", "drawImage"), wrap("fillText", "fillText")];
        const createEl = document.createElement;
        document.createElement = function (tag) {
          if (String(tag).toLowerCase() === "canvas") counts.canvases++;
          return createEl.apply(this, arguments);
        };
        const frames = 30;
        for (let i = 40; i < 40 + frames; i++) {
          frame(i);
          counts.particles = Math.max(counts.particles, particles.length);
        }
        undo.forEach((u) => u());
        document.createElement = createEl;
        ["linear", "drawImage", "fillText"].forEach((k) => (counts[k] = Math.round((counts[k] / frames) * 10) / 10)); // per frame (radial, canvases: totals)
        counts.dilation = player.dilation > 0;
        counts.glitched = enemies.filter((e) => e.glitchT > 0).length;
        return counts;
      }, perf);
    const normal = await run(false);
    const perf = await run(true);
    console.log(`       30 frames, normal: ${JSON.stringify(normal)}\n       30 frames, Performance mode: ${JSON.stringify(perf)}`);
    assert(normal.dilation && perf.dilation && normal.glitched > 10, "the scene is not heavy: " + JSON.stringify({ normal, perf }));
    assert(normal.radial >= 30, "the normal scene should draw its gradient overlays every frame: " + JSON.stringify(normal));
    // (a cache fill for a glow colour or a tinted frame seen for the first time is fine)
    assert(perf.radial <= 1 && perf.linear === 0 && perf.canvases <= 6, "Performance mode still makes gradients or canvases every frame: " + JSON.stringify(perf));
    assert(perf.particles <= 90 && normal.particles > 150, "particle caps: " + JSON.stringify({ normal: normal.particles, perf: perf.particles }));
    assert(perf.drawImage < normal.drawImage * 0.75, "Performance mode should draw far fewer images: " + JSON.stringify({ normal: normal.drawImage, perf: perf.drawImage }));
    assert(perf.fillText < normal.fillText, "Performance mode should draw less text (shorter code rain): " + JSON.stringify({ normal: normal.fillText, perf: perf.fillText }));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("Performance mode: frame-time sanity for the heavy scene in both modes", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "sudo", autoFire: true } });
    await page.evaluate(`(${setupHeavyScene})()`);
    const run = (perf) =>
      page.evaluate(async (perf) => {
        window.frame = () => {}; // the test drives every frame itself
        setPerfMode(perf);
        const times = [];
        for (let i = 0; i < 70; i++) {
          await new Promise((done) => requestAnimationFrame(done));
          __heavyTick(i);
          const t0 = performance.now();
          update(1 / 60);
          render(t0 / 1000);
          ctx.getImageData(0, 0, 1, 1); // make it rasterize now, so the pixels count too
          if (i >= 10) times.push(performance.now() - t0);
        }
        times.sort((a, b) => a - b);
        return { avg: times.reduce((a, b) => a + b, 0) / times.length, median: times[30], p90: times[54], canvas: canvas.width };
      }, perf);
    const normal = await run(false);
    const perf = await run(true);
    const f = (r) => `avg ${r.avg.toFixed(1)} ms, median ${r.median.toFixed(1)} ms, p90 ${r.p90.toFixed(1)} ms at ${r.canvas}px`;
    console.log(`       heavy scene, update + render + raster: normal ${f(normal)}; Performance mode ${f(perf)}`);
    assert(normal.avg < 150 && normal.median < 120, "the heavy scene is far too slow: " + JSON.stringify(normal));
    assert(perf.avg < 100 && perf.median < 80, "the heavy scene is far too slow in Performance mode: " + JSON.stringify(perf));
    assert(perf.median < normal.median * 1.25 + 5, "Performance mode should not be slower: " + JSON.stringify({ normal, perf }));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // ------------------------------------------- Font and display settings ----
  await test("the bundled font: no internet request, and canvas text waits for it (document.fonts)", async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    const remote = [];
    page.on("request", (r) => r.url().startsWith(url) || remote.push(r.url()));
    // Note what every document.fonts.ready (the neon sign caches wait on it) saw
    await page.addInitScript(() => {
      const ready = Object.getOwnPropertyDescriptor(FontFaceSet.prototype, "ready");
      Object.defineProperty(FontFaceSet.prototype, "ready", {
        get() {
          return ready.get.call(this).then((v) => ((window.__fontsAtReady = window.__fontsAtReady || []).push([...this].map((f) => f.status).join()), v));
        },
      });
    });
    await page.goto(url, { waitUntil: "load" });
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => {
      const g = document.createElement("canvas").getContext("2d");
      g.font = '16px "Press Start 2P"';
      const cached = signSprite("RAMEN", "#19f5ff").width;
      signCache.clear();
      return { atReady: window.__fontsAtReady, faces: [...document.fonts].map((f) => f.status), glyphs: g.measureText("CYBER").width, cached, fresh: signSprite("RAMEN", "#19f5ff").width };
    });
    assert(!remote.length, "requests left the site: " + remote.join(", "));
    assert(r.faces.join() === "loaded" && Math.round(r.glyphs) === 80, "Press Start 2P did not load: " + JSON.stringify(r));
    assert(r.atReady && r.atReady.length && r.atReady.every((s) => s === "loaded"), "document.fonts.ready resolved before the font loaded: " + JSON.stringify(r.atReady));
    assert(r.cached === r.fresh, "a neon sign was drawn with the fallback font: " + JSON.stringify(r));
    await context.close();
  });

  await test("display settings: Fullscreen uses the Fullscreen API and stays in sync with the HUD button; no desktop-only options", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    const read = () =>
      page.evaluate(() => ({
        fs: !!document.fullscreenElement,
        mode: settings.displayMode,
        seg: document.querySelector('[data-display][aria-pressed="true"]').dataset.display,
        hud: document.getElementById("btn-fullscreen").getAttribute("aria-pressed"),
        saved: JSON.parse(localStorage.getItem("cp2d77-settings") || "{}").displayMode,
        state: game.state,
      }));
    const ui = await page.evaluate(() => ({
      quit: document.getElementById("quit-btn").hidden,
      api: typeof window.desktop,
      display: !document.querySelector(".display-mode").hidden,
      hint: document.getElementById("display-hint").textContent,
    }));
    assert(ui.quit && ui.api === "undefined", "desktop-only controls in the browser: " + JSON.stringify(ui));
    assert(ui.display && !/window/i.test(ui.hint), "display settings: " + JSON.stringify(ui));
    // Enter on these controls is theirs, not "Start Game"
    await page.focus('[data-display="windowed"]');
    await page.keyboard.press("Enter");
    await page.focus("#resolution");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape"); // close the drop-down if it opened
    assert((await read()).state === "menu", "Enter on a display control started the game");

    await page.click('[data-display="fullscreen"]');
    await page.waitForFunction(() => !!document.fullscreenElement && settings.displayMode === "fullscreen");
    let r = await read();
    assert(r.mode === "fullscreen" && r.seg === "fullscreen" && r.hud === "true" && r.saved === "fullscreen", "settings -> fullscreen: " + JSON.stringify(r));
    // The HUD button (mid-run) leaves and re-enters; the settings follow
    await startRun(page);
    await page.click("#btn-fullscreen");
    await page.waitForFunction(() => !document.fullscreenElement && settings.displayMode === "windowed");
    r = await read();
    assert(r.mode === "windowed" && r.seg === "windowed" && r.hud === "false" && r.saved === "windowed", "HUD -> windowed: " + JSON.stringify(r));
    await page.click("#btn-fullscreen");
    await page.waitForFunction(() => !!document.fullscreenElement && settings.displayMode === "fullscreen");
    await page.keyboard.press("KeyP");
    await page.waitForTimeout(450);
    r = await read();
    assert(r.state === "paused" && r.seg === "fullscreen" && r.hud === "true", "HUD -> fullscreen: " + JSON.stringify(r));
    await page.click('[data-display="windowed"]');
    await page.waitForFunction(() => !document.fullscreenElement && settings.displayMode === "windowed");
    assert((await read()).seg === "windowed", "settings -> windowed");

    // A browser that refuses fullscreen: nothing breaks, the setting stays honest
    await page.evaluate(() => (document.documentElement.requestFullscreen = () => Promise.reject(new TypeError("Permissions check failed"))));
    await page.click('[data-display="fullscreen"]');
    await page.waitForTimeout(200);
    r = await read();
    assert(!r.fs && r.mode === "windowed" && r.seg === "windowed" && r.hud === "false", "a refused request changed the setting: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("display settings: Resolution sets the render size live (the canvas still fills the screen) and persists", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    const read = () =>
      page.evaluate(() => {
        const box = canvas.getBoundingClientRect();
        const mid = clientToWorld(box.left + box.width / 2, box.top + box.height / 2);
        return {
          canvas: [canvas.width, canvas.height],
          box: [Math.round(box.width), Math.round(box.height)],
          scale: renderScale,
          smooth: canvas.style.imageRendering,
          select: document.getElementById("resolution").value,
          saved: JSON.parse(localStorage.getItem("cp2d77-settings") || "{}").resolution,
          hint: document.getElementById("display-hint").textContent,
          mid: [Math.round(mid.x - camera.x), Math.round(mid.y - camera.y)],
        };
      });
    const auto = await read();
    assert(auto.select === "auto" && auto.canvas.join() === "1280,720" && /Auto/.test(auto.hint), "Auto: " + JSON.stringify(auto));
    await page.selectOption("#resolution", "1600x900");
    let r = await read();
    assert(r.canvas.join() === "1600,900" && r.box.join() === "1280,720" && Math.abs(r.scale - 1600 / 1920) < 1e-9, "1600x900: " + JSON.stringify(r));
    assert(r.saved === "1600x900" && /Stretched/.test(r.hint) && /1600x900/.test(r.hint), "1600x900 not saved / explained: " + JSON.stringify(r));
    assert(r.mid.join() === "960,540", "aiming no longer maps to the world: " + JSON.stringify(r.mid));
    await page.selectOption("#resolution", "3840x2160");
    r = await read();
    assert(r.canvas.join() === "3840,2160" && r.box.join() === "1280,720" && r.smooth === "auto", "4K supersampling: " + JSON.stringify(r));
    await page.selectOption("#resolution", "1366x768");
    // It renders a run at that size, and survives a reload
    await startRun(page);
    await fastForward(page, 1);
    await page.reload();
    await page.waitForTimeout(300);
    r = await read();
    assert(r.select === "1366x768" && r.canvas.join() === "1366,768" && r.box.join() === "1280,720", "not restored after a reload: " + JSON.stringify(r));
    await page.selectOption("#resolution", "auto");
    r = await read();
    assert(r.canvas.join() === "1280,720" && r.saved === "auto" && r.smooth === "", "back to Auto: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("display settings on a phone: they fit the screen and the resolution picker works", async () => {
    const { context, page, problems } = await open(browser, url, devices["Pixel 7"]);
    const r = await page.evaluate(() => {
      const panel = document.querySelector("#overlay .panel");
      const rects = [...document.querySelectorAll(".display-mode, #resolution, #display-hint")].map((el) => el.getBoundingClientRect());
      const select = document.getElementById("resolution").getBoundingClientRect();
      return {
        fits: rects.every((b) => b.left >= 0 && b.right <= innerWidth + 0.5),
        sideScroll: panel.scrollWidth > panel.clientWidth + 1,
        selectH: select.height,
        quit: document.getElementById("quit-btn").hidden,
        touch: document.body.classList.contains("touch"),
      };
    });
    assert(r.touch && r.fits && !r.sideScroll && r.selectH >= 36 && r.quit, "phone layout: " + JSON.stringify(r));
    await page.selectOption("#resolution", "1280x720");
    const c = await page.evaluate(() => [canvas.width, canvas.height].join());
    assert(c === "1280,720", "the resolution did not apply on a phone: " + c);
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("a fast-forwarded run survives 3 minutes of simulation and the boss arrives", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { quiet: false, settings: { autoFire: true, autoFlame: true } });
    // keep the run alive, and walk over to XP chips like a player would
    const bot = "player.hp = Math.max(player.hp, 60); input.keys.clear(); const g = gems.reduce((a, b) => (!a || Math.abs(b.x - player.x) < Math.abs(a.x - player.x) ? b : a), null); if (g && Math.abs(g.x - player.x) > 40) input.keys.add(g.x > player.x ? 'KeyD' : 'KeyA');";
    await fastForward(page, 175, bot);
    const r = await page.evaluate(() => ({ state: game.state, kills: game.kills, level: progress.level, boss: director.stage >= 1, t: game.time }));
    // (an idle bot sometimes stops at level 4, so the bar is "clearly levelled up")
    assert(r.kills > 40, "too few kills: " + JSON.stringify(r));
    assert(r.level >= 4, "no level-ups: " + JSON.stringify(r));
    assert(r.boss, "boss never arrived: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("easter eggs: the moon and jacking in", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    const r = await page.evaluate(() => {
      player.x = WORLD_W - 150;
      for (let i = 0; i < 20; i++) update(1 / 60);
      const moon = runSecrets.has("moon");
      player.x = EASTER.terminals[0] - 20;
      player.y = GROUND_Y - player.h;
      input.keys.add("KeyS");
      for (let i = 0; i < 70 && game.state === "playing"; i++) update(1 / 60);
      input.keys.clear();
      return { moon, state: game.state };
    });
    assert(r.moon, "moon secret did not trigger");
    assert(r.state === "breach", "terminal did not open the breach: " + r.state);
    await context.close();
  });

  // Jack in: read the breach terminal the way a player reads the screen
  const breachView = (page) =>
    page.evaluate(() => {
      const p = breach.pick;
      const k = breach.crack;
      return {
        state: game.state,
        stage: breach.stage,
        mode: breach.mode,
        done: breach.done,
        // pick: past the anti-mash grace; crack: the char glows green for a while yet
        ready: p ? p.grace <= 0 : k ? k.grace <= 0 && k.lockout <= 0 && k.match && k.phaseT > 0.15 : true,
        cursor: p ? p.cursor : -1,
        flagged: p && breach.stage === "exploit" ? breach.services.findIndex((s) => s.ok) : -1,
      };
    });
  // Plays the whole hack; `act` performs one input for the current view
  async function playBreach(page, act) {
    const stages = new Set();
    for (let i = 0; i < 900; i++) {
      const v = await breachView(page);
      if (v.state !== "breach") return stages;
      stages.add(v.stage);
      if (v.done || (!v.ready && (v.mode === "pick" || v.mode === "crack"))) await page.waitForTimeout(v.mode === "crack" ? 20 : 60);
      else await act(v, i);
    }
    throw new Error("the hack never finished");
  }

  await test("jack in (keyboard only): nmap, exploit the CVE, crack, sudo, upload OVERCLOCK", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine" } });
    await page.evaluate(() => openBreach(terminals[0]));
    const started = Date.now();
    const stages = await playBreach(page, async (v, i) => {
      if (v.mode === "pick") {
        const want = v.stage === "payload" ? 2 : v.flagged; // OVERCLOCK, or the service with the CVE
        await page.keyboard.press(v.cursor < want ? "ArrowDown" : v.cursor > want ? "ArrowUp" : "Enter");
      } else if (v.mode === "crack") await page.keyboard.press("Space");
      else await page.keyboard.press(["KeyH", "KeyA", "KeyC", "KeyK"][i % 4]); // hacker typer: any key types
    });
    const r = await page.evaluate(() => ({
      state: game.state,
      jackin: runSecrets.has("jackin"),
      cooldown: terminals[0].cooldown,
      overdrive: player.overdrive,
      trace: breach.trace,
      log: document.getElementById("breach-term").textContent,
      pw: breach.pass.pw,
    }));
    for (const s of ["recon", "exploit", "crack", "root", "payload"]) assert(stages.has(s), `never reached ${s}: ` + [...stages].join(","));
    assert(r.state === "playing", "did not return to the game: " + r.state);
    assert(r.jackin, "the Jack In secret was not unlocked");
    assert(r.cooldown > 55, "no 60 s terminal cooldown: " + r.cooldown);
    assert(r.overdrive > 8, "OVERCLOCK daemon not granted: " + r.overdrive);
    assert(r.trace < 100, "trace maxed out: " + r.trace);
    assert(r.log.includes("nmap -sV") && r.log.includes(`${r.pw}`) && r.log.includes("rm -rf /ice --no-preserve-sanity"), "the terminal did not show the hack");
    assert(Date.now() - started < 60000, "took too long");
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("jack in (phone taps): fits the screen, taps type and lock, DATAMINE levels up", async () => {
    const { context, page, problems } = await open(browser, url, devices["Pixel 7 landscape"]);
    await startRun(page);
    await page.evaluate(() => openBreach(terminals[1]));
    await page.waitForTimeout(600); // the CRT power-on animation
    const fit = await page.evaluate(() => {
      const r = (id) => document.getElementById(id).getBoundingClientRect();
      const term = document.getElementById("breach-term");
      const vis = (b) => b.width > 0 && b.left >= 0 && b.top >= 0 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1;
      return { screen: r("breach-screen"), w: innerWidth, h: innerHeight, ice: vis(r("breach-ice")), exit: vis(r("breach-exit")), exitH: r("breach-exit").height, hint: vis(r("breach-hint")), overflow: term.scrollWidth > term.clientWidth + 1 };
    });
    assert(fit.screen.width >= fit.w - 1 && fit.screen.height >= fit.h - 1, "terminal is not full-screen: " + JSON.stringify(fit));
    assert(fit.ice && fit.exit && fit.hint && fit.exitH >= 30, "panels off screen or too small: " + JSON.stringify(fit));
    assert(!fit.overflow, "terminal scrolls sideways");
    const box = await page.locator("#breach-term").boundingBox();
    const rowHeights = [];
    const stages = await playBreach(page, async (v) => {
      if (v.mode === "pick") {
        const want = v.stage === "payload" ? 1 : v.flagged; // DATAMINE, or the service with the CVE
        rowHeights.push(...(await page.$$eval("#breach-term .choice:enabled", (els) => els.map((e) => e.getBoundingClientRect().height))));
        await page.tap(`#breach-term .choice:enabled[data-i="${want}"]`);
      } else await page.touchscreen.tap(box.x + box.width / 2, box.y + 16); // tap the terminal: types / locks
    });
    await page.waitForTimeout(150);
    const r = await page.evaluate(() => ({ state: game.state, pending: progress.pending, jackin: runSecrets.has("jackin"), cooldown: terminals[1].cooldown }));
    for (const s of ["recon", "exploit", "crack", "root", "payload"]) assert(stages.has(s), `never reached ${s}`);
    assert(rowHeights.length >= 6 && Math.min(...rowHeights) >= 30, "choices too small to tap: " + rowHeights.map(Math.round).join(","));
    assert(r.jackin && r.cooldown > 55, "hack did not complete: " + JSON.stringify(r));
    assert(r.state === "levelup" || r.pending > 0, "DATAMINE did not grant a level: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("jack in: idling lets the ICE trace hit 100%: trace damage, 30 s cooldown, no secret", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    const r = await page.evaluate(() => {
      const t = terminals[2];
      openBreach(t);
      const hp0 = player.hp;
      let idle = 0;
      while (!breach.done && idle < 300) {
        updateBreach(0.05);
        idle += 0.05;
      }
      const flash = document.getElementById("breach-flash").textContent;
      const during = game.state;
      for (let i = 0; i < 200 && game.state === "breach"; i++) updateBreach(0.05);
      const out = { idle, flash, during, success: breach.success, state: game.state, hidden: breachEl.hidden, hp0, hp: player.hp, cooldown: t.cooldown, jackin: runSecrets.has("jackin") };
      // Forcing it works too, and mistakes that push it over the top fail the run
      player.invuln = 0;
      openBreach(terminals[0]);
      breach.trace = 99;
      breachMistake(5);
      updateBreach(1 / 60);
      out.forced = breach.done && !breach.success;
      closeBreach();
      return out;
    });
    assert(r.idle > 45, `the trace filled too fast (${r.idle.toFixed(1)} s), it should be generous`);
    assert(r.idle < 120, `the trace never filled (${r.idle.toFixed(1)} s)`);
    assert(r.during === "breach" && /TRACE COMPLETE/.test(r.flash) && !r.success, "no failure screen: " + JSON.stringify(r));
    assert(r.state === "playing" && r.hidden, "did not return to the game: " + r.state);
    assert(r.hp < r.hp0, `no trace damage (${r.hp0} -> ${r.hp})`);
    assert(r.cooldown === 30, "wrong failure cooldown: " + r.cooldown);
    assert(!r.jackin, "failing should not unlock the secret");
    assert(r.forced, "a forced 100% trace did not fail the breach");
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("the soundtrack renders (not silent, not clipping)", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    const r = await page.evaluate(async () => {
      const buf = await Synthwave.renderPreview(3, true);
      const d = buf.getChannelData(0);
      let peak = 0;
      for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
      return peak;
    });
    assert(r > 0.05 && r < 1, "bad level: " + r);
    await context.close();
  });

  // ------------------------------------------------------- Real audio ----
  // A separate browser with Chrome's real autoplay policy, played with real
  // clicks and keys. Two traps make an audio test pass when audio is broken:
  //  - Chromium's "--autoplay-policy=user-gesture-required" only gates Web
  //    Audio in cross-origin iframes: a same-origin AudioContext starts
  //    "running" with no gesture at all. Desktop Chrome's default policy,
  //    "document-user-activation-required", is the one that blocks it.
  //  - Playwright runs page.evaluate() as a user gesture, which unlocks audio
  //    by itself. So nothing is evaluated before the real click / key press.
  const strictBrowser = await chromium.launch({ args: ["--autoplay-policy=document-user-activation-required"] });
  // Logs the game's AudioContext states, plus a probe made at load (before
  // any gesture) that shows the policy is really enforced.
  const AUDIO_SPY = `(() => {
    const Ctx = window.AudioContext;
    window.AudioContext = class extends Ctx {
      constructor(...args) {
        super(...args);
        console.debug("[audio] " + this.state);
        this.addEventListener("statechange", () => console.debug("[audio] " + this.state));
      }
    };
    addEventListener("load", () => {
      const probe = new Ctx();
      console.debug("[probe] " + probe.state);
      probe.close();
    });
  })();`;
  async function openStrict(contextOptions = { viewport: { width: 1280, height: 720 } }) {
    const context = await strictBrowser.newContext(contextOptions);
    const page = await context.newPage();
    const log = [];
    page.on("console", (m) => log.push(m.text()));
    page.on("pageerror", (e) => log.push("page error: " + e.message));
    await page.addInitScript(AUDIO_SPY);
    await page.goto(url, { waitUntil: "load" });
    await page.waitForTimeout(450);
    return { context, page, log };
  }
  // Waits for a console line without touching the page
  async function waitForLog(log, line, ms = 3000) {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (log.includes(line)) return true;
    return false;
  }
  // Loudest RMS reaching the speakers (an AnalyserNode on the master bus)
  // over `ms` of real time, while `during` runs
  async function masterRms(page, ms = 400, during) {
    await page.evaluate(() => {
      if (window.__an) SoundSystem.master.disconnect(window.__an);
      const an = (window.__an = SoundSystem.ctx.createAnalyser());
      an.fftSize = 2048;
      SoundSystem.master.connect(an);
      const buf = new Float32Array(an.fftSize);
      window.__rms = 0;
      clearInterval(window.__rmsTimer);
      window.__rmsTimer = setInterval(() => {
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        window.__rms = Math.max(window.__rms, Math.sqrt(sum / buf.length));
      }, 20);
    });
    if (during) await during();
    await page.waitForTimeout(ms);
    return page.evaluate(() => (clearInterval(window.__rmsTimer), window.__rms));
  }

  await test("Chrome autoplay policy: a real click or Enter starts the game with the AudioContext running", async () => {
    for (const how of ["click", "Enter"]) {
      const { context, page, log } = await openStrict();
      assert(log.includes("[probe] suspended"), "autoplay policy not enforced, the test would prove nothing: " + log.join(" | "));
      assert(!log.some((l) => l.startsWith("[audio]")), `${how}: an AudioContext was made before any gesture`);
      if (how === "click") {
        await page.click("#overlay-btn");
        await page.waitForTimeout(450);
        await page.click("#drop-btn");
      } else {
        await page.keyboard.press("Enter"); // menu -> loadout
        await page.waitForTimeout(450);
        await page.keyboard.press("Enter"); // loadout -> drop in
      }
      assert(await waitForLog(log, "[audio] running"), `${how}: the AudioContext never ran: ` + log.join(" | "));
      const r = await page.evaluate(() => ({ state: game.state, ctx: SoundSystem.ctx.state }));
      assert(r.state === "playing" && r.ctx === "running", `${how}: ` + JSON.stringify(r));
      assert(!log.some((l) => l.startsWith("page error")), log.join(" | "));
      await context.close();
    }
  });

  await test("real audio: the music and a shot are audible on the master bus", async () => {
    const { context, page, log } = await openStrict();
    await page.click("#overlay-btn");
    await dropIn(page);
    assert(await waitForLog(log, "[audio] running"), "the AudioContext never ran");
    await page.evaluate(() => (director.firstSpawn = 1e9)); // no enemies: their shots make sounds too
    await page.waitForFunction(() => sfx.energy.buffer, null, { timeout: 3000 });
    const musicRms = await masterRms(page, 500);
    assert(musicRms > 0.02, "the music is silent: " + musicRms);
    await page.evaluate(() => music.pause());
    await page.waitForTimeout(500); // let it fade out
    const quiet = await masterRms(page, 300);
    const shot = await masterRms(page, 400, async () => {
      await page.keyboard.down("KeyJ");
      await page.waitForTimeout(600); // draw + release
      await page.keyboard.up("KeyJ");
    });
    assert(quiet < 0.005, "still loud with the music off: " + quiet);
    assert(shot > 0.01, "the shot was silent: " + shot);
    await context.close();
  });

  await test("real audio keeps working through pause, a hidden tab, a boss, level-up and game over", async () => {
    const { context, page, log } = await openStrict();
    await page.click("#overlay-btn");
    await dropIn(page);
    assert(await waitForLog(log, "[audio] running"), "the AudioContext never ran");
    await page.evaluate(() => (director.firstSpawn = 1e9));
    const rms = {};
    await page.waitForFunction(() => Object.values(sfx).every((s) => s.buffer), null, { timeout: 3000 });
    await page.keyboard.press("KeyP");
    await page.waitForTimeout(500); // menus ignore clicks for 400 ms after opening
    await page.click("#overlay-btn"); // Resume
    rms.resumed = await masterRms(page);
    // Tab hidden: the game pauses and the browser suspends the context; back
    // in view, Resume must bring the sound back
    await page.evaluate(async () => {
      const setHidden = (hidden) => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
        document.dispatchEvent(new Event("visibilitychange"));
      };
      setHidden(true);
      await SoundSystem.ctx.suspend();
      setHidden(false);
    });
    await page.waitForTimeout(500);
    await page.click("#overlay-btn");
    rms.afterHidden = await masterRms(page);
    await page.evaluate(() => music.setIntensity(2)); // what the bosses do
    rms.boss = await masterRms(page);
    await page.evaluate(() => (progress.pending = 1)); // the next frame opens the level-up cards
    await page.waitForTimeout(200);
    const levelup = await page.evaluate(() => game.state);
    rms.levelup = await masterRms(page);
    await page.evaluate(() => endRun(false));
    rms.gameOver = await masterRms(page, 500); // the game-over sting
    await page.waitForTimeout(2000); // the game-over menu opens after 0.9 s and takes presses 1 s later (v3.5.2)
    await page.click("#overlay-btn"); // Try Again
    await dropIn(page);
    rms.restarted = await masterRms(page);
    const ctx = await page.evaluate(() => SoundSystem.ctx.state);
    assert(levelup === "levelup", "level-up screen did not open: " + levelup);
    assert(ctx === "running", "context ended up " + ctx);
    for (const [when, level] of Object.entries(rms)) assert(level > 0.02, `silent ${when}: ` + JSON.stringify(rms));
    await context.close();
  });

  await test("volume sliders set the music and SFX gains, persist across a reload, and mute still works on top", async () => {
    const { context, page, log } = await openStrict();
    const musicSlider = await page.$("#vol-music");
    await musicSlider.scrollIntoViewIfNeeded();
    const box = await musicSlider.boundingBox();
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height / 2); // real click on the track
    await page.focus("#vol-sfx");
    await page.keyboard.press("Home");
    for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(250); // the gains glide over a few ms
    const read = () =>
      page.evaluate(() => ({
        music: settings.musicVolume,
        sfx: settings.sfxVolume,
        sliders: [+document.getElementById("vol-music").value, +document.getElementById("vol-sfx").value],
        musicGain: SoundSystem.musicBus && SoundSystem.musicBus.gain.value,
        sfxGain: SoundSystem.sfxBus && SoundSystem.sfxBus.gain.value,
        master: SoundSystem.master && SoundSystem.master.gain.value,
        saved: JSON.parse(localStorage.getItem("cp2d77-settings") || "{}"),
      }));
    const a = await read();
    assert(a.music > 5 && a.music < 60 && a.sfx === 5, "sliders did not move: " + JSON.stringify(a));
    assert(Math.abs(a.musicGain - (a.music / 100) ** 2) < 0.01, "music gain does not follow its slider: " + JSON.stringify(a));
    assert(Math.abs(a.sfxGain - 0.0025) < 0.001, "SFX gain does not follow its slider: " + JSON.stringify(a));
    assert(a.saved.musicVolume === a.music && a.saved.sfxVolume === 5, "not saved: " + JSON.stringify(a.saved));

    log.length = 0;
    await page.reload();
    await page.waitForTimeout(450);
    const b = await read();
    assert(b.music === a.music && b.sfx === 5 && b.sliders[0] === a.music && b.sliders[1] === 5, "lost on reload: " + JSON.stringify(b));
    await page.click("#overlay-btn");
    await dropIn(page);
    assert(await waitForLog(log, "[audio] running"), "the AudioContext never ran after the reload");
    await page.evaluate(() => (director.firstSpawn = 1e9));
    await page.waitForTimeout(250);
    const c = await read();
    assert(Math.abs(c.musicGain - (a.music / 100) ** 2) < 0.01 && Math.abs(c.sfxGain - 0.0025) < 0.001, "saved volume not applied: " + JSON.stringify(c));

    // M mutes everything on top of the sliders...
    await page.keyboard.press("KeyM");
    await page.waitForTimeout(100);
    const mutedRms = await masterRms(page, 300);
    const d = await read();
    assert(d.master < 0.01 && mutedRms < 0.001, `mute did not silence: ${mutedRms} ` + JSON.stringify(d));
    assert(Math.abs(d.musicGain - c.musicGain) < 0.01, "mute moved the music volume");
    // ...the menu says so, and moving a slider unmutes
    await page.keyboard.press("KeyP");
    await page.waitForTimeout(200);
    const badge = await page.evaluate(() => getComputedStyle(document.querySelector(".vol"), "::after").content);
    assert(badge.includes("MUTED"), "the menu does not show the mute: " + badge);
    const pausedSlider = await page.$("#vol-music"); // the page was reloaded
    await pausedSlider.scrollIntoViewIfNeeded();
    const box2 = await pausedSlider.boundingBox();
    await page.mouse.click(box2.x + box2.width * 0.8, box2.y + box2.height / 2);
    await page.waitForTimeout(250);
    const e = await page.evaluate(() => ({ muted: SoundSystem.muted, master: SoundSystem.master.gain.value, button: document.getElementById("btn-mute").getAttribute("aria-pressed") }));
    assert(!e.muted && e.master > 0.99 && e.button === "false", "moving a slider did not unmute: " + JSON.stringify(e));
    await context.close();
  });

  // ------------------------------------------- Synth sound effects ----
  const SYNTH_SOUNDS = [
    ...["bowDraw", "bowRelease", "arrowHit", "arrowPierce", "enemyFall", "fallThud", "bleed", "flameOn", "heatWave"],
    ...["bladeSwing", "bladeHeavy", "dash", "reflect", "parry"],
    ...["emDischarge", "glitch", "laptop", "dilationIn", "dilationOut", "dilationLoop"],
    ...["pickupRam", "pickupSsd", "pickupCpu"],
    ...["nullBlink", "nullDecoy", "nullSlash", "nullShuriken", "nullCharge", "nullShot", "nullDeath"],
    ...["forkLeap", "forkSplit", "lobberFire", "packetLand", "monolithSlam", "plateBreak", "armorClang", "hotfixHeal", "hotfixShield", "bubblePop", "ratePulse", "throttled"],
    ...["bossIntro", "bossDefeated", "reroll", "install", "uiMove", "uiSelect", "uiBack", "padConnect", "lifeLost", "levelUp", "levelSurge"],
    ...["ventGust", "liftChime"], // v3.3 city
    ...["weaponCrate", "weaponCrateOpen", "weaponScreen", "weaponInstall"], // v3.4 weapon crate and weapon screen
    ...["verdict", "hammerWindup", "hammerSmash", "stun", "mirrorSurge", "droneShot", "droneHit", "droneDock", "droneDeploy", "droneDown", "ricochet", "burnerHop", "stompDive", "stompSlam"], // v3.4 new ICs
    ...["hurtPaine", "hurtTetsu", "hurtSudo", "hurtChrome", "hurtFlyer"], // v3.6 IC hurt
    ...["noseGun"], // v3.6 Flyer's nose gun
    ...["hitGlitch", "hitTin", "hitChrome", "hitCyborg", "hitHeavy", "hitTurret", "hitBeast", "dieGlitch", "dieTin", "dieChrome", "dieCyborg", "dieHeavy", "dieTurret", "hitBlock", "hitSizzle", "hitCrit", "hitHacked"], // v3.6 enemy hits
  ];

  await test("synth: play/loop/stop never throw before audio unlocks or while the context is suspended", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    const locked = await page.evaluate((names) => {
      let played = 0;
      for (const name of names.concat(["noSuchSound", undefined, 42])) {
        for (const o of [undefined, null, {}, { volume: NaN, rate: 0, pan: 9 }, { rate: -2, volume: -1 }]) played += synth.play(name, o) ? 1 : 0;
        played += synth.loop(name) ? 1 : 0;
        synth.stop(name);
      }
      return { played, ctx: !!SoundSystem.ctx };
    }, SYNTH_SOUNDS);
    assert(!locked.ctx, "the synth made an AudioContext before any gesture");
    assert(locked.played === 0, "sounds claimed to play with no audio: " + locked.played);
    await page.click("#overlay-title"); // a real click unlocks audio
    const r = await page.evaluate(async (names) => {
      await SoundSystem.ctx.suspend(); // what a hidden tab does
      let played = 0;
      for (const name of names) {
        played += synth.play(name, { volume: 1, rate: 1.2, pan: -0.5 }) ? 1 : 0;
        played += synth.loop(name) ? 1 : 0;
      }
      const queued = names.reduce((n, name) => n + synth.voices(name), 0);
      names.forEach((name) => synth.stop(name));
      await SoundSystem.ctx.resume();
      return { played, queued, resumed: synth.play("uiMove"), voices: synth.voices("uiMove"), state: SoundSystem.ctx.state };
    }, SYNTH_SOUNDS);
    assert(r.played === 0 && r.queued === 0, "sounds were queued on a suspended context: " + JSON.stringify(r));
    assert(r.resumed && r.voices === 1 && r.state === "running", "no sound once the context resumed: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("synth: every listed sound exists, and ?sounds shows a hidden panel that plays each one", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    const r = await page.evaluate(
      (names) => ({ missing: names.filter((n) => !synth.has(n)), loops: synth.names.filter((n) => synth.isLoop(n)), panel: !!document.getElementById("sound-lab") }),
      SYNTH_SOUNDS
    );
    assert(!r.missing.length, "missing sounds: " + r.missing.join(", "));
    assert(r.loops.join() === "dilationLoop", "unexpected loops: " + r.loops.join());
    assert(!r.panel, "the sound panel shows without ?sounds");
    await page.goto(url + "?sounds", { waitUntil: "load" });
    const buttons = await page.$$eval("#sound-lab [data-sound]", (bs) => bs.map((b) => b.dataset.sound));
    assert(buttons.length === SYNTH_SOUNDS.length && SYNTH_SOUNDS.every((n) => buttons.includes(n)), "panel buttons: " + buttons.join());
    await page.click('#sound-lab [data-sound="uiMove"]'); // the first click unlocks audio
    await page.waitForFunction(() => SoundSystem.ctx && SoundSystem.ctx.state === "running", null, { timeout: 3000 });
    await page.waitForTimeout(100);
    await page.click('#sound-lab [data-sound="reflect"]');
    await page.click('#sound-lab [data-sound="dilationLoop"]');
    await page.waitForTimeout(100);
    const on = await page.evaluate(() => ({ reflect: synth.voices("reflect"), loop: synth.voices("dilationLoop"), state: game.state }));
    await page.click('#sound-lab [data-sound="dilationLoop"]');
    const off = await page.evaluate(() => synth.voices("dilationLoop"));
    assert(on.reflect === 1 && on.loop === 1 && off === 0, "panel buttons did not play/toggle: " + JSON.stringify({ on, off }));
    assert(on.state === "menu", "clicking the panel reached the game: " + on.state);
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("synth: every sound renders offline audible, without clipping, and ends in silence", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    const rows = await page.evaluate(async (names) => {
      const out = [];
      for (const name of names) {
        // pickups also at combo rates (the game raises `rate` with the combo)
        for (const rate of name.startsWith("pickup") ? [1, 1.6, 2.5] : [1]) {
          const buf = await synth.render(name, { rate, seconds: 4 });
          const win = Math.floor(buf.sampleRate * 0.05);
          const tailFrom = buf.length - Math.floor(buf.sampleRate * 0.1);
          let peak = 0;
          let loudest = 0; // RMS of the loudest 50 ms
          let tail = 0; // the last 100 ms
          for (let c = 0; c < buf.numberOfChannels; c++) {
            const d = buf.getChannelData(c);
            for (let i = 0; i < d.length; i++) {
              const a = Math.abs(d[i]);
              if (a > peak) peak = a;
              if (i >= tailFrom && a > tail) tail = a;
            }
            for (let i = 0; i + win <= d.length; i += win >> 1) {
              let sum = 0;
              for (let j = i; j < i + win; j++) sum += d[j] * d[j];
              loudest = Math.max(loudest, Math.sqrt(sum / win));
            }
          }
          out.push({ name, rate, peak: +peak.toFixed(3), loudest: +loudest.toFixed(3), tail: +tail.toFixed(4) });
        }
      }
      return out;
    }, SYNTH_SOUNDS);
    const bad = rows.filter((r) => !(r.peak > 0.05 && r.loudest > 0.01 && r.peak < 0.98 && r.tail < 0.002));
    assert(rows.length === SYNTH_SOUNDS.length + 6, "not every sound rendered: " + rows.length);
    assert(!bad.length, "silent, clipping or never-ending: " + JSON.stringify(bad));
    await context.close();
  });

  await test("synth: throttling: a minimum gap per sound, a cap on simultaneous voices, loops never stack", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await page.click("#overlay-title"); // a real click unlocks audio
    const r = await page.evaluate(async () => {
      const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
      if (SoundSystem.ctx.state !== "running") await SoundSystem.ctx.resume();
      const name = "bladeHeavy"; // rings for ~0.9 s
      const { gap, max } = synth.limits(name);
      const instant = [synth.play(name), synth.play(name)]; // the same instant: the gap drops the second
      let most = 0;
      for (let i = 0; i < max * 4; i++) {
        await sleep(gap * 1000 + 15);
        synth.play(name);
        most = Math.max(most, synth.voices(name));
      }
      // a big sting is never cut short or doubled
      const sting = [synth.play("bossIntro")];
      await sleep(synth.limits("bossIntro").gap * 1000 + 20);
      sting.push(synth.play("bossIntro"), synth.voices("bossIntro"));
      ["dilationLoop", "dilationLoop", "dilationLoop"].forEach((n) => synth.loop(n));
      const loops = synth.voices("dilationLoop");
      synth.stop("dilationLoop");
      return { gap, max, instant, most, sting, loops, stopped: synth.voices("dilationLoop") };
    });
    assert(r.instant[0] && !r.instant[1], "an instant repeat was not dropped: " + JSON.stringify(r));
    assert(r.max >= 2 && r.most === r.max, `expected at most ${r.max} voices (and to reach it), saw ${r.most}`);
    assert(r.sting[0] && !r.sting[1] && r.sting[2] === 1, "a ringing boss sting was cut or doubled: " + JSON.stringify(r));
    assert(r.loops === 1 && r.stopped === 0, "loops stacked or did not stop: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("synth: real audio: synth sounds reach the master bus, and mute and the SFX slider apply", async () => {
    const { context, page, log } = await openStrict();
    await page.click("#overlay-btn");
    await dropIn(page);
    assert(await waitForLog(log, "[audio] running"), "the AudioContext never ran");
    await page.evaluate(() => {
      director.firstSpawn = 1e9; // no enemies: they make sounds too
      music.pause();
    });
    await page.waitForTimeout(600); // let the music fade out
    const play = () => page.evaluate(() => synth.play("heatWave"));
    const rms = { quiet: await masterRms(page, 300) };
    rms.full = await masterRms(page, 900, play);
    // M mutes: one-shots and a running loop go silent...
    await page.keyboard.press("KeyM");
    rms.muted = await masterRms(page, 900, () => page.evaluate(() => (synth.play("heatWave"), synth.loop("dilationLoop"))));
    // ...unmuting brings the loop back, and stop() fades it out
    await page.keyboard.press("KeyM");
    rms.loop = await masterRms(page, 1300);
    await page.evaluate(() => synth.stop("dilationLoop"));
    await page.waitForTimeout(1000); // the fade and the reverb tail
    rms.stopped = await masterRms(page, 300);
    // The SFX slider (pause menu) at 40%: a gain of 0.16
    await page.keyboard.press("KeyP");
    await page.waitForTimeout(500);
    await page.focus("#vol-sfx");
    await page.keyboard.press("Home");
    for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(600); // the slider plays a sample of its own
    const sfxGain = await page.evaluate(() => SoundSystem.sfxBus.gain.value);
    rms.low = await masterRms(page, 900, play);
    const ratio = rms.low / rms.full;
    const info = JSON.stringify({ rms, sfxGain, ratio });
    assert(rms.quiet < 0.005, "not quiet before playing: " + info);
    assert(rms.full > 0.02, "the synth is silent on the master bus: " + info);
    assert(rms.muted < 0.001, "mute did not silence the synth: " + info);
    assert(rms.loop > 0.01 && rms.stopped < 0.003, "the loop did not come back after unmuting, or did not stop: " + info);
    assert(Math.abs(sfxGain - 0.16) < 0.01 && ratio > 0.08 && ratio < 0.3, "the SFX slider does not scale the synth: " + info);
    assert(!log.some((l) => l.startsWith("page error")), log.join(" | "));
    await context.close();
  });
  await strictBrowser.close();


  // ------------------------------------------------------ Characters ----
  await test("character select: five runners, the choice persists and sets the kit", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    const cards = await page.$$(".char-card");
    assert(cards.length === 5, "expected 5 character cards (v3.4: Chrome and Flyer joined), got " + cards.length);
    await cards[1].click();
    const r = await page.evaluate(() => ({ chosen: settings.character, saved: JSON.parse(localStorage.getItem("cp2d77-settings")).character, checked: document.querySelectorAll('.char-card[aria-checked="true"]').length }));
    assert(r.chosen === "tetsu" && r.saved === "tetsu" && r.checked === 1, "selection did not stick: " + JSON.stringify(r));
    await page.reload();
    await page.waitForTimeout(300);
    await startRun(page);
    const k = await page.evaluate(() => ({ char: player.char, maxHp: stats.maxHp, expectedHp: CHARACTERS.tetsu.hp, armor: stats.armorMul }));
    assert(k.char === "tetsu" && k.maxHp === k.expectedHp, "kit not applied: " + JSON.stringify(k));
    assert(k.armor < 1, "Tetsu should take reduced damage");
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("Paine faces the firing direction even while running the other way", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", autoFire: false } });
    const r = await page.evaluate(() => {
      input.keys.add("KeyD"); // run right
      for (let i = 0; i < 20; i++) update(1 / 60);
      const before = player.facing;
      const pc = centerOf(player);
      input.mouse.x = pc.x - 400; // ...and fire left
      input.mouse.y = pc.y;
      input.mouse.zap = true;
      let facing = [];
      for (let i = 0; i < 40; i++) { // one full bow draw (0.5s at level 1)
        update(1 / 60);
        facing.push(player.facing);
      }
      input.mouse.zap = false;
      input.keys.clear();
      return { before, after: facing.slice(-10), anim: player.fireAnimMax > 0, shots: playerShots.filter((s) => s.vx < 0).length };
    });
    assert(r.before === 1, "was not facing right while running right");
    assert(r.shots > 0, "no shots went left");
    assert(r.after.every((f) => f === -1), "did not face the firing direction: " + r.after.join(","));
    assert(r.anim, "no firing animation");
    await context.close();
  });

  await test("Paine: drawn arrows knock back, pierce, shoot down flyers (fall damage), bosses bleed; Flame On shoves and burns bullets", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const out = {};
      // draw + release: a drawing pose first, then the arrow
      const e = spawnEnemy("crawler", player.x + 420, GROUND_Y - 48);
      e.hp = e.maxHp = 9999;
      input.keys.add("KeyJ");
      update(1 / 60);
      out.drawing = !!player.draw && heroFrame().fx <= 1;
      let t = 0;
      while (!playerShots.some((s) => s.kind === "arrow") && t < 2) {
        update(1 / 60);
        t += 1 / 60;
      }
      out.drawTime = Math.round(t * 100) / 100;
      input.keys.clear();
      let kb = 0;
      for (let i = 0; i < 40 && e.hp >= 9999; i++) {
        update(1 / 60);
        kb = e.kbX;
      }
      out.knockedBack = e.hp < 9999 && kb > 150;
      // pierce chance grows with level
      progress.level = 1;
      const p1 = pierceChance();
      progress.level = 11;
      out.pierce = [p1, pierceChance()];
      // a flyer hit by an arrow drops out of the sky and takes fall damage
      const d = spawnEnemy("drone", player.x + 300, GROUND_Y - 520);
      d.hp = d.maxHp = 500;
      arrowHit({ vx: 1, x: d.x, y: d.y, damage: 10, piercing: false }, d);
      out.downed = !!d.downed;
      const hp = d.hp;
      for (let i = 0; i < 120; i++) update(1 / 60);
      out.fell = { landed: !!(d.downed && d.downed.landed), fallDamage: Math.round(hp - d.hp) };
      // bosses don't budge but bleed
      spawnOverseer();
      game.cinematic = null;
      const o = game.boss;
      const ox = o.x;
      arrowHit({ vx: 1, x: o.x, y: o.y, damage: 10, piercing: false }, o);
      const bh = o.hp;
      for (let i = 0; i < 60; i++) update(1 / 60);
      out.boss = { bleeding: o.bleedT > 0, bled: bh - o.hp > 0, moved: Math.abs((o.kbX || 0)) };
      // Flame On: a heat wave that burns bullets out of the air
      enemyShots.length = 0;
      const pc = centerOf(player);
      enemyShots.push({ x: pc.x + 120, y: pc.y, vx: -50, vy: 0, r: 10, damage: 10, kind: "laser", angle: 0, life: 4 });
      player.heat = 100;
      input.specialQueued = true;
      for (let i = 0; i < 20; i++) update(1 / 60);
      out.wave = { fired: player.heat < 100, shotGone: !enemyShots.some((s) => s.kind === "laser" && s.damage === 10) };
      return out;
    });
    assert(r.drawing && r.drawTime > 0.3, "no bow draw before the shot: " + JSON.stringify(r));
    assert(r.knockedBack, "the arrow did not hit and knock back: " + JSON.stringify(r));
    assert(Math.abs(r.pierce[0] - 0.75) < 1e-9 && r.pierce[1] > r.pierce[0] && r.pierce[1] <= 0.9, "pierce chance does not grow (15% + 60% bow bonus at level 1, max 90%): " + r.pierce);
    assert(r.downed && r.fell.landed && r.fell.fallDamage > 20, "flyer was not shot down with fall damage: " + JSON.stringify(r));
    assert(r.boss.bleeding && r.boss.bled && r.boss.moved === 0, "boss bleed / knockback immunity: " + JSON.stringify(r.boss));
    assert(r.wave.fired && r.wave.shotGone, "Flame On did not fire or burn the bullet: " + JSON.stringify(r.wave));
    await context.close();
  });

  // v3.5 CROUCH (player.js CROUCH): hold down on the ground
  await test("crouch: holding S crouches (a 72 px hitbox on the same feet, no running, A / D turn her round); Paine's level arrow from the crouch flies dead level into a Glitch Crawler her standing level arrow flies over", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    await page.waitForFunction(() => isReady(IMG.paine3), null, { timeout: 8000 });
    const r = await page.evaluate(() => {
      const out = {};
      const run = (n) => {
        for (let i = 0; i < n; i++) update(1 / 60);
      };
      const firstArrow = () => {
        let t = 0;
        while (!playerShots.some((s) => s.kind === "arrow") && t < 2) {
          update(1 / 60);
          t += 1 / 60;
        }
        return playerShots.find((s) => s.kind === "arrow");
      };
      player.x = 900;
      run(2);
      const feet = player.y + player.h;
      // standing, nothing to snap onto: a level arrow from her chest
      input.keys.add("KeyJ");
      const a0 = firstArrow();
      out.stand = { up: Math.round(feet - a0.y), vy: Math.round(a0.vy), h: player.h };
      input.keys.clear();
      run(40);
      playerShots.length = 0;
      // crouch: shorter, same feet, the crouch row's idle frame (after the enter frame)
      input.keys.add("KeyS");
      run(1);
      const enter = heroFrame();
      run(12);
      const idle = heroFrame();
      const C = CHARACTERS.paine.art.crouch;
      out.rows = C.rows;
      out.crouch = { on: player.crouch, h: player.h, feet: Math.round(player.y + player.h - feet), enter: [enter.row, enter.fx], idle: [idle.row, idle.fx], want: [C.rows[1], C.enter, C.idle] };
      // A / D turn her round without moving her; she stays down
      const x0 = player.x;
      input.keys.add("KeyA");
      run(30);
      out.turn = { facing: player.facing, moved: Math.round(player.x - x0), crouch: player.crouch, row: heroFrame().row };
      input.keys.delete("KeyA");
      input.keys.add("KeyD");
      run(5);
      out.turnBack = player.facing;
      input.keys.delete("KeyD");
      // a Glitch Crawler ahead (held still): the crouched level arrow hits it head-on
      const e = spawnEnemy("crawler", player.x + 420, GROUND_Y - ENEMY_TYPES.crawler.h, { elite: false });
      e.hp = e.maxHp = 9999;
      e.stun = 30;
      input.keys.add("KeyJ");
      run(1);
      out.drawRow = heroFrame().row;
      // (v3.6: the crouched shot plays on its own aim rows, the level one here, on their own sheet)
      out.drawSheet = heroFrame().sheet === IMG[C.aim.img];
      out.levelRow = C.aim.rows[1] + Math.round((0 - C.aim.from) / C.aim.step);
      const a1 = firstArrow();
      out.low = { up: Math.round(feet - a1.y), vy: Math.round(a1.vy), crouch: player.crouch, row: heroFrame().row, fx: heroFrame().fx };
      input.keys.delete("KeyJ");
      for (let i = 0; i < 40 && e.hp >= 9999; i++) update(1 / 60);
      out.hit = e.hp < 9999;
      out.crawler = { top: Math.round(feet - e.y), reach: Math.round(feet - e.y) + a1.r };
      // let go of S: standing again, same feet
      input.keys.clear();
      run(3);
      out.up = { on: player.crouch, h: player.h, feet: Math.round(player.y + player.h - feet) };
      return out;
    });
    assert(r.stand.h === 104 && r.stand.vy === 0 && r.stand.up > 60, "a standing level arrow: " + JSON.stringify(r.stand));
    assert(r.crouch.on && r.crouch.h === 72 && r.crouch.feet === 0, "S did not crouch on the same feet: " + JSON.stringify(r.crouch));
    assert(r.crouch.enter[0] === r.crouch.want[0] && r.crouch.enter[1] === r.crouch.want[1] && r.crouch.idle[1] === r.crouch.want[2], "crouch frames (enter, then idle): " + JSON.stringify(r.crouch));
    assert(r.turn.facing === -1 && r.turn.moved === 0 && r.turn.crouch && r.turn.row === r.rows[0] && r.turnBack === 1, "A / D while crouched: " + JSON.stringify(r.turn));
    assert(r.drawRow === r.levelRow && r.drawSheet && r.low.crouch && r.low.row === r.levelRow, "the crouched draw shows the crouch aim sheet's level row (v3.6; the crouch row before): " + JSON.stringify(r));
    assert(r.low.vy === 0 && r.low.up < r.crawler.reach && r.low.up > 20, "the crouched arrow is not level and low: " + JSON.stringify(r));
    assert(r.hit, "the crouched level arrow missed the crawler: " + JSON.stringify(r));
    assert(r.stand.up > r.crawler.reach, "the standing arrow should fly over a crawler: " + JSON.stringify(r));
    assert(!r.up.on && r.up.h === 104 && r.up.feet === 0, "letting go of S: " + JSON.stringify(r.up));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("crouch: an IC whose loaded sheet has no crouch rows yet (Sudo on a short 6-row sheet) doesn't crouch: holding S on the ground still aims down, the hitbox stays standing", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "sudo", autoFire: false, autoFlame: false } });
    await page.waitForFunction(() => isReady(IMG.hackerman3), null, { timeout: 8000 });
    const r = await page.evaluate(() => {
      // (v3.5.4: his real sheet has crouch rows; a sheet with only the 6
      // walking rows stands in for an IC whose crouch isn't painted yet)
      const keep = IMG.hackerman3;
      IMG.hackerman3 = Object.assign(document.createElement("canvas"), { width: 672, height: 864 });
      for (let i = 0; i < 2; i++) update(1 / 60);
      input.keys.add("KeyS");
      for (let i = 0; i < 20; i++) update(1 / 60);
      const aim = holdAim();
      const out = { rows: crouchRows(heroArt()), crouch: player.crouch, h: player.h, aimY: aim.y, ground: player.onGround };
      input.keys.clear();
      IMG.hackerman3 = keep;
      return out;
    });
    assert(!r.rows && !r.crouch && r.h === 104 && r.ground, "Sudo crouched without crouch frames: " + JSON.stringify(r));
    assert(r.aimY > 0, "S should still aim down: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("crouch: on a platform, holding S stays on it, S + Space drops through, so does S twice quickly; jumping or a hit stands you up; a steep mouse shot stands Paine up, a level one keeps her down", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    await page.waitForFunction(() => isReady(IMG.paine3), null, { timeout: 8000 }); // (her crouch rows)
    const r = await page.evaluate(() => {
      const out = {};
      const run = (n) => {
        for (let i = 0; i < n; i++) update(1 / 60);
      };
      const plat = platforms[0];
      const onPlat = () => {
        Object.assign(player, { x: plat.x + 40, y: plat.y - player.h - 1, vx: 0, vy: 0, onGround: false, standingOn: null });
        input.keys.clear();
        run(20);
      };
      // hold S: crouched on the platform, not through it
      onPlat();
      input.keys.add("KeyS");
      run(40);
      out.hold = { crouch: player.crouch, on: player.standingOn === plat };
      // S + Space: through
      input.jumpQueued = true;
      run(20);
      out.spaceDrop = player.y > plat.y;
      // S, let go, S again quickly: through
      onPlat();
      input.keys.add("KeyS");
      run(4);
      input.keys.delete("KeyS");
      run(4);
      input.keys.add("KeyS");
      run(20);
      out.doubleDrop = player.y > plat.y;
      // ...but not two slow presses
      onPlat();
      input.keys.add("KeyS");
      run(30);
      input.keys.delete("KeyS");
      run(30);
      input.keys.add("KeyS");
      run(20);
      out.slow = { on: player.standingOn === plat, crouch: player.crouch };
      // jumping from the crouch stands you up
      input.keys.clear();
      Object.assign(player, { x: 900, y: GROUND_Y - player.h, vx: 0, vy: 0 });
      run(5);
      input.keys.add("KeyS");
      run(10);
      input.jumpQueued = true;
      run(3);
      out.jump = { air: !player.onGround, crouch: player.crouch, h: player.h };
      run(80);
      // a hit's hop stands you up too
      input.keys.add("KeyS");
      run(10);
      player.invuln = 0;
      hurtPlayer(5, player.x + 100, player.y);
      run(2);
      out.hit = { crouch: player.crouch, h: player.h };
      input.keys.clear();
      run(90);
      // mouse: a level shot keeps her down, a steep one stands her up to take it
      // (nothing else may hit her meanwhile: a hit's hop would stand her up)
      enemies.length = 0;
      enemyShots.length = 0;
      player.invuln = 99;
      input.keys.add("KeyS");
      run(10);
      const pc = centerOf(player);
      Object.assign(input.mouse, { zap: true, x: pc.x + 600, y: player.y + player.h - 40 });
      run(8);
      out.mouseLevel = { crouch: player.crouch, draw: !!player.draw };
      input.mouse.y = pc.y - 600;
      run(8);
      out.mouseSteep = { crouch: player.crouch, draw: !!player.draw, row: heroFrame().row };
      input.mouse.zap = false;
      run(60);
      out.after = player.crouch;
      out.rows = CHARACTERS.paine.art.crouch.rows;
      input.keys.clear();
      return out;
    });
    assert(r.hold.crouch && r.hold.on, "holding S on a platform: " + JSON.stringify(r.hold));
    assert(r.spaceDrop, "S + Space did not drop through: " + JSON.stringify(r));
    assert(r.doubleDrop, "S twice quickly did not drop through: " + JSON.stringify(r));
    assert(r.slow.on && r.slow.crouch, "two slow presses of S dropped through: " + JSON.stringify(r.slow));
    assert(r.jump.air && !r.jump.crouch && r.jump.h === 104, "a jump from the crouch: " + JSON.stringify(r.jump));
    assert(!r.hit.crouch && r.hit.h === 104, "a hit while crouched: " + JSON.stringify(r.hit));
    assert(r.mouseLevel.crouch && r.mouseLevel.draw, "a level mouse shot from the crouch: " + JSON.stringify(r.mouseLevel));
    assert(!r.mouseSteep.crouch && r.mouseSteep.draw && !r.rows.includes(r.mouseSteep.row), "a steep mouse shot did not stand her up: " + JSON.stringify(r.mouseSteep));
    assert(r.after, "she did not crouch again after the steep shot: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("parried enemy shots keep their look: shuriken, meteors and rings aren't drawn as the old energy ball", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "tetsu", autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const blue = smallOr("blueFlame");
      const out = {};
      const realShuriken = drawShuriken;
      let shurikenCalls = 0;
      drawShuriken = (s) => (shurikenCalls++, realShuriken(s));
      const draw = ctx.drawImage.bind(ctx);
      let blueDraws = 0;
      ctx.drawImage = function (img, ...rest) {
        if (blue && img === blue) blueDraws++;
        return draw(img, ...rest);
      };
      const pc = centerOf(player);
      ["shuriken", "meteor", "ring"].forEach((kind) => {
        playerShots.length = 0;
        playerShots.push({ x: pc.x + 200, y: pc.y, vx: 1100, vy: 0, r: 16, angle: 0, life: 1, damage: 5, pierce: 0, hit: new Set(), kind });
        blueDraws = 0;
        drawPlayerProjectiles();
        out[kind] = blueDraws;
      });
      out.shurikenCalls = shurikenCalls;
      // the player's own default shot still uses the energy ball
      playerShots.length = 0;
      playerShots.push({ x: pc.x + 200, y: pc.y, vx: 1100, vy: 0, r: 22, angle: 0, life: 1, damage: 5, pierce: 0, hit: new Set() });
      blueDraws = 0;
      drawPlayerProjectiles();
      out.ball = blueDraws;
      ctx.drawImage = draw;
      drawShuriken = realShuriken;
      playerShots.length = 0;
      return out;
    });
    assert(r.shuriken === 0 && r.meteor === 0 && r.ring === 0 && r.shurikenCalls === 1, "parried shots drawn as the energy ball: " + JSON.stringify(r));
    assert(r.ball === 1, "the default shot lost its look: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // (v3.4: Mirror Steel moved from Tetsu to Chrome, as her special weapon:
  // it grows with that weapon's level, not the player level)
  await test("Mirror Steel (Chrome's special weapon) reflects 15% of incoming damage, more with its level, without loops", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "chrome" } });
    const r = await page.evaluate(() => {
      const e = spawnEnemy("enforcer", player.x + 300, GROUND_Y - 116);
      e.hp = e.maxHp = 9999;
      const hit = () => {
        player.invuln = 0;
        const h = e.hp;
        hurtPlayer(40, e.x, e.y, e);
        return Math.round((h - e.hp) * 10) / 10;
      };
      const at = (f) => {
        upg.flame = f;
        computeStats();
        return hit();
      };
      progress.level = 1;
      const l1 = at(1);
      progress.level = 30; // (the player level doesn't change it)
      const p30 = at(1);
      const l2 = at(2);
      const l4 = at(4);
      const l6 = at(6);
      const line = `${kitMeter().label} ${kitMeter().value}`; // (where her resource meter would be)
      // reflected damage never comes back: enemies don't reflect
      const hp = player.hp;
      player.invuln = 0;
      damageEnemy(e, 50, { source: "reflect" });
      return { l1, p30, l2, l4, l6, line, playerUnhurt: player.hp === hp };
    });
    assert(r.l1 === 6 && r.p30 === 6 && r.l2 === 8 && r.l4 === 10 && r.l6 === 14, "reflection does not grow 15% -> 20% -> 25% -> 35% with Mirror Steel's level: " + JSON.stringify(r));
    assert(r.line === "MIRROR 35%" && r.playerUnhurt, "meter / loop: " + JSON.stringify(r));
    await context.close();
  });

  await test("Tetsu: the blade cuts nearby enemies and the dash spends focus", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "tetsu", autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const e = spawnEnemy("enforcer", player.x - 140, GROUND_Y - 116); // behind him, shield facing away
      e.facing = -1;
      e.vx = 0;
      const hp0 = e.hp;
      input.keys.add("KeyJ");
      input.keys.add("KeyA");
      for (let i = 0; i < 30; i++) update(1 / 60);
      input.keys.clear();
      const cut = hp0 - e.hp;
      const slashes = slashFx.length;
      // dash
      for (let i = 0; i < 40; i++) update(1 / 60);
      player.heat = 100;
      const x0 = player.x;
      const h0 = player.heat;
      player.facing = 1;
      input.specialQueued = true;
      update(1 / 60);
      const dashing = !!player.dash;
      for (let i = 0; i < 20; i++) update(1 / 60);
      return { cut, slashes, dashing, moved: player.x - x0, spent: h0 - player.heat, guard: player.guard };
    });
    assert(r.cut > 0, "blade did no damage: " + JSON.stringify(r));
    assert(r.dashing && r.moved > 200, "dash did not move Tetsu: " + JSON.stringify(r));
    assert(r.spent > 0 && r.guard > 0, "dash did not cost focus or grant guard: " + JSON.stringify(r));
    await context.close();
  });

  await test("kit states end cleanly: a hot-swap or a death ends Time Dilation, expired DoTs don't keep their strength, boss intros run on real time and hold auto-specials", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "sudo", autoFire: false, autoFlame: false, lives: 3 } }); // (a death with a life to spare)
    const r = await page.evaluate(() => {
      const out = {};
      const dilate = () => {
        player.heat = 100;
        player.specialCd = 0;
        input.specialQueued = true;
        for (let i = 0; i < 3; i++) update(1 / 60);
      };
      // hot-swap mid-dilation
      dilate();
      out.on = { dilation: player.dilation > 0, scale: enemyTimeScale() };
      switchCharacter("tetsu");
      update(1 / 60);
      out.swapped = { char: player.char, dilation: player.dilation, scale: enemyTimeScale() };
      // dying mid-dilation (with a life to spare)
      switchCharacter("sudo");
      player.specialCd = 0;
      dilate();
      out.before = player.dilation > 0;
      player.invuln = 0;
      player.hp = 0;
      update(1 / 60);
      out.died = { intro: intro.active, dilation: player.dilation, scale: enemyTimeScale() };
      skipIntro();
      // DoTs: a strong bleed that has run out doesn't stick around
      const e = spawnEnemy("enforcer", player.x + 400, GROUND_Y - 116);
      e.hp = e.maxHp = 1e6;
      applyDot(e, "bleed", 10, 0.5);
      for (let i = 0; i < 60; i++) update(1 / 60);
      applyDot(e, "bleed", 4, 2);
      out.dot = { expiredThenWeak: e.bleedDps };
      applyDot(e, "bleed", 2, 2);
      out.dot.activeKeepsStrong = e.bleedDps;
      // a boss entrance lasts its real length under slow-mo, and auto-specials wait for it
      settings.autoFlame = true;
      player.hp = 10;
      player.heat = 100;
      player.specialCd = 0;
      game.slowmo = { time: 99, scale: 0.25 };
      spawnOverseer();
      const len = game.cinematic.max;
      let t = 0;
      let dilatedDuringIntro = false;
      while (game.cinematic && t < 20) {
        update(1 / 60);
        t += 1 / 60;
        if (game.cinematic && player.dilation > 0) dilatedDuringIntro = true;
      }
      out.intro = { len, took: Math.round(t * 10) / 10, dilatedDuringIntro };
      game.slowmo = null;
      for (let i = 0; i < 30; i++) update(1 / 60);
      out.intro.dilatedAfter = player.dilation > 0;
      return out;
    });
    assert(r.on.dilation && r.on.scale < 1, "Time Dilation did not start: " + JSON.stringify(r.on));
    assert(r.swapped.char === "tetsu" && r.swapped.dilation === 0 && r.swapped.scale === 1, "a hot-swap left the world in slow motion: " + JSON.stringify(r.swapped));
    assert(r.before && r.died.intro && r.died.dilation === 0 && r.died.scale === 1, "a death left the world in slow motion: " + JSON.stringify(r.died));
    assert(r.dot.expiredThenWeak === 4 && r.dot.activeKeepsStrong === 4, "bleed strength: " + JSON.stringify(r.dot));
    assert(Math.abs(r.intro.took - r.intro.len) < 0.3 && !r.intro.dilatedDuringIntro, "boss intro under slow-mo: " + JSON.stringify(r.intro));
    assert(r.intro.dilatedAfter, "auto Time Dilation never fired after the intro: " + JSON.stringify(r.intro));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("Hackerman's EMP Blaster: a shotgun from the art's muzzle whose cone widens with distance (a point-blank burst, a far crowd sprayed softer), pellets slow and System Glitch; Time Dilation slows the world", async () => {
    const { context, page } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "sudo", autoFire: false, autoFlame: false } });
    await page.waitForFunction(() => isReady(IMG.hackermanAim), null, { timeout: 8000 });
    const r = await page.evaluate(() => {
      const out = {};
      upg.zap = 6; // 9 pellets
      computeStats();
      Object.assign(player, { x: 1500, y: GROUND_Y - player.h, vx: 0, facing: 1 });
      update(1 / 60);
      const mob = (type, dx, y) => Object.assign(spawnEnemy(type, player.x + dx, y === undefined ? GROUND_Y - ENEMY_TYPES[type].h : y, { elite: false }), { hp: 9999, maxHp: 9999, patchT: 1e9 }); // (patched: no hijacks in the probes)
      const pinned = [];
      const pin = () => pinned.forEach(([e, x, y]) => Object.assign(e, { x, y, vx: 0, vy: 0, kbX: 0, kbY: 0 }));
      const step = (n) => {
        for (let i = 0; i < n; i++) {
          pin();
          player.glitchCd = 1; // (no System Glitch stutter in the damage probes)
          update(1 / 60);
        }
      };
      const fire = (tx, ty) => {
        Object.assign(player, { x: 1500, vx: 0, facing: 1, zapCd: 0 });
        kitFx.length = 0;
        input.shots.push({ x: tx, y: ty });
        update(1 / 60);
        return playerShots.filter((s) => s.kind === "em");
      };
      // it fires from the hero art's muzzle anchor (CHARACTERS.sudo.art.fx), read
      // live; v3.5.6: standing, the muzzle of the aim row the blast plays on
      // (the blaster turned up toward this target)
      const art = CHARACTERS.sudo.art;
      const first = fire(player.x + 700, GROUND_Y - 500);
      const flash = kitFx.find((f) => f.type === "empFlash");
      const row = aimStep(art, player.aimAngle, player.facing);
      const anchor = row >= 0 ? art.aim.muzzles[row][0] : art.fx.muzzle;
      const mz = empMuzzle(player.aimAngle);
      out.muzzle = { flash: !!flash && Math.hypot(flash.x - mz.x, flash.y - mz.y) < 1, x: mz.x - (player.x + player.w / 2), y: mz.y - (player.y + player.h), anchor, row, arc: kitFx.some((f) => f.type === "empArc") };
      out.pellets = first.length;
      // the cone widens with distance (measured on the flying pellets)
      const span = () => {
        const ys = first.filter((s) => playerShots.includes(s)).map((s) => s.y);
        return Math.max(...ys) - Math.min(...ys);
      };
      step(3);
      out.spanNear = span();
      step(20);
      out.spanFar = span();
      step(30);
      // point-blank: a target 150px away takes nearly the whole blast
      const near = mob("reaper", 150);
      pinned.push([near, near.x, near.y]);
      fire(centerOf(near).x, centerOf(near).y);
      step(40);
      out.near = 9999 - near.hp;
      out.slowed = near.slowT > 0 && near.slowMul < 1;
      out.full = stats.em.pellets * stats.em.damage;
      near.dead = true;
      pinned.length = 0;
      // far away the same target takes far less: fewer pellets land, each one weaker
      const far = mob("reaper", 640);
      pinned.push([far, far.x, far.y]);
      fire(centerOf(far).x, centerOf(far).y);
      step(50);
      out.far = 9999 - far.hp;
      far.dead = true;
      pinned.length = 0;
      // ...but the spreading blast covers a crowd: a stack of three flyers far off all get hit,
      // each with one damage number that adds up its pellets
      const crowd = [-150, -40, 70].map((dy) => mob("drone", 600, GROUND_Y - 260 + dy));
      crowd.forEach((e) => pinned.push([e, e.x, e.y]));
      popups.length = 0;
      fire(player.x + 620, GROUND_Y - 220);
      step(32);
      out.crowd = crowd.filter((e) => e.hp < 9999).length;
      const numbers = popups.filter((p) => /^\d+$/.test(p.text));
      out.numbers = { n: numbers.length, sum: numbers.reduce((a, p) => a + Number(p.text), 0), dealt: Math.round(crowd.reduce((a, e) => a + 9999 - e.hp, 0)) };
      crowd.forEach((e) => (e.dead = true));
      pinned.length = 0;
      // the falloff: full damage up close, stats.em.falloff at full range
      out.falloff = [empDamage(10, 50), Math.round(empDamage(10, stats.em.range) * 100) / 100, stats.em.falloff];
      // System Glitch: force a proc and check the area stutters (the cooldown is per Hackerman)
      const pack = [0, 1, 2].map((i) => mob("enforcer", 300 + i * 90));
      player.glitchCd = 0;
      systemGlitch(centerOf(pack[1]).x, centerOf(pack[1]).y);
      out.glitched = pack.filter((e) => e.glitchT > 0).length;
      const steps = [];
      const probe = { glitchT: 1 };
      for (let i = 0; i < 6; i++) {
        game.time += 1 / 60;
        steps.push(enemyStatus(probe, 1 / 60) > 0);
      }
      out.stutters = steps.includes(true) && steps.includes(false);
      // Time Dilation
      player.heat = 100;
      input.specialQueued = true;
      update(1 / 60);
      out.dilation = { on: player.dilation > 0, scale: enemyTimeScale(), ram: player.heat };
      const before = player.x;
      input.keys.add("KeyD");
      for (let i = 0; i < 30; i++) update(1 / 60);
      input.keys.clear();
      out.dilation.playerMoved = player.x - before;
      const h = pack[0].hp;
      damageEnemy(pack[0], 10, { source: "em" });
      out.dilation.bonus = Math.round((h - pack[0].hp) * 10) / 10;
      for (let i = 0; i < 60 * 5; i++) update(1 / 60);
      out.ended = player.dilation <= 0 && enemyTimeScale() === 1;
      return out;
    });
    const j = JSON.stringify;
    const m = r.muzzle;
    assert(m.anchor && m.flash && m.arc && m.row >= 0 && m.row < 6 && Math.abs(m.x - m.anchor[0]) < 1e-6 && Math.abs(m.y - m.anchor[1]) < 1e-6, "the blast should leave the art's muzzle anchor, on an aim row above level (with a flash and a wavefront): " + j(m));
    assert(r.pellets === 9, "a blast of 9 pellets: " + j(r));
    assert(r.spanFar >= r.spanNear * 3 && r.spanFar > 150, "the cone should widen with distance: " + j(r));
    assert(r.near >= r.full * 0.7 && r.slowed, "point-blank, most of the blast should land (and slow): " + j(r));
    assert(r.far > 0 && r.far <= r.near * 0.5, "far off, the same target should take far less: " + j(r));
    assert(r.crowd === 3, "the spread should cover a crowd far off: " + j(r));
    assert(r.numbers.n === 3 && Math.abs(r.numbers.sum - r.numbers.dealt) <= 3, "one adding-up damage number per enemy per blast: " + j(r.numbers));
    assert(r.falloff[0] === 10 && Math.abs(r.falloff[1] - 10 * r.falloff[2]) < 0.01, "damage falloff: " + j(r.falloff));
    assert(r.glitched === 3 && r.stutters, "System Glitch: " + j(r));
    assert(r.dilation.on && r.dilation.scale <= 0.25 && r.dilation.ram < 100, "Time Dilation did not start: " + j(r.dilation));
    assert(r.dilation.playerMoved > 150, "Hackerman should keep full speed: " + j(r.dilation));
    assert(r.dilation.bonus >= 14, "no damage bonus during dilation: " + j(r.dilation));
    assert(r.ended, "Time Dilation never ended");
    await context.close();
  });

  // ------------------------------------------------------- Hijack ----
  // (js/hijack.js) Hackerman's System Glitch bursts can hijack enemies.
  // __rng(...values) makes the next Math.random() calls return those values.
  const HIJACK_HELPERS = `
    director.nextBossAt = 1e9;
    window.__rng = (...vals) => {
      const real = Math.random;
      Math.random = () => (vals.length ? vals.shift() : (Math.random = real)());
    };
    window.__burst = (x, y, r, ...vals) => {
      __rng(...vals);
      const n = tryHijack(x, y, r);
      return n;
    };
    window.__mob = (type, x, y) => Object.assign(spawnEnemy(type, x, y !== undefined ? y : GROUND_Y - ENEMY_TYPES[type].h, { elite: false }), { hp: 400, maxHp: 400 });
    window.__steps = (n) => {
      for (let i = 0; i < n; i++) {
        player.hp = stats.maxHp;
        update(1 / 60);
      }
    };
  `;

  await test("Hackerman hijack: a burst takes over the nearest enemies; the pawn fights for you (contact, shots, blasts) and draws fire; your attacks pass through it; no heat; it reboots patched", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "sudo", autoFire: false, autoFlame: false } });
    await page.evaluate(HIJACK_HELPERS);
    const r = await page.evaluate(() => {
      const out = {};
      progress.level = 6; // 2 per burst, 3 at once, 5s
      Object.assign(player, { x: 600, y: GROUND_Y - player.h, vx: 0, onGround: true, standingOn: GROUND });
      const [a, b, c] = [1400, 1450, 1700].map((x) => __mob("crawler", x));
      out.numbers = { chance: hijackChance(), per: hijackPerBurst(), cap: hijackCap(), time: hijackTime(), taunt: tauntRadius() };
      out.n = __burst(1380, 960, 300, 0); // (the roll hits)
      out.who = [a, b, c].map(isHijacked);
      out.time = Math.round(a.hijackT * 100) / 100;
      __steps(1);
      out.targets = { a: a.forcedTarget === c, b: b.forcedTarget === c, c: c.forcedTarget === a || c.forcedTarget === b };
      // friendly: your attacks pass through it
      const hp = a.hp;
      damageEnemy(a, 50, { source: "zap" });
      damageEnemy(a, 50, { source: "em" });
      out.friendly = a.hp === hp && !nearestEnemy(a.x, a.y, 50);
      // they fight: the pawns hurt c, c hurts a pawn; none of it earns heat
      const heat = player.heat;
      const c0 = c.hp;
      const p0 = a.hp + b.hp;
      __steps(150);
      out.fight = { cHurt: Math.round(c0 - c.hp), pawnsHurt: Math.round(p0 - a.hp - b.hp), heat: player.heat - heat };
      // a hijacked drone's shot flies through you and hits an enemy behind you
      enemies.length = 0;
      player.invuln = 0;
      const pc = centerOf(player);
      const d = __mob("drone", pc.x - 300, pc.y - 20);
      const foe = Object.assign(__mob("crawler", pc.x + 250), { stun: 99 }); // (stays put)
      hijack(d, 5);
      const hp0 = player.hp;
      const fh = foe.hp;
      fireEnemyShot(centerOf(d).x, centerOf(d).y, ENEMY_TYPES.drone.shot, Math.atan2(centerOf(foe).y - centerOf(d).y, centerOf(foe).x - centerOf(d).x), 1, d);
      const shot = enemyShots[enemyShots.length - 1];
      for (let i = 0; i < 90 && enemyShots.includes(shot); i++) update(1 / 60);
      out.shot = { pawn: shot.pawn, player: hp0 - player.hp, foe: Math.round(fh - foe.hp) };
      // ...a normal drone's shot hits the hijacked one
      Object.assign(d, { stun: 99, vx: 0, vy: 0 }); // (holds still to be shot at)
      const n = Object.assign(__mob("drone", centerOf(d).x - 400, centerOf(d).y), { shotCd: 99 });
      const dh = d.hp;
      fireEnemyShot(centerOf(n).x, centerOf(n).y, ENEMY_TYPES.drone.shot, Math.atan2(centerOf(d).y - centerOf(n).y, centerOf(d).x - centerOf(n).x), 1, n);
      for (let i = 0; i < 90 && d.hp === dh; i++) update(1 / 60);
      out.hitPawn = Math.round(dh - d.hp);
      // a hijacked bomber blows up next to you: only the enemy gets it
      enemies.length = 0;
      player.invuln = 0;
      const bm = __mob("bomber", pc.x - 20, pc.y - 20);
      const near = __mob("crawler", pc.x + 40);
      hijack(bm, 5);
      const h1 = player.hp;
      const nh = near.hp;
      explodeBomber(bm);
      out.blast = { player: h1 - player.hp, enemy: Math.round(nh - near.hp) };
      // it runs out: a reboot stun, patched (can't be taken again yet), back to its side
      enemies.length = 0;
      const p = __mob("crawler", 1500);
      const q = __mob("crawler", 1600);
      hijack(p, 1);
      __steps(2);
      out.taunted = q.forcedTarget === p;
      __steps(70);
      out.after = { hijacked: isHijacked(p), patched: p.patchT > 0, stunned: p.stun > 0, target: p.forcedTarget, qTarget: q.forcedTarget };
      out.again = __burst(1550, 960, 300, 0) && isHijacked(p);
      // a pawn killed by an enemy still drops XP
      enemies.length = 0;
      gems.length = 0;
      const xp = __mob("crawler", 1500);
      hijack(xp, 5);
      damageEnemy(xp, 9999, { source: "enemy" });
      out.xp = { dead: xp.dead, gems: gems.length };
      // the HUD: Hackerman's passive is two short lines that fit before the boss bar
      ctx.font = fontPx(15);
      out.hud = passiveLines().map((l) => [l, Math.round(ctx.measureText(l).width)]);
      return out;
    });
    const j = JSON.stringify;
    assert(r.numbers.per === 2 && r.numbers.cap === 3 && Math.abs(r.numbers.chance - 0.4) < 1e-9 && Math.abs(r.numbers.time - 5) < 1e-9, "hijack numbers at level 6: " + j(r.numbers));
    assert(r.n === 2 && r.who[0] && r.who[1] && !r.who[2] && Math.abs(r.time - r.numbers.time) < 0.01, "the burst did not take the 2 nearest: " + j(r));
    assert(r.targets.a && r.targets.b && r.targets.c, "pawns and taunt targets: " + j(r.targets));
    assert(r.friendly, "player attacks hit a hijacked enemy (or auto-aim picks it)");
    assert(r.fight.cHurt > 0 && r.fight.pawnsHurt > 0 && r.fight.heat === 0, "pawns vs enemies: " + j(r.fight));
    assert(r.shot.pawn && r.shot.player === 0 && r.shot.foe > 0 && r.hitPawn > 0, "team-aware shots: " + j(r));
    assert(r.blast.player === 0 && r.blast.enemy > 0, "a hijacked bomber's blast: " + j(r.blast));
    assert(r.taunted && !r.after.hijacked && r.after.patched && r.after.stunned && r.after.target === null && r.after.qTarget === null && !r.again, "the hijack wearing off: " + j(r));
    assert(r.xp.dead && r.xp.gems > 0, "a hijacked enemy killed by enemies dropped no XP: " + j(r.xp));
    assert(r.hud.length === 2 && /^GLITCH \d+%$/.test(r.hud[0][0]) && /^HIJACK \d+%$/.test(r.hud[1][0]) && r.hud.every(([, w]) => w < 175), "HUD passive: " + j(r.hud));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("Hackerman hijack: bosses and NULL's copies are immune, resist halves it, the cap holds, a boss intro clears pawns, slow-mo doesn't slow pawns, bosses glitch less", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "sudo", autoFire: false, autoFlame: false } });
    await page.evaluate(HIJACK_HELPERS);
    const r = await page.evaluate(() => {
      const out = {};
      progress.level = 1; // 1 per burst, 2 at once, 4s
      // resist: the enforcer needs a second coin flip and gets half the time
      const f = __mob("enforcer", 1500);
      out.resistMiss = __burst(1550, 930, 300, 0, 0.7) === 0 && !isHijacked(f);
      out.resistHit = __burst(1550, 930, 300, 0, 0.2) === 1 && Math.abs(f.hijackT - hijackTime() * HIJACK.resist) < 0.01;
      const el = Object.assign(__mob("crawler", 1700), { elite: true });
      out.elite = __burst(1700, 960, 100, 0, 0.2) === 1 && Math.abs(el.hijackT - hijackTime() * HIJACK.resist) < 0.01;
      // the cap: never more than 2 at level 1, however many bursts
      enemies.length = 0;
      for (let i = 0; i < 8; i++) __mob("crawler", 1200 + i * 60);
      for (let i = 0; i < 6; i++) __burst(1400, 960, 600, 0, 0, 0, 0);
      out.capped = enemies.filter(isHijacked).length;
      // a boss intro derezzes the pawns too (their XP stays behind)
      gems.length = 0;
      spawnOverseer();
      out.derez = { pawns: enemies.filter((e) => !e.dead && isHijacked(e)).length, gems: gems.length };
      // bosses: ACCESS DENIED (once), never hijacked; System Glitch stutters them every 2.5s at most
      game.cinematic = null;
      const o = game.boss;
      const oc = centerOf(o);
      const denied = hijackStats.denied;
      out.boss = __burst(oc.x, oc.y, 400, 0, 0) === 0 && !isHijacked(o) && hijackStats.denied === denied + 1;
      player.glitchCd = 0;
      systemGlitch(oc.x, oc.y);
      const g1 = o.glitchT;
      o.glitchT = 0;
      player.glitchCd = 0;
      systemGlitch(oc.x, oc.y);
      out.bossGlitch = { first: g1 > 0, second: o.glitchT, lock: o.glitchLock > 0 };
      // NULL's copies are immune too
      out.decoy = hijackImmune({ boss: true, decoy: true }) && hijackImmune({ def: { compromise: "immune" } }) && !hijackImmune({ def: {} });
      // slow-mo (and Time Dilation) don't slow a pawn: its timer and its legs run on real time
      startGame();
      skipIntro();
      director.firstSpawn = director.nextBossAt = 1e9;
      Object.assign(player, { x: 300, y: GROUND_Y - player.h, vx: 0, onGround: true, standingOn: GROUND });
      const pawn = __mob("crawler", 1600);
      const foe = __mob("crawler", 2600);
      const slow = __mob("crawler", 3600);
      hijack(pawn, 6);
      game.slowmo = { time: 99, scale: 0.2 };
      const x0 = [pawn.x, slow.x];
      __steps(60);
      out.slowmo = { left: Math.round(pawn.hijackT * 10) / 10, pawn: Math.round(Math.abs(pawn.x - x0[0])), other: Math.round(Math.abs(slow.x - x0[1])) };
      game.slowmo = null;
      return out;
    });
    const j = JSON.stringify;
    assert(r.resistMiss && r.resistHit && r.elite, "resist / elite: " + j(r));
    assert(r.capped === 2, "the cap did not hold: " + j(r));
    assert(r.derez.pawns === 0 && r.derez.gems > 0, "a boss intro did not clear the pawns: " + j(r.derez));
    assert(r.boss && r.decoy, "bosses / copies were not immune: " + j(r));
    assert(r.bossGlitch.first && r.bossGlitch.second === 0 && r.bossGlitch.lock, "boss glitch cooldown: " + j(r.bossGlitch));
    assert(Math.abs(r.slowmo.left - 5) < 0.15 && r.slowmo.pawn > r.slowmo.other * 2.5, "slow-mo slowed the pawn: " + j(r.slowmo));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("Hackerman hijack soak: a long busy run at level 25 with auto-fire: hijacks happen, never over the cap, no errors", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { quiet: false, settings: { character: "sudo", autoFire: true, autoFlame: true } });
    await page.evaluate(HIJACK_HELPERS);
    const r = await page.evaluate(() => {
      progress.level = 25;
      computeStats();
      game.time = 90; // everything is in the mix
      director.firstSpawn = 0;
      const s0 = { ...hijackStats };
      let over = 0;
      let peak = 0;
      for (let t = 0; t < 110 && game.state !== "over"; t += 1 / 60) {
        player.hp = stats.maxHp;
        player.heat = Math.max(player.heat, 40);
        if (game.state === "levelup") chooseUpgrade(0, true);
        update(1 / 60);
        const n = enemies.filter((e) => !e.dead && isHijacked(e)).length;
        peak = Math.max(peak, n);
        if (n > hijackCap()) over++;
        if (Math.floor(t * 60) % 300 === 0) render(performance.now() / 1000);
      }
      return { hijacks: hijackStats.hijacks - s0.hijacks, ended: hijackStats.ended - s0.ended, peak, over, cap: hijackCap(), kills: game.kills, state: game.state };
    });
    console.log("       hijack soak: " + JSON.stringify(r));
    assert(r.state === "playing" && r.hijacks >= 5 && r.ended >= 3, "too few hijacks: " + JSON.stringify(r));
    assert(r.over === 0 && r.peak <= r.cap, "more pawns than the cap: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("every runner can fire, use the special and jump with no errors", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    for (const ch of ["paine", "tetsu", "sudo", "chrome", "flyer"]) {
      await startRun(page, { quiet: false, settings: { character: ch, autoFire: true, autoFlame: true } });
      const bot = "player.hp = Math.max(player.hp, 40); player.heat = Math.max(player.heat, 50); if (Math.random() < 0.02) input.jumpQueued = true;";
      const state = await fastForward(page, 40, bot);
      assert(state === "playing", `${ch}: run ended early (${state})`);
    }
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // --------------------------------------------------------- Enemies ----
  await test("new enemies: ninja dashes, bomber blows up, enforcer shield, sniper aims then fires", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const out = {};
      const fresh = () => {
        enemies.length = 0;
        enemyShots.length = 0;
        player.hp = stats.maxHp;
        player.invuln = 0;
        player.x = 1200;
        player.y = GROUND_Y - player.h;
      };
      // ninja: wind-up, then a fast dash
      fresh();
      const n = spawnEnemy("ninja", player.x + 360, GROUND_Y - 92);
      let windup = false;
      let fast = 0;
      for (let i = 0; i < 240 && !n.dead; i++) {
        update(1 / 60);
        windup = windup || n.windup > 0;
        fast = Math.max(fast, Math.abs(n.vx));
      }
      out.ninja = { windup, fast };
      // bomber: arms near you and explodes
      fresh();
      const b = spawnEnemy("bomber", player.x + 300, player.y - 40);
      let armed = false;
      for (let i = 0; i < 300 && !b.dead; i++) {
        update(1 / 60);
        armed = armed || b.fuse > 0;
      }
      out.bomber = { armed, dead: b.dead, hurt: player.hp < stats.maxHp };
      // enforcer: shots into the shield barely scratch it
      fresh();
      const f = spawnEnemy("enforcer", player.x + 300, GROUND_Y - 116);
      update(1 / 60); // on screen: logged in the database
      f.facing = -1;
      const pcx = centerOf(player).x;
      let h = f.hp;
      damageEnemy(f, 10, { source: "zap", fromX: pcx });
      const front = h - f.hp;
      h = f.hp;
      damageEnemy(f, 10, { source: "zap", fromX: f.x + f.w + 300 });
      out.enforcer = { front, back: h - f.hp };
      // sniper: a visible aim, then a fast shot
      fresh();
      const sn = spawnEnemy("sniper", player.x + 700, player.y - 250);
      let aimed = false;
      let shot = null;
      for (let i = 0; i < 60 * 9 && !shot; i++) {
        player.hp = stats.maxHp;
        update(1 / 60);
        aimed = aimed || sn.aimT > 0;
        shot = enemyShots.find((s) => s.kind === "snipe") || null;
      }
      out.sniper = { aimed, shot: !!shot, speed: shot ? Math.hypot(shot.vx, shot.vy) : 0 };
      out.discovered = ["ninja", "bomber", "enforcer", "sniper"].every((id) => discovered.has(id));
      return out;
    });
    assert(r.ninja.windup && r.ninja.fast > 700, "ninja did not dash: " + JSON.stringify(r.ninja));
    assert(r.bomber.armed && r.bomber.dead && r.bomber.hurt, "bomber did not explode on the player: " + JSON.stringify(r.bomber));
    assert(r.enforcer.front < r.enforcer.back * 0.5, "shield did not block from the front: " + JSON.stringify(r.enforcer));
    assert(r.sniper.aimed && r.sniper.speed > 1000, "sniper did not aim and fire: " + JSON.stringify(r.sniper));
    assert(r.discovered, "new enemies were not added to the database");
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // ------------------------------------------------------ Navigation ----
  // (js/nav.js) Walkers and bosses route through a platform graph built from
  // their own jump physics; flyers spread out. Helpers run in the page.
  const NAV_HELPERS = `
    director.nextBossAt = 1e9; // (no boss walking in on a long test)
    window.__navPut = (i) => {
      const p = platforms[i];
      Object.assign(player, { x: p.x + p.w / 2 - player.w / 2, y: p.y - player.h, vx: 0, vy: 0, onGround: true, standingOn: p, invuln: 99 });
      return p;
    };
    // on the player's floor and close, or touching
    window.__navReached = (e) => overlaps(e, player) || (e.onGround && e.standingOn === player.standingOn && Math.abs(e.x + e.w / 2 - player.x - player.w / 2) < 120);
    // simulate until cond() (an invulnerable, still player); the seconds it took, or -1
    window.__navUntil = (cond, max) => {
      for (let t = 0; t < max; t += 1 / 60) {
        player.invuln = 99;
        player.hp = stats.maxHp;
        update(1 / 60);
        if (cond()) return t;
      }
      return -1;
    };
    window.__navWalker = (type, x) => Object.assign(spawnEnemy(type, x, GROUND_Y - ENEMY_TYPES[type].h, { elite: false }), { hp: 1e9, maxHp: 1e9 });
  `;

  await test("navigation: every floor can be reached from every other by each walker type and each boss (the platform graph)", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    const r = await page.evaluate(() => {
      const movers = Object.keys(ENEMY_TYPES)
        .filter((k) => ENEMY_TYPES[k].walker)
        .map((type) => navMoverFor({ type, def: ENEMY_TYPES[type] }));
      [["overseer", OVERSEER.w], ["nullptr", NULLB.w], ["goat", GOAT.w]].forEach(([type, w]) => movers.push(navMoverFor({ type, boss: true, w })));
      const out = {};
      for (const m of movers) {
        const G = navGraph(m);
        const bad = [];
        for (let a = 0; a < G.N; a++) for (let b = 0; b < G.N; b++) if (!navReachable(m, a, b)) bad.push(a + ">" + b);
        out[m.key] = { edges: G.E, kinds: [0, 1, 2].map((k) => G.kind.filter((x) => x === k).length), unreachable: bad.length, some: bad.slice(0, 6) };
      }
      // walkers called in while you're on the highest rooftop come in up there, not on the street
      const top = platforms[30];
      Object.assign(player, { x: top.x + 140, y: top.y - player.h, vx: 0, vy: 0, onGround: true, standingOn: top });
      camera.x = clamp(player.x - W / 2, 0, WORLD_W - W);
      camera.y = WORLD_TOP;
      enemies.length = 0;
      for (let i = 0; i < 12; i++) spawnAtEdge(["crawler", "ninja", "enforcer"][i % 3]);
      out.spawnDrops = enemies.map((e) => Math.round(e.y + e.h - top.y));
      enemies.length = 0;
      return out;
    });
    assert(r.spawnDrops.length === 12 && r.spawnDrops.every((d) => d < 500), "walkers spawned far below a rooftop player: " + JSON.stringify(r.spawnDrops));
    delete r.spawnDrops;
    for (const [k, v] of Object.entries(r)) assert(v.edges > 50 && v.unreachable === 0, `${k} can't get everywhere: ${JSON.stringify(v)}`);
    assert(r.enforcer.kinds[2] > 0 && r.crawler.kinds[1] > 0, "no grapple (enforcer) or drop-through moves: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("navigation: crawler, ninja and enforcer each climb from the street to a still player on every platform (rooftops and moving ones too)", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { autoFire: false, autoFlame: false } });
    await page.evaluate(NAV_HELPERS);
    const r = await page.evaluate(() => {
      const fails = [];
      const times = {};
      const launches = navStats.launches;
      const misses = navStats.fails;
      for (const type of ["crawler", "ninja", "enforcer"]) {
        let worst = 0;
        let total = 0;
        platforms.forEach((_, i) => {
          enemies.length = 0;
          const p = __navPut(i);
          const sx = clamp(p.x + p.w / 2 + (i % 2 ? 900 : -900), 60, WORLD_W - 160); // from the street, off to one side
          const e = __navWalker(type, sx);
          const t = __navUntil(() => e.dead || __navReached(e), 45);
          if (t < 0 || e.dead) fails.push(`${type} > #${i}${e.dead ? " (gone)" : ""}`);
          else {
            worst = Math.max(worst, t);
            total += t;
          }
        });
        times[type] = { worst: Math.round(worst), mean: Math.round((total / platforms.length) * 10) / 10 };
      }
      return { fails, times, launches: navStats.launches - launches, misses: navStats.fails - misses };
    });
    assert(!r.fails.length, "walkers could not reach: " + r.fails.join(", "));
    assert(r.times.crawler.worst < 30 && r.times.ninja.worst < 30 && r.times.enforcer.worst < 40, "too slow: " + JSON.stringify(r.times));
    assert(r.misses < r.launches * 0.08, "too many jumps fell short: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("navigation: 15 walkers on one route take turns at the take-off points (no pile-up, no hopping in place)", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { autoFire: false, autoFlame: false } });
    await page.evaluate(NAV_HELPERS);
    const r = await page.evaluate(() => {
      const top = __navPut(30); // the highest rooftop (3850, -280)
      const types = ["crawler", "ninja", "enforcer"];
      const list = [];
      for (let i = 0; i < 15; i++) list.push(__navWalker(types[i % 3], 3300 + (i % 3) * 4));
      const reached = list.map(() => -1);
      const misses = navStats.fails;
      let t = 0;
      __navUntil(() => {
        t += 1 / 60;
        list.forEach((e, i) => reached[i] < 0 && e.onGround && e.standingOn === top && (reached[i] = Math.round(t * 10) / 10));
        return reached.every((x) => x >= 0);
      }, 45);
      const moves = list.map((e) => e.nav.jumps + e.nav.grapples);
      return { reached, moves, misses: navStats.fails - misses, gone: list.filter((e) => e.dead).length };
    });
    assert(r.reached.every((x) => x >= 0) && !r.gone, "not everyone made it to the top: " + JSON.stringify(r));
    // the route is 5-8 moves: a few spare, never dozens of hops on the spot
    assert(Math.max(...r.moves) <= 12 && r.misses <= 2, "hopping in place / missed jumps: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("navigation: flyers reach and attack a player on the highest rooftop, and spread out instead of stacking", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { autoFire: false, autoFlame: false } });
    await page.evaluate(NAV_HELPERS);
    const r = await page.evaluate(() => {
      const out = {};
      // (the highest one: the summit of the Verity Spire since v3.3, up under the ceiling)
      const highest = platforms.reduce((a, b) => (b.y < a.y ? b : a));
      const top = __navPut(platforms.indexOf(highest));
      const px = top.x + top.w / 2;
      __navUntil(() => false, 2); // the camera climbs up with the player
      const flyer = (type, x, y) => Object.assign(spawnEnemy(type, x, y, { elite: false }), { hp: 1e9, maxHp: 1e9 });
      for (const [type, dx] of [["drone", 900], ["dragon", -900], ["sniper", 1000]]) {
        enemies.length = 0;
        enemyShots.length = 0;
        const e = flyer(type, px + dx, GROUND_Y - 300); // far below and off to the side
        const t = __navUntil(() => enemyShots.some((s) => s.owner === e), 20);
        out[type] = { t: Math.round(t * 10) / 10, gap: Math.round(Math.hypot(e.x - px, e.y - top.y)) };
      }
      enemies.length = 0;
      const reaper = flyer("reaper", px - 700, GROUND_Y - 200);
      out.reaper = Math.round(__navUntil(() => overlaps(reaper, player), 25) * 10) / 10;
      enemies.length = 0;
      const bomber = flyer("bomber", px + 800, 400);
      bomber.hp = 6;
      out.bomber = Math.round(__navUntil(() => bomber.fuse > 0 || bomber.exploded, 15) * 10) / 10;
      // four drones from one point: they spread out
      enemies.length = 0;
      const pack = [0, 1, 2, 3].map(() => Object.assign(flyer("drone", px + 500, top.y - 200), { shotCd: 99 }));
      __navUntil(() => false, 6);
      let closest = Infinity;
      pack.forEach((a, i) => pack.forEach((b, j) => j > i && (closest = Math.min(closest, Math.hypot(a.x - b.x, a.y - b.y)))));
      out.closest = Math.round(closest);
      return out;
    });
    for (const k of ["drone", "dragon", "sniper"]) assert(r[k].t >= 0 && r[k].gap < 1400, `${k} never attacked the rooftop player: ` + JSON.stringify(r));
    assert(r.reaper >= 0 && r.bomber >= 0, "the reaper / bomber never got to the rooftop player: " + JSON.stringify(r));
    assert(r.closest > 60, "drones stacked on top of each other: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("navigation: the Overseer, NULL and the GOAT chase a player up to the highest rooftop", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { autoFire: false, autoFlame: false } });
    await page.evaluate(NAV_HELPERS);
    const r = await page.evaluate(() => {
      const out = {};
      for (const [kind, spawn] of [["overseer", spawnOverseer], ["nullptr", spawnNull], ["goat", spawnGoat]]) {
        startGame();
        skipIntro();
        director.firstSpawn = 1e9;
        const top = __navPut(30);
        camera.x = clamp(top.x - W / 2, 0, WORLD_W - W);
        __navUntil(() => false, 1);
        // it arrives on the street below you
        game.time = 10;
        spawn();
        const b = game.boss;
        b.x = clamp(top.x + 700, 0, WORLD_W - b.w);
        const t = __navUntil(() => !b.parked && ((b.onGround && b.standingOn === top) || overlaps(b, player)), 40);
        // up there it still fights
        const states = new Set();
        __navUntil(() => states.add(b.state) && false, 8);
        out[kind] = { t: Math.round(t * 10) / 10, states: [...states] };
      }
      return out;
    });
    for (const k of ["overseer", "nullptr", "goat"]) assert(r[k].t >= 0, `${k} never got up to the rooftop: ` + JSON.stringify(r));
    assert(["burst", "dash", "slam", "laser"].some((s) => r.overseer.states.includes(s)), "the Overseer stopped attacking up there: " + JSON.stringify(r.overseer));
    assert(["charge", "leap", "breath"].some((s) => r.goat.states.includes(s)), "the GOAT stopped attacking up there: " + JSON.stringify(r.goat));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("navigation soak: a busy run with the player hopping between random platforms: no walker stuck, few missed jumps, cheap per frame", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { quiet: false, settings: { autoFire: false, autoFlame: false } });
    await page.evaluate(NAV_HELPERS);
    const r = await page.evaluate(() => {
      let ms = 0;
      let frames = 0;
      let peak = 0;
      const upd = updateEnemies;
      updateEnemies = (dt) => {
        const t0 = performance.now();
        upd(dt);
        ms += performance.now() - t0;
        frames++;
      };
      const s0 = { ...navStats };
      game.time = 60; // every enemy type is in the mix
      director.firstSpawn = 0;
      let worst = 0;
      let worstWho = "";
      let next = 0;
      for (let t = 0; t < 85; t += 1 / 60) {
        if (t >= next) {
          next = t + 12;
          __navPut(Math.floor(Math.random() * platforms.length));
        }
        player.invuln = 99;
        player.hp = stats.maxHp;
        if (game.state === "levelup") chooseUpgrade(0, true);
        update(1 / 60);
        peak = Math.max(peak, enemies.length);
        // stuck: no closer (by its own route estimate) while not on your floor
        enemies.forEach((e) => {
          const n = e.nav;
          if (e.dead || !n) return;
          if (n.goal !== e.__goal || n.node === n.goal || n.est < e.__best - 0.05 || n.phase !== NAV_RUN) {
            e.__goal = n.goal;
            e.__best = n.node === n.goal ? Infinity : n.est;
            e.__since = t;
          }
          if (t - e.__since > worst) {
            worst = t - e.__since;
            worstWho = `${e.type} on ${n.node} > ${n.goal}`;
          }
        });
      }
      updateEnemies = upd;
      const d = (k) => navStats[k] - s0[k];
      return { worst: Math.round(worst * 10) / 10, worstWho, peak, launches: d("launches"), misses: d("fails"), rescues: d("rescues"), ms: Math.round((ms / frames) * 1000) / 1000, state: game.state };
    });
    console.log("       soak: " + JSON.stringify(r));
    assert(r.state === "playing" && r.peak >= 20, "the soak did not get busy: " + JSON.stringify(r));
    // (waiting out one full swing of a moving platform counts as no progress: up to ~7.5 s)
    assert(r.worst < 12 && r.rescues === 0, "a walker got stuck: " + JSON.stringify(r));
    assert(r.launches > 100 && r.misses < r.launches * 0.1, "too many missed jumps: " + JSON.stringify(r));
    assert(r.ms < 4, "enemy updates are too slow: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("navigation: ?navdebug draws the graph and every route without errors", async () => {
    const { context, page, problems } = await open(browser, url + "?navdebug", { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { autoFire: false, autoFlame: false } });
    await page.evaluate(NAV_HELPERS);
    const r = await page.evaluate(() => {
      __navPut(26);
      ["crawler", "ninja", "enforcer"].forEach((t, i) => __navWalker(t, 3000 + i * 300));
      spawnEnemy("drone", 3600, 200);
      __navUntil(() => false, 3);
      render(performance.now() / 1000);
      return { on: navDebug.on, walkers: enemies.filter((e) => e.nav).length };
    });
    assert(r.on && r.walkers === 3, "navdebug: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // --------------------------------------------------------- v3.3 city ----
  await test("city: an updraft vent launches a jump from its grate (no short hop), a jump beside it doesn't; the prompt shows until two launches", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const v = vents[0]; // the plaza: from the street up to the Goldhorn roof
      const sounds = [];
      const play = synth.play;
      synth.play = (name, o) => (sounds.push(name), play(name, o));
      const hop = (x) => {
        Object.assign(player, { x: x - player.w / 2, y: GROUND_Y - player.h, vx: 0, vy: 0, onGround: true, standingOn: GROUND, invuln: 99 });
        update(1 / 60);
        const on = ventUnder(player) === v;
        let said = "";
        const hud = window.hudText;
        window.hudText = (text, ...rest) => {
          if (/UPDRAFT/.test(text)) said = text;
          return hud(text, ...rest);
        };
        render(game.time);
        window.hudText = hud;
        input.jumpQueued = true; // (a tap: the jump key is not held)
        let top = GROUND_Y;
        for (let i = 0; i < 200; i++) {
          update(1 / 60);
          top = Math.min(top, player.y + player.h);
          if (i > 5 && player.onGround) break;
        }
        return { on, said, rise: Math.round(GROUND_Y - top), gust: v.gust > 0 || sounds.includes("ventGust") };
      };
      const out = { plain: hop(v.x - 260) };
      out.first = hop(v.x + v.w / 2);
      out.second = hop(v.x + v.w / 2);
      out.third = hop(v.x + v.w / 2);
      out.uses = game.ventUses;
      synth.play = play;
      return out;
    });
    // Paine's own jump, cut short by letting go, rises ~130 px; the vent's ~850
    assert(!r.plain.on && !r.plain.said && r.plain.rise < 300, "a jump beside the vent was boosted: " + JSON.stringify(r));
    assert(r.first.on && /UPDRAFT/.test(r.first.said) && r.first.rise > 750 && r.first.gust, "the vent did not launch the player: " + JSON.stringify(r));
    assert(r.second.said && !r.third.said && r.third.rise > 750 && r.uses === 3, "the prompt should stop after two launches: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("city: walkers and the Overseer plan vent launches (nav edges) and ride them from the Goldhorn roof up to the high road", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { autoFire: false, autoFlame: false } });
    await page.evaluate(NAV_HELPERS);
    const r = await page.evaluate(() => {
      const out = { edges: {} };
      const roof = platforms[23];
      const high = 41; // a catwalk 610 px above the roof: out of reach of any jump
      // every mover has vent moves in its graph
      for (const type of Object.keys(ENEMY_TYPES).filter((k) => ENEMY_TYPES[k].walker)) {
        const G = navGraph(navMoverFor({ type, def: ENEMY_TYPES[type] }));
        out.edges[type] = G.kind.filter((k) => k === NAV_VENT).length;
      }
      const rode = (e) => e.nav && e.nav.edge >= 0 && e.nav.phase === NAV_AIR && e.nav.m.graph.kind[e.nav.edge] === NAV_VENT;
      for (const type of ["crawler", "ninja", "enforcer"]) {
        enemies.length = 0;
        __navPut(high);
        const e = __navWalker(type, roof.x + 40);
        Object.assign(e, { y: roof.y - e.h, vy: 0, onGround: true, standingOn: roof });
        let vented = false;
        const t = __navUntil(() => {
          vented = vented || rode(e);
          return __navReached(e);
        }, 40);
        out[type] = { t: Math.round(t * 10) / 10, vented };
      }
      // the Overseer chases you up the same way
      enemies.length = 0;
      game.time = 10;
      spawnOverseer();
      const b = game.boss;
      __navUntil(() => !bossLocked() && b.state !== "intro", 6);
      __navPut(high);
      Object.assign(b, { x: roof.x + 60, y: roof.y - b.h, vx: 0, vy: 0, onGround: true, standingOn: roof });
      let vented = false;
      const t = __navUntil(() => {
        vented = vented || rode(b);
        return !b.parked && ((b.onGround && b.standingOn === platforms[high]) || overlaps(b, player));
      }, 40);
      out.overseer = { t: Math.round(t * 10) / 10, vented };
      return out;
    });
    for (const [type, n] of Object.entries(r.edges)) assert(n > 0, `${type} has no vent moves: ` + JSON.stringify(r.edges));
    for (const k of ["crawler", "ninja", "enforcer", "overseer"]) assert(r[k].t >= 0 && r[k].vented, `${k} did not ride the vent up: ` + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("city: the lifts carry the player between the street and the high road (with a chime at the top), and walkers ride them too", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { autoFire: false, autoFlame: false } });
    await page.evaluate(NAV_HELPERS);
    const r = await page.evaluate(() => {
      const out = {};
      const lifts = platforms.filter((p) => p.look === "lift");
      out.count = lifts.length;
      const lift = lifts[0];
      const sounds = [];
      const play = synth.play;
      synth.play = (name, o) => (sounds.push(name), play(name, o));
      // at the bottom of its run (y = baseY + ay), step on
      game.time = lift.period / 4 - 1 / 60;
      update(1 / 60);
      out.bottom = Math.round(lift.y);
      Object.assign(player, { x: lift.x + lift.w / 2 - player.w / 2, y: lift.y - player.h, vx: 0, vy: 0, onGround: true, standingOn: lift, invuln: 99 });
      __navUntil(() => false, lift.period / 2 + 0.1);
      out.top = Math.round(player.y + player.h);
      out.riding = player.standingOn === lift;
      out.chime = sounds.includes("liftChime");
      synth.play = play;
      // walkers aboard the east lift at the bottom of its run, you on the
      // catwalk by its top: they ride it up and step off there
      const east = lifts[1];
      const deck = platforms.find((p) => p.look === "catwalk" && Math.abs(p.x + p.w - east.x) < 80);
      out.walkers = {};
      for (const type of ["crawler", "ninja", "enforcer"]) {
        game.time = Math.ceil(game.time / east.period) * east.period + east.period / 4; // (at the bottom)
        update(1 / 60);
        __navPut(platforms.indexOf(deck));
        enemies.length = 0;
        const e = __navWalker(type, east.x + east.w / 2 - ENEMY_TYPES[type].w / 2);
        Object.assign(e, { y: east.y - e.h, vy: 0, onGround: true, standingOn: east });
        let high = GROUND_Y;
        const t = __navUntil(() => {
          if (e.onGround && e.standingOn === east) high = Math.min(high, east.y);
          return __navReached(e);
        }, 30);
        out.walkers[type] = { t: Math.round(t * 10) / 10, rodeTo: Math.round(high) };
      }
      // and from the street they board a lift you ride
      __navPut(platforms.indexOf(east));
      enemies.length = 0;
      const e = __navWalker("crawler", east.x + 500);
      out.board = Math.round(__navUntil(() => __navReached(e), 30) * 10) / 10;
      return out;
    });
    assert(r.count === 2, "two lifts: " + JSON.stringify(r));
    assert(r.bottom > 850 && r.top < -300 && r.riding && r.chime, "the lift did not carry the player up: " + JSON.stringify(r));
    // (each rides up until the catwalk is in its reach: a jump, a double jump or the grapple)
    for (const [type, w] of Object.entries(r.walkers)) assert(w.t >= 0 && w.rodeTo < 0, `the ${type} did not ride the lift up: ` + JSON.stringify(r));
    assert(r.board >= 0, "a walker never boarded the lift: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("city: the Verity Spire's summit has a data terminal (hold down on it to jack in) and a crate", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    const r = await page.evaluate(() => {
      const summit = platforms.reduce((a, b) => (b.y < a.y ? b : a));
      const t = terminals.find((x) => x.floor === summit);
      const out = { look: summit.look, terminal: !!t, crate: crates.some((c) => c.platform === summit) };
      Object.assign(player, { x: t.x - player.w / 2, y: summit.y - player.h, vx: 0, vy: 0, onGround: true, standingOn: summit });
      input.keys.add("KeyS");
      for (let i = 0; i < 70 && game.state === "playing"; i++) update(1 / 60);
      input.keys.clear();
      out.state = game.state;
      return out;
    });
    assert(r.look === "summit" && r.terminal && r.crate, "the summit is missing its terminal or crate: " + JSON.stringify(r));
    assert(r.state === "breach", "the summit terminal did not open the breach: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("city: the canyon backdrop and the world's structures draw at street, mid and top heights in both modes, without per-frame gradients or new canvases", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const out = { ready: ["cityFar", "cityTowers", "cityCanyon", "cityProps"].every((k) => isReady(IMG[k])) };
      const spots = [-1, 23, platforms.indexOf(platforms.reduce((a, b) => (b.y < a.y ? b : a)))];
      const put = (i) => {
        const p = i >= 0 ? platforms[i] : null;
        Object.assign(player, { x: (p ? p.x + p.w / 2 : 900) - player.w / 2, y: (p ? p.y : GROUND_Y) - player.h, vx: 0, vy: 0, onGround: true, standingOn: p || GROUND, invuln: 99 });
        for (let k = 0; k < 120; k++) update(1 / 60); // the camera settles
      };
      const P = CanvasRenderingContext2D.prototype;
      for (const perf of [false, true]) {
        setPerfMode(perf);
        const m = { radial: 0, linear: 0, canvases: 0, cityCanvases: 0, anim: 0, colours: [] };
        for (const i of spots) {
          put(i);
          for (let k = 0; k < 20; k++) {
            update(1 / 60);
            render(game.time); // (the caches warm up: glows and tints seen for the first time)
          }
          const radial = P.createRadialGradient;
          const linear = P.createLinearGradient;
          const createEl = document.createElement;
          const anim = window.drawCityAnim;
          const cityMade = window.cityCanvas;
          window.cityCanvas = function () {
            m.cityCanvases++;
            return cityMade.apply(this, arguments);
          };
          P.createRadialGradient = function () {
            m.radial++;
            return radial.apply(this, arguments);
          };
          P.createLinearGradient = function () {
            m.linear++;
            return linear.apply(this, arguments);
          };
          document.createElement = function (tag) {
            if (String(tag).toLowerCase() === "canvas") m.canvases++;
            return createEl.apply(this, arguments);
          };
          window.drawCityAnim = function () {
            m.anim++;
            return anim.apply(this, arguments);
          };
          for (let k = 0; k < 10; k++) {
            update(1 / 60);
            render(game.time);
          }
          P.createRadialGradient = radial;
          P.createLinearGradient = linear;
          document.createElement = createEl;
          window.drawCityAnim = anim;
          window.cityCanvas = cityMade;
          // the backdrop really drew: lots of different colours across the screen
          const row = ctx.getImageData(0, Math.floor(canvas.height * 0.35), canvas.width, 1).data;
          const seen = new Set();
          for (let x = 0; x < row.length; x += 4) seen.add((row[x] >> 3) * 1024 + (row[x + 1] >> 3) * 32 + (row[x + 2] >> 3));
          m.colours.push(seen.size);
        }
        out[perf ? "perf" : "normal"] = m;
      }
      out.built = cityStruct.built && platforms.every((p) => p.city && p.city.c.width >= p.w / 2);
      out.camTop = Math.round(camera.y);
      return out;
    });
    assert(r.ready && r.built, "city art not loaded / built: " + JSON.stringify(r));
    assert(r.camTop <= -900, "the camera did not climb to the summit: " + JSON.stringify(r));
    for (const k of ["normal", "perf"]) {
      const m = r[k];
      assert(m.colours.every((n) => n > 40), `${k}: the backdrop looks empty: ` + JSON.stringify(m));
      // (other caches may still fill for a colour seen for the first time: a glow, a tint)
      assert(m.linear === 0 && m.cityCanvases === 0 && m.canvases <= 6, `${k}: gradients or canvases made every frame: ` + JSON.stringify(m));
    }
    assert(r.perf.radial === 0 && r.perf.anim === 0 && r.normal.anim > 0, "Performance mode should skip the animated bits (and normal mode draw them): " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // ------------------------------------------------------ v3.2 enemies ----
  // fresh(x): an empty street with the player standing at x. steps(n, keep):
  // n frames (level-ups picked; keep: hold the player's HP up)
  const V2_HELPERS = () => {
    window.fresh = (x = 1500) => {
      enemies.length = 0;
      enemyShots.length = 0;
      shockwaves.length = 0;
      playerShots.length = 0;
      Object.assign(player, { x, y: GROUND_Y - player.h, vx: 0, vy: 0, invuln: 0, onGround: true, standingOn: GROUND });
      player.hp = stats.maxHp;
    };
    window.steps = (n, keep = true) => {
      for (let i = 0; i < n && game.state !== "over"; i++) {
        if (keep) player.hp = stats.maxHp;
        if (game.state === "levelup") chooseUpgrade(0, true);
        update(1 / 60);
      }
    };
  };
  const V2_VIEW = { viewport: { width: 1280, height: 720 } };
  const v2Run = async (character) => {
    const { context, page, problems } = await open(browser, url, V2_VIEW);
    await startRun(page, { settings: { character, autoFire: false, autoFlame: false } });
    await page.evaluate(V2_HELPERS);
    return { context, page, problems };
  };

  await test("v3.2 Fork Bomb: rolls in, unfurls (a flash) and leaps; forks into 2 children (3 from an elite) that don't fork again; climbs to a player on a platform", async () => {
    const { context, page, problems } = await v2Run("paine");
    const r = await page.evaluate(() => {
      const out = {};
      fresh(1500);
      const f = spawnEnemy("forkbomb", 2200, GROUND_Y - 50, { elite: false });
      const x0 = f.x;
      let unfurl = 0;
      let leap = null;
      for (let i = 0; i < 60 * 5 && !leap; i++) {
        steps(1);
        if (f.state === "unfurl") unfurl++;
        if (f.state === "leap") leap = { vx: Math.round(f.vx), vy: Math.round(f.vy), frame: frame2(f) };
      }
      out.roll = { closed: Math.round(x0 - f.x), unfurl, leap, rolled: f.spin > 4 };
      damageEnemy(f, 1e6, { source: "test" });
      const kids = enemies.filter((e) => !e.dead && e.type === "forkbomb");
      out.kids = { n: kids.length, small: kids.every((k) => k.child && k.w < f.w && k.maxHp < f.maxHp) };
      kids.forEach((k) => damageEnemy(k, 1e6, { source: "test" }));
      out.grandkids = enemies.filter((e) => !e.dead && e.type === "forkbomb").length;
      const el = spawnEnemy("forkbomb", 2200, GROUND_Y - 58, { elite: true });
      damageEnemy(el, 1e6, { source: "test" });
      out.eliteKids = enemies.filter((e) => !e.dead && e.type === "forkbomb").length;
      // the player up on a platform: it finds the way up (nav.js)
      fresh(1500);
      const plat = platforms[1];
      Object.assign(player, { x: plat.x + plat.w / 2 - player.w / 2, y: plat.y - player.h, standingOn: plat });
      const c = spawnEnemy("forkbomb", 250, GROUND_Y - 50, { elite: false });
      let up = false;
      for (let i = 0; i < 60 * 10 && !up; i++) {
        player.invuln = 1;
        steps(1);
        up = c.y + c.h < plat.y + 4 && Math.abs(c.x + c.w / 2 - (plat.x + plat.w / 2)) < plat.w;
      }
      out.climbed = up;
      out.discovered = discovered.has("forkbomb");
      return out;
    });
    assert(r.roll.closed > 200 && r.roll.rolled, "the fork bomb did not roll in: " + JSON.stringify(r.roll));
    assert(r.roll.unfurl >= 10 && r.roll.leap && r.roll.leap.vy < -600 && r.roll.leap.frame === 5, "no unfurl telegraph before the leap: " + JSON.stringify(r.roll));
    assert(r.kids.n === 2 && r.kids.small && r.grandkids === 0 && r.eliteKids === 3, "fork counts: " + JSON.stringify(r));
    assert(r.climbed, "the fork bomb never reached the platform");
    assert(r.discovered, "the fork bomb is not in the DATABASE");
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.2 Packet Lobber: keeps its distance, marks the floor where you'll be and the packet lands there; shot down, burned by Flame On, parried by the blade", async () => {
    const { context, page, problems } = await v2Run("paine");
    const r = await page.evaluate(() => {
      const out = {};
      // standing still: the marker is under you (while the packet is still in the tube), and it comes down on it
      fresh(1500);
      const l = spawnEnemy("lobber", 2150, GROUND_Y - 74, { elite: false });
      l.shotCd = 0.3;
      let mark = null;
      let gone = false;
      const hp0 = player.hp;
      for (let i = 0; i < 60 * 4 && !gone; i++) {
        steps(1, false);
        const s = enemyShots.find((q) => q.kind === "packet");
        if (s && !mark) mark = { dx: Math.round(s.tx - (player.x + player.w / 2)), floor: s.ty === GROUND_Y, planted: l.state === "plant", inTube: s.phase === 0 };
        if (mark && !s) gone = true;
      }
      out.still = { mark, gone, hurt: Math.round(hp0 - player.hp), range: Math.round(Math.abs(l.x + l.w / 2 - player.x - player.w / 2)) };
      // running: the marker leads you
      fresh(1500);
      player.invuln = 99;
      const l2 = spawnEnemy("lobber", 2050, GROUND_Y - 74, { elite: false });
      l2.shotCd = 99;
      input.keys.add("KeyA");
      steps(20); // up to speed (it only fires while on screen)
      l2.shotCd = 0;
      let lead = null;
      for (let i = 0; i < 60 && lead === null; i++) {
        steps(1);
        const s = enemyShots.find((q) => q.kind === "packet");
        if (s) lead = Math.round(s.tx - (player.x + player.w / 2));
      }
      input.keys.clear();
      out.lead = lead;
      const flying = () => {
        fresh(1500);
        const lb = spawnEnemy("lobber", 2200, GROUND_Y - 74, { elite: false });
        lb.shotCd = 99;
        lobberPlant(lb, player);
        lobberLaunch(lb);
        return enemyShots.find((q) => q.kind === "packet");
      };
      // shot down by an arrow: no blast
      let s = flying();
      steps(20);
      playerShots.push({ x: s.x, y: s.y, vx: 0, vy: 0, r: 12, angle: 0, life: 1, damage: 1, pierce: 0, piercing: false, hit: new Set(), kind: "arrow" });
      const hp = player.hp;
      steps(1, false);
      out.shotDown = { gone: !enemyShots.includes(s), arrowUsed: !playerShots.some((q) => q.kind === "arrow"), unhurt: player.hp === hp };
      // burned by Flame On
      s = flying();
      steps(1);
      Object.assign(s, { x: player.x + 120, y: player.y + 40, vx: 0, vy: 0 });
      flameOn(30);
      steps(6);
      out.burned = !enemyShots.includes(s);
      // parried by Tetsu's blade (the Widow borrows the swing for the test)
      s = flying();
      steps(1);
      Object.assign(s, { x: player.x + player.w / 2 + 80, y: player.y + player.h / 2 - 6, vx: 0, vy: 0 });
      bladeSwing(0);
      out.parried = !enemyShots.includes(s);
      out.discovered = discovered.has("lobber");
      return out;
    });
    assert(r.still.mark && r.still.mark.planted && r.still.mark.inTube && Math.abs(r.still.mark.dx) < 40 && r.still.mark.floor, "no marker under a player standing still: " + JSON.stringify(r.still));
    assert(r.still.gone && r.still.hurt > 0, "the packet did not land on the player: " + JSON.stringify(r.still));
    assert(r.still.range >= 380 && r.still.range <= 820, "the Lobber did not keep its distance: " + JSON.stringify(r.still));
    assert(r.lead !== null && r.lead < -120, "the marker did not lead a running player: " + r.lead);
    assert(r.shotDown.gone && r.shotDown.arrowUsed && r.shotDown.unhurt, "shooting a packet down: " + JSON.stringify(r.shotDown));
    assert(r.burned && r.parried && r.discovered, "Flame On / the blade did not stop packets: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.2 Legacy Monolith: plates soak chip damage, piercing arrows / dashes / DoTs get through, a broken plate exposes that side; no knockback; the slam's shockwaves stop at its floor's edges", async () => {
    const { context, page, problems } = await v2Run("paine");
    const r = await page.evaluate(() => {
      const out = {};
      fresh(1500);
      const m = spawnEnemy("monolith", 1900, GROUND_Y - 150, { elite: false });
      m.hp = m.maxHp = 1e5;
      m.facing = -1;
      m.slamCd = m.chargeCd = 99;
      const px = player.x;
      const hit = (amount, opts) => {
        const h = m.hp;
        damageEnemy(m, amount, opts);
        return Math.round((h - m.hp) * 100) / 100;
      };
      out.chip = hit(7, { source: "em", fromX: px }); // an EM wave on the front plate
      out.orbit = hit(9, { source: "orbit" }); // no direction: the crown
      out.heavy = hit(30, { source: "arrow", fromX: px });
      out.pierce = hit(20, { source: "arrow", fromX: px, pierce: true });
      out.burn = hit(5, { source: "bleed" });
      const crown = m.plates[2].hp;
      out.cleave = hit(10, { source: "dash", breaksGuard: true });
      out.crownLoss = Math.round(crown - m.plates[2].hp);
      damageEnemy(m, 1, { source: "arrow", fromX: px, kbX: 900, kbY: -400, knock: true });
      out.kb = [m.kbX, m.kbY];
      let n = 0;
      while (m.plates[0].hp > 0 && n++ < 20) hit(10, { source: "blade-heavy", fromX: px, breaksGuard: true });
      out.broken = { front: m.plates[0].hp <= 0, back: m.plates[1].hp > 0, debris: debris2.length };
      out.exposed = hit(7, { source: "em", fromX: px });
      out.backStill = hit(7, { source: "em", fromX: m.x + m.w + 300 });
      // the slam: a wind-up, then shockwaves both ways that hit you on its floor
      fresh(1500);
      const s = spawnEnemy("monolith", 1850, GROUND_Y - 150, { elite: false });
      s.hp = s.maxHp = 1e5;
      s.slamCd = 0;
      s.chargeCd = 99;
      let wind = 0;
      let waves = 0;
      let hurt = false;
      for (let i = 0; i < 60 * 3 && !hurt; i++) {
        const hp = player.hp;
        steps(1, false);
        if (s.state === "slamWind") wind++;
        waves = Math.max(waves, shockwaves.filter((w) => w.owner === s).length);
        if (player.hp < hp) hurt = true;
      }
      out.slam = { wind, waves, hurt };
      // on a platform the waves stop at its edges
      fresh(4800);
      const p = platforms[13];
      const t = spawnEnemy("monolith", p.x + 70, p.y - 150, { elite: false });
      t.slamCd = t.chargeCd = 99;
      t.stun = 5; // (stays put: it would drop down after the player)
      steps(3);
      shockwaves.length = 0;
      monolithSlam(t);
      out.onPlat = t.standingOn === p;
      out.edge =
        shockwaves.length === 2 &&
        shockwaves.every((w) => {
          const end = w.x + w.dir * w.speed * w.life;
          return end >= p.x - 30 && end <= p.x + p.w + 30;
        });
      out.discovered = discovered.has("monolith");
      return out;
    });
    assert(r.chip === 0.7 && r.orbit === 0.9, "chip damage got through the plates: " + JSON.stringify(r));
    assert(r.heavy === 21 && r.pierce === 20 && r.burn === 5, "heavy / piercing / DoT damage: " + JSON.stringify(r));
    assert(r.cleave === 10 && r.crownLoss === 30, "the dash did not cleave (x3 on the plate): " + JSON.stringify(r));
    assert(r.kb[0] === 0 && r.kb[1] === 0, "the Monolith was knocked back: " + r.kb);
    assert(r.broken.front && r.broken.back && r.broken.debris >= 1, "plates: " + JSON.stringify(r.broken));
    assert(r.exposed === 7 && r.backStill === 0.7, "a broken plate's side should take full damage: " + JSON.stringify(r));
    assert(r.slam.wind >= 30 && r.slam.waves === 2 && r.slam.hurt, "slam: " + JSON.stringify(r.slam));
    assert(r.onPlat && r.edge && r.discovered, "the waves ran past the platform's edges: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.2 Hotfix: tethers to the most hurt ally and heals it, shields it for one hit, keeps away; its shields pop when it dies; shot down, it stops healing", async () => {
    const { context, page, problems } = await v2Run("paine");
    const r = await page.evaluate(() => {
      const out = {};
      fresh(1500);
      player.invuln = 99;
      const hurt = spawnEnemy("enforcer", 2200, GROUND_Y - 116, { elite: false });
      hurt.hp = hurt.maxHp * 0.4;
      const fine = spawnEnemy("enforcer", 1950, GROUND_Y - 116, { elite: false });
      const h = spawnEnemy("hotfix", 2400, GROUND_Y - 420, { elite: false });
      const hold = () => {
        hurt.x = 2200;
        fine.x = 1950;
      };
      const hp0 = hurt.hp;
      let tether = 0;
      for (let i = 0; i < 60 * 3; i++) {
        hold();
        steps(1);
        if (h.tether1 === hurt) tether++;
      }
      out.heal = { picked: h.ally === hurt, tether, healed: Math.round(hurt.hp - hp0), shield: hurt.bubble === h, away: Math.round(Math.abs(h.x + h.w / 2 - player.x - player.w / 2)) };
      const before = hurt.hp;
      damageEnemy(hurt, 25, { source: "arrow", fromX: hurt.x + hurt.w + 50 });
      out.block = { blocked: hurt.hp === before, popped: !hurt.bubble };
      h.bubbleCd = 0;
      hold();
      steps(2);
      out.reshield = hurt.bubble === h;
      damageEnemy(h, 1e6, { source: "test" });
      out.afterDeath = !hurt.bubble;
      // an arrow shoots a Hotfix out of the sky: no healing while it's down
      const h2 = spawnEnemy("hotfix", 2350, GROUND_Y - 420, { elite: false });
      h2.hp = h2.maxHp = 1e4;
      for (let i = 0; i < 30; i++) {
        hold();
        steps(1);
      }
      hurt.hp = hurt.maxHp * 0.3;
      arrowHit({ vx: 1, x: h2.x, y: h2.y, damage: 10, piercing: false }, h2);
      const hp1 = hurt.hp;
      for (let i = 0; i < 20; i++) {
        hold();
        steps(1);
      }
      out.downed = { downed: !!h2.downed, noHeal: hurt.hp === hp1 };
      out.discovered = discovered.has("hotfix");
      return out;
    });
    assert(r.heal.picked && r.heal.tether > 60 && r.heal.healed > 0, "the Hotfix did not tether and heal the hurt ally: " + JSON.stringify(r.heal));
    assert(r.heal.shield && r.heal.away > 360, "no shield, or it came close: " + JSON.stringify(r.heal));
    assert(r.block.blocked && r.block.popped && r.reshield, "the one-hit shield: " + JSON.stringify(r));
    assert(r.afterDeath, "the shield outlived its Hotfix");
    assert(r.downed.downed && r.downed.noHeal && r.discovered, "a downed Hotfix: " + JSON.stringify(r.downed));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.2 Rate Limiter: inside its 429 field weapons recharge at half speed and the special is locked (the HUD says so); outside it's normal; a dash collapses the field", async () => {
    const { context, page, problems } = await v2Run("tetsu");
    const r = await page.evaluate(() => {
      const out = {};
      fresh(1500);
      const rl = spawnEnemy("ratelimiter", 1700, GROUND_Y - 150, { elite: false });
      rl.pulseCd = 99;
      const run = (n) => {
        for (let i = 0; i < n; i++) {
          rl.x = 1700;
          rl.vx = 0;
          steps(1);
        }
      };
      run(60);
      out.field = Math.round(rl.fieldR);
      player.zapCd = 1;
      run(30);
      out.inside = { throttled: player.throttleT > 0, zap: +player.zapCd.toFixed(2) };
      const texts = [];
      const h = hudText;
      hudText = function (t) {
        texts.push(String(t));
        return h.apply(this, arguments);
      };
      try {
        render(performance.now() / 1000);
      } finally {
        hudText = h;
      }
      out.hud = texts.some((t) => /429 THROTTLED/.test(t));
      player.heat = 100;
      input.specialQueued = true;
      run(1);
      out.locked = { dash: !!player.dash, heat: player.heat };
      // step out: back to normal
      player.x = 2700;
      run(30);
      player.zapCd = 1;
      run(30);
      out.outside = { throttled: player.throttleT > 0, zap: +player.zapCd.toFixed(2) };
      input.specialQueued = true;
      run(1);
      out.free = !!player.dash && player.heat < 100;
      // a dash (or a finisher) cuts the field
      run(30);
      player.x = 1500;
      run(10);
      out.backIn = player.throttleT > 0;
      damageEnemy(rl, 5, { source: "dash", breaksGuard: true });
      run(30);
      out.cut = { collapse: rl.collapseT > 0, r: Math.round(rl.fieldR), throttled: player.throttleT > 0 };
      run(60 * 3);
      out.regrown = Math.round(rl.fieldR);
      out.discovered = discovered.has("ratelimiter");
      return out;
    });
    assert(r.field >= 240, "the field did not grow: " + r.field);
    assert(r.inside.throttled && Math.abs(r.inside.zap - 0.75) < 0.03, "inside, weapons should recharge at half speed: " + JSON.stringify(r.inside));
    assert(r.hud, "no 429 THROTTLED on the HUD");
    assert(!r.locked.dash && r.locked.heat === 100, "the special was not locked: " + JSON.stringify(r.locked));
    assert(!r.outside.throttled && Math.abs(r.outside.zap - 0.5) < 0.03, "outside: " + JSON.stringify(r.outside));
    assert(r.free, "the special stayed locked outside the field");
    assert(r.backIn && r.cut.collapse && r.cut.r === 0 && !r.cut.throttled, "the dash did not collapse the field: " + JSON.stringify(r));
    assert(r.regrown >= 240 && r.discovered, "the field never came back: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.2 enemies vs the hijack: a hijacked Fork Bomb's children join your side, a hijacked Hotfix heals your pawns (not enemies), a hijacked Rate Limiter jams enemies (not you)", async () => {
    const { context, page, problems } = await v2Run("sudo");
    const r = await page.evaluate(() => {
      const out = {};
      fresh(1500);
      const f = spawnEnemy("forkbomb", 1900, GROUND_Y - 50, { elite: false });
      hijack(f, 6);
      damageEnemy(f, 1e6, { source: "test" });
      const kids = enemies.filter((e) => !e.dead && e.type === "forkbomb");
      out.kids = { n: kids.length, hijacked: kids.every((k) => isHijacked(k)) };
      // a hijacked Hotfix patches up a hurt pawn and ignores a hurt enemy
      fresh(1500);
      const pawn = spawnEnemy("enforcer", 2000, GROUND_Y - 116, { elite: false });
      const foe = spawnEnemy("enforcer", 2350, GROUND_Y - 116, { elite: false });
      hijack(pawn, 30);
      pawn.hp = pawn.maxHp * 0.4;
      foe.hp = foe.maxHp * 0.3;
      const h = spawnEnemy("hotfix", 2150, GROUND_Y - 420, { elite: false });
      hijack(h, 30);
      const p0 = pawn.hp;
      const f0 = foe.hp;
      for (let i = 0; i < 90; i++) {
        pawn.x = 2000;
        foe.x = 2350;
        steps(1);
      }
      out.hotfix = { ally: h.ally === pawn, healedPawn: pawn.hp > p0, foeUnhealed: foe.hp <= f0 };
      // a hijacked Rate Limiter: its field slows enemies, not the player
      fresh(1500);
      const rl = spawnEnemy("ratelimiter", 1650, GROUND_Y - 150, { elite: false });
      hijack(rl, 30);
      const c = spawnEnemy("crawler", 1700, GROUND_Y - 48, { elite: false });
      c.hp = c.maxHp = 1e4;
      for (let i = 0; i < 40; i++) {
        rl.x = 1650;
        c.x = 1700;
        steps(1);
      }
      out.limiter = { field: Math.round(rl.fieldR), playerFree: !(player.throttleT > 0), enemySlowed: c.slowT > 0 && c.slowMul < 1 };
      return out;
    });
    assert(r.kids.n === 2 && r.kids.hijacked, "the children did not inherit the hijack: " + JSON.stringify(r.kids));
    assert(r.hotfix.ally && r.hotfix.healedPawn && r.hotfix.foeUnhealed, "the hijacked Hotfix: " + JSON.stringify(r.hotfix));
    assert(r.limiter.field > 100 && r.limiter.playerFree && r.limiter.enemySlowed, "the hijacked Rate Limiter: " + JSON.stringify(r.limiter));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.2 enemies: they join the director's mix on schedule, walkers spawn on floors, three new squads, DATABASE entries; a bot run with them has no errors", async () => {
    const { context, page, problems } = await open(browser, url, V2_VIEW);
    await startRun(page, { settings: { character: "sudo", autoFire: true, autoFlame: true } });
    await page.evaluate(V2_HELPERS);
    const r = await page.evaluate(() => {
      const out = {};
      const ids = ["forkbomb", "lobber", "hotfix", "ratelimiter", "monolith"];
      out.data = ids.every((id) => {
        const d = ENEMY_TYPES[id];
        return d.v2 && d.from > 0 && d.weight > 0 && d.maxAlive > 0 && d.desc && d.lore && ["normal", "resist", "immune"].includes(d.compromise);
      });
      out.resist = ["monolith", "ratelimiter"].every((id) => ENEMY_TYPES[id].compromise === "resist");
      // the director: what it picks at a given time (spawning stubbed out)
      const real = spawnAtEdge;
      const picks = (t) => {
        const seen = new Set();
        spawnAtEdge = (type) => seen.add(type);
        enemies.length = 0;
        Object.assign(director, { stage: STAGE.start, nextBossAt: 1e9, squadAt: 1e9, firstSpawn: 0, acc: 0 });
        game.time = t;
        for (let i = 0; i < 60 * 200; i++) updateDirector(1 / 60);
        spawnAtEdge = real;
        return ids.filter((id) => seen.has(id));
      };
      out.at50 = picks(50);
      out.at200 = picks(200);
      // edge spawns: walkers on a floor, the Hotfix in the sky
      fresh(3000);
      game.time = 30;
      ids.forEach((id) => spawnAtEdge(id));
      out.spawned = ids.every((id) => enemies.some((e) => e.type === id));
      steps(30);
      out.grounded = enemies.filter((e) => e.def.walker && e.def.v2).every((e) => e.onGround || !!e.nav);
      out.flyer = enemies.filter((e) => e.type === "hotfix").every((e) => e.y < GROUND_Y - 150);
      // the squads
      out.squads = ["forkstorm", "artillery", "siege"].map((id) => {
        fresh(3000);
        const q = SQUADS.find((s) => s.id === id);
        q.make();
        return [id, q.from, enemies.map((e) => e.type).sort().join(",")];
      });
      // seen: in the DATABASE
      fresh(3000);
      ids.forEach((id, i) => spawnEnemy(id, 2700 + i * 120, ENEMY_TYPES[id].walker ? GROUND_Y - ENEMY_TYPES[id].h : GROUND_Y - 400, { elite: false }));
      steps(2);
      out.db = ids.every((id) => discovered.has(id));
      return out;
    });
    assert(r.data && r.resist, "the data entries: " + JSON.stringify(r));
    assert(r.at50.join() === "forkbomb" && r.at200.length === 5, "the director's mix: " + JSON.stringify([r.at50, r.at200]));
    assert(r.spawned && r.grounded && r.flyer, "edge spawns: " + JSON.stringify(r));
    const squads = Object.fromEntries(r.squads.map(([id, from, types]) => [id, { from, types }]));
    assert(squads.forkstorm.types === "forkbomb,forkbomb,forkbomb,forkbomb,forkbomb,forkbomb", "FORK STORM: " + JSON.stringify(squads.forkstorm));
    assert(squads.artillery.types === "enforcer,lobber,lobber" && squads.siege.types === "hotfix,hotfix,monolith", "squads: " + JSON.stringify(squads));
    assert(r.db, "the new enemies were not added to the DATABASE");
    // a minute with all of them in the mix: no errors, the run goes on
    await page.evaluate(() => {
      enemies.length = 0;
      Object.assign(director, { stage: STAGE.start, nextBossAt: 1e9, squadAt: game.time + 5, firstSpawn: 0, acc: 0 });
      game.time = 200;
      director.squadAt = 205;
    });
    const state = await fastForward(page, 60, "player.hp = Math.max(player.hp, 60); player.heat = Math.max(player.heat, 50); if (Math.random() < 0.02) input.jumpQueued = true;");
    assert(state === "playing", "the run ended: " + state);
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("bosses: the Overseer (minions derez, no spawns, vents), then NULL, then the GOAT as final boss; beating it wins", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { quiet: false, settings: { autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const out = {};
      const step = (n) => {
        for (let i = 0; i < n && game.state !== "over"; i++) {
          player.hp = stats.maxHp;
          if (game.state === "levelup") chooseUpgrade(0, true);
          update(1 / 60);
        }
      };
      director.firstSpawn = 0;
      step(240);
      out.minionsBefore = enemies.filter((e) => !e.dead).length;
      game.time = director.nextBossAt;
      step(2);
      const o = game.boss;
      out.overseer = !!o && o.type === "overseer" && director.stage === STAGE.overseer && STAGE.overseer === 1;
      out.locked = bossLocked();
      out.minionsAfter = enemies.filter((e) => !e.dead && !e.boss).length;
      const states = new Set();
      for (let i = 0; i < 60 * 45; i++) {
        step(1);
        states.add(o.state);
      }
      out.states = [...states];
      out.spawnedDuringBoss = enemies.filter((e) => !e.dead && !e.boss).length;
      out.grounded = o.y + o.h <= GROUND_Y + 1;
      damageEnemy(o, o.hp + 1, { source: "test" });
      step(5);
      out.afterOverseer = { stage: director.stage, wait: Math.round(director.nextBossAt - game.time), defeated: game.bossesDefeated };
      // NULL is next (its own test below covers the fight): wait out its
      // entrance, then delete it
      director.nextBossAt = game.time;
      step(2);
      const n = game.boss;
      out.nullNext = !!n && n.type === "nullptr" && director.stage === STAGE.nullptr && BOSSES.nullptr.title === "Second boss";
      for (let i = 0; i < 600 && (n.parked || bossLocked()); i++) step(1);
      damageEnemy(n, n.hp + 1, { source: "test" });
      step(5);
      out.afterNull = { stage: director.stage, wait: Math.round(director.nextBossAt - game.time), defeated: game.bossesDefeated, copies: enemies.filter((e) => !e.dead && e.type === "nullptr").length };
      director.nextBossAt = game.time;
      step(2);
      const g = game.boss;
      out.goat = !!g && g.type === "goat" && director.stage === STAGE.goat && BOSSES.goat.title === "Final boss";
      const gStates = new Set();
      for (let i = 0; i < 60 * 40; i++) {
        step(1);
        gStates.add(g.state);
        if (i === 60 * 20) g.hp = g.maxHp * 0.5; // into phase 2
      }
      out.goatStates = [...gStates];
      out.phase = g.phase;
      damageEnemy(g, g.hp + 1, { source: "test" });
      step(10);
      out.dying = !!game.goatDeath && game.state === "playing";
      step(60 * 3);
      out.won = game.won;
      out.state = game.state;
      return out;
    });
    assert(r.minionsBefore > 0 && r.minionsAfter === 0, "minions did not derez for the boss: " + JSON.stringify(r));
    assert(r.overseer && r.locked, "the Overseer did not make a locked entrance: " + JSON.stringify(r));
    assert(["burst", "dash", "slam", "laser"].filter((s) => r.states.includes(s)).length >= 3, "Overseer used too few attacks: " + r.states.join(","));
    assert(!r.states.includes("laser") || r.states.includes("vent"), "the Overseer did not vent after its laser: " + r.states.join(","));
    assert(r.spawnedDuringBoss === 0, "minions spawned during the boss fight: " + r.spawnedDuringBoss);
    assert(r.grounded, "the Overseer is not on the ground");
    assert(r.afterOverseer.stage === 2 && r.afterOverseer.wait > 10 && r.afterOverseer.defeated === 1, "no interlude after the Overseer: " + JSON.stringify(r.afterOverseer));
    assert(r.nullNext, "NULL did not arrive second: " + JSON.stringify(r));
    assert(r.afterNull.stage === 4 && r.afterNull.wait > 10 && r.afterNull.defeated === 2 && r.afterNull.copies === 0, "no interlude after NULL: " + JSON.stringify(r.afterNull));
    assert(r.goat, "the GOAT did not arrive as the final boss");
    assert(["charge", "leap", "breath"].filter((s) => r.goatStates.includes(s)).length >= 2, "GOAT used too few attacks: " + r.goatStates.join(","));
    assert(r.phase >= 1 && r.goatStates.includes("roar"), "GOAT did not enrage with a roar: " + JSON.stringify(r));
    assert(r.dying, "no death sequence for the GOAT");
    assert(r.won && r.state === "over", "killing the GOAT did not win: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("NULL: glitch entrance, one real among its copies (hits pop copies), blink glyph, shuriken fan, rail snipe, phases, rewards; Overseer > NULL > GOAT to a win", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { quiet: false, settings: { autoFire: false, autoFlame: false, lives: 3 } }); // (the 3-lives reward: a life back; 1 life: v3.4 SYSTEMS tests)
    const r = await page.evaluate(() => {
      const out = { order: [] };
      const step = (k) => {
        for (let i = 0; i < k && game.state !== "over"; i++) {
          player.hp = stats.maxHp;
          if (game.state === "levelup") chooseUpgrade(0, true);
          update(1 / 60);
        }
      };
      const until = (cond, max = 600) => {
        let i = 0;
        while (!cond() && i++ < max) step(1);
        return i;
      };
      const figures = () => enemies.filter((e) => !e.dead && e.type === "nullptr");
      const minions = () => enemies.filter((e) => !e.dead && !e.boss).length;
      const draw = () => render(performance.now() / 1000); // the drawing code must not throw either
      director.firstSpawn = 0;
      step(240);
      // The Overseer first
      game.time = director.nextBossAt;
      step(2);
      const o = game.boss;
      out.order.push(o.type);
      step(60 * 4);
      damageEnemy(o, o.hp + 1, { source: "test" });
      step(5);
      out.interlude1 = { stage: director.stage, wait: Math.round(director.nextBossAt - game.time) };
      step(60 * 3);
      out.minionsBefore = minions();

      // ---- The entrance: fragments converge into one figure, its own card, then copies
      director.nextBossAt = game.time;
      step(2);
      const n = game.boss;
      gems.length = 0; // (no XP lying around while NULL is measured: a level-up's surge burns the shots being counted)
      out.order.push(n.type);
      out.entrance = { stage: director.stage, locked: bossLocked(), card: game.cinematic.style, title: game.cinematic.title, minions: minions(), parked: n.parked, cloaked: n.cloaked };
      step(30);
      out.entrance.frags = nullFx.frags.length;
      draw();
      until(() => n.formed);
      out.entrance.formed = !n.parked;
      until(() => !bossLocked());
      const figs = figures();
      out.split = { figures: figs.length, real: figs.filter((e) => !e.decoy).length, label: nullTargetLabel(n), cloaked: n.cloaked };
      draw();

      // ---- Copies attack too, but weakly
      const d = figs.find((e) => e.decoy);
      enemyShots.length = 0;
      player.invuln = 2; // (so none of them is used up on you before it's counted)
      nullState(d, "toss");
      until(() => d.step === 1, 40); // (counted on the frame they leave its hand)
      const holo = enemyShots.filter((s) => s.kind === "shuriken" && s.holo);
      out.copyAttack = { shots: holo.length, damage: holo.length ? holo[0].damage : 0, owner: holo.every((s) => s.owner === n) };

      // ---- Hitting a copy pops it (no damage to NULL) and reveals the real one
      const hp0 = n.hp;
      damageEnemy(d, 5, { source: "test" });
      step(1);
      out.pop = { dead: d.dead, untouched: n.hp === hp0, reveal: n.revealT > 0, label: nullTargetLabel(n), cloaked: n.cloaked, real: figures().filter((e) => !e.decoy).length };
      until(() => !n.parked);
      const hp2 = n.hp;
      damageEnemy(n, 10, { source: "test" });
      out.realHit = n.hp < hp2;
      draw();

      // ---- Blink: it dissolves, a glyph marks where it will be, then it's there and slashes
      figures().filter((e) => e.decoy).forEach((e) => popDecoy(e, true));
      until(() => !n.parked && n.onGround);
      n.chainLeft = n.chainIdx = 0;
      nullState(n, "blink");
      until(() => n.parked, 60);
      const g = n.glyph;
      out.blink = { glyph: !!g && nullFx.glyphs.includes(g), parked: n.parked, cloaked: n.cloaked };
      draw();
      const hp1 = n.hp;
      damageEnemy(n, 50, { source: "test" });
      out.blink.untouchable = n.hp === hp1;
      out.blink.wait = until(() => !n.parked, 120) / 60;
      out.blink.tell = g ? g.tell : 0;
      out.blink.atGlyph = g ? Math.abs(n.x + n.w / 2 - g.x) < 40 : false;
      out.blink.glyphGone = !nullFx.glyphs.includes(g);
      until(() => nullFx.slashes.length > 0, 60);
      out.blink.slashed = nullFx.slashes.length > 0;
      draw();

      // ---- Shuriken fan: a glint first, then spinning stars at different speeds
      until(() => n.state === "move" && n.onGround, 240);
      enemyShots.length = 0;
      player.invuln = 3;
      nullState(n, "fan");
      step(5);
      out.fan = { beforeThrow: enemyShots.length };
      until(() => n.step >= 1, 60); // counted on the frame they leave its hand
      const stars = enemyShots.filter((s) => s.kind === "shuriken");
      const angles = stars.map((s) => Math.atan2(s.vy, s.vx));
      Object.assign(out.fan, { n: stars.length, speeds: new Set(stars.map((s) => Math.round(Math.hypot(s.vx, s.vy)))).size, owner: stars.every((s) => s.owner === n), spread: Math.max(...angles) - Math.min(...angles) });
      draw();

      // ---- Rail snipe: an aim line that tracks, then locks, then one fast shot
      until(() => n.state === "move" && n.onGround, 240);
      enemyShots.length = 0;
      nullState(n, "snipe");
      until(() => !!n.aim, 300);
      out.snipe = { aiming: !!n.aim, lockedAtFirst: !!(n.aim && n.aim.locked), railsWhileAiming: nullFx.rails.length };
      draw();
      until(() => n.aim && n.aim.locked, 120);
      out.snipe.locked = !!(n.aim && n.aim.locked);
      const locked = n.aim && n.aim.angle;
      step(4);
      out.snipe.held = !n.aim || n.aim.angle === locked;
      out.snipe.railsAtLock = nullFx.rails.length;
      until(() => nullFx.rails.length > 0, 60);
      const rail = nullFx.rails[0];
      out.snipe.fired = !!rail && rail.owner === n && Math.abs(Math.atan2(rail.uy, rail.ux) - locked) < 1e-6;
      draw();
      out.minionsDuring = minions();

      // ---- Phases: more copies below 60%, STACK OVERFLOW below 25%
      until(() => !n.parked && n.state === "move", 300);
      n.hp = n.maxHp * 0.5;
      let peak = 0; // copies can expire or blink out, so take the peak over the second
      for (let i = 0; i < 60; i++) {
        step(1);
        peak = Math.max(peak, figures().filter((e) => e.decoy).length);
      }
      out.phase1 = { phase: n.phase, copies: peak };
      until(() => !n.parked, 300);
      n.hp = n.maxHp * 0.2;
      step(1);
      out.phase2 = { phase: n.phase, banner: game.banner && game.banner.text, state: n.state, chain: n.chainLeft };
      out.phase2.coredump = until(() => n.state === "coredump", 600) < 600;
      step(2);
      out.phase2.exposed = n.vulnT > 0;
      draw();

      // ---- Rewards: +1 life (a heal when full), the RARE CACHE and a DATA CORE (one more level)
      director.firstSpawn = 1e9; // no XP from here on: the next level-up is ours
      gems.length = 0;
      game.lives = 2;
      until(() => !n.parked && !bossLocked());
      // (far from NULL: v3.5.2: the core it drops flies to us all the same)
      Object.assign(player, { x: clamp(n.x + (n.x > WORLD_W / 2 ? -1000 : 1000), 100, WORLD_W - 200), y: GROUND_Y - player.h, vx: 0, vy: 0 });
      damageEnemy(n, n.hp + 1, { source: "test" });
      step(2);
      out.killed = { dead: n.dead, stage: director.stage, copies: figures().length, defeated: game.bossesDefeated };
      // its death plays out, then the rewards (step() would pick the core's level-up unseen)
      const playOn = (done) => {
        let i = 0;
        while (game.state === "playing" && !done() && i++ < 300) {
          player.hp = stats.maxHp;
          update(1 / 60);
        }
        return i;
      };
      playOn(() => progress.rareCache);
      draw();
      out.reward = { lives: game.lives, cache: progress.rareCache, banner: game.banner ? game.banner.text : "", wait: Math.round(director.nextBossAt - game.time), core: gems.filter((g) => g.core).length, level: progress.level };
      const flight = playOn(() => false); // (its level-up opens as it reaches us)
      out.cache = { state: game.state, level: progress.level, allRare: currentChoices.length > 0 && currentChoices.every((c) => c.rare), flight: Math.round((flight / 60) * 10) / 10, cores: gems.filter((g) => g.core).length };
      chooseUpgrade(0, true);
      out.cache.spent = !progress.rareCache;

      // ---- Then the GOAT, to a win
      director.nextBossAt = game.time;
      step(2);
      const goat = game.boss;
      out.order.push(goat.type);
      out.goatStage = director.stage === STAGE.goat;
      step(60 * 5);
      damageEnemy(goat, goat.hp + 1, { source: "test" });
      step(60 * 4);
      out.won = game.won && game.state === "over";
      out.bossesDefeated = game.bossesDefeated;
      return out;
    });
    const j = JSON.stringify;
    assert(r.order.join(">") === "overseer>nullptr>goat", "boss order: " + r.order.join(">"));
    assert(r.interlude1.stage === 2 && r.interlude1.wait >= 30, "no interlude before NULL: " + j(r.interlude1));
    assert(r.minionsBefore > 0, "no minions in the interlude to derez");
    const e = r.entrance;
    assert(e.stage === 3 && e.locked && e.card === "nullptr" && e.title === "NULL" && e.minions === 0, "NULL's entrance: " + j(e));
    assert(e.parked && e.frags > 20 && e.formed, "no fragments converging into NULL: " + j(e));
    assert(r.split.figures === 3 && r.split.real === 1 && r.split.label === "REAL TARGET: ?" && r.split.cloaked, "NULL did not split into copies: " + j(r.split));
    assert(r.copyAttack.shots === 2 && r.copyAttack.damage < 10 && r.copyAttack.owner, "the copies don't attack (weakly): " + j(r.copyAttack));
    assert(r.pop.dead && r.pop.untouched && r.pop.reveal && r.pop.label === "REAL TARGET: LOCKED" && !r.pop.cloaked && r.pop.real === 1, "hitting a copy did not pop it and reveal NULL: " + j(r.pop));
    assert(r.realHit, "hitting the real NULL did no damage");
    const b = r.blink;
    assert(b.glyph && b.parked && b.cloaked && b.untouchable, "no glyph while NULL is gone (or it could be hit): " + j(b));
    assert(b.wait >= b.tell - 0.05 && b.atGlyph && b.glyphGone && b.slashed, "NULL did not reappear at its glyph after the tell and slash: " + j(b));
    assert(r.fan.beforeThrow === 0 && r.fan.n === 5 && r.fan.speeds >= 4 && r.fan.owner && r.fan.spread > 0.6, "shuriken fan: " + j(r.fan));
    const s = r.snipe;
    assert(s.aiming && !s.lockedAtFirst && s.railsWhileAiming === 0 && s.locked && s.held && s.railsAtLock === 0 && s.fired, "rail snipe telegraph: " + j(s));
    assert(r.minionsDuring === 0, "minions spawned during NULL: " + r.minionsDuring);
    assert(r.phase1.phase === 1 && r.phase1.copies === 3, "below 60% NULL should make more copies: " + j(r.phase1));
    const p2 = r.phase2;
    assert(p2.phase === 2 && p2.banner === "STACK OVERFLOW" && p2.state === "blink" && p2.chain === 2 && p2.coredump && p2.exposed, "STACK OVERFLOW: " + j(p2));
    assert(r.killed.dead && r.killed.stage === 4 && r.killed.copies === 0 && r.killed.defeated === 2, "NULL's defeat: " + j(r.killed));
    assert(r.reward.lives === 3 && r.reward.cache && r.reward.core === 1 && /RARE CACHE/.test(r.reward.banner) && r.reward.wait >= 25, "NULL's rewards: " + j(r.reward));
    assert(r.cache.state === "levelup" && r.cache.level === r.reward.level + 1 && r.cache.allRare && r.cache.spent, "the DATA CORE's level-up with the RARE CACHE: " + j(r.cache));
    assert(r.cache.flight < 2 && !r.cache.cores, "the DATA CORE did not fly to us from 1000 px away: " + j(r.cache));
    assert(r.goatStage && r.won && r.bossesDefeated === 3, "no win after all three bosses: " + j(r));
    // With all 3 lives, the reward is a big heal instead
    const heal = await page.evaluate(() => {
      startGame();
      skipIntro();
      player.hp = 20;
      nullReward();
      return { lives: game.lives, hp: player.hp, max: stats.maxHp, cache: progress.rareCache };
    });
    assert(heal.lives === 3 && heal.hp >= 20 + heal.max * 0.5 && heal.cache, "full lives: no big heal: " + j(heal));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // -------------------------------------------------------- Database ----
  await test("DATABASE screen: opens from the menu, every tab renders, unknown enemies are locked; v3.6: the weapons and the perks are separate tabs", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await page.evaluate(() => localStorage.removeItem("cp2d77-db"));
    await page.reload();
    await page.waitForTimeout(300);
    await page.click("#codex-btn");
    const counts = {};
    for (const tab of ["characters", "enemies", "bosses", "weapons", "perks"]) {
      await page.click(`[data-tab="${tab}"]`);
      counts[tab] = await page.evaluate(() => ({
        all: document.querySelectorAll("#codex-body .codex-entry").length,
        heads: [...document.querySelectorAll("#codex-body .codex-entry h3")].map((h) => h.textContent),
        label: document.querySelector('[data-tab][aria-pressed="true"]').textContent,
        locked: document.querySelectorAll("#codex-body .codex-entry.locked").length,
        faces: [...document.querySelectorAll("#codex-body .codex-bust img.bust-face")].map((i) => i.getAttribute("src")),
        // (v3.4: Chrome and Flyer's painted stand-ins only show without their busts)
        standIns: document.querySelectorAll("#codex-body .codex-bust canvas").length,
      }));
    }
    const open1 = await page.evaluate(() => !document.getElementById("codex").hidden);
    await page.click("#codex-close");
    const closed = await page.evaluate(() => document.getElementById("codex").hidden && game.state === "menu");
    assert(open1 && closed, "codex did not open and close");
    assert(counts.characters.all === 5 && counts.characters.locked === 0, "ICs: " + JSON.stringify(counts.characters));
    // (each IC entry shows its painted bust's head and shoulders)
    assert(counts.characters.faces.join() === "img/paine/paine-bust.webp,img/bust-tetsu.png,img/bust-sudo.webp,img/bust-chrome.png,img/bust-flyer.webp" && counts.characters.standIns === 0, "IC art: " + JSON.stringify(counts.characters));
    assert(counts.enemies.all === 13 && counts.enemies.locked === 13, "enemies: " + JSON.stringify(counts.enemies));
    assert(counts.bosses.all === 3 && counts.bosses.locked === 3, "bosses: " + JSON.stringify(counts.bosses));
    // (v3.6: two tabs: each IC's two weapons, then the six perks, none parked)
    const w = counts.weapons;
    const k = counts.perks;
    assert(w.label === "Weapons" && w.all === 10 && w.locked === 0 && w.heads.every((h) => / \/\/ .+'S (PRIMARY|SPECIAL) WEAPON$/.test(h)), "weapons tab: " + JSON.stringify(w));
    assert(k.label === "Perks" && k.all === 6 && k.locked === 0 && k.heads.every((h) => / \/\/ PASSIVE PERK, UP TO LV 5$/.test(h)) && !k.heads.some((h) => /Orbit|Seeker|Chain|Bow|Flame/.test(h)), "perks tab: " + JSON.stringify(k));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // ----------------------------------------------------- Leaderboard ----
  const desktop = { viewport: { width: 1280, height: 720 } };
  // End the current run with these stats and wait for the game-over screen
  const finishRun = async (page, s) => {
    await page.evaluate((s) => {
      Object.assign(game, { time: s.time, kills: s.kills });
      Object.assign(runStats, { killXp: s.killXp || 0, damage: s.damage || 0 }); // (v3.4: what the score counts)
      progress.level = s.level;
      if (s.won) win();
      else lose();
    }, s);
    await page.waitForFunction(() => game.state === "over" && !document.getElementById("overlay").hidden);
  };
  const seedBoard = (page, entries) => page.evaluate((list) => localStorage.setItem("cp2d77-leaderboard", JSON.stringify(list)), entries);
  // a v3.4 board entry (rules 34, its mode); { v: undefined } makes a legacy (v3.3) one
  const seedEntry = (name, score, i, extra = {}) => ({ v: 34, name, score, char: ["paine", "tetsu", "sudo"][i % 3], time: 30 + i * 10, kills: i, level: 1 + i, won: false, bossesDefeated: 0, livesLost: 0, lives: 1, speed: 60, date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(), ...extra });

  await test("leaderboard: score formula, name cleanup and the anonymous fallback", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    const r = await page.evaluate(() => ({
      // (v3.4 rules: time survived no longer scores; a run without a kill value counts its kills)
      base: scoreRun({ kills: 40, time: 95.9, level: 4, won: false }),
      full: scoreRun({ kills: 300, time: 360, level: 16, won: true, bossesDefeated: 2, livesLost: 2 }),
      floor: scoreRun({ kills: 0, time: 0, level: 1, won: false, livesLost: 3 }),
      junk: scoreRun({ kills: "x", time: -5, level: null, damage: "lots", bossTimes: 7, lives: "9", speed: -1 }),
      name: lbCleanName("   Night  City‮ Legend 2077  "),
      blank: lbCleanName("   \n "),
      anon: lbFallbackName("tetsu"),
    }));
    assert(r.base === 40 * 3 + 3 * 150, "base score: " + r.base);
    assert(r.full === 300 * 3 + 15 * 150 + (1000 + 1500) + 5000 - 2 * 400, "winning score: " + r.full);
    assert(r.floor === 0 && r.junk === 0, "score went negative or NaN: " + JSON.stringify(r));
    assert(r.name === "Night City Legen", "name not trimmed / cut to 16: " + JSON.stringify(r.name));
    assert(r.blank === "" && r.anon === "ANON-TETSU", "fallback: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("leaderboard: finish a run, enter a name, save once: ranked and highlighted", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    await seedBoard(page, [seedEntry("TOP", 999999, 0, { won: true }), seedEntry("LOW", 10, 1)]);
    await startRun(page, { settings: { character: "paine" } });
    await finishRun(page, { time: 95.5, kills: 40, killXp: 60, damage: 1200, level: 4, won: false });
    const shown = await page.evaluate(() => ({ visible: !!document.getElementById("lb-entry").offsetParent, score: document.getElementById("lb-score").textContent }));
    // 60 kill value x3 + 1,200 damage / 12 + 3 levels x150, at 1 life and 60% (x1)
    assert(shown.visible && shown.score === "730", "name entry not shown with the score: " + JSON.stringify(shown));
    await page.fill("#lb-name", "Night City Legend 2077"); // the field stops at 16
    await page.click("#lb-save");
    const r = await page.evaluate(() => {
      const again = lbSaveScore(); // a second save must do nothing
      const list = JSON.parse(localStorage.getItem("cp2d77-leaderboard"));
      const row = document.querySelector("#lb-body .lb-new");
      return {
        again,
        names: list.map((e) => e.name),
        entry: list[1],
        open: !document.getElementById("leaderboard").hidden,
        rows: document.querySelectorAll("#lb-body .lb-row").length,
        row: row && [...row.children].map((td) => td.textContent),
        sub: document.getElementById("lb-sub").textContent,
        saved: document.getElementById("lb-saved").textContent,
        formHidden: document.getElementById("lb-form").hidden,
        remembered: localStorage.getItem("cp2d77-name"),
        state: game.state,
      };
    });
    assert(r.again === 0, "saved twice");
    assert(JSON.stringify(r.names) === JSON.stringify(["TOP", "Night City Legen", "LOW"]), "wrong order: " + r.names.join(","));
    const e = r.entry;
    assert(e.score === 730 && e.char === "paine" && e.kills === 40 && e.level === 4 && e.time === 95.5, "stats not stored: " + JSON.stringify(e));
    assert(e.won === false && e.bossesDefeated === 0 && e.livesLost === 0 && !isNaN(Date.parse(e.date)), "fields missing: " + JSON.stringify(e));
    // v3.4: the rules version, the mode and the parts
    assert(e.v === 34 && e.lives === 1 && e.speed === 60 && e.killXp === 60 && e.damage === 1200 && e.parts && e.parts.kills === 180 && e.parts.damage === 100 && e.parts.levels === 450, "mode / parts not stored: " + JSON.stringify(e));
    assert(r.open && r.rows === 3, "board not shown after saving: " + JSON.stringify(r));
    assert(r.row && r.row[0] === "2" && r.row[1].startsWith("Night City Legen") && r.row[2] === "PAINE" && r.row[3] === "730", "new row not highlighted: " + JSON.stringify(r.row));
    assert(r.row[4] === "1 LIFE 60%" && r.row[5] === "01:35" && r.row[6] === "40" && r.row[7] === "4" && r.row[8] === "KIA", "columns: " + JSON.stringify(r.row));
    assert(r.sub.includes("RANK #2 OF 3") && r.saved.includes("RANK #2"), "rank not shown: " + r.sub + " / " + r.saved);
    assert(r.formHidden && r.remembered === "Night City Legen" && r.state === "over", JSON.stringify(r));
    await page.keyboard.press("Escape");
    const after = await page.evaluate(() => ({ open: !document.getElementById("leaderboard").hidden, state: game.state }));
    assert(!after.open && after.state === "over", "Escape did not close the board: " + JSON.stringify(after));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("leaderboard: saved runs survive a reload; restarting without saving saves nothing", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    await startRun(page, { settings: { character: "sudo" } });
    await finishRun(page, { time: 200, kills: 120, level: 9, won: true });
    await page.fill("#lb-name", "Persist");
    await page.press("#lb-name", "Enter");
    await page.reload();
    await page.waitForTimeout(300);
    const kept = await page.evaluate(() => lbReadBoard());
    assert(kept.length === 1 && kept[0].name === "Persist" && kept[0].won && kept[0].char === "sudo", "run lost on reload: " + JSON.stringify(kept));
    await page.click("#lb-btn");
    const listed = await page.evaluate(() => [...document.querySelectorAll("#lb-body .lb-row")].map((tr) => [...tr.children].map((td) => td.textContent)));
    assert(listed.length === 1 && listed[0][1] === "Persist" && listed[0][2] === "SUDO" && listed[0][8] === "WIN", "menu board: " + JSON.stringify(listed));
    await page.click("#lb-close");
    // Another run, then just restart: nothing new is saved
    await startRun(page);
    await finishRun(page, { time: 50, kills: 10, level: 2, won: false });
    const prefill = await page.evaluate(() => document.getElementById("lb-name").value);
    await page.waitForTimeout(1050); // (the game-over screen's input guard: v3.5.2 main.js OVERLAY_GUARD_MS)
    await page.click("#overlay-btn");
    await dropIn(page);
    const r = await page.evaluate(() => ({ state: game.state, count: lbReadBoard().length, entryShown: !!document.getElementById("lb-entry").offsetParent }));
    assert(prefill === "Persist", "last name not prefilled: " + prefill);
    assert(r.state === "playing" && r.count === 1, "restarting saved the run: " + JSON.stringify(r));
    assert(!r.entryShown, "name entry still visible mid-run");
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("leaderboard: Enter, P and M typed in the name field never restart, pause or mute", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    await startRun(page);
    await finishRun(page, { time: 30, kills: 5, level: 2, won: false });
    await page.waitForTimeout(1050); // past the game-over screen's own input guard, so a leaked Enter would restart
    const muted = await page.evaluate(() => SoundSystem.muted);
    await page.click("#lb-name");
    await page.fill("#lb-name", "");
    await page.keyboard.type("pm Mp");
    await page.keyboard.press("KeyP");
    await page.keyboard.press("KeyM");
    const mid = await page.evaluate(() => ({ state: game.state, muted: SoundSystem.muted, value: document.getElementById("lb-name").value, focused: document.activeElement.id }));
    assert(mid.value === "pm Mppm" && mid.focused === "lb-name", "keys did not reach the field: " + JSON.stringify(mid));
    assert(mid.state === "over" && mid.muted === muted, "a key leaked to the game: " + JSON.stringify(mid));
    await page.keyboard.down("Enter");
    const r = await page.evaluate(() => ({ state: game.state, muted: SoundSystem.muted, board: lbReadBoard().map((e) => e.name), open: !document.getElementById("leaderboard").hidden }));
    assert(r.state === "over" && r.muted === muted, "Enter restarted or muted: " + JSON.stringify(r));
    assert(r.open && r.board.length === 1 && r.board[0] === "pm Mppm", "Enter did not save: " + JSON.stringify(r));
    // Keep holding it: the auto-repeats must not close the board, restart or save again
    await page.waitForTimeout(350);
    await page.keyboard.down("Enter");
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    const held = await page.evaluate(() => ({ state: game.state, open: !document.getElementById("leaderboard").hidden, count: lbReadBoard().length }));
    assert(held.state === "over" && held.open && held.count === 1, "held Enter leaked: " + JSON.stringify(held));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("leaderboard: the menu panel opens (click and keyboard), shows the top 10, Escape and Close shut it", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    await page.click("#lb-btn");
    const empty = await page.evaluate(() => ({ text: document.getElementById("lb-body").textContent, rows: document.querySelectorAll("#lb-body .lb-row").length }));
    assert(empty.rows === 0 && empty.text.includes("No commits yet"), "empty state: " + JSON.stringify(empty));
    await page.click("#lb-close");
    await seedBoard(page, Array.from({ length: 12 }, (_, i) => seedEntry(i === 6 ? "<img src=x onerror=alert(1)>" : "Runner " + i, 1000 + i * 100, i, { won: i === 11 })));
    await page.focus("#lb-btn");
    await page.keyboard.press("Enter");
    const r = await page.evaluate(() => ({
      open: !document.getElementById("leaderboard").hidden,
      state: game.state,
      head: [...document.querySelectorAll("#lb-body th")].map((th) => th.textContent),
      rows: [...document.querySelectorAll("#lb-body .lb-row")].map((tr) => [...tr.children].map((td) => td.textContent)),
      injected: !!document.querySelector("#lb-body img"),
      highlighted: document.querySelectorAll("#lb-body .lb-new").length,
    }));
    assert(r.open && r.state === "menu", "Enter on the button did not open the board: " + JSON.stringify(r));
    assert(JSON.stringify(r.head) === JSON.stringify(["#", "NAME", "IC", "SCORE", "MODE", "TIME", "KILLS", "LV", "RESULT"]), "columns: " + r.head.join(","));
    assert(r.rows.length === 10, "expected the top 10, got " + r.rows.length);
    assert(r.rows[0][0] === "1" && r.rows[0][1] === "Runner 11" && r.rows[0][2] === "SUDO" && r.rows[0][3] === "2,100" && r.rows[0][4] === "1 LIFE 60%" && r.rows[0][8] === "WIN", "first row: " + JSON.stringify(r.rows[0]));
    assert(r.rows[0][5] === "02:20" && r.rows[1][8] === "KIA" && r.rows[9][1] === "Runner 2", "rows: " + JSON.stringify(r.rows));
    assert(!r.injected && r.highlighted === 0, "names must be text only, nothing highlighted from the menu");
    await page.keyboard.press("Escape");
    const esc = await page.evaluate(() => ({ open: !document.getElementById("leaderboard").hidden, state: game.state, focus: document.activeElement.id }));
    assert(!esc.open && esc.state === "menu" && esc.focus === "lb-btn", "Escape did not close it: " + JSON.stringify(esc));
    await page.click("#lb-btn");
    await page.click("#lb-close");
    const closed = await page.evaluate(() => document.getElementById("leaderboard").hidden && game.state === "menu");
    assert(closed, "Close did not close it");
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("leaderboard: still works with storage blocked", async () => {
    const context = await browser.newContext(desktop);
    await context.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new Error("storage blocked");
        },
      });
    });
    const page = await context.newPage();
    const problems = [];
    page.on("pageerror", (e) => problems.push("page error: " + e.message));
    await page.goto(url, { waitUntil: "load" });
    await page.waitForTimeout(300);
    await startRun(page);
    await finishRun(page, { time: 60, kills: 20, level: 3, won: false });
    await page.fill("#lb-name", "Offline");
    await page.click("#lb-save");
    const r = await page.evaluate(() => ({ rows: [...document.querySelectorAll("#lb-body .lb-new .lb-handle")].map((n) => n.textContent), board: lbReadBoard().length }));
    assert(r.rows[0] === "Offline" && r.board === 1, "board did not fall back to memory: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // --------------------------------------------------------------- Phone ----
  const phone = devices["Pixel 7 landscape"];
  const touch = (cdp, type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });

  await test("phone: twin-stick aims and fires where the right stick points", async () => {
    const { context, page, problems } = await open(browser, url, phone);
    await startRun(page, { settings: { autoFire: false, touchAim: "twin" } });
    await page.evaluate(() => {
      window.__angles = [];
      const f = fireZap;
      fireZap = function (ax, ay) {
        window.__angles.push((Math.atan2(ay, ax) * 180) / Math.PI);
        return f.apply(this, arguments);
      };
    });
    const vp = page.viewportSize();
    const cdp = await context.newCDPSession(page);
    const start = { x: vp.width * 0.75, y: vp.height * 0.6, id: 1 };
    await touch(cdp, "touchStart", [start]);
    for (let i = 1; i <= 5; i++) await touch(cdp, "touchMove", [{ ...start, x: start.x - i * 14, y: start.y - i * 14 }]); // up-left
    await page.waitForTimeout(2200); // two full bow draws (in real time at the default 60% game speed)
    await touch(cdp, "touchEnd", [{ ...start, x: start.x - 70, y: start.y - 70 }]);
    const angles = await page.evaluate(() => window.__angles);
    assert(angles.length >= 2, "right stick did not fire: " + angles.length);
    assert(angles.every((a) => a < -100 && a > -170), "shots not aimed up-left: " + angles.map(Math.round).join(","));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("phone: left stick flick up jumps, a second flick double-jumps; holding it down crouches on a platform, flicking it down twice drops through", async () => {
    const { context, page } = await open(browser, url, phone);
    await startRun(page, { settings: { autoFire: false, touchAim: "twin" } });
    const vp = page.viewportSize();
    const cdp = await context.newCDPSession(page);
    const base = { x: vp.width * 0.18, y: vp.height * 0.7, id: 2 };
    await touch(cdp, "touchStart", [base]);
    await touch(cdp, "touchMove", [{ ...base, y: base.y - 60 }]); // flick up
    await page.waitForTimeout(150);
    const first = await page.evaluate(() => ({ air: !player.onGround, jumps: player.jumps }));
    await touch(cdp, "touchMove", [base]); // back to centre
    await page.waitForTimeout(60);
    await touch(cdp, "touchMove", [{ ...base, y: base.y - 60 }]); // flick again
    await page.waitForTimeout(80);
    const second = await page.evaluate(() => player.jumps);
    await touch(cdp, "touchEnd", [base]);
    assert(first.air && first.jumps === 1, "first flick did not jump: " + JSON.stringify(first));
    assert(second === 2, "second flick did not double-jump: " + second);
    // v3.5: holding the stick down crouches (and stays on the platform);
    // flicking it down twice quickly drops through
    await page.evaluate(() => {
      const p = platforms[0];
      player.x = p.x + 40;
      player.y = p.y - player.h - 1;
      player.vy = 0;
    });
    await page.waitForTimeout(300);
    const on = await page.evaluate(() => player.standingOn === platforms[0]);
    await touch(cdp, "touchStart", [base]);
    await touch(cdp, "touchMove", [{ ...base, y: base.y + 60 }]);
    await page.waitForTimeout(1000); // (real time at the default 60% game speed)
    const held = await page.evaluate(() => ({ crouch: player.crouch, on: player.standingOn === platforms[0] }));
    await touch(cdp, "touchMove", [base]); // back to the centre: up she gets
    await page.waitForTimeout(700);
    const stood = await page.evaluate(() => !player.crouch);
    await touch(cdp, "touchMove", [{ ...base, y: base.y + 60 }]); // flick down...
    await page.waitForTimeout(60);
    await touch(cdp, "touchMove", [base]);
    await page.waitForTimeout(60);
    await touch(cdp, "touchMove", [{ ...base, y: base.y + 60 }]); // ...and again
    await page.waitForTimeout(600);
    const dropped = await page.evaluate(() => player.y > platforms[0].y);
    await touch(cdp, "touchEnd", [base]);
    assert(on, "player not standing on the platform before dropping");
    assert(held.crouch && held.on, "holding the stick down should crouch on the platform: " + JSON.stringify(held));
    assert(stood, "letting the stick back did not stand her up");
    assert(dropped, "flicking the stick down twice did not drop through");
    await context.close();
  });

  await test("phone: tap mode fires on every tap and never jumps or flames", async () => {
    const { context, page } = await open(browser, url, phone);
    await startRun(page, { settings: { autoFire: false, touchAim: "tap" } });
    await page.evaluate(() => {
      window.__zaps = 0;
      const f = fireZap;
      fireZap = function () {
        window.__zaps++;
        return f.apply(this, arguments);
      };
    });
    const vp = page.viewportSize();
    const cdp = await context.newCDPSession(page);
    for (let i = 0; i < 4; i++) {
      const pt = { x: vp.width * 0.7, y: vp.height * 0.3, id: 10 + i };
      await touch(cdp, "touchStart", [pt]);
      await page.waitForTimeout(50); // (the v3.3 timings, scaled to the default 60% game speed)
      await touch(cdp, "touchEnd", [pt]);
      await page.waitForTimeout(185);
    }
    await page.waitForTimeout(2900); // the bow draws for ~0.4 s (of game time: 60% speed) per arrow
    const r = await page.evaluate(() => ({ zaps: window.__zaps, air: !player.onGround, flame: heatWaves.length > 0 }));
    assert(r.zaps >= 3, "taps did not fire: " + r.zaps);
    assert(!r.air && !r.flame, "tap caused a jump or flame: " + JSON.stringify(r));
    await context.close();
  });

  await test("phone: the FLAME ON button fires Paine's heat wave; there is no JUMP button", async () => {
    const { context, page } = await open(browser, url, phone);
    await startRun(page, { settings: { character: "paine", autoFlame: false } });
    await page.evaluate(() => (player.heat = 100));
    const btn = await page.$(".btn-flame");
    const box = await btn.boundingBox();
    const cdp = await context.newCDPSession(page);
    const pt = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 20 };
    await touch(cdp, "touchStart", [pt]);
    await page.waitForTimeout(40);
    await touch(cdp, "touchEnd", [pt]);
    await page.waitForTimeout(250);
    const r = await page.evaluate(() => ({ heat: player.heat, waves: heatWaves.length, label: document.querySelector(".btn-flame").textContent, jumpBtn: !!document.querySelector(".btn-jump") }));
    assert(r.heat < 100 && r.waves > 0, "the button did not fire Flame On: " + JSON.stringify(r));
    assert(r.label === "FLAME ON", "wrong button label: " + r.label);
    assert(!r.jumpBtn, "a JUMP button still exists");
    await context.close();
  });

  await test("phone: Tetsu's SPECIAL button dashes and Hackerman's slows time", async () => {
    const { context, page } = await open(browser, url, phone);
    for (const [ch, label] of [["tetsu", "DASH"], ["sudo", "SLOW-MO"]]) {
      await startRun(page, { settings: { character: ch, autoFlame: false, autoFire: false } });
      await page.waitForTimeout(100);
      await page.evaluate(() => {
        player.heat = 100;
        window.__used = 0;
        // (no crates: a dash into one can drop a +HEAT pickup that refills the meter)
        crates.forEach((c) => Object.assign(c, { alive: false, respawn: 1e9 }));
      });
      const btn = await page.$(".btn-flame");
      const box = await btn.boundingBox();
      const cdp = await context.newCDPSession(page);
      const pt = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 30 };
      await touch(cdp, "touchStart", [pt]);
      await page.waitForTimeout(40);
      await touch(cdp, "touchEnd", [pt]);
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => ({ heat: player.heat, label: document.querySelector(".btn-flame").textContent }));
      assert(r.label === label, `${ch}: wrong label ${r.label}`);
      assert(r.heat < 100, `${ch}: special was not used: ` + JSON.stringify(r));
    }
    await context.close();
  });

  // -------------------------------------------------------- Gamepads ----
  // navigator.getGamepads() is mocked: a test plugs pads in, holds buttons and
  // moves sticks, and js/gamepad.js polls them every animation frame (or when
  // a test calls gamepads.poll() itself, to step the game deterministically).
  const PAD_MOCK = () => {
    const slots = [null, null, null, null];
    const NAMES = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, LS: 10, RS: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
    window.__rumbles = [];
    window.__padPlug = (i, spec) => {
      slots[i] = {
        id: spec.id,
        index: i,
        mapping: spec.mapping === undefined ? "standard" : spec.mapping,
        connected: true,
        timestamp: 0,
        axes: (spec.axes || [0, 0, 0, 0]).slice(),
        buttons: Array.from({ length: spec.buttons || 17 }, () => ({ pressed: false, touched: false, value: 0 })),
        vibrationActuator: {
          type: "dual-rumble",
          playEffect: (type, o) => {
            window.__rumbles.push({ pad: i, type, ...o });
            return Promise.resolve("complete");
          },
        },
      };
      dispatchEvent(Object.assign(new Event("gamepadconnected"), { gamepad: slots[i] }));
    };
    window.__padUnplug = (i) => {
      const gp = slots[i];
      slots[i] = null;
      if (gp) gp.connected = false;
      dispatchEvent(Object.assign(new Event("gamepaddisconnected"), { gamepad: gp }));
    };
    window.__padButton = (i, b, v) => {
      const btn = slots[i].buttons[typeof b === "number" ? b : NAMES[b]];
      btn.value = v;
      btn.pressed = btn.touched = v > 0.5;
    };
    window.__padAxes = (i, axes) => (slots[i].axes = axes.slice());
    // Like Chrome: a fresh snapshot on every call
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: () => slots.map((p) => p && { ...p, axes: p.axes.slice(), buttons: p.buttons.map((b) => ({ ...b })) }),
    });
  };
  const PAD_IDS = {
    xbox: { id: "Xbox 360 Controller (XInput STANDARD GAMEPAD)" },
    dualsense: { id: "054c-0ce6-DualSense Wireless Controller" },
    generic: { id: "USB Gamepad (Vendor: 0079 Product: 0006)", mapping: "", axes: [0, 0, 0, 0, 0], buttons: 12 },
  };
  async function openPad(contextOptions = desktop) {
    const context = await browser.newContext(contextOptions);
    const page = await context.newPage();
    const problems = [];
    page.on("pageerror", (e) => problems.push("page error: " + e.message));
    await page.addInitScript(PAD_MOCK);
    await page.goto(url, { waitUntil: "load" });
    await page.waitForTimeout(500);
    return { context, page, problems };
  }
  // Press and release a button in real time. The pad is read once a frame,
  // and a frame can take longer than 50 ms (the level-up screen in headless
  // Chromium: 20-120 ms), so each half lasts until the next frame too: the
  // pad loop's callback runs before ours in it, so it has seen the change.
  const nextFrame = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done())));
  async function padPress(page, button, pad = 0) {
    await page.evaluate(([i, b]) => __padButton(i, b, 1), [pad, button]);
    await Promise.all([page.waitForTimeout(50), nextFrame(page)]);
    await page.evaluate(([i, b]) => __padButton(i, b, 0), [pad, button]);
    await Promise.all([page.waitForTimeout(50), nextFrame(page)]);
  }
  const padFocus = (page) =>
    page.evaluate(() => {
      const el = document.activeElement;
      return { id: el.id, cls: String(el.className), pressed: el.getAttribute("aria-pressed"), ring: getComputedStyle(el).outlineStyle };
    });
  const silence = (page) =>
    page.evaluate(() => {
      Object.values(sfx).forEach((s) => {
        s.play = () => {};
        s.startLoop = () => {};
        s.stopLoop = () => {};
      });
      music.play = () => {};
    });

  await test("gamepad: plugging in toasts and plays padConnect, the first pad used is player 1, others ask to join, unplugging frees the slot and pauses", async () => {
    const { context, page, problems } = await openPad();
    await page.evaluate(() => {
      window.__sounds = [];
      window.__joins = [];
      if (typeof synth === "undefined") window.synth = { play() {} }; // js/synthfx.js may not be there yet
      const play = synth.play;
      synth.play = function (name) {
        __sounds.push(name);
        return play.apply(this, arguments);
      };
      gamepads.onJoinRequest = (i) => __joins.push(i);
    });
    const toast = () => page.evaluate(() => ({ text: document.querySelector(".pad-toast").textContent, shown: !document.querySelector(".pad-toast").hidden }));
    const none = await page.evaluate(() => ({ none: document.body.classList.contains("pad-none"), prompt: padPrompt("A"), slots: gamepads.slots.slice() }));
    await page.evaluate((spec) => __padPlug(0, spec), PAD_IDS.xbox);
    await page.waitForTimeout(80);
    const t1 = await toast();
    await page.evaluate((spec) => __padPlug(1, spec), PAD_IDS.dualsense);
    await page.waitForTimeout(80);
    const t2 = await toast();
    // The DualSense is used first: it drives player 1. The Xbox pad asks to join.
    await padPress(page, "X", 1);
    await padPress(page, "START", 0);
    const slots = await page.evaluate(() => ({ slots: gamepads.slots.slice(), joins: __joins.slice(), cls: document.body.classList.contains("pad-ps"), prompt: padPrompt("A"), state: game.state, read: gamepads.read(0) && gamepads.read(0).name }));
    // Unplug player 1 mid-run: the game pauses and the prompts go back to the keyboard
    await startRun(page);
    await page.evaluate(() => __padUnplug(1));
    await page.waitForTimeout(80);
    const t3 = await toast();
    const after = await page.evaluate(() => ({ slots: gamepads.slots.slice(), state: game.state, none: document.body.classList.contains("pad-none"), prompt: padPrompt("A"), sounds: __sounds.slice(), pads: gamepads.pads.size }));
    assert(none.none && none.prompt === null && none.slots[0] === null, "pad state before any pad: " + JSON.stringify(none));
    assert(t1.shown && t1.text === "CONTROLLER CONNECTED: Xbox", "no Xbox toast: " + JSON.stringify(t1));
    assert(t2.shown && t2.text === "CONTROLLER CONNECTED: DualSense", "no DualSense toast: " + JSON.stringify(t2));
    assert(slots.slots[0] === 1 && slots.read === "DualSense", "the first pad used is not player 1: " + JSON.stringify(slots));
    assert(slots.joins.join() === "0" && slots.state === "menu", "the second pad's Start did not ask to join (or acted): " + JSON.stringify(slots));
    assert(slots.cls && slots.prompt === "✕", "PlayStation prompts not shown: " + JSON.stringify(slots));
    assert(t3.shown && t3.text === "CONTROLLER DISCONNECTED: DualSense", "no disconnect toast: " + JSON.stringify(t3));
    assert(after.slots[0] === null && after.pads === 1, "player 1's slot not freed: " + JSON.stringify(after));
    assert(after.state === "paused", "losing the controller mid-run did not pause: " + after.state);
    assert(after.none && after.prompt === null, "prompts still show a pad: " + JSON.stringify(after));
    assert(after.sounds.filter((s) => s === "padConnect").length === 2 && after.sounds.includes("padDisconnect"), "sounds: " + after.sounds.join());
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("gamepad: left stick runs, A jumps, Down + A drops through, RT draws and fires the bow, LT fires Paine's Flame On and Tetsu's dash, hits rumble, Start pauses", async () => {
    const { context, page, problems } = await openPad();
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    await page.evaluate((spec) => __padPlug(0, spec), PAD_IDS.xbox);
    const r = await page.evaluate(() => {
      const step = (n) => {
        for (let i = 0; i < n; i++) {
          gamepads.poll();
          update(1 / 60);
        }
      };
      const out = {};
      window.__shots = 0;
      const f = fireZap;
      fireZap = function () {
        __shots++;
        return f.apply(this, arguments);
      };
      player.x = 2600;
      __padAxes(0, [1, 0, 0, 0]); // run right
      let x0 = player.x;
      step(30);
      out.ran = player.x - x0;
      out.vx = player.vx;
      __padAxes(0, [0, 0, 0, 0]);
      step(30);
      out.stopped = Math.abs(player.vx) < 1 && player.onGround;
      // jump: A
      __padButton(0, "A", 1);
      step(3);
      out.jumped = !player.onGround && player.vy < 0;
      __padButton(0, "A", 0);
      step(90);
      out.landed = player.onGround;
      // drop through: holding Down alone stays put, Down + A drops
      const plat = platforms[0];
      Object.assign(player, { x: plat.x + 40, y: plat.y - player.h - 1, vx: 0, vy: 0 });
      step(20);
      out.onPlat = player.standingOn === plat;
      __padAxes(0, [0, 1, 0, 0]);
      step(30);
      out.stillOn = player.standingOn === plat;
      __padButton(0, "A", 1);
      step(2);
      __padButton(0, "A", 0);
      step(30);
      out.dropped = player.y > plat.y;
      __padAxes(0, [0, 0, 0, 0]);
      step(90);
      // fire: RT (the bow draws ~0.4 s per arrow)
      __padButton(0, "RT", 1);
      step(75);
      __padButton(0, "RT", 0);
      out.shots = __shots;
      step(30);
      out.idleShots = __shots - out.shots;
      // Paine's special is a press: LT fires one Flame On heat wave
      player.heat = 100;
      player.specialCd = 0;
      __padButton(0, "LT", 1);
      step(10);
      out.lit = heatWaves.length > 0 && player.heat < 100;
      __padButton(0, "LT", 0);
      step(3);
      out.out = true;
      // taking a hit rumbles the pad
      __rumbles.length = 0;
      player.invuln = 0;
      player.shield = 0;
      hurtPlayer(10, player.x + 200, player.y);
      step(1);
      out.rumble = __rumbles.slice();
      // Start pauses
      __padButton(0, "START", 1);
      gamepads.poll();
      out.paused = game.state;
      __padButton(0, "START", 0);
      gamepads.poll();
      return out;
    });
    // Tetsu's dash is a press special: one tap of LT
    await startRun(page, { settings: { character: "tetsu", autoFire: false, autoFlame: false } });
    const t = await page.evaluate(() => {
      player.heat = 100;
      // (no crates: from the v3.3 start the dash breaks one, and its +HEAT drop can refill the meter)
      crates.forEach((c) => Object.assign(c, { alive: false, respawn: 1e9 }));
      __padButton(0, "LT", 1);
      gamepads.poll();
      update(1 / 60);
      const dashing = !!player.dash;
      __padButton(0, "LT", 0);
      for (let i = 0; i < 40; i++) {
        gamepads.poll();
        update(1 / 60);
      }
      return { dashing, heat: player.heat, again: !!player.dash };
    });
    assert(r.ran > 120 && r.vx > 200, "the left stick did not run: " + JSON.stringify(r));
    assert(r.stopped, "the player kept running with the stick centred");
    assert(r.jumped && r.landed, "A did not jump: " + JSON.stringify(r));
    assert(r.onPlat && r.stillOn, "holding Down alone should not drop: " + JSON.stringify(r));
    assert(r.dropped, "Down + A did not drop through the platform");
    assert(r.shots >= 2 && r.idleShots === 0, "RT did not fire (or kept firing): " + JSON.stringify(r));
    assert(r.lit && r.out, "LT did not hold the flame: " + JSON.stringify(r));
    assert(r.rumble.length === 1 && r.rumble[0].type === "dual-rumble" && r.rumble[0].strongMagnitude > 0, "no rumble on a hit: " + JSON.stringify(r.rumble));
    assert(r.paused === "paused", "Start did not pause: " + r.paused);
    assert(t.dashing && t.heat < 100 && !t.again, "LT did not dash once: " + JSON.stringify(t));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("gamepad: with auto-fire on, the left stick runs one way while the right stick aims the other; centred, auto-fire takes the target", async () => {
    const { context, page, problems } = await openPad();
    await startRun(page, { settings: { character: "paine", autoFire: true, autoFlame: false } });
    await page.evaluate((spec) => __padPlug(0, spec), PAD_IDS.xbox);
    const r = await page.evaluate(() => {
      const step = (n) => {
        for (let i = 0; i < n; i++) {
          gamepads.poll();
          update(1 / 60);
        }
      };
      upg.legs = 1; // (the run speed this was timed for: v3.3's loadout picks start two levels up)
      computeStats();
      player.x = 3000;
      camera.x = player.x - W / 2;
      const e = spawnEnemy("drone", player.x - 500, player.y - 320, { elite: false });
      Object.assign(e, { shotCd: 99, stun: 999, hp: 1e6, maxHp: 1e6 });
      window.__angles = [];
      const f = fireZap;
      fireZap = function (ax, ay) {
        __angles.push((Math.atan2(ay, ax) * 180) / Math.PI);
        return f.apply(this, arguments);
      };
      const x0 = player.x;
      __padAxes(0, [-1, 0, 1, 0]); // run left, aim right
      step(70);
      const right = { angles: __angles.splice(0), dx: player.x - x0, vx: player.vx, facing: player.facing };
      __padAxes(0, [-1, 0, 0, -1]); // still running left, aim straight up
      step(40);
      const up = { angles: __angles.splice(0), vx: player.vx };
      // centre the right stick: auto-fire aims at the enemy again (it's up-left)
      Object.assign(e, { x: player.x - 500, y: player.y - 320 });
      const x1 = player.x;
      __padAxes(0, [-1, 0, 0, 0]);
      step(70);
      const auto = { angles: __angles.splice(0), dx: player.x - x1 };
      __padAxes(0, [0, 0, 0, 0]);
      return { right, up, auto };
    });
    const { right, up, auto } = r;
    assert(right.angles.length >= 2 && right.angles.every((a) => Math.abs(a) < 15), "the right stick did not aim right: " + right.angles.map(Math.round).join(","));
    assert(right.dx < -100 && right.vx < -200, "auto-fire stopped the run: " + JSON.stringify(right));
    assert(right.facing === 1, "not facing the aim while running away: " + right.facing);
    assert(up.angles.length >= 1 && up.angles.every((a) => a < -75 && a > -105) && up.vx < -200, "the aim did not follow the stick up: " + JSON.stringify(up));
    assert(auto.angles.length >= 1 && auto.angles.every((a) => a < -110), "centred stick: auto-fire did not aim at the enemy: " + auto.angles.map(Math.round).join(","));
    assert(auto.dx < -100, "movement stopped under auto-fire: " + auto.dx);
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("phone: with auto-fire on, the twin-stick still aims while the left stick runs the other way", async () => {
    const { context, page, problems } = await open(browser, url, phone);
    await startRun(page, { settings: { character: "paine", autoFire: true, autoFlame: false, touchAim: "twin" } });
    await page.evaluate(() => {
      player.x = 3000;
      const e = spawnEnemy("drone", player.x - 500, player.y - 320, { elite: false });
      Object.assign(e, { shotCd: 99, stun: 999, hp: 1e6, maxHp: 1e6 });
      window.__angles = [];
      const f = fireZap;
      fireZap = function (ax, ay) {
        __angles.push((Math.atan2(ay, ax) * 180) / Math.PI);
        return f.apply(this, arguments);
      };
    });
    const vp = page.viewportSize();
    const cdp = await context.newCDPSession(page);
    const L = { x: vp.width * 0.2, y: vp.height * 0.6, id: 41 };
    const R = { x: vp.width * 0.75, y: vp.height * 0.6, id: 42 };
    const x0 = await page.evaluate(() => player.x);
    await touch(cdp, "touchStart", [L, R]);
    for (let i = 1; i <= 5; i++) await touch(cdp, "touchMove", [{ ...L, x: L.x - i * 14 }, { ...R, x: R.x + i * 14 }]); // run left, aim right
    await page.waitForTimeout(250);
    await page.evaluate(() => (__angles.length = 0));
    await page.waitForTimeout(2400); // two bow draws (0.5s of game time each at level 1: 60% speed)
    const r = await page.evaluate(() => ({ angles: __angles.slice(), x: player.x, vx: player.vx, facing: player.facing }));
    await touch(cdp, "touchEnd", [L, R]);
    assert(r.angles.length >= 2 && r.angles.every((a) => Math.abs(a) < 15), "the twin-stick did not aim right under auto-fire: " + r.angles.map(Math.round).join(","));
    assert(r.x < x0 - 100 && r.vx < -200, "the left stick did not keep running left: " + JSON.stringify({ x0, ...r }));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("gamepad: menus by controller: start menu, loadout pick, Drop In, Y reroll and a level-up pick, pause and resume", async () => {
    const { context, page, problems } = await openPad();
    await silence(page);
    await page.evaluate(() => {
      settings.loadout = ["legs", "magnet"];
      applySettings();
    });
    await page.evaluate((spec) => __padPlug(0, spec), PAD_IDS.xbox);
    // Start menu: the focus starts on Start Game and moves with the D-pad
    const start = await padFocus(page);
    await padPress(page, "RIGHT");
    const right = await padFocus(page);
    await padPress(page, "LEFT");
    const back = await padFocus(page);
    const legend = await page.evaluate(() => document.querySelector(".pad-legend").textContent);
    await padPress(page, "A");
    await page.waitForSelector("#loadout:not([hidden])", { timeout: 2000 });
    // Loadout: up into the grid, find a card that isn't picked yet, pick it
    const onDrop = await padFocus(page);
    await padPress(page, "UP");
    let f = await padFocus(page);
    for (let i = 0; i < 8 && f.pressed === "true"; i++) {
      await padPress(page, "LEFT");
      f = await padFocus(page);
    }
    const card = await page.evaluate(() => [...loadoutGrid.children].indexOf(document.activeElement));
    const want = await page.evaluate(() => document.activeElement.dataset.id); // (the wall shows the skills on offer, not all of UPGRADES)
    await padPress(page, "A");
    const loadout = await page.evaluate(() => validLoadout());
    // ...then down to Drop In
    // (steer toward wherever the Drop In button is laid out)
    for (let i = 0; i < 14; i++) {
      const dir = await page.evaluate(() => {
        const a = document.activeElement;
        const d = document.getElementById("drop-btn");
        if (a === d) return null;
        const ra = a.getBoundingClientRect();
        const rd = d.getBoundingClientRect();
        const dx = rd.x + rd.width / 2 - (ra.x + ra.width / 2);
        const dy = rd.y + rd.height / 2 - (ra.y + ra.height / 2);
        return Math.abs(dy) > Math.abs(dx) ? (dy > 0 ? "DOWN" : "UP") : dx > 0 ? "RIGHT" : "LEFT";
      });
      if (!dir) break;
      await padPress(page, dir);
    }
    const toDrop = await padFocus(page);
    await padPress(page, "A");
    await page.waitForTimeout(100);
    const dropped = await page.evaluate(() => ({ state: game.state, loadout: document.getElementById("loadout").hidden }));
    await page.evaluate(() => {
      skipIntro();
      director.firstSpawn = 1e9;
      gainXp(xpForLevel(progress.level));
    });
    // Level-up: Y rerolls (like R), RIGHT + A installs the second card
    await page.waitForSelector("#levelup:not([hidden])", { timeout: 2000 });
    await page.waitForTimeout(400); // the anti-mash guard
    const rerolls = await page.evaluate(() => progress.rerolls);
    await padPress(page, "Y");
    const rerolled = await page.evaluate(() => progress.rerolls);
    const first = await page.evaluate(() => [...cardsEl.children].indexOf(document.activeElement));
    await padPress(page, "RIGHT");
    const choice = await page.evaluate(() => {
      const i = [...cardsEl.children].indexOf(document.activeElement);
      const c = currentChoices[i];
      return { i, id: c && c.id, lv: c ? lv(c.id) : -1 };
    });
    await padPress(page, "A");
    await page.waitForTimeout(700); // the install animation
    const installed = await page.evaluate((id) => ({ state: game.state, lv: lv(id) }), choice.id);
    // Start pauses and resumes; B resumes too
    await padPress(page, "START");
    const paused = await page.evaluate(() => ({ state: game.state, focus: document.activeElement.id, legend: document.querySelector(".pad-legend").textContent }));
    await padPress(page, "START");
    const resumed = await page.evaluate(() => game.state);
    await padPress(page, "START");
    await padPress(page, "B");
    const resumedB = await page.evaluate(() => game.state);
    assert(start.id === "overlay-btn", "focus did not start on Start Game: " + JSON.stringify(start));
    assert(right.id === "codex-btn" && right.ring === "solid", "RIGHT did not move a visible focus ring: " + JSON.stringify(right));
    assert(back.id === "overlay-btn", "LEFT did not come back: " + JSON.stringify(back));
    assert(legend.includes("SELECT") && legend.includes("DATABASE"), "no button legend: " + legend);
    assert(onDrop.id === "drop-btn", "loadout focus not on Drop In: " + JSON.stringify(onDrop));
    assert(card >= 0 && f.pressed === "false", "UP did not reach an unpicked loadout card: " + JSON.stringify(f));
    assert(loadout.length === 2 && loadout.includes(want), `A did not pick ${want}: ` + loadout.join());
    assert(toDrop.id === "drop-btn" && dropped.state === "playing" && dropped.loadout, "Drop In did not start the run: " + JSON.stringify(dropped));
    assert(rerolled === rerolls - 1, `Y did not reroll: ${rerolls} -> ${rerolled}`);
    assert(first === 0 && choice.i === 1, "RIGHT did not move to the second card: " + JSON.stringify({ first, choice }));
    assert(installed.state === "playing" && installed.lv > choice.lv, "A did not install the card: " + JSON.stringify({ choice, installed }));
    assert(paused.state === "paused" && paused.focus === "overlay-btn" && paused.legend.includes("RESUME"), "Start did not pause: " + JSON.stringify(paused));
    assert(resumed === "playing" && resumedB === "playing", `Start / B did not resume: ${resumed}, ${resumedB}`);
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("gamepad: button prompts and body classes for Xbox, DualSense and a generic pad (and its non-standard mapping); the keyboard takes them back", async () => {
    const { context, page, problems } = await openPad();
    const read = () =>
      page.evaluate(() => ({
        cls: ["pad-xbox", "pad-ps", "pad-generic", "pad-none"].filter((c) => document.body.classList.contains(c)).join(),
        labels: ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "START", "BACK"].map((b) => padPrompt(b)),
        help: document.querySelector('#controls-help dt.pad-only[data-pad="A"]').textContent,
        helpShown: getComputedStyle(document.querySelector("#controls-help dt.pad-only")).display !== "none",
        kbShown: getComputedStyle(document.querySelector("#controls-help dt.kb-only")).display !== "none",
        hint: padHintRows() && padHintRows()[1][0],
      }));
    const before = await read();
    const kinds = [
      [{ id: "Xbox 360 Controller (XInput STANDARD GAMEPAD)" }, "pad-xbox", "A B X Y LB RB LT RT MENU VIEW"],
      [{ id: "045e-02ea-Microsoft X-Box One S pad" }, "pad-xbox", "A B X Y LB RB LT RT MENU VIEW"],
      [PAD_IDS.dualsense, "pad-ps", "✕ ○ □ △ L1 R1 L2 R2 OPTIONS SHARE"],
      [{ id: "Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)" }, "pad-ps", "✕ ○ □ △ L1 R1 L2 R2 OPTIONS SHARE"],
      [PAD_IDS.generic, "pad-generic", "1 2 3 4 L1 R1 L2 R2 START SELECT"],
    ];
    const seen = [];
    for (const [spec, cls, labels] of kinds) {
      await page.evaluate((spec) => {
        __padUnplug(0);
        __padPlug(0, spec);
      }, spec);
      await padPress(page, "X");
      const r = await read();
      seen.push(r);
      assert(r.cls === cls && r.labels.join(" ") === labels, `${spec.id}: ` + JSON.stringify(r));
      assert(r.helpShown && !r.kbShown && r.help === labels.split(" ")[0] && r.hint === labels.split(" ")[0], `${spec.id}: help text not switched: ` + JSON.stringify(r));
    }
    // A non-standard pad: axes 0/1 run, 3/4 aim on a 6+ axis pad whose triggers
    // rest at -1 (axes 2 and 5), axes 6/7 are the D-pad
    const odd = await page.evaluate(() => {
      __padUnplug(0);
      __padPlug(0, { id: "Generic USB Joystick (Vendor: 0810 Product: 0001)", mapping: "", axes: [0, 0, -1, 0, 0, -1, 0, 0], buttons: 13 });
      gamepads.poll();
      __padButton(0, "X", 1);
      gamepads.poll();
      const rest = gamepads.read(0);
      __padAxes(0, [0.9, 0, -1, 0, -0.9, 1, 0, 0]);
      gamepads.poll();
      const moved = gamepads.read(0);
      __padAxes(0, [0, 0, -1, 0, 0, -1, -1, 0]);
      gamepads.poll();
      const dpad = gamepads.read(0);
      __padButton(0, "X", 0);
      __padAxes(0, [0, 0, -1, 0, 0, -1, 0, 0]);
      gamepads.poll();
      return { rest, moved, dpad };
    });
    // The keyboard takes the prompts back
    await page.keyboard.press("Shift");
    const kb = await read();
    assert(before.cls === "pad-none" && before.labels.every((l) => l === null) && before.hint === null, "prompts before any pad: " + JSON.stringify(before));
    assert(!odd.rest.held.LT && !odd.rest.held.RT && !odd.rest.aim.x && !odd.rest.aim.y, "resting triggers read as input: " + JSON.stringify(odd.rest));
    assert(odd.moved.move.x > 0.8 && odd.moved.aim.y < -0.8 && odd.moved.held.RT && !odd.moved.held.LT, "non-standard mapping: " + JSON.stringify(odd.moved));
    assert(odd.dpad.held.LEFT && odd.dpad.move.x === -1, "non-standard D-pad axes: " + JSON.stringify(odd.dpad));
    assert(kb.cls === "pad-none" && kb.kbShown && !kb.helpShown && kb.hint === null, "the keyboard did not take the prompts back: " + JSON.stringify(kb));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("gamepad: DATABASE tabs, respec, the hacking terminal and saving a leaderboard name all work with a controller", async () => {
    const { context, page, problems } = await openPad();
    await silence(page);
    await page.evaluate((spec) => __padPlug(0, spec), PAD_IDS.dualsense);
    // DATABASE: Back (SHARE) opens it, R1 / L1 switch tabs, ○ closes it
    await padPress(page, "BACK");
    await padPress(page, "RB");
    await padPress(page, "RB");
    await padPress(page, "LB");
    const codex = await page.evaluate(() => ({ open: !document.getElementById("codex").hidden, tab: codexTab, focus: document.activeElement.dataset.tab }));
    await padPress(page, "B");
    const codexClosed = await page.evaluate(() => ({ hidden: document.getElementById("codex").hidden, focus: document.activeElement.id }));
    // Respec from the pause menu, then cancel it
    await startRun(page, { settings: { character: "paine" } });
    await padPress(page, "START");
    for (let i = 0; i < 6 && (await padFocus(page)).id !== "respec-btn"; i++) await padPress(page, "RIGHT");
    await padPress(page, "A");
    const respec = await page.evaluate(() => ({ open: !document.getElementById("respec").hidden, focus: document.activeElement.id }));
    await padPress(page, "B");
    const respecClosed = await page.evaluate(() => ({ hidden: document.getElementById("respec").hidden, state: game.state }));
    await padPress(page, "START");
    // The hacking terminal: ✕ types and locks, the D-pad picks
    await page.evaluate(() => openBreach(terminals[0]));
    const stages = await playBreach(page, async (v) => {
      if (v.mode === "pick") {
        const want = v.stage === "payload" ? 2 : v.flagged; // OVERCLOCK, or the service with the CVE
        await padPress(page, v.cursor < want ? "DOWN" : v.cursor > want ? "UP" : "A");
      } else await padPress(page, "A");
    });
    const hacked = await page.evaluate(() => ({ state: game.state, jackin: runSecrets.has("jackin"), overdrive: player.overdrive }));
    // Game over: up to "Save score", ✕ saves the prefilled name, ○ closes the board
    await finishRun(page, { time: 75, kills: 9, level: 3 });
    await page.waitForTimeout(450);
    for (let i = 0; i < 8 && (await padFocus(page)).id !== "lb-save"; i++) await padPress(page, "UP");
    const onSave = await padFocus(page);
    await padPress(page, "A");
    const saved = await page.evaluate(() => ({ saved: lbRun && lbRun.saved, name: lbRun && lbRun.entry.name, board: !document.getElementById("leaderboard").hidden }));
    await padPress(page, "B");
    const boardClosed = await page.evaluate(() => ({ hidden: document.getElementById("leaderboard").hidden, state: game.state }));
    assert(codex.open && codex.tab === "enemies" && codex.focus === "enemies", "DATABASE tabs by pad: " + JSON.stringify(codex));
    assert(codexClosed.hidden && codexClosed.focus === "overlay-btn", "○ did not close the DATABASE (focus back where it was): " + JSON.stringify(codexClosed));
    assert(respec.open && respecClosed.hidden && respecClosed.state === "paused", "respec by pad: " + JSON.stringify({ respec, respecClosed }));
    for (const s of ["recon", "exploit", "crack", "root", "payload"]) assert(stages.has(s), `the hack never reached ${s}: ` + [...stages].join(","));
    assert(hacked.state === "playing" && hacked.jackin && hacked.overdrive > 5, "the hack did not finish by pad: " + JSON.stringify(hacked));
    assert(onSave.id === "lb-save", "could not reach Save score: " + JSON.stringify(onSave));
    assert(saved.saved && saved.name === "ANON-PAINE" && saved.board, "✕ did not save the prefilled name: " + JSON.stringify(saved));
    assert(boardClosed.hidden && boardClosed.state === "over", "○ did not close the leaderboard: " + JSON.stringify(boardClosed));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // ---------------------------------------------------- Local co-op ----
  // Two mocked pads: pad 0 is player 1's (who also has the keyboard), pad 1
  // presses Start mid-run to join as player 2. step(n) polls the pads and runs
  // n frames in one go, so nothing depends on real time.
  const COOP_HELPERS = () => {
    window.__t = 20000;
    window.step = (n = 1) => {
      for (let i = 0; i < n && game.state !== "over"; i++) {
        gamepads.poll((__t += 1000 / 60));
        if (game.state === "playing") update(1 / 60);
      }
    };
    window.press = (pad, b) => {
      __padButton(pad, b, 1);
      step(1);
      __padButton(pad, b, 0);
      step(1);
    };
    window.P = (i) => coop.players[i] && coop.players[i].player;
    // the HUD's text, for one frame
    window.hudTexts = () => {
      const texts = [];
      const h = hudText;
      hudText = function (t) {
        texts.push(String(t));
        return h.apply(this, arguments);
      };
      try {
        render(performance.now() / 1000);
      } finally {
        hudText = h;
      }
      return texts;
    };
  };
  async function coopRun(opts = {}) {
    const { context, page, problems } = await openPad();
    await startRun(page, { settings: { character: opts.p1 || "paine", autoFire: false, autoFlame: false, ...(opts.settings || {}) } });
    await page.evaluate(COOP_HELPERS);
    const joined = await page.evaluate(
      ([xbox, ds, p2]) => {
        __padPlug(0, xbox);
        __padPlug(1, ds);
        press(0, "X"); // pad 0 becomes player 1's
        press(1, "START"); // pad 1 asks to join: player 2's join panel
        const ctx = coop.players[1];
        const panel = { n: coop.players.length, joining: !!(ctx && ctx.joining), char: ctx && ctx.joining && ctx.joining.char, hidden: !!(ctx && ctx.player.hidden), texts: hudTexts().filter((t) => /PLAYER 2|DROP IN/.test(t)) };
        for (let i = 0; i < CHARACTER_ORDER.length && p2 && ctx.joining.char !== p2; i++) press(1, "RIGHT"); // pick an IC
        press(1, "A"); // drop in
        step(150); // the drop and the hero landing
        return panel;
      },
      [PAD_IDS.xbox, PAD_IDS.dualsense, opts.p2 || null]
    );
    return { context, page, problems, joined };
  }

  await test("co-op: a second pad joins mid-run (join panel, its own IC, the drop next to player 1), or on the menu to drop in with player 1; Pad to P2 hands a lone pad over", async () => {
    const { context, page, problems, joined } = await coopRun({ p2: "sudo" });
    const r = await page.evaluate(() => {
      const [a, b] = [P(0), P(1)];
      const texts = hudTexts();
      return {
        n: coop.players.length,
        slots: gamepads.slots.slice(),
        read: gamepads.read(1) && gamepads.read(1).name,
        p1: a.char,
        p2: b.char,
        seat: coop.seat && coop.seat.char,
        landed: !b.hidden && b.onGround && !coop.players[1].intro.active,
        dx: Math.abs(b.x - a.x),
        full: b.hp === coop.players[1].stats.maxHp,
        bound: player === a && input === mainInput && stats === coop.players[0].stats,
        coopRun: game.coopRun,
        hud: texts.filter((t) => /^P[12]\b/.test(t)),
        p1name: CHARACTERS.paine.name,
        p2name: CHARACTERS.sudo.name,
      };
    });
    assert(joined.n === 2 && joined.joining && joined.hidden && joined.char && joined.char !== "paine", "no join panel (with an IC other than player 1's): " + JSON.stringify(joined));
    assert(joined.texts.length >= 2, "the join panel is not drawn: " + JSON.stringify(joined.texts));
    assert(r.n === 2 && r.slots[0] === 0 && r.slots[1] === 1 && r.read === "DualSense", "player 2 is not on pad 1: " + JSON.stringify(r));
    assert(r.p1 === "paine" && r.p2 === "sudo" && r.seat === "sudo", "player 2's IC pick: " + JSON.stringify(r));
    assert(r.landed && r.full && r.dx < 400, "player 2 did not drop in next to player 1: " + JSON.stringify(r));
    assert(r.bound && r.coopRun, "the globals are not player 1's outside the per-player systems: " + JSON.stringify(r));
    assert(r.hud.includes("P1") && r.hud.includes("P2") && r.hud.includes(`P2 ${r.p2name}`) && r.hud.some((t) => t.startsWith(`P1 ${r.p1name}`)), "HUD tags / P2 panel missing: " + JSON.stringify(r.hud));
    assert(!problems.length, problems.join("; "));
    await context.close();

    // On the menu: player 2 is ready, then drops in with player 1
    const m = await openPad();
    await m.page.evaluate(COOP_HELPERS);
    const menu = await m.page.evaluate(
      ([xbox, ds]) => {
        __padPlug(0, xbox);
        __padPlug(1, ds);
        press(0, "X");
        press(1, "START");
        return { state: game.state, n: coop.players.length, seat: coop.seat && coop.seat.char, toast: document.querySelector(".pad-toast").textContent, badge: document.querySelectorAll(".char-card .char-p2").length, leave: !document.getElementById("coop-leave-btn").hidden };
      },
      [PAD_IDS.xbox, PAD_IDS.dualsense]
    );
    await startRun(m.page);
    const start = await m.page.evaluate(() => {
      const c = coop.players[1];
      const out = { n: coop.players.length, kind: c && c.intro.kind, active: c && c.intro.active, p1: P(0).char, p2: c && c.player.char };
      step(200);
      out.landed = c.player.onGround && !c.intro.active && !c.player.hidden;
      out.dx = Math.abs(c.player.x - P(0).x);
      out.leash = COOP.leashX;
      return out;
    });
    assert(menu.state === "menu" && menu.n === 1 && menu.seat === "tetsu" && /PLAYER 2 READY/.test(menu.toast), "joining on the menu: " + JSON.stringify(menu));
    assert(menu.badge === 1 && menu.leave, "no P2 badge / Leave button on the menu: " + JSON.stringify(menu));
    assert(start.n === 2 && start.kind === "drop" && start.active && start.p1 === "paine" && start.p2 === "tetsu", "player 2 did not drop in with player 1: " + JSON.stringify(start));
    assert(start.landed && start.dx < start.leash, "player 2's drop: " + JSON.stringify(start));
    assert(!m.problems.length, m.problems.join("; "));
    await m.context.close();

    // Keyboard player 1 with one pad: Pad to P2 (pause menu) gives it to player 2
    const k = await openPad();
    await startRun(k.page);
    await k.page.evaluate(COOP_HELPERS);
    const hand = await k.page.evaluate((xbox) => {
      __padPlug(0, xbox);
      press(0, "X"); // the lone pad: player 1's at first
      pauseGame();
      step(1);
      const btn = document.getElementById("coop-join-btn");
      const out = { shown: !btn.hidden };
      btn.click();
      resumeGame();
      step(2);
      out.slots = gamepads.slots.slice();
      out.joining = !!(coop.players[1] && coop.players[1].joining);
      out.device = gamepads.device;
      press(0, "A");
      step(150);
      out.landed = !!coop.players[1] && !coop.players[1].player.hidden && coop.players[1].player.onGround;
      return out;
    }, PAD_IDS.xbox);
    assert(hand.shown && hand.slots[0] === null && hand.slots[1] === 0 && hand.joining && hand.device === "none" && hand.landed, "Pad to P2: " + JSON.stringify(hand));
    assert(!k.problems.length, k.problems.join("; "));
    await k.context.close();
  });

  await test("co-op: both players move, aim and fight independently (keyboard vs pad 2), each with their own IC, projectiles and resource; the camera keeps both on screen", async () => {
    const { context, page, problems } = await coopRun({ p2: "tetsu" });
    const r = await page.evaluate(() => {
      const [c1, c2] = coop.players;
      const [a, b] = [c1.player, c2.player];
      const swings = [];
      const arrows = [];
      const bs = bladeSwing;
      bladeSwing = function () {
        swings.push(coop.active.id);
        return bs.apply(this, arguments);
      };
      const fz = fireZap;
      fireZap = function () {
        const n = [c1.shots.length, c2.shots.length];
        const ret = fz.apply(this, arguments);
        arrows.push({ by: coop.active.id, into1: c1.shots.length - n[0], into2: c2.shots.length - n[1] }); // whose projectile list got them
        return ret;
      };
      Object.assign(a, { x: 2000, y: GROUND_Y - a.h, vx: 0 });
      Object.assign(b, { x: 2600, y: GROUND_Y - b.h, vx: 0 });
      step(2);
      const x1 = a.x;
      const x2 = b.x;
      input.keys.add("KeyA"); // player 1 runs left on the keyboard
      __padAxes(1, [1, 0, 0, 0]); // player 2 runs right on pad 2
      step(40);
      const out = { ran1: a.x - x1, ran2: b.x - x2, f1: a.facing, f2: b.facing, pad1: input.pad.x };
      // keep running apart: the leash holds them a screen apart and the camera frames both
      step(240);
      out.leash = { gap: Math.abs(centerOf(b).x - centerOf(a).x), max: COOP.leashX, seen: onScreen(a) && onScreen(b) };
      input.keys.delete("KeyA");
      __padAxes(1, [0, 0, 0, 0]);
      step(30);
      // player 2's blade (RT) cuts an enemy next to them; player 1's bow (J) fires
      const e = spawnEnemy("crawler", b.x + 70, GROUND_Y - ENEMY_TYPES.crawler.h, { elite: false });
      Object.assign(e, { hp: 1e6, maxHp: 1e6, stun: 999 });
      input.keys.add("KeyJ");
      __padButton(1, "RT", 1);
      step(45);
      input.keys.delete("KeyJ");
      __padButton(1, "RT", 0);
      out.cut = 1e6 - e.hp;
      out.swings = swings.slice();
      out.arrows = arrows.slice();
      // player 2's dash (LT) spends player 2's focus only
      a.heat = b.heat = 100;
      press(1, "LT");
      out.heat = { p1: a.heat, p2: b.heat, dash: !!b.dash || b.guard > 0 };
      return out;
    });
    assert(r.ran1 < -100 && r.ran2 > 100 && r.f1 === -1 && r.f2 === 1, "the players did not run their own ways: " + JSON.stringify(r));
    assert(r.pad1 === 0, "pad 2 moved player 1: " + JSON.stringify(r));
    assert(r.leash.gap <= r.leash.max + 1 && r.leash.gap > r.leash.max - 100 && r.leash.seen, "the leash / camera did not keep both on screen: " + JSON.stringify(r.leash));
    assert(r.swings.length > 0 && r.swings.every((id) => id === 1) && r.cut > 0, "player 2's blade: " + JSON.stringify(r));
    assert(r.arrows.length > 0 && r.arrows.every((s) => s.by === 0 && s.into1 > 0 && s.into2 === 0), "player 1's arrows (into player 1's projectiles only): " + JSON.stringify(r));
    assert(r.heat.p1 === 100 && r.heat.p2 < 100 && r.heat.dash, "player 2's dash / resource: " + JSON.stringify(r.heat));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("co-op: enemies go after the nearest player (minions, their shots, and a downed player is ignored)", async () => {
    const { context, page, problems } = await coopRun({ p2: "tetsu" });
    const r = await page.evaluate(() => {
      const [c1, c2] = coop.players;
      const [a, b] = [c1.player, c2.player];
      Object.assign(a, { x: 1000, y: GROUND_Y - a.h, vx: 0 });
      Object.assign(b, { x: 2500, y: GROUND_Y - b.h, vx: 0 });
      a.invuln = b.invuln = 99;
      step(1);
      const walker = (x) => Object.assign(spawnEnemy("crawler", x, GROUND_Y - ENEMY_TYPES.crawler.h, { elite: false }), { hp: 1e6, maxHp: 1e6 });
      const near2 = walker(2200);
      const near1 = walker(1300);
      const drone = Object.assign(spawnEnemy("drone", 2350, GROUND_Y - 600, { elite: false }), { hp: 1e6, maxHp: 1e6, shotCd: 99 });
      const x2 = near2.x;
      const x1 = near1.x;
      step(30);
      const out = { t2: near2.coopTarget === c2, t1: near1.coopTarget === c1, td: drone.coopTarget === c2, m2: near2.x - x2, m1: near1.x - x1 };
      // the drone fires at its own target
      enemyShots.length = 0;
      drone.shotCd = 0;
      for (let i = 0; i < 90 && !enemyShots.length; i++) step(1);
      const s = enemyShots[0];
      const aimAt = (p) => Math.abs(angleDiff(Math.atan2(centerOf(p).y - s.y, centerOf(p).x - s.x), s.angle));
      out.shot = s ? { atP2: aimAt(b), atP1: aimAt(a) } : null;
      // player 2 goes down: everything turns on player 1 while they respawn
      b.invuln = 0;
      b.hp = 0;
      step(5);
      out.down = { hidden: b.hidden, near2: near2.coopTarget === c1, drone: drone.coopTarget === c1 };
      return out;
    });
    assert(r.t2 && r.t1 && r.td, "targets are not the nearest players: " + JSON.stringify(r));
    assert(r.m2 > 20 && r.m1 < -20, "walkers did not head for their targets: " + JSON.stringify(r));
    assert(r.shot && r.shot.atP2 < 0.25 && r.shot.atP1 > 0.5, "the drone's shot did not aim at player 2: " + JSON.stringify(r.shot));
    assert(r.down.hidden && r.down.near2 && r.down.drone, "enemies kept chasing a downed player: " + JSON.stringify(r.down));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("co-op: the v3.2 enemies: a 429 field throttles only the player standing in it (P2's banner), a packet lands on the player it was aimed at", async () => {
    const { context, page, problems } = await coopRun({ p2: "tetsu" });
    const r = await page.evaluate(() => {
      const [c1, c2] = coop.players;
      const [a, b] = [c1.player, c2.player];
      Object.assign(a, { x: 1000, y: GROUND_Y - a.h, vx: 0 });
      Object.assign(b, { x: 2400, y: GROUND_Y - b.h, vx: 0 });
      a.invuln = b.invuln = 99;
      step(1);
      const rl = spawnEnemy("ratelimiter", 2600, GROUND_Y - 150, { elite: false });
      rl.pulseCd = 99;
      for (let i = 0; i < 60; i++) {
        rl.x = 2600;
        rl.vx = 0;
        step(1);
      }
      const out = { p1: a.throttleT > 0, p2: b.throttleT > 0, banner: hudTexts().some((t) => /P2 429 THROTTLED/.test(t)) };
      rl.dead = true;
      step(20);
      // a packet aimed at player 2 comes down on player 2 only
      const l = spawnEnemy("lobber", 2950, GROUND_Y - 74, { elite: false });
      l.shotCd = 99;
      lobberPlant(l, b);
      a.invuln = b.invuln = 0;
      const ha = a.hp;
      const hb = b.hp;
      for (let i = 0; i < 60 * 3 && enemyShots.some((s) => s.kind === "packet"); i++) {
        l.x = 2950;
        step(1);
      }
      out.packet = { p2: b.hp < hb, p1: a.hp === ha, released: !(b.throttleT > 0) };
      return out;
    });
    assert(!r.p1 && r.p2 && r.banner, "the field should throttle player 2 only: " + JSON.stringify(r));
    assert(r.packet.p2 && r.packet.p1 && r.packet.released, "the packet: " + JSON.stringify(r.packet));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("co-op: a walker climbs toward the nearer player's floor; camo blinds walkers (no climbing) and flyers (no shots)", async () => {
    const { context, page, problems } = await coopRun({ p2: "tetsu" });
    const r = await page.evaluate(() => {
      const [c1, c2] = coop.players;
      const [a, b] = [c1.player, c2.player];
      const roof = platforms[18]; // (900, 320): close enough that the co-op leash leaves them be
      const hold = () => {
        Object.assign(a, { x: roof.x + roof.w / 2 - a.w / 2, y: roof.y - a.h, vx: 0, vy: 0, onGround: true, standingOn: roof, invuln: 99 });
        Object.assign(b, { x: 2400, y: GROUND_Y - b.h, vx: 0, vy: 0, onGround: true, standingOn: GROUND, invuln: 99 });
      };
      hold();
      step(1);
      const walker = (x) => Object.assign(spawnEnemy("crawler", x, GROUND_Y - ENEMY_TYPES.crawler.h, { elite: false }), { hp: 1e6, maxHp: 1e6 });
      const near2 = walker(2200); // right next to player 2 on the street
      const under1 = walker(roof.x + 100); // under player 1's rooftop
      let up = -1;
      for (let i = 0; i < 60 * 25 && up < 0; i++) {
        hold();
        step(1);
        if (under1.onGround && under1.standingOn === roof) up = i / 60;
      }
      const out = { t2: near2.coopTarget === c2, goal2: near2.nav.goal, t1: under1.coopTarget === c1, up: Math.round(up * 10) / 10 };
      // camo on player 1: the walker on the street below loses them and stops climbing
      under1.dead = true;
      const blind = walker(roof.x + 60);
      const drone = Object.assign(spawnEnemy("drone", roof.x + 300, roof.y - 300, { elite: false }), { hp: 1e6, maxHp: 1e6, shotCd: 0 });
      enemyShots.length = 0;
      a.camo = 30;
      hold();
      step(1);
      // (checked now: a blinded walker wanders, and a long random wander can
      // legitimately bring it nearer to player 2, who it then targets)
      const target = blind.coopTarget === c1;
      for (let i = 0; i < 60 * 4; i++) {
        hold();
        step(1);
      }
      out.camo = { target, moves: blind.nav ? blind.nav.jumps : 0, floor: navNodeOf(blind.standingOn), shots: enemyShots.filter((s) => s.owner === drone).length };
      a.camo = 0;
      return out;
    });
    assert(r.t2 && r.goal2 === 0 && r.t1, "walkers did not pick the nearer player: " + JSON.stringify(r));
    assert(r.up >= 0, "the walker never climbed to player 1's rooftop: " + JSON.stringify(r));
    assert(r.camo.target && r.camo.moves === 0 && r.camo.floor === 0 && r.camo.shots === 0, "camo did not blind them: " + JSON.stringify(r.camo));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("co-op: player 2's Hackerman hijacks too, the cap is shared, and pawns never hurt either player", async () => {
    const { context, page, problems } = await coopRun({ p1: "paine", p2: "sudo" });
    await page.evaluate(HIJACK_HELPERS);
    const r = await page.evaluate(() => {
      const [c1, c2] = coop.players;
      const [a, b] = [c1.player, c2.player];
      Object.assign(a, { x: 1000, y: GROUND_Y - a.h, vx: 0 });
      Object.assign(b, { x: 1300, y: GROUND_Y - b.h, vx: 0 });
      step(1);
      [1100, 1250, 1400, 1550, 1700].forEach((x) => __mob("crawler", x));
      const first = withPlayer(c2, () => __burst(1300, 960, 700, 0));
      for (let i = 0; i < 5; i++) withPlayer(i % 2 ? c1 : c2, () => __burst(1300, 960, 700, 0));
      const pawns = enemies.filter(isHijacked);
      // the rest leave; the pawns (with nobody to fight) stick to you: no damage either way
      enemies.forEach((e) => !isHijacked(e) && (e.dead = true));
      a.invuln = b.invuln = 0;
      const h = [a.hp, b.hp];
      pawns.forEach((e, i) => Object.assign(e, { x: (i % 2 ? b : a).x, hitCd: 0 }));
      step(40);
      return { first, pawns: pawns.length, cap: hijackCap(), hurt: [h[0] - a.hp, h[1] - b.hp] };
    });
    assert(r.first === 1 && r.pawns === r.cap && r.cap === 2, "co-op hijacks / shared cap: " + JSON.stringify(r));
    assert(r.hurt[0] === 0 && r.hurt[1] === 0, "a hijacked enemy hurt a player: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("co-op: shots, contact and bomber blasts hit the right player; Chrome's Mirror Steel reflects, Hackerman's Time Dilation and Paine's Flame On work per player", async () => {
    // (v3.4: Mirror Steel is Chrome's now; it was Tetsu's)
    const { context, page, problems } = await coopRun({ p1: "paine", p2: "chrome" });
    const r = await page.evaluate(() => {
      const [c1, c2] = coop.players;
      const [a, b] = [c1.player, c2.player];
      Object.assign(a, { x: 1000, y: GROUND_Y - a.h, vx: 0 });
      Object.assign(b, { x: 2000, y: GROUND_Y - b.h, vx: 0 });
      step(1);
      const shooter = () => Object.assign(spawnEnemy("drone", 3200, GROUND_Y - 700, { elite: false }), { hp: 1000, maxHp: 1000, stun: 999, shotCd: 99 });
      const shootAt = (p, src) => {
        const c = centerOf(p);
        enemyShots.push({ x: c.x, y: c.y, vx: 0, vy: 0, r: 14, damage: 20, kind: "laser", angle: 0, life: 4, owner: src });
      };
      const out = {};
      // a shot at player 2 (Chrome): player 2 takes it and reflects part of it
      let src = shooter();
      a.invuln = b.invuln = 0;
      let h1 = a.hp;
      let h2 = b.hp;
      shootAt(b, src);
      step(1);
      out.atP2 = { d1: h1 - a.hp, d2: h2 - b.hp, left: enemyShots.length, reflected: 1000 - src.hp, fx2: c2.kitFx.some((f) => f.type === "reflect"), fx1: c1.kitFx.length };
      // a shot at player 1 (Widow): no reflection
      src = shooter();
      a.invuln = b.invuln = 0;
      h1 = a.hp;
      h2 = b.hp;
      shootAt(a, src);
      step(1);
      out.atP1 = { d1: h1 - a.hp, d2: h2 - b.hp, reflected: 1000 - src.hp };
      // a crawler touching only player 2
      a.invuln = b.invuln = 0;
      h1 = a.hp;
      h2 = b.hp;
      const brute = Object.assign(spawnEnemy("crawler", b.x, GROUND_Y - ENEMY_TYPES.crawler.h, { elite: false }), { hp: 1e6, maxHp: 1e6 });
      step(2);
      out.contact = { d1: h1 - a.hp, d2: h2 - b.hp };
      brute.dead = true;
      // a bomber going off next to player 1 only
      a.invuln = b.invuln = 0;
      h1 = a.hp;
      h2 = b.hp;
      const bomb = spawnEnemy("bomber", a.x, a.y + 20, { elite: false });
      explodeBomber(bomb);
      out.blast = { d1: h1 - a.hp, d2: h2 - b.hp };
      // Widow's Flame On (player 1's K) rolls out from player 1
      a.heat = 100;
      input.keys.add("KeyK");
      step(2);
      input.keys.delete("KeyK");
      out.flame = { p1: c1.heatWaves.length, p2: c2.heatWaves.length };
      return out;
    });
    assert(r.atP2.d1 === 0 && r.atP2.d2 > 0 && r.atP2.left === 0, "the shot at player 2 hit the wrong player: " + JSON.stringify(r.atP2));
    assert(r.atP2.reflected > 0 && r.atP2.fx2 && r.atP2.fx1 === 0, "Chrome (player 2) did not reflect: " + JSON.stringify(r.atP2));
    assert(r.atP1.d1 > 0 && r.atP1.d2 === 0 && r.atP1.reflected === 0, "the shot at player 1: " + JSON.stringify(r.atP1));
    assert(r.contact.d1 === 0 && r.contact.d2 > 0, "contact damage: " + JSON.stringify(r.contact));
    assert(r.blast.d1 > 0 && r.blast.d2 === 0, "bomber blast: " + JSON.stringify(r.blast));
    assert(r.flame.p1 > 0 && r.flame.p2 === 0, "Flame On is not player 1's: " + JSON.stringify(r.flame));
    assert(!problems.length, problems.join("; "));
    await context.close();

    // Hackerman as player 2: Time Dilation slows the enemies for both, but only his hits get the bonus
    const h = await coopRun({ p1: "paine", p2: "sudo" });
    const d = await h.page.evaluate(() => {
      const [c1, c2] = coop.players;
      const [a, b] = [c1.player, c2.player];
      const before = enemyTimeScale();
      b.heat = 100;
      press(1, "LT");
      const out = { before, after: enemyTimeScale(), p2: b.dilation > 0, p1: !(a.dilation > 0) };
      const dummy = () => Object.assign(spawnEnemy("crawler", 3000, GROUND_Y - ENEMY_TYPES.crawler.h, { elite: false }), { hp: 1000, maxHp: 1000, stun: 999 });
      const t1 = dummy();
      const t2 = dummy();
      withPlayer(c1, () => damageEnemy(t1, 10, { source: "zap" }));
      withPlayer(c2, () => damageEnemy(t2, 10, { source: "zap" }));
      out.hits = { p1: 1000 - t1.hp, p2: 1000 - t2.hp, mul: c2.stats.dilation.dmgMul };
      return out;
    });
    assert(d.before === 1 && d.after < 0.5 && d.p2 && d.p1, "Time Dilation by player 2: " + JSON.stringify(d));
    assert(d.hits.p1 === 10 && Math.abs(d.hits.p2 - 10 * d.hits.mul) < 1e-6, "the dilation damage bonus is not player 2's alone: " + JSON.stringify(d.hits));
    assert(!h.problems.length, h.problems.join("; "));
    await h.context.close();
  });

  await test("co-op: player 2 can't leave while out of lives and re-join at full HP for free; the re-join waits for a life and spends it", async () => {
    const { context, page, problems } = await coopRun({ p2: "tetsu" });
    const r = await page.evaluate(() => {
      const out = {};
      game.lives = 1; // no spare life
      const b = P(1);
      b.invuln = 0;
      b.hp = 0;
      step(2);
      out.knocked = { out: coop.players[1].out, lives: game.lives };
      coopLeave();
      out.left = coop.players.length;
      press(1, "START"); // the same pad asks to join again
      press(1, "A"); // drop in
      step(150);
      const c2 = coop.players[1];
      out.rejoined = { n: coop.players.length, out: !!(c2 && c2.out), hidden: !!(c2 && c2.player.hidden), lives: game.lives, banner: game.banner && game.banner.text };
      game.lives++; // a life comes back: player 2 drops in on it
      step(2);
      out.revived = { out: c2.out, lives: game.lives, intro: c2.intro.active };
      return out;
    });
    assert(r.knocked.out && r.knocked.lives === 1, "player 2 was not knocked out: " + JSON.stringify(r.knocked));
    assert(r.left === 1, "player 2 did not leave: " + r.left);
    assert(r.rejoined.n === 2 && r.rejoined.out && r.rejoined.hidden && r.rejoined.lives === 1 && /STILL OUT/.test(r.rejoined.banner), "a re-join while out came back for free: " + JSON.stringify(r.rejoined));
    assert(!r.revived.out && r.revived.lives === 1 && r.revived.intro, "player 2 did not come back on the next life: " + JSON.stringify(r.revived));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("co-op: damage, deaths and respawns spend the shared lives; a player with no life left is out until one comes back; game over only when both are down", async () => {
    const { context, page, problems } = await coopRun({ p2: "tetsu", settings: { lives: 3 } }); // (v3.4: the 3-lives pool; 1 life: the v3.4 SYSTEMS tests)
    const r = await page.evaluate(() => {
      const [c1, c2] = coop.players;
      const [a, b] = [c1.player, c2.player];
      const wait = () => step(Math.round(COOP.respawnDelay * 60) + 150);
      const out = { lives0: game.lives };
      b.invuln = 0;
      b.hp = 0;
      step(2);
      out.p2down = { lives: game.lives, lost: game.livesLost, intro: c2.intro.active, hidden: b.hidden, p1ok: !a.hidden && a.hp > 0, state: game.state, status: coopStatus(c2), banner: game.banner && game.banner.text };
      wait();
      out.p2back = { hidden: b.hidden, intro: c2.intro.active, full: b.hp === c2.stats.maxHp, ground: b.onGround, dx: Math.abs(b.x - a.x) };
      a.invuln = 0;
      a.hp = 0;
      step(1);
      out.p1down = { lives: game.lives, intro: c1.intro.active, p2ok: !b.hidden };
      wait();
      // no spare life left: player 2 is out, player 1 fights on
      b.invuln = 0;
      b.hp = 0;
      step(2);
      out.out = { out: c2.out, hidden: b.hidden, state: game.state, lives: game.lives, status: coopStatus(c2) };
      const e = Object.assign(spawnEnemy("crawler", b.x + 10, GROUND_Y - ENEMY_TYPES.crawler.h, { elite: false }), { hp: 1e6, maxHp: 1e6 });
      step(5);
      out.ignored = e.coopTarget === c1;
      e.dead = true;
      // a life comes back (NULL's reward): player 2 drops back in on it
      game.lives++;
      step(2);
      out.revived = { out: c2.out, intro: c2.intro.active, lives: game.lives };
      wait();
      // both down with no spare life: game over
      a.invuln = b.invuln = 0;
      b.hp = 0;
      step(1);
      out.lastOut = { out: c2.out, state: game.state };
      a.hp = 0;
      step(1);
      out.over = { state: game.state, lives: game.lives, coop: !!(lbRun && lbRun.entry.coop) };
      return out;
    });
    assert(r.lives0 === 3, "lives: " + JSON.stringify(r));
    assert(r.p2down.lives === 2 && r.p2down.lost === 1 && r.p2down.intro && r.p2down.hidden && r.p2down.p1ok && r.p2down.state === "playing", "player 2 down: " + JSON.stringify(r.p2down));
    assert(/^RESPAWN/.test(r.p2down.status) && /P2 DOWN/.test(r.p2down.banner), "respawn status / banner: " + JSON.stringify(r.p2down));
    assert(!r.p2back.hidden && !r.p2back.intro && r.p2back.full && r.p2back.ground && r.p2back.dx < 400, "player 2 did not drop back in: " + JSON.stringify(r.p2back));
    assert(r.p1down.lives === 1 && r.p1down.intro && r.p1down.p2ok, "player 1 down: " + JSON.stringify(r.p1down));
    assert(r.out.out && r.out.hidden && r.out.state === "playing" && r.out.lives === 1 && /OUT/.test(r.out.status), "player 2 is not out (or the run ended): " + JSON.stringify(r.out));
    assert(r.ignored, "an enemy went after the out player");
    assert(!r.revived.out && r.revived.intro && r.revived.lives === 1, "player 2 did not come back on the new life: " + JSON.stringify(r.revived));
    assert(r.lastOut.out && r.lastOut.state === "playing", "player 2's last life: " + JSON.stringify(r.lastOut));
    assert(r.over.state === "over" && r.over.lives === 0 && r.over.coop, "game over (marked 2P) when both are down: " + JSON.stringify(r.over));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("co-op: one shared level-up; player 2's pad rerolls and picks, and the upgrade (and its heal) applies to both", async () => {
    const { context, page, problems } = await coopRun({ p2: "tetsu" });
    const before = await page.evaluate(() => {
      forEachPlayer(() => (player.hp = 40));
      gainXp(xpForLevel(progress.level));
      step(1);
      const out = { state: game.state, level: progress.level, max: coop.players.map((c) => c.stats.maxHp), rerolls: progress.rerolls };
      press(1, "Y"); // reroll with player 2's pad
      out.rerolled = progress.rerolls;
      currentChoices = ["heart", "legs", "magnet"].map((id) => ({ id, u: UPGRADES.find((u) => u.id === id), rare: false }));
      renderCards();
      levelUpShownAt = -1e9;
      cardsEl.firstElementChild.focus();
      press(1, "A"); // install the first card (Cyber Heart) with player 2's pad
      return out;
    });
    await page.waitForFunction(() => game.state === "playing", null, { timeout: 3000 });
    const after = await page.evaluate(() => ({ heart: upg.heart || 0, max: coop.players.map((c) => c.stats.maxHp), hp: coop.players.map((c) => c.player.hp), level: progress.level }));
    assert(before.state === "levelup" && before.level === 2, "no level-up: " + JSON.stringify(before));
    assert(before.rerolled === before.rerolls - 1, "player 2's pad did not reroll: " + JSON.stringify(before));
    // a card installs one level (v3.6; two before): +20 max HP and a 20 HP heal, plus the level-up's 20% of max HP
    assert(after.heart === 1 && after.max[0] === before.max[0] + 20 && after.max[1] === before.max[1] + 20, "the upgrade did not apply to both: " + JSON.stringify({ before, after }));
    assert(after.hp.every((hp, i) => hp === 40 + 20 + Math.round(after.max[i] * 0.2)), "both players were not healed: " + JSON.stringify(after));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("co-op: boss fights with two players: tougher bosses, both can hurt them, either can be hit, and the run goes Overseer > NULL > GOAT to a win", async () => {
    const { context, page, problems } = await coopRun({ p2: "tetsu" });
    const r = await page.evaluate(() => {
      const [c1, c2] = coop.players;
      const [a, b] = [c1.player, c2.player];
      settings.autoFire = true;
      settings.autoFlame = true;
      const keepAlive = () => forEachPlayer(() => (player.hp = Math.max(player.hp, 90)));
      const fight = (seconds) => {
        for (let i = 0; i < seconds * 60 && game.state !== "over"; i++) {
          keepAlive();
          if (game.state === "levelup") chooseUpgrade(0, true);
          step(1);
        }
      };
      Object.assign(a, { x: 1400, y: GROUND_Y - a.h });
      Object.assign(b, { x: 2200, y: GROUND_Y - b.h });
      step(1);
      spawnOverseer();
      const boss = game.boss;
      const out = { mul: COOP.bossHp, overseer: { max: boss.maxHp, base: BOSSES.overseer.hp } };
      game.cinematic = null; // skip the entrance
      const dealt = { 0: 0, 1: 0 };
      const de = damageEnemy;
      damageEnemy = function (e, amount) {
        if (e === boss && !e.dead && amount > 0) dealt[coop.active.id] += amount;
        return de.apply(this, arguments);
      };
      fight(10);
      damageEnemy = de;
      out.overseer.dealt = dealt;
      out.overseer.targets = [boss.coopTarget === c1, boss.coopTarget === c2];
      // a shockwave rolling under player 2 hits player 2 only
      boss.stun = 999;
      Object.assign(boss, { x: 4200, vx: 0 });
      Object.assign(a, { x: 1400, y: GROUND_Y - a.h, vx: 0, vy: 0 });
      Object.assign(b, { x: 2200, y: GROUND_Y - b.h, vx: 0, vy: 0 });
      step(1);
      shockwaves.length = 0;
      enemyShots.length = 0;
      a.invuln = b.invuln = 0;
      let h1 = a.hp;
      let h2 = b.hp;
      spawnShockwave(b.x + b.w / 2 + 20, GROUND_Y, -1, { damage: 14 });
      step(3);
      out.wave = { d1: h1 - a.hp, d2: h2 - b.hp };
      // touching it hurts player 1 when it's player 1 touching it
      Object.assign(boss, { x: a.x - 20, y: a.y + a.h - boss.h });
      a.invuln = b.invuln = 0;
      h1 = a.hp;
      h2 = b.hp;
      boss.contactCd = 0;
      bossContact(boss, 26);
      out.contact = { d1: h1 - a.hp, d2: h2 - b.hp };
      // down it: both get the +30 HP
      a.hp = b.hp = 50;
      boss.stun = 0;
      damageEnemy(boss, boss.hp + 1, { source: "test" });
      out.heal = [a.hp, b.hp];
      // NULL, then the GOAT, with two players
      director.nextBossAt = game.time;
      step(2);
      const n = game.boss;
      out.null = { type: n && n.type, max: n && n.maxHp, base: BOSSES.nullptr.hp };
      game.cinematic = null;
      fight(8);
      killEnemy(n);
      fight(2.5);
      director.nextBossAt = game.time;
      step(2);
      const g = game.boss;
      out.goat = { type: g && g.type, max: g && g.maxHp, base: BOSSES.goat.hp };
      game.cinematic = null;
      const g0 = g.hp;
      fight(8);
      out.goat.dealt = g0 - g.hp;
      g.hp = 1;
      damageEnemy(g, 10, { source: "test" });
      fight(3);
      out.end = { state: game.state, won: game.won, bosses: game.bossesDefeated };
      return out;
    });
    assert(r.mul > 1 && Math.abs(r.overseer.max - r.overseer.base * r.mul) < 1e-6, "the Overseer's HP is not scaled for two: " + JSON.stringify(r));
    assert(r.overseer.dealt[0] > 0 && r.overseer.dealt[1] > 0, "both players did not damage the Overseer: " + JSON.stringify(r.overseer));
    assert(r.overseer.targets.some(Boolean), "the boss has no player target: " + JSON.stringify(r.overseer));
    assert(r.wave.d1 === 0 && r.wave.d2 > 0, "the shockwave: " + JSON.stringify(r.wave));
    assert(r.contact.d1 > 0 && r.contact.d2 === 0, "boss contact: " + JSON.stringify(r.contact));
    assert(r.heal[0] === 80 && r.heal[1] === 80, "the Overseer's +30 HP did not go to both: " + JSON.stringify(r.heal));
    assert(r.null.type === "nullptr" && Math.abs(r.null.max - r.null.base * r.mul) < 1e-6, "NULL in co-op: " + JSON.stringify(r.null));
    assert(r.goat.type === "goat" && Math.abs(r.goat.max - r.goat.base * r.mul) < 1e-6 && r.goat.dealt > 0, "the GOAT in co-op: " + JSON.stringify(r.goat));
    assert(r.end.state === "over" && r.end.won && r.end.bosses === 3, "the co-op run did not end in a win: " + JSON.stringify(r.end));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("co-op: player 2 pauses, hot-swaps their own IC and leaves from the pause menu (the boss scales back); their pad can join again", async () => {
    const { context, page, problems } = await coopRun({ p2: "sudo" });
    const r = await page.evaluate(() => {
      spawnOverseer();
      game.cinematic = null;
      step(2);
      const boss = game.boss;
      const out = { max: boss.maxHp, base: BOSSES.overseer.hp, mul: COOP.bossHp };
      press(1, "START"); // player 2 pauses
      const leave = document.getElementById("coop-leave-btn");
      out.paused = { state: game.state, leave: !leave.hidden, join: document.getElementById("coop-join-btn").hidden };
      // player 2's pad clicks Ronin: player 2's IC, not player 1's
      const card = [...document.querySelectorAll(".char-card")][CHARACTER_ORDER.indexOf("tetsu")];
      card.focus();
      press(1, "A");
      out.swap = { p2: P(1).char, p1: P(0).char, setting: settings.character, seat: coop.seat.char, badge: document.querySelectorAll(".char-card .char-p2").length };
      leave.click();
      out.left = { n: coop.players.length, slot: gamepads.slots[1] === undefined ? null : gamepads.slots[1], seat: coop.seat, leave: leave.hidden, max: boss.maxHp, base: BOSSES.overseer.hp, bound: player === coop.players[0].player && input === mainInput, toast: document.querySelector(".pad-toast").textContent };
      resumeGame();
      settings.autoFire = true;
      for (let i = 0; i < 120; i++) {
        player.hp = Math.max(player.hp, 60);
        step(1);
      }
      out.after = { state: game.state, n: coop.players.length, active: coopActive() };
      // the same pad can join again
      press(1, "START");
      out.again = { n: coop.players.length, joining: !!(coop.players[1] && coop.players[1].joining) };
      return out;
    });
    assert(r.mul > 1 && Math.abs(r.max - r.base * r.mul) < 1e-6, "boss HP: " + JSON.stringify(r));
    assert(r.paused.state === "paused" && r.paused.leave && r.paused.join, "player 2's pause menu: " + JSON.stringify(r.paused));
    assert(r.swap.p2 === "tetsu" && r.swap.p1 === "paine" && r.swap.setting === "paine" && r.swap.seat === "tetsu" && r.swap.badge === 1, "player 2's hot-swap: " + JSON.stringify(r.swap));
    assert(r.left.n === 1 && r.left.slot === null && r.left.seat === null && r.left.leave && r.left.bound && /PLAYER 2 LEFT/.test(r.left.toast), "player 2 did not leave: " + JSON.stringify(r.left));
    assert(Math.abs(r.left.max - r.left.base) < 1e-6, "the boss did not scale back to one player: " + JSON.stringify(r.left));
    assert(r.after.state === "playing" && r.after.n === 1 && !r.after.active, "the run after player 2 left: " + JSON.stringify(r.after));
    assert(r.again.n === 2 && r.again.joining, "the pad could not join again: " + JSON.stringify(r.again));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("co-op: single player is unchanged without a second pad (one player, no scaling, no P2 HUD; a lone pad's Start pauses)", async () => {
    const { context, page, problems } = await openPad();
    await startRun(page, { settings: { character: "paine" } });
    await page.evaluate(COOP_HELPERS);
    const r = await page.evaluate((xbox) => {
      const out = { n: coop.players.length, active: coopActive(), bound: player === coop.players[0].player && input === mainInput && stats === coop.players[0].stats && playerShots === coop.players[0].shots };
      const e = spawnEnemy("crawler", 3000, GROUND_Y - ENEMY_TYPES.crawler.h, { elite: false });
      out.enemyHp = e.maxHp / (ENEMY_TYPES.crawler.hp * (1 + game.time * TUNING.spawn.hpGrowth));
      e.dead = true;
      __padPlug(0, xbox);
      press(0, "X"); // the one pad is player 1's...
      press(0, "START"); // ...and its Start pauses: nobody joins
      out.pad = { slots: gamepads.slots.slice(), state: game.state, seat: coop.seat, n: coop.players.length, leave: document.getElementById("coop-leave-btn").hidden, join: !document.getElementById("coop-join-btn").hidden };
      resumeGame();
      director.firstSpawn = 0;
      settings.autoFire = true;
      for (let i = 0; i < 60 * 20; i++) {
        player.hp = Math.max(player.hp, 50);
        if (game.state === "levelup") chooseUpgrade(0, true);
        step(1);
      }
      out.run = { n: coop.players.length, kills: game.kills, state: game.state, maxAlive: enemies.length <= TUNING.spawn.maxAlive + 1 };
      spawnOverseer();
      out.boss = game.boss.maxHp === BOSSES.overseer.hp;
      out.tags = hudTexts().filter((t) => /^P[12]\b|PLAYER 2/.test(t));
      lose();
      out.entry = lbRun && Object.prototype.hasOwnProperty.call(lbRun.entry, "coop");
      return out;
    }, PAD_IDS.xbox);
    assert(r.n === 1 && !r.active && r.bound, "single player has a second player: " + JSON.stringify(r));
    assert(Math.abs(r.enemyHp - 1) < 1e-9 && r.boss, "single-player enemies / bosses were scaled: " + JSON.stringify(r));
    assert(r.pad.slots[0] === 0 && r.pad.state === "paused" && r.pad.seat === null && r.pad.n === 1 && r.pad.leave && r.pad.join, "a lone pad: " + JSON.stringify(r.pad));
    assert(r.run.state === "playing" && r.run.n === 1 && r.run.kills > 0 && r.run.maxAlive, "the single-player run: " + JSON.stringify(r.run));
    assert(!r.tags.length, "co-op HUD in single player: " + JSON.stringify(r.tags));
    assert(r.entry === false, "the leaderboard marked a single-player run as co-op");
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // ------------------------------------------------------- v3.2 IC art ----
  // Which frame each IC draws in each state (player = whoever is bound)
  const IC_FRAMES = () => {
    const p = player;
    const name = (f) => (f.sheet && f.sheet.src ? f.sheet.src.split("/").pop() : "?");
    const pick = (setup) => {
      Object.assign(p, { onGround: true, moving: false, frameX: 0, frameY: 2, facing: 1, fireAnim: 0, fireAnimMax: 0.24, lookUp: false, draw: null, releaseT: 0 }, setup);
      const f = heroFrame();
      return { sheet: name(f), row: f.row, fx: f.fx, fw: f.fw, fh: f.fh };
    };
    return {
      idle: pick({}),
      run: pick({ moving: true, frameX: 2 }),
      air: pick({ onGround: false, frameX: 1 }),
      left: pick({ facing: -1, frameY: 1 }),
      look: pick({ lookUp: true }),
      attack: p.char === "paine" ? pick({ draw: { t: 0.4, aim: { x: 1, y: 0 } } }) : pick({ fireAnim: 0.1 }),
      drawn: drawHeroSprite(p.x + p.w / 2, p.y + p.h, 0),
    };
  };

  await test("IC art: the 80x120 sheets, landings, 64px portraits and select busts load; every IC (and co-op player 2) draws from them, the old sheets are the fallback", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await page.waitForFunction(() => ["paine3", "painePortraits", "widow3", "tetsu3", "hackerman3", "hackermanAim", "chrome3", "flyer3", "drones3", "flyerPortraits", "sudoPortraits", "heroLanding3", "portraits3"].every((n) => isReady(IMG[n])), null, { timeout: 8000 });
    const files = await page.evaluate(() =>
      Promise.all(
        CHARACTER_ORDER.filter((id) => CHARACTERS[id].bust).map(
          (id) =>
            new Promise((done) => {
              const img = new Image();
              img.onload = () => done([id, img.naturalWidth, img.naturalHeight]);
              img.onerror = () => done([id, 0, 0]);
              img.src = CHARACTERS[id].bust;
            })
        )
      ).then((busts) => ({ busts, sizes: ["paine3", "painePortraits", "widow3", "tetsu3", "hackerman3", "hackermanAim", "chrome3", "flyer3", "drones3", "flyerPortraits", "sudoPortraits", "heroLanding3", "portraits3"].map((n) => [n, IMG[n].naturalWidth, IMG[n].naturalHeight]), portraits: portraitSheet() }))
    );
    // (v3.3: painted busts, tools/art_portraits.cjs; v3.4's Chrome and Flyer
    // have painted stand-ins until theirs are in: the v3.4 NEW ICs tests)
    assert(files.busts.length >= 3 && files.busts.every((b) => b[1] === 576 && b[2] === 720), "busts: " + JSON.stringify(files.busts));
    // (v3.3: Paine's sheet adds 18 aim rows, Tetsu's 4 rows of twin-katana swings;
    // the owner's Paine art: 29 rows of 112x144 frames, wide enough for her bow; v3.5: + 2 crouch rows;
    // v3.5.4 the owner's Sudo art: 21 rows of 112x144, rows 11-20 kept for aim rows;
    // v3.5.6 his aim sheet: 13 aims x 5 frames of 112x144, from tools/sudo_aim_rig.py)
    assert(JSON.stringify(files.sizes) === JSON.stringify([["paine3", 672, 4176], ["painePortraits", 320, 64], ["widow3", 480, 2880], ["tetsu3", 480, 1200], ["hackerman3", 672, 3024], ["hackermanAim", 560, 1872], ["chrome3", 672, 720], ["flyer3", 816, 1872], ["drones3", 240, 36], ["flyerPortraits", 320, 64], ["sudoPortraits", 320, 64], ["heroLanding3", 320, 600], ["portraits3", 320, 64]]), "sheets: " + JSON.stringify(files.sizes));
    assert(files.portraits[0] === "portraits3" && files.portraits[1] === 64, "portrait sheet: " + files.portraits);
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    const r = await page.evaluate((fn) => {
      const frames = new Function("return (" + fn + ")()");
      const out = {};
      for (const id of CHARACTER_ORDER) {
        player.char = id;
        out[id] = frames();
      }
      // the superhero landing uses the 80x120 landing sheet
      player.char = "tetsu";
      Object.assign(intro, { active: true, phase: "land", t: 0.3 });
      const land = heroFrame();
      out.landing = { sheet: land.sheet.src.split("/").pop(), row: land.row, fx: land.fx, fw: land.fw, fh: land.fh };
      intro.active = false;
      // a sheet that hasn't loaded: the old 32x48 sheet (and frame size) is used
      const keep = IMG.tetsu3;
      IMG.tetsu3 = new Image();
      out.fallback = frames();
      IMG.tetsu3 = keep;
      const keepP = IMG.portraits3;
      IMG.portraits3 = new Image();
      out.portraitFallback = portraitSheet();
      IMG.portraits3 = keepP;
      // the HUD (and its portrait) draws without errors
      render(performance.now() / 1000);
      return out;
    }, IC_FRAMES.toString());
    const sheets = { paine: "paine3.png", tetsu: "tetsu3.png", sudo: "hackerman3.png" };
    const sizes = { paine: [112, 144], tetsu: [80, 120], sudo: [112, 144] };
    for (const id of ["paine", "tetsu", "sudo"]) {
      const f = r[id];
      const all = [f.idle, f.run, f.air, f.left, f.look, f.attack];
      // (v3.5.6: Sudo's blast plays on his aim sheet)
      assert(all.every((x) => x.sheet === (x === f.attack && id === "sudo" ? "hackerman-aim.png" : sheets[id]) && x.fw === sizes[id][0] && x.fh === sizes[id][1]), `${id} sheet/frame size: ` + JSON.stringify(f));
      assert(f.idle.fx === 4 && f.idle.row === 2 && f.run.fx === 2 && f.air.fx === 5 && f.left.row === 1 && f.look.row === 3 && f.look.fx === 0, `${id} frames: ` + JSON.stringify(f));
      // (Paine's bow uses the aim row for the shot's angle: level, facing right = 15 + 4;
      // Sudo's aim sheet: its level row, 6)
      assert(f.attack.row === { paine: 19, tetsu: 5, sudo: 6 }[id] && f.attack.fx >= 0 && f.attack.fx <= 3 && f.drawn === true, `${id} attack: ` + JSON.stringify(f.attack));
    }
    assert(r.landing.sheet === "hero-landing3.png" && r.landing.row === 1 && r.landing.fx === 2 && r.landing.fw === 80 && r.landing.fh === 120, "landing: " + JSON.stringify(r.landing));
    assert(r.fallback.idle.sheet === "tetsu.png" && r.fallback.idle.fw === 32 && r.fallback.idle.fh === 48 && r.fallback.drawn === true, "fallback: " + JSON.stringify(r.fallback.idle));
    assert(r.portraitFallback[0] === "portraits2" && r.portraitFallback[1] === 48, "portrait fallback: " + r.portraitFallback);
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("IC art: co-op player 2 draws their own IC's 80x120 sheet next to player 1's", async () => {
    const { context, page, problems } = await coopRun({ p1: "paine", p2: "tetsu" });
    const r = await page.evaluate((fn) => {
      const frames = new Function("return (" + fn + ")()");
      const out = [];
      coop.players.forEach((c) =>
        withPlayer(c, () => {
          intro.active = false; // (player 2 may still be landing)
          out.push({ char: player.char, f: frames() });
        })
      );
      render(performance.now() / 1000); // both heroes, their outlines and the P2 panel
      return out;
    }, IC_FRAMES.toString());
    assert(r.length === 2 && r[0].char === "paine" && r[1].char === "tetsu", "players: " + JSON.stringify(r.map((x) => x.char)));
    assert(r[0].f.idle.sheet === "paine3.png" && r[1].f.idle.sheet === "tetsu3.png", "sheets: " + JSON.stringify(r.map((x) => x.f.idle)));
    assert(r.every((x) => x.f.idle.fw === (x.char === "paine" ? 112 : 80) && x.f.idle.fh === (x.char === "paine" ? 144 : 120) && x.f.drawn === true), "frame sizes: " + JSON.stringify(r.map((x) => x.f.idle)));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("IC art: Paine's bow follows the aim (up / forward / down, both facings): the drawn row turns with the angle and the arrow leaves from the drawn tip; an older sheet falls back to the level rows", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await page.waitForFunction(() => isReady(IMG.paine3), null, { timeout: 8000 });
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const p = player;
      const out = [];
      const random = Math.random;
      Math.random = () => 0.99;
      for (const facing of [1, -1]) {
        for (const deg of [-90, -45, 0, 45, 90]) {
          // the screen angle of the shot: straight up ... straight down, toward the facing
          const a = facing > 0 ? (deg * Math.PI) / 180 : Math.PI - (deg * Math.PI) / 180;
          Object.assign(p, { facing, onGround: true, vx: 0, vy: 0, sx: 1, sy: 1, fireAnim: 0, releaseT: 0, zapCd: 0, lookUp: false });
          p.draw = { t: stats.bow.draw * 0.9, aim: { x: Math.cos(a), y: Math.sin(a) } };
          p.fireAngle = a;
          const drawn = heroFrame();
          const glowAt = bowTip(a);
          p.draw = null;
          playerShots.length = 0;
          releaseArrows(Math.cos(a) * 600, Math.sin(a) * 600, false);
          const s = playerShots[0];
          const rel = heroFrame();
          const cx = p.x + p.w / 2;
          const feet = p.y + p.h;
          out.push({ facing, deg, row: drawn.row, fx: drawn.fx, relRow: rel.row, relFx: rel.fx, facingAfter: p.facing, shot: { x: s.x - cx, y: s.y - feet, angle: s.angle, vx: s.vx, vy: s.vy }, tip: glowAt && { x: glowAt.x - cx, y: glowAt.y - feet }, a });
        }
      }
      // an older sheet without the aim rows (a 480x720 stand-in): the level rows, the old spawn
      const keep = IMG.paine3;
      const old = document.createElement("canvas");
      old.width = 480;
      old.height = 720;
      IMG.paine3 = old;
      Object.assign(p, { facing: 1, fireAngle: -Math.PI / 4, draw: { t: 0.4, aim: { x: 1, y: -1 } } });
      const fallback = { row: heroFrame().row, tip: bowTip(-Math.PI / 4) };
      p.draw = null;
      playerShots.length = 0;
      releaseArrows(1, -1, false);
      const pc = centerOf(p);
      fallback.shot = { dx: playerShots[0].x - pc.x, dy: playerShots[0].y - (pc.y - 14) };
      IMG.paine3 = keep;
      Math.random = random;
      render(performance.now() / 1000);
      return { out, fallback, rows: CHARACTERS.paine.art.aim.rows };
    });
    const step = { "-90": 0, "-45": 2, 0: 4, 45: 6, 90: 8 };
    for (const o of r.out) {
      const want = r.rows[o.facing > 0 ? 1 : 0] + step[o.deg];
      assert(o.row === want && o.fx === 1, `drawing at ${o.deg} (facing ${o.facing}): row ${o.row} fx ${o.fx}, want row ${want} fx 1`);
      assert(o.relRow === want && o.relFx === 2 && o.facingAfter === o.facing, `release at ${o.deg} (facing ${o.facing}): ` + JSON.stringify(o));
      assert(o.tip && Math.abs(o.shot.x - o.tip.x) < 0.01 && Math.abs(o.shot.y - o.tip.y) < 0.01, `the arrow leaves from the drawn tip at ${o.deg}: ` + JSON.stringify(o));
      const off = (x, y) => Math.abs(Math.atan2(Math.sin(x - y), Math.cos(x - y))); // (angles wrap)
      assert(off(o.shot.angle, o.a) < 1e-6 && off(Math.atan2(o.shot.vy, o.shot.vx), o.a) < 1e-6, `the arrow flies along the aim at ${o.deg}: ` + JSON.stringify(o));
    }
    const at = (facing, deg) => r.out.find((o) => o.facing === facing && o.deg === deg).tip;
    for (const facing of [1, -1]) {
      // up is high, down is low, forward is in front of her
      assert(at(facing, -90).y < at(facing, 0).y && at(facing, 0).y < at(facing, 90).y, "tips by height: " + JSON.stringify([-90, 0, 90].map((d) => at(facing, d))));
      assert(at(facing, 0).x * facing > 20, "the level tip is in front of her: " + JSON.stringify(at(facing, 0)));
    }
    for (const deg of [-90, -45, 0, 45, 90]) {
      const a = at(1, deg);
      const b = at(-1, deg);
      assert(Math.abs(a.x + b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01, `facing left mirrors facing right at ${deg}: ` + JSON.stringify([a, b]));
    }
    assert(r.fallback.row === 5 && r.fallback.tip === null, "fallback frame: " + JSON.stringify(r.fallback));
    assert(Math.abs(r.fallback.shot.dx - 40 * Math.SQRT1_2) < 0.01 && Math.abs(r.fallback.shot.dy + 40 * Math.SQRT1_2) < 0.01, "fallback spawn: " + JSON.stringify(r.fallback.shot));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("Paine art states: portraits switch for aim, Flame On, low health, heavy hits and victory; heavy damage cancels a bow draw", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    await page.waitForFunction(() => isReady(IMG.paine3) && isReady(IMG.painePortraits), null, { timeout: 8000 });
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const p = player;
      const max = stats.maxHp;
      const state = (hp, patch = {}, won = false) => faceIndex(Object.assign({ char: "paine", hp, draw: null, releaseT: 0, hurtAnimT: 0, flamePortraitT: 0 }, patch), max, won);
      const out = {
        default: state(max),
        aiming: state(max, { draw: { t: 0.2 } }),
        flame: state(max, { flamePortraitT: 0.2 }),
        lowHp: state(max * 0.3),
        aboveLowHp: state(max * 0.301),
        hit: state(max, { hurtAnimT: 0.2 }),
        victory: state(max, {}, true),
      };
      p.hp = max;
      p.invuln = 0;
      p.draw = { t: 0.2, aim: { x: 1, y: 0 } };
      input.shots.push({ x: p.x + 300, y: p.y });
      out.heavyAccepted = hurtPlayer(40, p.x - 100, p.y, null);
      out.heavy = { draw: p.draw, queuedShots: input.shots.length, timer: p.hurtAnimT, portrait: faceIndex(p, max) };
      p.invuln = 0;
      p.hurtAnimT = 0;
      hurtPlayer(32, p.x - 100, p.y, null);
      out.lightTimer = p.hurtAnimT;
      p.invuln = 0;
      flameOn(stats.heatwave.damage);
      out.flameEffect = { timer: p.flamePortraitT, invuln: p.invuln, slowmo: game.slowmo && { time: game.slowmo.time, scale: game.slowmo.scale }, row: heroFrame().row };
      game.state = "over";
      game.won = true;
      out.victoryRow = heroFrame().row;
      return out;
    });
    assert(r.default === 0 && r.aiming === 1 && r.flame === 2 && r.lowHp === 3 && r.aboveLowHp === 0 && r.hit === 3 && r.victory === 4, "portrait state mapping: " + JSON.stringify(r));
    assert(r.heavyAccepted && r.heavy.draw === null && r.heavy.queuedShots === 0 && r.heavy.timer === 0.625 && r.heavy.portrait === 3, "heavy hit feedback / bow interrupt: " + JSON.stringify(r.heavy));
    assert(r.lightTimer === 0, "a hit below 25 effective HP showed a heavy-hit reaction: " + r.lightTimer);
    assert(r.flameEffect.timer === 0.35 && r.flameEffect.invuln === 0.15 && r.flameEffect.slowmo.time === 0.35 && r.flameEffect.row === 24, "Flame On presentation: " + JSON.stringify(r.flameEffect));
    assert(r.victoryRow === 26, "victory animation row: " + r.victoryRow);
    await page.evaluate(() => {
      settings.character = "paine";
      game.state = "playing";
      game.won = false;
      win();
      game.overTime = 1;
      showGameOver();
    });
    const winArt = await page.evaluate(() => ({ hidden: victoryArtEl.hidden, src: victoryArtEl.getAttribute("src"), loaded: victoryArtEl.complete && victoryArtEl.naturalWidth > 0 }));
    assert(!winArt.hidden && winArt.src === "img/paine/paine-victory.webp" && winArt.loaded, "Paine win art: " + JSON.stringify(winArt));
    await page.evaluate(() => {
      coop.players.forEach((ctx) => (ctx.player.char = "tetsu"));
      showGameOver();
    });
    assert(await page.evaluate(() => victoryArtEl.hidden), "Paine's victory art appeared for a non-Paine win");
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // ------------------------------------------------ The art pipeline ----
  // tools/art_import.cjs turns art/<category>/<id>/spec.json + source/ images
  // into the game's images (art/SPEC.txt). Paine's art goes through it.
  const artImport = (...args) => {
    const r = require("child_process").spawnSync(process.execPath, [path.join(ROOT, "tools/art_import.cjs"), "--json", ...args], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
    return { status: r.status, reports: JSON.parse(r.stdout.slice(r.stdout.indexOf("["))), stderr: r.stderr };
  };

  await test("Art pipeline: --check validates Paine's spec (her 8 sources present and the 4 bow sheets planned, 6 outputs, the code fields) and the roundtrip rebuilds every output from fake sources", async () => {
    const check = artImport("--check", "art/characters/paine");
    const c = check.reports[0];
    assert(check.status === 0 && c.ok && !c.errors.length, "check: " + JSON.stringify(c));
    // v3.5: the bow sheets (BRIEF.txt BOW AIMS) may not be painted yet: their rows stand in ("else")
    const planned = ["aim-up.png", "aim-down.png", "actions.png", "air-aim.png"];
    const sources = c.lines.filter((l) => l.includes("source/"));
    assert(sources.length === 12 && sources.filter((l) => /present/.test(l)).length >= 8 && sources.every((l) => /present/.test(l) || planned.some((f) => l.includes("source/" + f))), "sources: " + JSON.stringify(sources));
    assert(["img/paine/paine3.png", "img/hero-landing3.png", "img/paine/paine-portraits.png", "img/paine/paine-bust.webp", "img/paine/paine-victory.webp"].every((f) => c.lines.some((l) => l.includes("-> " + f) && /exists/.test(l))) && c.lines.some((l) => l.includes("-> img/paine/paine3-air.png")), "outputs: " + JSON.stringify(c.lines));
    assert(["art.aim.tip", "art.aim.draw", "art.fx.bow", "art.crouch.tip", "art.crouch.draw", "art.air.aim.tip", "art.air.aim.draw", "bustFace"].every((f) => c.lines.some((l) => l.includes("code: CHARACTERS.paine." + f))), "code fields: " + JSON.stringify(c.lines));
    // a broken spec is refused with reasons, not a crash
    const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "art-spec-"));
    fs.writeFileSync(path.join(tmp, "spec.json"), JSON.stringify({ sources: { s: { file: "s.png", size: [100, 100], grid: [2, 1] } }, outputs: [{ file: "img/x.png", type: "sheet", size: [80, 120], frame: [80, 120], region: [0, 0, 80, 120], png: { colors: 64 }, rows: [{ row: 0, from: "s", src: 0, cols: [3] }] }] }));
    const bad = artImport("--check", tmp).reports[0];
    fs.rmSync(tmp, { recursive: true, force: true });
    assert(!bad.ok && bad.errors.some((e) => /scale/.test(e)) && bad.errors.some((e) => /no cell/.test(e)) && bad.errors.some((e) => /lossless/.test(e)), "a bad spec: " + JSON.stringify(bad.errors));
    const trip = artImport("--roundtrip", "art/characters/paine");
    const t = trip.reports[0];
    assert(trip.status === 0 && t.ok && t.results.length === 33 && t.results.every((l) => l.startsWith("ok")), "roundtrip: " + JSON.stringify(t.results || t)); // 29 sheet rows, her landing row, 3 portrait outputs
  });

  await test("Art pipeline: importing Paine's sources reproduces the committed sheets exactly (her landing row is the new art; the other landing rows untouched)", async () => {
    const out = fs.mkdtempSync(path.join(require("os").tmpdir(), "art-import-"));
    const run = artImport("--out", out, "art/characters/paine");
    const r = run.reports[0];
    const { decodePNG } = require(path.join(ROOT, "tools/art_import.cjs"));
    const same = (file) => {
      const a = decodePNG(fs.readFileSync(path.join(ROOT, file)));
      const b = decodePNG(fs.readFileSync(path.join(out, file)));
      return a.w === b.w && a.h === b.h && Buffer.from(a.data).equals(Buffer.from(b.data));
    };
    const files = ["img/paine/paine3.png", "img/paine/paine-portraits.png", "img/hero-landing3.png"];
    const results = files.map((f) => [f, same(f)]);
    // the landing sheet: Paine's row is hers (painted, many colours), v3.5.4 Sudo's row 2 too (his
    // import), the other ICs' rows are their pixel art
    const land = decodePNG(fs.readFileSync(path.join(ROOT, "img/hero-landing3.png")));
    const colours = (row) => {
      const set = new Set();
      for (let y = row * 120; y < row * 120 + 120; y++) for (let x = 0; x < 320; x++) {
        const i = (y * 320 + x) * 4;
        if (land.data[i + 3] === 255) set.add((land.data[i] << 16) | (land.data[i + 1] << 8) | land.data[i + 2]);
      }
      return set.size;
    };
    fs.rmSync(out, { recursive: true, force: true });
    assert(run.status === 0 && r.ok && r.written.length === 5, "import: " + JSON.stringify(r));
    assert(results.every(([, s]) => s), "the committed images differ from the importer's: " + JSON.stringify(results));
    const counts = [0, 1, 2, 3, 4].map(colours);
    assert(counts[0] > 1500 && counts[2] > 1500 && [1, 3, 4].every((i) => counts[i] < 400), "landing rows (colours): " + JSON.stringify(counts));
  });

  await test("Art pipeline: templates mark the output frames, anchors and cell modes (centred, cut, panel, a front view, a key-aware height bar, labels apart); optional sources are skipped, keepOriginal saves today's file, and the roundtrip pads widened frames", async () => {
    const A = require(path.join(ROOT, "tools/art_import.cjs"));
    const ops = (dir, source) => {
      const spec = A.loadSpec(path.join(ROOT, dir));
      return A.templateList(spec, spec.sources[source]);
    };
    const texts = (list) => list.filter((o) => o.op === "text").map((o) => o.text);
    // the Rate Limiter: a front view (no facing arrow), its frame box (80x160 at 3 source px each), its anchors
    const rl = ops("art/enemies/ratelimiter", "walk");
    const ground = 896 * 0.92;
    const frameBox = rl.find((o) => o.op === "stroke" && Math.abs(o.rect[0] - (150 - 120)) < 0.01 && Math.abs(o.rect[1] - (ground - 480)) < 0.01 && o.rect[2] === 240 && o.rect[3] === 480);
    assert(!rl.some((o) => o.op === "arrow") && frameBox && ["orb", "field"].every((n) => texts(rl).includes(n)) && texts(rl).includes("ratelimiter.png 80x160"), "Rate Limiter template: " + JSON.stringify({ arrows: rl.filter((o) => o.op === "arrow").length, box: !!frameBox, texts: texts(rl).slice(0, 12) }));
    // modes: a flyer centred on its cross, the billboard cut by its frame, the cards whole panels
    const bomber = texts(ops("art/enemies/bomber", "hover"));
    const board = texts(ops("art/npcs/billboard-hologram", "billboard"));
    const cards = ops("art/ui/cards", "warm");
    assert(bomber.includes("CENTRED: on the cross") && !bomber.some((t) => /AIR/.test(t)), "bomber: " + JSON.stringify(bomber.slice(0, 6)));
    assert(board.includes("CUT: the frame ends at the line") && board.includes("lips"), "billboard: " + JSON.stringify(board.slice(0, 6)));
    assert(texts(cards).includes("PANEL: the whole picture") && !cards.some((o) => o.op === "arrow" || (o.op === "line" && o.width === 3)), "cards: no ground line, height bar or arrow");
    // the height bar on Sudo's magenta key is not red; Paine's slate keeps it red
    const bar = (list) => list.find((o) => o.op === "line" && o.width === 3).color;
    assert(!bar(ops("art/characters/sudo", "movement")).startsWith("rgba(255,36,87") && bar(ops("art/characters/paine", "movement")).startsWith("rgba(255,36,87"), "height bar colours");
    // two crops of the same square: their labels apart
    const crops = ops("art/characters/flyer", "portrait-default").filter((o) => o.op === "text" && /this box/.test(o.text));
    assert(crops.length >= 2 && crops.every((a, i) => crops.every((b, j) => i === j || Math.abs(a.at[1] - b.at[1]) >= a.size || Math.abs(a.at[0] - b.at[0]) > 200)), "crop labels overprint: " + JSON.stringify(crops.map((o) => o.at)));
    // an optional source that isn't there: its frames are skipped; keepOriginal saves today's file first
    const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "art-opt-"));
    const out = path.join(tmp, "out");
    const sheet = { w: 200, h: 100, data: new Uint8Array(200 * 100 * 4) };
    for (let p = 0; p < 200 * 100; p++) {
      const x = p % 200;
      const y = Math.floor(p / 200);
      const body = y >= 30 && y < 92 && (Math.abs(x - 50) < 12 || Math.abs(x - 150) < 12);
      sheet.data.set(body ? [40, 44, 60, 255] : [0, 177, 64, 255], p * 4);
    }
    fs.writeFileSync(path.join(tmp, "a.png"), A.encodePNG(sheet));
    fs.writeFileSync(path.join(tmp, "spec.json"), JSON.stringify({
      background: "#00b140",
      sources: {
        a: { file: "a.png", size: [200, 100], grid: [2, 1], baseline: 0.92, scale: { sourcePx: 2 } },
        b: { file: "b.png", size: [200, 100], grid: [2, 1], baseline: 0.92, scale: { sourcePx: 2 }, optional: true },
      },
      outputs: [{ file: "img/__art_test.png", type: "sheet", size: [120, 40], frame: [40, 40], baseline: 38, keepOriginal: true, rows: [{ row: 0, frames: [{ from: "a", cell: [0, 0] }, { from: "a", cell: [0, 1] }, { from: "b", cell: [0, 0] }] }] }],
    }));
    fs.mkdirSync(path.join(out, "img"), { recursive: true });
    const seed = A.encodePNG({ w: 1, h: 1, data: new Uint8Array([255, 0, 0, 255]) });
    fs.writeFileSync(path.join(out, "img/__art_test.png"), seed);
    const run = await A.runImport(A.loadSpec(tmp), { out });
    const made = A.decodePNG(fs.readFileSync(path.join(out, "img/__art_test.png")));
    const alphaIn = (x0) => {
      let n = 0;
      for (let y = 0; y < 40; y++) for (let x = x0; x < x0 + 40; x++) n += made.data[(y * 120 + x) * 4 + 3] > 0;
      return n;
    };
    const kept = fs.existsSync(path.join(out, "original/__art_test.png")) && fs.readFileSync(path.join(out, "original/__art_test.png")).equals(seed);
    fs.rmSync(tmp, { recursive: true, force: true });
    assert(run.ok && run.notes.some((n) => /skipped/.test(n)) && alphaIn(0) > 100 && alphaIn(40) > 100 && alphaIn(80) === 0, "optional source: " + JSON.stringify({ ok: run.ok, error: run.error, notes: run.notes, a: alphaIn(0), b: alphaIn(80) }));
    assert(kept && run.notes.some((n) => /kept the original/.test(n)), "keepOriginal: " + JSON.stringify(run.notes));
    // the Overseer's frames grew sideways (64x96 x2.5 -> 176x240): the roundtrip pads today's and compares
    const trip = await A.runRoundtrip(A.loadSpec(path.join(ROOT, "art/bosses/overseer")), {});
    await A.closeBrowser();
    assert(!trip.error && trip.results.length === 1 && trip.notes.some((n) => /padded to 176x240/.test(n)), "padded roundtrip: " + JSON.stringify(trip));
  });

  await test('Art pipeline: the roundtrip names a planned layout instead of failing it: with "today" it compares the rows today\'s sheet has (Tetsu\'s 80x120 rows 0-9 on the new 112x144 grid) and lists the rest; without it, a note; a wrong "today" still fails', async () => {
    const A = require(path.join(ROOT, "tools/art_import.cjs"));
    const dir = path.join(ROOT, "art/characters/tetsu");
    // v3.5: img/tetsu3.png is 480x1200 today (10 rows of 80x120); the spec plans 672x2160 (15 rows of 112x144)
    const trip = await A.runRoundtrip(A.loadSpec(dir), {});
    const rows = (trip.results || []).filter((l) => l.includes("img/tetsu3.png row "));
    assert(trip.ok && !trip.error && rows.length === 10 && rows.every((l, i) => l.startsWith("ok") && l.includes(`row ${i}:`)), "Tetsu's rows 0-9: " + JSON.stringify(trip.results || trip));
    assert((trip.planned || []).join() === "img/tetsu3.png rows 10-14 (actions)" && trip.notes.some((n) => n.includes("rows 0-9 compared") && n.includes("rows 10-14 (actions) planned")), "Tetsu's planned rows: " + JSON.stringify({ planned: trip.planned, notes: trip.notes }));
    // the rows it compares are compared: today's frames placed 15 px low don't come back
    const off = A.loadSpec(dir);
    off.outputs[0].today = { ...off.outputs[0].today, baseline: 100 };
    const offTrip = await A.runRoundtrip(off, {});
    await A.closeBrowser();
    assert(!offTrip.ok && (offTrip.results || []).some((l) => l.startsWith("FAIL img/tetsu3.png row ")), 'a wrong "today" baseline: ' + JSON.stringify(offTrip.results || offTrip));
    // without "today" no rule maps 480x1200 onto 672x2160: a note, not a failure, and the run's last line names it
    const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "art-planned-"));
    const json = JSON.parse(fs.readFileSync(path.join(dir, "spec.json"), "utf8"));
    delete json.outputs[0].today;
    json.outputs = [json.outputs[0]];
    delete json.code;
    fs.writeFileSync(path.join(tmp, "spec.json"), JSON.stringify(json));
    const run = require("child_process").spawnSync(process.execPath, [path.join(ROOT, "tools/art_import.cjs"), "--roundtrip", tmp], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
    const lines = run.stdout.trim().split("\n");
    // a malformed "today" is a spec error
    json.outputs[0].today = { frame: [80] };
    fs.writeFileSync(path.join(tmp, "spec.json"), JSON.stringify(json));
    const bad = A.loadSpec(tmp);
    fs.rmSync(tmp, { recursive: true, force: true });
    assert(run.status === 0 && lines.some((l) => l.includes("note: img/tetsu3.png is 480x1200 today, the spec plans 672x2160: a planned layout, not comparable until the new art lands")) && lines.includes("all 1 ok"), "without today: " + run.stdout + run.stderr);
    assert(/^planned layouts, not compared until the new art lands: .*art-planned-\w+ \(img\/tetsu3\.png\)$/.test(lines[lines.length - 1]), "the last line: " + lines[lines.length - 1]);
    assert(bad.errors.some((e) => e.includes('"today"')), 'a malformed "today": ' + JSON.stringify(bad.errors));
  });

  await test('Art pipeline: a row\'s "else" stands in while its own source is missing (the import says so), the new source takes over once it exists; the templates box both, and --check refuses a malformed one', async () => {
    const A = require(path.join(ROOT, "tools/art_import.cjs"));
    const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "art-else-"));
    const out = path.join(tmp, "out");
    // a 2-cell sheet on the green key, one figure per cell, each its own colour
    const sheetOf = (colours) => {
      const img = { w: 200, h: 100, data: new Uint8Array(200 * 100 * 4) };
      for (let p = 0; p < 200 * 100; p++) {
        const x = p % 200;
        const y = Math.floor(p / 200);
        const cell = x < 100 ? 0 : 1;
        const body = y >= 30 && y < 92 && Math.abs(x - (cell ? 150 : 50)) < 12;
        img.data.set(body ? colours[cell] : [0, 177, 64, 255], p * 4);
      }
      return A.encodePNG(img);
    };
    const DARK = [40, 44, 60, 255];
    const RED = [200, 40, 40, 255];
    const BLUE = [40, 40, 200, 255];
    fs.writeFileSync(path.join(tmp, "a.png"), sheetOf([DARK, RED]));
    const specWith = (rowElse) => ({
      background: "#00b140",
      sources: {
        a: { file: "a.png", size: [200, 100], grid: [2, 1], baseline: 0.92, scale: { sourcePx: 2 } },
        b: { file: "b.png", size: [200, 100], grid: [2, 1], baseline: 0.92, scale: { sourcePx: 2 } },
      },
      outputs: [{ file: "img/__art_else.png", type: "sheet", size: [80, 40], frame: [40, 40], baseline: 38, rows: [{ row: 0, from: "b", src: 0, cols: [0, 1], else: rowElse }] }],
    });
    fs.writeFileSync(path.join(tmp, "spec.json"), JSON.stringify(specWith({ from: "a", src: 0, cols: [1, 0] })));
    // the colour that fills each of the 2 frames written
    const fills = () => {
      const img = A.decodePNG(fs.readFileSync(path.join(out, "img/__art_else.png")));
      return [0, 1].map((f) => {
        const n = { dark: 0, red: 0, blue: 0 };
        for (let y = 0; y < 40; y++) {
          for (let x = f * 40; x < f * 40 + 40; x++) {
            const i = (y * 80 + x) * 4;
            if (img.data[i + 3] < 255) continue;
            const [r, g, b] = [img.data[i], img.data[i + 1], img.data[i + 2]];
            if (r > 150 && g < 80 && b < 80) n.red++;
            else if (b > 150 && r < 80 && g < 80) n.blue++;
            else if (r < 70 && g < 70 && b < 90) n.dark++;
          }
        }
        return Object.keys(n).reduce((best, k) => (n[k] > n[best] ? k : best));
      });
    };
    const before = await A.runImport(A.loadSpec(tmp), { out });
    const standIn = before.ok ? fills() : [];
    const spec = A.loadSpec(tmp);
    const boxes = A.templateList(spec, spec.sources.a).filter((o) => o.op === "text" && /__art_else\.png/.test(o.text)).length;
    fs.writeFileSync(path.join(tmp, "b.png"), sheetOf([BLUE, BLUE]));
    const after = await A.runImport(A.loadSpec(tmp), { out });
    const real = after.ok ? fills() : [];
    fs.writeFileSync(path.join(tmp, "spec.json"), JSON.stringify(specWith(5)));
    const bad = artImport("--check", tmp).reports[0];
    fs.rmSync(tmp, { recursive: true, force: true });
    await A.closeBrowser();
    assert(before.ok && before.notes.some((n) => n.includes('rows 0 use their "else" frames (no source/b.png yet)')) && standIn.join() === "red,dark", "the stand-in: " + JSON.stringify({ ok: before.ok, error: before.error, notes: before.notes, standIn }));
    assert(after.ok && !after.notes.some((n) => n.includes('"else"')) && real.join() === "blue,blue", "the new source: " + JSON.stringify({ ok: after.ok, error: after.error, notes: after.notes, real }));
    assert(boxes > 0, "the template of the else source marks the frames it still feeds");
    assert(!bad.ok && bad.errors.some((e) => e.includes('"else"')), "a malformed else: " + JSON.stringify(bad.errors));
  });

  await test("Paine art: every aim row's arrow leaves from the arrowhead drawn in it (tip and draw anchors on the art, both facings)", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    await page.waitForFunction(() => isReady(IMG.paine3), null, { timeout: 8000 });
    const r = await page.evaluate(() => {
      const art = CHARACTERS.paine.art;
      const img = IMG.paine3;
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height).data;
      const baseline = art.fh - 5; // (drawHeroSprite: soles 5 px above the frame's bottom)
      // the glowing arrowhead: a bright red pixel within 3 px of the anchor
      const arrowheadAt = (row, col, a, mirror) => {
        const cx = col * art.fw + art.fw / 2 + (mirror ? -a[0] : a[0]);
        const cy = row * art.fh + baseline + a[1];
        for (let dy = -3; dy <= 3; dy++) {
          for (let dx = -3; dx <= 3; dx++) {
            const x = Math.floor(cx + dx);
            const y = Math.floor(cy + dy);
            const i = (y * c.width + x) * 4;
            if (px[i + 3] > 150 && px[i] > 150 && px[i] > px[i + 1] * 1.5 && px[i] > px[i + 2] * 1.2) return true;
          }
        }
        return false;
      };
      const out = [];
      for (let k = 0; k < art.aim.n; k++) {
        out.push({
          k,
          tipRight: arrowheadAt(art.aim.rows[1] + k, 1, art.aim.tip[k], false),
          tipLeft: arrowheadAt(art.aim.rows[0] + k, 1, art.aim.tip[k], true),
          drawRight: arrowheadAt(art.aim.rows[1] + k, 0, art.aim.draw[k], false),
          drawLeft: arrowheadAt(art.aim.rows[0] + k, 0, art.aim.draw[k], true),
        });
      }
      // fx.bow (the spot without aim rows) is the level tip
      return { out, bow: art.fx.bow, level: art.aim.tip[4] };
    });
    const bad = r.out.filter((o) => !(o.tipRight && o.tipLeft && o.drawRight && o.drawLeft));
    assert(!bad.length, "anchors off the drawn arrowhead: " + JSON.stringify(bad));
    assert(r.bow[0] === r.level[0] && r.bow[1] === r.level[1], "fx.bow is not the level tip: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("Paine art: Flame On, heavy-hit and victory frames mirror when she faces left; her landing row is mirrored too", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    await page.waitForFunction(() => isReady(IMG.paine3) && isReady(IMG.heroLanding3), null, { timeout: 8000 });
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const p = player;
      const calls = [];
      const df = drawFrame;
      drawFrame = (img, sx, sy, sw, sh, dx, dy, dw, dh, tint, flip) => {
        calls.push({ row: sy / sh, flip: !!flip });
        return df(img, sx, sy, sw, sh, dx, dy, dw, dh, tint, flip);
      };
      const out = {};
      try {
        const states = {
          flame: () => (p.flamePortraitT = 0.2),
          hurt: () => ((p.flamePortraitT = 0), (p.hurtAnimT = 0.4)),
          victory: () => ((p.hurtAnimT = 0), (game.state = "over"), (game.won = true), (game.overTime = 0.3)),
          landing: () => ((game.state = "playing"), (game.won = false), Object.assign(intro, { active: true, phase: "land", t: 0.3 })),
        };
        for (const [name, set] of Object.entries(states)) {
          for (const facing of [1, -1]) {
            Object.assign(p, { facing, draw: null, releaseT: 0 });
            set();
            calls.length = 0;
            const f = heroFrame();
            drawHeroSprite(p.x + p.w / 2, p.y + p.h, 0);
            out[`${name}${facing}`] = { row: f.row, flip: !!f.flip, drawn: calls[0] };
          }
        }
        intro.active = false;
      } finally {
        drawFrame = df;
      }
      return out;
    });
    for (const [name, row] of [["flame", 24], ["hurt", 25], ["victory", 26], ["landing", 0]]) {
      const right = r[name + "1"];
      const left = r[name + "-1"];
      assert(right.row === row && left.row === row && !right.flip && left.flip && right.drawn && !right.drawn.flip && left.drawn && left.drawn.flip, `${name}: ` + JSON.stringify([right, left]));
    }
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("Paine art: her opaque painted bust fills the select stage (desktop, 720p, phone) and the co-op card, with her face in view; the tiles and the DATABASE crop her face", async () => {
    const spec = JSON.parse(fs.readFileSync(path.join(ROOT, "art/characters/paine/spec.json"), "utf8"));
    for (const [name, opts] of [["desktop", { viewport: { width: 1920, height: 1080 } }], ["720p", desktop], ["phone", devices["iPhone 13"]]]) {
      const { context, page, problems } = await open(browser, url, opts);
      await page.waitForFunction(() => document.querySelector(".cs-art .cs-bust") && document.querySelector(".cs-art .cs-bust").complete, null, { timeout: 8000 });
      const r = await page.evaluate(async () => {
        const at = (id) => {
          document.querySelector(`.char-card[data-ic="${id}"]`).focus();
          renderStage(true);
          fitStageArt();
          const frame = document.querySelector(".cs-art");
          const art = frame.querySelector(".cs-bust");
          const f = frame.getBoundingClientRect();
          const b = art.getBoundingClientRect();
          const inner = { l: f.left + frame.clientLeft, t: f.top + frame.clientTop, w: frame.clientWidth, h: frame.clientHeight };
          const face = CHARACTERS[id].bustFace;
          return {
            opaque: art.classList.contains("cs-opaque"),
            covers: b.left <= inner.l + 0.5 && b.top <= inner.t + 0.5 && b.right >= inner.l + inner.w - 0.5 && b.bottom >= inner.t + inner.h - 0.5,
            // the face square's centre inside the frame
            faceIn: (() => {
              const x = b.left + (face[0] + face[2] / 2) * b.width;
              const y = b.top + face[1] * b.height + (face[2] * b.width) / 2;
              return x > inner.l && x < inner.l + inner.w && y > inner.t && y < inner.t + inner.h * 0.6;
            })(),
            src: art.currentSrc.split("/").pop(),
          };
        };
        const paine = at("paine");
        await new Promise((r) => setTimeout(r, 300));
        const tetsu = at("tetsu");
        // the co-op join card: drawJoinArt covers its box
        let drawn = null;
        const draw = ctx.drawImage;
        ctx.drawImage = (img, x, y, w, h) => (drawn = { x, y, w, h });
        const art = icBustArt("paine");
        drawJoinArt(art, 100, 50, 260, 340);
        ctx.drawImage = draw;
        const card = drawn && drawn.x <= 100 && drawn.y <= 50 && drawn.x + drawn.w >= 360 && drawn.y + drawn.h >= 390;
        return { paine, tetsu, card, cardOpaque: art.opaque, face: CHARACTERS.paine.bustFace };
      });
      assert(r.paine.opaque && r.paine.covers && r.paine.faceIn && r.paine.src === "paine-bust.webp", `${name}: Paine's bust does not fill the stage: ` + JSON.stringify(r.paine));
      assert(!r.tetsu.opaque, `${name}: a cut-out bust was laid out as a painting: ` + JSON.stringify(r.tetsu));
      assert(r.card && r.cardOpaque, `${name}: the co-op card: ` + JSON.stringify(r));
      // the face square (tiles, DATABASE): the spec's face box, through the bust's crop
      const f = spec.sources["portrait-default"].anchors.face;
      const s = 576 / 896; // (cover: as wide as the bust, cropped at the bottom)
      const want = [(f[0] * s) / 576, (f[1] * s) / 720, ((f[2] - f[0]) * s) / 576];
      assert(r.face.every((v, i) => Math.abs(v - want[i]) < 0.005), `${name}: bustFace ${JSON.stringify(r.face)} is not the spec's face box ${JSON.stringify(want)}`);
      assert(!problems.length, problems.join("; "));
      await context.close();
    }
  });

  await test("IC art: Tetsu's twin katanas: the combo alternates blades (each with its rows), the finisher swings both and draws both blades' arcs; the dash has its own pose; a short sheet falls back", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await page.waitForFunction(() => isReady(IMG.tetsu3), null, { timeout: 8000 });
    await startRun(page, { settings: { character: "tetsu", autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const p = player;
      const out = [];
      const origArc = ctx.arc;
      for (const facing of [1, -1]) {
        p.combo = 0;
        for (let i = 0; i < stats.blade.finisherEvery; i++) {
          slashFx.length = 0;
          Object.assign(p, { facing, fireAnim: 0, zapCd: 0 });
          bladeSwing(facing > 0 ? 0 : Math.PI);
          const f = heroFrame();
          const s = slashFx[0];
          updateHeroFx(0.09); // mid-sweep
          let arcs = 0; // count the arcs the slash draws
          ctx.arc = function (...args) {
            arcs++;
            return origArc.apply(this, args);
          };
          drawHeroFx(0);
          ctx.arc = origArc;
          out.push({ facing, swing: p.swing, row: f.row, fx: f.fx, blade: s.blade, arcs, parts: slashArcs(s).map((c) => ({ from: c.from, dir: c.dir })) });
        }
      }
      // the Iaido Dash pose
      Object.assign(p, { facing: 1, fireAnim: 0, heat: 100, specialCd: 0, dash: null });
      input.specialQueued = true;
      update(1 / 60);
      const dash = p.dash ? heroFrame() : null;
      // a sheet without the swing rows: every swing uses the level attack rows
      const keep = IMG.tetsu3;
      const old = document.createElement("canvas");
      old.width = 480;
      old.height = 720;
      IMG.tetsu3 = old;
      Object.assign(p, { dash: null, swing: 2, fireAnim: 0.1, fireAnimMax: 0.32 });
      const fallback = heroFrame().row;
      IMG.tetsu3 = keep;
      render(performance.now() / 1000);
      return { out, dash: dash && { row: dash.row, fx: dash.fx }, fallback, art: CHARACTERS.tetsu.art.swing };
    });
    assert(r.out.length === 6, "swings: " + JSON.stringify(r.out));
    for (const o of r.out) {
      const k = r.out.filter((x) => x.facing === o.facing).indexOf(o);
      assert(o.swing === k && o.blade === k && o.row === r.art.rows[k][o.facing > 0 ? 1 : 0] && o.fx === 0, "rows per blade: " + JSON.stringify(o));
    }
    const right = r.out.filter((o) => o.facing > 0);
    const left = r.out.filter((o) => o.facing < 0);
    // the main blade cuts down, the off-hand blade rises: opposite sweeps; facing left mirrors
    assert(right[0].parts.length === 1 && right[1].parts.length === 1 && right[0].parts[0].dir === -right[1].parts[0].dir, "combo sweeps: " + JSON.stringify(right));
    assert(left[0].parts[0].dir === -right[0].parts[0].dir, "facing left mirrors the sweep: " + JSON.stringify([left[0], right[0]]));
    // the finisher: both blades, two arcs half a turn apart, twice the strokes of a single swing
    for (const fin of [right[2], left[2]]) {
      const [a, b] = fin.parts;
      const apart = Math.abs(Math.atan2(Math.sin(b.from - a.from), Math.cos(b.from - a.from)));
      assert(fin.parts.length === 2 && Math.abs(apart - Math.PI) < 1e-6 && a.dir === b.dir, "finisher arcs: " + JSON.stringify(fin));
      assert(fin.arcs === 2 * right[0].arcs && right[0].arcs > 0, "the finisher draws both blades' arcs: " + JSON.stringify(r.out.map((o) => o.arcs)));
    }
    assert(r.dash && r.dash.row === r.art.rows[0][1] && r.dash.fx === r.art.dash, "dash pose: " + JSON.stringify(r.dash));
    assert(r.fallback === 5, "fallback row: " + r.fallback);
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("IC art: Sudo's EMP Blaster: muzzle anchors per attack frame, mirrored with the facing (heroAnchor)", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await page.waitForFunction(() => isReady(IMG.hackerman3), null, { timeout: 8000 });
    await startRun(page, { settings: { character: "sudo", autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const p = player;
      const fx = CHARACTERS.sudo.art.fx;
      Object.assign(p, { facing: 1, onGround: true, vx: 0, vy: 0, sx: 1, sy: 1, fireAngle: Math.PI / 2 }); // (aimed down: no recoil kick)
      const cx = p.x + p.w / 2;
      const feet = p.y + p.h;
      const rel = (q) => q && [Math.round((q.x - cx) * 10) / 10, Math.round((q.y - feet) * 10) / 10];
      startAttackAnim(0.26);
      const first = rel(heroAnchor("muzzle"));
      p.fireAnim = 0.26 * 0.4; // the pump frame
      const pump = rel(heroAnchor("muzzle"));
      p.fireAnim = 0;
      const idle = rel(heroAnchor("muzzle"));
      p.facing = -1;
      const left = rel(heroAnchor("muzzle", 0));
      return { first, pump, idle, left, fx };
    });
    const same = (a, b) => a && b && Math.abs(a[0] - b[0]) < 0.11 && Math.abs(a[1] - b[1]) < 0.11;
    assert(same(r.first, r.fx.muzzles[0]) && same(r.fx.muzzle, r.fx.muzzles[0]), "firing frame muzzle: " + JSON.stringify(r));
    assert(same(r.pump, r.fx.muzzles[2]) && same(r.idle, r.fx.idleMuzzle), "pump / idle muzzle: " + JSON.stringify(r));
    assert(same(r.left, [-r.fx.muzzles[0][0], r.fx.muzzles[0][1]]) && r.first[0] > 10, "facing left mirrors it: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // ------------------------------------------------------ IC select ----
  await test("IC select: tiles and a stage with each IC's bust, name, personality, background, weapon, abilities, playstyle, mechanics and stats; hover and arrows preview, a click or Enter picks", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    const dossier = await page.evaluate(() =>
      CHARACTER_ORDER.map((id, i) => {
        const card = document.querySelectorAll(".char-card")[i];
        card.focus();
        const st = document.querySelector("#char-select .cs-stage");
        const text = (sel) => [...st.querySelectorAll(sel)].map((n) => n.textContent).join(" | ");
        const ch = CHARACTERS[id];
        const dpr = devicePixelRatio || 1;
        // pixel art at a whole number of device pixels per art pixel
        const whole = (node, w) => {
          const k = node ? (parseFloat(node.style.width) * dpr) / w : 0;
          return k >= 1 && Math.abs(k - Math.round(k)) < 1e-6;
        };
        const art = st.querySelector(".cs-art .cs-bust");
        const armor = [...st.querySelectorAll(".cs-stat")].find((r) => r.textContent.startsWith("ARMOR"));
        // the tile: the bust's face, cropped bigger than its box; the stage: the
        // painted bust smoothly scaled to the frame (no taller, about as wide)
        const box = card.querySelector(".cs-tile-art");
        const face = box.querySelector("img.bust-face");
        const frame = st.querySelector(".cs-art");
        const painted = (node) => !!node && getComputedStyle(node).imageRendering !== "pixelated" && parseFloat(node.style.height) <= frame.clientHeight + 1 && parseFloat(node.style.width) >= frame.clientWidth * 0.95;
        return {
          id,
          shown: st.dataset.ic,
          checked: card.getAttribute("aria-checked"),
          // (an IC without a bust yet, v3.4's Chrome and Flyer: its painted stand-in's face)
          tileArt: ch.bust ? !!face && face.getAttribute("src") === ch.bust && face.getBoundingClientRect().width > box.clientWidth : !!box.querySelector("canvas") && box.querySelector("canvas").width > 0,
          art: art && art.classList.contains("cs-cutout") ? whole(art, art.width) : painted(art),
          name: text(".cs-name"),
          personality: text(".cs-personality"),
          background: text(".cs-bg"),
          abilities: text(".cs-ability"),
          play: text(".cs-play"),
          mech: st.querySelectorAll(".cs-mech li").length,
          res: text(".cs-res"),
          stats: st.querySelectorAll(".cs-stat").length,
          quote: text(".cs-quote"),
          armor: parseFloat(armor.querySelector(".cs-stat-fill").style.width),
          want: { name: ch.name, p: ch.profile, primary: ch.primary.name, special: ch.special.name, passive: ch.passive.split(":")[0], res: ch.resource.name, quote: ch.quotes.start[0] },
        };
      })
    );
    dossier.forEach((d) => {
      const w = d.want;
      assert(d.shown === d.id && d.name === w.name && d.tileArt && d.art, `${d.id}: the stage does not show its art / name: ` + JSON.stringify(d));
      assert(d.personality === w.p.personality && d.background === w.p.background && d.play.includes(w.p.playstyle), `${d.id}: personality / background / playstyle: ` + JSON.stringify(d));
      assert([w.primary, w.special, w.passive, w.p.weapon].every((s) => d.abilities.includes(s)), `${d.id}: weapon and abilities: ` + d.abilities);
      assert(d.mech === w.p.mechanics.length && d.res.includes(w.res) && d.stats === 4 && d.quote.includes(w.quote), `${d.id}: mechanics / resource / stats / quote: ` + JSON.stringify(d));
    });
    const [paine, tetsu, sudo] = dossier.map((d) => d.armor);
    assert(tetsu > paine && paine > sudo && tetsu < 100, `armor bars are not normalized: ${paine} ${tetsu} ${sudo}`);
    assert(dossier.filter((d) => d.checked === "true").length === 1, "one tile is checked");
    // The mouse: hovering previews, leaving shows the pick again
    await page.evaluate(() => document.activeElement.blur());
    await page.hover(".char-card:nth-child(3)");
    const hover = await page.evaluate(() => document.querySelector(".cs-stage").dataset.ic);
    await page.mouse.move(4, 4);
    const left = await page.evaluate(() => document.querySelector(".cs-stage").dataset.ic);
    // The keyboard: arrows move between the tiles (wrapping), Enter picks
    await page.focus(".char-card:nth-child(1)");
    await page.keyboard.press("ArrowRight");
    const state = () => page.evaluate(() => ({ focus: document.activeElement.dataset.ic, shown: document.querySelector(".cs-stage").dataset.ic, picked: settings.character, tabs: [...document.querySelectorAll(".char-card")].map((c) => c.tabIndex).join() }));
    const k1 = await state();
    await page.keyboard.press("Enter");
    const k2 = await state();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    const k3 = await state();
    assert(hover === "sudo" && left === "paine", `hover preview: ${hover}, after leaving: ${left}`);
    assert(k1.focus === "tetsu" && k1.shown === "tetsu" && k1.picked === "paine" && k1.tabs === "-1,0,-1,-1,-1", "ArrowRight: " + JSON.stringify(k1));
    assert(k2.picked === "tetsu" && k2.focus === "tetsu", "Enter did not pick: " + JSON.stringify(k2));
    assert(k3.focus === "flyer" && k3.shown === "flyer" && k3.picked === "tetsu", "ArrowLeft did not wrap (to the last of the five): " + JSON.stringify(k3));
    // The bust contract: a pixel-art bust (192x240) is shown pixelated at a whole scale; a broken one keeps the
    // portrait, on the stage and on its tile
    const bust = await page.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 192;
      c.height = 240;
      c.getContext("2d").fillRect(40, 20, 112, 220);
      CHARACTERS.tetsu.bust = c.toDataURL();
      CHARACTERS.sudo.bust = "data:image/png;base64,AAAA";
      delete CHARACTERS.sudo.bustFallback; // (v3.5.4: his painting has one; this is the no-fallback case)
      // (the real busts were loaded and cached by the stage above: forget them)
      delete bustImgs.tetsu;
      delete bustImgs.sudo;
      const out = {};
      for (const id of ["tetsu", "sudo"]) {
        document.querySelector(`.char-card[data-ic="${id}"]`).focus();
        renderStage(true);
        await new Promise((r) => setTimeout(r, 200));
        const art = document.querySelector(".cs-art .cs-bust");
        const k = (parseFloat(art.style.width) * (devicePixelRatio || 1)) / (art.naturalWidth || art.width);
        out[id] = { tag: art.tagName, cut: art.classList.contains("cs-cutout"), pixelated: getComputedStyle(art).imageRendering === "pixelated", k, natural: art.naturalWidth };
      }
      // the tiles rebuilt: the broken bust's tile falls back to the HUD portrait
      buildCharSelect();
      renderCharSelect();
      await new Promise((r) => setTimeout(r, 200));
      out.tile = document.querySelector('.char-card[data-ic="sudo"] .cs-tile-art').firstElementChild.tagName;
      return out;
    });
    assert(bust.tile === "CANVAS", "a broken bust's tile did not fall back to the portrait: " + JSON.stringify(bust));
    assert(bust.tetsu.tag === "IMG" && !bust.tetsu.cut && bust.tetsu.pixelated && bust.tetsu.natural === 192 && bust.tetsu.k >= 1 && Number.isInteger(Math.round(bust.tetsu.k * 1e6) / 1e6), "the bust is not shown at a whole scale: " + JSON.stringify(bust));
    assert(bust.sudo.cut && bust.sudo.tag === "CANVAS", "a broken bust did not fall back to the portrait: " + JSON.stringify(bust));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("IC select by gamepad and in the pause menu: up reaches the tiles, left / right cycle them, A picks; mid-run A hot-swaps, with the stage saying what a swap keeps", async () => {
    const { context, page, problems } = await openPad();
    await silence(page);
    await page.evaluate((spec) => __padPlug(0, spec), PAD_IDS.xbox);
    const focus = () => page.evaluate(() => ({ ic: document.activeElement.dataset.ic || null, shown: document.querySelector(".cs-stage").dataset.ic, picked: settings.character, char: player.char, state: game.state }));
    await padPress(page, "UP");
    const up = await focus();
    let f = up;
    for (let i = 0; i < 3 && f.ic !== "tetsu"; i++) {
      await padPress(page, "RIGHT");
      f = await focus();
    }
    await padPress(page, "A");
    const picked = await focus();
    await padPress(page, "LEFT");
    const back = await focus();
    assert(up.ic && up.shown === up.ic, "UP did not reach a tile: " + JSON.stringify(up));
    assert(f.ic === "tetsu" && f.shown === "tetsu" && f.picked === "paine", "RIGHT did not cycle the tiles: " + JSON.stringify(f));
    assert(picked.picked === "tetsu", "A did not pick: " + JSON.stringify(picked));
    assert(back.ic === "paine" && back.shown === "paine", "LEFT did not cycle back: " + JSON.stringify(back));
    // Mid-run: the pause menu's tiles hot-swap
    await startRun(page, { settings: { character: "paine" } });
    await page.evaluate(() => {
      player.hp = stats.maxHp / 2;
      pauseGame();
    });
    await page.waitForTimeout(450);
    await page.focus(".char-card:nth-child(3)");
    const swap = await page.evaluate(() => {
      const st = document.querySelector(".cs-stage");
      return { label: document.getElementById("ic-label").textContent, status: st.querySelector(".cs-status").textContent, note: getComputedStyle(st.querySelector(".cs-swapnote")).display, active: document.querySelector('.char-card[aria-checked="true"] .cs-tile-state').textContent };
    });
    await padPress(page, "A");
    const after = await page.evaluate(() => ({ char: player.char, state: game.state, ratio: player.hp / stats.maxHp, status: document.querySelector(".cs-stage .cs-status").textContent, note: getComputedStyle(document.querySelector(".cs-swapnote")).display }));
    assert(/HOT-SWAP/.test(swap.label) && /HOT-SWAP TO SUDO/.test(swap.status) && swap.note !== "none" && swap.active === "ACTIVE", "the pause stage: " + JSON.stringify(swap));
    assert(after.char === "sudo" && after.state === "paused" && Math.abs(after.ratio - 0.5) < 0.02 && /DEPLOYED/.test(after.status) && after.note === "none", "A did not hot-swap: " + JSON.stringify(after));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("IC select on phones and small windows: no sideways scroll, the tiles and stage fit, a tap picks and Start works", async () => {
    const sizes = { "phone portrait": devices["iPhone 13"], "phone landscape": devices["iPhone 13 landscape"], "small window": { viewport: { width: 1024, height: 640 } } };
    for (const [name, opts] of Object.entries(sizes)) {
      const { context, page, problems } = await open(browser, url, opts);
      const r = await page.evaluate(() => {
        const panel = document.querySelector("#overlay .panel");
        const fits = (b) => b.left >= -0.5 && b.right <= innerWidth + 0.5;
        const tiles = [...document.querySelectorAll(".char-card")].map((c) => c.getBoundingClientRect());
        return {
          side: panel.scrollWidth > panel.clientWidth + 1 || document.scrollingElement.scrollWidth > innerWidth + 1,
          stage: fits(document.querySelector(".cs-stage").getBoundingClientRect()),
          tiles: tiles.every((b) => fits(b) && b.width >= 60 && b.height >= 44),
          name: getComputedStyle(document.querySelector(".cs-name")).fontSize,
          text: parseFloat(getComputedStyle(document.querySelector(".cs-bg")).fontSize),
        };
      });
      await page.click(".char-card:nth-child(3)");
      await page.click("#overlay-btn");
      await page.waitForSelector("#loadout:not([hidden])", { timeout: 3000 });
      const picked = await page.evaluate(() => settings.character);
      assert(!r.side && r.stage && r.tiles && r.text >= 8, `${name}: the select does not fit: ` + JSON.stringify(r));
      assert(picked === "sudo", `${name}: the tap did not pick: ${picked}`);
      assert(!problems.length, `${name}: ` + problems.join("; "));
      await context.close();
    }
  });

  await test("co-op: the join screen holds the world while player 2 picks (busts, names, the pick's kit, prompts, clock); the clock drops them in", async () => {
    const { context, page, problems } = await openPad();
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    await page.evaluate(COOP_HELPERS);
    const r = await page.evaluate(
      ([xbox, ds]) => {
        const e = spawnEnemy("crawler", player.x + 500, GROUND_Y - ENEMY_TYPES.crawler.h);
        __padPlug(0, xbox);
        __padPlug(1, ds);
        press(0, "X");
        press(1, "START");
        const ctx = coop.players[1];
        const t0 = game.time;
        const ex = e.x;
        step(90);
        const held = { time: game.time - t0, moved: Math.abs(e.x - ex), joining: !!ctx.joining, clock: ctx.joining && ctx.joining.t };
        const texts = hudTexts();
        const shown = CHARACTERS[ctx.joining.char];
        const panel = {
          header: texts.some((t) => /PLAYER 2 \/\/ CHOOSE/.test(t)),
          names: CHARACTER_ORDER.every((id) => texts.includes(CHARACTERS[id].name)),
          kit: [shown.primary.name, shown.special.name].every((n) => texts.includes(n.toUpperCase())),
          prompts: texts.includes("DROP IN") && texts.includes("LEAVE") && texts.some((t) => /^DROP IN \d+$/.test(t)),
          art: CHARACTER_ORDER.every((id) => !!icBustArt(id)),
        };
        press(1, "RIGHT");
        const next = ctx.joining.char;
        panel.follows = next !== shown.name.toLowerCase() && hudTexts().includes(CHARACTERS[next].primary.name.toUpperCase());
        step(Math.ceil((COOP.joinTimeout + 0.5) * 60)); // nobody presses A: the clock runs out
        return { held, panel, next, after: { joining: !!ctx.joining, char: ctx.player.char, time: game.time - t0, n: coop.players.length } };
      },
      [PAD_IDS.xbox, PAD_IDS.dualsense]
    );
    assert(r.held.time === 0 && r.held.moved === 0 && r.held.joining && r.held.clock > 1.4, "the world did not hold while player 2 picks: " + JSON.stringify(r.held));
    assert(Object.values(r.panel).every(Boolean), "the join screen is missing something: " + JSON.stringify(r.panel));
    assert(r.after.n === 2 && !r.after.joining && r.after.char === r.next && r.after.time > 0, "the clock did not drop player 2 in: " + JSON.stringify(r.after));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // ---- v3.4 NEW ICs ----
  // CHROME (Piledriver + Mirror Steel, Concussion), FLYER (Hornet Drones +
  // Shock Stomp, Ricochet), Tetsu's Verdict, five ICs on every menu, co-op and
  // hot-swaps with them, and their stand-in art until the real sheets are in.
  // (Mirror Steel's own numbers: the "Mirror Steel (Chrome's special weapon)" test.)
  const DUMMY = `
    window.__dummy = (type, x, extra) => Object.assign(spawnEnemy(type, x, GROUND_Y - ENEMY_TYPES[type].h, { elite: false }), { hp: 500, maxHp: 500, hitCd: 99 }, extra || {});
  `;

  await test("v3.4 Chrome: the Piledriver winds up (she slows down), then smashes everything near the impact; Concussion stuns minions for 1 s, never a boss", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "chrome", autoFire: false, autoFlame: false } });
    await page.evaluate(DUMMY);
    const r = await page.evaluate(() => {
      const p = player;
      const out = { hp: stats.maxHp, speed: CHARACTERS.chrome.speed, armor: CHARACTERS.chrome.armor, line: passiveLine(), title: CHARACTERS.chrome.title };
      Object.assign(p, { x: 2000, y: GROUND_Y - p.h, vx: 0, vy: 0, facing: 1 });
      update(1 / 60);
      const pc = centerOf(p);
      const near = [__dummy("crawler", pc.x + 50), __dummy("crawler", pc.x + 100)];
      const far = __dummy("crawler", pc.x - 600);
      const random = Math.random;
      Math.random = () => 0; // every Concussion roll lands
      try {
        input.keys.add("KeyJ");
        input.keys.add("KeyD");
        update(1 / 60);
        out.windup = { swinging: !!p.smash, untouched: near.every((e) => e.hp === 500), frame: heroFrame().fx, row: heroFrame().row };
        for (let i = 0; i < 8; i++) update(1 / 60);
        out.windup.vx = Math.round(p.vx);
        out.windup.cap = Math.round(stats.speed * HAMMER.slow);
        input.keys.delete("KeyD");
        let n = 9;
        while (p.smash && n++ < 90) update(1 / 60);
        input.keys.delete("KeyJ");
        out.smash = { frames: n, posed: p.smashT > 0 && heroFrame().fx >= 2, hit: near.map((e) => Math.round(500 - e.hp)), want: stats.hammer.damage, far: Math.round(500 - far.hp), stun: near.map((e) => Math.round(e.stun * 10) / 10), fx: kitFx.some((f) => f.type === "smash") };
        // the stun lasts 1 s
        for (let i = 0; i < 50; i++) update(1 / 60);
        out.stillStunned = near.every((e) => e.stun > 0);
        for (let i = 0; i < 20; i++) update(1 / 60);
        out.recovered = near.every((e) => !(e.stun > 0));
        // a boss takes the smash (at the melee share) and never stuns
        near.concat(far).forEach((e) => (e.dead = true));
        spawnOverseer();
        game.cinematic = null;
        const o = game.boss;
        Object.assign(o, { x: p.x + p.w / 2 + 30, y: GROUND_Y - o.h, stun: 0, vx: 0 });
        const bh = o.hp;
        hammerSmash({ x: 1, y: 0.1 });
        out.boss = { dealt: Math.round(bh - o.hp), want: Math.round(stats.hammer.damage * HAMMER.bossMul), stun: o.stun };
      } finally {
        Math.random = random;
      }
      return out;
    });
    assert(r.hp === 180 && r.speed === 350 && r.armor === 0.4 && r.line === "STUN 20%" && r.title === "Ironclad", "Chrome's stats / passive line: " + JSON.stringify(r));
    assert(r.windup.swinging && r.windup.untouched && r.windup.frame <= 1 && r.windup.row === 5 && r.windup.vx > 0 && r.windup.vx <= r.windup.cap, "the wind-up (nothing hit yet, slower on her feet): " + JSON.stringify(r.windup));
    assert(r.smash.frames >= 15 && r.smash.posed && r.smash.fx && r.smash.hit.every((d) => d === r.smash.want) && r.smash.far === 0, "the smash: " + JSON.stringify(r.smash));
    assert(r.smash.stun.every((s) => s >= 0.9 && s <= 1) && r.stillStunned && r.recovered, "Concussion: a 1 s stun: " + JSON.stringify(r));
    assert(r.boss.dealt > 0 && Math.abs(r.boss.dealt - r.boss.want) <= 1 && !(r.boss.stun > 0), "bosses take the smash but never stun: " + JSON.stringify(r.boss));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.4 Tetsu, the Neon Ronin: Mirror Steel is gone (Chrome's now); VERDICT, his new passive, lands a slash for double damage (10% + 2% a level, max 40%)", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "tetsu", autoFire: false, autoFlame: false } });
    await page.evaluate(DUMMY);
    const r = await page.evaluate(() => {
      const p = player;
      const out = { title: CHARACTERS.tetsu.title, passive: CHARACTERS.tetsu.passive.split(":")[0] };
      Object.assign(p, { x: 2000, y: GROUND_Y - p.h, vx: 0, facing: 1 });
      const e = spawnEnemy("enforcer", p.x + 300, GROUND_Y - 116);
      e.hp = e.maxHp = 9999;
      p.invuln = 0;
      hurtPlayer(40, e.x, e.y, e);
      out.reflected = 9999 - e.hp;
      out.fx = kitFx.some((f) => f.type === "reflect");
      e.dead = true;
      out.lines = [1, 6, 16, 40].map((level) => ((progress.level = level), passiveLine()));
      progress.level = 1;
      // the same slash, never and always a Verdict
      const d = __dummy("crawler", p.x + p.w + 20, { stun: 99 });
      const random = Math.random;
      const slash = (roll) => {
        Math.random = () => roll;
        try {
          d.hp = 500;
          p.combo = 0; // (a plain swing, not the finisher)
          popups.length = 0;
          bladeSwing(0);
          return { dealt: Math.round((500 - d.hp) * 100) / 100, popup: popups.some((x) => x.text === "VERDICT") };
        } finally {
          Math.random = random;
        }
      };
      out.plain = slash(0.99);
      out.verdict = slash(0);
      return out;
    });
    assert(r.title === "Neon Ronin" && r.passive === "Verdict", "Tetsu's title / passive: " + JSON.stringify(r));
    assert(r.reflected === 0 && !r.fx, "Tetsu still reflects: " + JSON.stringify(r));
    assert(r.lines.join() === "VERDICT 10%,VERDICT 20%,VERDICT 40%,VERDICT 40%", "the Verdict chance: " + r.lines.join());
    assert(r.plain.dealt > 0 && !r.plain.popup && Math.abs(r.verdict.dealt - 2 * r.plain.dealt) < 0.01 && r.verdict.popup, "a Verdict doubles the slash: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.4 Flyer's Hornet Drones: three fly with her in formation and shoot her targets; enemies near one go after it (after the hijack's taunt); contact, shots, shockwaves, blasts and bosses wear it down; a hurt one docks, repairs and redeploys", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "flyer", autoFire: true, autoFlame: false } });
    await page.evaluate(DUMMY);
    const r = await page.evaluate(() => {
      const p = player;
      const out = { hp: stats.maxHp, speed: CH().speed, jump: CH().jump, line: passiveLine(), res: CH().resource.name };
      Object.assign(p, { x: 2000, y: GROUND_Y - p.h, vx: 0, facing: 1 });
      resetFlyerKit(); // (the page's own frames may have deployed them back at the start: fresh ones here)
      for (let i = 0; i < 60; i++) update(1 / 60);
      const ds = p.drones;
      const pc = centerOf(p);
      out.deployed = ds.map((d) => d.state).join();
      out.formation = ds.map((d) => Math.round(Math.hypot(centerOf(d).x - (pc.x + DRONE.slots[d.i][0] * p.facing), centerOf(d).y - (pc.y + DRONE.slots[d.i][1]))));
      out.roam = Math.hypot(DRONE.roam[0], DRONE.roam[1]);
      // they shoot her target (auto-fire): rounds of their own
      const target = __dummy("crawler", pc.x + 420, { stun: 99 });
      let darts = 0;
      for (let i = 0; i < 60; i++) {
        update(1 / 60);
        darts += playerShots.filter((s) => s.kind === "dart" && s.life === DRONE.roundLife).length; // (fired this frame)
      }
      out.shoot = { dealt: Math.round(500 - target.hp), darts, round: stats.drones.damage };
      target.dead = true;
      playerShots.length = 0;
      // the taunt: an enemy near a drone goes after that drone
      const front = ds[0];
      const lured = __dummy("crawler", front.x, { stun: 99 });
      update(1 / 60);
      out.taunt = { lure: lured.lure === front, target: enemyTarget(lured) === front };
      // ...but Hackerman's hijack comes first: an enemy a pawn taunts goes after the pawn
      const pawn = __dummy("crawler", lured.x + 40, { stun: 99, hitCd: 99 });
      hijack(pawn, 5);
      update(1 / 60);
      out.taunt.hijack = { forced: lured.forcedTarget === pawn, target: enemyTarget(lured) === pawn, lure: lured.lure };
      pawn.dead = true;
      update(1 / 60);
      out.taunt.back = enemyTarget(lured) === front;
      lured.dead = true;
      // every attack path wears a drone down (between hits, its short invulnerability is reset)
      const hurt = (fn) => {
        ds.forEach((d) => Object.assign(d, { hp: d.maxHp, invuln: 0, state: "fly" }));
        const before = ds.map((d) => d.hp);
        fn();
        return ds.reduce((n, d, i) => n + (before[i] - d.hp), 0);
      };
      const at = (d) => centerOf(d);
      const ph = p.hp;
      out.paths = {
        contact: hurt(() => {
          const c = __dummy("crawler", front.x, { hitCd: 0 });
          c.lure = front;
          for (let i = 0; i < 6 && front.hp === front.maxHp; i++) update(1 / 60);
          c.dead = true;
        }),
        shot: hurt(() => {
          const src = __dummy("drone", front.x, { stun: 99 });
          const c = at(front);
          enemyShots.push({ x: c.x, y: c.y, vx: 0, vy: 0, r: 12, damage: 10, kind: "laser", angle: 0, life: 4, owner: src });
          update(1 / 60);
          src.dead = true;
        }),
        bomber: hurt(() => explodeBomber(spawnEnemy("bomber", front.x, front.y, { elite: false }))),
        packet: hurt(() => packetBlast({ x: at(front).x, y: at(front).y, ty: at(front).y + 10, blast: 100, damage: 12, owner: null })),
        wave: hurt(() => {
          Object.assign(front, { y: GROUND_Y - front.h - 4, vy: 0 });
          spawnShockwave(at(front).x - 10, GROUND_Y, 1, { damage: 14, owner: null });
          updateShockwaves(1 / 60);
          shockwaves.length = 0;
        }),
        nullSlash: hurt(() => nullSlash({ x: front.x, y: front.y, w: 10, h: 10, facing: 1 }, at(front).x, at(front).y, 40, 12)),
        bossBody: hurt(() => bossContact({ x: front.x - 5, y: front.y - 5, w: 40, h: 40, contactCd: 0 }, 20)),
        beam: hurt(() => dronesHitLine(at(front).x - 600, at(front).y, 1, 0, 0, 2600, 10, 9, null)),
      };
      // a hijacked bomber's blast is on her side: it never hurts a drone
      out.pawnBlast = hurt(() => {
        const b = spawnEnemy("bomber", front.x, front.y, { elite: false });
        hijack(b, 5);
        explodeBomber(b);
      });
      out.playerHit = ph - p.hp;
      // a fireEnemyShot from an enemy the drone taunts flies at the drone
      const shooter = Object.assign(spawnEnemy("drone", front.x + 200, front.y, { elite: false }), { stun: 99 });
      shooter.lure = front;
      fireEnemyShot(shooter.x, shooter.y + shooter.h / 2, ENEMY_TYPES.drone.shot, undefined, 1, shooter);
      const s = enemyShots[enemyShots.length - 1];
      out.aimed = Math.abs(angleDiff(Math.atan2(s.vy, s.vx), Math.atan2(at(front).y - s.y, at(front).x - s.x))) < 0.05;
      enemyShots.length = 0;
      shooter.dead = true;
      // near death it flies home, docks, repairs and redeploys
      ds.forEach((d) => Object.assign(d, { hp: d.maxHp, invuln: 0, state: "fly" }));
      front.hp = front.maxHp * 0.4;
      hurtDrone(front, front.maxHp * 0.1);
      out.home = front.state;
      let t = 0;
      while (front.state === "home" && t < 2) (update(1 / 60), (t += 1 / 60));
      out.docked = { state: front.state, t: Math.round(t * 100) / 100 };
      const hp0 = front.hp;
      t = 0;
      while (front.state === "dock" && t < 6) (update(1 / 60), (t += 1 / 60));
      out.repaired = { state: front.state, t: Math.round(t * 10) / 10, from: Math.round(hp0), hp: front.hp === front.maxHp, want: Math.round(((front.maxHp - hp0) / front.maxHp) * stats.drones.repair * 10) / 10 };
      // shot down: rebuilt in the dock, then repaired
      front.invuln = 0; // (just redeployed: a moment's shield)
      hurtDrone(front, 999);
      out.down = { state: front.state, wreck: !!front.wreck, wait: front.t };
      t = 0;
      while (front.state !== "fly" && t < 15) (update(1 / 60), (t += 1 / 60));
      out.down.back = Math.round(t * 10) / 10;
      out.down.want = DRONE.rebuild + stats.drones.repair;
      // left far behind (a vent launch, a co-op warp), they rejoin her
      p.x += 2400;
      update(1 / 60);
      out.leash = ds.every((d) => d.state !== "fly" || Math.abs(centerOf(d).x - centerOf(p).x) < 260); // (v3.6: they fly further out)
      return out;
    });
    assert(r.hp === 90 && r.speed === 540 && r.jump === 1500 && r.res === "FUEL" && r.line === "RICOCHET 12%", "Flyer's stats: " + JSON.stringify(r));
    assert(r.deployed === "fly,fly,fly" && r.formation.every((d) => d < r.roam + 15), "the formation (v3.6: each roams round its spot): " + JSON.stringify(r));
    assert(r.shoot.darts >= 5 && r.shoot.dealt >= r.shoot.round * 4, "the drones' rounds: " + JSON.stringify(r.shoot));
    assert(r.taunt.lure && r.taunt.target && r.taunt.hijack.forced && r.taunt.hijack.target && r.taunt.hijack.lure === null && r.taunt.back, "the taunt: " + JSON.stringify(r.taunt));
    assert(Object.values(r.paths).every((d) => d > 0), "an attack path missed the drone: " + JSON.stringify(r.paths));
    assert(r.pawnBlast === 0 && r.aimed, "pawns / aimed shots: " + JSON.stringify(r));
    assert(r.home === "home" && r.docked.state === "dock" && r.docked.t < 1, "a hurt drone flies home and docks: " + JSON.stringify(r));
    assert(r.repaired.state === "fly" && r.repaired.hp && Math.abs(r.repaired.t - r.repaired.want) <= 0.2, "it repairs in the dock, then redeploys: " + JSON.stringify(r.repaired));
    assert(r.down.state === "dock" && r.down.wreck && r.down.wait === 6 && Math.abs(r.down.back - r.down.want) <= 0.3, "a drone shot down is rebuilt: " + JSON.stringify(r.down));
    assert(r.leash, "drones left far behind did not rejoin her");
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.5 Flyer's burner glow and drone dock follow her pose: icart.js's stand-in painter has its own flyerPaintPose, so flyer.js's flyerPose is the one in play (it was shadowed since v3.4); idle, run, airborne and each stomp frame read their own anchors", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "flyer", autoFire: false, autoFlame: false } });
    await page.waitForFunction(() => isReady(IMG.flyer3), null, { timeout: 8000 });
    const r = await page.evaluate(() => {
      const p = player;
      const fx = CHARACTERS.flyer.art.fx;
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const read = () => ({ kind: flyerPose(heroArt()).kind, burners: flyerAnchorList("burners"), dock: flyerAnchor("dock") });
      Object.assign(p, { x: 2000, y: GROUND_Y - p.h, vx: 0, vy: 0, facing: 1, onGround: true, moving: false });
      const idle = read();
      Object.assign(p, { moving: true, frameX: 1 });
      const run = read();
      Object.assign(p, { onGround: false, moving: false });
      const air = read();
      Object.assign(p, { onGround: true, stomp: null, slamT: STOMP.pose });
      const slam = read();
      p.slamT = 0;
      return {
        painter: typeof flyerPaintPose === "function" && flyerPose !== flyerPaintPose,
        kinds: [idle.kind, run.kind, air.kind, slam.kind].join(),
        idle: same(idle.burners, fx.burners),
        run: same(run.burners, fx.burnersRun),
        air: same(air.burners, fx.burnersAir),
        slam: same(slam.burners, fx.burnersStomp[2]),
        docks: [idle.dock, run.dock, air.dock].map((d) => d && Math.round(d.x) + "," + Math.round(d.y)),
      };
    });
    assert(r.painter, "icart.js still defines its own global flyerPose");
    assert(r.kinds === "idle,run,air,stomp", "flyerPose did not read her pose: " + r.kinds);
    assert(r.idle && r.run && r.air && r.slam, "the burner glow did not follow the pose: " + JSON.stringify(r));
    assert(new Set(r.docks).size === 3, "the drone dock did not move with the pose: " + JSON.stringify(r.docks));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.5.3 Flyer's painted art in play: the HUD faces (the command while her drones fire, Shock Stomp, hurt, victory) from her strip; her own sheet's hurt, victory and landing rows, mirrored facing left (a stomp plays over a hurt); she crouches on her crouch rows with the glow and dock; 48x36 drones (drawn 72x54 in flight since v3.6), smaller docked; her win painting", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    await startRun(page, { settings: { character: "flyer", autoFire: true, autoFlame: false } });
    await page.waitForFunction(() => ["flyer3", "drones3", "flyerPortraits"].every((n) => isReady(IMG[n])), null, { timeout: 8000 });
    await page.evaluate(DUMMY);
    const r = await page.evaluate(() => {
      const p = player;
      const max = stats.maxHp;
      const art = CHARACTERS.flyer.art;
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const out = { art: heroArt() === art && sheetRows(IMG.flyer3, art.fh) === 13 };
      // the HUD's faces: default, attack (her drones firing), special (Shock
      // Stomp), hurt (a heavy hit, low HP), victory; drawn from her strip
      const face = (patch = {}, won = false) => faceIndex(Object.assign({ char: "flyer", hp: max, firingT: 0, stomp: null, slamT: 0, hurtAnimT: 0, fireAnim: 0 }, patch), max, won);
      out.faces = [face(), face({ firingT: 0.3 }), face({ stomp: { phase: "dive" } }), face({ slamT: 0.1 }), face({ hurtAnimT: 0.2 }), face({ hp: max * 0.3 }), face({ firingT: 0.3, stomp: { phase: "hop" } }), face({}, true)].join();
      const strips = [];
      const di = ctx.drawImage;
      ctx.drawImage = function (img, sx) {
        if (img === IMG.flyerPortraits) strips.push(sx);
        return di.apply(this, arguments);
      };
      try {
        drawPortrait(4, 0, 0, 40, Object.assign({}, p, { hp: max, firingT: 0.3, stomp: null, slamT: 0, hurtAnimT: 0 }), max);
      } finally {
        ctx.drawImage = di;
      }
      out.strip = strips.join();
      // her drones firing at a target: the command face, held between rounds
      Object.assign(p, { x: 2000, y: GROUND_Y - p.h, vx: 0, facing: 1, hp: max, invuln: 99 });
      resetFlyerKit();
      for (let i = 0; i < 60; i++) update(1 / 60);
      const target = __dummy("crawler", centerOf(p).x + 420, { stun: 99 });
      let firing = 0;
      for (let i = 0; i < 90 && !firing; i++) {
        update(1 / 60);
        firing = p.firingT;
      }
      out.firing = { t: firing, face: faceIndex(p, max) };
      target.dead = true;
      // her drones: the real sheet's 48x36 frames, 1.5x flying (v3.6; 1:1 before), smaller docked
      const calls = [];
      const df = drawFrame;
      drawFrame = (img, sx, sy, sw, sh, dx, dy, dw, dh, tint, flip) => {
        calls.push({ sheet: img === IMG.flyer3 ? "flyer3" : img === IMG.drones3 ? "drones3" : "other", row: sy / sh, fx: sx / sw, sw, sh, dw, dh, flip: !!flip });
        return df(img, sx, sy, sw, sh, dx, dy, dw, dh, tint, flip);
      };
      try {
        p.drones.forEach((d) => Object.assign(d, { state: "fly", hp: d.maxHp, flash: 0, hurt: 0, invuln: 0 }));
        calls.length = 0;
        drawDrones(1);
        out.flying = calls.filter((c) => c.sheet === "drones3").map((c) => `${c.sw}x${c.sh}>${c.dw}x${c.dh}`).join();
        p.drones.forEach((d) => Object.assign(d, { state: "dock", t: 99, wreck: false }));
        updateDrones(0);
        calls.length = 0;
        drawDrones(1);
        out.docked = calls.filter((c) => c.sheet === "drones3").map((c) => `${c.fx}:${c.dw}x${c.dh}`).join();
        // the hurt, victory and landing rows face right: mirrored facing left
        const reset = () => {
          Object.assign(p, { hurtAnimT: 0, stomp: null, slamT: 0, fireAnim: 0, firingT: 0, crouchShift: 0, onGround: true, y: GROUND_Y - p.h });
          Object.assign(game, { state: "playing", won: false });
          intro.active = false;
        };
        const states = {
          hurt: () => (p.hurtAnimT = 0.625 - 2 / 8 - 0.01), // (its third frame)
          victory: () => Object.assign(game, { state: "over", won: true, overTime: 3 / 8 + 0.01 }),
          landing: () => Object.assign(intro, { active: true, phase: "land", t: 0.3 }),
        };
        for (const [name, set] of Object.entries(states)) {
          for (const facing of [1, -1]) {
            reset();
            p.facing = facing;
            set();
            calls.length = 0;
            const f = heroFrame();
            drawHeroSprite(p.x + p.w / 2, p.y + p.h, 0);
            const drawn = calls.find((c) => c.sheet === "flyer3");
            out[name + facing] = { own: f.sheet === IMG.flyer3 && f.fw === 136 && f.fh === 144, row: f.row, fx: f.fx, flip: !!f.flip, drawn: drawn && { row: drawn.row, flip: drawn.flip } };
          }
        }
        // Shock Stomp started inside a heavy hit's reaction shows over it
        reset();
        Object.assign(p, { facing: 1, hurtAnimT: 0.4, slamT: STOMP.pose });
        const st = heroFrame();
        out.stompOverHurt = st.row + ":" + st.fx;
        // the crouch: her rows (8 left / 9 right), the crouched hitbox, the
        // glow and dock from the crouch's own anchors
        reset();
        p.facing = 1;
        const dockStanding = flyerAnchor("dock");
        out.canCrouch = canCrouch(p);
        setCrouch(p, true);
        p.crouchShift = 0;
        const cr = heroFrame();
        const dockLow = flyerAnchor("dock");
        out.crouch = { h: p.h, row: cr.row, fx: cr.fx, pose: flyerPose(art).kind, burners: same(flyerAnchorList("burners"), art.crouch.fx.burners), lower: dockLow.y > dockStanding.y };
        p.facing = -1;
        out.crouch.left = heroFrame().row;
        setCrouch(p, false);
        reset();
      } finally {
        drawFrame = df;
      }
      // the win panel: her painting
      p.facing = 1;
      Object.assign(game, { state: "playing", won: false });
      win();
      game.overTime = 1;
      showGameOver();
      out.win = { hidden: victoryArtEl.hidden, src: victoryArtEl.getAttribute("src") };
      return out;
    });
    assert(r.art, "her own 13-row sheet is not the one in play");
    assert(r.faces === "0,1,2,2,3,3,2,4" && r.strip === "64", "HUD faces: " + JSON.stringify([r.faces, r.strip]));
    assert(r.firing.t > 0 && r.firing.face === 1, "her drones firing did not show the command face: " + JSON.stringify(r.firing));
    assert(r.flying === "48x36>72x54,48x36>72x54,48x36>72x54", "flying drones: " + r.flying);
    assert(r.docked === "4:36x27,4:36x27,4:36x27", "docked drones: " + r.docked);
    for (const [name, row] of [["hurt", 10], ["victory", 11], ["landing", 12]]) {
      const right = r[name + "1"];
      const left = r[name + "-1"];
      assert(right.own && left.own && right.row === row && left.row === row && !right.flip && left.flip && right.drawn && right.drawn.row === row && !right.drawn.flip && left.drawn && left.drawn.flip, `${name}: ` + JSON.stringify([right, left]));
    }
    assert(r.hurt1.fx === 2 && r.victory1.fx === 3 && r.landing1.fx === 2, "frames: " + JSON.stringify([r.hurt1.fx, r.victory1.fx, r.landing1.fx]));
    assert(r.stompOverHurt === "7:2", "her slam did not show over the hurt row: " + r.stompOverHurt);
    assert(r.canCrouch && r.crouch.h === 72 && r.crouch.row === 9 && r.crouch.fx === 1 && r.crouch.left === 8 && r.crouch.pose === "crouch" && r.crouch.burners && r.crouch.lower, "crouch: " + JSON.stringify([r.canCrouch, r.crouch]));
    assert(!r.win.hidden && r.win.src === "img/flyer-victory.webp", "win painting: " + JSON.stringify(r.win));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.5.4 Sudo's painted art in play: the HUD faces (the blast, Time Dilation, hurt, victory) from his strip; his own sheet's hurt, victory and Time Dilation rows, mirrored facing left, the special row playing once as Time Dilation starts; he crouches on his crouch rows and the blast leaves the low emitter; his landing from the shared sheet; his win painting", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    await startRun(page, { settings: { character: "sudo", autoFire: false, autoFlame: false } });
    await page.waitForFunction(() => ["hackerman3", "hackermanAim", "sudoPortraits", "heroLanding3"].every((n) => isReady(IMG[n])), null, { timeout: 8000 });
    await page.evaluate(DUMMY);
    const r = await page.evaluate(() => {
      const p = player;
      const max = stats.maxHp;
      const art = CHARACTERS.sudo.art;
      const out = { art: heroArt() === art && sheetRows(IMG.hackerman3, art.fh) === 21, mz: { stand: art.fx.muzzle, crouch: art.crouch.fx.muzzle } };
      // the HUD's faces: default, attack (the blast), special (Time
      // Dilation), hurt (a heavy hit, low HP), victory; drawn from his strip
      const face = (patch = {}, won = false) => faceIndex(Object.assign({ char: "sudo", hp: max, dilation: 0, hurtAnimT: 0, fireAnim: 0 }, patch), max, won);
      out.faces = [face(), face({ fireAnim: 0.2 }), face({ dilation: 2 }), face({ hurtAnimT: 0.2 }), face({ hp: max * 0.3 }), face({ fireAnim: 0.2, dilation: 2 }), face({}, true)].join();
      const strips = [];
      const di = ctx.drawImage;
      ctx.drawImage = function (img, sx) {
        if (img === IMG.sudoPortraits) strips.push(sx);
        return di.apply(this, arguments);
      };
      try {
        drawPortrait(2, 0, 0, 40, Object.assign({}, p, { hp: max, dilation: 2, hurtAnimT: 0, fireAnim: 0 }), max);
      } finally {
        ctx.drawImage = di;
      }
      out.strip = strips.join();
      const reset = () => {
        Object.assign(p, { hurtAnimT: 0, specialPoseT: 0, dilation: 0, fireAnim: 0, crouchShift: 0, onGround: true, y: GROUND_Y - p.h });
        Object.assign(game, { state: "playing", won: false });
        intro.active = false;
        input.keys.clear();
      };
      const calls = [];
      const df = drawFrame;
      drawFrame = (img, sx, sy, sw, sh, dx, dy, dw, dh, tint, flip) => {
        calls.push({ sheet: img === IMG.hackerman3 ? "hackerman3" : "other", row: sy / sh, fx: sx / sw, flip: !!flip });
        return df(img, sx, sy, sw, sh, dx, dy, dw, dh, tint, flip);
      };
      try {
        // the hurt, victory and Time Dilation rows face right: mirrored facing left
        const states = {
          hurt: () => (p.hurtAnimT = 0.625 - 2 / 8 - 0.01), // (its third frame)
          victory: () => Object.assign(game, { state: "over", won: true, overTime: 3 / 8 + 0.01 }),
          special: () => (p.specialPoseT = SPECIAL_POSE - 2 / 15 - 0.01), // (its third frame)
        };
        for (const [name, set] of Object.entries(states)) {
          for (const facing of [1, -1]) {
            reset();
            p.facing = facing;
            set();
            calls.length = 0;
            const f = heroFrame();
            drawHeroSprite(p.x + p.w / 2, p.y + p.h, 0);
            const drawn = calls.find((c) => c.sheet === "hackerman3");
            out[name + facing] = { own: f.sheet === IMG.hackerman3 && f.fw === 112 && f.fh === 144, row: f.row, fx: f.fx, flip: !!f.flip, drawn: drawn && { row: drawn.row, flip: drawn.flip } };
          }
        }
      } finally {
        drawFrame = df;
      }
      // Time Dilation from the key: the special row plays through once, then he's back to his idle
      reset();
      Object.assign(p, { facing: 1, x: 2000, y: GROUND_Y - p.h, vx: 0, heat: 100, specialCd: 0, invuln: 99 });
      update(1 / 60);
      input.specialQueued = true;
      update(1 / 60);
      const seen = [];
      for (let i = 0; i < 120; i++) {
        const f = heroFrame();
        seen.push(f.row === art.special.row ? f.fx : -1);
        if (seen[seen.length - 1] < 0) break;
        update(1 / 60);
      }
      out.dilation = { on: p.dilation > 0, face: faceIndex(p, max), first: seen[0], frames: [...new Set(seen)].join(), rising: seen.every((v, i) => i === 0 || v < 0 || v >= seen[i - 1]), done: seen[seen.length - 1] === -1, idle: heroFrame().row };
      endDilation();
      // the crouch: his rows (6 left / 7 right), the crouched hitbox; the
      // blast from the crouch leaves the low emitter (art.crouch.fx), the
      // standing one the high one (the empFlash sits on the muzzle; v3.5.6:
      // the muzzle of the aim row it plays on, turned down a little at the
      // crawler)
      reset();
      p.facing = 1;
      out.canCrouch = canCrouch(p);
      setCrouch(p, true);
      p.crouchShift = 0;
      const cr = heroFrame();
      out.crouch = { h: p.h, row: cr.row, fx: cr.fx };
      p.facing = -1;
      out.crouch.left = heroFrame().row;
      setCrouch(p, false);
      const blast = (low) => {
        reset();
        settings.autoFire = true;
        Object.assign(p, { facing: 1, x: 2000, y: GROUND_Y - p.h, vx: 0, vy: 0, invuln: 99, zapCd: 0 });
        if (low) input.keys.add("KeyS");
        for (let i = 0; i < 40; i++) update(1 / 60); // (crouched; the camera on him)
        const t = __dummy("crawler", centerOf(p).x + 260, { stun: 99 });
        kitFx.length = 0;
        let flash = null;
        for (let i = 0; i < 90 && !flash; i++) {
          update(1 / 60);
          flash = kitFx.find((k) => k.type === "empFlash");
        }
        const pc = centerOf(p);
        const k = low ? -1 : aimStep(art, p.aimAngle, p.facing);
        const res = flash && { crouch: !!p.crouch, dx: Math.round((flash.x - pc.x) * 10) / 10, dy: Math.round((flash.y - (p.y + p.h)) * 10) / 10, k, want: k >= 0 ? art.aim.muzzles[k][0] : null };
        settings.autoFire = false;
        for (let i = 0; i < 30; i++) update(1 / 60); // the pellets reach the crawler
        if (res) res.hit = t.hp < 500;
        t.dead = true;
        reset();
        return res;
      };
      out.lowBlast = blast(true);
      out.highBlast = blast(false);
      // the superhero landing: his row of the shared 80x120 sheet
      reset();
      p.facing = 1;
      Object.assign(intro, { active: true, phase: "land", t: 0.3 });
      const land = heroFrame();
      out.landing = { shared: land.sheet === IMG.heroLanding3, row: land.row, fx: land.fx, fw: land.fw, fh: land.fh };
      intro.active = false;
      // the win panel: his painting
      Object.assign(game, { state: "playing", won: false });
      win();
      game.overTime = 1;
      showGameOver();
      out.win = { hidden: victoryArtEl.hidden, src: victoryArtEl.getAttribute("src") };
      return out;
    });
    const C = r.mz;
    assert(r.art, "his own 21-row sheet is not the one in play");
    assert(r.faces === "0,1,2,3,3,2,4" && r.strip === "128", "HUD faces: " + JSON.stringify([r.faces, r.strip]));
    for (const [name, row] of [["hurt", 8], ["victory", 9], ["special", 10]]) {
      const right = r[name + "1"];
      const left = r[name + "-1"];
      assert(right.own && left.own && right.row === row && left.row === row && !right.flip && left.flip && right.drawn && right.drawn.row === row && !right.drawn.flip && left.drawn && left.drawn.flip, `${name}: ` + JSON.stringify([right, left]));
    }
    assert(r.hurt1.fx === 2 && r.victory1.fx === 3 && r.special1.fx === 2, "frames: " + JSON.stringify([r.hurt1.fx, r.victory1.fx, r.special1.fx]));
    assert(r.dilation.on && r.dilation.face === 2 && r.dilation.first === 0 && r.dilation.frames === "0,1,2,3,4,-1" && r.dilation.rising && r.dilation.done && r.dilation.idle === 2, "Time Dilation's special row: " + JSON.stringify(r.dilation));
    assert(r.canCrouch && r.crouch.h === 72 && r.crouch.row === 7 && r.crouch.fx === 1 && r.crouch.left === 6, "crouch: " + JSON.stringify([r.canCrouch, r.crouch]));
    assert(r.lowBlast && r.lowBlast.crouch && r.lowBlast.dx === C.crouch[0] && r.lowBlast.dy === C.crouch[1] && r.lowBlast.hit, "the blast from the crouch: " + JSON.stringify(r.lowBlast));
    assert(r.highBlast && !r.highBlast.crouch && r.highBlast.k >= 6 && r.highBlast.k <= 7 && r.highBlast.dx === r.highBlast.want[0] && r.highBlast.dy === r.highBlast.want[1] && r.highBlast.hit, "the standing blast: " + JSON.stringify(r.highBlast));
    assert(r.landing.shared && r.landing.row === 2 && r.landing.fx === 2 && r.landing.fw === 80 && r.landing.fh === 120, "landing: " + JSON.stringify(r.landing));
    assert(!r.win.hidden && r.win.src === "img/sudo-victory.webp", "win painting: " + JSON.stringify(r.win));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.5.5 Sudo's crouch, redelivered lower: the crouch frames stand 83 game px at most (hair ~72, about the 72 px crouched hitbox; the antenna tip ~82; the delivered row stood 90), the enter frame between them and the idle, the crouch blast's emitter low but off the street; the delivered sheet is kept", async () => {
    const { decodePNG } = require(path.join(ROOT, "tools/art_import.cjs"));
    const sheet = decodePNG(fs.readFileSync(path.join(ROOT, "img/hackerman3.png")));
    // the height of a frame: its feet line (row 139 of 144) to its highest solid pixel
    const height = (row, col) => {
      for (let y = 0; y < 144; y++) {
        for (let x = 0; x < 112; x++) {
          if (sheet.data[((row * 144 + y) * sheet.w + col * 112 + x) * 4 + 3] > 128) return 140 - y;
        }
      }
      return 0;
    };
    const idle = height(2, 4);
    const rows = [6, 7].map((row) => [0, 1, 2, 3, 4, 5].map((col) => height(row, col)));
    const low = rows.flatMap((r) => r.slice(1));
    const enter = rows.map((r) => r[0]);
    assert(idle >= 93 && low.every((h) => h >= 70 && h <= 83) && enter.every((h) => h > Math.max(...low) + 5 && h < idle - 3), "crouch heights: " + JSON.stringify({ idle, rows }));
    const C = fs.readFileSync(path.join(ROOT, "js/database.js"), "utf8");
    const m = C.match(/crouch: \{\s*rows: \[6, 7\][\s\S]*?fx: \{ muzzle: \[([-\d.]+), ([-\d.]+)\]/);
    assert(m && Number(m[1]) > 10 && Number(m[2]) <= -10 && Number(m[2]) > -20, "the crouch muzzle: " + (m && m.slice(1)));
    assert(fs.existsSync(path.join(ROOT, "art/characters/sudo/source/extras/actions-as-delivered.png")), "the delivered actions sheet is kept in source/extras");
  });

  await test("v3.5.6 Sudo's EMP Blaster follows the aim, his arms on it: his aim sheet (13 aims, straight up to straight down, x the blast's 4 frames and a hold; the level row is his painted attack row pixel for pixel, the soles never move); a blast plays on the row for its aim (facing left mirrored) and leaves that row's muzzle, the readout on its barrel; holding fire he holds the blaster on the live aim between blasts (a mouse behind him turns him round), not while running on the ground (in the air, yes); it's lowered a moment after the last blast, auto-fire keeps it up; crouched, the crouch rows; without the aim sheet, the level rows as before", async () => {
    const { decodePNG } = require(path.join(ROOT, "tools/art_import.cjs"));
    const aim = decodePNG(fs.readFileSync(path.join(ROOT, "img/hackerman-aim.png")));
    const painted = decodePNG(fs.readFileSync(path.join(ROOT, "img/hackerman3.png")));
    const px = (s, row, col, x, y) => {
      const i = ((row * 144 + y) * s.w + col * 112 + x) * 4;
      return s.data.subarray(i, i + 4);
    };
    let level = 0; // pixels of the level row that aren't his painted attack row's
    for (let col = 0; col < 4; col++) {
      for (let y = 0; y < 144; y++) {
        for (let x = 0; x < 112; x++) {
          const a = px(aim, 6, col, x, y);
          const b = px(painted, 5, col, x, y);
          if (a[3] !== b[3] || (a[3] > 0 && (a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2]))) level++;
        }
      }
    }
    const soles = []; // each frame's lowest solid line: the body stands still, only the arms and blaster move
    for (let row = 0; row < 13; row++) {
      for (let col = 0; col < 5; col++) {
        let low = -1;
        for (let y = 143; y >= 0 && low < 0; y--) for (let x = 0; x < 112; x++) if (px(aim, row, col, x, y)[3] > 128) low = y;
        soles.push(low);
      }
    }
    assert(aim.w === 560 && aim.h === 1872, "aim sheet size: " + [aim.w, aim.h]);
    assert(level === 0, `the level row differs from his painted attack row in ${level} pixels`);
    assert(soles.every((y) => y === 138), "the soles move: " + soles.join());

    const { context, page, problems } = await open(browser, url, desktop);
    await startRun(page, { settings: { character: "sudo", autoFire: false, autoFlame: false } });
    await page.waitForFunction(() => ["hackerman3", "hackermanAim"].every((n) => isReady(IMG[n])), null, { timeout: 8000 });
    await page.evaluate(DUMMY);
    const r = await page.evaluate(() => {
      const p = player;
      const art = CHARACTERS.sudo.art;
      const A = art.aim;
      const out = { rows: sheetRows(IMG.hackermanAim, art.fh), blasts: [], hold: {}, run: {}, after: {} };
      const rel = (q) => q && [Math.round((q.x - (p.x + p.w / 2)) * 10) / 10, Math.round((q.y - (p.y + p.h)) * 10) / 10];
      const frame = () => {
        const f = heroFrame();
        return { aim: f.sheet === IMG.hackermanAim, own: f.sheet === IMG.hackerman3, row: f.row, fx: f.fx, flip: !!f.flip };
      };
      const reset = (patch = {}) => {
        Object.assign(p, { x: 2000, y: GROUND_Y - p.h, vx: 0, vy: 0, kbX: 0, onGround: true, moving: false, facing: 1, faceLock: 0, fireAnim: 0, aimHoldT: 0, aimAngle: 0, zapCd: 0, sx: 1, sy: 1, invuln: 99, hurtAnimT: 0, specialPoseT: 0, lookUp: false }, patch);
        setCrouch(p, false);
        p.crouchShift = 0;
        input.keys.clear();
        input.mouse.zap = false;
        input.shots.length = 0;
        settings.autoFire = false;
        kitFx.length = 0;
        playerShots.length = 0;
      };
      const step = (n) => {
        for (let i = 0; i < n; i++) update(1 / 60);
      };
      // the screen angle `deg` from level toward the facing (+ down)
      const screen = (deg, facing) => (facing > 0 ? (deg * Math.PI) / 180 : Math.PI - (deg * Math.PI) / 180);
      // the mouse `dist` px from his centre at that angle
      const point = (deg, facing, dist = 320) => {
        const c = centerOf(p);
        const a = screen(deg, facing);
        return { x: c.x + Math.cos(a) * dist, y: c.y + Math.sin(a) * dist };
      };
      // 1. a tapped blast at each aim, both facings: its row, frame, mirror, muzzle, pellets, readout
      const df = drawFrame;
      for (const facing of [1, -1]) {
        for (const deg of [-90, -60, -30, 0, 30, 60, 90]) {
          reset({ facing });
          const c = centerOf(p);
          const a = screen(deg, facing);
          input.shots.push({ x: c.x + Math.cos(a) * 600, y: c.y - 10 + Math.sin(a) * 600 });
          step(1);
          const flash = kitFx.find((k) => k.type === "empFlash");
          const ems = playerShots.filter((s) => s.kind === "em");
          const mean = Math.atan2(ems.reduce((s, e) => s + e.vy, 0), ems.reduce((s, e) => s + e.vx, 0));
          const calls = [];
          drawFrame = (img, sx, sy, sw, sh, dx, dy, dw, dh, tint, flip) => {
            if (img === IMG.hackermanAim) calls.push({ row: sy / sh, fx: sx / sw, flip: !!flip });
            return df(img, sx, sy, sw, sh, dx, dy, dw, dh, tint, flip);
          };
          const boxes = [];
          const sr = ctx.strokeRect;
          ctx.strokeRect = function (x, y, w, h) {
            boxes.push([x + w / 2, y + h / 2]);
            return sr.apply(this, arguments);
          };
          try {
            drawHeroSprite(p.x + p.w / 2, p.y + p.h, 0);
            drawAttackFx(p.x + p.w / 2, 0);
          } finally {
            drawFrame = df;
            ctx.strokeRect = sr;
          }
          const keys = heroAnchor("keys");
          const k = (deg + 90) / 15;
          out.blasts.push({
            facing,
            deg,
            k,
            f: frame(),
            drawn: calls[0] || null,
            facingAfter: p.facing,
            muzzle: flash && rel(flash),
            want: [facing * A.muzzles[k][0][0], A.muzzles[k][0][1]],
            off: Math.round(Math.abs(Math.atan2(Math.sin(mean - a), Math.cos(mean - a))) * 100) / 100,
            readout: !!keys && boxes.some((b) => Math.abs(b[0] - keys.x) < 0.5 && Math.abs(b[1] - (keys.y - 9)) < 0.5),
            keys: rel(keys),
          });
        }
      }
      // 2. fire held (the mouse): the hold frame on the live aim between blasts
      reset();
      input.mouse.zap = true;
      Object.assign(input.mouse, point(-45, 1));
      step(1); // the blast
      out.hold.blast = frame();
      step(18); // 0.3 s: the blast has played (0.26 s), the next is 0.7 s off
      out.hold.up = frame();
      Object.assign(input.mouse, point(30, 1));
      step(1);
      out.hold.down = frame();
      out.hold.muzzle = rel(heroAnchor("muzzle"));
      Object.assign(input.mouse, point(-20, -1)); // behind him, a little up
      step(1);
      out.hold.behind = { facing: p.facing, f: frame() }; // (the blast just now still holds his facing)
      step(12); // 0.53 s: he turns round to it
      Object.assign(input.mouse, point(-20, -1));
      step(1);
      out.hold.turned = { facing: p.facing, f: frame() };
      // 3. running on the ground: the run cycle between blasts; in the air the blaster stays up
      reset();
      input.mouse.zap = true;
      input.keys.add("KeyD");
      Object.assign(input.mouse, point(-30, 1));
      step(1);
      out.run.blast = frame();
      step(20);
      Object.assign(input.mouse, point(-30, 1));
      step(1);
      out.run.between = { moving: p.moving, ground: p.onGround, f: frame() };
      input.jumpQueued = true;
      step(4);
      Object.assign(input.mouse, point(-30, 1));
      step(1);
      out.run.air = { ground: p.onGround, f: frame() };
      // 4. one tapped blast: held up AIM_POSE.hold s, then lowered
      reset();
      const c = centerOf(p);
      input.shots.push({ x: c.x + 400, y: c.y - 10 - 400 });
      step(1);
      step(29);
      out.after.half = frame(); // 0.5 s
      step(36);
      out.after.later = frame(); // 1.1 s
      out.after.hold = AIM_POSE.hold;
      // 5. auto-fire at a target ahead: the blaster stays up between blasts
      reset();
      step(40); // (the camera on him)
      const t = __dummy("crawler", centerOf(p).x + 300, { hp: 1e9, maxHp: 1e9, stun: 99 });
      settings.autoFire = true;
      const seen = [];
      let blasts = 0;
      for (let i = 0; i < 120; i++) {
        const cd = p.zapCd;
        step(1);
        if (p.zapCd > cd) blasts++;
        Object.assign(t, { x: p.x + 300, vx: 0 });
        if (blasts) seen.push(frame().aim);
      }
      out.auto = { blasts, frames: seen.length, up: seen.every(Boolean) };
      t.dead = true;
      // 6. crouched: the crouch rows, not the aim rows
      reset();
      input.keys.add("KeyS");
      step(20);
      const cc = centerOf(p);
      input.shots.push({ x: cc.x + 500, y: cc.y - 10 });
      step(1);
      out.crouch = { crouch: p.crouch, f: frame() };
      // ...and a steep shot from the crouch stands him up as it fires: it
      // leaves the standing blaster, turned up
      step(60);
      const lowC = centerOf(p);
      const wasCrouched = p.crouch;
      input.shots.push({ x: lowC.x + 300, y: lowC.y - 10 - 520 }); // 60 degrees up
      step(1);
      const sf = kitFx.find((k) => k.type === "empFlash");
      out.crouch.steep = { was: wasCrouched, crouch: p.crouch, f: frame(), muzzle: sf && rel(sf), want: A.muzzles[2][0] };
      // 7. the keys: the blast snaps to a target near the aim (the assist);
      // between blasts the blaster stays on it while the keys don't change,
      // and follows a new direction; standing in the hold, the glasses'
      // glint sits on the firing stance's lens (the idle's is higher)
      reset();
      step(40);
      const kc = centerOf(p);
      const tk = __dummy("crawler", kc.x + 400, { hp: 1e9, maxHp: 1e9, stun: 99 });
      const pinK = () => Object.assign(tk, { x: kc.x + 400 - tk.w / 2, y: kc.y - 10 - 120 - tk.h / 2, vx: 0, vy: 0 }); // (17 degrees up)
      const stepK = (n) => {
        for (let i = 0; i < n; i++) {
          pinK();
          update(1 / 60);
        }
      };
      input.keys.add("KeyJ");
      stepK(1);
      out.keys = { blast: frame() };
      stepK(20);
      out.keys.held = frame();
      const glows = [];
      const gl = glow;
      glow = (x, y, r, color) => {
        glows.push({ x, y, color });
        return gl(x, y, r, color);
      };
      try {
        drawAttackFx(p.x + p.w / 2, Math.PI / 2 / 0.7); // (the glint's moment)
      } finally {
        glow = gl;
      }
      const lensAt = heroPoint(A.glint);
      out.keys.glint = glows.some((g) => g.color === "rgba(25,245,255,0.9)" && Math.abs(g.x - lensAt.x) < 0.5 && Math.abs(g.y - lensAt.y) < 0.5);
      out.keys.lens = rel(lensAt);
      input.keys.add("KeyW");
      stepK(1);
      out.keys.up = frame();
      tk.dead = true;
      // 8. no aim sheet (not loaded): the painted level attack row and its muzzle, as before
      const keep = IMG.hackermanAim;
      IMG.hackermanAim = new Image();
      reset();
      const c2 = centerOf(p);
      input.shots.push({ x: c2.x + 400, y: c2.y - 10 - 400 });
      step(1);
      const fl = kitFx.find((k) => k.type === "empFlash");
      out.fallback = { f: frame(), muzzle: fl && rel(fl) };
      step(30);
      out.fallback.after = frame();
      IMG.hackermanAim = keep;
      reset();
      render(performance.now() / 1000);
      return out;
    });
    const near = (q, w, d = 0.11) => !!q && !!w && Math.abs(q[0] - w[0]) < d && Math.abs(q[1] - w[1]) < d;
    assert(r.rows === 13, "aim rows loaded: " + r.rows);
    for (const b of r.blasts) {
      const s = JSON.stringify(b);
      assert(b.f.aim && b.f.row === b.k && b.f.fx === 0 && b.f.flip === b.facing < 0 && b.facingAfter === b.facing, "the blast's frame: " + s);
      assert(b.drawn && b.drawn.row === b.k && b.drawn.fx === 0 && b.drawn.flip === b.facing < 0, "the frame drawn: " + s);
      assert(b.muzzle && Math.abs(b.muzzle[0] - b.want[0]) < 0.11 && Math.abs(b.muzzle[1] - b.want[1]) < 0.11, "the blast leaves the row's muzzle: " + s);
      assert(b.off < 0.12 && b.readout, "the pellets fly the aim, the readout sits on the barrel: " + s);
    }
    const by = (deg) => r.blasts.find((b) => b.facing === 1 && b.deg === deg);
    assert(by(-90).muzzle[1] < -95 && by(-90).keys[1] < -60 && by(90).muzzle[1] > -20 && Math.abs(by(90).muzzle[0]) < 15, "up is over his head, down is at his feet: " + JSON.stringify([by(-90), by(90)]));
    const ys = [-90, -60, -30, 0, 30, 60, 90].map((d) => by(d).muzzle[1]);
    assert(ys.every((y, i) => i === 0 || y > ys[i - 1]), "the muzzle lowers as the aim does: " + ys);
    const H = r.hold;
    assert(H.blast.aim && H.blast.row === 3 && H.blast.fx === 0, "held fire: the blast: " + JSON.stringify(H.blast));
    assert(H.up.aim && H.up.row === 3 && H.up.fx === 4 && H.down.aim && H.down.row === 8 && H.down.fx === 4, "held fire: the hold frame follows the mouse: " + JSON.stringify(H));
    assert(near(H.muzzle, r.blasts.find((b) => b.facing === 1 && b.deg === 30).want), "the hold's muzzle: " + JSON.stringify(H.muzzle));
    assert(H.behind.facing === 1 && H.behind.f.own && H.turned.facing === -1 && H.turned.f.aim && H.turned.f.flip && H.turned.f.row === 5 && H.turned.f.fx === 4, "a mouse behind him turns him round: " + JSON.stringify([H.behind, H.turned]));
    assert(r.run.blast.aim && r.run.between.moving && r.run.between.ground && r.run.between.f.own && !r.run.air.ground && r.run.air.f.aim && r.run.air.f.fx === 4, "running: " + JSON.stringify(r.run));
    assert(r.after.hold > 0.7 && r.after.half.aim && r.after.half.fx === 4 && r.after.half.row === 3 && r.after.later.own, "after one blast: " + JSON.stringify(r.after));
    assert(r.auto.blasts >= 2 && r.auto.frames > 60 && r.auto.up, "auto-fire drops the blaster between blasts: " + JSON.stringify(r.auto));
    assert(r.crouch.crouch && r.crouch.f.own && r.crouch.f.row === 7, "crouched: " + JSON.stringify(r.crouch));
    const K = r.keys;
    assert(K.blast.aim && K.blast.row === 5 && K.blast.fx === 0 && K.held.aim && K.held.row === 5 && K.held.fx === 4 && K.up.aim && K.up.row === 0 && K.up.fx === 4, "keys: the hold stays on the snapped target, then follows the keys: " + JSON.stringify(K));
    assert(K.glint && K.lens[1] < -65 && K.lens[1] > -78, "the glint on the hold's lens: " + JSON.stringify(K));
    const S = r.crouch.steep;
    assert(S.was && !S.crouch && S.f.aim && S.f.row === 2 && S.f.fx === 0 && near(S.muzzle, S.want), "a steep shot from the crouch: " + JSON.stringify(S));
    assert(r.fallback.f.own && r.fallback.f.row === 5 && r.fallback.f.fx === 0 && near(r.fallback.muzzle, [36.7, -34.7]) && r.fallback.after.own, "no aim sheet: " + JSON.stringify(r.fallback));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.4 Flyer's Shock Stomp, her special weapon: from the ground the craft hops, dives and slams, untouchable all the way (FUEL spent, a shockwave); in the air it dives at once; level 4 rolls shockwaves along the floor; auto special stomps a crowd and rides out a laser", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "flyer", autoFire: false, autoFlame: false } });
    await page.evaluate(DUMMY);
    const r = await page.evaluate(() => {
      const p = player;
      const out = { label: CH().special.label, name: CH().special.name };
      Object.assign(p, { x: 2000, y: GROUND_Y - p.h, vx: 0, vy: 0, facing: 1, heat: 100 });
      update(1 / 60);
      const pc = centerOf(p);
      const ring = [-130, 90].map((dx) => __dummy("crawler", pc.x + dx - 36, { stun: 99 }));
      const far = __dummy("crawler", pc.x + 500, { stun: 99 });
      input.specialQueued = true;
      update(1 / 60);
      out.start = { phase: p.stomp && p.stomp.phase, up: p.vy < 0, fuel: Math.round(100 - p.heat), cost: Math.round(stats.slam.cost) };
      let top = p.y;
      let dive = 0;
      let guarded = true;
      for (let i = 0; i < 120 && p.stomp; i++) {
        update(1 / 60);
        top = Math.min(top, p.y);
        if (p.stomp && p.stomp.phase === "dive") dive++;
        if (p.stomp) guarded = guarded && p.invuln > 0; // (untouchable from the hop to the slam)
      }
      p.invuln = 0;
      out.slam = { rose: Math.round(GROUND_Y - p.h - top), dive, guarded, landed: !p.stomp && p.onGround, hit: ring.map((e) => Math.round(500 - e.hp)), far: Math.round(500 - far.hp), want: Math.round(stats.slam.damage), fx: kitFx.some((f) => f.type === "slam"), pose: [heroFrame().row, heroArt().stomp.rows[1]] };
      // in the air it dives at once
      Object.assign(p, { y: GROUND_Y - 700, vy: 0, onGround: false, standingOn: null, heat: 100 });
      p.specialCd = 0;
      input.specialQueued = true;
      update(1 / 60);
      out.air = p.stomp && p.stomp.phase;
      // a hit mid-dive doesn't land
      out.diveHurt = hurtPlayer(30, p.x, p.y, null);
      for (let i = 0; i < 90 && p.stomp; i++) update(1 / 60);
      // not enough fuel: nothing
      p.heat = 5;
      p.specialCd = 0;
      popups.length = 0;
      input.specialQueued = true;
      update(1 / 60);
      out.empty = { stomp: !!p.stomp, popup: popups.some((x) => x.text === "NEED FUEL") };
      // level 4: two shockwaves roll along the floor and hit what the blast missed
      upg.flame = 4;
      computeStats();
      p.heat = 100;
      p.specialCd = 0;
      Object.assign(p, { y: GROUND_Y - 300, vy: 0, onGround: false, standingOn: null });
      far.hp = 500;
      input.specialQueued = true;
      for (let i = 0; i < 90 && (p.stomp || i < 2); i++) update(1 / 60);
      out.waves = kitFx.filter((f) => f.type === "groundWave").length;
      for (let i = 0; i < 40; i++) update(1 / 60);
      out.waveHit = Math.round(500 - far.hp);
      // auto special: a crowd round her
      ring.concat(far).forEach((e) => (e.dead = true));
      settings.autoFlame = true;
      p.heat = 100;
      p.specialCd = 0;
      [-90, -40, 60].forEach((dx) => __dummy("crawler", pc.x + dx - 36, { stun: 99 }));
      for (let i = 0; i < 5 && !p.stomp; i++) update(1 / 60);
      out.auto = !!p.stomp;
      // ...and rides out a boss's laser, untouchable
      for (let i = 0; i < 90 && p.stomp; i++) update(1 / 60);
      enemies.forEach((e) => (e.dead = true));
      spawnOverseer();
      game.cinematic = null;
      Object.assign(game.boss, { x: p.x + 900, beam: { on: false, angle: 0, from: 0, to: 0 } });
      out.laser = [stompWanted(stats.slam)];
      game.boss.beam.on = true;
      out.laser.push(stompWanted(stats.slam));
      return out;
    });
    assert(r.label === "STOMP" && r.name === "Shock Stomp", "Flyer's special weapon: " + JSON.stringify(r));
    assert(r.start.phase === "hop" && r.start.up && r.start.fuel === r.start.cost && r.start.cost === 32, "the hop and its fuel: " + JSON.stringify(r.start));
    assert(r.slam.rose > 60 && r.slam.dive > 0 && r.slam.guarded && r.slam.landed && r.slam.hit.every((d) => d >= r.slam.want) && r.slam.far === 0 && r.slam.fx && r.slam.pose[0] === r.slam.pose[1], "the dive and the slam (her stomp rows): " + JSON.stringify(r.slam));
    assert(r.air === "dive" && r.diveHurt === false, "in the air it dives at once, untouchable: " + JSON.stringify(r));
    assert(!r.empty.stomp && r.empty.popup, "no fuel, no stomp: " + JSON.stringify(r.empty));
    assert(r.waves === 2 && r.waveHit > 0, "level 4's floor shockwaves: " + JSON.stringify(r));
    assert(r.auto, "auto special did not stomp the crowd");
    assert(r.laser.join() === "false,true", "auto special and the laser: " + JSON.stringify(r.laser));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.4 co-op and hot-swaps with the new ICs: Chrome and Flyer each play their own kit (her own drones, her own rounds; the HUD panels show MIRROR and FUEL); a hot-swap away packs the drones up and taunted enemies let go, one back deploys them", async () => {
    const { context, page, problems } = await coopRun({ p1: "chrome", p2: "flyer" });
    await page.evaluate(DUMMY);
    const r = await page.evaluate(() => {
      const [c1, c2] = coop.players;
      const [a, b] = [c1.player, c2.player];
      Object.assign(a, { x: 1500, y: GROUND_Y - a.h, vx: 0 });
      Object.assign(b, { x: 2100, y: GROUND_Y - b.h, vx: 0 });
      c2.intro.active = false;
      step(40);
      const out = { chars: [a.char, b.char], drones: [!!a.drones, b.drones ? b.drones.map((d) => d.state).join() : null], owner: b.drones && b.drones.every((d) => d.owner === b) };
      // player 2's drones shoot into player 2's shots
      const t = __dummy("crawler", b.x + 400, { stun: 99 });
      settings.autoFire = true;
      step(40);
      settings.autoFire = false;
      out.rounds = { p2: c2.shots.filter((s) => s.kind === "dart").length + Math.round(500 - t.hp), p1: c1.shots.filter((s) => s.kind === "dart").length };
      t.dead = true;
      // an enemy next to player 2's drone goes after it
      const d0 = b.drones[0];
      const lured = __dummy("crawler", d0.x, { stun: 99 });
      step(1);
      out.lure = lured.lure === d0;
      // Mirror Steel: player 1 (Chrome) reflects, player 2 doesn't
      const src = Object.assign(spawnEnemy("drone", 3200, GROUND_Y - 700, { elite: false }), { hp: 1000, maxHp: 1000, stun: 999 });
      withPlayer(c1, () => ((a.invuln = 0), hurtPlayer(20, src.x, src.y, src)));
      out.reflectP1 = 1000 - src.hp;
      const h = src.hp;
      withPlayer(c2, () => ((b.invuln = 0), hurtPlayer(20, src.x, src.y, src)));
      out.reflectP2 = h - src.hp;
      src.dead = true;
      // the HUD: player 1's MIRROR, player 2's FUEL and passive
      const texts = hudTexts();
      out.hud = ["MIRROR", "FUEL", "P2 FLYER", "STUN 20%", "RICOCHET 12%"].filter((x) => !texts.includes(x));
      // player 2 hot-swaps to Chrome: the drones go, the taunted crawler lets go
      withPlayer(c2, () => switchCharacter("chrome"));
      step(2);
      out.swapAway = { drones: b.drones, lure: lured.lure, target: [a, b].includes(enemyTarget(lured)) || enemyTarget(lured) === player };
      // ...and back to Flyer: they deploy again
      withPlayer(c2, () => switchCharacter("flyer"));
      step(60);
      out.swapBack = b.drones ? b.drones.map((d) => d.state).join() : null;
      lured.dead = true;
      return out;
    });
    assert(r.chars.join() === "chrome,flyer" && r.drones[0] === false && r.drones[1] === "fly,fly,fly" && r.owner, "co-op kits: " + JSON.stringify(r));
    assert(r.rounds.p2 > 0 && r.rounds.p1 === 0 && r.lure, "player 2's drones: " + JSON.stringify(r));
    assert(r.reflectP1 > 0 && r.reflectP2 === 0, "Mirror Steel is Chrome's: " + JSON.stringify(r));
    assert(!r.hud.length, "missing from the HUD: " + r.hud.join(", "));
    assert(r.swapAway.drones === null && r.swapAway.lure === null && r.swapAway.target, "a hot-swap away from Flyer: " + JSON.stringify(r.swapAway));
    assert(r.swapBack === "fly,fly,fly", "a hot-swap back to Flyer: " + r.swapBack);
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.4 five ICs on the menus: Chrome's and Flyer's dossiers and busts on the select (desktop and phone) and the DATABASE, stats over five; their sheets follow the art contract (Chrome's wider frames centred on the feet), with painted stand-ins when the art is missing", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    const r = await page.evaluate(async () => {
      const out = { order: CHARACTER_ORDER.join() };
      for (const id of ["chrome", "flyer"]) {
        document.querySelector(`.char-card[data-ic="${id}"]`).focus();
        await new Promise((ok) => setTimeout(ok, 50));
        const st = document.querySelector("#char-select .cs-stage");
        const art = st.querySelector(".cs-art .cs-bust");
        const face = document.querySelector(`.char-card[data-ic="${id}"] .cs-tile-art img.bust-face`);
        out[id] = {
          shown: st.dataset.ic,
          name: st.querySelector(".cs-name").textContent,
          title: st.querySelector(".cs-title").textContent,
          abilities: st.querySelector(".cs-abilities").textContent,
          art: art.tagName === "IMG" && art.getAttribute("src") === CHARACTERS[id].bust,
          tile: !!face && face.getAttribute("src") === CHARACTERS[id].bust,
          speed: parseFloat([...st.querySelectorAll(".cs-stat")].find((n) => n.textContent.startsWith("SPEED")).querySelector(".cs-stat-fill").style.width),
        };
      }
      // the DATABASE: five entries, each with a face
      openCodex();
      out.codex = [...document.querySelectorAll("#codex-body .codex-entry")].map((e) => [e.querySelector("h3").textContent.split(" //")[0], !!e.querySelector(".codex-bust canvas, .codex-bust img")]);
      closeCodex();
      // in a run: her sheet's wide frames, drawn centred on the feet
      Object.values(sfx).forEach((s) => (s.play = () => {}));
      music.play = () => {};
      settings.character = "chrome";
      startGame();
      skipIntro();
      const p = player;
      const art = heroArt();
      out.sheet = { img: art.img, fw: art.fw, fh: art.fh, rows: sheetRows(IMG[art.img], art.fh), real: art === CHARACTERS.chrome.art };
      const calls = [];
      const df = drawFrame;
      drawFrame = function (img, sx, sy, sw, sh, dx, dy, dw, dh) {
        calls.push([sw, sh, dx, dy, dw, dh]);
        return df.apply(this, arguments);
      };
      try {
        Object.assign(p, { fireAnim: 0, smash: null, smashT: 0, sx: 1, sy: 1, onGround: true, moving: false });
        drawHeroSprite(0, 0, 0);
        // img/chrome3.png failed to load: her painted stand-in, in the same layout
        const keep = IMG.chrome3;
        IMG.chrome3 = new Image();
        try {
          const stand = heroArt();
          out.stand = { img: stand.img, fw: stand.fw, fh: stand.fh, rows: sheetRows(IMG[stand.img], stand.fh) };
          drawHeroSprite(0, 0, 0);
        } finally {
          IMG.chrome3 = keep;
        }
      } finally {
        drawFrame = df;
      }
      out.calls = calls;
      // her superhero landing: row 3 of the landing sheet
      Object.assign(intro, { active: true, phase: "land", t: 0.3 });
      const land = introFrame();
      out.landing = land && { row: land.row, fx: land.fx, fw: land.fw, sheet: land.sheet === IMG.heroLanding3 };
      intro.active = false;
      // the HUD portraits and the drone sheet stand in too
      const opaque = (c) => {
        const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 3; i < d.length; i += 4) n += d[i] > 0;
        return n / (c.width * c.height);
      };
      out.portraits = ["chrome", "flyer"].map((id) => Math.round(opaque(icFallbackPortrait(id)) * 100));
      out.drones = [fallbackDroneSheet().width, fallbackDroneSheet().height, Math.round(opaque(fallbackDroneSheet()) * 100) > 5];
      render(performance.now() / 1000);
      return out;
    });
    assert(r.order === "paine,tetsu,sudo,chrome,flyer", "the IC order: " + r.order);
    for (const [id, name, title, kit] of [["chrome", "CHROME", "IRONCLAD", ["Piledriver", "Mirror Steel", "Concussion", "PASSIVE"]], ["flyer", "FLYER", "BURNER ACE", ["Hornet Drones", "Shock Stomp", "Ricochet"]]]) {
      const x = r[id];
      assert(x.shown === id && x.name === name && x.title === title && kit.every((k) => x.abilities.includes(k)) && x.art && x.tile, `${id}'s dossier: ` + JSON.stringify(x));
    }
    assert(r.chrome.speed < 25 && r.flyer.speed > 85, "speed bars over five ICs: " + JSON.stringify([r.chrome.speed, r.flyer.speed]));
    assert(r.codex.length === 5 && r.codex.every(([, face]) => face) && r.codex.map(([n]) => n).join() === "PAINE,TETSU,SUDO,CHROME,FLYER", "the DATABASE: " + JSON.stringify(r.codex));
    assert(r.sheet.real && r.sheet.img === "chrome3" && r.sheet.fw === 112 && r.sheet.fh === 120 && r.sheet.rows === 6, "her sheet: " + JSON.stringify(r.sheet));
    assert(r.stand.img === "chromeStandIn" && r.stand.fw === 192 && r.stand.fh === 144 && r.stand.rows === 6, "the stand-in sheet: " + JSON.stringify(r.stand));
    const [real, stand] = r.calls;
    assert(real[0] === 112 && real[4] === 112 && real[2] === -56 && real[3] === -115 && real[5] === 120, "the contract's sheet (a wider frame), 1:1 and centred on the feet: " + JSON.stringify(real));
    assert(stand[0] === 192 && stand[4] === 192 && stand[2] === -96 && stand[5] === 144 && stand[3] === 5 - 144, "the stand-in's frame is drawn 1:1, centred on the feet: " + JSON.stringify(stand));
    assert(r.landing && r.landing.row === 3 && r.landing.sheet && r.landing.fw === 80, "her landing row: " + JSON.stringify(r.landing));
    assert(r.portraits.every((k) => k > 90) && r.drones[0] === 160 && r.drones[1] === 24 && r.drones[2], "stand-in portraits / drones: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
    // a phone: the five tiles fit, a tap on Chrome's picks her
    const ph = await open(browser, url, devices["iPhone 13"]);
    const fit = await ph.page.evaluate(() => {
      const tiles = [...document.querySelectorAll(".char-card")].map((c) => c.getBoundingClientRect());
      return { n: tiles.length, ok: tiles.every((b) => b.left >= -0.5 && b.right <= innerWidth + 0.5 && b.width >= 60), side: document.scrollingElement.scrollWidth > innerWidth + 1 };
    });
    await ph.page.click('.char-card[data-ic="chrome"]');
    const picked = await ph.page.evaluate(() => settings.character);
    assert(fit.n === 5 && fit.ok && !fit.side && picked === "chrome", "the select on a phone: " + JSON.stringify({ fit, picked }));
    assert(!ph.problems.length, ph.problems.join("; "));
    await ph.context.close();
  });

  await test("v3.4 THE LEGEND quotes the new weapons' real numbers; Chrome has no resource: a resource pickup is a Mirror surge, Heat Sink isn't offered to her alone, her special input does nothing and the touch button only shows MIRROR", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "chrome", autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const out = {};
      const at = (ch, levels) => {
        player.char = ch;
        Object.keys(upg).forEach((k) => delete upg[k]);
        Object.assign(upg, { zap: 1, flame: 1 }, levels);
        computeStats();
        return stats;
      };
      const line = (id) => LEGEND_LINES[id].text;
      const H = (z) => at("chrome", { zap: z }).hammer;
      const M = (f) => at("chrome", { flame: f }).mirror;
      const D = (z) => at("flyer", { zap: z }).drones;
      const S = (f) => at("flyer", { flame: f }).slam;
      out.checks = {
        hammer2: H(2).damage - H(1).damage === 8 && line("legend.skill.chrome.zap.2").includes("+8"),
        hammer3: Math.abs(H(3).radius / H(2).radius - 1.25) < 1e-9 && line("legend.skill.chrome.zap.3").includes("25% wider"),
        hammer4: Math.abs(H(4).windup / H(3).windup - 0.85) < 1e-9 && line("legend.skill.chrome.zap.4").includes("15% faster"),
        hammer5: H(5).damage - H(4).damage === 10 && H(5).shatter && !H(4).shatter && line("legend.skill.chrome.zap.5").includes("+10"),
        hammer6: H(6).crush === 1.3 && H(5).crush === 1 && line("legend.skill.chrome.zap.6").includes("30% more"),
        hammer7: Math.abs(H(7).radius / H(6).radius - 1.15) < 1e-9 && Math.abs(H(7).windup / H(6).windup - 0.85) < 1e-9 && line("legend.skill.chrome.zap.7").includes("15% faster and 15% wider"),
        hammer8: H(8).damage - H(7).damage === 14 && H(8).quake && line("legend.skill.chrome.zap.8").includes("+14"),
        stun: line("legend.skill.chrome.zap.1").includes("1s") && HAMMER.stun === 1,
        mirror: [1, 2, 4, 6].every((f, i) => Math.round(M(f).pct * 100) === [15, 20, 25, 35][i] && line(`legend.skill.chrome.flame.${f}`).includes(`${[15, 20, 25, 35][i]}%`)),
        mirrorPerks: M(3).stagger && !M(2).stagger && M(5).splash && !M(4).splash && M(6).charge && MIRROR.charge === 1.4 && line("legend.skill.chrome.flame.6").includes("+40%"),
        drones2: D(2).damage - D(1).damage === 1 && line("legend.skill.flyer.zap.2").includes("+1"),
        drones3: Math.abs(D(2).cooldown / D(3).cooldown - 1.2) < 0.01 && line("legend.skill.flyer.zap.3").includes("20% faster"),
        drones4: D(4).hp / D(3).hp === 1.5 && D(4).repair < D(3).repair && line("legend.skill.flyer.zap.4").includes("+50% drone HP"),
        drones5: D(5).damage - D(4).damage === 2 && D(5).taunt > D(4).taunt && line("legend.skill.flyer.zap.5").includes("+2"),
        drones6: D(6).pierce === 1 && D(5).pierce === 0,
        drones7: Math.abs(D(6).cooldown / D(7).cooldown - 1.2) < 0.02 && line("legend.skill.flyer.zap.7").includes("20% faster"),
        drones8: D(8).damage - D(7).damage === 3 && D(8).damage === 12 && line("legend.skill.flyer.zap.8").includes("twelve"),
        slam2: Math.abs(S(2).damage / S(1).damage - 1.3) < 1e-9 && line("legend.skill.flyer.flame.2").includes("30% more"),
        slam3: Math.round(S(3).cost) === 26 && Math.round(S(2).cost) === 32 && line("legend.skill.flyer.flame.3").includes("26 fuel instead of 32"),
        slam4: S(4).waves && !S(3).waves,
        slam5: Math.abs(S(5).damage / S(4).damage - 1.3) < 1e-9,
        slam6: S(6).burn && !S(5).burn,
      };
      at("chrome", {});
      // a resource pickup: Chrome's is a Mirror surge (no meter to fill)
      const p = player;
      const heat = p.heat;
      applyPowerup("heat");
      out.surge = { heat: p.heat === heat, surge: p.mirrorSurge > 0, pct: Math.round(reflectPct() * 100), meter: `${kitMeter().label} ${kitMeter().value}` };
      // Heat Sink: never offered to Chrome alone (nor on her loadout wall)
      let sinks = 0;
      for (let i = 0; i < 200; i++) sinks += rollChoices().filter((c) => c.id === "sink").length;
      out.sinks = sinks;
      openLoadout();
      out.wallSink = !!loadoutGrid.querySelector('.card[data-id="sink"]');
      closeLoadout();
      // the special input does nothing but say so
      popups.length = 0;
      input.specialQueued = true;
      update(1 / 60);
      out.special = { queued: input.specialQueued, popup: popups.map((x) => x.text) };
      // the touch button shows Mirror Steel's state and lets touches through
      syncSpecialButton();
      const btn = document.querySelector(".btn-flame");
      out.button = { text: btn.textContent, passive: btn.classList.contains("passive"), events: getComputedStyle(btn).pointerEvents };
      // ...and Flyer's, her FUEL (and her resource pickup fills it)
      switchCharacter("flyer");
      p.heat = 10;
      applyPowerup("heat");
      syncSpecialButton();
      out.flyer = { heat: p.heat, text: btn.textContent, passive: btn.classList.contains("passive"), sinks: 0 };
      for (let i = 0; i < 200; i++) out.flyer.sinks += rollChoices().filter((c) => c.id === "sink").length;
      return out;
    });
    const bad = Object.entries(r.checks).filter(([, ok]) => !ok).map(([k]) => k);
    assert(!bad.length, "a line quotes a number the game doesn't use: " + bad.join(", "));
    assert(r.surge.heat && r.surge.surge && r.surge.pct === 30 && r.surge.meter === "MIRROR 30%", "Chrome's resource pickup: " + JSON.stringify(r.surge));
    assert(r.sinks === 0 && !r.wallSink, "Heat Sink offered to Chrome: " + JSON.stringify(r));
    assert(r.special.queued === false && r.special.popup.includes("MIRROR STEEL: ALWAYS ON"), "Chrome's special input: " + JSON.stringify(r.special));
    assert(r.button.text === "MIRROR 30%" && r.button.passive && r.button.events === "none", "Chrome's touch button: " + JSON.stringify(r.button));
    assert(r.flyer.heat === 60 && r.flyer.text === "STOMP" && !r.flyer.passive && r.flyer.sinks > 0, "Flyer's fuel and button: " + JSON.stringify(r.flyer));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // ---- v3.4 SYSTEMS ----
  // Weapons (the IC's primary and special) out of the skill pool: the WEAPON
  // UPGRADE screen after the Overseer and NULL, the WEAPON CRATE; the LIVES
  // setting; GAME SPEED in frame(); the score's parts and the legacy board.
  await test("v3.4 skill pool: level-up offers (rare, milestone, rerolled), the loadout wall and the respec are the 6 perks (v3.6: the attack perks parked), never a weapon, Shock Stomp or a parked perk; all of them get offered", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    const menu = await page.evaluate(() => {
      openLoadout();
      const wall = [...loadoutGrid.children].map((c) => c.dataset.id);
      closeLoadout();
      return { wall, pool: UPGRADES.map((u) => u.id), flagged: UPGRADES.filter((u) => u.weapon).map((u) => u.id), kinds: UPGRADES.map((u) => skillKind(u)).join() };
    });
    await startRun(page, { settings: { loadout: ["legs", "clock"] } });
    const r = await page.evaluate(() => {
      const seen = new Set();
      const banned = [];
      const note = (list) => list.forEach((c) => (seen.add(c.id), ["zap", "flame", "stomp", "orbit", "missile", "chain"].includes(c.id) && banned.push(c.id)));
      for (let i = 0; i < 2000; i++) {
        progress.rareCache = i % 4 === 0; // NULL's cache
        progress.level = (i % 13) + 2; // milestones (every 4th) too
        note(rollChoices());
      }
      Object.assign(progress, { rareCache: false, level: 1, xp: 0 });
      gainXp(xpForLevel(1));
      update(1 / 60);
      const open = game.state;
      for (let i = 0; i < 3; i++) {
        rerollChoices();
        note(currentChoices);
      }
      chooseUpgrade(0, true);
      pauseGame();
      openRespec();
      const respec = [...respecList.querySelectorAll(".respec-name")].map((n) => n.textContent);
      closeRespec();
      resumeGame();
      // everything maxed: the Repair Kit, still never a weapon
      UPGRADES.forEach((u) => (upg[u.id] = u.max));
      const maxed = rollChoices().map((c) => c.id);
      return { seen: [...seen].sort(), banned, open, respec, maxed };
    });
    const pool = ["clock", "heart", "legs", "magnet", "sink", "armor"].sort();
    assert(JSON.stringify([...menu.pool].sort()) === JSON.stringify(pool) && !menu.flagged.length, "the perk pool should be the 6 perks (none flagged as a weapon): " + JSON.stringify(menu));
    assert(menu.kinds === "PASSIVE,PASSIVE,PASSIVE,PASSIVE,PASSIVE,PASSIVE", "the perks on offer are all PASSIVE (v3.6: the ATTACK ones are parked): " + menu.kinds);
    assert(JSON.stringify(menu.wall) === JSON.stringify(menu.pool), "the loadout wall should be the perks: " + menu.wall.join());
    assert(!r.banned.length, "a level-up offered a weapon, Shock Stomp or a parked perk: " + r.banned.join());
    assert(JSON.stringify(r.seen) === JSON.stringify(pool), "every perk should get offered: " + r.seen.join());
    assert(r.open === "levelup" && r.respec.length === 6 && !r.respec.some((n) => /Bow|Flame|Stomp|Blade|Iaido|EMP|Dilation/.test(n)), "respec rows: " + JSON.stringify(r.respec));
    assert(r.maxed.join() === "_heal", "all perks maxed should offer the Repair Kit: " + r.maxed.join());
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.4 weapon screen: the Overseer's and NULL's kills open a WEAPON UPGRADE (PRIMARY +2 / SPECIAL +2 / BOTH +1) after their data core's level-up; picks raise upg.zap / upg.flame and the kit's stats, keep NULL's RARE CACHE, show on the HUD; no rerolls", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    await startRun(page, { settings: { character: "paine", loadout: ["legs", "magnet"] } });
    const r = await page.evaluate(() => {
      const out = {};
      const run = (n, until = () => false) => {
        for (let i = 0; i < n && !until(); i++) update(1 / 60);
      };
      const grab = () => gems.forEach((g) => Object.assign(g, { x: player.x, y: player.y + 40, vx: 0, vy: 0 }));
      // the Overseer falls: its data core (a level-up) and, a moment later, its armory
      overseerDefeated({ x: player.x + 300, y: GROUND_Y - 300, w: 200, h: 200, type: "overseer" });
      out.queued = weaponOffers.map((o) => o.source).join();
      grab();
      run(30, () => game.state !== "playing");
      out.first = { state: game.state, weapon: weaponScreen };
      chooseUpgrade(0, true);
      run(Math.ceil(WEAPON_UP.bossDelay * 60) + 30, () => game.state !== "playing");
      const title = document.getElementById("levelup-title").textContent;
      out.screen = { state: game.state, source: weaponScreen, cards: currentChoices.map((c) => `${c.id}+${c.steps}`).join(), title, sub: document.getElementById("levelup-sub").textContent, reroll: rerollBtn.hidden, coat: levelUpEl.classList.contains("weapon-up"), names: [...cardsEl.querySelectorAll(".card-name")].map((n) => n.textContent) };
      // no reroll here (R or the button does nothing, and costs nothing)
      const rerolls = progress.rerolls;
      rerollChoices();
      out.screen.rerolls = progress.rerolls === rerolls && currentChoices.map((c) => c.id).join() === "zap,flame,_both";
      const bow0 = stats.bow.damage;
      chooseUpgrade(0, true); // PRIMARY +2
      out.primary = { zap: lv("zap"), flame: lv("flame"), bow: [bow0, stats.bow.damage], state: game.state, coat: levelUpEl.classList.contains("weapon-up"), ups: progress.weaponUps };
      // NULL: the reward, its data core (the RARE CACHE) and its stash.
      // v3.5.2: the core flies to you; its level-up (all rare: the cache) comes first
      nullFx.death = { x: player.x + 600, y: GROUND_Y - 200, w: 80, h: 120, facing: -1, t: 0, rewarded: false };
      run(240, () => game.state !== "playing");
      out.nullQueued = weaponOffers.map((o) => o.source).join();
      out.cache = progress.rareCache;
      out.nullCore = { state: game.state, weapon: weaponScreen, allRare: currentChoices.length > 0 && currentChoices.every((c) => c.rare) };
      chooseUpgrade(0, true);
      run(Math.ceil(WEAPON_UP.bossDelay * 60) + 30, () => game.state !== "playing");
      out.nullScreen = { state: game.state, source: weaponScreen };
      const both = currentChoices.findIndex((c) => c.id === "_both");
      const before = [lv("zap"), lv("flame")];
      progress.rareCache = true; // (as after a MILESTONE's level-up, which keeps it: a weapon pick doesn't spend it either)
      chooseUpgrade(both, true); // BOTH +1
      out.both = { before, after: [lv("zap"), lv("flame")], cacheKept: progress.rareCache };
      // the HUD: both weapons and their levels
      const texts = [];
      const h = hudText;
      hudText = function (t) {
        texts.push(String(t));
        return h.apply(this, arguments);
      };
      upg.zap = 8;
      render(performance.now() / 1000);
      hudText = h;
      out.hud = texts;
      return out;
    });
    assert(r.queued === "overseer" && r.first.state === "levelup" && r.first.weapon === null, "the Overseer: its data core's level-up first: " + JSON.stringify(r));
    assert(r.screen.state === "levelup" && r.screen.source === "overseer" && r.screen.cards === "zap+2,flame+2,_both+1" && r.screen.title === "WEAPON UPGRADE" && /Overseer/.test(r.screen.sub) && r.screen.reroll && r.screen.coat, "the Overseer's weapon screen: " + JSON.stringify(r.screen));
    assert(r.screen.names.join() === "Cyber Bow,Flame On,Cyber Bow + Flame On" && r.screen.rerolls, "weapon cards / rerolls: " + JSON.stringify(r.screen));
    assert(r.primary.zap === 3 && r.primary.flame === 1 && r.primary.bow[1] > r.primary.bow[0] && r.primary.state === "playing" && !r.primary.coat && r.primary.ups === 2, "PRIMARY +2: " + JSON.stringify(r.primary));
    assert(r.nullQueued === "nullptr" && r.cache && r.nullCore.state === "levelup" && r.nullCore.weapon === null && r.nullCore.allRare, "NULL: its data core's level-up (all rare) first: " + JSON.stringify(r));
    assert(r.nullScreen.state === "levelup" && r.nullScreen.source === "nullptr", "NULL's weapon screen: " + JSON.stringify(r));
    assert(r.both.after[0] === r.both.before[0] + 1 && r.both.after[1] === r.both.before[1] + 1 && r.both.cacheKept, "BOTH +1 (and a RARE CACHE kept for the next level-up): " + JSON.stringify(r.both));
    assert(r.hud.includes("MAX") && r.hud.includes(String(r.both.after[1])), "the HUD should show the weapon levels (MAX when maxed): " + JSON.stringify(r.hud));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.4 weapon crate: a rare drop (kills, elites, breakable crates; not too early, not too often, a pity timer, one at a time); it lands under a beam, the HUD points at it off screen, it blinks and fades; touching it opens a WEAPON CRATE screen (+1 to one weapon)", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    await startRun(page, { settings: { character: "sudo", loadout: ["legs", "magnet"], autoFire: false } });
    const r = await page.evaluate(() => {
      const out = {};
      const C = WEAPON_CRATE;
      director.nextBossAt = 1e9; // (no boss walks in as the clock jumps: v3.5.2 its entrance holds the crate's screen)
      const rnd = Math.random;
      const x = player.x + 600;
      const y = GROUND_Y - 300;
      const reset = (t, last = 0) => {
        weaponCrates.length = 0;
        crateLog.last = last;
        game.time = t;
      };
      try {
        reset(C.firstAfter - 1);
        Math.random = () => 0;
        out.early = maybeWeaponCrate(x, y, "elite");
        reset(C.firstAfter + 30, C.firstAfter + 30 - (C.minGap - 1));
        out.tooSoon = maybeWeaponCrate(x, y, "elite");
        reset(C.firstAfter + 10);
        Math.random = () => C.chance + 0.0001;
        out.kill = [maybeWeaponCrate(x, y, "kill"), maybeWeaponCrate(x, y, "elite")];
        out.oneAtATime = !maybeWeaponCrate(x, y, "crate");
        reset(C.firstAfter + 10);
        Math.random = () => (C.eliteChance + C.chance) / 2;
        out.elite = [maybeWeaponCrate(x, y, "kill"), maybeWeaponCrate(x, y, "elite")];
        reset(C.firstAfter + 10);
        Math.random = () => (C.crateChance + C.eliteChance) / 2;
        out.crate = [maybeWeaponCrate(x, y, "elite"), maybeWeaponCrate(x, y, "crate")];
        reset(C.pity + 1);
        Math.random = () => 0.999;
        out.pity = maybeWeaponCrate(x, y, "kill");
        // through the game's own hooks: a kill (killEnemy) and a smashed crate (world.js)
        reset(C.pity * 3);
        const e = spawnEnemy("crawler", x, GROUND_Y - ENEMY_TYPES.crawler.h, { elite: false });
        damageEnemy(e, e.hp + 5, { source: "test" });
        out.byKill = weaponCrates.length;
        reset(C.pity * 3);
        const box = crates.find((k) => k.alive);
        damageCrate(box, 999);
        out.byCrate = weaponCrates.length;
      } finally {
        Math.random = rnd;
      }
      // it falls, lands and hovers; THE LEGEND names it the first time
      reset(C.pity * 3);
      neonNotes.length = 0;
      narrator.crateTold = false;
      const dropped0 = crateLog.dropped;
      spawnWeaponCrate(player.x + 900, GROUND_Y - 400);
      for (let i = 0; i < 120; i++) update(1 / 60);
      const c = weaponCrates[0];
      out.landed = { onGround: c && c.onGround, y: c && c.y + c.h, toast: game.toast && game.toast.text, note: neonNotes.some((n) => n.legend && /WEAPON CRATE|Weapon crate/.test(n.text)), dropped: crateLog.dropped - dropped0 };
      // off screen: a gold arrow at the edge points at it
      c.x = Math.min(WORLD_W - c.w, camera.x + W + 1200);
      render(0); // (time 0: the arrow's bob is at rest, so its middle is where we look)
      const px = (sx, sy) => {
        const d = ctx.getImageData(Math.round(sx * renderScale), Math.round(sy * renderScale), 1, 1).data;
        return [d[0], d[1], d[2]];
      };
      out.arrow = px(W - 70 + 8, clamp(c.y + c.h / 2 - camera.y, 220, H - 140));
      // it blinks out at the end of its life
      c.life = 0.02;
      update(1 / 60);
      update(1 / 60);
      out.faded = weaponCrates.length;
      // touching one opens the crate's screen: +1 to one weapon
      spawnWeaponCrate(player.x + player.w / 2, player.y + player.h / 2);
      weaponCrates[0].vy = 0;
      for (let i = 0; i < 10 && game.state === "playing"; i++) update(1 / 60);
      out.screen = { state: game.state, source: weaponScreen, cards: currentChoices.map((k) => `${k.id}+${k.steps}`).join(), taken: crateLog.taken, left: weaponCrates.length };
      const f0 = lv("flame");
      chooseUpgrade(1, true);
      out.picked = { flame: [f0, lv("flame")], zap: lv("zap"), state: game.state };
      return out;
    });
    assert(r.early === false && r.tooSoon === false, "a crate dropped too early or too soon after the last: " + JSON.stringify(r));
    assert(r.kill[0] === false && r.kill[1] === true && r.oneAtATime, "the chances (a kill < an elite) and one at a time: " + JSON.stringify(r));
    assert(r.elite[0] === false && r.elite[1] === true && r.crate[0] === false && r.crate[1] === true, "elite / breakable crate chances: " + JSON.stringify(r));
    assert(r.pity === true && r.byKill === 1 && r.byCrate === 1, "the pity timer, or the kill / crate hooks: " + JSON.stringify(r));
    assert(r.landed.onGround && r.landed.y === 990 && /WEAPON CRATE/.test(r.landed.toast) && r.landed.note && r.landed.dropped === 1, "the drop: " + JSON.stringify(r.landed));
    assert(r.arrow[0] > 200 && r.arrow[1] > 150 && r.arrow[2] < 160, "no gold arrow at the screen edge for a crate off screen: " + JSON.stringify(r.arrow));
    assert(r.faded === 0, "the crate did not fade at the end of its life");
    assert(r.screen.state === "levelup" && r.screen.source === "crate" && r.screen.cards === "zap+1,flame+1" && r.screen.taken === 1 && r.screen.left === 0, "picking it up: " + JSON.stringify(r.screen));
    assert(r.picked.flame[1] === r.picked.flame[0] + 1 && r.picked.zap === 1 && r.picked.state === "playing", "SPECIAL +1: " + JSON.stringify(r.picked));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.4 maxed weapons: a maxed weapon is never offered (a SUPPLY CACHE takes its place, steps stop at the max); both maxed, a crate or a boss hands out the cache straight away (heal 40% + half a level of XP)", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    await startRun(page, { settings: { character: "tetsu", loadout: ["legs", "magnet"] } });
    const r = await page.evaluate(() => {
      const out = {};
      const offer = (source) => weaponChoices(source).map((c) => `${c.id}+${c.steps}`).join();
      const max = { zap: upgradeInfo(WEAPON.zap).max, flame: upgradeInfo(WEAPON.flame).max };
      out.max = max;
      upg.zap = max.zap;
      out.zapMaxed = { boss: offer("overseer"), crate: offer("crate") };
      upg.flame = max.flame - 1;
      out.oneLeft = offer("nullptr");
      upg.zap = 1;
      upg.flame = max.flame;
      out.flameMaxed = offer("crate");
      // the cache card on a screen: heal + XP
      queueWeaponUpgrade("crate");
      update(1 / 60);
      out.screen = { state: game.state, cards: currentChoices.map((c) => c.id).join(), names: [...cardsEl.querySelectorAll(".card-name")].map((n) => n.textContent).join() };
      player.hp = 20;
      const xp0 = progress.xp + progress.pending * 1e6;
      chooseUpgrade(1, true);
      out.cache = { hp: player.hp, heal: 20 + Math.round(stats.maxHp * WEAPON_UP.cacheHeal), xp: progress.xp + progress.pending * 1e6 > xp0, zap: lv("zap"), state: game.state };
      // both maxed: no screen, the cache straight away
      upg.zap = max.zap;
      player.hp = 20;
      popups.length = 0;
      queueWeaponUpgrade("crate");
      update(1 / 60);
      out.both = { state: game.state, hp: player.hp, popup: popups.some((p) => /SUPPLY CACHE/.test(p.text)), queue: weaponOffers.length };
      return out;
    });
    assert(r.zapMaxed.boss === "flame+2,_cache+0" && r.zapMaxed.crate === "flame+1,_cache+0", "a maxed primary was offered: " + JSON.stringify(r));
    assert(r.oneLeft === "flame+1,_cache+0", "a weapon one level from its max should offer +1: " + r.oneLeft);
    assert(r.flameMaxed === "zap+1,_cache+0", "a maxed special was offered: " + r.flameMaxed);
    assert(r.screen.state === "levelup" && r.screen.cards === "zap,_cache" && /Supply Cache/i.test(r.screen.names), "the cache card: " + JSON.stringify(r.screen));
    assert(r.cache.hp === r.cache.heal && r.cache.xp && r.cache.zap === 1 && r.cache.state === "playing", "the supply cache: " + JSON.stringify(r.cache));
    assert(r.both.state === "playing" && r.both.hp > 20 && r.both.popup && r.both.queue === 0, "both maxed: " + JSON.stringify(r.both));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.4 LIVES setting: 1 by default, 3 in the settings (saved, read when the next run starts); 1 life: one HUD chip and the first death ends the run; NULL's reward at 1 life is a full restore and +1 to each weapon (3 lives: a life back)", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    const menu = await page.evaluate(() => ({
      lives: settings.lives,
      pressed: document.querySelector('[data-setting="lives"][aria-pressed="true"]').dataset.value,
      buttons: [...document.querySelectorAll('[data-setting="lives"]')].map((b) => b.dataset.value).join(),
    }));
    await startRun(page, { settings: { character: "paine" } });
    const one = await page.evaluate(() => {
      const out = { lives: game.lives, max: MAX_LIVES };
      // the HUD: one chip (drawn in the IC's colour)
      let chips = 0;
      const fill = ctx.fill;
      ctx.fill = function () {
        if (ctx.fillStyle === CH().color.toLowerCase() || ctx.fillStyle === "rgba(255, 255, 255, 0.15)") chips++;
        return fill.apply(this, arguments);
      };
      render(performance.now() / 1000);
      ctx.fill = fill;
      out.chips = chips;
      // NULL's reward at 1 life: no life to give back
      player.hp = 10;
      const before = [lv("zap"), lv("flame")];
      neonNotes.length = 0;
      nullReward();
      out.reward = { lives: game.lives, hp: player.hp === stats.maxHp, before, after: [lv("zap"), lv("flame")], banner: game.banner.text, cache: progress.rareCache, note: neonNotes.some((n) => n.legend) };
      // the first death ends the run
      player.invuln = 0;
      player.hp = 0;
      update(1 / 60);
      out.dead = { state: game.state, lives: game.lives, lost: game.livesLost };
      return out;
    });
    await page.waitForFunction(() => !document.getElementById("overlay").hidden);
    const over = await page.evaluate(() => [...document.querySelectorAll("#overlay-stats dt")].map((dt) => `${dt.textContent}=${dt.nextElementSibling.textContent}`));
    // 3 lives, picked in the settings (on the menu): saved, and the next run has them
    await page.evaluate(() => setState("menu"));
    await page.click('[data-setting="lives"][data-value="3"]');
    const saved = await page.evaluate(() => ({ lives: settings.lives, stored: JSON.parse(localStorage.getItem("cp2d77-settings")).lives }));
    await startRun(page, { settings: { character: "paine" } });
    const three = await page.evaluate(() => {
      const out = { lives: game.lives, max: MAX_LIVES };
      // changed mid-run: it waits for the next run
      settings.lives = 1;
      player.hp = 0;
      player.invuln = 0;
      update(1 / 60);
      out.afterDeath = { lives: game.lives, state: game.state };
      settings.lives = 3;
      game.lives = 2;
      nullReward();
      out.reward = { lives: game.lives, banner: game.banner.text };
      return out;
    });
    assert(menu.lives === 1 && menu.pressed === "1" && menu.buttons === "1,3", "LIVES should default to 1 with a 1 / 3 switch: " + JSON.stringify(menu));
    assert(one.lives === 1 && one.max === 1 && one.chips === 1, "1 life: one chip on the HUD: " + JSON.stringify(one));
    assert(one.reward.lives === 1 && one.reward.hp && one.reward.after[0] === one.reward.before[0] + 1 && one.reward.after[1] === one.reward.before[1] + 1 && /FULL RESTORE \/\/ WEAPONS \+1/.test(one.reward.banner) && one.reward.cache && one.reward.note, "NULL's reward at 1 life: " + JSON.stringify(one.reward));
    assert(one.dead.state === "over" && one.dead.lives === 0 && one.dead.lost === 0, "1 life: the first death should end the run: " + JSON.stringify(one.dead));
    assert(over.includes("Lives used=1/1"), "the game-over rows: " + JSON.stringify(over));
    assert(saved.lives === 3 && saved.stored === 3, "the 3 lives setting was not saved (as a number): " + JSON.stringify(saved));
    assert(three.lives === 3 && three.max === 3 && three.afterDeath.lives === 2 && three.afterDeath.state === "playing", "3 lives (a mid-run change waits): " + JSON.stringify(three));
    assert(three.reward.lives === 3 && /\+1 LIFE/.test(three.reward.banner), "NULL's reward at 3 lives: " + JSON.stringify(three.reward));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.4 LIVES in co-op at 1 life: the team's single life; a player who goes down is knocked out while the partner fights on; NULL's reward brings them back; both down ends the run", async () => {
    const { context, page, problems } = await coopRun({ p2: "tetsu" });
    const r = await page.evaluate(() => {
      const [c1, c2] = coop.players;
      const [a, b] = [c1.player, c2.player];
      const out = { lives0: game.lives, max: MAX_LIVES };
      b.invuln = 0;
      b.hp = 0;
      step(2);
      out.p2down = { out: c2.out, hidden: b.hidden, lives: game.lives, state: game.state, p1ok: !a.hidden && a.hp > 0 };
      step(60);
      out.stillOut = c2.out;
      // NULL falls: its reward brings player 2 back on a life
      nullReward();
      out.banner = game.banner.text;
      step(2);
      out.back = { out: c2.out, intro: c2.intro.active, lives: game.lives };
      step(Math.round(COOP.respawnDelay * 60) + 150);
      // both down: game over
      a.invuln = b.invuln = 0;
      a.hp = 0;
      b.hp = 0;
      step(4);
      out.over = { state: game.state, coop: !!(lbRun && lbRun.entry.coop), lives: lbRun && lbRun.entry.lives };
      return out;
    });
    assert(r.lives0 === 1 && r.max === 1, "co-op at 1 life: one shared life: " + JSON.stringify(r));
    assert(r.p2down.out && r.p2down.hidden && r.p2down.lives === 1 && r.p2down.state === "playing" && r.p2down.p1ok && r.stillOut, "player 2 should be knocked out, player 1 fighting on: " + JSON.stringify(r.p2down));
    assert(/PARTNER BACK IN/.test(r.banner) && !r.back.out && r.back.intro && r.back.lives === 1, "NULL's reward did not bring player 2 back: " + JSON.stringify(r));
    assert(r.over.state === "over" && r.over.coop && r.over.lives === 1, "both down: " + JSON.stringify(r.over));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.4 GAME SPEED: 60% by default (80% / 100% in the settings); frame() scales the real frame time into steps of at most 1/60 s (smooth at 60 and 144 Hz), update() stays in game time; the menus and the game-over screen keep real time; the score knows the speed", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    const menu = await page.evaluate(() => ({ speed: settings.gameSpeed, mul: gameSpeed(), pressed: document.querySelector('[data-setting="gameSpeed"][aria-pressed="true"]').dataset.value, buttons: [...document.querySelectorAll('[data-setting="gameSpeed"]')].map((b) => b.dataset.value).join() }));
    await page.click('[data-setting="gameSpeed"][data-value="80"]');
    const clicked = await page.evaluate(() => settings.gameSpeed);
    await page.evaluate(() => {
      settings.gameSpeed = 60;
      applySettings();
    });
    await startRun(page);
    const r = await page.evaluate(() => {
      const out = {};
      const raf = window.requestAnimationFrame;
      window.requestAnimationFrame = () => 0; // (frame() is stepped by hand here)
      const steps = [];
      const u = update;
      update = function (dt) {
        steps.push(Math.round(dt * 1e6) / 1e6);
        return u.apply(this, arguments);
      };
      const tick = (ms) => {
        steps.length = 0;
        const t0 = game.time;
        lastTime = 10000;
        frame(10000 + ms);
        return { steps: steps.slice(), game: Math.round((game.time - t0) * 1e6) / 1e6 };
      };
      try {
        resetRunStats();
        out.at60 = tick(1000 / 60);
        out.at144 = tick(1000 / 144);
        out.long = tick(100); // (a long frame: capped at 0.1 s, then split)
        settings.gameSpeed = 80;
        out.at80 = tick(1000 / 60);
        settings.gameSpeed = 100;
        out.at100 = tick(1000 / 60);
        out.speedAfter = runSpeed();
        settings.gameSpeed = 60;
        // update() itself: game time, whatever the setting
        steps.length = 0;
        const t0 = game.time;
        u(1 / 60);
        out.update = Math.round((game.time - t0) * 1e6) / 1e6;
        // a level-up is a menu: frame() doesn't step the game
        gainXp(xpForLevel(progress.level));
        u(1 / 60);
        out.levelup = { state: game.state, ...tick(1000 / 60) };
        chooseUpgrade(0, true);
        // the game-over screen counts real time
        lose();
        const o0 = game.overTime;
        tick(50);
        out.over = Math.round((game.overTime - o0) * 1000);
      } finally {
        update = u;
        window.requestAnimationFrame = raf;
      }
      return out;
    });
    const near = (a, b) => Math.abs(a - b) < 1e-5;
    assert(menu.speed === 60 && near(menu.mul, 0.6) && menu.pressed === "60" && menu.buttons === "60,80,100" && clicked === 80, "GAME SPEED setting: " + JSON.stringify({ menu, clicked }));
    assert(r.at60.steps.length === 1 && near(r.at60.steps[0], 0.01) && near(r.at60.game, 0.01), "60 Hz at 60%: one step of 0.01 s: " + JSON.stringify(r.at60));
    assert(r.at144.steps.length === 1 && near(r.at144.steps[0], 0.6 / 144), "144 Hz at 60%: one step of 0.6/144 s: " + JSON.stringify(r.at144));
    assert(near(r.long.game, 0.06) && r.long.steps.length === 4 && r.long.steps.every((s) => s <= 1 / 60 + 1e-5), "a long frame is split into steps of at most 1/60 s: " + JSON.stringify(r.long));
    assert(near(r.at80.game, 0.8 / 60) && near(r.at100.game, 1 / 60), "80% / 100%: " + JSON.stringify({ at80: r.at80, at100: r.at100 }));
    assert(r.speedAfter > 60 && r.speedAfter < 100, "the run's speed should be the game-time average of what was played: " + r.speedAfter);
    assert(near(r.update, 1 / 60), "update() should stay in game time: " + r.update);
    assert(r.levelup.state === "levelup" && r.levelup.steps.length === 0 && r.levelup.game === 0, "frame() stepped the game under a level-up: " + JSON.stringify(r.levelup));
    assert(r.over === 50, "the game-over screen should count real time: " + r.over);
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.4 score: scoreRun examples (the parts, the MODE multiplier for lives and speed, no time term, never below 0, every bot win above every bot loss); the run counts kill value, damage without overkill and boss times; the game-over screen shows the breakdown", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    const r = await page.evaluate(() => {
      const win = { kills: 598, killXp: 1077, damage: 34813, bossTimes: { overseer: 62.9, nullptr: 65.5, goat: 56.8 }, level: 14, won: true, bossesDefeated: 3, livesLost: 0, lives: 1, speed: 60 };
      const out = { parts: scoreParts(win), win: scoreRun(win) };
      out.fast = scoreRun({ ...win, lives: 3, speed: 100 }); // x0.7 x1.4 = x0.98
      out.mid = scoreMode({ lives: 3, speed: 80 });
      out.noTime = scoreRun({ ...win, time: 99999 }) === out.win;
      out.slowBoss = scoreParts({ ...win, bossTimes: { overseer: 500, nullptr: 65.5, goat: 56.8 } }).speed;
      out.unfinished = scoreParts({ ...win, bossesDefeated: 1 }).speed; // (only the bosses that fell count)
      out.lost = scoreRun({ kills: 300, killXp: 500, damage: 9000, bossTimes: { overseer: 90 }, level: 9, won: false, bossesDefeated: 1, livesLost: 2, lives: 3, speed: 80 });
      out.floor = scoreRun({ livesLost: 9, lives: 3 });
      // the calibration's extremes (the balance bot): the weakest win beats the strongest loss
      out.weakWin = scoreRun({ killXp: 643, damage: 23726, bossTimes: { overseer: 162, nullptr: 159, goat: 121 }, level: 13, won: true, bossesDefeated: 3 });
      out.bestLoss = scoreRun({ killXp: 1268, damage: 38000, bossTimes: { overseer: 13, nullptr: 27.5 }, level: 15, won: false, bossesDefeated: 2 });
      out.rows = scoreBreakdown({ ...win, livesLost: 1, lives: 3, speed: 80 });
      return out;
    });
    const p = r.parts;
    assert(p.kills === 1077 * 3 && p.damage === Math.round(34813 / 12) && p.levels === 13 * 150 && p.bosses === 1000 + 1500 + 2500 && p.win === 5000 && p.livesLost === 0, "the parts: " + JSON.stringify(p));
    assert(p.speed === Math.round(57.1 * 12) + Math.round(54.5 * 12) + Math.round(63.2 * 12), "SPEED: 12 a second under the 2:00 par: " + p.speed);
    assert(r.win === Object.values(p).reduce((a, b) => a + b, 0) && r.win > 15000 && r.win < 25000, "a typical win, 1 life at 60%: " + r.win);
    assert(r.fast === Math.round(r.win * 0.98) && r.mid.mul === 0.84 && r.mid.lives === 3 && r.mid.speed === 80, "MODE multipliers: " + JSON.stringify({ fast: r.fast, mid: r.mid }));
    assert(Object.values(p).every((v) => v <= r.win / 2), "no part should be more than half a typical win: " + JSON.stringify(p));
    assert(r.noTime && r.slowBoss === Math.round(54.5 * 12) + Math.round(63.2 * 12) && r.unfinished === Math.round(57.1 * 12), "time / slow bosses / unfinished fights: " + JSON.stringify(r));
    assert(r.lost === Math.round((500 * 3 + 750 + 360 + 8 * 150 + 1000 - 800) * 0.84), "a 3-life loss at 80%: " + r.lost);
    assert(r.floor === 0, "below 0: " + r.floor);
    assert(r.weakWin > r.bestLoss, "the weakest bot win should beat the strongest bot loss: " + JSON.stringify({ weakWin: r.weakWin, bestLoss: r.bestLoss }));
    const labels = r.rows.map((x) => x[0]).join();
    assert(labels === "KILLS,DAMAGE,SPEED,LEVELS,BOSSES,WIN,LIVES LOST,MODE,TOTAL", "breakdown rows: " + labels);
    const num = (s) => Number(String(s).replace(/[^\d.-]/g, ""));
    const sum = r.rows.slice(0, 7).reduce((a, x) => a + num(x[2]), 0);
    assert(r.rows[7][2] === "x0.84" && num(r.rows[8][2]) === Math.round(sum * 0.84), "the breakdown should add up: " + JSON.stringify(r.rows));
    // a real run: kill value (elites x3), damage without overkill, boss times, the screen
    await startRun(page, { settings: { character: "paine" } });
    const live = await page.evaluate(() => {
      const out = {};
      const e = spawnEnemy("reaper", player.x + 500, GROUND_Y - 200, { elite: false });
      e.hp = 10;
      damageEnemy(e, 25, { source: "test" });
      const el = spawnEnemy("drone", player.x + 500, GROUND_Y - 300, { elite: true });
      const hp = el.hp;
      damageEnemy(el, hp * 3, { source: "test" });
      out.after = { killXp: runStats.killXp, damage: Math.round(runStats.damage * 10) / 10, want: { killXp: ENEMY_TYPES.reaper.xp + ENEMY_TYPES.drone.xp * 3, damage: Math.round((10 + hp) * 10) / 10 } };
      game.time = 200;
      const boss = makeBoss("overseer", 100, 100, player.x + 900, GROUND_Y - 100);
      enemies.push(boss);
      game.time = 263;
      damageEnemy(boss, boss.hp + 1, { source: "test" });
      out.bossTime = runStats.bossTimes.overseer;
      win();
      return out;
    });
    await page.waitForFunction(() => !document.getElementById("overlay").hidden);
    const screen = await page.evaluate(() => ({ rows: [...document.querySelectorAll("#lb-breakdown tr")].map((tr) => [...tr.children].map((c) => c.textContent)), score: document.getElementById("lb-score").textContent, total: lbRun.entry.score }));
    assert(live.after.killXp === live.after.want.killXp && live.after.damage === live.after.want.damage, "the run's kill value / damage (no overkill): " + JSON.stringify(live.after));
    assert(live.bossTime === 63, "the boss fight's time: " + live.bossTime);
    assert(screen.rows.length >= 8 && screen.rows[0][0] === "KILLS" && screen.rows[screen.rows.length - 1][0] === "TOTAL" && screen.rows[screen.rows.length - 1][2] === screen.score && Number(screen.score.replace(/,/g, "")) === screen.total, "the game-over breakdown: " + JSON.stringify(screen));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.4 leaderboard: v3.3 entries are kept as LEGACY (never re-scored or deleted, shown apart, not ranked against v3.4 runs); v3.4 entries record the mode and the parts", async () => {
    const { context, page, problems } = await open(browser, url, desktop);
    const legacy = [seedEntry("OLDTIMER", 15032, 0, { v: undefined, won: true, livesLost: 1 }), seedEntry("RONIN", 9000, 1, { v: undefined })];
    await seedBoard(page, [...legacy, seedEntry("NEWER", 200, 2, { won: false, lives: 3, speed: 100 })]);
    await startRun(page, { settings: { character: "tetsu" } });
    await finishRun(page, { time: 300, kills: 100, killXp: 150, damage: 6000, level: 8, won: false });
    await page.fill("#lb-name", "Fresh");
    await page.click("#lb-save");
    const r = await page.evaluate(() => {
      const stored = JSON.parse(localStorage.getItem("cp2d77-leaderboard"));
      return {
        board: lbReadBoard().map((e) => `${e.name}:${e.score}:${e.v}`),
        legacy: lbReadLegacy().map((e) => `${e.name}:${e.score}:${e.v === undefined ? "-" : e.v}`),
        stored: stored.map((e) => e.name).sort().join(),
        sub: document.getElementById("lb-sub").textContent,
        main: [...document.querySelectorAll("#lb-body > .lb-table .lb-row")].map((tr) => tr.children[1].textContent),
        mode: [...document.querySelectorAll("#lb-body > .lb-table .lb-row")].map((tr) => tr.children[4].textContent),
        head: document.querySelector(".lb-legacy summary") && document.querySelector(".lb-legacy summary").textContent,
        legacyRows: [...document.querySelectorAll(".lb-legacy .lb-row")].map((tr) => [...tr.children].map((td) => td.textContent)),
        rules: [...document.querySelectorAll(".lb-rules")].map((p) => p.textContent),
      };
    });
    assert(r.board.length === 2 && r.board[0].startsWith("Fresh:") && r.board[0].endsWith(":34") && r.board[1] === "NEWER:200:34", "the v3.4 board: " + JSON.stringify(r.board));
    assert(JSON.stringify(r.legacy) === JSON.stringify(["OLDTIMER:15032:-", "RONIN:9000:-"]), "legacy entries changed: " + JSON.stringify(r.legacy));
    assert(r.stored === "Fresh,NEWER,OLDTIMER,RONIN", "a save dropped an entry: " + r.stored);
    assert(/RANK #1 OF 2/.test(r.sub) && r.main.join().startsWith("Fresh") && r.main.length === 2 && r.mode[1] === "3 LIVES 100%", "the new run should rank among v3.4 runs only: " + JSON.stringify(r));
    assert(/LEGACY/.test(r.head) && /v3\.3/.test(r.head) && r.legacyRows.length === 2 && r.legacyRows[0][1] === "OLDTIMER" && r.legacyRows[0][3] === "15,032" && r.legacyRows[0].length === 8, "the legacy section: " + JSON.stringify(r));
    assert(r.rules.length === 2 && /MODE/.test(r.rules[0]) && /v3\.3/.test(r.rules[1]), "the rules lines: " + JSON.stringify(r.rules));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.4 saved loadouts: a v3.3 save holding a weapon or Shock Stomp (v3.6: or a parked attack perk) falls back to a default perk (keeping its other pick) and still drops in with two; a one-pick save without them stays", async () => {
    const context = await browser.newContext(desktop);
    await context.addInitScript(() => {
      if (!sessionStorage.getItem("seeded")) {
        sessionStorage.setItem("seeded", "1");
        localStorage.setItem("cp2d77-settings", JSON.stringify({ loadout: ["zap", "flame"], character: "sudo" }));
      }
    });
    const page = await context.newPage();
    const problems = [];
    page.on("pageerror", (e) => problems.push("page error: " + e.message));
    await page.goto(url, { waitUntil: "load" });
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => {
      const out = { loaded: settings.loadout.join() };
      const check = (list) => {
        settings.loadout = list;
        return validLoadout().join();
      };
      out.stomp = check(["stomp", "legs"]);
      out.mixed = check(["zap", "magnet"]);
      out.one = check(["flame"]);
      out.parked = check(["orbit", "sink"]); // (v3.6: a parked attack perk falls back too)
      out.allParked = check(["chain", "missile"]);
      out.mine = check(["legs"]); // (a player's own single pick: no fallback)
      out.junk = check(["nope", "legs", "legs"]);
      // the loadout screen and a run straight from a retired save
      settings.loadout = ["stomp", "flame"];
      openLoadout();
      out.wall = { count: document.getElementById("loadout-count").textContent, picked: [...loadoutGrid.querySelectorAll('.card[aria-pressed="true"]')].map((c) => c.dataset.id).join(), drop: !dropBtn.disabled, saved: settings.loadout.join() };
      closeLoadout();
      settings.loadout = ["zap", "flame"];
      overlayShownAt = -1e9;
      startGame();
      out.run = { heart: lv("heart"), armor: lv("armor"), zap: lv("zap"), flame: lv("flame"), stomp: lv("stomp") };
      return out;
    });
    assert(r.loaded === "heart,armor", "a saved weapons loadout did not fall back on load (v3.6: to Cyber Heart and Nano Armor): " + r.loaded);
    assert(r.stomp === "legs,heart" && r.mixed === "magnet,heart" && r.one === "heart,armor" && r.parked === "sink,heart" && r.allParked === "heart,armor" && r.mine === "legs" && r.junk === "legs", "fallbacks: " + JSON.stringify(r));
    assert(r.wall.count === "2/2" && r.wall.picked === "heart,armor" && r.wall.drop && r.wall.saved === "heart,armor", "the loadout screen: " + JSON.stringify(r.wall));
    assert(r.run.heart === 1 && r.run.armor === 1 && r.run.zap === 1 && r.run.flame === 1 && r.run.stomp === 0, "a run from a retired save: " + JSON.stringify(r.run));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  // ---- v3.5.1 GAMEPLAY POLISH ----
  // A seeded Math.random for the page, so a crowd behaves the same every run
  const seedRandom = () => {
    let s = 12345;
    Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  };

  await test("v3.5.1 camera: standing still between two crowds the view holds while auto-fire turns her to and fro (it used to swing 280 px each time); running turns the look-ahead; jumps on a rooftop don't bob the view, a launch high above the floor still pulls it up", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", autoFire: true, autoFlame: false } });
    const r = await page.evaluate(`(${seedRandom})()`).then(() =>
      page.evaluate(() => {
        const out = {};
        const run = (n, each) => {
          for (let i = 0; i < n; i++) {
            if (game.state === "levelup") chooseUpgrade(0, true);
            if (each) each(i);
            update(1 / 60);
          }
        };
        window.gainXp = () => {};
        player.x = 3000;
        player.hp = stats.maxHp = 1e6;
        run(120);
        // 1. standing still, a Glitch Crawler from each side in turn
        let flips = 0;
        let face = player.facing;
        let travel = 0;
        let last = camera.x;
        run(60 * 12, (i) => {
          player.x = 3000;
          player.vx = 0;
          if (i % 50 === 0) spawnEnemy("crawler", 3000 + ((i / 50) % 2 ? 1 : -1) * 600, GROUND_Y - ENEMY_TYPES.crawler.h, { elite: false });
          if (player.facing !== face) {
            flips++;
            face = player.facing;
          }
          travel += Math.abs(camera.x - last);
          last = camera.x;
        });
        out.still = { flips, travel: Math.round(travel) };
        enemies.forEach((e) => (e.dead = true));
        sweepDead();
        settings.autoFire = false;
        // 2. running turns the look-ahead (after CAM.runTurn s), and back
        input.keys.add("KeyD");
        run(60);
        input.keys.delete("KeyD");
        out.right = { dir: camera.leadDir, lead: Math.round(camera.lead) };
        input.keys.add("KeyA");
        run(90);
        input.keys.delete("KeyA");
        out.left = { dir: camera.leadDir, lead: Math.round(camera.lead) };
        // 3. jumps on a rooftop halfway up the city
        const roof = platforms.filter((p) => !p.ground && !p.moving && p.y > 150 && p.y < 500 && p.w > 200).sort((a, b) => a.y - b.y)[0];
        Object.assign(player, { x: roof.x + roof.w / 2 - player.w / 2, y: roof.y - player.h, vx: 0, vy: 0 });
        run(240);
        out.onRoof = player.standingOn === roof;
        let lo = 1e9;
        let hi = -1e9;
        for (let j = 0; j < 4; j++) {
          input.jumpQueued = true;
          input.keys.add("Space");
          run(70, (i) => {
            if (i === 30) input.keys.delete("Space");
            lo = Math.min(lo, camera.y);
            hi = Math.max(hi, camera.y);
          });
          run(20);
        }
        out.bob = Math.round(hi - lo);
        out.jumpHeight = Math.round((stats.jump * stats.jump) / (2 * TUNING.player.gravity));
        // 4. a launch from the street far above the floor (a vent's): the view follows it up
        Object.assign(player, { x: 3000, y: GROUND_Y - player.h, vx: 0, vy: 0 });
        run(240);
        out.streetY = Math.round(camera.y);
        player.vy = -2600;
        player.jumpCut = true;
        player.onGround = false;
        let top = 0;
        run(60, () => (top = Math.min(top, camera.y)));
        out.launchY = Math.round(top);
        return out;
      })
    );
    assert(r.still.flips >= 6, "she should turn to and fro between the crowds: " + JSON.stringify(r.still));
    assert(r.still.travel <= 300, "the view swayed while she stood still: " + JSON.stringify(r.still));
    assert(r.right.dir === 1 && r.right.lead > 60, "running right should lead right: " + JSON.stringify(r.right));
    assert(r.left.dir === -1 && r.left.lead < -60, "running left should turn the lead: " + JSON.stringify(r.left));
    assert(r.onRoof, "she did not land on the rooftop");
    assert(r.bob < 80 && r.jumpHeight > 200, "jumps on a rooftop bob the view: " + JSON.stringify({ bob: r.bob, jump: r.jumpHeight }));
    assert(r.streetY === 0 && r.launchY < -250, "a big launch should pull the view up: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.5.1 crouch by a data terminal or the Ripperdoc: crouch-firing (auto-fire at a Glitch Crawler) never jacks you in or installs anything and the prompt says CEASE FIRE; once nothing is in range, the same hold of S does", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", autoFire: true, autoFlame: false } });
    await page.waitForFunction(() => isReady(IMG.paine3), null, { timeout: 8000 });
    const r = await page.evaluate(() => {
      const out = {};
      const labels = [];
      const hud = hudText;
      hudText = function (text) {
        labels.push(String(text));
        return hud.apply(this, arguments);
      };
      const hold = (x, frames, foe) => {
        Object.assign(player, { x: x - player.w / 2, y: GROUND_Y - player.h, vx: 0, vy: 0, onGround: true, standingOn: GROUND });
        let e = null;
        if (foe) {
          e = spawnEnemy("crawler", x + 420, GROUND_Y - ENEMY_TYPES.crawler.h, { elite: false });
          e.hp = e.maxHp = 1e9;
        }
        input.keys.add("KeyS");
        let crouched = 0;
        let shots = 0;
        for (let i = 0; i < frames && game.state === "playing"; i++) {
          if (e) {
            e.x = x + 420;
            e.vx = 0;
          }
          update(1 / 60);
          crouched += player.crouch ? 1 : 0;
          shots = Math.max(shots, playerShots.length);
        }
        labels.length = 0;
        if (game.state === "playing") render(game.time);
        input.keys.clear();
        if (e) {
          e.dead = true;
          sweepDead();
        }
        return { state: game.state, crouched, shots, prompt: labels.find((t) => /JACK IN|RIPPERDOC/.test(t)) || null };
      };
      out.ripperFight = hold(ripper.x, 150, true);
      out.ripperFight.mantis = player.mantis;
      out.ripperCalm = hold(ripper.x, 160, false); // (the fight's last draw and FIGHT_COOL, then 1.2 s)
      out.ripperCalm.mantis = player.mantis;
      const t = terminals[0];
      out.termFight = hold(t.x, 240, true);
      out.termCalm = hold(t.x, 120, false);
      return out;
    });
    const f = r.ripperFight;
    assert(f.crouched > 100 && f.shots > 0, "she should crouch and fire at the dog by the Ripperdoc: " + JSON.stringify(f));
    assert(f.state === "playing" && !f.mantis, "crouch-firing by the Ripperdoc installed the blades: " + JSON.stringify(f));
    assert(f.prompt === "CEASE FIRE: RIPPERDOC", "the Ripperdoc prompt while fighting: " + f.prompt);
    assert(r.ripperCalm.mantis, "a calm hold at the Ripperdoc should install the blades: " + JSON.stringify(r.ripperCalm));
    const tf = r.termFight;
    assert(tf.crouched > 180 && tf.shots > 0 && tf.state === "playing", "crouch-firing by a terminal jacked in: " + JSON.stringify(tf));
    assert(tf.prompt === "CEASE FIRE: JACK IN", "the terminal prompt while fighting: " + tf.prompt);
    assert(r.termCalm.state === "breach", "a calm hold at the terminal should jack in: " + JSON.stringify(r.termCalm));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.5.1 hit-stop: a real hit freezes the frame clock for a few frames (update() itself never does: the tests and the bot see no change), chip damage doesn't, a stream of hits stops it once per gap; elite and boss kills, Chrome's smash, Tetsu's finisher and Flyer's slam call it", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false, gameSpeed: 100, lives: 3 } });
    await page.waitForTimeout(300);
    // real frames across a hit
    const frames = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const samples = [];
          let n = 0;
          const tick = (now) => {
            samples.push({ now, t: game.time });
            if (n === 10) {
              player.invuln = 0; // (the drop-in's)
              hurtPlayer(12, player.x - 100, player.y);
            }
            if (n++ < 40) requestAnimationFrame(tick);
            else resolve(samples);
          };
          requestAnimationFrame(tick);
        })
    );
    let frozen = 0;
    for (let i = 1; i < frames.length; i++) if (frames[i].t === frames[i - 1].t) frozen += frames[i].now - frames[i - 1].now;
    const r = await page.evaluate(() => {
      window.frame = () => {}; // (the test drives the clock from here on)
      const out = {};
      // update() never holds still
      hitStopState.t = hitStopState.cool = 0;
      player.invuln = 0;
      hurtPlayer(12, player.x - 100, player.y);
      out.stopAfterHit = hitStopState.t;
      const t0 = game.time;
      update(1 / 60);
      out.updateStep = game.time - t0;
      // chip damage: no stop
      hitStopState.t = hitStopState.cool = 0;
      player.invuln = 0;
      hurtPlayer(3, player.x - 100, player.y);
      out.chipStop = hitStopState.t;
      // a hit every 0.05 s for 1 s of real time
      hitStopState.t = hitStopState.cool = 0;
      let stops = 0;
      for (let i = 0; i < 20; i++) {
        const before = hitStopState.t;
        player.invuln = 0;
        hurtPlayer(10, player.x - 100, player.y);
        if (hitStopState.t > before) stops++;
        hitStopState.t = 0;
        hitStopState.cool = Math.max(0, hitStopState.cool - 0.05);
      }
      out.stops = stops;
      return out;
    });
    // who calls it
    const calls = {};
    for (const [ic, act] of [
      ["paine", "elite"],
      ["paine", "boss"],
      ["chrome", "smash"],
      ["tetsu", "finisher"],
      ["flyer", "slam"],
    ]) {
      await startRun(page, { settings: { character: ic, autoFire: false, autoFlame: false } });
      calls[act] = await page.evaluate((act) => {
        const got = [];
        const real = hitStop;
        hitStop = (s) => got.push(s);
        const x = player.x + player.w / 2;
        const foe = () => {
          const e = spawnEnemy("crawler", x + 30, GROUND_Y - ENEMY_TYPES.crawler.h, { elite: act === "elite" });
          e.hp = e.maxHp = act === "elite" ? 5 : 1e6;
          return e;
        };
        const e = foe();
        if (act === "elite") damageEnemy(e, 50, { source: "test" });
        if (act === "boss") {
          spawnOverseer();
          game.cinematic = null;
          damageEnemy(game.boss, 1e9, { source: "test" });
        }
        if (act === "smash") hammerSmash({ x: 1, y: 0 });
        if (act === "finisher") {
          player.combo = stats.blade.finisherEvery - 1; // the next swing is the finisher
          bladeSwing(0);
        }
        if (act === "slam") stompSlam();
        hitStop = real;
        return { got, want: TUNING.hitStop[act] };
      }, act);
    }
    assert(frozen >= 40 && frozen <= 160, "a hit should freeze the frame clock for a few frames: " + Math.round(frozen) + " ms");
    assert(r.stopAfterHit > 0 && Math.abs(r.updateStep - 1 / 60) < 1e-9, "update() must not hold still: " + JSON.stringify(r));
    assert(r.chipStop === 0, "chip damage should not stop the game: " + r.chipStop);
    assert(r.stops >= 2 && r.stops <= 4, "a stream of hits should stop it once per gap: " + r.stops);
    for (const [act, c] of Object.entries(calls)) assert(c.got.includes(c.want), `${act} should call hitStop(${c.want}): ` + JSON.stringify(c.got));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.5.1 rim light: solo, the hero gets a faint outline in the IC's colour (4 offset copies at TUNING.heroRim.alpha, tinted in their own cache, never the shared one); with 2 players co-op's P1 / P2 outlines stand in; alpha 0 turns it off", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "tetsu", autoFire: false, autoFlame: false } });
    await page.waitForFunction(() => isReady(heroFrame().sheet), null, { timeout: 8000 });
    const r = await page.evaluate(() => {
      const out = {};
      const seen = [];
      const real = drawFrame;
      drawFrame = function (img, sx, sy, sw, sh, dx, dy, dw, dh, tint, flip, store) {
        seen.push({ tint, rim: store === RIM_TINTS, alpha: ctx.globalAlpha });
        return real.apply(this, arguments);
      };
      const drawn = () => {
        seen.length = 0;
        player.invuln = 0;
        ctx.save();
        drawPlayer(game.time);
        ctx.restore();
        return seen.filter((s) => s.rim);
      };
      const rims = drawn();
      out.solo = { n: rims.length, tint: rims[0] && rims[0].tint, alpha: rims[0] && rims[0].alpha, color: CH().color };
      out.shared = TINTS.map.has(CH().color);
      out.cached = RIM_TINTS.pixels > 0;
      coop.players.push({ fake: true });
      out.coop = drawn().length;
      coop.players.pop();
      const a = TUNING.heroRim.alpha;
      TUNING.heroRim.alpha = 0;
      out.off = drawn().length;
      TUNING.heroRim.alpha = a;
      drawFrame = real;
      return out;
    });
    assert(r.solo.n === 4 && r.solo.tint === r.solo.color, "solo: 4 rim copies in the IC's colour: " + JSON.stringify(r.solo));
    assert(Math.abs(r.solo.alpha - 0.32) < 0.01, "the rim's alpha: " + JSON.stringify(r.solo));
    assert(r.cached && !r.shared, "the rim should tint in its own cache, not the shared one: " + JSON.stringify(r));
    assert(r.coop === 0, "co-op should draw its own outlines, not the rim: " + r.coop);
    assert(r.off === 0, "alpha 0 should turn the rim off: " + r.off);
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.5.2 a boss's entrance and the landing lock your controls without letting go of them: a thumb held on the touch stick runs her the moment the lock ends (it used to go dead till lifted); she stands still meanwhile and a jump tapped during it isn't saved up; a key and a mouse button held through the landing carry on", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
    await startRun(page);
    const r = await page.evaluate(() => {
      const out = {};
      const zone = document.getElementById("stick-zone");
      const b = zone.getBoundingClientRect();
      const at = (dx) => ({ pointerId: 7, pointerType: "touch", bubbles: true, cancelable: true, buttons: 1, clientX: b.x + b.width * 0.3 + dx, clientY: b.y + b.height * 0.6 });
      zone.dispatchEvent(new PointerEvent("pointerdown", at(0)));
      zone.dispatchEvent(new PointerEvent("pointermove", at(70)));
      out.held = { id: input.stick.id, x: input.stick.x };
      spawnOverseer();
      out.locked = bossLocked();
      const x0 = player.x;
      for (let i = 0; i < 30; i++) {
        if (i === 20) input.jumpQueued = true; // a jump tapped during it
        update(1 / 60);
      }
      out.during = { dx: Math.abs(player.x - x0), stick: input.stick.id, ground: player.onGround };
      for (let i = 0; i < 60 * 10 && bossLocked(); i++) update(1 / 60);
      out.unlocked = !bossLocked();
      const x1 = player.x;
      let rose = false;
      for (let i = 0; i < 20; i++) {
        update(1 / 60);
        if (player.vy < -100) rose = true;
      }
      out.after = { ran: player.x - x1, stick: input.stick.id, rose };
      zone.dispatchEvent(new PointerEvent("pointerup", at(70)));
      out.released = input.stick.id;
      return out;
    });
    await context.close();
    assert(r.held.id === 7 && r.held.x > 0.5 && r.locked, "setup: the thumb on the stick, a boss entrance: " + JSON.stringify(r));
    assert(r.during.dx < 2 && r.during.ground, "she should stand still while locked: " + JSON.stringify(r.during));
    assert(r.unlocked && r.after.stick === 7 && r.after.ran > 40, "the stick held through the entrance should run her the moment it ends: " + JSON.stringify(r.after));
    assert(!r.after.rose, "a jump tapped during the lock shouldn't fire after it: " + JSON.stringify(r.after));
    assert(r.released === null, "lifting the thumb lets go of the stick: " + r.released);
    // desktop: a key and the mouse button held through the drop-in landing
    const d = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(d.page, { intro: true });
    await d.page.mouse.move(900, 300);
    await d.page.mouse.down();
    await d.page.keyboard.down("ArrowRight");
    const k = await d.page.evaluate(() => {
      const out = { intro: intro.active, zap: zapHeld() };
      for (let i = 0; i < 60 * 8 && intro.active; i++) update(1 / 60);
      out.landed = !intro.active;
      const x = player.x;
      for (let i = 0; i < 20; i++) update(1 / 60);
      out.after = { ran: player.x - x, zap: zapHeld(), key: keyHeld("right") };
      return out;
    });
    await d.page.mouse.up();
    await d.page.keyboard.up("ArrowRight");
    const released = await d.page.evaluate(() => ({ zap: zapHeld(), key: keyHeld("right") }));
    assert(k.intro && k.zap && k.landed, "setup: dropping in with the key and the button down: " + JSON.stringify(k));
    assert(k.after.key && k.after.ran > 40 && k.after.zap, "a key and a mouse button held through the landing should carry on: " + JSON.stringify(k.after));
    assert(!released.zap && !released.key, "letting go still lets go: " + JSON.stringify(released));
    assert(!problems.length && !d.problems.length, problems.concat(d.problems).join("; "));
    await d.context.close();
  });

  await test("v3.5.2 controls: an analog stick wobbling at the edge of down doesn't drop you through a platform, nor does a tap of down just before landing on one; a touch flick jumps most of the way (a key's tap is still a short hop); the run cycle keeps pace with the speed; clicking away pauses", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const out = {};
      const run = (n, each) => {
        for (let i = 0; i < n; i++) {
          if (each) each(i);
          update(1 / 60);
        }
      };
      const stick = (x, y) => Object.assign(input.stick, { id: x || y ? 99 : null, x, y });
      const plat = platforms.find((p) => !p.ax && !p.ay && p.w > 200 && p.y > GROUND_Y - 700);
      const onPlat = () => {
        Object.assign(player, { x: plat.x + plat.w / 2 - player.w / 2, y: plat.y - player.h - 1, vx: 0, vy: 0 });
        run(10);
      };
      // a thumb held down-forward, wobbling across the edge of "down" (and one rocking at its depth)
      onPlat();
      out.landed = player.standingOn === plat;
      run(40, (i) => stick(i % 2 ? 0.74 : 0.7, 0.68));
      out.wobbleSide = { on: player.standingOn === plat, crouch: player.crouch };
      stick(0, 0);
      run(30);
      run(40, (i) => stick(0, i % 2 ? 0.47 : 0.53));
      out.wobbleDepth = player.standingOn === plat;
      stick(0, 0);
      run(30);
      // a tap of down in the air, then one as you land on the platform: no double tap
      Object.assign(player, { x: plat.x + plat.w / 2 - player.w / 2, y: plat.y - player.h - 60, vx: 0, vy: 0, onGround: false, standingOn: null });
      input.keys.add("KeyS");
      run(3);
      input.keys.delete("KeyS");
      for (let i = 0; i < 30 && player.standingOn !== plat; i++) update(1 / 60);
      input.keys.add("KeyS");
      run(10);
      input.keys.delete("KeyS");
      out.airTap = player.standingOn === plat;
      run(30);
      // jump heights on open ground: held up, a quick flick, a key's tap
      const jump = (press, release, frames) => {
        Object.assign(player, { x: 300, y: GROUND_Y - player.h, vx: 0, vy: 0, jumps: 0 });
        run(10);
        const y0 = player.y;
        let top = y0;
        press();
        for (let i = 0; i < 80; i++) {
          if (i === frames) release();
          update(1 / 60);
          top = Math.min(top, player.y);
        }
        release();
        run(60);
        return Math.round(y0 - top);
      };
      const flickUp = () => {
        stick(0, -0.9);
        input.jumpQueued = true;
      };
      out.held = jump(flickUp, () => stick(0, 0), 999);
      out.flick = jump(flickUp, () => stick(0, 0), 3);
      out.key = jump(
        () => {
          input.keys.add("Space");
          input.jumpQueued = true;
        },
        () => input.keys.delete("Space"),
        3
      );
      // the run cycle at a half-tilted stick and at a full one
      const cycle = (x) => {
        Object.assign(player, { x: 2200, y: GROUND_Y - player.h, vx: 0, vy: 0 });
        stick(x, 0);
        run(20);
        const t0 = player.animTime;
        run(60);
        stick(0, 0);
        return player.animTime - t0;
      };
      out.half = cycle(0.5);
      out.full = cycle(1);
      run(30);
      // another window takes the focus: the run pauses
      dispatchEvent(new Event("blur"));
      out.blur = game.state;
      resumeGame();
      return out;
    });
    assert(r.landed, "setup: on the platform: " + JSON.stringify(r));
    assert(r.wobbleSide.on && r.wobbleSide.crouch, "a stick wobbling at the cone's edge dropped her through: " + JSON.stringify(r.wobbleSide));
    assert(r.wobbleDepth, "a stick rocking at the depth of down dropped her through");
    assert(r.airTap, "a tap in the air and one on landing shouldn't count as a double tap");
    assert(r.flick >= r.held * 0.72 && r.flick < r.held, `a flick should jump most of the way: held ${r.held}, flick ${r.flick}`);
    assert(r.key < r.held * 0.6, `a key's tap should still be a short hop: held ${r.held}, tap ${r.key}`);
    const ratio = r.full / r.half;
    assert(ratio > 1.7 && ratio < 2.4 && r.full > 0.9, `the run cycle should keep pace with the speed: half ${r.half}, full ${r.full}`);
    assert(r.blur === "paused", "clicking another window should pause the run: " + r.blur);
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.5.2 menus and prompts: the arrow keys move the focus from the button a menu opens on (sliders keep theirs); with a pad the prompts name its buttons (loadout, terminal, hacking hints, Jack out); a mouse click on a touchscreen laptop takes the controls back from the on-screen sticks", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await page.evaluate(() => document.getElementById("overlay-btn").focus());
    const start = await page.evaluate(() => document.activeElement.id);
    await page.keyboard.press("ArrowDown");
    const menu = await page.evaluate(() => ({ id: document.activeElement.id, cls: String(document.activeElement.className), inside: document.getElementById("overlay").contains(document.activeElement) }));
    await page.evaluate(() => {
      overlayShownAt = -1e9;
      openLoadout();
      document.getElementById("drop-btn").focus();
    });
    await page.keyboard.press("ArrowUp");
    const loadout = await page.evaluate(() => ({ id: document.activeElement.id, inside: document.getElementById("loadout").contains(document.activeElement), shown: !document.getElementById("loadout").hidden }));
    const r = await page.evaluate(() => {
      const out = {};
      // a pad in hand
      padSetDevice("xbox");
      const free = UPGRADES.filter(skillUseful).find((u) => !validLoadout().includes(u.id));
      showLoadoutSpec(free.id);
      out.spec = loadoutSpec.querySelector(".spec-slot").textContent;
      breachSetMode("type");
      const shown = (el) => el && getComputedStyle(el).display !== "none";
      out.hint = { kb: shown(breachHintEl.querySelector(".kb-only")), pad: shown(breachHintEl.querySelector(".pad-only")), key: breachHintEl.querySelector(".pad-only [data-pad]").textContent };
      out.exit = { kb: shown(document.querySelector("#breach-exit .kb-only")), pad: shown(document.querySelector("#breach-exit .pad-only")), key: document.querySelector("#breach-exit [data-pad]").textContent };
      padSetDevice("ps");
      out.psKey = breachHintEl.querySelector(".pad-only [data-pad]").textContent;
      padSetDevice("none");
      out.kbHint = { kb: shown(breachHintEl.querySelector(".kb-only")), pad: shown(breachHintEl.querySelector(".pad-only")) };
      closeLoadout();
      return out;
    });
    // the terminal prompt in the world
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    const t = await page.evaluate(() => {
      const labels = [];
      const hud = hudText;
      hudText = function (text) {
        labels.push(String(text));
        return hud.apply(this, arguments);
      };
      const term = terminals[0];
      Object.assign(player, { x: term.x - player.w / 2, y: GROUND_Y - player.h, vx: 0, vy: 0, onGround: true, standingOn: GROUND });
      const prompt = (device) => {
        padSetDevice(device);
        for (let i = 0; i < 3; i++) update(1 / 60);
        labels.length = 0;
        render(game.time);
        return labels.find((l) => /JACK IN/.test(l)) || null;
      };
      const out = { pad: prompt("xbox"), keys: prompt("none") };
      // a touchscreen laptop: a touch turns the touch controls on, the mouse takes them back
      setTouchMode(true);
      const at = { pointerType: "mouse", bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 900, clientY: 300, pointerId: 1 };
      document.getElementById("stick-zone").dispatchEvent(new PointerEvent("pointerdown", at));
      out.laptop = { touch: touchMode, stick: input.stick.id };
      dispatchEvent(new PointerEvent("pointerup", at));
      hudText = hud;
      return out;
    });
    assert(start === "overlay-btn" && menu.inside && menu.id !== "overlay-btn", "ArrowDown should move the focus off Start: " + JSON.stringify({ start, menu }));
    assert(loadout.shown && loadout.inside && loadout.id !== "drop-btn", "ArrowUp should move the focus off Drop In: " + JSON.stringify(loadout));
    assert(r.spec === "A TO ADD", "the loadout spec with a pad: " + r.spec);
    assert(!r.hint.kb && r.hint.pad && r.hint.key === "A" && r.psKey === "✕", "the hacking hint with a pad: " + JSON.stringify(r));
    assert(!r.exit.kb && r.exit.pad && r.exit.key === "B", "Jack out with a pad: " + JSON.stringify(r.exit));
    assert(r.kbHint.kb && !r.kbHint.pad, "back on the keyboard the hint names its keys: " + JSON.stringify(r.kbHint));
    assert(t.pad === "HOLD DOWN: JACK IN" && t.keys === "HOLD S: JACK IN", "the terminal prompt per device: " + JSON.stringify(t));
    assert(!t.laptop.touch && t.laptop.stick === null, "a mouse click should take the controls back from the touch sticks: " + JSON.stringify(t.laptop));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.5.2 combat: the Overseer's laser telegraphs the arc it will sweep (its way picked once, the beam coming on where the line showed); chain jumps and missiles that lose their target stay on screen; a missile's blast is heard and pushes back; orbit shards hit a glitched enemy as often as any; a shot charged on screen isn't let go off it", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const out = {};
      const run = (n, each) => {
        for (let i = 0; i < n; i++) {
          if (each) each(i);
          update(1 / 60);
        }
      };
      player.invuln = 999;
      // the laser
      spawnOverseer();
      for (let i = 0; i < 60 * 10 && bossLocked(); i++) update(1 / 60);
      const b = game.boss;
      Object.assign(b, { x: player.x + 700, y: GROUND_Y - b.h, vx: 0 });
      bossState(b, "laser");
      const dirs = new Set();
      let charging = true;
      let telegraph = null;
      let lit = null;
      for (let i = 0; i < 120 && b.state === "laser"; i++) {
        update(1 / 60);
        if (!b.beam) continue;
        if (!b.beam.on) {
          dirs.add(b.beam.dir);
          charging = charging && b.beam.angle === b.beam.from;
          telegraph = { from: b.beam.from, to: b.beam.to };
        } else if (!lit) lit = { angle: b.beam.angle, from: b.beam.from };
      }
      render(game.time);
      out.laser = { dirs: dirs.size, charging, startsAtLine: !!lit && Math.abs(lit.from - telegraph.from) < 1e-9 && Math.abs(lit.angle - lit.from) < 0.12 };
      b.dead = true;
      game.boss = null;
      enemies.length = 0;
      sweepDead();
      // chain lightning: the next jump is on screen even if one off it is nearer
      // (v3.6: a parked perk, kept for Hackerman's upgrade path: its mechanics, at
      // the level a card gave before)
      const park = (id) => applyChoice({ id, u: PARKED_PERKS.find((u) => u.id === id), rare: false, steps: 2 });
      park("chain");
      // (up on a high rooftop, where the camera follows her: there's sky above the screen)
      const roof = platforms.find((p) => !p.ax && !p.ay && p.w > 160 && p.y < GROUND_Y - 900 && p.y > GROUND_Y - 1300);
      Object.assign(player, { x: roof.x + roof.w / 2 - player.w / 2, y: roof.y - player.h - 1, vx: 0, vy: 0 });
      player.chainCd = 99;
      run(120);
      const big = (type, x, y) => Object.assign(spawnEnemy(type, x, y, { elite: false }), { hp: 1e6, maxHp: 1e6, shotCd: 99 });
      // a: near the top of the screen; off: just above it (nearer to a); seen: beside a
      const at = { a: [300, 160], off: [300, -110], seen: [600, 160] };
      const put = (e, [dx, dy]) => Object.assign(e, { x: centerOf(player).x + dx - e.w / 2, y: camera.y + dy - e.h / 2, vx: 0, vy: 0 });
      const a = big("drone", 0, 0);
      const off = big("drone", 0, 0);
      const seen = big("drone", 0, 0);
      const pin = () => [put(a, at.a), put(off, at.off), put(seen, at.seen)];
      pin();
      const pc = centerOf(player);
      const dist = (e) => Math.round(Math.hypot(centerOf(e).x - pc.x, centerOf(e).y - pc.y));
      out.chainSetup = { a: onScreen(a), off: onScreen(off), seen: onScreen(seen), da: dist(a), dseen: dist(seen) };
      player.chainCd = 0;
      run(1, pin);
      out.chain = { first: a.hp < 1e6, off: off.hp === 1e6, seen: seen.hp < 1e6 };
      // a missile whose target is gone picks one you can see
      pin();
      const m = { x: off.x + off.w / 2, y: off.y + off.h + 30, vx: 0, vy: -10, target: null, life: 3, damage: 5 };
      missiles.push(m);
      updateMissiles(1 / 60);
      out.missileTarget = m.target === a || m.target === seen ? "on screen" : m.target === off ? "off screen" : String(m.target);
      missiles.length = 0;
      [a, off, seen].forEach((e) => (e.dead = true));
      sweepDead();
      // a missile's blast: a sound and a push
      let booms = 0;
      sfx.stomp.play = () => booms++;
      const t = big("drone", player.x + 400, camera.y + 300);
      missiles.push({ x: t.x + t.w / 2 - 30, y: t.y + t.h / 2, vx: 780, vy: 0, target: t, life: 3, damage: 5 });
      t.kbX = 0;
      updateMissiles(1 / 60);
      out.blast = { booms, kb: Math.round(t.kbX) };
      t.dead = true;
      sweepDead();
      // orbit shards: hits on a glitched enemy and on a plain one over 3 s
      park("orbit");
      const hits = (glitched) => {
        const e = big("enforcer", 0, 0);
        let n = 0;
        const d = damageEnemy;
        damageEnemy = function (x, amount, opts) {
          if (x === e && opts && opts.source === "orbit") n++;
          return d.apply(this, arguments);
        };
        run(180, () => {
          const pc = centerOf(player);
          Object.assign(e, { x: pc.x + stats.orbit.radius - e.w / 2, y: pc.y - e.h / 2, vx: 0, vy: 0, kbX: 0 });
          if (glitched) e.glitchT = 1;
        });
        damageEnemy = d;
        e.dead = true;
        sweepDead();
        return n;
      };
      out.orbit = { plain: hits(false), glitched: hits(true) };
      // a drone that charged its shot on screen, then carried off it
      enemyShots.length = 0;
      const dr = Object.assign(spawnEnemy("drone", player.x + 300, camera.y + 250, { elite: false }), { hp: 1e6, maxHp: 1e6, shotCd: 0 });
      run(2);
      out.charging = dr.charge > 0;
      run(90, () => Object.assign(dr, { x: camera.x + W + 500, y: camera.y + 250, vx: 0, vy: 0 }));
      out.firedOff = enemyShots.some((s) => s.owner === dr);
      let back = -1;
      for (let i = 0; i < 120 && back < 0; i++) {
        Object.assign(dr, { x: player.x + 300, y: camera.y + 250, vx: 0, vy: 0 });
        update(1 / 60);
        if (enemyShots.some((s) => s.owner === dr)) back = i;
      }
      out.firedBack = back;
      return out;
    });
    assert(r.laser.dirs === 1 && r.laser.charging, "the laser's way should be picked once, its line on the edge it starts from: " + JSON.stringify(r.laser));
    assert(r.laser.startsAtLine, "the beam should come on where the telegraph showed: " + JSON.stringify(r.laser));
    assert(r.chainSetup.a && !r.chainSetup.off && r.chainSetup.seen && r.chainSetup.da < 650 && r.chainSetup.dseen > r.chainSetup.da, "setup: two drones on screen, one just above it: " + JSON.stringify(r.chainSetup));
    assert(r.chain.first && r.chain.off && r.chain.seen, "the chain should jump to the enemy on screen, not the nearer one off it: " + JSON.stringify(r.chain));
    assert(r.missileTarget === "on screen", "a missile should retarget one you can see: " + r.missileTarget);
    assert(r.blast.booms === 1 && r.blast.kb > 100, "a missile's blast should be heard and push back: " + JSON.stringify(r.blast));
    assert(r.orbit.plain >= 4 && r.orbit.glitched >= r.orbit.plain * 0.8, "orbit shards should hit a glitched enemy as often: " + JSON.stringify(r.orbit));
    assert(r.charging && !r.firedOff && r.firedBack >= 0, "a shot charged on screen shouldn't be let go off it (and should come once it's back): " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.5.2 progression: a level-up waits out a boss's entrance; a boss's DATA CORE flies to you and its WEAPON UPGRADE waits for it (the level-up comes first); a reroll with no other cards to show isn't spent; a pick counts 0.5 s after the cards open; a held key's repeats don't spin the focus", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const out = {};
      player.invuln = 999;
      // a level-up due as a boss lands
      progress.pending = 1;
      spawnOverseer();
      for (let i = 0; i < 30; i++) update(1 / 60);
      out.entrance = { state: game.state, locked: bossLocked() };
      for (let i = 0; i < 60 * 10 && game.state === "playing"; i++) update(1 / 60);
      out.after = { state: game.state, locked: bossLocked() };
      chooseUpgrade(0, true);
      for (let i = 0; i < 60 && game.state !== "playing"; i++) update(1 / 60);
      game.boss.dead = true;
      game.boss = null;
      enemies.length = 0;
      sweepDead();
      // the core, far away, and the boss's weapon upgrade
      gems.length = 0;
      queueWeaponUpgrade("overseer", 0);
      dropDataCore(player.x + 1400, player.y - 300);
      out.core = { pulled: gems.some((g) => g.core && g.pulled), due: weaponUpgradeDue() };
      let order = [];
      for (let i = 0; i < 60 * 6 && order.length < 2; i++) {
        if (game.state === "levelup") {
          order.push(weaponScreen ? "weapon" : "levelup");
          chooseUpgrade(0, true);
          continue;
        }
        update(1 / 60);
      }
      out.order = order;
      // a reroll with nothing else to offer
      progress.pending = 1;
      openLevelUp();
      progress.rerolls = 2;
      const same = currentChoices.slice();
      const roll = rollChoices;
      rollChoices = () => same.slice().reverse();
      rerollChoices();
      out.stuck = { rerolls: progress.rerolls, text: rerollCount.textContent, disabled: rerollBtn.disabled };
      rollChoices = roll;
      // the pick guard
      levelUpShownAt = performance.now() - 450;
      chooseUpgrade(0);
      out.early = pickLock;
      // a held key's repeats
      cardsEl.children[0].focus();
      const key = (repeat) => dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowRight", key: "ArrowRight", repeat, bubbles: true }));
      key(true);
      out.repeat = [...cardsEl.children].indexOf(document.activeElement);
      key(false);
      out.press = [...cardsEl.children].indexOf(document.activeElement);
      levelUpShownAt = performance.now() - 520;
      chooseUpgrade(0);
      out.late = pickLock; // (the install animation holds the screen a moment)
      return out;
    });
    assert(r.entrance.state === "playing" && r.entrance.locked, "a level-up shouldn't open over a boss's entrance: " + JSON.stringify(r.entrance));
    assert(r.after.state === "levelup" && !r.after.locked, "the level-up should open once the entrance is over: " + JSON.stringify(r.after));
    assert(r.core.pulled && !r.core.due, "the DATA CORE should fly to you and hold the weapon upgrade: " + JSON.stringify(r.core));
    assert(r.order.join() === "levelup,weapon", "the core's level-up first, then the weapon upgrade: " + JSON.stringify(r.order));
    assert(r.stuck.rerolls === 2 && r.stuck.text === "NO OTHER CARDS" && r.stuck.disabled, "a reroll that can't change the cards shouldn't be spent: " + JSON.stringify(r.stuck));
    assert(!r.early && r.late, "a pick should count from 0.5 s: " + JSON.stringify(r));
    assert(r.repeat === 0 && r.press === 1, "a repeat shouldn't move the focus, a press should: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.5.2 bosses and the director: a boss still takes your hits during its entrance (its HP counts on them); the squad timer waits out a boss fight; near the end of the street enemies come from the other side, never on screen; a bomber you shoot down spares you; an EMP BLAST stuns minions, not bosses", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const out = {};
      spawnOverseer();
      const b = game.boss;
      update(1 / 60);
      const hp = b.hp;
      damageEnemy(b, 50, { source: "zap" });
      out.entrance = { locked: bossLocked(), took: hp - b.hp, squad: director.squadAt - game.time };
      for (let i = 0; i < 60 * 10 && bossLocked(); i++) update(1 / 60);
      const hp2 = b.hp;
      damageEnemy(b, 50, { source: "zap" });
      out.fight = { took: hp2 - b.hp };
      // an EMP BLAST with the boss and a minion on screen
      Object.assign(b, { x: player.x + 500, y: GROUND_Y - b.h });
      const m = spawnEnemy("drone", player.x - 300, camera.y + 300, { elite: false });
      m.hp = m.maxHp = 1e6;
      b.stun = 0;
      applyPowerup("emp");
      out.emp = { boss: b.stun, minion: m.stun };
      b.dead = true;
      game.boss = null;
      m.dead = true;
      sweepDead();
      // the left end of the street: a drone sent from the left comes from the right
      Object.assign(player, { x: 300, y: GROUND_Y - player.h, vx: 0, vy: 0 });
      camera.x = 0;
      const e = spawnAt("drone", -1);
      out.spawn = { x: Math.round(e.x), right: e.x >= camera.x + W };
      e.dead = true;
      sweepDead();
      // a bomber shot down next to you
      Object.assign(player, { x: 2000, y: GROUND_Y - player.h, vx: 0, vy: 0, invuln: 0 });
      player.hp = stats.maxHp;
      const pc = centerOf(player);
      const bomb = spawnEnemy("bomber", pc.x - 20, pc.y - 40, { elite: false });
      const near = spawnEnemy("enforcer", pc.x + 40, GROUND_Y - ENEMY_TYPES.enforcer.h, { elite: false });
      near.hp = near.maxHp = 1e6;
      killEnemy(bomb, "zap");
      out.bomber = { hp: player.hp, max: stats.maxHp, near: 1e6 - near.hp };
      return out;
    });
    assert(r.entrance.locked && r.entrance.took > 0, "a boss should still take your hits during its entrance (the bosses' HP was tuned with them): " + JSON.stringify(r.entrance));
    assert(r.fight.took > 0, "the boss should take hits once the fight starts: " + JSON.stringify(r.fight));
    assert(r.entrance.squad > 14, "the squad timer should wait out the boss fight: " + JSON.stringify(r.entrance));
    assert(r.emp.boss <= 0 && r.emp.minion > 1, "an EMP BLAST should stun the minion, not the boss: " + JSON.stringify(r.emp));
    assert(r.spawn.right, "a drone sent from the left at the street's end should come from the right, off screen: " + JSON.stringify(r.spawn));
    assert(r.bomber.hp === r.bomber.max && r.bomber.near > 0, "a bomber shot down should spare you and still hit the enemies by it: " + JSON.stringify(r.bomber));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.5.2 guards and the mouse: after a game over, the screen and then Drop In wait a moment (a jump mashed through a death doesn't start a new run); a direction held on the pad as a level-up opens doesn't move its focus; a right-click dashes Tetsu toward the cursor; a mouse chord (a second button while one is held) is read", async () => {
    const { context, page, problems } = await openPad();
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    await page.evaluate(() => endRun(false));
    await page.waitForFunction(() => game.state === "over" && !document.getElementById("overlay").hidden, null, { timeout: 5000 });
    const g = await page.evaluate(() => {
      const shown = overlayShownAt;
      const at = (ms) => (overlayShownAt = performance.now() - ms);
      at(600);
      overlayPrimary();
      const early = document.getElementById("loadout").hidden;
      at(1050);
      overlayPrimary();
      const opened = !document.getElementById("loadout").hidden;
      dropIn();
      const dropEarly = game.state;
      loadoutGuardUntil = performance.now() - 1;
      dropIn();
      overlayShownAt = shown;
      return { early, opened, dropEarly, dropLate: game.state };
    });
    await page.evaluate(() => skipIntro());
    // the pad: DOWN held through the opening of a level-up
    await page.evaluate((spec) => __padPlug(0, spec), PAD_IDS.xbox);
    await page.waitForTimeout(200);
    const p = await page.evaluate(() => {
      __padButton(0, "DOWN", 1);
      for (let i = 0; i < 5; i++) gamepads.poll();
      progress.pending = 1;
      openLevelUp();
      const t0 = performance.now();
      gamepads.poll(t0 + 16);
      const first = document.activeElement;
      for (let i = 2; i < 40; i++) gamepads.poll(t0 + i * 16);
      const held = document.activeElement === first;
      __padButton(0, "DOWN", 0);
      for (let i = 40; i < 43; i++) gamepads.poll(t0 + i * 16);
      __padButton(0, "DOWN", 1);
      for (let i = 43; i < 46; i++) gamepads.poll(t0 + i * 16);
      const moved = document.activeElement !== first;
      __padButton(0, "DOWN", 0);
      gamepads.poll(t0 + 46 * 16);
      chooseUpgrade(0, true);
      return { held, moved };
    });
    await page.evaluate(() => __padUnplug(0));
    // the mouse: Tetsu's right-click dash, and a chord
    const m = await page.evaluate(() => {
      for (let i = 0; i < 60 && game.state !== "playing"; i++) update(1 / 60);
      resumeGame(); // (unplugging the pad in use paused the run)
      padSetDevice("none");
      delete input.mouse.clientX; // (refreshMouseWorld would put the cursor back where the page last saw it)
      delete input.mouse.clientY;
      switchCharacter("tetsu");
      Object.assign(player, { x: 2000, y: GROUND_Y - player.h, vx: 0, vy: 0, facing: 1, heat: 100, specialCd: 0 });
      update(1 / 60);
      const pc = centerOf(player);
      Object.assign(input.mouse, { x: pc.x - 400, y: pc.y - 200, flame: true });
      update(1 / 60);
      const dash = player.dash ? { vx: player.dash.vx, vy: player.dash.vy } : null;
      input.mouse.flame = false;
      for (let i = 0; i < 30; i++) update(1 / 60);
      const r = canvas.getBoundingClientRect();
      const ev = (type, button, buttons) => ({ pointerType: "mouse", bubbles: true, cancelable: true, button, buttons, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, pointerId: 1 });
      canvas.dispatchEvent(new PointerEvent("pointerdown", ev("pointerdown", 0, 1)));
      dispatchEvent(new PointerEvent("pointermove", ev("pointermove", 2, 3))); // right pressed while left is held
      const chord = { zap: input.mouse.zap, flame: input.mouse.flame };
      dispatchEvent(new PointerEvent("pointermove", ev("pointermove", 0, 2))); // left let go, right still held
      const left = { zap: input.mouse.zap, flame: input.mouse.flame };
      dispatchEvent(new PointerEvent("pointerup", ev("pointerup", 2, 0)));
      return { dash, chord, left, done: { zap: input.mouse.zap, flame: input.mouse.flame } };
    });
    assert(g.early && g.opened, "the game-over screen should ignore a press for a second: " + JSON.stringify(g));
    assert(g.dropEarly === "over" && g.dropLate === "playing", "Drop In right after a game over should wait a moment: " + JSON.stringify(g));
    assert(p.held && p.moved, "a direction held as the level-up opened shouldn't move its focus (a new press should): " + JSON.stringify(p));
    assert(m.dash && m.dash.vx < 0 && m.dash.vy < 0, "a right-click should dash Tetsu toward the cursor (up and behind her): " + JSON.stringify(m.dash));
    assert(m.chord.zap && m.chord.flame && !m.left.zap && m.left.flame && !m.done.flame, "a mouse chord should be read: " + JSON.stringify(m));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.5.2 the system's reduce-motion setting calms the screen shake to a quarter", async () => {
    const shake = async (reducedMotion) => {
      const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 }, reducedMotion });
      await startRun(page);
      const max = await page.evaluate(() => {
        let most = 0;
        const t = ctx.translate;
        for (let i = 0; i < 40; i++) {
          let first = true;
          ctx.translate = function (x, y) {
            if (first) most = Math.max(most, Math.abs(x), Math.abs(y));
            first = false;
            return t.apply(this, arguments);
          };
          camera.shake = 20;
          render(game.time);
        }
        ctx.translate = t;
        camera.shake = 0;
        return most;
      });
      await context.close();
      return { max, problems };
    };
    const calm = await shake("reduce");
    const full = await shake("no-preference");
    assert(calm.max <= 5.01 && full.max > 8, `the shake: reduced ${calm.max}, full ${full.max}`);
    assert(!calm.problems.length && !full.problems.length, calm.problems.concat(full.problems).join("; "));
  });

  // ------------------------------------------------------------------ v3.6 ----
  await test("v3.6 sounds: each IC is hurt with their own voice (not the shared sample); an enemy sounds like what it's made of when it's hit and when it dies; a shield block, a burn, a heavy blow and a hacked enemy add theirs, a fall and a bleed none; the level-up, loadout and respec screens play no hit sounds (a pick used to play the enemies' hit samples)", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine" } });
    const r = await page.evaluate(() => {
      const played = [];
      synth.play = (name) => (played.push(name), true);
      const samples = [];
      Object.keys(sfx).forEach((k) => (sfx[k].play = () => samples.push(k)));
      const take = () => played.splice(0, played.length);
      const out = { hurts: {}, hits: {}, samples: {} };
      for (const ic of ["paine", "tetsu", "sudo", "chrome", "flyer"]) {
        freshPlayer(ic);
        player.invuln = 0;
        take();
        hurtPlayer(10, player.x + 100, player.y, null);
        out.hurts[ic] = take().filter((n) => n.startsWith("hurt"));
      }
      out.samples.hurt = samples.splice(0);
      freshPlayer("paine");
      player.invuln = 999; // (nothing below may hurt her)
      const at = (type) => spawnEnemy(type, player.x + 500, GROUND_Y - ENEMY_TYPES[type].h - 300, { elite: false });
      for (const type of Object.keys(ENEMY_TYPES)) {
        const e = at(type);
        take();
        damageEnemy(e, 0.5, { source: "drone" });
        const hit = take();
        damageEnemy(e, e.hp + 500, { source: "drone" });
        out.hits[type] = { hit, die: take() };
        enemies.forEach((o) => (o.dead = true)); // (fork children, bomber blasts)
        sweepDead();
      }
      out.samples.enemies = samples.splice(0);
      // how the hit landed
      const ctxHit = (type, amount, opts, setup) => {
        const e = at(type);
        if (setup) setup(e);
        take();
        damageEnemy(e, amount, opts);
        e.dead = true;
        sweepDead();
        return take();
      };
      out.block = ctxHit("enforcer", 1, { source: "arrow", fromX: player.x + 500 - 300 }, (e) => (e.facing = -1));
      out.back = ctxHit("enforcer", 1, { source: "arrow", fromX: player.x + 500 + 300 }, (e) => (e.facing = -1));
      out.burn = ctxHit("crawler", 1, { source: "heat" });
      out.heavy = ctxHit("ninja", 1, { source: "hammer" });
      out.hacked = ctxHit("drone", 1, { source: "em" }, (e) => (e.vulnT = 3));
      out.fall = ctxHit("crawler", 1, { source: "fall" });
      out.bleed = ctxHit("crawler", 1, { source: "bleed" });
      // the menus: open a level-up and pick a card (the real path, not instant)
      take();
      samples.splice(0);
      progress.pending = 1;
      openLevelUp();
      levelUpShownAt = -1e9;
      chooseUpgrade(0);
      out.levelUp = take();
      out.samples.levelUp = samples.splice(0);
      return out;
    });
    const ics = ["paine", "tetsu", "sudo", "chrome", "flyer"];
    const voices = ics.map((ic) => r.hurts[ic].join());
    assert(ics.every((ic, i) => voices[i] === "hurt" + ic[0].toUpperCase() + ic.slice(1)), "the IC hurt sounds: " + JSON.stringify(r.hurts));
    assert(!r.samples.hurt.includes("damage"), "the shared hurt sample still plays: " + r.samples.hurt.join());
    const MAT = { crawler: "Glitch", forkbomb: "Glitch", drone: "Tin", bomber: "Tin", hotfix: "Tin", reaper: "Chrome", ninja: "Cyborg", dragon: "Heavy", enforcer: "Heavy", lobber: "Heavy", monolith: "Heavy", sniper: "Turret", ratelimiter: "Turret" };
    const types = Object.keys(r.hits);
    assert(types.length >= 13 && types.every((t) => MAT[t]), "enemy types: " + types.join());
    const wrong = types.filter((t) => {
      const { hit, die } = r.hits[t];
      const plates = t === "monolith" && !hit.length; // (a plate can take a weak hit whole: plateBreak/armorClang, enemies2.js)
      return !(plates || hit.includes("hit" + MAT[t])) || !die.includes("die" + MAT[t]) || hit.some((n) => n.startsWith("die"));
    });
    assert(!wrong.length, "hit/death sounds: " + JSON.stringify(wrong.map((t) => [t, r.hits[t]])));
    assert(!r.samples.enemies.some((s) => s === "kill" || s === "zapHit"), "the old shared hit/kill samples still play: " + r.samples.enemies.join());
    assert(r.block.includes("hitBlock") && !r.block.includes("hitHeavy"), "a shield block: " + r.block.join());
    assert(r.back.includes("hitHeavy") && !r.back.includes("hitBlock"), "a hit from behind the shield: " + r.back.join());
    assert(r.burn.includes("hitGlitch") && r.burn.includes("hitSizzle"), "a burn: " + r.burn.join());
    assert(r.heavy.includes("hitCyborg") && r.heavy.includes("hitCrit"), "a heavy blow: " + r.heavy.join());
    assert(r.hacked.includes("hitTin") && r.hacked.includes("hitHacked"), "a hacked enemy: " + r.hacked.join());
    assert(!r.fall.some((n) => n.startsWith("hit")) && !r.bleed.some((n) => n.startsWith("hit")), "a fall or bleed played a hit sound: " + JSON.stringify([r.fall, r.bleed]));
    assert(r.levelUp.includes("levelUp") && r.levelUp.includes("install"), "the level-up screen's own sounds: " + r.levelUp.join());
    assert(!r.levelUp.some((n) => /^(hit|die)/.test(n)) && !r.samples.levelUp.length, "the level-up screen plays hit sounds: " + JSON.stringify([r.levelUp, r.samples.levelUp]));
    // the loadout wall and the respec screen
    await page.waitForFunction(() => game.state === "playing", null, { timeout: 3000 }); // (the install animation)
    const ui = await page.evaluate(() => {
      const played = [];
      synth.play = (name) => (played.push(name), true);
      const samples = [];
      Object.keys(sfx).forEach((k) => (sfx[k].play = () => samples.push(k)));
      openLoadout();
      toggleLoadout("heart");
      toggleLoadout("heart");
      closeLoadout();
      const loadout = played.splice(0);
      upg.heart = 2;
      openRespec();
      respec.draft.heart = 1;
      respec.draft.legs = (respec.draft.legs || 0) + 1;
      applyRespec();
      return { loadout, respec: played.splice(0), samples };
    });
    assert(ui.loadout.join() === "uiSelect,uiBack", "the loadout toggles: " + ui.loadout.join());
    assert(ui.respec.includes("install") && !ui.samples.length, "the respec / samples: " + JSON.stringify(ui));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.6 Flyer: her drones fight on their own (they used to fire only while you did), a little slower than on command; firing, her craft's nose gun shoots light red rounds from the nose at the aim (she turns round for one behind her; not in the dive) and the drones join in; tougher (70 HP, 105 from level 4), 1.5x larger, spread out round her", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "flyer", autoFire: false, autoFlame: false } });
    await page.evaluate(DUMMY);
    const r = await page.evaluate(() => {
      const p = player;
      const out = {};
      Object.assign(p, { x: 2000, y: GROUND_Y - p.h, vx: 0, facing: 1 });
      resetFlyerKit();
      for (let i = 0; i < 60; i++) update(1 / 60);
      const ds = p.drones;
      const pc = centerOf(p);
      out.kit = { hp: ds.map((d) => d.maxHp).join(), box: `${ds[0].w}x${ds[0].h}`, slots: DRONE.slots.map((s) => Math.round(Math.hypot(s[0], s[1]))), nose: stats.nose.damage, round: stats.drones.damage };
      // nobody firing: they pick their own targets
      const t1 = __dummy("crawler", pc.x + 380, { stun: 99 });
      const shots = (n, fn) => {
        const seen = new Set();
        const list = [];
        for (let i = 0; i < n; i++) {
          if (fn) fn();
          update(1 / 60);
          playerShots.forEach((s) => s.kind === "dart" && !seen.has(s) && (seen.add(s), list.push(s)));
        }
        return list;
      };
      const own = shots(120);
      out.own = { darts: own.filter((s) => !s.nose).length, nose: own.filter((s) => s.nose).length, dealt: Math.round(500 - t1.hp), command: p.firingT > 0 };
      t1.dead = true;
      playerShots.length = 0;
      // firing at an enemy (the mouse on it): the nose gun and the drones
      const t2 = __dummy("crawler", pc.x + 420, { stun: 99 });
      const c2 = centerOf(t2);
      const m0 = noseMuzzle(); // at rest: the art's fx.nose, from her feet
      out.muzzle = [Math.round(m0.x - p.x - p.w / 2), Math.round(m0.y - p.y - p.h)];
      const spawns = [];
      const push = playerShots.push;
      playerShots.push = function (s) {
        if (s.nose) {
          const m = noseMuzzle();
          spawns.push(Math.hypot(s.x - m.x, s.y - m.y));
        }
        return push.apply(this, arguments);
      };
      const fired = shots(120, () => Object.assign(input.mouse, { zap: true, x: c2.x, y: c2.y }));
      playerShots.push = push;
      input.mouse.zap = false;
      const nose = fired.filter((s) => s.nose);
      out.fired = { darts: fired.filter((s) => !s.nose).length, nose: nose.length, from: Math.max(...spawns), damage: nose.length && nose[0].damage, dealt: Math.round(500 - t2.hp), command: p.firingT > 0 };
      t2.dead = true;
      playerShots.length = 0;
      // the mouse behind her: she turns round to fire it
      Object.assign(input.mouse, { zap: true, x: centerOf(p).x - 400, y: centerOf(p).y - 40 });
      p.noseCd = 0;
      update(1 / 60);
      out.turned = p.facing === -1 && playerShots.some((s) => s.nose && s.vx < 0);
      // straight up: it tilts at most 1.15 rad from level
      playerShots.length = 0;
      Object.assign(input.mouse, { x: centerOf(p).x - 5, y: centerOf(p).y - 600 });
      for (let i = 0; i < 20 && !playerShots.some((s) => s.nose); i++) update(1 / 60);
      const up = playerShots.find((s) => s.nose);
      out.tilt = up ? +Math.abs(aimPitch(up.angle, p.facing)).toFixed(2) : -1;
      // the dive: no nose fire
      playerShots.length = 0;
      p.stomp = { phase: "dive", t: 0, hit: new Set() };
      p.noseCd = 0;
      fireNoseGun(1 / 60, { x: centerOf(p).x + 300, y: centerOf(p).y });
      out.dive = playerShots.filter((s) => s.nose).length;
      p.stomp = null;
      input.mouse.zap = false;
      // level 4: +50% drone HP
      upg.zap = 4;
      computeStats();
      update(1 / 60);
      out.lv4 = ds.map((d) => Math.round(d.maxHp)).join();
      return out;
    });
    assert(r.kit.hp === "70,70,70" && r.kit.box === "45x33" && r.lv4 === "105,105,105", "drone HP / size: " + JSON.stringify(r));
    assert(r.kit.slots.every((d) => d >= 150), "the drones' spots are spread out: " + JSON.stringify(r.kit));
    assert(r.kit.nose > 0 && r.kit.nose < r.kit.round, "the nose gun hits lighter than a drone: " + JSON.stringify(r.kit));
    assert(r.own.darts >= 4 && r.own.nose === 0 && r.own.dealt >= r.kit.round * 3 && !r.own.command, "the drones on their own: " + JSON.stringify(r.own));
    assert(r.fired.nose >= 6 && r.fired.from <= 1 && r.fired.damage === r.kit.nose && r.fired.darts > r.own.darts && r.fired.command, "firing: the nose gun and the drones: " + JSON.stringify(r.fired));
    assert(Math.abs(r.muzzle[0] - 45) <= 2 && Math.abs(r.muzzle[1] + 25) <= 2, "the nose gun's muzzle (fx.nose 45, -25): " + JSON.stringify(r.muzzle));
    assert(r.turned && r.tilt > 0 && r.tilt <= 1.16 && r.dive === 0, "turning, tilting, the dive: " + JSON.stringify(r));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.6 Paine: her run keeps pace with the ground (20 fps: her cycle is one stride where the others' are two, and at their 10 fps her feet slid), the body dips as the foot takes her weight, a puff where it lands; crouched, she draws the bow along the aim on her crouch aim rows (her own frames: her standing aims on the landing's squat; the flat bow pointed at the floor) and the arrow leaves the drawn tip, a level one low enough to hit a Glitch Crawler; past the crouch band she stands to shoot as before", async () => {
    // The sheet: every colour one of her painted sheet's; under the hips, the
    // squat's legs pixel for pixel; the down row's draw and full draw her
    // standing down aim's
    const { decodePNG } = require(path.join(ROOT, "tools/art_import.cjs"));
    const sheet = decodePNG(fs.readFileSync(path.join(ROOT, "img/paine/paine3-crouch-aim.png")));
    const painted = decodePNG(fs.readFileSync(path.join(ROOT, "img/paine/paine3.png")));
    const key = (d, i) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
    const own = new Set();
    for (let i = 0; i < painted.data.length; i += 4) own.add(key(painted.data, i));
    let foreign = 0;
    for (let i = 0; i < sheet.data.length; i += 4) if (sheet.data[i + 3] && !own.has(key(sheet.data, i))) foreign++;
    const px = (s, row, col, x, y) => key(s.data, ((row * 144 + y) * s.w + col * 112 + x) * 4);
    let legs = 0;
    let down = 0;
    for (let col = 0; col < 4; col++) {
      for (let y = 0; y < 144; y++) {
        for (let x = 0; x < 112; x++) {
          if (y >= 117 && x >= 37 && x <= 77 && px(sheet, 4, col, x, y) !== px(painted, 28, 0, x, y)) legs++;
          if (col < 2 && px(sheet, 5, col, x, y) !== px(painted, 20, col, x, y)) down++;
        }
      }
    }
    assert(sheet.w === 448 && sheet.h === 864 && foreign === 0 && legs === 0 && down === 0, "the crouch aim sheet: " + JSON.stringify({ w: sheet.w, h: sheet.h, foreign, legs, down }));

    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false, loadout: ["magnet", "heart"] } });
    await page.waitForFunction(() => isReady(IMG.paine3CrouchAim), null, { timeout: 8000 });
    await page.evaluate(DUMMY);
    const r = await page.evaluate(() => {
      const p = player;
      const out = { fps: runCycle().fps, others: ["tetsu", "sudo", "chrome", "flyer"].map((id) => runCycle(CHARACTERS[id]).fps) };
      const reset = () => {
        input.keys.clear();
        Object.assign(input.mouse, { zap: false });
        Object.assign(p, { x: 2000, y: GROUND_Y - p.h, vx: 0, vy: 0, facing: 1, draw: null, releaseT: 0, zapCd: 0, invuln: 99 });
        for (let i = 0; i < 20; i++) update(1 / 60);
      };
      // the run: the frames it shows over 1 s at full speed, the dust's puffs
      reset();
      const puffs = [];
      const dust0 = dust;
      dust = (x, y, n, s) => { puffs.push({ ahead: Math.round((x - (player.x + player.w / 2)) * player.facing) }); return dust0(x, y, n, s); };
      input.keys.add("KeyD");
      for (let i = 0; i < 30; i++) update(1 / 60); // (up to speed)
      puffs.length = 0;
      const seen = [];
      let steps = 0;
      for (let i = 0; i < 60; i++) {
        const before = p.frameX;
        const n = puffs.length;
        update(1 / 60);
        if (p.frameX !== before) steps++;
        seen.push(p.frameX);
        puffs.slice(n).forEach((q) => (q.frame = p.frameX)); // (the frame the puff came with)
      }
      out.run = { steps, frames: [...new Set(seen)].sort().join(""), vx: Math.round(p.vx), puffs: puffs.length, onContact: puffs.every((q) => q.frame === 0 && q.ahead > 0) };
      // the bob: drawn lower as the foot takes her weight, higher off it
      const f = heroFrame();
      const tr = ctx.translate;
      const bob = [];
      for (const fx of [0, 1, 2, 3]) {
        p.frameX = fx;
        let first = null;
        ctx.translate = function (x, y) { if (first === null) first = y; return tr.call(this, x, y); };
        drawHeroSprite(500, 800, 0);
        ctx.translate = tr;
        bob.push(first - 800);
      }
      out.bob = { run: f.run, bob: bob.join(",") };
      dust = dust0;
      input.keys.delete("KeyD");
      // crouched: the aim rows (up, level, down), the arrow from the drawn tip
      const shot = (deg, facing) => {
        reset();
        input.keys.add("KeyS");
        p.facing = facing;
        for (let i = 0; i < 20; i++) update(1 / 60);
        const pc = centerOf(p);
        const a = (deg * Math.PI) / 180;
        Object.assign(input.mouse, { x: pc.x + Math.cos(a) * 400 * facing, y: pc.y + Math.sin(a) * 400, zap: true });
        let full = null;
        let from = null;
        const push = playerShots.push;
        playerShots.push = function (s) {
          if (s.kind === "arrow" && !from) {
            const C = heroArt().crouch;
            const k = aimStep(heroArt(), s.angle, p.facing, C.aim);
            const at = heroPoint(C.aim.tip[k]);
            from = { d: Math.round(Math.hypot(s.x - at.x, s.y - at.y) * 10) / 10, up: Math.round(p.y + p.h - s.y), crouch: p.crouch };
          }
          return push.apply(this, arguments);
        };
        for (let i = 0; i < 80 && !from; i++) {
          update(1 / 60);
          if (!full && p.draw && bowFrame() === 1) {
            const fr = heroFrame();
            full = { sheet: fr.sheet.src.split("/").pop(), row: fr.row, fx: fr.fx, crouch: p.crouch };
          }
        }
        playerShots.push = push;
        input.mouse.zap = false;
        input.keys.delete("KeyS");
        return { deg, facing, full, from };
      };
      out.crouch = [shot(-20, 1), shot(0, 1), shot(20, 1), shot(-20, -1), shot(0, -1), shot(20, -1)];
      out.stand = shot(-45, 1);
      // a level arrow from the crouch hits a Glitch Crawler ahead
      reset();
      input.keys.add("KeyS");
      for (let i = 0; i < 20; i++) update(1 / 60);
      const pc = centerOf(p);
      const t = __dummy("crawler", pc.x + 300, { stun: 99, speed: 0 });
      Object.assign(input.mouse, { x: pc.x + 600, y: pc.y, zap: true });
      for (let i = 0; i < 90 && t.hp === 500; i++) update(1 / 60);
      out.crawler = { hp: t.hp, crouch: p.crouch };
      input.mouse.zap = false;
      input.keys.clear();
      return out;
    });
    assert(r.fps === 20 && r.others.every((f) => f === 10), "the run's pace: " + JSON.stringify(r));
    // (20 frames a second at full speed, all 4 of them; a puff each stride, on the foot that lands, ahead)
    assert(r.run.steps >= 19 && r.run.steps <= 22 && r.run.frames === "0123" && r.run.puffs >= 4 && r.run.puffs <= 6 && r.run.onContact, "the run: " + JSON.stringify(r.run));
    assert(r.bob.run === true && r.bob.bob === "1,2,0,-2", "the bob (art.run.bob): " + JSON.stringify(r.bob));
    const want = { "-20": 0, 0: 1, 20: 2 };
    for (const c of r.crouch) {
      const k = want[c.deg];
      assert(c.full && c.full.sheet === "paine3-crouch-aim.png" && c.full.row === (c.facing < 0 ? 0 : 3) + k && c.full.fx === 1 && c.full.crouch, "crouched, the aim row: " + JSON.stringify(c));
      assert(c.from && c.from.d <= 1 && c.from.crouch, "crouched, the arrow leaves the drawn tip: " + JSON.stringify(c));
    }
    assert(Math.abs(r.crouch[1].from.up - 57.5) <= 1 && Math.abs(r.crouch[4].from.up - 57.5) <= 1, "the level crouch arrow, 57.5 px up: " + JSON.stringify(r.crouch.map((c) => c.from)));
    assert(r.stand.full && r.stand.full.sheet === "paine3.png" && !r.stand.full.crouch && r.stand.full.row >= 15 && r.stand.full.row <= 18, "past the band she stands to shoot: " + JSON.stringify(r.stand));
    assert(r.crawler.hp < 500 && r.crawler.crouch, "a level crouch arrow hits a Glitch Crawler: " + JSON.stringify(r.crawler));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.6 the ICs look where you aim: the mouse moving (and a moment after), the aim stick or a firing finger turns a standing IC to face it; Paine's bow and Sudo's blaster follow it between shots (her aim rows' draw frame, crouched her crouch aim rows'; his hold frame); running, the legs lead; mid-attack they keep their way; the mouse at rest, or keys alone, leave them be", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    await page.waitForFunction(() => isReady(IMG.paine3CrouchAim) && isReady(IMG.hackermanAim), null, { timeout: 8000 });
    const r = await page.evaluate(() => {
      // a real pointer move to a world point (input.js's listener)
      const pointer = (wx, wy) => {
        const b = canvas.getBoundingClientRect();
        const k = b.width / W;
        dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse", clientX: b.left + (wx - camera.x) * k, clientY: b.top + (wy - camera.y) * k }));
      };
      const step = (n) => { for (let i = 0; i < n; i++) update(1 / 60); };
      const shown = () => {
        const f = heroFrame();
        return { sheet: f.sheet && f.sheet.src ? f.sheet.src.split("/").pop() : "?", row: f.row, fx: f.fx };
      };
      const out = {};
      for (const id of CHARACTER_ORDER) {
        Object.assign(settings, { character: id });
        applySettings();
        startGame();
        skipIntro();
        director.firstSpawn = 1e9;
        const p = player;
        input.keys.clear();
        Object.assign(input.aim, { id: null, x: 0, y: 0 });
        Object.assign(p, { x: 2000, y: GROUND_Y - p.h, vx: 0, vy: 0, facing: 1, invuln: 99 });
        input.mouse.moved = false;
        step(120); // (an earlier IC's look has run out)
        const o = { keys: p.look === null && p.facing === 1 };
        let pc = centerOf(p);
        pointer(pc.x - 260, pc.y - 10); // behind
        step(5);
        o.behind = p.facing === -1 && !!p.look;
        pc = centerOf(p);
        pointer(pc.x + 160, pc.y - 170); // ahead, up
        step(5);
        o.ahead = p.facing === 1;
        const art = heroArt();
        if (id === "paine") {
          const k = aimStep(art, p.look.angle, 1);
          o.pose = { ...shown(), want: art.aim.rows[1] + k };
        }
        if (id === "sudo") o.pose = { ...shown(), want: art.aim.rows[1] + aimStep(art, p.look.angle, 1, art.aim), hold: art.aim.hold };
        // the mouse at rest: the look runs out, the idle comes back
        step(Math.ceil((AIM_TRACK.linger + 0.5) * 60));
        o.rest = { look: p.look, ...shown(), idle: art.idle };
        // running right with the mouse behind: the legs lead
        input.keys.add("KeyD");
        step(10);
        pc = centerOf(p);
        pointer(pc.x - 300, pc.y);
        step(6);
        o.run = { facing: p.facing, ...shown() };
        input.keys.delete("KeyD");
        step(30);
        // mid-attack, the facing holds
        p.facing = 1;
        p.fireAnim = p.fireAnimMax = 0.4;
        pc = centerOf(p);
        pointer(pc.x - 300, pc.y);
        update(1 / 60);
        o.busy = p.facing;
        p.fireAnim = 0;
        step(Math.ceil((AIM_TRACK.linger + 0.5) * 60));
        // the aim stick (twin-stick) behind
        p.facing = 1;
        Object.assign(input.aim, { id: 7, x: -0.9, y: 0.1 });
        step(3);
        o.stick = p.facing;
        Object.assign(input.aim, { id: null, x: 0, y: 0 });
        step(60);
        if (id === "paine") {
          // crouched, the bow on the crouch aim row's draw frame
          p.facing = 1;
          input.keys.add("KeyS");
          step(20);
          pc = centerOf(p);
          pointer(pc.x + 400, pc.y);
          step(4);
          o.crouch = { crouch: p.crouch, ...shown(), want: art.crouch.aim.rows[1] + 1 };
          input.keys.delete("KeyS");
          step(Math.ceil((AIM_TRACK.linger + 0.5) * 60));
        }
        out[id] = o;
      }
      return out;
    });
    for (const id of ["paine", "tetsu", "sudo", "chrome", "flyer"]) {
      const o = r[id];
      assert(o.keys && o.behind && o.ahead, `${id}: faces the cursor, not before it moves: ` + JSON.stringify(o));
      assert(o.rest.look === null && o.rest.fx === o.rest.idle, `${id}: the mouse at rest, the idle: ` + JSON.stringify(o.rest));
      assert(o.run.facing === 1 && o.run.fx >= 0 && o.run.fx <= 3, `${id}: running, the legs lead: ` + JSON.stringify(o.run));
      assert(o.busy === 1 && o.stick === -1, `${id}: mid-attack it holds; the aim stick turns it: ` + JSON.stringify(o));
    }
    assert(r.paine.pose.sheet === "paine3.png" && r.paine.pose.row === r.paine.pose.want && r.paine.pose.fx === 0, "Paine's bow on the aim: " + JSON.stringify(r.paine.pose));
    assert(r.paine.crouch.crouch && r.paine.crouch.sheet === "paine3-crouch-aim.png" && r.paine.crouch.row === r.paine.crouch.want && r.paine.crouch.fx === 0, "crouched, the crouch aim row: " + JSON.stringify(r.paine.crouch));
    assert(r.sudo.pose.sheet === "hackerman-aim.png" && r.sudo.pose.row === r.sudo.pose.want && r.sudo.pose.fx === r.sudo.pose.hold, "Sudo's blaster on the aim: " + JSON.stringify(r.sudo.pose));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.6 the hero no longer turns see-through out of nowhere: a double jump on the street went higher than the Ghost in the Shell dive (Paine's, Flyer's) and switched on 8 s of thermoptic camo; the dive counts from the rooftop you left, and a real one still does", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { character: "paine", autoFire: false, autoFlame: false } });
    const r = await page.evaluate(() => {
      const out = {};
      for (const id of ["paine", "flyer"]) {
        Object.assign(settings, { character: id });
        applySettings();
        startGame();
        skipIntro();
        director.firstSpawn = 1e9;
        const p = player;
        Object.assign(p, { x: 1500, y: GROUND_Y - p.h, vx: 0, vy: 0, camoCd: 0, camo: 0 });
        for (let i = 0; i < 30; i++) update(1 / 60);
        let top = 1e9;
        input.jumpQueued = true;
        input.keys.add("Space");
        for (let i = 0; i < 400; i++) {
          update(1 / 60);
          top = Math.min(top, p.y + p.h);
          if (i === 18) input.jumpQueued = true; // the double jump, near the top
          if (p.onGround && i > 30) break;
        }
        input.keys.clear();
        update(1 / 60);
        out[id] = { height: Math.round(GROUND_Y - top), street: p.standingOn === GROUND, camo: p.camo };
      }
      // a dive off a rooftop: you leave the roof, you land on the street
      const p = player;
      const roof = platforms.find((x) => !x.ax && !x.ay && GROUND_Y - x.y >= EASTER.diveHeight + 40);
      Object.assign(p, { x: roof.x + roof.w / 2 - p.w / 2, y: roof.y - p.h, vx: 0, vy: 0, camo: 0, camoCd: 0 });
      for (let i = 0; i < 10; i++) update(1 / 60);
      const onRoof = p.onGround && p.standingOn === roof;
      Object.assign(p, { onGround: false, standingOn: null, y: GROUND_Y - p.h - 60, vy: 0 }); // (off the roof, falling to the street)
      for (let i = 0; i < 120 && !p.onGround; i++) update(1 / 60);
      update(1 / 60);
      out.dive = { roof: Math.round(GROUND_Y - roof.y), onRoof, street: p.standingOn === GROUND, camo: p.camo > 7 };
      return out;
    });
    assert(r.paine.height >= 440 && r.paine.street && r.paine.camo === 0, "Paine's double jump on the street: " + JSON.stringify(r.paine));
    assert(r.flyer.height >= 440 && r.flyer.street && r.flyer.camo === 0, "Flyer's double jump on the street: " + JSON.stringify(r.flyer));
    assert(r.dive.onRoof && r.dive.street && r.dive.camo, "a rooftop dive still turns on the camo: " + JSON.stringify(r.dive));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.6 Restart picks the perks again: the pause menu's Restart opens the loadout (the run stays paused behind it; Back or Escape returns to the pause menu, and the HUD's pause button can't resume the run behind it), and DROP IN starts a fresh run on the new picks", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page, { settings: { loadout: ["heart", "armor"] } });
    const paused = await page.evaluate(() => {
      for (let i = 0; i < 30; i++) update(1 / 60);
      upg.heart = 4; // (progress the restart throws away)
      game.time = 99;
      pauseGame();
      overlayShownAt = -1e9;
      return { state: game.state, restart: overlayBtn2.hidden ? null : overlayBtn2.textContent, heart: lv("heart") };
    });
    await page.click("#overlay-btn-2");
    const opened = await page.evaluate(() => ({ loadout: !loadoutEl.hidden, overlay: !overlay.hidden, state: game.state }));
    // (phones in portrait show the HUD's pause button above the game, where the loadout doesn't cover it)
    const pauseBtn = await page.evaluate(() => {
      document.getElementById("btn-pause").click();
      return { state: game.state, loadout: !loadoutEl.hidden };
    });
    await page.click("#loadout-back");
    const back = await page.evaluate(() => ({ loadout: !loadoutEl.hidden, overlay: !overlay.hidden, state: game.state, title: overlayTitle.textContent }));
    await page.click("#overlay-btn-2");
    await page.keyboard.press("Escape");
    const esc = await page.evaluate(() => ({ loadout: !loadoutEl.hidden, overlay: !overlay.hidden, state: game.state }));
    await page.click("#overlay-btn-2");
    await page.click(`#loadout-grid .card[data-id="magnet"]`);
    await page.click(`#loadout-grid .card[data-id="legs"]`);
    await page.click("#drop-btn");
    await page.waitForTimeout(100);
    const run = await page.evaluate(() => ({ state: game.state, intro: intro.active, loadout: !loadoutEl.hidden, overlay: !overlay.hidden, picks: [...settings.loadout].sort().join(","), magnet: lv("magnet"), legs: lv("legs"), heart: lv("heart"), armor: lv("armor"), fresh: game.time < 5 }));
    assert(paused.state === "paused" && paused.restart === "Restart" && paused.heart === 4, "the pause menu: " + JSON.stringify(paused));
    assert(opened.loadout && !opened.overlay && opened.state === "paused", "Restart did not open the loadout over the paused run: " + JSON.stringify(opened));
    assert(pauseBtn.state === "paused" && pauseBtn.loadout, "the HUD's pause button resumed the run behind the loadout: " + JSON.stringify(pauseBtn));
    assert(!back.loadout && back.overlay && back.state === "paused" && back.title === "Paused", "Back did not return to the pause menu: " + JSON.stringify(back));
    assert(!esc.loadout && esc.overlay && esc.state === "paused", "Escape did not return to the pause menu: " + JSON.stringify(esc));
    assert(run.state === "playing" && run.intro && !run.loadout && !run.overlay && run.fresh, "DROP IN did not start a new run: " + JSON.stringify(run));
    assert(run.picks === "legs,magnet" && run.magnet === 1 && run.legs === 1 && run.heart === 0 && run.armor === 0, "the new run is not on the new picks: " + JSON.stringify(run));
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.6.1 a broken frame doesn't freeze the game: an error in update or render is thrown once (not every frame), the canvas is reset after a drawing error, and a run that keeps failing pauses and says so; Resume carries on", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await startRun(page);
    // A drawing error between save() and restore() leaves the blend mode dirty
    await page.evaluate(() => {
      window.realDrawEffects = drawEffects;
      drawEffects = () => {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        throw new Error("test render fault");
      };
    });
    await page.waitForTimeout(300);
    await page.evaluate(() => (drawEffects = window.realDrawEffects));
    await page.waitForTimeout(200);
    const drawn = await page.evaluate(() => ({ op: ctx.globalCompositeOperation, state: game.state }));
    // An error in update() every frame: thrown once, then the run pauses itself
    await page.evaluate(() => {
      window.realCamera = updateCamera;
      updateCamera = () => {
        throw new Error("test update fault");
      };
    });
    await page.waitForFunction(() => game.state === "paused", null, { timeout: 5000 });
    const paused = await page.evaluate(() => ({ state: game.state, fault: game.fault, text: document.getElementById("overlay-text").textContent }));
    await page.evaluate(() => (updateCamera = window.realCamera));
    await page.waitForTimeout(450); // (the menu's click guard)
    await page.click("#overlay-btn");
    await page.waitForTimeout(400);
    const resumed = await page.evaluate(() => ({ state: game.state, fault: game.fault, t: game.time }));
    const faults = problems.filter((p) => /test (render|update) fault/.test(p));
    const others = problems.filter((p) => !/test (render|update) fault/.test(p));
    assert(drawn.state === "playing" && drawn.op === "source-over", "the canvas kept the broken frame's blend mode: " + JSON.stringify(drawn));
    assert(paused.state === "paused" && paused.fault && /glitched/.test(paused.text), "a run that keeps failing did not pause and say so: " + JSON.stringify(paused));
    assert(resumed.state === "playing" && !resumed.fault && resumed.t > 0, "Resume did not carry on: " + JSON.stringify(resumed));
    assert(faults.length === 2, "each error should be thrown once, not every frame: " + faults.length + " " + faults.slice(0, 3).join(" | "));
    assert(!others.length, others.join("; "));
    await context.close();
  });

  await test("v3.6.1 keys and screens: Space on a focused HUD button works the button (it doesn't start the game), Enter on it during a level-up installs nothing, holding Enter on Reroll spends one reroll, holding Escape pauses once, the HUD pause button waits behind the leaderboard, a pick that finishes in a hidden tab leaves the run paused", async () => {
    const { context, page, problems } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    await page.evaluate(() => {
      Object.values(sfx).forEach((s) => (s.play = () => {}));
      music.play = () => {};
      overlayShownAt = -1e9;
    });
    await page.focus("#btn-mute");
    const muted0 = await page.evaluate(() => SoundSystem.muted);
    await page.keyboard.press("Space");
    await page.waitForTimeout(200);
    const menu = await page.evaluate(() => ({ state: game.state, loadout: !loadoutEl.hidden, muted: SoundSystem.muted }));
    await page.keyboard.press("Space"); // (and back)
    await startRun(page);
    await page.evaluate(() => openLevelUp());
    await page.waitForTimeout(650); // (the level-up's pick guard)
    await page.evaluate(() => document.getElementById("btn-mute").focus());
    const mutedLu = await page.evaluate(() => SoundSystem.muted);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(250);
    const lu = await page.evaluate(() => ({ state: game.state, muted: SoundSystem.muted }));
    await page.evaluate(() => rerollBtn.focus());
    const rr0 = await page.evaluate(() => progress.rerolls);
    for (let i = 0; i < 4; i++) await page.keyboard.down("Enter"); // the 2nd to 4th are key repeats
    await page.keyboard.up("Enter");
    const rr1 = await page.evaluate(() => progress.rerolls);
    await page.evaluate(() => chooseUpgrade(0, true));
    await page.waitForFunction(() => game.state === "playing");
    for (let i = 0; i < 5; i++) await page.keyboard.down("Escape");
    await page.keyboard.up("Escape");
    await page.waitForTimeout(100);
    const held = await page.evaluate(() => game.state);
    await page.waitForTimeout(450);
    await page.click("#lb-btn");
    await page.waitForTimeout(300);
    await page.evaluate(() => document.getElementById("btn-pause").click()); // (a phone held upright shows it above the panel)
    const lb = await page.evaluate(() => ({ state: game.state, open: !lbEl.hidden }));
    await page.keyboard.press("Escape");
    await page.evaluate(() => resumeGame());
    await page.evaluate(() => openLevelUp());
    await page.waitForTimeout(100);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      chooseUpgrade(0, true);
    });
    await page.waitForTimeout(1000);
    const hidden = await page.evaluate(() => {
      const state = game.state;
      delete document.hidden;
      return state;
    });
    assert(menu.state === "menu" && !menu.loadout && menu.muted !== muted0, "Space on the Mute button: " + JSON.stringify(menu));
    assert(lu.state === "levelup" && lu.muted !== mutedLu, "Enter on the Mute button during a level-up: " + JSON.stringify(lu));
    assert(rr1 === rr0 - 1, `holding Enter on Reroll spent ${rr0 - rr1} rerolls`);
    assert(held === "paused", "holding Escape left the run " + held);
    assert(lb.state === "paused" && lb.open, "the HUD pause button resumed the run behind the leaderboard: " + JSON.stringify(lb));
    assert(hidden === "paused", "a pick finishing in a hidden tab left the run " + hidden);
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await test("v3.6.1 stored data: a stored IC that isn't one (\"constructor\") loads as Paine instead of breaking the game, junk secret ids are dropped (the counter stays out of 8), and saving secrets or DATABASE entries merges what another tab saved", async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await context.addInitScript(() => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("cp2d77-settings", JSON.stringify({ character: "constructor" }));
      localStorage.setItem("cp2d77-secrets", JSON.stringify(["katana", "nope", 7, "moon", "__proto__"]));
    });
    const page = await context.newPage();
    const problems = [];
    page.on("pageerror", (e) => problems.push("page error: " + e.message));
    await page.goto(url, { waitUntil: "load" });
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const out = { character: settings.character, player: player.char, state: game.state, secrets: [...secretsFound].sort().join(",") };
      localStorage.setItem("cp2d77-secrets", JSON.stringify(["katana", "moon", "ghost"])); // another tab found the camo
      unlockSecret("tears");
      out.stored = JSON.parse(localStorage.getItem("cp2d77-secrets")).sort().join(",");
      localStorage.setItem("cp2d77-db", JSON.stringify([...discovered, "lobber"]));
      discover("crawler");
      out.db = ["lobber", "crawler"].every((id) => JSON.parse(localStorage.getItem("cp2d77-db")).includes(id));
      return out;
    });
    assert(r.character === "paine" && r.player === "paine" && r.state === "menu", "the stored IC: " + JSON.stringify(r));
    assert(r.secrets === "katana,moon", "stored secret ids: " + r.secrets);
    assert(r.stored === "ghost,katana,moon,tears", "saving the secrets dropped another tab's: " + r.stored);
    assert(r.db, "saving the DATABASE dropped another tab's entries");
    assert(!problems.length, problems.join("; "));
    await context.close();
  });

  await browser.close();
  server.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} tests passed${SHARD ? ` (shard ${SHARD.k + 1} of ${SHARD.n}, of ${testIndex} in all)` : ""}`);
  process.exit(failed.length ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
