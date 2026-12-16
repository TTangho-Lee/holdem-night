// 1번 딜러 얼굴 직접 색칠용: 게임 화면을 띄워 두고 /tmp/paint/cmd.json 이 바뀔 때마다 텍스처를 갈아 끼우고 가까이 찍음
const { spawn } = require('child_process');
const path = require('path'), http = require('http'), fs = require('fs');
const puppeteer = require('/home/user/br/node_modules/puppeteer-core');
const REPO = process.argv[2] || '/home/claude/holdem-night', ID = +(process.argv[3] || 1), D = '/tmp/paint';
const PORT = 6300 + Math.floor(Math.random() * 300), URL = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch {} await sleep(200); } return false; };
(async () => {
  const srv = spawn(process.execPath, ['-r', path.join(__dirname, 'pingpatch.cjs'), path.join(REPO, 'server.js')], { cwd: REPO, env: { ...process.env, PORT: String(PORT), HN_OPEN: '1', HN_TEST: '1', TURN_MS: '900000', HN_DEALER_FACES: '/mnt/project-files/holdem-night/dealers-10/face-pack' }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 100; i++) { const up = await new Promise(r => http.get(URL, res => { res.resume(); r(true); }).on('error', () => r(false))); if (up) break; await sleep(50); }
  const b = await puppeteer.launch({ executablePath: '/home/user/br/shell/chrome-headless-shell-linux64/chrome-headless-shell', headless: 'shell',
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-proxy-server'], defaultViewport: { width: 900, height: 900 }, protocolTimeout: 1800000 });
  const p = await b.newPage(); p.on('pageerror', e => console.log('pageerror', e.message));
  await p.goto(URL + `/?q=high&rec=1`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#createBtn', { visible: true, timeout: 120000 });
  await p.evaluate(() => { document.querySelector('#name').value = '나'; document.querySelector('#createBtn').click(); });
  await until(() => p.evaluate(() => !document.querySelector('#hud').classList.contains('hidden')), 60000);
  await until(() => p.evaluate(() => !!window.__world?.state), 30000);
  if ((await p.evaluate(() => window.__world.croupierId)) !== ID) { await p.evaluate(id => window.__world.setCroupier(id), ID); await until(() => p.evaluate(id => window.__world.croupierId === id, id), 30000); }
  await sleep(2000);
  await until(() => p.evaluate(() => { const W = window.__world, d = W.dealer; return !!(d && d.root.visible && d.body && !d.walk && !d.enter && !W.dealerOld); }), 300000);
  await sleep(1500); await p.evaluate(() => { window.__world.frozen = true; });
  fs.writeFileSync(D + '/ready', '1'); console.log('ready');
  let last = -1;
  for (;;) {
    await sleep(400);
    let cmd; try { cmd = JSON.parse(fs.readFileSync(D + '/cmd.json', 'utf8')); } catch { continue; }
    if (cmd.seq === last) continue; last = cmd.seq;
    if (cmd.quit) break;
    const tex = cmd.tex ? 'data:image/jpeg;base64,' + fs.readFileSync(cmd.tex).toString('base64') : null;
    const out = await p.evaluate(async (tex, views, pose) => {
      const W = window.__world, d = W.dealer, THREE = await import('/vendor/three/build/three.module.js');
      let headMat = null, head = null;
      d.body.model.traverse(m => { if (m.isSkinnedMesh) for (const mt of [m.material].flat()) if (mt.map && /head/i.test(mt.map.image?.src || mt.map.image?.currentSrc || '') ) headMat = mt; if (m.isBone && m.name === 'Bip01_Head') head = m; });
      if (!headMat) d.body.model.traverse(m => { if (m.isSkinnedMesh) { const ms = [m.material].flat(); if (ms[1]?.map) headMat = headMat || ms.find(x => x.map && x.sheenColorMap); } });
      if (tex && headMat) { const t = await new THREE.TextureLoader().loadAsync(tex); t.flipY = headMat.map.flipY; t.colorSpace = headMat.map.colorSpace; t.anisotropy = 8; headMat.map = t; if (headMat.sheenColorMap) headMat.sheenColorMap = t; headMat.needsUpdate = true; }
      if (pose && head) { head.rotation.set(...pose); head.updateMatrixWorld(true); }
      const hp = head.getWorldPosition(new THREE.Vector3()), hq = head.getWorldQuaternion(new THREE.Quaternion());
      const res = [];
      for (const v of views) {
        const cam = new THREE.PerspectiveCamera(v.fov || 20, 1, 0.01, 50);
        if (v.game) { cam.copy(W.camera); cam.aspect = 1; cam.fov = v.fov || W.camera.fov; cam.updateProjectionMatrix(); }
        else {
          const off = new THREE.Vector3(...v.off).applyQuaternion(hq), at = new THREE.Vector3(...(v.at || [0, 0, 0])).applyQuaternion(hq);
          cam.position.copy(hp).add(off); cam.up.set(0, 1, 0); cam.lookAt(hp.clone().add(at));
        }
        W.renderer.render(W.scene, cam); res.push(W.renderer.domElement.toDataURL('image/jpeg', 0.93));
      }
      return { res, found: !!headMat, hp: hp.toArray(), hq: hq.toArray(), rot: head.rotation.toArray() };
    }, tex, cmd.views, cmd.pose || null);
    out.res.forEach((u, i) => fs.writeFileSync(`${D}/o${cmd.seq}_${i}.jpg`, Buffer.from(u.split(',')[1], 'base64')));
    fs.writeFileSync(`${D}/done.json`, JSON.stringify({ seq: cmd.seq, found: out.found, hp: out.hp, hq: out.hq, rot: out.rot }));
  }
  await b.close(); srv.kill();
})();
