# Idle Dungeon Crawler — Design Decisions

## Architecture Decision: Single HTML File with Embedded React

The spec mandates a single-file browser app. We'll use a single `index.html` with:
- React loaded via CDN (unpkg)
- All game logic, state management, and UI in one file
- No build step required — open in browser and play

**Why not a bundled React app?** The spec says "no CDN dependencies beyond what's available in the artifact sandbox" and "single file." A standalone HTML file with inline `<script>` using React from CDN is the simplest path. We can use `htm` (hyperscript tagged templates) instead of JSX to avoid needing Babel/build tooling.

**Alternative considered:** Vanilla JS without React. Rejected because React's state management and component model will keep the single file organized as complexity grows across 7 phases.

## Architecture Decision: Game Engine Separation

The game will have a clean separation between:
1. **Engine layer** (`GameEngine` class) — pure logic, no DOM, no React. Handles state, ticks, combat, economy.
2. **Simulation layer** (`GameSimulator` class) — wraps engine, runs at 1000x speed, collects metrics.
3. **UI layer** (React components) — renders engine state, dispatches player actions.

This separation is critical because:
- Phase 1 builds and tests the engine with NO UI
- The simulation harness must run headless
- Offline progress calculation reuses the engine at accelerated speed

## Architecture Decision: State Shape

Using the spec's save structure as the canonical state shape from day one. Every system reads/writes to this shape. No separate "runtime state" that diverges from save state — prevents save/load bugs.

## Scaling Parameters (Initial — Subject to Tuning)

Using spec's recommended values as starting point. The simulation harness in Phase 1 will tune these.

## Implementation Phase Order

Following spec exactly:
1. Simulation Core (engine + harness + balance tests)
2. Minimum Playable Loop (Blacksmith + dungeon + gold + save)
3. Building Expansion (Temple, Tavern, Alchemist + party + faith + loot)
4. Depth (bosses, synergies, potions, equipment, toasts)
5. Prestige (ascension, Star Dust, rebalance)
6. Guild Hall & Formations
7. Polish (offline, welcome-back, sounds, export/import)

## Key Technical Decisions

- **Game loop**: `requestAnimationFrame` for rendering, separate 1Hz tick for game logic via accumulated delta time
- **Monotonic tick counter**: Never use `Date.now()` for in-session logic. Track ticks as integers.
- **Number formatting**: `formatNumber()` utility from day one, used everywhere
- **Deterministic combat**: No hidden RNG. Crit uses seeded PRNG or is averaged into DPS calculation
- **Offline progress**: On return, run engine ticks at max speed (no animation), capped at 8 hours. Compare timestamps for drift detection.

## Project Progress

- [x] Design decisions documented
- [ ] Phase 1: Simulation Core
- [ ] Phase 2: Minimum Playable Loop
- [ ] Phase 3: Building Expansion
- [ ] Phase 4: Depth
- [ ] Phase 5: Prestige
- [ ] Phase 6: Guild Hall & Formations
- [ ] Phase 7: Polish
