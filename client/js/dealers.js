// 사진으로 만든 딜러 10명 (몸은 Rocketbox Female_Adult_08 뼈대 그대로, 옷·머리·얼굴 텍스처와 치마·모자 모양만 딜러마다 다름)
// 파일: client/avatars/dealers/d<번호>/ — body·head·opacity(머리카락)·skirt·hat 텍스처, 화질 낮음용 *_s (약 2/3 크기), dealer.json(이름·모양·도형 색)
// 딜러를 처음 볼 때 그 딜러 것만 받음 (휴대폰 데이터·메모리 아낌)
import * as THREE from 'three';
import { loadRawModel, QUALITY, addForeTwist } from './avatar.js';
import { asset, hasFile } from './assets.js';
import { slimGeo } from './slim.js';
const isMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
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
  return metaCache[id] ||= fetch(asset(dir(id) + 'dealer.json')).then(r => { if (!r.ok) throw new Error('dealer.json ' + r.status); return r.json(); });
}
function texture(url, srgb = true) {
  return loader.loadAsync(asset(url)).then(t => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; });
}
function headUrl(id) {
  const n = small ? 'head_s.jpg' : 'head.jpg';
  if (FACE_SET !== 'celeb') return Promise.resolve(dir(id) + n);
  const c = dir(id) + (small ? 'head_celeb_s.jpg' : 'head_celeb.jpg');
  if (hasFile(c) !== undefined) return Promise.resolve(hasFile(c) ? c : dir(id) + n); // 서버가 준 목록에 답이 있음
  return fetch(c, { method: 'HEAD' }).then(r => (r.ok && /image/.test(r.headers.get('content-type') || '') ? c : dir(id) + n)).catch(() => dir(id) + n);
}
// 얼굴 모양(사진 비율로 눈 사이·턱선·코·입술 위치를 옮기는 값): 얼굴 텍스처와 짝. 연예인 얼굴이면 morph_celeb.json(얼굴 폴더), 아니면 morph.json
function headMorph(id, hu) {
  const u = dir(id) + (/head_celeb/.test(hu) ? 'morph_celeb.json' : 'morph.json');
  if (hasFile(u) === false) return Promise.resolve(null);
  return fetch(asset(u)).then(r => (r.ok && /json/.test(r.headers.get('content-type') || '') ? r.json() : null)).catch(() => null);
}
// 딜러마다 고른 머리 모양 (다른 Rocketbox 여자 모델의 머리카락·속눈썹): avatars/dealers/hair/<이름>/hair.json + hair.bin
const hairCache = {};
function loadHair(name) {
  if (!name) return Promise.resolve(null);
  return hairCache[name] ||= Promise.all([fetch(asset(`avatars/dealers/hair/${name}/hair.json`)).then(r => r.json()), fetch(asset(`avatars/dealers/hair/${name}/hair.bin`)).then(r => r.arrayBuffer())])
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
    const [body, head, hair, skirt, hat, morph, hairMesh, skin, trim] = await Promise.all([
      texture(dir(id) + `body${s}.jpg`), texture(hu), texture(dir(id) + `opacity${s}.webp`),
      meta.skirt ? texture(dir(id) + `skirt${s}.jpg`) : null, meta.hat ? texture(dir(id) + `hat${s}.jpg`) : null,
      headMorph(id, hu), loadHair(meta.hairFrom).catch(() => null), skinMaps(),
      meta.trim && QUALITY === 'mid' ? texture(dir(id) + 'trim.png', false).then(pixels).catch(() => null) : null]);
    const real = REAL && meta.real ? await loadReal(dir(id) + meta.real).catch(e => { console.warn('real dealer', e); return null; }) : null;
    return { src, meta, tex: { body, head, hair, skirt, hat, ...skin }, morph, hairMesh, trim, real };
  });
  texCache[id].catch(() => { delete texCache[id]; });
  return texCache[id];
}
// 교대로 나간 딜러: 그림·모양을 그래픽 메모리에서 내리고 다시 부를 때 새로 받게 함 (한 명에 수십 MB라 10판마다 쌓이면 휴대폰이 버티지 못함)
// 재질의 그림 중 환경광(envMap)·렌더 타깃은 모두가 같이 쓰므로 그대로 둠. 다른 곳에서 아직 쓰는 그림이면 three.js 가 다음 화면에서 다시 올림
export function freeDealer(id, root) {
  const own = texCache[id]; delete texCache[id];
  root?.traverse(o => {
    if (!o.isMesh) return;
    o.geometry?.dispose(); o.skeleton?.dispose();
    for (const m of [o.material].flat()) {
      if (!m) continue;
      for (const k in m) { const t = m[k]; if (t?.isTexture && k !== 'envMap' && !t.isRenderTargetTexture) t.dispose(); }
      m.dispose();
    }
  });
  own?.then(({ tex, real }) => {
    for (const t of [tex.body, tex.head, tex.hair, tex.skirt, tex.hat, real?.skin, real?.fab, real?.det, real?.hair?.tex]) t?.dispose();
    real?.g.dispose(); real?.hair?.g.dispose();
  }).catch(() => {});
}

// 실사풍 몸 (화질 높음에서만, 휴대폰 포함, dealer.json의 real 폴더가 있는 딜러): MakeHuman 기본 몸(CC0)을 Rocketbox 뼈에 맞춰 얹은 촘촘한 메시 + 그 몸에 옮겨 그린 사진 텍스처
// 위치는 Rocketbox 바인드 자세 좌표(cm)라 원래 모델의 뼈 역행렬을 그대로 씀. 얼굴 근육 뼈(입·눈꺼풀·눈썹)도 같이 묶여 웃음·깜빡임이 따라감
const REAL = true; // 화질 높음·낮음, PC·휴대폰 모두 사진 딜러. 낮음: 작은 텍스처(skin_s.jpg, hair_s.png)·가벼운 재질 / 휴대폰: 옷감·세부 지도 없이 가벼운 재질
const LITE = small || isMobile;
const texS = (u, n) => (small && hasFile(u + n.replace(/\.(\w+)$/, '_s.$1')) !== false ? texture(u + n.replace(/\.(\w+)$/, '_s.$1')).catch(() => texture(u + n)) : texture(u + n));
// body.bin·hair.bin 한 칸 읽기. 셋째 값이 있으면 눌러 담은 것(자리 16비트, 방향·무게 8비트): 값 = 정수 × k + b (예전 파일은 셋째 값이 없음)
function unpackAttr(buf, [o, n, c], T) {
  if (!c) return new T(buf, o, n / T.BYTES_PER_ELEMENT);
  const S = { u8: Uint8Array, u16: Uint16Array, i8: Int8Array }[c.t], q = new S(buf, o, n / S.BYTES_PER_ELEMENT), r = new T(q.length), m = c.k.length;
  for (let i = 0; i < q.length; i++) r[i] = q[i] * c.k[i % m] + c.b[i % m];
  return r;
}
function loadReal(u) {
  const hair = loadRealHair(u); // 몸과 함께 받기 시작
  return Promise.all([realGeo(u, 'body'), texS(u, 'skin.jpg')]).then(([[j, g], skin]) => Promise.all([
    j.mat && !LITE ? texture(u + j.mat, false).catch(e => { console.warn('fabric map', e); return null; }) : null,
    j.det && !LITE ? texture(u + j.det, false).catch(e => { console.warn('detail map', e); return null; }) : null, hair])
    .then(([fab, det, h]) => ({ g, bones: j.bones, skin, fab, det, keep: new Set(j.keep || []), sheer: j.sheer || null, hair: h })));
}
// 실사 딜러 전용 머리카락 (real/hair.json·hair.bin·hair.png): 실사 몸과 같은 뼈·바인드 좌표에 붙인 카드 메시. 있으면 원래 머리카락 묶음·머리 덩어리 껍데기를 대신함
// 머리카락 카드(좁은 띠)의 점마다, 띠 가운데에서 그 점까지의 방향·거리: 화면에서 너무 가늘어진 가닥을 넓힐 때 씀 (휴대폰·화질 낮음만)
function hairSides(g) {
  if (!LITE || !g?.attributes.strand || g.attributes.hside) return g;
  const P = g.attributes.position, S = g.attributes.strand, I = g.index.array, n = P.count, p = new Float32Array(n * 3), t = new Float32Array(n * 3), best = new Float32Array(n).fill(0.7), H = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { p[i * 3] = P.getX(i); p[i * 3 + 1] = P.getY(i); p[i * 3 + 2] = P.getZ(i); t[i * 3] = S.getX(i); t[i * 3 + 1] = S.getY(i); t[i * 3 + 2] = S.getZ(i); }
  for (let k = 0; k < I.length; k += 3) for (let e = 0; e < 3; e++) {
    const a = I[k + e] * 3, b = I[k + (e + 1) % 3] * 3, x = p[a] - p[b], y = p[a + 1] - p[b + 1], z = p[a + 2] - p[b + 2], l = Math.hypot(x, y, z); if (l < 1e-7) continue;
    const c = Math.abs(x * t[a] + y * t[a + 1] + z * t[a + 2]) / l; // 0: 가닥에 직각
    if (c < best[a / 3]) { best[a / 3] = c; H[a] = x / 2; H[a + 1] = y / 2; H[a + 2] = z / 2; }
    if (c < best[b / 3]) { best[b / 3] = c; H[b] = -x / 2; H[b + 1] = -y / 2; H[b + 2] = -z / 2; }
  }
  g.setAttribute('hside', new THREE.BufferAttribute(H, 3));
  return g;
}
function loadRealHair(u) {
  if (hasFile(u + 'hair.json') === false) return Promise.resolve(null);
  const nm = LITE && hasFile(u + 'hair_lite.json') ? 'hair_lite' : 'hair'; // 휴대폰·화질 낮음: 층 나누기 전 가벼운 머리 (PC 는 가닥을 쪼개고 밑머리를 깐 머리, 점이 약 3배)
  return realGeo(u, nm).then(r => r && texS(u, r[0].tex).then(tex => ({ g: hairSides(r[1]), bones: r[0].bones, tex, rough: r[0].rough ?? 0.5, gloss: r[0].gloss ?? 1 }))).catch(e => { console.warn('real hair', e); return null; });
}
// 모양 파일: 줄인 것(<이름>.slim)이 있으면 그것, 없으면 <이름>.json + .bin → [적힌 정보, 모양]
function realGeo(u, name) {
  return slimGeo(`${u}${name}.slim`, () => fetch(asset(`${u}${name}.json`)).then(r => (r.ok ? r.json() : null)).then(j => j && fetch(asset(u + (j.bin || name + '.bin'))).then(r => { if (!r.ok) throw new Error(`${name}.bin ${r.status}`); return r.arrayBuffer(); }).then(buf => {
    const at = (k, T) => unpackAttr(buf, j.layout[k], T);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(at('pos', Float32Array), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(at('nrm', Float32Array), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(at('uv', Float32Array), 2));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(at('sw', Float32Array), 4));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(at('si', Uint16Array), 4));
    g.setIndex(new THREE.BufferAttribute(at('ind', Uint32Array), 1));
    if (j.layout.str) g.setAttribute('strand', new THREE.BufferAttribute(at('str', Float32Array), 4)); // 가닥 방향(xyz)·안쪽 그늘(w): 가닥 카드로 만든 머리카락
    return [j, g];
  })));
}
// 화질 높음의 화면 톤(Neutral)은 어두운 색에서 가장 약한 색(대개 파랑)을 거의 0 으로 깎아, 검은 갈색 머리는 국방색·피부 그늘은 초록빛 갈색으로 보임
// → 딜러 살·머리카락만 톤에 들어가기 전에 그만큼 거꾸로 더해 둠 (화면에는 원래 색 그대로 나옴)
const TOE = `{ float mn = min(outgoingLight.r, min(outgoingLight.g, outgoingLight.b)) * 1.1; outgoingLight += (mn < 0.04 ? sqrt(max(mn, 0.0) / 6.25) - mn : 0.04) / 1.1; }
      #include <opaque_fragment>`;
const toe = fs => (QUALITY === 'low' ? fs : fs.replace('#include <opaque_fragment>', TOE));
// 가닥 머리카락 재질: 빛이 가닥을 따라 길게 맺히는 윤기(흰 띠 + 머리색 띠, Kajiya-Kay)와 안쪽 그늘. 가닥 방향 값(strand)이 있는 머리카락에만 씀
const HAIRPX = { value: 500 }; // 그리는 화면 높이의 절반(화소)
function strandHair(m, gloss) {
  m.onBeforeCompile = sh => {
    sh.uniforms.uGloss = { value: gloss }; sh.uniforms.uHairPx = HAIRPX;
    sh.vertexShader = 'attribute vec4 strand;\nvarying vec4 vStrand;\n' + sh.vertexShader.replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>
      vStrand = vec4(normalMatrix * (skinMatrix * vec4(strand.xyz, 0.0)).xyz, strand.w);
      ${LITE ? 'hairSide = (modelViewMatrix * vec4((skinMatrix * vec4(hside, 0.0)).xyz, 0.0)).xyz;' : ''}`);
    // 휴대폰·화질 낮음: 한 화소보다 가는 가닥은 띄엄띄엄 점으로 찍히므로, 한 화소 남짓으로 넓혀 이어진 선으로 그림 (화소의 1/3 도 안 되는 것은 안 그림)
    if (LITE) sh.vertexShader = 'attribute vec3 hside;\nuniform float uHairPx;\nvarying float vCov;\nvec3 hairSide;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      { float hl = length(hairSide.xy), wp = 2.0 * hl * uHairPx * projectionMatrix[1][1] / max(-mvPosition.z, 0.05), want = 1.6;
        vCov = hl > 1e-6 ? min(1.0, wp / want) : 1.0;
        if (hl > 1e-6 && wp < want) { mvPosition.xy += hairSide.xy * (min(want / max(wp, 0.02), 40.0) - 1.0); gl_Position = projectionMatrix * mvPosition; } }`);
    sh.fragmentShader = (LITE ? 'varying float vCov;\n' : '') + '#define HAIR_BIAS 1.0\nuniform float uGloss;\nvarying vec4 vStrand;\n' + sh.fragmentShader
      // 휴대폰·화질 낮음: 화면 한 칸보다 가는 가닥은 점으로 부서져 보여서, 투명도만 한 단계 흐린 그림에서 읽어 가닥을 뭉침 (색은 그대로 또렷하게)
      .replace('#include <map_fragment>', LITE ? 'vec4 hairTx = texture2D(map, vMapUv); hairTx.a = texture2D(map, vMapUv, HAIR_BIAS).a; diffuseColor *= hairTx;' : '#include <map_fragment>')
      .replace('#include <alphatest_fragment>', LITE ? '#include <alphatest_fragment>\nif (vCov < 0.35) discard;' : '#include <alphatest_fragment>')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef DOUBLE_SIDED
          normal *= faceDirection; // 카드 뒷면도 머리 바깥을 향한 법선 그대로
        #endif
        hairT = normalize(vStrand.xyz); hairS = pow(clamp(vStrand.w, 0.0, 1.0), 1.7); hairJ = (dot(diffuseColor.rgb, vec3(0.333)) - 0.02) * 3.0;`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
        vec3 hairT; float hairS, hairJ;
        float strandLobe(vec3 n, vec3 h, float shift, float k) { float d = dot(normalize(hairT + n * shift), h); return pow(max(1.0 - d * d, 0.0), k); }
        void RE_Direct_Hair(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
          float nl = dot(geometryNormal, directLight.direction); vec3 h = normalize(directLight.direction + geometryViewDir), L = directLight.color * hairS;
          reflectedLight.directDiffuse += clamp(nl * 0.7 + 0.3, 0.0, 1.0) * L * BRDF_Lambert(diffuseHair);
          float j = clamp(hairJ, -0.06, 0.12), a = clamp(nl * 1.3 + 0.15, 0.0, 1.0) * uGloss;
          reflectedLight.directSpecular += L * a * (0.011 * strandLobe(geometryNormal, h, -0.09 + j, 46.0) + (0.004 + 1.4 * diffuseHair) * 0.36 * strandLobe(geometryNormal, h, 0.13 + j, 9.0)); // 젖은 듯한 좁고 센 윤기 대신 넓고 은은하게 (3차 검수)
        }
        #undef RE_Direct
        #define RE_Direct RE_Direct_Hair`)
      .replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\nvec3 diffuseHair;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\ndiffuseHair = diffuseColor.rgb;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectSpecular *= 0.22 * hairS; reflectedLight.indirectDiffuse *= hairS;`);
    sh.fragmentShader = toe(sh.fragmentShader);
  };
  m.customProgramCacheKey = () => 'strandHair';
  return m;
}
// 실사풍 피부: 빛이 살짝 속으로 번지는 느낌(그림자 쪽 경계를 붉게 감쌈)과 피부 결 광택. fab(옷감 지도)이 있으면 옷 칸은 옷감마다 다른 재질
let zoneTex = null; // 피부 부위 지도 (딜러 10명 같은 UV, 한 장을 같이 씀)
function skinZone() {
  if (zoneTex) return zoneTex;
  zoneTex = new THREE.TextureLoader().load(asset('avatars/dealers/skinzone.png')); zoneTex.colorSpace = THREE.NoColorSpace; zoneTex.flipY = true;
  return zoneTex;
}
function realSkin(map, fab, g, det) {
  if (LITE) { // 휴대폰·화질 낮음: 셰이더를 가볍게. 휴대폰 화질 높음은 장면 반사광(초록 펠트가 비쳐 얼굴 그늘이 초록빛) 대신 딜러용 주변광
    const l = new THREE.MeshStandardMaterial({ map, roughness: 0.6, metalness: 0, ...(dealerEnv ? { envMap: dealerEnv, envMapIntensity: 0.42 } : {}) });
    if (QUALITY !== 'low') { l.onBeforeCompile = sh => { sh.fragmentShader = toe(sh.fragmentShader); }; l.customProgramCacheKey = () => 'liteSkin'; }
    else { // 화질 낮음: 그늘이 푸르스름한 회색, 살색이 창백하게 보이지 않게 살색(붉은 기가 파란 기보다 뚜렷한 색)만 따뜻하게 (계산 몇 줄)
      l.onBeforeCompile = sh => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `{
          vec3 a = diffuseColor.rgb; float sk = smoothstep(0.06, 0.20, (a.r - a.b) / max(a.r, 0.02)) * smoothstep(0.03, 0.12, a.g), y = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
          float sh = 1.0 - smoothstep(0.10, 0.75, y / max(dot(a, vec3(0.299, 0.587, 0.114)), 0.02));
          outgoingLight = mix(outgoingLight, max(mix(vec3(y), outgoingLight, 1.04), 0.0) * mix(vec3(1.03, 0.955, 0.985), vec3(1.08, 0.93, 0.94), sh), sk);
        }
        #include <opaque_fragment>`);
      };
      l.customProgramCacheKey = () => 'lowSkin';
    }
    return l;
  }
  const m = new THREE.MeshPhysicalMaterial({ map, roughness: 0.52, metalness: 0, specularIntensity: 0.35, sheen: fab ? 1 : 0.25, sheenRoughness: 0.55, sheenColor: '#ffd8c8',
    ...(dealerEnv ? { envMap: dealerEnv, envMapIntensity: 0.35 } : {}) });
  const zone = skinZone();
  m.onBeforeCompile = sh => {
    sh.uniforms.uZone = { value: zone };
    sh.fragmentShader = 'uniform sampler2D uZone;\n' + sh.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      vec2 skZ = texture2D(uZone, vMapUv).rg; // 피부 부위 지도(skinzone.png): r T존·입술(매끈), g 귀·콧방울·입술(얇아 비침)
      roughnessFactor *= 1.0 - 0.28 * skZ.r;`).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { // 그림자 경계의 붉은 번짐 (간단한 피부 속 산란 흉내, 옷 칸은 뺌). 귀·콧방울·입술처럼 얇은 곳은 그늘 쪽에도 따뜻한 빛이 비침
        vec3 a = diffuseColor.rgb;
        float l = dot(reflectedLight.directDiffuse, vec3(0.333)), sk = ${fab ? '1.0 - fabCloth' : '1.0'};
        reflectedLight.directDiffuse += a * vec3(0.20, 0.05, 0.03) * smoothstep(0.0, 0.25, l) * (1.0 - smoothstep(0.25, 0.9, l)) * sk;
        reflectedLight.directDiffuse += a * vec3(0.30, 0.07, 0.035) * skZ.g * (1.0 - smoothstep(0.1, 0.8, l)) * sk;
        reflectedLight.indirectDiffuse *= mix(vec3(1.05, 1.0, 0.92), vec3(1.04, 0.98, 0.96), sk); // 옷: 흰 옷 아래쪽 그늘이 푸르스름하게 뜨지 않게
      }`);
    sh.fragmentShader = toe(sh.fragmentShader);
  };
  m.customProgramCacheKey = () => 'realSkin';
  return fab ? fabric(m, fab, g, det) : m;
}

// 옷감 재질 (실사풍 몸·치마·모자): 옷감 지도(mat.png: R 거칠기, G 광택 세기, B 옷감이면 0.5 + 0.5 × 천 결 세기, 피부는 0) 또는 옷감 하나 값 [R, G, B]
// 옷감 종류별 값은 tools/dealers/real/mat.py 의 FAB. 새틴·실크(거칠기 낮음)는 결 방향으로 늘어난 광택(이방성)과 얇은 투명 코팅(어두운 조명에서도 반짝임), 벨벳·튤·털은 가장자리가 밝게 도는 광택(sheen, 천 색을 밝힌 색),
// 트위드·데님·니트는 잔 천 결(작은 반복 노멀). 반사 세기는 매끈한 천일수록 셈
let weaveTex = null;
function weaveNormal() { // 평직 2×2 (실 두 가닥이 번갈아 위아래로 지나감): 높이 → 노멀, 64×64 반복 무늬
  if (weaveTex) return weaveTex;
  const N = 64, h = new Float32Array(N * N), d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N * 2, v = y / N * 2, cx = Math.floor(u), cy = Math.floor(v), fu = u - cx, fv = v - cy, up = (cx + cy) % 2;
    const warp = Math.sin(Math.PI * fu) * (up ? 1 : 0.45) * (0.75 + 0.25 * Math.sin(Math.PI * fv)), weft = Math.sin(Math.PI * fv) * (up ? 0.45 : 1) * (0.75 + 0.25 * Math.sin(Math.PI * fu));
    h[y * N + x] = Math.max(warp, weft);
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const H = (i, j) => h[((j + N) % N) * N + ((i + N) % N)], k = 2.2;
    const nx = -(H(x + 1, y) - H(x - 1, y)) * k, ny = (H(x, y + 1) - H(x, y - 1)) * k, l = Math.hypot(nx, ny, 1), o = (y * N + x) * 4;
    d[o] = (nx / l * 0.5 + 0.5) * 255; d[o + 1] = (ny / l * 0.5 + 0.5) * 255; d[o + 2] = (1 / l * 0.5 + 0.5) * 255; d[o + 3] = 255;
  }
  weaveTex = new THREE.DataTexture(d, N, N);
  weaveTex.wrapS = weaveTex.wrapT = THREE.RepeatWrapping; weaveTex.magFilter = THREE.LinearFilter; weaveTex.minFilter = THREE.LinearMipmapLinearFilter;
  weaveTex.generateMipmaps = true; weaveTex.anisotropy = 4; weaveTex.needsUpdate = true;
  return weaveTex;
}
// 텍스처 좌표 1이 몇 cm인지 (삼각형 넓이 비의 가운데값): 천 결 무늬 크기를 cm로 맞춤
function uvScale(g) {
  const p = g.attributes.position, t = g.attributes.uv, ix = g.index ? g.index.array : null, n = ix ? ix.length / 3 : p.count / 3;
  if (!t || !n) return 100;
  const r = [], A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  for (let k = 0, step = Math.max(1, Math.floor(n / 600)); k < n; k += step) {
    const a = ix ? ix[k * 3] : k * 3, b = ix ? ix[k * 3 + 1] : k * 3 + 1, c = ix ? ix[k * 3 + 2] : k * 3 + 2;
    A.fromBufferAttribute(p, a); B.fromBufferAttribute(p, b).sub(A); C.fromBufferAttribute(p, c).sub(A);
    const a3 = B.cross(C).length(), a2 = Math.abs((t.getX(b) - t.getX(a)) * (t.getY(c) - t.getY(a)) - (t.getX(c) - t.getX(a)) * (t.getY(b) - t.getY(a)));
    if (a2 > 1e-9) r.push(Math.sqrt(a3 / a2));
  }
  r.sort((x, y) => x - y);
  return r.length ? r[r.length >> 1] * (g.userData.unit || 1) : 100; // unit: 줄인 모양 파일의 위치 단위
}
export const FABRIC = { weaveCm: 0.7, aniso: 0.5 };
// 천 결 방향(접선): 몸을 두르는 가로 방향 (= 위쪽 × 법선). 텍스처 좌표로 구하면 몸 텍스처 조각마다·촘촘한 곳마다 방향이 튀어서
// 새틴 광택이 점처럼 끊겨 보임. 옷감 실이 세로·가로로 지나가는 것과 같아 광택이 세로로 길게 늘어남
function grainTangents(g) {
  const n = g.attributes.normal, c = n.count, t = new Float32Array(c * 4), N = new THREE.Vector3(), T = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), x = new THREE.Vector3(1, 0, 0);
  for (let i = 0; i < c; i++) {
    N.fromBufferAttribute(n, i); T.crossVectors(up, N);
    if (T.lengthSq() < 1e-4) T.crossVectors(x, N); // 어깨 위·정수리처럼 위를 보는 곳
    T.normalize(); t[i * 4] = T.x; t[i * 4 + 1] = T.y; t[i * 4 + 2] = T.z; t[i * 4 + 3] = 1;
  }
  g.setAttribute('tangent', new THREE.BufferAttribute(t, 4));
}
// det(있으면): 높이 지도(몸 텍스처 좌표, 0.5 = 0, 1 = +1cm). 옷 경계의 턱(옷이 살 위에 떠 있는 두께)과 옷감별 주름·직조를 메시 격자와 상관없이 매끈하게
export const DETAIL = { bump: 0.01 }; // 높이 1cm → 장면 단위
function fabric(m, src, g, det) {
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey?.bind(m), isMap = !!src.isTexture;
  const u = isMap ? { uFabMap: { value: src } } : { uFab: { value: new THREE.Vector3(...src) } };
  if (det) Object.assign(u, { uDet: { value: det }, uBump: { value: DETAIL.bump } });
  const w = m.normalMap = weaveNormal().clone(); w.repeat.setScalar(uvScale(g) / FABRIC.weaveCm);
  m.normalScale = new THREE.Vector2(1, 1);
  if (isMap || src[0] < 0.42) { // 매끈한 천(새틴·실크)이 있을 때만
    m.anisotropy = FABRIC.aniso;
    if (!g.attributes.tangent && g.attributes.normal) grainTangents(g);
  }
  if (!isMap) m.sheen = 1;
  m.clearcoat = 1; m.clearcoatRoughness = 0.06; // 투명 코팅: 새틴·실크 옷감과 눈(지도 R 0.14 아래)에만 (셰이더에서 칸마다 세기)
  const phys = THREE.ShaderChunk.lights_physical_fragment.replace('float specularIntensityFactor = specularIntensity;',
    'float specularIntensityFactor = mix(specularIntensity, mix(1.0, 0.12, smoothstep(0.18, 0.9, fab.r)), fabCloth);');
  m.onBeforeCompile = (sh, r) => {
    if (prev && prev !== THREE.Material.prototype.onBeforeCompile) prev(sh, r);
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = (isMap ? 'uniform sampler2D uFabMap;\n' : 'uniform vec3 uFab;\n') + (det ? 'uniform sampler2D uDet;\nuniform float uBump;\n' : '') + sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        vec3 fab = ${isMap ? 'texture2D(uFabMap, vMapUv).rgb' : 'uFab'};
        float fabCloth = smoothstep(0.05, 0.45, fab.b), fabWeave = clamp(fab.b * 2.0 - 1.0, 0.0, 1.0);
        roughnessFactor = fab.r;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(mix(nonPerturbedNormal, normal, fabWeave));${det ? `
        { // 높이 지도 → 화면 미분으로 법선 기울임 (bump)
          float h0 = texture2D(uDet, vMapUv).r;
          vec2 dH = vec2(dFdx(h0), dFdy(h0)) * uBump;
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), R1 = cross(sy, normal), R2 = cross(normal, sx);
          float fd = dot(sx, R1) * faceDirection;
          normal = normalize(abs(fd) * normal - sign(fd) * (dH.x * R1 + dH.y * R2));
        }` : ''}`)
      .replace('#include <lights_physical_fragment>', phys + `
        #ifdef USE_SHEEN
          float fabSat = 1.0 - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)) / max(max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), 0.004); vec3 fabTint = mix(vec3(1.0), diffuseColor.rgb / max(max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), 0.004), 0.75 * smoothstep(0.35, 0.85, fabSat));
          material.sheenColor = mix(sheenColor, mix(diffuseColor.rgb, fabTint, mix(0.55, 0.3, smoothstep(0.04, 0.25, dot(diffuseColor.rgb, vec3(0.333))))), fabCloth) * fab.g; // 검정 천은 광택을 더 희게(벨벳 가장자리 은빛), 색이 진한 천은 제 색으로(빨간 벨벳이 잿빛으로 뜨지 않게)
          material.sheenRoughness = mix(material.sheenRoughness, 0.3, fabCloth);
        #endif
        #ifdef USE_CLEARCOAT
          material.clearcoat = fabCloth * (1.0 - smoothstep(0.33, 0.37, fab.r)) * 0.35 + (1.0 - fabCloth) * (1.0 - smoothstep(0.14, 0.22, fab.r));
        #endif
        #ifdef USE_ANISOTROPY
          material.anisotropy *= fabCloth * (1.0 - smoothstep(0.24, 0.42, fab.r));
          material.alphaT = mix(pow2(material.roughness), 1.0, pow2(material.anisotropy));
        #endif`);
  };
  m.customProgramCacheKey = () => 'fabric' + (isMap ? 'Map' : 'One') + (det ? 'Det' : '') + (prevKey ? prevKey() : '');
  return m;
}
// 비치는 천: 비스듬히 보이는 곳(주름 옆면·옆 윤곽)일수록 겹쳐 보여 진해짐
function sheerCloth(m, a) {
  Object.assign(m, { transparent: true, opacity: a, depthWrite: false, side: THREE.DoubleSide });
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (sh, r) => {
    prev(sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `diffuseColor.a = 1.0 - pow(1.0 - diffuseColor.a, 1.0 / max(abs(dot(normalize(normal), normalize(vViewPosition))), 0.2));
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'sheer' + key();
  return m;
}
function realBody(base, R, mat = null) {
  const byName = {}; base.skeleton.bones.forEach((b, i) => { byName[b.name] = i; });
  const idx = R.bones.map(n => byName[n] ?? byName.Bip01_Head);
  const bones = idx.map(i => base.skeleton.bones[i]), inv = idx.map(i => base.skeleton.boneInverses[i].clone().multiply(R.g.userData.dq || new THREE.Matrix4())); // dq: 줄인 모양 파일의 위치를 원래 크기로 (slim.js)
  const m = new THREE.SkinnedMesh(R.g, mat || rim(realSkin(R.skin, R.fab, R.g, R.det))); // 테두리 빛 1.5배는 검정 코트 팔이 회색으로 바래서 되돌림
  if (R.sheer && !mat) { // 비치는 천(튤 치마 겉겹): body.bin 끝쪽 삼각형 묶음 [시작, 개수, 진하기]
    const [s0, n, a] = R.sheer; R.g.clearGroups(); R.g.addGroup(0, s0 * 3, 0); R.g.addGroup(s0 * 3, n * 3, 1);
    m.material = [m.material, sheerCloth(rim(realSkin(R.skin, R.fab, R.g, R.det)), a)];
  }
  m.bind(new THREE.Skeleton(bones, inv), new THREE.Matrix4());
  m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
  return m;
}
// 원래 몸·얼굴은 숨기고 눈알·입안(이·혀)·머리카락 묶음과 머리 덩어리(긴 머리 모양 껍데기)만 남김
function hideOldSkin(base, M, keep, sealed = false) { // sealed: 실사 몸 입이 다물려 막혀 있어 원래 입안(이·혀)이 필요 없음 (dealer.json sealedMouth)
  const hide = new THREE.MeshBasicMaterial({ visible: false }), mats = [base.material].flat();
  const g = base.geometry = base.geometry.clone(), seq = !g.index; // 인덱스 없는 원래 모델: 삼각형 번호 = 점 번호 / 3 (keep: 남길 긴 머리 덩어리 삼각형)
  if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
  const ia = g.index.array, uv = g.attributes.uv, out = [];
  const inEye = (u, w) => { const du = u - 0.262, dv = 1 - w - 0.93; return du * du + dv * dv < 0.065 * 0.065; };
  const mouth = v => { const u = uv.getX(v), w = uv.getY(v); return (!sealed && ((u < 0.105 && w < 0.37) || (u < 0.3 && w < 0.185))) || inEye(u, w); };
  const groups = g.groups.length ? g.groups : [{ start: 0, count: ia.length, materialIndex: 0 }];
  const hi = mats.length; mats.push(hide);
  for (const gr of groups) {
    const mt = mats[gr.materialIndex];
    if (mt === M.eye || mt === M.hair) { out.push(gr); continue; }
    if (mt !== M.head) { out.push({ ...gr, materialIndex: hi }); continue; }
    const a = [], b = [];
    for (let i = gr.start; i < gr.start + gr.count; i += 3) ((mouth(ia[i]) && mouth(ia[i + 1]) && mouth(ia[i + 2])) || (seq && keep.has(ia[i] / 3)) ? a : b).push(ia[i], ia[i + 1], ia[i + 2]);
    ia.set(a, gr.start); ia.set(b, gr.start + a.length);
    if (a.length) out.push({ start: gr.start, count: a.length, materialIndex: gr.materialIndex });
    if (b.length) out.push({ start: gr.start + a.length, count: b.length, materialIndex: hi });
  }
  g.clearGroups(); for (const x of out) g.addGroup(x.start, x.count, x.materialIndex);
  g.index.needsUpdate = true; base.material = mats;
  // 남긴 입안(이·혀·입속)은 실사 몸 입보다 옆으로 넓어서 입꼬리 밖으로 검은 금이 비침 → 가운데 쪽으로 좁힘 (눈알은 그대로)
  const P = g.attributes.position, mv = new Set();
  for (const x of out) if (mats[x.materialIndex] === M.head) for (let i = x.start; i < x.start + x.count; i += 3)
    if ([0, 1, 2].every(k => { const v = ia[i + k], u = uv.getX(v), w = uv.getY(v); return mouth(v) && !inEye(u, w); })) for (let k = 0; k < 3; k++) mv.add(ia[i + k]);
  for (const v of mv) P.setX(v, P.getX(v) * 0.8);
  P.needsUpdate = true;
}

// 원래 머리카락 묶음에서 눈 둘레(눈알에서 3cm 안) 삼각형만 남김 = 속눈썹 카드. 나머지 머리카락 카드는 숨김
function keepLashes(base, M) {
  const g = base.geometry, ia = g.index.array, P = g.attributes.position, mats = [base.material].flat();
  const eyes = [[0, 0, 0, 0], [0, 0, 0, 0]];
  for (const gr of g.groups) if (mats[gr.materialIndex] === M.eye) for (let i = gr.start; i < gr.start + gr.count; i++) { const v = ia[i], e = eyes[P.getX(v) > 0 ? 0 : 1]; e[0] += P.getX(v); e[1] += P.getY(v); e[2] += P.getZ(v); e[3]++; }
  const C = eyes.filter(e => e[3]).map(e => [e[0] / e[3], e[1] / e[3], e[2] / e[3]]);
  const near = v => C.some(c => Math.hypot(P.getX(v) - c[0], P.getY(v) - c[1], P.getZ(v) - c[2]) < 3);
  let hi = mats.findIndex(m => m && m.visible === false); if (hi < 0) { hi = mats.length; mats.push(new THREE.MeshBasicMaterial({ visible: false })); base.material = mats; }
  const out = [];
  for (const gr of g.groups) {
    if (mats[gr.materialIndex] !== M.hair) { out.push(gr); continue; }
    const a = [], b = [];
    for (let i = gr.start; i < gr.start + gr.count; i += 3) (near(ia[i]) && near(ia[i + 1]) && near(ia[i + 2]) ? a : b).push(ia[i], ia[i + 1], ia[i + 2]);
    ia.set(a, gr.start); ia.set(b, gr.start + a.length);
    if (a.length) out.push({ start: gr.start, count: a.length, materialIndex: gr.materialIndex });
    if (b.length) out.push({ start: gr.start + a.length, count: b.length, materialIndex: hi });
  }
  g.clearGroups(); for (const x of out) g.addGroup(x.start, x.count, x.materialIndex); g.index.needsUpdate = true;
}

// PC 화질 높음: 얼굴 잔주름(원래 모델의 노멀맵)과 부위별 거칠기(입술·코끝은 매끈, 볼은 덜)를 열 명이 같이 씀. 휴대폰·저사양은 안 받음
let skinCache = null;
function skinMaps() {
  if (QUALITY !== 'mid' || isMobile) return Promise.resolve({});
  skinCache ??= Promise.all([texture(`avatars/${DEALER_BASE}/head_normal.jpg`, false), texture('avatars/dealers/head_rough.jpg', false)])
    .then(([headNormal, headRough]) => ({ headNormal, headRough }))
    .catch(() => { skinCache = null; return {}; });
  return skinCache;
}

// 작은 회색 지도 이미지를 픽셀 값(0~1)으로
function pixels(t) {
  const im = t.image, w = im.width, h = im.height, c = document.createElement('canvas');
  c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
  const d = x.getImageData(0, 0, w, h).data, v = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) v[i] = d[i * 4] / 255;
  t.dispose(); return { w, h, v };
}

// 화질 높음에서 딜러에만 두르는 부드러운 주변광 (world.js가 렌더러로 한 번 만들어 넘김)
let dealerEnv = null;
export function setDealerEnvironment(env) { dealerEnv = env; }
function materials(tex) {
  const env = part => dealerEnv ? { envMap: dealerEnv, envMapIntensity: part === 'head' ? 0.38 : 0.32 } : { envMapIntensity: 2 };
  const mk = (map, part) => QUALITY === 'mid'
    ? new THREE.MeshPhysicalMaterial({ map, roughness: part === 'head' ? (tex.headRough ? 1 : 0.5) : 0.8,
      ...(part === 'head' && tex.headNormal ? { normalMap: tex.headNormal, normalScale: new THREE.Vector2(0.6, 0.6), roughnessMap: tex.headRough } : {}), metalness: 0, ...env(part), specularIntensity: part === 'head' ? 0.4 : 0.4,
      sheen: part === 'head' ? 0.22 : 0.35, sheenRoughness: part === 'head' ? 0.6 : 0.8, sheenColor: part === 'head' ? '#ffffff' : '#6f6a64', sheenColorMap: part === 'head' ? map : null, // 머리 피부 광택은 텍스처 색을 따라감(머리카락 쪽은 어두워 광택 거의 없음)
      side: part === 'shell' ? THREE.DoubleSide : THREE.FrontSide })
    : new THREE.MeshStandardMaterial({ map, roughness: part === 'head' ? 0.55 : 0.8, metalness: 0, side: part === 'shell' ? THREE.DoubleSide : THREE.FrontSide });
  return {
    body: rim(mk(tex.body, 'body')), head: rim(mk(tex.head, 'head')),
    hair: rim(new THREE.MeshStandardMaterial({ map: tex.hair, roughness: 0.8, alphaTest: 0.35, side: THREE.DoubleSide, alphaToCoverage: true, ...(QUALITY === 'mid' && dealerEnv ? { envMap: dealerEnv, envMapIntensity: 0.3 } : {}) }), 1.25),
    skirt: tex.skirt && rim(mk(tex.skirt, 'shell')), hat: tex.hat && rim(mk(tex.hat, 'shell')),
    // 눈알(원래 모델의 따로 있는 3D 안구): 화질 높음에서만 따로 매끈한 재질 (각막 광택, 작은 반사점)
    eye: QUALITY === 'mid' ? catchlight(new THREE.MeshPhysicalMaterial({ map: tex.head, roughness: 0.3, metalness: 0, specularIntensity: 0.6, clearcoat: 1, clearcoatRoughness: 0.05,
      ...(dealerEnv ? { envMap: dealerEnv, envMapIntensity: 0.22 } : {}) }))
      : new THREE.MeshLambertMaterial({ map: tex.head }), // 화질 낮음: 얼굴 재질을 같이 쓰면 조명이 넓게 번져 눈동자가 뿌옇게 보임 (반짝임은 그림에 있음)
  };
}

// 눈 반사점(각막에 비친 테이블 등): 그림에 박아 둔 흰 점 대신, 보는 쪽에서 왼쪽 위 앞에 둔 작은 빛이 젖은 눈알 표면에 비친 것을 계산 (어느 각도에서 봐도 눈동자 근처에 맺히고 시선 따라 자리가 바뀜)
// 둘째 점은 아주 작고 흐리게(반대쪽 아래 테이블 반사). 흰자·홍채 경계의 젖은 광택은 clearcoat. 픽셀마다 몇 줄
function catchlight(m) {
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey?.bind(m);
  m.onBeforeCompile = (sh, r) => {
    if (prev && prev !== THREE.Material.prototype.onBeforeCompile) prev(sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `{
        vec3 cn = normalize(normal), cv = normalize(vViewPosition), cr = reflect(-cv, cn);
        float c1 = smoothstep(0.986, 0.993, dot(cr, normalize(vec3(-0.24, 0.17, 0.95)))), c2 = smoothstep(0.9975, 0.9990, dot(cr, normalize(vec3(0.26, -0.16, 0.95))));
        float fr = pow(1.0 - clamp(dot(cn, cv), 0.0, 1.0), 4.0);
        outgoingLight += vec3(1.0, 0.97, 0.92) * (c1 * 0.9 + c2 * 0.18) + vec3(0.05, 0.05, 0.055) * fr;
      }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'dealerEye' + (prevKey ? prevKey() : '');
  return m;
}
// 윤곽광: 머리·어깨·팔 가장자리(카메라에서 비스듬히 보이는 면)에 위쪽 뒤에서 오는 은은한 빛을 더해 어두운 벽돌·선반 배경과 떼어 냄
// 실제 빛을 하나 더 두면 테이블·손님까지 밝아져서, 딜러 재질에만 넣는 계산(가장자리 정도 × 위를 향한 정도)으로 함. 픽셀마다 몇 줄이라 저사양도 부담 없음
// 그림자 쪽(빛을 덜 받는 쪽)에서 더 보이도록 밝은 곳은 덜 더함. k: 재질별 세기 배율 (머리카락은 조금 더)
export const RIM = { color: new THREE.Color('#ffe9d2'), strength: QUALITY === 'low' ? 0.16 : 0.22, power: 2.6, neon: new THREE.Color('#ff5a3c'), neonK: QUALITY === 'low' ? 0.22 : 0.34,
  key: new THREE.Vector3(0.62, 0.45, 0.64).normalize(), lo: new THREE.Color(0.56, 0.465, 0.455), hi: 1.08, hairLo: new THREE.Color(0.5, 0.47, 0.47) }; // neon: 뒤 벽 왼쪽 네온이 머리카락·어깨 가장자리에 번지는 붉은빛
// key·lo·hi: 한쪽(플레이어가 볼 때 오른쪽 위)에서 오는 빛의 명암. 테이블 등 두 개와 주변광이 얼굴을 앞에서 고르게 비춰 코·볼·턱의 굴곡이 안 보이던 것을, 반대쪽을 lo 만큼 어둡게 눌러 살림 (픽셀마다 몇 줄)
function rim(mat, k = 1, lo = RIM.lo) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey?.bind(mat);
  const u = { uRim: { value: RIM.color.clone().multiplyScalar(RIM.strength * k) }, uRimPow: { value: RIM.power }, uNeon: { value: RIM.neon.clone().multiplyScalar(RIM.neonK * k) }, uKey: { value: RIM.key.clone() }, uKeyLo: { value: lo.clone() }, uKeyHi: { value: RIM.hi } };
  mat.userData.rim = u;
  mat.onBeforeCompile = (sh, r) => {
    if (prev && prev !== THREE.Material.prototype.onBeforeCompile) prev(sh, r);
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = 'uniform vec3 uRim, uNeon, uKey, uKeyLo;\nuniform float uRimPow, uKeyHi;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `{
        vec3 rn = normalize(normal), rv = normalize(vViewPosition);
        vec3 rw = (vec4(rn, 0.0) * viewMatrix).xyz;
        outgoingLight *= mix(uKeyLo, vec3(uKeyHi), smoothstep(-0.40, 0.78, dot(rw, uKey)));
        float edge = pow(1.0 - clamp(abs(dot(rn, rv)), 0.0, 1.0), uRimPow);
        float upw = smoothstep(-0.25, 0.55, (vec4(rn, 0.0) * viewMatrix).y);
        float lum = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
        outgoingLight += uRim * edge * upw * (mix(0.10, 0.45, smoothstep(0.004, 0.10, dot(diffuseColor.rgb, vec3(0.333)))) + 0.55 * diffuseColor.rgb) * (1.0 - 0.6 * clamp(lum, 0.0, 1.0));
        outgoingLight += uNeon * edge * smoothstep(0.15, 0.85, -rw.x) * smoothstep(0.75, 0.1, rw.z) * (0.10 + 0.6 * diffuseColor.rgb);
        outgoingLight += diffuseColor.rgb * vec3(0.045, 0.062, 0.040) * smoothstep(0.05, -0.65, rw.y); // 테이블 초록 펠트에서 올라오는 은은한 반사광 (턱 밑·팔 아래쪽)
      }
      #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'dealerRim' + (prevKey ? prevKey() : '');
  return mat;
}

// 어깨 접힘 줄이기: 이 모델은 위팔 비틀림 뼈가 없고 어깨 피부가 쇄골·위팔 두 뼈에 거의 반반 끊어져 붙어 있어서,
// 팔을 앞으로 뻗으면(바인드 자세는 팔을 옆으로 편 T자) 어깨 위·앞이 각지게 꺾이고 접힌 자국이 남음.
// 위팔 관절 둘레(반지름 r0까지 다, r1에서 0)의 뼈 가중치를 이웃 점과 여러 번 섞어 경계를 넓게 풀어 줌 (한 번만 계산, 같은 몸이라 10명이 같이 씀)
const smoothCache = new Map();
export const SHOULDER = { r0: 7, r1: 13, iters: 8, a: 0.55, t0: 2.5, t1: 11.5, maxPush: 1.2 };
function smoothShoulders(mesh) {
  const g0 = mesh.geometry, pos = g0.attributes.position, si0 = g0.attributes.skinIndex, sw0 = g0.attributes.skinWeight;
  const bones = mesh.skeleton.bones, n = pos.count;
  const key = n + ':' + bones.length;
  let res = smoothCache.get(key);
  if (!res) {
    const joint = S => { const k = bones.findIndex(b => b.name.endsWith(`${S}_UpperArm`)); return k < 0 ? null : new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[k].clone().invert()); };
    const J = ['L', 'R'].map(joint).filter(Boolean);
    if (!J.length) return;
    // 같은 자리 점끼리 묶기 (UV 이음새로 나뉜 점)
    const wid = new Int32Array(n), keyOf = i => `${Math.round(pos.getX(i) * 100)},${Math.round(pos.getY(i) * 100)},${Math.round(pos.getZ(i) * 100)}`, ids = new Map();
    for (let i = 0; i < n; i++) { const k = keyOf(i); let w = ids.get(k); if (w === undefined) { w = ids.size; ids.set(k, w); } wid[i] = w; }
    // P: 메시 자체 좌표(평활은 여기서), Bp: 뼈 바인드 좌표(관절까지 거리는 여기서). FBX 메시는 Z가 위라 bindMatrix로 돌려야 뼈와 맞음
    const m = ids.size, fall = new Float32Array(m), P = new Float32Array(m * 3), Bp = new Float32Array(m * 3), tv = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const w = wid[i]; P[w * 3] = pos.getX(i); P[w * 3 + 1] = pos.getY(i); P[w * 3 + 2] = pos.getZ(i);
      tv.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix); Bp[w * 3] = tv.x; Bp[w * 3 + 1] = tv.y; Bp[w * 3 + 2] = tv.z;
    }
    const dist = (w, j) => Math.hypot(Bp[w * 3] - j.x, Bp[w * 3 + 1] - j.y, Bp[w * 3 + 2] - j.z);
    for (let w = 0; w < m; w++) {
      let f = 0;
      for (const j of J) { const d = dist(w, j); f = Math.max(f, d <= SHOULDER.r0 ? 1 : d >= SHOULDER.r1 ? 0 : 1 - (d - SHOULDER.r0) / (SHOULDER.r1 - SHOULDER.r0)); }
      fall[w] = f;
    }
    // 가중치: 묶은 점마다 뼈 → 값 (바꾸는 건 어깨 둘레 점만, 바깥 점은 이웃 값으로만 씀)
    const W = new Array(m).fill(null);
    for (let i = 0; i < n; i++) {
      const w = wid[i]; if (W[w]) continue;
      const o = new Map(); for (let j = 0; j < 4; j++) { const v = sw0.getComponent(i, j); if (v > 0) o.set(si0.getComponent(i, j), (o.get(si0.getComponent(i, j)) || 0) + v); }
      W[w] = o;
    }
    const nb = Array.from({ length: m }, () => new Set()), idx = g0.index ? g0.index.array : null, cnt = idx ? idx.length : n;
    for (let t = 0; t < cnt; t += 3) {
      const a = wid[idx ? idx[t] : t], b = wid[idx ? idx[t + 1] : t + 1], c = wid[idx ? idx[t + 2] : t + 2];
      if (fall[a] <= 0 && fall[b] <= 0 && fall[c] <= 0) continue;
      nb[a].add(b); nb[a].add(c); nb[b].add(a); nb[b].add(c); nb[c].add(a); nb[c].add(b);
    }
    const act = []; for (let w = 0; w < m; w++) if (fall[w] > 0 && nb[w].size) act.push(w);
    for (let it = 0; it < SHOULDER.iters; it++) {
      const next = new Map();
      for (const w of act) {
        const acc = new Map();
        for (const q of nb[w]) for (const [b, v] of W[q]) acc.set(b, (acc.get(b) || 0) + v / nb[w].size);
        const a = SHOULDER.a * fall[w], o = new Map();
        for (const [b, v] of W[w]) o.set(b, v * (1 - a));
        for (const [b, v] of acc) o.set(b, (o.get(b) || 0) + v * a);
        next.set(w, o);
      }
      for (const [w, o] of next) W[w] = o;
    }
    // 위팔 띠의 모양도 고름: 원래 모델은 반팔 티셔츠였던 몸이라 위팔 위쪽 1/4쯤(관절에서 5~8cm)에 둘레가 0.5~1cm 안으로 꺾인 고리가 있음
    // → 딜러 옷(민소매·오프숄더·긴소매)에서는 그게 팔에 접힌 자국처럼 보임. 팔 축 기준으로 같은 방향의 위(t0)·아래(t1) 둘레를 이어
    // 그보다 안으로 들어간 점만 밖으로 채워 줌 (안으로는 절대 안 밈, 위팔에 주로 붙은 점만)
    const mv = new Float32Array(m * 3), bandV = [];
    const inv = mesh.bindMatrix.clone().invert(), SEC = 8, { t0, t1 } = SHOULDER;
    for (const S of ['L', 'R']) {
      const k0 = bones.findIndex(b => b.name.endsWith(`${S}_UpperArm`)), k1 = bones.findIndex(b => b.name.endsWith(`${S}_Forearm`));
      if (k0 < 0 || k1 < 0) continue;
      const Jp = new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[k0].clone().invert());
      const ax = new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[k1].clone().invert()).sub(Jp).normalize();
      const u1 = new THREE.Vector3(0, 1, 0).addScaledVector(ax, -ax.y).normalize(), u2 = ax.clone().cross(u1);
      const cyl = new Array(m), ring = { lo: new Float32Array(SEC), hi: new Float32Array(SEC), nl: new Float32Array(SEC), nh: new Float32Array(SEC) };
      for (let w = 0; w < m; w++) {
        let u = 0; for (const [b, v] of W[w]) if (bones[b].name.endsWith(`${S}_UpperArm`)) u += v;
        if (u < 0.3) continue;
        tv.set(Bp[w * 3] - Jp.x, Bp[w * 3 + 1] - Jp.y, Bp[w * 3 + 2] - Jp.z);
        const t = tv.dot(ax); tv.addScaledVector(ax, -t); const r = tv.length();
        if (t < t0 - 1.5 || t > t1 + 1.5 || r > 9) continue;
        const th = Math.atan2(tv.dot(u2), tv.dot(u1)), s = ((Math.round(th / (2 * Math.PI) * SEC) % SEC) + SEC) % SEC;
        cyl[w] = { t, r, s, u };
        if (Math.abs(t - t0) < 1.5) { ring.lo[s] += r; ring.nl[s]++; }
        if (Math.abs(t - t1) < 1.5) { ring.hi[s] += r; ring.nh[s]++; }
      }
      for (let w = 0; w < m; w++) {
        const c = cyl[w]; if (!c || c.t <= t0 || c.t >= t1 || !ring.nl[c.s] || !ring.nh[c.s]) continue;
        const f = (c.t - t0) / (t1 - t0), want = (ring.lo[c.s] / ring.nl[c.s]) * (1 - f) + (ring.hi[c.s] / ring.nh[c.s]) * f;
        const push = Math.min(SHOULDER.maxPush, want - c.r) * Math.min(1, (c.u - 0.3) / 0.3);
        if (push <= 0.02) continue;
        tv.set(Bp[w * 3] - Jp.x, Bp[w * 3 + 1] - Jp.y, Bp[w * 3 + 2] - Jp.z); const t = tv.dot(ax); tv.addScaledVector(ax, -t).normalize();
        const q = new THREE.Vector3(Bp[w * 3], Bp[w * 3 + 1], Bp[w * 3 + 2]).addScaledVector(tv, push).applyMatrix4(inv);
        mv[w * 3] = q.x - P[w * 3]; mv[w * 3 + 1] = q.y - P[w * 3 + 1]; mv[w * 3 + 2] = q.z - P[w * 3 + 2];
        bandV.push(w);
      }
    }
    // 법선은 옮긴 점과 그 이웃 한 겹까지 다시 (이웃 점 법선에 남은 옛 턱 그늘이 줄처럼 보이지 않게)
    const band = new Set(bandV), nset = new Set(bandV);
    for (let t = 0; t < cnt; t += 3) {
      const tri = [wid[idx ? idx[t] : t], wid[idx ? idx[t + 1] : t + 1], wid[idx ? idx[t + 2] : t + 2]];
      if (tri.some(w => band.has(w))) tri.forEach(w => nset.add(w));
    }
    res = { wid, act: new Set(act), W, mv, band, nset };
    smoothCache.set(key, res);
  }
  const si = si0.clone(), sw = sw0.clone();
  for (let i = 0; i < n; i++) {
    const w = res.wid[i]; if (!res.act.has(w)) continue;
    const top = [...res.W[w]].sort((x, y) => y[1] - x[1]).slice(0, 4), tot = top.reduce((s, x) => s + x[1], 0) || 1;
    for (let j = 0; j < 4; j++) { si.setComponent(i, j, top[j] ? top[j][0] : 0); sw.setComponent(i, j, top[j] ? top[j][1] / tot : 0); }
  }
  const g = mesh.geometry = g0.clone();
  g.setAttribute('skinIndex', si); g.setAttribute('skinWeight', sw);
  if (res.band.size) { // 옮긴 점의 법선은 같은 자리 점끼리 면 법선을 모아 다시 (UV 이음새에 선이 생기지 않게 옮긴 곳만)
    const p = g.attributes.position, nr = g.attributes.normal, ix = g.index ? g.index.array : null, cn = ix ? ix.length : n;
    for (let i = 0; i < n; i++) { const w = res.wid[i]; if (res.band.has(w)) p.setXYZ(i, p.getX(i) + res.mv[w * 3], p.getY(i) + res.mv[w * 3 + 1], p.getZ(i) + res.mv[w * 3 + 2]); }
    if (nr) {
      const acc = new Map(), A = new THREE.Vector3(), Bv = new THREE.Vector3(), Cv = new THREE.Vector3();
      for (let t = 0; t < cn; t += 3) {
        const a = ix ? ix[t] : t, b = ix ? ix[t + 1] : t + 1, c = ix ? ix[t + 2] : t + 2;
        const wa = res.wid[a], wb = res.wid[b], wc = res.wid[c];
        if (!res.nset.has(wa) && !res.nset.has(wb) && !res.nset.has(wc)) continue;
        A.fromBufferAttribute(p, a); Bv.fromBufferAttribute(p, b).sub(A); Cv.fromBufferAttribute(p, c).sub(A); Bv.cross(Cv);
        for (const w of [wa, wb, wc]) { const o = acc.get(w) || [0, 0, 0]; o[0] += Bv.x; o[1] += Bv.y; o[2] += Bv.z; acc.set(w, o); }
      }
      for (let i = 0; i < n; i++) {
        const w = res.wid[i]; if (!res.nset.has(w)) continue;
        const o = acc.get(w), l = Math.hypot(...o) || 1;
        nr.setXYZ(i, o[0] / l, o[1] / l, o[2] / l);
      }
      nr.needsUpdate = true;
    }
    p.needsUpdate = true; g.computeBoundingSphere();
  }
}

// 앉으면 허벅지를 따라 앞으로 눕는 퍼진 치마 앞자락이 위로 솟아 테이블 펠트를 뚫음 → 테이블 밑(딜러 자리 파임 원 바깥)에서는 높이를 테이블 아래로 눌러 둠
// clip: x,z = 파임 원 중심, y = 반지름, w = 누를 높이 (99면 끔). 월드가 매 프레임 앉아 있을 때만 켬
// low: 실사 몸처럼 치마가 몸과 한 덩어리일 때 - 아랫몸(선 자세에서 허리 아래, 손 안쪽)만 누름. 값은 점 위치를 cm 로 되돌리는 행렬 (slim.js 가 줄인 모양이면 그 행렬)
// lap: 골반 높이(월드 y). 앉거나 일어설 때 허벅지를 따라 올라온 치마가 무릎 위로 부풀지 않게, 아랫몸은 골반보다 조금 위에서 부드럽게 멈춤
function clipUnderTable(mat, clip, low = null, lap = null) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey?.bind(mat), own = prev && prev !== THREE.Material.prototype.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (own) prev(sh, r); // 가장자리 빛(rim)처럼 먼저 붙은 수정도 그대로
    sh.uniforms.uClip = clip;
    if (low) Object.assign(sh.uniforms, { uClipCm: { value: low }, uLap: lap });
    sh.vertexShader = (low ? 'uniform mat4 uClipCm;\nuniform float uLap;\n' : '') + 'uniform vec4 uClip;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      {
        vec4 cw = modelMatrix * vec4(transformed, 1.0);
        vec2 dd = cw.xz - uClip.xz;
        ${low ? `vec3 cm = (uClipCm * vec4(position, 1.0)).xyz; bool cl = cm.y < 90.0 && abs(cm.x) < 45.0;
        if (cl && cw.y > uLap) {
          cw.y = mix(cw.y, uLap + 0.07 * (1.0 - exp((uLap - cw.y) / 0.07)), smoothstep(90.0, 80.0, cm.y));
          mvPosition = viewMatrix * cw;
          gl_Position = projectionMatrix * mvPosition;
        }` : 'const bool cl = true;'}
        if (cl && uClip.w < 50.0 && dot(dd, dd) > uClip.y * uClip.y && cw.y > uClip.w${low ? ' - 0.08' : ''}) { // 실사 몸은 칩 통 바닥보다도 아래로
          cw.y = uClip.w${low ? ' - 0.08' : ''};
          mvPosition = viewMatrix * cw;
          gl_Position = projectionMatrix * mvPosition;
        }
      }`);
  };
  mat.customProgramCacheKey = () => 'clipUnderTable' + (low ? 'Low' : '') + (own && prevKey ? prevKey() : '');
  return mat;
}

// AvatarBody를 만든 직후(바인드 자세일 때) 부름: 딜러 재질을 입히고 치마·모자 모양을 뼈에 붙임
export function dressDealer(body, assets) {
  // 제미나이 검수(3차): 입꼬리만 당겨진 '입만 웃는' 얼굴 → 입꼬리 당김 20% 줄이고 광대·볼 올림과 아래 눈꺼풀 조임을 더함
  body.faceK = { ...(body.faceK || {}), mouth: 0.8, cheek: 1.7, lidUp: 2.0 };
  const M = materials(assets.tex), model = body.model;
  let base = null;
  model.traverse(m => {
    if (!m.isMesh) return;
    if (m.isSkinnedMesh && !base) base = m;
    const pick = x => (/opacity/i.test(x.name) ? M.hair : /head/i.test(x.name) ? M.head : M.body);
    m.material = Array.isArray(m.material) ? m.material.map(pick) : pick(m.material);
  });
  if (!base) return body;
  smoothShoulders(base);
  if (M.eye) splitEyes(base, M.head, M.eye);
  if (assets.real) {
    // 실사 몸에서 원래 머리 재질은 머리 모양 껍데기·입안만 그림: 번들거리지 않게 광택을 줄이고, 머리카락 카드는 반투명 회색 테두리가 덜 보이게 더 잘라 냄
    if (M.head.isMeshPhysicalMaterial) Object.assign(M.head, { specularIntensity: 0.12, sheen: 0, envMapIntensity: 0.12 });
    if (QUALITY === 'mid') catchlight(M.head); // 실사 몸에서 원래 머리 재질은 눈알(+입안)만 그림 (원래 모델은 인덱스가 없어 splitEyes 가 눈을 따로 못 떼어 냄) → 여기에 눈 반사점
    if (M.hair) M.hair.alphaTest = 0.5;
    const RH = assets.real.hair;
    hideOldSkin(base, M, RH ? new Set() : assets.real.keep, !!assets.meta.sealedMouth); // 새 머리카락이 있으면 원래 머리 덩어리 껍데기도 숨김
    const rm = realBody(base, assets.real);
    { // 치마가 몸과 한 덩어리인 실사 몸: 앉으면 앞자락이 테이블 위로 솟지 않게 (그림자도 같이)
      const clip = body.skirtClip = { value: new THREE.Vector4(0, 0, 0, 99) }, cm = assets.real.g.userData.dq || new THREE.Matrix4(), lap = body.lapY = { value: 99 };
      for (const x of [rm.material].flat()) clipUnderTable(x, clip, cm, lap);
      rm.customDepthMaterial = clipUnderTable(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), clip, cm, lap);
    }
    base.parent.add(rm); body.realMesh = rm; addForeTwist(body, rm);
    if (RH) {
      keepLashes(base, M); // 원래 머리카락 묶음에서 속눈썹만 남김
      const hm = realBody(base, { g: RH.g, bones: RH.bones, skin: null }, new THREE.MeshStandardMaterial({ map: RH.tex, alphaTest: LITE ? 0.36 : 0.45, side: THREE.DoubleSide, roughness: RH.rough, metalness: 0, ...(RH.g.attributes.strand && dealerEnv ? { envMap: dealerEnv, envMapIntensity: 0.3 } : {}) }));
      if (RH.g.attributes.strand) {
        rim(strandHair(hm.material, RH.gloss), 0.9, RIM.hairLo);
        if (!LITE) { // 가닥 끝의 반투명한 가장자리: 속은 위에서 또렷하게 그렸고, 그 둘레만 한 번 더 옅게 (PC 화질 높음)
          const soft = rim(strandHair(new THREE.MeshStandardMaterial({ map: RH.tex, alphaTest: 0.04, transparent: true, depthWrite: false, depthFunc: THREE.LessDepth, side: THREE.DoubleSide, roughness: RH.rough, metalness: 0, ...(dealerEnv ? { envMap: dealerEnv, envMapIntensity: 0.3 } : {}) }), RH.gloss), 0.9, RIM.hairLo);
          const sm = new THREE.SkinnedMesh(hm.geometry, soft); sm.bind(hm.skeleton, hm.bindMatrix); sm.frustumCulled = false; sm.receiveShadow = true; sm.renderOrder = 2; base.parent.add(sm); body.realHairSoft = sm;
        }
      }
      if (LITE) hm.onBeforeRender = r => { const T = r.getRenderTarget(); HAIRPX.value = (T ? T.height : r.domElement.height) / 2; };
      base.parent.add(hm); body.realHair = hm;
    }
    assets = { ...assets, morph: null }; // 얼굴 모양은 실사 몸에 이미 맞춰 둠
  }
  const hairMesh = !assets.real?.hair && assets.hairMesh && donorHair(base, assets.hairMesh, M.hair, assets.real ? assets.meta.hairPuff : 0, !!assets.real);
  if (!hairMesh && assets.real && !assets.real.hair && M.hair) { // 원래 머리카락을 쓰는 실사풍 딜러도 이마 띠 가닥은 뺌
    const mats = [base.material].flat(), g = base.geometry = base.geometry.clone(), hairT = new Uint8Array((g.index ? g.index.count : g.attributes.position.count) / 3 + 1);
    for (const gr of g.groups) if (mats[gr.materialIndex] === M.hair) for (let t = gr.start; t < gr.start + gr.count; t += 3) hairT[t / 3] = 1;
    cutFringe(g, base.skeleton.bones.map(b => b.name), t => hairT[t / 3]);
    if (assets.meta.dropFrontCards) dropFrontCards(g, t => hairT[t / 3]);
  }
  if (hairMesh) { // 원래 머리카락(재질 묶음)은 숨기고 고른 머리를 같은 뼈에 붙임
    const hide = new THREE.MeshBasicMaterial({ visible: false });
    base.material = [base.material].flat().map(x => (x === M.hair ? hide : x));
    base.parent.add(hairMesh);
    if (assets.hairMesh.shell) fitShell(base, assets.hairMesh.shell, x => x === M.head);
  }
  if (assets.morph) {
    morphHead(base, assets.morph, x => x === M.head || x === M.eye || x === M.hair, x => x === M.hair);
    if (hairMesh) morphHead(hairMesh, assets.morph, () => true, () => true);
  }
  for (const kind of ['skirt', 'hat']) {
    if (!assets.meta[kind] || !M[kind]) continue;
    const sh = shellMesh(kind, assets.meta[kind], base, model, M[kind]);
    const fv = assets.real && assets.meta.fabric?.[kind]; // 실사풍 몸이면 치마·모자도 몸 옷과 같은 옷감 재질
    if (fv && sh.material.isMeshPhysicalMaterial) fabric(sh.material, fv, sh.geometry);
    sh.castShadow = true; sh.receiveShadow = true;
    if (kind === 'skirt') {
      const clip = body.skirtClip ||= { value: new THREE.Vector4(0, 0, 0, 99) };
      clipUnderTable(sh.material, clip);
      sh.customDepthMaterial = clipUnderTable(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), clip); // 그림자도 같이
    }
    base.parent.add(sh);
  }
  if (assets.trim && assets.meta.trim) {
    const tm = trimMesh(base, assets.trim, assets.meta.trim.t || 1, M.body);
    if (tm) base.parent.add(tm);
  }
  if (assets.meta.headScale) body.model.traverse(o => { if (o.isBone && o.name === 'Bip01_Head') o.scale.setScalar(assets.meta.headScale); }); // 몸에 비해 얼굴·머리가 커 보이는 딜러 (dealer.json headScale, 머리 뼈 아래 얼굴·눈·머리카락이 같이 줄어듦)
  return body;
}

// 털 장식(산타 옷 흰 털): 몸 삼각형 중 두께 지도(trim.png, 몸 텍스처 좌표)가 있는 곳을 잘게 나눠 지도 값 × t(cm)만큼 바깥으로 띄운 껍데기.
// 몸과 같은 텍스처·뼈 가중치를 써서 같이 움직이고, 가장자리는 두께 0이라 몸 표면에 붙어 둥글게 말린 털처럼 보임
function trimMesh(base, mask, t, bodyMat) {
  const g = base.geometry, pos = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv;
  const si = g.attributes.skinIndex, sw = g.attributes.skinWeight, idx = g.index ? g.index.array : null, mats = [base.material].flat();
  if (!nrm || !uv || !si) return null;
  const at = (u, v) => { // 겹선형 보간
    const x = Math.min(Math.max(u * mask.w - 0.5, 0), mask.w - 1.001), y = Math.min(Math.max((1 - v) * mask.h - 0.5, 0), mask.h - 1.001);
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, V = mask.v, w = mask.w;
    return (V[y0 * w + x0] * (1 - fx) + V[y0 * w + x0 + 1] * fx) * (1 - fy) + (V[(y0 + 1) * w + x0] * (1 - fx) + V[(y0 + 1) * w + x0 + 1] * fx) * fy;
  };
  const N = 4, P = [], U = [], SI = [], SW = [];
  const groups = g.groups.length ? g.groups : [{ start: 0, count: idx ? idx.length : pos.count, materialIndex: 0 }];
  const pt = (c, b) => { // 삼각형 안 한 점(무게 b)
    const p = [0, 0, 0], n = [0, 0, 0], q = [0, 0];
    for (let k = 0; k < 3; k++) {
      const v = c[k], w = b[k];
      p[0] += pos.getX(v) * w; p[1] += pos.getY(v) * w; p[2] += pos.getZ(v) * w;
      n[0] += nrm.getX(v) * w; n[1] += nrm.getY(v) * w; n[2] += nrm.getZ(v) * w;
      q[0] += uv.getX(v) * w; q[1] += uv.getY(v) * w;
    }
    const l = Math.hypot(n[0], n[1], n[2]) || 1, m = at(q[0], q[1]), o = m * t;
    // 뼈 가중치도 세 꼭짓점 것을 무게대로 섞어 위 4개만 (어깨처럼 크게 구부러지는 곳에서 조각이 벌어지지 않게)
    const acc = new Map();
    for (let k = 0; k < 3; k++) for (let j = 0; j < 4; j++) {
      const bw = sw.getComponent(c[k], j) * b[k]; if (bw <= 0) continue;
      const bi = si.getComponent(c[k], j); acc.set(bi, (acc.get(bi) || 0) + bw);
    }
    const top = [...acc].sort((x, y) => y[1] - x[1]).slice(0, 4), tot = top.reduce((a, x) => a + x[1], 0) || 1;
    while (top.length < 4) top.push([0, 0]);
    return { p: [p[0] + n[0] / l * o, p[1] + n[1] / l * o, p[2] + n[2] / l * o], q, m, si: top.map(x => x[0]), sw: top.map(x => x[1] / tot) };
  };
  for (const gr of groups) {
    if (mats[gr.materialIndex] !== bodyMat) continue;
    for (let i = gr.start; i < gr.start + gr.count; i += 3) {
      const c = [0, 1, 2].map(k => (idx ? idx[i + k] : i + k));
      let hit = false;
      for (let a = 0; a <= N && !hit; a++) for (let b = 0; a + b <= N && !hit; b++) if (at(...[0, 1].map(j => (uv.getComponent(c[0], j) * (N - a - b) + uv.getComponent(c[1], j) * a + uv.getComponent(c[2], j) * b) / N)) > 0.03) hit = true;
      if (!hit) continue;
      const grid = [];
      for (let a = 0; a <= N; a++) { grid[a] = []; for (let b = 0; a + b <= N; b++) grid[a][b] = pt(c, [(N - a - b) / N, a / N, b / N]); }
      const tri = (x, y, z) => {
        if (Math.max(x.m, y.m, z.m) < 0.08) return; // 털 가장자리 밖(두께 거의 0)은 몸 표면 그대로라 버림
        for (const v of [x, y, z]) { P.push(...v.p); U.push(...v.q); SI.push(...v.si); SW.push(...v.sw); }
      };
      for (let a = 0; a < N; a++) for (let b = 0; a + b < N; b++) {
        tri(grid[a][b], grid[a + 1][b], grid[a][b + 1]);
        if (a + b < N - 1) tri(grid[a + 1][b], grid[a + 1][b + 1], grid[a][b + 1]);
      }
    }
  }
  if (!P.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  smoothNormals(geo);
  const mat = bodyMat.clone();
  Object.assign(mat, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  if (mat.isMeshPhysicalMaterial) Object.assign(mat, { sheen: 0.8, sheenRoughness: 0.9, sheenColor: new THREE.Color('#ffffff'), roughness: 0.95 });
  const m = new THREE.SkinnedMesh(geo, mat);
  m.bind(base.skeleton, base.bindMatrix);
  m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
  return m;
}
// 같은 자리 점끼리 면 법선을 모아 부드럽게 (삼각형마다 따로 만든 점이라)
function smoothNormals(geo) {
  const p = geo.attributes.position.array, n = new Float32Array(p.length), acc = new Map(), key = i => `${Math.round(p[i] * 50)},${Math.round(p[i + 1] * 50)},${Math.round(p[i + 2] * 50)}`;
  for (let i = 0; i < p.length; i += 9) {
    const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2], bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
    const f = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    for (let k = 0; k < 9; k += 3) { const s = key(i + k), a = acc.get(s) || [0, 0, 0]; a[0] += f[0]; a[1] += f[1]; a[2] += f[2]; acc.set(s, a); }
  }
  for (let i = 0; i < p.length; i += 3) { const a = acc.get(key(i)), l = Math.hypot(...a) || 1; n[i] = a[0] / l; n[i + 1] = a[1] / l; n[i + 2] = a[2] / l; }
  geo.setAttribute('normal', new THREE.BufferAttribute(n, 3));
}

// 머리 재질 묶음에서 눈알 삼각형(텍스처 왼쪽 아래 눈알 원)을 떼어 eye 재질 묶음으로
function splitEyes(mesh, head, eye) {
  const mats = [mesh.material].flat(), hi = mats.indexOf(head);
  if (hi < 0 || !mesh.geometry.index) return;
  const g = mesh.geometry = mesh.geometry.clone(), ia = g.index.array, uv = g.attributes.uv, ei = mats.length;
  const inEye = v => { const du = uv.getX(v) - 0.262, dv = 1 - uv.getY(v) - 0.93; return du * du + dv * dv < 0.065 * 0.065; };
  const groups = g.groups.length ? g.groups : [{ start: 0, count: ia.length, materialIndex: 0 }], out = [];
  for (const gr of groups) {
    if (gr.materialIndex !== hi) { out.push(gr); continue; }
    const a = [], b = [];
    for (let i = gr.start; i < gr.start + gr.count; i += 3) (inEye(ia[i]) && inEye(ia[i + 1]) && inEye(ia[i + 2]) ? b : a).push(ia[i], ia[i + 1], ia[i + 2]);
    ia.set(a, gr.start); ia.set(b, gr.start + a.length);
    out.push({ start: gr.start, count: a.length, materialIndex: hi });
    if (b.length) out.push({ start: gr.start + a.length, count: b.length, materialIndex: ei });
  }
  g.clearGroups(); for (const x of out) g.addGroup(x.start, x.count, x.materialIndex);
  g.index.needsUpdate = true;
  mesh.material = [...mats, eye];
}
// 다른 모델 머리카락을 딜러 뼈대에 묶음: 그 모델의 바인드(뼈 역행렬)를 그대로 써서 딜러 뼈를 따라 움직임 (Rocketbox 여자 모델은 뼈 이름·머리 위치가 같음)
// 이마를 가로지르는 납작한 앞머리 가닥 빼기 (실사풍): 이마에 붙은 검은 띠처럼 보임. 좌표는 z 위, -y 앞(원래 FBX 그대로).
// 눈 뼈 점 높이 기준 눈 위 0.8~9cm(헤어라인 밑동까지), 가운데 ±7cm, 눈보다 2.2cm 안쪽까지 앞인 삼각형. use(t): 그 삼각형이 머리카락인지 (없으면 전부)
// 얼굴 앞까지 내려오는 옆머리 카드 덩어리를 통째로 뺌 (dealer.json dropFrontCards): 띠만 자르면 카드가 직선으로 잘려 보여서
// 원래 F08 몸 좌표(위 z, 앞 -y, cm). 붙어 있는 삼각형(같은 자리 점)끼리 묶고, 삼각형 60개 넘고 얼굴 앞(-y > 4.5)까지 온 덩어리만 (속눈썹은 작아서 남음)
function dropFrontCards(g, use) {
  const p = g.attributes.position, ia = g.index.array, id = new Map(), par = [], tri = [];
  const f = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const gid = v => { const k = Math.round(p.getX(v) * 50) + ',' + Math.round(p.getY(v) * 50) + ',' + Math.round(p.getZ(v) * 50); if (!id.has(k)) { id.set(k, par.length); par.push(par.length); } return id.get(k); };
  for (let t = 0; t < ia.length; t += 3) {
    if (!use(t) || (ia[t] === ia[t + 1] && ia[t] === ia[t + 2])) continue;
    const a = gid(ia[t]), b = gid(ia[t + 1]), c = gid(ia[t + 2]); par[f(b)] = f(a); par[f(c)] = f(a); tri.push([t, a]);
  }
  const st = new Map();
  for (const [t, a] of tri) { const r = f(a), s = st.get(r) || { n: 0, fy: 1e9 }; s.n++; for (let k = 0; k < 3; k++) s.fy = Math.min(s.fy, p.getY(ia[t + k])); st.set(r, s); }
  let n = 0;
  for (const [t, a] of tri) { const s = st.get(f(a)); if (s.n > 60 && s.fy < -4.5) { ia[t + 1] = ia[t + 2] = ia[t]; n++; } }
  g.index.needsUpdate = true;
  return n;
}
function cutFringe(g, boneNames, use) {
  // 좌표축이 메시마다 달라서(기증 머리 z 위·-y 앞, 원래 몸은 다를 수 있음) 눈·머리 점으로 위·앞 축을 찾음
  const p = g.attributes.position, sw = g.attributes.skinWeight, si = g.attributes.skinIndex;
  const eyeB = boneNames.map(n => /Eye/.test(n)), headB = boneNames.map(n => n === 'Bip01_Head');
  const e = [0, 0, 0], h = [0, 0, 0]; let en = 0, hn = 0;
  for (let i = 0; i < p.count; i++) {
    let we = 0, wh = 0; for (let k = 0; k < 4; k++) { const b = si.getComponent(i, k), w = sw.getComponent(i, k); if (eyeB[b]) we += w; if (headB[b]) wh += w; }
    const v = [p.getX(i), p.getY(i), p.getZ(i)];
    if (we > 0.5) { for (let a = 0; a < 3; a++) e[a] += v[a]; en++; } else if (wh > 0.5) { for (let a = 0; a < 3; a++) h[a] += v[a]; hn++; }
  }
  if (!en || !hn) return 0;
  for (let a = 0; a < 3; a++) { e[a] /= en; h[a] /= hn; }
  const up = [0, 1, 2].reduce((m, a) => (Math.abs(e[a] - 160) < Math.abs(e[m] - 160) ? a : m), 0);
  const rest = [0, 1, 2].filter(a => a !== up), fr = Math.abs(e[rest[0]] - h[rest[0]]) > Math.abs(e[rest[1]] - h[rest[1]]) ? rest[0] : rest[1];
  const lat = rest.find(a => a !== fr), fs = Math.sign(e[fr] - h[fr]) || 1, P = [0, 0, 0];
  const band = i => { P[0] = p.getX(i); P[1] = p.getY(i); P[2] = p.getZ(i);
    return Math.abs(P[lat] - e[lat]) < 8.5 && P[up] > e[up] + 0.8 && P[up] < e[up] + 9 && P[fr] * fs > e[fr] * fs - 2.2; };
  let n = 0;
  if (g.index) {
    const ix = g.index.array.slice();
    for (let t = 0; t < ix.length; t += 3) {
      if (use && !use(t)) continue;
      if (band(ix[t]) && band(ix[t + 1]) && band(ix[t + 2])) { ix[t + 1] = ix[t + 2] = ix[t]; n++; } // 넓이 0 삼각형으로 (묶음 범위는 그대로)
    }
    g.setIndex(new THREE.BufferAttribute(ix, 1));
  } else { // 점을 공유하지 않는 메시(원래 F08 몸): 세 점을 한 자리로 모음
    const q = g.attributes.position = p.clone();
    for (let t = 0; t + 2 < q.count; t += 3) {
      if (use && !use(t)) continue;
      if (band(t) && band(t + 1) && band(t + 2)) { for (const k of [t + 1, t + 2]) q.setXYZ(k, q.getX(t), q.getY(t), q.getZ(t)); n++; }
    }
  }
  return n;
}
// puff(cm): 머리 볼륨 — 정수리 아래 점(머리 가운데)에서 바깥으로 부풀림 (그 높이 아래는 옆으로만). 기증 머리 좌표는 z가 위
function donorHair(base, H, mat, puff = 0, trimFringe = false) {
  const byName = {}; for (const b of base.skeleton.bones) byName[b.name] = b;
  const head = byName.Bip01_Head; if (!head) return null;
  const bones = H.bones.map(n => byName[n] || head);
  mat = mat.clone(); mat.color.setScalar(0.9); // 가닥은 빛을 더 받아 머리 덩어리보다 떠 보여서 살짝 어둡게
  const g = H.g.clone();
  if (trimFringe) cutFringe(g, H.bones, null);
  if (puff) {
    const p = g.attributes.position = g.attributes.position.clone(), n = p.count; let top = -1e9;
    for (let i = 0; i < n; i++) top = Math.max(top, p.getZ(i));
    const xs = [], ys = []; for (let i = 0; i < n; i++) if (p.getZ(i) > top - 4) { xs.push(p.getX(i)); ys.push(p.getY(i)); }
    const med = a => a.sort((q, r) => q - r)[a.length >> 1], cx = med(xs), cy = med(ys), cz = top - 9;
    for (let i = 0; i < n; i++) {
      const dx = p.getX(i) - cx, dy = p.getY(i) - cy, dz = Math.max(0, p.getZ(i) - cz), r = Math.hypot(dx, dy, dz);
      if (r > 1e-3) p.setXYZ(i, p.getX(i) + dx / r * puff, p.getY(i) + dy / r * puff, p.getZ(i) + dz / r * puff);
    }
  }
  const m = new THREE.SkinnedMesh(g, mat);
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
// mo.e(있으면): 눈꺼풀 테두리를 사진 눈매에 맞춘 점별 이동 (원래 점 위치 0.01cm 반올림 → 이동량). 속눈썹처럼 목록에 없는 점(near)은 가장 가까운 눈꺼풀 점을 따라감
function morphHead(mesh, mo, use, near = () => false) {
  const g = mesh.geometry = mesh.geometry.clone(), pos = g.attributes.position, mats = [mesh.material].flat();
  const c = mo.c, w = mo.w, n = c.length / 3, is2 = 1 / (mo.s * mo.s), done = new Uint8Array(pos.count);
  const idx = g.index ? g.index.array : null;
  const groups = g.groups.length ? g.groups : [{ start: 0, count: idx ? idx.length : pos.count, materialIndex: 0 }];
  const E = mo.e, ek = E ? E.k : [], ed = E ? E.d : [], en = ek.length / 3, emap = new Map();
  const key = (x, y, z) => `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
  for (let k = 0; k < en; k++) emap.set(key(ek[k * 3], ek[k * 3 + 1], ek[k * 3 + 2]), k);
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let k = 0; k < en; k++) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], ek[k * 3 + a] - 0.5); hi[a] = Math.max(hi[a], ek[k * 3 + a] + 0.5); }
  const eyeDelta = (x, y, z, nearOk) => {
    if (!en || x < lo[0] || x > hi[0] || y < lo[1] || y > hi[1] || z < lo[2] || z > hi[2]) return -1;
    const k = emap.get(key(x, y, z)); if (k !== undefined) return k;
    if (!nearOk) return -1;
    let best = -1, bd = 0.16; // 0.4cm 안
    for (let j = 0; j < en; j++) { const ex = x - ek[j * 3], ey = y - ek[j * 3 + 1], ez = z - ek[j * 3 + 2], q = ex * ex + ey * ey + ez * ez; if (q < bd) { bd = q; best = j; } }
    return best;
  };
  for (const gr of groups) {
    const mat = mats[gr.materialIndex] || mats[0];
    if (!use(mat)) continue;
    const nearOk = near(mat);
    for (let i = gr.start; i < gr.start + gr.count; i++) {
      const v = idx ? idx[i] : i; if (done[v]) continue; done[v] = 1;
      const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v); let dx = 0, dy = 0, dz = 0;
      for (let k = 0; k < n; k++) {
        const ex = x - c[k * 3], ey = y - c[k * 3 + 1], ez = z - c[k * 3 + 2], q = (ex * ex + ey * ey + ez * ez) * is2;
        if (q > 9) continue;
        const f = Math.exp(-q); dx += w[k * 3] * f; dy += w[k * 3 + 1] * f; dz += w[k * 3 + 2] * f;
      }
      const k = eyeDelta(x, y, z, nearOk);
      if (k >= 0) { dx += ed[k * 3]; dy += ed[k * 3 + 1]; dz += ed[k * 3 + 2]; }
      pos.setXYZ(v, x + dx, y + dy, z + dz);
    }
  }
  pos.needsUpdate = true; g.computeBoundingSphere();
}
