import { Gfx } from './env.js';
import { createAssets } from './assets.js';
import { AudioEngine } from './audio.js';
import { HUD } from './hud.js';
import { Menus } from './menus.js';
import { Input } from './input.js';
import { Garage } from './garage.js';
import { Drive } from './drive.js';
import { STAGES, CARGO, RIVALS, PARTS, DEFAULT_CONFIG, CLOCK_SCALE, decoScore, titleFor } from './data.js';
import { mulberry32 } from './rng.js';
import { ZONE_DEF } from './road.js';
import { yen } from './hud.js';
import { BATTLES, battleAward, cargoLamps, YEN_PER_BP, formatBP } from './battle.js';
import { DEFAULT_RADIO, RADIO_TRACKS, nextRadio, radioChoice } from './radio.js';
import { presetById, presetConfig, rivalWithPreset } from './presets.js';

const SAVE_KEY = 'dekotora-save-v1';
const VOLUMES = [0.8, 1, 0, 0.2, 0.4, 0.6];
const touchFirst = matchMedia('(pointer: coarse)').matches;

function newState(name) {
  const owned = {};
  for (const p of PARTS) owned[p.key] = [0];
  return {
    name, money: 200000, fame: 0, stage: 0, lap: 1, config: { ...DEFAULT_CONFIG }, owned,
    damage: 0, wins: [], splitBests: [], jobSeed: 1,
    settings: { classic: true, simpleSteer: true, autoThrottle: true, auto: true, autoSteer: true, quality: touchFirst ? 0 : 2, volume: 0.8, mirror: !touchFirst, radio: DEFAULT_RADIO, radioRev: 2 },
  };
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (!s || !s.name) return null;
    const d = newState(s.name);
    const settings = { ...d.settings, ...s.settings };
    // Saves from before 街道ロック only stored the old default station; move them to the new song once.
    if (!s.settings?.radioRev && s.settings?.radio === 'enka') settings.radio = DEFAULT_RADIO;
    return { ...d, ...s, config: { ...d.config, ...s.config }, owned: { ...d.owned, ...s.owned }, settings };
  } catch { return null; }
}

// 制限速度で走り切ったときのゲーム内所要時間（分）
function baseMinutes(stage) {
  let sec = 0;
  for (const [type, len] of stage.zones) sec += len / ((ZONE_DEF[type].limit / 3.6) * 1.02);
  return (sec * CLOCK_SCALE) / 60;
}

class Game {
  constructor() {
    this.saved = load();
    this.state = this.saved || newState('北斗丸');
    this.gfx = new Gfx(document.getElementById('app'), this.state.settings.quality);
    this.assets = createAssets(this.gfx.renderer);
    this.audio = new AudioEngine();
    this.hud = new HUD(document.getElementById('hud'));
    this.menus = new Menus(document.getElementById('menu'), (t) => this.audio.event({ type: t }));
    this.input = new Input(document.getElementById('touch-controls'));
    this.garage = new Garage(this.gfx, this.assets);
    this.applySettings();
    this.audio.prefetch();
    this.mode = 'menu';
    this.drive = null;
    const unlock = () => {
      if (this.audio.ctx?.state === 'running') return;
      this.audio.init().catch((e) => {
        if (!this.audioError) { this.audioError = true; console.warn('音声を開始できませんでした', e); }
      });
    };
    // Touch activation happens on release, not pointerdown.
    for (const type of ['pointerup', 'click', 'keydown']) window.addEventListener(type, unlock, { capture: true });
    const visibility = () => {
      this.audio.setHidden(document.hidden);
      if (document.hidden && this.mode === 'drive') this.pause();
    };
    document.addEventListener('visibilitychange', visibility);
    visibility();
    this.fps = { t: 0, n: 0, v: 0 };
    this.last = performance.now();
    this.title();
    requestAnimationFrame((t) => this.loop(t));
    document.getElementById('boot')?.remove();
  }

  applySettings() {
    const s = this.state.settings;
    if (this.gfx.quality !== s.quality) this.gfx.setQuality(s.quality);
    this.audio.setVolume(s.volume);
    s.radio = radioChoice(s.radio);
    this.updateRadio();
  }

  updateRadio() {
    const { radio, volume } = this.state.settings;
    this.audio.setTrack(radio);
    const track = RADIO_TRACKS[radio];
    this.hud.setRadio(radio, volume === 0);
    this.input.setRadio(`${track.label}${volume ? '' : '（消音）'}`, radio !== 'off' && !volume ? '消音' : track.short, RADIO_TRACKS[nextRadio(radio)].label);
  }

  changeRadio() {
    const s = this.state.settings;
    s.radio = nextRadio(s.radio);
    this.updateRadio();
    this.save();
  }

  save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.state)); this.saved = this.state; } catch (e) { console.warn(e); }
  }

  // ---- 画面遷移 ----
  title() {
    this.endDrive();
    this.mode = 'menu';
    this.garage.setMode('showcase');
    // Without a save the title shows the cover-model sample truck.
    this.garage.show(this.saved ? this.saved.config : presetConfig(presetById('cover')), this.saved ? this.saved.name : '北斗丸');
    const sv = this.saved;
    this.menus.title({
      hasSave: !!sv,
      saveInfo: sv ? `${sv.name}　第${Math.min(sv.stage + 1, STAGES.length)}${sv.settings.classic ? '戦' : '便'}　${sv.settings.classic ? formatBP(Math.floor(sv.money / YEN_PER_BP)) : yen(sv.money)}` : '',
      defaultName: sv ? sv.name : '北斗丸',
      radio: this.state.settings.radio,
      muted: this.state.settings.volume === 0,
    }, {
      onPreview: (on) => this.audio.setPreview(on),
      onNew: (name) => {
        this.audio.setPreview(false);
        const keep = this.state.settings;
        this.state = newState(name);
        this.state.settings = keep;
        this.save();
        this.story();
      },
      onContinue: () => { this.state = load() || this.state; this.applySettings(); this.garageScreen(); },
    });
  }

  story() {
    this.mode = 'menu';
    this.garage.setMode('title');
    this.garage.show(this.state.config, this.state.name);
    this.menus.story(this.state.stage, this.state.name, this.currentStage(), () => this.garageScreen());
  }

  currentStage() { return (this.state.settings.classic ? BATTLES : STAGES)[this.state.stage]; }

  garageScreen() {
    this.endDrive();
    this.mode = 'menu';
    const st = this.state;
    this.garage.setMode('garage');
    this.garage.show(st.config, st.name);
    let trial = null;
    const look = () => (trial && !trial.compare ? trial.config || { ...st.config, [trial.key]: trial.oi } : st.config);
    this.menus.garage(st, {
      onPreview: (key, oi) => {
        if (trial) return;
        this.garage.show(key == null ? st.config : { ...st.config, [key]: oi }, st.name);
      },
      // 試着は見た目だけを差し替え、st（所持金・所持品・装着・セーブ）には触れない
      onTry: (t) => {
        trial = t;
        this.garage.show(look(), st.name);
        this.garage.focus(t && t.key ? t.key : null);
      },
      onHonk: (level) => this.audio.honk(level),
      onArea: (area) => this.garage.setArea(area),
      onBuy: (key, oi) => {
        const part = PARTS.find((p) => p.key === key), opt = part.options[oi];
        if (st.money < opt.price) return false;
        st.money -= opt.price;
        (st.owned[key] ||= [0]).push(oi);
        st.config[key] = oi;
        this.audio.event({ type: 'money' });
        this.garage.show(st.config, st.name);
        this.save();
        return true;
      },
      // 見本から選んだ部品をまとめて買って装着する（持っている部品は付け替えるだけ）
      onBuySet: (items) => {
        const cost = items.reduce((a, { key, oi }) => a + ((st.owned[key] || [0]).includes(oi) ? 0 : PARTS.find((p) => p.key === key).options[oi].price), 0);
        if (!items.length || st.money < cost) return false;
        st.money -= cost;
        for (const { key, oi } of items) {
          const own = (st.owned[key] ||= [0]);
          if (!own.includes(oi)) own.push(oi);
          st.config[key] = oi;
        }
        if (cost) this.audio.event({ type: 'money' });
        this.garage.show(st.config, st.name);
        this.save();
        return true;
      },
      onEquip: (key, oi) => { st.config[key] = oi; this.garage.show(st.config, st.name); this.save(); },
      onRepair: () => {
        const cost = Math.round(st.damage) * 8000;
        if (st.money < cost) return;
        st.money -= cost; st.damage = 0;
        this.audio.event({ type: 'money' });
        this.save();
      },
      onSave: () => this.save(),
      onTitle: () => { this.save(); this.title(); },
      onMode: () => { st.settings.classic = !st.settings.classic; this.save(); this.garageScreen(); },
      onDepart: () => { if (st.settings.classic) this.challenge(); else this.jobs(); },
    });
  }

  offers() {
    const st = this.state, stage = STAGES[st.stage];
    const r = mulberry32(stage.seed * 31 + st.jobSeed * 7 + st.lap);
    const idx = CARGO.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    const base = baseMinutes(stage);
    return idx.slice(0, 3).map((ci) => {
      const c = CARGO[ci];
      const pay = Math.round((stage.realKm * 1800 * c.pay * (1 + (st.lap - 1) * 0.25)) / 1000) * 1000;
      const deadline = Math.round(stage.start + base * (1.14 / c.rush) + 4);
      return { cargo: ci, pay, deadline };
    });
  }

  jobs() {
    this.mode = 'menu';
    const st = this.state, stage = STAGES[st.stage];
    const rival = this.rivalDef(stage);
    this.garage.setMode('title');
    // 今回の相手の車（本番・再戦と同じ見本）をガレージに出して紹介する
    if (rival) this.garage.show(rival.config, rival.andonText);
    this.menus.jobs(st.stage, this.offers(), { ...st, rivalDef: rival }, {
      onPick: (o) => this.startDrive(o),
      onBack: () => this.garageScreen(),
    });
  }

  challenge() {
    const stage = this.currentStage();
    this.mode = 'menu';
    const rival = this.rivalDef(stage);
    this.garage.setMode('title');
    this.garage.show(rival.config, rival.andonText);
    this.menus.challenge(stage, rival, this.state.splitBests[this.state.stage], () => this.startDrive({ classic: true }), () => this.garageScreen());
  }

  // The rival of this stage with the sample truck for the current lap (same for intro, race and rematch).
  rivalDef(stage) {
    return stage.rival != null ? rivalWithPreset(RIVALS[stage.rival], stage.rival, this.state.lap || 1) : null;
  }

  startDrive(offer) {
    this.endDrive();
    this.menus.hide();
    this.offer = offer;
    const st = this.state, stage = this.currentStage(), cargo = stage.classic ? { name: '配送荷', mass: 4000 } : CARGO[offer.cargo];
    this.drive = new Drive({
      gfx: this.gfx, assets: this.assets, audio: this.audio, hud: this.hud, state: st,
      stage, cargo, deadline: offer.deadline, rival: this.rivalDef(stage),
      onFinish: (raw) => this.finish(raw),
    });
    this.hud.onCB = () => this.audio.event({ type: 'cb' });
    this.input.setDriving(true, st.settings);
    this.mode = 'drive';
    this.audio.setScene('drive');
  }

  endDrive() {
    if (this.drive) { this.drive.dispose(); this.drive = null; }
    this.input.setDriving(false);
    this.audio.setPreview(false);
    this.audio.setScene('menu');
  }

  pause() {
    if (this.mode !== 'drive') return;
    this.mode = 'pause';
    this.input.setDriving(false);
    this.drive.hornPulse = 0;
    this.audio.setScene('pause');
    const s = this.state.settings;
    this.menus.pause(s, {
      onResume: () => { this.menus.hide(); this.input.setDriving(true, s); this.mode = 'drive'; this.audio.setScene('drive'); this.last = performance.now(); },
      onSetting: (key) => {
        if (key === 'auto') { s.auto = !s.auto; if (this.drive) this.drive.phys.auto = s.auto; }
        if (key === 'quality') { s.quality = (s.quality + 1) % 3; this.gfx.setQuality(s.quality); }
        if (key === 'volume') { s.volume = VOLUMES[(VOLUMES.indexOf(s.volume) + 1) % VOLUMES.length] ?? 0.8; this.audio.setVolume(s.volume); this.updateRadio(); }
        if (key === 'radio') { this.changeRadio(); return; }
        if (key === 'mirror') s.mirror = !s.mirror;
        if (key === 'autoThrottle') s.autoThrottle = !s.autoThrottle;
        if (key === this.drive.steerSetting) this.drive.toggleSteering();
        this.save();
      },
      onRetire: () => { this.menus.hide(); this.startDrive(this.offer); },
      onTitle: () => { this.endDrive(); this.title(); },
    });
  }

  finish(raw) {
    if (this.drive.classic) { this.finishBattle(raw); return; }
    const st = this.state, stage = STAGES[st.stage], cargo = CARGO[this.offer.cargo];
    const late = raw.clock - raw.deadline;
    const base = this.offer.pay;
    const timeF = late <= -15 ? 1.2 : late <= 0 ? 1.1 : Math.max(0.3, 1 - 0.02 * late);
    const health = Math.max(0, raw.cargoHealth);
    const healthF = 0.3 + 0.7 * (health / 100);
    const rivalBonus = raw.hasRival && raw.playerWin ? 100000 : 0;
    const fuel = Math.round((stage.realKm / 3.2) * 165);
    const income = Math.round(base * timeF * healthF);
    const total = income + rivalBonus - fuel - raw.fines - raw.tow;
    const prevTitle = titleFor(st.fame);
    const deco = decoScore(st.config);
    const fameGain = Math.max(0, 8 + Math.round(deco * 0.12) + (rivalBonus ? 20 : 0) + (late <= 0 ? 5 : 0) + (health > 90 ? 5 : 0) - raw.towN * 3);
    st.money = Math.max(0, st.money + total);
    st.fame += fameGain;
    st.damage = Math.min(100, raw.damage);
    if (raw.hasRival) st.wins[st.stage] = st.wins[st.stage] || raw.playerWin;
    const title = titleFor(st.fame);
    const r = {
      arrived: true, to: stage.to, clock: raw.clock, deadline: raw.deadline, late,
      cargo: cargo.name, base, timeF, health, healthF, rivalBonus, fuel,
      fines: raw.fines, finesN: raw.finesN, tow: raw.tow, total,
      money: st.money, damage: st.damage, fameGain, fame: st.fame, title, newTitle: title !== prevTitle,
      rivalName: raw.hasRival ? raw.rivalName : '', rivalWin: raw.playerWin,
      rivalLine: raw.rivalLines ? (raw.playerWin ? raw.rivalLines.lose : raw.rivalLines.win) : '',
    };
    const last = st.stage >= STAGES.length - 1;
    st.jobSeed++;
    st.stage = last ? 0 : st.stage + 1;
    if (last) st.lap = (st.lap || 1) + 1;
    this.save();
    this.endDrive();
    this.mode = 'menu';
    this.garage.setMode('title');
    this.garage.show(st.config, st.name);
    this.audio.event({ type: 'money' });
    this.menus.result(r, {
      onNext: () => {
        if (last) this.menus.ending(st, { onTitle: () => this.title() });
        else this.story();
      },
    });
  }

  finishBattle(raw) {
    const st = this.state, stage = this.currentStage(), won = raw.outcome === 'win';
    const award = battleAward(stage.prize, raw.outcome, raw.cargoHealth, raw.leads);
    const previousBest = st.splitBests[st.stage] ?? 0;
    st.splitBests[st.stage] = Math.max(previousBest, raw.leads);
    const last = won && st.stage === BATTLES.length - 1;
    if (won) {
      st.money += award * YEN_PER_BP;
      st.fame += 30 + cargoLamps(raw.cargoHealth) * 2;
      st.wins[st.stage] = true;
      st.stage = last ? 0 : st.stage + 1;
      if (last) st.lap++;
    }
    this.save(); this.endDrive();
    this.mode = 'menu'; this.garage.setMode('title'); this.garage.show(st.config, st.name);
    this.audio.event({ type: won ? 'money' : 'ui' });
    this.menus.battleResult(stage, raw, award, st.money, previousBest, {
      onNext: () => {
        if (last) this.menus.ending(st, { onTitle: () => this.title() });
        else if (won) this.story();
        else this.startDrive({ classic: true });
      },
      onGarage: () => this.garageScreen(),
    });
  }

  // ---- メインループ ----
  loop(now) {
    requestAnimationFrame((t) => this.loop(t));
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    try {
      if (this.mode === 'drive' && this.drive) {
        const a = this.input.poll(dt, this.drive.classic);
        if (a.pause) { this.pause(); this.drive.render(); return; }
        if (a.radio && !this.drive.finished) this.changeRadio();
        this.drive.update(dt, a);
        if (this.drive) this.drive.render();
      } else if (this.mode === 'pause' && this.drive) {
        this.drive.render();
      } else {
        this.garage.update(dt);
        this.garage.render();
        this.audio.update(dt, { rpm: 600, load: 0, boost: 0, exhaust: false, v: 0, slide: 0, engineOn: false });
      }
    } catch (e) {
      console.error(e);
      if (!this.errShown) { this.errShown = true; this.menus.toast('エラー: ' + e.message); }
    }
    this.fps.t += dt; this.fps.n++;
    if (this.fps.t > 1) { this.fps.v = this.fps.n / this.fps.t; this.fps.t = 0; this.fps.n = 0; window.__fps = this.fps.v; }
  }
}

const boot = () => { window.game = new Game(); };
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', boot);
else boot();
