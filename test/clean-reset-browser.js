// 실제 화면(헤드리스 크롬)으로 여러 판을 돌리며 확인:
//  - 새 판이 시작되면 지난 판 카드(보드·번 카드·공개 카드·폴드 카드)가 하나도 남지 않는지
//    (일부러: 상대가 다 폴드해서 이긴 봇이 수거 직전에 카드를 보여 주고, 다음 판엔 자리비움으로 빠짐 → 예전엔 이 카드가 남았음)
//  - 라운드(플랍·턴·리버)나 판이 바뀌면 켜 둔 예약 버튼이 모두 꺼지는지, 화면이 보내는 액션이 항상 지금 라운드·내 차례 것인지
// 크롬(또는 chrome-headless-shell)과 puppeteer-core 가 필요해서 npm test 에는 넣지 않음
// CHROME=<크롬 실행 파일> PUPPETEER=<puppeteer-core 경로> SOCKETIO=<socket.io-client 경로> node test/clean-reset-browser.js
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const puppeteer = require(process.env.PUPPETEER || 'puppeteer-core');
const { io } = require(process.env.SOCKETIO || 'socket.io-client');

const PORT = 5400 + Math.floor(Math.random() * 400);
const URL = `http://127.0.0.1:${PORT}`;
const HANDS = +process.env.HANDS || 14;
const SCALE = process.env.SCALE || '1';
let failed = 0, seq = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 20000, step = 100) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(step); } return false; };

// 봇: 가끔 폴드. 다 폴드해서 이기면 카드 수거 직전에 카드를 보여 주고(공개 동작 중 수거), 다음 판은 자리비움으로 쉼
function bot(code, seat, name) {
  const s = io(URL, { transports: ['websocket'], extraHeaders: { 'x-forwarded-for': `10.8.0.${++seq}` }, forceNew: true, reconnection: false });
  s.token = ('cbr_' + name + '_' + seq + '_xxxxxxxxxxxxxxxxxxxxxxxxx').slice(0, 32);
  s.shows = 0; s.aways = 0;
  s.on('connect', () => s.emit('watch', { code, token: s.token }));
  let sat = false, lastKey = '', away = -1;
  s.on('state', st => {
    s.st = st;
    if (!sat && st.code === code) { sat = true; s.emit('sit', { seat, name, color: '#3a6ea5', chips: 50000 }); }
    if (st.you < 0) return;
    const me = st.seats[st.you];
    if (away >= 0 && st.handNo > away && me?.sitOut) { away = -1; s.emit('back'); }
    if (st.toAct !== st.you) return;
    const key = st.handNo + st.stage + st.currentBet + ':' + me.bet;
    if (key === lastKey) return; lastKey = key;
    const toCall = st.currentBet - me.bet, r = Math.random();
    const a = toCall > 0 && r < 0.55 ? { type: 'fold' } : r < 0.9 ? { type: 'call' } : { type: 'raise', amount: st.currentBet + st.minRaise };
    setTimeout(() => s.connected && s.emit('action', a), (st.readyIn || 0) + 150 + Math.random() * 300);
  });
  s.on('handEnd', res => {
    const me = s.st && s.st.seats[s.st.you];
    if (!me || !res || Object.keys(res.reveal || {}).length) return;
    if (!res.pots.some(p => p.winners.includes(s.st.you))) return;
    // 다 폴드해서 이김: 화면이 카드를 거두기 시작하는 즈음(3초 뒤)에 공개 동작이 걸리게 보여 줌
    setTimeout(() => { s.emit('show', { idx: [0, 1] }); s.shows++; if (Math.random() < 0.7) { s.emit('sitOut'); away = s.st.handNo; s.aways++; } }, 2300 + Math.random() * 600);
  });
  return s;
}

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(PORT), HN_OPEN: '1', HN_TEST: '1', HN_TIME_SCALE: SCALE, TURN_MS: '60000' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let srvErr = ''; srv.stderr.on('data', d => (srvErr += d));
  for (let i = 0; i < 100; i++) { const up = await new Promise(r => http.get(URL, res => { res.resume(); r(true); }).on('error', () => r(false))); if (up) break; await sleep(50); }
  let chromeArgs = ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
  let exe = process.env.CHROME;
  if (!exe) { try { const C = require(process.env.SPARTICUZ || '@sparticuz/chromium'); exe = await C.executablePath(); chromeArgs = [...C.args, ...chromeArgs]; } catch (e) { console.log('크롬을 찾을 수 없어요: CHROME=<경로>'); process.exit(2); } }
  const browser = await puppeteer.launch({ executablePath: exe, headless: 'shell', args: chromeArgs, defaultViewport: { width: 960, height: 540 }, protocolTimeout: 600000 });
  const bots = [];
  try {
    const p = await browser.newPage();
    const logs = [];
    p.on('pageerror', e => logs.push(e.message));
    await p.goto(URL + '/?q=low&rec', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#createBtn', { visible: true, timeout: 60000 });
    await p.evaluate(() => { document.querySelector('#name').value = '나'; document.querySelector('#createBtn').click(); });
    await until(() => p.evaluate(() => !document.querySelector('#hud').classList.contains('hidden')), 30000);
    await until(() => p.evaluate(() => !document.querySelector('#sitModal').classList.contains('hidden') || !!window.__world?.state), 15000);
    await p.evaluate(() => {
      const m = document.querySelector('#sitModal');
      if (m.classList.contains('hidden')) document.querySelectorAll('#seatLayer .seat')[0].click();
      else document.querySelector('#seatPick button[data-i="0"]')?.click();
      document.querySelector('#name').value = '나'; document.querySelector('#sitGo').click();
    });
    await until(() => p.evaluate(() => window.__world?.state?.you === 0), 15000);
    const code = await p.evaluate(() => window.__world.state.code);
    bots.push(bot(code, 2, '봇1'), bot(code, 4, '봇2'), bot(code, 6, '봇3'));
    await until(() => p.evaluate(() => window.__world.state.seats.filter(Boolean).length === 4), 20000);

    // 화면 안에서 감시: 보내는 액션 기록, 라운드가 바뀔 때 예약 버튼 상태, 새 판 카드 검사
    await p.evaluate(() => {
      const W = window.__world, S = window.__socket;
      W.maxDt = 5; // 느린 헤드리스 화면에서도 게임 시계가 실제 시간대로 가게
      const R = window.__r = { sent: [], badSend: [], preLeft: [], cardBad: [], checks: 0, rounds: 0, preOn: 0 };
      const emit = S.emit.bind(S);
      S.emit = (ev, a, ...rest) => {
        if (ev === 'action') {
          const st = W.state;
          R.sent.push(a);
          if (!st || a.hand !== st.handNo || a.stage !== st.stage || st.toAct !== st.you) R.badSend.push({ a, hand: st?.handNo, stage: st?.stage, toAct: st?.toAct });
        }
        return emit(ev, a, ...rest);
      };
      let key = '';
      S.on('state', st => {
        const k = st.handNo + ':' + st.stage;
        if (k !== key) {
          key = k; R.rounds++;
          // state 처리(main.js)가 끝난 뒤에 확인
          setTimeout(() => { const on = document.querySelectorAll('#preRow .pre.on').length; if (on) R.preLeft.push(k); }, 0);
        }
      });
      // 새 판(지난 카드 정리 뒤): 이번 판에 안 받은 자리엔 카드가 없고, 보드·번 카드도 지금 장수보다 많이 보이지 않아야 함
      setInterval(() => {
        const st = W.state;
        if (!st || !['preflop', 'flop', 'turn', 'river'].includes(st.stage) || W.cardsCollected) return;
        R.checks++;
        const bad = [];
        st.seats.forEach((q, i) => { if (!(q && q.inHand)) { const n = W.viewOf(i).cards.filter(c => c.group.visible).length; if (n) bad.push(`${i}번 자리(이번 판 아님)에 카드 ${n}장`); } });
        const nb = W.board.filter(c => c.group.visible).length;
        if (nb > st.board.length) bad.push(`보드 카드 ${nb}장 (지금 ${st.board.length}장)`);
        const want = st.board.length >= 5 ? 3 : st.board.length >= 4 ? 2 : st.board.length >= 3 ? 1 : 0;
        const nr = W.burns.filter(c => c.group.visible).length;
        if (nr > want) bad.push(`번 카드 ${nr}장 (지금 ${want}장)`);
        if (bad.length && R.cardBad.length < 30) R.cardBad.push(`${st.handNo}판 ${st.stage}: ` + bad.join(', '));
      }, 250);
      // 나: 내 차례가 아닐 때 가끔 예약 버튼을 켬, 내 차례엔 예약이 없으면 가끔 바로 콜/체크
      setInterval(() => {
        const st = W.state; if (!st) return;
        const row = document.querySelector('#preRow');
        const panel = document.querySelector('#actionPanel');
        if (!panel || panel.classList.contains('hidden')) return;
        if (!row.classList.contains('hidden')) {
          if (!document.querySelector('#preRow .pre.on') && Math.random() < 0.25) {
            const bs = [...document.querySelectorAll('#preRow .pre')].filter(b => !b.classList.contains('hidden'));
            const b = bs[Math.floor(Math.random() * bs.length)]; if (b) { b.click(); R.preOn++; }
          }
        } else if (Math.random() < 0.5) {
          // 예약이 켜져 있었어도 직접 누름 → 예약은 지워져야 함. 낼 돈이 있으면 가끔 폴드 (봇이 다 폴드로 이기는 판이 생기게)
          const me = st.seats[st.you], f = document.querySelector('#foldBtn'), c = document.querySelector('#callBtn');
          if (me && st.currentBet > me.bet && Math.random() < 0.35 && f && !f.disabled) f.click();
          else if (c && !c.disabled) c.click();
        }
      }, 400);
    });
    await sleep(500);
    await p.evaluate(() => document.querySelector('#startBtn').click());
    const t0 = Date.now();
    let last = -1;
    while (Date.now() - t0 < HANDS * 60000) {
      const h = await p.evaluate(() => window.__world.state.handNo);
      if (h !== last) { last = h; process.stdout.write(`  ${h}판 `); }
      if (h > HANDS) break;
      await sleep(1000);
    }
    console.log('');
    const R = await p.evaluate(() => window.__r);
    const shows = bots.reduce((a, b) => a + b.shows, 0), aways = bots.reduce((a, b) => a + b.aways, 0);
    ok(last > HANDS, `${HANDS}판 진행 (봇이 이긴 뒤 카드를 보여 준 판 ${shows}번, 그 뒤 다음 판을 쉰 경우 ${aways}번)`);
    ok(R.cardBad.length === 0, `새 판에 지난 판 카드가 남지 않음 (검사 ${R.checks}번)` + (R.cardBad.length ? '\n       ' + R.cardBad.slice(0, 8).join('\n       ') : ''));
    ok(R.preLeft.length === 0, `라운드·판이 바뀔 때 켜진 예약 버튼 없음 (라운드 ${R.rounds}번, 예약 ${R.preOn}번 켬)` + (R.preLeft.length ? ' 남은 곳: ' + R.preLeft.slice(0, 6).join(', ') : ''));
    ok(R.badSend.length === 0 && R.sent.length > 5, `화면이 보낸 액션 ${R.sent.length}번 모두 지금 라운드·내 차례 것` + (R.badSend.length ? ' ' + JSON.stringify(R.badSend.slice(0, 3)) : ''));
    ok(!logs.length, '화면 오류 없음' + (logs.length ? ': ' + logs.slice(0, 3).join(' | ') : ''));
  } catch (e) { console.error(e); failed++; }
  finally {
    bots.forEach(s => s.disconnect());
    await browser.close();
    srv.kill();
    if (/handler error|TypeError|ReferenceError/.test(srvErr)) { console.log(srvErr.slice(0, 1500)); failed++; }
  }
  console.log(failed ? `\n${failed}개 실패` : '\n모두 통과');
  process.exit(failed ? 1 : 0);
})();
