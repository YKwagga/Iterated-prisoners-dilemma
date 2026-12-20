"use strict";

/* =====================================================================
 * (1) STRATEGY DEFINITIONS
 *
 * To add a strategy, add one object to STRATEGIES. Nothing else is needed.
 *   name:        unique display name
 *   description: one sentence shown in the UI
 *   params (optional): adjustable settings shown on the Strategies page, e.g.
 *     { forgiveness: { label: "Forgiveness", min: 0, max: 1, step: 0.01, default: 0.1 } }
 *     (add integer: true for whole numbers). Their values arrive as `params`.
 *   play({ myMoves, theirMoves, round, totalRounds, rng, state, params }) -> "split" | "steal"
 *     myMoves:     your own past ACTUAL moves ("split" | "steal").
 *     theirMoves:  the opponent's past moves as you saw them (its actual moves,
 *        unless misperception is on). Both are read-only array-like views:
 *        indexing, .length, for..of, slice, filter etc. all work; writing throws.
 *     round:       1-based current round
 *     totalRounds: N in Fixed mode, null in Hidden mode
 *     rng():       seeded random number in [0, 1). Never use Math.random.
 *     state:       plain object, empty at the start of each game, for your own memory.
 *     params:      this strategy's settings (defaults unless changed), read-only.
 *        (`this` is a fresh per-game, per-side copy of the strategy object, so
 *         self-play instances never share memory.)
 * ===================================================================== */
const STRATEGIES = [
  // Coin flip every round.
  { name: "Random",
    description: "Splits or steals at random each round (50/50 unless changed).",
    params: { splitChance: { label: "Chance of splitting", min: 0, max: 1, step: 0.01, default: 0.5 } },
    play({ rng, params }) { return rng() < params.splitChance ? "split" : "steal"; } },

  // Nice, retaliatory, forgiving: mirror the opponent's previous move.
  { name: "Tit for Tat",
    description: "Splits first, then copies the opponent's last move.",
    play({ theirMoves, round }) { return round === 1 ? "split" : theirMoves[round - 2]; } },

  // Tit for Tat with a hostile opening.
  { name: "Suspicious Tit for Tat",
    description: "Like Tit for Tat, but steals on round 1.",
    play({ theirMoves, round }) { return round === 1 ? "steal" : theirMoves[round - 2]; } },

  // More forgiving: needs two steals in a row before retaliating.
  { name: "Tit for Two Tats",
    description: "Steals only if the opponent stole in both of the last two rounds.",
    play({ theirMoves, round }) {
      if (round <= 2) return "split";
      return theirMoves[round - 2] === "steal" && theirMoves[round - 3] === "steal" ? "steal" : "split";
    } },

  // Tit for Tat that sometimes forgives, which breaks echo chains caused by noise.
  { name: "Generous Tit for Tat",
    description: "Like Tit for Tat, but after an opponent steal it splits anyway with 10% probability.",
    params: { forgiveness: { label: "Forgiveness (chance of splitting after a steal)", min: 0, max: 1, step: 0.01, default: 0.1 } },
    play({ theirMoves, round, rng, params }) {
      if (round === 1 || theirMoves[round - 2] === "split") return "split";
      return rng() < params.forgiveness ? "split" : "steal";
    } },

  // Never forgives a single steal.
  { name: "Grim Trigger",
    description: "Splits until the opponent steals once, then steals forever.",
    play({ theirMoves, round, state }) {
      if (round > 1 && theirMoves[round - 2] === "steal") state.triggered = true;
      return state.triggered ? "steal" : "split";
    } },

  // Win-stay, lose-shift, defined by the opponent's move (not by payoff values).
  { name: "Pavlov",
    description: "Win-stay, lose-shift: splits first; then repeats its own last move if the opponent split last round, otherwise switches.",
    play({ myMoves, theirMoves, round }) {
      if (round === 1) return "split";
      const mine = myMoves[round - 2];
      if (theirMoves[round - 2] === "split") return mine;
      return mine === "split" ? "steal" : "split";
    } },

  // Punishment grows with the opponent's total number of steals; then calms down with two splits.
  { name: "Gradual",
    description: "Splits until the opponent steals. After the opponent's n-th steal in total, steals n times in a row, then splits twice. Steals during that sequence count towards the next punishment.",
    params: { calm: { label: "Calm-down splits after each punishment", min: 0, max: 10, step: 1, integer: true, default: 2 } },
    play({ theirMoves, round, state, params }) {
      if (round === 1) { state.n = 0; state.handled = 0; state.punish = 0; state.calm = 0; return "split"; }
      if (theirMoves[round - 2] === "steal") state.n++;      // total opponent steals so far
      if (state.punish > 0) { state.punish--; return "steal"; } // sequence in progress: not interrupted
      if (state.calm > 0) { state.calm--; return "split"; }
      if (state.n > state.handled) {                          // opponent stole since the last sequence began
        state.handled = state.n;
        state.punish = state.n - 1;                            // this steal + n-1 more = n steals
        state.calm = params.calm;
        return "steal";
      }
      return "split";
    } },

  // Sneaky Tit for Tat: occasionally steals when it would have split.
  { name: "Joss",
    description: "Like Tit for Tat, but whenever it would split it steals instead with 10% probability.",
    params: { sneakiness: { label: "Sneakiness (chance of stealing instead of splitting)", min: 0, max: 1, step: 0.01, default: 0.1 } },
    play({ theirMoves, round, rng, params }) {
      const base = round === 1 ? "split" : theirMoves[round - 2];
      return base === "split" && rng() < params.sneakiness ? "steal" : base;
    } },

  // Probes with a fixed opening, then exploits pushovers or falls back to Tit for Tat.
  { name: "Detective",
    description: "Opens split, steal, split, split. If the opponent stole in any of those 4 rounds, plays Tit for Tat; otherwise steals for the rest of the game.",
    play({ theirMoves, round, state }) {
      const opening = ["split", "steal", "split", "split"];
      if (round <= 4) return opening[round - 1];
      if (round === 5) state.retaliated = theirMoves.slice(0, 4).includes("steal");
      return state.retaliated ? theirMoves[round - 2] : "steal";
    } },

  // Cooperates as long as the opponent has split at least as often as it has stolen.
  { name: "Soft Majority",
    description: "Splits on round 1, then splits if the opponent's splits so far are at least as many as its steals, otherwise steals.",
    play({ theirMoves, round, state }) {
      if (round === 1) { state.splits = 0; state.steals = 0; return "split"; }
      if (theirMoves[round - 2] === "split") state.splits++; else state.steals++;
      return state.splits >= state.steals ? "split" : "steal";
    } },

  // Fixed alternating pattern.
  { name: "Alternator",
    description: "Splits, steals, splits, steals, and so on.",
    play({ round }) { return round % 2 === 1 ? "split" : "steal"; } },

  // Tit for Tat that owns up to its own noise mistakes. It remembers what it
  // chose (state.intended); if its move two rounds ago was flipped from split to
  // steal, the opponent's steal last round is taken as fair revenge and not answered.
  { name: "Contrite Tit for Tat",
    description: "Like Tit for Tat, but if noise turned its own split into a steal, it accepts the opponent's revenge steal without hitting back.",
    play({ myMoves, theirMoves, round, state }) {
      if (round === 1) state.intended = [];
      let move = round === 1 ? "split" : theirMoves[round - 2];
      if (move === "steal" && round >= 3 && state.intended[round - 3] === "split" && myMoves[round - 3] === "steal") move = "split";
      state.intended.push(move);
      return move;
    } },

  // Backward-induction temptation: only possible when the game length is known.
  { name: "Endgame Tit for Tat",
    description: "Like Tit for Tat, but steals in the last 2 rounds when it knows the game length (Fixed mode only).",
    params: { endSteals: { label: "Final rounds to steal", min: 0, max: 20, step: 1, integer: true, default: 2 } },
    play({ theirMoves, round, totalRounds, params }) {
      if (totalRounds !== null && round > totalRounds - params.endSteals) return "steal";
      return round === 1 ? "split" : theirMoves[round - 2];
    } },

  // Harsher Tit for Tat with a 3-round memory.
  { name: "Hard Tit for Tat",
    description: "Splits first; then steals if the opponent stole in any of the last 3 rounds.",
    params: { memory: { label: "Rounds remembered", min: 1, max: 10, step: 1, integer: true, default: 3 } },
    play({ theirMoves, params }) { return theirMoves.slice(-params.memory).includes("steal") ? "steal" : "split"; } },

  // Each opponent steal is punished twice.
  { name: "Two Tits for Tat",
    description: "Splits first; then steals if the opponent stole in either of the last 2 rounds, so every steal is answered twice.",
    params: { memory: { label: "Steals answered per steal", min: 1, max: 10, step: 1, integer: true, default: 2 } },
    play({ theirMoves, params }) { return theirMoves.slice(-params.memory).includes("steal") ? "steal" : "split"; } },

  // Recognises copies of itself by a signature opening, then colludes with them.
  { name: "Handshake",
    description: "Opens steal, split. If the opponent opened the same way, splits for the rest of the game; otherwise steals for the rest of the game.",
    play({ theirMoves, round, state }) {
      if (round === 1) return "steal";
      if (round === 2) return "split";
      if (round === 3) state.friend = theirMoves[0] === "steal" && theirMoves[1] === "split";
      return state.friend ? "split" : "steal";
    } },

  // Press & Dyson zero-determinant "Extort-2": split probability depends on last
  // round's outcome (mine/theirs). Tuned for the default payoffs T=5, R=3, P=1, S=0.
  { name: "Extortioner",
    description: "Zero-determinant 'Extort-2': splits first, then splits with probability 8/9 after both split, 1/2 after being robbed, 1/3 after robbing, and never after both stole. Tuned for the default payoffs.",
    play({ myMoves, theirMoves, round, rng }) {
      if (round === 1) return "split";
      const me = myMoves[round - 2], them = theirMoves[round - 2];
      const p = me === "split" ? (them === "split" ? 8 / 9 : 1 / 2) : (them === "split" ? 1 / 3 : 0);
      return rng() < p ? "split" : "steal";
    } },

  // Harsh partner of Soft Majority: needs a strict majority of opponent splits.
  { name: "Hard Majority",
    description: "Steals on round 1, then splits only if the opponent's splits so far outnumber its steals.",
    play({ theirMoves, round, state }) {
      if (round === 1) { state.splits = 0; state.steals = 0; return "steal"; }
      if (theirMoves[round - 2] === "split") state.splits++; else state.steals++;
      return state.splits > state.steals ? "split" : "steal";
    } },

  // Tit for Tat that tries to break out of long mutual-steal feuds.
  { name: "Peacemaker",
    description: "Like Tit for Tat, but after 3 rounds in a row in which both players stole, it offers a split.",
    params: { patience: { label: "Rounds of mutual stealing before a peace offer", min: 1, max: 10, step: 1, integer: true, default: 3 } },
    play({ myMoves, theirMoves, round, params }) {
      if (round === 1) return "split";
      const n = params.patience;
      if (round > n) {
        let feud = true;
        for (let k = round - 1 - n; k <= round - 2; k++) if (myMoves[k] !== "steal" || theirMoves[k] !== "steal") { feud = false; break; }
        if (feud) return "split";
      }
      return theirMoves[round - 2];
    } },
];
