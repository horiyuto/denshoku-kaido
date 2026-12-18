import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../src/input.js';

test('radio and two short lane taps survive held pedals without repeat or sticking on pause', (t) => {
  globalThis.window = new EventTarget();
  t.after(() => { delete globalThis.window; });
  const button = code => Object.assign(new EventTarget(), {
    dataset: { code }, classList: { add() {}, remove() {} },
    setPointerCapture() {}, hasPointerCapture: () => false,
  });
  const horn = button('KeyH'), right = button('ArrowRight'), brake = button('ArrowDown'), radio = button('KeyM');
  const input = new Input({
    querySelector: () => radio,
    querySelectorAll: (selector) => selector === '[data-mode]' ? [] : [horn, right, brake, radio],
  });
  input.pad = () => null;
  input.setDriving(true, { classic: true });
  const send = (b, type, id) => b.dispatchEvent(Object.assign(new Event(type), { button: 0, pointerId: id }));
  const tap = () => { send(right, 'pointerdown', 3); send(right, 'pointerup', 3); };
  send(horn, 'pointerdown', 1); send(brake, 'pointerdown', 2); tap(); tap();
  send(radio, 'pointerdown', 5); send(radio, 'pointerup', 5);
  radio.dispatchEvent(Object.assign(new Event('click'), { detail: 1 }));
  const a = input.poll(1/30, true);
  assert.deepEqual(a.laneTaps, [1,1]); assert.ok(a.horn && a.hornStart && a.brake > 0 && a.radio);
  const held = input.poll(1/30, true);
  assert.deepEqual(held.laneTaps, []); assert.ok(held.horn && !held.hornStart && !held.radio);
  send(horn, 'pointercancel', 1);
  assert.ok(!input.down('KeyH') && input.down('ArrowDown'));
  input.setDriving(false); input.setDriving(true, { classic: true });
  assert.equal(input.poll(1/30, true).brake, 0);
  send(horn, 'pointerdown', 4); send(horn, 'pointerup', 4);
  const short = input.poll(1/30, true);
  assert.ok(short.hornStart && !short.horn);
});
