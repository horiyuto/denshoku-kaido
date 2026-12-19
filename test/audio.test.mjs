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

test('saves without a valid station start with the recorded song and the cycle includes OFF', () => {
  assert.equal(radioChoice(undefined), 'rock');
  assert.equal(radioChoice('constructor'), 'rock');
  assert.equal(radioChoice('off'), 'off');
  assert.equal(nextRadio('rock'), 'enka');
  assert.equal(nextRadio('enka'), 'neon');
  assert.equal(nextRadio('neon'), 'off');
  assert.equal(nextRadio('off'), 'rock');
});

test('the recorded song keeps one looping source, resumes where it stopped and restarts on a new run', () => {
  const audio = new AudioEngine();
  const node = () => new Proxy(() => {}, { get: (f, k) => (f[k] ??= node()), apply: () => node() });
  const gain = () => ({ gain: { value: 1, setValueAtTime() {}, setTargetAtTime(v) { this.value = v; } }, connect: (n) => n, disconnect() {} });
  const sources = [];
  audio.ctx = {
    state: 'running', currentTime: 0, createGain: gain,
    createBufferSource() { const s = { connect: (n) => n, start(_, offset) { this.from = offset; }, stop() { this.stopped = true; } }; sources.push(s); return s; },
  };
  for (const k of ['P', 'engineTone', 'engineGain', 'cabLP', 'wind', 'tire', 'wet', 'rain', 'scrape', 'skid', 'turbo', 'turboG', 'hiss',
    'verbSend', 'bedShelf', 'bedGain', 'radioMix', 'hornG', 'bus']) audio[k] = node();
  audio.master = gain(); audio.songMix = gain(); audio.ready = true;
  const { song } = RADIO_TRACKS.rock;
  const entry = { state: 'ready', buffer: {} };
  audio.songs.set(song.url, entry);
  const drive = () => audio.update(0.016, { rpm: 600, load: 0, boost: 0, v: 0, slide: 0 });

  audio.setScene('drive');
  drive(); drive();
  assert.equal(sources.length, 1, 'repeated frames never add a second source');
  assert.deepEqual([sources[0].from, sources[0].loop, sources[0].loopStart, sources[0].loopEnd], [0, true, song.loopStart, song.loopEnd]);
  assert.ok(audio.songMix.gain.value > 0);

  audio.ctx.currentTime = 120;
  audio.setScene('pause');
  assert.ok(sources[0].stopped);
  drive();
  assert.equal(sources.length, 1, 'nothing plays while paused');
  audio.setScene('drive');
  drive();
  assert.equal(sources.length, 2);
  assert.ok(Math.abs(sources[1].from - (song.loopStart + (120 - song.loopStart) % (song.loopEnd - song.loopStart))) < 1e-9,
    'a wrapped position resumes inside the loop');

  audio.setScene('menu'); audio.setScene('drive');
  drive();
  assert.ok(sources[1].stopped);
  assert.equal(sources.length, 3);
  assert.equal(sources[2].from, 0, 'a new run starts from the intro');

  let fallback = 0;
  audio._bgm = (station) => { if (station === RADIO_TRACKS.rock) fallback++; };
  entry.state = 'failed';
  audio.setTrack('enka'); audio.setTrack('rock');
  drive();
  assert.equal(sources.length, 3, 'a failed download does not start the recording');
  assert.equal(fallback, 1, 'the synthesized arrangement plays instead');
});
