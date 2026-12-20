"use strict";

/* =====================================================================
 * UI page: Sweep — one tournament per value of a setting (see sweep.js),
 * yielding to the browser between values so progress shows and Cancel
 * works. Shows a rank table and a line chart of points per round for the
 * strategies ticked under it. With a second setting it draws a map instead:
 * one tournament per combination, coloured by winner or by one strategy's rank.
 * ===================================================================== */
// Runs one tournament per value (see sweep.js), yielding to the browser between
// values so progress shows and Cancel works. Shows a rank table and a line chart
// of points per round for the strategies ticked under it.
const sweepUi = { result: null, map: null, strategies: null, run: null, sortIndex: -1, picked: new Set(), hover: null };

function setupSweepForm() {
  const sel = $("sweepParam");
  for (const [key, p] of Object.entries(SWEEP_PARAMS)) sel.append(el("option", { value: key, text: p.label }));
  sel.value = "noise";
  $("sweepValues").value = SWEEP_PARAMS.noise.defaults;
  const sel2 = $("sweepParam2");
  sel2.append(el("option", { value: "none", text: "None (one setting)" }));
  for (const [key, p] of Object.entries(SWEEP_PARAMS)) sel2.append(el("option", { value: key, text: p.label }));
  sel2.value = "none";
}
// Validates one list of values against the shared settings; returns
// { values, errors, own } where "own" leaves out problems already shown in the settings bar.
function checkSweepValues(form, param, text) {
  const parsed = parseSweepValues(param, text);
  const errors = parsed.error ? [parsed.error] : validateSweep(form.settings, form.strategies, { param, values: parsed.values });
  const shownAbove = new Set(form.errors.filter(e => e.field !== param).map(e => e.message));
  const own = errors.filter(m => !shownAbove.has(m));
  return { values: parsed.values, errors, own, sharedProblem: own.length < errors.length };
}
// Validates the shared settings and the sweep values; shows messages and the estimate.
function checkSweepForm(form = checkForm()) {
  const { settings, strategies } = form;
  const param = $("sweepParam").value, param2 = $("sweepParam2").value;
  const twoD = param2 !== "none";
  $("sweepValues2Field").hidden = !twoD;
  const a = checkSweepValues(form, param, $("sweepValues").value);
  const b = twoD ? checkSweepValues(form, param2, $("sweepValues2").value) : { values: [], errors: [], own: [], sharedProblem: false };
  const same = twoD && param2 === param ? ["Pick two different settings."] : [];
  const note = a.sharedProblem || b.sharedProblem ? "Fix the shared settings first." : "";
  document.querySelector('[data-err="sweepValues"]').textContent = [...a.own, ...same, note].filter(Boolean).join(" ");
  document.querySelector('[data-err="sweepValues2"]').textContent = b.own.filter(m => !a.own.includes(m)).join(" ");
  const errors = [...new Set([...a.errors, ...b.errors, ...same])];
  const spec = twoD ? { param, values: a.values, param2, values2: b.values } : { param, values: a.values };
  let estimate = "";
  if (!errors.length) {
    const rounds = twoD ? estimateSweep2DRounds(settings, strategies.length, spec) : estimateSweepRounds(settings, strategies.length, spec);
    const n = twoD ? spec.values.length * spec.values2.length : spec.values.length;
    estimate = `About ${rounds.toLocaleString("en-US")} rounds in ${n} tournament${n === 1 ? "" : "s"}.`;
  }
  $("sweepEstimate").textContent = estimate;
  return { settings, strategies, spec, errors, twoD };
}
function startSweep(force) {
  showError("");
  const { settings, strategies, spec, errors, twoD } = checkSweepForm();
  if (errors.length) { $("sweepStatus").textContent = "Fix the problems marked in red."; revealErrors(validateSettings(settings, strategies).filter(e => e.field !== spec.param)); return; }
  const est = twoD ? estimateSweep2DRounds(settings, strategies.length, spec) : estimateSweepRounds(settings, strategies.length, spec);
  if (!force && est > LIMITS.largeRunRounds) {
    $("sweepBigMsg").textContent = `This sweep is estimated at ${est.toLocaleString("en-US")} rounds (more than ${LIMITS.largeRunRounds.toLocaleString("en-US")}). The page updates between values, but each tournament still freezes it while it runs.`;
    $("sweepBig").hidden = false;
    return;
  }
  $("sweepBig").hidden = true;
  if (twoD) { startMap(settings, strategies, spec); return; }
  const n = spec.values.length, show = SWEEP_PARAMS[spec.param].show;
  const run = { cancelled: false, points: [], t0: performance.now() };
  sweepUi.run = run;
  setBusy(true);
  $("sweepCancel").hidden = false;
  const finish = (msg, render) => {
    sweepUi.run = null;
    setBusy(false);
    $("sweepCancel").hidden = true;
    $("sweepStatus").textContent = msg;
    if (render && run.points.length) renderSweep(finishSweep(settings, spec, run.points), strategies);
  };
  const step = () => {
    if (run.cancelled) return finish(`Cancelled after ${run.points.length} of ${n} values.`, true);
    $("sweepStatus").textContent = `Running ${run.points.length + 1} of ${n} (${show(spec.values[run.points.length])})…`;
    setTimeout(() => {
      if (run.cancelled) return finish(`Cancelled after ${run.points.length} of ${n} values.`, true);
      try {
        run.points.push(runSweepPoint(settings, strategies, spec, run.points.length));
      } catch (e) {
        console.error(e);
        finish("Failed.", false);
        showError(`Sweep stopped at ${show(spec.values[run.points.length])}. ` + errorText(e));
        return;
      }
      if (run.points.length < n) { step(); return; }
      const ms = performance.now() - run.t0;
      const rounds = run.points.reduce((s, pt) => s + pt.totalRounds, 0);
      finish(`Done in ${fmtMs(ms)} (${n} tournaments, ${rounds.toLocaleString("en-US")} rounds).`, true);
    }, 30);
  };
  step();
}

function renderSweep(res, strategies) {
  $("mapResults").hidden = true;
  sweepUi.result = res;
  sweepUi.strategies = strategies;
  sweepUi.sortIndex = -1;
  sweepUi.hover = null;
  sweepUi.picked = new Set(res.summary.slice(0, 5).map(s => s.name));
  $("chartInfo").textContent = "Hover over the chart to read values.";
  $("sweepResults").hidden = false;
  $("sweepTitle").textContent = `Sweep results: ${res.paramLabel}` +
    (res.complete ? "" : ` (cancelled; ${res.values.length} of ${res.requestedValues.length} values)`);
  const b = res.baseSettings, p = res.param;
  const pay = ["R", "P", "T", "S"].filter(k => p !== "payoffs." + k).map(k => `${k} = ${b.payoffs[k]}`).join(", ");
  const parts = [
    pay && `Payoffs: ${pay}`,
    p !== "rounds" && `Rounds per game: ${b.rounds}`,
    p !== "lengthMode" && `Match length: ${b.lengthMode}`,
    p !== "noise" && `Noise: ${fmtNoise(b.noise)}`,
    p !== "noiseMode" && `Noise applies to: ${b.noiseMode === "both" ? "both players" : "one side"}`,
    p !== "repetitions" && `Repetitions: ${b.repetitions}`,
    `Seed: "${b.seed}"`, `Self-play: ${b.selfPlay ? "on" : "off"}`, `${b.strategies.length} strategies`,
  ].filter(Boolean);
  $("sweepSummary").replaceChildren(el("p", { text: `Varied: ${res.paramLabel} = ${res.points.map(pt => pt.label).join(", ")}. Same seed for every value. Other settings: ${parts.join(" · ")}.` }));
  renderSweepTable();
  renderChartPicker();
  drawSweepChart();
}

function sweepStat(i, name) { return sweepUi.result.points[i].strategies.find(s => s.name === name); }

function renderSweepTable() {
  const res = sweepUi.result, n = res.summary.length;
  const rows = res.summary.slice();
  if (sweepUi.sortIndex >= 0) rows.sort((x, y) => sweepStat(sweepUi.sortIndex, x.name).rank - sweepStat(sweepUi.sortIndex, y.name).rank || x.averageRank - y.averageRank);
  const sortBy = i => () => { sweepUi.sortIndex = i; renderSweepTable(); };
  const head = el("tr", null,
    el("th", { class: "l", text: "Strategy" }),
    el("th", { class: "sortable", text: "Avg rank" + (sweepUi.sortIndex < 0 ? " ▲" : ""), title: "Sort by average rank", onclick: sortBy(-1) }));
  res.points.forEach((pt, i) => {
    head.append(el("th", { class: "sweep-col" },
      el("span", { class: "sortable", text: pt.label + (sweepUi.sortIndex === i ? " ▲" : ""), title: `Sort by rank at ${pt.label}`, onclick: sortBy(i) }),
      el("br"),
      el("span", { class: "link small", text: "View", title: `Run the ${pt.label} tournament in full`, onclick: () => viewSweepPoint(i) })));
  });
  const tbl = el("table", null, head);
  for (const row of rows) {
    const tr = el("tr", null, el("td", { class: "l", text: row.name }), el("td", { text: row.averageRank.toFixed(1) }));
    res.points.forEach((pt, i) => {
      const s = sweepStat(i, row.name);
      tr.append(el("td", { class: "rankcell", text: `${s.rank} · ${s.avgPointsPerRound.toFixed(2)}`, style: `background:${heat(-s.rank, -n, -1)}`,
        title: `${row.name} at ${pt.label}: rank ${s.rank} of ${n}, ${s.avgPointsPerRound.toFixed(3)} points per round` }));
    });
    tbl.append(tr);
  }
  $("sweepTable").replaceChildren(tbl);
}

// Re-runs one value's tournament in full and shows it on the Tournament page.
function viewSweepPoint(i) {
  const pt = sweepUi.result.points[i];
  showError("");
  setBusy(true);
  $("sweepStatus").textContent = `Running the ${pt.label} tournament...`;
  setTimeout(() => {
    try {
      const results = runTournament(pt.settings, sweepUi.strategies);
      renderResults(results);
      $("sweepStatus").textContent = "";
      $("status").textContent = `Showing the ${pt.label} tournament from the sweep (its settings are listed under Results).`;
      goTo("tournament");
      setTimeout(() => $("resultsSection").scrollIntoView({ block: "start" }), 50);
    } catch (e) {
      console.error(e);
      $("sweepStatus").textContent = "Failed.";
      showError(errorText(e));
    }
    setBusy(false);
  }, 30);
}

// Series colour and dash for the strategy at position idx in the summary.
function seriesStyle(idx) {
  return { color: themeColor(`--series-${(idx % 10) + 1}`), dash: idx >= 10 ? [6, 4] : [] };
}
function renderChartPicker() {
  const res = sweepUi.result;
  const box = $("chartPicker");
  box.replaceChildren();
  res.summary.forEach((row, idx) => {
    const st = seriesStyle(idx);
    const cb = el("input", { type: "checkbox" });
    cb.checked = sweepUi.picked.has(row.name);
    cb.addEventListener("change", () => {
      if (cb.checked) sweepUi.picked.add(row.name); else sweepUi.picked.delete(row.name);
      drawSweepChart();
    });
    const sw = el("span", { class: "line-sw", style: st.dash.length
      ? `background: repeating-linear-gradient(90deg, ${st.color} 0 5px, transparent 5px 8px)` : `background:${st.color}` });
    box.append(el("label", null, cb, sw, row.name));
  });
}
function setPicked(names) {
  sweepUi.picked = new Set(names);
  renderChartPicker();
  drawSweepChart();
}

function chartLayout() {
  const res = sweepUi.result;
  const W = Math.max(200, $("chartWrap").clientWidth), H = 320;
  const pad = { l: 52, r: 20, t: 14, b: 40 };
  const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b, k = res.points.length;
  const x = i => pad.l + (k === 1 ? pw / 2 : (i * pw) / (k - 1));
  const series = res.summary.map((row, idx) => ({ row, idx })).filter(s => sweepUi.picked.has(s.row.name));
  let lo = Infinity, hi = -Infinity;
  for (const s of series) for (let i = 0; i < k; i++) { const v = sweepStat(i, s.row.name).avgPointsPerRound; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (!series.length) { lo = 0; hi = 1; }
  if (hi - lo < 0.05) { lo -= 0.05; hi += 0.05; }
  const span = hi - lo;
  const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5].find(s => span / s <= 6) || 10;
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  const y = v => pad.t + ph - ((v - lo) / (hi - lo)) * ph;
  return { W, H, pad, pw, ph, k, x, y, lo, hi, step, series };
}
function drawSweepChart() {
  const res = sweepUi.result;
  if (!res || $("sweepResults").hidden) return;
  const L = chartLayout();
  const cv = $("sweepChart"), dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(L.W * dpr); cv.height = Math.round(L.H * dpr);
  cv.style.width = L.W + "px"; cv.style.height = L.H + "px";
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, L.W, L.H);
  const muted = themeColor("--muted"), grid = themeColor("--border");
  ctx.font = "11px system-ui, sans-serif";
  ctx.lineWidth = 1;
  // Y grid and labels.
  ctx.textAlign = "right"; ctx.textBaseline = "middle";
  for (let v = L.lo; v <= L.hi + 1e-9; v += L.step) {
    const yy = Math.round(L.y(v)) + 0.5;
    ctx.strokeStyle = grid; ctx.beginPath(); ctx.moveTo(L.pad.l, yy); ctx.lineTo(L.W - L.pad.r, yy); ctx.stroke();
    ctx.fillStyle = muted; ctx.fillText(v.toFixed(L.step < 0.1 ? 2 : L.step < 1 ? 1 : 0), L.pad.l - 8, yy);
  }
  // X labels.
  ctx.textAlign = "center"; ctx.textBaseline = "top";
  res.points.forEach((pt, i) => { ctx.fillStyle = muted; ctx.fillText(pt.label, L.x(i), L.H - L.pad.b + 10); });
  ctx.save(); ctx.translate(14, L.pad.t + L.ph / 2); ctx.rotate(-Math.PI / 2); ctx.textBaseline = "middle";
  ctx.fillText("points per round", 0, 0); ctx.restore();
  if (!L.series.length) {
    ctx.fillStyle = muted; ctx.textBaseline = "middle";
    ctx.fillText("Tick strategies above to plot them.", L.pad.l + L.pw / 2, L.pad.t + L.ph / 2);
    return;
  }
  // Lines and points.
  for (const s of L.series) {
    const st = seriesStyle(s.idx);
    const hovered = sweepUi.hover && sweepUi.hover.name === s.row.name;
    ctx.strokeStyle = st.color; ctx.fillStyle = st.color;
    ctx.lineWidth = hovered ? 3 : 2; ctx.setLineDash(st.dash);
    ctx.beginPath();
    for (let i = 0; i < L.k; i++) {
      const px = L.x(i), py = L.y(sweepStat(i, s.row.name).avgPointsPerRound);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke(); ctx.setLineDash([]);
    for (let i = 0; i < L.k; i++) {
      ctx.beginPath();
      ctx.arc(L.x(i), L.y(sweepStat(i, s.row.name).avgPointsPerRound), hovered && sweepUi.hover.i === i ? 5 : 3, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
}
function onChartHover(e) {
  const res = sweepUi.result;
  if (!res) return;
  const L = chartLayout();
  const rect = $("sweepChart").getBoundingClientRect();
  const mx = e.clientX - rect.left, my = e.clientY - rect.top;
  let i = 0;
  for (let j = 1; j < L.k; j++) if (Math.abs(L.x(j) - mx) < Math.abs(L.x(i) - mx)) i = j;
  let best = null;
  for (const s of L.series) {
    const d = Math.abs(L.y(sweepStat(i, s.row.name).avgPointsPerRound) - my);
    if (!best || d < best.d) best = { d, name: s.row.name };
  }
  sweepUi.hover = best ? { i, name: best.name } : null;
  if (best) {
    const st = sweepStat(i, best.name);
    $("chartInfo").textContent = `${best.name} at ${res.points[i].label}: ${st.avgPointsPerRound.toFixed(3)} points per round (rank ${st.rank} of ${res.summary.length})`;
  }
  drawSweepChart();
}

function sweepCsv(res) {
  const head = ["strategy", "average_rank"];
  for (const pt of res.points) head.push(`rank ${pt.label}`, `points_per_round ${pt.label}`);
  const lines = [head.map(csvCell).join(",")];
  for (const row of res.summary) {
    const cells = [row.name, row.averageRank];
    res.points.forEach((pt, i) => { const s = sweepStat(i, row.name); cells.push(s.rank, s.avgPointsPerRound); });
    lines.push(cells.map(csvCell).join(","));
  }
  return lines.join("\n") + "\n";
}
function sweepFilename(ext) {
  const r = sweepUi.result;
  return `ipd-sweep-${safeSeed(r.param)}-seed-${safeSeed(r.baseSettings.seed)}.${ext}`;
}

registerPage({
  id: "sweep",
  label: "Sweep",
  init() {
    setupSweepForm();
    $("sweepParam").addEventListener("change", () => { $("sweepValues").value = SWEEP_PARAMS[$("sweepParam").value].defaults; checkSweepForm(); });
    $("sweepValues").addEventListener("input", () => checkSweepForm());
    $("sweepParam2").addEventListener("change", () => {
      const p2 = $("sweepParam2").value;
      if (p2 !== "none") $("sweepValues2").value = SWEEP_PARAMS[p2].defaults;
      checkSweepForm();
    });
    $("sweepValues2").addEventListener("input", () => checkSweepForm());
    $("mapColour").addEventListener("change", drawMap);
    $("mapCsv").addEventListener("click", () => sweepUi.map && download(`ipd-map-${safeSeed(sweepUi.map.param)}-${safeSeed(sweepUi.map.param2)}-seed-${safeSeed(sweepUi.map.baseSettings.seed)}.csv`, "text/csv", mapCsv(sweepUi.map)));
    $("mapJson").addEventListener("click", () => sweepUi.map && download(`ipd-map-${safeSeed(sweepUi.map.param)}-${safeSeed(sweepUi.map.param2)}-seed-${safeSeed(sweepUi.map.baseSettings.seed)}.json`, "application/json", JSON.stringify(sweepUi.map)));
    $("sweepBtn").addEventListener("click", () => startSweep(false));
    $("sweepAnyway").addEventListener("click", () => startSweep(true));
    $("sweepBigCancel").addEventListener("click", () => { $("sweepBig").hidden = true; });
    $("sweepCancel").addEventListener("click", () => { if (sweepUi.run) { sweepUi.run.cancelled = true; $("sweepStatus").textContent = "Cancelling after the current value…"; } });
    $("chartTop").addEventListener("click", () => setPicked(sweepUi.result.summary.slice(0, 5).map(r => r.name)));
    $("chartNone").addEventListener("click", () => setPicked([]));
    $("sweepChart").addEventListener("mousemove", onChartHover);
    $("sweepChart").addEventListener("mouseleave", () => { sweepUi.hover = null; $("chartInfo").textContent = "Hover over the chart to read values."; drawSweepChart(); });
    $("sweepCsv").addEventListener("click", () => sweepUi.result && download(sweepFilename("csv"), "text/csv", sweepCsv(sweepUi.result)));
    $("sweepJson").addEventListener("click", () => sweepUi.result && download(sweepFilename("json"), "application/json", JSON.stringify(sweepUi.result)));
    window.addEventListener("resize", drawSweepChart);
  },
  onShow() { drawSweepChart(); },
  onSettingsChange(form) { $("sweepBig").hidden = true; checkSweepForm(form); },
});

// ---- Two-setting map ---------------------------------------------------------------------
function startMap(settings, strategies, spec) {
  const total = spec.values.length * spec.values2.length;
  const run = { cancelled: false, cells: [], t0: performance.now() };
  sweepUi.run = run;
  setBusy(true);
  $("sweepCancel").hidden = false;
  const finish = (msg, render) => {
    sweepUi.run = null;
    setBusy(false);
    $("sweepCancel").hidden = true;
    $("sweepStatus").textContent = msg;
    if (render && run.cells.length) renderMap(finishSweep2D(settings, spec, run.cells), strategies);
  };
  const step = () => {
    if (run.cancelled) return finish(`Cancelled after ${run.cells.length} of ${total} cells.`, true);
    $("sweepStatus").textContent = `Running ${run.cells.length + 1} of ${total}…`;
    setTimeout(() => {
      if (run.cancelled) return finish(`Cancelled after ${run.cells.length} of ${total} cells.`, true);
      const k = run.cells.length, i = k % spec.values.length, j = Math.floor(k / spec.values.length);
      try {
        run.cells.push(runSweepCell(settings, strategies, spec, i, j));
      } catch (e) {
        console.error(e);
        finish("Failed.", false);
        showError(`Map stopped at ${SWEEP_PARAMS[spec.param].show(spec.values[i])}, ${SWEEP_PARAMS[spec.param2].show(spec.values2[j])}. ` + errorText(e));
        return;
      }
      if (run.cells.length < total) { step(); return; }
      finish(`Done in ${fmtMs(performance.now() - run.t0)} (${total} tournaments).`, true);
    }, 30);
  };
  step();
}

// Colour for a winning strategy: by its position in the winners list.
function winnerColor(name) {
  const idx = sweepUi.map.winners.findIndex(w => w.name === name);
  return idx < 0 ? "transparent" : themeColor(`--series-${(idx % 10) + 1}`);
}
function renderMap(res, strategies) {
  $("sweepResults").hidden = true;
  sweepUi.map = res;
  sweepUi.strategies = strategies;
  $("mapResults").hidden = false;
  const total = res.values.length * res.values2.length;
  const done = res.grid.flat().filter(Boolean).length;
  $("mapTitle").textContent = `Map: ${res.paramLabel} × ${res.param2Label}` + (res.complete ? "" : ` (cancelled; ${done} of ${total} cells)`);
  const b = res.baseSettings;
  $("mapSummary").replaceChildren(el("p", { text: `Other settings: ${settingsParts(b, b.strategies.length).join(" · ")}. Same seed for every cell.` }));
  const sel = $("mapColour"), keep = sel.value;
  sel.replaceChildren(el("option", { value: "winner", text: "Winner" }));
  for (const n of b.strategies) sel.append(el("option", { value: "rank:" + n, text: `Rank of ${n}` }));
  sel.value = [...sel.options].some(o => o.value === keep) ? keep : "winner";
  drawMap();
}
function drawMap() {
  const res = sweepUi.map;
  if (!res) return;
  const mode = $("mapColour").value;
  const nStrat = res.baseSettings.strategies.length;
  const head = el("tr", null, el("th", { class: "l corner", text: `${res.param2Label} ↓  ${res.paramLabel} →` }));
  for (const lab of res.labels) head.append(el("th", { text: lab }));
  const tbl = el("table", { class: "map" }, head);
  res.grid.forEach((row, j) => {
    const tr = el("tr", null, el("th", { class: "l", text: res.labels2[j] }));
    row.forEach((cell, i) => {
      if (!cell) { tr.append(el("td", { class: "mapcell empty", text: "—" })); return; }
      const top = cell.strategies.slice(0, 3).map(st => `${st.rank}. ${st.name} (${st.avgPointsPerRound.toFixed(3)})`).join("\n");
      const where = `${res.labels[i]}, ${res.labels2[j]}`;
      let td;
      if (mode === "winner") {
        const winners = cell.strategies.filter(st => st.rank === 1).map(st => st.name);
        td = el("td", { class: "mapcell", style: `background:${winnerColor(winners[0])}`, title: `${where}\n${top}` },
          el("span", { text: winners[0] + (winners.length > 1 ? ` +${winners.length - 1}` : "") }));
      } else {
        const name = mode.slice(5), st = cell.strategies.find(x => x.name === name);
        td = el("td", { class: "mapcell rank", style: `background:${heat(-st.rank, -nStrat, -1)}`,
          title: `${where}\n${name}: rank ${st.rank}, ${st.avgPointsPerRound.toFixed(3)} points per round\n\nTop 3:\n${top}` },
          el("span", { text: `${st.rank} · ${st.avgPointsPerRound.toFixed(2)}` }));
      }
      td.addEventListener("click", () => viewMapCell(cell));
      tr.append(td);
    });
    tbl.append(tr);
  });
  $("mapTable").replaceChildren(tbl);
  const legend = $("mapLegend");
  legend.replaceChildren();
  if (mode === "winner") {
    for (const w of res.winners) {
      legend.append(el("span", { class: "legend-item" }, el("span", { class: "sw", style: `background:${winnerColor(w.name)}` }),
        `${w.name} (${w.cellsWon} cell${w.cellsWon === 1 ? "" : "s"})`));
    }
  } else legend.append(el("span", { class: "muted", text: "Green = high rank, red = low rank." }));
}
function viewMapCell(cell) {
  showError("");
  setBusy(true);
  $("sweepStatus").textContent = "Running that tournament...";
  setTimeout(() => {
    try {
      renderResults(runTournament(cell.settings, sweepUi.strategies));
      $("sweepStatus").textContent = "";
      $("status").textContent = "Showing a tournament from the map (its settings are listed under Results).";
      goTo("tournament");
      setTimeout(() => $("resultsSection").scrollIntoView({ block: "start" }), 50);
    } catch (e) {
      console.error(e);
      $("sweepStatus").textContent = "Failed.";
      showError(errorText(e));
    }
    setBusy(false);
  }, 30);
}
function mapCsv(res) {
  const lines = [[res.paramLabel, res.param2Label, "strategy", "rank", "points_per_round", "points_per_game"].map(csvCell).join(",")];
  res.grid.forEach((row, j) => row.forEach((cell, i) => {
    if (!cell) return;
    for (const st of cell.strategies) lines.push([res.values[i], res.values2[j], st.name, st.rank, st.avgPointsPerRound, st.avgPointsPerGame].map(csvCell).join(","));
  }));
  return lines.join("\n") + "\n";
}
