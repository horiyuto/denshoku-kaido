import * as THREE from 'three';
import { mulberry32, rand, fbm2 } from './rng.js';

export const FONT_BRUSH = '"HGS行書体","HG行書体","HGP行書体","HG正楷書体-PRO","游明朝","Yu Mincho","MS Mincho",serif';
export const FONT_GOTHIC = '"Yu Gothic UI","游ゴシック","Meiryo","MS Gothic",sans-serif';
export const FONT_MINCHO = '"游明朝","Yu Mincho","MS Mincho",serif';

let maxAniso = 8;
export function setMaxAniso(a) { maxAniso = a; }

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

export function toTex(c, { srgb = true, wrapS = THREE.RepeatWrapping, wrapT = THREE.RepeatWrapping, aniso = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = wrapS; t.wrapT = wrapT;
  if (aniso) t.anisotropy = maxAniso;
  t.needsUpdate = true;
  return t;
}

// 路面: 横 16m (d=-8..8) × 縦 10m
export function makeRoadTextures() {
  const W = 1024, H = 640, PX = 64;
  const [c, g] = makeCanvas(W, H);
  const [rc, rg] = makeCanvas(W, H);
  const img = g.createImageData(W, H);
  const rimg = rg.createImageData(W, H);
  const r = mulberry32(42);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = x / PX - 8;
      let base = 52 + fbm2(x / 90, y / 90, 3, 3) * 10 + (r() - 0.5) * 22;
      // わだち（タイヤの通り道はやや黒く滑らか）
      const laneC = [-5.25, -1.75, 1.75, 5.25];
      let rut = 0;
      for (const lc of laneC) {
        for (const off of [-0.9, 0.9]) {
          const dd = Math.abs(d - (lc + off));
          if (dd < 0.35) rut = Math.max(rut, 1 - dd / 0.35);
        }
      }
      base -= rut * 9;
      if (Math.abs(d) > 7.15) base += 6;
      if (r() < 0.004) base += 40;
      const i = (y * W + x) * 4;
      img.data[i] = base; img.data[i + 1] = base; img.data[i + 2] = base + 2; img.data[i + 3] = 255;
      const rough = 235 - rut * 40 + (r() - 0.5) * 20;
      rimg.data[i] = rough; rimg.data[i + 1] = rough; rimg.data[i + 2] = rough; rimg.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  rg.putImageData(rimg, 0, 0);
  // ひび割れ・補修跡
  g.strokeStyle = 'rgba(20,20,22,0.55)';
  g.lineWidth = 1.2;
  for (let k = 0; k < 14; k++) {
    let x = r() * W, y = r() * H;
    g.beginPath(); g.moveTo(x, y);
    for (let j = 0; j < 8; j++) { x += (r() - 0.5) * 30; y += (r() - 0.3) * 24; g.lineTo(x, y); }
    g.stroke();
  }
  g.fillStyle = 'rgba(25,25,28,0.35)';
  for (let k = 0; k < 3; k++) g.fillRect(r() * W, r() * H, 60 + r() * 120, 30 + r() * 80);

  const paint = (x0, x1, y0, y1, col) => {
    for (const [cv, color] of [[g, col], [rg, 'rgb(120,120,120)']]) {
      cv.fillStyle = color;
      cv.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
    // かすれ
    g.fillStyle = 'rgba(60,60,60,0.35)';
    for (let k = 0; k < (x1 - x0) * (y1 - y0) / 40; k++) {
      g.fillRect(x0 + r() * (x1 - x0), y0 + r() * (y1 - y0), 1 + r() * 2, 1 + r() * 2);
    }
  };
  const X = (d) => (d + 8) * PX;
  const white = 'rgb(222,222,214)', yellow = 'rgb(214,150,32)';
  paint(X(-7.15), X(-7.0), 0, H, white);
  paint(X(7.0), X(7.15), 0, H, white);
  paint(X(-0.27), X(-0.12), 0, H, yellow);
  paint(X(0.12), X(0.27), 0, H, yellow);
  paint(X(-3.575), X(-3.425), 0, H / 2, white);
  paint(X(3.425), X(3.575), 0, H / 2, white);

  const map = toTex(c, { wrapS: THREE.ClampToEdgeWrapping });
  const rough = toTex(rc, { srgb: false, wrapS: THREE.ClampToEdgeWrapping });
  return { map, rough };
}

export function makeNoiseTexture(seed = 7, size = 256, lo = 0.5, hi = 1.0) {
  const [c, g] = makeCanvas(size, size);
  const img = g.createImageData(size, size);
  const r = mulberry32(seed);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    // タイル化のため周期的なノイズ
    const n = (fbm2(x / 24, y / 24, seed, 3) + 1) / 2;
    const v = Math.floor(255 * (lo + (hi - lo) * (n * 0.7 + r() * 0.3)));
    const i = (y * size + x) * 4;
    img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // 継ぎ目を目立たなくするため鏡像で合成
  const [c2, g2] = makeCanvas(size * 2, size * 2);
  g2.drawImage(c, 0, 0);
  g2.save(); g2.translate(size * 2, 0); g2.scale(-1, 1); g2.drawImage(c, 0, 0); g2.restore();
  g2.save(); g2.translate(0, size * 2); g2.scale(1, -1); g2.drawImage(c, 0, 0); g2.drawImage(c, size, 0); g2.restore();
  g2.save(); g2.translate(size * 2, size * 2); g2.scale(-1, -1); g2.drawImage(c, 0, 0); g2.restore();
  return toTex(c2);
}

export function makeGlowTexture(size = 128, falloff = 2.2) {
  const [c, g] = makeCanvas(size, size);
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x + 0.5) / size * 2 - 1, dy = (y + 0.5) / size * 2 - 1;
    const r = Math.sqrt(dx * dx + dy * dy);
    const a = Math.max(0, 1 - r);
    const v = Math.pow(a, falloff);
    const i = (y * size + x) * 4;
    img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255; img.data[i + 3] = Math.floor(v * 255);
  }
  g.putImageData(img, 0, 0);
  const t = toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, aniso: false });
  return t;
}

// ビルの窓（夜景）
export function makeWindowTextures(seed = 5) {
  const W = 512, H = 1024;
  const [c, g] = makeCanvas(W, H);
  const [ec, eg] = makeCanvas(W, H);
  const r = mulberry32(seed);
  g.fillStyle = '#3b3b3e'; g.fillRect(0, 0, W, H);
  eg.fillStyle = '#000'; eg.fillRect(0, 0, W, H);
  for (let k = 0; k < 3000; k++) {
    const v = 50 + r() * 20;
    g.fillStyle = `rgb(${v},${v},${v + 2})`;
    g.fillRect(r() * W, r() * H, 2, 2);
  }
  const cols = 8, rows = 16, cw = W / cols, rh = H / rows;
  for (let j = 0; j < rows; j++) {
    const floorLit = r() < 0.5;
    for (let i = 0; i < cols; i++) {
      const x = i * cw + cw * 0.15, y = j * rh + rh * 0.25, w = cw * 0.7, h = rh * 0.5;
      const lit = r() < (floorLit ? 0.55 : 0.18);
      g.fillStyle = lit ? '#d8c8a0' : '#15181c';
      g.fillRect(x, y, w, h);
      if (lit) {
        const warm = r() < 0.65;
        const b = 0.55 + r() * 0.45;
        eg.fillStyle = warm ? `rgba(255,${Math.floor(200 * b)},${Math.floor(130 * b)},${b})` : `rgba(${Math.floor(200 * b)},${Math.floor(225 * b)},255,${b})`;
        eg.fillRect(x, y, w, h);
        // ブラインド
        eg.fillStyle = 'rgba(0,0,0,0.25)';
        for (let s = 0; s < 4; s++) eg.fillRect(x, y + s * h / 4, w, 1.5);
      } else {
        g.fillStyle = 'rgba(80,100,120,0.25)';
        g.fillRect(x, y, w, h * 0.3);
      }
    }
  }
  return { map: toTex(c), emissive: toTex(ec) };
}

// 店の看板
const SHOP_WORDS = [
  ['らーめん', '#c81818', '#fff4d8'], ['定食', '#f4f0e0', '#202020'], ['24時間営業', '#1050c0', '#ffffff'],
  ['ドライブイン', '#ffd020', '#a01010'], ['旅館', '#f8f0d8', '#202020'], ['居酒屋', '#a01818', '#ffffff'],
  ['喫茶', '#4a2a18', '#ffe8b0'], ['うどん', '#ffffff', '#103080'], ['焼肉', '#202020', '#ff6020'],
  ['タイヤ', '#f8d000', '#000000'], ['ホテル', '#401060', '#ffc8f0'], ['カラオケ', '#e02070', '#ffffff'],
  ['薬', '#ffffff', '#c01010'], ['軽油', '#10a040', '#ffffff'], ['トラック洗車', '#103080', '#ffffff'],
  ['食堂', '#ffffff', '#c01010'], ['質', '#101010', '#ffd060'], ['ゲーム', '#2040d0', '#ffff60'],
];
export function makeShopSignAtlas() {
  const cols = 3, rows = 6, cw = 256, ch = 512;
  const [c, g] = makeCanvas(cols * cw, rows * ch);
  SHOP_WORDS.forEach(([word, bg, fg], k) => {
    const x = (k % cols) * cw, y = Math.floor(k / cols) * ch;
    const grd = g.createLinearGradient(x, y, x + cw, y);
    grd.addColorStop(0, bg); grd.addColorStop(0.5, shade(bg, 1.15)); grd.addColorStop(1, bg);
    g.fillStyle = grd; g.fillRect(x, y, cw, ch);
    g.strokeStyle = fg; g.lineWidth = 10; g.strokeRect(x + 14, y + 14, cw - 28, ch - 28);
    g.fillStyle = fg;
    const chars = [...word];
    const fs = Math.min(150, (ch - 60) / chars.length);
    g.font = `bold ${fs}px ${FONT_GOTHIC}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    chars.forEach((chr, i) => {
      const yy = y + ch / 2 + (i - (chars.length - 1) / 2) * fs * 1.02;
      if (chr === 'ー') {
        g.save(); g.translate(x + cw / 2, yy); g.rotate(Math.PI / 2); g.fillText(chr, 0, 0); g.restore();
      } else g.fillText(chr, x + cw / 2, yy);
    });
  });
  const t = toTex(c);
  return { tex: t, count: SHOP_WORDS.length, cols, rows };
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, ((n >> 16) & 255) * f), g = Math.min(255, ((n >> 8) & 255) * f), b = Math.min(255, (n & 255) * f);
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

// 青い案内標識
export function makeGuideSign(lines) {
  const [c, g] = makeCanvas(768, 384);
  g.fillStyle = '#0d47a8'; g.fillRect(0, 0, 768, 384);
  g.strokeStyle = '#f4f4f4'; g.lineWidth = 8; g.strokeRect(10, 10, 748, 364);
  g.fillStyle = '#f8f8f8'; g.textBaseline = 'middle';
  lines.forEach((ln, i) => {
    const y = 80 + i * 112;
    g.font = `bold 78px ${FONT_GOTHIC}`; g.textAlign = 'left';
    g.fillText(ln[0], 60, y);
    g.font = `bold 62px ${FONT_GOTHIC}`; g.textAlign = 'right';
    g.fillText(ln[1], 600, y + 6);
    g.font = `bold 44px ${FONT_GOTHIC}`; g.fillText('km', 700, y + 12);
  });
  // 矢印
  g.fillStyle = '#f8f8f8';
  g.beginPath(); g.moveTo(690, 290); g.lineTo(730, 340); g.lineTo(705, 340); g.lineTo(705, 372); g.lineTo(675, 372); g.lineTo(675, 340); g.lineTo(650, 340); g.closePath();
  return toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

export function makeSpeedSign(limit) {
  const [c, g] = makeCanvas(256, 256);
  g.clearRect(0, 0, 256, 256);
  g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fillStyle = '#f4f4f4'; g.fill();
  g.beginPath(); g.arc(128, 128, 112, 0, Math.PI * 2); g.lineWidth = 26; g.strokeStyle = '#d01818'; g.stroke();
  g.fillStyle = '#1440a0'; g.font = `bold 118px ${FONT_GOTHIC}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(limit), 128, 136);
  return toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

export function makeTextPlate(text, { w = 512, h = 128, bg = '#f0f0e8', fg = '#101010', font = FONT_GOTHIC, border = null, size = 0.62 } = {}) {
  const [c, g] = makeCanvas(w, h);
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  if (border) { g.strokeStyle = border; g.lineWidth = h * 0.06; g.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h - h * 0.1); }
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  let fs = h * size;
  g.font = `bold ${fs}px ${font}`;
  while (g.measureText(text).width > w * 0.9 && fs > 8) { fs -= 2; g.font = `bold ${fs}px ${font}`; }
  g.fillText(text, w / 2, h / 2 + fs * 0.05);
  return toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

export function makeChevronTexture() {
  const [c, g] = makeCanvas(128, 256);
  g.fillStyle = '#0d47a8'; g.fillRect(0, 0, 128, 256);
  g.fillStyle = '#f8f8f8';
  for (let k = 0; k < 2; k++) {
    const y = 40 + k * 110;
    g.beginPath(); g.moveTo(30, y); g.lineTo(98, y + 40); g.lineTo(30, y + 80); g.lineTo(30, y + 56); g.lineTo(62, y + 40); g.lineTo(30, y + 24); g.closePath(); g.fill();
  }
  return toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

// 行灯
// style 0:暖色の地 1:白〜桃 2:緑白 3:赤 4:白地に桃の字 5:白 6:黄
const ANDON_STYLES = [
  { bg: ['#fff8e0', '#ffd890'], edge: 'rgba(120,50,0,0.38)', ink: '#141414', inkEdge: '#000000', wave: '#b01010' },
  { bg: ['#e0f0ff', '#ffffff', '#ffe0f0'], edge: 'rgba(40,0,60,0.3)', ink: '#7a0012', inkEdge: '#4a0008', wave: '#2050c0' },
  { bg: ['#d6ffe6', '#ffffff', '#c4f6da'], edge: 'rgba(0,60,30,0.3)', ink: '#0b4a28', inkEdge: '#032a14', wave: '#0c7a40' },
  { bg: ['#ffd0c8', '#ff6a5a', '#e02818'], edge: 'rgba(80,0,0,0.4)', ink: '#fff4e0', inkEdge: '#5a0000', wave: '#ffe080' },
  { bg: ['#fff4fa', '#ffffff', '#ffe8f4'], edge: 'rgba(80,0,40,0.25)', ink: '#e0206a', inkEdge: '#6a0030', wave: '#e0206a' },
  { bg: ['#f4f8ff', '#ffffff', '#eef2f8'], edge: 'rgba(0,0,40,0.22)', ink: '#101828', inkEdge: '#000000', wave: '#2050c0' },
  { bg: ['#fff6b0', '#ffd830', '#f0b000'], edge: 'rgba(90,50,0,0.35)', ink: '#1a1000', inkEdge: '#000000', wave: '#b01010' },
];
export function makeAndonTexture(text, style = 0) {
  const W = 1024, H = 256;
  const [c, g] = makeCanvas(W, H);
  const st = ANDON_STYLES[style] || ANDON_STYLES[0];
  const grd = g.createLinearGradient(0, 0, 0, H);
  st.bg.forEach((col, i) => grd.addColorStop(i / (st.bg.length - 1), col));
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  // 内照式の看板らしく、蛍光管の明るい筋と周辺の減光を入れる
  for (const ty of [0.3, 0.52, 0.74]) {
    const b = g.createLinearGradient(0, H * ty - 28, 0, H * ty + 28);
    b.addColorStop(0, 'rgba(255,255,255,0)'); b.addColorStop(0.5, 'rgba(255,255,255,0.4)'); b.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = b; g.fillRect(0, H * ty - 28, W, 56);
  }
  const vg = g.createRadialGradient(W / 2, H / 2, H * 0.5, W / 2, H / 2, W * 0.62);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, st.edge);
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  // 両端に波頭の飾り
  g.lineCap = 'round';
  for (const sx of [1, -1]) {
    const cx = sx > 0 ? 112 : W - 112;
    for (let k = 0; k < 3; k++) {
      g.strokeStyle = k === 1 ? '#d4a020' : st.wave;
      g.lineWidth = 9;
      g.beginPath(); g.arc(cx, H / 2 + 34 - k * 6, 46 - k * 14, Math.PI * (sx > 0 ? 1.05 : -0.05), Math.PI * (sx > 0 ? 1.95 : 0.85)); g.stroke();
    }
  }
  g.strokeStyle = '#b01010'; g.lineWidth = 14; g.strokeRect(10, 10, W - 20, H - 20);
  g.strokeStyle = '#d4a020'; g.lineWidth = 5; g.strokeRect(28, 28, W - 56, H - 56);
  let fs = 190;
  g.font = `${fs}px ${FONT_BRUSH}`;
  while (g.measureText(text).width > W * 0.86 && fs > 40) { fs -= 6; g.font = `${fs}px ${FONT_BRUSH}`; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // 遠目でも屋号が読めるよう、白いふちは付けず同系の濃い色で字を太らせる
  g.lineJoin = 'round';
  g.lineWidth = 16; g.strokeStyle = st.inkEdge; g.strokeText(text, W / 2, H / 2 + 8);
  g.fillStyle = st.ink;
  g.fillText(text, W / 2, H / 2 + 8);
  return toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

// 灯具を敷き詰めた面の1区画（繰り返し）。map は消灯時のメッキ枠とレンズ、emissive は点灯時の光。
// kind 'square': 角灯（シートキャリア・バイザー）、'round': 丸灯（グリル）
function rrect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
export function makeLampCellTextures(kind = 'square') {
  const S = 64;
  const [c, g] = makeCanvas(S, S);
  const [ce, ge] = makeCanvas(S, S);
  g.fillStyle = '#0c0c10'; g.fillRect(0, 0, S, S);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, S, S);
  const bez = g.createLinearGradient(0, 0, S, S);
  bez.addColorStop(0, '#f6f6f6'); bez.addColorStop(0.45, '#6a6e74'); bez.addColorStop(0.55, '#9a9ea4'); bez.addColorStop(1, '#e8eaec');
  const lens = g.createLinearGradient(0, 10, 0, S - 10);
  lens.addColorStop(0, '#d8d4e4'); lens.addColorStop(0.5, '#8c88a0'); lens.addColorStop(1, '#b8b4c8');
  const glow = ge.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S * 0.36);
  glow.addColorStop(0, '#ffffff'); glow.addColorStop(0.55, '#e8e8e8'); glow.addColorStop(1, '#5a5a5a');
  if (kind === 'round') {
    g.fillStyle = bez; g.beginPath(); g.arc(S / 2, S / 2, S * 0.42, 0, Math.PI * 2); g.fill();
    g.fillStyle = lens; g.beginPath(); g.arc(S / 2, S / 2, S * 0.32, 0, Math.PI * 2); g.fill();
    ge.fillStyle = glow; ge.beginPath(); ge.arc(S / 2, S / 2, S * 0.32, 0, Math.PI * 2); ge.fill();
  } else {
    g.fillStyle = bez; rrect(g, 3, 3, S - 6, S - 6, 6); g.fill();
    g.fillStyle = lens; rrect(g, 9, 9, S - 18, S - 18, 4); g.fill();
    ge.fillStyle = glow; rrect(ge, 9, 9, S - 18, S - 18, 4); ge.fill();
  }
  // レンズのカット（細い縦横の筋）
  g.globalAlpha = 0.25; g.strokeStyle = '#ffffff'; g.lineWidth = 1;
  for (let k = 14; k < S - 12; k += 7) { g.beginPath(); g.moveTo(k, 12); g.lineTo(k, S - 12); g.stroke(); }
  g.globalAlpha = 1;
  return { map: toTex(c), emissive: toTex(ce) };
}

// 七色の灯を並べた逆三角の飾り（V形の中央飾り）。横に七色の帯、縦に丸灯の粒。
export function makeRainbowLampTextures() {
  const Wd = 256, Ht = 64;
  const [c, g] = makeCanvas(Wd, Ht);
  const [ce, ge] = makeCanvas(Wd, Ht);
  const cols = ['#ff2020', '#ff7a10', '#ffd020', '#30e050', '#20d0ff', '#3050ff', '#ff40a0'];
  g.fillStyle = '#101014'; g.fillRect(0, 0, Wd, Ht);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, Wd, Ht);
  const n = 28, cw = Wd / n;
  for (let i = 0; i < n; i++) {
    const col = cols[Math.floor((i / n) * 7)];
    for (let j = 0; j < 4; j++) {
      const x = (i + 0.5) * cw, y = (j + 0.5) * (Ht / 4), rr = cw * 0.38;
      g.fillStyle = '#c8c8cc'; g.beginPath(); g.arc(x, y, rr + 1.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = col; g.globalAlpha = 0.55; g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
      const e = ge.createRadialGradient(x, y, 0, x, y, rr);
      e.addColorStop(0, '#ffffff'); e.addColorStop(0.35, col); e.addColorStop(1, '#000000');
      ge.fillStyle = e; ge.beginPath(); ge.arc(x, y, rr, 0, Math.PI * 2); ge.fill();
    }
  }
  const wrap = { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping };
  return { map: toTex(c, wrap), emissive: toTex(ce, wrap) };
}

// 箱の前端に立てる縦行灯（緑白の地に屋号の縦書き）
export function makeTateAndonTexture(text) {
  const Wd = 128, Ht = 512;
  const [c, g] = makeCanvas(Wd, Ht);
  const grd = g.createLinearGradient(0, 0, Wd, 0);
  grd.addColorStop(0, '#c8f8dc'); grd.addColorStop(0.5, '#ffffff'); grd.addColorStop(1, '#c8f8dc');
  g.fillStyle = grd; g.fillRect(0, 0, Wd, Ht);
  g.strokeStyle = '#0c5a36'; g.lineWidth = 8; g.strokeRect(6, 6, Wd - 12, Ht - 12);
  g.strokeStyle = '#b89030'; g.lineWidth = 3; g.strokeRect(16, 16, Wd - 32, Ht - 32);
  const chars = [...text].slice(0, 4);
  const fs = Math.min(100, 420 / chars.length);
  g.font = `${fs}px ${FONT_BRUSH}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  chars.forEach((ch, i) => {
    const y = Ht / 2 + (i - (chars.length - 1) / 2) * fs * 1.02;
    g.lineJoin = 'round'; g.lineWidth = 10; g.strokeStyle = '#062818'; g.strokeText(ch, Wd / 2, y);
    g.fillStyle = '#0b3a22'; g.fillText(ch, Wd / 2, y);
  });
  return toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

export function makeMudflapTexture(text) {
  const [c, g] = makeCanvas(256, 512);
  g.fillStyle = '#0c0c0e'; g.fillRect(0, 0, 256, 512);
  const r = mulberry32(3);
  for (let k = 0; k < 1500; k++) { const v = 10 + r() * 14; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(r() * 256, r() * 512, 2, 2); }
  g.strokeStyle = '#c8c8c8'; g.lineWidth = 6; g.strokeRect(14, 14, 228, 484);
  const chars = [...text].slice(0, 5);
  const fs = Math.min(110, 420 / chars.length);
  g.fillStyle = '#f4f4f4'; g.font = `${fs}px ${FONT_BRUSH}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  chars.forEach((ch, i) => g.fillText(ch, 128, 256 + (i - (chars.length - 1) / 2) * fs));
  return toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

// ウロコ板：円を研磨した鱗模様のステンレス。各ウロコに渦状の光沢を入れ、凹凸を法線マップにする。
export function makeUrokoTextures() {
  const S = 256, R = 32;
  const [c, g] = makeCanvas(S, S);
  const [hc, hg] = makeCanvas(S, S);
  g.fillStyle = '#a0a0a0'; g.fillRect(0, 0, S, S);
  hg.fillStyle = '#000'; hg.fillRect(0, 0, S, S);
  const conic = typeof g.createConicGradient === 'function';
  for (let row = -1; row <= S / R + 1; row++) {
    const y = row * R, off = row & 1 ? R : 0;
    for (let x = -2 * R + off; x <= S + 2 * R; x += 2 * R) {
      g.beginPath(); g.arc(x, y, R * 1.04, 0, Math.PI * 2);
      let grd;
      if (conic) {
        grd = g.createConicGradient(0.6, x, y);
        for (let k = 0; k <= 8; k++) grd.addColorStop(k / 8, k % 2 ? '#6e7074' : '#ffffff');
      } else {
        grd = g.createLinearGradient(x - R, y - R, x + R, y + R);
        grd.addColorStop(0, '#ffffff'); grd.addColorStop(0.5, '#808080'); grd.addColorStop(1, '#f4f4f4');
      }
      g.fillStyle = grd; g.fill();
      const rim = g.createRadialGradient(x, y, R * 0.55, x, y, R * 1.04);
      rim.addColorStop(0, 'rgba(255,255,255,0)'); rim.addColorStop(0.8, 'rgba(255,255,255,0.15)'); rim.addColorStop(1, 'rgba(40,40,44,0.75)');
      g.fillStyle = rim; g.fill();
      const dome = hg.createRadialGradient(x, y - R * 0.2, 0, x, y, R * 1.04);
      dome.addColorStop(0, '#ffffff'); dome.addColorStop(0.75, '#9a9a9a'); dome.addColorStop(1, '#000000');
      hg.beginPath(); hg.arc(x, y, R * 1.04, 0, Math.PI * 2); hg.fillStyle = dome; hg.fill();
    }
  }
  const h = hg.getImageData(0, 0, S, S).data;
  const [nc, ng] = makeCanvas(S, S);
  const img = ng.createImageData(S, S);
  const H = (x, y) => h[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let nx = -(H(x + 1, y) - H(x - 1, y)) * 1.6, ny = (H(x, y + 1) - H(x, y - 1)) * 1.6, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * S + x) * 4;
    img.data[i] = (nx * 0.5 + 0.5) * 255; img.data[i + 1] = (ny * 0.5 + 0.5) * 255; img.data[i + 2] = (nz * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  ng.putImageData(img, 0, 0);
  return { map: toTex(c), normal: toTex(nc, { srgb: false }) };
}

// 縦に伸びる照り返し（濡れた路面に映る電飾）。上端が光源の足元。
export function makeStreakTexture() {
  const W = 64, H = 256;
  const [c, g] = makeCanvas(W, H);
  const img = g.createImageData(W, H);
  const r = mulberry32(21);
  const rip = Array.from({ length: H }, () => 0.75 + r() * 0.25);
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const along = Math.min(1, t * 14) * Math.pow(1 - t, 1.6) * rip[y];
    for (let x = 0; x < W; x++) {
      const dx = (x + 0.5) / W * 2 - 1;
      const a = along * Math.exp(-dx * dx * (5 + t * 3));
      const i = (y * W + x) * 4;
      img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255; img.data[i + 3] = Math.floor(Math.min(1, a) * 255);
    }
  }
  g.putImageData(img, 0, 0);
  return toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, aniso: false });
}

// メッキの横桟グリル。中央に架空の紋章（波に丸）。
export function makeGrilleTexture() {
  const W = 512, H = 192;
  const [c, g] = makeCanvas(W, H);
  g.fillStyle = '#0c0c0e'; g.fillRect(0, 0, W, H);
  for (let y = 10; y < H - 6; y += 18) {
    const grd = g.createLinearGradient(0, y, 0, y + 10);
    grd.addColorStop(0, '#ffffff'); grd.addColorStop(0.45, '#c8c8cc'); grd.addColorStop(0.55, '#5a5a60'); grd.addColorStop(1, '#d8d8dc');
    g.fillStyle = grd; g.fillRect(8, y, W - 16, 10);
  }
  for (const x of [W * 0.25, W * 0.75]) {
    const grd = g.createLinearGradient(x - 5, 0, x + 5, 0);
    grd.addColorStop(0, '#e8e8ec'); grd.addColorStop(1, '#505058');
    g.fillStyle = grd; g.fillRect(x - 5, 6, 10, H - 12);
  }
  g.strokeStyle = '#e8e8ec'; g.lineWidth = 8; g.strokeRect(4, 4, W - 8, H - 8);
  const cx = W / 2, cy = H / 2, cr = 54;
  const em = g.createRadialGradient(cx - 14, cy - 18, 4, cx, cy, cr);
  em.addColorStop(0, '#ffffff'); em.addColorStop(0.6, '#b8b8c0'); em.addColorStop(1, '#4a4a52');
  g.fillStyle = em; g.beginPath(); g.arc(cx, cy, cr, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#16161a'; g.beginPath(); g.arc(cx, cy, cr * 0.8, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#d8d8dc'; g.lineWidth = 5; g.lineCap = 'round';
  for (let k = 0; k < 3; k++) {
    const yy = cy - 14 + k * 16;
    g.beginPath(); g.moveTo(cx - 34, yy);
    g.bezierCurveTo(cx - 18, yy - 14, cx - 4, yy + 12, cx + 10, yy - 2);
    g.bezierCurveTo(cx + 18, yy - 10, cx + 28, yy - 6, cx + 34, yy);
    g.stroke();
  }
  return toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

// ドアの屋号（金文字）
export function makeDoorLetteringTexture(name) {
  const W = 512, H = 192;
  const [c, g] = makeCanvas(W, H);
  g.clearRect(0, 0, W, H);
  let fs = 132;
  g.font = `${fs}px ${FONT_BRUSH}`;
  while (g.measureText(name).width > W * 0.78 && fs > 40) { fs -= 6; g.font = `${fs}px ${FONT_BRUSH}`; }
  brushText(g, name, W / 2, H / 2 + 4, fs, { fill: goldGradient(g, H / 2 - fs / 2, H / 2 + fs / 2), stroke: '#1a0a00' });
  g.strokeStyle = '#d8b040'; g.lineWidth = 4;
  g.beginPath(); g.moveTo(24, H - 16); g.lineTo(W - 24, H - 16); g.stroke();
  g.lineWidth = 2; g.beginPath(); g.moveTo(60, H - 7); g.lineTo(W - 60, H - 7); g.stroke();
  return toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

export function makeAluminumBoxTexture() {
  const [c, g] = makeCanvas(1024, 256);
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, '#c8ccd0'); grd.addColorStop(1, '#a8acb2');
  g.fillStyle = grd; g.fillRect(0, 0, 1024, 256);
  for (let x = 0; x < 1024; x += 16) {
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x, 0, 3, 256);
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x + 4, 0, 2, 256);
  }
  g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(0, 0, 1024, 6); g.fillRect(0, 250, 1024, 6);
  return toTex(c);
}

function brushText(g, text, x, y, size, { fill = '#ffffff', stroke = '#000000', glow = null, vertical = false } = {}) {
  g.save();
  g.font = `${size}px ${FONT_BRUSH}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const chars = vertical ? [...text] : [text];
  chars.forEach((ch, i) => {
    const yy = vertical ? y + (i - (chars.length - 1) / 2) * size * 1.02 : y;
    if (glow) { g.shadowColor = glow; g.shadowBlur = size * 0.25; }
    g.lineWidth = size * 0.14; g.strokeStyle = stroke; g.lineJoin = 'round';
    g.strokeText(ch, x, yy);
    g.shadowBlur = 0;
    g.fillStyle = fill; g.fillText(ch, x, yy);
  });
  g.restore();
}

function goldGradient(g, y0, y1) {
  const grd = g.createLinearGradient(0, y0, 0, y1);
  grd.addColorStop(0, '#fff6c0'); grd.addColorStop(0.45, '#e0a830'); grd.addColorStop(0.55, '#8a5a10'); grd.addColorStop(1, '#ffe080');
  return grd;
}

export function makeChromeLetteringTexture(name) {
  // 鏡面箱に重ねる文字（透明背景）
  const W = 2048, H = 600;
  const [c, g] = makeCanvas(W, H);
  g.clearRect(0, 0, W, H);
  brushText(g, name, W / 2, H / 2, 260, { fill: '#101010', stroke: '#d0a030' });
  g.strokeStyle = '#101010'; g.lineWidth = 10;
  g.strokeRect(40, 40, W - 80, H - 80);
  return toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

// 観音扉（512x512）。ロック棒やヒンジは立体で付けるので描かない。絵入りの扉は boxArt.js の makeRearArt。
// kind 0:アルミ無地 4:鏡面扉に重ねる金文字（透明地）
export function makeRearDoorTexture(name, kind = 0) {
  const S = 512, half = S / 2;
  const [c, g] = makeCanvas(S, S);
  const wrap = { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping };
  if (kind === 4) {
    g.clearRect(0, 0, S, S);
    g.strokeStyle = 'rgba(210,160,50,0.95)'; g.lineWidth = 7;
    for (const x0 of [22, half + 12]) g.strokeRect(x0, 22, half - 34, S - 44);
    brushText(g, name, half, half - 10, 118, { fill: goldGradient(g, 170, 330), stroke: '#2a1000' });
    return toTex(c, wrap);
  }
  {
    const grd = g.createLinearGradient(0, 0, 0, S);
    grd.addColorStop(0, '#d4d8dc'); grd.addColorStop(1, '#a2a6aa');
    g.fillStyle = grd; g.fillRect(0, 0, S, S);
    for (let x = 6; x < S; x += 16) {
      g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(x, 0, 3, S);
      g.fillStyle = 'rgba(0,0,0,0.09)'; g.fillRect(x + 3, 0, 2, S);
    }
    brushText(g, name, half, 116, 66, { fill: '#1c1c1c', stroke: '#f2f2f2' });
    g.font = `bold 40px ${FONT_GOTHIC}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#c01010'; g.fillText('安全第一', half, 404);
  }
  return toTex(c, wrap);
}

export function makePlateTexture(num) {
  const [c, g] = makeCanvas(256, 128);
  g.fillStyle = '#f2f6e8'; g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#1a6a30'; g.lineWidth = 6; g.strokeRect(4, 4, 248, 120);
  g.fillStyle = '#1a6a30'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `bold 30px ${FONT_GOTHIC}`; g.fillText('街道 100', 128, 32);
  g.font = `bold 58px ${FONT_GOTHIC}`; g.fillText(num, 140, 86);
  g.font = `bold 30px ${FONT_GOTHIC}`; g.fillText('よ', 32, 86);
  return toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

export function makeCurtainTexture() {
  const [c, g] = makeCanvas(512, 128);
  for (let x = 0; x < 512; x++) {
    const f = 0.55 + 0.45 * Math.sin(x * 0.25);
    g.fillStyle = `rgb(${Math.floor(120 * f + 30)},${Math.floor(10 * f)},${Math.floor(40 * f + 10)})`;
    g.fillRect(x, 0, 1, 100);
  }
  // 金のふさ
  for (let x = 0; x < 512; x += 6) {
    g.fillStyle = x % 12 === 0 ? '#e8c050' : '#a07818';
    g.fillRect(x, 96, 4, 32);
  }
  g.fillStyle = '#ffd860'; g.fillRect(0, 92, 512, 6);
  return toTex(c);
}

export function makeTunnelWallTexture() {
  const [c, g] = makeCanvas(256, 256);
  g.fillStyle = '#9a9890'; g.fillRect(0, 0, 256, 256);
  const r = mulberry32(9);
  for (let k = 0; k < 2000; k++) { const v = 130 + r() * 40; g.fillStyle = `rgba(${v},${v},${v - 6},0.4)`; g.fillRect(r() * 256, r() * 256, 2, 2); }
  g.fillStyle = 'rgba(40,40,40,0.5)';
  g.fillRect(0, 0, 256, 3); g.fillRect(0, 0, 3, 256); g.fillRect(128, 0, 2, 256);
  g.fillStyle = 'rgba(30,30,20,0.25)';
  for (let k = 0; k < 6; k++) g.fillRect(r() * 256, 0, 6 + r() * 20, 256);
  return toTex(c);
}

export function makeWaterNormal() {
  const S = 256;
  const [c, g] = makeCanvas(S, S);
  const img = g.createImageData(S, S);
  const h = (x, y) => fbm2(x / 18, y / 9, 77, 4) + 0.5 * Math.sin((x + y * 0.3) * 0.15);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = h(x + 1, y) - h(x - 1, y), dy = h(x, y + 1) - h(x, y - 1);
    let nx = -dx * 2, ny = -dy * 2, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * S + x) * 4;
    img.data[i] = (nx * 0.5 + 0.5) * 255; img.data[i + 1] = (ny * 0.5 + 0.5) * 255; img.data[i + 2] = (nz * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return toTex(c, { srgb: false });
}

export function makeSoundWallTexture() {
  const [c, g] = makeCanvas(256, 256);
  g.fillStyle = '#6c7470'; g.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 32) { g.fillStyle = '#3a403c'; g.fillRect(x, 0, 4, 256); }
  g.fillStyle = 'rgba(150,170,180,0.35)'; g.fillRect(0, 0, 256, 90);
  g.fillStyle = '#3a403c'; g.fillRect(0, 90, 256, 4);
  return toTex(c);
}

export function makeOrbisWarnTexture() {
  return makeTextPlate('速度自動取締機設置路線', { w: 768, h: 160, bg: '#0d47a8', fg: '#ffffff', border: '#ffffff', size: 0.42 });
}

// 夜の店先（ガラス越しの棚と天井灯）
export function makeShopFrontTexture() {
  const [c, g] = makeCanvas(512, 128);
  const grd = g.createLinearGradient(0, 0, 0, 128);
  grd.addColorStop(0, '#fbfdff'); grd.addColorStop(0.35, '#d6dde2'); grd.addColorStop(1, '#8a8f8c');
  g.fillStyle = grd; g.fillRect(0, 0, 512, 128);
  for (let y = 0; y < 3; y++) {
    for (let x = 6; x < 506; x += 9) {
      const h = 6 + ((x * 7 + y * 13) % 9);
      g.fillStyle = ['#c84a3a', '#3a72b8', '#e0b040', '#4aa070', '#e8e8e0', '#a050a0'][(x + y * 5) % 6];
      g.globalAlpha = 0.7; g.fillRect(x, 44 + y * 26 + (16 - h), 7, h);
    }
    g.globalAlpha = 1; g.fillStyle = '#5a5e60'; g.fillRect(0, 60 + y * 26, 512, 3);
  }
  g.fillStyle = 'rgba(255,255,255,0.9)';
  for (let x = 20; x < 512; x += 64) g.fillRect(x, 6, 40, 4);
  g.fillStyle = '#2a2d30';
  g.fillRect(0, 0, 512, 4); g.fillRect(0, 122, 512, 6);
  for (let x = 0; x <= 512; x += 128) g.fillRect(Math.min(x, 506), 0, 6, 128);
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.beginPath(); g.moveTo(30, 0); g.lineTo(80, 0); g.lineTo(20, 128); g.lineTo(-30, 128); g.fill();
  return toTex(c);
}

// 菱形の金網（グリル・背柱・グリルガード）。地は黒
export function makeLatticeTexture() {
  const S = 128;
  const [c, g] = makeCanvas(S, S);
  g.fillStyle = '#060608'; g.fillRect(0, 0, S, S);
  const bar = g.createLinearGradient(0, 0, S, S);
  bar.addColorStop(0, '#f4f4f4'); bar.addColorStop(0.5, '#6c7076'); bar.addColorStop(1, '#e6e8ea');
  g.strokeStyle = bar; g.lineWidth = 11; g.lineCap = 'square';
  const lines = [[[0, 0], [S, S]], [[S, 0], [0, S]], [[-S / 2, S / 2], [S / 2, S * 1.5]], [[S / 2, -S / 2], [S * 1.5, S / 2]], [[S / 2, -S / 2], [-S / 2, S / 2]], [[S * 1.5, S / 2], [S / 2, S * 1.5]]];
  for (const [a, b] of lines) { g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 2;
  for (const [a, b] of lines.slice(0, 2)) { g.beginPath(); g.moveTo(a[0] - 2, a[1]); g.lineTo(b[0] - 2, b[1]); g.stroke(); }
  return toTex(c);
}

// 縞鋼板（積載車の床）
export function makeCheckerPlateTexture() {
  const S = 128;
  const [c, g] = makeCanvas(S, S);
  g.fillStyle = '#9ea2a6'; g.fillRect(0, 0, S, S);
  for (let y = 0; y < S; y += 16) {
    for (let x = 0; x < S; x += 16) {
      const a = ((x + y) / 16) % 2 ? Math.PI / 4 : -Math.PI / 4;
      g.save(); g.translate(x + 8, y + 8); g.rotate(a);
      g.fillStyle = '#d8dcdf'; g.fillRect(-6, -1.6, 12, 3.2);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(-6, 1.6, 12, 1.2);
      g.restore();
    }
  }
  return toTex(c);
}

// 空色のぼかし（下が濃く上へ白く抜ける箱の塗装）
export function makeSkyGradientTexture() {
  const [c, g] = makeCanvas(16, 256);
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, '#f4fbff'); grd.addColorStop(0.45, '#bfe4f6'); grd.addColorStop(1, '#4c9ed0');
  g.fillStyle = grd; g.fillRect(0, 0, 16, 256);
  return toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
}

// 泥除けの柄（2:白地に屋号 3:黒地に金の星形）
export function makeMudflapStyleTexture(style, text) {
  const [c, g] = makeCanvas(256, 512);
  g.fillStyle = style === 2 ? '#f2f2ee' : '#0c0c0e'; g.fillRect(0, 0, 256, 512);
  g.strokeStyle = style === 2 ? '#8a8a8a' : '#c8c8c8'; g.lineWidth = 6; g.strokeRect(14, 14, 228, 484);
  if (style === 3) {
    g.fillStyle = '#e8c040';
    for (const cy of [150, 340]) {
      g.beginPath();
      for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? 36 : 84; g.lineTo(128 + Math.cos(a) * r, cy + Math.sin(a) * r); }
      g.closePath(); g.fill();
    }
  } else {
    const chars = [...text].slice(0, 5), fs = Math.min(110, 420 / chars.length);
    g.fillStyle = '#1a1a1a'; g.font = `${fs}px ${FONT_BRUSH}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    chars.forEach((ch, i) => g.fillText(ch, 128, 256 + (i - (chars.length - 1) / 2) * fs));
  }
  return toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
}