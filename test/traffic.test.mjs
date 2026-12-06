import test from 'node:test';
import assert from 'node:assert/strict';
import { LANE } from '../src/road.js';
import { Traffic } from '../src/vehicles.js';

const player = { s: 20, d: LANE.travel, vs: 22, len: 12, psi: 0 };
const car = (s, d = LANE.travel, dir = 1) => ({
  s, d, dir, target: d, responds: true, len: 4, wid: 1.7, type: 'sedan', agg: 1, ddot: 0,
  v: 24, v0: 24, hitT: 0, laneT: 20, flash: 0, setBrake() {},
});
function traffic(...cars) {
  return Object.assign(Object.create(Traffic.prototype), {
    cars, inited: true, spawnT: 100, r: () => 0.5,
    road: { stage: { classic: true }, total: 5000, n: 1, KMAX: [0], limitAt: () => 80 },
  });
}

test('a horn opens a gap by acceleration, not a lane change; PA moves only the first car', () => {
  const c = car(60), solo = car(60), t = traffic(c), control = traffic(solo);
  for (let i = 0; i < 60; i++) {
    t.update(1/30, player, null, [], i === 0);
    control.update(1/30, player, null, [], false);
  }
  assert.ok(c.v > solo.v + 1 && c.s > solo.s + 1);
  assert.equal(c.d, LANE.travel);
  const front = car(55), second = car(95), other = car(90, LANE.oncTravel, -1);
  const yielding = traffic(second, other, front);
  for (let i = 0; i < 90; i++) yielding.update(1/30, player, null, [], false, i === 0);
  assert.ok(front.d > LANE.travel + 2);
  assert.equal(second.target, LANE.travel);
  assert.equal(other.target, LANE.oncTravel);
});

test('unresponsive drivers shield the queue, and requests cannot push cars into an occupied lane', () => {
  const c = car(55), behind = car(10), far = car(103), second = car(85);
  const t = traffic(second, far, behind, c);
  c.responds = false;
  for (let i = 0; i < 20; i++) t._requestPassage(player, null, true, true);
  assert.ok(t.cars.every(o => !o.hurryT && o.target === o.d));
  c.responds = true;
  t._requestPassage(player, car(40), true, true);
  assert.ok(!c.hurryT);
  t._requestPassage(player, car(58, LANE.pass), false, true);
  assert.equal(c.target, LANE.travel);
  t.cars.push(car(58, LANE.pass));
  t._requestPassage(player, null, false, true);
  assert.equal(c.target, LANE.travel);
  const blocked = car(55), queue = traffic(blocked, car(67));
  queue.update(1/30, player, null, [], true);
  assert.ok(blocked.v < 24, 'a willing driver still brakes behind traffic');
  traffic(far, behind)._requestPassage(player, null, true, true);
  assert.ok(!far.hurryT && !behind.hurryT && far.target === far.d && behind.target === behind.d);
});
