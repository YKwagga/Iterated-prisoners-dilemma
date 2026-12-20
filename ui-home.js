"use strict";

/* =====================================================================
 * UI page: Home — what the project is, the rules, one-click experiments
 * and links to every page. It is the first page and the landing page, and
 * the shared settings bar is hidden on it.
 * ===================================================================== */

// Experiment settings, shown in the Home text and used when the experiment runs.
const EXPERIMENT = Object.freeze({ noise: 5, generations: 200, playRounds: 20 });

// Puts the shared settings back to the standard ones (keeping the seed):
// standard payoffs and length (STANDARD_GAME), fixed length, no noise,
// 1 repetition, self-play on, every strategy selected with its default settings.
function applyStandardSettings(extra = {}) {
  const set = (id, v) => { $(id).value = String(v); };
  const p = STANDARD_GAME.payoffs;
  set("payT", p.T); set("payR", p.R); set("payP", p.P); set("payS", p.S);
  set("rounds", STANDARD_GAME.rounds); $("lengthMode").value = "fixed";
  set("noiseNum", extra.noise || 0); set("noiseRange", extra.noise || 0);
  set("percNum", 0); set("percRange", 0); $("noiseMode").value = "both";
  set("reps", 1); $("selfPlay").checked = true; set("seeds", 1);
  $("strategyList").querySelectorAll("input[data-name]").forEach(c => { c.checked = true; });
  for (const input of $("strategyList").querySelectorAll("input[data-param]")) {
    const st = allStrategies().find(x => x.name === input.dataset.strat);
    input.value = String(st.params[input.dataset.param].default);
  }
  onFormChange();
}

// Each experiment sets things up, opens the right page and runs.
const EXPERIMENTS = {
  default() { applyStandardSettings(); goTo("tournament"); startRun(false); },
  noise() { applyStandardSettings({ noise: EXPERIMENT.noise }); goTo("tournament"); startRun(false); },
  evolution() {
    applyStandardSettings();
    goTo("evolution");
    document.querySelector('[data-tab="evolution"]').click();
    $("evoStart").value = "equal";
    $("evoGens").value = String(EXPERIMENT.generations);
    startEvolution();
  },
  play() {
    goTo("play");
    $("playBot").value = "random";
    $("playLength").value = "hidden";
    $("playRounds").value = String(EXPERIMENT.playRounds);
    $("playErrors").checked = false;
    startPlay();
  },
};

// Fills the numbers in the Home text from the shared constants, so the page
// can't drift from what the app actually does. The HTML keeps the same
// numbers as a fallback.
function fillHomeNumbers() {
  const p = STANDARD_GAME.payoffs;
  const values = { ...p, rounds: STANDARD_GAME.rounds, sampleRounds: SAMPLE_ROUNDS, strategies: STRATEGIES.length, ...EXPERIMENT };
  for (const e of document.querySelectorAll("[data-fill]")) e.textContent = String(values[e.dataset.fill]);
  // Payoff table: "3 · 3" on screen, "You 3, them 3" for screen readers.
  for (const td of document.querySelectorAll("table.payoff td[data-po]")) {
    const [mine, theirs] = td.dataset.po.split(" ").map(k => p[k]);
    td.replaceChildren(el("span", { "aria-hidden": "true", text: `${mine} · ${theirs}` }), el("span", { class: "sr", text: `You ${mine}, them ${theirs}` }));
  }
}

// ---- Sample game in the hero -----------------------------------------------------
// One real SAMPLE_ROUNDS-round game between two different built-in strategies,
// played by the engine. A numeric seed picks the pair and drives the game, so
// "#home?seed=N" replays the same game. It changes only when the visitor
// deals another game.
const sample = { seed: null, game: null };
const moveWord = m => (m === "S" ? "split" : "steal");

function seedFromHash() {
  const m = /[?&]seed=(\d{1,9})\b/.exec(location.hash);
  return m ? Number(m[1]) : null;
}

function dealSampleGame(seed) {
  if (seed === undefined) seed = 1 + (crypto.getRandomValues(new Uint32Array(1))[0] % 99999);
  const pick = makeStream("home-sample", seed);
  const i = Math.floor(pick() * STRATEGIES.length);
  let j = Math.floor(pick() * (STRATEGIES.length - 1));
  if (j >= i) j++;
  const settings = {
    payoffs: { ...STANDARD_GAME.payoffs }, rounds: SAMPLE_ROUNDS, lengthMode: "fixed",
    noise: 0, noiseMode: "both", perception: 0, repetitions: 1,
    seed: "home-" + seed, selfPlay: false,
  };
  const g = runTournament(settings, [STRATEGIES[i], STRATEGIES[j]]).games[0];
  sample.seed = seed;
  sample.game = g;
  renderSampleGame();
  $("sampleSeed").textContent = `seed ${seed}`;
  $("sgInfo").textContent = `${g.a} scored ${g.scoreA} points, ${g.b} ${g.scoreB}. Hover a square, or focus it and use the arrow keys, to read each round.`;
}

function renderSampleGame() {
  const g = sample.game;
  const n = g.actualA.length;
  // Round numbers under the strips, like a chart axis: 1, 5, 10, 15, 20 (decorative; each square is labelled).
  const index = el("div", { class: "sg-moves sg-index", "aria-hidden": "true" },
    ...Array.from({ length: n }, (_, r) => el("span", { text: r === 0 || (r + 1) % 5 === 0 ? String(r + 1) : "" })));
  const player = (row, name, moves, score) => el("div", { class: "sg-player" },
    el("div", { class: "sg-head" },
      el("span", { class: "sg-name", text: name }),
      el("span", { class: "sg-score" }, String(score), el("span", { text: " points" }))),
    el("div", { class: "sg-moves", role: "group", "aria-label": `${name}'s moves` },
      ...[...moves].map((m, r) => el("span", {
        class: "sq " + moveWord(m), role: "img", tabindex: row === 0 && r === 0 ? "0" : "-1",
        "data-row": String(row), "data-round": String(r),
        "aria-label": `Round ${r + 1}: ${moveWord(m)}`, title: `Round ${r + 1}: ${moveWord(m)}`,
      }))));
  $("sampleGame").style.setProperty("--rounds", String(n));
  $("sampleGame").replaceChildren(player(0, g.a, g.actualA, g.scoreA), player(1, g.b, g.actualB, g.scoreB), index);
}

// Readout for the round under the pointer or keyboard focus.
function describeRound(r) {
  const g = sample.game;
  $("sgInfo").textContent = `Round ${r + 1}: ${g.a} ${moveWord(g.actualA[r])}, ${g.b} ${moveWord(g.actualB[r])}.`;
}

// Arrow keys move along a strip; up/down switch strips; Home/End jump to the ends.
// One square at a time is in the tab order (roving tabindex).
function onSampleKey(e) {
  const sq = e.target.closest(".sq[data-round]");
  if (!sq) return;
  const n = sample.game.actualA.length;
  let row = Number(sq.dataset.row), r = Number(sq.dataset.round);
  if (e.key === "ArrowRight") r = Math.min(n - 1, r + 1);
  else if (e.key === "ArrowLeft") r = Math.max(0, r - 1);
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") row = 1 - row;
  else if (e.key === "Home") r = 0;
  else if (e.key === "End") r = n - 1;
  else return;
  e.preventDefault();
  const next = $("sampleGame").querySelector(`.sq[data-row="${row}"][data-round="${r}"]`);
  sq.tabIndex = -1;
  next.tabIndex = 0;
  next.focus();
}

async function copySampleLink() {
  const url = `${location.href.split("#")[0]}#home?seed=${sample.seed}`;
  try {
    await navigator.clipboard.writeText(url);
    $("sgInfo").textContent = `Link copied: ${url}`;
  } catch {
    $("sgInfo").textContent = `Link to this game: ${url}`;
  }
}

registerPage({
  id: "home",
  label: "Home",
  hideSettings: true,
  init() {
    fillHomeNumbers();
    const seed = seedFromHash();
    dealSampleGame(seed === null ? undefined : seed);
    $("sampleDeal").addEventListener("click", () => {
      if (seedFromHash() !== null) history.replaceState(null, "", "#home");
      dealSampleGame();
    });
    $("sampleSeed").addEventListener("click", copySampleLink);
    const strip = $("sampleGame");
    strip.addEventListener("keydown", onSampleKey);
    const read = e => { const sq = e.target.closest(".sq[data-round]"); if (sq) describeRound(Number(sq.dataset.round)); };
    strip.addEventListener("mouseover", read);
    strip.addEventListener("focusin", read);
    for (const b of document.querySelectorAll("[data-experiment]")) b.addEventListener("click", () => EXPERIMENTS[b.dataset.experiment]());
  },
  onShow() {
    // A "#home?seed=N" link opened while the app is already loaded.
    const seed = seedFromHash();
    if (seed !== null && seed !== sample.seed) dealSampleGame(seed);
  },
});
