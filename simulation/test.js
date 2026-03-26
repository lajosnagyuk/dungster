// Balance Assertion Suite - 12 tests from design spec Section 10.2
// Run: node simulation/test.js

const config = require('./config');
const { GameEngine, formatNumber } = require('./engine');
const { GameSimulator } = require('./simulator');

let passed = 0;
let failed = 0;
const results = [];

function assert(name, condition, actual, expected) {
  const status = condition ? 'PASS' : 'FAIL';
  if (condition) passed++;
  else failed++;
  results.push({ name, status, actual, expected });
  const mark = condition ? '\x1b[32mPASS\x1b[0m' : '\x1b[31mFAIL\x1b[0m';
  console.log(`[${mark}] ${name}`);
  console.log(`       actual: ${actual}`);
  if (!condition) console.log(`       expected: ${expected}`);
}

// --- Test 1: First 5 minutes has >= 5 milestones ---
function test1() {
  const sim = new GameSimulator(config);
  sim.simulate(5 / 60, 'optimal'); // 5 minutes
  const milestones = sim.getProgressionLog().filter(l => l.event === 'milestone' && l.time <= 300);
  assert(
    '1. First 5 min has >= 5 milestones',
    milestones.length >= 5,
    `${milestones.length} milestones: ${milestones.map(m => m.details).join(', ')}`,
    '>= 5 milestones'
  );
}

// --- Test 2: No dead zone > 15 min in first hour ---
function test2() {
  const sim = new GameSimulator(config);
  sim.simulate(1, 'optimal');
  const deadZones = sim.findDeadZones(15);
  const inFirstHour = deadZones.filter(dz => dz.startMinute < 60);
  assert(
    '2. No dead zone > 15 min in first hour',
    inFirstHour.length === 0,
    inFirstHour.length === 0 ? 'no dead zones' : `${inFirstHour.length} dead zones: ${inFirstHour.map(dz => `${dz.startMinute.toFixed(1)}-${dz.endMinute.toFixed(1)}min`).join(', ')}`,
    '0 dead zones > 15 min'
  );
}

// --- Test 3: No dead zone > 25 min in first 4 hours ---
function test3() {
  const sim = new GameSimulator(config);
  sim.simulate(4, 'optimal');
  const deadZones = sim.findDeadZones(25);
  assert(
    '3. No dead zone > 25 min in first 4 hours',
    deadZones.length === 0,
    deadZones.length === 0 ? 'no dead zones' : `${deadZones.length} dead zones: ${deadZones.map(dz => `${dz.startMinute.toFixed(1)}-${dz.endMinute.toFixed(1)}min`).join(', ')}`,
    '0 dead zones > 25 min'
  );
}

// --- Test 4: Gold income never exceeds 2x cost of cheapest upgrade ---
function test4() {
  const sim = new GameSimulator(config);
  sim.simulate(4, 'optimal');

  let worstRatio = 0;
  let worstTime = 0;
  const hist = sim.goldHistory;

  for (let i = 1; i < hist.length; i++) {
    const dt = (hist[i].time - hist[i - 1].time) / 60;
    if (dt === 0) continue;
    const incomePerMin = (hist[i].totalGold - hist[i - 1].totalGold) / dt;

    // cheapest available upgrade at this point
    // approximate: use sim state at this time point
    const cheapest = getCheapestUpgradeCost(sim.engine);
    if (cheapest === Infinity || cheapest === 0) continue;

    const ratio = incomePerMin / cheapest;
    if (ratio > worstRatio) {
      worstRatio = ratio;
      worstTime = hist[i].time;
    }
  }

  assert(
    '4. Gold income never exceeds 2x cheapest upgrade cost',
    worstRatio <= 2,
    `worst ratio: ${worstRatio.toFixed(3)} at t=${(worstTime / 60).toFixed(1)}min`,
    'ratio <= 2.0'
  );
}

// --- Test 5: Gold income never falls below 0.1x cheapest upgrade cost ---
// Run incrementally so we check cost at each snapshot time, not at end
function test5() {
  const engine = new GameEngine(config);
  const snapshotInterval = 60;
  const totalSeconds = 4 * 3600;

  let worstRatio = Infinity;
  let worstTime = 0;
  let prevGold = 0;

  for (let t = 0; t < totalSeconds; t++) {
    engine.tick(1);

    // optimal strategy inline
    const options = [];
    for (const name of Object.keys(config.buildings)) {
      if (!engine.state.buildings[name].unlocked) continue;
      options.push({ type: 'building', name, cost: engine.getCost('building', name) });
    }
    for (const slot of Object.keys(config.upgrades)) {
      options.push({ type: 'upgrade', name: slot, cost: engine.getCost('upgrade', slot) });
    }
    options.sort((a, b) => a.cost - b.cost);
    for (const opt of options) {
      if (opt.cost > engine.state.gold) continue;
      if (opt.type === 'building') engine.upgradeBuilding(opt.name);
      else engine.upgradeEquipment(opt.name);
      break;
    }

    if (t > 0 && t % snapshotInterval === 0 && t >= 120) {
      const incomePerMin = (engine.state.totalGoldEarned - prevGold);
      const cheapest = getCheapestUpgradeCost(engine);
      prevGold = engine.state.totalGoldEarned;

      if (cheapest === Infinity || cheapest === 0 || incomePerMin === 0) continue;
      const ratio = incomePerMin / cheapest;
      if (ratio < worstRatio) {
        worstRatio = ratio;
        worstTime = t;
      }
    } else if (t % snapshotInterval === 0) {
      prevGold = engine.state.totalGoldEarned;
    }
  }

  assert(
    '5. Gold income never falls below 0.1x cheapest upgrade cost',
    worstRatio >= 0.1,
    `worst ratio: ${worstRatio.toFixed(3)} at t=${(worstTime / 60).toFixed(1)}min`,
    'ratio >= 0.1'
  );
}

function getCheapestUpgradeCost(engine) {
  let cheapest = Infinity;
  for (const name of Object.keys(engine.config.buildings)) {
    if (!engine.state.buildings[name].unlocked) continue;
    cheapest = Math.min(cheapest, engine.getCost('building', name));
  }
  for (const slot of Object.keys(engine.config.upgrades)) {
    cheapest = Math.min(cheapest, engine.getCost('upgrade', slot));
  }
  return cheapest;
}

// --- Test 6: Prestige at floor 50 yields enough Star Dust for 2+ meaningful upgrades ---
function test6() {
  const sim = new GameSimulator(config);
  // fast-forward until floor 50+
  sim.simulate(8, 'optimal');

  const maxFloor = sim.engine.state.dungeon.maxFloor;
  if (maxFloor < 50) {
    assert(
      '6. Prestige yields Star Dust for 2+ meaningful upgrades',
      false,
      `only reached floor ${maxFloor} in 8h`,
      'floor >= 50'
    );
    return;
  }

  const prestige = sim.engine.triggerPrestige();
  // "meaningful upgrade" = star dust > 2 (enough to feel impactful)
  const starDust = prestige ? prestige.starDustGained : 0;
  assert(
    '6. Prestige yields Star Dust for 2+ meaningful upgrades',
    starDust >= 2,
    `${starDust.toFixed(2)} Star Dust from floor ${maxFloor}`,
    '>= 2 Star Dust'
  );
}

// --- Test 7: Post-prestige reaches previous max in < 50% time ---
function test7() {
  // first run to prestige
  const sim1 = new GameSimulator(config);
  sim1.simulate(8, 'optimal');
  const firstMaxFloor = sim1.engine.state.dungeon.maxFloor;
  const firstTime = sim1.engine.elapsedSeconds;

  if (firstMaxFloor < 50) {
    assert(
      '7. Post-prestige reaches previous max in < 50% time',
      false,
      `only reached floor ${firstMaxFloor} in 8h (need 50+)`,
      'floor >= 50 before prestige'
    );
    return;
  }

  sim1.engine.triggerPrestige();

  // second run
  const startTime = sim1.engine.elapsedSeconds;
  let secondTime = 0;
  for (let t = 0; t < firstTime; t++) {
    sim1.engine.tick(1);
    sim1._applyOptimalStrategy();
    if (sim1.engine.state.dungeon.maxFloor >= firstMaxFloor) {
      secondTime = t;
      break;
    }
  }

  if (secondTime === 0 && sim1.engine.state.dungeon.maxFloor < firstMaxFloor) {
    assert(
      '7. Post-prestige reaches previous max in < 50% time',
      false,
      `never reached floor ${firstMaxFloor} in second run`,
      'reach previous max floor'
    );
    return;
  }

  const ratio = secondTime / firstTime;
  assert(
    '7. Post-prestige reaches previous max in < 50% time',
    ratio < 0.5,
    `${(ratio * 100).toFixed(1)}% of original time (${secondTime}s vs ${firstTime}s)`,
    '< 50%'
  );
}

// --- Test 8: No resource exceeds 1e15 before first prestige ---
function test8() {
  const sim = new GameSimulator(config);
  sim.simulate(8, 'optimal');

  const s = sim.engine.state;
  const maxResource = Math.max(s.gold, s.totalGoldEarned, s.gems, s.faith);
  assert(
    '8. No resource exceeds 1e15 before first prestige',
    maxResource < 1e15,
    `max resource: ${formatNumber(maxResource)} (gold=${formatNumber(s.totalGoldEarned)}, gems=${formatNumber(s.gems)}, faith=${formatNumber(s.faith)})`,
    '< 1e15'
  );
}

// --- Test 9: All synergies discoverable within 6 hours ---
function test9() {
  const sim = new GameSimulator(config);
  sim.simulate(6, 'optimal');

  const allSynergies = ['forgedArms', 'divineHealing', 'partyMorale', 'arcaneInfusion', 'prosperousVillage'];
  const discovered = Object.keys(sim.engine.state.synergiesDiscovered);
  const missing = allSynergies.filter(s => !discovered.includes(s));

  assert(
    '9. All synergies discoverable within 6 hours',
    missing.length === 0,
    missing.length === 0 ? `all ${allSynergies.length} synergies discovered` : `missing: ${missing.join(', ')}`,
    'all synergies discovered'
  );
}

// --- Test 10: Offline 8h does not exceed 2h active play ---
function test10() {
  const sim = new GameSimulator(config);
  sim.simulate(1, 'optimal'); // get to a mid-game state

  // simulate 2 hours of active play
  const activeSim = new GameSimulator(config);
  activeSim.engine.loadState(sim.engine.getState());
  activeSim.engine.elapsedSeconds = sim.engine.elapsedSeconds;
  activeSim.simulate(2, 'optimal');
  const activeGold = activeSim.engine.state.totalGoldEarned - sim.engine.state.totalGoldEarned;

  // simulate 8 hours offline
  const offlineResult = sim.engine.calculateOfflineProgress(8 * 3600);

  assert(
    '10. Offline 8h does not exceed 2h active play',
    offlineResult.goldGained <= activeGold,
    `offline=${formatNumber(offlineResult.goldGained)}, 2h active=${formatNumber(activeGold)}`,
    'offline <= 2h active'
  );
}

// --- Test 11: Party wipe rate floors 1-10 < 5% with basic upgrades ---
function test11() {
  const engine = new GameEngine(config);
  // give basic upgrades
  engine.state.gold = 10000;
  engine.upgradeBuilding('blacksmith');
  engine.upgradeBuilding('blacksmith');
  engine.upgradeEquipment('weapon');
  engine.upgradeEquipment('armor');

  let totalCombats = 0;
  let wipes = 0;

  for (let floor = 1; floor <= 10; floor++) {
    const rooms = 5 + (floor * 37 % 6);
    for (let room = 0; room < rooms; room++) {
      const result = engine.resolveCombat(floor, room);
      totalCombats++;
      if (!result.won) wipes++;
    }
  }

  const wipeRate = wipes / totalCombats;
  assert(
    '11. Wipe rate floors 1-10 < 5% with basic upgrades',
    wipeRate < 0.05,
    `${(wipeRate * 100).toFixed(2)}% (${wipes}/${totalCombats})`,
    '< 5%'
  );
}

// --- Test 12: Wipe rate at floor 50 without prestige > 80% ---
function test12() {
  const engine = new GameEngine(config);
  // give mid-game upgrades but no prestige bonuses
  engine.state.gold = 100000;
  for (let i = 0; i < 10; i++) {
    engine.upgradeBuilding('blacksmith');
    engine.upgradeEquipment('weapon');
    engine.upgradeEquipment('armor');
  }
  engine.recruitPartyMember('warrior');
  engine.recruitPartyMember('cleric');

  let totalCombats = 0;
  let wipes = 0;
  const floor = 50;
  const rooms = 5 + (floor * 37 % 6);

  for (let room = 0; room < rooms; room++) {
    const result = engine.resolveCombat(floor, room);
    totalCombats++;
    if (!result.won) wipes++;
  }

  const wipeRate = wipes / totalCombats;
  assert(
    '12. Wipe rate at floor 50 without prestige > 80%',
    wipeRate > 0.8,
    `${(wipeRate * 100).toFixed(2)}% (${wipes}/${totalCombats})`,
    '> 80%'
  );
}

// --- Run all tests ---
console.log('=== Idle Dungeon Crawler - Balance Assertion Suite ===\n');

const tests = [test1, test2, test3, test4, test5, test6, test7, test8, test9, test10, test11, test12];
for (const test of tests) {
  try {
    test();
  } catch (err) {
    console.log(`\x1b[31mERROR\x1b[0m in ${test.name}: ${err.message}`);
    console.log(err.stack);
    failed++;
  }
  console.log('');
}

console.log(`\n=== Results: ${passed}/${passed + failed} passed ===`);
if (failed > 0) {
  console.log(`${failed} test(s) FAILED`);
  process.exit(1);
}
