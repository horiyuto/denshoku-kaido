import { PARTS, decoScore } from './data.js';
import { inertParts } from './vehicleSpec.js';

// Camera framing per part, in truck coordinates (front is -z, the garage shows the +x side).
// dir points from the part to the camera; size is the half extent to keep in view.
// Values are for the reference 12 m truck; `at` says which end they follow when the truck is another size
// (front: the bumper, cab: the cab front scaled with the cab, mid: the load bed stretched with the length, rear: the tail).
export const HOME_VIEW = { dist: 20, size: [8.0, 3.8] };
export const PART_VIEWS = {
  bumper: { at: 'front', target: [0, 0.95, -6.3], dir: [0.55, 0.3, -1], dist: 8, size: [3, 1.5] },
  sideBumper: { at: 'mid', target: [0, 0.95, 0], dir: [1, 0.3, -0.25], dist: 9, size: [3.4, 1.4] },
  visor: { at: 'cab', target: [0, 3.15, -6.1], dir: [0.5, 0.22, -1], dist: 7.5, size: [2.4, 1.3] },
  andon: { at: 'cab', target: [0, 3.7, -5.1], dir: [0.6, 0.3, -1], dist: 8, size: [2.6, 1.2] },
  torii: { at: 'cab', target: [0, 2.9, -3.5], dir: [1, 0.2, -0.8], dist: 9, size: [2.2, 1.9] },
  markers: { at: 'mid', target: [0, 1.7, 1.2], dir: [1, 0.22, -0.3], dist: 15, size: [6.8, 2.6] },
  boxArt: { at: 'mid', target: [0, 2.5, 1.2], dir: [1, 0.15, -0.15], dist: 15, size: [6.8, 2.2] },
  horn: { at: 'cab', target: [0, 3.8, -4.9], dir: [1, 0.3, 0.25], dist: 5.5, size: [1.6, 1.0] },
  stack: { at: 'cab', target: [0, 2.8, -3.7], dir: [1, 0.3, -0.7], dist: 9, size: [2.2, 2.2] },
  interior: { at: 'cab', target: [0, 2.75, -5.7], dir: [0, 0.05, 1], dist: 1.75, size: [1.1, 0.6] },
  chrome: { at: 'mid', target: [0, 0.9, -1.4], dir: [1, 0.3, -0.6], dist: 11, size: [4.8, 1.7] },
  rear: { at: 'rear', target: [0, 1.9, 6], dir: [0.45, 0.25, 1], dist: 9, size: [2.6, 2.2] },
  mudflap: { at: 'rear', target: [0, 0.8, 4.9], dir: [0.55, 0.2, 1], dist: 6.5, size: [1.8, 1] },
  paint: { at: 'cab', target: [0, 2.2, -4.8], dir: [0.85, 0.3, -1], dist: 10, size: [3, 2] },
  chassis: { at: 'mid', target: [0, 1.6, 0], dir: [1, 0.2, -0.2], dist: 20, size: [7.5, 2.6] },
  cab: { at: 'cab', target: [0, 2.2, -4.9], dir: [0.8, 0.25, -1], dist: 10, size: [2.8, 2.2] },
  cargo: { at: 'mid', target: [0, 2.2, 0.6], dir: [1, 0.35, 0.2], dist: 17, size: [6.8, 2.6] },
  bodyColor: { at: 'mid', target: [0, 2.3, 0.6], dir: [1, 0.2, -0.1], dist: 16, size: [6.8, 2.4] },
  livery: { at: 'cab', target: [0, 2.0, -4.9], dir: [1, 0.2, -0.75], dist: 9, size: [2.6, 1.9] },
  accent: { at: 'cab', target: [0, 2.0, -4.9], dir: [1, 0.2, -0.75], dist: 9, size: [2.6, 1.9] },
  grille: { at: 'cab', target: [0, 1.65, -6.0], dir: [0.35, 0.12, -1], dist: 6, size: [1.9, 1.2] },
  head: { at: 'cab', target: [0, 1.45, -6.0], dir: [0.45, 0.1, -1], dist: 6, size: [1.9, 1.0] },
  fog: { at: 'front', target: [0, 0.6, -6.3], dir: [0.5, 0.12, -1], dist: 6.5, size: [1.9, 0.9] },
  reefer: { at: 'cab', target: [0, 2.1, -2.1], dir: [1, 0.25, -0.45], dist: 12, size: [4.0, 2.2] },
  mirror: { at: 'cab', target: [0, 2.4, -5.9], dir: [0.5, 0.2, -1], dist: 8, size: [2.5, 1.4] },
  roof: { at: 'cab', target: [0, 3.6, -4.9], dir: [0.7, 0.7, -0.8], dist: 8.5, size: [2.4, 1.3] },
  frame: { at: 'cab', target: [0, 3.0, -3.4], dir: [1, 0.35, -0.35], dist: 9, size: [2.4, 2.0] },
  wheel: { at: 'front', target: [0, 0.7, -4.6], dir: [1, 0.15, -0.35], dist: 6.5, size: [2.0, 1.0] },
  under: { at: 'mid', target: [0, 0.8, -1.2], dir: [1, 0.12, -0.35], dist: 10, size: [4.4, 1.3] },
  load: { at: 'mid', target: [0, 2.0, 0.8], dir: [1, 0.55, 0.15], dist: 15, size: [6.2, 2.2] },
};
const REF = { front: -6.16, cab: -5.95, rear: 6.07, length: 12.23 };

// The part's view for a truck of the given size (dims from buildDecoTruck; without dims the reference truck).
export function partView(key, dims) {
  const v = PART_VIEWS[key];
  if (!v || !dims) return v;
  const k = dims.k, s = Math.max(0.45, dims.length / REF.length);
  let [x, y, z] = v.target, dist = v.dist, size = v.size;
  if (v.at === 'front' || v.at === 'cab') {
    const base = v.at === 'front' ? dims.front : dims.cabFront, ref = v.at === 'front' ? REF.front : REF.cab;
    z = base + (z - ref) * k; y *= k; dist *= Math.max(0.6, k); size = size.map((a) => a * Math.max(0.6, k));
  } else if (v.at === 'rear') {
    z = dims.rear + (z - REF.rear) * k; y *= k; dist *= Math.max(0.6, k); size = size.map((a) => a * Math.max(0.6, k));
  } else {
    z = dims.bodyMid + z * s; y *= k; dist *= Math.max(0.55, s); size = [size[0] * Math.max(0.55, s), size[1] * k];
  }
  return { ...v, target: [x, y, z], dist, size };
}

// The whole-truck view, sized to the truck so a light truck is not lost and a trailer still fits.
export function homeView(dims) {
  if (!dims) return HOME_VIEW;
  const s = Math.max(0.5, dims.length / REF.length);
  return { dist: HOME_VIEW.dist, size: [HOME_VIEW.size[0] * s, Math.max(2.2, HOME_VIEW.size[1] * (dims.height / 4))] };
}

export const partByKey = (key) => PARTS.find((p) => p.key === key);

// What buying option oi would change. Reads the save but never writes to it.
export function tryOnInfo(state, key, oi) {
  const part = partByKey(key);
  const option = part.options[oi];
  const config = { ...state.config, [key]: oi };
  const owned = (state.owned[key] || [0]).includes(oi);
  const equipped = (state.config[key] || 0) === oi;
  const price = owned ? 0 : option.price;
  const decoBefore = decoScore(state.config), decoAfter = decoScore(config);
  return {
    part, option, config, owned, equipped, price,
    affordable: state.money >= price,
    shortfall: Math.max(0, price - state.money),
    moneyAfter: state.money - price,
    decoBefore, decoAfter, decoGain: decoAfter - decoBefore,
  };
}

export const stepOption = (part, oi, dir) => (oi + dir + part.options.length) % part.options.length;

// Trying a whole sample truck: which parts differ from the player's truck, what the chosen ones cost,
// and the look with only the chosen parts swapped. pick is a Set of part keys (all differing parts when omitted).
// Parts the sample cannot show (the bed of a tractor head, box art on a flat bed, ...) are left as the player has them,
// so nothing invisible is charged for and the player's own bed is never taken off.
// Reads the save but never writes to it.
export function presetTryOn(state, cfg, pick) {
  const config = { ...state.config };
  const rows = [];
  const inert = inertParts(cfg);
  for (const part of PARTS) {
    const oi = cfg[part.key] || 0, cur = state.config[part.key] || 0;
    if (oi === cur || inert.has(part.key)) continue;
    const option = part.options[oi];
    const owned = (state.owned[part.key] || [0]).includes(oi);
    const on = pick ? pick.has(part.key) : true;
    if (on) config[part.key] = oi;
    rows.push({ key: part.key, part, option, oi, owned, price: owned ? 0 : option.price, on });
  }
  const price = rows.reduce((a, r) => a + (r.on ? r.price : 0), 0);
  const decoBefore = decoScore(state.config), decoAfter = decoScore(config);
  return {
    rows, config, price,
    chosen: rows.filter((r) => r.on).length,
    affordable: state.money >= price,
    shortfall: Math.max(0, price - state.money),
    moneyAfter: state.money - price,
    decoBefore, decoAfter, decoGain: decoAfter - decoBefore,
  };
}

// The largest screen strip not covered by the menu panel, as fractions of the viewport.
export function freeArea(vw, vh, rect) {
  const sides = [
    { x: rect.right, y: 0, w: vw - rect.right, h: vh },
    { x: 0, y: 0, w: rect.left, h: vh },
    { x: 0, y: 0, w: vw, h: rect.top },
    { x: 0, y: rect.bottom, w: vw, h: vh - rect.bottom },
  ].filter((a) => a.w > 0 && a.h > 0);
  if (!sides.length) return { x: 0, y: 0, w: 1, h: 1 };
  const a = sides.reduce((best, s) => (s.w * s.h > best.w * best.h ? s : best));
  return { x: a.x / vw, y: a.y / vh, w: a.w / vw, h: a.h / vh };
}

// Camera zoom that keeps the subject inside the free area at the view's reference distance.
export function fitZoom(area, vw, vh, view, fov = 42, max = 1) {
  const pxPerM = vh / (2 * view.dist * Math.tan((fov * Math.PI) / 360));
  const [sx, sy] = view.size;
  const z = Math.min(max, (0.92 * area.w * vw) / (2 * sx * pxPerM), (0.92 * area.h * vh) / (2 * sy * pxPerM));
  return Math.max(0.3, z);
}
