import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// デコトラ車体の形（共有ジオメトリと配置の補助）。座標は前が -z、運転席側が +x。
const PI = Math.PI;
const D = PI / 180;

// ---- キャブの寸法：グリル面の下半分と、窓から上を内側へ絞った上半分 ----
export const CAB = { hw: 1.245, uw: 1.21, front: -5.95, back: -3.62, bottom: 1.16, belt: 2.18, uy0: 2.08, top: 3.4, tk: 0.06 };
export const cabX = (y) => (y < CAB.belt ? CAB.hw : CAB.uw * (1 - (CAB.tk * (y - CAB.uy0)) / (CAB.top - CAB.uy0)));
export const CAB_TILT = Math.atan((CAB.uw * CAB.tk) / (CAB.top - CAB.uy0));
// フロントガラス面（下端から上端へ少し後ろへ寝かせる）
export const WS = { z0: -5.93, y0: 2.18, z1: -5.8, y1: 3.18 };
export const RAKE = Math.atan((WS.z1 - WS.z0) / (WS.y1 - WS.y0));
export const wsZ = (y) => WS.z0 + ((WS.z1 - WS.z0) * (y - WS.y0)) / (WS.y1 - WS.y0);

const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

// ---- キャブの型（標準・ハイルーフ・欧州・欧州ハイルーフ・昭和）：窓と屋根の形、絞り、窓下の線の高さ ----
// ws はフロントガラス [下端z, 下端y, 上端z, 上端y]、roofF は屋根の平らな部分の前端、crown は屋根の前の丸みの制御点
const cabType = (o) => {
  const c = { hw: CAB.hw, uw: CAB.uw, front: CAB.front, back: CAB.back, bottom: CAB.bottom, ...o };
  c.uy0 = c.belt - 0.1;
  c.tilt = Math.atan((c.uw * c.tk) / (c.top - c.uy0));
  c.rake = Math.atan((c.ws[2] - c.ws[0]) / (c.ws[3] - c.ws[1]));
  return c;
};
export const CAB_TYPES = [
  cabType({ name: '標準', belt: 2.18, ws: [-5.93, 2.18, -5.8, 3.18], top: 3.4, roofF: -5.56, crown: [-5.785, 3.38], tk: 0.06, face: 'jp' }),
  cabType({ name: 'ハイルーフ', belt: 2.18, ws: [-5.93, 2.18, -5.8, 3.18], top: 3.96, roofF: -5.3, crown: [-5.84, 3.93], tk: 0.07, face: 'jp', high: true }),
  cabType({ name: '欧州', belt: 2.3, ws: [-5.935, 2.3, -5.875, 3.32], top: 3.64, roofF: -5.68, crown: [-5.87, 3.62], tk: 0.025, uw: 1.225, face: 'eu' }),
  cabType({ name: '欧州ハイルーフ', belt: 2.3, ws: [-5.935, 2.3, -5.875, 3.32], top: 4.04, roofF: -5.58, crown: [-5.88, 4.02], tk: 0.03, uw: 1.225, face: 'eu', high: true }),
  cabType({ name: '昭和', belt: 2.14, ws: [-5.93, 2.16, -5.88, 3.0], top: 3.2, roofF: -5.64, crown: [-5.9, 3.19], tk: 0.035, uw: 1.225, face: 'jp', showa: true }),
  // 曲線ハイルーフ：屋根の前を大きく丸めて後ろへ流し、後ろの角も丸く落とす（肩も丸める）
  cabType({ name: '曲線ハイルーフ', belt: 2.3, ws: [-5.935, 2.3, -5.875, 3.32], top: 3.98, roofF: -4.95, crown: [-5.93, 4.0], tk: 0.08, uw: 1.225, face: 'eu', high: true, curve: true }),
];
export const cabXv = (c, y) => (y < c.belt ? c.hw : c.uw * (1 - (c.tk * Math.max(0, y - c.uy0)) / (c.top - c.uy0)));
// キャブの型に合わせた側面・フロントガラス面への配置
export function cabSideMtxV(c, s, y, z, sx, sy, sz, off = 0, plane = false) {
  const t = y >= c.belt ? c.tilt : 0;
  _e.set(0, plane ? (s * PI) / 2 : 0, s * t, 'ZYX');
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_a.set(s * (cabXv(c, y) + off * Math.cos(t)), y + off * Math.sin(t), z), _q, _s.set(sx, sy, sz));
}
export const wsZv = (c, y) => c.ws[0] + ((c.ws[2] - c.ws[0]) * (y - c.ws[1])) / (c.ws[3] - c.ws[1]);
export function wsMtxV(c, x, y, sx, sy, sz, off = 0, rz = 0) {
  _e.set(c.rake, PI, rz, 'XYZ');
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_a.set(x, y + off * Math.sin(c.rake), wsZv(c, y) - off * Math.cos(c.rake)), _q, _s.set(sx, sy, sz));
}
// キャブの殻（下半分・上半分・前輪まわりのスカート）を型ごとに作って共有する
export function cabShellGeo(G, ti) {
  const key = 'cabShell' + ti;
  if (G[key]) return G[key];
  const c = CAB_TYPES[ti];
  const lo = new THREE.Shape();
  lo.moveTo(c.front, c.bottom); lo.lineTo(c.back, c.bottom); lo.lineTo(c.back, c.belt); lo.lineTo(c.front, c.belt); lo.closePath();
  const lower = dropFaces(softNormals(extrudeX(lo, 2 * c.hw, 0.07, 3), 0.8), (ys) => ys.every((y) => y > c.belt - 1e-4));
  const [z0, y0, z1, y1] = c.ws;
  const up = new THREE.Shape();
  up.moveTo(z0, c.uy0);
  up.lineTo(c.back, c.uy0);
  const rb = c.curve ? 0.55 : 0.12;
  up.lineTo(c.back, c.top - rb);
  up.quadraticCurveTo(c.back, c.top, c.back - rb, c.top);
  up.lineTo(c.roofF, c.top - 0.02);
  up.quadraticCurveTo(c.crown[0], c.crown[1], z1, y1);
  up.lineTo(z0, y0);
  up.closePath();
  const cu = c.curve ? extrudeX(up, 2 * c.uw, 0.15, 5, 12) : extrudeX(up, 2 * c.uw, 0.08, 3, 7);
  const p = cu.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * (1 - (c.tk * Math.max(0, y - c.uy0)) / (c.top - c.uy0)));
  }
  const upper = softNormals(cu, 0.8);
  return (G[key] = { c, lower, upper });
}

// 2点を結ぶ丸棒（半径0.5・高さ1の円柱を伸ばす）
export function rodMtx(a, b, r) {
  _a.set(a[0], a[1], a[2]);
  _b.set(b[0], b[1], b[2]);
  const mid = new THREE.Vector3().addVectors(_a, _b).multiplyScalar(0.5);
  const d = _b.sub(_a);
  const len = d.length();
  _q.setFromUnitVectors(UP, d.normalize());
  return new THREE.Matrix4().compose(mid, _q, _s.set(2 * r, len, 2 * r));
}

// キャブ側面に沿わせて置く。窓より上は絞りの傾きに合わせ、plane=true なら板を外向きにする
export function cabSideMtx(s, y, z, sx, sy, sz, off = 0, plane = false) {
  const t = y >= CAB.belt ? CAB_TILT : 0;
  _e.set(0, plane ? (s * PI) / 2 : 0, s * t, 'ZYX');
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_a.set(s * (cabX(y) + off * Math.cos(t)), y + off * Math.sin(t), z), _q, _s.set(sx, sy, sz));
}

// フロントガラス面に沿わせて置く（板は前向き。off はガラス面から外への浮き）
export function wsMtx(x, y, sx, sy, sz, off = 0, rz = 0) {
  _e.set(RAKE, PI, rz, 'XYZ');
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_a.set(x, y + off * Math.sin(RAKE), wsZ(y) - off * Math.cos(RAKE)), _q, _s.set(sx, sy, sz));
}

// 回転軸 (y, z) を中心に x 軸まわりへ傾ける（庇の前下がりなど）
export function tiltX(geo, ang, y, z) {
  geo.translate(0, -y, -z);
  geo.rotateX(ang);
  geo.translate(0, y, z);
  return geo;
}

// 平らな大きい面は硬いまま、細い面取りや曲面だけ滑らかにつなぐ法線
export function softNormals(geo, crease = 0.8, hardAlt = 0.05) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.attributes.position, nf = pos.count / 3;
  const fn = new Float32Array(nf * 3), hard = new Uint8Array(nf);
  const keyOf = (i) => `${Math.round(pos.getX(i) * 2e3)},${Math.round(pos.getY(i) * 2e3)},${Math.round(pos.getZ(i) * 2e3)}`;
  const keys = new Array(pos.count);
  const map = new Map();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let f = 0; f < nf; f++) {
    a.fromBufferAttribute(pos, 3 * f); b.fromBufferAttribute(pos, 3 * f + 1); c.fromBufferAttribute(pos, 3 * f + 2);
    const e = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
    b.sub(a); c.sub(a);
    const n = b.cross(c);
    const area2 = n.length();
    if (area2 > 1e-12) n.divideScalar(area2); else n.set(0, 0, 0);
    fn[3 * f] = n.x; fn[3 * f + 1] = n.y; fn[3 * f + 2] = n.z;
    if (e > 0 && area2 / e > hardAlt) hard[f] = 1;
    for (let k = 0; k < 3; k++) {
      const key = keyOf(3 * f + k);
      keys[3 * f + k] = key;
      let l = map.get(key);
      if (!l) map.set(key, (l = []));
      l.push(f);
    }
  }
  // 大きい平面と同じ向きでつながる細い三角形も平面の一部として扱う
  for (let pass = 0; pass < 3; pass++) {
    for (let f = 0; f < nf; f++) {
      if (hard[f]) continue;
      for (let k = 0; k < 3 && !hard[f]; k++) {
        for (const o of map.get(keys[3 * f + k])) {
          if (hard[o] && fn[3 * f] * fn[3 * o] + fn[3 * f + 1] * fn[3 * o + 1] + fn[3 * f + 2] * fn[3 * o + 2] > 0.99995) { hard[f] = 1; break; }
        }
      }
    }
  }
  const cd = Math.cos(crease);
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const f = (i / 3) | 0;
    const nx = fn[3 * f], ny = fn[3 * f + 1], nz = fn[3 * f + 2];
    let sx = nx, sy = ny, sz = nz;
    if (!hard[f]) {
      sx = 0; sy = 0; sz = 0;
      for (const o of map.get(keys[i])) {
        const ox = fn[3 * o], oy = fn[3 * o + 1], oz = fn[3 * o + 2];
        if (nx * ox + ny * oy + nz * oz >= cd) { sx += ox; sy += oy; sz += oz; }
      }
      const l = Math.hypot(sx, sy, sz);
      if (l > 1e-9) { sx /= l; sy /= l; sz /= l; } else { sx = nx; sy = ny; sz = nz; }
    }
    out[3 * i] = sx; out[3 * i + 1] = sy; out[3 * i + 2] = sz;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return g;
}

function ext(shape, depth, bevel, segs, curveSegments) {
  return new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.002, depth - 2 * bevel), bevelEnabled: bevel > 0,
    bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: segs, curveSegments,
  });
}
// (z, y) の輪郭を x 方向へ幅 w で押し出す（x=0 中心。外形は輪郭どおりで角だけ丸める）
export function extrudeX(shape, w, bevel = 0.02, segs = 2, curveSegments = 8) {
  const g = ext(shape, w, bevel, segs, curveSegments);
  g.translate(0, 0, -Math.max(0.002, w - 2 * bevel) / 2);
  g.rotateY(-PI / 2);
  return g;
}
// (x, y) の輪郭を z 方向へ長さ len で押し出す（z=0 中心）
export function extrudeZ(shape, len, bevel = 0.02, segs = 2, curveSegments = 6) {
  const g = ext(shape, len, bevel, segs, curveSegments);
  g.translate(0, 0, -Math.max(0.002, len - 2 * bevel) / 2);
  return g;
}
// 平面形 [[x, z], ...] を y0 から高さ h の板にする（庇・バンパーの段）
export function planSlab(pts, y0, h, bevel = 0.015, segs = 2) {
  const sh = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = ext(sh, h, bevel, segs, 4);
  g.rotateX(-PI / 2);
  g.translate(0, y0 + bevel, 0);
  return softNormals(g, 0.9);
}
// ウロコ柄が伸びないよう、UV を実寸（tile m ごとに1枚）でそろえる
const UROKO_TILE = 0.6;
// 平面形の上面だけの板（ウロコ柄のデッキ）
export function planDeck(pts, y) {
  const g = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z))));
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / UROKO_TILE, uv.getY(i) / UROKO_TILE);
  g.rotateX(-PI / 2);
  g.translate(0, y, 0);
  return g;
}
// 実寸 UV の板（w x h、+z 向き）
export function uvPlane(w, h) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / UROKO_TILE, (uv.getY(i) * h) / UROKO_TILE);
  return g;
}
// 灯具の区画が cell m ごとに1つ並ぶ板（w x h、+z 向き）
export function cellPlane(w, h, cell) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, Math.round(w / cell) * uv.getX(i), Math.round(h / cell) * uv.getY(i));
  return g;
}
// 平面形の UV を (x - ox) / su, (y - oy) / sv にそろえる
function planUV(g, su, sv, ox = 0, oy = 0) {
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) - ox) / su, (p.getY(i) - oy) / sv);
  return g;
}
// 細長い六角形（横長の発光窓）
export function hexWindow(L, h) {
  const a = L / 2, b = h / 2;
  return new THREE.ShapeGeometry(new THREE.Shape([[-a, 0], [-a + b, -b], [a - b, -b], [a, 0], [a - b, b], [-a + b, b]].map(([x, y]) => new THREE.Vector2(x, y))));
}
// 逆台形のグリル（上が広く下が狭い）。y で半幅を返す
export const GRILLE = { y0: 1.3, y1: 1.98, b: 0.58, t: 1.02 };
export const grilleHW = (y) => GRILLE.b + ((GRILLE.t - GRILLE.b) * (y - GRILLE.y0)) / (GRILLE.y1 - GRILLE.y0);
export function roundRect(w, h, r) {
  const sh = new THREE.Shape(), x0 = -w / 2, y0 = -h / 2;
  sh.moveTo(x0 + r, y0);
  sh.lineTo(x0 + w - r, y0); sh.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + r);
  sh.lineTo(x0 + w, y0 + h - r); sh.quadraticCurveTo(x0 + w, y0 + h, x0 + w - r, y0 + h);
  sh.lineTo(x0 + r, y0 + h); sh.quadraticCurveTo(x0, y0 + h, x0, y0 + h - r);
  sh.lineTo(x0, y0 + r); sh.quadraticCurveTo(x0, y0, x0 + r, y0);
  return sh;
}
const roundRectPath = (w, h, r) => {
  const p = new THREE.Path(), x0 = -w / 2, y0 = -h / 2;
  p.moveTo(x0 + r, y0);
  p.lineTo(x0 + w - r, y0); p.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + r);
  p.lineTo(x0 + w, y0 + h - r); p.quadraticCurveTo(x0 + w, y0 + h, x0 + w - r, y0 + h);
  p.lineTo(x0 + r, y0 + h); p.quadraticCurveTo(x0, y0 + h, x0, y0 + h - r);
  p.lineTo(x0, y0 + r); p.quadraticCurveTo(x0, y0, x0 + r, y0);
  return p;
};

// x を反転した写し（面の向きも直す）。左右で形が対になる部品用
export function mirrorX(geo) {
  const g = (geo.index ? geo.toNonIndexed() : geo.clone());
  g.scale(-1, 1, 1);
  for (const name of Object.keys(g.attributes)) {
    const at = g.attributes[name], n = at.itemSize, arr = at.array;
    for (let i = 0; i < at.count; i += 3) {
      for (let k = 0; k < n; k++) {
        const t = arr[(i + 1) * n + k];
        arr[(i + 1) * n + k] = arr[(i + 2) * n + k];
        arr[(i + 2) * n + k] = t;
      }
    }
    at.needsUpdate = true;
  }
  return g;
}

// 円弧の帯（フェンダーの殻）：中心 (cz, cy)、半径 r0..r1、角度 a0..a1（度、z 軸から y 軸へ）
export function arcBand(cz, cy, r0, r1, a0, a1) {
  const sh = new THREE.Shape();
  sh.moveTo(cz + r1 * Math.cos(a1 * D), cy + r1 * Math.sin(a1 * D));
  sh.absarc(cz, cy, r1, a1 * D, a0 * D, true);
  sh.lineTo(cz + r0 * Math.cos(a0 * D), cy + r0 * Math.sin(a0 * D));
  sh.absarc(cz, cy, r0, a0 * D, a1 * D, false);
  sh.closePath();
  return sh;
}

// 後二軸を包む平らな天板のフェンダー
export function tandemFender(zA, zB, r0, r1, cy) {
  const sh = new THREE.Shape();
  const a0 = 160 * D, a1 = 22 * D;
  sh.moveTo(zA + r1 * Math.cos(a0), cy + r1 * Math.sin(a0));
  sh.absarc(zA, cy, r1, a0, PI / 2, true);
  sh.lineTo(zB, cy + r1);
  sh.absarc(zB, cy, r1, PI / 2, a1, true);
  sh.lineTo(zB + r0 * Math.cos(a1), cy + r0 * Math.sin(a1));
  sh.absarc(zB, cy, r0, a1, PI / 2, false);
  sh.lineTo(zA, cy + r0);
  sh.absarc(zA, cy, r0, PI / 2, a0, false);
  sh.closePath();
  return sh;
}

export const lathe = (pts, seg) => new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg);

// 条件に合う三角形を取り除く（車内から見える内側の面など）
export function dropFaces(geo, pred) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.attributes.position, keep = [];
  for (let f = 0; f < pos.count / 3; f++) {
    const ys = [pos.getY(3 * f), pos.getY(3 * f + 1), pos.getY(3 * f + 2)];
    if (!pred(ys)) keep.push(f);
  }
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const at = g.attributes[name], n = at.itemSize, arr = new Float32Array(keep.length * 3 * n);
    keep.forEach((f, i) => arr.set(at.array.subarray(3 * f * n, 3 * (f + 1) * n), 3 * i * n));
    out.setAttribute(name, new THREE.BufferAttribute(arr, n));
  }
  return out;
}

export function truckPartsGeo(G) {
  if (G.cabUpper) return;
  // キャブ下半分（グリル・ライトの面）。上面は上半分に隠れ、車内からは床のように見えてしまうので抜く
  const lo = new THREE.Shape();
  lo.moveTo(CAB.front, CAB.bottom); lo.lineTo(CAB.back, CAB.bottom); lo.lineTo(CAB.back, CAB.belt); lo.lineTo(CAB.front, CAB.belt); lo.closePath();
  G.cabLower = dropFaces(softNormals(extrudeX(lo, 2 * CAB.hw, 0.07, 3), 0.8), (ys) => ys.every((y) => y > CAB.belt - 1e-4));
  // キャブ上半分：寝かせたフロントガラス、丸い屋根の角、窓から上を内側へ絞る
  const up = new THREE.Shape();
  up.moveTo(WS.z0, CAB.uy0);
  up.lineTo(CAB.back, CAB.uy0);
  up.lineTo(CAB.back, 3.28);
  up.quadraticCurveTo(CAB.back, CAB.top, CAB.back - 0.12, CAB.top);
  up.lineTo(-5.56, 3.38);
  up.quadraticCurveTo(-5.785, 3.38, WS.z1, WS.y1);
  up.lineTo(WS.z0, WS.y0);
  up.closePath();
  const cu = extrudeX(up, 2 * CAB.uw, 0.08, 3, 7);
  const p = cu.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * (1 - (CAB.tk * Math.max(0, y - CAB.uy0)) / (CAB.top - CAB.uy0)));
  }
  G.cabUpper = softNormals(cu, 0.8);
  // 前輪まわりのスカート（タイヤハウスの切り欠き）
  const sk = new THREE.Shape();
  sk.moveTo(CAB.front, 0.86);
  sk.lineTo(-4.6 + 0.64 * Math.cos(148 * D), 0.86);
  sk.absarc(-4.6, 0.52, 0.64, 148 * D, 32 * D, true);
  sk.lineTo(CAB.back, 0.86);
  sk.lineTo(CAB.back, 1.22);
  sk.lineTo(CAB.front, 1.22);
  sk.closePath();
  G.cabSkirt = softNormals(extrudeX(sk, 2 * CAB.hw, 0.04, 2, 14), 0.8);
  // タイヤハウスの内張り（両面の黒）
  G.wellLiner = new THREE.CylinderGeometry(0.625, 0.625, 2 * CAB.hw - 0.06, 16, 1, true, 30 * D, 120 * D).rotateZ(PI / 2);
  // タイヤハウスの縁取り
  G.archLip = new THREE.TorusGeometry(0.655, 0.038, 6, 18, 118 * D).rotateZ(31 * D).rotateY(-PI / 2);
  // 第二前軸と後二軸のフェンダー
  G.fender2 = softNormals(extrudeX(arcBand(-2.9, 0.52, 0.6, 0.645, 18, 162), 0.44, 0.015, 1, 14), 0.8);
  G.fenderRear = softNormals(extrudeX(tandemFender(2.9, 4.2, 0.6, 0.645, 0.52), 0.66, 0.015, 1, 10), 0.8);
  // ウインカーの台・テールの台
  G.turnBase = softNormals(extrudeZ(roundRect(0.4, 0.15, 0.05), 0.05, 0.012, 2), 0.8);
  G.tailUnit = softNormals(extrudeZ(roundRect(0.64, 0.22, 0.06), 0.12, 0.02, 2), 0.8);
  // 灯体のカップ（-z へ突き出す。縁が光を拾う）
  G.lampCup = lathe([[0.12, 0], [0.119, 0.04], [0.113, 0.06], [0.1, 0.066], [0.093, 0.055], [0.089, 0]], 20).rotateX(-PI / 2);
  // 燃料タンク
  G.fuelTank = new RoundedBoxGeometry(0.5, 0.56, 1.3, 3, 0.1);
  G.mirrorHead = new RoundedBoxGeometry(0.26, 0.5, 0.08, 2, 0.03);
  G.mirrorHead2 = new RoundedBoxGeometry(0.32, 0.58, 0.09, 2, 0.03);

  // ---- 顔：逆台形の彫りの深いグリル枠、奥の面、V形の中央飾り、角目の灯体 ----
  const slant = (GRILLE.t - GRILLE.b) / (GRILLE.y1 - GRILLE.y0), inset = 0.07 * Math.hypot(1, slant);
  const trap = (y0, y1, d) => [[-(grilleHW(y0) - d), y0], [grilleHW(y0) - d, y0], [grilleHW(y1) - d, y1], [-(grilleHW(y1) - d), y1]];
  const gOuter = new THREE.Shape(trap(GRILLE.y0, GRILLE.y1, 0).map(([x, y]) => new THREE.Vector2(x, y)));
  const inner = trap(GRILLE.y0 + 0.07, GRILLE.y1 - 0.07, inset);
  gOuter.holes.push(new THREE.Path(inner.map(([x, y]) => new THREE.Vector2(x, y))));
  G.trapFrame = softNormals(extrudeZ(gOuter, 0.16, 0.025, 2, 1), 0.8);
  G.trapInner = planUV(new THREE.ShapeGeometry(new THREE.Shape(inner.map(([x, y]) => new THREE.Vector2(x, y)))).rotateY(PI), -0.085, 0.085, 0, GRILLE.y0);
  const vO = [[-0.7, 1.75], [0.7, 1.75], [0, 1.33]], vI = [[-0.5, 1.69], [0.5, 1.69], [0, 1.43]];
  const vShape = new THREE.Shape(vO.map(([x, y]) => new THREE.Vector2(x, y)));
  vShape.holes.push(new THREE.Path(vI.map(([x, y]) => new THREE.Vector2(x, y))));
  G.vFrame = softNormals(extrudeZ(vShape, 0.06, 0.012, 1, 1), 0.8);
  G.vInner = planUV(new THREE.ShapeGeometry(new THREE.Shape(vI.map(([x, y]) => new THREE.Vector2(x, y)))).rotateY(PI), -1.0, 0.26, 0.5, 1.43);
  G.headBox = softNormals(extrudeZ(roundRect(0.5, 0.25, 0.035), 0.1, 0.018, 2), 0.8);
  // 角形のラッパ灯（-z に口が開く）と弾丸形ランプ（前にレンズ、後ろへすぼむ）
  G.trumpet = new THREE.CylinderGeometry(0.09, 0.04, 0.24, 4, 1).rotateY(PI / 4).rotateX(-PI / 2);
  G.bullet = lathe([[0, 0], [0.055, 0.005], [0.075, 0.04], [0.08, 0.11], [0.07, 0.19], [0.04, 0.25], [0, 0.27]], 12).rotateX(PI / 2);
  // 角形のマーカーとそのメッキ枠（+z 向き）
  G.markerSq = new RoundedBoxGeometry(0.115, 0.115, 0.115, 1, 0.03);
  const bz = roundRect(0.16, 0.16, 0.03);
  bz.holes.push(roundRectPath(0.118, 0.118, 0.02));
  G.markerBezel = extrudeZ(bz, 0.03, 0.006, 1, 2);
  // 桃色に光るアーチ（タイヤに沿う弧。角度は後ろ 0° から上 90°、前 180°）
  const arc = (R, a0, a1) => new THREE.TorusGeometry(R, 0.036, 5, 16, (a1 - a0) * D).rotateZ(a0 * D).rotateY(-PI / 2);
  G.archGlowFront = arc(0.71, 22, 158);
  G.archGlowMid = arc(0.675, 20, 160);
  G.archGlowA = arc(0.675, 90, 160);
  G.archGlowB = arc(0.675, 20, 90);

  // ---- 足まわり：断面を回したタイヤとホイール（+x 向きを作り、-x 側は反転を使う）----
  const tread = [[0.34, -0.135], [0.4, -0.15], [0.47, -0.156], [0.505, -0.146], [0.52, -0.118], [0.523, -0.07],
    [0.523, -0.05], [0.511, -0.045], [0.511, -0.025], [0.523, -0.02], [0.523, 0.02], [0.511, 0.025], [0.511, 0.045], [0.523, 0.05],
    [0.523, 0.07], [0.52, 0.118], [0.505, 0.146], [0.47, 0.156], [0.4, 0.15], [0.34, 0.135]];
  G.tire2 = softNormals(lathe(tread, 24).rotateZ(-PI / 2), 0.75, 1);
  const rim = lathe([[0.362, 0.112], [0.352, 0.134], [0.338, 0.14], [0.326, 0.126], [0.32, 0.06], [0.3, 0.036], [0.25, 0.03],
    [0.2, 0.04], [0.17, 0.066], [0.12, 0.08], [0.07, 0.083], [0, 0.086]], 20).rotateZ(-PI / 2);
  const back = new THREE.CircleGeometry(0.345, 16).rotateY(-PI / 2).translate(-0.13, 0, 0);
  const rimFace = softNormals(mergeGeometries([rim.toNonIndexed(), back.toNonIndexed()].map(clean), false), 0.75, 1);
  const nut = new THREE.CylinderGeometry(0.021, 0.021, 0.045, 6).rotateZ(PI / 2);
  const bolts = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * PI * 2;
    bolts.push(clean(nut.clone().translate(0.085, Math.cos(a) * 0.14, Math.sin(a) * 0.14).toNonIndexed()));
  }
  bolts.push(clean(new THREE.CylinderGeometry(0.06, 0.068, 0.05, 14).rotateZ(-PI / 2).translate(0.105, 0, 0).toNonIndexed()));
  const boltsG = mergeGeometries(bolts, false);
  const hole = new THREE.CircleGeometry(0.036, 8).rotateY(PI / 2);
  const holes = [];
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * PI * 2;
    const h = hole.clone().scale(1, 1.35, 1).rotateX(a).translate(0.036, Math.cos(a) * 0.245, Math.sin(a) * 0.245);
    holes.push(clean(h.toNonIndexed()));
  }
  const holesG = mergeGeometries(holes, false);
  const cap = new THREE.ConeGeometry(0.17, 0.2, 16).rotateZ(-PI / 2).translate(0.185, 0, 0);
  G.rimFace = { 1: rimFace, [-1]: mirrorX(rimFace) };
  G.rimBolts = { 1: boltsG, [-1]: mirrorX(boltsG) };
  G.rimHoles = { 1: holesG, [-1]: mirrorX(holesG) };
  const capG = clean(cap.toNonIndexed());
  G.hubCap2 = { 1: capG, [-1]: mirrorX(capG) };
  for (const g of [rim, back, nut, hole, cap]) g.dispose();
}

function clean(g) {
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
}

// 側面バンパー：地面に近い高さで前後へ続く鏡面板。上下を折り返した断面を前後に伸ばし、両端をすぼめる
export function sideBumperGeo(s, tall, len) {
  const xi = 1.14, xo = 1.3, y0 = tall ? 0.34 : 0.38, y1 = tall ? 1.1 : 0.98;
  const pts = [[xi, y0 + 0.02], [xo - 0.05, y0], [xo, y0 + 0.07], [xo, y1 - 0.07], [xo - 0.05, y1], [xi, y1 - 0.02]];
  const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(s * x, y)));
  const g = extrudeZ(sh, len, 0.02, 2, 1);
  const p = g.attributes.position, h = len / 2;
  for (let i = 0; i < p.count; i++) {
    const t = Math.max(0, (Math.abs(p.getZ(i)) - (h - 0.32)) / 0.32);
    const ax = Math.abs(p.getX(i));
    if (t > 0 && ax > xi + 0.001) p.setX(i, s * (xi + (ax - xi) * (1 - 0.7 * t * t)));
  }
  return softNormals(g, 0.6);
}
