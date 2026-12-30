// 플레이어 10종의 모습: 전용 파일(hi.bin·lo.bin + webp) 읽기와 재질. 원본은 Microsoft Rocketbox (MIT), 굽는 도구는 tools/players/bake.py
// 뼈 이름·구조·쉬는 자세는 Rocketbox 그대로라 avatar.js 의 AvatarBody 가 예전 model.fbx 와 똑같이 움직임
import * as THREE from 'three';
import { asset } from './assets.js';

const loader = new THREE.TextureLoader();
function texture(url, srgb, aniso) {
  return loader.loadAsync(asset(url)).then(t => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t; });
}

// ── 몸 파일 ──  'HNAV' + 머리말 길이(u32) + 머리말(JSON) + 버퍼.  위치는 int16, 법선+가림(AO)은 int8 네 칸, uv 는 uint16
function parse(buf) {
  const dv = new DataView(buf); if (dv.getUint32(0, false) !== 0x484e4156) throw new Error('avatar file');
  const n = dv.getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))), base = 8 + n;
  const at = (k, T) => { const [o, c] = h.layout[k]; return new T(buf, base + o, c); };
  const g = new THREE.BufferGeometry(), IA = THREE.InterleavedBufferAttribute, IB = THREE.InterleavedBuffer;
  g.setAttribute('position', new IA(new IB(at('pos', Int16Array), 4), 3, 0, true));
  const nb = new IB(at('nrm', Int8Array), 4); g.setAttribute('normal', new IA(nb, 3, 0, true)); g.setAttribute('ao', new IA(nb, 1, 3, true));
  g.setAttribute('uv', new THREE.BufferAttribute(at('uv', Uint16Array), 2, true));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(at('si', Uint8Array), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(at('sw', Uint8Array), 4, true));
  if (h.layout.str) g.setAttribute('strand', new THREE.BufferAttribute(at('str', Int8Array), 4, true)); // 가닥 머리카락: 가닥 방향(xyz), 깊이를 옮길 거리(w, 1 = 4cm)
  g.setIndex(new THREE.BufferAttribute(at('ind', Uint16Array), 1));
  h.groups.forEach(x => g.addGroup(...x));
  const root = new THREE.Group(), all = [];
  h.nodes.forEach((x, i) => {
    const o = all[i] = i ? (x.b ? new THREE.Bone() : new THREE.Group()) : root;
    o.name = x.n; o.position.fromArray(x.p); o.quaternion.fromArray(x.q); o.scale.fromArray(x.s); if (i) all[x.u].add(o);
  });
  const inv = at('inv', Float32Array), bones = h.bones.map(i => all[i]);
  const mesh = new THREE.SkinnedMesh(g, null); mesh.name = 'player'; root.add(mesh);
  mesh.bind(new THREE.Skeleton(bones, bones.map((_, i) => new THREE.Matrix4().fromArray(inv, i * 16))), new THREE.Matrix4().makeScale(h.s, h.s, h.s).setPosition(...h.c));
  return { root, mesh, h };
}
// ── 재질 ──
// 딜러에게는 앞에서 비추는 전용 조명이 있지만 플레이어 얼굴은 램프를 등진 그늘이라 거의 검게 묻혔음
// → 테이블 위 가운데 쪽에서 얼굴로 오는 부드러운 빛을 재질 안에서 하나 더함 (자리마다 조명을 놓으면 모든 재질이 무거워짐). 자리는 월드 좌표로 정해져 어느 자리든 앞에서 비춤
// 평소 표정: smile 입꼬리, lid 눈꺼풀(크게 뜬 눈을 편하게), brow 눈썹(+올림 -내림), lop 왼쪽이 더 움직이는 정도
const MOOD = {
  Male_Adult_02: { smile: 0.16, lid: 0.17, brow: -0.06, lop: 0.2 }, Female_Adult_01: { smile: 0.24, lid: 0.05, brow: 0.06, lop: -0.12 }, Male_Adult_04: { smile: 0.12, lid: 0.1, brow: 0, lop: 0.16 },
  Female_Adult_04: { smile: 0.34, lid: 0.05, brow: 0.05, lop: 0.1 }, Male_Adult_06: { smile: 0.3, lid: 0.09, brow: 0.1, lop: 0.25 }, Female_Adult_12: { smile: 0.12, lid: 0.13, brow: -0.05, lop: -0.2 },
  Male_Adult_09: { smile: 0.22, lid: 0.2, brow: -0.05, lop: 0.1 }, Female_Adult_15: { smile: 0.3, lid: 0.07, brow: 0.08, lop: -0.15 }, Male_Adult_12: { smile: 0.12, lid: 0.2, brow: -0.12, lop: 0.12 }, Male_Adult_16: { smile: 0.2, lid: 0.11, brow: 0.05, lop: 0.2 },
};
export const KEY = { color: [1, 0.95, 0.88], mid: 1.5, low: 1.1, k: 0.45, y: 1.95, turn: 0.42, amb: [0.34, 0.325, 0.315] };
// 화면 톤(Neutral)이 어두운 색의 가장 약한 칸을 0 으로 깎아 초록·국방색으로 뜨는 것 되돌리기 (dealers.js TOE 와 같은 식)
const TOE = `{ float mn = min(outgoingLight.r, min(outgoingLight.g, outgoingLight.b)) * 1.1; outgoingLight += (mn < 0.04 ? sqrt(max(mn, 0.0) / 6.25) - mn : 0.04) / 1.1; }`;
const lin = c => { const k = new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace); return new THREE.Vector3(k.r, k.g, k.b); };
const lum = v => v.x * 0.2126 + v.y * 0.7152 + v.z * 0.0722;
const LOOK = new WeakMap(); // 재질 → { kind, u } (복제할 때 셰이더를 이어 붙이려고)

function inject(m, kind, u, o) {
  LOOK.set(m, { kind, u, o });
  const hi = o.hi, low = o.low, head = kind === 'head', hair = kind === 'hair';
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = `attribute float ao;\nvarying float vAo;\nvarying vec4 vKey;\n${hair && o.strand ? 'attribute vec4 strand;\nvarying vec4 vStrand;\n' : ''}` + sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      { vAo = ao; vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz; float cs = ${Math.cos(KEY.turn).toFixed(4)}, sn = ${Math.sin(KEY.turn).toFixed(4)};
        vec3 kp = vec3((wp.x * cs + wp.z * sn) * ${KEY.k}, ${KEY.y}, (wp.z * cs - wp.x * sn) * ${KEY.k});
        vKey = vec4((viewMatrix * vec4(kp, 1.0)).xyz, 0.12 + 0.88 * smoothstep(0.62, 1.1, wp.y)); ${hair && o.strand ? `vStrand = vec4(normalMatrix * (skinMatrix * vec4(strand.xyz, 0.0)).xyz, strand.w);
        // 화면 자리는 그대로 두고 깊이만 '두피 + 겹 순서' 자리로 옮김: 판끼리 뚫고 들어가 찢어져 보이거나, 가닥 사이의 몇 mm 틈마다 주변 가림(GTAO)이 검은 점으로 찍히던 것 방지
        vec4 fp = projectionMatrix * modelViewMatrix * vec4(transformed - normalize(objectNormal) * strand.w * 4.0, 1.0); gl_Position.z = fp.z / fp.w * gl_Position.w;` : ''} }`);
    let f = `uniform vec3 uKeyC, uAmb, uSkinG, uHairT, uTopT;\nuniform vec4 uRef;\nuniform vec3 uRef2;\nuniform sampler2D uK;\n${head && low && u.uHM ? 'uniform sampler2D uHM;\n' : ''}varying float vAo;\nvarying vec4 vKey;\n${hair && o.strand ? 'varying vec4 vStrand;\n' : ''}` + sh.fragmentShader;
    // 자리마다 무엇인지: 피부 sk, 눈 ey, 머리에 그린 머리카락 hr, 나머지는 천
    f = f.replace('#include <map_fragment>', `#include <map_fragment>
      ${hair ? 'float sk = 0.0, ey = 0.0, hr = 1.0, tp = 0.0, gl = 0.2;' : `vec3 kk = texture2D(uK, vMapUv).rgb; float gl = kk.r, ${head ? 'hr = kk.g, ey = smoothstep(0.4, 0.7, kk.b), sk = (1.0 - ey) * (1.0 - hr), tp = 0.0;' : 'sk = kk.g, ey = 0.0, hr = 0.0, tp = kk.b;'}`}
      float aoK = vAo;
      ${head && low && u.uHM ? `{ // 화질 낮음: 부드러운 겹이 없어 가닥 사이로 어두운 두피가 얼룩처럼 비치던 것 → 머리카락에 덮인 두피만 머리카락 평균색으로
        float cv = hr * (1.0 - smoothstep(0.45, 0.8, vAo)); diffuseColor.rgb = mix(diffuseColor.rgb, textureLod(uHM, vec2(0.5), 20.0).rgb, cv * 0.8); aoK = max(vAo, cv * 0.75); }` : ''}
      { // 캐릭터 만들기: 밝기 무늬는 두고 색만. 안 고른 색은 uniform 이 원래 값이라 그대로
        float L0 = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        diffuseColor.rgb *= mix(vec3(1.0), uSkinG, sk);
        if (uRef.y > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, uHairT * clamp(pow(L0 / uRef.x, uRef.y), 0.3, 2.4), hr);
        if (uRef.w > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, uTopT * clamp(pow(L0 / uRef.z, uRef.w), 0.35, 1.9), tp);
        diffuseColor.rgb *= mix(1.0, 0.68 + 0.45 * vAo, ey); // 눈: 눈꺼풀 그늘
      }`);
    f = f.replace('#include <roughnessmap_fragment>', `float roughnessFactor = ${hair ? '0.62' : 'mix(mix(mix(0.9 - 0.25 * gl, 0.6 - 0.2 * gl, sk), 0.72, hr), 0.09, ey)'};`);
    if (hi) f = f.replace('#include <lights_physical_fragment>', THREE.ShaderChunk.lights_physical_fragment.replace('float specularIntensityFactor = specularIntensity;', `float specularIntensityFactor = ${hair ? '0.35' : 'mix(mix(mix(0.25, 0.3 + 0.7 * gl, sk), 0.25, hr), 1.0, ey)'};`)
      + (hair ? '' : `\n#ifdef USE_SHEEN
        material.sheenColor = mix(diffuseColor.rgb * 0.55 + 0.012, vec3(0.13, 0.085, 0.07), sk) * (1.0 - ey) * (1.0 - hr); material.sheenRoughness = mix(0.55, 0.5, sk);
      #endif`));
    if (hair) f = f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      #ifdef DOUBLE_SIDED
        normal *= faceDirection; // 카드 뒷면도 머리 바깥을 향한 법선 그대로
      #endif
      ${o.strand ? 'hairT = vStrand.xyz; hairT = dot(hairT, hairT) > 0.01 ? normalize(hairT) : vec3(0.0); hairJ = (dot(diffuseColor.rgb, vec3(0.333)) - 0.03) * 2.0;' : ''}`);
    if (hair && o.strand) f = f.replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
      // 가닥을 따라 길게 맺히는 윤기 (Kajiya-Kay, 딜러 머리카락과 같은 식)
      vec3 hairT, diffuseHair; float hairJ;
      float strandLobe(vec3 n, vec3 h, float shift, float k) { float d = dot(normalize(hairT + n * shift), h); return pow(max(1.0 - d * d, 0.0), k); }
      void RE_Direct_Hair(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
        float nl = dot(geometryNormal, directLight.direction); vec3 h = normalize(directLight.direction + geometryViewDir), L = directLight.color * vAo;
        reflectedLight.directDiffuse += clamp(nl * 0.7 + 0.3, 0.0, 1.0) * L * BRDF_Lambert(diffuseHair);
        if (dot(hairT, hairT) < 0.01) return;
        float j = clamp(hairJ, -0.06, 0.12), a = clamp(nl * 1.3 + 0.15, 0.0, 1.0);
        reflectedLight.directSpecular += L * a * (0.014 * strandLobe(geometryNormal, h, -0.09 + j, 60.0) + (0.004 + 1.4 * diffuseHair / (1.0 + 5.0 * dot(diffuseHair, vec3(0.333)))) * 0.36 * strandLobe(geometryNormal, h, 0.13 + j, 12.0));
      }
      #undef RE_Direct
      #define RE_Direct RE_Direct_Hair`);
    f = f.replace('#include <lights_fragment_begin>', `${hair && o.strand ? 'diffuseHair = diffuseColor.rgb;' : ''}
      #include <lights_fragment_begin>
      { IncidentLight kl; kl.direction = normalize(vKey.xyz + vViewPosition); kl.color = uKeyC * vKey.w * mix(1.0, aoK, 0.75); kl.visible = true;
        RE_Direct(kl, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight); }`);
    f = f.replace('#include <lights_fragment_end>', `
      { // 둘레 빛: 초록 펠트가 비친 색은 빼고, 고른 부드러운 빛을 더함
        float up = (vec4(geometryNormal, 0.0) * viewMatrix).y;
        #if defined( USE_ENVMAP ) && defined( RE_IndirectDiffuse )
          iblIrradiance = mix(vec3(dot(iblIrradiance, vec3(0.3, 0.5, 0.2))), iblIrradiance, 0.3);
        #endif
        #if defined( RE_IndirectDiffuse )
          irradiance = irradiance * aoK + uAmb * PI * (0.75 + 0.25 * up) * (0.3 + 0.7 * vKey.w) * aoK;
        #endif
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          radiance = mix(vec3(dot(radiance, vec3(0.3, 0.5, 0.2))), radiance, 0.45) * aoK;
        #endif
      }
      #include <lights_fragment_end>
      { vec3 a = diffuseColor.rgb; float l = dot(reflectedLight.directDiffuse, vec3(0.333)); // 살: 그림자 경계에 붉은 기가 번짐
        reflectedLight.directDiffuse += a * vec3(0.20, 0.05, 0.03) * smoothstep(0.0, 0.25, l) * (1.0 - smoothstep(0.25, 0.9, l)) * sk;
        reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(1.07, 0.985, 0.94), sk); }`); // 살: 그늘 쪽도 따뜻하게 (예전엔 그늘진 얼굴이 잿빛)
    if (!hair) f = f.replace('#include <opaque_fragment>', `{ // 살: 어두운 색 되살리기(TOE)와 고른 둘레 빛에 씻긴 혈색을 되돌리고 명암을 조금 또렷하게. 눈: 보는 쪽 위에서 비친 작은 빛점
        float sl = dot(outgoingLight, vec3(0.299, 0.587, 0.114)); vec3 sc = max(sl + (outgoingLight - sl) * 1.06, 0.0);
        outgoingLight = mix(outgoingLight, sc * (0.88 + 0.28 * smoothstep(0.02, 0.42, sl)), sk);
        ${head ? `vec3 er = reflect(-normalize(vViewPosition), normalize(normal)); float cl = smoothstep(0.972, 0.99, dot(er, normalize(vec3(-0.34, 0.52, 0.78)))) + 0.12 * smoothstep(0.93, 0.98, dot(er, normalize(vec3(0.42, -0.2, 0.88))));
        outgoingLight += vec3(1.0, 0.95, 0.88) * cl * 0.85 * ey * smoothstep(0.25, 0.7, vAo);` : ''} }
      #include <opaque_fragment>`);
    f = f.replace('#include <opaque_fragment>', `${low ? '' : `{ vec3 rn = normalize(normal), rv = normalize(vViewPosition); // 가장자리 빛: 어두운 벽에서 윤곽이 떨어져 보이게 (딜러와 같은 식)
        float edge = pow(1.0 - clamp(abs(dot(rn, rv)), 0.0, 1.0), 2.6), upw = smoothstep(-0.25, 0.55, (vec4(rn, 0.0) * viewMatrix).y);
        outgoingLight += vec3(1.0, 0.82, 0.64) * 0.2 * vAo * edge * upw * (${hair ? '0.3' : 'mix(0.16, 0.42, sk)'} + 0.6 * diffuseColor.rgb) * (1.0 - 0.6 * clamp(dot(outgoingLight, vec3(0.299, 0.587, 0.114)), 0.0, 1.0)); }
      ${TOE}`}
      #include <opaque_fragment>`);
    sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => `player-${kind}${hi ? 'H' : low ? 'L' : 'M'}${u.uHM ? 'C' : ''}${hair && o.strand ? 'S' : ''}`;
  return m;
}
// 셰이더까지 그대로 복제 (Material.clone 은 onBeforeCompile 을 옮기지 않음). u2 를 주면 그 값만 바꿔 새로 붙임
export function cloneLook(m, u2) {
  const L = LOOK.get(m), c = m.clone();
  if (L) inject(c, L.kind, u2 ? { ...L.u, ...u2 } : L.u, L.o); else { c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; }
  return c;
}
export const lookOf = m => LOOK.get(m);

function materials(T, h, o) {
  const V = (a, k = 1) => new THREE.Vector3(...a).multiplyScalar(k);
  const u = k => ({ ...(o.low && k === 'head' && T.hair ? { uHM: { value: T.hair } } : {}), uK: { value: T[k + 'K'] || null }, uKeyC: { value: V(KEY.color, (o.low ? KEY.low : KEY.mid) * (o.keyK || 1)) }, uAmb: { value: V(KEY.amb, o.low ? 0 : 1) }, uSkinG: { value: new THREE.Vector3(1, 1, 1) }, uHairT: { value: new THREE.Vector3() }, uTopT: { value: new THREE.Vector3() }, uRef: { value: new THREE.Vector4(1, 0, 1, 0) }, uRef2: { value: new THREE.Vector3() } });
  const skin = k => inject(o.hi ? new THREE.MeshPhysicalMaterial({ map: T[k], normalMap: T[k + 'N'], roughness: 0.6, metalness: 0, sheen: 1 }) : new THREE.MeshStandardMaterial({ map: T[k], roughness: 0.65, metalness: 0 }), k, u(k), o);
  const M = [skin('body'), skin('head')];
  if (T.hair) M.push(inject(new (o.hi ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)({ map: T.hair, roughness: 0.6, metalness: 0, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide }), 'hair', u('hair'), o),
    inject(new (o.hi ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)({ map: T.hair, roughness: 0.6, metalness: 0, alphaTest: 0.03, transparent: true, forceSinglePass: true, depthWrite: false, depthFunc: THREE.LessDepth, side: THREE.DoubleSide }), 'hair', u('hair'), o));
  return M;
}

export const cache = {}; // (검수 도구가 비우고 다시 받음)
// q: 'mid' | 'low', mobile: 휴대폰
export function loadPlayer(name, { quality, mobile, aniso = 4 }) {
  if (cache[name]) return cache[name];
  const low = quality === 'low', hi = !low && !mobile, s = hi ? '' : low ? '_s' : '_m', base = `avatars/${name}/`;
  const bin = fetch(asset(base + (hi ? 'hi.bin' : 'lo.bin'))).then(r => { if (!r.ok) throw new Error('avatar ' + r.status); return r.arrayBuffer(); });
  cache[name] = bin.then(async buf => {
    const { root, mesh, h } = parse(buf), hasHair = h.groups.some(g => g[2] === 2), T = {}, A = Math.min(8, aniso);
    const want = { body: [`body${s}`, 1], head: [`head${s}`, 1], bodyK: [`body_k${hi ? '' : '_m'}`, 0], headK: [`head_k${hi ? '' : '_m'}`, 0], ...(hasHair ? { hair: [`hair${s}`, 1] } : {}), ...(hi ? { bodyN: ['body_n', 0], headN: ['head_n', 0] } : {}) };
    await Promise.all(Object.entries(want).map(([k, [f, c]]) => texture(base + f + '.webp', !!c, A).then(t => { T[k] = t; })));
    const M = materials(T, h, { hi, low, strand: !!h.layout.str });
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    if (hasHair) { // 머리카락은 따로: 그림자는 머리통만으로 충분해 그림자 그리기에서 뺌. 같은 판을 가장자리만 한 번 더 옅게 그려 끝이 톱니처럼 잘려 보이지 않게
      const g = mesh.geometry, x = h.groups.find(q => q[2] === 2), hg = new THREE.BufferGeometry();
      for (const k in g.attributes) hg.setAttribute(k, g.attributes[k]); hg.setIndex(g.index); hg.addGroup(x[0], x[1], 0); if (!low) hg.addGroup(x[0], x[1], 1);
      g.clearGroups(); h.groups.filter(q => q[2] < 2).forEach(q => g.addGroup(...q)); if (g.attributes.strand) g.deleteAttribute('strand');
      const hm = new THREE.SkinnedMesh(hg, low ? [M[2]] : [M[2], M[3]]); hm.name = 'playerHair'; hm.bind(mesh.skeleton, mesh.bindMatrix); hm.receiveShadow = true; hm.frustumCulled = false; root.add(hm);
    }
    mesh.material = [M[0], M[1]];
    root.userData.ref = h.ref;
    root.userData.mood = MOOD[name];
    root.userData.faceK = { mouth: 1 - 0.8 * (h.smile || 0) }; // 쉬는 얼굴이 이미 살짝 웃고 있으므로, 웹캠 표정의 입꼬리는 그만큼 덜 움직임 (활짝 웃을 때 입이 찢어지지 않게)
    return root;
  });
  cache[name].catch(() => { delete cache[name]; });
  return cache[name];
}

// 캐릭터 만들기: { s 피부, h 머리, t 옷 (#rrggbb, 모르면 '') } → 재질의 색 값만 바꿈 (그림을 새로 그리지 않아 빠르고, 자리 구분은 구울 때 만든 지도(_k)를 씀)
const rgbOf = h => (/^#[0-9a-f]{6}$/i.test(h || '') ? [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) : null);
export function tintPlayer(model, made) {
  const s = rgbOf(made?.s), hr = rgbOf(made?.h), t = rgbOf(made?.t); if (!s && !hr && !t) return;
  let ref = null; model.traverse(o => { ref ||= o.userData.ref; }); if (!ref) return;
  const u = {}, V4 = new THREE.Vector4(1, 0, 1, 0);
  if (s) { const a = lin(ref.skin), b = lin(s); u.uSkinG = { value: new THREE.Vector3(b.x / a.x, b.y / a.y, b.z / a.z) }; }
  const det = L => Math.min(1, Math.max(0.4, 0.4 + L * 5)); // 아주 어두운 천·머리는 무늬를 덜 키움 (검은 후드를 흰색으로 바꿀 때 때 묻은 것처럼 얼룩지지 않게)
  if (hr) { const L = lum(lin(ref.hair)); u.uHairT = { value: lin(hr) }; V4.x = L; V4.y = det(L); }
  if (t) { const L = lum(lin(ref.top)); u.uTopT = { value: lin(t) }; V4.z = L; V4.w = det(L); }
  u.uRef = { value: V4 };
  const done = new Map(), sw = m => { if (!LOOK.has(m)) return m; if (!done.has(m)) done.set(m, cloneLook(m, u)); return done.get(m); };
  model.traverse(o => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(sw) : sw(o.material); });
}
