// 앱을 켜자마자 집 서버로 바로 들어가기 시험 (Electron·안드로이드 기기 없이)
// node test/autohome.js
// - 앱에 들어 있는 집 서버: 고정 링크 페이지(board.json)의 알림판 번호 → 못 읽으면 앱을 만들 때 넣은 번호 → 알림판의 지금 서버 주소 (invite.js 의 resolveBuiltinHome)
// - 앱을 만들 때 저장소 변수 HN_BOARD_ID 를 home-config.js 에 넣는 스크립트 (scripts/set-home.cjs) 와 Actions 설정
// - PC 앱(desktop/main.cjs)·안드로이드 앱(MainActivity·시작 화면)이 켜질 때 집 서버로 가고, 꺼져 있으면 알려 주는지
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
let fails = 0, n = 0;
const ok = (c, msg) => { n++; console.log((c ? '  ok  ' : '  FAIL') + ' ' + msg); if (!c) fails++; };
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const H = 'https://ttangho-lee.github.io/holdem-night/';
const ID = '0123456789abcdef0123456789abcdef';
const ID2 = 'fedcba9876543210fedcba9876543210';
const TUN = 'https://happy-tiger.trycloudflare.com';
const gist = url => ({ files: { 'holdem-night.md': { content: `# 홀덤 나잇\n\n<!-- hn-server: ${url} -->\n` } } });
const err = status => Object.assign(new Error(String(status)), { status });

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hn-autohome-'));
  fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
  fs.copyFileSync(path.join(ROOT, 'client/js/invite.js'), path.join(tmp, 'invite.js'));
  const { resolveBuiltinHome } = await import(path.join(tmp, 'invite.js'));

  console.log('앱에 들어 있는 집 서버 → 지금 서버 주소');
  // fake: 주소 → 응답(객체) 또는 던질 오류
  const net = map => async u => { const v = map[u]; if (v === undefined) throw err(404); if (v instanceof Error) throw v; return v; };
  const API = id => `https://api.github.com/gists/${id}`;
  let r = await resolveBuiltinHome('', net({ [H + 'board.json']: { board: ID }, [API(ID)]: gist(TUN) }));
  ok(r.url === TUN, '고정 링크 페이지의 알림판 번호로 지금 서버 주소를 읽음');
  r = await resolveBuiltinHome(ID2, net({ [H + 'board.json']: { board: ID }, [API(ID)]: gist(TUN) }));
  ok(r.url === TUN, '페이지 번호가 앱에 넣은 번호보다 먼저 (저장소 변수를 바꾸면 앱을 다시 안 깔아도 따라감)');
  r = await resolveBuiltinHome(ID2, net({ [API(ID2)]: gist(TUN) }));
  ok(r.url === TUN, '페이지가 없으면 앱을 만들 때 넣은 번호로');
  r = await resolveBuiltinHome(ID2, net({ [H + 'board.json']: err(0), [API(ID2)]: gist(TUN) }));
  ok(r.url === TUN, '페이지를 못 읽어도(인터넷 오류) 앱에 넣은 번호로');
  r = await resolveBuiltinHome('', net({}));
  ok(r.error === 'unset', '어디에도 번호가 없으면 unset (앱은 조용히 이 기기 화면)');
  r = await resolveBuiltinHome('', net({ [H + 'board.json']: err(0) }));
  ok(r.error === 'board', '번호가 없고 페이지도 못 읽으면 board (인터넷 확인 안내)');
  r = await resolveBuiltinHome('not-hex', net({ [H + 'board.json']: { board: 'nope' } }));
  ok(r.error === 'unset', '이상한 번호는 무시');
  r = await resolveBuiltinHome(ID, net({ [API(ID)]: { files: { 'holdem-night.md': { content: '# 비어 있음' } } } }));
  ok(r.error === 'noServer', '알림판에 서버 주소가 없으면 noServer (서버가 꺼져 있어요)');
  r = await resolveBuiltinHome(ID, net({ [API(ID)]: err(0) }));
  ok(r.error === 'board', '알림판을 못 읽으면 board');
  r = await resolveBuiltinHome(ID, net({ [API(ID)]: gist('https://evil.example.com') }));
  ok(r.error === 'noServer', '알림판에 다른 사이트가 적혀 있으면 안 감');
  r = await resolveBuiltinHome(ID, net({ [API(ID)]: gist('http://192.168.0.5:3000') }));
  ok(r.url === 'http://192.168.0.5:3000', '같은 와이파이 주소도 받음');

  console.log('앱을 만들 때 알림판 번호 넣기 (scripts/set-home.cjs)');
  const cfg = path.join(ROOT, 'client/js/home-config.js');
  const orig = fs.readFileSync(cfg, 'utf8');
  ok(/^export const HOME_BOARD = '';$/m.test(orig), '저장소에는 번호를 비워 둠');
  const run = env => { try { execFileSync(process.execPath, [path.join(ROOT, 'scripts/set-home.cjs')], { env: { ...process.env, ...env }, stdio: 'pipe' }); return true; } catch (e) { return false; } };
  try {
    ok(run({ HN_BOARD_ID: ` https://gist.github.com/me/${ID.toUpperCase()}/ ` }) && fs.readFileSync(cfg, 'utf8').includes(`HOME_BOARD = '${ID}';`), '알림판 링크·대문자·공백도 번호로 넣음');
    ok(run({ HN_BOARD_ID: ID2 }) && fs.readFileSync(cfg, 'utf8').includes(`HOME_BOARD = '${ID2}';`), '번호를 다시 넣으면 바뀜');
    ok(!run({ HN_BOARD_ID: "x'; alert(1); '" }) && fs.readFileSync(cfg, 'utf8').includes(`HOME_BOARD = '${ID2}';`), '번호가 아니면 실패하고 파일은 그대로');
    ok(run({ HN_BOARD_ID: '' }) && /^export const HOME_BOARD = '';$/m.test(fs.readFileSync(cfg, 'utf8')), '변수가 없으면 비움');
  } finally { fs.writeFileSync(cfg, orig); }
  for (const wf of ['desktop-app.yml', 'android-app.yml']) {
    const y = read('.github/workflows/' + wf);
    const set = y.indexOf('scripts/set-home.cjs'), build = y.indexOf(wf.startsWith('desktop') ? 'npm run dist:win' : 'assembleDebug');
    ok(set > 0 && set < build && /HN_BOARD_ID: \$\{\{ vars\.HN_BOARD_ID \}\}/.test(y), `${wf}: 만들기 전에 저장소 변수 HN_BOARD_ID 를 앱에 넣음`);
  }
  const yd = read('.github/workflows/desktop-app.yml');
  ok(yd.split('scripts/set-home.cjs').length - 1 === 2, 'PC 앱은 윈도·맥 둘 다');
  ok(read('android/app/build.gradle').includes("'../client/js/home-config.js'"), '안드로이드 빌드가 home-config.js 를 시작 화면에 복사');

  console.log('PC 앱: 켜자마자 집 서버로');
  const main = read('desktop/main.cjs');
  ok(/loadGame\(autoOk\(\) && !startHidden \? '\?go=auto' : ''\)/.test(main), '링크 없이 켜면 이 PC 로비를 ?go=auto 로 엶 (트레이로 조용히 켜졌으면 아님)');
  ok(/const autoOk = \(\) => !settings\.alwaysOn && !boardToken\(\)/.test(main), '이 PC가 상시 서버거나 알림판에 적는 PC면 자기한테 들어가지 않음');
  ok(/t\?\.state === 'ready' && t\.url === url\) \{ setAuto\(''\)/.test(main), '읽은 주소가 이 PC의 인터넷 주소면 이 PC 로비 그대로');
  ok(/AUTO_WAIT_MS = 60000/.test(main) && /downs >= 2/.test(main), '막 켠 서버는 1분까지 다시 보고, 터널이 오류로 두 번 답하면 바로 꺼져 있다고 알림');
  ok(/if \(!win \|\| win\.isDestroyed\(\) \|\| !atLocalLobby\(\)\)/.test(main), '그사이 이 PC에서 방을 만들었으면 끌고 가지 않음');
  ok(/op === 'autoCancel'/.test(main) && /setAuto\('off'\)/.test(main), "'이 PC에서 방 열기'로 그만두기 · 못 들어가면 'off'");
  ok(/HN_NO_AUTO_HOME/.test(read('desktop/scripts/smoke.cjs')), '설치 파일 확인(smoke)은 진짜 집 서버로 넘어가지 않음');
  const page = read('client/js/main.js');
  ok(/import \{ HOME_BOARD \} from '\.\/home-config\.js'/.test(page) && /desk\.home \? await resolveHome\(desk\.home, fetchJson\) : await resolveBuiltinHome\(HOME_BOARD, fetchJson\)/.test(page), '로비는 저장한 집 서버가 있으면 그것, 없으면 앱에 들어 있는 집 서버');
  ok(/집 서버가 꺼져 있어요/.test(page) && /id="autoRetry"/.test(page) && /id="autoStop"/.test(page), "로비에 '집 서버가 꺼져 있어요' · 다시 연결 · 이 PC에서 방 열기");
  ok(read('client/index.html').includes('id="homeAuto"'), '안내 칸이 집 서버 칸 안에 있음');

  console.log('안드로이드 앱: 켜자마자 집 서버로');
  const act = read('android/app/src/main/java/com/holdemnight/app/MainActivity.java');
  ok(/if \(link != null\) openLauncher\(link, null\);[\s\S]{0,260}else web\.loadUrl\(GameUrls\.LAUNCHER_URL \+ "#auto=1"\);/.test(act), '링크 없이 켜면 시작 화면을 #auto=1 로 (공유받은 링크가 있으면 그 링크부터)');
  ok(/openLauncher\(null, GameUrls\.label\(s\), res\.getStatusCode\(\)\)/.test(act), '터널이 오류 화면을 보내면 그 번호를 시작 화면에 알림 (서버가 꺼짐)');
  const L = read('android/app/src/main/assets/launcher/launcher.js');
  ok(/import \{ HOME_BOARD \} from '\.\/home-config\.js'/.test(L) && /let id = saved \|\| PAGES_HOME/.test(L), '저장한 알림판이 없으면 앱에 들어 있는 집 서버(고정 링크 → 넣어 둔 번호)');
  ok(/p\.get\('auto'\) === '1'/.test(L) && /auto && r\.error === 'none'/.test(L), '켜자마자 들어가기, 아무것도 정하지 않았으면 조용히 시작 화면');
  ok(/!code && Date\.now\(\) < a\.until/.test(L), '막 켠 서버(주소를 아직 못 찾음)는 1분 안에서 다시 시도, 터널 오류면 바로 꺼져 있다고');
  ok(/host === lsGet\(BOARD_HOST_KEY\)/.test(L), '알림판으로 들어간 집 서버가 안 열릴 때만 알림판을 다시 봄 (친구 방 링크가 안 열린다고 집 서버로 끌고 가지 않음)');
  const html = read('android/app/src/main/assets/launcher/index.html');
  ok(html.includes('id="autoBox"') && html.includes('id="autoStop"') && html.includes('id="boardName"'), '시작 화면에 연결 중 안내와 그만하기 버튼');
  ok(/function stopAuto\(\) \{ autoGen\+\+/.test(L) && /if \(gen !== autoGen\)/.test(L) && /function tryText\(text, from\) \{\n  stopAuto\(\)/.test(L) && /async function startScan\(\) \{\n  stopAuto\(\)/.test(L), '연결 중에 그만하기·다른 링크·QR 찍기를 누르면 읽는 중이던 자동 연결은 버림');
  ok(/getBooleanExtra\(NO_AUTO, false\)/.test(act) && /'--ez', 'hn_no_auto', 'true'/.test(read('android/scripts/emulator-check.cjs')), '에뮬레이터 확인은 진짜 집 서버로 가지 않고 시작 화면에서');
  ok(/script-src 'self'/.test(html), 'home-config.js 는 앱 안 파일이라 지금 보안 설정 그대로 읽힘');

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${n - fails}/${n} 통과`);
  process.exit(fails ? 1 : 0);
})();
