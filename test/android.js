// 안드로이드 참가 앱의 시작 화면(android/app/src/main/assets/launcher) 시험 — 안드로이드 기기 없이 컴퓨터에서
// node test/android.js
// - 붙여넣기·공유·QR 로 받은 글에서 초대 링크를 찾고 검사하는 규칙 (게임의 client/js/invite.js 를 그대로 씀)
// - PC 방장 화면이 그리는 QR(client/vendor/qrcode.js)을 앱의 QR 읽기(jsQR)가 읽을 수 있는지
// - 앱 쪽 주소 규칙(GameUrls.java)이 게임 화면 규칙과 같은지, 앱 권한이 인터넷·카메라·진동뿐인지
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'android/app/src/main');
const LAUNCHER = path.join(APP, 'assets/launcher');
let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (c) console.log('  ✓ ' + msg); else { fails++; console.log('  ✗ ' + msg); } };

(async () => {
  // 앱 빌드처럼 invite.js 를 시작 화면 옆에 복사해서 불러옴
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hn-launcher-'));
  fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
  fs.copyFileSync(path.join(LAUNCHER, 'link.js'), path.join(tmp, 'link.js'));
  fs.copyFileSync(path.join(ROOT, 'client/js/invite.js'), path.join(tmp, 'invite.js'));
  const { pickLink, findUrl, isLanOrigin, ERR_TEXT, boardId, boardApi, serverFromBoard } = await import(path.join(tmp, 'link.js'));
  const T = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde';
  const TUN = 'https://happy-tiger.trycloudflare.com';

  console.log('초대 링크 읽기');
  let r = pickLink(`${TUN}/r/ABCD#v=1&token=${T}`);
  ok(r.ok && r.room === 'ABCD' && r.server === TUN && r.token === T && !r.lan && r.href === `${TUN}/r/ABCD#v=1&token=${T}` && r.label === 'happy-tiger.trycloudflare.com', '인터넷 링크 → 그 서버의 방 주소로');
  r = pickLink(`홀덤 나잇 · 방 ABCD\n같이 홀덤 치자! 링크 누르고 자리에 앉아줘 ${TUN}/r/abcd#v=1&token=${T}`);
  ok(r.ok && r.room === 'ABCD' && r.server === TUN, '카톡 공유 글 그대로 (링크가 글 속에 있음, 소문자 방 코드)');
  r = pickLink(`(${TUN}/r/ABCD#v=1&token=${T})`);
  ok(r.ok && r.token === T, '괄호로 감싼 링크');
  r = pickLink(`http://192.168.0.12:3000/r/WXYZ#v=1&token=${T}`);
  ok(r.ok && r.lan && r.server === 'http://192.168.0.12:3000' && r.href.startsWith('http://192.168.0.12:3000/r/WXYZ#'), '같은 와이파이 주소 (http 내부 주소)');
  ok(pickLink(`http://10.0.2.2:3000/r/WXYZ#v=1&token=${T}`).ok, '10.x 내부 주소');
  r = pickLink(`https://invite.example.com/join#v=1&server=${encodeURIComponent(TUN)}&room=QWER&token=${T}`);
  ok(r.ok && r.server === TUN && r.room === 'QWER', '배포계획서의 앱 연결용 고정 주소 형식(/join#server=…)도 읽음 (서버 주소는 똑같이 검사)');
  ok(pickLink(`https://invite.example.com/join#v=1&server=${encodeURIComponent('https://evil.example.com')}&room=QWER&token=${T}`).error === 'server', '고정 주소 형식이라도 서버가 터널이 아니면 거절');
  ok(pickLink(`http://8.8.8.8:3000/r/ABCD#v=1&token=${T}`).error === 'server', '공용 IP 의 http 서버는 거절');
  ok(pickLink(`http://172.32.0.1:3000/r/ABCD#v=1&token=${T}`).error === 'server', '172.32.x 는 내부 주소가 아님');
  ok(pickLink(`https://evil.example.com/r/ABCD#v=1&token=${T}`).error === 'server', '다른 사이트 링크는 거절');
  ok(pickLink(`https://happy-tiger.trycloudflare.com.evil.example/r/ABCD#v=1&token=${T}`).error === 'server', 'trycloudflare.com 뒤에 다른 도메인이 붙은 주소는 거절');
  ok(pickLink(`http://happy-tiger.trycloudflare.com/r/ABCD#v=1&token=${T}`).error === 'server', 'http 터널 주소는 거절');
  ok(pickLink(`${TUN}/r/ABCD#v=2&token=${T}`).error === 'version', '다음 규격 링크 → 업데이트 안내');
  ok(pickLink(`${TUN}/r/ABCD`).error === 'bad', '초대 토큰 없는 방 주소 → 잘못된 링크');
  ok(pickLink(`${TUN}/r/ABCD#v=1&token=${T.slice(0, 20)}`).error === 'bad', '잘린 링크');
  ok(pickLink('ABCD').error === 'code', '방 코드만 → 초대 링크 전체가 필요하다고 안내');
  ok(pickLink('  ').error === 'empty' && pickLink('그냥 글').error === 'bad', '빈 글·링크 없는 글');
  ok(pickLink('x'.repeat(2001)).error === 'bad', '너무 긴 글');
  ok(pickLink(`javascript:location='${TUN}/r/ABCD#v=1&token=${T}'`).ok === true && pickLink(`javascript:location='${TUN}/r/ABCD#v=1&token=${T}'`).href.startsWith(TUN), 'javascript: 글이어도 안의 https 주소만 꺼내 씀 (실행하지 않음)');
  ok(findUrl('보내요 https://a.trycloudflare.com/r/ABCD#v=1&token=x!') === 'https://a.trycloudflare.com/r/ABCD#v=1&token=x', '링크 끝 문장부호 떼기');
  ok(isLanOrigin('http://192.168.1.5') && !isLanOrigin('http://192.168.1.256:3000') && !isLanOrigin('https://192.168.1.5:3000') && !isLanOrigin('http://192.168.1.5:3000/x'), '내부 주소 판별');
  ok(Object.values(ERR_TEXT).every(s => typeof s === 'string' && s.length > 5), '오류 안내 글');

  console.log('집 PC 상시 서버: 서버 주소만 · 주소 알림판');
  r = pickLink(TUN);
  ok(r.ok && r.kind === 'server' && r.href === TUN + '/' && r.label === 'happy-tiger.trycloudflare.com', '터널 서버 주소만 → 그 서버의 로비(방 목록)로');
  r = pickLink(`집 서버 주소야 ${TUN}/`);
  ok(r.ok && r.kind === 'server' && r.server === TUN, '글 속의 서버 주소 (끝에 / 있음)');
  r = pickLink('http://192.168.0.12:3000');
  ok(r.ok && r.kind === 'server' && r.lan && r.href === 'http://192.168.0.12:3000/', '같은 와이파이 서버 주소만');
  ok(pickLink('https://evil.example.com/').error === 'server', '다른 사이트 주소만 → 거절');
  ok(pickLink(`${TUN}/somewhere`).error === 'bad', '서버 주소 뒤에 다른 경로가 있으면 거절');
  const G = 'https://gist.github.com/seungho/0123456789abcdef0123456789abcdef';
  r = pickLink(`알림판 ${G}`);
  ok(r.ok && r.kind === 'board' && r.board === '0123456789abcdef0123456789abcdef', '주소 알림판 링크 (gist.github.com/아이디/번호)');
  ok(boardId('https://gist.github.com/0123456789abcdef0123') === '0123456789abcdef0123', '아이디 없는 알림판 링크');
  r = pickLink('집 서버 고정 링크야 https://ttangho-lee.github.io/holdem-night/#0123456789abcdef0123456789abcdef');
  ok(r.ok && r.kind === 'board' && r.board === '0123456789abcdef0123456789abcdef', '예전 모양 고정 링크(# 뒤 알림판 번호)도 알림판으로 받음');
  const PH = 'https://ttangho-lee.github.io/holdem-night/';
  r = pickLink(`집 서버 고정 링크야 ${PH}`);
  ok(r.ok && r.kind === 'board' && r.board === PH && !r.room, '번호 없는 고정 링크 → 페이지 주소를 저장해 두고 거기서 알림판 번호를 읽음');
  r = pickLink(`홀덤 나잇 · 방 AB12 ${PH}?r=ab12#v=1&token=${T}`);
  ok(r.ok && r.kind === 'board' && r.board === PH && r.room === 'AB12' && r.token === T, '고정 링크의 방 링크 → 지금 주소의 그 방으로');
  ok(pickLink(`${PH}?r=AB12#v=1&token=${T.slice(0, 20)}`).error === 'bad', '잘린 방 링크');
  ok(!boardId('https://gist.github.com.evil.example/u/0123456789abcdef0123') && !boardId('http://gist.github.com/u/0123456789abcdef0123') && !boardId('https://gist.github.com/u/not-a-gist-id'), '알림판 링크가 아닌 것');
  ok(boardApi('0123456789abcdef0123') === 'https://api.github.com/gists/0123456789abcdef0123' && boardApi('../x') === null, '알림판 읽는 주소는 GitHub API 의 gist 번호로만');
  const md = u => ({ files: { 'holdem-night.md': { content: `# 홀덤 나잇 서버 주소\n\n지금 주소: [${u}](${u})\n\n<!-- hn-server: ${u} -->\n` } } });
  ok(serverFromBoard(md(TUN)) === TUN, '알림판에서 지금 터널 주소를 읽음');
  ok(serverFromBoard(md('http://192.168.0.7:3000')) === 'http://192.168.0.7:3000', '알림판의 같은 와이파이 주소');
  ok(serverFromBoard(md('https://evil.example.com')) === null && serverFromBoard(md('javascript:alert(1)')) === null, '알림판에 다른 사이트가 적혀 있으면 안 감');
  ok(serverFromBoard({ files: { a: { content: '주소 없음' } } }) === null && serverFromBoard(null) === null && serverFromBoard({ files: 'x' }) === null, '주소 줄이 없거나 이상한 응답');
  // 집 PC 실행기·PC 앱이 알림판에 쓰는 글(src/board.cjs)을 앱이 그대로 읽음
  const { boardText } = require('../src/board.cjs');
  const written = { files: { 'holdem-night.md': { content: boardText('https://home-pc.trycloudflare.com') } } };
  ok(serverFromBoard(written) === 'https://home-pc.trycloudflare.com', '집 PC 실행기·PC 앱이 알림판에 쓴 글을 앱이 그대로 읽음');
  ok(fs.readFileSync(path.join(ROOT, 'home-server/run.cjs'), 'utf8').includes("require('../src/board.cjs')") && fs.readFileSync(path.join(ROOT, 'desktop/main.cjs'), 'utf8').includes("require('../src/board.cjs')"), '집 PC 실행기와 PC 앱이 같은 알림판 코드를 씀');
  const html = fs.readFileSync(path.join(LAUNCHER, 'index.html'), 'utf8');
  ok(/connect-src https:\/\/api\.github\.com https:\/\/\*\.github\.io;?["; ]/.test(html), '시작 화면이 연결할 수 있는 곳은 GitHub API 와 고정 링크 페이지(board.json) 뿐');

  console.log('PC 방장 화면의 QR → 앱의 QR 읽기');
  const qrcode = require(path.join(ROOT, 'client/vendor/qrcode.js'));
  const jsQR = require(path.join(LAUNCHER, 'vendor/jsQR.js'));
  const link = `${TUN}/r/ABCD#v=1&token=${T}`;
  const q = qrcode(0, 'M'); q.addData(link); q.make(); // client/js/main.js 와 같은 설정
  const cells = q.getModuleCount(), cell = 6, quiet = 4 * cell, size = cells * cell + quiet * 2;
  const img = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = Math.floor((x - quiet) / cell), rr = Math.floor((y - quiet) / cell);
    if (c >= 0 && rr >= 0 && c < cells && rr < cells && q.isDark(rr, c)) { const i = (y * size + x) * 4; img[i] = img[i + 1] = img[i + 2] = 0; }
  }
  const code = jsQR(img, size, size, { inversionAttempts: 'dontInvert' });
  ok(code && code.data === link, 'QR 그대로 읽힘');
  r = code && pickLink(code.data);
  ok(r && r.ok && r.room === 'ABCD' && r.server === TUN, '읽은 QR 로 들어갈 방과 서버를 앎');

  console.log('앱 쪽 규칙');
  const inviteSrc = fs.readFileSync(path.join(ROOT, 'client/js/invite.js'), 'utf8');
  const javaSrc = fs.readFileSync(path.join(APP, 'java/com/holdemnight/app/GameUrls.java'), 'utf8');
  const jsTunnel = (inviteSrc.match(/\/(\^\[a-z0-9\][^/]*trycloudflare\\\.com\$)\//) || [])[1];
  const javaTunnel = ((javaSrc.match(/TUNNEL_HOST =\s*Pattern\.compile\("([^"]+)"\)/) || [])[1] || '').replace(/\\\\/g, '\\');
  ok(jsTunnel && jsTunnel === javaTunnel, `터널 주소 규칙이 게임 화면(invite.js)과 앱(GameUrls.java)에서 같음 (${jsTunnel})`);
  const manifest = fs.readFileSync(path.join(APP, 'AndroidManifest.xml'), 'utf8');
  const perms = [...manifest.matchAll(/uses-permission android:name="([^"]+)"/g)].map(m => m[1]).sort();
  ok(JSON.stringify(perms) === JSON.stringify(['android.permission.CAMERA', 'android.permission.INTERNET', 'android.permission.VIBRATE']), '앱 권한은 인터넷·카메라·진동뿐 (마이크·위치 없음): ' + perms.join(', '));
  const act = fs.readFileSync(path.join(APP, 'java/com/holdemnight/app/MainActivity.java'), 'utf8');
  ok(/RESOURCE_VIDEO_CAPTURE/.test(act) && !/RESOURCE_AUDIO_CAPTURE/.test(act), '화면이 요청해도 카메라만 허용 (마이크는 거절)');
  ok(/setWebContentsDebuggingEnabled\(BuildConfig\.DEBUG\)/.test(act), '화면 점검(디버깅)은 시험판에서만');
  const gradle = fs.readFileSync(path.join(ROOT, 'android/app/build.gradle'), 'utf8');
  ok(gradle.includes("'../client/js/invite.js'"), '앱 빌드가 게임의 invite.js 를 그대로 복사해 씀');

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${n - fails}/${n} 통과`);
  process.exit(fails ? 1 : 0);
})();
