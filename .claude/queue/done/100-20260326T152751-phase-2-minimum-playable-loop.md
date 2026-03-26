---
id: 100-20260326T152751-phase-2-minimum-playable-loop
hash_id: 73912f46
title: "Phase 2: Minimum Playable Loop"
priority: 100
type: feature
created: 2026-03-26T15:27:51Z
status: plan
target_branch: queue/phase-2-minimum-playable-loop
test_command: ""
estimated_scope: large
completed: 2026-03-26T16:08:17Z
commits: "5c32d87:feat: add minimum playable loop with browser UI"
---

## Objective

Create a playable single-file `index.html` that embeds the GameEngine from Phase 1 and wraps it with a minimal React+htm UI. The player can see gold accumulate, upgrade the Blacksmith, watch dungeon progression, and save/load via localStorage. This is the first thing a player can actually open in a browser and interact with.

## Acceptance Criteria

- [ ] Single `index.html` file — open in browser, game starts immediately
- [ ] React 18 + htm loaded via CDN (unpkg), no build step
- [ ] GameEngine class embedded inline (copy from `simulation/engine.js`, strip `module.exports`)
- [ ] Config object embedded inline (copy from `simulation/config.js`, strip `module.exports`)
- [ ] `formatNumber()` used for ALL number display — never raw floats
- [ ] Gold counter displayed prominently, updates in real-time
- [ ] Blacksmith building panel: shows level, upgrade cost, upgrade button (disabled when can't afford)
- [ ] Weapon and Armor upgrade panels: same pattern as Blacksmith
- [ ] Dungeon progress display: current floor, current room, max floor reached
- [ ] Combat log or status indicator showing last combat result (won/lost, floor, HP remaining)
- [ ] Game loop: `requestAnimationFrame` drives rendering, accumulated delta time drives 1Hz engine ticks
- [ ] Save to localStorage every 30 seconds automatically + manual save button
- [ ] Load from localStorage on page open (resume where you left off)
- [ ] Reset/new game button with confirmation
- [ ] Dark theme, dungeon aesthetic (CSS only, no images)
- [ ] No external dependencies beyond React+htm CDN
- [ ] Zero emojis in code

## Implementation Approach

### Step 1: Create `index.html` skeleton

Create the HTML file with:
- `<!DOCTYPE html>` with dark-themed CSS in a `<style>` block
- CDN script tags for React 18, ReactDOM 18, and htm
- A single `<div id="root">` mount point
- One large `<script>` block containing all game code

CSS should use:
- Dark background (`#1a1a2e` or similar), light text
- Card-based layout for building panels
- Monospace font for numbers
- Simple button styles with hover/disabled states
- CSS grid or flexbox for layout (header with gold, main area with panels, footer with dungeon status)

### Step 2: Embed engine code

Copy these into the `<script>` block (removing `module.exports` lines):
1. `SeededRNG` class from `simulation/engine.js`
2. `formatNumber()` function from `simulation/engine.js`
3. `calcCost()` function from `simulation/engine.js`
4. `GameEngine` class from `simulation/engine.js`
5. Config object from `simulation/config.js` — assign to `const CONFIG = { ... }`

Important: The engine code is copied verbatim (minus module.exports). Do NOT refactor or restructure it. Phase 2 UI wraps the existing engine as-is.

### Step 3: Implement save/load system

```js
const SAVE_KEY = 'dungster-save';
const SAVE_VERSION = 1;

function saveGame(engine) {
  const save = {
    version: SAVE_VERSION,
    state: engine.getState(),
    elapsed: engine.elapsedSeconds,
    rngSeed: engine.rng.seed,
    timestamp: Date.now(),
  };
  localStorage.setItem(SAVE_KEY, JSON.stringify(save));
}

function loadGame(engine) {
  const raw = localStorage.getItem(SAVE_KEY);
  if (!raw) return false;
  const save = JSON.parse(raw);
  if (!save || save.version !== SAVE_VERSION) return false;
  engine.loadState(save.state);
  engine.elapsedSeconds = save.elapsed;
  engine.rng.seed = save.rngSeed;
  return save.timestamp; // return timestamp for offline calc later
}
```

### Step 4: Implement game loop

Use `requestAnimationFrame` for render loop, accumulate delta time, call `engine.tick(1)` for each full second accumulated:

```js
let lastFrameTime = performance.now();
let accumulator = 0;

function gameLoop(currentTime) {
  const dt = (currentTime - lastFrameTime) / 1000;
  lastFrameTime = currentTime;
  accumulator += dt;

  while (accumulator >= 1) {
    engine.tick(1);
    accumulator -= 1;
  }

  // trigger React re-render via setState
  renderTrigger();

  requestAnimationFrame(gameLoop);
}
```

Auto-save every 30 seconds using a counter in the loop.

### Step 5: Build React components with htm

Use `htm.bind(React.createElement)` as the tagged template literal. Components:

1. **App** — top-level, holds engine ref, manages re-render trigger
2. **Header** — gold display (large, prominent), gems display (small), floor indicator
3. **BuildingPanel** — reusable for Blacksmith (and later other buildings). Props: name, level, cost, canAfford, onUpgrade. Shows only unlocked buildings.
4. **UpgradePanel** — for Weapon/Armor. Same pattern as BuildingPanel.
5. **DungeonStatus** — current floor/room, max floor, running/wiped indicator, simple progress bar for rooms within current floor
6. **CombatLog** — last 5 combat results (won/lost, floor, boss indicator). Keep a small ring buffer.
7. **ControlBar** — Save button, Reset button (with confirm), save status indicator ("Saved 5s ago")

Component hierarchy:
```
App
  Header (gold, gems, floor)
  main
    BuildingPanel (blacksmith — only one in Phase 2, but structured for reuse)
    UpgradePanel (weapon)
    UpgradePanel (armor)
  DungeonStatus (floor, room, progress)
  CombatLog (last results)
  ControlBar (save, reset)
```

### Step 6: Wire up interactions

- Upgrade buttons call `engine.upgradeBuilding()` / `engine.upgradeEquipment()`
- Buttons disable when `engine.state.gold < engine.getCost(...)`
- Re-render happens every frame via the game loop (React will diff efficiently)
- Save button calls `saveGame(engine)`
- Reset button shows `confirm()` dialog, then calls `engine._initState()` and clears localStorage

### Step 7: Polish the layout

- Responsive: works on desktop and mobile (min-width ~360px)
- Gold counter should have a subtle pulse/glow animation when gold changes
- Upgrade buttons show cost in formatted numbers
- Floor progress should feel like the dungeon is "moving" — even a simple room counter incrementing
- Add a simple header/title: "Dungster" or similar

## Key Files

- `simulation/engine.js` — GameEngine class to embed (copy verbatim, strip module.exports)
- `simulation/config.js` — config object to embed (copy verbatim, strip module.exports)
- `.claude/DESIGN-DECISIONS.md` — architecture decisions (React+htm, single file, game loop approach)
- `.claude/CLAUDE.md` — conventions (formatNumber everywhere, zero emojis, single file)

## Patterns to Follow

- React via CDN + `htm` tagged templates (no JSX, no build step)
- `const html = htm.bind(React.createElement)` — use `html` as template tag
- All numbers displayed via `formatNumber()` — never raw `.toString()` or template literals with numbers
- Engine is instantiated once, not recreated. React reads `engine.state` directly each render.
- Config is a const, never mutated at runtime
- `requestAnimationFrame` loop drives rendering; engine ticks at 1Hz via delta accumulation
- Dark theme, monospace numbers, card-based panels
- Zero emojis in code or UI

## Context & Constraints

- This is Phase 2 of 7. Only Blacksmith building is interactable. Temple/Tavern/Alchemist/GuildHall unlock via milestones but are NOT shown yet (Phase 3 adds those).
- Weapon and Armor upgrades ARE included (they're part of the minimum loop — player needs to get stronger).
- Do NOT implement: party system, faith/blessings, prestige, synergies UI, toast notifications, offline progress dialog, sound. Those are Phases 3-7.
- The engine already handles milestone unlocks internally — buildings will unlock in state but we only SHOW blacksmith in the UI for now.
- Combat log is informational only — player cannot control combat directly (it's idle).
- CDN URLs: use `unpkg.com` for React, ReactDOM, and htm. Use exact version pins (React 18.2.0, htm 3.1.1).
- Save format must include version number for future migration.

## Commit Guidance

feat: add minimum playable loop with browser UI

- Single index.html with embedded GameEngine and React+htm UI
- Blacksmith building, weapon/armor upgrades, gold counter
- Dungeon progress display with combat log
- localStorage save/load with auto-save
- Dark dungeon theme, responsive layout
## Outcome

- **status**: completed
- **branch**: queue/phase-2-minimum-playable-loop
- **commits**: 5c32d87 feat: add minimum playable loop with browser UI
- **test_results**: no test_command defined (browser app - verified JS syntax)
- **notes**: All acceptance criteria met. Engine code embedded verbatim from simulation/engine.js. Only blacksmith building shown in UI per plan. React 18 + htm loaded via unpkg CDN.
