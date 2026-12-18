import test from 'node:test';
import assert from 'node:assert/strict';
import { BattleTruck, battleAward, cargoLamps, inDraft, raceLead, raceOutcome, signalTap } from '../src/battle.js';
import { LANE } from '../src/road.js';

test('split bonuses stack with cargo deductions but are paid only on victory', () => {
  assert.equal(battleAward(1200, 'win', 80, 2), 1200);
  assert.equal(battleAward(1200, 'win', 100, 3), 1500);
  for (const loss of ['rival', 'cargo', 'time']) assert.equal(battleAward(1200, loss, 100, 3), 0);
});

test('signalling does not move the truck; opposite cancels and a second matching tap commits', () => {
  const taps = (dirs) => dirs.reduce((s, dir) => signalTap(s.lane, s.signal, dir), { lane: 0, signal: 0 });
  assert.deepEqual(taps([1]), { lane: 0, signal: 1 });
  assert.deepEqual(taps([1, -1]), { lane: 0, signal: 0 });
  assert.deepEqual(taps([1, 1, 1, 1]), { lane: 1, signal: 0 });
  assert.deepEqual(taps([1, 1, -1, -1]), { lane: 0, signal: 0 });
  assert.deepEqual(taps([-1, -1]), { lane: 0, signal: 0 });
});

test('only a clear wake behind a moving rival gives an acceleration advantage', () => {
  const road = { wet: true, info: () => ({ k: 0.01 }) };
  const truck = () => new BattleTruck(road, { mass: 4000 });
  const p = truck(), solo = truck(), rival = { s: p.s + 25, d: p.d, v: 30 };
  p.v = solo.v = 33;
  assert.ok(inDraft(p, rival, []));
  assert.ok(!inDraft(p, { ...rival, d: LANE.pass }, []));
  assert.ok(!inDraft(p, { ...rival, s: p.s - 25 }, []));
  assert.ok(!inDraft(p, { ...rival, s: p.s + 65 }, []));
  assert.ok(!inDraft(p, rival, [{ dir: 1, s: p.s + 15, d: p.d }]));
  const input = { throttle: 1, brake: 0, laneTarget: LANE.travel };
  for (let i = 0; i < 120; i++) {
    p.step(1/30, { ...input, draft: true }); solo.step(1/30, input);
  }
  assert.ok(p.v > solo.v + 1);
  assert.equal(p.d, LANE.travel);
  for (let i = 0; i < 90; i++) p.step(1/30, { ...input, laneTarget: LANE.pass });
  assert.ok(Math.abs(p.d - LANE.pass) < 0.02);
  assert.equal(p.cargoHealth, 100);
});

test('the first crossing within the time limit wins, including crossings on the same frame', () => {
  const race = (p0, p1, r0, r1, hp = 100, left = 1) => raceOutcome(100, p0, p1, r0, r1, hp, left, 0.05);
  assert.equal(race(99, 101, 98, 101), 'win');
  assert.equal(race(98, 101, 99, 101), 'rival');
  assert.equal(race(80, 81, 98, 99), null);
  assert.equal(race(98, 101, 80, 81, 100, 0.02), 'time');
  assert.equal(race(98, 101, 80, 81, 100, 0.04), 'win');
  assert.equal(race(99, 101, 80, 81, 0), 'cargo');
});

test('trucks swapping noses do not repeatedly trigger a lead change', () => {
  const offsets = [-60, 1, -1, 7, 8, 2, -2, 5, -8, 3, 10];
  const changes = [];
  let ahead = false;
  for (const [i, gap] of offsets.entries()) {
    const now = raceLead(ahead, gap);
    if (now && !ahead) changes.push(i);
    ahead = now;
  }
  assert.deepEqual(changes, [4, 10]);
});

test('lane changes ease in and out, and keep their momentum when redirected', () => {
  for (const fps of [20, 60, 120]) {
    const p = new BattleTruck({ info: () => ({ k: 0 }) }, { mass: 4000 });
    p.v = 28;
    const dt = 1 / fps, velocities = [];
    const move = (target) => {
      const prev = p.d;
      p.step(dt, { laneTarget: target, throttle: 1, brake: 0 });
      return (p.d - prev) / dt;
    };
    for (let i = 0; i < 3 * fps; i++) velocities.push(move(LANE.pass));
    const peak = Math.max(...velocities);
    assert.ok(peak > 3 && peak <= 3.81);
    assert.ok(velocities[0] < peak / 4 && velocities.at(-1) < 0.03);
    assert.ok(velocities.every((v) => v >= 0));
    assert.ok(Math.abs(p.d - LANE.pass) < 0.01);
    for (let i = 0; i < fps / 2; i++) move(LANE.travel);
    assert.ok(move(LANE.pass) < 0, 'reversing must not snap the lateral velocity');
    for (let i = 0; i < 3 * fps; i++) move(LANE.pass);
    assert.ok(Math.abs(p.d - LANE.pass) < 0.01);
  }
});

test('auto throttle waits for the start, yields to both brakes, and resumes on release', () => {
  const p = new BattleTruck({ info: () => ({ k: 0 }) }, { mass: 4000 });
  const step = (overrides) => p.step(1 / 30, { laneTarget: LANE.travel, throttle: 0, brake: 0, autoThrottle: true, ...overrides });
  step({ hold: true }); assert.equal(p.v, 0);
  step({ autoThrottle: false }); assert.equal(p.v, 0);
  for (let i = 0; i < 60; i++) step();
  const cruising = p.v;
  assert.ok(cruising > 5);
  step({ brake: 1, throttle: 1 }); assert.ok(p.v < cruising && p.throttle === 0);
  const braking = p.v;
  step({ exhaust: true }); assert.ok(p.v < braking && p.exhaustOn);
  const coasting = p.v;
  step(); assert.ok(p.v > coasting);
  step({ autoThrottle: false }); assert.equal(p.throttle, 0);
});

test('impacts extinguish cargo lamps and reduce the victory award; a write-off ends the race', () => {
  const p = new BattleTruck({ wet: false }, { mass: 4000 });
  p.collide(-2, 10);
  assert.equal(cargoLamps(p.cargoHealth), 4);
  assert.equal(battleAward(1200, 'win', p.cargoHealth), 1000);
  assert.equal(battleAward(1200, 'rival', p.cargoHealth), 0);
  p.collide(-5, 20); p.collide(-5, 20);
  assert.equal(cargoLamps(p.cargoHealth), 0);
  assert.equal(raceOutcome(1000, 100, 101, 80, 81, p.cargoHealth, 10, 1/60), 'cargo');
  assert.equal(battleAward(1200, 'cargo', p.cargoHealth), 0);
});
