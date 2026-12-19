import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PAINTS } from './data.js';
import * as T from './textures.js';
import { trackEnv } from './assets.js';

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
};
const RAINBOW = [MC.red, MC.amber, MC.yellow, MC.green, MC.cyan, MC.blue, MC.pink, MC.white];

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
export function setGlowQuality(assets, quality) {
  sharedTruckGeo(assets);
  assets.mat.halo.uniforms.uGain.value = quality > 0 ? 0.5 : 1;
}

// 舟形バンパー：上から見ると前の角を落とし、下側を後ろへ絞る
function bumperGeo({ backZ, frontZ, hb, hf, chZ, y0, h, slant }) {
  const sh = new THREE.Shape();
  sh.moveTo(-hb, -backZ); sh.lineTo(hb, -backZ); sh.lineTo(hb, -chZ); sh.lineTo(hf, -frontZ); sh.lineTo(-hf, -frontZ); sh.lineTo(-hb, -chZ); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.035, bevelSegments: 2, curveSegments: 1 });
  g.rotateX(-PI / 2);
  g.translate(0, y0, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    if (z > backZ - 0.15) continue;
    const t = Math.min(1, Math.max(0, (y0 + h - p.getY(i)) / h));
    p.setZ(i, z + slant * t * t);
    p.setX(i, p.getX(i) * (1 - 0.05 * t * t));
  }
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  return g;
}
const faceZ = (b, y) => { const t = Math.min(1, Math.max(0, (b.y0 + b.h - y) / b.h)); return b.frontZ - 0.035 + b.slant * t * t; };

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
    G.marker = new THREE.SphereGeometry(0.066, 10, 7);
    G.markerRim = new THREE.TorusGeometry(0.074, 0.017, 6, 14);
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
}

// ----- デコトラ本体 -----
export function buildDecoTruck(cfg, assets, { name = '北斗丸', spot = false, plate = '18-08' } = {}) {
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
  const addMarker = (x, y, z, col, opt = {}) => markers.push({ x, y, z, col, deco: opt.deco !== false, phase: opt.phase ?? 0, base: opt.base || false, rim: opt.rim || null, turn: opt.turn || 0, inner: opt.inner || false });

  const paintIdx = cfg.paint || 0;
  const paint = PAINTS[paintIdx];
  const paintMat = ownM(new THREE.MeshPhysicalMaterial({
    color: paint.color, metalness: paint.metal, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06,
    envMap: assets.env, envMapIntensity: 1.0,
  }));
  const chromeOpt = cfg.chrome > 0;
  const trimMat = chromeOpt ? M.chrome : M.aluPlain;

  // ---- シャシー ----
  for (const x of [-0.45, 0.45]) bag.add(G.box, M.darkMetal, mtx(x, 0.88, 0.1, 0.18, 0.28, 11.4));
  bag.add(G.box, M.darkMetal, mtx(0, 0.62, -3.75, 1.6, 0.12, 0.12));
  bag.add(G.box, M.darkMetal, mtx(0, 0.62, 3.55, 1.5, 0.22, 1.5));
  // 燃料タンク・エアタンク・バッテリー
  bag.add(G.cyl, M.aluPlain, mtx(0.92, 0.78, -1.3, 0.62, 1.25, 0.62, PI / 2));
  bag.add(G.cyl, M.darkMetal, mtx(-0.95, 0.85, -1.9, 0.32, 0.9, 0.32, PI / 2));
  bag.add(G.box, M.blackPlastic, mtx(-0.95, 0.75, -0.6, 0.5, 0.45, 0.7));
  bag.add(G.cyl, M.darkMetal, mtx(-0.75, 0.5, 1.2, 0.18, 1.6, 0.18, PI / 2));

  // ---- キャブ ----
  const cabGeo = new RoundedBoxGeometry(2.49, 2.2, 2.35, 3, 0.13);
  bag.add(cabGeo, paintMat, mtx(0, 2.25, -4.775));
  cabGeo.dispose();
  // フロントガラス（中央に柱のある2枚ガラス）とメッキの窓枠
  bag.add(G.plane, M.glassDark, mtx(0, 2.66, -5.957, 2.22, 1.0, 1, 0, PI));
  bag.add(G.box, trimMat, mtx(0, 3.175, -5.962, 2.28, 0.05, 0.03));
  bag.add(G.box, trimMat, mtx(0, 2.145, -5.962, 2.28, 0.05, 0.03));
  for (const x of [-1.125, 0, 1.125]) bag.add(G.box, trimMat, mtx(x, 2.66, -5.962, x ? 0.04 : 0.06, 1.05, 0.03));
  // 飾り線と屋号
  const pinMain = paintIdx === 4 ? M.pinRed : M.pinGold;
  const pinSub = paintIdx === 2 ? M.pinGold : M.pinRed;
  bag.add(G.box, pinSub, mtx(0, 1.865, -5.958, 2.0, 0.022, 0.02));
  const doorTex = ownT(T.makeDoorLetteringTexture(name));
  const doorMat = ownM(new THREE.MeshStandardMaterial({ map: doorTex, transparent: true, alphaTest: 0.35, metalness: 0.55, roughness: 0.3, envMap: assets.env, envMapIntensity: 0.9 }));
  for (const s of [-1, 1]) {
    bag.add(G.plane, M.glassDark, mtx(s * 1.252, 2.64, -5.08, 1.15, 0.78, 1, 0, s * PI / 2));
    // 横窓の枠
    for (const y of [2.25, 3.03]) bag.add(G.box, trimMat, mtx(s * 1.256, y, -5.08, 0.02, 0.035, 1.19));
    for (const z of [-5.665, -4.495]) bag.add(G.box, trimMat, mtx(s * 1.256, 2.64, z, 0.02, 0.8, 0.035));
    bag.add(G.box, pinMain, mtx(s * 1.249, 1.95, -4.79, 0.012, 0.05, 2.06));
    bag.add(G.box, pinSub, mtx(s * 1.249, 1.875, -4.79, 0.012, 0.022, 2.06));
    bag.add(G.plane, doorMat, mtx(s * 1.257, 1.5, -5.03, 1.12, 0.42, 1, 0, s * PI / 2));
    bag.add(G.box, M.blackPlastic, mtx(s * 1.252, 2.0, -4.38, 0.02, 1.6, 0.025)); // ドア後端
    bag.add(G.box, trimMat, mtx(s * 1.258, 2.05, -4.62, 0.03, 0.05, 0.22)); // ドアハンドル
    // ステップ
    bag.add(G.box, chromeOpt ? M.chromeUroko : M.blackPlastic, mtx(s * 1.12, 0.85, -3.85, 0.3, 0.55, 0.45));
    // フェンダー
    bag.add(G.box, M.blackPlastic, mtx(s * 1.05, 1.12, -4.6, 0.42, 0.06, 1.25));
  }
  // ワイパー
  for (const x of [-0.55, 0.45]) bag.add(G.box, M.blackPlastic, mtx(x, 2.22, -5.975, 0.9, 0.03, 0.03, 0, 0, x > 0 ? 0.18 : -0.18));
  // グリル・ヘッドライト
  bag.add(G.plane, M.grille, mtx(0, 1.62, -5.958, 1.35, 0.5, 1, 0, PI));
  for (const y of [1.385, 1.855]) bag.add(G.box, trimMat, mtx(0, y, -5.962, 1.43, 0.04, 0.03));
  for (const x of [-0.695, 0.695]) bag.add(G.box, trimMat, mtx(x, 1.62, -5.962, 0.04, 0.51, 0.03));
  bag.add(G.box, trimMat, mtx(0, 1.93, -5.96, 2.0, 0.07, 0.03));
  if (chromeOpt) bag.add(G.plane, M.chromeUroko, mtx(0, 1.27, -5.958, 2.2, 0.18, 1, 0, PI));
  const headMat = ownM(new THREE.MeshBasicMaterial({ color: 0x333333 }));
  const tailMat = ownM(new THREE.MeshBasicMaterial({ color: 0x220000 }));
  const fogMat = ownM(new THREE.MeshBasicMaterial({ color: 0x332200 }));
  const lamps = [];
  for (const s of [-1, 1]) {
    // 丸目4灯
    bag.add(G.box, chromeOpt ? M.chrome : M.blackPlastic, mtx(s * 0.975, 1.4, -5.945, 0.5, 0.26, 0.05));
    for (const x of [0.86, 1.09]) {
      bag.add(G.lens, headMat, mtx(s * x, 1.4, -5.975, 0.19, 0.19, 0.04));
      bag.add(G.bezel, M.chrome, mtx(s * x, 1.4, -5.995, 0.21, 0.21, 0.3));
      lamps.push({ x: s * x, y: 1.4, z: -6.05, kind: 'head' });
    }
    addMarker(s * 1.1, 1.62, -5.93, MC.amber, { deco: false, base: true, turn: s, rim: 'z' });
    addMarker(s * 1.262, 1.55, -5.55, MC.amber, { deco: false, turn: s, rim: 'x' }); // サイドウインカー
    // ミラー
    bag.add(G.cyl, trimMat, mtx(s * 1.38, 2.95, -5.8, 0.035, 0.32, 0.035, 0, 0, s * PI / 2));
    bag.add(G.cyl, trimMat, mtx(s * 1.52, 2.6, -5.8, 0.03, 0.75, 0.03));
    bag.add(G.box, M.blackPlastic, mtx(s * 1.54, 2.55, -5.77, 0.07, 0.5, 0.24));
    bag.add(G.box, M.glassDark, mtx(s * 1.54, 2.55, -5.735, 0.06, 0.46, 0.2));
    // キャブ屋根のマーカー
    addMarker(s * 0.9, 3.36, -5.85, MC.amber, { deco: false, base: true });
  }
  addMarker(0, 3.36, -5.85, MC.amber, { deco: false, base: true });

  // ---- キャブ内装（運転席視点用）----
  const inner = new MergeBag();
  inner.add(G.box, M.interior, mtx(0, 2.0, -5.6, 2.3, 0.32, 0.62));
  inner.add(G.box, M.interior, mtx(0.6, 2.2, -5.5, 0.6, 0.12, 0.3));
  inner.add(G.box, M.interior, mtx(0, 3.2, -5.75, 2.4, 0.18, 0.5));
  for (const s of [-1, 1]) {
    inner.add(G.box, M.interior, mtx(s * 1.17, 2.66, -5.88, 0.12, 1.05, 0.12));
    inner.add(G.plane, M.interior, mtx(s * 1.2, 1.75, -5.0, 1.9, 1.2, 1, 0, -s * PI / 2));
    inner.add(G.box, M.interior, mtx(s * 1.2, 3.18, -5.0, 0.08, 0.3, 1.9));
    inner.add(G.box, M.interior, mtx(s * 1.2, 2.64, -4.42, 0.08, 0.9, 0.12));
    inner.add(G.box, M.seat, mtx(s * 0.6, 1.75, -4.45, 0.6, 0.18, 0.55));
    inner.add(G.box, M.seat, mtx(s * 0.6, 2.25, -4.15, 0.58, 0.85, 0.15, -0.15));
  }
  inner.add(G.plane, M.interior, mtx(0, 2.3, -3.68, 2.4, 2.2, 1, 0, PI));
  inner.add(G.cyl, M.blackPlastic, mtx(0.6, 2.05, -5.25, 0.07, 0.6, 0.07, -0.9));
  if (cfg.interior > 0) {
    const curtain = M.curtain;
    inner.add(G.plane, curtain, mtx(0, 3.02, -5.9, 2.25, 0.26, 1));
    for (const s of [-1, 1]) {
      inner.add(G.plane, curtain, mtx(s * 1.08, 2.66, -5.86, 0.22, 1.0, 1));
      inner.add(G.plane, curtain, mtx(s * 1.19, 3.0, -5.05, 1.1, 0.25, 1, 0, -s * PI / 2));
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

  // ---- 荷箱（ウイング）----
  const boxF = -3.5, boxR = 5.95, boxB = 1.2, boxT = 3.78, hw = 1.245;
  const boxL = boxR - boxF, boxH = boxT - boxB, boxZ = (boxF + boxR) / 2, boxY = (boxB + boxT) / 2;
  const sb = cfg.sideBumper || 0;
  let sideMat;
  const art = cfg.boxArt || 0;
  if (art === 0) {
    sideMat = M.alu;
  } else if (art === 4) {
    sideMat = M.chrome;
  } else {
    const t = ownT(T.makeBoxArt(art, name));
    sideMat = ownM(new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.4, metalness: 0.05, clearcoat: 0.45, clearcoatRoughness: 0.12, envMap: assets.env, envMapIntensity: 0.55, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.1 }));
  }
  for (const s of [-1, 1]) {
    bag.add(G.plane, sideMat, mtx(s * hw, boxY, boxZ, boxL, boxH, 1, 0, s * PI / 2));
    if (art === 4) {
      const lt = ownT(T.makeChromeLetteringTexture(name));
      const lm = ownM(new THREE.MeshStandardMaterial({ map: lt, transparent: true, roughness: 0.3, metalness: 0.5, envMap: assets.env, alphaTest: 0.05 }));
      bag.add(G.plane, lm, mtx(s * (hw + 0.006), boxY, boxZ, boxL, boxH, 1, 0, s * PI / 2));
    }
    // 枠
    bag.add(G.box, trimMat, mtx(s * (hw + 0.02), boxT - 0.04, boxZ, 0.06, 0.1, boxL + 0.04));
    bag.add(G.box, trimMat, mtx(s * (hw + 0.02), boxB + 0.05, boxZ, 0.07, 0.12, boxL + 0.04));
    for (const z of [boxF + 0.03, boxR - 0.03]) bag.add(G.box, trimMat, mtx(s * (hw + 0.01), boxY, z, 0.08, boxH, 0.08));
    // サイドガード／サイドバンパー
    if (sb === 0) {
      if (chromeOpt) bag.add(G.plane, M.chromeUroko, mtx(s * 1.19, 0.82, 0, 4.2, 0.48, 1, 0, s * PI / 2));
      else for (const y of [0.68, 0.95]) bag.add(G.box, M.aluPlain, mtx(s * 1.19, y, 0, 0.04, 0.12, 4.2));
    } else {
      const sl = 4.5, sx = s * 1.25;
      bag.add(G.box, M.chrome, mtx(sx, 0.8, 0, 0.06, sb === 2 ? 0.62 : 0.5, sl));
      bag.add(G.cyl, M.chrome, mtx(s * 1.275, sb === 2 ? 1.12 : 1.06, 0, 0.08, sl, 0.08, PI / 2));
      for (const z of [-sl / 2, sl / 2]) bag.add(G.box, M.chrome, mtx(sx - s * 0.06, 0.8, z, 0.16, sb === 2 ? 0.62 : 0.5, 0.05));
      if (sb === 1) {
        for (let k = 0; k < 8; k++) addMarker(s * 1.3, 0.82, -1.93 + k * 0.55, MC.amber, { phase: k / 8, rim: 'x' });
      } else {
        bag.add(G.plane, M.chromeUroko, mtx(s * 1.283, 0.8, 0, sl - 0.1, 0.36, 1, 0, s * PI / 2));
        for (let k = 0; k < 9; k++) {
          addMarker(s * 1.3, 0.97, -2.0 + k * 0.5, RAINBOW[k % 8], { phase: k / 9, rim: 'x' });
          addMarker(s * 1.3, 0.62, -2.0 + k * 0.5, RAINBOW[(k + 4) % 8], { phase: k / 9 + 0.5, rim: 'x' });
        }
      }
    }
    // 後輪フェンダー
    bag.add(G.box, chromeOpt ? M.chrome : M.blackPlastic, mtx(s * 0.98, 1.15, 3.55, 0.62, 0.05, 2.6));
  }
  bag.add(G.plane, M.aluPlain, mtx(0, boxT, boxZ, 2 * hw, boxL, 1, -PI / 2));
  bag.add(G.plane, M.aluPlain, mtx(0, boxY, boxF, 2 * hw, boxH, 1, 0, PI));
  bag.add(G.box, M.darkMetal, mtx(0, boxB - 0.06, boxZ, 2.3, 0.12, boxL));
  const rearTex = ownT(T.makeRearDoorTexture(name, art > 0 && art < 4));
  const rearMat = ownM(new THREE.MeshStandardMaterial({ map: rearTex, roughness: 0.4, metalness: 0.3, envMap: assets.env, envMapIntensity: 0.5 }));
  bag.add(G.plane, rearMat, mtx(0, boxY, boxR + 0.002, 2 * hw, boxH, 1));
  bag.add(G.box, trimMat, mtx(0, boxT - 0.04, boxR + 0.02, 2 * hw + 0.04, 0.1, 0.06));
  // リアバンパー・突入防止
  bag.add(G.box, M.darkMetal, mtx(0, 0.62, boxR - 0.15, 2.3, 0.2, 0.12));
  for (const s of [-1, 1]) bag.add(G.box, M.darkMetal, mtx(s * 0.6, 0.85, boxR - 0.35, 0.1, 0.45, 0.5));
  // 反射板
  for (const s of [-1, 1]) bag.add(G.plane, ownM(new THREE.MeshStandardMaterial({ color: 0x500000, emissive: 0x300000, roughness: 0.3 })), mtx(s * 0.6, 0.62, boxR - 0.08, 0.5, 0.08, 1));

  // ---- バンパー ----
  const bl = cfg.bumper || 0;
  let bumperFront = -6.1, plateY = 0.8, plateZ = bumperFront - 0.012;
  if (bl === 0) {
    bag.add(G.box, M.darkMetal, mtx(0, 0.82, -5.98, 2.4, 0.38, 0.24));
  } else if (bl === 1) {
    bag.add(G.box, M.chrome, mtx(0, 0.82, -6.04, 2.52, 0.42, 0.28));
    for (let k = 0; k < 6; k++) addMarker(-1.0 + k * 0.4, 0.82, -6.19, MC.amber, { phase: k / 6, rim: 'z' });
    bumperFront = -6.18; plateZ = bumperFront - 0.012;
  } else if (bl === 2) {
    const b = { backZ: -5.92, frontZ: -6.24, hb: 1.31, hf: 1.13, chZ: -6.08, y0: 0.47, h: 0.55, slant: 0.1 };
    const bg = bumperGeo(b);
    bag.add(bg, M.chrome);
    bg.dispose();
    bag.add(G.box, M.chrome, mtx(0, 1.1, -6.0, 2.4, 0.18, 0.22));
    for (let k = 0; k < 6; k++) {
      addMarker(-1.0 + k * 0.4, 0.86, faceZ(b, 0.86) - 0.01, RAINBOW[k % 8], { phase: k / 6, rim: 'z' });
      addMarker(-1.0 + k * 0.4, 1.1, -6.12, MC.amber, { phase: k / 6 + 0.5, rim: 'z' });
    }
    const fz = faceZ(b, 0.6) - 0.01;
    for (const s of [-1, 1]) {
      bag.add(G.cyl, fogMat, mtx(s * 0.62, 0.6, fz, 0.2, 0.02, 0.2, PI / 2));
      bag.add(G.bezel, M.chrome, mtx(s * 0.62, 0.6, fz - 0.005, 0.22, 0.22, 0.3));
      lamps.push({ x: s * 0.62, y: 0.6, z: fz - 0.05, kind: 'fog' });
    }
    bumperFront = b.frontZ - 0.035;
    plateY = 0.62; plateZ = faceZ(b, plateY) - 0.012;
  } else {
    // ロング舟形バンパー
    const b = { backZ: -5.95, frontZ: -6.98, hb: 1.36, hf: 0.92, chZ: -6.5, y0: 0.42, h: 0.62, slant: 0.3 };
    const bg = bumperGeo(b);
    bag.add(bg, M.chrome);
    bg.dispose();
    bag.add(G.box, M.chrome, mtx(0, 1.12, -6.2, 2.5, 0.16, 0.5));
    for (const s of [-1, 1]) bag.add(G.plane, M.chromeUroko, mtx(s * 1.4, 0.73, -6.22, 0.5, 0.5, 1, 0, s * PI / 2));
    let k = 0;
    const xs = [-0.8, -0.55, -0.3, 0.3, 0.55, 0.8];
    for (const y of [0.9, 0.58]) {
      const fz = faceZ(b, y) - 0.01;
      for (const x of xs) { addMarker(x, y, fz, y > 0.7 ? RAINBOW[k % 8] : MC.amber, { phase: k / 10 + (y > 0.7 ? 0 : 0.5), rim: 'z' }); k++; }
      for (const s of [-1, 1]) for (const u of [0.28, 0.72]) {
        const t = Math.min(1, Math.max(0, (b.y0 + b.h - y) / b.h));
        addMarker(s * (b.hb + (b.hf - b.hb) * u + 0.03), y, b.chZ + (b.frontZ - b.chZ) * u + b.slant * t * t - 0.05, y > 0.7 ? RAINBOW[(k + 3) % 8] : MC.amber, { phase: k / 10, rim: 'z' });
      }
    }
    for (const s of [-1, 1]) {
      bag.add(G.cyl, fogMat, mtx(s * 0.85, 1.12, -6.455, 0.22, 0.02, 0.22, PI / 2));
      bag.add(G.bezel, M.chrome, mtx(s * 0.85, 1.12, -6.46, 0.24, 0.24, 0.3));
      lamps.push({ x: s * 0.85, y: 1.12, z: -6.5, kind: 'fog' });
    }
    bumperFront = b.frontZ - 0.035;
    plateY = 0.74; plateZ = faceZ(b, plateY) - 0.012;
  }
  const plateTex = ownT(T.makePlateTexture(plate));
  const plateMat = ownM(new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.4, emissive: 0xffffff, emissiveMap: plateTex, emissiveIntensity: 0.15 }));
  bag.add(G.plane, plateMat, mtx(0, plateY, plateZ, 0.44, 0.22, 1, 0, PI));
  bag.add(G.plane, plateMat, mtx(0, 0.92, boxR - 0.07, 0.44, 0.22, 1));

  // ---- バイザー ----
  if (cfg.visor === 1) {
    bag.add(G.box, M.chrome, mtx(0, 3.28, -6.12, 2.45, 0.05, 0.4, -0.25));
    for (let k = 0; k < 6; k++) addMarker(-1.0 + k * 0.4, 3.22, -6.32, MC.amber, { phase: k / 6, rim: 'z' });
  } else if (cfg.visor === 2) {
    bag.add(G.box, M.chrome, mtx(0, 3.3, -6.22, 2.7, 0.07, 0.65, -0.3));
    bag.add(G.box, M.chrome, mtx(0, 3.2, -6.52, 2.7, 0.2, 0.05, 0));
    for (const s of [-1, 1]) bag.add(G.box, M.chrome, mtx(s * 1.35, 3.25, -6.2, 0.04, 0.28, 0.65));
    for (let k = 0; k < 12; k++) addMarker(-1.21 + k * 0.22, k % 2 ? 3.14 : 3.26, -6.56, RAINBOW[k % 8], { phase: k / 12, rim: 'z' });
  }

  // ---- 鳥居（箱の前の門型フレーム）----
  const tr = cfg.torii || 0;
  if (tr > 0) {
    const tz = -3.555;
    for (const s of [-1, 1]) bag.add(G.box, M.chrome, mtx(s * 1.08, 3.62, tz, 0.13, 0.9, 0.085));
    bag.add(G.box, M.chrome, mtx(0, 3.9, tz, 2.3, 0.09, 0.075));
    bag.add(G.box, M.chrome, mtx(0, 4.04, tz, 0.34, 0.2, 0.07));
    bag.add(G.box, M.chrome, mtx(0, 4.18, tz, 2.5, 0.11, 0.15));
    for (const s of [-1, 1]) bag.add(G.box, M.chrome, mtx(s * 1.34, 4.225, tz, 0.26, 0.09, 0.15, 0, 0, s * 0.33));
    if (tr === 2) {
      for (let k = 0; k < 11; k++) addMarker(-1.15 + k * 0.23, 4.18, tz - 0.09, RAINBOW[k % 8], { phase: k / 11, rim: 'z' });
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) addMarker(s * 1.08, 3.48 + k * 0.17, tz - 0.06, MC.amber, { phase: k / 3, rim: 'z' });
      addMarker(0, 4.04, tz - 0.05, MC.white, { phase: 0.5, rim: 'z' });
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

  // ---- 行灯 ----
  const andonMats = [];
  if (cfg.andon > 0) {
    const big = cfg.andon === 2;
    const aw = big ? 2.2 : 1.45, ah = big ? 0.52 : 0.36, az = -5.55, ay = 3.42 + ah / 2 + 0.06;
    const at = ownT(T.makeAndonTexture(name, big ? 1 : 0));
    const am = ownM(new THREE.MeshBasicMaterial({ map: at, color: new THREE.Color(1.6, 1.6, 1.6) }));
    andonMats.push(am);
    bag.add(G.box, M.chrome, mtx(0, ay, az, aw + 0.08, ah + 0.08, 0.24));
    bag.add(G.plane, am, mtx(0, ay, az - 0.125, aw, ah, 1, 0, PI));
    bag.add(G.plane, am, mtx(0, ay, az + 0.125, aw, ah, 1));
    for (const x of [-aw * 0.35, aw * 0.35]) bag.add(G.box, M.chrome, mtx(x, 3.38, az, 0.06, 0.12, 0.06));
    if (big) {
      const n = 11;
      for (let k = 0; k < n; k++) {
        addMarker(-aw / 2 + (k / (n - 1)) * aw, ay + ah / 2 + 0.06, az - 0.13, RAINBOW[k % 8], { phase: k / n });
        addMarker(-aw / 2 + (k / (n - 1)) * aw, ay - ah / 2 - 0.06, az - 0.13, RAINBOW[(k + 3) % 8], { phase: k / n + 0.5 });
      }
    }
  }

  // ---- ヤンキーホーン ----
  const nh = cfg.horn === 1 ? 3 : cfg.horn === 2 ? 5 : 0;
  for (let k = 0; k < nh; k++) {
    const len = 0.45 + k * 0.12, x = (k - (nh - 1) / 2) * 0.17;
    bag.add(G.cone, M.chrome, mtx(x, 3.47, -4.7, 0.13 + k * 0.015, len, 0.13 + k * 0.015, PI / 2));
  }

  // ---- 箱のマーカー ----
  const ml = cfg.markers || 0;
  const zs = [];
  for (let z = boxF + 0.25; z < boxR - 0.1; z += ml >= 2 ? 0.42 : 0.5) zs.push(z);
  for (const s of [-1, 1]) {
    const x = s * (hw + 0.06);
    if (ml === 0) {
      for (const z of [-2.8, -0.5, 1.8, 4.1]) addMarker(x, 1.08, z, MC.amber, { deco: false, base: true, rim: 'x' });
    } else if (ml === 1) {
      zs.forEach((z, k) => addMarker(x, 1.08, z, MC.amber, { phase: k / zs.length, rim: 'x' }));
    } else {
      zs.forEach((z, k) => {
        addMarker(x, 1.1, z, RAINBOW[k % 8], { phase: k / zs.length, rim: 'x' });
        if (!sb) addMarker(x - s * 0.04, 0.6, z * 0.5, RAINBOW[(k + 4) % 8], { phase: k / zs.length + 0.3 });
      });
      if (ml === 3) {
        for (let y = boxB + 0.25; y < boxT - 0.1; y += 0.32) {
          addMarker(x, y, boxF + 0.03, MC.amber, { phase: y / 4 });
          addMarker(x, y, boxR - 0.03, MC.red, { phase: y / 4 + 0.5 });
        }
        zs.forEach((z, k) => addMarker(x, boxT - 0.04, z, RAINBOW[(k + 2) % 8], { phase: k / zs.length + 0.6 }));
      }
    }
  }

  // ---- リア ----
  const rl = cfg.rear || 0;
  for (const s of [-1, 1]) {
    if (rl === 0) {
      bag.add(G.box, M.blackPlastic, mtx(s * 0.95, 0.78, boxR - 0.06, 0.5, 0.2, 0.06));
      bag.add(G.plane, tailMat, mtx(s * 1.06, 0.78, boxR - 0.025, 0.2, 0.15, 1));
      bag.add(G.plane, ownM(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.25, 0.02) })), mtx(s * 0.86, 0.78, boxR - 0.025, 0.14, 0.15, 1));
      lamps.push({ x: s * 1.06, y: 0.78, z: boxR + 0.05, kind: 'tail' });
    } else {
      for (let k = 0; k < 3; k++) {
        bag.add(G.cyl, M.chrome, mtx(s * (0.55 + k * 0.25), 0.8, boxR - 0.04, 0.24, 0.04, 0.24, PI / 2));
        bag.add(G.cyl, tailMat, mtx(s * (0.55 + k * 0.25), 0.8, boxR - 0.015, 0.19, 0.02, 0.19, PI / 2));
        lamps.push({ x: s * (0.55 + k * 0.25), y: 0.8, z: boxR + 0.05, kind: 'tail' });
      }
    }
    addMarker(s * (hw - 0.05), boxT - 0.12, boxR + 0.03, MC.red, { deco: false, base: true });
    addMarker(s * 1.1, 1.06, boxR + 0.03, MC.amber, { deco: false, turn: s, rim: 'z' }); // リアウインカー
  }
  if (rl === 2) {
    const rt = ownT(T.makeAndonTexture(name, 1));
    const rm = ownM(new THREE.MeshBasicMaterial({ map: rt, color: new THREE.Color(1.5, 1.5, 1.5) }));
    andonMats.push(rm);
    bag.add(G.box, M.chrome, mtx(0, 1.04, boxR - 0.02, 1.3, 0.32, 0.08));
    bag.add(G.plane, rm, mtx(0, 1.04, boxR + 0.025, 1.2, 0.26, 1));
    for (let k = 0; k < 10; k++) {
      addMarker(-1.1 + k * 0.245, boxT - 0.25, boxR + 0.03, RAINBOW[k % 8], { phase: k / 10, rim: 'z' });
      addMarker(-1.1 + k * 0.245, 0.5, boxR - 0.05, MC.amber, { phase: k / 10 + 0.5, rim: 'z' });
    }
  }

  // ---- 泥除け ----
  const longFlap = cfg.mudflap > 0;
  const flapMat = longFlap ? ownM(new THREE.MeshStandardMaterial({ map: ownT(T.makeMudflapTexture(name)), roughness: 0.8, side: THREE.DoubleSide })) : M.rubber;
  for (const s of [-1, 1]) {
    const fh = longFlap ? 1.08 : 0.55;
    bag.add(G.plane, flapMat, mtx(s * 0.96, 1.15 - fh / 2, 4.86, 0.56, fh, 1));
    if (!longFlap) bag.add(G.plane, flapMat, mtx(s * 0.96, 1.15 - fh / 2, 4.86, 0.56, fh, 1, 0, PI));
  }

  // ---- 影 ----
  const shadow = new THREE.Mesh(G.plane, M.shadowBlob);
  shadow.rotation.x = -PI / 2;
  shadow.position.set(0, 0.03, 0);
  shadow.scale.set(3.6, 14.5, 1);
  root.add(shadow);

  bag.build(body, owned.geos);

  // ---- 足まわり ----
  const wheels = [];
  const hubMat = chromeOpt ? M.chrome : M.steelWheel;
  const mkWheel = (x, z, steer, dual) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.52, z);
    const spin = new THREE.Group();
    pivot.add(spin);
    const tire = new THREE.Mesh(G.tire, M.rubber);
    const hub = new THREE.Mesh(G.hub, hubMat);
    spin.add(tire, hub);
    const out = Math.sign(x);
    if (chromeOpt && !dual) {
      const cap = new THREE.Mesh(G.hubCap, M.chrome);
      cap.position.x = out * 0.22;
      cap.scale.x = out;
      spin.add(cap);
    }
    for (let k = 0; k < 8; k++) {
      const nut = new THREE.Mesh(G.wheelNut, M.chrome);
      const a = (k / 8) * PI * 2;
      nut.position.set(out * 0.17, Math.cos(a) * 0.2, Math.sin(a) * 0.2);
      spin.add(nut);
    }
    root.add(pivot);
    wheels.push({ pivot, spin, steer });
  };
  for (const [z, st] of [[-4.6, 1], [-2.9, 0.62]]) for (const s of [-1, 1]) mkWheel(s * 1.05, z, st, false);
  for (const z of [2.9, 4.2]) for (const s of [-1, 1]) { mkWheel(s * 1.08, z, 0, true); mkWheel(s * 0.78, z, 0, false); }

  // ---- マーカー（インスタンス）----
  const im = new THREE.InstancedMesh(G.marker, M.marker, markers.length);
  const col = new THREE.Color();
  markers.forEach((mk, i) => {
    im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(mk.x, mk.y, mk.z));
    im.setColorAt(i, col.setRGB(0, 0, 0));
  });
  im.computeBoundingSphere();
  body.add(im);
  // マーカーのメッキ縁
  const rimmed = markers.filter((m) => m.rim);
  if (rimmed.length) {
    const rimIm = new THREE.InstancedMesh(G.markerRim, M.chrome, rimmed.length);
    const rq = new THREE.Quaternion(), ry = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), PI / 2);
    const rp = new THREE.Vector3(), rs = new THREE.Vector3(1, 1, 1), rm = new THREE.Matrix4();
    rimmed.forEach((mk, i) => {
      if (mk.rim === 'x') rp.set(mk.x - Math.sign(mk.x) * 0.02, mk.y, mk.z);
      else rp.set(mk.x, mk.y, mk.z - Math.sign(mk.z) * 0.02);
      rimIm.setMatrixAt(i, rm.compose(rp, mk.rim === 'x' ? ry : rq, rs));
    });
    rimIm.computeBoundingSphere();
    body.add(rimIm);
    owned.inst = rimIm;
  }

  // 光のにじみ（点スプライト）と濡れた路面への映り込み（縦の筋）
  const glowSrc = markers.map((mk, i) => ({ ...mk, mi: i })).filter((mk) => !mk.inner);
  for (const L of lamps) glowSrc.push(L);
  const nGlow = glowSrc.length;
  const haloPos = new Float32Array(nGlow * 3), haloCol = new Float32Array(nGlow * 3), haloSize = new Float32Array(nGlow);
  const haloOf = new Int32Array(markers.length).fill(-1);
  const LAMP_SIZE = { head: 1.5, tail: 0.75, fog: 1.0 };
  glowSrc.forEach((g, j) => {
    let ox = 0, oy = 0, oz = 0;
    if (g.kind) oz = Math.sign(g.z) * 0.02;
    else if (g.rim === 'x') ox = Math.sign(g.x) * 0.08;
    else if (g.rim === 'z' || Math.abs(g.z) > 5.4) oz = Math.sign(g.z) * 0.08;
    else if (g.y > 3.6) oy = 0.06;
    else ox = Math.sign(g.x) * 0.08;
    haloPos.set([g.x + ox, g.y + oy, g.z + oz], j * 3);
    haloSize[j] = g.kind ? LAMP_SIZE[g.kind] : 0.62;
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
  const lampStart = nGlow - lamps.length;
  let lampKey = '';

  // 路面への電飾の照り返し
  let glowL = null;
  const decoCount = markers.filter((m) => m.deco).length;
  const glowMats = [];
  if (decoCount > 10) {
    let r = 0, g = 0, b = 0;
    for (const m of markers) if (m.deco) { r += m.col[0]; g += m.col[1]; b += m.col[2]; }
    const avg = new THREE.Color(r / decoCount, g / decoCount, b / decoCount);
    const strength = Math.min(1.0, decoCount / 80);
    for (const s of [-1, 1]) {
      const gm = ownM(new THREE.MeshBasicMaterial({ map: assets.tex.glow, color: avg.clone().multiplyScalar(0.55 * strength), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 }));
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
      const gm = ownM(new THREE.MeshBasicMaterial({ map: assets.tex.glow, color: avg.clone().multiplyScalar(0.5 * strength), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 }));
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
      L.position.set(s * 0.95, 1.4, -6.1);
      L.target.position.set(s * 1.2, -0.6, -40);
      root.add(L, L.target);
      lights.push(L);
    }
  } else {
    // 他車からの見た目用：路面のヘッドライト照射の擬似表現
    const pm = ownM(new THREE.MeshBasicMaterial({ map: assets.tex.pool, color: new THREE.Color(0.55, 0.52, 0.45), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 }));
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
      for (const am of andonMats) am.color.setScalar(deco ? 1.7 : 0.18);
      for (const gm of glowMats) gm.color.copy(gm.userData.base).multiplyScalar(deco ? 1 : 0);
      // 昼は電飾のにじみを控えめにする。灯火の状態が変わったときだけバッファを更新する
      const hk = lightsOn ? 0.2 : 0.025;
      streakOn = M.lightStreak.visible;
      const lk = `${lightsOn}${deco}${st.highBeam}${tl}${streakOn}`;
      const lampsDirty = lk !== lampKey;
      if (lampsDirty) {
        lampKey = lk;
        for (let j = lampStart; j < nGlow; j++) {
          const kind = glowSrc[j].kind;
          if (kind === 'head') { const h = lightsOn ? (st.highBeam ? 0.9 : 0.55) : 0; setGlow(j, h, h * 0.96, h * 0.88, 1); }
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
          k = 1.2 + 4.5 * w * w * w;
        } else k = 3.6;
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
