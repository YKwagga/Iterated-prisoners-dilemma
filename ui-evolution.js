"use strict";

/* =====================================================================
 * UI page: Evolution — three models of strategies over time (evolution.js):
 * evolution over generations (stacked share chart), population mix (ranking
 * with chosen numbers of copies) and an animated spatial grid. All three use
 * expected scores from one tournament, cached until the settings change.
 * ===================================================================== */
const evo = { table: null, key: null, result: null, hoverGen: -1, mixCopies: {}, grid: null, timer: null, pending: null };

// One colour per strategy, spread round the colour wheel (golden angle) so
// neighbours in the list look different. Muted, ink-like tones that read on paper.
function strategyColor(i) {
  return `hsl(${Math.round((i * 137.508) % 360)}, 42%, ${i % 2 ? 56 : 44}%)`;
}

// ---- Expected-score table (one tournament, cached) ---------------------------------
// Calls then(table) once the table is ready; shows problems otherwise.
function withTable(statusId, then, force) {
  showError("");
  const form = checkForm();
  const errs = form.errors.filter(e => e.field !== "selfPlay");
  if (errs.length || form.strategies.length < 2) {
    $(statusId).textContent = form.strategies.length < 2 ? "Select at least 2 strategies." : "Fix the settings first.";
    revealErrors(errs.length ? errs : [{ field: "strategies" }]);
    return;
  }
  const settings = evolutionSettings(form.settings);
  const key = JSON.stringify({ settings, names: form.strategies.map(s => s.name) });
  if (evo.table && evo.key === key) { then(evo.table); return; }
  const est = estimateTotalRounds(settings, form.strategies.length);
  if (!force && est > LIMITS.largeRunRounds) {
    $("evoBigMsg").textContent = `Working out the scores needs a tournament of about ${est.toLocaleString("en-US")} rounds. The page freezes while it runs.`;
    $("evoBig").hidden = false;
    evo.pending = () => withTable(statusId, then, true);
    return;
  }
  $("evoBig").hidden = true;
  setBusy(true);
  $(statusId).textContent = "Working out the expected scores…";
  setTimeout(() => {
    try {
      evo.table = payoffTable(runTournament(settings, form.strategies));
      evo.key = key;
      $("evoSource").textContent = `Scores from: ${settingsParts(settings, form.strategies.length).join(" · ")}`;
      $(statusId).textContent = "";
      setBusy(false);
      then(evo.table);
    } catch (e) {
      console.error(e);
      setBusy(false);
      $(statusId).textContent = "Failed.";
      showError(errorText(e));
    }
  }, 30);
}

// ---- Evolution ------------------------------------------------------------------------
function startEvolution() {
  const gens = readNumber("evoGens");
  const err = Number.isInteger(gens) && gens >= 1 && gens <= EVOLUTION_MAX_GENERATIONS ? "" : `Generations must be a whole number from 1 to ${EVOLUTION_MAX_GENERATIONS}.`;
  document.querySelector('[data-err="evo"]').textContent = err;
  if (err) return;
  withTable("evoStatus", table => {
    const start = $("evoStart").value === "mix" ? table.names.map(n => mixCopiesFor(n)) : table.names.map(() => 1);
    if (!start.some(x => x > 0)) { document.querySelector('[data-err="evo"]').textContent = "The Population mix tab has no copies; set some or start with equal shares."; return; }
    const t0 = performance.now();
    evo.result = runEvolution(table, start, gens);
    evo.hoverGen = -1;
    const avg = evo.result.averageScore;
    $("evoStatus").textContent = `Done in ${fmtMs(performance.now() - t0)}. Average score per game went from ${avg[0].toFixed(1)} to ${avg[avg.length - 1].toFixed(1)}.`;
    $("evoResults").hidden = false;
    drawEvolution();
    renderEvolutionTable();
  });
}
function renderEvolutionTable() {
  const r = evo.result;
  const rows = r.summary.map((s, i) => ({ ...s, i })).sort((a, b) => b.final - a.final || b.peak - a.peak);
  const pct = v => (v < 0.0005 && v > 0 ? "<0.1%" : (100 * v).toFixed(1) + "%");
  const tbl = el("table", null, el("tr", null, el("th", { class: "l", text: "Strategy" }), el("th", { text: "Start" }),
    el("th", { text: "Final" }), el("th", { text: "Peak (generation)" }), el("th", { text: "Extinct at generation" })));
  for (const s of rows) {
    tbl.append(el("tr", null,
      el("td", { class: "l" }, el("span", { class: "sw", style: `background:${strategyColor(s.i)};margin-right:8px` }), s.name),
      el("td", { text: pct(s.start) }), el("td", { text: pct(s.final) }),
      el("td", { text: `${pct(s.peak)} (${s.peakGen})` }),
      el("td", { text: s.extinctAt === null ? (s.final < EXTINCT_SHARE ? "—" : "survives") : String(s.extinctAt), title: "Extinct = share below 0.01%" })));
  }
  $("evoTable").replaceChildren(tbl);
}
function evoLayout() {
  const W = Math.max(260, $("evoChartWrap").clientWidth), H = 300;
  const pad = { l: 44, r: 12, t: 10, b: 30 };
  return { W, H, pad, pw: W - pad.l - pad.r, ph: H - pad.t - pad.b };
}
function drawEvolution() {
  const r = evo.result;
  if (!r || $("evoResults").hidden || !$("evoChartWrap").clientWidth) return;
  const L = evoLayout(), G = r.generations;
  const cv = $("evoChart"), dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(L.W * dpr); cv.height = Math.round(L.H * dpr);
  cv.style.width = L.W + "px"; cv.style.height = L.H + "px";
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, L.W, L.H);
  const x = g => L.pad.l + (G === 0 ? 0 : (g / G) * L.pw), y = v => L.pad.t + L.ph * (1 - v);
  // Sample at most one generation per pixel.
  const stepG = Math.max(1, Math.floor(G / L.pw));
  const gens = [];
  for (let g = 0; g <= G; g += stepG) gens.push(g);
  if (gens[gens.length - 1] !== G) gens.push(G);
  // Stacked areas, largest final share at the bottom.
  const order = r.names.map((_, i) => i).sort((a, b) => r.history[G][b] - r.history[G][a]);
  const base = gens.map(() => 0);
  for (const i of order) {
    const top = gens.map((g, k) => base[k] + r.history[g][i]);
    ctx.beginPath();
    gens.forEach((g, k) => (k ? ctx.lineTo(x(g), y(top[k])) : ctx.moveTo(x(g), y(top[k]))));
    for (let k = gens.length - 1; k >= 0; k--) ctx.lineTo(x(gens[k]), y(base[k]));
    ctx.closePath();
    ctx.fillStyle = strategyColor(i);
    ctx.fill();
    top.forEach((v, k) => { base[k] = v; });
  }
  // Axes.
  const muted = themeColor("--muted");
  ctx.fillStyle = muted; ctx.font = `12px ${CANVAS_FONT}`;
  ctx.textAlign = "right"; ctx.textBaseline = "middle";
  for (const v of [0, 0.25, 0.5, 0.75, 1]) ctx.fillText(`${v * 100}%`, L.pad.l - 6, y(v));
  ctx.textAlign = "center"; ctx.textBaseline = "top";
  for (const g of [0, Math.round(G / 2), G]) ctx.fillText(String(g), x(g), L.H - L.pad.b + 8);
  ctx.fillText("generation", L.pad.l + L.pw / 2, L.H - 12);
  if (evo.hoverGen >= 0) {
    ctx.strokeStyle = themeColor("--text"); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(Math.round(x(evo.hoverGen)) + 0.5, L.pad.t); ctx.lineTo(Math.round(x(evo.hoverGen)) + 0.5, L.pad.t + L.ph); ctx.stroke();
  }
}
function onEvoHover(e) {
  const r = evo.result;
  if (!r) return;
  const L = evoLayout();
  const mx = e.clientX - $("evoChart").getBoundingClientRect().left;
  const g = Math.max(0, Math.min(r.generations, Math.round(((mx - L.pad.l) / L.pw) * r.generations)));
  evo.hoverGen = g;
  const top = r.names.map((n, i) => [n, r.history[g][i]]).sort((a, b) => b[1] - a[1]).filter(([, v]) => v >= 0.001).slice(0, 5);
  $("evoInfo").textContent = `Generation ${g}: ` + top.map(([n, v]) => `${n} ${(100 * v).toFixed(1)}%`).join(" · ");
  drawEvolution();
}

// ---- Population mix ----------------------------------------------------------------------
function mixCopiesFor(name) { return evo.mixCopies[name] === undefined ? 1 : evo.mixCopies[name]; }
function buildMixInputs() {
  const box = $("mixInputs");
  box.replaceChildren();
  for (const st of selectedStrategies()) {
    const input = el("input", { type: "number", min: "0", max: "1000", step: "1", value: String(mixCopiesFor(st.name)), "aria-label": `Copies of ${st.name}` });
    input.addEventListener("input", () => { evo.mixCopies[st.name] = readNumberFrom(input); });
    box.append(el("label", null, el("span", { text: st.name }), input));
  }
}
function readNumberFrom(input) { const raw = input.value.trim(); return raw === "" ? NaN : Number(raw); }
function setAllCopies(v) {
  for (const st of selectedStrategies()) evo.mixCopies[st.name] = v;
  buildMixInputs();
}
function startMix() {
  withTable("mixStatus", table => {
    const copies = table.names.map(n => mixCopiesFor(n));
    const bad = table.names.filter((n, i) => !Number.isInteger(copies[i]) || copies[i] < 0 || copies[i] > 1000);
    const err = bad.length ? `Copies must be whole numbers from 0 to 1000 (check ${bad.slice(0, 3).join(", ")}).`
      : copies.reduce((a, b) => a + b, 0) < 2 ? "The population needs at least 2 players." : "";
    document.querySelector('[data-err="mix"]').textContent = err;
    if (err) return;
    const res = populationMix(table, copies);
    const equal = populationMix(table, table.names.map(() => 1));
    const equalRank = new Map(equal.rows.map(r => [r.name, r.rank]));
    const tbl = el("table", null, el("tr", null, el("th", { text: "Rank" }), el("th", { class: "l", text: "Strategy" }), el("th", { text: "Copies" }),
      el("th", { text: "Expected score per game" }), el("th", { text: "Per round" }), el("th", { text: "Rank with 1 copy each", title: "Its rank when every selected strategy has exactly one copy" })));
    for (const r of res.rows) {
      const before = equalRank.get(r.name), diff = before - r.rank;
      tbl.append(el("tr", null, el("td", { text: String(r.rank) }),
        el("td", { class: "l" }, el("span", { class: "sw", style: `background:${strategyColor(table.names.indexOf(r.name))};margin-right:8px` }), r.name),
        el("td", { text: String(r.copies) }), el("td", { text: r.perGame.toFixed(1) }), el("td", { text: r.perRound.toFixed(3) }),
        el("td", null, String(before), diff ? el("span", { class: diff > 0 ? "up" : "down", text: diff > 0 ? `  ▲${diff}` : `  ▼${-diff}` }) : null)));
    }
    $("mixStatus").textContent = `${res.players} players.`;
    $("mixResults").replaceChildren(tbl);
  });
}

// ---- Spatial grid ---------------------------------------------------------------------------
function resetGrid() {
  stopGrid();
  withTable("gridStatus", table => {
    const size = +$("gridSize").value;
    evo.grid = { table, size, cells: makeGrid(size, table.names.length, table.settings.seed), gen: 0, changed: null, stable: false, cycle: 0, recent: [] };
    drawGrid();
  });
}
function stepGrid() {
  const g = evo.grid;
  if (!g) return false;
  const r = gridStep(g.cells, g.size, g.table);
  g.cells = r.cells; g.gen++; g.changed = r.changed; g.stable = r.changed === 0;
  // A pattern that repeats (e.g. a few cells flipping back and forth) also ends play.
  const key = g.cells.join(",");
  const back = g.recent.lastIndexOf(key);
  g.cycle = !g.stable && back >= 0 ? g.recent.length - back : 0;
  g.recent.push(key);
  if (g.recent.length > 12) g.recent.shift();
  drawGrid();
  return !g.stable && !g.cycle;
}
function playGrid() {
  if (evo.timer) { stopGrid(); return; }
  if (!evo.grid) { resetGrid(); return; }
  $("gridPlay").textContent = "Pause";
  const tick = () => {
    if (document.querySelector('.view[data-page="evolution"]').hidden) { stopGrid(); return; }
    if (!stepGrid()) { stopGrid(); return; }
    evo.timer = setTimeout(tick, +$("gridSpeed").value);
  };
  evo.timer = setTimeout(tick, 0);
}
function stopGrid() {
  if (evo.timer) clearTimeout(evo.timer);
  evo.timer = null;
  $("gridPlay").textContent = "Play";
}
function gridPixelSize() {
  const g = evo.grid;
  const avail = Math.min(560, Math.max(200, $("gridCanvas").parentElement.clientWidth - 2));
  return Math.max(2, Math.floor(avail / g.size));
}
function drawGrid() {
  const g = evo.grid;
  if (!g) return;
  const px = gridPixelSize(), side = px * g.size;
  const cv = $("gridCanvas"), dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(side * dpr); cv.height = Math.round(side * dpr);
  cv.style.width = side + "px"; cv.style.height = side + "px";
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const colors = g.table.names.map((_, i) => strategyColor(i));
  for (let y = 0; y < g.size; y++) for (let x = 0; x < g.size; x++) {
    ctx.fillStyle = colors[g.cells[y * g.size + x]];
    ctx.fillRect(x * px, y * px, px, px);
  }
  const counts = gridCounts(g.cells, g.table.names.length), total = g.size * g.size;
  const rows = g.table.names.map((n, i) => ({ n, i, c: counts[i] })).sort((a, b) => b.c - a.c || (a.n < b.n ? -1 : 1));
  const alive = rows.filter(r => r.c > 0).length;
  $("gridLegend").replaceChildren(...rows.map(r => el("div", { class: "row" + (r.c ? "" : " muted") },
    el("span", { class: "sw" + (r.c ? "" : " dim"), style: `background:${colors[r.i]}` }), r.n,
    el("span", { class: "num", text: r.c ? `${r.c} (${((100 * r.c) / total).toFixed(1)}%)` : "gone" }))));
  $("gridStatus").textContent = `Generation ${g.gen} · ${alive} strateg${alive === 1 ? "y" : "ies"} left` +
    (g.changed === null ? "" : g.stable ? " · stable (nothing changes any more)"
      : g.cycle ? ` · repeating every ${g.cycle} generations (${g.changed} cells keep flipping)` : ` · ${g.changed} cells changed`);
}
function onGridHover(e) {
  const g = evo.grid;
  if (!g) return;
  const rect = $("gridCanvas").getBoundingClientRect(), px = gridPixelSize();
  const x = Math.floor((e.clientX - rect.left) / px), y = Math.floor((e.clientY - rect.top) / px);
  if (x < 0 || y < 0 || x >= g.size || y >= g.size) return;
  const s = g.cells[y * g.size + x];
  const score = gridScores(g.cells, g.size, g.table)[y * g.size + x];
  $("gridInfo").textContent = `Cell (${x + 1}, ${y + 1}): ${g.table.names[s]} · score against its 8 neighbours ${score.toFixed(0)}`;
}

registerPage({
  id: "evolution",
  label: "Evolution",
  init() {
    setupTabs("evo", tab => {
      if (tab === "evolution") drawEvolution();
      if (tab === "grid") { if (!evo.grid) resetGrid(); else drawGrid(); }
      if (tab === "mix") buildMixInputs();
    });
    $("evoRun").addEventListener("click", startEvolution);
    $("evoChart").addEventListener("mousemove", onEvoHover);
    $("evoChart").addEventListener("mouseleave", () => { evo.hoverGen = -1; $("evoInfo").textContent = "Hover over the chart to read the shares."; drawEvolution(); });
    $("evoAnyway").addEventListener("click", () => { $("evoBig").hidden = true; const p = evo.pending; evo.pending = null; if (p) p(); });
    $("evoBigCancel").addEventListener("click", () => { $("evoBig").hidden = true; evo.pending = null; });
    $("mixOnes").addEventListener("click", () => setAllCopies(1));
    $("mixZeros").addEventListener("click", () => setAllCopies(0));
    $("mixRun").addEventListener("click", startMix);
    $("gridReset").addEventListener("click", resetGrid);
    $("gridStepBtn").addEventListener("click", () => { stopGrid(); if (evo.grid) stepGrid(); else resetGrid(); });
    $("gridPlay").addEventListener("click", playGrid);
    $("gridSize").addEventListener("change", resetGrid);
    $("gridCanvas").addEventListener("mousemove", onGridHover);
    window.addEventListener("resize", () => { drawEvolution(); drawGrid(); });
  },
  onShow() { drawEvolution(); drawGrid(); },
  onSettingsChange() {
    // New settings mean new scores: forget the cached table (the grid keeps its own until "New grid").
    evo.table = null; evo.key = null;
    $("evoBig").hidden = true;
    if (!document.querySelector('.view[data-page="evolution"]').hidden && !$("mixInputs").closest("[data-panel]").hidden) buildMixInputs();
  },
});
