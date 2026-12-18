import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioEngine } from '../src/audio.js';
import { RADIO_TRACKS, radioChoice, nextRadio } from '../src/radio.js';

test('a later activated gesture can resume the same context even while the first request waits', async () => {
  const audio = new AudioEngine();
  let release, activated = false;
  const pending = new Promise((resolve) => { release = resolve; });
  audio.ctx = {
    state: 'suspended',
    resume() {
      if (activated) { this.state = 'running'; release(); }
      return pending;
    },
  };
  const first = audio.init();
  activated = true;
  const fromTap = audio.init();
  assert.equal(audio.ctx.state, 'running');
  await Promise.all([first, fromTap]);
});

test('radio resumes without backfilling stale notes or keeping the previous arrangement connected', () => {
  const audio = new AudioEngine();
  const gain = () => ({ connect() {}, disconnect() { this.disconnected = true; } });
  audio.ctx = { currentTime: 1, createGain: gain };
  audio._cutRadio();
  const times = [];
  audio._pluck = (_, __, t) => times.push(t);
  audio._lead = audio._drum = audio._burst = () => {};
  audio._bgm(RADIO_TRACKS.enka);
  assert.equal(audio.bgmStep, 1);
  audio.ctx.currentTime = 31;
  audio._bgm(RADIO_TRACKS.enka);
  assert.equal(audio.bgmStep, 2);
  assert.deepEqual(times, [1.035], 'the missed interval does not produce a burst of old plucks');
  audio.ctx.currentTime = audio.bgmNext;
  audio._bgm(RADIO_TRACKS.enka);
  assert.ok(times.slice(1).every(t => t >= 31));
  const previous = audio.bgm;
  audio.setTrack('neon');
  assert.ok(previous.disconnected);
  assert.equal(audio.bgmStep, 0);
  assert.equal(audio.bgmNext, null);
});

test('saves without a valid station start with the original and the cycle includes OFF', () => {
  assert.equal(radioChoice(undefined), 'enka');
  assert.equal(radioChoice('constructor'), 'enka');
  assert.equal(radioChoice('off'), 'off');
  assert.equal(nextRadio('enka'), 'neon');
  assert.equal(nextRadio('neon'), 'off');
  assert.equal(nextRadio('off'), 'enka');
});
