// 걸음 계획: 발자국(어디에·언제 딛는지)을 먼저 정하고, 시각마다 두 발·골반·상체·팔 자세를 돌려줌
// 디딘 발은 바닥의 그 자리에 못 박힌 채 뒤꿈치 → 발바닥 → 앞꿈치로 구르고, 몸이 그 위를 지나감 (예전: 다리를 사인파로 흔들어 디딘 발이 20cm 넘게 미끄러졌음)
// 좌표: 바닥 평면 x·z(m), yaw 0 = +z 를 봄, +x 가 그 사람 왼쪽. 발은 자기 발목 자리로 적음
// 발을 q만큼 기울였을 때(+ 발끝을 듦, - 뒤꿈치를 듦. toe: 발가락이 바닥 쪽으로 도로 굽은 각) 발목이 바닥에서 떠 있어야 하는 높이 (밑창 옆모습 기준)
export function ankleOver(G, q, toe = 0) {
  if (!G.sole) return q >= 0 ? G.ah * Math.cos(q) + G.heel * Math.sin(q) : G.ah * Math.cos(q) + (toe ? G.ball : G.tip) * Math.sin(-q);
  const c = Math.cos(q), s = Math.sin(q), c2 = Math.cos(q + toe), s2 = Math.sin(q + toe), by = -G.ah, bz = G.ball; let lo = 9;
  // 발가락 앞부분은 앞꿈치 관절(ball)에서 따로 굽음
  const jh = G.jh, jy = (by + jh) * c + bz * s; // 관절 높이
  for (const [z, y] of G.sole) { const h = z <= bz ? y * c + z * s : jy + (y - by - jh) * c2 + (z - bz) * s2; if (h < lo) lo = h; }
  return -lo;
}
const cl = x => Math.min(1, Math.max(0, x));
export const sm = x => { x = cl(x); return x * x * (3 - 2 * x); };
export const smer = x => { x = cl(x); return x * x * x * (x * (6 * x - 15) + 10); };
const ss = (t, a, b) => sm((t - a) / (b - a)), sr = (t, a, b) => smer((t - a) / (b - a));
const mix = (a, b, k) => a + (b - a) * k;
const H = Math.PI / 2, D = Math.PI / 180;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// 곡선 길 (3차 베지에) → 거리로 위치·방향을 찾음
function bez(p) {
  const N = 80, P = [], L = [0];
  for (let i = 0; i <= N; i++) { const u = i / N, v = 1 - u, b = [v * v * v, 3 * v * v * u, 3 * v * u * u, u * u * u]; P.push([0, 1].map(k => b.reduce((s, w, j) => s + w * p[j][k], 0))); if (i) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); }
  const at = s => { s = Math.min(L[N], Math.max(0, s)); let i = 1; while (i < N && L[i] < s) i++; const k = (s - L[i - 1]) / (L[i] - L[i - 1] || 1), a = P[i - 1], b = P[i], a0 = P[Math.max(0, i - 2)], b1 = P[Math.min(N, i + 1)];
    const h0 = Math.atan2(b[0] - a0[0], b[1] - a0[1]), h1 = Math.atan2(b1[0] - a[0], b1[1] - a[1]); return { x: mix(a[0], b[0], k), z: mix(a[1], b[1], k), yaw: h0 + wrap(h1 - h0) * k }; };
  return { len: L[N], at };
}

// 발 하나: 처음 자리와 걸음 목록 [{t0 뗌, t1 디딤, x, z, yaw, hs 뒤꿈치 각, to 밀어내는 각, up 드는 높이}]
class Foot {
  constructor(p0, falls) { this.p0 = p0; this.f = falls.sort((a, b) => a.t0 - b.t0); }
  // 디딘 자세: q>0 발끝을 든 채 뒤꿈치로, q<0 뒤꿈치를 들고 앞꿈치로 → 발목 자리
  static contact(p, q, G) {
    let y, z = 0;
    if (q >= 0) { y = ankleOver(G, q); const n = 6; for (let i = 0; i < n; i++) z -= ankleOver(G, q * (i + 0.5) / n) * q / n; } // 둥근 뒤꿈치가 미끄러지지 않고 구르는 만큼
    else { const u = -q, h = G.ah - G.jh; y = G.jh + h * Math.cos(u) + G.ball * Math.sin(u); z = G.ball - G.ball * Math.cos(u) + h * Math.sin(u); } // 발가락 관절을 제자리에 둔 채 뒤꿈치만 듦
    return { x: p.x + Math.sin(p.yaw) * z, y, z: p.z + Math.cos(p.yaw) * z };
  }
  // 디디고 있는 동안의 발바닥 각 (land: 디딘 시각, lift: 뗄 시각)
  static roll(t, land, hs, lift, to) {
    let q = 0;
    if (hs && t < land + 0.13) q = hs * (1 - sm((t - land) / 0.13));
    if (to && lift < 1e8) { const d = Math.min(0.3, (lift - land) * 0.5), u = (t - (lift - d)) / d; if (u > 0) q -= to * Math.pow(Math.min(1, u), 1.7); }
    return q;
  }
  stance(i, t, G) { // i번째 걸음으로 디딘 자리 (-1: 처음 자리)
    const p = i < 0 ? this.p0 : this.f[i], n = this.f[i + 1], q = Foot.roll(t, i < 0 ? -9 : p.t1, i < 0 ? 0 : p.hs || 0, n ? n.t0 : 1e9, n ? n.to || 0 : 0);
    const c = Foot.contact(p, q, G); return { ...c, yaw: p.yaw, pitch: q, toe: Math.max(0, -q), w: 1 };
  }
  at(t, G) {
    let i = -1; while (i + 1 < this.f.length && t >= this.f[i + 1].t0) i++;
    if (i < 0) return this.stance(-1, t, G);
    const f = this.f[i]; if (t >= f.t1) return this.stance(i, t, G);
    const T = f.t1 - f.t0, u = (t - f.t0) / T, e = 1e-3;
    const a = this.stance(i - 1, f.t0, G), a1 = this.stance(i - 1, f.t0 - e, G), b = this.stance(i, f.t1, G), b1 = this.stance(i, f.t1 + e, G);
    const h = (p0, v0, p1, v1) => { const u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * v0 * T + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * v1 * T; };
    const vx0 = (a.x - a1.x) / e, vz0 = (a.z - a1.z) / e, vx1 = (b1.x - b.x) / e, vz1 = (b1.z - b.z) / e;
    const to = f.to || 0, hs = f.hs || 0, pitch = -to * (1 - sm(u / 0.55)) + hs * sm((u - 0.3) / 0.6), toe = to * (1 - sm(u / 0.35));
    // 발끝·뒤꿈치가 바닥을 긁지 않는 높이 + 드는 높이
    const need = ankleOver(G, pitch, toe);
    const y = need + (f.up ?? 0.03) * Math.pow(Math.sin(Math.PI * u), 0.85);
    return { x: h(a.x, vx0, b.x, vx1), y, z: h(a.z, vz0, b.z, vz1), yaw: a.yaw + wrap(b.yaw - a.yaw) * sm(u), pitch, toe, w: Math.min(1, Math.max(0, 1 - Math.sin(Math.PI * u) * 1.6)) };
  }
}
const side = (p, sx, w) => ({ x: p.x + Math.cos(p.yaw) * sx * w, z: p.z - Math.sin(p.yaw) * sx * w, yaw: p.yaw });
// 길을 따라 걷는 발자국: tl 첫 디딤 시각, T 한 걸음 시간, pos(t) 골반 자리, end 마지막 디딤 시각 한도
function walkFalls(pos, tl, T, first, end, { w = 0.062, vRef = 1 } = {}) {
  const L = [], R = []; let s = first === 'L' ? 1 : -1;
  for (let t = tl; t <= end + 1e-6; t += T, s = -s) {
    const p = pos(t + T * 0.52), q = pos(t - T * 0.52), k = Math.min(1, Math.hypot(p.x - q.x, p.z - q.z) / (T * 1.04) / vRef);
    (s > 0 ? L : R).push({ t0: t - T * 0.8, t1: t, ...side(p, s, w), yaw: p.yaw + s * 0.07, hs: 0.33 * k, to: 0.25 + 0.5 * k, up: 0.018 + 0.012 * k });
  }
  return { L, R };
}

// 앉은 발 자리 (의자 가운데에서 앞으로 F, 옆으로 W)
export const SIT_F = 0.42, SIT_W = 0.12;
const seatFoot = (c, sx, w = SIT_W, f = SIT_F) => side({ x: c.x + Math.sin(c.yaw) * f, z: c.z + Math.cos(c.yaw) * f, yaw: c.yaw }, sx, w), seatFootT = (...a) => { const p = seatFoot(...a); p.yaw += a[1] * 0.1; return p; }; // 앉은 발은 살짝 바깥으로

// ---------- 딜러 걸어 들어와 앉기 / 일어나 나가기 ----------
// 자리 기준(딜러 의자 = 원점, 테이블 = +z). 옆자리 사람(±1.05, -0.33)과 의자를 비켜 뒤로 돌아 다님 (예전: 옆으로 곧장 가서 옆 사람 몸을 뚫고 지나갔음)
// 의자는 바퀴로 뒤로 굴려 뺀 자리(BACK)에서 타고 내림 (테이블 안쪽 파인 자리에서는 옆으로 앉으면 무릎이 테이블을 뚫음)
const BACK = -0.5;
export function dealerWalk(dir) {
  const Z = Math.sin, C = Math.cos;
  if (dir > 0) {
    // 0~2.2 걸어옴 / 1.7~2.5 왼손으로 등받이를 밀어 의자를 자기 쪽으로 / 2.3~3.15 돌아섬 / 3.15~4.0 앉음 / 4.0~5.1 의자째 테이블로
    const cy1 = -75 * D, chair = t => { const k = sr(t, 4.0, 5.05); return { x: 0, z: mix(BACK, 0, sr(t, 4.15, 5.12)), yaw: t < 4.0 ? mix(105 * D, cy1, sr(t, 1.38, 2.3)) : mix(cy1, 0, k) }; };
    const F = { x: Z(cy1) * 0.4, z: BACK + C(cy1) * 0.4 }, E = { x: -0.56, z: BACK - 0.02 };
    const B = bez([[-1.95, -1.42], [-1.15, -1.45], [-0.86, -1.05], [E.x, E.z]]), ta = 1.35, te = 2.2, v0 = B.len / (ta + (te - ta) / 2);
    const s = t => (t < ta ? v0 * t : t < te ? v0 * ta + v0 * ((t - ta) - (t - ta) * (t - ta) / 2 / (te - ta)) : B.len);
    const path = t => { const p = B.at(s(t)); if (t < 0) { p.x += v0 * t * Z(p.yaw); p.z += v0 * t * C(p.yaw); } return p; };
    const w = walkFalls(path, 0.18, 0.52, 'L', 1.75, { vRef: v0 }), e = path(9);
    w.R.push({ t0: 1.92, t1: 2.24, ...side(e, -1, 0.085), yaw: e.yaw - 0.25, hs: 0.1, to: 0.35, up: 0.02 });
    w.L.push({ t0: 2.26, t1: 2.62, ...side({ x: mix(e.x, F.x, 0.5), z: mix(e.z, F.z, 0.5), yaw: e.yaw - 0.95 }, 1, 0.09), hs: 0, to: 0.4, up: 0.03 });
    w.R.push({ t0: 2.55, t1: 2.88, ...seatFootT(chair(3.5), -1, 0.1), hs: 0, to: 0.4, up: 0.03 });
    w.L.push({ t0: 2.84, t1: 3.14, ...seatFootT(chair(3.5), 1, 0.1), hs: 0, to: 0.35, up: 0.03 });
    const c = [chair(4.42), chair(4.72), chair(5.2)];
    w.R.push({ t0: 4.02, t1: 4.24, ...seatFootT(c[0], -1), hs: 0, to: 0.3, up: 0.03 }, { t0: 4.52, t1: 4.74, ...seatFootT(c[2], -1), hs: 0, to: 0.3, up: 0.03 });
    w.L.push({ t0: 4.26, t1: 4.48, ...seatFootT(c[1], 1), hs: 0, to: 0.3, up: 0.03 }, { t0: 4.8, t1: 5.04, ...seatFootT(c[2], 1), hs: 0, to: 0.3, up: 0.03 });
    const first = side(path(-0.18), 1, 0.062), f0 = side(path(-0.08), -1, 0.062);
    const yaw = t => (t < 2.2 ? path(t).yaw : e.yaw + (cy1 - e.yaw) * sr(t, 2.2, 3.12));
    return { dur: 5.2, chair, foot: { L: new Foot(first, w.L), R: new Foot(f0, w.R) },
      pel: t => { const p = path(t), k = sr(t, 2.25, 3.1), q = sr(t, 3.18, 4.0), ch = chair(t), y = yaw(t);
        return { x: mix(mix(p.x, F.x, k), ch.x, q), z: mix(mix(p.z, F.z, k), ch.z, q), yaw: t < 3.15 ? y : ch.yaw, sit: q }; },
      sitT: [3.12, 4.02], size: t => 1 - sm((t - 3.15) / 1.75), hang: t => 1 - ss(t, 3.25, 3.85), lap: t => 1 - ss(t, 4.0, 4.85), hold: t => ss(t, 1.08, 1.4) * (1 - ss(t, 1.72, 2.05)),
      look: t => ({ down: 0.22 * ss(t, 1.0, 1.6) * (1 - ss(t, 2.5, 3.0)) + 0.12 * ss(t, 3.0, 3.3) * (1 - ss(t, 3.7, 4.1)) }) };
  }
  // 0~0.95 의자째 뒤로 빼며 왼쪽으로 돌림 / 0.9~1.65 일어섬 / 1.6~4.3 뒤로 돌아 걸어 나감
  const cy = 92 * D, chair = t => ({ x: 0, z: mix(0, BACK, sr(t, 0.06, 0.92)), yaw: mix(0, cy, sr(t, 0.12, 0.98)) });
  const F = { x: Z(cy) * 0.4, z: BACK + C(cy) * 0.4 };
  const B = bez([[F.x, F.z], [F.x + 0.26, F.z - 0.2], [1.0, -1.42], [2.35, -1.5]]), t0 = 1.6, tr = 0.7, v = 0.98, s = t => { const u = Math.max(0, t - t0); return u < tr ? v * u * u / 2 / tr : v * (u - tr / 2); };
  const path = t => B.at(s(t));
  const w = walkFalls(path, 2.02, 0.52, 'R', 4.7, { vRef: v });
  const c = [chair(0.42), chair(0.66), chair(1.0)];
  w.R.unshift({ t0: 0.04, t1: 0.26, ...seatFootT(c[0], -1), hs: 0, to: 0.3, up: 0.03 }, { t0: 0.52, t1: 0.74, ...seatFootT(c[2], -1, 0.1), hs: 0, to: 0.3, up: 0.03 });
  w.L.unshift({ t0: 0.28, t1: 0.5, ...seatFootT(c[1], 1), hs: 0, to: 0.3, up: 0.03 }, { t0: 0.76, t1: 0.98, ...seatFootT(c[2], 1, 0.1), hs: 0, to: 0.3, up: 0.03 });
  return { dur: 4.6, chair, foot: { L: new Foot(seatFootT(chair(0), 1), w.L), R: new Foot(seatFootT(chair(0), -1), w.R) },
    pel: t => { const p = path(t), q = 1 - sr(t, 0.98, 1.72), ch = chair(t); return { x: mix(p.x, ch.x, q), z: mix(p.z, ch.z, q), yaw: t < 1.6 ? ch.yaw : cy + wrap(p.yaw - cy) * sr(t, 1.6, 2.2), sit: q }; },
    sitT: [0.92, 1.74], size: t => sm((t - 0.1) / 1.6), hang: t => ss(t, 1.15, 1.7), lap: t => ss(t, 0, 0.62), hold: () => 0, look: () => ({ down: 0 }) };
}

// ---------- 플레이어가 와서 앉기 / 일어나 떠나기 ----------
// 자리 기준(앉은 골반 = 원점, 테이블 = +z, 레일 바깥 끝 z 0.22). 의자를 앉은 채 뒤로 밀고 일어나 옆 의자와의 사이(s: +1 왼쪽, -1 오른쪽)로 돌아 나감. 들어올 때는 거꾸로
const PB = -0.43, pFoot = (z, sx, f = 0.27) => ({ x: sx * 0.11, z: z + f, yaw: sx * 0.1 });
export function playerWalk(dir, s = 1) {
  const st = { x: 0, z: PB + 0.32 }, X = s * 0.5;
  if (dir > 0) { // 0~1.75 걸어옴 / 1.4~2.05 돌아섬 / 2.0~2.65 앉음 / 2.6~3.2 의자를 당겨 앉음
    const chair = t => ({ x: 0, z: mix(PB, 0, sr(t, 2.6, 3.22)), yaw: 0 }), B = bez([[X * 1.1, -1.7], [X * 1.04, -0.75], [X * 1.0, st.z - 0.02], [st.x, st.z]]), ta = 1.0, te = 1.8, v0 = B.len / (ta + (te - ta) / 2);
    const sd = t => (t < ta ? v0 * t : t < te ? v0 * ta + v0 * ((t - ta) - (t - ta) * (t - ta) / 2 / (te - ta)) : B.len), path = t => { const p = B.at(sd(t)); if (t < 0) { p.x += v0 * t * Math.sin(p.yaw); p.z += v0 * t * Math.cos(p.yaw); } return p; };
    const a = s > 0 ? 'R' : 'L', b = s > 0 ? 'L' : 'R', sa = a === 'L' ? 1 : -1, w = walkFalls(path, 0.18, 0.46, b, 1.2, { vRef: v0 }), n = w[a].length + w[b].length, last = 0.18 + 0.46 * (n - 1), lead = (n % 2 ? b : a), f1 = lead === a ? b : a, sg = q => (q === 'L' ? 1 : -1);
    w[f1].push({ t0: last + 0.10, t1: last + 0.42, ...pFoot(PB, sg(f1), 0.34), hs: 0, to: 0.4, up: 0.03 }); w[lead].push({ t0: last + 0.40, t1: last + 0.72, ...pFoot(PB, sg(lead), 0.34), hs: 0, to: 0.35, up: 0.03 });
    w[f1].push({ t0: 2.50, t1: 2.72, ...pFoot(-0.12, sg(f1)), hs: 0, to: 0.3, up: 0.025 }); w[lead].push({ t0: 2.72, t1: 2.96, ...pFoot(0, sg(lead)), hs: 0, to: 0.3, up: 0.025 }); w[f1].push({ t0: 2.98, t1: 3.2, ...pFoot(0, sg(f1)), hs: 0, to: 0.25, up: 0.02 });
    const e = path(9), yaw = t => { const y = path(t).yaw; return y + wrap(0 - y) * sr(t, 1.3, 2.02); };
    return { dur: 3.3, fade: [0, 0.14], chair, foot: { L: new Foot(side(path(b === 'L' ? -0.18 : -0.08), 1, 0.062), w.L), R: new Foot(side(path(b === 'R' ? -0.18 : -0.08), -1, 0.062), w.R) },
      pel: t => { const p = path(t), q = sr(t, 1.98, 2.62), c = chair(t); return { x: mix(p.x, 0, q), z: mix(p.z, c.z, q), yaw: yaw(t), sit: q }; },
      sitT: [1.96, 2.66], size: () => 0, hang: t => 1 - ss(t, 2.1, 2.6), lap: t => 1 - ss(t, 2.6, 3.25), hold: () => 0, look: t => ({ down: 0.2 * ss(t, 1.2, 1.6) * (1 - ss(t, 2.0, 2.4)) }) };
  }
  // 0.05~0.7 의자를 뒤로 밂 / 0.65~1.3 일어섬 / 1.15~ 옆으로 돌아 걸어 나감
  const chair = t => ({ x: 0, z: mix(0, PB, sr(t, 0.08, 0.72)), yaw: 0 }), B = bez([[st.x, st.z], [X * 0.85, st.z - 0.02], [X * 1.02, -0.6], [X * 1.1, -1.9]]), t0 = 1.15, tr = 0.6, v = 1.0, sd = t => { const u = Math.max(0, t - t0); return u < tr ? v * u * u / 2 / tr : v * (u - tr / 2); }, path = t => B.at(sd(t));
  const a = s > 0 ? 'L' : 'R', b = s > 0 ? 'R' : 'L', sg = q => (q === 'L' ? 1 : -1), w = walkFalls(path, 1.5, 0.48, a, 3.1, { vRef: v });
  w[b].unshift({ t0: 0.06, t1: 0.28, ...pFoot(-0.2, sg(b)), hs: 0, to: 0.3, up: 0.025 }, { t0: 0.52, t1: 0.74, ...pFoot(PB, sg(b), 0.34), hs: 0, to: 0.3, up: 0.025 }); w[a].unshift({ t0: 0.29, t1: 0.51, ...pFoot(PB, sg(a), 0.33), hs: 0, to: 0.3, up: 0.025 });
  return { dur: 2.9, fade: [0.74, 1], chair, foot: { L: new Foot(pFoot(0, 1), w.L), R: new Foot(pFoot(0, -1), w.R) },
    pel: t => { const p = path(t), q = 1 - sr(t, 0.68, 1.34), c = chair(t); return { x: mix(p.x, 0, q), z: mix(p.z, c.z, q), yaw: wrap(p.yaw) * sr(t, 1.12, 1.75), sit: q }; },
    sitT: [0.62, 1.36], size: () => 0, hang: t => ss(t, 0.8, 1.35), lap: t => ss(t, 0, 0.55), hold: () => 0, look: () => ({ down: 0 }) };
}

// t 때의 온몸 자세. G: 발·다리 치수(이미 선 키 크기로 맞춘 값) { ah 발목 높이, ball, tip, heel, leg 다리 길이, hip 선 골반 높이, sitH 앉은 골반 높이, hw 엉덩이 반너비 }
export function gaitPose(plan, t, G) {
  const p = plan.pel(t), L = plan.foot.L.at(t, G), R = plan.foot.R.at(t, G), fz = Math.sin(p.yaw), fc = Math.cos(p.yaw), up = 1 - p.sit;
  const fwd = f => (f.x - p.x) * fz + (f.z - p.z) * fc, fL = fwd(L), fR = fwd(R), dF = (fL - fR) * up;
  const sway = 0.018 * (L.w - R.w) * up; // 디딘 발 쪽으로 몸무게를 옮김
  const x = p.x + fc * sway, z = p.z - fz * sway;
  // 골반 높이: 두 다리가 모두 닿는 만큼 (다리를 다 펴지 않게)
  const reach = (f, sx) => { const hx = x + fc * sx * G.hw, hz = z - fz * sx * G.hw, d2 = (f.x - hx) ** 2 + (f.z - hz) ** 2, m = G.leg * 0.997; return f.y + Math.sqrt(Math.max(0.05, m * m - d2)); };
  let h = G.hip - 0.010 + 0.006 * (1 - Math.min(1, Math.abs(dF) / 0.4)) ; const m = Math.min(reach(L, 1), reach(R, -1)), over = h - m; if (over > -0.014) h = m - 0.014 + 0.014 * (1 - Math.exp(-(over + 0.014) / 0.014)); // 부드럽게 낮춤
  const [s0, s1] = plan.sitT, us = cl((t - s0) / (s1 - s0)), leanK = Math.sin(Math.PI * Math.min(1, Math.max(0, us)));
  const y = mix(h, G.sitH, p.sit);
  const pYaw = -0.17 * dF, cYaw = 0.17 * dF, y2 = plan.pel(t + 0.22).yaw;
  return { x, z, y, yaw: p.yaw, up, size: plan.size(t), L, R, pYaw, cYaw, roll: 0.05 * (L.w - R.w) * up, lean: 0.035 * up + 0.5 * leanK * leanK, chair: plan.chair(t),
    rSw: 0.03 + 0.62 * dF, lSw: 0.03 - 0.62 * dF, hang: plan.hang(t), lap: plan.lap(t), hold: plan.hold(t), headYaw: Math.max(-0.6, Math.min(0.6, wrap(y2 - p.yaw))) * 0.8, down: plan.look(t).down };
}
