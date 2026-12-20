"use strict";

/* =====================================================================
 * UI page: Strategies — choose which strategies take part, change the
 * settings of adjustable strategies, and make your own (custom-strategies.js):
 * a memory-one builder and a code editor. Custom strategies are saved in
 * this browser (localStorage) and loaded when the page opens.
 * ===================================================================== */
const STORE_KEY = "ipd.customStrategies";
const stratUi = { editing: null }; // name of the custom strategy being edited, if any
const M1_LABELS = {
  first: "Round 1",
  cc: "After both split",
  cd: "After being robbed (you split, they stole)",
  dc: "After robbing (you stole, they split)",
  dd: "After both stole",
};

// ---- Strategy list ----------------------------------------------------------------
function buildStrategyList() {
  const box = $("strategyList");
  // Keep choices and typed settings across rebuilds.
  const unchecked = new Set([...box.querySelectorAll("input[data-name]")].filter(c => !c.checked).map(c => c.dataset.name));
  const typed = new Map([...box.querySelectorAll("input[data-param]")].map(i => [`${i.dataset.strat}|${i.dataset.param}`, i.value]));
  box.replaceChildren();
  for (const st of allStrategies()) {
    const cb = el("input", { type: "checkbox", "data-name": st.name });
    cb.checked = !unchecked.has(st.name);
    const badge = st.custom ? el("span", { class: "badge", text: st.custom.kind === "memory1" ? "memory-one" : "your code" }) : null;
    const item = el("div", { class: "strat" },
      el("label", { class: "strat-name" }, cb, el("strong", { text: st.name }), badge),
      el("div", { class: "desc", text: st.description || "" }));
    if (st.params) {
      const ps = el("div", { class: "params" });
      for (const [key, def] of Object.entries(st.params)) {
        const prev = typed.get(`${st.name}|${key}`);
        const input = el("input", { type: "number", min: String(def.min), max: String(def.max), step: String(def.step),
          value: prev !== undefined ? prev : String(def.default), "data-strat": st.name, "data-param": key, "aria-label": `${st.name}: ${def.label}` });
        ps.append(el("label", { class: "param", title: `Default ${def.default}; allowed ${def.min} to ${def.max}` },
          el("span", { text: def.label }), input, el("span", { class: "err", "data-err": `param:${st.name}:${key}` })));
      }
      item.append(ps);
    }
    if (st.custom) {
      item.append(el("div", { class: "inline custom-actions" },
        el("button", { type: "button", text: "Edit", onclick: () => editCustom(st) }),
        el("button", { type: "button", text: "Delete", onclick: () => deleteCustom(st) })));
    }
    box.append(item);
  }
}
function selectedStrategies() {
  const on = new Set([...$("strategyList").querySelectorAll("input[data-name]")].filter(c => c.checked).map(c => c.dataset.name));
  return allStrategies().filter(st => on.has(st.name));
}
// Settings that differ from the defaults: { "Strategy": { key: value } }.
function readStrategyParams() {
  const out = {};
  for (const input of $("strategyList").querySelectorAll("input[data-param]")) {
    const st = allStrategies().find(x => x.name === input.dataset.strat);
    const def = st && st.params && st.params[input.dataset.param];
    if (!def) continue;
    const raw = input.value.trim(), v = raw === "" ? NaN : Number(raw);
    const changed = !(v === def.default);
    input.closest(".param").classList.toggle("changed", changed);
    if (changed) (out[st.name] = out[st.name] || {})[input.dataset.param] = v;
  }
  return out;
}

// ---- Saving and loading custom strategies -------------------------------------------------
function saveCustoms() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(CUSTOM_STRATEGIES.map(s => s.custom)));
    return true;
  } catch (e) {
    showCustomNote("Couldn't save in this browser, so your strategies will be gone after a reload.");
    return false;
  }
}
function loadCustoms() {
  let specs = [];
  try { specs = JSON.parse(localStorage.getItem(STORE_KEY) || "[]"); } catch (e) { specs = []; }
  const problems = [];
  for (const spec of Array.isArray(specs) ? specs : []) {
    const taken = allStrategies().map(s => s.name);
    const errors = spec && typeof spec === "object" ? validateCustomSpec(spec, taken) : ["unreadable entry"];
    if (errors.length) { problems.push(`${spec && spec.name ? `"${spec.name}"` : "A saved strategy"}: ${errors.join(" ")}`); continue; }
    CUSTOM_STRATEGIES.push(makeCustomStrategy(spec));
  }
  if (problems.length) showCustomNote("Some saved strategies couldn't be loaded. " + problems.join(" "));
}
function showCustomNote(msg) { $("customNote").hidden = !msg; $("customNote").textContent = msg || ""; }

// Rebuilds everything that lists strategies.
function onStrategiesChanged() {
  buildStrategyList();
  for (const p of PAGES) if (p.onStrategiesChanged) p.onStrategiesChanged();
  onFormChange();
}
function saveCustom(spec, statusId, errId) {
  const taken = allStrategies().map(s => s.name).filter(n => n !== stratUi.editing);
  const errors = validateCustomSpec(spec, taken);
  document.querySelector(`[data-err="${errId}"]`).textContent = errors.join(" ");
  if (errors.length) { $(statusId).textContent = ""; return; }
  const st = makeCustomStrategy(spec);
  const at = stratUi.editing === null ? -1 : CUSTOM_STRATEGIES.findIndex(s => s.name === stratUi.editing);
  if (at >= 0) CUSTOM_STRATEGIES[at] = st; else CUSTOM_STRATEGIES.push(st);
  const wasEditing = at >= 0;
  stopEditing();
  saveCustoms();
  onStrategiesChanged();
  $(statusId).textContent = wasEditing ? `Saved changes to ${st.name}.` : `Saved. ${st.name} is now in the list above and selected.`;
}
function editCustom(st) {
  stratUi.editing = st.name;
  const tab = st.custom.kind === "memory1" ? "m1" : "code";
  showCustomTab(tab);
  if (tab === "m1") { $("m1Name").value = st.name; setM1(st.custom.p); $("m1Cancel").hidden = false; $("m1Status").textContent = `Editing ${st.name}.`; }
  else {
    $("codeName").value = st.name; $("codeDesc").value = st.custom.description; $("codeText").value = st.custom.code;
    $("codeCancel").hidden = false; $("codeStatus").textContent = `Editing ${st.name}.`;
  }
  $("customNote").closest(".card").scrollIntoView({ block: "start" });
}
function stopEditing() {
  stratUi.editing = null;
  $("m1Cancel").hidden = true; $("codeCancel").hidden = true;
  $("m1Status").textContent = ""; $("codeStatus").textContent = "";
}
function deleteCustom(st) {
  if (!window.confirm(`Delete ${st.name}? This can't be undone.`)) return;
  const at = CUSTOM_STRATEGIES.indexOf(st);
  if (at >= 0) CUSTOM_STRATEGIES.splice(at, 1);
  if (stratUi.editing === st.name) stopEditing();
  saveCustoms();
  onStrategiesChanged();
}
let showCustomTab = () => {};

// ---- Memory-one builder ---------------------------------------------------------------------
function buildM1() {
  const box = $("m1Sliders");
  for (const k of MEMORY_ONE_KEYS) {
    const range = el("input", { type: "range", min: "0", max: "1", step: "0.01", value: "1", id: `m1r-${k}`, "aria-label": `${M1_LABELS[k]} slider` });
    const num = el("input", { type: "number", min: "0", max: "1", step: "0.01", value: "1", id: `m1n-${k}` });
    range.addEventListener("input", () => { num.value = range.value; updateM1(); });
    num.addEventListener("input", () => { const v = Number(num.value); if (num.value.trim() !== "" && v >= 0 && v <= 1) range.value = String(v); updateM1(); });
    box.append(el("div", { class: "m1-row" }, el("label", { for: `m1n-${k}`, text: `${M1_LABELS[k]}: chance of splitting` }), range, num));
  }
  for (const pr of MEMORY_ONE_PRESETS) {
    $("m1Presets").append(el("button", { type: "button", text: pr.name, title: describeMemoryOne(pr.p), onclick: () => setM1(pr.p) }));
  }
  setM1(MEMORY_ONE_PRESETS[0].p);
}
function readM1() {
  const p = {};
  for (const k of MEMORY_ONE_KEYS) { const raw = $(`m1n-${k}`).value.trim(); p[k] = raw === "" ? NaN : Number(raw); }
  return p;
}
function setM1(p) {
  for (const k of MEMORY_ONE_KEYS) { const v = +(+p[k]).toFixed(4); $(`m1n-${k}`).value = String(v); $(`m1r-${k}`).value = String(v); }
  updateM1();
}
function updateM1() {
  const p = readM1();
  const ok = MEMORY_ONE_KEYS.every(k => Number.isFinite(p[k]) && p[k] >= 0 && p[k] <= 1);
  $("m1Desc").textContent = ok ? describeMemoryOne(p) : "";
  document.querySelector('[data-err="m1"]').textContent = ok ? "" : "Every chance must be a number from 0 to 1.";
}

// ---- Code editor ----------------------------------------------------------------------------
function fillCodeOpponents() {
  const sel = $("codeOpp"), keep = sel.value || "Tit for Tat";
  sel.replaceChildren();
  for (const st of allStrategies()) sel.append(el("option", { value: st.name, text: st.name }));
  sel.value = allStrategies().some(s => s.name === keep) ? keep : allStrategies()[0].name;
}
function checkCode() {
  try {
    compileStrategyCode($("codeText").value);
    document.querySelector('[data-err="code"]').textContent = "";
    $("codeStatus").textContent = "The code looks fine.";
    return true;
  } catch (e) {
    document.querySelector('[data-err="code"]').textContent = e.message;
    $("codeStatus").textContent = "";
    return false;
  }
}
// Plays 30 rounds (or N if smaller) against the chosen opponent with the shared settings.
function testCode() {
  showError("");
  $("codeTestOut").hidden = true;
  if (!checkCode()) return;
  const opp = allStrategies().find(s => s.name === $("codeOpp").value);
  let name = $("codeName").value.trim() || "Your code";
  if (name === opp.name) name += " (yours)";
  const mine = makeCustomStrategy({ kind: "code", name, description: "", code: $("codeText").value });
  const form = checkForm();
  const settings = { ...form.settings, rounds: Number.isInteger(form.settings.rounds) ? Math.min(30, form.settings.rounds) : 30,
    lengthMode: "fixed", repetitions: 1, selfPlay: false };
  try {
    const r = runTournament(settings, [mine, opp]);
    const g = r.games[0], mineIsA = g.a === name;
    const row = (label, moves, score) => el("div", { class: "play-row" }, el("span", { class: "play-label", text: `${label} (${fmtNum(score)})`, title: label }),
      el("div", { class: "squares" }, ...[...moves].map((c, t) => el("span", { class: `sq ${c === "X" ? "steal" : "split"}`, title: `Round ${t + 1}: ${c === "X" ? "steal" : "split"}` }))));
    $("codeTestOut").replaceChildren(
      row(name, mineIsA ? g.actualA : g.actualB, mineIsA ? g.scoreA : g.scoreB),
      row(opp.name, mineIsA ? g.actualB : g.actualA, mineIsA ? g.scoreB : g.scoreA));
    $("codeTestOut").hidden = false;
    $("codeStatus").textContent = `Played ${g.length} rounds with the shared settings (fixed length, seed "${settings.seed}").`;
  } catch (e) {
    console.error(e);
    $("codeStatus").textContent = "";
    document.querySelector('[data-err="code"]').textContent = e && e.message ? e.message : String(e);
  }
}

registerPage({
  id: "strategies",
  label: "Strategies",
  init() {
    buildStrategyList();
    const setAll = on => { $("strategyList").querySelectorAll("input[data-name]").forEach(c => { c.checked = on; }); onFormChange(); };
    $("selAll").addEventListener("click", () => setAll(true));
    $("selNone").addEventListener("click", () => setAll(false));
    $("paramsReset").addEventListener("click", () => {
      for (const input of $("strategyList").querySelectorAll("input[data-param]")) {
        const st = allStrategies().find(x => x.name === input.dataset.strat);
        input.value = String(st.params[input.dataset.param].default);
      }
      onFormChange();
    });
    $("strategyList").addEventListener("change", onFormChange);
    $("strategyList").addEventListener("input", e => { if (e.target.dataset.param) onFormChange(); });
    showCustomTab = setupTabs("custom");
    buildM1();
    $("m1Save").addEventListener("click", () => saveCustom({ kind: "memory1", name: $("m1Name").value, p: readM1() }, "m1Status", "m1"));
    $("m1Cancel").addEventListener("click", stopEditing);
    $("codeText").value = CODE_TEMPLATE;
    fillCodeOpponents();
    $("codeCheck").addEventListener("click", checkCode);
    $("codeTest").addEventListener("click", testCode);
    $("codeSave").addEventListener("click", () => saveCustom({ kind: "code", name: $("codeName").value, description: $("codeDesc").value, code: $("codeText").value }, "codeStatus", "code"));
    $("codeCancel").addEventListener("click", stopEditing);
    // Tab inserts two spaces in the editor; press Esc first to Tab out of it.
    $("codeText").addEventListener("keydown", e => {
      if (e.key === "Escape") { e.target.dataset.escaped = "1"; return; }
      if (e.key !== "Tab" || e.shiftKey || e.target.dataset.escaped) { delete e.target.dataset.escaped; return; }
      e.preventDefault();
      const t = e.target, a = t.selectionStart;
      t.setRangeText("  ", a, t.selectionEnd, "end");
    });
  },
  onStrategiesChanged() { fillCodeOpponents(); },
  onSettingsChange({ strategies }) { $("stratCount").textContent = `${strategies.length} of ${allStrategies().length} selected`; },
});
