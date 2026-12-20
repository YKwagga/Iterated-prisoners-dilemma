"use strict";

/* =====================================================================
 * UI page: Tournament — run button, results (confidence, scorecard,
 * head-to-head, games) and the game viewer. With more than one seed the
 * tournament is repeated per seed (analysis.js) and a Confidence tab
 * compares them; the other tabs show seed 1.
 * ===================================================================== */
const ui = { results: null, confidence: null, run: null, sort: { key: "rank", dir: 1 }, filter: "", page: 0, filtered: [], viewer: null };
const PAGE_SIZE = 100;
let showResultsTab = () => {};

function readSeeds() { return readNumber("seeds"); }
function seedsError(seeds) {
  if (!Number.isInteger(seeds) || seeds < 1 || seeds > CONFIDENCE_MAX_SEEDS) return `Seeds must be a whole number from 1 to ${CONFIDENCE_MAX_SEEDS}.`;
  return "";
}
function startRun(force) {
  showError("");
  const { settings, strategies, errors } = checkForm();
  const seeds = readSeeds();
  if (errors.length) { $("status").textContent = "Fix the settings first."; revealErrors(errors); return; }
  if (seedsError(seeds)) { $("status").textContent = "Fix the number of seeds."; return; }
  const est = estimateTotalRounds(settings, strategies.length) * seeds;
  if (!force && est > LIMITS.largeRunRounds) {
    $("bigRunMsg").textContent = `This run is estimated at ${est.toLocaleString("en-US")} rounds (more than ${LIMITS.largeRunRounds.toLocaleString("en-US")}). It may take a while and the page freezes while each tournament runs.`;
    $("bigRun").hidden = false;
    return;
  }
  $("bigRun").hidden = true;
  const run = { cancelled: false, results: [], t0: performance.now() };
  ui.run = run;
  setBusy(true);
  $("runCancel").hidden = seeds === 1;
  const finish = msg => {
    ui.run = null;
    setBusy(false);
    $("runCancel").hidden = true;
    $("status").textContent = msg;
    if (!run.results.length) return;
    renderResults(run.results[0]);
    if (run.results.length > 1) renderConfidence(finishConfidence(settings, run.results), seeds);
  };
  const step = () => {
    const k = run.results.length + 1;
    if (run.cancelled) return finish(`Cancelled after ${run.results.length} of ${seeds} seeds.`);
    $("status").textContent = seeds === 1 ? "Running..." : `Running seed ${k} of ${seeds}…`;
    setTimeout(() => {
      if (run.cancelled) return finish(`Cancelled after ${run.results.length} of ${seeds} seeds.`);
      try {
        const r = runConfidenceSeed(settings, strategies, k);
        // Only seed 1 keeps its games; the others only need their scorecards.
        run.results.push(k === 1 ? r : { settings: r.settings, strategies: r.strategies });
      } catch (e) {
        console.error(e);
        finish(seeds === 1 ? "Failed." : `Failed at seed ${k}.`);
        showError(errorText(e));
        return;
      }
      if (run.results.length < seeds) { step(); return; }
      const r1 = run.results[0];
      finish(`Done in ${fmtMs(performance.now() - run.t0)} (${seeds === 1 ? "" : seeds + " seeds × "}${r1.totalGames.toLocaleString("en-US")} games, ${(r1.totalRounds * seeds).toLocaleString("en-US")} rounds).`);
    }, 30);
  };
  step();
}
function updateEstimate({ settings, strategies, errors }) {
  const seeds = readSeeds();
  const err = seedsError(seeds);
  document.querySelector('[data-err="seeds"]').textContent = err;
  const games = countGamesPerRepetition(strategies.length, settings.selfPlay, settings.noiseMode) * settings.repetitions;
  $("estimate").textContent = errors.length || err ? "" :
    `About ${(estimateTotalRounds(settings, strategies.length) * seeds).toLocaleString("en-US")} rounds in ` +
    `${(games * seeds).toLocaleString("en-US")} games.`;
}

// ---- Confidence (several seeds) -------------------------------------------------------
function renderConfidence(conf, requested) {
  ui.confidence = conf;
  const n = conf.seeds.length;
  const tab = document.querySelector('[data-tab="confidence"]');
  tab.hidden = false;
  $("seedNote").hidden = false;
  $("seedNote").textContent = `Confidence compares ${n} seeds${n < requested ? ` (cancelled; ${requested} requested)` : ""}. The other tabs show seed 1 ("${conf.seeds[0]}").`;
  $("confNote").textContent = `Average points per round over ${n} seeds (${conf.seeds.slice(0, 3).map(x => `"${x}"`).join(", ")}${n > 3 ? ", …" : ""}). ` +
    "± is the 95% confidence interval of the mean; strategies whose intervals overlap are statistically tied.";
  let lo = Infinity, hi = -Infinity;
  for (const st of conf.strategies) { lo = Math.min(lo, st.mean - st.ci95); hi = Math.max(hi, st.mean + st.ci95); }
  const pos = v => (hi > lo ? ((v - lo) / (hi - lo)) * 100 : 50);
  const head = el("tr", null, el("th", { text: "#" }), el("th", { class: "l", text: "Strategy" }), el("th", { text: "Mean pts / round" }),
    el("th", { text: "± 95%" }), el("th", { class: "l", text: "Interval" }), el("th", { text: "Lowest – highest" }),
    el("th", { text: "Rank range" }), el("th", { text: "Seed 1 rank" }), el("th", { class: "l", text: "Statistically tied with" }));
  const tbl = el("table", null, head);
  for (const st of conf.strategies) {
    const left = pos(st.mean - st.ci95), right = pos(st.mean + st.ci95);
    const bar = el("div", { class: "ci-track", title: `${(st.mean - st.ci95).toFixed(3)} to ${(st.mean + st.ci95).toFixed(3)}` },
      el("div", { class: "ci-bar", style: `left:${left}%;width:${Math.max(0.5, right - left)}%` }),
      el("div", { class: "ci-dot", style: `left:${pos(st.mean)}%` }));
    const tied = st.tiedWith.length === 0 ? "—" : st.tiedWith.length <= 3 ? st.tiedWith.join(", ") : `${st.tiedWith.length} others`;
    tbl.append(el("tr", null,
      el("td", { text: String(st.order) }), el("td", { class: "l", text: st.name }),
      el("td", { text: st.mean.toFixed(3) }), el("td", { text: st.ci95.toFixed(3) }),
      el("td", { class: "l" }, bar),
      el("td", { text: `${st.min.toFixed(2)} – ${st.max.toFixed(2)}` }),
      el("td", { text: st.rankMin === st.rankMax ? String(st.rankMin) : `${st.rankMin} – ${st.rankMax}` }),
      el("td", { text: String(st.firstSeedRank) }),
      el("td", { class: "l", text: tied, title: st.tiedWith.join(", ") })));
  }
  $("confTable").replaceChildren(tbl);
  showResultsTab("confidence");
}


// ---- Results ----------------------------------------------------------------
function renderResults(res) {
  ui.results = res;
  ui.sort = { key: "rank", dir: 1 };
  ui.filter = "";
  ui.page = 0;
  $("resultsSection").hidden = false;
  $("viewer").hidden = true;
  ui.viewer = null;
  ui.confidence = null;
  $("seedNote").hidden = true;
  const confTab = document.querySelector('[data-tab="confidence"]');
  if (!confTab.hidden) { confTab.hidden = true; showResultsTab("scorecard"); }
  renderSettingsSummary(res);
  renderHighlights(res);
  renderScorecard();
  renderMatrix(res);
  setupGameList(res);
}

function renderSettingsSummary(res) {
  const s = res.settings;
  const parts = settingsParts(s, s.strategies.length);
  if (s.lengthMode === "hidden") parts.push(`game lengths by repetition: ${res.repetitionLengths.join(", ")}`);
  if (paramChanges(s)) parts.push(`changed: ${paramChangesText(s)}`);
  const box = el("div", null,
    el("span", { class: "label-inline", text: "Settings used: " }),
    el("span", { text: parts.join(" · "), title: "Strategies: " + s.strategies.join(", ") }));
  const out = [box];
  if (res.payoffWarnings.length) out.push(el("div", { class: "warn", text: "Not a true Prisoner's Dilemma: " + res.payoffWarnings.join(" ") }));
  $("settingsSummary").replaceChildren(...out);
}

function renderHighlights(res) {
  const h = res.highlights;
  const ul = $("highlights");
  ul.replaceChildren(
    el("li", { text: `Highest scorer: ${h.highestScorer.names.join(", ")} (${fmt3(h.highestScorer.value)} points per round)` }),
    el("li", { text: `Most cooperative: ${h.mostCooperative.names.join(", ")} (${fmtPct(h.mostCooperative.value)} of intended moves were split)` }),
    el("li", { text: `Most exploitative: ${h.mostExploitative.names.join(", ")} (stole while the opponent split in ${fmtPct(h.mostExploitative.value)} of rounds)` }),
  );
  const b = h.biggestBlowout;
  if (!b) ul.append(el("li", { text: "Biggest blowout: none (no games other than self-play)" }));
  else {
    ul.append(el("li", null, "Biggest blowout: ",
      el("span", { class: "link", onclick: () => openGame(b.gameId),
        text: `${b.a} ${fmtNum(b.scoreA)} – ${fmtNum(b.scoreB)} ${b.b} (difference ${fmtNum(b.difference)}, game #${b.gameId + 1}, repetition ${b.repetition})` })));
  }
}

const SCORE_COLS = [
  { key: "rank", label: "Rank", dir: 1, fmt: v => v },
  { key: "name", label: "Strategy", dir: 1, text: true },
  { key: "avgPointsPerRound", label: "Avg pts / round", dir: -1, fmt: fmt3 },
  { key: "avgPointsPerGame", label: "Avg pts / game", dir: -1, fmt: v => fmtNum(v, 1) },
  { key: "totalPoints", label: "Total points", dir: -1, fmt: v => fmtNum(v) },
  { key: "games", label: "Games", dir: -1, fmt: v => fmtNum(v) },
  { key: "wins", label: "Wins", dir: -1, fmt: v => fmtNum(v) },
  { key: "draws", label: "Draws", dir: -1, fmt: v => fmtNum(v) },
  { key: "losses", label: "Losses", dir: -1, fmt: v => fmtNum(v) },
  { key: "splitRate", label: "Split rate", dir: -1, fmt: fmtPct },
  { key: "mutualSplitRate", label: "Mutual split", dir: -1, fmt: fmtPct },
  { key: "stoleFirst", label: "Stole first", dir: -1, fmt: v => fmtNum(v) },
  { key: "retaliationRate", label: "Retaliation", dir: -1, fmt: (v, s) => `${fmtPct(v)} (${s.retaliations}/${s.robbed})` },
  { key: "flips", label: "Flipped by noise", dir: -1, fmt: (v, s) => `${fmtNum(v)} (${fmtPct(s.flipRate)})` },
  { key: "misreads", label: "Misread", dir: -1, fmt: (v, s) => `${fmtNum(v)} (${fmtPct(s.misreadRate)})`,
    show: res => res.settings.perception > 0, title: "Rounds in which it saw the opponent's move wrongly" },
];

function renderScorecard() {
  const res = ui.results;
  const { key, dir } = ui.sort;
  const cols = SCORE_COLS.filter(c => !c.show || c.show(res));
  const col = cols.find(c => c.key === key) || cols[0];
  const rows = res.strategies.slice().sort((x, y) => {
    const a = x[key], b = y[key];
    if (a === null && b === null) return x.rank - y.rank;
    if (a === null) return 1;
    if (b === null) return -1;
    const c = col.text ? (a < b ? -1 : a > b ? 1 : 0) : a - b;
    return c * dir || x.rank - y.rank || byName(x, y);
  });
  const head = el("tr");
  for (const c of cols) {
    const arrow = c.key === key ? (dir === 1 ? " ▲" : " ▼") : "";
    head.append(el("th", { class: "sortable" + (c.text ? " l" : ""), text: c.label + arrow, title: "Sort by " + c.label,
      onclick: () => {
        ui.sort = ui.sort.key === c.key ? { key: c.key, dir: -ui.sort.dir } : { key: c.key, dir: c.dir };
        renderScorecard();
      } }));
  }
  const tbl = el("table", null, head);
  for (const s of rows) {
    const tr = el("tr");
    for (const c of cols) {
      if (c.text) tr.append(el("td", { class: "l", text: s.name, title: s.description }));
      else tr.append(el("td", { text: String(c.fmt(s[c.key], s)) }));
    }
    tbl.append(tr);
  }
  $("scorecard").replaceChildren(tbl);
}

// Rows and columns are the strategies (rank order). Cell [row, column] is the
// row strategy's average score per game against the column strategy.
function renderMatrix(res) {
  const m = res.matrix;
  const order = res.strategies.map(s => s.name); // rank order
  const idx = new Map(m.names.map((n, i) => [n, i]));
  let min = Infinity, max = -Infinity;
  for (const row of m.pointsPerGame) for (const v of row) if (v !== null) { min = Math.min(min, v); max = Math.max(max, v); }
  const reps = res.settings.repetitions;
  $("matrixNote").textContent =
    "Each cell is the ROW strategy's score against the COLUMN strategy" +
    (reps > 1 ? ` (average over ${reps} repetitions). ` : ". ") +
    (m.rowIsNoisy ? "One-side noise: the row strategy is the one making mistakes; the column strategy plays clean. " : "") +
    "Hover a cell for both scores and points per round. Red = low, green = high. — = never played.";
  const fmtScore = v => (Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { maximumFractionDigits: 1 }));
  // Short form for the square cells (full value stays in the tooltip):
  // under 1,000 up to 1 decimal; under 10,000 whole numbers; then 12.3k / 123k / 1.2M.
  const fmtShort = v => {
    const a = Math.abs(v);
    if (a < 1000) return fmtScore(Math.round(v * 10) / 10);
    if (a < 10000) return Math.round(v).toLocaleString("en-US");
    if (a < 99950) return (v / 1000).toFixed(1) + "k";
    if (a < 999500) return Math.round(v / 1000) + "k";
    return (v / 1e6).toFixed(1) + "M";
  };
  const head = el("tr", null, el("th", { class: "l corner", text: "Row's score ↓ against column →" }));
  for (const n of order) head.append(el("th", { class: "colname", title: n }, el("span", { text: n })));
  const tbl = el("table", null, head);
  for (const rn of order) {
    const tr = el("tr", null, el("th", { class: "l", text: rn }));
    for (const cn of order) {
      const i = idx.get(rn), j = idx.get(cn);
      const v = m.pointsPerGame[i][j];
      if (v === null) { tr.append(el("td", { text: "—", title: `${rn} vs ${cn}: never played` })); continue; }
      const games = m.games[i][j];
      const tip = `${rn} ${fmtScore(v)} – ${fmtScore(m.opponentPointsPerGame[i][j])} ${cn}` +
        (games === 1 ? " (1 game)" : ` (average of ${games} games)`) +
        `\n${rn}: ${m.values[i][j].toFixed(3)} points per round`;
      tr.append(el("td", { text: fmtShort(v), style: `background:${heat(v, min, max)}`, title: tip }));
    }
    tbl.append(tr);
  }
  $("matrix").replaceChildren(tbl);
}

// ---- Game list ----------------------------------------------------------------
function setupGameList(res) {
  const sel = $("gameFilter");
  sel.replaceChildren(el("option", { value: "", text: "All strategies" }));
  for (const n of res.settings.strategies) sel.append(el("option", { value: n, text: n }));
  sel.value = "";
  applyGameFilter();
}
function applyGameFilter() {
  const f = ui.filter;
  ui.filtered = f ? ui.results.games.filter(g => g.a === f || g.b === f) : ui.results.games;
  ui.page = 0;
  renderGameList();
}
function renderGameList() {
  const res = ui.results;
  const oneSide = res.settings.noiseMode === "one-side";
  const pages = Math.max(1, Math.ceil(ui.filtered.length / PAGE_SIZE));
  ui.page = Math.min(Math.max(0, ui.page), pages - 1);
  $("pageInfo").textContent = `Page ${ui.page + 1} of ${pages} (${ui.filtered.length.toLocaleString("en-US")} games)`;
  $("prevPage").disabled = ui.page === 0;
  $("nextPage").disabled = ui.page >= pages - 1;
  const head = el("tr", null, el("th", { text: "Game" }), el("th", { class: "l", text: "Side A" }), el("th", { class: "l", text: "Side B" }),
    el("th", { text: "Rep" }), oneSide ? el("th", { class: "l", text: "Making mistakes" }) : null,
    el("th", { text: "Length" }), el("th", { text: "Score A" }), el("th", { text: "Score B" }));
  const tbl = el("table", null, head);
  for (const g of ui.filtered.slice(ui.page * PAGE_SIZE, (ui.page + 1) * PAGE_SIZE)) {
    tbl.append(el("tr", { class: "click", onclick: () => openGame(g.id), title: "Open this game" },
      el("td", { text: String(g.id + 1) }), el("td", { class: "l", text: g.a }),
      el("td", { class: "l", text: g.selfPlay ? g.b + " (self-play)" : g.b }), el("td", { text: String(g.repetition) }),
      oneSide ? el("td", { class: "l", text: g.a + " (A)" }) : null,
      el("td", { text: fmtNum(g.length) }), el("td", { text: fmtNum(g.scoreA) }), el("td", { text: fmtNum(g.scoreB) })));
  }
  $("gameList").replaceChildren(tbl);
}

// ---- Game viewer (virtualised canvas) -----------------------------------------
// The scroller holds a spacer as wide as the whole game; a viewport-sized,
// position:sticky canvas redraws only the visible rounds on each scroll.
const VL = { tickH: 14, rowH: 18, markH: 4, gap: 4 };
VL.rowAy = VL.tickH;
VL.markAy = VL.rowAy + VL.rowH + 1;
VL.rowBy = VL.markAy + VL.markH + VL.gap;
VL.markBy = VL.rowBy + VL.rowH + 1;
VL.height = VL.markBy + VL.markH + 2;

function openGame(id) {
  const res = ui.results;
  const g = res.games[id];
  const p = res.settings.payoffs;
  const pay = [p.R, p.S, p.T, p.P];
  const cumA = new Float64Array(g.length), cumB = new Float64Array(g.length);
  let a = 0, b = 0;
  for (let t = 0; t < g.length; t++) {
    const ma = g.actualA.charCodeAt(t) === 88 ? 1 : 0, mb = g.actualB.charCodeAt(t) === 88 ? 1 : 0;
    a += pay[ma * 2 + mb]; b += pay[mb * 2 + ma];
    cumA[t] = a; cumB[t] = b;
  }
  ui.viewer = { g, cumA, cumB, hover: -1 };
  showResultsTab("games");
  const noiseTxt = errorsPart(res.settings).replace(" on one side", ` on side A (${g.a}) only`);
  $("viewerTitle").textContent = `Game #${g.id + 1}: ${g.a} (A) vs ${g.b} (B)${g.selfPlay ? " (self-play)" : ""} · repetition ${g.repetition} · ` +
    `${g.length.toLocaleString("en-US")} rounds · ${noiseTxt} · final score ${fmtNum(g.scoreA)} – ${fmtNum(g.scoreB)}`;
  $("viewerLabels").replaceChildren(
    el("div", { text: "A: " + g.a, title: g.a, style: `top:${VL.rowAy + 2}px` }),
    el("div", { text: "B: " + g.b, title: g.b, style: `top:${VL.rowBy + 2}px` }));
  $("vInfo").textContent = "Hover over the squares to see each round.";
  $("viewer").hidden = false;
  $("vScroller").scrollLeft = 0;
  layoutViewer();
  $("viewer").scrollIntoView({ block: "start" });
}
function cellWidth() { return +$("zoom").value; }
function layoutViewer() {
  if (!ui.viewer) return;
  $("vSpacer").style.width = ui.viewer.g.length * cellWidth() + "px";
  $("vSpacer").style.height = VL.height + "px";
  drawViewer();
}
function drawViewer() {
  const v = ui.viewer;
  if (!v || $("viewer").hidden) return;
  const g = v.g, cw = cellWidth(), L = g.length;
  const sc = $("vScroller"), cv = $("vCanvas");
  const W = Math.max(1, Math.min(sc.clientWidth, L * cw));
  const dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(VL.height * dpr)) {
    cv.width = Math.round(W * dpr); cv.height = Math.round(VL.height * dpr);
    cv.style.width = W + "px"; cv.style.height = VL.height + "px";
  }
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, VL.height);
  const x0 = sc.scrollLeft;
  const first = Math.max(0, Math.floor(x0 / cw)), last = Math.min(L - 1, Math.floor((x0 + W) / cw));
  const gap = cw >= 4 ? 1 : 0, w = cw - gap;
  const C = { split: themeColor("--split"), steal: themeColor("--steal"), flipMark: themeColor("--flip-mark"),
    flipDot: themeColor("--flip-dot"), misread: themeColor("--misread"), muted: themeColor("--muted"), text: themeColor("--text") };
  // Each row: a player's moves; "seen" is the other player's record of them.
  const rows = [[g.intendedA, g.actualA, g.seenByB, VL.rowAy, VL.markAy], [g.intendedB, g.actualB, g.seenByA, VL.rowBy, VL.markBy]];
  for (const [intended, actual, seen, y, my] of rows) {
    for (let t = first; t <= last; t++) {
      const x = t * cw - x0;
      const steal = actual.charCodeAt(t) === 88;
      ctx.fillStyle = steal ? C.steal : C.split;
      ctx.fillRect(x, y, w, VL.rowH);
      if (seen && seen.charCodeAt(t) !== actual.charCodeAt(t)) {
        ctx.fillStyle = C.misread;
        ctx.fillRect(x, my + VL.markH / 2, Math.max(1, w), VL.markH / 2);
        if (cw >= 6) { ctx.strokeStyle = C.misread; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, w - 2, VL.rowH - 2); }
      }
      if (intended.charCodeAt(t) !== actual.charCodeAt(t)) {
        ctx.fillStyle = C.flipMark;
        ctx.fillRect(x, my, Math.max(1, w), VL.markH / 2);
        if (cw >= 8) {
          ctx.fillStyle = C.flipDot;
          ctx.beginPath();
          ctx.arc(x + w / 2, y + VL.rowH / 2, Math.min(w, VL.rowH) * 0.25, 0, 2 * Math.PI);
          ctx.fill();
        }
      }
    }
  }
  // Round-number ticks, spaced at least ~50px apart.
  const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
  const step = steps.find(s => s * cw >= 50) || 100000;
  ctx.fillStyle = C.muted;
  ctx.font = "10px system-ui, sans-serif";
  ctx.textBaseline = "top";
  for (let r = Math.max(step, Math.ceil((first + 1) / step) * step); r <= last + 1; r += step) {
    const x = (r - 1) * cw - x0;
    ctx.fillRect(x, VL.tickH - 3, 1, 3);
    ctx.fillText(String(r), x + 2, 0);
  }
  if (first === 0) ctx.fillText("1", 2, 0);
  // Hovered round outline.
  if (v.hover >= first && v.hover <= last) {
    ctx.strokeStyle = C.text; ctx.lineWidth = 1;
    ctx.strokeRect(v.hover * cw - x0 + 0.5, VL.rowAy - 1.5, Math.max(1, w), VL.markBy + VL.markH - VL.rowAy + 2);
  }
}
function onViewerHover(e) {
  const v = ui.viewer;
  if (!v) return;
  const rect = $("vCanvas").getBoundingClientRect();
  const t = Math.floor((e.clientX - rect.left + $("vScroller").scrollLeft) / cellWidth());
  if (t < 0 || t >= v.g.length) return;
  v.hover = t;
  const g = v.g;
  const word = c => (c === "X" ? "steal" : "split");
  const desc = (side, other, intended, actual, seen) => {
    const i = word(intended[t]), a = word(actual[t]);
    let text = i === a ? `${side} ${a}` : `${side} intended ${i}, played ${a} (flipped by noise)`;
    if (seen && seen[t] !== actual[t]) text += ` (${other} saw ${word(seen[t])})`;
    return text;
  };
  $("vInfo").textContent = `Round ${t + 1}: ${desc("A", "B", g.intendedA, g.actualA, g.seenByB)} · ${desc("B", "A", g.intendedB, g.actualB, g.seenByA)} · ` +
    `running score after this round: A ${fmtNum(v.cumA[t])} – B ${fmtNum(v.cumB[t])}`;
  drawViewer();
}

function scorecardCsv(res) {
  const cols = [
    ["rank", s => s.rank], ["strategy", s => s.name], ["avg_points_per_round", s => s.avgPointsPerRound],
    ["avg_points_per_game", s => s.avgPointsPerGame], ["total_points", s => s.totalPoints], ["games", s => s.games],
    ["rounds", s => s.rounds], ["wins", s => s.wins], ["draws", s => s.draws], ["losses", s => s.losses],
    ["split_rate_pct", s => s.splitRate * 100], ["mutual_split_rate_pct", s => s.mutualSplitRate * 100],
    ["stole_first", s => s.stoleFirst], ["times_robbed", s => s.robbed], ["retaliations", s => s.retaliations],
    ["retaliation_rate_pct", s => (s.retaliationRate === null ? null : s.retaliationRate * 100)],
    ["exploit_rate_pct", s => s.exploitRate * 100], ["flipped_by_noise", s => s.flips], ["flipped_by_noise_pct", s => s.flipRate * 100],
    ["misread", s => s.misreads], ["misread_pct", s => s.misreadRate * 100],
  ];
  const lines = [cols.map(c => c[0]).join(",")];
  for (const s of res.strategies) lines.push(cols.map(c => csvCell(c[1](s))).join(","));
  return lines.join("\n") + "\n";
}

registerPage({
  id: "tournament",
  label: "Tournament",
  init() {
    showResultsTab = setupTabs("results", tab => { if (tab === "games") drawViewer(); });
    $("runBtn").addEventListener("click", () => startRun(false));
    $("runAnyway").addEventListener("click", () => startRun(true));
    $("runCancel").addEventListener("click", () => { if (ui.run) { ui.run.cancelled = true; $("status").textContent = "Cancelling after the current seed…"; } });
    $("seeds").addEventListener("input", onFormChange);
    $("bigRunCancel").addEventListener("click", () => { $("bigRun").hidden = true; });
    $("gameFilter").addEventListener("change", () => { ui.filter = $("gameFilter").value; applyGameFilter(); });
    $("prevPage").addEventListener("click", () => { ui.page--; renderGameList(); });
    $("nextPage").addEventListener("click", () => { ui.page++; renderGameList(); });
    $("dlCsv").addEventListener("click", () => ui.results && download(`ipd-scorecard-seed-${safeSeed(ui.results.settings.seed)}.csv`, "text/csv", scorecardCsv(ui.results)));
    $("dlJson").addEventListener("click", () => ui.results && download(`ipd-results-seed-${safeSeed(ui.results.settings.seed)}.json`, "application/json", JSON.stringify(ui.results)));
    $("vScroller").addEventListener("scroll", drawViewer, { passive: true });
    $("vCanvas").addEventListener("mousemove", onViewerHover);
    $("vCanvas").addEventListener("mouseleave", () => { if (ui.viewer) { ui.viewer.hover = -1; drawViewer(); } });
    $("zoom").addEventListener("change", () => {
      const sc = $("vScroller"), oldCw = +$("zoom").dataset.prev || 12;
      const centreRound = (sc.scrollLeft + sc.clientWidth / 2) / oldCw;
      $("zoom").dataset.prev = $("zoom").value;
      layoutViewer();
      sc.scrollLeft = Math.max(0, centreRound * cellWidth() - sc.clientWidth / 2);
      drawViewer();
    });
    window.addEventListener("resize", drawViewer);
  },
  onShow() { drawViewer(); },
  onSettingsChange(form) { $("bigRun").hidden = true; updateEstimate(form); },
});
