// 합성 효과음 (외부 파일 없음)
let ctx;
function ac() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
export function unlockAudio() { try { ac(); } catch (e) {} }

function noise(dur, { freq = 3000, q = 1, gain = 0.3, type = 'bandpass', delay = 0, decay = 0.05 } = {}) {
  const c = ac();
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (c.sampleRate * decay));
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain(); g.gain.value = gain;
  src.connect(f).connect(g).connect(c.destination);
  src.start(c.currentTime + delay);
}

function tone(freq, dur, gain = 0.2, delay = 0, type = 'sine') {
  const c = ac();
  const o = c.createOscillator(); o.type = type; o.frequency.value = freq;
  const g = c.createGain();
  const t0 = c.currentTime + delay;
  g.gain.setValueAtTime(gain, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g).connect(c.destination);
  o.start(t0); o.stop(t0 + dur);
}

// 카드 소리용: 미리 만든 화이트 노이즈 버퍼를 필터·음량 곡선으로 깎아 씀 (매번 새로 만들지 않음)
let nbuf;
function nb() {
  const c = ac();
  if (!nbuf) { nbuf = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = nbuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  return nbuf;
}
// 주파수가 f0→f1로 미끄러지는 마찰음 (카드가 펠트 위를 스칠 때)
function swish(delay, dur, f0, f1, gain, { q = 0.9, type = 'bandpass', attack = 0.008 } = {}) {
  const c = ac(), t0 = c.currentTime + delay;
  const src = c.createBufferSource(); src.buffer = nb();
  const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(c.destination);
  src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 0.02);
}
const jit = (v, r) => v * (1 - r + Math.random() * 2 * r);
// 방 울림: 짧게 퍼지는 잔향 (박수·테이블 소리를 방에서 난 소리처럼). 한 번 만들어 같이 씀
let roomIn;
function room() {
  const c = ac();
  if (!roomIn) {
    const len = Math.floor(c.sampleRate * 0.9), ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) { const x = i / len; d[i] = (Math.random() * 2 - 1) * Math.pow(1 - x, 3.2) * (i < c.sampleRate * 0.012 ? 0.3 : 1); } }
    const cv = c.createConvolver(); cv.buffer = ir;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4500;
    roomIn = c.createGain(); roomIn.gain.value = 0.35; roomIn.connect(lp).connect(cv).connect(c.destination);
  }
  return roomIn;
}
// 짧은 소음 덩어리: 필터 통과 + 시작(attack)·감쇠(decay) 곡선. wet: 방 울림으로 보낼 양
function burst(delay, { freq = 1500, q = 1, type = 'bandpass', gain = 0.3, attack = 0.002, decay = 0.05, dur, wet = 0, f1 } = {}) {
  const c = ac(), t0 = c.currentTime + delay, d = dur ?? decay * 6;
  const src = c.createBufferSource(); src.buffer = nb();
  const f = c.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, t0); if (f1) f.frequency.exponentialRampToValueAtTime(f1, t0 + d);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + attack); g.gain.setTargetAtTime(0.0001, t0 + attack, decay);
  src.connect(f).connect(g); g.connect(c.destination);
  if (wet) { const w = c.createGain(); w.gain.value = wet; g.connect(w).connect(room()); }
  src.start(t0, Math.random() * 0.5); src.stop(t0 + attack + d + 0.05);
}

export const sfx = {
  // 카드를 던짐: 손끝에서 튕겨 나가는 '휙' + 펠트를 스치는 마찰음 + 내려앉는 작은 '툭'
  // delay = 손을 떠나는 시각, fly = 날아가 멈출 때까지 걸리는 시간 (툭은 멈추는 순간에 맞춤. 예전엔 딜링 때 카드가 닿기 0.15초 전에 '툭', 보드 카드는 '휙'이 0.2초 늦음)
  card(delay = 0, fly = 0.19) {
    try {
      swish(delay + 0.01, jit(0.09, 0.2), jit(5200, 0.15), 2600, 0.09, { q: 0.7 });
      swish(delay + fly * 0.35, Math.max(0.08, fly * 0.6), jit(2400, 0.15), 900, 0.07, { q: 0.6 });
      swish(delay + fly - 0.02, 0.05, 420, 180, 0.12, { type: 'lowpass', q: 0.7, attack: 0.003 });
    } catch (e) {}
  },
  whoosh(delay = 0) { try { swish(delay, 0.28, 900, 2600, 0.07, { q: 0.8, attack: 0.05 }); } catch (e) {} },
  thud(delay = 0) { try { swish(delay, 0.08, 1400, 500, 0.12, { q: 0.7, attack: 0.002 }); swish(delay, 0.06, 300, 120, 0.1, { type: 'lowpass', attack: 0.002 }); } catch (e) {} },
  // 응징: 무기별 타격음 + 딜러 비명
  hit(w = 'claw', delay = 0) {
    try {
      if (w === 'dagger') { swish(delay, 0.09, 1800, 300, 0.16, { type: 'lowpass', q: 1.5, attack: 0.002 }); swish(delay + 0.02, 0.14, 600, 150, 0.1, { q: 2, attack: 0.01 }); }
      else if (w === 'sword') { swish(delay, 0.05, 7000, 4000, 0.12, { type: 'highpass', attack: 0.002 }); tone(1900, 0.35, 0.05, delay, 'triangle'); tone(2870, 0.25, 0.03, delay, 'sine'); }
      else if (w === 'sledge') { tone(70, 0.3, 0.4, delay); swish(delay, 0.12, 900, 120, 0.2, { type: 'lowpass', attack: 0.002 }); }
      else if (w === 'wrench') { tone(1250, 0.4, 0.06, delay, 'triangle'); tone(1730, 0.3, 0.04, delay, 'sine'); swish(delay, 0.04, 3000, 1500, 0.1, { attack: 0.002 }); }
      else { tone(880, 0.2, 0.06, delay, 'triangle'); swish(delay, 0.06, 2200, 700, 0.14, { attack: 0.002 }); }
    } catch (e) {}
  },
  yelp(delay = 0) {
    try {
      const c = ac(), t0 = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(420, t0); o.frequency.exponentialRampToValueAtTime(760, t0 + 0.08); o.frequency.exponentialRampToValueAtTime(300, t0 + 0.4);
      f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 1.2;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.09, t0 + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
      o.connect(f).connect(g).connect(c.destination); o.start(t0); o.stop(t0 + 0.45);
    } catch (e) {}
  },
  // 카드를 뒤집음: 종이가 꺾이는 짧고 또렷한 '착'
  flip(delay = 0) {
    try {
      swish(delay, 0.035, jit(6500, 0.1), 3800, 0.16, { type: 'highpass', q: 0.5, attack: 0.002 });
      swish(delay + 0.03, 0.06, 1500, 700, 0.06, { q: 0.8, attack: 0.004 });
      swish(delay + 0.08, 0.04, 300, 150, 0.08, { type: 'lowpass', attack: 0.002 });
    } catch (e) {}
  },
  // 리플 셔플: 두 뭉치에서 카드가 번갈아 떨어지는 짧은 '드르륵' (점점 빨라짐) + 끝에 모아 맞추는 소리
  riffle(delay = 0, dur = 0.3) {
    try {
      const n = 24;
      for (let i = 0; i < n; i++) { const x = i / n; swish(delay + dur * (x * 0.7 + x * x * 0.3) + Math.random() * 0.005, 0.014, jit(4200, 0.25), 2400, 0.05, { q: 2.5, attack: 0.002 }); }
      swish(delay + dur + 0.02, 0.07, 1800, 600, 0.06, { q: 0.6 });
    } catch (e) {}
  },
  // 카드를 쓸어 모음: 길고 부드러운 마찰음 여러 겹
  sweep(delay = 0) {
    try { for (let i = 0; i < 3; i++) swish(delay + i * 0.07, jit(0.28, 0.2), jit(2600, 0.2), 700, 0.05, { q: 0.5, attack: 0.03 }); } catch (e) {}
  },
  chips(n = 4, delay = 0) {
    try { for (let i = 0; i < n; i++) noise(0.04, { freq: 4200 + Math.random() * 1800, q: 6, gain: 0.25, delay: delay + i * (0.03 + Math.random() * 0.03), decay: 0.008 }); } catch (e) {}
  },
  knock(delay = 0) { try { tone(110, 0.12, 0.4, delay); noise(0.05, { freq: 600, q: 1, gain: 0.25, delay, decay: 0.015 }); } catch (e) {} },
  turn() { try { tone(880, 0.15, 0.08); tone(1320, 0.2, 0.06, 0.1); } catch (e) {} },
  // 남은 시간 10초 경고: 차례 알림(띵)보다 낮고 짧게 두 번 '똑똑'
  warn() { try { tone(660, 0.1, 0.1, 0, 'triangle'); tone(660, 0.1, 0.1, 0.16, 'triangle'); } catch (e) {} },
  win() { try { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.3, 0.07, i * 0.09, 'triangle')); } catch (e) {} },
  tap(delay = 0) { try { tone(180, 0.05, 0.12, delay); } catch (e) {} },
  // 맥주가 얼굴에 촥: 총소리처럼 한 번에 터지지 않게 살짝 부풀며 시작하는 물 쏟아지는 소리 + 흩어지는 물방울·후드득 (예전 소리는 너무 크고 날카로워 총소리 같았음)
  splash(delay = 0) {
    try {
      burst(delay, { type: 'lowpass', freq: 1800, f1: 700, q: 0.5, gain: 0.11, attack: 0.03, decay: 0.16, dur: 0.6, wet: 0.2 }); // 쏴아
      burst(delay + 0.02, { freq: 3200, f1: 1800, q: 0.7, gain: 0.06, attack: 0.04, decay: 0.12, dur: 0.5, wet: 0.15 }); // 물보라 치익
      for (let k = 0; k < 9; k++) burst(delay + 0.12 + k * 0.045 + Math.random() * 0.05, { freq: jit(2200, 0.4), q: 4, gain: jit(0.03, 0.4), attack: 0.002, decay: 0.012 }); // 후드득 떨어지는 물방울
      for (let k = 0; k < 3; k++) burst(delay + 0.45 + k * 0.12 + Math.random() * 0.06, { freq: jit(1300, 0.3), q: 8, gain: 0.018, attack: 0.002, decay: 0.02 }); // 똑똑
    } catch (e) {}
  },
  // 박수 한 번: 손바닥이 맞부딪는 짝 (손바닥 공기 울림 대역 + 아주 짧은 고음) + 방 울림
  clap(delay = 0, gain = 1) {
    try {
      burst(delay, { freq: jit(1300, 0.15), q: 1.1, gain: 0.42 * gain, attack: 0.0015, decay: 0.011, dur: 0.08, wet: 0.5 });
      burst(delay, { type: 'highpass', freq: 3500, q: 0.6, gain: 0.16 * gain, attack: 0.001, decay: 0.006, dur: 0.04, wet: 0.3 });
      burst(delay + 0.002, { freq: jit(650, 0.15), q: 2.5, gain: 0.18 * gain, attack: 0.002, decay: 0.018, dur: 0.09 });
    } catch (e) {}
  },
  // 손바닥으로 테이블을 탕: 나무 상판이 울리는 낮은 쿵 + 손바닥 철썩 + 테이블 위 칩이 살짝 들썩
  slam(delay = 0) {
    try {
      const c = ac(), t0 = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(115, t0); o.frequency.exponentialRampToValueAtTime(62, t0 + 0.25);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.55, t0 + 0.004); g.gain.setTargetAtTime(0.0001, t0 + 0.004, 0.07);
      o.connect(g).connect(c.destination); const w = c.createGain(); w.gain.value = 0.4; g.connect(w).connect(room()); o.start(t0); o.stop(t0 + 0.5);
      burst(delay, { type: 'lowpass', freq: 900, q: 0.8, gain: 0.5, attack: 0.002, decay: 0.03, dur: 0.15, wet: 0.5 }); // 둔탁한 탕
      burst(delay, { freq: 2400, q: 0.9, gain: 0.22, attack: 0.001, decay: 0.012, dur: 0.06, wet: 0.3 }); // 손바닥 철썩
      for (let k = 0; k < 5; k++) burst(delay + 0.03 + k * 0.025 + Math.random() * 0.02, { freq: jit(4800, 0.2), q: 6, gain: 0.05, attack: 0.001, decay: 0.008 }); // 칩 달그락
    } catch (e) {}
  },
  gulp(delay = 0) { try { tone(140, 0.12, 0.15, delay, 'triangle'); tone(120, 0.12, 0.12, delay + 0.25, 'triangle'); } catch (e) {} },
};
