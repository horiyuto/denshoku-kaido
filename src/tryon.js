import { PARTS, decoScore } from './data.js';

// Camera framing per part, in truck coordinates (front is -z, the garage shows the +x side).
// dir points from the part to the camera; size is the half extent to keep in view.
export const HOME_VIEW = { dist: 20, size: [7.5, 3.8] };
export const PART_VIEWS = {
  bumper: { target: [0, 0.95, -6.3], dir: [0.55, 0.3, -1], dist: 8, size: [3, 1.5] },
  sideBumper: { target: [0, 0.95, 0], dir: [1, 0.3, -0.25], dist: 9, size: [3.4, 1.4] },
  visor: { target: [0, 3.15, -6.1], dir: [0.5, 0.22, -1], dist: 7.5, size: [2.4, 1.3] },
  andon: { target: [0, 3.75, -5.5], dir: [0.5, 0.2, -1], dist: 7.5, size: [2.4, 1.3] },
  torii: { target: [0, 3.75, -3.6], dir: [0.85, 0.25, -1], dist: 9, size: [2.8, 1.7] },
  markers: { target: [0, 1.7, 1.2], dir: [1, 0.22, -0.3], dist: 15, size: [6.8, 2.6] },
  boxArt: { target: [0, 2.5, 1.2], dir: [1, 0.15, -0.15], dist: 15, size: [6.8, 2.2] },
  horn: { target: [0, 3.6, -4.7], dir: [1, 0.12, 0.25], dist: 5, size: [1.6, 0.9] },
  stack: { target: [0, 2.8, -3.7], dir: [1, 0.3, -0.7], dist: 9, size: [2.2, 2.2] },
  interior: { target: [0, 2.75, -5.7], dir: [0, 0.05, 1], dist: 1.75, size: [1.1, 0.6] },
  chrome: { target: [0, 0.9, -1.4], dir: [1, 0.3, -0.6], dist: 11, size: [4.8, 1.7] },
  rear: { target: [0, 1.9, 6], dir: [0.45, 0.25, 1], dist: 9, size: [2.6, 2.2] },
  mudflap: { target: [0, 0.8, 4.9], dir: [0.55, 0.2, 1], dist: 6.5, size: [1.8, 1] },
  paint: { target: [0, 2.2, -4.8], dir: [0.85, 0.3, -1], dist: 10, size: [3, 2] },
};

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
export function fitZoom(area, vw, vh, view, fov = 42) {
  const pxPerM = vh / (2 * view.dist * Math.tan((fov * Math.PI) / 360));
  const [sx, sy] = view.size;
  const z = Math.min(1, (0.92 * area.w * vw) / (2 * sx * pxPerM), (0.92 * area.h * vh) / (2 * sy * pxPerM));
  return Math.max(0.3, z);
}
