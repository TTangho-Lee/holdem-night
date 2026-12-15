// 고정 링크 페이지(GitHub Pages)를 dist/pages 에 묶음. .github/workflows/pages.yml 이 이 폴더를 올림
//   node scripts/build-pages.cjs            → dist/pages
//   node scripts/build-pages.cjs --out 폴더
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
console.log('고정 링크 페이지 →', path.relative(ROOT, OUT));
