import { clamp } from './rng.js';
import { TruckPhysics, WB } from './physics.js';
import { LANE } from './road.js';
import { STAGES } from './data.js';

const highways = ['東北道', '東北道', '東北道', '東名高速', '名神高速', '山陽道', '山陽道・九州道'];
export const BATTLES = STAGES.map((stage, i) => ({
  ...stage, classic: true, road: highways[i],
  zones: stage.zones.map(([kind, length]) => [
    kind === 'town' || kind === 'mountain' ? 'bypass' : kind, length,
  ]),
  prize: 1200 + 200 * i,
}));

// Keep the existing save's wallet and shop prices, including when changing modes.
export const YEN_PER_BP = 100;
export const formatBP = (points) => `${points.toLocaleString('ja-JP')} BP`;
export const cargoLamps = (health) => clamp(Math.ceil(health / 20), 0, 5);
export const SPLITS = [0.25, 0.5, 0.75];
export const SPLIT_BP = 100;
export const battleAward = (prize, outcome, health, leads = 0) => outcome === 'win'
  ? Math.max(0, prize - (5 - cargoLamps(health)) * 200) + leads * SPLIT_BP : 0;

// Require a clear gap on both sides before another lead change can register.
export const raceLead = (wasAhead, gap) => wasAhead ? gap > -8 : gap >= 8;

export function signalTap(lane, signal, dir) {
  if (signal === -dir || lane + dir < 0 || lane + dir > 1) return { lane, signal: 0 };
  if (signal === dir) return { lane: lane + dir, signal: 0 };
  return { lane, signal: dir };
}

export function inDraft(truck, rival, cars) {
  if (truck.v < 8 || rival.v < 8 || Math.abs(truck.d - rival.d) > 1.2) return false;
  const gap = rival.s - truck.s;
  return gap >= 12 && gap <= 52 && !cars.some((c) =>
    c.dir > 0 && c.s > truck.s && c.s < rival.s && Math.abs(c.d - truck.d) < 1.8);
}

export function raceOutcome(line, p0, p1, r0, r1, health, timeLeft, dt) {
  if (health <= 0) return 'cargo';
  const cross = (a, b) => a >= line ? 0 : b >= line ? (line - a) / (b - a) : Infinity;
  const p = cross(p0, p1), r = cross(r0, r1);
  const end = dt > 0 ? clamp(timeLeft / dt, 0, 1) : 1;
  if (Math.min(p, r) <= end) return p <= r ? 'win' : 'rival';
  return timeLeft <= dt ? 'time' : null;
}

// Road-relative arcade motion: following a bend is free; choosing and leaving a lane costs speed.
export class BattleTruck extends TruckPhysics {
  reset(s, d) {
    super.reset(s, d);
    this.sideSpeed = 0;
  }

  step(dt, { throttle, brake, exhaust, hold, laneTarget, steer, draft, autoThrottle }) {
    if (dt <= 0) return;
    if (autoThrottle) throttle = hold || brake > 0 || exhaust ? 0 : 1;
    this.exhaustOn = exhaust && throttle < 0.05;
    const cap = draft ? 39 : 34;
    const drive = throttle * (0.55 + 3.3 * Math.max(0, 1 - this.v / cap));
    this.aLong = (this.v < cap ? drive : 0) - 0.35 - brake * 8 - (this.exhaustOn ? 2 : 0)
      - (this.v > cap ? 0.65 : 0);
    this.v = hold ? 0 : Math.max(0, this.v + this.aLong * dt);
    const rate = Math.min(this.v * 0.24, 3.8);
    const prev = clamp(this.sideSpeed, -rate, rate);
    let next;
    if (laneTarget == null) {
      const target = rate * steer, decay = Math.exp(-dt / 0.15);
      this.sideSpeed = target + (prev - target) * decay;
      next = this.d + target * dt + (prev - target) * 0.15 * (1 - decay);
    } else {
      // A critically damped spring carries lateral velocity through a change of target.
      // Its peak speed for one lane from rest is width * omega / e.
      const omega = Math.E * rate / (LANE.pass - LANE.travel);
      const error = this.d - laneTarget, c = prev + omega * error, decay = Math.exp(-omega * dt);
      this.sideSpeed = clamp((prev - omega * c * dt) * decay, -rate, rate);
      const offset = laneTarget + (error + c * dt) * decay - this.d;
      next = this.d + clamp(offset, -rate * dt, rate * dt);
    }
    this.d = clamp(next, LANE.travel - 1.45, LANE.pass + 0.25);
    const contact = next === this.d ? 0 : Math.sign(next - this.d);
    if (contact && contact !== this.contactSide && this.v > 2) {
      this.collide(-this.v * 0.09, 4);
      this.events.push({ type: 'impact', strength: 4, kind: 'rail', side: contact });
    }
    this.contactSide = contact;
    if (contact) this.sideSpeed = 0;
    this.psi = Math.atan2(this.sideSpeed, Math.max(1, this.v));
    this.s += this.v * Math.cos(this.psi) * dt;
    this.delta = Math.atan(WB * this.road.info(this.s, this._o || (this._o = {})).k) + this.psi * 0.5;
    this.roll = this.sideSpeed * 0.009;
    this.load = this.throttle = throttle;
    this.brakeIn = brake;
    this.gear = Math.min(6, Math.floor(this.v / 5));
    this.rpm = 650 + Math.min(1500, this.v / (this.gear + 1) * 270);
  }

  collide(dv, strength) {
    this.v = Math.max(0, this.v + dv);
    this.cargoHealth = Math.max(0, this.cargoHealth - Math.min(40, strength * 2));
  }
}
