// 카메라로 내 캐릭터 만들기 테스트 (카메라 없이): 사진 → 색·머리 길이, 기본 캐릭터 고르기, 서버로 가는 값 검사
// node test/makechar.js
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const { io } = require('socket.io-client');
let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } return false; };

// 그림으로 그린 사람: 회색 배경, 얼굴(피부색 타원), 머리카락(얼굴 위·옆, long 이면 어깨 아래까지), 옷(턱 아래 네모)
function drawPerson({ W = 240, H = 320, skin, hair, top, long, bald }) {
  const data = new Uint8ClampedArray(W * H * 4), mask = new Uint8Array(W * H);
  const cx = 120, cy = 110, rx = 40, ry = 52;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = [128, 128, 128];
    const inFace = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
    const inHair = !bald && !inFace && (((x - cx) / (rx + 14)) ** 2 + ((y - cy + 8) / (ry + 14)) ** 2 <= 1 && y < cy + 10 || (long && Math.abs(x - cx) > 30 && Math.abs(x - cx) < 60 && y >= cy && y < cy + 140));
    if (y > cy + ry + 30 && Math.abs(x - cx) < 90) c = top;
    if (inHair) { c = hair; mask[y * W + x] = 1; }
    if (inFace) c = skin;
    // 약간의 잡음 (같은 색만 있으면 너무 쉬움)
    const n = ((x * 7 + y * 13) % 11) - 5;
    const i = (y * W + x) * 4; data[i] = c[0] + n; data[i + 1] = c[1] + n; data[i + 2] = c[2] + n; data[i + 3] = 255;
  }
  const lm = Array.from({ length: 478 }, () => ({ x: cx / W, y: cy / H }));
  const set = (i, x, y) => { lm[i] = { x: x / W, y: y / H }; };
  set(10, cx, cy - ry); set(152, cx, cy + ry); set(234, cx - rx, cy); set(454, cx + rx, cy);
  set(50, cx - 22, cy + 10); set(280, cx + 22, cy + 10); set(151, cx, cy - 30);
  return { img: { data, width: W, height: H }, lm, mask };
}

(async () => {
  const M = await import('../client/js/makechar-core.js');
  console.log('사진 → 색·머리 길이');
  {
    const p = drawPerson({ skin: [200, 150, 120], hair: [40, 28, 20], top: [40, 140, 90], long: false });
    const r = M.analyzePhoto(p.img, p.lm, p.mask);
    const near = (h, c, d = 14) => { const v = M.rgb(h); return v && Math.hypot(v[0] - c[0], v[1] - c[1], v[2] - c[2]) < d; };
    ok(near(r.skin, [200, 150, 120]), `피부색 ${r.skin}`);
    ok(near(r.hair, [40, 28, 20]), `머리 색 ${r.hair}`);
    ok(near(r.top, [40, 140, 90]), `옷 색 ${r.top}`);
    ok(r.hairLen === 1 && !r.why.length, `짧은 머리 (${r.hairLen})`);
    const l = M.analyzePhoto(drawPerson({ skin: [190, 140, 110], hair: [200, 160, 100], top: [30, 30, 120], long: true }).img, drawPerson({ skin: [190, 140, 110], hair: [200, 160, 100], top: [30, 30, 120], long: true }).lm, drawPerson({ skin: [190, 140, 110], hair: [200, 160, 100], top: [30, 30, 120], long: true }).mask);
    ok(l.hairLen === 2, `어깨 아래까지 내려온 머리는 긴 머리 (${l.hairLen})`);
    const b = drawPerson({ skin: [100, 68, 50], hair: [0, 0, 0], top: [220, 220, 220], bald: true });
    const br = M.analyzePhoto(b.img, b.lm, b.mask);
    ok(br.hairLen === 0 && br.hair === '' && br.why.includes('hair'), '머리카락이 거의 없으면 아주 짧음, 머리 색은 비워 둠');
    const nh = M.analyzePhoto(p.img, p.lm, null);
    ok(nh.hair === '' && nh.why.includes('hair') && nh.skin, '머리카락 판별을 못 켜도 피부·옷 색은 읽음');
    // 옷이 사진 밖(얼굴만 크게)이면 옷 색은 비움
    const crop = drawPerson({ H: 175, skin: [200, 150, 120], hair: [40, 28, 20], top: [40, 140, 90] });
    const cr = M.analyzePhoto(crop.img, crop.lm, crop.mask);
    ok(cr.top === '' && cr.why.includes('top'), '옷이 안 보이면 옷 색은 비우고 이유를 알림');
  }

  console.log('기본 캐릭터 고르기');
  {
    const a = M.rankAvatars({ skin: '#c48f6b', hair: '#281709', top: '', hairLen: 1 });
    ok(M.AVATAR_LOOKS[a[0]].len === 1 && M.AVATAR_LOOKS[a[0]].hair[0] < 60, `짧은 검은·갈색 머리 → ${a[0]}`);
    const b = M.rankAvatars({ skin: '#c89070', hair: '#c8a064', top: '', hairLen: 2 });
    ok(['Female_Adult_04', 'Female_Adult_01'].includes(b[0]), `긴 금발 → ${b[0]}`);
    const c = M.rankAvatars({ skin: '#5a3c2a', hair: '#141010', top: '', hairLen: 0 });
    ok(c[0] === 'Male_Adult_12', `어두운 피부, 아주 짧은 머리 → ${c[0]}`);
    ok(a.length === Object.keys(M.AVATAR_LOOKS).length, '모든 기본 캐릭터가 순서에 들어감 (미리보기에서 넘겨 볼 수 있게)');
  }

  console.log('보내는 값 검사');
  {
    ok(JSON.stringify(M.cleanMade({ s: '#AABBCC', h: 'red', t: '#112233', l: 5, photo: 'data:image/png;base64,xx' })) === '{"s":"#aabbcc","h":"","t":"#112233","l":1}', '색 3개와 머리 길이만 남기고 나머지(사진 등)는 버림');
    ok(M.cleanMade({ h: '#000000' }) === null && M.cleanMade('x') === null, '피부색이 없으면 버림');
  }

  console.log('서버');
  const PORT = 4800 + Math.floor(Math.random() * 400), URL = `http://127.0.0.1:${PORT}`;
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(PORT), HN_OPEN: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  const get = p => new Promise((res, rej) => { const q = http.request({ host: '127.0.0.1', port: PORT, path: p }, r => { r.resume(); r.on('end', () => res(r.statusCode)); }); q.on('error', rej); q.end(); });
  for (let i = 0; i < 100; i++) { try { await get('/'); break; } catch (e) { await sleep(50); } }
  let ip = 0;
  const C = () => { const s = io(URL, { transports: ['websocket'], extraHeaders: { 'x-forwarded-for': '10.7.0.' + (++ip) }, reconnection: false, forceNew: true }); s.onAny((e, d) => { if (e === 'state') s.st = d; }); return s; };
  const A = C(), B = C();
  try {
    await until(() => A.connected && B.connected);
    ok(await get('/vendor/mediapipe/hair_segmenter.tflite') === 200, '머리카락 판별 모델 파일을 이 서버에서 받음 (외부에 요청하지 않음)');
    A.emit('create', { token: '', sb: 5, bb: 10, chips: 1000 }); await until(() => A.st?.code);
    const code = A.st.code;
    B.emit('watch', { code, token: 'makechar_b_xxxxxxxxxxxxxxxxxxxxxx' }); await until(() => B.st?.code === code);
    A.emit('sit', { seat: 2, name: '가', color: '#268e5b', avatar: 'Male_Adult_02', chips: 1000, made: { s: '#C48F6B', h: '#281709', t: '#268e5b', l: 1, photo: 'x'.repeat(5000), extra: { a: 1 } } });
    await until(() => B.st?.seats?.[2]);
    ok(JSON.stringify(B.st.seats[2].made) === '{"s":"#c48f6b","h":"#281709","t":"#268e5b","l":1}', '다른 사람에게는 색 3개와 머리 길이만 감 (사진 같은 다른 값은 버림)');
    B.emit('sit', { seat: 3, name: '나', chips: 1000, made: { s: 'javascript:alert(1)', t: '<b>' } }); await until(() => B.st?.seats?.[3]);
    ok(B.st.seats[3].made === null, '이상한 값이면 만든 캐릭터 없이 앉음');
  } finally { [A, B].forEach(s => s.close()); srv.kill(); }

  console.log(failed ? `\n캐릭터 만들기 테스트 ${failed}개 실패` : '\n캐릭터 만들기 테스트 모두 통과');
  process.exit(failed ? 1 : 0);
})();
