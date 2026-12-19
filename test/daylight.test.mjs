import test from 'node:test';
import assert from 'node:assert/strict';
import { MeshStandardMaterial, Scene, Texture } from 'three';
import { STAGES, departurePeriod } from '../src/data.js';
import { BATTLES } from '../src/battle.js';
import { driveLighting, LampLights, makeSky } from '../src/env.js';
import { Road } from '../src/road.js';
import { setEnvLevel, trackEnv, useEnvironment } from '../src/assets.js';

test('both campaigns open in daylight and retain sunset, clear night and rainy night drives', () => {
  for (const stages of [STAGES, BATTLES]) {
    const periods = stages.map(s => departurePeriod(s.start));
    assert.equal(periods[0], 'day');
    assert.ok(periods.includes('dusk'));
    for (const weather of ['clear', 'rain']) {
      assert.ok(stages.some((s, i) => periods[i] === 'night' && s.weather === weather));
    }
    for (const [i, stage] of stages.entries()) {
      const rain = stage.weather === 'rain';
      const sky = makeSky(driveLighting(periods[i], rain));
      assert.equal(sky.children.some(o => o.isPoints), !rain && periods[i] === 'night');
      assert.equal(sky.userData.mat.uniforms.uDisk.value > 0, !rain);
    }
  }
});

test('daytime road lamps stay off outside but the tunnel retains light on entry and exit', () => {
  const road = new Road(BATTLES[0], {}, new Scene());
  const lights = new LampLights(new Scene());
  const tunnel = road.zones.find(z => z.type === 'tunnel');
  for (const [s, lit] of [[30, false], [tunnel.s0 + 100, true], [tunnel.s1 + 100, false]]) {
    lights.update(1 / 60, road, s);
    assert.equal(lights.lights.some(l => l.intensity > 0), lit);
    assert.equal(road.headlightsOn(road.zoneAt(s)), lit);
  }
});

test('chrome reflects the drive period, dims in tunnels, and returns to the night garage look', () => {
  const envs = { night: new Texture(), day: new Texture(), duskRain: new Texture() };
  const a = { envs, env: envs.night, envMats: new Set(), renderer: null };
  const chrome = trackEnv(a, new MeshStandardMaterial({ envMap: envs.night, envMapIntensity: 1.6 }));
  const matte = trackEnv(a, new MeshStandardMaterial());
  assert.deepEqual([...a.envMats], [chrome]);

  useEnvironment(a, 'day');
  assert.equal(chrome.envMap, envs.day);
  useEnvironment(a, 'dusk', true);
  assert.equal(chrome.envMap, envs.duskRain);
  setEnvLevel(a, 0.25);
  assert.equal(chrome.envMapIntensity, 0.4);
  setEnvLevel(a, 1);
  useEnvironment(a, 'night');
  assert.equal(chrome.envMapIntensity, 1.6);
  assert.equal(chrome.envMap, envs.night);
  assert.equal(matte.envMap, null);
});
