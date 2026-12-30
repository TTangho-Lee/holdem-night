// 게임 상황 테스트: 서버를 검수 모드(HN_TEST=1, 카드 고정·연출 시간 줄임)로 띄우고
// 스플릿 팟, 사이드 팟, 프리플랍 올폴드, 배드비트 응징, 탈락·리바인, 끊김·재접속, 방장 넘기기, 일시정지·정산, 토너먼트를 끝까지 돌려 칩 계산을 확인
// node test/scenarios.js
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const { io } = require('socket.io-client');

const PORT = 4400 + Math.floor(Math.random() * 400);
const URL = `http://127.0.0.1:${PORT}`;
const SCALE = 0.05;
let failed = 0, seq = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(15); } return false; };
const tok = n => ('scn_' + n + '_' + (++seq) + '_xxxxxxxxxxxxxxxxxxxxxxxx').slice(0, 32);

// 플레이어 하나: policy(st, me) 가 액션을 돌려주면 차례마다 보냄 (null이면 아무것도 안 함 = 시간 초과)
function player(name, opts = {}) {
  const ip = `10.7.${Math.floor(++seq / 250)}.${seq % 250}`;
  const s = io(URL, { transports: ['websocket'], extraHeaders: { 'x-forwarded-for': ip }, reconnection: false, forceNew: true });
  Object.assign(s, { nm: name, token: opts.token || tok(name), st: null, ev: [], errs: [], policy: opts.policy || (() => ({ type: 'call' })) });
  s.onAny((e, d) => { s.ev.push([e, d]); if (e === 'err') s.errs.push(d); });
  s.on('state', st => {
    s.st = st;
    if (st.you < 0 || st.toAct !== st.you) return;
    const me = st.seats[st.you], key = st.handNo + st.stage + st.currentBet + ':' + me.bet;
    if (s.lastKey === key) return; s.lastKey = key;
    const a = s.policy(st, me); if (!a) return;
    setTimeout(() => s.emit('action', a), (st.readyIn || 0) + 5);
  });
  return s;
}
const evs = (s, e) => s.ev.filter(x => x[0] === e).map(x => x[1]);
const seated = st => st.seats.filter(Boolean);
const chipSum = st => seated(st).reduce((a, p) => a + p.chips + p.bet, 0) + (st.potCollected || 0);

async function room(host, opts = {}) {
  host.emit('create', { token: host.token, sb: 50, bb: 100, chips: 10000, ...opts });
  await until(() => host.st && host.st.code);
  return host.st.code;
}
async function join(p, code, seat, chips) {
  p.emit('watch', { code, token: p.token });
  await until(() => p.st && p.st.code === code);
  p.emit('sit', { seat, name: p.nm, color: '#3a6ea5', chips });
  return until(() => p.st && p.st.you === seat);
}
const rig = (p, r) => p.emit('testRig', r);
const handEnds = p => evs(p, 'handEnd');
async function nextEnd(p, n0, ms = 15000) { await until(() => handEnds(p).length > n0, ms); return handEnds(p)[n0]; }
const fold = () => ({ type: 'fold' }), call = () => ({ type: 'call' }), allin = () => ({ type: 'allin' });
const none = () => null;

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(PORT), HN_OPEN: '1', HN_TEST: '1', HN_TIME_SCALE: String(SCALE), TURN_MS: '1500' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let srvErr = ''; srv.stderr.on('data', d => (srvErr += d));
  for (let i = 0; i < 100; i++) { const up = await new Promise(r => http.get(URL, res => { res.resume(); r(true); }).on('error', () => r(false))); if (up) break; await sleep(50); }
  const all = [];
  const P = (n, o) => { const s = player(n, o); all.push(s); return s; };
  const done = list => list.forEach(s => s.disconnect());
  try {
    console.log('스플릿 팟 (보드 스트레이트를 셋이 나눔, 남는 칩 1개는 버튼 다음 사람부터)');
    {
      const a = P('A'), b = P('B'), c = P('C');
      const code = await room(a, { sb: 50, bb: 100 });
      await join(a, code, 0); await join(b, code, 3); await join(c, code, 6);
      rig(a, { holes: { 0: ['2c', '2d'], 3: ['3c', '3d'], 6: ['4c', '4h'] }, board: ['5h', '6d', '7c', '8s', '9h'] });
      // 셋 다 콜(버튼이 레이즈 없이 300) → 팟 300 → 100씩
      await sleep(50); a.emit('start');
      const r = await nextEnd(a, 0);
      ok(r && r.pots.length === 1 && r.pots[0].winners.length === 3 && r.pots[0].amount === 300, `세 명이 팟 300을 나눔 (${JSON.stringify(r && r.pots)})`);
      await until(() => a.st.stage === 'showdown');
      ok(seated(a.st).every(p => p.chips === 10000), '나눈 뒤 모두 10000 그대로');
      ok(['A', 'B', 'C'].every((n, i) => a.st.seats[[0, 3, 6][i]].handName === '스트레이트'), '쇼다운에 세 명 모두 스트레이트 표시');
      // 홀수 팟: 다음 핸드에서 B가 1칩 더 걸어 팟을 나누어 떨어지지 않게는 못 하므로 엔진 단위로 확인
      const { Game } = require('../engine');
      const g = new Game({ sb: 5, bb: 10 }); [0, 1, 2].forEach(i => g.addPlayer('p' + i, 'P' + i, i));
      g.seats[0].chips = 1001; g.seats[1].chips = 1000; g.seats[2].chips = 1000;
      g.rig = { holes: { 0: ['2c', '2d'], 1: ['3c', '3d'], 2: ['Kc', 'Qd'] }, board: ['Ah', 'Ad', 'As', 'Ac', '7h'] };
      let st = g.startHand();
      while (st !== 'end') { if (st === 'street') { st = g.nextStreet(); continue; } st = g.act(g.toAct, 'allin').status; }
      ok(g.results.pots.reduce((x, p) => x + p.amount, 0) === 3001 && g.players.reduce((x, p) => x + p.chips, 0) === 3001, '홀수 칩 팟도 칩 합계 그대로 (3001)');
      done([a, b, c]);
    }

    console.log('사이드 팟 (스택 1000·3000·6000 세 명 올인, 짧은 사람이 메인, 중간이 사이드, 큰 사람은 남은 칩 돌려받음)');
    {
      const a = P('Short', { policy: allin }), b = P('Mid', { policy: allin }), c = P('Big', { policy: allin });
      const code = await room(a, { sb: 50, bb: 100, chips: 1000 });
      await join(a, code, 1, 1000); await join(b, code, 4, 3000); await join(c, code, 7, 6000);
      rig(a, { holes: { 1: ['Ah', 'Ad'], 4: ['Kh', 'Kd'], 7: ['Qh', 'Qd'] }, board: ['2c', '7s', '9d', 'Jc', '3h'] });
      await sleep(50); a.emit('start');
      const r = await nextEnd(a, 0, 20000);
      const pots = r ? r.pots.map(p => [p.amount, p.winners.join(','), !!p.returned]) : [];
      ok(JSON.stringify(pots) === JSON.stringify([[3000, '1', false], [4000, '4', false], [3000, '7', true]]), `팟 나눔 메인 3000(Short)·사이드 4000(Mid)·반환 3000(Big): ${JSON.stringify(pots)}`);
      await until(() => a.st.stage === 'showdown');
      const ch = [1, 4, 7].map(i => a.st.seats[i].chips);
      ok(ch.join() === '3000,4000,3000', `끝난 뒤 칩 3000·4000·3000 (${ch})`);
      ok(chipSum(a.st) === 10000, '칩 합계 10000 그대로');
      ok(!r.badbeat, '이긴 사람이 처음부터 앞서 있었으면 응징 없음');
      done([a, b, c]);
    }

    console.log('프리플랍 올폴드 (빅 블라인드가 가져감, 카드 공개 없음, 원하면 한 장만 공개)');
    {
      const a = P('A', { policy: fold }), b = P('B', { policy: fold }), c = P('C', { policy: fold });
      const code = await room(a);
      await join(a, code, 0); await join(b, code, 2); await join(c, code, 5);
      await sleep(50); a.emit('start');
      const r = await nextEnd(a, 0);
      const bbSeat = a.st.bbSeat;
      ok(r && r.pots.length === 1 && r.pots[0].winners[0] === bbSeat && r.pots[0].amount === 150, `빅 블라인드(${bbSeat}번)가 150 가져감 (${JSON.stringify(r && r.pots)})`);
      ok(Object.keys(r.reveal || {}).length === 0, '카드 공개 없음');
      const w = [a, b, c].find(s => s.st.you === bbSeat);
      w.emit('show', { idx: [1] });
      await until(() => evs(a, 'shown').length > 0);
      const sh = evs(a, 'shown')[0];
      ok(sh && sh.seat === bbSeat && sh.hole[0] === null && typeof sh.hole[1] === 'string', '이긴 사람이 고른 한 장만 공개됨');
      ok(chipSum(a.st) === 30000, '칩 합계 30000 그대로');
      done([a, b, c]);
    }

    console.log('배드비트 응징 (프리플랍 올인 AA가 KK에게 리버 K로 짐 → AA가 응징, 다음 판이 연출만큼 늦게)');
    {
      const a = P('A', { policy: allin }), b = P('B', { policy: allin });
      const code = await room(a);
      await join(a, code, 2); await join(b, code, 6);
      rig(a, { holes: { 2: ['Ah', 'Ac'], 6: ['Kh', 'Kc'] }, board: ['2d', '7s', '9c', 'Jd', 'Ks'] });
      await sleep(50); a.emit('start');
      const r = await nextEnd(a, 0, 20000);
      ok(r && r.badbeat && r.badbeat.seat === 2 && ['claw', 'dagger', 'sledge', 'wrench'].includes(r.badbeat.weapon), `응징: 2번(AA)이 무기 ${r && r.badbeat && r.badbeat.weapon}`);
      ok(r.pots[0].winners[0] === 6 && a.st.seats[6].chips === 20000 && a.st.seats[2].chips === 0, 'KK가 20000 모두 가져가고 AA는 0');
      console.log('탈락·리바인');
      await until(() => a.st.bustSeats.includes(2));
      ok(a.st.rebuyLeft > 0, '탈락한 사람에게 리바인 결정 시간');
      ok(a.st.rebuyIn > 0 && a.st.rebuyIn < a.st.rebuyLeft, '리바인 창은 결과와 역전 응징 장면을 본 뒤에 (rebuyIn)');
      a.emit('rebuy', { chips: 5000 });
      await until(() => a.st.seats[2].chips === 5000);
      ok(a.st.seats[2].chips === 5000 && a.st.bustSeats.length === 0, '리바인 5000, 탈락 목록에서 빠짐');
      a.policy = fold; b.policy = fold;
      const n1 = handEnds(a).length;
      await nextEnd(a, n1, 20000);
      ok(handEnds(a).length > n1, '리바인 뒤 다음 핸드 진행');
      a.emit('pause', { on: true });
      await until(() => a.st.paused || a.st.pauseAfterHand);
      await until(() => a.st.paused, 15000);
      a.emit('settle');
      await until(() => evs(a, 'settlement').length > 0);
      const rows = evs(a, 'settlement')[0].rows;
      ok(rows.reduce((x, r) => x + r.net, 0) === 0, `정산 손익 합계 0 (${rows.map(r => r.name + ' ' + r.net).join(', ')})`);
      ok(rows.find(r => r.name === 'A').buyin === 15000, 'A 총 바이인 10000+5000');
      done([a, b]);
    }

    console.log('끊김·재접속 (내 차례에 끊기면 잠시 뒤 자동 폴드, 같은 토큰으로 돌아오면 자리·칩·내 카드 그대로)');
    {
      const a = P('Host', { policy: call }), b = P('Drop', { policy: none }), c = P('C', { policy: call });
      const code = await room(a);
      await join(a, code, 0); await join(b, code, 4); await join(c, code, 8);
      rig(a, { holes: { 4: ['Ts', 'Td'] } });
      await sleep(50); a.emit('start');
      await until(() => b.st && b.st.stage === 'preflop' && b.st.seats[4].hole);
      const myHole = b.st.seats[4].hole.join();
      await until(() => a.st.toAct === 4, 10000);
      b.disconnect();
      await until(() => a.st.seats[4] && !a.st.seats[4].connected);
      ok(a.st.seats[4] && !a.st.seats[4].connected, '끊긴 사람 자리는 그대로, 연결 끊김 표시');
      await until(() => evs(a, 'act').some(e => e.seat === 4), 10000);
      const auto = evs(a, 'act').find(e => e.seat === 4);
      ok(auto && auto.type === 'fold' && auto.auto, '끊긴 사람 차례는 자동 폴드');
      const b2 = P('Drop', { token: b.token, policy: call });
      b2.emit('watch', { code, token: b.token });
      await until(() => b2.st && b2.st.you === 4);
      ok(b2.st.you === 4 && b2.st.seats[4].connected, '같은 토큰으로 돌아오면 4번 자리로 복귀');
      ok((b2.st.seats[4].hole || []).join() === myHole, `돌아온 사람에게 이번 핸드 내 카드 다시 보임 (${myHole})`);
      ok(!b2.st.seats[0].hole && !b2.st.seats[8].hole, '돌아온 사람에게 남의 카드는 안 보임');

      console.log('방장 넘기기 (방장이 나가 돌아오지 않으면 앉은 사람에게)');
      a.disconnect();
      await until(() => b2.st.host >= 0 && b2.st.host !== 0, 4000);
      ok(b2.st.host === 4 || b2.st.host === 8, `방장이 앉아 있던 사람(${b2.st.host}번)에게 넘어감`);
      const newHost = b2.st.isHost ? b2 : c;
      await until(() => newHost.st.isHost, 4000);
      ok(newHost.st.isHost, '새 방장 화면에 방장 표시');
      const a2 = P('Host', { token: a.token });
      a2.emit('watch', { code, token: a.token });
      await until(() => a2.st && a2.st.you === 0);
      ok(a2.st.you === 0 && !a2.st.isHost, '원래 방장은 자리로 돌아오지만 방장은 넘어간 그대로');
      done([b2, c, a2]);
    }

    console.log('핸드 도중 폴드하고 일어나기 (낸 칩은 팟에 남고 칩 합계 그대로)');
    {
      const a = P('A', { policy: call }), b = P('B', { policy: (st, me) => (me.bet > 0 && st.currentBet > me.bet ? fold() : call()) }), c = P('C', { policy: (st, me) => (st.stage === 'preflop' && st.currentBet === st.bb ? { type: 'raise', amount: 400 } : call()) });
      const code = await room(a);
      await join(a, code, 1); await join(b, code, 3); await join(c, code, 5);
      await sleep(50); a.emit('start');
      await until(() => b.st.seats[3] && b.st.seats[3].folded, 10000);
      const before = b.st.seats[3].chips;
      b.emit('stand');
      await until(() => !a.st.seats[3]);
      const r = await nextEnd(a, 0, 20000);
      const total = r.pots.reduce((x, p) => x + p.amount, 0);
      ok(r && seated(a.st).reduce((x, p) => x + p.chips, 0) + before === 30000, `일어난 사람 칩(${before}) + 남은 사람 칩 = 30000 (팟 ${total})`);
      done([a, b, c]);
    }

    console.log('토너먼트 (모두 올인, 마지막 한 명 우승, 리바인 불가)');
    {
      const a = P('A', { policy: allin }), b = P('B', { policy: allin }), c = P('C', { policy: allin });
      const code = await room(a, { mode: 'tourney', lvlMin: 5 });
      await join(a, code, 0); await join(b, code, 3); await join(c, code, 6);
      rig(a, { holes: { 0: ['Ah', 'Ac'], 3: ['Kh', 'Kc'], 6: ['Qh', 'Qc'] }, board: ['2d', '7s', '9c', 'Jd', '3s'] });
      await sleep(50); a.emit('start');
      await until(() => evs(a, 'tourneyEnd').length > 0, 20000);
      const te = evs(a, 'tourneyEnd')[0];
      ok(te && te.name === 'A', `우승 ${te && te.name}`);
      ok(a.st.tourney.winner === 'A' && a.st.seats[0].chips === 30000, '우승자 칩 30000');
      b.emit('rebuy', { chips: 10000 });
      await sleep(150);
      ok(b.st.seats[3].chips === 0 && b.errs.some(e => /토너먼트/.test(e)), '토너먼트는 리바인 거절');
      const n = handEnds(a).length; await sleep(800);
      ok(handEnds(a).length === n, '우승이 정해진 뒤 다음 핸드 없음');
      done([a, b, c]);
    }

    console.log('긴 대전 (9명, 여러 전략, 칩 합계가 핸드마다 그대로)');
    {
      const strat = [allin, call, fold, (st, me) => (Math.random() < 0.3 ? { type: 'raise', amount: st.currentBet + st.minRaise } : call()), call, allin, (st, me) => (Math.random() < 0.5 ? fold() : call()), call, allin];
      const ps = strat.map((f, i) => P('P' + i, { policy: f }));
      const code = await room(ps[0], { sb: 50, bb: 100, chips: 2000 });
      let buy = 0;
      for (let i = 0; i < 9; i++) { await join(ps[i], code, i, 2000 + i * 500); buy += 2000 + i * 500; }
      // 탈락하면 바로 리바인
      ps.forEach(s => s.on('state', st => { const me = st.seats[st.you]; if (me && me.chips === 0 && st.bustSeats.includes(st.you) && !s.rb) { s.rb = st.handNo; buy += 1000; s.emit('rebuy', { chips: 1000 }); } if (s.rb && s.rb !== st.handNo) s.rb = 0; }));
      await sleep(50); ps[0].emit('start');
      let bad = 0, n = 0;
      for (let h = 0; h < 12; h++) {
        await nextEnd(ps[0], h, 30000); n++;
        await sleep(30);
        const st = ps[0].st, sum = seated(st).reduce((x, p) => x + p.chips, 0);
        if (st.stage === 'showdown' && sum !== buy) { bad++; console.log('    합계', sum, '바이인', buy, 'hand', st.handNo); }
      }
      ok(n === 12 && bad === 0, `12핸드 동안 칩 합계 = 총 바이인 (${n}핸드, 틀린 핸드 ${bad})`);
      done(ps);
    }
  } catch (e) { console.error(e); failed++; }
  srv.kill();
  if (/handler error|TypeError|ReferenceError/.test(srvErr)) { console.log(srvErr); failed++; }
  console.log(failed ? `\n상황 테스트 실패 ${failed}건` : '\n상황 테스트 모두 통과');
  process.exit(failed ? 1 : 0);
})();
