// 고정 링크 페이지(GitHub Pages, pages/ 폴더) 시험 — 주소 규칙과 묶은 결과물
// node test/pages.js
// - 고정 링크는 번호 없는 https://ttangho-lee.github.io/holdem-night/ 하나, 방 링크는 그 뒤 ?r=방번호
// - 페이지는 board.json 에 미리 넣어 둔 알림판 번호로 지금 서버를 찾음. PC 앱·집 실행기(src/board.cjs)는 그 번호가 자기 알림판일 때만 고정 링크를 알려 줌
// - 묶은 페이지(dist/pages)에 필요한 파일이 다 있고, 연결할 수 있는 곳이 이 사이트와 GitHub API 뿐
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
let fails = 0;
const ok = (c, msg) => { console.log((c ? '  ok  ' : '  FAIL') + ' ' + msg); if (!c) fails++; };
const ID = '0123456789abcdef0123456789abcdef';
const TUN = 'https://happy-tiger.trycloudflare.com';

const sleep0 = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hn-pages-'));
  fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
  fs.copyFileSync(path.join(ROOT, 'client/js/invite.js'), path.join(tmp, 'invite.js'));
  const inv = await import(path.join(tmp, 'invite.js'));
  const brd = require('../src/board.cjs');

  console.log('고정 링크 알아보기');
  const H = 'https://ttangho-lee.github.io/holdem-night/';
  const F = `${H}#${ID}`; // 예전 모양 (# 뒤 알림판 번호)
  const TOK = 'A'.repeat(43);
  ok(inv.PAGES_HOME === H && brd.PAGES_HOME === H, '화면과 PC 앱·집 실행기의 고정 링크가 같음');
  ok(fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8').includes(`const PAGES_HOME = '${H}'`), '서버가 알려 주는 고정 링크도 같음');
  ok(inv.fixedLink === undefined, '알림판 번호가 붙은 고정 링크는 더 만들지 않음');
  ok(JSON.stringify(inv.pagesLink(H)) === JSON.stringify({ base: H, room: null }), '번호 없는 링크 하나가 고정 링크');
  ok(JSON.stringify(inv.pagesLink('https://ttangho-lee.github.io/holdem-night')) === JSON.stringify({ base: H, room: null }) && inv.pagesLink(`${H}index.html`).base === H, '끝 / 없음, index.html 도 받음');
  ok(JSON.stringify(inv.pagesLink(`${H}?r=ab12#v=1&token=${TOK}`)) === JSON.stringify({ base: H, room: 'AB12' }), '방 링크는 고정 링크 + ?r=방번호');
  ok(inv.fixedRoomLink(H, 'AB12', TOK) === `${H}?r=AB12#v=1&token=${TOK}` && inv.fixedRoomLink(H, 'AB12') === `${H}?r=AB12`, '방 링크 만들기 (초대 토큰은 # 뒤에)');
  ok(!inv.pagesLink(`http://ttangho-lee.github.io/holdem-night/`) && !inv.pagesLink('https://ttangho-lee.github.io.evil.example/holdem-night/') && !inv.pagesLink(`${H}?r=ABCDE`) && !inv.pagesLink(`${H}?x=1`) && !inv.pagesLink(`${H}a/b`) && !inv.pagesLink('https://ttangho-lee.github.io:8443/holdem-night/'), '고정 링크가 아닌 것은 거절');
  ok(!inv.pagesLink(F) && inv.boardId(F) === ID, '예전 모양(# 뒤 알림판 번호)은 그대로 알림판으로 받음');
  ok(inv.boardId(`${H}#b=${ID}`) === ID && inv.boardId(`${H}index.html#${ID}`) === ID, '#b=번호, index.html 도 받음 (예전 모양)');
  ok(inv.boardFromPages({ board: ID.toUpperCase() }) === ID && inv.boardFromPages({ board: '../x' }) === null && inv.boardFromPages(null) === null, 'board.json 에서 알림판 번호를 꺼냄');

  console.log('PC 앱의 "집 서버로 들어가기"에 고정 링크');
  const md = u => ({ files: { 'holdem-night.md': { content: brd.boardText(u, new Date(), H) } } });
  let asked = [];
  const fj = (pagesJson, gistJson) => async u => { asked.push(u); if (u.endsWith('board.json')) { if (pagesJson === 'fail') throw new Error('404'); return pagesJson; } return gistJson; };
  let r = await inv.resolveHome(H, fj({ board: ID }, md(TUN)));
  ok(asked[0] === `${H}board.json` && asked[1] === `https://api.github.com/gists/${ID}` && r.url === TUN, '번호 없는 링크를 넣으면 페이지의 알림판 번호 → 알림판에서 지금 주소');
  asked = [];
  r = await inv.resolveHome(`고정 링크: ${H}.`, fj({ board: ID }, md(TUN)));
  ok(r.url === TUN, '글 속에 섞여 있거나 끝에 마침표가 붙어도 됨');
  r = await inv.resolveHome(`${H}?r=AB12#v=1&token=${TOK}`, fj({ board: ID }, md(TUN)));
  ok(r.url === TUN, '방 링크를 넣어도 그 서버로 들어감');
  r = await inv.resolveHome(H, fj('fail', md(TUN)));
  ok(r.error === 'pages', '페이지에 알림판 번호가 없으면 "아직 연결되지 않았어요"');
  r = await inv.resolveHome(H, fj({ board: ID }, md('https://evil.example.com')));
  ok(r.error === 'noServer', '알림판에 다른 사이트가 적혀 있으면 안 감');
  r = await inv.resolveHome(F, fj(null, md(TUN)));
  ok(r.url === TUN, '예전 모양 링크도 그대로 들어감');

  console.log('알림판 글과 고정 링크 확인 (PC 앱·집 실행기)');
  const t = brd.boardText(TUN, new Date(), H);
  ok(t.includes(`늘 같은 고정 링크: [${H}](${H})`) && inv.serverFromBoard(md(TUN)) === TUN, '알림판 글에 고정 링크도 적고, 앱은 그대로 지금 주소를 읽음');
  ok(!brd.boardText(TUN).includes('고정 링크:'), '고정 링크가 연결되지 않았으면 고정 링크 줄 없음');
  const mk = (seen, extra = {}) => {
    const calls = [], pagesCalls = [];
    const b = new brd.Board({ token: 'tok', pagesRetryMs: 30, ...extra,
      fetchPages: async () => { pagesCalls.push(1); return typeof seen === 'function' ? seen(pagesCalls.length) : seen; },
      request: () => (m, p, body) => { calls.push({ m, body }); return Promise.resolve({ status: m === 'POST' ? 201 : 200, json: { id: ID, html_url: `https://gist.github.com/me/${ID}` } }); } });
    return { b, calls, pagesCalls };
  };
  let on = [];
  let k = mk(ID, { onPages: v => on.push(v) });
  ok(k.b.fixed === '', '알림판에 적기 전에는 고정 링크 없음');
  await k.b.post('https://one.trycloudflare.com');
  await sleep0(20);
  ok(k.b.pages && k.b.fixed === H && on.join() === 'true', '고정 링크 페이지가 이 알림판 번호를 가리키면 고정 링크가 생김');
  ok(k.calls.length === 2 && k.calls[1].m === 'PATCH' && k.calls[1].body.files['holdem-night.md'].content.includes(H), '연결되면 알림판 글에도 고정 링크를 다시 적음');
  k.b.stop();
  k = mk('ffffffffffffffffffffffffffffffff');
  await k.b.post('https://one.trycloudflare.com');
  await sleep0(100);
  ok(!k.b.pages && k.b.fixed === '' && k.pagesCalls.length >= 2, '다른 알림판을 가리키면 고정 링크를 안 주고, 조금 뒤 다시 확인함');
  ok(!k.calls[0].body.files['holdem-night.md'].content.includes('고정 링크'), '연결 안 된 고정 링크는 알림판 글에도 안 적음');
  k.b.stop();
  k = mk(n => (n < 3 ? '' : ID));
  await k.b.post('https://one.trycloudflare.com');
  await sleep0(150);
  ok(k.b.pages && k.b.fixed === H, '나중에 저장소 변수를 넣고 페이지를 다시 올리면 알아서 연결됨');
  k.b.stop();
  k = mk(n => (n === 1 ? ID : null));
  await k.b.post('https://one.trycloudflare.com');
  await sleep0(20);
  ok(k.b.pages, '연결된 뒤 잠깐 못 읽어도 그대로 둠');
  k.b.setToken('');
  ok(!k.b.pages && k.b.fixed === '', '알림판을 끊으면 고정 링크도 없음');
  k.b.stop();

  console.log('묶은 페이지');
  ok(fs.readFileSync(path.join(ROOT, 'pages/invite.js'), 'utf8') === fs.readFileSync(path.join(ROOT, 'client/js/invite.js'), 'utf8'), 'pages/invite.js 가 게임 화면의 invite.js 와 같음 (다르면 node scripts/build-pages.cjs)');
  ok(fs.readFileSync(path.join(ROOT, 'pages/icon-192.png')).equals(fs.readFileSync(path.join(ROOT, 'client/icons/icon-192.png'))), 'pages/icon-192.png 가 게임 아이콘과 같음');
  const out = path.join(tmp, 'site');
  const build = (env, o = out) => { try { execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-pages.cjs'), '--out', o], { stdio: 'ignore', env: { ...process.env, HN_BOARD_ID: '', ...env } }); return true; } catch (e) { return false; } };
  ok(build({ HN_BOARD_ID: `https://gist.github.com/me/${ID.toUpperCase()}` }) && JSON.parse(fs.readFileSync(path.join(out, 'board.json'), 'utf8')).board === ID, '저장소 변수 HN_BOARD_ID(번호나 알림판 링크) → board.json');
  ok(!build({ HN_BOARD_ID: 'nope' }, path.join(tmp, 'bad')), '알림판 번호가 이상하면 페이지를 안 올림');
  build({}, path.join(tmp, 'none'));
  ok(!fs.existsSync(path.join(tmp, 'none', 'board.json')) || fs.existsSync(path.join(ROOT, 'pages/board.json')), '번호가 없으면 board.json 도 없음');
  for (const f of ['index.html', 'go.js', 'style.css', 'invite.js', 'icon-192.png', 'og.png', '.nojekyll', 'board.json']) ok(fs.existsSync(path.join(out, f)), `${f} 있음`);
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  const csp = (html.match(/Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
  ok(/default-src 'none'/.test(csp) && /connect-src 'self' https:\/\/api\.github\.com;/.test(csp) && /script-src 'self';/.test(csp), '연결할 수 있는 곳은 이 사이트(board.json)와 GitHub API 뿐, 스크립트는 이 사이트 것만');
  ok(/img-src 'self' https:\/\/\*\.trycloudflare\.com;/.test(csp), '서버가 살아 있는지 보는 그림은 터널 주소에서만');
  const go = fs.readFileSync(path.join(out, 'go.js'), 'utf8');
  const names = (go.match(/import \{([^}]+)\} from '\.\/invite\.js'/) || [])[1] || '';
  const missing = names.split(',').map(s => s.trim()).filter(n => n && !(n in inv));
  ok(names && !missing.length, `페이지가 쓰는 규칙이 invite.js 에 다 있음${missing.length ? ' (없음: ' + missing.join(', ') + ')' : ''}`);
  ok(/location\.replace\(target\(srv, room\)\)/.test(go) && /serverFromBoard\(/.test(go) && /const target = \(srv, room\) => !room \? srv \+ '\/' : room\.token \? makeInviteLink\(srv, room\.room, room\.token\) : `\$\{srv\}\/r\/\$\{room\.room\}`/.test(go), '넘겨 주는 곳은 알림판에서 검사한 서버 주소(로비나 그 서버의 방)뿐');
  ok(fs.existsSync(path.join(ROOT, 'client/icons/icon-192.png')), '살아 있는지 보는 그림(서버의 icons/icon-192.png)이 게임 화면에 있음');

  console.log('페이지 흐름 (가짜 브라우저: 알림판·서버를 흉내 냄)');
  const { pathToFileURL } = require('url');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let caseNo = 0;
  // opts: hash, board(호출 횟수 → { status, json }), alive(그림 주소 → true/false)
  // pages: board.json 응답 (기본은 이 알림판 번호), search: ?r=방번호
  // ua: 브라우저 이름표 (기본은 앱 고르기가 없는 브라우저), touch: 손가락 화면 점 수. 결과의 mod 는 go.js 모듈
  async function page({ hash = '', search = '', pages = () => ({ status: 200, json: { board: ID } }), board, alive = () => false, waitFor, ms = 1500, ua = '', touch = 0, settle = 700 }) {
    const els = {};
    const el = () => ({ textContent: '', innerHTML: '', classes: new Set(), classList: { toggle(c, on) { on ? this.o.classes.add(c) : this.o.classes.delete(c); } } });
    for (const k of ['msg', 'sub', 'spin', 'acts', 'help', 'again', 'copy', 'pick', 'useApp', 'useWeb', 'getApp']) { const e = el(); e.classList.o = e; els['#' + k] = e; }
    const S = { replaced: null, asked: [], pinged: [], pagesAsked: 0 };
    globalThis.document = { querySelector: s => els[s], body: { dataset: {} } };
    globalThis.window = { __HN_PAGES_TEST: { warmMs: 60, pingMs: 200, pingEvery: 10, offEvery: 15, boardEvery: 40, limitMs: 20, giveUpMs: 600 }, addEventListener() {} };
    globalThis.location = { hash, search, href: H + search + hash, replace(u) { S.replaced = u; } };
    Object.defineProperty(globalThis, 'navigator', { value: { userAgent: ua, maxTouchPoints: touch }, configurable: true, writable: true });
    S.history = [];
    globalThis.history = { replaceState(a, b, u) { S.history.push(u); } };
    S.els = els;
    let n = 0;
    globalThis.fetch = async (u) => { if (u === 'board.json') { S.pagesAsked++; const r = pages(); if (r === 'net') throw new Error('net'); return { status: r.status, ok: r.status === 200, json: async () => r.json }; } S.asked.push(u); const r = board(++n); return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async () => r.json }; };
    globalThis.Image = class { set src(v) { if (!v) return; S.pinged.push(v); setTimeout(() => (alive(v) ? this.onload : this.onerror)?.(), 2); } };
    S.mod = await import(pathToFileURL(path.join(out, 'go.js')).href + '?case=' + (++caseNo));
    const t0 = Date.now();
    while (Date.now() - t0 < ms && !(waitFor ? waitFor(S, els) : S.replaced)) await sleep(5);
    S.msg = els['#msg'].textContent; S.sub = els['#sub'].innerHTML; S.spin = !els['#spin'].classes.has('hidden'); S.again = !els['#acts'].classes.has('hidden');
    S.pick = !els['#pick'].classes.has('hidden');
    await sleep(settle); // 앞 시험의 확인 반복이 끝나도록 (giveUpMs)
    return S;
  }
  const gist = u => ({ status: 200, json: md(u) });
  const TUN2 = 'https://new-name.trycloudflare.com';

  let S = await page({ hash: '#' + ID, board: () => gist(TUN), alive: u => u.startsWith(TUN + '/') });
  ok(S.asked[0] === `https://api.github.com/gists/${ID}` && S.pinged[0].startsWith(`${TUN}/icons/icon-192.png?hn=`), '알림판을 읽고 그 서버의 아이콘으로 살아 있는지 봄');
  ok(S.replaced === TUN + '/' && S.msg === '들어가는 중…', '살아 있으면 그 서버 로비로 넘어감');

  S = await page({ hash: '#b=' + ID.toUpperCase(), board: () => gist(TUN), alive: () => true });
  ok(S.replaced === TUN + '/', '#b=번호, 대문자 번호도 됨');

  const up = false;
  S = await page({ hash: '#' + ID, board: () => gist(TUN), alive: () => up, waitFor: s => /꺼져 있는 것 같아요/.test(document.querySelector('#msg').textContent) });
  ok(S.msg === '집 서버가 꺼져 있는 것 같아요' && /알아서 들어가요/.test(S.sub) && S.again && !S.replaced, '서버가 꺼져 있으면 안내와 다시 확인 버튼 (넘어가지 않음)');
  let flip = null;
  S = await page({ hash: '#' + ID, board: () => gist(TUN), alive: u => { if (!flip) flip = Date.now(); return Date.now() - flip > 120; } });
  ok(S.replaced === TUN + '/' && S.pinged.length > 2, '잠시 꺼져 있다가 켜지면 창을 열어 둔 채로 알아서 들어감');

  S = await page({ hash: '#' + ID, board: n => gist(n < 2 ? TUN : TUN2), alive: u => u.startsWith(TUN2 + '/') });
  ok(S.replaced === TUN2 + '/' && S.asked.length >= 2, '서버가 다시 켜져 주소가 바뀌면 알림판을 다시 읽어 새 주소로 감');

  S = await page({ hash: '#' + ID, board: () => gist('http://192.168.0.7:3000') });
  ok(S.replaced === 'http://192.168.0.7:3000/' && !S.pinged.length, '같은 와이파이 주소는 확인 없이 바로 넘김 (https 페이지에서는 확인 못 함)');

  S = await page({ hash: '#' + ID, board: () => gist('https://evil.example.com'), waitFor: s => s.asked.length > 0, ms: 300 });
  ok(!S.replaced && !S.pinged.length && S.msg === '알림판에 아직 서버 주소가 없어요', '알림판에 다른 사이트가 적혀 있으면 확인도 이동도 안 함');

  S = await page({ hash: '#' + ID, board: () => ({ status: 404, json: {} }), waitFor: s => s.asked.length > 0, ms: 300 });
  ok(!S.replaced && S.msg === '주소 알림판을 찾을 수 없어요' && !S.spin, '없는 알림판이면 새 링크를 받으라고 안내하고 멈춤');

  S = await page({ hash: '#' + ID, board: n => (n === 1 ? { status: 403, json: {} } : gist(TUN)), alive: () => true });
  ok(S.replaced === TUN + '/' && S.asked.length === 2, 'GitHub가 잠시 막으면 기다렸다 다시 읽음');

  console.log('번호 없는 링크 하나 (페이지에 넣어 둔 알림판 번호)');
  S = await page({ board: () => gist(TUN), alive: u => u.startsWith(TUN + '/') });
  ok(S.pagesAsked === 1 && S.asked[0] === `https://api.github.com/gists/${ID}` && S.replaced === TUN + '/', '번호 없는 링크를 열면 board.json 의 알림판으로 지금 서버 로비에 넘어감');
  S = await page({ search: '?r=ab12', hash: `#v=1&token=${TOK}`, board: () => gist(TUN), alive: () => true });
  ok(S.replaced === `${TUN}/r/AB12#v=1&token=${TOK}` && S.msg === '방 AB12에 들어가는 중…', '방 링크(?r=방번호 # 초대 토큰)는 지금 서버의 그 방으로');
  S = await page({ search: '?r=AB12', board: () => gist(TUN), alive: () => true });
  ok(S.replaced === `${TUN}/r/AB12`, '초대 토큰 없는 방 링크도 그 방으로 (초대가 필요 없는 서버)');
  S = await page({ search: '?r=AB12', hash: `#v=1&token=${TOK}`, board: () => gist('http://192.168.0.7:3000') });
  ok(S.replaced === `http://192.168.0.7:3000/r/AB12#v=1&token=${TOK}`, '같은 와이파이 서버여도 그 방으로');
  S = await page({ search: '?r=AB', board: () => gist(TUN), waitFor: () => true, ms: 50 });
  ok(!S.asked.length && !S.pagesAsked && !S.replaced && S.msg === '방 링크가 잘린 것 같아요' && S.sub.includes(H), '방 번호가 잘리면 안내하고 로비 링크를 보여 줌');
  S = await page({ pages: () => ({ status: 404, json: null }), board: () => gist(TUN), waitFor: s => s.pagesAsked > 0, ms: 300 });
  ok(!S.asked.length && !S.replaced && S.msg === '고정 링크가 아직 집 서버와 연결되지 않았어요' && !S.spin, '알림판 번호를 아직 안 넣었으면 연결 안 됐다고 안내');
  S = await page({ pages: () => 'net', board: () => gist(TUN), waitFor: s => s.pagesAsked > 0, ms: 300 });
  ok(!S.asked.length && S.msg === '페이지 설정을 읽지 못했어요' && S.again, 'board.json 을 못 읽으면 다시 확인 버튼');
  S = await page({ hash: '#1234', board: () => gist(TUN), alive: () => true });
  ok(S.pagesAsked === 1 && S.replaced === TUN + '/', '# 뒤가 알림판 번호가 아니면 무시하고 페이지의 알림판을 씀');

  console.log('앱으로 열기 / 웹으로 계속 고르기');
  const AND = 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  const KAKAO = AND + ' KAKAOTALK 10.8.0';
  const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
  const IPH = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
  const pf = S.mod.platform;
  ok(pf(AND) === 'android' && pf(KAKAO) === 'android', '안드로이드 크롬·카톡 안 브라우저 → 안드로이드 앱을 고를 수 있음');
  ok(pf(WIN) === 'pc' && pf(MAC) === 'pc', '윈도·맥 → PC 앱을 고를 수 있음');
  ok(pf(IPH) === 'web' && pf(MAC, 5) === 'web' && pf('Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0') === 'web' && pf('') === 'web', '아이폰·아이패드·리눅스는 앱이 없어서 바로 웹으로');
  ok(pf(AND + ' HoldemNightApp/1.0.8') === 'web' && pf(WIN + ' HoldemNightDesktop/1.0.8') === 'web', '이미 앱 안이면 고르지 않음');

  const ROOMLINK = `${H}?r=AB12#v=1&token=${TOK}`;
  ok(S.mod.cleanLink(`${H}?r=AB12&app=no#v=1&token=${TOK}`) === ROOMLINK && S.mod.cleanLink(`${H}?app=no`) === H, '앱에 넘길 링크는 ?app=no 만 뺀 지금 링크 (방 번호·초대 토큰 그대로)');
  const pcUrl = S.mod.appUrl('pc', ROOMLINK);
  ok(pcUrl === `holdemnight://open?u=${encodeURIComponent(ROOMLINK)}`, 'PC 앱은 holdemnight://open?u=<링크>');
  const { fromAppLink } = require('../src/applink.cjs');
  ok(fromAppLink(pcUrl) === ROOMLINK, 'PC 앱이 그 주소에서 링크를 그대로 꺼냄');
  const it = S.mod.appUrl('android', ROOMLINK);
  const m = it.match(/^intent:\/\/open\?u=([^#;]+)#Intent;scheme=([^;]+);package=([^;]+);S\.browser_fallback_url=([^;]+);end$/);
  ok(!!m && decodeURIComponent(m[1]) === ROOMLINK, '안드로이드는 intent:// 로 링크 전체를 넘김');
  const manifest = fs.readFileSync(path.join(ROOT, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  ok(m && manifest.includes(`android:scheme="${m[2]}" android:host="open"`) && fs.readFileSync(path.join(ROOT, 'android/app/build.gradle'), 'utf8').includes(`applicationId '${m[3]}'`), '안드로이드 앱이 받는 주소 이름(holdemnight://open)·앱 이름과 같음');
  ok(m && decodeURIComponent(m[4]) === `${H}?r=AB12&app=no#v=1&token=${TOK}`, '앱이 없으면 이 페이지(?app=no)로 돌아옴 (초대 토큰 그대로)');
  ok(m && !/[#;&]/.test(m[1]) && !/[#;&]/.test(m[4]), '# ; & 가 이스케이프되어 intent 구문을 깨지 않음');
  // 안드로이드 앱 시작 화면이 넘겨받은 고정 링크를 읽음 (앱의 시작 화면 규칙 그대로)
  const lt = fs.mkdtempSync(path.join(os.tmpdir(), 'hn-launch-'));
  fs.writeFileSync(path.join(lt, 'package.json'), '{"type":"module"}');
  fs.copyFileSync(path.join(ROOT, 'android/app/src/main/assets/launcher/link.js'), path.join(lt, 'link.js'));
  fs.copyFileSync(path.join(ROOT, 'client/js/invite.js'), path.join(lt, 'invite.js'));
  const { pickLink } = await import(path.join(lt, 'link.js'));
  let pk = pickLink(decodeURIComponent(m[1]));
  ok(pk.ok && pk.kind === 'board' && pk.board === H && pk.room === 'AB12' && pk.token === TOK, '안드로이드 앱이 받은 방 링크 → 알림판으로 지금 서버의 그 방');
  pk = pickLink(S.mod.cleanLink(H));
  ok(pk.ok && pk.kind === 'board' && pk.board === H && !pk.room, '안드로이드 앱이 받은 고정 링크 → 지금 서버 로비');
  fs.rmSync(lt, { recursive: true, force: true });

  S = await page({ ua: AND, board: () => gist(TUN), alive: () => true, waitFor: () => true, ms: 50, settle: 0 });
  ok(S.pick && !S.spin && S.msg === '어떻게 들어갈까요?' && !S.pagesAsked && !S.asked.length && !S.replaced, '안드로이드에서 열면 먼저 앱·웹을 고르게 함 (고르기 전에는 아무 데도 안 물어봄)');
  ok(S.els['#useApp'].textContent === '앱으로 열기' && typeof S.els['#useWeb'].onclick === 'function', '버튼: 앱으로 열기 / 웹으로 계속');
  S.els['#useApp'].onclick();
  ok(/^intent:\/\/open\?u=/.test(location.href) && decodeURIComponent(location.href.match(/u=([^#]+)/)[1]) === H && S.pick, '앱으로 열기 → 앱을 부름 (안 열리면 웹으로 계속을 그대로 고를 수 있음)');
  S.els['#useWeb'].onclick();
  let t0 = Date.now(); while (!S.replaced && Date.now() - t0 < 1500) await sleep(5);
  ok(S.replaced === TUN + '/' && S.pagesAsked === 1, '웹으로 계속 → 지금 서버 로비로 (원래 흐름)');
  await sleep(700);

  S = await page({ ua: KAKAO, search: '?r=ab12', hash: `#v=1&token=${TOK}`, board: () => gist(TUN), alive: () => true, waitFor: () => true, ms: 50, settle: 0 });
  ok(S.pick && /방 AB12 초대/.test(S.sub), '방 링크도 먼저 고르게 하고 어느 방인지 보여 줌');
  S.els['#useApp'].onclick();
  ok(decodeURIComponent(location.href.match(/u=([^#]+)/)[1]) === `${H}?r=ab12#v=1&token=${TOK}`, '앱에 방 링크 전체(초대 토큰 포함)를 넘김');
  S.els['#useWeb'].onclick();
  t0 = Date.now(); while (!S.replaced && Date.now() - t0 < 1500) await sleep(5);
  ok(S.replaced === `${TUN}/r/AB12#v=1&token=${TOK}`, '웹으로 계속 → 지금 서버의 그 방으로');
  await sleep(700);

  S = await page({ ua: AND, search: '?r=AB12&app=no', hash: `#v=1&token=${TOK}`, board: () => gist(TUN), waitFor: () => true, ms: 50 });
  ok(S.pick && S.msg === '홀덤 나잇 앱이 없는 것 같아요' && S.els['#useApp'].textContent === '앱으로 다시 열기' && !S.pagesAsked, '앱이 없어 돌아오면 설치 안내와 함께 다시 고르게 함');
  ok(S.history[0] === `${H}?r=AB12#v=1&token=${TOK}`, '주소창에서 ?app=no 를 지움 (복사·새로 고침 때 깨끗한 링크)');
  const idx = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  ok(/id="getApp" href="https:\/\/github\.com\/TTangho-Lee\/holdem-night\/releases\/latest"/.test(idx), '설치 파일 받기는 Releases 의 최신 설치 파일');
  ok(S.mod.installUrl('android') === 'https://github.com/TTangho-Lee/holdem-night/releases/latest/download/HoldemNight.apk' && S.mod.installUrl('pc') === 'https://github.com/TTangho-Lee/holdem-night/releases/latest', '안드로이드는 누르면 최신 APK 가 바로 받아지는 고정 주소, PC 는 최신 설치 파일 페이지');

  S = await page({ ua: WIN, waitFor: () => true, ms: 50, board: () => gist(TUN) });
  ok(S.pick && S.els['#useApp'].textContent === 'PC 앱으로 열기', 'PC 에서는 PC 앱으로 열기');
  ok(S.els['#getApp'].href === S.mod.RELEASES_URL, 'PC 의 설치 파일 받기는 최신 설치 파일 페이지');
  S.els['#useApp'].onclick();
  ok(location.href === `holdemnight://open?u=${encodeURIComponent(H)}` && /열기를 눌러/.test(S.els['#sub'].innerHTML), 'PC 앱으로 열기 → holdemnight:// 로 PC 앱을 부르고 브라우저 확인창 안내');

  S = await page({ ua: IPH, board: () => gist(TUN), alive: () => true });
  ok(!S.pick && S.replaced === TUN + '/', '아이폰은 고르지 않고 바로 웹으로');
  S = await page({ ua: AND, board: () => gist(TUN), waitFor: () => true, ms: 50 });
  ok(S.pick && S.els['#getApp'].href === S.mod.APK_URL, '안드로이드의 설치 파일 받기는 누르면 바로 받아지는 최신 APK');
  S = await page({ ua: AND, search: '?r=AB', board: () => gist(TUN), waitFor: () => true, ms: 50 });
  ok(!S.pick && S.msg === '방 링크가 잘린 것 같아요', '잘린 방 링크는 고르기 전에 안내');

  console.log('링크 미리보기 (설명 문구 없이 제목과 그림만)');
  const pageHtml = fs.readFileSync(path.join(__dirname, '..', 'pages', 'index.html'), 'utf8');
  const serverJs = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  ok(!/og:description/.test(pageHtml) && /og:title/.test(pageHtml) && /og:image/.test(pageHtml), '고정 링크 페이지: 미리보기 설명 문구 없음, 제목·그림은 그대로');
  ok(!/og:description/.test(serverJs) && /og:title/.test(serverJs), '방 링크(집 서버): 미리보기 설명 문구 없음');

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `\n${fails}개 실패` : '\n모두 통과');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
