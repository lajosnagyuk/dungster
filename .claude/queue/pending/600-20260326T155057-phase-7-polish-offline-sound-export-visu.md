---
id: 600-20260326T155057-phase-7-polish-offline-sound-export-visu
hash_id: 094594eb
title: "Phase 7: Polish - Offline, Sound, Export & Visual Polish"
priority: 600
type: feature
created: 2026-03-26T15:50:57Z
status: plan
target_branch: queue/phase-7-polish-offline-sound-export-visu
test_command: ""
estimated_scope: large
---

## Objective

Final polish phase that transforms the game from functional to delightful. Add offline progress with a welcome-back dialog, procedural sound effects using Web Audio API (no external files), save export/import for sharing and backup, visual animations and transitions throughout, and a settings panel for user preferences. After this phase, the game is feature-complete.

## Acceptance Criteria

- [ ] Offline progress calculated on page load: compare saved timestamp to current time
- [ ] Welcome-back dialog shows: time away, gold earned, floors gained, gems earned, other rewards
- [ ] "Collect" button applies offline rewards to state
- [ ] Offline progress capped at 8 hours, 30% efficiency (matching config)
- [ ] Sound effects via Web Audio API oscillators (no external audio files):
  - Click/tap: short blip on button press
  - Upgrade: ascending chime on successful upgrade
  - Boss kill: dramatic drum hit
  - Prestige: fanfare sequence
  - Loot drop: coin jingle
  - Milestone unlock: discovery tone
  - Wipe: low thud
- [ ] All sounds are procedurally generated (oscillators + envelopes)
- [ ] Save export: button generates base64 string, copies to clipboard
- [ ] Save import: text input + button, validates and loads save
- [ ] Import validation: check version, detect corruption, confirm before overwriting
- [ ] Settings panel with: Sound On/Off toggle, Master Volume slider, Game Speed (1x/2x/3x), Reset Save button
- [ ] Visual polish: smooth CSS transitions on number changes, button hover effects, panel open/close animations
- [ ] Gold counter has counting-up animation when gaining large amounts
- [ ] Upgrade buttons have brief flash on successful purchase
- [ ] Dungeon floor transitions have subtle slide effect
- [ ] Toast notifications have slide-in/fade-out animation (may already exist from Phase 4)
- [ ] Game speed affects tick rate (2x = 2 ticks per second, 3x = 3 ticks per second)
- [ ] Settings persist in localStorage (separate from save)
- [ ] Zero emojis in code

## Implementation Approach

### Step 1: Implement offline progress system

On page load, after loading save from localStorage:

1. Get saved timestamp from save data (`save.timestamp` — set by `saveGame()`)
2. Calculate seconds away: `(Date.now() - save.timestamp) / 1000`
3. If away > 60 seconds (ignore very short absences):
   - Cap at `config.offline.maxHours * 3600` (8h = 28800s)
   - Apply efficiency: `effectiveSeconds = awaySeconds * config.offline.efficiencyMultiplier` (0.30)
   - Run engine forward: `engine.tick(effectiveSeconds)` — this actually advances the game
   - Calculate rewards by comparing state before/after (gold, floors, gems, boss kills, milestones)
   - Show welcome-back dialog

Do NOT use `calculateOfflineProgress()` from engine — that's a dry-run for simulation testing. Instead, actually apply the progress by calling `tick()` directly, then diff the state.

### Step 2: Build welcome-back dialog

Create a `WelcomeBackDialog` component (modal overlay, shown before game loop starts):

Content:
- "Welcome Back!" title
- "You were away for {formatted duration}" (e.g., "3 hours 22 minutes")
- Rewards list:
  - Gold earned: +{amount}
  - Floors progressed: +{count} (floor X -> floor Y)
  - Gems earned: +{count} (if any)
  - Boss kills: +{count} (if any)
  - New milestones: list names (if any)
- "Your dungeon kept running at 30% speed while you were away"
- "Collect" button — dismisses dialog, starts game loop
- All numbers via `formatNumber()`

### Step 3: Build Web Audio API sound system

Create a `SoundEngine` class (no dependencies, pure Web Audio API):

```js
class SoundEngine {
  constructor() {
    this.ctx = null; // lazy init AudioContext on first user interaction
    this.enabled = true;
    this.volume = 0.3;
  }

  _ensureContext() {
    if (!this.ctx) this.ctx = new AudioContext();
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  play(soundName) {
    if (!this.enabled) return;
    this._ensureContext();
    const method = this['_' + soundName];
    if (method) method.call(this);
  }
}
```

Sound implementations using oscillators and gain envelopes:

**_click()**: Square wave 800Hz, 50ms, quick decay
**_upgrade()**: Three ascending sine tones (400, 600, 800Hz), 50ms each, staccato
**_bossKill()**: Low sine 100Hz + sawtooth 200Hz, 300ms, dramatic
**_prestige()**: Ascending arpeggio (C-E-G-C), sine waves, 150ms each, reverb-like decay
**_loot()**: Two quick triangle waves (1000, 1200Hz), 30ms each, "coin" sound
**_milestone()**: Sine 600Hz sliding up to 900Hz over 200ms
**_wipe()**: Low sine 80Hz, 400ms, slow decay

Each sound: create oscillator, connect to gain node (for volume + envelope), connect to destination. Set gain envelope (attack, decay). Auto-disconnect after completion.

### Step 4: Wire sounds to game events

Hook `soundEngine.play()` calls into existing UI interactions and game events:

- Button clicks: `onClick` handlers call `soundEngine.play('click')`
- Successful upgrade: after `upgradeBuilding()`/`upgradeEquipment()` returns true, play 'upgrade'
- Boss kill: in game loop event detection (from Phase 4 toast hooks), play 'bossKill'
- Prestige: in prestige confirmation handler, play 'prestige'
- Loot drop: in game loop loot detection, play 'loot'
- Milestone: in game loop milestone detection, play 'milestone'
- Wipe: in game loop wipe detection, play 'wipe'

Debounce rapid sounds: if same sound plays within 100ms, skip the duplicate.

### Step 5: Build save export/import

Create `ExportImport` component (in settings panel or separate):

**Export:**
1. Serialize current save: `JSON.stringify(saveData)`
2. Encode: `btoa(serialized)` — base64
3. Copy to clipboard via `navigator.clipboard.writeText()`
4. Show confirmation toast: "Save exported to clipboard"
5. Also show the string in a readonly textarea for manual copy

**Import:**
1. Textarea input for pasting base64 string
2. "Import" button
3. Validate: try `JSON.parse(atob(input))`
4. Check `version` field exists and is recognized
5. Show confirmation: "Import will overwrite your current save. Continue?"
6. On confirm: load save, refresh game state, save to localStorage
7. Show toast: "Save imported successfully"

Error handling: if base64 decode fails or JSON parse fails, show error toast "Invalid save data".

### Step 6: Build settings panel

Create a `SettingsPanel` component (accessible via gear icon in header or ControlBar):

Settings:
1. **Sound**: On/Off toggle — sets `soundEngine.enabled`
2. **Volume**: Range slider 0-100 — sets `soundEngine.volume` (map to 0.0-1.0)
3. **Game Speed**: Radio/select: 1x, 2x, 3x — affects tick accumulation rate
4. **Reset Save**: Button with confirmation dialog — clears localStorage, reinitializes engine
5. **Export Save**: Button — triggers export flow
6. **Import Save**: Textarea + button — triggers import flow
7. **Version Info**: "Dungster v1.0" text

Settings stored in separate localStorage key (`dungster-settings`), not in the game save. This means settings survive a save reset.

Game speed implementation: multiply the delta time accumulator. At 2x, accumulate `dt * 2` instead of `dt`, causing 2 ticks per second. Cap at 3x to avoid performance issues.

### Step 7: Add visual polish — CSS animations

Enhance existing UI with subtle animations and transitions:

**Number transitions:**
- Gold/gem/faith counters: CSS `transition: all 0.3s` on the number container
- On large gains, briefly scale up the number (CSS class `number-bump`, removes after 300ms)

**Button effects:**
- All buttons: `transition: background-color 0.15s, transform 0.1s`
- Hover: slight brighten + scale(1.02)
- Active/click: scale(0.98)
- Successful purchase: brief green flash (CSS class `purchase-flash`, 300ms)
- Disabled: reduced opacity, no hover effect

**Panel animations:**
- Building panels on unlock: `@keyframes slideIn` from left, 500ms
- Panels open/close (collapsible sections): `max-height` transition, 300ms
- Toast slide-in/fade-out: should already exist from Phase 4, verify and polish

**Dungeon progress:**
- Floor transition: number slides up when advancing (CSS transform + transition)
- Room progress bar: smooth width transition
- Boss indicator: pulsing red glow animation

**General:**
- All color changes: transition 0.2s
- Card hover: subtle shadow increase
- Modal overlay: fade-in 200ms

### Step 8: Add gold counting animation

When gold changes by a large amount (offline rewards, big loot), show a counting-up animation:
- Start from previous value, increment to new value over 1-2 seconds
- Use `requestAnimationFrame` with easing (ease-out for satisfying deceleration)
- Only trigger for changes > 10% of current gold (ignore small tick-by-tick changes)

Implementation: track `displayGold` separately from `engine.state.gold`. In the render loop, lerp `displayGold` toward actual gold. Display `formatNumber(displayGold)`.

### Step 9: Duration formatting utility

Add `formatDuration(seconds)` utility for the welcome-back dialog and other time displays:
- < 60s: "X seconds"
- < 3600s: "X minutes"
- < 86400s: "X hours Y minutes"
- >= 86400s: "X days Y hours"

### Step 10: Final integration pass

- Verify all features work together: offline + sound + settings + export
- Test edge cases: 0 seconds away (no dialog), max 8 hours away, corrupt save import
- Verify settings persistence across page reloads
- Test game speed 1x/2x/3x doesn't break game balance (speed only affects wall-clock, not in-game balance)
- Ensure AudioContext is created on user gesture (browser autoplay policy)

## Key Files

- `index.html` — single-file game (all changes go here)
- `simulation/engine.js` — reference for: `calculateOfflineProgress()` (offline formula — dry-run version, don't use directly but understand the formula), `tick()` (how to apply offline progress for real), save state shape
- `simulation/config.js` — reference for: `offline.maxHours` (8), `offline.efficiencyMultiplier` (0.30)

## Patterns to Follow

- React + htm tagged templates
- `formatNumber()` for all numbers
- Engine state read directly in render
- Dark theme, card-based layout
- Toast system from Phase 4 for notifications
- Modal dialog pattern from Phase 5 for welcome-back and confirmations
- Settings in separate localStorage key from game save
- Web Audio API: lazy init AudioContext on first user interaction (browser policy)
- Zero emojis in code

## Context & Constraints

- Phase 6 must be completed first — this is the final phase
- Do NOT use `calculateOfflineProgress()` directly for actual offline rewards — it's a dry-run that restores state. Instead, snapshot state, call `tick(effectiveSeconds)`, diff results, keep the new state.
- AudioContext MUST be created after a user gesture (click/tap) due to browser autoplay policy. The welcome-back "Collect" button is a perfect first gesture.
- Sound effects are procedural only — no external audio files, no base64 encoded audio. Pure oscillators and gain nodes.
- Game speed 2x/3x only affects wall-clock progression, not balance. The engine still processes 1-second ticks — we just run more ticks per real second.
- Export format is base64-encoded JSON. NOT encrypted — players can inspect/edit their saves. This is fine for a single-player game.
- Settings are NOT part of the game save — they're user preferences stored separately. This means export/import doesn't carry settings.
- The gold counting animation only applies to the display layer. Engine state changes instantly; the display lerps to catch up.
- Browser tab visibility: when tab is hidden, `requestAnimationFrame` stops. On return, the delta time will be large. Treat this like a mini-offline session if > 10 seconds.

## Commit Guidance

feat: add final polish with offline progress, sound, and export

- Offline progress with welcome-back dialog (capped 8h, 30% efficiency)
- Procedural sound effects via Web Audio API (7 sounds, no external files)
- Save export/import as base64 string
- Settings panel (sound, volume, game speed, reset)
- Visual polish: number animations, button effects, panel transitions
- Gold counting-up animation for large gains
- Duration formatting utility