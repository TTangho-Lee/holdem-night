import * as THREE from 'three';
import { FACE_KEYS } from './face-core.js';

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
  bet: v3(-0.04, TABLE_Y, 0.9), // 베팅 라인 너머 (손으로 밀다가 놓으면 칩이 미끄러져 이 자리에 멈춤)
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
const TAIL_SKIP = new Set(['cardHide', 'cardPush', 'cardLift']); // 카드 숨김·밀기 상태는 즉시 바뀌어야 함
// 자세 목표 중 숫자 값만 (손 위치는 따로 이어 붙이는 장치가 있음)
const poseSnap = P => { const o = {}; for (const k in P) if (typeof P[k] === 'number' && !TAIL_SKIP.has(k)) o[k] = P[k]; return o; };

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
      } else if (look.hat === 'bunny') { // 빨간 토끼 머리띠 (1번 딜러, 낮은 화질)
        const g = new THREE.Group(); g.position.set(0, 0.13, 0.01);
        const red = mat('#b3121c', 0.6);
        g.add(new THREE.Mesh(new THREE.TorusGeometry(0.158, 0.012, 6, 24, Math.PI), red)); // 귀에서 귀로 정수리를 넘는 띠
        for (const sx of [-1, 1]) {
          const ear = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 10), red);
          ear.scale.set(0.05, 0.17, 0.024); ear.position.set(sx * 0.075, 0.21, 0); ear.rotation.z = -sx * 0.35; g.add(ear);
        }
        this.headParts.add(g);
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
    return {
      lean: 0.12 + br + (this.dealer ? 0.04 * Math.sin(t * 0.31 + 1) : 0),
      headPitch: (this.isSelf ? 0.42 : this.dealer ? 0.04 : 0.18) + this.look.pitch + (at ? (at.pitch - (this.dealer ? 0.04 : 0.18)) * aw : 0), // 딜러는 쉴 때 고개를 덜 숙여 얼굴이 보이게
      // 딜러는 가만히 굳어 있지 않게 천천히 테이블을 둘러보고 몸무게를 옮김
      headYaw: this.look.yaw + (this.baseYaw || 0) + (this.dealer ? dSway + (at ? at.yaw * aw : 0) : this.isSelf ? 0 : 0.14 * Math.sin(t * 0.17 + this.seed)),
      headRoll: Math.sin(t * 0.5 + this.seed) * 0.03,
      eyeYaw: this.gaze.yaw + (at ? at.eyeYaw * aw : 0) + (this.sac?.yaw || 0), eyePitch: this.gaze.pitch + (this.sac?.pitch || 0),
      rH: this.rest.r.clone().add(v3(sway, Math.max(0, Math.sin(t * 0.29 + this.seed)) * 0.012, Math.sin(t * 0.47 + this.seed) * 0.01)),
      lH: this.rest.l.clone().add(v3(-sway, Math.max(0, Math.sin(t * 0.31 + this.seed * 1.7)) * 0.012, Math.sin(t * 0.41 + this.seed * 2) * 0.01)),
      rPitch: 0, lPitch: this.dealer ? -0.15 : 0, rRoll: 0, lRoll: this.dealer ? (this.deckRoll ?? 2.6) * (1 - (this.noDeck || 0)) + 0.4 * (this.noDeck || 0) : 0, // 딜러 왼손: 손바닥을 위로 돌려 덱을 받치고 손가락이 덱 옆을 감쌈 // 딜러 왼손은 덱을 쥐도록 손바닥을 안쪽·위로
      rCurl: 0.35 + 0.12 * fid, lCurl: this.dealer ? (this.deckCurl ?? (this.body ? 0.75 : 0.15)) + (0.35 - (this.deckCurl ?? (this.body ? 0.75 : 0.15))) * (this.noDeck || 0) : 0.35 - 0.12 * fid, thumb: this.dealer ? 0.3 + 0.3 * Math.max(0, Math.sin(t * 1.1)) : 0, // 딜러는 엄지로 덱 모서리를 만지작
      cardLift: 0, mugHeld: 0, mugPour: 0, mugAimYaw: 0, stand: 0, fwd: 0, shiftZ: 0, shuffle: 0, rShuf: 0, lShuf: 0, rGrip: 0, lGrip: 0, rFist: 0, lFist: 0, rAlign: 0, lAlign: 0, rAxisW: 0, rGuard: 0, lGuard: 0, tap: 0, push: 0, cardPush: 0, cardHide: 0, shiftX: 0, lThumb: 0, rFwd: 0, lFwd: 0, walkX: 0, walkZ: 0, walkYaw: 0, walkPh: null, walkAmp: 0, elbowOut: 0,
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
    const dur = { pushin: 1.6, check: 1.3, call: 1.6, raise: 1.8, allin: 2.2, fold: 1.5, win: 2.4, nod: 1.0, shake: 1.1, think: 3.2, drink: 2.8, beer: 2.6, wipe: 1.5, throw: 1.5, punish: 5.0, fist: 1.6, clap: 2.0, slap: 1.2, cool: 1.8, rake: 1.8 }[name];
    if (!dur) return;
    // 베팅 동작이 이미 진행 중이면(상태 변경으로 먼저 시작됨) 새로 시작하지 않고 이어서 → 칩이 손에서 떨어지지 않음
    const BET = ['call', 'raise', 'allin'], o = this.oneShot;
    if (o && BET.includes(name) && BET.includes(o.name) && o.t < o.dur * 0.6) {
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
        o.jaw = 0; o.frown = 0; o.pucker = 0; o.brow = 0.08; o.smile = 0.42 + 0.08 * Math.sin(t * 0.4); o.blinkL = b; o.blinkR = b;
        this.face = o; return;
      }
      this.face = null; return;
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
      if (Math.abs(ny - S.ty) > 0.08 && Math.random() < 0.3 && (this.dBlink ?? 9) > 0.3) this.dBlink = 0;
      S.ty = Math.random() < 0.35 ? 0 : ny; S.tp = np; // 가운데(정면)로 돌아오는 일이 잦음
      S.next = 0.6 + Math.random() * 1.9;
    }
    const k = 1 - Math.exp(-dt * 45); // 도약은 빠르게
    S.yaw += (S.ty - S.yaw) * k; S.pitch += (S.tp - S.pitch) * k;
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
    if (this.dealer) this.updateEyes(dt);
    if (this.dealer) this.attendW = Math.max(0, Math.min(1, (this.attendW || 0) + (this.attendLook && this.attendOn ? dt * 2.2 : -dt * 1.5)));
    const P = this.idlePose(t);
    const H = this.held;
    if (H.tap && !H.peek) {
      const tb = this.tapB || [-0.17, 0.055, 0.53]; P.rH = v3(tb[0], TABLE_Y + tb[1], tb[2]); P.rCurl = 0; P.tap = 1; P.lean = 0.18; // 카드 오른쪽 테이블을 두드림
    }
    if (H.shuffle && !H.peek) {
      const ph = (t / 2.4) % 1, bob = ph > 0.2 && ph < 0.5 ? Math.sin((ph - 0.2) / 0.3 * Math.PI) * 0.012 : ph > 0.62 ? Math.sin((ph - 0.62) / 0.38 * Math.PI) * 0.02 : 0;
      P.rH = SEAT.shuffle.clone().add(v3(0, (this.shufY ?? 0.06) + bob, -0.015)); P.rCurl = this.shufC ?? 0.5; P.rPitch = this.shufP ?? 0; 
      P.rRoll = -0.1; P.shuffle = 1; P.rShuf = 1; P.lean = 0.22; // 손바닥은 칩 위, 손가락은 칩 앞쪽 테이블에 닿음
      P.headPitch += 0.1;
    }
    if (H.board && !H.peek) { P.lean = 0.32; P.headPitch += 0.08; } // 보드 보려고 몸을 앞으로
    if (H.peek) {
      // 사진 참고: 왼손은 세워서 왼쪽을 가리고, 오른손 엄지로 가까운 쪽 가장자리를 두 장 같이 들어 휘게 함
      P.lean = 0.3; P.headPitch += this.isSelf ? 0.06 : 0.36; P.headYaw *= 0.3;
      // 영상 참고: 왼손은 세워서 카드 왼쪽을 덮듯 가리고(손바닥이 카드 쪽), 오른손은 오른쪽 아래 모서리에 얹어 엄지로 들어 올림
      if (this.body) {
        // 내 시점: 두 손을 카드 양옆 바깥에 손날을 세워 감싸고(카드를 가리지 않음) 카드는 그 사이에서 들춤 → 숫자·무늬가 손에 가리지 않고 다 보임
        // (예전엔 손을 카드 너머 허공에 세우고 카드만 내 쪽으로 당겨 들춰서, 손이 카드와 떨어져 떠 있었음)
        const R = this.peekR || { o: [-0.075, 0.05, -0.06], p: -0.3, r: 0.5, c: 0.6 }, L = this.isSelf ? (this.peekS || { o: [0.175, -0.02, 0.02], p: 0.2, r: 1.0, c: 0.3 }) : (this.peekL || { o: [0.085, 0.06, -0.03], p: 0.0, r: 1.4, c: 0.15 }); // 손은 카드 위를 감싸고 손가락이 카드를 뚫지 않게 (관통 검사로 맞춤)
        // 오른손은 왼손과 좌우 대칭 (카드 중심 기준)
        const dx = this.isSelf ? (this.peekDX ?? 0) : 0, dz = this.isSelf ? (this.peekDZ ?? 0) : 0;
        P.rH = SEAT.cards.clone().add(v3(-(L.o[0] + dx), L.o[1] + 0.008, L.o[2] + dz)); P.rRoll = -L.r; P.rPitch = L.p; P.rCurl = L.c; P.thumb = 0;
        P.lH = SEAT.cards.clone().add(v3(L.o[0] + dx, L.o[1], L.o[2] + dz)); P.lRoll = L.r; P.lPitch = L.p; P.lCurl = L.c;
        P.rGuard = P.lGuard = 1; // 카드 지키는 손: 손가락을 둥글게 세움
      } else if (this.isSelf) {
        // 화질 낮음(도형 손) 내 시점: 실사 손과 같은 배치 — 두 손을 카드 양옆 바깥·테이블 쪽에 대칭으로 세움
        // (예전엔 오른손이 카드 앞을 가로질러 엄지가 숫자·무늬를 가림)
        P.rH = SEAT.cards.clone().add(v3(-0.11, 0.06, 0.07)); P.rRoll = -1.35; P.rPitch = 0.2; P.rCurl = 0.7; P.thumb = 0;
        P.lH = SEAT.cards.clone().add(v3(0.11, 0.06, 0.07)); P.lRoll = 1.35; P.lPitch = 0.2; P.lCurl = 0.7;
      } else {
        P.rH = SEAT.cards.clone().add(v3(-0.085, 0.045, -0.1)); P.rPitch = 0.15; P.rRoll = -1.1; P.rCurl = 0.75; P.thumb = 1;
        P.lH = SEAT.cards.clone().add(v3(0.085, 0.06, -0.02)); P.lRoll = 1.35; P.lPitch = 0.2; P.lCurl = 0.7;
      }
      P.cardLift = 1;
    }
    // 칩 만지작·톡톡·보드 보기를 켜고 끌 때도 몸 숙임·고개 목표가 한 프레임에 바뀌지 않게 이전 목표에서 0.3초에 걸쳐 이어 감
    // (예전엔 칩 만지작을 끄는 순간 고개가 툭 들리고 1인칭 화면이 튐)
    const hs = (H.tap ? 't' : '') + (H.shuffle ? 's' : '') + (H.board ? 'b' : '');
    if (this.heldSig !== undefined && hs !== this.heldSig && !this.oneShot && this.lastP) this.osTail = { P: this.lastP, t: 0, dur: 0.3 };
    this.heldSig = hs;
    const os = this.oneShot;
    const osName = os?.name;
    // 세리머니·던지기처럼 팔을 끝까지 뻗는 동작: 팔 길이 끝에서 손이 뚝 멈추지 않게 부드럽게 (solveArm·아바타)
    this.softReach = !!os && SOFT_REACH.has(os.name);
    if (os) {
      os.t += dt;
      const u = Math.min(1, os.t / os.dur);
      this.applyOneShot(os, u, P, t);
      // 손을 쓰는 동작은 고개가 손(칩·카드)을 따라감
      const follow = { pushin: 'l', call: 'l', raise: 'l', allin: 'l', check: 'r', fold: 'r', rake: 'l', slap: 'r', path: 'r' }[os.name];
      if (follow) {
        const h = P[follow + 'H'], hy = 1.17, dz = Math.max(0.05, h.z), dx = h.x;
        const yaw = Math.atan2(dx, dz), pitch = Math.atan2(hy - h.y, Math.hypot(dx, dz));
        const w = Math.sin(u * Math.PI) * (this.isSelf ? 0.15 : 0.6);
        P.headYaw += (yaw - P.headYaw) * w;
        P.headPitch += (pitch * 0.9 - P.headPitch) * w;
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
        P.lean = (P.lean || 0) + (0.35 + (G.lean || 0)) * k; P.shiftX = (P.shiftX || 0) + pl.x * k; P.shiftZ = (P.shiftZ || 0) + pl.z * k;
        P[k2 + 'H'].x += Math.sin(G.t * 40) * 0.004 * k; // 빼려고 버둥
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
        P.stand = Math.max(P.stand || 0, k); P.fwd = Math.max(P.fwd || 0, 0.18 * k * (1 - Math.min(1, -z / 0.24))); // 의자와 테이블 사이에 섬 (응징 때와 같은 자리)
        P.rH = lerpV(P.rH, v3(-0.22, 0.42, 0.02), k); P.lH = lerpV(P.lH, v3(0.22, 0.42, 0.02), k); // 서 있을 땐 팔을 옆으로 내림
        P.rCurl += (0.3 - P.rCurl) * k; P.lCurl += (0.3 - P.lCurl) * k; P.rPitch *= 1 - k; P.lPitch *= 1 - k; P.rRoll *= 1 - k; P.lRoll *= 1 - k;
        P.lean = P.lean * (1 - k) + 0.04 * k;
      }
      if (!EN.started) { EN.started = true; this.cur = this.clonePose(P); this.trans = {}; this.prevT = {}; } // 첫 프레임은 바로 선 자세로
      this.setFade(vis);
      if (u >= 1) { this.enter = null; this.setFade(1); EN.done?.(); }
    }
    // 딜러 교대 (회전 의자):
    //  나감(dir<0): 앉은 채 의자를 딜러 왼쪽(+x)으로 돌림 → 일어섬 → 그쪽으로 걸어 나감
    //  들어옴(dir>0): 딜러 오른쪽(-x)에서 앞을 보고 걸어옴 → 의자를 자기 쪽으로 돌림 → 몸을 돌려 등지고 앉음 → 의자째 테이블 쪽으로 돌림
    //  this.chairYaw: 이 딜러가 지금 의자를 잡고 있으면 의자 윗부분 방향 (world 가 의자에 반영), 아니면 null
    //  방향: 0 = 테이블, +π/2 = 딜러 왼쪽(+x)
    const W = this.walk;
    this.chairYaw = null;
    if (W) {
      W.t += dt;
      const o = W.dir < 0, t = W.t, H = Math.PI / 2;
      const ss = (a, b) => easeIO(seg(t, a, b));
      let stand, x, z, yaw, moving, chair = null, lap;
      if (o) { // 0~0.8 의자 돌림, 0.8~1.5 일어섬, 1.6~4.4 걸어 나감
        const r = ss(0, 0.8); stand = ss(0.8, 1.5); x = W.dx * ss(1.6, 4.4); yaw = H * r; moving = t > 1.6 && t < 4.4;
        if (t < 1.5) chair = H * r; lap = r * (1 - stand);
        z = -0.24 * ss(1.4, 2.2); // 테이블 가장자리에 옷이 걸리지 않게 반 걸음 물러나서 걸음
      } else { // 0~2.0 걸어옴, 2.0~2.8 의자를 자기 쪽으로 돌림, 2.8~3.5 몸 돌림, 3.5~4.3 앉음, 4.3~5.1 의자째 테이블 쪽으로
        const xa = W.dx * (1 - ss(0, 2.0)) - 0.42 * ss(0, 2.0) * (1 - ss(3.5, 4.3));
        x = xa; stand = 1 - ss(3.5, 4.3); moving = t < 2.0;
        z = -0.24 * (1 - ss(3.5, 4.3));
        const cr = ss(2.0, 2.8), bt = ss(2.8, 3.5), fr = ss(4.3, 5.1);
        yaw = H - 2 * H * bt + H * fr; // 앞(+x)을 보고 걸어옴 → 테이블 쪽을 거쳐 -x 로 돌아섬 → 앉은 뒤 테이블로
        chair = t < 4.3 ? H + 2 * H * cr : -H + H * fr; // 의자: 나간 딜러가 둔 +x → 뒤쪽을 거쳐 -x(자기 쪽) → 앉은 뒤 테이블
        lap = (1 - stand) * (1 - fr);
      }
      const dur = o ? 4.6 : 5.2, u = Math.min(1, t / dur), k = stand;
      P.stand = Math.max(P.stand || 0, k); P.fwd = Math.max(P.fwd || 0, 0.18 * k * (1 - Math.min(1, -z / 0.24)));
      // 선 자세의 팔: 팔꿈치를 살짝 굽혀 손을 몸 앞쪽에 두고, 걸을 땐 다리와 반대로 앞뒤로 흔듦 / 앉아서 옆을 볼 땐 손을 무릎 위에
      const asw = (W.amp ?? 0) * Math.sin(W.ph || 0);
      const sr = v3(-0.2, 0.47 + 0.015 * Math.max(0, asw), 0.07 + 0.09 * asw), sl = v3(0.2, 0.47 + 0.015 * Math.max(0, -asw), 0.07 - 0.09 * asw);
      const off = Math.max(k, lap);
      P.rH = lerpV(P.rH, lerpV(v3(-0.12, 0.6, 0.24), sr, k), off); P.lH = lerpV(P.lH, lerpV(v3(0.12, 0.6, 0.24), sl, k), off);
      P.rCurl += (0.3 - P.rCurl) * off; P.lCurl += (0.3 - P.lCurl) * off; P.rPitch *= 1 - off; P.lPitch *= 1 - off; P.rRoll *= 1 - off; P.lRoll *= 1 - off;
      P.lean = P.lean * (1 - off) + 0.04 * off; const turned = Math.min(1, Math.abs(yaw) / H);
      P.headYaw *= 1 - turned; P.headPitch = P.headPitch * (1 - turned) + 0.05 * turned;
      W.ph = (W.ph || 0) + (moving ? dt * 7.5 : 0); W.amp = Math.max(0, Math.min(1, (W.amp || 0) + (moving ? dt * 3 : -dt * 3)));
      P.walkPh = moving || k > 0.5 ? W.ph : null; P.walkAmp = moving ? 1 : 0;
      P.walkX = x; P.walkZ = z; P.walkYaw = yaw;
      this.chairYaw = chair;
      if (!W.started) { W.started = true; this.cur = this.clonePose(P); this.trans = {}; this.prevT = {}; }
      this.setFade(o ? 1 - easeIO(seg(u, 0.85, 1)) : easeIO(seg(u, 0, 0.14)));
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
    // 부드럽게 따라가기
    const C = this.cur;
    const a = 1 - Math.exp(-dt * (os && (os.name === 'punish' || os.name === 'throw') ? 30 : 9)); // 내려치기·던지기는 빠르게 따라감
    // 1인칭 던지기: 팔만 빠르게, 몸·고개(=내 화면)는 평소 속도로 (화면이 휙 튀지 않게)
    const aB = this.isSelf && osName === 'throw' ? 1 - Math.exp(-dt * 9) : a;
    for (const k of Object.keys(P)) {
      if (k === 'rH' || k === 'lH') C[k].lerp(P[k], a);
      else if (k === 'cardHide' || k === 'cardPush' || k.startsWith('walk')) C[k] = P[k]; // 걷기: 위치·걸음은 부드럽게 만들 필요 없이 그대로
      else C[k] += (P[k] - C[k]) * (k === 'lean' || k.startsWith('head') ? aB : a);
    }
    this.apply(C, t, dt);
  }

  applyOneShot(os, u, P, t) {
    const S = SEAT;
    const restR = P.rH.clone(), restL = P.lH.clone();
    const stackTop = (this.stackPos || S.stack).clone().add(v3(0.0, 0.07, -0.05));
    switch (os.name) {
      case 'check': {
        // 실제처럼: 카드 옆 펠트 위로 손을 가볍게 가져가 손가락 마디로 톡톡 두 번 (손목만 까딱) → 레일 위로
        const a = easeIO(seg(u, 0, 0.22)), c = easeIO(seg(u, 0.55, 1));
        const tap = t0 => Math.exp(-(((u - t0) / 0.035) ** 2)); // 펠트에 닿는 순간
        const kb = this.knockB || [-0.13, 0.06, 0.53], knock = v3(kb[0], TABLE_Y + kb[1] + 0.04 * (1 - Math.max(tap(0.277), tap(0.431))), kb[2]); // 카드 옆 펠트 위 (음료칸이 아니라)
        P.rH = lerpV(lerpV(restR, knock, a), restR, c);
        P.rCurl = 1; P.lean = 0.1 + 0.08 * a * (1 - c); P.rPitch = (-0.08 - 0.14 * (1 - Math.max(tap(0.277), tap(0.431)))) * a * (1 - c); // 들 땐 손목을 살짝 세우고 칠 땐 내림 (예전 값은 손등 쪽으로 56° 꺾여 손목이 부러질 듯 젖혀졌음, 실제는 20~30°)
        break;
      }
      case 'call':
      case 'raise': {
        const big = os.name === 'raise';
        const a = easeIO(seg(u, 0, 0.3)), b = easeIO(seg(u, 0.32, 0.7)), c = easeIO(seg(u, 0.78, 1));
        // 칩이 왼쪽에 있으므로 왼손으로 집어서 밀기
        let h = lerpV(restL, stackTop, a);
        h.y += Math.sin(a * Math.PI) * 0.08 * (1 - b); // 레일에서 칩으로 갈 때 옆의 맥주잔을 넘어가게 들어 올림 (예전엔 손가락이 잔을 관통)
        h = lerpV(h, S.reach.clone().add(v3(0.04, 0.04, -0.1)), b); // 베팅 자리까지 칩을 펠트에 붙여 한 번에 밀어 놓음 (실제: 들어서 던지지 않고 미끄러뜨림)
        h = lerpV(h, restL, c); h.y += Math.sin(c * Math.PI) * 0.05; // 돌아올 때 카드 위로 손을 들어서
        P.lH = h; P.lCurl = 0.6 - 0.35 * easeIO(seg(u, 0.68, 0.8)) * (1 - c); // 다 밀면 손가락을 펴서 칩을 놓음
        P.push = b * (1 - c);
        P.lean = 0.14 + (big ? 0.35 : 0.22) * b * (1 - c);
        if (big) P.headPitch -= 0.25 * Math.sin(c * Math.PI); // 레이즈 뒤 고개를 들었다가 끝날 때 제자리로 (예전엔 든 채 끝나 동작이 끝나는 순간 고개가 툭 떨어져 1인칭 화면이 꺾였음)
        break;
      }
      case 'allin': {
        const a = easeIO(seg(u, 0, 0.25)), b = easeIO(seg(u, 0.3, 0.65)), c = easeIO(seg(u, 0.8, 1));
        const sL = (this.stackPos || S.stack).clone().add(v3(0.1, 0.05, -0.05)), sR = (this.stackPos || S.stack).clone().add(v3(-0.08, 0.05, -0.08));
        const eL = S.reach.clone().add(v3(0.12, 0.05, -0.06)), eR = S.reach.clone().add(v3(-0.1, 0.05, -0.06));
        P.rH = lerpV(lerpV(lerpV(restR, sR, a), eR, b), restR, c);
        P.lH = lerpV(lerpV(lerpV(restL, sL, a), eL, b), restL, c);
        P.lH.y += Math.sin(a * Math.PI) * 0.08 * (1 - b); // 잔 넘어가기
        P.rRoll = -0.9 * a * (1 - c); P.lRoll = 0.9 * a * (1 - c);
        P.lean = 0.12 + 0.5 * b * (1 - c) + 0.1 * a;
        P.headPitch -= 0.3 * b * (1 - c);
        P.push = b * (1 - c);
        break;
      }
      case 'fold': {
        const a = easeIO(seg(u, 0, 0.3)), b = easeIO(seg(u, 0.32, 0.6)), c = easeIO(seg(u, 0.7, 1));
        const cardsP = S.cards.clone().add(v3(0, 0.03, -0.06));
        P.rH = lerpV(lerpV(lerpV(restR, cardsP, a), S.cards.clone().add(v3(0, 0.04, 0.28)), b), restR, c);
        P.rCurl = 0.1;
        P.cardPush = b;
        P.cardHide = u > 0.62 ? 1 : 0;
        P.lean = 0.15 + 0.15 * b * (1 - c) - 0.1 * c;
        P.headYaw += 0.15 * Math.sin(seg(u, 0.6, 1) * Math.PI * 3) * (1 - c * 0.5);
        break;
      }
      case 'win': {
        const a = easeIO(seg(u, 0, 0.2)), b = easeIO(seg(u, 0.45, 0.65)), c = easeIO(seg(u, 0.8, 1));
        const pump = Math.sin(seg(u, 0.15, 0.45) * Math.PI * 4) * 0.05;
        const upR = v3(-0.32, 1.48 + pump, 0.05), upL = v3(0.32, 1.48 + pump, 0.05);
        const potR = v3(-0.1, TABLE_Y + 0.04, 0.74), potL = v3(0.1, TABLE_Y + 0.04, 0.74); // 팔이 닿는 자리까지만 (0.85는 팔 길이를 넘어 손이 뻗다가 뚝 멈췄음), 두 손을 모아 팟을 감쌈 (벌리고 깊이 숙이면 왼쪽 팔꿈치가 맥주잔을 뚫었음)
        P.rH = lerpV(lerpV(lerpV(restR, upR, a), potR, b), restR, c);
        P.lH = lerpV(lerpV(lerpV(restL, upL, a), potL, b), restL, c);
        P.rCurl = 1 - b; P.lCurl = 1 - b;
        // 만세: 두 주먹을 꽉 쥐고 손목을 팔과 일직선으로 (예전엔 손가락을 반쯤 편 손이 손목에서 앞으로 축 꺾였음)
        P.rFist = P.lFist = a * (1 - b); P.rAlign = P.lAlign = 0.8 * a * (1 - b);
        P.lean = 0.05 - 0.12 * a * (1 - b) + 0.25 * b * (1 - c); // 덜 숙임: 1인칭 화면이 확 꺾이지 않고, 왼쪽 팔꿈치가 맥주잔으로 내려가지 않게
        if (!this.isSelf) P.headPitch -= 0.35 * a * (1 - b); // 1인칭은 고개를 들지 않음 (어차피 화면이 하늘로 안 가게 막혀 있어서, 막히는 순간 화면이 꺾이며 툭 튐)
        break;
      }
      case 'path': {
        const ex = os.extra;
        // 시작점은 '지금 손이 있는 곳' (이전 동작에서 이어서 움직이고, 순간이동하지 않게)
        os.start ||= { r: this.cur.rH.clone(), l: this.cur.lH.clone() };
        if (ex.fn) { // 프레임마다 손 위치를 직접 정하는 동작 (딜러가 덱 섞기: 손과 카드가 같은 계산을 따라 늘 붙어 있음)
          const q = ex.fn(u * os.dur, restR, restL);
          for (const k of ['r', 'l']) {
            if (q[k]) P[k + 'H'] = q[k];
            if (q[k + 'Curl'] !== undefined) P[k + 'Curl'] = q[k + 'Curl'];
            if (q[k + 'Roll'] !== undefined) P[k + 'Roll'] = q[k + 'Roll'];
            if (q[k + 'Pitch'] !== undefined) P[k + 'Pitch'] = q[k + 'Pitch'];
          }
          if (q.thumb !== undefined) P.thumb = q.thumb;
          if (q.elbowOut !== undefined) P.elbowOut = q.elbowOut; // 섞을 때 팔꿈치를 옆으로 벌려 팔이 접힘
          P.lean += q.lean ?? 0;
          if (q.look) P.headPitch += q.look;
          break;
        }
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
      case 'fist': { // 주먹 불끈
        const a = easeIO(seg(u, 0, 0.25)), c = easeIO(seg(u, 0.75, 1));
        const pump = Math.sin(seg(u, 0.25, 0.75) * Math.PI * 3) * 0.07;
        // 손목은 아래팔과 거의 일직선으로 세우고 손가락은 꽉 쥠 (예전엔 손목이 앞으로 105° 꺾여 주먹이 축 처진 손처럼 보였음)
        P.rH = lerpV(restR, v3(-0.2, 1.05 + pump, 0.25), a * (1 - c)); P.rCurl = 1; P.rFist = a * (1 - c); P.rPitch = -0.9 * a * (1 - c);
        P.lean = 0.12 + 0.12 * a * (1 - c); P.headPitch -= 0.1 * a * (1 - c);
        break;
      }
      case 'clap': {
        const a = easeIO(seg(u, 0, 0.2)), c = easeIO(seg(u, 0.85, 1)), k = a * (1 - c);
        const gap = 0.03 + Math.abs(Math.sin(u * Math.PI * 7)) * 0.09;
        P.rH = lerpV(restR, v3(-gap, 1.02, 0.3), k); P.lH = lerpV(restL, v3(gap, 1.02, 0.3), k);
        P.rRoll = -1.5 * k; P.lRoll = 1.5 * k; P.rCurl = 0.1; P.lCurl = 0.1; P.rFwd = P.lFwd = 0.85 * k; // 손바닥끼리 마주 보고 손가락은 앞으로
        P.lean = 0.05; P.headPitch -= 0.15 * k;
        break;
      }
      case 'slap': { // 테이블 탕
        const a = easeIO(seg(u, 0, 0.3)), b = seg(u, 0.3, 0.4), c = easeIO(seg(u, 0.7, 1));
        const up = v3(-0.12, TABLE_Y + 0.28, 0.5), hit = v3(-0.1, TABLE_Y + 0.02, 0.55);
        P.rH = lerpV(lerpV(lerpV(restR, up, a), hit, b), restR, c); P.rCurl = 0.05; P.rPitch = -0.15 * b * (1 - c); P.thumb = b * (1 - c); // 손바닥을 눕히고 엄지를 붙여 손바닥으로 탕 (손가락 끝이 펠트를 찌르지 않게)
        P.lean = 0.15 + 0.15 * b * (1 - c);
        break;
      }
      case 'cool': { // 덤덤하게 끄덕 + 등 기대기
        const k = easeIO(seg(u, 0, 0.3)) * (1 - easeIO(seg(u, 0.8, 1)));
        const hk = this.isSelf ? 0.5 : 1; // 1인칭: 화면이 덜 흔들리게
        P.lean = 0.12 - 0.18 * k; P.headPitch += 0.15 * Math.sin(seg(u, 0.3, 0.6) * Math.PI) * hk;
        P.headYaw += 0.1 * k * hk;
        break;
      }
      case 'rake': { // 칩을 양팔로 끌어오기
        const a = easeIO(seg(u, 0, 0.35)), b = easeIO(seg(u, 0.4, 0.75)), c = easeIO(seg(u, 0.8, 1));
        const far = S.reach.clone().add(v3(0, 0.05, this.body ? -0.05 : -0.14)), /* 도형 몸(화질 낮음)은 손 기준점이 손목이라 손가락이 13cm 더 나감 → 덜 뻗어야 실사와 같은 자리까지 닿고 앞에 펼친 내 카드를 덮지 않음 */ near = (this.stackPos || S.stack).clone().add(v3(0.06, 0.05, 0.06)); // 손가락이 펠트·잔에 닿지 않는 높이·위치
        // 두 손으로 칩을 내 앞으로 모아 끌어옴. 왼손은 칩 더미 안쪽까지만 (예전엔 더미보다 10cm 바깥 = 맥주잔 바로 앞이라, 숙인 채 왼쪽 팔꿈치·팔뚝이 잔을 뚫고 지나갔음)
        P.rH = lerpV(lerpV(lerpV(restR, far.clone().add(v3(-0.12, 0, 0)), a), near.clone().add(v3(-0.22, 0, 0.03)), b), restR, c);
        P.lH = lerpV(lerpV(lerpV(restL, far.clone().add(v3(0.12, 0, 0)), a), near.clone().add(v3(-0.12, 0, 0.06)), b), restL, c);
        P.rRoll = -1.0 * a * (1 - c); P.lRoll = 1.0 * a * (1 - c); P.lean = 0.12 + 0.35 * a * (1 - b * 0.7);
        break;
      }
      case 'pushin': { // 자기 앞의 칩·카드를 손가락으로 앞(가운데)으로 밀어 넣기
        const ex = os.extra, k = ex.hand || 'l';
        const a = easeIO(seg(u, 0, 0.3)), b = easeIO(seg(u, 0.32, 0.68)), c = easeIO(seg(u, 0.72, 1));
        const rest = k === 'r' ? restR : restL;
        const dir = ex.to.clone().sub(ex.from).setY(0).normalize();
        const s0 = ex.from.clone().addScaledVector(dir, -0.09).add(v3(0, 0.06, 0)), s1 = ex.to.clone().addScaledVector(dir, -0.09).add(v3(0, 0.06, 0));
        const h = lerpV(lerpV(lerpV(rest, s0, a), s1, b), rest, c); h.y += Math.sin(c * Math.PI) * 0.04;
        P[k + 'H'] = h; P[k + 'Curl'] = 0.45; P.lean = 0.14 + 0.25 * a * (1 - c);
        break;
      }
      case 'throw': {
        // 쓰레기 던지기 (오른손): 어깨 뒤로 젖혀 → 앞으로 휙 (0.45에서 손을 펴며 놓음) → 제자리
        const rest = P.rH.clone();
        const wind = this.isSelf ? v3(-0.3, TABLE_Y + 0.38, -0.02) : v3(-0.26, TABLE_Y + 0.42, 0.14), rel = v3(-0.1, TABLE_Y + 0.36, 0.66); // 1인칭: 젖힌 손이 눈 바로 옆에서 화면을 크게 가리지 않게 눈보다 뒤로
        const a = easeIO(seg(u, 0, 0.32)), f = seg(u, 0.32, 0.47), c = easeIO(seg(u, 0.55, 1));
        const fw = 1 - Math.pow(1 - f, 3); // 빠르게 뻗고 끝에서 멈춤
        P.rH = lerpV(lerpV(lerpV(rest, wind, a), rel, fw), rest, c);
        P.rCurl = u < 0.44 ? 0.85 : 0.85 - 0.75 * Math.min(1, (u - 0.44) / 0.06) * (1 - c) - 0.0; // 쥐고 있다가 놓을 때 쫙 폄
        P.rPitch = -0.4 * a * (1 - fw) + 0.25 * fw * (1 - c); P.rRoll = -0.6;
        P.lean = (P.lean || 0) - 0.08 * a * (1 - fw) + 0.18 * fw * (1 - c); // 젖혔다가 앞으로 실림
        P.headPitch -= 0.05 * fw * (1 - c);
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
        const strike = T < 2.05 ? 0 : T < 2.33 ? Math.pow((T - 2.05) / 0.28, 1.6) : T < 2.9 ? 1 : 1 - easeIO(seg(T, 2.9, 3.3));
        const wind = easeIO(seg(T, 1.5, 2.05)) * (1 - strike); // 찍기 직전 더 크게 젖힘
        // 멀리 있는 손을 잡을수록 더 깊이 숙임
        const far = Math.max(0, Math.min(0.6, (Math.hypot(M0.x, M0.z) - 0.5) * 1.2));
        P.stand = st; P.fwd = 0.22 * st; P.lean = 0.25 + (0.45 + far) * reach - 0.2 * wind + 0.15 * strike; // fwd: 골반이 레일 바깥에 머물게 (더 나오면 다리가 레일·앞판을 뚫음)
        // M은 자리 기준 좌표 → 일어서며 앞으로 나온 root 기준으로 바꿔야 손이 정확히 그 자리에 닿음
        const off = v3(0, 0.38 * st, 0.22 * st), PL = this.punishLive, M = (PL ? PL.M : M0).clone().sub(off), S = (PL ? PL.S : S0).clone().sub(off);
        const restL = P.lH.clone(), restR = P.rH.clone();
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
        const kS = easeIO(seg(T, 1.45, 2.05)) * (1 - easeIO(seg(T, 2.9, 3.4)));
        P.lean = P.lean * (1 - kS) + lean1 * kS;
        P.rH = lerpV(restR, hi, raise);
        P.rH.add(v3(-0.06, 0, 0.16).multiplyScalar(Math.sin(raise * Math.PI) * (1 - strike) * (T < 2.05 ? 1 : 0))); // 치켜들 때 손을 몸 앞·바깥으로 크게 돌려 올림 (어깨 앞을 스치며 팔꿈치가 끝까지 접히지 않게)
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
        P.rCurl = 0.9 * Math.min(1, raise * 4); P.rGrip = Math.min(1, raise * 4); // 무기가 손에 나타나는 순간(들기 시작) 이미 주먹을 쥠 (예전엔 손이 펴진 채 무기가 손바닥 위에 떠 있었음)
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
        P.rAxisW = T < 2.05 ? easeIO(Math.min(1, raise * 2.2)) : easeIO(raise); // 무기를 쥐는 손 방향으로 천천히 넘어감 (예전 raise*4는 들기 시작 몇 프레임 만에 손이 40° 넘게 돌았음)
        this.punish = { raise, strike, M: M0, L, Lh, weapon: E.weapon, st, Sr: S.clone() };
        // 고개: 몸을 얼마나 숙였든 얼굴은 앞쪽 아래(잡은 딜러 손 쪽)를 봄 — 몸 기울기를 빼서 머리의 실제 각도를 맞춤
        // (예전엔 몸 기울기에 비례해 조금만 들어, 깊이 숙이면 고개가 가슴 쪽으로 푹 떨어져 얼굴이 안 보였음)
        const look = (this.punLook ?? 0.5) + 0.15 * strike - 0.1 * wind; // 머리가 실제로 아래를 보는 각도 (0 = 정면)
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
        const a = easeIO(seg(u, 0, 0.2)), c = easeIO(seg(u, 0.85, 1));
        const chin = this.headPoint(v3(-0.01, 0.0, 0.13));
        chin.y -= 0.05; chin.z += 0.02;
        // 턱 괴기: 주먹을 쥐고 손목을 아래팔과 일직선으로 세워 손등·검지 마디로 턱을 받침 (예전엔 손목이 거의 반대로
        // 접혀 손가락이 턱 아래로 축 늘어졌음)
        const k = a * (1 - c);
        P.rH = lerpV(lerpV(restR, chin, a), restR, c);
        P.rPitch = 0.2 * k; P.rRoll = 1.4 * k; P.rCurl = 0.8; P.rFist = k; P.rAlign = k;
        P.headRoll += 0.12 * a * (1 - c); P.headPitch -= 0.1 * a * (1 - c);
        P.headYaw += 0.15 * Math.sin(t * 0.8) * a * (1 - c);
        P.lean = 0.25;
        break;
      }
      case 'beer': {
        // 맥주 끼얹기: 마시기와 같은 길로 잔을 잡아 들고 → 몸 쪽으로 살짝 당겼다가 → 상대(os.extra.aim, 캐릭터 기준 좌표) 쪽으로 휙 뿌림
        // (0.47에 맥주가 잔을 떠남, world.splashBeer 와 맞춤) → 잔을 다시 컵홀더에 내려놓음
        const m0 = (this.mugPos || S.mug).clone();
        const grab = m0.clone().add(v3(this.mugGX ?? 0.065, this.mugGY ?? 0.065, 0)), above = grab.clone().add(v3(this.mugAX ?? 0.06, this.mugAY ?? 0.03, 0)), lift = grab.clone().add(v3(0, 0.15, -0.03));
        if (this.mugCorr && this.useMugCorr) { const cc = this.mugCorr; grab.add(cc); above.add(cc); lift.add(cc); }
        const over = m0.clone().add(v3(0.12, 0.22, -0.03));
        const aim = os.extra?.aim || v3(0, 1.1, 1.6);
        const d = v3(aim.x - lift.x, 0, aim.z - lift.z); if (d.lengthSq() < 1e-4) d.set(0, 0, 1); d.normalize();
        const wind = lift.clone().add(v3(-0.03, 0.04, 0)).addScaledVector(d, -0.09); // 뿌리기 전 몸 쪽으로 당김
        const fling = lift.clone().add(v3(-0.04, 0.1, 0)).addScaledVector(d, 0.27); // 상대 쪽으로 팔을 뻗음
        const K = [[0, restL], [0.06, over], [0.11, above], [0.17, grab], [0.26, lift], [0.38, wind], [0.47, fling], [0.6, fling], [0.72, lift], [0.8, grab], [0.84, grab], [0.89, above], [0.94, over], [1, restL]];
        let k = 0; while (k < K.length - 2 && u > K[k + 1][0]) k++;
        const f = seg(u, K[k][0], K[k + 1][0]);
        const h = lerpV(K[k][1], K[k + 1][1], K[k][0] === 0.38 ? 1 - Math.pow(1 - f, 3) : easeIO(f)); // 뿌릴 땐 빠르게 뻗고 끝에서 멈춤
        const hold = easeIO(seg(u, 0.1, 0.17)) * (1 - easeIO(seg(u, 0.81, 0.85)));
        P.lH = h; P.lRoll = (this.mugRoll ?? 1.8) * hold; P.lCurl = 0.3 + (this.mugCurl ?? 0.45) * easeIO(seg(u, 0.04, 0.11)) * (1 - easeIO(seg(u, 0.9, 0.96)));
        P.lThumb = (this.mugThumb ?? 0) * hold; P.lGrip = hold;
        P.mugHeld = easeIO(seg(u, 0.15, 0.19)) * (1 - easeIO(seg(u, 0.8, 0.83)));
        P.mugPour = easeIO(seg(u, 0.41, 0.48)) * (1 - easeIO(seg(u, 0.6, 0.7))); // 잔 입구를 상대 쪽으로 확 기울임
        P.mugAimYaw = Math.atan2(d.x, d.z);
        const wk = easeIO(seg(u, 0.26, 0.38)) * (1 - easeIO(seg(u, 0.38, 0.47))), fk = easeIO(seg(u, 0.38, 0.47)) * (1 - easeIO(seg(u, 0.6, 0.75)));
        P.lean = 0.1 - 0.05 * wk + 0.16 * fk;
        // 고개는 맞힐 사람 쪽으로 (내 시점은 화면이 크게 돌지 않게 조금만)
        const hk = easeIO(seg(u, 0.18, 0.34)) * (1 - easeIO(seg(u, 0.68, 0.86)));
        P.headYaw += (Math.atan2(aim.x, Math.max(0.2, aim.z)) - P.headYaw) * hk * (this.isSelf ? 0.3 : 0.8);
        break;
      }
      case 'wipe': {
        // 맥주를 맞은 뒤 오른손 손등으로 얼굴을 훔침
        const a = easeIO(seg(u, 0, 0.25)), c = easeIO(seg(u, 0.75, 1)), sw = easeIO(seg(u, 0.25, 0.75));
        const face = this.headPoint(v3(0.05 - 0.1 * sw, -0.04, 0.13));
        P.rH = lerpV(lerpV(restR, face, a), restR, c);
        P.rRoll = -1.2 * a * (1 - c); P.rPitch = 0.3 * a * (1 - c); P.rCurl = 0.55;
        P.headPitch += 0.15 * a * (1 - c); P.headYaw += (0.12 - 0.24 * sw) * a * (1 - c);
        P.lean = 0.16;
        break;
      }
      case 'drink': {
        // 잔 옆(몸 쪽이 아닌 옆)에서 위로 다가가 잡고 → 레일보다 높이 똑바로 들어 올린 뒤 → 입으로 (내려놓을 땐 역순)
        const m0 = (this.mugPos || S.mug).clone();
        const grab = m0.clone().add(v3(this.mugGX ?? 0.065, this.mugGY ?? 0.065, 0)), above = grab.clone().add(v3(this.mugAX ?? 0.06, this.mugAY ?? 0.03, 0)), lift = grab.clone().add(v3(0, 0.15, -0.03)); // 잔 바깥쪽 옆에서 손바닥을 잔 쪽으로 세워 감싸 쥠 (엄지가 위)
        const mouth = this.headPoint(this.isSelf ? (this.mouthS || v3(0.05, -0.05, 0.38)) : v3(0.02, -0.01, 0.24)); // 내 시점: 잔을 입 아래·옆으로 (거품이 화면 가운데를 가리지 않게) // 잔 입구가 입에 닿도록 손은 입보다 아래·앞
        if (this.mugCorr && this.useMugCorr) { const cc = this.mugCorr; grab.add(cc); above.add(cc); lift.add(cc); } // 손 안 잔 자리 = 컵홀더 잔 (월드에서 계산한 보정)
        const back = grab.clone().add(v3(0.05, 0.01, -0.01)); // 놓은 뒤엔 잔에서 바깥쪽으로 손을 뺌
        const over = m0.clone().add(v3(0.12, 0.22, -0.03)); // 잔 위를 높이 넘어 바깥쪽으로 → 옆에서 수평으로 다가가 감싸 쥠 (손마디가 잔 입구 위로 안 내려오게)
        // 잡을 땐 C자로 오므린 손이 잔 바로 위에서 수직으로 내려와 감싸고, 놓을 땐 수직으로 들어 올려 뺌
        const K = [[0, restL], [0.06, over], [0.11, above], [0.17, grab], [0.26, lift], [0.4, mouth], [0.66, mouth], [0.76, lift], [0.82, grab], [0.86, grab], [0.91, above], [0.95, over], [1, restL]];
        let k = 0; while (k < K.length - 2 && u > K[k + 1][0]) k++;
        const h = lerpV(K[k][1], K[k + 1][1], easeIO(seg(u, K[k][0], K[k + 1][0])));
        const hold = easeIO(seg(u, 0.1, 0.17)) * (1 - easeIO(seg(u, 0.83, 0.87)));
        P.lH = h; P.lRoll = (this.mugRoll ?? 1.8) * hold + 0.4 * (1 - hold) * Math.sin(Math.min(1, u * 8) * Math.PI / 2) * (u < 0.5 ? 1 : 0); P.lCurl = 0.3 + (this.mugCurl ?? 0.45) * easeIO(seg(u, 0.04, 0.11)) * (1 - easeIO(seg(u, 0.9, 0.96))); // 잔에 닿기 전에 손을 C자로 오므리고, 뺀 다음에 폄 (손가락이 잔 속으로 들어가지 않게)
        P.lThumb = (this.mugThumb ?? 0) * hold;
        P.lGrip = hold; // 손가락이 잔을 감싸 쥠
        P.mugHeld = easeIO(seg(u, 0.15, 0.19)) * (1 - easeIO(seg(u, 0.81, 0.84))); // 손이 잔에 닿은 뒤 쥐고, 내려놓은 뒤 놓음
        const b = easeIO(seg(u, 0.26, 0.4)), c = easeIO(seg(u, 0.66, 0.76));
        P.headPitch -= (this.isSelf ? (this.drinkTilt ?? 0.1) : 0.6) * b * (1 - c); // 내 시점은 고개를 조금만 젖힘 (많이 젖히면 화면이 천장을 보고 잔이 화면 밖으로 사라짐) // 잔을 들어 올리면 고개를 젖히고, 내리면 원래대로
        P.headYaw *= 1 - 0.8 * b * (1 - c);
        P.lean = 0.1 - (this.isSelf ? (this.drinkLean ?? 0.03) : 0.12) * b * (1 - c); // 내 시점: 몸을 뒤로 젖히지 않음 → 잔이 화면 아래 가운데에 보임
        break;
      }
    }
  }

  apply(C, t, dt) {
    // 딜러: 멀리 있는 카드에 손이 닿도록 옆으로 한 걸음 옮김
    this.basePos ||= this.root.position.clone();
    if (this.dealer) {
      this.root.position.x = this.basePos.x + (C.shiftX || 0) + (C.walkX || 0);
      this.root.position.z = this.basePos.z + (C.shiftZ || 0) + (C.fwd || 0) * 0.5 + (C.walkZ || 0); // 손목이 잡혀 테이블 쪽으로 끌려옴 / 교대 때 의자 앞에 섬
      this.root.position.y = this.basePos.y + (C.stand || 0) * 0.38;
      this.root.rotation.y = C.walkYaw || 0;
    } else {
      // 일어섬: 골반이 올라가고 테이블 쪽으로 다가감 (좌석 기준 +z가 테이블 방향)
      this.root.position.y = this.basePos.y + (C.stand || 0) * 0.38;
      this.root.position.z = this.basePos.z + (C.fwd || 0);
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
    if (this.mouth && (F || this.faceDrawn)) this.drawCartoonFace(F);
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
      hq.copy(!pq || Math.abs(q1.dot(pq)) >= Math.abs(q2.dot(pq)) ? q1 : q2);
      this.gripHq = hq.clone();
    } else { this.gripThumb = null; this.gripHq = null; }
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
