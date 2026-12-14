// 라운드·판이 넘어갈 때 남는 액션이 없는지 테스트
// 1) 예약 액션(체크 or 폴드·콜·아무거나 콜) 계산: 누른 그 판·그 라운드에서만 쓰이고, 넘어가면 사라지는지
// 2) 실제 서버에서 봇 넷이 여러 판을 돌며: 지난 라운드·지난 판 표시를 붙인 늦은 액션을 일부러 보내도 서버가 버리는지,
//    화면과 같은 방식의 예약 액션을 계속 켜고 끄며 쳐도 예약이 다른 라운드에서 실행되지 않는지
// (카드가 다음 판에 남지 않는지는 실제 화면이 필요해서 test/clean-reset-browser.js 에서 따로 확인)
// node test/clean-reset.js
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const { io } = require('socket.io-client');

const PORT = 4900 + Math.floor(Math.random() * 400);
const URL = `http://127.0.0.1:${PORT}`;
const HANDS = +process.env.HANDS || 40;
let failed = 0, seq = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(15); } return false; };
const tok = n => ('cln_' + n + '_' + (++seq) + '_xxxxxxxxxxxxxxxxxxxxxxxx').slice(0, 32);

(async () => {
  const { PreAction, roundKey, stamp } = await import('../client/js/preact.js');
  const S = (handNo, stage) => ({ handNo, stage });

  console.log('예약 액션 계산');
  {
    const P = new PreAction();
    P.set('cof', S(3, 'flop'), 0);
    ok(P.sync(S(3, 'flop'), { toCall: 0 }) && P.on === 'cof', '같은 라운드에선 예약이 그대로');
    ok(!P.sync(S(3, 'turn'), { toCall: 0 }) && P.on === null, '플랍에서 켠 체크 or 폴드는 턴으로 넘어가면 사라짐');
    P.set('cof', S(3, 'flop'), 0);
    ok(P.take(S(3, 'turn'), 0) === null && P.on === null, '실행 직전에 라운드가 바뀌었으면 아무것도 안 보냄 (예약도 지움)');
    P.set('any', S(7, 'river'), 0);
    ok(P.take(S(8, 'river'), 0) === null, '지난 판에서 켠 아무거나 콜은 다음 판 같은 라운드 이름이어도 안 나감');
    P.set('any', S(7, 'river'), 0);
    ok(!P.sync(S(7, 'river'), { inHand: false }), '판에서 빠지면(폴드·쇼다운) 예약 취소');
    P.set('call', S(2, 'preflop'), 200);
    ok(!P.sync(S(2, 'preflop'), { toCall: 600 }), '콜 N 예약은 걸린 금액이 바뀌면 취소');
    P.set('any', S(2, 'preflop'), 200);
    ok(!P.sync(S(2, 'preflop'), { toCall: 5000, allinCall: true }), '콜이 곧 올인이 되면 아무거나 콜 취소');
    P.set('cof', S(4, 'turn'), 0);
    const a = P.take(S(4, 'turn'), 300);
    ok(a && a.type === 'fold' && P.on === null, '같은 라운드 내 차례: 낼 돈이 있으면 폴드, 한 번 쓰면 사라짐');
    P.set('cof', S(4, 'turn'), 0);
    ok(P.take(S(4, 'turn'), 0)?.type === 'check', '낼 돈이 없으면 체크');
    P.set('call', S(5, 'flop'), 100);
    ok(P.take(S(5, 'flop'), 100)?.type === 'call', '콜 N: 금액 그대로면 콜');
    ok(P.take(S(5, 'flop'), 100) === null, '한 번 실행한 뒤엔 같은 라운드에서도 다시 안 나감');
    ok(JSON.stringify(stamp({ type: 'check' }, S(9, 'turn'))) === '{"type":"check","hand":9,"stage":"turn"}', '보내는 액션에 판·라운드 표시');
    ok(roundKey(null) === '' && roundKey(S(1, 'flop')) === '1:flop', '라운드 열쇠');
  }

  console.log(`실제 서버에서 봇 넷이 ${HANDS}판 (늦은 액션·예약 액션 섞어서)`);
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(PORT), HN_OPEN: '1', HN_TEST: '1', HN_TIME_SCALE: '0.05', TURN_MS: '60000' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let srvErr = ''; srv.stderr.on('data', d => (srvErr += d));
  for (let i = 0; i < 100; i++) { const up = await new Promise(r => http.get(URL, res => { res.resume(); r(true); }).on('error', () => r(false))); if (up) break; await sleep(50); }
  const bots = [];
  const stats = { stale: 0, pre: 0, preFired: 0, preWrongRound: 0, preLeft: 0, plain: 0 };
  const acts = [];
  try {
    // 봇: 스스로는 절대 폴드하지 않음 → 폴드가 한 번이라도 나오면 늦은(지난 라운드) 액션이 쓰인 것
    // stampMode: 'stamp'(새 화면) | 'plain'(예전 화면: 표시 없이 보냄)
    function bot(name, stampMode) {
      const s = io(URL, { transports: ['websocket'], extraHeaders: { 'x-forwarded-for': `10.9.0.${++seq}` }, reconnection: false, forceNew: true });
      Object.assign(s, { nm: name, token: tok(name), st: null, lastRound: '', P: new PreAction(), timer: null, mode: stampMode });
      const send = (a, st) => s.emit('action', s.mode === 'stamp' ? stamp(a, st) : a);
      s.on('act', ev => { if (s === bots[0]) acts.push(ev); if (s.st && ev.seat === s.st.you) { s.P.clear(); clearTimeout(s.timer); s.timer = null; } });
      s.on('state', st => {
        const prev = s.st; s.st = st;
        if (st.you < 0) return;
        const me = st.seats[st.you];
        const betting = ['preflop', 'flop', 'turn', 'river'].includes(st.stage);
        const inHand = me && me.inHand && !me.folded && !me.allIn && betting;
        const toCall = me ? Math.min(Math.max(0, st.currentBet - me.bet), me.chips) : 0;
        // 화면과 같은 규칙: 라운드·판이 바뀌거나 판에서 빠지면 예약 취소
        if (prev && (prev.handNo !== st.handNo || prev.stage !== st.stage)) { if (s.P.on) stats.preLeft++; s.P.clear(); }
        if (s.P.on && !s.P.sync(st, { inHand, toCall, allinCall: toCall >= (me?.chips || 0) && toCall > 0 })) s.P.clear();
        if (!inHand) return;
        if (st.toAct !== st.you) {
          // 내 차례가 아닐 때 가끔 예약 (체크 or 폴드는 낼 돈이 없을 때만 → 폴드가 나오면 안 됨)
          if (!s.P.on && Math.random() < 0.3) { const k = toCall > 0 ? 'any' : (Math.random() < 0.5 ? 'cof' : 'any'); s.P.set(k, st, toCall); s.P.setAt = roundKey(st); stats.pre++; }
          return;
        }
        const round = roundKey(st);
        if (s.lastRound === round + ':' + st.currentBet + ':' + me.bet) return;
        const first = !s.lastRound.startsWith(round + ':');
        const prevRound = s.lastRound.split(':').slice(0, 2).join(':');
        s.lastRound = round + ':' + st.currentBet + ':' + me.bet;
        clearTimeout(s.timer);
        s.timer = setTimeout(() => {
          s.timer = null;
          const st2 = s.st; if (!st2 || st2.toAct !== st2.you || roundKey(st2) !== round) return;
          const me2 = st2.seats[st2.you], tc = Math.max(0, st2.currentBet - me2.bet);
          // 이번 라운드 첫 차례: 지난 라운드(또는 지난 판) 표시를 붙인 폴드를 먼저 보냄 = 라운드가 넘어가는 순간 늦게 도착한 액션
          if (first && prevRound && s.mode === 'stamp' && Math.random() < 0.6) {
            const [h, stg] = prevRound.split(':');
            s.emit('action', { type: 'fold', hand: +h, stage: stg }); stats.stale++;
          }
          if (s.P.on) {
            const want = s.P.setAt;
            const a = s.P.take(st2, tc);
            if (a) { stats.preFired++; if (want !== roundKey(st2)) stats.preWrongRound++; if (a.type === 'fold') a.type = 'call'; setTimeout(() => send(a, st2), 5); return; }
          }
          const r = Math.random();
          const a = r < 0.8 || me2.chips <= tc ? { type: 'call' } : { type: 'raise', amount: st2.currentBet + st2.minRaise };
          if (s.mode === 'plain') stats.plain++;
          setTimeout(() => send(a, st2), 5);
        }, (st.readyIn || 0) + 10 + Math.random() * 30);
      });
      bots.push(s);
      return s;
    }
    const A = bot('A', 'stamp'), B = bot('B', 'stamp'), C = bot('C', 'stamp'), D = bot('D', 'plain');
    A.emit('create', { token: A.token, sb: 50, bb: 100, chips: 100000 });
    await until(() => A.st && A.st.code);
    const code = A.st.code;
    for (const [s, seat] of [[A, 0], [B, 2], [C, 5], [D, 7]]) {
      if (s !== A) { s.emit('watch', { code, token: s.token }); await until(() => s.st && s.st.code === code); }
      s.emit('sit', { seat, name: s.nm, color: '#3a6ea5', chips: 100000 });
      await until(() => s.st && s.st.you === seat);
    }
    A.emit('start');
    const done = await until(() => A.st && A.st.handNo > HANDS, 240000);
    ok(done, `${HANDS}판을 끝까지 진행 (지금 ${A.st && A.st.handNo}판째)`);
    const folds = acts.filter(e => e.type === 'fold');
    ok(folds.length === 0, `지난 라운드 표시를 붙인 폴드 ${stats.stale}번을 보냈지만 하나도 쓰이지 않음 (폴드 ${folds.length}번)`);
    ok(acts.filter(e => e.auto).length === 0, '시간 초과로 대신 한 액션 없음');
    ok(stats.stale > 10, `늦은 액션을 충분히 보냄 (${stats.stale}번)`);
    ok(stats.preFired > 5 && stats.preWrongRound === 0, `예약 액션 ${stats.pre}번 중 ${stats.preFired}번 실행, 다른 라운드에서 실행된 것 0번 (${stats.preWrongRound})`);
    ok(stats.preLeft > 0, `실행 전에 라운드가 넘어가 버려진 예약도 있음 (${stats.preLeft}번)`);
    ok(stats.plain > 5 && acts.some(e => e.seat === 7), '표시 없이 보내는 예전 화면 액션도 그대로 받음');
    const st = A.st, sum = st.seats.filter(Boolean).reduce((a, p) => a + p.chips + p.bet, 0) + (st.potCollected || 0);
    ok(sum === 400000, `칩 총합 그대로 (${sum})`);
  } catch (e) { console.error(e); failed++; }
  finally {
    bots.forEach(s => s.disconnect());
    srv.kill();
    if (/handler error|TypeError|ReferenceError/.test(srvErr)) { console.log(srvErr.slice(0, 1500)); failed++; }
  }
  console.log(failed ? `\n${failed}개 실패` : '\n모두 통과');
  process.exit(failed ? 1 : 0);
})();
