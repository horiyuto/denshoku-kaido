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
export function makeAndonTexture(text, style = 0) {
  const W = 1024, H = 256;
  const [c, g] = makeCanvas(W, H);
  const grd = g.createLinearGradient(0, 0, 0, H);
  if (style === 0) { grd.addColorStop(0, '#fff8e0'); grd.addColorStop(1, '#ffd890'); }
  else { grd.addColorStop(0, '#e0f0ff'); grd.addColorStop(0.5, '#ffffff'); grd.addColorStop(1, '#ffe0f0'); }
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  // 内照式の看板らしく、蛍光管の明るい筋と周辺の減光を入れる
  for (const ty of [0.3, 0.52, 0.74]) {
    const b = g.createLinearGradient(0, H * ty - 28, 0, H * ty + 28);
    b.addColorStop(0, 'rgba(255,255,255,0)'); b.addColorStop(0.5, 'rgba(255,255,255,0.4)'); b.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = b; g.fillRect(0, H * ty - 28, W, 56);
  }
  const vg = g.createRadialGradient(W / 2, H / 2, H * 0.5, W / 2, H / 2, W * 0.62);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, style === 0 ? 'rgba(120,50,0,0.38)' : 'rgba(40,0,60,0.3)');
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  // 両端に波頭の飾り
  g.lineCap = 'round';
  for (const sx of [1, -1]) {
    const cx = sx > 0 ? 112 : W - 112;
    for (let k = 0; k < 3; k++) {
      g.strokeStyle = k === 1 ? '#d4a020' : style === 0 ? '#b01010' : '#2050c0';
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
  const ink = style === 0 ? '#141414' : '#7a0012';
  g.lineJoin = 'round';
  g.lineWidth = 16; g.strokeStyle = style === 0 ? '#000000' : '#4a0008'; g.strokeText(text, W / 2, H / 2 + 8);
  g.fillStyle = ink;
  g.fillText(text, W / 2, H / 2 + 8);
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

// 箱絵の上下を縁取る和柄の帯（青海波・七宝・鱗文）
function wagaraBand(g, kind, y0, h, W) {
  g.save();
  g.beginPath(); g.rect(0, y0, W, h); g.clip();
  if (kind === 1) {
    g.fillStyle = '#0c1e52'; g.fillRect(0, y0, W, h);
    const R = h * 0.62;
    for (let row = 0; row < 5; row++) {
      const cy = y0 + row * R * 0.5, off = row % 2 ? R : 0;
      for (let x = -R + off; x < W + R; x += 2 * R) {
        for (let k = 0; k < 4; k++) {
          const rr = R * (1 - k * 0.24);
          g.beginPath(); g.arc(x, cy, rr, Math.PI, Math.PI * 2);
          g.fillStyle = k % 2 ? '#0c1e52' : '#1d3f8c'; g.fill();
          g.strokeStyle = k === 0 ? '#e0b850' : '#8fb4ff'; g.lineWidth = k === 0 ? 3 : 2; g.stroke();
        }
      }
    }
  } else if (kind === 2) {
    g.fillStyle = '#3a0a28'; g.fillRect(0, y0, W, h);
    const r = h * 0.5;
    g.strokeStyle = '#f0c8e0'; g.lineWidth = 3;
    for (const [ox, oy] of [[0, 0], [r, r]]) {
      for (let x = ox; x < W + 2 * r; x += 2 * r) for (let y = y0 + oy - 2 * r; y < y0 + h + 2 * r; y += 2 * r) {
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
      }
    }
    g.fillStyle = '#e8b848';
    for (let x = 0; x < W + 2 * r; x += 2 * r) { g.beginPath(); g.arc(x + r, y0 + h / 2, 4, 0, Math.PI * 2); g.fill(); }
  } else {
    g.fillStyle = '#5a0606'; g.fillRect(0, y0, W, h);
    const s = h;
    for (let x = 0, k = 0; x < W + s; x += s / 2, k++) {
      g.beginPath();
      if (k % 2) { g.moveTo(x - s / 2, y0); g.lineTo(x + s / 2, y0); g.lineTo(x, y0 + h); }
      else { g.moveTo(x - s / 2, y0 + h); g.lineTo(x + s / 2, y0 + h); g.lineTo(x, y0); }
      g.closePath();
      g.fillStyle = k % 2 ? '#8a1008' : '#e8b040'; g.fill();
    }
  }
  g.restore();
  g.fillStyle = goldGradient(g, y0, y0 + 6);
  g.fillRect(0, y0, W, 5); g.fillRect(0, y0 + h - 5, W, 5);
}

// 絵の具の筆跡とニスのつや（手描きの箱絵らしさ）
function paintGrain(g, W, H, r) {
  g.save();
  g.globalAlpha = 0.06;
  for (let k = 0; k < 900; k++) {
    const x = r() * W, y = r() * H, l = 20 + r() * 60;
    g.strokeStyle = r() < 0.5 ? '#ffffff' : '#000000';
    g.lineWidth = 1 + r() * 2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + (r() - 0.5) * 6); g.stroke();
  }
  g.restore();
}

// 箱絵 (2048 x 600)。すべて手続き的に描くオリジナル図案。
export function makeBoxArt(kind, name) {
  const W = 2048, H = 600;
  const [c, g] = makeCanvas(W, H);
  const r = mulberry32(100 + kind);
  if (kind === 1) {
    // 富士と大波
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#0a0c2a'); sky.addColorStop(0.55, '#3a1848'); sky.addColorStop(0.8, '#c03a28'); sky.addColorStop(1, '#f0a040');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    for (let k = 0; k < 160; k++) { g.fillStyle = `rgba(255,255,255,${r() * 0.8})`; g.fillRect(r() * W, r() * H * 0.5, 2, 2); }
    // 月
    const mg = g.createRadialGradient(1500, 150, 10, 1500, 150, 120);
    mg.addColorStop(0, '#fffbe8'); mg.addColorStop(0.6, '#ffe8a0'); mg.addColorStop(1, 'rgba(255,220,120,0)');
    g.fillStyle = mg; g.beginPath(); g.arc(1500, 150, 120, 0, Math.PI * 2); g.fill();
    // 富士
    g.fillStyle = '#26305a';
    g.beginPath(); g.moveTo(780, H); g.lineTo(1180, 170); g.lineTo(1260, 165); g.lineTo(1700, H); g.closePath(); g.fill();
    g.fillStyle = '#f4f6ff';
    g.beginPath(); g.moveTo(1180, 170); g.lineTo(1260, 165);
    g.lineTo(1330, 300); g.lineTo(1300, 280); g.lineTo(1270, 320); g.lineTo(1235, 270); g.lineTo(1200, 330); g.lineTo(1170, 280); g.lineTo(1130, 300); g.closePath(); g.fill();
    // 大波
    const wave = (x0, y0, s, col) => {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(x0 - 600 * s, H);
      g.bezierCurveTo(x0 - 500 * s, y0 + 150 * s, x0 - 200 * s, y0 - 160 * s, x0 + 60 * s, y0 - 120 * s);
      g.bezierCurveTo(x0 + 220 * s, y0 - 100 * s, x0 + 260 * s, y0 + 20 * s, x0 + 160 * s, y0 + 40 * s);
      g.bezierCurveTo(x0 + 120 * s, y0 - 30 * s, x0 + 40 * s, y0 - 20 * s, x0 + 60 * s, y0 + 60 * s);
      g.bezierCurveTo(x0 + 120 * s, y0 + 250 * s, x0 + 400 * s, y0 + 300 * s, x0 + 600 * s, H);
      g.closePath(); g.fill();
      // 波頭のしぶき
      g.fillStyle = '#f4f8ff';
      for (let k = 0; k < 40; k++) {
        const t = k / 40;
        const px = x0 - 100 * s + t * 330 * s + (r() - 0.5) * 20 * s;
        const py = y0 - 110 * s + Math.sin(t * Math.PI) * -20 * s + (r() - 0.5) * 30 * s;
        g.beginPath(); g.arc(px, py, (4 + r() * 10) * s, 0, Math.PI * 2); g.fill();
      }
      g.strokeStyle = 'rgba(240,248,255,0.7)'; g.lineWidth = 4 * s;
      for (let k = 0; k < 7; k++) {
        g.beginPath();
        g.moveTo(x0 - 500 * s + k * 60 * s, H - k * 20 * s);
        g.quadraticCurveTo(x0 - 300 * s + k * 50 * s, y0 + 60 * s + k * 25 * s, x0 + k * 30 * s, y0 - 60 * s + k * 30 * s);
        g.stroke();
      }
    };
    wave(380, 260, 1.05, '#123a8a');
    wave(820, 420, 0.6, '#1a4aa0');
    brushText(g, name, 1820, H / 2, 150, { fill: goldGradient(g, 0, H), stroke: '#200800', vertical: true, glow: '#ffcc60' });
  } else if (kind === 2) {
    // 夜桜吹雪
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#08061a'); sky.addColorStop(1, '#2a1038');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    const mg = g.createRadialGradient(560, 210, 20, 560, 210, 170);
    mg.addColorStop(0, '#fffef4'); mg.addColorStop(0.7, '#fff0c8'); mg.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = mg; g.beginPath(); g.arc(560, 210, 170, 0, Math.PI * 2); g.fill();
    const branch = (x, y, ang, len, w, depth) => {
      if (depth <= 0 || len < 8) {
        for (let k = 0; k < 6; k++) blossom(x + (r() - 0.5) * 40, y + (r() - 0.5) * 40, 10 + r() * 10);
        return;
      }
      const x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len;
      g.strokeStyle = '#1a0c10'; g.lineWidth = w; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo((x + x2) / 2 + (r() - 0.5) * 30, (y + y2) / 2 + (r() - 0.5) * 30, x2, y2); g.stroke();
      const n = 2 + (r() < 0.4 ? 1 : 0);
      for (let k = 0; k < n; k++) branch(x2, y2, ang + (r() - 0.5) * 1.3, len * (0.62 + r() * 0.15), w * 0.65, depth - 1);
    };
    const blossom = (x, y, s) => {
      g.save(); g.translate(x, y); g.rotate(r() * 6.28);
      g.fillStyle = r() < 0.5 ? '#ffd0e0' : '#ffb0c8';
      for (let p = 0; p < 5; p++) {
        g.rotate(Math.PI * 2 / 5);
        g.beginPath(); g.ellipse(0, -s * 0.55, s * 0.35, s * 0.55, 0, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = '#c03060'; g.beginPath(); g.arc(0, 0, s * 0.18, 0, Math.PI * 2); g.fill();
      g.restore();
    };
    branch(-20, 80, 0.15, 260, 36, 6);
    branch(1300, -30, 1.9, 220, 30, 6);
    branch(1400, H + 20, -1.2, 200, 30, 5);
    for (let k = 0; k < 260; k++) {
      const x = r() * W, y = r() * H, s = 4 + r() * 8;
      g.save(); g.translate(x, y); g.rotate(r() * 6.28);
      g.fillStyle = `rgba(255,${190 + r() * 50},${210 + r() * 30},${0.6 + r() * 0.4})`;
      g.beginPath(); g.ellipse(0, 0, s, s * 0.6, 0, 0, Math.PI * 2); g.fill(); g.restore();
    }
    brushText(g, name, 1050, H / 2, 210, { fill: '#ffffff', stroke: '#c01050', glow: '#ff80c0' });
  } else if (kind === 3) {
    // 紅蓮の炎
    g.fillStyle = '#060204'; g.fillRect(0, 0, W, H);
    const layers = [['#601008', 1.0], ['#c02010', 0.85], ['#f06018', 0.65], ['#ffb020', 0.45], ['#fff0a0', 0.25]];
    for (const [col, hmul] of layers) {
      g.fillStyle = col;
      g.beginPath(); g.moveTo(0, H);
      for (let x = 0; x <= W; x += 40) {
        const tongue = Math.pow(Math.abs(Math.sin(x * 0.0045 + hmul * 3)), 3) * 0.6 + Math.abs(Math.sin(x * 0.013 + hmul)) * 0.35;
        const y = H - H * hmul * (0.35 + tongue) - r() * 20;
        g.quadraticCurveTo(x - 20, y + 60, x, y);
      }
      g.lineTo(W, H); g.closePath(); g.fill();
    }
    brushText(g, name, W / 2, H * 0.42, 230, { fill: goldGradient(g, 100, 400), stroke: '#200000', glow: '#ff4000' });
    brushText(g, '天下御免', 260, 120, 70, { fill: '#ffe0a0', stroke: '#300000' });
  }
  if (kind >= 1 && kind <= 3) {
    paintGrain(g, W, H, r);
    wagaraBand(g, kind, 0, 46, W);
    wagaraBand(g, kind, H - 46, 46, W);
  }
  return toTex(c, { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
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

// 観音扉の絵（512x512）。箱絵の主題を後ろ姿へつなぐ。ロック棒やヒンジは立体で付けるので描かない。
// kind 0:アルミ無地 1:富士と大波 2:夜桜吹雪 3:紅蓮の炎 4:鏡面扉に重ねる金文字（透明地）
export function makeRearDoorTexture(name, kind = 0) {
  const S = 512, half = S / 2;
  const [c, g] = makeCanvas(S, S);
  const r = mulberry32(300 + kind);
  const wrap = { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping };
  if (kind === 4) {
    g.clearRect(0, 0, S, S);
    g.strokeStyle = 'rgba(210,160,50,0.95)'; g.lineWidth = 7;
    for (const x0 of [22, half + 12]) g.strokeRect(x0, 22, half - 34, S - 44);
    brushText(g, name, half, half - 10, 118, { fill: goldGradient(g, 170, 330), stroke: '#2a1000' });
    return toTex(c, wrap);
  }
  if (kind === 0) {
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
    return toTex(c, wrap);
  }
  // 左右の扉で鏡写しになる構図（合わせ目に月や炎の芯がくる）
  const mirrored = (draw) => { draw(); g.save(); g.translate(S, 0); g.scale(-1, 1); draw(); g.restore(); };
  if (kind === 1) {
    const sky = g.createLinearGradient(0, 0, 0, S);
    sky.addColorStop(0, '#0a0c2a'); sky.addColorStop(0.5, '#3a1848'); sky.addColorStop(0.78, '#b0382a'); sky.addColorStop(1, '#e89040');
    g.fillStyle = sky; g.fillRect(0, 0, S, S);
    for (let k = 0; k < 70; k++) { g.fillStyle = `rgba(255,255,255,${r() * 0.8})`; g.fillRect(r() * S, r() * S * 0.45, 2, 2); }
    const mg = g.createRadialGradient(half, 200, 8, half, 200, 96);
    mg.addColorStop(0, '#fffbe8'); mg.addColorStop(0.62, '#ffe6a0'); mg.addColorStop(1, 'rgba(255,220,120,0)');
    g.fillStyle = mg; g.beginPath(); g.arc(half, 200, 96, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#26305a';
    g.beginPath(); g.moveTo(110, S); g.lineTo(236, 300); g.lineTo(276, 300); g.lineTo(402, S); g.closePath(); g.fill();
    g.fillStyle = '#f4f6ff';
    g.beginPath(); g.moveTo(236, 300); g.lineTo(276, 300); g.lineTo(300, 344); g.lineTo(282, 336); g.lineTo(266, 352); g.lineTo(250, 334); g.lineTo(230, 348); g.lineTo(214, 338); g.closePath(); g.fill();
    mirrored(() => {
      g.fillStyle = '#123a8a';
      g.beginPath(); g.moveTo(-20, S);
      g.bezierCurveTo(10, 400, 90, 330, 170, 352);
      g.bezierCurveTo(222, 366, 226, 410, 196, 418);
      g.bezierCurveTo(182, 392, 150, 392, 156, 420);
      g.bezierCurveTo(166, 470, 210, 492, 250, S);
      g.closePath(); g.fill();
      g.fillStyle = '#f4f8ff';
      for (let k = 0; k < 16; k++) { g.beginPath(); g.arc(120 + k * 6 + (r() - 0.5) * 8, 346 - Math.sin(k / 15 * Math.PI) * 10 + (r() - 0.5) * 10, 3 + r() * 5, 0, Math.PI * 2); g.fill(); }
      g.strokeStyle = 'rgba(240,248,255,0.7)'; g.lineWidth = 3;
      for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(10 + k * 24, S - k * 8); g.quadraticCurveTo(70 + k * 20, 400 + k * 14, 160 + k * 10, 360 + k * 14); g.stroke(); }
    });
    brushText(g, name, half, 96, 88, { fill: goldGradient(g, 50, 140), stroke: '#200800', glow: '#ffcc60' });
  } else if (kind === 2) {
    const sky = g.createLinearGradient(0, 0, 0, S);
    sky.addColorStop(0, '#08061a'); sky.addColorStop(1, '#2a1038');
    g.fillStyle = sky; g.fillRect(0, 0, S, S);
    const mg = g.createRadialGradient(half, 250, 12, half, 250, 120);
    mg.addColorStop(0, '#fffef4'); mg.addColorStop(0.7, '#fff0c8'); mg.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = mg; g.beginPath(); g.arc(half, 250, 120, 0, Math.PI * 2); g.fill();
    const blossom = (x, y, s) => {
      g.save(); g.translate(x, y); g.rotate(r() * 6.28);
      g.fillStyle = r() < 0.5 ? '#ffd0e0' : '#ffb0c8';
      for (let p = 0; p < 5; p++) { g.rotate((Math.PI * 2) / 5); g.beginPath(); g.ellipse(0, -s * 0.55, s * 0.35, s * 0.55, 0, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#c03060'; g.beginPath(); g.arc(0, 0, s * 0.18, 0, Math.PI * 2); g.fill();
      g.restore();
    };
    const branch = (x, y, ang, len, w, depth) => {
      if (depth <= 0 || len < 6) { for (let k = 0; k < 4; k++) blossom(x + (r() - 0.5) * 26, y + (r() - 0.5) * 26, 8 + r() * 7); return; }
      const x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len;
      g.strokeStyle = '#1a0c10'; g.lineWidth = w; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo((x + x2) / 2 + (r() - 0.5) * 20, (y + y2) / 2 + (r() - 0.5) * 20, x2, y2); g.stroke();
      for (let k = 0; k < 2; k++) branch(x2, y2, ang + (r() - 0.5) * 1.3, len * (0.64 + r() * 0.12), w * 0.65, depth - 1);
    };
    mirrored(() => branch(-10, 30, 0.45, 120, 18, 5));
    for (let k = 0; k < 120; k++) {
      g.save(); g.translate(r() * S, r() * S); g.rotate(r() * 6.28);
      g.fillStyle = `rgba(255,${190 + r() * 50},${210 + r() * 30},${0.6 + r() * 0.4})`;
      g.beginPath(); g.ellipse(0, 0, 3 + r() * 5, 2 + r() * 3, 0, 0, Math.PI * 2); g.fill(); g.restore();
    }
    brushText(g, name, half, 420, 92, { fill: '#ffffff', stroke: '#c01050', glow: '#ff80c0' });
  } else {
    g.fillStyle = '#060204'; g.fillRect(0, 0, S, S);
    const layers = [['#601008', 0.95], ['#c02010', 0.8], ['#f06018', 0.6], ['#ffb020', 0.42], ['#fff0a0', 0.24]];
    for (const [col, hm] of layers) {
      g.fillStyle = col;
      g.beginPath(); g.moveTo(0, S);
      for (let x = 0; x <= S; x += 16) {
        const d = Math.abs(x - half) / half;
        const tongue = Math.pow(Math.abs(Math.sin(x * 0.03 + hm * 3)), 3) * 0.5 + (1 - d) * 0.35;
        g.quadraticCurveTo(x - 8, S - S * hm * (0.3 + tongue) + 30, x, S - S * hm * (0.3 + tongue) - r() * 12);
      }
      g.lineTo(S, S); g.closePath(); g.fill();
    }
    brushText(g, name, half, 150, 96, { fill: goldGradient(g, 100, 200), stroke: '#200000', glow: '#ff4000' });
    brushText(g, '天下御免', half, 64, 40, { fill: '#ffe0a0', stroke: '#300000' });
  }
  paintGrain(g, S, S, r);
  wagaraBand(g, kind, 0, 26, S);
  wagaraBand(g, kind, S - 26, 26, S);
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
