import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, DEFAULT_CONFIG } from '../src/data.js';
import { PART_VIEWS, HOME_VIEW, tryOnInfo, presetTryOn, partView, stepOption, freeArea, fitZoom } from '../src/tryon.js';

const save = () => ({
  money: 300000,
  config: { ...DEFAULT_CONFIG, bumper: 1, markers: 1 },
  owned: { bumper: [0, 1], markers: [0, 1] },
});

test('trying on shows the result of a purchase without touching money, parts or the save', () => {
  const st = save();
  const before = JSON.stringify(st);
  const big = tryOnInfo(st, 'bumper', 2);
  assert.equal(JSON.stringify(st), before);
  assert.equal(big.config.bumper, 2);
  assert.equal(big.config.markers, 1, 'other equipped parts stay on the truck');
  assert.deepEqual([big.decoBefore, big.decoAfter, big.decoGain], [18, 30, 12]);
  assert.deepEqual([big.owned, big.equipped, big.affordable, big.moneyAfter], [false, false, true, 20000]);

  const long = tryOnInfo(st, 'bumper', 3);
  assert.deepEqual([long.affordable, long.shortfall], [false, 220000]);
  const back = tryOnInfo(st, 'bumper', 0);
  assert.deepEqual([back.owned, back.price, back.decoGain], [true, 0, -10]);
  assert.ok(tryOnInfo(st, 'bumper', 1).equipped);
});

test('browsing options in the fitting card wraps around the category', () => {
  const bumper = PARTS.find((p) => p.key === 'bumper'), last = bumper.options.length - 1;
  assert.equal(stepOption(bumper, last, 1), 0);
  assert.equal(stepOption(bumper, 0, -1), last);
});

test('trying a whole sample truck buys only the chosen parts and never touches the save', () => {
  const st = save();
  const before = JSON.stringify(st);
  const cfg = { ...DEFAULT_CONFIG, bumper: 1, markers: 2, chassis: 4, paint: 6 };
  const all = presetTryOn(st, cfg);
  assert.equal(JSON.stringify(st), before);
  assert.deepEqual(all.rows.map((r) => r.key).sort(), ['chassis', 'markers', 'paint'], 'the owned, equipped bumper is not listed');
  const paint = PARTS.find((p) => p.key === 'paint').options[6].price, chassis = PARTS.find((p) => p.key === 'chassis').options[4].price;
  const markers = PARTS.find((p) => p.key === 'markers').options[2].price;
  assert.equal(all.price, paint + chassis + markers);
  const some = presetTryOn(st, cfg, new Set(['paint']));
  assert.deepEqual([some.config.paint, some.config.chassis, some.config.markers], [6, 0, 1], 'unchosen parts stay as equipped');
  assert.equal(some.price, paint);
  st.owned.paint = [0, 6];
  assert.equal(presetTryOn(st, cfg, new Set(['paint'])).price, 0, 'owned parts are swapped for free');
});

test('a tractor-head sample never charges for an invisible bed nor takes the player\'s bed off', () => {
  const st = { money: 300000, config: { ...DEFAULT_CONFIG, cargo: 5, load: 2, boxArt: 3, bodyColor: 4 }, owned: { cargo: [0, 5], load: [0, 2], boxArt: [0, 3], bodyColor: [0, 4] } };
  const head = presetTryOn(st, { chassis: 9, cargo: 20, paint: 7 });
  assert.deepEqual(head.rows.map((r) => r.key).sort(), ['chassis', 'paint']);
  assert.deepEqual([head.config.cargo, head.config.load, head.config.boxArt, head.config.bodyColor], [5, 2, 3, 4]);
  const chassis = PARTS.find((p) => p.key === 'chassis').options[9].price, paint = PARTS.find((p) => p.key === 'paint').options[7].price;
  assert.equal(head.price, chassis + paint);
  // 箱の絵は箱の見本だけ、積荷は積める荷台の見本だけが差として出る
  const box = presetTryOn(st, { cargo: 1, boxArt: 0, load: 0 });
  assert.deepEqual(box.rows.map((r) => r.key).sort(), ['bodyColor', 'boxArt', 'cargo']);
  assert.equal(box.config.load, 2, 'the load the box cannot carry stays owned and equipped');
});

test('part views follow the ends of a short truck', () => {
  const short = { k: 0.6, length: 3.7, front: -1.85, rear: 1.85, cabFront: -1.7, bodyMid: 0.6, height: 2.1 };
  const bumper = partView('bumper', short), rear = partView('rear', short);
  assert.ok(Math.abs(bumper.target[2] - short.front) < 0.3, 'bumper view aims at the front');
  assert.ok(Math.abs(rear.target[2] - short.rear) < 0.3, 'rear view aims at the tail');
  assert.ok(bumper.dist < PART_VIEWS.bumper.dist);
  assert.deepEqual(partView('bumper'), PART_VIEWS.bumper, 'without a size the reference truck is used');
});

test('every part has a camera view so the try-on shows where it goes', () => {
  for (const p of PARTS) assert.ok(PART_VIEWS[p.key], p.key);
});

test('the truck is framed in the screen area the menu leaves free', () => {
  const pc = freeArea(1280, 720, { left: 16, top: 16, right: 456, bottom: 704 });
  assert.deepEqual(pc, { x: 456 / 1280, y: 0, w: 824 / 1280, h: 1 });
  assert.equal(fitZoom(pc, 1280, 720, HOME_VIEW), 1);

  const phone = freeArea(390, 844, { left: 8, top: 420, right: 382, bottom: 836 });
  assert.deepEqual(phone, { x: 0, y: 0, w: 1, h: 420 / 844 });
  const strip = freeArea(390, 844, { left: 8, top: 253, right: 382, bottom: 836 });
  const z = fitZoom(strip, 390, 844, HOME_VIEW);
  assert.ok(z > 0.3 && z < 0.6, `whole truck must shrink into the top strip, got ${z}`);
});
