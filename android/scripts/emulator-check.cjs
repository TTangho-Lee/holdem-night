// 안드로이드 에뮬레이터에서 앱을 설치해 실제로 들어가 보는 확인 (GitHub Actions 의 리눅스 컴퓨터에서 돌림)
//   node android/scripts/emulator-check.cjs <APK 경로>
// 하는 일
//  1) 이 컴퓨터에서 게임 서버 + 진짜 cloudflared 인터넷 링크를 켜고, 방장(시험 프로그램)이 방을 만듦
//  2) 앱을 설치하고, 카톡 "공유하기"처럼 초대 링크를 앱에 보냄 → 참가 전 확인 화면 → 입장 요청 → 방장 허락 → 게임 화면
//  3) 게임 화면에서 "카메라로 고개·눈·표정"을 켬 → 앱의 카메라 확인 창 → 안드로이드 권한 창 → 얼굴 인식 엔진이 켜지는지
//     (에뮬레이터 카메라는 사람 얼굴이 아닌 가짜 그림이라 "얼굴을 찾는 중" 까지가 정상. 진짜 폰과 다를 수 있음)
//  4) 뒤로 가기 두 번 → 처음 화면, 같은 와이파이 주소(http)로 붙여넣기 입장, 허용 안 된 주소 막기
// 결과 화면은 dist/android-check/ 에 저장
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { io } = require('socket.io-client');

const ROOT = path.join(__dirname, '..', '..');
const { PROTOCOL } = require(path.join(ROOT, 'src/protocol.js'));
const { TunnelManager } = require(path.join(ROOT, 'desktop/tunnel-manager.cjs'));
const APK = path.resolve(process.argv[2] || 'dist/android/HoldemNight-android.apk');
const OUT = path.join(ROOT, 'dist/android-check');
const PKG = 'com.holdemnight.app';
const PORT = 3000;

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const report = [];
let fails = 0;
const ok = (c, msg, extra) => { report.push(`${c ? '✓' : '✗'} ${msg}${extra ? ` (${extra})` : ''}`); console.log(report[report.length - 1]); if (!c) fails++; return c; };
const note = msg => { report.push(`- ${msg}`); console.log(report[report.length - 1]); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', timeout: 120000 });
const q = s => `'${String(s).replace(/'/g, `'\\''`)}'`; // 기기 쪽 셸에 넘길 글자 감싸기
let shotN = 0;
function shot(name) {
  try {
    const buf = execFileSync('adb', ['exec-out', 'screencap', '-p'], { timeout: 60000, maxBuffer: 64 * 1024 * 1024 });
    fs.writeFileSync(path.join(OUT, `${String(++shotN).padStart(2, '0')}_${name}.png`), buf);
  } catch (e) { note('화면 저장 실패: ' + name); }
}

// ---------- 앱 화면(WebView) 들여다보기: 시험판 앱만 열려 있는 화면 점검 통로 ----------
async function pageTarget() {
  const pid = adb('shell', 'pidof', PKG).trim().split(/\s+/)[0];
  if (!pid) throw new Error('앱이 안 켜져 있음');
  adb('forward', 'tcp:9222', `localabstract:webview_devtools_remote_${pid}`);
  const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  const t = list.find(x => x.type === 'page');
  if (!t) throw new Error('화면 없음');
  return t;
}
// 에뮬레이터는 3D 를 CPU 로 그려서 가끔 느림 → 한 번 더 시도
async function evaluate(expr, timeout = 45000) {
  try { return await evaluateOnce(expr, timeout); }
  catch (e) { if (!/시간 초과|연결 실패/.test(e.message)) throw e; await sleep(3000); return evaluateOnce(expr, timeout); }
}
async function evaluateOnce(expr, timeout) {
  const t = await pageTarget();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('점검 통로 연결 실패')); });
  try {
    const msg = await new Promise((res, rej) => {
      const to = setTimeout(() => rej(new Error('점검 시간 초과')), timeout);
      ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id === 1) { clearTimeout(to); res(m); } };
      ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } }));
    });
    if (msg.result?.exceptionDetails) throw new Error(msg.result.exceptionDetails.exception?.description || 'JS 오류');
    return msg.result?.result?.value;
  } finally { ws.close(); }
}
async function waitFor(expr, ms) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { last = await evaluate(expr); if (last) return last; } catch (e) { last = undefined; }
    await sleep(1000);
  }
  return last;
}
const pageUrl = () => evaluate('location.href').catch(() => '');
// position:fixed 창은 offsetParent 가 없어서 크기와 display 로 봄
const visible = sel => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e || e.classList.contains('hidden') || getComputedStyle(e).display === 'none') return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; })()`;
const pageText = () => evaluate(`location.host + ' | ' + (document.querySelector('#lobbyErr')?.textContent || '') + ' | ' + document.body.innerText.replace(/\\s+/g, ' ').slice(0, 200)`).catch(e => 'X ' + e.message);

// ---------- 안드로이드 창(권한 창 등) 누르기 ----------
function uiNodes() {
  adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml');
  const xml = adb('shell', 'cat', '/sdcard/ui.xml');
  return [...xml.matchAll(/<node [^>]*>/g)].map(m => {
    const s = m[0], g = k => (s.match(new RegExp(` ${k}="([^"]*)"`)) || [])[1] || '';
    const b = g('bounds').match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
    return { text: g('text'), id: g('resource-id'), x: b ? Math.round((+b[1] + +b[3]) / 2) : 0, y: b ? Math.round((+b[2] + +b[4]) / 2) : 0 };
  });
}
async function tap(match, ms = 25000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    let nodes = [];
    try { nodes = uiNodes(); } catch (e) { /* 화면이 계속 움직이면 가끔 실패 → 다시 */ }
    const cling = nodes.find(x => /^Got it$/.test(x.text) && !match(x));
    if (cling && !nodes.find(match)) { adb('shell', 'input', 'tap', String(cling.x), String(cling.y)); await sleep(800); continue; }
    const n = nodes.find(match);
    if (n) { adb('shell', 'input', 'tap', String(n.x), String(n.y)); return n.text || n.id; }
    await sleep(1000);
  }
  return null;
}

// uiautomator 가 게임 화면(WebView) 위에서 "null root node" 로 자주 실패해서,
// 창 목록(dumpsys window)에서 우리 앱의 작은 창(확인 창)의 테두리를 찾아 단추 자리를 누름
function focusName() {
  try { return (adb('shell', 'dumpsys', 'window').match(/mCurrentFocus=Window\{[^}]*\}/) || [''])[0]; } catch (e) { return ''; }
}
function appDialogFrame() {
  let out = '';
  try { out = adb('shell', 'dumpsys', 'window', 'windows'); } catch (e) { return null; }
  const blocks = out.split(/\n(?=  Window #)/).filter(b => /com\.holdemnight\.app/.test(b.split('\n')[0]));
  for (const b of blocks) {
    const m = b.match(/(?:^|[\s(])(?:mFrame|frame)=\[(\d+),(\d+)\]\[(\d+),(\d+)\]/m);
    if (!m) continue;
    const [l, t, r, bt] = m.slice(1).map(Number);
    if (l > 0 && r - l < 1080 && bt - t < 1600) return { l, t, r, b: bt };
  }
  return null;
}
async function tapAppDialogAllow(ms = 25000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const f = appDialogFrame();
    if (f) {
      // 단추 줄은 창 아래쪽, "허용"(긍정 단추)은 오른쪽 끝 (화면 사진 기준)
      adb('shell', 'input', 'tap', String(f.r - 114), String(f.b - 80));
      await sleep(1500);
      if (!appDialogFrame()) return '허용 (창 테두리 ' + [f.l, f.t, f.r, f.b].join(',') + ')';
    }
    await sleep(1000);
  }
  return null;
}

function saveLogs() {
  try { fs.writeFileSync(path.join(OUT, 'crash.txt'), adb('logcat', '-d', '-b', 'crash')); } catch (e) {}
  try {
    const all = execFileSync('adb', ['logcat', '-d', '-v', 'time'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 60000 });
    fs.writeFileSync(path.join(OUT, 'logcat.txt'), all.split('\n').filter(l => /HoldemNight|holdemnight|chromium|cr_|AndroidRuntime|ActivityManager|ActivityTaskManager|lowmemory|WebView/i.test(l)).join('\n'));
  } catch (e) {}
}

// ---------- 게임 서버 + 방장 ----------
function startServer() {
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, PORT: String(PORT), HN_OPEN: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.out = ''; srv.stdout.on('data', d => (srv.out += d)); srv.stderr.on('data', d => (srv.out += d));
  return srv;
}
function hostClient() {
  const s = io(`http://127.0.0.1:${PORT}`, { transports: ['websocket'], auth: { pv: PROTOCOL }, forceNew: true });
  s.last = {};
  s.onAny((ev, d) => { s.last[ev] = d; });
  return s;
}
async function until(fn, ms) { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await sleep(200); } return false; }

(async () => {
  const srv = startServer();
  await sleep(1500);
  const tunDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hn-tun-'));
  const bin = path.join(ROOT, 'desktop/bin/linux-x64/cloudflared');
  let tunnelUrl = '';
  if (fs.existsSync(bin)) {
    const t = new TunnelManager({ bin, port: PORT, dir: tunDir });
    t.on('state', s => { if (s.state === 'ready') tunnelUrl = s.url; });
    t.start();
    await until(() => tunnelUrl, 150000);
    process.on('exit', () => t.stop && t.stop());
  }
  ok(!!tunnelUrl, '진짜 인터넷 링크(cloudflared) 열림', tunnelUrl || '못 열면 카메라·인터넷 링크 확인은 건너뜀');

  const host = hostClient();
  await until(() => host.connected, 15000);
  const tok = 'android_check_host_xxxxxxxxxxxxx'.slice(0, 32);
  host.emit('create', { token: tok, sb: 5, bb: 10, chips: 1000 });
  await until(() => host.last.invite && host.last.joined, 15000);
  host.emit('sit', { seat: 0, name: '방장', chips: 1000 });
  const code = host.last.joined?.code, T = host.last.invite?.token;
  ok(!!(code && T), '방장이 방을 만들고 초대 토큰을 받음', code);
  // 입장 요청이 오면 바로 허락
  setInterval(() => { for (const r of host.last.joinReqs || []) { host.emit('admit', { sid: r.sid, ok: true }); } host.last.joinReqs = []; }, 1000);

  // ---------- 설치 ----------
  try { adb('logcat', '-c'); } catch (e) {}
  // 처음 전체 화면이 될 때 안드로이드가 띄우는 "Viewing full screen" 안내는 진짜 폰에서는
  // 한 번 "Got it" 누르면 끝. 테스트에서는 이 안내가 확인 창을 가려서 미리 끔.
  try { adb('shell', 'settings', 'put', 'secure', 'immersive_mode_confirmations', 'confirmed'); } catch (e) {}
  adb('install', '-r', APK);
  ok(adb('shell', 'pm', 'list', 'packages', PKG).includes(PKG), 'APK 설치됨');
  const dump = adb('shell', 'dumpsys', 'package', PKG);
  ok(/android\.permission\.CAMERA/.test(dump) && !/RECORD_AUDIO/.test(dump), '권한: 카메라 (마이크 없음)');
  note('기기: ' + adb('shell', 'getprop', 'ro.build.version.release').trim() + ' / API ' + adb('shell', 'getprop', 'ro.build.version.sdk').trim()
    + ' / WebView ' + ((adb('shell', 'dumpsys', 'webviewupdate').match(/Current WebView package \(name, version\): \(([^)]*)\)/) || [])[1] || '?'));

  // ---------- 1. 인터넷 링크를 "공유하기"로 보내서 입장 ----------
  if (tunnelUrl) {
    const link = `${tunnelUrl}/r/${code}#v=1&token=${T}`;
    adb('shell', 'am', 'start', '-W', '-n', `${PKG}/.MainActivity`, '-a', 'android.intent.action.SEND', '-t', 'text/plain', '--es', 'android.intent.extra.TEXT', q(`같이 홀덤 치자! ${link}`));
    const peek = await waitFor(`location.host === ${JSON.stringify(new URL(tunnelUrl).host)} && ${visible('#knockModal')} && document.querySelector('#knockInfo').textContent`, 90000);
    shot('공유로_연_참가전_확인');
    ok(typeof peek === 'string' && peek.includes('방장'), '공유받은 초대 링크 → 방장 서버의 게임 화면, 참가 전 확인 화면', typeof peek === 'string' ? peek.slice(0, 80) : await pageText());
    ok(await evaluate('/HoldemNightApp\\//.test(navigator.userAgent) && window.isSecureContext'), '게임 화면이 앱 안에서 https(보안 연결)로 열림');
    await evaluate(`document.querySelector('#knockName').value = '안드로이드'; document.querySelector('#knockGo').click(); true`);
    const inGame = await waitFor(visible('#hud'), 60000);
    ok(!!inGame, '입장 요청 → 방장 허락 → 게임 화면', inGame ? '' : await pageText());
    await sleep(4000);
    shot('게임_화면');
    const gl = await evaluate(`(() => { const c = document.querySelector('canvas'); return c ? c.width + 'x' + c.height : '' })()`);
    ok(!!gl, '3D 화면(canvas) 그려짐', gl);

    // ---------- 2. 카메라 ----------
    await evaluate(`document.querySelector('#camBtn').click(); true`);
    await sleep(1500);
    const modal = await evaluate(visible('#camModal'));
    if (modal) { await evaluate(`document.querySelector('#camYes').click(); true`); }
    note('게임의 카메라 안내 창: ' + (modal ? '나옴 → 카메라 켜기 누름' : '안 나옴 (바로 켜짐)'));
    await sleep(1500);
    note('지금 앞에 있는 창: ' + focusName());
    const t1 = await tapAppDialogAllow();
    if (!t1) {
      try {
        const out = adb('shell', 'dumpsys', 'window', 'windows');
        fs.writeFileSync(path.join(OUT, 'windows.txt'), out);
      } catch (e) {}
    }
    shot('앱_카메라_확인창_뒤');
    ok(!!t1, '앱이 서버 주소를 보여 주며 카메라 허용을 물음 → 허용', t1 || '창을 못 찾음');
    const t2 = await tap(n => /permission_allow_foreground_only_button|permission_allow_button/.test(n.id) || /While using the app|앱 사용 중에만 허용|Allow/.test(n.text));
    ok(!!t2, '안드로이드 카메라 권한 창 → 허용', t2 || '창을 못 찾음 / ' + focusName());
    if (!t2) {
      // 시스템 권한 창을 못 누른 경우: 권한을 직접 주고 카메라를 다시 켜서, 앱 안에서 카메라 자체가 되는지는 따로 봄
      try { adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); } catch (e) {}
      await sleep(1500);
      try { adb('shell', 'pm', 'grant', PKG, 'android.permission.CAMERA'); note('권한 창 대신 권한을 직접 주고 카메라 다시 켬'); } catch (e) {}
      await evaluate(`document.querySelector('#camBtn').click(); true`).catch(() => {});
      await sleep(1500);
      if (await evaluate(visible('#camModal')).catch(() => false)) await evaluate(`document.querySelector('#camYes').click(); true`).catch(() => {});
    }
    const camState = await waitFor(`(() => { const t = document.querySelector('#camTxt')?.textContent || ''; return /찾는 중|정면|카메라:/.test(t) ? t : '' })()`, 90000);
    if (!camState) note('카메라 상태 글: ' + await evaluate(`(document.querySelector('#camTxt')?.textContent || '') + ' / 알림: ' + [...document.querySelectorAll('#toast div')].map(d => d.textContent).join(' | ')`).catch(() => '?'));
    const video = await evaluate(`(() => { const v = [...document.querySelectorAll('video')].find(v => v.videoWidth); return v ? v.videoWidth + 'x' + v.videoHeight : '' })()`).catch(() => '');
    shot('카메라_켠_뒤');
    ok(!!video, '카메라 영상이 게임 화면에 들어옴', video || '영상 없음');
    ok(!!camState, '얼굴 인식 엔진이 앱 안에서 켜짐 (에뮬레이터 가짜 카메라라 얼굴은 없음)', camState || '상태 글 없음');
    await evaluate(`document.querySelector('#camOff')?.click(); true`).catch(() => {});

    // 허용 안 된 주소로는 앱 화면이 넘어가지 않음
    await evaluate(`location.href = 'https://example.com/'; true`).catch(() => {});
    await sleep(3000);
    ok((await pageUrl()).startsWith(tunnelUrl), '게임 화면에서 다른 사이트로는 앱 안에서 넘어가지 않음');

    // 뒤로 가기 한 번은 안내만, 두 번(2.5초 안) → 처음 화면
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
    await sleep(3500);
    ok((await pageUrl()).startsWith(tunnelUrl), '뒤로 가기 한 번은 안내만 (게임에 그대로)');
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
    await sleep(600);
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
    const home = await waitFor(`location.host === 'appassets.androidplatform.net' && ${visible('#home')}`, 20000);
    shot('뒤로가기_두번_처음화면');
    ok(!!home, '뒤로 가기 두 번 → 처음 화면');
  } else {
    adb('shell', 'am', 'start', '-W', '-n', `${PKG}/.MainActivity`, '--ez', 'hn_no_auto', 'true'); // 진짜 집 서버(고정 링크)로 가지 않게
  }

  // ---------- 3. 같은 와이파이 주소(http)를 붙여 넣어 입장 ----------
  // 에뮬레이터에서 이 컴퓨터는 10.0.2.2
  if (!(await waitFor(`location.host === 'appassets.androidplatform.net' && !!document.querySelector('#linkIn')`, 15000))) {
    note('처음 화면이 아니라서 앱을 다시 켬: ' + await pageText());
    adb('shell', 'am', 'force-stop', PKG);
    adb('shell', 'am', 'start', '-W', '-n', `${PKG}/.MainActivity`, '--ez', 'hn_no_auto', 'true'); // 진짜 집 서버(고정 링크)로 가지 않게
    await waitFor(`location.host === 'appassets.androidplatform.net' && !!document.querySelector('#linkIn')`, 30000);
  }
  shot('처음_화면');
  await evaluate(`document.querySelector('#linkIn').value = 'https://evil.example.com/r/${code}#v=1&token=${T}'; document.querySelector('#goBtn').click(); document.querySelector('#err').textContent`);
  await sleep(1000);
  const err = await evaluate(`location.host + ' | ' + document.querySelector('#err').textContent`);
  ok(err.startsWith('appassets.androidplatform.net') && /허용되지 않은/.test(err), '허용 안 된 서버의 링크는 처음 화면에서 거절', err);
  await evaluate(`document.querySelector('#linkIn').value = 'http://10.0.2.2:${PORT}/r/${code}#v=1&token=${T}'; document.querySelector('#goBtn').click(); true`);
  const lanPeek = await waitFor(`location.host === '10.0.2.2:${PORT}' && ${visible('#knockModal')}`, 60000);
  shot('같은_와이파이_주소_참가전_확인');
  ok(!!lanPeek, '같은 와이파이 주소(http)를 붙여 넣어 → 참가 전 확인 화면');
  const lanCam = await evaluate(`window.isSecureContext + ' / ' + !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)`).catch(() => '?');
  ok(lanCam === 'false / false', 'http 주소에서는 카메라 기능이 꺼져 있음 (브라우저와 같음)', lanCam);

  // ---------- 정리 ----------
  saveLogs();
  fs.writeFileSync(path.join(OUT, 'server.log'), srv.out);
  fs.writeFileSync(path.join(OUT, 'result.md'), '# 안드로이드 에뮬레이터 확인\n\n' + report.join('\n') + '\n');
  console.log(`\n${fails ? fails + '개 실패' : '모두 통과'}`);
  host.close(); srv.kill();
  process.exit(fails ? 1 : 0);
})().catch(e => {
  try { shot('오류'); saveLogs(); } catch (x) {}
  console.error(e);
  saveLogs();
  try { fs.writeFileSync(path.join(OUT, 'result.md'), '# 안드로이드 에뮬레이터 확인\n\n' + report.join('\n') + '\n\n오류: ' + e.message + '\n'); } catch (x) {}
  process.exit(1);
});
