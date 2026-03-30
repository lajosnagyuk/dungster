import htm from 'https://unpkg.com/htm@3.1.1/dist/htm.module.js';
const html = htm.bind(React.createElement);
const { useState, useEffect, useRef, useCallback } = React;

// Load item catalog
let ITEM_CATALOG = [];
let ITEMS_BY_RARITY = {};
const _itemResp = await fetch('./data/items.json');
ITEM_CATALOG = await _itemResp.json();
for (const item of ITEM_CATALOG) {
  if (!ITEMS_BY_RARITY[item.rarity]) ITEMS_BY_RARITY[item.rarity] = [];
  ITEMS_BY_RARITY[item.rarity].push(item);
}



// ============================================================
// ENGINE CODE (from simulation/engine.js - verbatim minus exports)
// ============================================================

class SeededRNG {
  constructor(seed) {
    this.seed = seed || 42;
  }

  next() {
    // mulberry32
    let t = (this.seed += 0x6D2B79F5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}

function formatNumber(n) {
  if (n === undefined || n === null || isNaN(n)) return '0';
  if (!isFinite(n)) return 'Inf';
  if (n < 0) return '-' + formatNumber(-n);
  if (n < 1000) return Math.floor(n).toString();
  const suffixes = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc'];
  const tier = Math.min(Math.floor(Math.log10(n) / 3), suffixes.length - 1);
  const scaled = n / Math.pow(10, tier * 3);
  const display = scaled >= 100 ? Math.floor(scaled).toString()
    : scaled >= 10 ? scaled.toFixed(1)
    : scaled.toFixed(2);
  return display + suffixes[tier];
}

function calcCost(baseCost, growthRate, linearFactor, level) {
  return baseCost * Math.pow(growthRate, level) * (1 + level * linearFactor);
}


// ============================================================
// GAME CONFIG CONSTANTS (must be defined before GameEngine)
// ============================================================


const CLASS_TIERS = {
  1: {
    warrior: { hpMult: 1.5, dmgMult: 0.8, name: 'Warrior' },
    rogue: { hpMult: 0.8, dmgMult: 1.0, critBonus: 0.10, name: 'Rogue' },
    cleric: { hpMult: 1.0, dmgMult: 0.6, regenPerSec: 2, name: 'Cleric' },
    mage: { hpMult: 0.7, dmgMult: 1.4, name: 'Mage' },
  },
  2: {
    warrior: { hpMult: 1.8, dmgMult: 0.9, name: 'Knight' },
    rogue: { hpMult: 0.8, dmgMult: 1.1, critBonus: 0.18, name: 'Assassin' },
    cleric: { hpMult: 1.1, dmgMult: 0.6, regenPerSec: 4, name: 'Priest' },
    mage: { hpMult: 0.75, dmgMult: 1.7, name: 'Sorcerer' },
  },
  3: {
    warrior: { hpMult: 2.2, dmgMult: 1.0, regenPerSec: 1, name: 'Champion' },
    rogue: { hpMult: 0.85, dmgMult: 1.2, critBonus: 0.25, name: 'Shadow' },
    cleric: { hpMult: 1.2, dmgMult: 0.8, regenPerSec: 6, partyRegen: 1, name: 'Bishop' },
    mage: { hpMult: 0.8, dmgMult: 2.0, aoeBonus: 0.15, name: 'Archmage' },
  },
};

const SPECIALIZATIONS = {
  warrior: {
    a: { name: 'Vanguard', desc: '+30% front row damage', effect: 'frontDmg' },
    b: { name: 'Guardian', desc: 'Absorbs 20% party damage', effect: 'guardian' },
  },
  rogue: {
    a: { name: 'Duelist', desc: '+50% crit multiplier', effect: 'critMult' },
    b: { name: 'Scout', desc: '+25% gold find', effect: 'goldFind' },
  },
  cleric: {
    a: { name: 'Healer', desc: '2x regen', effect: 'doubleRegen' },
    b: { name: 'Paladin', desc: '+50% HP, +30% dmg, -50% regen', effect: 'paladin' },
  },
  mage: {
    a: { name: 'Elementalist', desc: '+30% damage', effect: 'eleDmg' },
    b: { name: 'Enchanter', desc: '+15% all party damage', effect: 'partyDmg' },
  },
};

const BLESSING_TIERS = {
  attackBoost:  [{ cost: 10, effect: 1.25 }, { cost: 25, effect: 1.50 }, { cost: 60, effect: 1.80 }, { cost: 150, effect: 2.15 }, { cost: 400, effect: 2.50 }],
  defenseBoost: [{ cost: 10, effect: 1.25 }, { cost: 25, effect: 1.50 }, { cost: 60, effect: 1.80 }, { cost: 150, effect: 2.15 }, { cost: 400, effect: 2.50 }],
  goldBoost:    [{ cost: 15, effect: 1.50 }, { cost: 40, effect: 2.00 }, { cost: 100, effect: 2.60 }, { cost: 250, effect: 3.30 }, { cost: 600, effect: 4.00 }],
};
const BLESSING_TEMPLE_REQS = [0, 3, 5, 8, 12]; // temple level required for tiers 1-5

const DEVOTION_INFO = {
  holyFortitude: { name: 'Holy Fortitude', desc: '+15% HP', drain: 0.5 },
  divineHaste: { name: 'Divine Haste', desc: '-8% room clear time', drain: 0.3 },
  sacredWealth: { name: 'Sacred Wealth', desc: '+20% gem chance from bosses', drain: 0.8 },
};

const RELIC_INFO = {
  holySymbol: { name: 'Holy Symbol', desc: '+20% faith conversion per level', maxLevel: 3, costs: [8, 20, 50] },
  prayerBeads: { name: 'Prayer Beads', desc: '-15% devotion drain per level', maxLevel: 3, costs: [10, 25, 60] },
  divineCharm: { name: 'Divine Charm', desc: '+1 blessing tier cap per level', maxLevel: 2, costs: [15, 40] },
  sacredTome: { name: 'Sacred Tome', desc: '+10% blessing effects per level', maxLevel: 3, costs: [12, 30, 70] },
};

// ============================================================
// GUILD MISSIONS
// ============================================================

const GUILD_MISSIONS = [
  { id: 'clearRooms', name: 'Dungeon Sweep', desc: 'Clear {target} rooms', type: 'rooms', target: 50, reward: { gems: 2, faith: 20 }, goldCost: 500 },
  { id: 'bossKills', name: 'Boss Hunter', desc: 'Defeat {target} bosses', type: 'bossKills', target: 5, reward: { gems: 3, essence: 15 }, goldCost: 800 },
  { id: 'goldTithe', name: 'Gold Tithe', desc: 'Convert {target} gold to faith', type: 'goldConverted', target: 2000, reward: { gems: 2, faith: 50 }, goldCost: 300 },
  { id: 'reachFloor', name: 'Floor Expedition', desc: 'Reach floor {target}', type: 'floorReached', target: 20, reward: { gems: 4, essence: 25 }, goldCost: 1000 },
  { id: 'levelMember', name: 'Training Regimen', desc: 'Gain {target} party levels', type: 'partyLevels', target: 10, reward: { gems: 2, faith: 30 }, goldCost: 600 },
  { id: 'convertFaith', name: 'Pious Offering', desc: 'Accumulate {target} faith', type: 'faithGained', target: 100, reward: { gems: 3, essence: 20 }, goldCost: 700 },
  { id: 'findItems', name: 'Treasure Hunt', desc: 'Find {target} items', type: 'itemsFound', target: 5, reward: { gems: 2, faith: 25, essence: 10 }, goldCost: 500 },
  { id: 'grandQuest', name: 'Grand Quest', desc: 'Clear {target} rooms and defeat {bossTarget} bosses', type: 'grand', target: 100, bossTarget: 10, reward: { gems: 8, faith: 80, essence: 40 }, goldCost: 2000 },
];

// ============================================================
// FORGE RECIPES
// ============================================================

const FORGE_RECIPES = [
  { id: 'reroll', name: 'Reroll Item', desc: 'Get a random item of chosen rarity', essenceCost: 25, gemCost: 0 },
  { id: 'transmute', name: 'Transmute', desc: 'Convert 100 essence into 1 gem', essenceCost: 100, gemCost: 0 },
  { id: 'enhance', name: 'Enhance Item', desc: '50% chance to double a random item bonus', essenceCost: 50, gemCost: 1 },
];

// ============================================================
// BLESSING COMBOS
// ============================================================

const BLESSING_COMBOS = [
  { id: 'balancedPath', name: 'Balanced Path', desc: 'All blessings at T2+', check: (b) => b.attackBoost >= 2 && b.defenseBoost >= 2 && b.goldBoost >= 2, effect: { type: 'allStats', value: 0.10 }, effectDesc: '+10% all stats' },
  { id: 'warriorsCreed', name: "Warrior's Creed", desc: 'Attack T4+ and Defense T3+', check: (b) => b.attackBoost >= 4 && b.defenseBoost >= 3, effect: { type: 'dmg', value: 0.20 }, effectDesc: '+20% damage' },
  { id: 'misersPrayer', name: "Miser's Prayer", desc: 'Gold T4+ and any other T2+', check: (b) => b.goldBoost >= 4 && (b.attackBoost >= 2 || b.defenseBoost >= 2), effect: { type: 'gold', value: 0.25 }, effectDesc: '+25% gold' },
  { id: 'transcendence', name: 'Transcendence', desc: 'All blessings at T5', check: (b) => b.attackBoost >= 5 && b.defenseBoost >= 5 && b.goldBoost >= 5, effect: { type: 'allStats', value: 0.30 }, effectDesc: '+30% all stats' },
];


// Pre-computed lookup by rarity

class GameEngine {
  constructor(config) {
    this.config = config;
    this.rng = new SeededRNG(42);
    this.milestoneLog = [];
    this.synergyLog = [];
    this.elapsedSeconds = 0;
    this.lastRunResult = null;
    this._initState();
  }

  _initState() {
    this.state = {
      gold: 0,
      gems: 0,
      faith: 0,
      starDust: 0,
      totalStarDust: 0,
      prestigeCount: 0,
      prestigeTimestamps: [],

      buildings: {},
      upgrades: {
        weapon: { level: 0 },
        armor: { level: 0 },
      },

      party: [],
      partyRecruitCount: 0,

      dungeon: {
        currentFloor: 1,
        currentRoom: 0,
        maxFloor: 1,
        roomTimer: 0,
        isRunning: true,
        lastWipeFloor: 0,
        wipeCooldown: 0,
      },

      blessings: {
        attackBoost: 0,
        defenseBoost: 0,
        goldBoost: 0,
      },

      devotions: {
        holyFortitude: false,
        divineHaste: false,
        sacredWealth: false,
      },

      relics: {
        holySymbol: 0,
        prayerBeads: 0,
        divineCharm: 0,
        sacredTome: 0,
      },

      potions: {
        hp: 0,
        damage: 0,
        speed: 0,
        brewTimer: 0,
      },
      potionEffects: {
        dmgBoostTimer: 0,
        dmgBoostStacks: 0,
        speedBoostTimer: 0,
        speedBoostStacks: 0,
        wipeShieldCount: 0,
      },

      milestones: {},
      synergiesDiscovered: {},
      totalGoldEarned: 0,
      totalKills: 0,
      totalDeaths: 0,
      totalBossKills: 0,
      runStartFloor: 1,
      bestMaxFloor: 0,

      itemCollection: {},
      itemCollectionCount: 0,
      essenceFromDuplicates: 0,

      formation: { front: [], back: [] },
      guildMissions: { active: null, progress: {}, completed: 0, available: [] },
      activeBlessingCombos: [],
      guildRank: 0,
      guildUpgrades: {
        xpBoost: 0,
        lootLuck: 0,
        roomSpeed: 0,
        partySizeLimit: 0,
      },
      formationPresets: [null, null, null],

      permanentUpgrades: {
        startingGold: 0,
        startingSpeed: 0,
        buildingMemory: 0,
        partyLoyalty: 0,
        starDustMagnet: 0,
      },

      runTimings: [],
      currentRunStart: 0,
    };

    for (const name of Object.keys(this.config.buildings)) {
      this.state.buildings[name] = { level: 0, unlocked: false };
    }
    // blacksmith starts unlocked
    this.state.buildings.blacksmith.unlocked = true;
  }

  getState() {
    return JSON.parse(JSON.stringify(this.state));
  }

  loadState(saved) {
    this.state = JSON.parse(JSON.stringify(saved));
  }

  getCost(type, name) {
    if (type === 'building') {
      const cfg = this.config.buildings[name];
      if (!cfg) return Infinity;
      return calcCost(cfg.baseCost, cfg.growthRate, cfg.linearFactor, this.state.buildings[name].level);
    }
    if (type === 'upgrade') {
      const cfg = this.config.upgrades[name];
      if (!cfg) return Infinity;
      return calcCost(cfg.baseCost, cfg.growthRate, cfg.linearFactor, this.state.upgrades[name].level);
    }
    if (type === 'recruit') {
      const p = this.config.party;
      const tavernLevel = this.state.buildings.tavern ? this.state.buildings.tavern.level : 0;
      const discount = Math.max(0.5, 1 - tavernLevel * 0.03);
      return p.recruitBaseCost * Math.pow(p.recruitGrowthRate, this.state.partyRecruitCount) * discount;
    }
    return Infinity;
  }

  getGoldPerRoom(depth) {
    const eco = this.config.economy;
    const partySize = this.state.party.length;
    const goldBoost = this._getBlessingEffect('goldBoost');
    const starDustBonus = 1 + this.state.totalStarDust * 0.01;
    const guildRank = this.state.guildRank || 0;
    const rankGoldBonus = guildRank >= 1 ? 1.05 : 1.0; // Apprentice perk
    const moraleBonus = (this.state.synergiesDiscovered && this.state.synergiesDiscovered.partyMorale) ? 1.1 : 1.0;
    // scout specialization gold bonus
    let scoutBonus = 1.0;
    for (const m of this.state.party) {
      if (m.specialization === 'b' && m.classType === 'rogue') scoutBonus *= 1.25;
    }
    const comboFx = this._getBlessingComboEffects();
    const comboGold = 1 + (comboFx.gold || 0) + (comboFx.allStats || 0);
    return eco.baseGoldPerRoom
      * Math.pow(eco.goldDepthScale, depth)
      * (1 + partySize * eco.partySizeGoldBonus)
      * goldBoost
      * starDustBonus
      * rankGoldBonus
      * moraleBonus
      * scoutBonus
      * (1 + this._getCollectionBonuses().gold / 100)
      * comboGold;
  }

  _calculatePlayerStats() {
    const c = this.config.combat;
    let totalHP = c.basePlayerHP;
    let totalDmg = c.basePlayerDmg;
    let totalCritChance = c.critChance;
    let regenPerSec = 0;

    // equipment bonuses
    const weaponLevel = this.state.upgrades.weapon.level;
    const armorLevel = this.state.upgrades.armor.level;
    totalDmg *= (1 + weaponLevel * 0.15);
    totalHP *= (1 + armorLevel * 0.15);

    // building bonuses
    const bsLevel = this.state.buildings.blacksmith.level;
    totalDmg *= (1 + bsLevel * 0.05);

    const alchLevel = this.state.buildings.alchemist.level;
    totalHP *= (1 + alchLevel * 0.03);

    // blessings (tiered)
    totalDmg *= this._getBlessingEffect('attackBoost');
    totalHP *= this._getBlessingEffect('defenseBoost');

    // devotion: Holy Fortitude
    if (this.state.devotions && this.state.devotions.holyFortitude) {
      totalHP *= 1.15;
    }

    // star dust permanent bonus
    totalDmg *= (1 + this.state.totalStarDust * 0.02);
    totalHP *= (1 + this.state.totalStarDust * 0.02);

    // party members with formation awareness, leveling, tiers, specs
    let frontHP = 0;
    let backHP = 0;
    let partyDmgMult = 1;
    const formation = this.state.formation || { front: [], back: [] };
    for (let i = 0; i < this.state.party.length; i++) {
      const member = this.state.party[i];
      const tier = member.tier || 1;
      const tierData = (CLASS_TIERS[tier]) ? CLASS_TIERS[tier][member.classType] : null;
      const classCfg = tierData || this.config.party.classes[member.classType];
      if (!classCfg) continue;
      const memberLevel = member.level || 1;
      const levelBonus = 1 + (memberLevel - 1) * 0.08;
      const inFront = formation.front.includes(i);
      const inBack = formation.back.includes(i);
      const spec = member.specialization;
      const specInfo = spec ? SPECIALIZATIONS[member.classType] : null;
      const specEffect = specInfo ? specInfo[spec] : null;

      let memberDmgMult = levelBonus;
      let memberHPMult = levelBonus;

      // class-specific level scaling
      if (member.classType === 'warrior') memberHPMult *= (1 + (memberLevel - 1) * 0.02);
      if (member.classType === 'mage') memberDmgMult *= (1 + (memberLevel - 1) * 0.03);

      // Guild Hall formation power bonus
      const ghFormLevel = this.state.buildings.guildHall ? this.state.buildings.guildHall.level : 0;
      const ghFormBonus = 1 + ghFormLevel * 0.03;

      if (inFront) {
        let frontDmgBonus = 1.3 * ghFormBonus;
        if (specEffect && specEffect.effect === 'frontDmg') frontDmgBonus *= 1.3;
        totalDmg += c.basePlayerDmg * classCfg.dmgMult * 0.5 * frontDmgBonus * memberDmgMult;
        const hp = c.basePlayerHP * classCfg.hpMult * 0.5 * memberHPMult;
        totalHP += hp;
        frontHP += hp;
      } else if (inBack) {
        totalDmg += c.basePlayerDmg * classCfg.dmgMult * 0.5 * memberDmgMult;
        const hp = c.basePlayerHP * classCfg.hpMult * 0.5 * 0.8 * memberHPMult;
        totalHP += hp;
        backHP += hp;
        if (classCfg.critBonus) totalCritChance += classCfg.critBonus * 1.2 * ghFormBonus;
        let memberRegen = classCfg.regenPerSec || 0;
        if (specEffect && specEffect.effect === 'doubleRegen') memberRegen *= 2;
        if (specEffect && specEffect.effect === 'paladin') memberRegen *= 0.5;
        if (memberRegen) regenPerSec += memberRegen * 1.2 * ghFormBonus + (memberLevel - 1) * 0.3;
        if (member.classType === 'mage') totalDmg += c.basePlayerDmg * classCfg.dmgMult * 0.5 * 0.2 * memberDmgMult;
      } else {
        totalHP += c.basePlayerHP * classCfg.hpMult * 0.5 * memberHPMult;
        totalDmg += c.basePlayerDmg * classCfg.dmgMult * 0.5 * memberDmgMult;
      }
      if (!inBack && classCfg.critBonus) {
        totalCritChance += classCfg.critBonus;
        if (member.classType === 'rogue') totalCritChance += (memberLevel - 1) * 0.005;
      }
      if (!inBack && classCfg.regenPerSec) {
        let regen = classCfg.regenPerSec + (memberLevel - 1) * 0.3;
        if (specEffect && specEffect.effect === 'doubleRegen') regen *= 2;
        if (specEffect && specEffect.effect === 'paladin') regen *= 0.5;
        regenPerSec += regen;
      }

      // specialization passives
      if (specEffect) {
        if (specEffect.effect === 'paladin' && inBack) {
          totalHP += c.basePlayerHP * classCfg.hpMult * 0.5 * memberHPMult * 0.5;
          totalDmg += c.basePlayerDmg * classCfg.dmgMult * 0.5 * memberDmgMult * 0.3;
        }
        if (specEffect.effect === 'eleDmg') totalDmg += c.basePlayerDmg * classCfg.dmgMult * 0.5 * memberDmgMult * 0.3;
        if (specEffect.effect === 'partyDmg') partyDmgMult *= 1.15;
      }

      // tier aoeBonus (Archmage)
      if (classCfg.aoeBonus) partyDmgMult *= (1 + classCfg.aoeBonus);
      // tier partyRegen (Bishop)
      if (classCfg.partyRegen) regenPerSec += classCfg.partyRegen * this.state.party.length;
    }

    totalDmg *= partyDmgMult;

    // guild hall party stat boost
    const ghLevel = this.state.buildings.guildHall ? this.state.buildings.guildHall.level : 0;
    if (ghLevel > 0) {
      const ghBoost = 1 + ghLevel * 0.01;
      totalDmg *= ghBoost;
      totalHP *= ghBoost;
    }

    // tavern bonus
    const tavernLevel = this.state.buildings.tavern ? this.state.buildings.tavern.level : 0;
    if (tavernLevel > 0) {
      const tavernBonus = 1 + tavernLevel * 0.02;
      totalDmg *= tavernBonus;
      totalHP *= tavernBonus;
    }

    // guild rank perks
    const guildRank = this.state.guildRank || 0;
    if (guildRank >= 3) totalCritChance += 0.10;

    // collection bonuses
    const collB = this._getCollectionBonuses();
    totalHP *= (1 + collB.hp / 100);
    totalDmg *= (1 + collB.dmg / 100);
    totalCritChance += collB.crit;
    regenPerSec += collB.regen;

    // blessing combo effects
    const comboFx = this._getBlessingComboEffects();
    if (comboFx.allStats > 0) {
      totalDmg *= (1 + comboFx.allStats);
      totalHP *= (1 + comboFx.allStats);
    }
    if (comboFx.dmg > 0) totalDmg *= (1 + comboFx.dmg);
    if (comboFx.hp > 0) totalHP *= (1 + comboFx.hp);

    // potion effects
    if (this.state.potionEffects && this.state.potionEffects.dmgBoostTimer > 0) {
      const stacks = this.state.potionEffects.dmgBoostStacks || 1;
      totalDmg *= (1 + 0.5 * this._getPotionMultiplier(stacks));
    }

    return { totalHP, totalDmg, totalCritChance, regenPerSec, frontHP, backHP };
  }

  _getEnemyStats(floor, isBoss) {
    const c = this.config.combat;
    let hp = c.baseEnemyHP * Math.pow(c.enemyHPScale, floor - 1);
    let dmg = c.baseEnemyDmg * Math.pow(c.enemyDmgScale, floor - 1);
    if (isBoss) {
      hp *= c.bossHPMultiplier;
      dmg *= c.bossDmgMultiplier;
    }
    return { hp, dmg };
  }

  resolveCombat(floor, room) {
    const isBoss = (floor % this.config.dungeon.bossInterval === 0) && (room === this._getRoomsForFloor(floor) - 1);
    const player = this._calculatePlayerStats();
    const enemy = this._getEnemyStats(floor, isBoss);

    let playerHP = player.totalHP;
    let enemyHP = enemy.hp;

    const maxRounds = 200;
    for (let round = 0; round < maxRounds; round++) {
      // player attacks
      const roll = this.rng.next();
      const isCrit = roll < player.totalCritChance;
      const dmg = player.totalDmg * (isCrit ? this.config.combat.critMultiplier : 1);
      enemyHP -= dmg;

      if (enemyHP <= 0) {
        return { won: true, isBoss, playerHPRemaining: playerHP, playerHPMax: player.totalHP, rounds: round + 1 };
      }

      // enemy attacks
      playerHP -= enemy.dmg;

      // regen
      playerHP += player.regenPerSec;
      playerHP = Math.min(playerHP, player.totalHP);

      if (playerHP <= 0) {
        return { won: false, isBoss, playerHPRemaining: 0, playerHPMax: player.totalHP, rounds: round + 1 };
      }
    }

    // stalemate = loss
    return { won: false, isBoss, playerHPRemaining: playerHP, playerHPMax: player.totalHP, rounds: maxRounds };
  }

  _getRoomsForFloor(floor) {
    // deterministic room count per floor: 5-10 based on floor number
    return 5 + (floor * 37 % 6);
  }

  _resolveCurrentRoom() {
    const floor = this.state.dungeon.currentFloor;
    const room = this.state.dungeon.currentRoom;
    const result = { won: false, goldEarned: 0, lootDropped: false, lootGold: 0, isBoss: false, gemEarned: false, wiped: false, floor, room };

    const combat = this.resolveCombat(floor, room);
    result.isBoss = combat.isBoss;

    if (!combat.won) {
      // HP potion wipe shield
      if (this.state.potionEffects && this.state.potionEffects.wipeShieldCount > 0) {
        this.state.potionEffects.wipeShieldCount--;
        result.won = true;
        result.shieldUsed = true;
        this.state.dungeon.currentRoom++;
        if (this.state.dungeon.currentRoom >= this._getRoomsForFloor(floor)) {
          this.state.dungeon.currentFloor++;
          this.state.dungeon.currentRoom = 0;
          if (this.state.dungeon.currentFloor > this.state.dungeon.maxFloor) {
            this.state.dungeon.maxFloor = this.state.dungeon.currentFloor;
          }
        }
        return result;
      }
      this.state.dungeon.lastWipeFloor = floor;
      this.state.totalDeaths++;
      result.wiped = true;
      const checkpoint = Math.max(1, Math.floor((floor - 1) / this.config.dungeon.checkpointInterval) * this.config.dungeon.checkpointInterval);
      this.state.dungeon.currentFloor = checkpoint;
      this.state.dungeon.currentRoom = 0;
      this.state.dungeon.wipeCooldown = 3;
      return result;
    }

    result.won = true;
    this.state.totalKills++;

    // gold reward
    const goldReward = this.getGoldPerRoom(floor);
    this.state.gold += goldReward;
    this.state.totalGoldEarned += goldReward;
    result.goldEarned = goldReward;

    // boss rewards
    if (combat.isBoss) {
      this.state.gems += this.config.economy.gemPerBoss;
      this.state.totalBossKills++;
      result.gemEarned = true;

      // Sacred Wealth devotion: 20% chance for bonus gem from bosses
      if (this.state.devotions && this.state.devotions.sacredWealth) {
        if (this.rng.next() < 0.20) {
          this.state.gems += 1;
          result.bonusGem = true;
        }
      }
    }

    // loot
    if (combat.isBoss && this.config.economy.bossLootGuaranteed) {
      // boss loot handled by gold reward scaling
    } else if (this.rng.next() < this.config.economy.lootDropChance + (this.state.guildUpgrades ? this.state.guildUpgrades.lootLuck * 0.1 : 0)) {
      const bonusGold = goldReward * 0.5;
      this.state.gold += bonusGold;
      this.state.totalGoldEarned += bonusGold;
      result.lootDropped = true;
      result.lootGold = bonusGold;
    }

    // track mission progress
    if (this.state.guildMissions && this.state.guildMissions.active) {
      const mp = this.state.guildMissions.progress;
      mp.rooms = (mp.rooms || 0) + 1;
      if (combat.isBoss) mp.bossKills = (mp.bossKills || 0) + 1;
    }

    // award party XP
    result.levelUps = this._awardPartyXP(floor);

    // roll for item drop
    result.itemDrop = this._rollItemDrop(floor, combat.isBoss);

    // track item found for mission
    if (result.itemDrop && this.state.guildMissions && this.state.guildMissions.active) {
      this.state.guildMissions.progress.itemsFound = (this.state.guildMissions.progress.itemsFound || 0) + 1;
    }

    // advance room
    this.state.dungeon.currentRoom++;
    if (this.state.dungeon.currentRoom >= this._getRoomsForFloor(floor)) {
      this.state.dungeon.currentFloor++;
      this.state.dungeon.currentRoom = 0;
      if (this.state.dungeon.currentFloor > this.state.dungeon.maxFloor) {
        this.state.dungeon.maxFloor = this.state.dungeon.currentFloor;
      }
    }

    return result;
  }

  // simulateRun is kept for offline progress calculation only
  simulateRun() {
    const results = { floorsCleared: 0, goldEarned: 0, gemsEarned: 0, wiped: false, maxFloorReached: 0, lootDropped: false, lootGold: 0 };
    let floor = this.state.dungeon.currentFloor;
    const roomsInFloor = this._getRoomsForFloor(floor);
    let room = this.state.dungeon.currentRoom;

    while (true) {
      const combat = this.resolveCombat(floor, room);

      if (!combat.won) {
        // HP potion wipe shield
        if (this.state.potionEffects && this.state.potionEffects.wipeShieldCount > 0) {
          this.state.potionEffects.wipeShieldCount--;
          results.shieldUsed = true;
          // survive the wipe, skip to next room
          room++;
          if (room >= this._getRoomsForFloor(floor)) {
            results.floorsCleared++;
            floor++;
            room = 0;
            if (floor > this.state.dungeon.maxFloor) {
              this.state.dungeon.maxFloor = floor;
            }
          }
          this.state.dungeon.currentFloor = floor;
          this.state.dungeon.currentRoom = room;
          continue;
        }
        this.state.dungeon.lastWipeFloor = floor;
        this.state.totalDeaths++;
        results.wiped = true;
        results.maxFloorReached = floor;
        // on wipe, return to last checkpoint
        const checkpoint = Math.max(1, Math.floor((floor - 1) / this.config.dungeon.checkpointInterval) * this.config.dungeon.checkpointInterval);
        this.state.dungeon.currentFloor = checkpoint;
        this.state.dungeon.currentRoom = 0;
        break;
      }

      this.state.totalKills++;

      // gold reward
      const goldReward = this.getGoldPerRoom(floor);
      this.state.gold += goldReward;
      this.state.totalGoldEarned += goldReward;
      results.goldEarned += goldReward;

      // boss rewards
      if (combat.isBoss) {
        this.state.gems += this.config.economy.gemPerBoss;
        results.gemsEarned += this.config.economy.gemPerBoss;
        this.state.totalBossKills++;
      }

      // loot
      if (combat.isBoss && this.config.economy.bossLootGuaranteed) {
        // boss loot is handled by gold reward scaling
      } else if (this.rng.next() < this.config.economy.lootDropChance + (this.state.guildUpgrades ? this.state.guildUpgrades.lootLuck * 0.1 : 0)) {
        const bonusGold = goldReward * 0.5;
        this.state.gold += bonusGold;
        this.state.totalGoldEarned += bonusGold;
        results.goldEarned += bonusGold;
        results.lootDropped = true;
        results.lootGold += bonusGold;
      }

      room++;
      if (room >= this._getRoomsForFloor(floor)) {
        results.floorsCleared++;
        floor++;
        room = 0;
        if (floor > this.state.dungeon.maxFloor) {
          this.state.dungeon.maxFloor = floor;
        }
      }
    }

    return results;
  }

  upgradeBuilding(name) {
    if (!this.state.buildings[name] || !this.state.buildings[name].unlocked) return false;
    const cost = this.getCost('building', name);
    if (this.state.gold < cost) return false;
    this.state.gold -= cost;
    this.state.buildings[name].level++;
    return true;
  }

  upgradeEquipment(slot) {
    if (!this.state.upgrades[slot]) return false;
    const cost = this.getCost('upgrade', slot);
    if (this.state.gold < cost) return false;
    this.state.gold -= cost;
    this.state.upgrades[slot].level++;
    return true;
  }

  getMaxPartySize() {
    return 4 + (this.state.guildUpgrades ? this.state.guildUpgrades.partySizeLimit : 0);
  }

  recruitPartyMember(classType) {
    if (!this.config.party.classes[classType]) return false;
    if (this.state.party.length >= this.getMaxPartySize()) return false;
    const cost = this.getCost('recruit', classType);
    if (this.state.gold < cost) return false;
    this.state.gold -= cost;
    const idx = this.state.party.length;
    this.state.party.push({ classType, level: 1, xp: 0, tier: 1, specialization: null });
    this.state.partyRecruitCount++;
    // auto-assign to formation
    if (this.state.formation) {
      if (classType === 'warrior') {
        this.state.formation.front.push(idx);
      } else {
        this.state.formation.back.push(idx);
      }
    }
    return true;
  }

  convertToFaith(goldAmount) {
    if (this.state.gold < goldAmount) return false;
    if (!this.state.buildings.temple.unlocked) return false;
    const holySymbolBonus = 1 + (this.state.relics && this.state.relics.holySymbol ? this.state.relics.holySymbol * 0.2 : 0);
    const faithGained = goldAmount * this.config.economy.faithConversionRate
      * (1 + this.state.buildings.temple.level * 0.1)
      * holySymbolBonus;
    this.state.gold -= goldAmount;
    this.state.faith += faithGained;
    // track mission progress
    if (this.state.guildMissions && this.state.guildMissions.active) {
      this.state.guildMissions.progress.goldConverted = (this.state.guildMissions.progress.goldConverted || 0) + goldAmount;
      this.state.guildMissions.progress.faithGained = (this.state.guildMissions.progress.faithGained || 0) + faithGained;
    }
    return true;
  }

  activateBlessing(type) {
    const tiers = BLESSING_TIERS[type] || null;
    if (!tiers) return false;
    const currentTier = this.state.blessings[type] || 0;
    const divineCharm = this.state.relics && this.state.relics.divineCharm ? this.state.relics.divineCharm : 0;
    const maxTier = tiers.length + divineCharm;
    if (currentTier >= maxTier) return false;
    const tierIndex = Math.min(currentTier, tiers.length - 1);
    const tierInfo = tiers[tierIndex];
    if (this.state.faith < tierInfo.cost) return false;
    // check temple level requirement
    const templeLevel = this.state.buildings.temple ? this.state.buildings.temple.level : 0;
    const reqTemple = typeof BLESSING_TEMPLE_REQS !== 'undefined' ? (BLESSING_TEMPLE_REQS[currentTier] || 0) : 0;
    if (templeLevel < reqTemple) return false;
    this.state.faith -= tierInfo.cost;
    this.state.blessings[type] = currentTier + 1;
    return true;
  }

  toggleDevotion(type) {
    if (!this.state.devotions) return false;
    const guildHallLevel = this.state.buildings.guildHall ? this.state.buildings.guildHall.level : 0;
    if (guildHallLevel < 3 && !this.state.devotions[type]) return false;
    this.state.devotions[type] = !this.state.devotions[type];
    return true;
  }

  purchaseRelic(type) {
    if (!this.state.relics) return false;
    const info = RELIC_INFO[type] || null;
    if (!info) return false;
    const level = this.state.relics[type] || 0;
    if (level >= info.maxLevel) return false;
    const cost = info.costs[level];
    if (this.state.gems < cost) return false;
    const templeLevel = this.state.buildings.temple ? this.state.buildings.temple.level : 0;
    if (templeLevel < 5) return false;
    this.state.gems -= cost;
    this.state.relics[type]++;
    return true;
  }

  _getBlessingEffect(type) {
    const tier = this.state.blessings[type] || 0;
    if (tier <= 0) return 1.0;
    const tiers = BLESSING_TIERS[type] || null;
    if (!tiers) return 1.0;
    const clampedIndex = Math.min(tier - 1, tiers.length - 1);
    let effect = tiers[clampedIndex].effect;
    // Sacred Tome relic: +10% blessing effects per level
    if (this.state.relics && this.state.relics.sacredTome > 0) {
      effect = 1 + (effect - 1) * (1 + this.state.relics.sacredTome * 0.1);
    }
    return effect;
  }

  usePotion(type) {
    if (!this.state.potions[type] || this.state.potions[type] <= 0) return false;
    this.state.potions[type]--;
    if (type === 'hp') {
      this.state.potionEffects.wipeShieldCount++;
    } else if (type === 'damage') {
      const extension = this._getPotionTimerExtension(this.state.potionEffects.dmgBoostStacks);
      this.state.potionEffects.dmgBoostTimer += extension;
      this.state.potionEffects.dmgBoostStacks++;
    } else if (type === 'speed') {
      const extension = this._getPotionTimerExtension(this.state.potionEffects.speedBoostStacks);
      this.state.potionEffects.speedBoostTimer += extension;
      this.state.potionEffects.speedBoostStacks++;
    }
    return true;
  }

  _getPotionMultiplier(stacks) {
    let total = 0;
    for (let i = 1; i <= stacks; i++) total += 1 / Math.pow(i, 0.7);
    return total;
  }

  _getPotionTimerExtension(currentStacks) {
    return Math.max(2, Math.floor(30 / Math.pow(currentStacks + 1, 0.6)));
  }

  getMaxPotions() {
    const alchLevel = this.state.buildings.alchemist ? this.state.buildings.alchemist.level : 0;
    let max = 10;
    max += Math.floor(alchLevel / 3);
    if ((this.state.guildRank || 0) >= 2) max += 2;
    return max;
  }

  useAllPotions(type) {
    const count = this.state.potions[type] || 0;
    if (count <= 0) return 0;
    for (let i = 0; i < count; i++) this.usePotion(type);
    return count;
  }

  getPrestigePreview() {
    if (this.state.dungeon.maxFloor < this.config.prestige.unlockFloor) return null;
    const maxFloor = this.state.dungeon.maxFloor;
    const baseSD = Math.pow(Math.floor(maxFloor / 10), this.config.prestige.starDustBase);
    const magnetBonus = 1 + (this.state.permanentUpgrades.starDustMagnet || 0) * 0.1;
    const grandmasterBonus = (this.state.guildRank || 0) >= 5 ? 1.25 : 1.0;
    const now = this.elapsedSeconds;
    const recentPrestiges = this.state.prestigeTimestamps.filter(t => now - t < 86400);
    const efficiency = Math.pow(this.config.prestige.dailyDiminishing, recentPrestiges.length);
    const gain = baseSD * efficiency * magnetBonus * grandmasterBonus;
    return { gain, efficiency, recentCount: recentPrestiges.length, baseSD };
  }

  triggerPrestige() {
    if (this.state.dungeon.maxFloor < this.config.prestige.unlockFloor) return false;
    const maxFloor = this.state.dungeon.maxFloor;
    const starDust = Math.pow(Math.floor(maxFloor / 10), this.config.prestige.starDustBase);

    // apply daily diminishing, magnet bonus, and grandmaster perk
    const magnetBonus = 1 + (this.state.permanentUpgrades.starDustMagnet || 0) * 0.1;
    const grandmasterBonus = (this.state.guildRank || 0) >= 5 ? 1.25 : 1.0;
    const now = this.elapsedSeconds;
    const recentPrestiges = this.state.prestigeTimestamps.filter(t => now - t < 86400);
    const diminished = starDust * Math.pow(this.config.prestige.dailyDiminishing, recentPrestiges.length) * magnetBonus * grandmasterBonus;

    this.state.starDust += diminished;
    this.state.totalStarDust += diminished;
    this.state.prestigeCount++;
    this.state.prestigeTimestamps.push(now);

    // track best floor
    if (maxFloor > (this.state.bestMaxFloor || 0)) {
      this.state.bestMaxFloor = maxFloor;
    }

    // save pre-prestige state for permanent upgrades
    const preBuildingLevels = {};
    for (const name of Object.keys(this.state.buildings)) {
      preBuildingLevels[name] = this.state.buildings[name].level;
    }
    const preParty = this.state.party.slice();

    // preserve persistent fields
    const keepStarDust = this.state.starDust;
    const keepTotalStarDust = this.state.totalStarDust;
    const keepPrestigeCount = this.state.prestigeCount;
    const keepTimestamps = this.state.prestigeTimestamps;
    const keepPermanentUpgrades = JSON.parse(JSON.stringify(this.state.permanentUpgrades));
    const keepBestMaxFloor = this.state.bestMaxFloor;
    const keepRunTimings = this.state.runTimings.slice();
    const keepGuildRank = this.state.guildRank;
    const keepGuildUpgrades = JSON.parse(JSON.stringify(this.state.guildUpgrades));
    const keepFormationPresets = JSON.parse(JSON.stringify(this.state.formationPresets));
    const keepTotalBossKills = this.state.totalBossKills;
    const keepRelics = this.state.relics ? JSON.parse(JSON.stringify(this.state.relics)) : { holySymbol: 0, prayerBeads: 0, divineCharm: 0, sacredTome: 0 };
    const keepItemCollection = this.state.itemCollection ? JSON.parse(JSON.stringify(this.state.itemCollection)) : {};
    const keepItemCollectionCount = this.state.itemCollectionCount || 0;
    const keepEssence = this.state.essenceFromDuplicates || 0;
    const keepGuildMissions = this.state.guildMissions ? JSON.parse(JSON.stringify(this.state.guildMissions)) : { active: null, progress: {}, completed: 0, available: [] };

    this._initState();
    this.state.starDust = keepStarDust;
    this.state.totalStarDust = keepTotalStarDust;
    this.state.prestigeCount = keepPrestigeCount;
    this.state.prestigeTimestamps = keepTimestamps;
    this.state.permanentUpgrades = keepPermanentUpgrades;
    this.state.bestMaxFloor = keepBestMaxFloor;
    this.state.runTimings = keepRunTimings;
    this.state.currentRunStart = this.elapsedSeconds;
    this.state.guildRank = keepGuildRank;
    this.state.guildUpgrades = keepGuildUpgrades;
    this.state.formationPresets = keepFormationPresets;
    this.state.totalBossKills = keepTotalBossKills;
    this.state.relics = keepRelics;
    this.state.itemCollection = keepItemCollection;
    this.state.itemCollectionCount = keepItemCollectionCount;
    this.state.essenceFromDuplicates = keepEssence;
    this.state.guildMissions = keepGuildMissions;
    this.state.activeBlessingCombos = []; // combos reset with blessings

    // apply permanent upgrades
    const pu = this.state.permanentUpgrades;
    if (pu.startingGold > 0) {
      this.state.gold = 100 * Math.pow(2, pu.startingGold);
    }
    if (pu.buildingMemory > 0) {
      for (const name of Object.keys(this.state.buildings)) {
        const retained = Math.min(pu.buildingMemory, preBuildingLevels[name] || 0);
        this.state.buildings[name].level = retained;
      }
    }
    if (pu.partyLoyalty > 0 && preParty.length > 0) {
      const kept = preParty.slice(0, pu.partyLoyalty);
      this.state.party = kept;
      this.state.partyRecruitCount = kept.length;
    }

    return { starDustGained: diminished };
  }

  purchasePermanentUpgrade(type) {
    const costs = { startingGold: 5, startingSpeed: 8, buildingMemory: 15, partyLoyalty: 20, starDustMagnet: 10 };
    const maxLevels = { startingGold: 5, startingSpeed: 5, buildingMemory: 3, partyLoyalty: 2, starDustMagnet: 5 };
    const cost = costs[type];
    if (!cost) return false;
    if (this.state.starDust < cost) return false;
    if ((this.state.permanentUpgrades[type] || 0) >= maxLevels[type]) return false;
    this.state.starDust -= cost;
    this.state.permanentUpgrades[type]++;
    return true;
  }

  purchaseGuildUpgrade(type) {
    const costs = { xpBoost: [5, 10, 20, 40], lootLuck: [3, 8, 15, 30], roomSpeed: [5, 12, 25], partySizeLimit: [10, 25, 50] };
    const levels = costs[type];
    if (!levels) return false;
    const currentLevel = this.state.guildUpgrades[type] || 0;
    if (currentLevel >= levels.length) return false;
    const ghLevel = this.state.buildings.guildHall ? this.state.buildings.guildHall.level : 0;
    const discount = 1 - Math.min(ghLevel * 0.02, 0.4);
    const cost = Math.ceil(levels[currentLevel] * discount);
    if (this.state.gems < cost) return false;
    this.state.gems -= cost;
    this.state.guildUpgrades[type]++;
    return true;
  }

  _xpForLevel(level) {
    return Math.floor(50 * Math.pow(1.3, level - 1));
  }

  _awardPartyXP(floor) {
    const baseXP = 10 + floor * 2;
    const tavernLevel = this.state.buildings.tavern ? this.state.buildings.tavern.level : 0;
    let xpRate = 1 + tavernLevel * 0.05;
    if (this.state.synergiesDiscovered && this.state.synergiesDiscovered.partyMorale) xpRate *= 1.25;
    xpRate *= (1 + (this.state.guildUpgrades.xpBoost || 0) * 0.05);
    const levelUps = [];
    for (const member of this.state.party) {
      if (!member.xp && member.xp !== 0) member.xp = 0;
      member.xp += baseXP * xpRate;
      let needed = this._xpForLevel(member.level);
      while (member.xp >= needed) {
        member.xp -= needed;
        member.level++;
        levelUps.push(member);
        if (this.state.guildMissions && this.state.guildMissions.active) {
          this.state.guildMissions.progress.partyLevels = (this.state.guildMissions.progress.partyLevels || 0) + 1;
        }
        needed = this._xpForLevel(member.level);
      }
    }
    return levelUps;
  }

  dismissPartyMember(index) {
    if (index < 0 || index >= this.state.party.length) return false;
    this.state.party.splice(index, 1);
    // re-index formation
    if (this.state.formation) {
      const reindex = (arr) => arr.filter(i => i !== index).map(i => i > index ? i - 1 : i);
      this.state.formation.front = reindex(this.state.formation.front);
      this.state.formation.back = reindex(this.state.formation.back);
    }
    return true;
  }

  promoteMember(index) {
    const member = this.state.party[index];
    if (!member) return false;
    const tavernLevel = this.state.buildings.tavern ? this.state.buildings.tavern.level : 0;
    const maxTier = tavernLevel >= 10 ? 3 : tavernLevel >= 5 ? 2 : 1;
    if (member.tier >= maxTier) return false;
    member.tier++;
    return true;
  }

  specializeMember(index, choice) {
    const member = this.state.party[index];
    if (!member || member.level < 10 || member.specialization) return false;
    if (choice !== 'a' && choice !== 'b') return false;
    member.specialization = choice;
    return true;
  }

  getGuildRank() {
    const ranks = [
      { name: 'Novice', threshold: 0 },
      { name: 'Apprentice', threshold: 10 },
      { name: 'Journeyman', threshold: 25 },
      { name: 'Expert', threshold: 50 },
      { name: 'Master', threshold: 100 },
      { name: 'Grandmaster', threshold: 200 },
    ];
    const ghLevel = this.state.buildings.guildHall ? this.state.buildings.guildHall.level : 0;
    const effectiveBossKills = Math.floor(this.state.totalBossKills * (1 + ghLevel * 0.05));
    let rank = 0;
    for (let i = ranks.length - 1; i >= 0; i--) {
      if (effectiveBossKills >= ranks[i].threshold) {
        rank = i;
        break;
      }
    }
    this.state.guildRank = rank;
    return { rank, info: ranks[rank], next: rank < ranks.length - 1 ? ranks[rank + 1] : null, ranks, effectiveBossKills };
  }

  setFormation(front, back) {
    this.state.formation = { front: front.slice(), back: back.slice() };
  }

  saveFormationPreset(slot) {
    if (slot < 0 || slot > 2) return;
    this.state.formationPresets[slot] = JSON.parse(JSON.stringify(this.state.formation));
  }

  loadFormationPreset(slot) {
    if (slot < 0 || slot > 2 || !this.state.formationPresets[slot]) return false;
    this.state.formation = JSON.parse(JSON.stringify(this.state.formationPresets[slot]));
    return true;
  }

  _checkMilestones() {
    const ms = this.config.milestones;
    const triggered = [];

    for (const [key, condition] of Object.entries(ms)) {
      if (this.state.milestones[key]) continue;

      let met = false;
      if (condition.type === 'gold') met = this.state.totalGoldEarned >= condition.threshold;
      if (condition.type === 'floor') met = this.state.dungeon.maxFloor >= condition.threshold;

      if (met) {
        this.state.milestones[key] = true;
        triggered.push(key);

        // unlock building if milestone is a building unlock
        const buildingName = key.replace('Unlock', '');
        if (this.state.buildings[buildingName]) {
          this.state.buildings[buildingName].unlocked = true;
        }
      }
    }

    return triggered;
  }

  _checkSynergies() {
    const discovered = [];
    const s = this.state;

    // Synergy: Blacksmith + Weapon upgrades
    if (s.buildings.blacksmith.level >= 3 && s.upgrades.weapon.level >= 3 && !s.synergiesDiscovered.forgedArms) {
      s.synergiesDiscovered.forgedArms = true;
      discovered.push('forgedArms');
    }

    // Synergy: Temple + Cleric party member
    if (s.buildings.temple.level >= 3 && s.party.some(p => p.classType === 'cleric') && !s.synergiesDiscovered.divineHealing) {
      s.synergiesDiscovered.divineHealing = true;
      discovered.push('divineHealing');
    }

    // Synergy: Tavern + 3+ party members
    if (s.buildings.tavern.level >= 2 && s.party.length >= 3 && !s.synergiesDiscovered.partyMorale) {
      s.synergiesDiscovered.partyMorale = true;
      discovered.push('partyMorale');
    }

    // Synergy: Alchemist + Mage
    if (s.buildings.alchemist.level >= 3 && s.party.some(p => p.classType === 'mage') && !s.synergiesDiscovered.arcaneInfusion) {
      s.synergiesDiscovered.arcaneInfusion = true;
      discovered.push('arcaneInfusion');
    }

    // Synergy: All buildings level 5+
    const allBuildings = Object.values(s.buildings).filter(b => b.unlocked);
    if (allBuildings.length >= 5 && allBuildings.every(b => b.level >= 5) && !s.synergiesDiscovered.prosperousVillage) {
      s.synergiesDiscovered.prosperousVillage = true;
      discovered.push('prosperousVillage');
    }

    // Synergy: Temple Mastery
    if (s.buildings.temple.level >= 10
      && (s.blessings.attackBoost || 0) >= 3
      && (s.blessings.defenseBoost || 0) >= 3
      && (s.blessings.goldBoost || 0) >= 3
      && !s.synergiesDiscovered.templeMastery) {
      s.synergiesDiscovered.templeMastery = true;
      discovered.push('templeMastery');
    }

    return discovered;
  }

  _getCollectionBonuses() {
    if (this._collBonusCache && this._collBonusCacheCount === this.state.itemCollectionCount) {
      return this._collBonusCache;
    }
    const b = { hp: 0, dmg: 0, crit: 0, gold: 0, magicFind: 0, regen: 0, xp: 0, roomSpeed: 0 };
    for (const idStr of Object.keys(this.state.itemCollection)) {
      const item = typeof ITEM_CATALOG !== 'undefined' ? ITEM_CATALOG[parseInt(idStr)] : null;
      if (item) {
        const enhanced = this.state.itemCollection[idStr] && this.state.itemCollection[idStr].enhanced;
        b[item.bonus.type] += item.bonus.value * (enhanced ? 2 : 1);
      }
    }
    // Milestone bonuses
    const count = this.state.itemCollectionCount;
    let allBonus = 0;
    let mfBonus = 0;
    if (count >= 1000) { allBonus += 25; mfBonus += 25; }
    else if (count >= 750) { allBonus += 15; mfBonus += 10; }
    else if (count >= 500) { allBonus += 10; mfBonus += 5; }
    else if (count >= 250) { allBonus += 5; }
    else if (count >= 100) { allBonus += 2; }
    else if (count >= 50) { allBonus += 1; }
    if (allBonus > 0) {
      b.hp += allBonus; b.dmg += allBonus; b.crit += allBonus * 0.01;
      b.gold += allBonus; b.regen += allBonus * 0.1;
    }
    b.magicFind += mfBonus;
    this._collBonusCache = b;
    this._collBonusCacheCount = this.state.itemCollectionCount;
    return b;
  }

  getMagicFind() {
    let raw = 0;
    raw += (this.state.guildUpgrades ? this.state.guildUpgrades.lootLuck * 5 : 0);
    raw += (this.state.buildings.alchemist ? this.state.buildings.alchemist.level * 0.5 : 0);
    raw += this._getCollectionBonuses().magicFind;
    for (const m of this.state.party) {
      if (m.classType === 'rogue' && m.specialization === 'b') raw += 15;
    }
    if (this.state.synergiesDiscovered && this.state.synergiesDiscovered.prosperousVillage) raw += 10;
    const softCap = 100;
    const effective = raw / (1 + raw / softCap);
    return { raw, effective };
  }

  _rollItemDrop(floor, isBoss) {
    if (!ITEMS_BY_RARITY) return null;
    const mf = this.getMagicFind().effective;
    let dropChance = isBoss ? 0.25 : 0.03;
    dropChance *= (1 + mf / 100);
    if (this.rng.next() >= dropChance) return null;
    // Base weights (these determine relative rarity)
    const baseWeights = { common: 1000, uncommon: 200, rare: 40, epic: 8, legendary: 1, mythic: 0.1 };
    const floorMult = {
      common: 1, uncommon: 1 + Math.min(floor * 0.02, 0.5), rare: 1 + Math.min(floor * 0.015, 0.4),
      epic: 1 + Math.min(floor * 0.008, 0.25), legendary: 1 + Math.min(floor * 0.003, 0.15), mythic: 1 + Math.min(floor * 0.001, 0.08),
    };
    const bossMult = {
      common: 1, uncommon: isBoss ? 1.5 : 1, rare: isBoss ? 1.4 : 1,
      epic: isBoss ? 1.3 : 1, legendary: isBoss ? 1.2 : 1, mythic: isBoss ? 1.1 : 1,
    };
    const mfMult = {
      common: 1, uncommon: 1 + mf * 0.005, rare: 1 + mf * 0.003,
      epic: 1 + mf * 0.0015, legendary: 1 + mf * 0.0005, mythic: 1 + mf * 0.0002,
    };
    const rarityList = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];
    const weights = {};
    let totalWeight = 0;
    for (const r of rarityList) {
      weights[r] = baseWeights[r] * floorMult[r] * bossMult[r] * mfMult[r];
      totalWeight += weights[r];
    }
    const roll = this.rng.next() * totalWeight;
    let cumulative = 0;
    let rarity = 'common';
    for (const r of rarityList) {
      cumulative += weights[r];
      if (roll < cumulative) { rarity = r; break; }
    }
    const candidates = ITEMS_BY_RARITY[rarity];
    if (!candidates || candidates.length === 0) return null;
    const item = candidates[Math.floor(this.rng.next() * candidates.length)];
    const isDuplicate = !!this.state.itemCollection[item.id];
    if (!isDuplicate) {
      this.state.itemCollection[item.id] = { collected: true };
      this.state.itemCollectionCount++;
    } else {
      const essenceByRarity = { common: 1, uncommon: 2, rare: 5, epic: 10, legendary: 25, mythic: 100 };
      this.state.essenceFromDuplicates += (essenceByRarity[rarity] || 1);
    }
    return { item, isDuplicate };
  }

  getGuildHallBonuses() {
    const level = this.state.buildings.guildHall ? this.state.buildings.guildHall.level : 0;
    return {
      formationPower: level * 3,
      upgradeDiscount: level * 2,
      partyStatBoost: level * 1,
      rankProgressBoost: level * 5,
    };
  }

  // ---- Guild Missions ----

  refreshMissions() {
    if (!this.state.guildMissions) return;
    if (!GUILD_MISSIONS) return;
    const ghLevel = this.state.buildings.guildHall ? this.state.buildings.guildHall.level : 0;
    if (ghLevel < 2) return;
    const available = [];
    const used = new Set();
    for (let i = 0; i < 3; i++) {
      let idx;
      let attempts = 0;
      do {
        idx = Math.floor(this.rng.next() * GUILD_MISSIONS.length);
        attempts++;
      } while (used.has(idx) && attempts < 20);
      used.add(idx);
      const template = GUILD_MISSIONS[idx];
      const scaleFactor = Math.min(3, 1 + Math.log(this.state.guildMissions.completed + 1) * 0.3);
      available.push({
        templateId: template.id,
        name: template.name,
        desc: template.desc.replace('{target}', Math.ceil(template.target * scaleFactor)).replace('{bossTarget}', Math.ceil((template.bossTarget || 0) * scaleFactor)),
        type: template.type,
        target: Math.ceil(template.target * scaleFactor),
        bossTarget: template.bossTarget ? Math.ceil(template.bossTarget * scaleFactor) : 0,
        reward: template.reward,
        goldCost: Math.ceil(template.goldCost * scaleFactor),
      });
    }
    this.state.guildMissions.available = available;
  }

  acceptMission(index) {
    if (!this.state.guildMissions) return false;
    if (this.state.guildMissions.active) return false;
    const mission = this.state.guildMissions.available[index];
    if (!mission) return false;
    if (this.state.gold < mission.goldCost) return false;
    this.state.gold -= mission.goldCost;
    this.state.guildMissions.active = mission;
    this.state.guildMissions.progress = { rooms: 0, bossKills: 0, goldConverted: 0, partyLevels: 0, faithGained: 0, itemsFound: 0 };
    this.state.guildMissions.available = [];
    return true;
  }

  _checkMissionProgress() {
    if (!this.state.guildMissions || !this.state.guildMissions.active) return null;
    const m = this.state.guildMissions.active;
    const p = this.state.guildMissions.progress;
    let done = false;
    if (m.type === 'rooms') done = p.rooms >= m.target;
    else if (m.type === 'bossKills') done = p.bossKills >= m.target;
    else if (m.type === 'goldConverted') done = p.goldConverted >= m.target;
    else if (m.type === 'floorReached') done = this.state.dungeon.currentFloor >= m.target;
    else if (m.type === 'partyLevels') done = p.partyLevels >= m.target;
    else if (m.type === 'faithGained') done = p.faithGained >= m.target;
    else if (m.type === 'itemsFound') done = p.itemsFound >= m.target;
    else if (m.type === 'grand') done = p.rooms >= m.target && p.bossKills >= m.bossTarget;
    if (done) {
      // award rewards
      if (m.reward.gems) this.state.gems += m.reward.gems;
      if (m.reward.faith) this.state.faith += m.reward.faith;
      if (m.reward.essence) this.state.essenceFromDuplicates += m.reward.essence;
      this.state.guildMissions.completed++;
      const completedName = m.name;
      this.state.guildMissions.active = null;
      this.state.guildMissions.progress = {};
      this.refreshMissions();
      return completedName;
    }
    return null;
  }

  abandonMission() {
    if (!this.state.guildMissions || !this.state.guildMissions.active) return false;
    this.state.guildMissions.active = null;
    this.state.guildMissions.progress = {};
    this.refreshMissions();
    return true;
  }

  // ---- Essence Forge ----

  forgeReroll(rarity) {
    if (!ITEMS_BY_RARITY) return null;
    const recipe = FORGE_RECIPES[0];
    if (this.state.essenceFromDuplicates < recipe.essenceCost) return null;
    const candidates = ITEMS_BY_RARITY[rarity];
    if (!candidates || candidates.length === 0) return null;
    this.state.essenceFromDuplicates -= recipe.essenceCost;
    const item = candidates[Math.floor(this.rng.next() * candidates.length)];
    const isDuplicate = !!this.state.itemCollection[item.id];
    if (!isDuplicate) {
      this.state.itemCollection[item.id] = { collected: true };
      this.state.itemCollectionCount++;
    } else {
      const essenceByRarity = { common: 1, uncommon: 2, rare: 5, epic: 10, legendary: 25, mythic: 100 };
      this.state.essenceFromDuplicates += (essenceByRarity[rarity] || 1);
    }
    return { item, isDuplicate };
  }

  forgeTransmute() {
    const recipe = FORGE_RECIPES[1];
    if (this.state.essenceFromDuplicates < recipe.essenceCost) return false;
    this.state.essenceFromDuplicates -= recipe.essenceCost;
    this.state.gems += 1;
    return true;
  }

  forgeEnhance() {
    const recipe = FORGE_RECIPES[2];
    if (this.state.essenceFromDuplicates < recipe.essenceCost) return false;
    if (this.state.gems < recipe.gemCost) return false;
    this.state.essenceFromDuplicates -= recipe.essenceCost;
    this.state.gems -= recipe.gemCost;
    const success = this.rng.next() < 0.5;
    if (success) {
      // Find a random collected item and mark as enhanced
      const collectedIds = Object.keys(this.state.itemCollection).filter(id => this.state.itemCollection[id] && !this.state.itemCollection[id].enhanced);
      if (collectedIds.length > 0) {
        const pickId = collectedIds[Math.floor(this.rng.next() * collectedIds.length)];
        this.state.itemCollection[pickId] = { collected: true, enhanced: true };
        this._collBonusCacheCount = -1; // invalidate cache
        return { success: true, itemId: parseInt(pickId) };
      }
    }
    return { success: false };
  }

  // ---- Blessing Combos ----

  _checkBlessingCombos() {
        if (!this.state.activeBlessingCombos) this.state.activeBlessingCombos = [];
    const newCombos = [];
    for (const combo of BLESSING_COMBOS) {
      const wasActive = this.state.activeBlessingCombos.includes(combo.id);
      const isActive = combo.check(this.state.blessings);
      if (isActive && !wasActive) {
        this.state.activeBlessingCombos.push(combo.id);
        newCombos.push(combo);
      } else if (!isActive && wasActive) {
        this.state.activeBlessingCombos = this.state.activeBlessingCombos.filter(id => id !== combo.id);
      }
    }
    return newCombos;
  }

  _getBlessingComboEffects() {
    if (!this.state.activeBlessingCombos) return { dmg: 0, hp: 0, gold: 0, allStats: 0 };
    const effects = { dmg: 0, hp: 0, gold: 0, allStats: 0 };
    for (const comboId of this.state.activeBlessingCombos) {
      const combo = BLESSING_COMBOS.find(c => c.id === comboId);
      if (combo) {
        effects[combo.effect.type] = (effects[combo.effect.type] || 0) + combo.effect.value;
      }
    }
    return effects;
  }

  _tickDevotions(deltaSeconds, events) {
    if (!this.state.devotions) return;
    const prayerBeadsReduction = this.state.relics && this.state.relics.prayerBeads ? 1 - this.state.relics.prayerBeads * 0.15 : 1;
    // Temple Mastery synergy: -25% drain
    const masteryReduction = (this.state.synergiesDiscovered && this.state.synergiesDiscovered.templeMastery) ? 0.75 : 1;
    const drainMult = prayerBeadsReduction * masteryReduction;
    for (const [key, active] of Object.entries(this.state.devotions)) {
      if (!active) continue;
      const info = DEVOTION_INFO[key] || null;
      if (!info) continue;
      const drain = info.drain * deltaSeconds * drainMult;
      this.state.faith -= drain;
      if (this.state.faith <= 0) {
        this.state.faith = 0;
        this.state.devotions[key] = false;
        events.devotionDeactivated = key;
      }
    }
  }

  tick(deltaSeconds) {
    this.elapsedSeconds += deltaSeconds;
    const events = { milestones: [], synergies: [], potionBrewed: null };

    // devotion drain
    this._tickDevotions(deltaSeconds, events);

    // potion effect timers
    if (this.state.potionEffects) {
      if (this.state.potionEffects.dmgBoostTimer > 0) {
        this.state.potionEffects.dmgBoostTimer = Math.max(0, this.state.potionEffects.dmgBoostTimer - deltaSeconds);
        if (this.state.potionEffects.dmgBoostTimer <= 0) {
          this.state.potionEffects.dmgBoostStacks = 0;
        }
      }
      if (this.state.potionEffects.speedBoostTimer > 0) {
        this.state.potionEffects.speedBoostTimer = Math.max(0, this.state.potionEffects.speedBoostTimer - deltaSeconds);
        if (this.state.potionEffects.speedBoostTimer <= 0) {
          this.state.potionEffects.speedBoostStacks = 0;
        }
      }
    }

    // potion auto-brew
    if (this.state.buildings.alchemist && this.state.buildings.alchemist.unlocked && this.state.buildings.alchemist.level > 0) {
      const brewInterval = 60 / (1 + this.state.buildings.alchemist.level * 0.1);
      this.state.potions.brewTimer += deltaSeconds;
      if (this.state.potions.brewTimer >= brewInterval) {
        this.state.potions.brewTimer -= brewInterval;
        const types = ['hp', 'damage', 'speed'];
        const maxPotions = this.getMaxPotions();
        const available = types.filter(t => this.state.potions[t] < maxPotions);
        if (available.length > 0) {
          const pick = available[Math.floor(this.rng.next() * available.length)];
          this.state.potions[pick]++;
          events.potionBrewed = pick;
        }
      }
    }

    // dungeon auto-progress
    if (this.state.dungeon.isRunning) {
      // wipe cooldown
      if (this.state.dungeon.wipeCooldown > 0) {
        this.state.dungeon.wipeCooldown = Math.max(0, this.state.dungeon.wipeCooldown - deltaSeconds);
      } else {
        this.state.dungeon.roomTimer += deltaSeconds;
        let roomTime = this.config.dungeon.baseRoomTime / (1 + this.state.buildings.blacksmith.level * 0.02);
        if (this.state.permanentUpgrades && this.state.permanentUpgrades.startingSpeed > 0) {
          roomTime /= (1 + this.state.permanentUpgrades.startingSpeed * 0.1);
        }
        if (this.state.guildUpgrades && this.state.guildUpgrades.roomSpeed > 0) {
          roomTime /= (1 + this.state.guildUpgrades.roomSpeed * 0.05);
        }
        const guildRank = this.state.guildRank || 0;
        if (guildRank >= 4) roomTime *= 0.9; // Master perk
        if (this.state.potionEffects && this.state.potionEffects.speedBoostTimer > 0) {
          const speedStacks = this.state.potionEffects.speedBoostStacks || 1;
          roomTime /= (1 + 0.5 * this._getPotionMultiplier(speedStacks));
        }
        // Divine Haste devotion
        if (this.state.devotions && this.state.devotions.divineHaste) {
          roomTime *= 0.92;
        }
        // Collection roomSpeed bonus
        const collB = this._getCollectionBonuses();
        if (collB.roomSpeed) roomTime /= (1 + collB.roomSpeed / 100);

        while (this.state.dungeon.roomTimer >= roomTime) {
          this.state.dungeon.roomTimer -= roomTime;
          this.lastRunResult = this._resolveCurrentRoom();
          if (this.lastRunResult.wiped) break;
        }
      }
    }

    events.milestones = this._checkMilestones();
    events.synergies = this._checkSynergies();

    // check guild mission completion
    const missionComplete = this._checkMissionProgress();
    if (missionComplete) events.missionComplete = missionComplete;

    // check blessing combos
    events.newCombos = this._checkBlessingCombos();

    // update guild rank
    const prevRank = this.state.guildRank || 0;
    this.getGuildRank();
    if (this.state.guildRank > prevRank) {
      events.rankUp = this.state.guildRank;
    }

    // track best floor
    if (this.state.dungeon.maxFloor > (this.state.bestMaxFloor || 0)) {
      this.state.bestMaxFloor = this.state.dungeon.maxFloor;
    }

    // track run timings at milestone floors
    if (this.state.runTimings) {
      const milestoneFloors = [10, 20, 30, 40, 50];
      const runElapsed = this.elapsedSeconds - (this.state.currentRunStart || 0);
      let currentTiming = this.state.runTimings.find(r => r.prestigeNumber === this.state.prestigeCount);
      if (!currentTiming) {
        currentTiming = { prestigeNumber: this.state.prestigeCount, timestamps: {} };
        this.state.runTimings.push(currentTiming);
      }
      for (const f of milestoneFloors) {
        if (this.state.dungeon.maxFloor >= f && !currentTiming.timestamps[f]) {
          currentTiming.timestamps[f] = runElapsed;
        }
      }
    }

    // safety: clamp values
    this.state.gold = Math.max(0, this.state.gold);
    this.state.gems = Math.max(0, this.state.gems);
    this.state.faith = Math.max(0, this.state.faith);

    if (!isFinite(this.state.gold)) this.state.gold = 0;
    if (!isFinite(this.state.gems)) this.state.gems = 0;
    if (!isFinite(this.state.faith)) this.state.faith = 0;

    return events;
  }

  calculateOfflineProgress(seconds) {
    const cappedSeconds = Math.min(seconds, this.config.offline.maxHours * 3600);
    const effectiveSeconds = cappedSeconds * this.config.offline.efficiencyMultiplier;

    const savedState = this.getState();
    const savedRng = this.rng.seed;
    const savedElapsed = this.elapsedSeconds;

    this.tick(effectiveSeconds);
    const result = this.getState();

    const goldGained = result.totalGoldEarned - savedState.totalGoldEarned;
    const floorsGained = result.dungeon.maxFloor - savedState.dungeon.maxFloor;

    this.loadState(savedState);
    this.rng.seed = savedRng;
    this.elapsedSeconds = savedElapsed;

    return { goldGained, floorsGained, effectiveSeconds };
  }
}

// ============================================================
// CONFIG (from simulation/config.js - verbatim minus exports)
// ============================================================

const CONFIG = {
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

// ============================================================
// SOUND ENGINE
// ============================================================

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.volume = 0.3;
    this._lastPlayed = {};
  }

  _ensureContext() {
    if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  play(name) {
    if (!this.enabled) return;
    const now = Date.now();
    if (this._lastPlayed[name] && now - this._lastPlayed[name] < 100) return;
    this._lastPlayed[name] = now;
    this._ensureContext();
    const fn = this['_' + name];
    if (fn) fn.call(this);
  }

  _tone(freq, type, duration, delay) {
    const t = this.ctx.currentTime + (delay || 0);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(this.volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + duration);
  }

  _click() { this._tone(800, 'square', 0.05); }
  _upgrade() {
    this._tone(400, 'sine', 0.1, 0);
    this._tone(600, 'sine', 0.1, 0.08);
    this._tone(800, 'sine', 0.15, 0.16);
  }
  _bossKill() {
    this._tone(100, 'sine', 0.3);
    this._tone(200, 'sawtooth', 0.3);
  }
  _prestige() {
    this._tone(523, 'sine', 0.2, 0);
    this._tone(659, 'sine', 0.2, 0.15);
    this._tone(784, 'sine', 0.2, 0.30);
    this._tone(1047, 'sine', 0.4, 0.45);
  }
  _loot() {
    this._tone(1000, 'triangle', 0.06, 0);
    this._tone(1200, 'triangle', 0.06, 0.05);
  }
  _milestone() {
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(600, t);
    osc.frequency.linearRampToValueAtTime(900, t + 0.2);
    gain.gain.setValueAtTime(this.volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.3);
  }
  _wipe() { this._tone(80, 'sine', 0.4); }
}

const soundEngine = new SoundEngine();

// ============================================================
// SETTINGS
// ============================================================

const SETTINGS_KEY = 'dungster-settings';

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const s = JSON.parse(raw);
      return { soundEnabled: s.soundEnabled !== false, volume: s.volume || 30, gameSpeed: s.gameSpeed || 1 };
    }
  } catch (e) {}
  return { soundEnabled: true, volume: 30, gameSpeed: 1 };
}

function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

const gameSettings = loadSettings();
soundEngine.enabled = gameSettings.soundEnabled;
soundEngine.volume = gameSettings.volume / 100;

// ============================================================
// UTILITIES
// ============================================================

function formatDuration(seconds) {
  if (seconds < 60) return Math.floor(seconds) + ' seconds';
  if (seconds < 3600) return Math.floor(seconds / 60) + ' minutes';
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (seconds < 86400) return hours + ' hours ' + mins + ' minutes';
  const days = Math.floor(seconds / 86400);
  const hrs = Math.floor((seconds % 86400) / 3600);
  return days + ' days ' + hrs + ' hours';
}

// ============================================================
// SAVE/LOAD
// ============================================================

const SAVE_KEY = 'dungster-save';
const SAVE_VERSION = 8;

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

function migrateSave(save) {
  if (save.version === 1) {
    // v1 -> v2: add prestige permanent upgrades and run timings
    const s = save.state;
    if (!s.permanentUpgrades) {
      s.permanentUpgrades = { startingGold: 0, startingSpeed: 0, buildingMemory: 0, partyLoyalty: 0, starDustMagnet: 0 };
    }
    if (!s.runTimings) s.runTimings = [];
    if (s.bestMaxFloor === undefined) s.bestMaxFloor = s.dungeon ? s.dungeon.maxFloor || 0 : 0;
    if (s.currentRunStart === undefined) s.currentRunStart = 0;
    if (!s.potions) s.potions = { hp: 0, damage: 0, speed: 0, brewTimer: 0 };
    if (!s.potionEffects) s.potionEffects = { dmgBoostTimer: 0, dmgBoostStacks: 0, speedBoostTimer: 0, speedBoostStacks: 0, wipeShieldCount: 0 };
    save.version = 2;
  }
  if (save.version === 2) {
    const s = save.state;
    if (!s.formation) s.formation = { front: [], back: [] };
    if (s.guildRank === undefined) s.guildRank = 0;
    if (!s.guildUpgrades) s.guildUpgrades = { xpBoost: 0, lootLuck: 0, roomSpeed: 0, partySizeLimit: 0 };
    if (!s.formationPresets) s.formationPresets = [null, null, null];
    save.version = 3;
  }
  if (save.version === 3) {
    const s = save.state;
    if (s.party) {
      for (const m of s.party) {
        if (m.xp === undefined) m.xp = 0;
        if (m.tier === undefined) m.tier = 1;
        if (m.specialization === undefined) m.specialization = null;
      }
    }
    save.version = 4;
  }
  if (save.version === 4) {
    const s = save.state;
    // Convert blessings from boolean to numeric tiers
    if (s.blessings) {
      for (const key of Object.keys(s.blessings)) {
        if (s.blessings[key] === true) s.blessings[key] = 1;
        else if (s.blessings[key] === false) s.blessings[key] = 0;
      }
    }
    if (!s.devotions) s.devotions = { holyFortitude: false, divineHaste: false, sacredWealth: false };
    if (!s.relics) s.relics = { holySymbol: 0, prayerBeads: 0, divineCharm: 0, sacredTome: 0 };
    save.version = 5;
  }
  if (save.version === 5) {
    const s = save.state;
    if (!s.itemCollection) s.itemCollection = {};
    if (!s.itemCollectionCount) s.itemCollectionCount = 0;
    if (!s.essenceFromDuplicates) s.essenceFromDuplicates = 0;
    save.version = 6;
  }
  if (save.version === 6) {
    const s = save.state;
    if (s.potionEffects) {
      // Convert wipeShield boolean to wipeShieldCount number
      if (typeof s.potionEffects.wipeShield === 'boolean') {
        s.potionEffects.wipeShieldCount = s.potionEffects.wipeShield ? 1 : 0;
        delete s.potionEffects.wipeShield;
      }
      if (s.potionEffects.wipeShieldCount === undefined) s.potionEffects.wipeShieldCount = 0;
      if (s.potionEffects.dmgBoostStacks === undefined) s.potionEffects.dmgBoostStacks = s.potionEffects.dmgBoostTimer > 0 ? 1 : 0;
      if (s.potionEffects.speedBoostStacks === undefined) s.potionEffects.speedBoostStacks = s.potionEffects.speedBoostTimer > 0 ? 1 : 0;
    }
    save.version = 7;
  }
  if (save.version === 7) {
    const s = save.state;
    if (!s.guildMissions) s.guildMissions = { active: null, progress: {}, completed: 0, available: [] };
    if (!s.activeBlessingCombos) s.activeBlessingCombos = [];
    save.version = 8;
  }
  return save;
}

function loadGame(engine) {
  const raw = localStorage.getItem(SAVE_KEY);
  if (!raw) return false;
  try {
    let save = JSON.parse(raw);
    if (!save) return false;
    if (save.version < SAVE_VERSION) save = migrateSave(save);
    if (save.version !== SAVE_VERSION) return false;
    engine.loadState(save.state);
    engine.elapsedSeconds = save.elapsed;
    engine.rng.seed = save.rngSeed;
    return save.timestamp;
  } catch (e) {
    return false;
  }
}

// ============================================================
// GAME INSTANCE
// ============================================================

const engine = new GameEngine(CONFIG);
const loadTimestamp = loadGame(engine);

// offline progress detection
let offlineRewards = null;
if (loadTimestamp) {
  const awaySeconds = (Date.now() - loadTimestamp) / 1000;
  if (awaySeconds > 60) {
    const cappedSeconds = Math.min(awaySeconds, CONFIG.offline.maxHours * 3600);
    const effectiveSeconds = cappedSeconds * CONFIG.offline.efficiencyMultiplier;
    const beforeState = engine.getState();
    engine.tick(effectiveSeconds);
    const afterState = engine.getState();
    offlineRewards = {
      awaySeconds: cappedSeconds,
      goldEarned: afterState.totalGoldEarned - beforeState.totalGoldEarned,
      floorsGained: afterState.dungeon.maxFloor - beforeState.dungeon.maxFloor,
      gemsEarned: afterState.gems - beforeState.gems,
      bossKills: afterState.totalBossKills - beforeState.totalBossKills,
      fromFloor: beforeState.dungeon.maxFloor,
      toFloor: afterState.dungeon.maxFloor,
    };
  }
}

// combat log ring buffer
const combatLog = [];
const MAX_LOG = 8;
let lastFloor = engine.state.dungeon.currentFloor;
let lastDeaths = engine.state.totalDeaths;
let lastBossKills = engine.state.totalBossKills;
let lastKills = engine.state.totalKills;

function updateCombatLog() {
  const s = engine.state;

  if (s.totalDeaths > lastDeaths) {
    combatLog.unshift({
      type: 'lose',
      text: 'Wiped at Floor ' + s.dungeon.lastWipeFloor,
      floor: s.dungeon.lastWipeFloor,
    });
    lastDeaths = s.totalDeaths;
  }

  if (s.totalBossKills > lastBossKills) {
    combatLog.unshift({
      type: 'boss',
      text: 'Boss defeated on Floor ' + s.dungeon.currentFloor + '! +1 Gem',
      floor: s.dungeon.currentFloor,
    });
    lastBossKills = s.totalBossKills;
  } else if (s.totalKills > lastKills) {
    const r = engine.lastRunResult;
    const floor = r ? r.floor : s.dungeon.currentFloor;
    const room = s.dungeon.currentRoom;
    const rooms = engine._getRoomsForFloor(s.dungeon.currentFloor);
    const goldText = r ? ' -- +' + formatNumber(r.goldEarned) + ' gold' : '';
    combatLog.unshift({
      type: 'win',
      text: 'Floor ' + floor + ' Room ' + (r ? r.room + 1 : room) + '/' + engine._getRoomsForFloor(floor) + ' cleared' + goldText,
      floor: floor,
    });
  }

  lastKills = s.totalKills;

  // loot drop indicator
  if (engine.lastRunResult && engine.lastRunResult.lootDropped) {
    combatLog.unshift({
      type: 'loot',
      text: 'Loot! Bonus gold: +' + formatNumber(engine.lastRunResult.lootGold),
      floor: s.dungeon.currentFloor,
    });
    engine.lastRunResult.lootDropped = false;
  }

  if (s.dungeon.maxFloor > lastFloor) {
    combatLog.unshift({
      type: 'win',
      text: 'New record: Floor ' + s.dungeon.maxFloor + '!',
      floor: s.dungeon.maxFloor,
    });
    lastFloor = s.dungeon.maxFloor;
  }

  while (combatLog.length > MAX_LOG) combatLog.pop();
}

// ============================================================
// TOAST SYSTEM
// ============================================================

let toastIdCounter = 0;
const toasts = [];
const MAX_TOASTS = 3;

function addToast(type, message) {
  toasts.push({ id: ++toastIdCounter, type, message, time: Date.now() });
  while (toasts.length > MAX_TOASTS) toasts.shift();
}

function cleanupToasts() {
  const now = Date.now();
  while (toasts.length > 0 && now - toasts[0].time > 4000) {
    toasts.shift();
  }
}

// ============================================================
// SYNERGY CODEX DATA
// ============================================================


const SYNERGY_INFO = {
  forgedArms: { name: 'Forged Arms', desc: 'Blacksmith Lv3 + Weapon Lv3: Enhanced weapon forging', hint: 'Forge-related' },
  divineHealing: { name: 'Divine Healing', desc: 'Temple Lv3 + Cleric: Blessed regeneration', hint: 'Faith-related' },
  partyMorale: { name: 'Party Morale', desc: 'Tavern Lv2 + 3 Party Members: Boosted party spirit', hint: 'Social-related' },
  arcaneInfusion: { name: 'Arcane Infusion', desc: 'Alchemist Lv3 + Mage: Magical enhancement', hint: 'Magic-related' },
  prosperousVillage: { name: 'Prosperous Village', desc: 'All 5 Buildings Lv5+: Village-wide prosperity', hint: 'Economy-related' },
  templeMastery: { name: 'Temple Mastery', desc: 'Temple Lv10 + all blessings Tier 3+: -25% devotion drain', hint: 'Faith-related' },
};

const POTION_INFO = {
  hp: { name: 'HP Potion', desc: 'Prevents next wipe (stacks)', css: 'btn-potion-hp' },
  damage: { name: 'Damage Potion', desc: 'Damage boost (stacks)', css: 'btn-potion-damage' },
  speed: { name: 'Speed Potion', desc: 'Speed boost (stacks)', css: 'btn-potion-speed' },
};

// ============================================================
// BUILDING DESCRIPTIONS
// ============================================================

const BUILDING_INFO = {
  blacksmith: { name: 'Blacksmith', desc: 'Increases damage by 5% per level' },
  temple: { name: 'Temple', desc: 'Convert gold to faith. +10% conversion per level' },
  tavern: { name: 'Tavern', desc: 'Recruit party members here' },
  alchemist: { name: 'Alchemist', desc: 'Increases HP by 3% per level' },
  guildHall: { name: 'Guild Hall', desc: 'Manage formations and guild upgrades' },
};

const CLASS_INFO = {
  warrior: { name: 'Warrior', sub: '+HP, Tanky', dot: 'class-warrior' },
  rogue: { name: 'Rogue', sub: '+Crit chance', dot: 'class-rogue' },
  cleric: { name: 'Cleric', sub: 'HP Regen', dot: 'class-cleric' },
  mage: { name: 'Mage', sub: '+Damage', dot: 'class-mage' },
};

const UPGRADE_INFO = {
  weapon: { name: 'Weapon', desc: '+15% damage per level' },
  armor: { name: 'Armor', desc: '+15% HP per level' },
};

// ============================================================
// REACT COMPONENTS
// ============================================================

function Header({ gold, gems, faith, showFaith, starDust, totalStarDust, showStarDust, maxFloor }) {
  return html`
    <div class="header">
      <h1>DUNGSTER</h1>
      <div class="resources">
        <div class="resource">
          <span class="resource-label">Gold</span>
          <span class="resource-value gold-value mono">${formatNumber(gold)}</span>
        </div>
        <div class="resource">
          <span class="resource-label">Gems</span>
          <span class="resource-value gem-value mono">${formatNumber(gems)}</span>
        </div>
        ${showFaith && html`
          <div class="resource">
            <span class="resource-label">Faith</span>
            <span class="resource-value faith-value mono">${formatNumber(faith)}</span>
          </div>
        `}
        ${showStarDust && html`
          <div class="resource">
            <span class="resource-label">Star Dust</span>
            <span class="resource-value stardust-value mono">${formatNumber(starDust)}</span>
            <span class="stardust-sub">+${(totalStarDust * 2).toFixed(0)}% DMG/HP</span>
          </div>
        `}
        <div class="resource">
          <span class="resource-label">Best Floor</span>
          <span class="resource-value floor-value mono">${maxFloor}</span>
        </div>
      </div>
    </div>
  `;
}

function BuildingPanel({ id, info, level, cost, gold, onUpgrade }) {
  const canAfford = gold >= cost;
  return html`
    <div class="card">
      <div class="upgrade-panel">
        <div class="upgrade-info">
          <h3>${info.name}</h3>
          <span class="upgrade-level">Level ${level}</span>
          <div class="upgrade-desc">${info.desc}</div>
        </div>
        <button
          class="btn btn-upgrade"
          disabled=${!canAfford}
          onClick=${() => onUpgrade(id)}
        >
          Upgrade
          <span class="btn-cost">${formatNumber(cost)} gold</span>
        </button>
      </div>
    </div>
  `;
}

function UpgradePanel({ slot, info, level, cost, gold, onUpgrade }) {
  const canAfford = gold >= cost;
  return html`
    <div class="card">
      <div class="upgrade-panel">
        <div class="upgrade-info">
          <h3>${info.name}</h3>
          <span class="upgrade-level">Level ${level}</span>
          <div class="upgrade-desc">${info.desc}</div>
        </div>
        <button
          class="btn btn-upgrade"
          disabled=${!canAfford}
          onClick=${() => onUpgrade(slot)}
        >
          Upgrade
          <span class="btn-cost">${formatNumber(cost)} gold</span>
        </button>
      </div>
    </div>
  `;
}

function DungeonStatus({ dungeon, roomsInFloor }) {
  const progressPct = roomsInFloor > 0 ? (dungeon.currentRoom / roomsInFloor) * 100 : 0;
  const isBossFloor = dungeon.currentFloor % CONFIG.dungeon.bossInterval === 0;
  const bossRoom = roomsInFloor - 1;
  const roomsToBoss = isBossFloor ? Math.max(0, bossRoom - dungeon.currentRoom) : -1;
  const atBoss = isBossFloor && dungeon.currentRoom === bossRoom;

  return html`
    <div class="card">
      <div class="card-title">Dungeon</div>
      <div class="dungeon-status">
        <div class="dungeon-stat">
          <span class="dungeon-stat-label">Floor</span>
          <span class="dungeon-stat-value ${isBossFloor ? 'boss-floor' : ''}">${dungeon.currentFloor}${isBossFloor ? ' (BOSS)' : ''}</span>
        </div>
        <div class="dungeon-stat">
          <span class="dungeon-stat-label">Room</span>
          <span class="dungeon-stat-value">${dungeon.currentRoom} / ${roomsInFloor}</span>
        </div>
        <div class="dungeon-stat">
          <span class="dungeon-stat-label">Max Floor</span>
          <span class="dungeon-stat-value">${dungeon.maxFloor}</span>
        </div>
        <div class="progress-bar">
          <div class="progress-fill" style=${{ width: progressPct + '%', background: isBossFloor ? '#e94560' : undefined }}></div>
        </div>
      </div>
      ${atBoss && html`<div class="boss-warning" style=${{ marginTop: '6px' }}>BOSS FIGHT</div>`}
      ${isBossFloor && !atBoss && roomsToBoss <= 2 && roomsToBoss > 0 && html`
        <div class="boss-warning" style=${{ marginTop: '6px' }}>Boss in ${roomsToBoss} room${roomsToBoss > 1 ? 's' : ''}...</div>
      `}
    </div>
  `;
}

function CombatLog({ log }) {
  if (log.length === 0) {
    return html`
      <div class="card">
        <div class="card-title">Combat Log</div>
        <div class="combat-log">
          <div class="log-entry" style=${{ color: '#666' }}>Entering the dungeon...</div>
        </div>
      </div>
    `;
  }
  return html`
    <div class="card">
      <div class="card-title">Combat Log</div>
      <div class="combat-log">
        ${log.map((entry, i) => html`
          <div key=${i} class="log-entry ${entry.type === 'win' ? 'log-win' : entry.type === 'boss' ? 'log-boss' : entry.type === 'loot' ? 'log-loot' : 'log-lose'}">
            ${entry.text}
          </div>
        `)}
      </div>
    </div>
  `;
}

function ControlBar({ onSave, onReset, lastSaveAgo, onOpenSettings }) {
  return html`
    <div class="card">
      <div class="control-bar">
        <button class="btn" onClick=${onSave}>Save Game</button>
        <button class="btn" onClick=${onOpenSettings}>Settings</button>
        <button class="btn btn-danger" onClick=${onReset}>Reset Game</button>
        <span class="save-status">
          ${lastSaveAgo !== null ? 'Saved ' + lastSaveAgo + 's ago' : 'Not saved yet'}
        </span>
      </div>
    </div>
  `;
}

function WelcomeBackDialog({ rewards, onCollect }) {
  return html`
    <div class="modal-overlay">
      <div class="modal-content">
        <div class="modal-title">Welcome Back!</div>
        <div style=${{ textAlign: 'center', marginBottom: '12px', color: '#aaa' }}>
          You were away for ${formatDuration(rewards.awaySeconds)}
        </div>
        <div class="modal-section">
          <div class="modal-section-title">Offline Rewards (30% speed)</div>
          <ul>
            <li>Gold earned: +${formatNumber(rewards.goldEarned)}</li>
            ${rewards.floorsGained > 0 && html`<li>Floors: ${rewards.fromFloor} -> ${rewards.toFloor} (+${rewards.floorsGained})</li>`}
            ${rewards.gemsEarned > 0 && html`<li>Gems: +${rewards.gemsEarned}</li>`}
            ${rewards.bossKills > 0 && html`<li>Boss kills: +${rewards.bossKills}</li>`}
          </ul>
        </div>
        <div class="modal-actions">
          <button class="btn btn-modal-confirm" onClick=${onCollect}>Collect</button>
        </div>
      </div>
    </div>
  `;
}

function SettingsPanel({ settings, onClose, onToggleSound, onChangeVolume, onChangeSpeed, onExport, onImport }) {
  const [importText, setImportText] = useState('');
  const [exportText, setExportText] = useState('');

  const handleExport = () => {
    const text = onExport();
    setExportText(text);
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => addToast('achievement', 'Save exported to clipboard'));
    }
  };

  const handleImport = () => {
    if (!importText.trim()) return;
    if (!confirm('Import will overwrite your current save. Continue?')) return;
    const success = onImport(importText.trim());
    if (success) {
      setImportText('');
      addToast('achievement', 'Save imported successfully');
    } else {
      addToast('boss', 'Invalid save data');
    }
  };

  return html`
    <div class="modal-overlay" onClick=${onClose}>
      <div class="modal-content" onClick=${e => e.stopPropagation()}>
        <div class="modal-title">Settings</div>
        <div class="settings-grid">
          <div class="setting-row">
            <span class="setting-label">Sound</span>
            <div class="toggle ${settings.soundEnabled ? 'on' : ''}" onClick=${onToggleSound}>
              <div class="toggle-knob"></div>
            </div>
          </div>
          <div class="setting-row">
            <span class="setting-label">Volume</span>
            <input type="range" min="0" max="100" value=${settings.volume}
              onInput=${e => onChangeVolume(parseInt(e.target.value))} />
          </div>
          <div class="setting-row">
            <span class="setting-label">Game Speed</span>
            <div class="setting-control">
              ${[1, 2, 3].map(s => html`
                <button key=${s}
                  class="btn btn-speed ${settings.gameSpeed === s ? 'active' : ''}"
                  onClick=${() => onChangeSpeed(s)}
                >${s}x</button>
              `)}
            </div>
          </div>
          <div style=${{ borderTop: '1px solid #0f3460', paddingTop: '12px' }}>
            <div class="setting-label" style=${{ marginBottom: '6px' }}>Export Save</div>
            <button class="btn" onClick=${handleExport}>Export to Clipboard</button>
            ${exportText && html`<textarea class="export-textarea" readonly value=${exportText}></textarea>`}
          </div>
          <div>
            <div class="setting-label" style=${{ marginBottom: '6px' }}>Import Save</div>
            <textarea class="export-textarea" placeholder="Paste save data here..."
              value=${importText} onInput=${e => setImportText(e.target.value)}></textarea>
            <button class="btn" style=${{ marginTop: '6px' }} onClick=${handleImport}
              disabled=${!importText.trim()}>Import</button>
          </div>
          <div style=${{ textAlign: 'center', color: '#555', fontSize: '0.75rem', marginTop: '8px' }}>
            Dungster v1.0
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-modal-cancel" onClick=${onClose}>Close</button>
        </div>
      </div>
    </div>
  `;
}

function TemplePanel({ gold, faith, templeLevel, onConvert }) {
  const presets = [
    { label: 'Convert 10%', pct: 0.10 },
    { label: 'Convert 25%', pct: 0.25 },
    { label: 'Convert 50%', pct: 0.50 },
  ];
  const rate = CONFIG.economy.faithConversionRate * (1 + templeLevel * 0.1);
  return html`
    <div class="card">
      <div class="card-title">Faith Conversion</div>
      <div style=${{ fontSize: '0.8rem', color: '#aaa', marginBottom: '6px' }}>
        Rate: ${(rate * 100).toFixed(1)}% of gold becomes faith
      </div>
      <div class="convert-row">
        ${presets.map(p => {
          const amount = Math.floor(gold * p.pct);
          const gain = amount * rate;
          return html`
            <button
              key=${p.label}
              class="btn btn-convert"
              disabled=${amount <= 0}
              onClick=${() => onConvert(amount)}
            >
              ${p.label}
              <span style=${{ display: 'block', fontSize: '0.65rem', color: '#ce93d8' }}>
                +${formatNumber(gain)} faith
              </span>
            </button>
          `;
        })}
      </div>
    </div>
  `;
}

function BlessingsPanel({ faith, blessings, onActivate, templeLevel, relics }) {
  const types = ['attackBoost', 'defenseBoost', 'goldBoost'];
  const names = { attackBoost: 'Attack Boost', defenseBoost: 'Defense Boost', goldBoost: 'Gold Boost' };
  return html`
    <div class="card">
      <div class="card-title">Blessings</div>
      <div class="blessings-row">
        ${types.map(type => {
          const tier = blessings[type] || 0;
          const tiers = BLESSING_TIERS[type];
          const divineCharm = relics && relics.divineCharm ? relics.divineCharm : 0;
          const maxTier = tiers.length + divineCharm;
          const atMax = tier >= maxTier;
          const tierIndex = Math.min(tier, tiers.length - 1);
          const nextTier = atMax ? null : tiers[tierIndex];
          const reqTemple = BLESSING_TEMPLE_REQS[tier] || 0;
          const meetsReq = templeLevel >= reqTemple;
          const canAfford = nextTier && faith >= nextTier.cost;
          const clampedEffectIndex = Math.min(tier - 1, tiers.length - 1);
          const effectText = tier > 0 ? 'x' + tiers[clampedEffectIndex].effect.toFixed(2) : 'Inactive';
          const nextText = atMax ? 'MAX' : nextTier ? 'T' + (tier + 1) + ': ' + nextTier.cost + ' faith' : '';
          return html`
            <button
              key=${type}
              class="btn btn-blessing ${tier > 0 ? 'active' : ''}"
              disabled=${atMax || !canAfford || !meetsReq}
              onClick=${() => onActivate(type)}
            >
              ${names[type]}
              <span style=${{ display: 'block', fontSize: '0.7rem' }}>${effectText} ${tier > 0 ? '(T' + tier + ')' : ''}</span>
              <span class="blessing-cost">${atMax ? 'MAX' : !meetsReq ? 'Need Temple Lv' + reqTemple : nextText}</span>
            </button>
          `;
        })}
      </div>
    </div>
  `;
}

function DevotionsPanel({ faith, devotions, guildHallLevel, onToggle }) {
  if (guildHallLevel < 3) return null;
  const types = Object.keys(DEVOTION_INFO);
  return html`
    <div class="card">
      <div class="card-title">Devotions</div>
      <div class="blessings-row">
        ${types.map(type => {
          const info = DEVOTION_INFO[type];
          const active = devotions[type];
          return html`
            <button
              key=${type}
              class="btn btn-blessing ${active ? 'active' : ''}"
              onClick=${() => onToggle(type)}
            >
              ${info.name}
              <span style=${{ display: 'block', fontSize: '0.7rem' }}>${info.desc}</span>
              <span class="blessing-cost">${active ? 'ON (-' + info.drain + '/s)' : 'OFF'}</span>
            </button>
          `;
        })}
      </div>
      ${faith < 30 && Object.values(devotions).some(v => v) && html`
        <div style=${{ color: '#ef5350', fontSize: '0.8rem', marginTop: '6px' }}>Low faith warning!</div>
      `}
    </div>
  `;
}

function RelicsPanel({ gems, relics, templeLevel, onPurchase }) {
  if (templeLevel < 5) return null;
  const types = Object.keys(RELIC_INFO);
  return html`
    <div class="card">
      <div class="card-title">Sacred Relics</div>
      <div class="guild-upgrade-grid">
        ${types.map(type => {
          const info = RELIC_INFO[type];
          const level = relics[type] || 0;
          const maxed = level >= info.maxLevel;
          const cost = maxed ? 0 : info.costs[level];
          return html`
            <div key=${type} class="guild-upgrade-item">
              <div class="guild-upgrade-name">${info.name}</div>
              <div class="guild-upgrade-desc">${info.desc}</div>
              ${maxed
                ? html`<div class="guild-upgrade-level" style=${{ color: '#66bb6a' }}>MAX (Lv${level})</div>`
                : html`
                    <div class="guild-upgrade-level">Level ${level}/${info.maxLevel}</div>
                    <button
                      class="btn btn-guild-buy"
                      disabled=${gems < cost}
                      onClick=${() => onPurchase(type)}
                    >
                      Buy (${cost} gems)
                    </button>
                  `
              }
            </div>
          `;
        })}
      </div>
    </div>
  `;
}

function PartyPanel({ gold, party, recruitCost, onRecruit, maxPartySize, tavernLevel, onDismiss, onPromote, onSpecialize }) {
  const classes = ['warrior', 'rogue', 'cleric', 'mage'];
  const isFull = party.length >= maxPartySize;
  const maxTier = tavernLevel >= 10 ? 3 : tavernLevel >= 5 ? 2 : 1;

  return html`
    <div class="card">
      <div class="card-title">Party (${party.length}/${maxPartySize})</div>
      <div class="tavern-perks">
        Tavern Lv${tavernLevel}: +${(tavernLevel * 5)}% XP, -${Math.min(50, tavernLevel * 3)}% recruit cost, +${(tavernLevel * 2)}% party stats
      </div>
      <div class="recruit-row">
        ${classes.map(cls => html`
          <button
            key=${cls}
            class="btn btn-recruit"
            disabled=${gold < recruitCost || isFull}
            onClick=${() => onRecruit(cls)}
          >
            ${CLASS_INFO[cls].name}
            <span class="recruit-sub">${CLASS_INFO[cls].sub}</span>
            <span class="btn-cost">${formatNumber(recruitCost)} gold</span>
          </button>
        `)}
      </div>
      ${party.length > 0 && html`
        <div class="party-roster" style=${{ flexDirection: 'column' }}>
          ${party.map((m, i) => {
            const tier = m.tier || 1;
            const tierData = CLASS_TIERS[tier] ? CLASS_TIERS[tier][m.classType] : null;
            const tierName = tierData ? tierData.name : CLASS_INFO[m.classType].name;
            const xpNeeded = engine._xpForLevel(m.level);
            const xpPct = xpNeeded > 0 ? Math.min(100, ((m.xp || 0) / xpNeeded) * 100) : 0;
            const canPromote = tier < maxTier;
            const canSpec = m.level >= 10 && !m.specialization;
            const specName = m.specialization && SPECIALIZATIONS[m.classType] ? SPECIALIZATIONS[m.classType][m.specialization].name : null;
            return html`
              <div key=${i} class="party-member">
                <span class="class-dot ${CLASS_INFO[m.classType].dot}"></span>
                <div class="member-details">
                  <div>
                    <span class="member-name">${tierName}</span>
                    <span class="member-level"> Lv.${m.level}</span>
                    ${tier > 1 && html`<span class="member-tier"> T${tier}</span>`}
                    ${specName && html`<span class="member-spec"> [${specName}]</span>`}
                  </div>
                  <div class="xp-bar">
                    <div class="xp-fill" style=${{ width: xpPct + '%' }}></div>
                  </div>
                  <div style=${{ fontSize: '0.65rem', color: '#666' }}>${formatNumber(m.xp || 0)}/${formatNumber(xpNeeded)} XP</div>
                </div>
                <div style=${{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                  ${canPromote && html`<button class="btn btn-promote" onClick=${() => onPromote(i)}>Promote</button>`}
                  ${canSpec && html`
                    <button class="btn btn-spec" onClick=${() => onSpecialize(i, 'a')}>${SPECIALIZATIONS[m.classType].a.name}</button>
                    <button class="btn btn-spec" onClick=${() => onSpecialize(i, 'b')}>${SPECIALIZATIONS[m.classType].b.name}</button>
                  `}
                  <button class="btn btn-dismiss" onClick=${() => onDismiss(i)}>X</button>
                </div>
              </div>
            `;
          })}
        </div>
      `}
    </div>
  `;
}

function PlayerStats({ stats }) {
  return html`
    <div class="card">
      <div class="card-title">Player Stats</div>
      <div class="stats-grid">
        <div class="stat-item">
          <span class="stat-label">HP</span>
          <span class="stat-val">${formatNumber(stats.totalHP)}</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">Damage</span>
          <span class="stat-val">${formatNumber(stats.totalDmg)}</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">Crit</span>
          <span class="stat-val">${(stats.totalCritChance * 100).toFixed(1)}%</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">Regen/s</span>
          <span class="stat-val">${formatNumber(stats.regenPerSec)}</span>
        </div>
      </div>
    </div>
  `;
}

function ToastContainer() {
  cleanupToasts();
  if (toasts.length === 0) return null;
  return html`
    <div class="toast-container">
      ${toasts.map(t => html`
        <div key=${t.id} class="toast toast-${t.type}">
          <div class="toast-title">${t.type}</div>
          <div>${t.message}</div>
        </div>
      `)}
    </div>
  `;
}

function SynergyCodex({ synergiesDiscovered }) {
  const [open, setOpen] = useState(false);
  const keys = Object.keys(SYNERGY_INFO);
  const discoveredCount = keys.filter(k => synergiesDiscovered[k]).length;
  return html`
    <div class="card">
      <div class="collapsible-header" onClick=${() => setOpen(!open)}>
        <div>
          <span class="card-title" style=${{ marginBottom: 0 }}>Synergy Codex</span>
          <span class="synergy-progress" style=${{ marginLeft: '8px' }}>${discoveredCount}/${keys.length} Discovered</span>
        </div>
        <span class="collapse-arrow ${open ? 'open' : ''}">></span>
      </div>
      ${open && html`
        <div class="synergy-list" style=${{ marginTop: '8px' }}>
          ${keys.map(k => {
            const info = SYNERGY_INFO[k];
            const found = synergiesDiscovered[k];
            return html`
              <div key=${k} class="synergy-entry ${found ? 'synergy-discovered' : 'synergy-hidden'}">
                <div>
                  <div class="synergy-name">${found ? info.name : '???'}</div>
                  <div class="synergy-desc">${found ? info.desc : info.hint}</div>
                </div>
                ${found && html`<span class="synergy-check">OK</span>`}
              </div>
            `;
          })}
        </div>
      `}
    </div>
  `;
}

function PotionPanel({ potions, potionEffects, alchemistLevel, maxPotions, onUsePotion, onChugAll }) {
  const brewInterval = 60 / (1 + alchemistLevel * 0.1);
  const brewRemaining = Math.max(0, Math.ceil(brewInterval - potions.brewTimer));
  const types = ['hp', 'damage', 'speed'];
  const dmgStacks = potionEffects.dmgBoostStacks || 0;
  const speedStacks = potionEffects.speedBoostStacks || 0;
  const dmgMult = dmgStacks > 0 ? engine._getPotionMultiplier(dmgStacks) : 0;
  const speedMult = speedStacks > 0 ? engine._getPotionMultiplier(speedStacks) : 0;
  const dmgIntensity = dmgStacks >= 5 ? 'potion-effect-high' : dmgStacks >= 3 ? 'potion-effect-3' : dmgStacks >= 2 ? 'potion-effect-2' : 'potion-effect-1';
  const speedIntensity = speedStacks >= 5 ? 'potion-effect-high' : speedStacks >= 3 ? 'potion-effect-3' : speedStacks >= 2 ? 'potion-effect-2' : 'potion-effect-1';
  const shieldCount = potionEffects.wipeShieldCount || 0;
  return html`
    <div class="card">
      <div class="card-title">Potions</div>
      <div class="potion-row">
        ${types.map(t => {
          const info = POTION_INFO[t];
          return html`
            <button
              key=${t}
              class="btn btn-potion ${info.css}"
              disabled=${potions[t] <= 0}
              onClick=${() => onUsePotion(t)}
            >
              ${info.name}
              <span class="potion-count">${potions[t]}/${maxPotions}</span>
              <span style=${{ display: 'block', fontSize: '0.65rem', marginTop: '2px' }}>${info.desc}</span>
            </button>
          `;
        })}
      </div>
      <div class="potion-row" style=${{ marginTop: '4px' }}>
        ${types.map(t => {
          const info = POTION_INFO[t];
          return html`
            <button
              key=${'chug-' + t}
              class="btn btn-potion ${info.css}"
              style=${{ fontSize: '0.7rem', padding: '4px 8px', opacity: 0.85 }}
              disabled=${potions[t] <= 1}
              onClick=${() => onChugAll(t)}
            >
              Chug All (${potions[t]})
            </button>
          `;
        })}
      </div>
      <div class="brew-timer">Next potion in ${brewRemaining}s</div>
      ${potionEffects.dmgBoostTimer > 0 && html`
        <div class="potion-effect ${dmgIntensity}">Damage Boost: x${formatNumber(1 + 0.5 * dmgMult)} (${dmgStacks} dose${dmgStacks !== 1 ? 's' : ''}) - ${Math.ceil(potionEffects.dmgBoostTimer)}s</div>
      `}
      ${potionEffects.speedBoostTimer > 0 && html`
        <div class="potion-effect ${speedIntensity}">Speed Boost: x${formatNumber(1 + 0.5 * speedMult)} (${speedStacks} dose${speedStacks !== 1 ? 's' : ''}) - ${Math.ceil(potionEffects.speedBoostTimer)}s</div>
      `}
      ${shieldCount > 0 && html`
        <div class="potion-effect ${shieldCount >= 5 ? 'potion-effect-high' : shieldCount >= 3 ? 'potion-effect-3' : 'potion-effect-1'}">Wipe Shield: ${shieldCount} charge${shieldCount !== 1 ? 's' : ''}</div>
      `}
    </div>
  `;
}

const PERM_UPGRADE_INFO = {
  startingGold: { name: 'Starting Gold', desc: 'Start each run with bonus gold', maxLevel: 5, cost: 5 },
  startingSpeed: { name: 'Starting Speed', desc: '+10% room clear speed per level', maxLevel: 5, cost: 8 },
  buildingMemory: { name: 'Building Memory', desc: 'Retain building levels after prestige', maxLevel: 3, cost: 15 },
  partyLoyalty: { name: 'Party Loyalty', desc: 'Retain party members after prestige', maxLevel: 2, cost: 20 },
  starDustMagnet: { name: 'Star Dust Magnet', desc: '+10% Star Dust gain per level', maxLevel: 5, cost: 10 },
};

function PrestigePanel({ state, onAscend }) {
  if (state.dungeon.maxFloor < CONFIG.prestige.unlockFloor) return null;
  const preview = engine.getPrestigePreview();
  if (!preview) return null;

  return html`
    <div class="card">
      <div class="card-title">Ascension</div>
      <div style=${{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
        <button class="btn btn-ascend" onClick=${onAscend}>
          Ascend
        </button>
        <div>
          <div class="prestige-preview">+${formatNumber(preview.gain)} Star Dust</div>
          <div class="prestige-efficiency">
            Prestige #${preview.recentCount + 1} today -- ${(preview.efficiency * 100).toFixed(0)}% efficiency
          </div>
        </div>
      </div>
    </div>
  `;
}

function PrestigeDialog({ state, onConfirm, onCancel }) {
  const preview = engine.getPrestigePreview();
  if (!preview) return null;
  const currentBonus = state.totalStarDust;
  const afterBonus = state.totalStarDust + preview.gain;

  return html`
    <div class="modal-overlay" onClick=${onCancel}>
      <div class="modal-content" onClick=${e => e.stopPropagation()}>
        <div class="modal-title">Ascend to the Stars?</div>

        <div class="modal-section">
          <div style=${{ textAlign: 'center', fontSize: '1.2rem', color: '#9b59b6', marginBottom: '8px' }}>
            +${formatNumber(preview.gain)} Star Dust
          </div>
          <div class="prestige-efficiency" style=${{ textAlign: 'center' }}>
            Prestige #${preview.recentCount + 1} today -- ${(preview.efficiency * 100).toFixed(0)}% efficiency
          </div>
        </div>

        <div class="modal-section">
          <div class="modal-section-title">What you will lose</div>
          <ul>
            <li>Gold, buildings, upgrades</li>
            <li>Party members, blessings, potions</li>
            <li>Floor progress (back to Floor 1)</li>
          </ul>
        </div>

        <div class="modal-section">
          <div class="modal-section-title">What you will keep</div>
          <ul>
            <li>Star Dust: ${formatNumber(state.starDust)} + ${formatNumber(preview.gain)} = ${formatNumber(state.starDust + preview.gain)}</li>
            <li>Prestige count: ${state.prestigeCount + 1}</li>
            <li>Permanent upgrades</li>
          </ul>
        </div>

        <div class="modal-section">
          <div class="modal-section-title">Permanent bonuses</div>
          <ul>
            <li>Now: +${(currentBonus * 2).toFixed(1)}% DMG/HP, +${currentBonus}% Gold</li>
            <li>After: +${(afterBonus * 2).toFixed(1)}% DMG/HP, +${afterBonus.toFixed(1)}% Gold</li>
          </ul>
        </div>

        <div class="modal-actions">
          <button class="btn btn-modal-cancel" onClick=${onCancel}>Cancel</button>
          <button class="btn btn-modal-confirm" onClick=${onConfirm}>Ascend</button>
        </div>
      </div>
    </div>
  `;
}

function StarDustShop({ state, onPurchase }) {
  const types = Object.keys(PERM_UPGRADE_INFO);
  return html`
    <div class="card">
      <div class="card-title">Star Dust Shop</div>
      <div class="shop-grid">
        ${types.map(type => {
          const info = PERM_UPGRADE_INFO[type];
          const level = state.permanentUpgrades[type] || 0;
          const maxed = level >= info.maxLevel;
          return html`
            <div key=${type} class="shop-item">
              <div class="shop-item-name">${info.name}</div>
              <div class="shop-item-desc">${info.desc}</div>
              ${maxed
                ? html`<div class="shop-item-maxed">MAX (Lv${level})</div>`
                : html`
                    <div class="shop-item-level">Level ${level}/${info.maxLevel}</div>
                    <button
                      class="btn btn-shop"
                      disabled=${state.starDust < info.cost}
                      onClick=${() => onPurchase(type)}
                    >
                      Buy (${info.cost} SD)
                    </button>
                  `
              }
            </div>
          `;
        })}
      </div>
    </div>
  `;
}

function PrestigeStats({ state }) {
  const [open, setOpen] = useState(false);
  return html`
    <div class="card">
      <div class="collapsible-header" onClick=${() => setOpen(!open)}>
        <span class="card-title" style=${{ marginBottom: 0 }}>Prestige Stats</span>
        <span class="collapse-arrow ${open ? 'open' : ''}">></span>
      </div>
      ${open && html`
        <div style=${{ marginTop: '8px' }}>
          <div class="stats-grid">
            <div class="stat-item">
              <span class="stat-label">Prestiges</span>
              <span class="stat-val">${state.prestigeCount}</span>
            </div>
            <div class="stat-item">
              <span class="stat-label">Star Dust</span>
              <span class="stat-val" style=${{ color: '#9b59b6' }}>${formatNumber(state.starDust)}</span>
            </div>
            <div class="stat-item">
              <span class="stat-label">Total SD Earned</span>
              <span class="stat-val" style=${{ color: '#9b59b6' }}>${formatNumber(state.totalStarDust)}</span>
            </div>
            <div class="stat-item">
              <span class="stat-label">Best Floor</span>
              <span class="stat-val">${state.bestMaxFloor || 0}</span>
            </div>
          </div>
          <div style=${{ marginTop: '8px', fontSize: '0.8rem', color: '#888' }}>
            Passive: +${(state.totalStarDust * 2).toFixed(1)}% DMG/HP, +${(state.totalStarDust * 1).toFixed(1)}% Gold
          </div>
        </div>
      `}
    </div>
  `;
}

function SpeedIndicator({ state }) {
  if (!state.runTimings || state.runTimings.length < 2) return null;
  const current = state.runTimings.find(r => r.prestigeNumber === state.prestigeCount);
  const first = state.runTimings[0];
  if (!current || !first || first.prestigeNumber === state.prestigeCount) return null;

  // find the highest milestone both runs have reached
  const milestones = [50, 40, 30, 20, 10];
  for (const f of milestones) {
    if (current.timestamps[f] && first.timestamps[f]) {
      const ratio = first.timestamps[f] / current.timestamps[f];
      if (ratio > 1.05) {
        return html`<div class="speed-indicator speed-faster">${ratio.toFixed(1)}x faster to Floor ${f} than Run #1</div>`;
      } else if (ratio < 0.95) {
        return html`<div class="speed-indicator speed-slower">${(1/ratio).toFixed(1)}x slower to Floor ${f} than Run #1</div>`;
      }
      return html`<div class="speed-indicator">Same pace as Run #1 to Floor ${f}</div>`;
    }
  }
  return null;
}

const GUILD_RANKS = [
  { name: 'Novice', threshold: 0, perk: 'None' },
  { name: 'Apprentice', threshold: 10, perk: '+5% gold income' },
  { name: 'Journeyman', threshold: 25, perk: '+1 max potion each' },
  { name: 'Expert', threshold: 50, perk: '+10% crit chance' },
  { name: 'Master', threshold: 100, perk: '-10% room time' },
  { name: 'Grandmaster', threshold: 200, perk: '+25% Star Dust gain' },
];

const GUILD_UPGRADE_INFO = {
  xpBoost: { name: 'XP Boost', desc: '+5% party XP/level', costs: [5, 10, 20, 40] },
  lootLuck: { name: 'Loot Luck', desc: '+10% loot chance/level', costs: [3, 8, 15, 30] },
  roomSpeed: { name: 'Room Speed', desc: '+5% dungeon speed/level', costs: [5, 12, 25] },
  partySizeLimit: { name: 'Party Size', desc: '+1 max party/level', costs: [10, 25, 50] },
};

function FormationEditor({ party, formation, onToggle, onSavePreset, onLoadPreset, presets }) {
  if (party.length === 0) return null;
  const frontMembers = [];
  const backMembers = [];
  const unassigned = [];

  for (let i = 0; i < party.length; i++) {
    if (formation.front.includes(i)) frontMembers.push(i);
    else if (formation.back.includes(i)) backMembers.push(i);
    else unassigned.push(i);
  }

  const renderMember = (idx, row) => {
    const m = party[idx];
    const info = CLASS_INFO[m.classType];
    return html`
      <div
        key=${idx}
        class="formation-member ${row}"
        onClick=${() => onToggle(idx)}
        title="Click to move to ${row === 'front' ? 'back' : 'front'} row"
      >
        <span class="class-dot ${info.dot}"></span>
        ${info.name}
      </div>
    `;
  };

  return html`
    <div class="card">
      <div class="card-title">Formation</div>
      <div class="formation-grid">
        <div class="formation-row">
          <span class="formation-row-label">Front</span>
          ${frontMembers.map(i => renderMember(i, 'front'))}
          ${frontMembers.length === 0 && html`<span style=${{ color: '#555', fontSize: '0.8rem' }}>Empty</span>`}
          <span class="formation-row-info">+30% DMG, takes 60% hits</span>
        </div>
        <div class="formation-row">
          <span class="formation-row-label">Back</span>
          ${backMembers.map(i => renderMember(i, 'back'))}
          ${backMembers.length === 0 && html`<span style=${{ color: '#555', fontSize: '0.8rem' }}>Empty</span>`}
          <span class="formation-row-info">+20% specials, takes 40% hits</span>
        </div>
        ${unassigned.length > 0 && html`
          <div class="formation-row">
            <span class="formation-row-label">Unset</span>
            ${unassigned.map(i => renderMember(i, 'none'))}
          </div>
        `}
      </div>
      <div class="preset-row">
        ${[0, 1, 2].map(slot => html`
          <button key=${'s' + slot} class="btn btn-preset" onClick=${() => onSavePreset(slot)}>Save ${slot + 1}</button>
          <button key=${'l' + slot} class="btn btn-preset" disabled=${!presets[slot]} onClick=${() => onLoadPreset(slot)}>Load ${slot + 1}</button>
        `)}
      </div>
    </div>
  `;
}

function GuildRankPanel({ totalBossKills, guildRank, effectiveBossKills }) {
  const current = GUILD_RANKS[guildRank] || GUILD_RANKS[0];
  const next = guildRank < GUILD_RANKS.length - 1 ? GUILD_RANKS[guildRank + 1] : null;
  const displayKills = effectiveBossKills || totalBossKills;
  const progressPct = next ? Math.min(100, (displayKills / next.threshold) * 100) : 100;

  return html`
    <div class="card">
      <div class="card-title">Guild Rank</div>
      <div style=${{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <span class="rank-badge rank-${guildRank}">${current.name}</span>
        ${next && html`
          <span style=${{ fontSize: '0.8rem', color: '#888' }}>${displayKills}/${next.threshold} boss kills${displayKills > totalBossKills ? ' (effective)' : ''}</span>
        `}
        ${!next && html`
          <span style=${{ fontSize: '0.8rem', color: '#ffd700' }}>MAX RANK</span>
        `}
      </div>
      ${next && html`
        <div class="rank-progress">
          <div class="rank-progress-fill" style=${{ width: progressPct + '%', background: '#9b59b6' }}></div>
        </div>
      `}
      <div class="guild-perk-list">
        ${GUILD_RANKS.slice(1).map((r, i) => {
          const unlocked = guildRank >= i + 1;
          return html`
            <div key=${i} class="guild-perk ${unlocked ? 'guild-perk-unlocked' : 'guild-perk-locked'}">
              <span>${unlocked ? r.name : '???'}</span>
              <span>${unlocked ? r.perk : r.threshold + ' kills'}</span>
            </div>
          `;
        })}
      </div>
    </div>
  `;
}

function GuildUpgradesPanel({ gems, guildUpgrades, onPurchase, guildHallLevel }) {
  const types = Object.keys(GUILD_UPGRADE_INFO);
  const ghDiscount = 1 - Math.min((guildHallLevel || 0) * 0.02, 0.4);
  return html`
    <div class="card">
      <div class="card-title">Guild Upgrades${ghDiscount < 1 ? ' (-' + Math.round((1 - ghDiscount) * 100) + '% discount)' : ''}</div>
      <div class="guild-upgrade-grid">
        ${types.map(type => {
          const info = GUILD_UPGRADE_INFO[type];
          const level = guildUpgrades[type] || 0;
          const maxed = level >= info.costs.length;
          const cost = maxed ? 0 : Math.ceil(info.costs[level] * ghDiscount);
          return html`
            <div key=${type} class="guild-upgrade-item">
              <div class="guild-upgrade-name">${info.name}</div>
              <div class="guild-upgrade-desc">${info.desc}</div>
              ${maxed
                ? html`<div class="guild-upgrade-level" style=${{ color: '#66bb6a' }}>MAX (Lv${level})</div>`
                : html`
                    <div class="guild-upgrade-level">Level ${level}/${info.costs.length}</div>
                    <button
                      class="btn btn-guild-buy"
                      disabled=${gems < cost}
                      onClick=${() => onPurchase(type)}
                    >
                      Buy (${cost} gems)
                    </button>
                  `
              }
            </div>
          `;
        })}
      </div>
    </div>
  `;
}

function EquipmentDetailPanel({ slot, info, level, cost, gold, onUpgrade, state }) {
  const [showDetail, setShowDetail] = useState(false);
  const canAfford = gold >= cost;
  const stats = engine._calculatePlayerStats();
  const c = CONFIG.combat;

  let breakdown = [];
  if (slot === 'weapon') {
    breakdown = [
      { label: 'Base Damage', value: formatNumber(c.basePlayerDmg) },
      { label: 'Weapon Bonus', value: '+' + (state.upgrades.weapon.level * 15) + '%' },
      { label: 'Blacksmith Bonus', value: '+' + (state.buildings.blacksmith.level * 5) + '%' },
      { label: 'Attack Blessing', value: state.blessings.attackBoost > 0 ? 'T' + state.blessings.attackBoost : '-' },
      { label: 'Star Dust Bonus', value: '+' + (state.totalStarDust * 2) + '%' },
    ];
    if (state.potionEffects && state.potionEffects.dmgBoostTimer > 0) {
      const stacks = state.potionEffects.dmgBoostStacks || 1;
      const mult = engine._getPotionMultiplier(stacks);
      breakdown.push({ label: 'Damage Potion (' + stacks + 'x)', value: '+' + Math.round(50 * mult) + '%' });
    }
    let partyDmg = 0;
    for (const m of state.party) {
      const cl = CONFIG.party.classes[m.classType];
      if (cl) partyDmg += c.basePlayerDmg * cl.dmgMult * 0.5;
    }
    breakdown.push({ label: 'Party Damage', value: '+' + formatNumber(partyDmg) });
    breakdown.push({ label: 'Total Damage', value: formatNumber(stats.totalDmg), total: true });
  } else {
    breakdown = [
      { label: 'Base HP', value: formatNumber(c.basePlayerHP) },
      { label: 'Armor Bonus', value: '+' + (state.upgrades.armor.level * 15) + '%' },
      { label: 'Alchemist Bonus', value: '+' + (state.buildings.alchemist.level * 3) + '%' },
      { label: 'Defense Blessing', value: state.blessings.defenseBoost > 0 ? 'T' + state.blessings.defenseBoost : '-' },
      { label: 'Star Dust Bonus', value: '+' + (state.totalStarDust * 2) + '%' },
    ];
    let partyHP = 0;
    for (const m of state.party) {
      const cl = CONFIG.party.classes[m.classType];
      if (cl) partyHP += c.basePlayerHP * cl.hpMult * 0.5;
    }
    breakdown.push({ label: 'Party HP', value: '+' + formatNumber(partyHP) });
    breakdown.push({ label: 'Total HP', value: formatNumber(stats.totalHP), total: true });
  }

  return html`
    <div class="card">
      <div class="upgrade-panel">
        <div class="upgrade-info">
          <h3>${info.name}</h3>
          <span class="upgrade-level">Level ${level}</span>
          <div class="upgrade-desc">${info.desc}</div>
          <div class="detail-toggle" onClick=${() => setShowDetail(!showDetail)}>
            ${showDetail ? 'Hide details' : 'Show details'}
          </div>
        </div>
        <button
          class="btn btn-upgrade"
          disabled=${!canAfford}
          onClick=${() => onUpgrade(slot)}
        >
          Upgrade
          <span class="btn-cost">${formatNumber(cost)} gold</span>
        </button>
      </div>
      ${showDetail && html`
        <div class="stat-breakdown">
          ${breakdown.map((row, i) => html`
            <div key=${i} class="stat-row ${row.total ? 'stat-row-total' : ''}">
              <span class="stat-row-label">${row.label}</span>
              <span class="stat-row-value">${row.value}</span>
            </div>
          `)}
        </div>
      `}
    </div>
  `;
}

const RARITY_ORDER = ['mythic', 'legendary', 'epic', 'rare', 'uncommon', 'common'];
const RARITY_TOTALS = {};
if (ITEMS_BY_RARITY) {
  for (const r of RARITY_ORDER) RARITY_TOTALS[r] = (ITEMS_BY_RARITY[r] || []).length;
}

function CollectionCodex({ itemCollection, itemCollectionCount, essenceFromDuplicates }) {
  const [open, setOpen] = useState(false);
  const [expandedRarity, setExpandedRarity] = useState(null);
  const mf = engine.getMagicFind();

  const countByRarity = {};
  for (const r of RARITY_ORDER) countByRarity[r] = 0;
  for (const idStr of Object.keys(itemCollection)) {
    const item = ITEM_CATALOG[parseInt(idStr)];
    if (item) countByRarity[item.rarity] = (countByRarity[item.rarity] || 0) + 1;
  }

  return html`
    <div class="card">
      <div class="collapsible-header" onClick=${() => setOpen(!open)}>
        <div>
          <span class="card-title" style=${{ marginBottom: 0 }}>Collection Codex</span>
          <span style=${{ marginLeft: '8px', fontSize: '0.8rem', color: '#888' }}>${itemCollectionCount}/1000</span>
        </div>
        <span class="collapse-arrow ${open ? 'open' : ''}">></span>
      </div>
      ${open && html`
        <div style=${{ marginTop: '8px' }}>
          <div style=${{ fontSize: '0.8rem', color: '#888', marginBottom: '8px' }}>
            Magic Find: ${mf.effective.toFixed(1)}% (${mf.raw.toFixed(1)}% raw)
            ${essenceFromDuplicates > 0 ? ' | Essence: ' + formatNumber(essenceFromDuplicates) : ''}
          </div>
          ${RARITY_ORDER.map(r => {
            const found = countByRarity[r] || 0;
            const total = RARITY_TOTALS[r] || 0;
            const pct = total > 0 ? (found / total) * 100 : 0;
            const isExpanded = expandedRarity === r;
            return html`
              <div key=${r}>
                <div class="collection-rarity-row" onClick=${() => setExpandedRarity(isExpanded ? null : r)}>
                  <span class="rarity-${r}" style=${{ fontWeight: 'bold' }}>${r.charAt(0).toUpperCase() + r.slice(1)}</span>
                  <span>
                    ${found}/${total}
                    <span class="collection-progress-bar">
                      <span class="collection-progress-fill rarity-${r}" style=${{ width: pct + '%', background: 'currentColor' }}></span>
                    </span>
                  </span>
                </div>
                ${isExpanded && html`
                  <div style=${{ maxHeight: '200px', overflowY: 'auto' }}>
                    ${(ITEMS_BY_RARITY[r] || []).map(item => {
                      const found = !!itemCollection[item.id];
                      return html`
                        <div key=${item.id} class="collection-item ${found ? 'collection-item-found' : 'collection-item-hidden'}">
                          ${found ? html`
                            <span class="rarity-${r}">${item.name}</span>
                            <span style=${{ color: '#666' }}> +${item.bonus.value}% ${item.bonus.type}</span>
                          ` : '???'}
                        </div>
                      `;
                    })}
                  </div>
                `}
              </div>
            `;
          })}
        </div>
      `}
    </div>
  `;
}

function GuildMissionsPanel({ guildMissions, gold, onAccept, onAbandon, onRefresh, guildHallLevel }) {
  if (guildHallLevel < 2) return null;
  const [open, setOpen] = useState(false);
  const active = guildMissions.active;
  const progress = guildMissions.progress || {};

  const getProgressText = () => {
    if (!active) return '';
    if (active.type === 'rooms') return progress.rooms + '/' + active.target + ' rooms';
    if (active.type === 'bossKills') return progress.bossKills + '/' + active.target + ' bosses';
    if (active.type === 'goldConverted') return formatNumber(progress.goldConverted || 0) + '/' + formatNumber(active.target) + ' gold';
    if (active.type === 'floorReached') return 'Floor ' + (engine.state.dungeon.currentFloor) + '/' + active.target;
    if (active.type === 'partyLevels') return (progress.partyLevels || 0) + '/' + active.target + ' levels';
    if (active.type === 'faithGained') return formatNumber(progress.faithGained || 0) + '/' + formatNumber(active.target) + ' faith';
    if (active.type === 'itemsFound') return (progress.itemsFound || 0) + '/' + active.target + ' items';
    if (active.type === 'grand') return (progress.rooms || 0) + '/' + active.target + ' rooms, ' + (progress.bossKills || 0) + '/' + active.bossTarget + ' bosses';
    return '';
  };

  const rewardText = (reward) => {
    const parts = [];
    if (reward.gems) parts.push(reward.gems + ' gems');
    if (reward.faith) parts.push(formatNumber(reward.faith) + ' faith');
    if (reward.essence) parts.push(reward.essence + ' essence');
    return parts.join(', ');
  };

  return html`
    <div class="card">
      <div class="collapsible-header" onClick=${() => setOpen(!open)}>
        <div>
          <span class="card-title" style=${{ marginBottom: 0 }}>Guild Missions</span>
          <span style=${{ marginLeft: '8px', fontSize: '0.8rem', color: '#888' }}>${guildMissions.completed} completed</span>
        </div>
        <span class="collapse-arrow ${open ? 'open' : ''}">></span>
      </div>
      ${open && html`
        <div style=${{ marginTop: '8px' }}>
          ${active && html`
            <div class="mission-card">
              <div class="mission-name">Active: ${active.name}</div>
              <div class="mission-desc">${active.desc}</div>
              <div class="mission-progress-text">${getProgressText()}</div>
              <div class="mission-reward">Reward: ${rewardText(active.reward)}</div>
              <button class="btn btn-mission-abandon" onClick=${onAbandon}>Abandon</button>
            </div>
          `}
          ${!active && html`
            <div>
              ${guildMissions.available.length === 0 && html`
                <button class="btn btn-mission" onClick=${onRefresh}>Refresh Missions</button>
              `}
              ${guildMissions.available.map((m, i) => html`
                <div key=${i} class="mission-card">
                  <div class="mission-name">${m.name}</div>
                  <div class="mission-desc">${m.desc}</div>
                  <div class="mission-reward">Reward: ${rewardText(m.reward)}</div>
                  <button
                    class="btn btn-mission"
                    disabled=${gold < m.goldCost}
                    onClick=${() => onAccept(i)}
                  >
                    Accept (${formatNumber(m.goldCost)} gold)
                  </button>
                </div>
              `)}
            </div>
          `}
        </div>
      `}
    </div>
  `;
}

function EssenceForgePanel({ essence, gems, alchemistLevel, onReroll, onTransmute, onEnhance }) {
  if (alchemistLevel < 5) return null;
  const [open, setOpen] = useState(false);
  const [rerollRarity, setRerollRarity] = useState('rare');
  const rarities = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];

  return html`
    <div class="card">
      <div class="collapsible-header" onClick=${() => setOpen(!open)}>
        <div>
          <span class="card-title" style=${{ marginBottom: 0 }}>Essence Forge</span>
          <span class="essence-value" style=${{ marginLeft: '8px', fontSize: '0.8rem' }}>${formatNumber(essence)} essence</span>
        </div>
        <span class="collapse-arrow ${open ? 'open' : ''}">></span>
      </div>
      ${open && html`
        <div class="forge-grid">
          <div class="forge-item">
            <div class="forge-name">${FORGE_RECIPES[0].name}</div>
            <div class="forge-desc">${FORGE_RECIPES[0].desc}</div>
            <div class="forge-cost">${FORGE_RECIPES[0].essenceCost} essence</div>
            <div style=${{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '4px' }}>
              ${rarities.map(r => html`
                <button key=${r}
                  class="btn btn-forge ${rerollRarity === r ? 'active' : ''}"
                  style=${{ fontSize: '0.65rem', padding: '2px 4px', background: rerollRarity === r ? '#6a1b9a' : undefined }}
                  onClick=${() => setRerollRarity(r)}
                >${r.charAt(0).toUpperCase()}</button>
              `)}
            </div>
            <button class="btn btn-forge" disabled=${essence < 25} onClick=${() => onReroll(rerollRarity)}>
              Reroll (${rerollRarity})
            </button>
          </div>
          <div class="forge-item">
            <div class="forge-name">${FORGE_RECIPES[1].name}</div>
            <div class="forge-desc">${FORGE_RECIPES[1].desc}</div>
            <div class="forge-cost">${FORGE_RECIPES[1].essenceCost} essence</div>
            <button class="btn btn-forge" disabled=${essence < 100} onClick=${onTransmute}>Transmute</button>
          </div>
          <div class="forge-item">
            <div class="forge-name">${FORGE_RECIPES[2].name}</div>
            <div class="forge-desc">${FORGE_RECIPES[2].desc}</div>
            <div class="forge-cost">${FORGE_RECIPES[2].essenceCost} essence + ${FORGE_RECIPES[2].gemCost} gem</div>
            <button class="btn btn-forge" disabled=${essence < 50 || gems < 1} onClick=${onEnhance}>Enhance</button>
          </div>
        </div>
      `}
    </div>
  `;
}

function BlessingCombosPanel({ activeCombos }) {
  return html`
    <div class="combo-row">
      ${BLESSING_COMBOS.map(combo => {
        const isActive = activeCombos && activeCombos.includes(combo.id);
        return html`
          <span key=${combo.id} class="combo-badge ${isActive ? 'combo-active' : 'combo-inactive'}" title=${combo.desc + ': ' + combo.effectDesc}>
            ${combo.name} ${isActive ? '(' + combo.effectDesc + ')' : ''}
          </span>
        `;
      })}
    </div>
  `;
}

function App() {
  const [tick, setTick] = useState(0);
  const [lastSaveTime, setLastSaveTime] = useState(null);
  const [showWelcomeBack, setShowWelcomeBack] = useState(offlineRewards !== null);
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState(gameSettings);
  const frameRef = useRef(null);
  const lastFrameRef = useRef(performance.now());
  const accumulatorRef = useRef(0);
  const saveTimerRef = useRef(0);

  const doSave = useCallback(() => {
    saveGame(engine);
    setLastSaveTime(Date.now());
  }, []);

  const doReset = useCallback(() => {
    if (confirm('Are you sure you want to reset? All progress will be lost.')) {
      localStorage.removeItem(SAVE_KEY);
      engine._initState();
      engine.rng = new SeededRNG(42);
      engine.elapsedSeconds = 0;
      combatLog.length = 0;
      lastFloor = 1;
      lastDeaths = 0;
      lastBossKills = 0;
      lastKills = 0;
      setLastSaveTime(null);
      accumulatorRef.current = 0;
      lastFrameRef.current = performance.now();
      saveTimerRef.current = 0;
    }
  }, []);

  const handleBuildingUpgrade = useCallback((name) => {
    if (engine.upgradeBuilding(name)) soundEngine.play('upgrade');
  }, []);

  const handleEquipmentUpgrade = useCallback((slot) => {
    if (engine.upgradeEquipment(slot)) soundEngine.play('upgrade');
  }, []);

  const handleConvertFaith = useCallback((amount) => {
    engine.convertToFaith(amount);
  }, []);

  const handleActivateBlessing = useCallback((type) => {
    if (engine.activateBlessing(type)) {
      const tier = engine.state.blessings[type];
      soundEngine.play('upgrade');
      addToast('achievement', type.replace(/([A-Z])/g, ' $1').trim() + ' upgraded to Tier ' + tier + '!');
    }
  }, []);

  const handleToggleDevotion = useCallback((type) => {
    if (engine.toggleDevotion(type)) {
      const info = DEVOTION_INFO[type];
      const active = engine.state.devotions[type];
      addToast('achievement', info.name + (active ? ' activated' : ' deactivated'));
    }
  }, []);

  const handlePurchaseRelic = useCallback((type) => {
    if (engine.purchaseRelic(type)) {
      const info = RELIC_INFO[type];
      soundEngine.play('upgrade');
      addToast('achievement', info.name + ' Lv' + engine.state.relics[type] + ' acquired!');
    }
  }, []);

  const handleRecruit = useCallback((classType) => {
    engine.recruitPartyMember(classType);
  }, []);

  const handleDismiss = useCallback((index) => {
    const m = engine.state.party[index];
    if (!m) return;
    const tierData = CLASS_TIERS[m.tier || 1] ? CLASS_TIERS[m.tier || 1][m.classType] : null;
    const name = tierData ? tierData.name : CLASS_INFO[m.classType].name;
    if (confirm('Dismiss ' + name + ' Lv.' + m.level + '? This frees a party slot but the member is lost.')) {
      engine.dismissPartyMember(index);
      addToast('achievement', name + ' dismissed');
    }
  }, []);

  const handlePromote = useCallback((index) => {
    if (engine.promoteMember(index)) {
      const m = engine.state.party[index];
      const tierData = CLASS_TIERS[m.tier] ? CLASS_TIERS[m.tier][m.classType] : null;
      const name = tierData ? tierData.name : m.classType;
      soundEngine.play('upgrade');
      addToast('achievement', 'Promoted to ' + name + '!');
    }
  }, []);

  const handleSpecialize = useCallback((index, choice) => {
    const m = engine.state.party[index];
    if (!m) return;
    const specInfo = SPECIALIZATIONS[m.classType][choice];
    if (confirm('Specialize as ' + specInfo.name + '? (' + specInfo.desc + ') This is permanent.')) {
      if (engine.specializeMember(index, choice)) {
        soundEngine.play('milestone');
        addToast('synergy', 'Specialized as ' + specInfo.name + '!');
      }
    }
  }, []);

  const handleUsePotion = useCallback((type) => {
    if (engine.usePotion(type)) {
      const pe = engine.state.potionEffects;
      let extra = '';
      if (type === 'damage' && pe.dmgBoostStacks > 1) {
        extra = ' (x' + formatNumber(1 + 0.5 * engine._getPotionMultiplier(pe.dmgBoostStacks)) + ' total)';
      } else if (type === 'speed' && pe.speedBoostStacks > 1) {
        extra = ' (x' + formatNumber(1 + 0.5 * engine._getPotionMultiplier(pe.speedBoostStacks)) + ' total)';
      } else if (type === 'hp' && pe.wipeShieldCount > 1) {
        extra = ' (' + pe.wipeShieldCount + ' charges)';
      }
      addToast('potion', 'Used ' + POTION_INFO[type].name + '!' + extra);
    }
  }, []);

  const handleChugAll = useCallback((type) => {
    const count = engine.useAllPotions(type);
    if (count > 0) {
      const pe = engine.state.potionEffects;
      let extra = '';
      if (type === 'damage' && pe.dmgBoostStacks > 0) {
        extra = ' - x' + formatNumber(1 + 0.5 * engine._getPotionMultiplier(pe.dmgBoostStacks)) + ' damage';
      } else if (type === 'speed' && pe.speedBoostStacks > 0) {
        extra = ' - x' + formatNumber(1 + 0.5 * engine._getPotionMultiplier(pe.speedBoostStacks)) + ' speed';
      } else if (type === 'hp') {
        extra = ' - ' + pe.wipeShieldCount + ' shield charges';
      }
      addToast('potion', 'Chugged ' + count + ' ' + POTION_INFO[type].name + 's!' + extra);
    }
  }, []);

  const [showPrestigeDialog, setShowPrestigeDialog] = useState(false);

  const handlePrestige = useCallback(() => {
    const result = engine.triggerPrestige();
    if (result) {
      soundEngine.play('prestige');
      addToast('achievement', 'Ascended! +' + formatNumber(result.starDustGained) + ' Star Dust');
      combatLog.length = 0;
      lastFloor = 1;
      lastDeaths = engine.state.totalDeaths;
      lastBossKills = engine.state.totalBossKills;
      lastKills = engine.state.totalKills;
      saveGame(engine);
      setLastSaveTime(Date.now());
      accumulatorRef.current = 0;
      lastFrameRef.current = performance.now();
      saveTimerRef.current = 0;
    }
    setShowPrestigeDialog(false);
  }, []);

  const handlePurchaseUpgrade = useCallback((type) => {
    if (engine.purchasePermanentUpgrade(type)) {
      addToast('achievement', 'Purchased ' + PERM_UPGRADE_INFO[type].name + '!');
    }
  }, []);

  const handleToggleFormation = useCallback((idx) => {
    const f = engine.state.formation;
    if (f.front.includes(idx)) {
      f.front = f.front.filter(i => i !== idx);
      f.back.push(idx);
    } else if (f.back.includes(idx)) {
      f.back = f.back.filter(i => i !== idx);
      f.front.push(idx);
    } else {
      f.front.push(idx);
    }
  }, []);

  const handleSavePreset = useCallback((slot) => {
    engine.saveFormationPreset(slot);
    addToast('achievement', 'Formation preset ' + (slot + 1) + ' saved!');
  }, []);

  const handleLoadPreset = useCallback((slot) => {
    if (engine.loadFormationPreset(slot)) {
      addToast('achievement', 'Formation preset ' + (slot + 1) + ' loaded!');
    }
  }, []);

  const handleGuildUpgrade = useCallback((type) => {
    if (engine.purchaseGuildUpgrade(type)) {
      soundEngine.play('upgrade');
      addToast('achievement', 'Guild upgrade: ' + GUILD_UPGRADE_INFO[type].name + '!');
    }
  }, []);

  const handleAcceptMission = useCallback((index) => {
    if (engine.acceptMission(index)) {
      const m = engine.state.guildMissions.active;
      addToast('achievement', 'Mission accepted: ' + m.name);
    }
  }, []);

  const handleAbandonMission = useCallback(() => {
    if (confirm('Abandon current mission? Gold cost is not refunded.')) {
      if (engine.abandonMission()) {
        addToast('achievement', 'Mission abandoned');
      }
    }
  }, []);

  const handleRefreshMissions = useCallback(() => {
    engine.refreshMissions();
  }, []);

  const handleForgeReroll = useCallback((rarity) => {
    const result = engine.forgeReroll(rarity);
    if (result) {
      if (result.isDuplicate) {
        addToast('item-' + result.item.rarity, 'Rerolled: ' + result.item.name + ' (duplicate)');
      } else {
        addToast('item-' + result.item.rarity, 'Rerolled: ' + result.item.name + ' -- NEW!');
      }
    }
  }, []);

  const handleForgeTransmute = useCallback(() => {
    if (engine.forgeTransmute()) {
      addToast('achievement', 'Transmuted 100 essence into 1 gem!');
    }
  }, []);

  const handleForgeEnhance = useCallback(() => {
    const result = engine.forgeEnhance();
    if (result && result.success) {
      const item = typeof ITEM_CATALOG !== 'undefined' ? ITEM_CATALOG[result.itemId] : null;
      addToast('achievement', 'Enhanced ' + (item ? item.name : 'item') + ' -- bonus doubled!');
    } else if (result) {
      addToast('boss', 'Enhancement failed! Materials consumed.');
    }
  }, []);

  const handleCollectOffline = useCallback(() => {
    setShowWelcomeBack(false);
    offlineRewards = null;
    saveGame(engine);
    setLastSaveTime(Date.now());
  }, []);

  const handleToggleSound = useCallback(() => {
    setSettings(prev => {
      const next = { ...prev, soundEnabled: !prev.soundEnabled };
      soundEngine.enabled = next.soundEnabled;
      saveSettings(next);
      return next;
    });
  }, []);

  const handleChangeVolume = useCallback((vol) => {
    setSettings(prev => {
      const next = { ...prev, volume: vol };
      soundEngine.volume = vol / 100;
      saveSettings(next);
      return next;
    });
  }, []);

  const handleChangeSpeed = useCallback((speed) => {
    setSettings(prev => {
      const next = { ...prev, gameSpeed: speed };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleExport = useCallback(() => {
    const save = {
      version: SAVE_VERSION,
      state: engine.getState(),
      elapsed: engine.elapsedSeconds,
      rngSeed: engine.rng.seed,
      timestamp: Date.now(),
    };
    return btoa(JSON.stringify(save));
  }, []);

  const handleImport = useCallback((text) => {
    try {
      let save = JSON.parse(atob(text));
      if (!save || !save.version || !save.state) return false;
      if (save.version < SAVE_VERSION) save = migrateSave(save);
      if (save.version !== SAVE_VERSION) return false;
      engine.loadState(save.state);
      engine.elapsedSeconds = save.elapsed;
      engine.rng.seed = save.rngSeed;
      saveGame(engine);
      setLastSaveTime(Date.now());
      combatLog.length = 0;
      return true;
    } catch (e) {
      return false;
    }
  }, []);

  useEffect(() => {
    function gameLoop(currentTime) {
      const dt = (currentTime - lastFrameRef.current) / 1000;
      lastFrameRef.current = currentTime;

      // cap delta to avoid spiral on tab switch
      const clampedDt = Math.min(dt, 2);
      accumulatorRef.current += clampedDt * (settings.gameSpeed || 1);

      const prevBossKills = engine.state.totalBossKills;
      const prevMaxFloor = engine.state.dungeon.maxFloor;
      const prevDeaths = engine.state.totalDeaths;

      while (accumulatorRef.current >= 1) {
        const events = engine.tick(1);
        accumulatorRef.current -= 1;
        saveTimerRef.current += 1;

        // fire toasts for events
        for (const m of events.milestones) {
          const buildingName = m.replace('Unlock', '');
          const bInfo = BUILDING_INFO[buildingName];
          addToast('milestone', (bInfo ? bInfo.name : buildingName) + ' unlocked!');
          soundEngine.play('milestone');
        }
        for (const syn of events.synergies) {
          const sInfo = SYNERGY_INFO[syn];
          addToast('synergy', (sInfo ? sInfo.name : syn) + ' discovered!');
          soundEngine.play('milestone');
        }
        if (events.potionBrewed) {
          addToast('potion', POTION_INFO[events.potionBrewed].name + ' brewed!');
        }
        if (events.devotionDeactivated) {
          const dInfo = DEVOTION_INFO[events.devotionDeactivated];
          if (dInfo) addToast('boss', dInfo.name + ' deactivated -- out of faith!');
        }
        if (events.rankUp) {
          const rankInfo = GUILD_RANKS[events.rankUp];
          if (rankInfo) addToast('achievement', 'Guild rank up: ' + rankInfo.name + '!');
        }
        if (events.missionComplete) {
          addToast('achievement', 'Mission complete: ' + events.missionComplete + '!');
          soundEngine.play('milestone');
        }
        if (events.newCombos && events.newCombos.length > 0) {
          for (const combo of events.newCombos) {
            addToast('synergy', 'Blessing Combo: ' + combo.name + ' (' + combo.effectDesc + ')');
            soundEngine.play('milestone');
          }
        }
      }

      // toasts for combat events
      if (engine.state.totalBossKills > prevBossKills) {
        const bonusGemMsg = engine.lastRunResult && engine.lastRunResult.bonusGem ? ' (+1 Sacred Wealth bonus!)' : '';
        addToast('boss', 'Boss defeated! +' + CONFIG.economy.gemPerBoss + ' Gem' + bonusGemMsg);
        soundEngine.play('bossKill');
      }
      if (engine.state.dungeon.maxFloor > prevMaxFloor) {
        addToast('achievement', 'New record: Floor ' + engine.state.dungeon.maxFloor + '!');
      }
      if (engine.lastRunResult && engine.lastRunResult.lootDropped) {
        addToast('loot', 'Loot! +' + formatNumber(engine.lastRunResult.lootGold) + ' bonus gold');
        soundEngine.play('loot');
      }
      if (engine.state.totalDeaths > prevDeaths) {
        soundEngine.play('wipe');
      }
      // item drop toast
      if (engine.lastRunResult && engine.lastRunResult.itemDrop) {
        const drop = engine.lastRunResult.itemDrop;
        const essenceByRarity = { common: 1, uncommon: 2, rare: 5, epic: 10, legendary: 25, mythic: 100 };
        const msg = drop.isDuplicate
          ? drop.item.name + ' (duplicate +' + (essenceByRarity[drop.item.rarity] || 1) + ' Essence)'
          : drop.item.name + ' -- NEW!';
        addToast('item-' + drop.item.rarity, msg);
        engine.lastRunResult.itemDrop = null;
      }
      if (engine.lastRunResult && engine.lastRunResult.levelUps && engine.lastRunResult.levelUps.length > 0) {
        for (const m of engine.lastRunResult.levelUps) {
          const tierData = CLASS_TIERS[m.tier || 1] ? CLASS_TIERS[m.tier || 1][m.classType] : null;
          const name = tierData ? tierData.name : CLASS_INFO[m.classType].name;
          addToast('milestone', name + ' reached Lv.' + m.level + '!');
        }
        engine.lastRunResult.levelUps = [];
      }

      updateCombatLog();

      // auto-save every 30 seconds
      if (saveTimerRef.current >= 30) {
        saveTimerRef.current = 0;
        saveGame(engine);
        setLastSaveTime(Date.now());
      }

      setTick(t => t + 1);
      frameRef.current = requestAnimationFrame(gameLoop);
    }

    frameRef.current = requestAnimationFrame(gameLoop);
    return () => cancelAnimationFrame(frameRef.current);
  }, []);

  const s = engine.state;
  const roomsInFloor = engine._getRoomsForFloor(s.dungeon.currentFloor);
  const lastSaveAgo = lastSaveTime ? Math.floor((Date.now() - lastSaveTime) / 1000) : null;
  const playerStats = engine._calculatePlayerStats();

  // show all unlocked buildings
  const visibleBuildings = Object.keys(s.buildings).filter(
    name => s.buildings[name] && s.buildings[name].unlocked
  );

  // track newly unlocked buildings for animation
  const prevMilestonesRef = useRef(Object.keys(s.milestones).length);
  const [newlyUnlocked, setNewlyUnlocked] = useState({});
  const currentMilestoneCount = Object.keys(s.milestones).length;
  if (currentMilestoneCount > prevMilestonesRef.current) {
    const newKeys = {};
    for (const key of Object.keys(s.milestones)) {
      const buildingName = key.replace('Unlock', '');
      if (s.buildings[buildingName] && !newlyUnlocked[buildingName]) {
        newKeys[buildingName] = true;
      }
    }
    if (Object.keys(newKeys).length > 0) {
      setTimeout(() => setNewlyUnlocked({}), 2000);
      setNewlyUnlocked(prev => ({ ...prev, ...newKeys }));
    }
    prevMilestonesRef.current = currentMilestoneCount;
  }

  const templeUnlocked = s.buildings.temple && s.buildings.temple.unlocked;
  const tavernUnlocked = s.buildings.tavern && s.buildings.tavern.unlocked;
  const recruitCost = engine.getCost('recruit');

  const alchemistUnlocked = s.buildings.alchemist && s.buildings.alchemist.unlocked;
  const guildHallUnlocked = s.buildings.guildHall && s.buildings.guildHall.unlocked;
  const showStarDust = s.totalStarDust > 0 || s.prestigeCount > 0;
  const canPrestige = s.dungeon.maxFloor >= CONFIG.prestige.unlockFloor;

  return html`
    <${ToastContainer} />
    ${showWelcomeBack && offlineRewards && html`
      <${WelcomeBackDialog}
        rewards=${offlineRewards}
        onCollect=${handleCollectOffline}
      />
    `}
    ${showSettings && html`
      <${SettingsPanel}
        settings=${settings}
        onClose=${() => setShowSettings(false)}
        onToggleSound=${handleToggleSound}
        onChangeVolume=${handleChangeVolume}
        onChangeSpeed=${handleChangeSpeed}
        onExport=${handleExport}
        onImport=${handleImport}
      />
    `}
    ${showPrestigeDialog && html`
      <${PrestigeDialog}
        state=${s}
        onConfirm=${handlePrestige}
        onCancel=${() => setShowPrestigeDialog(false)}
      />
    `}
    <${Header}
      gold=${s.gold}
      gems=${s.gems}
      faith=${s.faith}
      showFaith=${templeUnlocked}
      starDust=${s.starDust}
      totalStarDust=${s.totalStarDust}
      showStarDust=${showStarDust}
      maxFloor=${s.dungeon.maxFloor}
    />
    <div class="main">
      <${DungeonStatus}
        dungeon=${s.dungeon}
        roomsInFloor=${roomsInFloor}
      />
      <${SpeedIndicator} state=${s} />

      <${PlayerStats} stats=${playerStats} />

      ${canPrestige && html`
        <${PrestigePanel}
          state=${s}
          onAscend=${() => setShowPrestigeDialog(true)}
        />
      `}

      <div class="panels-row">
        ${visibleBuildings.map(name => html`
          <div key=${name} class=${newlyUnlocked[name] ? 'newly-unlocked' : ''}>
            <${BuildingPanel}
              id=${name}
              info=${BUILDING_INFO[name]}
              level=${s.buildings[name].level}
              cost=${engine.getCost('building', name)}
              gold=${s.gold}
              onUpgrade=${handleBuildingUpgrade}
            />
          </div>
        `)}

        <${EquipmentDetailPanel}
          key="weapon"
          slot="weapon"
          info=${UPGRADE_INFO.weapon}
          level=${s.upgrades.weapon.level}
          cost=${engine.getCost('upgrade', 'weapon')}
          gold=${s.gold}
          onUpgrade=${handleEquipmentUpgrade}
          state=${s}
        />

        <${EquipmentDetailPanel}
          key="armor"
          slot="armor"
          info=${UPGRADE_INFO.armor}
          level=${s.upgrades.armor.level}
          cost=${engine.getCost('upgrade', 'armor')}
          gold=${s.gold}
          onUpgrade=${handleEquipmentUpgrade}
          state=${s}
        />
      </div>

      ${templeUnlocked && html`
        <${TemplePanel}
          gold=${s.gold}
          faith=${s.faith}
          templeLevel=${s.buildings.temple.level}
          onConvert=${handleConvertFaith}
        />
        <${BlessingsPanel}
          faith=${s.faith}
          blessings=${s.blessings}
          onActivate=${handleActivateBlessing}
          templeLevel=${s.buildings.temple.level}
          relics=${s.relics}
        />
        <${BlessingCombosPanel}
          activeCombos=${s.activeBlessingCombos || []}
        />
        <${DevotionsPanel}
          faith=${s.faith}
          devotions=${s.devotions || {}}
          guildHallLevel=${s.buildings.guildHall ? s.buildings.guildHall.level : 0}
          onToggle=${handleToggleDevotion}
        />
        <${RelicsPanel}
          gems=${s.gems}
          relics=${s.relics || {}}
          templeLevel=${s.buildings.temple.level}
          onPurchase=${handlePurchaseRelic}
        />
      `}

      ${tavernUnlocked && html`
        <${PartyPanel}
          gold=${s.gold}
          party=${s.party}
          recruitCost=${recruitCost}
          onRecruit=${handleRecruit}
          maxPartySize=${engine.getMaxPartySize()}
          tavernLevel=${s.buildings.tavern ? s.buildings.tavern.level : 0}
          onDismiss=${handleDismiss}
          onPromote=${handlePromote}
          onSpecialize=${handleSpecialize}
        />
      `}

      ${alchemistUnlocked && html`
        <${PotionPanel}
          potions=${s.potions}
          potionEffects=${s.potionEffects}
          alchemistLevel=${s.buildings.alchemist.level}
          maxPotions=${engine.getMaxPotions()}
          onUsePotion=${handleUsePotion}
          onChugAll=${handleChugAll}
        />
      `}

      ${guildHallUnlocked && html`
        <div class="card">
          <div class="card-title">Guild Hall Bonuses (Lv${s.buildings.guildHall.level})</div>
          <div class="stats-grid">
            <div class="stat-item">
              <span class="stat-label">Formation Power</span>
              <span class="stat-val">+${s.buildings.guildHall.level * 3}%</span>
            </div>
            <div class="stat-item">
              <span class="stat-label">Upgrade Discount</span>
              <span class="stat-val">-${s.buildings.guildHall.level * 2}%</span>
            </div>
            <div class="stat-item">
              <span class="stat-label">Party Stats</span>
              <span class="stat-val">+${s.buildings.guildHall.level}%</span>
            </div>
            <div class="stat-item">
              <span class="stat-label">Rank Progress</span>
              <span class="stat-val">+${s.buildings.guildHall.level * 5}%</span>
            </div>
          </div>
        </div>
        <${FormationEditor}
          party=${s.party}
          formation=${s.formation}
          onToggle=${handleToggleFormation}
          onSavePreset=${handleSavePreset}
          onLoadPreset=${handleLoadPreset}
          presets=${s.formationPresets}
        />
        <${GuildRankPanel}
          totalBossKills=${s.totalBossKills}
          guildRank=${s.guildRank}
          effectiveBossKills=${Math.floor(s.totalBossKills * (1 + (s.buildings.guildHall ? s.buildings.guildHall.level : 0) * 0.05))}
        />
        <${GuildUpgradesPanel}
          gems=${s.gems}
          guildUpgrades=${s.guildUpgrades}
          onPurchase=${handleGuildUpgrade}
          guildHallLevel=${s.buildings.guildHall ? s.buildings.guildHall.level : 0}
        />
        <${GuildMissionsPanel}
          guildMissions=${s.guildMissions || { active: null, progress: {}, completed: 0, available: [] }}
          gold=${s.gold}
          onAccept=${handleAcceptMission}
          onAbandon=${handleAbandonMission}
          onRefresh=${handleRefreshMissions}
          guildHallLevel=${s.buildings.guildHall ? s.buildings.guildHall.level : 0}
        />
      `}

      ${showStarDust && html`
        <${StarDustShop}
          state=${s}
          onPurchase=${handlePurchaseUpgrade}
        />
        <${PrestigeStats} state=${s} />
      `}

      <${SynergyCodex} synergiesDiscovered=${s.synergiesDiscovered} />

      <${EssenceForgePanel}
        essence=${s.essenceFromDuplicates || 0}
        gems=${s.gems}
        alchemistLevel=${s.buildings.alchemist ? s.buildings.alchemist.level : 0}
        onReroll=${handleForgeReroll}
        onTransmute=${handleForgeTransmute}
        onEnhance=${handleForgeEnhance}
      />

      <${CollectionCodex}
        itemCollection=${s.itemCollection || {}}
        itemCollectionCount=${s.itemCollectionCount || 0}
        essenceFromDuplicates=${s.essenceFromDuplicates || 0}
      />

      <${CombatLog} log=${combatLog} />
      <${ControlBar}
        onSave=${doSave}
        onReset=${doReset}
        lastSaveAgo=${lastSaveAgo}
        onOpenSettings=${() => setShowSettings(true)}
      />
    </div>
  `;
}

// ============================================================
// MOUNT
// ============================================================

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(html`<${App} />`);
