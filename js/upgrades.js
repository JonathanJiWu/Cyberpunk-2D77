"use strict";
// =============================================================================
// XP, the Vampire Survivors style level-up (pick 1 of 3 random perks: the
// code calls them skills) and the WEAPON UPGRADE screen.
//   - v3.3: fewer level-ups, each one a bigger deal. The XP needed grows
//     every level (config.js xpForLevel): a dozen or so level-ups in a
//     winning run instead of ~28. A card installed a whole module: +2
//     levels of a skill (a RARE one +3); v3.6: +1 (a RARE +2), so the perks
//     climb half as fast. Every 4th level is a MILESTONE: every card is
//     rare. Each level-up heals 20% of your max HP, and you land back in
//     the fight with a SURGE that shoves the crowd back and burns the bullets
//     around you. The Overseer and NULL drop a DATA CORE: one more level.
//   - v3.4: the IC's two WEAPONS (its primary and special) are not skills
//     any more. They level up only on the WEAPON UPGRADE screen, the
//     level-up's overlay in a different coat (same state, cards and
//     chooseUpgrade): after the Overseer and NULL go down (PRIMARY +2 /
//     SPECIAL +2 / BOTH +1) and from a WEAPON CRATE (+1 to one, pickups.js).
//     A maxed weapon is never offered: a SUPPLY CACHE takes its place. The
//     level-up cards, the loadout wall and the respec are skills only.
//   - Cards look like PC hardware (HARDWARE in database.js).
//   - Your two LOADOUT perks (picked before the drop) start a level up (v3.6:
//     two before), show up 3x as often and are more likely to be RARE. v3.6:
//     the pause menu's Restart opens the loadout too, to pick them again.
//   - 3 rerolls per run. Picking a card "installs" it: a short, juicy
//     animation while the game stays paused for half a second.
//   - RESPEC (pause menu): refund every skill point and spend them again.
//   - THE LEGEND, a hologram, comments on all of it (his lines: narrator.js).
// =============================================================================

const progress = { level: 1, xp: 0, pending: 0, rerolls: 3 };
const levelUpEl = document.getElementById("levelup");
const cardsEl = document.getElementById("cards");
const rerollBtn = document.getElementById("reroll-btn");
let currentChoices = []; // [{ id, u, rare, steps }] (a weapon card: weapon: true)
let levelUpShownAt = 0;
let pickLock = false;
const weaponOffers = []; // queued WEAPON UPGRADE screens: { source, at (game time) }
let weaponScreen = null; // the open screen's source ("overseer", "nullptr", "crate"); null on a level-up

const MAX_REROLLS = 3;
const PREFERRED_WEIGHT = 3;
// v3.6: the perks climbed too fast (a card was +2, a RARE +3, a loadout pick
// started at 2): a card installs one level now, a RARE two
const CARD_STEP = 1; // levels a card installs
const RARE_STEP = 2; // ...a RARE (overclocked) one
const LOADOUT_STEP = 1; // levels a loadout pick starts with
const MILESTONE_EVERY = 4; // levels 4, 8, 12...: every card is rare
const RARE_CHANCE = 0.12;
const RARE_CHANCE_PREFERRED = 0.35;
const REPAIR_HEAL = 40; // the Repair Kit (everything maxed), on top of the level-up heal
const HEAL_CARD = { id: "_heal", name: "Repair Kit", icon: 6, max: 99, desc: [`Heal ${REPAIR_HEAL} HP, on top of the level-up heal.`] };

// Every level-up heals a share of your max HP (config.js LEVEL_UP_HEAL)
const levelUpHeal = () => Math.round(stats.maxHp * LEVEL_UP_HEAL);
const isMilestone = (level = progress.level) => level > 1 && level % MILESTONE_EVERY === 0;

// The two kinds of upgrade: the skills (UPGRADES) and the IC weapons
// (WEAPONS: "zap", the primary, and "flame", the special)
const isSkill = (id) => UPGRADES.some((u) => u.id === id);
const isWeapon = (id) => id === "zap" || id === "flame";
const WEAPON = { zap: WEAPONS[0], flame: WEAPONS[1] };

function resetProgress() {
  progress.rareCache = false;
  progress.level = 1;
  progress.xp = 0;
  progress.pending = 0;
  progress.rerolls = MAX_REROLLS;
  progress.weaponUps = 0; // weapon levels gained this run (screens and crates)
  weaponOffers.length = 0;
  weaponScreen = null;
  pickLock = false;
}

function gainXp(amount) {
  progress.xp += amount;
  let need = xpForLevel(progress.level + progress.pending);
  while (progress.xp >= need) {
    progress.xp -= need;
    progress.pending++;
    need = xpForLevel(progress.level + progress.pending);
  }
}

// A boss's DATA CORE (the Overseer and NULL drop one): a big chip worth the
// rest of the current level, so beating a boss is always a level-up.
// v3.5.2: it flies straight to you (wherever the boss fell), and the boss's
// WEAPON UPGRADE waits for it (weaponUpgradeDue): its level-up comes first.
function dropDataCore(x, y) {
  const need = Math.max(1, Math.ceil(xpForLevel(progress.level + progress.pending) - progress.xp));
  const g = spawnGem(x, y, need);
  g.core = true;
  g.pulled = true;
  popup("DATA CORE", x, y - 50, "#ffd166", 26, 1.6);
}

// ------------------------------------------------------------- Loadout ------
const DEFAULT_LOADOUT = ["heart", "armor"]; // (v3.6: Orbit Shards was parked: PARKED_PERKS)

// The picks in `saved` that `keep` accepts. v3.4: a save from before holding
// a weapon or Shock Stomp (RETIRED_SKILLS) keeps its other pick and fills the
// gap from the default, so it still drops in with two
function loadoutFrom(saved, keep) {
  const picks = saved.filter((id, i, a) => keep(id) && a.indexOf(id) === i);
  if (saved.some((id) => RETIRED_SKILLS.includes(id))) DEFAULT_LOADOUT.forEach((id) => picks.length < 2 && !picks.includes(id) && picks.push(id));
  return picks.slice(0, 2);
}
// The saved picks that are skills the team can use (kits.js skillUseful: no
// Heat Sink for a team without a resource meter)
const validLoadout = () => loadoutFrom(Array.isArray(settings.loadout) ? settings.loadout : [], (id) => UPGRADES.some((u) => u.id === id && skillUseful(u)));
// An old save's weapons / stomp fall back now. (No team yet while the page
// loads, so this only asks for skills: skillUseful needs the game.)
settings.loadout = Array.isArray(settings.loadout) ? loadoutFrom(settings.loadout, isSkill) : DEFAULT_LOADOUT.slice();
const isPreferred = (id) => validLoadout().includes(id);

// Called at the start of a run (after resetPlayer): loadout perks start
// LOADOUT_STEP levels up
function applyLoadout() {
  validLoadout().forEach((id) => {
    const u = UPGRADES.find((x) => x.id === id);
    upg[id] = Math.min(upgradeInfo(u).max, lv(id) + LOADOUT_STEP);
  });
  forEachPlayer(() => {
    computeStats();
    player.hp = player.ghostHp = stats.maxHp;
  });
}

// ------------------------------------------------------------- Choices ------
// Levels a skill can still take, and what a card for it installs (a card
// for a skill one level short of its max installs just that one)
const roomLeft = (u) => upgradeInfo(u).max - lv(u.id);
const cardSteps = (u, rare) => Math.max(1, Math.min(roomLeft(u), rare ? RARE_STEP : CARD_STEP));

// Weighted draw without replacement: loadout skills are 3x as likely.
// NULL's RARE CACHE (progress.rareCache) and a MILESTONE level make every card
// rare: the cards come from the skills with room for a rare's 3 levels first,
// the rest (if there aren't three of those) are plain.
function rollChoices() {
  const allRare = progress.rareCache || isMilestone();
  const pool = UPGRADES.filter((u) => roomLeft(u) >= 1 && skillUseful(u)).map((u) => ({ u, w: isPreferred(u.id) ? PREFERRED_WEIGHT : 1 })); // (v3.4 skillUseful: no Heat Sink for a team without a resource, kits.js)
  const picks = [];
  const draw = (from) => {
    let r = Math.random() * from.reduce((a, p) => a + p.w, 0);
    let k = 0;
    while (k < from.length - 1 && r >= from[k].w) r -= from[k++].w;
    const p = from[k];
    pool.splice(pool.indexOf(p), 1);
    return p.u;
  };
  while (picks.length < 3 && pool.length) {
    const rareable = allRare ? pool.filter((p) => roomLeft(p.u) >= RARE_STEP) : [];
    const u = draw(rareable.length ? rareable : pool);
    const rare = roomLeft(u) >= RARE_STEP && (allRare || Math.random() < (isPreferred(u.id) ? RARE_CHANCE_PREFERRED : RARE_CHANCE));
    picks.push({ id: u.id, u, rare, steps: cardSteps(u, rare) });
  }
  // Everything maxed out: offer a heal instead
  if (!picks.length) picks.push({ id: "_heal", u: HEAL_CARD, rare: false, steps: 0 });
  return picks;
}

// Whose primary and special the cards describe: in a run, the bound player's
// IC; on the menus (the pre-drop loadout, its spec sheet, THE LEGEND's lines
// there) the IC picked for the next run. (Off a run, player.char is still the
// LAST run's IC: going by it put Paine's Cyber Bow on Tetsu's loadout wall.)
function skillIC() {
  const id = inRun() ? player.char : settings.character;
  return CHARACTER_ORDER.includes(id) ? id : CHARACTER_ORDER[0];
}

// The team's ICs, each once: in a run every player's; on the menus player 1's
// pick and the IC of player 2's seat (a second pad that joined there)
function teamICs() {
  const ids = [];
  if (inRun()) forEachPlayer(() => ids.push(player.char));
  else ids.push(settings.character, coop.seat && coop.seat.char);
  const known = ids.filter((id) => CHARACTERS[id]);
  return known.length ? [...new Set(known)] : [skillIC()];
}

// The primary/special upgrades take their name, icon, text and guide from the
// IC (skillIC() unless one is named); everything else is shared.
function upgradeInfo(u, ic = skillIC()) {
  const ch = CHARACTERS[ic] || CHARACTERS[CHARACTER_ORDER[0]];
  const own = u.id === "zap" ? ch.primary : u.id === "flame" ? ch.special : null;
  const info = own ? { name: own.name, desc: own.desc, max: own.max, icon: own.icon } : { name: u.name, desc: u.desc, max: u.max, icon: { sheet: "icons", cell: u.icon } };
  info.guide = own ? own.guide : SKILL_GUIDE[u.id];
  return info;
}

// The primary / special upgrade the whole team (co-op: "Cyber Bow + Monoblade")
const ownSkill = (u) => u.id === "zap" || u.id === "flame";
const skillName = (u) => (ownSkill(u) ? teamICs().map((ic) => upgradeInfo(u, ic).name).join(" + ") : upgradeInfo(u).name);

// "{resource}" in skill text: heat / focus / RAM (an acronym stays upper case)
const resourceWord = (ic = skillIC()) => {
  const name = (CHARACTERS[ic] || CH()).resource.name;
  return name.length > 3 ? name.toLowerCase() : name;
};
const resourceText = (s, ic = skillIC()) => String(s).replace("{resource}", resourceWord(ic));
const descAt = (u, level, ic = skillIC()) => {
  const desc = upgradeInfo(u, ic).desc;
  return resourceText(desc[clamp(level - 1, 0, desc.length - 1)], ic);
};

function describe(u, steps = 1, ic = skillIC()) {
  const lines = [];
  for (let k = 1; k <= steps; k++) lines.push(descAt(u, lv(u.id) + k, ic));
  const unique = [...new Set(lines)];
  // A one-line passive reads the same every level: a rare card says what
  // its two levels add up to ("Take 16% less damage.")
  if (unique.length === 1 && steps > 1) {
    const total = unique[0].replace(/\d+/g, (n) => String(Number(n) * steps));
    return total !== unique[0] ? total : `${unique[0]} (x${steps})`;
  }
  return unique.join(" + ");
}

// ------------------------------------------------------ Skill guidance ------
// role + four short lines (SKILL_GUIDE, or the IC's own primary/special
// guide). A missing or partial guide just shows fewer lines.
const ROLES = ["OFFENSE", "DEFENSE", "MOBILITY", "UTILITY"];
const GUIDE_ROWS = [
  ["what", "DOES"],
  ["edge", "EDGE"],
  ["mechanic", "HOW"],
  ["note", "NOTE"],
];

function skillRole(u) {
  const g = upgradeInfo(u).guide;
  const role = g && typeof g.role === "string" ? g.role.trim().toUpperCase() : "";
  if (ROLES.includes(role)) return role;
  return u.id === "_heal" || u.id === "_cache" ? "DEFENSE" : u.attack || isWeapon(u.id) || u.id === "_both" ? "OFFENSE" : "UTILITY";
}

// [[label, text, key], ...] for the guide lines this skill has
function skillGuideRows(u) {
  const g = upgradeInfo(u).guide;
  if (!g || typeof g !== "object") return [];
  return GUIDE_ROWS.filter(([k]) => typeof g[k] === "string" && g[k].trim()).map(([k, label]) => [label, resourceText(g[k].trim()), k]);
}

function fillGuide(el, rows) {
  el.textContent = "";
  rows.forEach(([label, text, key]) => {
    const row = document.createElement("span");
    row.className = `guide-row g-${key}`;
    row.title = text;
    const b = document.createElement("b");
    b.textContent = label;
    const t = document.createElement("span");
    t.textContent = text;
    row.append(b, t);
    el.append(row);
  });
}

// CSS for showing one cell of a horizontal icon strip
const SHEET_CELLS = { icons: 12, secrets: 8, fx: 8, fx2: 8, pickups: 8, hardware: 8, cards: 21 };
function iconStyle(icon) {
  const n = SHEET_CELLS[icon.sheet] || 12;
  return `background-image:url(img/${icon.sheet}.png);background-size:${n * 100}% 100%;background-position:${(icon.cell * 100) / (n - 1)}% 0`;
}

// The hardware a skill's card is printed on: its HARDWARE board and part
// number, plus its art (CARD_ART). The primary and special have their own
// art per IC, and for some ICs their own part and board too.
// (char defaults to skillIC(): the selected IC on the menus, the bound
// player's in a run, so the art always matches the skill it names)
function cardHardware(u, char = skillIC()) {
  const hw = HARDWARE[u.id] || HARDWARE._heal;
  const entry = CARD_ART[u.id] || CARD_ART._heal;
  return { ...hw, ...(Number.isInteger(entry.art) ? entry : entry[char] || entry.paine) };
}

// The poster image: the skill's own picture from img/cards.png, or (if that
// sheet failed to load) its old hardware picture from img/hardware.png
const cardSheetOk = () => !!IMG.cards && !(IMG.cards.complete && !IMG.cards.naturalWidth);
function cardArt(hw) {
  const ok = cardSheetOk() && Number.isInteger(hw.art);
  const art = document.createElement("span");
  art.className = ok ? "hw-art" : "hw-art is-fallback";
  art.dataset.art = ok ? `cards:${hw.art}` : `hardware:${hw.cell}`;
  art.style.cssText = iconStyle(ok ? { sheet: "cards", cell: hw.art } : { sheet: "hardware", cell: hw.cell });
  return art;
}

// Co-op: a primary / special card upgrades each player's own IC, so it
// shows each IC's art (side by side when the ICs differ)
function cardChars(u) {
  // a shared skill looks the same for everyone; a primary/special shows every
  // player's own (teamICs: the team in a run, the picks on the menus)
  return u.id === "zap" || u.id === "flame" ? teamICs() : [skillIC()];
}

// One upgrade drawn as a 3:4 movie poster printed on a piece of hardware
// (used by level-up and loadout): role tag, part number, the skill's art as
// the poster image, the headline, the level line, the description and the
// guidance lines ("billing block").
function hardwareCard(u, { rare, key, tag } = {}) {
  const hw = cardHardware(u);
  const info = upgradeInfo(u);
  const role = skillRole(u);
  const card = document.createElement("button");
  card.type = "button";
  card.className = `card hw hw-${hw.kind} role-${role.toLowerCase()}`;
  card.dataset.id = u.id;
  card.dataset.role = role;
  card.innerHTML = `
    <span class="poster">
      <span class="poster-top">${key ? `<kbd class="card-key">${key}</kbd>` : ""}<span class="role-tag"></span></span>
      <span class="hw-part"></span>
      <span class="poster-art">
        <span class="card-icon" style="${iconStyle(info.icon)}"></span>
      </span>
      <span class="card-name"></span>
      <span class="card-level"></span>
      <span class="card-desc"></span>
      <span class="card-guide"></span>
      <span class="hw-tag"></span>
    </span>
    <span class="hw-led"></span>
    <span class="hw-pins"></span>`;
  card.querySelector(".role-tag").textContent = role;
  card.querySelector(".hw-part").textContent = hw.part;
  const poster = card.querySelector(".poster-art");
  const chars = cardChars(u);
  poster.prepend(...chars.map((ch) => cardArt(cardHardware(u, ch))));
  poster.classList.toggle("is-duo", chars.length > 1);
  poster.classList.toggle("is-fallback", !!poster.querySelector(".hw-art.is-fallback"));
  card.querySelector(".card-name").textContent = info.name;
  const rows = skillGuideRows(u);
  if (rows.length) fillGuide(card.querySelector(".card-guide"), rows);
  else card.querySelector(".card-guide").remove();
  if (rare) card.classList.add("rare");
  const tagEl = card.querySelector(".hw-tag");
  tagEl.textContent = tag || "\u00a0"; // an empty tag still keeps its space
  tagEl.classList.toggle("is-empty", !tag);
  return card;
}

// ------------------------------------------------------------ Level up ------
function openLevelUp() {
  progress.pending--;
  progress.level++;
  weaponScreen = null;
  levelUpEl.classList.remove("weapon-up");
  currentChoices = rollChoices();
  rerollStuck = false;
  cardsEl.classList.remove("rerolled");
  rerollBtn.classList.remove("spin", "denied");
  renderCards();
  // a milestone says so (every card is rare)
  const milestone = isMilestone();
  document.getElementById("levelup-title").textContent = milestone ? `LEVEL ${progress.level} // MILESTONE` : `LEVEL ${progress.level}!`;
  const sub = currentChoices[0].id === "_heal" ? "Everything is maxed out: patch yourself up" : milestone ? `Every card is overclocked: +${RARE_STEP} levels` : `Install one perk: +${CARD_STEP} level${CARD_STEP > 1 ? "s" : ""}`;
  document.getElementById("levelup-sub").textContent = sub;
  levelUpEl.classList.toggle("milestone", milestone);
  levelUpEl.hidden = false;
  levelUpEl.classList.remove("installing");
  pickLock = false;
  levelUpShownAt = performance.now();
  // (v3.6: the synth's level-up jingle: the old pitched-up hit samples on
  // this screen and its picks sounded like enemies taking damage)
  if (typeof synth !== "undefined") synth.play("levelUp");
  clearInput();
  setState("levelup");
  narrator.levelUpOpen(currentChoices); // THE LEGEND reacts to the offer (narrator.js)
  if (!touchMode) narrator.quietly(() => cardsEl.firstElementChild.focus({ preventScroll: true }));
}

function renderCards() {
  cardsEl.textContent = "";
  currentChoices.forEach((c, i) => {
    const card = c.weapon ? weaponCard(c, i + 1) : skillCard(c, i + 1);
    card.style.setProperty("--d", `${i * 70}ms`);
    card.addEventListener("click", () => chooseUpgrade(i));
    // THE LEGEND explains the card you point at (a long press on touch: narrator.js)
    card.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && narrator.levelUpFocus(i, "hover"));
    card.addEventListener("focus", () => narrator.levelUpFocus(i, "focus"));
    cardsEl.appendChild(card);
  });
  updateRerollBtn();
}

// A level-up card: a skill (or the Repair Kit)
function skillCard(c, key) {
  const owned = lv(c.id);
  const steps = c.steps || cardSteps(c.u, c.rare);
  const maxed = c.id !== "_heal" && owned + steps >= upgradeInfo(c.u).max;
  const tag = c.rare ? `RARE // +${steps} LEVELS` : isPreferred(c.id) ? "LOADOUT PICK" : null;
  const card = hardwareCard(c.u, { rare: c.rare, key, tag });
  card.querySelector(".card-level").textContent = c.id === "_heal" ? "" : `${owned ? `LV ${owned} > ` : "NEW! LV "}${owned + steps}${maxed ? " MAX" : ""}`;
  card.querySelector(".card-desc").textContent = c.id === "_heal" ? HEAL_CARD.desc[0] : describe(c.u, steps);
  if (!owned && c.id !== "_heal") card.classList.add("is-new");
  return card;
}

// The reroll button: "3 LEFT" (greyed "NO REROLLS LEFT" at 0), the R key
// and, with a controller, its button. (None on the weapon screen.)
const rerollCount = document.getElementById("reroll-count");
const rerollPad = document.getElementById("reroll-pad");
// (v3.5.2: "NO OTHER CARDS" when no different offer can come up: rerollChoices)
let rerollStuck = false;
function updateRerollBtn() {
  rerollBtn.hidden = !!weaponScreen;
  const left = progress.rerolls;
  rerollBtn.disabled = left <= 0 || rerollStuck;
  rerollCount.textContent = left <= 0 ? "NO REROLLS LEFT" : rerollStuck ? "NO OTHER CARDS" : `${left} LEFT`;
  rerollBtn.setAttribute("aria-label", left <= 0 ? "No rerolls left" : rerollStuck ? "No other cards to reroll to" : `Reroll the cards: ${left} left`);
  const pad = typeof padPrompt === "function" && padPrompt("Y");
  rerollPad.hidden = !pad;
  rerollPad.textContent = pad ? String(pad) : "";
}

// Restart a one-shot CSS animation
function replayClass(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

// v3.5.2 A set of cards, order aside: the same skills at the same rarity
const offerKey = (list) =>
  list
    .map((c) => c.id + (c.rare ? "*" : ""))
    .sort()
    .join();
// A new offer that isn't the one on screen, or null when none can come up
// (a milestone with only three skills left that can take it, everything
// maxed): then a reroll isn't spent on the same three cards
function rollDifferent(old) {
  const key = offerKey(old);
  for (let k = 0; k < 24; k++) {
    const next = rollChoices();
    if (offerKey(next) !== key) return next;
  }
  return null;
}

function rerollChoices() {
  if (game.state !== "levelup" || pickLock || weaponScreen) return;
  const next = progress.rerolls > 0 ? rollDifferent(currentChoices) : null;
  if (!next) {
    replayClass(rerollBtn, "denied");
    if (progress.rerolls <= 0) narrator.reroll(true);
    else {
      rerollStuck = true; // nothing else to offer: the button says so, the reroll stays
      updateRerollBtn();
    }
    return;
  }
  progress.rerolls--;
  currentChoices = next;
  renderCards();
  replayClass(cardsEl, "rerolled"); // the new cards flip in
  replayClass(rerollBtn, "spin"); // and the die spins
  if (typeof synth !== "undefined") synth.play("reroll");
  vibrate(15);
  narrator.reroll(false);
  // Keep focus on the button if that's what was used (Enter again rerolls again)
  if (!touchMode && (document.activeElement !== rerollBtn || rerollBtn.disabled)) narrator.quietly(() => cardsEl.firstElementChild.focus({ preventScroll: true }));
}
rerollBtn.addEventListener("click", rerollChoices);

// The upgrades are the team's: in co-op every player gets the new stats and the heal
function applyChoice(c) {
  if (c.weapon) return applyWeaponChoice(c); // (a weapon screen: it leaves NULL's RARE CACHE for the next level-up)
  if (!isMilestone()) progress.rareCache = false; // spent (a milestone was all rare anyway: it keeps)
  const steps = c.id === "_heal" ? 0 : c.steps || cardSteps(c.u, c.rare);
  if (c.id !== "_heal") upg[c.id] = Math.min(upgradeInfo(c.u).max, lv(c.id) + steps);
  forEachPlayer(() => {
    computeStats();
    if (coop.active.out) return; // (waiting for a life: nothing to heal)
    const before = player.hp;
    if (c.id === "_heal") player.hp = Math.min(stats.maxHp, player.hp + REPAIR_HEAL);
    else if (c.id === "heart") player.hp = Math.min(stats.maxHp, player.hp + 20 * steps);
    player.hp = Math.min(stats.maxHp, player.hp + levelUpHeal());
    player.levelHeal = Math.round(player.hp - before); // (shown when the game resumes)
  });
}

// v3.5.2: a pick (key, button, click or tap) counts once the cards are all
// in (their entrance takes ~0.5 s): a jump or a shot still being mashed as
// the screen opens no longer installs whatever card has the focus
const PICK_GUARD_MS = 500;

// Pick a card. The upgrade applies at once; the "install" animation then
// holds the game paused for half a second. `instant` skips the animation
// (bots and tests).
function chooseUpgrade(i, instant) {
  if (game.state !== "levelup" || pickLock) return;
  // Ignore presses that were meant for the game a split-second earlier
  if (!instant && performance.now() - levelUpShownAt < PICK_GUARD_MS) return;
  const c = currentChoices[i];
  if (!c) return;
  applyChoice(c);
  narrator.levelUpPick(c);
  if (instant) {
    finishLevelUp(c);
    return;
  }
  pickLock = true;
  const cards = [...cardsEl.children];
  cards.forEach((el, k) => el.classList.add(k === i ? "picked" : "dismissed"));
  const chosen = cards[i];
  for (let k = 0; k < 14; k++) {
    const spark = document.createElement("span");
    spark.className = "spark";
    spark.style.setProperty("--a", `${(k / 14) * 360 + Math.random() * 20}deg`);
    spark.style.setProperty("--r", `${120 + Math.random() * 110}px`);
    chosen.appendChild(spark);
  }
  const stamp = document.createElement("span");
  stamp.className = "hw-installed";
  stamp.textContent = c.rare ? "OVERCLOCKED!" : c.weapon ? (c.id === "_cache" ? "CLAIMED" : "UPGRADED") : "INSTALLED";
  chosen.appendChild(stamp);
  levelUpEl.classList.add("installing");
  if (typeof synth !== "undefined") synth.play(c.weapon ? "weaponInstall" : "install", { rate: c.rare ? 1.12 : 1 }); // (v3.6: no hit samples, see openLevelUp)
  vibrate(c.rare ? [20, 30, 40] : 25);
  setTimeout(() => {
    pickLock = false;
    levelUpEl.classList.remove("installing");
    finishLevelUp(c);
  }, 520);
}

function finishLevelUp(c) {
  if (game.state !== "levelup") return;
  const big = !c.weapon && (c.rare || isMilestone());
  // (co-op: every player surges, and each sees their own skill's name)
  forEachPlayer(() => inWorld(coop.active) && levelUpSurge(c, big));
  camera.shake = Math.max(camera.shake, big ? 12 : 7);
  if (big && isMilestone()) game.banner = { text: `MILESTONE // LEVEL ${progress.level}`, time: 1.8, color: "#ff2fd6" };
  if (typeof synth !== "undefined") synth.play("levelSurge", { volume: big ? 1 : 0.8 });
  if (Math.random() < 0.5) say("levelUp");
  levelUpEl.hidden = true;
  levelUpEl.classList.remove("weapon-up");
  weaponScreen = null;
  setState("playing");
}

// Back into the fight with a bang: a ring of light shoves the crowd back and
// burns the bullets around you, and you can't be hurt for a moment (a
// level-up shouldn't be what gets you killed). Bosses don't budge.
const SURGE = { radius: 300, bigRadius: 380, shove: 820, invuln: 1 };
function levelUpSurge(c, big) {
  const p = player;
  const pc = centerOf(p);
  const r = big ? SURGE.bigRadius : SURGE.radius;
  const color = big ? "#ff2fd6" : "#ffe14d";
  for (const e of enemies) {
    if (e.dead || e.boss || e.decoy || e.hijackT > 0) continue;
    const ec = centerOf(e);
    if (Math.hypot(ec.x - pc.x, ec.y - pc.y) > r + Math.min(e.w, e.h) * 0.4) continue;
    // a shove, not a hit (no damage: it doesn't pop a Hotfix shield or a
    // Monolith plate); knocked off a ledge, they still take the fall
    const resist = e.def.kbResist !== undefined ? e.def.kbResist : e.def.shielded ? 0.4 : 1;
    e.kbX += (Math.sign(ec.x - pc.x) || 1) * SURGE.shove * resist;
    e.kbY -= 300 * resist;
    e.knockT = 1.5;
  }
  for (let j = enemyShots.length - 1; j >= 0; j--) {
    const s = enemyShots[j];
    if (s.kind === "meteor" || Math.hypot(s.x - pc.x, s.y - pc.y) > r) continue;
    burst(s.x, s.y, 4, color, 160);
    enemyShots.splice(j, 1);
  }
  p.invuln = Math.max(p.invuln, SURGE.invuln);
  burst(pc.x, pc.y, big ? 40 : 26, color, 520);
  ring(pc.x, pc.y, r, color);
  ring(pc.x, pc.y, r * 0.55, "#ffffff");
  popup(upgradeInfo(c.u).name.toUpperCase() + (c.steps ? ` +${c.steps}` : ""), pc.x, p.y - 40, color, 26, 1.3);
  if (p.levelHeal > 0) popup(`+${p.levelHeal} HP`, pc.x, p.y - 4, "#ff2f6d", 22, 1.1);
  p.levelHeal = 0;
}

// ------------------------------------------------------ Weapon upgrades -----
// The only way a weapon levels up. The screen opens a moment after the
// Overseer or NULL goes down (overseer.js, null.js), or as soon as someone
// picks up a WEAPON CRATE (pickups.js). The weapons are the team's (upg.zap,
// upg.flame), like everything else: in co-op a card upgrades each player's own.
const BOTH_CARD = { id: "_both", name: "Both Weapons", icon: 0, max: 99, desc: [] };
const CACHE_CARD = { id: "_cache", name: "Supply Cache", icon: 6, max: 99, desc: [`Heal ${Math.round(WEAPON_UP.cacheHeal * 100)}% and grab a burst of XP: half a level.`] };

// How far a weapon goes for the team (co-op: the higher of the two ICs' max)
const weaponMax = (id) => Math.max(...teamICs().map((ic) => upgradeInfo(WEAPON[id], ic).max));
const weaponRoom = (id) => Math.max(0, weaponMax(id) - lv(id));

function queueWeaponUpgrade(source, delay = 0) {
  weaponOffers.push({ source, at: game.time + delay });
}
// (update() in main.js opens it, after any level-up that's waiting, and
// v3.5.2 once a boss's DATA CORE in flight has reached you: dropDataCore)
const weaponUpgradeDue = () => weaponOffers.length > 0 && game.time >= weaponOffers[0].at && !gems.some((g) => g.core);

// A boss: PRIMARY +2 / SPECIAL +2 / BOTH +1; a crate: PRIMARY +1 / SPECIAL +1.
// A maxed weapon isn't offered: the SUPPLY CACHE takes its place (with both
// maxed there's no choice to make: the cache is handed out straight away).
function weaponChoices(source) {
  const step = source === "crate" ? WEAPON_UP.crate : WEAPON_UP.boss;
  const open = ["zap", "flame"].filter((id) => weaponRoom(id) > 0);
  const out = open.map((id) => ({ id, u: WEAPON[id], weapon: true, rare: false, steps: Math.min(step, weaponRoom(id)) }));
  if (source !== "crate" && open.length === 2) out.push({ id: "_both", u: BOTH_CARD, weapon: true, rare: false, steps: WEAPON_UP.both });
  if (open.length === 1) out.push({ id: "_cache", u: CACHE_CARD, weapon: true, rare: false, steps: 0 });
  return out;
}

const WEAPON_SUB = {
  overseer: "Overseer down: its armory is open",
  nullptr: "NULL freed: its private stash is yours",
  crate: "Weapon crate cracked open",
};

function openWeaponUpgrade() {
  const offer = weaponOffers.shift();
  const choices = weaponChoices(offer.source);
  if (!choices.length) {
    supplyCache(true); // both weapons maxed
    return;
  }
  weaponScreen = offer.source;
  currentChoices = choices;
  cardsEl.classList.remove("rerolled");
  levelUpEl.classList.remove("milestone");
  levelUpEl.classList.add("weapon-up");
  renderCards();
  const step = offer.source === "crate" ? WEAPON_UP.crate : WEAPON_UP.boss;
  const how = offer.source === "crate" ? `+${step} to one weapon` : `+${step} to one weapon, or +${WEAPON_UP.both} to both`;
  document.getElementById("levelup-title").textContent = "WEAPON UPGRADE";
  const maxed = choices.some((c) => c.id === "_cache") ? " A maxed weapon swaps for a supply cache." : "";
  document.getElementById("levelup-sub").textContent = `${WEAPON_SUB[offer.source] || "Weapon upgrade"}. ${how[0].toUpperCase() + how.slice(1)}.${maxed}`;
  levelUpEl.hidden = false;
  levelUpEl.classList.remove("installing");
  pickLock = false;
  levelUpShownAt = performance.now();
  if (typeof synth !== "undefined") synth.play("weaponScreen");
  clearInput();
  setState("levelup");
  narrator.weaponOpen(offer.source, currentChoices); // THE LEGEND reacts (narrator.js)
  if (!touchMode) narrator.quietly(() => cardsEl.firstElementChild.focus({ preventScroll: true }));
}

function applyWeaponChoice(c) {
  if (c.id === "_cache") return supplyCache(false);
  (c.id === "_both" ? ["zap", "flame"] : [c.id]).forEach((id) => {
    const to = Math.min(weaponMax(id), lv(id) + c.steps);
    progress.weaponUps += to - lv(id);
    upg[id] = to;
  });
  forEachPlayer(() => computeStats());
}

// The SUPPLY CACHE: every player heals 40% of their max HP, and the team
// gets an XP chip's worth of half the current level. `alone`: handed out
// without a screen (both weapons maxed), so it says so out loud.
function supplyCache(alone) {
  forEachPlayer(() => {
    if (coop.active.out) return;
    const heal = Math.round(stats.maxHp * WEAPON_UP.cacheHeal);
    player.hp = Math.min(stats.maxHp, player.hp + heal);
    if (alone) popup(`+${heal} HP`, player.x + player.w / 2, player.y - 4, "#ff2f6d", 22, 1.1);
  });
  gainXp(Math.max(1, Math.round(xpForLevel(progress.level + progress.pending) * WEAPON_UP.cacheXp)));
  if (alone) {
    const pc = centerOf(player);
    popup("WEAPONS MAXED // SUPPLY CACHE", pc.x, player.y - 40, "#ffd166", 24, 1.6);
    burst(pc.x, pc.y, 24, "#ffd166", 420);
    if (typeof synth !== "undefined") synth.play("weaponInstall");
  }
}

// What a weapon card says for one IC: the next levels (both: one line per
// weapon, each named unless the card is already busy naming two ICs)
function weaponText(c, ic, named = true) {
  if (c.id !== "_both") return describe(c.u, c.steps, ic);
  return ["zap", "flame"].map((id) => `${named ? upgradeInfo(WEAPON[id], ic).name + ": " : ""}${describe(WEAPON[id], c.steps, ic)}`).join(" ");
}

// A weapon screen card: the weapon's own art and name for the IC (co-op:
// each player's own, side by side), its levels and what they do
function weaponCard(c, key) {
  const ids = c.id === "_both" ? ["zap", "flame"] : isWeapon(c.id) ? [c.id] : [];
  const slot = (id) => WEAPON[id].slot;
  const tag = c.id === "_cache" ? "HEAL + XP" : c.id === "_both" ? `BOTH WEAPONS +${c.steps}` : `${slot(c.id)} WEAPON +${c.steps}`;
  const card = hardwareCard(ids.length ? WEAPON[ids[0]] : HEAL_CARD, { key, tag });
  card.dataset.id = c.id;
  card.classList.add("is-weapon");
  const team = teamICs();
  const name = card.querySelector(".card-name");
  const desc = card.querySelector(".card-desc");
  if (!ids.length) {
    // the supply cache
    name.textContent = CACHE_CARD.name;
    card.querySelector(".hw-part").textContent = "SUPPLY CACHE // FIELD RATIONS";
    card.querySelector(".card-level").textContent = "WEAPON MAXED";
    desc.textContent = CACHE_CARD.desc[0];
    return card;
  }
  card.querySelector(".card-level").textContent = ids
    .map((id) => {
      const to = Math.min(weaponMax(id), lv(id) + c.steps);
      return `LV ${lv(id)} > ${to}${to >= weaponMax(id) ? " MAX" : ""}`;
    })
    .join(" · ");
  if (c.id === "_both") {
    // both weapons' art (co-op: each IC's two)
    const poster = card.querySelector(".poster-art");
    poster.querySelectorAll(".hw-art").forEach((a) => a.remove());
    const arts = team.flatMap((ic) => ids.map((id) => cardArt(cardHardware(WEAPON[id], ic))));
    poster.prepend(...arts);
    poster.classList.toggle("is-duo", arts.length === 2);
    poster.classList.toggle("is-quad", arts.length > 2);
    poster.classList.toggle("is-fallback", !!poster.querySelector(".hw-art.is-fallback"));
    card.querySelector(".hw-part").textContent = "DUAL INSTALL // WEAPON KIT";
    const guide = card.querySelector(".card-guide");
    if (guide) guide.remove(); // (the guide lines are the primary's: not this card's)
    name.textContent = team.length > 1 ? BOTH_CARD.name : ids.map((id) => upgradeInfo(WEAPON[id]).name).join(" + ");
  } else name.textContent = skillName(c.u); // (co-op: "Cyber Bow + Twin Monoblades")
  if (team.length > 1) {
    // co-op with two ICs: what it does for each (the guide lines would be one IC's only)
    const guide = card.querySelector(".card-guide");
    if (guide) guide.remove();
    desc.textContent = team.map((ic) => `${CHARACTERS[ic].name}: ${weaponText(c, ic, false)}`).join(" ");
  } else desc.textContent = weaponText(c, team[0]);
  return card;
}

// Keyboard: 1 / 2 / 3, arrow keys + Enter, R to reroll
function handleLevelUpKey(e) {
  if (pickLock) return;
  const n = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 }[e.code];
  if (n !== undefined) {
    e.preventDefault();
    chooseUpgrade(n);
    return;
  }
  if (e.code === "KeyR") {
    e.preventDefault();
    if (!e.repeat) rerollChoices();
    return;
  }
  const cards = [...cardsEl.children];
  const idx = cards.indexOf(document.activeElement);
  // (v3.5.2: a key held from the run, repeating, doesn't spin the focus round)
  if (["ArrowRight", "ArrowDown", "KeyD", "KeyS"].includes(e.code)) {
    e.preventDefault();
    if (!e.repeat) cards[(idx + 1) % cards.length].focus();
  } else if (["ArrowLeft", "ArrowUp", "KeyA", "KeyW"].includes(e.code)) {
    e.preventDefault();
    if (!e.repeat) cards[(idx - 1 + cards.length) % cards.length].focus();
  } else if (e.code === "Enter" || e.code === "Space") {
    // v3.6.1: with another control focused (a HUD button behind the cards),
    // that control does its own thing: Enter there used to install card 1
    const el = document.activeElement;
    if (idx < 0 && el && el !== document.body && el !== rerollBtn && el.matches("button, input, select, textarea, summary, a[href]")) return;
    e.preventDefault();
    if (e.repeat) return; // (v3.6.1: a held key spent every reroll)
    if (el === rerollBtn) rerollChoices();
    else chooseUpgrade(Math.max(0, idx));
  }
}

// ---------------------------------------------------------- THE LEGEND ------
// A hologram that types out his lines, talking while he types: his lines,
// moods and voice hooks live in narrator.js (narrator.say)
const levelUpLegend = document.getElementById("legend-levelup");
const loadoutLegend = document.getElementById("legend-loadout");

// ------------------------------------------------------- Pre-drop loadout ---
const loadoutEl = document.getElementById("loadout");
const loadoutGrid = document.getElementById("loadout-grid");
const loadoutCount = document.getElementById("loadout-count");
const dropBtn = document.getElementById("drop-btn");
let loadoutICs = ""; // the IC(s) whose primary / special the wall shows

// v3.5.2: straight after a game over, Drop In waits a moment too (the jump
// mashed through a death, then through Try Again, doesn't start the next run)
let loadoutGuardUntil = 0;
let loadoutOpener = null; // (v3.6.1: the focus goes back here on close)
function openLoadout() {
  loadoutGuardUntil = game.state === "over" ? performance.now() + 400 : 0;
  settings.loadout = validLoadout();
  renderLoadout();
  loadoutOpener = document.activeElement;
  loadoutEl.hidden = false;
  overlay.hidden = true;
  narrator.loadoutOpen();
  if (!touchMode) dropBtn.focus({ preventScroll: true });
}

function closeLoadout() {
  loadoutEl.hidden = true;
  overlay.hidden = false;
  focusBack(loadoutOpener); // (v3.6.1: Start or Restart, whichever opened it)
}

// A loadout pick starts LOADOUT_STEP levels above the base
const startLevel = (u) => Math.min(upgradeInfo(u).max, baseLevel(u.id) + LOADOUT_STEP);
// What a skill is on its card: an ATTACK (it hits things on its own) or a
// PASSIVE stat boost ("weapon" only ever means an IC weapon)
const skillKind = (u) => (u.attack ? "ATTACK" : "PASSIVE");

function renderLoadout() {
  const chosen = validLoadout();
  loadoutGrid.textContent = "";
  loadoutGrid.dataset.ic = skillIC(); // whose primary / special the wall shows
  loadoutICs = teamICs().join("+");
  UPGRADES.filter(skillUseful).forEach((u) => {
    const card = hardwareCard(u, { tag: chosen.includes(u.id) ? `SLOT ${chosen.indexOf(u.id) + 1}` : "+ ADD" });
    card.setAttribute("aria-pressed", String(chosen.includes(u.id)));
    const level = card.querySelector(".card-level");
    level.innerHTML = `<span class="lv-kind">${skillKind(u)} · </span>`;
    level.append(`LV ${startLevel(u)}`);
    // what it does (the spec sheet adds the loadout level)
    card.querySelector(".card-desc").textContent = descAt(u, 1);
    card.addEventListener("click", () => toggleLoadout(u.id));
    card.addEventListener("pointerenter", (e) => {
      if (e.pointerType !== "mouse") return;
      showLoadoutSpec(u.id);
      narrator.loadoutFocus(u.id, "hover");
    });
    card.addEventListener("focus", () => {
      showLoadoutSpec(u.id);
      narrator.loadoutFocus(u.id, "focus");
    });
    loadoutGrid.append(card);
  });
  loadoutCount.textContent = `${chosen.length}/2`;
  dropBtn.disabled = chosen.length < 2;
  showLoadoutSpec(loadoutSpecId || chosen[0] || UPGRADES[0].id);
}

// The spec sheet: the full guidance for the card you point at, tap or focus
// (on phones the cards are too small to carry it themselves)
const loadoutSpec = document.getElementById("loadout-spec");
let loadoutSpecId = null;
function showLoadoutSpec(id) {
  const u = UPGRADES.find((x) => x.id === id) || UPGRADES[0];
  loadoutSpecId = u.id;
  const info = upgradeInfo(u);
  const role = skillRole(u);
  const hw = cardHardware(u);
  const slot = validLoadout().indexOf(u.id);
  loadoutSpec.className = `loadout-spec hw-${hw.kind} role-${role.toLowerCase()}`;
  loadoutSpec.dataset.id = u.id;
  loadoutSpec.innerHTML = `<span class="spec-head"><span class="role-tag"></span><b class="spec-name"></b></span><span class="spec-sub"></span><span class="spec-desc"></span><span class="spec-rows"></span><span class="spec-slot"></span>`;
  loadoutSpec.querySelector(".role-tag").textContent = role;
  loadoutSpec.querySelector(".spec-name").textContent = skillName(u).toUpperCase();
  loadoutSpec.querySelector(".spec-sub").textContent = `${hw.part} · ${skillKind(u)} · STARTS AT LV ${startLevel(u)} OF ${info.max}`;
  const start = startLevel(u);
  loadoutSpec.querySelector(".spec-desc").textContent = descAt(u, 1) + (start > 1 ? ` LV ${start}: ${descAt(u, start)}` : "");
  fillGuide(loadoutSpec.querySelector(".spec-rows"), skillGuideRows(u));
  const pad = padPrompt("A");
  loadoutSpec.querySelector(".spec-slot").textContent = slot >= 0 ? `IN SLOT ${slot + 1}` : pad ? `${pad} TO ADD` : touchMode ? "TAP TO ADD" : "CLICK TO ADD";
}

// The IC picked for the next run changed (the select, player 2's seat): a
// loadout wall that's open shows the new IC's own primary and special
function refreshLoadout() {
  if (!loadoutEl.hidden && teamICs().join("+") !== loadoutICs) renderLoadout();
}

function toggleLoadout(id) {
  let l = validLoadout();
  let kind = "add";
  if (l.includes(id)) {
    l = l.filter((x) => x !== id);
    kind = "remove";
  } else {
    l.push(id);
    if (l.length > 2) {
      l.shift(); // replace the oldest pick
      kind = "swap";
    }
  }
  loadoutSpecId = id;
  settings.loadout = l;
  applySettings();
  const focusedIdx = [...loadoutGrid.children].indexOf(document.activeElement);
  renderLoadout();
  if (focusedIdx >= 0) narrator.quietly(() => loadoutGrid.children[focusedIdx].focus({ preventScroll: true }));
  if (typeof synth !== "undefined") synth.play(kind === "remove" ? "uiBack" : "uiSelect"); // (v3.6: not a hit sample)
  narrator.loadoutToggle(id, kind, l.length);
}

function dropIn() {
  if (validLoadout().length < 2 || performance.now() < loadoutGuardUntil) return;
  loadoutEl.hidden = true;
  startGame();
}
dropBtn.addEventListener("click", dropIn);
document.getElementById("loadout-back").addEventListener("click", closeLoadout);

function handleLoadoutKey(e) {
  if (e.code === "Escape") {
    e.preventDefault();
    closeLoadout();
    return;
  }
  const cards = [...loadoutGrid.children];
  const idx = cards.indexOf(document.activeElement);
  if (idx < 0 && menuArrow(e)) return; // (v3.5.2: from Drop In and the other buttons too: main.js)
  if (idx >= 0 && ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(e.code)) {
    e.preventDefault();
    const cols = Math.max(1, cards.filter((c) => c.offsetTop === cards[0].offsetTop).length);
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.code];
    cards[clamp(idx + step, 0, cards.length - 1)].focus();
  } else if (e.code === "Enter" || e.code === "Space") {
    if (idx >= 0 || e.repeat) return; // the focused card/button clicks itself
    if (document.activeElement && document.activeElement.tagName === "BUTTON") return;
    e.preventDefault();
    dropIn();
  }
}

// ------------------------------------------------------------- Respec -------
// Refund every skill point (levels above the base) and spend them again.
// (Skills only: the weapons are earned on their own screen and keep their levels.)
const respecEl = document.getElementById("respec");
const respecList = document.getElementById("respec-list");
const respecPoints = document.getElementById("respec-points");
const respecApply = document.getElementById("respec-apply");
const respec = { draft: {}, total: 0 };
const baseLevel = (id) => (id === "zap" || id === "flame" ? 1 : 0);
const spent = (levels) => UPGRADES.reduce((a, u) => a + Math.max(0, (levels[u.id] || 0) - baseLevel(u.id)), 0);

function openRespec() {
  respec.draft = {};
  UPGRADES.forEach((u) => (respec.draft[u.id] = lv(u.id)));
  respec.total = spent(respec.draft);
  respecFrom = document.activeElement;
  respecEl.hidden = false;
  overlay.hidden = true;
  renderRespec();
  narrator.respecOpen();
}
let respecFrom = null;

function closeRespec() {
  respecEl.hidden = true;
  overlay.hidden = false;
  focusBack(respecFrom); // (v3.6.1)
}

function renderRespec() {
  const left = respec.total - spent(respec.draft);
  respecPoints.textContent = `${left} / ${respec.total} POINTS FREE`;
  respecApply.disabled = left !== 0;
  respecApply.textContent = left ? `Spend ${left} more` : "Apply";
  respecList.textContent = "";
  // (v3.4: a skill that isn't offered any more, kits.js skillUseful, is only
  // listed while you own levels of it, so they can be refunded)
  const rows = UPGRADES.filter((u) => skillUseful(u) || lv(u.id) > 0);
  rows.forEach((u) => {
    const info = upgradeInfo(u);
    const level = respec.draft[u.id];
    const row = document.createElement("div");
    row.className = "respec-row";
    row.dataset.id = u.id;
    row.innerHTML = `<span class="card-icon" style="${iconStyle(info.icon)}"></span><span class="respec-name"></span><span class="respec-pips"></span><button type="button" class="respec-btn" data-d="-1" aria-label="Remove a point">-</button><button type="button" class="respec-btn" data-d="1" aria-label="Add a point">+</button>`;
    row.querySelector(".respec-name").textContent = skillName(u); // (co-op: both ICs' own)
    const pips = row.querySelector(".respec-pips");
    pips.textContent = "■".repeat(level) + "□".repeat(info.max - level);
    pips.setAttribute("role", "img"); // (v3.6.1: read as a level, not as squares)
    pips.setAttribute("aria-label", `Level ${level} of ${info.max}`);
    const [minus, plus] = row.querySelectorAll("button");
    minus.setAttribute("aria-label", `Remove a point from ${skillName(u)}`);
    plus.setAttribute("aria-label", `Add a point to ${skillName(u)}`);
    minus.disabled = level <= baseLevel(u.id);
    plus.disabled = level >= info.max || left <= 0;
    [minus, plus].forEach((b) =>
      b.addEventListener("click", () => {
        respec.draft[u.id] = clamp(level + Number(b.dataset.d), baseLevel(u.id), info.max);
        renderRespec();
        const again = respecList.children[rows.indexOf(u)].querySelectorAll("button")[b.dataset.d === "1" ? 1 : 0];
        if (!again.disabled) again.focus({ preventScroll: true });
      })
    );
    respecList.append(row);
  });
}

function applyRespec() {
  if (respec.total - spent(respec.draft) !== 0) return;
  UPGRADES.forEach((u) => delete upg[u.id]); // (the skills: the weapons keep their levels)
  Object.entries(respec.draft).forEach(([id, n]) => n && (upg[id] = n));
  forEachPlayer(() => {
    computeStats();
    player.hp = Math.min(player.hp, stats.maxHp);
  });
  closeRespec();
  narrator.respecApply(overlayText);
  if (typeof synth !== "undefined") synth.play("install");
}
respecApply.addEventListener("click", applyRespec);
document.getElementById("respec-reset").addEventListener("click", () => {
  UPGRADES.forEach((u) => (respec.draft[u.id] = baseLevel(u.id)));
  renderRespec();
  narrator.respecReset();
});
document.getElementById("respec-cancel").addEventListener("click", closeRespec);
