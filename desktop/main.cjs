// Holdem Night PC 앱 (방장용): 앱을 켜면
//   1) 게임 서버(server.js)를 따로 띄움 (포트 3000, 쓰는 중이면 빈 포트)
//   2) 외부 접속 링크(Cloudflare 빠른 터널)를 엶 → 준비되면 방장 화면의 초대 창 맨 위에 '인터넷' 주소로 나옴
//   3) 창에 게임 화면(http://127.0.0.1:포트)을 엶 → 방장은 바로 방을 만들고 초대 링크·QR을 보냄
// 앱을 닫으면 서버와 터널도 같이 꺼짐. 단 '이 PC를 상시 서버로'를 켜면 창을 닫아도 트레이에서 계속 돌고, 로그인할 때 자동으로 켜짐.
// 고정 링크 페이지의 "PC 앱으로 열기"(holdemnight://open?u=<링크>): 이 창의 로비가 그 링크의 알림판을 읽어 지금 서버 로비(방 링크면 그 방)로 들어감.
// 앱을 켜면: 저장한 집 서버, 없으면 앱에 넣어 둔 집 서버(고정 링크와 같은 알림판, client/js/home-config.js)가 켜져 있는지 보고 바로 그 로비로 들어감.
//   꺼져 있으면 이 PC 로비에 '집 서버가 꺼져 있어요'를 보여 주고 방장 모드는 그대로. 이 PC가 상시 서버(또는 알림판에 적는 PC)면 건너뜀
// 로비 맨 위 '집 서버로 들어가기': 집 PC에서 늘 켜 둔 서버(home-server/ 또는 상시 서버로 켠 이 앱)의 주소·알림판 링크를 저장해 두고 이 창에서 엶.
// 개발 중 실행: npm run app   /   설치 파일: npm run dist:win · dist:mac (desktop/README.md)
'use strict';
const { app, BrowserWindow, utilityProcess, session, shell, dialog, Menu, Tray, nativeImage, powerSaveBlocker, safeStorage, clipboard, net: enet } = require('electron');
const path = require('path');
const fs = require('fs');
const net = require('net');
const { TunnelManager } = require('./tunnel-manager.cjs');
const { Board } = require('../src/board.cjs');
const { APP_SCHEME, fromAppLink, appLinkFromArgs } = require('../src/applink.cjs');

const ROOT = path.join(__dirname, '..');
const PREFERRED_PORT = 3000;
const TITLE = "Hold'em Night";

let win = null, srv = null, tunnel = null, port = 0;
let others = 0;          // 다른 기기에서 접속한 수 (서버가 알려 줌)
let quitting = false, closeOk = false, srvRestarts = 0;
let logStream = null;
let tray = null, sleepBlock = -1, startHidden = false, board = null, boardErr = '', homeErr = '', trayTipShown = false;
// 앱 주소로 받은 링크 (게임 서버가 뜨면 연다) · 그 링크로 들어간 서버 (이 창에서 열어도 되는 곳에 잠깐 더함)
let pendingLink = appLinkFromArgs(process.argv), visitUrl = '';
// 켜자마자 집 서버로: '' · 'checking'(켜져 있는지 확인 중) · 'off'(못 들어감). autoGen 은 확인을 그만둘 때 올림
let autoState = '', autoGen = 0;
// 로그인할 때 자동으로 켜진 경우: 창을 띄우지 않고 트레이에서만 (윈도는 인자로, 맥은 로그인 항목 정보로 앎)
const BACKGROUND = process.argv.includes('--hn-background');
// 집 서버 화면에서 '이 PC 로비로 돌아가기'를 누르면 가는 주소 (실제로는 열지 않고 앱이 가로챔. .invalid 는 어디에도 없는 주소)
const LOCAL_BACK = 'https://holdem-night.invalid/local';

if (!app.requestSingleInstanceLock()) { app.quit(); }
// 그래픽 드라이버가 막혀 있는 PC(오래된 노트북 등)에서도 3D 화면이 뜨도록 소프트웨어 WebGL 대체를 허용.
// 이 창은 우리 게임 주소만 열기 때문에(다른 사이트는 브라우저로 넘김) 낯선 페이지가 이걸 쓸 일은 없음.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
app.on('second-instance', (e, argv) => { showWin(); const l = appLinkFromArgs(argv); if (l) openAppLink(l); });
// 맥: 링크로 앱을 켜거나 켜져 있는 앱에 링크가 오면 open-url (준비 전에도 올 수 있어서 맨 앞에서 받음)
app.on('open-url', (e, url) => { e.preventDefault(); const l = fromAppLink(url); if (l) openAppLink(l); else log('앱 주소가 아님', String(url).slice(0, 80)); });
// 받은 링크 열기: 이 PC 로비를 ?go=link 로 열면 로비가 링크를 검사·해석해서 deskOp 'open' 으로 돌려줌 (링크는 # 뒤라 서버에 안 감)
function openAppLink(link) {
  pendingLink = link; startHidden = false;
  log('앱 주소로 받은 링크', link.replace(/#.*/, '#…'));
  flushAppLink();
}
function flushAppLink() {
  if (!pendingLink || !port || !srv || !win || win.isDestroyed()) return false;
  const l = pendingLink; pendingLink = '';
  showWin();
  win.loadURL(gameUrl() + '?go=link#' + encodeURIComponent(l)).catch(e => log('받은 링크 열기', e.code || e.message));
  return true;
}

function log(...a) {
  const s = `${new Date().toISOString()} ${a.join(' ')}\n`;
  if (!app.isPackaged) process.stdout.write(s);
  try { logStream?.write(s); } catch (e) {}
}

// ---------- 설정 (userData/settings.json) ----------
// home: 집 서버 칸에 넣은 글(주소나 알림판 링크) · homeUrl: 마지막으로 들어간 집 서버 주소 · alwaysOn: 상시 서버
// boardTok: 주소 알림판 GitHub 토큰 (이 PC 계정으로 암호화할 수 있으면 암호화) · boardId: 알림판 Gist 번호
let settings = { home: '', homeUrl: '', alwaysOn: false, boardTok: '', boardEnc: false, boardId: '' };
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
// 딜러 얼굴 묶음(공개 저장소에 없는 얼굴) 폴더: 이 PC가 서버일 때 여기 있는 d<번호>/head_celeb.jpg를 모두에게 보여 줌
const faceDir = () => path.join(app.getPath('userData'), 'dealer-faces');
function loadSettings() {
  try { settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch (e) {}
  if (!HOME_URL_RE.test(settings.homeUrl || '')) settings.homeUrl = '';
}
function saveSettings() {
  try { fs.mkdirSync(app.getPath('userData'), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2), { mode: 0o600 }); }
  catch (e) { log('설정 저장 실패', e.message); }
}
function boardToken() {
  if (!settings.boardTok) return '';
  if (!settings.boardEnc) return settings.boardTok;
  try { return safeStorage.decryptString(Buffer.from(settings.boardTok, 'base64')); } catch (e) { log('알림판 토큰을 풀지 못했어요', e.message); return ''; }
}
function setBoardToken(tok) {
  if (!tok) { settings.boardTok = ''; settings.boardEnc = false; }
  else if (safeStorage.isEncryptionAvailable()) { settings.boardTok = safeStorage.encryptString(tok).toString('base64'); settings.boardEnc = true; }
  else { settings.boardTok = tok; settings.boardEnc = false; } // 암호화를 못 쓰는 PC: 이 사용자만 읽을 수 있는 설정 파일에 그대로
  saveSettings();
}
// 집 서버로 받을 주소: https 도메인(포트 없음) 또는 같은 와이파이 주소. 서버(server.js)와 같은 규칙
const HOME_URL_RE = /^(?:https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}|http:\/\/(?:10|172|192)\.\d{1,3}\.\d{1,3}\.\d{1,3}(?::\d{1,5})?)$/;
const isHome = u => { try { const o = new URL(u).origin; return (!!settings.homeUrl && o === settings.homeUrl) || (!!visitUrl && o === visitUrl); } catch (e) { return false; } };

// 포트 고르기: 3000이 비었으면 3000 (같은 와이파이 주소가 매번 같게), 아니면 운영체제가 주는 빈 포트
function free(p) {
  return new Promise(resolve => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(p, '0.0.0.0', () => s.close(() => resolve(true)));
  });
}
async function pickPort() {
  if (await free(PREFERRED_PORT)) return PREFERRED_PORT;
  return new Promise(resolve => {
    const s = net.createServer();
    s.listen(0, '0.0.0.0', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

// cloudflared 찾기: 설치 파일에 넣은 것 → 개발 중 desktop/bin → 이 PC에 깔린 것
const OS = { win32: 'win', darwin: 'mac', linux: 'linux' }[process.platform] || process.platform;
function cloudflaredPath() {
  const exe = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
  const cands = [
    process.env.HN_CLOUDFLARED,
    app.isPackaged && path.join(process.resourcesPath, 'cloudflared', exe),
    path.join(__dirname, 'bin', `${OS}-${process.arch}`, exe),
    process.platform === 'darwin' && '/opt/homebrew/bin/cloudflared',
    process.platform === 'darwin' && '/usr/local/bin/cloudflared',
  ].filter(Boolean);
  for (const c of cands) { try { if (fs.statSync(c).isFile()) return c; } catch (e) {} }
  return exe; // PATH 에서 찾음 (없으면 '못 만들었어요' 로 표시)
}

function startServer() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, PORT: String(port), HN_DESKTOP: '1', NODE_ENV: 'production', HN_PARENT_PID: String(process.pid), HN_DEALER_FACES: faceDir() };
    for (const k of ['HN_OPEN', 'HN_TEST', 'HN_TIME_SCALE', 'TURN_MS']) if (!process.env.HN_DEV_KEEP_ENV) delete env[k]; // 테스트용 설정이 실수로 켜지지 않게
    srv = utilityProcess.fork(path.join(ROOT, 'server.js'), [], { env, stdio: 'pipe', serviceName: 'Holdem Night server' });
    srv.stdout?.on('data', d => log('[server]', String(d).trimEnd()));
    srv.stderr?.on('data', d => log('[server]', String(d).trimEnd()));
    let up = false;
    srv.on('message', m => {
      if (!m || typeof m !== 'object') return;
      if (m.type === 'listening') { up = true; port = m.port; sendTunnel(); sendDesk(); if (board?.url) srv.postMessage({ type: 'board', url: board.url, pages: board.pages }); resolve(); }
      else if (m.type === 'error') { if (!up) reject(new Error(m.code)); }
      else if (m.type === 'conns') { others = Math.max(0, m.others | 0); log('다른 기기 접속', others); updateTray(); }
      else if (m.type === 'tunnelRetry') { log('방장이 외부 링크 다시 시도'); tunnel?.retry(); }
      else if (m.type === 'deskOp') deskOp(m);
    });
    srv.on('exit', code => {
      log('서버 종료 code=' + code);
      srv = null;
      if (!up) return reject(new Error('exit ' + code));
      if (quitting) return;
      // 서버가 갑자기 꺼짐 → 한 번은 같은 포트로 다시 띄우고 화면을 새로 불러옴 (방은 사라짐)
      if (srvRestarts++ < 2) {
        startServer().then(() => loadGame()).catch(e => fatal('게임 서버를 다시 열지 못했어요', e));
      } else fatal('게임 서버가 계속 멈춰요', new Error('exit ' + code));
    });
  });
}
// 화면(이 PC에서 연 로비)에 보여 줄 앱 설정
function sendDesk() {
  if (!srv) return;
  srv.postMessage({ type: 'desk', home: settings.home, homeErr, board: !!board?.on, boardErr, alwaysOn: settings.alwaysOn, autostart: settings.alwaysOn && app.isPackaged, auto: autoState });
}
// 로비에서 바꾼 설정 (server.js 가 이 PC에서 연 화면의 요청만 넘겨 줌)
function deskOp(m) {
  if (m.op === 'home') {
    const url = typeof m.url === 'string' && HOME_URL_RE.test(m.url) ? m.url : '';
    settings.home = typeof m.input === 'string' ? m.input.slice(0, 300) : '';
    if (url) settings.homeUrl = url;
    homeErr = '';
    saveSettings(); buildMenu(); sendDesk();
    if (url && win && !win.isDestroyed()) { log('집 서버로 들어감', url); win.loadURL(url + '/').catch(e => log('집 서버 열기', e.code || e.message)); }
  } else if (m.op === 'board') {
    const tok = typeof m.token === 'string' ? m.token.trim() : '';
    setBoardToken(tok);
    boardErr = '';
    board.setToken(tok, settings.boardId);
    if (!tok) srv?.postMessage({ type: 'board', url: '' });
    sendDesk();
    const t = tunnel?.info();
    if (tok && t?.state === 'ready' && t.url) board.post(t.url);
  } else if (m.op === 'alwaysOn') setAlwaysOn(m.on === true);
  else if (m.op === 'open') openResolved(m);
  else if (m.op === 'auto') autoJoin(typeof m.url === 'string' && HOME_URL_RE.test(m.url) ? m.url : '');
  else if (m.op === 'autoCancel') { autoGen++; setAuto(''); log('집 서버 연결 그만둠 (이 PC에서 방 열기)'); }
}
// ---------- 켜자마자 집 서버로 ----------
// 앱을 켤 때 집 서버로 바로 들어가도 되는지: 이 PC가 서버(상시 서버·알림판에 적는 중)면 자기한테 들어가는 셈이라 건너뜀
const autoOk = () => !settings.alwaysOn && !boardToken() && process.env.HN_NO_AUTO_HOME !== '1'; // HN_NO_AUTO_HOME=1: 설치 파일 확인(smoke)용
function setAuto(st) { if (autoState === st) return; autoState = st; sendDesk(); }
// 집 서버가 켜져 있는지: 첫 화면을 받아 봄. 결과 'ok' · 'down'(Cloudflare 등이 오류로 답함 → 서버가 꺼짐) · 'net'(아직 주소를 못 찾음 등)
async function probe(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await enet.fetch(url + '/', { signal: ctl.signal, cache: 'no-store', headers: { 'User-Agent': `HoldemNight-Desktop/${app.getVersion()}` } });
    try { await res.body?.cancel(); } catch (e) {}
    return res.status >= 200 && res.status < 400 ? 'ok' : 'down';
  } catch (e) { return 'net'; }
  finally { clearTimeout(t); }
}
// 로비가 알림판에서 읽어 준 집 서버 주소로 들어감. 막 켠 빠른 터널은 주소를 찾는 데 40초 넘게 걸리기도 해서 1분까지 다시 봄.
// 서버가 꺼진 주소는 Cloudflare 가 오류로 답하니 두 번 연속이면 바로 '꺼져 있어요'
const AUTO_WAIT_MS = 60000, AUTO_STEP_MS = 3000;
async function autoJoin(url) {
  if (!url || !win || win.isDestroyed() || !port) return;
  const t = tunnel?.info();
  if (t?.state === 'ready' && t.url === url) { setAuto(''); return; } // 이 PC가 그 집 서버: 지금 로비 그대로
  const gen = ++autoGen;
  setAuto('checking');
  log('집 서버가 켜져 있는지 확인', url);
  const until = Date.now() + AUTO_WAIT_MS;
  let downs = 0;
  for (;;) {
    const r = await probe(url);
    if (gen !== autoGen) return; // 그만둠
    if (r === 'ok') break;
    downs = r === 'down' ? downs + 1 : 0;
    if (downs >= 2 || Date.now() + AUTO_STEP_MS > until) { log('집 서버에 들어가지 못함', r, url); setAuto('off'); return; }
    await new Promise(res => setTimeout(res, AUTO_STEP_MS));
    if (gen !== autoGen) return;
  }
  setAuto('');
  // 그사이 이 PC에서 방을 만들었거나 다른 화면으로 갔으면 끌고 가지 않음
  if (!win || win.isDestroyed() || !atLocalLobby()) { log('집 서버가 켜져 있지만 이미 다른 화면이라 그대로 둠'); return; }
  visitUrl = url;
  log('집 서버로 바로 들어감', url);
  win.loadURL(url + '/').catch(e => log('집 서버 열기', e.code || e.message));
}
function atLocalLobby() {
  try { const u = new URL(win.webContents.getURL()); return u.origin === `http://127.0.0.1:${port}` && u.pathname === '/'; } catch (e) { return false; }
}
// 받은 링크(고정 링크·알림판·초대 링크)를 로비가 풀어 준 결과: { url: 서버 주소, room, token }. 서버도 한 번 더 검사해서 넘김
function openResolved(m) {
  const url = typeof m.url === 'string' && HOME_URL_RE.test(m.url) ? m.url : '';
  if (!url || !win || win.isDestroyed()) return;
  const room = typeof m.room === 'string' && /^[A-Z0-9]{4}$/.test(m.room) ? m.room : '';
  const token = room && typeof m.token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(m.token) ? m.token : '';
  const t = tunnel?.info();
  const mine = t?.state === 'ready' && t.url === url; // 이 PC가 그 집 서버면 이 PC 로비로
  const base = mine ? gameUrl().replace(/\/$/, '') : url;
  if (!mine) visitUrl = url;
  const target = room ? `${base}/r/${room}` + (token ? `#v=1&token=${token}` : '') : base + '/';
  log('받은 링크로 들어감', base, room || '로비');
  win.loadURL(target).catch(e => log('받은 링크로 들어가기', e.code || e.message));
}
function sendTunnel() {
  if (!srv || !tunnel) return;
  if (tunnel.proc?.pid) srv.postMessage({ type: 'tunnelPid', pid: tunnel.proc.pid });
  srv.postMessage({ type: 'tunnel', ...tunnel.info() });
}

function gameUrl() { return `http://127.0.0.1:${port}/`; }
const isGame = u => { try { return new URL(u).origin === `http://127.0.0.1:${port}`; } catch (e) { return false; } };
// 앱 창에서 열어도 되는 곳: 내 서버, 친구 방장의 빠른 터널 주소(앱으로 남의 방에 들어갈 때)
const isFriendHost = u => { try { const x = new URL(u); return x.protocol === 'https:' && !x.port && /^[a-z0-9-]+\.trycloudflare\.com$/.test(x.hostname); } catch (e) { return false; } };

function hardenSession() {
  const ses = session.defaultSession;
  // 권한: 카메라(고개로 시야 돌리기), 클립보드 쓰기(링크 복사), 전체 화면, 알림(다른 창을 볼 때 내 차례 알림 — 메뉴에서 끌 수 있음)만. 마이크·위치 등은 거절
  const allowed = (perm, url, details = {}) => {
    if (!(isGame(url) || isFriendHost(url) || isHome(url))) return false;
    if (perm === 'media') return !(details.mediaTypes || []).includes('audio');
    return ['clipboard-sanitized-write', 'fullscreen', 'pointerLock', 'notifications'].includes(perm);
  };
  ses.setPermissionRequestHandler((wc, perm, cb, details) => cb(allowed(perm, details.requestingUrl || wc.getURL(), details)));
  ses.setPermissionCheckHandler((wc, perm, origin, details) => allowed(perm, origin || details?.requestingUrl || '', details?.mediaType ? { mediaTypes: [details.mediaType] } : {}));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 640, minHeight: 480,
    title: TITLE, backgroundColor: '#0a0605', autoHideMenuBar: true, show: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
  });
  win.once('ready-to-show', () => { if (!startHidden) win.show(); });
  win.on('session-end', () => { quitting = true; }); // 윈도 로그아웃·종료 때는 트레이로 숨기지 않고 끔
  // 다른 창을 보는 중 내 차례가 오면 게임 화면이 탭 제목을 '🔔 내 차례예요!'로 깜빡임 → 작업 표시줄의 앱도 깜빡이게 (창으로 돌아오면 멈춤)
  win.on('page-title-updated', (e, t) => { if (/^(🔔|⏰)/.test(t) && !win.isFocused()) win.flashFrame(true); });
  win.on('focus', () => win.flashFrame(false));
  const wc = win.webContents;
  // 새 창은 열지 않고 http(s) 링크는 평소 브라우저로
  wc.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => {
    if (url === LOCAL_BACK) { e.preventDefault(); if (port) loadGame().catch(er => log('이 PC 로비', er.message)); return; }
    if (isGame(url) || isFriendHost(url) || isHome(url)) return;
    e.preventDefault();
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
  });
  wc.on('will-attach-webview', e => e.preventDefault());
  // 집 서버가 꺼져 있으면: 안내 화면 + 이 PC 로비로 돌아가는 링크
  wc.on('did-fail-load', (e, code, desc, url, isMain) => {
    if (!isMain || code === -3 || isGame(url) || !/^https?:/.test(url)) return;
    log('화면 열기 실패', code, desc, url);
    if (isHome(url)) {
      homeErr = 'fail'; sendDesk();
      showStatus('집 서버에 들어가지 못했어요', '집 PC가 켜져 있고 서버가 돌고 있는지 확인해 주세요. 주소가 바뀌었다면 주소 알림판 링크를 넣어 두면 알아서 따라가요.', true);
    } else showStatus('그 서버에 들어가지 못했어요', '방장 PC 앱이 켜져 있는지, 링크가 지금 것인지 확인해 주세요.', true);
  });
  // 창을 닫으면 서버도 꺼짐 → 친구가 접속해 있으면 한 번 물어봄
  win.on('close', e => {
    log('창 닫기 요청, 다른 기기', others);
    if (settings.alwaysOn && !quitting && !closeOk) { e.preventDefault(); hideToTray(); return; }
    if (!needConfirm()) return;
    e.preventDefault();
    confirmQuit();
  });
  win.on('closed', () => { win = null; });
  showStatus('게임 서버를 여는 중…');
}

// 다른 기기가 접속해 있으면 끄기 전에 한 번 물어봄 (창 닫기·Ctrl+Q·Cmd+Q 모두)
const needConfirm = () => !closeOk && others > 0 && win && !win.isDestroyed();
let asking = false;
function confirmQuit() {
  if (asking) return;
  asking = true;
  dialog.showMessageBox(win, {
    type: 'question', buttons: ['끄기', '취소'], defaultId: 1, cancelId: 1, title: TITLE,
    message: `다른 기기 ${others}대가 접속해 있어요`,
    detail: '앱을 끄면 게임 서버와 인터넷 링크가 꺼지고, 모두 게임에서 나가게 돼요.',
  }).then(r => { asking = false; if (r.response === 0) { closeOk = true; app.quit(); } });
}

function showStatus(msg, detail = '', back = false) {
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const html = `<!doctype html><meta charset="utf-8"><title>${TITLE}</title><body style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#0a0605;color:#f3e9d8;font-family:system-ui,sans-serif">
<h1 style="font-weight:600">Hold'em <span style="color:#e2c478">Night</span></h1><p>${esc(msg)}</p><p style="opacity:.6;max-width:520px;text-align:center;font-size:14px">${esc(detail)}</p>${back && port ? `<p><a href="${esc(gameUrl())}" style="color:#e2c478">이 PC 로비로 돌아가기</a></p>` : ''}</body>`;
  return win?.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {}); // 다른 화면으로 넘어가며 끊기는 건 괜찮음
}
// 게임 화면 열기. 앞의 안내 화면을 읽던 중이면 '중단됨(-3)'으로 실패할 수 있어서, 실제로 게임 화면이 떴는지 보고 다시 시도
async function loadGame(query = '') {
  let last;
  for (let i = 0; i < 4 && win && !win.isDestroyed(); i++) {
    try { await win.loadURL(gameUrl() + query); return; }
    catch (e) {
      last = e;
      await new Promise(r => setTimeout(r, 400));
      if (!win || win.isDestroyed()) return;
      if (win.webContents.getURL().startsWith(gameUrl())) return;
      log('게임 화면 다시 열기', e.code || e.errno || e.message);
    }
  }
  if (last) throw last;
}
function fatal(msg, e) {
  log('오류', msg, e?.stack || e);
  showWin();
  if (win) showStatus(msg, `앱을 닫았다가 다시 켜 주세요. 계속 그러면 메뉴의 '기록 폴더 열기'에서 holdem-night.log 를 보내 주세요. (${e?.message || e})`);
}

function buildMenu() {
  const t = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: '게임', submenu: [
      { label: '처음 화면으로 (이 PC 로비)', accelerator: 'CmdOrCtrl+R', click: () => port && loadGame().catch(e => log('처음 화면', e.message)) },
      { label: '집 서버로 들어가기', click: goHome },
      { label: '인터넷 링크 다시 만들기', click: () => tunnel?.retry() },
      { label: '이 PC를 상시 서버로 (창을 닫아도 계속)', type: 'checkbox', checked: settings.alwaysOn, click: i => setAlwaysOn(i.checked) },
      { type: 'separator' },
      { label: '기록 폴더 열기', click: () => shell.openPath(app.getPath('logs')) },
      { label: '딜러 얼굴 폴더 열기', click: () => { try { fs.mkdirSync(faceDir(), { recursive: true }); } catch (e) {} shell.openPath(faceDir()); } },
      ...(process.platform === 'darwin' ? [] : [{ type: 'separator' }, { label: '끝내기', accelerator: 'CmdOrCtrl+Q', click: quitApp }]),
    ] },
    { role: 'editMenu', label: '편집' },
    { label: '보기', submenu: [{ role: 'togglefullscreen', label: '전체 화면' }, { role: 'resetZoom', label: '원래 크기' }, { role: 'zoomIn', label: '크게' }, { role: 'zoomOut', label: '작게' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }])] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

// 집 서버로: 이 PC 로비를 ?go=auto 로 열면 화면이 저장된 주소(없으면 앱에 넣어 둔 집 서버)를 알림판에서 읽고, 앱이 켜져 있는지 보고 들어감
function goHome() { if (port && win && !win.isDestroyed()) { showWin(); win.loadURL(gameUrl() + '?go=auto').catch(e => log('집 서버로', e.message)); } }
function showWin() { if (!win || win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
function quitApp() { closeOk = false; if (needConfirm()) { showWin(); confirmQuit(); return; } closeOk = true; app.quit(); }
function hideToTray() {
  win?.hide();
  makeTray();
  if (!trayTipShown && process.platform === 'win32' && tray) {
    trayTipShown = true;
    try { tray.displayBalloon({ title: TITLE, content: '서버는 계속 켜져 있어요. 끄려면 이 아이콘을 눌러 끝내기를 골라 주세요.' }); } catch (e) {}
  }
}
// 상시 서버: 로그인할 때 자동 시작, 창을 닫아도 트레이에서 계속, 켜 둔 동안 PC가 잠들지 않게
function setAlwaysOn(on) {
  settings.alwaysOn = !!on; saveSettings();
  log('상시 서버', on ? '켬' : '끔');
  if (app.isPackaged) {
    try { app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hn-background'] }); } catch (e) { log('자동 시작 설정 실패', e.message); }
  }
  if (on && sleepBlock < 0) sleepBlock = powerSaveBlocker.start('prevent-app-suspension');
  if (!on && sleepBlock >= 0) { try { powerSaveBlocker.stop(sleepBlock); } catch (e) {} sleepBlock = -1; }
  if (on) makeTray(); else if (tray) { showWin(); tray.destroy(); tray = null; }
  buildMenu(); updateTray(); sendDesk();
}
function makeTray() {
  if (tray) return updateTray();
  try {
    let img = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png'));
    img = img.resize({ width: process.platform === 'darwin' ? 18 : 16, height: process.platform === 'darwin' ? 18 : 16 });
    tray = new Tray(img);
    tray.setToolTip(TITLE + ' 서버');
    tray.on('click', showWin);
    updateTray();
  } catch (e) { log('트레이 아이콘을 만들지 못했어요', e.message); tray = null; }
}
function updateTray() {
  if (!tray) return;
  const t = tunnel?.info() || {};
  const url = t.state === 'ready' ? t.url : '';
  tray.setToolTip(`${TITLE} 서버${url ? ' · ' + url.replace(/^https:\/\//, '') : ''}${others ? ` · 접속 ${others}명` : ''}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '창 열기', click: showWin },
    { label: url ? '인터넷 주소 복사' : '인터넷 주소 준비 중…', enabled: !!url, click: () => clipboard.writeText(url) },
    ...(board?.fixed ? [{ label: '고정 링크 복사 (친구에게 줄 링크)', click: () => clipboard.writeText(board.fixed) }] : []),
    { type: 'separator' },
    { label: '이 PC를 상시 서버로', type: 'checkbox', checked: settings.alwaysOn, click: i => setAlwaysOn(i.checked) },
    { label: '끝내기', click: quitApp },
  ]));
}

app.whenReady().then(async () => {
  try { fs.mkdirSync(app.getPath('logs'), { recursive: true }); logStream = fs.createWriteStream(path.join(app.getPath('logs'), 'holdem-night.log'), { flags: 'w' }); } catch (e) {}
  log(`${TITLE} ${app.getVersion()} 시작 (${process.platform}-${process.arch}, Electron ${process.versions.electron})`);
  loadSettings();
  // 로그인할 때 자동으로 켜졌으면 창 없이 트레이에서만 (상시 서버를 꺼 둔 뒤 남은 자동 시작이면 창을 보여 줌)
  try { startHidden = settings.alwaysOn && (BACKGROUND || (process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin)); } catch (e) { startHidden = false; }
  // 화면이 'PC 앱 창'인지 알 수 있게 (집 서버 화면에서 '이 PC 로비로 돌아가기' 버튼을 보여 줌)
  app.userAgentFallback = `${app.userAgentFallback} HoldemNightDesktop/${app.getVersion()}`;
  board = new Board({
    token: boardToken(), id: settings.boardId, ua: 'HoldemNight-Desktop', log: s => log('[알림판]', s),
    onId: id => { settings.boardId = id; saveSettings(); },
    onUrl: url => { boardErr = ''; srv?.postMessage({ type: 'board', url, pages: board.pages }); sendDesk(); updateTray(); },
    onPages: on => { if (board.url) srv?.postMessage({ type: 'board', url: board.url, pages: on }); updateTray(); },
    onError: why => { boardErr = `주소 알림판에 적지 못했어요: ${why}`; sendDesk(); },
  });
  hardenSession();
  buildMenu();
  createWindow();
  try {
    port = await pickPort();
    const bin = cloudflaredPath();
    log('cloudflared:', bin);
    tunnel = new TunnelManager({ bin, port, dir: app.getPath('userData') });
    tunnel.on('state', s => { log('외부 링크 상태', JSON.stringify(s)); sendTunnel(); updateTray(); if (s.state === 'ready' && s.url) board.post(s.url); });
    tunnel.on('spawn', pid => srv?.postMessage({ type: 'tunnelPid', pid }));
    tunnel.on('log', s => { try { logStream?.write('[cloudflared] ' + s + '\n'); } catch (e) {} });
    await startServer();
    log('게임 서버', gameUrl());
    if (settings.alwaysOn) setAlwaysOn(true); // 자동 시작·잠들지 않기·트레이를 다시 맞춤 (설치 위치가 바뀌었을 수도)
    // 서버 주소는 정해졌으니 터널을 열고(수 초 걸림) 그동안 화면을 먼저 보여 줌
    tunnel.start();
    if (app.isPackaged) { try { app.setAsDefaultProtocolClient(APP_SCHEME); } catch (e) { log('앱 주소 등록 실패', e.message); } }
    // 링크로 켜졌으면 그 링크부터. 아니면 집 서버로 바로 (이 PC가 서버거나 트레이에서 조용히 켜졌으면 이 PC 로비)
    if (!flushAppLink()) await loadGame(autoOk() && !startHidden ? '?go=auto' : '');
  } catch (e) { fatal('게임 서버를 열지 못했어요', e); }
});

function shutdown() {
  quitting = true;
  try { board?.stop(); } catch (e) {}
  try { tray?.destroy(); } catch (e) {}
  try { tunnel?.stop(); } catch (e) {}
  try { srv?.kill(); } catch (e) {}
}
app.on('before-quit', e => {
  if (needConfirm()) { e.preventDefault(); confirmQuit(); return; }
  shutdown();
});
// 맥도 창을 닫으면 끝냄 (서버를 계속 켜 두지 않음). 상시 서버면 트레이에서 계속
app.on('window-all-closed', () => { if (!settings.alwaysOn || quitting) app.quit(); });
app.on('activate', showWin);
process.on('exit', shutdown);
