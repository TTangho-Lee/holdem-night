// 웹캠 표정 → 아바타 표정 값 (카메라·화면과 무관한 순수 계산이라 node 테스트에서도 그대로 씀)
// MediaPipe 얼굴 인식이 내주는 블렌드셰이프(ARKit 52가지 이름, 0~1) 중 몇 개만 골라 7가지 표정 값으로 줄임
// 서버·다른 사람에게는 이 7개 숫자(정수)만 감. 영상·얼굴 점 좌표는 이 기기 밖으로 나가지 않음
import { OneEuro } from './headtrack-core.js';

// 표정 값 (모두 0~1, brow 만 -1~1)
//  jaw: 입 벌림(턱)   smile: 웃음(입꼬리 올라감)   frown: 입꼬리 내려감   pucker: 입 오므림(뽀뽀·'우')
//  blinkL / blinkR: 눈 감음 (아바타 기준 왼눈·오른눈 = 사람 본인의 왼눈·오른눈)   brow: 눈썹 올림 + / 찡그림 -
export const FACE_KEYS = ['jaw', 'smile', 'frown', 'pucker', 'blinkL', 'blinkR', 'brow'];
export const NEUTRAL_FACE = Object.freeze({ jaw: 0, smile: 0, frown: 0, pucker: 0, blinkL: 0, blinkR: 0, brow: 0 });

const cl = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
// a 이하 0, b 이상 1, 사이는 부드럽게 (값이 작게 나오는 블렌드셰이프를 쓸 만한 크기로 펴 줌)
export const ramp = (v, a, b) => { const u = cl((v - a) / (b - a)); return u * u * (3 - 2 * u); };

// 블렌드셰이프 → 표정 값 (정면 보정 전 원래 크기). bs: { 이름: 점수 }
// MediaPipe 의 Left/Right 는 사람 본인 기준(ARKit 과 같음). 가짜 카메라 영상으로 확인: test/face 참고
export function faceFromBlendshapes(bs) {
  const g = n => bs[n] || 0;
  const avg = (a, b) => (g(a) + g(b)) / 2;
  return {
    jaw: g('jawOpen'),
    smile: avg('mouthSmileLeft', 'mouthSmileRight'),
    frown: avg('mouthFrownLeft', 'mouthFrownRight'),
    pucker: Math.max(g('mouthPucker'), g('mouthFunnel') * 0.8),
    blinkL: g('eyeBlinkLeft'), blinkR: g('eyeBlinkRight'),
    brow: Math.max(g('browInnerUp'), avg('browOuterUpLeft', 'browOuterUpRight')) - avg('browDownLeft', 'browDownRight'),
  };
}

// 값 범위 맞춤: 평소 얼굴(정면 보정 때 잰 값)을 빼고, 이 정도면 '확실히' 그 표정이라고 보는 크기(full)에서 1
// 블렌드셰이프는 사람·조명마다 평소 값이 다름(입이 살짝 벌어진 사람, 웃는 상) → 평소 값 위로 올라간 만큼만 표정으로 봄
const SHAPE = {
  jaw: { full: 0.45, dead: 0.04 }, smile: { full: 0.55, dead: 0.06 }, frown: { full: 0.35, dead: 0.05 }, pucker: { full: 0.55, dead: 0.08 },
  brow: { full: 0.45, dead: 0.06 },
};
// 눈 감음: 블렌드셰이프는 눈을 뜨고 있어도 0.1~0.3, 아래를 보면 0.4 근처까지 오름 → 평소 값 + 0.2 부터 감기 시작, +0.45 에서 다 감음
const BLINK = { from: 0.2, to: 0.45 };

export class FaceMapper {
  constructor({ calib = 1.0 } = {}) {
    this.calib = calib;
    // 입·눈썹: 조금 걸러 떨림을 없애되 말할 때 입 움직임(초당 4~6번)은 따라가게. 눈 깜빡임은 거르지 않음(0.1초짜리라 걸러지면 안 보임)
    this.f = {};
    for (const k of ['jaw', 'smile', 'frown', 'pucker', 'brow']) this.f[k] = new OneEuro({ minCutoff: 2.5, beta: 3, dCutoff: 1 });
    this.reset();
  }
  reset() { for (const k in this.f) this.f[k].reset(); this.samples = []; this.t0 = null; this.base = null; }
  recenter() { this.samples = []; this.t0 = null; this.base = null; }
  // 처음 calib 초 동안 평소 얼굴 값을 모음(중앙값). 그동안에도 값은 내보냄(기본 평소 값으로)
  update(raw, t) {
    if (!this.base) {
      if (this.t0 === null) this.t0 = t;
      this.samples.push(raw);
      if (t - this.t0 >= this.calib && this.samples.length >= 5) {
        const med = k => { const v = this.samples.map(s => s[k]).sort((a, b) => a - b); return v[v.length >> 1]; };
        // 평소 값이 너무 크게 잡히면(보정하는 동안 웃고 있었음) 일부만 뺌: 계속 웃는 사람이 무표정으로 보이지 않게
        this.base = {};
        for (const k of FACE_KEYS) this.base[k] = k === 'brow' ? cl(med(k), -0.15, 0.15) : Math.min(med(k), k.startsWith('blink') ? 0.35 : 0.15);
      }
    }
    const b = this.base || { jaw: 0.02, smile: 0.03, frown: 0.02, pucker: 0.05, blinkL: 0.15, blinkR: 0.15, brow: 0 };
    const out = {};
    for (const k of ['jaw', 'smile', 'frown', 'pucker']) {
      const s = SHAPE[k], v = this.f[k].filter(raw[k], t) - b[k];
      out[k] = ramp(v, s.dead, s.full);
    }
    {
      const v = this.f.brow.filter(raw.brow, t) - b.brow, s = SHAPE.brow;
      out.brow = Math.sign(v) * ramp(Math.abs(v), s.dead, s.full);
    }
    for (const k of ['blinkL', 'blinkR']) out[k] = ramp(raw[k] - b[k], BLINK.from, BLINK.to);
    // 웃음과 찡그린 입꼬리가 같이 크게 나오면 큰 쪽만 (입꼬리가 위아래로 동시에 당겨지는 이상한 얼굴 방지)
    if (out.smile > out.frown) out.frown *= 1 - out.smile; else out.smile *= 1 - out.frown;
    return out;
  }
}

// 네트워크용: 7개 값을 0~100 정수 배열로 (brow 는 -100~100). 약 25바이트
export function packFace(f) { return FACE_KEYS.map(k => Math.round(cl(f[k] || 0, k === 'brow' ? -1 : 0, 1) * 100)); }
export function unpackFace(a) {
  if (!Array.isArray(a) || a.length !== FACE_KEYS.length) return null;
  const o = {};
  FACE_KEYS.forEach((k, i) => { const v = Number(a[i]); o[k] = Number.isFinite(v) ? cl(v / 100, k === 'brow' ? -1 : 0, 1) : 0; });
  return o;
}
// 서버에서 받은 값을 검사·정리 (정수, 범위 안). 이상하면 null
export function cleanFacePacket(a) {
  if (!Array.isArray(a) || a.length !== FACE_KEYS.length) return null;
  return FACE_KEYS.map((k, i) => { const v = Math.round(Number(a[i]) || 0); return Math.max(k === 'brow' ? -100 : 0, Math.min(100, v)); });
}
