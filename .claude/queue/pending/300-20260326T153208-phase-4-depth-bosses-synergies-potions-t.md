---
id: 300-20260326T153208-phase-4-depth-bosses-synergies-potions-t
hash_id: 5d1b53ce
title: "Phase 4: Depth - Bosses, Synergies, Potions & Toasts"
priority: 300
type: feature
created: 2026-03-26T15:32:08Z
status: plan
target_branch: queue/phase-4-depth-bosses-synergies-potions-t
test_command: ""
estimated_scope: large
---

## Objective

Add depth systems to the game: boss encounter UI with special visual treatment, synergy discovery notifications and a synergy codex, a potion system tied to the Alchemist building, detailed equipment stat breakdowns, and a toast notification system that surfaces game events to the player. This makes the game feel alive with feedback and gives players more to discover.

## Acceptance Criteria

- [ ] Boss encounters have distinct visual treatment in dungeon status (skull icon or red text, "BOSS" label)
- [ ] Boss floor indicator: approaching boss rooms show warning (e.g., "Boss in 2 rooms...")
- [ ] Boss kill celebration in combat log with gem reward display
- [ ] Synergy discovery triggers a toast notification with synergy name and description
- [ ] Synergy codex panel: lists all 5 synergies, discovered ones show details, undiscovered show "???"
- [ ] Synergy descriptions explain what conditions triggered them and their bonus
- [ ] Potion system: Alchemist building (when unlocked) generates potions over time
- [ ] Potion types: HP Potion (heal party), Damage Potion (temp damage boost), Speed Potion (temp room clear speed)
- [ ] Potion UI: shows potion inventory, use buttons, auto-brew timer
- [ ] Equipment detail panel: weapon shows damage stats (base + bonuses), armor shows HP stats (base + bonuses)
- [ ] Stat breakdown shows: base value, building bonus, blessing bonus, party bonus, star dust bonus (each line)
- [ ] Toast notification system: queue-based, shows at top of screen, auto-dismisses after 3-4 seconds
- [ ] Toast events: milestone unlocks, synergy discoveries, boss kills, loot drops, potion brewed, new max floor
- [ ] Toasts stack (max 3 visible), older ones fade out
- [ ] All numbers via `formatNumber()`
- [ ] Zero emojis in code

## Implementation Approach

### Step 1: Build toast notification system

This is foundational — other features depend on it. Create a `ToastManager` and `ToastContainer` component.

Toast system design:
- `toastQueue` array held in App-level state (or a simple global array)
- Each toast: `{ id, type, message, timestamp }`
- Types: 'milestone', 'synergy', 'boss', 'loot', 'potion', 'achievement'
- `addToast(type, message)` function pushes to queue
- `ToastContainer` renders up to 3 toasts, positioned fixed at top-right
- Each toast auto-removes after 4 seconds via CSS animation + cleanup
- CSS: slide-in from right, colored border by type (gold for loot, purple for synergy, red for boss, green for milestone, blue for potion)

### Step 2: Hook toast triggers into game loop

In the game loop (where `engine.tick()` is called), detect events by comparing state before/after tick:

- **Milestones**: compare `Object.keys(engine.state.milestones)` length before/after
- **Synergies**: compare `Object.keys(engine.state.synergiesDiscovered)` length before/after
- **Boss kills**: compare `engine.state.totalBossKills` before/after
- **New max floor**: compare `engine.state.dungeon.maxFloor` before/after
- **Loot drops**: detect via extended `simulateRun()` return (add `lootDropped` flag — engine change in embedded copy)
- **Wipes**: compare `engine.state.totalDeaths` before/after

Snapshot the relevant counters before `tick()`, compare after, fire toasts for any changes.

### Step 3: Enhance boss encounter UI in dungeon status

In the `DungeonStatus` component:
- Calculate if current floor is a boss floor: `floor % config.combat.bossInterval === 0`
- Calculate rooms remaining to boss: `roomsInFloor - currentRoom`
- Show boss warning: "Boss approaching!" when within 2 rooms of the boss room (last room of a boss floor)
- Show "BOSS FIGHT" label during boss room combat
- Boss floor numbers rendered in red/orange
- After boss kill, show "Boss Defeated!" briefly (via toast + combat log entry)

### Step 4: Add synergy codex panel

Create a `SynergyCodex` component (collapsible section or tab):

All 5 synergies with their display info:
- `forgedArms`: "Forged Arms" — "Blacksmith Lv3 + Weapon Lv3: Enhanced weapon forging" 
- `divineHealing`: "Divine Healing" — "Temple Lv3 + Cleric: Blessed regeneration"
- `partyMorale`: "Party Morale" — "Tavern Lv2 + 3 Party Members: Boosted party spirit"
- `arcaneInfusion`: "Arcane Infusion" — "Alchemist Lv3 + Mage: Magical enhancement"
- `prosperousVillage`: "Prosperous Village" — "All 5 Buildings Lv5+: Village-wide prosperity"

Discovered synergies show full name, description, and a checkmark. Undiscovered show "???" with a hint about the category (e.g., "Forge-related" for forgedArms). Progress counter: "3/5 Discovered".

### Step 5: Implement potion system

This is a NEW mechanic not in the current engine. Add it to the embedded engine copy in `index.html`:

Potion state (add to `engine.state`):
```
potions: {
  hp: 0,
  damage: 0,
  speed: 0,
  brewTimer: 0,
  brewInterval: 60, // seconds between auto-brews
}
```

Potion mechanics:
- Alchemist building auto-brews a random potion every `brewInterval` seconds (60s base, reduced by alchemist level: `60 / (1 + level * 0.1)`)
- Max 5 of each potion type
- HP Potion: no direct effect in idle combat (heal is instant, but party is always at full between rooms). Instead: "Next wipe is prevented" — party survives one wipe.
- Damage Potion: +50% damage for 30 seconds (add a `potionDmgBoost` timer to state)
- Speed Potion: +50% room clear speed for 30 seconds (modify `roomTime` calc)

Add potion logic to `tick()`:
- Decrement `brewTimer`, brew potion when it hits 0 (if alchemist unlocked and level > 0)
- Decrement active potion effect timers

Create `PotionPanel` component (shown when alchemist is unlocked):
- 3 potion slots: HP, Damage, Speed — each shows count and "Use" button
- Brew timer display: "Next potion in Xs"
- Active effects indicator: "Damage Boost: 25s remaining"

### Step 6: Add equipment detail panel

Enhance existing weapon/armor `UpgradePanel` components with an expandable stat breakdown.

When user clicks/taps an equipment panel, show detailed stats:

**Weapon breakdown:**
- Base Damage: `config.combat.basePlayerDmg`
- Weapon Bonus: `+{weaponLevel * 15}%`
- Blacksmith Bonus: `+{bsLevel * 5}%`
- Attack Blessing: `+25%` (if active)
- Star Dust Bonus: `+{totalStarDust * 2}%`
- Party Damage: `+{sum of party dmg contributions}`
- **Total: {totalDmg}**

**Armor breakdown:**
- Base HP: `config.combat.basePlayerHP`
- Armor Bonus: `+{armorLevel * 15}%`
- Alchemist Bonus: `+{alchLevel * 3}%`
- Defense Blessing: `+25%` (if active)
- Star Dust Bonus: `+{totalStarDust * 2}%`
- Party HP: `+{sum of party HP contributions}`
- **Total: {totalHP}**

Also show: Crit Chance, Regen/sec

Use `formatNumber()` for all values. Panel toggles open/closed on click.

### Step 7: Enhance combat log

Extend the combat log ring buffer entries to include richer data:
- Boss fights: red/orange entry with "BOSS" prefix
- Loot drops: gold-colored "Loot!" suffix  
- Wipe: red entry with "Wiped at Floor X"
- New max floor: green entry "New record: Floor X!"
- Gem rewards from boss: "+1 Gem" appended

Combat log should show ~8 most recent entries (up from 5 in Phase 2).

### Step 8: CSS additions

- Toast notifications: fixed position top-right, slide-in animation, type-colored borders
- Boss indicators: red/orange text, pulsing effect on boss floor
- Synergy codex: card layout, discovered vs undiscovered styling
- Potion panel: compact pill-shaped buttons with count badges
- Equipment detail: collapsible section with stat rows (label: value alignment)
- Active potion effects: glowing indicator bar

## Key Files

- `index.html` — the single-file game (all changes go here)
- `simulation/engine.js` — reference for: `resolveCombat()` return shape (isBoss field), `_checkSynergies()` (5 synergy conditions), `_calculatePlayerStats()` (stat computation for breakdown), `tick()` structure (where to add potion logic)
- `simulation/config.js` — reference for: `combat.bossInterval` (5), building configs, party class stats

## Patterns to Follow

- React + htm tagged templates
- `formatNumber()` for all numbers
- Engine state read directly in render (no separate React state for game data)
- Dark theme, card-based layout
- New mechanics added to embedded engine copy in `index.html`, NOT to `simulation/engine.js`
- Toast system is event-driven via before/after state comparison in game loop
- Zero emojis in code

## Context & Constraints

- Phase 3 must be completed first — this builds on the multi-building UI
- Potion system is NEW — not in the simulation engine. Add it only to the embedded copy in `index.html`. Do NOT modify `simulation/engine.js` (keeps balance tests stable).
- Synergies currently have no gameplay bonus in the engine (they just set flags). For now, the codex is informational/collectible. Actual stat bonuses from synergies could be added in a future iteration but are NOT required for this phase.
- The `_checkSynergies()` return value (array of newly discovered synergy names) is currently unused by `tick()`. The game loop should capture it for toast triggers.
- Modify `tick()` in embedded copy to return `{ milestones: [], synergies: [], bossKills: 0, newMaxFloor: false }` so the game loop can fire toasts without before/after diffing. This is cleaner than snapshot comparison.
- GuildHall synergy ("Prosperous Village") requires all 5 buildings at level 5+ — since GuildHall UI isn't shown until Phase 6, this synergy may be hard to discover. That's OK — it's a hidden endgame discovery.
- HP Potion "prevents next wipe" mechanic requires a flag check in `simulateRun()` — modify the embedded copy

## Commit Guidance

feat: add depth systems with bosses, synergies, potions, and toasts

- Boss encounter UI with visual indicators and warnings
- Synergy codex with 5 discoverable synergies
- Potion system with auto-brew from Alchemist (HP, Damage, Speed)
- Equipment stat breakdown panels
- Toast notification system for game events
- Enhanced combat log with richer entries