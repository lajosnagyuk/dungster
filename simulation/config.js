// Tunable parameters - single source of truth for all magic numbers
// Adjust these values during balance tuning (Phase 1)

module.exports = {
  buildings: {
    blacksmith:  { baseCost: 10,  growthRate: 1.12, linearFactor: 0.05 },
    temple:      { baseCost: 25,  growthRate: 1.15, linearFactor: 0.04 },
    tavern:      { baseCost: 50,  growthRate: 1.18, linearFactor: 0.06 },
    alchemist:   { baseCost: 30,  growthRate: 1.14, linearFactor: 0.05 },
    guildHall:   { baseCost: 100, growthRate: 1.20, linearFactor: 0.04 },
  },

  upgrades: {
    weapon: { baseCost: 15, growthRate: 1.10, linearFactor: 0.08 },
    armor:  { baseCost: 20, growthRate: 1.10, linearFactor: 0.08 },
  },

  combat: {
    basePlayerHP: 100,
    basePlayerDmg: 10,
    baseEnemyHP: 30,
    baseEnemyDmg: 5,
    enemyHPScale: 1.10,
    enemyDmgScale: 1.08,
    critChance: 0.05,
    critMultiplier: 1.5,
    roomsPerFloor: 7,
    bossHPMultiplier: 3.0,
    bossDmgMultiplier: 1.5,
  },

  economy: {
    baseGoldPerRoom: 8,
    goldDepthScale: 1.08,
    partySizeGoldBonus: 0.15,
    lootDropChance: 0.3,
    bossLootGuaranteed: true,
    gemPerBoss: 1,
    faithConversionRate: 0.1,
  },

  party: {
    classes: {
      warrior: { hpMult: 1.5, dmgMult: 0.8 },
      rogue:   { hpMult: 0.8, dmgMult: 1.0, critBonus: 0.10 },
      cleric:  { hpMult: 1.0, dmgMult: 0.6, regenPerSec: 2 },
      mage:    { hpMult: 0.7, dmgMult: 1.4 },
    },
    recruitBaseCost: 50,
    recruitGrowthRate: 1.5,
  },

  prestige: {
    unlockFloor: 50,
    starDustBase: 1.5,
    dailyDiminishing: 0.8,
  },

  dungeon: {
    checkpointInterval: 10,
    bossInterval: 5,
    baseRoomTime: 2,
  },

  offline: {
    maxHours: 8,
    efficiencyMultiplier: 0.30,
  },

  milestones: {
    blacksmithUnlock: { type: 'gold', threshold: 25 },
    templeUnlock:     { type: 'floor', threshold: 3 },
    tavernUnlock:     { type: 'floor', threshold: 8 },
    alchemistUnlock:  { type: 'floor', threshold: 15 },
    guildHallUnlock:  { type: 'floor', threshold: 30 },
  },
};
