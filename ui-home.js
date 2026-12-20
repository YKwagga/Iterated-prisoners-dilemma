"use strict";

/* =====================================================================
 * UI page: Home — what the project is, the rules, one-click experiments
 * and links to every page. It is the first page and the landing page, and
 * the shared settings bar is hidden on it.
 * ===================================================================== */

// Puts the shared settings back to the standard ones (keeping the seed):
// default payoffs, 200 fixed rounds, no noise, 1 repetition, self-play on,
// every strategy selected with its default settings.
function applyStandardSettings(extra = {}) {
  const set = (id, v) => { $(id).value = String(v); };
  set("payT", 5); set("payR", 3); set("payP", 1); set("payS", 0);
  set("rounds", 200); $("lengthMode").value = "fixed";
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
  noise() { applyStandardSettings({ noise: 5 }); goTo("tournament"); startRun(false); },
  evolution() {
    applyStandardSettings();
    goTo("evolution");
    document.querySelector('[data-tab="evolution"]').click();
    $("evoStart").value = "equal";
    $("evoGens").value = "200";
    startEvolution();
  },
  play() {
    goTo("play");
    $("playBot").value = "random";
    $("playLength").value = "hidden";
    $("playRounds").value = "20";
    $("playErrors").checked = false;
    startPlay();
  },
};

// ---- Sample game in the hero -----------------------------------------------------
// One real 20-round game between two different built-in strategies, played
// by the engine with a fresh random seed (UI only). It changes only when
// the visitor deals another game.
function dealSampleGame() {
  const rand = n => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  const i = rand(STRATEGIES.length);
  let j = rand(STRATEGIES.length - 1);
  if (j >= i) j++;
  const settings = {
    payoffs: { T: 5, R: 3, P: 1, S: 0 }, rounds: 20, lengthMode: "fixed",
    noise: 0, noiseMode: "both", perception: 0, repetitions: 1,
    seed: "home-" + rand(1e9), selfPlay: false,
  };
  const g = runTournament(settings, [STRATEGIES[i], STRATEGIES[j]]).games[0];
  const player = (name, moves, score) => el("div", { class: "sg-player" },
    el("div", { class: "sg-head" },
      el("span", { class: "sg-name", text: name }),
      el("span", { class: "sg-score" }, String(score), el("span", { text: " points" }))),
    el("div", { class: "sg-moves", "aria-label": `${name}: ${[...moves].map(m => (m === "S" ? "split" : "steal")).join(", ")}` },
      ...[...moves].map(m => el("span", { class: "sq " + (m === "S" ? "split" : "steal") }))));
  $("sampleGame").replaceChildren(player(g.a, g.actualA, g.scoreA), player(g.b, g.actualB, g.scoreB));
}

registerPage({
  id: "home",
  label: "Home",
  hideSettings: true,
  init() {
    dealSampleGame();
    $("sampleDeal").addEventListener("click", dealSampleGame);
    for (const b of document.querySelectorAll("[data-experiment]")) b.addEventListener("click", () => EXPERIMENTS[b.dataset.experiment]());
  },
});
