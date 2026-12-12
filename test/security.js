// 서버 보안 테스트: 서버를 임시 포트로 띄우고 소켓 클라이언트로 공격·오입력을 흉내 냄
// node test/security.js
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const { io } = require('socket.io-client');

const PORT = 3900 + Math.floor(Math.random() * 500);
const URL = `http://127.0.0.1:${PORT}`;
let failed = 0, ipSeq = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 클라이언트마다 다른 IP처럼 보이게 (루프백 연결은 X-Forwarded-For를 믿음) → 테스트끼리 빈도 제한이 섞이지 않게
function client(opts = {}) {
  const headers = { 'x-forwarded-for': opts.ip || `10.9.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}` };
  if (opts.origin) headers.origin = opts.origin;
  const s = io(URL, { transports: ['websocket'], extraHeaders: headers, reconnection: false, forceNew: true });
  s.last = {}; s.errs = []; s.tokens = [];
  s.onAny((ev, d) => { s.last[ev] = d; if (ev === 'err') s.errs.push(d); if (ev === 'token') s.tokens.push(d); });
  return s;
}
const until = async (fn, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } return false; };
const connected = s => until(() => s.connected);
function get(p, headers = {}) {
  return new Promise((res, rej) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: p, headers }, r => { let b = ''; r.on('data', c => (b += c)); r.on('end', () => res({ status: r.statusCode, headers: r.headers, body: b })); });
    req.on('error', rej); req.end();
  });
}
const goodTok = n => ('testtoken_' + n + '_xxxxxxxxxxxxxxxx').slice(0, 32);

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(PORT), HN_OPEN: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let srvErr = '';
  srv.stderr.on('data', d => (srvErr += d));
  await until(() => false, 0);
  for (let i = 0; i < 100; i++) { try { await get('/'); break; } catch (e) { await sleep(50); } }
  const all = [];
  const C = o => { const s = client(o); all.push(s); return s; };
  try {
    console.log('HTTP');
    const r1 = await get('/r/ABCD?x="><script>alert(1)</script>', { host: 'evil.example"><script>alert(2)</script>' });
    ok(!/<script>alert/.test(r1.body), '주소·Host 헤더 속 HTML이 페이지에 들어가지 않음');
    ok(r1.body.includes('/r/ABCD"'), '방 미리보기 주소는 방 코드로만 만듦');
    ok(r1.headers['x-frame-options'] === 'DENY' && /frame-ancestors 'none'/.test(r1.headers['content-security-policy'] || ''), 'iframe 씌우기 차단 헤더');
    ok(r1.headers['x-content-type-options'] === 'nosniff' && !r1.headers['x-powered-by'], 'nosniff, x-powered-by 숨김');

    console.log('접속 출처');
    const evil = C({ origin: 'https://evil.example' });
    const evilRes = await Promise.race([new Promise(r => evil.on('connect', () => r('connect'))), new Promise(r => evil.on('connect_error', () => r('error'))), sleep(3000).then(() => 'timeout')]);
    ok(evilRes === 'error', '다른 사이트에서 연 소켓은 거부');
    const same = C({ origin: URL });
    ok(await connected(same), '같은 사이트에서 연 소켓은 허용');
    const bot = C();
    ok(await connected(bot), 'Origin 없는 연결(봇·테스트 도구)은 허용');

    console.log('토큰과 방장 권한');
    const host = C(); await connected(host);
    host.emit('create', { token: '', sb: 5, bb: 10, chips: 1000 });
    await until(() => host.last.joined);
    const code = host.last.joined.code;
    ok(host.tokens.length === 1 && /^[A-Za-z0-9_-]{32}$/.test(host.tokens[0]), '빈 토큰으로 방을 만들면 서버가 안전한 토큰을 발급');
    const intruder = C(); await connected(intruder);
    await until(() => host.last.invite);
    const inv = host.last.invite.token;
    intruder.emit('watch', { code, token: '' });
    await until(() => intruder.last.inviteBad || intruder.last.needKnock || intruder.last.joined);
    ok(intruder.last.inviteBad?.reason === 'missing' && !intruder.last.joined, '빈 토큰을 보낸 다른 사람은 방장이 되지 못함 (초대 링크 없이는 입장 요청도 못 함)');
    intruder.emit('watch', { code, token: '', inv });
    await until(() => intruder.last.needKnock || intruder.last.joined);
    ok(!!intruder.last.needKnock && !intruder.last.joined, '빈 토큰 + 초대 링크면 방장이 아니라 입장 요청으로 감');
    const proto = C(); await connected(proto);
    proto.emit('create', { token: '__proto__' });
    await until(() => proto.last.joined);
    ok(proto.tokens.length === 1, "'__proto__' 같은 토큰은 받지 않고 새로 발급");

    // 참가자 B 입장 → 방장 허락
    const B = C(); await connected(B);
    B.emit('watch', { code, token: goodTok('B'), inv });
    await until(() => B.last.needKnock);
    B.emit('knock', { code, name: '비\n<b>x</b>‮' });
    await until(() => host.last.joinReqs && host.last.joinReqs.length);
    ok(host.last.joinReqs[0].name === '비<b>x</b>', '입장 요청 이름에서 줄바꿈·제어 문자 제거 (화면은 이스케이프해서 표시)');
    // 방장이 아닌 사람의 방장 이벤트 무시
    B.emit('admit', { sid: B.id, ok: true });
    await sleep(200);
    ok(!B.last.joined, '방장이 아닌 사람은 입장 허락 못 함');
    host.emit('admit', { sid: host.last.joinReqs[0].sid, ok: true });
    await until(() => B.last.joined);
    ok(!!B.last.joined, '방장 허락 뒤 입장');

    host.emit('sit', { seat: 0, name: '방장', color: '#3a6ea5', chips: 1000 });
    B.emit('sit', { seat: 1, name: '비', color: 'red;}<x>', chips: 1000, avatar: '../../x' });
    await until(() => host.last.state?.seats[1] && host.last.state?.seats[0]);
    ok(host.last.state.seats[1].color === '' && host.last.state.seats[1].avatar === '', '이상한 색·아바타 값은 버림');
    B.emit('start'); B.emit('pause', { on: true }); B.emit('settle');
    await sleep(300);
    ok(host.last.state.stage === 'waiting' && !host.last.state.paused && !B.last.settlement, '방장이 아닌 사람의 시작·일시정지·정산 무시');

    console.log('숨긴 카드');
    // 관전자 S
    const S = C(); await connected(S);
    S.emit('watch', { code, token: goodTok('S'), inv });
    await until(() => S.last.needKnock); S.emit('knock', { code, name: '관전' });
    await until(() => host.last.joinReqs?.length); host.emit('admit', { sid: host.last.joinReqs[0].sid, ok: true });
    await until(() => S.last.joined);
    host.emit('start');
    await until(() => host.last.state?.stage === 'preflop' && B.last.state?.stage === 'preflop' && S.last.state?.stage === 'preflop');
    ok(host.last.state.seats[0].hole?.length === 2, '내 카드는 보임');
    ok(B.last.state.seats[0].hole == null && host.last.state.seats[1].hole == null, '상대 카드는 안 보임');
    ok(S.last.state.seats.every(p => !p || p.hole == null), '관전자에게 아무 카드도 안 보임');

    console.log('같은 토큰의 다른 탭');
    // C1, C2: 같은 토큰. C1이 앉았다 일어난 뒤 D가 그 자리에 앉음 → C2가 예전 자리 번호로 D를 조작하거나 D의 카드를 보면 안 됨
    const tokC = goodTok('C');
    const C1 = C(), C2 = C(); await connected(C1); await connected(C2);
    C1.emit('watch', { code, token: tokC, inv }); await until(() => C1.last.needKnock); C1.emit('knock', { code, name: '씨' });
    await until(() => host.last.joinReqs?.length); host.emit('admit', { sid: host.last.joinReqs[0].sid, ok: true });
    await until(() => C1.last.joined);
    C1.emit('sit', { seat: 5, name: '씨', chips: 1000 }); await until(() => host.last.state?.seats[5]);
    C2.emit('watch', { code, token: tokC }); await until(() => C2.last.joined); // 앉은 뒤에 연 두 번째 탭
    C2.emit('history'); await sleep(100);
    C1.emit('stand'); await until(() => !host.last.state?.seats[5]);
    const D = C(); await connected(D);
    D.emit('watch', { code, token: goodTok('D'), inv }); await until(() => D.last.needKnock); D.emit('knock', { code, name: '디' });
    await until(() => host.last.joinReqs?.length); host.emit('admit', { sid: host.last.joinReqs[0].sid, ok: true });
    await until(() => D.last.joined);
    D.emit('sit', { seat: 5, name: '디', chips: 1000 }); await until(() => host.last.state?.seats[5]?.name === '디');
    C2.emit('stand'); C2.emit('sitOut'); await sleep(300);
    ok(host.last.state.seats[5]?.name === '디' && !host.last.state.seats[5].sitOut, '예전 탭이 새로 앉은 사람을 일으키거나 자리비움으로 못 바꿈');
    ok(C2.last.state.you === -1, '예전 탭은 관전자로 보임');

    // 핸드를 끝까지 (폴드) → 기록·통계가 서버를 오염시키지 않고 동작
    await sleep((host.last.state.readyIn || 0) + 300); // 딜링 연출이 끝난 뒤에만 액션 가능
    const toAct = host.last.state.toAct;
    (toAct === 0 ? host : B).emit('action', { type: 'fold' });
    await until(() => host.last.handEnd, 5000);
    host.emit('history'); await until(() => host.last.history);
    ok(host.last.history && host.last.history.hands.length === 1 && ({}).hands === undefined, '핸드 기록·통계 정상, 전역 객체 오염 없음');
    // 다음 핸드: 디가 카드를 받았을 때 예전 탭(C2)에는 디의 카드가 안 보여야 함
    await until(() => host.last.state?.handNo === 2 && host.last.state?.seats[5]?.hasCards && C2.last.state?.handNo === 2, 15000);
    ok(host.last.state.handNo === 2 && C2.last.state.seats[5]?.hasCards && C2.last.state.seats[5].hole == null, '예전 탭에 새로 앉은 사람의 카드가 안 보임');

    console.log('이상한 입력');
    for (const bad of [null, 5, 'x', [1, 2], { type: { a: 1 } }, { type: 'raise', amount: 'abc' }, { type: 'raise', amount: -5 }, { seat: '0' }])
      for (const ev of ['action', 'sit', 'look', 'gesture', 'show', 'rebuy', 'chat', 'knock', 'watch', 'create', 'admit']) B.emit(ev, bad);
    await sleep(300);
    ok(!/handler error/.test(srvErr) && srv.exitCode == null, '이상한 입력에도 서버가 멀쩡함');

    console.log('빈도 제한');
    const sameIp = { ip: '10.77.0.1' };
    let created = 0, refused = 0;
    for (let i = 0; i < 12; i++) {
      const s = C(sameIp); await connected(s);
      s.emit('create', { token: goodTok('R' + i) });
      await until(() => s.last.joined || s.errs.length, 1500);
      if (s.last.joined) created++; else refused++;
      s.close();
    }
    ok(created === 10 && refused === 2, `같은 IP의 방 만들기는 10분에 10개까지 (만듦 ${created}, 거부 ${refused})`);
    const spam = C(); await connected(spam);
    spam.emit('watch', { code, token: goodTok('B') }); // 이미 허락받은 B의 토큰 (같은 사람의 두 번째 탭)
    await until(() => spam.last.joined);
    let got = 0; B.on('gesture', () => got++);
    for (let i = 0; i < 300; i++) spam.emit('gesture', { type: 'tap', on: true });
    await sleep(500);
    ok(got > 0 && got <= 30, `제스처 연타는 걸러서 전달 (300번 중 ${got}번)`);
    const miss = C({ ip: '10.78.0.1' }); await connected(miss);
    let noroom = 0; miss.on('noroom', () => noroom++);
    for (let i = 0; i < 40; i++) { miss.emit('watch', { code: 'ZZZ' + (i % 10), token: goodTok('M') }); await sleep(5); }
    await sleep(300);
    ok(noroom === 30 && miss.errs.length === 10, `없는 방 코드 조회는 1분에 30번까지 (${noroom}번 응답)`);
  } catch (e) {
    console.error(e); failed++;
  } finally {
    all.forEach(s => s.close());
    srv.kill();
  }
  if (srvErr.trim()) console.log('server stderr:\n' + srvErr.trim().split('\n').slice(0, 10).join('\n'));
  console.log(failed ? `실패 ${failed}개` : '보안 테스트 모두 통과');
  process.exit(failed ? 1 : 0);
})();
