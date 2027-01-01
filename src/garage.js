import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { buildDecoTruck, setGlowQuality, setLightStreaks } from './truckModel.js';
import { driveLighting, makeSky } from './env.js';
import { makeTextPlate } from './textures.js';
import { PART_VIEWS, partView, homeView, fitZoom } from './tryon.js';

const YAW = 0.5;
const UP = new THREE.Vector3(0, 1, 0);
const HOME_TARGET = new THREE.Vector3(0, 2, 0);
const HOME_POS = new THREE.Vector3(14, 4.5, -14);

// 濡れた床の映り込み。標準の Reflector はオーバーレイ合成のため、明るい部分（スポットに照らされた荷箱や灯体）が
// 1 を超えるとかえって増幅され、足元が白く飛ぶ。暗部はそのまま、明るい部分だけ色相を保って頭打ちにする。
const WET_FLOOR_SHADER = {
  name: 'WetFloorShader',
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uKnee: { value: 0.6 }, uLimit: { value: 1.8 } },
  vertexShader: Reflector.ReflectorShader.vertexShader,
  fragmentShader: /* glsl */`
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uKnee;
    uniform float uLimit;
    varying vec4 vUv;
    #include <logdepthbuf_pars_fragment>
    float blendOverlay(float base, float blend) { return base < 0.5 ? 2.0 * base * blend : 1.0 - 2.0 * (1.0 - base) * (1.0 - blend); }
    void main() {
      #include <logdepthbuf_fragment>
      vec3 base = texture2DProj(tDiffuse, vUv).rgb;
      vec3 o = vec3(blendOverlay(base.r, color.r), blendOverlay(base.g, color.g), blendOverlay(base.b, color.b));
      float m = max(max(o.r, o.g), o.b);
      if (m > uKnee) {
        float x = m - uKnee;
        o *= (uKnee + x / (1.0 + x / (uLimit - uKnee))) / m;
      }
      gl_FragColor = vec4(o, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

// 夜のドライブイン（ガレージ・タイトル背景）
export class Garage {
  constructor(gfx, assets) {
    this.gfx = gfx; this.assets = assets;
    const M = assets.mat, G = assets.geo;
    const scene = (this.scene = new THREE.Scene());
    scene.userData.exposure = 1.5;
    // 灯体だけがにじむよう、走行シーンより高いしきい値で狭く・弱く
    scene.userData.bloom = { strength: 0.32, radius: 0.18, threshold: 1.5 };
    scene.fog = new THREE.FogExp2(0x05070c, 0.012);
    this.sky = makeSky(driveLighting('night', false));
    scene.add(this.sky);
    scene.add(new THREE.HemisphereLight(0x2a3650, 0x0a0806, 0.35));
    const moon = new THREE.DirectionalLight(0x8fa8d8, 0.3);
    moon.position.set(30, 40, -50);
    scene.add(moon);

    // 濡れたアスファルト（映り込み）
    const w = Math.round(gfx.w * 0.5), h = Math.round(gfx.h * 0.5);
    this.mirror = new Reflector(new THREE.PlaneGeometry(220, 220), { textureWidth: w, textureHeight: h, color: 0x6a6a6a, clipBias: 0.003, shader: WET_FLOOR_SHADER });
    this.mirror.rotation.x = -Math.PI / 2;
    scene.add(this.mirror);
    const gt = assets.tex.ground.clone();
    gt.repeat.set(40, 40); gt.needsUpdate = true;
    this.ownTex = [gt];
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), new THREE.MeshStandardMaterial({ color: 0x232326, map: gt, roughness: 0.75, transparent: true, opacity: 0.74 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.01;
    scene.add(floor);
    const lineMat = new THREE.MeshStandardMaterial({ color: 0xbfbfb8, roughness: 0.7, transparent: true, opacity: 0.75 });
    for (let i = -2; i <= 2; i++) {
      const l = new THREE.Mesh(G.plane, lineMat);
      l.rotation.x = -Math.PI / 2;
      l.position.set(i * 4.2 + 2.1, 0.02, 0);
      l.scale.set(0.15, 15, 1);
      scene.add(l);
    }

    // 街灯
    for (const [x, z] of [[-12, -10], [12, -12], [-14, 14], [14, 12]]) {
      const pole = new THREE.Mesh(G.cyl, M.pole);
      pole.scale.set(0.22, 9, 0.22); pole.position.set(x, 4.5, z);
      const arm = new THREE.Mesh(G.box, M.pole);
      arm.scale.set(2.4, 0.15, 0.2); arm.position.set(x - Math.sign(x) * 1.1, 9, z);
      const head = new THREE.Mesh(G.box, M.sodium);
      head.scale.set(0.8, 0.12, 0.35); head.position.set(x - Math.sign(x) * 2.1, 8.9, z);
      const L = new THREE.PointLight(0xff9a40, 420, 60, 2);
      L.position.set(x - Math.sign(x) * 2.1, 8.5, z);
      scene.add(pole, arm, head, L);
    }
    // ショーアップ用スポット
    for (const s of [-1, 1]) {
      const sp = new THREE.SpotLight(0xdde6ff, 660, 60, 0.42, 0.6, 1.6);
      sp.position.set(s * 10, 12, s * 8 + 4);
      sp.target.position.set(0, 1.5, 0);
      scene.add(sp, sp.target);
    }

    // ドライブインの建物
    const bld = new THREE.Group();
    const wall = new THREE.Mesh(G.box, M.houseWall);
    wall.scale.set(34, 7, 10); wall.position.set(0, 3.5, -30);
    const glass = new THREE.Mesh(G.plane, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.85, 0.6).multiplyScalar(1.4) }));
    glass.scale.set(26, 3, 1); glass.position.set(0, 2.2, -24.94);
    const roof = new THREE.Mesh(G.box, M.roofTile);
    roof.scale.set(36, 0.5, 12); roof.position.set(0, 7.2, -29.5);
    const signTex = makeTextPlate('ドライブイン　電飾亭', { w: 1024, h: 160, bg: '#050505', fg: '#ff2a6a', size: 0.66 });
    this.ownTex.push(signTex);
    const sign = new THREE.Mesh(G.plane, new THREE.MeshBasicMaterial({ map: signTex, color: new THREE.Color(2.4, 2.4, 2.4) }));
    sign.scale.set(16, 2.5, 1); sign.position.set(0, 9.0, -24.6);
    const signBox = new THREE.Mesh(G.box, M.darkMetal);
    signBox.scale.set(16.6, 3, 0.5); signBox.position.set(0, 9.0, -24.9);
    bld.add(wall, glass, roof, signBox, sign);
    for (let i = 0; i < 5; i++) {
      const vm = new THREE.Mesh(G.box, M.vendingBody);
      vm.scale.set(1.1, 1.85, 0.8); vm.position.set(13 + i * 1.2, 0.93, -24.4);
      const face = new THREE.Mesh(G.plane, M.vending);
      face.scale.set(0.9, 1.2, 1); face.position.set(13 + i * 1.2, 1.15, -23.99);
      bld.add(vm, face);
    }
    scene.add(bld);
    // 遠景の山並み
    const hill = new THREE.Mesh(new THREE.CylinderGeometry(400, 400, 60, 48, 1, true), new THREE.MeshBasicMaterial({ color: 0x020305, side: THREE.BackSide, fog: false }));
    hill.position.y = 10;
    scene.add(hill);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 4000);
    this.camera.position.copy(HOME_POS);
    this.controls = new OrbitControls(this.camera, gfx.renderer.domElement);
    this.controls.target.copy(HOME_TARGET);
    this.controls.addEventListener('start', () => { if (this.flight) this._land(); });
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.minDistance = 9; this.controls.maxDistance = 32;
    this.controls.maxPolarAngle = 1.48;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.5;
    this.controls.enabled = false;
    this.truck = null; this.key = '';
    this.time = 0;
    this.pending = null;
    this.area = null; this.focusKey = null; this.flight = null; this.home = null;
    this.lens = { zoom: 1, x: 0, y: 0 };
  }

  setMode(mode) {
    this.mode = mode;
    this.camera.zoom = 1;
    this.camera.clearViewOffset();
    this.area = null; this.focusKey = null; this.flight = null; this.home = null; this.frameView = null;
    this.lens = { zoom: 1, x: 0, y: 0 };
    this.controls.minDistance = 9;
    this.controls.autoRotate = mode !== 'showcase';
    this.controls.enabled = mode === 'garage';
    this.controls.autoRotateSpeed = mode === 'garage' ? 0.35 : 0.6;
    if (mode === 'title') { this.camera.position.set(11, 1.6, -13); this.controls.target.set(0, 2.4, 0); }
  }

  // Screen area left visible by the garage menu (fractions of the viewport).
  setArea(area) { this.area = area; }

  // Fly the camera to a part for try-on, or back to the view before the try-on with null.
  focus(key) {
    if (key === this.focusKey) return;
    if (!this.focusKey) {
      const from = this.flight || { pos: this.camera.position, target: this.controls.target };
      this.home = { pos: from.pos.clone(), target: from.target.clone() };
    }
    this.focusKey = key;
    if (key && PART_VIEWS[key]) this._aim(key);
    else {
      const home = this.home || { pos: HOME_POS, target: HOME_TARGET };
      this.flight = { target: home.target.clone(), pos: home.pos.clone(), t: 0 };
    }
    this._view();
  }

  // Aim at where the part sits on this truck (trucks differ in length, cab size and height).
  _aim(key) {
    const v = partView(key, this.truck && this.truck.dims);
    const target = new THREE.Vector3(...v.target).applyAxisAngle(UP, YAW);
    const dir = new THREE.Vector3(...v.dir).normalize().applyAxisAngle(UP, YAW);
    this.flight = { target, pos: target.clone().addScaledVector(dir, v.dist), t: 0 };
    this.controls.minDistance = Math.min(9, v.dist * 0.7);
    this.controls.autoRotate = false;
  }

  // Framing used by _frame: the focused part, or the whole truck (a light truck may be enlarged, a trailer shrunk).
  _view() {
    const dims = this.truck && this.truck.dims;
    const part = this.focusKey && partView(this.focusKey, dims);
    this.frameView = part ? { view: part, max: 1 } : { view: homeView(dims), max: dims ? Math.min(1.8, Math.max(1, 12.2 / dims.length)) : 1 };
  }

  _fly(dt) {
    const f = this.flight;
    if (!f) return;
    f.t += dt;
    const k = 1 - Math.exp(-dt * 6);
    this.controls.target.lerp(f.target, k);
    this.camera.position.lerp(f.pos, k);
    if (f.t < 1.4 && this.camera.position.distanceToSquared(f.pos) > 0.003) return;
    this._land();
  }

  _land() {
    this.flight = null;
    if (!this.focusKey) {
      this.controls.minDistance = 9;
      this.controls.autoRotate = this.mode === 'garage';
    }
  }

  // Centre the truck in the uncovered area and shrink it to fit when that area is small.
  _frame(dt) {
    const { w, h } = this.gfx, a = this.area;
    if (!this.frameView) this._view();
    const { view, max } = this.frameView;
    const goal = a ? { zoom: fitZoom(a, w, h, view, this.camera.fov, max), x: w / 2 - (a.x + a.w / 2) * w, y: h / 2 - (a.y + a.h / 2) * h }
      : { zoom: 1, x: 0, y: 0 };
    const k = 1 - Math.exp(-dt * 8), l = this.lens;
    for (const p of ['zoom', 'x', 'y']) l[p] += (goal[p] - l[p]) * k;
    this.camera.zoom = l.zoom;
    this.camera.setViewOffset(w, h, l.x, l.y, w, h);
  }

  show(cfg, name) {
    const key = JSON.stringify(cfg) + name;
    if (key === this.key) return;
    this.key = key;
    clearTimeout(this.pending);
    this.pending = setTimeout(() => this._build(cfg, name), this.truck ? 60 : 0);
  }

  _build(cfg, name) {
    if (this.truck) this.truck.dispose();
    // The builder adds a headliner for showroom trucks so the interior try-on does not see through the cab roof.
    this.truck = buildDecoTruck(cfg, this.assets, { name, showroom: true });
    this.truck.group.rotation.y = YAW;
    this.scene.add(this.truck.group);
    // A sample truck can be a different size: keep the focused part and the whole-truck framing on it.
    if (this.mode === 'garage' && this.focusKey && PART_VIEWS[this.focusKey]) this._aim(this.focusKey);
    this._view();
  }

  update(dt) {
    this.time += dt;
    if (this.mode === 'showcase') {
      const { w, h } = this.gfx;
      const wide = w / h >= 1.4 && h > 500;
      const angle = 0.24 + Math.sin(this.time * 0.23) * 0.22;
      // Keep the camera in front of the diner, even on a narrow portrait screen.
      const dims = this.truck && this.truck.dims;
      const distance = 18 * (dims ? Math.min(1.35, Math.max(0.72, dims.length / 12.2)) : 1);
      this.camera.zoom = Math.min(1, distance * w / ((wide ? 35 : 20) * h));
      this.camera.position.set(Math.sin(angle) * distance, 3.4, -Math.cos(angle) * distance);
      this.controls.target.set(0, dims ? Math.max(1.3, dims.height * 0.5) : 2, 0);
      this.camera.setViewOffset(w, h, wide ? -w * 0.17 : w * 0.09, wide ? 0 : h * 0.09, w, h);
    }
    if (this.mode === 'garage') { this._fly(dt); this._frame(dt); }
    this.controls.update(dt);
    this.sky.position.copy(this.camera.position);
    if (this.truck) this.truck.update(dt, { v: 0, steer: 0, brake: 0, lights: true, deco: true, time: this.time });
  }

  render() {
    const g = this.gfx;
    this.mirror.visible = g.quality > 0;
    // 低画質では鏡面の床を省くため、濡れた床への電飾の映り込みを筋で描く
    setLightStreaks(this.assets, g.quality > 0 ? 0 : 0.55);
    setGlowQuality(this.assets, g.quality, 0.6);
    if (this.camera.aspect !== g.w / g.h) { this.camera.aspect = g.w / g.h; this.camera.updateProjectionMatrix(); }
    g.render(this.scene, this.camera);
  }
}
