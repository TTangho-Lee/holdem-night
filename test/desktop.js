// PC 앱(desktop/) 테스트: 외부 접속 링크(터널) 관리자와 서버-앱 연결. Electron 없이 돌림
//   - TunnelManager: 가짜 cloudflared(test/fixtures)로 주소 읽기, 준비 확인, 끊기면 다시 열기, 여러 번 실패하면 멈춤, 끄기
//   - server.js: 앱이 띄운 서버가 포트·접속 수를 알리고, 터널 상태를 이 PC에서 연 화면에만 알려 주는지
// node test/desktop.js
const { fork } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { io } = require('socket.io-client');
const { TunnelManager } = require('../desktop/tunnel-manager.cjs');
const { PROTOCOL } = require('../src/protocol');

const ROOT = path.join(__dirname, '..');
const FAKE = path.join(__dirname, 'fixtures', 'fake-cloudflared.js');
let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } return !!fn(); };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return false; } };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hn-desktop-'));
const fast = { urlTimeout: 800, probeEvery: 30, probeGiveUp: 400, backoff: [40, 60, 80], maxFails: 3, rateBackoff: [150, 300], rateMaxFails: 4 };

function manager(mode, extra = {}) {
  process.env.FAKE_CF = mode;
  const m = new TunnelManager({ bin: process.execPath, preArgs: [FAKE], port: 4321, dir: TMP, timing: fast, probe: async () => true, ...extra });
  m.states = [];
  m.on('state', s => m.states.push(s));
  return m;
}

async function tunnelTests() {
  console.log('외부 접속 링크 관리자 (가짜 cloudflared)');
  let m = manager('ok');
  m.start();
  ok(m.states[0]?.state === 'starting' && m.states[0].url === '', '켜자마자 starting, 주소는 아직 안 알림');
  ok(await until(() => m.state === 'ready'), '주소가 나오고 연결이 등록되면 ready');
  ok(/^https:\/\/[a-z0-9]+-fake-tunnel\.trycloudflare\.com$/.test(m.info().url), `기록에서 터널 주소를 읽음 (${m.info().url})`);
  ok(!m.states.some(s => s.state !== 'ready' && s.url), 'ready 전에는 어떤 상태에도 주소가 없음');
  ok(fs.readFileSync(path.join(TMP, 'cloudflared.yml'), 'utf8').includes('no-autoupdate: true'), '앱 전용 설정 파일을 줌 (사용자의 ~/.cloudflared/config.yml 을 따라가지 않게)');
  ok(m.logLines.some(l => l.includes('--config') === false && l.includes('Settings: map[config:' + path.join(TMP, 'cloudflared.yml'))), 'cloudflared 에 --config 로 그 파일을 넘김');
  ok(m.logLines.some(l => l.includes('url:http://127.0.0.1:4321')), '터널은 127.0.0.1:포트 로 이어짐');
  const pid = m.proc.pid;
  m.stop();
  ok(m.state === 'off' && m.info().url === '', 'stop() → off, 주소 지움');
  ok(await until(() => !alive(pid)), 'stop() 하면 cloudflared 가 꺼짐');

  // 준비된 뒤 끊기면 retrying → 새 주소로 다시 ready
  m = manager('okdie', {});
  process.env.FAKE_CF_LIFE = '250';
  m.start();
  ok(await until(() => m.state === 'ready'), '(끊기는 터널) 처음엔 ready');
  const first = m.info().url;
  ok(await until(() => m.states.some(s => s.state === 'retrying')), '끊기면 retrying');
  ok(await until(() => m.state === 'ready' && m.info().url !== first), '다시 열려서 새 주소로 ready');
  m.stop();

  // 계속 실패하면 failed 로 멈춤, retry() 로 다시
  m = manager('die');
  m.start();
  ok(await until(() => m.state === 'failed'), '계속 실패하면 failed 로 멈춤');
  ok(m.info().error === 'ratelimit', '429 기록을 읽어 이유를 ratelimit 으로 남김');
  ok(m.logLines.filter(l => l.includes('cloudflared 종료')).length === 4, 'Cloudflare 가 막을 때는 정해진 횟수(4번)만 실행');
  const waits = m.logLines.filter(l => l.includes('Cloudflare 가 잠시 막음'));
  ok(waits.length === 3, '막혔을 때는 더 오래 기다렸다 다시 (기록에 남김)');
  process.env.FAKE_CF = 'ok';
  m.retry();
  ok(m.state === 'starting', 'retry() → 처음부터 다시');
  ok(await until(() => m.state === 'ready'), 'retry() 뒤 ready');
  m.stop();

  // 주소가 끝내 안 나오면 다시 시작
  m = manager('silent');
  m.start();
  ok(await until(() => m.state === 'failed', 6000), '주소가 안 나오면 시간이 지나 다시 시작하고, 계속 그러면 failed');
  m.stop();

  // 확인이 안 되면 기다렸다가 slow 로 알림
  m = manager('ok', { probe: async () => false });
  m.start();
  ok(await until(() => m.state === 'ready'), '바깥에서 열리는지 확인이 계속 안 돼도 일정 시간 뒤 주소는 알림');
  ok(m.info().slow === true, '그때는 slow 표시');
  ok(m.states.filter(s => s.state === 'ready').length === 1, 'ready 는 한 번만 알림');
  m.stop();

  // slow 로 알린 뒤 늦게라도 열리면 slow 를 지움, 끝내 안 열리면 일정 시간 뒤 확인을 멈춤
  let late = false;
  m = manager('ok', { probe: async () => late, timing: { ...fast, probeLate: 500 } });
  m.start();
  ok(await until(() => m.state === 'ready' && m.info().slow), '(늦게 열리는 주소) 처음엔 slow 로 알림');
  late = true;
  ok(await until(() => m.state === 'ready' && !m.info().slow), '그 뒤 열리면 slow 를 지워서 다시 알림');
  ok(m.states.filter(s => s.state === 'ready').map(s => s.slow).join() === 'true,false', 'ready 알림은 slow 한 번, 열림 한 번');
  m.stop();
  let probes = 0;
  m = manager('ok', { probe: async () => { probes++; return false; }, timing: { ...fast, probeLate: 300 } });
  m.start();
  await until(() => m.state === 'ready');
  await sleep(900);
  const p1 = probes; await sleep(300);
  ok(probes === p1 && m.info().slow, '끝내 안 열리면 정해진 시간 뒤 확인을 멈춤 (주소는 slow 로 그대로)');
  m.stop();

  // cloudflared 가 없음
  m = new TunnelManager({ bin: path.join(TMP, 'no-such-cloudflared'), port: 1, dir: TMP, timing: fast });
  const st = [];
  m.on('state', s => st.push(s));
  m.start();
  ok(await until(() => m.state === 'failed'), 'cloudflared 가 없으면 failed');
  ok(m.info().error === 'notfound' && st.filter(s => s.state === 'starting').length === 1, '이유 notfound, 쓸데없이 다시 시도하지 않음');
  m.stop();
}

async function serverTests() {
  console.log('앱이 띄운 서버 (server.js)');
  const msgs = [];
  const srv = fork(path.join(ROOT, 'server.js'), [], { env: { ...process.env, PORT: '0', HN_DESKTOP: '1', HN_OPEN: '' }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  srv.on('message', m => msgs.push(m));
  let out = ''; srv.stdout.on('data', d => (out += d)); srv.stderr.on('data', d => (out += d));
  try {
    ok(await until(() => msgs.some(m => m.type === 'listening')), 'PORT=0 으로 띄우면 실제 열린 포트를 앱에 알림');
    const port = msgs.find(m => m.type === 'listening')?.port;
    ok(port > 0 && out.includes(`localhost:${port}`), `기록에도 실제 포트 (${port})`);
    const url = `http://127.0.0.1:${port}`;
    const cl = (headers = {}) => {
      const s = io(url, { transports: ['websocket'], extraHeaders: headers, reconnection: false, forceNew: true, auth: { pv: PROTOCOL } });
      s.last = {}; s.onAny((ev, d) => { s.last[ev] = d; });
      return s;
    };
    const host = cl();
    ok(await until(() => host.last.hello), '이 PC에서 연 화면이 hello 를 받음');
    ok(host.last.hello.tunnel?.state === 'starting' && host.last.hello.tunnel.url === '', 'hello 에 터널 상태(starting, 주소 없음)');
    const remote = cl({ 'cf-connecting-ip': '203.0.113.9' });
    ok(await until(() => remote.last.hello), '터널로 온 화면도 hello 를 받음');
    ok(remote.last.hello.tunnel === undefined && remote.last.hello.lan.length === 0, '터널로 온 화면에는 터널 상태·와이파이 주소를 안 알림');
    ok(await until(() => msgs.some(m => m.type === 'conns' && m.others === 1)), '다른 기기 접속 수를 앱에 알림 (1)');

    srv.send({ type: 'tunnel', state: 'starting', url: '', error: 'ratelimit' });
    ok(await until(() => host.last.netinfo?.tunnel?.limited === true), 'Cloudflare 가 막아 기다리는 중이면 방장 화면에 알림');
    srv.send({ type: 'tunnel', state: 'ready', url: 'https://happy-tiger-abc.trycloudflare.com', slow: false });
    ok(await until(() => host.last.netinfo?.tunnel?.state === 'ready'), '앱이 터널 준비를 알리면 방장 화면에 netinfo');
    ok(host.last.netinfo.tunnel.url === 'https://happy-tiger-abc.trycloudflare.com', 'netinfo 에 인터넷 주소');
    ok(!host.last.netinfo.tunnel.limited, '열리면 막힘 표시는 사라짐');
    await sleep(100);
    ok(remote.last.netinfo === undefined, '터널로 온 화면은 netinfo 를 못 받음');

    for (const bad of ['https://evil.example.com', 'https://trycloudflare.com.attacker.example', 'http://x.trycloudflare.com', 'https://a.trycloudflare.com:8443', 'javascript:alert(1)']) {
      host.last.netinfo = null;
      srv.send({ type: 'tunnel', state: 'ready', url: bad });
      await until(() => host.last.netinfo);
      ok(host.last.netinfo?.tunnel?.state === 'failed' && host.last.netinfo.tunnel.url === '', `이상한 주소는 받지 않음: ${bad}`);
    }
    host.last.netinfo = null;
    srv.send({ type: 'tunnel', state: 'starting', url: 'https://sneaky.trycloudflare.com' });
    await until(() => host.last.netinfo);
    ok(host.last.netinfo?.tunnel?.url === '', '준비 전(starting) 상태에는 주소를 싣지 않음');

    remote.emit('tunnelRetry');
    await sleep(150);
    ok(!msgs.some(m => m.type === 'tunnelRetry'), '터널로 온 화면은 터널 다시 시도를 못 함');
    host.emit('tunnelRetry');
    ok(await until(() => msgs.some(m => m.type === 'tunnelRetry')), '방장 화면의 다시 시도 → 앱에 전달');

    // PC 앱 설정 (집 서버로 들어가기 · 상시 서버 · 주소 알림판): 앱이 desk 를 보내기 전에는 요청을 받지 않음
    host.emit('desk', { op: 'alwaysOn', on: true });
    await sleep(150);
    ok(!msgs.some(m => m.type === 'deskOp'), '앱 설정이 오기 전(집 PC 서버 실행기 등)에는 설정 요청을 넘기지 않음');
    ok(host.last.hello.desk === undefined, '앱 설정이 없으면 hello 에 desk 없음');
    srv.send({ type: 'desk', home: 'https://gist.github.com/me/' + 'a'.repeat(32), board: false, alwaysOn: false, autostart: false, extra: 'x' });
    ok(await until(() => host.last.netinfo?.desk), '앱 설정을 방장 화면에 알림');
    ok(host.last.netinfo.desk.home.startsWith('https://gist.github.com/') && host.last.netinfo.desk.alwaysOn === false && !('extra' in host.last.netinfo.desk), '앱 설정은 정해진 칸만');
    await sleep(100);
    ok(remote.last.netinfo?.desk === undefined, '터널로 온 화면은 앱 설정을 못 받음');
    const h2 = cl();
    ok(await until(() => h2.last.hello), '새로 연 화면');
    ok(h2.last.hello.desk?.home === host.last.netinfo.desk.home, '새로 연 방장 화면 hello 에도 앱 설정');
    h2.close();
    const ops = () => msgs.filter(m => m.type === 'deskOp');
    remote.emit('desk', { op: 'alwaysOn', on: true });
    remote.emit('desk', { op: 'home', input: 'x', url: 'https://evil.example.com' });
    remote.emit('desk', { op: 'board', token: 'ghp_' + 'a'.repeat(36) });
    await sleep(150);
    ok(ops().length === 0, '터널로 온 화면은 앱 설정을 못 바꿈 (상시 서버·집 서버·알림판 토큰)');
    host.emit('desk', { op: 'alwaysOn', on: true });
    ok(await until(() => ops().some(m => m.op === 'alwaysOn' && m.on === true)), '방장 화면의 상시 서버 켜기 → 앱에 전달');
    host.emit('desk', { op: 'home', input: ' https://home-pc.trycloudflare.com ', url: 'https://home-pc.trycloudflare.com' });
    ok(await until(() => ops().some(m => m.op === 'home' && m.url === 'https://home-pc.trycloudflare.com' && m.input === 'https://home-pc.trycloudflare.com')), '집 서버로 들어가기 → 앱에 주소와 넣은 글 전달');
    host.emit('desk', { op: 'home', input: 'http://192.168.0.5:3000', url: 'http://192.168.0.5:3000' });
    ok(await until(() => ops().some(m => m.op === 'home' && m.url === 'http://192.168.0.5:3000')), '같은 와이파이 집 서버 주소도 전달');
    const nBefore = ops().length;
    host.last.netinfo = null;
    for (const bad of ['javascript:alert(1)', 'http://evil.example.com', 'https://evil.example.com/path', 'https://evil.example.com:8443', 'file:///etc/passwd']) host.emit('desk', { op: 'home', input: bad, url: bad });
    ok(await until(() => host.last.netinfo?.desk?.homeErr === 'bad'), '이상한 집 서버 주소는 화면에 bad 로 알림');
    await sleep(100);
    ok(ops().length === nBefore, '이상한 집 서버 주소는 앱에 넘기지 않음');
    host.last.netinfo = null;
    host.emit('desk', { op: 'board', token: 'not a token!' });
    ok(await until(() => /토큰/.test(host.last.netinfo?.desk?.boardErr || '')), '토큰 모양이 아니면 화면에 알림');
    host.emit('desk', { op: 'board', token: ' github_pat_' + 'A1b_'.repeat(10) + ' ' });
    ok(await until(() => ops().some(m => m.op === 'board' && m.token === 'github_pat_' + 'A1b_'.repeat(10))), '알림판 토큰 → 앱에 전달 (앞뒤 공백 지움)');
    host.emit('desk', { op: 'board', token: '' });
    ok(await until(() => ops().some(m => m.op === 'board' && m.token === '')), '알림판 끊기 → 앱에 전달');
    // 고정 링크 페이지의 "PC 앱으로 열기"로 받은 링크를 로비가 풀어 준 결과 → 앱에 open
    const TK = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde';
    remote.emit('desk', { op: 'open', url: 'https://friend.trycloudflare.com', room: 'AB12', token: TK });
    await sleep(120);
    ok(!ops().some(m => m.op === 'open'), '터널로 온 화면은 받은 링크 열기를 못 시킴');
    host.emit('desk', { op: 'open', url: 'https://home-pc.trycloudflare.com', room: 'AB12', token: TK, extra: 1 });
    ok(await until(() => ops().some(m => m.op === 'open' && m.url === 'https://home-pc.trycloudflare.com' && m.room === 'AB12' && m.token === TK && !('extra' in m))), '받은 링크 → 앱에 서버·방·초대 토큰 전달 (정해진 칸만)');
    host.emit('desk', { op: 'open', url: 'http://192.168.0.5:3000', room: 'ab12', token: 'short' });
    ok(await until(() => ops().some(m => m.op === 'open' && m.url === 'http://192.168.0.5:3000' && m.room === '' && m.token === '')), '이상한 방 번호·토큰은 빼고 서버 로비로');
    const nOpen = ops().filter(m => m.op === 'open').length;
    for (const bad of ['javascript:alert(1)', 'https://evil.example.com/x', 'file:///etc/passwd', 'http://8.8.8.8:3000']) host.emit('desk', { op: 'open', url: bad, room: 'AB12', token: TK });
    await sleep(150);
    ok(ops().filter(m => m.op === 'open').length === nOpen, '이상한 서버 주소면 앱에 넘기지 않음');
    // 앱을 켜자마자 집 서버로: 로비가 알림판에서 읽은 주소 → 앱이 켜져 있는지 보고 엶 / 그만두기
    remote.emit('desk', { op: 'auto', url: 'https://friend.trycloudflare.com' });
    await sleep(120);
    ok(!ops().some(m => m.op === 'auto'), '터널로 온 화면은 집 서버로 바로 들어가기를 못 시킴');
    host.emit('desk', { op: 'auto', url: 'https://home-pc.trycloudflare.com', extra: 1 });
    ok(await until(() => ops().some(m => m.op === 'auto' && m.url === 'https://home-pc.trycloudflare.com' && !('extra' in m))), '켜자마자 집 서버로 → 앱에 주소 전달 (정해진 칸만)');
    const nAuto = ops().filter(m => m.op === 'auto').length;
    for (const bad of ['javascript:alert(1)', 'https://evil.example.com/x', 'http://8.8.8.8:3000', '']) host.emit('desk', { op: 'auto', url: bad });
    await sleep(150);
    ok(ops().filter(m => m.op === 'auto').length === nAuto, '이상한 주소면 앱에 넘기지 않음');
    host.emit('desk', { op: 'autoCancel' });
    ok(await until(() => ops().some(m => m.op === 'autoCancel')), "'이 PC에서 방 열기' → 앱에 그만두기 전달");
    srv.send({ type: 'desk', home: '', board: false, alwaysOn: false, autostart: false, auto: 'off' });
    ok(await until(() => host.last.netinfo?.desk?.auto === 'off'), "앱이 '집 서버가 꺼져 있어요'를 알리면 이 PC 화면에 전달");
    srv.send({ type: 'desk', home: '', board: false, alwaysOn: false, autostart: false, auto: '<b>x' });
    ok(await until(() => host.last.netinfo?.desk?.auto === ''), '정해진 상태가 아니면 비움');
    ok(!JSON.stringify(host.last).includes('A1b_A1b_'), '토큰을 화면에 다시 보내지 않음');

    // 고정 링크: 앱이 '페이지가 이 알림판을 읽는다'고 확인했을 때만 모든 화면에 알림 (초대 링크 앞부분)
    const GB = 'https://gist.github.com/me/' + 'b'.repeat(32), PH = 'https://ttangho-lee.github.io/holdem-night/';
    host.last.netinfo = null; remote.last.netinfo = null;
    srv.send({ type: 'board', url: GB, pages: false });
    ok(await until(() => host.last.netinfo?.board === GB), '알림판 링크는 이 PC 방장 화면에');
    ok(host.last.netinfo.fixed === '' && remote.last.netinfo == null, '연결 안 된 고정 링크는 아무에게도 안 알림');
    srv.send({ type: 'board', url: GB, pages: true });
    ok(await until(() => host.last.netinfo?.fixed === PH && remote.last.netinfo?.fixed === PH), '연결되면 고정 링크를 모든 화면에 알림');
    ok(remote.last.netinfo.board === undefined, '터널로 온 화면에는 알림판 링크는 안 보냄');
    const h3 = cl({ 'cf-connecting-ip': '203.0.113.10' });
    ok(await until(() => h3.last.hello) && h3.last.hello.fixed === PH, '새로 들어온 화면 hello 에도 고정 링크');
    h3.close();
    srv.send({ type: 'board', url: '', pages: true });
    ok(await until(() => remote.last.netinfo?.fixed === ''), '알림판을 끊으면 고정 링크도 거둠');

    remote.close();
    ok(await until(() => msgs.filter(m => m.type === 'conns').pop()?.others === 0), '다른 기기가 나가면 0');
    host.close();

    // 웹 서버(npm start)로 띄우면 터널 이야기는 없음
    const plain = fork(path.join(ROOT, 'server.js'), [], { env: { ...process.env, PORT: '0', HN_DESKTOP: '' }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    const pm = []; plain.on('message', m => pm.push(m));
    let pout = ''; plain.stdout.on('data', d => (pout += d));
    await until(() => /localhost:(\d+)/.test(pout));
    const pport = +pout.match(/localhost:(\d+)/)[1];
    const s = io(`http://127.0.0.1:${pport}`, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { pv: PROTOCOL } });
    let h = null; s.on('hello', d => (h = d));
    await until(() => h);
    ok(h && h.tunnel === undefined, '그냥 npm start 로 띄운 서버는 터널 상태를 안 보냄');
    ok(pm.length === 0, '앱 모드가 아니면 부모 프로세스에 메시지를 안 보냄');
    s.close(); plain.kill();
  } finally { srv.kill(); }
}

async function staticTests() {
  console.log('폰·태블릿 홈 화면 추가 (manifest)');
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'client/manifest.webmanifest'), 'utf8'));
  ok(man.start_url && man.icons?.some(i => i.sizes === '512x512') && man.icons.some(i => i.sizes === '192x192'), 'manifest 에 시작 주소와 192·512 아이콘');
  ok(man.icons.every(i => fs.existsSync(path.join(ROOT, 'client', i.src))), '아이콘 파일이 다 있음');
  const html = fs.readFileSync(path.join(ROOT, 'client/index.html'), 'utf8');
  ok(html.includes('rel="manifest"') && html.includes('apple-touch-icon'), 'index.html 이 manifest 와 아이폰 아이콘을 가리킴');
  const pkg = require('../package.json');
  ok(pkg.main === 'desktop/main.cjs' && pkg.scripts.start === 'node server.js', 'Electron 시작 파일은 desktop/main.cjs, 웹 서버 시작(npm start)은 그대로');
  ok(!pkg.dependencies.electron && pkg.devDependencies.electron, 'Electron 은 개발용 의존성 (웹 서버 배포에 안 들어감)');
  // electron-builder 는 node_modules 안 examples 폴더를 기본으로 빼므로, 화면이 쓰는 three 부가 파일을 따로 넣어야 함
  const jsm = pkg.build.files.find(f => typeof f === 'object' && f.from === 'node_modules/three/examples/jsm');
  const need = new Set(), todo = [];
  const clientDir = path.join(__dirname, '../client');
  for (const f of fs.readdirSync(path.join(clientDir, 'js'))) {
    for (const m of fs.readFileSync(path.join(clientDir, 'js', f), 'utf8').matchAll(/from 'three\/addons\/([^']+)'/g)) todo.push(m[1]);
  }
  const jsmDir = path.join(__dirname, '../node_modules/three/examples/jsm');
  while (todo.length) {
    const f = path.posix.normalize(todo.pop());
    if (need.has(f)) continue;
    need.add(f);
    for (const m of fs.readFileSync(path.join(jsmDir, f), 'utf8').matchAll(/from '(\.[^']+)'/g)) todo.push(path.posix.join(path.posix.dirname(f), m[1]));
  }
  const missing = [...need].filter(f => !jsm || !jsm.filter.includes(f));
  ok(need.size > 0 && missing.length === 0, `설치 파일에 three 부가 파일(${need.size}개)이 다 들어감` + (missing.length ? ' — 빠짐: ' + missing.join(', ') : ''));
}

(async () => {
  try { await tunnelTests(); await serverTests(); await staticTests(); }
  catch (e) { console.error(e); failed++; }
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(failed ? `\n${failed}개 실패` : '\nPC 앱 테스트 모두 통과');
  process.exit(failed ? 1 : 0);
})();
