import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { readFile, readdir } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';

// files: extra static assets such as { '/audio/kaido-rock.mp3': Buffer } (the BGM next to the HTML)
export function gameServer(html, files = {}) {
  return createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return;
    }
    const path = req.url.split('?')[0];
    const asset = Object.hasOwn(files, path) ? files[path] : null;
    if (path !== '/' && path !== '/dekotora.html' && !asset) {
      res.writeHead(404).end(); return;
    }
    const body = asset || html;
    res.writeHead(200, {
      'Content-Type': asset ? 'audio/mpeg' : 'text/html; charset=utf-8', 'Content-Length': body.length,
      'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
}

async function start() {
  const html = await readFile(new URL('./dist/dekotora.html', import.meta.url));
  const files = {};
  const audioDir = new URL('./dist/audio/', import.meta.url);
  for (const name of (await readdir(audioDir).catch(() => [])).filter((n) => n.endsWith('.mp3'))) {
    files[`/audio/${name}`] = await readFile(new URL(name, audioDir));
  }
  const lan = Object.entries(networkInterfaces()).flatMap(([name, entries]) =>
    entries.filter(({ family, address, internal }) => !internal && family === 'IPv4' &&
      /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(address)).map(({ address }) => ({ name, address })));
  if (!lan.length) throw new Error('PCをスマホと同じ家庭内Wi-Fi（または有線LAN）に接続してください。');
  let index = 0;
  if (lan.length > 1) {
    lan.forEach(({ name, address }, i) => console.log(`${i + 1}: ${name} (${address})`));
    const input = createInterface({ input: process.stdin, output: process.stdout });
    try { index = Number(await input.question('スマホと同じ家庭内LANの番号を入力: ')) - 1; }
    finally { input.close(); }
    if (!Number.isInteger(index) || !lan[index]) throw new Error('番号が正しくありません。');
  }
  const host = lan[index].address;
  const server = gameServer(html, files);
  server.on('error', (error) => { console.error(`起動できません: ${error.message}`); process.exitCode = 1; });
  server.listen(8173, host, () => {
    console.log(`同じWi-Fiのスマホで開く: http://${host}:8173/\nゲームのHTMLとBGMだけを配信中。終了は Ctrl+C。`);
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  start().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
