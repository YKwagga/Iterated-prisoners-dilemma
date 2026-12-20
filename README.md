# Iterated Prisoner's Dilemma

A small, self-contained lab for exploring which strategies do well in the
Iterated Prisoner's Dilemma under different payoffs, game lengths and noise.
Plain HTML, CSS and JavaScript: no build step, no frameworks, no server and no
external libraries.

**Try it online: https://ykwagga.github.io/Iterated-prisoners-dilemma/**

## Running it

Use the link above, or download the repo and open `index.html` in a browser
(double-click it). Nothing to install.

## Pages

- **Home**: what the game is, the rules, and one-click experiments to start with.
- **Tournament**: round robin of the selected strategies. Scorecard, head-to-head
  table, every game round by round, and confidence ranges across several seeds.
- **Sweep**: one tournament per value of a setting (e.g. noise 0–20%), as a rank
  table and a line chart, or a map over two settings at once.
- **Matchup**: many games between two strategies and the spread of results.
- **Evolution**: strategies over time: evolution over generations, a population
  mix with copies of each strategy, and an animated spatial grid.
- **Play**: you against a bot (hidden by default); guess which strategy it was.
- **Strategies**: pick who takes part, adjust strategy settings, and build your
  own strategies (memory-one builder or code editor, saved in your browser).

For development, the engine's sanity checks run from the browser console with
`runSanityChecks()`, or on a page that's left out of the navigation: add
`#checks` to the address.

Shared settings (payoffs and game presets, rounds, fixed or hidden length,
mistakes and misperception noise, repetitions, seed, self-play) sit in the bar at
the top of every page. Runs are seeded, so the same settings always give the
same results.

## Adding a strategy

Add one object to the `STRATEGIES` array in `strategies.js`:

```js
// Forgives a single steal, but steals back if the opponent stole in 2 of the last 3 rounds.
{ name: "Two of Three",
  description: "Steals if the opponent stole in at least 2 of the last 3 rounds.",
  play({ theirMoves }) {
    return theirMoves.slice(-3).filter(m => m === "steal").length >= 2 ? "steal" : "split";
  } },
```

`play()` receives `myMoves`, `theirMoves` (read-only), `round`, `totalRounds`
(`null` when the length is hidden), `rng()` (seeded; never use `Math.random`),
`state` (per-game memory) and `params` (optional adjustable settings). The
comment at the top of `strategies.js` explains each one.

## Files

| File | Contents |
|---|---|
| `index.html`, `style.css` | Page markup and styling |
| `fonts/` | Young Serif (headings), served with the app; licence in `fonts/OFL.txt` |
| `strategies.js` | Built-in strategies |
| `custom-strategies.js` | Memory-one and code-editor strategies |
| `engine.js` | Game and tournament engine (`runTournament`) and sanity checks; no page code |
| `sweep.js`, `analysis.js`, `evolution.js`, `play.js` | Sweeps and maps, confidence runs and matchups, evolution models, play against a bot; no page code |
| `ui-common.js`, `ui-*.js` | Shared page code, then one file per page |
| `context.md` | Design decisions and project history |
| `.claude/launch.json` | Local test server for Claude Code sessions (`python3 -m http.server 8765`); not needed to use the app |
