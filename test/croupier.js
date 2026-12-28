// 딜러 10명: 방이 생길 때 1~10 중 하나, 10판마다 다른 딜러로 교대(판 사이), 방장만 고를 수 있고 판 중이면 끝난 뒤 바뀜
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
    ok(c0 && c0.id >= 1 && c0.id <= 10 && c0.hands === 0, `딜러 ${c0?.id}번, 0판`);
    const G = client(srv); await until(() => G.connected);
    G.emit('watch', { code, token: tok() }); await until(() => G.last.needKnock);
    G.emit('knock', { code, name: 'Guest' }); await until(() => (H.last.joinReqs || []).length);
    H.emit('admit', { sid: H.last.joinReqs[0].sid, ok: true }); await until(() => st(G));
    G.emit('sit', { seat: 1, name: 'Guest', chips: 100000 }); await until(() => st(G)?.seats?.[1]);

    console.log('방장 아닌 사람은 딜러를 못 바꿈');
    const other = c0.id === 3 ? 4 : 3;
    G.emit('setCroupier', { id: other }); await sleep(200);
    ok(st(H).croupier.id === c0.id, '그대로');
    console.log('방장이 기다리는 중에 고르면 바로 바뀜 (교대 연출 시간 포함)');
    H.emit('setCroupier', { id: other }); await until(() => st(H).croupier.id === other);
    ok(st(H).croupier.id === other && st(H).croupier.swap > 0, `${other}번으로, swap ${st(H).croupier.swap}ms`);
    H.emit('setCroupier', { id: 99 }); H.emit('setCroupier', { id: 'x' }); await sleep(150);
    ok(st(H).croupier.id === other, '잘못된 번호는 무시');

    // 판 진행: 차례인 사람이 폴드 → 판이 빨리 끝남
    const play = setInterval(() => {
      for (const [c, seat] of [[H, 0], [G, 1]]) { const s = st(c); if (s && LIVE.includes(s.stage) && s.toAct === seat && Date.now() > (c.acted || 0)) { c.acted = Date.now() + 60; c.emit('action', { type: 'fold' }); } }
    }, 30);
    H.emit('start');
    console.log('판 중에 고르면 이번 판이 끝난 뒤 바뀜');
    await until(() => LIVE.includes(st(H).stage), 8000);
    const want = other === 5 ? 6 : 5;
    const hn = st(H).handNo;
    H.emit('setCroupier', { id: want }); await sleep(100);
    ok(st(H).croupier.id === other, '판 중엔 그대로');
    await until(() => st(H).croupier.id === want, 15000);
    ok(st(H).croupier.id === want && st(H).handNo === hn && st(H).croupier.hands === 0, `판이 끝난 뒤 ${want}번, 0판부터`);
    const swapHand = st(H).handNo;
    await until(() => st(H).handNo > swapHand, 15000);
    ok(st(H).handNo === swapHand + 1 && st(H).croupier.hands === 1, '교대 뒤 다음 판 시작, 1판째');

    console.log('10판마다 교대 (앞 딜러와 다른 딜러)');
    let preSeen = null, preOk = true;
    const seen = [];
    let lastId = want, swaps = 0;
    const t0 = Date.now();
    while (swaps < 2 && Date.now() - t0 < 60000) {
      await sleep(30);
      const c = st(H).croupier;
      if (c.pre && c.id === lastId) preSeen = c.pre;
      if (c.id !== lastId) { if (preSeen !== c.id) preOk = false; preSeen = null; seen.push({ from: lastId, to: c.id, hands: c.hands }); swaps++; lastId = c.id; }
      if (!seen.length) { if (c.hands > 10) break; }
    }
    clearInterval(play);
    ok(seen.length === 2, `교대 ${seen.length}번`);
    ok(preOk, '바뀌기 전 판에 다음 딜러를 미리 알려 줌');
    ok(seen.every(x => x.to !== x.from && x.to >= 1 && x.to <= 10), '매번 다른 딜러로: ' + seen.map(x => `${x.from}→${x.to}`).join(', '));
    ok(st(H).croupier.hands <= 10, '한 딜러가 10판을 넘지 않음');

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
