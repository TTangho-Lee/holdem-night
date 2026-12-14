// 초대 링크 테스트: 초대 토큰(발급·검사·끄기·새로 만들기), 참가 전 확인(peek), 게임 끝내기, 화면-서버 규격 번호, 링크 읽기·서버 주소 검사
// node test/invite.js
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { io } = require('socket.io-client');
const { issueInvite, checkInvite, isInviteFormat } = require('../src/security/invite');
const { PROTOCOL, APP_VERSION } = require('../src/protocol');

const ROOT = path.join(__dirname, '..');
let failed = 0, ipSeq = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } return false; };
const goodTok = n => ('invtest_' + n + '_xxxxxxxxxxxxxxxxxxxx').slice(0, 32);

async function startServer(env = {}) {
  const port = 5000 + Math.floor(Math.random() * 2000);
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, PORT: String(port), HN_OPEN: '', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.out = ''; srv.stdout.on('data', d => (srv.out += d)); srv.stderr.on('data', d => (srv.out += d));
  srv.url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    const up = await new Promise(r => require('http').get(srv.url + '/', res => { res.resume(); r(true); }).on('error', () => r(false)));
    if (up) break; await sleep(50);
  }
  return srv;
}
function client(srv, opts = {}) {
  const headers = opts.noXff ? {} : { 'x-forwarded-for': opts.ip || `10.20.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}` };
  const s = io(srv.url, { transports: ['websocket'], extraHeaders: headers, reconnection: false, forceNew: true, auth: opts.auth === undefined ? { pv: PROTOCOL } : opts.auth });
  s.last = {}; s.errs = []; s.count = {};
  s.onAny((ev, d) => { s.last[ev] = d; s.count[ev] = (s.count[ev] || 0) + 1; if (ev === 'err') s.errs.push(d); });
  s.on('connect_error', e => { s.last.connect_error = e; });
  return s;
}
const connected = s => until(() => s.connected);

(async () => {
  console.log('초대 토큰 (서버 모듈)');
  const a = issueInvite(0);
  ok(isInviteFormat(a.token) && a.token.length === 43, '토큰은 32바이트 난수 (base64url 43자)');
  ok(!JSON.stringify({ ...a.invite, hash: a.invite.hash.toString('hex') }).includes(a.token), '서버에 남는 값에는 토큰 원문이 없음 (해시만)');
  ok(checkInvite(a.invite, a.token) === 'ok', '맞는 토큰 → ok');
  ok(checkInvite(a.invite, a.token.slice(0, -1) + (a.token.endsWith('A') ? 'B' : 'A')) === 'bad', '한 글자 다른 토큰 → bad');
  ok(checkInvite(a.invite, '') === 'missing' && checkInvite(a.invite, undefined) === 'missing', '토큰 없음 → missing');
  ok(checkInvite(a.invite, 'x'.repeat(500)) === 'bad' && checkInvite(a.invite, { a: 1 }) === 'bad', '형식이 틀린 값 → bad');
  const b = issueInvite(a.invite.gen);
  ok(b.invite.gen === 2 && checkInvite(b.invite, a.token) === 'bad', '새로 만든 초대에서 예전 토큰은 안 됨');
  ok(checkInvite({ ...b.invite, revokedAt: 1 }, b.token) === 'revoked', '끈 초대 → revoked');

  console.log('링크 읽기·서버 주소 검사 (화면 모듈 client/js/invite.js)');
  const src = fs.readFileSync(path.join(ROOT, 'client/js/invite.js'), 'utf8');
  const inv = await import('data:text/javascript,' + encodeURIComponent(src));
  const ver = await import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(path.join(ROOT, 'client/js/version.js'), 'utf8')));
  ok(ver.PROTOCOL === PROTOCOL, `화면과 서버의 규격 번호가 같음 (${ver.PROTOCOL})`);
  ok(ver.APP_VERSION === APP_VERSION, `화면의 앱 버전이 package.json 과 같음 (${ver.APP_VERSION})`);
  const T = a.token, SELF = 'https://holdem.example.com';
  const link = inv.makeInviteLink(SELF, 'ABCD', T);
  ok(link === `${SELF}/r/ABCD#v=1&token=${T}`, '웹 초대 링크: 토큰은 # 뒤에');
  let r = inv.parseInvite(link, { self: SELF });
  ok(r.ok && r.room === 'ABCD' && r.token === T && r.server === '', '내 서버 링크를 읽음');
  r = inv.parseInvite('#v=1&token=' + T, { self: SELF, room: 'abcd' });
  ok(r.ok && r.room === 'ABCD', '주소창의 # 부분만으로도 읽음 (방 코드는 경로에서)');
  const tunnel = 'https://happy-tiger-12.trycloudflare.com';
  r = inv.parseInvite(`https://invite.example.com/join#v=1&server=${encodeURIComponent(tunnel)}&room=WXYZ&token=${T}`, { self: SELF });
  ok(r.ok && r.server === tunnel && r.room === 'WXYZ', '앱용 링크(server=터널 주소)를 읽음');
  r = inv.parseInvite(inv.makeInviteLink(tunnel, 'WXYZ', T), { self: SELF });
  ok(r.ok && r.server === tunnel, '다른 서버(터널)의 웹 링크는 그 서버 주소와 함께 돌려줌 (바로 붙지 않음)');
  const evil = ['https://trycloudflare.com.attacker.example', 'https://attacker-trycloudflare.com', 'http://happy-tiger.trycloudflare.com', 'https://127.0.0.1', 'https://localhost',
    'https://user:pass@happy-tiger.trycloudflare.com', 'https://happy-tiger.trycloudflare.com:8443', 'https://a.b.trycloudflare.com', 'https://happy-tiger.trycloudflare.com/x', 'https://happy-tiger.trycloudflare.com/?q=1', 'javascript:alert(1)', 'https://192.168.0.5', 'https://[::1]'];
  const passed = evil.filter(u => inv.allowedServer(u, { self: SELF }) || inv.parseInvite(`#v=1&server=${encodeURIComponent(u)}&room=ABCD&token=${T}`, { self: SELF }).ok);
  ok(!passed.length, `계획서 6.1의 위험한 서버 주소 ${evil.length}개 모두 막음` + (passed.length ? ': ' + passed.join(', ') : ''));
  ok(inv.parseInvite(`#v=2&token=${T}`, { self: SELF, room: 'ABCD' }).error === 'version', '지원하지 않는 링크 규격 → version');
  ok(inv.parseInvite(`#v=1&token=short`, { self: SELF, room: 'ABCD' }).error === 'bad', '잘린 토큰 → bad');
  ok(inv.parseInvite(`#v=1&token=${T}&x=${'a'.repeat(700)}`, { self: SELF, room: 'ABCD' }).error === 'bad', '너무 긴 링크 → bad');
  ok(inv.parseInvite(`#v=1&token=${T}`, { self: SELF }).error === 'bad', '방 코드가 없으면 → bad');

  const srv = await startServer();
  const all = [];
  const C = (o) => { const s = client(srv, o); all.push(s); return s; };
  try {
    console.log('규격 번호 확인');
    const old = C({ auth: { pv: 1 } });
    await until(() => old.last.connect_error || old.connected);
    ok(!old.connected && old.last.connect_error?.data?.code === 'version' && old.last.connect_error.data.server === PROTOCOL, '다른 규격 번호를 보낸 화면은 거절 + 서버 번호를 알려 줌');
    const nov = C({ auth: null }); await connected(nov); await until(() => nov.last.hello);
    ok(nov.connected && nov.last.hello?.pv === PROTOCOL && nov.last.hello.app === APP_VERSION, '번호를 안 보내는 연결(봇)은 받고, hello 로 서버 번호를 알려 줌');
    ok(Array.isArray(nov.last.hello.lan) && nov.last.hello.lan.length === 0, '프록시를 거친 연결에는 같은 와이파이 주소를 알려 주지 않음');
    const local = C({ noXff: true }); await connected(local); await until(() => local.last.hello);
    ok(Array.isArray(local.last.hello?.lan) && local.last.hello.lan.every(u => /^http:\/\/\d+\.\d+\.\d+\.\d+:\d+$/.test(u)), `같은 PC(localhost)에서 연 화면에는 사설망 주소 목록을 줌 (${local.last.hello?.lan.length}개)`);

    console.log('방 만들기와 초대 토큰');
    const host = C(); await connected(host);
    host.emit('create', { token: goodTok('host'), sb: 5, bb: 10, chips: 1000 });
    await until(() => host.last.invite && host.last.state);
    const code = host.last.joined.code, T1 = host.last.invite.token;
    ok(isInviteFormat(T1) && host.count.invite === 1, '방장에게 초대 토큰을 한 번 보냄');
    ok(host.last.state.invite?.on === true && host.last.state.invite.id === host.last.invite.id && !JSON.stringify(host.last.state).includes(T1), '방장 상태에는 초대 켜짐·id만 (토큰 원문 없음)');
    host.emit('sit', { seat: 0, name: '승호', chips: 1000 });
    await until(() => host.last.state?.seats[0]);

    console.log('초대 없이·틀린 초대로');
    const n1 = C(); await connected(n1);
    n1.emit('watch', { code, token: goodTok('n1') }); await until(() => n1.last.inviteBad);
    ok(n1.last.inviteBad?.reason === 'missing' && !n1.last.needKnock && !n1.last.joined, '방 주소만으로는 새 사람이 입장 요청 못 함');
    n1.emit('watch', { code, token: goodTok('n1'), inv: T1.slice(0, -2) + 'zz' }); await until(() => n1.count.inviteBad === 2);
    ok(n1.last.inviteBad?.reason === 'bad' && !n1.last.needKnock, '틀린 초대 토큰 → 거절');
    n1.emit('peek', { code, token: goodTok('n1'), inv: 'nope' }); await until(() => n1.last.peeked);
    ok(n1.last.peeked?.ok === false && !n1.last.peeked.room, '틀린 초대로는 방 정보도 안 보여 줌');
    n1.emit('knock', { code, name: '몰래' }); await sleep(150);
    ok(!(host.last.joinReqs || []).length, '초대 없이 보낸 입장 요청은 방장에게 안 감');

    console.log('참가 전 확인과 입장');
    const g = [C(), C(), C()]; for (const s of g) await connected(s);
    g[0].emit('peek', { code: code.toLowerCase(), token: goodTok('g0'), inv: T1 }); await until(() => g[0].last.peeked);
    const P = g[0].last.peeked;
    ok(P?.ok && !P.member && P.room.hostName === '승호' && P.room.seated === 1 && P.room.bb === 10 && P.room.approval === true, '맞는 초대: 방장 이름·인원·블라인드·승인 필요를 보여 줌');
    ok(!g[0].last.joined && !g[0].last.state && !(host.last.joinReqs || []).length, '확인만 해서는 방에 들어가지도, 방장에게 요청이 가지도 않음');
    g.forEach((s, i) => s.emit('watch', { code, token: goodTok('g' + i), inv: T1 }));
    await until(() => g.every(s => s.last.needKnock));
    ok(g.every(s => s.last.needKnock), '같은 초대 링크를 3명이 써도 모두 입장 요청 가능');
    g.forEach((s, i) => s.emit('knock', { code, name: '친구' + i }));
    await until(() => host.last.joinReqs?.length === 3);
    ok(host.last.joinReqs?.length === 3, '방장에게 3명의 요청이 감 (방장 승인은 그대로)');
    host.emit('admit', { sid: host.last.joinReqs.find(q => q.name === '친구0').sid, ok: true });
    await until(() => g[0].last.joined);
    ok(!!g[0].last.joined && !g[1].last.joined, '방장이 허락한 사람만 입장');
    g[0].emit('peek', { code, token: goodTok('g0') }); await until(() => g[0].count.peeked === 2);
    ok(g[0].last.peeked?.member === true, '이미 들어온 사람은 확인 화면 없이 바로 (member)');

    console.log('방장 아닌 사람의 초대 관리');
    g[0].emit('revokeInvite'); g[0].emit('rotateInvite'); g[0].emit('closeSession');
    await sleep(250);
    ok(!g[0].last.invite && host.last.state.invite.on && host.last.state.invite.id === host.last.invite.id && !g[0].last.closed, '방장이 아니면 끄기·새로 만들기·게임 끝내기 무시');

    console.log('초대 링크 끄기');
    host.emit('revokeInvite');
    await until(() => g[1].last.inviteBad && g[2].last.inviteBad && host.last.state?.invite?.on === false);
    ok(g[1].last.inviteBad?.reason === 'revoked' && g[2].last.inviteBad?.reason === 'revoked', '허락을 기다리던 사람에게 링크가 꺼졌다고 알림');
    ok(host.last.state.invite.on === false && (host.last.joinReqs || []).length === 0, '방장 화면: 초대 꺼짐, 대기 목록 비움');
    const late = C(); await connected(late);
    late.emit('watch', { code, token: goodTok('late'), inv: T1 }); await until(() => late.last.inviteBad);
    ok(late.last.inviteBad?.reason === 'revoked', '끈 뒤에 같은 링크로 온 새 사람은 거절');
    const g0b = C(); await connected(g0b);
    g0b.emit('watch', { code, token: goodTok('g0') }); await until(() => g0b.last.joined);
    ok(!!g0b.last.joined, '이미 들어온 사람은 초대를 꺼도 다시 접속 가능');
    const hostb = C(); await connected(hostb);
    hostb.emit('watch', { code, token: goodTok('host') }); await until(() => hostb.last.state);
    ok(hostb.last.state?.isHost && hostb.last.state.you === 0, '방장도 초대 토큰 없이 방 주소로 복귀');
    hostb.close();

    console.log('새 링크 만들기');
    host.emit('rotateInvite'); await until(() => host.count.invite === 2 && host.last.state?.invite?.on);
    const T2 = host.last.invite.token;
    ok(T2 !== T1 && host.last.state.invite.id === host.last.invite.id, '새 토큰 발급, 방장 상태의 id 도 바뀜');
    const n2 = C(); await connected(n2);
    n2.emit('watch', { code, token: goodTok('n2'), inv: T1 }); await until(() => n2.last.inviteBad);
    ok(n2.last.inviteBad?.reason === 'bad', '예전 링크는 더 이상 안 됨');
    n2.emit('watch', { code, token: goodTok('n2'), inv: T2 }); await until(() => n2.last.needKnock);
    ok(!!n2.last.needKnock, '새 링크로는 입장 요청 가능');
    n2.emit('knock', { code, name: '거절될사람' }); await until(() => host.last.joinReqs?.length === 1);
    host.emit('admit', { sid: host.last.joinReqs[0].sid, ok: false }); await until(() => n2.last.denied);
    n2.emit('watch', { code, token: goodTok('n2') }); await until(() => n2.last.denied && n2.count.denied === 2);
    ok(n2.count.denied === 2 && n2.count.inviteBad === 1, '한 번 맞는 초대로 온 사람은 토큰 없이 다시 요청해도 초대 확인 통과 (거절 대기는 그대로)');

    console.log('틀린 토큰 빈도 제한');
    const sameIp = { ip: '10.99.0.1' };
    const brute = C(sameIp); await connected(brute);
    let bad = 0;
    for (let i = 0; i < 25; i++) { brute.emit('peek', { code, token: goodTok('br'), inv: 'A'.repeat(42) + String.fromCharCode(65 + (i % 26)) }); await sleep(5); }
    await until(() => (brute.count.peeked || 0) + brute.errs.length >= 25);
    bad = brute.count.peeked || 0;
    ok(bad === 20 && brute.errs.length === 5, `같은 IP의 틀린 초대 토큰은 1분에 20번까지 (${bad}번 응답)`);

    console.log('게임 끝내기');
    host.emit('closeSession');
    await until(() => host.last.closed && g[0].last.closed && g0b.last.closed);
    ok(host.last.closed?.code === code && g[0].last.closed && g0b.last.closed, '방장이 게임을 끝내면 모두에게 알림');
    await until(() => !host.connected && !g[0].connected);
    ok(!host.connected && !g[0].connected, '그 방 연결은 끊김 (화면이 로비로 돌아가 새로 접속)');
    const after = C(); await connected(after);
    after.emit('watch', { code, token: goodTok('host'), inv: T2 }); await until(() => after.count.noroom || after.last.joined);
    ok(after.count.noroom === 1 && !after.last.joined, '끝낸 방은 사라짐 (방장 토큰·초대 토큰 모두 무효)');
    ok(!srv.out.includes(T1) && !srv.out.includes(T2), '서버 기록에 초대 토큰 원문이 없음');
    ok(!/handler error/.test(srv.out), '서버 오류 없음');
  } catch (e) { console.error(e); failed++; } finally { all.forEach(s => s.close()); srv.kill(); }

  console.log('HN_REQUIRE_INVITE=0 (예전처럼 방 코드만으로 입장 요청)');
  const srv2 = await startServer({ HN_REQUIRE_INVITE: '0' });
  const all2 = [];
  try {
    const host = client(srv2), guest = client(srv2); all2.push(host, guest);
    await connected(host); await connected(guest);
    host.emit('create', { token: goodTok('h2') }); await until(() => host.last.state);
    ok(host.last.state.invite?.required === false, '방장 화면에 초대가 필요 없다고 알려 줌');
    guest.emit('watch', { code: host.last.joined.code, token: goodTok('g2') }); await until(() => guest.last.needKnock || guest.last.inviteBad);
    ok(!!guest.last.needKnock, '초대 없이 입장 요청 가능 (방장 허락은 그대로)');
  } catch (e) { console.error(e); failed++; } finally { all2.forEach(s => s.close()); srv2.kill(); }

  console.log('PC 앱의 집 서버로 들어가기 (resolveHome)');
  {
    const G = 'c'.repeat(32);
    const gist = url => ({ files: { 'holdem-night.md': { content: `지금 주소\n<!-- hn-server: ${url} -->\n` } } });
    let asked = '';
    const fetchOk = url => async u => { asked = u; return gist(url); };
    let h = await inv.resolveHome(`https://gist.github.com/me/${G}`, fetchOk('https://home-pc.trycloudflare.com'));
    ok(h.url === 'https://home-pc.trycloudflare.com' && asked === `https://api.github.com/gists/${G}`, '알림판 링크 → GitHub 에서 지금 주소를 읽어 들어감');
    h = await inv.resolveHome(`https://gist.github.com/${G}`, fetchOk('https://evil.example.com'));
    ok(h.error === 'noServer', '알림판에 터널·같은 와이파이가 아닌 주소가 적혀 있으면 안 들어감');
    h = await inv.resolveHome(`https://gist.github.com/${G}`, async () => { throw new Error('net'); });
    ok(h.error === 'board', '알림판을 못 읽으면 board 오류');
    ok((await inv.resolveHome('https://home-pc.trycloudflare.com/', null)).url === 'https://home-pc.trycloudflare.com', '서버 주소(끝 / 포함) 그대로');
    ok((await inv.resolveHome('https://holdem.example.com', null)).url === 'https://holdem.example.com', '고정 도메인(https) 서버 주소');
    ok((await inv.resolveHome('http://192.168.0.10:3000', null)).url === 'http://192.168.0.10:3000', '같은 와이파이 주소');
    ok((await inv.resolveHome('http://holdem.example.com', null)).error === 'bad', 'https 가 아닌 인터넷 주소는 안 받음');
    ok((await inv.resolveHome('https://holdem.example.com/r/ABCD#v=1', null)).error === 'bad', '서버 주소가 아닌 링크(경로·#)는 안 받음');
    ok((await inv.resolveHome('https://a:b@holdem.example.com', null)).error === 'bad', '아이디·암호가 든 주소는 안 받음');
    ok((await inv.resolveHome('https://holdem.example.com:8443', null)).error === 'bad', '포트가 붙은 https 주소는 안 받음');
    ok((await inv.resolveHome('그냥 글', null)).error === 'bad', '주소가 없으면 bad');
  }

  console.log(failed ? `\n실패 ${failed}개` : '\n초대 테스트 모두 통과');
  process.exit(failed ? 1 : 0);
})();
