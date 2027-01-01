import * as THREE from 'three';
import { MergeBag, mtx, buildDecoTruck, sharedTruckGeo } from './truckModel.js';
import { trackEnv } from './assets.js';
import { LANE, RAIL } from './road.js';
import { mulberry32, rand, pick, clamp, lerp } from './rng.js';
import { DEFAULT_CONFIG } from './data.js';

const PI = Math.PI;

// ---- 車種 ----
const TYPES = {
  kei: { len: 3.4, w: 1.48, mass: 850, weight: 0.24, fac: [0.88, 1.05], wheelR: 0.28,
    colors: [0xf2f2ee, 0xc8cacc, 0xe8dcc4, 0x9cc4d8, 0x2a2c30, 0xd8b8c0] },
  sedan: { len: 4.7, w: 1.78, mass: 1450, weight: 0.3, fac: [0.95, 1.15], wheelR: 0.31,
    colors: [0xf4f4f2, 0xb8bbbf, 0x15161a, 0x3a3e46, 0x1a2a48, 0x6a1418, 0xcfc6b0] },
  minivan: { len: 4.8, w: 1.8, mass: 1800, weight: 0.18, fac: [0.93, 1.1], wheelR: 0.32,
    colors: [0xf4f4f2, 0xb8bbbf, 0x15161a, 0x4a4f58, 0x2d3a2c] },
  taxi: { len: 4.7, w: 1.7, mass: 1400, weight: 0.08, fac: [0.95, 1.1], wheelR: 0.3,
    colors: [0xe8c41c, 0x1a3a26, 0x151518] },
  truck2t: { len: 6.2, w: 1.95, mass: 4500, weight: 0.12, fac: [0.88, 1.0], wheelR: 0.38,
    colors: [0xf2f2ee, 0x2e5aa8, 0x3c8a4a] },
  truck10t: { len: 11.8, w: 2.49, mass: 18000, weight: 0.08, fac: [0.85, 0.95], wheelR: 0.52,
    colors: [0xf2f2ee, 0x2a4c9a, 0x6a6c70, 0x1d5e3a] },
};
const TYPE_KEYS = Object.keys(TYPES);

// 区間ごとの交通量（台/km）
const DENS = { town: [9, 7], rural: [5, 4], mountain: [2.5, 2.5], tunnel: [4, 4], bridge: [5, 5], coast: [4, 4], bypass: [9, 6] };

function lampMats(assets) {
  const M = assets.mat;
  if (!M.carHead) {
    sharedTruckGeo(assets);
    M.carHead = new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 6.6, 5.8) });
    M.carHeadOff = new THREE.MeshBasicMaterial({ color: 0x9ea6ad });
    M.carTail = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, 0.03, 0.02) });
    M.carBrake = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.12, 0.05) });
    M.carMarker = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.5, 1.3, 0.15) });
    M.taxiLamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.0, 1.3) });
    M.taxiVacant = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 0.15, 0.08) });
    const sp = (c, o = 1) => new THREE.SpriteMaterial({ map: assets.tex.glow, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: o });
    M.spHead = sp(new THREE.Color(1.6, 1.5, 1.3));
    M.spTail = sp(new THREE.Color(0.7, 0.02, 0.01));
    M.spBrake = sp(new THREE.Color(2.4, 0.06, 0.03));
    M.carPool = new THREE.MeshBasicMaterial({ map: assets.tex.pool, color: new THREE.Color(0.42, 0.4, 0.35), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 });
    M.carPaint = new Map();
  }
  return M;
}

function paintMat(M, assets, hex, metal = true) {
  const key = hex + (metal ? 'm' : '');
  if (!M.carPaint.has(key)) {
    M.carPaint.set(key, trackEnv(assets, new THREE.MeshPhysicalMaterial({ color: hex, metalness: metal ? 0.45 : 0.1, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08, envMap: assets.env, envMapIntensity: 0.9 })));
  }
  return M.carPaint.get(key);
}

// 上面をすぼめた箱
function taperBox(topW, topL, topOff = 0) {
  const g = new THREE.BoxGeometry(1, 1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 0) { p.setX(i, p.getX(i) * topW); p.setZ(i, p.getZ(i) * topL + topOff); }
  }
  g.computeVertexNormals();
  return g;
}

const templates = new Map();
function getTemplate(type, colorIdx, assets) {
  const key = type + ':' + colorIdx;
  if (templates.has(key)) return templates.get(key);
  const M = lampMats(assets), G = assets.geo;
  const T = TYPES[type];
  const hex = T.colors[colorIdx];
  const paint = paintMat(M, assets, hex, type !== 'taxi' && type !== 'truck10t' && type !== 'truck2t');
  const bag = new MergeBag();
  const L = T.len, W = T.w, hl = L / 2;
  const head = [], tail = [], markers = [];
  const wheel = (x, z, r, wd = 0.22) => {
    bag.add(G.cyl, M.rubber, mtx(x, r, z, r * 2, wd, r * 2, 0, 0, PI / 2));
    bag.add(G.cyl, M.steelWheel, mtx(x + Math.sign(x) * 0.02, r, z, r * 1.2, wd * 0.95, r * 1.2, 0, 0, PI / 2));
  };
  let lampY = 0.75, headY = 0.72, roofH = 1.45;
  if (type === 'sedan' || type === 'taxi' || type === 'kei' || type === 'minivan') {
    const r = T.wheelR;
    const bodyTop = type === 'kei' ? 0.95 : type === 'minivan' ? 1.0 : 0.98;
    roofH = type === 'kei' ? 1.68 : type === 'minivan' ? 1.85 : 1.45;
    const cabL = type === 'sedan' || type === 'taxi' ? 0.5 : type === 'kei' ? 0.72 : 0.74;
    const cabOff = type === 'sedan' || type === 'taxi' ? 0.03 : type === 'kei' ? 0.06 : 0.04;
    const topL = type === 'sedan' || type === 'taxi' ? 0.62 : 0.9;
    // 下半分（ボンネット・トランクが少し低い）
    const lower = new THREE.BoxGeometry(1, 1, 1);
    const lp = lower.attributes.position;
    for (let i = 0; i < lp.count; i++) {
      if (lp.getY(i) > 0 && Math.abs(lp.getZ(i)) > 0.49) lp.setY(i, 0.38);
      if (lp.getY(i) < 0) lp.setX(i, lp.getX(i) * 0.97);
    }
    lower.computeVertexNormals();
    bag.add(lower, paint, mtx(0, (0.3 + bodyTop) / 2, 0, W, bodyTop - 0.3, L));
    bag.add(G.box, M.blackPlastic, mtx(0, 0.36, 0, W + 0.02, 0.12, L - 0.4));
    // キャビン（ガラス）＋屋根
    const cab = taperBox(0.84, topL, type === 'minivan' || type === 'kei' ? 0.03 : 0.04);
    bag.add(cab, M.glassDark, mtx(0, (bodyTop + roofH) / 2 - 0.02, L * cabOff, W * 0.94, roofH - bodyTop - 0.04, L * cabL));
    bag.add(G.box, paint, mtx(0, roofH - 0.02, L * cabOff + L * cabL * 0.02, W * 0.8, 0.05, L * cabL * topL * 0.96));
    // ピラー
    for (const s of [-1, 1]) bag.add(G.box, paint, mtx(s * W * 0.44, (bodyTop + roofH) / 2, L * cabOff, 0.06, roofH - bodyTop - 0.05, 0.08));
    for (const s of [-1, 1]) for (const z of [-hl + 0.85, hl - 0.85]) wheel(s * (W / 2 - 0.12), z, r);
    // バンパー
    bag.add(G.box, M.blackPlastic, mtx(0, 0.42, -hl - 0.03, W * 0.98, 0.2, 0.1));
    bag.add(G.box, M.blackPlastic, mtx(0, 0.42, hl + 0.03, W * 0.98, 0.2, 0.1));
    bag.add(G.box, M.blackPlastic, mtx(0, 0.6, -hl - 0.01, W * 0.4, 0.14, 0.04)); // グリル
    headY = bodyTop - 0.14; lampY = bodyTop - 0.12;
    for (const s of [-1, 1]) {
      head.push([s * W * 0.36, headY, -hl - 0.02, W * 0.2, 0.1, 0.06]);
      tail.push([s * W * 0.38, lampY, hl + 0.02, W * 0.18, 0.12, 0.05]);
    }
    if (type === 'taxi') {
      bag.add(G.box, M.taxiLamp, mtx(0, roofH + 0.12, 0, 0.5, 0.2, 0.22));
      bag.add(G.box, M.taxiVacant, mtx(-0.45, bodyTop + 0.22, -L * 0.18, 0.28, 0.1, 0.04));
    }
  } else {
    const big = type === 'truck10t';
    const r = T.wheelR;
    const cabW = big ? 2.49 : 1.9, cabH = big ? 3.25 : 2.35, cabL = big ? 2.25 : 1.75, cabY0 = big ? 1.05 : 0.6;
    const boxH = big ? 3.75 : 3.0, boxY0 = big ? 1.15 : 0.95;
    const cabZ = -hl + cabL / 2;
    const cabG = new THREE.BoxGeometry(1, 1, 1);
    const cp = cabG.attributes.position;
    for (let i = 0; i < cp.count; i++) if (cp.getY(i) > 0 && cp.getZ(i) < 0) cp.setZ(i, cp.getZ(i) * 0.88);
    cabG.computeVertexNormals();
    bag.add(cabG, paint, mtx(0, (cabY0 + cabH) / 2, cabZ, cabW, cabH - cabY0, cabL));
    bag.add(G.plane, M.glassDark, mtx(0, cabH - (cabH - cabY0) * 0.3, -hl + 0.04, cabW * 0.9, (cabH - cabY0) * 0.38, 1, -0.12, PI));
    for (const s of [-1, 1]) bag.add(G.plane, M.glassDark, mtx(s * (cabW / 2 + 0.005), cabH - (cabH - cabY0) * 0.3, cabZ - 0.1, cabL * 0.55, (cabH - cabY0) * 0.34, 1, 0, s * PI / 2));
    bag.add(G.plane, M.grille, mtx(0, cabY0 + 0.45, -hl - 0.005, cabW * 0.6, 0.45, 1, 0, PI));
    bag.add(G.box, M.blackPlastic, mtx(0, cabY0 - 0.05, -hl - 0.05, cabW, 0.3, 0.15));
    const boxL = L - cabL - 0.15;
    bag.add(G.box, big ? M.alu : M.aluPlain, mtx(0, (boxY0 + boxH) / 2, hl - boxL / 2, big ? 2.49 : 2.0, boxH - boxY0, boxL));
    bag.add(G.box, M.darkMetal || M.blackPlastic, mtx(0, boxY0 - 0.2, 0, cabW * 0.7, 0.25, L - 0.4));
    // 車輪
    const axles = big ? [-hl + 1.3, -hl + 2.9, hl - 3.0, hl - 1.7] : [-hl + 1.1, hl - 1.4];
    axles.forEach((z, k) => {
      for (const s of [-1, 1]) {
        wheel(s * (cabW / 2 - 0.2), z, r, 0.3);
        if (k >= (big ? 2 : 1)) wheel(s * (cabW / 2 - 0.5), z, r, 0.28);
      }
    });
    headY = cabY0 + 0.15; lampY = boxY0 - 0.15;
    for (const s of [-1, 1]) {
      head.push([s * cabW * 0.38, headY, -hl - 0.1, 0.32, 0.16, 0.06]);
      tail.push([s * cabW * 0.42, lampY, hl + 0.03, 0.26, 0.14, 0.05]);
      // 車幅灯・側面マーカー
      const n = big ? 6 : 3;
      for (let i = 0; i < n; i++) markers.push([s * (cabW / 2 + 0.02), boxY0 - 0.32, hl - 0.6 - i * ((boxL - 1) / Math.max(1, n - 1))]);
      markers.push([s * cabW * 0.45, cabH + 0.05, -hl + 0.25]);
    }
    roofH = big ? boxH : boxH;
  }
  for (const m of markers) bag.add(G.box, M.carMarker, mtx(m[0], m[1], m[2], 0.06, 0.06, 0.1));
  for (const h of head) bag.add(G.box, M.carHead, mtx(...h));
  const tmp = new THREE.Group();
  const owned = [];
  bag.build(tmp, owned);
  const statics = tmp.children.map((c) => ({ geo: c.geometry, mat: c.material }));
  const tb = new MergeBag();
  for (const t of tail) tb.add(G.box, M.carTail, mtx(...t));
  const tmp2 = new THREE.Group();
  tb.build(tmp2, owned);
  const tpl = { type, statics, tailGeo: tmp2.children[0].geometry, head, tail, roofH, L, W };
  templates.set(key, tpl);
  return tpl;
}

class Car {
  constructor(tpl, assets, dir) {
    const M = assets.mat, G = assets.geo;
    this.type = tpl.type; this.def = TYPES[tpl.type];
    this.len = tpl.L; this.wid = tpl.W; this.mass = this.def.mass; this.dir = dir;
    const g = (this.group = new THREE.Group());
    g.rotation.order = 'YXZ';
    for (const s of tpl.statics) {
      const mesh = new THREE.Mesh(s.geo, s.mat);
      if (s.mat === M.carHead) this.headMesh = mesh;
      g.add(mesh);
    }
    this.tailMesh = new THREE.Mesh(tpl.tailGeo, M.carTail);
    g.add(this.tailMesh);
    this.headSp = []; this.tailSp = [];
    for (const h of tpl.head) {
      const sp = new THREE.Sprite(M.spHead);
      sp.position.set(h[0], h[1], h[2] - 0.25);
      sp.scale.setScalar(1.3);
      g.add(sp); this.headSp.push(sp);
    }
    for (const t of tpl.tail) {
      const sp = new THREE.Sprite(M.spTail);
      sp.position.set(t[0], t[1], t[2] + 0.2);
      sp.scale.setScalar(0.9);
      g.add(sp); this.tailSp.push(sp);
    }
    const pool = this.headPool = new THREE.Mesh(G.poolPlane, M.carPool);
    pool.position.set(0, 0.06, -tpl.L / 2 - 10);
    pool.scale.set(6, 1, 18);
    g.add(pool);
    const sh = new THREE.Mesh(G.poolPlane, M.shadowBlob);
    sh.position.y = 0.03;
    sh.scale.set(tpl.W * 1.5, 1, tpl.L * 1.25);
    g.add(sh);
    this.braking = false; this.flash = 0; this.yawOff = 0; this.acc = 0;
    this.laneT = Math.random() * 2; this.hitT = 0; this.honkT = 0; this.ddot = 0;
  }
  setBrake(b) {
    if (b === this.braking) return;
    this.braking = b;
    const M = this.tailMesh.material;
    this.tailMesh.material = b ? this._brakeMat : this._tailMat;
    for (const sp of this.tailSp) { sp.material = b ? this._spBrake : this._spTail; sp.scale.setScalar(b ? 1.4 : 0.9); }
    void M;
  }
}

const _v = new THREE.Vector3();

// 1次元の衝突（反発係数 e）
function impulse1D(v1, m1, v2, m2, e = 0.15) {
  const J = ((1 + e) * (v1 - v2)) / (1 / m1 + 1 / m2);
  return [v1 - J / m1, v2 + J / m2];
}

export class Traffic {
  constructor(road, assets, scene, seed) {
    this.road = road; this.assets = assets; this.scene = scene;
    this.r = mulberry32(seed * 7 + 3);
    this.cars = [];
    this.spawnT = 0;
    this.inited = false;
    this.o = {};
    lampMats(assets);
  }

  _density(s, dir) {
    const z = this.road.zoneAt(s);
    const d = DENS[z.type] || [4, 4];
    return dir > 0 ? d[0] : d[1];
  }

  _pickType() {
    let x = this.r(), acc = 0;
    for (const k of TYPE_KEYS) { acc += TYPES[k].weight; if (x <= acc) return k; }
    return 'sedan';
  }

  _clear(s, d, dir, gapF, gapB, player, rival) {
    for (const c of this.cars) {
      if (Math.abs(c.d - d) > 2.6) continue;
      const ds = (c.s - s) * dir;
      if (ds > -gapB - c.len / 2 && ds < gapF + c.len / 2) return false;
    }
    for (const o of [player, rival]) {
      if (!o || Math.abs(o.d - d) > 2.8) continue;
      const ds = (o.s - s) * dir;
      if (ds > -gapB - 7 && ds < gapF + 7) return false;
    }
    return true;
  }

  spawn(s, dir, lane, v) {
    const r = this.r;
    const type = this._pickType();
    const T = TYPES[type];
    const ci = Math.floor(r() * T.colors.length);
    const tpl = getTemplate(type, ci, this.assets);
    const c = new Car(tpl, this.assets, dir);
    const M = this.assets.mat;
    c._tailMat = M.carTail; c._brakeMat = M.carBrake; c._spTail = M.spTail; c._spBrake = M.spBrake;
    c.s = s; c.d = lane; c.lane = lane;
    c.agg = rand(r, T.fac[0], T.fac[1]);
    c.v0 = this._v0(c, s);
    c.v = v != null ? v : c.v0 * rand(r, 0.85, 1.0);
    // The original has unresponsive motorists; the share here is game tuning.
    if (this.road.stage.classic && dir > 0) c.responds = r() >= 0.28;
    this.scene.add(c.group);
    this.cars.push(c);
    return c;
  }

  _v0(c, s) {
    const lim = this.road.limitAt(s);
    let v = ((lim + 8) / 3.6) * c.agg;
    if (c.type === 'truck10t') v = Math.min(v, 82 / 3.6);
    if (c.type === 'truck2t') v = Math.min(v, 88 / 3.6);
    const i = clamp(Math.floor(s / 2), 0, this.road.n - 1);
    const km = this.road.KMAX[i];
    if (km > 1e-4) v = Math.min(v, Math.sqrt(2.4 / km));
    return v;
  }

  _fill(player, rival) {
    const r = this.r, road = this.road;
    for (const dir of [1, -1]) {
      let s = Math.max(30, player.s - 220);
      const end = Math.min(road.total - 40, player.s + 1250);
      while (s < end) {
        const dens = this._density(s, dir);
        s += (1000 / dens) * rand(r, 0.5, 1.5);
        if (s >= end) break;
        if (dir > 0 && Math.abs(s - player.s) < 70) continue;
        const lane = dir > 0 ? (r() < 0.8 ? LANE.travel : LANE.pass) : (r() < 0.8 ? LANE.oncTravel : LANE.oncPass);
        if (this._clear(s, lane, dir, 25, 25, player, rival)) this.spawn(s, dir, lane);
      }
    }
    this.inited = true;
  }

  _spawnEdges(player, rival) {
    const r = this.r, road = this.road;
    for (const dir of [1, -1]) {
      const n = this.cars.reduce((a, c) => a + (c.dir === dir ? 1 : 0), 0);
      const desired = clamp(Math.round(this._density(player.s + 400, dir) * 1.45), 2, 22);
      if (n >= desired) continue;
      let s, v;
      if (dir > 0) {
        if (player.v < 12 && r() < 0.5) { s = player.s - rand(r, 180, 230); v = Math.max(player.v + 4, 14); }
        else s = player.s + rand(r, 1050, 1300);
      } else s = player.s + rand(r, 900, 1250);
      if (s < 20 || s > road.total - 40) continue;
      const lane = dir > 0 ? (r() < 0.75 ? LANE.travel : LANE.pass) : (r() < 0.8 ? LANE.oncTravel : LANE.oncPass);
      if (this._clear(s, lane, dir, 40, 40, player, rival)) this.spawn(s, dir, lane, v);
    }
  }

  // 前方車両（同方向・自車線）を探す。player / rival も含む
  _leader(c, player, rival) {
    let best = null, gap = 1e9;
    const consider = (o, ov) => {
      if (Math.abs(o.d - c.d) > 2.4 && Math.abs(o.d - (c.target ?? c.d)) > 2.4) return;
      const ds = (o.s - c.s) * c.dir;
      if (ds <= 0) return;
      const g = ds - (o.len + c.len) / 2;
      if (g < gap) { gap = g; best = { v: ov, gap: g, obj: o }; }
    };
    for (const o of this.cars) if (o !== c && o.dir === c.dir) consider(o, o.v);
    // 対向車線上で逆向きに走る自車も障害物として扱う
    if (player) consider(player, player.vs * c.dir);
    if (rival && rival !== c) consider(rival, rival.v * c.dir);
    return best;
  }

  _laneFree(c, lane, front, back, player, rival) {
    for (const o of this.cars) {
      if (o === c) continue;
      const mergingHere = this.road.stage.classic && o.target != null && Math.abs(o.target - lane) <= 2.2;
      if (Math.abs(o.d - lane) > 2.2 && !mergingHere) continue;
      const ds = (o.s - c.s) * c.dir;
      if (ds > -back - (o.len + c.len) / 2 && ds < front + (o.len + c.len) / 2) return false;
    }
    for (const o of [player, rival]) {
      if (!o || Math.abs(o.d - lane) > 2.4) continue;
      const ds = (o.s - c.s) * c.dir;
      if (ds > -back - 8 && ds < front + 8) return false;
    }
    return true;
  }

  _requestPassage(player, rival, honk, speaker) {
    let target, range = 80;
    if (rival && rival.s > player.s && Math.abs(rival.d - player.d) < 2.4) range = Math.min(range, rival.s - player.s);
    for (const c of this.cars) {
      const gap = c.s - player.s;
      if (c.dir > 0 && gap > 0 && gap < range && Math.abs(c.d - player.d) < 2.4) {
        range = gap; target = c;
      }
    }
    if (!target?.responds || target.hitT > 0) return;
    if (honk) target.hurryT = 4;
    if (speaker && Math.abs(target.d - (target.target ?? target.d)) < 0.35) {
      const next = Math.abs(target.d - LANE.travel) < Math.abs(target.d - LANE.pass) ? LANE.pass : LANE.travel;
      if (this._laneFree(target, next, 25, 12, player, rival)) {
        target.target = next; target.laneT = 5;
      }
    }
  }

  update(dt, player, rival, events, honk, speaker = false) {
    const road = this.road;
    if (!this.inited) this._fill(player, rival);
    this.spawnT -= dt;
    if (this.spawnT <= 0) { this.spawnT = 0.3; this._spawnEdges(player, rival); }

    const cars = this.cars;
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      const rel = c.s - player.s;
      if (rel < -300 || rel > 1450 || c.s < 2 || c.s > road.total - 10) {
        c.group.removeFromParent();
        cars.splice(i, 1);
      }
    }

    if (road.stage.classic && (honk || speaker)) this._requestPassage(player, rival, honk, speaker);
    const IDM_A = 1.5, IDM_B = 2.5, T = 1.4, S0 = 4;
    for (const c of cars) {
      c.v0 = lerp(c.v0, this._v0(c, c.s), Math.min(1, dt * 0.5));
      if (c.target == null) c.target = c.d;
      // 車線変更
      c.laneT -= dt;
      const travel = c.dir > 0 ? LANE.travel : LANE.oncTravel;
      const pass = c.dir > 0 ? LANE.pass : LANE.oncPass;
      const lead = this._leader(c, player, rival);
      if (c.laneT <= 0 && c.hitT <= 0) {
        c.laneT = 1 + this.r() * 1.2;
        const inTravel = Math.abs(c.target - travel) < 0.5;
        if (inTravel && lead && lead.gap < 55 && lead.v < c.v0 - 2.5 && c.type !== 'truck10t') {
          if (this._laneFree(c, pass, 35, 25, player, rival)) c.target = pass;
        } else if (!inTravel) {
          if (this._laneFree(c, travel, 55, 18, player, rival)) c.target = travel;
        }
        if (c.yieldT > 0 && !inTravel && this._laneFree(c, travel, 30, 12, player, rival)) c.target = travel;
      }
      if (!road.stage.classic && honk && c.dir > 0) {
        const ds = c.s - player.s;
        if (ds > 0 && ds < 80 && Math.abs(c.d - player.d) < 2.4) {
          c.yieldT = 4; c.laneT = Math.min(c.laneT, 0.2 + this.r() * 0.4);
        }
      }
      c.yieldT = Math.max(0, (c.yieldT || 0) - dt);
      const dd = c.target - c.d;
      const ddTarget = clamp(dd * 1.2, -1.3, 1.3);
      c.ddot = lerp(c.ddot, ddTarget, Math.min(1, dt * 3));
      c.d += c.ddot * dt;

      // IDM
      c.hurryT = Math.max(0, (c.hurryT || 0) - dt);
      let v0 = c.v0 + (c.hurryT > 0 ? 8 : 0);
      if (c.hitT > 0) { c.hitT -= dt; v0 = 0; }
      let acc = IDM_A * (1 - Math.pow(Math.max(0, c.v) / Math.max(1, v0), 4));
      if (v0 === 0) acc = -4;
      if (lead) {
        const dv = c.v - lead.v;
        const sStar = S0 + Math.max(0, c.v * T + (c.v * dv) / (2 * Math.sqrt(IDM_A * IDM_B)));
        acc -= IDM_A * (sStar / Math.max(0.5, lead.gap)) ** 2;
      }
      acc = clamp(acc, -8, IDM_A);
      c.acc = acc;
      c.v = c.v < 0 ? Math.min(0, c.v + 6 * dt) : Math.max(0, c.v + acc * dt);
      c.s += c.v * c.dir * dt;

      // 対向車：逆走している自車にパッシング＆クラクション
      if (c.dir < 0 && lead && lead.obj === player && lead.gap < 160) {
        c.flash = Math.max(c.flash, 0.5);
        c.honkT -= dt;
        if (c.honkT <= 0 && lead.gap < 110) { c.honkT = 2.5; events.push({ type: 'carHorn', s: c.s, d: c.d }); }
      }
      c.flash = Math.max(0, c.flash - dt);
      c.setBrake(acc < -1.2 || c.v < 0.3);
    }
    this._collide(player, rival, events);
  }

  _collide(player, rival, events) {
    const ph = player.phys;
    const ps = Math.abs(Math.sin(player.psi)), pc = Math.abs(Math.cos(player.psi));
    const hw = player.halfW || 1.25;
    const phl = player.len / 2 * pc + hw * ps, phw = hw * pc + player.len / 2 * ps;
    const bodies = rival ? [...this.cars, rival] : this.cars;
    for (const c of bodies) {
      const ds = c.s - player.s;
      if (Math.abs(ds) > 25) continue;
      const os = phl + c.len / 2 - Math.abs(ds);
      const od = phw + c.wid / 2 - Math.abs(c.d - player.d);
      if (os <= 0 || od <= 0) continue;
      const pv = player.vs;
      const cv = c.v * (c.dir ?? 1);
      if (os < od) {
        const closing = (pv - cv) * Math.sign(ds);
        if (closing > 0.05) {
          const [pv2, cv2] = impulse1D(pv, ph.mass, cv, c.mass);
          const sev = closing * Math.pow(c.mass / (c.mass + ph.mass), 0.35);
          ph.collide((pv2 - pv) / Math.max(0.3, pc), sev);
          c.v = c === rival ? Math.max(0, cv2) : cv2 * c.dir;
          if (c.hitT !== undefined) c.hitT = 4;
          if (c !== rival) {
            const side = Math.sign(c.d - player.d) || c.dir;
            c.target = c.d + side * 2.6;
            c.ddot = side * Math.min(3, closing * 0.25);
          }
          events.push({ type: 'impact', strength: closing, kind: 'car', s: (c.s + player.s) / 2, d: (c.d + player.d) / 2, front: ds > 0 });
        }
        const sep = os + 0.02;
        const share = ph.mass / (ph.mass + c.mass);
        c.s += Math.sign(ds || 1) * sep * share;
        ph.s -= Math.sign(ds || 1) * sep * (1 - share);
      } else {
        const sgn = Math.sign(c.d - player.d || 1);
        const share = ph.mass / (ph.mass + c.mass);
        c.d += sgn * od * share;
        if (c.target !== undefined) c.target = c.d;
        ph.d -= sgn * od * (1 - share);
        const rel = Math.abs(pv - cv);
        if (!c._scrapeT || c._scrapeT <= 0) {
          const sev = (1.5 + rel * 0.25) * Math.pow(c.mass / (c.mass + ph.mass), 0.35);
          ph.collide(0, sev);
          events.push({ type: 'impact', strength: 1.5 + rel * 0.25, kind: 'side', s: (c.s + player.s) / 2, d: (c.d + player.d) / 2 });
          c._scrapeT = 0.4;
          if (c.hitT !== undefined) c.hitT = 3;
        }
        ph.v -= (pv - cv) * 0.04;
      }
      c._scrapeT = (c._scrapeT || 0) - 1 / 60;
    }
  }

  render(time) {
    const road = this.road, o = this.o;
    for (const c of this.cars) {
      road.info(c.s, o);
      road.point(c.s, c.d, 0, _v);
      c.group.position.copy(_v);
      const yawOff = Math.atan2(c.ddot, Math.max(2, c.v)) * c.dir;
      const yaw = -(o.th + yawOff) + (c.dir < 0 ? PI : 0);
      c.group.rotation.set(Math.atan(o.grade) * c.dir, yaw, -o.bank * c.dir);
      const f = 1 + c.flash * 2.5 * (Math.sin(time * 18) > 0 ? 1 : 0.2);
      const on = road.headlightsOn(o.zone) || c.flash > 0;
      c.headMesh.material = on ? this.assets.mat.carHead : this.assets.mat.carHeadOff;
      c.headPool.visible = on;
      for (const sp of c.headSp) { sp.visible = on; sp.scale.setScalar(1.3 * f); }
    }
  }

  dispose() {
    for (const c of this.cars) c.group.removeFromParent();
    this.cars = [];
  }
}

// ---- ライバルのデコトラ ----
export class Rival {
  constructor(def, road, assets, scene, startS, d = LANE.pass) {
    this.def = def; this.road = road;
    const cfg = { ...DEFAULT_CONFIG, ...def.config };
    this.model = buildDecoTruck(cfg, assets, { name: def.andonText, plate: '11-88' });
    this.model.group.rotation.order = 'YXZ';
    scene.add(this.model.group);
    this.s = startS; this.d = d; this.target = d; this.ddot = 0;
    // Size from the sample truck it drives (light truck to tractor-trailer); mass only for collisions
    this.v = 0; this.len = this.model.length; this.wid = this.model.halfW * 2; this.mass = Math.round(20000 * Math.min(1.25, Math.max(0.35, this.model.length / 12.2))); this.dir = 1;
    this.finished = false; this.finishTime = null;
    this.ahead = false; this.cbT = 4; this.hornT = 0; this.laneT = 0;
    this.go = false; this.brake = 0; this.roll = 0; this.o = {};
    this.speedF = def.speed;
  }

  _curveSpeed(s) {
    const road = this.road;
    const aLat = 2.9 * this.speedF;
    const decel = 2.2;
    let best = 1e9;
    for (let x = 0; x <= 220; x += 10) {
      const i = clamp(Math.floor((s + x) / 2), 0, road.n - 1);
      const k = Math.max(1e-5, road.KMAX[i]);
      const vc = Math.sqrt(aLat / k);
      best = Math.min(best, Math.sqrt(vc * vc + 2 * decel * x));
    }
    return best;
  }

  update(dt, player, traffic, time, events) {
    if (!this.go) { this.v = 0; return; }
    const road = this.road;
    const classic = road.stage.classic;
    let vmax = classic ? 32 * this.speedF : 24.6 * Math.min(1, this.speedF + 0.03);
    const gap = this.s - player.s;
    if (gap > 350) vmax *= 0.9;
    else if (gap < -220) vmax = Math.min(classic ? 36 : 25, vmax * 1.06);
    let vt = classic ? vmax : Math.min(vmax, this._curveSpeed(this.s));
    if (this.finished) vt = Math.max(0, vt * 0.4);
    // 前方車両
    let lead = null, lg = 1e9;
    const chk = (o, ov) => {
      if (Math.abs(o.d - this.d) > 2.3 && Math.abs(o.d - this.target) > 2.3) return;
      const ds = o.s - this.s;
      if (ds <= 0) return;
      const g = ds - (o.len + this.len) / 2;
      if (g < lg) { lg = g; lead = { v: ov, gap: g, obj: o }; }
    };
    for (const c of traffic.cars) if (c.dir > 0) chk(c, c.v);
    chk(player, player.vs);
    // 車線変更（追い越し・左車線へ戻る）
    this.laneT -= dt;
    if (this.laneT <= 0) {
      this.laneT = 0.8;
      const inTravel = Math.abs(this.target - LANE.travel) < 0.5;
      const free = (lane, f, b) => {
        for (const c of traffic.cars) {
          if (c.dir < 0 || Math.abs(c.d - lane) > 2.2) continue;
          const ds = c.s - this.s;
          if (ds > -b - 8 && ds < f + 8) return false;
        }
        if (Math.abs(player.d - lane) < 2.4) { const ds = player.s - this.s; if (ds > -b - 10 && ds < f + 10) return false; }
        return true;
      };
      if (lead && lead.gap < 70 && lead.v < vt - 1.5) {
        const other = inTravel ? LANE.pass : LANE.travel;
        if (free(other, 45, 22)) this.target = other;
        else if (lead.obj === player && lead.gap < 25) {
          this.hornT -= 0.8;
          if (this.hornT <= 0) { this.hornT = 4; events.push({ type: 'rivalHorn' }); }
        }
      } else if (!inTravel && free(LANE.travel, 90, 20) && !(lead && lead.gap < 90)) this.target = LANE.travel;
    }
    const dd = this.target - this.d;
    this.ddot = lerp(this.ddot, clamp(dd * 1.0, -1.1, 1.1), Math.min(1, dt * 2.5));
    this.d += this.ddot * dt;

    const pull = classic ? 2.5 : 0.85;
    let acc = this.v < vt ? pull * (1 - (this.v / Math.max(1, vt)) ** 4) + 0.05 : -Math.min(3.5, (this.v - vt) * 1.5);
    if (lead) {
      const dv = this.v - lead.v;
      const sStar = 6 + Math.max(0, this.v * (classic ? 0.65 : 1.2) + (this.v * dv) / (2 * Math.sqrt(pull * 3)));
      acc = Math.min(acc, pull - pull * (sStar / Math.max(0.5, lead.gap)) ** 2);
    }
    acc = clamp(acc, -6, pull);
    // 登坂で失速
    const o = road.info(this.s, this.o);
    acc -= Math.max(0, o.grade) * 9.81 * 0.35;
    this.acc = acc;
    this.v = Math.max(0, this.v + acc * dt);
    this.s += this.v * dt;
    this.brake = acc < -0.8 ? 1 : 0;
    this.aLat = this.v * this.v * o.k;
    this.roll = lerp(this.roll, clamp(this.aLat * 0.012, -0.06, 0.06), Math.min(1, dt * 4));

    if (!this.finished && this.s >= road.length) { this.finished = true; this.finishTime = time; }

    // 抜いた・抜かれた
    this.cbT -= dt;
    const ahead = this.s > player.s + 3;
    const behind = this.s < player.s - 3;
    if ((ahead && !this.ahead && this._was === 'behind') || (behind && this.ahead === true)) {
      if (this.cbT <= 0) {
        this.cbT = 12;
        events.push({ type: 'cb', who: this.def.name, text: ahead ? this.def.lines.pass : this.def.lines.passed });
      }
    }
    if (ahead) { this.ahead = true; this._was = 'ahead'; }
    else if (behind) { this.ahead = false; this._was = 'behind'; }
  }

  render(dt, time) {
    const road = this.road, o = road.info(this.s, this.o);
    road.point(this.s, this.d, 0, _v);
    const g = this.model.group;
    g.position.copy(_v);
    const yawOff = Math.atan2(this.ddot, Math.max(2, this.v));
    g.rotation.set(Math.atan(o.grade), -(o.th + yawOff), -o.bank);
    this.model.body.rotation.z = this.roll;
    const steer = Math.atan(6.9 * o.k) + yawOff * 0.6;
    this.model.update(dt, { v: this.v, steer, brake: this.brake, lights: road.headlightsOn(o.zone), deco: true, time, blink: Math.abs(this.target - this.d) > 0.4 ? Math.sign(this.target - this.d) : 0 });
  }

  dispose() { this.model.dispose(); }
}
