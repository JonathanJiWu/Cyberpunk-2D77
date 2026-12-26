"use strict";
// =============================================================================
// Leaderboard: every run gets a score, the player can sign it with a name on
// the game-over screen, and the best runs are kept on this device
// (localStorage: the game is static on GitHub Pages, there is no backend).
// Every storage access is wrapped in try/catch: with storage blocked the board
// still works for the session, in memory. Player names only ever reach the
// page through textContent.
// =============================================================================

const LB_KEY = "cp2d77-leaderboard";
const LB_NAME_KEY = "cp2d77-name";
const LB_MAX = 50; // runs kept (v3.4 runs; the legacy ones are kept as they are)
const LB_TOP = 10; // runs shown
const LB_NAME_MAX = 16;

// --------------------------------------------------------------- Scoring ---
// v3.4 (rules version 34). The score is made of parts the player can read
// (the game-over screen lists them):
//   KILLS       the kills by value (each enemy's XP, an elite's x3) x 3
//   DAMAGE      the damage dealt to enemies (no overkill: never more than the
//               HP a target had left) / 12
//   SPEED       for each boss killed, 12 points per second it fell under a
//               2:00 par, timed from its entrance (a slower fight scores 0)
//   LEVELS      levels gained x 150 (everyone starts at level 1)
//   BOSSES      the Overseer 1,000, NULL 1,500, the GOAT 2,500
//   WIN         5,000 for winning the run
//   LIVES LOST  -400 each
// then x MODE: the LIVES setting (1 life x1, 3 lives x0.7: a safety net
// scores less) times the GAME SPEED (1 + (speed% - 60) / 100: 60% x1, 80%
// x1.2, 100% x1.4; a run that changed speed uses its average speed, weighted
// by game time). Never below 0. Time survived no longer scores (it rewarded
// stalling). Calibrated with the balance bot: a typical winning run is about
// 20,000 at 1 life and 60%, no part is more than about a quarter of it, and
// every bot win outscores every bot loss in the same mode.
// Entries saved under the v3.3 rules (kills x10 + seconds x2 + levels x100 +
// bosses x1000 + win 5000 - lives lost x250, no `v`) are kept as they are:
// the board shows them apart as LEGACY, never ranked against v3.4 scores.
const LB_RULES = 34;
const LB_SCORE = {
  kill: 3, // per point of kill value
  damage: 1 / 12,
  par: 120, // seconds a boss fight is "on time"
  perSecond: 12, // points per second under par
  level: 150,
  bosses: { overseer: 1000, nullptr: 1500, goat: 2500 },
  win: 5000,
  lifeLost: 400,
  lives: { 1: 1, 3: 0.7 }, // MODE: the LIVES setting...
  speedFrom: 60, // ...and the GAME SPEED: +0.01 per % above 60
};
const LB_BOSSES = ["overseer", "nullptr", "goat"]; // the order they fall in

const lbNum = (v) => (Number.isFinite(+v) ? Math.max(0, +v) : 0);

// ---------------------------------------------------- What the run did ----
// Gathered while it plays (enemies.js and bosses.js call these): the kills
// by value (an enemy's XP, an elite's x3), the damage dealt (never more than
// the HP a target had left: no overkill; enemies hitting a hijacked one don't
// count) and how long each boss lasted, from its entrance to its fall.
const runStats = { killXp: 0, damage: 0, bossTimes: {}, speedTime: 0, speedSum: 0 };
function resetRunStats() {
  runStats.killXp = 0;
  runStats.damage = 0;
  runStats.bossTimes = {};
  runStats.speedTime = runStats.speedSum = 0;
}
// frame() (main.js): game time played at each GAME SPEED. The setting can
// change mid-run (the pause menu), so the score uses the average, weighted
// by game time: no playing at 60% and switching to 100% for the last second.
function noteGameSpeed(step, speed) {
  runStats.speedTime += step;
  runStats.speedSum += step * speed;
}
// The run's speed in % (a run stepped without frame(), a test's or the
// bot's, counts as played at the current setting)
const runSpeed = () => Math.round((runStats.speedTime > 0 ? runStats.speedSum / runStats.speedTime : gameSpeed()) * 100);
function scoreKill(e, xp) {
  runStats.killXp += xp;
}
function scoreDamage(e, amount, source) {
  if (source === "enemy" || !(e.hp > 0)) return;
  runStats.damage += Math.min(amount, e.hp);
}
function scoreBoss(e) {
  runStats.bossTimes[e.type] = Math.round((game.time - (e.bornAt || 0)) * 10) / 10;
}

// The parts of a run's score, before the MODE multiplier (whole points).
// run: { killXp (or just kills), damage, bossTimes: { overseer: s, ... },
// bossesDefeated, level, won, livesLost, lives, speed }; missing or junk
// fields count as 0 (lives as 1, speed as 60).
function scoreParts(run) {
  const s = LB_SCORE;
  const fell = LB_BOSSES.slice(0, Math.min(LB_BOSSES.length, Math.round(lbNum(run.bossesDefeated))));
  const times = run.bossTimes && typeof run.bossTimes === "object" ? run.bossTimes : {};
  const value = run.killXp !== undefined ? run.killXp : run.kills;
  return {
    kills: Math.round(lbNum(value) * s.kill),
    damage: Math.round(lbNum(run.damage) * s.damage),
    speed: fell.reduce((a, id) => a + (Object.prototype.hasOwnProperty.call(times, id) ? Math.round(Math.max(0, s.par - lbNum(times[id])) * s.perSecond) : 0), 0),
    levels: Math.max(0, Math.round(lbNum(run.level)) - 1) * s.level,
    bosses: fell.reduce((a, id) => a + s.bosses[id], 0),
    win: run.won ? s.win : 0,
    livesLost: -Math.round(lbNum(run.livesLost)) * s.lifeLost,
  };
}

// The MODE a run was played in and its multiplier (to 2 decimals, so what
// the breakdown shows is exactly what was applied)
function scoreMode(run) {
  const lives = Number(run.lives) === 3 ? 3 : 1;
  const speed = clamp(Math.round(lbNum(run.speed) || LB_SCORE.speedFrom), LB_SCORE.speedFrom, 100);
  const mul = LB_SCORE.lives[lives] * (1 + (speed - LB_SCORE.speedFrom) / 100);
  return { lives, speed, mul: Math.round(mul * 100) / 100 };
}

function scoreRun(run) {
  const parts = scoreParts(run);
  const base = Object.values(parts).reduce((a, b) => a + b, 0);
  return Math.max(0, Math.round(base * scoreMode(run).mul));
}

// The game-over screen's breakdown: [label, what the run did, points]
// rows, then the MODE multiplier and the total
function scoreBreakdown(run) {
  const p = scoreParts(run);
  const m = scoreMode(run);
  const pts = (n) => (n < 0 ? "-" : "+") + Math.abs(n).toLocaleString("en-US");
  const mss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
  const fell = Math.min(LB_BOSSES.length, Math.round(lbNum(run.bossesDefeated)));
  const times = LB_BOSSES.slice(0, fell).map((id) => run.bossTimes && run.bossTimes[id]).filter((t) => t !== undefined);
  const rows = [
    ["KILLS", `${Math.round(lbNum(run.kills))} (value ${Math.round(lbNum(run.killXp !== undefined ? run.killXp : run.kills))})`, pts(p.kills)],
    ["DAMAGE", `${Math.round(lbNum(run.damage)).toLocaleString("en-US")} dealt`, pts(p.damage)],
    ["SPEED", times.length ? `${times.map((t) => mss(lbNum(t))).join(" ")} vs ${mss(LB_SCORE.par)}` : "no boss down", pts(p.speed)],
    ["LEVELS", `LV ${Math.max(1, Math.round(lbNum(run.level)))}`, pts(p.levels)],
    ["BOSSES", `${fell}/${LB_BOSSES.length}`, pts(p.bosses)],
    ["WIN", run.won ? "Cyber City freed" : "KIA", pts(p.win)],
  ];
  if (p.livesLost) rows.push(["LIVES LOST", String(Math.round(lbNum(run.livesLost))), pts(p.livesLost)]);
  rows.push(["MODE", `${m.lives} ${m.lives === 1 ? "LIFE" : "LIVES"} · ${m.speed}%`, `x${m.mul.toFixed(2)}`]);
  rows.push(["TOTAL", "", scoreRun(run).toLocaleString("en-US")]);
  return rows;
}

// ----------------------------------------------------------------- Names ---
// Trimmed, max 16 characters, no control or text-direction characters
function lbCleanName(raw) {
  const s = String(raw == null ? "" : raw)
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁯﻿]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(s).slice(0, LB_NAME_MAX).join("").trim();
}

const lbChar = (id) => (Object.prototype.hasOwnProperty.call(CHARACTERS, id) ? CHARACTERS[id] : null);
const lbCharName = (id) => (lbChar(id) ? lbChar(id).name : "IC");
const lbFallbackName = (id) => lbCleanName(`ANON-${lbCharName(id)}`);

let lbNameMemory = "";
function lbLoadName() {
  try {
    return lbCleanName(localStorage.getItem(LB_NAME_KEY) || "");
  } catch (err) {
    return lbNameMemory; // storage unavailable
  }
}
function lbRememberName(name) {
  lbNameMemory = name;
  try {
    localStorage.setItem(LB_NAME_KEY, name);
  } catch (err) {
    /* storage unavailable */
  }
}

// --------------------------------------------------------------- Storage ---
// One list in storage holds both: the v3.4 runs (v: 34, ranked on the board)
// and the LEGACY ones saved under older rules (no v), kept untouched
let lbMemory = null; // the whole list, when storage is blocked or full

const lbIsCurrent = (e) => Number(e && e.v) >= LB_RULES;

function lbClean(e) {
  if (!e || typeof e !== "object") return null;
  const out = {
    name: lbCleanName(e.name) || "ANON",
    score: Math.round(lbNum(e.score)),
    char: String(e.char || ""),
    time: lbNum(e.time),
    kills: Math.round(lbNum(e.kills)),
    level: Math.max(1, Math.round(lbNum(e.level))),
    won: !!e.won,
    bossesDefeated: Math.round(lbNum(e.bossesDefeated)),
    livesLost: Math.round(lbNum(e.livesLost)),
    date: String(e.date || ""),
    id: String(e.id || ""),
    ...(e.coop ? { coop: true } : {}),
  };
  if (!lbIsCurrent(e)) return out; // (legacy: as it was saved)
  // v3.4: the rules version, the mode and what the score was made of
  const mode = scoreMode(e);
  const times = {};
  if (e.bossTimes && typeof e.bossTimes === "object") LB_BOSSES.forEach((id) => id in e.bossTimes && (times[id] = lbNum(e.bossTimes[id])));
  const parts = {};
  if (e.parts && typeof e.parts === "object") Object.keys(scoreParts({})).forEach((k) => Number.isFinite(+e.parts[k]) && (parts[k] = Math.round(+e.parts[k])));
  return Object.assign(out, { v: Math.round(lbNum(e.v)), killXp: Math.round(lbNum(e.killXp)), damage: Math.round(lbNum(e.damage)), bossTimes: times, lives: mode.lives, speed: mode.speed, parts });
}

// Best first; on a tie the run that got there first keeps the higher rank
const lbSort = (list) => list.sort((a, b) => b.score - a.score || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

// Everything stored, cleaned: { current, legacy }, each best first
function lbReadAll() {
  let list = lbMemory;
  if (!list) {
    try {
      list = JSON.parse(localStorage.getItem(LB_KEY) || "[]");
    } catch (err) {
      list = []; // storage unavailable or corrupted
    }
  }
  const clean = Array.isArray(list) ? list.map(lbClean).filter(Boolean) : [];
  return { current: lbSort(clean.filter(lbIsCurrent)).slice(0, LB_MAX), legacy: lbSort(clean.filter((e) => !lbIsCurrent(e))) };
}
// The board: the v3.4 runs, best first
const lbReadBoard = () => lbReadAll().current;
// The runs saved under older rules, best first (never deleted)
const lbReadLegacy = () => lbReadAll().legacy;

// Saves the v3.4 board; the legacy runs stay as they are
function lbWriteBoard(list) {
  const all = list.concat(lbReadLegacy());
  try {
    localStorage.setItem(LB_KEY, JSON.stringify(all));
    lbMemory = null;
    return true;
  } catch (err) {
    lbMemory = all.slice(); // keep it for this session at least
    return false;
  }
}

// ------------------------------------------------------ Game-over entry ----
const lbEntryEl = document.getElementById("lb-entry");
const lbScoreEl = document.getElementById("lb-score");
const lbForm = document.getElementById("lb-form");
const lbNameInput = document.getElementById("lb-name");
const lbSaveBtn = document.getElementById("lb-save");
const lbSavedEl = document.getElementById("lb-saved");
let lbRun = null; // the run that just ended: { entry, saved, rank, total }

const lbBreakdownEl = document.getElementById("lb-breakdown");

// Called by endRun() (main.js). Scores the run and readies the name entry,
// which CSS only shows on the game-over screen. Nothing is saved yet.
function captureRun() {
  const entry = {
    v: LB_RULES,
    name: "",
    score: 0,
    char: player.char,
    time: Math.round(game.time * 10) / 10,
    kills: game.kills,
    killXp: runStats.killXp,
    damage: Math.round(runStats.damage),
    bossTimes: { ...runStats.bossTimes },
    level: progress.level,
    won: !!game.won,
    bossesDefeated: game.bossesDefeated || 0,
    livesLost: game.livesLost || 0,
    lives: MAX_LIVES, // the mode it was played in (lives.js, main.js)
    speed: runSpeed(),
    date: "",
  };
  if (game.coopRun) entry.coop = true; // a local co-op run (marked 2P on the board)
  entry.parts = scoreParts(entry);
  entry.score = scoreRun(entry);
  lbRun = { entry, saved: false, rank: 0, total: 0 };
  renderBreakdown(entry);
  lbScoreEl.textContent = entry.score.toLocaleString("en-US");
  lbNameInput.value = lbLoadName();
  lbNameInput.placeholder = lbFallbackName(entry.char);
  lbSaveBtn.disabled = false;
  lbForm.hidden = false;
  lbSavedEl.hidden = true;
  lbEntryEl.hidden = false;
}

// The score's parts on the game-over screen: what the run did and what each
// part is worth, the MODE multiplier and the total
function renderBreakdown(entry) {
  lbBreakdownEl.textContent = "";
  const body = document.createElement("tbody");
  scoreBreakdown(entry).forEach(([label, what, points]) => {
    const tr = document.createElement("tr");
    tr.className = label === "TOTAL" ? "lb-bd-total" : label === "MODE" ? "lb-bd-mode" : "";
    [label, what, points].forEach((text, i) => {
      const cell = document.createElement(i ? "td" : "th");
      if (!i) cell.scope = "row";
      cell.textContent = text;
      tr.append(cell);
    });
    body.append(tr);
  });
  lbBreakdownEl.append(body);
}

// Saves the run once; returns its rank (or 0 if there was nothing to save)
function lbSaveScore() {
  const run = lbRun;
  if (!run || run.saved || game.state !== "over") return 0;
  run.saved = true;
  lbSaveBtn.disabled = true;
  const typed = lbCleanName(lbNameInput.value);
  lbRememberName(typed);
  const entry = run.entry;
  entry.name = typed || lbFallbackName(entry.char);
  entry.date = new Date().toISOString();
  entry.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const list = lbReadBoard(); // (the v3.4 board: legacy runs stay apart)
  list.push(entry);
  lbSort(list);
  run.rank = list.indexOf(entry) + 1;
  run.total = list.length;
  const kept = lbWriteBoard(list.slice(0, LB_MAX));
  lbForm.hidden = true;
  // (v3.6.1: honest when the browser won't store it, e.g. private browsing)
  lbSavedEl.textContent = kept ? `SAVED AS ${entry.name} // RANK #${run.rank} OF ${run.total}` : `KEPT FOR THIS SESSION ONLY: THIS BROWSER WON'T STORE IT // RANK #${run.rank} OF ${run.total}`;
  lbSavedEl.hidden = false;
  openLeaderboard(run, overlayBtn);
  return run.rank;
}
lbSaveBtn.addEventListener("click", lbSaveScore);

// While the name field has focus, the game never sees the keys: no restart on
// Enter, no pause on P/Esc, no mute on M. Capturing on window runs before any
// other key handler; the browser still types the characters as usual.
["keydown", "keypress", "keyup"].forEach((type) =>
  addEventListener(
    type,
    (e) => {
      if (e.target !== lbNameInput) return;
      e.stopImmediatePropagation();
      if (type !== "keydown" || e.isComposing) return;
      if (e.key === "Enter") {
        e.preventDefault();
        if (!e.repeat) lbSaveScore();
      } else if (e.key === "Escape") {
        e.preventDefault();
        lbNameInput.blur();
      }
    },
    true
  )
);

// ------------------------------------------------------------ The board ----
const lbEl = document.getElementById("leaderboard");
const lbBody = document.getElementById("lb-body");
const lbSub = document.getElementById("lb-sub");
const lbBtn = document.getElementById("lb-btn");
const lbCloseBtn = document.getElementById("lb-close");
let lbOpenedAt = 0;
let lbReturnFocus = null;

function lbNode(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

// run: a just-saved run to highlight (optional)
function openLeaderboard(run, returnFocus) {
  lbReturnFocus = returnFocus || document.activeElement;
  lbEl.hidden = false;
  lbOpenedAt = performance.now();
  renderLeaderboard(run && run.saved ? run : null);
  if (!touchMode) lbCloseBtn.focus({ preventScroll: true });
}

function closeLeaderboard() {
  lbEl.hidden = true;
  const back = lbReturnFocus;
  lbReturnFocus = null;
  if (!touchMode && back && back.isConnected && !overlay.hidden) back.focus({ preventScroll: true });
}

lbBtn.addEventListener("click", () => openLeaderboard(game.state === "over" ? lbRun : null, lbBtn));
lbCloseBtn.addEventListener("click", closeLeaderboard);

// v3.4 runs show the MODE they were played in; the legacy table has none
const LB_COLUMNS = [
  ["#", "lb-num"],
  ["NAME", ""],
  ["IC", ""],
  ["SCORE", "lb-num"],
  ["MODE", "lb-mode lb-opt"],
  ["TIME", "lb-num lb-opt"],
  ["KILLS", "lb-num lb-opt"],
  ["LV", "lb-num lb-opt"],
  ["RESULT", ""],
];
const LB_LEGACY_COLUMNS = LB_COLUMNS.filter(([label]) => label !== "MODE");
const lbModeText = (e) => `${e.lives === 3 ? "3 LIVES" : "1 LIFE"} ${e.speed}%`;

function lbRow(e, rank, isNew) {
  const tr = lbNode("tr", `lb-row${isNew ? " lb-new" : ""}${rank <= 3 ? " lb-top" + rank : ""}`);
  const ch = lbChar(e.char);
  if (ch) tr.style.setProperty("--c", ch.color);
  const when = new Date(e.date);
  if (!isNaN(when)) tr.title = when.toLocaleString();
  const name = lbNode("td", "lb-name-cell");
  name.append(lbNode("span", "lb-handle", e.name));
  if (e.coop) name.append(lbNode("span", "lb-tag lb-2p", "2P"));
  if (isNew) name.append(lbNode("span", "lb-tag", "NEW"));
  const result = lbNode("td");
  result.append(lbNode("span", e.won ? "lb-win" : "lb-kia", e.won ? "WIN" : "KIA"));
  tr.append(lbNode("td", "lb-num lb-rank", String(rank)), name, lbNode("td", "lb-ic", lbCharName(e.char)), lbNode("td", "lb-num lb-points", e.score.toLocaleString("en-US")));
  if (lbIsCurrent(e)) tr.append(lbNode("td", "lb-mode lb-opt", lbModeText(e)));
  tr.append(lbNode("td", "lb-num lb-opt", formatTime(e.time)), lbNode("td", "lb-num lb-opt", String(e.kills)), lbNode("td", "lb-num lb-opt", String(e.level)), result);
  return tr;
}

function lbTable(columns) {
  const table = lbNode("table", "lb-table");
  const head = lbNode("tr");
  columns.forEach(([label, cls]) => {
    const th = lbNode("th", cls, label);
    th.scope = "col";
    head.append(th);
  });
  const thead = lbNode("thead");
  thead.append(head);
  table.append(thead, lbNode("tbody"));
  return table;
}

function renderLeaderboard(run) {
  const { current: list, legacy } = lbReadAll();
  const mine = run ? run.entry : null;
  lbBody.textContent = "";
  lbBody.scrollTop = 0;
  if (mine) {
    lbSub.textContent = `NEW ENTRY // RANK #${run.rank} OF ${run.total}` + (run.rank > LB_MAX ? ` // OUTSIDE THE TOP ${LB_MAX}` : "");
  } else {
    lbSub.textContent = list.length ? `TOP ${Math.min(LB_TOP, list.length)} OF ${list.length} // STORED ON THIS DEVICE` : "0 RUNS // STORED ON THIS DEVICE";
  }

  if (!list.length && !mine) {
    const empty = lbNode("div", "lb-empty");
    empty.append(
      lbNode("p", "lb-empty-big", "No commits yet."),
      lbNode("p", "lb-empty-line", "Be the first to push to prod."),
      lbNode("p", "lb-empty-term", "$ git log --leaderboard"),
      lbNode("p", "lb-empty-term lb-empty-err", "fatal: your current branch has no commits yet")
    );
    lbBody.append(empty);
  } else {
    const table = lbTable(LB_COLUMNS);
    const tbody = table.tBodies[0];
    let shown = false;
    list.slice(0, LB_TOP).forEach((e, i) => {
      const isNew = !!mine && e.id === mine.id;
      shown = shown || isNew;
      tbody.append(lbRow(e, i + 1, isNew));
    });
    if (mine && !shown) {
      // Not in the top 10: show it under the cut, with its real rank
      const gap = lbNode("tr", "lb-gap");
      const td = lbNode("td", "", "...");
      td.colSpan = LB_COLUMNS.length;
      gap.append(td);
      tbody.append(gap, lbRow(mine, run.rank, true));
    }
    lbBody.append(table);
    const s = LB_SCORE;
    lbBody.append(lbNode("p", "lb-rules", `SCORE = KILL VALUE x${s.kill} + DAMAGE /${Math.round(1 / s.damage)} + BOSS SPEED + LEVELS x${s.level} + BOSSES + WIN ${s.win} - LIVES LOST x${s.lifeLost}, THEN x MODE (3 LIVES x${s.lives[3]}, GAME SPEED 80% x1.2, 100% x1.4)`));
  }

  // Runs saved under the v3.3 rules: kept, shown apart, never ranked with these
  if (legacy.length) {
    const box = lbNode("details", "lb-legacy");
    box.append(lbNode("summary", "lb-legacy-head", `LEGACY // ${legacy.length} ${legacy.length === 1 ? "RUN" : "RUNS"} UNDER THE v3.3 RULES`));
    const table = lbTable(LB_LEGACY_COLUMNS);
    legacy.slice(0, LB_TOP).forEach((e, i) => table.tBodies[0].append(lbRow(e, i + 1, false)));
    box.append(table, lbNode("p", "lb-rules", "v3.3 SCORE = KILLS x10 + SECONDS x2 + LEVELS x100 + BOSSES x1000 + WIN 5000 - LIVES LOST x250"));
    lbBody.append(box);
  }

  const row = lbBody.querySelector(".lb-new");
  if (row && row.offsetTop + row.offsetHeight > lbBody.clientHeight) lbBody.scrollTop = row.offsetTop - lbBody.clientHeight / 2;
}

// Called by handleMenuKey() (main.js); returns true if the key was handled
function handleLeaderboardKey(e) {
  if (!lbEl.hidden) {
    if (e.code === "Escape") {
      e.preventDefault();
      closeLeaderboard();
    } else if ((e.code === "Enter" || e.code === "Space") && (e.repeat || performance.now() - lbOpenedAt < 300)) {
      e.preventDefault(); // a held Enter from the name field must not close it straight away
    }
    return true;
  }
  if ((e.code === "Enter" || e.code === "Space") && !overlay.hidden) {
    const a = document.activeElement;
    if (a && (a === lbBtn || lbEntryEl.contains(a))) return true; // let it click
  }
  return false;
}
