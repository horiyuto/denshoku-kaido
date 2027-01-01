import * as THREE from 'three';
import { mulberry32 } from './rng.js';
import { makeCanvas, toTex, FONT_BRUSH } from './textures.js';

// 手描き風の箱絵。左右と後ろで別の構図を、筆致・飛沫・明暗だけで描くオリジナル図案。
// 暗い地に金茶の光を当て、縮小しても大きな明暗の形で読めるようにする。
// kind 1:富士と大波 2:夜桜吹雪 3:紅蓮の炎。side 'R' は運転席側（+x、前が右）、'L' は助手席側（前が左）。

const W = 2048, H = 600, RS = 512;
const PI = Math.PI;

const lut = (stops) => {
  const rgb = stops.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
  const out = [];
  for (let i = 0; i < 64; i++) {
    const t = (i / 63) * (rgb.length - 1), k = Math.min(rgb.length - 2, Math.floor(t)), f = t - k;
    const c = [0, 1, 2].map((j) => Math.round(rgb[k][j] + (rgb[k + 1][j] - rgb[k][j]) * f));
    out.push(`rgb(${c[0]},${c[1]},${c[2]})`);
  }
  return (t) => out[Math.max(0, Math.min(63, Math.round(t * 63)))];
};
const GOLD = lut(['#060302', '#1a0d05', '#3a1f09', '#6a3f12', '#a66e1e', '#d8a43e', '#f2d488', '#fff4d6']);
const SEA = lut(['#030608', '#071216', '#0d2224', '#1b3a36', '#3c5a46', '#806e3a', '#d0a450', '#fbeec6']);
const NIGHT = lut(['#040308', '#0b0712', '#1a101c', '#33201e', '#5e3a1c', '#9c6a28', '#dcae58', '#fff0c8']);
const SAKURA = lut(['#060208', '#170814', '#36122a', '#6a2446', '#b0506c', '#e098a8', '#ffd6e0', '#fff8f4']);
const BARK = lut(['#040202', '#120806', '#24120a', '#3e220e', '#6a4016', '#a87428', '#e0b660', '#fff0cc']);
const FIRE = lut(['#040102', '#180303', '#3e0704', '#7e1206', '#c4360a', '#ec7c16', '#ffc850', '#fff6d6']);

const clamp01 = (v) => Math.max(0, Math.min(1, v));

// 筆の一筆（両端は丸く、bend で弧を描く）
function stroke(g, x, y, ang, len, w, col, a, bend = 0) {
  const c = Math.cos(ang), s = Math.sin(ang), hx = (c * len) / 2, hy = (s * len) / 2;
  g.globalAlpha = a; g.strokeStyle = col; g.lineWidth = w;
  g.beginPath(); g.moveTo(x - hx, y - hy);
  g.quadraticCurveTo(x - s * bend * len, y + c * bend * len, x + hx, y + hy);
  g.stroke();
}

// 向きと明るさの場に沿って筆致を重ねる
function field(g, r, { box, path, n, angle, light, pal, w = [4, 14], len = [16, 60], a = [0.35, 0.85], bend = 0, jitter = 0.18, bristle = 0.3 }) {
  const [x0, y0, x1, y1] = box;
  for (let k = 0; k < n; k++) {
    const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0);
    if (path && !g.isPointInPath(path, x, y)) continue;
    const t = light(x, y);
    if (t < 0) continue;
    const ang = angle(x, y) + (r() - 0.5) * jitter;
    const ww = w[0] + r() * (w[1] - w[0]), ll = len[0] + r() * (len[1] - len[0]);
    const b = typeof bend === 'function' ? bend(x, y) : bend * (0.4 + r());
    stroke(g, x, y, ang, ll, ww, pal(t + (r() - 0.5) * 0.1), a[0] + r() * (a[1] - a[0]), b);
    if (r() < bristle) stroke(g, x + Math.sin(ang) * ww * 0.3, y - Math.cos(ang) * ww * 0.3, ang, ll * 0.8, Math.max(1, ww * 0.18), pal(t + 0.16), 0.5, b);
  }
}

// 細かな飛沫・火の粉・花びらの粒
function spray(g, r, { cx, cy, rx, ry, n, pal, t = [0.7, 1], s = [1, 4], a = [0.4, 0.95] }) {
  for (let k = 0; k < n; k++) {
    const ang = r() * PI * 2, d = Math.pow(r(), 0.7);
    const x = cx + Math.cos(ang) * rx * d, y = cy + Math.sin(ang) * ry * d;
    g.globalAlpha = a[0] + r() * (a[1] - a[0]);
    g.fillStyle = pal(t[0] + r() * (t[1] - t[0]));
    g.beginPath(); g.arc(x, y, s[0] + r() * (s[1] - s[0]), 0, PI * 2); g.fill();
  }
}

function backdrop(g, r, w, h, pal, { gx, gy, gr, n, lo = 0.04, hi = 0.62, horizon = 0.2 }) {
  g.globalAlpha = 1;
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, pal(lo)); grd.addColorStop(1, pal(lo + horizon * 0.5));
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  const glow = g.createRadialGradient(gx, gy, gr * 0.2, gx, gy, gr * 4.5);
  glow.addColorStop(0, pal(hi)); glow.addColorStop(0.35, pal(hi * 0.5)); glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow; g.fillRect(0, 0, w, h);
  field(g, r, {
    box: [-40, -20, w + 40, h + 20], n,
    angle: (x, y) => Math.atan2(y - gy, x - gx) * 0.08,
    light: (x, y) => lo + (hi - lo) * Math.pow(clamp01(1 - Math.hypot(x - gx, (y - gy) * 1.5) / (gr * 5)), 1.8) + (y / h) * horizon * 0.4,
    pal, w: [8, 26], len: [50, 150], a: [0.18, 0.45], bend: 0.05, jitter: 0.25, bristle: 0.2,
  });
}

// 月・日輪：中心が白く、縁に金茶の筆の輪
function disc(g, r, x, y, rad, pal, rays = 0) {
  if (rays) {
    for (let k = 0; k < rays; k++) {
      const a = (k / rays) * PI * 2 + r() * 0.05, l = rad * (1.5 + r() * 2.5);
      stroke(g, x + Math.cos(a) * (rad + l / 2), y + Math.sin(a) * (rad + l / 2), a, l, 3 + r() * 6, pal(0.62 + r() * 0.2), 0.22 + r() * 0.2);
    }
  }
  g.globalAlpha = 1;
  const grd = g.createRadialGradient(x, y, rad * 0.1, x, y, rad);
  grd.addColorStop(0, pal(1)); grd.addColorStop(0.7, pal(0.86)); grd.addColorStop(1, pal(0.68));
  g.fillStyle = grd; g.beginPath(); g.arc(x, y, rad, 0, PI * 2); g.fill();
  field(g, r, {
    box: [x - rad, y - rad, x + rad, y + rad], n: 140,
    angle: (px, py) => Math.atan2(py - y, px - x) + PI / 2,
    light: (px, py) => (Math.hypot(px - x, py - y) < rad * 0.97 ? 0.8 + 0.2 * (1 - Math.hypot(px - x, py - y) / rad) : -1),
    pal, w: [3, 9], len: [10, 34], a: [0.25, 0.6], bend: 0.2,
  });
}

// 大波：(cx, cy) を芯に巻く。dir=1 で右へ、-1 で左へ崩れる
function bigWave(g, r, { cx, cy, R, dir = 1, n = 2600, light = -PI / 3, pal = SEA }) {
  const P = (x, y) => [cx + dir * x * R, cy + y * R];
  const path = new Path2D();
  path.moveTo(...P(-2.6, 1.6));
  path.bezierCurveTo(...P(-1.7, 0.7), ...P(-0.95, -1.02), ...P(-0.1, -1.02));
  path.bezierCurveTo(...P(0.5, -1.05), ...P(1.02, -0.78), ...P(1.0, -0.32));
  path.bezierCurveTo(...P(0.98, -0.02), ...P(0.68, 0.06), ...P(0.46, -0.06));
  path.bezierCurveTo(...P(0.24, -0.18), ...P(0.26, 0.38), ...P(0.56, 0.58));
  path.bezierCurveTo(...P(0.95, 0.86), ...P(1.5, 1.2), ...P(2.2, 1.6));
  path.closePath();
  g.globalAlpha = 1; g.fillStyle = pal(0.1); g.fill(path);
  const ld = dir > 0 ? light : PI - light;
  field(g, r, {
    box: [Math.min(...P(-2.6, 0), ...P(2.2, 0)), cy - R * 1.1, Math.max(P(-2.6, 0)[0], P(2.2, 0)[0]), cy + R * 1.65], path, n,
    angle: (x, y) => Math.atan2(y - cy, x - cx) + (dir * PI) / 2,
    light: (x, y) => {
      const rn = Math.hypot(x - cx, y - cy) / R, th = Math.atan2(y - cy, x - cx);
      const facing = 0.55 + 0.45 * Math.cos(th - ld);
      const ring = rn < 0.45 ? 0.04 + rn * 0.15 : clamp01((rn - 0.4) / 0.6) * (1.25 - Math.max(0, rn - 1.05));
      return 0.08 + 0.72 * ring * facing;
    },
    pal, w: [5, 18], len: [24, 80], bend: (x, y) => 0.12 + 0.1 * r(), a: [0.4, 0.9],
  });
  // 波の筋（大きなうねりを強調する長い線）
  for (let k = 0; k < 26; k++) {
    const rr = R * (0.55 + r() * 0.5), a0 = -PI * (0.95 - r() * 0.3), a1 = a0 + PI * (0.4 + r() * 0.35);
    g.globalAlpha = 0.25 + r() * 0.35; g.strokeStyle = pal(0.55 + r() * 0.35); g.lineWidth = 1.5 + r() * 3;
    g.beginPath();
    for (let i = 0; i <= 16; i++) {
      const a = a0 + ((a1 - a0) * i) / 16, x = cx + dir * Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke();
  }
  // 波頭の泡と、崩れる先端の爪
  for (let k = 0; k < 420; k++) {
    const a = -PI * (0.92 - r() * 0.85), rr = R * (0.93 + r() * 0.1);
    const x = cx + dir * Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
    stroke(g, x, y, (dir > 0 ? a : PI - a) + (dir * PI) / 2, 14 + r() * 36, 2 + r() * 6, pal(0.82 + r() * 0.18), 0.55 + r() * 0.4, dir * 0.15);
  }
  const [tx, ty] = P(0.98, -0.3);
  for (let k = 0; k < 9; k++) {
    let x = tx - dir * k * R * 0.05 + (r() - 0.5) * 10, y = ty - R * 0.05 + k * 6, ang = dir > 0 ? 0.3 : PI - 0.3, w = 12;
    for (let i = 0; i < 7; i++) {
      const l = 22 + r() * 10;
      stroke(g, x, y, ang, l, w, pal(0.9 - i * 0.04), 0.85, dir * 0.2);
      x += Math.cos(ang) * l * 0.8; y += Math.sin(ang) * l * 0.8;
      ang += dir * (0.32 + r() * 0.1); w *= 0.75;
    }
  }
  spray(g, r, { cx: P(0.7, -0.85)[0], cy: P(0.7, -0.85)[1], rx: R * 0.75, ry: R * 0.42, n: 700, pal, t: [0.75, 1], s: [0.8, 4.2] });
  spray(g, r, { cx: P(1.25, -0.2)[0], cy: P(1.25, -0.2)[1], rx: R * 0.35, ry: R * 0.4, n: 260, pal, t: [0.8, 1], s: [0.8, 3] });
  return path;
}

// 富士：稜線に沿う筆と、月の側の縁の光、雪の筋
function fuji(g, r, { x0, x1, px, py, base, top = 40, lit = 1, pal = NIGHT }) {
  const path = new Path2D();
  path.moveTo(x0, base);
  path.quadraticCurveTo(px - (px - x0) * 0.42, py + (base - py) * 0.3, px - top, py);
  path.lineTo(px + top, py);
  path.quadraticCurveTo(px + (x1 - px) * 0.42, py + (base - py) * 0.3, x1, base);
  path.closePath();
  g.globalAlpha = 1; g.fillStyle = pal(0.12); g.fill(path);
  field(g, r, {
    box: [x0, py, x1, base], path, n: 1500,
    angle: (x) => (x < px ? Math.atan2(base - py, x0 - px) : Math.atan2(base - py, x1 - px)),
    light: (x, y) => {
      const side = (x - px) * lit > 0 ? 1 : 0.4;
      return 0.1 + 0.5 * side * Math.pow(clamp01(1 - (y - py) / (base - py)), 1.2) + 0.06 * r();
    },
    pal, w: [4, 13], len: [20, 60], a: [0.45, 0.9],
  });
  // 冠雪：ぎざぎざの裾を持つ雪の面と、斜面に沿う筆
  const depth = (base - py) * 0.3, slope = (xe) => (xe - px) / (base - py);
  const snow = new Path2D();
  snow.moveTo(px - top, py); snow.lineTo(px + top, py);
  const n = 9;
  for (let i = 0; i <= n; i++) {
    const u = 1 - (2 * i) / n, yy = py + depth * (0.55 + 0.45 * (i % 2 ? 0.45 + r() * 0.3 : 1));
    const xe = px + u * top + (yy - py) * slope(u < 0 ? x0 : x1) * Math.abs(u);
    snow.lineTo(xe, yy);
  }
  snow.closePath();
  g.globalAlpha = 1; g.fillStyle = pal(0.72); g.fill(snow);
  field(g, r, {
    box: [px - top - depth, py, px + top + depth, py + depth], path: snow, n: 260,
    angle: (x) => (x < px ? Math.atan2(base - py, x0 - px) : Math.atan2(base - py, x1 - px)),
    light: (x) => ((x - px) * lit > 0 ? 0.95 : 0.62) + 0.05 * r(),
    pal, w: [3, 8], len: [12, 34], a: [0.5, 0.9],
  });
  // 月の側の稜線の光
  const ex = lit > 0 ? x1 : x0;
  for (let k = 0; k < 40; k++) {
    const u = r(), x = px + lit * top + (ex - px - lit * top) * u, y = py + (base - py) * u * (0.4 + 0.6 * u);
    stroke(g, x, y, Math.atan2(base - py, ex - px), 20 + r() * 30, 2 + r() * 3, pal(0.75 + r() * 0.2), 0.5 * (1 - u) + 0.2);
  }
  return path;
}

// 中心線に沿って太さの変わる帯の輪郭（枝・炎の舌）
function ribbon(pts, widths) {
  const path = new Path2D(), L = [], Rt = [];
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[Math.max(0, i - 1)], [x1, y1] = pts[Math.min(pts.length - 1, i + 1)];
    const a = Math.atan2(y1 - y0, x1 - x0), w = widths[i] / 2;
    L.push([pts[i][0] - Math.sin(a) * w, pts[i][1] + Math.cos(a) * w]);
    Rt.push([pts[i][0] + Math.sin(a) * w, pts[i][1] - Math.cos(a) * w]);
  }
  path.moveTo(...L[0]);
  for (const p of L.slice(1)) path.lineTo(...p);
  for (const p of Rt.reverse()) path.lineTo(...p);
  path.closePath();
  return path;
}

// 筆で描く枝：濃い茶の量感、樹皮の筆致、月の側の明るい縁
function limb(g, r, x, y, ang, len, w, depth, tips, lightAng) {
  const steps = Math.max(4, Math.round(len / 12));
  const bendA = (r() - 0.5) * 0.9;
  const pts = [[x, y]], ws = [w];
  let px = x, py = y, a = ang;
  for (let i = 1; i <= steps; i++) {
    a += bendA / steps + (r() - 0.5) * 0.1;
    px += (Math.cos(a) * len) / steps; py += (Math.sin(a) * len) / steps;
    pts.push([px, py]); ws.push(w * (1 - (i / steps) * 0.4));
  }
  const path = ribbon(pts, ws);
  g.globalAlpha = 1; g.fillStyle = BARK(0.3); g.fill(path);
  g.globalAlpha = 0.9; g.strokeStyle = BARK(0.02); g.lineWidth = Math.max(2, w * 0.06); g.stroke(path);
  const lit = Math.cos(ang + PI / 2 - lightAng) > 0 ? 1 : -1;
  field(g, r, {
    box: [Math.min(...pts.map((p) => p[0])) - w, Math.min(...pts.map((p) => p[1])) - w, Math.max(...pts.map((p) => p[0])) + w, Math.max(...pts.map((p) => p[1])) + w],
    path, n: Math.round((len * w) / 40), angle: () => a + (r() - 0.5) * 0.3,
    light: () => 0.2 + r() * 0.35, pal: BARK, w: [2, Math.max(3, w * 0.25)], len: [10, 40], a: [0.5, 0.9], bristle: 0.5,
  });
  g.globalAlpha = 0.85; g.strokeStyle = BARK(0.8); g.lineWidth = Math.max(2, w * 0.16);
  g.beginPath();
  pts.forEach(([qx, qy], i) => {
    const [x0, y0] = pts[Math.max(0, i - 1)], [x1, y1] = pts[Math.min(pts.length - 1, i + 1)];
    const aa = Math.atan2(y1 - y0, x1 - x0), o = (ws[i] / 2) * 0.72 * lit;
    const sx = qx - Math.sin(aa) * o, sy = qy + Math.cos(aa) * o;
    if (i) g.lineTo(sx, sy); else g.moveTo(sx, sy);
  });
  g.stroke();
  if (depth <= 0 || len < 30) { tips.push([px, py]); return; }
  const kids = 2 + (r() < 0.35 ? 1 : 0);
  for (let k = 0; k < kids; k++) limb(g, r, px, py, a + (k - (kids - 1) / 2) * (0.5 + r() * 0.4), len * (0.6 + r() * 0.15), w * 0.62, depth - 1, tips, lightAng);
  if (r() < 0.5) tips.push([px, py]);
}

// 金茶の縁を持つたなびく雲
function cloud(g, r, x0, x1, y, h, pal) {
  for (let k = 0; k < 5; k++) {
    const yy = y + k * h * 0.22, xa = x0 + r() * (x1 - x0) * 0.2, xb = x1 - r() * (x1 - x0) * 0.2;
    const pts = [], ws = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      pts.push([xa + (xb - xa) * t, yy + Math.sin(t * PI * 2 + k) * h * 0.12]);
      ws.push(h * 0.3 * Math.sin(t * PI) ** 0.6 + 2);
    }
    const path = ribbon(pts, ws);
    g.globalAlpha = 0.9; g.fillStyle = pal(0.14 + k * 0.02); g.fill(path);
    field(g, r, { box: [xa, yy - h * 0.3, xb, yy + h * 0.3], path, n: 160, angle: () => 0, light: (px, py) => 0.2 + 0.5 * clamp01((yy - py) / (h * 0.15) + 0.5), pal, w: [3, 8], len: [30, 80], a: [0.4, 0.8] });
    g.globalAlpha = 0.8; g.strokeStyle = pal(0.78); g.lineWidth = 2.5;
    g.beginPath(); pts.forEach(([px, py], i) => (i ? g.lineTo(px, py - ws[i] / 2) : g.moveTo(px, py - ws[i] / 2))); g.stroke();
  }
}

function blossoms(g, r, tips, { size = 1, lx, ly }) {
  for (const [x, y] of tips) {
    const R = (34 + r() * 40) * size;
    const glow = g.createRadialGradient(x, y, 2, x, y, R * 1.2);
    glow.addColorStop(0, 'rgba(255,170,200,0.35)'); glow.addColorStop(1, 'rgba(120,30,70,0)');
    g.globalAlpha = 1; g.fillStyle = glow; g.fillRect(x - R * 1.2, y - R * 1.2, R * 2.4, R * 2.4);
    for (let k = 0; k < 80 * size; k++) {
      const a = r() * PI * 2, d = Math.pow(r(), 0.6) * R;
      const bx = x + Math.cos(a) * d, by = y + Math.sin(a) * d * 0.8;
      const lit = clamp01(0.5 + 0.5 * Math.cos(Math.atan2(ly - by, lx - bx) - a) * (d / R));
      g.globalAlpha = 0.6 + r() * 0.4;
      g.fillStyle = r() < 0.1 ? GOLD(0.75 + r() * 0.2) : SAKURA(0.36 + lit * 0.58 + r() * 0.06);
      g.beginPath(); g.ellipse(bx, by, (3.5 + r() * 7) * size, (3 + r() * 5) * size, r() * PI, 0, PI * 2); g.fill();
    }
  }
}

// 花吹雪：何本かの流れに沿って舞う花びら
function petals(g, r, { n, x0, x1, y0, y1, streams = 4, dir = 1 }) {
  const S = Array.from({ length: streams }, () => ({ y: y0 + r() * (y1 - y0), A: 30 + r() * 70, f: 0.002 + r() * 0.003, ph: r() * 6, sp: 18 + r() * 40 }));
  for (let k = 0; k < n; k++) {
    const s = S[k % streams], x = x0 + r() * (x1 - x0);
    const y = s.y + Math.sin(x * s.f + s.ph) * s.A + (r() + r() + r() - 1.5) * s.sp;
    const a = Math.atan(Math.cos(x * s.f + s.ph) * s.A * s.f) + (dir < 0 ? PI : 0);
    stroke(g, x - Math.cos(a) * 16, y - Math.sin(a) * 16, a, 30, 1.5, SAKURA(0.55), 0.2);
    g.save(); g.translate(x, y); g.rotate(r() * PI);
    g.globalAlpha = 0.65 + r() * 0.35; g.fillStyle = SAKURA(0.62 + r() * 0.36);
    g.beginPath(); g.ellipse(0, 0, 3 + r() * 4.5, 2 + r() * 2.4, 0, 0, PI * 2); g.fill();
    g.restore();
  }
}

// 炎の舌：外が紅、内へ橙・黄金・白金と重ね、筆の筋でゆらぎを付ける
function flame(g, r, x, y, ang, len, w, sway = 1) {
  const ph = r() * PI * 2, f = 1.2 + r() * 1.2;
  const layers = [[1, 0.3], [0.78, 0.55], [0.55, 0.78], [0.3, 0.96]];
  for (const [k, t] of layers) {
    const pts = [], ws = [];
    const L = len * (0.55 + 0.45 * k);
    for (let i = 0; i <= 18; i++) {
      const u = i / 18;
      const off = Math.sin(u * PI * f + ph) * len * 0.12 * sway * u;
      pts.push([x + Math.cos(ang) * L * u - Math.sin(ang) * off, y + Math.sin(ang) * L * u + Math.cos(ang) * off]);
      ws.push(w * k * Math.pow(1 - u, 0.9) * (0.7 + 0.3 * Math.sin(u * PI + 0.4)));
    }
    const path = ribbon(pts, ws);
    g.globalAlpha = 0.85; g.fillStyle = FIRE(t); g.fill(path);
    if (k === 1) {
      for (let i = 2; i < 16; i += 2) {
        const [px, py] = pts[i], [qx, qy] = pts[i + 1];
        stroke(g, px, py, Math.atan2(qy - py, qx - px), (len / 18) * 2.2, Math.max(1.5, ws[i] * 0.2), FIRE(0.6 + r() * 0.3), 0.5, (r() - 0.5) * 0.3);
      }
    }
  }
}

function fireWheel(g, r, { cx, cy, R, dir = 1, n = 2400 }) {
  const glow = g.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 1.6);
  glow.addColorStop(0, FIRE(0.8)); glow.addColorStop(0.45, FIRE(0.45)); glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = 0.85; g.fillStyle = glow; g.fillRect(cx - R * 1.7, cy - R * 1.7, R * 3.4, R * 3.4);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * PI * 2 + r() * 0.2;
    flame(g, r, cx + Math.cos(a) * R * 0.75, cy + Math.sin(a) * R * 0.75, a + dir * 1.25, R * (0.7 + r() * 0.5), 34 + r() * 16, dir * 0.8);
  }
  field(g, r, {
    box: [cx - R * 1.2, cy - R * 1.2, cx + R * 1.2, cy + R * 1.2], n,
    angle: (x, y) => Math.atan2(y - cy, x - cx) + (dir * PI) / 2 + dir * 0.35,
    light: (x, y) => { const rn = Math.hypot(x - cx, y - cy) / R; return rn > 0.95 ? -1 : 0.98 - Math.abs(rn - 0.45) * 1.2; },
    pal: FIRE, w: [3, 12], len: [20, 60], a: [0.4, 0.9], bend: 0.2 * dir,
  });
}

function jewel(g, r, x, y, s) {
  const path = new Path2D();
  path.moveTo(x, y - s * 1.35);
  path.bezierCurveTo(x + s * 0.35, y - s * 0.8, x + s, y - s * 0.4, x + s, y + s * 0.15);
  path.bezierCurveTo(x + s, y + s * 0.7, x + s * 0.5, y + s, x, y + s);
  path.bezierCurveTo(x - s * 0.5, y + s, x - s, y + s * 0.7, x - s, y + s * 0.15);
  path.bezierCurveTo(x - s, y - s * 0.4, x - s * 0.35, y - s * 0.8, x, y - s * 1.35);
  g.globalAlpha = 1; g.fillStyle = GOLD(0.55); g.fill(path);
  field(g, r, {
    box: [x - s, y - s * 1.4, x + s, y + s], path, n: 420,
    angle: (px, py) => Math.atan2(py - y, px - x) + PI / 2,
    light: (px, py) => 0.98 - Math.hypot(px - x + s * 0.3, py - y + s * 0.35) / (s * 2.2),
    pal: GOLD, w: [3, 9], len: [10, 30], a: [0.4, 0.85], bend: 0.25,
  });
}

function brushName(g, text, x, y, size, vertical) {
  g.save();
  g.globalAlpha = 1;
  g.font = `${size}px ${FONT_BRUSH}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const chars = vertical ? [...text] : [text];
  const span = vertical ? size * chars.length : size;
  const grd = g.createLinearGradient(0, y - span / 2, 0, y + span / 2);
  for (let k = 0; k <= chars.length * 2; k++) grd.addColorStop(k / (chars.length * 2), k % 2 ? '#8a5410' : '#fff0b8');
  chars.forEach((ch, i) => {
    const yy = vertical ? y + (i - (chars.length - 1) / 2) * size * 1.02 : y;
    g.shadowColor = 'rgba(0,0,0,0.9)'; g.shadowBlur = size * 0.18;
    g.lineJoin = 'round'; g.lineWidth = size * 0.16; g.strokeStyle = '#120602';
    g.strokeText(ch, x, yy);
    g.shadowBlur = 0;
    g.fillStyle = grd; g.fillText(ch, x, yy);
  });
  g.restore();
}

const PEONY = lut(['#070106', '#1c0410', '#3e0a1e', '#701432', '#ac2c4e', '#e0607a', '#ffb0bc', '#fff2f2']);
const LEAF = lut(['#020402', '#061008', '#0c2010', '#1a3a18', '#3a5a22', '#7a7a30', '#c8b05a', '#f6e8b8']);
const SURF = lut(['#01030a', '#041028', '#0a1e48', '#123676', '#2658a4', '#5a92cc', '#bfe2f4', '#ffffff']);

// 牡丹：外の花弁ほど暗く、芯へ向かって明るい椀形の花弁を重ねる
function peony(g, r, x, y, R, lx, ly) {
  const glow = g.createRadialGradient(x, y, R * 0.2, x, y, R * 1.5);
  glow.addColorStop(0, 'rgba(255,140,160,0.35)'); glow.addColorStop(1, 'rgba(60,0,20,0)');
  g.globalAlpha = 1; g.fillStyle = glow; g.fillRect(x - R * 1.5, y - R * 1.5, R * 3, R * 3);
  const la = Math.atan2(ly - y, lx - x);
  for (let ring = 0; ring < 5; ring++) {
    const rr = R * (1 - ring * 0.18), n = 9 - ring;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * PI * 2 + ring * 0.5 + r() * 0.2;
      const px = x + Math.cos(a) * rr * 0.45, py = y + Math.sin(a) * rr * 0.36;
      const lit = clamp01(0.5 + 0.5 * Math.cos(a - la));
      g.save(); g.translate(px, py); g.rotate(a + PI / 2);
      const pw = rr * 0.62, ph = rr * 0.72;
      const grd = g.createLinearGradient(0, -ph / 2, 0, ph / 2);
      grd.addColorStop(0, PEONY(0.42 + ring * 0.1 + lit * 0.3)); grd.addColorStop(1, PEONY(0.12 + ring * 0.08));
      g.globalAlpha = 0.95; g.fillStyle = grd;
      g.beginPath(); g.moveTo(-pw / 2, ph / 2);
      g.bezierCurveTo(-pw * 0.7, -ph * 0.1, -pw * 0.3, -ph * 0.55, 0, -ph * 0.42);
      g.bezierCurveTo(pw * 0.3, -ph * 0.6, pw * 0.7, -ph * 0.1, pw / 2, ph / 2);
      g.closePath(); g.fill();
      g.globalAlpha = 0.75; g.strokeStyle = PEONY(0.7 + lit * 0.3); g.lineWidth = 2;
      g.beginPath(); g.moveTo(-pw * 0.45, -ph * 0.05);
      g.bezierCurveTo(-pw * 0.3, -ph * 0.45, pw * 0.3, -ph * 0.5, pw * 0.45, -ph * 0.05); g.stroke();
      g.restore();
    }
  }
  spray(g, r, { cx: x, cy: y - R * 0.05, rx: R * 0.22, ry: R * 0.18, n: 90, pal: GOLD, t: [0.75, 1], s: [1.5, 4] });
}
// 葉：金の縁を持つ深緑の葉
function leaf(g, r, x, y, ang, len) {
  g.save(); g.translate(x, y); g.rotate(ang);
  const w = len * 0.34;
  g.globalAlpha = 0.95; g.fillStyle = LEAF(0.2 + r() * 0.1);
  g.beginPath(); g.moveTo(0, 0);
  g.bezierCurveTo(len * 0.3, -w, len * 0.75, -w * 0.8, len, 0);
  g.bezierCurveTo(len * 0.75, w * 0.8, len * 0.3, w, 0, 0); g.fill();
  g.globalAlpha = 0.8; g.strokeStyle = LEAF(0.72); g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len * 0.5, -w * 0.15, len, 0); g.stroke();
  for (let i = 1; i < 5; i++) {
    const t = i / 5;
    stroke(g, len * t + len * 0.06, -w * 0.3, -0.6, len * 0.22, 1.5, LEAF(0.6), 0.55);
    stroke(g, len * t + len * 0.06, w * 0.3, 0.6, len * 0.22, 1.5, LEAF(0.5), 0.45);
  }
  g.restore();
}
// 蝶：金茶の翅に黒い脈と白金の斑
function butterfly(g, r, x, y, s, ang) {
  g.save(); g.translate(x, y); g.rotate(ang);
  for (const m of [-1, 1]) {
    for (const [wx, wy, ww, wh, t] of [[0.55, -0.35, 0.75, 0.7, 0.72], [0.42, 0.35, 0.5, 0.48, 0.6]]) {
      const grd = g.createRadialGradient(m * wx * s * 0.5, wy * s * 0.5, s * 0.05, m * wx * s, wy * s, ww * s);
      grd.addColorStop(0, GOLD(t + 0.25)); grd.addColorStop(0.7, GOLD(t)); grd.addColorStop(1, GOLD(0.12));
      g.globalAlpha = 0.96; g.fillStyle = grd;
      g.beginPath(); g.ellipse(m * wx * s, wy * s, ww * s, wh * s, m * (wy < 0 ? -0.5 : 0.4), 0, PI * 2); g.fill();
      g.globalAlpha = 0.6; g.strokeStyle = '#140802'; g.lineWidth = Math.max(1.2, s * 0.03);
      for (let v = 0; v < 4; v++) { g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(m * wx * s * 0.8, wy * s * (0.3 + v * 0.25), m * (wx + ww * 0.8) * s, (wy + (v - 1.5) * wh * 0.4) * s); g.stroke(); }
      for (let v = 0; v < 3; v++) { g.globalAlpha = 0.85; g.fillStyle = GOLD(0.95); g.beginPath(); g.arc(m * (wx + ww * 0.55) * s, (wy + (v - 1) * wh * 0.45) * s, s * 0.06, 0, PI * 2); g.fill(); }
    }
  }
  g.globalAlpha = 1; g.fillStyle = '#1a0c04'; g.beginPath(); g.ellipse(0, 0, s * 0.07, s * 0.42, 0, 0, PI * 2); g.fill();
  g.strokeStyle = GOLD(0.7); g.lineWidth = 2;
  for (const m of [-1, 1]) { g.beginPath(); g.moveTo(0, -s * 0.38); g.quadraticCurveTo(m * s * 0.15, -s * 0.7, m * s * 0.3, -s * 0.78); g.stroke(); }
  g.restore();
}

// 牡丹と蝶：暗い葡萄色の地に大輪の牡丹、金茶の蝶が舞う
function peonyScene(g, r, w, h, flip) {
  const fx = (x) => (flip ? w - x : x);
  backdrop(g, r, w, h, PEONY, { gx: fx(w * 0.33), gy: h * 0.45, gr: h * 0.3, n: Math.round(w * 0.6), hi: 0.45, lo: 0.03, horizon: 0.1 });
  const lx = fx(w * 0.8), ly = h * 0.1;
  for (let k = 0; k < 11; k++) leaf(g, r, fx(w * (0.08 + r() * 0.62)), h * (0.35 + r() * 0.6), (flip ? PI : 0) + (r() - 0.5) * 2.4, h * (0.22 + r() * 0.14));
  peony(g, r, fx(w * 0.33), h * 0.5, h * 0.36, lx, ly);
  peony(g, r, fx(w * 0.12), h * 0.82, h * 0.24, lx, ly);
  peony(g, r, fx(w * 0.58), h * 0.78, h * 0.26, lx, ly);
  for (let k = 0; k < 6; k++) leaf(g, r, fx(w * (0.2 + r() * 0.5)), h * (0.7 + r() * 0.3), (flip ? PI : 0) + (r() - 0.5) * 1.6, h * 0.18);
  butterfly(g, r, fx(w * 0.74), h * 0.3, h * 0.22, (flip ? 0.3 : -0.3));
  butterfly(g, r, fx(w * 0.86), h * 0.62, h * 0.13, (flip ? -0.5 : 0.5));
  spray(g, r, { cx: fx(w * 0.72), cy: h * 0.4, rx: w * 0.22, ry: h * 0.35, n: Math.round(w * 0.3), pal: GOLD, t: [0.7, 1], s: [0.8, 3] });
}

// 白波：紺青の地に砕ける白波が幾重にも寄せる
function surfScene(g, r, w, h, flip, big) {
  const fx = (x) => (flip ? w - x : x), dir = flip ? -1 : 1;
  backdrop(g, r, w, h, SURF, { gx: fx(w * 0.82), gy: h * 0.2, gr: h * 0.16, n: Math.round(w * 0.6), hi: 0.6, lo: 0.05, horizon: 0.35 });
  disc(g, r, fx(w * 0.82), h * 0.2, h * 0.13, GOLD, 30);
  for (let k = 0; k < 7; k++) {
    const y = h * (0.52 + k * 0.08);
    field(g, r, { box: [0, y - h * 0.05, w, y + h * 0.05], n: Math.round(w * 0.12), angle: () => (r() - 0.5) * 0.15, light: () => 0.25 + r() * 0.35, pal: SURF, w: [3, 9], len: [40, 120], a: [0.4, 0.8] });
  }
  bigWave(g, r, { cx: fx(w * 0.36), cy: h * 0.56, R: h * (big ? 0.46 : 0.4), dir, pal: SURF, light: -PI / 4 });
  bigWave(g, r, { cx: fx(w * 0.74), cy: h * 0.86, R: h * 0.22, dir, n: 900, pal: SURF });
  bigWave(g, r, { cx: fx(w * 0.08), cy: h * 0.9, R: h * 0.16, dir, n: 600, pal: SURF });
  spray(g, r, { cx: fx(w * 0.5), cy: h * 0.32, rx: w * 0.3, ry: h * 0.2, n: Math.round(w * 0.4), pal: SURF, t: [0.82, 1], s: [0.8, 3.5] });
}

// 仕上げ：周辺を沈め、ニスのつやと箱のリブの陰を入れる
function finish(g, r, w, h, ribStep) {
  g.globalAlpha = 1;
  const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.62);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = vg; g.fillRect(0, 0, w, h);
  for (let y = ribStep; y < h; y += ribStep) {
    const rib = g.createLinearGradient(0, y - 6, 0, y + 6);
    rib.addColorStop(0, 'rgba(255,240,205,0)'); rib.addColorStop(0.4, 'rgba(255,240,205,0.08)');
    rib.addColorStop(0.55, 'rgba(0,0,0,0.26)'); rib.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = 1; g.fillStyle = rib; g.fillRect(0, y - 6, w, 12);
  }
  g.globalAlpha = 1;
  g.strokeStyle = '#a8782a'; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4);
}

function paintSide(g, kind, name, side) {
  const r = mulberry32(700 + kind * 10 + (side === 'L' ? 1 : 0));
  const R1 = side === 'R';
  const front = R1 ? W - 120 : 120; // 屋号は前寄りに縦書き
  g.lineCap = 'round';
  if (kind === 1) {
    if (R1) {
      backdrop(g, r, W, H, NIGHT, { gx: 1640, gy: 150, gr: 95, n: 1500 });
      cloud(g, r, 1000, 1500, 70, 90, NIGHT);
      cloud(g, r, 1720, 2048, 300, 70, NIGHT);
      disc(g, r, 1640, 150, 92, NIGHT);
      fuji(g, r, { x0: 1160, x1: 2000, px: 1560, py: 236, base: 640, lit: 1 });
      bigWave(g, r, { cx: 700, cy: 330, R: 300, dir: 1, light: -PI / 4 });
      bigWave(g, r, { cx: 1460, cy: 560, R: 120, dir: 1, n: 700, light: -PI / 3 });
    } else {
      backdrop(g, r, W, H, NIGHT, { gx: 620, gy: 300, gr: 210, n: 1500, hi: 0.7 });
      disc(g, r, 620, 300, 200, GOLD, 70);
      cloud(g, r, 250, 1000, 430, 110, NIGHT);
      fuji(g, r, { x0: 1500, x1: 2100, px: 1810, py: 290, base: 640, top: 30, lit: -1 });
      bigWave(g, r, { cx: 1300, cy: 330, R: 290, dir: -1, light: -PI * 0.75 });
      bigWave(g, r, { cx: 560, cy: 560, R: 130, dir: -1, n: 700, light: -PI * 0.7 });
    }
  } else if (kind === 2) {
    if (R1) {
      backdrop(g, r, W, H, SAKURA, { gx: 1640, gy: 170, gr: 110, n: 1500, hi: 0.55, lo: 0.04, horizon: 0.3 });
      cloud(g, r, 1150, 2000, 330, 80, GOLD);
      disc(g, r, 1640, 170, 104, GOLD);
      const tips = [];
      limb(g, r, 330, H + 60, -1.3, 330, 120, 0, tips, -PI / 4);
      const [bx, by] = tips.pop();
      limb(g, r, bx, by, -0.3, 460, 70, 4, tips, -PI / 4);
      limb(g, r, bx, by, -1.5, 260, 54, 3, tips, -PI / 4);
      limb(g, r, bx - 20, by + 150, 0.25, 380, 46, 3, tips, -PI / 4);
      limb(g, r, bx - 40, by + 90, PI + 0.4, 280, 40, 2, tips, -PI / 4);
      blossoms(g, r, tips, { size: 1.2, lx: 1640, ly: 170 });
      petals(g, r, { n: 1100, x0: 200, x1: W, y0: 60, y1: H - 60, streams: 4 });
    } else {
      backdrop(g, r, W, H, SAKURA, { gx: 560, gy: 190, gr: 120, n: 1500, hi: 0.55, lo: 0.04, horizon: 0.3 });
      disc(g, r, 560, 190, 112, GOLD);
      const tips = [];
      limb(g, r, W + 40, 120, PI + 0.25, 420, 80, 3, tips, -PI * 0.75);
      limb(g, r, W + 40, 360, PI - 0.15, 360, 56, 3, tips, -PI * 0.75);
      for (let k = 0; k < 16; k++) {
        const sx = 860 + r() * 1100;
        let x = sx, y = 10 + r() * 60;
        const strand = [];
        for (let i = 0; i < 14; i++) { x += (r() - 0.5) * 10 - 3; y += 24 + r() * 12; strand.push([x, y]); }
        g.globalAlpha = 0.85; g.strokeStyle = BARK(0.35); g.lineWidth = 4;
        g.beginPath(); g.moveTo(sx, 0); for (const [px, py] of strand) g.lineTo(px, py); g.stroke();
        blossoms(g, r, strand.filter((_, i) => i % 2), { size: 0.5, lx: 560, ly: 190 });
      }
      blossoms(g, r, tips, { size: 1.0, lx: 560, ly: 190 });
      field(g, r, {
        box: [0, H - 140, W, H], n: 1100, angle: () => (r() - 0.5) * 0.1,
        light: (x) => 0.12 + 0.6 * Math.pow(clamp01(1 - Math.abs(x - 560) / 650), 2),
        pal: GOLD, w: [3, 10], len: [40, 130], a: [0.4, 0.85],
      });
      petals(g, r, { n: 1000, x0: 0, x1: W, y0: 80, y1: H - 40, streams: 4, dir: -1 });
    }
  } else if (kind === 5) {
    peonyScene(g, r, W, H, !R1);
  } else if (kind === 6) {
    surfScene(g, r, W, H, !R1, true);
  } else {
    backdrop(g, r, W, H, FIRE, { gx: R1 ? 650 : 1200, gy: 300, gr: 150, n: 1300, hi: 0.4, lo: 0.02, horizon: 0.12 });
    if (R1) {
      for (let k = 0; k < 26; k++) flame(g, r, 300 + r() * 1500, H + 30, -PI / 2 + 0.35 + (r() - 0.5) * 0.4, 200 + r() * 260, 70 + r() * 40, 1.4);
      fireWheel(g, r, { cx: 650, cy: 290, R: 230, dir: 1 });
      for (let k = 0; k < 9; k++) flame(g, r, 760 + r() * 120, 130 + r() * 330, -0.35 + (r() - 0.5) * 0.5, 520 + r() * 420, 90 + r() * 40, 1.6);
      spray(g, r, { cx: 1300, cy: 220, rx: 700, ry: 230, n: 1000, pal: FIRE, t: [0.7, 1], s: [0.8, 3.8] });
    } else {
      for (let k = 0; k < 34; k++) flame(g, r, r() * W, H + 30, -PI / 2 - 0.25 + (r() - 0.5) * 0.4, 220 + r() * 300, 80 + r() * 40, 1.4);
      fireWheel(g, r, { cx: 1200, cy: 290, R: 190, dir: -1, n: 1500 });
      jewel(g, r, 1200, 300, 95);
      spray(g, r, { cx: 1000, cy: 200, rx: 900, ry: 200, n: 1000, pal: FIRE, t: [0.7, 1], s: [0.8, 3.8] });
    }
  }
  brushName(g, name, front, H / 2, Math.min(150, 520 / Math.max(2, [...name].length)), true);
  finish(g, r, W, H, 50);
}

function paintRear(g, kind, name) {
  const r = mulberry32(780 + kind);
  const S = RS, half = S / 2;
  g.lineCap = 'round';
  if (kind === 1) {
    backdrop(g, r, S, S, NIGHT, { gx: half, gy: 250, gr: 70, n: 500, hi: 0.7 });
    disc(g, r, half, 250, 70, GOLD, 40);
    fuji(g, r, { x0: 70, x1: 442, px: half, py: 290, base: 540, top: 26 });
    bigWave(g, r, { cx: 110, cy: 390, R: 120, dir: 1, n: 900 });
    bigWave(g, r, { cx: 402, cy: 390, R: 120, dir: -1, n: 900 });
    brushName(g, name, half, 92, 84, false);
  } else if (kind === 2) {
    backdrop(g, r, S, S, SAKURA, { gx: half, gy: 240, gr: 80, n: 500, hi: 0.55, lo: 0.04, horizon: 0.3 });
    disc(g, r, half, 240, 82, GOLD);
    const tips = [];
    limb(g, r, -10, 40, 0.45, 170, 34, 3, tips, -PI / 2);
    limb(g, r, S + 10, 40, PI - 0.45, 170, 34, 3, tips, -PI / 2);
    blossoms(g, r, tips, { size: 0.75, lx: half, ly: 240 });
    petals(g, r, { n: 300, x0: 0, x1: S, y0: 60, y1: S - 60, streams: 3 });
    brushName(g, name, half, 420, 84, false);
  } else if (kind === 5) {
    peonyScene(g, r, S, S, false);
    brushName(g, name, half, 80, 80, false);
  } else if (kind === 6) {
    surfScene(g, r, S, S, false, false);
    brushName(g, name, half, 84, 80, false);
  } else {
    backdrop(g, r, S, S, FIRE, { gx: half, gy: 300, gr: 80, n: 500, hi: 0.4, lo: 0.02 });
    for (let k = 0; k < 14; k++) flame(g, r, r() * S, S + 20, -PI / 2 + (r() - 0.5) * 0.4, 170 + r() * 160, 50 + r() * 30, 1.3);
    fireWheel(g, r, { cx: half, cy: 300, R: 110, dir: 1, n: 900 });
    jewel(g, r, half, 305, 52);
    spray(g, r, { cx: half, cy: 240, rx: 240, ry: 200, n: 320, pal: FIRE, s: [0.8, 3] });
    brushName(g, name, half, 96, 84, false);
  }
  finish(g, r, S, S, 40);
  // 観音扉の合わせ目の陰
  g.globalAlpha = 0.5; g.fillStyle = '#000'; g.fillRect(half - 3, 0, 6, S);
  g.globalAlpha = 1;
}

// 同じ絵を何度も描き直さないよう、最近の数枚だけ覚えておく（ガレージの試着で車体を作り直すため）
const cache = new Map();
function cached(key, w, h, paint) {
  let c = cache.get(key);
  if (c) { cache.delete(key); cache.set(key, c); }
  else {
    let g;
    [c, g] = makeCanvas(w, h);
    paint(g);
    cache.set(key, c);
    while (cache.size > 8) cache.delete(cache.keys().next().value);
  }
  return toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

export function makeBoxArt(kind, name, side = 'R') {
  return cached(`s${kind}${side}${name}`, W, H, (g) => paintSide(g, kind, name, side));
}

export function makeRearArt(kind, name) {
  return cached(`r${kind}${name}`, RS, RS, (g) => paintRear(g, kind, name));
}
