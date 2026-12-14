// 집 PC 상시 서버 실행기: 게임 서버 + Cloudflare 터널을 창 없이 켜 두고, 꺼지면 다시 켬
// PC 앱(desktop/)과 같은 서버·터널 코드를 쓰지만 창이 없어서 로그인할 때 저절로 켜 둘 수 있음
//
//   node home-server/run.cjs              설정 파일(home-server/config.json)대로 실행
//   node home-server/run.cjs --status     지금 주소·상태만 보여 주고 끝
//
// 설정은 node home-server/setup.cjs 가 물어보고 만들어 줌 (README.md 참고)
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { fork } = require('child_process');
const https = require('https');
const { TunnelManager, probeUrl } = require('../desktop/tunnel-manager.cjs');

const HERE = __dirname;
const ROOT = path.join(HERE, '..');
const CONFIG = process.env.HN_HOME_CONFIG || path.join(HERE, 'config.json');
const DATA = process.env.HN_HOME_DATA || path.join(HERE, 'data'); // 로그·상태 파일 (git 에 안 올라감. HN_HOME_DATA 는 시험용)
const LOG = path.join(DATA, 'home-server.log');
const STATE = path.join(DATA, 'status.json');
const ADDR_TXT = process.env.HN_HOME_DATA ? path.join(DATA, '지금-주소.txt') : path.join(HERE, '지금-주소.txt');
// 시험용(test/home-server.js): 가짜 cloudflared 로 실행. 터널 주소 확인(인터넷 접속)도 건너뜀
const FAKE_CF = process.env.HN_HOME_TEST_FAKE_CF || '';

function readConfig() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch (e) {
    if (e.code !== 'ENOENT') { console.error(`설정 파일을 읽지 못했어요 (${CONFIG}): ${e.message}`); process.exit(2); }
  }
  const mode = ['quick', 'fixed', 'none'].includes(c.mode) ? c.mode : 'quick';
  return {
    mode,                                       // quick: 계정 없는 빠른 터널 / fixed: 고정 주소 / none: 터널 없이 같은 와이파이만
    port: Number.isInteger(c.port) && c.port > 0 && c.port < 65536 ? c.port : 3000,
    publicUrl: cleanUrl(c.publicUrl),          // fixed: https://holdem.example.com
    tunnelToken: typeof c.tunnelToken === 'string' ? c.tunnelToken.trim() : '', // fixed: 비우면 cloudflared 를 따로(서비스로) 켜 둔 것으로 봄
    password: typeof c.password === 'string' ? c.password : '',               // 서버 암호 (선택)
    cloudflared: typeof c.cloudflared === 'string' ? c.cloudflared : '',
    roomList: c.roomList !== false,
    // 주소 알림판(선택): 빠른 터널 주소가 바뀔 때마다 GitHub 비밀 Gist 에 새 주소를 적어 둠 → 앱이 알림판에서 새 주소를 읽어 감
    boardToken: typeof c.boardToken === 'string' ? c.boardToken.trim() : '',
    boardId: typeof c.boardId === 'string' && /^[0-9a-f]{20,40}$/.test(c.boardId) ? c.boardId : '',
  };
}
function cleanUrl(v) {
  try { const u = new URL(String(v || '').trim()); return u.protocol === 'https:' && !u.port && !u.search && !u.hash && (u.pathname === '/' || !u.pathname) ? u.origin : ''; } catch (e) { return ''; }
}

// ---------- 기록 ----------
fs.mkdirSync(DATA, { recursive: true });
function rotate() {
  try { if (fs.statSync(LOG).size > 4 * 1024 * 1024) fs.renameSync(LOG, LOG + '.1'); } catch (e) {}
}
rotate();
let logStream = fs.createWriteStream(LOG, { flags: 'a' });
function log(...a) {
  const s = `${new Date().toISOString()} ${a.join(' ')}`;
  console.log(s);
  try { logStream.write(s + '\n'); } catch (e) {}
}
setInterval(() => { rotate(); try { if (!fs.existsSync(LOG)) { logStream.end(); logStream = fs.createWriteStream(LOG, { flags: 'a' }); } } catch (e) {} }, 3600000).unref();

function lanUrls(port) {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) {
    if (a.family === 'IPv4' && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) out.push(`http://${a.address}:${port}`);
  }
  return out.slice(0, 4);
}

// ---------- 상태 보기 ----------
if (process.argv.includes('--status')) {
  let st = null;
  try { st = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (e) {}
  if (!st) { console.log('아직 한 번도 켜진 적이 없어요 (또는 상태 파일이 없어요)'); process.exit(0); }
  console.log(`마지막 기록: ${st.at}`);
  console.log(`게임 서버: ${st.server}  (이 PC: http://localhost:${st.port})`);
  console.log(`인터넷 주소: ${st.tunnel.url || '(없음)'}  상태: ${st.tunnel.state}${st.tunnel.error ? ' · ' + st.tunnel.error : ''}`);
  if (st.board) console.log(`주소 알림판: ${st.board}`);
  for (const u of st.lan || []) console.log(`같은 와이파이: ${u}`);
  process.exit(0);
}

const cfg = readConfig();
log(`시작: 모드=${cfg.mode} 포트=${cfg.port}${cfg.publicUrl ? ' 주소=' + cfg.publicUrl : ''}${cfg.password ? ' 서버암호=있음' : ''}`);
if (cfg.mode === 'fixed' && !cfg.publicUrl) { log('고정 주소 모드인데 publicUrl 이 없어요. node home-server/setup.cjs 로 다시 설정해 주세요'); process.exit(2); }

// ---------- 게임 서버 ----------
let srv = null, srvState = 'starting', stopping = false, srvFails = 0, srvStarted = 0;
let tunnelInfo = { state: cfg.mode === 'none' ? 'off' : 'starting', url: '', slow: false, error: '' };

function startServer() {
  if (stopping) return;
  const env = {
    ...process.env, PORT: String(cfg.port), HN_DESKTOP: '1', NODE_ENV: 'production', HN_PARENT_PID: String(process.pid),
    HN_PUBLIC_URL: cfg.mode === 'fixed' ? cfg.publicUrl : '', HN_SERVER_PASSWORD: cfg.password, HN_ROOM_LIST: cfg.roomList ? '1' : '0',
  };
  for (const k of ['HN_OPEN', 'HN_TEST', 'HN_TIME_SCALE', 'TURN_MS']) delete env[k]; // 시험용 설정이 실수로 켜지지 않게
  srvStarted = Date.now();
  srv = fork(path.join(ROOT, 'server.js'), [], { env, cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true });
  srv.stdout.on('data', b => String(b).split(/\r?\n/).filter(Boolean).forEach(l => log('[서버] ' + l)));
  srv.stderr.on('data', b => String(b).split(/\r?\n/).filter(Boolean).forEach(l => log('[서버 오류] ' + l)));
  srv.on('message', m => {
    if (!m || typeof m !== 'object') return;
    if (m.type === 'listening') { srvState = 'ready'; srvFails = 0; log(`게임 서버 켜짐: http://localhost:${m.port}`); sendTunnel(); writeStatus(); }
    else if (m.type === 'error') { srvState = 'failed'; log(`게임 서버를 열지 못했어요: ${m.code}${m.code === 'EADDRINUSE' ? ` (${cfg.port}번 포트를 다른 프로그램이 쓰고 있어요. PC 앱이 켜져 있으면 끄거나, 설정에서 포트를 바꿔 주세요)` : ''}`); }
    else if (m.type === 'tunnelRetry') { log('방장 화면에서 인터넷 주소 다시 시도'); tunnel?.retry(); }
  });
  srv.on('exit', (code, sig) => {
    srv = null;
    if (stopping) return;
    srvState = 'restarting';
    srvFails = Date.now() - srvStarted > 60000 ? 1 : srvFails + 1;
    const wait = Math.min(60000, 2000 * 2 ** Math.min(5, srvFails - 1));
    log(`게임 서버가 꺼졌어요 (code=${code} sig=${sig}). ${Math.round(wait / 1000)}초 뒤 다시 켜요`);
    writeStatus();
    setTimeout(startServer, wait);
  });
}
function sendTunnel() {
  if (!srv || !srv.connected) return;
  try {
    if (tunnel?.proc?.pid) srv.send({ type: 'tunnelPid', pid: tunnel.proc.pid });
    srv.send({ type: 'tunnel', ...tunnelInfo });
    if (boardUrl) srv.send({ type: 'board', url: boardUrl });
  } catch (e) {}
}

// ---------- 터널 ----------
function findCloudflared() {
  const exe = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
  const cands = [
    cfg.cloudflared, process.env.HN_CLOUDFLARED,
    path.join(ROOT, 'desktop', 'bin', `${process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'mac' : 'linux'}-${process.arch}`, exe),
    ...(process.platform === 'win32'
      ? [path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'cloudflared', exe), path.join(process.env.ProgramFiles || 'C:\\Program Files', 'cloudflared', exe),
         path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', exe)]
      : ['/opt/homebrew/bin/cloudflared', '/usr/local/bin/cloudflared', '/usr/bin/cloudflared']),
  ].filter(Boolean);
  for (const c of cands) { try { if (fs.statSync(c).isFile()) return c; } catch (e) {} }
  // PATH 에서 찾기
  for (const d of String(process.env.PATH || '').split(path.delimiter)) {
    const c = path.join(d, exe);
    try { if (d && fs.statSync(c).isFile()) return c; } catch (e) {}
  }
  return '';
}

const ERR = {
  notfound: 'cloudflared 를 찾지 못했어요. 안내서의 "cloudflared 설치"를 해 주세요',
  badtoken: '터널 토큰이 맞지 않아요. Cloudflare 대시보드에서 토큰을 다시 복사해 setup 을 다시 해 주세요',
  ratelimit: 'Cloudflare 가 잠시 막았어요 (너무 자주 새로 만듦). 조금 뒤 다시 열어요',
};
let tunnel = null, probeTimer = null;
function onTunnel(s) {
  tunnelInfo = { state: s.state, url: s.url || '', slow: !!s.slow, error: s.error || '', ...(s.limited ? { limited: true } : {}) };
  log(`인터넷 주소 상태: ${s.state}${s.url ? ' ' + s.url : ''}${s.error ? ' (' + (ERR[s.error] || s.error) + ')' : ''}`);
  sendTunnel(); writeStatus();
  if (s.state === 'ready' && s.url) postBoard(s.url);
  // 실패로 멈췄어도 상시 서버라 포기하지 않음: 토큰이 틀린 게 아니면 10분 뒤 처음부터 다시
  if (s.state === 'failed' && tunnel && s.error !== 'badtoken' && s.error !== 'notfound') setTimeout(() => { if (!stopping && tunnelInfo.state === 'failed') tunnel.retry(); }, 600000).unref();
}
function startTunnel() {
  if (cfg.mode === 'none') return;
  if (cfg.mode === 'fixed' && !cfg.tunnelToken) {
    // cloudflared 를 Cloudflare 안내대로 서비스로 따로 켜 둔 경우: 주소가 열리는지만 주기적으로 확인
    const check = async () => {
      let ok = false;
      try { ok = await probeUrl(cfg.publicUrl, 8000); } catch (e) {}
      const st = ok ? 'ready' : tunnelInfo.state === 'ready' ? 'retrying' : 'starting';
      if (st !== tunnelInfo.state) onTunnel({ state: st, url: ok ? cfg.publicUrl : '', error: ok ? '' : 'unreachable' });
      probeTimer = setTimeout(check, ok ? 60000 : 15000);
    };
    probeTimer = setTimeout(check, 3000);
    return;
  }
  const bin = FAKE_CF ? process.execPath : findCloudflared();
  if (!bin) { onTunnel({ state: 'failed', url: '', error: 'notfound' }); return; }
  log(`cloudflared: ${FAKE_CF ? '(시험용 가짜) ' + FAKE_CF : bin}`);
  tunnel = new TunnelManager({ bin, port: cfg.port, dir: DATA, fixed: cfg.mode === 'fixed' ? { url: cfg.publicUrl, token: cfg.tunnelToken } : null,
    ...(FAKE_CF ? { preArgs: [FAKE_CF], probe: async () => true } : {}) });
  tunnel.on('state', onTunnel);
  tunnel.on('spawn', pid => { try { srv?.connected && srv.send({ type: 'tunnelPid', pid }); } catch (e) {} });
  tunnel.on('log', s => { try { logStream.write('[cloudflared] ' + s + '\n'); } catch (e) {} });
  tunnel.start();
}

// ---------- 주소 알림판 (GitHub 비밀 Gist) ----------
// 파일 하나(holdem-night.md)에 지금 주소를 적음. 브라우저로 열면 누를 수 있는 링크로 보이고,
// 안드로이드 앱은 맨 아래 hn-server 줄을 읽어 새 주소로 바로 들어감 (앱은 trycloudflare·같은 와이파이 주소만 받음)
const BOARD_FILE = 'holdem-night.md';
let boardUrl = '', boardPosted = '', boardTimer = null, boardFails = 0;
function gh(method, p, body) {
  return new Promise(resolve => {
    const data = body ? JSON.stringify(body) : null;
    const req = https.request({ host: 'api.github.com', path: p, method, timeout: 15000, headers: {
      Authorization: `Bearer ${cfg.boardToken}`, Accept: 'application/vnd.github+json', 'User-Agent': 'HoldemNight-HomeServer', 'X-GitHub-Api-Version': '2022-11-28',
      ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) } }, res => {
      let t = ''; res.setEncoding('utf8');
      res.on('data', c => { if (t.length < 200000) t += c; });
      res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch (e) {} resolve({ status: res.statusCode, json: j }); });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', e => resolve({ status: 0, error: e.message }));
    if (data) req.write(data);
    req.end();
  });
}
function boardText(url) {
  return [
    '# 홀덤 나잇 서버 주소', '',
    `지금 주소: [${url}](${url})`, '',
    `바뀐 시각: ${new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })} (한국 시간)`, '',
    '홀덤 나잇 안드로이드 앱에 이 알림판 링크를 한 번 넣어 두면, 주소가 바뀌어도 앱이 알아서 새 주소로 들어가요.', '',
    `<!-- hn-server: ${url} -->`, '',
  ].join('\n');
}
function saveBoardId(id) {
  try { const c = JSON.parse(fs.readFileSync(CONFIG, 'utf8')); c.boardId = id; fs.writeFileSync(CONFIG, JSON.stringify(c, null, 2) + '\n', { mode: 0o600 }); } catch (e) { log('알림판 번호를 설정 파일에 저장하지 못했어요: ' + e.message); }
}
async function postBoard(url) {
  if (!cfg.boardToken || url === boardPosted) return;
  clearTimeout(boardTimer);
  const files = { [BOARD_FILE]: { content: boardText(url) } };
  let r = cfg.boardId ? await gh('PATCH', `/gists/${cfg.boardId}`, { files }) : null;
  if (!r || r.status === 404) {
    if (r) log('알림판을 찾지 못해서 새로 만들어요');
    r = await gh('POST', '/gists', { description: '홀덤 나잇 서버 주소 알림판', public: false, files });
    if (r.status === 201 && r.json && /^[0-9a-f]{20,40}$/.test(r.json.id || '')) { cfg.boardId = r.json.id; saveBoardId(cfg.boardId); }
  }
  if (r.status === 200 || r.status === 201) {
    boardPosted = url; boardFails = 0;
    boardUrl = (r.json && typeof r.json.html_url === 'string' && /^https:\/\/gist\.github\.com\/[\w-]+\/[0-9a-f]+$/.test(r.json.html_url)) ? r.json.html_url : `https://gist.github.com/${cfg.boardId}`;
    log(`주소 알림판에 새 주소를 적었어요: ${boardUrl}`);
    try { srv?.connected && srv.send({ type: 'board', url: boardUrl }); } catch (e) {}
    writeStatus();
    return;
  }
  boardFails++;
  const why = r.status === 401 ? '토큰이 틀렸거나 만료됐어요' : r.status === 403 || r.status === 404 ? '토큰에 Gist 쓰기 권한이 없어요' : `오류 ${r.status || r.error}`;
  log(`주소 알림판에 적지 못했어요 (${why}). ${boardFails < 10 ? '1분 뒤 다시 해 볼게요' : '그만할게요'}`);
  if (r.status !== 401 && boardFails < 10) boardTimer = setTimeout(() => postBoard(url), 60000);
}

// ---------- 지금 상태를 파일로 (다른 창에서 --status 로 보거나, 지금-주소.txt 를 열어 봄) ----------
function writeStatus() {
  const lan = lanUrls(cfg.port);
  const st = { at: new Date().toISOString(), pid: process.pid, port: cfg.port, mode: cfg.mode, server: srvState, tunnel: tunnelInfo, lan, board: boardUrl };
  try { fs.writeFileSync(STATE, JSON.stringify(st, null, 2)); } catch (e) {}
  const lines = [
    '홀덤 나잇 집 PC 서버 (이 파일은 저절로 바뀌어요)',
    `바뀐 시각: ${new Date().toLocaleString('ko-KR')}`,
    '',
    `인터넷 주소: ${tunnelInfo.state === 'ready' ? tunnelInfo.url : cfg.mode === 'none' ? '(끔: 같은 와이파이만)' : `(준비 중: ${tunnelInfo.state}${tunnelInfo.error ? ', ' + (ERR[tunnelInfo.error] || tunnelInfo.error) : ''})`}`,
    ...(cfg.mode === 'quick' ? ['  ※ 빠른 터널 주소는 PC를 다시 켜거나 연결이 끊기면 바뀌어요. 고정 주소가 필요하면 안내서의 "고정 주소" 를 보세요'] : []),
    ...(boardUrl ? [`주소 알림판: ${boardUrl}  (친구 앱에 한 번만 넣어 두면 주소가 바뀌어도 알아서 따라가요)`] : []),
    ...lan.map(u => `같은 와이파이: ${u}`),
    `이 PC에서: http://localhost:${cfg.port}`,
  ];
  try { fs.writeFileSync(ADDR_TXT, '\ufeff' + lines.join(os.EOL) + os.EOL); } catch (e) {}
}

// ---------- 끄기 ----------
function shutdown(why) {
  if (stopping) return;
  stopping = true;
  log(`끄는 중 (${why})`);
  clearTimeout(probeTimer);
  try { tunnel?.stop(); } catch (e) {}
  try { srv?.kill(); } catch (e) {}
  tunnelInfo = { state: 'off', url: '', slow: false, error: '' }; srvState = 'off';
  writeStatus();
  setTimeout(() => process.exit(0), 800);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGHUP', () => shutdown('SIGHUP'));
process.on('uncaughtException', e => { log('예상 못 한 오류: ' + (e && e.stack || e)); });

// 한 번에 하나만: 이미 켜진 실행기가 있으면 그냥 끝냄 (로그인 자동 실행과 직접 실행이 겹쳐도 포트·터널이 둘이 되지 않게)
// pid 파일 대신 이름 붙은 파이프(윈도)·소켓 파일(맥)을 열어 둠: 실행기가 갑자기 꺼져도 남은 파일 때문에 못 켜지는 일이 없음
const net = require('net');
const LOCK = process.platform === 'win32' ? `\\\\.\\pipe\\holdemnight-home-${cfg.port}` : path.join(os.tmpdir(), `holdemnight-home-${process.getuid ? process.getuid() : 0}-${cfg.port}.sock`);
function takeLock(cb) {
  const lock = net.createServer(c => c.end(String(process.pid)));
  lock.on('error', e => {
    if (e.code !== 'EADDRINUSE') { log('잠금을 만들지 못했지만 계속해요: ' + e.code); return cb(); }
    const c = net.connect(LOCK);
    c.on('connect', () => { c.destroy(); console.log('이미 켜져 있어요. 상태 보기: node home-server/run.cjs --status'); process.exit(0); });
    c.on('error', () => { try { fs.unlinkSync(LOCK); } catch (e2) {} lock.listen(LOCK, cb); }); // 남은 소켓 파일 (예전 실행기가 갑자기 꺼짐)
  });
  lock.listen(LOCK, cb);
  lock.unref();
}

takeLock(() => {
  writeStatus();
  startServer();
  startTunnel();
});
