// 고정 링크 페이지(GitHub Pages, pages/ 폴더) 시험 — 주소 규칙과 묶은 결과물
// node test/pages.js
// - 고정 링크 https://ttangho-lee.github.io/holdem-night/#<알림판 번호> 를 앱(PC·안드로이드)이 알림판으로 알아봄
// - PC 앱·집 PC 실행기(src/board.cjs)와 화면(client/js/invite.js)이 같은 고정 링크를 만듦
// - 묶은 페이지(dist/pages)에 필요한 파일이 다 있고, 연결할 수 있는 곳이 GitHub API 뿐
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
let fails = 0;
const ok = (c, msg) => { console.log((c ? '  ok  ' : '  FAIL') + ' ' + msg); if (!c) fails++; };
const ID = '0123456789abcdef0123456789abcdef';
const TUN = 'https://happy-tiger.trycloudflare.com';

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hn-pages-'));
  fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
  fs.copyFileSync(path.join(ROOT, 'client/js/invite.js'), path.join(tmp, 'invite.js'));
  const inv = await import(path.join(tmp, 'invite.js'));
  const brd = require('../src/board.cjs');

  console.log('고정 링크 알아보기');
  const F = `https://ttangho-lee.github.io/holdem-night/#${ID}`;
  ok(inv.PAGES_HOME === 'https://ttangho-lee.github.io/holdem-night/' && brd.PAGES_HOME === inv.PAGES_HOME, '화면과 PC 앱·집 실행기의 고정 링크가 같음');
  ok(inv.fixedLink(ID) === F && brd.fixedUrl(ID) === F, '알림판 번호 → 고정 링크');
  ok(inv.fixedLink(`https://gist.github.com/me/${ID}`) === F, '알림판 링크 → 고정 링크');
  ok(inv.fixedLink('nope') === null && brd.fixedUrl('../x') === '', '알림판 번호가 아니면 고정 링크 없음');
  ok(inv.boardId(F) === ID, '고정 링크에서 알림판 번호를 꺼냄');
  ok(inv.boardId(`https://ttangho-lee.github.io/holdem-night/#b=${ID}`) === ID && inv.boardId(`https://ttangho-lee.github.io/holdem-night/index.html#${ID}`) === ID && inv.boardId(`https://ttangho-lee.github.io/holdem-night#${ID}`) === ID, '#b=번호, index.html, 끝 / 없음도 받음');
  ok(inv.boardId(`https://someone.github.io/my-fork/#${ID}`) === ID, '다른 사람이 올린 같은 페이지(포크)도 받음 (어차피 알림판 번호만 씀)');
  ok(!inv.boardId(`http://ttangho-lee.github.io/holdem-night/#${ID}`) && !inv.boardId(`https://ttangho-lee.github.io.evil.example/holdem-night/#${ID}`) && !inv.boardId('https://ttangho-lee.github.io/holdem-night/') && !inv.boardId('https://ttangho-lee.github.io/holdem-night/#xyz') && !inv.boardId(`https://ttangho-lee.github.io/holdem-night/?q=1#${ID}`), '고정 링크가 아닌 것은 거절');

  console.log('PC 앱의 "집 서버로 들어가기"에 고정 링크');
  const md = u => ({ files: { 'holdem-night.md': { content: brd.boardText(u, new Date(), F) } } });
  let asked = '';
  let r = await inv.resolveHome(`${F}`, async u => { asked = u; return md(TUN); });
  ok(asked === `https://api.github.com/gists/${ID}` && r.url === TUN, '고정 링크를 넣으면 알림판에서 지금 주소를 읽어 들어감');
  r = await inv.resolveHome(`고정 링크: ${F}.`, async () => md(TUN));
  ok(r.url === TUN, '글 속에 섞여 있거나 끝에 마침표가 붙어도 됨');
  r = await inv.resolveHome(F, async () => md('https://evil.example.com'));
  ok(r.error === 'noServer', '알림판에 다른 사이트가 적혀 있으면 안 감');

  console.log('알림판 글');
  const t = brd.boardText(TUN, new Date(), F);
  ok(t.includes(`늘 같은 고정 링크: [${F}](${F})`) && inv.serverFromBoard(md(TUN)) === TUN, '알림판 글에 고정 링크도 적고, 앱은 그대로 지금 주소를 읽음');
  ok(!brd.boardText(TUN).includes('고정 링크:'), '알림판 번호를 모를 때(처음 만들 때)는 고정 링크 줄 없음');
  const calls = [];
  const b = new brd.Board({ token: 'tok', request: () => (m, p, body) => { calls.push({ m, body }); return Promise.resolve(m === 'POST' ? { status: 201, json: { id: ID, html_url: `https://gist.github.com/me/${ID}` } } : { status: 200, json: { id: ID, html_url: `https://gist.github.com/me/${ID}` } }); } });
  ok(b.fixed === '', '알림판에 적기 전에는 고정 링크 없음');
  await b.post('https://one.trycloudflare.com');
  ok(b.fixed === F, '알림판을 만들면 고정 링크가 생김');
  await b.post('https://two.trycloudflare.com');
  ok(calls[1].m === 'PATCH' && calls[1].body.files['holdem-night.md'].content.includes(F), '다음에 적을 때부터 알림판 글에 고정 링크가 들어감');

  console.log('묶은 페이지');
  ok(fs.readFileSync(path.join(ROOT, 'pages/invite.js'), 'utf8') === fs.readFileSync(path.join(ROOT, 'client/js/invite.js'), 'utf8'), 'pages/invite.js 가 게임 화면의 invite.js 와 같음 (다르면 node scripts/build-pages.cjs)');
  ok(fs.readFileSync(path.join(ROOT, 'pages/icon-192.png')).equals(fs.readFileSync(path.join(ROOT, 'client/icons/icon-192.png'))), 'pages/icon-192.png 가 게임 아이콘과 같음');
  const out = path.join(tmp, 'site');
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-pages.cjs'), '--out', out], { stdio: 'ignore' }); // pages/ 의 복사본도 다시 맞춤
  for (const f of ['index.html', 'go.js', 'style.css', 'invite.js', 'icon-192.png', 'og.png', '.nojekyll']) ok(fs.existsSync(path.join(out, f)), `${f} 있음`);
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  const csp = (html.match(/Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
  ok(/default-src 'none'/.test(csp) && /connect-src https:\/\/api\.github\.com;/.test(csp) && /script-src 'self';/.test(csp), '연결할 수 있는 곳은 GitHub API 뿐, 스크립트는 이 사이트 것만');
  ok(/img-src 'self' https:\/\/\*\.trycloudflare\.com;/.test(csp), '서버가 살아 있는지 보는 그림은 터널 주소에서만');
  const go = fs.readFileSync(path.join(out, 'go.js'), 'utf8');
  const names = (go.match(/import \{([^}]+)\} from '\.\/invite\.js'/) || [])[1] || '';
  const missing = names.split(',').map(s => s.trim()).filter(n => n && !(n in inv));
  ok(names && !missing.length, `페이지가 쓰는 규칙이 invite.js 에 다 있음${missing.length ? ' (없음: ' + missing.join(', ') + ')' : ''}`);
  ok(/location\.replace\(srv \+ '\/'\)/.test(go) && /serverFromBoard\(/.test(go), '넘겨 주는 곳은 알림판에서 검사한 서버 주소뿐');
  ok(fs.existsSync(path.join(ROOT, 'client/icons/icon-192.png')), '살아 있는지 보는 그림(서버의 icons/icon-192.png)이 게임 화면에 있음');

  console.log('페이지 흐름 (가짜 브라우저: 알림판·서버를 흉내 냄)');
  const { pathToFileURL } = require('url');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let caseNo = 0;
  // opts: hash, board(호출 횟수 → { status, json }), alive(그림 주소 → true/false)
  async function page({ hash, board, alive = () => false, waitFor, ms = 1500 }) {
    const els = {};
    const el = () => ({ textContent: '', innerHTML: '', classes: new Set(), classList: { toggle(c, on) { on ? this.o.classes.add(c) : this.o.classes.delete(c); } } });
    for (const k of ['msg', 'sub', 'spin', 'acts', 'help', 'again', 'copy']) { const e = el(); e.classList.o = e; els['#' + k] = e; }
    const S = { replaced: null, asked: [], pinged: [] };
    globalThis.document = { querySelector: s => els[s], body: { dataset: {} } };
    globalThis.window = { __HN_PAGES_TEST: { warmMs: 60, pingMs: 200, pingEvery: 10, offEvery: 15, boardEvery: 40, limitMs: 20, giveUpMs: 600 }, addEventListener() {} };
    globalThis.location = { hash, href: 'https://ttangho-lee.github.io/holdem-night/' + hash, replace(u) { S.replaced = u; } };
    let n = 0;
    globalThis.fetch = async (u) => { S.asked.push(u); const r = board(++n); return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async () => r.json }; };
    globalThis.Image = class { set src(v) { if (!v) return; S.pinged.push(v); setTimeout(() => (alive(v) ? this.onload : this.onerror)?.(), 2); } };
    await import(pathToFileURL(path.join(out, 'go.js')).href + '?case=' + (++caseNo));
    const t0 = Date.now();
    while (Date.now() - t0 < ms && !(waitFor ? waitFor(S, els) : S.replaced)) await sleep(5);
    S.msg = els['#msg'].textContent; S.sub = els['#sub'].innerHTML; S.spin = !els['#spin'].classes.has('hidden'); S.again = !els['#acts'].classes.has('hidden');
    await sleep(700); // 앞 시험의 확인 반복이 끝나도록 (giveUpMs)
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

  S = await page({ hash: '', board: () => gist(TUN), waitFor: () => true, ms: 50 });
  ok(!S.asked.length && !S.replaced && S.msg === '링크 끝부분이 잘린 것 같아요', '# 뒤 번호가 없으면 잘린 링크라고 안내');
  S = await page({ hash: '#1234', board: () => gist(TUN), waitFor: () => true, ms: 50 });
  ok(!S.asked.length && S.msg === '링크 끝부분이 잘린 것 같아요', '번호가 이상해도 잘린 링크로 봄');

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `\n${fails}개 실패` : '\n모두 통과');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
