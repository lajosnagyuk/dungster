// GameEngine - pure game logic, no DOM, deterministic
// All randomness via seeded PRNG for reproducible combat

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

class GameEngine {
  constructor(config) {
    this.config = config;
    this.rng = new SeededRNG(42);
    this.milestoneLog = [];
    this.synergyLog = [];
    this.elapsedSeconds = 0;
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
      },

      blessings: {
        attackBoost: false,
        defenseBoost: false,
        goldBoost: false,
      },

      milestones: {},
      synergiesDiscovered: {},
      totalGoldEarned: 0,
      totalKills: 0,
      totalDeaths: 0,
      totalBossKills: 0,
      runStartFloor: 1,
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
      return p.recruitBaseCost * Math.pow(p.recruitGrowthRate, this.state.partyRecruitCount);
    }
    return Infinity;
  }

  getGoldPerRoom(depth) {
    const eco = this.config.economy;
    const partySize = this.state.party.length;
    const goldBoost = this.state.blessings.goldBoost ? 1.5 : 1.0;
    const starDustBonus = 1 + this.state.totalStarDust * 0.01;
    return eco.baseGoldPerRoom
      * Math.pow(eco.goldDepthScale, depth)
      * (1 + partySize * eco.partySizeGoldBonus)
      * goldBoost
      * starDustBonus;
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

    // blessings
    if (this.state.blessings.attackBoost) totalDmg *= 1.25;
    if (this.state.blessings.defenseBoost) totalHP *= 1.25;

    // star dust permanent bonus
    totalDmg *= (1 + this.state.totalStarDust * 0.02);
    totalHP *= (1 + this.state.totalStarDust * 0.02);

    // party members
    for (const member of this.state.party) {
      const classCfg = this.config.party.classes[member.classType];
      if (!classCfg) continue;
      totalHP += c.basePlayerHP * classCfg.hpMult * 0.5;
      totalDmg += c.basePlayerDmg * classCfg.dmgMult * 0.5;
      if (classCfg.critBonus) totalCritChance += classCfg.critBonus;
      if (classCfg.regenPerSec) regenPerSec += classCfg.regenPerSec;
    }

    return { totalHP, totalDmg, totalCritChance, regenPerSec };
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
    const isBoss = (floor % this.config.combat.bossInterval === 0) && (room === this._getRoomsForFloor(floor) - 1);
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

  simulateRun() {
    const results = { floorsCleared: 0, goldEarned: 0, gemsEarned: 0, wiped: false, maxFloorReached: 0 };
    let floor = this.state.dungeon.currentFloor;
    const roomsInFloor = this._getRoomsForFloor(floor);
    let room = this.state.dungeon.currentRoom;

    while (true) {
      const combat = this.resolveCombat(floor, room);

      if (!combat.won) {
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
      } else if (this.rng.next() < this.config.economy.lootDropChance) {
        const bonusGold = goldReward * 0.5;
        this.state.gold += bonusGold;
        this.state.totalGoldEarned += bonusGold;
        results.goldEarned += bonusGold;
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

  recruitPartyMember(classType) {
    if (!this.config.party.classes[classType]) return false;
    const cost = this.getCost('recruit', classType);
    if (this.state.gold < cost) return false;
    this.state.gold -= cost;
    this.state.party.push({ classType, level: 1 });
    this.state.partyRecruitCount++;
    return true;
  }

  convertToFaith(goldAmount) {
    if (this.state.gold < goldAmount) return false;
    if (!this.state.buildings.temple.unlocked) return false;
    const faithGained = goldAmount * this.config.economy.faithConversionRate
      * (1 + this.state.buildings.temple.level * 0.1);
    this.state.gold -= goldAmount;
    this.state.faith += faithGained;
    return true;
  }

  activateBlessing(type) {
    const costs = { attackBoost: 10, defenseBoost: 10, goldBoost: 15 };
    const cost = costs[type];
    if (!cost || this.state.faith < cost) return false;
    this.state.faith -= cost;
    this.state.blessings[type] = true;
    return true;
  }

  triggerPrestige() {
    if (this.state.dungeon.maxFloor < this.config.prestige.unlockFloor) return false;
    const maxFloor = this.state.dungeon.maxFloor;
    const starDust = Math.pow(Math.floor(maxFloor / 10), this.config.prestige.starDustBase);

    // apply daily diminishing
    const now = this.elapsedSeconds;
    const recentPrestiges = this.state.prestigeTimestamps.filter(t => now - t < 86400);
    const diminished = starDust * Math.pow(this.config.prestige.dailyDiminishing, recentPrestiges.length);

    this.state.starDust += diminished;
    this.state.totalStarDust += diminished;
    this.state.prestigeCount++;
    this.state.prestigeTimestamps.push(now);

    // reset progress but keep permanent bonuses
    const keepStarDust = this.state.starDust;
    const keepTotalStarDust = this.state.totalStarDust;
    const keepPrestigeCount = this.state.prestigeCount;
    const keepTimestamps = this.state.prestigeTimestamps;

    this._initState();
    this.state.starDust = keepStarDust;
    this.state.totalStarDust = keepTotalStarDust;
    this.state.prestigeCount = keepPrestigeCount;
    this.state.prestigeTimestamps = keepTimestamps;

    return { starDustGained: diminished };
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

    return discovered;
  }

  tick(deltaSeconds) {
    this.elapsedSeconds += deltaSeconds;

    // dungeon auto-progress
    if (this.state.dungeon.isRunning) {
      this.state.dungeon.roomTimer += deltaSeconds;
      const roomTime = this.config.dungeon.baseRoomTime / (1 + this.state.buildings.blacksmith.level * 0.02);

      while (this.state.dungeon.roomTimer >= roomTime) {
        this.state.dungeon.roomTimer -= roomTime;
        this.simulateRun();
      }
    }

    this._checkMilestones();
    this._checkSynergies();

    // safety: clamp values
    this.state.gold = Math.max(0, this.state.gold);
    this.state.gems = Math.max(0, this.state.gems);
    this.state.faith = Math.max(0, this.state.faith);

    if (!isFinite(this.state.gold)) this.state.gold = 0;
    if (!isFinite(this.state.gems)) this.state.gems = 0;
    if (!isFinite(this.state.faith)) this.state.faith = 0;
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

module.exports = { GameEngine, SeededRNG, formatNumber, calcCost };
