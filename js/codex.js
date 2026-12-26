"use strict";
// =============================================================================
// Menus built from the database: the DATABASE screen (ICs, enemies, bosses,
// weapons and perks) and the helpers the IC select (js/select.js) shares. Enemies
// and bosses stay locked until you've met them.
// =============================================================================

// Draw one sprite cell onto a small canvas (waits for the image if needed)
function spriteCanvas(name, sx, sy, sw, sh, size, locked) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  c.className = "codex-sprite";
  const paint = () => {
    const img = IMG[name];
    if (!isReady(img)) return;
    const g = c.getContext("2d");
    g.imageSmoothingEnabled = false;
    const k = Math.min(size / sw, size / sh);
    const w = sw * k;
    const h = sh * k;
    g.clearRect(0, 0, size, size);
    g.drawImage(img, sx, sy, sw, sh, (size - w) / 2, (size - h) / 2, w, h);
    if (locked) {
      g.globalCompositeOperation = "source-atop";
      g.fillStyle = "#120826";
      g.fillRect(0, 0, size, size);
    }
  };
  if (isReady(IMG[name])) paint();
  else if (IMG[name]) IMG[name].addEventListener("load", paint, { once: true });
  return c;
}

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

function statBar(label, value, color) {
  const row = el("div", "stat");
  row.append(el("span", "stat-label", label));
  const bar = el("span", "stat-bar");
  const fill = el("span", "stat-fill");
  fill.style.width = `${Math.round(clamp(value, 0.04, 1) * 100)}%`;
  fill.style.background = color;
  bar.append(fill);
  row.append(bar);
  return row;
}

// IC base stats as bar fractions. Each range spans what the ICs actually
// have, so they read differently (armor is 0.1-0.5: a fraction blocked).
// (v3.4: over all five: Chrome's 180 HP and 350 speed, Flyer's 540 speed and 1500 jump)
const IC_STAT_RANGE = { hp: [40, 200], armor: [0, 0.6], speed: [300, 560], jump: [700, 1600] };
function icStatFrac(ch, key) {
  const [lo, hi] = IC_STAT_RANGE[key];
  return clamp((ch[key] - lo) / (hi - lo), 0.06, 1);
}

function portraitCanvas(ch, size) {
  const [sheet, cell] = portraitSheet(); // (64px v3.2 portraits once loaded)
  // v3.4: an IC with no cell in the sheet yet: its painted stand-in (icart.js)
  const stand = !portraitCellReady(sheet, cell, ch.portrait) && icFallbackPortrait(CHARACTER_ORDER.find((id) => CHARACTERS[id] === ch));
  if (stand) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    c.className = "codex-sprite";
    const g = c.getContext("2d");
    g.imageSmoothingEnabled = size < stand.width;
    g.drawImage(stand, 0, 0, size, size);
    return c;
  }
  return isReady(IMG[sheet]) ? spriteCanvas(sheet, ch.portrait * cell, 0, cell, cell, size) : spriteCanvas(CHARACTERS.paine.sprite.img, 0, 0, 32, 48, size);
}

// An IC's face cut from its painted bust (ch.bustFace: x, y, size as
// fractions of the bust's width, height, width), cropped by CSS so it stays
// sharp at any size and pixel ratio; `grow` widens the square round the face.
// Its box (the parent) needs position: relative and overflow: hidden. The HUD
// portrait stands in when there is no bust, or it fails to load.
const BUST_ASPECT = 720 / 576; // the busts' height / width (tools/art_portraits.cjs)
function bustFaceArt(ch, size, grow = 1) {
  const stand = !ch.bust && icFallbackFace(CHARACTER_ORDER.find((id) => CHARACTERS[id] === ch), size, grow); // (v3.4: the new ICs' painted stand-ins, icart.js)
  if (stand) return stand;
  if (!ch.bust || !ch.bustFace) return portraitCanvas(ch, size);
  const [x, y, s] = ch.bustFace;
  const g = Math.min(1, s * grow);
  const left = clamp(x + s / 2 - g / 2, 0, 1 - g);
  const top = clamp(y + (s / BUST_ASPECT) / 2 - g / BUST_ASPECT / 2, 0, 1 - g / BUST_ASPECT);
  const img = new Image();
  img.className = "bust-face";
  img.alt = "";
  img.style.width = `${100 / g}%`;
  img.style.left = `${(-left / g) * 100}%`;
  img.style.top = `${((-top * BUST_ASPECT) / g) * 100}%`;
  img.addEventListener("error", () => {
    if (ch.bustFallback && !img.fallbackTried) {
      img.fallbackTried = true;
      img.src = ch.bustFallback;
    } else img.replaceWith(portraitCanvas(ch, size));
  });
  img.src = ch.bust;
  return img;
}

// ---------------------------------------------------------------- Codex -----
const codexEl = document.getElementById("codex");
const codexBody = document.getElementById("codex-body");
let codexTab = "characters";

let codexFrom = null; // (v3.6.1: the focus goes back here on close)
function openCodex() {
  codexEl.hidden = false;
  renderCodex();
  codexFrom = focusInto(document.getElementById("codex-close"));
}
function closeCodex() {
  codexEl.hidden = true;
  focusBack(codexFrom);
}
document.getElementById("codex-btn").addEventListener("click", openCodex);
document.getElementById("codex-close").addEventListener("click", closeCodex);
document.querySelectorAll("[data-tab]").forEach((b) =>
  b.addEventListener("click", () => {
    codexTab = b.dataset.tab;
    renderCodex();
  })
);

function entry(locked) {
  const card = el("article", "codex-entry" + (locked ? " locked" : ""));
  return card;
}

function renderCodex() {
  document.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === codexTab)));
  codexBody.textContent = "";
  codexBody.scrollTop = 0;
  if (codexTab === "characters") {
    CHARACTER_ORDER.forEach((id) => {
      const ch = CHARACTERS[id];
      const card = entry(false);
      card.style.setProperty("--c", ch.color);
      const art = el("span", "codex-bust");
      art.append(bustFaceArt(ch, 96, 1.7)); // head and shoulders
      card.append(art);
      const info = el("div", "codex-info");
      info.append(el("h3", "", ch.title ? `${ch.name} // ${ch.title}` : ch.name));
      info.append(statBar("HP", icStatFrac(ch, "hp"), "#ff2f6d"), statBar("ARMOR", icStatFrac(ch, "armor"), "#19f5ff"), statBar("SPEED", icStatFrac(ch, "speed"), "#ffe14d"));
      info.append(el("p", "codex-kit", `PRIMARY WEAPON: ${ch.primary.name}. ${ch.primary.desc[0]}`));
      info.append(el("p", "codex-kit", `SPECIAL WEAPON (${ch.resource.name}): ${ch.special.name}. ${ch.special.desc[0]}`));
      info.append(el("p", "codex-kit", `PASSIVE: ${ch.passive}`));
      info.append(el("p", "codex-quote", `"${ch.quotes.start[0]}"`));
      info.append(el("p", "codex-lore", ch.lore));
      card.append(info);
      codexBody.append(card);
    });
  } else if (codexTab === "enemies") {
    const ids = Object.keys(ENEMY_TYPES).sort((a, b) => ENEMY_TYPES[a].from - ENEMY_TYPES[b].from);
    const known = ids.filter((id) => discovered.has(id)).length;
    codexBody.append(el("p", "codex-count", `${known}/${ids.length} ENTRIES DECRYPTED`));
    ids.forEach((id) => {
      const d = ENEMY_TYPES[id];
      const locked = !discovered.has(id);
      const card = entry(locked);
      const s = d.sheet;
      const img = isReady(IMG[s.img]) || !s.fallback ? s.img : s.fallback;
      const row = s.flip ? 0 : s.rowRight;
      card.append(spriteCanvas(img, 0, row * s.fh, s.fw, s.fh, 96, locked));
      const info = el("div", "codex-info");
      if (locked) {
        info.append(el("h3", "", "??? // ENCRYPTED"), el("p", "codex-lore", `Appears around ${formatTime(d.from)} into a run.`));
      } else {
        const kind = d.role || { melee: "MELEE", ranged: "RANGED", bomber: "KAMIKAZE", sniper: "SNIPER" }[d.kind];
        info.append(el("h3", "", `${d.name} // ${kind}${d.walker ? ", WALKER" : ", FLYER"}`));
        info.append(statBar("HP", d.hp / 70, "#ff2f6d"), statBar("DAMAGE", (d.shot ? d.shot.damage : d.damage) / 16, "#ff9b21"), statBar("SPEED", d.speed / 300, "#ffe14d"));
        info.append(el("p", "codex-kit", d.desc), el("p", "codex-lore", d.lore));
      }
      card.append(info);
      codexBody.append(card);
    });
  } else if (codexTab === "bosses") {
    Object.entries(BOSSES).forEach(([id, b]) => {
      const locked = !discovered.has(id);
      const card = entry(locked);
      const sh = isReady(IMG[b.sheet.img]) ? b.sheet : b.fallback;
      card.append(spriteCanvas(sh.img, 0, 0, sh.fw, sh.fh, 120, locked));
      const info = el("div", "codex-info");
      if (locked) info.append(el("h3", "", `??? // ${b.title.toUpperCase()}`), el("p", "codex-lore", "Survive long enough to meet it."));
      else {
        info.append(el("h3", "", `${b.name} // ${b.title.toUpperCase()}`), statBar("HP", b.hp / 4400, "#ff2457"));
        info.append(el("p", "codex-kit", b.desc));
        if (b.tells) info.append(el("p", "codex-kit", `TELLS: ${b.tells}`));
        info.append(el("p", "codex-lore", b.lore));
      }
      card.append(info);
      codexBody.append(card);
    });
  } else if (codexTab === "weapons") {
    // v3.6: the weapons and the perks are separate tabs. Each IC's own two
    // weapons: they level up from bosses and weapon crates.
    codexBody.append(el("p", "codex-count", "WEAPONS // EACH IC'S OWN: LEVEL UP FROM BOSSES AND WEAPON CRATES"));
    CHARACTER_ORDER.forEach((id) => {
      const ch = CHARACTERS[id];
      [
        [ch.primary, "PRIMARY"],
        [ch.special, "SPECIAL"],
      ].forEach(([u, slot]) => codexBody.append(skillEntry(u.name, u.icon, u.desc, `${ch.name}'S ${slot} WEAPON`, ch.color)));
    });
    // (Shock Stomp is listed here, as Flyer's special weapon: it left the perks)
  } else {
    // The perks every IC can install (the code calls them skills / UPGRADES)
    codexBody.append(el("p", "codex-count", "PERKS // EVERY IC'S: INSTALLED ON LEVEL-UPS"));
    const words = [...new Set(CHARACTER_ORDER.filter((id) => CHARACTERS[id].resource && !passiveSpecialIC(id)).map((id) => resourceWord(id)))].join("/");
    UPGRADES.forEach((u) => {
      const desc = u.desc.length > 1 ? u.desc : [u.desc[0].replace("{resource}", words)];
      codexBody.append(skillEntry(u.name, { sheet: "icons", cell: u.icon }, desc, `${skillKind(u)} PERK, UP TO LV ${u.max}`, "#ffe14d"));
    });
  }
}

function skillEntry(name, icon, desc, tag, color) {
  const card = entry(false);
  card.classList.add("skill");
  card.style.setProperty("--c", color);
  const size = iconCell(icon.sheet); // (render.js)
  card.append(spriteCanvas(icon.sheet, icon.cell * size, 0, size, size, 56));
  const info = el("div", "codex-info");
  info.append(el("h3", "", `${name} // ${tag}`));
  const list = el("ol", "codex-levels");
  desc.forEach((d) => list.append(el("li", "", d)));
  info.append(list);
  card.append(info);
  return card;
}
