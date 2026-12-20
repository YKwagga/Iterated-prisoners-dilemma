"use strict";

/* =====================================================================
 * UI page: Checks — the engine's sanity checks (runSanityChecks()). Not in
 * the navigation (it's for development); open it with #checks in the address.
 * ===================================================================== */
function startSanity() {
  setBusy(true);
  $("sanityStatus").textContent = "Running sanity checks...";
  setTimeout(() => {
    try {
      const res = runSanityChecks();
      renderSanity(res);
      $("sanityStatus").textContent = `${res.filter(r => r.pass).length} of ${res.length} passed.`;
    } catch (e) {
      $("sanityStatus").textContent = "Failed.";
      showError("Error in sanity checks: " + e.message);
    }
    setBusy(false);
  }, 30);
}
function renderSanity(res) {
  const tbl = el("table", null, el("tr", null, el("th", { class: "l", text: "Check" }), el("th", { text: "Result" }), el("th", { class: "l", text: "Expected" }), el("th", { class: "l", text: "Actual" })));
  for (const r of res) {
    tbl.append(el("tr", null, el("td", { class: "l", text: r.name }), el("td", { class: r.pass ? "pass" : "fail", text: r.pass ? "PASS" : "FAIL" }),
      el("td", { class: "l", text: r.expected }), el("td", { class: "l", text: r.actual })));
  }
  $("sanityOut").replaceChildren(tbl);
}

registerPage({
  id: "checks",
  label: "Checks",
  hidden: true,
  init() { $("sanityBtn").addEventListener("click", startSanity); },
});
