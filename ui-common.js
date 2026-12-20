"use strict";

/* =====================================================================
 * (3) USER INTERFACE — shared pieces
 *
 * Helpers, navigation between pages, the shared settings bar (with game
 * presets), busy state, errors and downloads. Each page lives in its own
 * ui-<page>.js file and registers itself with registerPage(); pages appear
 * in the navigation in the order their files are loaded.
 * ===================================================================== */
const $ = id => document.getElementById(id);
// Canvas labels use the page font (the --font variable in style.css).
const CANVAS_FONT = getComputedStyle(document.documentElement).getPropertyValue("--font").trim() || "Georgia, serif";
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k === "style") e.style.cssText = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const k of kids) if (k !== null && k !== undefined) e.append(k);
  return e;
}
const fmtNum = (v, d = 2) => v === null || v === undefined ? "—"
  : Number.isInteger(v) ? v.toLocaleString("en-US")
  : v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtPct = v => (v === null || v === undefined ? "—" : (v * 100).toFixed(1) + "%");
const fmt3 = v => (v === null || v === undefined ? "—" : v.toFixed(3));
const fmtNoise = noise => `${+(noise * 100).toFixed(2)}%`;
const fmtMs = ms => (ms < 1000 ? Math.round(ms) + " ms" : (ms / 1000).toFixed(2) + " s");

// Colours come from CSS variables in style.css, so the stylesheet controls the theme.
function themeColor(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
// Red (low) to green (high); saturation and lightness come from style.css.
function heat(v, min, max) {
  const f = max > min ? (v - min) / (max - min) : 0.5;
  return `hsl(${Math.round(f * 120)}, var(--heat-s), var(--heat-l))`;
}

function randomSeed() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(a[0]);
}

// ---- Pages -------------------------------------------------------------------
// registerPage({ id, label, init, onShow, onSettingsChange, hidden, hideSettings }). The
// address (#id) picks the page, so the browser's back button and links work.
// hidden: true leaves the page out of the navigation (still reachable by #id);
// hideSettings: true hides the shared settings bar on that page.
const PAGES = [];
function registerPage(page) { PAGES.push(page); }
function currentPageId() {
  const id = location.hash.slice(1).split("?")[0];   // "#home?seed=1" opens home
  return PAGES.some(p => p.id === id) ? id : PAGES[0].id;
}
function showPage(id) {
  for (const p of PAGES) document.querySelector(`.view[data-page="${p.id}"]`).hidden = p.id !== id;
  for (const a of $("nav").children) {
    const on = a.dataset.page === id;
    a.classList.toggle("active", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  const nav = $("nav"), active = nav.querySelector("a.active");
  if (active && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = active.offsetLeft - nav.offsetLeft - 16;
  const page = PAGES.find(p => p.id === id);
  $("settingsBar").hidden = !!page.hideSettings;
  document.title = page.id === "home" ? "Iterated Prisoner's Dilemma" : `${page.label} · Iterated Prisoner's Dilemma`;
  if (page.onShow) page.onShow();
}
function goTo(id) {
  if (location.hash === "#" + id) showPage(id); else location.hash = id;
}

// ---- Tabs inside a card ---------------------------------------------------------
// <div class="tabs" data-tabs="x"><button data-tab="a">…</div> plus sibling
// elements with data-panel="a". onChange(name) runs after a switch.
function setupTabs(name, onChange) {
  const bar = document.querySelector(`.tabs[data-tabs="${name}"]`);
  const show = tab => {
    for (const b of bar.querySelectorAll("[data-tab]")) {
      const on = b.dataset.tab === tab;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    }
    for (const p of bar.parentElement.querySelectorAll(":scope > [data-panel]")) p.hidden = p.dataset.panel !== tab;
    if (onChange) onChange(tab);
  };
  bar.addEventListener("click", e => { const b = e.target.closest("[data-tab]"); if (b) show(b.dataset.tab); });
  show(bar.querySelector("[data-tab]:not([hidden])").dataset.tab);  // first visible tab
  return show;
}

// ---- Standard game -----------------------------------------------------------------
// The standard Prisoner's Dilemma numbers, shared by the presets, the Home
// page text and its one-click experiments. (The form's default values in
// index.html and the engine's sanity-test fixture keep their own copies.)
const STANDARD_GAME = Object.freeze({ payoffs: Object.freeze({ T: 5, R: 3, P: 1, S: 0 }), rounds: 200 });
const SAMPLE_ROUNDS = 20;   // length of the example game on the Home page

// ---- Game presets --------------------------------------------------------------
const GAME_PRESETS = [
  { id: "pd", name: "Prisoner's Dilemma", payoffs: { ...STANDARD_GAME.payoffs },
    about: "Stealing always pays more on the round, yet both splitting beats both stealing." },
  { id: "chicken", name: "Chicken", payoffs: { T: 5, R: 3, P: 0, S: 1 },
    about: "Both stealing is the worst outcome, so the best reply is the opposite of what the other does." },
  { id: "stag", name: "Stag Hunt", payoffs: { T: 3, R: 4, P: 2, S: 0 },
    about: "Both splitting is best for everyone, but splitting alone is risky: the problem is trust, not temptation." },
  { id: "harmony", name: "Harmony", payoffs: { T: 3, R: 4, P: 1, S: 2 },
    about: "Splitting is always the better move. There is no dilemma." },
  { id: "deadlock", name: "Deadlock", payoffs: { T: 3, R: 1, P: 2, S: 0 },
    about: "Both stealing is the best outcome for both, so cooperation never pays." },
];
function matchPreset(p) {
  return GAME_PRESETS.find(g => ["T", "R", "P", "S"].every(k => g.payoffs[k] === p[k])) || null;
}
function setupPresets() {
  const sel = $("preset");
  for (const g of GAME_PRESETS) sel.append(el("option", { value: g.id, text: `${g.name} (T ${g.payoffs.T}, R ${g.payoffs.R}, P ${g.payoffs.P}, S ${g.payoffs.S})` }));
  sel.append(el("option", { value: "custom", text: "Custom" }));
  sel.addEventListener("change", () => {
    const g = GAME_PRESETS.find(x => x.id === sel.value);
    if (!g) return;
    $("payT").value = g.payoffs.T; $("payR").value = g.payoffs.R; $("payP").value = g.payoffs.P; $("payS").value = g.payoffs.S;
    onFormChange();
  });
}

// ---- Shared settings ---------------------------------------------------------------
function readNumber(id) {
  const raw = $(id).value.trim();
  return raw === "" ? NaN : Number(raw);
}
function readSettings() {
  return {
    payoffs: { R: readNumber("payR"), P: readNumber("payP"), T: readNumber("payT"), S: readNumber("payS") },
    rounds: readNumber("rounds"),
    lengthMode: $("lengthMode").value,
    noise: readNumber("noiseNum") / 100,
    noiseMode: $("noiseMode").value,
    perception: readNumber("percNum") / 100,
    repetitions: readNumber("reps"),
    seed: $("seed").value,
    selfPlay: $("selfPlay").checked,
    strategyParams: readStrategyParams(),
  };
}
// "no noise", "mistakes 5%", "mistakes 2% · misread 5% on one side", ...
function errorsPart(s) {
  const bits = [];
  if (!Number.isFinite(s.noise)) bits.push("mistakes ?"); else if (s.noise > 0) bits.push(`mistakes ${fmtNoise(s.noise)}`);
  const perc = s.perception === undefined ? 0 : s.perception;
  if (!Number.isFinite(perc)) bits.push("misread ?"); else if (perc > 0) bits.push(`misread ${fmtNoise(perc)}`);
  if (!bits.length) return "no noise";
  return bits.join(", ") + (s.noiseMode === "one-side" ? " on one side" : "");
}
function paramChanges(s) {
  return Object.values(s.strategyParams || {}).reduce((n, o) => n + Object.keys(o).length, 0);
}
// "Generous Tit for Tat: forgiveness 0.3; Joss: sneakiness 0.2"
function paramChangesText(s) {
  return Object.entries(s.strategyParams || {}).map(([name, o]) => `${name}: ${Object.entries(o).map(([k, v]) => `${k} ${v}`).join(", ")}`).join("; ");
}
// One-line description of a settings object (live form or a result's settings).
function settingsParts(s, nStrategies) {
  const v = x => (typeof x === "number" && Number.isFinite(x) ? String(+x.toFixed(4)) : "?");
  const p = s.payoffs, preset = matchPreset(p);
  return [
    `${preset ? preset.name : "Custom payoffs"} (T ${v(p.T)}, R ${v(p.R)}, P ${v(p.P)}, S ${v(p.S)})`,
    s.lengthMode === "hidden" ? `~${v(s.rounds)} rounds, hidden length` : `${v(s.rounds)} rounds`,
    errorsPart(s),
    `${v(s.repetitions)} repetition${s.repetitions === 1 ? "" : "s"}`,
    `seed ${s.seed === "" ? "?" : s.seed}`,
    `self-play ${s.selfPlay ? "on" : "off"}`,
    ...(paramChanges(s) ? [`${paramChanges(s)} strategy setting${paramChanges(s) === 1 ? "" : "s"} changed`] : []),
    `${nStrategies} strateg${nStrategies === 1 ? "y" : "ies"}`,
  ];
}
// Validates the shared settings, marks field errors, updates the settings bar.
// Returns { settings, strategies, errors }.
function checkForm() {
  const settings = readSettings();
  const strategies = selectedStrategies();
  const errors = validateSettings(settings, strategies);
  document.querySelectorAll("[data-err]").forEach(s => { s.textContent = ""; });
  for (const e of errors) {
    const span = document.querySelector(`[data-err="${e.field}"]`);
    if (span) span.textContent = (span.textContent ? span.textContent + " " : "") + e.message;
  }
  // Preset and payoff warning.
  const preset = matchPreset(settings.payoffs);
  $("preset").value = preset ? preset.id : "custom";
  $("presetAbout").textContent = preset ? preset.about : "Your own payoffs.";
  const warns = payoffWarnings(settings.payoffs);
  $("payoffWarn").hidden = warns.length === 0;
  $("payoffWarn").textContent = warns.length ? `${preset ? preset.name + " is" : "These payoffs are"} not a true Prisoner's Dilemma: ${warns.join(" ")}` : "";
  // Settings bar summary. Strategy parts link to the Strategies page.
  const parts = settingsParts(settings, strategies.length);
  const line = $("settingsLine");
  line.replaceChildren();
  parts.forEach((t, i) => {
    if (i) line.append(el("span", { class: "dot", text: "·" }));
    if (i === parts.length - 1) line.append(el("a", { href: "#strategies", text: t, title: "Choose strategies" }));
    else if (t.endsWith("changed")) line.append(el("a", { href: "#strategies", text: t, title: paramChangesText(settings) }));
    else line.append(el("span", { text: t }));
  });
  const fieldErrors = errors.filter(e => e.field !== "strategies" && !e.field.startsWith("param:")).length;
  if (fieldErrors) line.append(el("span", { class: "dot", text: "·" }), el("span", { class: "err", text: "fix the settings marked in red" }));
  if (errors.some(e => e.field === "strategies")) line.append(el("span", { class: "dot", text: "·" }), el("a", { class: "err", href: "#strategies", text: "choose more strategies" }));
  if (errors.some(e => e.field.startsWith("param:"))) line.append(el("span", { class: "dot", text: "·" }), el("a", { class: "err", href: "#strategies", text: "fix a strategy setting" }));
  return { settings, strategies, errors };
}
function openSettings(open) {
  $("settingsBody").hidden = !open;
  $("settingsToggle").textContent = open ? "Done" : "Edit settings";
  $("settingsToggle").setAttribute("aria-expanded", open ? "true" : "false");
}
// Opens the settings or goes to the Strategies page, depending on what's wrong.
function revealErrors(errors) {
  const onStrategiesPage = e => e.field === "strategies" || e.field.startsWith("param:");
  if (errors.some(e => !onStrategiesPage(e))) openSettings(true);
  else if (errors.some(onStrategiesPage)) goTo("strategies");
}
function onFormChange() {
  const form = checkForm();
  for (const p of PAGES) if (p.onSettingsChange) p.onSettingsChange(form);
}

// ---- Busy state and errors -------------------------------------------------------
// Buttons marked data-busy are disabled while anything is running.
function setBusy(busy) {
  document.querySelectorAll("[data-busy]").forEach(b => { b.disabled = busy; });
}
function showError(msg) {
  $("errorBox").hidden = !msg;
  $("errorBox").textContent = msg || "";
}
function errorText(e) {
  return (e && e.name === "StrategyError" ? "Tournament aborted. " : "Error: ") + (e && e.message ? e.message : String(e));
}

// ---- Downloads ---------------------------------------------------------------------
function safeSeed(seed) { return String(seed).replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 60) || "seed"; }
function download(filename, mime, text) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = el("a", { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function csvCell(v) {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// ---- Start-up --------------------------------------------------------------------------
function initApp() {
  loadCustoms(); // saved custom strategies, before any page lists strategies (ui-strategies.js)
  for (const p of PAGES) if (!p.hidden) $("nav").append(el("a", { href: "#" + p.id, "data-page": p.id, text: p.label }));
  setupPresets();
  $("seed").value = randomSeed();
  $("newSeed").addEventListener("click", () => { $("seed").value = randomSeed(); onFormChange(); });
  $("settingsToggle").addEventListener("click", () => openSettings($("settingsBody").hidden));
  // Slider + number pairs kept in sync.
  for (const [range, num] of [["noiseRange", "noiseNum"], ["percRange", "percNum"]]) {
    $(range).addEventListener("input", () => { $(num).value = $(range).value; onFormChange(); });
    $(num).addEventListener("input", () => {
      const v = readNumber(num);
      if (Number.isFinite(v) && v >= 0 && v <= 50) $(range).value = String(v);
      onFormChange();
    });
  }
  for (const id of ["payR", "payP", "payT", "payS", "rounds", "reps", "seed"]) $(id).addEventListener("input", onFormChange);
  for (const id of ["lengthMode", "noiseMode", "selfPlay"]) $(id).addEventListener("change", onFormChange);
  for (const p of PAGES) if (p.init) p.init();
  window.addEventListener("hashchange", () => { showPage(currentPageId()); window.scrollTo(0, 0); });
  onFormChange();
  showPage(currentPageId());
}
// Scripts are at the end of <body>, so every page file has registered by now.
document.addEventListener("DOMContentLoaded", initApp);
