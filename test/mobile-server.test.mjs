import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { gameServer } from '../mobile-server.mjs';

test('phone launcher serves only the standalone document', async (t) => {
  const html = Buffer.from('<title>電飾街道</title>'), server = gameServer(html);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const page = await fetch(base);
  assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(await page.text(), html.toString());
  const head = await fetch(base + '/dekotora.html', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal((await fetch(base + '/src/main.js')).status, 404);
  assert.equal((await fetch(base, { method: 'POST' })).status, 405);
});
