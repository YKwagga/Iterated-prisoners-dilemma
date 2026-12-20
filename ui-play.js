"use strict";

/* =====================================================================
 * UI page: Play — you against one strategy (play.js). By default the bot
 * is a randomly chosen strategy from the selected ones and stays hidden
 * until you guess it; you can also pick a specific bot. Payoffs come from
 * the shared settings; mistakes and misperception only if ticked.
 * ===================================================================== */
const play = { game: null, hidden: true, pool: [], opts: null, revealed: false,
  session: { games: 0, guesses: 0, right: 0, you: 0, bots: 0, rounds: 0 } };

function setupPlayForm() {
  const sel = $("playBot"), keep = sel.value || "random";
  sel.replaceChildren(el("option", { value: "random", text: "A random selected strategy (hidden)" }));
  for (const st of allStrategies()) sel.append(el("option", { value: st.name, text: st.name }));
  sel.value = keep === "random" || allStrategies().some(s => s.name === keep) ? keep : "random";
}
function payoffLine(p) {
  return `Both split: ${p.R} each · Both steal: ${p.P} each · You steal while the bot splits: you ${p.T}, bot ${p.S}`;
}
function updatePlayForm(form) {
  const s = form.settings;
  $("playPayoffs").textContent = ["R", "P", "T", "S"].every(k => Number.isFinite(s.payoffs[k])) ? payoffLine(s.payoffs) : "";
  const fmt = v => (Number.isFinite(v) ? fmtNoise(v) : "?");
  $("playErrorsLabel").textContent = `Use the settings' errors (mistakes ${fmt(s.noise)}, misread ${fmt(s.perception)}) for both of you`;
}

function startPlay() {
  showError("");
  const form = checkForm();
  const s = form.settings;
  const payoffErrors = form.errors.filter(e => e.field.startsWith("payoffs."));
  const useErrors = $("playErrors").checked;
  const errorErrors = useErrors ? form.errors.filter(e => e.field === "noise" || e.field === "perception") : [];
  if (payoffErrors.length || errorErrors.length) {
    document.querySelector('[data-err="play"]').textContent = "Fix the settings first.";
    revealErrors(payoffErrors.concat(errorErrors));
    return;
  }
  const choice = $("playBot").value;
  const selected = selectedStrategies();
  play.pool = (selected.length ? selected : allStrategies()).slice();
  play.hidden = choice === "random";
  const bot = play.hidden ? play.pool[Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296) * play.pool.length)] : allStrategies().find(st => st.name === choice);
  const paramErrors = form.errors.filter(e => e.field === `param:${bot.name}` || e.field.startsWith(`param:${bot.name}:`));
  if (paramErrors.length) { document.querySelector('[data-err="play"]').textContent = paramErrors.map(e => e.message).join(" "); return; }
  const opts = { bot, payoffs: { ...s.payoffs }, rounds: readNumber("playRounds"), lengthMode: $("playLength").value,
    noise: useErrors ? s.noise : 0, perception: useErrors ? s.perception : 0, seed: randomSeed(), strategyParams: s.strategyParams };
  const errors = validatePlay(opts);
  document.querySelector('[data-err="play"]').textContent = errors.join(" ");
  if (errors.length) return;
  play.opts = opts;
  play.game = createPlayGame(opts);
  play.revealed = false;
  $("playBoard").hidden = false;
  $("playEnd").hidden = true;
  $("playButtons").hidden = false;
  $("playYou").replaceChildren();
  $("playThem").replaceChildren();
  $("playBotLabel").textContent = play.hidden ? "Bot (hidden)" : bot.name;
  $("playStart").textContent = "Start a new game";
  $("playTitle").textContent = opts.lengthMode === "fixed" ? `Round 1 of ${opts.rounds}` : "Round 1";
  $("playScore").textContent = scoreText();
  $("playLast").textContent = "Choose your move. Keyboard: S = split, X = steal.";
  $("playBoard").scrollIntoView({ block: "nearest" });
}
// With misperception the points would give away what really happened, so
// scores stay hidden until the end.
function scoreText() {
  const g = play.game;
  if (!g) return "";
  if (play.opts.perception > 0 && !g.over) return "Scores shown at the end";
  return `You ${fmtNum(g.scores.human)} · ${play.hidden && !play.revealed ? "Bot" : play.opts.bot.name} ${fmtNum(g.scores.bot)}`;
}
function square(move, extra) {
  return el("span", { class: `sq ${move}${extra ? " " + extra : ""}` });
}
function onMove(move) {
  const g = play.game;
  if (!g || g.over) return;
  let r;
  try { r = g.play(move); } catch (e) { console.error(e); showError(errorText(e)); return; }
  $("playYou").append(square(r.human.actual, r.human.flipped ? "flip" : ""));
  $("playYou").lastChild.title = `Round ${r.round}: you ${r.human.flipped ? `chose ${r.human.intended}, a mistake played ${r.human.actual}` : r.human.actual}`;
  $("playThem").append(square(r.bot.seen));
  $("playThem").lastChild.title = `Round ${r.round}: you saw ${r.bot.seen}`;
  const botName = play.hidden ? "the bot" : play.opts.bot.name;
  const past = m => (m === "steal" ? "stole" : "split");
  let text = `Round ${r.round}: you ${past(r.human.actual)}${r.human.flipped ? ` (you chose to ${r.human.intended}; a mistake flipped it)` : ""}, ${botName} ${past(r.bot.seen)}.`;
  if (play.opts.perception === 0) text += ` You +${fmtNum(r.human.points)}, ${botName} +${fmtNum(r.bot.points)}.`;
  $("playLast").textContent = text;
  $("playScore").textContent = scoreText();
  if (r.over) endPlay(); else $("playTitle").textContent = play.opts.lengthMode === "fixed" ? `Round ${r.round + 1} of ${play.opts.rounds}` : `Round ${r.round + 1}`;
}
function endPlay() {
  const g = play.game, rec = g.record();
  $("playButtons").hidden = true;
  $("playEnd").hidden = false;
  $("playTitle").textContent = `Game over after ${rec.rounds} round${rec.rounds === 1 ? "" : "s"}`;
  $("playScore").textContent = scoreText();
  $("playEndTitle").textContent = rec.scores.human > rec.scores.bot ? "You won" : rec.scores.human < rec.scores.bot ? "The bot won" : "A draw";
  $("playEndText").textContent = `You scored ${fmtNum(rec.scores.human)} (${(rec.scores.human / rec.rounds).toFixed(2)} per round); the bot scored ${fmtNum(rec.scores.bot)} (${(rec.scores.bot / rec.rounds).toFixed(2)} per round).`;
  const s = play.session;
  s.games++; s.you += rec.scores.human; s.bots += rec.scores.bot; s.rounds += rec.rounds;
  $("playVerdict").replaceChildren();
  if (play.hidden) {
    $("playGuessRow").hidden = false;
    $("playAgain").hidden = true;
    const sel = $("playGuess");
    sel.replaceChildren(el("option", { value: "", text: "Pick a strategy…" }));
    for (const st of play.pool.slice().sort((a, b) => (a.name < b.name ? -1 : 1))) sel.append(el("option", { value: st.name, text: st.name }));
  } else {
    $("playGuessRow").hidden = true;
    reveal(null);
  }
  updateSession();
}
function reveal(guess) {
  const rec = play.game.record(), bot = play.opts.bot;
  play.revealed = true;
  const out = [];
  if (guess !== null) {
    const right = guess === bot.name;
    play.session.guesses++; if (right) play.session.right++;
    out.push(el("p", null, el("span", { class: right ? "verdict-right" : "verdict-wrong", text: right ? "Right! " : "Not quite. " }),
      `It was ${bot.name}${right ? "." : ` (you guessed ${guess}).`}`));
  } else out.push(el("p", { text: `You played ${bot.name}.` }));
  out.push(el("p", { class: "muted", text: bot.description || "" }));
  $("playVerdict").replaceChildren(...out);
  $("playGuessRow").hidden = true;
  $("playAgain").hidden = false;
  // Redraw both rows with what was really played, marking mistakes and misreads.
  const you = $("playYou"), them = $("playThem");
  you.replaceChildren(); them.replaceChildren();
  const word = c => (c === "X" ? "steal" : "split");
  for (let t = 0; t < rec.rounds; t++) {
    const yFlip = rec.humanIntended[t] !== rec.humanActual[t], yMis = rec.botSaw[t] !== rec.humanActual[t];
    const bFlip = rec.botIntended[t] !== rec.botActual[t], bMis = rec.humanSaw[t] !== rec.botActual[t];
    const ys = square(word(rec.humanActual[t]), [yFlip && "flip", yMis && "misread"].filter(Boolean).join(" "));
    ys.title = `Round ${t + 1}: you played ${word(rec.humanActual[t])}${yFlip ? " (a mistake)" : ""}${yMis ? `; the bot saw ${word(rec.botSaw[t])}` : ""}`;
    const bs = square(word(rec.botActual[t]), [bFlip && "flip", bMis && "misread"].filter(Boolean).join(" "));
    bs.title = `Round ${t + 1}: ${bot.name} played ${word(rec.botActual[t])}${bFlip ? ` (a mistake; it chose ${word(rec.botIntended[t])})` : ""}${bMis ? `; you saw ${word(rec.humanSaw[t])}` : ""}`;
    you.append(ys); them.append(bs);
  }
  $("playBotLabel").textContent = bot.name;
  $("playScore").textContent = scoreText();
  $("playLegend").hidden = !(play.opts.noise > 0 || play.opts.perception > 0);
  updateSession();
}
function updateSession() {
  const s = play.session;
  if (!s.games) { $("playSession").textContent = ""; return; }
  $("playSession").textContent = `This session: ${s.games} game${s.games === 1 ? "" : "s"}` +
    (s.guesses ? ` · guessed ${s.right} of ${s.guesses}` : "") +
    ` · you ${(s.you / s.rounds).toFixed(2)} vs bots ${(s.bots / s.rounds).toFixed(2)} per round`;
}
function onPlayKey(e) {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (document.querySelector('.view[data-page="play"]').hidden) return;
  if (e.target.closest && e.target.closest("input, select, textarea")) return;
  if (!play.game || play.game.over) return;
  const k = e.key.toLowerCase();
  if (k === "s") { e.preventDefault(); onMove("split"); }
  else if (k === "x") { e.preventDefault(); onMove("steal"); }
}

registerPage({
  id: "play",
  label: "Play",
  init() {
    setupPlayForm();
    $("playStart").addEventListener("click", startPlay);
    $("playAgain").addEventListener("click", startPlay);
    $("playSplit").addEventListener("click", () => onMove("split"));
    $("playSteal").addEventListener("click", () => onMove("steal"));
    $("playReveal").addEventListener("click", () => {
      const guess = $("playGuess").value;
      if (!guess) { $("playVerdict").replaceChildren(el("p", { class: "err", text: "Pick a strategy first." })); return; }
      reveal(guess);
    });
    document.addEventListener("keydown", onPlayKey);
  },
  onSettingsChange(form) { updatePlayForm(form); },
  onStrategiesChanged() { setupPlayForm(); },
});
