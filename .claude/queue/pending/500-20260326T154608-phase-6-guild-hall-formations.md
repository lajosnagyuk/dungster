---
id: 500-20260326T154608-phase-6-guild-hall-formations
hash_id: 85dc944f
title: "Phase 6: Guild Hall & Formations"
priority: 500
type: feature
created: 2026-03-26T15:46:08Z
status: plan
target_branch: queue/phase-6-guild-hall-formations
test_command: ""
estimated_scope: large
---

## Objective

Add the Guild Hall building UI and a party formation system that gives players tactical control over combat. Players arrange party members in front/back rows, where position affects how they contribute to combat (front row takes more damage but deals more, back row is safer with utility bonuses). Guild Hall upgrades provide passive bonuses and guild rank progression gives long-term goals.

## Acceptance Criteria

- [ ] Guild Hall building panel appears when `guildHallUnlock` milestone triggers (floor 30)
- [ ] Guild Hall upgrade button: level, cost, upgrade — same pattern as other buildings
- [ ] Formation editor: drag-or-click party members into Front Row or Back Row
- [ ] Front Row effect: +30% damage, takes 60% of incoming damage
- [ ] Back Row effect: +20% to class special (crit for rogue, regen for cleric, spell dmg for mage), takes 40% of incoming damage
- [ ] Default formation: warriors front, others back (auto-assigned on recruit)
- [ ] Formation presets: save/load up to 3 custom formations
- [ ] Guild passive upgrades purchasable with gems (not gold): XP Boost, Loot Luck, Room Speed, Party Size Limit
- [ ] Guild rank system: ranks based on total boss kills (Novice, Apprentice, Journeyman, Expert, Master, Grandmaster)
- [ ] Guild rank displayed in header or Guild Hall panel
- [ ] Each rank unlocks a passive perk (e.g., Apprentice: +5% gold, Expert: +1 max potion)
- [ ] Formation visual: simple 2-row grid showing party member positions
- [ ] Combat log reflects formation effects (who took damage, front/back indicators)
- [ ] Save/load preserves formation state and guild progress
- [ ] All numbers via `formatNumber()`
- [ ] Zero emojis in code

## Implementation Approach

### Step 1: Add Guild Hall building to UI

The Guild Hall is already in the engine config (`baseCost: 100, growthRate: 1.20`) and unlocks via `guildHallUnlock` milestone at floor 30. Phase 3 intentionally hid it — now show it.

Remove the GuildHall filter from the building panel rendering. It should now appear alongside other unlocked buildings using the same `BuildingPanel` component pattern.

Display name: "Guild Hall" — "Manage formations and guild upgrades"

### Step 2: Add formation state to engine

Add to `engine.state` in embedded copy:
```
formation: {
  front: [],  // array of party member indices
  back: [],   // array of party member indices
},
guildRank: 0,
guildUpgrades: {
  xpBoost: 0,
  lootLuck: 0,
  roomSpeed: 0,
  partySizeLimit: 0,
},
formationPresets: [null, null, null],
```

When a party member is recruited, auto-assign to formation:
- Warriors -> front row by default
- Rogues, Clerics, Mages -> back row by default

### Step 3: Modify combat to use formation

In the embedded `_calculatePlayerStats()`, replace the flat party contribution with formation-aware logic:

For each party member, check if they're in `formation.front` or `formation.back`:

**Front row members:**
- Damage contribution: `baseDmg * classCfg.dmgMult * 0.5 * 1.3` (30% bonus)
- HP contribution: `baseHP * classCfg.hpMult * 0.5` (normal)
- They absorb 60% of incoming damage (split among front row)

**Back row members:**
- Damage contribution: `baseDmg * classCfg.dmgMult * 0.5` (normal)
- HP contribution: `baseHP * classCfg.hpMult * 0.5 * 0.8` (reduced — less tanky)
- Class special bonus: rogue +20% crit, cleric +20% regen, mage +20% damage
- They absorb 40% of incoming damage (split among back row)

**Damage distribution in combat:**
Modify `resolveCombat()` in embedded copy. Instead of single `playerHP` pool, track front/back HP separately. Enemy damage splits 60/40 between rows. When a row is wiped, remaining row takes all damage. This adds tactical depth — protect your squishies.

Keep it simple: don't track individual member HP, just front-row pool and back-row pool.

### Step 4: Build formation editor component

Create a `FormationEditor` component (inside Guild Hall panel or as a sub-panel):

Layout: two horizontal rows
```
[Front Row]  [ Warrior ] [ ??? ] [ ??? ]
[Back Row ]  [ Rogue   ] [ Cleric ] [ Mage ]
```

- Click a party member to select it, click a position to move it
- Or simpler: each member has a "Front/Back" toggle button
- Show damage/defense indicators for each row
- Show preview of stat changes when hovering a move

### Step 5: Formation presets

Below the formation editor, show 3 preset slots:
- "Save Preset 1/2/3" — stores current front/back arrays
- "Load Preset 1/2/3" — restores formation
- Each preset shows a mini preview (class initials in rows)

Presets stored in `state.formationPresets` array.

### Step 6: Guild passive upgrades

Create a `GuildUpgrades` component (inside Guild Hall panel):

Upgrades cost **gems** (not gold — gives gems a use beyond prestige):
1. **XP Boost** — +5% faster room clearing per level. Cost: 5/10/20/40 gems. Max 4.
2. **Loot Luck** — +10% loot drop chance per level. Cost: 3/8/15/30 gems. Max 4.
3. **Room Speed** — +5% dungeon speed per level. Cost: 5/12/25 gems. Max 3.
4. **Party Size Limit** — +1 max recruitable party member per level. Cost: 10/25/50 gems. Max 3. (Current engine has no party size limit — add one: base max 4, expandable to 7)

Each upgrade shows: name, current level, cost of next level, effect description, buy button (disabled if not enough gems).

Guild Hall level affects upgrade effectiveness: each Guild Hall level gives +5% bonus to all guild upgrade effects.

### Step 7: Guild rank system

Ranks based on `state.totalBossKills`:
- Novice: 0+ (default)
- Apprentice: 10 boss kills — Perk: +5% gold income
- Journeyman: 25 boss kills — Perk: +1 max potion of each type
- Expert: 50 boss kills — Perk: +10% crit chance
- Master: 100 boss kills — Perk: -10% room time
- Grandmaster: 200 boss kills — Perk: +25% Star Dust gain

Add rank check to `tick()` in embedded copy. Display current rank, progress to next rank, and active perks.

Create a `GuildRank` component showing:
- Current rank name with styled badge
- Progress bar: "{current}/{next threshold} boss kills"
- List of unlocked perks with checkmarks
- Locked perks shown as "???" with threshold hint

### Step 8: Apply guild perks to engine

In embedded engine copy, modify relevant calculations:
- `getGoldPerRoom()`: apply Apprentice gold perk and XP Boost guild upgrade
- `tick()` room time calc: apply Room Speed guild upgrade and Master perk
- `_calculatePlayerStats()`: apply Expert crit perk
- Potion max: apply Journeyman perk (+1 max each)
- `triggerPrestige()` Star Dust calc: apply Grandmaster perk
- Loot drop chance in `simulateRun()`: apply Loot Luck guild upgrade

### Step 9: Update save/load

Bump save version to 3 (or handle alongside Phase 5's v2 migration):
- Add `formation`, `guildRank`, `guildUpgrades`, `formationPresets` to save state
- Migration: if missing, initialize with defaults (empty formation auto-assigns, rank 0, no upgrades)

### Step 10: CSS additions

- Guild Hall panel: distinctive styling (gold/bronze theme as most prestigious building)
- Formation editor: grid layout, member cards with class colors, row labels
- Guild rank badge: styled by rank (Novice=grey, Apprentice=green, Journeyman=blue, Expert=purple, Master=gold, Grandmaster=cosmic)
- Guild upgrade cards: gem cost in teal/cyan (gem color), level pips
- Preset buttons: compact, numbered slots

## Key Files

- `index.html` — single-file game (all changes go here)
- `simulation/engine.js` — reference for: `_calculatePlayerStats()` (party member loop to modify), `resolveCombat()` (damage model to extend), `simulateRun()` (loot drop to modify), party state shape (`{ classType, level }`)
- `simulation/config.js` — reference for: `guildHall` building config (baseCost 100, growthRate 1.20), party classes (warrior/rogue/cleric/mage stats), `milestones.guildHallUnlock` (floor 30)

## Patterns to Follow

- React + htm tagged templates
- `formatNumber()` for all numbers
- `BuildingPanel` component reuse for Guild Hall building
- Engine state read directly in render
- Dark theme, card-based layout
- New mechanics in embedded engine copy only
- Toast system for rank-up events and formation-related milestones
- Zero emojis in code

## Context & Constraints

- Phase 5 must be completed first — depends on prestige system (Grandmaster perk boosts Star Dust)
- Formation is NEW combat logic — modify embedded `_calculatePlayerStats()` and `resolveCombat()`. Do NOT touch `simulation/engine.js`.
- The front/back row split uses HP pools per row, NOT per member. Keep it simple to avoid combat becoming too complex for an idle game.
- Gems finally get a purpose beyond boss kill rewards — guild upgrades spend them. This is intentional game design.
- Party Size Limit is new — current engine has no cap. Default to 4, expandable to 7 via guild upgrade. Modify `recruitPartyMember()` in embedded copy to check limit.
- Formation auto-assignment on recruit means new players don't need to interact with formations immediately — it just works by default. The editor is for optimization-minded players.
- Guild rank perks stack with all other bonuses (buildings, blessings, Star Dust, etc.)
- Prestige resets formation (party is lost) but NOT guild rank, guild upgrades, or formation presets. Those persist through prestige — add to keep-list in `triggerPrestige()`.

## Commit Guidance

feat: add Guild Hall with formation system and guild progression

- Guild Hall building with upgrade panel
- Party formation editor (front/back row with combat effects)
- 3 saveable formation presets
- Guild passive upgrades purchased with gems (XP, Loot, Speed, Party Size)
- Guild rank system with 6 ranks and passive perks
- Formation-aware combat (front row tanks, back row utility)