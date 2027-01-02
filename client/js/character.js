import * as THREE from 'three';
import { FACE_KEYS } from './face-core.js';
import { dealerWalk, playerWalk, gaitPose } from './gait.js';

const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const TABLE_Y = 0.78;

// 좌석 로컬 좌표 (캐릭터가 +z 방향으로 테이블을 바라봄, 오른손 = -x)
// 테이블 층 높이: 원목 레일(가장 높음) > 펠트 > 음료 칸(한 단 내려감)
export const RAIL_Y = TABLE_Y + 0.05, LEDGE_Y = TABLE_Y - 0.012;
// 좌석 로컬 좌표: 레일 0.22~0.34 / 음료 칸 0.34~0.48 / 플레이어 칸(펠트) 0.48~0.75 / 베팅 라인 0.75
export const SEAT = {
  cards: v3(0.02, TABLE_Y, 0.57),
  cardYaw: 0.04, // 거의 세로로 놓음 (사진 참고)
  stack: v3(0.24, TABLE_Y, 0.555),   // 칩은 왼쪽 (손이 닿는 거리)
  shuffle: v3(-0.17, TABLE_Y, 0.59), // 칩 셔플은 오른쪽 (세로 화면에서도 보이게 안쪽으로)
  bet: v3(-0.04, TABLE_Y, 0.85), // 베팅 라인 너머 (손으로 밀다가 놓으면 칩이 미끄러져 이 자리에 멈춤)
  reach: v3(-0.04, TABLE_Y, 0.8), // 손이 실제로 닿는 베팅 지점
  mug: v3(0.4, LEDGE_Y + 0.003, 0.41), // 칩 집으러 가는 왼손 경로에서 떨어지게 바깥쪽
  // 딜러 버튼: 내 카드 오른쪽 앞, 베팅 줄 안쪽 (예전 (0.24, 0.88)은 베팅 줄 너머 왼쪽이라 좌석이 가운데로 모이는 깊이에서 옆사람 앞처럼 보였음)
  // 칩 미는 길(왼쪽 스택 → 베팅)·폴드 때 카드 미는 길·체크 톡톡·칩 만지작 자리와 겹치지 않는 곳
  button: v3(-0.14, TABLE_Y, 0.68),
  restR: v3(-0.18, RAIL_Y + 0.045, 0.36), // 손가락이 레일 안쪽 모서리 너머로 걸침 (레일을 뚫지 않게)
  restL: v3(0.18, RAIL_Y + 0.045, 0.36),
};

const UA = 0.34, FA = 0.33; // 위팔/아래팔 길이
const SKINS = ['#f1c7a3', '#e0ac7e', '#c68857', '#8d5a3b', '#f5d6bd', '#b97a51'];

function mat(color, rough = 0.8) { return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 }); }
function shade(hex, f) { const c = new THREE.Color(hex); c.multiplyScalar(f); return c; }
function setShadow(o) { o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); }

const easeIO = u => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
const seg = (u, a, b) => Math.min(1, Math.max(0, (u - a) / (b - a)));
const lerpV = (a, b, t) => a.clone().lerp(b, t);
const easeS = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); }, ease5 = x => { x = Math.min(1, Math.max(0, x)); return x * x * x * (x * (6 * x - 15) + 10); };
// 카드 보는 손: h = [손 자리 x, y, z, 손목 굽힘, 돌림, 앞으로], x = 엄지가 닿는 모서리, pose = 손가락 (카드·테이블 모양에 맞춰 계산한 값)
const PEEK = {
  r: { x: -0.026, h: [-0.103, 0.852, 0.53, 0.238, 0.191, -0.015], pose: 'peekR' },
  l: { x: 0.066, h: [0.122, 0.877, 0.549, 0.491, 0.012, -0.007], pose: 'peekL' },
};
const PEEK_SELF = { // 내 시점: 두 손을 카드 바깥 가장자리에 대고 들춰 숫자·무늬를 가리지 않음
  r: { x: -0.062, h: [-0.111, 0.865, 0.549, 0.18, -0.276, 0.481], pose: 'peekRs' },
  l: { x: 0.087, h: [0.15, 0.854, 0.546, 0.096, 0.554, 0.648], pose: 'peekLs' },
};
// 손끝으로 만지는 동작: 손끝 자리 → 손 자리(오른손 기준, 왼손은 좌우 반대), 손목 [굽힘, 돌림, 앞으로], 어느 손가락 끝인지
// 실사 딜러 손이 쉬는 자리: 오른손은 트레이 옆 펠트, 왼손은 덱을 쥔 자리(l0: 덱이 없을 때)
const DEAL_REST = { r: v3(-0.27, 0.835, 0.40), l: v3(0.176, 0.85, 0.329), l0: v3(0.2, 0.835, 0.40) };
const TOUCH = {
  press: { o: [-0.019, 0.080, -0.049], w: [0.137, 0.061, 0.517], f: 'im' },
  pinch: { o: [-0.0365, 0.004, -0.019], w: [0.288, -0.122, 0.475], f: 'ti' },
  push: { o: [-0.004, 0.077, -0.036], w: [0.187, -0.118, 1], f: 'imr' },
  drum: { o: [-0.026, 0.0775, -0.0555], w: [0.156, -0.123, 0.561], f: 'im' },
  over: { o: [-0.039, 0.0265, -0.007], w: [0.400, -0.403, 0.855], f: 'tm' },
  flat: { o: [-0.027, 0.0145, -0.116], w: [-0.189, -0.110, 0.993], f: 'im' },
  cup: { o: [-0.049, 0.028, -0.079], w: [-0.1, -0.7, 0], f: 'mr' },
};
// 도형 손(화질 낮음)의 손끝 자리: 손 자리에서 손끝까지
export const tipOff = (k, f) => { const T = Object.values(TOUCH).find(q => q.f === f) || TOUCH.press, m = k === 'r' ? 1 : -1; return v3(-T.o[0] * m, -T.o[1], -T.o[2]); };
// 칩 리플 손 자리 [x, y, z, pitch, roll, fwd] (SEAT.shuffle 의 칩에 맞춰 잰 값)
const RIFFLE = { wide: [-0.173, 0.872, 0.559, 0.125, 0.135, 0.953], tight: [-0.179, 0.870, 0.539, -0.093, -0.153, 1.578] };
// 칩을 미는 때(초): 손끝이 닿음 → 밀기 시작 → 놓음. 칩 더미는 닿은 뒤부터 손끝에 붙어 움직임 (world.js)
export const BET = { call: [0.44, 0.52, 0.94], raise: [0.50, 0.60, 1.06], allin: [0.60, 0.74, 1.36], pushin: [0.44, 0.50, 0.84], rake: [0.52, 0.64, 1.22] };
const pushK = x => { x = Math.min(1, Math.max(0, x)); return 1.5 * x * x - 0.5 * x * x * x; }; // 천천히 밀기 시작해 밀던 빠르기 그대로 놓음
const TIP_Y = TABLE_Y + 0.0115;
// 카드 폴드·공개 때 손끝이 지나가는 길 (자리 기준). 카드도 이 손끝을 따라감 (world.js)
export const FOLD = { grab: 0.46, push: 0.54, let: 0.80 }, SHOW = { grab: 0.42, lift: 0.52, let: 1.0 };
export function foldTip(t) {
  const z0 = 0.575, u = Math.min(1, Math.max(0, (t - FOLD.push) / (FOLD.let - FOLD.push))), o = Math.max(0, t - FOLD.let);
  return v3(0.0, TABLE_Y + 0.0100 + 0.06 * easeS(o / 0.22), z0 + 0.185 * u * u + 0.045 * (1 - Math.exp(-o / 0.035)));
}
export function showTip(t, x1 = 0) {
  const g = easeS((t - SHOW.grab) / 0.1), u = ease5((t - SHOW.lift) / (SHOW.let - SHOW.lift)), o = easeS((t - SHOW.let) / 0.3);
  return v3(-0.058 + 0.028 * g + (x1 - 0.015) * u, TABLE_Y + 0.013 + 0.012 * g + 0.075 * Math.sin(Math.PI * u) + 0.040 * showFlip(t) + 0.04 * o, 0.568 + 0.2 * u - 0.06 * o);
}
export const showFlip = t => easeS((t - SHOW.lift - 0.04) / (SHOW.let - SHOW.lift - 0.02));
// 들춘 카드의 가까운 모서리 자리 (world.js Card3D.setBend 와 같은 식)
function peelEdge(s, tight = 1) {
  const c = SEAT.cards, hinge = -0.0217, L = 0.0937; if (s < 0.001) return v3(0, c.y + 0.004, c.z - hinge * 0 - 0.072);
  const r = 0.11 / (s * tight), th = L / r; return v3(0, c.y + 0.004 + r * (1 - Math.cos(th)), c.z - (hinge + r * Math.sin(th)));
}
const TAIL_SKIP = new Set(['cardHide', 'cardPush', 'cardLift', 'peekV']); // 카드 숨김·밀기 상태는 즉시 바뀌어야 함
// 자세 목표 중 숫자 값만 (손 위치는 따로 이어 붙이는 장치가 있음)
const poseSnap = P => { const o = {}; for (const k in P) if (typeof P[k] === 'number' && !TAIL_SKIP.has(k)) o[k] = P[k]; return o; };

const HAND_USE = { show: 'r', check: 'r', call: 'l', raise: 'l', allin: 'rl', fold: 'r', win: 'rl', fist: 'r', clap: 'rl', slap: 'r', rake: 'rl', throw: 'r', punish: 'rl', think: 'r', beer: 'l', wipe: 'r', drink: 'l' };
const TOUCHING = new Set(['win', 'fist', 'punish', 'check', 'slap', 'think', 'throw', 'clap', 'drink', 'beer', 'wipe', 'call', 'raise', 'allin', 'pushin', 'fold', 'show', 'rake']);
// 손 방향: z 손가락이 가리키는 쪽, y 손등이 향하는 쪽 (자리 기준)
const _qm = new THREE.Matrix4(), handQ = (z, y) => { const Z = v3(...z).normalize(), Y = v3(...y); Y.addScaledVector(Z, -Y.dot(Z)).normalize(); return new THREE.Quaternion().setFromRotationMatrix(_qm.makeBasis(Y.clone().cross(Z), Y, Z)); };
const PALM = v3(0, -0.018, 0.085); // 손목에서 손바닥 가운데까지 (손 기준)
const byPalm = (c, q) => c.clone().sub(PALM.clone().applyQuaternion(q)); // 손바닥 가운데를 c 에 두는 손목 자리
// 잔을 쥔 왼손과 잔의 관계 (HAND_POSES.mug 를 맞출 때 잰 값): 손 기준 잔 바닥 자리·방향
export const MUG_IN = { p: v3(0.06523, -0.0448, 0.07229), q: new THREE.Quaternion(-0.11078, 0.07776, 0.81599, 0.562).normalize() };
const MUG_INV = MUG_IN.q.clone().invert();
const mugHand = (p, q) => { const h = q.clone().multiply(MUG_INV); return { p: p.clone().sub(MUG_IN.p.clone().applyQuaternion(h)), q: h }; };
// 시간표 [[t, 값(v3)], …] 를 지점마다 멈추지 않고 부드럽게 지나감 (처음·끝은 멈춤, 이웃 지점으로 정한 속도)
const kfP = (T, K) => {
  let i = 0; while (i < K.length - 2 && T > K[i + 1][0]) i++;
  const [t0, a] = K[i], [t1, b] = K[i + 1], D = t1 - t0, x = Math.min(1, Math.max(0, (T - t0) / D)), x2 = x * x, x3 = x2 * x, V = j => (j <= 0 || j >= K.length - 1 || K[j][2] === 0 ? v3(0, 0, 0) : K[j + 1][1].clone().sub(K[j - 1][1]).divideScalar(K[j + 1][0] - K[j - 1][0]));
  return a.clone().multiplyScalar(2 * x3 - 3 * x2 + 1).addScaledVector(V(i), (x3 - 2 * x2 + x) * D).addScaledVector(b, -2 * x3 + 3 * x2).addScaledVector(V(i + 1), (x3 - x2) * D);
};
const kfQ = (T, K) => { let i = 0; while (i < K.length - 2 && T > K[i + 1][0]) i++; return K[i][1].clone().slerp(K[i + 1][1], easeS((T - K[i][0]) / (K[i + 1][0] - K[i][0]))); };
// 몸짓에 맞는 표정 (웹캠 표정을 안 켠 사람): [표정 값, 시작 초, 끝 초]
const EMOTE = {
  win: [{ smile: 1, jaw: 0.55, brow: 0.6 }, 0.1, 1.9], fist: [{ smile: 0.55, jaw: 0.12, brow: -0.35 }, 0.1, 1.3], clap: [{ smile: 0.8, jaw: 0.1, brow: 0.3 }, 0.1, 1.9], slap: [{ frown: 0.6, jaw: 0.3, brow: -0.9 }, 0.15, 1.0], cool: [{ smile: 0.35, brow: 0.35 }, 0.2, 1.6], rake: [{ smile: 0.7, brow: 0.25 }, 0.3, 1.7],
  think: [{ brow: -0.45, pucker: 0.25 }, 0.3, 2.9], nod: [{ smile: 0.35, brow: 0.2 }, 0.05, 0.9], shake: [{ frown: 0.45, brow: -0.3 }, 0.05, 0.95], wipe: [{ frown: 0.7, brow: -0.7, pucker: 0.2, blinkL: 1, blinkR: 1 }, 0, 1.0], throw: [{ frown: 0.35, brow: -0.6 }, 0.1, 1.0], beer: [{ frown: 0.4, brow: -0.8, jaw: 0.15 }, 0.5, 1.7], punish: [{ frown: 0.8, brow: -1, jaw: 0.25 }, 0.3, 4.0], drink: [{ pucker: 0.35, jaw: 0.12 }, 1.0, 1.9],
};
// 딜러마다 다른 쉬는 표정 (10명이 같은 미소를 지으면 인형처럼 보임). smile 웃음, frown 입꼬리를 내림(원래 얼굴이 살짝 웃고 있어서, 차분한 얼굴은 이걸로 편하게 풂), brow 눈썹, lid 윗눈꺼풀이 내려온 정도(눈동자 위쪽을 조금 덮어야 멍해 보이지 않음), lop 왼쪽 입꼬리가 더 올라간 정도, tilt 고개 기울기
export const DEALER_MOOD = [{ smile: 0.4, brow: 0.08, lid: 0.06, lop: 0.1, tilt: 0 },
  { smile: 0.3, brow: 0.05, lid: 0.09, lop: 0.2, tilt: 0.02 }, { smile: 0.75, brow: 0.25, lid: 0.03, lop: -0.12, tilt: -0.05 }, { smile: 0, frown: 0.5, brow: 0, lid: 0.13, lop: 0.3, tilt: 0.02 }, { smile: 0.12, brow: 0.14, lid: 0.12, lop: -0.2, tilt: 0.04 }, { smile: 0, frown: 0.65, brow: -0.1, lid: 0.13, lop: 0.3, tilt: -0.03 },
  { smile: 0, frown: 0.7, brow: -0.15, lid: 0.15, lop: -0.3, tilt: 0.02 }, { smile: 0.7, brow: 0.2, lid: 0.05, lop: 0.15, tilt: 0.05 }, { smile: 0, frown: 0.4, brow: 0.02, lid: 0.14, lop: -0.3, tilt: -0.03 }, { smile: 0.62, brow: 0.28, lid: 0.03, lop: 0.25, tilt: -0.045 }, { smile: 0.4, brow: 0.1, lid: 0.08, lop: -0.15, tilt: 0.03 }];
const LOOK_KEYS = ['yaw', 'pitch', 'eyeYaw', 'eyePitch'];
const SOFT_REACH = new Set(['win', 'rake', 'fist', 'clap', 'throw', 'beer']);
// 팔 길이(max)를 넘는 목표: 끝 knee 구간에서 부드럽게 멈춤 (딱 잘라 멈추면 손이 뻗다가 뚝 서고, 돌아올 때 갑자기 출발함)
export function softReach(dist, max, knee = 0.07) {
  const k0 = max - knee;
  return dist <= k0 ? dist : k0 + knee * (1 - Math.exp(-(dist - k0) / knee));
}

// 팔꿈치 방향(pole)이 어깨→손 방향과 거의 정반대가 되면(손을 턱·어깨 쪽으로 끌어올릴 때) 팔꿈치 위치가 정해지지 않아
// 한 프레임에 확 뒤집혔음. 그 근처에서만 팔꿈치를 '아래·앞'으로 내리는 보조 방향으로 부드럽게 옮김
export function elbowPole(pole, dir, alt) {
  const t = Math.min(1, Math.max(0, (-dir.dot(pole) - 0.55) / 0.4));
  const w = t * t * (3 - 2 * t);
  return w > 0 ? pole.lerp(alt, w).normalize() : pole;
}

// ---------- 관절 한계 ----------
// 손목: 아래팔 기준으로 손이 꺾이는 각도를 사람 손목이 실제로 가는 범위 안으로 (끝에서 부드럽게 멈춤)
// 예전엔 손 방향을 '아래팔 방향에서 높이를 1/4로 눌러 거의 수평'으로만 정해서, 팔을 들거나(만세·주먹·응징·턱 괴기·잔 들기)
// 아래로 뻗을 때 손목이 70~90° 꺾여 손이 따로 노는 것처럼 보였음
export const WRIST = { flex: 62 * Math.PI / 180, ext: 52 * Math.PI / 180, rad: 16 * Math.PI / 180, uln: 28 * Math.PI / 180, knee: 14 * Math.PI / 180 };
export function softLimit(a, lo, hi, knee) {
  if (a > hi - knee) return hi - knee + knee * (1 - Math.exp(-(a - (hi - knee)) / knee));
  if (a < lo + knee) return lo + knee - knee * (1 - Math.exp(-((lo + knee) - a) / knee));
  return a;
}
const _wq = new THREE.Quaternion(), _wd = new THREE.Vector3(), _wd2 = new THREE.Vector3();
// q: 손 기준 좌표계 (손가락 z, 손등 y, 엄지 쪽 = -sx·x), F: 아래팔 방향(같은 좌표계 기준의 세계/부모 공간). q를 고쳐 돌려줌
export function limitWrist(q, F, sx, L = WRIST) {
  const d = _wd.copy(F).normalize().applyQuaternion(_wq.copy(q).invert());
  const thumb = -sx;
  const flex = Math.atan2(d.y, d.z), rad = -Math.atan2(d.x * thumb, d.z);
  const f2 = softLimit(flex, -L.ext, L.flex, L.knee), r2 = softLimit(rad, -L.uln, L.rad, L.knee);
  if (Math.abs(f2 - flex) < 1e-4 && Math.abs(r2 - rad) < 1e-4) return q;
  const d2 = _wd2.set(thumb * Math.tan(-r2), Math.tan(f2), 1).normalize();
  return q.multiply(_wq.setFromUnitVectors(d2, d));
}
// 팔꿈치: 끝까지 접히지 않게 (사람 팔꿈치는 안쪽 각이 30° 아래로는 못 접힘 → 손을 어깨에 너무 가까이 당기면 그만큼만)
export const ELBOW_MIN = 30 * Math.PI / 180;
export function elbowMinDist(ua, fa, ang = ELBOW_MIN) { return Math.sqrt(ua * ua + fa * fa - 2 * ua * fa * Math.cos(ang)); }
export function softMin(dist, min, knee = 0.04) {
  const k0 = min + knee;
  return dist >= k0 ? dist : min + knee * Math.exp(-(k0 - dist) / knee);
}
// 무기를 쥔 손: 손잡이는 주먹을 엄지 쪽으로 빠져나가되 손바닥을 비스듬히 가로질러 손가락 쪽으로 GRIP_G만큼 기욺 (실제 망치 쥔 손)
// → axis(손잡이 방향)가 정해지면 손의 엄지 축 x와 손가락 축 z는 axis를 품는 평면 안에서 정해지고, 그 평면은 아래팔과 가장 가깝게 고름
// (손목이 그만큼 꺾여야 하면 limitWrist가 한계 안으로 되돌림). 엄지 방향을 axis에서 바로 얻으므로 아래팔과의 각도에 따라 손이 뒤집히지 않음
export const GRIP_G = 0.45;
// 짧은 길로 뒤집지 않는 slerp (b의 부호를 그대로 따름)
function slerpRaw(a, b, t) {
  let c = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w; c = Math.max(-1, Math.min(1, c));
  const th = Math.acos(c), sn = Math.sin(th);
  if (sn < 1e-4) return a.clone().slerp(b, t);
  const wa = Math.sin((1 - t) * th) / sn, wb = Math.sin(t * th) / sn;
  return new THREE.Quaternion(a.x * wa + b.x * wb, a.y * wa + b.y * wb, a.z * wa + b.z * wb, a.w * wa + b.w * wb).normalize();
}
export function gripQuat(axis, fdir, sx, prev) {
  const A = axis.clone().normalize();
  let u = fdir.clone().addScaledVector(A, -fdir.dot(A));
  if (u.lengthSq() < 1e-4) u = prev ? prev.clone() : v3(0, 1, 0).addScaledVector(A, -A.y);
  u.normalize();
  const c = Math.cos(GRIP_G), sn = Math.sin(GRIP_G);
  const th = A.clone().multiplyScalar(c).addScaledVector(u, -sn), z = A.clone().multiplyScalar(sn).addScaledVector(u, c);
  const x = th.clone().multiplyScalar(-sx), y = z.clone().cross(x);
  return { q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)), thumb: u };
}

export class Character {
  constructor({ color = '#3a6ea5', seed = 0, isSelf = false, dealer = false, made = null, look = null } = {}) {
    if (look?.top) color = look.top; // 사진 딜러의 도형 모습(받는 동안·실패 때): 옷 색
    this.isSelf = isSelf;
    this.dealer = dealer;
    this.rest = { r: SEAT.restR, l: SEAT.restL };
    this.root = new THREE.Group();
    this.held = { peek: false, shuffle: false, tap: false, board: false };
    this.oneShot = null;
    this.look = { yaw: 0, pitch: 0 }; // 사용자가 보는 방향 / 다른 사람을 쳐다보는 방향
    this.gaze = { yaw: 0, pitch: 0 }; // 눈동자 방향 (웹캠 시선 추적을 켠 사람만 움직임, 고개 기준)
    this.blinkT = 2 + Math.random() * 3;
    this.seed = seed;
    const skin = made?.s || SKINS[seed % SKINS.length]; // 카메라로 만든 캐릭터는 읽은 피부색
    const shirt = mat(color, 0.9);
    const skinM = mat(skin, 0.65);
    this.skinM = skinM;

    // 몸통
    this.spine = new THREE.Group();
    this.spine.position.set(0, 0.52, -0.08);
    this.root.add(this.spine);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.26, 6, 14), shirt);
    torso.position.y = 0.27; torso.scale.set(1.18, 1, 0.78);
    this.spine.add(torso);
    // 조끼/옷깃 디테일
    const vest = new THREE.Mesh(new THREE.CapsuleGeometry(0.172, 0.2, 6, 14, 1), mat(look?.accent || shade(color, 0.45), 0.9));
    vest.position.set(0, 0.25, 0.004); vest.scale.set(1.19, 1, 0.8);
    vest.geometry.clearGroups();
    this.spine.add(vest); vest.visible = dealer || seed % 3 === 0;
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 8, 18), mat('#eeeeee'));
    collar.rotation.x = Math.PI / 2; collar.position.y = 0.5;
    this.spine.add(collar);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.1, 12), skinM);
    neck.position.y = 0.52; this.spine.add(neck);
    // 허벅지/다리 (테이블 아래)
    const pants = mat(shade(color, 0.3), 0.9);
    for (const sx of [-1, 1]) {
      this.legs = this.legs || [];
      const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.32, 4, 10), pants);
      th.rotation.x = Math.PI / 2; th.position.set(sx * 0.1, 0.52, 0.12);
      this.root.add(th);
      const sh = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.38, 4, 10), pants);
      sh.position.set(sx * 0.1, 0.28, 0.3); this.root.add(sh);
      this.legs.push(th, sh);
    }

    // 머리
    this.head = new THREE.Group();
    this.head.position.set(0, 0.56, 0);
    this.spine.add(this.head);
    this.headParts = new THREE.Group();
    this.head.add(this.headParts);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 18), skinM);
    skull.position.y = 0.14; skull.scale.set(0.95, 1.08, 1);
    this.headParts.add(skull);
    const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.115, 18, 12), skinM);
    jaw.position.set(0, 0.075, 0.03); jaw.scale.set(1, 0.8, 1);
    this.headParts.add(jaw);
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), skinM);
      ear.position.set(sx * 0.142, 0.135, 0); ear.scale.set(0.5, 1, 0.8);
      this.headParts.add(ear);
    }
    this.eyes = [];
    const white = mat('#fbfbf6', 0.3), pupil = mat('#1a1410', 0.2);
    for (const sx of [-1, 1]) {
      const e = new THREE.Group();
      e.position.set(sx * 0.052, 0.16, 0.122);
      const w = new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 10), white);
      w.scale.set(1, 1, 0.6);
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), pupil);
      p.position.z = 0.016;
      e.userData.pupil = p;
      e.add(w, p);
      this.headParts.add(e);
      this.eyes.push(e);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.011, 0.012), mat('#2a1a10'));
      brow.position.set(sx * 0.052, 0.205, 0.128); brow.rotation.z = sx * -0.12;
      brow.userData.sx = sx;
      this.headParts.add(brow);
      (this.brows ||= []).push(brow);
    }
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), mat(shade(skin, 0.92), 0.6));
    nose.position.set(0, 0.12, 0.148); nose.scale.set(0.9, 1.1, 1.1);
    this.headParts.add(nose);
    // 입: 가운데 입술 + 양쪽 입꼬리 (표정을 켠 사람은 입꼬리가 올라가고·내려가고, 입이 벌어지면 안쪽이 보임)
    const lipM = mat('#5a2520');
    const mouth = this.mouth = new THREE.Group();
    mouth.position.set(0, 0.07, 0.1455); mouth.visible = false; // 평소엔 입이 없는 얼굴 그대로, 표정을 켠 사람만 보임
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.008, 0.01), lipM);
    const inner = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), mat('#2a0c0a', 0.9));
    inner.scale.set(0.03, 0.001, 0.008); inner.position.z = -0.001; inner.visible = false;
    mouth.add(lip, inner);
    mouth.userData = { lip, inner, corners: [] };
    for (const sx of [-1, 1]) {
      const c = new THREE.Group(); c.position.set(sx * 0.012, 0, -0.0015); c.rotation.y = sx * 0.25; // 턱 둥근 면을 따라 뒤로
      const cm = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.008, 0.01), lipM); cm.position.x = sx * 0.006;
      c.add(cm); c.userData.sx = sx; mouth.add(c); mouth.userData.corners.push(c);
    }
    this.headParts.add(mouth);
    if (dealer && look) {
      this.addMadeHair({ h: look.hair || '#16110f', l: 2 });
      if (look.hat === 'santa') {
        const g = new THREE.Group(); g.position.y = 0.27; g.rotation.set(-0.25, 0, 0.35);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.26, 18), mat('#b3121c', 0.9)); cone.position.y = 0.1;
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.035, 8, 20), mat('#f4f1ea', 1)); rim.rotation.x = Math.PI / 2;
        const pom = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), mat('#f4f1ea', 1)); pom.position.y = 0.24;
        g.add(cone, rim, pom); this.headParts.add(g);
      } else if (look.hat === 'beret') {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 10), mat('#c4141f', 0.95));
        b.scale.set(1.05, 0.38, 1.05); b.position.set(0.02, 0.29, -0.01); b.rotation.z = -0.2; this.headParts.add(b);
      }
    } else if (dealer) {
      this.addMadeHair({ h: '#16110f', l: 2 }); // 딜러(화질 낮음): 실사 딜러처럼 어깨까지 오는 검은 긴 머리
      const bow = new THREE.Group();
      for (const sx of [-1, 1]) {
        const w = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.05, 4), mat('#111'));
        w.rotation.z = sx * Math.PI / 2; w.position.x = sx * 0.025; bow.add(w);
      }
      bow.position.set(0, 0.47, 0.13); this.spine.add(bow);
    } else if (made) this.addMadeHair(made);
    else this.addHeadwear(seed, color);

    // 눈 위치 (1인칭 카메라 장착점)
    this.eye = new THREE.Object3D();
    this.eye.position.set(0, 0.17, 0.1);
    this.eye.rotation.y = Math.PI;
    this.head.add(this.eye);

    // 팔
    this.arms = {};
    for (const [k, sx] of [['r', -1], ['l', 1]]) {
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.046, UA, 12), shirt);
      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.047, 12, 10), shirt);
      const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.036, FA, 12), seed % 2 ? skinM : shirt);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 12), mat('#eeeeee'));
      const shoulderBall = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), shirt);
      const hand = this.makeHand(skinM, sx);
      this.root.add(upper, elbow, fore, cuff, shoulderBall, hand.group);
      this.arms[k] = {
        sx, upper, elbow, fore, cuff, shoulderBall, hand,
        shoulderLocal: v3(sx * 0.205, 0.44, 0),
      };
    }

    // 포즈 상태
    const idle = this.idlePose(0);
    this.cur = this.clonePose(idle);
    setShadow(this.root);
    if (isSelf) {
      // 1인칭: 머리/몸통은 숨기고(그림자는 유지) 팔만 보이게
      this.fpHidden = [];
      const hide = o => { o.traverse(m => { if (m.isMesh) { const orig = m.material; m.material = m.material.clone(); m.material.colorWrite = false; m.material.depthWrite = false; this.fpHidden.push({ m, orig, hid: m.material }); } }); };
      hide(this.headParts);
      this.spine.children.forEach(c => { if (c !== this.head) hide(c); });
      Object.values(this.arms).forEach(a => hide(a.shoulderBall));
      this.legs.forEach(hide);
    }
  }

  // 카메라로 만든 캐릭터의 머리: 읽은 색, 길이 0(아주 짧음)·1(짧음)·2(긺, 어깨까지)
  addMadeHair(made) {
    const hm = mat(made.h || '#2b1b10', 0.95);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.155, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hm);
    cap.position.y = 0.15; cap.scale.set(0.98, made.l === 0 ? 1.02 : 1.1, 1.04); cap.rotation.x = made.l === 0 ? -0.9 : -0.65;
    this.headParts.add(cap);
    if (made.l === 2) {
      const back = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.16, 6, 14), hm);
      back.position.set(0, 0.06, -0.05); back.scale.set(1.12, 1, 0.75);
      this.headParts.add(back);
    }
  }

  addHeadwear(seed, color) {
    const kind = seed % 5;
    const hairCol = ['#2b1b10', '#6b4423', '#111', '#a0522d', '#d9c08a'][(seed * 7) % 5];
    const hm = mat(hairCol, 0.95);
    if (kind === 0 || kind === 3) {
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.155, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hm);
      hair.position.y = 0.15; hair.scale.set(0.98, 1.1, 1.04); hair.rotation.x = -0.65; // 앞머리 끝이 눈썹 위에 오게 (예전엔 눈 가운데까지 덮어 눈썹이 머리카락을 뚫고 보였음)
      this.headParts.add(hair);
    }
    if (kind === 1) { // 페도라
      const hat = mat('#2b2622', 0.8);
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.015, 24), hat);
      brim.position.y = 0.25;
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.13, 20), hat);
      crown.position.y = 0.32;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.141, 0.141, 0.028, 20), mat('#7a1620'));
      band.position.y = 0.275;
      this.headParts.add(brim, crown, band);
    } else if (kind === 2) { // 비니
      // 뒤로 젖혀 써서 앞쪽 끝이 눈썹 위에 오게 (예전엔 눈을 덮어 눈동자가 비니를 뚫고 보였음)
      const g = new THREE.Group(); g.position.y = 0.16; g.rotation.x = -0.65;
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.158, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(shade(color, 0.7), 1));
      b.scale.set(1, 1.15, 1);
      const pom = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), mat('#eee', 1));
      pom.position.y = 0.17;
      g.add(b, pom); this.headParts.add(g);
    } else if (kind === 3) { // 선글라스
      const g = mat('#0c0c0c', 0.1);
      for (const sx of [-1, 1]) {
        const lens = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.035, 0.01), g);
        lens.position.set(sx * 0.052, 0.163, 0.15);
        this.headParts.add(lens);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.008, 0.008), g);
      bridge.position.set(0, 0.175, 0.152); this.headParts.add(bridge);
    } else if (kind === 4) { // 캡모자
      const cap = mat(shade(color, 1.2), 0.9);
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.156, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), cap);
      top.position.y = 0.17; top.rotation.x = -0.35; // 챙 위 모자 끝이 눈썹 위에 오게
      const bill = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 18, 1, false, -Math.PI / 2, Math.PI), cap);
      bill.position.set(0, 0.222, 0.115); bill.scale.set(1, 1, 0.9); bill.rotation.x = 0.18;
      this.headParts.add(top, bill);
    }
  }

  makeHand(skinM, sx) {
    const group = new THREE.Group();
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.028, 0.085), skinM);
    palm.position.z = 0.03;
    group.add(palm);
    const fingers = [];
    for (let i = 0; i < 4; i++) {
      const piv = new THREE.Group();
      piv.position.set((i - 1.5) * 0.019, 0, 0.072);
      const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, 0.04, 3, 6), skinM);
      f.rotation.x = Math.PI / 2; f.position.z = 0.026;
      piv.add(f); group.add(piv); fingers.push(piv);
    }
    const tp = new THREE.Group();
    tp.position.set(-sx * 0.045, -0.002, 0.035);
    const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.01, 0.035, 3, 6), skinM);
    th.rotation.x = Math.PI / 2; th.position.z = 0.02;
    tp.rotation.y = -sx * 0.6;
    tp.add(th); group.add(tp);
    return { group, fingers, thumb: tp };
  }

  // ---------- 포즈 ----------
  idlePose(t) {
    const br = Math.sin(t * 1.4 + this.seed) * 0.014; // 호흡
    // 딜러: 지금 차례인 사람을 쳐다봄 (attendW 0→1 로 천천히 고개를 돌림). 그동안 테이블을 둘러보는 움직임은 아주 작게
    const aw = this.attendW || 0, at = this.attendLook;
    const dSway = this.dealer ? (0.35 * Math.sin(t * 0.21 + this.seed) + 0.12 * Math.sin(t * 0.53)) * (1 - 0.85 * aw) : 0;
    const sway = Math.sin(t * 0.37 + this.seed * 2) * 0.012 + Math.sin(t * 0.83 + this.seed) * 0.005; // 손이 가만히 굳어 있지 않게
    const fid = Math.sin(t * 0.6 + this.seed * 3); // 손가락 꼼지락
    const DB = this.body && this.dealer, nd = this.ndS || 0; // 실사 딜러: 왼손은 덱을 쥔 자리 (손 모양 맞추기로 잰 값, world.js placeDeckInHand 와 짝)
    const RB = this.body && !this.dealer; // 실사 플레이어: 손바닥을 레일에 얹고 손가락을 늘어뜨림
    return {
      lean: 0.12 + br + (this.dealer ? 0.04 * Math.sin(t * 0.31 + 1) : 0),
      headPitch: (this.isSelf ? 0.42 : this.dealer ? 0.04 : 0.18) + this.look.pitch + (at ? (at.pitch - (this.dealer ? 0.04 : 0.18)) * aw : 0), // 딜러는 쉴 때 고개를 덜 숙여 얼굴이 보이게
      // 딜러는 가만히 굳어 있지 않게 천천히 테이블을 둘러보고 몸무게를 옮김
      headYaw: this.look.yaw + (this.baseYaw || 0) + (this.dealer ? dSway + (at ? at.yaw * aw : 0) : this.isSelf ? 0 : 0.14 * Math.sin(t * 0.17 + this.seed) + (this.glance?.hy || 0)),
      headRoll: Math.sin(t * 0.5 + this.seed) * 0.03 + (this.dealer ? (DEALER_MOOD[this.croupierId] || DEALER_MOOD[0]).tilt : 0),
      eyeYaw: this.gaze.yaw + (at ? at.eyeYaw * aw : 0) + (this.sac?.yaw || 0) + (this.sac && this.glance ? this.glance.yaw : 0), eyePitch: this.gaze.pitch + (this.sac?.pitch || 0) + (this.sac && this.glance ? this.glance.pitch : 0),
      rH: (DB ? DEAL_REST.r : this.rest.r).clone().add(v3(sway, Math.max(0, Math.sin(t * 0.29 + this.seed)) * 0.012, Math.sin(t * 0.47 + this.seed) * 0.01 - (RB ? 0.02 : 0))),
      lH: (DB ? DEAL_REST.l.clone().lerp(DEAL_REST.l0, nd) : this.rest.l.clone()).add(v3(-sway, Math.max(0, Math.sin(t * 0.31 + this.seed * 1.7)) * 0.012, Math.sin(t * 0.41 + this.seed * 2) * 0.01 - (RB ? 0.02 : 0))),
      rPitch: 0, lPitch: DB ? 0.326 * (1 - nd) : this.dealer ? -0.15 : 0, rRoll: 0, lRoll: DB ? 2.588 * (1 - nd) : this.dealer ? (this.deckRoll ?? 2.6) * (1 - nd) + 0.4 * nd : 0, // 딜러 왼손: 손바닥을 위로 돌려 덱을 받침
      rCurl: 0.35 + 0.12 * fid, lCurl: this.dealer ? (this.deckCurl ?? (this.body ? 0.75 : 0.15)) + (0.35 - (this.deckCurl ?? (this.body ? 0.75 : 0.15))) * nd : 0.35 - 0.12 * fid, thumb: this.dealer ? 0.3 + 0.3 * Math.max(0, Math.sin(t * 1.1)) : 0,
      cardLift: 0, peekV: 0, mugHeld: 0, mugPour: 0, mugAimYaw: 0, stand: 0, fwd: 0, shiftZ: 0, shuffle: 0, rShuf: 0, lShuf: 0, rGrip: 0, lGrip: 0, rFist: 0, lFist: 0, rAlign: 0, lAlign: 0, rAxisW: 0, rGuard: 0, lGuard: 0, tap: 0, push: 0, cardPush: 0, cardHide: 0, shiftX: 0, lThumb: 0, rFwd: 0, lFwd: DB ? -0.8 * (1 - nd) : 0, side: 0, rGrab: null, lGrab: null, walk: null, walkX: 0, walkY: 0, walkZ: 0, walkYaw: 0, elbowOut: 0, twist: 0, rTip: null, lTip: null, rPose: RB || DB ? 'restR' : null, lPose: RB ? 'restL' : DB ? ['deckL', 'restL', nd] : null, rPoseW: 1, lPoseW: 1,
    };
  }

  clonePose(p) {
    const o = { ...p };
    o.rH = p.rH.clone(); o.lH = p.lH.clone();
    return o;
  }

  play(name, extra) {
    if (name === 'path') { this.blendFromLast(); this.oneShot = { name, t: 0, dur: extra.dur, extra }; return; }
    // 새 동작을 하면 이전 동작(칩 셔플·손가락 톡톡·보드 보기)은 멈춤
    this.held.shuffle = false; this.held.tap = false; this.held.board = false;
    if (name === 'arms') name = 'win';
    const dur = { pushin: 1.6, check: 1.3, call: 1.6, raise: 1.8, allin: 2.2, fold: 1.5, show: 1.65, win: 2.4, nod: 1.0, shake: 1.1, think: 3.2, drink: 3.05, beer: 2.8, wipe: 1.5, throw: 1.5, punish: 5.0, fist: 1.6, clap: 2.3, slap: 1.2, cool: 1.8, rake: 1.8 }[name];
    if (!dur) return;
    // 베팅 동작이 이미 진행 중이면(상태 변경으로 먼저 시작됨) 새로 시작하지 않고 이어서 → 칩이 손에서 떨어지지 않음
    const BETS = ['call', 'raise', 'allin'], o = this.oneShot;
    if (o && BETS.includes(name) && BETS.includes(o.name) && o.t < o.dur * 0.6) {
      o.t = o.t / o.dur * dur; o.dur = dur; o.name = name; o.extra = extra; return;
    }
    if (o && o.name === name && o.t < o.dur * 0.3) return; // 같은 동작 중복 호출
    this.blendFromLast();
    this.oneShot = { name, t: 0, dur, extra };
  }

  // 진행 중인 동작(또는 끝난 뒤 넘어가는 중)을 새 동작이 끊으면, 지금 목표 자세에서 0.25초에 걸쳐 새 동작으로 이어 감
  // (예전엔 몸 숙임·고개 방향 목표가 한 프레임에 바뀌어 딜러가 카드를 던질 때마다 고개가 툭툭 움찔함)
  // 가만히 있다가 시작할 때도 같음: 동작이 처음부터 정한 값(몸 숙임·손가락 말림 등)이 한 프레임에 바뀌면 시작하는 순간 몸·고개가 툭 움직임 (1인칭 화면도 같이 튐)
  blendFromLast() {
    this.osTail = this.lastP ? { P: this.lastP, t: 0, dur: 0.4 } : null;
  }

  // 다른 사람의 표정 값: 받은 값을 이어 재생하고, 표정을 끄거나 2.5초 넘게 안 오면 0.4초에 걸쳐 평소 얼굴로
  // 내 캐릭터는 내 카메라 값(main.js 가 selfFace 로 넣음)을 그대로 씀 (1인칭이라 내 얼굴은 안 보이지만 관전·검수 화면용)
  updateFace(dt, t) {
    let tgt = null;
    if (this.selfFace) tgt = this.selfFace;
    else if (this.faceIn && t - (this.faceSeen || 0) < 2.5) tgt = this.faceIn.sample(t, FACE_KEYS);
    const k = 1 - Math.exp(-dt * 10);
    if (tgt) {
      this.faceW = Math.min(1, (this.faceW || 0) + dt / 0.25);
      this.faceLast = tgt;
    } else this.faceW = Math.max(0, (this.faceW || 0) - dt / 0.4);
    if (!this.faceW) {
      // 딜러: 웹캠이 없으니 늘 살짝 웃는 얼굴에 몇 초마다 눈을 깜빡임 (실사·도형 둘 다)
      if (this.dealer) {
        // 깜빡임: 2~5초마다, 가끔(15%) 두 번 연달아. 시선을 크게 옮길 때도 같이 깜빡이는 일이 많음(updateEyes)
        // 감는 쪽이 뜨는 쪽보다 빠름 (0.06초에 감고 0.12초에 뜸)
        this.dBlink = (this.dBlink ?? 3) - dt;
        if (this.dBlink < -0.18) this.dBlink = Math.random() < 0.15 ? 0.12 : 2 + Math.random() * 3;
        const e = -this.dBlink, b = e <= 0 ? 0 : e < 0.06 ? Math.sin(Math.PI / 2 * e / 0.06) : Math.cos(Math.PI / 2 * Math.min(1, (e - 0.06) / 0.12));
        const o = this.face || {};
        const M = DEALER_MOOD[this.croupierId] || DEALER_MOOD[0], D = this.moodD ||= { s: 0, b: 0, ts: 0, tb: 0, next: 4 };
        if ((D.next -= dt) < 0) { D.next = 5 + Math.random() * 8; D.ts = (Math.random() * 2 - 1) * 0.12; D.tb = (Math.random() * 2 - 1) * 0.07; } // 몇 초마다 표정이 아주 조금 풀렸다 살아남
        const q = 1 - Math.exp(-dt * 1.2); D.s += (D.ts + 0.1 * (this.attendW || 0) - D.s) * q; D.b += (D.tb - D.b) * q; // 누군가를 볼 때는 조금 더 웃음
        o.jaw = 0; o.frown = Math.max(0, (M.frown || 0) - D.s); o.pucker = 0; o.brow = M.brow + D.b; o.smile = Math.max(0, M.smile + (M.frown ? 0 : D.s)); o.lop = M.lop;
        const dn = Math.min(1, Math.max(0, ((this.cur?.eyePitch || 0) - 0.04) * 2.5)); // 아래(카드·손)를 보는 정도 0~1
        const gz = 0.22 * dn; // 아래를 보면 윗눈꺼풀이 눈알을 따라 조금 내려옴 (예전엔 눈을 크게 뜬 채 눈알만 내려가 눈이 검게 보였음). 정면에서 눈이 감겨 보이지 않게 최대 0.22
        o.smile *= 1 - 0.8 * dn; // 고개 숙여 카드를 볼 때 입꼬리만 올라간 미소는 어색함 → 볼 때는 차분하게
        o.blinkL = Math.max(b, M.lid + gz * (1 - M.lid)); o.blinkR = Math.max(b, M.lid * 0.85 + gz * (1 - M.lid * 0.85));
        this.face = o; return;
      }
      // 플레이어: 몸짓에 맞는 표정과 자연스러운 눈 깜빡임
      const os = this.oneShot, E = os && EMOTE[os.name], on = E && os.t > E[1] && os.t < E[2], m = this.emo ||= {}, q = 1 - Math.exp(-dt * 9), o = this.face || {};
      this.pBlink = (this.pBlink ?? 1 + Math.random() * 3) - dt; if (this.pBlink < -0.18) this.pBlink = Math.random() < 0.15 ? 0.12 : 2 + Math.random() * 3.5;
      const e = -this.pBlink, b = e <= 0 ? 0 : e < 0.06 ? Math.sin(Math.PI / 2 * e / 0.06) : Math.cos(Math.PI / 2 * Math.min(1, (e - 0.06) / 0.12)); let any = b;
      // 평소 얼굴: 사람마다 다른 표정(player-look.js 의 MOOD)에서 몇 초마다 조금씩 바뀜 (예전엔 늘 같은 무표정에 눈을 크게 뜨고 있었음)
      const M = this.body?.mood, D = this.moodP ||= { s: 0, b: 0, l: 0, p: 0, ts: 0, tb: 0, tl: 0, tp: 0, next: 1 + Math.random() * 5 };
      if ((D.next -= dt) < 0) { D.next = 3 + Math.random() * 6; D.ts = (Math.random() * 2 - 1) * 0.16; D.tb = (Math.random() * 2 - 1) * 0.16; D.tl = (Math.random() * 2 - 1) * 0.05; D.tp = Math.random() < 0.3 ? 0.16 : 0; }
      const qm = 1 - Math.exp(-dt * 1.6); D.s += (D.ts - D.s) * qm; D.b += (D.tb - D.b) * qm; D.l += (D.tl - D.l) * qm; D.p += (D.tp - D.p) * qm;
      for (const key of FACE_KEYS) { m[key] = (m[key] || 0) + (((on && E[0][key]) || 0) - (m[key] || 0)) * q; if (Math.abs(m[key]) < 0.002) m[key] = 0; o[key] = m[key]; any += Math.abs(m[key]); }
      if (M) {
        const calm = 1 - Math.min(1, Math.abs(m.smile || 0) + Math.abs(m.frown || 0) + (m.jaw || 0) + (m.pucker || 0)); // 몸짓 표정이 나올 때는 그 표정이 먼저
        o.smile = (o.smile || 0) + Math.max(0, M.smile + D.s) * calm; o.brow = (o.brow || 0) + (M.brow + D.b) * calm; o.pucker = (o.pucker || 0) + D.p * calm; o.lop = M.lop * calm;
        const lid = Math.max(0, M.lid + D.l); o.blinkL = Math.max(o.blinkL || 0, lid); o.blinkR = Math.max(o.blinkR || 0, lid * 0.9); any = 1;
      }
      o.blinkL = Math.max(o.blinkL || 0, b); o.blinkR = Math.max(o.blinkR || 0, b);
      this.face = any > 0 ? o : null; return;
    }
    const src = this.faceLast, w = this.faceW, o = this.face || {};
    for (const key of FACE_KEYS) o[key] = (src[key] || 0) * w;
    this.face = o;
  }

  // 딜러 눈동자: 사람 눈은 가만히 한 점에 박혀 있지 않고 0.6~2.5초마다 짧게 툭 옮겨 봄(시선 도약, 0.05초쯤).
  // 한 사람을 볼 때는 그 얼굴 안(눈·입)에서 작게, 쉴 때는 테이블 여기저기를 조금 더 크게. 크게 옮길 때는 30% 확률로 같이 깜빡임
  updateEyes(dt) {
    const S = this.sac ||= { yaw: 0, pitch: 0, ty: 0, tp: 0, next: 1 };
    S.next -= dt;
    if (S.next <= 0) {
      const aw = this.attendW || 0, R = 0.13 - 0.08 * aw;
      const ny = (Math.random() * 2 - 1) * R, np = (Math.random() * 2 - 1) * R * 0.45 + 0.01;
      if (Math.abs(ny - S.ty) > 0.08 && Math.random() < 0.3 && (this.dBlink ?? 9) > 0.3) { this.dBlink = 0; if (!this.dealer) this.pBlink = 0; }
      S.ty = Math.random() < 0.35 ? 0 : ny; S.tp = np; // 가운데(정면)로 돌아오는 일이 잦음
      S.next = 0.6 + Math.random() * 1.9;
    }
    const k = 1 - Math.exp(-dt * 45); // 도약은 빠르게
    S.yaw += (S.ty - S.yaw) * k; S.pitch += (S.tp - S.pitch) * k;
    if (this.dealer || this.isSelf) return;
    // 플레이어: 몇 초마다 옆 사람·딜러·테이블을 힐끗 봄. 눈이 먼저 가고 고개가 조금 따라감. 본인이 카메라를 돌려 다른 곳을 보고 있으면 안 함
    const G = this.glance ||= { next: 2 + Math.random() * 5, hold: 0, ty: 0, tp: 0, yaw: 0, pitch: 0, hy: 0, hp: 0 };
    if (G.hold > 0) { if ((G.hold -= dt) <= 0) { G.ty = G.tp = 0; G.next = 2.5 + Math.random() * 6; } }
    else if ((G.next -= dt) <= 0) {
      const side = Math.random() < 0.5 ? -1 : 1, down = Math.random() < 0.35;
      G.ty = down ? side * 0.08 * Math.random() : side * (0.22 + 0.38 * Math.random()); G.tp = down ? 0.16 + 0.08 * Math.random() : -0.02 + 0.05 * Math.random(); G.hold = 0.8 + Math.random() * 1.8;
      if (Math.random() < 0.4 && (this.pBlink ?? 9) > 0.3) this.pBlink = 0;
    }
    const on = Math.abs(this.look.yaw) < 0.2 ? 1 : 0, ke = 1 - Math.exp(-dt * 16), kh = 1 - Math.exp(-dt * 3.2);
    G.hy += (G.ty * 0.62 * on - G.hy) * kh; G.hp += (G.tp * 0.45 * on - G.hp) * kh;
    G.yaw += (Math.max(-0.34, Math.min(0.34, G.ty * on - G.hy)) - G.yaw) * ke; G.pitch += (G.tp * on - G.hp - G.pitch) * ke;
  }

  // 도형 얼굴(화질 낮음): 입꼬리·입 벌림·오므림·눈썹
  drawCartoonFace(F) {
    const M = this.mouth.userData, f = F || {};
    this.faceDrawn = !!F;
    this.mouth.visible = !!F;
    const jaw = f.jaw || 0, sm = f.smile || 0, fr = f.frown || 0, pk = f.pucker || 0, br = f.brow || 0;
    const wid = 1 + 0.25 * sm - 0.45 * pk;
    M.lip.scale.set(wid * (1 - 0.35 * jaw), 1, 1);
    M.lip.position.y = 0.004 * jaw; // 윗입술: 입을 벌리면 벌어진 안쪽 위에 걸침
    M.inner.visible = jaw > 0.04 || pk > 0.3;
    // 벌린 입 안쪽: 턱을 벌리면 세로로, 오므리면 작고 둥글게
    M.inner.scale.set(0.03 * wid * (1 - 0.3 * pk), 0.002 + 0.03 * jaw + 0.012 * pk, 0.006);
    M.inner.position.y = 0.002 - 0.015 * jaw;
    for (const c of M.corners) {
      c.position.x = c.userData.sx * 0.012 * wid;
      c.position.y = -0.006 * jaw;
      c.rotation.z = c.userData.sx * (0.55 * sm - 0.45 * fr);
      c.scale.x = 1 - 0.5 * pk;
    }
    for (const b of this.brows || []) {
      b.position.y = 0.205 + 0.012 * Math.max(0, br) - 0.006 * Math.max(0, -br);
      b.rotation.z = b.userData.sx * (-0.12 - 0.25 * Math.max(0, -br) + 0.08 * Math.max(0, br));
    }
  }

  headPoint(off) {
    if (this.body) return this.body.headPoint(this, off);
    this.root.updateMatrixWorld(true);
    const p = this.head.localToWorld(off.clone());
    return this.root.worldToLocal(p);
  }

  update(dt, t) {
    // 다른 사람의 시선 (서버로 0.1초마다 옴): 조금 늦게 재생하며 사이를 이어 줌
    if (this.lookIn) {
      const v = this.lookIn.sample(t, LOOK_KEYS); // t: 화면 시간 (world.time)
      if (v) { this.look.yaw = v.yaw; this.look.pitch = v.pitch; this.gaze.yaw = v.eyeYaw; this.gaze.pitch = v.eyePitch; }
    }
    this.updateFace(dt, t);
    if (this.dealer || !(this.gaze.yaw || this.gaze.pitch)) this.updateEyes(dt); else this.sac = null;
    if (this.dealer) this.attendW = Math.max(0, Math.min(1, (this.attendW || 0) + (this.attendLook && this.attendOn ? dt * 2.2 : -dt * 1.5)));
    if (this.dealer) { const n = this.noDeck || 0, d = n - (this.ndS || 0); this.ndS = (this.ndS || 0) + Math.sign(d) * Math.min(Math.abs(d), dt / 0.36); } // 왼손이 덱을 놓고 엎어지거나 받으려고 젖혀지는 데 0.36초
    const P = this.idlePose(t);
    const H = this.held;
    // 칩 만지작·톡톡: 손끝을 정해진 자리에 대고 있음 (w 0 쉬는 손 ~ 1 닿음)
    const hwT = this.tapK = Math.min(1, Math.max(0, (this.tapK || 0) + (H.tap && !H.peek ? dt / 0.5 : -dt / 0.4))), hwS = this.shufW = Math.min(1, Math.max(0, (this.shufW || 0) + (H.shuffle && !H.peek && !H.tap ? dt / 0.6 : -dt / 0.5)));
    if (hwT > 0) {
      const w = ease5(hwT);
      if (this.body) { P.rH.y += 0.06 * Math.sin(Math.PI * Math.pow(w, 0.6)); this.touch(P, 'r', 'drum', v3(-0.138, TABLE_Y + 0.0060, 0.6045), w); P.tap = hwT > 0.9 ? 1 : 0; }
      else if (H.tap) { const tb = this.tapB || [-0.17, 0.055, 0.53]; P.rH = v3(tb[0], TABLE_Y + tb[1], tb[2]); P.rCurl = 0; P.rPose = null; P.tap = 1; } // 카드 오른쪽 테이블을 두드림
      P.lean += (0.18 - P.lean) * w;
    }
    if (hwS > 0) {
      const w = ease5(hwS); if (hwS >= 1) this.shufT = (this.shufT || 0) + dt; else if (!(this.shufT > 0)) this.shufT = 2.4 * 0.56; // 한 더미로 쥐고 와서 둘로 나누는 데서 시작
      const ph = (this.shufT / 2.4) % 1, m = ph < 0.2 ? 1 : ph < 0.5 ? 1 - easeS((ph - 0.2) / 0.3) : ph < 0.62 ? 0 : easeS((ph - 0.62) / 0.38), up = ph > 0.62 ? 0.012 * Math.sin(Math.PI * (ph - 0.62) / 0.38) : ph > 0.2 && ph < 0.5 ? 0.006 * Math.sin(Math.PI * (ph - 0.2) / 0.3) : 0; // m 0 한 더미를 쥠 ~ 1 두 더미를 감쌈
      if (this.body) {
        const A = RIFFLE.tight, B = RIFFLE.wide, X = A.map((a, i) => a + (B[i] - a) * m);
        P.rH.lerp(v3(X[0], X[1] + up, X[2]), w); P.rH.y += 0.06 * Math.sin(Math.PI * Math.pow(w, 0.6));
        P.rPitch += (X[3] - P.rPitch) * w; P.rRoll += (X[4] - P.rRoll) * w; P.rFwd = X[5] * w;
        P.rPose = [P.rPose || 'restR', ['rtight', 'rwide', m], easeS(w * 1.3)]; P.rPoseW ??= 1;
      } else {
        P.rH = SEAT.shuffle.clone().add(v3(0, (this.shufY ?? 0.06) + up, -0.015)); P.rCurl = this.shufC ?? 0.5; P.rPitch = this.shufP ?? 0;
        P.rRoll = -0.1; P.rPose = null; P.rShuf = 1; // 손바닥은 칩 위, 손가락은 칩 앞쪽 테이블에 닿음
      }
      P.shuffle = 1; P.lean += (0.22 - P.lean) * w; P.headPitch += 0.1 * w;
    } else this.shufT = 0;
    if (H.board && !H.peek) { P.lean = 0.32; P.headPitch += 0.08; } // 보드 보려고 몸을 앞으로
    // 카드 보기: 손이 먼저 카드에 닿고 → 엄지가 가까운 모서리를 들춤. 놓을 때는 카드를 먼저 눕히고 손을 뗌
    // (예전엔 손이 15cm 떨어져 있는데 카드가 저절로 휘고, 두 손은 카드 앞 허공에 둥글게 떠 있었음)
    const pk = this.pk = Math.min(1, Math.max(0, (this.pk || 0) + (H.peek ? dt / (this.isSelf ? 0.5 : 0.62) : -dt / 0.5)));
    if (pk > 0) {
      const hw = ease5(pk / 0.62), lf = easeS((pk - 0.52) / 0.48), self = this.isSelf;
      if (pk >= 1) this.pkT = (this.pkT || 0) + dt; else if (!H.peek) this.pkT = 0;
      const riff = !self && this.pkT > 0.7 ? 0.16 * Math.pow(Math.max(0, Math.sin((this.pkT - 0.7) * 2.6)), 6) : 0; // 엄지로 한 번씩 살짝 튕겨 두 번째 장까지 확인
      const lift = lf * (1 - riff), short = this.shortArm();
      P.lean += ((self ? 0.3 : 0.36 + 0.14 * short) - P.lean) * hw; P.headYaw *= 1 - 0.75 * hw; P.headPitch += (self ? 0.06 : 0.22) * hw;
      if (!self) P.headYaw += 0.05 * Math.sin((this.pkT || 0) * 1.7) * lf;
      if (this.body) {
        const G = self ? PEEK_SELF : PEEK;
        for (const k of ['r', 'l']) {
          const g = G[k], h = v3(g.h[0], g.h[1] - (self ? 0 : 0.012 * (1 - lf)), g.h[2]), K = P[k + 'H'], up = Math.sin(Math.PI * Math.min(1, hw)) * (k === 'l' ? 0.055 : 0.04);
          K.lerp(h, hw); K.y += up;
          P[k + 'Pitch'] += (g.h[3] - P[k + 'Pitch']) * hw; P[k + 'Roll'] += (g.h[4] - P[k + 'Roll']) * hw; P[k + 'Fwd'] = g.h[5] * hw;
          P[k + 'Pose'] = g.pose; P[k + 'PoseW'] = easeS(pk / 0.45);
          // 엄지 끝: 카드 가까운 모서리 (휘는 만큼 같이 올라감)
          const e = self ? v3(g.x, TABLE_Y + 0.006 + 0.015 * lift + 0.012 * Math.sin(Math.PI * lift), 0.503 + 0.06 * lift) : peelEdge(lift * (k === 'r' ? 1 : 0.95), 1).add(v3(g.x, -0.006, 0));
          P[k + 'Tip'] = { p: e, w: easeS((pk - 0.22) / 0.34), f: 't' };
        }
      } else if (self) {
        // 화질 낮음(도형 손) 내 시점: 실사 손과 같은 배치 — 두 손을 카드 양옆 바깥·테이블 쪽에 대칭으로 세움
        // (예전엔 오른손이 카드 앞을 가로질러 엄지가 숫자·무늬를 가림)
        P.rH.lerp(SEAT.cards.clone().add(v3(-0.11, 0.06, 0.07)), hw); P.rRoll += (-1.35 - P.rRoll) * hw; P.rPitch += (0.2 - P.rPitch) * hw; P.rCurl += (0.7 - P.rCurl) * hw; P.thumb *= 1 - hw;
        P.lH.lerp(SEAT.cards.clone().add(v3(0.11, 0.06, 0.07)), hw); P.lRoll += (1.35 - P.lRoll) * hw; P.lPitch += (0.2 - P.lPitch) * hw; P.lCurl += (0.7 - P.lCurl) * hw;
      } else {
        P.rH.lerp(SEAT.cards.clone().add(v3(-0.085, 0.045, -0.1)), hw); P.rPitch += (0.15 - P.rPitch) * hw; P.rRoll += (-1.1 - P.rRoll) * hw; P.rCurl += (0.75 - P.rCurl) * hw; P.thumb = hw;
        P.lH.lerp(SEAT.cards.clone().add(v3(0.085, 0.06, -0.02)), hw); P.lRoll += (1.35 - P.lRoll) * hw; P.lPitch += (0.2 - P.lPitch) * hw; P.lCurl += (0.7 - P.lCurl) * hw;
      }
      P.cardLift = lift; P.peekV = easeS(pk);
    } else this.pkT = 0;
    // 칩 만지작·톡톡·보드 보기를 켜고 끌 때도 몸 숙임·고개 목표가 한 프레임에 바뀌지 않게 이전 목표에서 0.3초에 걸쳐 이어 감
    // (예전엔 칩 만지작을 끄는 순간 고개가 툭 들리고 1인칭 화면이 튐)
    const hs = (H.tap ? 't' : '') + (H.shuffle ? 's' : '') + (H.board ? 'b' : '');
    if (this.heldSig !== undefined && hs !== this.heldSig && !this.oneShot && this.lastP) this.osTail = { P: this.lastP, t: 0, dur: 0.3 };
    this.heldSig = hs;
    if (this.track && !this.walk) this.applyTrack(P, this.clock());
    if (this.handFn) this.applyHandFn(P, dt);
    const os = this.oneShot;
    const osName = os?.name, fw = os && { punish: [1.9, 2.5], throw: [0.4, 0.85], beer: [0.95, 1.4], slap: [0.25, 0.55] }[os.name];
    this.fast = !!fw && os.t > fw[0] && os.t < fw[1]; // 일부러 빠르게 휘두르는 순간: 손을 늦추지 않음 (소리·맞는 순간과 맞게)
    // 세리머니·던지기처럼 팔을 끝까지 뻗는 동작: 팔 길이 끝에서 손이 뚝 멈추지 않게 부드럽게 (solveArm·아바타)
    this.softReach = !!os && SOFT_REACH.has(os.name);
    if (os) {
      os.t += dt;
      const u = Math.min(1, os.t / os.dur);
      this.applyOneShot(os, u, P, t);
      if (!this.body) for (const k of ['r', 'l']) { // 도형 손(화질 낮음): 손목 자리·방향을 직접 정한 동작을 도형 손 기준으로 옮김
        const g = P[k + 'Grab']; if (!g) continue;
        if (g.p) P[k + 'H'] = P[k + 'H'].clone().lerp(g.p.clone().add(v3(0, 0, 0.055).applyQuaternion(g.q)), g.w);
        const ps = JSON.stringify(P[k + 'Pose'] || ''); if (/ball|mug/.test(ps)) P[k + 'Curl'] = 0.3 + 0.4 * g.w; else if (/palm/.test(ps)) P[k + 'Curl'] = 0.35 - 0.25 * g.w;
      }
      // 손을 쓰는 동작은 고개가 손(칩·카드)을 따라감
      const follow = { pushin: os.extra?.hand || 'l', call: 'l', raise: 'l', allin: 'l', check: 'r', fold: 'r', show: 'r', rake: 'l', slap: 'r', path: 'r' }[os.name];
      if (follow) {
        const h = P[follow + 'H'], hy = 1.17, dz = Math.max(0.05, h.z), dx = h.x;
        const yaw = Math.atan2(dx, dz), pitch = Math.atan2(hy - h.y, Math.hypot(dx, dz));
        const w = Math.sin(u * Math.PI) * (this.isSelf ? 0.15 : 0.55);
        P.headYaw += (yaw - P.headYaw) * w;
        P.headPitch += (Math.min(pitch * 0.9, 0.95) - Math.min(0.6, P.lean) * 0.8 - P.headPitch) * w; // 고개는 몸이 숙인 만큼 덜 숙임 (눈은 손을 보되 얼굴이 테이블로 떨어지지 않게)
      }
      if (os.t >= os.dur) {
        this.oneShot = null;
        // 동작 마지막 자세(몸 숙임·손가락 말림 등)가 평소 자세와 달라 끝나는 순간 목표가 툭 바뀌면 고개·손이 한 번 '움찔'함
        // → 마지막 자세를 기억해 두었다가 0.4초에 걸쳐 평소 자세로 부드럽게 넘김
        if (os.name !== 'path') this.osTail = { P: poseSnap(P), t: 0, dur: 0.4 };
      }
    }
    // 동작이 끝난 뒤, 또는 진행 중인 동작을 새 동작이 끊었을 때(딜러가 카드를 연달아 던질 때 등) 이전 목표 자세에서 이어 감
    if (this.osTail) {
      const T = this.osTail; T.t += dt;
      const x = Math.min(1, T.t / T.dur), k = 1 - x * x * (3 - 2 * x);
      for (const key of Object.keys(T.P)) {
        const v = T.P[key], cur = typeof P[key] === 'number' ? P[key] : 0;
        P[key] = cur + (v - cur) * k;
      }
      if (x >= 1) this.osTail = null;
    }
    this.lastP = poseSnap(P);
    // 손목이 잡힘 (딜러): 오른손이 잡힌 자리로 끌려가고 몸이 앞으로 쏠림, 맞을 때마다 움찔
    if (this.grabbed) {
      const G = this.grabbed; G.t += dt;
      const inA = easeIO(seg(G.t, 0, 0.45)), outA = easeIO(seg(G.t, G.dur - 0.5, G.dur)), k = inA * (1 - outA);
      if (G.t >= G.dur) this.grabbed = null;
      else {
        this.root.updateMatrixWorld(true);
        const pl0 = G.pull || v3(0, 0, 0.2);
        // 몸이 끌려 옮겨질 최종 자리 기준으로 손 목표를 잡음 (옮겨지는 중에도 손이 그 자리에 머묾)
        const loc = this.root.worldToLocal(G.Mw.clone()).add(this.root.position).sub(this.basePos).sub(v3(pl0.x * k, 0, pl0.z * k));
        G.k ||= loc.x > 0 ? 'l' : 'r'; // 잡힌 자리에 가까운 쪽 손 (오른손은 -x 쪽)
        const k2 = G.k, sg = k2 === 'r' ? 1 : -1, pl = pl0;
        P[k2 + 'H'] = lerpV(P[k2 + 'H'], loc.add(v3(0, 0.03, 0)), k); P[k2 + 'Curl'] = 0.55; P[k2 + 'Roll'] = 0.6 * sg;
        P.lean = (P.lean || 0) + (0.3 + (G.lean || 0) * 0.8) * k; P.shiftX = (P.shiftX || 0) + pl.x * k; P.shiftZ = (P.shiftZ || 0) + pl.z * k;
        P[k2 + 'H'].x += Math.sin(G.t * 40) * 0.004 * k; // 빼려고 버둥
        // 잡히지 않은 손은 덱 옆 펠트를 짚고 버팀 (예전: 숙인 가슴 밑에 손이 깔리고 팔꿈치만 허공에 떴음)
        const fo = k2 === 'r' ? 'l' : 'r', kf = easeIO(seg(G.t, 0.05, 0.6)) * (1 - easeIO(seg(G.t, G.dur - 0.55, G.dur - 0.05)));
        this.touch(P, fo, 'flat', v3((fo === 'r' ? -1 : 1) * 0.41 + pl.x * k, TABLE_Y + 0.0085 + 0.05 * Math.sin(Math.PI * Math.min(1, kf)) * (kf < 1 ? 1 : 0), 0.74), kf, { pose: 'palm', roll: 0 });
        P.headYaw += 0.25 * k * Math.sin(G.t * 3);
        P.headPitch -= (0.35 + (G.lean || 0)) * (this.grabLook ?? 0.75) * k; // 끌려가 숙여도 고개는 들어 잡힌 손·상대를 봄 (예전엔 고개가 테이블로 떨어져 얼굴이 안 보였음)
      }
    }
    // 움찔: 맞은 순간 고개를 돌리며 뒤로 젖히고 어깨를 움츠림 (딜링 중이어도 덧붙여 적용)
    if (this.flinch) {
      const F = this.flinch; F.t += dt;
      const x = F.t / 1.1;
      if (x >= 1) this.flinch = null;
      else {
        const k = x < 0.12 ? x / 0.12 : Math.pow(1 - (x - 0.12) / 0.88, 2); // 순간 확 → 천천히 원래대로
        P.headYaw += F.side * 0.5 * k; P.headPitch -= 0.22 * k; P.lean = (P.lean || 0) - 0.16 * k;
        P.rH = P.rH.clone().add(v3(0, 0.05 * k, -0.04 * k)); P.lH = P.lH.clone().add(v3(0, 0.05 * k, -0.04 * k)); // 손도 몸 쪽으로 움찔
      }
    }
    // 자리에 앉기·일어나 떠나기: 의자 앞에 선 채로 나타나 앉음 / 일어선 뒤 사라짐 (갑자기 튀어나오거나 사라지지 않게)
    const EN = this.enter;
    if (EN) {
      EN.t += dt;
      const u = Math.min(1, EN.t / EN.dur);
      const k = EN.dir > 0 ? 1 - easeIO(seg(u, 0.22, 0.85)) : EN.dir < 0 ? easeIO(seg(u, 0.0, 0.5)) : 0; // 일어선 정도 (0: 앉은 채로 나타나기만)
      const vis = EN.dir > 0 ? easeIO(seg(u, 0, 0.3)) : EN.dir < 0 ? 1 - easeIO(seg(u, 0.62, 1)) : easeIO(u);
      if (k > 0) {
        P.stand = Math.max(P.stand || 0, k); P.fwd = Math.max(P.fwd || 0, 0.18 * k); // 의자와 테이블 사이에 섬 (응징 때와 같은 자리)
        P.rH = lerpV(P.rH, v3(-0.22, 0.42, 0.02), k); P.lH = lerpV(P.lH, v3(0.22, 0.42, 0.02), k); // 서 있을 땐 팔을 옆으로 내림
        P.rCurl += (0.3 - P.rCurl) * k; P.lCurl += (0.3 - P.lCurl) * k; P.rPitch *= 1 - k; P.lPitch *= 1 - k; P.rRoll *= 1 - k; P.lRoll *= 1 - k;
        P.lean = P.lean * (1 - k) + 0.04 * k;
      }
      if (!EN.started) { EN.started = true; this.cur = this.clonePose(P); this.vel = {}; this.trans = {}; this.prevT = {}; } // 첫 프레임은 바로 선 자세로
      this.setFade(vis);
      if (u >= 1) { this.enter = null; this.setFade(1); EN.done?.(); }
    }
    // 딜러 교대: 발자국·골반·의자 움직임을 미리 계획해 두고(gait.js) 그대로 따라감
    //  나감(dir<0): 의자째 뒤로 빼며 왼쪽으로 돌림 → 일어섬 → 옆자리 의자 뒤로 돌아 걸어 나감
    //  들어옴(dir>0): 옆자리 의자 뒤로 걸어옴 → 왼손으로 의자를 자기 쪽으로 돌림 → 돌아서서 앉음 → 의자째 테이블로
    //  this.chairAt: 이 딜러가 지금 의자를 잡고 있으면 의자 자리·방향 (world 가 의자에 반영), 아니면 null
    const W = this.walk;
    this.chairAt = null;
    if (W) {
      W.t += dt * (this.oneShot && !this.dealer ? 2 : 1); // 앉는 중에 할 일이 생기면 서두름
      const o = W.dir < 0, plan = W.plan ||= this.dealer ? dealerWalk(W.dir) : playerWalk(W.dir, W.side), t = Math.min(W.t, plan.dur), u = t / plan.dur;
      const G = this.body ? this.body.gaitGeo() : { ah: 0.105, jh: 0.005, ball: 0.14, tip: 0.2, heel: 0.07, leg: 0.867, hip: 0.96, hw: 0.093, sitH: 0.585 };
      const g = gaitPose(plan, t, G), off = Math.max(g.up, g.lap), turned = Math.min(1, Math.abs(g.yaw) / (Math.PI / 2));
      P.walk = g; P.walkX = g.x; P.walkZ = g.z; P.walkYaw = g.yaw; P.walkY = g.y - (0.585 - (this.body?.sitDrop || 0) * (1 - g.up));
      P.stand = 0; P.fwd = 0; P.shiftX = P.shiftZ = 0;
      // 손: 서서는 팔을 늘어뜨리고(아바타가 어깨에서 풂), 앉은 채 의자를 돌릴 땐 무릎 위에. 왼손은 의자 등받이를 밀어 돌림
      const lapR = v3(-0.13, 0.66, 0.3), lapL = v3(0.13, 0.66, 0.3), stR = v3(-0.3, 0.55, 0.05), stL = v3(0.3, 0.55, 0.05);
      // 무릎 ↔ 테이블 위: 레일을 뚫지 않게 손을 몸 가까이 들어 올려 넘김
      const over = (a, m, b, k) => a.clone().multiplyScalar((1 - k) * (1 - k)).addScaledVector(m, 2 * k * (1 - k)).addScaledVector(b, k * k);
      P.rH = over(P.rH, v3(-0.19, 1.07, 0.16), lerpV(lapR, stR, g.up), off); P.lH = over(P.lH, v3(0.19, 1.07, 0.16), lerpV(lapL, stL, g.up), off);
      if (g.hold > 0) {
        const c = g.chair, d = 0.29, s = 0.17, hp = v3(c.x - Math.sin(c.yaw) * d + Math.cos(c.yaw) * s, 1.1, c.z - Math.cos(c.yaw) * d - Math.sin(c.yaw) * s); // 등받이 윗변
        const r = hp.clone().sub(v3(g.x, 0, g.z)).applyAxisAngle(v3(0, 1, 0), -g.yaw); r.y -= P.walkY; P.lH = lerpV(P.lH, r, g.hold);
      }
      for (const k of ['r', 'l']) { P[k + 'Curl'] += (0.42 - P[k + 'Curl']) * off; P[k + 'Pitch'] *= 1 - off; P[k + 'Roll'] *= 1 - off; }
      P.lean = P.lean * (1 - off) + g.lean * off;
      P.headYaw = P.headYaw * (1 - Math.max(off, turned)) + g.headYaw; P.headPitch = P.headPitch * (1 - off) + (0.06 + g.down) * off; P.headRoll *= 1 - off;
      this.chairAt = g.chair;
      if (!W.started) { W.started = true; this.cur = this.clonePose(P); this.vel = {}; this.trans = {}; this.prevT = {}; }
      { const f = plan.fade || (o ? [0.88, 1] : [0, 0.12]); this.setFade(o ? 1 - easeIO(seg(u, ...f)) : easeIO(seg(u, ...f))); }
      if (u >= 1) { this.walk = null; this.setFade(o ? 0 : 1); W.done?.(); }
    }
    // 동작이 바뀌는 순간(시작·중단·전환) 목표 위치가 뚝 바뀌면, 이전 목표에서 0.35초에 걸쳐 이어 감
    // → 손이 순간이동하지 않고, 이동 중엔 살짝 들어 올려 카드·칩 위를 넘어감
    const sig = (os ? os.name + (os.extra === undefined ? '' : '*') : '') + (H.tap ? 't' : '') + (H.shuffle ? 's' : '') + (H.peek ? 'p' : '') + (H.board ? 'b' : '');
    this.trans ||= {}; this.prevT ||= {};
    for (const k of ['rH', 'lH']) {
      const raw = P[k].clone(), prev = this.prevT[k];
      if (prev && sig !== this.prevSig && prev.distanceTo(raw) > 0.03 && !(os && os.name === 'path')) {
        this.trans[k] = { from: (this.trans[k]?.cur || prev).clone(), t: 0 };
      }
      const T = this.trans[k];
      if (T) {
        T.t += dt;
        const x = Math.min(1, T.t / 0.35), w = x * x * (3 - 2 * x);
        const d = T.from.distanceTo(raw);
        P[k] = T.from.clone().lerp(raw, w); P[k].y += Math.sin(w * Math.PI) * Math.min(0.04, d * 0.3);
        T.cur = P[k].clone();
        if (x >= 1) this.trans[k] = null;
      }
      this.prevT[k] = raw;
    }
    this.prevSig = sig;
    // 1인칭 시점: 몸 동작 때문에 카메라가 하늘로 튀지 않게 (마실 때는 고개를 젖힘)
    if (this.isSelf) P.headPitch = Math.max(P.headPitch, osName === 'drink' ? 0.0 : osName === 'wipe' ? 0.3 : 0.3 + this.look.pitch);
    if (this.dealer && !this.walk) { P.eyeYaw += Math.max(-0.42, Math.min(0.42, (P.headYaw - this.cur.headYaw) * 0.9)); P.eyePitch += Math.max(-0.2, Math.min(0.25, (P.headPitch - this.cur.headPitch) * 0.7)); } // 눈이 먼저 가고 고개가 따라감
    // 부드럽게 따라가기
    const C = this.cur;
    // 목표를 용수철처럼(임계 감쇠) 따라감: 움직이기 시작할 때 속도가 0에서 부드럽게 붙음
    // (예전: 남은 거리의 14%씩 따라가서, 목표가 바뀐 첫 프레임이 가장 빨라 고개·손이 툭툭 출발했음. 다 따라가는 데 걸리는 시간은 같음)
    const w = os && (os.name === 'punish' || os.name === 'throw') ? 60 : 18; // 내려치기·던지기는 빠르게 따라감
    // 1인칭 던지기: 팔만 빠르게, 몸·고개(=내 화면)는 평소 속도로 (화면이 휙 튀지 않게)
    const wB = this.isSelf && osName === 'throw' ? 18 : w, V = this.vel ||= {};
    const spring = (k, x, p, w) => { const e = Math.exp(-w * dt), d = x - p, j = ((V[k] || 0) + w * d) * dt; V[k] = ((V[k] || 0) - w * j) * e; return p + (d + j) * e; };
    for (const k of Object.keys(P)) {
      if (k === 'rH' || k === 'lH') C[k].set(spring(k + 'x', C[k].x, P[k].x, w), spring(k + 'y', C[k].y, P[k].y, w), spring(k + 'z', C[k].z, P[k].z, w));
      else if (k === 'cardHide' || k === 'cardPush' || k === 'cardLift' || k === 'peekV' || k === 'mugHeld' || k.startsWith('walk') || k.endsWith('Tip') || k.endsWith('Grab') || k.endsWith('Pose')) C[k] = P[k]; // 걷기: 계획(gait.js)이 이미 부드러우므로 그대로
      else C[k] = spring(k, C[k], P[k], k === 'lean' || k === 'side' || k.startsWith('head') ? (this.dealer ? 8.5 : wB) : w); // 딜러 고개는 눈보다 천천히 돌아감 (예전엔 차례가 바뀌면 고개가 한 프레임에 17° 돌았음)
    }
    this.apply(C, t, dt);
  }

  // 팔 길이: 0 긴 팔(남자 아바타 0.58m) ~ 1 짧은 팔(여자 아바타 0.52m)
  shortArm() { const L = this.body?.len; return L ? Math.min(1, Math.max(0, (0.584 - L.ua - L.fa) / 0.067)) : 0; }
  // 손끝을 tip(자리 기준)에 가져다 댐. w: 0 원래 자세 ~ 1 완전히 닿음. to·m: 다른 손 모양(TOUCH 이름)으로 m 만큼 섞음
  touch(P, k, name, tip, w, { roll = 0, pitch = 0, pose = name, to, m = 0 } = {}) {
    const T = TOUCH[name], U = to && m > 0 ? TOUCH[to] : T, sg = k === 'r' ? 1 : -1, mix = (a, b) => a + (b - a) * (U === T ? 0 : m), o = i => mix(T.o[i], U.o[i]), r = i => mix(T.w[i], U.w[i]);
    const E = v3(tip.x + o(0) * sg, tip.y + o(1), tip.z + o(2)), H = P[k + 'H'].clone().lerp(E, w), rest = P[k + 'Pose'], ps = U === T ? pose : [pose, to, m];
    P.lean += 0.12 * this.shortArm() * w; // 팔이 짧은 몸은 그만큼 더 숙여 팔꿈치가 굽은 채 닿음
    P[k + 'H'] = H;
    P[k + 'Pitch'] += (r(0) + pitch - P[k + 'Pitch']) * w; P[k + 'Roll'] += (r(1) * sg + roll - P[k + 'Roll']) * w; P[k + 'Fwd'] += (r(2) - P[k + 'Fwd']) * w;
    // 쉬는 손 모양에서 바로 이어 바뀜 (모양을 한 번 풀었다가 다시 잡으면 손가락이 한 프레임에 13° 튐)
    if (rest) { P[k + 'Pose'] = [rest, ps, easeS(w * 1.3)]; P[k + 'PoseW'] ??= 1; } else { P[k + 'Pose'] = ps; P[k + 'PoseW'] = easeS(w * 1.6); }
    if (this.body) { // 아직 덜 간 만큼은 손끝 자리도 같이 덜 감 (안 그러면 끝에서 손이 확 빨라짐)
      const q = tip.clone().add(H).sub(E); if (this.dealer) q.add(this.basePos || this.root.position);
      P[k + 'Tip'] = { p: q, w: easeS(w / 0.85), f: T.f, g: U.f, m: U === T ? 0 : m };
    }
  }
  // 왼손이 잔을 쥐고 잔(pos 바닥 자리, q 기울기)을 따라 움직임. 잔 바깥쪽에서 다가가 0.46초에 감싸 쥐고 off 초에 놓음
  holdMug(P, T, pos, q, off, dur) {
    const yw = (this.mugYaw || 0) * (1 - easeS((pos.y - (this.mugPos || SEAT.mug).y) / 0.17)); if (yw) q = q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), yw)); // 레일이 굽은 자리: 놓인 잔은 그만큼 돌려 쥐고, 들면서 똑바로
    const g = mugHand(pos, q), w = ease5(T / 0.44) * (1 - ease5((T - off - 0.17) / (dur - off - 0.20))), near = easeS((T - 0.41) / 0.16) * (1 - easeS((T - off) / 0.14)), side = easeS((T - 0.46) / 0.18) * (1 - easeS((T - off) / 0.14)), hop = T < 1 ? Math.sin(Math.PI * Math.pow(w, 0.8)) : Math.sin(Math.PI * Math.pow(seg(T, off + 0.10, dur), 0.55));
    g.p.add(v3(0.080, 0.038, 0).multiplyScalar(1 - side).add(v3(0.035, 0.115, -0.085).multiplyScalar(hop / Math.max(0.3, w))).applyAxisAngle(v3(0, 1, 0), this.mugYaw || 0)); // 잔을 치지 않게 바깥으로 돌아감
    P.lGrab = { p: g.p, q: g.q, w }; P.lPose = [P.lPose || 'restL', 'mug', near]; P.lPoseW ??= 1;
    if (!this.body) P.lGrip = near;
    P.mugHeld = T > 0.62 && T < off ? 1 : 0;
    const far = easeS(T / 0.3) * (1 - easeS((T - off - 0.12) / 0.4)) * (1 - easeS((pos.y - (this.mugPos || SEAT.mug).y) / 0.14)); P.lean += 0.13 * far; P.side += 0.17 * far; // 잔은 왼쪽 옆이라 몸을 그쪽으로 조금 기울여 손을 뻗음
  }
  // 딜러: 손 일정표(handtrack.js)대로 두 손을 움직이고, 뻗는 만큼 몸·고개가 따라감
  applyTrack(P, clock) {
    const base = this.basePos || this.root.position; let lean = 0, side = 0, hw = 0, hy = 0;
    for (const k of ['r', 'l']) {
      const q = this.track.at(k, clock); if (!q) continue;
      const p = q.p.clone().sub(base), A = q.a, B = q.b, L = (n, d = 0) => (A[n] ?? d) + ((B[n] ?? d) - (A[n] ?? d)) * q.m;
      if (q.w < 1) p.y += 0.04 * Math.sin(Math.PI * q.w);
      this.touch(P, k, A.pose || 'press', p, q.w, { roll: L('roll'), pitch: L('pitch'), to: B.pose || 'press', m: q.m });
      const sg = k === 'r' ? 1 : -1, far = p.x * sg; // 자기 쪽이 -, 반대쪽이 +
      lean = Math.max(lean, Math.min(0.5, Math.max(0, p.z - 0.40 + 0.35 * Math.max(0, Math.abs(p.x) - 0.25)) * 1.05) * q.w);
      side += (Math.max(0, p.x - (k === 'r' ? 0.05 : 0.3)) - Math.max(0, -p.x - (k === 'r' ? 0.3 : 0.05))) * 0.7 * q.w;
      const lk = Math.atan2(p.x, Math.max(0.2, p.z)) * 0.6, w = q.w * (k === 'r' ? 1 : 0.6); if (w > hw) { hw = w; hy = L('look', lk); }
    }
    P.lean += lean; P.side = Math.max(-0.3, Math.min(0.3, side));
    if (hw > 0) { P.headYaw += (hy - P.headYaw) * hw * 0.8; P.headPitch += (0.30 - 0.85 * lean - P.headPitch) * hw * 0.8; P.eyePitch += 0.16 * hw; } // 얼굴은 들고 눈으로 손을 봄 (예전엔 숙인 만큼 고개까지 떨어져 얼굴이 안 보였음)
  }

  // 딜러가 덱을 섞는 동안: 두 손끝을 카드 뭉치와 같은 계산(world.shufHands)에 맞춤
  applyHandFn(P, dt) {
    const F = this.handFn; F.t += dt; if (F.t >= F.end) { this.handFn = null; return; }
    const q = F.fn(F.t);
    for (const k of ['r', 'l']) { const h = q[k]; if (!h || h.w <= 0) continue; const p = h.p; if (h.w < 1) p.y += 0.035 * Math.sin(Math.PI * h.w); this.touch(P, k, h.pose, p, h.w, { roll: h.roll || 0, to: h.to, m: h.m || 0 }); }
    P.lean += q.lean; P.elbowOut = q.elbowOut; P.headPitch += (0.30 - q.lean * 0.6 - P.headPitch) * Math.min(1, q.lean * 4.5); P.headYaw *= 1 - Math.min(1, q.lean * 4.5); P.eyePitch += 0.18 * Math.min(1, q.lean * 5);
  }

  applyOneShot(os, u, P, t) {
    const S = SEAT, uh = os.name === 'pushin' ? os.extra?.hand || 'l' : os.name === 'path' ? (os.extra?.fn ? 'rl' : (os.extra?.r ? 'r' : '') + (os.extra?.l ? 'l' : '')) : HAND_USE[os.name] || '';
    const tch = this.body && TOUCHING.has(os.name); // 손끝을 대는 동작은 쉬는 모양에서 이어서 바뀜 (touch)
    if (uh.includes('r') && !tch) P.rPose = null; if (uh.includes('l') && !tch) P.lPose = null; // 이 동작이 쓰는 손은 쉬는 모양을 풂
    const restR = P.rH.clone(), restL = P.lH.clone();
    const stackTop = (this.stackPos || S.stack).clone().add(v3(0.0, 0.07, -0.05));
    switch (os.name) {
      case 'check': {
        // 카드 옆 펠트를 손끝으로 톡톡 두 번 (손목만 까딱, 소리는 0.36·0.56초) → 레일 위로
        const T = os.t, w = ease5(T / 0.3) * (1 - ease5((T - 0.68) / 0.56)), hit = t0 => Math.exp(-(((T - t0) / 0.052) ** 2)), up = 1 - Math.max(hit(0.36), hit(0.56), easeS((T - 0.5) / 0.06) * (1 - easeS((T - 0.62) / 0.1)));
        P.rH.y += 0.03 * Math.sin(Math.PI * seg(T, 0, 0.3));
        this.touch(P, 'r', 'press', v3(-0.135, TABLE_Y + 0.0100 + 0.042 * up, (os.extra?.z ?? 0.605) - 0.012 * up), w, { pitch: -0.16 * up });
        P.lean += 0.07 * easeIO(seg(T, 0.05, 0.36)) * (1 - easeIO(seg(T, 0.6, 1.2))); if (!this.isSelf) P.headPitch += 0.05 * hit(0.36) + 0.04 * hit(0.56);
        break;
      }
      // 칩 밀기: 손끝을 칩 뒤 펠트에 세워 대고 → 펠트에 붙여 한 번에 밀고 → 밀던 힘으로 미끄러지게 놓음
      // extra: { from 칩 더미 자리, to 놓을 자리, r 더미 뒤쪽 반지름, hw 두 손 사이 반너비(올인) } (자리 기준, world.applyState 가 정함)
      case 'call':
      case 'raise':
      case 'allin':
      case 'pushin': {
        const ex = os.extra || {}, two = os.name === 'allin', big = os.name !== 'call' && os.name !== 'pushin', [g0, g1, g2] = BET[os.name], T = os.t;
        const from = ex.from || (this.stackPos || S.stack).clone().add(v3(-0.04, 0, 0.07)), to = ex.to || v3(0.02, TABLE_Y, 0.79), r = ex.r ?? 0.03, dir = to.clone().sub(from).setY(0).normalize();
        const cards = ex.kind === 'cards', k1 = ex.hand || 'l';
        const c = lerpV(from, to, pushK((T - g1) / (g2 - g1))), o = Math.max(0, T - g2);
        c.addScaledVector(dir, 0.05 * (1 - Math.exp(-o / 0.05))); // 놓은 뒤 손이 조금 더 나가다 멈춤
        const out = os.dur - 0.06, w = ease5(T / g0) * (1 - ease5((T - g2 - 0.05) / (out - g2 - 0.05))), hop = Math.sin(Math.PI * seg(T, 0, g0)), y = TIP_Y + 0.05 * easeIO(seg(o, 0, 0.25)) + 0.02 * (1 - easeS((T - g0 * 0.8) / (g0 * 0.2)));
        const side = v3(dir.z, 0, -dir.x); // 미는 쪽을 볼 때 왼쪽
        for (const k of two ? ['l', 'r'] : [k1]) {
          const tip = cards ? c.clone().setY(TABLE_Y + 0.0100 + (y - TIP_Y)) : c.clone().addScaledVector(dir, -r + (two ? 0.012 : 0.034)).setY(y); // 손가락 앞면이 칩에 닿는 거리
          if (two) tip.addScaledVector(side, k === 'l' ? Math.max(0.005, (ex.hw ?? 0.05) - 0.04) : -(ex.hw ?? 0.05) - 0.01); // 왼손은 맥주잔에서 떨어지게 안쪽으로
          P[k + 'H'].y += (k === 'l' ? 0.05 : 0.035) * hop; // 갈 때 맥주잔·카드 위로 넘어감
          this.touch(P, k, cards ? 'press' : 'push', tip, w, { roll: two ? (k === 'l' ? 0.1 : -0.35) : 0 });
        }
        const p = easeIO(seg(T, g1 - 0.1, g2)), back = easeIO(seg(T, g2 + 0.1, out));
        P.push = p * (1 - back);
        P.lean += ((os.name === 'pushin' && !cards ? 0.2 : 0.06) * easeIO(seg(T, 0.02, g0)) + (two ? 0.2 : big ? 0.13 : 0.08) * p) * (1 - back);
        if (big && !this.isSelf) P.headPitch -= (two ? 0.16 : 0.12) * Math.sin(Math.PI * seg(T, g2 - 0.05, os.dur)); // 밀고 나서 상대를 봄
        break;
      }
      case 'fold': {
        // 손끝으로 카드를 눌러 → 앞으로 휙 밀어 놓음 (카드는 손끝을 따라가다 놓는 순간의 빠르기로 미끄러짐, world.playAction)
        const T = os.t, w = ease5(T / FOLD.grab) * (1 - ease5((T - 0.84) / 0.56)), p = seg(T, FOLD.push - 0.05, FOLD.let), back = easeIO(seg(T, 0.95, 1.5));
        P.rH.y += 0.03 * Math.sin(Math.PI * seg(T, 0, FOLD.grab)); // 레일을 넘어갈 때 살짝 듦
        this.touch(P, 'r', 'press', foldTip(T), w);
        P.lean = P.lean + 0.10 * easeIO(seg(T, 0.1, 0.5)) * (1 - back) + 0.06 * p * (1 - back) - 0.05 * Math.sin(Math.PI * seg(T, 1.0, 1.5));
        P.headYaw += 0.12 * Math.sin(Math.PI * seg(T, 0.95, 1.5)); // 놓고 나서 딴 데를 봄
        break;
      }
      case 'show': {
        // 쇼다운: 카드 옆을 집어 들며 손목을 바깥으로 돌려 뒤집고 앞에 내려놓음
        const T = os.t, ex = os.extra || {}, w = ease5(T / SHOW.grab) * (1 - ease5((T - 1.08) / 0.55)), f = showFlip(T) * (1 - easeS((T - 1.02) / 0.62));
        P.rH.y += 0.03 * Math.sin(Math.PI * seg(T, 0, SHOW.grab));
        this.touch(P, 'r', 'pinch', showTip(T, ex.x || 0), w, { roll: -2.25 * f });
        P.lean = P.lean + 0.14 * easeIO(seg(T, 0.1, 0.6)) * (1 - easeIO(seg(T, 1.05, 1.6)));
        break;
      }
      case 'win': {
        // 만세: 두 주먹을 번쩍 들고 두 번 흔든 뒤 내림. 가슴을 펴고 팔꿈치는 조금 굽은 채로
        const T = os.t, a = ease5(T / 0.5), c = ease5((T - 1.65) / 0.7), k = a * (1 - c), pump = Math.sin(seg(T, 0.45, 1.65) * Math.PI * 4) * 0.055 * Math.sin(Math.PI * seg(T, 0.4, 1.7));
        for (const q of ['r', 'l']) {
          const m = q === 'r' ? -1 : 1, up = v3(m * 0.34, 1.40 + pump * (q === 'r' ? 1 : 0.85), 0.10), arc = Math.sin(Math.PI * k) * (1 - Math.abs(2 * k - 1) * 0.2);
          P[q + 'Grab'] = { p: up.add(v3(m * 0.05 * arc, 0, 0.09 * arc)), q: handQ([m * 0.12, 0.98, 0.10], [m * 0.55, 0, -0.83]), w: k }; P[q + 'Pose'] = [P[q + 'Pose'] || 'palm', 'fist', easeS(k * 1.6)]; P[q + 'PoseW'] ??= 1; if (!this.body) { P[q + 'Curl'] = 0.4 + 0.6 * k; P[q + 'Fist'] = k; }
        }
        P.lean = P.lean * (1 - k) + (-0.02 - 0.6 * pump) * k; if (!this.isSelf) P.headPitch -= (0.26 + pump) * k;
        break;
      }
      case 'path': {
        const ex = os.extra;
        // 시작점은 '지금 손이 있는 곳' (이전 동작에서 이어서 움직이고, 순간이동하지 않게)
        os.start ||= { r: this.cur.rH.clone(), l: this.cur.lH.clone() };
        for (const k of ['r', 'l']) {
          const pts = ex[k]; if (!pts) continue;
          const all = [os.start[k], ...pts, k === 'r' ? restR : restL];
          const n = all.length - 1, f = u * n, i = Math.min(n - 1, Math.floor(f));
          P[k + 'H'] = lerpV(all[i], all[i + 1], easeIO(f - i));
          if (ex.shift) { const e = Math.sin(Math.min(1, u * 1.15) * Math.PI) ** 0.5; P.shiftX = ex.shift * e; P[k + 'H'].x -= P.shiftX; } // 몸을 옆으로 옮긴 만큼 (경로는 원래 자리 기준)
          P[k + 'Curl'] = ex.curl ?? 0.3;
          if (this.dealer) P.elbowOut = 0.25 * Math.sin(Math.PI * Math.min(1, u)); // 카드를 밀어 줄 때 팔꿈치가 살짝 나갔다 들어옴
          if (ex.roll) P[k + 'Roll'] = ex.roll * (k === 'r' ? -1 : 1) * (ex.rollIn ? Math.sin(Math.min(1, u * 1.25) * Math.PI) : 1); // rollIn: 뻗는 동안만 손목을 돌렸다가 돌아올 땐 원래대로
        }
        if (ex.snap) P.rPitch += ex.snap * Math.sin(seg(u, 0.45, 0.75) * Math.PI); // 카드를 놓는 순간 손목 스냅
        // 카드를 쥔 동안: 손가락을 모아 굽히고 엄지를 마주 대어 카드 뒤 끝을 집음 (예전엔 손가락을 쫙 편 채 카드가 손가락 밑에 떠 있었음)
        if (ex.grip) P.rGrip = ex.grip * easeIO(seg(u, 0.22, 0.4)) * (1 - easeIO(seg(u, 0.64, 0.74)));
        P.lean += (ex.lean ?? 0.25) * Math.sin(u * Math.PI);
        if (ex.look) P.headPitch += ex.look * Math.sin(u * Math.PI);
        break;
      }
      case 'fist': { // 주먹 불끈: 주먹을 들었다가 팔꿈치를 당기며 두 번 힘을 줌
        const T = os.t, k = ease5(T / 0.5) * (1 - ease5((T - 1.05) / 0.52)), pull = t0 => { const x = (T - t0) / 0.3; return x > 0 && x < 1 ? Math.sin(Math.PI * Math.pow(x, 0.7)) : 0; }, j = Math.max(pull(0.42), pull(0.74) * 0.8);
        P.rGrab = { p: v3(-0.23, 1.10 - 0.12 * j, 0.25 - 0.05 * j).add(v3(-0.03, 0, 0.07).multiplyScalar(Math.sin(Math.PI * k))), q: handQ([0.18, 0.86, 0.40], [-0.50, -0.22, 0.84]), w: k }; P.rPose = [P.rPose || 'restR', 'fist', easeS(k * 1.6)]; P.rPoseW ??= 1; if (!this.body) { P.rCurl = 0.4 + 0.6 * k; P.rFist = k; }
        P.lean += (0.05 + 0.07 * j) * k; P.headPitch += (-0.12 + 0.12 * j) * k; P.side = -0.04 * k;
        break;
      }
      case 'clap': {
        // 박수: 손바닥끼리 마주 보고, 소리가 나는 순간(0.571초부터 0.286초마다 다섯 번)에 손바닥이 닿음
        const T = os.t, k = ease5(T / 0.42) * (1 - ease5((T - 1.74) / 0.5)), out = ease5((T - 1.72) / 0.28), gap = 0.017 + 0.062 * Math.abs(Math.sin(Math.PI * T / 0.28571)) * (1 - out) + 0.10 * (1 - ease5(T / 0.5)) + 0.08 * out, bob = 0.010 * Math.cos(Math.PI * 2 * T / 0.28571);
        for (const q of ['r', 'l']) {
          const m = q === 'r' ? -1 : 1, Q = handQ([-m * 0.28, q === 'r' ? 0.62 : 0.40, 0.75], [m, 0.12, 0.35]), c = v3(m * gap, 1.0 + bob, 0.36);
          P[q + 'Grab'] = { p: byPalm(c, Q).add(v3(m * 0.03, 0.02, 0).multiplyScalar(Math.sin(Math.PI * k))), q: Q, w: k }; P[q + 'Pose'] = [P[q + 'Pose'] || 'palm', 'palm', easeS(k * 1.3)]; P[q + 'PoseW'] ??= 1;
        }
        P.lean += -0.03 * k; P.headPitch += (-0.12 + 0.02 * Math.cos(Math.PI * 2 * T / 0.5714)) * k;
        break;
      }
      case 'slap': { // 테이블 탕: 손을 들었다가 손바닥으로 내려침 (0.48초에 닿음)
        const T = os.t, w = ease5(T / 0.28) * (1 - ease5((T - 0.74) / 0.44)), up = easeS(T / 0.30), f = Math.pow(seg(T, 0.31, 0.48), 2), h = 0.29 * up * (1 - f), hit = T > 0.48 ? Math.exp(-(T - 0.48) * 7) : 0;
        P.rH.y += 0.09 * Math.sin(Math.PI * seg(T, 0.74, 1.18)); this.touch(P, 'r', 'flat', v3(-0.115, TABLE_Y + 0.0085 + h, 0.625 - 0.1 * up * (1 - f)), w, { pitch: -0.45 * up * (1 - f), pose: 'palm' });
        P.lean += (0.05 * up - 0.1 * up * (1 - f) + 0.12 * f) * w; if (!this.isSelf) P.headPitch += (-0.08 * up * (1 - f) + 0.16 * f) * w + 0.05 * hit;
        break;
      }
      case 'cool': { // 덤덤하게: 등을 기대며 턱을 살짝 들고, 천천히 한 번 끄덕
        const T = os.t, k = ease5(T / 0.6) * (1 - ease5((T - 1.2) / 0.6)), hk = this.isSelf ? 0.4 : 1, n = Math.sin(Math.PI * seg(T, 0.55, 1.15));
        P.lean -= 0.24 * k; P.headPitch += (-0.13 * k + 0.24 * n) * hk; P.headYaw += 0.14 * k * hk; P.headRoll += 0.09 * k * hk; P.rH.z -= 0.02 * k; P.lH.z -= 0.02 * k;
        break;
      }
      case 'rake': { // 두 손으로 칩 더미 뒤를 감싸 자기 앞으로 끌어옴. extra: { from, to, r 더미 앞쪽 반지름, wl·wr 왼쪽·오른쪽 너비 }
        const ex = os.extra || {}, [g0, g1, g2] = BET.rake, T = os.t, sp = this.stackPos || S.stack;
        const from = ex.from || v3(0.05, TABLE_Y, 0.7), to = ex.to || v3(sp.x * 0.55, TABLE_Y, 0.6), r = ex.r ?? 0.05, hxl = Math.max(0.03, (ex.wl ?? 0.05) * 0.8), hxr = Math.max(0.03, (ex.wr ?? 0.05) * 0.8);
        const c = lerpV(from, to, easeIO(seg(T, g1, g2))), w = ease5(T / g0) * (1 - ease5((T - g2 - 0.02) / 0.5)), y = TABLE_Y + 0.0135 + 0.05 * (1 - easeS((T - g0 * 0.72) / (g0 * 0.28))) + 0.03 * easeS((T - g2) / 0.2);
        for (const k of ['l', 'r']) {
          P[k + 'H'].y += 0.05 * Math.sin(Math.PI * seg(T, 0, g0));
          this.touch(P, k, 'cup', v3(c.x + (k === 'l' ? hxl : -hxr), y, c.z + r - 0.008), w);
        }
        P.lean += 0.2 * easeIO(seg(T, 0.05, g0)) * (1 - easeIO(seg(T, g1, g2 + 0.2)));
        break;
      }
      case 'throw': {
        // 쓰레기 던지기 (오른손): 손끝에 쥐고 귀 옆으로 젖혔다가 팔꿈치부터 앞으로 나가며 0.675초에 놓음 → 손이 아래로 흐르며 제자리
        const T = os.t, W = this.isSelf ? v3(-0.36, 1.10, 0.0) : v3(-0.31, 1.22, 0.02), r0 = P.rH.clone().add(v3(0, 0.03, -0.055));
        const p = kfP(T, [[0, r0], [0.20, v3(-0.30, 1.02, 0.20)], [0.46, W], [0.675, v3(-0.13, 1.27, 0.42)], [0.84, v3(0.0, 1.02, 0.46)], [1.44, r0]]);
        const q = kfQ(T, [[0, handQ([0.1, -0.1, 1], [0, 1, 0.1])], [0.42, handQ([0.1, 0.75, -0.55], [-0.35, -0.5, -0.75])], [0.50, handQ([0.1, 0.8, -0.4], [-0.3, -0.35, -0.85])], [0.70, handQ([0.15, 0.55, 0.8], [-0.1, 0.8, -0.5])], [0.90, handQ([0.25, -0.45, 0.85], [0.05, 0.9, 0.45])], [1.44, handQ([0.1, -0.1, 1], [0, 1, 0.1])]]);
        const w = ease5(T / 0.16) * (1 - ease5((T - 1.0) / 0.44)), hold = easeS(T / 0.14) * (1 - easeS((T - 0.655) / 0.07));
        P.rGrab = { p, q, w }; P.rPose = [[P.rPose || 'restR', 'palm', easeS((T - 0.64) / 0.08) * (1 - easeS((T - 0.95) / 0.4))], 'ball', hold]; P.rPoseW ??= 1;
        const wd = easeIO(seg(T, 0.12, 0.46)) * (1 - easeIO(seg(T, 0.5, 0.68))), fw = easeIO(seg(T, 0.5, 0.72)) * (1 - easeIO(seg(T, 0.85, 1.4)));
        P.lean += -0.08 * wd + 0.16 * fw; P.twist = (-0.28 * wd + 0.22 * fw) * (this.isSelf ? 0.3 : 1); P.headPitch -= 0.05 * fw;
        break;
      }
      case 'punish': {
        // 배드비트 응징: 일어나 테이블 위로 몸을 숙이고 → 왼손으로 딜러 손목을 잡고 → 무기를 크게 치켜들어 한 번 힘껏 내려찍음 → 놓고 다시 앉음
        const E = os.extra || {}, M0 = E.M || v3(0, TABLE_Y, 0.9), S0 = E.S || M0, L = E.len || 0.35, T = os.t;
        const st = easeIO(seg(T, 0, 0.8)) * (1 - easeIO(seg(T, 3.9, 4.9)));
        const reach = easeIO(seg(T, 0.8, 1.4)) * (1 - easeIO(seg(T, 3.3, 3.8)));
        const raise = easeIO(seg(T, 1.0, 1.95)) * (1 - easeIO(seg(T, 3.3, 3.9)));
        // 한 번: 2.05~2.33 내려찍음(가속) → 2.33~2.9 찍은 채 누름 → 2.9~3.3 들어 올림
        // (예전 0.2초·제곱 가속은 찍기 직전 한 프레임에 손이 100° 넘게 돌아 순간이동처럼 보였음)
        const strikeW = T < 2.05 ? 0 : T < 2.33 ? Math.pow((T - 2.05) / 0.28, 1.6) : T < 2.9 ? 1 : 1 - easeIO(seg(T, 2.9, 3.3)), strike = T < 2.33 ? strikeW : 1; // 찍은 뒤엔 다시 치켜들지 않고 바로 허리춤으로 거둠 (예전: 도로 머리 위로 올렸다가 어깨를 스치며 내려와 팔이 한 프레임에 뒤집혔음)
        const wind = easeIO(seg(T, 1.5, 2.05)) * (1 - strike); // 찍기 직전 더 크게 젖힘
        // 멀리 있는 손을 잡을수록 더 깊이 숙임
        const far = Math.max(0, Math.min(0.6, (Math.hypot(M0.x, M0.z) - 0.5) * 1.2));
        P.stand = st; P.fwd = 0.22 * st; P.lean = 0.25 + (0.45 + far) * reach - 0.2 * wind + 0.15 * strikeW; // fwd: 골반이 레일 바깥에 머물게 (더 나오면 다리가 레일·앞판을 뚫음)
        // M은 자리 기준 좌표 → 일어서며 앞으로 나온 root 기준으로 바꿔야 손이 정확히 그 자리에 닿음
        const off = v3(0, 0.38 * st, 0.22 * st), PL = this.punishLive, M = (PL ? PL.M : M0).clone().sub(off), S = (PL ? PL.S : S0).clone().sub(off);
        // 일어서는 동안: 왼손은 레일을 짚고, 오른손은 허리춤으로 가 무기를 꺼냄 (예전: 두 손이 허공에 앞으로나란히 떠 있었음)
        const hk = easeIO(seg(T, 0.12, 0.85)) * (1 - easeIO(seg(T, 4.1, 4.8))), restL = P.lH.clone().sub(off), restR = lerpV(P.rH.clone().sub(off), v3(-0.31, 0.66, -0.06), hk);
        P.lean += 0.34 * st * (1 - reach) * (1 - raise * 0.5);
        P.lH = lerpV(restL, M.clone().add(v3(0, 0.035, 0)), reach); P.lCurl = 0.3 + 0.6 * reach; P.lGrip = reach; P.lRoll = 0.4; P.lPitch = 0.2;
        const hi = v3(-0.14, TABLE_Y + 0.66 + L * 0.35 + 0.12 * wind, Math.max(0.3, M.z * 0.45) - 0.12 * wind);
        // 찍는 자세를 거꾸로 풂: 찍는 순간 어깨 Sh1, 손(어깨에서 r), 손잡이(팔에서 ph만큼 뒤쪽으로 꺾인 방향, 손~머리 Lh)가
        // 무기 머리를 딜러 손등 위에 정확히 놓도록 r·팔 방향·ph를 고름 (팔은 너무 펴지도 접히지도 않게, 손목은 적당히 꺾이게)
        // 예전엔 손 자리를 무기 길이로 대충 정하고 손잡이 방향을 따로 정해, 찍는 순간 머리가 딜러 손 위 70cm 허공에 떠 있었음
        // 긴 오함마는 머리 쪽으로 짧게 잡음(choke) — 한 손으로 딜러 손목을 잡은 채로는 0.8m 자루를 끝까지 잡고 찍을 수 없음
        const Lh = Math.min(L - 0.045, 0.42), hw = E.weapon === 'sledge' ? 0.06 : E.weapon === 'dagger' ? 0 : 0.02;
        // 찍는 순간의 몸 기울기도 함께 고름: 너무 깊이 숙이면 어깨가 찍는 자리 바로 위·옆에 붙어 무기를 휘두를 공간이 없고(머리가 허공이나 테이블 속),
        // 너무 세우면 왼손이 딜러 손목에 못 닿음 → 둘을 함께 따져 가장 나은 기울기를 고르고, 젖히는(wind) 동안 그 기울기로 몸을 세움
        const solveAt = (ln) => {
          const Sh1 = v3(-0.205, 0.52 + 0.44 * Math.cos(ln), -0.08 + 0.44 * Math.sin(ln));
          const Dy = S.y + 0.025 + hw - Sh1.y, Dz = S.z - Sh1.z, dD = Math.hypot(Dy, Dz), dx = S.x - 0.03 - Sh1.x;
          const rMax = Math.sqrt(Math.max(0.05, 0.58 * 0.58 - dx * dx)), rMin = 0.3;
          const dL = Math.hypot(M.x - 0.205, M.y + 0.035 - Sh1.y, M.z - Sh1.z); // 왼어깨 → 잡는 손목
          let best = null;
          for (let ph = -1.4; ph <= -0.6 + 1e-6; ph += 0.05) { // -0.6보다 팔 쪽으로 붙으면 손목 한계(limitWrist)에 걸려 무기가 들림
            const sn = Math.sin(ph), cs = Math.cos(ph), disc = dD * dD - Lh * Lh * sn * sn;
            if (disc < 0) continue;
            let r = -Lh * cs + Math.sqrt(disc), bad = 0;
            if (r > rMax) { bad = r - rMax; r = rMax; } else if (r < rMin) { bad = rMin - r; r = rMin; }
            const al = Math.atan2(Dz, Dy) - Math.atan2(Lh * sn, r + Lh * cs), hy = Sh1.y + r * Math.cos(al);
            bad += Math.max(0, S.y + 0.05 - hy); // 주먹이 테이블을 뚫지 않게
            const cost = bad * 10 + Math.max(0, dL - 0.6) * 4 + Math.abs(ph + 0.8) * 0.1 + Math.abs(r - 0.46) * 1.5; // r≈0.46: 팔꿈치가 100°쯤 굽은 망치질 자세
            if (!best || cost < best.cost) best = { ph, r, al, cost, Sh1, ln };
          }
          return best;
        };
        // 딜러 손이 끌려온 뒤(T≥1.7)엔 기울기를 고정 — 매 프레임 고르면 몸이 0.05rad씩 튈 수 있음
        if (T < 1.0) this._punLean = null;
        let sol = null;
        if (this._punLean != null) sol = solveAt(this._punLean);
        else for (let ln = 0.35; ln <= 1.45 + 1e-6; ln += 0.05) { const b = solveAt(ln); if (b && (!sol || b.cost < sol.cost)) sol = b; }
        if (sol && T >= 1.7 && this._punLean == null) this._punLean = sol.ln;
        if (!sol) sol = solveAt(0.25 + (0.45 + far)) || { ph: -0.8, r: 0.4, al: 2.4, Sh1: v3(-0.205, 0.7, 0.3), ln: 0.25 + (0.45 + far) };
        const alpha = sol.al, Sh1 = sol.Sh1, lean1 = sol.ln;
        const hit = v3(S.x - 0.03, Sh1.y + sol.r * Math.cos(alpha), Sh1.z + sol.r * Math.sin(alpha));
        const kS = easeIO(seg(T, 1.45, 2.05)) * (1 - easeIO(seg(T, 2.95, 3.7)));
        P.lean = P.lean * (1 - kS) + lean1 * kS;
        P.rH = lerpV(restR, hi, T < 2.05 ? raise : 1);
        P.rH.add(v3(-0.12, 0, 0.20).multiplyScalar(Math.sin(raise * Math.PI) * (1 - strike))); // 치켜들 때 손을 몸 앞·바깥으로 크게 돌려 올림 (어깨 앞을 스치며 팔꿈치가 끝까지 접히지 않게)
        // 내려찍기: 손이 어깨를 중심으로 앞쪽 호를 그리며 내려감 — 앞뒤 평면의 각도는 늘 앞으로 돌아가는 쪽(위 → 앞 → 아래)으로,
        // 옆(x)과 어깨에서의 거리는 고르게 바꿈. 팔 각도(armSw)는 손잡이 방향 계산에도 그대로 씀
        // 예전엔 머리 위에서 찍는 자리까지 직선으로 옮겨 팔꿈치가 120°까지 확 접혔고, 그다음엔 3D 최단 호를 써서
        // 찍는 자리가 어깨 바로 아래보다 조금 뒤면(딜러 옆 자리) 손이 반대로(머리 뒤로) 돌거나 손잡이가 한 프레임에 180° 뒤집혔음
        const ang = (v) => Math.atan2(v.z, v.y), fwdA = (x) => ((x % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const Sh = v3(-0.205, 0.52 + 0.44 * Math.cos(P.lean), -0.08 + 0.44 * Math.sin(P.lean));
        const d0 = P.rH.clone().sub(Sh), d1 = hit.clone().sub(Sh), armR = ang(d0);
        let armSw = armR;
        if (strike > 0) {
          let dA = fwdA(ang(d1) - armR); if (dA > Math.PI * 1.6) dA -= Math.PI * 2; // 이미 거의 찍는 각도면 살짝 뒤로
          armSw = armR + dA * strike;
          const p0 = Math.hypot(d0.y, d0.z), p1 = Math.hypot(d1.y, d1.z), pr = p0 + (p1 - p0) * strike;
          P.rH = Sh.clone().add(v3(d0.x + (d1.x - d0.x) * strike, Math.cos(armSw) * pr, Math.sin(armSw) * pr));
        }
        const bk = easeIO(seg(T, 2.85, 3.4)); if (bk > 0) { const chest = v3(-0.27, Sh.y - 0.26, Sh.z + 0.24), hp = easeIO(seg(T, 3.45, 4.05)); P.rH = lerpV(lerpV(P.rH, chest, bk).add(v3(-0.04, 0.10, 0).multiplyScalar(Math.sin(Math.PI * bk))), restR, hp); } // 먼저 가슴 앞으로 거두고, 몸을 세우며 허리춤으로
        { const g = T < 2 ? easeS((T - 0.62) / 0.3) : easeS(raise * 4); P.rCurl = 0.9 * g; if (this.body) { P.rPose = [P.rPose || 'restR', 'fist', 0.82 * g]; P.lPose = [P.lPose || 'restL', 'mug', reach]; } else { P.rFist = 0.86 * g; P.lFist = 0.4 * reach; } } // 무기가 손에 나타나는 순간(들기 시작) 이미 주먹을 쥠 (예전엔 손이 펴진 채 무기가 손바닥 위에 떠 있었음)
        // 무기 방향(손잡이 → 머리): 치켜들 땐 위·조금 뒤로, 내려찍을 땐 찍는 자리 쪽. 손이 이 방향으로 주먹을 쥐고(solveArm), 무기는 손을 따라 붙음(world.punish)
        // (예전엔 무기 방향을 손과 따로 정하고 손목 각도 줄은 주석 안에 들어가 꺼져 있어, 무기가 주먹을 뚫거나 손등 위에 떠 있었음)
        // 손잡이 방향은 팔(어깨→손) 방향을 기준으로 늘 팔의 뒤쪽(돌아가는 방향의 반대쪽)에 둠 — 실제 망치질처럼 머리가 손을 뒤따라옴:
        // 치켜들 땐 손잡이가 머리 뒤로 넘어가고(찍기 직전엔 더 젖힘), 팔이 앞으로 내려오며 손잡이가 위 → 앞으로 넘어와, 찍는 순간 거의 수평으로 앞을 향함.
        // 손잡이가 팔과 나란해지거나 팔 반대쪽으로 넘어가는 순간이 없어 엄지 방향이 뒤집히지 않음
        // (예전엔 머리 뒤 방향과 찍는 방향을 직선으로 섞어 무기가 옆으로 누웠다 돌아왔고, 손이 한 프레임에 70~145° 뒤집혔음)
        const armNow = armSw;
        const ph0 = -1.45 - 0.3 * wind, ph1 = sol.ph;
        const aa = armNow + ph0 + (ph1 - ph0) * strike, ryz = Math.sqrt(1 - 0.0225);
        this.gripAxis = v3(-0.15 * (1 - strike), Math.cos(aa) * ryz, Math.sin(aa) * ryz).normalize();
        P.rAxisW = T < 2.05 ? easeIO(seg(T, 0.7, 1.5)) : 1 - easeIO(seg(T, 3.0, 3.8)); // 무기를 쥐는 손 방향으로 천천히 넘어감 (예전 raise*4는 들기 시작 몇 프레임 만에 손이 40° 넘게 돌았음)
        this.punish = { raise, strike: strikeW, M: M0, L, Lh, weapon: E.weapon, st, Sr: S.clone() };
        // 고개: 몸을 얼마나 숙였든 얼굴은 앞쪽 아래(잡은 딜러 손 쪽)를 봄 — 몸 기울기를 빼서 머리의 실제 각도를 맞춤
        // (예전엔 몸 기울기에 비례해 조금만 들어, 깊이 숙이면 고개가 가슴 쪽으로 푹 떨어져 얼굴이 안 보였음)
        const look = (this.punLook ?? 0.5) + 0.15 * strikeW - 0.1 * wind; // 머리가 실제로 아래를 보는 각도 (0 = 정면)
        P.headPitch = P.headPitch * (1 - reach) + Math.max(-0.85, look - P.lean) * reach;
        P.headYaw += Math.atan2(M.x, Math.max(0.2, M.z)) * 0.5 * reach;
        if (T >= os.dur - 0.05) this.punish = null;
        break;
      }
      // 끄덕·절레: 처음과 끝의 고개 속도가 0이 되게 (예전엔 시작하자마자 최고 속도로 움직이고, 절레는 끝에서 돌던 고개가 뚝 멈춤)
      // 1인칭은 고개 = 화면이라 반쯤만 (내 화면이 크게 흔들려 어지럽지 않게)
      case 'nod': P.headPitch += 0.22 * Math.sin(u * Math.PI * 4) * (1 - u) * easeIO(seg(u, 0, 0.15)) * (this.isSelf ? 0.5 : 1); break;
      case 'shake': P.headYaw += 0.4 * Math.sin(u * Math.PI * 4) * Math.sin(u * Math.PI) * (this.isSelf ? 0.4 : 1); break;
      case 'think': {
        // 턱 괴기: 엄지와 검지로 턱을 받치고 천천히 문지름. 눈은 테이블 쪽을 이리저리
        const T = os.t, w = ease5(T / 0.62) * (1 - ease5((T - 2.58) / 0.6)), chin = this.headPoint(v3(-0.004, -0.006 + 0.006 * Math.sin(T * 5.2) * seg(T, 0.7, 1.0) * (1 - seg(T, 2.3, 2.6)), 0.150)), q = handQ([0.42, 0.86, -0.28], [-0.45, 0.30, 0.84]);
        const E = chin.clone().sub(v3(0.0, -0.035, 0.115).applyQuaternion(q));
        P.rGrab = { p: E.clone().add(v3(-0.07, 0.0, 0.07).multiplyScalar(Math.sin(Math.PI * w))), q, w }; P.rPose = [P.rPose || 'restR', 'ball', easeS(w * 1.2)]; P.rPoseW ??= 1;
        if (this.body) P.rTip = { p: chin.clone(), w: easeS((w - 0.8) / 0.2), f: 'ti' };
        P.headRoll += 0.10 * w; P.headPitch += 0.02 * w; P.headYaw += 0.12 * Math.sin(T * 1.1) * w; P.eyeYaw += 0.22 * Math.sin(T * 1.9 + 0.6) * w; P.eyePitch += 0.12 * w;
        P.lean += (0.24 - P.lean) * w; P.side = 0.05 * w;
        break;
      }
      case 'beer': {
        // 맥주 끼얹기: 잔을 잡아 들고 → 몸 쪽으로 당겼다가 → 상대(os.extra.aim, 캐릭터 기준 좌표) 쪽으로 휙 뿌림 (1.22초에 맥주가 잔을 떠남, world.splashBeer 와 맞춤) → 컵홀더에 내려놓음
        const T = os.t, m0 = (this.mugPos || S.mug).clone(), aim = os.extra?.aim || v3(0, 1.1, 1.6), lift = m0.clone().add(v3(-0.03, 0.2, 0.0));
        const d = v3(aim.x - lift.x, 0, aim.z - lift.z); if (d.lengthSq() < 1e-4) d.set(0, 0, 1); d.normalize();
        const pos = kfP(T, [[0.63, m0], [0.86, lift.clone().addScaledVector(d, -0.05)], [1.0, lift.clone().add(v3(0, 0.05, 0)).addScaledVector(d, -0.12)], [1.22, lift.clone().add(v3(-0.02, 0.10, 0)).addScaledVector(d, 0.19)], [1.38, lift.clone().add(v3(-0.02, 0.06, 0)).addScaledVector(d, 0.21)], [1.72, lift], [2.05, m0]]);
        const tilt = -0.35 * easeIO(seg(T, 0.8, 1.0)) * (1 - easeIO(seg(T, 1.0, 1.12))) + 1.3 * easeIO(seg(T, 0.98, 1.30)) * (1 - easeIO(seg(T, 1.42, 1.85)));
        this.holdMug(P, T, pos, new THREE.Quaternion().setFromAxisAngle(v3(d.z, 0, -d.x), tilt), 2.08, os.dur);
        P.mugPour = 0; const wk = easeIO(seg(T, 0.7, 1.0)) * (1 - easeIO(seg(T, 1.0, 1.2))), fk = easeIO(seg(T, 1.0, 1.25)) * (1 - easeIO(seg(T, 1.5, 2.0)));
        P.lean += -0.06 * wk + 0.14 * fk; P.twist = (0.2 * wk - 0.2 * fk) * (this.isSelf ? 0.3 : 1);
        // 고개는 맞힐 사람 쪽으로 (내 시점은 화면이 크게 돌지 않게 조금만)
        const hk = easeIO(seg(T, 0.45, 0.9)) * (1 - easeIO(seg(T, 1.75, 2.25)));
        P.headYaw += (Math.atan2(aim.x, Math.max(0.2, aim.z)) - P.headYaw) * hk * (this.isSelf ? 0.3 : 0.8);
        break;
      }
      case 'wipe': {
        // 맥주를 맞은 뒤 손바닥으로 얼굴을 훑어 닦고, 손에 묻은 것을 옆으로 털어 냄
        const T = os.t, w = ease5(T / 0.42) * (1 - ease5((T - 1.12) / 0.38)), sw = easeIO(seg(T, 0.40, 0.92)), fl = easeIO(seg(T, 0.92, 1.2));
        const q = kfQ(T, [[0, handQ([0.80, 0.58, -0.12], [-0.05, 0.22, 0.97])], [0.45, handQ([0.80, 0.58, -0.12], [-0.05, 0.22, 0.97])], [0.92, handQ([0.72, 0.66, -0.05], [-0.25, 0.25, 0.93])], [1.24, handQ([-0.2, 0.15, 0.97], [-0.55, 0.8, 0.0])], [1.5, handQ([-0.2, 0.15, 0.97], [-0.55, 0.8, 0])]]);
        const c = this.headPoint(v3(0.030 - 0.075 * sw, 0.075 - 0.055 * sw, 0.205 + 0.03 * (1 - ease5(T / 0.42)))), p = byPalm(c, q).lerp(v3(-0.33, 0.98, 0.30), fl);
        P.rGrab = { p: p.add(v3(-0.05, 0, 0.06).multiplyScalar(Math.sin(Math.PI * Math.min(1, w)) * (T < 0.5 ? 1 : 0))), q, w }; P.rPose = [P.rPose || 'restR', 'palm', easeS(w * 1.3)]; P.rPoseW ??= 1;
        const k = easeIO(seg(T, 0, 0.35)) * (1 - easeIO(seg(T, 1.0, 1.45)));
        P.headPitch += 0.12 * k; P.headYaw += (0.10 - 0.24 * sw) * k; P.lean += 0.03 * k;
        break;
      }
      case 'drink': {
        // 잔을 잡아 똑바로 들어 올린 뒤 입에 대고, 고개를 살짝 젖히며 잔을 기울여 마심 → 내려놓음. 잔 테두리가 입술에 닿게 잔 자리를 정하고 손은 잔에 붙음
        const T = os.t, m0 = (this.mugPos || S.mug).clone(), k = easeIO(seg(T, 0.76, 1.14)) * (1 - easeIO(seg(T, 1.70, 2.12))), b = easeIO(seg(T, 1.06, 1.36)) * (1 - easeIO(seg(T, 1.54, 1.86)));
        const th = -(0.12 * k + (this.isSelf ? 0.45 : 0.80) * b), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(th, 0, 0.10 * k)); // 잔 위쪽이 입 쪽으로 기움
        const lip = this.headPoint(this.isSelf ? (this.mouthS || v3(0.05, -0.05, 0.30)) : v3(0.004, 0.026, 0.184)), mouth = lip.sub(v3(0, 0.127, -0.036).applyQuaternion(q)); // 내 시점: 잔을 입 아래·옆으로 (거품이 화면 가운데를 가리지 않게)
        const pos = kfP(T, [[0.63, m0], [0.88, m0.clone().add(v3(-0.03, 0.17, -0.02))], [1.16, mouth, 0], [1.70, mouth, 0], [2.06, m0.clone().add(v3(-0.03, 0.15, -0.02))], [2.34, m0]]);
        this.holdMug(P, T, pos, q, 2.36, os.dur);
        P.headPitch -= (this.isSelf ? (this.drinkTilt ?? 0.1) : 0.34) * b - 0.05 * k * (this.isSelf ? 0 : 1); // 잔을 기울일 때 고개를 젖힘
        P.headYaw *= 1 - 0.85 * k; P.headRoll *= 1 - k; P.lean += (0.03 - P.lean) * k * (this.isSelf ? 0.2 : 1) - (this.isSelf ? 0 : 0.05) * b;
        break;
      }
    }
  }

  apply(C, t, dt) {
    if (!this.root.parent) return; // 떠나기가 끝나 방금 장면에서 빠진 사람
    // 딜러: 멀리 있는 카드에 손이 닿도록 옆으로 한 걸음 옮김
    this.basePos ||= this.root.position.clone();
    if (this.dealer) {
      this.root.position.x = this.basePos.x + (C.shiftX || 0) + (C.walkX || 0);
      this.root.position.z = this.basePos.z + (C.shiftZ || 0) + (C.fwd || 0) * 0.5 + (C.walkZ || 0); // 손목이 잡혀 테이블 쪽으로 끌려옴 / 교대 때 의자 앞에 섬
      this.root.position.y = this.basePos.y + (C.stand || 0) * 0.38 + (C.walkY || 0);
      this.root.rotation.y = C.walkYaw || 0;
    } else {
      // 일어섬: 골반이 올라가고 테이블 쪽으로 다가감 (좌석 기준 +z가 테이블 방향)
      this.root.position.y = this.basePos.y + (C.stand || 0) * 0.38;
      this.root.position.z = this.basePos.z + (C.fwd || 0);
      const wk = C.walk; if (wk || this.walked) { this.walked = !!wk; this.root.position.x = this.basePos.x + (wk ? C.walkX : 0); this.root.rotation.y = wk ? C.walkYaw : 0; if (wk) { this.root.position.y = this.basePos.y + C.walkY; this.root.position.z = this.basePos.z + C.walkZ; } } // 걸어와 앉기·나가기
      // 도형 몸(화질 낮음): 일어서면 허벅지를 세워 다리를 펴고, 정강이는 무릎 아래로 (앉은 다리 그대로 떠올라 레일을 뚫지 않게)
      const sa = Math.min(1, C.stand || 0) * Math.PI / 2;
      if (this.legs && sa !== this.legA) {
        this.legA = sa;
        for (let i = 0; i < this.legs.length; i += 2) {
          const th = this.legs[i], sh = this.legs[i + 1], x = th.position.x;
          const ky = 0.52 - Math.sin(sa) * 0.42, kz = -0.09 + Math.cos(sa) * 0.42;
          th.rotation.x = Math.PI / 2 + sa; th.position.set(x, 0.52 - Math.sin(sa) * 0.21, -0.09 + Math.cos(sa) * 0.21);
          sh.position.set(x, ky - 0.24, kz - 0.03);
        }
      }
    }
    this.spine.rotation.x = C.lean;
    this.head.rotation.set(C.headPitch, C.headYaw, C.headRoll, 'YXZ');
    // 눈 깜빡임 (표정을 켠 사람은 카메라로 읽은 눈 감음, 아니면 몇 초마다 저절로)
    this.blinkT -= dt;
    const bl = this.blinkT < 0.12 ? 0.1 : 1;
    if (this.blinkT < 0) this.blinkT = 2 + Math.random() * 4;
    const F = this.face;
    if (F) { this.eyes[0].scale.y = 1 - 0.9 * F.blinkR; this.eyes[1].scale.y = 1 - 0.9 * F.blinkL; } // eyes[0] 은 -x = 캐릭터 오른쪽
    else for (const e of this.eyes) e.scale.y = bl;
    if (!this.body && this.mouth && (F || this.faceDrawn)) this.drawCartoonFace(F); // 도형 얼굴일 때만 (예전엔 실사 몸에서도 숨겨 둔 도형의 벌린 입이 다시 나타나, 잔을 들거나 표정을 켜면 가슴 앞에 검은 점이 떠 있었음)
    // 도형 몸 눈동자: 눈 방향만큼 흰자 위에서 옮김 (yaw +는 고개와 같은 방향 = +x)
    for (const e of this.eyes) { const p = e.userData.pupil; if (p) { p.position.x = Math.sin(C.eyeYaw || 0) * 0.02; p.position.y = -Math.sin(C.eyePitch || 0) * 0.02; } }

    this.spine.updateMatrix();
    for (const k of ['r', 'l']) {
      const A = this.arms[k];
      const S = A.shoulderLocal.clone().applyMatrix4(this.spine.matrix);
      const T = C[k + 'H'].clone();
      this.solveArm(A, S, T, C[k + 'Pitch'], C[k + 'Roll'], C[k + 'Curl'], k === 'r' ? C.tap : 0, t, k === 'r' ? C.thumb : (C.lThumb || 0), C[k + 'Fwd'] || 0, C[k + 'Align'] || 0);
    }
    if (this.body) this.body.drive(this, C, t, dt);
  }

  // 실사 아바타 장착: 기존 도형 몸은 숨기고(포즈 계산용으로만 유지) 아바타 뼈대를 움직임
  // 1인칭 도형 몸(화질 낮음): 응징처럼 카메라가 몸 밖으로 빠지는 동안 숨긴 머리·몸통·다리를 보여 줌
  showWholeBody(on) {
    if (!this.fpHidden || this.fpWhole === on) return;
    this.fpWhole = on;
    for (const h of this.fpHidden) h.m.material = on ? h.orig : h.hid;
  }

  // dir 1: 서서 나타나 앉음, -1: 일어나 사라짐, 0: 앉은 채로 스르르 나타남
  startEnter(dir = 1, done) {
    this.root.visible = true;
    if (dir) { this.oneShot = null; this.osTail = null; this.punish = null; }
    if (dir && this.body && !this.dealer) { this.walk = { t: 0, dir, side: this.side || 1, done }; if (dir > 0) this.setFade(0); return; } // 실사 몸: 걸어와 앉고, 일어나 걸어 나감 (gait.js). 도형 몸은 제자리에서 앉고 일어남
    this.enter = { t: 0, dur: dir > 0 ? 1.5 : dir < 0 ? 1.3 : 0.5, dir, done };
    if (dir >= 0) this.setFade(0);
  }

  // 몸 전체 투명도 (등장·퇴장 때만 반투명; 재질은 이 캐릭터 것만 바뀌게 처음 한 번 복제)
  setFade(a) {
    if (this.fadeA === a) return;
    this.fadeA = a;
    if (!this.fadeBase) { this.fadeBase = new Map(); this.fadePrep(this.root); }
    for (const [x, b] of this.fadeBase) {
      const on = a < 0.999;
      if (x.transparent !== (on || b.t)) { x.transparent = on || b.t; x.needsUpdate = true; }
      x.opacity = b.o * a;
    }
    this.root.visible = a > 0.002;
  }

  fadePrep(obj) {
    obj.traverse(m => {
      if (!m.isMesh) return;
      const cl = x => { const c = x.clone(); c.onBeforeCompile = x.onBeforeCompile; c.customProgramCacheKey = x.customProgramCacheKey; return c; }; // 딜러 치마의 테이블 아래 자르기 셰이더도 그대로
      m.material = Array.isArray(m.material) ? m.material.map(cl) : cl(m.material);
      [m.material].flat().forEach(x => this.fadeBase.set(x, { t: x.transparent, o: x.opacity }));
    });
  }

  attachBody(body) {
    this.root.traverse(m => { if (m.isMesh) m.visible = false; });
    this.body = body;
    this.root.add(body.model);
    if (this.fadeBase) { this.fadePrep(body.model); const a = this.fadeA; this.fadeA = null; this.setFade(a); } // 등장 중에 몸이 바뀌면 새 몸도 같이 투명하게
  }

  solveArm(A, S, T, pitch, roll, curl, tap, t, thumb = 0, fwd = 0, align = 0) {
    const d = T.clone().sub(S);
    let dist = d.length();
    const max = UA + FA - 0.002;
    if (this.softReach && dist > max - 0.07) { dist = softReach(dist, max); d.setLength(dist); T = S.clone().add(d); }
    if (dist > max) { d.setLength(max); dist = max; T = S.clone().add(d); }
    const dmin = elbowMinDist(UA, FA);
    if (dist < dmin + 0.04) { dist = softMin(dist, dmin); d.setLength(dist); T = S.clone().add(d); }
    const dir = d.clone().normalize();
    const x = (UA * UA - FA * FA + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(0, UA * UA - x * x));
    const eo = this.cur?.elbowOut || 0; // 덱 섞기: 팔꿈치를 옆으로
    const pole = elbowPole(v3(A.sx * (0.9 + 0.9 * eo), -1 + 0.35 * eo, -0.35 - 0.2 * eo).normalize(), dir, v3(A.sx * 0.3, -1, 0.8).normalize());
    const perp = pole.sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
    const E = S.clone().add(dir.clone().multiplyScalar(x)).add(perp.multiplyScalar(h));
    place(A.upper, S, E);
    place(A.fore, E, T);
    A.elbow.position.copy(E);
    A.shoulderBall.position.copy(S);
    const fdir = T.clone().sub(E).normalize();
    A.cuff.position.copy(T).addScaledVector(fdir, -0.03);
    A.cuff.quaternion.setFromUnitVectors(v3(0, 1, 0), fdir);
    // 손 방향
    const f = fdir.clone(); f.y *= 0.25; f.normalize();
    if (fwd > 0) f.lerp(v3(0, f.y, 1), fwd).normalize(); // 손가락을 팔뚝 방향 대신 앞으로 (박수: 두 손 손가락이 서로 파고들지 않게)
    if (align > 0) f.lerp(fdir, align).normalize(); // 손을 아래팔과 일직선으로 (손목을 곧게: 주먹을 치켜들거나 턱을 괼 때)
    // 손 옆축 = 기준축 × 손가락 방향. 기준축이 늘 '위'면 아래팔이 수직에 가까울 때(응징 휘두르기·턱 괴기·만세) 기준이 무너져
    // 손이 한 프레임에 수십~180° 휙 돌았음. 손가락이 가파르게 설수록 기준축을 바깥 위로 기울여, 피할 수 없는 특이점을
    // 아래팔이 실제로는 가지 않는 '위·바깥' 쪽으로 보냄 (평소 테이블 자세는 기울기 0이라 그대로)
    const k = Math.max(0, f.y - 0.5) * 2;
    const z = f, xA = v3(A.sx * k, 1, 0).normalize().cross(z).normalize(), y = z.clone().cross(xA);
    const m = new THREE.Matrix4().makeBasis(xA, y, z);
    const hq = new THREE.Quaternion().setFromRotationMatrix(m);
    hq.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, 0, -roll))); // +roll = 손바닥이 몸 안쪽(가운데)을 향함
    // 무기 쥔 손(응징): 손잡이 방향에 맞춰 주먹을 돌림 → 무기가 손 방향을 따라 붙어 손과 따로 놀지 않음
    const gw = A.sx < 0 ? (this.cur.rAxisW || 0) : 0;
    if (gw > 0.001 && this.gripAxis) {
      const G = gripQuat(this.gripAxis, fdir, A.sx, this.gripThumb); this.gripThumb = G.thumb;
      // 쥔 손 방향과 평소 손 방향이 거의 반대(180°)일 때 보통 slerp는 짧은 길을 고르다 어느 순간 반대 길로 바뀌어 손이 한 프레임에 100° 튐
      // → 두 길 중 지난 프레임 손 방향에 가까운 쪽을 계속 따라감
      const a = hq.clone(), w = Math.min(1, gw), q1 = slerpRaw(a, G.q, w), q2 = slerpRaw(a, G.q.clone().set(-G.q.x, -G.q.y, -G.q.z, -G.q.w), w);
      const pq = this.gripHq;
      hq.copy((pq ? Math.abs(q1.dot(pq)) >= Math.abs(q2.dot(pq)) : a.dot(G.q) >= 0) ? q1 : q2); // 처음엔 짧은 길
      this.gripHq = hq.clone();
    } else { this.gripThumb = null; this.gripHq = null; }
    if (!this.body) { const gb = this.cur[(A.sx < 0 ? 'r' : 'l') + 'Grab']; if (gb && gb.w > 0) hq.slerp(gb.q, gb.w); }
    limitWrist(hq, fdir, A.sx);
    A.hand.group.position.copy(T);
    A.hand.group.quaternion.copy(hq);
    A.hand.fingers.forEach((fp, i) => {
      let r = curl * 1.3;
      const tw = Math.min(1, Math.max(0, (tap - 0.2) / 0.6)); // 톡톡 시작·끝에 손가락이 한 프레임에 툭 바뀌지 않게 섞음 (예전엔 0.5를 넘는 순간 전환)
      if (tw > 0) r += (-Math.max(0, Math.sin(t * 16 - i * 0.9)) * 0.7 + 0.15 - r) * tw;
      fp.rotation.x = r;
    });
    A.hand.thumb.rotation.x = curl * 0.6 - thumb * 0.9;
    A.hand.thumb.position.y = -0.002 - thumb * 0.012;
  }
}

const _up = new THREE.Vector3(0, 1, 0);
function place(mesh, a, b) {
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(_up, b.clone().sub(a).normalize());
}
