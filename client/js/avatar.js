// 실사 아바타 (Microsoft Rocketbox, MIT) — 기존 Character의 포즈 계산 결과로 뼈대를 움직임
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { asset } from './assets.js';
import { slimObj } from './slim.js';
import { tidyMesh } from './tidy.js';
import { SHADOW_ONLY } from './batch.js';
import { softReach, elbowPole, limitWrist, elbowMinDist, softMin } from './character.js';
import { loadPlayer, tintPlayer, cloneLook, lookOf, cache as playerCache } from './player-look.js';

export const PLAYER_AVATARS = ['Male_Adult_02', 'Female_Adult_01', 'Male_Adult_04', 'Female_Adult_04', 'Male_Adult_06',
  'Female_Adult_12', 'Male_Adult_09', 'Female_Adult_15', 'Male_Adult_12', 'Male_Adult_16'];
export const DEALER_AVATAR = 'Female_Adult_08'; // 딜러: 귀여운 인상의 성인 여성 (옷은 딜러답게 검은 상의로 텍스처를 바꿔 둠)

const isMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
const qp = (location.search.match(/[?&]q=(low|mid|high)/) || [])[1];
let saved = null; try { saved = localStorage.getItem('hn_quality'); } catch (e) {}
// 화질은 두 단계: 'mid'(화면에는 '높음') / 'low'(낮음). 예전 'high'는 'mid'로 취급
const q0 = qp || (['low', 'mid', 'high'].includes(saved) ? saved : null) || 'mid';
export const QUALITY = q0 === 'high' ? 'mid' : q0;
export const avatarsEnabled = true; // 화질 낮음도 고른 아바타 그대로 (면·그림을 줄인 가벼운 몸). 파일을 못 받으면 도형 캐릭터가 대신 보임

const cache = {};
const texLoader = new THREE.TextureLoader();
let maxAniso = 4;
export function setAnisotropy(n) { maxAniso = n; }

const pending = [];
function tex(url, srgb) {
  const t = new THREE.Texture();
  pending.push(texLoader.loadAsync(asset(url)).then(x => { t.image = x.image; t.needsUpdate = true; }).catch(() => {}));
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(4, maxAniso);
  return t;
}

// 사람 모델: 줄인 파일(.slim, tools/slim)이 있으면 그것을, 없으면 원래 FBX 를 읽음 (FBX 읽는 부품은 필요할 때만 받음)
const loadModel = (base, slim) => slimObj(base + slim, async () => {
  const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
  const loader = new FBXLoader(new THREE.LoadingManager()); // 기본 매니저를 건드리면 다른 텍스처까지 막힘
  // FBX 안의 원본 텍스처 경로(.tga)는 무시하고 변환해 둔 파일을 씀
  loader.manager.setURLModifier(u => (/\.(tga|png|jpe?g|dds|tif|bmp)$/i.test(u) ? 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' : u));
  return loader.loadAsync(asset(base + 'model.fbx'));
});

export function loadAvatar(name) {
  if (PLAYER_AVATARS.includes(name)) return loadPlayer(name, { quality: QUALITY, mobile: isMobile, aniso: maxAniso });
  if (cache[name]) return cache[name];
  const base = `avatars/${name}/`;
  cache[name] = loadModel(base, 'model.slim').then(obj => {
    const normal = QUALITY === 'mid' && !isMobile; // PC 화질 높음: 얼굴 주름·옷 주름 노멀맵 (휴대폰은 내려받기·메모리를 아끼려고 뺌)
    const mats = {};
    const make = part => {
      if (mats[part]) return mats[part];
      if (part === 'opacity') {
        mats[part] = new THREE.MeshStandardMaterial({ map: tex(base + 'opacity.webp', true), roughness: 0.8, alphaTest: 0.35, side: THREE.DoubleSide, alphaToCoverage: true });
      } else {
        const opts = {
          map: tex(`${base}${part}_color.jpg`, true),
          normalMap: normal ? tex(`${base}${part}_normal.jpg`, false) : null,
          roughness: part === 'head' ? 0.55 : 0.8, metalness: 0,
        };
        // 화질 높음: 어두운 방에서도 얼굴이 보이게 방 반사광을 더 받고, 피부는 빛이 살짝 스며 붉게 번지는 느낌(sheen)과 낮은 반사, 옷은 천처럼 가장자리가 은은하게
        mats[part] = QUALITY === 'mid'
          ? new THREE.MeshPhysicalMaterial({ ...opts, envMapIntensity: 2, ...(part === 'head'
            ? { roughness: 0.5, specularIntensity: 0.45, sheen: 0.45, sheenRoughness: 0.55, sheenColor: '#c9563c' }
            : { roughness: 0.82, specularIntensity: 0.4, sheen: 0.35, sheenRoughness: 0.8, sheenColor: '#6f6a64' }) })
          : new THREE.MeshStandardMaterial(opts);
      }
      return mats[part];
    };
    // FBX 파일마다 회색 주변광(AmbientLight)이 하나씩 딸려 와서, 사람이 늘수록 방 전체가 평평하게 밝아졌음 → 빼고 조명은 world.js에서만 정함
    const lights = []; obj.traverse(m => { if (m.isLight) lights.push(m); }); lights.forEach(l => l.removeFromParent());
    obj.traverse(m => {
      if (!m.isMesh) return;
      const list = Array.isArray(m.material) ? m.material : [m.material];
      const next = list.map(x => make(/opacity/i.test(x.name) ? 'opacity' : /head/i.test(x.name) ? 'head' : 'body'));
      m.material = Array.isArray(m.material) ? next : next[0];
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      if (!m.geometry.userData.dq) tidyMesh(m); // (줄인 파일은 이미 정리돼 있음) 같은 재질 조각을 한 번에 그리고, 겹친 점을 합침 (화면은 그대로)
    });
    // 텍스처까지 다 받은 뒤에 보여줌 (검은 실루엣 방지)
    const mine = pending.splice(0);
    return Promise.all(mine).then(() => obj);
  });
  return cache[name];
}

// 같은 몸을 몇 명이 쓰는지: 아무도 안 쓰면 그림·모양을 그래픽 메모리에서 내림 (받아 둔 파일은 남아 있어 다시 쓰면 바로 올라감)
const inUse = {};
export function holdAvatar(name) { inUse[name] = (inUse[name] || 0) + 1; }
export function releaseAvatar(name) {
  if (!name || --inUse[name] > 0) return;
  (playerCache[name] || cache[name])?.then(obj => { if (inUse[name] > 0) return; obj.traverse(m => { if (!m.isMesh) return; m.geometry.dispose(); [m.material].flat().forEach(x => { x.map?.dispose(); x.normalMap?.dispose(); lookOf(x)?.u.uK?.value?.dispose(); x.dispose(); }); }); });
}

// 모델만(재질 그대로) 받기: 사진 딜러처럼 재질을 딜러마다 따로 입히는 몸용. 기본 텍스처를 받지 않아 화질 낮음에서도 가벼움
const rawCache = {};
export function loadRawModel(name) {
  if (rawCache[name]) return rawCache[name];
  rawCache[name] = loadModel(`avatars/${name}/`, 'model.raw.slim').then(obj => {
    const lights = []; obj.traverse(m => { if (m.isLight) lights.push(m); }); lights.forEach(l => l.removeFromParent());
    obj.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; } });
    return obj;
  });
  rawCache[name].catch(() => { delete rawCache[name]; });
  return rawCache[name];
}

const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _pq = new THREE.Quaternion();
const _e = new THREE.Euler();
const _X = new THREE.Vector3(1, 0, 0), _Y = new THREE.Vector3(0, 1, 0);
const SCALE = 0.0105;
const ARM_BONES = /Forearm|_Hand|Finger/; // 1인칭: 아래팔·손만 (위팔까지 보이면 화면을 크게 가림)

const _p1 = new THREE.Vector3(), _p2 = new THREE.Vector3(), _p3 = new THREE.Vector3();
// 손 모양 모음 (라디안): 검지~새끼마다 [뿌리, 가운데, 끝마디 굽힘, 벌림(+ 엄지 쪽)] + 엄지 [뿌리 모음, 뿌리 굽힘, 뿌리 돌림, 첫 마디 굽힘, 첫 마디 눌림, 끝마디 굽힘]
export const HAND_POSES = {
  restR: [0.30, 0.44, 0.22, 0.03, 0.44, 0.54, 0.24, 0.00, 0.46, 0.56, 0.26, -0.01, 0.50, 0.58, 0.28, -0.03, 0.26, -0.06, 0.08, 0.24, 0, 0.22], // 레일에 손바닥을 얹고 손가락이 안쪽으로 늘어진 손
  restL: [0.27, 0.40, 0.21, 0.04, 0.38, 0.50, 0.24, 0.01, 0.43, 0.55, 0.26, -0.01, 0.52, 0.60, 0.28, -0.03, 0.28, -0.08, 0.09, 0.26, 0, 0.24],
  press: [0.667, 0.663, 0.28, 0.033, 0.467, 1.034, 0.3, -0.003, 0.587, 0.588, 0.32, -0.011, 0.644, 0.535, 0.34, -0.032, 0.235, 0.226, 0.179, 0.305, 0.054, 0.35], // 검지·중지 끝으로 카드를 누름
  pinch: [0.756, 0.631, 0.28, 0.048, 0.361, 1.065, 0.3, -0.053, 0.587, 0.763, 0.32, -0.011, 0.6, 0.66, 0.34, -0.03, -0.185, -0.142, 0.396, 0.256, 0.129, 0.35], // 엄지와 검지로 카드 옆을 집음
  push: [0.69, 0.871, 0.28, 0.024, 0.411, 1.255, 0.3, -0.004, 0.665, 0.842, 0.32, -0.004, 0.844, 0.475, 0.34, -0.021, 0.123, 0.177, 0.332, 0.229, 0.07, 0.35], // 손끝을 세워 칩 뒤를 밂
  cup: [0.527, 0.049, 0.247, 0.1, 0.376, 0.403, 0.3, 0.034, 0.33, 0.481, 0.32, -0.012, 0.331, 0.346, 0.34, -0.097, 0, 0.831, 0.269, 0.188, 0.159, 0.355], // 칩 더미를 옆·뒤에서 감쌈
  rwide: [0.176, 1.085, 0.28, -0.09, 0.258, 1.086, 0.296, 0.05, 0.822, 0.499, 0.947, 0.1, 0.972, 0.391, 0.34, -0.055, 0.292, 0.207, 0.082, 0.175, 0.009, 0.337], // 칩 리플: 나란한 두 더미를 엄지와 약지로 감쌈
  rtight: [0.256, 0.892, 0.28, 0.062, 0.236, 1.087, 0.089, 0.035, 0.722, 0.619, 0.3, 0.01, 0.917, 0.462, 0.34, -0.075, 0.025, 0.185, 0.386, 0.035, 0.11, 0.462], // 칩 리플: 끼워 합친 한 더미를 쥠
  drum: [0.593, 0.607, 0.28, 0.043, 0.247, 1.086, 0.3, 0.013, 0.472, 0.765, 0.32, -0.004, 0.801, 0.341, 0.34, -0.045, 0.023, 0.315, 0.199, 0.203, 0.115, 0.35], // 손가락 끝을 펠트에 세움 (톡톡)
  over: [0.729, 0.941, 0.35, 0.1, 0.315, 1.118, 0.129, 0.03, 0.538, 0.717, 1.059, -0.013, 0.785, 0.174, 0.35, -0.084, -0.185, 0.501, 0.725, 0.078, 0.547, 0.318], // 테이블 위 카드 뭉치를 위에서 엄지와 중지·약지로 짧은 변을 쥠
  flat: [0.393, 0.059, 0.08, 0.021, 0.255, 0.246, 0.08, -0.003, 0.21, 0.257, 0.08, -0.009, 0.151, 0.139, 0.08, -0.045, 0.085, -0.075, 0.051, 0.167, -0.03, 0.12], // 손을 펴서 테이블에 얹음
  deckL: [0.228, 0.62, -0.15, -0.027, 0.24, 1.031, -0.15, 0.1, 0.461, 0.87, -0.11, 0.004, 0.662, 0.269, 0.35, -0.1, 0.199, 0.245, 0.21, -0.333, -0.154, 1.183], // 딜러 왼손: 덱을 손바닥에 얹고 검지는 앞, 세 손가락은 오른쪽 옆, 엄지는 위
  mug: [0.932, 0.116, 0.066, 0.072, 0.761, 0.467, 0.05, 0.033, 0.653, 0.388, 0.122, 0.008, 0.156, 0.552, 0.157, -0.054, -0.583, 0.79, -0.588, -0.6, 0.359, 0.285], // 맥주잔 몸통을 바깥쪽에서 감싸 쥠
  ball: [0.705, 0.485, 0.35, 0.08, 0.316, 1.165, 0.35, 0.021, 0.65, 0.807, 0.35, -0.031, 0.948, 0.527, 0.35, -0.059, -0.054, 0.279, 0.606, 0.168, 0.208, 0.3], // 작은 공을 손끝으로 쥠, 턱을 받침
  palm: [0.10, 0.10, 0.06, 0.02, 0.10, 0.12, 0.06, 0.0, 0.12, 0.13, 0.06, -0.01, 0.16, 0.14, 0.06, -0.03, 0.08, 0.05, 0.10, 0.10, 0, 0.12], // 손가락을 모아 편 손 (박수·얼굴 닦기·탕)
  fist: [1.3, 1.62, 0.95, 0.02, 1.38, 1.68, 0.95, 0, 1.42, 1.66, 0.95, 0, 1.45, 1.6, 0.95, 0, 1.033, 0.021, 1.267, 1.167, 0.059, 0.7], // 엄지로 검지·중지를 덮은 주먹
  peekR: [0.107, 0.043, 0.28, -0.023, 0.032, 0.326, 0.3, -0.006, 0.166, 0.57, 0.32, -0.007, 0.586, 0.559, 0.34, -0.032, 0.348, 0.099, 0.109, 0.512, -0.282, 0.35],
  peekL: [0.17, 0.094, 0.28, 0.008, -0.061, 0.488, 0.3, 0.015, 0.474, 0.675, 0.32, -0.01, 0.492, 0.458, 0.34, -0.031, 0.22, 0.221, 0.139, 0.269, 0.085, 0.35],
  peekRs: [0.098, 0.602, -0.051, 0.077, 0.073, 0.794, 0.22, -0.009, 0.257, 0.275, 0.24, 0.058, 0.111, 0.187, 0.26, 0.103, 0.417, 0, 0.786, 0.382, 0.42, 0.3],
  peekLs: [0.34, 0.395, -0.034, 0.041, 0.255, 0.592, 0.218, -0.024, 0.218, 0.337, 0.24, 0.047, 0.001, 0.195, 0.258, 0.087, 0.054, 0.193, 0.473, -0.243, 0.165, 0.69],
};
// 톡톡: 새끼→약지→중지→검지 순서로 드르륵 두드리고 잠깐 쉼. f 손가락(1 검지~4 새끼)이 들린 정도(0 닿음), tapCount 는 지금까지 닿은 횟수(소리)
const TAP_T = 0.86, tapAt = f => 0.24 + (4 - f) * 0.082;
export function tapLift(t, f) { const x = ((t % TAP_T) - tapAt(f) + 0.24) / 0.24; return x > 0 && x < 1 ? Math.sin(Math.PI * Math.pow(x, 1.5)) : 0; }
export function tapCount(t) { const p = t % TAP_T; let n = Math.floor(t / TAP_T) * 4; for (let f = 1; f <= 4; f++) if (p >= tapAt(f)) n++; return n; }
// 이름, 또는 [모양, 모양, 섞는 정도], 또는 22개 값
const poseOf = p => { if (!p) return null; if (typeof p === 'string') return HAND_POSES[p]; if (typeof p[0] === 'number') return p; const a = poseOf(p[0]), b = poseOf(p[1]), m = p[2]; return m <= 0 ? a : m >= 1 ? b : a.map((x, i) => x + (b[i] - x) * m); };
const SEAT_FOOT = { p: { x: 0.11, z: 0.27 }, d: { x: 0.12, z: 0.42 } }; // 앉은 발목 자리 (자리 기준, 바닥에 고정)
const _iq = new THREE.Quaternion(), ease3 = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const TBL_Y = 0.78, TBL_A = 0.75, TBL_RF = 0.69; // 테이블 면 높이·직선 반길이·펠트 끝 반지름 (world.js와 같은 값)
function setWorldQuat(bone, qW) {
  bone.parent.getWorldQuaternion(_pq);
  bone.quaternion.copy(_pq.invert().multiply(qW));
  bone.updateMatrixWorld(true);
}
function rotateWorld(bone, axisW, ang) {
  bone.getWorldQuaternion(_q3);
  _q2.setFromAxisAngle(axisW, ang);
  setWorldQuat(bone, _q2.multiply(_q3));
}
function aim(bone, child, targetW) {
  bone.getWorldPosition(_a); child.getWorldPosition(_b);
  const cur = _b.sub(_a).normalize(), want = _c.copy(targetW).sub(_a).normalize();
  _q.setFromUnitVectors(cur, want);
  bone.getWorldQuaternion(_q3);
  setWorldQuat(bone, _q.multiply(_q3));
}

// 아래팔 겨누기: 쉬는 자세의 아래팔 방향에서 바로 돌리면(aim) 팔꿈치를 160° 가까이 접을 때 회전축이 불안정해
// 아래팔이 제 축으로 한 프레임에 수십~180° 휙 돌았음(응징 치켜들기·턱 괴기). 먼저 아래팔을 위팔과 일직선으로 맞춘 뒤
// 팔꿈치 경첩축(위팔×아래팔)으로만 접어서, 아래팔의 비틀림이 위팔을 따라 이어지게 함
const _h1 = new THREE.Vector3(), _h2 = new THREE.Vector3(), _h3 = new THREE.Vector3(), _hq = new THREE.Quaternion(), _hq2 = new THREE.Quaternion();
function aimHinge(upper, bone, child, targetW) {
  const Sp = upper.getWorldPosition(new THREE.Vector3()), Ep = bone.getWorldPosition(new THREE.Vector3()), Cp = child.getWorldPosition(new THREE.Vector3());
  const u = _h1.copy(Ep).sub(Sp).normalize(), cur = _h2.copy(Cp).sub(Ep).normalize(), want = _h3.copy(targetW).sub(Ep).normalize();
  _hq.setFromUnitVectors(cur, u); // 쉬는 자세의 작은 굽힘을 펴서 위팔과 일직선
  const n = u.clone().cross(want), s = n.length(), c = u.dot(want);
  if (s > 1e-6) _hq2.setFromAxisAngle(n.divideScalar(s), Math.atan2(s, c)); else _hq2.identity();
  bone.getWorldQuaternion(_q3);
  setWorldQuat(bone, _hq2.multiply(_hq).multiply(_q3));
}

// 아래팔 비틀림을 팔꿈치(0)에서 손목(1)까지 서서히: 뼈가 하나라 팔꿈치에서 통째로 돌아 살이 띠처럼 끊겨 보였음.
// 덜 비틀린 뼈 둘(0·절반)을 더 두고 아래팔 살을 자리에 따라 나눠 맡김 (딜러 실사 몸, dealers.js 가 붙임)
const _tq = new THREE.Quaternion();
function twistFore(w, fore) { w.bones.forEach((b, i) => { b.position.copy(fore.position); b.scale.copy(fore.scale); b.quaternion.copy(fore.quaternion).multiply(_tq.setFromAxisAngle(w.axis, -w.a * (1 - i * 0.5))); }); }
export function addForeTwist(body, mesh) {
  const sk = mesh.skeleton, g = mesh.geometry, T = body.foreTwist = {}, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, P = g.attributes.position;
  for (const S of ['R', 'L']) {
    const f = sk.bones.findIndex(b => b.name.endsWith(`${S}_Forearm`)), h = sk.bones.findIndex(b => b.name.endsWith(`${S}_Hand`)); if (f < 0 || h < 0) { body.foreTwist = null; return; }
    const at = i => new THREE.Vector3().setFromMatrixPosition(sk.boneInverses[i].clone().invert()), E = at(f), D = at(h).sub(E), l2 = D.lengthSq(), n0 = sk.bones.length;
    const bones = [0, 1].map(() => { const b = new THREE.Bone(); b.name = `twist${S}`; sk.bones[f].parent.add(b); return b; });
    T[S] = { bones, axis: new THREE.Vector3(1, 0, 0), a: 0 }; twistFore(T[S], sk.bones[f]);
    for (const b of bones) { sk.bones.push(b); sk.boneInverses.push(sk.boneInverses[f].clone()); }
    if (!g.userData.twisted) { const v = new THREE.Vector3(); for (let i = 0; i < SI.count; i++) {
      let w = 0, k; const L = [];
      for (k = 0; k < 4; k++) { const j = SI.getComponent(i, k), q = SW.getComponent(i, k); if (j === f) w += q; else if (q > 0) L.push([j, q]); }
      if (w <= 0) continue;
      const u = Math.min(1, Math.max(0, (v.fromBufferAttribute(P, i).sub(E).dot(D) / l2 - 0.06) / 0.86)) * 2;
      if (u < 1) L.push([n0, w * (1 - u)], [n0 + 1, w * u]); else L.push([n0 + 1, w * (2 - u)], [f, w * (u - 1)]);
      L.sort((a, b) => b[1] - a[1]); L.length = Math.min(4, L.length); const sum = L.reduce((a, b) => a + b[1], 0);
      for (k = 0; k < 4; k++) { SI.setComponent(i, k, L[k]?.[0] ?? 0); SW.setComponent(i, k, (L[k]?.[1] ?? 0) / sum); }
    } }
  }
  g.userData.twisted = true; sk.boneMatrices = null; sk.boneTexture?.dispose(); sk.boneTexture = null; sk.init();
}

// 위팔 롤: 쉬는 자세에서 바로 겨누면(aim) 팔을 머리 위로 들 때 쉬는 방향의 거의 반대쪽이라 위팔이 제 축으로
// 한 프레임에 크게 돌았음(응징 치켜들기·턱 괴기). 위팔의 굽힘축(로컬 z)을 IK 평면의 팔꿈치 경첩축에 맞춰 돌려,
// 팔 방향이 어디든 롤이 팔꿈치가 굽는 방향을 따라 이어지게 함 (팔꿈치 경첩축은 폴 벡터로 정해져 늘 연속)
function rollToHinge(upper, hingeW) {
  upper.getWorldQuaternion(_q3);
  const x = v3(1, 0, 0).applyQuaternion(_q3), z = v3(0, 0, 1).applyQuaternion(_q3);
  const h = hingeW.clone().addScaledVector(x, -hingeW.dot(x));
  if (h.lengthSq() < 1e-8) return;
  h.normalize();
  const ang = Math.atan2(z.clone().cross(h).dot(x), z.dot(h));
  setWorldQuat(upper, _q.setFromAxisAngle(x, ang).multiply(_q3));
}

export class AvatarBody {
  constructor(src, { firstPerson = false, back = 0.07, scale = 1, sitDrop = 0, sitFwd = 0 } = {}) {
    const model = this.model = SkeletonUtils.clone(src);
    model.scale.setScalar(SCALE * scale); // scale: 딜러처럼 테이블 끝까지 손을 뻗어야 하는 몸은 조금 키움
    if (model.userData.faceK) this.faceK = model.userData.faceK;
    if (model.userData.mood) this.mood = model.userData.mood; // 평소 표정 (플레이어)
    model.updateMatrixWorld(true);
    const B = this.B = {};
    model.traverse(o => { if (o.isBone) B[o.name.replace('Bip01_', '')] = o; });
    this.rest = new Map();
    this.restRel = new Map(); // 모델 기준 휴식 자세 방향
    const mq = model.getWorldQuaternion(new THREE.Quaternion()).invert();
    for (const b of Object.values(B)) {
      this.rest.set(b, b.quaternion.clone());
      this.restRel.set(b, mq.clone().multiply(b.getWorldQuaternion(new THREE.Quaternion())));
    }
    const P = n => B[n].getWorldPosition(new THREE.Vector3());
    this.len = {
      thigh: P('L_Thigh').distanceTo(P('L_Calf')), calf: P('L_Calf').distanceTo(P('L_Foot')),
      ua: P('L_UpperArm').distanceTo(P('L_Forearm')), fa: P('L_Forearm').distanceTo(P('L_Hand')),
    };
    // 손의 기준 좌표계(손가락 방향 z, 손등 y) 대비 손 뼈의 휴식 방향
    this.handOff = {};
    for (const [k, S] of [['r', 'R'], ['l', 'L']]) {
      const h = P(`${S}_Hand`), z = P(`${S}_Finger2`).sub(h).normalize();
      const idx = P(`${S}_Finger1`), pky = P(`${S}_Finger4`);
      const x = (k === 'l' ? pky.sub(idx) : idx.sub(pky));
      x.addScaledVector(z, -x.dot(z)).normalize();
      const y = z.clone().cross(x);
      const canon = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
      this.handOff[k] = canon.invert().multiply(this.restRel.get(B[`${S}_Hand`]));
    }
    // 앉은 자세: 골반 위치 (의자 좌판 위)
    const pelvis = P('Pelvis');
    this.footRest = { ankle: P('L_Foot'), toe: B.L_Toe0 ? P('L_Toe0') : null, knee: P('L_Calf'), hip: P('L_Thigh') };
    model.position.set(-pelvis.x, 0.585 - pelvis.y, -back - pelvis.z); // 의자 깊숙이 앉아 몸이 테이블 레일과 겹치지 않게
    // sitDrop·sitFwd: 앉아 있을 때만 몸을 조금 낮추고 테이블 쪽으로 당김 (사진 딜러: 팔이 짧아 쉴 때 팔이 쭉 펴지지 않게). 일어서면 0
    this.pos0 = model.position.clone(); this.sitDrop = sitDrop; this.sitFwd = sitFwd;
    this.pelRest = pelvis.clone(); this.scale0 = model.scale.x; // 일어섰을 때 키를 맞추려고 (standScale)
    this.standScale = Math.min(1, 1.05 / (scale * 1.05)); // 앉은 몸을 키운 딜러도 서면 플레이어와 같은 키 (예전: 다리가 바닥 아래로 13~17cm 파묻힘)
    this.extraLean = 0;
    if (firstPerson) this.splitFirstPerson();
  }

  // 1인칭: 팔만 보이고, 머리·몸통은 그림자만
  splitFirstPerson() {
    const meshes = [];
    this.model.traverse(m => { if (m.isSkinnedMesh) meshes.push(m); });
    for (const m of meshes) {
      const g = m.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
      const bones = m.skeleton.bones;
      // 팔뚝에 조금이라도 붙은 정점까지 포함 → 잘린 끝이 팔꿈치 너머 소매 속으로 들어가 단면이 보이지 않게
      const isArm = i => { let best = 0, bi = 0, fw = 0; for (let j = 0; j < 4; j++) { const w = sw.getComponent(i, j), b = bones[si.getComponent(i, j)]; if (w > best) { best = w; bi = si.getComponent(i, j); } if (/Forearm/.test(b.name)) fw += w; } return ARM_BONES.test(bones[bi].name) || fw > 0.04; };
      // 위팔도 어깨까지 모두 남김 → 칩을 밀 때처럼 팔을 뻗어 팔꿈치가 화면에 들어와도 소매가 잘린 단면이 보이지 않음 (예전엔 팔꿈치 조금 위까지만 남겨 통처럼 잘려 보였음)
      const bindPos = b => { const k = bones.indexOf(b); return k < 0 ? null : new THREE.Vector3().setFromMatrixPosition(m.skeleton.boneInverses[k].clone().invert()); };
      const near = [];
      for (const S of ['L', 'R']) {
        const fo = bones.find(b => b.name.endsWith(`${S}_Forearm`)), ha = bones.find(b => b.name.endsWith(`${S}_Hand`));
        const e = fo && bindPos(fo), h = ha && bindPos(ha);
        if (e && h) near.push({ e, r: e.distanceTo(h) * (this.fpUpper ?? 3), S });
      }
      const pv = new THREE.Vector3(), pos = g.attributes.position;
      const nearElbow = i => {
        let best = 0, bn = '';
        for (let j = 0; j < 4; j++) { const w = sw.getComponent(i, j); if (w > best) { best = w; bn = bones[si.getComponent(i, j)].name; } }
        if (!/UpperArm/.test(bn)) return false;
        pv.fromBufferAttribute(pos, i).applyMatrix4(m.bindMatrix);
        return near.some(n => bn.includes(`${n.S}_UpperArm`) && pv.distanceTo(n.e) < n.r);
      };
      const armV = new Uint8Array(g.attributes.position.count);
      for (let i = 0; i < armV.length; i++) armV[i] = isArm(i) || nearElbow(i) ? 1 : 0;
      const idx = g.index ? g.index.array : [...Array(g.attributes.position.count).keys()];
      const groups = g.groups.length ? g.groups : [{ start: 0, count: idx.length, materialIndex: 0 }];
      const keep = [], newGroups = [];
      for (const gr of groups) {
        const s = keep.length;
        for (let t = gr.start; t < gr.start + gr.count; t += 3) {
          if (armV[idx[t]] && armV[idx[t + 1]] && armV[idx[t + 2]]) keep.push(idx[t], idx[t + 1], idx[t + 2]);
        }
        newGroups.push({ start: s, count: keep.length - s, materialIndex: gr.materialIndex });
      }
      if (!keep.length) { m.layers.set(SHADOW_ONLY); (this.fpParts ||= []).push({ m, arms: null }); continue; } // 머리카락처럼 팔이 없는 조각
      const ag = g.clone(); ag.setIndex(keep); ag.clearGroups(); newGroups.forEach(x => ag.addGroup(x.start, x.count, x.materialIndex));
      const ds = mm => { const c = cloneLook(mm); c.side = THREE.DoubleSide; return c; }; // 소매 안쪽이 비어 보이지 않게 양면
      const arms = new THREE.SkinnedMesh(ag, Array.isArray(m.material) ? m.material.map(ds) : ds(m.material));
      arms.position.copy(m.position); arms.quaternion.copy(m.quaternion); arms.scale.copy(m.scale); // FBX 메시는 -90° 회전돼 있음
      arms.bind(m.skeleton, m.bindMatrix); arms.frustumCulled = false; arms.castShadow = false;
      m.parent.add(arms);
      m.layers.set(SHADOW_ONLY); // 몸 전체는 그림자만 (batch.js)
      (this.fpParts ||= []).push({ m, arms });
    }
  }

  // 이 사람만 쓰던 것 (1인칭 팔 모양, 뼈대 그림)
  dispose() {
    for (const p of this.fpParts || []) if (p.arms) { p.arms.geometry.dispose(); [p.arms.material].flat().forEach(m => m.dispose()); }
    this.model.traverse(m => { if (m.isSkinnedMesh) m.skeleton.dispose(); });
  }

  // 1인칭에서 잠깐 내 몸 전체를 보여 줌 (응징처럼 카메라가 몸 밖으로 빠지는 장면)
  showWholeBody(on) {
    if (!this.fpParts || this.fpWhole === on) return;
    this.fpWhole = on;
    for (const p of this.fpParts) { p.m.layers.set(on ? 0 : SHADOW_ONLY); if (p.arms) p.arms.visible = !on; }
  }

  // 머리 기준 점 (도형 머리 좌표계의 오프셋을 실사 머리에 맞춰 변환)
  headPoint(ch, off) {
    const hb = this.B.Head;
    const q = hb.getWorldQuaternion(new THREE.Quaternion()).multiply(this.restRel.get(hb).clone().invert());
    const p = hb.getWorldPosition(new THREE.Vector3()).add(off.clone().add(v3(0, -0.01, -0.05)).applyQuaternion(q));
    return ch.root.worldToLocal(p);
  }

  // 손바닥 중심과 손바닥이 향하는 방향 (캐릭터 root 기준)
  palm(ch, k) {
    const S = k === 'r' ? 'R' : 'L', B = this.B;
    const h = B[`${S}_Hand`].getWorldPosition(new THREE.Vector3()), f = B[`${S}_Finger2`].getWorldPosition(new THREE.Vector3());
    const p = h.lerp(f, 0.7);
    const q = ch.arms[k].hand.group.getWorldQuaternion(new THREE.Quaternion());
    const n = v3(0, -1, 0).applyQuaternion(q);
    const inv = ch.root.getWorldQuaternion(new THREE.Quaternion()).invert();
    return { p: ch.root.worldToLocal(p), n: n.applyQuaternion(inv) };
  }

  // 가운뎃손가락 끝 (루트 기준) — 칩을 손가락 끝으로 밀 때 사용
  fingertip(ch, k) {
    const S = k === 'r' ? 'R' : 'L', B = this.B;
    const a = B[`${S}_Finger21`], b = B[`${S}_Finger22`];
    if (!a || !b) return this.palm(ch, k).p;
    const pa = a.getWorldPosition(new THREE.Vector3()), pb = b.getWorldPosition(new THREE.Vector3());
    return ch.root.worldToLocal(pb.clone().add(pb.sub(pa)));
  }

  // 손가락 끝 자리 (세계 좌표). f: 't' 엄지, 'i' 검지, 'm' 중지, 'im' 검지·중지 사이, 'imr' 세 손가락, 'ti' 엄지·검지 사이
  tipOf(S, f = 'im') {
    const one = n => { const a = this.B[`${S}_Finger${n}1`].getWorldPosition(new THREE.Vector3()), b = this.B[`${S}_Finger${n}2`].getWorldPosition(new THREE.Vector3()); return b.clone().add(b.clone().sub(a).multiplyScalar(n ? 0.85 : 0.75)); };
    const L = [...f].map(c => one({ t: 0, i: 1, m: 2, r: 3, p: 4 }[c])), o = L[0]; for (let i = 1; i < L.length; i++) o.add(L[i]); return o.multiplyScalar(1 / L.length);
  }

  armBones(S) {
    const m = this._armB || (this._armB = {});
    if (!m[S]) { m[S] = []; (this.B[`${S}_Clavicle`] || this.B[`${S}_UpperArm`]).traverse(o => { if (o.isBone && this.rest.has(o)) m[S].push(o); }); }
    return m[S];
  }

  // 손가락 관절·끝이 테이블 면 아래로 들어간 깊이 (펠트 / 한 단 낮은 음료 칸 / 레일 윗면)
  fingerDip(S) {
    const B = this.B; let dip = 0;
    B[`${S}_Hand`].updateMatrixWorld(true);
    for (let f = 0; f <= 4; f++) {
      const a = B[`${S}_Finger${f}1`], b = B[`${S}_Finger${f}2`]; if (!a || !b) continue;
      const pa = a.getWorldPosition(_p1), pb = b.getWorldPosition(_p2);
      const tip = _p3.copy(pb).sub(pa).multiplyScalar(0.85).add(pb);
      for (const p of [pa, pb, tip]) {
        const d = Math.abs(p.x) <= TBL_A ? Math.abs(p.z) : Math.hypot(Math.abs(p.x) - TBL_A, p.z);
        let floor = d < TBL_RF ? TBL_Y + 0.007 : d < TBL_RF + 0.13 ? TBL_Y - 0.012 + 0.007 : -1;
        if (d > TBL_RF + 0.145 && d < TBL_RF + 0.255 && p.y > 0.8) floor = 0.835; // 레일 윗면 (모서리 너머로 늘어진 손가락은 빼고)
        if (floor > 0 && p.y < floor) dip = Math.max(dip, floor - p.y);
      }
    }
    return Math.min(dip, 0.08);
  }

  // 발 모양 (쉬는 자세에서 잰 값, 지금 크기 1배 기준 m): 발목 높이(신발 바닥에서), 발목에서 앞꿈치·발끝·뒤꿈치까지
  // 신발이 바뀌면(딜러 몸을 새로 받으면) 다시 잼
  footGeo() {
    const key = this.realMesh || this.model;
    if (this._fg?.key === key) return this._fg;
    let y0 = 1e9, z0 = 1e9, z1 = -1e9; const pts = [], t = new THREE.Vector3(), cur = [...this.rest.keys()].map(b => b.quaternion.clone());
    for (const [b, q] of this.rest) b.quaternion.copy(q);
    this.model.updateMatrixWorld(true);
    const inv = this.model.matrixWorld.clone().invert(), k = this.scale0;
    this.model.traverse(m => {
      if (!m.isSkinnedMesh || (this.realMesh && m !== this.realMesh)) return;
      const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight, f = m.skeleton.bones.map(b => /L_Foot|L_Toe/.test(b?.name || ''));
      for (let v = 0; v < si.count; v++) {
        let w = 0; for (let j = 0; j < 4; j++) if (f[si.getComponent(v, j)]) w += sw.getComponent(v, j);
        if (w < 0.6) continue;
        m.getVertexPosition(v, t); t.applyMatrix4(m.matrixWorld).applyMatrix4(inv);
        y0 = Math.min(y0, t.y * k); z0 = Math.min(z0, t.z * k); z1 = Math.max(z1, t.z * k); pts.push([t.z * k, t.y * k]);
      }
    });
    [...this.rest.keys()].forEach((b, i) => b.quaternion.copy(cur[i])); this.model.updateMatrixWorld(true);
    const A = this.footRest.ankle, T = this.footRest.toe;
    if (y0 > 1e8) { y0 = 0; z0 = A.z - 0.07; z1 = A.z + 0.2; }
    // 밑창 옆모습: 앞뒤 1.2cm 칸마다 가장 낮은 점 (발목 기준 [앞, 아래]) → 발을 기울여도 바닥에 정확히 닿게
    const n = 24, low = new Array(n).fill(null); for (const [z, y] of pts) { const i = Math.min(n - 1, Math.floor((z - z0) / (z1 - z0 + 1e-6) * n)); if (!low[i] || y < low[i][1]) low[i] = [z, y]; }
    const sole = low.filter(p => p && p[1] < y0 + 0.05).map(([z, y]) => [z - A.z, y - A.y]);
    return (this._fg = { key, sole: sole.length > 4 ? sole : [[z0 - A.z, y0 - A.y], [z1 - A.z, y0 - A.y]], ah: A.y - y0, jh: T ? Math.max(0.005, T.y - y0) : 0.02, ball: T ? T.z - A.z : 0.13, tip: z1 - A.z, heel: A.z - z0, leg: this.len.thigh + this.len.calf, hip: this.pelRest.y - y0, hw: Math.abs(this.footRest.hip.x) });
  }
  // 걸음 계획(gait.js)에 쓰는, 선 키에 맞춘 치수
  gaitGeo() {
    const g = this.footGeo(), k = this.standScale, o = {};
    for (const n of ['ah', 'jh', 'ball', 'tip', 'heel', 'leg', 'hip', 'hw']) o[n] = g[n] * k;
    o.sole = g.sole.map(p => [p[0] * k, p[1] * k]); o.sitH = 0.585 - this.sitDrop; return o;
  }
  // 다리: 발목을 ankle 에 놓고(yaw 로 향하고 pitch 만큼 발끝을 듦) 무릎은 pole 쪽으로 굽힘
  legIK(S, sx, ankle, rqF, pitch, toe, pole, twist, L) {
    const B = this.B, th = B[`${S}_Thigh`], ca = B[`${S}_Calf`], ft = B[`${S}_Foot`], hip = th.getWorldPosition(new THREE.Vector3());
    const d = ankle.clone().sub(hip), m = (L.thigh + L.calf) * 0.9985; let len = d.length(); if (len > m) { d.setLength(m); len = m; }
    const dir = d.clone().normalize(), x = (L.thigh * L.thigh - L.calf * L.calf + len * len) / (2 * len), h = Math.sqrt(Math.max(0, L.thigh * L.thigh - x * x));
    const perp = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize(), knee = hip.clone().addScaledVector(dir, x).addScaledVector(perp, h);
    if (twist) { rotateWorld(th, _Y, twist * 0.55); rotateWorld(ca, _Y, twist * 0.25); } // 발이 골반과 다른 쪽을 보면 허벅지·종아리가 나눠 돎
    aim(th, ca, knee); aim(ca, ft, hip.clone().add(d));
    setWorldQuat(ft, rqF.clone().multiply(_q2.setFromAxisAngle(_X, -pitch)).multiply(this.restRel.get(ft)));
    const tb = B[`${S}_Toe0`]; if (tb && toe) setWorldQuat(tb, rqF.clone().multiply(_q2.setFromAxisAngle(_X, -(pitch + toe))).multiply(this.restRel.get(tb))); // 뒤꿈치를 들어도 발가락은 바닥에 붙음
  }

  // ---------- 표정 (웹캠 표정을 켠 사람) ----------
  // Rocketbox 아바타 얼굴 뼈(턱·입꼬리·입술·볼·눈꺼풀·눈썹)를 움직여 표정을 만듦. 블렌드셰이프(모프)는 없는 모델이라 뼈로 함
  // 움직임은 '머리 쉬는 자세' 좌표(x 왼쪽, y 위, z 앞, 단위 m)로 정하고 각 뼈의 부모 좌표로 바꿔 넣음 → 고개를 돌려도 같이 따라감
  // F: { jaw, smile, frown, pucker, blinkL, blinkR, brow } (face-core.js). 없거나 0이면 쉬는 얼굴 그대로
  faceRig() {
    if (this._face !== undefined) return this._face;
    const B = this.B, need = ['MJaw', 'LMouthCorner', 'RMouthCorner', 'LEyeBlinkTop', 'REyeBlinkTop'];
    if (!need.every(n => B[n])) return (this._face = null);
    const rig = { bones: [] };
    for (const n of ['MJaw', 'LMouthCorner', 'RMouthCorner', 'MUpperLip', 'MBottomLip', 'LMouthBottom', 'RMouthBottom', 'LCheek', 'RCheek', 'LCaninus', 'RCaninus',
      'LEyeBlinkTop', 'REyeBlinkTop', 'LEyeBlinkBottom', 'REyeBlinkBottom', 'LInnerEyebrow', 'RInnerEyebrow', 'LOuterEyebrow', 'ROuterEyebrow', 'MMiddleEyebrow']) {
      const b = B[n]; if (!b) continue;
      // 부모 쉬는 자세 방향(모델 기준)의 역 → 모델 기준 이동을 부모 좌표로 바꿈. 부모 크기는 모델 크기(SCALE)와 같음
      rig[n] = { b, pInv: this.restRel.get(b.parent)?.clone().invert() || new THREE.Quaternion(), pos: b.position.clone(), q: this.rest.get(b).clone(), pRel: this.restRel.get(b.parent)?.clone() || new THREE.Quaternion() };
      rig.bones.push(rig[n]);
    }
    return (this._face = rig);
  }
  applyFace(F) {
    const R = this.faceRig(); if (!R) return;
    for (const r of R.bones) { r.b.position.copy(r.pos); r.b.quaternion.copy(r.q); }
    if (!F) return;
    // 머리 쉬는 자세 좌표에서의 이동(m) → 뼈 부모 좌표
    const mv = (n, x, y, z) => { const r = R[n]; if (!r) return; r.b.position.add(_a.set(x, y, z).applyQuaternion(r.pInv).divideScalar(this.model.scale.x)); };
    // 머리 쉬는 자세 좌표의 축으로 회전 (뼈 자기 자리에서)
    const rot = (n, ax, ang) => { const r = R[n]; if (!r || !ang) return; _q2.setFromAxisAngle(ax, ang); r.b.quaternion.copy(r.pInv).multiply(_q2).multiply(r.pRel).multiply(r.q); };
    const jaw = F.jaw || 0, sm0 = F.smile || 0, sm = sm0, fr = F.frown || 0, pk = F.pucker || 0, br = F.brow || 0, lop = F.lop || 0; // lop: 왼쪽 입꼬리·눈썹이 더 올라가는 정도 (사람 얼굴은 좌우가 꼭 같지 않음)
    const FX = this.faceK || {};
    // 턱: 아래로 벌림 (최대 약 16°). 입술을 오므리면 덜 벌어짐
    rot('MJaw', _X, (FX.jaw ?? 0.28) * jaw * (1 - 0.3 * pk));
    // 입꼬리: 웃으면 위·바깥·뒤로, 찡그리면 아래로, 오므리면 가운데·앞으로. 입을 벌리면 턱을 따라 조금 내려감
    for (const [S, sx] of [['L', 1], ['R', -1]]) {
      const k = FX.mouth ?? 1, sm = sm0 * (1 + sx * lop);
      mv(S + 'MouthCorner', k * sx * (0.0085 * sm - 0.012 * pk), k * (0.0075 * sm - 0.0055 * fr * (1 - 0.5 * sx * lop) - 0.006 * jaw), k * (-0.0045 * sm + 0.007 * pk));
      mv(S + 'MouthBottom', k * sx * (0.003 * sm - 0.006 * pk), k * 0.0015 * sm, k * 0.005 * pk);
      const ck = FX.cheek ?? 1; // 딜러: 입꼬리만 당기지 않고 광대·볼이 함께 올라가게 (dealers.js dressDealer)
      mv(S + 'Cheek', sx * 0.001 * sm * ck, 0.0045 * sm * ck, 0.002 * sm * ck);
      mv(S + 'Caninus', sx * 0.002 * sm, 0.002 * sm * ck, 0.0006 * sm * (ck - 1));
      // 웃을 때 아래 눈꺼풀이 살짝 올라감 (눈웃음)
      mv(S + 'EyeBlinkBottom', 0, 0.0012 * sm * (FX.lidUp ?? 1), 0);
    }
    mv('MUpperLip', 0, 0.001 * sm, 0.0065 * pk);
    mv('MBottomLip', 0, 0.001 * pk, 0.0065 * pk);
    // 눈꺼풀: 위 눈꺼풀을 눈 앞으로 내리고 아래 눈꺼풀을 조금 올림
    for (const [S, v] of [['L', F.blinkL || 0], ['R', F.blinkR || 0]]) {
      if (!v) continue;
      const K = FX.blink || { y: -0.0105, z: 0.0015, by: 0.002 };
      mv(S + 'EyeBlinkTop', 0, K.y * v, K.z * v);
      mv(S + 'EyeBlinkBottom', 0, K.by * v, 0);
    }
    // 눈썹: 올리면 위로(안쪽이 더), 찡그리면 아래·가운데로
    const up = Math.max(0, br), dn = Math.max(0, -br);
    for (const [S, sx] of [['L', 1], ['R', -1]]) {
      mv(S + 'InnerEyebrow', -sx * 0.002 * dn, 0.006 * up - 0.004 * dn, 0);
      mv(S + 'OuterEyebrow', 0, 0.004 * up - 0.002 * dn + 0.0016 * sx * lop, 0);
    }
    mv('MMiddleEyebrow', 0, 0.004 * up - 0.003 * dn, 0);
  }

  drive(ch, C, t, dt) {
    this.frame = (this.frame || 0) + 1;
    const B = this.B, root = ch.root, g = C.walk; // g: 걷는 중이면 이번 순간의 온몸 자세 (gait.js)
    if (g) this.elbowP = this.inertQ = this.handQp = this.twistE0 = null; // 걷는 동안엔 손 이음을 쓰지 않음 → 걷기 전에 기억해 둔 팔꿈치·손 방향이 앉은 뒤에 되살아나 손이 튀지 않게 비움
    if (g) { // 걸을 때: 골반이 계획한 자리(root 원점)에 오게 하고, 서면 플레이어와 같은 키로
      const f = 1 + (this.standScale - 1) * g.size, pr = this.pelRest, end = 1 - g.lap;
      this.model.scale.setScalar(this.scale0 * f);
      this.model.position.set(-pr.x * f, 0.585 - this.sitDrop * (1 - g.up) - pr.y * f, -pr.z * f + (this.pos0.z + pr.z + this.sitFwd) * end);
      this.scaled = f;
    } else {
      if (this.scaled) { this.scaled = 0; this.model.scale.setScalar(this.scale0); this.model.position.copy(this.pos0); }
      if (this.sitDrop || this.sitFwd) { const s = 1 - Math.min(1, C.stand || 0); this.model.position.set(this.pos0.x, this.pos0.y - this.sitDrop * s, this.pos0.z + this.sitFwd * s); }
    }
    for (const [b, q] of this.rest) b.quaternion.copy(q);
    this.model.updateMatrixWorld(true);
    const rq = root.getWorldQuaternion(new THREE.Quaternion());
    const X = v3(1, 0, 0).applyQuaternion(rq), Y = v3(0, 1, 0).applyQuaternion(rq), Z = v3(0, 0, 1).applyQuaternion(rq);
    const kf = this.scaled || 1, L = kf === 1 ? this.len : { thigh: this.len.thigh * kf, calf: this.len.calf * kf, ua: this.len.ua * kf, fa: this.len.fa * kf };
    if (g) { // 걸을 때 골반: 앞으로 나간 다리 쪽이 앞으로 돌고, 떠 있는 발 쪽이 조금 내려감. 어깨는 반대로 돌아 균형을 잡음
      rotateWorld(B.Pelvis, Y, g.pYaw); rotateWorld(B.Pelvis, Z, g.roll);
      rotateWorld(B.Spine, Z, -g.roll * 1.1); rotateWorld(B.Spine, Y, (g.cYaw - g.pYaw) * 0.35); rotateWorld(B.Spine1, Y, (g.cYaw - g.pYaw) * 0.35); rotateWorld(B.Spine2, Y, (g.cYaw - g.pYaw) * 0.3);
    }

    // 상체 숙이기 (팔이 안 닿으면 조금 더 숙임)
    const lean = Math.min(1.5, C.lean + this.extraLean);
    // 서서 숙일 때는 허리(골반)부터 접혀야 자연스러움 → 앉아 있을 땐 등만, 서면 절반 가까이를 골반이 맡음
    // 앉아서 앞으로 숙일 때도 등만 둥글게 말지 않고 골반이 먼저 조금 넘어감
    const stK = Math.min(1, C.stand || 0), hipK = B.Pelvis ? (g ? 0.55 : 0.6 * stK + (1 - stK) * 0.38 * Math.max(0, lean - 0.12) / Math.max(0.12, lean)) : 0;
    if (hipK) rotateWorld(B.Pelvis, X, lean * hipK);
    const sk = 1 - hipK;
    rotateWorld(B.Spine, X, lean * 0.3 * sk);
    rotateWorld(B.Spine1, X, lean * 0.35 * sk);
    rotateWorld(B.Spine2, X, lean * 0.35 * sk);
    if (C.side) for (const [n, f] of [['Spine', 0.3], ['Spine1', 0.35], ['Spine2', 0.35]]) rotateWorld(B[n], Z, -C.side * f); // 옆으로 기울임 (딜러가 보드 끝까지 손을 뻗을 때)
    // 한 손만 멀리 뻗으면 그쪽 어깨가 앞으로 나가게 가슴을 돌림 (사람은 팔만 쭉 펴지 않고 어깨부터 나감). 고개는 아래에서 다시 정면을 보게 함
    if (!g) {
      const dz = (C.lH.z - C.rH.z) + 0.3 * (C.lH.x + C.rH.x), tw = -0.34 * Math.tanh(dz * 1.6) * (1 - 0.6 * stK) + (C.twist || 0);
      if (Math.abs(tw) > 1e-3) { rotateWorld(B.Spine, Y, tw * 0.25); rotateWorld(B.Spine1, Y, tw * 0.35); rotateWorld(B.Spine2, Y, tw * 0.4); }
    }
    // 딜러 숨쉬기: 가슴(Spine2)이 살짝 펴지고 양 어깨(쇄골)가 조금 올라갔다 내려옴. 들숨이 날숨보다 조금 짧은 4~5초 주기
    // 팔은 아래에서 손 목표로 다시 풀어서 손 위치는 그대로, 고개는 아래에서 다시 방향을 정해서 흔들리지 않음
    if (!g) {
      const ph = (t * 0.23 + (ch.seed || 0) * 0.37) % 1, br = ph < 0.42 ? 0.5 - 0.5 * Math.cos(Math.PI * ph / 0.42) : 0.5 + 0.5 * Math.cos(Math.PI * (ph - 0.42) / 0.58);
      const BR = this.breathK || (ch.dealer ? { chest: 0.022, clav: 0.035 } : { chest: 0.018, clav: 0.028 });
      rotateWorld(B.Spine2, X, -BR.chest * br);
      for (const [S, sx] of [['L', 1], ['R', -1]]) if (B[`${S}_Clavicle`]) rotateWorld(B[`${S}_Clavicle`], Z, sx * BR.clav * br);
      this.breath = br;
    }
    const qLean = new THREE.Quaternion().setFromAxisAngle(v3(1, 0, 0), lean);
    const headQ = (f, bone) => rq.clone().multiply(qLean).multiply(_q2.setFromEuler(_e.set(C.headPitch * f, C.headYaw * f, C.headRoll * f, 'YXZ'))).multiply(this.restRel.get(bone));
    setWorldQuat(B.Neck, headQ(0.4, B.Neck));
    setWorldQuat(B.Head, headQ(1, B.Head));
    // 눈동자 (웹캠 시선 추적을 켠 사람): 고개 기준으로 눈알 뼈만 조금 더 돌림
    // eyeFix [안쪽, 위] 라디안: 얼굴을 새로 만든 딜러는 눈알의 쉬는 방향이 새 얼굴과 어긋나 바깥·아래를 봄 → 딜러마다 바로잡음 (dealer.json eyes)
    const EF = this.eyeFix;
    if ((C.eyeYaw || C.eyePitch || EF) && B.LEye && B.REye) {
      for (const eb of [B.LEye, B.REye]) {
        _q3.setFromEuler(_e.set((C.eyePitch || 0) - (EF?.[1] || 0), (C.eyeYaw || 0) + (EF?.[0] || 0) * (eb === B.LEye ? -1 : 1), 0, 'YXZ'));
        setWorldQuat(eb, headQ(1, eb).multiply(_q3.clone().multiply(this.restRel.get(eb)).premultiply(this.restRel.get(eb).clone().invert())));
      }
    }

    // 표정 (웹캠 표정을 켠 사람): 얼굴 뼈. 한 번 움직였으면 표정이 꺼진 뒤 한 번 더 불러 쉬는 얼굴로 되돌림
    if (ch.face || this.faceOn) { this.applyFace(ch.face); this.faceOn = !!ch.face; }

    // 다리: 발은 늘 바닥의 정해진 자리에 붙이고(발목 높이 = 신발 바닥이 바닥에 닿는 높이) 무릎을 거기 맞춤
    // (예전: 골반에서 다리 길이만큼 내려 발이 바닥 아래로 묻히거나 공중에 떴음)
    const fg = this.footGeo(), par = root.parent, pq = par.getWorldQuaternion(new THREE.Quaternion()), base = ch.dealer ? ch.basePos || root.position : null;
    const toW = (x, y, z) => { const p = v3(x, y, z); if (base) { p.x += base.x; p.z += base.z; } return par.localToWorld(p); };
    for (const [S, sx] of [['L', 1], ['R', -1]]) {
      if (g) {
        const f = g[S], qF = pq.clone().multiply(new THREE.Quaternion().setFromAxisAngle(_Y, f.yaw)), dk = kf - this.standScale, ah = fg.ah * dk, bk = fg.ball * dk * 0.5; // 키가 커지며 발도 커지는 만큼 앞뒤로 나눔
        const dy = Math.atan2(Math.sin(f.yaw - g.yaw), Math.cos(f.yaw - g.yaw)), pole = v3(Math.sin(g.yaw + dy * 0.6), 0, Math.cos(g.yaw + dy * 0.6)).applyQuaternion(pq).addScaledVector(Y, 1 - g.up).addScaledVector(X, sx * 0.12);
        this.legIK(S, sx, toW(f.x - Math.sin(f.yaw) * bk, f.y + ah, f.z - Math.cos(f.yaw) * bk), qF, f.pitch, f.toe, pole, dy, L);
      } else {
        const st = Math.min(1, C.stand || 0), F = SEAT_FOOT[ch.dealer ? 'd' : 'p'], tw = sx * 0.1;
        this.legIK(S, sx, toW(sx * F.x, fg.ah, F.z), pq.clone().multiply(new THREE.Quaternion().setFromAxisAngle(_Y, tw)), 0, 0, Z.clone().addScaledVector(Y, 1 - 0.9 * st).addScaledVector(X, sx * 0.12), tw, L);
      }
    }

    // 팔: 2본 IK + 손 방향 + 손가락
    let deficit = 0;
    for (const [k, S, sx] of [['r', 'R', -1], ['l', 'L', 1]]) {
      const up = B[`${S}_UpperArm`], fore = B[`${S}_Forearm`], hand = B[`${S}_Hand`];
      const shift = v3(0, 0, 0), aimT = v3(0, 0, 0);
      // 손 모양: 동작이 고른 모양(HAND_POSES)으로 천천히 바뀜
      const po = poseOf(C[k + 'Pose']), hs = (this.handS ||= { r: { w: 0, a: null }, l: { w: 0, a: null } })[k];
      { const q = 1 - Math.exp(-dt * 16), wt = po ? C[k + 'PoseW'] ?? 1 : 0; if (po) { if (!hs.a || hs.w < 0.01) hs.a = po.slice(); else for (let i = 0; i < 22; i++) hs.a[i] += (po[i] - hs.a[i]) * q; } hs.w += (wt - hs.w) * q; if (hs.w < 0.002 && !po) hs.w = 0; }
      const ps = hs.a, pw = hs.w;
      const solve = raiseY => {
      let Sp = up.getWorldPosition(new THREE.Vector3());
      // 실제 손은 도형 손보다 길어서 손목을 손 길이 차이만큼 뒤로 (손끝 위치를 맞춤)
      const canonW = ch.arms[k].hand.group.getWorldQuaternion(new THREE.Quaternion());
      let T = root.localToWorld(C[k + 'H'].clone()).addScaledVector(v3(0, 0, 1).applyQuaternion(canonW), -0.055);
      T.add(shift); T.y += raiseY;
      // 걸을 때: 팔을 어깨에서 힘 빼고 늘어뜨려 앞뒤로 흔듦 (팔꿈치는 살짝 굽고, 손은 아래팔을 따라 아래로, 손등은 바깥 앞쪽)
      // (예전: 손목을 꺾은 채 두 손을 앞으로 내밀고 걸었음)
      const hw = g ? g.hang * (k === 'l' ? 1 - g.hold : 1) : 0; let Eh = null;
      if (hw > 0) {
        const sw = k === 'r' ? g.rSw : g.lSw, el = 0.24 + 0.55 * Math.max(0, sw), ab = g.abd ?? 0.2, cy = g.cYaw * 0.6;
        const Zc = Z.clone().multiplyScalar(Math.cos(cy)).addScaledVector(X, Math.sin(cy)), dirA = (a, o) => Y.clone().multiplyScalar(-Math.cos(a)).addScaledVector(Zc, Math.sin(a)).addScaledVector(X, sx * o).normalize();
        Eh = Sp.clone().addScaledVector(dirA(sw, ab), L.ua); const fd = dirA(sw + el, ab * 0.35), Th = Eh.clone().addScaledVector(fd, L.fa);
        T.lerp(Th, hw);
        const zz = fd.clone().addScaledVector(Zc, 0.12).normalize(), yy = X.clone().multiplyScalar(sx * 0.8).addScaledVector(Zc, 0.5); yy.addScaledVector(zz, -yy.dot(zz)).normalize();
        canonW.slerp(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(yy.clone().cross(zz), yy, zz)), hw);
      }
      // 손목 자리·방향을 직접 정하는 동작 (잔 들기·던지기·박수): 자리 기준 p(손목), q(손 방향), w·qw 섞는 정도
      const gr = C[k + 'Grab'];
      if (gr) { if (gr.p && gr.w > 0) T.lerp(root.localToWorld(gr.p.clone()).add(shift).addScaledVector(Y, raiseY), gr.w); const qw = gr.qw ?? gr.w; if (qw > 0) canonW.slerp(rq.clone().multiply(gr.q), qw); }
      aimT.copy(T); aimT.y -= raiseY;
      let d = T.clone().sub(Sp), dist = d.length();
      const max = (L.ua + L.fa) * 0.995;
      // 팔이 모자라면 어깨(쇄골)를 목표 쪽으로 내밀어 조금 더 뻗음 (사람이 멀리 있는 걸 잡을 때처럼, 최대 약 25°)
      const clav = B[`${S}_Clavicle`];
      // 딜러: 팔을 앞·위로 들수록 쇄골도 같이 조금 내밀고 들어 줌 (사람 어깨는 팔 드는 각의 1/3쯤을 어깨뼈가 맡음)
      // → 위팔 관절에서 꺾이는 각이 줄어 어깨 위·앞이 접히는 자국이 덜 생김. 팔이 아래로 내려가 있을 때(쉴 때)는 그대로
      if (ch.dealer && clav) {
        const raise = d.angleTo(Y.clone().negate()), share = (this.shoulderK ?? 0.28) * Math.max(0, raise - 0.75);
        if (share > 0.002) {
          const Cp = clav.getWorldPosition(new THREE.Vector3()), cu = Sp.clone().sub(Cp), ct = T.clone().sub(Cp), ax = cu.clone().cross(ct);
          if (ax.lengthSq() > 1e-8) {
            rotateWorld(clav, ax.normalize(), Math.min(0.2, share, cu.angleTo(ct)));
            Sp = up.getWorldPosition(new THREE.Vector3()); d = T.clone().sub(Sp); dist = d.length();
          }
        }
      }
      const cmf = max * (ch.reachComfort ?? 0.92); // 팔꿈치가 살짝 굽은 채로 닿는 길이. 넘으면 어깨를 내밀고, 그래도 모자라면 몸을 더 숙임 (팔이 막대처럼 펴지지 않게)
      if (dist > cmf && clav && !hw) {
        const Cp = clav.getWorldPosition(new THREE.Vector3()), cu = Sp.clone().sub(Cp), ct = T.clone().sub(Cp);
        const ax = cu.clone().cross(ct), cl = cu.length();
        if (ax.lengthSq() > 1e-8 && cl > 0.01) {
          const e = dist - cmf;
          rotateWorld(clav, ax.normalize(), Math.min(0.42 * (1 - Math.exp(-e / cl / 0.42)), cu.angleTo(ct)));
          Sp = up.getWorldPosition(new THREE.Vector3()); d = T.clone().sub(Sp); dist = d.length();
        }
      }
      if (dist > max) deficit = Math.max(deficit, dist - max);
      if (!ch.dealer && !hw) deficit = Math.max(deficit, dist - cmf * 1.03);
      // 딜러: 팔을 끝까지 쭉 펴서 닿는 자리면 몸을 조금 더 숙여 팔꿈치가 살짝 굽은 채로 닿게 (뻣뻣해 보이지 않게)
      if (ch.dealer && !C.stand && !g) deficit = Math.max(deficit, (dist - max * (ch.reachComfort ?? 0.9)) * 0.6);
      if (ch.softReach && dist > max - 0.07) { dist = softReach(dist, max); d.setLength(dist); T = Sp.clone().add(d); } // 세리머니 등: 팔 끝에서 손이 뚝 멈추지 않게
      if (dist > max) { d.setLength(max); dist = max; T = Sp.clone().add(d); }
      const dmin = elbowMinDist(L.ua, L.fa); // 팔꿈치가 끝까지 접히지 않게 (안쪽 각 30°까지)
      if (dist < dmin + 0.04) { dist = softMin(dist, dmin); d.setLength(dist); T = Sp.clone().add(d); }
      const dir = d.clone().normalize();
      const x = (L.ua * L.ua - L.fa * L.fa + dist * dist) / (2 * dist);
      const h = Math.sqrt(Math.max(0, L.ua * L.ua - x * x));
      const lift = C.peekV || 0; // 카드 볼 때는 팔꿈치를 옆으로 벌려 팔뚝이 테이블에 낮게 깔리게
      const eo = C.elbowOut || 0; // 덱 섞기: 팔꿈치를 옆으로 벌려 팔이 자연스럽게 접힘
      const pole = elbowPole(v3(sx * (0.9 + 0.9 * lift + 0.9 * eo), -1 + 0.6 * lift + 0.35 * eo, -0.35 - 0.2 * eo).applyQuaternion(rq).normalize(), dir, v3(sx * 0.3, -1, 0.8).applyQuaternion(rq).normalize());
      if (Eh) pole.lerp(Eh.clone().sub(Sp).addScaledVector(Z, -0.02).normalize(), hw).normalize();
      const perp = pole.sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
      if (!g && !this.noInertia) { // 팔꿈치가 향하는 쪽은 초당 11라디안까지만 돎 (손이 어깨 가까이 지나갈 때 팔꿈치가 한 프레임에 반대로 뒤집히지 않게)
        const Lq = ((this.elbowP ||= {})[k] ||= { f: -1, prev: null, cur: null }); if (Lq.f !== this.frame) { Lq.f = this.frame; Lq.prev = Lq.cur; }
        if (Lq.prev) {
          const pv = Lq.prev.clone().applyQuaternion(rq); pv.addScaledVector(dir, -pv.dot(dir));
          if (pv.lengthSq() > 0.02) { pv.normalize(); const a = Math.atan2(pv.clone().cross(perp).dot(dir), pv.dot(perp)), lim = (ch.fast ? 22 : 11) * dt; if (Math.abs(a) > lim) perp.copy(pv.applyAxisAngle(dir, Math.sign(a) * lim)); }
        }
        Lq.cur = perp.clone().applyQuaternion(rq.clone().invert());
      }
      const E = Sp.clone().addScaledVector(dir, x).addScaledVector(perp, h);
      aim(up, fore, E);
      rollToHinge(up, dir.clone().cross(perp));
      aimHinge(up, fore, hand, T);
      // 손 방향: 기존 손 그룹 방향을 따르되, 이 아바타의 실제 아래팔 기준으로 손목이 갈 수 있는 범위 안으로 다시 맞춤
      // (도형 팔과 아바타 팔은 길이·팔꿈치 자리가 달라 아래팔 방향이 조금 다름 → 도형에서 맞춘 손목이 아바타에선 더 꺾일 수 있음)
      const Fav = hand.getWorldPosition(new THREE.Vector3()).sub(fore.getWorldPosition(new THREE.Vector3()));
      limitWrist(canonW, Fav, sx);
      // 손 방향도 같은 방식으로 이음: 한 프레임에 확 돌면 돌아간 만큼을 남겨 두었다가 0.3초에 걸쳐 없앰
      if (!g && !this.noInertia) {
        const Q = ((this.inertQ ||= {})[k] ||= { f: -1, o: new THREE.Quaternion(), t: 9, p: null }), rel = _iq.copy(rq).invert().multiply(canonW).clone();
        if (Q.f !== this.frame) {
          Q.f = this.frame; Q.t += dt;
          if (Q.p && Q.p.angleTo(rel) > Math.max(0.24, 14 * dt)) { const kk = 1 - ease3(Q.t / 0.3); Q.o.copy(new THREE.Quaternion().slerp(Q.o, kk)).multiply(Q.p).multiply(rel.clone().invert()).normalize(); if (Q.o.w < 0) Q.o.set(-Q.o.x, -Q.o.y, -Q.o.z, -Q.o.w); Q.t = 0; }
          Q.p = rel;
        }
        const kk = 1 - ease3(Q.t / 0.3); if (kk > 0) { canonW.copy(rq).multiply(new THREE.Quaternion().slerp(Q.o, kk)).multiply(rel); limitWrist(canonW, Fav, sx); }
        // 그래도 남는 뒤집힘(손목 한계의 반대편을 지날 때)은 한 프레임에 22° 까지만 돌게
        const Fq = ((this.handQp ||= {})[k] ||= { f: -1, prev: null, cur: null }); if (Fq.f !== this.frame) { Fq.f = this.frame; Fq.prev = Fq.cur; }
        const now = _iq.copy(rq).invert().multiply(canonW).clone(), a = Fq.prev ? Fq.prev.angleTo(now) : 0, mx = 23 * Math.max(dt, 1 / 60);
        if (a > mx) { now.copy(Fq.prev.clone().slerp(now, mx / a)); canonW.copy(rq).multiply(now); }
        Fq.cur = now;
      }
      const want = canonW.clone().multiply(this.handOff[k]);
      // 손목 비틀림의 절반을 아래팔이 나눠 가짐 (사탕 포장지 꼬임 방지)
      const foreW = fore.getWorldQuaternion(new THREE.Quaternion());
      const loc = foreW.clone().invert().multiply(want);
      // 비틀림 각을 이어지게 고르고 관절 한계 안에서 나눔: 예전엔 slerp가 늘 짧은 길로 가서, 비틀림이 ±180°를 넘나드는 순간
      // (딜러 덱 손·마시기·셔플·응징 등) 아래팔이 한 프레임에 180° 휙 뒤집혔음. 이제 손바닥이 위로 가는 쪽(뒤침)을 +로 보고
      // 지난 프레임 각에 가장 가까운 쪽을 고른 뒤(처음엔 -110°~+250°), 아래팔+손목이 실제로 돌 수 있는 -100°~+200° 안에서만
      // 따라가게 함 → 평소 자세는 그대로, 경계에서 튀지 않고, 무기를 치켜드는 식의 큰 비틀림에서도 손이 꽈배기처럼 돌지 않음
      const axis = hand.position.clone().normalize();
      const sup = -sx; // 오른팔 +, 왼팔 - 방향이 뒤침
      const TAU = 2 * Math.PI, D = Math.PI / 180;
      let ph = 2 * Math.atan2(axis.dot(v3(loc.x, loc.y, loc.z)), loc.w) * sup;
      const prev = (this.twistPrev ||= {})[k];
      if (prev !== undefined) ph += TAU * Math.round((prev - ph) / TAU);
      if (prev === undefined || ph > 450 * D || ph < -350 * D) { while (ph < -110 * D) ph += TAU; while (ph >= 250 * D) ph -= TAU; } // 한 바퀴 넘게 쌓이지 않게
      this.twistPrev[k] = ph;
      // 실제로 돌리는 각은 초당 720°까지만 따라감: 한계를 넘는 비틀림을 요구받다가 반대쪽 풀이로 넘어가는 순간(응징 휘두르기 등)
      // 아래팔이 한 프레임에 250° 휙 뒤집히던 것을 짧게 돌아가는 동작으로 바꿈
      const tgtT = Math.min(200 * D, Math.max(-100 * D, ph)), eff = (this.twistEff ||= {});
      const stepT = 560 * D * Math.max(dt || 0, 1 / 60), e0 = (this.twistE0 ||= {}); // 한 프레임에 여러 번 풀어도 한 번만큼만 돌게 (예전: 푸는 횟수만큼 더 돌아 손이 한 프레임에 100° 넘게 돌았음)
      if (e0[k + 'f'] !== this.frame) { e0[k + 'f'] = this.frame; e0[k] = eff[k]; }
      eff[k] = e0[k] === undefined || eff[k] === undefined ? tgtT : e0[k] + Math.max(-stepT, Math.min(stepT, tgtT - e0[k]));
      const phc = eff[k];
      const half = new THREE.Quaternion().setFromAxisAngle(axis, phc * sup * 0.5);
      setWorldQuat(fore, foreW.multiply(half));
      if (this.foreTwist) { const w = this.foreTwist[S]; w.axis.copy(axis); w.a = phc * sup * 0.5; }
      // 한계에 걸린 만큼은 손도 덜 돌림 (손목에서 꺾여 돌지 않게)
      if (phc !== ph) want.premultiply(new THREE.Quaternion().setFromAxisAngle(axis.clone().applyQuaternion(foreW), (phc - ph) * sup));
      setWorldQuat(hand, want);
      // 손가락 굽힘 (손 기준 x축)
      // 손가락: 손가락마다 따로 움직임 (검지는 덜, 새끼는 더 굽는 자연스러운 층, 마디별 굽힘, 미세한 꼼지락)
      // 손목 한계에 걸려 손이 덜 돌았으면 실제로 돌아간 손 기준으로 굽힘 (예전: 바라던 손 방향의 축으로 굽혀, 무기를 쥔 손가락이 옆으로 벌어져 펴진 손처럼 보였음)
      const actW = want.clone().multiply(this.handOff[k].clone().invert());
      const ax = v3(1, 0, 0).applyQuaternion(actW), ay = v3(0, 1, 0).applyQuaternion(actW), az = v3(0, 0, 1).applyQuaternion(actW);
      const curl = C[k + 'Curl'], tap = k === 'r' ? C.tap : 0;
      const shuf = Math.min(1, C[k + 'Shuf'] || 0), grip = Math.min(1, C[k + 'Grip'] || 0), guard = Math.min(1, C[k + 'Guard'] || 0), fist = Math.min(1, C[k + 'Fist'] || 0);
      const sd = ch.seed || 0, tapW = Math.min(1, Math.max(0, (tap - 0.2) / 0.6)), live = 1 - Math.max(shuf, grip, tapW); // tapW: 톡톡 시작·끝에 손가락이 한 프레임에 툭 바뀌지 않게 섞음 (예전엔 0.5를 넘는 순간 전환)
      const GRIP = [0.95, 1.05, 1.12, 1.18], GUARD = [0.12, 0.2, 0.3, 0.42];
      // 딜러: 손가락이 다 같은 각도로 펴지거나 굽어 갈퀴처럼 보이지 않게, 검지는 곧게·약지·새끼는 더 말리는 자연스러운 층을 더 줌
      // (가만히 둔 사람 손은 새끼 쪽으로 갈수록 더 굽음). 덱을 쥔 손(손바닥이 위)은 손가락을 모아 덱 옆을 감쌈
      const DC = ch.dealer ? (this.fingerK || { casc: [-0.06, 0.04, 0.14, 0.26], spread: 0.45 }) : null;
      const deckHold = ch.dealer && k === 'l' ? Math.min(1, Math.max(0, (Math.abs(C.lRoll || 0) - 1.2) / 1)) * Math.min(1, curl / 0.5) : 0;
      for (let f = 1; f <= 4; f++) {
        // 기본: 굽힘 층 + 손가락마다 다른 속도의 미세 움직임
        let c = curl * (0.82 + 0.09 * (f - 1)) + 0.04 * (f - 1) + live * 0.05 * Math.sin(t * (0.7 + f * 0.23) + sd * 3 + f * 1.7);
        if (DC) c += DC.casc[f - 1] * live * (1 - fist);
        // 카드 지킬 때: 손가락을 살짝 둥글게 세움
        c += (GUARD[f - 1] - c) * guard;
        // 잔 쥘 때: 네 손가락이 잔을 감쌈 (새끼 쪽이 더 깊게)
        c += (GRIP[f - 1] * (globalThis.__world?.gripK ?? 0.62) - c) * grip;
        // 칩 셔플: 검지·중지가 번갈아 칩을 들어 올리고, 약지·새끼는 칩 더미를 감쌈
        if (shuf > 0) {
          // 칩 리플 셔플 주기(2.4초)에 맞춤: 0.2~0.5 두 더미를 엄지·새끼로 눌러 합침, 0.62~1 검지·중지로 위 절반을 들어 옆으로
          const p = (t / 2.4) % 1, sq = Math.sin(Math.PI * Math.min(1, Math.max(0, (p - 0.15) / 0.4)));
          const lift = Math.sin(Math.PI * Math.min(1, Math.max(0, (p - 0.6) / 0.4)));
          const tgt = f <= 2 ? 0.55 - 0.35 * lift + (f === 2 ? 0.05 : 0) : 0.7 + (f === 4 ? 0.25 : 0.12) * sq;
          c += (tgt - c) * shuf;
        }
        // 주먹: 손가락 마디를 끝까지 말아 꽉 쥠 (예전엔 굽힘 1이 최대라 주먹 불끈이 손가락을 반쯤 편 채였음)
        c += (1.5 + 0.06 * (f - 1) - c) * fist;
        let m1 = c * 1.25, m2 = c * 0.8;
        if (tapW > 0) { const tc = -Math.max(0, Math.sin(t * 16 - (f - 1) * 0.9)) * 0.7 + 0.15; c += (tc - c) * tapW; m1 += (0.2 - m1) * tapW; m2 += (0.15 - m2) * tapW; }
        // 손가락 벌림: 편 손은 살짝 벌어지고 쥔 손은 모임
        let spread = (0.07 - 0.06 * Math.min(1, c)) * (f - 2.5) * (1 - grip);
        if (DC) spread *= DC.spread * (1 - 0.8 * deckHold);
        let a1 = c * 0.75, a2 = m1 * 0.8, a3 = m2 * 0.75;
        if (pw > 0) { const q = (f - 1) * 4; a1 += (ps[q] - a1) * pw; a2 += (ps[q + 1] - a2) * pw; a3 += (ps[q + 2] - a3) * pw; spread += (ps[q + 3] - spread) * pw; if (tapW > 0) a1 -= 0.42 * tapLift(t, f) * tapW * pw; }
        rotateWorld(B[`${S}_Finger${f}`], ay, sx * spread);
        rotateWorld(B[`${S}_Finger${f}`], ax, a1);
        rotateWorld(B[`${S}_Finger${f}1`], ax, a2);
        rotateWorld(B[`${S}_Finger${f}2`], ax, a3);
      }
      // 엄지: 쥘 때·셔플할 때 손가락 쪽으로 마주 보게(대립), 평소엔 살짝 벌어져 쉼
      const th = k === 'r' ? C.thumb : (C.lThumb || 0);
      const sqz = shuf ? Math.sin(Math.PI * Math.min(1, Math.max(0, (((t / 2.4) % 1) - 0.15) / 0.4))) : 0;
      const opp = Math.max(grip * 0.8, shuf * (0.6 + 0.3 * sqz), guard * 0.2, fist);
      const T0 = [opp * 0.35, -th * 0.5 + fist * 0.5, fist * 0.5, curl * 0.5 + opp * 0.3 + fist * 0.25, fist * 0.4, curl * 0.4 + opp * 0.35 + fist * 0.2]; // 엄지 뿌리(모음·굽힘·돌림), 첫 마디(굽힘·눌림), 끝마디. 주먹: 엄지를 검지·중지 위로 덮음
      if (pw > 0) for (let i = 0; i < 6; i++) T0[i] += (ps[16 + i] - T0[i]) * pw;
      const F0 = B[`${S}_Finger0`], F1 = B[`${S}_Finger01`], F2 = B[`${S}_Finger02`];
      rotateWorld(F0, az, -sx * T0[0]); if (T0[1]) rotateWorld(F0, ax, T0[1]); if (T0[2]) rotateWorld(F0, ay, sx * T0[2]);
      rotateWorld(F1, az, -sx * T0[3]); if (T0[4]) rotateWorld(F1, ax, T0[4]);
      rotateWorld(F2, az, -sx * T0[5]);
      };
      solve(0);
      // 손끝 맞추기: 동작이 정한 손끝 자리(C.rTip / lTip: 자리 기준 좌표)에 실제 손가락 끝이 닿도록 손을 옮겨 다시 풂 (칩·카드·잔을 만질 때 손이 떠 있거나 파고들지 않게)
      const tip = C[k + 'Tip'];
      if (tip && tip.w > 0) {
        const goal = root.parent.localToWorld(tip.p.clone());
        for (let n = 0; n < 2; n++) {
          const now = this.tipOf(S, tip.f); if (tip.m > 0) now.lerp(this.tipOf(S, tip.g), tip.m); const e = goal.clone().sub(now).multiplyScalar(n ? 1 : tip.w); if (n && tip.w < 1) break; if (e.lengthSq() < 1e-8) break;
          shift.add(e); for (const b of this.armBones(S)) b.quaternion.copy(this.rest.get(b)); (B[`${S}_Clavicle`] || up).updateMatrixWorld(true); solve(0);
        }
      }
      // 관성 이음: 동작이 끊기거나 바뀌어 손목 목표가 한 프레임에 확 건너뛰면, 건너뛴 만큼을 남겨 두었다가 부드럽게 없앰 → 손이 가던 빠르기 그대로 이어서 새 동작으로 감
      // (예전: 끼어든 순간 손이 한 프레임에 7~10cm 튀었음)
      if (!g && dt > 0) {
        const I = (this.inertia ||= { r: { d: v3(0, 0, 0), v: v3(0, 0, 0) }, l: { d: v3(0, 0, 0), v: v3(0, 0, 0) } })[k], n = root.worldToLocal(aimT.clone());
        if (I.p && !this.noInertia) {
          const jump = I.p.clone().addScaledVector(I.pv, dt).sub(n); // 가던 대로였다면 있을 자리 - 새 목표 (잔차 d 를 뺀 목표끼리 비교)
          if (!ch.fast && jump.length() > Math.max(0.022, 80 * dt * dt)) { I.d.add(jump); I.v.add(I.pv); I.pv.set(0, 0, 0); }
          else I.pv.copy(n).sub(I.p).divideScalar(dt);
          if (I.d.lengthSq() + I.v.lengthSq() * 1e-3 > 1e-8) { const W0 = 13, ex = Math.exp(-W0 * dt), j = I.v.clone().addScaledVector(I.d, W0).multiplyScalar(dt); I.v.addScaledVector(j, -W0).multiplyScalar(ex); I.d.add(j).multiplyScalar(ex); if (I.d.length() > 0.7) I.d.setLength(0.7); } else { I.d.set(0, 0, 0); I.v.set(0, 0, 0); }
        } else I.pv = v3(0, 0, 0);
        I.p = n;
        if (I.d.lengthSq() > 1e-6) { shift.add(I.d.clone().applyQuaternion(rq)); for (const b of this.armBones(S)) b.quaternion.copy(this.rest.get(b)); (B[`${S}_Clavicle`] || up).updateMatrixWorld(true); solve(0); }
      } else this.inertia = null;
      // 손가락이 펠트·음료 칸을 뚫고 들어가면(탕 치기·칩 끌어오기 등에서 손을 바닥 가까이 내릴 때) 그만큼 손을 올려 다시 맞춤
      const pen = this.fingerDip(S);
      if (pen > 0) {
        for (const b of this.armBones(S)) b.quaternion.copy(this.rest.get(b));
        (B[`${S}_Clavicle`] || up).updateMatrixWorld(true);
        solve(pen);
      }
    }
    if (this.foreTwist) for (const S of ['R', 'L']) twistFore(this.foreTwist[S], B[`${S}_Forearm`]);
    // 팔이 닿지 않는 만큼 몸을 더 숙임. 목표가 한 프레임에 확 바뀌어도(손 목표가 팔 길이를 막 넘을 때) 숙임이 툭 시작되지 않게 두 번 걸러 따라감
    const want = Math.min(ch.leanCap ?? 0.55, deficit * (ch.leanGain ?? 7));
    this.wantLean = (this.wantLean ?? want) + (want - (this.wantLean ?? want)) * (1 - Math.exp(-dt * 15));
    this.extraLean += (this.wantLean - this.extraLean) * (1 - Math.exp(-dt * (this.wantLean > this.extraLean ? 12 : 5)));
  }
}

// ── 카메라로 만든 캐릭터: 고른 캐릭터의 피부·머리·옷 색을 바꿈 ─────────────────────────
// made: { s 피부, h 머리, t 옷 (#rrggbb, 모르면 ''), l 머리 길이 } — 사진이 아니라 색 값만 옴. 자리 구분과 색 바꾸기는 player-look.js
export function customizeBody(body, name, made) { tintPlayer(body.model, made); }
