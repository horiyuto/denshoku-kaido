import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, rand, pick, clamp, lerp, fbm2 } from './rng.js';
import { makeGuideSign, makeTextPlate } from './textures.js';
import { departurePeriod } from './data.js';

export const DS = 2;
export const RAIL = 8.6;
export const LANE = { travel: -5.25, pass: -1.75, oncPass: 1.75, oncTravel: 5.25 };
const CH = 100; // 1チャンク = 100サンプル = 200m

export const ZONE_DEF = {
  town: { limit: 50, R: [260, 900], straight: [60, 260], ang: [8, 40], grade: 0.012, label: '市街地' },
  rural: { limit: 60, R: [300, 1200], straight: [100, 450], ang: [10, 55], grade: 0.03, label: '郊外' },
  mountain: { limit: 50, R: [85, 240], straight: [15, 100], ang: [30, 120], grade: 0.06, label: '峠道' },
  tunnel: { limit: 50, R: [900, 2500], straight: [100, 400], ang: [3, 10], grade: 0.015, label: 'トンネル' },
  bridge: { limit: 60, R: [1200, 3000], straight: [200, 500], ang: [2, 8], grade: 0.008, label: '橋' },
  coast: { limit: 60, R: [200, 650], straight: [40, 260], ang: [15, 70], grade: 0.025, label: '海沿い' },
  bypass: { limit: 80, R: [700, 2200], straight: [200, 700], ang: [4, 25], grade: 0.02, label: 'バイパス' },
};

const OFFS = [0, 0.01, 1, 3, 7, 14, 26, 45, 75, 120, 190, 300];
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _sc = new THREE.Vector3();

function normGeo(g) {
  let out = g.index ? g.toNonIndexed() : g;
  if (!out.attributes.uv) {
    out.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
  }
  if (!out.attributes.normal) out.computeVertexNormals();
  for (const k of Object.keys(out.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) out.deleteAttribute(k);
  return out;
}

class Bag {
  constructor() { this.m = new Map(); }
  add(key, geo, matrix) {
    const g = matrix ? geo.clone().applyMatrix4(matrix) : geo;
    if (!this.m.has(key)) this.m.set(key, []);
    this.m.get(key).push(normGeo(g));
  }
  build(group, mats) {
    for (const [key, list] of this.m) {
      if (!list.length) continue;
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mats[key]);
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }
}

export class Road {
  constructor(stage, assets, scene) {
    this.stage = stage; this.a = assets; this.scene = scene;
    this.seed = stage.seed;
    this.wet = stage.weather === 'rain';
    this.period = departurePeriod(stage.start);
    const r = mulberry32(stage.seed);
    this.zones = [];
    let s = 0;
    for (const [type, len] of stage.zones) {
      this.zones.push({ type, s0: s, s1: s + len, def: ZONE_DEF[type], side: r() < 0.5 ? -1 : 1, level: 0 });
      s += len;
    }
    this.length = s;
    this.zones.push({ type: 'town', s0: s, s1: s + 1200, def: ZONE_DEF.town, side: 1, level: 0, extra: true });
    this.total = s + 1200;
    const n = (this.n = Math.ceil(this.total / DS) + 2);
    this.X = new Float32Array(n); this.Y = new Float32Array(n); this.Z = new Float32Array(n);
    this.TH = new Float32Array(n); this.K = new Float32Array(n); this.BANK = new Float32Array(n);
    this.ZI = new Uint8Array(n); this.KW = new Float32Array(n); this.KMAX = new Float32Array(n);
    this._generate(r);
    this.chunks = new Map();
    this.signTex = new Map();
    this.dynamicMats = [];
  }

  _generate(r) {
    const { n, zones } = this;
    let zi = 0;
    for (let i = 0; i < n; i++) {
      const ss = i * DS;
      while (zi < zones.length - 1 && ss >= zones[zi].s1) zi++;
      this.ZI[i] = zi;
    }
    // 曲率
    const K = this.K;
    let heading = 0, i = 0;
    const fill = (count, kfn) => {
      for (let c = 0; c < count && i < n; c++, i++) { K[i] = kfn(c / Math.max(1, count)); heading += K[i] * DS; }
    };
    fill(40, () => 0);
    for (const z of zones) {
      const def = z.def;
      const endI = Math.min(n, Math.ceil(z.s1 / DS));
      while (i < endI) {
        const sl = rand(r, def.straight[0], def.straight[1]);
        fill(Math.min(Math.round(sl / DS), endI - i), () => 0);
        if (i >= endI) break;
        const R = rand(r, def.R[0], def.R[1]);
        let ang = rand(r, def.ang[0], def.ang[1]) * Math.PI / 180;
        let sign = r() < 0.5 ? -1 : 1;
        let maxAng = 1.15 - sign * heading;
        if (maxAng < 0.15) { sign = -sign; maxAng = 1.15 - sign * heading; }
        ang = Math.min(ang, maxAng);
        const arc = R * ang;
        const tc = Math.min(0.4, 90 / arc);
        const k = sign / R;
        const cnt = Math.min(Math.round(arc / DS), endI - i);
        const total = Math.round(arc / DS);
        let c0 = 0;
        fill(cnt, () => {
          const t = c0++ / Math.max(1, total);
          return k * (t < tc ? t / tc : t > 1 - tc ? (1 - t) / tc : 1);
        });
      }
    }
    while (i < n) K[i++] = 0;
    smoothArr(K, 6); smoothArr(K, 6);

    // 勾配
    const G = new Float32Array(n);
    i = 0;
    for (const z of zones) {
      const endI = Math.min(n, Math.ceil(z.s1 / DS));
      while (i < endI) {
        const len = Math.round(rand(r, 150, 400) / DS);
        const g = rand(r, -1, 1) * z.def.grade * (z.extra || z === zones[0] ? 0.3 : 1);
        for (let c = 0; c < len && i < endI; c++) G[i++] = g;
      }
    }
    smoothArr(G, 30); smoothArr(G, 30);
    const { X, Y, Z, TH, BANK } = this;
    for (let j = 0; j < n - 1; j++) {
      Y[j + 1] = Y[j] + G[j] * DS;
      TH[j + 1] = TH[j] + K[j] * DS;
      const tm = TH[j] + K[j] * DS * 0.5;
      X[j + 1] = X[j] + Math.sin(tm) * DS;
      Z[j + 1] = Z[j] - Math.cos(tm) * DS;
    }
    for (let j = 0; j < n; j++) BANK[j] = clamp(K[j] * 30, -0.045, 0.045);
    // 地形の内側圧縮用
    const W = 30;
    for (let j = 0; j < n; j++) {
      let sum = 0, mx = 0, c = 0;
      for (let k = Math.max(0, j - W); k <= Math.min(n - 1, j + W); k += 3) { sum += K[k]; mx = Math.max(mx, Math.abs(K[k])); c++; }
      this.KW[j] = sum / c; this.KMAX[j] = mx;
    }
    // 海面・谷底の高さ
    for (const z of zones) {
      if (z.type === 'coast' || z.type === 'bridge') {
        let mn = Infinity;
        for (let j = Math.max(0, Math.floor((z.s0 - 60) / DS)); j < Math.min(n, Math.ceil((z.s1 + 60) / DS)); j++) mn = Math.min(mn, Y[j]);
        z.level = z.type === 'coast' ? mn - 6.5 : mn - 20;
      }
    }

    // 街灯
    this.lamps = [];
    for (const z of zones) {
      let spacing = 0, kind = 'sodium';
      if (z.type === 'town') spacing = 32;
      else if (z.type === 'bypass') { spacing = 42; kind = r() < 0.5 ? 'white' : 'sodium'; }
      else if (z.type === 'bridge') spacing = 40;
      if (z.type === 'tunnel') {
        let k = 0;
        for (let s = z.s0 + 4; s < z.s1 - 2; s += 8, k++) {
          for (const side of [-1, 1]) this.lamps.push({ s, side, kind: 'tunnel', dyn: k % 3 === 0 && side === (k % 6 === 0 ? -1 : 1), d: side * 7.9, h: 6.25 });
        }
        continue;
      }
      if (spacing) {
        let k = 0;
        for (let s = z.s0 + 12; s < z.s1 - 5; s += spacing / 2, k++) {
          const side = k % 2 ? 1 : -1;
          this.lamps.push({ s, side, kind, dyn: this.period !== 'day', d: side * 9.5, h: 9.6, pole: true });
        }
      } else if (z.type === 'rural' || z.type === 'coast') {
        for (let s = z.s0 + rand(r, 80, 300); s < z.s1 - 20; s += rand(r, 250, 480)) {
          const side = r() < 0.5 ? -1 : 1;
          this.lamps.push({ s, side, kind: 'sodium', dyn: this.period !== 'day', d: side * 9.5, h: 9.6, pole: true });
        }
      }
    }
    this.lamps.sort((a, b) => a.s - b.s);
    for (const l of this.lamps) {
      l.pos = new THREE.Vector3();
      const headD = l.kind === 'tunnel' ? l.d : l.d - Math.sign(l.d) * 2.6;
      this.point(l.s, headD, l.h, l.pos);
      l.headD = headD;
    }

    // 標識・イベント
    this.signs = [];
    const st = this.stage;
    let lastLimit = 0;
    for (const z of zones) {
      if (z.extra) continue;
      if (z.def.limit !== lastLimit) { this.signs.push({ type: 'speed', s: z.s0 + 25, limit: z.def.limit }); lastLimit = z.def.limit; }
      if (z.type === 'tunnel') {
        const nm = pick(r, ['新', '', '第二', '大']) + pick(r, ['峠', '山王', '大平', '朝日', '白石', '鳴沢', '桜坂', '大川']) + 'トンネル';
        z.name = nm;
        this.signs.push({ type: 'portal', s: z.s0, name: nm });
        this.signs.push({ type: 'portal', s: z.s1, name: nm, exit: true });
      }
      if (z.type === 'town' && z !== zones[zones.length - 1]) {
        for (let s = z.s0 + 150; s < z.s1 - 60; s += rand(r, 200, 320)) this.signs.push({ type: 'signal', s });
      }
    }
    // 案内標識
    const towns = st.towns;
    for (let s = 300; s < this.length - 200; s += 1500) {
      const frac = s / this.length;
      const kmEnd = Math.max(1, Math.round(st.realKm * (1 - frac)));
      const ti = Math.min(towns.length - 1, Math.floor(frac * (towns.length - 1)) + 1);
      const nextKm = Math.max(1, Math.round(st.realKm * ((ti / (towns.length - 1)) - frac)));
      const lines = ti === towns.length - 1 ? [[towns[ti], kmEnd]] : [[towns[ti], nextKm], [st.to, kmEnd]];
      this.signs.push({ type: 'guide', s, lines });
    }
    // 矢羽根（急カーブ外側）
    for (let s = 60; s < this.total - 40; s += 14) {
      const k = this.K[Math.floor(s / DS)];
      if (Math.abs(k) > 1 / 230 && this.zoneAt(s).type !== 'tunnel') this.signs.push({ type: 'chevron', s, side: k > 0 ? -1 : 1 });
    }
    // オービス
    this.orbis = [];
    const cand = zones.filter((z) => (z.type === 'bypass' || z.type === 'rural' || z.type === 'coast') && z.s1 - z.s0 > 900 && !z.extra);
    if (cand.length && !this.stage.classic) {
      const z = cand[Math.floor(r() * cand.length)];
      const s = z.s0 + (z.s1 - z.s0) * rand(r, 0.55, 0.8);
      this.orbis.push({ s, limit: z.def.limit, done: false });
      this.signs.push({ type: 'orbis', s });
      for (const back of [600, 250]) if (s - back > z.s0 - 200) this.signs.push({ type: 'orbisWarn', s: s - back });
    }
    this.signs.push({ type: 'gate', s: this.length });
    this.signs.sort((a, b) => a.s - b.s);
  }

  zoneAt(s) {
    const i = clamp(Math.floor(s / DS), 0, this.n - 1);
    return this.zones[this.ZI[i]];
  }
  limitAt(s) { return this.zoneAt(s).def.limit; }
  headlightsOn(zone) { return this.period !== 'day' || this.wet || zone.type === 'tunnel'; }

  info(s, out = {}) {
    let f = s / DS;
    if (f < 0) f = 0;
    if (f > this.n - 1.001) f = this.n - 1.001;
    const i = f | 0, t = f - i;
    out.x = lerp(this.X[i], this.X[i + 1], t);
    out.y = lerp(this.Y[i], this.Y[i + 1], t);
    out.z = lerp(this.Z[i], this.Z[i + 1], t);
    out.th = lerp(this.TH[i], this.TH[i + 1], t);
    out.k = lerp(this.K[i], this.K[i + 1], t);
    out.bank = lerp(this.BANK[i], this.BANK[i + 1], t);
    out.grade = (this.Y[i + 1] - this.Y[i]) / DS;
    out.zone = this.zones[this.ZI[i]];
    return out;
  }

  point(s, d, h, v3) {
    const o = this.info(s, this._tmp || (this._tmp = {}));
    const c = Math.cos(o.th), sn = Math.sin(o.th);
    return v3.set(o.x + c * d, o.y - d * Math.tan(o.bank) + h, o.z + sn * d);
  }

  // 路面に沿った姿勢（ピッチ・バンク込み）
  basis(s, m4, extraYaw = 0) {
    const o = this.info(s, this._tmp2 || (this._tmp2 = {}));
    const th = o.th + extraYaw;
    const f = new THREE.Vector3(Math.sin(th), o.grade, -Math.cos(th)).normalize();
    const rr = new THREE.Vector3(Math.cos(th), -Math.tan(o.bank), Math.sin(th)).normalize();
    const up = new THREE.Vector3().crossVectors(rr, f).normalize();
    rr.crossVectors(f, up).normalize();
    return m4.makeBasis(rr, up, f.negate());
  }

  // ---- 地形 ----
  _prof(z, side, off, s, y) {
    const n = fbm2(s / 70, off / 45 + (side > 0 ? 100 : 0), this.seed, 3);
    const nf = fbm2(s / 260, off / 160 + side * 50, this.seed + 5, 3);
    let h, col;
    switch (z.type) {
      case 'town':
        if (off < 4) { h = y + 0.15; col = [0.3, 0.3, 0.29]; }
        else if (off < 100) { h = y + 0.1 + n * 0.3; col = [0.12, 0.12, 0.11]; }
        else { h = y + (off - 100) * 0.12 + nf * 25; col = [0.05, 0.07, 0.05]; }
        break;
      case 'rural':
        if (off < 2.5) { h = y - off * 0.3; col = [0.09, 0.12, 0.06]; }
        else if (off < 110) { h = y - 0.8 + n * 0.3; col = [0.1 + n * 0.03, 0.11, 0.07]; }
        else { h = y - 0.8 + (off - 110) * 0.22 + nf * 30; col = [0.045, 0.07, 0.045]; }
        break;
      case 'mountain':
        if (side === z.side) {
          if (off < 1.2) { h = y + 0.2; col = [0.3, 0.3, 0.28]; }
          else {
            h = y + Math.min(70, (off - 1.2) * 1.15) + n * 8 * Math.min(1, off / 8) + nf * 15 * Math.min(1, off / 60);
            col = off < 30 ? [0.26, 0.26, 0.23] : [0.045, 0.07, 0.042];
          }
        } else if (off < 1.5) { h = y - 0.1; col = [0.1, 0.12, 0.07]; }
        else {
          h = y - Math.min(40, (off - 1.5) * 0.8) + n * 5 * Math.min(1, off / 12) + Math.max(0, off - 120) * 0.45 + nf * 12;
          col = [0.045, 0.07, 0.042];
        }
        break;
      case 'tunnel':
        h = y + 9.5 + off * 0.85 + n * 5 * Math.min(1, off / 5) + nf * 12;
        col = off < 6 ? [0.26, 0.26, 0.23] : [0.045, 0.07, 0.042];
        break;
      case 'bridge':
        if (off < 0.5) h = z.level + 2;
        else h = z.level + 1 + n * 2 + Math.max(0, off - 50) * 0.55 + nf * 10;
        col = off < 50 ? [0.12, 0.12, 0.09] : [0.045, 0.07, 0.042];
        break;
      case 'coast':
        if (side === z.side) {
          if (off < 2.5) { h = y - off * 0.5; col = [0.2, 0.2, 0.18]; }
          else { h = Math.max(z.level - 4, y - 1.25 - (off - 2.5) * 0.55) + n * 0.6; col = h < z.level + 1.5 ? [0.32, 0.29, 0.23] : [0.22, 0.21, 0.19]; }
        } else if (off < 1) { h = y + 0.2; col = [0.26, 0.26, 0.23]; }
        else { h = y + Math.min(45, (off - 1) * 0.7) + n * 5 + nf * 12; col = off < 12 ? [0.25, 0.25, 0.22] : [0.045, 0.07, 0.042]; }
        break;
      default: // bypass
        if (off < 3) { h = y; col = [0.09, 0.12, 0.06]; }
        else { h = y - Math.min(3, (off - 3) * 0.4) + n * 1.2 * Math.min(1, (off - 3) / 15) + Math.max(0, off - 160) * 0.2 + nf * 10 * Math.min(1, Math.max(0, off - 120) / 80); col = [0.07, 0.1, 0.055]; }
    }
    return [h, col];
  }

  terrain(i, side, off) {
    const s = i * DS, zi = this.ZI[i], z = this.zones[zi], y = this.Y[i];
    let [h, col] = this._prof(z, side, off, s, y);
    const B = 50;
    let other = null, w = 0;
    if (s - z.s0 < B && zi > 0) { other = this.zones[zi - 1]; w = 0.5 - 0.5 * (s - z.s0) / B; }
    else if (z.s1 - s < B && zi < this.zones.length - 1) { other = this.zones[zi + 1]; w = 0.5 - 0.5 * (z.s1 - s) / B; }
    if (other && w > 0.001) {
      const [h2, c2] = this._prof(other, side, off, s, y);
      h = lerp(h, h2, w);
      col = [lerp(col[0], c2[0], w), lerp(col[1], c2[1], w), lerp(col[2], c2[2], w)];
    }
    return [h, col];
  }

  offEff(i, side, off) {
    let maxOff = 400;
    const kw = this.KW[i], km = this.KMAX[i];
    if (km > 1e-4 && kw * side > 0) maxOff = Math.max(24, 0.8 / km - RAIL);
    if (off <= 20) return Math.min(off, maxOff * 0.8);
    return 20 + (off - 20) * Math.min(1, Math.max(0, maxOff - 20) / 280);
  }

  baseD(i) {
    const t = this.zones[this.ZI[i]].type;
    return t === 'tunnel' ? 9.4 : t === 'bridge' ? 9.0 : RAIL;
  }

  _terrainRow(i, side) {
    const base = this.baseD(i);
    const t = this.zones[this.ZI[i]].type;
    const tb = Math.tan(this.BANK[i]);
    const pts = [];
    const list = side < 0 ? [...OFFS].reverse() : OFFS;
    for (const off of list) {
      const oe = this.offEff(i, side, off);
      const d = side * (base + oe);
      let y, col;
      if (off === 0) {
        if (t === 'bridge') { [y] = this.terrain(i, side, 0.6); col = [0.3, 0.3, 0.28]; }
        else { y = this.Y[i] - d * tb - (t === 'tunnel' ? 0 : 0.05); col = [0.3, 0.3, 0.28]; }
      } else[y, col] = this.terrain(i, side, off);
      pts.push({ d, y, u: d / 20, c: col });
    }
    return pts;
  }

  _ribbon(i0, i1, fn, vScale = 10, withColor = false, swapUV = false) {
    const pos = [], uv = [], colr = [], idx = [];
    let cols = 0;
    for (let i = i0; i <= i1; i++) {
      const pts = fn(i);
      cols = pts.length;
      const c = Math.cos(this.TH[i]), sn = Math.sin(this.TH[i]);
      const v = (i * DS) / vScale;
      for (const p of pts) {
        pos.push(this.X[i] + c * p.d, p.y, this.Z[i] + sn * p.d);
        if (swapUV) uv.push(v, p.u); else uv.push(p.u, v);
        if (withColor) colr.push(p.c[0], p.c[1], p.c[2]);
      }
    }
    const rows = i1 - i0 + 1;
    for (let j = 0; j < rows - 1; j++) {
      for (let k = 0; k < cols - 1; k++) {
        const A = j * cols + k, B = A + 1, C = A + cols, D = C + 1;
        idx.push(A, B, C, B, D, C);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (withColor) g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  surfY(i, d) { return this.Y[i] - d * Math.tan(this.BANK[i]); }

  _mat(s, d, h, yawExtra = 0, sx = 1, sy = 1, sz = 1, pitch = 0, roll = 0) {
    const o = this.info(s, this._tmp3 || (this._tmp3 = {}));
    const c = Math.cos(o.th), sn = Math.sin(o.th);
    _v.set(o.x + c * d, o.y - d * Math.tan(o.bank) + h, o.z + sn * d);
    _e.set(pitch, -o.th + yawExtra, roll, 'YXZ');
    _q.setFromEuler(_e);
    _sc.set(sx, sy, sz);
    return new THREE.Matrix4().compose(_v, _q, _sc);
  }

  // ---- チャンク管理 ----
  update(s, maxBuild = 1) {
    const c0 = Math.max(0, Math.floor((s - 260) / (CH * DS)));
    const c1 = Math.min(Math.floor((this.n - 2) / CH), Math.floor((s + 1500) / (CH * DS)));
    let built = 0;
    // 手前から順に作る
    for (let c = Math.max(c0, Math.floor(s / (CH * DS))); c <= c1 && built < maxBuild; c++) {
      if (!this.chunks.has(c)) { this.chunks.set(c, this._buildChunk(c)); built++; }
    }
    for (let c = c0; c <= c1 && built < maxBuild; c++) {
      if (!this.chunks.has(c)) { this.chunks.set(c, this._buildChunk(c)); built++; }
    }
    for (const [c, grp] of this.chunks) {
      if (c < c0 - 1 || c > c1 + 1) { this._disposeChunk(grp); this.chunks.delete(c); }
    }
  }

  _disposeChunk(grp) {
    this.scene.remove(grp);
    grp.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.userData.ownMat) o.material.dispose();
    });
  }

  dispose() {
    for (const [, grp] of this.chunks) this._disposeChunk(grp);
    this.chunks.clear();
    for (const [, t] of this.signTex) t.dispose();
    this.signTex.clear();
  }

  _signMat(key, makeTex, emissive = 0.1) {
    let t = this.signTex.get(key);
    if (!t) { t = makeTex(); this.signTex.set(key, t); }
    const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: emissive, side: THREE.FrontSide });
    return m;
  }

  _buildChunk(c) {
    const A = this.a, M = A.mat, G = A.geo;
    const group = new THREE.Group();
    const bag = new Bag();
    const i0 = c * CH, i1 = Math.min(this.n - 1, i0 + CH);
    const r = mulberry32(this.seed * 977 + c * 131 + 7);
    const s0 = i0 * DS, s1 = i1 * DS;

    // 路面
    bag.add('road', this._ribbon(i0, i1, (i) => [
      { d: -RAIL, y: this.surfY(i, -RAIL), u: (-RAIL + 8) / 16 },
      { d: RAIL, y: this.surfY(i, RAIL), u: (RAIL + 8) / 16 },
    ], 10));
    // 地形
    for (const side of [-1, 1]) bag.add('ground', this._ribbon(i0, i1, (i) => this._terrainRow(i, side), 20, true));

    // 区間ごとの構造物
    const runs = [];
    let a0 = i0;
    for (let i = i0 + 1; i <= i1; i++) {
      if (this.ZI[i] !== this.ZI[a0] || i === i1) { runs.push([a0, i, this.zones[this.ZI[a0]]]); a0 = i; }
    }
    if (!runs.length) runs.push([i0, i1, this.zones[this.ZI[i0]]]);

    const trees = [];
    for (const [ra, rb, z] of runs) {
      const t = z.type;
      if (t === 'rural' || t === 'mountain' || t === 'coast') {
        for (const side of [-1, 1]) {
          bag.add('rail', this._ribbon(ra, rb, (i) => [{ d: side * 8.45, y: this.surfY(i, side * 8.45) + 0.52, u: 0 }, { d: side * 8.45, y: this.surfY(i, side * 8.45) + 0.86, u: 1 }], 4));
          for (let i = ra; i < rb; i += 2) {
            bag.add('railPost', G.box, this._mat(i * DS, side * 8.52, 0.4, 0, 0.1, 0.8, 0.1));
            if (i % 10 === 0) bag.add('delineator', G.cyl, this._mat(i * DS, side * 8.52, 0.92, 0, 0.09, 0.1, 0.09));
          }
        }
      } else if (t === 'town') {
        for (const side of [-1, 1]) {
          for (const hh of [0.42, 0.8]) {
            bag.add('rail', this._ribbon(ra, rb, (i) => [{ d: side * 8.75, y: this.surfY(i, side * 8.75) + hh, u: 0 }, { d: side * 8.75, y: this.surfY(i, side * 8.75) + hh + 0.06, u: 1 }], 4));
          }
          for (let i = ra; i < rb; i += 1) if (i % 4 !== 3) bag.add('railPost', G.cyl, this._mat(i * DS, side * 8.75, 0.45, 0, 0.06, 0.9, 0.06));
        }
      } else if (t === 'bypass') {
        for (const side of [-1, 1]) {
          bag.add('concrete', this._ribbon(ra, rb, (i) => [
            { d: side * 8.45, y: this.surfY(i, side * 8.45), u: 0 }, { d: side * 8.45, y: this.surfY(i, side * 8.45) + 0.85, u: 0.2 },
            { d: side * 8.85, y: this.surfY(i, side * 8.45) + 0.85, u: 0.3 }, { d: side * 8.85, y: this.surfY(i, side * 8.45) - 0.05, u: 0.5 },
          ].sort((p, q) => side * (p.d - q.d)), 6));
          bag.add('soundWall', this._ribbon(ra, rb, (i) => [{ d: side * 10.4, y: this.Y[i] - 0.4, u: 0 }, { d: side * 10.4, y: this.Y[i] + 3.8, u: 1 }], 4, false, true));
          for (let i = ra; i < rb; i += 2) bag.add('darkMetal', G.box, this._mat(i * DS, side * 10.45, 1.7, 0, 0.15, 4.2, 0.15));
        }
      } else if (t === 'bridge') {
        for (const side of [-1, 1]) {
          bag.add('concrete', this._ribbon(ra, rb, (i) => {
            const y0 = this.surfY(i, side * 8.5);
            return [
              { d: side * 8.5, y: y0, u: 0 }, { d: side * 8.5, y: y0 + 1.0, u: 0.1 },
              { d: side * 9.0, y: y0 + 1.0, u: 0.2 }, { d: side * 9.0, y: y0 - 1.9, u: 0.5 },
            ];
          }, 6));
        }
        bag.add('concreteDark', this._ribbon(ra, rb, (i) => [{ d: -9.0, y: this.Y[i] - 1.9, u: 0 }, { d: 9.0, y: this.Y[i] - 1.9, u: 1 }], 6));
        for (let i = ra; i < rb; i++) {
          if (i % 22 !== 0) continue;
          const top = this.Y[i] - 1.9, bot = z.level - 2;
          const hh = top - bot;
          if (hh < 2) continue;
          for (const dd of [-5, 5]) bag.add('concrete', G.box, this._mat(i * DS, dd, -1.9 - hh / 2, 0, 3.2, hh, 2.2));
          bag.add('concrete', G.box, this._mat(i * DS, 0, -2.6, 0, 16, 1.4, 2.4));
        }
      } else if (t === 'tunnel') {
        this._buildTunnel(bag, group, ra, rb, z);
      }

      // 樹木
      const dens = { mountain: 1.6, rural: 0.35, coast: 0.6, tunnel: 0.9, bypass: 0.25, bridge: 0.4, town: 0.05 }[t] || 0;
      const count = Math.floor((rb - ra) * dens);
      for (let k = 0; k < count; k++) {
        const i = ra + Math.floor(r() * (rb - ra));
        const side = r() < 0.5 ? -1 : 1;
        if (t === 'coast' && side === z.side) continue;
        let off = t === 'rural' ? rand(r, 15, 260) : t === 'bypass' ? rand(r, 8, 200) : t === 'tunnel' ? rand(r, 2, 200) : rand(r, 4, 240);
        if (t === 'rural' && off < 110 && r() < 0.8) continue;
        if (t === 'mountain' && side === z.side && off < 10 && r() < 0.7) off += 10;
        const [h] = this.terrain(i, side, off);
        const d = side * (this.baseD(i) + this.offEff(i, side, off));
        trees.push([i * DS + rand(r, -1, 1), d, h - this.Y[i], rand(r, 7, 17), rand(r, 0.8, 1.2)]);
      }

      if (t === 'town') this._buildTown(bag, group, ra, rb, z, r);
      if (t === 'rural') this._buildRural(bag, ra, rb, z, r);
      if (t === 'coast' || t === 'bridge') this._buildWater(bag, ra, rb, z);
      if (t === 'tunnel') {
        bag.add('ground', this._ribbon(ra, rb, (i) => {
          const [h] = this.terrain(i, -1, 0.01);
          const [h2] = this.terrain(i, 1, 0.01);
          return [{ d: -9.4, y: h, u: 0, c: [0.045, 0.07, 0.042] }, { d: 0, y: (h + h2) / 2 + 1, u: 0.5, c: [0.045, 0.07, 0.042] }, { d: 9.4, y: h2, u: 1, c: [0.045, 0.07, 0.042] }];
        }, 20, true));
      }
    }

    // 電柱と電線
    const wirePts = [];
    const poleSp = 36;
    for (let k = Math.ceil(s0 / poleSp); k * poleSp < s1; k++) {
      const s = k * poleSp;
      const zt = this.zoneAt(s).type;
      if (zt !== 'town' && zt !== 'rural' && zt !== 'coast') continue;
      const pd = zt === 'town' ? -(RAIL + 1.3) : -(RAIL + 2.4);
      bag.add('pole', G.cyl, this._mat(s, pd, 5.5, 0, 0.36, 11, 0.36));
      bag.add('darkMetal', G.box, this._mat(s, pd, 10.3, 0, 2.2, 0.12, 0.14));
      if (k % 3 === 0) bag.add('pole', G.cyl, this._mat(s, pd - 0.45, 8.2, 0, 0.7, 1.1, 0.7));
      const s2 = s + poleSp;
      const zt2 = this.zoneAt(s2).type;
      if (s2 < this.total - 10 && (zt2 === 'town' || zt2 === 'rural' || zt2 === 'coast')) {
        const pd2 = zt2 === 'town' ? -(RAIL + 1.3) : -(RAIL + 2.4);
        for (const wo of [-0.9, 0, 0.9]) {
          const N = 6;
          let prev = null;
          for (let q = 0; q <= N; q++) {
            const tq = q / N;
            const sag = Math.sin(tq * Math.PI) * 0.7;
            const p = this.point(lerp(s, s2, tq), lerp(pd, pd2, tq) + wo, 10.3 - sag, new THREE.Vector3());
            if (prev) wirePts.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
            prev = p;
          }
        }
      }
    }
    if (wirePts.length) {
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
      const wl = new THREE.LineSegments(wg, M.wire);
      wl.matrixAutoUpdate = false;
      group.add(wl);
    }

    // 街灯
    const pools = [];
    for (const l of this.lampsIn(s0, s1)) {
      if (l.kind === 'tunnel') continue;
      const side = l.side;
      bag.add('pole', G.cyl, this._mat(l.s, l.d, l.h / 2, 0, 0.22, l.h, 0.22));
      bag.add('pole', G.box, this._mat(l.s, (l.d + l.headD) / 2 + side * 0.2, l.h + 0.1, 0, 2.9, 0.12, 0.14));
      const lamp = !l.dyn ? 'pole' : l.kind === 'white' ? 'whiteLamp' : 'sodium';
      bag.add(lamp, G.box, this._mat(l.s, l.headD, l.h - 0.05, 0, 0.75, 0.16, 0.34));
      if (l.dyn) pools.push([l.s, l.headD, l.kind]);
    }
    if (pools.length) {
      for (const kind of ['sodium', 'white']) {
        const list = pools.filter((p) => (kind === 'white') === (p[2] === 'white'));
        if (!list.length) continue;
        const im = new THREE.InstancedMesh(G.poolPlane, kind === 'white' ? M.poolWhite : M.pool, list.length);
        list.forEach(([s, d], k) => {
          const m = this._mat(s, d * 0.7, 0.04, 0, 20, 1, 20);
          im.setMatrixAt(k, m);
        });
        im.frustumCulled = false;
        im.renderOrder = 1;
        group.add(im);
      }
    }

    // 樹木（インスタンス）
    if (trees.length) {
      const crown = new THREE.InstancedMesh(G.cone, M.treeCrown, trees.length);
      const trunk = new THREE.InstancedMesh(G.cyl, M.treeTrunk, trees.length);
      trees.forEach(([s, d, h, ht, w], k) => {
        crown.setMatrixAt(k, this._mat(s, d, h + ht * 0.25 + ht * 0.375, 0, ht * 0.28 * w, ht * 0.75, ht * 0.28 * w));
        trunk.setMatrixAt(k, this._mat(s, d, h + ht * 0.15, 0, 0.35, ht * 0.3, 0.35));
      });
      crown.computeBoundingSphere(); trunk.computeBoundingSphere();
      group.add(crown, trunk);
    }

    if (this.stage.classic) {
      for (let s = s0; s < s1; s += 6) {
        const len = Math.min(6, s1 - s);
        bag.add('concrete', G.box, this._mat(s + len / 2, 0, 0.38, 0, 0.42, 0.76, len + 0.08));
      }
    }
    // 標識
    for (const sg of this.signs) {
      if (sg.s < s0 || sg.s >= s1) continue;
      this._buildSign(bag, group, sg, r);
    }

    bag.build(group, {
      road: M.road, ground: M.ground, rail: M.rail, railPost: M.railPost, delineator: M.delineator,
      concrete: M.concrete, concreteDark: M.concreteDark, soundWall: M.soundWall, darkMetal: M.darkMetal,
      pole: M.pole, sodium: M.sodium, whiteLamp: M.whiteLamp, building: M.building, houseWall: M.houseWall,
      roofTile: M.roofTile, houseWindow: M.houseWindow, shopSign: M.shopSign, vending: M.vending, shopFront: M.shopFront,
      vendingBody: M.vendingBody, tunnelWall: M.tunnelWall, tunnelCeil: M.tunnelCeil, water: M.water,
      signBack: M.signBack, chevron: M.chevron, signalOff: M.signalOff, signalYellow: M.signalYellow,
      orbisFlash: M.orbisFlash, greenSign: M.greenSign, portal: M.concrete,
    });
    group.traverse((o) => { if (o.isMesh && !o.isInstancedMesh) o.updateMatrix(); });
    this.scene.add(group);
    return group;
  }

  lampsIn(s0, s1) {
    const L = this.lamps;
    let lo = 0, hi = L.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (L[m].s < s0) lo = m + 1; else hi = m; }
    const out = [];
    for (let k = lo; k < L.length && L[k].s < s1; k++) out.push(L[k]);
    return out;
  }

  _buildTunnel(bag, group, ra, rb, z) {
    const G = this.a.geo;
    const arch = [[-9.2, 4.2], [-8.2, 6.0], [-6, 7.3], [-3, 7.9], [0, 8.1], [3, 7.9], [6, 7.3], [8.2, 6.0], [9.2, 4.2]];
    for (const side of [-1, 1]) {
      bag.add('tunnelWall', this._ribbon(ra, rb, (i) => {
        const y = this.Y[i];
        const pts = [[8.6, this.surfY(i, side * 8.6) - y], [8.6, 0.25], [9.2, 0.25], [9.2, 4.2]];
        return pts.map(([d, h], k) => ({ d: side * d, y: y + h, u: k === 3 ? 1.05 : h / 4 }));
      }, 4));
    }
    bag.add('tunnelCeil', this._ribbon(ra, rb, (i) => arch.map(([d, h]) => ({ d, y: this.Y[i] + h, u: d / 6 })), 6));
    for (let i = ra; i < rb; i++) {
      const s = i * DS;
      if (Math.round(s) % 8 === 4 || (i % 4 === 2)) {
        // 照明は lamps 配列と同じ8m間隔
      }
      if (i % 4 === 2) {
        for (const side of [-1, 1]) bag.add('sodium', G.box, this._mat(s, side * 7.9, 6.25, 0, 0.34, 0.12, 1.3, 0, side * 0.5));
      }
      if (i % 60 === 30) for (const dd of [-3.2, 3.2]) bag.add('darkMetal', G.cyl, this._mat(s, dd, 7.0, 0, 1.2, 4.2, 1.2, Math.PI / 2));
      if (i % 50 === 10) for (const side of [-1, 1]) bag.add('greenSign', G.box, this._mat(s, side * 9.15, 2.4, 0, 0.1, 0.45, 0.8));
    }
  }

  _buildTown(bag, group, ra, rb, z, r) {
    const G = this.a.geo;
    const atlas = this.a.tex.shops;
    for (const side of [-1, 1]) {
      let s = ra * DS + rand(r, 0, 8);
      while (s < rb * DS - 6) {
        const wAlong = rand(r, 8, 20), depth = rand(r, 8, 16), ht = rand(r, 6, 26) * (r() < 0.2 ? 1.6 : 1);
        const off = rand(r, 4.5, 9);
        const i = Math.floor(s / DS);
        const d = side * (RAIL + this.offEff(i, side, off) + depth / 2);
        const sc = s + wAlong / 2;
        const box = G.box.clone();
        const uv = box.attributes.uv;
        const ou = r(), ov = r();
        for (let q = 0; q < uv.count; q++) uv.setXY(q, uv.getX(q) * Math.max(wAlong, depth) / 24 + ou, uv.getY(q) * ht / 56 + ov);
        bag.add('building', box, this._mat(sc, d, ht / 2 - 0.5, 0, depth, ht, wAlong));
        box.dispose();
        // 1階の店先の灯り
        if (r() < 0.55) bag.add(r() < 0.5 ? 'houseWindow' : 'shopFront', G.box, this._mat(sc, d - side * (depth / 2 + 0.02), 1.6, 0, 0.05, 2.4, wAlong * 0.8));
        // 縦看板
        if (r() < 0.6) {
          const k = Math.floor(r() * atlas.count);
          const cu = (k % atlas.cols) / atlas.cols, cv = 1 - (Math.floor(k / atlas.cols) + 1) / atlas.rows;
          const pl = G.plane.clone();
          const puv = pl.attributes.uv;
          for (let q = 0; q < puv.count; q++) puv.setXY(q, cu + puv.getX(q) / atlas.cols, cv + puv.getY(q) / atlas.rows);
          const sd = d - side * (depth / 2 + 0.7);
          const sh = rand(r, 3.5, Math.min(ht - 2, 9));
          bag.add('shopSign', pl, this._mat(sc - wAlong / 2 + 1, sd, sh, 0, 1.2, 3.6, 1));
          bag.add('shopSign', pl, this._mat(sc - wAlong / 2 + 1, sd, sh, Math.PI, 1.2, 3.6, 1));
          pl.dispose();
        }
        s += wAlong + rand(r, 1, 6);
      }
    }
  }

  _buildRural(bag, ra, rb, z, r) {
    const G = this.a.geo;
    const n = Math.floor((rb - ra) / 35 + r() * 2);
    for (let k = 0; k < n; k++) {
      const i = ra + Math.floor(r() * (rb - ra));
      const side = r() < 0.5 ? -1 : 1;
      const off = rand(r, 6, 60);
      const [h] = this.terrain(i, side, off);
      const d = side * (RAIL + this.offEff(i, side, off) + 4);
      const hh = h - this.Y[i];
      const w = rand(r, 7, 11), dep = rand(r, 6, 9), ht = rand(r, 3, 6.5);
      const yaw = rand(r, -0.3, 0.3);
      bag.add('houseWall', G.box, this._mat(i * DS, d, hh + ht / 2, yaw, dep, ht, w));
      bag.add('roofTile', G.cone, this._mat(i * DS, d, hh + ht + 1.1, yaw + Math.PI / 4, dep * 0.82 * 1.41, 2.2, w * 0.82 * 1.41));
      if (r() < 0.6) bag.add('houseWindow', G.box, this._mat(i * DS, d - side * (dep / 2 + 0.02), hh + ht * 0.55, yaw, 0.05, 1.0, 1.6));
      // 自動販売機
      if (r() < 0.45) {
        const vd = side * (RAIL + 1.6);
        const [vh] = this.terrain(i, side, 1.0);
        const yy = Math.max(vh, this.surfY(i, vd)) - this.Y[i];
        for (let q = 0; q < (r() < 0.5 ? 1 : 2); q++) {
          const ss = i * DS + q * 1.05;
          bag.add('vendingBody', G.box, this._mat(ss, vd + side * 0.1, yy + 0.92, 0, 0.75, 1.84, 1.0));
          bag.add('vending', G.box, this._mat(ss, vd - side * 0.28, yy + 1.0, 0, 0.02, 1.5, 0.85));
        }
      }
    }
  }

  _buildWater(bag, ra, rb, z) {
    const lvl = z.level + (z.type === 'bridge' ? 2.5 : 0);
    if (z.type === 'coast') {
      const side = z.side;
      bag.add('water', this._ribbon(ra, rb, (i) => {
        const pts = [5, 40, 120, 260, 420].map((off) => ({ d: side * (RAIL + this.offEff(i, side, off)), y: lvl, u: 0 }));
        if (side < 0) pts.reverse();
        return pts.map((p) => ({ ...p, u: p.d / 40 }));
      }, 40));
    } else {
      bag.add('water', this._ribbon(ra, rb, (i) => [-260, -60, 0, 60, 260].map((dd) => {
        const side = Math.sign(dd) || 1;
        const d = side * (this.offEff(i, side, Math.abs(dd)));
        return { d, y: lvl, u: d / 40 };
      }), 40));
    }
  }

  _buildSign(bag, group, sg, r) {
    const G = this.a.geo;
    const addOwn = (mat, geo, m) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(m);
      mesh.userData.ownMat = true;
      group.add(mesh);
      return mesh;
    };
    const s = sg.s;
    if (sg.type === 'speed') {
      const d = -9.4;
      bag.add('pole', G.cyl, this._mat(s, d, 1.3, 0, 0.08, 2.6, 0.08));
      const mat = this._signMat('speed' + sg.limit, () => this.a.tex.speed[sg.limit], 0.12);
      mat.transparent = true; mat.alphaTest = 0.5;
      addOwn(mat, new THREE.PlaneGeometry(0.9, 0.9), this._mat(s - 0.05, d, 2.55));
      bag.add('signBack', G.cyl, this._mat(s + 0.03, d, 2.55, 0, 0.88, 0.04, 0.88, Math.PI / 2));
    } else if (sg.type === 'guide') {
      const d = -11.6;
      for (const pd of [-9.8, -13.4]) bag.add('pole', G.cyl, this._mat(s, pd, 2.9, 0, 0.22, 5.8, 0.22));
      const key = 'guide' + s;
      const mat = this._signMat(key, () => makeGuideSign(sg.lines), 0.1);
      addOwn(mat, new THREE.PlaneGeometry(4.6, 2.3), this._mat(s - 0.12, d, 4.6));
      bag.add('signBack', G.box, this._mat(s, d, 4.6, 0, 4.7, 2.4, 0.15));
    } else if (sg.type === 'chevron') {
      const d = sg.side * 9.25;
      bag.add('pole', G.cyl, this._mat(s, d, 0.7, 0, 0.07, 1.4, 0.07));
      const m = this._mat(s - 0.05, d, 1.55, 0, sg.side < 0 ? 0.55 : -0.55, 1.1, 1);
      bag.add('chevron', G.plane, m);
    } else if (sg.type === 'orbisWarn') {
      bag.add('pole', G.cyl, this._mat(s, -9.6, 1.6, 0, 0.1, 3.2, 0.1));
      const mat = this._signMat('orbisWarn', () => this.a.tex.orbisWarn, 0.12);
      addOwn(mat, new THREE.PlaneGeometry(3.2, 0.67), this._mat(s - 0.08, -9.6, 3.2));
      bag.add('signBack', G.box, this._mat(s, -9.6, 3.2, 0, 3.25, 0.7, 0.08));
    } else if (sg.type === 'orbis') {
      bag.add('pole', G.cyl, this._mat(s, -10.0, 3.4, 0, 0.35, 6.8, 0.35));
      bag.add('pole', G.box, this._mat(s, -7.6, 6.6, 0, 5.0, 0.3, 0.3));
      bag.add('signBack', G.box, this._mat(s, -5.4, 6.1, 0, 0.7, 0.6, 1.0));
      bag.add('orbisFlash', G.box, this._mat(s - 0.52, -5.4, 6.1, 0, 0.5, 0.35, 0.04));
      bag.add('signBack', G.box, this._mat(s, -6.6, 6.1, 0, 0.6, 0.5, 0.8));
    } else if (sg.type === 'signal') {
      bag.add('pole', G.cyl, this._mat(s, -9.9, 2.9, 0, 0.3, 5.8, 0.3));
      bag.add('pole', G.box, this._mat(s, -7.2, 5.7, 0, 5.4, 0.16, 0.16));
      for (const side of [-1]) {
        const cd = side * 4.9;
        bag.add('signalOff', G.box, this._mat(s, cd, 5.4, 0, 1.3, 0.42, 0.3));
        bag.add('signalOff', G.cyl, this._mat(s - 0.17, cd - 0.42, 5.4, 0, 0.26, 0.04, 0.26, Math.PI / 2));
        bag.add('signalYellow', G.cyl, this._mat(s - 0.17, cd, 5.4, 0, 0.26, 0.04, 0.26, Math.PI / 2));
        bag.add('signalOff', G.cyl, this._mat(s - 0.17, cd + 0.42, 5.4, 0, 0.26, 0.04, 0.26, Math.PI / 2));
      }
    } else if (sg.type === 'portal') {
      const shape = new THREE.Shape();
      shape.moveTo(-18, -1); shape.lineTo(18, -1); shape.lineTo(18, 15); shape.lineTo(-18, 15); shape.closePath();
      const hole = new THREE.Path();
      const arch = [[-9.2, -1], [-9.2, 4.2], [-8.2, 6.0], [-6, 7.3], [-3, 7.9], [0, 8.1], [3, 7.9], [6, 7.3], [8.2, 6.0], [9.2, 4.2], [9.2, -1]];
      hole.moveTo(arch[0][0], arch[0][1]);
      for (let k = 1; k < arch.length; k++) hole.lineTo(arch[k][0], arch[k][1]);
      hole.closePath();
      shape.holes.push(hole);
      const sgeo = new THREE.ShapeGeometry(shape);
      const m = this._mat(s, 0, 0, sg.exit ? Math.PI : 0);
      const mat = this.a.mat.concrete.clone(); mat.side = THREE.DoubleSide;
      addOwn(mat, sgeo, m);
      if (!sg.exit) {
        const pm = this._signMat('portal' + sg.name, () => makeTextPlate(sg.name, { w: 768, h: 128, bg: '#e8e4d8', fg: '#141414' }), 0.05);
        addOwn(pm, new THREE.PlaneGeometry(6, 1.0), this._mat(s - 0.06, 0, 9.4));
      }
    } else if (sg.type === 'gate') {
      for (const pd of [-10.5, 10.5]) bag.add('concrete', G.box, this._mat(s, pd, 3.8, 0, 1.2, 7.6, 1.2));
      bag.add('darkMetal', G.box, this._mat(s, 0, 7.3, 0, 22, 1.6, 1.0));
      const name = `${this.stage.to} 流通センター`;
      const mat = this._signMat('gate' + name, () => makeTextPlate(name, { w: 1024, h: 128, bg: '#103080', fg: '#ffffff', border: '#ffffff' }), 0.9);
      addOwn(mat, new THREE.PlaneGeometry(14, 1.75), this._mat(s - 0.52, 0, 7.3));
    }
  }
}

function smoothArr(arr, w) {
  const n = arr.length;
  const pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + arr[i];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - w), b = Math.min(n, i + w + 1);
    arr[i] = (pre[b] - pre[a]) / (b - a);
  }
}
