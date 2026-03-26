# Balance Tuning Log

## Tuning Session 1 — 2026-03-26

### Parameters Changed from Plan Defaults

| Parameter | Original | Tuned | Reason |
|-----------|----------|-------|--------|
| `economy.baseGoldPerRoom` | 5 | 8 | Early game income too low vs upgrade costs |
| `offline.efficiencyMultiplier` | 0.75 | 0.30 | 8h offline yielded more than 2h active play |
| `dungeon.baseRoomTime` | 3 | 2 | Faster early progression to hit milestones |

### Test Results (12/12 PASS)

| # | Assertion | Result | Value |
|---|-----------|--------|-------|
| 1 | First 5 min >= 5 milestones | PASS | 5 milestones |
| 2 | No dead zone > 15 min (1h) | PASS | no dead zones |
| 3 | No dead zone > 25 min (4h) | PASS | no dead zones |
| 4 | Income <= 2x cheapest cost | PASS | worst ratio 0.367 |
| 5 | Income >= 0.1x cheapest cost | PASS | worst ratio 0.220 |
| 6 | Prestige yields 2+ Star Dust | PASS | 18.52 SD from floor 78 |
| 7 | Post-prestige < 50% time | PASS | 11.3% of original |
| 8 | No resource > 1e15 pre-prestige | PASS | max 57.3B |
| 9 | All synergies in 6h | PASS | 5/5 discovered |
| 10 | Offline 8h <= 2h active | PASS | 6.71B vs 9.02B |
| 11 | Wipe rate floors 1-10 < 5% | PASS | 0.00% |
| 12 | Wipe rate floor 50 > 80% | PASS | 100.00% |

### Observations

- All 5 milestones trigger within 5 minutes (building unlocks via gold/floor thresholds)
- Player reaches floor 78 in 8 hours of optimal play
- Post-prestige acceleration is strong (11.3% of original time) thanks to Star Dust permanent bonuses
- Offline efficiency at 30% is conservative but prevents offline-dominant strategies
- No inflation spikes detected — exponential scaling holds across all tested ranges
- Synergy system works: all 5 synergies discoverable with optimal play in under 6 hours
