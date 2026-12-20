"use strict";

/* =====================================================================
 * (2e) PLAY AGAINST A BOT  (no DOM code; uses the engine's building blocks)
 *
 * createPlayGame(options) starts a game between a human and one strategy
 * and returns an object whose play("split" | "steal") plays one round.
 * The bot sees exactly what it would see in a tournament: the human's
 * actual moves (or its possibly wrong view of them with misperception),
 * never the human's intended moves, and totalRounds only in Fixed mode.
 *
 * options = { bot, payoffs: {R, P, T, S}, rounds, lengthMode: "fixed"|"hidden",
 *             noise, perception, seed, strategyParams (optional) }
 * Mistakes and misperception (0..0.5) apply to both players.
 * ===================================================================== */
const PLAY_MAX_ROUNDS = 100;

function validatePlay(o) {
  const errors = [];
  if (!o.bot || typeof o.bot.play !== "function") errors.push("Pick an opponent.");
  if (!Number.isInteger(o.rounds) || o.rounds < 1 || o.rounds > PLAY_MAX_ROUNDS) errors.push(`Rounds must be a whole number from 1 to ${PLAY_MAX_ROUNDS}.`);
  if (o.lengthMode !== "fixed" && o.lengthMode !== "hidden") errors.push('Game length must be "fixed" or "hidden".');
  for (const k of ["R", "P", "T", "S"]) if (!o.payoffs || !Number.isFinite(o.payoffs[k])) errors.push(`Payoff ${k} must be a number.`);
  for (const [k, label] of [["noise", "Mistakes"], ["perception", "Misperception"]]) {
    if (!Number.isFinite(o[k]) || o[k] < 0 || o[k] > LIMITS.noiseMax) errors.push(`${label} must be between 0% and 50%.`);
  }
  if (typeof o.seed !== "string" || !o.seed) errors.push("A seed is needed.");
  return errors;
}

function createPlayGame(o) {
  const errors = validatePlay(o);
  if (errors.length) throw new Error("Invalid game: " + errors.join(" "));
  const { bot, noise, perception, seed } = o;
  // Hidden mode: the same length rule as tournaments (round 1 always happens,
  // then the game ends with probability 1/N after each round).
  const L = o.lengthMode === "fixed" ? o.rounds : drawHiddenLength(seed, 1, o.rounds);
  const pay = [o.payoffs.R, o.payoffs.S, o.payoffs.T, o.payoffs.P]; // index = myMove * 2 + theirMove
  const humanInt = new Uint8Array(L), humanAct = new Uint8Array(L), botInt = new Uint8Array(L), botAct = new Uint8Array(L);
  const humanSeen = new Uint8Array(L); // the bot's moves as the human saw them
  const botSeen = new Uint8Array(L);   // the human's moves as the bot saw them
  const rngBot = makeStream(seed, "play", "strategy");
  const noiseHuman = makeStream(seed, "play", "noise", "human"), noiseBot = makeStream(seed, "play", "noise", "bot");
  const percHuman = makeStream(seed, "play", "perception", "human"), percBot = makeStream(seed, "play", "perception", "bot");
  const counter = { t: 0 };
  const botMine = makeHistoryView(botAct, counter);
  const botTheirs = makeHistoryView(perception > 0 ? botSeen : humanAct, counter);
  const inst = Object.create(bot), state = {};
  const params = strategyParamValues(bot, o.strategyParams);
  const totalRounds = o.lengthMode === "fixed" ? o.rounds : null;
  let scoreHuman = 0, scoreBot = 0;
  const S = move => (move ? "steal" : "split");

  return {
    bot: bot.name,
    get round() { return counter.t + 1; },
    get over() { return counter.t >= L; },
    get scores() { return { human: scoreHuman, bot: scoreBot }; },
    // Plays one round; humanMove is "split" or "steal".
    play(humanMove) {
      if (counter.t >= L) throw new Error("The game is over.");
      if (humanMove !== "split" && humanMove !== "steal") throw new Error('Move must be "split" or "steal".');
      const t = counter.t;
      const b = callStrategy(inst, { myMoves: botMine, theirMoves: botTheirs, round: t + 1, totalRounds, rng: rngBot, state, params }, bot.name, "You", 1);
      const h = humanMove === "steal" ? 1 : 0;
      const hA = noise > 0 && noiseHuman() < noise ? 1 - h : h;
      const bA = noise > 0 && noiseBot() < noise ? 1 - b : b;
      humanInt[t] = h; humanAct[t] = hA; botInt[t] = b; botAct[t] = bA;
      humanSeen[t] = perception > 0 && percHuman() < perception ? 1 - bA : bA;
      botSeen[t] = perception > 0 && percBot() < perception ? 1 - hA : hA;
      const ph = pay[hA * 2 + bA], pb = pay[bA * 2 + hA];
      scoreHuman += ph; scoreBot += pb;
      counter.t = t + 1;
      return {
        round: t + 1, over: counter.t >= L,
        human: { intended: S(h), actual: S(hA), flipped: h !== hA, points: ph },
        bot: { actual: S(bA), seen: S(humanSeen[t]), points: pb }, // what the human is shown: "seen"
        scores: { human: scoreHuman, bot: scoreBot },
      };
    },
    // The full record, for the reveal at the end (S = split, X = steal).
    record() {
      const n = counter.t, enc = a => encodeMoves(a.subarray(0, n));
      return { bot: bot.name, length: L, rounds: n, scores: { human: scoreHuman, bot: scoreBot },
        humanIntended: enc(humanInt), humanActual: enc(humanAct), botIntended: enc(botInt), botActual: enc(botAct),
        humanSaw: enc(humanSeen), botSaw: enc(botSeen) };
    },
  };
}
