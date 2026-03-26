---
id: 100-20260326T150115-phase-1-simulation-core-balance-harness
hash_id: 0e27ba3a
title: "Phase 1: Simulation Core & Balance Harness"
priority: 100
type: feature
created: 2026-03-26T15:01:15Z
status: plan
target_branch: queue/phase-1-simulation-core-balance-harness
test_command: "node simulation/test.js"
estimated_scope: large
completed: 2026-03-26T15:14:23Z
commits: "028cacd:feat: add simulation core with game engine and balance harness"
---

## Objective

Build the headless game engine and simulation harness for the Idle Dungeon Crawler. This is Phase 1 from the design spec — no UI, no React, just pure game logic that can be run at 1000x speed to verify balance. All subsequent phases build on this foundation.

The engine must implement: state model, cost/income formulas, combat resolver, dungeon progression, building upgrades, party system, and prestige math. The simulation harness runs automated balance assertions and tunes parameters until all pass.

## Acceptance Criteria

- [ ] Game state model matches the save structure from the design spec (Section 8.2)
- [ ] Cost formula: `cost(level) = baseCost * pow(growthRate, level) * (1 + level * linearFactor)` with all building/upgrade params
- [ ] Income formula: `goldPerRoom(depth) = baseGold * pow(1.08, depth) * (1 + partySize * 0.15)`
- [ ] Combat resolver: deterministic, given same inputs always same output
- [ ] `formatNumber()` utility handles all ranges up to 1e15+ with K/M/B/T suffixes
- [ ] `GameSimulator` class can simulate N hours at 1000x speed
- [ ] All 12 balance assertions from spec Section 10.2 pass
- [ ] Parameters are tuned and logged in `.claude/BALANCE-LOG.md`
- [ ] No external dependencies — runs with `node simulation/test.js`

## Implementation Approach

### File Structure (dev-time only — final game is single file)

```
dungster/
  simulation/
    engine.js      — GameEngine class (pure logic, no DOM)
    simulator.js   — GameSimulator wrapping engine for fast-forward
    test.js        — Balance assertion suite, entry point
    config.js      — Tunable parameters (exported object)
  .claude/
    DESIGN-DECISIONS.md
    BALANCE-LOG.md   — Created by tuning workflow
```

### Step 1: Create `config.js` — All Tunable Parameters

Single source of truth for every magic number. Structure:

```js
module.exports = {
  buildings: {
    blacksmith: { baseCost: 10, growthRate: 1.12, linearFactor: 0.05 },
    temple:     { baseCost: 25, growthRate: 1.15, linearFactor: 0.04 },
    tavern:     { baseCost: 50, growthRate: 1.18, linearFactor: 0.06 },
    alchemist:  { baseCost: 30, growthRate: 1.14, linearFactor: 0.05 },
    guildHall:  { baseCost: 100, growthRate: 1.20, linearFactor: 0.04 },
  },
  upgrades: {
    weapon: { baseCost: 15, growthRate: 1.10, linearFactor: 0.08 },
    armor:  { baseCost: 20, growthRate: 1.10, linearFactor: 0.08 },
  },
  combat: {
    basePlayerHP: 100, basePlayerDmg: 10,
    baseEnemyHP: 30, baseEnemyDmg: 5,
    enemyHPScale: 1.10, enemyDmgScale: 1.08,
    critChance: 0.05, critMultiplier: 1.5,
    roomsPerFloor: 7, // average, can vary 5-10
    bossHPMultiplier: 3.0, bossDmgMultiplier: 1.5,
  },
  economy: {
    baseGoldPerRoom: 5,
    goldDepthScale: 1.08,
    partySizeGoldBonus: 0.15,
    lootDropChance: 0.3, bossLootGuaranteed: true,
    gemPerBoss: 1,
    faithConversionRate: 0.1, // gold -> faith ratio
  },
  party: {
    classes: {
      warrior: { hpMult: 1.5, dmgMult: 0.8 },
      rogue:   { hpMult: 0.8, dmgMult: 1.0, critBonus: 0.10 },
      cleric:  { hpMult: 1.0, dmgMult: 0.6, regenPerSec: 2 },
      mage:    { hpMult: 0.7, dmgMult: 1.4 },
    },
    recruitBaseCost: 50, recruitGrowthRate: 1.5,
  },
  prestige: {
    unlockFloor: 50,
    starDustFormula: (maxFloor) => Math.pow(Math.floor(maxFloor / 10), 1.5),
    dailyDiminishing: 0.8, // each prestige in 24h yields 80% of previous
  },
  dungeon: {
    checkpointInterval: 10, bossInterval: 5,
    baseRoomTime: 3, // seconds at floor 1
  },
  offline: {
    maxHours: 8,
    efficiencyMultiplier: 0.75, // offline earns 75% of active
  },
  milestones: {
    blacksmithUnlock: { type: 'gold', threshold: 25 },
    templeUnlock: { type: 'floor', threshold: 3 },
    tavernUnlock: { type: 'floor', threshold: 8 },
    alchemistUnlock: { type: 'floor', threshold: 15 },
    guildHallUnlock: { type: 'floor', threshold: 30 },
  },
};
```

### Step 2: Create `engine.js` — GameEngine Class

Pure game logic. Methods:

- `constructor(config)` — init state from config
- `getState()` — return current state (matches save schema)
- `loadState(savedState)` — restore from save
- `tick(deltaSeconds)` — advance game by delta (1s normally, larger for fast-forward)
- `upgradeBuildng(name)` — attempt building upgrade, deduct gold
- `upgradeEquipment(slot)` — attempt equipment upgrade
- `recruitPartyMember(classType)` — add party member
- `convertToFaith(goldAmount)` — temple conversion
- `activateBlessing(type)` — spend faith on blessing
- `triggerPrestige()` — reset with star dust reward
- `getCost(type, name)` — calculate current cost for any upgrade
- `getIncome()` — calculate current gold/tick based on dungeon depth
- `resolveCombat(floor, room)` — deterministic combat for one room
- `simulateRun()` — run dungeon from current floor until wipe or completion
- `calculateOfflineProgress(seconds)` — simulate offline time

Key internal methods:
- `_calculatePlayerDPS()` — sum party damage with all multipliers
- `_calculatePlayerEHP()` — effective HP pool
- `_checkMilestones()` — check and trigger milestone events
- `_checkSynergies()` — evaluate cross-building synergies
- `_applyStrategy(strategy)` — for simulator: auto-buy optimal upgrades

### Step 3: Create `simulator.js` — GameSimulator Class

Wraps GameEngine for balance testing:

- `constructor(config)` — create fresh engine
- `simulate(hours, strategy)` — run N hours of game time. Strategy can be 'optimal' (always buy best upgrade), 'passive' (never buy), 'random'
- `getProgressionLog()` — return milestone timeline
- `findDeadZones(thresholdMinutes)` — find gaps between milestones
- `findInflationSpikes(thresholdPerMinute)` — detect runaway resource growth
- `simulatePrestigeLoop(count)` — run multiple prestige cycles
- `getMetrics()` — return key stats (max floor, total gold, resources over time)

The 'optimal' strategy is critical — it simulates a smart player who always buys the most cost-effective upgrade available. This is the baseline for balance assertions.

### Step 4: Create `test.js` — Balance Assertion Suite

Implement all 12 assertions from spec Section 10.2:

1. "First 5 minutes has >= 5 milestones"
2. "No dead zone > 15 minutes in first hour"
3. "No dead zone > 25 minutes in first 4 hours"
4. "Gold income never exceeds 2x cost of cheapest available upgrade"
5. "Gold income never falls below 0.1x cost of cheapest available upgrade"
6. "Prestige at floor 50 yields enough Star Dust for at least 2 meaningful upgrades"
7. "Post-prestige, player reaches previous max floor in < 50% of original time"
8. "No single resource exceeds 1e15 before first prestige"
9. "All synergies are discoverable within 6 hours of play"
10. "Offline progress for 8 hours does not exceed 2 hours of active play progress"
11. "Party wipe rate between floors 1-10 is < 5% with basic upgrades"
12. "Party wipe rate at floor 50 without prestige is > 80%"

Each test prints PASS/FAIL with actual values. Failed tests suggest which config parameters to adjust.

### Step 5: Tune Parameters

Run test suite, adjust config.js parameters, repeat until all 12 assertions pass simultaneously. Log final tuned parameters and test results to `.claude/BALANCE-LOG.md`.

This is iterative — expect 5-15 tuning rounds. Key levers:
- `growthRate` and `linearFactor` control cost curves
- `goldDepthScale` and `baseGoldPerRoom` control income
- `enemyHPScale` and `enemyDmgScale` control difficulty ramp
- `milestones` thresholds control pacing

## Key Files

- `.claude/DESIGN-DECISIONS.md` — architecture decisions and phase tracker
- No existing code — this is greenfield

## Patterns to Follow

- Pure JS, no dependencies, Node.js compatible (CommonJS modules)
- All randomness via seeded PRNG (deterministic combat requirement)
- `formatNumber()` utility even in console output
- Config object is the single source of truth for all magic numbers
- State shape matches the save schema from spec Section 8.2 exactly

## Context & Constraints

- This is Phase 1 of 7. No UI code. No React. No HTML. Just engine + tests.
- The engine code written here will be embedded into `index.html` in Phase 2
- Combat must be deterministic: same inputs = same outputs, always
- The simulation 'optimal' strategy must be smart enough to simulate a real player (buy cheapest effective upgrade, push dungeon when strong enough, prestige when stuck)
- Do NOT implement synergy discovery UI or toast notifications — just the underlying logic that checks synergy conditions
- Every feedback loop must have a damper (diminishing returns). Check the inflation death spiral warnings in spec Section 3.3.
- Numbers must never produce NaN, Infinity, or negative values

## Commit Guidance

feat: add simulation core with game engine and balance harness

Features:
- GameEngine class with full game logic (combat, economy, buildings, party, prestige)
- GameSimulator class for 1000x speed balance testing
- 12 balance assertion tests from design spec
- Tunable config with all game parameters
- Balance log with tuned parameters

## Outcome

- **status**: completed
- **branch**: queue/phase-1-simulation-core-balance-harness
- **commits**: 028cacd feat: add simulation core with game engine and balance harness
- **test_results**: 12/12 PASS
- **notes**: Tuned 3 parameters from plan defaults (baseGoldPerRoom 5->8, efficiencyMultiplier 0.75->0.30, baseRoomTime 3->2). Test 5 required incremental cost sampling instead of end-state comparison. All acceptance criteria met.