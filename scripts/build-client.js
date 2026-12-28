// 게임 화면을 서버 없이 따로 쓸 수 있는 폴더로 묶음 (Electron·Capacitor 앱에 넣을 용도)
//   npm run build:client                                  → dist/client (서버 주소 비움: 앱이 실행 중에 정함)
//   npm run build:client -- --server https://방장주소     → 그 서버에 접속하는 화면
//   npm run build:client -- --out 다른폴더
// 웹으로 할 때는 빌드가 필요 없음 (npm start 하면 서버가 client/ 를 그대로 보내 줌)
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'client');
const THREE = path.join(ROOT, 'node_modules/three');
const SOCKET_IO = path.join(ROOT, 'node_modules/socket.io/client-dist');

function arg(name) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : undefined;
}
const OUT = path.resolve(ROOT, arg('out') || 'dist/client');
let server = arg('server') || '';
if (server) {
  let u;
  try { u = new URL(server); } catch (e) { u = null; }
  if (!u || !/^https?:$/.test(u.protocol)) { console.error('--server 는 http:// 또는 https:// 주소여야 해요: ' + server); process.exit(1); }
  server = u.origin;
}
if (path.relative(ROOT, OUT).startsWith('..') || OUT === ROOT || OUT === SRC) { console.error('--out 은 프로젝트 안의 새 폴더여야 해요'); process.exit(1); }

function copy(from, to) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); }

// three.js 에서 화면이 실제로 쓰는 파일만 복사 (examples/jsm 전체는 11MB)
// 'three/addons/...' 를 쓰는 화면 파일에서 시작해 상대 경로 import 를 따라감
const IMPORT_RE = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g; // 필요할 때 받는 import('...') 도
function importsOf(file) {
  const out = [];
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(IMPORT_RE)) out.push(m[1] || m[2] || m[3]);
  return out;
}
function collectThree() {
  const files = new Set(['build/three.module.js']);
  const queue = ['build/three.module.js'];
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []);
  for (const f of walk(path.join(SRC, 'js'))) {
    for (const spec of importsOf(f)) {
      if (spec.startsWith('three/addons/')) { const rel = 'examples/jsm/' + spec.slice('three/addons/'.length); if (!files.has(rel)) { files.add(rel); queue.push(rel); } }
    }
  }
  while (queue.length) {
    const rel = queue.pop();
    for (const spec of importsOf(path.join(THREE, rel))) {
      if (!spec.startsWith('.')) continue; // 'three' 는 importmap 으로 build/three.module.js
      const next = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
      if (!files.has(next)) { files.add(next); queue.push(next); }
    }
  }
  return [...files].sort();
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(SRC, OUT, { recursive: true, filter: f => !f.endsWith('.slim') }); // 줄인 모양 파일은 서버가 보내 줄 때만 씀
const threeFiles = collectThree();
for (const rel of threeFiles) copy(path.join(THREE, rel), path.join(OUT, 'vendor/three', rel));
copy(path.join(THREE, 'LICENSE'), path.join(OUT, 'vendor/three/LICENSE'));
copy(path.join(SOCKET_IO, 'socket.io.min.js'), path.join(OUT, 'vendor/socket.io/socket.io.min.js'));
// 웹캠 시선 추적(시험판)의 얼굴 인식: 작업자 스레드용 묶음 + wasm (모델 파일은 client/vendor/mediapipe 에 있어 위에서 이미 복사됨)
const MP = path.join(ROOT, 'node_modules/@mediapipe/tasks-vision');
for (const f of ['vision_bundle.mjs', 'wasm/vision_wasm_module_internal.js', 'wasm/vision_wasm_module_internal.wasm', 'LICENSE']) copy(path.join(MP, f), path.join(OUT, 'vendor/mediapipe', f));
fs.writeFileSync(path.join(OUT, 'server-config.js'),
  `// npm run build:client 이 만든 파일. 비어 있으면 앱이 window.HN_SERVER_URL 을 먼저 정해야 함\nwindow.HN_SERVER_URL = window.HN_SERVER_URL || ${JSON.stringify(server)};\n`);

console.log(`화면 묶음: ${path.relative(ROOT, OUT)}  (three.js 파일 ${threeFiles.length}개, 서버 주소: ${server || '앱이 정함'})`);
