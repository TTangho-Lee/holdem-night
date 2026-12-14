// 화면(client/) 분리 테스트: 서버가 웹 화면을 그대로 보내 주는지, 따로 묶은 화면(dist)이 빠진 파일 없이 만들어지는지,
// 다른 주소에 있는 화면(앱)이 허용 목록(HN_ALLOWED_ORIGINS)으로 접속할 수 있는지
// node test/client.js
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { io } = require('socket.io-client');

const ROOT = path.join(__dirname, '..');
const PORT = 4400 + Math.floor(Math.random() * 500);
const URL = `http://127.0.0.1:${PORT}`;
const APP = 'capacitor://localhost';
let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function get(p, headers = {}) {
  return new Promise((res, rej) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: p, headers }, r => { let b = ''; r.on('data', c => (b += c)); r.on('end', () => res({ status: r.statusCode, headers: r.headers, body: b })); });
    req.on('error', rej); req.end();
  });
}
function connectWith(origin, transports) {
  const s = io(URL, { transports, extraHeaders: origin ? { origin } : {}, reconnection: false, forceNew: true, timeout: 3000 });
  return new Promise(r => { s.on('connect', () => { s.close(); r(true); }); s.on('connect_error', () => { s.close(); r(false); }); setTimeout(() => { s.close(); r(false); }, 3500); });
}
// 화면 HTML 이 부르는 파일 경로 (importmap 포함)
function assetsOf(html) {
  const list = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map(m => m[1]).filter(u => !/^(https?:|data:|#)/.test(u));
  const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
  return { list, map };
}

(async () => {
  console.log('웹 화면 (서버가 보내 줌)');
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, PORT: String(PORT), HN_ALLOWED_ORIGINS: APP }, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    for (let i = 0; i < 100; i++) { try { await get('/'); break; } catch (e) { await sleep(50); } }
    const room = await get('/r/ABCD');
    ok(room.status === 200 && room.body.includes('<base href="/">'), '/r/ABCD 화면은 사이트 맨 위 기준으로 파일을 읽음 (<base>)');
    const { list, map } = assetsOf(room.body);
    for (const u of [...list, map.three, map['three/addons/'] + 'loaders/FBXLoader.js', 'js/net.js', 'avatars/Male_Adult_09/thumb.jpg', 'og.png',
      'js/headtrack-worker.js', 'js/headtrack-engine.js', 'js/face-core.js', 'js/makechar.js', 'js/makechar-core.js', 'js/preact.js', 'vendor/mediapipe/hair_segmenter.tflite', 'vendor/mediapipe/vision_bundle.mjs', 'vendor/mediapipe/wasm/vision_wasm_module_internal.js', 'vendor/mediapipe/wasm/vision_wasm_module_internal.wasm', 'vendor/mediapipe/face_landmarker.task']) {
      const r = await get('/' + u.replace(/^\.\//, ''));
      ok(r.status === 200, `웹 화면 파일 ${u}`);
    }
    const cfg = await get('/server-config.js');
    ok(/HN_SERVER_URL \|\| ''/.test(cfg.body), '웹 화면은 서버 주소를 비워 둠 → 같은 사이트에 접속');

    console.log('다른 주소에 있는 화면(앱)의 접속');
    ok(await connectWith(APP, ['websocket']), `허용 목록의 앱(${APP})은 웹소켓으로 접속`);
    ok(await connectWith(APP, ['polling']), `허용 목록의 앱(${APP})은 롱폴링으로도 접속`);
    const pre = await get('/socket.io/?EIO=4&transport=polling', { origin: APP });
    ok(pre.headers['access-control-allow-origin'] === APP, '롱폴링 응답에 앱 주소를 허용하는 CORS 헤더');
    ok(!(await connectWith('https://evil.example', ['websocket'])), '허용 목록에 없는 사이트는 여전히 거부');
    ok(!(await connectWith('https://evil.example', ['polling'])), '허용 목록에 없는 사이트는 롱폴링도 거부');
  } finally { srv.kill(); }

  console.log('따로 묶은 화면 (npm run build:client)');
  const OUT = path.join(ROOT, 'dist', 'test-client-' + process.pid);
  try {
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-client.js'), '--out', OUT, '--server', 'https://host.example:8443/ignored/path'], { stdio: 'pipe' });
    const html = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
    ok(!/(?:href|src)="\//.test(html) && !html.includes('"/vendor'), '화면 HTML 에 사이트 기준(/로 시작) 경로가 없음 → file://, capacitor:// 에서도 열림');
    const { list, map } = assetsOf(html);
    const missing = [...list, map.three, 'vendor/mediapipe/vision_bundle.mjs', 'vendor/mediapipe/wasm/vision_wasm_module_internal.wasm', 'vendor/mediapipe/face_landmarker.task', 'vendor/mediapipe/hair_segmenter.tflite', 'js/makechar.js'].filter(u => !fs.existsSync(path.join(OUT, u)));
    ok(!missing.length, '화면이 부르는 파일이 묶음에 다 있음' + (missing.length ? ': ' + missing.join(', ') : ''));
    // 모든 모듈의 import 를 따라가 파일이 다 있는지
    const IMPORT_RE = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]/g;
    const seen = new Set(), queue = [path.join(OUT, 'js/main.js')], broken = [];
    while (queue.length) {
      const f = queue.pop();
      if (seen.has(f)) continue; seen.add(f);
      if (!fs.existsSync(f)) { broken.push(path.relative(OUT, f)); continue; }
      for (const m of fs.readFileSync(f, 'utf8').matchAll(IMPORT_RE)) {
        const spec = m[1] || m[2];
        if (spec === 'three') queue.push(path.join(OUT, map.three));
        else if (spec.startsWith('three/addons/')) queue.push(path.join(OUT, map['three/addons/'], spec.slice(13)));
        else if (spec.startsWith('.')) queue.push(path.resolve(path.dirname(f), spec));
        else broken.push(spec + ' (' + path.relative(OUT, f) + ')');
      }
    }
    ok(!broken.length && seen.size > 10, `모듈 ${seen.size}개의 import 가 모두 묶음 안에서 풀림` + (broken.length ? ': ' + broken.join(', ') : ''));
    const cfg = fs.readFileSync(path.join(OUT, 'server-config.js'), 'utf8');
    ok(cfg.includes('"https://host.example:8443"') && !cfg.includes('ignored'), '--server 로 준 방장 서버 주소가 들어감 (경로는 버림)');
    let bad = false;
    try { execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-client.js'), '--out', OUT, '--server', 'javascript:alert(1)'], { stdio: 'pipe' }); } catch (e) { bad = true; }
    ok(bad, 'http/https 가 아닌 서버 주소는 거부');
  } finally { fs.rmSync(OUT, { recursive: true, force: true }); }

  console.log(failed ? `\n${failed}개 실패` : '\n모두 통과');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
