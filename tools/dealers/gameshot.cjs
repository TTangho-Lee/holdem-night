// 게임 화면 확인: 서버를 띄우고(시험 모드) 헤드리스 크롬으로 방을 만들어 딜러를 찍음
// node gameshot.cjs <repo dir> <out prefix> <q=mid|low> [ids comma] [walk]
const { spawn } = require('child_process');
const path = require('path'), http = require('http'), fs = require('fs');
const puppeteer = require('/home/user/br/node_modules/puppeteer-core');
const [REPO, OUT, Q = 'mid', IDS = '', WALK = ''] = process.argv.slice(2);
const PORT = 5800 + Math.floor(Math.random() * 400), URL = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(100); } return false; };
(async () => {
  const srv = spawn(process.execPath, [path.join(REPO, 'server.js')], { env: { ...process.env, PORT: String(PORT), HN_OPEN: '1', HN_TEST: '1', TURN_MS: '60000', HN_DEALER_FACES: '/mnt/project-files/holdem-night/dealers-10/face-pack' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let srvOut = ''; srv.stdout.on('data', d => (srvOut += d)); srv.stderr.on('data', d => (srvOut += d));
  for (let i = 0; i < 100; i++) { const up = await new Promise(r => http.get(URL, res => { res.resume(); r(true); }).on('error', () => r(false))); if (up) break; await sleep(50); }
  const b = await puppeteer.launch({ executablePath: '/home/user/br/shell/chrome-headless-shell-linux64/chrome-headless-shell', headless: 'shell',
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-proxy-server'], defaultViewport: { width: 960, height: 540 }, protocolTimeout: 900000 });
  try {
    const p = await b.newPage();
    p.on('pageerror', e => console.log('pageerror', e.message));
    p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('console', m.text().slice(0, 200)); });
    await p.goto(URL + `/?q=${Q}`, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#createBtn', { visible: true, timeout: 60000 });
    await p.evaluate(() => { document.querySelector('#name').value = '나'; document.querySelector('#createBtn').click(); });
    await until(() => p.evaluate(() => !document.querySelector('#hud').classList.contains('hidden')), 30000);
    await until(() => p.evaluate(() => !document.querySelector('#sitModal').classList.contains('hidden') || !!window.__world?.state), 15000);
    const SEAT = +(process.env.SEAT || 0);
    await p.evaluate(SEAT => {
      const m = document.querySelector('#sitModal');
      if (m.classList.contains('hidden')) document.querySelectorAll('#seatLayer .seat')[SEAT].click();
      else document.querySelector(`#seatPick button[data-i="${SEAT}"]`)?.click();
      document.querySelector('#name').value = '나'; document.querySelector('#sitGo').click();
    }, SEAT);
    await until(() => p.evaluate(S => window.__world?.state?.you === S, SEAT), 15000);
    await p.evaluate(() => { window.__world.maxDt = 5; });
    const shot = async name => {
      await p.screenshot({ path: `${OUT}_${name}.png` });
      // 딜러 가까이: 같은 자리에서 좁은 화각으로 딜러를 향해 한 번 더 그림
      const url = await p.evaluate(() => {
        const W = window.__world, cam = W.camera.clone(), d = W.dealer, o = W.dealerOld;
        const tgt = (o && o.root.visible ? o : d).root.getWorldPosition(cam.position.clone()); tgt.y += 1.0;
        cam.fov = 24; cam.updateProjectionMatrix(); W.camera.getWorldPosition(cam.position); cam.position.y += 0.15; cam.lookAt(tgt);
        W.renderer.setRenderTarget(null); W.renderer.render(W.scene, cam);
        return W.renderer.domElement.toDataURL('image/jpeg', 0.9);
      });
      require('fs').writeFileSync(`${OUT}_${name}_z.jpg`, Buffer.from(url.split(',')[1], 'base64'));
      console.log('shot', name);
    };
    const dealerReady = () => p.evaluate(() => { const d = window.__world.dealer; return !!(d && d.root.visible && (d.body || !window.__world.croupierId) && !d.walk && !d.enter); });
    await until(dealerReady, 60000); await sleep(1500);
    const cur = await p.evaluate(() => window.__world.croupierId);
    await shot('start_' + cur);
    for (const id of IDS.split(',').filter(Boolean).map(Number)) {
      if (id === (await p.evaluate(() => window.__world.croupierId))) { await shot('d' + id); continue; }
      await p.evaluate(id => { document.querySelector('#croupierBtn').click(); document.querySelector(`#croupierList button[data-id="${id}"]`).click(); }, id);
      await shot('menu_' + id);
      await p.evaluate(() => document.querySelector('#croupierClose').click());
      if (WALK) {
        await until(() => p.evaluate(() => !!window.__world.dealerOld), 20000);
        await sleep(1400); await shot(`walkout_${id}`);
        await until(() => p.evaluate(() => !!window.__world.dealer.walk), 20000);
        await sleep(900); await shot(`walkin_${id}`);
        await sleep(1700); await shot(`sitdown_${id}`);
      }
      await until(() => p.evaluate(id => window.__world.croupierId === id, id), 20000);
      await until(dealerReady, 60000); await sleep(1200);
      await shot('d' + id);
    }
    const info = await p.evaluate(() => ({ id: window.__world.croupierId, body: !!window.__world.dealer.body, imgs: performance.getEntriesByType('resource').filter(e => /dealers\//.test(e.name)).map(e => e.name.replace(/.*dealers\//, '') + ' ' + Math.round(e.transferSize / 1024) + 'K') }));
    console.log(JSON.stringify(info));
  } finally { await b.close(); srv.kill(); if (/Error/.test(srvOut)) console.log(srvOut.slice(-800)); }
})();
