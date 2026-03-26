// GameSimulator - wraps GameEngine for fast-forward balance testing

const { GameEngine, formatNumber } = require('./engine');

class GameSimulator {
  constructor(config) {
    this.config = config;
    this.engine = new GameEngine(config);
    this.progressionLog = []; // {time, event, details}
    this.goldHistory = [];    // {time, gold, income}
    this.floorHistory = [];   // {time, floor}
  }

  simulate(hours, strategy) {
    strategy = strategy || 'optimal';
    const totalSeconds = hours * 3600;
    const tickSize = 1; // 1-second ticks
    const snapshotInterval = 60; // record metrics every 60s

    for (let t = 0; t < totalSeconds; t += tickSize) {
      this.engine.tick(tickSize);

      if (strategy === 'optimal') {
        this._applyOptimalStrategy();
      } else if (strategy === 'random') {
        this._applyRandomStrategy();
      }
      // 'passive' = do nothing

      if (t % snapshotInterval === 0) {
        const s = this.engine.state;
        this.goldHistory.push({ time: t, gold: s.gold, totalGold: s.totalGoldEarned });
        this.floorHistory.push({ time: t, floor: s.dungeon.maxFloor });
      }

      // log milestones
      const milestones = Object.keys(this.engine.state.milestones);
      for (const m of milestones) {
        if (!this.progressionLog.some(l => l.event === 'milestone' && l.details === m)) {
          this.progressionLog.push({ time: t, event: 'milestone', details: m });
        }
      }

      // log synergies
      const synergies = Object.keys(this.engine.state.synergiesDiscovered);
      for (const syn of synergies) {
        if (!this.progressionLog.some(l => l.event === 'synergy' && l.details === syn)) {
          this.progressionLog.push({ time: t, event: 'synergy', details: syn });
        }
      }
    }
  }

  _applyOptimalStrategy() {
    const s = this.engine.state;

    // buy the cheapest available upgrade among buildings, equipment, recruits
    const options = [];

    for (const name of Object.keys(this.config.buildings)) {
      if (!s.buildings[name].unlocked) continue;
      options.push({ type: 'building', name, cost: this.engine.getCost('building', name) });
    }

    for (const slot of Object.keys(this.config.upgrades)) {
      options.push({ type: 'upgrade', name: slot, cost: this.engine.getCost('upgrade', slot) });
    }

    // recruit party members (one of each class, then repeat)
    if (s.buildings.tavern && s.buildings.tavern.unlocked) {
      const classes = Object.keys(this.config.party.classes);
      const nextClass = classes[s.partyRecruitCount % classes.length];
      options.push({ type: 'recruit', name: nextClass, cost: this.engine.getCost('recruit', nextClass) });
    }

    options.sort((a, b) => a.cost - b.cost);

    // buy the cheapest affordable option
    for (const opt of options) {
      if (opt.cost > s.gold) continue;

      if (opt.type === 'building') {
        this.engine.upgradeBuilding(opt.name);
        this._logPurchase(opt);
        break;
      } else if (opt.type === 'upgrade') {
        this.engine.upgradeEquipment(opt.name);
        this._logPurchase(opt);
        break;
      } else if (opt.type === 'recruit') {
        this.engine.recruitPartyMember(opt.name);
        this._logPurchase(opt);
        break;
      }
    }

    // convert gold to faith if temple is unlocked and we have excess
    if (s.buildings.temple && s.buildings.temple.unlocked && s.buildings.temple.level > 0) {
      const cheapest = options.length > 0 ? options[0].cost : Infinity;
      if (s.gold > cheapest * 3) {
        const convertAmount = s.gold * 0.1;
        this.engine.convertToFaith(convertAmount);
      }

      // activate blessings
      if (s.faith >= 15 && !s.blessings.goldBoost) this.engine.activateBlessing('goldBoost');
      if (s.faith >= 10 && !s.blessings.attackBoost) this.engine.activateBlessing('attackBoost');
      if (s.faith >= 10 && !s.blessings.defenseBoost) this.engine.activateBlessing('defenseBoost');
    }

    // prestige if stuck (haven't gained a floor in 10 minutes of real progress)
    if (s.dungeon.maxFloor >= this.config.prestige.unlockFloor) {
      const recentFloors = this.floorHistory.slice(-600);
      if (recentFloors.length >= 600) {
        const floorGain = recentFloors[recentFloors.length - 1].floor - recentFloors[0].floor;
        if (floorGain === 0) {
          this.engine.triggerPrestige();
          this.progressionLog.push({ time: this.engine.elapsedSeconds, event: 'prestige', details: `count=${s.prestigeCount}` });
        }
      }
    }
  }

  _applyRandomStrategy() {
    const s = this.engine.state;
    if (this.engine.rng.next() < 0.1) {
      const buildings = Object.keys(this.config.buildings).filter(b => s.buildings[b].unlocked);
      if (buildings.length > 0) {
        const pick = buildings[Math.floor(this.engine.rng.next() * buildings.length)];
        this.engine.upgradeBuilding(pick);
      }
    }
  }

  _logPurchase(opt) {
    const existing = this.progressionLog.filter(l => l.event === 'purchase' && l.details === `${opt.type}:${opt.name}`);
    // only log first purchase and every 10th
    const level = opt.type === 'building' ? this.engine.state.buildings[opt.name].level
      : opt.type === 'upgrade' ? this.engine.state.upgrades[opt.name].level
      : this.engine.state.partyRecruitCount;
    if (level === 1 || level % 10 === 0) {
      this.progressionLog.push({
        time: this.engine.elapsedSeconds,
        event: 'purchase',
        details: `${opt.type}:${opt.name} L${level}`,
      });
    }
  }

  getProgressionLog() {
    return this.progressionLog.slice().sort((a, b) => a.time - b.time);
  }

  findDeadZones(thresholdMinutes) {
    const events = this.progressionLog
      .filter(l => l.event === 'milestone' || l.event === 'synergy')
      .sort((a, b) => a.time - b.time);

    const deadZones = [];
    let prevTime = 0;

    for (const ev of events) {
      const gapMinutes = (ev.time - prevTime) / 60;
      if (gapMinutes > thresholdMinutes) {
        deadZones.push({ startMinute: prevTime / 60, endMinute: ev.time / 60, gapMinutes });
      }
      prevTime = ev.time;
    }

    return deadZones;
  }

  findInflationSpikes(thresholdPerMinute) {
    const spikes = [];
    for (let i = 1; i < this.goldHistory.length; i++) {
      const prev = this.goldHistory[i - 1];
      const curr = this.goldHistory[i];
      const dt = (curr.time - prev.time) / 60;
      if (dt === 0) continue;
      const rate = (curr.totalGold - prev.totalGold) / dt;
      if (rate > thresholdPerMinute) {
        spikes.push({ time: curr.time, ratePerMinute: rate });
      }
    }
    return spikes;
  }

  simulatePrestigeLoop(count) {
    const results = [];
    for (let i = 0; i < count; i++) {
      const startFloor = this.engine.state.dungeon.maxFloor;
      const startTime = this.engine.elapsedSeconds;

      // run until stuck or prestige-able
      let stuckCounter = 0;
      let lastFloor = this.engine.state.dungeon.maxFloor;

      while (true) {
        this.engine.tick(1);
        this._applyOptimalStrategy();

        if (this.engine.state.dungeon.maxFloor > lastFloor) {
          lastFloor = this.engine.state.dungeon.maxFloor;
          stuckCounter = 0;
        } else {
          stuckCounter++;
        }

        if (this.engine.state.dungeon.maxFloor >= this.config.prestige.unlockFloor && stuckCounter > 300) {
          break;
        }
        if (stuckCounter > 3600) break; // hard cap: 1 hour stuck
      }

      const maxFloor = this.engine.state.dungeon.maxFloor;
      const timeToReach = this.engine.elapsedSeconds - startTime;
      const prestige = this.engine.triggerPrestige();

      results.push({
        cycle: i + 1,
        maxFloor,
        timeSeconds: timeToReach,
        starDust: prestige ? prestige.starDustGained : 0,
        totalStarDust: this.engine.state.totalStarDust,
      });
    }
    return results;
  }

  getMetrics() {
    const s = this.engine.state;
    return {
      maxFloor: s.dungeon.maxFloor,
      totalGold: s.totalGoldEarned,
      gold: s.gold,
      gems: s.gems,
      faith: s.faith,
      starDust: s.totalStarDust,
      prestigeCount: s.prestigeCount,
      partySize: s.party.length,
      buildingLevels: Object.fromEntries(
        Object.entries(s.buildings).map(([k, v]) => [k, v.level])
      ),
      upgradeLevels: Object.fromEntries(
        Object.entries(s.upgrades).map(([k, v]) => [k, v.level])
      ),
      synergies: Object.keys(s.synergiesDiscovered),
      milestones: Object.keys(s.milestones),
      totalKills: s.totalKills,
      totalDeaths: s.totalDeaths,
    };
  }
}

module.exports = { GameSimulator };
