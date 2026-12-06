import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';

export function gameServer(html) {
  return createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return;
    }
    if (req.url !== '/' && req.url !== '/dekotora.html') {
      res.writeHead(404).end(); return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': html.length, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : html);
  });
}

async function start() {
  const html = await readFile(new URL('./dist/dekotora.html', import.meta.url));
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
  const server = gameServer(html);
  server.on('error', (error) => { console.error(`起動できません: ${error.message}`); process.exitCode = 1; });
  server.listen(8173, host, () => {
    console.log(`同じWi-Fiのスマホで開く: http://${host}:8173/\nゲームのHTMLだけを配信中。終了は Ctrl+C。`);
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  start().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
