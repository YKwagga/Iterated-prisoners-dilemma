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

registerPage({
  id: "home",
  label: "Home",
  hideSettings: true,
  init() {
    for (const b of document.querySelectorAll("[data-experiment]")) b.addEventListener("click", () => EXPERIMENTS[b.dataset.experiment]());
    // "Run a tournament" runs straight away with the current settings.
    document.querySelector('[data-home-run="tournament"]').addEventListener("click", e => { e.preventDefault(); goTo("tournament"); startRun(false); });
  },
});
