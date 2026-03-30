# Idle Dungeon Crawler (dungster)

Browser-based idle clicker RPG. Single-file React app, no backend, all state in localStorage.

## Key Documents
- `.claude/DESIGN-DECISIONS.md` — architecture choices and progress tracker
- `.claude/BALANCE-LOG.md` — simulation results and parameter tuning history (created in Phase 1)

## Conventions
- `index.html` — shell (16 lines): head, CSS link, root div, script tags
- `styles.css` — all CSS
- `src/main.js` — all JS (engine, components, game logic) as ES module
- `data/items.json` — 1000-item loot catalog (loaded async at startup)
- Requires a static server (`npx serve .` or `python3 -m http.server`) — no `file://`
- React via CDN (UMD global) + htm for JSX-free templating
- Game engine is a pure JS class (no DOM dependency) — testable headless
- `formatNumber()` for ALL number display — never raw floats
- Monotonic tick counter for all in-session timing
- Deterministic combat — no hidden RNG
- Zero emojis in code
