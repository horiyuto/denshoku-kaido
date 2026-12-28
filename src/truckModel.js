import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PAINTS } from './data.js';
import * as T from './textures.js';
import { trackEnv } from './assets.js';
import { CAB, RAKE, wsZ, cabSideMtx, wsMtx, rodMtx, tiltX, planSlab, planDeck, uvPlane, cellPlane, hexWindow, grilleHW, sideBumperGeo, truckPartsGeo } from './truckParts.js';
import { makeBoxArt, makeRearArt } from './boxArt.js';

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
}

// ----- デコトラ本体 -----
export function buildDecoTruck(cfg, assets, { name = '北斗丸', spot = false, plate = '18-08', showroom = false } = {}) {
  sharedTruckGeo(assets);
  const M = assets.mat, G = assets.geo;
  const owned = { geos: [], mats: [], texs: [] };
  const ownT = (t) => (owned.texs.push(t), t);
  const ownM = (m) => (owned.mats.push(m), trackEnv(assets, m));

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const bag = new MergeBag();
  const markers = [];
  const addMarker = (x, y, z, col, opt = {}) => markers.push({ x, y, z, col, deco: opt.deco !== false, phase: opt.phase ?? 0, base: opt.base || false, rim: opt.rim || null, turn: opt.turn || 0, inner: opt.inner || false, sz: opt.sz || 1 });
  // 面で光る灯具（シートキャリアの角灯の面、バンパーの角灯、アーチの桃色など）。電飾の入切で明るさを切り替える
  const panels = [];
  const lampMats = new Map();
  const lampMat = (tex, col, k) => {
    const key = tex.map.uuid + col.join() + k;
    if (lampMats.has(key)) return lampMats.get(key);
    const m = ownM(new THREE.MeshStandardMaterial({ map: tex.map, emissiveMap: tex.emissive, emissive: new THREE.Color(...col), emissiveIntensity: k, metalness: 0.6, roughness: 0.3, envMap: assets.env, envMapIntensity: 0.8 }));
    panels.push({ m, k });
    lampMats.set(key, m);
    return m;
  };
  const glowMats2 = new Map();
  const glowMat = (col, k) => {
    const key = col.join() + k;
    if (glowMats2.has(key)) return glowMats2.get(key);
    const m = ownM(new THREE.MeshBasicMaterial({ color: new THREE.Color(...col).multiplyScalar(k) }));
    panels.push({ m, k, col });
    glowMats2.set(key, m);
    return m;
  };
  // 光る面のにじみ（低画質でも光って見えるよう、点スプライトを足す）
  const panelGlows = [];
  const panelGlow = (x, y, z, col, size = 0.8) => panelGlows.push({ x, y, z, col, size, kind: 'panel' });

  const paintIdx = cfg.paint || 0;
  const paint = PAINTS[paintIdx];
  const paintMat = ownM(new THREE.MeshPhysicalMaterial({
    color: paint.color, metalness: paint.metal, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06,
    envMap: assets.env, envMapIntensity: 1.0,
  }));
  const chromeOpt = cfg.chrome > 0;
  const trimMat = chromeOpt ? M.chrome : M.aluPlain;

  const tmpGeos = [];
  const uvPlaneTmp = (w, h) => { const g = uvPlane(w, h); tmpGeos.push(g); return g; };
  const darkTrim = chromeOpt ? M.chrome : M.blackPlastic;
  const tread = chromeOpt ? M.chromeUroko : M.aluPlain;
  const headMat = ownM(new THREE.MeshBasicMaterial({ color: 0x333333 }));
  const tailMat = ownM(new THREE.MeshBasicMaterial({ color: 0x220000 }));
  const fogMat = ownM(new THREE.MeshBasicMaterial({ color: 0x332200 }));
  const lensAmber = ownM(new THREE.MeshStandardMaterial({ color: 0x7a3600, emissive: 0x3a1600, roughness: 0.25, metalness: 0.1 }));
  const lensWhite = ownM(new THREE.MeshStandardMaterial({ color: 0xd8d8d0, emissive: 0x202020, roughness: 0.2, metalness: 0.1 }));
  const reflMat = ownM(new THREE.MeshStandardMaterial({ color: 0x600000, emissive: 0x300000, roughness: 0.3 }));
  const lamps = [];
  const andonMats = [];
  const tr = cfg.torii || 0;
  const addTmp = (g, m) => { bag.add(g, m); g.dispose(); };

  // ---- シャシー（キャブや荷箱の隙間から覗く骨組み）----
  for (const x of [-0.45, 0.45]) bag.add(G.box, M.darkMetal, mtx(x, 0.86, 0.05, 0.16, 0.26, 11.7));
  for (const z of [-5.3, -3.75, -1.95, 0, 1.95, 3.55, 5.4]) bag.add(G.box, M.darkMetal, mtx(0, 0.86, z, 0.92, 0.14, 0.09));
  for (const z of [-4.6, -2.9]) {
    bag.add(G.box, M.darkMetal, mtx(0, 0.5, z, 1.72, 0.11, 0.11));
    for (const s of [-1, 1]) bag.add(G.box, M.darkMetal, mtx(s * 0.45, 0.66, z, 0.09, 0.07, 1.1));
  }
  for (const z of [2.9, 4.2]) {
    bag.add(G.cyl, M.darkMetal, mtx(0, 0.52, z, 0.15, 1.95, 0.15, 0, 0, PI / 2));
    bag.add(G.sphere, M.darkMetal, mtx(0, 0.52, z, 0.44, 0.4, 0.42));
  }
  for (const s of [-1, 1]) bag.add(G.box, M.darkMetal, mtx(s * 0.45, 0.64, 3.55, 0.09, 0.09, 2.0));
  bag.add(G.cyl, M.darkMetal, mtx(0, 0.58, 0.9, 0.11, 3.7, 0.11, PI / 2));
  // 燃料タンク（角の丸いアルミ・締めバンド・給油口）、エアタンク、バッテリー箱
  bag.add(G.fuelTank, M.aluPlain, mtx(0.93, 0.8, -1.35));
  for (const z of [-1.8, -0.9]) bag.add(G.box, M.darkMetal, mtx(0.93, 0.8, z, 0.52, 0.58, 0.05));
  bag.add(G.cyl, M.chrome, mtx(1.0, 1.09, -1.62, 0.12, 0.05, 0.12));
  for (const z of [-2.1, -1.6]) bag.add(G.cyl, M.darkMetal, mtx(-0.95, 0.85, z, 0.32, 0.45, 0.32, PI / 2));
  bag.add(G.box, M.blackPlastic, mtx(-0.95, 0.76, -0.6, 0.5, 0.45, 0.7));
  bag.add(G.cyl, M.darkMetal, mtx(-0.75, 0.5, 1.2, 0.18, 1.6, 0.18, PI / 2));

  // ---- キャブ：グリル面の下半分と、窓から上を絞って前に寝かせた上半分 ----
  bag.add(G.cabLower, paintMat);
  bag.add(G.cabUpper, paintMat);
  // 車体の下まわり：メッキ仕様では鏡面ステンレスで囲う
  bag.add(G.cabSkirt, chromeOpt ? M.chrome : paintMat);
  bag.add(G.wellLiner, M.wellLiner, mtx(0, 0.52, -4.6));
  for (const s of [-1, 1]) bag.add(G.archLip, darkTrim, mtx(s * (CAB.hw + 0.006), 0.52, -4.6));
  // フロントガラス：黒い縁取りの広い2枚窓
  const wy = 2.64, wc = Math.cos(RAKE);
  bag.add(G.plane, M.blackPlastic, wsMtx(0, wy, 2.12, 0.92 / wc, 1, 0.004));
  bag.add(G.plane, M.glassDark, wsMtx(0, wy, 2.02, 0.84 / wc, 1, 0.008));
  bag.add(G.box, M.blackPlastic, wsMtx(0, wy, 0.05, 0.86 / wc, 0.02, 0.012));
  if (chromeOpt) {
    for (const y of [wy - 0.455, wy + 0.455]) bag.add(G.box, M.chrome, wsMtx(0, y, 2.14, 0.03, 0.02, 0.008));
    for (const s of [-1, 1]) bag.add(G.box, M.chrome, wsMtx(s * 1.065, wy, 0.03, 0.94 / wc, 0.02, 0.008));
  }
  for (const s of [-1, 1]) bag.add(G.box, M.blackPlastic, wsMtx(s * 0.5 - 0.05, 2.28, 0.86, 0.025, 0.02, 0.016, s * 0.14));
  // 前面：窓下の銀の帯、大きな逆台形の彫りの深いグリル、V形の中央飾り、角目の灯体
  const FZ = CAB.front;
  const ml = cfg.markers || 0;
  const faceLit = ml >= 2;
  const pinMain = paintIdx === 4 ? M.pinRed : M.pinGold;
  const pinSub = paintIdx === 2 ? M.pinGold : M.pinRed;
  bag.add(G.box, trimMat, mtx(0, 2.1, FZ - 0.04, 2.46, 0.14, 0.1));
  bag.add(G.box, M.blackPlastic, mtx(0, 2.1, FZ - 0.092, 2.32, 0.05, 0.008));
  if (faceLit) {
    bag.add(G.box, glowMat(LC.white, 2.4), mtx(0, 2.1, FZ - 0.097, 2.28, 0.036, 0.006));
    for (const x of [-0.8, 0, 0.8]) panelGlow(x, 2.1, FZ - 0.12, LC.white, 0.9);
  }
  bag.add(G.trapInner, M.blackPlastic, mtx(0, 0, FZ - 0.004));
  bag.add(G.trapFrame, trimMat, mtx(0, 0, FZ - 0.08));
  if (faceLit) {
    // グリルいっぱいに敷いた白い丸灯
    bag.add(G.trapInner, lampMat(assets.tex.lampRound, LC.white, 1.7), mtx(0, 0, FZ - 0.06));
    for (const [x, y] of [[-0.62, 1.82], [0.62, 1.82], [0, 1.88], [-0.4, 1.5], [0.4, 1.5]]) panelGlow(x, y, FZ - 0.1, LC.white, 0.75);
  } else {
    // 奥まったルーバー
    for (let k = 0; k < 8; k++) {
      const y = 1.42 + k * 0.064;
      bag.add(G.box, chromeOpt ? M.chrome : M.darkMetal, mtx(0, y, FZ - 0.05, 2 * (grilleHW(y) - 0.11), 0.024, 0.06, -0.55));
    }
  }
  bag.add(G.vFrame, faceLit || chromeOpt ? M.chrome : M.aluPlain, mtx(0, 0, FZ - 0.17));
  bag.add(G.vInner, faceLit ? lampMat(assets.tex.lampRainbow, [1, 1, 1], 1.9) : M.blackPlastic, mtx(0, 0, FZ - 0.15));
  if (faceLit) panelGlow(0, 1.6, FZ - 0.2, [1, 0.6, 0.6], 0.8);
  for (const s of [-1, 1]) {
    // 角目：台座に埋めた2灯の角形レンズ
    bag.add(G.headBox, chromeOpt ? M.chrome : M.blackPlastic, mtx(s * 1.0, 1.43, FZ - 0.05));
    bag.add(G.box, M.blackPlastic, mtx(s * 1.0, 1.43, FZ - 0.102, 0.46, 0.21, 0.006));
    for (const x of [0.885, 1.115]) {
      bag.add(G.box, M.chrome, mtx(s * x, 1.43, FZ - 0.107, 0.205, 0.175, 0.006));
      bag.add(G.box, headMat, mtx(s * x, 1.43, FZ - 0.112, 0.18, 0.15, 0.006));
      lamps.push({ x: s * x, y: 1.43, z: FZ - 0.17, kind: 'head' });
    }
    // ウインカーと車幅灯
    bag.add(G.turnBase, chromeOpt ? M.chrome : M.blackPlastic, mtx(s * 1.06, 1.69, FZ - 0.025, 0.85, 1, 1));
    bag.add(G.box, lensAmber, mtx(s * 0.99, 1.69, FZ - 0.054, 0.13, 0.09, 0.01));
    addMarker(s * 1.14, 1.69, FZ - 0.07, MC.amber, { deco: false, base: true, turn: s, rim: 'z', sz: 0.85 });
    addMarker(s * 1.262, 1.55, -5.55, MC.amber, { deco: false, turn: s, rim: 'x', sz: 0.85 }); // サイドウインカー
  }
  if (chromeOpt) bag.add(uvPlaneTmp(2.2, 0.08), M.chromeUroko, mtx(0, 1.205, FZ - 0.004, 1, 1, 1, 0, PI));
  else bag.add(G.box, M.aluPlain, mtx(0, 1.215, FZ - 0.008, 2.1, 0.012, 0.02));

  // ---- キャブの横：窓・ドアの合わせ目・取っ手・ステップ・ミラー ----
  const doorTex = ownT(T.makeDoorLetteringTexture(name));
  const doorMat = ownM(new THREE.MeshStandardMaterial({ map: doorTex, transparent: true, alphaTest: 0.35, metalness: 0.55, roughness: 0.3, envMap: assets.env, envMapIntensity: 0.9 }));
  for (const s of [-1, 1]) {
    bag.add(G.plane, M.blackPlastic, cabSideMtx(s, 2.66, -5.05, 1.24, 0.86, 1, 0.003, true));
    bag.add(G.plane, M.glassDark, cabSideMtx(s, 2.66, -5.05, 1.16, 0.78, 1, 0.006, true));
    bag.add(G.box, M.blackPlastic, cabSideMtx(s, 2.66, -5.4, 0.02, 0.78, 0.035, 0.008));
    if (chromeOpt) {
      // 窓とドアを太い鏡面ステンレスで囲う
      for (const y of [2.215, 3.105]) bag.add(G.box, M.chrome, cabSideMtx(s, y, -5.05, 0.025, 0.065, 1.32, 0.01));
      for (const z of [-5.69, -4.41]) bag.add(G.box, M.chrome, cabSideMtx(s, 2.66, z, 0.025, 0.95, 0.065, 0.01));
      for (const z of [-5.7, -4.38]) bag.add(G.box, M.chrome, mtx(s * (CAB.hw + 0.008), 1.7, z, 0.014, 0.96, 0.06));
      bag.add(G.box, M.chrome, mtx(s * (CAB.hw + 0.008), 1.26, -5.04, 0.014, 0.07, 1.38));
    }
    bag.add(G.box, trimMat, cabSideMtx(s, 3.17, -4.95, 0.035, 0.03, 1.55, 0.012)); // 雨どい
    for (const z of [-5.72, -4.36]) {
      bag.add(G.box, M.blackPlastic, mtx(s * (CAB.hw + 0.001), 1.68, z, 0.01, 0.98, 0.012));
      bag.add(G.box, M.blackPlastic, cabSideMtx(s, 2.68, z, 0.01, 0.98, 0.012, 0.001));
    }
    bag.add(G.box, pinMain, mtx(s * 1.249, 1.95, -4.79, 0.012, 0.05, 2.06));
    bag.add(G.box, pinSub, mtx(s * 1.249, 1.875, -4.79, 0.012, 0.022, 2.06));
    bag.add(G.plane, doorMat, mtx(s * 1.257, 1.5, -5.03, 1.12, 0.42, 1, 0, s * PI / 2));
    bag.add(G.box, M.blackPlastic, mtx(s * 1.246, 2.03, -4.56, 0.01, 0.08, 0.26));
    bag.add(G.box, trimMat, mtx(s * 1.258, 2.03, -4.56, 0.025, 0.035, 0.22)); // ドアハンドル
    bag.add(G.cyl, trimMat, rodMtx([s * 1.3, 1.42, -4.22], [s * 1.3, 2.08, -4.22], 0.018)); // 乗降グリップ
    for (const y of [1.45, 2.05]) bag.add(G.box, trimMat, mtx(s * 1.272, y, -4.22, 0.06, 0.03, 0.03));
    // 二段ステップ
    bag.add(G.box, tread, mtx(s * 1.2, 0.93, -3.86, 0.16, 0.03, 0.36));
    bag.add(G.box, M.blackPlastic, mtx(s * 1.13, 0.6, -3.86, 0.26, 0.045, 0.4));
    bag.add(G.box, tread, mtx(s * 1.14, 0.627, -3.86, 0.23, 0.012, 0.37));
    for (const z of [-4.05, -3.67]) bag.add(G.box, M.blackPlastic, mtx(s * 1.12, 0.74, z, 0.22, 0.28, 0.025));
    // 窓の両脇に大きく張り出す角断面のミラー枠（斜めの支え付き）と大きな角形ミラー
    const mm = chromeOpt ? M.chrome : M.blackPlastic, mt = chromeOpt ? 0.075 : 0.055;
    const fr = [[s * 1.15, 3.1, -5.74], [s * 1.6, 3.12, -5.98], [s * 1.74, 2.98, -6.02], [s * 1.74, 2.06, -6.02], [s * 1.62, 1.95, -5.98], [s * 1.25, 1.95, -5.9]];
    for (let k = 0; k < fr.length - 1; k++) bag.add(G.box, mm, rodMtx(fr[k], fr[k + 1], mt / 2));
    for (let k = 1; k < fr.length - 1; k++) bag.add(G.box, mm, mtx(fr[k][0], fr[k][1], fr[k][2], mt * 1.2, mt * 1.2, mt * 1.2));
    for (const k of [0, fr.length - 1]) bag.add(G.box, M.blackPlastic, mtx(fr[k][0], fr[k][1], fr[k][2], 0.06, 0.12, 0.15));
    bag.add(G.box, mm, rodMtx([s * 1.25, 2.32, -5.55], [s * 1.74, 2.62, -6.02], mt * 0.32));
    bag.add(G.mirrorHead2, M.blackPlastic, mtx(s * 1.6, 2.55, -6.0));
    bag.add(G.plane, M.chrome, mtx(s * 1.6, 2.55, -5.953, 0.27, 0.52, 1));
    bag.add(G.mirrorHead, M.blackPlastic, mtx(s * 1.6, 2.16, -6.0, 0.8, 0.36, 1));
  }
  // 窓の上の小さなひさし（車体色。バイザーを付けると隠れるので付けない）
  if (!cfg.visor) addTmp(tiltX(planSlab([[-1.12, -5.7], [1.12, -5.7], [1.1, -5.9], [1.02, -5.95], [-1.02, -5.95], [-1.1, -5.9]], 3.16, 0.05, 0.015), -0.05, 3.18, -5.7), paintMat);
  // 屋根の前のマーカー台と、天窓
  bag.add(G.box, M.blackPlastic, mtx(0, 3.33, -5.72, 1.95, 0.06, 0.1));
  for (const x of [-0.9, 0, 0.9]) addMarker(x, 3.4, -5.74, MC.amber, { deco: false, base: true });
  bag.add(G.box, M.blackPlastic, mtx(0, 3.415, -3.98, 0.72, 0.04, 0.5));
  bag.add(G.box, M.glassDark, mtx(0, 3.43, -3.98, 0.62, 0.02, 0.4));

  // ---- キャブ内装（運転席視点用）----
  const inner = new MergeBag();
  inner.add(G.box, M.interior, mtx(0, 2.0, -5.6, 2.3, 0.32, 0.62));
  inner.add(G.box, M.interior, mtx(0.6, 2.2, -5.5, 0.6, 0.12, 0.3));
  inner.add(G.box, M.interior, mtx(0, 3.17, -5.52, 2.16, 0.16, 0.34));
  for (const s of [-1, 1]) {
    inner.add(G.box, M.interior, mtx(s * 1.07, wy, wsZ(wy) + 0.07, 0.1, 0.92 / wc, 0.08, RAKE));
    inner.add(G.plane, M.interior, mtx(s * 1.18, 1.75, -4.98, 1.84, 1.2, 1, 0, -s * PI / 2));
    inner.add(G.box, M.interior, mtx(s * 1.09, 3.18, -4.95, 0.08, 0.26, 1.6));
    inner.add(G.box, M.interior, mtx(s * 1.1, 2.64, -4.42, 0.08, 0.9, 0.12));
    inner.add(G.box, M.seat, mtx(s * 0.6, 1.75, -4.45, 0.6, 0.18, 0.55));
    inner.add(G.box, M.seat, mtx(s * 0.6, 2.25, -4.15, 0.58, 0.85, 0.15, -0.15));
  }
  inner.add(G.plane, M.interior, mtx(0, 2.25, -3.7, 2.3, 2.1, 1, 0, PI));
  inner.add(G.cyl, M.blackPlastic, mtx(0.6, 2.05, -5.25, 0.07, 0.6, 0.07, -0.9));
  if (cfg.interior > 0) {
    const curtain = M.curtain;
    inner.add(G.plane, curtain, mtx(0, 3.0, -5.74, 2.1, 0.24, 1));
    for (const s of [-1, 1]) {
      inner.add(G.plane, curtain, mtx(s * 1.02, 2.66, -5.72, 0.2, 0.9, 1));
      inner.add(G.plane, curtain, mtx(s * 1.11, 3.0, -5.05, 1.1, 0.25, 1, 0, -s * PI / 2));
    }
    // シャンデリア
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * PI * 2;
      addMarker(Math.cos(a) * 0.11, 2.92 + (k % 2) * 0.05, -4.9 + Math.sin(a) * 0.11, k % 2 ? MC.white : MC.pink, { phase: k / 7, inner: true });
    }
    addMarker(0, 2.85, -4.9, MC.white, { inner: true });
    inner.add(G.cyl, M.chrome, mtx(0, 3.08, -4.9, 0.02, 0.22, 0.02));
  }
  inner.build(body, owned.geos);
  // ハンドル
  const wheelGeo = new THREE.TorusGeometry(0.23, 0.024, 8, 28);
  owned.geos.push(wheelGeo);
  const steerWheel = new THREE.Mesh(wheelGeo, M.blackPlastic);
  steerWheel.position.set(0.6, 2.22, -5.05);
  steerWheel.rotation.set(-0.95, 0, 0, 'YXZ');
  const spoke = new THREE.Mesh(G.box, M.blackPlastic);
  spoke.scale.set(0.44, 0.03, 0.02);
  steerWheel.add(spoke);
  body.add(steerWheel);

  // ---- 荷箱（ウイング）：上枠・一段引っ込んだ絵の板・あおり・根太 ----
  const boxF = -3.5, boxR = 5.95, boxB = 1.2, boxT = 3.78, hw = 1.245;
  const boxL = boxR - boxF, boxH = boxT - boxB, boxZ = (boxF + boxR) / 2, boxY = (boxB + boxT) / 2;
  const artF = boxF + 0.22, artR = boxR - 0.22, artB = 1.46, artT = 3.66;
  const sb = cfg.sideBumper || 0;
  const art = cfg.boxArt || 0;
  // 手描き風の大絵は左右で別の構図（運転席側 R・助手席側 L）
  const sideMats = {};
  for (const s of [-1, 1]) {
    if (art === 0) sideMats[s] = M.alu;
    else if (art === 4) sideMats[s] = M.chrome;
    else {
      const t = ownT(makeBoxArt(art, name, s > 0 ? 'R' : 'L'));
      sideMats[s] = ownM(new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.42, metalness: 0.05, clearcoat: 0.45, clearcoatRoughness: 0.14, envMap: assets.env, envMapIntensity: 0.45, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.16 }));
    }
  }
  const fenderMat = chromeOpt ? M.chrome : M.blackPlastic;
  const archMat = sb ? glowMat(LC.pink, 3.0) : null;
  for (const s of [-1, 1]) {
    bag.add(G.plane, sideMats[s], mtx(s * hw, (artB + artT) / 2, (artF + artR) / 2, artR - artF, artT - artB, 1, 0, s * PI / 2));
    if (art === 4) {
      const lt = ownT(T.makeChromeLetteringTexture(name));
      const lm = ownM(new THREE.MeshStandardMaterial({ map: lt, transparent: true, roughness: 0.3, metalness: 0.5, envMap: assets.env, alphaTest: 0.05 }));
      bag.add(G.plane, lm, mtx(s * (hw + 0.006), (artB + artT) / 2, (artF + artR) / 2, artR - artF, artT - artB, 1, 0, s * PI / 2));
    }
    for (const [z0, z1] of [[boxF, artF], [artR, boxR]]) bag.add(G.plane, M.aluPlain, mtx(s * hw, boxY, (z0 + z1) / 2, z1 - z0, boxH, 1, 0, s * PI / 2));
    // 上枠（丸みのあるレール）と絵の下の帯
    bag.add(G.box, trimMat, mtx(s * (hw + 0.02), boxT - 0.07, boxZ, 0.06, 0.14, boxL + 0.02));
    bag.add(G.cylHi, trimMat, mtx(s * hw, boxT - 0.005, boxZ, 0.1, boxL + 0.02, 0.1, PI / 2));
    bag.add(G.box, trimMat, mtx(s * (hw + 0.03), artB - 0.005, boxZ, 0.05, 0.045, boxL));
    // あおり（横の溝と留め具）
    bag.add(G.box, chromeOpt ? M.chrome : M.aluPlain, mtx(s * (hw + 0.02), 1.32, boxZ, 0.05, 0.24, boxL));
    if (chromeOpt) bag.add(uvPlaneTmp(boxL - 0.1, 0.13), M.chromeUroko, mtx(s * (hw + 0.047), 1.32, boxZ, 1, 1, 1, 0, s * PI / 2));
    else for (const y of [1.28, 1.36]) bag.add(G.box, M.darkMetal, mtx(s * (hw + 0.046), y, boxZ, 0.006, 0.014, boxL - 0.1));
    for (const z of [boxF + 0.9, boxZ - 1.6, boxZ + 1.6, boxR - 0.9]) {
      bag.add(G.box, M.chrome, mtx(s * (hw + 0.058), 1.39, z, 0.03, 0.09, 0.08));
      bag.add(G.box, M.darkMetal, mtx(s * (hw + 0.052), 1.26, z, 0.02, 0.08, 0.05));
    }
    // 角柱
    for (const z of [boxF + 0.06, boxR - 0.06]) bag.add(G.box, trimMat, mtx(s * hw, boxY, z, 0.1, boxH, 0.12));
    // サイドガード／サイドバンパー（前バンパーの下端の高さで線をつなぐ）
    if (sb === 0) {
      const bm = chromeOpt ? M.chrome : M.aluPlain;
      bag.add(G.box, bm, mtx(s * 1.2, 0.66, 0, 0.05, 0.12, 4.5));
      bag.add(G.box, bm, mtx(s * 1.2, 0.94, 0, 0.05, 0.1, 4.5));
      if (chromeOpt) bag.add(uvPlaneTmp(4.4, 0.18), M.chromeUroko, mtx(s * 1.19, 0.8, 0, 1, 1, 1, 0, s * PI / 2));
      for (const z of [-2.0, 0, 2.0]) bag.add(G.box, M.darkMetal, mtx(s * 1.08, 0.8, z, 0.2, 0.4, 0.05));
      for (const z of [-2.24, 2.24]) bag.add(G.box, bm, mtx(s * 1.2, 0.8, z, 0.05, 0.4, 0.04));
    } else {
      // 地面に近い高さで前後へ続く鏡面板と、横長の発光窓
      const tall = sb === 2, sl = 4.52, top = tall ? 1.12 : 1.0;
      addTmp(sideBumperGeo(s, tall, sl), M.chrome);
      bag.add(G.cyl, M.chrome, rodMtx([s * 1.255, top, -sl / 2 + 0.12], [s * 1.255, top, sl / 2 - 0.12], 0.035));
      for (const z of [-1.8, 0, 1.8]) bag.add(G.box, M.darkMetal, mtx(s * 1.02, 0.75, z, 0.24, 0.3, 0.06));
      if (tall) bag.add(uvPlaneTmp(3.9, 0.56), M.chromeUroko, mtx(s * 1.303, 0.73, 0, 1, 1, 1, 0, s * PI / 2));
      const wy = tall ? 0.73 : 0.68, wl = tall ? 1.1 : 0.98, wh = tall ? 0.2 : 0.16;
      const hexBack = hexWindow(wl + 0.06, wh + 0.06), hexLit = hexWindow(wl, wh);
      tmpGeos.push(hexBack, hexLit);
      for (const z of [-1.4, 0, 1.4]) {
        bag.add(hexBack, M.blackPlastic, mtx(s * 1.306, wy, z, 1, 1, 1, 0, s * PI / 2));
        bag.add(hexLit, glowMat(LC.mint, 2.2), mtx(s * 1.309, wy, z, 1, 1, 1, 0, s * PI / 2));
        panelGlow(s * 1.36, wy, z, LC.mint, 0.85);
      }
      // 後輪の後ろまで低い線をつなぐ短い鏡面板
      bag.add(G.box, M.chrome, mtx(s * 1.25, 0.62, 5.33, 0.06, 0.44, 0.86));
      if (sb === 1) {
        for (let k = 0; k < 8; k++) addMarker(s * 1.31, 0.44, -1.93 + k * 0.55, MC.amber, { phase: k / 8, rim: 'x', sz: 0.7 });
      } else {
        for (let k = 0; k < 9; k++) {
          addMarker(s * 1.31, 1.0, -2.0 + k * 0.5, rainbowBand(k, 9), { phase: k / 9, rim: 'x', sz: 0.8 });
          addMarker(s * 1.31, 0.44, -2.0 + k * 0.5, rainbowBand(k, 9), { phase: k / 9 + 0.5, rim: 'x', sz: 0.8 });
        }
      }
      // タイヤに沿う桃色のアーチ
      bag.add(G.archGlowFront, archMat, mtx(s * (CAB.hw + 0.022), 0.52, -4.6));
      bag.add(G.archGlowMid, archMat, mtx(s * 1.285, 0.52, -2.9));
      bag.add(G.archGlowA, archMat, mtx(s * 1.275, 0.52, 2.9));
      bag.add(G.archGlowB, archMat, mtx(s * 1.275, 0.52, 4.2));
      bag.add(G.cyl, archMat, rodMtx([s * 1.275, 1.195, 2.9], [s * 1.275, 1.195, 4.2], 0.036));
      for (const [z, y] of [[-4.6, 1.23], [-2.9, 1.2], [3.55, 1.2]]) panelGlow(s * 1.34, y, z, LC.pink, 0.9);
    }
    // タイヤを包むフェンダー
    bag.add(G.fender2, fenderMat, mtx(s * 1.05, 0, 0));
    bag.add(G.fenderRear, fenderMat, mtx(s * 0.93, 0, 0));
  }
  // 床と根太（横から覗く骨組み）
  bag.add(G.box, M.darkMetal, mtx(0, 1.165, boxZ, 2.2, 0.07, boxL));
  for (let z = boxF + 0.25; z < boxR - 0.15; z += 0.45) bag.add(G.box, M.darkMetal, mtx(0, 1.14, z, 2.42, 0.08, 0.07));
  // 屋根：中央の梁と横リブ
  bag.add(G.plane, M.aluPlain, mtx(0, boxT, boxZ, 2 * hw, boxL, 1, -PI / 2));
  bag.add(G.box, trimMat, mtx(0, boxT + 0.03, boxZ, 0.16, 0.06, boxL));
  for (let z = boxF + 0.4; z < boxR - 0.3; z += 0.62) bag.add(G.box, M.steelWheel, mtx(0, boxT + 0.012, z, 2 * hw - 0.1, 0.024, 0.05));
  // 箱の前面（キャブの上に見える部分）
  bag.add(G.plane, M.aluPlain, mtx(0, boxY, boxF, 2 * hw, boxH, 1, 0, PI));
  for (const y of [3.52, 3.66]) bag.add(G.box, M.steelWheel, mtx(0, y, boxF - 0.012, 2 * hw - 0.1, 0.03, 0.024));
  if (!tr) bag.add(G.box, trimMat, mtx(0, boxT - 0.04, boxF - 0.03, 2 * hw + 0.02, 0.1, 0.07));

  // ---- 後ろ姿：引っ込んだ観音扉（三面目の大絵）、ヒンジ・ロック棒とハンドル、厚い枠と庇 ----
  const rl = cfg.rear || 0;
  const dW = 2 * (hw - 0.13), dB = boxB + 0.14, dT = boxT - 0.16, dY = (dB + dT) / 2, dH = dT - dB;
  const rearTex = ownT(art >= 1 && art <= 3 ? makeRearArt(art, name) : T.makeRearDoorTexture(name, art));
  if (art === 4) {
    bag.add(G.plane, M.chrome, mtx(0, dY, boxR + 0.002, dW, dH, 1));
    const rlm = ownM(new THREE.MeshStandardMaterial({ map: rearTex, transparent: true, alphaTest: 0.05, roughness: 0.3, metalness: 0.5, envMap: assets.env }));
    bag.add(G.plane, rlm, mtx(0, dY, boxR + 0.006, dW, dH, 1));
  } else {
    const rearMat = ownM(new THREE.MeshStandardMaterial(art
      ? { map: rearTex, roughness: 0.4, metalness: 0.08, envMap: assets.env, envMapIntensity: 0.45, emissive: 0xffffff, emissiveMap: rearTex, emissiveIntensity: 0.14 }
      : { map: rearTex, roughness: 0.4, metalness: 0.35, envMap: assets.env, envMapIntensity: 0.5 }));
    bag.add(G.plane, rearMat, mtx(0, dY, boxR + 0.002, dW, dH, 1));
  }
  // 角枠：リアを飾ると枠を鏡面にして重さを出す
  const rearTrim = rl === 2 ? M.chrome : trimMat;
  for (const s of [-1, 1]) bag.add(G.box, rearTrim, mtx(s * (hw - 0.065), boxY, boxR + 0.03, 0.13, boxH, 0.1));
  bag.add(G.box, rearTrim, mtx(0, boxT - 0.08, boxR + 0.03, 2 * hw, 0.16, 0.1));
  bag.add(G.box, rearTrim, mtx(0, boxB + 0.07, boxR + 0.03, 2 * hw, 0.14, 0.1));
  addTmp(tiltX(planSlab([[-hw - 0.03, boxR - 0.02], [hw + 0.03, boxR - 0.02], [hw + 0.03, boxR + 0.12], [hw - 0.03, boxR + 0.17], [-hw + 0.03, boxR + 0.17], [-hw - 0.03, boxR + 0.12]], boxT - 0.005, 0.035, 0.01), 0.1, boxT, boxR), rearTrim);
  bag.add(G.box, M.blackPlastic, mtx(0, dY, boxR + 0.006, 0.014, dH, 0.006));
  for (const x of [-0.022, 0.022]) bag.add(G.box, trimMat, mtx(x, dY, boxR + 0.012, 0.018, dH, 0.012));
  const rodMat = chromeOpt ? M.chrome : M.aluPlain;
  for (const s of [-1, 1]) {
    for (const y of [1.55, 2.2, 2.85, 3.38]) {
      bag.add(G.box, trimMat, mtx(s * 1.06, y, boxR + 0.02, 0.12, 0.07, 0.035));
      bag.add(G.cyl, trimMat, mtx(s * 1.1, y, boxR + 0.045, 0.04, 0.1, 0.04));
    }
    for (const x of [s * 0.3, s * 0.8]) {
      bag.add(G.cyl, rodMat, rodMtx([x, dB + 0.02, boxR + 0.05], [x, dT - 0.02, boxR + 0.05], 0.02));
      for (const y of [dB + 0.06, dT - 0.06]) bag.add(G.box, M.darkMetal, mtx(x, y, boxR + 0.04, 0.08, 0.1, 0.05));
      for (const y of [1.95, 2.95]) bag.add(G.box, rodMat, mtx(x, y, boxR + 0.035, 0.07, 0.035, 0.035));
      bag.add(G.cyl, rodMat, rodMtx([x, 2.2, boxR + 0.075], [x - s * 0.2, 2.08, boxR + 0.075], 0.016));
      bag.add(G.box, rodMat, mtx(x - s * 0.21, 2.08, boxR + 0.05, 0.04, 0.06, 0.05));
    }
    addMarker(s * (hw - 0.065), boxT - 0.12, boxR + 0.1, MC.red, { deco: false, base: true });
  }
  // テール台・ナンバー・突入防止バー
  bag.add(G.box, M.darkMetal, mtx(0, 0.92, boxR - 0.12, 2.36, 0.24, 0.14));
  for (const s of [-1, 1]) bag.add(G.box, M.darkMetal, mtx(s * 0.45, 0.92, boxR - 0.3, 0.12, 0.2, 0.3));
  bag.add(G.box, M.darkMetal, mtx(0, 0.47, boxR - 0.16, 2.3, 0.14, 0.1));
  for (const s of [-1, 1]) {
    bag.add(G.box, M.darkMetal, mtx(s * 0.6, 0.67, boxR - 0.2, 0.08, 0.34, 0.08));
    bag.add(G.plane, reflMat, mtx(s * 0.62, 0.47, boxR - 0.108, 0.42, 0.06, 1));
  }
  for (const s of [-1, 1]) {
    if (rl === 0) {
      bag.add(G.tailUnit, M.blackPlastic, mtx(s * 0.8, 0.92, boxR + 0.01));
      bag.add(G.box, tailMat, mtx(s * 0.8, 0.92, boxR + 0.072, 0.22, 0.13, 0.008));
      bag.add(G.box, lensWhite, mtx(s * 0.6, 0.92, boxR + 0.072, 0.12, 0.13, 0.008));
      lamps.push({ x: s * 0.8, y: 0.92, z: boxR + 0.12, kind: 'tail' });
      addMarker(s * 1.0, 0.92, boxR + 0.1, MC.amber, { deco: false, turn: s, rim: 'z' }); // リアウインカー
    } else {
      // 横一線の多連丸テール（ナンバーをはさんで左右4灯ずつ）
      bag.add(G.box, M.chrome, mtx(s * 0.755, 0.94, boxR - 0.02, 0.99, 0.3, 0.08));
      bag.add(G.box, M.blackPlastic, mtx(s * 0.755, 0.94, boxR + 0.022, 0.93, 0.23, 0.006));
      for (let k = 0; k < 4; k++) {
        const x = s * (0.4 + k * 0.23);
        bag.add(G.lampCup, M.chrome, mtx(x, 0.94, boxR + 0.022, 0.85, 0.85, 1, 0, PI));
        bag.add(G.lens, tailMat, mtx(x, 0.94, boxR + 0.05, 0.15, 0.15, 0.02));
        lamps.push({ x, y: 0.94, z: boxR + 0.12, kind: 'tail' });
      }
      addMarker(s * 1.12, 1.16, boxR + 0.07, MC.amber, { deco: false, turn: s, rim: 'z' }); // リアウインカー
    }
  }
  if (rl === 2) {
    const rt = ownT(T.makeAndonTexture(name, 1));
    const rm = ownM(new THREE.MeshBasicMaterial({ map: rt, color: new THREE.Color(1.5, 1.5, 1.5) }));
    andonMats.push(rm);
    bag.add(G.box, M.chrome, mtx(0, 0.66, boxR - 0.06, 1.3, 0.24, 0.08));
    bag.add(G.plane, rm, mtx(0, 0.66, boxR - 0.018, 1.2, 0.19, 1));
    // 庇の下に白〜薄紫の灯列、下段に琥珀の連灯
    for (let k = 0; k < 10; k++) {
      addMarker(-1.1 + k * 0.245, boxT - 0.24, boxR + 0.07, k % 2 ? MC.lav : MC.white, { phase: k / 10, rim: 'z', sz: 0.85 });
      addMarker(-1.1 + k * 0.245, 0.47, boxR - 0.1, MC.amber, { phase: k / 10 + 0.5, rim: 'z', sz: 0.75 });
    }
  }

  // ---- 泥除け ----
  const longFlap = cfg.mudflap > 0;
  const flapMat = longFlap ? ownM(new THREE.MeshStandardMaterial({ map: ownT(T.makeMudflapTexture(name)), roughness: 0.8, side: THREE.DoubleSide })) : M.rubber;
  for (const s of [-1, 1]) {
    const fh = longFlap ? 1.06 : 0.55, fz = 5.0;
    bag.add(G.plane, flapMat, mtx(s * 0.93, 1.12 - fh / 2, fz, 0.58, fh, 1));
    if (!longFlap) bag.add(G.plane, flapMat, mtx(s * 0.93, 1.12 - fh / 2, fz, 0.58, fh, 1, 0, PI));
    bag.add(G.box, longFlap ? M.chrome : M.darkMetal, mtx(s * 0.93, 1.13, fz, 0.64, 0.05, 0.05));
    if (longFlap) for (const x of [0.64, 1.22]) bag.add(G.box, M.chrome, mtx(s * x, 1.12 - fh / 2, fz + 0.005, 0.02, fh, 0.012));
  }

  // ---- 前バンパー（幅いっぱいの低く厚い角型。袖の立ち上がり・中央の額・埋め込みの角灯・最下段だけ琥珀の連灯）----
  bag.add(G.box, M.blackPlastic, mtx(0, 1.06, -5.9, 2.3, 0.2, 0.06));
  const bl = cfg.bumper || 0;
  let bumperFront, plateY, plateZ;
  const cellTmp = (w, h, c) => { const g = cellPlane(w, h, c); tmpGeos.push(g); return g; };
  const PINKW = [1, 0.72, 0.86];
  // 角型バンパーの正面：上縁のハイライトと段、中央の額、内側の横長の角灯（上＝桃白、下＝霧灯）、両端の縦長の白い角灯、最下段の琥珀の連灯
  const bumperFace = (F, hwF, y0, y1, ends, nAmber) => {
    const yc = (y0 + y1) / 2;
    bag.add(G.box, M.chrome, mtx(0, y1 - 0.025, F - 0.012, 2 * hwF + 0.02, 0.05, 0.05));
    bag.add(G.box, M.blackPlastic, mtx(0, y1 - 0.085, F - 0.002, 2 * hwF - 0.04, 0.022, 0.006));
    bag.add(G.box, M.chrome, mtx(0, yc + 0.01, F - 0.015, 0.62, 0.36, 0.03));
    bag.add(G.box, M.blackPlastic, mtx(0, yc + 0.01, F - 0.031, 0.52, 0.28, 0.004));
    const wx = 0.37, wr = ends ? hwF - 0.3 : hwF - 0.08, ww = wr - wx, wcx = wx + ww / 2;
    for (const s of [-1, 1]) {
      bag.add(G.box, M.blackPlastic, mtx(s * wcx, yc + 0.11, F - 0.003, ww + 0.04, 0.18, 0.008));
      bag.add(cellTmp(ww, 0.14, 0.07), lampMat(assets.tex.lampSq, PINKW, 1.6), mtx(s * wcx, yc + 0.11, F - 0.009, 1, 1, 1, 0, PI));
      panelGlow(s * wcx, yc + 0.11, F - 0.06, PINKW, 0.8);
      bag.add(G.box, M.blackPlastic, mtx(s * wcx, yc - 0.11, F - 0.003, ww + 0.04, 0.16, 0.008));
      bag.add(G.box, M.chrome, mtx(s * wcx, yc - 0.11, F - 0.009, ww, 0.12, 0.006));
      bag.add(G.box, fogMat, mtx(s * wcx, yc - 0.11, F - 0.013, ww - 0.04, 0.08, 0.006));
      lamps.push({ x: s * wcx, y: yc - 0.11, z: F - 0.08, kind: 'fog' });
      if (ends) {
        const ex = s * (hwF - 0.14), eh = y1 - y0 - 0.26;
        bag.add(G.box, M.blackPlastic, mtx(ex, yc, F - 0.003, 0.22, eh + 0.06, 0.008));
        bag.add(cellTmp(0.18, eh, 0.09), lampMat(assets.tex.lampSq, LC.white, 1.6), mtx(ex, yc, F - 0.009, 1, 1, 1, 0, PI));
        panelGlow(ex, yc, F - 0.06, LC.white, 0.85);
      }
    }
    for (let k = 0; k < nAmber; k++) {
      const x = -(hwF - 0.1) + (k / (nAmber - 1)) * 2 * (hwF - 0.1);
      addMarker(x, y0 + 0.075, F - 0.012, MC.amber, { phase: k / nAmber, rim: 'z', sz: 0.65 });
    }
    plateY = yc + 0.01; plateZ = F - 0.035;
  };
  // 横に斜めに並ぶ3つの弾丸形ランプ
  const bullets = (s, x, zs, ys) => zs.forEach((z, k) => {
    bag.add(G.bullet, M.chrome, mtx(s * x, ys[k], z));
    addMarker(s * x, ys[k], z - 0.012, LC.white, { phase: k / 3, sz: 0.55 });
  });
  if (bl === 0) {
    addTmp(planSlab([[-1.25, -5.93], [1.25, -5.93], [1.25, -6.04], [1.18, -6.1], [-1.18, -6.1], [-1.25, -6.04]], 0.84, 0.2, 0.02), M.darkMetal);
    addTmp(planSlab([[-1.23, -5.93], [1.23, -5.93], [1.23, -6.08], [1.14, -6.16], [-1.14, -6.16], [-1.23, -6.08]], 0.62, 0.22, 0.02), M.darkMetal);
    bag.add(G.box, M.aluPlain, mtx(0, 1.04, -6.075, 2.2, 0.012, 0.035));
    bag.add(G.box, M.aluPlain, mtx(0, 0.843, -6.135, 2.1, 0.008, 0.04));
    for (const s of [-1, 1]) {
      bag.add(G.box, M.blackPlastic, mtx(s * 0.92, 0.73, -6.158, 0.32, 0.11, 0.012));
      bag.add(G.box, lensAmber, mtx(s * 0.92, 0.73, -6.166, 0.28, 0.075, 0.01));
    }
    bumperFront = -6.16; plateY = 0.73; plateZ = -6.172;
  } else if (bl === 1) {
    // 低い角型のメッキバンパー（中ほどに段、小さな袖）
    const plan = (f, c) => [[-1.27, -5.93], [1.27, -5.93], [1.27, c], [1.2, f], [-1.2, f], [-1.27, c]];
    addTmp(planSlab(plan(-6.2, -6.12), 0.48, 0.58, 0.025), M.chrome);
    bag.add(G.box, M.blackPlastic, mtx(0, 0.77, -6.202, 2.3, 0.09, 0.008));
    addTmp(planDeck(plan(-6.17, -6.09).map(([x, z]) => [x * 0.97, z]), 1.062), M.chromeUroko);
    for (const s of [-1, 1]) bag.add(G.box, M.chrome, mtx(s * 1.285, 1.17, -6.06, 0.06, 0.26, 0.24));
    [-1.05, -0.75, -0.45, 0.45, 0.75, 1.05].forEach((x, k) => addMarker(x, 0.77, -6.212, MC.amber, { phase: k / 6, rim: 'z', sz: 0.75 }));
    bumperFront = -6.22; plateY = 0.77; plateZ = -6.215;
  } else if (bl === 2) {
    // 幅いっぱいの低く厚い角型：袖を立ち上げ、正面に角灯を埋める
    const F = -6.25;
    const P = [[-1.29, -5.93], [1.29, -5.93], [1.29, -6.17], [1.21, F], [-1.21, F], [-1.29, -6.17]];
    addTmp(planSlab(P, 0.4, 0.7, 0.03), M.chrome);
    addTmp(planDeck(P.map(([x, z]) => [x * 0.97, z === F ? z + 0.03 : z]), 1.102), M.chromeUroko);
    addTmp(planSlab(P.map(([x, z]) => [x * 0.95, z === F ? z + 0.04 : z]), 0.33, 0.07, 0.012), M.blackPlastic);
    bumperFace(F, 1.21, 0.4, 1.1, true, 12);
    for (const s of [-1, 1]) {
      bag.add(G.box, M.chrome, mtx(s * 1.285, 1.31, -6.1, 0.06, 0.46, 0.3));
      bag.add(G.box, glowMat(LC.white, 2.2), mtx(s * 1.285, 1.31, -6.252, 0.035, 0.34, 0.006));
      panelGlow(s * 1.285, 1.31, -6.3, LC.white, 0.6);
      bullets(s, 1.33, [-6.12, -6.02, -5.92], [0.62, 0.8, 0.98]);
    }
    bumperFront = -6.275;
  } else {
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
      bag.add(G.box, M.blackPlastic, mtx(mx + s * nx * 0.003, 0.76, mz + nz * 0.003, 0.28, 0.56, 0.008, 0, ry));
      bag.add(cellTmp(0.22, 0.5, 0.11), lampMat(assets.tex.lampSq, LC.white, 1.6), mtx(mx + s * nx * 0.009, 0.76, mz + nz * 0.009, 1, 1, 1, 0, ry));
      panelGlow(mx + s * nx * 0.06, 0.76, mz + nz * 0.06, LC.white, 0.85);
      for (const u of [0.2, 0.5, 0.8]) addMarker(s * (hf + ex * u + nx * 0.012), 0.455, F + ez * u + nz * 0.012, MC.amber, { phase: u, sz: 0.65 });
      bag.add(G.box, M.chrome, mtx(s * 1.33, 1.38, -6.25, 0.06, 0.5, 0.5));
      bag.add(G.box, glowMat(LC.white, 2.2), mtx(s * 1.33, 1.38, -6.502, 0.035, 0.38, 0.006));
      panelGlow(s * 1.33, 1.38, -6.55, LC.white, 0.6);
      bullets(s, 1.4, [-6.45, -6.3, -6.15], [0.6, 0.78, 0.96]);
    }
    bumperFront = -7.015;
  }
  const plateTex = ownT(T.makePlateTexture(plate));
  const plateMat = ownM(new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.4, emissive: 0xffffff, emissiveMap: plateTex, emissiveIntensity: 0.15 }));
  bag.add(G.plane, plateMat, mtx(0, plateY, plateZ, 0.44, 0.22, 1, 0, PI));
  bag.add(G.plane, plateMat, mtx(0, 0.92, boxR - 0.044, 0.44, 0.22, 1));

  // ---- バイザー（シートキャリアよりさらに前へ飛び出す、独立した平らな庇）----
  const vz = cfg.visor || 0;
  if (vz > 0) {
    const lowF = vz === 2 ? -6.42 : -6.28, sideZ = lowF + 0.2;
    addTmp(planSlab([[-1.26, -5.79], [1.26, -5.79], [1.26, sideZ], [1.1, lowF], [-1.1, lowF], [-1.26, sideZ]], 3.17, 0.05, 0.012), M.chrome);
    bag.add(G.box, M.chrome, mtx(0, 3.195, lowF - 0.006, 2.2, 0.07, 0.03));
    for (const s of [-1, 1]) bag.add(G.box, M.chrome, mtx(s * 1.255, 3.2, (sideZ - 5.79) / 2, 0.03, 0.12, -5.79 - sideZ));
    const n = vz === 2 ? 12 : 6;
    for (let k = 0; k < n; k++) addMarker(-1.0 + (k / (n - 1)) * 2.0, 3.195, lowF - 0.03, MC.amber, { phase: k / n, rim: 'z', sz: vz === 2 ? 0.6 : 0.7 });
    if (vz === 2) {
      // 二段目と、角形のラッパ灯の並び
      addTmp(planSlab([[-1.22, -5.79], [1.22, -5.79], [1.22, -6.12], [1.06, -6.3], [-1.06, -6.3], [-1.22, -6.12]], 3.31, 0.045, 0.012), M.chrome);
      bag.add(G.box, M.chrome, mtx(0, 3.33, -6.306, 2.08, 0.05, 0.025));
      for (const x of [-1.1, -0.5, 0.5, 1.1]) bag.add(G.box, M.chrome, mtx(x, 3.265, -6.05, 0.04, 0.09, 0.04));
      for (let k = 0; k < 8; k++) {
        const x = -0.98 + k * 0.28;
        bag.add(G.trumpet, M.chrome, mtx(x, 3.425, -6.12));
        addMarker(x, 3.425, -6.235, k % 2 ? MC.lav : MC.white, { phase: k / 8, sz: 0.95 });
      }
    }
  }

  // ---- 鳥居（箱の前端に立つ門型の柱。上に反った笠木、貫と額束）----
  if (tr > 0) {
    const tz = -3.47;
    for (const s of [-1, 1]) {
      bag.add(G.box, M.chrome, mtx(s * 1.3, 2.86, tz, 0.1, 2.72, 0.1));
      bag.add(G.box, M.chrome, mtx(s * 1.3, 1.53, tz, 0.15, 0.06, 0.15));
    }
    bag.add(G.box, M.chrome, mtx(0, 4.06, tz, 2.6, 0.08, 0.07));
    bag.add(G.box, M.chrome, mtx(0, 4.27, tz, 2.84, 0.1, 0.16));
    for (const s of [-1, 1]) bag.add(G.box, M.chrome, mtx(s * 1.5, 4.31, tz, 0.3, 0.08, 0.16, 0, 0, s * 0.3));
    bag.add(G.box, M.chrome, mtx(0, 4.165, tz, 0.3, 0.14, 0.08));
    if (tr === 2) {
      // 箱の前端の縦行灯（緑白）と、笠木の灯列
      const tt = ownT(T.makeTateAndonTexture(name));
      const tm = ownM(new THREE.MeshBasicMaterial({ map: tt, color: new THREE.Color(1.6, 1.6, 1.6) }));
      andonMats.push(tm);
      for (const s of [-1, 1]) {
        const ax = s * 1.43;
        bag.add(G.box, M.chrome, mtx(ax, 2.75, tz, 0.18, 1.78, 0.22));
        bag.add(G.plane, tm, mtx(ax + s * 0.092, 2.75, tz, 0.18, 1.66, 1, 0, s * PI / 2));
        bag.add(G.plane, tm, mtx(ax, 2.75, tz - 0.112, 0.14, 1.66, 1, 0, PI));
        panelGlow(ax + s * 0.15, 2.75, tz - 0.05, LC.mint, 1.0);
      }
      for (let k = 0; k < 11; k++) addMarker(-1.2 + k * 0.24, 4.27, tz - 0.1, MC.mint, { phase: k / 11, rim: 'z', sz: 0.7 });
      addMarker(0, 4.165, tz - 0.06, MC.white, { phase: 0.5, rim: 'z' });
    }
  }

  // ---- 煙突マフラー ----
  const sk = cfg.stack || 0;
  for (const s of sk === 2 ? [-1, 1] : sk === 1 ? [1] : []) {
    const px = s * 1.33, pz = -3.69;
    bag.add(G.cyl, M.chrome, mtx(px, 2.72, pz, 0.13, 3.1, 0.13));
    bag.add(G.cyl, M.chrome, mtx(s * 1.12, 1.17, pz, 0.12, 0.42, 0.12, 0, 0, PI / 2));
    bag.add(G.cyl, M.chromeUroko, mtx(px, 2.35, pz, 0.19, 1.2, 0.19));
    bag.add(G.cyl, M.chrome, mtx(px, 4.31, pz, 0.15, 0.12, 0.15, 0.45));
    for (const y of [1.9, 2.9, 3.7]) bag.add(G.box, M.chrome, mtx(s * 1.285, y, pz + 0.05, 0.1, 0.04, 0.06));
  }

  // ---- 行灯／シートキャリア ----
  const carrier = cfg.andon === 2;
  if (cfg.andon === 1) {
    const aw = 1.45, ah = 0.36, az = -5.55, ay = 3.42 + ah / 2 + 0.06;
    const at = ownT(T.makeAndonTexture(name, 0));
    const am = ownM(new THREE.MeshBasicMaterial({ map: at, color: new THREE.Color(1.6, 1.6, 1.6) }));
    andonMats.push(am);
    bag.add(G.box, M.chrome, mtx(0, ay, az, aw + 0.08, ah + 0.08, 0.24));
    bag.add(G.plane, am, mtx(0, ay, az - 0.125, aw, ah, 1, 0, PI));
    bag.add(G.plane, am, mtx(0, ay, az + 0.125, aw, ah, 1));
    for (const x of [-aw * 0.35, aw * 0.35]) bag.add(G.box, M.chrome, mtx(x, 3.38, az, 0.06, 0.12, 0.06));
  } else if (carrier) {
    // 箱と同じくらいの高さまでキャブ上を占める大型シートキャリア：角灯3段×上下2組を前と左右へ回し、上に薄いトラス、下に太いくの字の支柱
    const y0 = 3.5, ym = 3.77, y1 = 4.04, zF = -6.0, zB = -4.2, zC = -5.6, xW = 1.34, xF = 0.96;
    const P = [[-xW, zB], [xW, zB], [xW, zC], [xF, zF], [-xF, zF], [-xW, zC]];
    addTmp(planSlab(P, y0, y1 - y0, 0.01), M.blackPlastic);
    const Po = [[-xW - 0.03, zB + 0.03], [xW + 0.03, zB + 0.03], [xW + 0.03, zC - 0.012], [xF + 0.013, zF - 0.03], [-xF - 0.013, zF - 0.03], [-xW - 0.03, zC - 0.012]];
    for (const y of [y0 - 0.02, ym - 0.018, y1 - 0.02]) addTmp(planSlab(Po, y, 0.04, 0.01), M.chrome);
    addTmp(planDeck(P.map(([x, z]) => [x * 0.98, z]), y1 + 0.022), M.chromeUroko);
    const lavW = lampMat(assets.tex.lampSq, LC.lavW, 1.5), lav = lampMat(assets.tex.lampSq, LC.lav, 1.5);
    const tU = (ym + y1) / 2, tL = (y0 + ym) / 2;
    // 正面：上段は一面、下段は中央に屋号の行灯
    bag.add(cellTmp(1.9, 0.27, 0.09), lavW, mtx(0, tU, zF - 0.006, 1, 1, 1, 0, PI));
    for (const s of [-1, 1]) bag.add(cellTmp(0.32, 0.27, 0.09), lav, mtx(s * 0.79, tL, zF - 0.006, 1, 1, 1, 0, PI));
    const at = ownT(T.makeAndonTexture(name, 1));
    const am = ownM(new THREE.MeshBasicMaterial({ map: at, color: new THREE.Color(1.6, 1.6, 1.6) }));
    andonMats.push(am);
    bag.add(G.plane, am, mtx(0, tL, zF - 0.008, 1.26, 0.28, 1, 0, PI));
    for (const x of [-0.6, 0, 0.6]) panelGlow(x, tU, zF - 0.08, LC.lavW, 0.9);
    // 斜めの袖と左右
    const wl = Math.hypot(xW - xF, zC - zF), wnx = (zC - zF) / wl, wnz = -(xW - xF) / wl;
    for (const s of [-1, 1]) {
      const ry = Math.atan2(s * wnx, wnz), mx = s * (xF + xW) / 2 + s * wnx * 0.006, mz = (zF + zC) / 2 + wnz * 0.006;
      bag.add(cellTmp(wl, 0.27, 0.09), lavW, mtx(mx, tU, mz, 1, 1, 1, 0, ry));
      bag.add(cellTmp(wl, 0.27, 0.09), lav, mtx(mx, tL, mz, 1, 1, 1, 0, ry));
      bag.add(cellTmp(zB - zC, 0.27, 0.09), lavW, mtx(s * (xW + 0.006), tU, (zB + zC) / 2, 1, 1, 1, 0, s * PI / 2));
      bag.add(cellTmp(zB - zC, 0.27, 0.09), lav, mtx(s * (xW + 0.006), tL, (zB + zC) / 2, 1, 1, 1, 0, s * PI / 2));
      panelGlow(mx + s * wnx * 0.08, (tU + tL) / 2, mz + wnz * 0.08, LC.lav, 0.9);
      for (const z of [-5.25, -4.55]) panelGlow(s * (xW + 0.08), (tU + tL) / 2, z, LC.lav, 0.85);
      // くの字の太い支柱
      for (const z of [-5.45, -4.45]) {
        bag.add(G.box, M.chrome, rodMtx([s * 1.15, 3.14, z], [s * 1.36, 3.32, z], 0.04));
        bag.add(G.box, M.chrome, rodMtx([s * 1.36, 3.3, z], [s * 1.36, y0 - 0.01, z], 0.04));
        bag.add(G.box, M.chrome, mtx(s * 1.36, 3.32, z, 0.1, 0.1, 0.1));
      }
    }
    // 上端の薄いトラス枠と小さな緑白の灯
    const T0 = y1 + 0.03, T1 = y1 + 0.14;
    const loop = [[-xF, zF], [xF, zF], [xW, zC], [xW, zB + 0.06], [-xW, zB + 0.06], [-xW, zC]];
    const pts = [];
    loop.forEach((a, i) => {
      const b = loop[(i + 1) % loop.length], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.45));
      for (let k = 0; k < n; k++) pts.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    });
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      bag.add(G.box, M.chrome, rodMtx([p[0], T0, p[1]], [p[0], T1, p[1]], 0.014));
      bag.add(G.box, M.chrome, rodMtx([p[0], T1, p[1]], [q[0], T1, q[1]], 0.012));
      bag.add(G.box, M.chrome, rodMtx([p[0], T0, p[1]], [q[0], T1, q[1]], 0.008));
      if (p[1] < zC + 0.01) addMarker(p[0], T1 + 0.02, p[1] - 0.01, MC.mint, { phase: i / pts.length, sz: 0.55 });
    });
  }

  // ---- ヤンキーホーン（シートキャリアがあればその上に載せる）----
  const nh = cfg.horn === 1 ? 3 : cfg.horn === 2 ? 5 : 0;
  for (let k = 0; k < nh; k++) {
    const len = 0.45 + k * 0.12, x = (k - (nh - 1) / 2) * 0.17;
    bag.add(G.cone, M.chrome, mtx(x, carrier ? 4.16 : 3.47, carrier ? -5.1 : -4.7, 0.13 + k * 0.015, len, 0.13 + k * 0.015, PI / 2));
  }

  // ---- 箱のマーカー（七色は前から後ろへ色の帯でそろえ、縁は緑白）----
  const zs = [];
  for (let z = boxF + 0.25; z < boxR - 0.1; z += ml >= 2 ? 0.42 : 0.5) zs.push(z);
  for (const s of [-1, 1]) {
    const x = s * (hw + 0.06);
    if (ml === 0) {
      for (const z of [-2.8, -0.5, 1.8, 4.1]) addMarker(x, 1.08, z, MC.amber, { deco: false, base: true, rim: 'x' });
    } else if (ml === 1) {
      zs.forEach((z, k) => addMarker(x, 1.08, z, MC.amber, { phase: k / zs.length, rim: 'x', sz: 0.8 }));
    } else {
      zs.forEach((z, k) => {
        addMarker(x, 1.1, z, rainbowBand(k, zs.length), { phase: k / zs.length, rim: 'x', sz: 0.85 });
        if (!sb) addMarker(x - s * 0.04, 0.6, z * 0.5, rainbowBand(k, zs.length), { phase: k / zs.length + 0.3, sz: 0.8 });
      });
      if (ml === 3) {
        for (let y = boxB + 0.25; y < boxT - 0.1; y += 0.32) {
          addMarker(x, y, boxF + 0.03, MC.mint, { phase: y / 4, sz: 0.8 });
          addMarker(x, y, boxR - 0.03, MC.red, { phase: y / 4 + 0.5, sz: 0.8 });
        }
        zs.forEach((z, k) => addMarker(x, boxT - 0.04, z, MC.mint, { phase: k / zs.length + 0.6, sz: 0.8 }));
      }
    }
  }
  // ---- 影 ----
  const shadow = new THREE.Mesh(G.plane, M.shadowBlob);
  shadow.rotation.x = -PI / 2;
  shadow.position.set(0, 0.03, 0);
  shadow.scale.set(3.6, 14.5, 1);
  root.add(shadow);
  // タイヤの接地影：路面に締まった影を落として車体を地面に据える（車体の揺れには付いていかない）
  const contact = new MergeBag();
  for (const s of [-1, 1]) {
    for (const z of [-4.6, -2.9]) {
      contact.add(G.plane, M.shadowBlob, mtx(s * 1.03, 0.034, z, 0.95, 1.5, 1, -PI / 2));
      contact.add(G.plane, M.contactShadow, mtx(s * 1.05, 0.036, z, 0.42, 0.62, 1, -PI / 2));
    }
    for (const z of [2.9, 4.2]) {
      contact.add(G.plane, M.shadowBlob, mtx(s * 0.93, 0.034, z, 1.25, 1.55, 1, -PI / 2));
      contact.add(G.plane, M.contactShadow, mtx(s * 0.93, 0.036, z, 0.72, 0.62, 1, -PI / 2));
    }
  }
  contact.build(root, owned.geos);

  bag.build(body, owned.geos);
  for (const g of tmpGeos) g.dispose();

  // ---- 足まわり：断面から作ったタイヤと皿形ホイール（前輪は1本ずつ操舵、後ろ二軸は4本まとめて回す）----
  const wheels = [];
  const rimMat = chromeOpt ? M.chrome : M.steelWheel;
  const mkWheel = (x, z, steer, list) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.52, z);
    const spin = new THREE.Group();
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
    root.add(pivot);
    wheels.push({ pivot, spin, steer });
  };
  for (const [z, st] of [[-4.6, 1], [-2.9, 0.62]]) for (const s of [-1, 1]) mkWheel(s * 1.05, z, st, [[0, s, false, chromeOpt]]);
  for (const z of [2.9, 4.2]) mkWheel(0, z, 0, [-1, 1].flatMap((s) => [[s * 1.08, s, false, chromeOpt], [s * 0.78, s, true, false]]));

  // ---- マーカー（インスタンス）----
  const im = new THREE.InstancedMesh(G.markerSq, M.marker, markers.length);
  const col = new THREE.Color();
  markers.forEach((mk, i) => {
    im.setMatrixAt(i, new THREE.Matrix4().makeScale(mk.sz, mk.sz, mk.sz).setPosition(mk.x, mk.y, mk.z));
    im.setColorAt(i, col.setRGB(0, 0, 0));
  });
  im.computeBoundingSphere();
  body.add(im);
  // マーカーのメッキ縁
  const rimmed = markers.filter((m) => m.rim);
  if (rimmed.length) {
    const rimIm = new THREE.InstancedMesh(G.markerBezel, M.chrome, rimmed.length);
    const rq = new THREE.Quaternion(), ry = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), PI / 2);
    const rp = new THREE.Vector3(), rs = new THREE.Vector3(), rm = new THREE.Matrix4();
    rimmed.forEach((mk, i) => {
      if (mk.rim === 'x') rp.set(mk.x - Math.sign(mk.x) * 0.03 * mk.sz, mk.y, mk.z);
      else rp.set(mk.x, mk.y, mk.z - Math.sign(mk.z) * 0.03 * mk.sz);
      rimIm.setMatrixAt(i, rm.compose(rp, mk.rim === 'x' ? ry : rq, rs.setScalar(mk.sz)));
    });
    rimIm.computeBoundingSphere();
    body.add(rimIm);
    owned.inst = rimIm;
  }

  // 光のにじみ（点スプライト）と濡れた路面への映り込み（縦の筋）
  const glowSrc = markers.map((mk, i) => ({ ...mk, mi: i })).filter((mk) => !mk.inner);
  for (const P of panelGlows) glowSrc.push(P);
  for (const L of lamps) glowSrc.push(L);
  const nGlow = glowSrc.length;
  const haloPos = new Float32Array(nGlow * 3), haloCol = new Float32Array(nGlow * 3), haloSize = new Float32Array(nGlow);
  const haloOf = new Int32Array(markers.length).fill(-1);
  const LAMP_SIZE = { head: 1.5, tail: 0.75, fog: 1.0 };
  glowSrc.forEach((g, j) => {
    let ox = 0, oy = 0, oz = 0;
    if (g.kind === 'panel') { /* 位置は呼び出し側で面の外へ出してある */ }
    else if (g.kind) oz = Math.sign(g.z) * 0.02;
    else if (g.rim === 'x') ox = Math.sign(g.x) * 0.08;
    else if (g.rim === 'z' || Math.abs(g.z) > 5.4) oz = Math.sign(g.z) * 0.08;
    else if (g.y > 3.6) oy = 0.06;
    else ox = Math.sign(g.x) * 0.08;
    haloPos.set([g.x + ox, g.y + oy, g.z + oz], j * 3);
    haloSize[j] = g.kind === 'panel' ? g.size : g.kind ? LAMP_SIZE[g.kind] : 0.62 * g.sz;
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
      const dir = g.z < -5.3 ? -1 : 1;
      const len = Math.min(4.2, 0.9 + g.y * 1.1);
      const start = g.z + dir * (0.15 + g.y * 0.22);
      const side = g.rim === 'x' ? Math.sign(g.x) * 0.06 : 0;
      sp.set(g.x + side, 0.035, start + dir * len / 2);
      ss.set(0.16 + g.y * 0.03, 1, len);
      streaks.setMatrixAt(i, sm.compose(sp, dir > 0 ? sq : flip, ss));
      streaks.setColorAt(i, col.setRGB(0, 0, 0));
      streakOf[glowSrc.indexOf(g)] = i;
    });
  }
  streaks.computeBoundingSphere();
  streaks.renderOrder = 1;
  root.add(streaks);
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
  let glowL = null;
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
      gp.position.set(s * 1.9, 0.04, 1.0);
      gp.scale.set(3.4, 13, 1);
      root.add(gp);
      glowL = gp;
    }
    if (bl >= 2) {
      const gm = ownM(new THREE.MeshBasicMaterial({ map: assets.tex.glow, color: avg.clone().multiplyScalar(0.5 * strength * groundK), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 }));
      gm.userData.base = gm.color.clone();
      glowMats.push(gm);
      const gp = new THREE.Mesh(G.plane, gm);
      gp.rotation.x = -PI / 2;
      gp.position.set(0, 0.045, bumperFront - 1.6);
      gp.scale.set(5, 3.6, 1);
      root.add(gp);
    }
  }

  // ---- ライト ----
  const lights = [];
  let headPool = null;
  if (spot) {
    for (const s of [-1, 1]) {
      const L = new THREE.SpotLight(0xfff1dc, 0, 140, 0.42, 0.55, 1.4);
      L.position.set(s * 0.975, 1.43, -6.15);
      L.target.position.set(s * 1.2, -0.6, -40);
      root.add(L, L.target);
      lights.push(L);
    }
  } else {
    // 他車からの見た目用：路面のヘッドライト照射の擬似表現
    const pm = ownM(new THREE.MeshBasicMaterial({ map: assets.tex.pool, color: new THREE.Color(0.55, 0.52, 0.45).multiplyScalar(showroom ? 0.3 : 1), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 }));
    headPool = new THREE.Mesh(G.plane, pm);
    headPool.rotation.x = -PI / 2;
    headPool.position.set(0, 0.05, bumperFront - 14);
    headPool.scale.set(9, 24, 1);
    root.add(headPool);
  }

  // ---- 状態更新 ----
  let lastKey = '';
  const truck = {
    group: root, body, wheels, steerWheel, markers: im, lights, name,
    length: 11.9 + (-6.0 - bumperFront), front: bumperFront,
    update(dt, st) {
      const v = st.v || 0;
      for (const w of wheels) {
        w.spin.rotation.x -= (v / 0.52) * dt;
        w.pivot.rotation.y = -(st.steer || 0) * w.steer;
      }
      steerWheel.rotation.z = -(st.steer || 0) * 9;
      const lightsOn = st.lights !== false;
      const deco = st.deco !== false;
      const brake = st.brake || 0;
      const hb = lightsOn ? (st.highBeam ? 9 : 5) : 0.15;
      headMat.color.setRGB(hb, hb * 0.96, hb * 0.87);
      fogMat.color.setRGB(lightsOn && deco ? 6 : 0.2, lightsOn && deco ? 4.6 : 0.15, lightsOn && deco ? 1.2 : 0.02);
      const tl = (lightsOn ? 0.9 : 0.05) + brake * 4.5 + (st.reverse ? 1 : 0);
      tailMat.color.setRGB(tl * 1.0, tl * 0.04, tl * 0.02);
      for (const L of lights) L.intensity = lightsOn ? (st.highBeam ? 1300 : 750) : 0;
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
          else { const f = lightsOn && deco ? 1 : 0; setGlow(j, 6 * f, 4.6 * f, 1.2 * f, 0.14); }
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
        let k;
        if (mk.turn && blink === mk.turn) k = blinkOn ? 6.5 : 0.04;
        else if (mk.turn && !mk.base) k = 0.05;
        else if (mk.base) k = lightsOn ? 3.2 : 0.06;
        else if (!mk.deco) k = lightsOn ? 3 : 0.06;
        else if (!deco) k = 0.04;
        else if (chase) {
          const w = 0.5 + 0.5 * Math.sin(t * 7 - mk.phase * 12);
          k = 0.9 + 3.3 * w * w * w;
        } else k = 2.6;
        const r = mk.col[0] * k, g = mk.col[1] * k, b = mk.col[2] * k;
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
