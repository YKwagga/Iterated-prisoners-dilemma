"use strict";

/* =====================================================================
 * (2c) ANALYSIS  (no DOM code; built on top of runTournament)
 *
 * Confidence runs: the same tournament with several seeds, to see how much
 *   each strategy's score depends on luck. Seed 1 is the base seed itself,
 *   so a one-seed run is exactly the ordinary tournament.
 * Matchup: many games between two chosen strategies, to see the spread of
 *   results. Games are played in chunks of up to 100 repetitions; chunk 1
 *   uses the base seed, so its games are the tournament's games for that pair.
 *
 * Both are split into steps (runConfidenceSeed, runMatchupChunk) so the UI
 * can show progress and cancel between steps, plus finish...() functions
 * that build the plain JSON-serialisable result. runConfidence() and
 * runMatchup() do everything in one call (used by the sanity checks).
 * ===================================================================== */
const CONFIDENCE_MAX_SEEDS = 20;
const MATCHUP_MAX_GAMES = 5000;
const MATCHUP_CHUNK = 100;

// Two-sided 95% Student-t critical values for 1..30 degrees of freedom.
const T95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228,
  2.201, 2.179, 2.160, 2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086,
  2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042];

// Mean, standard deviation, 95% confidence half-width of the mean, min, max.
function summarise(values) {
  const n = values.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  const t = n > 1 ? (n - 1 <= 30 ? T95[n - 2] : 1.96) : null;
  return { n, mean, sd, ci95: n > 1 ? (t * sd) / Math.sqrt(n) : null, min: Math.min(...values), max: Math.max(...values) };
}

function checkWhole(v, min, max, label) {
  if (typeof v !== "number" || Number.isNaN(v)) return `${label} must be a number.`;
  if (!Number.isInteger(v)) return `${label} must be a whole number.`;
  if (v < min || v > max) return `${label} must be between ${min} and ${max}.`;
  return null;
}

// ---- Confidence runs ------------------------------------------------------------
function confidenceSeed(seed, k) { return k === 1 ? seed : `${seed}#${k}`; }

function validateConfidence(settings, strategies, seeds) {
  const msg = checkWhole(seeds, 1, CONFIDENCE_MAX_SEEDS, "Seeds");
  return (msg ? [msg] : []).concat(validateSettings(settings, strategies).map(e => e.message));
}

// Seed k's full tournament result.
function runConfidenceSeed(settings, strategies, k) {
  return runTournament({ ...settings, seed: confidenceSeed(settings.seed, k) }, strategies);
}

// results: the full results of seeds 1..n (only their strategy stats are kept).
function finishConfidence(settings, results) {
  const names = results[0].strategies.map(s => s.name);
  const per = names.map(name => {
    const stats = results.map(r => r.strategies.find(s => s.name === name));
    const ppr = summarise(stats.map(s => s.avgPointsPerRound));
    const ranks = stats.map(s => s.rank);
    return { name, ...ppr, ranks, rankMin: Math.min(...ranks), rankMax: Math.max(...ranks),
      meanRank: ranks.reduce((a, b) => a + b, 0) / ranks.length, firstSeedRank: ranks[0], tiedWith: [] };
  }).sort((a, b) => b.mean - a.mean || (a.name < b.name ? -1 : 1));
  // Two strategies are "statistically tied" when their 95% intervals overlap.
  if (results.length > 1) {
    for (const a of per) for (const b of per) {
      if (a !== b && a.mean - a.ci95 <= b.mean + b.ci95 && b.mean - b.ci95 <= a.mean + a.ci95) a.tiedWith.push(b.name);
    }
  }
  per.forEach((p, i) => { p.order = i + 1; });
  return {
    version: 1, kind: "confidence",
    settings: JSON.parse(JSON.stringify({ ...settings, strategies: results[0].settings.strategies })),
    seeds: results.map(r => r.settings.seed),
    strategies: per,
  };
}

function runConfidence(settings, strategies, seeds) {
  const errors = validateConfidence(settings, strategies, seeds);
  if (errors.length) throw new Error("Invalid confidence run: " + errors.join(" "));
  const results = [];
  for (let k = 1; k <= seeds; k++) results.push(runConfidenceSeed(settings, strategies, k));
  return { primary: results[0], confidence: finishConfidence(settings, results) };
}

// ---- Matchup ------------------------------------------------------------------------
// spec = { a: strategy object, b: strategy object, games: number of repetitions }.
// a and b may be the same strategy (self-play). In one-side noise mode each
// repetition plays both orientations, so there are twice as many games.
function matchupSettings(settings, spec, chunk) {
  const done = (chunk - 1) * MATCHUP_CHUNK;
  return { ...settings, selfPlay: spec.a === spec.b, seed: chunk === 1 ? settings.seed : `${settings.seed}#m${chunk}`,
    repetitions: Math.min(MATCHUP_CHUNK, spec.games - done) };
}
function matchupStrategies(spec) { return spec.a === spec.b ? [spec.a] : [spec.a, spec.b]; }
function matchupChunkCount(spec) { return Math.ceil(spec.games / MATCHUP_CHUNK); }

function validateMatchup(settings, spec) {
  const out = [];
  if (!spec.a || !spec.b) out.push("Pick two strategies.");
  const msg = checkWhole(spec.games, 1, MATCHUP_MAX_GAMES, "Games");
  if (msg) out.push(msg);
  if (out.length) return out;
  const s = matchupSettings(settings, spec, 1);
  return out.concat(validateSettings(s, matchupStrategies(spec)).filter(e => e.field !== "repetitions").map(e => e.message));
}
function estimateMatchupRounds(settings, spec) {
  return spec.games * settings.rounds * (settings.noiseMode === "one-side" && spec.a !== spec.b ? 2 : 1);
}

// Plays one chunk; returns the games seen from strategy a's side.
function runMatchupChunk(settings, spec, chunk) {
  const r = runTournament(matchupSettings(settings, spec, chunk), matchupStrategies(spec));
  return r.games.map(g => {
    const aIsA = g.a === spec.a.name;
    return { scoreA: aIsA ? g.scoreA : g.scoreB, scoreB: aIsA ? g.scoreB : g.scoreA, length: g.length,
      aErrs: r.settings.noiseMode === "one-side" ? aIsA : null };
  });
}

function finishMatchup(settings, spec, games) {
  const tally = list => {
    let wins = 0, draws = 0, losses = 0;
    for (const g of list) { if (g.scoreA > g.scoreB) wins++; else if (g.scoreA < g.scoreB) losses++; else draws++; }
    const rounds = list.reduce((s, g) => s + g.length, 0);
    return {
      games: list.length, wins, draws, losses,
      scoreA: summarise(list.map(g => g.scoreA)), scoreB: summarise(list.map(g => g.scoreB)),
      difference: summarise(list.map(g => g.scoreA - g.scoreB)),
      pointsPerRoundA: list.reduce((s, g) => s + g.scoreA, 0) / rounds,
      pointsPerRoundB: list.reduce((s, g) => s + g.scoreB, 0) / rounds,
    };
  };
  const oneSide = settings.noiseMode === "one-side" && spec.a !== spec.b;
  return {
    version: 1, kind: "matchup",
    a: spec.a.name, b: spec.b.name, requestedGames: spec.games,
    settings: JSON.parse(JSON.stringify({ ...settings, selfPlay: spec.a === spec.b })),
    overall: tally(games),
    byOrientation: oneSide ? { aErrs: tally(games.filter(g => g.aErrs)), bErrs: tally(games.filter(g => !g.aErrs)) } : null,
    differences: games.map(g => g.scoreA - g.scoreB), // A's score minus B's, one per game
  };
}

function runMatchup(settings, spec) {
  const errors = validateMatchup(settings, spec);
  if (errors.length) throw new Error("Invalid matchup: " + errors.join(" "));
  let games = [];
  for (let c = 1; c <= matchupChunkCount(spec); c++) games = games.concat(runMatchupChunk(settings, spec, c));
  return finishMatchup(settings, spec, games);
}
