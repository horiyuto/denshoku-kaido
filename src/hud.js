import { clamp } from './rng.js';
import { cargoLamps, formatBP, YEN_PER_BP, SPLITS } from './battle.js';
import { RADIO_TRACKS } from './radio.js';

const el = (tag, cls, parent, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  if (parent) parent.appendChild(e);
  return e;
};
export const fmtClock = (min) => {
  const m = ((Math.floor(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
export const yen = (n) => '¥' + Math.round(n).toLocaleString('ja-JP');

function gaugeFace(size, max, step, sub, red, label, unit, fmt = (v) => v) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const R = size / 2;
  const grd = g.createRadialGradient(R, R * 0.8, R * 0.1, R, R, R);
  grd.addColorStop(0, '#1c1e22'); grd.addColorStop(1, '#050506');
  g.fillStyle = grd; g.beginPath(); g.arc(R, R, R - 2, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#8a8f96'; g.lineWidth = 3; g.beginPath(); g.arc(R, R, R - 3, 0, Math.PI * 2); g.stroke();
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  const ang = (v) => a0 + (a1 - a0) * (v / max);
  if (red != null) {
    g.strokeStyle = '#d0201a'; g.lineWidth = size * 0.04;
    g.beginPath(); g.arc(R, R, R * 0.84, ang(red), ang(max)); g.stroke();
  }
  g.fillStyle = '#e8e6df'; g.strokeStyle = '#e8e6df';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `bold ${Math.round(size * 0.085)}px "Segoe UI", sans-serif`;
  for (let v = 0; v <= max + 1e-6; v += sub) {
    const a = ang(v), major = Math.abs(v / step - Math.round(v / step)) < 1e-6;
    const r0 = R * (major ? 0.74 : 0.8), r1 = R * 0.9;
    g.lineWidth = major ? 3 : 1.5;
    g.beginPath(); g.moveTo(R + Math.cos(a) * r0, R + Math.sin(a) * r0); g.lineTo(R + Math.cos(a) * r1, R + Math.sin(a) * r1); g.stroke();
    if (major) g.fillText(fmt(v), R + Math.cos(a) * R * 0.6, R + Math.sin(a) * R * 0.6);
  }
  g.font = `${Math.round(size * 0.07)}px "Yu Gothic", "Meiryo", sans-serif`;
  g.fillStyle = '#9aa0a8';
  g.fillText(label, R, R * 0.62);
  g.fillText(unit, R, R * 1.5);
  return { c, ang };
}

export class HUD {
  constructor(root) {
    this.root = root;
    this.compact = matchMedia('(any-pointer: coarse), (max-width: 640px), (max-height: 500px)');
    root.innerHTML = '';
    // 左上：時計・行き先
    const tl = el('div', 'hud-tl', root);
    this.clock = el('div', 'hud-clock', tl, '00:00');
    this.dest = el('div', 'hud-dest', tl);
    this.deadline = el('div', 'hud-deadline', tl);
    this.cargoEl = el('div', 'hud-cargo', tl);
    // 上中央：進捗
    const top = el('div', 'hud-progress', root);
    this.progBar = el('div', 'bar', top);
    this.progTicks = el('div', 'ticks', this.progBar);
    this.splitMarks = SPLITS.map((p) => {
      const mark = el('div', 'split', this.progBar);
      mark.style.left = `${p * 100}%`;
      return mark;
    });
    this.progMe = el('div', 'me', this.progBar);
    this.progRival = el('div', 'rival', this.progBar);
    this.rivalInfo = el('div', 'hud-rival', top);
    // ミラー枠
    this.mirror = el('div', 'hud-mirror', root);
    // 右上：区間・制限
    const tr = el('div', 'hud-tr', root);
    this.limitSign = el('div', 'limit-sign', tr, '50');
    this.zoneEl = el('div', 'hud-zone', tr);
    this.moneyEl = el('div', 'hud-money', tr);
    // 左下：状態
    const bl = el('div', 'hud-bl', root);
    const bar = (label) => {
      const w = el('div', 'stat', bl);
      el('span', 'lbl', w, label);
      const b = el('div', 'sbar', w);
      const f = el('div', 'fill', b);
      const v = el('span', 'val', w);
      return { f, v, w };
    };
    this.bBrake = bar('ブレーキ温度');
    this.bCargo = bar('荷物');
    this.bDamage = bar('車体');
    this.battleCargo = el('div', 'battle-cargo', bl);
    this.battleSignal = el('div', 'battle-signal', bl);
    this.lamps = el('div', 'lamps', bl);
    this.lExh = el('span', 'lamp', this.lamps, '排気ブレーキ');
    this.lLim = el('span', 'lamp', this.lamps, 'リミッター');
    this.lHi = el('span', 'lamp blue', this.lamps, 'ハイビーム');
    this.lDeco = el('span', 'lamp green', this.lamps, '電飾');
    this.lRadio = el('span', 'lamp hud-radio', this.lamps, 'ラジオ');
    this.lAuto = el('span', 'lamp green', this.lamps, 'オート操舵');
    // 右下：メーター
    const br = el('div', 'hud-br', root);
    this.tachoF = gaugeFace(220, 3000, 500, 100, 2300, '回転計', 'x1000 rpm', (v) => v / 1000);
    this.speedF = gaugeFace(260, 120, 20, 5, null, '速度計', 'km/h');
    this.battleSpeedF = gaugeFace(260, 160, 20, 5, null, '速度計', 'km/h');
    this.tacho = el('canvas', 'gauge tacho', br); this.tacho.width = this.tacho.height = 220;
    const sp = el('div', 'speedwrap', br);
    this.speed = el('canvas', 'gauge speed', sp); this.speed.width = this.speed.height = 260;
    this.digital = el('div', 'digital', sp);
    this.gearEl = el('div', 'gear', br);
    this.modeEl = el('div', 'gearmode', this.gearEl);
    this.gearNum = el('div', 'gearnum', this.gearEl);
    // 中央メッセージ
    this.center = el('div', 'hud-center', root);
    this.warn = el('div', 'hud-warn', root);
    this.raceBanner = el('div', 'hud-race', root);
    this.raceBanner.setAttribute('role', 'status');
    this.raceTitle = el('strong', '', this.raceBanner);
    this.raceDetail = el('small', '', this.raceBanner);
    // 無線
    this.cbBox = el('div', 'hud-cb', root);
    this.cbWho = el('div', 'who', this.cbBox);
    this.cbText = el('div', 'text', this.cbBox);
    this.cbQueue = []; this.cbT = 0; this.cbFull = ''; this.cbPos = 0;
    this.msgT = 0; this.zoneT = 0;
    this.visible = false;
    this.show(false);
  }

  show(b) { this.visible = b; this.root.style.display = b ? 'block' : 'none'; }

  setup({ stage, cargo, rival, road, deadline, money }) {
    this.stage = stage; this.road = road; this.deadlineMin = deadline;
    this.classic = !!stage.classic;
    this.root.classList.toggle('delivery-hud', !this.classic);
    this.root.classList.remove('drafting');
    this.root.removeAttribute('data-signal');
    for (const e of [this.bBrake.w, this.bDamage.w, this.bCargo.w, this.limitSign, this.lLim]) e.style.display = this.classic ? 'none' : '';
    for (const e of [this.battleCargo, this.battleSignal]) e.style.display = this.classic ? '' : 'none';
    this.battleSignal.textContent = '';
    this.deadline.classList.remove('late');
    this.dest.textContent = `${stage.road}　${stage.from} → ${stage.to}`;
    this.cargoEl.textContent = `積荷：${cargo.name}（${(cargo.mass / 1000).toFixed(1)}t）`;
    this.deadline.textContent = this.classic ? '先着勝負' : `到着期限 ${fmtClock(deadline)}`;
    this.progTicks.innerHTML = '';
    stage.towns.forEach((t, i) => {
      const p = (i + 1) / stage.towns.length;
      const d = el('div', 'tick', this.progTicks);
      d.style.left = p * 100 + '%';
      el('span', '', d, t);
    });
    this.progRival.style.display = rival ? 'block' : 'none';
    this.rivalInfo.style.display = rival ? 'block' : 'none';
    this.rivalName = rival ? rival.def.name : '';
    this.cbQueue = []; this.cbT = 0; this.cbBox.classList.remove('on');
    this.msgT = 0; this.center.textContent = ''; this.center.className = 'hud-center'; this.warn.textContent = '';
    this.clearRaceCue();
    this.moneyEl.textContent = this.classic ? formatBP(Math.floor(money / YEN_PER_BP)) : yen(money);
  }

  message(text, dur = 2.5, cls = '') {
    this.center.innerHTML = text;
    this.center.className = 'hud-center on ' + cls;
    this.msgT = dur;
  }

  setRadio(track, muted) {
    this.lRadio.textContent = `M ラジオ：${RADIO_TRACKS[track].label}${muted ? '（消音）' : ''}`;
    this.lRadio.classList.toggle('on', track !== 'off' && !muted);
  }

  raceCue(title, detail, kind) {
    this.raceBanner.className = `hud-race on ${kind}`;
    this.raceTitle.textContent = title;
    this.raceDetail.textContent = detail;
    this.raceT = 2;
  }

  clearRaceCue() {
    this.raceBanner.className = 'hud-race';
    this.raceTitle.textContent = this.raceDetail.textContent = '';
    this.raceT = 0;
  }

  cb(who, text) {
    this.cbQueue.push({ who, text });
  }

  zone(label, limit) {
    this.zoneEl.textContent = label;
    this.limitSign.textContent = limit;
    this.zoneEl.classList.add('flash');
    this.zoneT = 3;
  }

  setMirror(rect) {
    if (!rect) { this.mirror.style.display = 'none'; return; }
    Object.assign(this.mirror.style, { display: 'block', left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' });
  }

  _gauge(cv, face, val, max) {
    const g = cv.getContext('2d');
    const S = cv.width, R = S / 2;
    g.clearRect(0, 0, S, S);
    g.drawImage(face.c, 0, 0);
    const a = face.ang(clamp(val, 0, max));
    g.save();
    g.translate(R, R); g.rotate(a);
    g.shadowColor = 'rgba(255,120,20,0.9)'; g.shadowBlur = 8;
    g.fillStyle = '#ff6a12';
    g.beginPath(); g.moveTo(-R * 0.12, -3); g.lineTo(R * 0.86, -1); g.lineTo(R * 0.86, 1); g.lineTo(-R * 0.12, 3); g.fill();
    g.restore();
    g.fillStyle = '#222'; g.beginPath(); g.arc(R, R, S * 0.05, 0, Math.PI * 2); g.fill();
  }

  update(dt, st) {
    if (!this.visible) return;
    if (!this.compact.matches) {
      this._gauge(this.tacho, this.tachoF, st.rpm, 3000);
      this._gauge(this.speed, this.classic ? this.battleSpeedF : this.speedF, st.kmh, this.classic ? 160 : 120);
    }
    this.digital.textContent = Math.round(st.kmh);
    this.gearNum.textContent = st.gear;
    this.modeEl.textContent = st.auto ? 'AT' : 'MT';
    if (this.classic) {
      const sec = Math.ceil(st.raceLeft), lamps = cargoLamps(st.cargo);
      this.clock.textContent = `残り ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
      this.root.classList.toggle('drafting', st.draft);
      this.root.dataset.signal = st.signal;
      this.splitMarks.forEach((mark, i) => {
        mark.className = 'split' + (i < st.splits.length ? st.splits[i] ? ' won' : ' lost' : '');
      });
      this.deadline.textContent = st.draft ? 'スリップストリーム ↑' : `区間先着　${st.splits.filter(Boolean).length} / ${SPLITS.length}`;
      this.battleCargo.textContent = `積荷　${'●'.repeat(lamps)}${'○'.repeat(5 - lamps)}`;
      this.battleCargo.setAttribute('aria-label', `積荷 ${lamps} / 5`);
      this.battleSignal.textContent = st.signal ? `${st.signal < 0 ? '◀ 左' : '右 ▶'} もう一度で移動` : st.autoSteer ? '左右２回で車線変更' : '手動ハンドル';
    } else {
      this.clock.textContent = fmtClock(st.clock);
      const late = st.clock > this.deadlineMin;
      this.deadline.classList.toggle('late', late);
      const left = this.deadlineMin - st.clock;
      this.deadline.textContent = `到着期限 ${fmtClock(this.deadlineMin)}  ${late ? '遅刻 ' + Math.ceil(-left) + '分' : 'あと' + Math.floor(left / 60) + '時間' + Math.floor(left % 60) + '分'}`;
    }
    this.dest.dataset.km = '';
    this.dest.textContent = `${this.stage.road}　${this.stage.to}まで ${Math.max(0, st.remainKm).toFixed(0)}km`;
    this.progMe.style.left = clamp(st.progress, 0, 1) * 100 + '%';
    if (st.rivalProgress != null) {
      this.progRival.style.left = clamp(st.rivalProgress, 0, 1) * 100 + '%';
      const g = st.rivalGap;
      this.rivalInfo.innerHTML = `<b>${this.rivalName}</b> ${g > 0 ? `<span class="ahead">先行 ${Math.round(g)}m</span>` : `<span class="behind">後方 ${Math.round(-g)}m</span>`}`;
    }
    const bt = st.brakeTemp;
    this.bBrake.f.style.width = clamp(bt / 700, 0, 1) * 100 + '%';
    this.bBrake.f.style.background = bt > 450 ? '#ff3020' : bt > 300 ? '#ffa020' : '#3cc070';
    this.bBrake.v.textContent = Math.round(bt) + '℃';
    this.bCargo.f.style.width = st.cargo + '%';
    this.bCargo.f.style.background = st.cargo < 40 ? '#ff3020' : st.cargo < 70 ? '#ffa020' : '#3cc070';
    this.bCargo.v.textContent = Math.round(st.cargo) + '%';
    this.bCargo.w.classList.toggle('hit', st.cargoStress > 0.3);
    this.bDamage.f.style.width = (100 - st.damage) + '%';
    this.bDamage.f.style.background = st.damage > 60 ? '#ff3020' : st.damage > 30 ? '#ffa020' : '#3cc070';
    this.bDamage.v.textContent = Math.round(100 - st.damage) + '%';
    this.lExh.classList.toggle('on', st.exhaust);
    this.lLim.classList.toggle('on', st.limiter);
    this.lHi.classList.toggle('on', st.highBeam);
    this.lDeco.classList.toggle('on', st.deco);
    this.lAuto.classList.toggle('on', !!st.autoSteer);
    this.moneyEl.textContent = this.classic ? formatBP(Math.floor(st.money / YEN_PER_BP)) : yen(st.money);
    // 警告
    let w = '';
    if (st.rollRisk > 0.85) w = '⚠ 横転注意！';
    else if (st.brakeTemp > 450) w = '⚠ ブレーキがフェードしています';
    else if (st.wrongWay) w = '⚠ 対向車線を走行中';
    else if (!this.classic && st.over > 15) w = `速度超過 ${Math.round(st.over)}km/h`;
    this.warn.textContent = w;
    this.warn.className = 'hud-warn' + (w ? ' on' : '') + (st.rollRisk > 0.85 || st.brakeTemp > 450 ? ' red' : '');
    if (this.msgT > 0) { this.msgT -= dt; if (this.msgT <= 0) this.center.classList.remove('on'); }
    if (this.raceT > 0) { this.raceT -= dt; if (this.raceT <= 0) this.clearRaceCue(); }
    if (this.zoneT > 0) { this.zoneT -= dt; if (this.zoneT <= 0) this.zoneEl.classList.remove('flash'); }
    // 無線（1文字ずつ）
    if (this.cbT > 0) {
      this.cbT -= dt;
      if (this.cbPos < this.cbFull.length) {
        this.cbPos = Math.min(this.cbFull.length, this.cbPos + dt * 22);
        this.cbText.textContent = this.cbFull.slice(0, Math.floor(this.cbPos));
      }
      if (this.cbT <= 0) this.cbBox.classList.remove('on');
    } else if (this.cbQueue.length) {
      const m = this.cbQueue.shift();
      this.cbWho.textContent = '📻 ' + m.who;
      this.cbFull = m.text; this.cbPos = 0; this.cbText.textContent = '';
      this.cbT = 2.5 + m.text.length * 0.09;
      this.cbBox.classList.add('on');
      if (this.onCB) this.onCB();
    }
  }
}
