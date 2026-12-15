// 고정 링크 페이지(GitHub Pages)를 dist/pages 에 묶음. .github/workflows/pages.yml 이 이 폴더를 올림
//   node scripts/build-pages.cjs            → dist/pages
//   node scripts/build-pages.cjs --out 폴더
//   HN_BOARD_ID=<알림판 번호> node scripts/build-pages.cjs   → board.json 에 알림판 번호를 넣음
//     (GitHub 에서는 저장소 변수 HN_BOARD_ID. 없으면 pages/board.json 이 있으면 그것을 씀)
// pages/ 의 파일 + 카톡 미리보기 그림. pages/invite.js·icon-192.png 는 게임 화면 것(client/)을 그대로 복사해 둔 것
// (폴더만으로도 열어 볼 수 있게 저장소에 같이 둠). 이 스크립트가 다시 복사하고, test/pages.js 가 같은지 확인
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const i = process.argv.indexOf('--out');
const OUT = path.resolve(ROOT, i > 0 ? process.argv[i + 1] : 'dist/pages');

// 앱과 같은 주소 규칙·아이콘을 pages/ 에도 맞춰 둠
fs.copyFileSync(path.join(ROOT, 'client/js/invite.js'), path.join(ROOT, 'pages/invite.js'));
fs.copyFileSync(path.join(ROOT, 'client/icons/icon-192.png'), path.join(ROOT, 'pages/icon-192.png'));
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(path.join(ROOT, 'pages'))) fs.copyFileSync(path.join(ROOT, 'pages', f), path.join(OUT, f));
fs.copyFileSync(path.join(ROOT, 'client/og.png'), path.join(OUT, 'og.png'));
fs.writeFileSync(path.join(OUT, '.nojekyll'), ''); // GitHub Pages 가 파일을 그대로 내보내게
// 번호 없는 고정 링크가 읽을 알림판 번호
const id = String(process.env.HN_BOARD_ID || '').trim().toLowerCase().replace(/^https:\/\/gist\.github\.com\/(?:[\w-]+\/)?/, '').replace(/\/$/, '');
if (id) {
  if (!/^[0-9a-f]{20,40}$/.test(id)) { console.error('HN_BOARD_ID 가 알림판 번호(16진수 20~40자리)나 알림판 링크가 아니에요'); process.exit(1); }
  fs.writeFileSync(path.join(OUT, 'board.json'), JSON.stringify({ board: id }) + '\n');
  console.log('알림판 번호를 board.json 에 넣었어요');
} else if (!fs.existsSync(path.join(OUT, 'board.json'))) {
  console.log('알림판 번호가 없어요: 고정 링크를 열면 "아직 집 서버와 연결되지 않았어요"가 나와요 (저장소 변수 HN_BOARD_ID)');
}
console.log('고정 링크 페이지 →', path.relative(ROOT, OUT));
