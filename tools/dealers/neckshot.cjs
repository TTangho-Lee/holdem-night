// 목 밑 경계 확인: 딜러 목·어깨를 앞, 비스듬히, 옆에서 가까이 찍음 (diag.cjs 에서 카메라만 바꿈)
// node neckshot.cjs <repo> <outdir> <ids comma>   (FACES=<얼굴 폴더>, 없는 폴더면 대체 얼굴)
const { spawn } = require('child_process');
const path = require('path'), http = require('http'), fs = require('fs');
const puppeteer = require('/home/user/br/node_modules/puppeteer-core');
const [REPO, OUT, IDS = '6'] = process.argv.slice(2); const TAG = process.env.TAG || 'now';
const PORT = 5800 + Math.floor(Math.random() * 400), URL = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch {} await sleep(200); } return false; };
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const srv = spawn(process.execPath, ['-r', path.join(__dirname, 'pingpatch.cjs'), path.join(REPO, 'server.js')], { cwd: REPO, env: { ...process.env, PORT: String(PORT), HN_OPEN: '1', HN_TEST: '1', TURN_MS: '900000', HN_DEALER_FACES: process.env.FACES || '/mnt/project-files/holdem-night/dealers-10/face-pack' }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 100; i++) { const up = await new Promise(r => http.get(URL, res => { res.resume(); r(true); }).on('error', () => r(false))); if (up) break; await sleep(50); }
  const b = await puppeteer.launch({ executablePath: '/home/user/br/shell/chrome-headless-shell-linux64/chrome-headless-shell', headless: 'shell',
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-proxy-server'], defaultViewport: { width: 900, height: 900 }, protocolTimeout: 1800000 });
  try {
    const p = await b.newPage();
    p.on('pageerror', e => console.log('pageerror', e.message));
    await p.goto(URL + `/?q=high&rec=1`, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#createBtn', { visible: true, timeout: 120000 });
    await p.evaluate(() => { document.querySelector('#name').value = '나'; document.querySelector('#createBtn').click(); });
    await until(() => p.evaluate(() => !document.querySelector('#hud').classList.contains('hidden')), 60000);
    await until(() => p.evaluate(() => !!window.__world?.state), 30000);
    const ready = () => p.evaluate(() => { const W = window.__world, d = W.dealer; return !!(d && d.root.visible && d.body && !d.walk && !d.enter && !W.dealerOld); });
    const shots = async (tag, id) => {
      const u = await p.evaluate(() => {
        const W = window.__world, r = W.dealer.root; r.updateMatrixWorld(true);
        const V = r.position.constructor, out = [];
        for (const [pos, at, fov] of [[[0, 1.2, 0.62], [0, 1.18, 0.04], 26], [[0.42, 1.22, 0.5], [0, 1.18, 0.0], 26], [[0.62, 1.22, 0.05], [0, 1.18, 0.0], 26], [[-0.3, 1.25, -0.55], [0, 1.18, 0.0], 28]]) {
          const cam = W.camera.clone(); cam.fov = fov; cam.aspect = 1; cam.updateProjectionMatrix();
          cam.position.copy(r.localToWorld(new V(...pos))); cam.lookAt(r.localToWorld(new V(...at)));
          W.renderer.render(W.scene, cam); out.push(W.renderer.domElement.toDataURL('image/jpeg', 0.92));
        }
        return out;
      });
      u.forEach((x, i) => fs.writeFileSync(path.join(OUT, `d${id}_${tag}_${['nf', 'n34', 'nside', 'nback'][i]}.jpg`), Buffer.from(x.split(',')[1], 'base64')));
      console.log('shot', id, tag);
    };
    for (const id of IDS.split(',').map(Number)) {
      if ((await p.evaluate(() => window.__world.croupierId)) !== id) {
        await p.evaluate(id => window.__world.setCroupier(id), id);
        await until(() => p.evaluate(id => window.__world.croupierId === id, id), 30000);
      }
      await sleep(2000); await until(ready, 300000); await sleep(1500);
      await p.evaluate(() => { window.__world.frozen = true; });
      await shots(TAG, id);
      await p.evaluate(() => { window.__world.frozen = false; });
    }
  } finally { await b.close(); srv.kill(); }
})();
