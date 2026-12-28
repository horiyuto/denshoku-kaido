import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mulberry32 } from './rng.js';

// ---- レンダラー・ポストエフェクト ----
const BLOOM_DEFAULT = { strength: 0.55, radius: 0.35, threshold: 1.0 };

export class Gfx {
  constructor(parent, quality = 2) {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.outputColorSpace = THREE.SRGBColorSpace;
    parent.appendChild(r.domElement);
    this.composer = new EffectComposer(r);
    this.renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), BLOOM_DEFAULT.strength, BLOOM_DEFAULT.radius, BLOOM_DEFAULT.threshold);
    this.output = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.output);
    // ミラー
    this.mirrorRT = new THREE.WebGLRenderTarget(512, 128, { type: THREE.HalfFloatType });
    this.mirrorScene = new THREE.Scene();
    this.mirrorCam = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
    const g = new THREE.PlaneGeometry(1, 1);
    g.translate(0.5, 0.5, 0);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    this.mirrorQuad = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: this.mirrorRT.texture, depthTest: false, depthWrite: false }));
    this.mirrorScene.add(this.mirrorQuad);
    this.setQuality(quality);
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  setQuality(q) {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio([0.85, 1, Math.min(dpr, 1.5)][q] ?? 1);
    this.bloom.enabled = q > 0;
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.w = w; this.h = h;
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    if (this.onResize) this.onResize(w, h);
  }

  render(scene, camera) {
    this.renderer.toneMappingExposure = scene.userData.exposure ?? 1.0;
    if (this.quality === 0) { this.renderer.render(scene, camera); return; }
    // シーンごとのにじみ（指定がなければ走行シーンの既定値）
    const b = scene.userData.bloom || BLOOM_DEFAULT;
    this.bloom.strength = b.strength; this.bloom.radius = b.radius; this.bloom.threshold = b.threshold;
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    this.composer.render();
  }

  // 画面上部のバックミラー（左右反転）
  renderMirror(scene, cam, rect) {
    const r = this.renderer;
    const pw = Math.round(rect.w * 0.8), ph = Math.round(rect.h * 0.8);
    if (this.mirrorRT.width !== pw || this.mirrorRT.height !== ph) this.mirrorRT.setSize(pw, ph);
    r.setRenderTarget(this.mirrorRT);
    r.clear();
    r.render(scene, cam);
    r.setRenderTarget(null);
    const W = this.w, H = this.h;
    this.mirrorCam.left = 0; this.mirrorCam.right = W; this.mirrorCam.top = H; this.mirrorCam.bottom = 0;
    this.mirrorCam.updateProjectionMatrix();
    this.mirrorQuad.position.set(rect.x, H - rect.y - rect.h, 0);
    this.mirrorQuad.scale.set(rect.w, rect.h, 1);
    const ac = r.autoClear;
    r.autoClear = false;
    r.render(this.mirrorScene, this.mirrorCam);
    r.autoClear = ac;
  }
}

// 空の色はシェーダー用のリニアRGB、照明・霧の色はsRGB。
export function driveLighting(period, rain) {
  if (period === 'day') return {
    zenith: rain ? [0.20, 0.26, 0.33] : [0.075, 0.32, 0.80],
    horizon: rain ? [0.40, 0.45, 0.50] : [0.55, 0.75, 0.94],
    glow: [0.13, 0.12, 0.08], glowAmount: rain ? 0 : 0.6, direction: [0.5, 0.78, -0.45],
    stars: false, disk: rain ? 0 : 1, halo: [1, 0.88, 0.64],
    hemiSky: 0xe2efff, ground: 0xa9a088, ambient: rain ? 1.2 : 1.65,
    keyColor: 0xfff1d3, key: rain ? 0.45 : 2.6,
    fog: rain ? 0xa8b5be : 0xc5dfef, density: rain ? 0.0043 : 0.0028,
  };
  if (period === 'dusk') return {
    zenith: rain ? [0.065, 0.074, 0.12] : [0.085, 0.13, 0.32],
    horizon: rain ? [0.40, 0.25, 0.24] : [0.83, 0.34, 0.16],
    glow: [0.95, 0.32, 0.065], glowAmount: rain ? 0.12 : 0.65, direction: [-0.50, 0.12, -0.86],
    stars: false, disk: rain ? 0 : 1, halo: [1.0, 0.45, 0.14],
    hemiSky: 0xe4c5d0, ground: 0x886f66, ambient: rain ? 0.78 : 1.05,
    keyColor: 0xffab72, key: rain ? 0.35 : 1.8,
    fog: rain ? 0xae898a : 0xfab287, density: rain ? 0.0048 : 0.0030,
  };
  return {
    zenith: rain ? [0.006, 0.007, 0.009] : [0.002, 0.004, 0.012],
    horizon: rain ? [0.04, 0.04, 0.045] : [0.018, 0.024, 0.045],
    glow: [0.12, 0.06, 0.025], glowAmount: rain ? 0.6 : 1, direction: [0.45, 0.3, -0.84],
    stars: !rain, disk: rain ? 0 : 1, halo: [0.5, 0.58, 0.8],
    hemiSky: 0x4a5c88, ground: 0x1c1610, ambient: rain ? 0.2 : 0.25,
    keyColor: 0x8098c8, key: rain ? 0.05 : 0.2,
    fog: rain ? 0x0b0c0f : 0x05070c, density: rain ? 0.0062 : 0.0026,
  };
}

const SKY_VS = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;
const SKY_FS = /* glsl */`
uniform vec3 uZenith, uHorizon, uGlow, uDiskDir, uHalo;
uniform float uDisk, uGlowAmt;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.2, 1.0);
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.45));
  col += uGlow * uGlowAmt * exp(-max(h, 0.0) * 14.0);
  float m = dot(d, normalize(uDiskDir));
  col += vec3(1.0, 0.96, 0.86) * smoothstep(0.99955, 0.99975, m) * 6.0 * uDisk;
  col += uHalo * pow(max(m, 0.0), 220.0) * 0.5 * uDisk;
  col += vec3(0.25, 0.3, 0.45) * pow(max(m, 0.0), 12.0) * 0.05 * uDisk;
  if (d.y < -0.02) col = mix(col, uHorizon * 0.35, smoothstep(0.02, 0.12, -d.y));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function makeSky(light) {
  const g = new THREE.Group();
  const mat = new THREE.ShaderMaterial({
    vertexShader: SKY_VS, fragmentShader: SKY_FS,
    uniforms: {
      uZenith: { value: new THREE.Color(...light.zenith) },
      uHorizon: { value: new THREE.Color(...light.horizon) },
      uGlow: { value: new THREE.Color(...light.glow) },
      uGlowAmt: { value: light.glowAmount },
      uDiskDir: { value: new THREE.Vector3(...light.direction) },
      uHalo: { value: new THREE.Color(...light.halo) },
      uDisk: { value: light.disk },
    },
    side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), mat);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  g.add(dome);
  if (light.stars) {
    const r = mulberry32(77);
    const N = 1600, pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const u = r() * 2 - 1, th = r() * Math.PI * 2;
      const y = Math.abs(u) * 0.95 + 0.04;
      const rr = Math.sqrt(1 - y * y);
      pos.set([Math.cos(th) * rr * 2800, y * 2800, Math.sin(th) * rr * 2800], i * 3);
      const b = Math.pow(r(), 3) * 1.6 + 0.12;
      const t = r();
      col.set([b * (0.85 + t * 0.15), b * 0.9, b * (1.0 - t * 0.1)], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.7, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false }));
    stars.frustumCulled = false;
    stars.renderOrder = -9;
    g.add(stars);
  }
  g.userData.mat = mat;
  return g;
}

// ---- 雨 ----
export class Rain {
  constructor(scene, n = 2600) {
    this.n = n;
    const pos = new Float32Array(n * 6);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.mat = new THREE.LineBasicMaterial({ color: new THREE.Color(0.55, 0.6, 0.68), transparent: true, opacity: 0.28, fog: false, depthWrite: false });
    this.lines = new THREE.LineSegments(this.geo, this.mat);
    this.lines.frustumCulled = false;
    scene.add(this.lines);
    this.p = new Float32Array(n * 3);
    const r = mulberry32(5);
    for (let i = 0; i < n; i++) this.p.set([(r() - 0.5) * 60, r() * 30, (r() - 0.5) * 60], i * 3);
    this.r = r;
    this.vel = new THREE.Vector3();
  }

  update(dt, cam, vel, on) {
    this.lines.visible = on;
    if (!on) return;
    const p = this.p, out = this.geo.attributes.position.array;
    const fall = 11;
    const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z;
    const sx = -vel.x * 0.035, sz = -vel.z * 0.035;
    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      p[k + 1] -= fall * dt;
      p[k] -= vel.x * dt; p[k + 2] -= vel.z * dt;
      if (p[k + 1] < -6) p[k + 1] += 30;
      if (p[k] < -30) p[k] += 60; else if (p[k] > 30) p[k] -= 60;
      if (p[k + 2] < -30) p[k + 2] += 60; else if (p[k + 2] > 30) p[k + 2] -= 60;
      const x = cx + p[k], y = cy + p[k + 1] - 8, z = cz + p[k + 2];
      const o = i * 6;
      out[o] = x; out[o + 1] = y; out[o + 2] = z;
      out[o + 3] = x + sx; out[o + 4] = y + 0.55; out[o + 5] = z + sz;
    }
    this.geo.attributes.position.needsUpdate = true;
  }

  dispose() { this.lines.removeFromParent(); this.geo.dispose(); this.mat.dispose(); }
}

// ---- 火花 ----
export class Sparks {
  constructor(scene, tex, n = 360) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.mat = new THREE.PointsMaterial({ size: 0.16, map: tex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.pts = new THREE.Points(this.geo, this.mat);
    this.pts.frustumCulled = false;
    scene.add(this.pts);
    this.i = 0;
  }

  emit(p, base, count, spread = 6, kind = 'spark') {
    for (let c = 0; c < count; c++) {
      const i = this.i; this.i = (this.i + 1) % this.n;
      const k = i * 3;
      this.pos[k] = p.x + (Math.random() - 0.5) * 0.4; this.pos[k + 1] = p.y + Math.random() * 0.3; this.pos[k + 2] = p.z + (Math.random() - 0.5) * 0.4;
      this.vel[k] = base.x + (Math.random() - 0.5) * spread;
      this.vel[k + 1] = base.y + Math.random() * spread * 0.6;
      this.vel[k + 2] = base.z + (Math.random() - 0.5) * spread;
      this.life[i] = kind === 'glass' ? 1.2 : 0.35 + Math.random() * 0.45;
      if (kind === 'glass') { this.col[k] = 0.6; this.col[k + 1] = 0.7; this.col[k + 2] = 0.8; } else { this.col[k] = 6; this.col[k + 1] = 2.6; this.col[k + 2] = 0.5; }
    }
  }

  update(dt) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      const k = i * 3;
      this.life[i] -= dt;
      this.vel[k + 1] -= 9.8 * dt;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      const f = Math.max(0, Math.min(1, this.life[i] * 3));
      if (this.life[i] <= 0) { this.pos[k + 1] = -1e4; continue; }
      this.col[k] *= 0.97 + 0.03 * f; this.col[k + 1] *= 0.94; this.col[k + 2] *= 0.9;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }

  dispose() { this.pts.removeFromParent(); this.geo.dispose(); this.mat.dispose(); }
}

// ---- 街灯の実光源プール ----
export class LampLights {
  constructor(scene, n = 6) {
    this.lights = [];
    for (let i = 0; i < n; i++) {
      const L = new THREE.PointLight(0xffa040, 0, 46, 2);
      scene.add(L);
      this.lights.push(L);
    }
    this.t = 0;
    this.sodium = new THREE.Color(1.0, 0.58, 0.22);
    this.white = new THREE.Color(0.85, 0.92, 1.0);
    this.tunnel = new THREE.Color(1.0, 0.62, 0.28);
  }

  // 自車の少し前方を中心に近い街灯へ実光源を割り当て、端は距離でフェードさせる
  update(dt, road, s, scale = 1) {
    const c = s + 22;
    const list = road.lampsIn(c - 60, c + 60).filter((l) => l.dyn);
    list.sort((a, b) => Math.abs(a.s - c) - Math.abs(b.s - c));
    this.lights.forEach((L, i) => {
      const l = list[i];
      if (!l) { L.intensity = 0; return; }
      const w = Math.min(1, Math.max(0, (58 - Math.abs(l.s - c)) / 16)) * scale;
      L.position.copy(l.pos);
      if (l.kind === 'tunnel') { L.position.y -= 0.4; L.color.copy(this.tunnel); L.intensity = 80 * w; L.distance = 30; }
      else if (l.kind === 'white') { L.position.y -= 0.3; L.color.copy(this.white); L.intensity = 200 * w; L.distance = 48; }
      else { L.position.y -= 0.3; L.color.copy(this.sodium); L.intensity = 230 * w; L.distance = 48; }
    });
  }

  dispose() { for (const L of this.lights) L.removeFromParent(); }
}
