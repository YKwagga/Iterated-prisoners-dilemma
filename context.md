# Iterated Prisoner's Dilemma tournament — context

## Status
- 2026-12-19: v1 built and tested in the browser. Not under git.
- 2026-12-19: Round 2 done: 20 strategies; head-to-head table shows per-game scores with names on both axes. Default run (20 strategies, 200 rounds, self-play) ~20 ms; 16/16 sanity checks pass (11 spec + 5 extra).
- 2026-12-19: Split into separate files (see Files). Verified identical results to the single-file version (same JSON for two tournaments, same sanity-check output).
- 2026-12-19: Ink restyle done: settings in cards with labels above inputs, two/three-column strategy list, one primary (Run) button, tinted error/warning notes, scorecard headers wrap so it fits at desktop width. HTML regrouped (same element IDs); ui.js only changed for colours and the strategy-description markup. Checked at 1280px and 375px wide; 16/16 sanity checks pass.

- 2026-12-19: Sweep mode done: one setting at a time, up to 12 values, rank table, line chart of ticked strategies, progress/cancel, "View" re-runs a value in full, CSV/JSON export. Reproduces the earlier Node noise sweep exactly. 17/17 sanity checks pass (new: sweep values match direct tournaments).

- 2026-12-19: Phase 1 done (pages, shared collapsible settings bar, Strategies and Checks pages, result tabs, game presets). Results identical to before (same JSON fingerprints); 17/17 sanity checks pass. Awaiting user review before phase 2.

- 2026-12-20: Phase 2 done: misperception noise (engine), confidence runs (Seeds on the Tournament page + Confidence tab), Matchup page, two-setting map on the Sweep page. With misperception off, results are identical to the old engine (checked in Node on 3 setups). 23/23 sanity checks pass. Awaiting user review before phase 3.

- 2026-12-20: Phase 3 done: Evolution page with Evolution (stacked share chart + table), Population mix (copies per strategy, ranking vs one-copy ranking) and Spatial grid (animated, stops when stable or repeating). 27/27 sanity checks pass. Awaiting user review before phase 4.

- 2026-12-20: Phase 4 done: Play page (random hidden bot from the selected strategies by default, or a chosen one; hidden ~20 rounds by default or fixed; optional errors from the settings for both players; S/X keys; guess and reveal with mistakes and misreads marked; session tally). 29/29 sanity checks pass. Awaiting user review before phase 5.

- 2026-12-21: Phase 5 done (all 5 phases complete): adjustable settings on 7 built-in strategies (sweepable), memory-one builder and code editor under "Custom strategies" on the Strategies page, saved in localStorage (`ipd.customStrategies`), usable on every page. With default strategy settings results are identical to the old engine (descriptions aside). 34/34 sanity checks pass.

- 2026-12-21: Project put under git with remote https://github.com/YKwagga/Iterated-prisoners-dilemma, committed on main on top of the repo's initial commit; the user pushed it (this machine had no saved GitHub login for Claude to push with).
- 2026-12-21: Live on GitHub Pages (user enabled it: deploy from branch main, root) at https://ykwagga.github.io/Iterated-prisoners-dilemma/. Checked live: all 16 files load, every page works, 34/34 sanity checks pass. README links to it.
- 2026-12-21: Checks page taken out of the navigation at the user's request (not relevant to other people). Still reachable at `#checks` and via `runSanityChecks()` in the console, for development; `registerPage({ hidden: true })`.
- 2026-12-21: Home page added (option A, recommendations accepted): first nav item and landing page, settings bar hidden there (`registerPage({ hideSettings: true })`), standard 5/3/1/0 rules grid, page tiles, and four one-click experiments (standard tournament, 5% mistakes, evolution, mystery bot) that reset the shared settings to the standard ones (keeping the seed) and run. The hero "Run a tournament" keeps the current settings. File: `ui-home.js`.
- 2026-12-21: Home page rewritten for people new to game theory, without spoiling results: headline question, the game in one minute (rules grid, why it's a dilemma, name origin, Golden Balls), why repetition matters (real-life examples), what a strategy is (4 examples), Axelrod's 1980 tournament (no winner named), guess-first experiments phrased as questions, a folded glossary, page tiles.
- 2026-12-21: `.claude/launch.json` now tracked (user's request) so future sessions can serve and test the app; the rest of `.claude/` stays ignored. README rewritten (how to run, pages, adding a strategy, files). `.gitignore` excludes `.DS_Store` and `.claude/` except `launch.json`.

- 2026-12-20: Design-polish pass (user asked for an audit against 20 "AI-slop" tells, then said go with all recommendations). Audit found: spacing off the 4 px grid, no product moment in the hero, near-identical page tiles, plain system sans with 600-weight headings, plus a pill badge. Also found a bug, live too: the first tournament run showed an empty results card because `setupTabs` opened the hidden Confidence tab.
- 2026-12-20: Restyle done across the whole app (decisions below): serif type, green-tinted Ink, all spacing on the scale (script-checked), radius 12/8/4, quiet secondary buttons, 120 ms hover fades, and a hero panel showing one real engine-played game with "Deal another game". Results tab bug fixed. Engine untouched; 34/34 sanity checks pass in the browser; no console errors; no sideways overflow at 375 px. The head-to-head now scrolls sideways a little at 1280 px (4 px cell gaps instead of 2), with names pinned.
- 2026-12-20: At the user's request: removed the hero's "Play against a bot" and "Run a tournament" buttons (and their unused styles and handler); the active nav item no longer has the green underline (raised background only). The user asked for the Young Serif font; it is waiting on their OK to download the font file (see Open questions).
- 2026-12-20: Fonts (user's choice): Young Serif for h1, h2 and the brand; Charter stack stays for body text, tables, labels and canvas (user: "Use charter for body text", which also avoids faux bold, since Young Serif has one weight). Young Serif is self-hosted in `fonts/` (`YoungSerif-Regular.ttf` + `OFL.txt`, downloaded with the user's OK from the google/fonts GitHub repo); no CDN, visitors never contact Google. Numbers use lining tabular figures. Scorecard still fits at 1280 px.

- 2026-12-20: Restyle, hero game, fonts and the tab fix committed (e24d8e7), pushed and confirmed live on GitHub Pages.

- 2026-12-20: Second polish pass built and tested locally (1280/768/375 px, keyboard on the sample strip, deuteranopia simulation, #home?seed replay, Home experiments, Play squares, 34/34 sanity checks, no console errors). Phone app bar 76 px (was ~150). Committed and pushed.

## Goal
Vanilla JS/CSS IPD round-robin tournament app (no deps, no build, opens by double-clicking index.html) to explore which strategies do well under different payoffs, game lengths and noise; easy to extend with new strategies/features.

## Files
- `index.html` — page markup only: app bar with page navigation, shared settings bar, one `<section class="view" data-page="…">` per page. Loads `style.css` and scripts in order: `strategies.js`, `custom-strategies.js`, `engine.js`, `sweep.js`, `analysis.js`, `evolution.js`, `play.js`, `ui-common.js`, then one `ui-<page>.js` per page.
- `style.css` — all styling.
- `strategies.js` — the STRATEGIES array (add new strategies here only).
- `custom-strategies.js` — no DOM: `CUSTOM_STRATEGIES`, `allStrategies()` (built-ins + customs; the UI uses it everywhere, sanity checks use built-ins only), memory-one strategies (`makeCustomStrategy` kind "memory1", presets), code strategies (kind "code", compiled with `new Function`, `Math.random` blocked via a proxied `Math`).
- `engine.js` — game/tournament engine, no DOM code: `runTournament(settings, strategies)` → plain JSON results; `validateSettings`, `payoffWarnings`, `estimateTotalRounds`, `runSanityChecks()`.
- `sweep.js` — parameter sweep built on top of `runTournament`, no DOM code: `runSweep`, `runSweepPoint`, `finishSweep`, `parseSweepValues`, `validateSweep`, `SWEEP_PARAMS`.
- `analysis.js` — built on `runTournament`, no DOM: confidence runs (`runConfidence`, seed k = `seed#k`, seed 1 = base seed) and matchups (`runMatchup`, chunks of 100 repetitions, chunk 1 = base seed).
- `evolution.js` — built on `runTournament`, no DOM: `payoffTable` (expected score per pairing from one tournament with self-play forced on; one-side mode averages both orientations), `runEvolution` (discrete replicator dynamics; scores shifted if any are negative), `populationMix` (copies-weighted average excluding the meeting with yourself), `makeGrid`/`gridStep` (wrap-around grid, 8 neighbours, copy best scorer, ties keep own).
- `play.js` — no DOM: `createPlayGame` (one human-vs-strategy game, round by round; the bot sees only played moves or its misread view of them; hidden length uses `drawHiddenLength`; max 100 rounds).
- `ui-common.js` — shared UI: helpers, page registry and navigation (`registerPage`, `goTo`), tabs, game presets, the shared settings bar (`readSettings`, `checkForm`), busy state, errors, downloads, start-up.
- `ui-tournament.js`, `ui-sweep.js`, `ui-matchup.js`, `ui-evolution.js`, `ui-play.js`, `ui-strategies.js`, `ui-checks.js` — one file per page; nav order = load order.
- `.claude/launch.json` — local static server (python, 127.0.0.1:8765) used only for testing in the in-app browser, which can't load local script files from file://.
- `context.md` — this file.

## Design (approved 2026-12-19)
- PRNG: mulberry32 seeded by a cyrb53-style 32-bit string hash of `JSON.stringify(keyParts)`.
  - game key: `[seed, rep, sortedName1, sortedName2, "both" | "noisy:<A name>"]`, plus `"strategy"|"noise"`, `"A"|"B"`.
  - hidden-mode length: `[seed, rep, "length"]` only.
- Engine sorts participants by name (code-unit order), so input order never matters; side A = alphabetically first name ("Both players") or the noisy strategy ("One side only").
- Hidden length: 1 + geometric(1/N) by inverse CDF, capped at 20N.
- Histories: Uint8Array during play; results store "S"/"X" strings.
- Game viewer: virtualised canvas (sticky viewport-sized canvas inside a full-width spacer), square-width selector, hover info.

## Decisions
- 2026-12-19: Design approved with recommendations, one change:
  1. Strategy history = read-only Proxy over the engine's Uint8Array (writes throw; index/.length/array methods work; no copying).
  2. Avg points per round = total points ÷ total rounds (round-weighted), for scorecard and matrix.
  3. Engine runs on the main thread after a setTimeout yield; no worker/progress bar for now.
  4. JSON move strings use **S = split, X = steal** (user's choice over C/D). Legend in `results.moveEncoding`.
- 2026-12-19 (small implementation choices, reported to user):
  - `play()` is called with `this` = a fresh per-game, per-side `Object.create(strategy)`, so self-play copies never share memory.
  - Noise must be a multiple of 0.5% and the seed must be non-empty; otherwise the run is blocked.
  - Ties: equal avg/round share a rank; highlights list every tied strategy; blowout ties go to the earlier game.
  - One canvas viewer for all game lengths (no DOM squares).
- 2026-12-19 (round 2, approved):
  - Removed Always Split and Always Steal from STRATEGIES; sanity checks use private test-only copies.
  - Added: Contrite Tit for Tat, Endgame Tit for Tat, Hard Tit for Tat, Two Tits for Tat, Handshake, Extortioner (Extort-2), Hard Majority, Peacemaker (20 strategies total). Not added: Adaptive, Forgiving Grim.
  - Head-to-head shows the row strategy's average score per game vs the column (exact game score with 1 rep); points/round and both scores in the tooltip. Full names on rows and (vertical) columns, rank order; row names pinned when scrolling sideways.
  - Engine `results.matrix` gains `pointsPerGame`, `opponentPointsPerGame`, `games` alongside `values` (points/round, unchanged).
  - Head-to-head cells are fixed 44×44 px squares, 12px text. Cell scores are shortened (under 1,000: up to 1 decimal; under 10,000: whole; then 12.3k / 123k / 1.2M); full values stay in the tooltip and the JSON.
- 2026-12-19: Dropped the original single-file requirement at the user's request. Split into `index.html`, `style.css`, `strategies.js`, `engine.js`, `ui.js` in a flat folder (recommended options chosen over one `app.js` and `css/`+`js/` subfolders). Classic `<script src>` tags, not ES modules, because browsers block modules on file:// pages. Each JS file starts with `"use strict"`; top-level declarations are shared between the scripts.

## Findings from parameter sweeps (2026-12-19)
Run with the engine in Node (script kept outside the project). 20 strategies, self-play on, 10 reps unless noted.
- No noise: Generous TFT, Peacemaker, the TFT family on top; Extortioner and Handshake last.
- Short fixed games (N ≤ 20): Endgame TFT 1st; Grim Trigger and Gradual rise; Suspicious TFT and Hard Majority stay near the bottom.
- 1–10% noise: Soft Majority 1st, then Tit for Two Tats and Generous TFT; Grim, Hard TFT, Two Tits and Gradual collapse; Pavlov drops to ~12th. Gradual gets worse as games get longer.
- 35–50% noise: everyone converges on ~2.25 points per round; ranks there are noise.
- T=8: Alternator 1st. S=−5 or P=2.5: the harsh punishers (Gradual, Grim, Hard TFT, Two Tits) lead.
- Seed-to-seed spread at 2% noise: about ±0.05 points per round; top ranks stable.

- 2026-12-20 (phase 2 implementation choices):
  - Misperception (`settings.perception`, optional, default 0) uses its own random stream per side; "Errors apply to" (noiseMode) covers both mistakes and misperception. Players always see their own actual moves. Games store `seenByA`/`seenByB` only when misperception > 0; stats gain `misreads`/`misreadRate`. Results JSON now always has `settings.perception` and the two stat fields.
  - Confidence: 95% t-interval of the mean points per round; "statistically tied" = intervals overlap. Other tabs show seed 1.
  - Matchup: "Games" = repetitions; in one-side mode each plays both orientations (2× games), with a per-orientation table.
  - Map: up to 12 × 12 cells; cells coloured by winner (series colours) or by one strategy's rank.
  - CSS: global `[hidden] { display: none !important; }` because `.field`/`.note` display rules overrode the hidden attribute.

- 2026-12-20 (phase 3 findings): Handshake needs a large share to win (rank 1 at 15 of 34 players, not at 10 of 29), correcting my earlier claim that ~5 copies would be enough. With no noise the grid settles into a mosaic of nice strategies with a few cells flipping in a 2-generation cycle; with 5% noise Tit for Two Tats took ~88% of a 40×40 grid.

- 2026-12-20 (phase 4 choices): each game gets a fresh random seed (crypto, UI only). With misperception on, points are hidden until the end because they would reveal the true moves. One-side error mode is ignored in Play (errors apply to both). The random bot is drawn from the strategies selected on the Strategies page (all if none).

- 2026-12-21 (phase 5 choices):
  - Strategy settings: a strategy may declare `params`; play() gets merged, frozen values as `params`. `settings.strategyParams` holds overrides; results keep only non-default ones (and omit the field when none), so default runs are unchanged. Adjustable: Random (splitChance), Generous TFT (forgiveness), Joss (sneakiness), Gradual (calm), Endgame TFT (endSteals), Hard TFT (memory), Two Tits for Tat (memory), Peacemaker (patience). Random's description was reworded.
  - Strategy lists and the Matchup/Play pickers now go by name, not index.
  - Custom strategies are the user's own code running in their browser; Math.random blocking is best effort, not a sandbox.
  - Code editor: Tab indents; Esc then Tab leaves the editor (keyboard access).
  - Testing note: the local test server lets the browser cache scripts; force a fresh fetch before reloading when checking edits. Opening index.html directly is unaffected.

## Known limits / possible next steps
- Large runs freeze the page while running (main thread). ~10.7M rounds took ~1.9 s; JSON export was ~43 MB.
- Possible later: Web Worker with progress/cancel; evolutionary/ecological mode; charts.

- 2026-12-19: Restyle: user chose the **Ink** dark theme (over Paper/Slate/Rust). Dark only (no light variant), since Ink is itself the dark theme. All colours live as CSS variables in `style.css`, including the ones previously hard-coded in `ui.js` (head-to-head heat scale, viewer split/steal/flip colours), so `style.css` alone controls the look. No web fonts, shadows, gradients or icons.

- 2026-12-19: Sweep mode approved. Built on top of `runTournament` (engine unchanged): new `sweep.js` (no DOM) with `runSweep`; values as a comma-separated list (max 12); one setting at a time; table of rank · points per round per value, plus a line chart of points per round for strategies the user ticks (user's addition); sweep page code as a new section in `ui.js`; progress and cancel between values; each value can be re-run in full ("View"); CSV/JSON export; same seed for every value.

- 2026-12-19: Big feature batch approved with all recommendations: in-app pages in `index.html` (hash addresses, shared settings); one collapsible settings bar with strategy picking on a Strategies page; strategy-building features built but tucked under "Custom strategies" on the Strategies page; evolution/population mix/spatial grid use expected scores from one tournament's head-to-head matrix; misperception noise as a second, separate noise setting; built in 5 phases with a review stop after each; page code split per page (`ui-common.js`, `ui-tournament.js`, `ui-sweep.js`, ...) and pure logic in `evolution.js`, `analysis.js`, `custom-strategies.js`.
  - Phases: (1) pages + cleanup + game presets; (2) confidence ranges, misperception noise, matchup explorer, two-setting map; (3) evolution, population mix, spatial grid; (4) play against a bot (hidden random strategy by default, or pick one; ~20 rounds hidden length by default); (5) adjustable strategies, memory-one builder, code editor.

## Open questions
(none)

- 2026-12-20: Second polish pass approved with all recommendations:
  - Copy: hero says "round after round" (no 200), sample card is "a short 20-round example"; "The game in one minute" tightened to rules / temptation vs. outcome / name; payoff note says where to change the numbers.
  - One `STANDARD_GAME` (5/3/1/0, 200 rounds) and `SAMPLE_ROUNDS` in ui-common.js; Home's payoff table, rules text and experiment descriptions are filled from them (static numbers stay in the HTML as a no-JS fallback). HTML form defaults and the engine's sanity-test fixture keep their own numbers.
  - Sample strip: round numbers, a label and tooltip per square, arrow-key navigation with a readout line, hairline between score and moves, squares capped at 20 px. Seed shown on the card; clicking copies a `#home?seed=N` link that replays the same game (pair and moves come from the seed).
  - Steal squares carry a dark diagonal stripe (sample strip, Play page, legends) so moves don't rely on colour. The tournament's canvas game viewer is unchanged (its hover line names the moves).
  - Payoff table: caption, scope on headers, a spoken "You 3, them 3" per cell.
  - Phone nav (under 600 px): one sideways-scrolling row; the active page is scrolled into view.
  - The three short prose sections lose their card boxes (hairline-separated text); order unchanged.

- 2026-12-20: Revamp to an early-2000s, paper look: user chose direction C, a typewritten handout, with recommendations for the rest:
  - Whole app. Light manila paper with a faint grain (CSS/SVG only, no image files), sheets of lighter paper with thin solid borders and square corners, dashed rules.
  - Courier New (typewriter) throughout; prose kept to a readable line length. The hero heading is stamped in red capitals, other headings ink capitals. Young Serif and `fonts/` removed (git keeps them). Period-true but tasteful: no hit counters, guestbooks or fake badges.
  - Colours retuned for paper: ink text, ballpoint-blue links (visited purple), split green and steal red deepened; heat scale, chart series and canvas colours made light-paper friendly. Steal stripe kept.
  - Earlier rules kept: spacing scale, one primary button, motion only on interaction. Changed: square corners instead of 12/8 px radii; paper grain and dashed rules allowed as period effects.
  - 2026-12-20 status: built and tested locally (all pages, 1280/768/375 px, 34/34 sanity checks, no console errors). Text contrast on paper checked; split, two chart inks darkened to pass 4.5:1. Scorecard cells tightened to fit the wider typewriter font. Evolution colours muted to ink tones (ui-evolution.js). Hints inside headings stay lower case. The canvas game viewer still marks steal by colour only. Committed and pushed.
