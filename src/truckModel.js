import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PAINTS, ACCENTS, DEFAULT_CONFIG } from './data.js';
import * as T from './textures.js';
import { trackEnv } from './assets.js';
import { CAB, CAB_TYPES, cabShellGeo, cabSideMtxV, wsZv, wsMtxV, rodMtx, tiltX, planSlab, planDeck, uvPlane, cellPlane, grilleHW, extrudeX, extrudeZ, softNormals, truckPartsGeo } from './truckParts.js';
import { CAB_FRONT, vehicleLayout } from './vehicleSpec.js';
import { buildChassis, buildSides, buildCargo, buildRear, buildBodyMarkers, buildCabBack } from './truckBody.js';

const PI = Math.PI;
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const _db = new THREE.Vector2();
export function mtx(x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  _e.set(rx, ry, rz);
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e), _s.set(sx, sy, sz));
}

function prep(g) {
  let out = g.index ? g.toNonIndexed() : g;
  if (!out.attributes.uv) out.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
  if (!out.attributes.normal) out.computeVertexNormals();
  for (const k of Object.keys(out.attributes)) if (!['position', 'normal', 'uv'].includes(k)) out.deleteAttribute(k);
  return out;
}

export class MergeBag {
  constructor() { this.m = new Map(); }
  add(geo, mat, m) {
    const g = geo.clone();
    if (m) g.applyMatrix4(m);
    if (!this.m.has(mat)) this.m.set(mat, []);
    this.m.get(mat).push(prep(g));
  }
  build(parent, ownedGeos) {
    for (const [mat, list] of this.m) {
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      parent.add(mesh);
      ownedGeos.push(merged);
    }
    this.m.clear();
  }
}

export const MC = {
  amber: [1, 0.42, 0.06], red: [1, 0.05, 0.03], green: [0.12, 1, 0.22], blue: [0.12, 0.3, 1],
  white: [1, 0.92, 0.8], pink: [1, 0.2, 0.55], yellow: [1, 0.78, 0.12], cyan: [0.15, 0.85, 1],
  mint: [0.5, 1, 0.68], lav: [0.78, 0.62, 1],
};
const RAINBOW = [MC.red, MC.amber, MC.yellow, MC.green, MC.cyan, MC.blue, MC.pink, MC.white];
// 七色は前から後ろへ同じ色を数灯ずつそろえ、帯のまとまりで見せる
const rainbowBand = (k, n) => RAINBOW[Math.min(6, Math.floor((k / n) * 7))];
// 面で光る灯具の色（屋根＝白〜薄紫、アーチ＝桃、縁・行灯＝緑白）
const LC = { white: [1, 0.97, 0.94], lavW: [0.9, 0.86, 1], lav: [0.74, 0.6, 1], pink: [1, 0.22, 0.6], mint: [0.6, 1, 0.78] };

// 電飾の光のにじみ（ブルームが無い低画質でも光って見えるよう、点スプライトで描く）
const HALO_VS = /* glsl */`
attribute vec3 haloColor;
attribute float haloSize;
uniform float uScale, uGain;
varying vec3 vColor;
#include <fog_pars_vertex>
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float dist = -mvPosition.z;
  // 取り付け面に半分めり込まないよう、カメラ側へ少し寄せる
  mvPosition.xyz -= normalize(mvPosition.xyz) * min(0.35, dist * 0.5);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = min(haloSize * uScale / max(dist, 0.1), uScale * 0.3);
  vColor = haloColor * uGain * smoothstep(1.5, 5.0, dist);
  #include <fog_vertex>
}`;
const HALO_FS = /* glsl */`
varying vec3 vColor;
#include <fog_pars_fragment>
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = max(0.0, 1.0 - r);
  vec3 col = vColor * (a * a * 0.55 + pow(a, 8.0) * 1.6);
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float fogFactor = 1.0 - exp(- fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    col *= 1.0 - fogFactor;
  #endif
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function haloScale(renderer, scene, camera, geometry, material) {
  const rt = renderer.getRenderTarget();
  material.uniforms.uScale.value = (rt ? rt.height : renderer.getDrawingBufferSize(_db).y) * 0.5;
  material.uniformsNeedUpdate = true;
}

// 濡れた路面への電飾の映り込みの強さ（0で非表示）。走行シーンとガレージが設定する。
export function setLightStreaks(assets, k) {
  sharedTruckGeo(assets);
  const m = assets.mat.lightStreak;
  m.opacity = k;
  m.visible = k > 0.001;
}

// ブルーム（中・高画質）があるときは、点スプライトのにじみを控えめにする
// gain はシーンごとの見せ方（ガレージは灯体のまわりを白く飛ばさないよう控えめにする）
export function setGlowQuality(assets, quality, gain = 1) {
  sharedTruckGeo(assets);
  assets.mat.halo.uniforms.uGain.value = (quality > 0 ? 0.5 : 1) * gain;
}

export function sharedTruckGeo(assets) {
  const G = assets.geo;
  if (!G.tire) {
    G.tire = new THREE.CylinderGeometry(0.52, 0.52, 0.3, 22).rotateZ(PI / 2);
    // サイドウォールの丸み
    const pos = G.tire.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const r = Math.hypot(y, z);
      if (r > 0.3 && Math.abs(x) > 0.14) { const k = 0.96; pos.setY(i, y * k); pos.setZ(i, z * k); }
    }
    G.tire.computeVertexNormals();
    G.hub = new THREE.CylinderGeometry(0.31, 0.31, 0.32, 18).rotateZ(PI / 2);
    G.hubCap = new THREE.ConeGeometry(0.17, 0.22, 12).rotateZ(-PI / 2);
    G.wheelNut = new THREE.CylinderGeometry(0.025, 0.025, 0.05, 6).rotateZ(PI / 2);
    G.lens = new THREE.CylinderGeometry(0.5, 0.5, 1, 20).rotateX(PI / 2);
    G.bezel = new THREE.TorusGeometry(0.5, 0.09, 6, 20);
    assets.mat.marker = new THREE.MeshBasicMaterial({ color: 0xffffff });
    assets.mat.shadowBlob = new THREE.MeshBasicMaterial({ color: 0x000000, map: assets.tex.glow, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    assets.mat.halo = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 300 }, uGain: { value: 1 } }]),
      vertexShader: HALO_VS, fragmentShader: HALO_FS,
      fog: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    assets.mat.lightStreak = new THREE.MeshBasicMaterial({ map: assets.tex.streak, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -5, opacity: 0, visible: false });
  }
  if (!G.cabUpper) {
    truckPartsGeo(G);
    assets.mat.wellLiner = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.95, side: THREE.DoubleSide });
    assets.mat.contactShadow = new THREE.MeshBasicMaterial({ color: 0x000000, map: assets.tex.glow, transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    assets.tex.lampSq = T.makeLampCellTextures('square');
    assets.tex.lampRound = T.makeLampCellTextures('round');
    assets.tex.lampRainbow = T.makeRainbowLampTextures();
  }
  if (!G.zigBand) {
    // ギザギザの裾（上が鋸歯の帯。幅1・高さ1、下端が y=0）
    const zs = new THREE.Shape();
    zs.moveTo(-0.5, 0); zs.lineTo(0.5, 0);
    const n = 14;
    for (let i = n; i >= 0; i--) zs.lineTo(-0.5 + i / n, i % 2 ? 1 : 0.42);
    zs.closePath();
    G.zigBand = new THREE.ShapeGeometry(zs);
    // 六角グリル（横長の六角形の枠と奥の面）
    const hexPts = (d) => [[-1.0 + d, 1.64], [-0.6 + d * 0.5, 1.3 + d], [0.6 - d * 0.5, 1.3 + d], [1.0 - d, 1.64], [0.6 - d * 0.5, 1.98 - d], [-0.6 + d * 0.5, 1.98 - d]].map(([x, y]) => new THREE.Vector2(x, y));
    const ho = new THREE.Shape(hexPts(0));
    ho.holes.push(new THREE.Path(hexPts(0.08)));
    G.hexFrame = softNormals(extrudeZ(ho, 0.14, 0.02, 2, 1), 0.8);
    G.hexInner = new THREE.ShapeGeometry(new THREE.Shape(hexPts(0.08))).rotateY(PI);
    // 屋根のエアデフレクタ（後ろへ上がるくさび）
    const df = new THREE.Shape([[-5.42, 3.4], [-3.7, 3.4], [-3.7, 3.98], [-3.92, 3.99]].map(([z, y]) => new THREE.Vector2(z, y)));
    G.deflector = softNormals(extrudeX(df, 2.2, 0.03, 2, 1), 0.8);
    // 菱の金網・縞鋼板・空色ぼかしの板
    const lat = (rx, ry) => { const t = T.makeLatticeTexture(); t.repeat.set(rx, ry); return t; };
    assets.tex.lattice = lat(8, 10);
    const M2 = assets.mat, env = { envMap: assets.env, envMapIntensity: 1.1 };
    M2.lattice = trackEnv(assets, new THREE.MeshStandardMaterial({ map: assets.tex.lattice, metalness: 0.85, roughness: 0.25, ...env }));
    const cut = (t) => trackEnv(assets, new THREE.MeshStandardMaterial({ map: t, alphaMap: t, alphaTest: 0.45, metalness: 0.9, roughness: 0.22, side: THREE.DoubleSide, ...env }));
    M2.latticeCut = cut(lat(8, 3));
    const chk = T.makeCheckerPlateTexture();
    chk.repeat.set(3, 12);
    M2.checker = trackEnv(assets, new THREE.MeshStandardMaterial({ map: chk, metalness: 0.75, roughness: 0.35, ...env }));
    M2.skyBox = trackEnv(assets, new THREE.MeshStandardMaterial({ map: T.makeSkyGradientTexture(), metalness: 0.15, roughness: 0.4, envMap: assets.env, envMapIntensity: 0.6 }));
  }
}

// ----- デコトラ本体 -----
// 組み立ては大型（12m・4軸）の寸法で書き、キャブは車格の縮尺 k で前端を揃えて縮め、荷台は x・y だけ縮めて長さは実寸で並べる。
// 最後に全長の中央が原点になるよう、全体を前後へずらす。
export function buildDecoTruck(cfg0, assets, { name = '北斗丸', spot = false, plate = '18-08', showroom = false } = {}) {
  sharedTruckGeo(assets);
  const cfg = { ...DEFAULT_CONFIG, ...cfg0 };
  const M = assets.mat, G = assets.geo;
  const owned = { geos: [], mats: [], texs: [] };
  const ownT = (t) => (owned.texs.push(t), t);
  const ownM = (m) => (owned.mats.push(m), trackEnv(assets, m));

  const L = vehicleLayout(cfg), k = L.k;
  const ti = Math.min(CAB_TYPES.length - 1, cfg.cab || 0), C = CAB_TYPES[ti];
  const shell = cabShellGeo(G, ti);

  const root = new THREE.Group();
  const frame = new THREE.Group();
  root.add(frame);
  const body = new THREE.Group();
  frame.add(body);
  const bag0 = new MergeBag();
  // 組み立て座標の変換（キャブ・窓の上・屋根の前・荷台・実寸）
  const CABXF = new THREE.Matrix4().makeTranslation(0, 0, CAB_FRONT * (1 - k)).multiply(new THREE.Matrix4().makeScale(k, k, k));
  const dyW = C.ws[3] - 3.18, dzW = C.ws[2] + 5.8;
  const dyT = C.top - 3.4, dzT = C.roofF + 5.56;
  const XFS = {
    world: null,
    cab: CABXF,
    visor: CABXF.clone().multiply(new THREE.Matrix4().makeTranslation(0, dyW, dzW)),
    roof: CABXF.clone().multiply(new THREE.Matrix4().makeTranslation(0, dyT, dzT)),
    body: new THREE.Matrix4().makeScale(k, k, 1),
  };
  let XF = null, XS = 1;
  const xf = (mode) => { XF = XFS[mode]; XS = mode === 'world' ? 1 : k; };
  const withXF = (m) => (XF ? (m ? XF.clone().multiply(m) : XF) : m);
  const bag = { add: (g, mat, m) => bag0.add(g, mat, withXF(m)) };
  const _w = new THREE.Vector3();
  const xp = (x, y, z) => (XF ? _w.set(x, y, z).applyMatrix4(XF) : _w.set(x, y, z));

  const markers = [];
  const addMarker = (x, y, z, col, opt = {}) => {
    xp(x, y, z);
    markers.push({ x: _w.x, y: _w.y, z: _w.z, col, deco: opt.deco !== false, phase: opt.phase ?? 0, base: opt.base || false, rim: opt.rim || null, turn: opt.turn || 0, inner: opt.inner || false, sz: (opt.sz || 1) * XS, rot: opt.rot || 0 });
  };
  // 面で光る灯具（シートキャリアの角灯の面、バンパーの角灯、アーチの桃色など）。電飾の入切で明るさを切り替える
  const panels = [];
  const lampMats = new Map();
  const lampMat = (tex, col, kk) => {
    const key = tex.map.uuid + col.join() + kk;
    if (lampMats.has(key)) return lampMats.get(key);
    const m = ownM(new THREE.MeshStandardMaterial({ map: tex.map, emissiveMap: tex.emissive, emissive: new THREE.Color(...col), emissiveIntensity: kk, metalness: 0.6, roughness: 0.3, envMap: assets.env, envMapIntensity: 0.8 }));
    panels.push({ m, k: kk });
    lampMats.set(key, m);
    return m;
  };
  const glowMats2 = new Map();
  const glowMat = (col, kk) => {
    const key = col.join() + kk;
    if (glowMats2.has(key)) return glowMats2.get(key);
    const m = ownM(new THREE.MeshBasicMaterial({ color: new THREE.Color(...col).multiplyScalar(kk) }));
    panels.push({ m, k: kk, col });
    glowMats2.set(key, m);
    return m;
  };
  // 光る面のにじみ（低画質でも光って見えるよう、点スプライトを足す）
  const panelGlows = [];
  const panelGlow = (x, y, z, col, size = 0.8) => { xp(x, y, z); panelGlows.push({ x: _w.x, y: _w.y, z: _w.z, col, size: size * XS, kind: 'panel' }); };
  const lamps = [];
  const addLamp = (x, y, z, kind, fc) => { xp(x, y, z); lamps.push({ x: _w.x, y: _w.y, z: _w.z, kind, fc }); };

  const solids = new Map();
  const solid = (hex, metal = 0.3, rough = 0.4) => {
    const key = `${hex}_${metal}_${rough}`;
    if (!solids.has(key)) solids.set(key, ownM(new THREE.MeshStandardMaterial({ color: hex, metalness: metal, roughness: rough, envMap: assets.env, envMapIntensity: 0.8 })));
    return solids.get(key);
  };

  const paintIdx = cfg.paint || 0;
  const paint = PAINTS[paintIdx] || PAINTS[0];
  const paintMat = ownM(new THREE.MeshPhysicalMaterial({
    color: paint.color, metalness: paint.metal, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06,
    envMap: assets.env, envMapIntensity: 1.0,
  }));
  const chromeOpt = cfg.chrome > 0;
  const trimMat = chromeOpt ? M.chrome : M.aluPlain;
  const acc = ACCENTS[cfg.accent || 0] || ACCENTS[0];
  const accentMat = acc.chrome ? M.chrome : solid(acc.color, acc.metal ?? 0.3, 0.32);
  const un = cfg.under || 0;
  const frameMat = un === 1 || un === 2 || un === 5 ? solid(0x9a0c10, 0.35, 0.45) : M.darkMetal;
  const tankMat = un === 3 || un === 5 ? solid(0xb00c10, 0.4, 0.35) : un === 4 ? solid(0x1646a6, 0.4, 0.35) : M.aluPlain;
  const wl = cfg.wheel || 0;
  const rimMat = wl === 1 ? M.chrome : wl === 2 ? solid(0xb00c12, 0.4, 0.3) : wl === 3 ? solid(0xc89a34, 0.9, 0.25) : wl === 4 ? solid(0x101012, 0.5, 0.4) : wl === 5 ? solid(0xf0f0ec, 0.3, 0.3) : chromeOpt ? M.chrome : M.steelWheel;
  const capOn = chromeOpt || wl === 1 || wl === 3;

  const tmpGeos = [];
  const uvPlaneTmp = (w, h) => { const g = uvPlane(w, h); tmpGeos.push(g); return g; };
  const cellTmp = (w, h, c) => { const g = cellPlane(w, h, c); tmpGeos.push(g); return g; };
  const darkTrim = chromeOpt ? M.chrome : M.blackPlastic;
  const tread = chromeOpt ? M.chromeUroko : M.aluPlain;
  const headMat = ownM(new THREE.MeshBasicMaterial({ color: 0x333333 }));
  const tailMat = ownM(new THREE.MeshBasicMaterial({ color: 0x220000 }));
  const fogMat = ownM(new THREE.MeshBasicMaterial({ color: 0x332200 }));
  const lensAmber = ownM(new THREE.MeshStandardMaterial({ color: 0x7a3600, emissive: 0x3a1600, roughness: 0.25, metalness: 0.1 }));
  const lensWhite = ownM(new THREE.MeshStandardMaterial({ color: 0xd8d8d0, emissive: 0x202020, roughness: 0.2, metalness: 0.1 }));
  const reflMat = ownM(new THREE.MeshStandardMaterial({ color: 0x600000, emissive: 0x300000, roughness: 0.3 }));
  const plateTex = ownT(T.makePlateTexture(plate));
  const plateMat = ownM(new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.4, emissive: 0xffffff, emissiveMap: plateTex, emissiveIntensity: 0.15 }));
  const andonMats = [];
  const addTmp = (g, m, mm) => { bag.add(g, m, mm); g.dispose(); };
  const B = (mat, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) => bag.add(G.box, mat, mtx(x, y, z, sx, sy, sz, rx, ry, rz));
  const Pl = (mat, x, y, z, w, h, rx = 0, ry = 0, rz = 0) => bag.add(G.plane, mat, mtx(x, y, z, w, h, 1, rx, ry, rz));

  // 荷台・足まわりの組み立てに渡す道具
  const ctx = {
    THREE, cfg, L, k, C, G, M, assets, name, art: cfg.boxArt || 0, chromeOpt,
    MC, LC, rainbowBand, andonMats,
    mats: { paint: paintMat, trim: trimMat, fender: chromeOpt ? M.chrome : M.blackPlastic, frame: frameMat, tank: tankMat, accent: accentMat, deck: solid(0x4a3c2e, 0.05, 0.85), checker: M.checker, lattice: M.lattice, tail: tailMat, lensWhite, refl: reflMat, plate: plateMat },
    xf, mtx, rodM: rodMtx, add: (g, mat, m) => bag.add(g, mat, m), B, P: Pl,
    tmp: addTmp, keep: (g) => tmpGeos.push(g), uvPlaneTmp, cellTmp,
    addMarker, panelGlow, lamp: addLamp, glowMat, lampMat, solid, ownT, ownM,
    skyMat: () => M.skyBox,
  };

  // ---- シャシー（キャブや荷台の隙間から覗く骨組み）----
  buildChassis(ctx);

  // ---- キャブ：グリル面の下半分と、窓から上を絞って前に寝かせた上半分 ----
  xf('cab');
  bag.add(shell.lower, paintMat);
  bag.add(shell.upper, paintMat);
  // 車体の下まわり：メッキ仕様では鏡面ステンレスで囲う
  bag.add(G.cabSkirt, chromeOpt ? M.chrome : paintMat);
  bag.add(G.wellLiner, M.wellLiner, mtx(0, 0.52, -4.6));
  for (const s of [-1, 1]) bag.add(G.archLip, darkTrim, mtx(s * (CAB.hw + 0.006), 0.52, -4.6));
  // フロントガラス：黒い縁取りの広い2枚窓
  const [, wy0, , wy1] = C.ws;
  const wh = wy1 - wy0, wy = wy0 + (wh - 0.08) / 2, wc = Math.cos(C.rake);
  const wsM = (x, y, sx, sy, sz, off = 0, rz = 0) => wsMtxV(C, x, y, sx, sy, sz, off, rz);
  bag.add(G.plane, M.blackPlastic, wsM(0, wy, 2.12, (wh - 0.08) / wc, 1, 0.004));
  bag.add(G.plane, M.glassDark, wsM(0, wy, 2.02, wh, 1, 0.008));
  bag.add(G.box, M.blackPlastic, wsM(0, wy, 0.05, (wh - 0.14) / wc, 0.02, 0.012));
  if (chromeOpt) {
    for (const y of [wy - (wh - 0.09) / 2, wy + (wh - 0.09) / 2]) bag.add(G.box, M.chrome, wsM(0, y, 2.14, 0.03, 0.02, 0.008));
    for (const s of [-1, 1]) bag.add(G.box, M.chrome, wsM(s * 1.065, wy, 0.03, (wh - 0.06) / wc, 0.02, 0.008));
  }
  for (const s of [-1, 1]) bag.add(G.box, M.blackPlastic, wsM(s * 0.5 - 0.05, wy0 + 0.1, 0.86, 0.025, 0.02, 0.016, s * 0.14));

  // ---- 前面：窓下の銀の帯、グリル、灯体 ----
  const FZ = CAB.front;
  const ml = cfg.markers || 0;
  const faceLit = ml >= 2;
  const pinMain = paintIdx === 4 ? M.pinRed : M.pinGold;
  const pinSub = paintIdx === 2 ? M.pinGold : M.pinRed;
  const bandY = C.belt - 0.08;
  B(trimMat, 0, bandY, FZ - 0.04, 2.46, 0.14, 0.1);
  B(M.blackPlastic, 0, bandY, FZ - 0.092, 2.32, 0.05, 0.008);
  if (faceLit) {
    B(glowMat(LC.white, 2.4), 0, bandY, FZ - 0.097, 2.28, 0.036, 0.006);
    for (const x of [-0.8, 0, 0.8]) panelGlow(x, bandY, FZ - 0.12, LC.white, 0.9);
  }
  const gr = cfg.grille || 0;
  if (gr === 0 || gr === 3) {
    // 大きな逆台形の彫りの深いグリルとV形の中央飾り（黒V顔は枠も黒）
    const black = gr === 3;
    bag.add(G.trapInner, M.blackPlastic, mtx(0, 0, FZ - 0.004));
    bag.add(G.trapFrame, black ? M.blackPlastic : trimMat, mtx(0, 0, FZ - 0.08));
    if (faceLit) {
      bag.add(G.trapInner, lampMat(assets.tex.lampRound, LC.white, 1.7), mtx(0, 0, FZ - 0.06));
      for (const [x, y] of [[-0.62, 1.82], [0.62, 1.82], [0, 1.88], [-0.4, 1.5], [0.4, 1.5]]) panelGlow(x, y, FZ - 0.1, LC.white, 0.75);
    } else {
      for (let i = 0; i < 8; i++) {
        const y = 1.42 + i * 0.064;
        B(chromeOpt && !black ? M.chrome : M.darkMetal, 0, y, FZ - 0.05, 2 * (grilleHW(y) - 0.11), 0.024, 0.06, -0.55);
      }
    }
    bag.add(G.vFrame, black ? M.blackPlastic : faceLit || chromeOpt ? M.chrome : M.aluPlain, mtx(0, 0, FZ - 0.17));
    bag.add(G.vInner, faceLit ? lampMat(assets.tex.lampRainbow, [1, 1, 1], 1.9) : M.blackPlastic, mtx(0, 0, FZ - 0.15));
    if (faceLit) panelGlow(0, 1.6, FZ - 0.2, [1, 0.6, 0.6], 0.8);
  } else if (gr === 1 || gr === 6) {
    // 横桟：昭和の四角いグリル／平たい長方形の横桟
    const wide = gr === 6;
    const hwG = wide ? 0.8 : 0.82, y0 = wide ? 1.56 : 1.3, y1 = wide ? 1.86 : 1.98, yc = (y0 + y1) / 2;
    B(M.blackPlastic, 0, yc, FZ - 0.01, 2 * hwG, y1 - y0, 0.02);
    if (faceLit) Pl(lampMat(assets.tex.lampRound, LC.white, 1.6), 0, yc, FZ - 0.024, 2 * hwG - 0.08, y1 - y0 - 0.06, 0, PI);
    for (const y of [y0, y1]) B(trimMat, 0, y, FZ - 0.06, 2 * hwG + 0.1, 0.06, 0.12);
    for (const s of [-1, 1]) B(trimMat, s * (hwG + 0.02), yc, FZ - 0.06, 0.06, y1 - y0 + 0.06, 0.12);
    const n = wide ? 3 : 7;
    for (let i = 1; i <= n; i++) B(chromeOpt || wide ? M.chrome : trimMat, 0, y0 + (i / (n + 1)) * (y1 - y0), FZ - 0.07, 2 * hwG, wide ? 0.05 : 0.035, 0.05);
    if (!wide) B(M.chrome, 0, yc, FZ - 0.1, 0.24, 0.16, 0.04);
    if (faceLit) for (const x of [-0.5, 0, 0.5]) panelGlow(x, yc, FZ - 0.12, LC.white, 0.75);
  } else if (gr === 2) {
    // 鏡面の顔：格子の金網を鏡面の厚い枠で囲う
    const y0 = 1.26, y1 = 2.0, yc = (y0 + y1) / 2;
    B(M.chrome, 0, yc, FZ - 0.03, 2.3, y1 - y0 + 0.1, 0.06);
    Pl(faceLit ? lampMat(assets.tex.lampSq, LC.white, 1.6) : M.blackPlastic, 0, yc, FZ - 0.062, 1.86, y1 - y0 - 0.1, 0, PI);
    Pl(M.latticeCut, 0, yc, FZ - 0.08, 1.86, y1 - y0 - 0.1, 0, PI);
    for (const y of [y0 + 0.02, y1 - 0.02]) B(M.chrome, 0, y, FZ - 0.1, 2.0, 0.07, 0.1);
    for (const s of [-1, 1]) B(M.chrome, s * 0.96, yc, FZ - 0.1, 0.08, y1 - y0, 0.1);
    if (faceLit) for (const x of [-0.6, 0, 0.6]) panelGlow(x, yc, FZ - 0.14, LC.white, 0.8);
  } else if (gr === 4) {
    // 欧州型：大きな黒い格子と横のルーバー、上に細い鏡面
    const y0 = 1.32, y1 = Math.min(2.06, C.belt - 0.2), yc = (y0 + y1) / 2;
    B(M.blackPlastic, 0, yc, FZ - 0.02, 1.9, y1 - y0, 0.04);
    for (let y = y0 + 0.08; y < y1 - 0.04; y += 0.09) B(M.darkMetal, 0, y, FZ - 0.045, 1.84, 0.035, 0.03);
    B(chromeOpt ? M.chrome : trimMat, 0, y1 + 0.02, FZ - 0.05, 1.92, 0.04, 0.05);
    if (faceLit) { Pl(lampMat(assets.tex.lampSq, LC.white, 1.3), 0, yc, FZ - 0.042, 1.8, y1 - y0 - 0.1, 0, PI); panelGlow(0, yc, FZ - 0.1, LC.white, 0.9); }
  } else if (gr === 5) {
    // 六角グリル
    bag.add(G.hexInner, faceLit ? lampMat(assets.tex.lampRound, LC.white, 1.6) : M.blackPlastic, mtx(0, 0, FZ - 0.01));
    bag.add(G.hexFrame, trimMat, mtx(0, 0, FZ - 0.08));
    for (let i = 0; i < 6; i++) B(chromeOpt ? M.chrome : M.darkMetal, 0, 1.4 + i * 0.1, FZ - 0.05, 1.5 - Math.abs(i - 2.5) * 0.18, 0.03, 0.05);
    if (faceLit) for (const x of [-0.5, 0, 0.5]) panelGlow(x, 1.64, FZ - 0.12, LC.white, 0.8);
  } else if (gr === 7) {
    // 純正に近い黒い横長グリル：灯体の間を黒い横桟で埋め、上に細い黒の帯
    const hwG = 0.6, y0 = 1.3, y1 = 1.8, yc = (y0 + y1) / 2;
    B(M.blackPlastic, 0, yc, FZ - 0.012, 2 * hwG, y1 - y0, 0.024);
    if (faceLit) Pl(lampMat(assets.tex.lampRound, LC.white, 1.5), 0, yc, FZ - 0.026, 2 * hwG - 0.06, y1 - y0 - 0.06, 0, PI);
    for (let i = 1; i <= 5; i++) B(M.darkMetal, 0, y0 + (i / 6) * (y1 - y0), FZ - 0.04, 2 * hwG - 0.04, 0.032, 0.03);
    for (const s of [-1, 1]) B(M.blackPlastic, s * (hwG + 0.01), yc, FZ - 0.035, 0.04, y1 - y0 + 0.04, 0.05);
    B(M.blackPlastic, 0, 1.9, FZ - 0.02, 2.0, 0.07, 0.03);
    if (faceLit) for (const x of [-0.35, 0.35]) panelGlow(x, yc, FZ - 0.1, LC.white, 0.7);
  }
  // 灯体：角目・丸4灯・縦角目・小角目・幅広角目
  const hd = cfg.head || 0;
  const headBase = chromeOpt ? M.chrome : M.blackPlastic;
  for (const s of [-1, 1]) {
    if (hd === 0 || hd === 1) {
      bag.add(G.headBox, headBase, mtx(s * 1.0, 1.43, FZ - 0.05));
      B(M.blackPlastic, s * 1.0, 1.43, FZ - 0.102, 0.46, 0.21, 0.006);
      for (const x of [0.885, 1.115]) {
        if (hd === 0) {
          B(M.chrome, s * x, 1.43, FZ - 0.107, 0.205, 0.175, 0.006);
          B(headMat, s * x, 1.43, FZ - 0.112, 0.18, 0.15, 0.006);
        } else {
          bag.add(G.bezel, M.chrome, mtx(s * x, 1.43, FZ - 0.108, 0.17, 0.17, 0.12));
          bag.add(G.lens, headMat, mtx(s * x, 1.43, FZ - 0.11, 0.16, 0.16, 0.01));
        }
        addLamp(s * x, 1.43, FZ - 0.17, 'head');
      }
    } else if (hd === 2) {
      B(headBase, s * 1.02, 1.5, FZ - 0.05, 0.28, 0.48, 0.1);
      for (const y of [1.39, 1.61]) {
        B(M.chrome, s * 1.02, y, FZ - 0.102, 0.22, 0.19, 0.006);
        B(headMat, s * 1.02, y, FZ - 0.108, 0.19, 0.16, 0.006);
        addLamp(s * 1.02, y, FZ - 0.17, 'head');
      }
    } else if (hd === 3) {
      B(headBase, s * 1.0, 1.43, FZ - 0.045, 0.32, 0.24, 0.08);
      B(M.chrome, s * 1.0, 1.43, FZ - 0.088, 0.26, 0.19, 0.006);
      B(headMat, s * 1.0, 1.43, FZ - 0.094, 0.23, 0.16, 0.006);
      addLamp(s * 1.0, 1.43, FZ - 0.17, 'head');
    } else {
      B(headBase, s * 0.95, 1.42, FZ - 0.045, 0.66, 0.2, 0.08);
      B(M.chrome, s * 0.95, 1.42, FZ - 0.088, 0.6, 0.15, 0.006);
      B(headMat, s * 0.95, 1.42, FZ - 0.094, 0.56, 0.12, 0.006);
      for (const x of [0.78, 1.12]) addLamp(s * x, 1.42, FZ - 0.17, 'head');
    }
    // ウインカーと車幅灯
    const ty = hd === 2 ? 1.87 : 1.69;
    bag.add(G.turnBase, headBase, mtx(s * 1.06, ty, FZ - 0.025, 0.85, 1, 1));
    B(lensAmber, s * 0.99, ty, FZ - 0.054, 0.13, 0.09, 0.01);
    addMarker(s * 1.14, ty, FZ - 0.07, MC.amber, { deco: false, base: true, turn: s, rim: 'z', sz: 0.85 });
    addMarker(s * 1.262, 1.55, -5.55, MC.amber, { deco: false, turn: s, rim: 'x', sz: 0.85 }); // サイドウインカー
  }
  if (chromeOpt) bag.add(uvPlaneTmp(2.2, 0.08), M.chromeUroko, mtx(0, 1.205, FZ - 0.004, 1, 1, 1, 0, PI));
  else B(M.aluPlain, 0, 1.215, FZ - 0.008, 2.1, 0.012, 0.02);

  // ---- キャブの横：窓・ドアの合わせ目・取っ手・ステップ ----
  const doorTex = ownT(T.makeDoorLetteringTexture(name));
  const doorMat = ownM(new THREE.MeshStandardMaterial({ map: doorTex, transparent: true, alphaTest: 0.35, metalness: 0.55, roughness: 0.3, envMap: assets.env, envMapIntensity: 0.9 }));
  const side = (s, y, z, sx, sy, sz, off = 0, plane = false) => cabSideMtxV(C, s, y, z, sx, sy, sz, off, plane);
  const sy0 = C.belt + 0.05, sy1 = Math.min(wy1, C.top - 0.22) - 0.09, syc = (sy0 + sy1) / 2, sh = sy1 - sy0;
  const belt = C.belt;
  for (const s of [-1, 1]) {
    bag.add(G.plane, M.blackPlastic, side(s, syc, -5.05, 1.24, sh, 1, 0.003, true));
    bag.add(G.plane, M.glassDark, side(s, syc, -5.05, 1.16, sh - 0.08, 1, 0.006, true));
    bag.add(G.box, M.blackPlastic, side(s, syc, -5.4, 0.02, sh - 0.08, 0.035, 0.008));
    if (!C.showa) {
      // 後ろの小窓（前の窓より短い）
      bag.add(G.plane, M.blackPlastic, side(s, syc + 0.03, -3.98, 0.42, sh - 0.2, 1, 0.003, true));
      bag.add(G.plane, M.glassDark, side(s, syc + 0.03, -3.98, 0.36, sh - 0.27, 1, 0.006, true));
    }
    if (chromeOpt) {
      for (const y of [sy0 - 0.015, sy1 + 0.015]) bag.add(G.box, M.chrome, side(s, y, -5.05, 0.025, 0.065, 1.32, 0.01));
      for (const z of [-5.69, -4.41]) bag.add(G.box, M.chrome, side(s, syc, z, 0.025, sh + 0.09, 0.065, 0.01));
      for (const z of [-5.7, -4.38]) B(M.chrome, s * (CAB.hw + 0.008), (1.22 + belt) / 2, z, 0.014, belt - 1.22, 0.06);
      B(M.chrome, s * (CAB.hw + 0.008), 1.26, -5.04, 0.014, 0.07, 1.38);
    }
    bag.add(G.box, trimMat, side(s, sy1 + 0.08, -4.95, 0.035, 0.03, 1.55, 0.012)); // 雨どい
    for (const z of [-5.72, -4.36]) {
      B(M.blackPlastic, s * (CAB.hw + 0.001), (1.19 + belt) / 2, z, 0.01, belt - 1.2, 0.012);
      bag.add(G.box, M.blackPlastic, side(s, syc + 0.02, z, 0.01, sh + 0.12, 0.012, 0.001));
    }
    B(pinMain, s * 1.249, belt - 0.23, -4.79, 0.012, 0.05, 2.06);
    B(pinSub, s * 1.249, belt - 0.305, -4.79, 0.012, 0.022, 2.06);
    Pl(doorMat, s * 1.257, 1.5, -5.03, 1.12, 0.42, 0, s * PI / 2);
    B(M.blackPlastic, s * 1.246, belt - 0.15, -4.56, 0.01, 0.08, 0.26);
    B(trimMat, s * 1.258, belt - 0.15, -4.56, 0.025, 0.035, 0.22); // ドアハンドル
    bag.add(G.cyl, trimMat, rodMtx([s * 1.3, 1.42, -4.22], [s * 1.3, 2.08, -4.22], 0.018)); // 乗降グリップ
    for (const y of [1.45, 2.05]) B(trimMat, s * 1.272, y, -4.22, 0.06, 0.03, 0.03);
    // 二段ステップ
    B(tread, s * 1.2, 0.93, -3.86, 0.16, 0.03, 0.36);
    B(M.blackPlastic, s * 1.13, 0.6, -3.86, 0.26, 0.045, 0.4);
    B(tread, s * 1.14, 0.627, -3.86, 0.23, 0.012, 0.37);
    for (const z of [-4.05, -3.67]) B(M.blackPlastic, s * 1.12, 0.74, z, 0.22, 0.28, 0.025);
  }

  // ---- 塗り分け（差し色）----
  buildLivery();
  function buildLivery() {
    const lv = cfg.livery || 0;
    if (!lv) return;
    const am = accentMat, wm = solid(0xf2f2ee, 0.25, 0.3);
    const sp = (s, y, z, w, h, mat = am, rz = 0) => bag.add(G.plane, mat, mtx(s * (CAB.hw + 0.004), y, z, w, h, 1, 0, s * PI / 2, rz));
    const fp = (x, y, w, h, mat = am, rz = 0) => bag.add(G.plane, mat, mtx(x, y, FZ - 0.006, w, h, 1, 0, PI, rz));
    const zc = (CAB.front + CAB.back) / 2, cl = CAB.back - CAB.front - 0.06;
    for (const s of [-1, 1]) {
      if (lv === 1) {
        sp(s, 1.72, zc, 2.2, 0.12, am, -s * 0.33);
        sp(s, 1.88, zc + 0.05, 2.1, 0.05, wm, -s * 0.33);
      } else if (lv === 2) {
        sp(s, 1.76, zc, cl, 0.05); sp(s, 1.68, zc, cl, 0.025);
      } else if (lv === 3) {
        sp(s, 1.42, zc, cl, 0.3);
        for (let i = 0; i < 3; i++) sp(s, 1.78, -4.35 + i * 0.2, 0.62, 0.05, am, -s * 0.9);
      } else if (lv === 4) {
        for (let i = 0; i < 5; i++) sp(s, 1.66, -5.55 + i * 0.36, 0.86, 0.1, am, s * 0.9);
      } else if (lv === 12) {
        const red = solid(0xb00c12, 0.3, 0.32), blue = solid(0x1a4cb8, 0.3, 0.32);
        for (let i = 0; i < 6; i++) sp(s, 1.66, -5.6 + i * 0.3, 0.9, 0.11, i % 2 ? blue : red, s * 0.9);
      } else if (lv === 5) {
        bag.add(G.zigBand, am, mtx(s * (CAB.hw + 0.004), 1.2, zc, cl, 0.3, 1, 0, s * PI / 2));
      } else if (lv === 6) {
        sp(s, 1.36, zc, cl, 0.3);
      } else if (lv === 7) {
        bag.add(G.plane, am, side(s, (sy1 + C.top) / 2 - 0.02, -4.75, 2.1, Math.max(0.05, C.top - sy1 - 0.1), 1, 0.006, true));
      } else if (lv === 9) {
        sp(s, belt - 0.12, zc, cl, 0.14);
      } else if (lv === 10) {
        sp(s, 1.62, zc, cl, 0.035);
      } else if (lv === 11) {
        bag.add(G.plane, M.chrome, mtx(s * (CAB.hw + 0.003), 1.66, -5.0, 0.7, 0.7, 1, 0, s * PI / 2, PI / 4));
        bag.add(G.plane, acc.chrome ? paintMat : am, mtx(s * (CAB.hw + 0.005), 1.66, -5.0, 0.6, 0.6, 1, 0, s * PI / 2, PI / 4));
        bag.add(G.plane, M.chrome, mtx(s * (CAB.hw + 0.007), 1.66, -5.0, 0.3, 0.3, 1, 0, s * PI / 2, PI / 4));
      }
    }
    if (lv === 1) for (const s of [-1, 1]) fp(s * 0.62, 1.74, 1.5, 0.11, am, -s * 0.5);
    else if (lv === 5) bag.add(G.zigBand, am, mtx(0, 1.18, FZ - 0.006, 2.44, 0.2, 1, 0, PI));
    else if (lv === 6) fp(0, 1.25, 2.44, 0.1);
    else if (lv === 7) B(am, 0, C.top + 0.006, (C.roofF + CAB.back) / 2 - 0.05, 2 * C.uw * (1 - C.tk) - 0.04, 0.012, CAB.back - C.roofF - 0.1);
    else if (lv === 8) fp(0, (1.2 + belt) / 2, 2.42, belt - 1.24, M.blackPlastic);
    else if (lv === 9) fp(0, belt - 0.12, 2.44, 0.14);
  }

  // ---- ミラー：窓の両脇に張り出す枠（大型角・純正・細い菱・金縁・巨大）----
  xf('visor');
  const mi = cfg.mirror || 0;
  for (const s of [-1, 1]) {
    if (mi === 1) {
      bag.add(G.cyl, M.blackPlastic, rodMtx([s * 1.24, 2.45, -5.62], [s * 1.5, 2.5, -5.78], 0.02));
      bag.add(G.cyl, M.blackPlastic, rodMtx([s * 1.24, 2.05, -5.7], [s * 1.5, 2.28, -5.8], 0.018));
      bag.add(G.mirrorHead, M.blackPlastic, mtx(s * 1.52, 2.5, -5.8, 0.85, 0.75, 1));
      Pl(M.chrome, s * 1.52, 2.5, -5.843, 0.18, 0.32);
      bag.add(G.mirrorHead, M.blackPlastic, mtx(s * 1.42, 2.02, -5.86, 0.7, 0.36, 1));
      continue;
    }
    if (mi === 2) {
      // 細い菱形の枠と、縦長のミラー
      const mm = chromeOpt ? M.chrome : M.aluPlain, t = 0.022;
      const P = [[s * 1.15, 3.02, -5.74], [s * 1.58, 3.2, -5.98], [s * 1.86, 2.55, -6.04], [s * 1.58, 1.92, -5.98], [s * 1.22, 1.98, -5.9]];
      for (let i = 0; i < P.length - 1; i++) bag.add(G.cyl, mm, rodMtx(P[i], P[i + 1], t));
      bag.add(G.cyl, mm, rodMtx(P[1], P[3], t * 0.8));
      bag.add(G.cyl, mm, rodMtx([s * 1.3, 2.55, -5.8], P[2], t * 0.8));
      bag.add(G.mirrorHead2, M.blackPlastic, mtx(s * 1.6, 2.55, -6.0, 0.8, 1.0, 1));
      Pl(M.chrome, s * 1.6, 2.55, -5.953, 0.21, 0.52);
      continue;
    }
    // 角断面の枠（斜めの支え付き）と大きな角形ミラー。金縁は枠を金に、巨大枠はひと回り大きく
    const big = mi === 4;
    const mm = mi === 3 ? solid(0xd8a838, 0.95, 0.22) : chromeOpt ? M.chrome : M.blackPlastic;
    const mt = big ? 0.09 : chromeOpt || mi === 3 ? 0.075 : 0.055;
    const xo = big ? 1.98 : 1.74, yt = big ? 3.3 : 3.1, yb = big ? 1.76 : 1.95, hs = big ? 1.3 : 1;
    const fr = [[s * 1.15, yt, -5.74], [s * (xo - 0.14), yt + 0.02, -5.98], [s * xo, yt - 0.12, -6.02], [s * xo, yb + 0.11, -6.02], [s * (xo - 0.12), yb, -5.98], [s * 1.25, yb, -5.9]];
    for (let i = 0; i < fr.length - 1; i++) bag.add(G.box, mm, rodMtx(fr[i], fr[i + 1], mt / 2));
    for (let i = 1; i < fr.length - 1; i++) B(mm, fr[i][0], fr[i][1], fr[i][2], mt * 1.2, mt * 1.2, mt * 1.2);
    for (const i of [0, fr.length - 1]) B(M.blackPlastic, fr[i][0], fr[i][1], fr[i][2], 0.06, 0.12, 0.15);
    bag.add(G.box, mm, rodMtx([s * 1.25, 2.32, -5.55], [s * xo, 2.62, -6.02], mt * 0.32));
    const mx = s * (xo - 0.14);
    bag.add(G.mirrorHead2, mi === 3 ? mm : M.blackPlastic, mtx(mx, 2.55 + (hs - 1) * 0.2, -6.0, hs, hs, 1));
    Pl(M.chrome, mx, 2.55 + (hs - 1) * 0.2, -5.953, 0.27 * hs, 0.52 * hs);
    bag.add(G.mirrorHead, M.blackPlastic, mtx(mx, 2.16 - (hs - 1) * 0.3, -6.0, 0.8 * hs, 0.36 * hs, 1));
  }
  // 窓の上の小さなひさし（車体色。バイザーを付けると隠れるので付けない）
  if (!cfg.visor) addTmp(tiltX(planSlab([[-1.12, -5.7], [1.12, -5.7], [1.1, -5.9], [1.02, -5.95], [-1.02, -5.95], [-1.1, -5.9]], 3.16, 0.05, 0.015), -0.05, 3.18, -5.7), paintMat);

  // ---- 屋根の前のマーカー台と、天窓 ----
  xf('roof');
  B(M.blackPlastic, 0, 3.33, -5.72, 1.95, 0.06, 0.1);
  for (const x of [-0.9, 0, 0.9]) addMarker(x, 3.4, -5.74, MC.amber, { deco: false, base: true });
  xf('cab');
  B(M.blackPlastic, 0, C.top + 0.015, -3.98, 0.72, 0.04, 0.5);
  B(M.glassDark, 0, C.top + 0.03, -3.98, 0.62, 0.02, 0.4);

  // ---- キャブ内装（運転席視点用）----
  const inner0 = new MergeBag();
  const inner = { add: (g, m, mm) => inner0.add(g, m, withXF(mm)) };
  const ceil = wy1 - 0.01;
  inner.add(G.box, M.interior, mtx(0, 2.0, -5.6, 2.3, 0.32, 0.62));
  inner.add(G.box, M.interior, mtx(0.6, 2.2, -5.5, 0.6, 0.12, 0.3));
  inner.add(G.box, M.interior, mtx(0, ceil, -5.52, 2.16, 0.16, 0.34));
  for (const s of [-1, 1]) {
    inner.add(G.box, M.interior, mtx(s * 1.07, wy, wsZv(C, wy) + 0.07, 0.1, (wh - 0.08) / wc, 0.08, C.rake));
    inner.add(G.plane, M.interior, mtx(s * 1.18, 1.75, -4.98, 1.84, 1.2, 1, 0, -s * PI / 2));
    inner.add(G.box, M.interior, mtx(s * 1.09, ceil, -4.95, 0.08, 0.26, 1.6));
    inner.add(G.box, M.interior, mtx(s * 1.1, syc, -4.42, 0.08, sh + 0.04, 0.12));
    inner.add(G.box, M.seat, mtx(s * 0.6, 1.75, -4.45, 0.6, 0.18, 0.55));
    inner.add(G.box, M.seat, mtx(s * 0.6, 2.25, -4.15, 0.58, 0.85, 0.15, -0.15));
  }
  inner.add(G.plane, M.interior, mtx(0, (1.2 + C.top) / 2, -3.7, 2.3, C.top - 1.2, 1, 0, PI));
  inner.add(G.cyl, M.blackPlastic, mtx(0.6, 2.05, -5.25, 0.07, 0.6, 0.07, -0.9));
  if (showroom) inner.add(G.plane, M.interior, mtx(0, C.top - 0.13, -4.68, 2.25, 2.0, 1, PI / 2));
  const it = cfg.interior || 0;
  if (it > 0) {
    const curtain = it === 1 ? M.curtain : it === 2 ? ownM(new THREE.MeshStandardMaterial({ color: 0xd08a28, roughness: 0.7, side: THREE.DoubleSide, emissive: 0x3a1a00, emissiveIntensity: 0.6 }))
      : it === 3 ? ownM(new THREE.MeshStandardMaterial({ color: 0x18224e, roughness: 0.7, side: THREE.DoubleSide, emissive: 0x060a20, emissiveIntensity: 0.6 }))
        : ownM(new THREE.MeshStandardMaterial({ color: 0x8a0c18, map: assets.tex.lattice, roughness: 0.6, side: THREE.DoubleSide, emissive: 0x200004, emissiveIntensity: 0.5 }));
    inner.add(G.plane, curtain, mtx(0, ceil - 0.18, -5.74, 2.1, 0.24, 1));
    for (const s of [-1, 1]) {
      inner.add(G.plane, curtain, mtx(s * 1.02, wy, -5.72, 0.2, 0.9, 1));
      inner.add(G.plane, curtain, mtx(s * 1.11, ceil - 0.17, -5.05, 1.1, 0.25, 1, 0, -s * PI / 2));
    }
    if (it === 4) inner.add(G.plane, curtain, mtx(0, 2.25, -3.72, 2.2, 1.8, 1, 0, PI));
    // シャンデリア
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * PI * 2;
      addMarker(Math.cos(a) * 0.11, ceil - 0.25 + (i % 2) * 0.05, -4.9 + Math.sin(a) * 0.11, i % 2 ? MC.white : it === 3 ? MC.cyan : MC.pink, { phase: i / 7, inner: true });
    }
    addMarker(0, ceil - 0.32, -4.9, MC.white, { inner: true });
    inner.add(G.cyl, M.chrome, mtx(0, ceil - 0.09, -4.9, 0.02, 0.22, 0.02));
  }
  inner0.build(body, owned.geos);
  // ハンドル
  const wheelGeo = new THREE.TorusGeometry(0.23, 0.024, 8, 28);
  owned.geos.push(wheelGeo);
  const steerWheel = new THREE.Mesh(wheelGeo, M.blackPlastic);
  xp(0.6, 2.22, -5.05);
  steerWheel.position.copy(_w);
  steerWheel.scale.setScalar(k);
  steerWheel.rotation.set(-0.95, 0, 0, 'YXZ');
  const spoke = new THREE.Mesh(G.box, M.blackPlastic);
  spoke.scale.set(0.44, 0.03, 0.02);
  steerWheel.add(spoke);
  body.add(steerWheel);

  // ---- 荷台・後ろ姿・キャブの後ろの飾り・箱のマーカー ----
  const info = buildCargo(ctx);
  buildRear(ctx, info);
  buildCabBack(ctx, info);
  buildBodyMarkers(ctx, info);
  if (cfg.livery === 10 && info.kind !== 'none') {
    // 細い線は荷台の横まで通す
    xf('body');
    const y = info.box ? info.floor + 0.34 : (info.sideTop ?? info.floor) - 0.08;
    for (const s of [-1, 1]) B(accentMat, s * (1.245 + 0.03), y, (info.F + info.R) / 2, 0.01, 0.05, info.R - info.F - 0.2);
  }
  buildSides(ctx);

  // ---- 前バンパー ----
  xf('cab');
  B(M.blackPlastic, 0, 1.06, -5.9, 2.3, 0.2, 0.06);
  const bl = cfg.bumper || 0;
  let bumperFront, plateY, plateZ;
  const PINKW = [1, 0.72, 0.86], BLUEW = [0.36, 0.56, 1];
  // 角型バンパーの正面：上縁のハイライトと段、中央の額、内側の横長の角灯（上＝桃白、下＝霧灯）、両端の縦長の白い角灯、最下段の琥珀の連灯
  const bumperFace = (F, hwF, y0, y1, ends, nAmber, upCol = PINKW) => {
    const yc = (y0 + y1) / 2;
    B(M.chrome, 0, y1 - 0.025, F - 0.012, 2 * hwF + 0.02, 0.05, 0.05);
    B(M.blackPlastic, 0, y1 - 0.085, F - 0.002, 2 * hwF - 0.04, 0.022, 0.006);
    B(M.chrome, 0, yc + 0.01, F - 0.015, 0.62, 0.36, 0.03);
    B(M.blackPlastic, 0, yc + 0.01, F - 0.031, 0.52, 0.28, 0.004);
    const wx = 0.37, wr = ends ? hwF - 0.3 : hwF - 0.08, ww = wr - wx, wcx = wx + ww / 2;
    for (const s of [-1, 1]) {
      B(M.blackPlastic, s * wcx, yc + 0.11, F - 0.003, ww + 0.04, 0.18, 0.008);
      bag.add(cellTmp(ww, 0.14, 0.07), lampMat(assets.tex.lampSq, upCol, 1.6), mtx(s * wcx, yc + 0.11, F - 0.009, 1, 1, 1, 0, PI));
      panelGlow(s * wcx, yc + 0.11, F - 0.06, upCol, 0.8);
      B(M.blackPlastic, s * wcx, yc - 0.11, F - 0.003, ww + 0.04, 0.16, 0.008);
      B(M.chrome, s * wcx, yc - 0.11, F - 0.009, ww, 0.12, 0.006);
      B(fogMat, s * wcx, yc - 0.11, F - 0.013, ww - 0.04, 0.08, 0.006);
      addLamp(s * wcx, yc - 0.11, F - 0.08, 'fog');
      if (ends) {
        const ex = s * (hwF - 0.14), eh = y1 - y0 - 0.26;
        B(M.blackPlastic, ex, yc, F - 0.003, 0.22, eh + 0.06, 0.008);
        bag.add(cellTmp(0.18, eh, 0.09), lampMat(assets.tex.lampSq, LC.white, 1.6), mtx(ex, yc, F - 0.009, 1, 1, 1, 0, PI));
        panelGlow(ex, yc, F - 0.06, LC.white, 0.85);
      }
    }
    for (let i = 0; i < nAmber; i++) {
      const x = -(hwF - 0.1) + (i / (nAmber - 1)) * 2 * (hwF - 0.1);
      addMarker(x, y0 + 0.075, F - 0.012, MC.amber, { phase: i / nAmber, rim: 'z', sz: 0.65 });
    }
    plateY = yc + 0.01; plateZ = F - 0.035;
  };
  // 横に斜めに並ぶ弾丸形ランプ
  const bullets = (s, x, zs, ys) => zs.forEach((z, i) => {
    bag.add(G.bullet, M.chrome, mtx(s * x, ys[i], z));
    addMarker(s * x, ys[i], z - 0.012, LC.white, { phase: i / 3, sz: 0.55 });
  });
  // 幅いっぱいの低く厚い角型：袖を立ち上げ、正面に角灯を埋める
  const squareBumper = (slab, deck, upCol, ends) => {
    const F = -6.25;
    const P = [[-1.29, -5.93], [1.29, -5.93], [1.29, -6.17], [1.21, F], [-1.21, F], [-1.29, -6.17]];
    addTmp(planSlab(P, 0.4, 0.7, 0.03), slab);
    addTmp(planDeck(P.map(([x, z]) => [x * 0.97, z === F ? z + 0.03 : z]), 1.102), deck);
    addTmp(planSlab(P.map(([x, z]) => [x * 0.95, z === F ? z + 0.04 : z]), 0.33, 0.07, 0.012), M.blackPlastic);
    bumperFace(F, 1.21, 0.4, 1.1, ends, 12, upCol);
    return F;
  };
  if (bl === 0 || bl === 8) {
    addTmp(planSlab([[-1.25, -5.93], [1.25, -5.93], [1.25, -6.04], [1.18, -6.1], [-1.18, -6.1], [-1.25, -6.04]], 0.84, 0.2, 0.02), M.darkMetal);
    addTmp(planSlab([[-1.23, -5.93], [1.23, -5.93], [1.23, -6.08], [1.14, -6.16], [-1.14, -6.16], [-1.23, -6.08]], 0.62, 0.22, 0.02), M.darkMetal);
    B(M.aluPlain, 0, 1.04, -6.075, 2.2, 0.012, 0.035);
    B(M.aluPlain, 0, 0.843, -6.135, 2.1, 0.008, 0.04);
    for (const s of [-1, 1]) {
      B(M.blackPlastic, s * 0.92, 0.73, -6.158, 0.32, 0.11, 0.012);
      B(lensAmber, s * 0.92, 0.73, -6.166, 0.28, 0.075, 0.01);
    }
    bumperFront = -6.16; plateY = 0.73; plateZ = -6.172;
    if (bl === 8) {
      // グリルガード：差し色のパイプと菱の金網、上の丸4灯
      const gz = -6.4, pm = accentMat;
      for (const s of [-1, 1]) {
        bag.add(G.cylHi, pm, rodMtx([s * 0.55, 0.55, gz], [s * 0.55, 2.05, gz], 0.045));
        bag.add(G.cylHi, pm, rodMtx([s * 1.05, 2.05, gz], [s * 1.22, 2.05, -6.05], 0.04));
        bag.add(G.cylHi, pm, rodMtx([s * 0.55, 0.62, gz], [s * 1.0, 0.62, -6.2], 0.035));
        bag.add(G.cylHi, pm, rodMtx([s * 1.0, 0.62, -6.2], [s * 1.0, 0.62, -5.95], 0.035));
      }
      bag.add(G.cylHi, pm, rodMtx([-1.05, 2.05, gz], [1.05, 2.05, gz], 0.045));
      bag.add(G.cylHi, pm, rodMtx([-0.55, 1.25, gz], [0.55, 1.25, gz], 0.035));
      // 菱の金網は細いパイプで組む（透過テクスチャは遠目やスマホで消えるため）
      const X0 = -0.55, X1 = 0.55, Y0 = 0.62, Y1 = 2.05, sl = 1.3, run = (Y1 - Y0) / sl, mz = gz + 0.03;
      for (let c = X0 - run + 0.11; c < X1; c += 0.22) {
        for (const d of [1, -1]) {
          const x0 = d > 0 ? c : c + run, xa = Math.max(X0, Math.min(x0, x0 + d * run)), xb = Math.min(X1, Math.max(x0, x0 + d * run));
          if (xb - xa < 0.03) continue;
          const y = (x) => Y0 + d * sl * (x - x0);
          bag.add(G.cyl, M.chrome, rodMtx([xa, y(xa), mz], [xb, y(xb), mz], 0.012));
        }
      }
      for (const x of [-0.75, -0.3, 0.3, 0.75]) {
        bag.add(G.lampCup, M.chrome, mtx(x, 2.2, gz - 0.02, 1.2, 1.2, 1.2));
        addMarker(x, 2.2, gz - 0.08, MC.white, { phase: x, sz: 1.2 });
      }
      bumperFront = -6.62;
    }
  } else if (bl === 1) {
    // 低い角型のメッキバンパー（中ほどに段、小さな袖）
    const plan = (f, c) => [[-1.27, -5.93], [1.27, -5.93], [1.27, c], [1.2, f], [-1.2, f], [-1.27, c]];
    addTmp(planSlab(plan(-6.2, -6.12), 0.48, 0.58, 0.025), M.chrome);
    B(M.blackPlastic, 0, 0.77, -6.202, 2.3, 0.09, 0.008);
    addTmp(planDeck(plan(-6.17, -6.09).map(([x, z]) => [x * 0.97, z]), 1.062), M.chromeUroko);
    for (const s of [-1, 1]) B(M.chrome, s * 1.285, 1.17, -6.06, 0.06, 0.26, 0.24);
    [-1.05, -0.75, -0.45, 0.45, 0.75, 1.05].forEach((x, i) => addMarker(x, 0.77, -6.212, MC.amber, { phase: i / 6, rim: 'z', sz: 0.75 }));
    bumperFront = -6.22; plateY = 0.77; plateZ = -6.215;
  } else if (bl === 2 || bl === 6 || bl === 9) {
    squareBumper(M.chrome, M.chromeUroko, bl === 6 ? BLUEW : PINKW, bl !== 6);
    for (const s of [-1, 1]) {
      B(M.chrome, s * 1.285, 1.31, -6.1, 0.06, 0.46, 0.3);
      B(glowMat(LC.white, 2.2), s * 1.285, 1.31, -6.252, 0.035, 0.34, 0.006);
      panelGlow(s * 1.285, 1.31, -6.3, LC.white, 0.6);
      if (bl !== 6) bullets(s, 1.33, [-6.12, -6.02, -5.92], [0.62, 0.8, 0.98]);
      if (bl === 9) {
        // 角バンパーの左右から斜めに伸びる長い支柱（ミラー枠の下へ）
        bag.add(G.cylHi, M.chrome, rodMtx([s * 1.22, 1.1, -6.16], [s * 1.62, 1.98 + dyW, -5.98 + dzW], 0.035));
        B(M.chrome, s * 1.22, 1.1, -6.16, 0.1, 0.08, 0.1);
      }
    }
    bumperFront = -6.275;
  } else if (bl === 3) {
    // ロング角型：前の角を大きく落とし、角の面に縦長の白い角灯、後ろの角に高い袖
    const F = -6.98, hb = 1.36, hf = 1.0, cz = -6.55;
    const P = [[-hb, -5.95], [hb, -5.95], [hb, cz], [hf, F], [-hf, F], [-hb, cz]];
    addTmp(planSlab(P, 0.38, 0.76, 0.03), M.chrome);
    addTmp(planDeck(P.map(([x, z]) => [x * 0.97, z === F ? z + 0.03 : z]), 1.142), M.chromeUroko);
    addTmp(planSlab(P.map(([x, z]) => [x * 0.95, z === F ? z + 0.04 : z]), 0.31, 0.07, 0.012), M.blackPlastic);
    bumperFace(F, hf, 0.38, 1.14, false, 10);
    const ex = hb - hf, ez = cz - F, el = Math.hypot(ex, ez), nx = ez / el, nz = -ex / el;
    for (const s of [-1, 1]) {
      const ry = Math.atan2(s * nx, nz), mx = s * (hf + hb) / 2, mz = (F + cz) / 2;
      B(M.blackPlastic, mx + s * nx * 0.003, 0.76, mz + nz * 0.003, 0.28, 0.56, 0.008, 0, ry);
      bag.add(cellTmp(0.22, 0.5, 0.11), lampMat(assets.tex.lampSq, LC.white, 1.6), mtx(mx + s * nx * 0.009, 0.76, mz + nz * 0.009, 1, 1, 1, 0, ry));
      panelGlow(mx + s * nx * 0.06, 0.76, mz + nz * 0.06, LC.white, 0.85);
      for (const u of [0.2, 0.5, 0.8]) addMarker(s * (hf + ex * u + nx * 0.012), 0.455, F + ez * u + nz * 0.012, MC.amber, { phase: u, sz: 0.65 });
      B(M.chrome, s * 1.33, 1.38, -6.25, 0.06, 0.5, 0.5);
      B(glowMat(LC.white, 2.2), s * 1.33, 1.38, -6.502, 0.035, 0.38, 0.006);
      panelGlow(s * 1.33, 1.38, -6.55, LC.white, 0.6);
      bullets(s, 1.4, [-6.45, -6.3, -6.15], [0.6, 0.78, 0.96]);
    }
    bumperFront = -7.015;
  } else if (bl === 4) {
    // 船形：中央へ長く尖る傾いた舳先、縁の琥珀の連灯、弾丸2連
    const F = -7.2, P = [[-1.31, -5.93], [1.31, -5.93], [1.31, -6.42], [0.55, -7.02], [0, F], [-0.55, -7.02], [-1.31, -6.42]];
    addTmp(planSlab(P, 0.36, 0.74, 0.03), M.chrome);
    addTmp(planDeck(P.map(([x, z]) => [x * 0.97, z < -6.9 ? z + 0.03 : z]), 1.102), M.chromeUroko);
    addTmp(planSlab(P.map(([x, z]) => [x * 0.95, z < -6.9 ? z + 0.04 : z]), 0.29, 0.07, 0.012), M.blackPlastic);
    const edges = [[P[2], P[3]], [P[3], P[4]]];
    for (const s of [-1, 1]) {
      for (const [a, b] of edges) {
        const dx = b[0] - a[0], dz = b[1] - a[1], el = Math.hypot(dx, dz), nx = -dz / el, nz = dx / el;
        const ry = Math.atan2(s * nx, nz);
        const mx = s * (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        B(M.blackPlastic, mx + s * nx * 0.004, 0.78, mz + nz * 0.004, el * 0.8, 0.2, 0.008, 0, ry);
        bag.add(cellTmp(el * 0.76, 0.16, 0.08), lampMat(assets.tex.lampSq, PINKW, 1.6), mtx(mx + s * nx * 0.01, 0.78, mz + nz * 0.01, 1, 1, 1, 0, ry));
        panelGlow(mx + s * nx * 0.07, 0.78, mz + nz * 0.07, PINKW, 0.8);
        for (const u of [0.15, 0.38, 0.62, 0.85]) addMarker(s * (a[0] + dx * u) + s * nx * 0.012, 0.44, a[1] + dz * u + nz * 0.012, MC.amber, { phase: u, sz: 0.65 });
      }
      B(M.chrome, s * 1.3, 1.34, -6.2, 0.06, 0.5, 0.42);
      bullets(s, 1.38, [-6.32, -6.14], [0.72, 0.94]);
    }
    bumperFront = F; plateY = 0.6; plateZ = -6.9;
  } else if (bl === 5) {
    // 純正に近い黒塗りの角型：薄い板に白い横長の窓を埋め、袖は小さく、下に細い段
    const bk = solid(0x111114, 0.25, 0.5), F = -6.2;
    const P = [[-1.26, -5.93], [1.26, -5.93], [1.26, -6.13], [1.2, F], [-1.2, F], [-1.26, -6.13]];
    addTmp(planSlab(P, 0.56, 0.46, 0.025), bk);
    addTmp(planSlab(P.map(([x, z]) => [x * 0.96, z === F ? z + 0.03 : z]), 0.5, 0.07, 0.012), M.blackPlastic);
    B(M.blackPlastic, 0, 0.9, F - 0.004, 2.3, 0.022, 0.008);
    for (const s of [-1, 1]) {
      B(M.blackPlastic, s * 0.8, 0.76, F - 0.003, 0.66, 0.17, 0.008);
      bag.add(cellTmp(0.6, 0.12, 0.08), lampMat(assets.tex.lampSq, LC.white, 1.5), mtx(s * 0.8, 0.76, F - 0.009, 1, 1, 1, 0, PI));
      panelGlow(s * 0.8, 0.76, F - 0.06, LC.white, 0.7);
      B(bk, s * 1.24, 1.08, -6.08, 0.05, 0.12, 0.22);
    }
    bumperFront = F - 0.01; plateY = 0.76; plateZ = F - 0.012;
  } else if (bl === 7) {
    // 欧州：車体色の面一のバンパー、丸い霧灯と足掛け
    const P = [[-1.26, -5.93], [1.26, -5.93], [1.26, -6.04], [1.18, -6.13], [-1.18, -6.13], [-1.26, -6.04]];
    addTmp(planSlab(P, 0.46, 0.66, 0.03), paintMat);
    addTmp(planSlab(P.map(([x, z]) => [x * 0.99, z - 0.01]), 0.4, 0.08, 0.01), M.blackPlastic);
    for (const s of [-1, 1]) {
      bag.add(G.bezel, M.blackPlastic, mtx(s * 0.86, 0.7, -6.135, 0.2, 0.2, 0.2));
      bag.add(G.lens, fogMat, mtx(s * 0.86, 0.7, -6.14, 0.15, 0.15, 0.01));
      addLamp(s * 0.86, 0.7, -6.2, 'fog');
      B(M.blackPlastic, s * 1.02, 0.98, -6.13, 0.3, 0.08, 0.02);
    }
    B(M.blackPlastic, 0, 0.62, -6.135, 0.9, 0.16, 0.01);
    bumperFront = -6.14; plateY = 0.86; plateZ = -6.145;
  }
  bag.add(G.plane, plateMat, mtx(0, plateY, plateZ, 0.44, 0.22, 1, 0, PI));

  // ---- フォグランプ：バンパーの下に吊った丸い霧灯（橙／黄）----
  const fg = cfg.fog || 0;
  const fogCol = fg === 1 ? [6, 2.1, 0.12] : fg === 2 ? [6, 4.9, 0.35] : null;
  const fogCMat = fogCol ? ownM(new THREE.MeshBasicMaterial({ color: new THREE.Color(...fogCol).multiplyScalar(0.12) })) : null;
  if (fogCol) {
    // バンパーごとの下端の高さと、霧灯を吊る位置の前端
    const FOGS = { 0: [0.62, -6.16], 8: [0.62, -6.16], 1: [0.48, -6.2], 3: [0.38, -6.98], 4: [0.36, -7.0], 5: [0.56, -6.2], 7: [0.46, -6.13] };
    const [yb, fz] = FOGS[bl] || [0.4, -6.25];
    const x = bl === 4 ? 0.42 : 0.6, y = yb - 0.13;
    for (const s of [-1, 1]) {
      B(M.darkMetal, s * x, (y + yb) / 2 + 0.02, fz + 0.06, 0.04, yb - y + 0.04, 0.04);
      bag.add(G.cylHi, M.blackPlastic, mtx(s * x, y, fz + 0.03, 0.22, 0.1, 0.22, PI / 2));
      bag.add(G.bezel, M.chrome, mtx(s * x, y, fz - 0.02, 0.21, 0.21, 0.2));
      bag.add(G.lens, fogCMat, mtx(s * x, y, fz - 0.025, 0.18, 0.18, 0.02));
      addLamp(s * x, y, fz - 0.1, 'fog', fogCol);
    }
  }

  // ---- バイザー（シートキャリアよりさらに前へ飛び出す、独立した平らな庇）----
  xf('visor');
  const vz = cfg.visor || 0;
  if (vz === 1 || vz === 2 || vz === 4) {
    const lowF = vz === 2 ? -6.42 : vz === 4 ? -6.48 : -6.28, sideZ = lowF + 0.2;
    addTmp(planSlab([[-1.26, -5.79], [1.26, -5.79], [1.26, sideZ], [1.1, lowF], [-1.1, lowF], [-1.26, sideZ]], 3.17, 0.05, 0.012), M.chrome);
    B(M.chrome, 0, 3.195, lowF - 0.006, 2.2, 0.07, 0.03);
    for (const s of [-1, 1]) B(M.chrome, s * 1.255, 3.2, (sideZ - 5.79) / 2, 0.03, 0.12, -5.79 - sideZ);
    const n = vz === 2 ? 12 : vz === 4 ? 8 : 6;
    for (let i = 0; i < n; i++) addMarker(-1.0 + (i / (n - 1)) * 2.0, 3.195, lowF - 0.03, MC.amber, { phase: i / n, rim: 'z', sz: vz === 2 ? 0.6 : 0.7 });
    if (vz === 2) {
      // 二段目と、角形のラッパ灯の並び
      addTmp(planSlab([[-1.22, -5.79], [1.22, -5.79], [1.22, -6.12], [1.06, -6.3], [-1.06, -6.3], [-1.22, -6.12]], 3.31, 0.045, 0.012), M.chrome);
      B(M.chrome, 0, 3.33, -6.306, 2.08, 0.05, 0.025);
      for (const x of [-1.1, -0.5, 0.5, 1.1]) B(M.chrome, x, 3.265, -6.05, 0.04, 0.09, 0.04);
      for (let i = 0; i < 8; i++) {
        const x = -0.98 + i * 0.28;
        bag.add(G.trumpet, M.chrome, mtx(x, 3.425, -6.12));
        addMarker(x, 3.425, -6.235, i % 2 ? MC.lav : MC.white, { phase: i / 8, sz: 0.95 });
      }
    } else if (vz === 4) {
      // 菱の抜き穴と、大きなラッパ
      for (let i = 0; i < 9; i++) Pl(M.blackPlastic, -0.96 + i * 0.24, 3.222, -6.15, 0.13, 0.13, -PI / 2, 0, PI / 4);
      for (const x of [-0.7, -0.25, 0.25, 0.7]) {
        bag.add(G.trumpet, M.chrome, mtx(x, 3.36, -6.02, 1.7, 1.7, 1.7));
        addMarker(x, 3.36, -6.22, MC.white, { phase: x, sz: 1.1 });
      }
    }
  } else if (vz === 3) {
    // 差し色の深い庇：前へ大きく下がり、横にも垂れを付ける
    addTmp(tiltX(planSlab([[-1.27, -5.79], [1.27, -5.79], [1.27, -6.3], [1.16, -6.38], [-1.16, -6.38], [-1.27, -6.3]], 3.14, 0.05, 0.012), -0.3, 3.18, -5.79), accentMat);
    for (const s of [-1, 1]) B(accentMat, s * 1.265, 3.03, -6.05, 0.03, 0.2, 0.5, -0.3);
    for (let i = 0; i < 4; i++) addMarker(-0.75 + i * 0.5, 2.96, -6.36, MC.amber, { phase: i / 4, sz: 0.65 });
  } else if (vz === 5) {
    addTmp(planSlab([[-1.12, -5.79], [1.12, -5.79], [1.12, -5.98], [1.02, -6.06], [-1.02, -6.06], [-1.12, -5.98]], 3.17, 0.04, 0.01), M.chrome);
    B(M.chrome, 0, 3.19, -6.065, 2.04, 0.05, 0.02);
    for (let i = 0; i < 4; i++) addMarker(-0.75 + i * 0.5, 3.19, -6.08, MC.amber, { phase: i / 4, rim: 'z', sz: 0.65 });
  }

  // ---- 煙突マフラー ----
  xf('cab');
  const sk = cfg.stack || 0;
  for (const s of sk === 2 ? [-1, 1] : sk === 1 ? [1] : []) {
    const px = s * 1.33, pz = -3.69;
    bag.add(G.cyl, M.chrome, mtx(px, 2.72, pz, 0.13, 3.1, 0.13));
    bag.add(G.cyl, M.chrome, mtx(s * 1.12, 1.17, pz, 0.12, 0.42, 0.12, 0, 0, PI / 2));
    bag.add(G.cyl, M.chromeUroko, mtx(px, 2.35, pz, 0.19, 1.2, 0.19));
    bag.add(G.cyl, M.chrome, mtx(px, 4.31, pz, 0.15, 0.12, 0.15, 0.45));
    for (const y of [1.9, 2.9, 3.7]) B(M.chrome, s * 1.285, y, pz + 0.05, 0.1, 0.04, 0.06);
  }
  if (sk === 3) {
    // 欧州型の縦出し：黒い筒に鏡面の遮熱板
    const px = 1.31, pz = -3.7, top = C.top + 0.35;
    bag.add(G.cyl, M.blackPlastic, mtx(px, (1.2 + top) / 2, pz, 0.12, top - 1.2, 0.12));
    bag.add(G.cyl, M.chrome, mtx(px, C.top - 0.5, pz, 0.17, 0.9, 0.17));
    bag.add(G.cyl, M.blackPlastic, mtx(px, top + 0.03, pz - 0.05, 0.12, 0.14, 0.12, 0.6));
  }

  // ---- 行灯／シートキャリア ----
  xf('roof');
  const an = cfg.andon || 0;
  const carrier = an === 2 || an === 8;
  let roofTop = 3.4;
  const andonTexMat = (style) => {
    const at = ownT(T.makeAndonTexture(name, style));
    const am = ownM(new THREE.MeshBasicMaterial({ map: at, color: new THREE.Color(1.6, 1.6, 1.6) }));
    andonMats.push(am);
    return am;
  };
  if (an === 1 || (an >= 4 && an <= 7)) {
    const style = an === 1 ? 0 : an === 4 ? 2 : an === 5 ? 3 : an === 6 ? 4 : 5;
    const aw = an === 5 ? 1.25 : 1.45, ah = an === 5 ? 0.46 : 0.36, az = -5.55, ay = 3.42 + ah / 2 + 0.06;
    const am = andonTexMat(style);
    B(M.chrome, 0, ay, az, aw + 0.08, ah + 0.08, 0.24);
    Pl(am, 0, ay, az - 0.125, aw, ah, 0, PI);
    Pl(am, 0, ay, az + 0.125, aw, ah);
    for (const x of [-aw * 0.35, aw * 0.35]) B(M.chrome, x, 3.38, az, 0.06, 0.12, 0.06);
    roofTop = ay + ah / 2 + 0.04;
  } else if (an === 3) {
    // 冠型：多段の琥珀灯を横一杯に並べ、左右の角を高く立てる
    const amb = lampMat(assets.tex.lampSq, [1, 0.6, 0.16], 1.6), z = -5.7;
    B(M.blackPlastic, 0, 3.72, z + 0.22, 2.3, 0.6, 0.44);
    for (let t = 0; t < 3; t++) {
      const y = 3.52 + t * 0.2, w = 2.2 - t * 0.5;
      bag.add(cellTmp(w, 0.16, 0.08), amb, mtx(0, y, z - 0.005, 1, 1, 1, 0, PI));
      B(M.chrome, 0, y + 0.095, z - 0.01, w + 0.06, 0.025, 0.03);
    }
    for (const s of [-1, 1]) {
      B(M.blackPlastic, s * 1.0, 4.05, z + 0.2, 0.34, 0.66, 0.4);
      for (let t = 0; t < 3; t++) bag.add(cellTmp(0.28, 0.16, 0.08), amb, mtx(s * 1.0, 3.9 + t * 0.2, z - 0.005, 1, 1, 1, 0, PI));
      B(M.chrome, s * 1.0, 4.4, z + 0.2, 0.42, 0.05, 0.46);
      bag.add(G.cone, M.chrome, mtx(s * 1.0, 4.52, z + 0.2, 0.2, 0.2, 0.2));
      panelGlow(s * 1.0, 4.1, z - 0.08, [1, 0.6, 0.16], 0.9);
    }
    B(M.chrome, 0, 3.47, z - 0.01, 2.32, 0.04, 0.05);
    for (const x of [-0.5, 0, 0.5]) panelGlow(x, 3.7, z - 0.08, [1, 0.6, 0.16], 0.9);
    roofTop = 4.02;
  } else if (carrier) {
    // 箱と同じくらいの高さまでキャブ上を占める大型シートキャリア：角灯3段×上下2組を前と左右へ回し、上に薄いトラス、下に太いくの字の支柱
    const tiers = an === 8 ? 2 : 1;
    for (let tier = 0; tier < tiers; tier++) {
      const dy = tier * 0.6, sc = tier ? 0.9 : 1;
      const y0 = 3.5 + dy, ym = 3.77 + dy, y1 = 4.04 + dy, zF = -6.0 + tier * 0.18, zB = -4.2, zC = -5.6 + tier * 0.1, xW = 1.34 * sc, xF = 0.96 * sc;
      const P = [[-xW, zB], [xW, zB], [xW, zC], [xF, zF], [-xF, zF], [-xW, zC]];
      addTmp(planSlab(P, y0, y1 - y0, 0.01), M.blackPlastic);
      const Po = [[-xW - 0.03, zB + 0.03], [xW + 0.03, zB + 0.03], [xW + 0.03, zC - 0.012], [xF + 0.013, zF - 0.03], [-xF - 0.013, zF - 0.03], [-xW - 0.03, zC - 0.012]];
      for (const y of [y0 - 0.02, ym - 0.018, y1 - 0.02]) addTmp(planSlab(Po, y, 0.04, 0.01), M.chrome);
      if (tier === tiers - 1) addTmp(planDeck(P.map(([x, z]) => [x * 0.98, z]), y1 + 0.022), M.chromeUroko);
      const lavW = lampMat(assets.tex.lampSq, LC.lavW, 1.5), lav = lampMat(assets.tex.lampSq, LC.lav, 1.5);
      const tU = (ym + y1) / 2, tL = (y0 + ym) / 2;
      bag.add(cellTmp(1.9 * sc, 0.27, 0.09), lavW, mtx(0, tU, zF - 0.006, 1, 1, 1, 0, PI));
      if (tier === 0) {
        for (const s of [-1, 1]) bag.add(cellTmp(0.32, 0.27, 0.09), lav, mtx(s * 0.79, tL, zF - 0.006, 1, 1, 1, 0, PI));
        Pl(andonTexMat(1), 0, tL, zF - 0.008, 1.26, 0.28, 0, PI);
      } else bag.add(cellTmp(1.9 * sc, 0.27, 0.09), lav, mtx(0, tL, zF - 0.006, 1, 1, 1, 0, PI));
      for (const x of [-0.6, 0, 0.6]) panelGlow(x, tU, zF - 0.08, LC.lavW, 0.9);
      const wl2 = Math.hypot(xW - xF, zC - zF), wnx = (zC - zF) / wl2, wnz = -(xW - xF) / wl2;
      for (const s of [-1, 1]) {
        const ry = Math.atan2(s * wnx, wnz), mx = s * (xF + xW) / 2 + s * wnx * 0.006, mz = (zF + zC) / 2 + wnz * 0.006;
        bag.add(cellTmp(wl2, 0.27, 0.09), lavW, mtx(mx, tU, mz, 1, 1, 1, 0, ry));
        bag.add(cellTmp(wl2, 0.27, 0.09), lav, mtx(mx, tL, mz, 1, 1, 1, 0, ry));
        bag.add(cellTmp(zB - zC, 0.27, 0.09), lavW, mtx(s * (xW + 0.006), tU, (zB + zC) / 2, 1, 1, 1, 0, s * PI / 2));
        bag.add(cellTmp(zB - zC, 0.27, 0.09), lav, mtx(s * (xW + 0.006), tL, (zB + zC) / 2, 1, 1, 1, 0, s * PI / 2));
        panelGlow(mx + s * wnx * 0.08, (tU + tL) / 2, mz + wnz * 0.08, LC.lav, 0.9);
        for (const z of [-5.25, -4.55]) panelGlow(s * (xW + 0.08), (tU + tL) / 2, z, LC.lav, 0.85);
        for (const z of [-5.45, -4.45]) {
          if (tier === 0) {
            bag.add(G.box, M.chrome, rodMtx([s * 1.15, 3.14, z], [s * 1.36, 3.32, z], 0.04));
            bag.add(G.box, M.chrome, rodMtx([s * 1.36, 3.3, z], [s * 1.36, y0 - 0.01, z], 0.04));
            B(M.chrome, s * 1.36, 3.32, z, 0.1, 0.1, 0.1);
          } else B(M.chrome, s * xW * 0.92, y0 - 0.04, z, 0.06, 0.08, 0.06);
        }
      }
      if (tier === tiers - 1) {
        // 上端の薄いトラス枠と小さな緑白の灯
        const T0 = y1 + 0.03, T1 = y1 + 0.14;
        const loop = [[-xF, zF], [xF, zF], [xW, zC], [xW, zB + 0.06], [-xW, zB + 0.06], [-xW, zC]];
        const pts = [];
        loop.forEach((a, i) => {
          const b = loop[(i + 1) % loop.length], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.45));
          for (let j = 0; j < n; j++) pts.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
        });
        pts.forEach((p, i) => {
          const q = pts[(i + 1) % pts.length];
          bag.add(G.box, M.chrome, rodMtx([p[0], T0, p[1]], [p[0], T1, p[1]], 0.014));
          bag.add(G.box, M.chrome, rodMtx([p[0], T1, p[1]], [q[0], T1, q[1]], 0.012));
          bag.add(G.box, M.chrome, rodMtx([p[0], T0, p[1]], [q[0], T1, q[1]], 0.008));
          if (p[1] < zC + 0.01) addMarker(p[0], T1 + 0.02, p[1] - 0.01, MC.mint, { phase: i / pts.length, sz: 0.55 });
        });
        roofTop = T1 + 0.02;
      }
    }
  }

  // ---- 屋根飾り（丸灯・デフレクタ・三角トラス・金天板、荷台が無いときは筒と薄板も）----
  const rf = cfg.roof || 0;
  if (rf >= 2 && rf <= 4) {
    const n = rf + 2, y = roofTop + 0.13, z = an ? -5.78 : -5.66;
    B(M.blackPlastic, 0, roofTop + 0.03, z + 0.08, 0.36 * n, 0.05, 0.12);
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * 0.34;
      B(M.darkMetal, x, roofTop + 0.07, z + 0.08, 0.04, 0.08, 0.04);
      bag.add(G.lampCup, M.chrome, mtx(x, y, z, 1.15, 1.15, 1.6));
      addMarker(x, y, z - 0.07, n === 6 ? MC.white : i % 2 ? MC.white : MC.amber, { phase: i / n, sz: 1.15 });
    }
    roofTop = y + 0.14;
  } else if (rf === 5) {
    bag.add(G.deflector, paintMat, mtx(0, roofTop - 3.4, 0));
  } else if (rf === 6) {
    // 三角トラス：屋根（キャリア）の上から、箱より少し高い峰へ
    const base = roofTop + 0.02;
    const apex = Math.max((info.box ? info.top : C.top) - dyT + 0.25, base + 0.42);
    const zf = -5.85, zb = -4.25, xb = 1.18;
    const tm = M.chrome;
    bag.add(G.cyl, tm, rodMtx([0, apex, zf], [0, apex, zb], 0.03));
    for (const s of [-1, 1]) bag.add(G.cyl, tm, rodMtx([s * xb, base, zf], [s * xb, base, zb], 0.025));
    const n = 6;
    for (let i = 0; i <= n; i++) {
      const z = zf + (i / n) * (zb - zf), z2 = zf + ((i + 0.5) / n) * (zb - zf);
      for (const s of [-1, 1]) {
        bag.add(G.cyl, tm, rodMtx([s * xb, base, z], [0, apex, z], 0.016));
        if (i < n) bag.add(G.cyl, tm, rodMtx([s * xb, base, z], [0, apex, z2], 0.011));
      }
    }
    for (let i = 0; i < 5; i++) addMarker(0, apex + 0.05, zf + (i / 4) * (zb - zf), i % 2 ? MC.mint : MC.white, { phase: i / 5, sz: 0.6 });
    roofTop = apex + 0.05;
  } else if (rf === 8) {
    const gold = solid(0xd0a23c, 0.95, 0.22);
    B(gold, 0, 3.43, -4.7, 2.24, 0.04, 1.95);
    B(gold, 0, 3.49, -5.66, 2.24, 0.12, 0.05);
    for (const s of [-1, 1]) B(gold, s * 1.12, 3.47, -4.7, 0.04, 0.08, 1.95);
  } else if (!info.box && (rf === 1 || rf === 7)) {
    for (const s of [-1, 1]) {
      if (rf === 1) {
        bag.add(G.cylHi, M.chrome, mtx(s * 0.95, 3.55, -4.8, 0.18, 1.6, 0.18, PI / 2));
        bag.add(G.cylHi, solid(0xb00c12, 0.4, 0.3), mtx(s * 0.95, 3.55, -4.8, 0.188, 1.1, 0.188, PI / 2));
        for (const z of [-5.4, -4.2]) B(M.chrome, s * 0.95, 3.45, z, 0.05, 0.12, 0.05);
      } else B(M.chrome, s * 1.0, 3.55, -4.75, 0.03, 0.26, 1.7);
    }
  }

  // ---- ヤンキーホーン（シートキャリアや行灯があればその上に載せる）----
  const nh = cfg.horn === 1 || cfg.horn === 3 ? 3 : cfg.horn === 2 ? 5 : 0;
  const hornMat = cfg.horn === 3 ? solid(0xc0141c, 0.45, 0.3) : M.chrome;
  for (let i = 0; i < nh; i++) {
    const len = 0.45 + i * 0.12, x = (i - (nh - 1) / 2) * 0.17;
    bag.add(G.cone, hornMat, mtx(x, carrier ? roofTop + 0.02 : an === 3 ? 3.47 : 3.47, carrier ? -5.1 : an === 3 ? -4.9 : -4.7, 0.13 + i * 0.015, len, 0.13 + i * 0.015, PI / 2));
  }

  // ---- 全長・中心・影 ----
  xf('world');
  const front = CAB_FRONT + k * (bumperFront - CAB_FRONT);
  const rearEnd = Math.max(L.rear, info.rearZ + 0.12);
  const mid = (front + rearEnd) / 2, halfLen = (rearEnd - front) / 2;
  frame.position.z = -mid;
  const shadow = new THREE.Mesh(G.plane, M.shadowBlob);
  shadow.rotation.x = -PI / 2;
  shadow.position.set(0, 0.03, mid);
  shadow.scale.set(3.6 * k, rearEnd - front + 2.5, 1);
  frame.add(shadow);
  // タイヤの接地影：路面に締まった影を落として車体を地面に据える（車体の揺れには付いていかない）
  const contact = new MergeBag();
  for (const a of L.axles) {
    const sc = a.r / 0.52;
    for (const s of [-1, 1]) {
      if (!a.dual) {
        contact.add(G.plane, M.shadowBlob, mtx(s * 1.03 * k, 0.034, a.z, 0.95 * k, 1.5 * sc, 1, -PI / 2));
        contact.add(G.plane, M.contactShadow, mtx(s * 1.05 * k, 0.036, a.z, 0.42 * k, 0.62 * sc, 1, -PI / 2));
      } else {
        contact.add(G.plane, M.shadowBlob, mtx(s * 0.93 * k, 0.034, a.z, 1.25 * k, 1.55 * sc, 1, -PI / 2));
        contact.add(G.plane, M.contactShadow, mtx(s * 0.93 * k, 0.036, a.z, 0.72 * k, 0.62 * sc, 1, -PI / 2));
      }
    }
  }
  contact.build(frame, owned.geos);

  bag0.build(body, owned.geos);
  for (const g of tmpGeos) g.dispose();

  // ---- 足まわり：断面から作ったタイヤと皿形ホイール（前輪は1本ずつ操舵、後ろはまとめて回す）----
  const wheels = [];
  const mkWheel = (x, a, steer, list) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, a.r, a.z);
    const spin = new THREE.Group();
    spin.scale.set(k, a.r / 0.52, a.r / 0.52);
    pivot.add(spin);
    const wb = new MergeBag();
    for (const [wx, o, innerDual, cap] of list) {
      const m = mtx(wx, 0, 0);
      wb.add(G.tire2, M.rubber, m);
      wb.add(G.rimFace[o], rimMat, m);
      if (!innerDual) { wb.add(G.rimBolts[o], M.chrome, m); wb.add(G.rimHoles[o], M.blackPlastic, m); }
      if (cap) wb.add(G.hubCap2[o], M.chrome, m);
    }
    wb.build(spin, owned.geos);
    frame.add(pivot);
    wheels.push({ pivot, spin, steer, r: a.r });
  };
  for (const a of L.axles) {
    if (a.dual) mkWheel(0, a, a.steer, [-1, 1].flatMap((s) => [[s * 1.08, s, false, capOn], [s * 0.78, s, true, false]]));
    else for (const s of [-1, 1]) mkWheel(s * 1.05 * k, a, a.steer, [[0, s, false, capOn]]);
  }

  // ---- マーカー（インスタンス）----
  const im = new THREE.InstancedMesh(G.markerSq, M.marker, markers.length);
  const col = new THREE.Color();
  const _rm = new THREE.Matrix4();
  markers.forEach((mk, i) => {
    const m = mk.rot ? _rm.makeRotationX(mk.rot) : _rm.identity();
    im.setMatrixAt(i, m.scale(_w.setScalar(mk.sz)).setPosition(mk.x, mk.y, mk.z));
    im.setColorAt(i, col.setRGB(0, 0, 0));
  });
  im.computeBoundingSphere();
  body.add(im);
  const faceZ = (z) => (z < mid ? -1 : 1);
  // マーカーのメッキ縁
  const rimmed = markers.filter((m) => m.rim);
  if (rimmed.length) {
    const rimIm = new THREE.InstancedMesh(G.markerBezel, M.chrome, rimmed.length);
    const rq = new THREE.Quaternion(), ry = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), PI / 2);
    const rp = new THREE.Vector3(), rs = new THREE.Vector3(), rm = new THREE.Matrix4();
    rimmed.forEach((mk, i) => {
      if (mk.rim === 'x') rp.set(mk.x - Math.sign(mk.x) * 0.03 * mk.sz, mk.y, mk.z);
      else rp.set(mk.x, mk.y, mk.z - faceZ(mk.z) * 0.03 * mk.sz);
      rimIm.setMatrixAt(i, rm.compose(rp, mk.rim === 'x' ? ry : rq, rs.setScalar(mk.sz)));
    });
    rimIm.computeBoundingSphere();
    body.add(rimIm);
    owned.inst = rimIm;
  }

  // 光のにじみ（点スプライト）と濡れた路面への映り込み（縦の筋）
  const glowSrc = markers.map((mk, i) => ({ ...mk, mi: i })).filter((mk) => !mk.inner);
  for (const P of panelGlows) glowSrc.push(P);
  for (const Lp of lamps) glowSrc.push(Lp);
  const nGlow = glowSrc.length;
  const haloPos = new Float32Array(nGlow * 3), haloCol = new Float32Array(nGlow * 3), haloSize = new Float32Array(nGlow);
  const haloOf = new Int32Array(markers.length).fill(-1);
  const LAMP_SIZE = { head: 1.5, tail: 0.75, fog: 1.0 };
  const FOG_W = [6, 4.6, 1.2];
  glowSrc.forEach((g, j) => {
    let ox = 0, oy = 0, oz = 0;
    if (g.kind === 'panel') { /* 位置は呼び出し側で面の外へ出してある */ }
    else if (g.kind) oz = (g.kind === 'tail' ? 1 : -1) * 0.02;
    else if (g.rim === 'x') ox = Math.sign(g.x) * 0.08;
    else if (g.rim === 'z' || Math.abs(g.z - mid) > halfLen - 0.7) oz = faceZ(g.z) * 0.08;
    else if (g.y > 3.6 * k) oy = 0.06;
    else ox = Math.sign(g.x) * 0.08;
    haloPos.set([g.x + ox, g.y + oy, g.z + oz], j * 3);
    haloSize[j] = g.kind === 'panel' ? g.size : g.kind ? LAMP_SIZE[g.kind] * k : 0.62 * g.sz;
    if (g.mi != null) haloOf[g.mi] = j;
  });
  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPos, 3));
  const haloColAttr = new THREE.BufferAttribute(haloCol, 3).setUsage(THREE.DynamicDrawUsage);
  haloGeo.setAttribute('haloColor', haloColAttr);
  haloGeo.setAttribute('haloSize', new THREE.BufferAttribute(haloSize, 1));
  haloGeo.computeBoundingSphere();
  haloGeo.boundingSphere.radius += 1.5;
  owned.geos.push(haloGeo);
  const halo = new THREE.Points(haloGeo, M.halo);
  halo.onBeforeRender = haloScale;
  halo.renderOrder = 2;
  body.add(halo);

  // 映り込みの筋は光源の足元から車体の外側・前後へ伸ばす（前寄りの灯火は前方へ）
  const streakSrc = glowSrc.filter((g) => g.kind !== 'head');
  const streaks = new THREE.InstancedMesh(G.poolPlane, M.lightStreak, streakSrc.length);
  const streakOf = new Int32Array(nGlow).fill(-1);
  {
    const sm = new THREE.Matrix4(), sq = new THREE.Quaternion(), flip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), PI), sp = new THREE.Vector3(), ss = new THREE.Vector3();
    streakSrc.forEach((g, i) => {
      const dir = g.z < CAB_FRONT + 0.65 ? -1 : 1;
      const len = Math.min(4.2, 0.9 + g.y * 1.1);
      const start = g.z + dir * (0.15 + g.y * 0.22);
      const sd = g.rim === 'x' ? Math.sign(g.x) * 0.06 : 0;
      sp.set(g.x + sd, 0.035, start + dir * len / 2);
      ss.set(0.16 + g.y * 0.03, 1, len);
      streaks.setMatrixAt(i, sm.compose(sp, dir > 0 ? sq : flip, ss));
      streaks.setColorAt(i, col.setRGB(0, 0, 0));
      streakOf[glowSrc.indexOf(g)] = i;
    });
  }
  streaks.computeBoundingSphere();
  streaks.renderOrder = 1;
  frame.add(streaks);
  const streakK = glowSrc.map((g) => 0.16 / (1 + g.y * 0.4));
  let streakOn = true;
  const setGlow = (j, r, g, b, hk) => {
    haloCol[j * 3] = r * hk; haloCol[j * 3 + 1] = g * hk; haloCol[j * 3 + 2] = b * hk;
    const si = streakOf[j];
    if (si >= 0 && streakOn) streaks.setColorAt(si, col.setRGB(r * streakK[j], g * streakK[j], b * streakK[j]));
  };
  const lampStart = nGlow - lamps.length - panelGlows.length;
  let lampKey = '';

  // 路面への電飾の照り返し
  const decoCount = markers.filter((m) => m.deco).length;
  const glowMats = [];
  // ガレージの濡れた床では映り込みと重なって足元が白く飛ぶので、路面の照り返しを控えめにする
  const groundK = showroom ? 0.5 : 1;
  // 明るいガレージでは行灯の地が白く飛んで屋号が薄れるので、点灯したまま少しだけ抑える
  const andonK = showroom ? 1.25 : 1.7;
  // 面で光る角灯も、ガレージでは格子の目が白く潰れないよう少し落とす
  const panelK = showroom ? 0.62 : 1;
  if (decoCount > 10) {
    let r = 0, g = 0, b = 0;
    for (const m of markers) if (m.deco) { r += m.col[0]; g += m.col[1]; b += m.col[2]; }
    const avg = new THREE.Color(r / decoCount, g / decoCount, b / decoCount);
    const strength = Math.min(1.0, decoCount / 80);
    for (const s of [-1, 1]) {
      const gm = ownM(new THREE.MeshBasicMaterial({ map: assets.tex.glow, color: avg.clone().multiplyScalar(0.55 * strength * groundK), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 }));
      gm.userData.base = gm.color.clone();
      glowMats.push(gm);
      const gp = new THREE.Mesh(G.plane, gm);
      gp.rotation.x = -PI / 2;
      gp.position.set(s * 1.9 * k, 0.04, mid + 0.5);
      gp.scale.set(3.4 * k, rearEnd - front + 1.1, 1);
      frame.add(gp);
    }
    if (bl >= 2 && bl !== 7 && bl !== 8) {
      const gm = ownM(new THREE.MeshBasicMaterial({ map: assets.tex.glow, color: avg.clone().multiplyScalar(0.5 * strength * groundK), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 }));
      gm.userData.base = gm.color.clone();
      glowMats.push(gm);
      const gp = new THREE.Mesh(G.plane, gm);
      gp.rotation.x = -PI / 2;
      gp.position.set(0, 0.045, front - 1.6);
      gp.scale.set(5 * k, 3.6, 1);
      frame.add(gp);
    }
  }

  // ---- ライト ----
  const lights = [];
  let headPool = null;
  xf('cab');
  if (spot) {
    for (const s of [-1, 1]) {
      const Ls = new THREE.SpotLight(0xfff1dc, 0, 140, 0.42, 0.55, 1.4);
      xp(s * 0.975, 1.43, -6.15);
      Ls.position.copy(_w);
      Ls.target.position.set(s * 1.2, -0.6, _w.z - 34);
      frame.add(Ls, Ls.target);
      lights.push(Ls);
    }
  } else {
    // 他車からの見た目用：路面のヘッドライト照射の擬似表現
    const pm = ownM(new THREE.MeshBasicMaterial({ map: assets.tex.pool, color: new THREE.Color(0.55, 0.52, 0.45).multiplyScalar(showroom ? 0.3 : 1), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 }));
    headPool = new THREE.Mesh(G.plane, pm);
    headPool.rotation.x = -PI / 2;
    headPool.position.set(0, 0.05, front - 14);
    headPool.scale.set(9, 24, 1);
    frame.add(headPool);
  }

  // 視点（車体の座標）：運転席・バンパー・バックモニター
  xp(0.6, wy, -4.62);
  const eyeCab = [_w.x, _w.y, _w.z];
  const topY = Math.max(info.box ? info.top : 0, C.top) * k;
  const halfW = 1.25 * k;
  const dims = {
    k, length: rearEnd - front, halfLen, halfW, height: Math.max(topY, (roofTop + dyT) * k),
    front: front - mid, rear: rearEnd - mid, cabFront: CAB_FRONT - mid, cabBack: L.cabBack - mid, cabTop: C.top * k,
    bodyMid: (info.F + info.R) / 2 - mid, bodyTop: (info.box ? info.top : info.sideTop ?? info.floor) * k,
  };

  // ---- 状態更新 ----
  let lastKey = '';
  const truck = {
    group: root, body, wheels, steerWheel, markers: im, lights, name,
    length: rearEnd - front, front, halfW, halfLen, dims,
    eyes: { cab: eyeCab, bumper: [0, 1.22 * k, front - 0.25], back: [0, topY + 0.57, rearEnd + 0.18] },
    update(dt, st) {
      const v = st.v || 0;
      for (const w of wheels) {
        w.spin.rotation.x -= (v / w.r) * dt;
        w.pivot.rotation.y = -(st.steer || 0) * w.steer;
      }
      steerWheel.rotation.z = -(st.steer || 0) * 9;
      const lightsOn = st.lights !== false;
      const deco = st.deco !== false;
      const brake = st.brake || 0;
      const hb = lightsOn ? (st.highBeam ? 9 : 5) : 0.15;
      headMat.color.setRGB(hb, hb * 0.96, hb * 0.87);
      fogMat.color.setRGB(lightsOn && deco ? 6 : 0.2, lightsOn && deco ? 4.6 : 0.15, lightsOn && deco ? 1.2 : 0.02);
      if (fogCMat) { const fk = lightsOn && deco ? 1 : 0.12; fogCMat.color.setRGB(fogCol[0] * fk, fogCol[1] * fk, fogCol[2] * fk); }
      const tl = (lightsOn ? 0.9 : 0.05) + brake * 4.5 + (st.reverse ? 1 : 0);
      tailMat.color.setRGB(tl * 1.0, tl * 0.04, tl * 0.02);
      for (const Ls of lights) Ls.intensity = lightsOn ? (st.highBeam ? 1300 : 750) : 0;
      if (headPool) headPool.material.opacity = lightsOn ? 1 : 0;
      for (const am of andonMats) am.color.setScalar(deco ? andonK : 0.18);
      for (const gm of glowMats) gm.color.copy(gm.userData.base).multiplyScalar(deco ? 1 : 0);
      // 昼は電飾のにじみを控えめにする。灯火の状態が変わったときだけバッファを更新する
      const hk = lightsOn ? 0.2 : 0.025;
      streakOn = M.lightStreak.visible;
      const lk = `${lightsOn}${deco}${st.highBeam}${tl}${streakOn}`;
      const lampsDirty = lk !== lampKey;
      if (lampsDirty) {
        lampKey = lk;
        for (const P of panels) {
          if (P.col) P.m.color.setRGB(...P.col).multiplyScalar(deco ? P.k * panelK : 0.08);
          else P.m.emissiveIntensity = deco ? P.k * panelK : 0;
        }
        for (let j = lampStart; j < nGlow; j++) {
          const kind = glowSrc[j].kind;
          if (kind === 'panel') { const c = glowSrc[j].col, f = deco ? 2.6 * panelK : 0; setGlow(j, c[0] * f, c[1] * f, c[2] * f, hk); }
          else if (kind === 'head') { const h = lightsOn ? (st.highBeam ? 0.9 : 0.55) : 0; setGlow(j, h, h * 0.96, h * 0.88, 1); }
          else if (kind === 'tail') setGlow(j, tl * 1.4, tl * 0.06, tl * 0.03, 0.3);
          else { const f = lightsOn && deco ? 1 : 0, c = glowSrc[j].fc || FOG_W; setGlow(j, c[0] * f, c[1] * f, c[2] * f, 0.14); }
        }
      }
      const chase = ml === 3 || bl === 3;
      const t = st.time || 0;
      const blink = st.blink || 0;
      const blinkOn = blink !== 0 && (t * 1.5) % 1 < 0.5;
      const key = `${lightsOn}${deco}${blink}${blinkOn}${streakOn}`;
      if (!chase && key === lastKey) {
        if (lampsDirty) {
          haloColAttr.needsUpdate = true;
          if (streakOn && streaks.instanceColor) streaks.instanceColor.needsUpdate = true;
        }
        return;
      }
      lastKey = key;
      for (let i = 0; i < markers.length; i++) {
        const mk = markers[i];
        let kk;
        if (mk.turn && blink === mk.turn) kk = blinkOn ? 6.5 : 0.04;
        else if (mk.turn && !mk.base) kk = 0.05;
        else if (mk.base) kk = lightsOn ? 3.2 : 0.06;
        else if (!mk.deco) kk = lightsOn ? 3 : 0.06;
        else if (!deco) kk = 0.04;
        else if (chase) {
          const w = 0.5 + 0.5 * Math.sin(t * 7 - mk.phase * 12);
          kk = 0.9 + 3.3 * w * w * w;
        } else kk = 2.6;
        const r = mk.col[0] * kk, g = mk.col[1] * kk, b = mk.col[2] * kk;
        im.setColorAt(i, col.setRGB(r, g, b));
        if (haloOf[i] >= 0) setGlow(haloOf[i], r, g, b, hk);
      }
      im.instanceColor.needsUpdate = true;
      haloColAttr.needsUpdate = true;
      if (streakOn && streaks.instanceColor) streaks.instanceColor.needsUpdate = true;
    },
    dispose() {
      root.removeFromParent();
      for (const g of owned.geos) g.dispose();
      for (const m of owned.mats) { m.dispose(); assets.envMats?.delete(m); }
      for (const t of owned.texs) t.dispose();
      im.dispose();
      streaks.dispose();
      if (owned.inst) owned.inst.dispose();
    },
  };
  truck.update(0, { lights: true, deco: true });
  return truck;
}
