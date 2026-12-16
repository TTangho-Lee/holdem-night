// 딜러 가까이 확인: 시간을 멈추고 식(JS)을 넣은 뒤 얼굴·상반신·옆을 찍음 (눈 깜빡임, 숨쉬기, 손가락, 어깨 확인용)
// node closeshot.cjs <repo dir> <out dir> <q=mid|low> <dealer id> <shots.json>
// shots.json: [{ "name": "blink", "pre": "W.dealer.dBlink=-0.08", "step": 0.02, "cams": ["face","upper","side","hands"] }, ...]
//   pre: 페이지에서 돌릴 식 (W = 월드, d = 지금 딜러), step: 그 뒤 진행할 초 (프레임 1/30초씩)
const { spawn } = require('child_process');
const path = require('path'), http = require('http'), fs = require('fs');
const puppeteer = require(process.env.PUPPETEER || '/home/user/br/node_modules/puppeteer-core');
const CHROME = process.env.CHROME || '/home/user/br/shell/chrome-headless-shell-linux64/chrome-headless-shell';
const [REPO, OUT, Q = 'mid', DID = '2', SHOTS] = process.argv.slice(2);
const shots = JSON.parse(fs.readFileSync(SHOTS, 'utf8'));
fs.mkdirSync(OUT, { recursive: true });
const PORT = 5800 + Math.floor(Math.random() * 400), URL = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(100); } return false; };
(async () => {
  const srv = spawn(process.execPath, ['-r', path.join(__dirname, 'pingpatch.cjs'), path.join(REPO, 'server.js')], { cwd: REPO, env: { ...process.env, PORT: String(PORT), HN_OPEN: '1', HN_TEST: '1', TURN_MS: '900000', HN_DEALER_FACES: process.env.FACES || '/mnt/project-files/holdem-night/dealers-10/face-pack' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let srvOut = ''; srv.stdout.on('data', d => (srvOut += d)); srv.stderr.on('data', d => (srvOut += d));
  for (let i = 0; i < 100; i++) { const up = await new Promise(r => http.get(URL, res => { res.resume(); r(true); }).on('error', () => r(false))); if (up) break; await sleep(50); }
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'shell',
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-proxy-server'], defaultViewport: { width: +(process.env.W || 640), height: +(process.env.W || 640) }, protocolTimeout: 900000 });
  let bot;
  try {
    const p = await b.newPage();
    p.on('pageerror', e => console.log('pageerror', e.message)); p.on('console', m => { if (/error|warn/.test(m.type())) console.log('console', m.text().slice(0, 300)); else if (/^LOG/.test(m.text())) console.log(m.text()); });
    await p.goto(URL + `/?q=${Q}&rec=1`, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#createBtn', { visible: true, timeout: 60000 });
    await p.evaluate(() => { document.querySelector('#name').value = '나'; document.querySelector('#createBtn').click(); });
    await until(() => p.evaluate(() => !document.querySelector('#hud').classList.contains('hidden')), 30000);
    await until(() => p.evaluate(() => !document.querySelector('#sitModal').classList.contains('hidden') || !!window.__world?.state), 15000);
    await p.evaluate(() => {
      const m = document.querySelector('#sitModal');
      if (m.classList.contains('hidden')) document.querySelectorAll('#seatLayer .seat')[0].click();
      else document.querySelector('#seatPick button[data-i="0"]')?.click();
      document.querySelector('#name').value = '나'; document.querySelector('#sitGo').click();
    });
    await until(() => p.evaluate(() => window.__world?.state?.you === 0), 15000);
    await p.evaluate(() => { window.__world.maxDt = 5; });
    const stepBy = async (sec, n) => { n = Math.max(1, n); for (let i = 0; i < n; i += 3) { await p.evaluate((d, k) => window.__world.step(d * k, k), sec / n, Math.min(3, n - i)); await sleep(30); } };
    const ready = () => p.evaluate(() => { const W = window.__world, d = W.dealer; return !!(d && d.root.visible && d.body && !d.walk && !d.enter && !W.dealerOld); });
    if ((await p.evaluate(() => window.__world.croupierId)) !== +DID) {
      await p.evaluate(id => { document.querySelector('#croupierBtn').click(); document.querySelector(`#croupierList button[data-id="${id}"]`).click(); document.querySelector('#croupierClose').click(); }, +DID);
      await until(() => p.evaluate(id => window.__world.croupierId === id, +DID), 20000);
    }
    await until(ready, 120000); await sleep(1500);
    await p.evaluate(() => { window.__world.frozen = true; });
    await stepBy(3, 30);
    if (shots.some(s => s.game)) { // 판을 시작해야 하는 장면(카드 돌리기)이 있으면 봇을 앉힘
      const code = await p.evaluate(() => window.__world.state.code);
      bot = spawn(process.execPath, [path.join(REPO, 'test/autobot.js'), code, '봇', 'calling', '1'], { env: { ...process.env, URL }, stdio: 'ignore' });
      await until(() => p.evaluate(() => window.__world.state.seats.filter(Boolean).length >= 2), 20000);
      await p.evaluate(() => { window.__world.frozen = false; window.__world.maxDt = 0.15; });
      await sleep(1500); await until(ready, 60000); await sleep(1500);
      await p.evaluate(() => { window.__world.frozen = true; });
    }
    let started = false;
    for (const s of shots) {
      if (s.game && !started) { started = true; await p.evaluate(() => document.querySelector('#startBtn').click()); await sleep(3000); await until(() => p.evaluate(() => !!window.__world.shuf), 20000); }
      if (s.pre) await p.evaluate(a => { const W = window.__world, d = W.dealer; new Function('W', 'd', a)(W, d); }, s.pre);
      if (s.step) await stepBy(s.step, Math.max(1, Math.round(s.step * 30)));
      if (s.log) console.log(s.name, await p.evaluate(a => { const W = window.__world, d = W.dealer; return JSON.stringify(new Function('W', 'd', a)(W, d)); }, s.log));
      const urls = await p.evaluate(cams => {
        const W = window.__world, d = W.dealer, r = d.root, B = d.body.B; r.updateMatrixWorld(true);
        const V = r.position.constructor, wp = bn => B[bn].getWorldPosition(new V());
        const head = wp('Head'), chest = wp('Spine2'), hr = wp('R_Hand'), hl = wp('L_Hand');
        const P = (x, y, z) => r.localToWorld(new V(x, y, z));
        const fwd = P(0, 0, 1).sub(r.position).normalize(), side = P(1, 0, 0).sub(r.position).normalize();
        const C = {
          face: [head.clone().addScaledVector(fwd, 0.55).add(new V(0, 0.03, 0)), head.clone().add(new V(0, 0.02, 0)), 30],
          upper: [chest.clone().addScaledVector(fwd, 1.5).add(new V(0, 0.15, 0)), chest.clone().add(new V(0, 0.02, 0)), 30],
          side: [chest.clone().addScaledVector(side, 1.4).addScaledVector(fwd, 0.5).add(new V(0, 0.1, 0)), chest.clone().addScaledVector(fwd, 0.25), 32],
          sideL: [chest.clone().addScaledVector(side, -1.4).addScaledVector(fwd, 0.5).add(new V(0, 0.1, 0)), chest.clone().addScaledVector(fwd, 0.25), 32],
          shoulder: [wp('R_UpperArm').addScaledVector(fwd, 0.45).addScaledVector(side, -0.35).add(new V(0, 0.12, 0)), wp('R_UpperArm'), 30],
          hands: [hr.clone().lerp(hl, 0.5).addScaledVector(fwd, 0.55).add(new V(0, 0.35, 0)), hr.clone().lerp(hl, 0.5), 32],
          handsLow: [hr.clone().lerp(hl, 0.5).addScaledVector(fwd, 0.5).addScaledVector(side, 0.25).add(new V(0, 0.06, 0)), hr.clone().lerp(hl, 0.5), 34],
          game: null,
        };
        const out = [];
        for (const k of cams) {
          W.renderer.setRenderTarget(null);
          if (k === 'game') { W.render ? W.render() : W.renderer.render(W.scene, W.camera); out.push(W.renderer.domElement.toDataURL('image/jpeg', 0.9)); continue; }
          const [pos, at, fov] = C[k];
          const cam = W.camera.clone(); cam.fov = fov; cam.aspect = W.renderer.domElement.width / W.renderer.domElement.height; cam.updateProjectionMatrix();
          cam.position.copy(pos); cam.lookAt(at);
          W.renderer.render(W.scene, cam);
          out.push(W.renderer.domElement.toDataURL('image/jpeg', 0.9));
        }
        return out;
      }, s.cams || ['face', 'upper']);
      urls.forEach((u, i) => fs.writeFileSync(path.join(OUT, `${s.name}_${(s.cams || ['face', 'upper'])[i]}.jpg`), Buffer.from(u.split(',')[1], 'base64')));
      console.log('shot', s.name);
    }
  } finally { bot?.kill(); await b.close(); srv.kill(); if (process.env.SRVLOG) console.log('SERVER:', srvOut.slice(-1500)); }
})();
