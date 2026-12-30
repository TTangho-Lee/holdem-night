const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const { Game, eval5, cmp } = require('./engine');

const fs = require('fs');
const { WindowLimiter, TokenBucket, Counter } = require('./src/security/rateLimit');
const { isValidToken, newToken, cleanName, cleanColor, cleanMade, escapeHtml, clientIp, originAllowed, isLocalAddr } = require('./src/security/guards');
const { issueInvite, checkInvite } = require('./src/security/invite');
const { PROTOCOL, APP_VERSION } = require('./src/protocol');
const os = require('os');
const { assets } = require('./src/assets');

// ---------- 보안 설정 (환경 변수로 조절) ----------
const envInt = (k, d) => { const v = parseInt(process.env[k], 10); return Number.isFinite(v) && v > 0 ? v : d; };
// 다른 주소의 화면(앞으로 만들 앱 등)에서 접속을 허용할 출처. 쉼표로 구분, '*'이면 출처 확인 끔
const ALLOWED_ORIGINS = String(process.env.HN_ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
// 앞단 프록시가 붙여 준 실제 IP를 믿을지: 기본은 루프백·사설망에서 온 연결만(cloudflared, Render). 1=항상, 0=안 믿음
const TRUST_PROXY = process.env.HN_TRUST_PROXY === '1' ? true : process.env.HN_TRUST_PROXY === '0' ? false : 'auto';
const LIM = {
  rooms: envInt('HN_MAX_ROOMS', 300),          // 서버 전체 방 개수
  conns: envInt('HN_MAX_CONNS', 1000),         // 서버 전체 동시 접속
  connsPerIp: envInt('HN_MAX_CONNS_PER_IP', 40), // IP 하나의 동시 접속 (한 집 와이파이로 여럿이 들어와도 충분)
  pending: 20,                                  // 방 하나의 입장 대기 인원
};
const connRate = new WindowLimiter(60, 60000);   // IP당 새 접속 1분 60회
const createRate = new WindowLimiter(10, 600000); // IP당 방 만들기 10분 10회
const knockRate = new WindowLimiter(10, 60000);  // IP당 입장 요청 1분 10회
const missRate = new WindowLimiter(30, 60000);   // IP당 없는 방 코드 조회 1분 30회 (방 코드 훑기 방지)
const inviteMiss = new WindowLimiter(20, 60000); // IP당 틀린 초대 토큰 1분 20회 (토큰 맞히기 방지)
const peekRate = new WindowLimiter(60, 60000);   // IP당 참가 전 방 정보 조회 1분 60회
const connsByIp = new Counter();
let connsTotal = 0;
setInterval(() => { for (const l of [connRate, createRate, knockRate, missRate, inviteMiss, peekRate]) l.sweep(); }, 60000).unref();
setInterval(() => pwRate.sweep(), 60000).unref();
// 새로 들어오는 사람은 방장이 보낸 초대 링크(초대 토큰)가 있어야 입장 요청 가능. 0이면 예전처럼 방 코드만으로 요청 (방장 허락은 그대로)
// 방장·이미 허락받은 사람·앉아 있던 사람은 토큰 없이 /r/ABCD 로 그대로 돌아옴
const REQUIRE_INVITE = process.env.HN_REQUIRE_INVITE !== '0';
// 로비의 '열린 방' 목록: 방장이 '방 목록에 보이기'로 연 방은 초대 링크 없이 목록에서 입장 요청 가능 (방장 허락은 그대로). 0이면 목록 기능 끔
const ROOM_LIST = process.env.HN_ROOM_LIST !== '0';
// 서버 암호(선택): 정해 두면 방 목록 보기·방 만들기·목록의 방 입장 요청 전에 암호를 넣어야 함 (초대 링크로 오는 사람은 암호 없이 그대로)
// 늘 켜 두는 서버를 인터넷 주소로 열어 둘 때 모르는 사람이 방을 만들거나 목록을 보지 못하게
const SERVER_PW = String(process.env.HN_SERVER_PASSWORD || '');
const pwHash = s => require('crypto').createHash('sha256').update(String(s)).digest();
const SERVER_PW_HASH = SERVER_PW ? pwHash(SERVER_PW) : null;
const pwRate = new WindowLimiter(10, 60000); // IP당 틀린 서버 암호 1분 10회
// 늘 켜 두는 서버의 고정 인터넷 주소(선택, 예: https://holdem.example.com). 집 PC 서버 실행기(home-server/)가 정함
// 이 PC에서 연 방장 화면의 초대 링크가 localhost 대신 이 주소로 나오게 함
const PUBLIC_URL = (() => {
  const v = String(process.env.HN_PUBLIC_URL || '').trim();
  try { const u = new URL(v); return u.protocol === 'https:' && !u.port && !u.username && !u.password && (u.pathname === '/' || !u.pathname) && !u.search && !u.hash ? u.origin : ''; } catch (e) { return ''; }
})();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
// 기본 보안 헤더: 다른 사이트가 게임 화면을 iframe으로 씌워 방장을 속이는 것(클릭재킹) 방지 등
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "frame-ancestors 'none'",
    'Referrer-Policy': 'same-origin',
  });
  next();
});
// 카톡 등에 링크를 붙였을 때 미리보기(OG 태그) + 방 주소 /r/ABCD
// 게임 화면(client/)은 서버와 따로 앱에 넣을 수도 있게 분리됨. 웹으로 할 때는 이 서버가 그대로 보내 줌
const CLIENT_DIR = path.join(__dirname, 'client');
const INDEX = fs.readFileSync(path.join(CLIENT_DIR, 'index.html'), 'utf8');
function page(req, res) {
  const code = (req.params.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  // Host 헤더·주소는 요청자가 마음대로 넣을 수 있어서 HTML에 넣기 전에 걸러냄 (예전: 주소 뒤 ?문자열이 그대로 태그 속성에 들어감)
  const host = String(req.get('host') || '').replace(/[^A-Za-z0-9.:\-\[\]]/g, '');
  const base = escapeHtml(`${req.protocol === 'https' ? 'https' : 'http'}://${host}`);
  const title = code ? `홀덤 나잇 · 방 ${code}` : '홀덤 나잇 · Hold\u2019em Night';
  // 미리보기 설명 문구는 넣지 않음: 제목과 그림만 보이게 (사용자 요청)
  const og = `<meta property="og:title" content="${title}">` +
    `<meta property="og:image" content="${base}/og.png"><meta property="og:url" content="${base}${code ? '/r/' + code : '/'}"><meta property="og:type" content="website">`;
  // 화면 속 파일 경로는 상대 경로(앱에서도 열리게)라서, /r/ABCD 에서도 사이트 맨 위 기준으로 읽도록 <base> 지정
  pub.page(req, res, pub.html(INDEX).replace('<!--OG-->', '<base href="/">' + og));
}
// 딜러 얼굴 묶음: 공개 저장소에 올리지 않는 얼굴(연예인 얼굴 등)은 서버 PC의 이 폴더에만 둠 → <폴더>/d<번호>/head_celeb.jpg
// 앱(집 서버)은 사용자 폴더의 dealer-faces, 소스로 돌릴 땐 저장소 안 dealer-faces(.gitignore). 없으면 게임은 대체 얼굴을 씀
const FACE_DIR = process.env.HN_DEALER_FACES || path.join(__dirname, 'dealer-faces');
const pub = assets({ // 압축해서 보내기, 안 바뀐 파일은 다시 안 묻기 (src/assets.js). 앞에 적은 폴더가 먼저
  roots: [['/avatars/dealers/', FACE_DIR], ['/vendor/three/', path.join(__dirname, 'node_modules/three')], ['/vendor/socket.io/', path.join(__dirname, 'node_modules/socket.io/client-dist')], ['/', CLIENT_DIR]],
  codeEntry: '/js/main.js', codeDirs: [path.join(CLIENT_DIR, 'js'), path.join(CLIENT_DIR, 'vendor')], codeFiles: ['/style.css', '/server-config.js', '/vendor/socket.io/socket.io.min.js'], listDir: 'avatars',
});
app.use(pub.middleware);
app.get('/', page);
app.get('/r/:code', page);
// 웹캠 시선 추적(시험판)의 얼굴 인식: 이 서버에서 받음 (외부 CDN에 요청하지 않음). 모델 파일은 client/vendor/mediapipe 에 들어 있음
// 엔진 파일은 npm 부품(@mediapipe/tasks-vision)에서 내보내므로, git pull 뒤 npm install 을 안 하면 없음 → 켤 때 알리고, 화면에도 그 이유를 알려 줌
const MP_DIR = path.join(__dirname, 'node_modules/@mediapipe/tasks-vision');
const MP_FILES = ['vision_bundle.mjs', 'wasm/vision_wasm_module_internal.js', 'wasm/vision_wasm_module_internal.wasm'];
const mpMissing = () => MP_FILES.filter(f => !fs.existsSync(path.join(MP_DIR, f)));
if (mpMissing().length) console.warn('[얼굴 인식] 부품 파일이 없어요 (' + mpMissing().join(', ') + '). 이 폴더에서 npm install 을 한 번 하고 다시 켜 주세요. 게임은 그대로 되고, 카메라 시선만 안 켜져요.');
app.use('/vendor/mediapipe', (req, res, next) => {
  const f = req.path.replace(/^\//, '');
  if (!MP_FILES.includes(f)) return next();
  if (!fs.existsSync(path.join(MP_DIR, f))) return res.status(404).set('X-HN-Missing', 'npm-install').type('text').send('npm install 이 필요해요: @mediapipe/tasks-vision/' + f);
  res.sendFile(path.join(MP_DIR, f));
});
const server = http.createServer(app);
// 예전: cors origin '*' (아무 사이트에서나 접속 가능). 이제 같은 사이트 또는 HN_ALLOWED_ORIGINS만 허용.
// 웹소켓은 CORS 대상이 아니라서 연결 요청마다 Origin을 직접 확인함
const io = new Server(server, {
  cors: ALLOWED_ORIGINS.length && !ALLOWED_ORIGINS.includes('*') ? { origin: ALLOWED_ORIGINS } : ALLOWED_ORIGINS.includes('*') ? { origin: '*' } : undefined,
  allowRequest: (req, cb) => cb(null, originAllowed(req.headers, ALLOWED_ORIGINS)),
  maxHttpBufferSize: 16 * 1024, // 메시지 하나 16KB (예전 기본 1MB). 가장 큰 클라이언트 메시지도 1KB 미만
});
// 화면과 서버의 규격 번호 확인: 화면이 번호를 보냈는데 다르면 접속 거절 → 화면이 업데이트 안내
// (번호를 안 보내는 연결은 예전 화면·테스트 봇으로 보고 받아 줌. 대신 서버가 hello 로 번호를 알려서 화면이 스스로 확인)
io.use((socket, next) => {
  const pv = socket.handshake.auth && socket.handshake.auth.pv;
  if (pv !== undefined && pv !== PROTOCOL) {
    const e = new Error('version');
    e.data = { code: 'version', server: PROTOCOL, app: APP_VERSION };
    return next(e);
  }
  next();
});
// 접속 제한: 서버 전체·IP별 동시 접속 수, IP별 새 접속 빈도
io.use((socket, next) => {
  const ip = clientIp(socket.handshake.address, socket.handshake.headers, TRUST_PROXY);
  if (connsTotal >= LIM.conns || connsByIp.get(ip) >= LIM.connsPerIp || !connRate.take(ip)) return next(new Error('busy'));
  socket.data.ip = ip;
  connsTotal++; connsByIp.inc(ip);
  socket.once('disconnect', () => { connsTotal--; connsByIp.dec(ip); });
  next();
});

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || undefined; // 예: 127.0.0.1 (터널로만 내보낼 때). 비우면 예전처럼 모든 주소
// 검수용 시간 배율 (HN_TEST=1 일 때만, 예: 0.1이면 연출 대기 시간이 10분의 1). 실제 서버는 항상 1
const TS = process.env.HN_TEST === '1' ? Math.min(1, Math.max(0.02, +process.env.HN_TIME_SCALE || 1)) : 1;
const T = ms => Math.round(ms * TS);
const TURN_MS = +process.env.TURN_MS || 30000;
const NEXT_HAND_MS = T(7400); // 쇼다운으로 끝난 판: 결과·팟 전달·카드 수거까지
const NEXT_FOLD_MS = T(7300);
const OPEN_ROOMS = process.env.HN_OPEN === '1'; // 테스트용: 입장 허가 생략 (봇 자동 테스트)  // 다 폴드해서 끝난 판
if (OPEN_ROOMS) console.warn('주의: HN_OPEN=1 이라 방장 허락 없이 누구나 입장해요. 테스트할 때만 쓰세요');
const HOLD_MS = T(1300);    // 마지막 베팅 칩이 앞에 놓이는 걸 보여주는 시간
const COLLECT_MS = T(2100); // 딜러가 칩을 팟으로 모으는 연출 시간 (끝난 뒤 다음 카드)
// 클라이언트 딜링 연출 시간과 맞춤 (world.js newHandSequence): 버튼 옮기기(1.15초) → 딜러가 덱을 섞음(plan.ms) → 한 장씩 두 바퀴. 여럿이면 조금 더 빠르게 돌림
const dealGap = n => (n >= 5 ? 280 : 320);
const dealMs = (n, plan) => T((plan ? 1450 + plan.ms : 1300) + n * 2 * dealGap(n) + 300);
const GESTURES = new Set(['peek', 'board', 'shuffle', 'tap', 'think', 'nod', 'shake', 'drink', 'stretch', 'throw', 'beer']);
const CEREMONIES = new Set(['arms', 'fist', 'clap', 'slap', 'cool', 'rake']);
const rooms = new Map();
// 딜러 10명: 방이 생길 때 무작위, 10판마다 교대(앞 딜러와 다른 사람), 방장이 ☰ 메뉴에서 고르면 판 사이에 바뀜
const CROUPIERS = 10, CROUPIER_HANDS = 10, SWAP_MS = T(8400); // 교대 연출: 앞 딜러가 카드를 마저 치우고(길어야 0.6초) 일어나 나가고 새 딜러가 들어와 앉음 (2.6 + 5.2초)
function newCroupier(not) { let id; do { id = 1 + Math.floor(Math.random() * CROUPIERS); } while (id === not && CROUPIERS > 1); return id; }

function code4() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (rooms.has(c));
  return c;
}

function clampInt(v, lo, hi, d) { v = Math.floor(Number(v)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; }

function publicState(room, forSeat) {
  const g = room.game;
  const H = room.hold; // 베팅 칩을 모으기 직전 모습
  const reveal = H ? {} : g.results?.reveal || {};
  const st = {
    code: room.code,
    you: forSeat,
    host: hostSeatOf(room),
    stage: g.stage,
    handNo: g.handNo,
    board: g.board,
    pot: g.pot + g.players.reduce((a, p) => a + p.bet, 0),
    potCollected: g.pot,
    dealer: g.dealer, sbSeat: g.sbSeat, bbSeat: g.bbSeat,
    croupier: room.croupier ? { id: room.croupier.id, hands: room.croupier.hands, swap: Math.max(0, (room.croupier.swapUntil || 0) - Date.now()), pre: room.croupier.next || room.croupier.plan || null } : null, // 지금 딜러(1~10)·이 딜러가 맡은 판 수
    shuffle: g.shufflePlan ? g.shufflePlan.steps : null, // 이번 판 딜러가 섞는 순서 (화면 연출용, 카드 순서와는 무관)
    toAct: g.toAct,
    turnLeft: room.paused ? 0 : room.turnDeadline ? Math.max(0, room.turnDeadline - Date.now()) : 0,
    paused: !!room.paused,
    allinShow: !!room.allinShow,
    pauseAfterHand: !!room.pauseAfterHand,
    rebuyLeft: room.bust ? Math.max(0, room.bust.until - Date.now()) : 0,
    rebuyIn: room.bust ? Math.max(0, room.bust.askAt - Date.now()) : 0, // 결과와 팟 전달(역전 응징)을 다 본 뒤에 리바인 창을 띄움
    bustSeats: room.bust ? [...room.bust.seats] : [],
    readyIn: Math.max(0, (room.readyAt || 0) - Date.now()),
    currentBet: g.currentBet,
    minRaise: g.minRaise,
    sb: g.sb, bb: g.bb, startChips: g.startChips,
    tourney: tInfo(room),
    results: g.results ? { pots: g.results.pots } : null,
    seats: g.seats.map(p => p && {
      name: p.name, chips: p.chips, bet: p.bet, folded: p.folded, allIn: p.allIn,
      inHand: p.inHand, connected: p.connected, sitOut: !!p.sitOut, lastAction: p.lastAction, color: p.color, avatar: p.avatar, made: p.made || null,
      hasCards: p.inHand && !p.folded && p.hole.length === 2,
      hole: p.seat === forSeat || (room.allinShow && p.inHand && !p.folded) ? p.hole : (reveal[p.seat]?.hole || null),
      shown: room.allinShow && p.inHand && !p.folded ? [true, true] : reveal[p.seat]?.hole ? reveal[p.seat].hole.map(Boolean) : null,
      handName: reveal[p.seat]?.hand || null,
      best: reveal[p.seat]?.best || null,
    }),
  };
  if (H) {
    st.stage = H.stage; st.toAct = -1; st.results = null; st.turnLeft = 0;
    st.pot = H.pot; st.potCollected = H.pot - H.bets.reduce((a, b) => a + b, 0);
    st.seats.forEach((p, i) => { if (p) { p.bet = H.bets[i] || 0; p.chips = H.chips[i] ?? p.chips; } });
  }
  return st;
}

// 칩이 각자 앞에 놓인 모습을 먼저 보여준 뒤(HOLD_MS) 모으고 다음 진행
function holdBets(room, then) {
  const g = room.game;
  const bets = g.lastBets || [];
  if (!bets.some(b => b > 0)) return then();
  room.hold = { bets, chips: g.preChips, stage: g.preStage, pot: g.prePot };
  g.lastBets = null;
  broadcast(room);
  room.timerKind = 'hold';
  const n = bets.filter(b => b > 0).length;
  room.streetTimer = setTimeout(() => { room.hold = null; then(COLLECT_MS + T((n - 1) * 180)); }, HOLD_MS);
}

// 방장에게 대기 중인 입장 요청 목록 보내기
function sendReqs(room) {
  const list = [...room.pending.entries()].filter(([, q]) => q.name).map(([sid, q]) => ({ sid, name: q.name }));
  for (const [sid, c] of room.sockets) if (c.token === room.hostToken) io.to(sid).emit('joinReqs', list);
}
function hostSeatOf(room) { const s = room.tokens.get(room.hostToken); return s == null ? -1 : s; }
// 소켓이 앉은 자리는 항상 토큰으로 다시 확인 (예전: 같은 토큰의 다른 탭이 예전 자리 번호를 들고 있어서,
// 그 자리에 새로 앉은 사람의 홀카드를 받거나 대신 액션할 수 있었음)
function seatOfToken(room, token) { return room.tokens.has(token) ? room.tokens.get(token) : -1; }
function broadcast(room) {
  for (const [sid, c] of room.sockets) {
    const st = publicState(room, seatOfToken(room, c.token));
    st.isHost = c.token === room.hostToken;
    if (st.isHost) { st.invite = inviteState(room); st.listed = !!room.listed; st.listAvail = ROOM_LIST; st.watchers = watchersOf(room); }
    io.to(sid).emit('state', st);
  }
  if (room.listed || room.wasListed) { room.wasListed = !!room.listed; lobbyDirty(); }
}

// ---------- 로비의 열린 방 목록 ----------
// 목록에 보이기로 연 방만, 참가 전 확인 화면과 같은 정보로 (초대 토큰·플레이어 토큰은 없음)
function listedRooms() {
  return [...rooms.values()].filter(r => r.listed && !r.closed).map(roomInfo)
    .sort((a, b) => (b.seated > 0) - (a.seated > 0) || b.seated - a.seated || a.code.localeCompare(b.code)).slice(0, 60);
}
let lobbyTimer = null;
function lobbyDirty() {
  if (!ROOM_LIST || lobbyTimer) return;
  lobbyTimer = setTimeout(() => { lobbyTimer = null; io.to('lobby').emit('roomList', { rooms: listedRooms() }); }, 400);
}
function lobbyOk(socket) { return !SERVER_PW_HASH || socket.data.pwOk === true; }
// 목록에서 들어오는 경우: 방장이 목록에 연 방이고 (암호가 있으면) 암호를 넣은 연결이면 초대 토큰 없이 입장 요청 가능
function listJoinOk(room, socket) { return ROOM_LIST && !!room.listed && lobbyOk(socket); }

// ---------- 초대 링크 ----------
// 방장 화면에 보여 줄 초대 상태 (토큰 원문은 없음. id로 방장 화면이 저장해 둔 링크가 지금 것인지 확인)
function inviteState(room) {
  const v = room.invite;
  return { on: !!(v && !v.revokedAt), id: v ? v.id : null, required: REQUIRE_INVITE && !OPEN_ROOMS };
}
// 새 초대 토큰 발급 (예전 것은 무효). 원문은 요청한 방장 소켓에만 한 번 보냄
function newInvite(room, socket) {
  const { token, invite } = issueInvite(room.invite ? room.invite.gen : 0);
  dropInvited(room);
  room.invite = invite;
  socket.emit('invite', { code: room.code, id: invite.id, token });
}
// 초대가 바뀌거나 꺼지면: 그 링크로 들어와 아직 허락을 기다리던 사람은 정리 (이미 입장한 사람은 그대로)
function dropInvited(room) {
  room.invited = new Map();
  if (!REQUIRE_INVITE || OPEN_ROOMS) return;
  for (const [sid, q] of room.pending) {
    if (room.approved.has(q.token)) continue;
    room.pending.delete(sid);
    io.to(sid).emit('inviteBad', { code: room.code, reason: 'revoked' });
  }
  sendReqs(room);
}
// 이 플레이어 토큰이 이 방 사람인지 (방장·허락받음·앉아 있음)
function isMember(room, token) { return token === room.hostToken || room.approved.has(token) || room.tokens.has(token); }
// 참가 전 확인 화면에 보여 줄 방 정보 (초대 토큰이 맞을 때만)
function roomInfo(room) {
  const g = room.game, seated = g.seats.filter(Boolean);
  const hs = room.tokens.get(room.hostToken);
  const hostName = (hs != null && g.seats[hs] ? g.seats[hs].name : room.names?.get(room.hostToken)) || '';
  return {
    code: room.code, hostName, seated: seated.length, maxSeats: 9,
    mode: room.tourney ? 'tourney' : 'cash', sb: g.sb, bb: g.bb, startChips: g.startChips,
    started: g.stage !== 'waiting' || !!room.autoRun, tourneyStarted: !!(room.tourney && room.tourney.started),
    paused: !!room.paused, approval: !OPEN_ROOMS, croupier: room.croupier?.id, // 기다리는 동안 그 방의 딜러를 미리 받게
  };
}
// ---------- 방장이 내보내기 ----------
const KICK_MS = 10 * 60000; // 내보낸 사람은 10분 동안 다시 입장 요청을 못 함 (그 뒤에도 방장이 허락해야 들어옴)
// 관전자를 가리키는 짧은 번호 (토큰 원문은 방장에게도 안 보냄)
function widOf(room, tk) {
  room.wids ||= new Map();
  if (!room.wids.has(tk)) room.wids.set(tk, require('crypto').randomBytes(6).toString('hex'));
  return room.wids.get(tk);
}
// 방장 화면에 보여 줄 관전자 목록 (자리에 앉지 않고 방을 보고 있는 사람, 방장 제외)
function watchersOf(room) {
  const seen = new Set(), out = [];
  for (const c of room.sockets.values()) {
    if (c.token === room.hostToken || room.tokens.has(c.token) || seen.has(c.token)) continue;
    seen.add(c.token);
    out.push({ id: widOf(room, c.token), name: room.names?.get(c.token) || '관전자' });
  }
  return out.slice(0, 20);
}
// 진행 중인 판에 참여 중이면 폴드 처리 (내 차례면 보통 폴드, 아니면 차례는 그대로 두고 폴드만)
function foldForKick(room, s) {
  const g = room.game, p = g.seats[s];
  if (!p || !p.inHand || p.folded || !['preflop', 'flop', 'turn', 'river'].includes(g.stage)) return;
  if (g.toAct === s && !room.hold) { doAction(room, s, 'fold'); return; }
  const pre = { stage: g.stage, pot: potNow(g), toCall: Math.max(0, g.currentBet - p.bet), stack: p.chips };
  const st = g.foldOut(s);
  histAct(room, s, pre, { type: 'fold', amount: 0 });
  io.to(room.code).emit('act', { seat: s, type: 'fold', amount: 0 });
  if (st) handleStatus(room, st);
}
function kickToken(room, tk) {
  const g = room.game, s = room.tokens.has(tk) ? room.tokens.get(tk) : -1, p = s >= 0 ? g.seats[s] : null;
  const name = p ? p.name : room.names?.get(tk) || '';
  if (p) {
    foldForKick(room, s);
    ledgerOf(room, tk, p.name).cashout += p.chips; // 남은 칩은 '나감'으로 정산 기록에 남음 (일어나기와 같음)
    bustDecided(room, s);
    g.removePlayer(s);
    room.tokens.delete(tk);
  }
  room.approved.delete(tk); room.invited?.delete(tk); room.wids?.delete(tk);
  room.deniedUntil.set(tk, Date.now() + KICK_MS);
  (room.kicked ||= new Set()).add(tk);
  for (const [sid, c] of [...room.sockets]) {
    if (c.token !== tk) continue;
    room.sockets.delete(sid);
    const so = io.sockets.sockets.get(sid);
    if (!so) continue;
    so.data.kicked = true; // 연결이 끊기기 전까지 들어오는 요청(채팅 등)은 버림
    so.emit('kicked', { code: room.code, wait: Math.ceil(KICK_MS / 1000) });
    so.leave(room.code);
    setTimeout(() => so.disconnect(true), 300); // 안내가 먼저 도착하도록 조금 뒤에 끊음 (화면은 로비로)
  }
  for (const [sid, q] of [...room.pending]) if (q.token === tk) { room.pending.delete(sid); io.to(sid).emit('denied', { wait: Math.ceil(KICK_MS / 1000), kicked: true }); }
  io.to(room.code).emit('notice', name ? `방장이 ${name}님을 내보냈어요` : '방장이 관전자 한 명을 내보냈어요');
  broadcast(room); sendReqs(room);
}

// 방장이 게임 끝내기: 모두에게 알리고 방을 지움 (초대 토큰도 같이 사라짐)
function closeRoom(room) {
  if (room.closed) return;
  room.closed = true;
  clearTimers(room); clearTimeout(room.hostTimer);
  for (const sid of room.pending.keys()) io.to(sid).emit('closed', { code: room.code });
  io.to(room.code).emit('closed', { code: room.code });
  rooms.delete(room.code);
  lobbyDirty();
  // 알림이 먼저 도착하도록 조금 뒤에 이 방 연결을 끊음 (화면은 로비로 돌아가 다시 접속)
  setTimeout(() => io.in(room.code).disconnectSockets(true), 300);
}
// 이 서버를 띄운 PC에서 바로 연 화면인지 (루프백 + 터널·프록시를 거치지 않음). 터널로 온 연결도 주소는 루프백이라 헤더로 가림
function fromThisPc(socket) {
  const h = socket.handshake.headers;
  if (h['x-forwarded-for'] || h['cf-connecting-ip']) return false;
  return /^(127\.|::1$|::ffff:127\.)/.test(String(socket.handshake.address));
}
// 같은 와이파이: 방장이 서버 PC에서 localhost 로 열었을 때만 그 PC의 사설망 주소를 알려 줌 (인터넷·터널로 온 연결엔 안 알려 줌)
function lanUrls(socket) {
  if (!fromThisPc(socket)) return [];
  if (HOST && !/^(0\.0\.0\.0|::)$/.test(HOST)) return []; // 127.0.0.1 등 한 주소에만 열었으면 다른 기기는 못 들어옴
  const port = server.address()?.port;
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) {
    if (a.family === 'IPv4' && !a.internal && isLocalAddr(a.address) && !a.address.startsWith('169.254.')) out.push(`http://${a.address}:${port}`);
  }
  return out.slice(0, 4);
}

function clearTimers(room) {
  room.timerKind = null; room.hold = null;
  clearTimeout(room.turnTimer); clearTimeout(room.streetTimer); clearTimeout(room.nextTimer);
  room.turnDeadline = 0;
}

function handleStatus(room, status) {
  const g = room.game;
  clearTimers(room);
  const now = Date.now();
  if (status === 'continue') {
    const p = g.seats[g.toAct];
    const start = Math.max(now, room.readyAt || 0);
    room.turnFull = start + TURN_MS; // 이 차례의 원래 마감 (잠깐 끊겼다 돌아오면 이 시간으로 되돌림)
    // 자리비움: 끊긴 직후엔 돌아올 시간 10초, 이미 10초 넘게 비운 사람은 1.5초 만에 자동 체크/폴드 (게임은 그대로 진행)
    const ms = p && p.connected && p.sitOut ? T(1500) : p && !p.connected ? (p.awaySince && now - p.awaySince > T(10000) ? T(1500) : Math.min(TURN_MS, T(10000))) : TURN_MS; // 자리비움(직접·연속 시간 초과)은 1.5초 만에 자동 체크/폴드
    armTurn(room, start + ms);
  } else if (status === 'street') {
    holdBets(room, collectMs => {
      // 더 베팅할 사람이 없으면(올인) 남은 사람 카드를 모두 공개하고 보드를 진행
      const live = g.live();
      if (live.length > 1 && live.filter(p => !p.allIn).length <= 1) { if (!room.allinShow) room.revealAt = g.board.length; room.allinShow = true; } // 카드가 공개된 시점의 보드 장수
      broadcast(room);
      // 딜러가 칩을 다 모으고, 이전 보드 연출도 끝난 뒤에 다음 카드
      const t = Date.now();
      const wait = Math.max(collectMs || T(1100), (room.readyAt || 0) - t + T(500));
      room.timerKind = 'street';
      room.streetTimer = setTimeout(() => {
        const st = g.nextStreet();
        room.readyAt = Date.now() + T(g.stage === 'flop' ? 3200 : g.stage === 'showdown' ? 0 : 1850);
        io.to(room.code).emit('street', { stage: g.stage, board: g.board });
        handleStatus(room, st);
      }, wait);
    });
  } else if (status === 'end') {
    holdBets(room, () => endHand(room));
  }
}

// 차례 타이머를 deadline에 맞춰 다시 걸고 알림
function armTurn(room, deadline) {
  const g = room.game, now = Date.now();
  clearTimeout(room.turnTimer);
  room.turnDeadline = deadline;
  room.timerKind = 'turn';
  const key = `${g.handNo}:${g.stage}:${g.toAct}`; // 이 타이머가 맡은 차례 (판·라운드·자리)
  room.turnTimer = setTimeout(() => {
    // 다른 판·라운드·사람 차례로 넘어간 뒤에 늦게 울린 타이머는 아무것도 하지 않음 (지난 차례의 자동 체크/폴드가 새 차례에 쓰이지 않게)
    if (room.timerKind !== 'turn' || room.hold || `${g.handNo}:${g.stage}:${g.toAct}` !== key) return;
    const cur = g.seats[g.toAct];
    if (!cur) return;
    // 접속해 있는데 두 번 연속 시간을 넘기면 자리비움 (다음 핸드부터 빠짐, '돌아오기'로 복귀)
    if (cur.connected) { cur.timeouts = (cur.timeouts || 0) + 1; if (cur.timeouts >= 2 && !cur.sitOut) { cur.sitOut = true; if (cur.id) io.to(cur.id).emit('notice', '두 번 연속 시간이 지나 자리비움으로 바꿨어요. 돌아오기를 누르면 다시 참여해요'); } }
    doAction(room, g.toAct, cur.bet >= g.currentBet ? 'check' : 'fold', undefined, true);
  }, Math.max(0, deadline - now));
  broadcast(room);
}

// 배드비트: 올인으로 카드가 공개된 그 순간(쇼다운 시점) 더 높았던 사람이 남은 보드 때문에 짐 → 그 사람이 딜러 손목을 응징
const WEAPONS = ['claw', 'dagger', 'sledge', 'wrench']; // 장도리·단검·오함마·몽키스패너
const BADBEAT_MS = T(6000);
const RANKV = c => '23456789TJQKA'.indexOf(c[0]) + 2;
function bestOf(cards) { // 5~6장 중 최고 패
  if (cards.length === 5) return eval5(cards);
  let b = null; for (let i = 0; i < cards.length; i++) { const s = eval5(cards.filter((_, j) => j !== i)); if (!b || cmp(s, b) > 0) b = s; } return b;
}
function scoreAt(hole, board) {
  if (board.length >= 3) return bestOf([...hole, ...board]);
  const [a, b] = hole.map(RANKV).sort((x, y) => y - x); return [a === b ? 1 : 0, a, b]; // 프리플랍: 페어 > 높은 카드
}
function findBadBeat(g, revealAt) {
  const r = g.results; if (!r || g.board.length !== 5 || revealAt == null || revealAt >= 5) return null;
  const sd = Object.keys(r.reveal || {}).map(Number).filter(s => g.seats[s] && g.seats[s].hole.length === 2);
  if (sd.length < 2) return null;
  const b0 = g.board.slice(0, revealAt);
  const sc = sd.map(s => ({ s, v: scoreAt(g.seats[s].hole, b0) })).sort((a, b) => cmp(b.v, a.v));
  if (cmp(sc[0].v, sc[1].v) === 0) return null; // 공개 당시 비기고 있었으면 아님
  const leader = sc[0].s, main = r.pots.find(p => !p.returned) || r.pots[0];
  if (!main || main.winners.includes(leader)) return null;
  return { seat: leader, weapon: WEAPONS[Math.floor(Math.random() * WEAPONS.length)] };
}

function endHand(room) {
  const g = room.game, now = Date.now();
  histEnd(room);
  if (g.results) g.results.badbeat = findBadBeat(g, room.revealAt) || undefined;
  {
    room.readyAt = 0;
    const reveal = g.results && Object.keys(g.results.reveal || {}).length > 0;
    // 승자가 여럿이면(나눠 먹기·사이드팟 승자가 다름) 딜러가 한 명씩 1.6초 간격으로 밀어 주므로 그만큼 늦게 다음 판 (클라이언트 world.pushPot과 맞춤)
    const winners = new Set((g.results?.pots || []).flatMap(p => p.winners)).size;
    // (클라이언트: 팟 전달이 0.8+1.6×(승자-1)+2.9초에 끝나고 5.6초 전엔 수거를 시작하지 않음 → 승자 3명부터 늦어짐)
    const nextMs = (reveal ? NEXT_HAND_MS : NEXT_FOLD_MS) + T(Math.max(0, winners * 1600 - 3500)) + (g.results?.badbeat ? BADBEAT_MS : 0); // 응징 연출 시간만큼 늦춤
    // 칩을 다 잃은 사람: 결과를 다 본 뒤 12초 동안 리바인 결정 대기
    const askIn = T(reveal ? 4600 : 4000) + (g.results?.badbeat ? BADBEAT_MS : 0);
    const busted = room.tourney ? [] : g.players.filter(p => p.inHand && p.chips === 0).map(p => p.seat); // 토너먼트는 리바인 없음
    room.bust = busted.length ? { seats: new Set(busted), askAt: now + askIn, until: now + askIn + REBUY_MS } : null;
    room.nextAtNormal = now + nextMs; // 리바인 결정이 빨리 끝나도 결과·팟 전달·카드 수거 연출은 다 보여 줌
    room.nextAt = now + Math.max(nextMs, busted.length ? askIn + REBUY_MS : 0);
    // 토너먼트: 마지막 핸드가 끝나는 즉시 우승 확정 (예전엔 다음 핸드 시작 시점(14.5초 뒤)에야 확인)
    const alive = g.players.filter(p => p.chips > 0);
    if (room.tourney && room.tourney.started && alive.length === 1 && room.tourney.winner == null) {
      const t = room.tourney; t.winner = alive[0].seat; t.winnerName = alive[0].name; tRun(room, false);
      broadcast(room); io.to(room.code).emit('handEnd', g.results);
      setTimeout(() => io.to(room.code).emit('tourneyEnd', { seat: t.winner, name: t.winnerName }), T(6000)); // 팟 전달 연출을 본 뒤
      return;
    }
    if (room.pauseAfterHand) { room.pauseAfterHand = false; room.paused = true; tRun(room, false); io.to(room.code).emit('paused', { on: true }); }
    broadcast(room);
    io.to(room.code).emit('handEnd', g.results);
    if (!room.paused) scheduleNext(room);
  }
}

const REBUY_MS = T(12000);
// 토너먼트: 지정한 시간(분)마다 블라인드 100/200 → 200/400 → … → 1000/2000(최대). 일시정지 시간은 빼고 계산
const T_MAX_LV = 9;
function tElapsed(room) { const t = room.tourney; return t ? t.elapsed + (t.since ? Date.now() - t.since : 0) : 0; }
function tLevel(room) { return Math.min(T_MAX_LV, Math.floor(tElapsed(room) / (room.tourney.min * 60000))); }
function tRun(room, on) { const t = room.tourney; if (!t) return; if (on && !t.since && t.started) t.since = Date.now(); if (!on && t.since) { t.elapsed += Date.now() - t.since; t.since = null; } }
function tInfo(room) {
  const t = room.tourney; if (!t) return null;
  const lv = tLevel(room), per = t.min * 60000;
  return { winner: t.winner != null ? t.winnerName : null, min: t.min, level: lv + 1, sb: (lv + 1) * 100, bb: (lv + 1) * 200, started: !!t.started, running: !!t.since,
    nextIn: lv >= T_MAX_LV ? null : Math.max(0, (lv + 1) * per - tElapsed(room)), next: lv >= T_MAX_LV ? null : [(lv + 2) * 100, (lv + 2) * 200] };
}
function scheduleNext(room) {
  clearTimeout(room.nextTimer);
  room.timerKind = 'next';
  room.nextTimer = setTimeout(() => { room.bust = null; startHand(room); }, Math.max(T(1500), (room.nextAt || 0) - Date.now()));
}
// 리바인 결정이 다 끝났으면 기다리지 않고 진행
function bustDecided(room, seat) {
  if (!room.bust) return;
  room.bust.seats.delete(seat);
  if (room.bust.seats.size === 0) {
    room.bust = null;
    const g = room.game;
    room.nextAt = Math.min(room.nextAt || 0, Math.max(Date.now() + T(2500), room.nextAtNormal || 0)); // 예전엔 2.5초 뒤 바로 딜링 → 팟 전달·카드 수거 도중 새 카드가 나감
    if (!room.paused && g.stage === 'showdown') scheduleNext(room);
  }
}
// 정산용 장부: 토큰별 총 바이인·나갈 때 가져간 칩
function ledgerOf(room, token, name) {
  room.ledger = room.ledger || new Map();
  if (!room.ledger.has(token)) room.ledger.set(token, { name, buyin: 0, cashout: 0 });
  const L = room.ledger.get(token); if (name) L.name = name;
  return L;
}

function startHand(room) {
  const g = room.game;
  if (room.paused) return;
  if (g.stage !== 'waiting' && g.stage !== 'showdown') return;
  if (room.tourney) {
    const t = room.tourney; if (!t.started) { t.started = true; t.since = Date.now(); }
    const lv = tLevel(room); g.sb = (lv + 1) * 100; g.bb = (lv + 1) * 200;
  }
  // 딜러 교대: 10판을 채웠거나 방장이 다른 딜러를 골라 두었으면, 이번 판 전에 바꾸고 교대 연출만큼 기다렸다 시작
  const cr = room.croupier;
  // 다음 딜러는 두 판 전에 정해 화면이 그림을 미리 받게 함(pre): 한 명에 6~8MB라 교대할 때 받기 시작하면 늦음
  if (cr && !cr.plan && cr.hands >= CROUPIER_HANDS - 2) cr.plan = newCroupier(cr.id);
  if (cr && (cr.next || cr.hands >= CROUPIER_HANDS) && g.players.filter(p => p.chips > 0).length >= 2) {
    room.croupier = { id: cr.next || cr.plan || newCroupier(cr.id), hands: 0, swapUntil: Date.now() + SWAP_MS };
    broadcast(room);
    clearTimeout(room.nextTimer); room.timerKind = 'next';
    room.nextTimer = setTimeout(() => startHand(room), SWAP_MS);
    return;
  }
  g.fullShuffle = !cr || cr.hands === 0; // 새 딜러의 첫 판만 섞는 순서를 다 보여 줌
  const st = g.startHand();
  if (st && room.croupier) room.croupier.hands++;
  if (!st) {
    g.stage = 'waiting';
    const alive = g.players.filter(p => p.chips > 0);
    if (room.tourney && room.tourney.started && alive.length === 1 && room.tourney.winner == null) { room.tourney.winner = alive[0].seat; room.tourney.winnerName = alive[0].name; tRun(room, false); io.to(room.code).emit('tourneyEnd', { seat: alive[0].seat, name: alive[0].name }); }
    broadcast(room); return;
  }
  histStart(room);
  room.readyAt = Date.now() + dealMs(g.players.filter(p => p.inHand).length, g.shufflePlan);
  room.allinShow = false; room.revealAt = null;
  io.to(room.code).emit('deal', { handNo: g.handNo, dealer: g.dealer });
  handleStatus(room, st);
}

// 한 번 시작한 방은 인원이 모자라 멈췄다가 다시 2명 이상이 되면 방장 없이도 이어서 진행
function resumeIfIdle(room) {
  const g = room.game;
  if (!room.autoRun || room.paused || g.stage !== 'waiting' || room.tourney?.winner != null) return;
  if (g.players.filter(q => q.chips > 0 && (g.dealAway || (q.connected && !q.sitOut))).length < 2) return;
  clearTimeout(room.nextTimer);
  room.nextTimer = setTimeout(() => startHand(room), T(1500));
}

// ---------- 핸드 기록·통계 ----------
const HIST_MAX = 40;
function tokenOfSeat(room, seat) { for (const [t, s] of room.tokens) if (s === seat) return t; return null; }
function potNow(g) { return g.pot + g.players.reduce((a, p) => a + (p.bet || 0), 0); }
function histStart(room) {
  const g = room.game;
  room.cur = {
    no: g.handNo, t: Date.now(), sb: g.sb, bb: g.bb, dealer: g.dealer, sbSeat: g.sbSeat, bbSeat: g.bbSeat,
    players: g.players.filter(p => p.inHand).map(p => ({ seat: p.seat, name: p.name, token: tokenOfSeat(room, p.seat), stack: p.chips + p.bet, hole: [...p.hole] })),
    actions: [
      { st: 'preflop', seat: g.sbSeat, type: 'sb', amount: g.seats[g.sbSeat]?.bet || 0, pot: 0 },
      { st: 'preflop', seat: g.bbSeat, type: 'bb', amount: g.seats[g.bbSeat]?.bet || 0, pot: g.seats[g.sbSeat]?.bet || 0 },
    ],
    board: [], results: null, shown: {},
  };
}
function histAct(room, seat, pre, ev) {
  const c = room.cur; if (!c || c.no !== room.game.handNo) return;
  c.actions.push({ st: pre.stage, seat, type: ev.bet && ev.type === 'raise' ? 'bet' : ev.type, amount: ev.amount || 0, to: room.game.seats[seat]?.bet || 0, pot: pre.pot, toCall: pre.toCall, stack: pre.stack });
}
function histEnd(room) {
  const c = room.cur, g = room.game; if (!c || c.done) return;
  c.done = true; c.board = [...g.board];
  const r = g.results || { pots: [], reveal: {} };
  c.results = { pots: r.pots.map(p => ({ amount: p.amount, winners: p.winners, hand: p.hand || null })), reveal: Object.fromEntries(Object.entries(r.reveal || {}).map(([k, v]) => [k, { hole: v.hole, hand: v.hand }])) };
  c.players.forEach(p => {
    const q = g.seats[p.seat];
    const paid = c.actions.filter(a => a.seat === p.seat).reduce((a, x) => a + (x.amount || 0), 0);
    p.end = q && tokenOfSeat(room, p.seat) === p.token ? q.chips : p.stack - paid; // 핸드 도중 일어난 사람(폴드 후): 낸 칩만큼 잃음 (예전: 손익에서 빠지거나 새로 앉은 사람 칩으로 계산)
  });
  room.hist = room.hist || []; room.hist.push(c); if (room.hist.length > HIST_MAX) room.hist.shift();
  // 통계 (플레이어 토큰 기준, 이름은 최신으로)
  room.stats = room.stats || Object.create(null); // 키가 토큰이라 일반 객체면 '__proto__' 같은 토큰이 서버 전체 객체를 오염시킴
  const won = new Set(c.results.pots.flatMap(p => p.winners));
  const sawSD = new Set(Object.keys(c.results.reveal).map(Number));
  // 레이즈 판정: 낼 금액(콜)보다 더 넣었을 때만 (예전: 남은 칩이 모자라 '콜 올인'한 것도 레이즈·3벳·공격으로 셈)
  const isRaise = a => a.type === 'raise' || a.type === 'bet' || (a.type === 'allin' && a.amount > (a.toCall || 0));
  const pfAll = c.actions.filter(a => a.st === 'preflop' && a.type !== 'sb' && a.type !== 'bb');
  for (const p of c.players) {
    if (!p.token) continue;
    const S = room.stats[p.token] ||= { name: p.name, hands: 0, vpip: 0, pfr: 0, threeBet: 0, threeBetOpp: 0, bets: 0, calls: 0, sawFlop: 0, wtsd: 0, wsd: 0, won: 0, net: 0 };
    S.name = p.name; S.hands++; S.threeBetOpp ||= 0;
    S.cbet ||= 0; S.cbetOpp ||= 0; S.f3b ||= 0; S.f3bOpp ||= 0; S.netBB ||= 0;
    const mine = c.actions.filter(a => a.seat === p.seat);
    const pf = mine.filter(a => a.st === 'preflop');
    if (pf.some(a => ['call', 'raise', 'allin'].includes(a.type) && a.amount > 0)) S.vpip++;
    if (pf.some(isRaise)) S.pfr++;
    // 3벳: 프리플랍 첫 레이즈(오픈)가 나온 뒤 내 첫 액션이 두 번째 레이즈 / 기회: 오픈 레이즈 뒤 내 차례가 왔을 때 (예전: 4벳도 3벳으로, 분모는 전체 핸드)
    let raises = 0, opp = false, did = false;
    for (const a of pfAll) {
      if (a.seat === p.seat && raises === 1 && !opp) { opp = true; did = isRaise(a); }
      if (isRaise(a)) raises++;
    }
    if (opp) { S.threeBetOpp++; if (did) S.threeBet++; }
    // 3벳에 폴드: 내가 오픈 레이즈했는데 다른 사람이 3벳 → 그 뒤 내 첫 액션이 폴드인 비율
    {
      let n = 0, opener = -1, after3 = false, done = false;
      for (const a of pfAll) {
        if (done) break;
        if (after3 && a.seat === p.seat) { S.f3bOpp++; if (a.type === 'fold') S.f3b++; done = true; break; }
        if (isRaise(a)) { n++; if (n === 1) opener = a.seat; else if (n === 2 && opener === p.seat && a.seat !== p.seat) after3 = true; }
      }
    }
    // C벳: 프리플랍 마지막 레이즈한 사람이 플랍에서 먼저 벳할 기회(앞사람 아무도 벳 안 함)에 벳한 비율
    {
      const raisers = pfAll.filter(isRaise), agg = raisers.length ? raisers[raisers.length - 1].seat : -1;
      if (agg === p.seat) {
        const flop = c.actions.filter(a => a.st === 'flop');
        const i = flop.findIndex(a => a.seat === p.seat);
        if (i >= 0 && !flop.slice(0, i).some(isRaise)) { S.cbetOpp++; if (isRaise(flop[i])) S.cbet++; }
      }
    }
    const post = mine.filter(a => a.st !== 'preflop');
    S.bets += post.filter(isRaise).length; S.calls += post.filter(a => a.type === 'call' || (a.type === 'allin' && !isRaise(a))).length;
    if (c.board.length >= 3 && !pf.some(a => a.type === 'fold')) S.sawFlop++;
    if (sawSD.has(p.seat)) { S.wtsd++; if (won.has(p.seat)) S.wsd++; }
    if (won.has(p.seat)) S.won++;
    S.net += p.end - p.stack; S.netBB += (p.end - p.stack) / (c.bb || 1);
  }
}
// 보는 사람 기준으로 거르기: 남의 홀카드는 공개된 것만
function histFor(room, token) {
  return (room.hist || []).map(h => ({ ...h, players: h.players.map(p => {
    const rv = h.results?.reveal?.[p.seat]?.hole, sh = h.shown[p.seat];
    const hole = p.token && p.token === token ? p.hole : (rv || sh || [null, null]);
    return { seat: p.seat, name: p.name, stack: p.stack, end: p.end, hole: hole.map((c, i) => c || (sh && sh[i]) || null), me: !!(p.token && p.token === token) };
  }) }));
}

function doAction(room, seat, type, amount, auto) {
  const g0 = room.game, p0 = g0.seats[seat];
  const pre = { stage: g0.stage, pot: potNow(g0), toCall: p0 ? Math.max(0, g0.currentBet - p0.bet) : 0, stack: p0 ? p0.chips : 0 };
  const r = room.game.act(seat, type, amount);
  if (!r.ok) return r;
  histAct(room, seat, pre, r.event);
  if (auto) r.event.auto = true; // 시간 초과로 대신 한 액션 (본인에게 알림)
  io.to(room.code).emit('act', r.event);
  handleStatus(room, r.status);
  return r;
}

io.on('connection', socket => {
  let room = null, seat = -1;
  const ip = socket.data.ip || 'unknown';
  // 이벤트 빈도 제한: 소켓마다 몰아서 80개, 초당 45개 (시선 초당 10번 + 표정 초당 15번 + 제스처를 다 합쳐도 넉넉함). 넘치면 버림
  // 표정은 따로 초당 20개까지 (몰아서 30)
  const bucket = new TokenBucket(80, 45);
  const BUCKETS = { gesture: new TokenBucket(20, 10), history: new TokenBucket(5, 1), face: new TokenBucket(30, 20) };
  let dropped = 0;
  // 이상한 입력(null·숫자 등)이나 핸들러 예외로 서버 전체가 죽지 않게: 인자는 항상 객체, 예외는 기록만
  const on0 = socket.on.bind(socket);
  socket.on = (ev, fn) => on0(ev, (arg, ...rest) => {
    if (ev !== 'disconnect') {
      if (socket.data.kicked) return;
      if (!bucket.take() || (BUCKETS[ev] && !BUCKETS[ev].take())) { if (++dropped === 1) console.warn('rate limited', ev, ip); return; }
      if (room) seat = seatOfToken(room, token); // 자리는 매번 토큰 기준으로 확인
    } else if (room) seat = seatOfToken(room, token);
    try { fn(ev === 'disconnect' ? arg : (arg && typeof arg === 'object' && !Array.isArray(arg) ? arg : {}), ...rest); } catch (e) { console.error('handler error', ev, e); }
  });

  // 규격 번호·앱 버전 알림 (화면이 다르면 업데이트 안내). 같은 PC에서 연 방장에겐 같은 와이파이 주소도
  socket.emit('hello', { pv: PROTOCOL, app: APP_VERSION, lan: lanUrls(socket), list: ROOM_LIST, lock: !!SERVER_PW_HASH, ...(fixedHome ? { fixed: fixedHome } : {}), ...(tunnel && fromThisPc(socket) ? { tunnel, board, ...(desk ? { desk } : {}) } : {}) });
  // PC 앱: 방장 화면의 '다시 시도' → 앱이 외부 접속 링크(터널)를 새로 엶
  if (tunnel && fromThisPc(socket)) socket.on('tunnelRetry', () => toApp({ type: 'tunnelRetry' }));
  if (tunnel && fromThisPc(socket)) socket.on('desk', d => deskOp(socket, d));
  appConns();
  socket.once('disconnect', appConns);

  let token = '';
  // 플레이어 토큰 확인: 형식이 맞지 않거나 없으면 서버가 안전한 난수로 새로 만들어 알려 줌 (브라우저가 저장)
  // (예전: 빈 토큰도 받아서, 빈 토큰으로 만든 방은 빈 토큰을 보낸 누구나 방장이 될 수 있었음)
  function useToken(tok) {
    if (isValidToken(tok)) return tok;
    const t = newToken();
    socket.emit('token', t);
    return t;
  }
  // 방 입장(관전 상태로). 이미 앉아 있던 사람이면 자리 복귀
  function watch(r, tok, inv) {
    token = useToken(tok);
    for (const o of rooms.values()) if (o !== r && o.pending.delete(socket.id)) sendReqs(o); // 다른 방에 걸어 둔 입장 대기는 정리
    // 방장이 내보낸 사람: 10분 동안은 입장 요청도 못 함 (허락 없이 들어오는 시험용 방에서도)
    if (r.kicked?.has(token) && !isMember(r, token) && (r.deniedUntil.get(token) || 0) > Date.now()) return socket.emit('denied', { wait: Math.ceil((r.deniedUntil.get(token) - Date.now()) / 1000), kicked: true });
    // 허가제: 방장·이미 허락받은 사람·앉아 있던 사람만 바로 입장, 나머지는 방장에게 입장 요청
    if (!OPEN_ROOMS && r.hostToken && !isMember(r, token)) {
      // 새로 오는 사람: 방장이 보낸 초대 링크의 토큰이 맞아야 입장 요청 가능
      // (한 번 맞힌 사람은 이 초대가 살아 있는 동안 토큰 없이 다시 요청 가능: 거절 1분 뒤·새로고침)
      if (REQUIRE_INVITE && !listJoinOk(r, socket) && r.invited?.get(token) !== r.invite?.gen) {
        const res = checkInvite(r.invite, inv);
        if (res !== 'ok') {
          if (res === 'bad' && !inviteMiss.take(ip)) return socket.emit('err', '잠시 후 다시 시도해 주세요');
          return socket.emit('inviteBad', { code: r.code, reason: res });
        }
        (r.invited ||= new Map()).set(token, r.invite.gen);
      }
      const until = r.deniedUntil.get(token) || 0;
      if (until > Date.now()) { socket.emit('denied', { wait: Math.ceil((until - Date.now()) / 1000) }); return; } // 거절당한 사람은 1분간 다시 요청 못 함
      if (!r.pending.has(socket.id) && r.pending.size >= LIM.pending) return socket.emit('err', '입장 요청이 너무 많아요. 잠시 후 다시 시도해 주세요');
      r.pending.set(socket.id, { token, name: '', admit: () => { r.pending.delete(socket.id); r.approved.add(token); watch(r, token); } });
      socket.emit('needKnock', { code: r.code });
      return;
    }
    r.pending.delete(socket.id);
    room = r;
    socket.leave('lobby');
    seat = r.tokens.has(token) ? r.tokens.get(token) : -1;
    const p = seat >= 0 ? r.game.seats[seat] : null;
    if (p) { p.connected = true; p.awaySince = 0; p.id = socket.id; } else seat = -1;
    if (p && r.game.toAct === seat && r.timerKind === 'turn' && (r.turnFull || 0) > r.turnDeadline) armTurn(r, r.turnFull);
    if (!r.hostToken) r.hostToken = token;
    r.sockets.set(socket.id, { seat, token });
    socket.join(r.code);
    socket.emit('joined', { code: r.code, seat });
    socket.emit('chatLog', r.chat || []);
    broadcast(r);
    if (token === r.hostToken) { clearTimeout(r.hostTimer); sendReqs(r); } // 방장 복귀: 넘기기 타이머 취소 (예전엔 남아 있어서 다시 나가면 15초가 아니라 남은 시간 만에 넘어감)
    if (p) resumeIfIdle(r);
  }

  socket.on('create', ({ token: tok, sb, bb, chips, mode, lvlMin, listed, dealer } = {}) => {
    if (room) return;
    if (!lobbyOk(socket)) { socket.emit('locked'); return socket.emit('err', '서버 암호를 먼저 넣어 주세요'); }
    if (rooms.size >= LIM.rooms) return socket.emit('err', '지금은 방을 더 만들 수 없어요. 잠시 후 다시 시도해 주세요');
    if (!createRate.take(ip)) return socket.emit('err', '방을 너무 자주 만들었어요. 잠시 후 다시 시도해 주세요');
    tok = useToken(tok);
    const tour = mode === 'tourney';
    if (tour) { sb = 100; bb = 200; }
    const bbv = clampInt(bb, 2, 1000000, 200);
    const r = {
      code: code4(),
      game: new Game({ sb: (() => { const v = clampInt(sb, 1, bbv, Math.floor(bbv / 2)); return v >= bbv ? Math.max(1, Math.floor(bbv / 2)) : v; })(), bb: bbv, startChips: clampInt(chips, bbv * 10, 100000000, 10000) }),
      sockets: new Map(), tokens: new Map(), hostToken: tok, approved: new Set(), pending: new Map(), deniedUntil: new Map(),
      tourney: tour ? { min: clampInt(lvlMin, 1, 120, 10), elapsed: 0, since: null, started: false } : null,
      listed: ROOM_LIST && listed === true,
      croupier: { id: Number.isInteger(dealer) && dealer >= 1 && dealer <= CROUPIERS ? dealer : newCroupier(0), hands: 0 }, // 화면이 로비에서 무작위로 골라 이미 받아 둔 딜러가 있으면 그 딜러로 (두 번 받지 않게)
    };
    r.game.dealAway = tour; // 토너먼트: 자리 비운 사람도 블라인드를 내며 자동 체크/폴드 (안 그러면 칩이 묶여 우승자가 안 나오고 멈춤)
    rooms.set(r.code, r);
    watch(r, tok);
    newInvite(r, socket); // 초대 링크용 토큰 (원문은 방장에게 지금 한 번만)
    broadcast(r);
  });

  // 참가 전 확인 화면: 방에 들어가지 않고 방 정보만 확인. 초대 토큰이 맞거나 이미 이 방 사람이어야 정보를 보여 줌
  socket.on('peek', ({ code, token: tok, inv } = {}) => {
    if (!peekRate.take(ip)) return socket.emit('err', '잠시 후 다시 시도해 주세요');
    const c = String(code || '').slice(0, 8).toUpperCase();
    const r = rooms.get(c);
    if (!r) { if (!missRate.take(ip)) return socket.emit('err', '잠시 후 다시 시도해 주세요'); return socket.emit('peeked', { code: c, ok: false, reason: 'noroom' }); }
    const member = isValidToken(tok) && isMember(r, tok);
    let res = 'ok';
    if (!member && !OPEN_ROOMS && REQUIRE_INVITE && !listJoinOk(r, socket)) {
      res = isValidToken(tok) && r.invite && r.invited?.get(tok) === r.invite.gen ? 'ok' : checkInvite(r.invite, inv);
      if (res === 'bad' && !inviteMiss.take(ip)) return socket.emit('err', '잠시 후 다시 시도해 주세요');
    }
    if (res !== 'ok') return socket.emit('peeked', { code: r.code, ok: false, reason: res });
    socket.emit('peeked', { code: r.code, ok: true, member, room: roomInfo(r) });
  });

  // 방장: 초대 링크 끄기 (새 사람 입장 요청 막음, 이미 들어온 사람은 그대로) / 새 링크 만들기 (예전 링크는 무효) / 게임 끝내기
  socket.on('revokeInvite', () => {
    if (!room || token !== room.hostToken || !room.invite || room.invite.revokedAt) return;
    room.invite.revokedAt = Date.now();
    dropInvited(room);
    broadcast(room);
  });
  socket.on('rotateInvite', () => {
    if (!room || token !== room.hostToken) return;
    newInvite(room, socket);
    broadcast(room);
  });
  // 방장: 로비의 방 목록에 보이기 / 숨기기
  socket.on('setListed', ({ on } = {}) => {
    if (!room || token !== room.hostToken || !ROOM_LIST) return;
    room.listed = on === true;
    broadcast(room);
  });
  // 로비: 열린 방 목록 받기 (목록 화면을 보는 동안 바뀌면 다시 보내 줌) / 그만 받기
  socket.on('lobbyList', () => {
    if (room) return;
    if (!ROOM_LIST) return socket.emit('roomList', { off: true });
    if (!lobbyOk(socket)) return socket.emit('roomList', { locked: true });
    socket.join('lobby');
    socket.emit('roomList', { rooms: listedRooms() });
  });
  socket.on('lobbyLeave', () => socket.leave('lobby'));
  // 서버 암호 넣기 (암호가 정해진 서버만)
  socket.on('unlock', ({ pw } = {}) => {
    if (!SERVER_PW_HASH || socket.data.pwOk) return socket.emit('unlocked', { ok: true });
    if (!pwRate.take(ip)) return socket.emit('unlocked', { ok: false, wait: true });
    const ok = typeof pw === 'string' && pw.length <= 200 && require('crypto').timingSafeEqual(pwHash(pw), SERVER_PW_HASH);
    if (ok) socket.data.pwOk = true;
    socket.emit('unlocked', { ok });
  });
  socket.on('closeSession', () => {
    if (!room || token !== room.hostToken) return;
    closeRoom(room);
  });

  // 입장 요청 (이름과 함께) → 방장에게 알림
  socket.on('knock', ({ code, name } = {}) => {
    const r = rooms.get(String(code || '').toUpperCase()); if (!r) return socket.emit('noroom');
    const q = r.pending.get(socket.id); if (!q) return;
    if (!q.name && !knockRate.take(ip)) return socket.emit('err', '입장 요청을 너무 자주 보냈어요. 잠시 후 다시 시도해 주세요');
    q.name = cleanName(name, '손님'); q.at = Date.now();
    (r.names ||= new Map()).set(q.token, q.name);
    sendReqs(r);
  });
  // 방장: 허락 / 거절
  socket.on('admit', ({ sid, ok } = {}) => {
    if (!room || token !== room.hostToken) return;
    const q = room.pending.get(String(sid || '')); if (!q) return;
    room.kicked?.delete(q.token); // 내보낸 뒤 다시 온 사람: 이제는 보통 허락·거절과 같음
    if (ok) q.admit(); else { room.pending.delete(String(sid)); room.deniedUntil.set(q.token, Date.now() + 60000); io.to(String(sid)).emit('denied', { wait: 60 }); }
    sendReqs(room);
  });

  // 방장: 앉은 사람(seat)이나 관전자(wid)를 내보내기
  socket.on('kick', ({ seat: ks, wid } = {}) => {
    if (!room || token !== room.hostToken) return;
    let tk = null;
    if (Number.isInteger(ks) && ks >= 0 && ks <= 8 && room.game.seats[ks]) tk = tokenOfSeat(room, ks);
    else if (typeof wid === 'string' && /^[0-9a-f]{12}$/.test(wid)) for (const [t, w] of room.wids || []) if (w === wid) tk = t;
    if (!tk || tk === room.hostToken) return;
    kickToken(room, tk);
  });

  socket.on('watch', ({ code, token: tok, inv } = {}) => {
    if (room) return;
    const r = rooms.get(String(code || '').slice(0, 8).toUpperCase());
    if (!r) { if (!missRate.take(ip)) return socket.emit('err', '잠시 후 다시 시도해 주세요'); return socket.emit('noroom'); }
    watch(r, tok, inv);
  });

  // 원하는 자리에 앉기
  socket.on('sit', ({ seat: want, name, color, chips, avatar, made } = {}) => {
    if (!room || seat >= 0) return;
    const g = room.game;
    want = Number.isInteger(want) && want >= 0 && want <= 8 ? want : -1; // 범위 밖이면 거절 (예전엔 끝자리로 밀어넣음)
    if (want < 0) return socket.emit('err', '잘못된 자리');
    if (want < 0 || g.seats[want]) return socket.emit('err', '이미 누가 앉은 자리예요');
    if (room.tourney && room.tourney.started) return socket.emit('err', '토너먼트가 이미 시작돼서 관전만 할 수 있어요');
    seat = g.addPlayer(socket.id, cleanName(name, '플레이어'), want);
    g.seats[seat].color = cleanColor(color);
    g.seats[seat].avatar = /^[A-Za-z0-9_]{1,24}$/.test(avatar || '') ? avatar : '';
    g.seats[seat].made = cleanMade(made); // 카메라로 만든 캐릭터: 색 3개 + 머리 길이만 (사진은 오지 않음)
    g.seats[seat].chips = room.tourney ? g.startChips : clampInt(chips, g.bb * 10, 100000000, g.startChips); // 입장 칩 (토너먼트는 모두 같은 시작 칩)
    ledgerOf(room, token, g.seats[seat].name).buyin += g.seats[seat].chips;
    room.tokens.set(token, seat);
    (room.names ||= new Map()).set(token, g.seats[seat].name); // 일어난 뒤 채팅 이름 (예전: 방장이 일어나면 '관전자'로 나옴)
    room.sockets.set(socket.id, { seat, token });
    socket.emit('joined', { code: room.code, seat });
    broadcast(room);
    resumeIfIdle(room);
  });

  // 일어나기 (진행 중인 핸드에 참여 중이면 불가)
  socket.on('stand', () => {
    if (!room || seat < 0) return;
    const g = room.game, p = g.seats[seat];
    if (p && p.inHand && !p.folded && !['waiting', 'showdown'].includes(g.stage)) return socket.emit('err', '이번 핸드가 끝나면 일어날 수 있어요');
    ledgerOf(room, token).cashout += p ? p.chips : 0;
    bustDecided(room, seat);
    g.removePlayer(seat);
    room.tokens.delete(token);
    seat = -1;
    room.sockets.set(socket.id, { seat, token });
    socket.emit('joined', { code: room.code, seat });
    broadcast(room);
  });

  // 방장: 딜러 고르기 (1~10). 판이 진행 중이면 이번 판이 끝난 뒤 바뀜, 아니면 바로 교대. 새 딜러는 0판부터 다시 셈
  socket.on('setCroupier', ({ id } = {}) => {
    if (!room || token !== room.hostToken || !room.croupier) return;
    id = Math.floor(Number(id));
    if (!(id >= 1 && id <= CROUPIERS)) return;
    const g = room.game, live = ['preflop', 'flop', 'turn', 'river'].includes(g.stage), cr = room.croupier;
    if (id === cr.id) { cr.next = null; cr.plan = null; cr.hands = 0; return broadcast(room); }
    if (live || g.stage === 'showdown') cr.next = id; // 판 사이(startHand)에서 바뀜
    else room.croupier = { id, hands: 0, swapUntil: Date.now() + SWAP_MS };
    broadcast(room);
  });

  // 방장 일시정지: 진행 중인 판은 끝까지 하고 멈춤 / 재개
  socket.on('pause', ({ on } = {}) => {
    if (!room || token !== room.hostToken) return;
    const g = room.game, live = ['preflop', 'flop', 'turn', 'river'].includes(g.stage);
    if (on) {
      if (room.paused) return;
      if (live) room.pauseAfterHand = true;
      else { clearTimeout(room.nextTimer); room.paused = true; tRun(room, false); io.to(room.code).emit('paused', { on: true }); }
    } else {
      if (room.pauseAfterHand) room.pauseAfterHand = false;
      else if (room.paused) {
        room.paused = false; tRun(room, true);
        io.to(room.code).emit('paused', { on: false });
        if (g.stage === 'showdown') { room.nextAt = Math.max(room.nextAt || 0, Date.now() + T(1500)); scheduleNext(room); }
      }
    }
    broadcast(room);
  });

  // 방장 정산: 들어온 뒤 총 바이인 대비 손익
  socket.on('settle', () => {
    if (!room || token !== room.hostToken) return;
    if (!room.paused) return socket.emit('err', '일시정지한 뒤에 정산할 수 있어요');
    const g = room.game, live = ['preflop', 'flop', 'turn', 'river'].includes(g.stage);
    const rows = [];
    for (const [tok, L] of room.ledger || []) {
      const s0 = room.tokens.get(tok), p = s0 != null ? g.seats[s0] : null;
      const stack = p ? p.chips + (live && p.inHand ? p.contrib : 0) : 0;
      rows.push({ name: L.name, buyin: L.buyin, stack, cashout: L.cashout, net: stack + L.cashout - L.buyin, seated: !!p });
    }
    rows.sort((a, b) => b.net - a.net);
    io.to(room.code).emit('settlement', { rows, live });
  });

  // 검수용(HN_TEST=1 일 때만): 다음 핸드 카드 고정·칩 맞추기. 실제 서버에선 이벤트 자체가 없음
  if (process.env.HN_TEST === '1') socket.on('testRig', ({ holes, board, chips } = {}) => {
    if (!room) return;
    const ok = c => typeof c === 'string' && /^[2-9TJQKA][shdc]$/.test(c);
    const H = {}; for (const k in holes || {}) if (Array.isArray(holes[k]) && holes[k].every(ok)) H[+k] = holes[k].slice(0, 2);
    room.game.rig = { holes: H, board: Array.isArray(board) && board.every(ok) ? board.slice(0, 5) : null };
    for (const k in chips || {}) { const p = room.game.seats[+k]; if (p && room.game.stage !== 'preflop' && !(p.inHand && ['flop', 'turn', 'river'].includes(room.game.stage))) p.chips = clampInt(chips[k], 1, 1e8, p.chips); }
    broadcast(room);
  });

  socket.on('start', () => {
    if (!room || token !== room.hostToken) return;
    if (room.game.stage !== 'waiting') return; // 쇼다운 직후 start로 결과·팟 전달·리바인 시간을 건너뛰지 않게
    room.autoRun = true;
    startHand(room);
  });

  socket.on('action', ({ type, amount, hand, stage } = {}) => {
    if (!room || seat < 0) return;
    // 화면이 판·라운드를 붙여 보냈는데 이미 넘어갔으면 버림 (라운드가 바뀌는 순간 눌린·예약된 액션이 다음 라운드·다음 판에 쓰이지 않게)
    // 예전 화면(번호를 안 붙임)은 그대로 받음
    if (hand !== undefined || stage !== undefined) {
      const g = room.game;
      if (hand !== g.handNo || stage !== g.stage || room.hold) return; // 조용히 버림: 화면은 새 상태를 이미 받았거나 곧 받음
    }
    if (room.paused) return socket.emit('err', '일시정지 중이에요');
    if (Date.now() < (room.readyAt || 0) - 150) return socket.emit('err', '딜러가 카드를 돌리는 중');
    const r = doAction(room, seat, type, amount);
    if (!r.ok) socket.emit('err', r.error);
    else { const p = room.game.seats[seat]; if (p) p.timeouts = 0; }
  });
  // 자리비움 → 돌아오기
  socket.on('back', () => {
    if (!room || seat < 0) return;
    const p = room.game.seats[seat]; if (!p) return;
    p.sitOut = false; p.timeouts = 0; broadcast(room); resumeIfIdle(room);
  });
  socket.on('sitOut', () => {
    if (!room || seat < 0) return;
    const p = room.game.seats[seat]; if (!p) return;
    p.sitOut = true; broadcast(room);
  });

  // 핸드 기록·통계 요청
  socket.on('history', () => {
    if (!room) return;
    socket.emit('history', { hands: histFor(room, token), stats: Object.values(room.stats || {}), me: token ? (room.stats || {})[token]?.name : null });
  });
  // 채팅
  let lastChat = 0;
  socket.on('chat', ({ text } = {}) => {
    if (!room) return;
    const now = Date.now(); if (now - lastChat < 700) return; lastChat = now;
    const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 120); if (!t) return;
    const p = seat >= 0 ? room.game.seats[seat] : null;
    const m = { name: p ? p.name : (room.names?.get(token) || '관전자'), seat: p ? seat : -1, text: t, t: now };
    room.chat = room.chat || []; room.chat.push(m); if (room.chat.length > 60) room.chat.shift();
    io.to(room.code).emit('chat', m);
  });

  socket.on('gesture', ({ type, on, target } = {}) => {
    if (!room || seat < 0 || !GESTURES.has(type)) return;
    if (type === 'throw') { const now = Date.now(); if (now - (socket.lastThrow || 0) < 2000) return; socket.lastThrow = now; } // 투척 연타 방지
    if (type === 'beer') {
      // 맥주 끼얹기: 대상은 앉아 있는 다른 사람 자리 또는 -1(딜러). 잔을 다시 채우는 시간이 있어 3초에 한 번
      const seats = room.game.seats;
      if (!Number.isInteger(target) || target < -1 || target >= seats.length || target === seat || (target >= 0 && !seats[target])) return;
      const now = Date.now(); if (now - (socket.lastBeer || 0) < 3000) return; socket.lastBeer = now;
      socket.to(room.code).emit('gesture', { seat, type, on: true, target });
      return;
    }
    socket.to(room.code).emit('gesture', { seat, type, on: !!on });
  });

  // 쇼다운 후: 원하는 카드 공개
  socket.on('show', ({ idx } = {}) => {
    const g = room?.game;
    if (!g || g.stage !== 'showdown' || !g.results) return;
    const p = g.seats[seat];
    if (!p || !p.inHand || p.hole.length !== 2) return;
    const want = [0, 1].filter(i => Array.isArray(idx) && idx.includes(i));
    if (!want.length) return;
    const cur = g.results.reveal[seat] || { hole: [null, null], hand: null };
    const hole = cur.hole ? [...cur.hole] : [null, null];
    want.forEach(i => (hole[i] = p.hole[i]));
    g.results.reveal[seat] = { ...cur, hole };
    io.to(room.code).emit('shown', { seat, hole });
    if (room.cur && room.cur.no === g.handNo) room.cur.shown[seat] = hole;
    broadcast(room);
  });
  // 승자 세리머니
  socket.on('ceremony', ({ type } = {}) => {
    const g = room?.game;
    if (!g || g.stage !== 'showdown' || !g.results || !CEREMONIES.has(type)) return;
    if (!g.results.pots.some(p => !(p.returned && g.results.pots.length > 1) && p.winners.includes(seat))) return;
    if (room.ceremonyDone?.[seat] === g.handNo) return;
    room.ceremonyDone = { ...(room.ceremonyDone || {}), [seat]: g.handNo };
    io.to(room.code).emit('ceremony', { seat, type });
  });

  let lastLook = 0;
  socket.on('look', ({ yaw, pitch, ey, ep } = {}) => {
    if (!room || seat < 0 || Date.now() - lastLook < 80) return;
    lastLook = Date.now();
    const c = (v, m = 1.5) => Math.max(-m, Math.min(m, Number(v) || 0));
    const msg = { seat, yaw: c(yaw), pitch: c(pitch) };
    if (ey !== undefined || ep !== undefined) { msg.ey = c(ey, 0.5); msg.ep = c(ep, 0.5); } // 눈동자 방향 (웹캠 시선 추적을 켠 사람만)
    socket.to(room.code).volatile.emit('look', msg);
  });

  // 표정 (웹캠 표정을 켠 사람만): 7개 정수(0~100, 눈썹은 -100~100)만 받아 같은 방 사람에게 전달. 영상·얼굴 점은 오지 않음
  // 초당 15번까지 (0.05초 안에 또 오면 버림). null 은 '표정 끔' → 늘 전달해 받는 쪽이 평소 얼굴로 돌아가게
  let lastFace = 0, faceOn = false;
  socket.on('face', ({ f } = {}) => {
    if (!room || seat < 0) return;
    if (f === null) { if (faceOn) { faceOn = false; socket.to(room.code).emit('face', { seat, f: null }); } return; } // 켜져 있던 때만 한 번
    if (!Array.isArray(f) || f.length !== 7 || Date.now() - lastFace < 50) return;
    lastFace = Date.now(); faceOn = true;
    const c = f.map((v, i) => Math.max(i === 6 ? -100 : 0, Math.min(100, Math.round(Number(v) || 0))));
    socket.to(room.code).volatile.emit('face', { seat, f: c });
  });

  // 리바인 (칩을 다 잃었을 때). decline: 이번엔 안 함 (관전하며 나중에 다시 가능)
  socket.on('rebuy', ({ chips, decline } = {}) => {
    if (!room || seat < 0) return;
    const g = room.game, p = g.seats[seat];
    if (!p || p.chips !== 0) return;
    if (room.tourney) return socket.emit('err', '토너먼트는 리바인이 없어요');
    if (p.inHand && !p.folded && ['preflop', 'flop', 'turn', 'river'].includes(g.stage)) return;
    if (decline) { bustDecided(room, seat); return broadcast(room); }
    p.chips = clampInt(chips, g.bb * 10, 100000000, g.startChips);
    ledgerOf(room, token, p.name).buyin += p.chips;
    bustDecided(room, seat);
    io.to(room.code).emit('rebought', { seat, chips: p.chips });
    broadcast(room);
    // 대기 중이던 게임 재개
    if (g.stage === 'waiting' && !room.paused && g.players.filter(q => q.chips > 0 && (g.dealAway || (q.connected && !q.sitOut))).length >= 2 && room.autoRun) startHand(room);
  });

  socket.on('disconnect', () => {
    for (const r of rooms.values()) if (r.pending.delete(socket.id)) sendReqs(r);
    if (!room || room.closed) return;
    room.sockets.delete(socket.id);
    const g = room.game;
    const p = seat >= 0 ? g.seats[seat] : null;
    // 같은 사람이 다른 탭·기기로도 접속해 있으면 그쪽으로 넘기고 자리비움으로 바꾸지 않음 (예전: 두 번째 탭을 닫으면 첫 탭에서 플레이 중인데도 자리비움 → 다음 핸드부터 카드를 못 받음)
    const twin = p && p.id === socket.id ? [...room.sockets.entries()].find(([, c]) => c.token === token && c.seat === seat) : null;
    if (twin) p.id = twin[0];
    else if (p && p.id === socket.id) {
      // 자리비움: 자리와 칩은 그대로 두고 게임은 계속 (다음 핸드부터는 돌아올 때까지 빠짐)
      p.connected = false; p.awaySince = Date.now();
      if (g.toAct === seat && room.timerKind === 'turn') armTurn(room, Math.min(room.turnFull || Infinity, Math.max(Date.now(), room.readyAt || 0) + Math.min(TURN_MS, T(10000))));
    }
    const r = room;
    // 방장이 15초 안에 돌아오지 않으면 접속 중인 다른 사람(앉은 사람 우선)에게 방장을 넘김
    if (token === r.hostToken) {
      const ht = token;
      clearTimeout(r.hostTimer);
      r.hostTimer = setTimeout(() => {
        if (r.hostToken !== ht || [...r.sockets.values()].some(c => c.token === ht)) return;
        const cand = [...r.sockets.values()].sort((a, b) => (b.seat >= 0) - (a.seat >= 0))[0];
        if (!cand) return;
        r.hostToken = cand.token; r.approved.add(ht);
        const nm = cand.seat >= 0 && g.seats[cand.seat] ? g.seats[cand.seat].name : '관전자';
        for (const [sid, c] of r.sockets) io.to(sid).emit('notice', c.token === cand.token ? '방장이 나가서 이제 내가 방장이에요. 게임 시작·일시정지·초대는 화면 가운데 버튼과 ☰ 메뉴에 있어요' : `방장이 나가서 ${nm}님이 방장이 됐어요`);
        broadcast(r); sendReqs(r);
      }, T(15000));
    }
    if (r.sockets.size === 0) setTimeout(() => { if (r.sockets.size === 0 && rooms.get(r.code) === r) { clearTimers(r); rooms.delete(r.code); lobbyDirty(); } }, 600000);
    broadcast(r);
  });
});

// ---------- PC 앱(desktop/) 연동 ----------
// PC 앱이 이 서버를 따로 띄우면(Electron utilityProcess): 열린 포트와 다른 기기 접속 수를 앱에 알리고,
// 앱이 만든 외부 접속 링크(Cloudflare 터널) 상태를 받아 이 PC에서 연 화면(방장)에게만 알려 줌.
// 그냥 npm start 로 띄우면 아무것도 하지 않음
const parentPort = process.parentPort || null;
const viaFork = !parentPort && typeof process.send === 'function' && process.env.HN_DESKTOP === '1'; // 시험(test/desktop.js)·집 PC 서버 실행기(home-server/run.cjs)용
function toApp(m) { try { if (parentPort) parentPort.postMessage(m); else if (viaFork) process.send(m); } catch (e) {} }
// tunnel: null(앱이 아님) | { state: 'starting'|'ready'|'retrying'|'failed'|'off', url, slow }
let tunnel = parentPort || viaFork ? { state: 'starting', url: '', slow: false } : null;
const TUNNEL_URL_RE = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com$/;
let tunnelPid = 0; // 앱이 띄운 cloudflared (앱이 갑자기 죽으면 이 서버가 대신 끔)
let board = ''; // 집 PC 서버의 주소 알림판(GitHub Gist) 링크: 이 PC에서 연 방장 화면에만 보여 줌
// 고정 링크 (GitHub Pages): 페이지가 이 알림판을 읽는다고 앱이 확인했을 때만. 모두에게 알려 줌 (초대 링크 앞부분으로 씀)
const PAGES_HOME = 'https://ttangho-lee.github.io/holdem-night/'; // src/board.cjs·client/js/invite.js 와 같아야 함
let fixedHome = '';
// PC 앱 설정 (Electron 앱만 보냄, 집 PC 서버 실행기는 안 보냄): 이 PC에서 연 화면에만 보여 주고, 바꾸는 요청은 앱으로 넘김
//   home: 저장해 둔 '집 서버' 주소나 알림판 링크 · homeErr: 들어가지 못한 이유 · board: 이 앱이 주소 알림판에 적는 중(링크는 위 board)
//   boardErr: 알림판에 못 적은 이유 · alwaysOn: '이 PC를 상시 서버로' 켜짐 · autostart: 로그인하면 자동 시작
//   auto: 앱을 켜자마자 집 서버로 들어가는 중('checking')·집 서버가 꺼져 있음('off')
let desk = null;
const short = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
const HOME_URL_RE = /^(?:https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}|http:\/\/(?:10|172|192)\.\d{1,3}\.\d{1,3}\.\d{1,3}(?::\d{1,5})?)$/;
const BOARD_TOKEN_RE = /^[A-Za-z0-9_]{20,255}$/;
function deskOp(socket, d) {
  if (!desk || !fromThisPc(socket) || !d || typeof d !== 'object') return;
  if (d.op === 'home') {
    const url = typeof d.url === 'string' && HOME_URL_RE.test(d.url) ? d.url : '';
    if (d.url && !url) return socket.emit('netinfo', { desk: { ...desk, homeErr: 'bad' } });
    toApp({ type: 'deskOp', op: 'home', input: short(d.input, 300).trim(), url });
  } else if (d.op === 'board') {
    const token = typeof d.token === 'string' ? d.token.trim() : '';
    if (token && !BOARD_TOKEN_RE.test(token)) return socket.emit('netinfo', { desk: { ...desk, boardErr: '토큰 모양이 아니에요. GitHub에서 받은 토큰 전체를 붙여 넣어 주세요' } });
    toApp({ type: 'deskOp', op: 'board', token });
  } else if (d.op === 'alwaysOn') toApp({ type: 'deskOp', op: 'alwaysOn', on: d.on === true });
  else if (d.op === 'auto') {
    // 앱을 켜자마자 들어갈 집 서버: 이 PC 로비가 알림판에서 읽은 주소 → 앱이 켜져 있는지 확인하고 이 창에 엶
    const url = typeof d.url === 'string' && HOME_URL_RE.test(d.url) ? d.url : '';
    if (url) toApp({ type: 'deskOp', op: 'auto', url });
  } else if (d.op === 'autoCancel') toApp({ type: 'deskOp', op: 'autoCancel' });
  else if (d.op === 'open') {
    // 앱 주소(holdemnight://)로 받은 링크를 이 PC 로비가 풀어 준 결과: 들어갈 서버와 (방 링크면) 방·초대 토큰
    const url = typeof d.url === 'string' && HOME_URL_RE.test(d.url) ? d.url : '';
    const room = typeof d.room === 'string' && /^[A-Z0-9]{4}$/.test(d.room) ? d.room : '';
    const token = room && typeof d.token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(d.token) ? d.token : '';
    if (url) toApp({ type: 'deskOp', op: 'open', url, room, token });
  }
}
function onApp(m) {
  if (m && m.type === 'desk') {
    desk = { home: short(m.home, 300), homeErr: short(m.homeErr, 200), board: m.board === true, boardErr: short(m.boardErr, 200), alwaysOn: m.alwaysOn === true, autostart: m.autostart === true, auto: ['checking', 'off'].includes(m.auto) ? m.auto : '' };
    for (const s of io.sockets.sockets.values()) if (fromThisPc(s)) s.emit('netinfo', { desk });
    return;
  }
  if (m && m.type === 'tunnelPid' && Number.isInteger(m.pid) && m.pid > 0) { tunnelPid = m.pid; return; }
  if (m && m.type === 'board' && typeof m.url === 'string') {
    board = /^https:\/\/gist\.github\.com\/(?:[A-Za-z0-9-]+\/)?[0-9a-f]{20,40}$/.test(m.url) ? m.url : '';
    const f = board && m.pages === true ? PAGES_HOME : '';
    const changed = f !== fixedHome; fixedHome = f;
    for (const s of io.sockets.sockets.values()) if (fromThisPc(s)) s.emit('netinfo', { board, fixed: fixedHome }); else if (changed) s.emit('netinfo', { fixed: fixedHome });
    return;
  }
  if (!m || typeof m !== 'object' || m.type !== 'tunnel' || !tunnel) return;
  const state = ['starting', 'ready', 'retrying', 'failed', 'off'].includes(m.state) ? m.state : 'failed';
  const url = typeof m.url === 'string' && (TUNNEL_URL_RE.test(m.url) || (PUBLIC_URL && m.url === PUBLIC_URL)) ? m.url : '';
  tunnel = { state: state === 'ready' && !url ? 'failed' : state, url: state === 'ready' ? url : '', slow: !!m.slow };
  if (state !== 'ready' && (m.limited === true || m.error === 'ratelimit')) tunnel.limited = true; // Cloudflare 가 잠시 막음 (기다렸다 다시)
  for (const s of io.sockets.sockets.values()) if (fromThisPc(s)) s.emit('netinfo', { tunnel, lan: lanUrls(s) });
}
if (parentPort) parentPort.on('message', e => onApp(e && e.data));
else if (viaFork) process.on('message', onApp);
// 앱이 갑자기 꺼지면(강제 종료 등) 서버와 cloudflared 가 남아 계속 열려 있지 않게: 앱 프로세스가 사라지면 둘 다 끔
const appPid = +process.env.HN_PARENT_PID || 0;
if (tunnel && appPid > 0) setInterval(() => {
  try { process.kill(appPid, 0); } catch (e) {
    if (e.code === 'EPERM') return; // 살아 있음 (권한만 없음)
    console.error('앱이 꺼져서 서버도 끕니다');
    if (tunnelPid) { try { process.kill(tunnelPid); } catch (e2) {} }
    process.exit(0);
  }
}, 2000).unref();
// 다른 기기에서 들어온 연결 수 (앱 창을 닫을 때 '친구들이 접속해 있어요' 확인용)
let connsTimer = null;
function appConns() {
  if (!tunnel || connsTimer) return;
  connsTimer = setTimeout(() => {
    connsTimer = null;
    let others = 0;
    for (const s of io.sockets.sockets.values()) if (s.connected && !fromThisPc(s)) others++;
    toApp({ type: 'conns', others });
  }, 200);
}

server.on('error', e => {
  console.error('서버를 열지 못했어요:', e.code || e.message);
  toApp({ type: 'error', code: e.code || 'error' });
  setTimeout(() => process.exit(1), 50);
});
server.listen(PORT, HOST, () => {
  const port = server.address().port;
  console.log(`홀덤 서버: http://localhost:${port}`);
  toApp({ type: 'listening', port });
});
