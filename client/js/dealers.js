// 사진으로 만든 딜러 10명 (몸은 Rocketbox Female_Adult_08 뼈대 그대로, 옷·머리·얼굴 텍스처와 치마·모자 모양만 딜러마다 다름)
// 파일: client/avatars/dealers/d<번호>/ — body·head·opacity(머리카락)·skirt·hat 텍스처, 화질 낮음용 *_s (약 2/3 크기), dealer.json(이름·모양·도형 색)
// 딜러를 처음 볼 때 그 딜러 것만 받음 (휴대폰 데이터·메모리 아낌)
import * as THREE from 'three';
import { loadRawModel, QUALITY } from './avatar.js';
import { shellMesh } from './dealer-shell.js';

// ── 얼굴 묶음 스위치 (여기 한 곳) ──
// 'celeb': 연예인 얼굴(head_celeb.jpg)이 서버에 있으면 그 얼굴, 없으면 대체 얼굴
// 'alt'  : 항상 대체 얼굴(head.jpg, 실존 인물이 아닌 얼굴)
// 연예인 얼굴은 공개 저장소에 올리지 않고, 집 서버 PC의 딜러 얼굴 폴더에만 둠 (docs/dealers.md)
export const FACE_SET = 'celeb';

export const DEALER_COUNT = 10;
export const DEALER_NAMES = ['산타', '핑크 튤', '블랙 벨벳', '한복', '트위드', '블랙 코트', '하늘 튤', '레드 새틴', '핑크 트위드', '화이트 티'];
export const DEALER_BASE = 'Female_Adult_08';

const small = QUALITY === 'low';
const loader = new THREE.TextureLoader();
const metaCache = {}, texCache = {};
const dir = id => `avatars/dealers/d${id}/`;

export function dealerMeta(id) {
  return metaCache[id] ||= fetch(dir(id) + 'dealer.json').then(r => { if (!r.ok) throw new Error('dealer.json ' + r.status); return r.json(); });
}
function texture(url, srgb = true) {
  return loader.loadAsync(url).then(t => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; });
}
function headUrl(id) {
  const n = small ? 'head_s.jpg' : 'head.jpg';
  if (FACE_SET !== 'celeb') return Promise.resolve(dir(id) + n);
  const c = dir(id) + (small ? 'head_celeb_s.jpg' : 'head_celeb.jpg');
  return fetch(c, { method: 'HEAD' }).then(r => (r.ok && /image/.test(r.headers.get('content-type') || '') ? c : dir(id) + n)).catch(() => dir(id) + n);
}
// 딜러 하나의 텍스처·모양 (한 번 받으면 다시 쓰는 동안 재사용)
export function loadDealerAssets(id) {
  if (texCache[id]) return texCache[id];
  const s = small ? '_s' : '';
  texCache[id] = Promise.all([loadRawModel(DEALER_BASE), dealerMeta(id), headUrl(id)]).then(async ([src, meta, hu]) => {
    const [body, head, hair, skirt, hat] = await Promise.all([
      texture(dir(id) + `body${s}.jpg`), texture(hu), texture(dir(id) + `opacity${s}.webp`),
      meta.skirt ? texture(dir(id) + `skirt${s}.jpg`) : null, meta.hat ? texture(dir(id) + `hat${s}.jpg`) : null]);
    return { src, meta, tex: { body, head, hair, skirt, hat } };
  });
  texCache[id].catch(() => { delete texCache[id]; });
  return texCache[id];
}

function materials(tex) {
  const mk = (map, part) => QUALITY === 'mid'
    ? new THREE.MeshPhysicalMaterial({ map, roughness: part === 'head' ? 0.5 : 0.8, metalness: 0, envMapIntensity: 2, specularIntensity: part === 'head' ? 0.45 : 0.4,
      sheen: part === 'head' ? 0.45 : 0.35, sheenRoughness: part === 'head' ? 0.55 : 0.8, sheenColor: part === 'head' ? '#c9563c' : '#6f6a64', side: part === 'shell' ? THREE.DoubleSide : THREE.FrontSide })
    : new THREE.MeshStandardMaterial({ map, roughness: part === 'head' ? 0.55 : 0.8, metalness: 0, side: part === 'shell' ? THREE.DoubleSide : THREE.FrontSide });
  return {
    body: mk(tex.body, 'body'), head: mk(tex.head, 'head'),
    hair: new THREE.MeshStandardMaterial({ map: tex.hair, roughness: 0.8, alphaTest: 0.35, side: THREE.DoubleSide, alphaToCoverage: true }),
    skirt: tex.skirt && mk(tex.skirt, 'shell'), hat: tex.hat && mk(tex.hat, 'shell'),
  };
}

// 앉으면 허벅지를 따라 앞으로 눕는 퍼진 치마 앞자락이 위로 솟아 테이블 펠트를 뚫음 → 테이블 밑(딜러 자리 파임 원 바깥)에서는 높이를 테이블 아래로 눌러 둠
// clip: x,z = 파임 원 중심, y = 반지름, w = 누를 높이 (99면 끔). 월드가 매 프레임 앉아 있을 때만 켬
function clipUnderTable(mat, clip) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uClip = clip;
    sh.vertexShader = 'uniform vec4 uClip;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      {
        vec4 cw = modelMatrix * vec4(transformed, 1.0);
        vec2 dd = cw.xz - uClip.xz;
        if (uClip.w < 50.0 && dot(dd, dd) > uClip.y * uClip.y && cw.y > uClip.w) {
          cw.y = uClip.w;
          mvPosition = viewMatrix * cw;
          gl_Position = projectionMatrix * mvPosition;
        }
      }`);
  };
  mat.customProgramCacheKey = () => 'clipUnderTable';
  return mat;
}

// AvatarBody를 만든 직후(바인드 자세일 때) 부름: 딜러 재질을 입히고 치마·모자 모양을 뼈에 붙임
export function dressDealer(body, assets) {
  const M = materials(assets.tex), model = body.model;
  let base = null;
  model.traverse(m => {
    if (!m.isMesh) return;
    if (m.isSkinnedMesh && !base) base = m;
    const pick = x => (/opacity/i.test(x.name) ? M.hair : /head/i.test(x.name) ? M.head : M.body);
    m.material = Array.isArray(m.material) ? m.material.map(pick) : pick(m.material);
  });
  if (!base) return body;
  for (const kind of ['skirt', 'hat']) {
    if (!assets.meta[kind] || !M[kind]) continue;
    const sh = shellMesh(kind, assets.meta[kind], base, model, M[kind]);
    sh.castShadow = true; sh.receiveShadow = true;
    if (kind === 'skirt') {
      const clip = body.skirtClip = { value: new THREE.Vector4(0, 0, 0, 99) };
      clipUnderTable(sh.material, clip);
      sh.customDepthMaterial = clipUnderTable(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), clip); // 그림자도 같이
    }
    base.parent.add(sh);
  }
  return body;
}
