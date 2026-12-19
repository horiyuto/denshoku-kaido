import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, DEFAULT_CONFIG } from '../src/data.js';
import { PART_VIEWS, HOME_VIEW, tryOnInfo, stepOption, freeArea, fitZoom } from '../src/tryon.js';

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
  const bumper = PARTS.find((p) => p.key === 'bumper');
  assert.equal(stepOption(bumper, 3, 1), 0);
  assert.equal(stepOption(bumper, 0, -1), 3);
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
