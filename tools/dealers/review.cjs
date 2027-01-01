// 딜러 검수 사진: 실제 게임을 띄워 시간을 멈추고 딜러를 여러 방식으로 찍음
//   node review.cjs <out dir> [모드,모드...]
//   모드: idle(쉴 때 정면·3/4·옆·얼굴), seats(9자리 1인칭 눈높이에서 딜러), mannequin(테이블·방을 숨기고 선 자세로 8방향), play(섞기·딜링·플랍 순간을 자리 몇 곳에서)
// 환경값: DEALERS=1,2,..  Q=mid|low  FACES=<딜러 얼굴 폴더, 기본: 빈 폴더 = 저장소 대체 얼굴>  SEATS=0..8  ANG=0,45,..  TAG=파일 이름 앞
//         SW,SH(자리 사진 크기, 기본 1280x720)  MW,MH(마네킹 사진 크기, 기본 720x1080)  REPO
// 파일 이름: d<딜러>_seat<자리 1~9>.jpg, d<딜러>_ang<각도>.jpg (0 = 정면, 90 = 딜러 왼쪽, 180 = 뒤, 270 = 오른쪽), d<딜러>_idle_<보기>.jpg, d<딜러>_play_<순간>_<보기>.jpg
const { spawn } = require('child_process');
const path = require('path'), http = require('http'), fs = require('fs');
const puppeteer = require('/home/user/br/node_modules/puppeteer-core');
const REPO = process.env.REPO || path.resolve(__dirname, '../..');
const [OUT, MODES = 'idle'] = process.argv.slice(2);
const modes = MODES.split(',');
const Q = process.env.Q || 'mid', TAG = process.env.TAG || '';
const DEALERS = (process.env.DEALERS || '1,2,3,4,5,6,7,8,9,10').split(',').map(Number);
const SEATS = (process.env.SEATS || '0,1,2,3,4,5,6,7,8').split(',').map(Number);
const ANGS = (process.env.ANG || '0,45,90,135,180,225,270,315').split(',').map(Number);
const SW = +(process.env.SW || 1280), SH = +(process.env.SH || 720), TW = +(process.env.STEPW || Math.min(SW, 1280)), TH = Math.round(TW * SH / SW), // TW×TH: 시간을 옮기며 그릴 때 크기 (찍을 때만 SW×SH 등으로 키움)
      MW = +(process.env.MW || 720), MH = +(process.env.MH || 1080);
const FACES = process.env.FACES || (fs.mkdirSync('/tmp/hn_nofaces', { recursive: true }), '/tmp/hn_nofaces');
fs.mkdirSync(OUT, { recursive: true });
const PORT = 7100 + Math.floor(Math.random() * 800), URL = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(150); } return false; };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
(async () => {
  const srv = spawn(process.execPath, ['-r', path.join(REPO, 'tools/dealers/pingpatch.cjs'), path.join(REPO, 'server.js')], { cwd: REPO, env: { ...process.env, PORT: String(PORT), HN_OPEN: '1', HN_TEST: '1', TURN_MS: '900000', HN_DEALER_FACES: FACES }, stdio: ['ignore', 'pipe', 'pipe'] });
  let srvOut = ''; srv.stdout.on('data', d => (srvOut += d)); srv.stderr.on('data', d => (srvOut += d));
  for (let i = 0; i < 200; i++) { const up = await new Promise(r => http.get(URL, res => { res.resume(); r(true); }).on('error', () => r(false))); if (up) break; await sleep(50); }
  const b = await puppeteer.launch({ executablePath: '/home/user/br/shell/chrome-headless-shell-linux64/chrome-headless-shell', headless: 'shell',
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-proxy-server'], defaultViewport: { width: TW, height: TH }, protocolTimeout: 1800000 });
  const bots = [];
  try {
    const p = await b.newPage();
    p.on('pageerror', e => log('pageerror', e.message)); p.on('console', m => { if (/error/.test(m.type()) || /^REV/.test(m.text())) log('console', m.text().slice(0, 300)); });
    await p.goto(URL + `/?q=${Q}&rec=1`, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#createBtn', { visible: true, timeout: 90000 });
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
    await p.evaluate(() => { const W = window.__world; W.maxDt = 5; if (W.autoFx) W.autoFx.tick = () => {}; }); // 느린 소프트웨어 그리기라 화질이 저절로 내려가지 않게
    log('fx tier', await p.evaluate(() => window.__world.fx?.tier));
    const code = await p.evaluate(() => window.__world.state.code);
    const strat = modes.includes('play') ? 'calling' : 'timeout';
    for (let s = 1; s <= 8; s++) bots.push(spawn(process.execPath, [path.join(REPO, 'test/autobot.js'), code, '손님' + s, strat, String(s)], { env: { ...process.env, URL }, stdio: 'ignore' }));
    await until(() => p.evaluate(() => window.__world.state.seats.filter(Boolean).length >= 9), 30000);
    // 멈춘 시간에서 조금씩 (한 번에 몇 프레임만 그리고 쉬어야 소켓 핑이 끊기지 않음)
    const stepBy = async (sec, n) => { n = Math.max(1, n); for (let i = 0; i < n; i += 3) { await p.evaluate((d, k) => window.__world.step(d * k, k), sec / n, Math.min(3, n - i)); await sleep(20); } };
    const ready = () => p.evaluate(() => { const W = window.__world, d = W.dealer; return !!(d && d.root.visible && d.body && !d.walk && !d.enter && !W.dealerOld && W.seats.every(s => !s.char || !s.char.enter && !s.char.walk)); });
    await p.evaluate(() => { window.__world.frozen = true; window.__world.manual = true; }); // 저절로 그리지 않음: 찍을 때와 시간을 옮길 때만 그림 (소프트웨어 그리기라 쉬지 않고 그리면 CPU를 다 씀)
    // 사람들이 다 앉을 때까지
    for (let i = 0; i < 40 && !(await ready()); i++) await stepBy(1, 4);
    const pick = async id => {
      if ((await p.evaluate(() => window.__world.croupierId)) === id) return;
      await p.evaluate(id => { document.querySelector('#croupierBtn').click(); document.querySelector(`#croupierList button[data-id="${id}"]`).click(); document.querySelector('#croupierClose').click(); }, id);
      await until(() => p.evaluate(id => window.__world.croupierId === id, id), 30000);
      await sleep(1500);
      for (let i = 0; i < 60; i++) { if (await ready() && (await p.evaluate(id => window.__world.dealer.croupierId === id, id))) break; await stepBy(0.6, 2); }
      await stepBy(3, 10); // 앉은 뒤 자세가 가라앉게
    };
    // 그리기: 카메라를 장면에 붙여 원하는 자리·방향으로 두고 후처리까지 한 장 그려 jpg 로
    const render = (cams, opt = {}) => p.evaluate((cams, opt) => {
      const W = window.__world, V = W.camera.position.constructor, cam = W.camera, out = [];
      const d = W.dealer, r = d.root; r.updateMatrixWorld(true);
      const parent = cam.parent; W.scene.attach(cam);
      const keepFov = cam.fov;
      const me = W.selfChar?.(), whole = on => me && (me.body ? me.body.showWholeBody?.(on) : me.showWholeBody?.(on)); // 내(0번) 몸은 1인칭이라 머리가 없음 → 다른 자리에서 볼 땐 온몸
      whole(true);
      for (const c of cams) {
        const hide = (c.hide || []).map(i => W.seats[i]?.char?.root).filter(Boolean);
        hide.forEach(o => (o.userData._v = o.visible, o.visible = false));
        const P = c.local ? r.localToWorld(new V(...c.pos)) : new V(...c.pos), T = c.local ? r.localToWorld(new V(...c.at)) : new V(...c.at);
        const keepNear = cam.near; if (c.near) cam.near = c.near; // near: 카메라 앞 가까운 물건(맥주잔·칩)이 얼굴을 가리지 않게 그만큼 앞은 안 그림
        cam.position.copy(P); cam.up.set(0, 1, 0); cam.lookAt(T); cam.fov = c.fov || 40; cam.updateProjectionMatrix();
        cam.updateMatrixWorld(true);
        if (W._mqLight) { W._mqLight.position.copy(P).add(new V(0, 0.8, 0)); W._mqLight.target.position.copy(T); W._mqLight.target.updateMatrixWorld(); }
        if (W.fx?.active) { const u = W.fx.mat.uniforms; u.focus.value = c.focus ?? P.distanceTo(T) + 0.4; u.nearFocus.value = 0; W.fx.render(0); }
        else { W.renderer.setRenderTarget(null); W.renderer.render(W.scene, cam); }
        out.push(W.renderer.domElement.toDataURL('image/jpeg', opt.q || 0.9));
        hide.forEach(o => (o.visible = o.userData._v)); cam.near = keepNear;
      }
      whole(false);
      cam.fov = keepFov; cam.updateProjectionMatrix();
      if (parent) parent.attach(cam); W.attachCamera?.();
      return out;
    }, cams, opt);
    const save = (name, url) => fs.writeFileSync(path.join(OUT, TAG + name + '.jpg'), Buffer.from(url.split(',')[1], 'base64'));
    // 자리 눈높이: 그 자리 사람 눈(눈 뼈 + 1인칭 카메라 자리)에서 딜러 가슴 쪽을 봄. 그 자리 사람은 숨김
    const seatCams = () => p.evaluate(SEATS => {
      const W = window.__world, V = W.camera.position.constructor, d = W.dealer, r = d.root; r.updateMatrixWorld(true);
      const at = r.localToWorld(new V(0, 1.0, 0.3));
      return SEATS.map(i => {
        const ch = W.seats[i]?.char; let e;
        if (ch?.eye) { ch.eye.updateWorldMatrix(true, false); e = ch.eye.localToWorld(new V(0, 0.2, 0.32)); } // CAM_OFF
        else { const g = W.seats[i].group; g.updateWorldMatrix(true, false); e = g.localToWorld(new V(0, 1.45, 0)); }
        // 게임 1인칭은 테이블 쪽을 보지만, 여기서는 딜러가 화면 가운데 오게 딜러를 봄
        return { i, pos: [e.x, e.y, e.z], at: [at.x, at.y, at.z], fov: 50, hide: [i] };
      });
    }, SEATS);
    // 마네킹: 방·테이블·의자·손님을 숨기고 딜러만 선 자세로
    const mannequinOn = on => p.evaluate(async on => {
      const W = window.__world, d = W.dealer, S = W.scene, GA = await import('./js/gait.js');
      if (on) {
        W._mq = { hidden: [], bg: S.background, fog: S.fog };
        S.traverse(o => { if (o === S || o.isLight || !o.visible) return; if (o === d.root) return; let x = o, inD = false; while (x) { if (x === d.root) { inD = true; break; } x = x.parent; } if (inD) return; if (o.children.some(c => { let ok = false; c.traverse(z => { if (z === d.root || z.isLight) ok = true; }); return ok; })) return; o.visible = false; W._mq.hidden.push(o); });
        let Col = null; S.traverse(o => { if (!Col && o.material?.color?.isColor) Col = o.material.color.constructor; });
        S.background = new Col(0.62, 0.62, 0.64);
        S.fog = null;
        // 사진관처럼 카메라 쪽에서 부드러운 빛을 하나 더함 (게임 조명은 딜러 앞쪽에만 있어 옆·뒤가 너무 어두움). 찍을 때마다 카메라 자리로 옮김
        let dl = null; S.traverse(o => { if (!dl && o.isDirectionalLight) dl = o; });
        if (dl) { const L = W._mqLight = dl.clone(); L.castShadow = false; L.color.set(0xfff4ea); L.intensity = +(window.__MQ_FILL ?? 1.6); S.add(L); S.add(L.target); }
        // 선 자세: 교대 걷기 계획(gait.js)에서 두 발을 다 딛고 선 순간을 골라, 골반을 제자리·정면으로 옮긴 걸음 자세를 매 프레임 씀
        let best = null; const plan = GA.dealerWalk(-1), Gg = d.body.gaitGeo();
        for (let t = 0; t <= plan.dur; t += 0.02) { const g = GA.gaitPose(plan, t, Gg); if (g.up < 0.999 || g.lap < 0.999 || g.hold > 0.001 || g.hang < 0.999 || g.L.w < 0.999 || g.R.w < 0.999) continue;
          const c = Math.cos(-g.yaw), s = Math.sin(-g.yaw), rel = f => { const x = f.x - g.x, z = f.z - g.z; return { x: x * c + z * s, z: -x * s + z * c }; }, a = rel(g.L), b = rel(g.R), sc = Math.abs(a.z - b.z) + Math.abs(Math.abs(a.x - b.x) - 0.2);
          if (!best || sc < best.sc) best = { sc, t, g }; }
        const g0 = best.g, c = Math.cos(-g0.yaw), s = Math.sin(-g0.yaw);
        const foot = f => { const x = f.x - g0.x, z = f.z - g0.z; return { ...f, x: x * c + z * s, z: -x * s + z * c, yaw: f.yaw - g0.yaw }; };
        const L = foot(g0.L), R = foot(g0.R), mz = (L.z + R.z) / 2; L.z -= mz; R.z -= mz; L.yaw = 0.12; R.yaw = -0.3; L.x = 0.1; R.x = -0.085; R.z += 0.05; L.pitch = R.pitch = 0; L.toe = R.toe = 0; L.y = R.y = Math.min(L.y, R.y); // 발을 나란히 바닥에 붙이고, 발끝은 조금 바깥
        const gs = { ...g0, x: 0, z: 0, yaw: 0, L, R, pYaw: 0.04, cYaw: -0.02, roll: 0.035, rSw: 0.03, lSw: 0.03, headYaw: 0, down: 0, hold: 0, hang: 1, lap: 1, up: 1, lean: 0.01, chair: g0.chair };
        { const m = Gg.leg * 0.997, r = f => f.y + Math.sqrt(Math.max(0.05, m * m - (Math.abs(f.x) - Gg.hw) ** 2 - f.z ** 2)); gs.y = Math.min(r(L), r(R)) - 0.006; } // 무릎을 거의 편 선 키
        W._mqT = best.t;
        const sc = d.body.skirtClip?.value; if (sc) { sc._set = sc.set; sc.set = function () { this.x = 0; this.y = 0; this.z = 0; this.w = 99; return this; }; sc.set(); } // 테이블 밑 누르기 끔 (걷는 중과 같게)
        d._apply0 = d.apply;
        d.apply = function (C, t, dt) {
          C.walk = gs; C.walkX = 0; C.walkZ = 0; C.walkYaw = 0; C.walkY = gs.y - 0.585; C.stand = 0; C.fwd = 0; C.shiftX = 0; C.shiftZ = 0; C.lean = 0.01;
          C.headYaw = 0; C.headPitch = 0.0; C.headRoll = 0; C.eyeYaw = 0; C.eyePitch = 0; C.side = 0; C.twist = 0; C.rGrab = C.lGrab = null;
          C.rPose = 'restR'; C.lPose = 'restL'; C.rCurl = 0.5; C.lCurl = 0.42; // 손가락은 힘을 뺀 채 살짝 말림
          return this._apply0(C, t, dt);
        };
        W._mqRest = d.root.position.clone();
      } else {
        for (const o of W._mq.hidden) o.visible = true;
        S.background = W._mq.bg; S.fog = W._mq.fog; if (W._mqLight) { W._mqLight.removeFromParent(); W._mqLight.target.removeFromParent(); W._mqLight = null; } d.apply = d._apply0; delete d._apply0; const sc = d.body.skirtClip?.value; if (sc?._set) { sc.set = sc._set; delete sc._set; }
      }
    }, on);
    const angCams = () => p.evaluate(ANGS => {
      const W = window.__world, V = W.camera.position.constructor, d = W.dealer, r = d.root; r.updateMatrixWorld(true);
      // 몸 전체 상자 (보이는 메시만)
      const box = { min: new V(1e9, 1e9, 1e9), max: new V(-1e9, -1e9, -1e9) }, q = new V();
      r.traverse(o => { if (!o.isMesh || !o.visible || !o.geometry) return; let v = o; while (v) { if (!v.visible) return; v = v.parent; } o.geometry.computeBoundingBox?.(); const bb = o.geometry.boundingBox; if (!bb) return;
        if (o.isSkinnedMesh) { o.computeBoundingBox?.(); const b2 = o.boundingBox || bb; for (const x of [b2.min.x, b2.max.x]) for (const y of [b2.min.y, b2.max.y]) for (const z of [b2.min.z, b2.max.z]) { q.set(x, y, z).applyMatrix4(o.matrixWorld); box.min.min(q); box.max.max(q); } }
        else for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) { q.set(x, y, z).applyMatrix4(o.matrixWorld); box.min.min(q); box.max.max(q); } });
      const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2, y0 = box.min.y, y1 = box.max.y, h = y1 - y0;
      const fwd = new V(0, 0, 1).transformDirection(r.matrixWorld).setY(0).normalize(), left = new V(1, 0, 0).transformDirection(r.matrixWorld).setY(0).normalize();
      const fov = 26, dist = (h * 0.58) / Math.tan(fov * Math.PI / 360) + 0.4;
      return { box: [y0, y1, h], cams: ANGS.map(a => { const t = a * Math.PI / 180, dir = fwd.clone().multiplyScalar(Math.cos(t)).addScaledVector(left, Math.sin(t));
        const at = new V(cx, y0 + h * 0.5, cz), pos = at.clone().addScaledVector(dir, dist); pos.y = y0 + h * 0.55;
        return { a, pos: [pos.x, pos.y, pos.z], at: [at.x, at.y, at.z], fov, focus: dist }; }) };
    }, ANGS);

    // 얼굴 가까이: 눈 뼈 두 개의 가운데를 기준으로 정면·옆에서 얼굴/머리~어깨를 찍을 카메라 (딜러 몸 방향 기준: 90 = 딜러의 왼쪽)
    const headCams = (list) => p.evaluate(list => {
      const W = window.__world, V = W.camera.position.constructor, d = W.dealer, r = d.root; r.updateMatrixWorld(true);
      const eyes = []; let head = null; r.traverse(o => { if (o.isBone && /Eye/.test(o.name) && !/brow|lid|Lid|Brow/.test(o.name)) eyes.push(o); if (o.isBone && o.name === 'Bip01_Head') head = o; });
      const E = new V(); if (eyes.length) { eyes.forEach(b => E.add(b.getWorldPosition(new V()))); E.multiplyScalar(1 / eyes.length); } else head.getWorldPosition(E).add(new V(0, 0.09, 0));
      const hq = head ? head.getWorldQuaternion(new r.quaternion.constructor()) : null;
      const fwd = new V(0, 0, 1).transformDirection(r.matrixWorld).setY(0).normalize(), left = new V(1, 0, 0).transformDirection(r.matrixWorld).setY(0).normalize();
      return list.map(([name, a, kind]) => { const t = a * Math.PI / 180, dir = fwd.clone().multiplyScalar(Math.cos(t)).addScaledVector(left, Math.sin(t));
        const face = kind === 'face', at = E.clone().add(new V(0, face ? -0.035 : -0.13, 0)).addScaledVector(fwd, face ? -0.03 : -0.05), dist = face ? 0.8 : 1.5;
        const pos = at.clone().addScaledVector(dir, dist).add(new V(0, face ? 0.02 : 0.06, 0));
        return { name, pos: [pos.x, pos.y, pos.z], at: [at.x, at.y, at.z], fov: face ? 20 : 22, focus: dist, eye: [E.x, E.y, E.z] }; });
    }, list);
    const fit = async (w, h) => { await p.setViewport({ width: w, height: h }); for (let i = 0; i < 40; i++) { await sleep(120); if (await p.evaluate((w, h) => { const c = window.__world.renderer.domElement; window.dispatchEvent(new Event('resize')); return c.width === Math.round(w * devicePixelRatio) && c.height === Math.round(h * devicePixelRatio); }, w, h)) return true; await stepBy(0.02, 1); } log('!! size', w, h); return false; };
    const CLOSE = [['face_front', 0, 'face'], ['face_045', 45, 'face'], ['face_090', 90, 'face'], ['face_270', 270, 'face'], ['bust_front', 0, 'bust'], ['bust_090', 90, 'bust'], ['bust_270', 270, 'bust']];
    if (process.env.CLOSEV) { const keep = process.env.CLOSEV.split(','); for (let i = CLOSE.length - 1; i >= 0; i--) if (!keep.includes(CLOSE[i][0])) CLOSE.splice(i, 1); } // 빠른 확인: 고른 근접 보기만
    const CW = +(process.env.CW || 1200);
    for (const id of DEALERS) {
      log('dealer', id);
      await pick(id);
      if (!(await p.evaluate(id => window.__world.dealer.croupierId === id, id))) { log('!! dealer not ready', id); }
      if (modes.includes('matdbg')) { // 재질 확인: 딜러 메시마다 재질 이름·키·그리는 삼각형 수
        log(await p.evaluate(() => { const out = []; window.__world.dealer.root.traverse(o => { if (!o.isMesh) return; const ms = [o.material].flat(); const g = o.geometry; out.push(o.name + ' ' + o.type + ' v' + g.attributes.position.count + ' groups:' + (g.groups.length ? g.groups.map(x => x.materialIndex + ':' + x.count + ':' + (ms[x.materialIndex]?.customProgramCacheKey?.() || ms[x.materialIndex]?.type) + (ms[x.materialIndex]?.visible === false ? '(hidden)' : '')).join(',') : (ms[0]?.customProgramCacheKey?.() || ms[0]?.type))); }); return out.join('\n'); }));
      }
      if (modes.includes('idle')) {
        await stepBy(1.2, 4);
        const urls = await render([
          { local: true, pos: [0, 1.35, 2.3], at: [0, 1.05, 0.25], fov: 30 },
          { local: true, pos: [1.5, 1.35, 1.7], at: [0, 1.1, 0.2], fov: 30 },
          { local: true, pos: [2.1, 1.25, 0.6], at: [0, 1.05, 0.25], fov: 30 },
          { local: true, pos: [0, 1.42, 1.0], at: [0, 1.36, 0.08], fov: 30 },
          { local: true, pos: [0.7, 1.42, 0.8], at: [0, 1.36, 0.08], fov: 30 },
          { local: true, pos: [0, 2.6, 1.3], at: [0, 1.05, 0.2], fov: 30 }].map(c => ({ ...c, hide: [0, 1, 2, 3, 4, 5, 6, 7, 8] })));
        ['front', 'q34', 'side', 'face', 'face34', 'top'].forEach((n, i) => save(`d${id}_idle_${n}`, urls[i]));
      }
      if (modes.includes('custom')) { // CAMS='[[x,y,z, 보는 곳 x,y,z, 화각, 이름], ...]' (딜러 기준), 손님은 숨김
        await stepBy(1.2, 4);
        const C = JSON.parse(process.env.CAMS);
        const urls = await render(C.map(c => ({ local: true, pos: c.slice(0, 3), at: c.slice(3, 6), fov: c[6] || 25, hide: [0, 1, 2, 3, 4, 5, 6, 7, 8] })));
        C.forEach((c, k) => save(`d${id}_${c[7] || 'c' + k}`, urls[k]));
      }
      if (modes.includes('closeseat')) { // 앉아서 쉴 때 게임 조명 그대로, 손님 숨김
        await stepBy(1.2, 6); await fit(CW, CW);
        const cams = await headCams(CLOSE); const urls = await render(cams.map(c => ({ ...c, hide: [0, 1, 2, 3, 4, 5, 6, 7, 8] })));
        cams.forEach((c, k) => save(`d${id}_seat_${c.name}`, urls[k]));
        await fit(TW, TH);
      }
      if (modes.includes('close')) { // 마네킹처럼 선 자세에서 얼굴·머리~어깨
        await mannequinOn(true); await stepBy(2, 8); await fit(CW, CW);
        const cams = await headCams(CLOSE); const urls = await render(cams);
        cams.forEach((c, k) => save(`d${id}_stand_${c.name}`, urls[k]));
        await mannequinOn(false); await fit(TW, TH); await stepBy(2, 8);
      }
      if (modes.includes('seats')) {
        await stepBy(1.2, 4);
        const cams = await seatCams();
        await fit(SW, SH); const urls = await render(cams); await fit(TW, TH);
        cams.forEach((c, k) => save(`d${id}_seat${c.i + 1}`, urls[k]));
      }
      if (modes.includes('mannequin')) {
        await mannequinOn(true); await stepBy(2, 8); await fit(MW, MH);
        const { box, cams } = await angCams(); log('box', box.map(v => v.toFixed(2)).join(' '));
        const urls = await render(cams);
        cams.forEach((c, k) => save(`d${id}_ang${String(c.a).padStart(3, '0')}`, urls[k]));
        await mannequinOn(false); await fit(TW, TH); await stepBy(2, 8);
      }
      if (modes.includes('play')) {
        // 한 판: 섞기 → 돌리기 → 플랍·턴·리버. 나(0번)는 차례가 오면 체크/콜. 순간마다 정면·옆·자리 몇 곳에서
        const st0 = await p.evaluate(() => { const b = document.querySelector('#startBtn'); const s = window.__world.state; if (b && !b.classList.contains('hidden') && s.stage === 'waiting') b.click(); return s.stage + ' btn:' + (b ? b.className : '-'); });
        log('play start', st0);
        await until(() => p.evaluate(() => window.__world.state.stage !== 'waiting'), 15000);
        const tsList = (process.env.TS || '0.8,2.0,3.2,4.4,6.6,8.0,10,13,16,19').split(',').map(Number);
        let t = 0;
        const pv = JSON.parse(process.env.PLAYSEATS || '[4,1,7]');
        for (const at of tsList) {
          for (let k = 0; t < at; k++) { const dd = Math.min(0.1, at - t); await p.evaluate(d => { const W = window.__world, s = W.state; if (s.toAct === s.you) document.querySelector('#callBtn')?.click(); W.step(d, 1); }, dd); t += dd; if (k % 3 === 2) await sleep(20); }
          const sc = (await seatCams()).filter(c => pv.includes(c.i));
          const urls = await render([{ local: true, pos: [0, 1.35, 2.3], at: [0, 1.0, 0.3], fov: 34, hide: [0, 1, 2, 3, 4, 5, 6, 7, 8] }, ...sc]);
          const tag = await p.evaluate(() => window.__world.state.stage);
          if (process.env.PLAYCLOSE) { await fit(CW, CW); const hc = await headCams(CLOSE.filter(c => c[2] === 'face' && c[1] !== 45)); const u2 = await render(hc.map(c => ({ ...c, near: 0.45, hide: [0, 1, 2, 3, 4, 5, 6, 7, 8] }))); hc.forEach((c, k) => save(`d${id}_play_t${at.toFixed(1).replace('.', '_')}_${c.name}`, u2[k])); await fit(TW, TH); }
          save(`d${id}_play_t${at.toFixed(1).replace('.', '_')}_front`, urls[0]);
          sc.forEach((c, k) => save(`d${id}_play_t${at.toFixed(1).replace('.', '_')}_seat${c.i + 1}`, urls[k + 1]));
          log('play', at, tag);
        }
        for (let i = 0; i < 60; i++) {
          const st = await p.evaluate(() => { const W = window.__world, s = W.state; if (s.toAct === s.you) document.querySelector('#callBtn')?.click(); return s.stage; });
          if (st === 'waiting') break; await stepBy(1, 2);
        }
      }
    }
  } catch (e) { log('ERR', e.stack || e); }
  finally { bots.forEach(x => x.kill()); await b.close(); srv.kill(); if (process.env.SRVLOG) console.log('SERVER:', srvOut.slice(-1500)); }
})();
