// Open a bake page in headless Chrome; files are served from disk via request interception (no server)
const puppeteer = require('/home/user/br/node_modules/puppeteer-core');
const fs = require('fs'), path = require('path');
const MAP = { '/three/': '/home/claude/holdem-night/node_modules/three/', '/dz/': '/home/user/dz/', '/repo/': '/home/claude/holdem-night/client/' };
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.task': 'application/octet-stream', '.wasm': 'application/wasm' };
async function open(pagePath, { w = 1024, h = 1024 } = {}) {
  const b = await puppeteer.launch({ executablePath: '/home/user/br/shell/chrome-headless-shell-linux64/chrome-headless-shell', headless: 'shell',
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], defaultViewport: { width: w, height: h }, protocolTimeout: 900000 });
  const p = await b.newPage();
  p.on('console', m => console.log('page:', m.text().slice(0, 300)));
  p.on('pageerror', e => console.log('pageerror:', e.message));
  await p.setRequestInterception(true);
  p.on('request', r => {
    const u = new URL(r.url());
    if (u.hostname !== 'bake.local') return r.abort();
    const pn = decodeURIComponent(u.pathname), k = Object.keys(MAP).find(k => pn.startsWith(k));
    if (!k) return r.respond({ status: 404, body: '' });
    const f = path.join(MAP[k], pn.slice(k.length));
    try { r.respond({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: MIME[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) }); } catch (e) { r.respond({ status: 404, body: '' }); }
  });
  await p.goto('http://bake.local' + pagePath, { waitUntil: 'load' });
  return { b, p };
}
module.exports = { open };
