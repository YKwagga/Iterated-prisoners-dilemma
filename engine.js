"use strict";

/* =====================================================================
 * (2) GAME / TOURNAMENT ENGINE  (no DOM code in this section)
 *
 * runTournament(settings, strategies) -> plain JSON-serialisable results.
 * settings = { payoffs: {R, P, T, S}, rounds, lengthMode: "fixed"|"hidden",
 *              noise (probability 0..0.5), noiseMode: "both"|"one-side",
 *              perception (optional, probability 0..0.5, default 0),
 *              strategyParams (optional): { "Strategy name": { key: value } }
 *                overriding the defaults a strategy declares in its params,
 *              repetitions, seed (string), selfPlay (boolean) }
 * strategies = the participating strategy objects.
 * ===================================================================== */
const MOVE_NAMES = ["split", "steal"];          // internal encoding: 0 = split, 1 = steal
const MOVE_ENCODING = { S: "split", X: "steal" }; // encoding of move strings in results
const LIMITS = {
  roundsMin: 1, roundsMax: 10000,
  repsMin: 1, repsMax: 100,
  noiseMax: 0.5, noiseStep: 0.005,
  hiddenCapFactor: 20,
  largeRunRounds: 5e6,
};

// ---- Seeded randomness -------------------------------------------------
// 32-bit string hash (cyrb53-style mixing).
function hashString(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h1 ^ h2) >>> 0;
}
// mulberry32 PRNG: returns a function giving numbers in [0, 1).
function mulberry32(a) {
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// An independent stream for a key. JSON.stringify keeps the key parts unambiguous.
function makeStream(...keyParts) { return mulberry32(hashString(JSON.stringify(keyParts))); }

// ---- Read-only history views ------------------------------------------
// The engine records moves in a Uint8Array (0/1). Strategies get a Proxy over
// it that looks like a read-only array of "split"/"steal" strings, limited to
// the rounds completed so far (counter.t). Nothing is copied, so each round
// costs O(1) however long the game is; every write, delete or redefinition
// throws a TypeError. The target is an empty real array, so Array.isArray()
// is true and Array.prototype methods (slice, filter, includes, for..of...)
// work through the traps.
function makeHistoryView(moves, counter) {
  const readOnly = () => { throw new TypeError("Move history is read-only."); };
  const indexOf = prop => {
    if (typeof prop !== "string") return -1;
    const c = prop.charCodeAt(0);
    if (c < 48 || c > 57) return -1;
    const i = Number(prop);
    return Number.isInteger(i) && i < counter.t && String(i) === prop ? i : -1;
  };
  return new Proxy([], {
    get(target, prop, receiver) {
      if (prop === "length") return counter.t;
      if (typeof prop === "string") {
        const c = prop.charCodeAt(0);
        if (c >= 48 && c <= 57) { const i = indexOf(prop); return i >= 0 ? MOVE_NAMES[moves[i]] : undefined; }
      }
      return Reflect.get(target, prop, receiver);
    },
    has(target, prop) { return prop === "length" || indexOf(prop) >= 0 || Reflect.has(target, prop); },
    ownKeys() {
      const keys = [];
      for (let i = 0; i < counter.t; i++) keys.push(String(i));
      keys.push("length");
      return keys;
    },
    getOwnPropertyDescriptor(target, prop) {
      if (prop === "length") return { value: counter.t, writable: true, enumerable: false, configurable: false };
      const i = indexOf(prop);
      if (i >= 0) return { value: MOVE_NAMES[moves[i]], writable: false, enumerable: true, configurable: true };
      return undefined;
    },
    set: readOnly, defineProperty: readOnly, deleteProperty: readOnly,
    setPrototypeOf: readOnly, preventExtensions: readOnly,
  });
}

// ---- Errors ---------------------------------------------------------------
class StrategyError extends Error {
  constructor(strategy, opponent, repetition, round, problem) {
    super(`Strategy "${strategy}" (playing against "${opponent}", repetition ${repetition}, round ${round}) ${problem}`);
    this.name = "StrategyError";
    Object.assign(this, { strategy, opponent, repetition, round, problem });
  }
}
function describeValue(v) {
  try { return typeof v === "string" ? JSON.stringify(v) : String(v); } catch (e) { return typeof v; }
}

// ---- Strategy settings (params) -------------------------------------------------
// A strategy may declare params: { key: { label, min, max, step, default, integer } }.
// Settings can override them per strategy name; play() receives the merged,
// frozen values as `params`.
function strategyParamValues(strategy, overrides) {
  const out = {};
  const own = (overrides && overrides[strategy.name]) || {};
  for (const [key, def] of Object.entries(strategy.params || {})) out[key] = own[key] !== undefined ? own[key] : def.default;
  return Object.freeze(out);
}
// Keeps only overrides that differ from the defaults, so default settings
// leave no trace in the results.
function normalizeStrategyParams(overrides, strategies) {
  const out = {};
  for (const st of strategies) {
    const own = overrides && overrides[st.name];
    if (!own || !st.params) continue;
    for (const [key, def] of Object.entries(st.params)) {
      if (own[key] !== undefined && own[key] !== def.default) (out[st.name] = out[st.name] || {})[key] = own[key];
    }
  }
  return out;
}
function validateStrategyParams(overrides, strategies, add) {
  if (overrides === undefined) return;
  if (!overrides || typeof overrides !== "object") { add("strategyParams", "Strategy settings must be an object."); return; }
  const byName = new Map((strategies || []).map(st => [st && st.name, st]));
  for (const [name, own] of Object.entries(overrides)) {
    const st = byName.get(name);
    if (!st) continue; // settings for strategies not taking part are ignored
    for (const [key, v] of Object.entries(own || {})) {
      const def = st.params && st.params[key];
      const field = `param:${name}:${key}`;
      if (!def) { add(field, `${name} has no setting "${key}".`); continue; }
      if (typeof v !== "number" || !Number.isFinite(v)) add(field, `${name}: ${def.label} must be a number.`);
      else if (def.integer && !Number.isInteger(v)) add(field, `${name}: ${def.label} must be a whole number.`);
      else if (v < def.min || v > def.max) add(field, `${name}: ${def.label} must be between ${def.min} and ${def.max}.`);
    }
  }
}

// ---- Settings ---------------------------------------------------------------
// Returns a list of { field, message }; empty when everything is valid.
function validateSettings(settings, strategies) {
  const errors = [];
  const add = (field, message) => errors.push({ field, message });
  const whole = (v, min, max, field, label) => {
    if (typeof v !== "number" || Number.isNaN(v)) add(field, `${label} must be a number.`);
    else if (!Number.isInteger(v)) add(field, `${label} must be a whole number.`);
    else if (v < min || v > max) add(field, `${label} must be between ${min} and ${max}.`);
  };
  const s = settings || {};
  const p = s.payoffs || {};
  for (const k of ["R", "P", "T", "S"]) {
    if (typeof p[k] !== "number" || !Number.isFinite(p[k])) add("payoffs." + k, `Payoff ${k} must be a number.`);
  }
  whole(s.rounds, LIMITS.roundsMin, LIMITS.roundsMax, "rounds", "Rounds per game");
  if (s.lengthMode !== "fixed" && s.lengthMode !== "hidden") add("lengthMode", 'Match length mode must be "fixed" or "hidden".');
  if (typeof s.noise !== "number" || !Number.isFinite(s.noise)) add("noise", "Noise must be a number.");
  else if (s.noise < 0 || s.noise > LIMITS.noiseMax) add("noise", "Noise must be between 0% and 50%.");
  else if (Math.abs(s.noise / LIMITS.noiseStep - Math.round(s.noise / LIMITS.noiseStep)) > 1e-6) add("noise", "Noise must be in steps of 0.5%.");
  if (s.noiseMode !== "both" && s.noiseMode !== "one-side") add("noiseMode", 'Noise mode must be "both" or "one-side".');
  if (s.perception !== undefined) {
    if (typeof s.perception !== "number" || !Number.isFinite(s.perception)) add("perception", "Misperception must be a number.");
    else if (s.perception < 0 || s.perception > LIMITS.noiseMax) add("perception", "Misperception must be between 0% and 50%.");
    else if (Math.abs(s.perception / LIMITS.noiseStep - Math.round(s.perception / LIMITS.noiseStep)) > 1e-6) add("perception", "Misperception must be in steps of 0.5%.");
  }
  whole(s.repetitions, LIMITS.repsMin, LIMITS.repsMax, "repetitions", "Repetitions");
  if (typeof s.seed !== "string" || s.seed.length === 0) add("seed", "Enter a seed (any text).");
  if (typeof s.selfPlay !== "boolean") add("selfPlay", "Self-play must be true or false.");
  validateStrategyParams(s.strategyParams, Array.isArray(strategies) ? strategies : [], add);
  if (!Array.isArray(strategies)) {
    add("strategies", "Strategies must be an array.");
  } else {
    const seen = new Set();
    strategies.forEach((st, i) => {
      if (!st || typeof st.name !== "string" || st.name === "") { add("strategies", `Strategy #${i + 1} has no name.`); return; }
      if (seen.has(st.name)) add("strategies", `Duplicate strategy name "${st.name}": names must be unique.`);
      seen.add(st.name);
      if (typeof st.play !== "function") add("strategies", `Strategy "${st.name}" has no play() function.`);
    });
    if (s.selfPlay === true && strategies.length < 1) add("strategies", "Select at least 1 strategy (self-play is on).");
    if (s.selfPlay !== true && strategies.length < 2) add("strategies", "Select at least 2 strategies (or 1 with self-play on).");
  }
  return errors;
}

// Non-blocking: messages if the payoffs are no longer a true Prisoner's Dilemma.
function payoffWarnings(p) {
  const { R, P, T, S } = p || {};
  if (![R, P, T, S].every(v => typeof v === "number" && Number.isFinite(v))) return [];
  const w = [];
  if (!(T > R && R > P && P > S)) w.push(`T > R > P > S does not hold (T=${T}, R=${R}, P=${P}, S=${S}).`);
  if (!(2 * R > T + S)) w.push(`2R > T + S does not hold (2R=${2 * R}, T+S=${T + S}).`);
  return w;
}

function countGamesPerRepetition(nStrategies, selfPlay, noiseMode) {
  const pairs = nStrategies * (nStrategies - 1) / 2;
  return pairs * (noiseMode === "one-side" ? 2 : 1) + (selfPlay ? nStrategies : 0);
}
// Expected total rounds (Hidden mode: expected length is N).
function estimateTotalRounds(settings, nStrategies) {
  return countGamesPerRepetition(nStrategies, settings.selfPlay, settings.noiseMode) * settings.repetitions * settings.rounds;
}

// Hidden mode: round 1 always happens, then the game ends with probability
// 1/N after each round => length ~ 1 + Geometric(1/N), mean N. Capped at 20N.
// Uses a stream keyed only by (seed, repetition).
function drawHiddenLength(seed, repetition, N) {
  const u = makeStream(seed, repetition, "length")();
  if (N === 1) return 1;
  const len = 1 + Math.floor(Math.log(1 - u) / Math.log(1 - 1 / N));
  return Math.min(len, LIMITS.hiddenCapFactor * N);
}

// Uint8Array of 0/1 -> string of "S"/"X".
function encodeMoves(arr) {
  const CH = [83, 88]; // "S", "X"
  const CHUNK = 8192;
  let out = "";
  for (let i = 0; i < arr.length; i += CHUNK) {
    const end = Math.min(i + CHUNK, arr.length);
    const codes = new Array(end - i);
    for (let k = i; k < end; k++) codes[k - i] = CH[arr[k]];
    out += String.fromCharCode.apply(null, codes);
  }
  return out;
}

function callStrategy(inst, args, name, opponent, repetition) {
  let move;
  try { move = inst.play(args); }
  catch (e) { throw new StrategyError(name, opponent, repetition, args.round, `threw an error: ${e && e.message ? e.message : describeValue(e)}`); }
  if (move === "split") return 0;
  if (move === "steal") return 1;
  throw new StrategyError(name, opponent, repetition, args.round, `returned an invalid move: ${describeValue(move)} (expected "split" or "steal").`);
}

// Plays one game. Side A is the noisy side in "one-side" mode, otherwise the
// alphabetically-first strategy (the caller decides).
// Two kinds of error:
//   noise (mistakes):      the chosen move is flipped before it is played;
//   perception (misreads): a player sees the opponent's actual move wrongly.
// With misperception on, each player's theirMoves is its own (possibly wrong)
// record of the opponent; myMoves is always its own actual moves.
function playGame(stratA, stratB, repetition, length, s, pay) {
  const oneSide = s.noiseMode === "one-side";
  const [n1, n2] = stratA.name <= stratB.name ? [stratA.name, stratB.name] : [stratB.name, stratA.name];
  const key = [s.seed, repetition, n1, n2, oneSide ? "noisy:" + stratA.name : "both"];
  const rngA = makeStream(...key, "strategy", "A");
  const rngB = makeStream(...key, "strategy", "B");
  const noiseRngA = makeStream(...key, "noise", "A");
  const noiseRngB = makeStream(...key, "noise", "B");
  const noisyA = s.noise > 0;
  const noisyB = s.noise > 0 && !oneSide;
  const perception = s.perception || 0;
  const misreadA = perception > 0;                 // A can misread B's moves
  const misreadB = perception > 0 && !oneSide;     // B can misread A's moves
  const percRngA = misreadA ? makeStream(...key, "perception", "A") : null;
  const percRngB = misreadB ? makeStream(...key, "perception", "B") : null;

  const L = length;
  const intA = new Uint8Array(L), actA = new Uint8Array(L);
  const intB = new Uint8Array(L), actB = new Uint8Array(L);
  const seenA = misreadA ? new Uint8Array(L) : null; // A's record of B's moves
  const seenB = misreadB ? new Uint8Array(L) : null; // B's record of A's moves
  const counter = { t: 0 };
  const viewA = makeHistoryView(actA, counter);
  const viewB = makeHistoryView(actB, counter);
  const bAsSeenByA = seenA ? makeHistoryView(seenA, counter) : viewB;
  const aAsSeenByB = seenB ? makeHistoryView(seenB, counter) : viewA;
  const instA = Object.create(stratA), instB = Object.create(stratB);
  const paramsA = strategyParamValues(stratA, s.strategyParams), paramsB = strategyParamValues(stratB, s.strategyParams);
  const stateA = {}, stateB = {};
  const totalRounds = s.lengthMode === "fixed" ? s.rounds : null;
  let scoreA = 0, scoreB = 0;

  for (let t = 0; t < L; t++) {
    counter.t = t;
    const round = t + 1;
    const mA = callStrategy(instA, { myMoves: viewA, theirMoves: bAsSeenByA, round, totalRounds, rng: rngA, state: stateA, params: paramsA }, stratA.name, stratB.name, repetition);
    const mB = callStrategy(instB, { myMoves: viewB, theirMoves: aAsSeenByB, round, totalRounds, rng: rngB, state: stateB, params: paramsB }, stratB.name, stratA.name, repetition);
    const aA = noisyA && noiseRngA() < s.noise ? 1 - mA : mA;
    const aB = noisyB && noiseRngB() < s.noise ? 1 - mB : mB;
    intA[t] = mA; intB[t] = mB; actA[t] = aA; actB[t] = aB;
    if (seenA) seenA[t] = percRngA() < perception ? 1 - aB : aB;
    if (seenB) seenB[t] = percRngB() < perception ? 1 - aA : aA;
    scoreA += pay[aA * 2 + aB];
    scoreB += pay[aB * 2 + aA];
  }
  counter.t = L;
  return { intA, actA, intB, actB, seenA, seenB, scoreA, scoreB };
}

// Per-side statistics for one game.
function sideStats(myInt, myAct, thInt, thAct, mySeen, L) {
  let intendedSplits = 0, mutualSplits = 0, robbed = 0, retaliations = 0, exploitRounds = 0, flips = 0, misreads = 0;
  for (let t = 0; t < L; t++) {
    if (mySeen && mySeen[t] !== thAct[t]) misreads++;
    if (myInt[t] === 0) intendedSplits++;
    if (myInt[t] !== myAct[t]) flips++;
    if (myAct[t] === 0 && thAct[t] === 0) mutualSplits++;
    if (myAct[t] === 1 && thAct[t] === 0) exploitRounds++;
    if (myAct[t] === 0 && thAct[t] === 1 && t < L - 1) { robbed++; if (myInt[t + 1] === 1) retaliations++; }
  }
  return { intendedSplits, mutualSplits, robbed, retaliations, exploitRounds, flips, misreads };
}

const byName = (x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0);

function runTournament(settings, strategies) {
  const errors = validateSettings(settings, strategies);
  if (errors.length) throw new Error("Invalid settings: " + errors.map(e => e.message).join(" "));

  // Copy settings so later changes by the caller can't alter the results.
  const s = {
    payoffs: { R: settings.payoffs.R, P: settings.payoffs.P, T: settings.payoffs.T, S: settings.payoffs.S },
    rounds: settings.rounds, lengthMode: settings.lengthMode,
    noise: settings.noise, noiseMode: settings.noiseMode, perception: settings.perception || 0,
    repetitions: settings.repetitions, seed: settings.seed, selfPlay: settings.selfPlay,
  };
  // Canonical (name) order so the order of the input array never matters.
  const pool = strategies.slice().sort(byName);
  const names = pool.map(x => x.name);
  s.strategies = names;
  const changedParams = normalizeStrategyParams(settings.strategyParams, pool);
  if (Object.keys(changedParams).length) s.strategyParams = changedParams;
  const n = pool.length;
  const oneSide = s.noiseMode === "one-side";
  const { R, P, T, S } = s.payoffs;
  const pay = [R, S, T, P]; // index = myMove * 2 + theirMove

  const repetitionLengths = [];
  for (let rep = 1; rep <= s.repetitions; rep++) {
    repetitionLengths.push(s.lengthMode === "fixed" ? s.rounds : drawHiddenLength(s.seed, rep, s.rounds));
  }

  // Pairings as [sideA index, sideB index].
  const pairings = [];
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      if (i === j) { if (s.selfPlay) pairings.push([i, i]); }
      else if (!oneSide) pairings.push([i, j]);
      else { pairings.push([i, j]); pairings.push([j, i]); }
    }
  }

  const acc = names.map(() => ({ games: 0, rounds: 0, points: 0, wins: 0, draws: 0, losses: 0,
    intendedSplits: 0, mutualSplits: 0, stoleFirst: 0, robbed: 0, retaliations: 0, exploitRounds: 0, flips: 0, misreads: 0 }));
  // Head-to-head accumulators, cell [row * n + col]: row strategy's points,
  // the column strategy's points in those same games, rounds and games.
  const mPoints = new Float64Array(n * n), mOppPoints = new Float64Array(n * n);
  const mRounds = new Float64Array(n * n), mGames = new Float64Array(n * n);
  const games = [];
  let blowout = null;
  let totalRounds = 0;

  const addSide = (a, st, score, L) => {
    a.games++; a.rounds += L; a.points += score;
    a.intendedSplits += st.intendedSplits; a.mutualSplits += st.mutualSplits; a.robbed += st.robbed;
    a.retaliations += st.retaliations; a.exploitRounds += st.exploitRounds; a.flips += st.flips; a.misreads += st.misreads;
  };

  for (const [ia, ib] of pairings) {
    const self = ia === ib;
    for (let rep = 1; rep <= s.repetitions; rep++) {
      const L = repetitionLengths[rep - 1];
      const g = playGame(pool[ia], pool[ib], rep, L, s, pay);
      totalRounds += L;

      // Stole first: first round in which either side intended to steal.
      let firstA = false, firstB = false;
      for (let t = 0; t < L; t++) {
        if (g.intA[t] === 1 || g.intB[t] === 1) { firstA = g.intA[t] === 1; firstB = g.intB[t] === 1; break; }
      }
      const stA = sideStats(g.intA, g.actA, g.intB, g.actB, g.seenA, L);
      addSide(acc[ia], stA, g.scoreA, L);
      if (firstA) acc[ia].stoleFirst++;
      mPoints[ia * n + ib] += g.scoreA; mOppPoints[ia * n + ib] += g.scoreB; mRounds[ia * n + ib] += L; mGames[ia * n + ib]++;

      if (!self) {
        const stB = sideStats(g.intB, g.actB, g.intA, g.actA, g.seenB, L);
        addSide(acc[ib], stB, g.scoreB, L);
        if (firstB) acc[ib].stoleFirst++;
        // In one-side mode the matrix row is the strategy making mistakes, so
        // B's (clean) points belong to the other orientation's game instead.
        if (!oneSide) { mPoints[ib * n + ia] += g.scoreB; mOppPoints[ib * n + ia] += g.scoreA; mRounds[ib * n + ia] += L; mGames[ib * n + ia]++; }
        if (g.scoreA > g.scoreB) { acc[ia].wins++; acc[ib].losses++; }
        else if (g.scoreA < g.scoreB) { acc[ia].losses++; acc[ib].wins++; }
        else { acc[ia].draws++; acc[ib].draws++; }
      }

      const game = {
        id: games.length, repetition: rep, a: names[ia], b: names[ib], selfPlay: self,
        noisy: oneSide ? "A" : "both", length: L, scoreA: g.scoreA, scoreB: g.scoreB,
        intendedA: encodeMoves(g.intA), actualA: encodeMoves(g.actA),
        intendedB: encodeMoves(g.intB), actualB: encodeMoves(g.actB),
      };
      // Only with misperception: what each side believed the other played.
      if (g.seenA) game.seenByA = encodeMoves(g.seenA);
      if (g.seenB) game.seenByB = encodeMoves(g.seenB);
      games.push(game);
      if (!self) {
        const diff = Math.abs(g.scoreA - g.scoreB);
        if (!blowout || diff > blowout.difference) {
          blowout = { gameId: game.id, a: game.a, b: game.b, scoreA: g.scoreA, scoreB: g.scoreB, difference: diff, repetition: rep };
        }
      }
    }
  }

  const ratio = (x, y) => (y > 0 ? x / y : null);
  const stats = pool.map((st, i) => {
    const a = acc[i];
    return {
      name: st.name, description: st.description || "", rank: 0,
      games: a.games, rounds: a.rounds, totalPoints: a.points,
      avgPointsPerGame: ratio(a.points, a.games), avgPointsPerRound: ratio(a.points, a.rounds),
      wins: a.wins, draws: a.draws, losses: a.losses,
      intendedSplits: a.intendedSplits, splitRate: ratio(a.intendedSplits, a.rounds),
      mutualSplits: a.mutualSplits, mutualSplitRate: ratio(a.mutualSplits, a.rounds),
      stoleFirst: a.stoleFirst,
      robbed: a.robbed, retaliations: a.retaliations, retaliationRate: ratio(a.retaliations, a.robbed),
      exploitRounds: a.exploitRounds, exploitRate: ratio(a.exploitRounds, a.rounds),
      flips: a.flips, flipRate: ratio(a.flips, a.rounds),
      misreads: a.misreads, misreadRate: ratio(a.misreads, a.rounds),
    };
  });
  // Rank by average points per round (ties share a rank; listed by name).
  const ranked = stats.slice().sort((x, y) => (y.avgPointsPerRound - x.avgPointsPerRound) || byName(x, y));
  ranked.forEach((st, k) => {
    st.rank = k > 0 && st.avgPointsPerRound === ranked[k - 1].avgPointsPerRound ? ranked[k - 1].rank : k + 1;
  });

  const best = key => {
    let value = -Infinity;
    for (const st of stats) if (st[key] !== null && st[key] > value) value = st[key];
    return { names: stats.filter(st => st[key] === value).map(st => st.name), value };
  };

  const grid = f => names.map((_, i) => names.map((_, j) => f(i * n + j)));
  const matrix = {
    names,
    values: grid(k => ratio(mPoints[k], mRounds[k])),                // row's avg points per round vs column
    pointsPerGame: grid(k => ratio(mPoints[k], mGames[k])),          // row's avg score per game vs column
    opponentPointsPerGame: grid(k => ratio(mOppPoints[k], mGames[k])), // column's avg score in those games
    games: grid(k => mGames[k]),
    rowIsNoisy: oneSide,
  };

  return {
    version: 1,
    moveEncoding: MOVE_ENCODING,
    settings: s,
    payoffWarnings: payoffWarnings(s.payoffs),
    repetitionLengths,
    totalGames: games.length,
    totalRounds,
    strategies: ranked,
    matrix,
    highlights: {
      highestScorer: best("avgPointsPerRound"),
      mostCooperative: best("splitRate"),
      mostExploitative: best("exploitRate"),
      biggestBlowout: blowout,
    },
    games,
  };
}

// ---- Sanity checks (fixed settings; never the UI's values) ---------------
function runSanityChecks() {
  const out = [];
  const check = (name, fn) => {
    try {
      const r = fn();
      out.push({ name, pass: !!r.pass, expected: String(r.expected), actual: String(r.actual) });
    } catch (e) {
      out.push({ name, pass: false, expected: "no error", actual: "Error: " + (e && e.message) });
    }
  };
  // Test-only strategies (not part of STRATEGIES, so they never appear in the app).
  const FIXTURES = [
    { name: "Always Split", description: "Test fixture: always splits.", play() { return "split"; } },
    { name: "Always Steal", description: "Test fixture: always steals.", play() { return "steal"; } },
  ];
  const get = name => {
    const st = FIXTURES.find(x => x.name === name) || STRATEGIES.find(x => x.name === name);
    if (!st) throw new Error(`Strategy "${name}" not found.`);
    return st;
  };
  const base = { payoffs: { R: 3, P: 1, T: 5, S: 0 }, rounds: 100, lengthMode: "fixed", noise: 0,
    noiseMode: "both", repetitions: 1, seed: "sanity-check", selfPlay: false };
  const run = (over, strats) => runTournament({ ...base, ...over, payoffs: { ...base.payoffs, ...(over.payoffs || {}) } }, strats);
  // [score of `me`, score of `opp`] in their game (repetition 1).
  const scores = (res, me, opp) => {
    const g = res.games.find(x => x.repetition === 1 && ((x.a === me && x.b === opp) || (x.a === opp && x.b === me)));
    if (!g) throw new Error(`No game ${me} vs ${opp}.`);
    return g.a === me ? [g.scoreA, g.scoreB] : [g.scoreB, g.scoreA];
  };
  const gameKey = g => JSON.stringify([g.a, g.b, g.repetition, g.noisy]);
  const N = base.rounds;

  check("Noise 0: Always Split vs Always Split scores R×rounds each", () => {
    const res = run({ selfPlay: true }, [get("Always Split")]);
    const [a, b] = scores(res, "Always Split", "Always Split");
    const exp = 3 * N;
    return { pass: a === exp && b === exp, expected: `${exp} / ${exp}`, actual: `${a} / ${b}` };
  });

  check("Noise 0: Always Steal vs Always Split scores T×rounds and S×rounds", () => {
    const res = run({}, [get("Always Steal"), get("Always Split")]);
    const [a, b] = scores(res, "Always Steal", "Always Split");
    return { pass: a === 5 * N && b === 0, expected: `${5 * N} / 0`, actual: `${a} / ${b}` };
  });

  check("Noise 0: Tit for Tat vs Always Steal splits only on round 1", () => {
    const res = run({}, [get("Tit for Tat"), get("Always Steal")]);
    const g = res.games[0];
    const moves = g.a === "Tit for Tat" ? g.actualA : g.actualB;
    const splitRounds = [];
    for (let i = 0; i < moves.length; i++) if (moves[i] === "S") splitRounds.push(i + 1);
    return { pass: splitRounds.length === 1 && splitRounds[0] === 1, expected: "splits in rounds: 1", actual: "splits in rounds: " + splitRounds.join(", ") };
  });

  check("Custom payoffs are used (R = 4: Always Split self-play scores 4×rounds)", () => {
    const res = run({ selfPlay: true, payoffs: { R: 4 } }, [get("Always Split")]);
    const [a, b] = scores(res, "Always Split", "Always Split");
    return { pass: a === 4 * N && b === 4 * N, expected: `${4 * N} / ${4 * N}`, actual: `${a} / ${b}` };
  });

  const detStrats = () => ["Random", "Tit for Tat", "Joss", "Generous Tit for Tat", "Pavlov"].map(get);
  const detSettings = { noise: 0.1, repetitions: 3, lengthMode: "hidden", selfPlay: true };
  check("Same seed and settings give identical results", () => {
    const a = JSON.stringify(run(detSettings, detStrats()));
    const b = JSON.stringify(run(detSettings, detStrats()));
    return { pass: a === b, expected: "identical JSON", actual: a === b ? "identical JSON" : "JSON differs" };
  });

  check("A different seed gives different results (noise 10%)", () => {
    const a = run(detSettings, detStrats()), b = run({ ...detSettings, seed: "another-seed" }, detStrats());
    const sameMoves = a.games.filter((g, i) => g.actualA === b.games[i].actualA && g.actualB === b.games[i].actualB).length;
    return { pass: sameMoves < a.games.length, expected: `fewer than ${a.games.length} of ${a.games.length} games identical`, actual: `${sameMoves} of ${a.games.length} games identical` };
  });

  check("Adding strategies doesn't change existing pairings (Hidden, one-side noise 5%, 3 reps)", () => {
    const over = { noise: 0.05, noiseMode: "one-side", lengthMode: "hidden", repetitions: 3, selfPlay: true };
    const small = run(over, ["Tit for Tat", "Random", "Joss", "Pavlov"].map(get));
    const big = run(over, ["Tit for Tat", "Random", "Joss", "Pavlov", "Always Steal", "Gradual"].map(get));
    const bigByKey = new Map(big.games.map(g => [gameKey(g), g]));
    let same = 0;
    for (const g of small.games) {
      const h = bigByKey.get(gameKey(g));
      if (h && JSON.stringify({ ...g, id: 0 }) === JSON.stringify({ ...h, id: 0 })) same++;
    }
    return { pass: same === small.games.length, expected: `${small.games.length} of ${small.games.length} games identical`, actual: `${same} of ${small.games.length} games identical` };
  });

  check("Reordering the STRATEGIES array changes no results", () => {
    const over = { noise: 0.05, lengthMode: "hidden", rounds: 50, repetitions: 2, selfPlay: true };
    const a = JSON.stringify(run(over, STRATEGIES.slice()));
    const b = JSON.stringify(run(over, STRATEGIES.slice().reverse()));
    const rot = STRATEGIES.slice(5).concat(STRATEGIES.slice(0, 5));
    const c = JSON.stringify(run({ ...over, noiseMode: "one-side" }, STRATEGIES.slice()));
    const d = JSON.stringify(run({ ...over, noiseMode: "one-side" }, rot));
    const ok = a === b && c === d;
    return { pass: ok, expected: "identical JSON (reversed, and rotated in one-side mode)", actual: ok ? "identical JSON" : `reversed: ${a === b ? "same" : "differs"}, rotated: ${c === d ? "same" : "differs"}` };
  });

  check("Noise 50%: between 45% and 55% of moves are flipped", () => {
    const res = run({ noise: 0.5, rounds: 10000, repetitions: 3, selfPlay: true }, [get("Always Split"), get("Always Steal")]);
    let flips = 0, moves = 0;
    for (const g of res.games) {
      for (let i = 0; i < g.length; i++) {
        if (g.intendedA[i] !== g.actualA[i]) flips++;
        if (g.intendedB[i] !== g.actualB[i]) flips++;
      }
      moves += 2 * g.length;
    }
    const pct = 100 * flips / moves;
    return { pass: pct >= 45 && pct <= 55, expected: "45% to 55%", actual: `${pct.toFixed(2)}% (${flips.toLocaleString("en-US")} of ${moves.toLocaleString("en-US")} moves)` };
  });

  const probe = seen => ({ name: "Probe", description: "test", play({ totalRounds }) { seen.push(totalRounds); return "split"; } });

  check("Hidden mode: strategies receive totalRounds = null", () => {
    const seen = [];
    run({ lengthMode: "hidden", rounds: 20, repetitions: 20, selfPlay: true }, [probe(seen)]);
    const bad = seen.filter(v => v !== null).length;
    return { pass: bad === 0 && seen.length > 0, expected: `0 non-null values`, actual: `${bad} non-null of ${seen.length} calls` };
  });

  check("Hidden mode: average game length within 10% of N (N = 20, 2,000 games)", () => {
    let total = 0, count = 0;
    for (let k = 0; k < 20; k++) {
      const res = run({ lengthMode: "hidden", rounds: 20, repetitions: 100, selfPlay: true, seed: "len-" + k }, [get("Always Split")]);
      for (const g of res.games) { total += g.length; count++; }
    }
    const mean = total / count;
    return { pass: Math.abs(mean - 20) <= 2, expected: "18 to 22", actual: `${mean.toFixed(2)} (over ${count} games)` };
  });

  // Extra checks beyond the spec.
  check("Extra: strategy settings at their defaults change nothing", () => {
    const over = { noise: 0.05, repetitions: 2, selfPlay: true };
    const defaults = {};
    for (const st of STRATEGIES) for (const [k, d] of Object.entries(st.params || {})) (defaults[st.name] = defaults[st.name] || {})[k] = d.default;
    const same = JSON.stringify(run(over, STRATEGIES)) === JSON.stringify(run({ ...over, strategyParams: defaults }, STRATEGIES));
    return { pass: same && Object.keys(defaults).length > 0, expected: "identical JSON", actual: same ? "identical JSON" : "JSON differs" };
  });

  check("Extra: Generous Tit for Tat with forgiveness 1 always splits against Always Steal", () => {
    const res = run({ strategyParams: { "Generous Tit for Tat": { forgiveness: 1 } } }, [get("Generous Tit for Tat"), get("Always Steal")]);
    const g = res.games[0], moves = g.a === "Generous Tit for Tat" ? g.actualA : g.actualB;
    const steals = [...moves].filter(c => c === "X").length;
    return { pass: steals === 0 && res.settings.strategyParams["Generous Tit for Tat"].forgiveness === 1, expected: "0 steals", actual: `${steals} steals` };
  });

  check("Extra: a memory-one 1/0/1/0 strategy plays exactly like Tit for Tat", () => {
    if (typeof makeCustomStrategy !== "function") throw new Error("makeCustomStrategy is not loaded (custom-strategies.js).");
    const twin = makeCustomStrategy({ kind: "memory1", name: "Tit for Tat", p: { first: 1, cc: 1, cd: 0, dc: 1, dd: 0 } });
    const over = { noise: 0.05, perception: 0.02, repetitions: 2, selfPlay: true };
    const strip = r => JSON.stringify({ ...r, strategies: r.strategies.map(st => ({ ...st, description: "" })) });
    const a = strip(run(over, STRATEGIES)), b = strip(run(over, STRATEGIES.map(st => (st.name === "Tit for Tat" ? twin : st))));
    return { pass: a === b, expected: "identical results (descriptions aside)", actual: a === b ? "identical results" : "results differ" };
  });

  check("Extra: Tit for Tat written in the code editor plays exactly like the built-in one", () => {
    if (typeof makeCustomStrategy !== "function") throw new Error("makeCustomStrategy is not loaded (custom-strategies.js).");
    const code = 'function play({ theirMoves, round }) { return round === 1 ? "split" : theirMoves[round - 2]; }';
    const twin = makeCustomStrategy({ kind: "code", name: "Tit for Tat", description: "", code });
    const over = { noise: 0.05, repetitions: 2, selfPlay: true };
    const strip = r => JSON.stringify({ ...r, strategies: r.strategies.map(st => ({ ...st, description: "" })) });
    const a = strip(run(over, STRATEGIES)), b = strip(run(over, STRATEGIES.map(st => (st.name === "Tit for Tat" ? twin : st))));
    return { pass: a === b, expected: "identical results (descriptions aside)", actual: a === b ? "identical results" : "results differ" };
  });

  check("Extra: code-editor strategies can't use Math.random", () => {
    if (typeof makeCustomStrategy !== "function") throw new Error("makeCustomStrategy is not loaded (custom-strategies.js).");
    const bad = makeCustomStrategy({ kind: "code", name: "Dice", description: "", code: 'function play() { return Math.random() < 0.5 ? "split" : "steal"; }' });
    try { run({}, [bad, get("Always Split")]); }
    catch (e) { return { pass: /rng\(\)/.test(e.message), expected: "error asking for rng()", actual: e.message }; }
    return { pass: false, expected: "an error", actual: "no error" };
  });

  check("Extra: playing Alternator's moves by hand against Grim Trigger matches the engine's game", () => {
    if (typeof createPlayGame !== "function") throw new Error("createPlayGame is not loaded (play.js).");
    const game = createPlayGame({ bot: get("Grim Trigger"), payoffs: base.payoffs, rounds: 30, lengthMode: "fixed", noise: 0, perception: 0, seed: "play-check" });
    for (let r = 1; r <= 30; r++) game.play(r % 2 === 1 ? "split" : "steal");
    const rec = game.record();
    const g = run({ rounds: 30 }, [get("Alternator"), get("Grim Trigger")]).games[0]; // Alternator is side A (alphabetical)
    const ok = rec.botActual === g.actualB && rec.humanActual === g.actualA && rec.scores.human === g.scoreA && rec.scores.bot === g.scoreB;
    return { pass: ok, expected: `${g.actualB} (${g.scoreA}–${g.scoreB})`, actual: `${rec.botActual} (${rec.scores.human}–${rec.scores.bot})` };
  });

  check("Extra: in a played game the bot reacts to your played move, not the one you chose", () => {
    if (typeof createPlayGame !== "function") throw new Error("createPlayGame is not loaded (play.js).");
    const game = createPlayGame({ bot: get("Tit for Tat"), payoffs: base.payoffs, rounds: 100, lengthMode: "fixed", noise: 0.3, perception: 0, seed: "play-check-2" });
    while (!game.over) game.play("split");
    const rec = game.record();
    let flips = 0, wrong = 0;
    for (let t = 0; t < rec.rounds; t++) {
      if (rec.humanIntended[t] !== rec.humanActual[t]) flips++;
      if (t > 0 && rec.botIntended[t] !== rec.humanActual[t - 1]) wrong++;
    }
    return { pass: flips > 0 && wrong === 0, expected: "some of your moves flipped; Tit for Tat always copies your played move",
      actual: `${flips} flipped; ${wrong} bot moves not copying your played move` };
  });

  check("Extra: evolution keeps population shares summing to 100%", () => {
    if (typeof runEvolution !== "function") throw new Error("runEvolution is not loaded (evolution.js).");
    const table = payoffTable(runTournament({ ...base, noise: 0.05, selfPlay: true }, STRATEGIES));
    const ev = runEvolution(table, table.names.map((_, i) => i + 1), 300);
    const worst = Math.max(...ev.history.map(x => Math.abs(x.reduce((a, b) => a + b, 0) - 1)));
    return { pass: worst < 1e-9, expected: "every generation sums to 1 (within 1e-9)", actual: `largest error ${worst.toExponential(1)}` };
  });

  check("Extra: evolution: Always Steal takes over from Always Split", () => {
    if (typeof runEvolution !== "function") throw new Error("runEvolution is not loaded (evolution.js).");
    const table = payoffTable(runTournament({ ...base, selfPlay: true }, [get("Always Split"), get("Always Steal")]));
    const ev = runEvolution(table, [0.99, 0.01], 200);
    const steal = ev.summary.find(r => r.name === "Always Steal");
    return { pass: steal.final > 0.999, expected: "Always Steal share above 99.9%", actual: `${(100 * steal.final).toFixed(3)}%` };
  });

  check("Extra: population mix with one copy each matches the tournament without self-play", () => {
    if (typeof populationMix !== "function") throw new Error("populationMix is not loaded (evolution.js).");
    const strats = ["Tit for Tat", "Random", "Joss", "Gradual", "Pavlov"].map(get), over = { ...base, noise: 0.05, repetitions: 3 };
    const mix = populationMix(payoffTable(runTournament({ ...over, selfPlay: true }, strats)), strats.map(() => 1));
    const direct = runTournament({ ...over, selfPlay: false }, strats);
    const worst = Math.max(...direct.strategies.map(st => Math.abs(mix.rows.find(r => r.name === st.name).perGame - st.avgPointsPerGame)));
    return { pass: worst < 1e-9, expected: "same average score per game (within 1e-9)", actual: `largest difference ${worst.toExponential(1)}` };
  });

  check("Extra: spatial grid is repeatable and a one-strategy grid never changes", () => {
    if (typeof gridStep !== "function") throw new Error("gridStep is not loaded (evolution.js).");
    const table = payoffTable(runTournament({ ...base, selfPlay: true }, ["Tit for Tat", "Random", "Joss"].map(get)));
    const play = () => { let c = makeGrid(20, 3, "grid-check"); for (let k = 0; k < 15; k++) c = gridStep(c, 20, table).cells; return Array.from(c).join(""); };
    const repeatable = play() === play();
    const still = gridStep(new Int16Array(400).fill(1), 20, table).changed === 0;
    return { pass: repeatable && still, expected: "same grid twice; 0 cells change", actual: `${repeatable ? "same grid twice" : "grids differ"}; ${still ? "0 cells change" : "cells changed"}` };
  });

  check("Extra: misperception 0% gives the same results as no misperception setting", () => {
    const over = { noise: 0.05, noiseMode: "one-side", lengthMode: "hidden", repetitions: 2, selfPlay: true };
    const strats = ["Tit for Tat", "Random", "Pavlov", "Gradual"].map(get);
    const same = JSON.stringify(run(over, strats)) === JSON.stringify(run({ ...over, perception: 0 }, strats));
    return { pass: same, expected: "identical JSON", actual: same ? "identical JSON" : "JSON differs" };
  });

  check("Extra: misperception 50%: between 45% and 55% of moves are seen wrongly", () => {
    const res = run({ perception: 0.5, rounds: 10000, repetitions: 2 }, [get("Always Split"), get("Always Steal")]);
    let wrong = 0, seen = 0;
    for (const g of res.games) for (let i = 0; i < g.length; i++) {
      if (g.seenByA[i] !== g.actualB[i]) wrong++;
      if (g.seenByB[i] !== g.actualA[i]) wrong++;
      seen += 2;
    }
    const pct = 100 * wrong / seen;
    return { pass: pct >= 45 && pct <= 55, expected: "45% to 55%", actual: `${pct.toFixed(2)}% of ${seen.toLocaleString("en-US")}` };
  });

  check("Extra: with misperception, Tit for Tat copies what it saw, not what was played", () => {
    const res = run({ perception: 0.2, rounds: 500 }, [get("Tit for Tat"), get("Always Split")]);
    const g = res.games[0], tftIsA = g.a === "Tit for Tat";
    const moves = tftIsA ? g.actualA : g.actualB, saw = tftIsA ? g.seenByA : g.seenByB;
    let steals = 0, mismatches = 0;
    for (let i = 1; i < moves.length; i++) { if (moves[i] === "X") steals++; if (moves[i] !== saw[i - 1]) mismatches++; }
    return { pass: steals > 0 && mismatches === 0, expected: "some steals, every move = last move seen", actual: `${steals} steals, ${mismatches} moves not matching what it saw` };
  });

  check("Extra: a one-seed confidence run equals the ordinary tournament", () => {
    if (typeof runConfidence !== "function") throw new Error("runConfidence is not loaded (analysis.js).");
    const strats = ["Tit for Tat", "Random", "Joss"].map(get), over = { ...base, noise: 0.05, repetitions: 2 };
    const c = runConfidence(over, strats, 1), direct = runTournament(over, strats);
    const c3 = runConfidence(over, strats, 3);
    const ok = JSON.stringify(c.primary) === JSON.stringify(direct) && c3.confidence.seeds.length === 3 && c3.confidence.seeds[0] === over.seed;
    return { pass: ok, expected: "identical; 3-seed run starts with the base seed", actual: ok ? "identical; 3-seed run starts with the base seed" : "differs" };
  });

  check("Extra: matchup games equal the tournament's games for that pair", () => {
    if (typeof runMatchup !== "function") throw new Error("runMatchup is not loaded (analysis.js).");
    const a = get("Tit for Tat"), b = get("Random"), over = { ...base, noise: 0.05, repetitions: 3, selfPlay: false };
    const m = runMatchup(over, { a, b, games: 3 });
    const t = runTournament(over, [a, b]);
    const direct = t.games.map(g => (g.a === a.name ? g.scoreA - g.scoreB : g.scoreB - g.scoreA));
    const ok = JSON.stringify(m.differences) === JSON.stringify(direct);
    return { pass: ok, expected: direct.join(", "), actual: m.differences.join(", ") };
  });

  check("Extra: each map cell matches running that tournament directly", () => {
    if (typeof runSweep2D !== "function") throw new Error("runSweep2D is not loaded (sweep.js).");
    const strats = ["Tit for Tat", "Random", "Gradual"].map(get), mapBase = { ...base, repetitions: 2, selfPlay: true };
    const m = runSweep2D(mapBase, strats, { param: "noise", values: [0, 10], param2: "rounds", values2: [20, 50] });
    let same = 0;
    [[0, 0, 0, 20], [1, 0, 0.1, 20], [0, 1, 0, 50], [1, 1, 0.1, 50]].forEach(([i, j, noise, rounds]) => {
      const direct = runTournament({ ...mapBase, noise, rounds }, strats).strategies.map(st => [st.name, st.rank, st.avgPointsPerRound]);
      if (JSON.stringify(m.grid[j][i].strategies.map(st => [st.name, st.rank, st.avgPointsPerRound])) === JSON.stringify(direct)) same++;
    });
    return { pass: same === 4, expected: "4 of 4 cells identical", actual: `${same} of 4 cells identical` };
  });

  check("Extra: each sweep value matches running that tournament directly", () => {
    if (typeof runSweep !== "function") throw new Error("runSweep is not loaded (sweep.js).");
    const strats = ["Tit for Tat", "Random", "Joss", "Gradual"].map(get);
    const sweepBase = { ...base, noise: 0, repetitions: 3, selfPlay: true };
    const sw = runSweep(sweepBase, strats, { param: "noise", values: [0, 5, 20] });
    let same = 0;
    sw.points.forEach((pt, i) => {
      const direct = runTournament({ ...sweepBase, noise: [0, 0.05, 0.2][i] }, strats);
      if (JSON.stringify(pt.strategies) === JSON.stringify(direct.strategies) && JSON.stringify(pt.matrix) === JSON.stringify(direct.matrix)) same++;
    });
    return { pass: same === 3, expected: "3 of 3 values identical", actual: `${same} of 3 values identical` };
  });

  check("Extra: head-to-head per-game cells match the game score", () => {
    const res = run({}, [get("Always Steal"), get("Always Split")]);
    const m = res.matrix, i = m.names.indexOf("Always Steal"), j = m.names.indexOf("Always Split");
    const got = `${m.pointsPerGame[i][j]} vs ${m.opponentPointsPerGame[i][j]}; ${m.pointsPerGame[j][i]} vs ${m.opponentPointsPerGame[j][i]}; games ${m.games[i][j]}`;
    const exp = `${5 * N} vs 0; 0 vs ${5 * N}; games 1`;
    return { pass: got === exp, expected: exp, actual: got };
  });

  check("Extra: Fixed mode strategies receive totalRounds = N", () => {
    const seen = [];
    run({ rounds: 37, selfPlay: true }, [probe(seen)]);
    const bad = seen.filter(v => v !== 37).length;
    return { pass: bad === 0, expected: "all 37", actual: `${bad} wrong of ${seen.length} calls` };
  });

  check("Extra: an invalid move aborts with strategy, opponent, repetition and round", () => {
    const bad = { name: "Bad", description: "test", play({ round }) { return round === 3 ? "maybe" : "split"; } };
    try { run({}, [bad, get("Always Split")]); }
    catch (e) {
      const ok = e instanceof StrategyError && e.strategy === "Bad" && e.opponent === "Always Split" && e.repetition === 1 && e.round === 3;
      return { pass: ok, expected: "StrategyError: Bad vs Always Split, rep 1, round 3", actual: e.message };
    }
    return { pass: false, expected: "an error", actual: "no error" };
  });

  check("Extra: strategies cannot modify the move history", () => {
    const vandal = { name: "Vandal", description: "test", play({ theirMoves, round }) { if (round === 2) theirMoves[0] = "steal"; return "split"; } };
    try { run({}, [vandal, get("Always Split")]); }
    catch (e) { return { pass: /read-only/.test(e.message), expected: "error mentioning read-only", actual: e.message }; }
    return { pass: false, expected: "an error", actual: "no error" };
  });

  check("Extra: duplicate strategy names throw", () => {
    try { run({}, [get("Tit for Tat"), { ...get("Always Split"), name: "Tit for Tat" }]); }
    catch (e) { return { pass: /Duplicate/.test(e.message), expected: "error mentioning duplicate", actual: e.message }; }
    return { pass: false, expected: "an error", actual: "no error" };
  });

  if (typeof console !== "undefined" && console.table) console.table(out);
  return out;
}
