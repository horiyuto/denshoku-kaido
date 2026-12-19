import * as THREE from 'three';
import * as T from './textures.js';
import { mulberry32 } from './rng.js';

// 映り込み用の環境シーン。昼は青空と地平線、夕方は茜色、夜は街灯とネオン。
function envScene(kind) {
  const s = new THREE.Scene();
  const panel = (color, intensity, pos, size) => {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), m);
    p.position.set(...pos); p.lookAt(0, 0, 0);
    s.add(p);
  };
  if (kind === 'night') {
    s.background = new THREE.Color(0x020308);
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2;
      panel(0xffa040, 6, [Math.cos(ang) * 20, 9, Math.sin(ang) * 20], [1.5, 0.6]);
    }
    panel(0x4060ff, 2.5, [15, 3, -12], [4, 1.2]);
    panel(0xff2060, 2.5, [-14, 2, 10], [5, 1.2]);
    panel(0x40ff90, 1.5, [-8, 4, -18], [3, 0.8]);
    panel(0xe8eeff, 1.2, [0, 25, 0], [40, 40]);
    // 地面はナトリウム灯に照らされた濡れたアスファルト。紺色だとメッキが塗装に見えてしまう
    panel(0x2a2218, 1, [0, -6, 0], [80, 80]);
    panel(0x151318, 1, [0, 8, 30], [60, 12]);
    panel(0x151318, 1, [0, 8, -30], [60, 12]);
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      panel(0xffc890, 0.9, [Math.cos(ang) * 26, -0.6, Math.sin(ang) * 26], [14, 1.4]);
    }
    // 地平線に連なる街の灯・ネオン（側面のメッキに映る）
    const r = mulberry32(31);
    const cols = [0xffa040, 0xffd8a0, 0xffffff, 0xff3030, 0x60a0ff, 0xff40a0, 0x40ffa0];
    for (let i = 0; i < 70; i++) {
      const ang = r() * Math.PI * 2, d = 24 + r() * 4, y = 0.5 + r() * 3.5;
      panel(cols[Math.floor(r() * cols.length)], 2 + r() * 4, [Math.cos(ang) * d, y, Math.sin(ang) * d], [0.4 + r() * 1.4, 0.25 + r() * 0.5]);
    }
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + 0.4;
      panel(cols[(i * 3) % cols.length], 2.5, [Math.cos(ang) * 22, 5 + (i % 3), Math.sin(ang) * 22], [3, 0.7]);
    }
    return s;
  }
  const P = {
    day: { zen: [0.12, 0.3, 0.78], hor: [0.8, 0.88, 0.98], gh: [0.36, 0.36, 0.33], gl: [0.06, 0.06, 0.055], sun: [0.5, 0.78, -0.45], sunI: 14, sunC: 0xfff4e0, clouds: 1.0 },
    dusk: { zen: [0.05, 0.07, 0.2], hor: [1.1, 0.42, 0.14], gh: [0.2, 0.11, 0.07], gl: [0.03, 0.025, 0.025], sun: [-0.5, 0.12, -0.86], sunI: 12, sunC: 0xffb070, clouds: 0.7, lamps: 3 },
    dayRain: { zen: [0.36, 0.38, 0.42], hor: [0.62, 0.64, 0.68], gh: [0.18, 0.18, 0.18], gl: [0.05, 0.05, 0.05], clouds: 0 },
    duskRain: { zen: [0.1, 0.1, 0.14], hor: [0.5, 0.3, 0.24], gh: [0.12, 0.08, 0.07], gl: [0.03, 0.03, 0.03], clouds: 0, lamps: 3 },
  }[kind];
  const geo = new THREE.SphereGeometry(50, 48, 24);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  const c = new THREE.Color(), a = new THREE.Color(), b = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const h = pos.getY(i) / 50;
    if (h >= 0) c.copy(a.setRGB(...P.hor)).lerp(b.setRGB(...P.zen), Math.pow(h, 0.55));
    else c.copy(a.setRGB(...P.gh)).lerp(b.setRGB(...P.gl), Math.min(1, -h * 5));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  s.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  if (P.sun) {
    const d = new THREE.Vector3(...P.sun).normalize().multiplyScalar(40);
    const sun = new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(P.sunC).multiplyScalar(P.sunI) }));
    sun.position.copy(d);
    s.add(sun);
  }
  for (let i = 0; i < 7 && P.clouds; i++) {
    const ang = i * 0.97 + 0.3, el = 8 + (i % 3) * 5;
    panel(0xffffff, P.clouds, [Math.cos(ang) * 38, el, Math.sin(ang) * 38], [12 + (i % 2) * 8, 2.5]);
  }
  // 路肩の防音壁や街灯の柱が水平線のすぐ下に映る
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    panel(0x101010, 1, [Math.cos(ang) * 30, 2, Math.sin(ang) * 30], [0.5, 8]);
  }
  for (let i = 0; i < (P.lamps || 0) * 4; i++) {
    const ang = (i / (P.lamps * 4)) * Math.PI * 2 + 0.2;
    panel(0xffa040, 5, [Math.cos(ang) * 20, 9, Math.sin(ang) * 20], [1.5, 0.6]);
  }
  return s;
}

function envTexture(renderer, kind) {
  const scene = envScene(kind);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(scene, 0.02).texture;
  pmrem.dispose();
  scene.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  return tex;
}

// 走行する時間帯に合わせて、車体の映り込みを差し替える
export function useEnvironment(a, period = 'night', rain = false) {
  const kind = period === 'night' ? 'night' : period + (rain ? 'Rain' : '');
  if (!a.envs[kind]) a.envs[kind] = envTexture(a.renderer, kind);
  const env = a.envs[kind];
  if (a.env === env) return env;
  a.env = env;
  for (const m of a.envMats) { m.envMap = env; m.needsUpdate = true; }
  return env;
}

// トンネル内などで映り込みを弱める（1 = 通常）
export function setEnvLevel(a, k) {
  for (const m of a.envMats) {
    m.userData.envBase ??= m.envMapIntensity;
    m.envMapIntensity = m.userData.envBase * k;
  }
}

export function trackEnv(a, m) {
  if (m.envMap && a.envMats) a.envMats.add(m);
  return m;
}

export function createAssets(renderer) {
  T.setMaxAniso(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  const a = { tex: {}, mat: {}, geo: {}, envs: {}, envMats: new Set(), renderer };

  // 夜の映り込み用環境マップ（街灯・ネオンの光源を並べたシーンから生成）
  a.env = a.envs.night = envTexture(renderer, 'night');

  const road = T.makeRoadTextures();
  a.tex.road = road.map; a.tex.roadRough = road.rough;
  a.tex.ground = T.makeNoiseTexture(11, 128, 0.55, 1.0);
  a.tex.glow = T.makeGlowTexture(128, 2.0);
  a.tex.pool = T.makeGlowTexture(128, 1.4);
  const win = T.makeWindowTextures(5);
  a.tex.windows = win.map; a.tex.windowsE = win.emissive;
  a.tex.shops = T.makeShopSignAtlas();
  a.tex.chevron = T.makeChevronTexture();
  const uroko = T.makeUrokoTextures();
  a.tex.uroko = uroko.map; a.tex.urokoN = uroko.normal;
  a.tex.streak = T.makeStreakTexture();
  a.tex.grille = T.makeGrilleTexture();
  a.tex.alu = T.makeAluminumBoxTexture();
  a.tex.curtain = T.makeCurtainTexture();
  a.tex.tunnel = T.makeTunnelWallTexture();
  a.tex.waterN = T.makeWaterNormal();
  a.tex.soundWall = T.makeSoundWallTexture();
  a.tex.orbisWarn = T.makeOrbisWarnTexture();
  a.tex.shopFront = T.makeShopFrontTexture();
  a.tex.speed = {};
  for (const l of [40, 50, 60, 80]) a.tex.speed[l] = T.makeSpeedSign(l);

  const M = a.mat;
  M.road = new THREE.MeshStandardMaterial({ map: a.tex.road, roughnessMap: a.tex.roadRough, roughness: 1, metalness: 0 });
  M.ground = new THREE.MeshStandardMaterial({ vertexColors: true, map: a.tex.ground, roughness: 1, metalness: 0 });
  M.concrete = new THREE.MeshStandardMaterial({ color: 0x8a8a84, roughness: 0.9, map: a.tex.ground });
  M.concreteDark = new THREE.MeshStandardMaterial({ color: 0x55554f, roughness: 0.95, map: a.tex.ground });
  M.rail = new THREE.MeshStandardMaterial({ color: 0xdedcd4, roughness: 0.45, metalness: 0.3, side: THREE.DoubleSide });
  M.railPost = new THREE.MeshStandardMaterial({ color: 0xcfcfc8, roughness: 0.5, metalness: 0.3 });
  M.pole = new THREE.MeshStandardMaterial({ color: 0x8c8c86, roughness: 0.7, metalness: 0.2 });
  M.darkMetal = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.6, metalness: 0.5 });
  M.wire = new THREE.LineBasicMaterial({ color: 0x0c0c0c });
  M.sodium = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.55, 0.18).multiplyScalar(7) });
  M.whiteLamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.95, 1.0).multiplyScalar(6) });
  M.pool = new THREE.MeshBasicMaterial({ map: a.tex.pool, color: new THREE.Color(1.0, 0.55, 0.2).multiplyScalar(0.55), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2 });
  M.poolWhite = M.pool.clone(); M.poolWhite.color = new THREE.Color(0.7, 0.8, 0.95).multiplyScalar(0.45);
  M.building = new THREE.MeshStandardMaterial({ map: a.tex.windows, emissiveMap: a.tex.windowsE, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0.9, roughness: 0.85 });
  M.houseWall = new THREE.MeshStandardMaterial({ color: 0x9a9284, roughness: 0.9, map: a.tex.ground });
  M.roofTile = new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.6, metalness: 0.2 });
  M.houseWindow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.75, 0.45).multiplyScalar(0.95) });
  M.shopFront = new THREE.MeshBasicMaterial({ map: a.tex.shopFront, color: new THREE.Color(0.95, 0.95, 0.92).multiplyScalar(0.55) });
  M.shopSign = new THREE.MeshBasicMaterial({ map: a.tex.shops.tex, color: new THREE.Color(1.3, 1.3, 1.3) });
  M.vending = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.66, 0.7, 0.78) });
  M.vendingBody = new THREE.MeshStandardMaterial({ color: 0xc02020, roughness: 0.5 });
  M.treeCrown = new THREE.MeshStandardMaterial({ color: 0x14261a, roughness: 1, flatShading: true });
  M.treeTrunk = new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 1 });
  M.tunnelWall = new THREE.MeshStandardMaterial({ map: a.tex.tunnel, color: 0xcfc8b8, roughness: 0.8, side: THREE.DoubleSide });
  M.tunnelCeil = new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 1, side: THREE.DoubleSide });
  M.soundWall = new THREE.MeshStandardMaterial({ map: a.tex.soundWall, roughness: 0.7, side: THREE.DoubleSide });
  M.water = new THREE.MeshStandardMaterial({ color: 0x050c16, roughness: 0.12, metalness: 0.1, normalMap: a.tex.waterN, normalScale: new THREE.Vector2(0.6, 0.6), envMap: a.env, envMapIntensity: 0.6 });
  a.tex.waterN.repeat.set(1 / 40, 1 / 40);
  M.signBack = new THREE.MeshStandardMaterial({ color: 0x777a7e, roughness: 0.6, metalness: 0.4 });
  M.chevron = new THREE.MeshStandardMaterial({ map: a.tex.chevron, roughness: 0.4, emissive: 0xffffff, emissiveMap: a.tex.chevron, emissiveIntensity: 0.06 });
  M.delineator = new THREE.MeshStandardMaterial({ color: 0xffa020, emissive: 0xff8010, emissiveIntensity: 0.25, roughness: 0.3 });
  M.signalYellow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.6, 0.05).multiplyScalar(5) });
  M.signalOff = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.4 });
  M.orbisFlash = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.02, 0.02) });
  M.greenSign = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.4, 0.5) });

  // 車両用
  M.chrome = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.07, envMap: a.env, envMapIntensity: 1.3 });
  M.chromeUroko = new THREE.MeshStandardMaterial({ color: 0xffffff, map: a.tex.uroko, normalMap: a.tex.urokoN, normalScale: new THREE.Vector2(0.7, 0.7), metalness: 1, roughness: 0.12, envMap: a.env, envMapIntensity: 1.4 });
  // キャブの飾り線（金・紅）
  M.pinGold = new THREE.MeshStandardMaterial({ color: 0xe8b84a, metalness: 1, roughness: 0.22, envMap: a.env, envMapIntensity: 1.2 });
  M.pinRed = new THREE.MeshStandardMaterial({ color: 0xa00c10, metalness: 0.3, roughness: 0.3, envMap: a.env, envMapIntensity: 0.8 });
  M.glass = new THREE.MeshPhysicalMaterial({ color: 0x0a0e14, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.5, envMap: a.env, envMapIntensity: 1.4, side: THREE.DoubleSide, depthWrite: false });
  M.glassDark = new THREE.MeshStandardMaterial({ color: 0x06080c, metalness: 0.6, roughness: 0.08, envMap: a.env, envMapIntensity: 1.0 });
  M.rubber = new THREE.MeshStandardMaterial({ color: 0x0e0e10, roughness: 0.9 });
  M.blackPlastic = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.6 });
  M.steelWheel = new THREE.MeshStandardMaterial({ color: 0x8a8e94, metalness: 0.6, roughness: 0.4, envMap: a.env });
  M.alu = new THREE.MeshStandardMaterial({ map: a.tex.alu, metalness: 0.55, roughness: 0.35, envMap: a.env, envMapIntensity: 0.8 });
  M.aluPlain = new THREE.MeshStandardMaterial({ color: 0xb4b8bc, metalness: 0.55, roughness: 0.35, envMap: a.env, envMapIntensity: 0.8 });
  M.grille = new THREE.MeshStandardMaterial({ map: a.tex.grille, metalness: 0.8, roughness: 0.2, envMap: a.env });
  M.interior = new THREE.MeshStandardMaterial({ color: 0x1c1a1a, roughness: 0.8 });
  M.seat = new THREE.MeshStandardMaterial({ color: 0x3a1018, roughness: 0.7 });
  M.curtain = new THREE.MeshStandardMaterial({ map: a.tex.curtain, roughness: 0.8, side: THREE.DoubleSide, emissive: 0x200008, emissiveIntensity: 0.5 });

  const G = a.geo;
  G.box = new THREE.BoxGeometry(1, 1, 1);
  G.cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
  G.cylHi = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
  G.cone = new THREE.ConeGeometry(0.5, 1, 7);
  G.plane = new THREE.PlaneGeometry(1, 1);
  G.sphere = new THREE.SphereGeometry(0.5, 10, 8);
  G.poolPlane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  for (const m of Object.values(M)) if (m.isMaterial) trackEnv(a, m);
  return a;
}
