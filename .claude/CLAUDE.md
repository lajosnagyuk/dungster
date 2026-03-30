# Idle Dungeon Crawler (dungster)

Browser-based idle clicker RPG. Single-file React app, no backend, all state in localStorage.

## Key Documents
- `.claude/DESIGN-DECISIONS.md` — architecture choices and progress tracker
- `.claude/BALANCE-LOG.md` — simulation results and parameter tuning history (created in Phase 1)

## Conventions
- Single file: `index.html` — all code lives here
- React via CDN + htm for JSX-free templating
- Game engine is a pure JS class (no DOM dependency) — testable headless
- `formatNumber()` for ALL number display — never raw floats
- Monotonic tick counter for all in-session timing
- Deterministic combat — no hidden RNG
- Zero emojis in code
