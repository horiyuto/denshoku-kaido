import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, RIVALS } from '../src/data.js';
import { PRESETS, PRESET_FILTERS, RIVAL_FIRST, presetSpec, rivalPresetId, rivalWithPreset } from '../src/presets.js';
import { vehicleLayout, CHASSIS } from '../src/vehicleSpec.js';

test('every sample truck is built only from existing parts and no two are the same', () => {
  const seen = new Map();
  for (const p of PRESETS) {
    for (const [k, v] of Object.entries(p.cfg)) {
      const part = PARTS.find((x) => x.key === k);
      assert.ok(part && part.options[v], `${p.id}: ${k}=${v}`);
    }
    const sig = JSON.stringify(Object.entries(p.cfg).sort());
    assert.ok(!seen.has(sig), `${p.id} duplicates ${seen.get(sig)}`);
    seen.set(sig, p.id);
  }
  assert.equal(new Set(PRESETS.map((p) => p.id)).size, PRESETS.length);
});

test('tractor-head samples are shown and filtered as heads without a bed', () => {
  const heads = PRESETS.filter((p) => CHASSIS[p.cfg.chassis || 0].tractor && !CHASSIS[p.cfg.chassis || 0].trailer);
  assert.ok(heads.length >= 6);
  const box = PRESET_FILTERS.find((f) => f.key === 'box');
  for (const p of heads) {
    assert.match(presetSpec(p), /単体（荷台なし）/);
    assert.ok(!box.test(p), `${p.id} is not a box truck`);
  }
});

test('rivals drive seven different sample trucks on the first lap and others later, always the same per lap', () => {
  const first = RIVALS.map((_, i) => rivalPresetId(i, 1));
  assert.deepEqual(first, RIVAL_FIRST);
  assert.equal(new Set(first).size, RIVALS.length);
  const later = new Set();
  for (let lap = 2; lap < 2 + Math.ceil(PRESETS.length / RIVALS.length); lap++) {
    const ids = RIVALS.map((_, i) => rivalPresetId(i, lap));
    assert.equal(new Set(ids).size, RIVALS.length, `lap ${lap} has no repeats`);
    for (const id of ids) { assert.ok(!first.includes(id)); later.add(id); }
  }
  assert.equal(later.size, PRESETS.length - RIVAL_FIRST.length, 'later laps go through every other sample');
  const a = rivalWithPreset(RIVALS[2], 2, 3), b = rivalWithPreset(RIVALS[2], 2, 3);
  assert.deepEqual(a.config, b.config, 'intro, race and rematch get the same truck');
  assert.equal(a.andonText, RIVALS[2].andonText, 'the rival keeps their own name board');
});

test('trucks are no longer all 12 m: size follows the chassis', () => {
  const len = (chassis, cargo = 0) => vehicleLayout({ chassis, cargo }).length;
  const kei = CHASSIS.findIndex((c) => c.k < 0.7), mid = CHASSIS.findIndex((c) => c.name.startsWith('中型'));
  const trailer = CHASSIS.findIndex((c) => c.trailer);
  assert.ok(len(kei, 5) < 5, 'light truck');
  assert.ok(len(mid) > 8 && len(mid) < 11, 'medium truck');
  assert.ok(Math.abs(len(0) - 12.2) < 0.3, 'the large 4-axle truck keeps its 12 m');
  assert.ok(len(trailer) > 15, 'tractor-trailer');
  assert.ok(vehicleLayout({ chassis: kei }).halfW < vehicleLayout({ chassis: 0 }).halfW);
});
