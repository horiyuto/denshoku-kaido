import * as esbuild from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs';

const watch = process.argv.includes('--watch');
const opts = {
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  outfile: 'dist/bundle.js',
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  legalComments: 'eof',
  logLevel: 'info',
};

// ダブルクリックで動く単一HTMLを作る
function inline() {
  const html = readFileSync('index.html', 'utf8');
  const js = readFileSync('dist/bundle.js', 'utf8').replace(/<\/script/gi, '<\\/script');
  const out = html.replace(/<!--BUNDLE-->[\s\S]*?<\/script>/, () => `<script>\n${js}\n</script>`);
  writeFileSync('dist/dekotora.html', out);
  console.log('dist/dekotora.html', (out.length / 1024 / 1024).toFixed(2) + ' MB');
}

mkdirSync('dist', { recursive: true });
// BGM recordings are loaded next to the HTML (dist/audio, and audio/ on GitHub Pages).
cpSync('audio', 'dist/audio', { recursive: true });
if (watch) {
  const ctx = await esbuild.context({ ...opts, plugins: [{ name: 'inline', setup(b) { b.onEnd((r) => { if (!r.errors.length) inline(); }); } }] });
  await ctx.watch();
} else {
  await esbuild.build(opts);
  inline();
}
