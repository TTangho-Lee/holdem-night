// 진짜 cloudflared 와 (있으면) 설치된 앱으로 확인하는 스크립트. 주로 GitHub Actions 의 윈도·맥 컴퓨터에서 돌림.
//   node desktop/scripts/smoke.cjs                 → 게임 서버 + 진짜 cloudflared 로 인터넷 링크가 열리는지
//   node desktop/scripts/smoke.cjs <앱 실행 파일>   → 위 + 설치 파일로 만든 앱을 켜서 화면·링크·카메라·종료까지
// 결과 화면은 dist/smoke/ 에 그림 파일로 남김.
'use strict';
const fs = require('fs');
const path = require('path');
const { fork, spawn, execFileSync } = require('child_process');
const { TunnelManager, httpsGet } = require('../tunnel-manager.cjs');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'dist', 'smoke');
fs.mkdirSync(OUT, { recursive: true });
const OS = { win32: 'win', darwin: 'mac', linux: 'linux' }[process.platform];
const EXE = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
const BIN = process.env.HN_CLOUDFLARED || path.join(ROOT, 'desktop', 'bin', `${OS}-${process.arch}`, EXE);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
const ok = (c, m) => { console.log(`  ${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) failed++; };
// SMOKE_SKIP_NET=1: 인터넷 링크가 밖에서 실제로 열리는지(주소 찾기·접속)만 건너뜀. Cloudflare 임시 주소가 한동안 안 찾아질 때
//   수동 실행(설치 파일 Releases 에 올리기 → skip_net_check)으로만 켬. 링크 만들기·앱 화면·종료 확인은 그대로 함
const SKIP_NET = !!process.env.SMOKE_SKIP_NET;
const netOk = (c, m) => SKIP_NET ? console.log(`  skip ${m} (${c ? '통과' : '실패'}, 이번엔 건너뜀)`) : ok(c, m);

function running(name) {
  try {
    if (process.platform === 'win32') return execFileSync('tasklist', ['/FI', `IMAGENAME eq ${name}`, '/NH'], { encoding: 'utf8' }).toLowerCase().includes(name.toLowerCase());
    return execFileSync('pgrep', ['-x', name.slice(0, 15)], { encoding: 'utf8' }).trim().length > 0;
  } catch { return false; }
}

async function tunnelOnly() {
  console.log('\n게임 서버 + 진짜 cloudflared');
  ok(fs.existsSync(BIN), `cloudflared 있음 (${BIN})`);
  console.log('  ' + execFileSync(BIN, ['--version'], { encoding: 'utf8' }).trim());
  const srv = fork(path.join(ROOT, 'server.js'), [], { env: { ...process.env, PORT: '0', HN_DESKTOP: '1' }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  const port = await new Promise((res, rej) => { srv.on('message', m => m.type === 'listening' && res(m.port)); srv.on('exit', c => rej(new Error('서버 꺼짐 ' + c))); });
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'hn-smoke-'));
  const t = new TunnelManager({ bin: BIN, port, dir });
  t.on('log', s => process.stdout.write('    [cf] ' + s + '\n'));
  const started = Date.now();
  // 새 주소가 DNS 에 퍼지는 데 40초 넘게 걸리기도 함: 앱처럼 주소를 먼저 알리고(slow) 그 뒤 열리면 slow 를 지움 → 그때까지 기다림
  let first = null;
  const st = await new Promise(res => { t.on('state', s => { if (s.state === 'ready' && !first) first = s; if ((s.state === 'ready' && (!s.slow || SKIP_NET)) || s.state === 'failed') res(s); }); t.start(); setTimeout(() => res(t.info()), 360000); });
  ok(st.state === 'ready', `인터넷 링크 열림: ${st.url || st.error} (${((Date.now() - started) / 1000).toFixed(1)}초${first?.slow ? ', 처음엔 확인이 늦음' : ''})`);
  netOk(!st.slow, '링크로 실제 게임 화면이 열리는 것까지 확인됨');
  if (st.state === 'ready') {
    const a = await httpsGet(st.url + '/');
    netOk(a.status === 200 && /Hold.?em Night/.test(a.body), `링크 첫 화면이 게임 (${a.status || a.error})`);
    const b = await httpsGet(st.url + '/socket.io/?EIO=4&transport=polling');
    netOk(b.status === 200, `실시간 연결(socket.io) 응답 ${b.status || b.error}`);
  }
  t.stop();
  await sleep(3000);
  ok(t.proc == null || t.proc.exitCode != null || t.proc.signalCode != null, '링크 끄면 cloudflared 도 꺼짐');
  srv.kill();
  fs.rmSync(dir, { recursive: true, force: true });
}

// --- 설치된 앱 (Chrome 원격 디버깅 포트로 화면 확인)
async function cdp(port) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const page = list.find(p => p.type === 'page' && p.url.startsWith('http://127.0.0.1'));
  if (!page) throw new Error('게임 창 없음');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const evalp = async expr => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value;
  const shot = async name => { const s = await send('Page.captureScreenshot', { format: 'png' }); if (s.result) fs.writeFileSync(path.join(OUT, name), Buffer.from(s.result.data, 'base64')); };
  return { ws, evalp, shot, send };
}

async function appRun(exe) {
  console.log('\n설치된 앱: ' + exe);
  const DBG = 9333;
  const app = spawn(exe, [`--remote-debugging-port=${DBG}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(process.env.SMOKE_ARGS || '').split(' ').filter(Boolean)], { stdio: 'inherit', env: { ...process.env, HN_NO_AUTO_HOME: '1' } }); // 진짜 집 서버로 넘어가지 않게
  let c = null;
  for (let i = 0; i < 60 && !c; i++) { await sleep(1000); try { c = await cdp(DBG); } catch {} }
  ok(!!c, '앱 창이 뜸');
  if (!c) { app.kill(); return; }
  await sleep(4000);
  const base = await c.evalp(`({ url: location.href, secure: isSecureContext, lobby: !document.querySelector('#lobby').classList.contains('hidden') })`);
  ok(base?.secure && base?.lobby, `첫 화면(로비) 표시, 보안 연결로 인정됨 (${base?.url})`);
  let net = '';
  // 확인이 늦으면(늦었어요) 앱이 계속 확인하다 열리면 표시를 지움 → 그때까지 기다림
  for (let i = 0; i < 420; i++) { net = await c.evalp(`document.querySelector('#hostNet').innerText`) || ''; if ((/준비됨/.test(net) && (!/늦었어요/.test(net) || SKIP_NET)) || /못 만들었어요/.test(net)) break; await sleep(1000); }
  console.log('    ' + net.replace(/\n/g, ' | '));
  ok(/준비됨/.test(net), '로비에 인터넷 링크 준비됨 표시');
  netOk(!/늦었어요/.test(net), '링크로 게임이 열리는 것까지 확인됨');
  const desk = await c.evalp(`({ home: !document.querySelector('#homeBox').classList.contains('hidden'), rows: document.querySelector('#hostNet').innerText })`);
  ok(desk?.home, "로비 맨 위에 '집 서버로 들어가기' 칸");
  ok(/상시 서버/.test(desk?.rows || '') && /주소 알림판/.test(desk?.rows || ''), "방장 서버 칸에 '이 PC를 상시 서버로'·주소 알림판 연결");
  await c.shot('1-lobby.png');
  const cam = await c.evalp(`navigator.mediaDevices.getUserMedia({ video: true }).then(s => { const l = s.getVideoTracks()[0].label; s.getTracks().forEach(t => t.stop()); return 'ok ' + l; }, e => 'ERR ' + e.name + ' ' + e.message)`);
  console.log('    카메라: ' + cam);
  ok(/^ok/.test(cam || ''), '앱 안에서 카메라 켜짐 (가짜 카메라)');
  await c.evalp(`document.querySelector('#createBtn').click()`);
  await sleep(5000);
  const inv = await c.evalp(`(async () => { document.querySelector('#roomCode').click(); await new Promise(r => setTimeout(r, 1500)); return { link: document.querySelector('#invLink')?.value, qr: !document.querySelector('#inviteQR').classList.contains('hidden') }; })()`);
  console.log('    초대 링크: ' + (inv?.link || '').replace(/token=[^&]+/, 'token=…'));
  ok(/^https:\/\/[a-z0-9-]+\.trycloudflare\.com\/r\//.test(inv?.link || ''), '초대 링크가 인터넷 링크로 만들어짐');
  ok(inv?.qr, '초대 QR 표시');
  await c.shot('2-invite.png');
  // 친구 폰처럼 인터넷 링크로 들어가 보기
  if (SKIP_NET) console.log('  skip 인터넷 링크로 들어가기 (이번엔 건너뜀)');
  else if (/^https:/.test(inv?.link || '')) {
    // 공용 DNS 서버마다 새 주소가 퍼지는 때가 달라서, 앱이 확인한 뒤에도 잠깐 '없는 주소'가 나올 수 있음 → 이름을 못 찾을 때만 90초까지 다시
    let r, tries = 0;
    for (const t0 = Date.now(); ; ) { r = await httpsGet(inv.link.split('#')[0]); tries++; if (r.status || !/ENOTFOUND|EAI_AGAIN/.test(r.error || '') || Date.now() - t0 > 90000) break; await sleep(5000); }
    ok(r.status === 200, `인터넷 링크로 들어가기 ${r.status || r.error}${tries > 1 ? ` (${tries}번째)` : ''}`);
  }
  c.ws.close();
  // 정상 종료: 창 닫기와 같은 경로 (Browser.close → 앱 종료 절차)
  const c2 = new WebSocket((await (await fetch(`http://127.0.0.1:${DBG}/json/version`)).json()).webSocketDebuggerUrl);
  await new Promise(r => c2.onopen = r);
  c2.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
  const code = await Promise.race([new Promise(r => app.on('exit', r)), sleep(20000).then(() => 'timeout')]);
  ok(code !== 'timeout', `앱 꺼짐 (${code})`);
  await sleep(4000);
  ok(!running(EXE), '앱 끄면 cloudflared 도 남지 않음');
  let portOpen = true;
  try { await fetch('http://127.0.0.1:3000/'); } catch { portOpen = false; }
  if (app.exitCode == null) app.kill();
  // 앱 기록 (문제 찾기용)
  const home = require('os').homedir(), name = "Hold'em Night";
  const logf = process.platform === 'win32' ? path.join(process.env.APPDATA || '', name, 'logs', 'holdem-night.log')
    : process.platform === 'darwin' ? path.join(home, 'Library', 'Logs', name, 'holdem-night.log')
    : path.join(home, '.config', name, 'logs', 'holdem-night.log');
  try { fs.copyFileSync(logf, path.join(OUT, 'app.log')); console.log('\n앱 기록 (끝부분):\n' + fs.readFileSync(logf, 'utf8').split('\n').slice(-40).join('\n')); }
  catch (e) { console.log('앱 기록 없음: ' + logf); }
  ok(!portOpen, '앱 끄면 게임 서버(3000번)도 닫힘');
}

(async () => {
  try {
    if (!process.env.SMOKE_SKIP_TUNNEL) await tunnelOnly();
    if (process.argv[2]) await appRun(process.argv[2]);
  } catch (e) { console.error(e); failed++; }
  console.log(failed ? `\n실패 ${failed}건` : '\n모두 통과');
  process.exit(failed ? 1 : 0);
})();
