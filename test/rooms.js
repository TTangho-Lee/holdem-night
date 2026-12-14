// 한 서버에 방 여러 개: 로비의 열린 방 목록, 목록에서 입장 요청, 목록 숨기기, 서버 암호, 여러 방 동시 진행
// node test/rooms.js
const { spawn } = require('child_process');
const path = require('path');
const { io } = require('socket.io-client');
const { PROTOCOL } = require('../src/protocol');

const ROOT = path.join(__dirname, '..');
let failed = 0, ipSeq = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } return false; };
const tok = n => ('roomtest_' + n + '_xxxxxxxxxxxxxxxxxxxx').slice(0, 32);

async function startServer(env = {}) {
  const port = 5000 + Math.floor(Math.random() * 2000);
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, PORT: String(port), HN_OPEN: '', HN_ROOM_LIST: '', HN_SERVER_PASSWORD: '', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.out = ''; srv.stdout.on('data', d => (srv.out += d)); srv.stderr.on('data', d => (srv.out += d));
  srv.url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    const up = await new Promise(r => require('http').get(srv.url + '/', res => { res.resume(); r(true); }).on('error', () => r(false)));
    if (up) break; await sleep(50);
  }
  return srv;
}
function client(srv) {
  ipSeq++;
  const s = io(srv.url, { transports: ['websocket'], extraHeaders: { 'x-forwarded-for': `10.30.${Math.floor(ipSeq / 250)}.${ipSeq % 250}` }, reconnection: false, forceNew: true, auth: { pv: PROTOCOL } });
  s.last = {}; s.count = {};
  s.onAny((ev, d) => { s.last[ev] = d; s.count[ev] = (s.count[ev] || 0) + 1; });
  return s;
}
const connected = s => until(() => s.connected);
async function makeRoom(srv, name, opts = {}) {
  const h = client(srv); await connected(h);
  if (opts.pw) { h.emit('unlock', { pw: opts.pw }); await until(() => h.last.unlocked); }
  h.emit('create', { token: tok(name), sb: opts.sb || 5, bb: opts.bb || 10, chips: 1000, listed: opts.listed });
  await until(() => h.last.joined && h.last.state);
  if (h.last.joined) { h.emit('sit', { seat: 0, name, chips: 1000 }); await until(() => h.last.state?.seats?.[0]); }
  h.code = h.last.joined?.code;
  return h;
}

(async () => {
  const all = [];
  let srv = await startServer();
  try {
    console.log('열린 방 목록 (기본 켜짐)');
    const lob = client(srv); all.push(lob); await connected(lob);
    await until(() => lob.last.hello);
    ok(lob.last.hello?.list === true && lob.last.hello?.lock === false, 'hello: 목록 켜짐, 암호 없음');
    lob.emit('lobbyList'); await until(() => lob.last.roomList);
    ok(Array.isArray(lob.last.roomList?.rooms) && lob.last.roomList.rooms.length === 0, '처음엔 빈 목록');

    const A = await makeRoom(srv, '방장A', { listed: true }); all.push(A);
    const B = await makeRoom(srv, '방장B', { listed: true, sb: 50, bb: 100 }); all.push(B);
    const Hd = await makeRoom(srv, '방장C', { listed: false }); all.push(Hd);
    ok(A.code && B.code && Hd.code && new Set([A.code, B.code, Hd.code]).size === 3, `방 3개가 서로 다른 코드 (${A.code}, ${B.code}, ${Hd.code})`);
    ok(A.last.state.listed === true && A.last.state.listAvail === true && Hd.last.state.listed === false, '방장 상태에 목록 표시 여부');
    await until(() => (lob.last.roomList?.rooms || []).length === 2);
    const codes = (lob.last.roomList?.rooms || []).map(r => r.code).sort();
    ok(JSON.stringify(codes) === JSON.stringify([A.code, B.code].sort()), '로비에 목록에 보이는 방 2개만 자동으로 올라옴 (숨긴 방 제외)');
    const rb = lob.last.roomList.rooms.find(r => r.code === B.code);
    ok(rb && rb.bb === 100 && rb.seated === 1 && rb.hostName === '방장B', '목록에 블라인드·앉은 사람·방장 이름');
    ok(!JSON.stringify(lob.last.roomList).includes('token') && !JSON.stringify(lob.last.roomList).includes('inv'), '목록에 초대 토큰 없음');

    console.log('목록에서 입장 요청');
    const g = client(srv); all.push(g); await connected(g);
    g.emit('peek', { code: A.code, token: tok('g') }); await until(() => g.last.peeked);
    ok(g.last.peeked?.ok === true && g.last.peeked.room?.code === A.code, '초대 링크 없이 목록의 방 정보 확인');
    g.emit('watch', { code: A.code, token: tok('g') }); await until(() => g.last.needKnock);
    ok(!!g.last.needKnock, '방장 허락 받는 입장 요청으로 이어짐');
    g.emit('knock', { code: A.code, name: '손님' }); await until(() => (A.last.joinReqs || []).length);
    A.emit('admit', { sid: A.last.joinReqs[0].sid, ok: true }); await until(() => g.last.state);
    ok(g.last.state && g.last.joined?.code === A.code, '방장이 허락하면 입장');
    const n = client(srv); all.push(n); await connected(n);
    n.emit('watch', { code: Hd.code, token: tok('n') }); await until(() => n.last.inviteBad);
    ok(n.last.inviteBad?.reason === 'missing' && !n.last.needKnock, '목록에서 숨긴 방은 여전히 초대 링크가 있어야 함');

    console.log('방장이 목록에서 숨기기·다시 보이기');
    const g2 = client(srv); all.push(g2); await connected(g2);
    g.emit('setListed', { on: false }); await sleep(200);
    ok(A.last.state.listed === true, '방장이 아니면 바꿀 수 없음');
    A.emit('setListed', { on: false }); await until(() => A.last.state.listed === false);
    await until(() => (lob.last.roomList?.rooms || []).length === 1);
    ok(lob.last.roomList.rooms.length === 1 && lob.last.roomList.rooms[0].code === B.code, '숨기면 로비 목록에서 바로 빠짐');
    g2.emit('watch', { code: A.code, token: tok('g2') }); await until(() => g2.last.inviteBad);
    ok(g2.last.inviteBad?.reason === 'missing', '숨긴 뒤엔 목록으로 입장 요청 못 함');
    A.emit('setListed', { on: true }); await until(() => (lob.last.roomList?.rooms || []).length === 2);
    ok(lob.last.roomList.rooms.length === 2, '다시 보이면 목록에 돌아옴');

    console.log('여러 방 동시 진행');
    const Bg = client(srv); all.push(Bg); await connected(Bg);
    Bg.emit('watch', { code: B.code, token: tok('bg') }); await until(() => Bg.last.needKnock);
    Bg.emit('knock', { code: B.code, name: '비손님' }); await until(() => (B.last.joinReqs || []).length);
    B.emit('admit', { sid: B.last.joinReqs[0].sid, ok: true }); await until(() => Bg.last.state);
    g.emit('sit', { seat: 1, name: '손님', chips: 1000 }); Bg.emit('sit', { seat: 1, name: '비손님', chips: 1000 });
    await until(() => A.last.state?.seats?.[1] && B.last.state?.seats?.[1]);
    A.emit('start'); B.emit('start');
    const started = await until(() => A.last.state?.handNo >= 1 && B.last.state?.handNo >= 1 || (A.last.state?.started && B.last.state?.started), 5000);
    ok(started, '두 방이 각자 게임 시작');
    const pa = A.last.state?.pot ?? 0, pb = B.last.state?.pot ?? 0;
    ok(JSON.stringify(A.last.state?.seats?.map(s => s && s.name)) !== JSON.stringify(B.last.state?.seats?.map(s => s && s.name)), '방마다 자리·플레이어가 따로');
    ok(!Bg.last.state?.seats?.some(s => s && s.name === '손님'), 'B방 사람에게 A방 사람이 안 보임');
    console.log(`       (팟: A ${pa}, B ${pb})`);
  } finally {
    all.forEach(s => s.close()); srv.kill();
  }

  srv = await startServer({ HN_SERVER_PASSWORD: 'secret-pw-1' });
  const all2 = [];
  try {
    console.log('서버 암호');
    const x = client(srv); all2.push(x); await connected(x);
    await until(() => x.last.hello);
    ok(x.last.hello?.lock === true, 'hello: 암호 걸림');
    x.emit('lobbyList'); await until(() => x.last.roomList);
    ok(x.last.roomList?.locked === true && !x.last.roomList.rooms, '암호 전엔 목록 안 보임');
    x.emit('create', { token: tok('x'), sb: 5, bb: 10, chips: 1000 }); await until(() => x.count.locked);
    ok(!!x.count.locked && !x.last.joined, '암호 전엔 방을 못 만듦');
    x.emit('unlock', { pw: 'wrong' }); await until(() => x.last.unlocked);
    ok(x.last.unlocked?.ok === false, '틀린 암호 거절');
    const H = await makeRoom(srv, '방장', { pw: 'secret-pw-1', listed: true }); all2.push(H);
    ok(!!H.code, '맞는 암호 뒤엔 방 만들기');
    x.last.unlocked = null; x.emit('unlock', { pw: 'secret-pw-1' }); await until(() => x.last.unlocked);
    ok(x.last.unlocked?.ok === true, '맞는 암호 → 풀림');
    x.last.roomList = null; x.emit('lobbyList'); await until(() => x.last.roomList?.rooms);
    ok((x.last.roomList?.rooms || []).some(r => r.code === H.code), '암호 뒤엔 목록이 보임');
    const y = client(srv); all2.push(y); await connected(y);
    y.emit('watch', { code: H.code, token: tok('y') }); await until(() => y.last.inviteBad || y.last.needKnock);
    ok(y.last.inviteBad && !y.last.needKnock, '암호 없이 목록의 방에 입장 요청 못 함');
    const z = client(srv); all2.push(z); await connected(z);
    for (let i = 0; i < 12; i++) z.emit('unlock', { pw: 'guess' + i });
    await until(() => z.last.unlocked?.wait, 2000);
    ok(!!z.last.unlocked?.wait, '암호를 계속 틀리면 잠시 막힘');
  } finally {
    all2.forEach(s => s.close()); srv.kill();
  }

  srv = await startServer({ HN_ROOM_LIST: '0' });
  const all3 = [];
  try {
    console.log('목록 끄기 (HN_ROOM_LIST=0)');
    const q = client(srv); all3.push(q); await connected(q); await until(() => q.last.hello);
    ok(q.last.hello?.list === false, 'hello: 목록 꺼짐');
    const H = await makeRoom(srv, '방장', { listed: true }); all3.push(H);
    ok(H.last.state.listed === false && H.last.state.listAvail === false, 'listed 를 보내도 목록에 안 올라감');
    q.emit('lobbyList'); await until(() => q.last.roomList);
    ok(q.last.roomList?.off === true, '목록 요청 → off');
    q.emit('watch', { code: H.code, token: tok('q') }); await until(() => q.last.inviteBad);
    ok(q.last.inviteBad?.reason === 'missing', '초대 링크만으로 입장 (예전 그대로)');
  } finally {
    all3.forEach(s => s.close()); srv.kill();
  }
  console.log(failed ? `\n${failed}개 실패` : '\n모두 통과');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
