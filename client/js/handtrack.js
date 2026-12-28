// 딜러 두 손의 일정표: "몇 초에 손끝이 어디에, 어떤 손 모양으로" 를 미리 적어 두면 그 사이를 끊김 없이 이어 감.
// (예전: 동작마다 쉬는 자리에서 나갔다가 쉬는 자리로 돌아왔고 지점마다 멈췄다 가서, 딜러 손이 툭툭 끊기고 초속 4~5m 로 튀었음)
// 지점(key): { t 절대 시각(초, 게임 시계), p 손끝 자리(세계 좌표), pose 손 모양(character.js TOUCH), roll, pitch 손목 더하기, v 지나갈 때 속도(없으면 멈춤), hop 오는 길에 들어 올리는 높이(없으면 거리에 맞춰), look 이때 보는 방향(라디안) }
const ease = x => { x = Math.min(1, Math.max(0, x)); return x * x * x * (x * (6 * x - 15) + 10); };
const HOME = 0.5; // 쉬는 자리로 돌아가거나 나가는 데 걸리는 시간
const P = q => (typeof q.p === 'function' ? q.p() : q.p); // 덱처럼 움직이는 것을 집을 때는 자리를 그때그때 계산
const ZERO = { x: 0, y: 0, z: 0 };
export class HandTrack {
  constructor() { this.k = { r: [], l: [] }; }
  clear() { this.k = { r: [], l: [] }; }
  // 이 손이 지금부터 lead 초 안에 할 일이 있는지
  busy(t, lead = 0.2, hand = 'r') { return this.k[hand].some(q => q.t > t - 0.12 && q.t < t + lead); }
  add(hand, now, keys) {
    const L = this.k[hand], t0 = keys[0].t, t1 = keys[keys.length - 1].t;
    // 겹치는 시간의 먼저 일정은 새 일정으로 바꿈
    const keep = L.filter(q => q.t > now - 3 && (q.t < t0 - 0.02 || q.t > t1 + 0.02));
    keys.forEach(q => { if (typeof q.p !== 'function') q.p = q.p.clone(); q.from = now; });
    this.k[hand] = [...keep, ...keys].sort((a, b) => a.t - b.t);
  }
  // t 때의 손: null(쉬는 자리) 또는 { p, w 0 쉬는 자리~1, a, b 앞뒤 지점, m 섞는 정도 }
  at(hand, t) {
    const L = this.k[hand]; if (!L.length) return null;
    let i = -1; while (i + 1 < L.length && L[i + 1].t <= t) i++;
    const a = L[i], b = L[i + 1];
    if (!a && !b) return null;
    if (!a) { // 쉬는 자리 → 첫 지점
      const D = Math.min(b.lead ?? HOME, Math.max(0.16, b.t - b.from)), x = (t - (b.t - D)) / D; if (x <= 0) return null;
      return { p: P(b).clone(), w: ease(x), a: b, b, m: 0 };
    }
    if (!b) { const x = (t - a.t - (a.stay || 0)) / HOME; return x >= 1 ? null : { p: P(a).clone(), w: 1 - ease(x), a, b: a, m: 0 }; }
    const pa = P(a), pb = P(b), gap = b.t - a.t, d = pa.distanceTo(pb);
    if (gap > HOME * 2 + 0.15 + (a.stay || 0)) { // 사이가 길면 쉬었다 감
      const x = (t - a.t - (a.stay || 0)) / HOME, y = (t - (b.t - HOME)) / HOME;
      if (x < 1) return { p: pa.clone(), w: 1 - ease(x), a, b: a, m: 0 };
      return y <= 0 ? null : { p: pb.clone(), w: ease(y), a: b, b, m: 0 };
    }
    // 지점 → 지점: 처음과 끝의 속도를 맞춘 5차 곡선. 여유가 많으면 기다렸다가 감
    const need = a.v || b.v ? gap : Math.min(gap, 0.22 + d * 0.9), t0 = b.t - need, s = Math.min(1, Math.max(0, (t - t0) / need));
    const s2 = s * s, s3 = s2 * s, h01 = s3 * (10 - 15 * s + 6 * s2), h10 = s - s3 * (6 - 8 * s + 3 * s2), h11 = s3 * (-4 + 7 * s - 3 * s2), va = a.v || ZERO, vb = b.v || ZERO, p = pa.clone();
    for (const c of ['x', 'y', 'z']) p[c] = pa[c] + (pb[c] - pa[c]) * h01 + va[c] * need * h10 + vb[c] * need * h11;
    const hop = b.hop ?? (d > 0.05 ? Math.min(0.06, d * 0.3) : 0); p.y += hop * 16 * s2 * (1 - s) * (1 - s);
    return { p, w: 1, a, b, m: ease(s) };
  }
}
