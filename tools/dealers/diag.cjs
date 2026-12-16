// 딜러 재질 진단: 같은 딜러를 지금 재질 / 바꾼 재질로 얼굴·상체 가까이 찍음
// node diag.cjs <repo> <outdir> <ids comma>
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
        for (const [pos, at, fov] of [[[0, 1.3, 0.8], [0, 1.24, 0.05], 24], [[0.2, 1.2, 1.45], [0, 1.02, 0.15], 32], [[0.35, 1.32, 0.75], [0, 1.26, 0.02], 26], [[0, 1.27, 0.62], [0, 1.25, 0.05], 19]]) {
          const cam = W.camera.clone(); cam.fov = fov; cam.aspect = 1; cam.updateProjectionMatrix();
          cam.position.copy(r.localToWorld(new V(...pos))); cam.lookAt(r.localToWorld(new V(...at)));
          W.renderer.render(W.scene, cam); out.push(W.renderer.domElement.toDataURL('image/jpeg', 0.92));
        }
        // 얼굴 정면: 머리뼈 기준 (머리뼈의 +y = 얼굴 앞, +x = 위)
        let hb = null; W.dealer.body.model.traverse(o => { if (o.name === 'Bip01_Head') hb = o; });
        if (hb) {
          const hp = hb.getWorldPosition(new V()), q = hb.getWorldQuaternion(new hb.quaternion.constructor());
          const fw = new V(0, 1, 0).applyQuaternion(q), up = new V(1, 0, 0).applyQuaternion(q);
          const at = hp.clone().addScaledVector(up, 0.085).addScaledVector(fw, 0.06);
          const cam = W.camera.clone(); cam.fov = 21; cam.aspect = 1; cam.updateProjectionMatrix();
          cam.position.copy(at).addScaledVector(fw, 0.55); cam.up.copy(up); cam.lookAt(at);
          W.renderer.render(W.scene, cam); out[3] = W.renderer.domElement.toDataURL('image/jpeg', 0.92);
        }
        return out;
      });
      u.forEach((x, i) => fs.writeFileSync(path.join(OUT, `d${id}_${tag}_${['face', 'body', 'side', 'front'][i]}.jpg`), Buffer.from(x.split(',')[1], 'base64')));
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
      if (process.env.PLAIN) { await p.evaluate(() => { window.__world.frozen = false; }); continue; }
      // 바꾼 재질: 옷은 반사(광택)를 줄인 천, 얼굴은 원래 모델의 얼굴 노멀맵(주름·굴곡)
      await p.evaluate(async () => {
        const W = window.__world, T = W.renderer.constructor; const THREE = await import('/vendor/three/build/three.module.js');
        const nrm = await new THREE.TextureLoader().loadAsync('/avatars/Female_Adult_08/head_normal.jpg'); nrm.flipY = true;
        W.dealer.body.model.traverse(m => {
          if (!m.isMesh) return;
          for (const mt of Array.isArray(m.material) ? m.material : [m.material]) {
            if (!mt.isMeshPhysicalMaterial) continue;
            if (mt.sheenColor && mt.sheenColor.getHexString() === 'c9563c') { mt.normalMap = nrm; mt.normalScale.set(0.8, 0.8); mt.roughness = 0.55; mt.envMapIntensity = 1.4; }
            else { mt.roughness = 0.95; mt.specularIntensity = 0.12; mt.envMapIntensity = 0.9; mt.sheen = 0.6; mt.sheenRoughness = 0.9; mt.sheenColor.set('#3a3836'); }
            mt.needsUpdate = true;
          }
        });
      });
      await p.evaluate(() => window.__world.step(0.05, 1));
      await shots('mat', id);
      // 딜러 앞에 은은한 흰 보조등 (바 조명이 너무 붉고 어두워서 색이 죽는지 확인)
      await p.evaluate(async () => {
        const W = window.__world; const THREE = await import('/vendor/three/build/three.module.js');
        const r = W.dealer.root; const L = new THREE.DirectionalLight('#fff4e8', 1.1);
        L.position.copy(r.localToWorld(new THREE.Vector3(0.4, 1.8, 2))); L.target.position.copy(r.localToWorld(new THREE.Vector3(0, 1.1, 0)));
        W.scene.add(L, L.target); W.__diagL = L;
      });
      await shots('light', id);
      await p.evaluate(() => { const W = window.__world; W.scene.remove(W.__diagL, W.__diagL.target); });
      await p.evaluate(() => { window.__world.frozen = false; });
    }
  } finally { await b.close(); srv.kill(); }
})();
