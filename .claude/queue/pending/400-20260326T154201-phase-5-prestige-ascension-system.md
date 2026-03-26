---
id: 400-20260326T154201-phase-5-prestige-ascension-system
hash_id: c7e50ff4
title: "Phase 5: Prestige & Ascension System"
priority: 400
type: feature
created: 2026-03-26T15:42:01Z
status: plan
target_branch: queue/phase-5-prestige-ascension-system
test_command: ""
estimated_scope: large
---

## Objective

Add the prestige/ascension system UI that lets players reset progress at floor 50+ to earn Star Dust — a permanent currency that boosts all future runs. This is the meta-progression loop that gives the game long-term replayability. Includes prestige confirmation dialog, Star Dust resource display, a permanent upgrade shop for spending Star Dust, post-prestige speed indicator, daily diminishing returns visibility, and prestige history/stats.

## Acceptance Criteria

- [ ] "Ascend" button appears when `dungeon.maxFloor >= 50` (prestige unlockFloor)
- [ ] Ascend button shows Star Dust reward preview: calculated from `pow(floor(maxFloor/10), 1.5)` with diminishing
- [ ] Confirmation dialog before prestige: shows what will be reset, what will be kept, Star Dust gain
- [ ] Daily diminishing returns displayed: "Prestige #N today: {X}% efficiency" based on `dailyDiminishing` config
- [ ] After prestige: game resets (gold, buildings, upgrades, party, dungeon back to floor 1) but keeps Star Dust, prestigeCount, timestamps
- [ ] Star Dust displayed in header (cosmic/purple theme) alongside gold/gems/faith
- [ ] Star Dust permanent bonuses shown: +2% damage/HP per total Star Dust, +1% gold per total Star Dust
- [ ] Permanent upgrade shop: spend current Star Dust on named upgrades (starting speed boost, starting gold, unlock retention)
- [ ] Post-prestige speed indicator: shows how current run compares to previous (e.g., "2.5x faster than first run")
- [ ] Prestige stats panel: total prestiges, total Star Dust earned, best floor, fastest run to floor 50
- [ ] Prestige triggers a special toast notification with celebration styling
- [ ] Save/load correctly preserves all prestige state across browser sessions
- [ ] Zero emojis in code

## Implementation Approach

### Step 1: Add Ascend button to dungeon panel

In the `DungeonStatus` component (or a new `PrestigePanel`), add a conditional "Ascend" button:
- Only visible when `engine.state.dungeon.maxFloor >= CONFIG.prestige.unlockFloor`
- Shows Star Dust preview: calculate `pow(floor(maxFloor/10), 1.5)` and apply diminishing based on recent prestiges
- Button styling: cosmic/purple theme, glowing effect to draw attention
- Disabled during the first few floors after a fresh start (prevent accidental instant re-prestige)

### Step 2: Build prestige confirmation dialog

Create a `PrestigeDialog` component (modal overlay):

Content:
- "Ascend to the Stars?" title
- Star Dust gain: "{X} Star Dust" (with diminishing applied)
- Diminishing info: "Prestige #{N+1} today — {percentage}% efficiency"
- "What you'll lose:" — gold, buildings, upgrades, party, floor progress, potions, blessings
- "What you'll keep:" — Star Dust (current + gained), prestige count, permanent bonuses
- "Current permanent bonuses:" — +{totalStarDust * 2}% damage/HP, +{totalStarDust * 1}% gold
- "After ascension:" — +{(totalStarDust + gained) * 2}% damage/HP, +{(totalStarDust + gained) * 1}% gold
- Two buttons: "Ascend" (confirms) and "Cancel"

### Step 3: Wire prestige action

When player confirms:
1. Call `engine.triggerPrestige()` — returns `{ starDustGained }`
2. Fire a celebration toast: "Ascended! +{X} Star Dust"
3. Clear any active potion effects (Phase 4 state)
4. UI should re-render showing reset state (floor 1, no buildings, etc.)
5. Save game immediately after prestige

### Step 4: Add Star Dust to header

When `engine.state.totalStarDust > 0` OR `engine.state.prestigeCount > 0`, show Star Dust in the header resource bar:
- Display: current spendable Star Dust (`state.starDust`) and total earned (`state.totalStarDust`)
- Cosmic purple styling, distinct from gold/gems/faith
- Tooltip or sub-label: "Permanent: +{totalStarDust * 2}% DMG/HP, +{totalStarDust}% Gold"

### Step 5: Build permanent upgrade shop

Create a `StarDustShop` component (new panel, visible after first prestige):

Permanent upgrades purchasable with spendable `state.starDust`:
1. **Starting Gold** — Cost: 5 SD — Start each run with 100 gold. Levels: each level doubles starting gold. Max 5 levels.
2. **Starting Speed** — Cost: 8 SD — Start with faster room clear (+10% per level). Max 5 levels.
3. **Building Memory** — Cost: 15 SD — Retain 1 building level per purchase after prestige (e.g., Blacksmith starts at Lv1 instead of Lv0). Max 3 levels.
4. **Party Loyalty** — Cost: 20 SD — Retain 1 party member after prestige. Max 2 levels.
5. **Star Dust Magnet** — Cost: 10 SD — +10% Star Dust gain per level. Max 5 levels.

These upgrades are NEW state not in the current engine. Add to embedded engine copy:
```
state.permanentUpgrades = {
  startingGold: 0,
  startingSpeed: 0,
  buildingMemory: 0,
  partyLoyalty: 0,
  starDustMagnet: 0,
}
```

Modify `_initState()` in embedded copy to apply permanent upgrades after prestige reset:
- Apply `startingGold`: `state.gold = 100 * pow(2, level)`
- Apply `startingSpeed`: reduce `baseRoomTime` by 10% per level
- Apply `buildingMemory`: set blacksmith level to min(memory level, pre-prestige level)
- Apply `partyLoyalty`: retain first N party members from pre-prestige

Modify `triggerPrestige()` in embedded copy to preserve `permanentUpgrades` through reset.

### Step 6: Post-prestige speed indicator

Track run timing to show acceleration:
- Add `state.runTimings` array: `[{ prestigeNumber, floorReachedTimestamps: { 10: seconds, 20: seconds, ... } }]`
- On reaching floors 10, 20, 30, 40, 50, record `elapsedSeconds - runStartTime`
- Compare current run's timings to first run (or best run)
- Display in dungeon status: "2.5x faster to Floor 10 than Run #1"

This is informational only — a motivational indicator. Keep the data collection lightweight.

### Step 7: Prestige stats panel

Create a `PrestigeStats` component (collapsible, shown after first prestige):
- Total Prestiges: `state.prestigeCount`
- Total Star Dust Earned: `state.totalStarDust`
- Current Star Dust: `state.starDust`
- Best Floor: track in `state.bestMaxFloor` (new field, persists through prestige)
- Current permanent bonuses breakdown
- Permanent upgrades purchased and their effects

### Step 8: Daily diminishing returns display

Show diminishing info near the Ascend button and in the dialog:
- Count recent prestiges: `state.prestigeTimestamps.filter(t => elapsedSeconds - t < 86400).length`
- Current efficiency: `pow(0.8, recentCount) * 100`%
- Next prestige would yield: base SD * efficiency
- "Resets in: {hours}h" — time until oldest prestige in window ages out of 24h

### Step 9: Rebalance check

After implementing, manually test the full prestige loop:
1. Play to floor 50+ (use browser console `engine.state.dungeon.maxFloor = 55` for testing)
2. Prestige, verify reset + Star Dust gain
3. Play again, verify faster progression
4. Check that permanent upgrades feel impactful but not game-breaking
5. If Star Dust gains feel too high/low, adjust `starDustBase` or permanent bonus multipliers in embedded config

### Step 10: CSS additions

- Prestige button: cosmic purple gradient, subtle glow/pulse animation
- Confirmation dialog: dark overlay, centered modal, dramatic styling
- Star Dust resource: purple/cosmic color (#9b59b6 or similar)
- Permanent upgrade shop: card grid, level indicators, cost display
- Speed indicator: green text for faster, neutral for same, red for slower
- Celebration toast: special golden/cosmic styling, larger than normal toasts

## Key Files

- `index.html` — the single-file game (all changes go here)
- `simulation/engine.js` — reference for: `triggerPrestige()` method (what resets, what's kept), `_initState()` (reset state shape), `_calculatePlayerStats()` (Star Dust bonus application: `1 + totalStarDust * 0.02`), `getGoldPerRoom()` (Star Dust gold bonus: `1 + totalStarDust * 0.01`)
- `simulation/config.js` — reference for: `prestige.unlockFloor` (50), `prestige.starDustBase` (1.5), `prestige.dailyDiminishing` (0.8)

## Patterns to Follow

- React + htm tagged templates
- `formatNumber()` for all numbers
- Engine state read directly in render
- Dark theme, card-based layout
- New mechanics added to embedded engine copy only (not `simulation/engine.js`)
- Toast system from Phase 4 for prestige events
- Modal dialog pattern: overlay + centered card
- Zero emojis in code

## Context & Constraints

- Phase 4 must be completed first — depends on toast system
- Permanent upgrade shop is NEW — not in the simulation engine. Add only to embedded copy in `index.html`. Keep `simulation/engine.js` untouched for test stability.
- The engine's `triggerPrestige()` already handles the core reset. The UI work is confirmation dialog, reward display, and permanent upgrades.
- `starDust` = spendable currency, `totalStarDust` = cumulative (used for passive bonuses). Don't confuse them.
- Daily diminishing uses `elapsedSeconds` not real wall time — this means in-game time, which is fine for balance but means the "24h window" is game-hours not real-hours. This is by design (simulation compatibility).
- Save format version should bump to 2 to handle new `permanentUpgrades` and `runTimings` state. Add migration logic: if loaded save is version 1, add default `permanentUpgrades` and `runTimings`.
- The `bestMaxFloor` field needs to persist through prestige — add to the list of kept fields in `triggerPrestige()`.
- Keep the permanent upgrade shop balanced: upgrades should provide meaningful acceleration but not trivialize the early game. Building Memory and Party Loyalty are the strongest — hence higher costs.

## Commit Guidance

feat: add prestige system with Star Dust and permanent upgrades

- Ascension UI with confirmation dialog and Star Dust preview
- Permanent upgrade shop (5 upgrades: starting gold, speed, building memory, party loyalty, magnet)
- Star Dust resource display with passive bonus breakdown
- Post-prestige speed comparison indicator
- Daily diminishing returns visibility
- Prestige stats and history panel
- Save version migration (v1 -> v2)