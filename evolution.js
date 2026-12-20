"use strict";

/* =====================================================================
 * (2d) STRATEGIES OVER TIME  (no DOM code; built on top of runTournament)
 *
 * All three models use one tournament's head-to-head results as the
 * EXPECTED score of every pairing, so they run instantly and give the same
 * answer every time:
 *   payoffTable(results)       -> score[i][j]: average score of i in a game against j
 *   runEvolution(table, ...)   -> population shares over generations
 *   populationMix(table, ...)  -> ranking when some strategies have more copies
 *   makeGrid / gridStep        -> spatial grid where cells copy their best neighbour
 *
 * The tournament must include self-play (strategies meet copies of
 * themselves). In one-side error mode the expected score of i against j is
 * the average of "i errs" and "j errs", so both sides make mistakes equally.
 * ===================================================================== */
const EVOLUTION_MAX_GENERATIONS = 5000;
const EXTINCT_SHARE = 1e-4; // below 0.01% a strategy counts as extinct

// Settings for the tournament behind the tables: the shared settings with self-play on.
function evolutionSettings(settings) { return { ...settings, selfPlay: true }; }

function payoffTable(results) {
  const m = results.matrix, n = m.names.length;
  const oneSide = results.settings.noiseMode === "one-side";
  const score = m.names.map((_, i) => m.names.map((_, j) => {
    if (!oneSide || i === j) return m.pointsPerGame[i][j];
    // pointsPerGame[i][j]: i erring vs clean j; opponentPointsPerGame[j][i]: i (clean) vs j erring.
    return (m.pointsPerGame[i][j] + m.opponentPointsPerGame[j][i]) / 2;
  }));
  const lengths = results.repetitionLengths;
  return {
    names: m.names.slice(), score,
    meanGameLength: lengths.reduce((a, b) => a + b, 0) / lengths.length,
    settings: results.settings,
  };
}

// ---- Evolution (discrete replicator dynamics) -----------------------------------
// Each generation a strategy's share is multiplied by its average score
// against the current population, divided by the population's average score.
// If any expected score is negative, all are shifted so the lowest is 0.
function runEvolution(table, startShares, generations) {
  const n = table.names.length;
  if (!Number.isInteger(generations) || generations < 1 || generations > EVOLUTION_MAX_GENERATIONS) {
    throw new Error(`Generations must be a whole number from 1 to ${EVOLUTION_MAX_GENERATIONS}.`);
  }
  const total = startShares.reduce((a, b) => a + b, 0);
  if (startShares.length !== n || !(total > 0) || startShares.some(x => !(x >= 0))) throw new Error("Starting shares must be zero or more and not all zero.");
  let low = Infinity;
  for (const row of table.score) for (const v of row) low = Math.min(low, v);
  const shift = low < 0 ? -low : 0;
  let x = startShares.map(v => v / total);
  const history = [x];
  const fitnessHistory = [];
  for (let g = 0; g < generations; g++) {
    const f = x.map((_, i) => x.reduce((sum, xj, j) => sum + xj * (table.score[i][j] + shift), 0));
    const mean = x.reduce((sum, xi, i) => sum + xi * f[i], 0);
    fitnessHistory.push(mean - shift);
    x = mean > 0 ? x.map((xi, i) => (xi * f[i]) / mean) : x.slice();
    history.push(x);
  }
  const summary = table.names.map((name, i) => {
    let peak = 0, peakGen = 0, extinctAt = null;
    history.forEach((xs, g) => {
      if (xs[i] > peak) { peak = xs[i]; peakGen = g; }
      if (extinctAt === null && xs[i] < EXTINCT_SHARE && history[0][i] >= EXTINCT_SHARE) extinctAt = g;
    });
    return { name, start: history[0][i], final: history[generations][i], peak, peakGen, extinctAt };
  });
  return { version: 1, kind: "evolution", names: table.names, generations, shift, history, averageScore: fitnessHistory, summary };
}

// ---- Population mix -------------------------------------------------------------------
// copies[i] players of strategy i. Each player meets every other player once,
// so a strategy's expected score is the copies-weighted average of its scores,
// leaving out the meeting with itself.
function populationMix(table, copies) {
  const n = table.names.length;
  const N = copies.reduce((a, b) => a + b, 0);
  if (copies.length !== n || copies.some(c => !Number.isInteger(c) || c < 0)) throw new Error("Copies must be whole numbers, 0 or more.");
  if (N < 2) throw new Error("The population needs at least 2 players.");
  const rows = [];
  for (let i = 0; i < n; i++) {
    if (copies[i] === 0) continue;
    let sum = 0;
    for (let j = 0; j < n; j++) sum += copies[j] * table.score[i][j];
    sum -= table.score[i][i]; // not against itself
    const perGame = sum / (N - 1);
    rows.push({ name: table.names[i], copies: copies[i], perGame, perRound: perGame / table.meanGameLength });
  }
  rows.sort((a, b) => b.perGame - a.perGame || (a.name < b.name ? -1 : 1));
  rows.forEach((r, k) => { r.rank = k > 0 && r.perGame === rows[k - 1].perGame ? rows[k - 1].rank : k + 1; });
  return { version: 1, kind: "populationMix", players: N, rows };
}

// ---- Spatial grid -------------------------------------------------------------------------
// A size x size grid that wraps around at the edges. Each generation every
// cell plays its 8 neighbours (expected scores), then copies the strategy of
// the best scorer among itself and its neighbours (ties keep its own).
function makeGrid(size, nStrategies, seed) {
  const rng = makeStream(seed, "grid", size, nStrategies);
  const cells = new Int16Array(size * size);
  for (let k = 0; k < cells.length; k++) cells[k] = Math.floor(rng() * nStrategies);
  return cells;
}
const NEIGHBOURS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
function gridScores(cells, size, table) {
  const out = new Float64Array(cells.length);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const s = cells[y * size + x];
    let sum = 0;
    for (const [dx, dy] of NEIGHBOURS) sum += table.score[s][cells[((y + dy + size) % size) * size + ((x + dx + size) % size)]];
    out[y * size + x] = sum;
  }
  return out;
}
function gridStep(cells, size, table) {
  const scores = gridScores(cells, size, table);
  const next = new Int16Array(cells.length);
  let changed = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const k = y * size + x;
    let best = scores[k], bestS = cells[k];
    for (const [dx, dy] of NEIGHBOURS) {
      const nk = ((y + dy + size) % size) * size + ((x + dx + size) % size);
      if (scores[nk] > best) { best = scores[nk]; bestS = cells[nk]; }
    }
    next[k] = bestS;
    if (bestS !== cells[k]) changed++;
  }
  return { cells: next, changed };
}
function gridCounts(cells, nStrategies) {
  const counts = new Array(nStrategies).fill(0);
  for (const s of cells) counts[s]++;
  return counts;
}
