// WebAudio によるサウンド合成（すべてオリジナル）
import { DEFAULT_RADIO, RADIO_TRACKS } from './radio.js';

const WORKLET = `
function mk(f, q) {
  const sr = sampleRate, w = 2 * Math.PI * f / sr, r = Math.exp(-Math.PI * (f / q) / sr);
  return { a1: 2 * r * Math.cos(w), a2: r * r, g: (1 - r * r) * 0.5, x1: 0, x2: 0, y1: 0, y2: 0 };
}
function run(o, x) {
  const y = o.g * (x - o.x2) + o.a1 * o.y1 - o.a2 * o.y2;
  o.x2 = o.x1; o.x1 = x; o.y2 = o.y1; o.y1 = y;
  return y;
}
class Diesel extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 600, automationRate: 'k-rate' },
      { name: 'load', defaultValue: 0, automationRate: 'k-rate' },
      { name: 'exb', defaultValue: 0, automationRate: 'k-rate' },
      { name: 'on', defaultValue: 1, automationRate: 'k-rate' },
    ];
  }
  constructor() {
    super();
    this.ph = 0; this.cyl = 0; this.env = 0; this.envN = 0; this.seed = 12345;
    this.var = [1, 0.84, 1.1, 0.92, 1.14, 0.88];
    this.r0 = mk(88, 5); this.r1 = mk(210, 4.5); this.r2 = mk(540, 3); this.r3 = mk(1900, 2.5);
    this.lp = 0; this.hp = 0; this.dc = 0; this.rpmS = 600; this.loadS = 0; this.exbS = 0; this.onS = 1;
  }
  rnd() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 4294967296; }
  process(_, outs, p) {
    const out = outs[0][0];
    const sr = sampleRate;
    const rpmT = p.rpm[0], loadT = p.load[0], exbT = p.exb[0], onT = p.on[0];
    const dE = Math.exp(-1 / (sr * 0.0045)), dN = Math.exp(-1 / (sr * 0.0012));
    for (let i = 0; i < out.length; i++) {
      this.rpmS += (rpmT - this.rpmS) * 0.0008;
      this.loadS += (loadT - this.loadS) * 0.002;
      this.exbS += (exbT - this.exbS) * 0.001;
      this.onS += (onT - this.onS) * 0.0004;
      const f = this.rpmS / 20;
      this.ph += (f / sr) * (1 + (this.rnd() - 0.5) * 0.04);
      if (this.ph >= 1) {
        this.ph -= 1;
        this.cyl = (this.cyl + 1) % 6;
        const L = this.loadS, X = this.exbS;
        const idleLope = this.rpmS < 800 ? 0.25 : 0.08;
        this.env = this.var[this.cyl] * (0.4 + L * 1.1 + X * 0.7) * (1 - idleLope + this.rnd() * idleLope * 2) * this.onS;
        this.envN = (0.25 + L * 0.8 + X * 0.3) * this.onS;
      }
      this.env *= dE; this.envN *= dN;
      const n = this.rnd() * 2 - 1;
      const x = this.env * (1 + 0.35 * n);
      let y = run(this.r0, x) * 2.2 + run(this.r1, x) * 1.3 + run(this.r2, x * (0.5 + 0.5 * n)) * (0.5 + this.loadS * 0.6);
      y += run(this.r3, n * this.envN) * 0.5;
      // 排気ブレーキ：こもった「ボボボ」
      this.lp += (n * this.env * this.exbS * 2.5 - this.lp) * 0.06;
      y += this.lp * 2.0;
      this.dc += (y - this.dc) * 0.0015;
      out[i] = Math.tanh((y - this.dc) * 1.6) * 0.8;
    }
    for (let c = 1; c < outs[0].length; c++) outs[0][c].set(out);
    return true;
  }
}
registerProcessor('diesel', Diesel);
`;

function noiseBuffer(ctx, sec = 2) {
  const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

function impulseResponse(ctx, sec, decay) {
  const len = ctx.sampleRate * sec;
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // 初期反射（トンネル壁）
      const er = i % Math.floor(ctx.sampleRate * 0.031) < 40 ? 1.5 : 0;
      d[i] = ((Math.random() * 2 - 1) + er * (Math.random() - 0.5)) * Math.pow(1 - t, decay);
    }
  }
  return b;
}

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);
// Engine/road bed level: shelf in dB below 220 Hz, gain linear.
export const BED = { off: { shelf: -8, gain: 0.55 }, radio: { shelf: -12, gain: 0.45 } };

export class AudioEngine {
  constructor() {
    this.ready = false;
    this.vol = 0.8;
    this.track = DEFAULT_RADIO;
    this.scene = 'menu';
    this.hidden = false;
    this.preview = false;
    this.bgmStep = 0;
    // Recorded songs: url -> { state: 'loading' | 'ready' | 'failed', data, buffer }
    this.songs = new Map();
    this.songSrc = null;
    this.songPos = 0;
  }

  async init() {
    if (!this.ctx) this._initGraph();
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  // Starts downloading the recording of a station early; playback still waits for a user gesture.
  prefetch(track = this.track) {
    const song = RADIO_TRACKS[track]?.song;
    if (!song || this.songs.has(song.url)) return;
    const entry = { state: 'loading', data: null, buffer: null };
    this.songs.set(song.url, entry);
    fetch(song.url)
      .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.arrayBuffer(); })
      .then((data) => { entry.data = data; this._decodeSongs(); })
      .catch((e) => this._songFailed(entry, e));
  }

  _decodeSongs() {
    if (!this.ctx) return;
    for (const entry of this.songs.values()) {
      if (!entry.data) continue;
      const data = entry.data;
      entry.data = null;
      // Older Safari only reports through the callbacks.
      new Promise((resolve, reject) => this.ctx.decodeAudioData(data, resolve, reject)?.then?.(resolve, reject))
        .then((buffer) => { entry.buffer = buffer; entry.state = 'ready'; })
        .catch((e) => this._songFailed(entry, e));
    }
  }

  _songFailed(entry, e) {
    entry.state = 'failed';
    console.warn('BGMの音源を読み込めませんでした。内蔵の演奏で代用します。', e);
  }

  _initGraph() {
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }));
    this.noise = noiseBuffer(ctx, 3);
    const master = (this.master = ctx.createGain());
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    master.connect(comp).connect(ctx.destination);
    this.out = comp;

    // 車内/車外の音色切替用
    this.cabLP = ctx.createBiquadFilter();
    this.cabLP.type = 'lowpass'; this.cabLP.frequency.value = 12000; this.cabLP.Q.value = 0.5;
    this.cabLP.connect(master);
    // トンネル残響
    this.verb = ctx.createConvolver();
    this.verb.buffer = impulseResponse(ctx, 2.6, 3.2);
    this.verbSend = ctx.createGain(); this.verbSend.gain.value = 0;
    this.cabLP.connect(this.verbSend).connect(this.verb).connect(master);
    this.bus = this.cabLP;
    // Continuous engine and road noise; its low end yields further while the radio plays.
    this.bedShelf = ctx.createBiquadFilter();
    this.bedShelf.type = 'lowshelf'; this.bedShelf.frequency.value = 220; this.bedShelf.gain.value = BED.off.shelf;
    this.bedGain = ctx.createGain(); this.bedGain.gain.value = BED.off.gain;
    this.bedShelf.connect(this.bedGain).connect(this.bus);
    const bed = this.bedShelf;

    // エンジン
    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0;
    this.engineTone = ctx.createBiquadFilter(); this.engineTone.type = 'lowpass'; this.engineTone.frequency.value = 2400;
    this.engineTone.connect(this.engineGain).connect(bed);
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 30;
    const g = ctx.createGain(); g.gain.value = 0.25;
    o.connect(g).connect(this.engineTone); o.start();
    this.fallback = o;
    this._loadDiesel();

    // 連続ノイズ系
    const loopNoise = (type, f, q, gain) => {
      const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
      src.playbackRate.value = 0.8 + Math.random() * 0.4;
      const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q;
      const g = ctx.createGain(); g.gain.value = gain;
      src.connect(flt).connect(g); src.start();
      return { src, flt, g };
    };
    this.wind = loopNoise('lowpass', 500, 0.7, 0); this.wind.g.connect(bed);
    this.tire = loopNoise('bandpass', 700, 0.8, 0); this.tire.g.connect(bed);
    this.wet = loopNoise('highpass', 2500, 0.5, 0); this.wet.g.connect(bed);
    this.rain = loopNoise('highpass', 4000, 0.4, 0); this.rain.g.connect(master);
    this.scrape = loopNoise('bandpass', 3200, 4, 0); this.scrape.g.connect(this.bus);
    this.skid = loopNoise('bandpass', 1100, 6, 0); this.skid.g.connect(this.bus);
    this.hiss = loopNoise('bandpass', 5200, 3, 0); this.hiss.g.connect(bed);
    // ターボの笛
    this.turbo = ctx.createOscillator(); this.turbo.type = 'sine'; this.turbo.frequency.value = 2000;
    this.turboG = ctx.createGain(); this.turboG.gain.value = 0;
    this.turbo.connect(this.turboG).connect(bed); this.turbo.start();
    // ホーン（持続）
    this.hornG = ctx.createGain(); this.hornG.gain.value = 0;
    const hornF = ctx.createBiquadFilter(); hornF.type = 'bandpass'; hornF.frequency.value = 900; hornF.Q.value = 0.7;
    for (const f of [277, 349, 415]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      o.connect(hornF); o.start();
    }
    const hornShape = ctx.createWaveShaper();
    hornShape.curve = new Float32Array(256).map((_, i) => Math.tanh((i / 128 - 1) * 3));
    hornF.connect(hornShape).connect(this.hornG).connect(master);

    // BGM バス
    this.radioMix = ctx.createGain(); this.radioMix.gain.value = 0;
    const radioLow = ctx.createBiquadFilter(); radioLow.type = 'highpass'; radioLow.frequency.value = 125;
    const radioHigh = ctx.createBiquadFilter(); radioHigh.type = 'lowpass'; radioHigh.frequency.value = 3200;
    this.radioMix.connect(radioLow).connect(radioHigh).connect(master);
    // Recorded songs keep their full range; only the station level and ducking apply.
    this.songMix = ctx.createGain(); this.songMix.gain.value = 0;
    this.songMix.connect(master);
    this._cutRadio();
    this._cutEffects();
    this._mixVolume();
    this.ready = true;
    this._decodeSongs();
  }

  async _loadDiesel() {
    const ctx = this.ctx;
    // Chromium treats a blob made by the standalone file as a different opaque origin.
    const standalone = location.protocol === 'file:';
    const url = standalone ? `data:text/javascript,${encodeURIComponent(WORKLET)}`
      : URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    try {
      await ctx.audioWorklet.addModule(url);
      this.engine = new AudioWorkletNode(ctx, 'diesel', { outputChannelCount: [1] });
      this.engine.connect(this.engineTone);
      this.P = (n) => this.engine.parameters.get(n);
      this.fallback.stop();
      this.fallback.disconnect();
      this.fallback = null;
    } catch (e) {
      console.warn('AudioWorklet unavailable, fallback engine', e);
    } finally {
      if (!standalone) URL.revokeObjectURL(url);
    }
  }

  get canPlay() { return this.ready && this.ctx.state === 'running' && this.vol > 0 && !this.hidden && this.scene !== 'pause'; }

  _mixVolume() {
    if (!this.master) return;
    this.master.gain.value = this.hidden || this.scene === 'pause' ? 0 : this.vol;
  }

  _cutEffects() {
    if (this.ctx) {
      this.fx?.disconnect();
      this.cabFx?.disconnect();
      this.fx = this.ctx.createGain();
      this.cabFx = this.ctx.createGain();
      this.fx.connect(this.master);
      this.cabFx.connect(this.bus);
      this.hornG.gain.cancelScheduledValues(this.ctx.currentTime);
      this.hornG.gain.value = 0;
      this.duckUntil = this._yk = 0;
    }
    if (this.speechLine) {
      window.speechSynthesis.cancel();
      this.speechLine = null;
    }
  }

  _cutRadio(reset = false) {
    if (this.ctx) {
      this.bgm?.disconnect();
      this.bgm = this.ctx.createGain();
      this.bgm.connect(this.radioMix);
      this._stopSong();
    }
    this.bgmNext = null;
    if (reset) { this.bgmStep = 0; this.songPos = 0; }
  }

  _stopSong() {
    const src = this.songSrc;
    if (!src) return;
    this.songSrc = null;
    this.songPos = this._songPosition(src);
    const t = this.ctx.currentTime;
    src.out.gain.setTargetAtTime(0, t, 0.012);
    try { src.stop(t + 0.08); } catch { /* already stopped */ }
    src.onended = () => src.out.disconnect();
  }

  // Song time of a playing source, folded into the loop once it has wrapped.
  _songPosition(src) {
    const p = src.offset + Math.max(0, this.ctx.currentTime - src.startedAt);
    return p < src.loopEnd ? p : src.loopStart + (p - src.loopStart) % (src.loopEnd - src.loopStart);
  }

  // At most one source plays; every start goes through here and only while the station may sound.
  _song(song, buffer) {
    if (this.songSrc) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = song.loopStart;
    src.loopEnd = song.loopEnd;
    src.out = ctx.createGain();
    if (this.songPos > 0) { src.out.gain.setValueAtTime(0, t); src.out.gain.setTargetAtTime(1, t, 0.015); }
    src.connect(src.out).connect(this.songMix);
    src.offset = Math.min(this.songPos, song.loopEnd - 0.01);
    src.startedAt = t;
    src.start(t, src.offset);
    this.songSrc = src;
  }

  setScene(scene) {
    if (scene === this.scene) return;
    const reset = scene === 'menu' || this.scene === 'menu';
    this.scene = scene;
    this.preview = false;
    this._cutRadio(reset);
    this._cutEffects();
    this._mixVolume();
  }

  setHidden(hidden) {
    this.hidden = hidden;
    if (hidden) { this._cutRadio(); this._cutEffects(); }
    this._mixVolume();
  }

  setVolume(v) {
    if (this.vol === v) return;
    this.vol = v;
    if (!v) { this._cutRadio(); this._cutEffects(); }
    this._mixVolume();
  }

  setTrack(track) {
    if (track === this.track) return;
    this.track = track;
    this._cutRadio(true);
    this.prefetch(track);
  }

  setPreview(on) {
    if (on === this.preview) return;
    this.preview = on;
    this._cutRadio(true);
  }

  announce(text) {
    if (!this.canPlay) return;
    this.event({ type: 'cb' });
    const synth = window.speechSynthesis;
    if (!synth || synth.speaking || synth.pending) return;
    const voice = synth.getVoices().find((v) => v.localService && /^ja(?:-|$)/i.test(v.lang));
    if (!voice) return; // The on-screen announcement also works without an offline Japanese voice.
    const line = new SpeechSynthesisUtterance(text);
    line.voice = voice; line.lang = voice.lang; line.volume = this.vol * 0.85;
    line.onend = line.onerror = () => { if (this.speechLine === line) this.speechLine = null; };
    this.speechLine = line;
    synth.speak(line);
  }

  update(dt, st) {
    if (!this.canPlay) return;
    const t = this.ctx.currentTime;
    const k = 0.05;
    const v = Math.abs(st.v || 0);
    if (this.P) {
      this.P('rpm').setTargetAtTime(st.rpm, t, 0.02);
      this.P('load').setTargetAtTime(st.load, t, 0.05);
      this.P('exb').setTargetAtTime(st.exhaust ? 1 : 0, t, 0.06);
      this.P('on').setTargetAtTime(st.engineOn === false ? 0 : 1, t, 0.3);
    } else if (this.fallback) this.fallback.frequency.setTargetAtTime(st.rpm / 20, t, 0.03);
    const cab = !!st.cab;
    this.engineTone.frequency.setTargetAtTime(cab ? 1100 + st.load * 900 : 2600 + st.load * 1800, t, 0.1);
    this.engineGain.gain.setTargetAtTime(st.engineOn === false ? 0 : (cab ? 0.42 : 0.6) * (0.75 + st.load * 0.35), t, 0.1);
    this.cabLP.frequency.setTargetAtTime(cab ? 3800 : 14000, t, 0.2);
    this.wind.g.gain.setTargetAtTime(Math.min(0.5, v * v * (cab ? 0.0002 : 0.00045)), t, k);
    this.wind.flt.frequency.setTargetAtTime(300 + v * 25, t, k);
    this.tire.g.gain.setTargetAtTime(Math.min(0.3, v * 0.009), t, k);
    this.tire.flt.frequency.setTargetAtTime(400 + v * 18, t, k);
    this.wet.g.gain.setTargetAtTime(st.wet ? Math.min(0.25, v * 0.012) : 0, t, k);
    this.rain.g.gain.setTargetAtTime(st.rain ? (st.tunnel ? 0.01 : cab ? 0.1 : 0.16) : 0, t, 0.3);
    this.scrape.g.gain.setTargetAtTime(st.scrape ? Math.min(0.6, 0.15 + v * 0.03) : 0, t, 0.03);
    this.skid.g.gain.setTargetAtTime(!st.wet && st.slide > 0.15 ? Math.min(0.35, st.slide * 0.5) : 0, t, 0.05);
    this.turbo.frequency.setTargetAtTime(1500 + st.boost * 5200, t, 0.08);
    this.turboG.gain.setTargetAtTime(st.boost * (cab ? 0.012 : 0.02), t, 0.08);
    this.hiss.g.gain.setTargetAtTime(st.boost * 0.05, t, 0.08);
    this.verbSend.gain.setTargetAtTime(st.tunnel ? 0.55 : 0, t, 0.25);
    const track = this.preview && this.track === 'off' ? DEFAULT_RADIO : this.track;
    const radio = track !== 'off' && (this.scene === 'drive' || this.preview);
    const mix = radio ? BED.radio : BED.off;
    this.bedShelf.gain.setTargetAtTime(mix.shelf, t, 0.35);
    this.bedGain.gain.setTargetAtTime(mix.gain, t, 0.35);
    if (radio) {
      const level = this.speechLine || t < this.duckUntil ? 0.14 : this.preview ? 0.55 : 0.48;
      const station = RADIO_TRACKS[track];
      const song = station.song && this.songs.get(station.song.url);
      if (station.song && !song) this.prefetch(track);
      if (song?.state === 'ready') {
        this.songMix.gain.setTargetAtTime(level * station.song.gain, t, 0.055);
        this._song(station.song, song.buffer);
      } else if (!station.song || song?.state === 'failed') {
        this.radioMix.gain.setTargetAtTime(level, t, 0.055);
        this._bgm(station);
      }
    }
  }

  // 一発もの
  _burst(dur, type, f, q, gain, dest = this.cabFx, attack = 0.005, t = this.ctx.currentTime) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt).connect(g).connect(dest);
    src.start(t, Math.random() * 2); src.stop(t + dur + 0.05);
    return { flt, t };
  }
  _tone(f, dur, type = 'sine', gain = 0.2, dest = this.cabFx, f2 = null, delay = 0) {
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }

  event(e) {
    if (!this.canPlay) return;
    switch (e.type) {
      case 'air': { // エアブレーキの「プシュー」
        const b = this._burst(e.soft ? 0.5 : 1.1, 'highpass', 1800, 0.6, e.soft ? 0.12 : 0.3, this.cabFx, 0.01);
        b.flt.frequency.exponentialRampToValueAtTime(900, b.t + 1);
        break;
      }
      case 'blowoff': {
        const b = this._burst(0.7, 'bandpass', 3500, 1.2, 0.18 * Math.min(1, e.amount + 0.3), this.cabFx, 0.01);
        b.flt.frequency.exponentialRampToValueAtTime(1200, b.t + 0.6);
        break;
      }
      case 'shift': this._burst(0.12, 'lowpass', 500, 1, 0.12); break;
      case 'grind': this._burst(0.35, 'bandpass', 2400, 8, 0.25); this._tone(180, 0.3, 'sawtooth', 0.08); break;
      case 'reverse': this._tone(1100, 0.25, 'square', 0.04); this._tone(1100, 0.25, 'square', 0.04, this.cabFx, null, 0.5); break;
      case 'impact': {
        const s = Math.min(1, e.strength / 12);
        this._burst(0.25 + s * 0.6, 'lowpass', 900 + s * 2500, 0.7, 0.3 + s * 0.6);
        this._tone(70, 0.4 + s * 0.4, 'sine', 0.3 + s * 0.5, this.cabFx, 35);
        if (e.kind !== 'rail') this._burst(0.5, 'highpass', 4000, 1, 0.2 * s + 0.05, this.cabFx, 0.02); // ガラス
        break;
      }
      case 'rollover':
        this._burst(2.5, 'lowpass', 1500, 0.5, 0.9, this.cabFx, 0.05);
        this._tone(55, 2, 'sine', 0.8, this.cabFx, 30);
        break;
      case 'carHorn':
        this._tone(415, 0.35, 'square', 0.05); this._tone(523, 0.35, 'square', 0.04);
        break;
      case 'rivalHorn': this.airHorn(0.9, [233, 294, 349]); break;
      case 'cb': this._duck(0.65); this._burst(0.18, 'bandpass', 1700, 1.5, 0.2, this.fx); break;
      case 'orbis': this._burst(0.05, 'highpass', 6000, 1, 0.3, this.fx); break;
      case 'blink': this._burst(0.035, 'bandpass', e.on ? 2600 : 1800, 5, 0.16, this.fx, 0.002); break;
      case 'draft':
        this._burst(0.45, 'bandpass', 950, 1, 0.13);
        this._tone(NOTE(76), 0.22, 'sine', 0.07, this.fx, null, 0.08);
        break;
      case 'fade': break;
      case 'money': this._chime([84, 88, 92], 0.08); break;
      case 'ui': this._tone(NOTE(81), 0.08, 'triangle', 0.08, this.fx); break;
      case 'count':
        this._duck(e.go ? 0.65 : 0.35);
        this._tone(NOTE(e.go ? 84 : 72), e.go ? 0.48 : 0.20, 'square', 0.065, this.fx);
        break;
      case 'split':
        this._duck(0.8);
        this._chime(e.won ? [72, 76, 81] : [70, 65], 0.10);
        break;
      case 'lead':
        this._duck(0.85);
        this._chime([64, 69, 72, 76], 0.075);
        break;
      case 'raceFinish':
        this._duck(1.25);
        this._chime(e.won ? [69, 76, 81, 84] : [69, 64, 57], 0.15);
        break;
    }
  }

  _duck(seconds) { this.duckUntil = Math.max(this.duckUntil, this.ctx.currentTime + seconds); }

  _chime(notes, spacing) {
    notes.forEach((note, i) => this._tone(NOTE(note), i === notes.length - 1 ? 0.36 : 0.20, 'triangle', 0.11, this.fx, null, i * spacing));
  }

  horn(on) {
    if (!this.canPlay) return;
    const t = this.ctx.currentTime;
    this.hornG.gain.setTargetAtTime(on ? 0.22 : 0, t, on ? 0.015 : 0.05);
  }

  // ガレージでの試し鳴らし（0 = 純正、1・3 = 3連、2 = 5連）
  honk(level) {
    if (!this.canPlay) return;
    if (level > 0) { this.yankee(level === 1 || level === 3 ? 0 : 1); return; }
    const t = this.ctx.currentTime;
    this.hornG.gain.setTargetAtTime(0.22, t, 0.015);
    this.hornG.gain.setTargetAtTime(0, t + 0.45, 0.05);
  }

  airHorn(dur, freqs, delay = 0) {
    if (!this.canPlay) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.03); g.gain.setValueAtTime(0.16, t + dur - 0.05); g.gain.linearRampToValueAtTime(0, t + dur);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1000; f.Q.value = 0.8;
    f.connect(g).connect(this.fx);
    for (const fr of freqs) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr;
      o.connect(f); o.start(t); o.stop(t + dur + 0.05);
    }
  }

  // 5連ヤンキーホーン（オリジナルのフレーズ）
  yankee(style = 0) {
    if (!this.canPlay || this._yk > this.ctx.currentTime) return;
    const P = [
      [[69, 0.18], [72, 0.18], [74, 0.18], [76, 0.36], [74, 0.18], [72, 0.5]],
      [[64, 0.16], [69, 0.16], [72, 0.16], [76, 0.16], [77, 0.32], [76, 0.16], [72, 0.16], [69, 0.55]],
      [[76, 0.22], [74, 0.22], [72, 0.22], [69, 0.22], [72, 0.22], [69, 0.22], [64, 0.7]],
    ][style % 3];
    let d = 0;
    for (const [n, l] of P) {
      const f = NOTE(n - 12);
      this._brass(f, l * 0.95, d);
      d += l;
    }
    this._yk = this.ctx.currentTime + d;
  }
  _brass(f, dur, delay) {
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.17, t + 0.025); g.gain.setValueAtTime(0.17, t + dur - 0.03); g.gain.linearRampToValueAtTime(0, t + dur);
    const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.setValueAtTime(900, t); flt.frequency.linearRampToValueAtTime(2600, t + 0.06); flt.Q.value = 2;
    flt.connect(g).connect(this.fx);
    for (const m of [1, 1.004]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f * m;
      o.connect(flt); o.start(t); o.stop(t + dur + 0.05);
    }
  }

  _bgm(track) {
    const ctx = this.ctx;
    const now = ctx.currentTime, beat = 30 / track.bpm;
    // Drop stale time after a stalled frame instead of playing all missed notes at once.
    if (this.bgmNext === null || this.bgmNext < now) this.bgmNext = now + 0.035;
    while (this.bgmNext < now + 0.16) {
      const t = this.bgmNext, step = this.bgmStep;
      const bar = Math.floor(step / 8), pos = step % 8;
      const [root, ...chord] = track.chords[bar];
      const chorus = bar >= track.chorus;
      if (track.chorus === undefined) {
        if (pos % 2 === 0) this._pluck(NOTE(root + (pos === 4 ? 7 : 0)), beat * 2, t, 0.25);
        if (pos === 2 || pos === 6) for (const n of chord) this._pluck(NOTE(n), beat * 1.5, t, 0.07);
        if (pos === 0 || pos === 4) this._drum(t, pos === 0 ? 0.3 : 0.18);
      } else {
        if (pos !== 7 || chorus) {
          const bass = [0, 0, 12, 0, 7, 0, 12, 7][pos];
          this._pluck(NOTE(root + bass), beat * 0.82, t, pos % 2 === 0 ? 0.23 : 0.12);
        }
        if (pos === 2 || pos === 6 || (chorus && pos === 3)) {
          for (const n of chord) this._pluck(NOTE(n), beat * (chorus ? 1.65 : 0.65), t, 0.065);
        }
        if (pos === 0 || pos === 4 || (chorus && pos === 7)) this._drum(t, 0.21);
        if (pos === 2 || pos === 6) this._burst(0.13, 'bandpass', 1450, 0.7, 0.12, this.bgm, 0.003, t);
        if (pos % 2 === 1) this._burst(0.055, 'highpass', 2300, 0.7, 0.045, this.bgm, 0.002, t);
      }
      const note = track.notes.get(step);
      if (note) this._lead(NOTE(note[0]), beat * note[1] * 0.98, t, track.chorus !== undefined, chorus);
      this.bgmStep = (step + 1) % (track.chords.length * 8);
      this.bgmNext += beat;
    }
  }
  _pluck(f, dur, t, gain) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
    const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = f * 2.003;
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const g2 = ctx.createGain(); g2.gain.value = 0.12;
    o.connect(g); o2.connect(g2).connect(g); g.connect(this.bgm);
    o.start(t); o2.start(t); o.stop(t + dur); o2.stop(t + dur);
  }
  _lead(f, dur, t, neon, chorus) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = neon && !chorus ? 'triangle' : 'sawtooth'; o.frequency.value = f;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 5.2;
    const lg = ctx.createGain(); lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(f * 0.012, t + Math.min(dur, 0.6));
    lfo.connect(lg).connect(o.frequency);
    const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = chorus ? 2500 : 1800; flt.Q.value = 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.13, t + 0.05); g.gain.setValueAtTime(0.13, t + dur * 0.8); g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(flt).connect(g).connect(this.bgm);
    o.start(t); lfo.start(t); o.stop(t + dur + 0.02); lfo.stop(t + dur + 0.02);
  }
  _drum(t, gain) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.2);
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(this.bgm); o.start(t); o.stop(t + 0.32);
  }
}
