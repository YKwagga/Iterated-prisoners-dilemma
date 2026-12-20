"use strict";

/* =====================================================================
 * UI page: Matchup — many games between two strategies (analysis.js),
 * using the shared settings. Games run in chunks of 100 with progress and
 * Cancel between chunks; results show win/draw/loss shares, average scores
 * and a histogram of the score difference per game.
 * ===================================================================== */
const mUi = { run: null, result: null, bins: null, hover: -1 };

function fillMatchupOptions() {
  for (const [id, fallback] of [["mA", "Tit for Tat"], ["mB", "Random"]]) {
    const sel = $(id), keep = sel.value || fallback;
    sel.replaceChildren();
    for (const st of allStrategies()) sel.append(el("option", { value: st.name, text: st.name }));
    sel.value = allStrategies().some(s => s.name === keep) ? keep : allStrategies()[0].name;
  }
}
function setupMatchupForm() { fillMatchupOptions(); }
function matchupSpec() {
  const find = name => allStrategies().find(st => st.name === name);
  return { a: find($("mA").value), b: find($("mB").value), games: readNumber("mGames") };
}
function checkMatchupForm(form = checkForm()) {
  const spec = matchupSpec();
  const errors = validateMatchup(form.settings, spec);
  // Problems with the shared settings are already shown in the settings bar.
  const shared = new Set(form.errors.map(e => e.message));
  const own = errors.filter(m => !shared.has(m));
  document.querySelector('[data-err="matchup"]').textContent =
    own.join(" ") + (own.length < errors.length ? (own.length ? " " : "") + "Fix the shared settings first." : "");
  $("mEstimate").textContent = errors.length ? "" : `About ${estimateMatchupRounds(form.settings, spec).toLocaleString("en-US")} rounds.`;
  return { settings: form.settings, spec, errors };
}

function startMatchup(force) {
  showError("");
  const { settings, spec, errors } = checkMatchupForm();
  if (errors.length) {
    $("mStatus").textContent = "Fix the problems marked in red.";
    revealErrors(validateSettings(matchupSettings(settings, spec, 1), matchupStrategies(spec)).filter(e => e.field !== "repetitions"));
    return;
  }
  const est = estimateMatchupRounds(settings, spec);
  if (!force && est > LIMITS.largeRunRounds) {
    $("mBigMsg").textContent = `This matchup is estimated at ${est.toLocaleString("en-US")} rounds (more than ${LIMITS.largeRunRounds.toLocaleString("en-US")}). The page updates every 100 games.`;
    $("mBig").hidden = false;
    return;
  }
  $("mBig").hidden = true;
  const chunks = matchupChunkCount(spec);
  const run = { cancelled: false, games: [], chunk: 0, t0: performance.now() };
  mUi.run = run;
  setBusy(true);
  $("mCancel").hidden = chunks === 1;
  const finish = msg => {
    mUi.run = null;
    setBusy(false);
    $("mCancel").hidden = true;
    $("mStatus").textContent = msg;
    if (run.games.length) renderMatchup(finishMatchup(settings, spec, run.games));
  };
  const step = () => {
    if (run.cancelled) return finish(`Cancelled after ${run.chunk * MATCHUP_CHUNK} of ${spec.games} games.`);
    $("mStatus").textContent = `Running games ${run.chunk * MATCHUP_CHUNK + 1}–${Math.min(spec.games, (run.chunk + 1) * MATCHUP_CHUNK)} of ${spec.games}…`;
    setTimeout(() => {
      if (run.cancelled) return finish(`Cancelled after ${run.chunk * MATCHUP_CHUNK} of ${spec.games} games.`);
      try {
        run.games = run.games.concat(runMatchupChunk(settings, spec, run.chunk + 1));
        run.chunk++;
      } catch (e) {
        console.error(e);
        finish("Failed.");
        showError(errorText(e));
        return;
      }
      if (run.chunk < chunks) { step(); return; }
      finish(`Done in ${fmtMs(performance.now() - run.t0)} (${run.games.length.toLocaleString("en-US")} games).`);
    }, 20);
  };
  step();
}

function tile(label, value, sub) {
  return el("div", { class: "tile" }, el("div", { class: "tile-label", text: label }), el("div", { class: "tile-value", text: value }),
    sub ? el("div", { class: "tile-sub", text: sub }) : null);
}
function renderMatchup(res) {
  mUi.result = res;
  mUi.hover = -1;
  const o = res.overall, self = res.a === res.b;
  $("mResults").hidden = false;
  $("mTitle").textContent = `${res.a} vs ${res.b}${self ? " (self-play)" : ""}` + (o.games < res.requestedGames && !res.byOrientation ? ` (cancelled; ${o.games} of ${res.requestedGames} games)` : "");
  const parts = settingsParts(res.settings, 2);
  $("mSummary").replaceChildren(el("p", { text: `${o.games.toLocaleString("en-US")} games · ${[parts[0], parts[1], parts[2], parts[4]].join(" · ")}` }));
  const pct = x => `${((100 * x) / o.games).toFixed(1)}%`;
  const sd = s => `± ${s.sd.toFixed(1)} (spread)`;
  $("mTiles").replaceChildren(
    tile(`${self ? "Side A" : res.a} wins`, pct(o.wins), `${o.wins.toLocaleString("en-US")} games`),
    tile("Draws", pct(o.draws), `${o.draws.toLocaleString("en-US")} games`),
    tile(`${self ? "Side B" : res.b} wins`, pct(o.losses), `${o.losses.toLocaleString("en-US")} games`),
    tile(`${self ? "Side A" : res.a} score`, fmtNum(o.scoreA.mean, 1), `${sd(o.scoreA)} · ${o.pointsPerRoundA.toFixed(3)} per round`),
    tile(`${self ? "Side B" : res.b} score`, fmtNum(o.scoreB.mean, 1), `${sd(o.scoreB)} · ${o.pointsPerRoundB.toFixed(3)} per round`),
    tile("Difference (A − B)", fmtNum(o.difference.mean, 1), `range ${fmtNum(o.difference.min, 0)} to ${fmtNum(o.difference.max, 0)}`));
  if (res.byOrientation) {
    const row = (label, t) => el("tr", null, el("td", { class: "l", text: label }), el("td", { text: String(t.games) }),
      el("td", { text: `${((100 * t.wins) / t.games).toFixed(1)}%` }), el("td", { text: `${((100 * t.draws) / t.games).toFixed(1)}%` }),
      el("td", { text: `${((100 * t.losses) / t.games).toFixed(1)}%` }), el("td", { text: t.pointsPerRoundA.toFixed(3) }), el("td", { text: t.pointsPerRoundB.toFixed(3) }));
    $("mOrient").replaceChildren(el("h3", { text: "By who makes the errors", style: "margin-top:16px" }), el("table", null,
      el("tr", null, el("th", { class: "l", text: "Games where" }), el("th", { text: "Games" }), el("th", { text: `${res.a} wins` }),
        el("th", { text: "Draws" }), el("th", { text: `${res.b} wins` }), el("th", { text: `${res.a} per round` }), el("th", { text: `${res.b} per round` })),
      row(`${res.a} errs`, res.byOrientation.aErrs), row(`${res.b} errs`, res.byOrientation.bErrs)));
  } else $("mOrient").replaceChildren();
  mUi.bins = makeBins(res.differences);
  drawMatchupChart();
}

// Histogram bins for the score differences: about 30 bins with a "nice"
// width (whole numbers when every difference is whole).
function makeBins(values) {
  const lo = Math.min(...values), hi = Math.max(...values);
  const whole = values.every(Number.isInteger);
  let width = (hi - lo) / 30 || 1;
  const nice = [1, 2, 2.5, 5, 10];
  const mag = 10 ** Math.floor(Math.log10(width));
  width = nice.map(n => n * mag).find(w => w >= width) || 10 * mag;
  if (whole) width = Math.max(1, Math.round(width));
  const start = Math.floor(lo / width) * width;
  const count = Math.max(1, Math.floor((hi - start) / width) + 1);
  const bins = Array.from({ length: count }, (_, k) => ({ from: start + k * width, to: start + (k + 1) * width, n: 0 }));
  for (const v of values) bins[Math.min(count - 1, Math.floor((v - start) / width))].n++;
  return { bins, width, whole, total: values.length };
}
function binLabel(b, B) {
  return B.whole && B.width === 1 ? `${b.from}` : `${+b.from.toFixed(2)} to ${+(b.to - (B.whole ? 1 : 0)).toFixed(2)}`;
}
function matchupLayout() {
  const W = Math.max(240, $("mChartWrap").clientWidth), H = 240;
  const pad = { l: 44, r: 12, t: 10, b: 34 };
  const B = mUi.bins, n = B.bins.length;
  const bw = (W - pad.l - pad.r) / n;
  const maxN = Math.max(...B.bins.map(b => b.n));
  return { W, H, pad, B, n, bw, maxN, ph: H - pad.t - pad.b };
}
function drawMatchupChart() {
  if (!mUi.bins || $("mResults").hidden) return;
  const L = matchupLayout();
  const cv = $("mChart"), dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(L.W * dpr); cv.height = Math.round(L.H * dpr);
  cv.style.width = L.W + "px"; cv.style.height = L.H + "px";
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, L.W, L.H);
  const muted = themeColor("--muted"), grid = themeColor("--border");
  const C = { pos: themeColor("--split"), neg: themeColor("--steal"), zero: themeColor("--muted"), text: themeColor("--text") };
  ctx.font = "11px system-ui, sans-serif";
  // Y axis: game counts.
  ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.lineWidth = 1;
  for (let k = 0; k <= 4; k++) {
    const v = Math.round((L.maxN * k) / 4), y = Math.round(L.pad.t + L.ph - (L.ph * k) / 4) + 0.5;
    ctx.strokeStyle = grid; ctx.beginPath(); ctx.moveTo(L.pad.l, y); ctx.lineTo(L.W - L.pad.r, y); ctx.stroke();
    ctx.fillStyle = muted; ctx.fillText(String(v), L.pad.l - 6, y);
  }
  // Bars: green when A is ahead, red when B is ahead, grey for the bin holding 0.
  L.B.bins.forEach((b, k) => {
    const h = L.maxN ? (b.n / L.maxN) * L.ph : 0;
    const x = L.pad.l + k * L.bw;
    ctx.fillStyle = b.from <= 0 && b.to > 0 ? C.zero : b.from >= 0 ? C.pos : C.neg;
    ctx.globalAlpha = k === mUi.hover ? 1 : 0.85;
    ctx.fillRect(x + 1, L.pad.t + L.ph - h, Math.max(1, L.bw - 2), h);
  });
  ctx.globalAlpha = 1;
  // X labels: first, last, and 0 if it is inside the range.
  ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.fillStyle = muted;
  const first = L.B.bins[0], last = L.B.bins[L.n - 1];
  ctx.fillText(String(+first.from.toFixed(2)), L.pad.l + L.bw / 2, L.H - L.pad.b + 8);
  if (L.n > 1) ctx.fillText(String(+last.from.toFixed(2)), L.pad.l + (L.n - 0.5) * L.bw, L.H - L.pad.b + 8);
  const zi = L.B.bins.findIndex(b => b.from <= 0 && b.to > 0);
  if (zi > 0 && zi < L.n - 1) ctx.fillText("0", L.pad.l + (zi + 0.5) * L.bw, L.H - L.pad.b + 8);
  ctx.fillText(`← ${mUi.result.b} ahead · ${mUi.result.a} ahead →`, L.pad.l + (L.W - L.pad.l - L.pad.r) / 2, L.H - 14);
}
function onMatchupHover(e) {
  if (!mUi.bins) return;
  const L = matchupLayout();
  const x = e.clientX - $("mChart").getBoundingClientRect().left;
  const k = Math.floor((x - L.pad.l) / L.bw);
  if (k < 0 || k >= L.n) return;
  mUi.hover = k;
  const b = L.B.bins[k];
  $("mInfo").textContent = `Difference ${binLabel(b, L.B)}: ${b.n.toLocaleString("en-US")} games (${((100 * b.n) / L.B.total).toFixed(1)}%)`;
  drawMatchupChart();
}

registerPage({
  id: "matchup",
  label: "Matchup",
  init() {
    setupMatchupForm();
    for (const id of ["mA", "mB"]) $(id).addEventListener("change", () => checkMatchupForm());
    $("mGames").addEventListener("input", () => checkMatchupForm());
    $("mRun").addEventListener("click", () => startMatchup(false));
    $("mAnyway").addEventListener("click", () => startMatchup(true));
    $("mBigCancel").addEventListener("click", () => { $("mBig").hidden = true; });
    $("mCancel").addEventListener("click", () => { if (mUi.run) { mUi.run.cancelled = true; $("mStatus").textContent = "Cancelling after the current 100 games…"; } });
    $("mChart").addEventListener("mousemove", onMatchupHover);
    $("mChart").addEventListener("mouseleave", () => { mUi.hover = -1; $("mInfo").textContent = "Hover over a bar to read it."; drawMatchupChart(); });
    $("mJson").addEventListener("click", () => mUi.result && download(`ipd-matchup-${safeSeed(mUi.result.a)}-vs-${safeSeed(mUi.result.b)}-seed-${safeSeed(mUi.result.settings.seed)}.json`, "application/json", JSON.stringify(mUi.result)));
    window.addEventListener("resize", drawMatchupChart);
  },
  onShow() { drawMatchupChart(); },
  onStrategiesChanged() { fillMatchupOptions(); },
  onSettingsChange(form) { $("mBig").hidden = true; checkMatchupForm(form); },
});
