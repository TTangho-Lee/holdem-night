import * as THREE from 'three';

const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const RED = { h: true, d: true };
const RANK_TXT = r => (r === 'T' ? '10' : r);

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

function tex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const cache = new Map();
// 무늬를 도형으로 직접 그림 (폰트에 따라 이모지로 바뀌는 문제 방지)
function suitPath(g, s, x, y, size, flip) {
  g.save(); g.translate(x, y); if (flip) g.rotate(Math.PI); g.scale(size / 100, size / 100);
  g.beginPath();
  if (s === 'h') {
    g.moveTo(0, 38); g.bezierCurveTo(-60, -5, -52, -52, -24, -50); g.bezierCurveTo(-8, -49, 0, -36, 0, -26);
    g.bezierCurveTo(0, -36, 8, -49, 24, -50); g.bezierCurveTo(52, -52, 60, -5, 0, 38);
  } else if (s === 'd') {
    g.moveTo(0, -50); g.quadraticCurveTo(18, -18, 38, 0); g.quadraticCurveTo(18, 18, 0, 50); g.quadraticCurveTo(-18, 18, -38, 0); g.quadraticCurveTo(-18, -18, 0, -50);
  } else if (s === 's') {
    g.moveTo(0, -50); g.bezierCurveTo(10, -32, 52, -12, 44, 12); g.bezierCurveTo(38, 30, 14, 30, 5, 16);
    g.quadraticCurveTo(8, 36, 20, 48); g.lineTo(-20, 48); g.quadraticCurveTo(-8, 36, -5, 16);
    g.bezierCurveTo(-14, 30, -38, 30, -44, 12); g.bezierCurveTo(-52, -12, -10, -32, 0, -50);
  } else {
    g.arc(0, -24, 22, 0, Math.PI * 2); g.moveTo(-18, 12); g.arc(-24, 10, 22, 0, Math.PI * 2); g.moveTo(46, 10); g.arc(24, 10, 22, 0, Math.PI * 2);
    g.moveTo(-6, 0); g.lineTo(6, 0); g.quadraticCurveTo(8, 34, 20, 48); g.lineTo(-20, 48); g.quadraticCurveTo(-8, 34, -6, 0);
  }
  g.fill();
  g.restore();
}

// 실제 트럼프 배치: 왼쪽 위·오른쪽 아래 인덱스 + 숫자만큼 무늬
const PIPS = {
  2: [[.5, .18], [.5, .82]], 3: [[.5, .18], [.5, .5], [.5, .82]],
  4: [[.27, .18], [.73, .18], [.27, .82], [.73, .82]],
  5: [[.27, .18], [.73, .18], [.5, .5], [.27, .82], [.73, .82]],
  6: [[.27, .18], [.73, .18], [.27, .5], [.73, .5], [.27, .82], [.73, .82]],
  7: [[.27, .18], [.73, .18], [.5, .34], [.27, .5], [.73, .5], [.27, .82], [.73, .82]],
  8: [[.27, .18], [.73, .18], [.5, .34], [.27, .5], [.73, .5], [.5, .66], [.27, .82], [.73, .82]],
  9: [[.22, .16], [.78, .16], [.22, .39], [.78, .39], [.5, .5], [.22, .61], [.78, .61], [.22, .84], [.78, .84]],
  10: [[.22, .16], [.78, .16], [.5, .275], [.22, .39], [.78, .39], [.22, .61], [.78, .61], [.5, .725], [.22, .84], [.78, .84]],
};
// 4색 덱 (♠검정 ♥빨강 ♦파랑 ♣초록) + 큰 인덱스: 멀리서·작게 보여도 숫자와 무늬가 바로 구분되게
export const SUIT_COL = { s: '#111111', h: '#d0021b', d: '#0b56c9', c: '#0a8a3a' };
export function cardFace(card) {
  if (cache.has(card)) return cache.get(card);
  const W = 512, H = 712, R = 44;
  const [c, g] = canvas(W, H);
  g.fillStyle = '#ffffff'; roundRect(g, 0, 0, W, H, R); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 4; roundRect(g, 2, 2, W - 4, H - 4, R - 1); g.stroke();
  const r = card[0], s = card[1];
  const col = SUIT_COL[s];
  g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle';
  // 큰 인덱스: 왼쪽 위, 오른쪽 아래(180도)
  for (const rot of [0, 1]) {
    g.save(); if (rot) { g.translate(W, H); g.rotate(Math.PI); }
    const txt = RANK_TXT(r);
    g.font = `900 ${txt.length > 1 ? 150 : 196}px Arial, Helvetica, sans-serif`;
    if (txt.length > 1) { g.save(); g.translate(98, 118); g.scale(0.78, 1); g.fillText(txt, 0, 0); g.restore(); }
    else g.fillText(txt, 98, 118);
    suitPath(g, s, 92, 272, 118, false);
    g.restore();
  }
  // 가운데: 큰 무늬 하나 (그림 카드는 큰 글자)
  if ('JQK'.includes(r)) {
    g.fillStyle = s === 'h' || s === 'd' ? '#fff1ef' : '#f1f4f6'; roundRect(g, 182, 200, W - 364, H - 400, 16); g.fill();
    g.strokeStyle = '#c9a227'; g.lineWidth = 6; roundRect(g, 182, 200, W - 364, H - 400, 16); g.stroke();
    g.fillStyle = col; g.font = `900 170px Georgia, "Times New Roman", serif`; g.fillText(r, W / 2, H / 2 + 8);
  } else suitPath(g, s, W / 2, H / 2, r === 'A' ? 250 : 210, false);
  const t = tex(c);
  t.anisotropy = 16;
  cache.set(card, t);
  return t;
}

let backTex;
export function cardBack() {
  if (backTex) return backTex;
  const [c, g] = canvas(256, 356);
  g.fillStyle = '#fdfcf8'; roundRect(g, 0, 0, 256, 356, 22); g.fill();
  g.fillStyle = '#7a1620'; roundRect(g, 14, 14, 228, 328, 14); g.fill();
  g.strokeStyle = 'rgba(255,215,160,0.55)'; g.lineWidth = 3;
  for (let i = -356; i < 356; i += 18) {
    g.beginPath(); g.moveTo(14 + i, 14); g.lineTo(14 + i + 328, 342); g.stroke();
    g.beginPath(); g.moveTo(242 - i, 14); g.lineTo(242 - i - 328, 342); g.stroke();
  }
  g.globalCompositeOperation = 'destination-in'; roundRect(g, 0, 0, 256, 356, 22); g.fill();
  g.globalCompositeOperation = 'source-over';
  g.strokeStyle = '#f4efe4'; g.lineWidth = 10; roundRect(g, 14, 14, 228, 328, 14); g.stroke();
  g.fillStyle = '#f4efe4'; g.beginPath(); g.arc(128, 178, 40, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#7a1620'; g.font = 'bold 44px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('♠', 128, 180);
  backTex = tex(c);
  return backTex;
}

export function feltTexture() {
  const [c, g] = canvas(1024, 1024);
  g.fillStyle = '#1d5a3a'; g.fillRect(0, 0, 1024, 1024);
  const img = g.getImageData(0, 0, 1024, 1024);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 22;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  const rg = g.createRadialGradient(512, 512, 100, 512, 512, 560);
  rg.addColorStop(0, 'rgba(255,255,220,0.10)'); rg.addColorStop(1, 'rgba(0,0,0,0.45)');
  g.fillStyle = rg; g.fillRect(0, 0, 1024, 1024);
  g.strokeStyle = 'rgba(240,220,160,0.35)'; g.lineWidth = 5;
  g.beginPath(); g.ellipse(512, 512, 330, 330, 0, 0, Math.PI * 2); g.stroke();
  g.fillStyle = 'rgba(240,220,160,0.18)'; g.font = 'bold 54px Georgia'; g.textAlign = 'center';
  g.fillText('HOLD’EM NIGHT', 512, 360);
  const t = tex(c);
  return t;
}

export function woodTexture(base = '#4a2a17', grain = 'rgba(20,8,2,0.35)', w = 512, h = 512) {
  const [c, g] = canvas(w, h);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  // 결이 가로·세로 모두 이어지게 (타일 경계에서 결이 끊겨 세로 줄이 보이지 않도록 주기를 캔버스 폭에 맞춤)
  const TAU = Math.PI * 2;
  for (let i = 0; i < 160; i++) {
    g.strokeStyle = grain; g.lineWidth = Math.random() * 2 + 0.5;
    const y = Math.random() * h, k1 = 1 + (i % 3), k2 = 4 + (i % 5), p1 = Math.random() * TAU, p2 = Math.random() * TAU;
    const a2 = Math.random() * 1.2;
    for (const dy of [-h, 0, h]) {
      if (y + dy < -12 || y + dy > h + 12) continue;
      g.beginPath();
      for (let x = 0; x <= w; x += 16) {
        const yy = y + dy + Math.sin(TAU * k1 * x / w + p1) * 4 + Math.sin(TAU * k2 * x / w + p2) * a2;
        x ? g.lineTo(x, yy) : g.moveTo(x, yy);
      }
      g.stroke();
    }
  }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function plankTexture() {
  const [c, g] = canvas(1024, 1024);
  for (let i = 0; i < 8; i++) {
    const l = 22 + Math.random() * 10;
    g.fillStyle = `hsl(25,40%,${l}%)`; g.fillRect(0, i * 128, 1024, 128);
    for (let k = 0; k < 40; k++) {
      g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1;
      const y = i * 128 + Math.random() * 128;
      g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(300, y + 6, 700, y - 6, 1024, y); g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, i * 128, 1024, 3);
    const off = Math.random() * 1024; g.fillRect(off, i * 128, 3, 128);
  }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function brickTexture() {
  const [c, g] = canvas(1024, 512);
  g.fillStyle = '#2a1712'; g.fillRect(0, 0, 1024, 512);
  for (let row = 0; row < 16; row++) {
    for (let col = -1; col < 9; col++) {
      const x = col * 128 + (row % 2 ? 64 : 0), y = row * 32;
      const l = 18 + Math.random() * 10;
      g.fillStyle = `hsl(${10 + Math.random() * 10},45%,${l}%)`;
      g.fillRect(x + 3, y + 3, 122, 26);
    }
  }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// 클레이 칩 (사진 참고): 색 링 + 반대색 엣지 무늬 + 왕관 + 흰 인레이에 큰 숫자
const chipTexCache = new Map();
export function chipSideTexture(color, spot) {
  const key = 's' + color + spot;
  if (chipTexCache.has(key)) return chipTexCache.get(key);
  const [c, g] = canvas(512, 32);
  g.fillStyle = color; g.fillRect(0, 0, 512, 32);
  g.fillStyle = spot;
  for (let i = 0; i < 8; i++) { const x = i * 64 + 14; g.fillRect(x, 0, 10, 32); g.fillRect(x + 16, 0, 10, 32); }
  const t = tex(c);
  chipTexCache.set(key, t);
  return t;
}

function arcText(g, text, cx, cy, r, mid, inward) {
  g.save(); g.translate(cx, cy);
  const chars = [...text], step = 0.16;
  let a = mid - (step * (chars.length - 1)) / 2 * (inward ? -1 : 1);
  for (const ch of chars) {
    g.save(); g.rotate(a); g.translate(0, inward ? r : -r); if (inward) g.rotate(Math.PI);
    g.fillText(ch, 0, 0); g.restore();
    a += inward ? -step : step;
  }
  g.restore();
}

export function chipTopTexture(color, spot, label) {
  const key = 't' + color + spot + label;
  if (chipTexCache.has(key)) return chipTexCache.get(key);
  const S = 256, C = S / 2;
  const [c, g] = canvas(S, S);
  g.fillStyle = color; g.beginPath(); g.arc(C, C, C, 0, Math.PI * 2); g.fill();
  // 엣지 무늬 (안쪽으로 들어오는 뼈 모양)
  g.fillStyle = spot;
  for (let i = 0; i < 8; i++) {
    g.save(); g.translate(C, C); g.rotate((i / 8) * Math.PI * 2);
    g.fillRect(-14, -C, 9, 26); g.fillRect(5, -C, 9, 26);
    g.beginPath(); g.arc(0, -C + 30, 10, 0, Math.PI * 2); g.fill();
    g.restore();
    // 왕관
    g.save(); g.translate(C, C); g.rotate(((i + 0.5) / 8) * Math.PI * 2); g.translate(0, -C + 17);
    g.font = '18px serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('♛', 0, 0);
    g.restore();
  }
  // 흰 인레이
  g.fillStyle = spot; g.beginPath(); g.arc(C, C, C * 0.64, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#f4f4f0'; g.beginPath(); g.arc(C, C, C * 0.6, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#111'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 15px Georgia, serif';
  arcText(g, "HOLD'EM NIGHT", C, C, C * 0.45, 0, false);
  arcText(g, 'POKER CLUB', C, C, C * 0.45, Math.PI, true);
  g.font = `bold ${label.length > 3 ? 36 : label.length > 2 ? 46 : 58}px "Times New Roman", Georgia, serif`;
  g.fillText(label, C, C + 3);
  const t = tex(c);
  chipTexCache.set(key, t);
  return t;
}

// 카지노 플라크(네모난 고액 칩)
export function plaqueTexture(color, trim, label, ink) {
  const key = 'p' + color + label;
  if (chipTexCache.has(key)) return chipTexCache.get(key);
  const [c, g] = canvas(512, 352);
  g.fillStyle = color; roundRect(g, 0, 0, 512, 352, 36); g.fill();
  g.strokeStyle = trim; g.lineWidth = 14; roundRect(g, 18, 18, 476, 316, 26); g.stroke();
  g.lineWidth = 3; roundRect(g, 40, 40, 432, 272, 18); g.stroke();
  const gr = g.createLinearGradient(0, 0, 512, 352);
  gr.addColorStop(0, 'rgba(255,255,255,0.18)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.15)');
  g.fillStyle = gr; roundRect(g, 0, 0, 512, 352, 36); g.fill();
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 26px Georgia, serif'; g.fillText("HOLD'EM NIGHT", 256, 78);
  g.font = `bold ${label.length > 4 ? 104 : label.length > 3 ? 120 : 140}px "Times New Roman", Georgia, serif`; g.fillText(label, 256, 186);
  g.font = 'bold 22px Georgia, serif'; g.fillText('POKER CLUB', 256, 284);
  const t = tex(c);
  chipTexCache.set(key, t);
  return t;
}

export function labelCanvas() { return canvas(512, 192); }

export function drawLabel(g, { name, action, active, progress, color, away }) {
  g.clearRect(0, 0, 512, 192);
  g.fillStyle = active ? 'rgba(40,30,10,0.85)' : 'rgba(10,10,14,0.65)';
  roundRect(g, 76, 20, 360, 72, 30); g.fill();
  g.strokeStyle = active ? '#ffcc55' : 'rgba(255,255,255,0.15)'; g.lineWidth = active ? 5 : 2;
  roundRect(g, 76, 20, 360, 72, 30); g.stroke();
  g.fillStyle = color || '#fff'; g.beginPath(); g.arc(112, 56, 12, 0, Math.PI * 2); g.fill();
  g.fillStyle = away ? '#888' : '#fff'; g.font = 'bold 38px "Noto Sans KR", sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText(name + (away ? ' (자리 비움)' : ''), 136, 57, 280);
  if (active && progress != null) {
    g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(100, 84, 312, 6);
    g.fillStyle = progress < 0.25 ? '#ff5a4a' : '#ffcc55'; g.fillRect(100, 84, 312 * progress, 6);
  }
  if (action) {
    g.font = 'bold 34px "Noto Sans KR", sans-serif';
    const w = Math.min(380, g.measureText(action).width + 44);
    g.fillStyle = action.startsWith('폴드') ? 'rgba(90,90,90,0.92)' : action.startsWith('올인') ? 'rgba(200,40,40,0.95)' : 'rgba(230,180,60,0.95)';
    roundRect(g, 256 - w / 2, 110, w, 56, 28); g.fill();
    g.fillStyle = '#111'; g.textAlign = 'center'; g.fillText(action, 256, 139, 360);
  }
}

export function stadiumFelt(A, R) {
  // 경기장(스타디움) 모양 펠트 텍스처
  const W = 2048, H = Math.round(2048 * R / (A + R));
  const [c, g] = canvas(W, H);
  g.fillStyle = '#1d5a3a'; g.fillRect(0, 0, W, H);
  const img = g.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) { const n = (Math.random() - 0.5) * 20; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
  g.putImageData(img, 0, 0);
  const rg = g.createRadialGradient(W / 2, H / 2, 100, W / 2, H / 2, W * 0.55);
  rg.addColorStop(0, 'rgba(255,255,220,0.08)'); rg.addColorStop(1, 'rgba(0,0,0,0.5)');
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
  const sx = W / (2 * (A + R)), sy = H / (2 * R);
  const path = (a, r) => {
    g.beginPath();
    g.moveTo((-a + A + R) * sx, (R - r) * sy);
    g.lineTo((a + A + R) * sx, (R - r) * sy);
    g.ellipse((a + A + R) * sx, R * sy, r * sx, r * sy, 0, -Math.PI / 2, Math.PI / 2);
    g.lineTo((-a + A + R) * sx, (R + r) * sy);
    g.ellipse((-a + A + R) * sx, R * sy, r * sx, r * sy, 0, Math.PI / 2, Math.PI * 1.5);
    g.closePath();
  };
  g.strokeStyle = 'rgba(240,220,160,0.35)'; g.lineWidth = 5; path(A, R * 0.62); g.stroke();
  g.fillStyle = 'rgba(240,220,160,0.16)'; g.font = 'bold 64px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('HOLD\u2019EM NIGHT', W / 2, H * 0.72);
  const t = tex(c);
  return t;
}

// ---------- 화질 높음: 질감(노멀맵·거칠기맵) ----------
// 그림의 밝기를 높이로 보고 노멀맵을 만듦 (어두운 곳 = 홈: 나뭇결, 벽돌 사이 줄눈, 마루 틈). invert: 밝은 곳을 홈으로
export function normalFrom(src, strength = 2, { invert = false, repeat } = {}) {
  const img = src.image || src;
  const w = img.width, h = img.height;
  const [c0, g0] = canvas(w, h); g0.drawImage(img, 0, 0);
  const d = g0.getImageData(0, 0, w, h).data;
  const H = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) { const v = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255; H[i] = invert ? 1 - v : v; }
  const [c, g] = canvas(w, h);
  const out = g.createImageData(w, h), o = out.data;
  const at = (x, y) => H[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    o[i] = (-dx / l * 0.5 + 0.5) * 255; o[i + 1] = (dy / l * 0.5 + 0.5) * 255; o[i + 2] = (1 / l * 0.5 + 0.5) * 255; o[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  const t = tex(c, false);
  t.wrapS = src.wrapS ?? THREE.RepeatWrapping; t.wrapT = src.wrapT ?? THREE.RepeatWrapping;
  if (repeat) t.repeat.copy(repeat); else if (src.repeat) t.repeat.copy(src.repeat);
  return t;
}
// 거칠기맵: 어두운 곳(홈·줄눈)은 더 거칠게
export function roughFrom(src, lo = 0.35, hi = 0.85) {
  const img = src.image || src, w = img.width, h = img.height;
  const [c, g] = canvas(w, h); g.drawImage(img, 0, 0);
  const id = g.getImageData(0, 0, w, h), d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
    const r = Math.round((hi - (hi - lo) * Math.min(1, v * 2.2)) * 255); d[i] = d[i + 1] = d[i + 2] = r;
  }
  g.putImageData(id, 0, 0);
  const t = tex(c, false);
  t.wrapS = src.wrapS ?? THREE.RepeatWrapping; t.wrapT = src.wrapT ?? THREE.RepeatWrapping; if (src.repeat) t.repeat.copy(src.repeat);
  return t;
}
// 펠트 올: 아주 고운 섬유 결 (반복 타일, 노멀맵 전용)
export function feltFiberNormal() {
  const S = 256, [c, g] = canvas(S, S);
  g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 2600; i++) { // 짧은 섬유들
    const x = Math.random() * S, y = Math.random() * S, a = Math.random() * Math.PI, l = 2 + Math.random() * 5;
    g.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${0.12 + Math.random() * 0.18})`; g.lineWidth = 0.6 + Math.random() * 0.7;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke(); }
  }
  const id = g.getImageData(0, 0, S, S); // 고운 알갱이
  for (let i = 0; i < id.data.length; i += 4) { const n = (Math.random() - 0.5) * 40; id.data[i] += n; id.data[i + 1] += n; id.data[i + 2] += n; }
  g.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return normalFrom(t, 1.6);
}
