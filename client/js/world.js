import * as THREE from 'three';
import { Character, SEAT, TABLE_Y, RAIL_Y, LEDGE_Y, GRIP_G } from './character.js';
import { LookInterp } from './headtrack-core.js';
import { FACE_KEYS, unpackFace } from './face-core.js';
import * as TX from './textures.js';
import { sfx } from './sound.js';
import { loadAvatar, AvatarBody, PLAYER_AVATARS, DEALER_AVATAR, avatarsEnabled, QUALITY, setAnisotropy, customizeBody } from './avatar.js';
import { AVATAR_LOOKS } from './makechar-core.js';
import { DEALER_COUNT, loadDealerAssets, dressDealer, setDealerEnvironment } from './dealers.js';
import { PostFX, AutoTier, FX_TIERS, initialTier, backroomEnvironment, softEnvironment } from './graphics.js';
const DEALER_NECK = { 1: [0.397, 1.05], 2: [0.59, 1.05], 3: [0.583, 1.05], 4: [0.672, 1.05], 5: [0.56, 1.05], 6: [0.735, 1.05], 7: [0.726, 1.05], 8: [0.614, 1.05], 9: [0.578, 1.05], 10: [0.73, 1.05] }; // 사진 딜러 번호: [목 비율, 머리 크기]

const softKnee = x => x - 0.04 * (1 - Math.exp(-x / 0.04)); // 0에서 기울기 0으로 시작해 점점 x-0.04에 가까워짐
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
// 실제 홀덤펍 테이블 구조 (스타디움형, 9인 + 딜러)
// 바깥부터: 원목 레일(높음) → 음료 칸(한 단 낮음, 컵홀더) → 플레이어 칸(펠트) → 베팅 라인 → 플레이 영역
const A = 0.75, RO = 0.95, NSEAT = 9;
const RAIL_W = 0.12, LEDGE_W = 0.14, ZONE_W = 0.27;
const RF = RO - RAIL_W - LEDGE_W, RB = RF - ZONE_W; // 펠트 끝, 베팅 라인
const NOTCH_W = 0.42, NOTCH_D = 0.2, NOTCH_CY = RO + NOTCH_D, NOTCH_R0 = Math.hypot(NOTCH_W, NOTCH_D); // 딜러 자리 파임
const RS = RO + 0.22; // 좌석(몸통) 라인
const HOME_SLOT = 4; // 딜러 정반대편 자리
const CW = 0.095, CL = 0.133, CH = 0.0016; // 카드 (실물 약 1.5배)
const CHIP_R = 0.024, CHIP_H = 0.0075;
// [금액, 링 색, 무늬 색, 표기] — 1·10·25·50·100 칩은 사진의 칩 그대로
// 칩 단위는 기본 블라인드 100/200에 맞춰 10배 (10·100·250·500·1000, 플라크 2500·5000·10000)
const DENOMS = [[5000, '#e0761c', '#fbe2b0', '5000'], [1000, '#1c1c1c', '#d6bc98', '1000'], [500, '#2f6fe0', '#a9e6a1', '500'],
  [250, '#57ad5b', '#c8efc4', '250'], [100, '#3cb2ea', '#f1e8d0', '100'], [10, '#eef1f2', '#8fa3ad', '10']];
// 고액은 네모난 플라크: [금액, 바탕, 테두리, 표기, 글자색]
const PLAQUES = [[10000000, '#ece6d6', '#b8912e', '10M', '#5a3f00'], [5000000, '#7b1e3a', '#e2b93b', '5M', '#fbe7b0'], [1000000, '#1e3f8a', '#dfe6ee', '1M', '#ffffff'], [500000, '#127a7a', '#f3d27a', '500K', '#ffffff'], [250000, '#c2477a', '#fbe2ef', '250K', '#ffffff'], [100000, '#151515', '#e2b93b', '100K', '#f3d27a'], [50000, '#d9662b', '#fff0c8', '50K', '#2a1200'], [25000, '#2e8a57', '#e8f5d0', '25K', '#ffffff'], [10000, '#e2b93b', '#6b4a00', '10000', '#2a1a00'], [5000, '#5b2a86', '#e8d9a8', '5000', '#fff4d6'], [2500, '#a3262a', '#f0d79a', '2500', '#fff4d6']];
const PL_W = 0.095, PL_D = 0.065, PL_H = 0.006, PL_CAP = 14;
const plaqueGeo = new THREE.BoxGeometry(PL_W, PL_H, PL_D);
const plaqueMats = {};
function plaqueMat(v) {
  if (!plaqueMats[v]) {
    const [, c, trim, l, ink] = PLAQUES.find(p => p[0] === v);
    const side = new THREE.MeshStandardMaterial({ color: c, roughness: 0.35, metalness: 0.1 });
    const top = new THREE.MeshStandardMaterial({ map: TX.plaqueTexture(c, trim, l, ink), roughness: 0.3, metalness: 0.1 });
    plaqueMats[v] = [side, side, top, top, side, side];
  }
  return plaqueMats[v];
}
const DENOM_BY = Object.fromEntries(DENOMS.map(d => [d[0], d]));
const CAM_OFF = new THREE.Vector3(0, 0.2, 0.32); // 눈 위치에서 조금 뒤·위 (뒤에서 보는 느낌)
const BOARD_S = 1.8, BOARD_Z = -0.06;
const POT_POS = v3(0, TABLE_Y, -0.3);
const BURN_POS = v3(-0.2, TABLE_Y, -0.265); // 딜러 오른손 쪽 (덱 든 왼팔 위로 팔이 교차하지 않게). 보드 칸 테두리에 걸치지 않게 조금 딜러 쪽으로
const MUCK_POS = v3(-0.3, TABLE_Y, -0.33);
const notchBulge = r => NOTCH_CY - (NOTCH_R0 + RO - r); // 해당 층의 딜러 쪽 가장 안쪽 (shape y)
const DEALER_POS = v3(0, 0, -notchBulge(RO) - 0.12);
export const TURN_MS = 30000;

function stadium(s, R = RS) {
  const P = 4 * A + 2 * Math.PI * R;
  s = ((s % P) + P) % P;
  if (s < A) return { p: v3(s, 0, -R), n: v3(0, 0, -1) };
  s -= A;
  if (s < Math.PI * R) { const a = -Math.PI / 2 + s / R; return { p: v3(A + R * Math.cos(a), 0, R * Math.sin(a)), n: v3(Math.cos(a), 0, Math.sin(a)) }; }
  s -= Math.PI * R;
  if (s < 2 * A) return { p: v3(A - s, 0, R), n: v3(0, 0, 1) };
  s -= 2 * A;
  if (s < Math.PI * R) { const a = Math.PI / 2 + s / R; return { p: v3(-A + R * Math.cos(a), 0, R * Math.sin(a)), n: v3(Math.cos(a), 0, Math.sin(a)) }; }
  s -= Math.PI * R;
  return { p: v3(-A + s, 0, -R), n: v3(0, 0, -1) };
}
const PERIM = 4 * A + 2 * Math.PI * RS, GAP = 1.05; // 딜러 양옆 자리를 띄워서 1·9번 사람이 딜러와 겹치지 않게
const DEAL_GAP = 0.34, PITCH_T = 0.48; // 딜링 간격, 딜러 손 한 번 던지는 동작 시간
const SHUF_CT = 0.022 * 0.75 / 52; // 덱(손에 쥐는 크기) 한 장 두께
function seatParam(i) { return GAP + i * (PERIM - 2 * GAP) / (NSEAT - 1); }
function seatXform(i) {
  const { p, n } = stadium(seatParam(i));
  const pos = p.clone();
  const f = v3(0, 0, -0.2).sub(pos).setY(0).normalize().lerp(n.clone().negate(), 0.8).normalize();
  return { pos, yaw: Math.atan2(f.x, f.z), n };
}
// 컵홀더 위치: 좌석 기준 자리에서 테이블 곡률을 따라 음료칸 한가운데로 맞춤 (자리마다 레일에 박히지 않게)
function mugWorld(i) {
  const c = seatToWorld(seatXform(i), SEAT.mug);
  const ax = Math.max(-A, Math.min(A, c.x)), dx = c.x - ax, dz = c.z, d = Math.hypot(dx, dz) || 1;
  const want = (RF + RO - RAIL_W) / 2; // 음료칸 중앙
  return v3(ax + dx / d * want, c.y, dz / d * want);
}
// 칩 스택: 테이블 곡률 때문에 음료칸(컵홀더)에 걸치지 않도록 펠트 안쪽으로
function stackWorld(i) {
  const c = seatToWorld(seatXform(i), SEAT.stack);
  const ax = Math.max(-A, Math.min(A, c.x)), dx = c.x - ax, dz = c.z, d = Math.hypot(dx, dz) || 1;
  const lim = RF - 0.05; // 가장 넓은 더미 반경 + 여유
  return d > lim ? v3(ax + dx / d * lim, c.y, dz / d * lim) : c;
}
function seatToWorld(xf, l) {
  const c = Math.cos(xf.yaw), s = Math.sin(xf.yaw);
  return v3(xf.pos.x + l.x * c + l.z * s, l.y, xf.pos.z - l.x * s + l.z * c);
}

// shape 좌표 (x, y=-z). notchExtra: 딜러 쪽 파임을 더 깊게(펠트를 레일까지)
function tableShape(r, ShapeCls = THREE.Shape, notchR = null) {
  const s = new ShapeCls();
  const rad = notchR ?? (NOTCH_R0 + RO - r);
  const xn = Math.sqrt(Math.max(0.0001, rad * rad - (NOTCH_CY - r) ** 2));
  s.moveTo(-A, -r); s.lineTo(A, -r);
  s.absarc(A, 0, r, -Math.PI / 2, Math.PI / 2, false);
  s.lineTo(xn, r);
  s.absarc(0, NOTCH_CY, rad, Math.atan2(r - NOTCH_CY, xn), Math.atan2(r - NOTCH_CY, -xn), true);
  s.lineTo(-A, r);
  s.absarc(-A, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  // 직선과 호가 만나는 곳에 (부동소수 오차로) 거의 같은 점이 두 번 생기면 압출 모서리(베벨)가 그 자리에서 꺾여 계단처럼 보임 → 겹친 점 제거
  const pts = [];
  for (const p of s.getPoints(40)) if (!pts.length || pts[pts.length - 1].distanceTo(p) > 1e-6) pts.push(p);
  if (pts.length > 1 && pts[0].distanceTo(pts[pts.length - 1]) <= 1e-6) pts.pop();
  return new ShapeCls(pts);
}

// 레일·음료 칸·앞판(스타디움 고리)용: 나뭇결이 테이블을 따라 돌게 UV를 둘레 길이로 다시 잡고,
// 곡면이 각져 보이거나 직선·곡선 이음부에서 하이라이트가 끊기지 않게 옆면 법선을 매끄럽게 계산
const RING_P = 4 * A + 2 * Math.PI * RO; // 둘레 (기준 반지름)
function ringParam(x, y) {
  if (x >= -A && x <= A) return y < 0 ? x + A : 2 * A + Math.PI * RO + (A - x);
  if (x > A) return 2 * A + RO * (Math.atan2(y, x - A) + Math.PI / 2);
  const f = Math.atan2(y, x + A);
  return 4 * A + Math.PI * RO + RO * (f > 0 ? f - Math.PI / 2 : f + Math.PI * 1.5);
}
// 넓이가 0인 삼각형(점 세 개가 한 줄) 빼기: 딜러 쪽에서 음료 칸이 폭 0으로 끝나는 곳에 생김.
// 이런 삼각형은 법선이 (0,0,0)이라, 화면에서 비스듬히 한 줄로 그려지는 순간 셰이더가 0 벡터를 정규화해 NaN 픽셀이 됨
// → 화질 높음의 빛번짐(bloom)이 NaN을 크게 번지게 해서 9·1번 자리에서 딜러 쪽을 볼 때 화면이 깜빡였음
function dropFlatTris(g) {
  const pos = g.attributes.position, nor = g.attributes.normal, n = pos.count;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const keep = new Uint8Array(n / 3);
  let kept = 0;
  for (let t = 0; t < n / 3; t++) {
    a.fromBufferAttribute(pos, t * 3); b.fromBufferAttribute(pos, t * 3 + 1).sub(a); c.fromBufferAttribute(pos, t * 3 + 2).sub(a);
    let ok = b.cross(c).lengthSq() > 1e-16;
    if (ok && nor) for (let k = 0; k < 3; k++) if (Math.abs(nor.getX(t * 3 + k)) + Math.abs(nor.getY(t * 3 + k)) + Math.abs(nor.getZ(t * 3 + k)) < 1e-6) ok = false;
    if (ok) { keep[t] = 1; kept++; }
  }
  if (kept * 3 === n) return g;
  for (const name of Object.keys(g.attributes)) {
    const at = g.attributes[name], sz = at.itemSize, src = at.array, dst = new src.constructor(kept * 3 * sz);
    let o = 0;
    for (let t = 0; t < n / 3; t++) if (keep[t]) { dst.set(src.subarray(t * 3 * sz, (t + 1) * 3 * sz), o); o += 3 * sz; }
    g.setAttribute(name, new THREE.BufferAttribute(dst, sz, at.normalized));
  }
  // 재질 묶음(그룹) 범위도 남은 삼각형 기준으로
  const before = new Uint32Array(n / 3 + 1); for (let t = 0; t < n / 3; t++) before[t + 1] = before[t] + keep[t];
  const groups = g.groups.map(gr => ({ start: before[gr.start / 3] * 3, count: (before[(gr.start + gr.count) / 3] - before[gr.start / 3]) * 3, materialIndex: gr.materialIndex }));
  g.clearGroups(); for (const gr of groups) if (gr.count) g.addGroup(gr.start, gr.count, gr.materialIndex);
  return g;
}
function ringFinish(g, rep) {
  dropFlatTris(g);
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
  const N = Math.max(1, Math.round(RING_P * rep)); // 정수 번 반복 → 한 바퀴 돌아온 곳에서도 결이 이어짐
  const tmp = new THREE.Vector2(), cand = new THREE.Vector2();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const cx = Math.max(-A, Math.min(A, x));
    tmp.set(x - cx, y); const d = tmp.length();
    let sp = ringParam(x, y);
    // 둘레 끝(0 ↔ 한 바퀴)에서 한 삼각형 안에 두 값이 섞이지 않게: 삼각형 단위로 아래에서 보정
    uv.setXY(i, sp / RING_P * N, (d + z) * rep);
    // 법선: 수평 성분 방향만 해석적으로 (위·아래 성분은 원래 면 그대로)
    const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i), h = Math.hypot(nx, ny);
    if (h < 1e-3) continue;
    const dir = d > 1e-6 ? tmp.clone().divideScalar(d) : new THREE.Vector2(0, Math.sign(y) || 1);
    cand.set(x, y - NOTCH_CY); const nd = cand.length(); if (nd > 1e-6) cand.divideScalar(nd);
    const dotA = dir.x * nx + dir.y * ny, dotB = y > 0 && Math.abs(x) < NOTCH_W + 0.2 ? cand.x * nx + cand.y * ny : 0;
    const use = Math.abs(dotB) > Math.abs(dotA) ? cand : dir, sg = Math.sign(use === cand ? dotB : dotA) || 1;
    if (Math.abs(use === cand ? dotB : dotA) / h < 0.6) continue; // 해석 방향과 많이 다르면(옆 끝면 등) 그대로
    nor.setXYZ(i, use.x * sg * h, use.y * sg * h, nz);
  }
  // 둘레 시작점(왼쪽 앞 모서리)을 가로지르는 삼각형: u가 0과 N으로 갈라지면 작은 쪽을 N만큼 올림
  for (let t = 0; t < pos.count; t += 3) {
    const us = [uv.getX(t), uv.getX(t + 1), uv.getX(t + 2)];
    if (Math.max(...us) - Math.min(...us) > N / 2) for (let k = 0; k < 3; k++) if (us[k] < N / 2) uv.setX(t + k, us[k] + N);
  }
  uv.needsUpdate = true; nor.needsUpdate = true;
}

// ---------- 칩 ----------
const HQ = QUALITY !== 'low'; // 화질 높음 (조명을 받는 재질·질감)
const chipGeo = new THREE.CylinderGeometry(CHIP_R, CHIP_R, CHIP_H, 40);
const chipMats = {};
function chipMat(denom) {
  if (!chipMats[denom]) {
    const [, c, sp, l] = DENOM_BY[denom];
    let side, top;
    if (HQ) { // 높음: 반질한 세라믹 칩 (가장자리 무늬가 살짝 도드라짐)
      const st = TX.chipSideTexture(c, sp), tt = TX.chipTopTexture(c, sp, l);
      side = new THREE.MeshPhysicalMaterial({ map: st, roughness: 0.5, clearcoat: 0.5, clearcoatRoughness: 0.3, normalMap: TX.normalFrom(st, 1.2) });
      top = new THREE.MeshPhysicalMaterial({ map: tt, roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.25, normalMap: TX.normalFrom(tt, 0.8), normalScale: new THREE.Vector2(0.5, 0.5) });
    } else {
      side = new THREE.MeshStandardMaterial({ map: TX.chipSideTexture(c, sp), roughness: 0.6 });
      top = new THREE.MeshStandardMaterial({ map: TX.chipTopTexture(c, sp, l), roughness: 0.55 });
    }
    chipMats[denom] = [side, top, top];
  }
  return chipMats[denom];
}
let MAX_DENOM = 100;
function setChipScale(bb) { MAX_DENOM = Math.max(1, bb * 25); } // 100/200이면 5000칩까지
function breakdown(amount) {
  const out = [];
  // 큰 금액은 칩 1000어치는 남기고 나머지를 플라크로
  if (MAX_DENOM >= 1000 && amount > 20000) {
    let pa = Math.floor((amount - 10000) / 2500) * 2500; // 1만어치는 칩으로 남기고 나머지는 큰 플라크부터
    for (const [v] of PLAQUES) { const n = Math.floor(pa / v); if (n > 0) { out.push({ n, d: v, plaque: true }); pa -= n * v; amount -= n * v; } }
  }
  for (const [v] of DENOMS) {
    if (v > MAX_DENOM) continue;
    const n = Math.floor(amount / v);
    if (n > 0) { out.push({ n, d: v }); amount -= n * v; }
  }
  return out;
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _qa = new THREE.Quaternion();
function makePile(amount, { cap = 18, maxCols = 8, row = false } = {}) {
  const g = new THREE.Group();
  if (amount <= 0) return g;
  let cols = [];
  const parts = breakdown(amount);
  const plaques = parts.filter(p => p.plaque);
  for (const p of parts.filter(p => !p.plaque)) {
    let n = p.n;
    while (n > 0) { const k = Math.min(cap, n); cols.push({ d: p.d, k }); n -= k; }
  }
  if (cols.length > maxCols) {
    const merged = {};
    for (const c of cols) { merged[c.d] = merged[c.d] || { ...c, k: 0 }; merged[c.d].k += c.k; }
    cols = Object.values(merged).map(c => ({ ...c, k: Math.min(c.k, 40) })).slice(0, maxCols);
  }
  const offs = [[0, 0], [1, 0], [0.5, 0.87], [-0.5, 0.87], [-1, 0], [-0.5, -0.87], [0.5, -0.87], [1.5, 0.87]];
  cols.forEach((col, i) => {
    const im = new THREE.InstancedMesh(chipGeo, chipMat(col.d), col.k);
    let [ox, oz] = offs[i % offs.length];
    if (row) { const per = Math.min(cols.length, 4); ox = (per - 1) / 2 - (i % 4); oz = Math.floor(i / 4) * 1.05; } // 4줄씩, 넘치면 테이블 안쪽으로 (펠트 밖으로 안 나가게)
    for (let j = 0; j < col.k; j++) {
      _e.set(0, Math.random() * 6.28, 0); _q.setFromEuler(_e);
      _m.compose(v3(ox * CHIP_R * 2.1 + (Math.random() - 0.5) * 0.002, CHIP_H / 2 + j * CHIP_H, oz * CHIP_R * 2.1 + (Math.random() - 0.5) * 0.002), _q, v3(1, 1, 1));
      im.setMatrixAt(j, _m);
    }
    im.castShadow = true; im.receiveShadow = true;
    g.add(im);
  });
  // 플라크는 칩 옆에 따로 겹쳐 쌓음. 한 줄에 PL_CAP장까지, 넘치면 옆·안쪽으로 줄을 더 놓고 (예전엔 큰 판돈에서 한 줄로 천장까지 솟음)
  let py = 0;
  plaques.forEach(pl => {
    const n = Math.max(0, Math.min(pl.n, PL_CAP * 4 - py));
    if (!n) return;
    const im = new THREE.InstancedMesh(plaqueGeo, plaqueMat(pl.d), n);
    for (let j = 0; j < n; j++) {
      const c = Math.floor(py / PL_CAP), lv = py % PL_CAP;
      _e.set(0, Math.PI + (Math.random() - 0.5) * 0.12, 0); _q.setFromEuler(_e); // 글씨가 칩 주인(플레이어 쪽)에서 바로 읽히게 (예전엔 내 스택 '1000'이 '0001'로 거꾸로)
      _m.compose(v3(-CHIP_R * 2.2 - PL_W / 2 - (c % 2) * (PL_W + 0.008) + (Math.random() - 0.5) * 0.004, PL_H / 2 + lv * PL_H, Math.floor(c / 2) * (PL_D + 0.008) + (Math.random() - 0.5) * 0.004), _q, v3(1, 1, 1));
      im.setMatrixAt(j, _m); py++;
    }
    im.castShadow = true; im.receiveShadow = true;
    g.add(im);
  });
  return g;
}
function disposePile(g) { if (!g) return; g.parent?.remove(g); g.traverse(o => o.isInstancedMesh && o.dispose()); }

// ---------- 휘어지는 카드 ----------
const backMat = new THREE.MeshStandardMaterial({ map: TX.cardBack(), roughness: HQ ? 0.5 : 0.4, side: THREE.FrontSide, alphaTest: 0.5 });
class Card3D {
  constructor(scene) {
    const g = new THREE.PlaneGeometry(CW, CL, 10, 14);
    g.rotateX(-Math.PI / 2);
    this.topGeo = g;
    this.botGeo = g.clone();
    const idx = this.botGeo.index.array;
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    const uv = this.botGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    this.base = Float32Array.from(g.attributes.position.array);
    // 앞면은 조명·톤매핑 영향을 받지 않게 해서 인쇄된 색 그대로 선명하게
    // 높음: 앞면도 램프 빛과 그림자를 받는 종이 (어두운 쪽에서도 읽히게 자체 밝기를 조금 줌)
    this.faceMat = HQ ? new THREE.MeshStandardMaterial({ map: TX.cardBack(), roughness: 0.55, emissive: '#ffffff', emissiveMap: TX.cardBack(), emissiveIntensity: 0.12, alphaTest: 0.5 })
      : new THREE.MeshBasicMaterial({ map: TX.cardBack(), color: '#f4f4f4', toneMapped: false, alphaTest: 0.5 });
    this.top = new THREE.Mesh(this.topGeo, backMat);
    this.bot = new THREE.Mesh(this.botGeo, this.faceMat);
    this.top.castShadow = true; this.bot.castShadow = true; this.top.receiveShadow = true;
    this.group = new THREE.Group();
    this.group.rotation.order = 'YXZ';
    this.group.add(this.top, this.bot);
    this.group.visible = false;
    scene.add(this.group);
    this.setPeelDir(0);
    this.pos = v3(0, TABLE_Y, 0); this.yaw = 0; this.flip = 0; this.card = null;
    this.bendV = -1;
    this.setBend(0);
    this.busy = false;
  }
  // 휘는 방향: 카드가 좌석 기준으로 a만큼 돌아가 있어도 항상 '내 쪽'으로 들리게 (두 장이 같은 축으로 휘어 겹치지 않음)
  setPeelDir(a) {
    this.peel = new THREE.Vector2(Math.sin(a), -Math.cos(a));
    let dmax = 0;
    for (let i = 0; i < this.base.length; i += 3) dmax = Math.max(dmax, this.base[i] * this.peel.x + this.base[i + 2] * this.peel.y);
    this.hinge = -dmax * 0.3; // 카드 절반 넘게 들어 올림
    this.bendV = -1;
  }
  setFace(card) {
    if (this.card === card) return;
    this.card = card;
    this.faceMat.map = card ? TX.cardFace(card) : TX.cardBack();
    if (this.faceMat.emissiveMap) this.faceMat.emissiveMap = this.faceMat.map;
    this.faceMat.needsUpdate = true;
  }
  setBend(s, tight = 1) {
    s = Math.max(0, Math.min(1, s));
    const key = s * 10 + tight;
    if (Math.abs(key - this.bendV) < 0.002) return;
    this.bendV = key;
    const r = s > 0.001 ? 0.11 / (s * tight) : 1e9; // 모서리를 3cm쯤만 들춤 (예전엔 카드 절반이 말려 올라가 손이 카드를 뚫었음)
    this.bendS = s; this.bendR = r;
    const PL = this.peel, tp = this.topGeo.attributes.position, bp = this.botGeo.attributes.position, b = this.base;
    for (let i = 0, v = 0; i < b.length; i += 3, v++) {
      const x = b[i], z = b[i + 2];
      const d = x * PL.x + z * PL.y - this.hinge;
      if (d > 0 && s > 0.001) {
        const th = d / r, al = r * Math.sin(th), up = r * (1 - Math.cos(th));
        const nx = x - PL.x * d + PL.x * al, nz = z - PL.y * d + PL.y * al;
        const sn = Math.sin(th), cs = Math.cos(th);
        tp.setXYZ(v, nx, up + CH, nz);
        bp.setXYZ(v, nx + PL.x * sn * CH, up + CH - cs * CH, nz + PL.y * sn * CH);
      } else {
        tp.setXYZ(v, x, CH, z);
        bp.setXYZ(v, x, 0, z);
      }
    }
    tp.needsUpdate = bp.needsUpdate = true;
    this.topGeo.computeVertexNormals(); this.botGeo.computeVertexNormals();
  }
  apply() {
    this.group.position.set(this.pos.x, this.pos.y + Math.sin(this.flip * Math.PI) * 0.05 * this.group.scale.x, this.pos.z);
    if (this.near) this.group.position.add(this.near); // 카드 볼 때 내 쪽으로 당김 (보이는 위치만)
    this.group.rotation.set(0, this.yaw, this.flip * Math.PI);
  }
  hide() { this.group.visible = false; this.busy = false; this.setBend(0); }
}

// ---------- 애니메이션 ----------
const anims = [];
function anim(dur, delay, fn, done) { anims.push({ t: -delay, dur, fn, done, started: false }); }
let wclock = 0;
function updateAnims(dt) {
  wclock += dt;
  // 등록 순서대로 처리 (프레임이 길게 끊겨도 먼저 시작한 동작이 먼저 끝나야 결과가 맞음)
  const list = anims.splice(0);
  const keep = [];
  for (const a of list) {
    a.t += dt;
    if (a.t < 0) { keep.push(a); continue; }
    const u = Math.min(1, a.t / a.dur);
    a.fn(u, !a.started); a.started = true;
    if (u >= 1) a.done && a.done(); else keep.push(a);
  }
  anims.unshift(...keep); // done 안에서 새로 등록된 동작은 뒤에 그대로
}
// 게임 시계 기준으로 나중에 실행 (setTimeout은 실제 시간이라 프레임이 끊기면 카드·칩 애니메이션과 어긋남)
function later(sec, fn) { const a = { t: -Math.max(0, sec), dur: 0.0001, started: false, cancel: false, fn: (u, f) => { if (f && !a.cancel) fn(); } }; anims.push(a); return a; }
const ease = u => 1 - Math.pow(1 - u, 3);
function moveCard(card, to, { yaw, flip, dur = 0.4, delay = 0, arc = 0.02, spin = 0, from = null, done } = {}) {
  let p0, y0, f0;
  card.busy = true;
  const gen = card.gen; // 새 핸드로 카드를 다시 쓰기 시작하면(gen 변경) 지난 동작은 멈춤
  anim(dur, delay, (u, first) => {
    if (card.gen !== gen) return;
    if (first) {
      p0 = (typeof from === 'function' ? from() : from) || card.pos.clone();
      y0 = card.yaw; f0 = card.flip;
      card.group.visible = true;
    }
    const e = ease(u);
    card.pos.lerpVectors(p0, to, e);
    card.pos.y += Math.sin(u * Math.PI) * arc;
    if (yaw != null) card.yaw = y0 + (yaw - y0) * e + (1 - e) * spin;
    if (flip != null) card.flip = f0 + (flip - f0) * e;
    card.apply();
  }, () => { if (card.gen !== gen) return; card.busy = false; done && done(); });
}
function movePile(obj, to, dur, delay, arc = 0.03, done) {
  let p0;
  anim(dur, delay, (u, first) => {
    if (first) p0 = obj.position.clone();
    obj.position.lerpVectors(p0, to, ease(u));
    obj.position.y += Math.sin(u * Math.PI) * arc;
  }, done);
}

function hash(s) { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % 997; }

// ---------- 좌석 ----------
class SeatView {
  constructor(world, idx) {
    this.world = world; this.idx = idx;
    const xf = seatXform(idx);
    this.group = new THREE.Group();
    this.group.position.copy(xf.pos);
    this.yaw = xf.yaw;
    this.group.rotation.y = this.yaw;
    world.scene.add(this.group);
    this.group.add(world.makeChair());
    this.group.updateMatrixWorld(true);
    this.char = null;
    this.cards = [new Card3D(world.scene), new Card3D(world.scene)];
    this.cards[0].setPeelDir(-0.13); this.cards[1].setPeelDir(0.13);
    this.mugLocal = this.group.worldToLocal(mugWorld(idx)); this.mugLocal.y = SEAT.mug.y;
    this.stackLocal = this.group.worldToLocal(stackWorld(idx)); this.stackLocal.y = SEAT.stack.y;
    this.mug = world.makeMug(); this.mug.position.copy(this.mugLocal); this.mug.visible = false;
    this.group.add(this.mug);
    this.stackPile = null; this.betPile = null;
    this.shown = { chips: -1, bet: 0 };
    const [cv, g] = TX.labelCanvas();
    this.labelG = g;
    this.labelTex = new THREE.CanvasTexture(cv); this.labelTex.colorSpace = THREE.SRGBColorSpace;
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.labelTex, depthTest: false, transparent: true, sizeAttenuation: false }));
    this.label.scale.set(0.2, 0.075, 1);
    this.label.position.set(0, 1.56, -0.04); // 머리 위 (얼굴·몸을 가리지 않게)
    this.label.renderOrder = 10; this.label.visible = false;
    this.group.add(this.label);
    this.labelKey = '';
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.32), world.glowMat.clone());
    this.glow.rotation.x = -Math.PI / 2; this.glow.position.set(0, TABLE_Y + 0.003, 0.615); this.glow.visible = false;
    this.group.add(this.glow);
    this.shuffleChips = new THREE.Group();
    // 두 색 칩 더미 (5개씩) — 사진처럼 50(파랑)·100(검정)이 기본, 내 칩 구성에 맞춰 바뀜
    for (let i = 0; i < 8; i++) { const m = new THREE.Mesh(chipGeo, chipMat(i < 4 ? 500 : 1000)); m.castShadow = true; this.shuffleChips.add(m); }
    this.shuffleChips.position.copy(SEAT.shuffle); this.shuffleChips.visible = false;
    this.group.add(this.shuffleChips);
    // 시선 판정용 (보이지 않음)
    const hm = new THREE.MeshBasicMaterial({ visible: false });
    this.stackHit = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.22, 10), hm);
    this.stackHit.position.copy(this.stackLocal).add(v3(0, 0.08, 0));
    this.betHit = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.12, 10), hm);
    this.betHit.position.copy(SEAT.bet).add(v3(0, 0.04, 0));
    this.group.add(this.stackHit, this.betHit);
    this.stackHit.userData = { kind: 'stack', sv: this }; this.betHit.userData = { kind: 'bet', sv: this };
    this.inMuck = false;
  }

  local(v) { return this.group.localToWorld(v.clone()); }
  stackWorld() { return this.local(this.stackLocal); }
  betWorld() { return this.local(SEAT.bet); }
  buttonWorld() { return this.local(SEAT.button).add(v3(0, 0.006, 0)); }
  buttonYaw() { return this.yaw - Math.PI / 2; } // DEALER 글자가 그 자리 사람 쪽에서 바로 읽히게
  cardSpot(i) {
    // 두 장을 살짝 어긋나게 겹쳐 둠 (위 카드가 왼쪽·바깥쪽으로)
    const ph = SEAT.cardYaw, ox = i ? -0.034 : 0, oz = i ? -0.003 : 0; // 위 카드는 오른쪽으로 1/3쯤 어긋나게
    const x = ox * Math.cos(ph) + oz * Math.sin(ph), z = -ox * Math.sin(ph) + oz * Math.cos(ph);
    const p = this.local(SEAT.cards.clone().add(v3(x, 0.0012 + i * 0.0045, z))); // 두 장 높이 차이를 둬서 깜빡임(겹침) 방지
    // 왼쪽 카드는 왼쪽으로, 오른쪽 카드는 오른쪽으로 살짝 벌려서 두 장의 무늬가 다 보이게
    return { pos: p, yaw: this.yaw + ph + (i ? 0.13 : -0.13) }; // 들린 쪽에서 볼 때 왼쪽 카드는 왼쪽, 오른쪽 카드는 오른쪽으로 기울어 보임
  }

  // anim: 빈자리에 새로 앉거나(일어나 떠나는) 순간이면 앉는/일어서는 동작을 보여줌 (처음 화면을 열 때는 그냥 앉아 있음)
  setPlayer(p, isSelf, anim = false) {
    const key = p ? `${p.name}|${p.color}|${p.avatar}|${isSelf}|${p.made ? JSON.stringify(p.made) : ''}` : '';
    if (key === this.playerKey) return;
    this.playerKey = key;
    if (this.leaving) { this.group.remove(this.leaving.root); this.leaving = null; }
    if (this.char) {
      const old = this.char; this.char = null;
      if (anim && !p && !this.isSelf) { this.leaving = old; old.startEnter(-1, () => { if (this.leaving === old) { this.group.remove(old.root); this.leaving = null; this.mug.visible = !!this.char; } }); }
      else this.group.remove(old.root);
    }
    if (p) {
      const ch = this.char = new Character({ color: p.color || '#3a6ea5', seed: hash(p.name) + this.idx, isSelf, made: p.made || null });
      ch.mugPos = this.mugLocal.clone(); ch.stackPos = this.stackLocal.clone();
      this.group.add(ch.root);
      const enter = anim && !isSelf;
      let go = null;
      // 실사 아바타를 받는 동안엔 숨겨 두었다가(도형 몸이 잠깐 보였다 바뀌는 것 방지) 받으면 그 몸으로 나타남
      // 새로 앉는 사람은 서서 나타나 앉고, 처음 방에 들어올 때 이미 앉아 있던 사람은 앉은 채로 스르르 나타남
      if (enter || avatarsEnabled) {
        ch.root.visible = false;
        go = () => { if (go && this.char === ch) { go = null; if (enter) ch.startEnter(1); else if (isSelf) ch.root.visible = true; else ch.startEnter(0); } };
        if (avatarsEnabled) later(6, () => go?.()); else go();
      }
      if (avatarsEnabled) {
        const name = PLAYER_AVATARS.includes(p.avatar) ? p.avatar : PLAYER_AVATARS[hash(p.name) % PLAYER_AVATARS.length];
        loadAvatar(name).then(src => { if (this.char === ch) { const body = new AvatarBody(src, { firstPerson: isSelf }); if (p.made) { try { customizeBody(body, name, p.made, AVATAR_LOOKS[name]); } catch (e) { console.warn('made', e); } } ch.attachBody(body); go?.(); } }).catch(e => { console.warn('avatar', e); go?.(); });
      }
    }
    this.isSelf = isSelf;
    this.mug.visible = !!p || !!this.leaving; // 일어나 떠나는 동안엔 잔도 그대로
  }

  updateLabel(p, active, progress) {
    if (!p || this.isSelf) { this.label.visible = false; return; }
    this.label.visible = true;
    const key = [p.name, p.handName || p.lastAction, active, progress != null ? Math.round(progress * 40) : '', p.connected, p.sitOut].join('|');
    if (key === this.labelKey) return;
    this.labelKey = key;
    TX.drawLabel(this.labelG, { name: p.name, action: p.handName || p.lastAction, active, progress, color: p.color, away: !p.connected || p.sitOut });
    this.labelTex.needsUpdate = true;
  }

  placeCardsInstant(show) {
    this.cards.forEach((c, i) => {
      c.gen = (c.gen || 0) + 1; c.revealing = false; // 걸려 있던 딜·공개 동작이 바로 맞춘 자리를 다시 옮기지 않게
      if (!show) { c.hide(); return; }
      c.busy = false; // 걸려 있던 동작을 멈췄으니 '움직이는 중' 표시도 풂 (남으면 수거에서 빠져 테이블에 남았음)
      const s = this.cardSpot(i);
      c.pos.copy(s.pos); c.yaw = s.yaw; c.flip = 0; c.apply(); c.group.visible = true;
    });
  }

  // 손 위치 (월드): 실사 아바타면 손바닥, 아니면 포즈 목표점
  tipWorld(k) {
    const ch = this.char;
    if (ch.body) return this.group.localToWorld(ch.body.fingertip(ch, k));
    return this.group.localToWorld(ch.cur[k + 'H'].clone());
  }
  handWorld(k) {
    const ch = this.char;
    // palm·cur 좌표는 캐릭터 root 기준 (일어서거나 앞으로 나오면 root가 자리 group에서 움직임)
    ch.root.updateWorldMatrix(true, false);
    if (ch.body) return ch.root.localToWorld(ch.body.palm(ch, k).p);
    return ch.root.localToWorld(ch.cur[k + 'H'].clone());
  }

  update(dt, t) {
    const ch = this.char;
    if (ch) ch.update(dt, t);
    this.leaving?.update(dt, t);
    const bf = this.betFollow;
    if (bf) {
      const os = ch?.oneShot;
      if (!ch || os !== bf.os) { bf.pile.position.copy(bf.to); this.betFollow = null; }
      else {
        bf.both = os.name === 'allin';
        const u = os.t / os.dur, [g0, g1] = bf.both ? [0.27, 0.66] : [0.3, 0.7];
        // 칩은 항상 테이블 위에서, 손가락 끝 바로 앞에 붙어 밀려감 (위에서 봐도 손 앞에 칩이 보이게, 공중으로 들리지 않게)
        const tip = bf.both ? this.tipWorld('l').lerp(this.tipWorld('r'), 0.5) : this.tipWorld('l');
        const dir = bf.to.clone().sub(bf.from).setY(0).normalize();
        const tgt = v3(tip.x, TABLE_Y, tip.z).addScaledVector(dir, 0.026);
        const lc = this.group.worldToLocal(tgt.clone()); if (lc.z < 0.47) { lc.z = 0.47; tgt.copy(this.group.localToWorld(lc)); } // 펠트 밖(레일)으로 안 나가게
        // 손가락이 칩 뒤에 닿는 순간부터 같이 움직임 (그 전엔 스택 옆 제자리)
        if (!bf.grab && u >= g0 - 0.06 && (tgt.distanceTo(bf.from) < 0.03 || u >= g0 + 0.06)) bf.grab = true;
        if (!bf.grab) bf.pile.position.copy(bf.from);
        else if (u < g1) {
          bf.pile.position.lerp(tgt, Math.min(1, dt * 20));
        } else {
          // 손을 뗀 자리에 그대로 내려놓음 (칩이 혼자 미끄러져 가지 않게)
          // 손을 떼면 밀던 힘으로 베팅 라인 너머(내 칸 밖)까지 미끄러져 멈춤
          if (!bf.released) {
            bf.released = true; const lc = this.group.worldToLocal(bf.pile.position.clone().setY(TABLE_Y));
            lc.z = Math.max(lc.z, SEAT.bet.z); bf.to = this.group.localToWorld(lc);
          }
          bf.pile.position.lerp(bf.to, Math.min(1, dt * 9));
        }
      }
    }
    const C = ch?.cur;
    // 카드 들춰보기: 엄지로 들어 올리면 카드가 휨
    const lift = C && !this.inMuck ? C.cardLift : 0;
    const pull = ch && ch.isSelf ? (this.world.peekPull ?? 0) * lift : 0; // (예전: 내 카드를 손보다 내 쪽으로 당겨 들춤 → 손이 카드에서 떨어져 허공에 떠 보였음. 이제 손이 카드를 감싼 채 그 자리에서 들춤)
    this.cards.forEach((c, i) => {
      if (c.busy || !c.group.visible || c.flip > 0.01) { if (c.near) { c.near = null; c.apply(); } return; }
      if (pull > 0.0005) { c.near = this.group.localToWorld(v3(0, pull * 0.12, -pull)).sub(this.group.localToWorld(v3(0, 0, 0))); c.apply(); }
      else if (c.near) { c.near = null; c.apply(); }
      c.setBend(lift * (i ? 1 : 0.95), (i ? 1 : 1.12) * (ch && ch.isSelf ? (this.world.selfTight ?? 4.5) : 1)); // 내 카드는 숫자가 보이게 더 들춤
    });
    const mw = C ? Math.min(1, Math.max(0, C.mugHeld)) : 0;
    // 잔을 잡으러 가는/내려놓는 동안: 손 안의 잔 자리가 컵홀더의 잔과 정확히 겹치도록 손 위치를 보정 → 잔이 손가락 사이로 미끄러지지 않음
    if (ch && ch.body && ch.oneShot && (ch.oneShot.name === 'drink' || ch.oneShot.name === 'beer')) {
      const { p, n } = ch.body.palm(ch, 'l');
      const hp0 = p.clone().addScaledVector(n, this.world.mugN ?? 0.065); hp0.y -= this.world.mugY ?? 0.065;
      const err = this.mugLocal.clone().sub(hp0);
      ch.mugCorr ||= v3(0, 0, 0);
      const uu = ch.oneShot.t / ch.oneShot.dur;
      if (err.length() < 0.12 && (uu < 0.2 || (uu > 0.74 && uu < 0.84))) ch.mugCorr.addScaledVector(err, Math.min(1, dt * 8)); // 잡기 직전·내려놓기 직전에만 보정
    } else if (ch && ch.mugCorr) ch.mugCorr.multiplyScalar(0.9);
    if (mw > 0.001) {
      // 잡는 순간 순간이동하지 않게: 컵홀더 위치 ↔ 손 안 위치를 잡는 정도(mw)로 섞음
      const hp = new THREE.Vector3(); let tilt = 0;
      if (ch.body) {
        const { p, n } = ch.body.palm(ch, 'l');
        tilt = Math.max(0, Math.min(1, (p.y - 0.95) / 0.25)); // 입 높이에 가까울수록 잔을 기울임
        hp.copy(p).addScaledVector(n, this.world.mugN ?? 0.065); hp.y -= this.world.mugY ?? 0.065;
      } else { const h = C.lH; hp.set(h.x - 0.02, h.y - 0.07, h.z + 0.03); tilt = Math.max(0, Math.min(1, (h.y - 0.95) / 0.25)); }
      // 잔은 손이 쥔 곳(잔 가운데 높이)을 축으로 기울임 → 기울여도 잔이 손에서 빠져나가거나 손가락을 뚫고 들어가지 않음
      // (예전엔 잔 바닥을 축으로 기울여, 마실 때 잔 몸통이 손에서 5cm쯤 밀려나 손과 잔이 겹쳐 보였음)
      const gy = this.world.mugY ?? 0.065;
      // 맥주 끼얹기: 잔 입구를 맞힐 사람 쪽(mugAimYaw)으로 확 기울임. 기울기 시작할 때 방향이 툭 바뀌지 않게 기울기에 맞춰 돌림
      const pour = Math.max(0, Math.min(1, C.mugPour || 0));
      this.mug.rotation.set((-1.0 * tilt * (1 - pour) + 1.9 * pour) * mw, (C.mugAimYaw || 0) * Math.min(1, pour * 4), 0, 'YXZ');
      hp.y += gy; hp.sub(v3(0, gy, 0).applyEuler(this.mug.rotation));
      this.mug.position.copy(this.mugLocal).lerp(hp, mw);
      this.mugLast = hp.clone();
      this.mugMw = mw;
    } else {
      // 내려놓는 순간: 손이 놓은 자리에 그대로 둠 (컵홀더 중심에서 3cm 이내) → 잔이 손가락 쪽으로 튀지 않게
      if (this.mugMw > 0 && this.mugLast) {
        this.mugHome ||= this.mugLocal.clone();
        const d = this.mugLast.clone().setY(this.mugHome.y).sub(this.mugHome); if (d.length() > 0.03) d.setLength(0.03);
        this.mugLocal.copy(this.mugHome).add(d);
        if (ch) ch.mugPos = this.mugLocal.clone();
      }
      this.mugMw = 0;
      this.mug.position.copy(this.mugLocal);
      this.mug.rotation.set(0, 0, 0, 'YXZ');
    }
    const sh = C && C.shuffle > 0.5;
    this.shuffleChips.visible = !!sh;
    if (sh && ch.body) { // 칩이 손 안에 오도록 손바닥 바로 아래에 둠
      const { p } = ch.body.palm(ch, 'r'), tip = ch.body.fingertip(ch, 'r');
      const fw = tip.clone().sub(p).setY(0); if (fw.lengthSq() < 1e-6) fw.set(0, 0, 1); fw.normalize();
      const sd = v3(fw.z, 0, -fw.x);
      const F = this.world.shufF ?? -0.005, S = this.world.shufS ?? 0.03; // 손바닥 아래(엄지 쪽으로 약간): 엄지와 새끼로 두 더미를 감싸고 엄지·검지 사이로 칩이 보이게
      const q = v3(p.x + fw.x * F + sd.x * S, TABLE_Y, p.z + fw.z * F + sd.z * S), h = SEAT.shuffle; // 좌석 기준 좌표
      // 손이 셔플 자리로 오는 중에도 칩은 셔플 자리 근처(펠트 위)에만 — 음료칸·레일로 끌려가지 않게
      q.x = h.x + Math.max(-0.07, Math.min(0.07, q.x - h.x)); q.z = h.z + Math.max(-0.05, Math.min(0.05, q.z - h.z));
      this.shuffleChips.position.set(q.x, TABLE_Y, q.z);
    } else this.shuffleChips.position.copy(SEAT.shuffle);
    if (sh) {
      // 칩 리플 셔플 (4+4): 나란히 둔 두 더미를 번갈아 끼워 한 더미로 → 위 절반을 옆으로 나눔 → 반복
      // 순서 변화: 색 분리 → 1개씩 번갈아 → 2개씩 번갈아 → 다시 색 분리 (3번마다 원래대로)
      const T = 2.4, cyc = Math.floor(t / T), p = (t / T) % 1, H = CHIP_H, D = CHIP_R * 1.02;
      let L = [0, 1, 2, 3], R = [4, 5, 6, 7]; // 아래→위 순서의 칩 번호
      for (let c = 0; c < cyc % 3; c++) { const m = []; for (let i = 0; i < 4; i++) m.push(L[i], R[i]); L = m.slice(0, 4); R = m.slice(4); }
      const merged = []; for (let i = 0; i < 4; i++) merged.push(L[i], R[i]);
      const posA = {}, posB = {}, posC = {};
      L.forEach((id, i) => (posA[id] = [D, i]));
      R.forEach((id, i) => (posA[id] = [-D, i]));
      merged.forEach((id, j) => { posB[id] = [0, j]; posC[id] = j < 4 ? [D, j] : [-D, j - 4]; });
      const sm = k => k * k * (3 - 2 * k);
      this.shuffleChips.children.forEach((m, id) => {
        let x, y, tilt = 0;
        if (p < 0.2) { [x, y] = posA[id]; }
        else if (p < 0.5) { const k = sm((p - 0.2) / 0.3); const [x0, y0] = posA[id], [x1, y1] = posB[id]; x = x0 + (x1 - x0) * k; y = y0 + (y1 - y0) * k; tilt = Math.sin(k * Math.PI) * (x0 > 0 ? 1 : -1); }
        else if (p < 0.62) { [x, y] = posB[id]; }
        else { // 위 절반을 들어서 옆으로
          const k = sm((p - 0.62) / 0.38); const [x0, y0] = posB[id], [x1, y1] = posC[id];
          const lifted = y0 >= 4;
          x = x0 + (x1 - x0) * k; y = y0 + (y1 - y0) * k + (lifted ? Math.sin(k * Math.PI) * 1.5 : 0);
        }
        m.position.set(x, H / 2 + y * H, 0);
        m.rotation.set(0, 0, 0.3 * tilt);
      });
      const ph = Math.floor((t / T) * 2);
      if (ph !== this._shT) { this._shT = ph; if (ph % 2) sfx.chips(5); }
    }
    if (C && C.tap > 0.5) {
      const k = Math.floor(t * 16 / (Math.PI * 2) * 4);
      if (k !== this._tapK) { this._tapK = k; sfx.tap(); }
    }
    if (this.glow.visible) {
      const w = this.world, mine = w.noSelfTurnLight && w.mySeat >= 0 && w.viewOf(w.mySeat) === this; // 내 차례 불빛을 끄면 내 자리 바닥 빛도 숨김
      this.glow.material.opacity = mine ? 0 : 0.45 + Math.sin(t * 4) * 0.2;
    }
  }
}

// ---------- 월드 ----------
export class World {
  constructor(canvas) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    // 품질: high(PC) / mid(휴대폰) / low(?q=low) — 배경은 항상 가볍게, 사람·카드·칩에만 비용을 씀
    this.q = QUALITY; this.low = QUALITY === 'low';
    r.setPixelRatio(Math.min(window.devicePixelRatio, { high: 2, mid: 1.5, low: 1 }[QUALITY]));
    r.shadowMap.enabled = !this.low;
    this.maxAniso = r.capabilities.getMaxAnisotropy(); setAnisotropy(this.maxAniso);
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.outputColorSpace = THREE.SRGBColorSpace;
    // 화질 '높음': 어두운 뒷방 + 램프 아래 테이블 (사진 같은 조명·재질·화면 효과). '낮음'은 예전처럼 밝고 가볍게
    this.hq = !this.low;
    const s = this.scene = new THREE.Scene();
    const bg = this.hq ? '#0c0907' : '#2a2018';
    s.background = new THREE.Color(bg);
    s.fog = new THREE.FogExp2(bg, this.hq ? 0.085 : 0.035);
    if (this.hq) { r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.1; }
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.03, 60);
    this.baseFov = 62;
    this.orbit = true;
    this.lastT = performance.now();
    this.time = 0;
    this.mySeat = -1;
    this.glowMat = this.makeGlowMat();
    // 주변 반사광 (실사 재질용, 한 번만 계산)
    if (this.hq) { s.environment = backroomEnvironment(r); s.environmentIntensity = 0.9; setDealerEnvironment(softEnvironment(r)); }
    this.buildRoom();
    this.buildTable();
    this.seats = Array.from({ length: NSEAT }, (_, i) => new SeatView(this, i));
    this.board = Array.from({ length: 5 }, () => { const c = new Card3D(s); c.group.scale.setScalar(BOARD_S); if (!HQ) c.faceMat.emissiveIntensity = 0.05; return c; });
    this.burns = Array.from({ length: 3 }, () => new Card3D(s));
    this.shownBoard = 0;
    this.potPile = null; this.shownPot = 0;
    this.buildDealer();
    this.dealerBtn = this.makeDealerButton();
    const hm = new THREE.MeshBasicMaterial({ visible: false });
    this.potHit = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.14, 12), hm);
    this.potHit.position.copy(POT_POS).add(v3(0, 0.05, 0));
    this.potHit.userData = { kind: 'pot' };
    s.add(this.potHit);
    this.raycaster = new THREE.Raycaster();
    this.state = null;
    this.turnEnd = 0;
    if (this.hq) {
      this.fx = new PostFX(r, s, this.camera, initialTier(QUALITY));
      this.autoFx = new AutoTier(ms => this.lowerFx(ms));
      if (/[?&]fx=/.test(location.search)) this.autoFx.tick = () => {}; // 주소로 단계를 정했으면 자동으로 내리지 않음 (검수용)
    }
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  makeGlowMat() {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d');
    const rg = x.createRadialGradient(64, 64, 4, 64, 64, 64);
    rg.addColorStop(0, 'rgba(255,200,90,0.9)'); rg.addColorStop(1, 'rgba(255,200,90,0)');
    x.fillStyle = rg; x.fillRect(0, 0, 128, 128);
    return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 });
  }

  buildRoom() {
    const s = this.scene;
    const hq = this.hq;
    const floorT = TX.plankTexture(); floorT.repeat.set(4, 4);
    const floorM = hq ? new THREE.MeshStandardMaterial({ map: floorT, normalMap: TX.normalFrom(floorT, 3), roughnessMap: TX.roughFrom(floorT, 0.45, 0.9), roughness: 1, color: '#c9b29a' }) : new THREE.MeshLambertMaterial({ map: floorT });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), floorM);
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; s.add(floor);
    const brick = TX.brickTexture(); brick.repeat.set(3, 1.5);
    const wallM = hq ? new THREE.MeshStandardMaterial({ map: brick, normalMap: TX.normalFrom(brick, 4), normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.92 }) : new THREE.MeshLambertMaterial({ map: brick });
    for (let i = 0; i < 4; i++) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(14, 5), wallM);
      w.position.y = 2.5; w.rotation.y = i * Math.PI / 2;
      w.position.x = Math.sin(i * Math.PI / 2) * -5.5; w.position.z = Math.cos(i * Math.PI / 2) * -5.5;
      s.add(w);
    }
    const shelfM = hq ? new THREE.MeshStandardMaterial({ map: TX.woodTexture('#3b2112'), roughness: 0.6 }) : new THREE.MeshLambertMaterial({ map: TX.woodTexture('#3b2112') });
    const stripM = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.72, 0.42).multiplyScalar(hq ? 3 : 1) });
    const bottleMats = {};
    const bottleCols = ['#3c6e2f', '#7a3d12', '#244a6e', '#8a7a2a', '#5e1d1d'];
    for (const [z, ry] of [[-5.3, 0], [5.3, Math.PI]]) for (let k = 0; k < 2; k++) {
      const g = new THREE.Group(); g.rotation.y = ry; s.add(g);
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(4, 0.05, 0.35), shelfM);
      shelf.position.set(0, 1.4 + k * 0.6, -5.3); g.add(shelf);
      if (hq) { const st = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.012, 0.02), stripM); st.position.set(0, 1.37 + k * 0.6, -5.17); g.add(st); } // 선반 아래 조명 줄 (병이 뒤에서 빛남)
      for (let b = 0; b < 14; b++) {
        const h = 0.25 + Math.random() * 0.15;
        const col = bottleCols[(b + k) % 5];
        const m = bottleMats[col] || (bottleMats[col] = hq ? new THREE.MeshStandardMaterial({ color: col, roughness: 0.12, metalness: 0.1, emissive: col, emissiveIntensity: 0.35, envMapIntensity: 1.6 }) : new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: 0.25 }));
        const bt = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, h, 12), m);
        bt.position.set(-1.8 + b * 0.27, 1.425 + k * 0.6 + h / 2, -5.25);
        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.03, 0.1, 8), m);
        neck.position.y = h / 2 + 0.05; bt.add(neck); g.add(bt);
      }
    }
    if (hq) { // 배경 네온 (빛번짐이 나는 진짜 네온관 + 벽을 물들이는 빛)
      const neon = new THREE.PointLight('#ff3050', 2.2, 5, 2); neon.position.set(-3, 2.5, -5.0); s.add(neon);
      const neon2 = new THREE.PointLight('#3a8cff', 1.4, 5, 2); neon2.position.set(3.5, 2, 5.0); s.add(neon2);
      const tube = (w, h, col, k) => {
        const sh = new THREE.Shape(), r = h / 2; sh.absarc(-w / 2 + r, 0, r, Math.PI / 2, Math.PI * 1.5); sh.absarc(w / 2 - r, 0, r, -Math.PI / 2, Math.PI / 2); sh.closePath();
        const pts = sh.getPoints(48).map(p => new THREE.Vector3(p.x, p.y, 0));
        return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 96, 0.012, 6, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k) }));
      };
      const n1 = tube(1.5, 0.42, '#ff2a4a', 4); n1.position.set(-3, 2.5, -5.47); s.add(n1);
      const n1b = tube(1.2, 0.2, '#ffd0d8', 3); n1b.position.set(-3, 2.5, -5.47); s.add(n1b);
      const n2 = tube(1.0, 0.3, '#3a9cff', 4); n2.position.set(3.5, 2.0, 5.47); n2.rotation.y = Math.PI; s.add(n2);
      // 양쪽 벽등 (방이 완전히 검게 묻히지 않게, 그림자 없는 약한 빛)
      for (const x of [-5.3, 5.3]) {
        const sc = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.32, 0.22), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.75, 0.48).multiplyScalar(2.5) }));
        sc.position.set(x, 2.2, 0); s.add(sc);
      }
    } else if (this.q === 'high') { // (예전 'high' 값은 이제 쓰지 않음)
      const neon = new THREE.PointLight('#ff4060', 1, 6, 2); neon.position.set(-3, 2.5, -4.8); s.add(neon);
      const neon2 = new THREE.PointLight('#40a0ff', 0.6, 6, 2); neon2.position.set(3.5, 2, 3.5); s.add(neon2);
    }
    // 높음: 방은 어둡게 두고 빛은 거의 램프에서만 (주변광은 환경맵이 대신함). 낮음: 예전처럼 방 전체를 고르게 밝힘
    this.lights = { spots: [] };
    s.add(this.lights.hemi = new THREE.HemisphereLight(hq ? '#ffe2c4' : '#fff6ea', hq ? '#3a2a1c' : '#6b5a48', hq ? 0.45 : 1.6));
    s.add(new THREE.AmbientLight('#ffffff', hq ? 0.0 : 0.35));
    const sun = new THREE.DirectionalLight(hq ? '#ffe6c2' : '#fff4e0', hq ? 0.35 : 1.1); // 천장 조명 (부드러운 그림자)
    const sm = hq ? 2048 : 1024;
    if (hq) sun.position.set(0.1, 4, 0.35); else sun.position.set(0.8, 4, 1.2);
    sun.castShadow = true; sun.shadow.mapSize.set(sm, sm);
    Object.assign(sun.shadow.camera, { left: -2.3, right: 2.3, top: 2.0, bottom: -2.0, near: 1.5, far: 6 }); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02; // 테이블 주변만 그림자
    if (hq) { sun.shadow.radius = 5; sun.shadow.blurSamples = 12; }
    s.add(sun); this.lights.sun = sun;
    // 긴 테이블이라 램프 2개
    for (const x of [-0.75, 0.75]) {
      const spot = hq ? new THREE.SpotLight('#ffd4a0', 14, 7, 0.7, 0.8, 2) : new THREE.SpotLight('#ffe2b8', 6, 8, 0.8, 0.6, 1.6);
      spot.position.set(x, 2.5, 0); spot.target.position.set(x * 0.8, 0, 0);
      spot.castShadow = false; spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -0.0004; spot.shadow.normalBias = 0.02;
      s.add(spot, spot.target); this.lights.spots.push(spot);
      const shadeM = hq ? new THREE.MeshStandardMaterial({ color: '#16271b', metalness: 0.7, roughness: 0.35 }) : new THREE.MeshLambertMaterial({ color: '#1b2a1f', side: THREE.DoubleSide });
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.34, 0.24, 32, 1, true), shadeM);
      shade.position.set(x, 2.6, 0); s.add(shade); (this.lamps = this.lamps || []).push(shade);
      if (hq) { // 갓 안쪽: 전구 빛을 받아 밝게
        const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.335, 0.235, 32, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.85, 0.62).multiplyScalar(1.6), side: THREE.BackSide }));
        inner.position.set(x, 2.6, 0); s.add(inner); this.lamps.push(inner);
      }
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), new THREE.MeshBasicMaterial({ color: hq ? new THREE.Color(1, 0.92, 0.75).multiplyScalar(12) : '#fff2cc' }));
      bulb.position.set(x, 2.54, 0); s.add(bulb); this.lamps.push(bulb);
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 2.5, 6), new THREE.MeshBasicMaterial({ color: '#111' }));
      cord.position.set(x, 3.95, 0); s.add(cord); this.lamps.push(cord);
    }
    const fill = new THREE.PointLight(hq ? '#ffd2a8' : '#ffb070', hq ? 2.0 : 0.6, hq ? 4 : 5, 2); fill.position.set(0, hq ? 1.3 : 1.7, 0); // 화질 높음: 펠트에서 튀어 올라 얼굴을 비추는 빛 느낌 s.add(fill); this.lights.fill = fill;
    // 딜러 얼굴·옷 보조등: 바 조명이 붉어서 검은 코트가 갈색, 짙은 머리가 빨갛게 보였음 → 앞 위에서 흰빛으로 딜러만 좁게 비춤
    const dk = new THREE.SpotLight('#fff3e6', hq ? 3.2 : 1.6, 3.2, 0.36, 0.7, 2);
    dk.position.set(0.25, 2.05, DEALER_POS.z + 1.25); dk.target.position.set(0, 1.12, DEALER_POS.z);
    dk.castShadow = false; s.add(dk, dk.target); this.lights.dealerKey = dk;
    // 지금 차례인 사람 칸을 비추는 불빛 (처음부터 넣어 두고 밝기만 바꿈 — 빛 개수가 바뀌면 모든 재질을 다시 만들어 화면이 멈칫함)
    this.turnLight = new THREE.SpotLight('#ffc768', 0, 2.2, 0.42, 0.55, 1.2); this.turnLightI = 7;
    this.turnLight.castShadow = false; s.add(this.turnLight, this.turnLight.target);
    const n = 260, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 3; pos[i * 3 + 1] = 0.9 + Math.random() * 1.6; pos[i * 3 + 2] = (Math.random() - 0.5) * 1.6; }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(pg, new THREE.PointsMaterial({ color: '#ffe2b0', size: 0.008, transparent: true, opacity: 0.0, depthWrite: false }));
    s.add(this.dust);
  }

  buildTable() {
    const s = this.scene;
    const ext = (outer, hole, depth, mat, y, bevel = 0, rep = 1) => {
      const sh = outer; sh.holes.push(hole);
      const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 40 });
      ringFinish(g, rep); if (mat.map) mat.map.repeat.set(1, 1);
      const m = new THREE.Mesh(g, mat);
      m.rotation.x = -Math.PI / 2; m.position.y = y; m.castShadow = true; m.receiveShadow = true;
      s.add(m); return m;
    };
    const railInnerR = NOTCH_R0 + RAIL_W; // 딜러 쪽은 음료 칸 없이 펠트가 레일까지
    // 펠트 (텍스처 윗면 + 두께)
    const feltT = this.feltTexture();
    this._feltRef = true;
    // 딜러 칩 트레이는 테이블에 매립 (실제 카지노처럼) → 딜러 팔·손이 트레이에 걸리지 않음
    const tz = -(NOTCH_CY - railInnerR) + 0.07; this.trayZ = tz;
    const feltShape = () => { const sh = tableShape(RF, THREE.Shape, railInnerR); const h = new THREE.Path(); const y0 = -tz - 0.058, y1 = -tz + 0.058; h.moveTo(-0.256, y0); h.lineTo(-0.256, y1); h.lineTo(0.256, y1); h.lineTo(0.256, y0); h.lineTo(-0.256, y0); sh.holes.push(h); return sh; };
    const hq = this.hq;
    // 높음: 펠트는 천처럼 (올 노멀맵 + 비스듬히 볼 때 은은하게 빛나는 sheen)
    const feltM = hq ? new THREE.MeshPhysicalMaterial({ map: feltT, roughness: 0.95, sheen: 1, sheenRoughness: 0.75, sheenColor: '#2f6e4b', normalMap: TX.feltFiberNormal(), normalScale: new THREE.Vector2(0.55, 0.55), envMapIntensity: 0.6 })
      : new THREE.MeshStandardMaterial({ map: feltT, roughness: 0.95 });
    if (hq) feltM.normalMap.repeat.set(26, 15);
    const felt = new THREE.Mesh(new THREE.ShapeGeometry(feltShape(), 40), feltM);
    const uv = felt.geometry.attributes.uv, p = felt.geometry.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + A + RF) / (2 * (A + RF)), (p.getY(i) + RF) / (2 * RF));
    felt.rotation.x = -Math.PI / 2; felt.position.y = TABLE_Y; felt.receiveShadow = true;
    s.add(felt); this.feltMesh = felt;
    const feltSide = new THREE.Mesh(new THREE.ExtrudeGeometry(feltShape(), { depth: 0.05, bevelEnabled: false, curveSegments: 40 }), new THREE.MeshStandardMaterial({ color: '#174a30', roughness: 1 }));
    feltSide.rotation.x = -Math.PI / 2; feltSide.position.y = TABLE_Y - 0.0505; s.add(feltSide);
    // 음료 칸 (한 단 낮은 원목 선반)
    const ledgeWood = TX.woodTexture('#6b3d1f', 'rgba(30,12,4,0.3)'); ledgeWood.repeat.set(3, 3);
    const ledgeM = hq ? new THREE.MeshPhysicalMaterial({ map: ledgeWood, normalMap: TX.normalFrom(ledgeWood, 2.5), roughnessMap: TX.roughFrom(ledgeWood, 0.3, 0.6), roughness: 1, clearcoat: 0.35, clearcoatRoughness: 0.35 })
      : new THREE.MeshStandardMaterial({ map: ledgeWood, roughness: 0.4, metalness: 0.05 });
    ext(tableShape(RO - RAIL_W), tableShape(RF, THREE.Path, railInnerR), 0.03, ledgeM, LEDGE_Y - 0.03, 0, 3);
    // 원목 레일 (가장 바깥, 가장 높음)
    const railWood = TX.woodTexture('#3a1d0e', 'rgba(10,4,1,0.4)'); railWood.repeat.set(6, 6);
    const railM = hq ? new THREE.MeshPhysicalMaterial({ map: railWood, normalMap: TX.normalFrom(railWood, 2), normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.12 })
      : new THREE.MeshPhysicalMaterial({ map: railWood, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.25 });
    ext(tableShape(RO - 0.02), tableShape(RO - RAIL_W + 0.02, THREE.Path), RAIL_Y - LEDGE_Y - 0.04, railM, LEDGE_Y + 0.02, 0.02, 6);
    // 앞판(에이프런)과 다리
    ext(tableShape(RO), tableShape(RO - 0.06, THREE.Path), 0.14, new THREE.MeshStandardMaterial({ map: TX.woodTexture(), roughness: 0.6 }), LEDGE_Y - 0.17, 0, 2);
    for (const x of [-A * 0.8, A * 0.8]) {
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.38, LEDGE_Y - 0.17, 20), new THREE.MeshStandardMaterial({ color: '#1e0f08', roughness: 0.6 }));
      ped.position.set(x, (LEDGE_Y - 0.17) / 2, 0); s.add(ped);
    }
    // 자리마다 컵홀더
    const ringM = new THREE.MeshStandardMaterial({ color: '#b8b8b8', metalness: 0.9, roughness: 0.25 });
    const holeM = new THREE.MeshStandardMaterial({ color: '#050505', roughness: 1 });
    for (let i = 0; i < NSEAT; i++) {
      const c = mugWorld(i);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.005, 8, 28), ringM);
      ring.rotation.x = Math.PI / 2; ring.position.set(c.x, LEDGE_Y + 0.002, c.z);
      const hole = new THREE.Mesh(new THREE.CircleGeometry(0.045, 24), holeM);
      hole.rotation.x = -Math.PI / 2; hole.position.set(c.x, LEDGE_Y + 0.001, c.z);
      s.add(ring, hole);
    }
    // 딜러 칩 트레이
    const trayM = new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.4 });
    const tray = new THREE.Mesh(new THREE.BoxGeometry(0.512, 0.006, 0.116), trayM);
    tray.position.set(0, TABLE_Y - 0.047, tz); s.add(tray);
    for (const dz of [-0.058, 0.058]) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.512, 0.05, 0.002), trayM); w.position.set(0, TABLE_Y - 0.025, tz + dz); s.add(w); }
    for (const dx of [-0.256, 0.256]) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.05, 0.116), trayM); w.position.set(dx, TABLE_Y - 0.025, tz); s.add(w); }
    [10, 100, 250, 500, 1000, 1000].forEach((c, i) => {
      for (const row of [0, 1]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(CHIP_R * 0.9, CHIP_R * 0.9, 0.065, 16), chipMat(c));
        col.rotation.z = Math.PI / 2; col.position.set(-0.2 + i * 0.08, TABLE_Y - 0.023, tz - 0.027 + row * 0.054);
        s.add(col);
      }
    });
    this.chairMat = new THREE.MeshLambertMaterial({ map: TX.woodTexture('#5a3018') });
    this.mugGlass = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.05, transmission: 0.6, transparent: true, opacity: 0.45, thickness: 0.01 });
    this.beer = new THREE.MeshStandardMaterial({ color: '#d98c1a', roughness: 0.3, emissive: '#5a2a00', emissiveIntensity: 0.4 });
  }

  // 펠트 인쇄: 베팅 라인, 자리 번호와 칸 구분선, 보드 카드 자리
  feltTexture() {
    const W = 2048, H = Math.round(W * RF / (A + RF));
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    const sx = W / (2 * (A + RF)), sy = H / (2 * RF);
    const P = (x, z) => [(x + A + RF) * sx, (z + RF) * sy];
    g.fillStyle = '#1b5537'; g.fillRect(0, 0, W, H);
    const img = g.getImageData(0, 0, W, H);
    for (let i = 0; i < img.data.length; i += 4) { const n = (Math.random() - 0.5) * 18; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
    g.putImageData(img, 0, 0);
    const rg = g.createRadialGradient(W / 2, H / 2, 80, W / 2, H / 2, W * 0.55);
    rg.addColorStop(0, 'rgba(255,255,220,0.07)'); rg.addColorStop(1, 'rgba(0,0,0,0.35)');
    g.fillStyle = rg; g.fillRect(0, 0, W, H);
    const ink = 'rgba(235,215,150,0.55)';
    // 베팅 라인
    const pts = tableShape(RB).getPoints(64);
    g.beginPath(); pts.forEach((q, i) => { const [x, y] = P(q.x, -q.y); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath();
    g.strokeStyle = ink; g.lineWidth = 5; g.stroke();
    // 칸 구분선 + 자리 번호
    for (let i = 0; i <= NSEAT; i++) {
      const sp = i === 0 ? seatParam(0) - (seatParam(1) - seatParam(0)) / 2 : seatParam(i - 1) + (seatParam(1) - seatParam(0)) / 2;
      const { p, n } = stadium(sp);
      const a = p.clone().addScaledVector(n, -(RS - RF)), b = p.clone().addScaledVector(n, -(RS - RB));
      g.beginPath(); g.moveTo(...P(a.x, a.z)); g.lineTo(...P(b.x, b.z)); g.strokeStyle = 'rgba(235,215,150,0.3)'; g.lineWidth = 3; g.stroke();
    }
    for (let i = 0; i < NSEAT; i++) {
      const xf = seatXform(i);
      const q = seatToWorld(xf, v3(0.2, 0, 0.53));
      const [x, y] = P(q.x, q.z);
      g.save(); g.translate(x, y); g.rotate(Math.PI - xf.yaw);
      g.beginPath(); g.arc(0, 0, 30, 0, Math.PI * 2); g.strokeStyle = ink; g.lineWidth = 3; g.stroke();
      g.fillStyle = ink; g.font = 'bold 36px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), 0, 2); // 실제 자리 번호
      g.restore();
    }
    // 보드 카드 자리
    for (let i = 0; i < 5; i++) {
      const b = this.boardSlot(i);
      const w = CW * BOARD_S * 1.08 * sx, h = CL * BOARD_S * 1.08 * sy;
      const [x, y] = P(b.x, b.z);
      g.strokeStyle = 'rgba(235,215,150,0.6)'; g.lineWidth = 5;
      g.beginPath(); g.roundRect ? g.roundRect(x - w / 2, y - h / 2, w, h, 10) : g.rect(x - w / 2, y - h / 2, w, h); g.stroke();
    }
    g.fillStyle = 'rgba(235,215,150,0.28)'; g.font = 'italic 34px Georgia'; g.textAlign = 'center';
    g.fillText('NO LIMIT TEXAS HOLD\u2019EM', ...P(0, RB - 0.09));
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
    return t;
  }

  buildDealer() {
    // 손은 칩 트레이 바로 앞 펠트 위에 (트레이와 겹치지 않게)
    const rz = this.trayZ + 0.19 - DEALER_POS.z;
    this.dealerRest = { r: v3(-0.13, TABLE_Y + 0.05, rz + 0.02), l: v3(0.11, TABLE_Y + 0.05, rz) }; // 트레이(매립) 앞 펠트 위
    this.scene.add(this.dealerChair = this.makeSwivelChair()); // 딜러 의자: 교대 때 돌아가는 회전 의자
    this.dealerChairYaw = 0;
    this.dealer = this.makeDealer(null);
    this.dealer.root.visible = false;
    this.croupierId = undefined; this.croupierSeq = 0;
    // 방에 들어가기 전(로비 뒤 화면): 사진 딜러 10명 중 한 명. 방에 들어가면 서버가 정한 딜러로 바뀜
    this.setCroupier(1); // 딜러 1번 고정
    const edge = new THREE.MeshStandardMaterial({ color: '#eee8da', roughness: 0.6 });
    this.deckEdge = edge;
    this.deck = new THREE.Mesh(new THREE.BoxGeometry(CW, 0.022, CL), [edge, edge, backMat, edge, edge, edge]);
    this.deck.castShadow = true; this.deck.scale.setScalar(0.75); // 손에 쥐는 크기 (테이블 카드는 1.5배라 덱도 그대로면 손보다 큼)
    this.scene.add(this.deck);
  }
  makeDealer(look) {
    const d = new Character({ color: '#eeeeee', seed: 1, dealer: true, look });
    d.root.position.copy(DEALER_POS);
    d.rest = { r: this.dealerRest.r.clone(), l: this.dealerRest.l.clone() };
    this.scene.add(d.root);
    return d;
  }
  // 딜러 바꾸기: id 1~10 = 사진 딜러, null = 예전 딜러(딜러 교대를 모르는 예전 서버). walk: 앞 딜러가 일어나 걸어 나가고 새 딜러가 걸어 들어와 앉음
  // 사진 딜러는 화질 낮음에서도 씀(텍스처만 약 2/3 크기). 새 딜러 파일을 다 받은 뒤 바꿈 (8초가 넘으면 도형 모습으로 먼저 들어오고, 받으면 사진 몸으로)
  setCroupier(id, { walk = false } = {}) {
    if (id === this.croupierId) return;
    this.croupierId = id;
    const seq = ++this.croupierSeq;
    const load = id ? loadDealerAssets(id) : avatarsEnabled ? loadAvatar(DEALER_AVATAR) : Promise.resolve(null);
    let done = false, d = null;
    const dress = res => {
      if (!res || !d || d.body) return;
      // 사진 딜러: 18% 키움 (테이블까지 팔을 다 펴지 않고 팔꿈치가 굽은 채 닿게)
      // 사진 딜러: 앉으면 6cm 낮게·8cm 테이블 쪽으로 (어깨가 낮아져 쉴 때 팔꿈치가 굽음)
      const body = new AvatarBody(id ? res.src : res, id ? { back: 0.17, scale: 1.18, sitDrop: 0.06, sitFwd: 0.22 } : { back: 0.17, scale: 1.05 });
      if (id) { // 사진 딜러: 손을 6cm 몸 쪽에 두고, 팔이 거의 펴지면 몸을 더 숙여 팔꿈치가 굽은 채 닿게
        dressDealer(body, res);
        // 원본 사진과 맞춤: 목 길이(머리 뼈를 목뼈 쪽으로 당긴 비율)·머리 크기. 머리카락·귀·모자도 같은 뼈라 함께 바뀜 (tools/dealers/real/projbake.py NECKK·HEADS 와 같은 값)
        const nk = res.meta?.neck || DEALER_NECK[id], hd = body.B?.Head;
        if (nk && hd) { hd.position.multiplyScalar(nk[0]); hd.scale.setScalar(nk[1]); }
        if (res.meta?.eyes) body.eyeFix = res.meta.eyes; // 눈알 쉬는 방향 [안쪽, 위] 라디안
        d.rest.r.z -= 0.06; d.rest.l.z -= 0.06; d.rest.r.x = -0.09; d.rest.l.x = 0.07; // 두 손을 트레이 앞 가운데에 모음
        d.leanGain = 8; d.leanCap = 0.6; d.reachComfort = 0.85;
      }
      d.attachBody(body);
    };
    const go = res => {
      if (done || seq !== this.croupierSeq) return;
      done = true;
      d = this.makeDealer(res?.meta?.look || null);
      dress(res);
      const old = this.dealer;
      this.dealer = d;
      this.dealerOld?.root.removeFromParent();
      this.dealerOld = null;
      if (walk && old.root.visible) {
        this.dealerOld = old;
        old.walk = { t: 0, dir: -1, dx: 1.6, done: () => { if (this.dealerOld === old) this.dealerOld = null; old.root.removeFromParent(); } }; // 의자를 왼쪽으로 돌리고 일어나 왼쪽으로 나감 (character.js)
        d.setFade(0);
        later(2.6, () => { if (this.dealer === d) d.walk = { t: 0, dir: 1, dx: -1.6 }; }); // 오른쪽에서 걸어와 의자를 돌려 앉음
      } else {
        old.root.removeFromParent();
        d.startEnter(0);
      }
    };
    load.then(res => { if (done) { if (seq === this.croupierSeq) dress(res); } else go(res); }).catch(e => { console.warn('dealer', id, e); go(null); });
    later(8, () => go(null));
  }
  deckWorld() { return this.deck.position.clone().add(v3(0, 1, 0).applyQuaternion(this.deck.quaternion).multiplyScalar(0.011 * this.deck.scale.y + 0.003)); } // 덱 윗면 (손바닥 기울기를 따라)
  dLocal(w) { this.dealer.root.updateMatrixWorld(true); return this.dealer.root.worldToLocal(w.clone()); }
  dealerPath(pts, { hand = 'r', dur = 0.8, delay = 0, lean = 0.3, curl, minY = TABLE_Y + 0.07, roll, look, snap, grip } = {}) {
    later(delay, () => {
      const ex = { dur, lean, curl };
      if (snap) ex.snap = snap; // 카드를 놓는 순간 손목을 톡 튕김 (실제 딜러의 피치)
      if (roll) { ex.roll = roll; ex.rollIn = true; }
      if (look) ex.look = look;
      if (grip) ex.grip = grip;
      const base = this.dealer.basePos || this.dealer.root.position; // 몸을 옆으로 옮긴 중이어도 원래 자리 기준
      ex[hand] = pts.map(p => { const l = p.clone().sub(base); l.y = Math.max(l.y, minY); return l; }); // 손가락이 펠트를 뚫지 않는 최소 높이
      if (hand === 'r') { // 팔이 닿지 않는 먼 곳이면 그쪽으로 한 걸음 옮김
        const xs = ex.r.map(q => q.x), mx = Math.max(...xs), mn = Math.min(...xs);
        const sh = mx > 0.16 ? Math.min(0.32, mx - 0.12) : mn < -0.42 ? Math.max(-0.22, mn + 0.42) : 0;
        if (Math.abs(sh) > 0.02) ex.shift = sh;
      }
      if (hand === 'both') { ex.r = ex.both.map(q => q.clone().add(v3(-0.08, 0, 0))); ex.l = ex.both.map(q => q.clone().add(v3(0.08, 0, 0))); }
      this.dealer.play('path', ex);
    });
  }
  // 차례가 바뀜: 딜러가 그 사람을 쳐다보고 (한가하면) 손바닥을 펴 그쪽을 가리킴, 그 자리 테이블 칸에 불이 켜짐 (모두에게 보임)
  onTurnSeat(seat) {
    const d = this.dealer;
    if (!d) return;
    if (seat < 0) { d.attendOn = false; return; }
    const sv = this.viewOf(seat), p = this.state?.seats?.[seat];
    const base = d.basePos || d.root.position;
    sv.group.updateMatrixWorld(true);
    const head = sv.group.localToWorld(v3(0, 1.12, 0.05)); // 앉은 사람 얼굴 높이
    const l = head.clone().sub(base);
    let yaw = Math.atan2(l.x, l.z);
    const head0 = Math.max(-1.05, Math.min(1.05, yaw)); // 고개는 이만큼까지, 나머지는 눈동자로
    d.attendLook = { yaw: head0, eyeYaw: Math.max(-0.35, Math.min(0.35, yaw - head0)), pitch: Math.atan2(1.42 - 1.12, Math.hypot(l.x, l.z)) + 0.04 };
    d.attendOn = true;
    // 손짓: 딜러가 다른 일(딜링·칩 모으기·응징 등)을 하고 있지 않고, 자리비움 중인 사람이 아닐 때만
    if (!p || p.sitOut || this.state?.paused || d.oneShot || d.grabbed || d.flinch || this.cine) return;
    later(0.25, () => {
      if (this.turnSeat !== seat || d.oneShot || d.grabbed) return;
      const dir = l.clone().setY(0).normalize();
      const x = Math.max(-0.38, Math.min(0.09, dir.x * 0.42)), z = Math.max(0.24, 0.12 + dir.z * 0.36); // 오른팔이 닿는 곳까지만 (한 걸음 옮기지 않게)
      const out = v3(base.x + x, TABLE_Y + 0.15, base.z + z);
      const hold = out.clone().add(v3(dir.x * 0.02, 0.02, 0.02)); // 내민 채로 살짝 '어서요' 하듯 들어 올림
      this.dealerPath([out, hold], { dur: 1.3, lean: 0.12, curl: 0.12, roll: 2.3, minY: TABLE_Y + 0.12 });
    });
  }
  // 지금 차례인 사람 칸: 그 자리 위에서 내려오는 따뜻한 불빛 (바닥 빛보다 넓고, 숨 쉬듯 밝아졌다 어두워짐)
  updateTurnLight(dt, t) {
    const L = this.turnLight; if (!L) return;
    const on = this.turnSeat >= 0 && !(this.noSelfTurnLight && this.turnSeat === this.mySeat); // 내 차례 불빛을 끈 사람은 내 자리 조명도 켜지 않음
    if (on) {
      const sv = this.viewOf(this.turnSeat);
      sv.group.updateMatrixWorld(true);
      const spot = sv.group.localToWorld(v3(0, TABLE_Y, 0.5));
      if (L.intensity < 0.05) { L.position.copy(spot).add(v3(0, 1.3, 0)); L.target.position.copy(spot); } // 꺼져 있었으면 그 자리에서 바로 켬
      else { const k = 1 - Math.exp(-dt * 7); L.position.lerp(spot.clone().add(v3(0, 1.3, 0)), k); L.target.position.lerp(spot, k); } // 다음 사람 자리로 불빛이 미끄러져 감
    }
    const goal = on ? this.turnLightI * (0.82 + 0.18 * Math.sin(t * 3)) : 0;
    L.intensity += (goal - L.intensity) * (1 - Math.exp(-dt * (on ? 6 : 4)));
  }
  dealerPalm(k = 'r') {
    const d = this.dealer;
    d.root.updateMatrixWorld(true);
    if (d.body) { const { p, n } = d.body.palm(d, k); return d.root.localToWorld(p.addScaledVector(n, 0.006)); }
    return d.root.localToWorld(d.cur[k + 'H'].clone());
  }
  // 딜러가 오른손으로 덱 맨 위 카드를 집어 → 손에 쥔 채 앞으로 → 그 지점에서 카드를 놓아 to로 미끄러뜨림
  // 카드는 실제 손바닥 위치를 따라가므로 손과 카드가 항상 붙어 있음. 카드는 delay 시점에 손을 떠남.
  // 실제 딜러처럼: 손은 덱 앞으로 조금만 나가고(팔꿈치는 몸 쪽), 놓는 순간 손목을 튕겨 카드가 펠트 위를 낮게 미끄러짐
  // pack: 같이 집어 한 뭉치로 놓을 카드들 (플랍 3장)
  pitchCard(c, to, delay, { yaw, flip = 0, dur = 0.42, arc = 0.012, done, flipHold = false, spin = 0, roll, snap = -0.45, reach = 0.11, pack = [] } = {}) {
    const T = PITCH_T, start = Math.max(0, delay - T * 2 / 3);
    const dk = this.deckWorld();
    const dir = to.clone().sub(dk).setY(0).normalize();
    // 놓는 지점: 덱에서 목표 쪽으로 내밀되, 오른손이 덱 든 왼손보다 왼쪽(딜러 기준)으로 넘어가지 않게 → 양팔 교차 방지
    const rel = dk.clone().addScaledVector(dir, reach).add(v3(0, 0.02, 0));
    rel.x = Math.min(rel.x, dk.x - 0.035); if (rel.z < dk.z + 0.05) rel.z = dk.z + 0.05;
    this.dealerPath([dk.clone().add(v3(-0.02, 0.025, 0)), rel], { dur: T, delay: start, lean: 0.1, curl: 0.45, roll, snap, grip: 0.85 });
    const hold = Math.max(0.05, delay - start - T * 0.22);
    [c, ...pack].forEach((cc, i) => {
      cc.busy = true;
      const gen = cc.gen; // 그사이 카드를 다시 쓰거나 치웠으면(gen 변경) 손에 다시 나타나지 않게
      const dy = v3(0, i * 0.0016, 0), dst = to.clone().add(dy);
      anim(hold, delay - hold, (u, first) => {
        if (cc.gen !== gen) return;
        if (first) cc.group.visible = true;
        const w = u * u * (3 - 2 * u);
        cc.pos.copy(this.deckWorld()).lerp(this.dealerHold(), w).add(dy);
        if (flipHold) { const k = Math.max(0, (u - 0.25) / 0.75); cc.flip = k * k * (3 - 2 * k); } // 손 안에서 손목을 돌려 앞면으로
        cc.apply();
      });
      moveCard(cc, dst, { yaw, flip, dur, delay, arc, spin, from: () => this.dealerHold().add(dy), done: i ? null : done });
    });
  }
  // 버닝 전에 손가락 마디로 펠트를 톡 침 (실제 딜러 규칙: 카드를 태우기 전 테이블을 두드림)
  dealerTap(delay) {
    const base = this.dealer.basePos || this.dealer.root.position;
    const p = v3(base.x - 0.1, TABLE_Y + 0.03, base.z + 0.36);
    this.dealerPath([p.clone().add(v3(0, 0.05, -0.02)), p], { dur: 0.42, delay, lean: 0.2, curl: 1, minY: TABLE_Y + 0.02 });
    sfx.knock(delay + 0.27);
  }
  // 딜러가 카드를 쥐는 자리: 손바닥 밑이 아니라 손가락 끝에 걸쳐 앞으로 나온 곳 (카드가 손에 가려지지 않고, 손가락과 겹치지 않게)
  dealerHold() {
    const tip = this.dealerTip('r'), pa = this.dealerPalm('r');
    const f = tip.clone().sub(pa).setY(0); if (f.lengthSq() < 1e-6) f.set(0, 0, 1); f.normalize();
    return tip.addScaledVector(f, CL * 0.42).add(v3(0, -0.012, 0));
  }
  // 딜러 오른손이 to에 닿는 순간(손 도착 시각)을 돌려줌
  dealerTouch(to, delay, { dur = 0.7, lean = 0.4 } = {}) {
    this.dealerPath([to.clone().add(v3(0, 0.02, -0.03))], { dur, delay, lean });
    return delay + dur / 2 + 0.08; // 경로 중간에 도착 + 손 따라오는 지연
  }

  // ---------- 판 시작 전 덱 섞기: 서버가 정한 순서 (덱 내려놓기 → 워시 → 리플 → 리플 → 박스 → 리플 → 컷 → 덱 들기) ----------
  // 실제 포커룸 딜러처럼 펠트 위에서 섞음. 카드(뭉치)와 두 손은 같은 시간 함수(shufAt)를 따라 늘 붙어 있음
  // steps: [{k, ms, n}] (서버 engine.js shufflePlan). 돌려주는 값: 걸리는 시간(초)
  shuffleSequence(steps, t0) {
    this.stopShuffle();
    const KNOWN = ['down', 'wash', 'riffle', 'box', 'cut', 'up'];
    const list = []; let at = 0;
    for (const s of steps) {
      if (!s || !KNOWN.includes(s.k)) continue;
      const D = Math.min(3, Math.max(0.05, (+s.ms || 0) / 1000));
      list.push({ k: s.k, t: at, D, n: Math.min(6, Math.max(2, Math.round(+s.n || 4))) }); at += D;
    }
    if (!list.length || list[0].k !== 'down' || list[list.length - 1].k !== 'up') return 0; // 덱을 내려놓고 다시 드는 순서가 아니면 연출 없이
    if (!this.shStacks) this.buildShuffleParts();
    const d = this.dealer, base = (d.basePos || d.root.position).clone();
    const C = v3(base.x - 0.01, TABLE_Y, this.trayZ + 0.23);
    const sh = { list, total: at, C, base, t: -1, K: C.clone().add(v3(0.005, 0, 0.09)), B: C.clone().add(v3(-0.1, 0, 0.005)) };
    // 단계마다 화면용 무작위 값 (카드 순서와는 무관: 실제 순서는 서버가 이미 정함)
    for (const s of list) {
      if (s.k === 'riffle') s.split = 23 + Math.floor(Math.random() * 7);
      if (s.k === 'cut') s.c = 16 + Math.floor(Math.random() * 21);
      if (s.k === 'box') { s.sizes = []; let left = 52; for (let i = 0; i < s.n - 1; i++) { const z = Math.round(left / (s.n - i)) - 2 + Math.floor(Math.random() * 5); s.sizes.push(z); left -= z; } s.sizes.push(left); }
      if (s.k === 'wash') s.cards = this.shCards.map((m, i) => ({ a: (i / this.shCards.length) * Math.PI * 2 + Math.random() * 0.4, r: 0.045 + Math.random() * 0.07, yaw: (Math.random() - 0.5) * 2.4, dir: i % 2 ? 1 : -1, sp: 0.8 + Math.random() * 0.5 }));
    }
    later(t0, () => {
      sh.start = wclock; sh.t = 0; this.shuf = sh;
      d.play('path', { dur: at, fn: (tau, restR, restL) => this.shufHands(sh, tau, restR, restL) });
      anim(at, 0, u => { if (this.shuf !== sh) return; sh.t = u * at; this.shufMeshes(sh); }, () => { if (this.shuf === sh) this.stopShuffle(); });
      // 소리
      for (const s of list) {
        if (s.k === 'down' || s.k === 'up') sfx.thud(s.t + s.D * 0.85);
        if (s.k === 'wash') { sfx.sweep(s.t + 0.05); sfx.sweep(s.t + s.D * 0.45); }
        if (s.k === 'riffle') sfx.riffle(s.t + s.D * 0.28, s.D * 0.42);
        if (s.k === 'box') s.sizes.forEach((z, j) => sfx.thud(s.t + 0.06 + (j + 0.8) * 0.13));
        if (s.k === 'cut') { sfx.thud(s.t + s.D * 0.42); sfx.thud(s.t + s.D * 0.9); }
      }
    });
    return at;
  }
  stopShuffle() {
    const sh = this.shuf; this.shuf = null;
    if (this.shStacks) { this.shStacks.forEach(m => (m.visible = false)); this.shCards.forEach(m => (m.visible = false)); }
    if (this.deck) this.deck.visible = true;
    if (sh && this.dealer) { const os = this.dealer.oneShot; if (os && os.extra && os.extra.fn) this.dealer.oneShot = null; this.dealer.noDeck = 0; }
  }
  buildShuffleParts() {
    const edge = this.deckEdge || new THREE.MeshStandardMaterial({ color: '#eee8da', roughness: 0.6 });
    const mats = [edge, edge, backMat, edge, edge, edge];
    const sg = new THREE.BoxGeometry(CW * 0.75, 1, CL * 0.75); // 높이 1: scale.y 로 장수만큼 두께를 맞춤
    const cg = new THREE.BoxGeometry(CW * 0.75, 0.0011, CL * 0.75);
    const add = g => { const m = new THREE.Mesh(g, mats); m.castShadow = true; m.visible = false; this.scene.add(m); return m; };
    this.shStacks = [add(sg), add(sg), add(sg)];
    this.shCards = Array.from({ length: 14 }, () => add(cg));
  }
  // 지금 단계와 그 안의 진행(0~1)
  shufStep(sh, tau) {
    for (const s of sh.list) if (tau < s.t + s.D) return [s, Math.max(0, (tau - s.t) / s.D)];
    const s = sh.list[sh.list.length - 1]; return [s, 1];
  }
  // 뭉치(장수 n)를 놓음: p = 바닥 가운데, rz = 안쪽 끝을 드는 기울기
  shufStack(m, p, n, rz = 0, yaw = 0) {
    if (!(n > 0.3)) { m.visible = false; return; }
    const h = n * SHUF_CT;
    m.visible = true; m.scale.set(1, h, 1);
    m.rotation.set(0, yaw, rz);
    m.position.set(p.x, p.y + h / 2 * Math.cos(rz) + CW * 0.375 * Math.abs(Math.sin(rz)), p.z);
  }
  // 카드·뭉치 모양 (프레임마다)
  shufMeshes(sh) {
    const [s, u] = this.shufStep(sh, sh.t), C = sh.C, [S0, S1, S2] = this.shStacks;
    const sm = x => x * x * (3 - 2 * x), seg = (x, a, b) => Math.min(1, Math.max(0, (x - a) / (b - a)));
    const arc = (a, b, w, h) => a.clone().lerp(b, sm(w)).add(v3(0, h * Math.sin(Math.PI * w), 0));
    this.shCards.forEach(m => (m.visible = false));
    [S0, S1, S2].forEach(m => (m.visible = false));
    this.deck.visible = s.k === 'down' || s.k === 'up';
    if (s.k === 'wash') {
      const spread = sm(seg(u, 0, 0.18)), back = sm(seg(u, 0.8, 1)), sw = seg(u, 0.12, 0.85);
      s.cards.forEach((q, i) => {
        const m = this.shCards[i], th = q.a + q.dir * sw * Math.PI * 1.3 * q.sp, r = q.r * (0.85 + 0.15 * Math.sin(sw * 9 + i));
        const k = spread * (1 - back);
        m.visible = true;
        m.position.set(C.x + Math.cos(th) * r * k, TABLE_Y + 0.0006 + i * 0.0012 * (1 - k * 0.6), C.z + Math.sin(th) * r * k * 0.8);
        m.rotation.set(0, (q.yaw + q.dir * sw * 2.2) * k, 0);
      });
      if (u >= 0.999) this.shufStack(S0, C, 52);
    } else if (s.k === 'riffle') {
      const k = s.split, L = C.clone().add(v3(0.054, 0, 0)), R = C.clone().add(v3(-0.054, 0, 0));
      const a = seg(u, 0, 0.26), p = seg(u, 0.28, 0.72);
      if (u < 0.27) { // 나누기: 위쪽 반을 왼쪽으로 떼어 옮기고, 아래쪽 반은 오른쪽으로 밀어 둠
        this.shufStack(S0, C.clone().lerp(R, sm(a)), 52 - k);
        this.shufStack(S1, arc(C.clone().add(v3(0, (52 - k) * SHUF_CT * (1 - sm(a)), 0)), L, a, 0.012), k);
      } else { // 리플: 두 뭉치 안쪽 끝을 엄지로 들어 번갈아 떨어뜨림 → 가운데 더미가 쌓임 → 양손으로 밀어 맞춤
        const tilt = 0.32 * Math.sin(Math.min(1, p * 1.15) * Math.PI / 1.0) * (p < 1 ? 1 : 0), inw = 0.012 * p;
        this.shufStack(S0, R.clone().add(v3(inw, 0, 0)), (52 - k) * (1 - p), tilt);
        this.shufStack(S1, L.clone().add(v3(-inw, 0, 0)), k * (1 - p), -tilt);
        this.shufStack(S2, C, 52 * p, 0, (1 - seg(u, 0.72, 0.95)) * 0.05 * Math.sin(u * 40));
      }
    } else if (s.k === 'box') { // 박스: 위에서 한 뭉치씩 떼어 오른쪽에 쌓고 → 다 쌓은 더미를 가운데로 되돌림
      const pre = 0.06 / s.D, per = 0.13 / s.D, slide = seg(u, pre + per * s.sizes.length, 1);
      let left = 52, pile = 0;
      s.sizes.forEach((z, j) => {
        const w = seg(u, pre + per * j, pre + per * (j + 1));
        if (w >= 1) { left -= z; pile += z; return; }
        if (w <= 0) return;
        const mv = sm(seg(w, 0.1, 0.85));
        if (mv > 0) { left -= z; this.shufStack(S1, arc(C.clone().add(v3(0, left * SHUF_CT, 0)), sh.B.clone().add(v3(0, pile * SHUF_CT, 0)), mv, 0.02), z); }
      });
      if (slide > 0) this.shufStack(S2, sh.B.clone().lerp(C, sm(slide)), 52);
      else { this.shufStack(S0, C, left); this.shufStack(S2, sh.B, pile); }
    } else if (s.k === 'cut') { // 컷: 위쪽 뭉치를 앞(K)에 내려놓고, 남은 아래 뭉치를 그 위에 얹음
      const c = s.c, a = seg(u, 0.05, 0.45), b = seg(u, 0.52, 0.95);
      this.shufStack(S1, arc(C.clone().add(v3(0, (52 - c) * SHUF_CT, 0)), sh.K, a, 0.015), c);
      this.shufStack(S0, b > 0 ? arc(C, sh.K.clone().add(v3(0, c * SHUF_CT, 0)), b, 0.02) : C, 52 - c);
    }
  }
  // 손 위치 (딜러 기준 좌표, 캐릭터가 프레임마다 부름)
  shufHands(sh, tau, restR, restL) {
    const [s, u] = this.shufStep(sh, tau), C = sh.C, b = sh.base;
    const sm = x => x * x * (3 - 2 * x), seg = (x, a, c) => Math.min(1, Math.max(0, (x - a) / (c - a)));
    const Y = TABLE_Y + 0.065, loc = w => w.clone().sub(b);
    const lerp = (a, c, w) => a.clone().lerp(c, sm(Math.min(1, Math.max(0, w))));
    const homeR = loc(C.clone().add(v3(-0.065, 0.065, -0.02))), homeL = loc(C.clone().add(v3(0.065, 0.065, -0.02))); // 덱 양옆을 감싼 자리
    const q = { lean: 0.32, look: 0.18, rCurl: 0.45, lCurl: 0.45, rRoll: 0, lRoll: 0, elbowOut: 0.3 }; // elbowOut: 팔꿈치를 옆으로 벌린 정도 (팔이 접혀 덜 뻣뻣함)
    if (s.k === 'down') { q.r = lerp(restR, homeR, u * 1.2); q.l = lerp(restL, homeL, u * 1.2); q.elbowOut = 0.3 * sm(Math.min(1, u * 1.2)); }
    else if (s.k === 'wash') { // 손바닥을 펴서 카드 위를 서로 반대 방향으로 휘휘 돌림
      const e = Math.sin(Math.PI * seg(u, 0.05, 0.95)), sw = u * Math.PI * 2 * 1.4;
      q.r = loc(C.clone().add(v3(-0.05 + Math.cos(sw) * 0.04 * e, 0.06, -0.025 + Math.sin(sw) * 0.035 * e)));
      q.l = loc(C.clone().add(v3(0.05 + Math.cos(-sw + Math.PI) * 0.04 * e, 0.06, -0.025 + Math.sin(-sw + Math.PI) * 0.035 * e)));
      if (u < 0.12) { q.r = lerp(homeR, q.r, u / 0.12); q.l = lerp(homeL, q.l, u / 0.12); }
      if (u > 0.88) { q.r = lerp(q.r, homeR, (u - 0.88) / 0.12); q.l = lerp(q.l, homeL, (u - 0.88) / 0.12); }
      q.rCurl = q.lCurl = 0.1; q.lean = 0.38; q.elbowOut = 0.45 + 0.15 * Math.sin(u * Math.PI * 2 * 1.4); // 휘저을 때 팔꿈치도 따라 움직임
    } else if (s.k === 'riffle') {
      const L = C.clone().add(v3(0.054, 0, 0)), R = C.clone().add(v3(-0.054, 0, 0));
      const outR = loc(R.clone().add(v3(-0.045, 0.062, -0.025))), outL = loc(L.clone().add(v3(0.045, 0.062, -0.025)));
      const pushR = loc(C.clone().add(v3(-0.05, 0.062, -0.02))), pushL = loc(C.clone().add(v3(0.05, 0.062, -0.02)));
      if (u < 0.27) { const a = u / 0.27; q.r = lerp(homeR, outR, a); q.l = lerp(homeL, outL, a); q.l.y += 0.012 * Math.sin(Math.PI * a); }
      else if (u < 0.72) { const p = (u - 0.28) / 0.44; q.r = outR.clone().add(v3(0.012 * p, 0.008 * Math.sin(Math.PI * p), 0)); q.l = outL.clone().add(v3(-0.012 * p, 0.008 * Math.sin(Math.PI * p), 0)); q.thumb = 0.8; q.rRoll = -0.25; q.lRoll = 0.25; }
      else { const p = (u - 0.72) / 0.28; q.r = lerp(outR, pushR, p * 1.6); q.l = lerp(outL, pushL, p * 1.6); }
      q.rCurl = q.lCurl = 0.55;
      q.elbowOut = 0.3 + 0.55 * Math.sin(Math.PI * seg(u, 0.05, 0.85)); // 리플: 팔꿈치를 옆으로 벌렸다가 브리지하며 모음
    } else if (s.k === 'box') { // 왼손은 덱 옆을 받치고, 오른손이 위에서 뭉치를 떼어 오른쪽에 쌓음
      const pre = 0.06 / s.D, per = 0.13 / s.D, j = Math.min(s.sizes.length - 1, Math.floor((u - pre) / per)), w = seg(u, pre + per * Math.max(0, j), pre + per * (Math.max(0, j) + 1));
      const top = loc(C.clone().add(v3(-0.01, 0.07, -0.03))), pile = loc(sh.B.clone().add(v3(0, 0.072, -0.03)));
      q.l = homeL.clone();
      const last = j === s.sizes.length - 1;
      if (u < pre) q.r = lerp(homeR, top, u / pre);
      else if (u < pre + per * s.sizes.length) {
        if (w < 0.1) q.r = top.clone();
        else if (w < 0.85 || last) q.r = lerp(top, pile, (w - 0.1) / 0.75).add(v3(0, 0.02 * Math.sin(Math.PI * Math.min(1, (w - 0.1) / 0.75)), 0)); // 뭉치와 같은 포물선
        else q.r = lerp(pile, top, (w - 0.85) / 0.15);
      } else { const p = seg(u, pre + per * s.sizes.length, 1); q.r = lerp(pile, loc(C.clone().add(v3(-0.05, 0.068, -0.02))), p); } // 쌓은 더미를 가운데로 밀어 옮김
      q.rCurl = 0.5;
    } else if (s.k === 'cut') { // 오른손: 위쪽 뭉치를 앞에 → 아래 뭉치를 그 위에
      const top = loc(C.clone().add(v3(-0.005, 0.07, -0.03))), Kp = loc(sh.K.clone().add(v3(-0.005, 0.075, -0.03)));
      q.l = homeL.clone();
      if (u < 0.05) q.r = lerp(homeR, top, u / 0.05);
      else if (u < 0.45) q.r = lerp(top, Kp, (u - 0.05) / 0.4);
      else if (u < 0.52) q.r = lerp(Kp, top, (u - 0.45) / 0.07);
      else if (u < 0.95) q.r = lerp(top, Kp, (u - 0.52) / 0.43);
      else q.r = Kp.clone();
      q.rCurl = 0.5;
    } else if (s.k === 'up') { // 왼손으로 덱을 집어 원래 자세로
      const Kl = loc(sh.K.clone().add(v3(0.03, 0.065, -0.03)));
      q.l = u < 0.4 ? lerp(homeL, Kl, u / 0.4) : lerp(Kl, restL, (u - 0.4) / 0.6);
      q.r = lerp(loc(sh.K.clone().add(v3(-0.06, 0.07, -0.03))), restR, u);
      q.lean = 0.32 * (1 - u); q.look = 0.18 * (1 - u); q.elbowOut = 0.3 * (1 - sm(u)); delete q.lCurl; delete q.lRoll; delete q.rRoll;
    }
    if (!this.dealer.body) { // 도형 몸(화질 낮음)은 손 기준점이 손목이라 손가락이 더 나감 → 조금 뒤·바깥으로 (두 손이 덱 위에서 겹치지 않게)
      const f = s.k === 'down' ? sm(u) : s.k === 'up' ? 1 - sm(u) : 1;
      q.r.add(v3(-0.045 * f, 0, -0.035 * f)); q.l.add(v3(0.045 * f, 0, -0.035 * f));
    }
    return q;
  }

  // 딜러 회전 의자: 다리 다섯 개 받침 + 가운데 기둥 + 돌아가는 윗부분(앉는 판·등받이). 윗부분 원점이 회전축
  makeSwivelChair() {
    const g = new THREE.Group(); g.position.copy(DEALER_POS);
    const metal = new THREE.MeshStandardMaterial({ color: '#2a2a2c', roughness: 0.45, metalness: 0.6 });
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.38, 12), metal); post.position.set(0, 0.24, -0.05); g.add(post);
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2, leg = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.025, 0.26), metal);
      leg.position.set(Math.sin(a) * 0.13, 0.04, -0.05 + Math.cos(a) * 0.13); leg.rotation.y = a; g.add(leg);
      const w = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), metal); w.position.set(Math.sin(a) * 0.25, 0.022, -0.05 + Math.cos(a) * 0.25); g.add(w);
    }
    const top = new THREE.Group(); top.position.set(0, 0, -0.05); g.add(top);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.46), this.chairMat); seat.position.set(0, 0.46, 0); top.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.05), this.chairMat); back.position.set(0, 0.78, -0.25); back.rotation.x = -0.1; top.add(back);
    g.traverse(m => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = true; } });
    g.userData.top = top;
    return g;
  }

  makeChair(parent) {
    const g = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.46), this.chairMat);
    seat.position.set(0, 0.46, -0.05);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.05), this.chairMat);
    back.position.set(0, 0.78, -0.3); back.rotation.x = -0.1;
    g.add(seat, back);
    for (const [x, z] of [[-0.22, 0.15], [0.22, 0.15], [-0.22, -0.25], [0.22, -0.25]]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.46, 0.04), this.chairMat);
      l.position.set(x, 0.23, z); g.add(l);
    }
    g.traverse(m => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = true; } });
    if (parent) { g.position.copy(parent.position); g.rotation.copy(parent.rotation); }
    return g;
  }

  makeMug() {
    const g = new THREE.Group();
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.034, 0.13, 18, 1, true), this.mugGlass); glass.position.y = 0.065;
    const beer = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.031, 0.1, 18), this.beer); beer.position.y = 0.052;
    const foam = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.015, 18), new THREE.MeshStandardMaterial({ color: '#fff8e8', roughness: 1 })); foam.position.y = 0.108;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.007, 8, 16, Math.PI), this.mugGlass);
    handle.position.set(-0.04, 0.065, 0); handle.rotation.z = Math.PI / 2;
    g.add(glass, beer, foam, handle); beer.castShadow = true;
    g.userData = { beer, foam }; // 맥주 양 (끼얹은 뒤 줄었다가 다시 채워짐)
    return g;
  }

  makeDealerButton() {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = '#f5f1e6'; x.beginPath(); x.arc(64, 64, 64, 0, 7); x.fill();
    x.fillStyle = '#111'; x.font = 'bold 54px Georgia'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('DEALER', 64, 68, 116);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const side = new THREE.MeshStandardMaterial({ color: '#e8e2d2' }), top = new THREE.MeshStandardMaterial({ map: t });
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 28), [side, top, side]);
    m.castShadow = true; m.visible = false;
    this.scene.add(m);
    return m;
  }

  // 화면 효과 한 단계 낮추기 (느릴 때 저절로). 이 기기에선 다음에도 그 단계부터
  lowerFx(ms) {
    const fx = this.fx; if (!fx) return;
    const i = FX_TIERS.indexOf(fx.tier);
    if (i < 0 || i >= FX_TIERS.length - 1) return;
    const nx = FX_TIERS[i + 1];
    console.info(`화면 효과: ${fx.tier} → ${nx} (평균 ${ms.toFixed(1)}ms)`);
    fx.setTier(nx);
    try { localStorage.setItem('hn_fx', nx); } catch (e) {}
  }
  gfxInfo() { return { quality: this.q, fx: this.fx?.tier || 'off', pr: this.renderer.getPixelRatio() }; }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.fx?.setSize(w, h);
    this.camera.aspect = w / h;
    this.baseFov = w / h < 0.8 ? 84 : w / h < 1.3 ? 74 : 62;
    this.camera.fov = this.baseFov;
    if (this.spec) this.placeSpecCam();
    this.camera.updateProjectionMatrix();
  }

  // 시점 회전: 내가 몇 번에 앉든 내 화면에서는 딜러 정반대편(가장 잘 보이는 자리)에 앉은 것처럼 보임.
  // 시계 방향 순서는 그대로 유지하고, 다른 사람들도 같은 만큼 돌려서 배치
  slotOf(seat) { return seat; } // 모두 실제 자리에 앉아서 봄 (예전엔 내 자리를 딜러 맞은편 가운데로 돌려서 보여줌)
  viewOf(seat) { return this.seats[this.slotOf(seat)]; }
  // 내 자리 정면 기준 보드 가운데까지의 좌우 각도 (라디안)
  boardYaw(seat) {
    this._byaw ||= {};
    if (this._byaw[seat] == null) { const sv = this.viewOf(seat); sv.group.updateWorldMatrix(true, false); const q = sv.group.worldToLocal(this.boardSlot(2)); this._byaw[seat] = Math.atan2(q.x, q.z); }
    return this._byaw[seat];
  }
  selfChar() { return this.mySeat >= 0 ? this.viewOf(this.mySeat).char : null; }
  // 그 자리 사람이 내 화면에서 왼쪽(-1)~오른쪽(+1) 어디쯤 있는지 (맥주 던질 사람 고르기 목록 순서)
  seatScreenX(seat) {
    const p = this.viewOf(seat).group.localToWorld(v3(0, 1.1, 0)).project(this.camera);
    return p.z > 1 ? (p.x < 0 ? -9 : 9) : p.x;
  }
  remapSeats() {
    for (const sv of this.seats) {
      sv.setPlayer(null);
      disposePile(sv.stackPile); disposePile(sv.betPile); sv.stackPile = sv.betPile = null;
      sv.shown = { chips: -1, bet: 0 }; sv.labelPlayer = null; sv.glow.visible = false; sv.glowFrom = 0; sv.label.visible = false; sv.labelKey = '';
      sv.cards.forEach(c => c.hide());
    }
    this.feltMesh.material.map = this.feltTexture(); this.feltMesh.material.needsUpdate = true;
  }
  attachCamera() {
    const ch = this.selfChar();
    const cam = this.camera;
    if (ch) {
      if (cam.parent !== ch.eye) { cam.up.set(0, 1, 0); ch.eye.add(cam); cam.position.copy(CAM_OFF); cam.rotation.set(0, 0, 0); }
      this.orbit = false; this.spec = false; this.lamps.forEach(m => (m.visible = true));
    } else if (!this.spec) {
      // 관전(자리 고르기): 테이블 전체가 보이는 시점
      this.scene.add(cam);
      this.orbit = false; this.spec = true;
      this.placeSpecCam();
    }
  }
  placeSpecCam() {
    const portrait = this.camera.aspect < 0.9, cam = this.camera;
    this.lamps.forEach(m => (m.visible = !portrait)); // 위에서 볼 때 램프가 가리지 않게
    if (portrait) {
      // 세로 화면: 위에서 내려다보며 테이블 긴 쪽을 세로로
      cam.up.set(-1, 0, 0); cam.position.set(0.0, 6.0, 0.9); cam.lookAt(0, 0.7, 0.05);
      // 좁은 폰(가로/세로 0.5 미만)에선 양옆 자리 이름표가 화면 밖으로 잘리지 않게 화각을 넓힘
      this.specFov = Math.max(64, 2 * Math.atan(Math.tan(20 * Math.PI / 180) / cam.aspect) * 180 / Math.PI);
    } else {
      cam.up.set(0, 1, 0); cam.position.set(0, 3.2, 2.7); cam.lookAt(0, 0.7, 0.1);
      this.specFov = 52;
    }
  }
  seatScreen(i) {
    const v = this.seats[i].group.position.clone().setY(1.05).project(this.camera);
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
  }
  // 보드 카드 다섯 칸이 화면에서 차지하는 영역 (CSS 픽셀). 알림이 보드를 가리지 않게 자리를 고를 때 씀
  boardScreenRect() {
    const cam = this.camera, el = this.renderer && this.renderer.domElement; if (!cam || !el) return null;
    cam.updateMatrixWorld(true);
    const r = el.getBoundingClientRect(), hx = 2 * 0.118 * BOARD_S + CW * BOARD_S / 2, hz = CL * BOARD_S / 2;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const q = v3(sx * hx, TABLE_Y + 0.002, BOARD_Z + sz * hz).project(cam);
      if (q.z > 1) return null; // 보드가 카메라 뒤
      const x = r.left + (q.x + 1) / 2 * r.width, y = r.top + (1 - q.y) / 2 * r.height;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return { left: x0, right: x1, top: y0, bottom: y1 };
  }
  boardSlot(i) { return v3((i - 2) * 0.118 * BOARD_S, TABLE_Y + 0.001, BOARD_Z); }

  // ---------- 상태 반영 ----------
  applyState(st) {
    let prev = this.state;
    this.state = st;
    if (!prev || prev.bb !== st.bb) setChipScale(st.bb);
    // 딜러: 서버가 정한 사진 딜러(1~10). 교대 중(swap)이면 걸어 나가고 들어오는 연출. 예전 서버(정보 없음)는 예전 딜러
    { const id = st.croupier ? st.croupier.id : null; if (id !== this.croupierId) this.setCroupier(id, { walk: !!prev && !!st.croupier?.swap }); }
    const remap = this.mySeat !== st.you;
    this.mySeat = st.you;
    if (remap) { this.remapSeats(); prev = null; }
    this.turnEnd = st.turnLeft ? Date.now() + st.turnLeft : 0;
    const first = !prev;
    const newHand = prev && prev.handNo !== st.handNo && st.stage !== 'waiting';
    const p0 = prev || st;
    let collected = false, nCol = 0;
    st.seats.forEach((p, seat) => {
      const sv = this.viewOf(seat);
      sv.setPlayer(p, seat === st.you, !!prev && !prev.seats[seat] !== !p);
      const pp = prev ? prev.seats[seat] : null;
      const chips = p ? p.chips : 0, bet = p ? p.bet : 0;
      const winning = st.stage === 'showdown' && st.results && pp && chips > pp.chips;
      if (chips !== sv.shown.chips) {
        const apply = () => {
          disposePile(sv.stackPile);
          sv.stackPile = p ? makePile(chips, { cap: 20, maxCols: 8, row: true }) : null;
          if (sv.stackPile) { sv.stackPile.position.copy(sv.stackWorld()); sv.stackPile.rotation.y = sv.yaw; this.scene.add(sv.stackPile); }
          const ds = breakdown(chips).filter(b => !b.plaque).sort((a, b) => b.n - a.n).map(b => b.d);
          const da = ds[0] ?? 500, db = ds[1] ?? (da === 1000 ? 500 : 1000);
          sv.shuffleChips.children.forEach((m, i) => (m.material = chipMat(i < 4 ? da : db)));
        };
        sv.shown.chips = chips;
        // 승자 스택은 끌어온 칩 더미가 사라지는 바로 그 순간 갱신 (예전엔 고정 4.4초 뒤라 칩이 0.5~2초 동안 화면에서 사라짐)
        if (winning) {
          sv.pendingStack = apply;
          later(0, () => later(9 + 1.6 * Math.max(0, st.results.pots.length - 1) + (this.collectEnd || 0), () => { if (sv.pendingStack === apply) { sv.pendingStack = null; apply(); } })); // 혹시 전달 연출이 없을 때 대비
        } else { sv.pendingStack = null; apply(); }
      }
      if (bet !== sv.shown.bet) {
        const old = sv.betPile;
        if (bet > sv.shown.bet) {
          disposePile(old);
          sv.betPile = makePile(bet, { cap: 12, maxCols: 6 });
          sv.betPile.rotation.y = sv.yaw;
          sv.betPile.position.copy(sv.stackWorld());
          this.scene.add(sv.betPile);
          let os = sv.char?.oneShot;
          // 블라인드처럼 액션 없이 베팅이 생기면 손으로 밀어 넣는 동작을 붙임
          if (!first && sv.char && !(os && ['call', 'raise', 'allin'].includes(os.name)) && !sv.char.held.peek) { sv.char.play('call'); os = sv.char.oneShot; }
          if (!first && os && ['call', 'raise', 'allin'].includes(os.name)) {
            // 손이 스택에서 칩을 집어 베팅 라인까지 밀어 놓는 동안 칩이 손을 따라감
            sv.betFollow = { pile: sv.betPile, os, from: sv.stackWorld(), to: sv.betWorld(), both: os.name === 'allin' };
            sfx.chips(5, os.dur * 0.55);
          } else {
            movePile(sv.betPile, sv.betWorld(), 0.55, first ? 0 : 0.35, 0.04);
            if (!first) sfx.chips(5, 0.6);
          }
        } else if (old) {
          // 딜러가 한 사람씩 팟으로 쓸어 모음 (보이도록 천천히)
          const to = POT_POS.clone().add(v3((Math.random() - 0.5) * 0.05, 0, (Math.random() - 0.5) * 0.05));
          const d0 = 0.15 + nCol * 0.12;
          if (sv.char && sv.char.body) {
            // 각자 자기 베팅 칩을 손가락으로 가운데로 밀어 넣고 → 딜러가 팟으로 모음
            const from = sv.group.worldToLocal(old.position.clone()), fwd = from.clone().add(v3(0, 0, 0.2));
            const dir = to.clone().sub(old.position).setY(0).normalize();
            later(d0, () => {
              // 손이 다른 동작 중이면 밀지 않고 딜러 쪽으로 바로 (칩이 레일에 있는 손을 따라가지 않게)
              if (sv.char.oneShot) { movePile(old, to, 0.75, 0.35, 0.02, () => disposePile(old)); return; }
              sv.char.play('pushin', { from, to: fwd, hand: 'l' });
              this.pushWith(old, () => sv.tipWorld('l'), () => dir, 1.6 * 0.34 + 0.08, 1.6 * 0.68 + 0.08, () => movePile(old, to, 0.5, 0, 0.004, () => disposePile(old)));
            });
          } else movePile(old, to, 0.75, 0.35 + d0, 0.02, () => disposePile(old));
          nCol++; sv.betPile = null; collected = true;
        }
        sv.shown.bet = bet;
      }
      sv.stackHit.userData.amount = chips; sv.stackHit.userData.name = p?.name; sv.stackHit.userData.active = !!p;
      sv.betHit.userData.amount = bet; sv.betHit.userData.name = p?.name; sv.betHit.userData.active = !!p && bet > 0;
      const active = st.toAct === seat && st.turnLeft > 0;
      sv.glowFrom = active ? Date.now() + (st.readyIn || 0) - 100 : 0; // 딜링이 끝나 실제로 액션할 수 있을 때부터 바닥 빛 (예전엔 딜링 중부터 켜짐)
      sv.glow.visible = active && Date.now() >= sv.glowFrom;
      sv.labelPlayer = p;
      sv.updateLabel(p, active, active ? 1 : null);
      if (!p) sv.placeCardsInstant(false);
    });
    if (collected) {
      // 딜러가 베팅 칩을 팟으로 쓸어 모음
      this.dealerPath([POT_POS.clone().add(v3(0, 0.03, 0.3)), POT_POS.clone().add(v3(0, 0.03, 0.05))], { hand: 'both', dur: 1.1, delay: 1.0 + nCol * 0.12, lean: 0.35 }); // 밀려 들어온 칩을 딜러가 양손으로 팟에 모음
      sfx.chips(4, 0.6); if (nCol > 2) sfx.chips(4, 0.6 + nCol * 0.18);
    }
    this.collectEnd = collected ? 0.15 + (nCol - 1) * 0.12 + 1.2 + 0.5 + 0.1 : 0;
    this.collectEndAt = wclock + this.collectEnd;
    // 팟
    const potAmt = st.potCollected;
    this.potHit.userData.amount = st.pot; this.potHit.userData.active = st.pot > 0;
    if (st.stage !== 'showdown' && potAmt !== this.shownPot) {
      this.shownPot = potAmt;
      const mk = () => {
        if (this.state.potCollected !== potAmt || this.state.stage === 'showdown') return;
        disposePile(this.potPile);
        this.potPile = potAmt > 0 ? makePile(potAmt, { cap: 14, maxCols: 8 }) : null;
        if (this.potPile) { this.potPile.position.copy(POT_POS); this.scene.add(this.potPile); }
      };
      if (potAmt > 0 && !first) later(this.collectEnd || 0.8, mk); else mk();
    }
    // 카드
    if (first || st.stage === 'waiting') this.layoutInstant(st);
    else if (newHand) this.newHandSequence(prev, st);
    else {
      if (st.board.length > this.shownBoard) this.boardSequence(this.shownBoard, st);
      if (st.stage === 'showdown' || st.allinShow) this.revealSequence(st);
    }
    // 딜러 버튼 (새 핸드가 아닐 때는 바로)
    if (st.dealer >= 0 && st.seats[st.dealer] && !newHand) {
      const pos = this.viewOf(st.dealer).buttonWorld();
      this.dealerBtn.visible = true; this.dealerBtn.position.copy(pos); this.dealerBtn.rotation.y = this.viewOf(st.dealer).buttonYaw();
    }
    this.attachCamera();
  }

  layoutInstant(st) {
    this.stopShuffle(); // 섞는 중에 상태를 한 번에 맞추면(재접속 등) 섞기 연출은 멈추고 덱은 손에
    const live = st.stage !== 'waiting';
    st.seats.forEach((p, seat) => {
      const sv = this.viewOf(seat);
      sv.inMuck = false;
      if (!p || !live || !p.inHand) return sv.placeCardsInstant(false);
      sv.cards.forEach((c, i) => c.setFace(p.hole ? p.hole[i] : null));
      if (p.folded) { sv.placeCardsInstant(false); return; }
      sv.placeCardsInstant(true);
      if (st.stage === 'showdown' && p.hole && this.revealSelf(st)) sv.cards.forEach(c => { c.flip = 1; c.setBend(0); c.apply(); });
    });
    // 상태를 한 번에 맞출 때(대기·재접속·첫 화면)는 걸려 있던 딜·뒤집기 동작을 모두 멈춤 (gen 변경)
    // (예전엔 숨기기만 해서, 끊겼다 붙으며 받은 지난 핸드 쇼다운 상태가 걸어 둔 턴·리버 딜이 뒤늦게 카드를 다시 꺼내 다음 핸드 내내 보드에 남았음)
    for (const c of [...this.board, ...this.burns]) { c.gen = (c.gen || 0) + 1; c.revealing = false; }
    this.board.forEach((c, i) => {
      const card = live ? st.board[i] : null;
      if (!card) return c.hide();
      c.setFace(card); c.pos.copy(this.boardSlot(i)); c.yaw = 0; c.flip = 1; c.apply(); c.group.visible = true;
    });
    this.burns.forEach((c, i) => {
      const n = st.board.length >= 5 ? 3 : st.board.length >= 4 ? 2 : st.board.length >= 3 ? 1 : 0;
      if (!live || i >= n) return c.hide();
      c.pos.copy(BURN_POS).add(v3(i * 0.006, i * 0.004, -i * 0.004)); c.yaw = 0.2; c.flip = 0; c.apply(); c.group.visible = true;
    });
    this.shownBoard = live ? st.board.length : 0;
    this.placeDeck();
  }

  revealSelf(st) { return st.seats.filter(p => p && p.inHand && !p.folded).length > 1; }

  newHandSequence(prev, st) {
    if (this.cine && this.cine.t < this.cine.dur) this.cine.t = this.cine.dur; // 연출 중이면 복귀
    const dk = () => this.deckWorld();
    if (this.collectTimer) this.collectTimer.cancel = true;
    // 1) 지난 핸드 카드가 남아 있으면 먼저 수거 (끝난 뒤 딜링)
    if (this.bbTimer) { this.bbTimer.cancel = true; this.bbTimer = null; }
    // 수거 연출이 아직 진행 중이면(느린 기기·백그라운드 탭에서 게임 시계가 늦을 때) 끝날 때까지 딜링을 미룸 — 같은 카드 객체를 다시 쓰므로 겹치면 새 카드가 숨겨짐
    const sh = wclock < (this.collectUntil || 0) ? this.collectUntil - wclock + 0.1 : this.collectCards();
    // 2) 딜러 버튼 이동
    const to = this.viewOf(st.dealer).buttonWorld();
    const toYaw = this.viewOf(st.dealer).buttonYaw();
    if (!this.dealerBtn.visible) { this.dealerBtn.visible = true; this.dealerBtn.position.copy(to); this.dealerBtn.rotation.y = toYaw; }
    else if (this.dealerBtn.position.distanceTo(to) > 0.01) {
      const from = this.dealerBtn.position.clone();
      this.dealerPath([from.clone().add(v3(0, 0.02, 0)), to.clone().add(v3(0, 0.02, 0))], { dur: 1.0, delay: sh + 0.45, lean: 0.4 });
      movePile(this.dealerBtn, to, 0.6, sh + 0.75, 0.01);
      const y0 = this.dealerBtn.rotation.y, dy = Math.atan2(Math.sin(toYaw - y0), Math.cos(toYaw - y0));
      anim(0.6, sh + 0.75, u => { this.dealerBtn.rotation.y = y0 + dy * ease(u); });
    }
    // 3) 딜링: 스몰블라인드부터 시계방향으로 한 장씩, 두 바퀴
    const order = [];
    for (let k = 1; k <= NSEAT; k++) { const s = (st.dealer + k) % NSEAT; if (st.seats[s]?.inHand) order.push(s); }
    const dealt = new Set(order.flatMap(s => this.viewOf(s).cards));
    // 딜러가 덱을 섞음 (서버가 정한 순서·시간: 워시 → 리플 → 리플 → 박스 → 리플 → 컷). 버튼을 옮긴 뒤 시작, 다 섞으면 돌림
    // 예전 서버(섞는 순서를 안 보냄)면 예전처럼 바로 돌림
    const shufT = Array.isArray(st.shuffle) && st.shuffle.length ? this.shuffleSequence(st.shuffle, sh + 1.45) : 0;
    const deal0 = shufT ? sh + 1.8 + shufT : sh + 1.3; // 첫 카드 던지는 손이 덱을 집어 드는 동작(up)이 끝난 뒤 시작하게
    later(sh, () => {
      this.cardsCollected = false;
      // 새 판 딜링 직전: 지난 판 카드는 어떤 것도 남기지 않음 (보드·번 카드, 이번 판에 안 받는 자리의 카드, 받을 자리에 남은 지난 카드)
      // (예전엔 보드·번 카드만 치워서, 수거 때 움직이던 공개 카드·폴드 카드가 이번 판에 빠진 자리에 남아 다음 판 내내 테이블에 있었음)
      for (const c of this.allCards()) {
        if (dealt.has(c)) { if (c.group.visible) { c.group.visible = false; c.setBend(0); } continue; } // 새로 받을 카드: 던지기 동작이 다시 보이게 함 (움직이는 중 표시는 그대로)
        if (c.group.visible || c.busy || c.revealing) { c.gen = (c.gen || 0) + 1; c.revealing = false; c.flip = 0; c.hide(); }
      }
      this.seats.forEach(sv => { sv.inMuck = false; });
      this.shownBoard = 0; this.muckN = 0;
    });
    let n = 0;
    for (let r = 0; r < 2; r++) for (const seat of order) {
      const sv = this.viewOf(seat), c = sv.cards[r], spot = sv.cardSpot(r);
      const p = st.seats[seat];
      c.gen = (c.gen || 0) + 1; c.revealing = false;
      if (c.flip > 0.5) c.hide(); // 지난 핸드에 공개된 카드에 새 카드 앞면이 보이지 않게
      c.setFace(p.hole ? p.hole[r] : null);
      c.flip = 0; c.setBend(0);
      const delay = deal0 + n * DEAL_GAP; // 딜러 손이 한 번 던질 때 카드 한 장
      c.yaw = 0.15;
      this.pitchCard(c, spot.pos, delay, { yaw: spot.yaw, dur: 0.42, arc: 0.005, spin: 0.45 }); // 낮게 깔려 살짝 돌며 미끄러짐
      sfx.card(delay, 0.42);
      n++;
    }
  }

  burn(k, delay) {
    const c = this.burns[k];
    c.gen = (c.gen || 0) + 1; // 이 카드를 새로 던짐 → 예전에 걸어 둔 동작은 멈춤
    c.setFace(null); c.flip = 0; c.yaw = 0.2;
    this.pitchCard(c, BURN_POS.clone().add(v3(k * 0.006, k * 0.004, -k * 0.004)), delay, { yaw: 0.15 + k * 0.05, dur: 0.35, arc: 0.004 });
    sfx.card(delay, 0.35);
  }

  boardSequence(from, st) {
    const to = st.board.length;
    if (from === 0 && to >= 3) {
      // 실제 딜러처럼: 테이블을 톡 치고 → 번 1장 → 3장을 한 뭉치로 엎어 놓고 → 뭉치째 뒤집어 → 손으로 옆으로 펼침
      this.dealerTap(0);
      this.burn(0, 0.68);
      const cs = [0, 1, 2].map(i => this.board[i]);
      cs.forEach((c, i) => { c.gen = (c.gen || 0) + 1; c.setFace(st.board[i]); c.flip = 0; c.yaw = 0.15; });
      this.pitchCard(cs[0], this.boardSlot(0), 1.1, { yaw: 0, dur: 0.3, arc: 0.006, pack: cs.slice(1) });
      sfx.card(1.1, 0.3);
      this.flopFlip(cs, 1.45);
      this.flopSpread(cs, 2.02);
      for (let i = 3; i < to; i++) this.turnCard(i, st, 3.2 + (i - 3) * 1.6);
    } else {
      for (let i = from; i < to; i++) this.turnCard(i, st, (i - from) * 1.6);
    }
    this.shownBoard = to;
  }
  // 엎어 놓은 플랍 뭉치의 딜러 쪽 가장자리를 손끝으로 들어 한 번에 뒤집음
  flopFlip(cs, t0) {
    const P = this.boardSlot(0), D = 0.62;
    this.dealerPath([P.clone().add(v3(0, 0.015, -0.07)), P.clone().add(v3(0, 0.06, -0.01))], { dur: D, delay: t0, lean: 0.4, curl: 0.2, minY: TABLE_Y + 0.02 });
    const tf = t0 + D / 3 + 0.06;
    cs.forEach((c, i) => {
      const gen = c.gen; let y0;
      anim(0.3, tf, (u, f) => { if (c.gen !== gen) return; if (f) { c.busy = true; y0 = c.pos.y; } c.flip = ease(u); c.pos.y = y0 + Math.sin(u * Math.PI) * 0.03; c.apply(); }); // 세 장이 한 몸처럼 같이 넘어감
    });
    sfx.flip(tf + 0.12);
  }
  // 앞면이 된 뭉치를 손가락으로 눌러 오른쪽으로 슥 펼침: 맨 위 카드가 가장 멀리(3번 칸), 가운데 카드가 2번 칸, 맨 아래는 제자리
  flopSpread(cs, t0) {
    const s = cs.map((_, i) => this.boardSlot(i)), a = s[0], b = s[2], D = 0.95;
    const up = v3(0, 0.02, -0.035);
    this.dealerPath([a.clone().add(up), b.clone().add(up).add(v3(0.02, 0, 0))], { dur: D, delay: t0, lean: 0.4, curl: 0.1 });
    const g = cs.map(c => c.gen);
    anim(D / 3, t0 + D / 3 + 0.08, (u) => {
      const tx = this.dealerTip('r').x, k = Math.max(u, Math.min(1, Math.max(0, (tx - a.x) / (b.x - a.x)))); // 손이 덜 닿아도 끝까지 펼쳐짐
      cs.forEach((c, i) => { if (c.gen !== g[i]) return; c.busy = true; c.flip = 1; c.pos.set(a.x + (b.x - a.x) * k * i / 2, TABLE_Y + 0.001 + i * 0.0016 * (1 - k), a.z); c.apply(); });
    }, () => cs.forEach((c, i) => { if (c.gen === g[i]) moveCard(c, s[i], { yaw: 0, flip: 1, dur: 0.1, arc: 0 }); }));
    sfx.sweep(t0 + D / 3 + 0.1);
  }
  // 딜러 오른손이 카드 위를 왼→오른쪽으로 슥 지나가고, 손이 지나가는 순서대로 카드가 뒤집힘
  sweepFlip(idx, t0) {
    const D = 1.1, a = this.boardSlot(idx[0]), b = this.boardSlot(idx[idx.length - 1]);
    const up = v3(0, 0.03, -0.05); // 카드 바로 위(딜러 쪽)로 지나가 카드를 가리지 않게
    this.dealerPath([a.clone().add(up).add(v3(-0.03, 0, 0)), b.clone().add(up).add(v3(0.03, 0, 0))], { dur: D, delay: t0, lean: 0.4, curl: 0.15 });
    idx.forEach((i, k) => {
      const tf = t0 + D / 3 + 0.08 + (idx.length > 1 ? k * (D / 3) / (idx.length - 1) : D / 6);
      this.flipCard(this.board[i], tf, 0.28);
      sfx.flip(tf + 0.12);
    });
  }
  // 손가락 끝을 카드 가장자리 밑에 넣어 들어 올리면 카드가 그 손끝을 따라 일어서고, 반쯤 넘어가면 스스로 넘어가 앞면으로 눕는다
  edgeFlip(c, slot, t0) {
    const s = c.group.scale.x || 1, hw = CW * s / 2, D = 1.05;
    const e0 = v3(slot.x - hw, TABLE_Y, slot.z);
    later(t0, () => {
      const d = this.dealer, base = d.basePos || d.root.position;
      const off = this.dealerTip('r').sub(base.clone().add(d.cur.rH)); // 손 목표점 → 손가락 끝
      const pts = [e0.clone().add(v3(-0.03, 0.015, -0.02)), e0.clone().add(v3(0.004, 0.003, 0)), v3(slot.x - hw * 0.2, TABLE_Y + hw * 1.05, slot.z)].map(p => p.sub(off));
      this.dealerPath(pts, { dur: D, lean: 0.45, curl: 0.15, minY: 0 }); // 손끝 위치를 직접 맞춤
    });
    let th = 0, on = false;
    c.busy = true;
    const gen = c.gen;
    anim(D * 0.45, t0 + D * 0.42, (u) => {
      if (c.gen !== gen) return;
      const tip = this.dealerTip('r');
      const edge = v3(slot.x - hw * Math.cos(th * Math.PI), TABLE_Y + Math.sin(th * Math.PI) * hw, slot.z);
      if (!on && tip.distanceTo(edge) < 0.05) on = true;
      if (on) th = Math.max(th, Math.min(0.62, Math.atan2(Math.max(0, tip.y - TABLE_Y), slot.x - tip.x) / Math.PI));
      else if (u > 0.6) th = Math.max(th, (u - 0.6) * 1.2); // 손이 덜 닿아도 멈춰 있지 않게
      c.flip = th; c.pos.copy(slot); c.apply();
    }, () => {
      if (c.gen !== gen) return;
      const th0 = th;
      anim(0.22, 0, (u) => { if (c.gen !== gen) return; c.flip = th0 + (1 - th0) * u * u; c.pos.copy(slot); c.apply(); }, () => { if (c.gen !== gen) return; c.flip = 1; c.busy = false; c.apply(); });
      sfx.flip(0.12);
    });
  }
  flipCard(c, delay, dur) {
    const gen = c.gen; // 뒤집기 전에 카드를 치웠으면(새 핸드·상태 다시 맞춤) 숨은 카드를 다시 뒤집거나 busy로 남기지 않음
    let y0; anim(dur, delay, (u, f) => { if (c.gen !== gen) return; if (f) { c.busy = true; y0 = c.pos.y; } c.flip = ease(u); c.pos.y = y0 + Math.sin(u * Math.PI) * 0.012; c.apply(); }, () => { if (c.gen === gen) c.busy = false; });
  }

  turnCard(i, st, t0) {
    // 테이블을 톡 치고 → 번 1장 → 다음 카드를 손목을 돌려 앞면으로 바로 내려놓음 (실제 딜러의 턴·리버)
    this.dealerTap(t0);
    this.burn(i - 2, t0 + 0.68);
    const c = this.board[i];
    c.gen = (c.gen || 0) + 1;
    c.setFace(st.board[i]); c.flip = 0; c.yaw = 0.15;
    this.pitchCard(c, this.boardSlot(i), t0 + 1.12, { yaw: 0, flip: 1, flipHold: true, dur: 0.3, arc: 0.008, roll: 1.1 });
    sfx.card(t0 + 1.12, 0.3); sfx.flip(t0 + 0.98);
  }

  // 쇼다운 자동 공개 + 본인이 고른 카드 공개
  revealSequence(st) {
    if (this.cardsCollected) return; // 이미 카드를 거둬 간 뒤의 공개는 화면 패널로만 (새 핸드 카드와 섞이지 않게)
    // 카드 오픈: 각자 카드를 앞(베팅 라인 안쪽)으로 내밀며 뒤집고, 위에서 보드와 함께 클로즈업
    const full = this.revealSelf(st) || st.allinShow;
    let any = false;
    st.seats.forEach((p, seat) => {
      if (!p || !p.inHand || p.folded || !p.hole) return;
      const sv = this.viewOf(seat);
      sv.cards.forEach((c, i) => {
        const show = p.hole[i] && (full || (p.shown && p.shown[i]));
        if (!show || c.revealing || c.flip > 0.5) return;
        c.revealing = true; any = true; const gen = c.gen = (c.gen || 0) + 1;
        c.setFace(p.hole[i]); c.setBend(0);
        const to = this.revealSpot(sv, i);
        if (sv.char && sv.char.body) {
          // 오른손으로 카드를 집어 → 앞으로 내밀며 손목을 돌려 뒤집고 → 내려놓음 (카드는 손가락 끝을 따라감)
          const T = 1.5, toL = sv.group.worldToLocal(to.clone()), cL = sv.group.worldToLocal(c.pos.clone());
          if (i === 0) sv.char.play('path', { r: [cL.clone().add(v3(0.0, 0.035, -0.05)), toL.clone().add(v3(0, 0.05, -0.05))], dur: T, lean: 0.3 });
          const t0 = 0.3 + T / 3 + 0.08, t1 = 0.3 + T * 2 / 3 + 0.08, off = (i ? -0.028 : 0.028);
          let s0, y0;
          c.busy = true;
          anim(t1 - t0, t0, (u, f) => {
            if (c.gen !== gen) return;
            if (f) { s0 = c.pos.clone(); y0 = c.yaw; }
            const tip = sv.tipWorld('r'), side = v3(Math.cos(sv.yaw), 0, -Math.sin(sv.yaw));
            const tgt = tip.clone().addScaledVector(side, off); tgt.y = Math.max(TABLE_Y + 0.003, tip.y - 0.015);
            const w = Math.min(1, u * 4);
            c.pos.lerpVectors(s0, tgt, w * w * (3 - 2 * w)); c.flip = ease(u); c.yaw = y0 + (sv.yaw - y0) * u; c.apply();
          }, () => { if (c.gen === gen) moveCard(c, to, { yaw: sv.yaw, flip: 1, dur: 0.18, arc: 0, done: () => { c.revealing = false; } }); });
          sfx.flip(t1);
        } else {
          moveCard(c, to, { yaw: sv.yaw, flip: 1, dur: 0.55, delay: 0.3 + i * 0.1, arc: 0.04, done: () => { c.revealing = false; } });
          sfx.flip(0.6 + i * 0.1);
        }
      });
    });
    // 위에서 내려다보는 연출 카메라는 쓰지 않음 (공개 카드는 화면 패널로 보여줌)
  }

  // 공개 카드 위치: 보드 주변에 자리마다 정해진 칸 (옆자리끼리 겹치지 않게, 세로 화면은 보드 가까이)
  // 오른쪽 절반(0~4번)만 적고 왼쪽은 좌우 대칭 (k번 ↔ 8-k번)
  revealSpot(sv, i) {
    const portrait = this.camera.aspect < 0.9;
    const SPOTS = portrait
      ? [[0.33, -0.31], [0.63, -0.09], [0.56, 0.21], [0.31, 0.33], [0, 0.36]]
      : [[0.66, -0.30], [0.93, -0.03], [0.81, 0.21], [0.41, 0.28], [0, 0.31]];
    const slot = this.seats.indexOf(sv);
    let base;
    if (slot >= 0 && slot < NSEAT) {
      const k = slot <= 4 ? slot : 8 - slot, [x, z] = SPOTS[k];
      base = v3(slot <= 4 ? x : -x, TABLE_Y + 0.002, z);
    } else {
      const d = sv.group.position.clone().setY(0).normalize();
      base = v3(d.x * 0.6, TABLE_Y + 0.002, d.z * 0.3);
    }
    const side = v3(Math.cos(sv.yaw), 0, -Math.sin(sv.yaw)); // 그 사람 기준 오른쪽(-x) 방향의 반대
    base.addScaledVector(side, i ? -0.058 : 0.058);
    return base;
  }

  // 위에서 보드와 공개된 카드를 내려다보는 연출 카메라
  startCine(dur) {
    this.cine = { t: -0.35, dur };
  }
  cinePose() {
    const portrait = this.camera.aspect < 0.9;
    // 세로 화면: 너무 수직으로 내려다보면 딜러·옆 사람 상체가 잘려서 비스듬히
    const P = portrait ? v3(0, 2.35, 1.0) : v3(0, 2.05, 1.0);
    const T = v3(0, TABLE_Y, portrait ? -0.12 : 0.02);
    this._dummy = this._dummy || new THREE.PerspectiveCamera();
    this._dummy.position.copy(P); this._dummy.up.set(0, 1, 0); this._dummy.lookAt(T);
    return { P, Q: this._dummy.quaternion.clone(), fov: portrait ? 72 : 50 };
  }
  updateCine(dt) {
    const c = this.cine, cam = this.camera;
    c.t += dt;
    if (c.t < 0) return false;
    const a = Math.min(1, dt * 3.2);
    if (c.t < c.dur) {
      if (cam.parent !== this.scene) this.scene.attach(cam);
      const { P, Q, fov } = this.cinePose();
      cam.position.lerp(P, a); cam.quaternion.slerp(Q, a);
      cam.fov += (fov - cam.fov) * a; cam.updateProjectionMatrix();
      return true;
    }
    // 원래 시점으로 부드럽게 복귀
    const ch = this.selfChar();
    if (!ch) { this.cine = null; if (this.spec) this.placeSpecCam(); return false; }
    ch.eye.updateWorldMatrix(true, false);
    const P = ch.eye.localToWorld(CAM_OFF.clone()), Q = ch.eye.getWorldQuaternion(new THREE.Quaternion());
    cam.position.lerp(P, a); cam.quaternion.slerp(Q, a);
    cam.fov += (this.baseFov - cam.fov) * a; cam.updateProjectionMatrix();
    if (c.t > c.dur + 0.9 || cam.position.distanceTo(P) < 0.01) {
      this.cine = null;
      ch.eye.add(cam); cam.position.copy(CAM_OFF); cam.quaternion.identity();
    }
    return true;
  }

  // 핸드 종료: 팟 칩 모으기 끝 → 승자에게 → (결과를 본 뒤) 카드 수거. 다음 핸드는 수거가 끝난 뒤 딜링
  handEnd(results, showdown) {
    // 리버에서 뒤집힌 사람이 딜러 손목을 응징 → 끝난 뒤(7초)에 팟 전달·수거
    if (results && results.badbeat && !results._bbDone) {
      results._bbDone = true;
      this.punish(results.badbeat.seat, results.badbeat.weapon, 1.0);
      this.bbTimer = later(6.0, () => this.handEnd(results, showdown));
      return;
    }
    this.potDoneIn = 0; this.potPushedIn = 0;
    this.pushPot(results);
    if (this.collectTimer) this.collectTimer.cancel = true;
    // 쇼다운: 승자가 팟을 끌어온 뒤 수거 / 다 폴드한 판: 딜러가 팟을 밀어 준 직후(승자가 끌어오는 동안) 수거 시작
    // (예전엔 다 폴드한 판도 끌어오기가 끝난 5.7초 뒤에 시작해 8.7초에 끝남 → 7초 뒤 오는 다음 딜링이 1.7초 밀리고 서버의 액션 허용 시각보다 카드가 늦게 도착)
    const at = showdown ? Math.max(5.6, this.potDoneIn || 0) : Math.max(3.0, this.potPushedIn || this.potDoneIn || 0);
    this.collectTimer = later(at, () => this.collectCards());
  }

  // 테이블 위 카드 객체 전부 (보드 5 · 번 3 · 자리마다 2)
  allCards() { return [...this.board, ...this.burns, ...this.seats.flatMap(sv => sv.cards)]; }
  // 지금 테이블에 보이는 카드 수 (검수·테스트용)
  visibleCards() { return this.allCards().filter(c => c.group.visible).length; }

  collectCards() {
    this.cardsCollected = true;
    // 움직이는 중인 카드(공개·폴드·딜 동작 중)도 같이 거둠: 그 동작은 멈추고(gen 변경) 지금 자리에서 수거
    // (예전엔 움직이는 카드를 빼고 거둬서, 마침 카드를 보여 주던 사람의 카드가 다음 판까지 테이블에 남았음)
    const old = this.allCards().filter(c => c.group.visible);
    old.forEach(c => { if (c.busy || c.revealing) { c.gen = (c.gen || 0) + 1; c.busy = false; c.revealing = false; } });
    if (!old.length) return 0;
    if (this.cine && this.cine.t < this.cine.dur) this.cine.t = this.cine.dur;
    // 딜러 오른손이 오른쪽 → 왼쪽 순서로 카드를 쓸어 트레이 앞(G)에 모으고 → 집어서 왼손 덱에 합침
    // 카드는 실제 손바닥 위치를 따라가므로 손과 카드 경로가 항상 일치
    // 각자 자기 카드를 손으로 가운데로 밀어 낸 다음 → 딜러가 모음
    let pushT = 0;
    this.seats.forEach((sv, si) => {
      const cs = sv.cards.filter(c => old.includes(c));
      if (!cs.length || sv.inMuck || !sv.char || !sv.char.body || sv.char.oneShot) return;
      const from = sv.group.worldToLocal(cs[0].pos.clone()).setY(TABLE_Y);
      if (from.z > 0.72) return; // 쇼다운으로 앞에 내놓은 카드는 딜러가 바로 모음
      const fwd = from.clone().add(v3(0, 0, 0.22));
      const d0 = 0.05 + (si % 3) * 0.08;
      const pk = { ok: true };
      later(d0, () => { if (sv.char.oneShot) pk.ok = false; else sv.char.play('pushin', { from, to: fwd, hand: 'r' }); }); // 다른 동작 중이면 카드는 제자리 (딜러가 모음)
      const dir = sv.group.localToWorld(fwd.clone()).sub(sv.group.localToWorld(from.clone())).setY(0).normalize();
      const side = v3(Math.cos(sv.yaw), 0, -Math.sin(sv.yaw));
      cs.forEach((c, i) => {
        let s0;
        anim(1.6 * 0.34, d0 + 1.6 * 0.34 + 0.08, (u, f) => {
          if (f) { c.busy = true; s0 = c.pos.clone(); }
          if (!pk.ok) return;
          const tip = sv.tipWorld('r'), tgt = v3(tip.x, s0.y, tip.z).addScaledVector(dir, CL * 0.55).addScaledVector(side, i ? -0.03 : 0.03);
          const w = Math.min(1, u * 4); c.pos.lerpVectors(s0, tgt, w * w * (3 - 2 * w)); c.apply();
        }, () => { c.busy = false; });
      });
      pushT = Math.max(pushT, d0 + 1.6 * 0.68 + 0.1);
    });
    const G = v3(-0.1, TABLE_Y, this.trayZ + 0.15);
    const sides = [[], []]; // [딜러 오른쪽, 왼쪽]
    old.forEach(c => { c.setBend(0); sides[this.dLocal(c.pos).x < 0 ? 0 : 1].push(c); });
    const D = 1.1;
    let t = Math.max(0.3, pushT);
    const follow = (cards, t0, dur, place) => {
      const s0 = [];
      anim(dur, t0, (u, f) => {
        const p = this.dealerPalm('r'), w = Math.min(1, u * 3), sw = w * w * (3 - 2 * w);
        cards.forEach((c, i) => { if (f) { c.busy = true; s0[i] = c.pos.clone(); s0[i].g = c.gen; } if (c.gen !== s0[i].g) return; place(c, i, p, u); c.pos.lerpVectors(s0[i], c.pos, sw); c.apply(); });
      });
    };
    // 딜러 기준 좌표로 손이 닿는 곳 (오른손 쪽 먼저, 다음 반대쪽)
    this.dealer.root.updateMatrixWorld(true);
    const fz = this.dLocal(v3(0, TABLE_Y, -0.2)).z;
    const farW = x => { const w = this.dealer.root.localToWorld(v3(x, 0, fz)); w.y = TABLE_Y; return w; };
    [[farW(-0.3)], [farW(0.3)]].forEach(([far], k) => {
      const cards = sides[k]; if (!cards.length) return;
      // 1) 카드들이 손이 닿을 곳(far)으로 모임 — 손이 도착하는 시각에 맞춰
      const arrive = t + D / 3 + 0.08;
      cards.forEach((c, i) => moveCard(c, far.clone().add(v3((i % 3 - 1) * 0.012, 0.002 + i * 0.0016, 0)), { yaw: c.yaw * 0.5, dur: 0.55, delay: arrive - 0.55 + i * 0.015, arc: 0.015 }));
      this.dealerPath([far.clone().add(v3(0, 0.02, 0.05)), G.clone().add(v3(0, 0.02, 0.05))], { dur: D, delay: t, lean: 0.4, curl: 0.15, minY: TABLE_Y + 0.07 });
      // 2) 손바닥 앞(딜러 쪽)에 붙어서 G까지 끌려옴
      const dir = G.clone().sub(far).setY(0).normalize();
      sfx.sweep(arrive + 0.04); // 쪽마다 딜러가 쓸어 오는 순간 (예전엔 두 쪽 중 마지막 한 번만 소리)
      follow(cards, arrive + 0.04 + cards.length * 0.015, D / 3, (c, i, p) => { c.pos.set(p.x, TABLE_Y + 0.002 + i * 0.0016, p.z).addScaledVector(dir, 0.05); });
      t += D * 2 / 3 + 0.1;
    });
    // 3) 모인 더미를 오른손으로 집어 왼손 덱 위에 얹음
    const all = old, tP = t + 0.1, P = 0.75;
    this.dealerPath([G.clone().add(v3(0, 0.025, 0.02)), this.deckWorld().add(v3(0, 0.03, 0))], { dur: P, delay: tP, lean: 0.2, curl: 0.4 });
    const f0 = all.map(c => c.flip);
    // 집어 든 뭉치를 손 안에서 뒤집어 뒷면으로 (공중에서 카드가 혼자 서지 않게)
    follow(all, tP + P / 3 + 0.08, P / 3, (c, i, p, u) => { c.pos.set(p.x, Math.max(TABLE_Y + 0.002, p.y - 0.012) + i * 0.0012, p.z); }); // 뒤집지 않고 그대로 덱에 합침 (공중에서 카드가 서지 않게)
    const g0 = new Map(all.map(c => [c, c.gen])), mine = c => c.gen === g0.get(c); // 새 핸드에 다시 쓰인 카드는 건드리지 않음
    anim(0.12, tP + P * 2 / 3 + 0.08, (u, f) => { all.filter(mine).forEach(c => { c.pos.lerp(this.deckWorld(), u); c.apply(); }); }, () => all.filter(mine).forEach(c => c.hide()));
    sfx.sweep(0.75); sfx.card(tP + P * 2 / 3); // 0.75: 각자 카드를 밀기 시작하는 때
    this.seats.forEach(sv => { sv.inMuck = false; });
    this.shownBoard = 0; this.muckN = 0;
    this.collectUntil = wclock + tP + P + 0.2;
    return tP + P + 0.2;
  }
  pushPot(results) {
    // 딜러가 팟을 승자에게 밀어줌 (사이드팟은 각각의 승자에게, 나눠 먹으면 나눠서)
    // 같은 사람 몫(메인·사이드팟)은 한 번에 밀어 줌 → 승자 수만큼만 1.6초 간격 (예전: 팟×승자마다 따로 밀어 다섯 몫이면 10초 넘게 걸려 다음 딜링이 4초 밀림)
    const bySeat = new Map();
    for (const pot of results.pots) {
      const n = pot.winners.length; if (!n) continue;
      const each = Math.floor(pot.amount / n);
      pot.winners.forEach((w, i) => bySeat.set(w, (bySeat.get(w) || 0) + each + (i < pot.amount - each * n ? 1 : 0)));
    }
    const shares = [...bySeat].map(([seat, amt]) => ({ seat, amt }));
    if (!shares.length) return;
    const left = {}; shares.forEach(sh => (left[sh.seat] = (left[sh.seat] || 0) + 1));
    const p0 = Math.max(0.3, (this.collectEndAt || 0) - wclock + 0.3); // 베팅 칩 모으기가 끝난 직후
    this.potDoneIn = p0 + 0.5 + (shares.length - 1) * 1.6 + 2.9;
    this.potPushedIn = p0 + 0.5 + (shares.length - 1) * 1.6 + 1.3 + 0.15; // 딜러 손이 마지막 몫을 다 밀어 준 시각
    later(p0, () => {
      disposePile(this.potPile); this.potPile = null; this.shownPot = 0;
      shares.forEach((sh, k) => {
        const pile = makePile(sh.amt, { cap: 14, maxCols: 6 });
        pile.position.copy(POT_POS).add(v3((k - (shares.length - 1) / 2) * 0.09, 0, 0)); this.scene.add(pile);
        const wsv = this.viewOf(sh.seat);
        this.handOverPot(pile, wsv, 0.5 + k * 1.6, () => { if (--left[sh.seat] === 0 && wsv.pendingStack) { const f = wsv.pendingStack; wsv.pendingStack = null; f(); } });
      });
    });
  }
  dealerTip(k = 'r') {
    const d = this.dealer; d.root.updateMatrixWorld(true);
    if (d.body) return d.root.localToWorld(d.body.fingertip(d, k));
    return d.root.localToWorld(d.cur[k + 'H'].clone());
  }
  // obj를 손가락 끝(getTip) 바로 앞에 붙여 테이블 위로 밀고 감 (t0~t1, 처음엔 부드럽게 붙음)
  pushWith(obj, getTip, dirFn, t0, t1, done, clamp) {
    let s0;
    anim(t1 - t0, t0, (u, f) => {
      if (f) s0 = obj.position.clone();
      const tip = getTip(), dir = dirFn();
      const tgt = v3(tip.x, TABLE_Y, tip.z).addScaledVector(dir, 0.03);
      if (clamp) clamp(tgt);
      const w = Math.min(1, u * 4);
      obj.position.lerpVectors(s0, tgt, w * w * (3 - 2 * w));
    }, done);
  }
  // 팟 전달: 딜러가 칩 뒤에 손가락을 대고 승자 쪽으로 밀어줌 → 승자가 양손으로 받아 자기 스택으로 끌어옴
  handOverPot(pile, wsv, d0, onArrive) {
    const dst = wsv.stackWorld();
    const recv = wsv.local(v3(0.05, TABLE_Y, 0.7)); // 승자가 손을 뻗어 받는 곳 (공개한 카드와 겹치지 않게 카드 자리와 베팅 라인 사이)
    const p0 = pile.position.clone();
    const dir = recv.clone().sub(p0).setY(0).normalize();
    // 딜러 손이 닿는 범위 안에서만 민다
    const reach = Math.min(0.24, recv.distanceTo(p0) * 0.5);
    const behind = p0.clone().addScaledVector(dir, -0.06).add(v3(0, 0.03, 0)), end = p0.clone().addScaledVector(dir, reach).add(v3(0, 0.03, 0));
    const T = 1.3;
    this.dealerPath([behind, end], { dur: T, delay: d0, lean: 0.45, curl: 0.3 });
    const tA = d0 + T / 3 + 0.1, tB = d0 + T * 2 / 3 + 0.1;
    this.pushWith(pile, () => this.dealerTip('r'), () => dir, tA, tB);
    // 보드 카드 줄을 가로지르면 보드 끝 바깥으로 돌아서 (카드 위를 덮치지 않게)
    const from = p0.clone().addScaledVector(dir, reach + 0.03);
    const halfW = 2.5 * 0.118 * BOARD_S + 0.05;
    const crosses = recv.z > BOARD_Z - 0.06 && Math.abs(from.x + (recv.x - from.x) * ((BOARD_Z - from.z) / (recv.z - from.z))) < halfW;
    let t = tB;
    if (crosses) { const wp = v3(Math.sign(recv.x || 1) * (halfW + 0.04), TABLE_Y, BOARD_Z); movePile(pile, wp, 0.45, t, 0.004); t += 0.45; }
    const slide = Math.max(0.3, Math.min(0.7, recv.distanceTo(from) * 1.2));
    movePile(pile, recv, slide, t, 0.004); t += slide;
    sfx.chips(8, tA);
    // 승자: 양손으로 감싸 끌어옴 (rake: 앞으로 뻗음 0~0.35 → 끌어옴 0.4~0.75)
    const R = 1.8, rs = t - R * 0.36;
    later(Math.max(0, rs), () => { if (wsv.char) wsv.char.play('rake'); });
    const mid = () => wsv.tipWorld('l').lerp(wsv.tipWorld('r'), 0.5);
    // 끌어올 때 칩은 손가락 끝보다 플레이어 쪽(스택 쪽)에 있음
    // 칩 더미(지름 약 10cm)가 음료칸에 걸치지 않게 스택 쪽으로는 70%까지만 끌어옴
    const rk = dst.clone().sub(recv).setY(0), rkL = rk.length(); rk.normalize();
    const lim = q => { const d = q.clone().sub(recv).setY(0).dot(rk); if (d > rkL * 0.7) q.addScaledVector(rk, rkL * 0.7 - d); const l = wsv.group.worldToLocal(q.clone()); if (l.z < 0.6) { l.z = 0.6; q.copy(wsv.group.localToWorld(l)); } }; // 손이 다른 동작 중이라 레일 쪽에 있어도 칩은 펠트 안에
    if (wsv.char) this.pushWith(pile, mid, () => rk, rs + R * 0.42, rs + R * 0.76, () => { disposePile(pile); onArrive?.(); }, lim);
    else later(t + 0.6, () => { disposePile(pile); onArrive?.(); });
    sfx.chips(6, rs + R * 0.5);
  }

  placeDeck() {
    const d = this.dealer;
    d.root.updateMatrixWorld(true);
    // 덱 섞는 중: 덱을 펠트에 내려놓고(down) 섞는 동안엔 뭉치·카드만 보이고, 다 섞으면 앞에서 집어 듦(up)
    const sh = this.shuf;
    if (sh && sh.t >= 0) {
      const [s, u] = this.shufStep(sh, sh.t), sm = x => x * x * (3 - 2 * x), cl = x => Math.min(1, Math.max(0, x));
      const k = s.k === 'down' ? sm(cl(u / 0.8)) : s.k === 'up' ? 1 - sm(cl((u - 0.3) / 0.7)) : 1;
      d.noDeck = Math.min(1, k * 1.5);
      this.placeDeckInHand(d);
      if (k > 0) {
        const at = (s.k === 'up' ? sh.K : sh.C).clone().setY(TABLE_Y + 0.011 * this.deck.scale.y);
        this.deck.position.lerp(at, k); this.deck.quaternion.slerp(new THREE.Quaternion(), k);
      }
      return;
    }
    // 응징 장면: 딜러가 덱을 테이블에 내려놓고 빈손이 됨 (예전엔 맞는 내내 왼손에 덱을 쥐고 있어 카드를 든 채 버둥거림)
    const dd = this.deckDown;
    if (dd) {
      dd.t += this.lastDt || 0.016;
      const k = Math.min(1, dd.t / 0.35) * (dd.out ? 1 - Math.min(1, (dd.t - dd.out) / 0.45) : 1);
      d.noDeck = k;
      if (dd.out && dd.t - dd.out >= 0.45) { this.deckDown = null; d.noDeck = 0; }
      if (k > 0) {
        const base = (d.basePos || d.root.position).clone().setY(0), toC = base.clone().multiplyScalar(-1).normalize();
        const side = v3(-toC.z, 0, toC.x);
        const rest = base.clone().addScaledVector(toC, 0.5).addScaledVector(side, dd.side * 0.3).setY(TABLE_Y + 0.011 * this.deck.scale.y + 0.001);
        const restQ = new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), Math.atan2(toC.x, toC.z) + 0.2 * dd.side);
        this.placeDeckInHand(d);
        this.deck.position.lerp(rest, k); this.deck.quaternion.slerp(restQ, k);
        return;
      }
    }
    this.placeDeckInHand(d);
  }
  placeDeckInHand(d) {
    if (d.body) { // 실사 딜러: 왼손 손바닥 위에 덱
      // 덱을 손바닥 면에 평행하게, 긴 쪽을 손가락 방향으로 놓고 손바닥 두께만큼 띄움 → 손가락은 덱 아래·앞 가장자리를 감싸고 덱을 뚫지 않음
      // (예전엔 덱을 거의 수평으로 손가락 뿌리 쪽에 얹어, 기울어진 손바닥·구부린 손가락이 덱 속으로 파고들어 손과 덱이 붙어 보였음)
      const B = d.body.B, h = B.L_Hand.getWorldPosition(new THREE.Vector3()), f = B.L_Finger2.getWorldPosition(new THREE.Vector3());
      // 손바닥 방향은 실제 손 뼈 기준 (도형 손 방향을 쓰면 손목 한계·비틀림 한계로 실제 손이 덜 돈 만큼 덱이 손바닥을 뚫었음)
      const n = v3(0, -1, 0).applyQuaternion(B.L_Hand.getWorldQuaternion(new THREE.Quaternion()).multiply(d.body.handOff.l.clone().invert()));
      const fwd = f.clone().sub(h); fwd.addScaledVector(n, -fwd.dot(n)).normalize();
      if (this.deckYaw) fwd.applyAxisAngle(n, this.deckYaw);
      const sideV = new THREE.Vector3().crossVectors(n, fwd);
      this.deck.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(sideV, n, fwd));
      // 손바닥 피부 정점을 덱 상자와 직접 비교해 정함: 예전 값(뼈에서 15mm, 가운데)은 손바닥 가운데 살이 덱 속으로 14mm 들어가 위에서 보면 엄지 두덩이 덱을 뚫고 나왔음
      // → 36mm 띄우고 손목 쪽으로 조금(0.42) 당겨, 손바닥에 얹힌 덱을 손가락이 앞 가장자리에서 감싸게 함 (character.js의 deckCurl 0.75와 짝)
      this.deck.position.copy(h.lerp(f, this.deckF ?? 0.42)).addScaledVector(n, this.deckOff ?? 0.036).addScaledVector(sideV, this.deckSide ?? 0);
      return;
    } else {
      const h = d.root.localToWorld(d.cur.lH.clone());
      this.deck.position.copy(h).add(v3(0.02, -0.012, 0.035));
    }
    this.deck.rotation.y = 0.15;
  }

  dealAnim() {}
  // 내 카드·보드 카드가 아직 날아가거나 뒤집히는 중인지 (느린 기기에서 게임 시계가 실제 시간보다 늦으면 서버의 '준비 완료'보다 늦게 끝남)
  cardsSettled() {
    const sv = this.mySeat >= 0 ? this.viewOf(this.mySeat) : null;
    return !(sv ? sv.cards : []).some(c => c.busy) && !this.board.some(c => c.group.visible && (c.busy || c.flip < 0.99)); // 보드는 엎어 깐 뒤 뒤집기 전 틈도 포함
  }
  // 화면에서 실제로 앞면이 보이는 보드 카드 수 (족보 패널이 아직 안 뒤집힌 카드를 미리 알려주지 않게)
  faceUpBoard() { return this.board.filter(c => c.group.visible && c.flip > 0.5).length; }

  // 액션이 확실히 보이도록 머리 위에 큰 글자로 잠깐 표시
  actionPop(sv, ev) {
    const name = ev.type === 'raise' && ev.bet ? '벳' : { fold: '폴드', check: '체크', call: '콜', raise: '레이즈', allin: '올인' }[ev.type];
    if (!name) return;
    const text = ev.amount && ev.type !== 'allin' ? `${name} ${ev.amount.toLocaleString()}` : name;
    const col = { fold: '#8a8a8a', check: '#4fa8ff', call: '#3fbf6a', raise: '#e0a640', allin: '#e53935' }[ev.type];
    const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
    const g = c.getContext('2d');
    g.font = '900 150px "Noto Sans KR", sans-serif'; const w = Math.min(1000, g.measureText(text).width + 120);
    g.fillStyle = col; g.beginPath(); g.roundRect ? g.roundRect(512 - w / 2, 20, w, 216, 108) : g.rect(512 - w / 2, 20, w, 216); g.fill();
    g.lineWidth = 10; g.strokeStyle = 'rgba(0,0,0,0.45)'; g.stroke();
    g.fillStyle = ev.type === 'raise' ? '#1a0f05' : '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 512, 132, 960);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true, sizeAttenuation: false }));
    const big = this.spec ? 0.14 : this.camera.aspect < 1 ? 0.42 : 0.3; // 화면 대비 크기 (세로 화면은 더 크게, 관전 탑뷰는 작게 — 1인칭 크기 그대로면 테이블·자리 버튼을 덮음)
    sp.scale.set(big, big / 4, 1); sp.renderOrder = 20;
    sp.position.copy(sv.local(v3(0, 1.74, -0.02)));
    if (sv.isSelf) sp.position.copy(sv.local(v3(0, 0.86, 0.72))); // 내 것은 내 카드 바로 위 (보드 카드를 가리지 않게)
    this.scene.add(sp);
    const y0 = sp.position.y;
    anim(3.0, 0.15, u => { sp.position.y = y0 + u * 0.04; sp.material.opacity = u < 0.75 ? 1 : 1 - (u - 0.75) / 0.25; },
      () => { this.scene.remove(sp); t.dispose(); sp.material.dispose(); });
  }

  playAction(ev) {
    const sv = this.viewOf(ev.seat);
    if (!sv.char) return;
    this.actionPop(sv, ev);
    sv.char.play(ev.type);
    if (ev.type === 'fold') {
      sv.inMuck = true;
      sv.cards.forEach((c, i) => {
        if (!c.group.visible) return;
        c.setBend(0);
        const to = MUCK_POS.clone().add(v3((Math.random() - 0.5) * 0.08, 0.002 + (this.muckN = (this.muckN || 0) + 1) * 0.0035, (Math.random() - 0.5) * 0.06));
        moveCard(c, to, { yaw: Math.random() * 3, flip: 0, dur: 0.75, delay: 0.45 + i * 0.06, arc: 0.04 });
      });
      sfx.sweep(0.6);
      this.dealerPath([MUCK_POS.clone().add(v3(0.06, 0.03, 0.08)), MUCK_POS.clone().add(v3(0, 0.03, 0))], { dur: 0.8, delay: 1.3, lean: 0.3 });
    }
    if (ev.type === 'check') { sfx.knock(0.36); sfx.knock(0.56); } // 손이 펠트를 치는 순간 (character.js 체크 동작과 맞춤)
  }

  gesture(seat, type, on, target) {
    const sv = this.viewOf(seat);
    if (!sv.char) return;
    if (type === 'beer') return this.throwBeer(sv, target);
    if (type in sv.char.held) { if (on) sv.char.oneShot = null; sv.char.held[type] = on; } // 새 동작 시작 시 이전 동작 멈춤
    else { sv.char.play(type); if (type === 'drink') sfx.gulp(1.0); if (type === 'throw') this.throwTrash(sv); }
  }

  // 응징 무기 (손잡이 끝이 원점, 무기가 +Y로 뻗고 때리는 면이 +Z)
  makeWeapon(type) {
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: '#8a5a2b', roughness: 0.7 });
    const steel = new THREE.MeshStandardMaterial({ color: '#b9bec4', roughness: 0.28, metalness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: '#2a2622', roughness: 0.6 });
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; g.add(m); return m; };
    let len = 0.33;
    if (type === 'claw') { // 장도리
      add(new THREE.CylinderGeometry(0.013, 0.016, 0.32, 10), wood, 0, 0.14, 0);
      add(new THREE.CylinderGeometry(0.017, 0.017, 0.07, 12), steel, 0, 0.31, 0.03, Math.PI / 2);
      add(new THREE.BoxGeometry(0.03, 0.03, 0.03), steel, 0, 0.31, -0.01);
      add(new THREE.BoxGeometry(0.012, 0.012, 0.08), steel, 0.008, 0.3, -0.06, 0.35); add(new THREE.BoxGeometry(0.012, 0.012, 0.08), steel, -0.008, 0.3, -0.06, 0.35);
      len = 0.32;
    } else if (type === 'dagger' || type === 'bayonet' || type === 'sword') { // 단검: 가죽 손잡이 + 작은 가드 + 양날 날
      const leather = new THREE.MeshStandardMaterial({ color: '#4a2e1a', roughness: 0.8 });
      add(new THREE.CylinderGeometry(0.013, 0.015, 0.1, 12), leather, 0, 0.02, 0);
      add(new THREE.SphereGeometry(0.017, 12, 10), steel, 0, -0.035, 0); // 손잡이 끝
      add(new THREE.BoxGeometry(0.014, 0.012, 0.075), steel, 0, 0.076, 0); // 가드
      const blade = add(new THREE.CylinderGeometry(0.0, 0.016, 0.2, 4), steel, 0, 0.183, 0, 0, Math.PI / 4); // 양날 (마름모 단면, 끝이 뾰족)
      blade.scale.set(0.32, 1, 1);
      len = 0.28;
    } else if (type === 'sledge') { // 오함마
      add(new THREE.CylinderGeometry(0.016, 0.019, 0.82, 10), wood, 0, 0.36, 0);
      add(new THREE.BoxGeometry(0.075, 0.075, 0.19), dark, 0, 0.8, 0);
      add(new THREE.BoxGeometry(0.078, 0.078, 0.02), steel, 0, 0.8, 0.09); add(new THREE.BoxGeometry(0.078, 0.078, 0.02), steel, 0, 0.8, -0.09);
      len = 0.8;
    } else { // 몽키스패너
      add(new THREE.BoxGeometry(0.014, 0.3, 0.034), steel, 0, 0.12, 0);
      add(new THREE.BoxGeometry(0.02, 0.05, 0.07), steel, 0, 0.29, 0.0);
      add(new THREE.BoxGeometry(0.02, 0.06, 0.018), steel, 0, 0.33, 0.026); add(new THREE.BoxGeometry(0.02, 0.05, 0.018), steel, 0, 0.33, -0.022);
      add(new THREE.CylinderGeometry(0.01, 0.01, 0.022, 12), dark, 0, 0.255, 0, 0, 0, Math.PI / 2);
      len = 0.34;
    }
    return { g, len };
  }

  // 배드비트 응징: 일어나서 딜러 손목을 잡고 무기로 한 번 크게 내려찍음 (t0초 뒤 시작, 5초)
  punish(seat, weapon, t0 = 0) {
    const sv = this.viewOf(seat), D = this.dealer;
    if (!sv || !sv.char || !D) return;
    const p = sv.group.getWorldPosition(v3()), d = (D.basePos || D.root.position).clone();
    const dir = p.clone().sub(d).setY(0), dist = dir.length(); dir.normalize();
    // 찍을 자리(딜러 손등): 응징하는 사람이 일어나 몸을 숙여 닿는 거리(최대 약 0.95m) 안에서 고르고,
    // 나머지는 딜러가 손목을 끌려와 채움. 늘 펠트 위(가장자리에서 10cm 안쪽)에 오게 함 → 테이블 밖 허공에 피가 튀지 않음
    const Mw = p.clone().addScaledVector(dir, -Math.min(1.2, Math.max(0.55, dist - 0.95)));
    { const cx = Math.max(-A, Math.min(A, Mw.x)), R = RF - 0.1, r = Math.hypot(Mw.x - cx, Mw.z); if (r > R) { Mw.x = cx + (Mw.x - cx) * R / r; Mw.z *= R / r; } }
    Mw.y = TABLE_Y + 0.02;
    // Mw = 왼손으로 잡는 딜러 손목, Sw = 그보다 8cm 응징하는 사람 쪽의 손등(찍는 자리)
    const Sw = Mw.clone().addScaledVector(dir, 0.08);
        // 딜러가 닿지 않으면 그쪽으로 살짝 끌려오고(딜러 자리 파임 안에서만) 테이블 위로 몸을 깊이 숙임
    const toM = Sw.clone().sub(d).setY(0), far = toM.length();
    toM.setLength(Math.min(0.12, Math.max(0, far - 0.8))); const pull = v3(toM.x, 0, Math.min(0.05, Math.max(0, toM.z)));
    const dLean = Math.max(0, Math.min(0.6, (far - 0.8) * 1.2));
    const { g: W, len } = this.makeWeapon(weapon);
    W.visible = false; this.scene.add(W);
    later(t0, () => { // 손목을 잡히기 전에 덱을 잡히지 않는 쪽 테이블에 내려놓음
      const lx = this.dLocal(Sw).x;
      this.deckDown = { t: 0, side: lx > 0 ? -1 : 1, out: 0 };
    });
    later(t0 + 4.6, () => { if (this.deckDown) this.deckDown.out = this.deckDown.t; });
    later(t0, () => {
      sv.char.held.peek = false; sv.char.held.shuffle = false; sv.char.held.tap = false;
      sv.char.oneShot = null; sv.char.punishLive = null; sv.char.play('punish', { M: sv.group.worldToLocal(Mw.clone()), S: sv.group.worldToLocal(Sw.clone()), len, weapon });
      sfx.whoosh?.(0.2);
    });
    later(t0 + 1.2, () => { D.grabbed = { t: 0, dur: 2.6, Mw: Sw.clone(), pull, lean: dLean }; });
    // 무기를 오른손에 붙이고 휘두르는 방향으로 회전
    const _m = new THREE.Matrix4(), liveS = Sw.clone();
    let wt = -t0; // 무기는 손 위치가 확정된 뒤(같은 프레임) 붙임
    (this.post ||= []).push(() => {
      wt += this.lastDt || 0.016; if (wt < 0) return; const u = wt / 5.0; if (u >= 1) { this.scene.remove(W); return false; }
      const pu = sv.char.punish;
      // 무기는 손을 들어 올리기 시작할 때 꺼내 들고(빠르게 커짐), 다 내리면 넣음 → 쉬는 손에서 늘어진 무기가 테이블을 뚫지 않음
      const show = pu ? Math.min(1, pu.raise * 5) : 0; W.visible = show > 0.01; W.scale.setScalar(Math.max(0.01, show));
      // 딜러 손이 실제로 끌려온 자리를 따라감 (팔 길이 때문에 목표에 못 미쳐도 그 손을 잡고 그 손을 찍음)
      const G = D.grabbed;
      if (G && D.body && G.k) {
        const k = Math.min(1, G.t / 0.45), live = D.root.localToWorld(D.body.palm(D, G.k).p).setY(TABLE_Y + 0.02);
        liveS.copy(Sw).lerp(live, k);
        sv.char.punishLive = { S: sv.group.worldToLocal(liveS.clone()), M: sv.group.worldToLocal(liveS.clone().addScaledVector(dir, -0.08)) };
      }
      const tgt = liveS.clone();
      // 무기는 실제 손 방향을 따름: 손잡이가 주먹 안(손바닥 가운데)을 지나 엄지 쪽으로 뻗음 (character.js에서 손을 무기 방향으로 돌려 쥠)
      // 예전엔 무기 방향을 손과 따로 정해, 손목 각도와 상관없이 무기가 주먹을 뚫거나 손등 위에 떠 보였음
      const ch = sv.char, hq = ch.body ? ch.body.B.R_Hand.getWorldQuaternion(new THREE.Quaternion()).multiply(ch.body.handOff.r.clone().invert()) : ch.arms.r.hand.group.getWorldQuaternion(new THREE.Quaternion());
      const fz = v3(0, 0, 1).applyQuaternion(hq), fy = v3(0, 1, 0).applyQuaternion(hq);
      // 손잡이: 엄지 쪽(손 기준 +x)으로 나오되 손바닥을 비스듬히 가로질러 손가락 쪽으로 26° 기움 (실제로 망치를 쥔 손처럼)
      const y = v3(1, 0, 0).applyQuaternion(hq).multiplyScalar(Math.cos(GRIP_G)).addScaledVector(fz, Math.sin(GRIP_G)).normalize();
      // 찍는 동안 머리가 딜러 손등에 닿도록 무기를 주먹 안에서 조금(최대 26°) 돌려 맞춤 — 고화질 몸은 손목 한계·비틀림 제한 때문에
      // 손 방향이 계획보다 조금 들려, 먼 자리에서 머리가 손등 10~20cm 앞에 떨어졌음 (주먹은 그대로, 손잡이만 그 안에서 기욺)
      if (pu && pu.strike > 0 && pu.Lh) {
        const g0 = ch.body ? sv.handWorld('r').addScaledVector(fy, -0.012) : ch.root.localToWorld(ch.cur.rH.clone()).addScaledVector(fz, 0.045);
        const want = tgt.clone().add(v3(0, weapon === 'sledge' ? 0.085 : weapon === 'dagger' ? 0.025 : 0.045, 0)).sub(g0).normalize();
        const a = y.angleTo(want);
        if (a > 1e-4) y.applyQuaternion(new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(y, want), Math.min(1, 0.45 / a) * pu.strike)).normalize();
      }
      const grip = ch.body ? sv.handWorld('r').addScaledVector(fy, -0.012) : ch.root.localToWorld(ch.cur.rH.clone()).addScaledVector(fz, 0.045);
      let z = tgt.clone().sub(grip); z.addScaledVector(y, -z.dot(y)); if (z.lengthSq() < 1e-6) z.copy(fz); z.normalize();
      const x = y.clone().cross(z);
      _m.makeBasis(x, y, z); W.quaternion.setFromRotationMatrix(_m);
      // 손잡이 끝이 새끼손가락 쪽으로 조금 나오게. 긴 오함마는 머리 쪽으로 짧게 잡아(pu.Lh) 자루 뒤쪽이 주먹 밖으로 길게 나옴
      W.position.copy(grip).addScaledVector(y, -(pu && pu.Lh ? len - pu.Lh : 0.045) * Math.max(0.01, show));
    });
    // 내려찍는 순간: 소리·💥·딜러 크게 움찔
    later(t0 + 2.33, () => {
      sfx.thud?.(0); sfx.hit?.(weapon); sfx.yelp?.(0.05); sfx.yelp?.(0.5);
      D.flinch = { t: 0, side: -1 }; later(0.45, () => { D.flinch = { t: 0, side: 1 }; });
      this.bloodBurst(liveS.clone().add(v3(0, 0.03, 0)), dir.clone());
    });
  }
  // 피 튀김: 맞은 자리에서 핏방울이 사방(특히 위·바깥)으로 튀고, 떨어진 자리에 핏자국이 남았다가 천천히 사라짐
  bloodBurst(pos, away) {
    if (!this._bloodMat) {
      this._bloodMat = new THREE.MeshStandardMaterial({ color: '#6e0606', roughness: 0.25, metalness: 0.1 });
      this._dropGeo = new THREE.SphereGeometry(1, 8, 6);
      this._stainGeo = new THREE.CircleGeometry(1, 14); this._stainGeo.rotateX(-Math.PI / 2);
    }
    const N = 46, drops = [];
    for (let i = 0; i < N; i++) {
      const m = new THREE.Mesh(this._dropGeo, this._bloodMat), r = 0.002 + Math.random() * 0.005;
      m.scale.set(r, r, r); m.position.copy(pos); this.scene.add(m);
      const a = Math.random() * Math.PI * 2, sp = 0.4 + Math.random() * 1.6;
      const v = v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(sp * 0.6).addScaledVector(away, -0.4 * Math.random()); v.y = 0.6 + Math.random() * 1.6;
      drops.push({ m, v, r, done: false });
    }
    // 처음 순간 뿜어지는 피안개
    const mist = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 10), new THREE.MeshBasicMaterial({ color: '#7a0000', transparent: true, opacity: 0.4, depthWrite: false }));
    mist.position.copy(pos); this.scene.add(mist);
    anim(0.35, 0, u => { mist.scale.setScalar(1 + u * 2.5); mist.material.opacity = 0.4 * (1 - u); }, () => { this.scene.remove(mist); mist.material.dispose(); mist.geometry.dispose(); });
    const stains = [];
    anim(1.4, 0, (u, f) => {
      const dt = Math.min(0.05, this.lastDt || 0.016);
      for (const d of drops) {
        if (d.done) continue;
        d.v.y -= 9.8 * dt; d.m.position.addScaledVector(d.v, dt);
        d.m.scale.set(d.r, d.r * (1 + Math.min(1.5, d.v.length() * 0.4)), d.r); // 날아갈 때 길쭉
        if (d.m.position.y <= TABLE_Y + 0.001) {
          d.done = true; this.scene.remove(d.m);
          const st = new THREE.Mesh(this._stainGeo, this._bloodMat), rr = d.r * (1.6 + Math.random() * 1.6);
          st.scale.set(rr * (1 + Math.random() * 0.6), 1, rr); st.rotation.y = Math.random() * 3; st.position.set(d.m.position.x, TABLE_Y + 0.0012 + Math.random() * 0.0004, d.m.position.z);
          this.scene.add(st); stains.push(st);
        }
      }
    }, () => {
      drops.forEach(d => { if (!d.done) this.scene.remove(d.m); });
      // 핏자국은 다음 판 시작 전에 사라짐
      later(5.0, () => anim(1.0, 0, u => stains.forEach(s => s.scale.multiplyScalar(0.97)), () => stains.forEach(s => this.scene.remove(s))));
    });
  }
  popEmoji(pos, ch, big = 1) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); g.font = '100px serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, 64, 70);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false })); sp.renderOrder = 21;
    sp.position.copy(pos); this.scene.add(sp);
    anim(0.7, 0, u => { const k = (0.12 + 0.1 * Math.sin(Math.min(1, u * 3) * Math.PI / 2)) * big; sp.scale.set(k, k, 1); sp.material.opacity = 1 - Math.max(0, u - 0.6) / 0.4; sp.position.y = pos.y + u * 0.05; }, () => { this.scene.remove(sp); t.dispose(); sp.material.dispose(); });
  }

  // ---------- 맥주 끼얹기 ----------
  // target: 자리 번호, -1 은 딜러. 던지는 사람이 잔을 들어 상대 쪽으로 뿌리면(0.47) 맥주 줄기가 날아가 얼굴에 맞고 튐 → 맞은 사람 움찔·얼굴 훔치기
  beerTarget(target) {
    if (target === -1) { const D = this.dealer; if (!D) return null; D.root.updateMatrixWorld(true); return D.root.localToWorld(D.headPoint(v3(0, -0.03, 0.11))); }
    const tv = this.viewOf(target); if (!tv) return null;
    const ch = tv.char;
    if (!ch) return tv.group.localToWorld(v3(0, 1.12, 0.12));
    ch.root.updateMatrixWorld(true);
    return ch.root.localToWorld(ch.headPoint(v3(0, -0.03, ch.isSelf ? 0.16 : 0.11)));
  }

  throwBeer(sv, target) {
    const ch = sv.char; if (!ch || target == null || sv === this.viewOf(target)) return;
    const tw = this.beerTarget(target); if (!tw) return;
    ch.root.updateMatrixWorld(true);
    ch.play('beer', { aim: ch.root.worldToLocal(tw.clone()) });
    if (ch.oneShot?.name !== 'beer') return;
    const os = ch.oneShot;
    later(os.dur * 0.47, () => { if (sv.char === ch && ch.oneShot === os) this.splashBeer(sv, target); });
  }

  setBeerLevel(sv, L) {
    const u = sv.mug.userData; if (!u?.beer) return;
    sv.beerLevel = L;
    u.beer.scale.y = Math.max(0.02, L); u.beer.position.y = 0.002 + 0.05 * Math.max(0.02, L);
    u.foam.position.y = 0.008 + 0.1 * L; u.foam.visible = L > 0.2;
  }

  splashBeer(sv, target) {
    const tw = this.beerTarget(target); if (!tw) return;
    sv.group.updateMatrixWorld(true);
    const from = sv.mug.localToWorld(v3(0, 0.13, 0));
    if (!this._beerGeo) {
      this._beerGeo = new THREE.SphereGeometry(1, 7, 5);
      this._beerMat = new THREE.MeshStandardMaterial({ color: '#e7a128', roughness: 0.12, metalness: 0, transparent: true, opacity: 0.68, depthWrite: false, emissive: '#3a2200', emissiveIntensity: 0.6 });
      this._foamMat = new THREE.MeshStandardMaterial({ color: '#fff3d6', roughness: 0.9, transparent: true, opacity: 0.95 });
    }
    // 잔이 비었다가 4초 뒤 다시 채워짐
    anim(0.25, 0, u => this.setBeerLevel(sv, 1 - 0.85 * u));
    later(4, () => anim(1.2, 0, u => { if ((sv.beerLevel ?? 1) < 1) this.setBeerLevel(sv, Math.min(1, 0.15 + 0.85 * u)); }));
    sfx.whoosh?.(0);
    const N = this.hq ? 44 : 26, dist = from.distanceTo(tw), fly = 0.3 + dist * 0.11, STREAM = 0.16;
    const mid = from.clone().lerp(tw, 0.5); mid.y += 0.08 + dist * 0.07;
    const back = from.clone().sub(tw).setY(0).normalize();
    const drops = [];
    for (let i = 0; i < N; i++) {
      const foam = i % 6 === 0, k = i / N;
      const m = new THREE.Mesh(this._beerGeo, foam ? this._foamMat : this._beerMat);
      const r = foam ? 0.005 + Math.random() * 0.005 : 0.003 + Math.random() * 0.006;
      m.scale.set(r, r * (foam ? 1 : 1.35), r); m.visible = false; this.scene.add(m);
      const sp = 0.025 + 0.06 * k; // 줄기 끝으로 갈수록 퍼짐
      const off = v3((Math.random() - 0.5) * 2 * sp, (Math.random() - 0.5) * sp, (Math.random() - 0.5) * 2 * sp);
      const miss = k > 0.78; // 꼬리 쪽은 모자라서 테이블에 떨어짐
      const to = miss ? from.clone().lerp(tw, 0.55 + Math.random() * 0.35).setY(TABLE_Y + 0.004) : tw.clone().add(off.clone().multiplyScalar(0.7));
      const vel = miss ? v3(0, 0, 0) : back.clone().multiplyScalar(0.2 + Math.random() * 0.5).add(v3((Math.random() - 0.5) * 0.9, 0.3 + Math.random() * 0.6, (Math.random() - 0.5) * 0.9));
      drops.push({ m, delay: k * STREAM, mid: mid.clone().add(off), to, vel, r });
    }
    const total = fly + STREAM + 1.3;
    let hit = false;
    anim(total, 0, u => {
      const T = u * total;
      if (!hit && T >= fly) { hit = true; this.beerHit(target, from); }
      for (const d of drops) {
        const tt = T - d.delay;
        if (tt < 0) continue;
        d.m.visible = true;
        if (tt < fly) {
          const x = tt / fly, a = from.clone().lerp(d.mid, x), b = d.mid.clone().lerp(d.to, x);
          d.m.position.copy(a.lerp(b, x));
        } else {
          const s = tt - fly;
          d.m.position.copy(d.to).addScaledVector(d.vel, s); d.m.position.y -= 4.9 * s * s;
          if (d.m.position.y < TABLE_Y + 0.003) { d.m.position.y = TABLE_Y + 0.003; d.m.scale.set(d.r * 1.8, d.r * 0.25, d.r * 1.8); } // 테이블에 떨어지면 납작하게 번짐
          if (s > 0.9) d.m.scale.multiplyScalar(0.9);
        }
      }
    }, () => drops.forEach(d => this.scene.remove(d.m)));
  }

  beerHit(target, from) {
    sfx.splash?.(0);
    if (target === -1) {
      const D = this.dealer; if (!D) return;
      D.flinch = { t: 0, side: -(Math.sign(D.root.worldToLocal(from.clone()).x) || 1) };
      this.beerDrips(this.beerTarget(-1));
      return;
    }
    const tv = this.viewOf(target), ch = tv?.char;
    if (target === this.mySeat) { this.onBeerHit?.(); return; } // 내 얼굴: 화면에 맥주 방울 (1인칭이라 내 머리를 움직이면 화면이 크게 흔들림)
    if (!ch) return;
    ch.flinch = { t: 0, side: -(Math.sign(ch.root.worldToLocal(from.clone()).x) || 1) };
    this.beerDrips(this.beerTarget(target));
    later(0.6, () => { if (tv.char === ch && !ch.oneShot) ch.play('wipe'); });
  }

  // 얼굴에서 흘러내리는 방울
  beerDrips(at) {
    if (!at) return;
    const list = [];
    for (let i = 0; i < 7; i++) {
      const m = new THREE.Mesh(this._beerGeo, this._beerMat), r = 0.003 + Math.random() * 0.004;
      m.scale.set(r, r * 1.6, r); m.position.copy(at).add(v3((Math.random() - 0.5) * 0.09, (Math.random() - 0.5) * 0.05, (Math.random() - 0.5) * 0.04)); this.scene.add(m);
      list.push({ m, y0: m.position.y, d: Math.random() * 0.5, v: 0.05 + Math.random() * 0.08 });
    }
    anim(1.8, 0, u => { const T = u * 1.8; for (const p of list) { const s = Math.max(0, T - p.d); p.m.position.y = p.y0 - p.v * s - 0.3 * s * s * s; } }, () => list.forEach(p => this.scene.remove(p.m)));
  }

  // 딜러에게 구긴 종이 던지기: 손을 놓는 순간 손끝에서 날아가 딜러 얼굴 근처에 맞고 튕겨 테이블에 떨어짐 → 딜러 움찔
  throwTrash(sv) {
    const D = this.dealer; if (!D) return;
    if (!this._trashGeo) {
      const g = new THREE.IcosahedronGeometry(0.024, 1), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const k = 0.75 + Math.random() * 0.45; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); } // 구겨진 모양
      g.computeVertexNormals(); this._trashGeo = g;
      this._trashMat = new THREE.MeshStandardMaterial({ color: '#e9e4d8', roughness: 0.95, flatShading: true });
    }
    const ball = new THREE.Mesh(this._trashGeo, this._trashMat); ball.castShadow = true; ball.visible = false; this.scene.add(ball);
    const rel = 1.5 * 0.45, fly = 0.42;
    let from, to, mid, side = 1;
    anim(rel, 0, u => { if (u > 0.08) { ball.visible = true; ball.position.copy(sv.tipWorld('r')).add(v3(0, -0.015, 0)); } }); // 던지기 전엔 손에 쥐고 있음
    later(rel, () => {
      from = sv.tipWorld('r'); ball.position.copy(from); ball.visible = true;
      D.root.updateMatrixWorld(true);
      to = D.root.localToWorld(D.headPoint(v3((Math.random() - 0.5) * 0.06, -0.02, 0.1)));
      mid = from.clone().lerp(to, 0.5); mid.y += 0.25 + from.distanceTo(to) * 0.12;
      side = Math.sign(D.root.worldToLocal(from.clone()).x) || 1; // 날아온 반대쪽으로 고개를 돌림
      sfx.whoosh?.(0);
    });
    anim(fly, rel, u => {
      if (!from) return;
      const a = from.clone().lerp(mid, u), b = mid.clone().lerp(to, u); ball.position.copy(a.lerp(b, u));
      ball.rotation.x += 0.35; ball.rotation.y += 0.22;
    }, () => {
      D.flinch = { t: 0, side: -side }; sfx.thud?.(0);
      // 맞고 튕겨 딜러 앞 테이블로 떨어짐
      const land = v3(to.x * 0.7 + (Math.random() - 0.5) * 0.2, TABLE_Y + 0.017, to.z * 0.55 + 0.25), top = to.clone().lerp(land, 0.3); top.y += 0.1;
      anim(0.5, 0, u => { const a = to.clone().lerp(top, u), b = top.clone().lerp(land, u); ball.position.copy(a.lerp(b, u)); ball.rotation.z += 0.2; }, () => {
        later(2.5, () => anim(0.4, 0, u => ball.scale.setScalar(1 - u), () => { this.scene.remove(ball); }));
      });
    });
  }

  ceremony(seat, type) {
    const jit01 = (a, b) => a + Math.random() * (b - a);
    const ch = this.viewOf(seat).char;
    if (!ch) return;
    ch.play(type);
    // 소리는 동작에서 손이 닿는 순간에 맞춤 (character.js: 탕은 1.2초 동작의 0.4 지점, 박수는 2초 동작에서 손 사이가 sin(7πu)=0 이 되는 u=k/7)
    if (type === 'slap') sfx.slam(0.48);
    if (type === 'clap') for (let k = 2; k <= 6; k++) sfx.clap(k / 7 * 2.0, k === 6 ? 0.55 : jit01(0.85, 1));
    if (type === 'rake') sfx.chips(6, 0.8);
  }

  // 다른 사람의 시선: 0.1초마다 오는 값을 바로 넣으면 고개가 계단식으로 끊김 → 조금 늦게 재생하며 사이를 이어 줌 (character.update)
  setLook(seat, yaw, pitch, eyeYaw = 0, eyePitch = 0) {
    const sv = this.viewOf(seat);
    if (!sv.char) return;
    (sv.char.lookIn ||= new LookInterp()).push({ yaw, pitch, eyeYaw, eyePitch }, this.time); // 화면 시간 기준 (검수 때 프레임을 직접 진행해도 맞게)
  }

  // 다른 사람의 표정 (웹캠 표정을 켠 사람만, 초당 약 15번). f: 7개 정수 배열 또는 null(표정 끔 → 평소 얼굴로 천천히 돌아감)
  setFace(seat, f) {
    const sv = this.viewOf(seat), ch = sv.char;
    if (!ch) return;
    const v = f ? unpackFace(f) : null;
    if (!v) { ch.faceIn = null; ch.faceSeen = 0; return; }
    // 시선보다 짧게 늦춰 재생 (입 움직임이 말소리보다 너무 늦지 않게). 깜빡임처럼 빠른 변화는 보간이 조금 무디게 함
    (ch.faceIn ||= new LookInterp(0.1, 1 / 15)).push(v, this.time);
    ch.faceSeen = this.time;
  }

  // 시선(화면 좌표 ndc)이 닿은 칩 더미의 금액
  gazeAt(ndc) {
    if (this.orbit || !this.state) return null;
    this.raycaster.setFromCamera(ndc, this.camera);
    const objs = this.seats.filter(sv => this.mySeat < 0 || sv !== this.viewOf(this.mySeat)).flatMap(sv => [sv.stackHit, sv.betHit]).filter(o => o.userData.active); // 상대 칩만 (팟·내 칩은 HUD)
    const hit = this.raycaster.intersectObjects(objs, false)[0];
    if (!hit) return null;
    const u = hit.object.userData;
    const mine = u.sv && this.mySeat >= 0 && u.sv === this.viewOf(this.mySeat);
    const amt = (u.amount || 0).toLocaleString();
    const text = u.kind === 'pot' ? `팟 ${amt}` : u.kind === 'bet' ? `${mine ? '내' : u.name} 베팅 ${amt}` : `${mine ? '내 칩' : u.name} ${amt}`;
    const w = hit.object.getWorldPosition(v3(0, 0, 0)).add(v3(0, 0.12, 0)).project(this.camera);
    return { text, x: (w.x + 1) / 2, y: (1 - w.y) / 2 };
  }

  // 테스트용: 정해진 시간만큼 진행하며 렌더
  step(sec, n = 1) { for (let i = 0; i < n; i++) { this._forceDt = sec / n; this.render(); } this._forceDt = null; }

  render() {
    const now = performance.now();
    const dt = this._forceDt != null ? this._forceDt : this.frozen ? 0 : Math.min(this.maxDt || 0.25, (now - this.lastT) / 1000); // 테스트용: maxDt를 키우면 실제 시간대로, frozen이면 정지
    this.lastT = now;
    this.time += dt;
    const t = this.time;
    this.lastDt = dt;
    updateAnims(dt);
    this.dealer.update(dt, t);
    this.dealerOld?.update(dt, t); // 교대: 걸어 나가는 앞 딜러
    { // 딜러 의자: 교대 중 의자를 잡은 딜러가 돌림 (들어오는 딜러가 먼저), 놓으면 그 방향에 머묾
      const cy = this.dealer?.chairYaw ?? this.dealerOld?.chairYaw;
      if (cy != null) this.dealerChairYaw = cy;
      else if (!this.dealer?.walk && !this.dealerOld) this.dealerChairYaw = 0; // 교대가 끝났거나 걷지 않고 바뀐 딜러는 테이블 쪽
      if (this.dealerChair) this.dealerChair.userData.top.rotation.y = this.dealerChairYaw;
    }
    for (const d of [this.dealer, this.dealerOld]) { // 자리에 있을 때(앉기·일어서기 포함, 걸을 때만 끔): 치마 앞자락이 테이블 위로 솟지 않게 (dealers.js clipUnderTable)
      const c = d?.body?.skirtClip; if (!c) continue;
      c.value.set(0, NOTCH_R0 - 0.01, -NOTCH_CY, d.walk ? 99 : TABLE_Y - 0.03);
    }
    this.placeDeck();
    const prog = this.turnEnd ? Math.max(0, (this.turnEnd - Date.now()) / TURN_MS) : null;
    let turnSeat = -1;
    for (const sv of this.seats) {
      if (sv.glowFrom && !sv.glow.visible && Date.now() >= sv.glowFrom) sv.glow.visible = true;
      sv.update(dt, t);
      if (sv.glow.visible && sv.labelPlayer) sv.updateLabel(sv.labelPlayer, true, Math.min(1, prog ?? 1));
      if (sv.glow.visible && this.state && this.viewOf(this.state.toAct) === sv) turnSeat = this.state.toAct;
    }
    if (turnSeat !== this.turnSeat) { this.turnSeat = turnSeat; this.onTurnSeat(turnSeat); }
    this.updateTurnLight(dt, t);
    if (this.post) this.post = this.post.filter(f => f() !== false); // 캐릭터 자세가 정해진 뒤 따라가야 하는 것 (손에 든 무기 등)
    this.dust.rotation.y += dt * 0.02;
    if (this.cine && this.updateCine(dt)) {
      // 연출 카메라 사용 중
    } else if (this.orbit) {
      const a = t * 0.08;
      if (this.hq) { this.camera.position.set(Math.sin(a) * 3.3, 1.95 + Math.sin(t * 0.11) * 0.2, Math.cos(a) * 2.7); this.camera.lookAt(0, 0.86, 0); }
      else { this.camera.position.set(Math.sin(a) * 3.6, 2.3, Math.cos(a) * 3.0); this.camera.lookAt(0, 0.8, 0); }
    } else {
      // 카드 볼 때 시야를 살짝 좁혀서 집중
      const ch = this.selfChar();
      // 세로 화면 끝자리(1·4·6·9번)는 보드가 오른쪽·왼쪽 끝(동작 버튼 줄 밑)에 걸림 → 고개를 보드 쪽으로 조금 돌린 채 앉음 (화면이 좁은 세로에서만)
      if (ch) ch.baseYaw = this.camera.aspect < 1 ? this.boardYaw(this.mySeat) * (this.baseYawK ?? 0.8) : 0;
      const peek = ch?.held.peek;
      const board = ch?.held.board && !peek;
      // 보드 보기: 보드 바로 위에서 내려다보는 항공샷 — 5칸(빈칸 포함)이 화면 너비에 꼭 맞게
      // 보드 보기: 내 자리에서 몸을 일으켜 위쪽에서 비스듬히 보드를 내려다봄 — 5칸이 화면 너비에 들어오게 확대
      const span = 4 * 0.118 * BOARD_S + CW * BOARD_S;
      let boardFov = this.baseFov, bEye = null, bAt = null;
      if (ch && ch.eye && !this.spec) {
        ch.eye.updateWorldMatrix(true, false);
        const e0 = ch.eye.localToWorld(CAM_OFF.clone());
        bAt = this.boardSlot(2); bAt.y = TABLE_Y;
        const fl = bAt.clone().sub(e0).setY(0), dist = fl.length(); fl.normalize();
        bEye = e0.clone().addScaledVector(fl, Math.min(0.25, dist * 0.18)).add(v3(0, this.boardUp ?? 0.35, 0)); // 위로 35cm, 보드 쪽으로 조금
        // 어느 자리에서든 5칸 모서리가 모두 화면 안에 들어오는 화각을 직접 계산 (끝자리에선 보드가 비스듬해서 폭 공식만으론 잘림)
        const M = new THREE.Matrix4().lookAt(bEye, bAt, v3(0, 1, 0)).setPosition(bEye), Mi = M.clone().invert();
        let tx = 0, ty = 0;
        for (const i of [0, 4]) for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
          const q = this.boardSlot(i).add(v3(dx * CW * BOARD_S * 0.6, 0, dz * CL * BOARD_S * 0.6)).applyMatrix4(Mi);
          if (q.z < -0.01) { tx = Math.max(tx, Math.abs(q.x) / -q.z); ty = Math.max(ty, Math.abs(q.y) / -q.z); }
        }
        boardFov = Math.max(20, Math.min(100, 2 * Math.atan(Math.max(ty, tx / this.camera.aspect) * 1.08) * 180 / Math.PI));
      }
      const target = this.spec ? this.specFov : peek ? this.baseFov * (this.camera.aspect < 1 ? (this.peekFovP ?? 0.9) : (this.peekFovL ?? 0.85)) : /* 세로 화면: 양손이 다 보이게 덜 확대 */ board ? boardFov : this.baseFov;
      // 카드 볼 때: 들린 카드 쪽으로 시선을 정확히 맞춤
      if (ch && !this.spec) {
        const k = ch.cur.cardLift, cam = this.camera;
        cam.position.copy(CAM_OFF).multiplyScalar(1 - k * (this.peekIn ?? 0.45)); // 카드 볼 때는 눈 쪽으로 조금 다가감 (너무 다가가면 팔꿈치의 잘린 소매가 화면에 들어옴)
        cam.quaternion.identity();
        // 칩 밀기 등으로 몸을 크게 숙일 때 1인칭 화면이 쏠리지 않게: 기본보다 더 숙인 만큼의 70%를 카메라에서 되돌림 (몸은 그대로 숙임)
        // 기본보다 덜 숙일 때(몸을 젖힐 때)도 똑같이 되돌림 — 레이즈 뒤 몸이 돌아오며 기본 자세를 지나쳐 화면이 위로 튀던 것 완화
        // (예전엔 0.005보다 작으면 건너뛰고 경계에서 되돌리는 비율이 0↔70%로 꺾여서, 몸을 펼 때 화면이 한 번 툭 움직였음 → 부드러운 무릎 곡선)
        const ln = ch.cur.lean || 0, ex = ln > 0.16 ? softKnee(ln - 0.16) : ln < 0.08 ? Math.max(-0.12, -softKnee(0.08 - ln)) : 0; // 평소 자세(0.08~0.16)는 그대로
        if (ex !== 0 && k <= 0.01 && !board && !ch.oneShot?.name?.startsWith('drink')) {
          const sp = ch.spine; sp.updateWorldMatrix(true, false);
          const piv = sp.getWorldPosition(v3()), ax = v3(1, 0, 0).transformDirection(sp.parent.matrixWorld);
          const rq = new THREE.Quaternion().setFromAxisAngle(ax, -0.7 * ex);
          const eye = cam.parent; eye.updateWorldMatrix(true, false);
          const wp = eye.localToWorld(cam.position.clone()).sub(piv).applyQuaternion(rq).add(piv);
          const eq = eye.getWorldQuaternion(new THREE.Quaternion());
          cam.position.copy(eye.worldToLocal(wp));
          cam.quaternion.copy(eq.clone().invert().multiply(rq).multiply(eq));
        }
        this._bk = (this._bk || 0) + ((board ? 1 : 0) - (this._bk || 0)) * (1 - Math.exp(-dt * 5)); // 프레임이 끊겨도 부드럽게 (지수 보간)
        if (this._bk > 0.01 && k <= 0.01 && bEye) {
          cam.parent.updateWorldMatrix(true, false);
          const pw = cam.parent.matrixWorld, b = this._bk, w = b * b * (3 - 2 * b);
          const eye = cam.parent.worldToLocal(bEye.clone());
          _qa.setFromRotationMatrix(new THREE.Matrix4().lookAt(bEye, bAt, v3(0, 1, 0)));
          const pq = new THREE.Quaternion(); pw.decompose(v3(), pq, v3());
          _qa.premultiply(pq.invert());
          cam.position.lerp(eye, w); cam.quaternion.slerp(_qa, w);
        }
        if (k > 0.01) {
          // 카드 볼 때: 내 카드(들춘 가까운 쪽)를 화면 가운데 조금 아래에 둠 — 아래쪽 버튼 줄(카드 보기·베팅 버튼)에 가리지 않고, 그 위로 보드가 보이게.
          // (예전엔 카드 쪽을 바라본 뒤 카메라를 위로 평행이동해서 카드가 화면 맨 아래로 밀림 → 폰에서는 버튼에 가려 카드가 아예 안 보였음)
          cam.parent.updateWorldMatrix(true, false);
          const sv = this.viewOf(this.mySeat);
          const tgt = sv.local(SEAT.cards.clone().add(v3(0, 0.03, -0.03)));
          cam.lookAt(tgt);
          const portrait = this.camera.aspect < 1, ty = portrait ? (this.peekNdcP ?? -0.18) : (this.peekNdcL ?? -0.2);
          cam.rotateX(Math.atan(-ty * Math.tan(target * Math.PI / 360)));
          _qa.copy(cam.quaternion); cam.quaternion.identity().slerp(_qa, Math.min(1, k));
        }
        // 응징(1인칭): 몸을 깊이 숙이면 눈이 펠트에 닿아 화면이 카드·손으로 꽉 차고, 팔만 그려진 1인칭이라 잘린 소매 단면이 보임
        // → 그동안만 내 몸 전체를 보여 주고 어깨 너머 뒤에서 찍는 장면으로 바로 전환 (끝나면 다시 1인칭)
        const pu = ch.punish, tp = !!(pu && pu.st > 0.08 && (ch.body ? ch.body.B?.Head : ch.head));
        if (ch.body) ch.body.showWholeBody?.(tp); else ch.showWholeBody(tp); // 화질 낮음(도형 몸)도 같은 장면으로 (팔만 떠 있는 막대처럼 보이지 않게)
        if (!tp) ch._puSide = 0;
        if (tp) {
          const sv = this.viewOf(this.mySeat);
          ch.root.updateWorldMatrix(true, false); sv.group.updateWorldMatrix(true, false);
          const Sw = ch.root.localToWorld(pu.Sr.clone()), seatW = sv.group.getWorldPosition(v3());
          const B = ch.body?.B, back = seatW.clone().sub(Sw).setY(0).normalize();
          // 잡는 왼팔 쪽 어깨 너머에서 (치켜든 오른팔이 화면을 가리지 않고, 찍는 자리가 몸 옆으로 보이게). 도형 몸은 오른쪽이 -x
          const side = (B ? B.R_UpperArm.getWorldPosition(v3()).sub(B.L_UpperArm.getWorldPosition(v3())) : v3(-1, 0, 0).transformDirection(ch.root.matrixWorld)).setY(0).normalize();
          const hd = B ? B.Head.getWorldPosition(v3()) : ch.head.localToWorld(v3(0, 0.12, 0));
          // 찍는 자리가 몸 옆쪽에 있으면 그쪽에서 찍음 (반대쪽에서 보면 몸에 가림). 장면 도중엔 바꾸지 않음
          if (!ch._puSide) { const lat = Sw.clone().sub(hd).dot(side); ch._puSide = lat > 0.12 ? 1 : -1; }
          const P = hd.clone().addScaledVector(back, 0.55).addScaledVector(side, (B ? 0.75 : 0.95) * ch._puSide); P.y = Math.max(hd.y, TABLE_Y + 0.6) + (B ? 0.62 : 0.7); // 도형 머리는 커서 조금 더 옆·위에서
          const at = hd.clone().lerp(Sw, 0.75); at.y = Math.min(at.y, TABLE_Y + 0.2);
          _qa.setFromRotationMatrix(new THREE.Matrix4().lookAt(P, at, v3(0, 1, 0)));
          cam.parent.updateWorldMatrix(true, false);
          const pq = new THREE.Quaternion(); cam.parent.matrixWorld.decompose(v3(), pq, v3());
          _qa.premultiply(pq.invert());
          cam.position.copy(cam.parent.worldToLocal(P)); cam.quaternion.copy(_qa);
        } else if (pu && pu.st > 0.01) {
          // 실사 아바타가 없을 때(저사양): 눈높이가 펠트까지 내려가지 않게만 잡고 찍는 자리를 봄
          const w = pu.st * pu.st * (3 - 2 * pu.st);
          cam.parent.updateWorldMatrix(true, false); ch.root.updateWorldMatrix(true, false);
          const Sw = ch.root.localToWorld(pu.Sr.clone()), P = cam.parent.localToWorld(cam.position.clone());
          P.addScaledVector(P.clone().sub(Sw).setY(0).normalize(), 0.22); P.y = Math.max(P.y, TABLE_Y + 0.62); // 조금 뒤·위에서 (치켜든 팔이 화면을 덮지 않게)
          _qa.setFromRotationMatrix(new THREE.Matrix4().lookAt(P, Sw, v3(0, 1, 0)));
          const pq = new THREE.Quaternion(); cam.parent.matrixWorld.decompose(v3(), pq, v3());
          _qa.premultiply(pq.invert());
          cam.position.lerp(cam.parent.worldToLocal(P), w); cam.quaternion.slerp(_qa, w);
        }
        // 화질 높음: 숨 쉬듯 아주 살짝 흔들리는 시점 (0.1도 안팎). 카드 볼 때와 보드 볼 때는 줄임
        if (this.hq && !tp && this.sway !== false) {
          const sk = (1 - 0.7 * Math.min(1, k)) * (1 - 0.7 * (this._bk || 0));
          cam.rotateX((Math.sin(t * 1.21) * 0.0013 + Math.sin(t * 0.43 + 2) * 0.0011) * sk);
          cam.rotateY((Math.sin(t * 0.83 + 1) * 0.0012 + Math.sin(t * 0.31) * 0.0009) * sk);
          cam.position.y += Math.sin(t * 1.21 + 0.6) * 0.0012 * sk;
        }
      }
      if (Math.abs(this.camera.fov - target) > 0.05) { this.camera.fov += (target - this.camera.fov) * (1 - Math.exp(-dt * 5)); this.camera.updateProjectionMatrix(); }
    }
    if (this._dbg && !this.debugCam) { this._dbg = false; this.camera.fov = this.baseFov; this.camera.updateProjectionMatrix(); this.attachCamera(); }
    if (this.debugCam) { this._dbg = true; const [p, l] = this.debugCam; if (this.camera.parent !== this.scene) this.scene.attach(this.camera); this.camera.position.set(...p); this.camera.lookAt(...l); this.camera.fov = 40; this.camera.updateProjectionMatrix(); }
    if (this.fx) {
      // 초점: 1인칭은 테이블과 사람까지 또렷하게(그 뒤 벽·선반만 흐림), 카드 볼 때는 카드에, 그 밖엔 테이블 가운데에
      const ch = this.selfChar(), H = this.renderer.getDrawingBufferSize(_v2).y;
      const peekK = !this.orbit && !this.spec && !this.debugCam && ch ? ch.cur.cardLift : 0;
      const far = this.debugCam ? this._dbgFocus ?? 2.0 : this.orbit ? 4.6 : this.spec || this.cine ? 4.2 : 2.7 - 1.6 * peekK;
      this.fx.setFocus(far);
      this.fx.mat.uniforms.maxBlur.value = (this.orbit ? 5 : 6) * H / 1080;
      this.fx.mat.uniforms.focusRange.value = this.orbit ? 4 : 2.8;
      this.autoFx.tick(dt, !this._forceDt && !this.frozen && !this.manual && !document.hidden && this.fx.tier !== 'plain');
      this.fx.render(dt);
    } else this.renderer.render(this.scene, this.camera);
  }
}
const _v2 = new THREE.Vector2();
