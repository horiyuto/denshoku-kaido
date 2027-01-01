// 車格・軸配置・荷台の寸法。描画に依存しないので、当たり判定やカメラ、テストからも使う。
// 組み立て座標はキャブ前面を z = -5.95 に置き、後ろへ +z。キャブと荷台の幅・高さは車格の縮尺 k で縮める。
// 最後に全長の中央が原点になるよう、模型全体を前後へずらす。

export const CAB_FRONT = -5.95;

// 車格（k は大型に対する幅・高さ・キャブの縮尺、boxL は荷台の長さ[m]、rear は荷台後端から後軸までの距離）
// r は大型の寸法で表したタイヤ半径、floor は同じく荷台の床の高さ
export const CHASSIS = [
  { name: '大型4軸（前2軸）', k: 1, boxL: 9.45, front2: true, rear: [3.05, 1.75], r: 0.52, floor: 1.2, dual: true },
  { name: '大型3軸（後2軸）', k: 1, boxL: 9.45, rear: [3.05, 1.75], r: 0.52, floor: 1.2, dual: true },
  { name: '大型2軸', k: 1, boxL: 8.3, rear: [2.5], r: 0.52, floor: 1.2, dual: true },
  { name: '低床4軸', k: 1, boxL: 9.45, front2: true, rear: [2.95, 1.9], r: 0.43, floor: 1.0, dual: true },
  { name: '中型2軸', k: 0.9, boxL: 6.4, rear: [1.95], r: 0.5, floor: 1.16, dual: true },
  { name: '小型2軸', k: 0.77, boxL: 4.4, rear: [1.25], r: 0.5, floor: 1.13, dual: true },
  { name: '軽トラック', k: 0.6, boxL: 1.95, rear: [0.6], r: 0.47, floor: 1.08, dual: false },
  { name: 'トレーラ（後2軸台車）', k: 1, tractor: { rear: [-0.85], fifth: -1.1 }, trailer: { len: 12.0, rear: [2.95, 1.65], floor: 1.36 }, r: 0.52, dual: true },
  { name: 'トレーラ（3軸台車）', k: 1, tractor: { rear: [-1.5, -0.2], fifth: -0.85 }, trailer: { len: 12.6, rear: [3.4, 2.1, 0.8], floor: 1.38 }, r: 0.52, dual: true },
  { name: 'トラクターヘッド', k: 1, tractor: { rear: [-0.85], fifth: -1.1, tail: 0.55 }, r: 0.52, dual: true },
];

// 荷台の種類。kind で作り方（箱・平・ダンプ・特装）を分け、h は床からの高さ（大型の寸法）
// 並びは data.js の荷台（cargo）の選択肢と同じ
export const CARGO_TYPES = [
  { name: 'アルミウイング', kind: 'box', h: 2.58 },
  { name: 'ウイング（横リブ）', kind: 'box', h: 2.58, hrib: true },
  { name: '冷凍バン', kind: 'box', h: 2.58, reefer: true },
  { name: '縦リブ箱', kind: 'box', h: 2.58, rib: true },
  { name: '上半分波板ウイング', kind: 'box', h: 2.62, rib: true, wave: true },
  { name: '平ボディ', kind: 'flat', gate: 0.42 },
  { name: '深あおり平', kind: 'flat', gate: 0.95 },
  { name: 'シート掛け', kind: 'flat', gate: 0.42, tarp: 1.35 },
  { name: '幌（角）', kind: 'flat', gate: 0.5, hood: 'square' },
  { name: '丸幌', kind: 'flat', gate: 0.42, hood: 'round' },
  { name: 'ダンプ', kind: 'dump', h: 0.72 },
  { name: '深ダンプ', kind: 'dump', h: 1.25 },
  { name: '活魚水槽', kind: 'tank', h: 2.0 },
  { name: 'チップ深箱', kind: 'box', h: 2.9, chip: true },
  { name: '海上コンテナ', kind: 'box', h: 2.6, rib: true, container: true },
  { name: '脱着コンテナ', kind: 'dump', h: 1.5, hook: true },
  { name: 'クレーン付平', kind: 'flat', gate: 0.42, crane: 'front' },
  { name: '丸太運搬（後ろクレーン）', kind: 'flat', gate: 0.18, stakes: 'silver', crane: 'grapple' },
  { name: '積載車', kind: 'carrier' },
  { name: 'ミキサー', kind: 'mixer', h: 2.25 },
  { name: '荷台なし', kind: 'none' },
  { name: 'パネルバン（小）', kind: 'box', h: 2.1, panel: true },
  { name: '深平＋白い継ぎ枠', kind: 'flat', gate: 0.95, topFrame: true },
  { name: '高い枠（茶）＋後ろクレーン', kind: 'flat', gate: 1.8, wood: true, crane: 'grapple' },
  { name: '丸太運搬（前クレーン）', kind: 'flat', gate: 0.18, stakes: 'brown', crane: 'front' },
  { name: '後端傾斜の箱（格子枠）', kind: 'box', h: 2.58, slope: 0.8, slopeH: 0.85 },
];

// 荷台の上端（床からの高さ、大型の寸法）
export function cargoHeight(cargo) {
  switch (cargo.kind) {
    case 'box': case 'tank': case 'mixer': return cargo.h;
    case 'dump': return cargo.h + 0.35;
    case 'flat': return cargo.tarp ? cargo.gate + cargo.tarp : cargo.hood ? 2.2 : cargo.stakes ? 1.9 : cargo.topFrame ? cargo.gate + 0.6 : cargo.gate;
    case 'carrier': return 0.5;
    default: return 0;
  }
}
const round = (v) => Math.round(v * 1000) / 1000;

// 実際に載る荷台の作り（トラクターヘッド単体は荷台の設定にかかわらず 'none'）
export function bodyKind(cfg = {}) {
  const ch = CHASSIS[cfg.chassis || 0] || CHASSIS[0];
  if (ch.tractor && !ch.trailer) return 'none';
  return (CARGO_TYPES[cfg.cargo || 0] || CARGO_TYPES[0]).kind;
}
export const isHeadOnly = (cfg = {}) => { const ch = CHASSIS[cfg.chassis || 0] || CHASSIS[0]; return !!ch.tractor && !ch.trailer; };

// この車では見た目に表れない部品（ヘッド単体の荷台、荷台のない車の荷台の色、箱でない荷台の絵・冷凍機、積めない荷台の積荷）
export function inertParts(cfg = {}) {
  const kind = bodyKind(cfg), s = new Set();
  if (isHeadOnly(cfg)) s.add('cargo');
  if (kind === 'none') s.add('bodyColor');
  if (kind !== 'box') { s.add('boxArt'); s.add('reefer'); }
  if (!['flat', 'carrier', 'dump'].includes(kind)) s.add('load');
  return s;
}

// 車体の寸法と車輪の位置。z は組み立て座標（前が -z）、offset を足すと全長の中央が 0 になる。
export function vehicleLayout(cfg = {}) {
  const ch = CHASSIS[cfg.chassis || 0] || CHASSIS[0];
  const cargo = CARGO_TYPES[cfg.cargo || 0] || CARGO_TYPES[0];
  const k = ch.k;
  const r = round(ch.r * k);
  const cabBack = CAB_FRONT + 2.33 * k;
  const axles = [{ z: round(CAB_FRONT + 1.35 * k), steer: 1, dual: false, r }];
  if (ch.front2) axles.push({ z: -2.9, steer: 0.62, dual: false, r });
  let body = null, trailer = null, fifth = null, frameR;
  const boxF = round(CAB_FRONT + 2.45 * k);
  if (ch.tractor) {
    for (const z of ch.tractor.rear) axles.push({ z, steer: 0, dual: true, r, tractor: true });
    fifth = ch.tractor.fifth;
    frameR = ch.tractor.rear[ch.tractor.rear.length - 1] + 1.15;
    if (ch.trailer && cargo.kind !== 'none') {
      const F = round(fifth - 1.25), R = round(F + ch.trailer.len);
      trailer = { F, R, floor: ch.trailer.floor, king: fifth, axles: ch.trailer.rear.map((d) => ({ z: round(R - d), steer: 0, dual: true, r, trailer: true })) };
      axles.push(...trailer.axles);
      body = { F, R, floor: ch.trailer.floor };
    } else if (ch.trailer) {
      // 荷台なしのトレーラ：骨組みだけの台車を引く
      const F = round(fifth - 1.25), R = round(F + ch.trailer.len);
      trailer = { F, R, floor: ch.trailer.floor, king: fifth, skeleton: true, axles: ch.trailer.rear.map((d) => ({ z: round(R - d), steer: 0, dual: true, r, trailer: true })) };
      axles.push(...trailer.axles);
    }
  } else {
    const R = round(boxF + ch.boxL);
    for (const d of ch.rear) axles.push({ z: round(R - d), steer: 0, dual: ch.dual, r });
    frameR = R;
    if (cargo.kind !== 'none') body = { F: boxF, R, floor: ch.floor };
  }
  const front = round(CAB_FRONT - 0.21 * k);
  const rearEnd = round(trailer ? trailer.R + 0.12 : body ? body.R + 0.12 : frameR + 0.1);
  const length = round(rearEnd - front);
  const offset = round(-(front + rearEnd) / 2);
  const bodyTop = body ? body.floor + cargoHeight(cargo) : 3.4;
  return {
    k, chassis: ch, cargo, r, axles, body, trailer, fifth, frameR,
    cabFront: CAB_FRONT, cabBack, boxF, front, rear: rearEnd, length, offset,
    halfW: round(1.25 * k), height: round(Math.max(3.4, bodyTop) * k),
  };
}
