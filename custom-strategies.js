"use strict";

/* =====================================================================
 * (1b) CUSTOM STRATEGIES  (no DOM code)
 *
 * Strategies you make on the Strategies page, kept apart from the built-in
 * STRATEGIES list (the sanity checks only ever use the built-ins):
 *   memory-one: chances of splitting on round 1 and after each kind of last
 *               round (both split / you were robbed / you robbed / both stole)
 *   code:       your own play() function, typed into the editor
 * Each is described by a plain "spec" (saved in the browser by the UI) and
 * turned into a normal strategy object by makeCustomStrategy(spec).
 * allStrategies() = built-ins followed by customs; the UI uses it everywhere.
 * ===================================================================== */
const CUSTOM_STRATEGIES = [];
function allStrategies() { return STRATEGIES.concat(CUSTOM_STRATEGIES); }

// ---- Memory-one ------------------------------------------------------------------
// p = chances of splitting: first (round 1), cc (both split), cd (you split,
// they stole), dc (you stole, they split), dd (both stole). "You"/"they" are
// actual moves as this strategy saw them.
const MEMORY_ONE_KEYS = ["first", "cc", "cd", "dc", "dd"];
const MEMORY_ONE_PRESETS = [
  { name: "Tit for Tat", p: { first: 1, cc: 1, cd: 0, dc: 1, dd: 0 } },
  { name: "Pavlov", p: { first: 1, cc: 1, cd: 0, dc: 0, dd: 1 } },
  { name: "Generous Tit for Tat", p: { first: 1, cc: 1, cd: 0.1, dc: 1, dd: 0.1 } },
  { name: "Extort-2", p: { first: 1, cc: 8 / 9, cd: 0.5, dc: 1 / 3, dd: 0 } },
  { name: "Always split", p: { first: 1, cc: 1, cd: 1, dc: 1, dd: 1 } },
  { name: "Always steal", p: { first: 0, cc: 0, cd: 0, dc: 0, dd: 0 } },
  { name: "Random", p: { first: 0.5, cc: 0.5, cd: 0.5, dc: 0.5, dd: 0.5 } },
];
function describeMemoryOne(p) {
  const pct = v => `${+(v * 100).toFixed(1)}%`;
  return `Memory-one: splits with ${pct(p.first)} on round 1; afterwards ${pct(p.cc)} after both split, ` +
    `${pct(p.cd)} after being robbed, ${pct(p.dc)} after robbing, ${pct(p.dd)} after both stole.`;
}

// ---- Code -------------------------------------------------------------------------------
// The editor's code must define function play({...}). It runs in your browser
// like the rest of the page; Math.random is blocked (best effort) so results
// stay reproducible: use rng() instead.
const SAFE_MATH = new Proxy(Math, {
  get(target, prop) {
    if (prop === "random") throw new Error("Use rng() instead of Math.random() so results can be reproduced.");
    return Reflect.get(target, prop);
  },
});
const CODE_TEMPLATE = `// Return "split" or "steal".
// myMoves / theirMoves: past moves ("split" | "steal"), read-only
// round: 1, 2, ...; totalRounds: N in Fixed mode, null in Hidden mode
// rng(): random number in [0, 1) (Math.random is blocked)
// state: an object that starts empty every game, for your own memory
function play({ myMoves, theirMoves, round, totalRounds, rng, state }) {
  if (round === 1) return "split";
  // Copy the opponent's last move, but forgive a steal 1 time in 5.
  const last = theirMoves[round - 2];
  if (last === "steal" && rng() < 0.2) return "split";
  return last;
}
`;
function compileStrategyCode(code) {
  let factory;
  try {
    factory = new Function("Math", `"use strict";\n${code}\n;return typeof play === "function" ? play : undefined;`);
  } catch (e) {
    throw new Error(`The code has a syntax error: ${e.message}`);
  }
  const fn = factory(SAFE_MATH);
  if (typeof fn !== "function") throw new Error("Define a function called play, e.g. function play({ theirMoves, round }) { ... }");
  return fn;
}

// ---- Specs ------------------------------------------------------------------------------
// spec = { kind: "memory1", name, p: {first, cc, cd, dc, dd} }
//      | { kind: "code", name, description, code }
function validateCustomSpec(spec, takenNames) {
  const errors = [];
  const name = typeof spec.name === "string" ? spec.name.trim() : "";
  if (!name) errors.push("Give the strategy a name.");
  else if (name.length > 60) errors.push("Keep the name under 60 characters.");
  else if (takenNames.includes(name)) errors.push(`"${name}" is already taken; pick another name.`);
  if (spec.kind === "memory1") {
    for (const k of MEMORY_ONE_KEYS) {
      const v = spec.p && spec.p[k];
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1) { errors.push("Every chance must be a number from 0 to 1."); break; }
    }
  } else if (spec.kind === "code") {
    if (typeof spec.code !== "string" || !spec.code.trim()) errors.push("Write some code.");
    else { try { compileStrategyCode(spec.code); } catch (e) { errors.push(e.message); } }
  } else errors.push("Unknown kind of strategy.");
  return errors;
}
function makeCustomStrategy(spec) {
  const name = spec.name.trim();
  if (spec.kind === "memory1") {
    const p = { ...spec.p };
    return {
      name, description: describeMemoryOne(p), custom: { kind: "memory1", name, p },
      play({ myMoves, theirMoves, round, rng }) {
        let chance;
        if (round === 1) chance = p.first;
        else {
          const me = myMoves[round - 2], them = theirMoves[round - 2];
          chance = me === "split" ? (them === "split" ? p.cc : p.cd) : (them === "split" ? p.dc : p.dd);
        }
        // 0 and 1 never call rng(), so pure strategies stay pure.
        if (chance >= 1) return "split";
        if (chance <= 0) return "steal";
        return rng() < chance ? "split" : "steal";
      },
    };
  }
  const fn = compileStrategyCode(spec.code);
  const description = (spec.description || "").trim() || "Your own code.";
  return {
    name, description, custom: { kind: "code", name, description, code: spec.code },
    play(args) { return fn.call(this, args); },
  };
}
