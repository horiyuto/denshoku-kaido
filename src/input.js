const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const BLOCK = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

export class Input {
  constructor(controls) {
    this.controls = controls;
    this.radioButton = controls.querySelector('[data-code="KeyM"]');
    this.pointers = new Map();
    this.keys = new Set();
    this.pressed = new Set();
    this.laneTaps = [];
    this.throttle = 0; this.brake = 0; this.steer = 0;
    this.padPrev = []; this.padFlick = 0;
    this.active = false;
    window.addEventListener('keydown', (e) => {
      if (e.target && e.target.tagName === 'INPUT') return;
      if (!e.repeat && !this.keys.has(e.code)) this.press(e.code);
      this.keys.add(e.code);
      if (this.active && BLOCK.includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.clear());
    for (const b of controls.querySelectorAll('button[data-code]')) {
      b.addEventListener('pointerdown', (e) => {
        if (!this.active || e.button !== 0) return;
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        this.pointers.set(e.pointerId, b);
        b.classList.add('held');
        this.press(b.dataset.code);
      });
      const release = (e) => {
        if (this.pointers.get(e.pointerId) !== b) return;
        this.pointers.delete(e.pointerId);
        if (![...this.pointers.values()].includes(b)) b.classList.remove('held');
      };
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(type, release);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      b.addEventListener('click', (e) => {
        // Keyboard/assistive activation has no pointerdown. Never count a physical tap twice.
        if (this.active && e.detail === 0) this.press(b.dataset.code);
      });
    }
  }

  setRadio(label, state, next) {
    this.radioButton.lastElementChild.textContent = state;
    this.radioButton.setAttribute('aria-label', `ラジオ：${label}。次は${next}`);
    this.radioButton.classList.toggle('tuned', state !== 'OFF' && state !== '消音');
  }

  setDriving(on, settings) {
    this.clear();
    this.active = on;
    if (on) {
      const { classic, autoThrottle, auto } = settings;
      for (const b of this.controls.querySelectorAll('[data-mode]')) {
        b.hidden = !({ battle: classic, pedal: !classic || !autoThrottle, manual: !classic && !auto, delivery: !classic }[b.dataset.mode]);
      }
    }
    this.controls.hidden = !on;
  }
  press(code) {
    this.pressed.add(code);
    if (this.active && (code === 'ArrowLeft' || code === 'KeyA')) this.laneTaps.push(-1);
    if (this.active && (code === 'ArrowRight' || code === 'KeyD')) this.laneTaps.push(1);
  }
  clear() {
    for (const [id, b] of this.pointers) {
      b.classList.remove('held');
      if (b.hasPointerCapture(id)) b.releasePointerCapture(id);
    }
    this.pointers.clear();
    this.keys.clear(); this.pressed.clear(); this.laneTaps.length = 0;
    this.throttle = 0; this.brake = 0; this.steer = 0;
  }
  down(...c) {
    if (c.some((k) => this.keys.has(k))) return true;
    for (const b of this.pointers.values()) if (c.includes(b.dataset.code)) return true;
    return false;
  }
  hit(...c) { return c.some((k) => this.pressed.has(k)); }

  pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  poll(dt, classic = false) {
    const up = this.down('ArrowUp', 'KeyW') || this.hit('ArrowUp', 'KeyW'), dn = this.down('ArrowDown', 'KeyS') || this.hit('ArrowDown', 'KeyS');
    const L = this.down('ArrowLeft', 'KeyA'), R = this.down('ArrowRight', 'KeyD');
    this.throttle = approach(this.throttle, up ? 1 : 0, dt * (up ? 2.0 : 5));
    this.brake = approach(this.brake, dn ? 1 : 0, dt * (dn ? 2.6 : 6));
    const st = (R ? 1 : 0) - (L ? 1 : 0);
    if (st) {
      const rev = this.steer !== 0 && Math.sign(st) !== Math.sign(this.steer);
      this.steer = approach(this.steer, st, dt * (rev ? 5 : 1.6));
    } else this.steer = approach(this.steer, 0, dt * 3.2);

    const a = {
      throttle: this.throttle, brake: this.brake, steer: this.steer,
      exhaust: this.down('Space') || this.hit('Space'), horn: this.down('KeyH'), hornStart: this.hit('KeyH'),
      shiftUp: this.hit('KeyE'), shiftDown: this.hit('KeyQ'), at: this.hit('KeyT'),
      yankee: this.hit('KeyG'), high: this.hit('KeyF'), deco: this.hit('KeyL'),
      cam: this.hit('KeyC'), mirror: this.hit('KeyV'), radio: this.hit('KeyM'),
      tow: this.hit('KeyR'), pause: this.hit('Escape', 'KeyP'),
      laneTaps: this.laneTaps.splice(0), speaker: this.hit('KeyB'),
      laneL: this.hit('ArrowLeft', 'KeyA'), laneR: this.hit('ArrowRight', 'KeyD'), steerMode: this.hit('KeyK'),
    };
    const p = this.pad();
    if (p) {
      const val = (i) => (p.buttons[i] ? p.buttons[i].value : 0);
      const edge = (i) => !!(p.buttons[i] && p.buttons[i].pressed && !this.padPrev[i]);
      let x = p.axes[0] || 0;
      const flick = Math.abs(x) > 0.6 ? Math.sign(x) : 0;
      if (flick && flick !== this.padFlick) {
        if (flick < 0) a.laneL = true; else a.laneR = true;
        a.laneTaps.push(flick);
      }
      this.padFlick = Math.abs(x) < 0.3 ? 0 : flick || this.padFlick;
      x = Math.abs(x) < 0.1 ? 0 : (x - Math.sign(x) * 0.1) / 0.9;
      if (x) a.steer = Math.sign(x) * (0.55 * Math.abs(x) + 0.45 * x * x);
      if (classic) {
        if (edge(14)) a.laneTaps.push(-1);
        if (edge(15)) a.laneTaps.push(1);
        if (val(14) || val(15)) a.steer = val(15) - val(14);
        a.throttle = Math.max(a.throttle, val(0));
        a.brake = Math.max(a.brake, val(2));
        a.horn ||= val(5) > 0.5; a.hornStart ||= edge(5); a.speaker ||= edge(7);
        a.cam ||= edge(4); a.mirror ||= edge(1); a.pause ||= edge(9);
      } else {
        a.throttle = Math.max(a.throttle, val(7));
        a.brake = Math.max(a.brake, val(6));
        a.exhaust ||= val(0) > 0.5;
        a.horn ||= val(1) > 0.5; a.hornStart ||= edge(1);
        a.yankee ||= edge(2); a.cam ||= edge(3);
        a.shiftDown ||= edge(4); a.shiftUp ||= edge(5);
        a.mirror ||= edge(8); a.pause ||= edge(9); a.tow ||= edge(10);
        a.deco ||= edge(12); a.radio ||= edge(13); a.at ||= edge(14); a.high ||= edge(15);
      }
      this.padPrev = p.buttons.map((b) => b.pressed);
    }
    this.pressed.clear();
    return a;
  }
}
