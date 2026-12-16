// 실제 게임 화면 찍기: 방 만들고 앉아서 봇 여럿과 한 판 돌리며 플레이어 화면을 고화질로 찍음 + 딜러 정면 가까이
// node gameplay.cjs <repo> <outdir> <dealer id> [q=high]
const { spawn } = require('child_process');
const path = require('path'), http = require('http'), fs = require('fs');
const puppeteer = require('/home/user/br/node_modules/puppeteer-core');
const [REPO, OUT, DID = '4', Q = 'high'] = process.argv.slice(2);
const SEATV = process.env.SEAT || '0', SEATV_N = +SEATV;
const PORT = 5800 + Math.floor(Math.random() * 400), URL = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch {} await sleep(200); } return false; };
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const srv = spawn(process.execPath, ['-r', path.join(__dirname, 'pingpatch.cjs'), path.join(REPO, 'server.js')], { cwd: REPO, env: { ...process.env, PORT: String(PORT), HN_OPEN: '1', HN_TEST: '1', TURN_MS: '900000', HN_DEALER_FACES: '/mnt/project-files/holdem-night/dealers-10/face-pack' }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 100; i++) { const up = await new Promise(r => http.get(URL, res => { res.resume(); r(true); }).on('error', () => r(false))); if (up) break; await sleep(50); }
  const b = await puppeteer.launch({ executablePath: '/home/user/br/shell/chrome-headless-shell-linux64/chrome-headless-shell', headless: 'shell',
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-proxy-server'], defaultViewport: { width: 1600, height: 900 }, protocolTimeout: 1800000 });
  const bots = [];
  try {
    const p = await b.newPage();
    p.on('pageerror', e => console.log('pageerror', e.message));
    await p.goto(URL + `/?q=${Q}&rec=1`, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#createBtn', { visible: true, timeout: 120000 });
    await p.evaluate(() => { document.querySelector('#name').value = '승호'; document.querySelector('#createBtn').click(); });
    await until(() => p.evaluate(() => !document.querySelector('#hud').classList.contains('hidden')), 60000);
    await until(() => p.evaluate(() => !document.querySelector('#sitModal').classList.contains('hidden') || !!window.__world?.state), 30000);
    await p.evaluate(SEATV => {
      const m = document.querySelector('#sitModal');
      if (m.classList.contains('hidden')) document.querySelectorAll('#seatLayer .seat')[+SEATV].click();
      else document.querySelector(`#seatPick button[data-i="${SEATV}"]`)?.click();
      document.querySelector('#name').value = '승호'; document.querySelector('#sitGo').click();
    }, SEATV);
    await until(() => p.evaluate(n => window.__world?.state?.you === n, SEATV_N), 30000);
    const ready = () => p.evaluate(() => { const W = window.__world, d = W.dealer; return !!(d && d.root.visible && d.body && !d.walk && !d.enter && !W.dealerOld); });
    if ((await p.evaluate(() => window.__world.croupierId)) !== +DID) {
      await p.evaluate(id => { document.querySelector('#croupierBtn').click(); document.querySelector(`#croupierList button[data-id="${id}"]`).click(); document.querySelector('#croupierClose').click(); }, +DID);
      await until(() => p.evaluate(id => window.__world.croupierId === id, +DID), 30000);
      await sleep(3000);
    }
    await until(ready, 300000); console.log('dealer ready');
    const close = async name => {
      const u = await p.evaluate(() => {
        const W = window.__world, r = W.dealer.root; r.updateMatrixWorld(true);
        const V = r.position.constructor, cam = W.camera.clone(); cam.fov = 28; cam.aspect = 1600 / 900; cam.updateProjectionMatrix();
        cam.position.copy(r.localToWorld(new V(0, 1.3, 1.7))); cam.lookAt(r.localToWorld(new V(0, 1.0, 0.2)));
        W.renderer.render(W.scene, cam); return W.renderer.domElement.toDataURL('image/jpeg', 0.92);
      });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(u.split(',')[1], 'base64')); console.log('shot', name);
    };
    await close(`dealer${DID}_close_idle.jpg`);
    const code = await p.evaluate(() => window.__world.state.code);
    const names = ['민수', '지연', '태호', '하린', '도윤'];
    for (let i = 0; i < +(process.env.BOTS || 4); i++) {
      bots.push(spawn(process.execPath, [path.join(REPO, 'test/autobot.js'), code, names[i], 'calling', String([2, 4, 6, 8, 3, 7, 1].filter(x => x !== SEATV_N)[i])], { env: { ...process.env, URL }, stdio: 'ignore' }));
      await sleep(1500);
    }
    await until(() => p.evaluate(n => window.__world.state.seats.filter(Boolean).length >= n + 1, +(process.env.BOTS || 4)), 120000);
    await until(ready, 300000);
    await p.evaluate(() => document.querySelector('#startBtn').click());
    console.log('started');
    // 내 차례면 콜/체크 (판이 넘어가게)
    const act = () => p.evaluate(() => { const b = document.querySelector('#callBtn'); if (b && (b.disabled || !b.offsetParent)) return ''; if (b) { b.click(); return b.textContent; } return ''; });
    let shotN = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 900000 && shotN < 4) {
      const st = await p.evaluate(() => window.__world.state.stage);
      const a = await act(); if (a) console.log('act', a);
      if ((st === 'preflop' && shotN === 0) || (st === 'flop' && shotN <= 1) || (st === 'turn' && shotN <= 2) || (st === 'river' && shotN <= 3)) {
        await sleep(8000);
        await p.screenshot({ path: path.join(OUT, `play_${st}_d${DID}.jpg`), type: 'jpeg', quality: 92 }); console.log('play', st);
        if (shotN === 0) await close(`dealer${DID}_close_play.jpg`);
        shotN = { preflop: 1, flop: 2, turn: 3, river: 4 }[st];
      }
      await sleep(1500);
    }
  } finally { bots.forEach(x => x.kill()); await b.close(); srv.kill(); }
})();
