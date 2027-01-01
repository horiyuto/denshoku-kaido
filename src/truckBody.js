// 荷台・シャシー・足まわり・後ろ姿。車格（軸配置・寸法）と荷台の種類で組み替える。
// 座標：ctx.xf('body') の中は x・y が大型の寸法（車格の縮尺 k を掛けて描く）、z は実寸。'world' はすべて実寸。
import { CAB_FRONT } from './vehicleSpec.js';
import { BODY_COLORS } from './data.js';
import { planSlab, uvPlane, cellPlane, hexWindow, sideBumperGeo, arcBand, tandemFender, extrudeX, softNormals, lathe, tiltX } from './truckParts.js';
import { makeBoxArt, makeRearArt } from './boxArt.js';
import * as T from './textures.js';

const PI = Math.PI;
const HW = 1.245;

// 後ろの車軸を、近いものどうし（二軸・三軸）でまとめる
export function axleGroups(L) {
  const rear = L.axles.filter((a) => !a.steer).sort((a, b) => a.z - b.z);
  const groups = [];
  for (const a of rear) {
    const g = groups[groups.length - 1];
    if (g && a.z - g[g.length - 1].z < 1.7 && !!a.trailer === !!g[0].trailer) g.push(a);
    else groups.push([a]);
  }
  return groups;
}

// 車輪と車輪の間（サイドバンパーを渡す区間）
export function guardSegments(L) {
  const ax = [...L.axles].sort((a, b) => a.z - b.z);
  const segs = [];
  for (let i = 0; i + 1 < ax.length; i++) {
    const a = ax[i], b = ax[i + 1];
    const z0 = a.z + a.r * 1.23, z1 = b.z - b.r * 1.23;
    if (z1 - z0 > 0.9) segs.push([z0, z1]);
  }
  return segs;
}

function fenderArcGeo(G, r, w) {
  const key = `fArc${r}_${w}`;
  return G[key] || (G[key] = softNormals(extrudeX(arcBand(0, 0, r * 1.154, r * 1.24, 18, 162), w, 0.015, 1, 14), 0.8));
}
function fenderTandemGeo(G, r, d, w) {
  const key = `fTan${r}_${d}_${w}`;
  return G[key] || (G[key] = softNormals(extrudeX(tandemFender(0, d, r * 1.154, r * 1.24, 0), w, 0.015, 1, 10), 0.8));
}
function mixerDrumGeo(G) {
  return G.mixerDrum || (G.mixerDrum = lathe([[0.2, 0], [0.62, 0.2], [0.98, 0.75], [1.12, 1.5], [1.12, 2.3], [0.96, 3.1], [0.62, 3.75], [0.4, 4.0], [0.36, 4.12]], 22));
}

// 荷台の色（0 は荷台の種類ごとの標準）
function bodyMats(ctx, def) {
  const bc = ctx.cfg.bodyColor || 0, M = ctx.M;
  const spec = BODY_COLORS[bc] || BODY_COLORS[0];
  if (!bc) return def;
  if (spec.chrome) return { side: M.chrome, plain: M.chrome };
  if (spec.paint) return { side: ctx.mats.paint, plain: ctx.mats.paint };
  if (spec.sky) return { side: ctx.skyMat(), plain: ctx.solid(0x9ed0ea, 0.2, 0.4) };
  const m = ctx.solid(spec.color, spec.metal ?? 0.25, 0.38);
  return { side: m, plain: m };
}

// 大絵の側板。短い箱は屋号のある前寄りを残して切り取る
function artSideMat(ctx, art, s, len, h) {
  if (art === 4) return ctx.M.chrome;
  const kind = art === 7 ? 6 : art;
  const t = ctx.ownT(makeBoxArt(kind, ctx.name, s > 0 ? 'R' : 'L'));
  const aspect = len / (h * ctx.k), ref = 9.01 / 2.2;
  if (art === 7) { t.repeat.set(1, 0.55); t.offset.set(0, 0); }
  if (aspect < ref) {
    t.repeat.x = aspect / ref;
    t.offset.x = s > 0 ? 1 - t.repeat.x : 0;
  }
  return ctx.ownM(new ctx.THREE.MeshPhysicalMaterial({ map: t, roughness: 0.42, metalness: 0.05, clearcoat: 0.45, clearcoatRoughness: 0.14, envMap: ctx.assets.env, envMapIntensity: 0.45, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.16 }));
}

// ---- シャシー：フレーム・横桁・車軸・タンク・連結台 ----
export function buildChassis(ctx) {
  const { L, k, M } = ctx;
  ctx.xf('world');
  const fm = ctx.mats.frame;
  const fl = L.trailer || !L.body ? 1.2 : Math.min(L.body.floor, 1.2);
  const railY = (fl - 0.34) * k;
  ctx.railY = railY;
  const zF = CAB_FRONT + 0.35 * k, zR = L.frameR;
  for (const x of [-0.45 * k, 0.45 * k]) ctx.B(fm, x, railY, (zF + zR) / 2, 0.16 * k, 0.26 * k, zR - zF);
  for (let z = zF + 0.55; z < zR - 0.3; z += 1.8) ctx.B(fm, 0, railY, z, 0.92 * k, 0.14 * k, 0.09);
  ctx.B(fm, 0, railY, zR - 0.06, 0.92 * k, 0.16 * k, 0.1);
  for (const a of L.axles) {
    if (a.trailer) continue;
    if (a.steer) {
      ctx.B(M.darkMetal, 0, a.r - 0.02, a.z, 1.72 * k, 0.11 * k, 0.11 * k);
      for (const s of [-1, 1]) ctx.B(M.darkMetal, s * 0.45 * k, a.r + 0.14 * k, a.z, 0.09 * k, 0.07 * k, 1.1 * k);
    } else {
      ctx.add(ctx.G.cyl, M.darkMetal, ctx.mtx(0, a.r, a.z, 0.15 * k, 1.95 * k, 0.15 * k, 0, 0, PI / 2));
      ctx.add(ctx.G.sphere, M.darkMetal, ctx.mtx(0, a.r, a.z, 0.44 * k, 0.4 * k, 0.42 * k));
    }
  }
  for (const g of axleGroups(L)) {
    if (g[0].trailer) continue;
    const z0 = g[0].z - 0.7 * k, z1 = g[g.length - 1].z + 0.7 * k;
    for (const s of [-1, 1]) ctx.B(M.darkMetal, s * 0.45 * k, g[0].r + 0.12 * k, (z0 + z1) / 2, 0.09 * k, 0.09 * k, z1 - z0);
  }
  const drive = L.axles.find((a) => !a.steer && !a.trailer);
  if (drive) {
    const zs = CAB_FRONT + 2.0 * k;
    if (drive.z - zs > 0.4) ctx.add(ctx.G.cyl, M.darkMetal, ctx.mtx(0, drive.r + 0.06 * k, (zs + drive.z) / 2, 0.11 * k, drive.z - zs, 0.11 * k, PI / 2));
  }
  // 燃料タンク（角の丸いアルミ・締めバンド・給油口）、エアタンク、バッテリー箱、マフラー
  const r = L.r;
  const first = drive ? drive.z : L.frameR;
  const tz = Math.min(L.cabBack + 2.27 * k, first - r - 0.72 * k);
  if (tz - 0.65 * k > L.axles[0].z + r) {
    ctx.add(ctx.G.fuelTank, ctx.mats.tank, ctx.mtx(0.93 * k, 0.8 * k, tz, k, k, k));
    for (const z of [tz - 0.45 * k, tz + 0.45 * k]) ctx.B(M.darkMetal, 0.93 * k, 0.8 * k, z, 0.52 * k, 0.58 * k, 0.05);
    ctx.add(ctx.G.cyl, M.chrome, ctx.mtx(1.0 * k, 1.09 * k, tz - 0.27 * k, 0.12 * k, 0.05, 0.12 * k));
    for (const z of [tz - 0.75 * k, tz - 0.25 * k]) ctx.add(ctx.G.cyl, M.darkMetal, ctx.mtx(-0.95 * k, 0.85 * k, z, 0.32 * k, 0.45 * k, 0.32 * k, PI / 2));
    ctx.B(M.blackPlastic, -0.95 * k, 0.76 * k, tz + 0.75 * k, 0.5 * k, 0.45 * k, 0.7 * k);
  }
  // トラクター：連結台（第五輪）と背面の足場
  if (L.fifth != null) {
    const y = railY + 0.2 * k;
    ctx.add(ctx.G.cylHi, M.darkMetal, ctx.mtx(0, y, L.fifth, 1.0 * k, 0.1 * k, 1.0 * k));
    ctx.B(M.darkMetal, 0, y - 0.1 * k, L.fifth, 1.1 * k, 0.12 * k, 0.9 * k);
    ctx.B(M.blackPlastic, 0, y + 0.055 * k, L.fifth + 0.35 * k, 0.24 * k, 0.012, 0.5 * k);
    const dz0 = L.cabBack + 0.08, dz1 = L.fifth - 0.6 * k;
    if (dz1 - dz0 > 0.2) ctx.B(ctx.mats.deck, 0, railY + 0.16 * k, (dz0 + dz1) / 2, 1.5 * k, 0.03, dz1 - dz0);
  }
  if (L.trailer) buildTrailerChassis(ctx);
}

// トレーラの台車：縦の大梁・横桁・足（ランディングギヤ）・キングピンの板
function buildTrailerChassis(ctx) {
  const { L, M } = ctx, tr = L.trailer;
  ctx.xf('body');
  const y = tr.floor - 0.3, F = tr.F, R = tr.R;
  for (const s of [-1, 1]) {
    ctx.B(M.darkMetal, s * 0.5, y, (F + R) / 2, 0.12, 0.42, R - F - 0.3);
    ctx.B(M.darkMetal, s * 0.5, y + 0.2, (F + R) / 2, 0.3, 0.04, R - F - 0.3);
  }
  for (let z = F + 0.4; z < R - 0.2; z += 0.9) ctx.B(M.darkMetal, 0, tr.floor - 0.12, z, 2.3, 0.1, 0.08);
  ctx.B(M.darkMetal, 0, tr.floor - 0.18, F + 0.8, 2.2, 0.06, 1.6);
  ctx.xf('world');
  const k = ctx.k, lz = F + 2.4;
  for (const s of [-1, 1]) {
    ctx.B(M.darkMetal, s * 0.75 * k, (tr.floor - 0.5) * k / 2 + 0.05, lz, 0.14 * k, (tr.floor - 0.5) * k, 0.14);
    ctx.B(M.darkMetal, s * 0.75 * k, 0.06, lz, 0.3 * k, 0.05, 0.3);
  }
  ctx.B(M.darkMetal, 0, (tr.floor - 0.6) * k, lz, 1.5 * k, 0.08, 0.08);
  for (const a of tr.axles) {
    ctx.add(ctx.G.cyl, M.darkMetal, ctx.mtx(0, a.r, a.z, 0.15 * k, 1.95 * k, 0.15 * k, 0, 0, PI / 2));
    for (const s of [-1, 1]) ctx.B(M.darkMetal, s * 0.5 * k, (a.r + (tr.floor - 0.5) * k) / 2, a.z, 0.12 * k, (tr.floor - 0.5) * k - a.r, 0.12);
  }
  if (tr.skeleton) {
    // 荷台なし：骨組みの台車の後端と、コンテナの留め金
    ctx.xf('body');
    ctx.B(M.darkMetal, 0, tr.floor - 0.12, R - 0.1, 2.4, 0.2, 0.2);
    for (const s of [-1, 1]) for (const z of [F + 0.2, R - 0.2]) ctx.B(M.chrome, s * 1.15, tr.floor - 0.02, z, 0.12, 0.06, 0.12);
  }
}

// ---- フェンダー・サイドガード／サイドバンパー・泥除け ----
export function buildSides(ctx) {
  const { L, k, M, G, cfg } = ctx;
  const sb = cfg.sideBumper || 0;
  const chromeOpt = ctx.chromeOpt;
  const groups = axleGroups(L);
  ctx.xf('world');
  // 第二前軸のフェンダー
  for (const a of L.axles.slice(1)) {
    if (!a.steer) continue;
    for (const s of [-1, 1]) ctx.add(fenderArcGeo(G, a.r, 0.44 * k), ctx.mats.fender, ctx.mtx(s * 1.05 * k, a.r, a.z));
  }
  // 後ろの車軸：一軸は弧、二軸以上は平らな天板でまとめて包む
  const fullCover = sb === 4;
  for (const g of groups) {
    const a = g[0], b = g[g.length - 1], r = a.r;
    const dual = a.dual;
    const w = (dual ? 0.66 : 0.44) * k, x = (dual ? 0.93 : 1.05) * k;
    for (const s of [-1, 1]) {
      if (g.length === 1) ctx.add(fenderArcGeo(G, r, w), ctx.mats.fender, ctx.mtx(s * x, r, a.z));
      else ctx.add(fenderTandemGeo(G, r, Math.round((b.z - a.z) * 1000) / 1000, w), ctx.mats.fender, ctx.mtx(s * x, r, a.z));
      if (fullCover) {
        // 後ろの二軸を外から覆う鏡面の板（下縁だけタイヤが覗く）
        const z0 = a.z - r * 1.25, z1 = b.z + r * 1.25, y0 = r * 0.92, y1 = Math.max(y0 + 0.3, (L.body ? L.body.floor : 1.2) * k - 0.04);
        ctx.B(M.chrome, s * 1.285 * k, (y0 + y1) / 2, (z0 + z1) / 2, 0.05 * k, y1 - y0, z1 - z0);
        ctx.B(M.blackPlastic, s * 1.31 * k, y0 + 0.08, (z0 + z1) / 2, 0.012, 0.05, z1 - z0 - 0.1);
        ctx.addMarker(s * 1.32 * k, y0 + 0.2, (z0 + z1) / 2, ctx.MC.amber, { rim: 'x', sz: 0.75 });
      }
    }
  }
  // 車輪の間のガード（前バンパーの下端の高さで線をつなぐ）
  ctx.xf('body');
  const segs = guardSegments(L);
  const archMat = sb === 1 || sb === 2 ? ctx.glowMat(ctx.LC.pink, 3.0) : null;
  ctx.guardSegs = segs;
  for (const [z0, z1] of segs) {
    const len = z1 - z0, zc = (z0 + z1) / 2;
    for (const s of [-1, 1]) {
      if (sb === 0 || sb === 4) {
        const bm = chromeOpt ? M.chrome : M.aluPlain;
        ctx.B(bm, s * 1.2, 0.66, zc, 0.05, 0.12, len - 0.02);
        ctx.B(bm, s * 1.2, 0.94, zc, 0.05, 0.1, len - 0.02);
        if (chromeOpt) ctx.add(ctx.uvPlaneTmp(len - 0.1, 0.18), M.chromeUroko, ctx.mtx(s * 1.19, 0.8, zc, 1, 1, 1, 0, s * PI / 2));
        const n = Math.max(2, Math.round(len / 2) + 1);
        for (let i = 0; i < n; i++) ctx.B(M.darkMetal, s * 1.08, 0.8, z0 + 0.24 + (i / (n - 1)) * (len - 0.48), 0.2, 0.4, 0.05);
      } else if (sb === 1 || sb === 2 || sb === 3 || sb === 8) {
        // 地面に近い高さで前後へ続く鏡面板と、横長の発光窓
        const tall = sb === 2, top = tall ? 1.12 : 1.0;
        const parts = sb === 3 && len > 2.4 ? [[z0, z0 + len * 0.42], [z1 - len * 0.42, z1]] : [[z0, z1]];
        for (const [a, b] of parts) {
          const l = b - a, c = (a + b) / 2;
          ctx.tmp(sideBumperGeo(s, tall, l), M.chrome, ctx.mtx(0, 0, c));
          ctx.add(ctx.G.cyl, M.chrome, ctx.rodM([s * 1.255, top, a + 0.12], [s * 1.255, top, b - 0.12], 0.035));
          const nb = Math.max(2, Math.round(l / 1.8) + 1);
          for (let i = 0; i < nb; i++) ctx.B(M.darkMetal, s * 1.02, 0.75, a + 0.3 + (i / (nb - 1)) * (l - 0.6), 0.24, 0.3, 0.06);
          if (tall) ctx.add(ctx.uvPlaneTmp(Math.max(0.4, l - 0.6), 0.56), M.chromeUroko, ctx.mtx(s * 1.303, 0.73, c, 1, 1, 1, 0, s * PI / 2));
          if (sb === 8) ctx.B(ctx.solid(0xf2f2ee, 0.3, 0.3), s * 1.3, 0.86, c, 0.012, 0.18, l - 0.5);
          if (sb === 3 || sb === 8) {
            for (let i = 0, n = Math.max(2, Math.floor((l - 0.5) / 0.55) + 1); i < n; i++) ctx.addMarker(s * 1.31, 0.6, a + 0.25 + (i / (n - 1)) * (l - 0.5), ctx.MC.amber, { phase: i / n, rim: 'x', sz: 0.7 });
            continue;
          }
          const wy = tall ? 0.73 : 0.68, wl = tall ? 1.1 : 0.98, wh = tall ? 0.2 : 0.16;
          const hexBack = hexWindow(wl + 0.06, wh + 0.06), hexLit = hexWindow(wl, wh);
          ctx.keep(hexBack); ctx.keep(hexLit);
          const nw = Math.max(1, Math.round((l - 0.3) / 1.5));
          for (let i = 0; i < nw; i++) {
            const z = nw === 1 ? c : a + 0.75 + (i / (nw - 1)) * (l - 1.5);
            ctx.add(hexBack, M.blackPlastic, ctx.mtx(s * 1.306, wy, z, 1, 1, 1, 0, s * PI / 2));
            ctx.add(hexLit, ctx.glowMat(ctx.LC.mint, 2.2), ctx.mtx(s * 1.309, wy, z, 1, 1, 1, 0, s * PI / 2));
            ctx.panelGlow(s * 1.36, wy, z, ctx.LC.mint, 0.85);
          }
          if (sb === 1) {
            const n = Math.max(2, Math.floor((l - 0.6) / 0.55) + 1);
            for (let i = 0; i < n; i++) ctx.addMarker(s * 1.31, 0.44, a + 0.33 + (i / (n - 1)) * (l - 0.66), ctx.MC.amber, { phase: i / n, rim: 'x', sz: 0.7 });
          } else {
            const n = Math.max(2, Math.floor((l - 0.5) / 0.5) + 1);
            for (let i = 0; i < n; i++) {
              const z = a + 0.25 + (i / (n - 1)) * (l - 0.5);
              ctx.addMarker(s * 1.31, 1.0, z, ctx.rainbowBand(i, n), { phase: i / n, rim: 'x', sz: 0.8 });
              ctx.addMarker(s * 1.31, 0.44, z, ctx.rainbowBand(i, n), { phase: i / n + 0.5, rim: 'x', sz: 0.8 });
            }
          }
        }
      } else if (sb === 5) {
        // 欧州スカート：車体色の平らな板
        ctx.B(ctx.mats.paint, s * 1.22, 0.78, zc, 0.04, 0.56, len - 0.04);
        ctx.B(M.blackPlastic, s * 1.225, 0.47, zc, 0.04, 0.08, len - 0.04);
      } else if (sb === 6 || sb === 7) {
        // 横に並ぶパイプ／バー
        const ys = sb === 6 ? [0.5, 0.74, 0.98] : [0.44, 0.58, 0.72, 0.86, 1.0];
        const pm = sb === 6 ? M.chrome : chromeOpt ? M.chrome : M.aluPlain;
        for (const y of ys) {
          if (sb === 6) ctx.add(ctx.G.cyl, pm, ctx.rodM([s * 1.22, y, z0 + 0.05], [s * 1.22, y, z1 - 0.05], 0.035));
          else ctx.B(pm, s * 1.22, y, zc, 0.04, 0.07, len - 0.1);
        }
        for (const z of [z0 + 0.15, zc, z1 - 0.15]) ctx.B(M.darkMetal, s * 1.12, (ys[0] + ys[ys.length - 1]) / 2, z, 0.2, ys[ys.length - 1] - ys[0] + 0.1, 0.05);
      }
    }
  }
  // 桃色のアーチと、後輪の後ろまで低い線をつなぐ鏡面板
  if (archMat) {
    ctx.xf('world');
    const front = L.axles[0];
    for (const s of [-1, 1]) {
      ctx.add(G.archGlowFront, archMat, ctx.mtx(s * (HW + 0.022) * k, front.r, front.z, 1, front.r / 0.52, front.r / 0.52));
      for (const a of L.axles.slice(1)) if (a.steer) ctx.add(G.archGlowMid, archMat, ctx.mtx(s * 1.285 * k, a.r, a.z, 1, a.r / 0.52, a.r / 0.52));
      for (const g of groups) {
        const a = g[0], b = g[g.length - 1], sc = a.r / 0.52;
        if (g.length === 1) ctx.add(G.archGlowMid, archMat, ctx.mtx(s * 1.285 * k, a.r, a.z, 1, sc, sc));
        else {
          ctx.add(G.archGlowA, archMat, ctx.mtx(s * 1.275 * k, a.r, a.z, 1, sc, sc));
          ctx.add(G.archGlowB, archMat, ctx.mtx(s * 1.275 * k, b.r, b.z, 1, sc, sc));
          ctx.add(ctx.G.cyl, archMat, ctx.rodM([s * 1.275 * k, a.r + 0.675 * sc, a.z], [s * 1.275 * k, a.r + 0.675 * sc, b.z], 0.036));
        }
        ctx.panelGlow(s * 1.34 * k, a.r * 2.3, (a.z + b.z) / 2, ctx.LC.pink, 0.9);
      }
      ctx.panelGlow(s * 1.34 * k, front.r * 2.35, front.z, ctx.LC.pink, 0.9);
    }
    ctx.xf('body');
    const last = groups[groups.length - 1];
    if (last) {
      const lz = last[last.length - 1], z0 = lz.z + lz.r * 1.23, z1 = L.rear - 0.2;
      if (z1 - z0 > 0.35) for (const s of [-1, 1]) ctx.B(M.chrome, s * 1.25, 0.62, (z0 + z1) / 2, 0.06, 0.44, z1 - z0);
    }
  }
  // 泥除け（最後の車軸の後ろ）
  ctx.xf('body');
  const mf = cfg.mudflap || 0;
  const last = groups[groups.length - 1];
  if (last) {
    const a = last[last.length - 1], fz = Math.min(a.z + a.r * 1.54, L.rear - 0.25);
    const long = mf > 0;
    let flapMat = M.rubber;
    if (mf === 1) flapMat = ctx.ownM(new ctx.THREE.MeshStandardMaterial({ map: ctx.ownT(T.makeMudflapTexture(ctx.name)), roughness: 0.8, side: ctx.THREE.DoubleSide }));
    else if (mf >= 2) flapMat = ctx.ownM(new ctx.THREE.MeshStandardMaterial({ map: ctx.ownT(T.makeMudflapStyleTexture(mf, ctx.name)), roughness: 0.7, side: ctx.THREE.DoubleSide }));
    const top = Math.min(1.12, (a.r / ctx.k) * 2.15);
    for (const s of [-1, 1]) {
      const fh = long ? top - 0.06 : top * 0.5;
      ctx.P(flapMat, s * 0.93, top - fh / 2, fz, 0.58, fh);
      if (!long) ctx.P(flapMat, s * 0.93, top - fh / 2, fz, 0.58, fh, 0, PI);
      ctx.B(long ? M.chrome : M.darkMetal, s * 0.93, top + 0.01, fz, 0.64, 0.05, 0.05);
      if (long) for (const x of [0.64, 1.22]) ctx.B(M.chrome, s * x, top - fh / 2, fz + 0.005, 0.02, fh, 0.012);
    }
  }
}

// ---- 荷台 ----
// 戻り値：後ろ姿の位置（rearZ）、テールの高さ（tailY）、後ろの面の上端（top）、箱形かどうか
export function buildCargo(ctx) {
  const { L } = ctx;
  const cg = L.cargo;
  ctx.xf('body');
  if (!L.body) {
    const trailerSk = L.trailer && L.trailer.skeleton;
    const floor = trailerSk ? L.trailer.floor : L.trailer ? L.trailer.floor : (L.chassis.floor || 1.2);
    const rz = trailerSk ? L.trailer.R : L.frameR;
    return { kind: 'none', F: L.cabBack, R: rz, rearZ: rz, tailY: Math.max(0.7, floor - 0.28), floor, top: floor, box: false };
  }
  const info = { kind: cg.kind, F: L.body.F, R: L.body.R, rearZ: L.body.R, floor: L.body.floor, tailY: L.body.floor - 0.28, box: false, top: L.body.floor };
  switch (cg.kind) {
    case 'box': buildBox(ctx, cg, info); break;
    case 'flat': buildFlat(ctx, cg, info); break;
    case 'dump': buildDump(ctx, cg, info); break;
    case 'tank': buildTank(ctx, cg, info); break;
    case 'carrier': buildCarrier(ctx, cg, info); break;
    case 'mixer': buildMixer(ctx, cg, info); break;
  }
  buildLoad(ctx, cg, info);
  return info;
}

function white(ctx) { const m = ctx.solid(0xeeeeea, 0.15, 0.34); return { side: m, plain: m }; }

// 箱（アルミ・ウイング・冷凍・縦リブ・チップ・コンテナ・パネルバン）
function buildBox(ctx, cg, info) {
  const { M, G, cfg } = ctx;
  const F = info.F, R = info.R, B = info.floor, h = cg.h, Tp = B + h, hw = HW;
  const bl = R - F, bz = (F + R) / 2, by = (B + Tp) / 2;
  const art = ctx.art;
  const plainBody = cg.reefer || cg.panel;
  const def = plainBody ? white(ctx)
    : cg.container ? (() => { const m = ctx.solid(0x1d4f9a, 0.3, 0.45); return { side: m, plain: m }; })()
      : cg.chip ? (() => { const m = ctx.solid(0xa4a8ac, 0.6, 0.35); return { side: m, plain: m }; })()
        : { side: M.alu, plain: M.aluPlain };
  const bm = bodyMats(ctx, def);
  const trim = ctx.mats.trim;
  const edge = plainBody || cg.container ? bm.plain : trim;
  const artF = F + 0.22, artR = R - 0.22, artB = B + 0.26;
  const artT = art === 7 ? artB + (h - 0.38) * 0.45 : Tp - 0.12;
  const gate = !plainBody && !cg.container && !cg.chip;
  for (const s of [-1, 1]) {
    const rot = s * PI / 2;
    const am = art ? artSideMat(ctx, art, s, artR - artF, artT - artB) : bm.side;
    ctx.P(am, s * hw, (artB + artT) / 2, (artF + artR) / 2, artR - artF, artT - artB, 0, rot);
    if (art === 7) ctx.P(bm.side, s * hw, (artT + Tp) / 2, (artF + artR) / 2, artR - artF, Tp - artT, 0, rot);
    if (art === 4) {
      const lt = ctx.ownT(T.makeChromeLetteringTexture(ctx.name));
      const lm = ctx.ownM(new ctx.THREE.MeshStandardMaterial({ map: lt, transparent: true, roughness: 0.3, metalness: 0.5, envMap: ctx.assets.env, alphaTest: 0.05 }));
      ctx.P(lm, s * (hw + 0.006), (artB + artT) / 2, (artF + artR) / 2, artR - artF, artT - artB, 0, rot);
    }
    ctx.P(bm.plain, s * hw, (B + artB) / 2, (artF + artR) / 2, artR - artF, artB - B, 0, rot);
    for (const [z0, z1] of [[F, artF], [artR, R]]) ctx.P(bm.plain, s * hw, by, (z0 + z1) / 2, z1 - z0, h, 0, rot);
    // 上枠（丸みのあるレール）と絵の下の帯
    ctx.B(edge, s * (hw + 0.02), Tp - 0.07, bz, 0.06, 0.14, bl + 0.02);
    ctx.add(G.cylHi, edge, ctx.mtx(s * hw, Tp - 0.005, bz, 0.1, bl + 0.02, 0.1, PI / 2));
    ctx.B(edge, s * (hw + 0.03), artB - 0.005, bz, 0.05, 0.045, bl);
    if (gate) {
      // あおり（横の溝と留め具）
      ctx.B(ctx.chromeOpt ? M.chrome : M.aluPlain, s * (hw + 0.02), B + 0.12, bz, 0.05, 0.24, bl);
      if (ctx.chromeOpt) ctx.add(ctx.uvPlaneTmp(bl - 0.1, 0.13), M.chromeUroko, ctx.mtx(s * (hw + 0.047), B + 0.12, bz, 1, 1, 1, 0, rot));
      else for (const y of [B + 0.08, B + 0.16]) ctx.B(M.darkMetal, s * (hw + 0.046), y, bz, 0.006, 0.014, bl - 0.1);
      const nl = Math.max(2, Math.round(bl / 2.6) + 1);
      for (let i = 0; i < nl; i++) {
        const z = F + 0.9 + (i / (nl - 1)) * (bl - 1.8);
        ctx.B(M.chrome, s * (hw + 0.058), B + 0.19, z, 0.03, 0.09, 0.08);
        ctx.B(M.darkMetal, s * (hw + 0.052), B + 0.06, z, 0.02, 0.08, 0.05);
      }
    } else {
      ctx.B(edge, s * (hw + 0.015), B + 0.06, bz, 0.04, 0.12, bl);
    }
    // 角柱
    for (const z of [F + 0.06, R - 0.06]) ctx.B(edge, s * hw, by, z, cg.container ? 0.16 : 0.1, h, cg.container ? 0.16 : 0.12);
    // 縦リブ（波板）：上半分だけのものもある
    if (cg.rib) {
      const y0 = cg.wave ? B + 0.3 + (h - 0.4) * 0.5 : B + 0.14, y1 = Tp - 0.16;
      const rm = cg.container || art ? bm.plain : M.aluPlain;
      for (let z = F + 0.3; z < R - 0.2; z += 0.26) ctx.B(rm, s * (hw + 0.012), (y0 + y1) / 2, z, 0.024, y1 - y0, 0.07);
      if (cg.wave) ctx.B(edge, s * (hw + 0.02), y0 - 0.02, bz, 0.04, 0.05, bl);
    }
    // 横リブ
    if (cg.hrib) for (const f of [0.34, 0.62]) ctx.B(edge, s * (hw + 0.018), B + h * f, bz, 0.036, 0.06, bl - 0.1);
    // チップ箱：外側の太い縦柱
    if (cg.chip) for (let z = F + 0.9; z < R - 0.5; z += 1.25) ctx.B(edge, s * (hw + 0.03), by, z, 0.07, h - 0.1, 0.12);
    // 冷凍・コンテナ：下端の鏡面の帯と側扉
    if (cg.reefer && !art) ctx.B(M.chrome, s * (hw + 0.01), B + 0.2, bz, 0.02, 0.04, bl - 0.3);
  }
  // 床と根太（横から覗く骨組み）
  ctx.B(M.darkMetal, 0, B - 0.035, bz, 2.2, 0.07, bl);
  for (let z = F + 0.25; z < R - 0.15; z += 0.45) ctx.B(M.darkMetal, 0, B - 0.06, z, 2.42, 0.08, 0.07);
  // 屋根
  if (cg.chip) {
    // 上は緑のシート、前は屋根の上へ張り出す
    const tarp = ctx.solid(0x2a6a34, 0.05, 0.9);
    ctx.P(tarp, 0, Tp + 0.05, bz, 2 * hw + 0.06, bl, -PI / 2);
    for (const s of [-1, 1]) ctx.B(tarp, s * (hw + 0.02), Tp - 0.05, bz, 0.03, 0.22, bl);
    for (let z = F + 0.5; z < R - 0.3; z += 0.8) ctx.B(ctx.solid(0xdadada, 0, 0.8), 0, Tp + 0.065, z, 2 * hw + 0.08, 0.02, 0.025);
    const y0 = Math.max(B + 0.5, ctx.C.top + 0.12);
    if (Tp - y0 > 0.3) {
      ctx.B(bm.plain, 0, (y0 + Tp) / 2, F - 0.3, 2 * hw, Tp - y0, 0.6);
      ctx.B(edge, 0, y0, F - 0.3, 2 * hw + 0.04, 0.06, 0.64);
    }
  } else {
    ctx.P(bm.plain === M.chrome ? M.chrome : cg.reefer || cg.panel ? bm.plain : M.aluPlain, 0, Tp, bz, 2 * hw, bl, -PI / 2);
    ctx.B(edge, 0, Tp + 0.03, bz, 0.16, 0.06, bl);
    for (let z = F + 0.4; z < R - 0.3; z += 0.62) ctx.B(M.steelWheel, 0, Tp + 0.012, z, 2 * hw - 0.1, 0.024, 0.05);
    if (cg.hrib) for (const s of [-1, 1]) ctx.B(M.darkMetal, s * (hw - 0.14), Tp + 0.008, bz, 0.02, 0.012, bl - 0.1);
  }
  // 箱の前面（キャブの上に見える部分）
  ctx.P(bm.plain, 0, by, F, 2 * hw, h, 0, PI);
  for (const y of [Tp - 0.26, Tp - 0.12]) ctx.B(M.steelWheel, 0, y, F - 0.012, 2 * hw - 0.1, 0.03, 0.024);
  if (!cfg.torii) ctx.B(edge, 0, Tp - 0.04, F - 0.03, 2 * hw + 0.02, 0.1, 0.07);
  if (cg.reefer) {
    // 前の冷凍機：キャブの屋根より上は前へ張り出す
    const um = ctx.solid(0xdcdcd8, 0.25, 0.4), y0 = ctx.C.top + 0.06, y1 = Math.min(Tp - 0.08, y0 + 0.7);
    if (y1 - y0 > 0.25) {
      ctx.B(um, 0, (y0 + y1) / 2, F - 0.24, 1.7, y1 - y0, 0.46);
      ctx.P(M.blackPlastic, 0, (y0 + y1) / 2, F - 0.472, 1.4, (y1 - y0) * 0.66, 0, PI);
      for (let y = y0 + 0.08; y < y1 - 0.06; y += 0.07) ctx.B(M.darkMetal, 0, y, F - 0.475, 1.4, 0.02, 0.012);
    }
    ctx.B(um, 0, B + 1.0, F - 0.05, 1.4, 0.9, 0.1);
  }
  // 後ろ姿：引っ込んだ観音扉（三面目の大絵）、ヒンジ・ロック棒とハンドル、厚い枠と庇
  const dW = 2 * (hw - 0.13), dB = B + 0.14, dT = Tp - 0.16, dY = (dB + dT) / 2, dH = dT - dB;
  const defaultSkin = !cfg.bodyColor && !plainBody && !cg.container && !cg.chip;
  if (art === 4) {
    ctx.P(M.chrome, 0, dY, R + 0.002, dW, dH);
    const rearTex = ctx.ownT(T.makeRearDoorTexture(ctx.name, art));
    const rlm = ctx.ownM(new ctx.THREE.MeshStandardMaterial({ map: rearTex, transparent: true, alphaTest: 0.05, roughness: 0.3, metalness: 0.5, envMap: ctx.assets.env }));
    ctx.P(rlm, 0, dY, R + 0.006, dW, dH);
  } else if (art && art !== 7) {
    const rearTex = ctx.ownT(makeRearArt(art, ctx.name));
    ctx.P(ctx.ownM(new ctx.THREE.MeshStandardMaterial({ map: rearTex, roughness: 0.4, metalness: 0.08, envMap: ctx.assets.env, envMapIntensity: 0.45, emissive: 0xffffff, emissiveMap: rearTex, emissiveIntensity: 0.14 })), 0, dY, R + 0.002, dW, dH);
  } else if (defaultSkin) {
    const rearTex = ctx.ownT(T.makeRearDoorTexture(ctx.name, 0));
    ctx.P(ctx.ownM(new ctx.THREE.MeshStandardMaterial({ map: rearTex, roughness: 0.4, metalness: 0.35, envMap: ctx.assets.env, envMapIntensity: 0.5 })), 0, dY, R + 0.002, dW, dH);
  } else {
    ctx.P(bm.plain, 0, dY, R + 0.002, dW, dH);
  }
  const rearTrim = cfg.rear === 2 || cfg.rear === 8 ? M.chrome : edge;
  for (const s of [-1, 1]) ctx.B(rearTrim, s * (hw - 0.065), by, R + 0.03, 0.13, h, 0.1);
  ctx.B(rearTrim, 0, Tp - 0.08, R + 0.03, 2 * hw, 0.16, 0.1);
  ctx.B(rearTrim, 0, B + 0.07, R + 0.03, 2 * hw, 0.14, 0.1);
  ctx.tmp(tiltX(planSlab([[-hw - 0.03, R - 0.02], [hw + 0.03, R - 0.02], [hw + 0.03, R + 0.12], [hw - 0.03, R + 0.17], [-hw + 0.03, R + 0.17], [-hw - 0.03, R + 0.12]], Tp - 0.005, 0.035, 0.01), 0.1, Tp, R), rearTrim);
  ctx.B(M.blackPlastic, 0, dY, R + 0.006, 0.014, dH, 0.006);
  for (const x of [-0.022, 0.022]) ctx.B(edge, x, dY, R + 0.012, 0.018, dH, 0.012);
  const rodMat = ctx.chromeOpt ? M.chrome : M.aluPlain;
  const hy = (f) => B + h * f;
  for (const s of [-1, 1]) {
    for (const f of [0.136, 0.388, 0.64, 0.845]) {
      ctx.B(edge, s * 1.06, hy(f), R + 0.02, 0.12, 0.07, 0.035);
      ctx.add(G.cyl, edge, ctx.mtx(s * 1.1, hy(f), R + 0.045, 0.04, 0.1, 0.04));
    }
    for (const x of cg.container ? [s * 0.25, s * 0.75] : [s * 0.3, s * 0.8]) {
      ctx.add(G.cyl, rodMat, ctx.rodM([x, dB + 0.02, R + 0.05], [x, dT - 0.02, R + 0.05], 0.02));
      for (const y of [dB + 0.06, dT - 0.06]) ctx.B(M.darkMetal, x, y, R + 0.04, 0.08, 0.1, 0.05);
      for (const f of [0.29, 0.678]) ctx.B(rodMat, x, hy(f), R + 0.035, 0.07, 0.035, 0.035);
      ctx.add(G.cyl, rodMat, ctx.rodM([x, hy(0.388), R + 0.075], [x - s * 0.2, hy(0.34), R + 0.075], 0.016));
      ctx.B(rodMat, x - s * 0.21, hy(0.34), R + 0.05, 0.04, 0.06, 0.05);
    }
    ctx.addMarker(s * (hw - 0.065), Tp - 0.12, R + 0.1, ctx.MC.red, { deco: false, base: true });
  }
  if (cg.container) for (const s of [-1, 1]) for (const y of [B + 0.06, Tp - 0.06]) for (const z of [F + 0.08, R - 0.08]) ctx.B(M.darkMetal, s * (hw - 0.02), y, z, 0.2, 0.14, 0.2);
  info.box = true;
  info.top = Tp;
  info.sideTop = Tp;
}

// 平ボディ（あおり・シート・幌・クレーン・杭・継ぎ枠・木枠）
function buildFlat(ctx, cg, info) {
  const { M, G, cfg, C } = ctx;
  const F = info.F, R = info.R, B = info.floor, gate = cg.gate, hw = HW;
  const bl = R - F, bz = (F + R) / 2;
  const bm = bodyMats(ctx, { side: M.aluPlain, plain: M.aluPlain });
  const gm = bm.side, trim = ctx.mats.trim;
  const deck = ctx.mats.deck;
  // 床と根太
  ctx.B(M.darkMetal, 0, B - 0.05, bz, 2.3, 0.1, bl);
  ctx.P(deck, 0, B + 0.002, bz, 2 * hw - 0.08, bl - 0.08, -PI / 2);
  for (let z = F + 0.25; z < R - 0.15; z += 0.45) ctx.B(M.darkMetal, 0, B - 0.12, z, 2.42, 0.08, 0.07);
  // あおり（横・前・後ろ）と横の溝、留め具
  const gateRibs = (x, z, len, rot) => {
    const n = Math.max(1, Math.round(gate / 0.2));
    for (let i = 1; i <= n; i++) {
      const y = B + (i / (n + 1)) * gate;
      if (rot) ctx.B(M.darkMetal, x, y, z, 0.006, 0.016, len - 0.1);
      else ctx.B(M.darkMetal, x, y, z, len - 0.1, 0.016, 0.006);
    }
  };
  if (!cg.wood) {
    for (const s of [-1, 1]) {
      ctx.B(gm, s * (hw - 0.02), B + gate / 2, bz, 0.05, gate, bl);
      gateRibs(s * (hw + 0.008), bz, bl, true);
      ctx.B(trim, s * hw, B + gate + 0.02, bz, 0.07, 0.05, bl + 0.02);
      const n = Math.max(2, Math.round(bl / 1.6) + 1);
      for (let i = 0; i < n; i++) ctx.B(trim, s * (hw + 0.02), B + gate / 2, F + 0.1 + (i / (n - 1)) * (bl - 0.2), 0.03, gate, 0.06);
    }
    ctx.B(gm, 0, B + gate / 2, R - 0.02, 2 * hw, gate, 0.05);
    gateRibs(0, R + 0.01, 2 * hw, false);
    ctx.B(trim, 0, B + gate + 0.02, R, 2 * hw + 0.02, 0.05, 0.07);
    ctx.B(gm, 0, B + gate / 2, F + 0.02, 2 * hw, gate, 0.05);
  } else {
    // 高い木枠（茶）：横板と縦の柱
    const wood = ctx.solid(0x5e3c1e, 0.05, 0.85), dark = ctx.solid(0x2e1c0c, 0.05, 0.9);
    for (const s of [-1, 1]) {
      ctx.B(wood, s * (hw - 0.03), B + gate / 2, bz, 0.06, gate, bl);
      for (let y = B + 0.18; y < B + gate - 0.05; y += 0.18) ctx.B(dark, s * (hw + 0.002), y, bz, 0.01, 0.02, bl - 0.1);
      for (let z = F + 0.1; z <= R - 0.09; z += (bl - 0.2) / Math.max(1, Math.round(bl / 1.2))) ctx.B(dark, s * (hw + 0.01), B + gate / 2, z, 0.05, gate + 0.04, 0.08);
    }
    ctx.B(wood, 0, B + gate / 2, R - 0.03, 2 * hw, gate, 0.06);
    for (let y = B + 0.18; y < B + gate - 0.05; y += 0.18) ctx.B(dark, 0, y, R + 0.002, 2 * hw - 0.1, 0.02, 0.01);
    ctx.B(wood, 0, B + gate / 2, F + 0.03, 2 * hw, gate, 0.06);
  }
  let top = B + gate;
  // 前の鳥居（荷台の前の保護枠）：飾り枠を付けたときは付けない
  if (!cfg.frame || cfg.frame === 7) {
    const ty = Math.max(top + 0.2, Math.min(C.top + 0.08, B + 2.3));
    for (const s of [-1, 1]) ctx.B(trim, s * 1.1, (B + ty) / 2, F + 0.06, 0.08, ty - B, 0.08);
    ctx.B(trim, 0, ty, F + 0.06, 2.3, 0.08, 0.1);
    for (let y = top + 0.18; y < ty - 0.08; y += 0.2) ctx.B(trim, 0, y, F + 0.06, 2.14, 0.035, 0.035);
  }
  if (cg.tarp) {
    // シート掛け：荷を包む丸い背の布とロープ
    const tm = bodyMats(ctx, { side: ctx.solid(0x2f6b3c, 0.02, 0.92) }).side;
    const h = cg.tarp, y0 = top - 0.05, tl = bl - 0.2;
    ctx.B(tm, 0, y0 + (h - 0.3) / 2, bz, 2 * hw - 0.06, h - 0.3, tl);
    ctx.add(G.cylHi, tm, ctx.mtx(0, y0 + h - 0.3, bz, 2 * hw - 0.08, tl, 0.62, PI / 2));
    const rope = ctx.solid(0xe8e4d8, 0, 0.8);
    for (let z = F + 0.4; z < R - 0.2; z += 0.62) for (const s of [-1, 1]) ctx.B(rope, s * (hw - 0.02), y0 + (h - 0.3) / 2, z, 0.02, h - 0.3, 0.02);
    for (const s of [-1, 1]) ctx.B(rope, s * (hw - 0.02), y0 + 0.08, bz, 0.02, 0.02, tl);
    top = y0 + h;
  } else if (cg.hood) {
    // 幌：角い幌か、丸い屋根の幌。縦のロープで留める
    const hm = bodyMats(ctx, { side: cg.hood === 'round' ? ctx.solid(0xd8dde0, 0.2, 0.6) : ctx.solid(0x1e4ea0, 0.02, 0.85) }).side;
    const H = 2.2 - gate, y0 = top - 0.02, tl = bl - 0.1;
    const lowH = cg.hood === 'round' ? H - 0.55 : H;
    ctx.B(hm, 0, y0 + lowH / 2, bz, 2 * hw - 0.02, lowH, tl);
    if (cg.hood === 'round') ctx.add(G.cylHi, hm, ctx.mtx(0, y0 + lowH, bz, 2 * hw - 0.02, tl, 1.1, PI / 2));
    const rope = ctx.solid(0xf0ece0, 0, 0.8);
    for (let z = F + 0.3; z < R - 0.1; z += 0.5) for (const s of [-1, 1]) ctx.B(rope, s * (hw - 0.005), y0 + lowH / 2, z, 0.018, lowH, 0.02);
    for (const s of [-1, 1]) ctx.B(M.darkMetal, s * (hw - 0.005), y0 + 0.05, bz, 0.03, 0.04, tl);
    top = y0 + H;
  }
  if (cg.topFrame) {
    // あおりの上の白い継ぎ枠
    const wm = ctx.solid(0xf2f2ee, 0.3, 0.3), fy = top + 0.55;
    for (const s of [-1, 1]) {
      for (let z = F + 0.1; z <= R - 0.09; z += (bl - 0.2) / Math.max(1, Math.round(bl / 1.0))) ctx.B(wm, s * (hw - 0.02), (top + fy) / 2, z, 0.06, fy - top, 0.06);
      ctx.B(wm, s * (hw - 0.02), fy, bz, 0.07, 0.07, bl);
      ctx.B(wm, s * (hw - 0.02), (top + fy) / 2, bz, 0.04, 0.04, bl);
    }
    ctx.B(wm, 0, fy, R - 0.02, 2 * hw, 0.07, 0.07);
    top = fy;
  }
  if (cg.stakes) {
    // 丸太の杭：左右に細長い縦の杭を並べる
    const sm = cg.stakes === 'brown' ? ctx.solid(0x6a4220, 0.1, 0.8) : M.chrome;
    const z0 = F + (cg.crane === 'front' ? 1.2 : 0.35), z1 = R - (cg.crane === 'grapple' ? 1.0 : 0.3);
    const n = Math.max(3, Math.round((z1 - z0) / 1.05) + 1), sh = 1.75;
    for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
      const z = z0 + (i / (n - 1)) * (z1 - z0);
      ctx.B(sm, s * (hw - 0.05), B + sh / 2, z, 0.08, sh, 0.08);
      ctx.B(M.darkMetal, s * (hw - 0.05), B + 0.05, z, 0.14, 0.1, 0.14);
    }
    info.stakes = [z0, z1];
    top = Math.max(top, B + sh);
  }
  if (cg.crane === 'front') buildFrontCrane(ctx, info, cg.stakes ? ctx.solid(0x1a48b0, 0.3, 0.4) : null);
  if (cg.crane === 'grapple') buildGrapple(ctx, info);
  info.top = top;
  info.sideTop = B + gate;
}

// 差し色をクレーンの色にする（白は白、黄橙など）。既定はクリーム白
function craneMat(ctx, fallback) {
  const a = ctx.cfg.accent || 0;
  if (fallback && !a) return fallback;
  return a ? ctx.mats.accent : ctx.solid(0xece6d4, 0.3, 0.35);
}

function buildFrontCrane(ctx, info, fallback) {
  const { M, G } = ctx;
  const cm = craneMat(ctx, fallback);
  const F = info.F, B = info.floor, L = Math.min(info.R - F - 0.6, 4.8);
  const cz = F + 0.42, top = B + 1.55;
  ctx.B(M.darkMetal, 0, B + 0.18, cz, 1.9, 0.34, 0.6);
  for (const s of [-1, 1]) ctx.B(cm, s * 1.05, B - 0.05, cz, 0.24, 0.22, 0.34);
  ctx.add(G.cylHi, cm, ctx.mtx(0.35, (B + 0.35 + top) / 2, cz, 0.42, top - B - 0.35, 0.42));
  ctx.B(cm, 0.35, top + 0.08, cz + 0.05, 0.5, 0.36, 0.56);
  // 折り畳んだブームを荷台の上へ寝かせる（段の違う三段）
  const z1 = cz + L;
  ctx.B(cm, 0.35, top + 0.12, (cz + z1) / 2 + 0.1, 0.3, 0.3, L - 0.1);
  ctx.B(cm, 0.35, top + 0.12, z1 - 0.45, 0.24, 0.24, 0.9);
  ctx.B(M.chrome, 0.35, top - 0.12, cz + 0.6, 0.06, 0.06, 0.9);
  ctx.add(G.cyl, M.darkMetal, ctx.rodM([0.35, top, z1 + 0.05], [0.35, top - 0.5, z1 + 0.05], 0.015));
  ctx.B(ctx.solid(0xe8b020, 0.4, 0.4), 0.35, top - 0.58, z1 + 0.05, 0.12, 0.16, 0.08);
  ctx.B(M.darkMetal, 0.35, top + 0.02, z1 + 0.02, 0.16, 0.5, 0.12);
}

// 後端のグラップルクレーン：柱から上へ、折り返して下へ（横から見て V の字）
function buildGrapple(ctx, info) {
  const { M, G } = ctx;
  const a = ctx.cfg.accent || 0;
  const cm = a === 5 || a === 9 || a === 8 ? ctx.mats.accent : ctx.solid(0xb0140e, 0.35, 0.35);
  const R = info.R, B = info.floor, x = 0.3;
  const p0 = [x, B + 1.55, R - 0.5], p1 = [x, B + 3.05, R - 1.75], p2 = [x, B + 2.05, R - 0.15];
  ctx.B(M.darkMetal, 0, B + 0.2, R - 0.5, 2.0, 0.36, 0.6);
  ctx.add(G.cylHi, cm, ctx.mtx(x, (B + 0.38 + p0[1]) / 2, p0[2], 0.4, p0[1] - B - 0.38, 0.4));
  ctx.B(cm, x, p0[1] + 0.08, p0[2], 0.46, 0.3, 0.5);
  ctx.add(G.box, cm, ctx.rodM(p0, p1, 0.15));
  ctx.add(G.box, cm, ctx.rodM(p1, p2, 0.12));
  ctx.B(cm, x, p1[1], p1[2], 0.34, 0.34, 0.34);
  ctx.add(G.cyl, M.chrome, ctx.rodM([x + 0.18, B + 1.2, R - 0.55], [x + 0.18, B + 2.5, R - 1.3], 0.04));
  ctx.add(G.cyl, M.chrome, ctx.rodM([x - 0.18, p1[1] - 0.25, p1[2] + 0.15], [x - 0.18, p2[1] + 0.35, p2[2] - 0.35], 0.035));
  // 先端のグラップル（爪）
  ctx.add(G.cyl, M.darkMetal, ctx.mtx(p2[0], p2[1] - 0.2, p2[2], 0.16, 0.3, 0.16));
  for (const s of [-1, 1]) ctx.add(G.box, cm, ctx.rodM([p2[0] + s * 0.05, p2[1] - 0.32, p2[2]], [p2[0] + s * 0.32, p2[1] - 0.82, p2[2]], 0.05));
  for (const s of [-1, 1]) ctx.B(M.darkMetal, s * 1.05, B - 0.1, R - 0.5, 0.2, 0.2, 0.3);
}

// ダンプ・脱着コンテナ
function buildDump(ctx, cg, info) {
  const { M, G } = ctx;
  const F = info.F, R = info.R, B = info.floor, H = cg.h, hw = HW;
  const bl = R - F, bz = (F + R) / 2;
  const bm = bodyMats(ctx, (() => { const m = ctx.solid(0x7c8084, 0.55, 0.42); return { side: m, plain: m }; })());
  const sub = ctx.mats.frame, trim = ctx.mats.trim;
  // サブフレームと床
  ctx.B(sub, 0, B - 0.02, bz, 1.2, 0.18, bl);
  ctx.B(bm.plain, 0, B + 0.12, bz, 2 * hw - 0.02, 0.1, bl);
  const y0 = B + 0.17, y1 = y0 + H;
  const zF = cg.hook ? F + 0.9 : F;
  for (const s of [-1, 1]) {
    ctx.B(bm.side, s * (hw - 0.03), (y0 + y1) / 2, (zF + R) / 2, 0.06, H, R - zF);
    ctx.B(trim, s * (hw - 0.01), y1, (zF + R) / 2, 0.1, 0.08, R - zF + 0.02);
    const n = Math.max(2, Math.round((R - zF) / 0.75));
    for (let i = 0; i <= n; i++) ctx.B(bm.plain, s * (hw + 0.01), (y0 + y1) / 2, zF + 0.05 + (i / n) * (R - zF - 0.1), 0.04, H - 0.06, 0.07);
    if (H > 0.9) ctx.B(bm.plain, s * (hw + 0.012), (y0 + y1) / 2, (zF + R) / 2, 0.04, 0.06, R - zF);
    ctx.B(sub, s * (hw - 0.05), y0 - 0.1, (zF + R) / 2, 0.1, 0.12, R - zF);
  }
  // 前の壁（少し高い）と後ろのあおり
  ctx.B(bm.plain, 0, (y0 + y1 + 0.2) / 2, zF + 0.03, 2 * hw, H + 0.2, 0.06);
  ctx.B(trim, 0, y1 + 0.2, zF + 0.03, 2 * hw + 0.02, 0.07, 0.1);
  ctx.B(bm.plain, 0, (y0 + y1) / 2, R - 0.03, 2 * hw - 0.06, H, 0.06);
  ctx.add(G.cyl, trim, ctx.mtx(0, y1 + 0.02, R - 0.02, 0.08, 2 * hw, 0.08, 0, 0, PI / 2));
  for (const s of [-1, 1]) {
    ctx.B(M.darkMetal, s * 0.9, y0 + 0.15, R + 0.02, 0.12, 0.2, 0.06);
    for (let y = y0 + 0.2; y < y1 - 0.1; y += 0.25) ctx.B(bm.plain, s * 0.5, y, R + 0.005, 0.5, 0.03, 0.02);
  }
  // 荷台を上げる油圧の筒
  ctx.add(G.cyl, M.chrome, ctx.rodM([0, B - 0.3, F + 0.5], [0, B + 0.08, F + 1.3], 0.07));
  if (cg.hook) {
    // 脱着コンテナのフックアーム（前は箱が絞られ、黄色い腕が立つ）
    const am = ctx.solid(0xe0a418, 0.35, 0.4);
    for (const s of [-1, 1]) {
      ctx.add(G.box, am, ctx.rodM([s * 0.5, B + 0.05, F + 0.75], [s * 0.5, y1 + 0.5, F + 0.55], 0.1));
    }
    ctx.B(am, 0, y1 + 0.55, F + 0.5, 1.2, 0.2, 0.22);
    ctx.add(G.box, am, ctx.rodM([0, y1 + 0.55, F + 0.5], [0, y1 + 0.5, F + 0.05], 0.08));
    ctx.add(G.box, M.darkMetal, ctx.rodM([0, y1 + 0.5, F + 0.05], [0, y1 + 0.2, F - 0.05], 0.06));
  }
  info.top = y1 + 0.2;
  info.sideTop = y1;
}

// 活魚水槽：前に機器室（ルーバー）、上端の手すり、後ろの梯子、横の銀パイプ
function buildTank(ctx, cg, info) {
  const { M, G } = ctx;
  const F = info.F, R = info.R, B = info.floor, H = cg.h, hw = HW;
  const bl = R - F;
  const bm = bodyMats(ctx, white(ctx));
  const mr = Math.min(1.1, bl * 0.2);
  const y1 = B + H;
  ctx.B(M.darkMetal, 0, B - 0.04, (F + R) / 2, 2.2, 0.08, bl);
  // 機器室
  ctx.B(bm.plain, 0, B + (H - 0.1) / 2, F + mr / 2, 2 * hw - 0.04, H - 0.1, mr);
  for (const s of [-1, 1]) {
    for (let y = B + 0.35; y < y1 - 0.4; y += 0.09) ctx.B(M.darkMetal, s * (hw - 0.01), y, F + mr / 2, 0.02, 0.035, mr - 0.24);
  }
  // 水槽
  const tz = (F + mr + 0.04 + R) / 2, tl = R - F - mr - 0.04;
  ctx.B(bm.side, 0, B + H / 2, tz, 2 * hw, H, tl);
  for (const s of [-1, 1]) ctx.add(G.cylHi, bm.side, ctx.mtx(s * (hw - 0.08), y1, tz, 0.16, tl, 0.16, PI / 2));
  for (const z of [F + mr + 0.5, R - 0.5]) ctx.B(bm.plain, 0, y1 + 0.03, z, 0.9, 0.08, 0.6);
  // 手すり
  const rm = M.chrome;
  const np = Math.max(3, Math.round(tl / 1.0) + 1);
  for (const s of [-1, 1]) {
    for (let i = 0; i < np; i++) ctx.add(G.cyl, rm, ctx.mtx(s * (hw - 0.1), y1 + 0.22, F + mr + 0.1 + (i / (np - 1)) * (tl - 0.2), 0.035, 0.44, 0.035));
    ctx.add(G.cyl, rm, ctx.rodM([s * (hw - 0.1), y1 + 0.44, F + mr + 0.1], [s * (hw - 0.1), y1 + 0.44, R - 0.1], 0.025));
    // 横の銀パイプ
    for (const y of [B + 0.38, B + 0.62]) ctx.add(G.cyl, rm, ctx.rodM([s * (hw + 0.05), y, F + 0.2], [s * (hw + 0.05), y, R - 0.2], 0.035));
    for (const z of [F + 0.4, (F + R) / 2, R - 0.4]) ctx.B(M.darkMetal, s * (hw + 0.025), B + 0.5, z, 0.05, 0.32, 0.05);
  }
  // 後ろの梯子と排水の弁
  for (const x of [0.45, 0.85]) ctx.add(G.cyl, rm, ctx.rodM([x, B + 0.1, R + 0.08], [x, y1 + 0.44, R + 0.08], 0.022));
  for (let y = B + 0.35; y < y1 + 0.4; y += 0.3) ctx.add(G.cyl, rm, ctx.rodM([0.45, y, R + 0.08], [0.85, y, R + 0.08], 0.016));
  for (const x of [-0.6, -0.25]) ctx.add(G.cyl, M.darkMetal, ctx.mtx(x, B + 0.35, R + 0.06, 0.12, 0.14, 0.12, PI / 2));
  info.box = true;
  info.top = y1;
  info.sideTop = y1;
}

// 積載車：縞鋼板の低い床（後ろへ少し下がる）、後ろの歩み板、前のウインチ
function buildCarrier(ctx, cg, info) {
  const { M } = ctx;
  const F = info.F, R = info.R, B = info.floor, hw = HW;
  const bl = R - F + 0.35, bz = (F + R + 0.35) / 2;
  const tilt = Math.atan(0.1 / bl);
  const cm = ctx.solid(0xb8bcc0, 0.7, 0.3);
  const plate = ctx.cfg.bodyColor ? bodyMats(ctx, { side: cm }).side : ctx.mats.checker;
  ctx.B(M.darkMetal, 0, B - 0.06, bz, 2.2, 0.16, bl, tilt);
  ctx.B(plate, 0, B + 0.05, bz, 2 * hw + 0.02, 0.08, bl, tilt);
  for (const s of [-1, 1]) {
    ctx.B(ctx.mats.trim, s * (hw + 0.01), B + 0.05, bz, 0.05, 0.14, bl, tilt);
    ctx.B(plate, s * 0.72, B + 0.55, R + 0.3, 0.5, 1.0, 0.06, -0.12);
  }
  ctx.B(M.darkMetal, 0, B + 0.35, F + 0.35, 0.8, 0.45, 0.4);
  for (const s of [-1, 1]) ctx.B(ctx.mats.trim, s * 1.0, B + 0.9, F + 0.1, 0.08, 1.7, 0.08);
  ctx.B(ctx.mats.trim, 0, B + 1.72, F + 0.1, 2.08, 0.08, 0.1);
  info.top = B + 0.5;
  info.sideTop = B + 0.12;
  info.rearZ = R + 0.35;
  info.deck = B + 0.1;
}

// ミキサー：後ろへ上がるドラム、後ろのホッパー、前の水タンク
function buildMixer(ctx, cg, info) {
  const { M, G } = ctx;
  const F = info.F, R = info.R, B = info.floor;
  const dm = bodyMats(ctx, white(ctx)).side;
  const z0 = F + 0.45, z1 = R - 0.45, len = z1 - z0;
  const ya = B + 1.05, yb = B + 1.55;
  const ang = Math.atan2(yb - ya, len);
  const drum = mixerDrumGeo(G);
  const sc = len / 4.12;
  ctx.add(drum, dm, ctx.mtx(0, ya, z0, 1, sc, 1, PI / 2 - ang));
  const stripe = ctx.mats.accent;
  for (const f of [0.35, 0.62]) {
    const z = z0 + len * f, y = ya + (yb - ya) * f;
    ctx.add(G.cylHi, stripe, ctx.mtx(0, y, z, 2.27, 0.22, 2.27, PI / 2 - ang));
  }
  ctx.B(M.darkMetal, 0, B + 0.4, z0 + 0.2, 1.6, 0.8, 0.3);
  ctx.B(M.darkMetal, 0, B + 0.55, z1 - 0.2, 1.3, 1.1, 0.3);
  ctx.add(G.cone, ctx.mats.trim, ctx.mtx(0, yb + 0.75, R - 0.15, 0.9, 0.6, 0.9, PI));
  ctx.B(ctx.mats.trim, 0, yb - 0.15, R + 0.15, 0.36, 0.06, 0.9, -0.5);
  ctx.add(G.cylHi, dm, ctx.mtx(0, B + 0.45, F + 0.2, 0.55, 2.0, 0.55, 0, 0, PI / 2));
  info.top = yb + 1.1;
  info.sideTop = B + 0.4;
}

// 積み荷：軽バン・クーペ・小型ショベル・丸太
function buildLoad(ctx, cg, info) {
  const ld = ctx.cfg.load || 0;
  if (!ld || !(cg.kind === 'flat' || cg.kind === 'carrier')) return;
  const { M, G } = ctx;
  const y = info.deck ?? info.floor;
  const z0 = info.F + (cg.crane === 'front' ? 1.2 : 0.3), z1 = info.R - (cg.crane === 'grapple' ? 1.0 : 0.15);
  const zc = (z0 + z1) / 2;
  const wheel = (x, z, r) => ctx.add(G.cyl, M.rubber, ctx.mtx(x, y + r, z, r * 2, 0.2, r * 2, 0, 0, PI / 2));
  if (ld === 1 || ld === 2) {
    const car = ctx.solid(0xf0f0ec, 0.3, 0.3), L = Math.min(3.6, z1 - z0 - 0.2), sedan = ld === 2;
    const lz = zc, H = sedan ? 0.62 : 1.05;
    ctx.B(car, 0, y + 0.25 + H / 2, lz, 1.5, H, L);
    const cz = sedan ? lz + 0.15 : lz - 0.1, cl = sedan ? L * 0.45 : L * 0.78;
    ctx.B(car, 0, y + 0.25 + H + (sedan ? 0.2 : 0.42) / 2, cz, 1.36, sedan ? 0.4 : 0.42, cl);
    ctx.B(M.glassDark, 0, y + 0.25 + H + 0.18, cz, 1.38, 0.24, cl - 0.2);
    ctx.B(M.glassDark, 0, y + 0.25 + H + 0.16, cz - cl / 2 - 0.005, 1.2, 0.26, 0.02);
    for (const s of [-1, 1]) for (const z of [lz - L * 0.33, lz + L * 0.33]) wheel(s * 0.66, z, 0.27);
  } else if (ld === 3) {
    const em = ctx.cfg.accent ? ctx.mats.accent : ctx.solid(0x2a7a3a, 0.3, 0.45);
    for (const s of [-1, 1]) ctx.B(M.darkMetal, s * 0.55, y + 0.2, zc, 0.35, 0.4, 2.0);
    ctx.B(em, 0, y + 0.62, zc, 1.3, 0.45, 1.5);
    ctx.B(em, 0.25, y + 1.2, zc + 0.3, 0.75, 0.75, 0.8);
    ctx.B(M.glassDark, 0.25, y + 1.25, zc - 0.11, 0.62, 0.55, 0.02);
    ctx.add(G.box, em, ctx.rodM([-0.35, y + 0.9, zc - 0.6], [-0.35, y + 1.75, zc - 1.2], 0.09));
    ctx.add(G.box, em, ctx.rodM([-0.35, y + 1.75, zc - 1.2], [-0.35, y + 0.75, zc - 1.6], 0.07));
    ctx.B(M.darkMetal, -0.35, y + 0.6, zc - 1.65, 0.6, 0.35, 0.35);
  } else if (ld === 4) {
    // 丸太：杭の間に三段に積む（木口は明るく）
    const bark = ctx.solid(0x4a3220, 0.02, 0.95), cut = ctx.solid(0xc8a070, 0.02, 0.85);
    const L = z1 - z0 - 0.1, rows = [[5, 0.2], [4, 0.2], [3, 0.2]];
    let yy = y + 0.2;
    rows.forEach(([n, r], j) => {
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * 0.42;
        ctx.add(G.cyl, bark, ctx.mtx(x, yy, zc + (j % 2 ? 0.1 : -0.1), r * 2, L, r * 2, PI / 2));
        ctx.add(G.cyl, cut, ctx.mtx(x, yy, zc + (j % 2 ? 0.1 : -0.1) + L / 2 + 0.005, r * 1.9, 0.01, r * 1.9, PI / 2));
      }
      yy += 0.36;
    });
  }
}

// ---- 後ろ姿：テール台・突入防止バー・テール（純正・多連丸・角・表紙型など）・ナンバー ----
export function buildRear(ctx, info) {
  const { M, G, cfg } = ctx;
  ctx.xf('body');
  const Rz = info.rearZ, y = info.tailY, rl = cfg.rear || 0;
  const tailMat = ctx.mats.tail;
  ctx.B(M.darkMetal, 0, y, Rz - 0.12, 2.36, 0.24, 0.14);
  for (const s of [-1, 1]) ctx.B(M.darkMetal, s * 0.45, y, Rz - 0.3, 0.12, 0.2, 0.3);
  ctx.B(M.darkMetal, 0, y - 0.45, Rz - 0.16, 2.3, 0.14, 0.1);
  for (const s of [-1, 1]) {
    ctx.B(M.darkMetal, s * 0.6, y - 0.25, Rz - 0.2, 0.08, 0.34, 0.08);
    ctx.P(ctx.mats.refl, s * 0.62, y - 0.45, Rz - 0.108, 0.42, 0.06);
  }
  let plate = [0, y, Rz - 0.044];
  const round = (x, yy, sc = 0.85) => {
    ctx.add(G.lampCup, M.chrome, ctx.mtx(x, yy, Rz + 0.022, sc, sc, 1, 0, PI));
    ctx.add(G.lens, tailMat, ctx.mtx(x, yy, Rz + 0.05, 0.15 * sc / 0.85, 0.15 * sc / 0.85, 0.02));
    ctx.lamp(x, yy, Rz + 0.12, 'tail');
  };
  const square = (x, yy, w = 0.17, h = 0.13) => {
    ctx.B(M.chrome, x, yy, Rz + 0.03, w + 0.04, h + 0.04, 0.04);
    ctx.B(tailMat, x, yy, Rz + 0.052, w, h, 0.008);
    ctx.lamp(x, yy, Rz + 0.12, 'tail');
  };
  const backing = (x0, x1, yy, hh = 0.3) => {
    ctx.B(M.chrome, (x0 + x1) / 2, yy, Rz - 0.02, Math.abs(x1 - x0) + 0.12, hh, 0.08);
    ctx.B(M.blackPlastic, (x0 + x1) / 2, yy, Rz + 0.022, Math.abs(x1 - x0) + 0.06, hh - 0.07, 0.006);
  };
  const row = (n, x0, x1, yy, fn) => { for (let i = 0; i < n; i++) fn(x0 + (n === 1 ? 0.5 : i / (n - 1)) * (x1 - x0), yy); };
  const turn = (yy) => { for (const s of [-1, 1]) ctx.addMarker(s * 1.12, yy, Rz + 0.07, ctx.MC.amber, { deco: false, turn: s, rim: 'z' }); };
  if (rl === 0) {
    for (const s of [-1, 1]) {
      ctx.add(G.tailUnit, M.blackPlastic, ctx.mtx(s * 0.8, y, Rz + 0.01));
      ctx.B(tailMat, s * 0.8, y, Rz + 0.072, 0.22, 0.13, 0.008);
      ctx.B(ctx.mats.lensWhite, s * 0.6, y, Rz + 0.072, 0.12, 0.13, 0.008);
      ctx.lamp(s * 0.8, y, Rz + 0.12, 'tail');
      ctx.addMarker(s * 1.0, y, Rz + 0.1, ctx.MC.amber, { deco: false, turn: s, rim: 'z' });
    }
  } else if (rl === 1 || rl === 2) {
    // 横一線の多連丸テール（ナンバーをはさんで左右4灯ずつ）
    for (const s of [-1, 1]) { backing(s * 0.4, s * 1.09, y + 0.02); row(4, s * 0.4, s * 1.09, y + 0.02, (x, yy) => round(x, yy)); }
    turn(y + 0.24);
  } else if (rl === 3) {
    for (const s of [-1, 1]) { backing(s * 0.3, s * 1.14, y + 0.02, 0.26); row(6, s * 0.3, s * 1.14, y + 0.02, (x, yy) => round(x, yy, 0.7)); }
    turn(y + 0.24);
  } else if (rl === 4 || rl === 9) {
    for (const s of [-1, 1]) { backing(s * 0.5, s * 1.06, y + 0.02); row(3, s * 0.5, s * 1.06, y + 0.02, (x, yy) => round(x, yy, 0.92)); }
    if (rl === 4) for (let i = 0; i < 8; i++) ctx.addMarker(-0.95 + i * (1.9 / 7), y - 0.22, Rz - 0.06, ctx.MC.amber, { phase: i / 8, rim: 'z', sz: 0.7 });
    turn(y + 0.24);
  } else if (rl === 5) {
    backing(-1.08, 1.08, y + 0.26, 0.24);
    row(10, -1.0, 1.0, y + 0.26, (x, yy) => square(x, yy));
    for (const s of [-1, 1]) for (const x of [0.62, 0.9]) square(s * x, y - 0.02, 0.2, 0.12);
    turn(y - 0.24);
  } else if (rl === 6 || rl === 7 || rl === 10) {
    const n = rl === 6 ? 9 : rl === 7 ? 10 : 8;
    backing(-1.08, 1.08, y + 0.04, 0.28);
    row(n, -1.02, 1.02, y + 0.04, (x, yy) => round(x, yy, 0.78));
    if (rl === 6) row(3, -0.3, 0.3, y - 0.24, (x, yy) => round(x, yy, 0.7));
    if (rl === 7) for (const x of [-0.85, -0.6, 0.6, 0.85]) round(x, y - 0.24, 0.7);
    plate = rl === 6 ? [0.72, y - 0.26, Rz + 0.02] : [0, y - 0.26, Rz + 0.02];
    turn(y + 0.26);
  } else if (rl === 8) {
    // 表紙型：上段は左右の端まで丸10、下段中央に丸3×2、ナンバーは下段右、左は鏡面枠
    backing(-1.12, 1.12, y + 0.08, 0.28);
    row(10, -1.06, 1.06, y + 0.08, (x, yy) => round(x, yy, 0.8));
    ctx.B(M.chrome, 0, y - 0.27, Rz - 0.01, 0.78, 0.42, 0.08);
    ctx.B(M.blackPlastic, 0, y - 0.27, Rz + 0.032, 0.72, 0.36, 0.006);
    for (const yy of [y - 0.19, y - 0.35]) row(3, -0.22, 0.22, yy, (x, y2) => round(x, y2, 0.62));
    ctx.B(M.chrome, -0.74, y - 0.27, Rz + 0.01, 0.52, 0.3, 0.05);
    ctx.B(M.blackPlastic, -0.74, y - 0.27, Rz + 0.037, 0.44, 0.22, 0.006);
    ctx.B(M.chrome, 0.74, y - 0.27, Rz + 0.01, 0.52, 0.3, 0.05);
    plate = [0.74, y - 0.27, Rz + 0.045];
    turn(y + 0.3);
  }
  if (rl === 2) {
    const rt = ctx.ownT(T.makeAndonTexture(ctx.name, 1));
    const rm = ctx.ownM(new ctx.THREE.MeshBasicMaterial({ map: rt, color: new ctx.THREE.Color(1.5, 1.5, 1.5) }));
    ctx.andonMats.push(rm);
    ctx.B(M.chrome, 0, y - 0.26, Rz - 0.06, 1.3, 0.24, 0.08);
    ctx.P(rm, 0, y - 0.26, Rz - 0.018, 1.2, 0.19);
    for (let k = 0; k < 10; k++) {
      if (info.box) ctx.addMarker(-1.1 + k * 0.245, info.top - 0.24, Rz + 0.07, k % 2 ? ctx.MC.lav : ctx.MC.white, { phase: k / 10, rim: 'z', sz: 0.85 });
      ctx.addMarker(-1.1 + k * 0.245, y - 0.45, Rz - 0.1, ctx.MC.amber, { phase: k / 10 + 0.5, rim: 'z', sz: 0.75 });
    }
  }
  ctx.add(G.plane, ctx.mats.plate, ctx.mtx(plate[0], plate[1], plate[2], 0.44, 0.22, 1));
}

// ---- 箱のマーカー（七色は前から後ろへ色の帯でそろえ、縁は緑白）と、新しい側灯 ----
export function buildBodyMarkers(ctx, info) {
  const { cfg, MC } = ctx;
  ctx.xf('body');
  const ml = cfg.markers || 0;
  const F = info.kind === 'none' ? ctx.L.cabBack + 0.3 : info.F, R = info.kind === 'none' ? info.rearZ - 0.3 : info.R;
  const B = info.floor, hw = HW + 0.06, top = info.box ? info.top : info.sideTop ?? B;
  const sb = cfg.sideBumper || 0;
  const zs = [];
  for (let z = F + 0.25; z < R - 0.1; z += ml >= 2 ? 0.42 : 0.5) zs.push(z);
  const seg = (ctx.guardSegs || []).reduce((a, b) => (b[1] - b[0] > (a ? a[1] - a[0] : 0) ? b : a), null);
  const low = (z) => (seg ? seg[0] + 0.2 + ((z - F) / Math.max(0.1, R - F)) * (seg[1] - seg[0] - 0.4) : z);
  for (const s of [-1, 1]) {
    const x = s * hw;
    if (ml === 0) {
      const n = Math.max(2, Math.round((R - F) / 3) + 1);
      for (let i = 0; i < n; i++) ctx.addMarker(x, B - 0.12, F + 0.6 + (i / (n - 1)) * (R - F - 1.2), MC.amber, { deco: false, base: true, rim: 'x' });
    } else if (ml === 1) {
      zs.forEach((z, k) => ctx.addMarker(x, B - 0.12, z, MC.amber, { phase: k / zs.length, rim: 'x', sz: 0.8 }));
    } else if (ml <= 3) {
      zs.forEach((z, k) => {
        ctx.addMarker(x, B - 0.1, z, ctx.rainbowBand(k, zs.length), { phase: k / zs.length, rim: 'x', sz: 0.85 });
        if (!sb || sb >= 5) ctx.addMarker(x - s * 0.04, 0.6, low(z), ctx.rainbowBand(k, zs.length), { phase: k / zs.length + 0.3, sz: 0.8 });
      });
      if (ml === 3 && top > B + 0.5) {
        for (let y = B + 0.25; y < top - 0.1; y += 0.32) {
          ctx.addMarker(x, y, F + 0.03, MC.mint, { phase: y / 4, sz: 0.8 });
          ctx.addMarker(x, y, R - 0.03, MC.red, { phase: y / 4 + 0.5, sz: 0.8 });
        }
        zs.forEach((z, k) => ctx.addMarker(x, top - 0.04, z, MC.mint, { phase: k / zs.length + 0.6, sz: 0.8 }));
      }
    } else if (ml === 4) {
      // 赤い菱形の側灯（鏡面の菱の台座）
      zs.filter((_, k) => k % 2 === 0).forEach((z, k) => {
        ctx.B(ctx.M.chrome, x - s * 0.03, B - 0.1, z, 0.03, 0.17, 0.17, PI / 4);
        ctx.addMarker(x, B - 0.1, z, MC.red, { phase: k / zs.length, sz: 0.9, rot: PI / 4 });
      });
    } else if (ml === 5 || ml === 6) {
      const c = ml === 5 ? MC.yellow : MC.green;
      zs.forEach((z, k) => ctx.addMarker(x, B - 0.1, z, c, { phase: k / zs.length, rim: 'x', sz: 0.85 }));
      // 箱の輪郭（桃／緑）を光の線で縁取る
      const lc = ml === 5 ? ctx.LC.pink : ctx.LC.mint, gm = ctx.glowMat(lc, 2.6);
      const yT = top - 0.03;
      ctx.B(gm, x - s * 0.02, yT, (F + R) / 2, 0.03, 0.035, R - F);
      if (ml === 6) ctx.B(gm, x - s * 0.02, B + 0.02, (F + R) / 2, 0.03, 0.035, R - F);
      if (top > B + 0.5) for (const z of [F + 0.02, R - 0.02]) ctx.B(gm, x - s * 0.02, (B + yT) / 2, z, 0.03, yT - B, 0.035);
      for (let z = F + 0.8; z < R - 0.4; z += 2.2) ctx.panelGlow(x + s * 0.06, yT, z, lc, 0.8);
    } else if (ml === 7) {
      zs.filter((_, k) => k % 2 === 0).forEach((z, k) => ctx.addMarker(x, B - 0.1, z, MC.blue, { phase: k / zs.length, rim: 'x', sz: 0.95 }));
    }
  }
}

// ---- キャブの後ろ：鳥居・背柱・前立て・プロテクタ・行灯・梯子、荷台の上の筒や薄板 ----
export function buildCabBack(ctx, info) {
  const { M, G, cfg, L, C } = ctx;
  ctx.xf('body');
  const tr = cfg.torii || 0, fr = cfg.frame || 0;
  const zBack = L.cabBack;
  const tz = L.body ? L.body.F + 0.03 : zBack + 0.18;
  const cabTop = C.top;
  // 鳥居（箱の前端に立つ門型の柱。上に反った笠木、貫と額束）
  if (tr > 0) {
    for (const s of [-1, 1]) {
      ctx.B(M.chrome, s * 1.3, 2.86, tz, 0.1, 2.72, 0.1);
      ctx.B(M.chrome, s * 1.3, 1.53, tz, 0.15, 0.06, 0.15);
    }
    ctx.B(M.chrome, 0, 4.06, tz, 2.6, 0.08, 0.07);
    ctx.B(M.chrome, 0, 4.27, tz, 2.84, 0.1, 0.16);
    for (const s of [-1, 1]) ctx.B(M.chrome, s * 1.5, 4.31, tz, 0.3, 0.08, 0.16, 0, 0, s * 0.3);
    ctx.B(M.chrome, 0, 4.165, tz, 0.3, 0.14, 0.08);
    if (tr === 2) {
      const tt = ctx.ownT(T.makeTateAndonTexture(ctx.name));
      const tm = ctx.ownM(new ctx.THREE.MeshBasicMaterial({ map: tt, color: new ctx.THREE.Color(1.6, 1.6, 1.6) }));
      ctx.andonMats.push(tm);
      for (const s of [-1, 1]) {
        const ax = s * 1.43;
        ctx.B(M.chrome, ax, 2.75, tz, 0.18, 1.78, 0.22);
        ctx.P(tm, ax + s * 0.092, 2.75, tz, 0.18, 1.66, 0, s * PI / 2);
        ctx.P(tm, ax, 2.75, tz - 0.112, 0.14, 1.66, 0, PI);
        ctx.panelGlow(ax + s * 0.15, 2.75, tz - 0.05, ctx.LC.mint, 1.0);
      }
      for (let k = 0; k < 11; k++) ctx.addMarker(-1.2 + k * 0.24, 4.27, tz - 0.1, ctx.MC.mint, { phase: k / 11, rim: 'z', sz: 0.7 });
      ctx.addMarker(0, 4.165, tz - 0.06, ctx.MC.white, { phase: 0.5, rim: 'z' });
    }
  }
  const fz = zBack + 0.12;
  const hiTop = Math.max(info.box ? info.top : 0, cabTop + 0.55);
  if (fr === 1) {
    // 菱格子の背柱
    const y0 = 1.25, y1 = hiTop;
    for (const s of [-1, 1]) ctx.B(M.chrome, s * 1.08, (y0 + y1) / 2, fz, 0.14, y1 - y0, 0.14);
    ctx.B(M.chrome, 0, y1, fz, 2.3, 0.12, 0.14);
    ctx.P(ctx.mats.lattice, 0, (y0 + y1) / 2 + 0.05, fz - 0.02, 2.0, y1 - y0 - 0.1, 0, PI);
    ctx.P(ctx.mats.lattice, 0, (y0 + y1) / 2 + 0.05, fz + 0.02, 2.0, y1 - y0 - 0.1);
  } else if (fr === 2 || fr === 3) {
    // 前立て：ウロコ板か、背の高い鏡面の板
    const y1 = fr === 2 ? cabTop + 0.35 : Math.max(hiTop, cabTop + 0.9);
    const y0 = 1.2;
    const w = 2.3;
    ctx.B(M.chrome, 0, (y0 + y1) / 2, fz, w, y1 - y0, 0.06);
    if (fr === 2) ctx.add(ctx.uvPlaneTmp(w - 0.16, y1 - y0 - 0.16), M.chromeUroko, ctx.mtx(0, (y0 + y1) / 2, fz - 0.032, 1, 1, 1, 0, PI));
    else for (let x = -0.95; x <= 0.96; x += 0.19) ctx.B(M.chrome, x, (y0 + y1) / 2, fz - 0.04, 0.05, y1 - y0 - 0.2, 0.03);
    for (const s of [-1, 1]) ctx.B(M.chrome, s * 1.17, (y0 + y1) / 2, fz, 0.1, y1 - y0 + 0.06, 0.12);
    ctx.B(M.chrome, 0, y1, fz, w + 0.1, 0.1, 0.14);
    for (const s of [-1, 1]) ctx.B(M.chrome, s * 0.95, y1 + 0.1, fz, 0.35, 0.12, 0.1, 0, 0, s * 0.35);
    for (let k = 0; k < 7; k++) ctx.addMarker(-0.9 + k * 0.3, y1 + 0.03, fz - 0.09, ctx.MC.amber, { phase: k / 7, rim: 'z', sz: 0.7 });
  } else if (fr === 4) {
    // プロテクタ：箱の前から立ち上がり、キャブの屋根の上へ張り出す。前縁に緑の角灯、上にラッパ
    const y1 = cabTop + 0.42, zF = CAB_FRONT + 1.35 * ctx.k - 0.6;
    ctx.B(ctx.mats.paint, 0, (1.2 + y1) / 2, fz, 2.36, y1 - 1.2, 0.06);
    ctx.B(M.chrome, 0, y1, (fz + zF) / 2, 2.4, 0.06, fz - zF + 0.06);
    for (const s of [-1, 1]) ctx.B(M.chrome, s * 1.19, y1 - 0.12, (fz + zF) / 2, 0.04, 0.24, fz - zF);
    const gl = ctx.lampMat(ctx.assets.tex.lampSq, [0.35, 1, 0.5], 1.6);
    ctx.add(ctx.cellTmp(2.2, 0.16, 0.09), gl, ctx.mtx(0, y1 - 0.11, zF - 0.035, 1, 1, 1, 0, PI));
    ctx.B(M.chrome, 0, y1 - 0.11, zF - 0.01, 2.36, 0.22, 0.04);
    for (const x of [-0.7, 0, 0.7]) ctx.panelGlow(x, y1 - 0.11, zF - 0.1, [0.35, 1, 0.5], 0.8);
    for (let k = 0; k < 6; k++) {
      const x = -0.75 + k * 0.3;
      ctx.add(G.trumpet, M.chrome, ctx.mtx(x, y1 + 0.1, zF + 0.2));
      ctx.addMarker(x, y1 + 0.1, zF + 0.08, k % 2 ? ctx.MC.green : ctx.MC.white, { phase: k / 6, sz: 0.85 });
    }
  } else if (fr === 5 || fr === 6) {
    // 前立て行灯（前を向いた大きな行灯をキャブの上に立てる）
    const y0 = cabTop + 0.06, y1 = cabTop + 0.62;
    const at = ctx.ownT(T.makeAndonTexture(ctx.name, fr === 5 ? 6 : 2));
    const am = ctx.ownM(new ctx.THREE.MeshBasicMaterial({ map: at, color: new ctx.THREE.Color(1.6, 1.6, 1.6) }));
    ctx.andonMats.push(am);
    ctx.B(M.chrome, 0, (y0 + y1) / 2, fz, 2.3, y1 - y0 + 0.08, 0.2);
    ctx.P(am, 0, (y0 + y1) / 2, fz - 0.102, 2.18, y1 - y0 - 0.02, 0, PI);
    ctx.panelGlow(0, (y0 + y1) / 2, fz - 0.2, fr === 5 ? [1, 0.85, 0.3] : ctx.LC.mint, 1.2);
    for (const s of [-1, 1]) ctx.B(M.chrome, s * 1.0, (1.2 + y0) / 2, fz, 0.1, y0 - 1.2, 0.1);
  } else if (fr === 7) {
    // 背面の梯子
    const y1 = Math.max(cabTop, info.box ? info.top : cabTop);
    for (const x of [0.45, 0.85]) ctx.add(G.cyl, M.chrome, ctx.rodM([x, 1.25, zBack + 0.07], [x, y1, zBack + 0.07], 0.025));
    for (let y = 1.45; y < y1 - 0.05; y += 0.3) ctx.add(G.cyl, M.chrome, ctx.rodM([0.45, y, zBack + 0.07], [0.85, y, zBack + 0.07], 0.018));
  }
  // 荷台の上：長い筒（赤線）と銀の薄板
  const rf = cfg.roof || 0;
  if (info.box && (rf === 1 || rf === 7)) {
    const y = info.top, z0 = info.F + 0.3, z1 = info.R - 0.3;
    for (const s of [-1, 1]) {
      if (rf === 1) {
        ctx.add(G.cylHi, M.chrome, ctx.mtx(s * 1.05, y + 0.16, (z0 + z1) / 2, 0.2, z1 - z0, 0.2, PI / 2));
        for (const z of [z0 + 0.3, z1 - 0.3]) ctx.add(G.cylHi, ctx.solid(0xb00c12, 0.4, 0.3), ctx.mtx(s * 1.05, y + 0.16, z, 0.215, 0.1, 0.215, PI / 2));
        ctx.add(G.cylHi, ctx.solid(0xb00c12, 0.4, 0.3), ctx.mtx(s * 1.05, y + 0.16, (z0 + z1) / 2, 0.208, (z1 - z0) * 0.7, 0.208, PI / 2));
        for (let z = z0 + 0.6; z < z1 - 0.4; z += 1.6) ctx.B(M.chrome, s * 1.05, y + 0.05, z, 0.06, 0.1, 0.06);
        ctx.add(G.sphere, M.chrome, ctx.mtx(s * 1.05, y + 0.16, z0, 0.2, 0.2, 0.2));
        ctx.add(G.sphere, M.chrome, ctx.mtx(s * 1.05, y + 0.16, z1, 0.2, 0.2, 0.2));
      } else {
        ctx.B(M.chrome, s * 1.15, y + 0.14, (z0 + z1) / 2, 0.03, 0.26, z1 - z0);
        for (let z = z0 + 0.3; z < z1; z += 1.5) ctx.B(M.chrome, s * 1.15, y + 0.03, z, 0.06, 0.06, 0.06);
      }
    }
  }
}
