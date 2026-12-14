// 집 PC 상시 서버 실행기(home-server/run.cjs) 시험: 가짜 cloudflared 로 켜고, 주소·상태 파일, 서버 암호, 한 번에 하나만, 끄기
// node test/home-server.js
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { io } = require('socket.io-client');
const { PROTOCOL } = require('../src/protocol');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(ROOT, 'home-server/run.cjs');
let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(50); } return !!fn(); };
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const portOpen = port => new Promise(r => { const s = require('net').connect(port, '127.0.0.1'); s.on('connect', () => { s.destroy(); r(true); }); s.on('error', () => r(false)); });

(async () => {
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hn-home-'));
  const port = 7000 + Math.floor(Math.random() * 1500);
  const cfgFile = path.join(TMP, 'config.json');
  fs.writeFileSync(cfgFile, JSON.stringify({ mode: 'quick', port, password: 'home-pw-1', roomList: true }));
  const env = { ...process.env, HN_HOME_CONFIG: cfgFile, HN_HOME_DATA: TMP, HN_HOME_TEST_FAKE_CF: path.join(__dirname, 'fixtures/fake-cloudflared.js'), FAKE_CF: 'ok', HN_OPEN: '1' };
  const run = spawn(process.execPath, [RUN], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; run.stdout.on('data', d => (out += d)); run.stderr.on('data', d => (out += d));
  const STATUS = path.join(TMP, 'status.json');
  let sock = null;
  try {
    console.log('켜기 (빠른 터널 모드, 가짜 cloudflared)');
    ok(await until(() => readJson(STATUS)?.server === 'ready'), '게임 서버가 켜짐');
    ok(await until(() => readJson(STATUS)?.tunnel?.state === 'ready'), '인터넷 주소 준비됨');
    const st = readJson(STATUS);
    ok(/^https:\/\/[a-z0-9]+-fake-tunnel\.trycloudflare\.com$/.test(st?.tunnel?.url || ''), `상태 파일에 지금 주소 (${st?.tunnel?.url})`);
    const txt = fs.readFileSync(path.join(TMP, '지금-주소.txt'), 'utf8');
    ok(txt.includes(st.tunnel.url) && txt.includes('바뀌어요'), '지금-주소.txt 에 주소와 "주소가 바뀔 수 있음" 안내');
    ok(fs.readFileSync(path.join(TMP, 'home-server.log'), 'utf8').includes('서버암호=있음') && !fs.readFileSync(path.join(TMP, 'home-server.log'), 'utf8').includes('home-pw-1'), '기록에 암호 원문은 안 남음');

    console.log('게임 서버 설정이 그대로 전달됨');
    sock = io(`http://127.0.0.1:${port}`, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { pv: PROTOCOL } });
    const last = {}; sock.onAny((ev, d) => { last[ev] = d; });
    await until(() => last.hello);
    ok(last.hello?.lock === true && last.hello?.list === true, '서버 암호·방 목록 켜짐');
    await until(() => last.hello?.tunnel?.url || last.netinfo?.tunnel?.url);
    ok((last.hello?.tunnel?.url || last.netinfo?.tunnel?.url) === st.tunnel.url, '이 PC 화면에는 인터넷 주소를 알려 줌 (방장 화면의 주소 복사)');
    const r = await fetch(`http://127.0.0.1:${port}/api/health`).then(x => x.status).catch(() => 0);
    ok(r === 200 || r === 404, '웹 요청에 응답');

    console.log('한 번에 하나만');
    const second = spawn(process.execPath, [RUN], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out2 = ''; second.stdout.on('data', d => (out2 += d));
    const code2 = await new Promise(r => second.on('exit', c => r(c)));
    ok(code2 === 0 && out2.includes('이미 켜져 있어요'), '두 번째 실행은 바로 끝남');

    console.log('--status');
    const s3 = spawn(process.execPath, [RUN, '--status'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out3 = ''; s3.stdout.on('data', d => (out3 += d));
    await new Promise(r => s3.on('exit', r));
    ok(out3.includes(st.tunnel.url) && out3.includes(`localhost:${port}`), '지금 주소를 보여 줌');

    console.log('끄기');
    sock.close(); sock = null;
    run.kill('SIGTERM');
    await new Promise(r => run.on('exit', r));
    let closed = false;
    for (let i = 0; i < 40 && !closed; i++) { closed = !(await portOpen(port)); if (!closed) await sleep(100); }
    ok(closed, '게임 서버도 같이 꺼짐');
    ok(readJson(STATUS)?.tunnel?.state === 'off' && readJson(STATUS)?.server === 'off', '상태 파일: 꺼짐');
  } catch (e) {
    console.error(e); failed++;
  } finally {
    if (sock) sock.close();
    try { run.kill('SIGKILL'); } catch (e) {}
    if (failed) console.log(out.slice(-3000));
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  console.log(failed ? `\n${failed}개 실패` : '\n모두 통과');
  process.exit(failed ? 1 : 0);
})();
