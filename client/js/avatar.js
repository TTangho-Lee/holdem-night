// 실사 아바타 (Microsoft Rocketbox, MIT) — 기존 Character의 포즈 계산 결과로 뼈대를 움직임
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { softReach, elbowPole, limitWrist, elbowMinDist, softMin } from './character.js';

export const PLAYER_AVATARS = ['Male_Adult_02', 'Female_Adult_01', 'Male_Adult_04', 'Female_Adult_04', 'Male_Adult_06',
  'Female_Adult_12', 'Male_Adult_09', 'Female_Adult_15', 'Male_Adult_12', 'Male_Adult_16'];
export const DEALER_AVATAR = 'Female_Adult_08'; // 딜러: 귀여운 인상의 성인 여성 (옷은 딜러답게 검은 상의로 텍스처를 바꿔 둠)

const isMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
const qp = (location.search.match(/[?&]q=(low|mid|high)/) || [])[1];
let saved = null; try { saved = localStorage.getItem('hn_quality'); } catch (e) {}
// 화질은 두 단계: 'mid'(화면에는 '높음') / 'low'(낮음). 예전 'high'는 'mid'로 취급
const q0 = qp || (['low', 'mid', 'high'].includes(saved) ? saved : null) || 'mid';
export const QUALITY = q0 === 'high' ? 'mid' : q0;
export const avatarsEnabled = QUALITY !== 'low';

const cache = {};
const texLoader = new THREE.TextureLoader();
let maxAniso = 4;
export function setAnisotropy(n) { maxAniso = n; }

const pending = [];
function tex(url, srgb) {
  const t = new THREE.Texture();
  pending.push(texLoader.loadAsync(url).then(x => { t.image = x.image; t.needsUpdate = true; }).catch(() => {}));
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(4, maxAniso);
  return t;
}

export function loadAvatar(name) {
  if (cache[name]) return cache[name];
  const base = `avatars/${name}/`;
  const loader = new FBXLoader(new THREE.LoadingManager()); // 기본 매니저를 건드리면 다른 텍스처까지 막힘
  // FBX 안의 원본 텍스처 경로(.tga)는 무시하고 변환해 둔 파일을 씀
  loader.manager.setURLModifier(u => (/\.(tga|png|jpe?g|dds|tif|bmp)$/i.test(u) ? 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' : u));
  cache[name] = loader.loadAsync(base + 'model.fbx').then(obj => {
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
    });
    // 텍스처까지 다 받은 뒤에 보여줌 (검은 실루엣 방지)
    const mine = pending.splice(0);
    return Promise.all(mine).then(() => obj);
  });
  return cache[name];
}

// 모델만(재질 그대로) 받기: 사진 딜러처럼 재질을 딜러마다 따로 입히는 몸용. 기본 텍스처를 받지 않아 화질 낮음에서도 가벼움
const rawCache = {};
export function loadRawModel(name) {
  if (rawCache[name]) return rawCache[name];
  const loader = new FBXLoader(new THREE.LoadingManager());
  loader.manager.setURLModifier(u => (/\.(tga|png|jpe?g|dds|tif|bmp)$/i.test(u) ? 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' : u));
  rawCache[name] = loader.loadAsync(`avatars/${name}/model.fbx`).then(obj => {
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
const _X = new THREE.Vector3(1, 0, 0);
const SCALE = 0.0105;
const ARM_BONES = /Forearm|_Hand|Finger/; // 1인칭: 아래팔·손만 (위팔까지 보이면 화면을 크게 가림)

const _p1 = new THREE.Vector3(), _p2 = new THREE.Vector3(), _p3 = new THREE.Vector3();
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
    model.position.set(-pelvis.x, 0.585 - pelvis.y, -back - pelvis.z); // 의자 깊숙이 앉아 몸이 테이블 레일과 겹치지 않게
    // sitDrop·sitFwd: 앉아 있을 때만 몸을 조금 낮추고 테이블 쪽으로 당김 (사진 딜러: 팔이 짧아 쉴 때 팔이 쭉 펴지지 않게). 일어서면 0
    this.pos0 = model.position.clone(); this.sitDrop = sitDrop; this.sitFwd = sitFwd;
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
      // 위팔 중 팔꿈치 가까운 부분도 남김 → 1인칭에서 팔꿈치가 화면에 들어와도 소매 잘린 단면(톱니 모양 구멍)이 보이지 않음
      const bindPos = b => { const k = bones.indexOf(b); return k < 0 ? null : new THREE.Vector3().setFromMatrixPosition(m.skeleton.boneInverses[k].clone().invert()); };
      const near = [];
      for (const S of ['L', 'R']) {
        const fo = bones.find(b => b.name.endsWith(`${S}_Forearm`)), ha = bones.find(b => b.name.endsWith(`${S}_Hand`));
        const e = fo && bindPos(fo), h = ha && bindPos(ha);
        if (e && h) near.push({ e, r: e.distanceTo(h) * (this.fpUpper ?? 0.6), S });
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
      const ag = g.clone(); ag.setIndex(keep); ag.clearGroups(); newGroups.forEach(x => ag.addGroup(x.start, x.count, x.materialIndex));
      const ds = mm => { const c = mm.clone(); c.side = THREE.DoubleSide; return c; }; // 소매 안쪽이 비어 보이지 않게 양면
      const arms = new THREE.SkinnedMesh(ag, Array.isArray(m.material) ? m.material.map(ds) : ds(m.material));
      arms.position.copy(m.position); arms.quaternion.copy(m.quaternion); arms.scale.copy(m.scale); // FBX 메시는 -90° 회전돼 있음
      arms.bind(m.skeleton, m.bindMatrix); arms.frustumCulled = false; arms.castShadow = false;
      m.parent.add(arms);
      const hide = mm => { const c = mm.clone(); c.colorWrite = false; c.depthWrite = false; return c; };
      const orig = m.material;
      m.material = Array.isArray(m.material) ? m.material.map(hide) : hide(m.material);
      (this.fpParts ||= []).push({ m, arms, orig, hidden: m.material });
    }
  }

  // 1인칭에서 잠깐 내 몸 전체를 보여 줌 (응징처럼 카메라가 몸 밖으로 빠지는 장면)
  showWholeBody(on) {
    if (!this.fpParts || this.fpWhole === on) return;
    this.fpWhole = on;
    for (const p of this.fpParts) { p.m.material = on ? p.orig : p.hidden; p.arms.visible = !on; }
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

  armBones(S) {
    const m = this._armB || (this._armB = {});
    if (!m[S]) { m[S] = []; (this.B[`${S}_Clavicle`] || this.B[`${S}_UpperArm`]).traverse(o => { if (o.isBone && this.rest.has(o)) m[S].push(o); }); }
    return m[S];
  }

  // 손가락 관절·끝이 테이블 면 아래로 들어간 깊이 (펠트 / 한 단 낮은 음료 칸, 레일 위는 제외)
  fingerDip(S) {
    const B = this.B; let dip = 0;
    B[`${S}_Hand`].updateMatrixWorld(true);
    for (let f = 0; f <= 4; f++) {
      const a = B[`${S}_Finger${f}1`], b = B[`${S}_Finger${f}2`]; if (!a || !b) continue;
      const pa = a.getWorldPosition(_p1), pb = b.getWorldPosition(_p2);
      const tip = _p3.copy(pb).sub(pa).multiplyScalar(0.85).add(pb);
      for (const p of [pa, pb, tip]) {
        const d = Math.abs(p.x) <= TBL_A ? Math.abs(p.z) : Math.hypot(Math.abs(p.x) - TBL_A, p.z);
        const floor = d < TBL_RF ? TBL_Y + 0.007 : d < TBL_RF + 0.13 ? TBL_Y - 0.012 + 0.007 : -1;
        if (floor > 0 && p.y < floor) dip = Math.max(dip, floor - p.y);
      }
    }
    return Math.min(dip, 0.08);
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
    const jaw = F.jaw || 0, sm = F.smile || 0, fr = F.frown || 0, pk = F.pucker || 0, br = F.brow || 0;
    const FX = this.faceK || {};
    // 턱: 아래로 벌림 (최대 약 16°). 입술을 오므리면 덜 벌어짐
    rot('MJaw', _X, (FX.jaw ?? 0.28) * jaw * (1 - 0.3 * pk));
    // 입꼬리: 웃으면 위·바깥·뒤로, 찡그리면 아래로, 오므리면 가운데·앞으로. 입을 벌리면 턱을 따라 조금 내려감
    for (const [S, sx] of [['L', 1], ['R', -1]]) {
      const k = FX.mouth ?? 1;
      mv(S + 'MouthCorner', k * sx * (0.0085 * sm - 0.012 * pk), k * (0.0075 * sm - 0.0055 * fr - 0.006 * jaw), k * (-0.0045 * sm + 0.007 * pk));
      mv(S + 'MouthBottom', k * sx * (0.003 * sm - 0.006 * pk), k * 0.0015 * sm, k * 0.005 * pk);
      mv(S + 'Cheek', sx * 0.001 * sm, 0.0045 * sm, 0.002 * sm);
      mv(S + 'Caninus', sx * 0.002 * sm, 0.002 * sm, 0);
      // 웃을 때 아래 눈꺼풀이 살짝 올라감 (눈웃음)
      mv(S + 'EyeBlinkBottom', 0, 0.0012 * sm, 0);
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
      mv(S + 'OuterEyebrow', 0, 0.004 * up - 0.002 * dn, 0);
    }
    mv('MMiddleEyebrow', 0, 0.004 * up - 0.003 * dn, 0);
  }

  drive(ch, C, t, dt) {
    const B = this.B, root = ch.root;
    if (this.sitDrop || this.sitFwd) { const s = 1 - Math.min(1, C.stand || 0); this.model.position.set(this.pos0.x, this.pos0.y - this.sitDrop * s, this.pos0.z + this.sitFwd * s); }
    for (const [b, q] of this.rest) b.quaternion.copy(q);
    this.model.updateMatrixWorld(true);
    const rq = root.getWorldQuaternion(new THREE.Quaternion());
    const X = v3(1, 0, 0).applyQuaternion(rq), Y = v3(0, 1, 0).applyQuaternion(rq), Z = v3(0, 0, 1).applyQuaternion(rq);
    const L = this.len;

    // 상체 숙이기 (팔이 안 닿으면 조금 더 숙임)
    const lean = Math.min(1.5, C.lean + this.extraLean);
    // 서서 숙일 때는 허리(골반)부터 접혀야 자연스러움 → 앉아 있을 땐 등만, 서면 절반 가까이를 골반이 맡음
    const hipK = B.Pelvis ? 0.6 * Math.min(1, C.stand || 0) : 0;
    if (hipK) rotateWorld(B.Pelvis, X, lean * hipK);
    const sk = 1 - hipK;
    rotateWorld(B.Spine, X, lean * 0.3 * sk);
    rotateWorld(B.Spine1, X, lean * 0.35 * sk);
    rotateWorld(B.Spine2, X, lean * 0.35 * sk);
    // 딜러 숨쉬기: 가슴(Spine2)이 살짝 펴지고 양 어깨(쇄골)가 조금 올라갔다 내려옴. 들숨이 날숨보다 조금 짧은 4~5초 주기
    // 팔은 아래에서 손 목표로 다시 풀어서 손 위치는 그대로, 고개는 아래에서 다시 방향을 정해서 흔들리지 않음
    if (ch.dealer && !C.walkPh) {
      const ph = (t * 0.23 + (ch.seed || 0) * 0.37) % 1, br = ph < 0.42 ? 0.5 - 0.5 * Math.cos(Math.PI * ph / 0.42) : 0.5 + 0.5 * Math.cos(Math.PI * (ph - 0.42) / 0.58);
      const BR = this.breathK || { chest: 0.022, clav: 0.035 };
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

    // 다리: 앉은 자세
    for (const [S, sx] of [['L', 1], ['R', -1]]) {
      const hip = B[`${S}_Thigh`].getWorldPosition(new THREE.Vector3());
      const kneeS = hip.clone().addScaledVector(Z, L.thigh * 0.96).addScaledVector(Y, 0.03).addScaledVector(X, sx * 0.04);
      const ankleS = kneeS.clone().addScaledVector(Y, -L.calf * 0.97).addScaledVector(Z, 0.08);
      // 일어선 자세: 다리를 거의 곧게 (무릎 살짝 앞으로)
      const st = Math.min(1, C.stand || 0);
      const kneeU = hip.clone().addScaledVector(Y, -L.thigh * 0.97).addScaledVector(Z, 0.07).addScaledVector(X, sx * 0.03);
      const ankleU = kneeU.clone().addScaledVector(Y, -L.calf * 0.97).addScaledVector(Z, -0.03);
      if (C.walkPh != null && st > 0.5) { // 걷기(딜러 교대): 다리를 번갈아 앞뒤로
        const sw = Math.sin(C.walkPh + (sx > 0 ? 0 : Math.PI)) * (C.walkAmp ?? 1);
        kneeU.addScaledVector(Z, 0.13 * sw).addScaledVector(Y, 0.05 * Math.max(0, sw));
        ankleU.addScaledVector(Z, 0.2 * sw).addScaledVector(Y, 0.06 * Math.max(0, sw));
      }
      const knee = kneeS.lerp(kneeU, st), ankle = ankleS.lerp(ankleU, st);
      aim(B[`${S}_Thigh`], B[`${S}_Calf`], knee);
      aim(B[`${S}_Calf`], B[`${S}_Foot`], ankle);
      setWorldQuat(B[`${S}_Foot`], rq.clone().multiply(this.restRel.get(B[`${S}_Foot`])));
    }

    // 팔: 2본 IK + 손 방향 + 손가락
    let deficit = 0;
    for (const [k, S, sx] of [['r', 'R', -1], ['l', 'L', 1]]) {
      const up = B[`${S}_UpperArm`], fore = B[`${S}_Forearm`], hand = B[`${S}_Hand`];
      const solve = raiseY => {
      let Sp = up.getWorldPosition(new THREE.Vector3());
      // 실제 손은 도형 손보다 길어서 손목을 손 길이 차이만큼 뒤로 (손끝 위치를 맞춤)
      const canonW = ch.arms[k].hand.group.getWorldQuaternion(new THREE.Quaternion());
      let T = root.localToWorld(C[k + 'H'].clone()).addScaledVector(v3(0, 0, 1).applyQuaternion(canonW), -0.055);
      T.y += raiseY;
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
      if (dist > max && clav) {
        const Cp = clav.getWorldPosition(new THREE.Vector3()), cu = Sp.clone().sub(Cp), ct = T.clone().sub(Cp);
        const ax = cu.clone().cross(ct), cl = cu.length();
        if (ax.lengthSq() > 1e-8 && cl > 0.01) {
          rotateWorld(clav, ax.normalize(), Math.min(0.45, cu.angleTo(ct), (dist - max) / cl));
          Sp = up.getWorldPosition(new THREE.Vector3()); d = T.clone().sub(Sp); dist = d.length();
        }
      }
      if (dist > max) deficit = Math.max(deficit, dist - max);
      // 딜러: 팔을 끝까지 쭉 펴서 닿는 자리면 몸을 조금 더 숙여 팔꿈치가 살짝 굽은 채로 닿게 (뻣뻣해 보이지 않게)
      if (ch.dealer && !C.stand) deficit = Math.max(deficit, (dist - max * (ch.reachComfort ?? 0.9)) * 0.6);
      if (ch.softReach && dist > max - 0.07) { dist = softReach(dist, max); d.setLength(dist); T = Sp.clone().add(d); } // 세리머니 등: 팔 끝에서 손이 뚝 멈추지 않게
      if (dist > max) { d.setLength(max); dist = max; T = Sp.clone().add(d); }
      const dmin = elbowMinDist(L.ua, L.fa); // 팔꿈치가 끝까지 접히지 않게 (안쪽 각 30°까지)
      if (dist < dmin + 0.04) { dist = softMin(dist, dmin); d.setLength(dist); T = Sp.clone().add(d); }
      const dir = d.clone().normalize();
      const x = (L.ua * L.ua - L.fa * L.fa + dist * dist) / (2 * dist);
      const h = Math.sqrt(Math.max(0, L.ua * L.ua - x * x));
      const lift = C.cardLift || 0; // 카드 볼 때는 팔꿈치를 옆으로 벌려 팔뚝이 테이블에 낮게 깔리게
      const eo = C.elbowOut || 0; // 덱 섞기: 팔꿈치를 옆으로 벌려 팔이 자연스럽게 접힘
      const pole = elbowPole(v3(sx * (0.9 + 0.9 * lift + 0.9 * eo), -1 + 0.6 * lift + 0.35 * eo, -0.35 - 0.2 * eo).applyQuaternion(rq).normalize(), dir, v3(sx * 0.3, -1, 0.8).applyQuaternion(rq).normalize());
      const perp = pole.sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
      const E = Sp.clone().addScaledVector(dir, x).addScaledVector(perp, h);
      aim(up, fore, E);
      rollToHinge(up, dir.clone().cross(perp));
      aimHinge(up, fore, hand, T);
      // 손 방향: 기존 손 그룹 방향을 따르되, 이 아바타의 실제 아래팔 기준으로 손목이 갈 수 있는 범위 안으로 다시 맞춤
      // (도형 팔과 아바타 팔은 길이·팔꿈치 자리가 달라 아래팔 방향이 조금 다름 → 도형에서 맞춘 손목이 아바타에선 더 꺾일 수 있음)
      const Fav = hand.getWorldPosition(new THREE.Vector3()).sub(fore.getWorldPosition(new THREE.Vector3()));
      limitWrist(canonW, Fav, sx);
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
      const stepT = 720 * D * Math.max(dt || 0, 1 / 60);
      eff[k] = eff[k] === undefined ? tgtT : eff[k] + Math.max(-stepT, Math.min(stepT, tgtT - eff[k]));
      const phc = eff[k];
      const half = new THREE.Quaternion().setFromAxisAngle(axis, phc * sup * 0.5);
      setWorldQuat(fore, foreW.multiply(half));
      // 한계에 걸린 만큼은 손도 덜 돌림 (손목에서 꺾여 돌지 않게)
      if (phc !== ph) want.premultiply(new THREE.Quaternion().setFromAxisAngle(axis.clone().applyQuaternion(foreW), (phc - ph) * sup));
      setWorldQuat(hand, want);
      // 손가락 굽힘 (손 기준 x축)
      // 손가락: 손가락마다 따로 움직임 (검지는 덜, 새끼는 더 굽는 자연스러운 층, 마디별 굽힘, 미세한 꼼지락)
      const ax = v3(1, 0, 0).applyQuaternion(canonW), ay = v3(0, 1, 0).applyQuaternion(canonW), az = v3(0, 0, 1).applyQuaternion(canonW);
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
        rotateWorld(B[`${S}_Finger${f}`], ay, sx * spread);
        rotateWorld(B[`${S}_Finger${f}`], ax, c * 0.75);
        rotateWorld(B[`${S}_Finger${f}1`], ax, m1 * 0.8);
        rotateWorld(B[`${S}_Finger${f}2`], ax, m2 * 0.75);
      }
      // 엄지: 쥘 때·셔플할 때 손가락 쪽으로 마주 보게(대립), 평소엔 살짝 벌어져 쉼
      const th = k === 'r' ? C.thumb : (C.lThumb || 0);
      const sqz = shuf ? Math.sin(Math.PI * Math.min(1, Math.max(0, (((t / 2.4) % 1) - 0.15) / 0.4))) : 0;
      const opp = Math.max(grip * 0.8, shuf * (0.6 + 0.3 * sqz), guard * 0.2, fist);
      rotateWorld(B[`${S}_Finger0`], az, -sx * opp * 0.35);
      rotateWorld(B[`${S}_Finger01`], az, -sx * (curl * 0.5 + opp * 0.3 + fist * 0.25)); // 주먹: 엄지를 검지·중지 위로 덮음
      rotateWorld(B[`${S}_Finger02`], az, -sx * (curl * 0.4 + opp * 0.35 + fist * 0.2));
      if (th) rotateWorld(B[`${S}_Finger0`], ax, -th * 0.5);
      if (fist) { rotateWorld(B[`${S}_Finger0`], ax, fist * 0.5); rotateWorld(B[`${S}_Finger0`], ay, sx * fist * 0.5); rotateWorld(B[`${S}_Finger01`], ax, fist * 0.4); } // 주먹: 엄지를 접어 손가락 앞을 감쌈
      };
      solve(0);
      // 손가락이 펠트·음료 칸을 뚫고 들어가면(탕 치기·칩 끌어오기 등에서 손을 바닥 가까이 내릴 때) 그만큼 손을 올려 다시 맞춤
      const pen = this.fingerDip(S);
      if (pen > 0) {
        for (const b of this.armBones(S)) b.quaternion.copy(this.rest.get(b));
        (B[`${S}_Clavicle`] || up).updateMatrixWorld(true);
        solve(pen);
      }
    }
    // 팔이 닿지 않는 만큼 몸을 더 숙임. 목표가 한 프레임에 확 바뀌어도(손 목표가 팔 길이를 막 넘을 때) 숙임이 툭 시작되지 않게 두 번 걸러 따라감
    const want = Math.min(ch.leanCap ?? 0.45, deficit * (ch.leanGain ?? 4));
    this.wantLean = (this.wantLean ?? want) + (want - (this.wantLean ?? want)) * (1 - Math.exp(-dt * 15));
    this.extraLean += (this.wantLean - this.extraLean) * (1 - Math.exp(-dt * (this.wantLean > this.extraLean ? 12 : 5)));
  }
}

// ── 카메라로 만든 캐릭터: 기본 캐릭터의 옷·머리 색을 바꿈 ─────────────────────────
// made: { s 피부, h 머리, t 옷 (#rrggbb, 모르면 ''), l 머리 길이 } — 사진이 아니라 색 값만 옴
// 옷: 몸통·팔 뼈에 붙은 삼각형이 덮는 텍스처 자리 중 피부색이 아닌 곳 / 머리: 머리카락 텍스처 전체 + 얼굴 텍스처에서 눈썹 위·뒤통수의 원래 머리색인 곳
// 밝기 무늬(주름·결)는 그대로 두고 색만 바꿈
const _hexRgb = h => (/^#[0-9a-f]{6}$/i.test(h || '') ? [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) : null);
const customCache = new Map();
const TOP_BONE = /Spine|Clavicle|UpperArm|Forearm/; // 목(Neck)은 빼고: 목 피부가 옷 색으로 물들지 않게
const SKIN_BONE = /Hand|Finger/;

function texCanvas(map) {
  const im = map.image, W = im.width || 1024, H = im.height || 1024;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, W, H);
  return { c, g, W, H };
}
// 삼각형 목록(uv 세 점) → 텍스처 크기의 0/1 가림판
function uvMask(tris, W, H) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineWidth = 2; g.lineJoin = 'round';
  for (const t of tris) {
    g.beginPath(); g.moveTo(t[0] * W, (1 - t[1]) * H); g.lineTo(t[2] * W, (1 - t[3]) * H); g.lineTo(t[4] * W, (1 - t[5]) * H); g.closePath(); g.fill(); g.stroke();
  }
  const d = g.getImageData(0, 0, W, H).data, m = new Uint8Array(W * H);
  for (let i = 0; i < m.length; i++) m[i] = d[i * 4] > 127 ? 1 : 0;
  return m;
}
// 가림판 안 픽셀의 색을 target 으로 (밝기 비율은 유지). skip(r,g,b) 가 참이면 그대로
function recolor(d, mask, target, skip) {
  let sum = 0, n = 0;
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) if (mask[i] && d[p + 3] > 8 && !skip(d[p], d[p + 1], d[p + 2])) { sum += 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]; n++; }
  if (!n) return 0;
  const mean = Math.max(8, sum / n), tl = 0.299 * target[0] + 0.587 * target[1] + 0.114 * target[2], lift = tl < 60 ? 0.35 : 0;
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    if (!mask[i] || d[p + 3] <= 8 || skip(d[p], d[p + 1], d[p + 2])) continue;
    const l = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2], k = Math.min(1.9, Math.max(0.25, l / mean));
    for (let c = 0; c < 3; c++) d[p + c] = Math.max(0, Math.min(255, target[c] * k + (l - mean) * lift));
  }
  return n;
}
function swapMap(mat, canvas) {
  const m = mat.clone(), t = new THREE.CanvasTexture(canvas);
  t.colorSpace = mat.map.colorSpace; t.flipY = mat.map.flipY; t.anisotropy = mat.map.anisotropy; t.wrapS = mat.map.wrapS; t.wrapT = mat.map.wrapT;
  m.map = t; return m;
}

// body: 방금 만든 AvatarBody (휴식 자세), name: 기본 캐릭터 이름, look: AVATAR_LOOKS[name] (원래 피부·머리 색)
export function customizeBody(body, name, made, look) {
  const top = _hexRgb(made?.t), hair = _hexRgb(made?.h);
  if (!top && !hair) return;
  const key = name + '|' + (made.t || '') + '|' + (made.h || '');
  let swap = customCache.get(key);
  if (!swap) {
    swap = new Map();
    const model = body.model; model.updateMatrixWorld(true);
    const inv = model.matrixWorld.clone().invert(), toModel = new THREE.Matrix4();
    const eyeL = body.B.LEye.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv), eyeR = body.B.REye.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
    const eye = eyeL.clone().add(eyeR).multiplyScalar(0.5), ed = eyeL.distanceTo(eyeR) || 6;
    // 재료(body/head/opacity)마다 삼각형 모으기
    const tris = new Map(); // mat → { top: [], skin: [], scalp: [] }
    model.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material], geo = o.geometry;
      const uv = geo.attributes.uv, pos = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, idx = geo.index;
      if (!uv) return;
      toModel.multiplyMatrices(inv, o.matrixWorld);
      const bones = o.skeleton ? o.skeleton.bones : [];
      const domBone = v => { if (!si) return ''; let b = 0, w = -1; for (let k = 0; k < 4; k++) { const x = sw.getComponent(v, k); if (x > w) { w = x; b = si.getComponent(v, k); } } return bones[b] ? bones[b].name : ''; };
      const P = new THREE.Vector3();
      const groups = geo.groups.length ? geo.groups : [{ start: 0, count: idx ? idx.count : pos.count, materialIndex: 0 }];
      for (const gr of groups) {
        const mat = mats[gr.materialIndex] || mats[0];
        if (!mat || !mat.map) continue;
        const e = tris.get(mat) || { top: [], skin: [], scalp: [], all: [] }; tris.set(mat, e);
        for (let i = gr.start; i < gr.start + gr.count; i += 3) {
          const v = [0, 1, 2].map(k => (idx ? idx.getX(i + k) : i + k));
          const t = v.flatMap(x => [uv.getX(x), uv.getY(x)]);
          e.all.push(t);
          const bn = v.map(domBone);
          if (bn.every(b => TOP_BONE.test(b))) e.top.push(t);
          if (bn.every(b => SKIN_BONE.test(b))) e.skin.push(t);
          // 눈썹 위 또는 뒤통수 (얼굴은 빼고)
          const ps = v.map(x => P.fromBufferAttribute(pos, x).applyMatrix4(toModel).clone());
          if (ps.every(p => p.y > eye.y + ed * 0.5 || (p.z < eye.z - ed * 1.4 && p.y > eye.y - ed * 1.8))) e.scalp.push(t);
        }
      }
    });
    const skinRef = look ? look.skin : null, hairRef = look ? look.hair : null;
    const near = (a, r, g, b, d) => a && Math.hypot(r - a[0], g - a[1], b - a[2]) < d;
    // 피부 판별: 색 비율(밝기와 무관)이 피부와 거의 같고 밝기가 비슷한 범위 (그늘진 목·팔도 피부로, 베이지 옷은 옷으로)
    const skinLike = (a, r, g, b) => {
      if (!a) return false;
      const s = r + g + b + 1, sa = a[0] + a[1] + a[2] + 1, l = s / sa;
      return l > 0.35 && l < 1.7 && Math.hypot(r / s - a[0] / sa, g / s - a[1] / sa) < 0.03;
    };
    for (const [mat, e] of tris) {
      const nm = mat.map.image ? (mat.alphaTest > 0 ? 'opacity' : e.top.length ? 'body' : 'head') : '';
      if (!nm) continue;
      if (nm === 'body' && top && e.top.length) {
        const { c, g, W, H } = texCanvas(mat.map), im = g.getImageData(0, 0, W, H);
        // 이 캐릭터의 피부색: 손 자리 텍스처의 가운데 값 (없으면 표의 값)
        let sk = skinRef;
        if (e.skin.length) { const m = uvMask(e.skin, W, H), px = []; for (let i = 0; i < m.length; i += 7) if (m[i]) px.push([im.data[i * 4], im.data[i * 4 + 1], im.data[i * 4 + 2]]); if (px.length > 50) sk = [0, 1, 2].map(k => px.map(p => p[k]).sort((a, b) => a - b)[px.length >> 1]); }
        recolor(im.data, uvMask(e.top, W, H), top, (r, g2, b) => skinLike(sk, r, g2, b));
        g.putImageData(im, 0, 0); swap.set(mat, swapMap(mat, c));
      } else if (nm === 'opacity' && hair) {
        const { c, g, W, H } = texCanvas(mat.map), im = g.getImageData(0, 0, W, H);
        recolor(im.data, new Uint8Array(W * H).fill(1), hair, () => false);
        g.putImageData(im, 0, 0); swap.set(mat, swapMap(mat, c));
      } else if (nm === 'head' && hair && e.scalp.length) {
        const { c, g, W, H } = texCanvas(mat.map), im = g.getImageData(0, 0, W, H);
        recolor(im.data, uvMask(e.scalp, W, H), hair, (r, g2, b) => !near(hairRef, r, g2, b, 70) || near(skinRef, r, g2, b, 55));
        g.putImageData(im, 0, 0); swap.set(mat, swapMap(mat, c));
      }
    }
    customCache.set(key, swap);
  }
  body.model.traverse(o => {
    if (!o.isMesh) return;
    if (Array.isArray(o.material)) o.material = o.material.map(m => swap.get(m) || m);
    else o.material = swap.get(o.material) || o.material;
  });
}
