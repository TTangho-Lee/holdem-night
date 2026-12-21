// 딜러는 1번 고정: 방이 생길 때 1번, 판을 계속해도 교대 없음, 딜러 고르기 요청은 무시
// node test/croupier.js
const { spawn } = require('child_process');
const path = require('path');
const { io } = require('socket.io-client');
const { PROTOCOL } = require('../src/protocol');

const ROOT = path.join(__dirname, '..');
let failed = 0, ipSeq = 0, tokSeq = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } return false; };
const tok = () => ('croupier_' + (++tokSeq) + '_xxxxxxxxxxxxxxxxxxxxxxxxx').slice(0, 32);
const LIVE = ['preflop', 'flop', 'turn', 'river'];

async function startServer() {
  const port = 5000 + Math.floor(Math.random() * 3000);
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, PORT: String(port), HN_OPEN: '', HN_ROOM_LIST: '1', HN_SERVER_PASSWORD: '', HN_TEST: '1', HN_TIME_SCALE: '0.05', TURN_MS: '60000', HN_DEALER_FACES: path.join(__dirname, 'fixtures', 'dealer-faces') }, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.out = ''; srv.stdout.on('data', d => (srv.out += d)); srv.stderr.on('data', d => (srv.out += d));
  srv.url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    const up = await new Promise(r => require('http').get(srv.url + '/', res => { res.resume(); r(true); }).on('error', () => r(false)));
    if (up) break; await sleep(50);
  }
  return srv;
}
const all = [];
function client(srv) {
  ipSeq++;
  const s = io(srv.url, { transports: ['websocket'], extraHeaders: { 'x-forwarded-for': `10.41.${Math.floor(ipSeq / 250)}.${ipSeq % 250}` }, reconnection: false, forceNew: true, auth: { pv: PROTOCOL } });
  s.last = {}; s.onAny((ev, d) => { s.last[ev] = d; });
  all.push(s); return s;
}
const st = h => h.last.state;
const get = (srv, p) => new Promise(r => require('http').get(srv.url + p, res => { let b = ''; res.on('data', d => (b += d)); res.on('end', () => r({ code: res.statusCode, type: res.headers['content-type'] || '', body: b })); }).on('error', () => r({ code: 0 })));

(async () => {
  const srv = await startServer();
  try {
    console.log('방 만들기: 딜러 정해짐');
    const H = client(srv); await until(() => H.connected);
    H.emit('create', { token: tok(), sb: 5, bb: 10, chips: 100000, listed: true });
    await until(() => H.last.joined && st(H));
    H.emit('sit', { seat: 0, name: 'Host', chips: 100000 }); await until(() => st(H)?.seats?.[0]);
    const code = H.last.joined.code;
    const c0 = st(H).croupier;
    ok(c0 && c0.id === 1 && c0.hands === 0, `딜러 ${c0?.id}번, 0판`);
    const G = client(srv); await until(() => G.connected);
    G.emit('watch', { code, token: tok() }); await until(() => G.last.needKnock);
    G.emit('knock', { code, name: 'Guest' }); await until(() => (H.last.joinReqs || []).length);
    H.emit('admit', { sid: H.last.joinReqs[0].sid, ok: true }); await until(() => st(G));
    G.emit('sit', { seat: 1, name: 'Guest', chips: 100000 }); await until(() => st(G)?.seats?.[1]);

    console.log('딜러 고르기 요청은 무시');
    H.emit('setCroupier', { id: 3 }); G.emit('setCroupier', { id: 4 }); await sleep(200);
    ok(st(H).croupier.id === 1, '1번 그대로');

    console.log('12판 넘게 해도 교대 없음');
    const play = setInterval(() => {
      for (const [c, seat] of [[H, 0], [G, 1]]) { const s = st(c); if (s && LIVE.includes(s.stage) && s.toAct === seat && Date.now() > (c.acted || 0)) { c.acted = Date.now() + 60; c.emit('action', { type: 'fold' }); } }
    }, 30);
    H.emit('start');
    let changed = false;
    await until(() => { if (st(H).croupier.id !== 1) changed = true; return st(H).croupier.hands >= 12; }, 60000);
    clearInterval(play);
    ok(!changed && st(H).croupier.id === 1 && st(H).croupier.hands >= 12, `${st(H).croupier.hands}판째도 1번`);

    console.log('딜러 얼굴 묶음 폴더 (서버 PC에만 있는 얼굴)');
    const f = await get(srv, '/avatars/dealers/d1/head_celeb.jpg');
    ok(f.code === 200 && /image\/jpeg/.test(f.type), '묶음 폴더의 얼굴을 줌');
    const g = await get(srv, '/avatars/dealers/d2/head_celeb.jpg');
    ok(g.code === 404, '없는 얼굴은 404 (게임은 대체 얼굴로)');
    const j = await get(srv, '/avatars/dealers/d1/dealer.json');
    ok(j.code === 200 && JSON.parse(j.body).name, '저장소의 딜러 파일도 그대로');
  } catch (e) { console.error(e); failed++; }
  finally {
    all.forEach(s => s.close()); srv.kill();
    if (failed) console.log(srv.out.slice(-1500));
    console.log(failed ? `\n${failed}개 실패` : '\n모두 통과');
    process.exit(failed ? 1 : 0);
  }
})();
