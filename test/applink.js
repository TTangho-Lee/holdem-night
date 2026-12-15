// PC 앱이 고정 링크를 받는 길 시험 (Electron 없이)
// node test/applink.js
// - 고정 링크 페이지의 "PC 앱으로 열기"가 부르는 holdemnight://open?u=<링크> 에서 링크 꺼내기 (src/applink.cjs)
// - 꺼낸 링크(고정 링크·방 링크·알림판·초대 링크)를 이 PC 로비가 들어갈 서버와 방으로 푸는 규칙 (invite.js 의 resolveAppLink)
// - 설치 파일이 holdemnight 주소를 이 앱에 등록하고, 앱이 윈도(인자)·맥(open-url) 양쪽에서 받는지
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fromAppLink, appLinkFromArgs, APP_SCHEME } = require('../src/applink.cjs');

const ROOT = path.join(__dirname, '..');
let fails = 0, n = 0;
const ok = (c, msg) => { n++; console.log((c ? '  ok  ' : '  FAIL') + ' ' + msg); if (!c) fails++; };
const H = 'https://ttangho-lee.github.io/holdem-night/';
const ID = '0123456789abcdef0123456789abcdef';
const TOK = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde';
const TUN = 'https://happy-tiger.trycloudflare.com';
const app = l => `holdemnight://open?u=${encodeURIComponent(l)}`;

(async () => {
  console.log('앱 주소에서 링크 꺼내기');
  ok(APP_SCHEME === 'holdemnight', '주소 이름은 안드로이드 앱과 같은 holdemnight');
  ok(fromAppLink(app(H)) === H, '고정 링크');
  ok(fromAppLink(app(`${H}?r=AB12#v=1&token=${TOK}`)) === `${H}?r=AB12#v=1&token=${TOK}`, '방 링크 (# 뒤 초대 토큰까지 그대로)');
  ok(fromAppLink(app(H).replace('holdemnight://open', 'HoldemNight://OPEN')) === H, '대소문자가 달라도 받음 (브라우저가 바꿔 넘기기도 함)');
  ok(fromAppLink(`holdemnight://open/?u=${encodeURIComponent(H)}`) === H, '끝에 / 가 붙어도 받음 (윈도가 붙이기도 함)');
  ok(!fromAppLink(`holdemnight://other?u=${encodeURIComponent(H)}`) && !fromAppLink(`https://open?u=${encodeURIComponent(H)}`) && !fromAppLink('holdemnight://open') && !fromAppLink('holdemnight://open?u='), '앱 주소가 아니거나 링크가 없으면 거절');
  ok(!fromAppLink(app('javascript:alert(1)')) && !fromAppLink(app('file:///etc/passwd')) && !fromAppLink(app('data:text/html,x')), 'https·http 가 아닌 링크는 거절');
  ok(!fromAppLink(app(`${H} "x"`)) && !fromAppLink(app('https://' + 'a'.repeat(2100))) && !fromAppLink(null) && !fromAppLink(42), '이상한 글·너무 긴 링크');
  ok(appLinkFromArgs(['C:\\Program Files\\Hold\'em Night\\Hold\'em Night.exe', '--allow-file-access-from-files', app(H)]) === H, '윈도: 링크로 켤 때 인자에서 꺼냄');
  ok(appLinkFromArgs(['app.exe', '--hn-background']) === '' && appLinkFromArgs(null) === '', '인자에 앱 주소가 없으면 없음');

  console.log('받은 링크 → 들어갈 서버와 방 (이 PC 로비)');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hn-applink-'));
  fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
  fs.copyFileSync(path.join(ROOT, 'client/js/invite.js'), path.join(tmp, 'invite.js'));
  const { resolveAppLink } = await import(path.join(tmp, 'invite.js'));
  const { boardText } = require('../src/board.cjs');
  const gist = u => ({ files: { 'holdem-night.md': { content: boardText(u, new Date(), H) } } });
  let asked = [];
  const fj = (srv, pages = { board: ID }) => async u => { asked.push(u); if (u.endsWith('board.json')) { if (pages === 'fail') throw new Error('404'); return pages; } return gist(srv); };
  const SELF = 'http://127.0.0.1:3000';
  let r = await resolveAppLink(H, fj(TUN), { self: SELF });
  ok(r.url === TUN && r.room === '' && asked[0] === `${H}board.json`, '고정 링크 → 페이지의 알림판에서 지금 서버 (로비)');
  r = await resolveAppLink(`${H}?r=ab12#v=1&token=${TOK}`, fj(TUN), { self: SELF });
  ok(r.url === TUN && r.room === 'AB12' && r.token === TOK, '방 링크 → 지금 서버의 그 방과 초대 토큰');
  r = await resolveAppLink(`${H}?r=AB12`, fj('http://192.168.0.7:3000'), { self: SELF });
  ok(r.url === 'http://192.168.0.7:3000' && r.room === 'AB12' && r.token === '', '초대 토큰 없는 방 링크, 같은 와이파이 서버');
  r = await resolveAppLink(`${H}?r=AB12#v=1&token=${TOK.slice(0, 20)}`, fj(TUN), { self: SELF });
  ok(r.url === TUN && r.room === 'AB12' && r.token === '', '잘린 초대 토큰은 버리고 그 방으로 (방에서 다시 물어봄)');
  r = await resolveAppLink(H, fj('https://evil.example.com'), { self: SELF });
  ok(r.error === 'noServer', '알림판에 다른 사이트가 적혀 있으면 안 감');
  r = await resolveAppLink(H, fj(TUN, 'fail'), { self: SELF });
  ok(r.error === 'pages', '고정 링크가 아직 알림판과 연결되지 않았으면 그 안내');
  r = await resolveAppLink(`https://gist.github.com/me/${ID}`, fj(TUN), { self: SELF });
  ok(r.url === TUN && r.room === '', '주소 알림판 링크');
  r = await resolveAppLink(`${TUN}/r/WXYZ#v=1&token=${TOK}`, fj(TUN), { self: SELF });
  ok(r.url === TUN && r.room === 'WXYZ' && r.token === TOK, '터널 초대 링크 → 그 서버의 그 방');
  r = await resolveAppLink(`https://evil.example.com/r/WXYZ#v=1&token=${TOK}`, fj(TUN), { self: SELF });
  ok(r.error === 'invite', '다른 사이트의 초대 링크는 거절');
  r = await resolveAppLink(`${SELF}/r/WXYZ#v=1&token=${TOK}`, fj(TUN), { self: SELF });
  ok(r.local === `${SELF}/r/WXYZ#v=1&token=${TOK}`, '이 PC 서버의 초대 링크 → 이 PC 의 그 방');
  r = await resolveAppLink('https://evil.example.com/somewhere', fj(TUN), { self: SELF });
  ok(r.error === 'bad', '그 밖의 링크는 거절');
  fs.rmSync(tmp, { recursive: true, force: true });

  console.log('PC 앱 설치·연결');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  ok((pkg.build.protocols || []).some(p => (p.schemes || []).includes('holdemnight')), '설치 파일이 holdemnight 주소를 이 앱에 등록 (윈도 설치·맥 Info.plist)');
  ok(pkg.build.files.includes('src/**'), '앱 안에 src/applink.cjs 가 들어감');
  const main = fs.readFileSync(path.join(ROOT, 'desktop/main.cjs'), 'utf8');
  ok(/app\.on\('open-url',[^\n]*fromAppLink\(url\)/.test(main), '맥: open-url 로 받은 링크');
  ok(/app\.on\('second-instance', \(e, argv\) => \{[^\n]*appLinkFromArgs\(argv\)/.test(main) && /let pendingLink = appLinkFromArgs\(process\.argv\)/.test(main), '윈도: 처음 켤 때 인자, 켜져 있으면 second-instance 인자로 받은 링크');
  ok(/setAsDefaultProtocolClient\(APP_SCHEME\)/.test(main), '앱이 켜질 때도 주소를 다시 등록 (설치 위치가 바뀌었을 수 있음)');
  ok(/gameUrl\(\) \+ '\?go=link#' \+ encodeURIComponent\(l\)/.test(main), '받은 링크는 이 PC 로비에 # 뒤로 넘김 (서버 기록에 안 남음)');
  ok(/else if \(m\.op === 'open'\) openResolved\(m\)/.test(main) && /HOME_URL_RE\.test\(m\.url\)/.test(main.slice(main.indexOf('function openResolved'))), '로비가 푼 서버 주소를 앱이 한 번 더 검사하고 엶');
  const lobby = fs.readFileSync(path.join(ROOT, 'client/js/main.js'), 'utf8');
  ok(lobby.indexOf("get('go') === 'link'") > 0 && lobby.indexOf("get('go') === 'link'") < lobby.indexOf("if (location.hash === '#noapp')"), '로비는 초대 링크 읽기보다 먼저 받은 링크를 꺼내고 주소창에서 지움');
  ok(/resolveAppLink\(link, fetchJson, \{ self: SERVER_ORIGIN \}\)/.test(lobby) && /socket\.emit\('desk', \{ op: 'open'/.test(lobby), '로비가 링크를 풀어 앱에 open 으로 돌려줌');

  console.log(`\n${n - fails}/${n} 통과`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
