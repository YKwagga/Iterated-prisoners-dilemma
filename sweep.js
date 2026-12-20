"use strict";

/* =====================================================================
 * (2b) PARAMETER SWEEP  (no DOM code; built on top of runTournament)
 *
 * runSweep(baseSettings, strategies, { param, values }) runs one tournament
 * per value of a single setting, with everything else taken from
 * baseSettings and the same seed for every value, and returns a plain
 * JSON-serialisable object. Each point keeps the strategy stats and the
 * head-to-head matrix but not the game-by-game move lists; any point can be
 * re-run in full (identically) with runTournament(point.settings, strategies).
 *
 * The UI calls runSweepPoint() once per value so it can show progress and
 * cancel between values, then finishSweep() to build the same object.
 *
 * Two-setting map: runSweep2D(base, strategies, { param, values, param2,
 * values2 }) runs one tournament per combination (at most 12 x 12) and keeps
 * each cell's ranking; runSweepCell / finishSweep2D are its steps.
 * ===================================================================== */
const SWEEP_MAX_VALUES = 12;

// Settings that can be swept. The keys match validateSettings' field names.
//   set(settings, value): apply a value to a settings copy
//   show(value): short label for column headers
//   defaults: values suggested when the setting is picked
const SWEEP_PARAMS = {
  noise: { label: "Noise (%)", defaults: "0, 1, 2, 5, 10, 20",
    set: (s, v) => { s.noise = v / 100; }, show: v => `${v}%` },
  rounds: { label: "Rounds per game (N)", defaults: "5, 10, 20, 50, 200, 1000",
    set: (s, v) => { s.rounds = v; }, show: v => `N=${v}` },
  repetitions: { label: "Repetitions per pairing", defaults: "1, 5, 10, 20",
    set: (s, v) => { s.repetitions = v; }, show: v => `${v} rep${v === 1 ? "" : "s"}` },
  "payoffs.R": { label: "Payoff R (both split)", defaults: "2, 2.5, 3, 3.5, 4",
    set: (s, v) => { s.payoffs.R = v; }, show: v => `R=${v}` },
  "payoffs.P": { label: "Payoff P (both steal)", defaults: "0, 0.5, 1, 2, 2.5",
    set: (s, v) => { s.payoffs.P = v; }, show: v => `P=${v}` },
  "payoffs.T": { label: "Payoff T (stealer vs splitter)", defaults: "4, 5, 6, 8",
    set: (s, v) => { s.payoffs.T = v; }, show: v => `T=${v}` },
  "payoffs.S": { label: "Payoff S (splitter vs stealer)", defaults: "-5, -2, 0, 1",
    set: (s, v) => { s.payoffs.S = v; }, show: v => `S=${v}` },
  perception: { label: "Misperception (%)", defaults: "0, 1, 2, 5, 10, 20",
    set: (s, v) => { s.perception = v / 100; }, show: v => `${v}% misread` },
  lengthMode: { label: "Match length", choices: ["fixed", "hidden"], defaults: "fixed, hidden",
    set: (s, v) => { s.lengthMode = v; }, show: v => v },
  noiseMode: { label: "Noise applies to", choices: ["both", "one-side"], defaults: "both, one-side",
    set: (s, v) => { s.noiseMode = v; }, show: v => (v === "both" ? "both players" : "one side") },
};

// Each adjustable setting of a built-in strategy can be swept too, under the
// key "param:<strategy name>:<setting>" (the field name validateSettings uses).
for (const st of STRATEGIES) {
  for (const [key, def] of Object.entries(st.params || {})) {
    const span = def.max - def.min;
    const values = def.integer
      ? [...new Set([0, 0.2, 0.4, 0.6, 0.8, 1].map(f => Math.round(def.min + f * span)))]
      : [0, 0.1, 0.25, 0.5, 0.75, 1].map(f => +(def.min + f * span).toFixed(4));
    SWEEP_PARAMS[`param:${st.name}:${key}`] = {
      label: `${st.name}: ${def.label}`, strategy: st.name, defaults: values.join(", "),
      set: (s, v) => { s.strategyParams = { ...(s.strategyParams || {}), [st.name]: { ...((s.strategyParams || {})[st.name] || {}), [key]: v } }; },
      show: v => `${key} ${v}`,
    };
  }
}

// "0, 1, 2.5" -> { values: [0, 1, 2.5], error: null }. Choice settings take
// their option names ("one side" is accepted for "one-side").
function parseSweepValues(param, text) {
  const p = SWEEP_PARAMS[param];
  if (!p) return { values: [], error: `Unknown setting "${param}".` };
  const tokens = String(text).split(",").map(t => t.trim()).filter(t => t !== "");
  if (tokens.length === 0) return { values: [], error: "Enter at least one value, separated by commas." };
  if (tokens.length > SWEEP_MAX_VALUES) return { values: [], error: `Enter at most ${SWEEP_MAX_VALUES} values (you entered ${tokens.length}).` };
  const values = [];
  for (const t of tokens) {
    let v;
    if (p.choices) {
      v = t.toLowerCase().replace(/\s+/g, "-");
      if (!p.choices.includes(v)) return { values: [], error: `"${t}" isn't one of: ${p.choices.join(", ")}.` };
    } else {
      v = Number(t);
      if (!Number.isFinite(v)) return { values: [], error: `"${t}" isn't a number.` };
    }
    if (values.includes(v)) return { values: [], error: `"${t}" is listed twice.` };
    values.push(v);
  }
  return { values, error: null };
}

// A deep copy of the base settings with one value applied.
function sweepPointSettings(base, param, value) {
  const s = JSON.parse(JSON.stringify(base));
  SWEEP_PARAMS[param].set(s, value);
  return s;
}

// Returns a list of messages; empty when the sweep can run.
function validateSweep(base, strategies, spec) {
  const p = SWEEP_PARAMS[spec && spec.param];
  if (!p) return [`Unknown setting "${spec && spec.param}".`];
  if (!Array.isArray(spec.values) || spec.values.length === 0) return ["Enter at least one value."];
  if (spec.values.length > SWEEP_MAX_VALUES) return [`Enter at most ${SWEEP_MAX_VALUES} values.`];
  const messages = [];
  if (p.strategy && !(strategies || []).some(st => st.name === p.strategy)) messages.push(`${p.strategy} isn't selected, so this setting would change nothing.`);
  // Problems with the other settings are reported once, not once per value.
  const baseErrors = validateSettings(base, strategies).filter(e => e.field !== spec.param);
  for (const e of baseErrors) messages.push(e.message);
  for (const v of spec.values) {
    const errs = validateSettings(sweepPointSettings(base, spec.param, v), strategies).filter(e => e.field === spec.param);
    for (const e of errs) messages.push(`${p.show(v)}: ${e.message}`);
  }
  return messages;
}

function estimateSweepRounds(base, nStrategies, spec) {
  return spec.values.reduce((sum, v) => sum + estimateTotalRounds(sweepPointSettings(base, spec.param, v), nStrategies), 0);
}

// Runs the tournament for spec.values[index] and keeps its summary.
function runSweepPoint(base, strategies, spec, index) {
  const value = spec.values[index];
  const r = runTournament(sweepPointSettings(base, spec.param, value), strategies);
  return {
    value, label: SWEEP_PARAMS[spec.param].show(value),
    settings: r.settings, payoffWarnings: r.payoffWarnings, repetitionLengths: r.repetitionLengths,
    totalGames: r.totalGames, totalRounds: r.totalRounds,
    strategies: r.strategies, matrix: r.matrix, highlights: r.highlights,
  };
}

// Builds the sweep result from finished points (all of them, or the ones
// completed before a cancel).
function finishSweep(base, spec, points) {
  const names = points.length ? points[0].strategies.map(s => s.name) : [];
  const summary = names.map(name => {
    const ranks = points.map(pt => pt.strategies.find(s => s.name === name).rank);
    return { name, averageRank: ranks.reduce((a, b) => a + b, 0) / ranks.length };
  }).sort((a, b) => a.averageRank - b.averageRank || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return {
    version: 1,
    kind: "sweep",
    param: spec.param,
    paramLabel: SWEEP_PARAMS[spec.param].label,
    values: points.map(pt => pt.value),
    requestedValues: spec.values.slice(),
    complete: points.length === spec.values.length,
    baseSettings: JSON.parse(JSON.stringify({ ...base, strategies: points.length ? points[0].settings.strategies : [] })),
    totalRounds: points.reduce((sum, pt) => sum + pt.totalRounds, 0),
    summary,
    points,
  };
}

function runSweep(base, strategies, spec) {
  const errors = validateSweep(base, strategies, spec);
  if (errors.length) throw new Error("Invalid sweep: " + errors.join(" "));
  const points = spec.values.map((_, i) => runSweepPoint(base, strategies, spec, i));
  return finishSweep(base, spec, points);
}

// ---- Two-setting map -------------------------------------------------------------------
function sweepCellSettings(base, spec, i, j) {
  const s = sweepPointSettings(base, spec.param, spec.values[i]);
  SWEEP_PARAMS[spec.param2].set(s, spec.values2[j]);
  return s;
}
function validateSweep2D(base, strategies, spec) {
  if (!SWEEP_PARAMS[spec.param2]) return [`Unknown setting "${spec.param2}".`];
  if (spec.param2 === spec.param) return ["Pick two different settings."];
  const first = validateSweep(base, strategies, { param: spec.param, values: spec.values });
  const second = validateSweep(base, strategies, { param: spec.param2, values: spec.values2 });
  return first.concat(second.filter(m => !first.includes(m)));
}
function estimateSweep2DRounds(base, nStrategies, spec) {
  let sum = 0;
  for (let i = 0; i < spec.values.length; i++) for (let j = 0; j < spec.values2.length; j++) {
    sum += estimateTotalRounds(sweepCellSettings(base, spec, i, j), nStrategies);
  }
  return sum;
}
// One cell: the ranking at (values[i], values2[j]).
function runSweepCell(base, strategies, spec, i, j) {
  const r = runTournament(sweepCellSettings(base, spec, i, j), strategies);
  return {
    i, j, settings: r.settings,
    strategies: r.strategies.map(st => ({ name: st.name, rank: st.rank, avgPointsPerRound: st.avgPointsPerRound, avgPointsPerGame: st.avgPointsPerGame })),
  };
}
// cells: finished cells in row-major order (j outer, i inner), possibly fewer
// than all of them after a cancel.
function finishSweep2D(base, spec, cells) {
  const grid = spec.values2.map(() => spec.values.map(() => null));
  const winCounts = {};
  for (const c of cells) {
    grid[c.j][c.i] = c;
    for (const st of c.strategies) if (st.rank === 1) winCounts[st.name] = (winCounts[st.name] || 0) + 1;
  }
  const p1 = SWEEP_PARAMS[spec.param], p2 = SWEEP_PARAMS[spec.param2];
  return {
    version: 1, kind: "sweep2d",
    param: spec.param, paramLabel: p1.label, values: spec.values.slice(), labels: spec.values.map(p1.show),
    param2: spec.param2, param2Label: p2.label, values2: spec.values2.slice(), labels2: spec.values2.map(p2.show),
    complete: cells.length === spec.values.length * spec.values2.length,
    baseSettings: JSON.parse(JSON.stringify({ ...base, strategies: cells.length ? cells[0].settings.strategies : [] })),
    winners: Object.entries(winCounts).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([name, cellsWon]) => ({ name, cellsWon })),
    grid, // grid[j][i]: row = second setting's value, column = first setting's value
  };
}
function runSweep2D(base, strategies, spec) {
  const errors = validateSweep2D(base, strategies, spec);
  if (errors.length) throw new Error("Invalid map: " + errors.join(" "));
  const cells = [];
  for (let j = 0; j < spec.values2.length; j++) for (let i = 0; i < spec.values.length; i++) cells.push(runSweepCell(base, strategies, spec, i, j));
  return finishSweep2D(base, spec, cells);
}
