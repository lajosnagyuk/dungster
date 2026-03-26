---
id: 200-20260326T152957-phase-3-building-expansion-party-system
hash_id: 19b8bdcb
title: "Phase 3: Building Expansion & Party System"
priority: 200
type: feature
created: 2026-03-26T15:29:57Z
status: plan
target_branch: queue/phase-3-building-expansion-party-system
test_command: ""
estimated_scope: large
---

## Objective

Expand the Phase 2 UI to show all milestone-unlocked buildings (Temple, Tavern, Alchemist) and add the party recruitment system, faith resource with gold-to-faith conversion, blessings, and loot drop indicators. Buildings appear as they unlock via the milestone system already in the engine. This transforms the game from a single-building demo into a multi-system idle RPG.

## Acceptance Criteria

- [ ] Temple panel appears when `templeUnlock` milestone triggers (floor 3), shows level, upgrade cost, upgrade button
- [ ] Tavern panel appears when `tavernUnlock` milestone triggers (floor 8), shows level, upgrade cost, upgrade button
- [ ] Alchemist panel appears when `alchemistUnlock` milestone triggers (floor 15), shows level, upgrade cost, upgrade button
- [ ] Faith resource displayed in header alongside gold/gems when Temple is unlocked
- [ ] Gold-to-faith conversion UI on Temple panel: input amount or preset buttons (10%, 25%, 50%), calls `engine.convertToFaith()`
- [ ] Blessings panel (under Temple or separate): 3 blessing buttons (Attack Boost, Defense Boost, Gold Boost) with faith costs, active state indicator
- [ ] Party recruitment panel (under Tavern): shows 4 class buttons (Warrior, Rogue, Cleric, Mage) with recruit cost, calls `engine.recruitPartyMember()`
- [ ] Party roster display: list of recruited members showing class type and role icon/label
- [ ] Recruit cost increases shown correctly (scales with `partyRecruitCount`)
- [ ] Loot drop indicator in combat log: show when bonus gold drops from loot (already computed in engine)
- [ ] Alchemist bonus shown: HP boost indicator in player stats area
- [ ] All new numbers displayed via `formatNumber()`
- [ ] Milestone unlock has a brief visual indicator (e.g., panel slides in or flashes)
- [ ] Existing Phase 2 functionality preserved (Blacksmith, Weapon, Armor, Dungeon, Save/Load)
- [ ] Zero emojis in code

## Implementation Approach

### Step 1: Add building panels section

In `index.html`, refactor the building area from a single Blacksmith panel to a dynamic list. Iterate over `Object.keys(engine.state.buildings)` and render a `BuildingPanel` component for each unlocked building. The `BuildingPanel` component from Phase 2 should already be reusable — just pass different props.

Building display names and descriptions:
- `blacksmith` -> "Blacksmith" — "Increases damage by 5% per level"
- `temple` -> "Temple" — "Convert gold to faith. +10% conversion per level"
- `tavern` -> "Tavern" — "Recruit party members here"
- `alchemist` -> "Alchemist" — "Increases HP by 3% per level"

Each building panel shows: name, level, cost of next upgrade, upgrade button (disabled if can't afford or not enough gold).

Buildings that are not yet unlocked should NOT render at all (no greyed-out placeholders).

### Step 2: Add faith resource to header

When Temple is unlocked (`engine.state.buildings.temple.unlocked === true`), show faith alongside gold and gems in the header. Use `formatNumber()` for display.

### Step 3: Add faith conversion UI to Temple panel

Extend the Temple's `BuildingPanel` (or add a sub-component) with:
- A row of preset conversion buttons: "Convert 10%", "Convert 25%", "Convert 50%" of current gold
- Each button calls `engine.convertToFaith(amount)` where amount = gold * percentage
- Show the faith that would be gained (preview): `amount * config.economy.faithConversionRate * (1 + templeLevel * 0.1)`
- Disable buttons when gold is 0 or temple level is 0

### Step 4: Add blessings panel

Create a `BlessingsPanel` component, shown when Temple is unlocked. Display 3 blessing buttons:
- "Attack Boost" — 10 faith, +25% damage (shows active/inactive)
- "Defense Boost" — 10 faith, +25% HP (shows active/inactive)
- "Gold Boost" — 15 faith, +50% gold income (shows active/inactive)

Each button: calls `engine.activateBlessing(type)`, disabled if already active or not enough faith. Active blessings have a visual indicator (glow, different color, checkmark text).

Note: In the current engine, blessings are permanent once activated (no duration). This is fine for now — Phase 5 may add expiry.

### Step 5: Add party recruitment to Tavern panel

When Tavern is unlocked, show a `PartyPanel` component with:
- 4 class buttons: Warrior, Rogue, Cleric, Mage
- Each shows the recruit cost (same cost for all — `engine.getCost('recruit')`)
- Each calls `engine.recruitPartyMember(classType)`
- Disabled when can't afford

Class descriptions (shown as tooltips or subtitles):
- Warrior: "+HP, Tanky"
- Rogue: "+Crit chance"
- Cleric: "HP Regen"
- Mage: "+Damage"

### Step 6: Add party roster display

Below the recruit buttons, show a list of current party members:
- Each entry shows: class name, a simple text icon or colored dot per class
- Show party size: "Party (3/max)" — no max in current engine, but display count
- This reads from `engine.state.party` array

### Step 7: Add player stats summary

Create a small `PlayerStats` component showing computed stats from `engine._calculatePlayerStats()`:
- Total HP, Total Damage, Crit Chance %, Regen/sec
- This helps the player understand the impact of their upgrades and party

Note: `_calculatePlayerStats()` is a private method. The UI can call it directly since engine and UI are in the same file. No need to add a public wrapper.

### Step 8: Enhance combat log with loot indicators

The engine's `simulateRun()` already handles loot drops (bonus gold from `lootDropChance`). The combat results need to flow to the UI. Extend the combat log ring buffer to include loot information.

In the engine's `simulateRun()`, the loot drop is silent (just adds gold). For UI feedback, after each `simulateRun()` call in the game loop, check if bonus gold was awarded and add a "Loot!" indicator to the combat log entry.

Approach: Track gold before/after `simulateRun()` and compare with expected base gold to detect loot drops. Or simpler: add a `lastRunLoot` flag to the run result object. The latter is cleaner — extend `simulateRun()` return to include `lootDropped: true/false`.

### Step 9: Add milestone unlock animation

When a new building unlocks, briefly highlight the new panel. Implementation:
- Track which milestones were triggered since last render
- Compare `engine.state.milestones` with a previous snapshot
- If new milestones appeared, add a CSS class `newly-unlocked` to the new building panel
- CSS: `newly-unlocked` has a brief glow/flash animation (2s), then fades to normal

### Step 10: CSS additions

Add styles for:
- Faith resource (purple/violet color theme)
- Blessing buttons (active = glowing gold, inactive = grey)
- Party member list (compact, colored dots per class)
- Loot indicator (gold sparkle text or highlight in combat log)
- Milestone unlock flash animation
- Conversion buttons (smaller, row layout)
- Player stats panel (compact, secondary text)

## Key Files

- `index.html` — the single-file game (created in Phase 2). ALL changes go here.
- `simulation/engine.js` — reference for engine API methods: `upgradeBuilding()`, `convertToFaith()`, `activateBlessing()`, `recruitPartyMember()`, `getCost()`, `_calculatePlayerStats()`, `simulateRun()` return shape
- `simulation/config.js` — reference for config structure: milestones thresholds, party classes, blessing costs, faith conversion rate

## Patterns to Follow

- React + htm tagged templates (`html` template literal)
- `formatNumber()` for ALL number display
- `BuildingPanel` component pattern from Phase 2 — reuse for all buildings
- Engine is read directly via `engine.state.*` in render — no separate React state for game data
- Dark theme, card-based layout
- Zero emojis in code or UI text

## Context & Constraints

- Phase 2 must be completed first — this modifies `index.html` created there
- GuildHall building is NOT shown yet (Phase 6) — even though it unlocks at floor 30 in the engine, do not render it. Filter it out by name in the UI.
- Prestige is NOT shown yet (Phase 5)
- Synergies logic runs in engine but is NOT surfaced in UI yet (Phase 4)
- The `simulateRun()` return value may need a small extension to include loot drop info. This is an engine change IN `index.html` (the embedded copy), not in `simulation/engine.js`. Keep the simulation copy unchanged for test compatibility.
- Blessings in current engine are permanent once activated (no cooldown/expiry). This is intentional for now.
- Party recruitment cost is shared across all classes (scales by `partyRecruitCount`), not per-class

## Commit Guidance

feat: add building expansion with party system and faith mechanics

- Temple, Tavern, Alchemist buildings with milestone-driven unlocks
- Party recruitment UI with 4 classes (warrior, rogue, cleric, mage)
- Faith resource with gold conversion and 3 blessings
- Loot drop indicators in combat log
- Player stats summary panel
- Milestone unlock animations