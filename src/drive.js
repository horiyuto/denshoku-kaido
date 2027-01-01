import * as THREE from 'three';
import { Road, LANE } from './road.js';
import { TruckPhysics, WB } from './physics.js';
import { Traffic, Rival } from './vehicles.js';
import { buildDecoTruck, setGlowQuality, setLightStreaks } from './truckModel.js';
import { useEnvironment, setEnvLevel } from './assets.js';
import { driveLighting, makeSky, Rain, Sparks, LampLights } from './env.js';
import { RIVALS, CLOCK_SCALE, departurePeriod } from './data.js';
import { clamp, lerp, smooth } from './rng.js';
import { yen } from './hud.js';
import { BattleTruck, inDraft, raceLead, raceOutcome, signalTap, SPLITS, SPLIT_BP } from './battle.js';

const CAMS = ['overhead', 'chase', 'cab', 'bumper', 'tv'];
const CAM_NAMES = { overhead: '俯瞰カメラ', chase: '追従カメラ', cab: '運転席', bumper: 'バンパー', tv: '中継カメラ' };
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qy = new THREE.Quaternion();
const _qx = new THREE.Quaternion();
const _e = new THREE.Euler();
const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);
const angLerp = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
// オート操舵で選べる車線（左側通行：左から走行・追越・対向追越・対向走行）
const LANES = [LANE.travel, LANE.pass, LANE.oncPass, LANE.oncTravel];
const LANE_NAMES = ['走行車線', '追越車線', '⚠ 対向車線', '⚠ 対向車線（路肩側）'];

// 1区間ぶんの走行セッション
export class Drive {
  constructor({ gfx, assets, audio, hud, state, stage, cargo, deadline, rival, onFinish }) {
    this.gfx = gfx; this.assets = assets; this.audio = audio; this.hud = hud;
    this.state = state; this.stage = stage; this.cargo = cargo; this.onFinish = onFinish;
    this.classic = !!stage.classic;
    this.steerSetting = this.classic ? 'simpleSteer' : 'autoSteer';
    const M = assets.mat;
    const scene = (this.scene = new THREE.Scene());
    const period = departurePeriod(stage.start);
    // 車体の映り込みを時間帯の空に合わせてから、道路と車両を作る
    useEnvironment(assets, period, stage.weather === 'rain');
    this.road = new Road(stage, assets, scene);
    const wet = this.road.wet;
    setLightStreaks(assets, wet ? 1 : period === 'night' ? 0.3 : period === 'dusk' ? 0.12 : 0);
    const light = this.light = driveLighting(this.road.period, wet);
    scene.fog = new THREE.FogExp2(light.fog, light.density);
    this.outdoorFog = scene.fog.color.clone();
    this.tunnelFog = new THREE.Color(wet ? 0x0b0c0f : 0x05070c);
    this.sky = makeSky(light);
    scene.add(this.sky);
    this.hemi = new THREE.HemisphereLight(light.hemiSky, light.ground, light.ambient);
    this.keyLight = new THREE.DirectionalLight(light.keyColor, light.key);
    if (this.road.period === 'night') this.keyLight.position.set(300, 400, -700);
    else this.keyLight.position.set(...light.direction);
    scene.add(this.hemi, this.keyLight, this.keyLight.target);

    this.road.update(20, 999);
    this.phys = this.classic ? new BattleTruck(this.road, cargo) : new TruckPhysics(this.road, cargo, { auto: state.settings.auto });
    if (!this.classic) this.phys.damage = state.damage || 0;
    this.truck = buildDecoTruck(state.config, assets, { name: state.name, spot: true, plate: '88-01' });
    this.truck.group.rotation.order = 'YXZ';
    // Body size for rail contact (trucks now range from a light truck to a tractor-trailer)
    this.phys.halfLen = Math.max(1.8, this.truck.halfLen - 0.1); this.phys.halfW = this.truck.halfW;
    scene.add(this.truck.group);
    this.traffic = new Traffic(this.road, assets, scene, stage.seed);
    // The rival arrives with the sample truck chosen for this lap (main.js passes the same one shown before the race)
    const rivalDef = stage.rival != null ? rival || RIVALS[stage.rival] : null;
    this.rival = rivalDef ? new Rival(rivalDef, this.road, assets, scene, this.classic ? 60 : 20, LANE.pass) : null;
    this.lamps = new LampLights(scene, 6);
    this.rain = wet ? new Rain(scene) : null;
    this.sparks = new Sparks(scene, assets.tex.glow);

    // 濡れた路面
    this.wet = wet;
    this.roadSave = { roughness: M.road.roughness, envMap: M.road.envMap, envMapIntensity: M.road.envMapIntensity };
    if (wet) {
      M.road.roughness = 0.38; M.road.envMap = assets.env; M.road.envMapIntensity = 0.55; M.road.needsUpdate = true;
    }

    this.camera = new THREE.PerspectiveCamera(58, 1, 0.3, 4000);
    this.mirrorCam = new THREE.PerspectiveCamera(42, 3.6, 0.5, 700);
    this.camMode = 'overhead'; this.camD = this.phys.d;
    this.camPos = new THREE.Vector3();
    this.camYaw = 0; this.lookYaw = 0; this.shake = 0;
    this.tv = null;
    this.tpos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.o = {};

    this.time = 0;
    this.clock = stage.start;
    this.deadline = deadline;
    this.countdown = 3.6; this.cdShown = 4;
    this.deco = true; this.highBeam = false;
    this.events = [];
    this.fines = 0; this.finesN = 0; this.tow = 0; this.towN = 0;
    this.towT = -1; this.wrongT = 0; this.fadeMsgT = 0; this.hornPulse = 0; this.honkT = 0; this.ykStyle = 0;
    this.finished = false; this.finishT = 0; this.done = false;
    this.zone = null;
    this.orbisFlashT = 0;
    this.lane = 0; this.blinkT = 0; this.blinkDir = 0; this._ao = {};
    this.signal = 0; this.draft = false;
    this.splits = [];
    this.ahead = false; this.nextLeadCue = 0;
    if (this.classic) {
      const shape = new THREE.Shape();
      shape.moveTo(-1.2, -0.5);
      shape.lineTo(0, 0.3); shape.lineTo(1.2, -0.5);
      shape.lineTo(1.2, 0.15); shape.lineTo(0, 1); shape.lineTo(-1.2, 0.15);
      const geo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({ color: 0x4fffe1, toneMapped: false, transparent: true, depthWrite: false });
      this.guide = new THREE.InstancedMesh(geo, mat, 5);
      this.guideMatrix = new THREE.Matrix4();
      this.guide.frustumCulled = false;
      this.guide.visible = false;
      scene.add(this.guide);
    }
    this.raceLeft = 30 + Math.ceil(this.road.length / 20);

    this.player = { s: 0, d: 0, psi: 0, len: this.truck.length, halfW: this.truck.halfW, v: 0, vs: 0, phys: this.phys };
    this._syncPlayer();
    this._placeTruck(0);
    this._updateCamera(0, true);

    hud.setup({ stage, cargo, rival: this.rival, road: this.road, deadline, money: state.money });
    hud.show(true);
    hud.message(`${stage.road}　${stage.from} → ${stage.to}`, 3, 'big');
    if (this.rival) hud.cb(this.rival.def.name, this.rival.def.lines.start);
  }

  _syncPlayer() {
    const p = this.phys, pl = this.player;
    pl.s = p.s; pl.d = p.d; pl.psi = p.psi; pl.v = p.v; pl.vs = p.v * Math.cos(p.psi);
  }

  get mirrorOn() { return this.state.settings.mirror && this.camMode !== 'tv'; }

  update(dt, a) {
    const p = this.phys, hud = this.hud, audio = this.audio, st = this.state;
    if (this.classic && this.finished) {
      this.finishT += dt;
      if (!this.done && this.finishT >= 1.2) { this.done = true; this.onFinish(this.result()); }
      return;
    }
    const prevS = p.s, rivalS = this.rival?.s;
    this.time += dt;

    // ---- スタート前カウントダウン ----
    let throttle = a.throttle, brake = a.brake, steer = a.steer;
    if (this.countdown > 0) {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown);
      if (n < this.cdShown && n <= 3) {
        this.cdShown = n;
        audio.event({ type: 'count', go: n <= 0 });
        if (n > 0) hud.message(String(n), 0.9, 'count');
        else {
          hud.message('出発！', 1.2, 'count');
          if (this.rival) this.rival.go = true;
        }
      }
      if (this.countdown > 0) { throttle = 0; brake = 1; }
    }
    if (this.finished) { throttle = 0; brake = Math.max(brake, 0.55); }

    // ---- 操作 ----
    if (!this.classic && a.shiftUp) { if (p.auto) this._toast('AT モード中（T で MT に切替）'); else p.shift(1); }
    if (!this.classic && a.shiftDown) { if (!p.auto) p.shift(-1); }
    if (!this.classic && a.at) { p.auto = !p.auto; st.settings.auto = p.auto; this._toast(p.auto ? 'オートマチック' : 'マニュアル（Q/E でシフト）'); }
    if (a.high) { this.highBeam = !this.highBeam; this._toast(this.highBeam ? 'ハイビーム' : 'ロービーム'); }
    if (a.deco) { this.deco = !this.deco; this._toast(this.deco ? '電飾 点灯' : '電飾 消灯'); }
    if (a.cam) {
      this.camMode = CAMS[(CAMS.indexOf(this.camMode) + 1) % CAMS.length];
      this.tv = null;
      this._toast(CAM_NAMES[this.camMode]);
    }
    if (a.mirror) { st.settings.mirror = !st.settings.mirror; this._toast(st.settings.mirror ? 'バックモニター ON' : 'バックモニター OFF'); }
    if (a.steerMode) this.toggleSteering();
    const simple = st.settings[this.steerSetting];
    if (this.classic && simple && this.countdown <= 0) {
      for (const dir of a.laneTaps) {
        const next = signalTap(this.lane, this.signal, dir);
        this.signal = next.signal;
        if (next.lane !== this.lane) {
          this.lane = next.lane; this.blinkDir = dir;
          p.v *= 0.96;
          this._toast(LANE_NAMES[this.lane]);
        }
      }
    } else if (!this.classic && simple) {
      const dir = (a.laneR ? 1 : 0) - (a.laneL ? 1 : 0);
      if (dir) {
        const nl = clamp(this.lane + dir, 0, LANES.length - 1);
        if (nl !== this.lane) {
          this.lane = nl; this.blinkT = 2.2; this.blinkDir = dir;
          this._toast(`${dir < 0 ? '◀' : '▶'} ${LANE_NAMES[nl]}`);
        }
      }
      if (!p.rolled) steer = this._autoSteer();
    }
    this.blinkT = Math.max(0, this.blinkT - dt);
    const h = st.config.horn || 0;
    const equippedHorn = this.classic && h > 0;
    if (a.yankee || (a.hornStart && equippedHorn)) {
      if (h > 0) { audio.yankee(h === 1 || h === 3 ? 0 : 1 + (this.ykStyle++ % 2)); this.honkT = 2.5; }
      else this.hornPulse = 0.45;
    } else if (a.hornStart) this.hornPulse = 0.15;
    this.hornPulse = Math.max(0, this.hornPulse - dt);
    const horn = (a.horn && !equippedHorn) || this.hornPulse > 0;
    audio.horn(horn);
    if (horn) this.honkT = Math.max(this.honkT, 0.5);
    this.honkT = Math.max(0, this.honkT - dt);

    // ---- 物理 ----
    const drafting = this.classic && inDraft(p, this.rival, this.traffic.cars);
    if (drafting && !this.draft && this.time >= (this.nextDraftSound ?? 0)) {
      audio.event({ type: 'draft' });
      this.nextDraftSound = this.time + 3;
    }
    this.draft = drafting;
    p.step(dt, { throttle, brake, steer, exhaust: a.exhaust, hold: this.countdown > 0 || this.finished,
      laneTarget: simple ? LANES[this.lane] : null, draft: this.draft, autoThrottle: st.settings.autoThrottle });
    for (const e of p.events) this._handle(e);
    p.events.length = 0;
    this._syncPlayer();

    // ---- 交通・ライバル ----
    const ev = this.events;
    const speaker = this.classic && a.speaker && this.countdown <= 0;
    if (speaker) {
      const line = '先に行きます、ありがとう！';
      hud.message(`車外放送「${line}」`, 1.4, 'small');
      audio.announce(line);
    }
    const honk = this.classic ? this.countdown <= 0 && (a.hornStart || a.yankee) : this.honkT > 0;
    this.traffic.update(dt, this.player, this.rival, ev, honk, speaker);
    if (this.rival) this.rival.update(dt, this.player, this.traffic, this.time, ev);
    for (const e of ev) this._handle(e);
    ev.length = 0;
    this._syncPlayer();
    this.road.update(p.s, 1);

    // ---- 時計 ----
    if (this.countdown <= 0) this.clock += (dt * CLOCK_SCALE) / 60;

    // ---- 区間・制限速度 ----
    const z = this.road.zoneAt(p.s);
    if (z !== this.zone && !z.extra) {
      this.zone = z;
      hud.zone(z.type === 'tunnel' ? z.name : z.def.label, z.def.limit);
    }
    const kmh = Math.abs(p.kmh);
    const limit = this.zone ? this.zone.def.limit : 60;

    // ---- オービス ----
    for (const ob of this.road.orbis) {
      if (ob.done || p.s < ob.s) continue;
      ob.done = true;
      const over = kmh - ob.limit;
      if (over > 30) {
        const fine = 60000 + Math.round(over - 30) * 3000;
        this.fines += fine; this.finesN++;
        this.orbisFlashT = 0.18;
        audio.event({ type: 'orbis' });
        hud.message(`📸 オービス！ ${Math.round(over)}km/h 超過<br><small>罰金 ${yen(fine)}</small>`, 3, 'red');
      }
    }
    if (this.orbisFlashT > 0) this.orbisFlashT -= dt;

    // ---- 逆走 ----
    if (p.d > 1.0 && Math.abs(p.v) > 2) this.wrongT += dt; else this.wrongT = 0;

    // ---- 横転・レッカー ----
    if (p.rolled) {
      if (this.towT < 0) { this.towT = 0; }
      this.towT += dt;
      if (this.towT > 1.5 && this.towT - dt <= 1.5) hud.message('レッカーを呼んでいます…<br><small>R キーで即時移動</small>', 3, '');
      if (this.towT > 4.5 || (a.tow && this.towT > 0.8)) this._doTow(true);
    } else if (!this.classic && a.tow && Math.abs(p.v) < 0.8 && !this.finished && this.countdown <= 0) this._doTow(false);
    this.fadeMsgT = Math.max(0, this.fadeMsgT - dt);

    // ---- 到着 ----
    if (this.classic && this.countdown <= 0) {
      this.outcome = raceOutcome(this.road.length, prevS, p.s, rivalS, this.rival.s, p.cargoHealth, this.raceLeft, dt);
      const ahead = raceLead(this.ahead, p.s - this.rival.s);
      let split = false;
      if (!this.outcome && this.splits.length < SPLITS.length) {
        const line = SPLITS[this.splits.length] * this.road.length;
        const first = raceOutcome(line, prevS, p.s, rivalS, this.rival.s, p.cargoHealth, this.raceLeft, dt);
        if (first === 'win' || first === 'rival') {
          split = true;
          const won = first === 'win';
          this.splits.push(won);
          audio.event({ type: 'split', won });
          const detail = won ? `勝利時 ＋${SPLIT_BP} BP` : this.splits.length === SPLITS.length ? 'ゴールで巻き返そう' : '次の中間点を狙おう';
          hud.raceCue(`第${this.splits.length}区間 ${won ? '先着！' : 'ライバル先着'}`, detail, won ? 'win' : 'loss');
        }
      }
      if (!this.outcome && !split && ahead && !this.ahead && this.time >= this.nextLeadCue) {
        this.nextLeadCue = this.time + 4;
        audio.event({ type: 'lead' });
        hud.raceCue('逆転！', 'そのままリードを守れ', 'lead');
      }
      this.ahead = ahead;
      this.raceLeft = Math.max(0, this.raceLeft - dt);
      if (this.outcome) {
        this.finished = true; this.playerWin = this.outcome === 'win';
        this.signal = this.blinkDir = 0;
        audio.horn(false);
        audio.event({ type: 'raceFinish', won: this.playerWin });
        hud.clearRaceCue();
        hud.message({ win: '一着！', rival: 'ライバルが先着！', cargo: '積荷全損！', time: 'タイムアップ！' }[this.outcome], 2, this.playerWin ? 'big' : 'big red');
      }
    } else if (!this.classic && !this.finished && p.s >= this.road.length) {
      this.finished = true;
      this.playerWin = this.rival ? !this.rival.finished : null;
      audio.airHorn(1.2, [233, 294, 349]);
      hud.message(`到着！　${this.stage.to}`, 4, 'big');
    }
    if (this.finished && !this.classic) {
      this.finishT += dt;
      if (!this.done && this.finishT > 3.2 && Math.abs(p.v) < 6) {
        this.done = true;
        this.onFinish(this.result());
        return;
      }
    }

    // ---- 描画用の状態 ----
    this._placeTruck(dt);
    if (this.guide) {
      this.guide.visible = !!this.signal && simple && !this.finished;
      if (this.guide.visible) {
        const d = LANES[this.lane + this.signal];
        const matrix = this.guideMatrix;
        for (let i = 0; i < this.guide.count; i++) {
          const s = p.s + 3 + i * 3;
          this.road.basis(s, matrix).setPosition(this.road.point(s, d, 0.12, _v));
          this.guide.setMatrixAt(i, matrix);
        }
        this.guide.instanceMatrix.needsUpdate = true;
        this.guide.material.opacity = 0.8 + Math.sin(this.time * 6) * 0.18;
      }
    }
    this.traffic.render(this.time);
    if (this.rival) this.rival.render(dt, this.time);
    this.sparks.update(dt);
    if (p.scrape > 0.6 && p.contactSide && Math.abs(p.v) > 3) {
      this.road.point(p.s, p.d + p.contactSide * this.truck.halfW, 0.45, _v);
      this.sparks.emit(_v, _v2.copy(this.vel).multiplyScalar(0.6), 2, 3);
    }

    // 点滅信号・オービスの閃光
    const M = this.assets.mat;
    const blink = Math.sin(this.time * Math.PI * 2 * 0.9) > -0.1;
    M.signalYellow.color.setRGB(1, 0.6, 0.05).multiplyScalar(blink ? 5 : 0.08);
    if (this.orbisFlashT > 0) M.orbisFlash.color.setRGB(14, 9, 9);
    else M.orbisFlash.color.setRGB(0.2, 0.02, 0.02);

    // トンネル内は空の光を落とす
    const inTunnel = z.type === 'tunnel';
    const tf = (this.tunnelF = lerp(this.tunnelF ?? (inTunnel ? 1 : 0), inTunnel ? 1 : 0, Math.min(1, dt * 1.5)));
    this.hemi.intensity = this.light.ambient * (1 - tf * 0.85);
    this.keyLight.intensity = this.light.key * (1 - tf);
    this.scene.fog.density = this.light.density * (1 - tf * 0.5);
    this.scene.fog.color.lerpColors(this.outdoorFog, this.tunnelFog, tf);
    // 昼夕の空の映り込みはトンネル内で弱める
    const envK = this.road.period === 'night' ? 1 : 1 - tf * 0.8;
    if (Math.abs(envK - (this.envK ?? 1)) > 0.01) { this.envK = envK; setEnvLevel(this.assets, envK); }
    this.lamps.update(dt, this.road, p.s);

    this._updateCamera(dt, !!a.cam);
    if (this.rain) this.rain.update(dt, this.camera, this.vel, !inTunnel || tf < 0.7);

    // ---- HUD・音 ----
    const remainKm = this.stage.realKm * (1 - clamp(p.s / this.road.length, 0, 1));
    hud.update(dt, {
      rpm: p.rpm, kmh, gear: p.gearLabel, auto: p.auto, clock: this.clock,
      remainKm, progress: p.s / this.road.length,
      rivalProgress: this.rival ? this.rival.s / this.road.length : null,
      rivalGap: this.rival ? this.rival.s - p.s : 0,
      brakeTemp: p.brakeTemp, cargo: p.cargoHealth, cargoStress: p.cargoStress || 0, damage: p.damage,
      exhaust: p.exhaustOn, limiter: p.limiter, highBeam: this.highBeam, deco: this.deco,
      autoSteer: simple, signal: this.signal, draft: this.draft, raceLeft: this.raceLeft, splits: this.splits,
      money: st.money - this.fines - this.tow, rollRisk: p.rolled ? 0 : p.rollRisk,
      wrongWay: this.wrongT > 2, over: kmh - limit,
    });
    hud.setMirror(this.mirrorOn ? this._mirrorRect() : null);
    audio.update(dt, {
      rpm: p.rpm, load: p.load, boost: p.boost, exhaust: p.exhaustOn, v: p.v,
      scrape: p.scrape > 0.5, slide: p.slide, wet: this.wet, rain: this.wet, tunnel: inTunnel,
      cab: this.camMode === 'cab', engineOn: true,
    });
  }

  _toast(t) { this.hud.message(t, 1.2, 'small'); }

  toggleSteering() {
    const settings = this.state.settings, key = this.steerSetting;
    settings[key] = !settings[key];
    this.signal = this.blinkDir = this.blinkT = 0;
    if (settings[key]) this.lane = Math.min(this._nearestLane(), this.classic ? 1 : 3);
    this._toast(settings[key] ? (this.classic ? 'シンプル操作：左右で合図 → もう一度で移動' : 'オート操舵') : '手動ハンドル');
  }

  _nearestLane() {
    let best = 0;
    for (let i = 1; i < LANES.length; i++) if (Math.abs(this.phys.d - LANES[i]) < Math.abs(this.phys.d - LANES[best])) best = i;
    return best;
  }

  // 選択車線をトレースする操舵（道路曲率のフィードフォワード＋横位置・ヨー角のフィードバック）
  _autoSteer() {
    const p = this.phys, v = p.v, av = Math.abs(v);
    const kNow = this.road.info(p.s, this._ao).k;
    const kAhead = this.road.info(p.s + Math.max(0, v) * 0.3, this._ao).k;
    const sdot = (v * Math.cos(p.psi)) / Math.max(0.2, 1 - kNow * p.d);
    let psiDes = 0;
    if (v > 0.5) {
      const vmax = clamp(av * 0.075, 0.5, 1.8);
      const vlat = clamp(-(p.d - LANES[this.lane]) * 0.65, -vmax, vmax);
      psiDes = Math.asin(clamp(vlat / av, -0.5, 0.5));
    }
    const cap = 1.6 / Math.max(av, 1);
    const omega = kAhead * sdot + clamp(2.2 * (psiDes - p.psi), -cap, cap);
    const vEff = (v < 0 ? -1 : 1) * Math.max(av, 1.5);
    const delta = Math.atan((omega * WB * (1 + 0.0018 * v * v)) / vEff);
    const dMax = 0.62 / (1 + (av / 9) ** 2);
    return clamp(delta / dMax, -1, 1);
  }

  _handle(e) {
    const A = this.audio, hud = this.hud, p = this.phys;
    switch (e.type) {
      case 'shift': case 'blowoff': case 'air': case 'reverse': case 'carHorn': case 'rivalHorn':
        A.event(e); break;
      case 'grind':
        A.event(e); hud.message('ギア鳴り！ 回転が合っていません', 1.2, 'red'); break;
      case 'fade':
        if (this.fadeMsgT <= 0) { this.fadeMsgT = 9; hud.message('ブレーキが効かない！<br><small>排気ブレーキ（Space）とシフトダウンで速度を落とせ</small>', 3, 'red'); }
        break;
      case 'rollover':
        A.event(e); this.shake = 1.6; this.towT = 0;
        hud.message('横転！！', 3, 'big red');
        break;
      case 'impact': {
        A.event(e);
        this.shake = Math.min(1.4, this.shake + 0.15 + e.strength * 0.07);
        if (e.kind === 'rail') this.road.point(p.s, p.d + e.side * this.truck.halfW, 0.5, _v);
        else this.road.point(e.s, e.d, 0.9, _v);
        const n = Math.round(clamp(6 + e.strength * 4, 6, 60));
        this.sparks.emit(_v, _v2.copy(this.vel).multiplyScalar(0.5), n, 4 + e.strength * 0.4, e.kind === 'rail' ? 'spark' : 'glass');
        if (e.kind !== 'rail') this.sparks.emit(_v, _v2, Math.round(n / 2), 3, 'spark');
        break;
      }
      case 'cb': hud.cb(e.who, e.text); break;
    }
  }

  _doTow(rolled) {
    const p = this.phys;
    const cost = rolled ? 80000 : 30000;
    this.tow += cost; this.towN++;
    if (rolled) { p.damage = Math.min(100, p.damage + 25); p.cargoHealth = Math.max(0, p.cargoHealth - 30); }
    this.clock += rolled ? 30 : 10;
    p.reset(p.s, LANE.travel);
    this.lane = 0;
    const cars = this.traffic.cars;
    for (let i = cars.length - 1; i >= 0; i--) {
      if (Math.abs(cars[i].s - p.s) < 45) { cars[i].group.removeFromParent(); cars.splice(i, 1); }
    }
    if (this.rival && Math.abs(this.rival.s - p.s) < 15 && Math.abs(this.rival.d - LANE.travel) < 2.5) this.rival.s += 18;
    this.towT = -1; this.shake = 0;
    this.truck.body.position.set(0, 0, 0);
    this.hud.message(`レッカー移動　${yen(cost)}${rolled ? '<br><small>修理代・荷物の損傷が加算されます</small>' : ''}`, 3, '');
    this._syncPlayer();
  }

  _placeTruck(dt) {
    const p = this.phys, o = this.road.info(p.s, this.o);
    this.road.point(p.s, p.d, 0, this.tpos);
    const g = this.truck.group;
    g.position.copy(this.tpos);
    const h = o.th + p.psi;
    g.rotation.set(Math.atan(o.grade), -h, -o.bank);
    this.vel.set(Math.sin(h) * p.v, 0, -Math.cos(h) * p.v);
    const body = this.truck.body;
    if (p.rolled) {
      const t = p.rollAnim, ease = t * t * (3 - 2 * t);
      const th = p.rollDir * ease * Math.PI * 0.5;
      const px = -p.rollDir * this.truck.halfW;
      body.position.set(px - px * Math.cos(th), -px * Math.sin(th), 0);
      body.rotation.set(0, 0, th);
    } else {
      body.position.set(0, 0, 0);
      body.rotation.set(p.pitch, 0, p.roll);
    }
    const laneErr = this.state.settings[this.steerSetting] && !p.rolled ? LANES[this.lane] - p.d : 0;
    if (this.classic && Math.abs(laneErr) < 0.12) this.blinkDir = 0;
    const blink = this.classic ? this.signal || this.blinkDir : Math.abs(laneErr) > 0.5 ? Math.sign(laneErr) : this.blinkT > 0 ? this.blinkDir : 0;
    const blinkOn = blink !== 0 && (this.time * 1.5) % 1 < 0.5;
    if (blink && blinkOn !== this._blinkOn) this.audio.event({ type: 'blink', on: blinkOn });
    this._blinkOn = blinkOn;
    this.truck.update(dt, {
      v: p.v, steer: p.delta, brake: Math.max(p.brakeIn, this.finished ? 1 : 0), reverse: p.gear < 0,
      lights: this.highBeam || this.road.headlightsOn(o.zone), deco: this.deco, highBeam: this.highBeam, time: this.time, blink,
    });
  }

  _updateCamera(dt, snap) {
    const p = this.phys, cam = this.camera, g = this.gfx;
    const aspect = g.w / g.h;
    let fov = 58, near = 0.3;
    const o = this.road.info(p.s, this.o);
    const heading = o.th + p.psi;
    const body = this.truck.body;
    this.truck.group.updateMatrixWorld(true);
    const k = snap ? 1 : 1 - Math.exp(-dt * 2.6);
    this.camYaw = snap ? heading : angLerp(this.camYaw, heading, k);
    // Follow cameras keep the same view of the tail whatever the truck length (reference: 12 m)
    const tail = this.truck.halfLen - 6.1;

    switch (this.camMode) {
      case 'overhead': {
        // Lower the whole sightline before a tunnel and keep it low until the camera clears the exit.
        let clearance = 45;
        for (const z of this.road.zones) if (z.type === 'tunnel') {
          clearance = Math.min(clearance, Math.max(0, z.s0 - (p.s + 12), (p.s - 23) - z.s1));
        }
        const open = smooth(clearance / 45);
        const laneMiddle = (LANE.travel + LANE.pass) / 2;
        const followD = this.classic ? lerp(laneMiddle, p.d, 0.55) : p.d;
        this.camD = snap ? followD : lerp(this.camD, followD, 1 - Math.exp(-dt * 5));
        this.road.point(p.s - lerp(17, 23, open) - tail * 0.8, this.camD, lerp(5.25, 19, open), cam.position);
        this.road.point(p.s + lerp(6, 12, open), this.camD, 1.0, _v);
        cam.up.set(0, 1, 0);
        cam.lookAt(_v);
        fov = 54;
        break;
      }
      case 'chase': {
        let yaw = this.camYaw;
        if (this.countdown > 0) yaw += (this.countdown / 3.6) ** 1.6 * Math.PI * 0.85;
        const dist = Math.max(9, 15 + tail * 1.1) + Math.abs(p.v) * 0.06, hgt = 5.0 + Math.abs(p.v) * 0.02;
        _v.set(this.tpos.x - Math.sin(yaw) * dist, this.tpos.y + hgt, this.tpos.z + Math.cos(yaw) * dist);
        const gy = this.road.point(Math.max(0, p.s - dist * Math.cos(yaw - o.th)), p.d, 0, _v2).y + 1.4;
        if (_v.y < gy) _v.y = gy;
        if (snap) this.camPos.copy(_v); else this.camPos.lerp(_v, 1 - Math.exp(-dt * 10));
        cam.position.copy(this.camPos);
        _v.set(this.tpos.x + Math.sin(this.camYaw) * 9, this.tpos.y + 2.4, this.tpos.z - Math.cos(this.camYaw) * 9);
        cam.up.set(0, 1, 0);
        cam.lookAt(_v);
        fov = 56 + Math.abs(p.v) * 0.22;
        break;
      }
      case 'cab': case 'bumper': {
        const cab = this.camMode === 'cab';
        _v.fromArray(cab ? this.truck.eyes.cab : this.truck.eyes.bumper);
        cam.position.copy(_v).applyMatrix4(body.matrixWorld);
        body.getWorldQuaternion(_q);
        const ly = cab ? clamp(-p.delta * 1.3, -0.5, 0.5) : 0;
        this.lookYaw = snap ? ly : lerp(this.lookYaw, ly, 1 - Math.exp(-dt * 4));
        _qy.setFromAxisAngle(Y, this.lookYaw);
        _qx.setFromAxisAngle(X, cab ? -0.07 : -0.02);
        cam.quaternion.copy(_q).multiply(_qy).multiply(_qx);
        near = cab ? 0.05 : 0.2;
        fov = cab ? 66 : 62 + Math.abs(p.v) * 0.25;
        break;
      }
      case 'tv': {
        if (!this.tv || p.s > this.tv.s + 30 || this.tv.s - p.s > 420) {
          const side = Math.random() < 0.5 ? -1 : 1;
          const s = Math.min(this.road.total - 20, p.s + 110 + Math.abs(p.v) * 3);
          this.tv = { s, pos: this.road.point(s, side * (11 + Math.random() * 6), 2.5 + Math.random() * 4, new THREE.Vector3()) };
        }
        cam.position.copy(this.tv.pos);
        _v.copy(this.tpos); _v.y += 2;
        cam.up.set(0, 1, 0);
        cam.lookAt(_v);
        const dist = cam.position.distanceTo(_v);
        fov = clamp((2 * Math.atan(11 / dist) * 180) / Math.PI, 7, 60);
        break;
      }
    }
    // 衝撃で画面を揺らす
    if (this.shake > 0.01) {
      const s = this.shake * 0.25;
      cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; cam.position.z += (Math.random() - 0.5) * s;
      this.shake *= Math.exp(-dt * 5);
    }
    if (cam.fov !== fov || cam.aspect !== aspect || cam.near !== near) {
      cam.fov = snap ? fov : lerp(cam.fov, fov, Math.min(1, dt * 3) || 1);
      cam.aspect = aspect; cam.near = near;
      cam.updateProjectionMatrix();
    }
    this.sky.position.copy(cam.position);

    // バックモニター
    if (this.mirrorOn) {
      _v.fromArray(this.truck.eyes.back).applyMatrix4(body.matrixWorld);
      this.mirrorCam.position.copy(_v);
      body.getWorldQuaternion(_q);
      _qy.setFromAxisAngle(Y, Math.PI);
      _qx.setFromAxisAngle(X, -0.06);
      this.mirrorCam.quaternion.copy(_q).multiply(_qy).multiply(_qx);
      const r = this._mirrorRect();
      const asp = r.w / r.h;
      if (this.mirrorCam.aspect !== asp) { this.mirrorCam.aspect = asp; this.mirrorCam.updateProjectionMatrix(); }
    }
  }

  _mirrorRect() {
    const W = this.gfx.w, H = this.gfx.h;
    const w = Math.round(Math.min(W * 0.3, 440)), h = Math.round(w * 0.27);
    return { x: Math.round((W - w) / 2), y: Math.max(10, Math.round(H * 0.018)), w, h };
  }

  render() {
    const g = this.gfx;
    setGlowQuality(this.assets, g.quality);
    g.render(this.scene, this.camera);
    if (this.mirrorOn) {
      this.sky.position.copy(this.mirrorCam.position);
      g.renderMirror(this.scene, this.mirrorCam, this._mirrorRect());
      this.sky.position.copy(this.camera.position);
    }
  }

  result() {
    const p = this.phys;
    return {
      clock: this.clock, deadline: this.deadline,
      damage: p.damage, cargoHealth: p.cargoHealth,
      fines: this.fines, finesN: this.finesN, tow: this.tow, towN: this.towN,
      hasRival: !!this.rival, playerWin: !!this.playerWin,
      outcome: this.outcome,
      leads: this.splits.filter(Boolean).length,
      rivalName: this.rival ? this.rival.def.name : '',
      rivalLines: this.rival ? this.rival.def.lines : null,
    };
  }

  dispose() {
    const M = this.assets.mat;
    Object.assign(M.road, this.roadSave); M.road.needsUpdate = true;
    setEnvLevel(this.assets, 1);
    useEnvironment(this.assets, 'night');
    M.signalYellow.color.setRGB(1, 0.6, 0.05).multiplyScalar(5);
    M.orbisFlash.color.setRGB(0.2, 0.02, 0.02);
    this.audio.horn(false);
    this.traffic.dispose();
    if (this.guide) {
      this.guide.geometry.dispose();
      this.guide.material.dispose();
      this.guide.dispose();
    }
    if (this.rival) this.rival.dispose();
    this.truck.dispose();
    this.road.dispose();
    this.lamps.dispose();
    if (this.rain) this.rain.dispose();
    this.sparks.dispose();
    this.sky.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    this.hud.setMirror(null);
    this.hud.show(false);
  }
}
