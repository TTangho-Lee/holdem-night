// 딜러 움직임 확인: 시간을 멈춘 채 조금씩 진행하며 섞기·카드 돌리기·교대 걷기를 정면/옆에서 찍음
// node motionshot.cjs <repo dir> <out dir> <q=mid|low> [dealer id] [swap id]
const { spawn } = require('child_process');
const path = require('path'), http = require('http'), fs = require('fs');
const puppeteer = require('/home/user/br/node_modules/puppeteer-core');
const [REPO, OUT, Q = 'mid', DID = '4', SWAP = ''] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const PORT = 5800 + Math.floor(Math.random() * 400), URL = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(100); } return false; };
(async () => {
  const srv = spawn(process.execPath, ['-r', '/home/claude/holdem-night/tools/dealers/pingpatch.cjs', path.join(REPO, 'server.js')], { cwd: REPO, env: { ...process.env, PORT: String(PORT), HN_OPEN: '1', HN_TEST: '1', TURN_MS: '900000', HN_DEALER_FACES: process.env.FACES || '/mnt/project-files/holdem-night/dealers-10/face-pack' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let srvOut = ''; srv.stdout.on('data', d => (srvOut += d)); srv.stderr.on('data', d => (srvOut += d));
  for (let i = 0; i < 100; i++) { const up = await new Promise(r => http.get(URL, res => { res.resume(); r(true); }).on('error', () => r(false))); if (up) break; await sleep(50); }
  const b = await puppeteer.launch({ executablePath: '/home/user/br/shell/chrome-headless-shell-linux64/chrome-headless-shell', headless: 'shell',
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-proxy-server'], defaultViewport: { width: 640, height: 640 }, protocolTimeout: 900000 });
  let bot;
  try {
    const p = await b.newPage();
    p.on('pageerror', e => console.log('pageerror', e.message)); p.on('console', m => { if (/error|warn/.test(m.type())) console.log('console', m.text().slice(0, 300)); });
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
    // 멈춘 시간에서 조금씩: 한 번에 몇 프레임만 그리고 쉬어야 소켓 핑이 끊기지 않음 (끊기면 방장이 넘어감)
    const stepBy = async (sec, n) => { n = Math.max(1, n); for (let i = 0; i < n; i += 3) { await p.evaluate((d, k) => window.__world.step(d * k, k), sec / n, Math.min(3, n - i)); await sleep(30); } };
    const ready = () => p.evaluate(() => { const W = window.__world, d = W.dealer; return !!(d && d.root.visible && d.body && !d.walk && !d.enter && !W.dealerOld); });
    const pick = async id => {
      await p.evaluate(id => { document.querySelector('#croupierBtn').click(); document.querySelector(`#croupierList button[data-id="${id}"]`).click(); document.querySelector('#croupierClose').click(); }, id);
      await until(() => p.evaluate(id => window.__world.croupierId === id, id), 20000);
      await until(() => p.evaluate(() => !!window.__world.dealerOld), 30000); // 교대 걷기가 시작될 때까지
    };
    if ((await p.evaluate(() => window.__world.croupierId)) !== +DID) await pick(+DID);
    await until(ready, 90000); await sleep(1500);
    // 정면(딜러 앞)·옆 두 각도로 딜러를 그림
    const shot = async name => {
      const urls = await p.evaluate(OFFS => {
        const W = window.__world, d = W.dealerOld && W.dealerOld.root.visible ? W.dealerOld : W.dealer;
        const r = d.root; r.updateMatrixWorld(true);
        const at = r.localToWorld(new r.position.constructor(...OFFS.at));
        const out = [];
        for (const off of OFFS.v) {
          const cam = W.camera.clone(); cam.fov = 30; cam.aspect = 1; cam.updateProjectionMatrix();
          cam.position.copy(r.localToWorld(new r.position.constructor(...off.slice(0, 3)))); cam.lookAt(off.length > 3 ? r.localToWorld(new r.position.constructor(...off.slice(3))) : at); // [x,y,z, 보는 곳 x,y,z]
          W.renderer.setRenderTarget(null); W.renderer.render(W.scene, cam);
          out.push(W.renderer.domElement.toDataURL('image/jpeg', 0.88));
        }
        return out;
      }, { v: JSON.parse(process.env.OFFS || '[[0, 1.35, 2.3], [2.1, 1.25, 0.6]]'), at: JSON.parse(process.env.AT || '[0, 1.05, 0.25]') });
      urls.forEach((u, i) => fs.writeFileSync(path.join(OUT, `${name}_${'v' + i}.jpg`), Buffer.from(u.split(',')[1], 'base64')));
      console.log('shot', name);
    };
    await p.evaluate(() => { window.__socket.on('state', s => console.warn('ST', s.stage, s.isHost, JSON.stringify(s.croupier), s.you)); window.__socket.on('err', e => console.warn('ERR', e)); });
    await p.evaluate(() => { window.__world.frozen = true; });
    await shot('idle');
    if (process.env.ADJ) { // 몸을 앞으로 당겨 보기 (쉴 때 팔 굽힘 비교)
      let i = 0;
      for (const a of process.env.ADJ.split(';;')) { // 페이지에서 돌릴 식 (W = 월드)
        await p.evaluate(a => { const W = window.__world; new Function('W', a)(W); }, a); await stepBy(1.5, 15);
        console.log('elbow', await p.evaluate(() => { const B = {}; window.__world.dealer.body.model.traverse(o => { if (o.isBone) B[o.name.replace('Bip01_', '')] = o; });
          const P = n => B[n].getWorldPosition(new B[n].position.constructor());
          return ['R', 'L'].map(S => { const a = P(S + '_UpperArm'), b = P(S + '_Forearm'), c = P(S + '_Hand'); return Math.round(a.clone().sub(b).angleTo(c.clone().sub(b)) * 180 / Math.PI); }).join('/') + ' lean ' + (window.__world.dealer.body.extraLean || 0).toFixed(2) + ' want ' + window.__world.dealer.body.wantLean + ' C.lean ' + window.__world.dealer.cur.lean + ' stand ' + window.__world.dealer.cur.stand + ' dealer ' + window.__world.dealer.dealer + ' ' + (() => { const d = window.__world.dealer, C = d.cur, a = P('R_UpperArm'), b = P('R_Forearm'), c = P('R_Hand'), T = d.root.localToWorld(C.rH.clone());
            return 'ua ' + a.distanceTo(b).toFixed(3) + ' fa ' + b.distanceTo(c).toFixed(3) + ' toT ' + a.distanceTo(T).toFixed(3) + ' toHand ' + a.distanceTo(c).toFixed(3) + ' T ' + [T.x, T.y, T.z].map(v => v.toFixed(2)) + ' H ' + [c.x, c.y, c.z].map(v => v.toFixed(2)); })(); }));
        await shot('adj' + i++);
      }
      return;
    }
    const dbg = tag => p.evaluate(() => { const W = window.__world, st = W.state, b = document.querySelector('#startBtn'); return JSON.stringify({ stage: st.stage, hand: st.handNo, cr: st.croupier, cid: W.croupierId, seats: st.seats.filter(Boolean).length, you: st.you, btn: [b.className, b.disabled, b.textContent], old: !!W.dealerOld, walk: !!W.dealer.walk, frozen: W.frozen }); }).then(x => console.log(tag, x));
    if (SWAP) { // 교대: 앞 딜러가 일어나 걸어 나가고 새 딜러가 걸어 들어와 앉음 (화면 쪽 연출만, 서버 교대는 test/croupier.js 에서 확인). 멈춘 시간에서 0.5초씩
      await p.evaluate(id => window.__world.setCroupier(id, { walk: true }), +SWAP);
      await until(() => p.evaluate(() => !!window.__world.dealerOld), 60000);
      for (let i = 1; i <= 14; i++) {
        await stepBy(0.5, 5);
        await shot('walk' + String(i * 5).padStart(3, '0'));
        if (!(await p.evaluate(() => !!(window.__world.dealerOld || window.__world.dealer.walk)))) break;
      }
      await stepBy(2, 20);
    }
    const code = await p.evaluate(() => window.__world.state.code);
    bot = spawn(process.execPath, [path.join(REPO, 'test/autobot.js'), code, '봇', 'calling', '1'], { env: { ...process.env, URL }, stdio: 'ignore' });
    await until(() => p.evaluate(() => window.__world.state.seats.filter(Boolean).length >= 2), 20000);
    await p.evaluate(() => { window.__world.frozen = false; window.__world.maxDt = 0.15; }); // 서버가 정한 딜러로 돌아와 앉을 때까지
    await sleep(1500); await until(ready, 60000); await sleep(1500);
    await p.evaluate(() => { window.__world.frozen = true; });
    await dbg('before start');
    await p.evaluate(() => document.querySelector('#startBtn').click());
    await sleep(3000); await dbg('after start');
    await until(() => p.evaluate(() => !!window.__world.shuf), 20000);
    let t = 0;
    for (const at of (process.env.TS || '0.6,1.3,2.0,2.6,3.2,3.8,4.4,5.2,6.4,7.4').split(',').map(Number)) {
      await stepBy(at - t, Math.round((at - t) / 0.1)); t = at;
      await shot('t' + at.toFixed(1).replace('.', '_'));
    }
  } finally { bot?.kill(); await b.close(); srv.kill(); console.log("SERVER:", srvOut.slice(-1500)); }
})();
