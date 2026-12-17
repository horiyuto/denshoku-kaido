// WebAudio によるサウンド合成（すべてオリジナル）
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

export class AudioEngine {
  constructor() { this.ready = false; this.radioOn = false; this.vol = 0.8; }

  async init() {
    if (this.ctx) { if (this.ctx.state !== 'running') await this.ctx.resume(); return; }
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }));
    this.noise = noiseBuffer(ctx, 3);
    const master = (this.master = ctx.createGain());
    master.gain.value = this.vol;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    master.connect(comp).connect(ctx.destination);

    // 車内/車外の音色切替用
    this.cabLP = ctx.createBiquadFilter();
    this.cabLP.type = 'lowpass'; this.cabLP.frequency.value = 12000; this.cabLP.Q.value = 0.5;
    this.dry = ctx.createGain();
    this.cabLP.connect(this.dry).connect(master);
    // トンネル残響
    this.verb = ctx.createConvolver();
    this.verb.buffer = impulseResponse(ctx, 2.6, 3.2);
    this.verbSend = ctx.createGain(); this.verbSend.gain.value = 0;
    this.cabLP.connect(this.verbSend).connect(this.verb).connect(master);
    this.bus = this.cabLP;

    // エンジン
    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0.55;
    this.engineTone = ctx.createBiquadFilter(); this.engineTone.type = 'lowpass'; this.engineTone.frequency.value = 2400;
    this.engineTone.connect(this.engineGain).connect(this.bus);
    try {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      await ctx.audioWorklet.addModule(url);
      this.engine = new AudioWorkletNode(ctx, 'diesel', { outputChannelCount: [1] });
      this.engine.connect(this.engineTone);
      this.P = (n) => this.engine.parameters.get(n);
    } catch (e) {
      console.warn('AudioWorklet unavailable, fallback engine', e);
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 30;
      const g = ctx.createGain(); g.gain.value = 0.25;
      o.connect(g).connect(this.engineTone); o.start();
      this.fallback = o;
    }

    // 連続ノイズ系
    const loopNoise = (type, f, q, gain) => {
      const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
      src.playbackRate.value = 0.8 + Math.random() * 0.4;
      const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q;
      const g = ctx.createGain(); g.gain.value = gain;
      src.connect(flt).connect(g); src.start();
      return { src, flt, g };
    };
    this.wind = loopNoise('lowpass', 500, 0.7, 0); this.wind.g.connect(this.bus);
    this.tire = loopNoise('bandpass', 700, 0.8, 0); this.tire.g.connect(this.bus);
    this.wet = loopNoise('highpass', 2500, 0.5, 0); this.wet.g.connect(this.bus);
    this.rain = loopNoise('highpass', 4000, 0.4, 0); this.rain.g.connect(master);
    this.scrape = loopNoise('bandpass', 3200, 4, 0); this.scrape.g.connect(this.bus);
    this.skid = loopNoise('bandpass', 1100, 6, 0); this.skid.g.connect(this.bus);
    this.hiss = loopNoise('bandpass', 5200, 3, 0); this.hiss.g.connect(this.bus);
    // ターボの笛
    this.turbo = ctx.createOscillator(); this.turbo.type = 'sine'; this.turbo.frequency.value = 2000;
    this.turboG = ctx.createGain(); this.turboG.gain.value = 0;
    this.turbo.connect(this.turboG).connect(this.bus); this.turbo.start();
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
    this.bgm = ctx.createGain(); this.bgm.gain.value = 0;
    const radioF = ctx.createBiquadFilter(); radioF.type = 'bandpass'; radioF.frequency.value = 1400; radioF.Q.value = 0.35;
    this.bgm.connect(radioF).connect(this.bus);
    this.bgmNext = 0; this.bgmStep = 0;
    this.ready = true;
  }

  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }

  announce(text) {
    this.event({ type: 'cb' });
    const synth = window.speechSynthesis;
    if (!this.vol || !synth || synth.speaking || synth.pending) return;
    const voice = synth.getVoices().find((v) => v.localService && /^ja(?:-|$)/i.test(v.lang));
    if (!voice) return; // The on-screen announcement also works without an offline Japanese voice.
    const line = new SpeechSynthesisUtterance(text);
    line.voice = voice; line.lang = voice.lang; line.volume = this.vol;
    synth.speak(line);
  }

  update(dt, st) {
    if (!this.ready) return;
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
    this.engineGain.gain.setTargetAtTime((cab ? 0.42 : 0.6) * (0.75 + st.load * 0.35), t, 0.1);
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
    this.master.gain.setTargetAtTime(st.paused ? this.vol * 0.25 : this.vol, t, 0.1);
    if (this.radioOn) this._bgm();
  }

  // 一発もの
  _burst(dur, type, f, q, gain, dest = this.bus, attack = 0.005, rate = 1) {
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = rate;
    const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt).connect(g).connect(dest);
    src.start(t, Math.random() * 2); src.stop(t + dur + 0.05);
    return { flt, t };
  }
  _tone(f, dur, type = 'sine', gain = 0.2, dest = this.bus, f2 = null, delay = 0) {
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }

  event(e) {
    if (!this.ready) return;
    switch (e.type) {
      case 'air': { // エアブレーキの「プシュー」
        const b = this._burst(e.soft ? 0.5 : 1.1, 'highpass', 1800, 0.6, e.soft ? 0.12 : 0.3, this.bus, 0.01);
        b.flt.frequency.exponentialRampToValueAtTime(900, b.t + 1);
        break;
      }
      case 'blowoff': {
        const b = this._burst(0.7, 'bandpass', 3500, 1.2, 0.18 * Math.min(1, e.amount + 0.3), this.bus, 0.01);
        b.flt.frequency.exponentialRampToValueAtTime(1200, b.t + 0.6);
        break;
      }
      case 'shift': this._burst(0.12, 'lowpass', 500, 1, 0.12); break;
      case 'grind': this._burst(0.35, 'bandpass', 2400, 8, 0.25); this._tone(180, 0.3, 'sawtooth', 0.08); break;
      case 'reverse': this._tone(1100, 0.25, 'square', 0.04); this._tone(1100, 0.25, 'square', 0.04, this.bus, null, 0.5); break;
      case 'impact': {
        const s = Math.min(1, e.strength / 12);
        this._burst(0.25 + s * 0.6, 'lowpass', 900 + s * 2500, 0.7, 0.3 + s * 0.6);
        this._tone(70, 0.4 + s * 0.4, 'sine', 0.3 + s * 0.5, this.bus, 35);
        if (e.kind !== 'rail') this._burst(0.5, 'highpass', 4000, 1, 0.2 * s + 0.05, this.bus, 0.02); // ガラス
        break;
      }
      case 'rollover':
        this._burst(2.5, 'lowpass', 1500, 0.5, 0.9, this.bus, 0.05);
        this._tone(55, 2, 'sine', 0.8, this.bus, 30);
        break;
      case 'carHorn':
        this._tone(415, 0.35, 'square', 0.05); this._tone(523, 0.35, 'square', 0.04);
        break;
      case 'rivalHorn': this.airHorn(0.9, [233, 294, 349]); break;
      case 'cb': this._burst(0.18, 'bandpass', 1700, 1.5, 0.2, this.master); break;
      case 'orbis': this._burst(0.05, 'highpass', 6000, 1, 0.3, this.master); break;
      case 'blink': this._burst(0.035, 'bandpass', e.on ? 2600 : 1800, 5, 0.16, this.master, 0.002); break;
      case 'draft':
        this._burst(0.45, 'bandpass', 950, 1, 0.13);
        this._tone(NOTE(76), 0.22, 'sine', 0.07, this.master, null, 0.08);
        break;
      case 'fade': break;
      case 'money': [0, 0.08, 0.16].forEach((d, i) => this._tone(NOTE(84 + i * 4), 0.25, 'triangle', 0.1, this.master, null, d)); break;
      case 'ui': this._tone(NOTE(81), 0.08, 'triangle', 0.08, this.master); break;
      case 'start': [0, 1, 2].forEach((d) => this._tone(NOTE(72), 0.25, 'square', 0.06, this.master, null, d)); this._tone(NOTE(84), 0.6, 'square', 0.08, this.master, null, 3); break;
    }
  }

  horn(on) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.hornG.gain.setTargetAtTime(on ? 0.22 : 0, t, on ? 0.015 : 0.05);
  }

  airHorn(dur, freqs, delay = 0) {
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.03); g.gain.setValueAtTime(0.16, t + dur - 0.05); g.gain.linearRampToValueAtTime(0, t + dur);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1000; f.Q.value = 0.8;
    f.connect(g).connect(this.master);
    for (const fr of freqs) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr;
      o.connect(f); o.start(t); o.stop(t + dur + 0.05);
    }
  }

  // 5連ヤンキーホーン（オリジナルのフレーズ）
  yankee(style = 0) {
    if (!this.ready || this._yk > this.ctx.currentTime) return;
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
    flt.connect(g).connect(this.master);
    for (const m of [1, 1.004]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f * m;
      o.connect(flt); o.start(t); o.stop(t + dur + 0.05);
    }
  }

  // ---- ラジオ（オリジナルの演歌風BGM・ヨナ抜き短音階） ----
  toggleRadio() {
    this.radioOn = !this.radioOn;
    if (!this.ready) return this.radioOn;
    this.bgm.gain.setTargetAtTime(this.radioOn ? 0.5 : 0, this.ctx.currentTime, 0.3);
    if (this.radioOn) { this.bgmNext = this.ctx.currentTime + 0.3; this.event({ type: 'cb' }); }
    return this.radioOn;
  }
  _bgm() {
    const ctx = this.ctx;
    const beat = 60 / 72 / 2; // 8分音符
    // A ヨナ抜き短音階: A B C E F
    const SC = [57, 59, 60, 64, 65, 69, 71, 72, 76, 77, 81];
    const CH = [[45, 52, 57, 60], [50, 57, 62, 65], [52, 56, 59, 64], [45, 52, 57, 60], [41, 48, 53, 57], [50, 57, 62, 65], [52, 56, 59, 64], [45, 52, 57, 64]];
    const MEL = [
      [7, 2], [6, 1], [5, 1], [6, 2], [4, 2], [5, 3], [3, 1], [4, 4],
      [3, 2], [4, 1], [5, 1], [7, 2], [6, 2], [5, 2], [4, 2], [3, 4],
      [5, 2], [7, 1], [8, 1], [9, 2], [8, 2], [7, 3], [6, 1], [7, 4],
      [6, 2], [5, 1], [4, 1], [3, 2], [2, 2], [3, 3], [1, 1], [0, 4],
    ];
    while (this.bgmNext < ctx.currentTime + 0.4) {
      const t = this.bgmNext, step = this.bgmStep;
      const bar = Math.floor(step / 8) % CH.length, pos = step % 8;
      const ch = CH[bar];
      if (pos % 2 === 0) this._pluck(NOTE(ch[0] - (pos === 4 ? -7 : 0)), beat * 2, t, 0.25);
      if (pos === 2 || pos === 6) for (const n of ch.slice(1)) this._pluck(NOTE(n), beat * 1.5, t, 0.07);
      // メロディ
      if (!this._mel || this._melLeft <= 0) {
        this._mi = ((this._mi ?? -1) + 1) % MEL.length;
        const [deg, len] = MEL[this._mi];
        this._melLeft = len;
        this._lead(NOTE(SC[deg]), beat * len * 0.98, t);
        this._mel = true;
      }
      this._melLeft--;
      if (pos === 0 || pos === 4) this._drum(t, pos === 0 ? 0.3 : 0.18);
      this.bgmStep++;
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
  _lead(f, dur, t) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 5.2;
    const lg = ctx.createGain(); lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(f * 0.012, t + Math.min(dur, 0.6));
    lfo.connect(lg).connect(o.frequency);
    const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 1800; flt.Q.value = 1;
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
