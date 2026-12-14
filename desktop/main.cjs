// Holdem Night PC 앱 (방장용): 앱을 켜면
//   1) 게임 서버(server.js)를 따로 띄움 (포트 3000, 쓰는 중이면 빈 포트)
//   2) 외부 접속 링크(Cloudflare 빠른 터널)를 엶 → 준비되면 방장 화면의 초대 창 맨 위에 '인터넷' 주소로 나옴
//   3) 창에 게임 화면(http://127.0.0.1:포트)을 엶 → 방장은 바로 방을 만들고 초대 링크·QR을 보냄
// 앱을 닫으면 서버와 터널도 같이 꺼짐.
// 개발 중 실행: npm run app   /   설치 파일: npm run dist:win · dist:mac (desktop/README.md)
'use strict';
const { app, BrowserWindow, utilityProcess, session, shell, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const net = require('net');
const { TunnelManager } = require('./tunnel-manager.cjs');

const ROOT = path.join(__dirname, '..');
const PREFERRED_PORT = 3000;
const TITLE = "Hold'em Night";

let win = null, srv = null, tunnel = null, port = 0;
let others = 0;          // 다른 기기에서 접속한 수 (서버가 알려 줌)
let quitting = false, closeOk = false, srvRestarts = 0;
let logStream = null;

if (!app.requestSingleInstanceLock()) { app.quit(); }
// 그래픽 드라이버가 막혀 있는 PC(오래된 노트북 등)에서도 3D 화면이 뜨도록 소프트웨어 WebGL 대체를 허용.
// 이 창은 우리 게임 주소만 열기 때문에(다른 사이트는 브라우저로 넘김) 낯선 페이지가 이걸 쓸 일은 없음.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

function log(...a) {
  const s = `${new Date().toISOString()} ${a.join(' ')}\n`;
  if (!app.isPackaged) process.stdout.write(s);
  try { logStream?.write(s); } catch (e) {}
}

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
    const env = { ...process.env, PORT: String(port), HN_DESKTOP: '1', NODE_ENV: 'production', HN_PARENT_PID: String(process.pid) };
    for (const k of ['HN_OPEN', 'HN_TEST', 'HN_TIME_SCALE', 'TURN_MS']) if (!process.env.HN_DEV_KEEP_ENV) delete env[k]; // 테스트용 설정이 실수로 켜지지 않게
    srv = utilityProcess.fork(path.join(ROOT, 'server.js'), [], { env, stdio: 'pipe', serviceName: 'Holdem Night server' });
    srv.stdout?.on('data', d => log('[server]', String(d).trimEnd()));
    srv.stderr?.on('data', d => log('[server]', String(d).trimEnd()));
    let up = false;
    srv.on('message', m => {
      if (!m || typeof m !== 'object') return;
      if (m.type === 'listening') { up = true; port = m.port; sendTunnel(); resolve(); }
      else if (m.type === 'error') { if (!up) reject(new Error(m.code)); }
      else if (m.type === 'conns') { others = Math.max(0, m.others | 0); log('다른 기기 접속', others); }
      else if (m.type === 'tunnelRetry') { log('방장이 외부 링크 다시 시도'); tunnel?.retry(); }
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
    if (!(isGame(url) || isFriendHost(url))) return false;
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
  win.once('ready-to-show', () => win.show());
  // 다른 창을 보는 중 내 차례가 오면 게임 화면이 탭 제목을 '🔔 내 차례예요!'로 깜빡임 → 작업 표시줄의 앱도 깜빡이게 (창으로 돌아오면 멈춤)
  win.on('page-title-updated', (e, t) => { if (/^(🔔|⏰)/.test(t) && !win.isFocused()) win.flashFrame(true); });
  win.on('focus', () => win.flashFrame(false));
  const wc = win.webContents;
  // 새 창은 열지 않고 http(s) 링크는 평소 브라우저로
  wc.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => {
    if (isGame(url) || isFriendHost(url)) return;
    e.preventDefault();
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
  });
  wc.on('will-attach-webview', e => e.preventDefault());
  // 창을 닫으면 서버도 꺼짐 → 친구가 접속해 있으면 한 번 물어봄
  win.on('close', e => {
    log('창 닫기 요청, 다른 기기', others);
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

function showStatus(msg, detail = '') {
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const html = `<!doctype html><meta charset="utf-8"><title>${TITLE}</title><body style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#0a0605;color:#f3e9d8;font-family:system-ui,sans-serif">
<h1 style="font-weight:600">Hold'em <span style="color:#e2c478">Night</span></h1><p>${esc(msg)}</p><p style="opacity:.6;max-width:520px;text-align:center;font-size:14px">${esc(detail)}</p></body>`;
  return win?.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {}); // 다른 화면으로 넘어가며 끊기는 건 괜찮음
}
// 게임 화면 열기. 앞의 안내 화면을 읽던 중이면 '중단됨(-3)'으로 실패할 수 있어서, 실제로 게임 화면이 떴는지 보고 다시 시도
async function loadGame() {
  let last;
  for (let i = 0; i < 4 && win && !win.isDestroyed(); i++) {
    try { await win.loadURL(gameUrl()); return; }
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
  if (win) showStatus(msg, `앱을 닫았다가 다시 켜 주세요. 계속 그러면 메뉴의 '기록 폴더 열기'에서 holdem-night.log 를 보내 주세요. (${e?.message || e})`);
}

function buildMenu() {
  const t = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: '게임', submenu: [
      { label: '처음 화면으로', accelerator: 'CmdOrCtrl+R', click: () => port && loadGame().catch(e => log('처음 화면', e.message)) },
      { label: '인터넷 링크 다시 만들기', click: () => tunnel?.retry() },
      { type: 'separator' },
      { label: '기록 폴더 열기', click: () => shell.openPath(app.getPath('logs')) },
      ...(process.platform === 'darwin' ? [] : [{ type: 'separator' }, { role: 'quit', label: '끝내기' }]),
    ] },
    { role: 'editMenu', label: '편집' },
    { label: '보기', submenu: [{ role: 'togglefullscreen', label: '전체 화면' }, { role: 'resetZoom', label: '원래 크기' }, { role: 'zoomIn', label: '크게' }, { role: 'zoomOut', label: '작게' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }])] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

app.whenReady().then(async () => {
  try { fs.mkdirSync(app.getPath('logs'), { recursive: true }); logStream = fs.createWriteStream(path.join(app.getPath('logs'), 'holdem-night.log'), { flags: 'w' }); } catch (e) {}
  log(`${TITLE} ${app.getVersion()} 시작 (${process.platform}-${process.arch}, Electron ${process.versions.electron})`);
  hardenSession();
  buildMenu();
  createWindow();
  try {
    port = await pickPort();
    const bin = cloudflaredPath();
    log('cloudflared:', bin);
    tunnel = new TunnelManager({ bin, port, dir: app.getPath('userData') });
    tunnel.on('state', s => { log('외부 링크 상태', JSON.stringify(s)); sendTunnel(); });
    tunnel.on('spawn', pid => srv?.postMessage({ type: 'tunnelPid', pid }));
    tunnel.on('log', s => { try { logStream?.write('[cloudflared] ' + s + '\n'); } catch (e) {} });
    await startServer();
    log('게임 서버', gameUrl());
    // 서버 주소는 정해졌으니 터널을 열고(수 초 걸림) 그동안 화면을 먼저 보여 줌
    tunnel.start();
    await loadGame();
  } catch (e) { fatal('게임 서버를 열지 못했어요', e); }
});

function shutdown() {
  quitting = true;
  try { tunnel?.stop(); } catch (e) {}
  try { srv?.kill(); } catch (e) {}
}
app.on('before-quit', e => {
  if (needConfirm()) { e.preventDefault(); confirmQuit(); return; }
  shutdown();
});
app.on('window-all-closed', () => app.quit()); // 맥도 창을 닫으면 끝냄 (서버를 계속 켜 두지 않음)
process.on('exit', shutdown);
