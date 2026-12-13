// 웹캠 고개·눈 방향 → 게임 시야 값으로 바꾸는 계산 (카메라·화면과 무관한 순수 계산이라 node 테스트에서도 그대로 씀)
//   떨림 필터(One Euro) → 정면 보정 → 작은 무감 구간 → 가운데는 천천히·끝으로 갈수록 빠른 곡선 × 배율
// 각도 단위는 모두 라디안. yaw +는 오른쪽(사용자 기준), pitch +는 위.

// One Euro 필터 (Casiez 2012): 가만히 있을 때는 강하게 걸러 떨림을 없애고, 빨리 움직이면 덜 걸러 늦지 않게 따라감
export class OneEuro {
  // vFloor: 이 속도(라디안/초) 아래 움직임은 잡음으로 보고 빨리 따라가지 않음 (카메라 잡음이 '움직임'으로 읽혀 떨림이 새지 않게)
  constructor({ minCutoff = 1.0, beta = 0.5, dCutoff = 1.0, vFloor = 0 } = {}) {
    this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff; this.vFloor = vFloor;
    this.reset();
  }
  reset() { this.x = null; this.dx = 0; this.t = null; }
  static alpha(cutoff, dt) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  filter(x, t) {
    if (this.x === null || this.t === null || !(t > this.t)) { const first = this.x === null; if (first) this.x = x; this.t = t; return this.x; }
    const dt = Math.min(0.5, t - this.t); this.t = t;
    const dx = (x - this.x) / dt;
    this.dx += (dx - this.dx) * OneEuro.alpha(this.dCutoff, dt);
    const cutoff = this.minCutoff + this.beta * Math.max(0, Math.abs(this.dx) - this.vFloor);
    this.x += (x - this.x) * OneEuro.alpha(cutoff, dt);
    return this.x;
  }
}

// 배율: 실제 고개를 이만큼(라디안) 돌리면 시야가 끝까지 돌아감. sens 8 = 실제 약 9도에 게임 끝(약 75도) — "고개 10도 → 캐릭터 80도" 느낌
// (게임 쪽 look.pitch 는 + 가 아래라서 main.js 에서 부호를 바꿔 넣음: 위로 0.55, 아래로 0.45 까지 — 마우스 드래그와 같은 범위)
export const LOOK_LIMITS = { yawMax: 1.3, pitchUp: 0.55, pitchDown: -0.45 };
// 감도 %: 같은 고개 각도에서 시야가 예전 기본(배율 8)의 몇 % 만큼 돌아가나. 곡선이 가속이라 배율은 % 의 1/1.6 제곱으로 줄임
// (배율 7.2 → 고개 3~8도에서 83~86%). 12-13: 너무 확확 돌아간다고 해서 기본 85%
export const SENS_BASE = 8;
export const sensFromPct = pct => SENS_BASE * Math.pow(pct / 100, 1 / 1.6);
export const DEFAULT_SENS_PCT = 85;
export const DEFAULTS = { sens: sensFromPct(DEFAULT_SENS_PCT), dead: 0.02, eyeGain: 1.0 };
// 고개 각도 필터 설정 (잡음 섞은 계산으로 맞춤: 카메라 잡음 0.6도 → 가만히 있을 때 0.09도, 초당 30도로 돌릴 때 늦음 약 1도)
export const HEAD_FILTER = { minCutoff: 0.1, beta: 15, dCutoff: 0.5, vFloor: 0.15 };

// 가운데는 천천히, 끝으로 갈수록 빠르게: f(0)=0, f(1)=1, 시작 기울기 0.35 → 끝 기울기 1.65
export function curve(u) { u = Math.max(0, Math.min(1, u)); return 0.35 * u + 0.65 * u * u; }

// 정면 근처 작은 무감 구간 (부드럽게 이어짐: 무감 구간 밖에서 값이 튀지 않음)
export function deadzone(x, d) { const a = Math.abs(x) - d; return a <= 0 ? 0 : Math.sign(x) * a; }

// 고개 각도(정면 보정 뒤) → 게임 시야 각도
export function mapAxis(x, { sens = DEFAULTS.sens, dead = DEFAULTS.dead, max = 1.3, min = -max, fullAt = 1.3 } = {}) {
  // fullAt: 게임 쪽 기준 끝 각도. 실제로 이만큼/sens 돌리면 끝에 닿음 (위·아래처럼 끝이 비대칭이어도 같은 감도)
  const reach = Math.max(dead + 0.02, fullAt / sens); // 무감 구간까지 쳐서 실제 고개 reach 에 끝 (배율 8: 약 9.3도)
  const v = deadzone(x, dead);
  const out = Math.sign(v) * fullAt * curve(Math.abs(v) / (reach - dead));
  return Math.max(min, Math.min(max, out));
}

// 회전 행렬(열 우선 4x4, MediaPipe facialTransformationMatrixes 형식) → 고개 yaw/pitch/roll
// MediaPipe 얼굴 좌표: x = 얼굴의 왼쪽(화면 오른쪽), y 위, z 카메라 쪽. 영상은 거울 반전이 아님.
// 사용자가 자기 오른쪽으로 고개를 돌리면 얼굴 앞(z)이 카메라에서 볼 때 화면 왼쪽(-x)으로 감.
export function headAnglesFromMatrix(m) {
  // 열 우선: m[0..3] = 1열
  const fx = m[8], fy = m[9], fz = m[10]; // 얼굴 앞 방향(z축)이 카메라 좌표에서 어디를 향하나
  const yaw = Math.atan2(-fx, fz);        // + = 사용자 기준 오른쪽
  const pitch = Math.atan2(fy, Math.hypot(fx, fz)); // + = 위
  const roll = Math.atan2(m[1], m[5]);
  return { yaw, pitch, roll };
}

// 눈동자 방향 (MediaPipe 블렌드셰이프 이름 → 값). 반환: 사용자 기준 오른쪽 +, 위 +, 대략 -1~1
export function eyeFromBlendshapes(bs) {
  const g = n => bs[n] || 0;
  // 오른쪽을 볼 때: 오른눈은 바깥(Out), 왼눈은 안쪽(In)
  const x = ((g('eyeLookOutRight') + g('eyeLookInLeft')) - (g('eyeLookInRight') + g('eyeLookOutLeft'))) / 2;
  const y = ((g('eyeLookUpLeft') + g('eyeLookUpRight')) - (g('eyeLookDownLeft') + g('eyeLookDownRight'))) / 2;
  const blink = (g('eyeBlinkLeft') + g('eyeBlinkRight')) / 2;
  return { x, y, blink };
}

// 정면 보정: 켠 직후 고개가 가만히 있는 0.8초의 평균을 정면으로 삼음 (고개를 조금 기울여 앉아도 그 자세가 정면)
// 예전엔 켠 직후 0.8초를 무조건 평균 → 그 사이 고개가 움직이면 정면이 10도 넘게 어긋나, 배율 8배라 정면을 봐도 시야가 한쪽 끝에 붙어 있었음
// → 최근 0.8초 동안 움직임이 tol(3도) 안일 때만 정면으로 정함. 4초가 지나도 계속 움직이면 그동안의 가운데 값(중앙값)으로
export class Neutral {
  constructor(dur = 0.8, tol = 0.052, maxWait = 4) { this.dur = dur; this.tol = tol; this.maxWait = maxWait; this.reset(); }
  reset() { this.buf = []; this.all = []; this.t0 = null; this.ready = false; this.yaw = 0; this.pitch = 0; }
  // 아직 모으는 중이면 false
  add(a, t) {
    if (this.ready) return true;
    if (this.t0 === null) this.t0 = t;
    this.buf.push({ ...a, t }); this.all.push(a);
    while (this.buf.length > 3 && this.buf[1].t <= t - this.dur) this.buf.shift();
    const b = this.buf, span = t - b[0].t;
    const range = k => Math.max(...b.map(x => x[k])) - Math.min(...b.map(x => x[k]));
    if (b.length >= 3 && span >= this.dur - 1e-9 && range('yaw') <= this.tol && range('pitch') <= this.tol) {
      this.yaw = b.reduce((s, x) => s + x.yaw, 0) / b.length; this.pitch = b.reduce((s, x) => s + x.pitch, 0) / b.length; this.ready = true;
    } else if (t - this.t0 >= this.maxWait && this.all.length >= 3) {
      const med = k => { const v = this.all.map(x => x[k]).sort((x, y) => x - y); return v[v.length >> 1]; };
      this.yaw = med('yaw'); this.pitch = med('pitch'); this.ready = true;
    }
    return this.ready;
  }
}

// 한 번의 인식 결과(raw 각도) → 게임 시야. 상태(필터·정면)를 가짐
export class HeadMapper {
  constructor(opts = {}) {
    this.opt = { ...DEFAULTS, ...opts };
    // 고개: 가만히 있으면 0.1Hz까지 강하게 걸러 떨림 제거(배율 8이라 카메라 잡음 1도가 시야 8도로 커짐), 돌리기 시작하면 바로 덜 걸러 늦지 않게
    this.fy = new OneEuro(HEAD_FILTER);
    this.fp = new OneEuro(HEAD_FILTER);
    this.fex = new OneEuro({ minCutoff: 1.5, beta: 2.0 });
    this.fey = new OneEuro({ minCutoff: 1.5, beta: 2.0 });
    this.neutral = new Neutral(this.opt.calib ?? 0.8);
    this.eyeBuf = []; this.eye0 = null;
  }
  set(opts) { Object.assign(this.opt, opts); }
  recenter() { this.neutral.reset(); this.eyeBuf = []; this.eye0 = null; }
  reset() { this.fy.reset(); this.fp.reset(); this.fex.reset(); this.fey.reset(); this.recenter(); }
  // head: {yaw,pitch} 라디안, eye: {x,y} 또는 null, t: 초. 반환: {yaw,pitch,eyeYaw,eyePitch,calibrating}
  update(head, eye, t) {
    const y = this.fy.filter(head.yaw, t), p = this.fp.filter(head.pitch, t);
    // 정면은 거르기 전 값으로 (느린 필터가 따라오는 중인 값이 정면이 되지 않게)
    // 눈동자 정면: 웹캠은 보통 화면 위에 있어 화면을 볼 때도 눈이 아래(조금 옆)를 향함 → 정면 잡는 동안의 눈 방향(가운데 값)을 정면으로
    if (eye && !this.neutral.ready) { this.eyeBuf.push(eye); if (this.eyeBuf.length > 90) this.eyeBuf.shift(); }
    if (!this.neutral.add({ yaw: head.yaw, pitch: head.pitch }, t)) return { yaw: 0, pitch: 0, eyeYaw: 0, eyePitch: 0, calibrating: true };
    if (!this.eye0) {
      const med = k => { const v = this.eyeBuf.map(e => e[k]).sort((a, b) => a - b); return v.length ? v[v.length >> 1] : 0; };
      this.eye0 = { x: med('x'), y: med('y'), t };
    }
    const s = this.opt.sens, d = this.opt.dead, L = LOOK_LIMITS;
    const yaw = mapAxis(y - this.neutral.yaw, { sens: s, dead: d, max: L.yawMax, fullAt: L.yawMax });
    // 위·아래: 끝이 비대칭(위 0.55, 아래 0.45) → 같은 감도로 (위로 고개 4도 ≈ 아래로 4도)
    const dp = p - this.neutral.pitch;
    const pitch = mapAxis(dp, { sens: s, dead: d, max: L.pitchUp, min: L.pitchDown, fullAt: dp >= 0 ? L.pitchUp : -L.pitchDown });
    let eyeYaw = 0, eyePitch = 0;
    if (eye) {
      const g = this.opt.eyeGain, e0 = this.eye0;
      const ex = this.fex.filter(eye.x, t) - e0.x, ey = this.fey.filter(eye.y, t) - e0.y;
      // 앉은 자리·화면 위치가 바뀌는 것을 따라 정면을 아주 천천히(약 30초) 옮김. 크게 벗어나 있는 동안(무언가를 보는 중)은 그대로
      const k = Math.min(1, Math.max(0, t - e0.t) / 30); e0.t = t;
      if (Math.abs(ex) < 0.25) e0.x += ex * k;
      if (Math.abs(ey) < 0.25) e0.y += ey * k;
      eyeYaw = Math.max(-0.4, Math.min(0.4, ex * 0.5 * g));
      eyePitch = Math.max(-0.3, Math.min(0.3, ey * 0.4 * g));
    }
    return { yaw, pitch, eyeYaw, eyePitch, calibrating: false };
  }
}

// 받는 쪽 보간: 0.1초마다 오는 값을 조금 늦게(delay) 재생하며 사이를 이어 줌 → 고개가 계단식으로 끊기지 않음
export class LookInterp {
  constructor(delay = 0.15, gap = 0.1) { this.delay = delay; this.gap = gap; this.buf = []; }
  push(v, t) {
    const b = this.buf;
    if (b.length && t <= b[b.length - 1].t) t = b[b.length - 1].t + 1e-3;
    // 한동안 안 오다가(고개를 멈췄다가) 다시 오면: 멈춘 값을 보낸 간격(gap)만큼 앞에 다시 넣음
    // → 오래된 값과 새 값 사이를 이으면 새 값으로 거의 순간이동하던 것 방지 (멈춤 → 0.1초에 걸쳐 출발)
    const last = b[b.length - 1];
    if (last && t - last.t > this.gap * 2.5) b.push({ ...last, t: t - this.gap });
    b.push({ ...v, t });
    while (b.length > 4 && b[2].t < t - this.delay - 0.5) b.shift(); // 재생 시각보다 충분히 지난 것만 버림
  }
  // 재생 시각 t - delay 의 값. 버퍼 끝을 지나면 마지막 값에 머묾 (멈춘 고개가 계속 미끄러지지 않게 외삽 안 함)
  sample(t, keys) {
    const b = this.buf; if (!b.length) return null;
    const rt = t - this.delay;
    if (rt <= b[0].t) return pick(b[0], keys);
    for (let i = 1; i < b.length; i++) {
      if (rt <= b[i].t) {
        const a = b[i - 1], c = b[i], u = (rt - a.t) / Math.max(1e-6, c.t - a.t);
        // 두 점 사이를 부드러운 곡선(smoothstep 아님, 선형 + 양옆 점을 쓴 Catmull-Rom)으로
        const p0 = b[i - 2] || a, p3 = b[i + 1] || c;
        const o = {};
        for (const k of keys) o[k] = catmull(p0[k] ?? 0, a[k] ?? 0, c[k] ?? 0, p3[k] ?? 0, u);
        return o;
      }
    }
    return pick(b[b.length - 1], keys);
  }
}
function pick(o, keys) { const r = {}; for (const k of keys) r[k] = o[k] ?? 0; return r; }
function catmull(p0, p1, p2, p3, u) {
  const u2 = u * u, u3 = u2 * u;
  return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
}
