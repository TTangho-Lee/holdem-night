// 웹캠 표정·눈동자 테스트 (카메라 없이): 블렌드셰이프 → 표정 값, 정면 보정, 네트워크 꾸러미, 서버 전달
// 가짜 카메라 기록(test/fixtures/face-camera.json): 실사 아바타 얼굴을 표정 뼈로 움직인 영상을 실제 인식 코드에 넣어 나온 값
// node test/face.js
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const { io } = require('socket.io-client');
let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } return false; };

(async () => {
  const F = await import('../client/js/face-core.js');
  const H = await import('../client/js/headtrack-core.js');
  const fx = require('./fixtures/face-camera.json');
  const frames = fx.seq.map(r => ({ t: r[0], bs: Object.fromEntries(fx.keys.map((k, i) => [k, r[i + 1]])) }));

  console.log('가짜 카메라 기록으로 표정 읽기');
  {
    const m = new F.FaceMapper(), out = [];
    for (const f of frames) out.push({ t: f.t, f: m.update(F.faceFromBlendshapes(f.bs), f.t) });
    const avg = (a, b, k) => { const s = out.filter(o => o.t >= a && o.t <= b); return s.reduce((x, o) => x + o.f[k], 0) / s.length; };
    const others = (a, b, keep) => Math.max(...F.FACE_KEYS.filter(k => !keep.includes(k)).map(k => Math.abs(avg(a, b, k))));
    ok(others(1, 3.5, []) < 0.05, '평소 얼굴: 모든 표정 0 근처');
    ok(avg(4.5, 5.5, 'jaw') > 0.8 && others(4.5, 5.5, ['jaw', 'smile']) < 0.1, `입 벌림 ${avg(4.5, 5.5, 'jaw').toFixed(2)}`);
    ok(avg(7.5, 8.5, 'smile') > 0.7 && others(7.5, 8.5, ['smile']) < 0.1, `웃음 ${avg(7.5, 8.5, 'smile').toFixed(2)}`);
    ok(avg(10.5, 11.5, 'blinkL') > 0.6 && avg(10.5, 11.5, 'blinkR') > 0.6, `두 눈 감음 ${avg(10.5, 11.5, 'blinkL').toFixed(2)} / ${avg(10.5, 11.5, 'blinkR').toFixed(2)}`);
    ok(avg(13.5, 14.5, 'blinkL') > avg(13.5, 14.5, 'blinkR') + 0.1, `왼눈만 감으면 왼눈 값이 더 큼 (본인 기준 왼쪽 = blinkL): ${avg(13.5, 14.5, 'blinkL').toFixed(2)} > ${avg(13.5, 14.5, 'blinkR').toFixed(2)}`);
    ok(avg(16.5, 17.5, 'brow') > 0.5, `눈썹 올림 ${avg(16.5, 17.5, 'brow').toFixed(2)}`);
    ok(avg(19.5, 20.5, 'pucker') > 0.7 && others(19.5, 20.5, ['pucker']) < 0.1, `입 오므림 ${avg(19.5, 20.5, 'pucker').toFixed(2)}`);
    ok(avg(22.5, 23.5, 'brow') < -0.05, `찡그림(눈썹 내림) ${avg(22.5, 23.5, 'brow').toFixed(2)}`);
    // 말하기: 초당 4.5번 여닫는 턱을 따라감 (가장 큰 값과 가장 작은 값 차이)
    const talk = out.filter(o => o.t >= 34 && o.t <= 38).map(o => o.f.jaw);
    ok(Math.max(...talk) - Math.min(...talk) > 0.5, `말할 때 입이 열렸다 닫힘 (폭 ${(Math.max(...talk) - Math.min(...talk)).toFixed(2)})`);
  }

  console.log('가짜 카메라 기록으로 눈동자 읽기 (고개는 가만히)');
  {
    const hm = new H.HeadMapper(), out = [];
    for (const f of frames) {
      const eye = H.eyeFromBlendshapes(f.bs);
      out.push({ t: f.t, r: hm.update({ yaw: 0, pitch: 0, roll: 0 }, eye.blink > 0.5 ? null : eye, f.t) });
    }
    const avg = (a, b, k) => { const s = out.filter(o => o.t >= a && o.t <= b && !o.r.calibrating); return s.reduce((x, o) => x + o.r[k], 0) / s.length; };
    ok(Math.abs(avg(1, 3.5, 'eyeYaw')) < 0.03 && Math.abs(avg(1, 3.5, 'eyePitch')) < 0.03, `정면을 볼 때 눈동자 0 근처 (카메라가 위에 있어 아래를 보는 눈도 정면으로): ${avg(1, 3.5, 'eyeYaw').toFixed(2)}, ${avg(1, 3.5, 'eyePitch').toFixed(2)}`);
    ok(avg(25.5, 26.5, 'eyeYaw') > 0.2, `본인 기준 오른쪽을 보면 + (${avg(25.5, 26.5, 'eyeYaw').toFixed(2)})`);
    ok(avg(28.5, 29.5, 'eyeYaw') < -0.2, `왼쪽을 보면 - (${avg(28.5, 29.5, 'eyeYaw').toFixed(2)})`);
    ok(avg(31.5, 32.5, 'eyePitch') > 0.05, `위를 보면 + (${avg(31.5, 32.5, 'eyePitch').toFixed(2)})`);
  }

  console.log('정면 보정·떨림');
  {
    // 평소에 입이 조금 벌어진 사람(jawOpen 0.12)도 무표정으로
    const m = new F.FaceMapper(); let o;
    for (let i = 0; i < 30; i++) o = m.update(F.faceFromBlendshapes({ jawOpen: 0.12 + (i % 2) * 0.01, eyeBlinkLeft: 0.2, eyeBlinkRight: 0.2 }), i / 15);
    ok(o.jaw < 0.02 && o.blinkL === 0, '평소 입 벌림·눈 값은 빼고 봄');
    // 보정하는 동안 크게 웃고 있었어도, 나중에 웃으면 웃음으로 보임 (평소 값은 최대 0.15까지만 뺌)
    const m2 = new F.FaceMapper();
    for (let i = 0; i < 20; i++) m2.update(F.faceFromBlendshapes({ mouthSmileLeft: 0.7, mouthSmileRight: 0.7 }), i / 15);
    let s; for (let i = 20; i < 40; i++) s = m2.update(F.faceFromBlendshapes({ mouthSmileLeft: 0.7, mouthSmileRight: 0.7 }), i / 15);
    ok(s.smile > 0.7, `보정 때 웃고 있던 사람도 웃음이 보임 (${s.smile.toFixed(2)})`);
    // 잡음만 있을 때 표정이 떨리지 않음
    const m3 = new F.FaceMapper(); let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    let mx = 0; for (let i = 0; i < 150; i++) { const r = m3.update(F.faceFromBlendshapes({ jawOpen: 0.03 + rnd() * 0.04, mouthSmileLeft: 0.02 + rnd() * 0.04, mouthSmileRight: 0.02 + rnd() * 0.04 }), i / 15); if (i > 20) mx = Math.max(mx, r.jaw, r.smile); }
    ok(mx < 0.05, `카메라 잡음만 있을 때 표정 값 ${mx.toFixed(3)} (0.05 미만)`);
    // 웃음과 입꼬리 내림이 같이 나오면 큰 쪽만
    const m4 = new F.FaceMapper(); let b;
    for (let i = 0; i < 30; i++) b = m4.update(F.faceFromBlendshapes(i < 16 ? {} : { mouthSmileLeft: 0.6, mouthSmileRight: 0.6, mouthFrownLeft: 0.2, mouthFrownRight: 0.2 }), i / 15);
    ok(b.smile > 0.5 && b.frown < 0.2, '웃음과 입꼬리 내림이 함께면 큰 쪽(웃음)만');
  }

  console.log('네트워크 꾸러미');
  {
    const a = F.packFace({ jaw: 0.5, smile: 1.2, frown: -1, pucker: 0.333, blinkL: 1, blinkR: 0, brow: -0.7 });
    ok(JSON.stringify(a) === '[50,100,0,33,100,0,-70]', '7개 정수, 범위 안으로 ' + JSON.stringify(a));
    ok(JSON.stringify({ f: a }).length < 40, `한 번에 ${JSON.stringify({ f: a }).length}바이트`);
    const u = F.unpackFace([50, 999, 'x', -5, 100, 0, -300]);
    ok(u.jaw === 0.5 && u.smile === 1 && u.frown === 0 && u.pucker === 0 && u.brow === -1, '받은 값도 범위 안으로');
    ok(F.unpackFace([1, 2]) === null && F.unpackFace('abc') === null, '모양이 틀리면 버림');
    ok(JSON.stringify(F.cleanFacePacket([1.4, 200, -3, 0, 0, 0, -150])) === '[1,100,0,0,0,0,-100]', '정리');
  }

  console.log('서버 전달');
  const PORT = 4400 + Math.floor(Math.random() * 400), URL = `http://127.0.0.1:${PORT}`;
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(PORT), HN_OPEN: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  const get = p => new Promise((res, rej) => { const q = http.request({ host: '127.0.0.1', port: PORT, path: p }, r => { r.resume(); r.on('end', res); }); q.on('error', rej); q.end(); });
  for (let i = 0; i < 100; i++) { try { await get('/'); break; } catch (e) { await sleep(50); } }
  let ip = 0;
  const C = () => { const s = io(URL, { transports: ['websocket'], extraHeaders: { 'x-forwarded-for': '10.8.0.' + (++ip) }, reconnection: false, forceNew: true }); s.faces = []; s.on('face', d => s.faces.push(d)); s.onAny((e, d) => { if (e === 'state') s.st = d; }); return s; };
  const A = C(), B = C(), W = C();
  try {
    await until(() => A.connected && B.connected && W.connected);
    A.emit('create', { token: 'facetest_a_xxxxxxxxxxxxxxxxxxxxxx', sb: 5, bb: 10, chips: 1000 });
    await until(() => A.st?.code); const code = A.st.code;
    A.emit('sit', { seat: 0, name: '가', color: '#3a6ea5', chips: 1000 });
    B.emit('watch', { code, token: 'facetest_b_xxxxxxxxxxxxxxxxxxxxxx' }); await until(() => B.st?.code === code);
    W.emit('watch', { code, token: 'facetest_w_xxxxxxxxxxxxxxxxxxxxxx' }); await until(() => W.st?.code === code);
    await until(() => A.st?.seats?.[0]);
    A.emit('face', { f: [50, 20, 0, 0, 100, 0, -40] }); await until(() => B.faces.length > 0);
    ok(B.faces[0] && B.faces[0].seat === 0 && JSON.stringify(B.faces[0].f) === '[50,20,0,0,100,0,-40]', '앉은 사람의 표정이 같은 방 사람에게 감 (자리 번호 + 7개 숫자만)');
    ok(A.faces.length === 0, '보낸 사람에게는 다시 오지 않음');
    W.emit('face', { f: [100, 0, 0, 0, 0, 0, 0] }); await sleep(200);
    ok(!B.faces.some(d => d.seat !== 0), '자리에 앉지 않은 사람(관전자)의 표정은 전달 안 함');
    const n0 = B.faces.length; for (let i = 0; i < 10; i++) A.emit('face', { f: [i, 0, 0, 0, 0, 0, 0] }); await sleep(300);
    ok(B.faces.length - n0 <= 2, `0.05초 안에 몰아 보내면 버림 (10개 중 ${B.faces.length - n0}개 전달)`);
    await sleep(100);
    A.emit('face', { f: [999, -5, 'x', 0, 0, 0, 500, 1] }); A.emit('face', { f: 'aaaa' }); await sleep(200);
    ok(!B.faces.some(d => d.f && (d.f.length !== 7)), '모양이 틀린 값은 버림');
    await sleep(100); A.emit('face', { f: [999, -5, 'x', 0, 0, 0, 500] }); await until(() => B.faces.some(d => d.f && d.f[0] === 100));
    ok(B.faces.some(d => d.f && JSON.stringify(d.f) === '[100,0,0,0,0,0,100]'), '범위를 넘는 값은 서버에서 잘라 냄');
    A.emit('face', { f: null }); await until(() => B.faces.some(d => d.f === null));
    ok(B.faces.filter(d => d.f === null).length === 1, '표정 끄기(null)는 받는 쪽이 평소 얼굴로 돌아가게 전달');
    for (let i = 0; i < 5; i++) A.emit('face', { f: null }); await sleep(200);
    ok(B.faces.filter(d => d.f === null).length === 1, '이미 끈 뒤에 또 보내는 끄기는 전달 안 함 (도배 방지)');
  } finally {
    [A, B, W].forEach(s => s.close()); srv.kill();
  }

  console.log(failed ? `\n표정 테스트 ${failed}개 실패` : '\n표정 테스트 모두 통과');
  process.exit(failed ? 1 : 0);
})();
