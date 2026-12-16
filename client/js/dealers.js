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
// 얼굴 모양(사진 비율로 눈 사이·턱선·코·입술 위치를 옮기는 값): 얼굴 텍스처와 짝. 연예인 얼굴이면 morph_celeb.json(얼굴 폴더), 아니면 morph.json
function headMorph(id, hu) {
  const u = dir(id) + (/head_celeb/.test(hu) ? 'morph_celeb.json' : 'morph.json');
  return fetch(u).then(r => (r.ok && /json/.test(r.headers.get('content-type') || '') ? r.json() : null)).catch(() => null);
}
// 딜러마다 고른 머리 모양 (다른 Rocketbox 여자 모델의 머리카락·속눈썹): avatars/dealers/hair/<이름>/hair.json + hair.bin
const hairCache = {};
function loadHair(name) {
  if (!name) return Promise.resolve(null);
  return hairCache[name] ||= Promise.all([fetch(`avatars/dealers/hair/${name}/hair.json`).then(r => r.json()), fetch(`avatars/dealers/hair/${name}/hair.bin`).then(r => r.arrayBuffer())])
    .then(([j, buf]) => {
      const at = (k, T) => { const [o, n] = j.layout[k]; return new T(buf, o, n / T.BYTES_PER_ELEMENT); };
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(at('pos', Float32Array), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(at('nrm', Float32Array), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(at('uv', Float32Array), 2));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(at('sw', Float32Array), 4));
      g.setAttribute('skinIndex', new THREE.BufferAttribute(at('si', Uint16Array), 4));
      g.setIndex(new THREE.BufferAttribute(at('ind', Uint32Array), 1));
      return { g, bones: j.bones, inv: j.inv.map(e => new THREE.Matrix4().fromArray(e)), bind: new THREE.Matrix4().fromArray(j.bind), shell: j.shell };
    }).catch(e => { delete hairCache[name]; throw e; });
}
// 딜러 하나의 텍스처·모양 (한 번 받으면 다시 쓰는 동안 재사용)
export function loadDealerAssets(id) {
  if (texCache[id]) return texCache[id];
  const s = small ? '_s' : '';
  texCache[id] = Promise.all([loadRawModel(DEALER_BASE), dealerMeta(id), headUrl(id)]).then(async ([src, meta, hu]) => {
    const [body, head, hair, skirt, hat, morph, hairMesh] = await Promise.all([
      texture(dir(id) + `body${s}.jpg`), texture(hu), texture(dir(id) + `opacity${s}.webp`),
      meta.skirt ? texture(dir(id) + `skirt${s}.jpg`) : null, meta.hat ? texture(dir(id) + `hat${s}.jpg`) : null,
      headMorph(id, hu), loadHair(meta.hairFrom).catch(() => null)]);
    return { src, meta, tex: { body, head, hair, skirt, hat }, morph, hairMesh };
  });
  texCache[id].catch(() => { delete texCache[id]; });
  return texCache[id];
}

// 화질 높음에서 딜러에만 두르는 부드러운 주변광 (world.js가 렌더러로 한 번 만들어 넘김)
let dealerEnv = null;
export function setDealerEnvironment(env) { dealerEnv = env; }
function materials(tex) {
  const env = part => dealerEnv ? { envMap: dealerEnv, envMapIntensity: part === 'head' ? 0.4 : 0.28 } : { envMapIntensity: 2 };
  const mk = (map, part) => QUALITY === 'mid'
    ? new THREE.MeshPhysicalMaterial({ map, roughness: part === 'head' ? 0.5 : 0.8, metalness: 0, ...env(part), specularIntensity: part === 'head' ? 0.4 : 0.4,
      sheen: part === 'head' ? 0.22 : 0.35, sheenRoughness: part === 'head' ? 0.6 : 0.8, sheenColor: part === 'head' ? '#ffffff' : '#6f6a64', sheenColorMap: part === 'head' ? map : null, // 머리 피부 광택은 텍스처 색을 따라감(머리카락 쪽은 어두워 광택 거의 없음)
      side: part === 'shell' ? THREE.DoubleSide : THREE.FrontSide })
    : new THREE.MeshStandardMaterial({ map, roughness: part === 'head' ? 0.55 : 0.8, metalness: 0, side: part === 'shell' ? THREE.DoubleSide : THREE.FrontSide });
  return {
    body: mk(tex.body, 'body'), head: mk(tex.head, 'head'),
    hair: new THREE.MeshStandardMaterial({ map: tex.hair, roughness: 0.8, alphaTest: 0.35, side: THREE.DoubleSide, alphaToCoverage: true, ...(QUALITY === 'mid' && dealerEnv ? { envMap: dealerEnv, envMapIntensity: 0.3 } : {}) }),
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
  const hairMesh = assets.hairMesh && donorHair(base, assets.hairMesh, M.hair);
  if (hairMesh) { // 원래 머리카락(재질 묶음)은 숨기고 고른 머리를 같은 뼈에 붙임
    const hide = new THREE.MeshBasicMaterial({ visible: false });
    base.material = [base.material].flat().map(x => (x === M.hair ? hide : x));
    base.parent.add(hairMesh);
    if (assets.hairMesh.shell) fitShell(base, assets.hairMesh.shell, x => x === M.head);
  }
  if (assets.morph) {
    morphHead(base, assets.morph, x => x === M.head || x === M.hair);
    if (hairMesh) morphHead(hairMesh, assets.morph, () => true);
  }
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

// 다른 모델 머리카락을 딜러 뼈대에 묶음: 그 모델의 바인드(뼈 역행렬)를 그대로 써서 딜러 뼈를 따라 움직임 (Rocketbox 여자 모델은 뼈 이름·머리 위치가 같음)
function donorHair(base, H, mat) {
  const byName = {}; for (const b of base.skeleton.bones) byName[b.name] = b;
  const head = byName.Bip01_Head; if (!head) return null;
  const bones = H.bones.map(n => byName[n] || head);
  mat = mat.clone(); mat.color.setScalar(0.9); // 가닥은 빛을 더 받아 머리 덩어리보다 떠 보여서 살짝 어둡게
  const m = new THREE.SkinnedMesh(H.g.clone(), mat);
  m.bind(new THREE.Skeleton(bones, H.inv.map(x => x.clone())), H.bind);
  m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
  return m;
}
// 원래 머리 덩어리(얼굴 메시에 붙은 머리카락 모양)를 고른 머리 모양 안쪽으로 줄임: 점 위치(cm, 0.01 반올림)마다 옮길 양
function fitShell(mesh, sh, use) {
  const map = new Map(), k = (x, y, z) => `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
  for (let i = 0; i < sh.p.length; i += 3) map.set(k(sh.p[i], sh.p[i + 1], sh.p[i + 2]), i);
  const g = mesh.geometry = mesh.geometry.clone(), pos = g.attributes.position, mats = [mesh.material].flat();
  const idx = g.index ? g.index.array : null, done = new Uint8Array(pos.count);
  for (const gr of g.groups) {
    if (!use(mats[gr.materialIndex])) continue;
    for (let i = gr.start; i < gr.start + gr.count; i++) {
      const v = idx ? idx[i] : i; if (done[v]) continue; done[v] = 1;
      const j = map.get(k(pos.getX(v), pos.getY(v), pos.getZ(v))); if (j === undefined) continue;
      pos.setXYZ(v, pos.getX(v) + sh.d[j], pos.getY(v) + sh.d[j + 1], pos.getZ(v) + sh.d[j + 2]);
    }
  }
  pos.needsUpdate = true; g.computeBoundingSphere();
}
// 얼굴 모양 맞추기: 사진 비율로 얼굴 점을 옮김 (가우스 RBF, 모델 좌표 cm). 텍스처 좌표는 그대로라 눈·코·입 그림이 같이 따라감
function morphHead(mesh, mo, use) {
  const g = mesh.geometry = mesh.geometry.clone(), pos = g.attributes.position, mats = [mesh.material].flat();
  const c = mo.c, w = mo.w, n = c.length / 3, is2 = 1 / (mo.s * mo.s), done = new Uint8Array(pos.count);
  const idx = g.index ? g.index.array : null;
  const groups = g.groups.length ? g.groups : [{ start: 0, count: idx ? idx.length : pos.count, materialIndex: 0 }];
  for (const gr of groups) {
    if (!use(mats[gr.materialIndex] || mats[0])) continue;
    for (let i = gr.start; i < gr.start + gr.count; i++) {
      const v = idx ? idx[i] : i; if (done[v]) continue; done[v] = 1;
      const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v); let dx = 0, dy = 0, dz = 0;
      for (let k = 0; k < n; k++) {
        const ex = x - c[k * 3], ey = y - c[k * 3 + 1], ez = z - c[k * 3 + 2], q = (ex * ex + ey * ey + ez * ez) * is2;
        if (q > 9) continue;
        const f = Math.exp(-q); dx += w[k * 3] * f; dy += w[k * 3 + 1] * f; dz += w[k * 3 + 2] * f;
      }
      pos.setXYZ(v, x + dx, y + dy, z + dz);
    }
  }
  pos.needsUpdate = true; g.computeBoundingSphere();
}
