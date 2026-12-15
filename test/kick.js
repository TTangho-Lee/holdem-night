// 방장이 플레이어 내보내기: 방장만 가능, 판 중이면 폴드, 칩은 정산 기록에, 10분 재입장 막기, 관전자도
// node test/kick.js
const { spawn } = require('child_process');
const path = require('path');
const { io } = require('socket.io-client');
const { PROTOCOL } = require('../src/protocol');

const ROOT = path.join(__dirname, '..');
let failed = 0, ipSeq = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } return false; };
let tokSeq = 0;
const tok = () => ('kicktest_' + (++tokSeq) + '_xxxxxxxxxxxxxxxxxxxxxxxxx').slice(0, 32);
const LIVE = ['preflop', 'flop', 'turn', 'river'];

async function startServer() {
  const port = 5000 + Math.floor(Math.random() * 3000);
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, PORT: String(port), HN_OPEN: '', HN_ROOM_LIST: '1', HN_SERVER_PASSWORD: '', HN_TEST: '1', HN_TIME_SCALE: '0.1', TURN_MS: '60000' }, stdio: ['ignore', 'pipe', 'pipe'] });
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
  const s = io(srv.url, { transports: ['websocket'], extraHeaders: { 'x-forwarded-for': `10.40.${Math.floor(ipSeq / 250)}.${ipSeq % 250}` }, reconnection: false, forceNew: true, auth: { pv: PROTOCOL } });
  s.last = {}; s.count = {};
  s.onAny((ev, d) => { s.last[ev] = d; s.count[ev] = (s.count[ev] || 0) + 1; });
  all.push(s);
  return s;
}
const connected = s => until(() => s.connected);
async function makeRoom(srv, name) {
  const h = client(srv); await connected(h);
  h.emit('create', { token: tok(), sb: 5, bb: 10, chips: 1000, listed: true });
  await until(() => h.last.joined && h.last.state);
  h.emit('sit', { seat: 0, name, chips: 1000 }); await until(() => h.last.state?.seats?.[0]);
  h.code = h.last.joined.code;
  return h;
}
// 목록의 방에 들어가 (방장 허락) 자리에 앉기. seat 가 없으면 관전만
async function join(srv, host, name, seat) {
  const c = client(srv); await connected(c);
  c.tk = tok();
  c.emit('watch', { code: host.code, token: c.tk }); await until(() => c.last.needKnock);
  host.last.joinReqs = null;
  c.emit('knock', { code: host.code, name }); await until(() => (host.last.joinReqs || []).length);
  host.emit('admit', { sid: host.last.joinReqs[0].sid, ok: true }); await until(() => c.last.state);
  if (seat != null) { c.emit('sit', { seat, name, chips: 1000 }); await until(() => c.last.state?.seats?.[seat]?.name === name); }
  return c;
}
const st = h => h.last.state;
const total = s => s.seats.reduce((a, p) => a + (p ? p.chips + p.bet : 0), 0) + s.potCollected;

function engineTests() {
  const { Game } = require('../engine');
  console.log('엔진: 차례가 아닌 사람 폴드 (foldOut)');
  const mk = chips => { const g = new Game({ sb: 5, bb: 10, startChips: 1000 }); chips.forEach((c, i) => { const s = g.addPlayer('p' + i, 'P' + i, i); g.seats[s].chips = c; }); g.dealer = chips.length - 1; return g; };
  // 3명: 딜러 0, SB 1, BB 2 → 0이 먼저
  let g = mk([1000, 1000, 1000]); g.startHand();
  ok(g.toAct === 0, '처음 차례는 딜러(0)');
  ok(g.foldOut(1) === null && g.seats[1].folded && g.toAct === 0, '1 폴드: 판 계속, 차례 그대로');
  ok(g.foldOut(2) === 'end' && g.stage === 'showdown' && g.results.pots[0].winners[0] === 0 && g.seats[0].chips === 1015, '2 폴드: 혼자 남은 0이 블라인드를 가져감');
  ok(g.foldOut(0) === null, '판이 끝난 뒤엔 아무것도 안 함');
  // 0이 10칩 올인, 1 콜 → BB(2) 차례(옵션). 1을 내보내면 2 혼자 베팅 가능 + 낼 돈 없음 → 다음 카드로
  g = mk([10, 1000, 1000]); g.startHand();
  g.act(0, 'call'); g.act(1, 'call');
  ok(g.toAct === 2 && g.seats[0].allIn, 'BB 옵션 차례, 0은 올인');
  const before = g.players.reduce((a, p) => a + p.chips + p.bet, 0) + g.pot;
  ok(g.foldOut(1) === 'street' && g.toAct === -1 && g.pot === 30, '1 폴드 → 이번 라운드 베팅 끝, 칩은 팟으로');
  ok(g.players.reduce((a, p) => a + p.chips + p.bet, 0) + g.pot === before, '칩 합계 그대로');
}

(async () => {
  engineTests();
  const srv = await startServer();
  try {
    console.log('방 준비: 방장 + 3명 + 관전자');
    const H = await makeRoom(srv, '방장');
    const A = await join(srv, H, '에이', 2);
    const B = await join(srv, H, '비', 4);
    const C = await join(srv, H, '씨', 6);
    const W = await join(srv, H, '구경꾼');
    await until(() => (st(H).watchers || []).length === 1);
    ok(st(H).watchers?.length === 1 && st(H).watchers[0].name === '구경꾼' && /^[0-9a-f]{12}$/.test(st(H).watchers[0].id), '방장 화면에만 관전자 목록 (이름 + 짧은 번호)');
    ok(st(A).watchers === undefined, '다른 사람 화면엔 관전자 목록 없음');
    ok(!JSON.stringify(st(H).watchers).includes(W.tk), '관전자 목록에 토큰 원문 없음');

    console.log('방장이 아니면 못 내보냄');
    A.emit('kick', { seat: 4 }); A.emit('kick', { seat: 0 });
    await sleep(300);
    ok(st(H).seats[4]?.name === '비' && st(H).seats[0]?.name === '방장' && !B.last.kicked, '플레이어가 보낸 내보내기는 무시');
    H.emit('kick', { seat: 0 }); await sleep(200);
    ok(st(H).seats[0]?.name === '방장' && !H.last.kicked, '방장은 자기 자신을 못 내보냄');
    H.emit('kick', { seat: 'x' }); H.emit('kick', { wid: '../../' }); H.emit('kick', null); await sleep(200);
    ok(st(H).seats.filter(Boolean).length === 4, '이상한 값은 무시');

    console.log('관전자 내보내기');
    H.emit('kick', { wid: st(H).watchers[0].id });
    await until(() => W.last.kicked);
    ok(W.last.kicked?.code === H.code && W.last.kicked.wait === 600, '관전자에게 내보냄 안내 (10분)');
    await until(() => !W.connected);
    ok(!W.connected, '관전자 연결이 끊김');
    await until(() => (st(H).watchers || []).length === 0);
    ok((st(H).watchers || []).length === 0, '관전자 목록에서 빠짐');
    ok(/구경꾼님을 내보냈어요/.test(A.last.notice || ''), '방 사람들에게 알림');

    console.log('같은 브라우저로 바로 다시 들어오기');
    const W2 = client(srv); await connected(W2);
    W2.emit('watch', { code: H.code, token: W.tk }); await until(() => W2.last.denied || W2.last.state);
    ok(W2.last.denied?.kicked === true && W2.last.denied.wait > 590 && !W2.last.state && !W2.last.needKnock, '10분 동안 입장 요청 막힘 (내보냄 안내)');
    W2.disconnect();

    console.log('게임 시작 → 차례가 아닌 사람을 판 도중 내보내기');
    H.emit('start');
    await until(() => LIVE.includes(st(H)?.stage) && st(H).toAct >= 0 && st(H).turnLeft > 0, 6000);
    const s0 = st(H), before = total(s0), toAct0 = s0.toAct;
    ok(s0.stage === 'preflop' && s0.seats.filter(p => p && p.inHand).length === 4, '4명이 카드를 받음');
    const victim = [2, 4, 6].find(i => i !== toAct0);
    const V = { 2: A, 4: B, 6: C }[victim];
    const vChips = s0.seats[victim].chips, vBet = s0.seats[victim].bet;
    H.emit('kick', { seat: victim });
    await until(() => V.last.kicked && st(H).seats[victim] === null);
    ok(!!V.last.kicked && st(H).seats[victim] === null, `판 도중 ${s0.seats[victim].name} 내보냄: 자리가 비워짐`);
    ok(st(H).stage === 'preflop' && st(H).toAct === toAct0, '판은 계속, 차례는 그대로');
    ok(total(st(H)) === before - vChips, `칩 합계 맞음 (낸 ${vBet}칩은 팟에 남고 남은 ${vChips}칩은 가지고 나감)`);
    const pot1 = st(H).pot;
    ok(pot1 === s0.pot, '이미 낸 칩은 팟에 그대로');
    await until(() => !V.connected);
    ok(!V.connected, '내보낸 사람 연결이 끊김');

    console.log('남은 사람으로 판 끝내기');
    const rest = [H, A, B, C].filter(x => x !== V);
    for (let i = 0; i < 20 && LIVE.includes(st(H).stage); i++) {
      await until(() => !LIVE.includes(st(H).stage) || (st(H).toAct >= 0 && st(H).turnLeft > 0), 4000);
      await sleep(250); // 딜링 연출 끝나기를 조금 더
      const s = st(H); if (!LIVE.includes(s.stage)) break;
      const who = rest.find(x => x.last.joined?.seat === s.toAct);
      const p = s.seats[s.toAct];
      who.emit('action', { type: p.bet >= s.currentBet ? 'check' : 'call' });
      await until(() => st(H).toAct !== s.toAct || st(H).stage !== s.stage, 3000);
    }
    await until(() => st(H).stage === 'showdown', 8000);
    ok(st(H).stage === 'showdown', '판이 정상적으로 끝남');
    const won = (st(H).results?.pots || []).reduce((a, p) => a + p.amount, 0);
    ok(won >= pot1, `팟(${won})에 내보낸 사람이 낸 칩 포함`);
    ok(total(st(H)) === before - vChips, '판이 끝난 뒤에도 칩 합계 맞음');

    console.log('내 차례인 사람을 내보내기');
    await until(() => LIVE.includes(st(H).stage) && st(H).toAct >= 0 && st(H).turnLeft > 0, 15000);
    const s1 = st(H);
    if (s1.toAct === 0) { H.emit('action', { type: 'call' }); await until(() => st(H).toAct !== 0, 3000); }
    const s2 = st(H), t2 = s2.toAct;
    const V2 = rest.find(x => x !== H && x.last.joined?.seat === t2);
    ok(!!V2, '방장이 아닌 사람 차례');
    if (V2) {
      H.emit('kick', { seat: t2 });
      await until(() => st(H).seats[t2] === null);
      ok(st(H).seats[t2] === null && st(H).toAct !== t2, '차례였던 사람은 폴드로 넘어가고 자리 비움');
      await until(() => LIVE.includes(st(H).stage) ? st(H).toAct >= 0 : true, 3000);
      ok(LIVE.includes(st(H).stage) || st(H).stage === 'showdown', `판 진행 이어짐 (${st(H).stage})`);
    }

    console.log('둘만 남았을 때 상대를 내보내면 판이 바로 끝남');
    await until(() => st(H).stage === 'showdown' || st(H).stage === 'waiting', 15000);
    await until(() => LIVE.includes(st(H).stage) && st(H).toAct >= 0 && st(H).turnLeft > 0, 15000);
    const s3 = st(H);
    const last = s3.seats.findIndex((p, i) => p && i !== 0);
    ok(s3.seats.filter(Boolean).length === 2 && last > 0, '방장 + 1명');
    const hBefore = s3.seats[0].chips + s3.seats[0].bet, potBefore = s3.pot;
    H.emit('kick', { seat: last });
    await until(() => st(H).stage === 'showdown' && st(H).seats[last] === null, 4000);
    ok(st(H).stage === 'showdown' && st(H).results?.pots?.[0]?.winners?.[0] === 0, '방장이 팟을 가져가며 판 끝남');
    ok(st(H).seats[0].chips === hBefore + (potBefore - s3.seats[0].bet), '방장 칩 = 원래 칩 + 상대가 낸 칩');
    await sleep(1500);
    ok(st(H).stage === 'showdown' || st(H).stage === 'waiting', '혼자 남으면 다음 판은 시작 안 함');

    console.log('정산 기록');
    H.emit('pause', { on: true }); await until(() => st(H).paused);
    H.emit('settle'); await until(() => H.last.settlement);
    const rows = H.last.settlement?.rows || [];
    const sum = rows.reduce((a, r) => a + r.net, 0);
    ok(rows.length === 4 && rows.filter(r => !r.seated).length === 3, '내보낸 3명 모두 정산 표에 (나감)으로 남음');
    ok(sum === 0, `정산 손익 합계 0 (${sum})`);

    console.log('채팅: 내보낸 직후 끊기기 전에 보낸 말은 버림');
    const D = await join(srv, H, '디', 3);
    const chatN = H.count.chat || 0;
    H.emit('kick', { seat: 3 });
    await until(() => D.last.kicked);
    D.emit('chat', { text: '안 나갈래' });
    await sleep(400);
    ok((H.count.chat || 0) === chatN, '내보낸 사람의 채팅은 안 보임');

    console.log('채팅을 보낸 사람도 다시 들어오기 막힘');
    const D2 = client(srv); await connected(D2);
    D2.emit('watch', { code: H.code, token: D.tk }); await until(() => D2.last.denied);
    ok(D2.last.denied?.kicked === true, '막힘 확인');
  } catch (e) { console.error(e); failed++; }
  finally {
    all.forEach(s => s.disconnect());
    srv.kill();
    if (/handler error|TypeError|ReferenceError/.test(srv.out)) { console.log(srv.out); failed++; }
  }
  console.log(failed ? `\n실패 ${failed}개` : '\n모두 통과');
  process.exit(failed ? 1 : 0);
})();
