// 설치 파일을 만들기 전에 앱 버전을 한 곳에서 바꿈 (Releases 에 올릴 때 GitHub Actions 가 부름)
//   node scripts/set-version.cjs 1.0.7
// 바꾸는 곳: package.json(PC 앱·서버), package-lock.json, client/js/version.js(게임 화면).
// 안드로이드 앱은 android/app/build.gradle 이 package.json 의 버전을 그대로 읽음 (versionName, versionCode).
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const v = process.argv[2];
if (!/^\d{1,3}\.\d{1,2}\.\d{1,4}$/.test(v || '')) {
  console.error('버전은 1.0.7 처럼 숫자 세 개여야 해요: ' + v);
  process.exit(1);
}

function editJson(file, fn) {
  const p = path.join(ROOT, file);
  const j = JSON.parse(fs.readFileSync(p, 'utf8'));
  fn(j);
  fs.writeFileSync(p, JSON.stringify(j, null, 2) + '\n');
}

editJson('package.json', j => { j.version = v; });
editJson('package-lock.json', j => {
  j.version = v;
  if (j.packages && j.packages['']) j.packages[''].version = v;
});

const vf = path.join(ROOT, 'client/js/version.js');
const src = fs.readFileSync(vf, 'utf8');
const out = src.replace(/APP_VERSION = '[^']*'/, `APP_VERSION = '${v}'`);
if (out === src && !src.includes(`APP_VERSION = '${v}'`)) {
  console.error('client/js/version.js 에서 APP_VERSION 을 못 찾았어요');
  process.exit(1);
}
fs.writeFileSync(vf, out);

console.log('앱 버전: ' + v);
