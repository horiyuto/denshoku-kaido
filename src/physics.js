import { clamp, lerp } from './rng.js';
import { RAIL } from './road.js';

export const GEARS = [7.0, 5.1, 3.7, 2.7, 1.95, 1.4, 1.0];
export const REV = 6.6, FINAL = 4.3, RW = 0.52, EFF = 0.9, WB = 6.9;
export const IDLE = 600, REDLINE = 2300, CUT = 2450, LIMITER_KMH = 90;
const G = 9.81;
const TQ = [[300, 500], [500, 900], [800, 1400], [1000, 1765], [1400, 1765], [1800, 1650], [2200, 1450], [2450, 1100], [2600, 0]];
export function torqueAt(rpm) {
  if (rpm <= TQ[0][0]) return TQ[0][1];
  for (let i = 1; i < TQ.length; i++) {
    if (rpm <= TQ[i][0]) {
      const [r0, t0] = TQ[i - 1], [r1, t1] = TQ[i];
      return lerp(t0, t1, (rpm - r0) / (r1 - r0));
    }
  }
  return 0;
}
const RPM_PER_MS = 60 / (2 * Math.PI * RW);

export class TruckPhysics {
  constructor(road, cargo, { auto = true } = {}) {
    this.road = road;
    this.cargo = cargo;
    this.mass = 11500 + cargo.mass;
    this.hcg = 1.15 + 0.9 * (cargo.mass / 12000);
    this.aRoll = (0.95 / this.hcg) * G * 0.85;
    this.auto = auto;
    this.mu = road.wet ? 0.55 : 0.8;
    this.events = [];
    this.damage = 0;
    this.cargoHealth = 100;
    this.fuel = 0;
    // Half length and width of the body for guard-rail contact (set from the built truck; a 12 m truck by default)
    this.halfLen = 6.0; this.halfW = 1.25;
    this.reset(20, -5.25);
  }

  reset(s, d) {
    this.s = s; this.d = d; this.psi = 0; this.v = 0; this.omega = 0; this.delta = 0;
    this.rpm = IDLE; this.gear = 0; this.shiftT = 0; this.nextGear = 0;
    this.brakeTemp = 40; this.boost = 0; this.exhaustOn = false;
    this.aLat = 0; this.aLong = 0; this.roll = 0; this.pitch = 0;
    this.rollRisk = 0; this.rollT = 0; this.rolled = false; this.rollAnim = 0;
    this.slide = 0; this.scrape = 0; this.limiter = false;
    this.brakeHold = 0; this.atTimer = 0; this.purgeT = 20 + Math.random() * 30;
    this.load = 0; this.throttle = 0; this.brakeIn = 0; this.lastV = 0;
    this.contactSide = 0;
  }

  get kmh() { return this.v * 3.6; }
  get ratio() { return this.gear < 0 ? REV : GEARS[this.gear]; }
  get gearLabel() { return this.shiftT > 0 ? 'N' : this.gear < 0 ? 'R' : String(this.gear + 1); }
  get fade() { return this.brakeTemp < 350 ? 1 : lerp(1, 0.4, clamp((this.brakeTemp - 350) / 350, 0, 1)); }

  shift(dir) {
    if (this.rolled) return;
    if (this.gear < 0) { if (dir > 0 && Math.abs(this.v) < 1) this._doShift(0); return; }
    const ng = this.gear + dir;
    if (ng < 0) { if (Math.abs(this.v) < 0.8) this._doShift(-1); return; }
    if (ng > 6) return;
    const r = Math.abs(this.v) * RPM_PER_MS * GEARS[ng] * FINAL;
    if (dir < 0 && r > 2550) { this.events.push({ type: 'grind' }); return; }
    this._doShift(ng);
  }

  _doShift(g) {
    if (g === this.gear && this.shiftT <= 0) return;
    this.nextGear = g;
    this.shiftT = this.auto ? 0.7 : 0.5;
    if (this.boost > 0.45) this.events.push({ type: 'blowoff', amount: this.boost });
    this.events.push({ type: 'shift' });
  }

  step(dtFull, inp) {
    const n = Math.max(1, Math.ceil(dtFull / (1 / 120)));
    const dt = dtFull / n;
    for (let i = 0; i < n; i++) this._sub(dt, inp);
  }

  _sub(dt, inp) {
    const road = this.road;
    const o = road.info(this.s, this._o || (this._o = {}));
    const m = this.mass;
    const av = Math.abs(this.v);

    if (this.rolled) {
      this.rollAnim = Math.min(1, this.rollAnim + dt * 0.9);
      this.v *= Math.max(0, 1 - dt * 1.6);
      const ds = this.v * Math.cos(this.psi) * dt;
      this.s += ds; this.d += this.v * Math.sin(this.psi) * dt;
      this.d = clamp(this.d, -RAIL + 1.5, RAIL - 1.5);
      this.rpm = lerp(this.rpm, 0, dt * 2);
      return;
    }

    let throttle = clamp(inp.throttle || 0, 0, 1);
    let brake = clamp(inp.brake || 0, 0, 1);
    // 停止中にブレーキを押し続けるとバック
    if (!inp.hold && av < 0.4 && brake > 0.5 && throttle < 0.05 && this.gear >= 0) {
      this.brakeHold += dt;
      if (this.brakeHold > 0.6 && this.v > -0.1) { this.gear = -1; this.shiftT = 0.25; this.nextGear = -1; this.events.push({ type: 'reverse' }); this.brakeHold = 0; }
    } else this.brakeHold = 0;
    if (this.gear < 0) {
      if (throttle > 0.05 && this.v > -0.6) { this.gear = 0; this.nextGear = 0; this.shiftT = 0.3; }
      else { const t = throttle; throttle = brake; brake = t; }
    }
    this.throttle = throttle; this.brakeIn = brake;

    // ---- 変速 ----
    if (this.shiftT > 0) {
      this.shiftT -= dt;
      if (this.shiftT <= 0) this.gear = this.nextGear;
    } else if (this.auto && this.gear >= 0) {
      this.atTimer -= dt;
      const up = throttle > 0.35 ? 1900 : 1500;
      const down = inp.exhaust ? 1250 : 1000;
      if (this.atTimer <= 0) {
        const wr = av * RPM_PER_MS * GEARS[this.gear] * FINAL;
        if (this.rpm > up && this.gear < 6 && throttle > 0.05) { this._doShift(this.gear + 1); this.atTimer = 1.2; }
        else if (wr < down && this.gear > 0) {
          const r = av * RPM_PER_MS * GEARS[this.gear - 1] * FINAL;
          if (r < 2150) { this._doShift(this.gear - 1); this.atTimer = wr < IDLE * 0.8 ? 0.35 : 1.0; }
        } else if (throttle > 0.9 && this.gear > 0 && wr < 1250) {
          const r = av * RPM_PER_MS * GEARS[this.gear - 1] * FINAL;
          if (r < 1900) { this._doShift(this.gear - 1); this.atTimer = 1.5; }
        }
      }
    }

    // ---- エンジン ----
    const shifting = this.shiftT > 0;
    const ratio = GEARS[Math.max(0, this.gear)] * (this.gear < 0 ? REV / GEARS[0] : 1);
    const rpmWheel = av * RPM_PER_MS * ratio * FINAL;
    let driveF = 0, engineT = 0;
    const kmh = av * 3.6;
    const limit = clamp((LIMITER_KMH + 2 - kmh) / 3, 0, 1);
    this.limiter = limit < 0.95 && throttle > 0.3;
    const thr = throttle * limit;
    this.exhaustOn = !!inp.exhaust && thr < 0.05 && !shifting && this.gear >= 0 && rpmWheel > IDLE * 0.9;
    if (shifting) {
      const target = Math.max(IDLE, av * RPM_PER_MS * GEARS[Math.max(0, this.nextGear)] * FINAL);
      this.rpm = lerp(this.rpm, thr > 0.1 ? target + 100 : Math.max(IDLE, target), Math.min(1, dt * 5));
    } else if (rpmWheel < IDLE) {
      // 半クラッチ
      const tgt = IDLE + thr * 750;
      this.rpm = lerp(this.rpm, tgt, Math.min(1, dt * 4));
      const cap = this.gear <= 1 ? 1 : this.gear === 2 ? 0.6 : 0.3;
      engineT = thr * torqueAt(this.rpm) * (0.55 + 0.45 * this.boost) * cap;
      if (thr > 0.05) this.clutchHeat = (this.clutchHeat || 0) + dt * (1 - cap);
    } else {
      this.rpm = rpmWheel;
      if (this.rpm > CUT) engineT = -(80 + 0.1 * this.rpm);
      else engineT = thr * torqueAt(this.rpm) * (0.55 + 0.45 * this.boost) - (1 - thr) * (80 + 0.1 * this.rpm);
      if (this.exhaustOn) engineT -= 720 * clamp(this.rpm / 2000, 0.45, 1.15);
    }
    if (!shifting) {
      const dir = this.gear < 0 ? -1 : 1;
      driveF = (engineT * ratio * FINAL * EFF) / RW * dir;
      if (rpmWheel < IDLE && engineT < 0) driveF = 0;
    }
    this.load = clamp(thr * (shifting ? 0 : 1), 0, 1);
    const boostT = thr * clamp((this.rpm - 850) / 700, 0, 1) * (shifting ? 0 : 1);
    const prevBoost = this.boost;
    this.boost = lerp(this.boost, boostT, Math.min(1, dt * (boostT > this.boost ? 1.1 : 3.5)));
    if (prevBoost > 0.55 && boostT < 0.1 && throttle < 0.1 && !this._bo) { this.events.push({ type: 'blowoff', amount: prevBoost }); this._bo = true; }
    if (boostT > 0.3) this._bo = false;

    // 燃料 (L)
    const power = Math.max(0, thr * torqueAt(this.rpm) * this.rpm * 2 * Math.PI / 60) + 4000;
    this.fuel += (power / (0.38 * 35.8e6)) * dt;

    // ---- 縦方向 ----
    const sgn = this.v > 0.05 ? 1 : this.v < -0.05 ? -1 : 0;
    const muG = this.mu * G;
    let brakeA = brake * (this.road.wet ? 5.2 : 6.5) * this.fade;
    brakeA = Math.min(brakeA, muG * 0.9);
    const brakeF = brakeA * m;
    const rollF = 0.0065 * m * G;
    const aero = 0.5 * 1.2 * 0.75 * 9.5 * this.v * this.v;
    const gradeF = m * G * o.grade / Math.sqrt(1 + o.grade * o.grade);
    let F = driveF - gradeF;
    let a;
    if (sgn === 0) {
      // 静止中：駆動・勾配が静止摩擦を超えない限り止まっている
      const resist = brakeF + rollF;
      if (Math.abs(F) <= resist) { a = 0; this.v = 0; }
      else a = (F - Math.sign(F) * resist) / m;
    } else {
      a = (F - sgn * (brakeF + rollF + aero)) / m;
      const nv = this.v + a * dt;
      if (Math.sign(nv) !== sgn && brake > 0.05) { a = -this.v / dt; }
    }
    // 摩擦円で駆動・制動を制限
    a = clamp(a, -muG, muG);
    this.v += a * dt;
    if (this.scrape > 0) this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), 0.22 * G * dt);
    if (Math.abs(this.v) > 2) this.moving = true;
    else if (this.moving && Math.abs(this.v) < 0.05) { this.moving = false; this.events.push({ type: 'air' }); }
    this.aLong = lerp(this.aLong, a, Math.min(1, dt * 6));

    // ブレーキ温度
    const heat = brakeF * Math.abs(this.v) / 40000;
    const cool = (this.brakeTemp - 30) * (0.0035 + 0.00035 * Math.abs(this.v));
    this.brakeTemp += (heat - cool) * dt;
    if (this.brakeTemp > 420 && Math.random() < dt * 0.6) this.events.push({ type: 'fade' });

    // エアドライヤーの排気音
    this.purgeT -= dt;
    if (this.purgeT < 0) { this.purgeT = 30 + Math.random() * 40; if (Math.abs(this.v) < 3) this.events.push({ type: 'air', soft: true }); }

    // ---- 操舵・横方向 ----
    const v = this.v, avn = Math.abs(v);
    const dMax = 0.62 / (1 + (avn / 9) ** 2);
    const tgt = clamp(inp.steer || 0, -1, 1) * dMax;
    const rate = 1.4;
    this.delta += clamp(tgt - this.delta, -rate * dt, rate * dt);
    let omegaT = (v * Math.tan(this.delta)) / (WB * (1 + 0.0018 * v * v));
    const latCap = Math.sqrt(Math.max(0.1, (muG * 0.95) ** 2 - this.aLong ** 2));
    let slide = 0;
    if (Math.abs(v * omegaT) > latCap && avn > 0.5) {
      slide = Math.abs(v * omegaT) / latCap - 1;
      omegaT = Math.sign(omegaT) * latCap / avn;
    }
    this.slide = lerp(this.slide, Math.min(1, slide * 2 + (brakeA > muG * 0.85 && avn > 3 ? 0.5 : 0)), Math.min(1, dt * 8));
    this.omega = lerp(this.omega, omegaT, Math.min(1, dt / 0.16));
    // 路面に対して実際に車体が受ける横加速度（道路の曲率を含む）
    this.aLat = lerp(this.aLat, v * this.omega, Math.min(1, dt * 7));

    const denom = Math.max(0.2, 1 - o.k * this.d);
    const sdot = (v * Math.cos(this.psi)) / denom;
    this.s += sdot * dt;
    this.d += v * Math.sin(this.psi) * dt;
    this.psi += (this.omega - o.k * sdot) * dt;
    this.psi = clamp(this.psi, -1.3, 1.3);
    this.sdot = sdot;

    // ---- 横転 ----
    this.rollRisk = Math.abs(this.aLat) / this.aRoll;
    if (this.rollRisk > 1) this.rollT += dt; else this.rollT = Math.max(0, this.rollT - dt * 2);
    if (this.rollT > 0.35 && avn > 5) {
      this.rolled = true;
      this.rollDir = Math.sign(this.aLat) || 1;
      this.events.push({ type: 'rollover' });
    }
    const rollT = clamp(this.aLat * this.hcg * 0.0075, -0.09, 0.09) + Math.sign(this.aLat) * Math.max(0, this.rollRisk - 0.95) * 0.35;
    this.roll = lerp(this.roll, rollT, Math.min(1, dt * 5));
    this.pitch = lerp(this.pitch, clamp(this.aLong * 0.005, -0.03, 0.03), Math.min(1, dt * 4));

    // ---- 荷物のダメージ ----
    const fr = this.cargo.fragile;
    const al = Math.abs(this.aLat), ag = Math.abs(this.aLong);
    let cd = 0;
    if (al > 2.6) cd += (al - 2.6) * 1.3;
    if (ag > 3.4) cd += (ag - 3.4) * 1.1;
    this.cargoHealth = Math.max(0, this.cargoHealth - cd * fr * dt);
    this.cargoStress = cd * fr;

    // ---- ガードレール ----
    const ext = this.halfLen * Math.abs(Math.sin(this.psi)) + this.halfW * Math.cos(this.psi);
    const lim = RAIL - 0.15;
    this.scrape = Math.max(0, this.scrape - dt * 3);
    this.contactSide = 0;
    for (const side of [-1, 1]) {
      const over = side * this.d + ext - lim;
      if (over > 0) {
        this.d -= side * over;
        const vInto = v * Math.sin(this.psi) * side;
        if (vInto > 0.3) {
          const imp = vInto;
          this.damage = Math.min(100, this.damage + imp * imp * 0.35);
          this.cargoHealth = Math.max(0, this.cargoHealth - imp * imp * 0.5 * fr);
          this.v *= 1 - clamp(0.12 * imp, 0, 0.6);
          this.events.push({ type: 'impact', strength: imp, side, kind: 'rail' });
        }
        this.psi *= Math.max(0, 1 - dt * 6);
        if (side * this.psi > 0) this.psi -= side * Math.min(side * this.psi, dt * 0.8);
        if (avn > 1.5) { this.scrape = 1; this.contactSide = side; }
      }
    }
  }

  collide(dv, strength) {
    this.v += dv;
    const s2 = strength * strength;
    this.damage = Math.min(100, this.damage + s2 * 0.25);
    this.cargoHealth = Math.max(0, this.cargoHealth - s2 * 0.35 * this.cargo.fragile);
  }
}
