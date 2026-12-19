import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { gameServer } from '../mobile-server.mjs';

test('phone launcher serves only the standalone document and its BGM', async (t) => {
  const html = Buffer.from('<title>電飾街道</title>'), song = Buffer.from('ID3song');
  const server = gameServer(html, { '/audio/kaido-rock.mp3': song });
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
  const bgm = await fetch(base + '/audio/kaido-rock.mp3');
  assert.equal(bgm.headers.get('content-type'), 'audio/mpeg');
  assert.equal(Buffer.from(await bgm.arrayBuffer()).toString(), 'ID3song');
  assert.equal((await fetch(base + '/src/main.js')).status, 404);
  assert.equal((await fetch(base + '/audio/constructor')).status, 404);
  assert.equal((await fetch(base, { method: 'POST' })).status, 405);
});
