// 웹캠 시선 추적 계산 테스트 (카메라 없이): 떨림 필터, 곡선·무감 구간·배율, 정면 보정, 고개 각도 읽기, 받는 쪽 보간
// node test/headtrack.js
let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };
const D = Math.PI / 180;
// 재현 가능한 잡음 (가우스 근사)
let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const noise = s => (rnd() + rnd() + rnd() + rnd() - 2) * s * 1.73;
const std = a => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };

(async () => {
  const H = await import('../client/js/headtrack-core.js');
  const { OneEuro, curve, deadzone, mapAxis, headAnglesFromMatrix, eyeFromBlendshapes, Neutral, HeadMapper, LookInterp, LOOK_LIMITS, HEAD_FILTER } = H;

  console.log('떨림 필터 (One Euro)');
  {
    const f = new OneEuro(HEAD_FILTER), raw = [], out = [];
    for (let i = 0; i < 300; i++) { const x = 0.1 + noise(0.6 * D); raw.push(x); out.push(f.filter(x, i / 15)); }
    const r = std(raw.slice(30)), o = std(out.slice(30));
    ok(o < r / 4, `가만히 있을 때 떨림이 1/4 아래로 줄어듦 (${(r / D).toFixed(2)}° → ${(o / D).toFixed(2)}°)`);
    // 빠르게 돌릴 때(초당 60도) 늦게 따라오는 정도
    const g = new OneEuro(HEAD_FILTER); let lag = 0;
    for (let i = 0; i < 60; i++) { const t = i / 15, x = 60 * D * t; const y = g.filter(x, t); if (i > 20) lag = Math.max(lag, x - y); }
    ok(lag < 6 * D, `초당 60도로 돌릴 때 늦어지는 각도 ${(lag / D).toFixed(1)}° (6° 미만 = 0.1초 미만)`);
    const h = new OneEuro(); ok(h.filter(1, 0) === 1 && h.filter(1, 0) === 1, '첫 값과 같은 시각 값은 그대로');
  }

  console.log('곡선·무감 구간·배율');
  {
    ok(curve(0) === 0 && Math.abs(curve(1) - 1) < 1e-12 && curve(2) === 1 && curve(-1) === 0, '곡선 0→0, 1→1, 범위 밖은 끝값');
    let mono = true; for (let u = 0; u < 1; u += 0.01) if (curve(u + 0.01) < curve(u)) mono = false;
    ok(mono, '곡선은 계속 증가');
    const s0 = (curve(0.05) - curve(0)) / 0.05, s1 = (curve(1) - curve(0.95)) / 0.05;
    ok(s1 > s0 * 3, `가운데는 천천히, 끝은 빠르게 (기울기 ${s0.toFixed(2)} → ${s1.toFixed(2)})`);
    ok(deadzone(0.01, 0.02) === 0 && deadzone(-0.019, 0.02) === 0, '무감 구간 안은 0');
    ok(Math.abs(deadzone(0.03, 0.02) - 0.01) < 1e-12 && Math.abs(deadzone(-0.03, 0.02) + 0.01) < 1e-12, '무감 구간 밖은 끊김 없이 이어짐');
    ok(mapAxis(1 * D) === 0, '정면 근처(1도)는 시야가 안 움직임');
    const m10 = mapAxis(10 * D, { sens: 8 });
    ok(Math.abs(m10 - 1.3) < 1e-9, `배율 8: 실제 10도 → 게임 ${(m10 / D).toFixed(0)}도 (끝)`);
    const m5 = mapAxis(5 * D, { sens: 8 });
    ok(m5 > 20 * D && m5 < 45 * D, `배율 8: 실제 5도 → 게임 ${(m5 / D).toFixed(0)}도`);
    ok(Math.abs(mapAxis(-6 * D) + mapAxis(6 * D)) < 1e-12, '좌우 대칭');
    ok(mapAxis(5 * D, { sens: 4 }) < mapAxis(5 * D, { sens: 12 }), '배율을 올리면 같은 고개에 더 많이 돌아감');
    let prev = -Infinity, cont = true;
    for (let a = -15; a <= 15; a += 0.05) { const v = mapAxis(a * D); if (v < prev - 1e-12 || v - prev > 0.03 && prev > -Infinity) cont = false; prev = v; }
    ok(cont, '고개를 조금씩 돌리면 시야도 튀지 않고 조금씩');
  }

  console.log('고개 각도 읽기 (MediaPipe 회전 행렬)');
  {
    // 열 우선 4x4. 얼굴 앞(z)이 카메라 쪽. 사용자가 자기 오른쪽으로 돌리면 얼굴 앞이 카메라에서 볼 때 -x 쪽
    const rotY = a => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, -40, 1]; };
    const rotX = a => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, -40, 1]; };
    const r = headAnglesFromMatrix(rotY(-12 * D));
    ok(Math.abs(r.yaw - 12 * D) < 1e-9 && Math.abs(r.pitch) < 1e-9, `오른쪽 12도 → yaw ${(r.yaw / D).toFixed(1)}`);
    const u = headAnglesFromMatrix(rotX(-8 * D));
    ok(Math.abs(u.pitch - 8 * D) < 1e-9 && Math.abs(u.yaw) < 1e-9, `위 8도 → pitch ${(u.pitch / D).toFixed(1)}`);
    const e = eyeFromBlendshapes({ eyeLookOutRight: 0.6, eyeLookInLeft: 0.6, eyeLookUpLeft: 0.2, eyeLookUpRight: 0.2 });
    ok(e.x > 0.5 && e.y > 0.1, '눈동자: 오른쪽·위를 보면 x·y 가 +');
    ok(eyeFromBlendshapes({ eyeLookInRight: 0.5, eyeLookOutLeft: 0.5 }).x < 0, '눈동자: 왼쪽을 보면 x 가 -');
  }

  console.log('정면 보정과 전체 흐름');
  {
    const n = new Neutral(0.8);
    let t = 0, early = false; for (; t < 0.75; t += 1 / 15) early = early || n.add({ yaw: 0.2, pitch: -0.1 }, t);
    let done = false; for (; t < 1.0; t += 1 / 15) done = n.add({ yaw: 0.2, pitch: -0.1 }, t);
    ok(!early && done && Math.abs(n.yaw - 0.2) < 1e-9 && Math.abs(n.pitch + 0.1) < 1e-9, '정면 보정: 0.8초 모은 평균을 정면으로');
  }
  {
    const m = new HeadMapper();
    let calibF = 0, last = null;
    // 고개를 오른쪽으로 7도·아래로 5도 숙인 채 앉아 있음 → 그 자세가 정면
    for (let i = 0; i < 30; i++) { last = m.update({ yaw: 7 * D + noise(0.4 * D), pitch: -5 * D + noise(0.4 * D) }, null, i / 15); if (last.calibrating) calibF++; }
    ok(calibF >= 11 && calibF <= 14, `켠 뒤 약 0.8초 동안 정면 맞추기 (${calibF}회)`);
    ok(Math.abs(last.yaw) < 0.03 && Math.abs(last.pitch) < 0.03, `기운 자세가 정면이 됨 (yaw ${(last.yaw / D).toFixed(1)}°, pitch ${(last.pitch / D).toFixed(1)}°)`);
    // 가만히 있을 때 게임 시야가 떨리지 않음 (카메라 잡음 0.4도)
    const ys = []; for (let i = 30; i < 150; i++) ys.push(m.update({ yaw: 7 * D + noise(0.4 * D), pitch: -5 * D + noise(0.4 * D) }, null, i / 15).yaw);
    ok(std(ys) < 0.5 * D, `가만히 있을 때 시야 떨림 ${(std(ys) / D).toFixed(2)}° (0.5° 미만)`);
    // 오른쪽으로 5도 돌린 채 가만히 (배율 때문에 잡음이 가장 크게 보이는 자세)
    const gs = []; for (let i = 150; i < 180; i++) m.update({ yaw: 12 * D + noise(0.6 * D), pitch: -5 * D + noise(0.6 * D) }, null, i / 15);
    for (let i = 180; i < 300; i++) gs.push(m.update({ yaw: 12 * D + noise(0.6 * D), pitch: -5 * D + noise(0.6 * D) }, null, i / 15).yaw);
    // 배율이 8배라 카메라 잡음이 조금은 보임: 프레임마다 떨리는 정도(눈에 띄는 흔들림)는 작게, 몇 초에 걸친 느린 흐름은 1.5도 안으로
    const shake = gs.slice(1).reduce((a, x, i) => a + Math.abs(x - gs[i]), 0) / (gs.length - 1);
    ok(shake < 0.3 * D, `고개를 돌린 채 가만히 있을 때 프레임마다 흔들림 ${(shake / D).toFixed(2)}° (카메라 잡음 0.6°, 0.3° 미만)`);
    ok(std(gs) < 1.5 * D, `고개를 돌린 채 가만히 있을 때 느린 흐름 ${(std(gs) / D).toFixed(2)}° (1.5° 미만)`);
    for (let i = 300; i < 330; i++) m.update({ yaw: 7 * D, pitch: -5 * D }, null, i / 15);
    // 오른쪽으로 8도 더 돌림 → 0.3초 안에 목표의 90%
    let tReach = null; const target = mapAxis(8 * D);
    for (let i = 330; i < 380; i++) { const t = i / 15; const r = m.update({ yaw: 15 * D + noise(0.4 * D), pitch: -5 * D }, null, t); if (tReach === null && r.yaw > target * 0.9) tReach = t - 330 / 15; }
    ok(tReach !== null && tReach < 0.35, `고개를 돌리면 ${tReach?.toFixed(2)}초 만에 따라옴`);
    m.recenter(); let r2; for (let i = 400; i < 420; i++) r2 = m.update({ yaw: 15 * D, pitch: -5 * D }, null, i / 15);
    ok(Math.abs(r2.yaw) < 0.03, '정면 다시 맞추기: 지금 자세가 새 정면');
    m.set({ sens: 4 }); const r3 = m.update({ yaw: 20 * D, pitch: -5 * D }, null, 430 / 15);
    ok(r3.yaw > 0 && Math.abs(r3.pitch) <= LOOK_LIMITS.pitchUp, '배율 바꾸기와 범위 제한');
    let maxE = 0; for (let i = 0; i < 30; i++) { const r = m.update({ yaw: 15 * D, pitch: -5 * D }, { x: 3, y: -3 }, 29 + i / 15); maxE = Math.max(maxE, Math.abs(r.eyeYaw), Math.abs(r.eyePitch)); }
    ok(maxE <= 0.4 + 1e-9, '눈동자 각도는 작게 제한 (0.4 라디안 이하)');
  }

  console.log('받는 쪽 보간 (0.1초마다 오는 고개 값)');
  {
    const L = new LookInterp(0.15, 0.1);
    // 초당 1 라디안으로 돌리는 사람의 값이 0.1초마다(조금씩 늦거나 빨리) 도착
    const arr = []; for (let i = 0; i <= 30; i++) arr.push({ v: { yaw: i * 0.1, pitch: 0, eyeYaw: 0, eyePitch: 0 }, at: i * 0.1 + (i % 3 === 1 ? 0.03 : 0) });
    const vs = []; let prev = null;
    for (let t = 0; t < 2.6; t += 1 / 60) {
      while (arr.length && arr[0].at <= t) { const a = arr.shift(); L.push(a.v, a.at); }
      const v = L.sample(t, ['yaw']).yaw; if (prev !== null && t > 0.5) vs.push((v - prev) * 60); prev = v;
    }
    const mx = Math.max(...vs), mn = Math.min(...vs);
    ok(mn > 0.4 && mx < 1.8, `0.03초씩 들쭉날쭉 와도 화면 프레임마다 고르게 움직임 (속도 ${mn.toFixed(2)}~${mx.toFixed(2)}, 받는 대로 바로 넣으면 0~6)`);
    // 멈췄다가 2초 뒤 다시 움직임 → 새 값으로 순간이동하지 않음
    const M = new LookInterp(0.15, 0.1);
    M.push({ yaw: 0 }, 0); M.push({ yaw: 0.2 }, 0.1);
    const before = M.sample(2.2, ['yaw']).yaw;
    M.push({ yaw: 0.5 }, 2.3);
    const after = M.sample(2.31, ['yaw']).yaw;
    ok(Math.abs(before - 0.2) < 1e-9 && Math.abs(after - 0.2) < 0.02, `멈춘 뒤 다시 출발할 때 튀지 않음 (${before.toFixed(2)} → ${after.toFixed(2)})`);
    ok(Math.abs(M.sample(5, ['yaw']).yaw - 0.5) < 1e-9, '마지막 값에 머묾 (더 미끄러지지 않음)');
    ok(new LookInterp().sample(1, ['yaw']) === null, '받은 값이 없으면 건드리지 않음');
  }

  console.log(failed ? `\n실패 ${failed}개` : '\n시선 추적 계산 테스트 모두 통과');
  process.exit(failed ? 1 : 0);
})();
