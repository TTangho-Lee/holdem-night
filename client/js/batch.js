// 묶어 그리기: 물건 하나하나를 따로 그리라고 시키는 대신, 같은 재질끼리 한 번에 그림 (화면은 그대로, 그리기 횟수만 줄임)
import * as THREE from 'three';

// 그림자만 만들고 화면에는 안 그리는 물건의 층 (1인칭에서 숨긴 내 머리·몸통, 묶어 그리는 카드). 예전엔 투명하게 한 번 더 그렸음
export const SHADOW_ONLY = 3;
export function shadowOnlyLayer(renderer) {
  const sm = renderer.shadowMap, draw = sm.render;
  sm.render = (lights, scene, cam) => { const k = cam.layers.mask; cam.layers.enable(SHADOW_ONLY); draw.call(sm, lights, scene, cam); cam.layers.mask = k; };
}

// 두 재질이 똑같이 보이는지 (만든 순서·이름만 다름)
const SKIP = new Set(['uuid', 'id', 'name', 'version', '_listeners', 'userData']);
export function sameLook(a, b) {
  if (a === b) return true;
  if (a.type !== b.type || a.onBeforeCompile !== b.onBeforeCompile) return false;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (SKIP.has(k)) continue;
    const x = a[k], y = b[k];
    if (x === y) continue;
    if (x?.isTexture || y?.isTexture) return false; // 그림이 다르면 다른 재질 (그림을 글자로 바꿔 비교하면 몇 초씩 걸림)
    if (x && y && typeof x === 'object' && x.equals ? x.equals(y) : JSON.stringify(x) === JSON.stringify(y)) continue;
    return false;
  }
  return true;
}

const _v = new THREE.Vector3(), _n = new THREE.Matrix3(), _m = new THREE.Matrix4();
// 한 재질 몫의 삼각형들을 한 모양으로 합침. parts: [{ g, start, count, m(행렬), x(점마다 넣을 값) }], extra: x 의 이름
export function mergeParts(parts, attrs = ['position', 'normal', 'uv'], extra = null) {
  const range = ({ g, start = 0, count = Infinity }) => { const N = g.index ? g.index.count : g.attributes.position.count; return [start, Math.min(N, start + count)]; };
  let nI = 0; for (const p of parts) { const [s, e] = range(p); nI += e - s; }
  const SZ = { position: 3, normal: 3, uv: 2 }, P = {}, xs = extra ? parts[0].x.length : 0, idx = new Uint32Array(nI); let base = 0, o = 0;
  for (const a of attrs) P[a] = new Float32Array(nI * SZ[a]); // 넉넉히 잡고 끝에서 자름
  const X = extra ? new Float32Array(nI * xs) : null;
  for (const p of parts) {
    const { g, m, x } = p, [s, e] = range(p), ix = g.index?.array, flip = m && m.determinant() < 0, map = new Int32Array(g.attributes.position.count).fill(-1), from = [], first = base;
    for (let i = s; i < e; i++) {
      const j = flip ? i - (i - s) % 3 + 2 - (i - s) % 3 : i, v = ix ? ix[j] : j; let k = map[v];
      if (k < 0) { k = map[v] = base++; from.push(v); }
      idx[o++] = k;
    }
    const n = from.length, M = m?.elements, N = m ? _n.getNormalMatrix(m).elements : null;
    for (const a of attrs) { // 값마다 한꺼번에 (점마다 값을 오가면 켜질 때 느림)
      const at = g.attributes[a]; if (!at) continue; const S = SZ[a], out = P[a], raw = at.isInterleavedBufferAttribute || at.normalized || at.itemSize !== S ? null : at.array; let q = first * S;
      for (let i = 0; i < n; i++, q += S) {
        const v = from[i]; let x0 = raw ? raw[v * S] : at.getX(v), y0 = raw ? raw[v * S + 1] : at.getY(v);
        if (S === 2) { out[q] = x0; out[q + 1] = y0; continue; }
        let z0 = raw ? raw[v * 3 + 2] : at.getZ(v);
        if (M && a === 'position') { const u = x0, r = y0, t = z0; x0 = M[0] * u + M[4] * r + M[8] * t + M[12]; y0 = M[1] * u + M[5] * r + M[9] * t + M[13]; z0 = M[2] * u + M[6] * r + M[10] * t + M[14]; }
        else if (N && a === 'normal') { const u = x0, r = y0, t = z0; x0 = N[0] * u + N[3] * r + N[6] * t; y0 = N[1] * u + N[4] * r + N[7] * t; z0 = N[2] * u + N[5] * r + N[8] * t; const l = Math.sqrt(x0 * x0 + y0 * y0 + z0 * z0) || 1; x0 /= l; y0 /= l; z0 /= l; }
        out[q] = x0; out[q + 1] = y0; out[q + 2] = z0;
      }
    }
    if (X) for (let k = first; k < base; k++) for (let q = 0; q < xs; q++) X[k * xs + q] = x[q];
  }
  const out = new THREE.BufferGeometry();
  for (const a of attrs) out.setAttribute(a, new THREE.BufferAttribute(P[a].slice(0, base * SZ[a]), SZ[a]));
  if (X) out.setAttribute(extra, new THREE.BufferAttribute(X.slice(0, base * xs), xs));
  out.setIndex(new THREE.BufferAttribute(base < 65536 ? Uint16Array.from(idx) : idx, 1));
  return out;
}

// 움직이지 않는 물건들을 재질마다 하나로 합쳐 to(장면·묶음)에 넣고 원래 것은 뺌. 돌려주는 것: 합친 메시들
export function bakeStatic(to, meshes) {
  const sets = [];
  to.updateWorldMatrix(true, true); _m.copy(to.matrixWorld).invert();
  for (const o of meshes) {
    o.updateWorldMatrix(true, false);
    const m = _m.clone().multiply(o.matrixWorld), mats = [o.material].flat(), g = o.geometry;
    const gr = Array.isArray(o.material) && g.groups.length ? g.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
    for (const { start, count, materialIndex } of gr) {
      const x = mats[materialIndex];
      let s = sets.find(q => q.cast === o.castShadow && q.recv === o.receiveShadow && q.order === o.renderOrder && sameLook(q.mat, x));
      if (!s) sets.push(s = { mat: x, cast: o.castShadow, recv: o.receiveShadow, order: o.renderOrder, parts: [] });
      s.parts.push({ g, start, count, m });
    }
  }
  const old = new Set(meshes.map(o => o.geometry));
  const out = sets.map(s => {
    const me = new THREE.Mesh(mergeParts(s.parts), s.mat); me.castShadow = s.cast; me.receiveShadow = s.recv; me.renderOrder = s.order; me.matrixAutoUpdate = false; me.name = '합침';
    to.add(me); return me;
  });
  for (const o of meshes) o.removeFromParent();
  old.forEach(g => g.dispose());
  return out;
}

// ---------- 칩 ----------
// 테이블 위의 모든 칩을 두 번(옆면, 윗·아랫면)에 그림. 예전엔 색마다 더미마다 옆·위·아래 세 번씩이라 9명이면 200번이 넘음
// 색(금액)마다 다른 그림은 층이 있는 그림(texture array) 한 장에 넣고 칩마다 몇 번째 층인지만 다르게 함. 크기·밉맵·필터는 원래와 같아 화면이 같음
const isPile = Symbol('pile');
export class ChipPile extends THREE.Group { // 칩 더미 하나: 자리만 기억하고 직접 그리지 않음
  constructor() { super(); this[isPile] = true; this.local = []; this.layer = []; this.world = null; this.last = null; }
  addChip(layer, m) { this.local.push(...m.elements); this.layer.push(layer); }
}
function arrayTexture(texs) { // 같은 크기 그림 여러 장 → 층 그림
  const { width: w, height: h } = texs[0].image, d = new Uint8Array(w * h * 4 * texs.length), c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  texs.forEach((t, k) => {
    g.clearRect(0, 0, w, h); g.drawImage(t.image, 0, 0); const s = g.getImageData(0, 0, w, h).data;
    for (let y = 0; y < h; y++) d.set(s.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), (k * h + y) * w * 4); // 위아래 뒤집기 (낱장 그림은 올릴 때 뒤집힘)
  });
  const a = new THREE.DataArrayTexture(d, w, h, texs.length), s = texs[0];
  a.format = THREE.RGBAFormat; a.type = THREE.UnsignedByteType; a.colorSpace = s.colorSpace; a.magFilter = s.magFilter; a.minFilter = s.minFilter; a.wrapS = s.wrapS; a.wrapT = s.wrapT; a.generateMipmaps = s.generateMipmaps; a.anisotropy = s.anisotropy;
  a.needsUpdate = true; return a;
}
// 층 그림을 읽도록 재질을 바꿈. base: 낱장 재질(첫 색), maps/normals: 색마다의 그림
function layered(base, maps, normals) {
  const m = base.clone(), arr = arrayTexture(maps), nor = normals[0] ? arrayTexture(normals) : null;
  m.onBeforeCompile = sh => {
    sh.uniforms.uMapA = { value: arr }; if (nor) sh.uniforms.uNorA = { value: nor };
    sh.vertexShader = 'attribute float layer;\nvarying float vLayer;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vLayer = layer;');
    sh.fragmentShader = 'uniform mediump sampler2DArray uMapA;\n' + (nor ? 'uniform mediump sampler2DArray uNorA;\n' : '') + 'varying float vLayer;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', 'diffuseColor *= texture(uMapA, vec3(vMapUv, floor(vLayer + 0.5)));')
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('texture2D( normalMap, vNormalMapUv )', 'texture(uNorA, vec3(vNormalMapUv, floor(vLayer + 0.5)))'));
  };
  m.customProgramCacheKey = () => 'chipLayer' + (nor ? 'N' : '');
  return m;
}
export class ChipBatch {
  // geo: 칩 원통(묶음 0 옆, 1 위, 2 아래), mats: 색마다 [옆 재질, 윗면 재질]
  constructor(scene, geo, mats) {
    this.scene = scene; this.piles = new Set(); this.loose = []; this.list = []; this.cap = 0;
    this.mats = [0, 1].map(k => layered(mats[0][k], mats.map(q => q[k].map), mats.map(q => q[k].normalMap)));
    this.geos = [mergeParts([{ g: geo, ...geo.groups[0] }]), mergeParts([{ g: geo, ...geo.groups[1] }, { g: geo, ...geo.groups[2] }])];
    this.meshes = []; this.grow(512);
  }
  grow(n) {
    for (const m of this.meshes) { m.removeFromParent(); m.dispose(); }
    this.cap = n; this.mat = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16); this.lay = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    this.mat.setUsage(THREE.DynamicDrawUsage); this.lay.setUsage(THREE.DynamicDrawUsage);
    this.meshes = this.geos.map((g, k) => { g.setAttribute('layer', this.lay); const m = new THREE.InstancedMesh(g, this.mats[k], 0); m.instanceMatrix = this.mat; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; m.name = '칩'; this.scene.add(m); return m; });
    this.sig = '';
  }
  // 트레이처럼 움직이지 않는 칩 기둥: 같은 재질로 합친 모양. list: [{ g(원통), layer, m }]
  fixed(list) {
    [[0], [1, 2]].forEach((gr, k) => {
      const g = mergeParts(list.flatMap(q => gr.map(i => ({ g: q.g, ...q.g.groups[i], m: q.m, x: [q.layer] }))), undefined, 'layer');
      const x = this.mats[k].clone(); x.onBeforeCompile = this.mats[k].onBeforeCompile; x.customProgramCacheKey = this.mats[k].customProgramCacheKey; // 재질을 같이 쓰면 묶음과 낱개를 오갈 때마다 three.js 가 셰이더를 다시 고름
      const m = new THREE.Mesh(g, x); m.matrixAutoUpdate = false; m.castShadow = list[0].cast; m.receiveShadow = list[0].recv; m.name = '칩 트레이'; this.scene.add(m);
    });
  }
  // 장면을 그리기 바로 전(위치가 다 정해진 뒤)에 부름
  fill() {
    let n = 0, dirty = false; const L = [];
    for (const p of this.piles) {
      let v = true, top = p; for (let a = p; a; a = a.parent) { if (!a.visible) { v = false; break; } top = a; }
      if (!v || top !== this.scene || !p.layer.length) continue;
      const e = p.matrixWorld.elements, q = p.last;
      let mv = !q; if (q) for (let i = 0; i < 16; i++) if (q[i] !== e[i]) { mv = true; break; }
      if (mv) {
        if (!p.last) { p.last = new Float64Array(16); p.world = new Float32Array(p.local.length); }
        p.last.set(e); dirty = true;
        for (let i = 0; i < p.local.length; i += 16) { _m.fromArray(p.local, i).premultiply(p.matrixWorld); _m.toArray(p.world, i); }
      }
      L.push(p); n += p.layer.length;
    }
    const loose = this.loose.filter(o => { for (let a = o; a; a = a.parent) if (!a.visible) return false; return true; }); // 셔플하는 칩처럼 하나씩 움직이는 것
    n += loose.length;
    if (loose.length || L.length !== this.list.length || L.some((p, i) => p !== this.list[i])) dirty = true;
    if (!dirty && !this.hadLoose) return;
    this.list = L; this.hadLoose = loose.length > 0;
    if (n > this.cap) this.grow(Math.ceil(n * 1.5));
    let o = 0; for (const p of L) { this.mat.array.set(p.world, o * 16); this.lay.array.set(p.layer, o); o += p.layer.length; }
    for (const q of loose) { q.matrixWorld.toArray(this.mat.array, o * 16); this.lay.array[o++] = q.userData.layer; }
    for (const a of [this.mat, this.lay]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
    for (const m of this.meshes) { m.count = n; m.visible = n > 0; }
  }
}

const shownIn = (o, scene) => { let top = o; for (let a = o; a; a = a.parent) { if (!a.visible) return false; top = a; } return top === scene; };
const off = o => { o.layers.mask = 0; }; // 원래 물건은 위치 계산용으로만 남기고 그리지 않음

// ---------- 도형 사람 (화질 낮음) ----------
// 도형 40여 개로 된 몸 하나를 한 번에 그림. 부품마다 색·거칠기를 점에 적어 재질 하나로 합치고, 부품 위치는 뼈처럼 다룸
// 등장·퇴장으로 반투명한 동안에는 원래대로 하나씩 그림(겹친 부품이 비치는 순서까지 같게)
class PartSkeleton extends THREE.Skeleton {
  constructor(parts, scene) { super(parts, parts.map(() => new THREE.Matrix4())); this.scene = scene; }
  update() {
    const B = this.boneMatrices;
    this.bones.forEach((o, i) => { if (shownIn(o, this.scene) && o.material.visible && o.material.colorWrite) o.matrixWorld.toArray(B, i * 16); else B.fill(0, i * 16, i * 16 + 16); });
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}
let partMat = null;
function partMaterial() {
  if (partMat) return partMat;
  partMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  partMat.onBeforeCompile = sh => {
    sh.vertexShader = 'attribute float rough;\nvarying float vRough;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRough = rough;')
      .replace('#include <skinnormal_vertex>', '{ mat3 b = mat3(boneMatX); objectNormal = mat3(cross(b[1], b[2]), cross(b[2], b[0]), cross(b[0], b[1])) * objectNormal; }'); // 부품마다 눌린 비율이 달라도 법선이 원래와 같게
    sh.fragmentShader = 'varying float vRough;\n' + sh.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRough;');
  };
  partMat.customProgramCacheKey = () => 'parts';
  return partMat;
}
export class RigidBody {
  // 재질이 단순한(그림 없는 표준 재질) 메시만 묶음. 다른 모양의 몸으로 바뀌어 묶을 것이 적으면 아무것도 안 함
  static of(char, scene) {
    const parts = []; char.root.traverse(o => { if (o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && o.material?.type === 'MeshStandardMaterial' && !o.material.map && !o.material.normalMap && !o.material.transparent && o.material.metalness === 0 && !o.customDepthMaterial) parts.push(o); });
    return parts.length > 5 ? new RigidBody(char, scene, parts) : null;
  }
  constructor(char, scene, parts) {
    this.char = char; this.parts = parts; this.scene = scene;
    const orig = parts.map(o => char.fpHidden?.find(h => h.m === o)?.orig || o.material);
    const g = mergeParts(parts.map((o, i) => ({ g: o.geometry, x: [orig[i].color.r, orig[i].color.g, orig[i].color.b, orig[i].roughness, i] })), ['position', 'normal'], 'x');
    const x = g.attributes.x, n = x.count, col = new Float32Array(n * 3), ro = new Float32Array(n), si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) { col[i * 3] = x.getComponent(i, 0); col[i * 3 + 1] = x.getComponent(i, 1); col[i * 3 + 2] = x.getComponent(i, 2); ro[i] = x.getComponent(i, 3); si[i * 4] = x.getComponent(i, 4); sw[i * 4] = 255; }
    g.deleteAttribute('x'); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('rough', new THREE.BufferAttribute(ro, 1)); g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true));
    const m = this.mesh = new THREE.SkinnedMesh(g, partMaterial()); m.name = '묶은 몸'; m.matrixAutoUpdate = false;
    m.bind(new PartSkeleton(parts, scene), new THREE.Matrix4()); m.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.7);
    m.castShadow = m.receiveShadow = true; scene.add(m); this.on = false; this.sync();
  }
  retire() { this.gone = true; this.mesh.visible = false; } // 실사 몸으로 바뀜: 도형 몸은 다시 안 그림
  sync() { // 프레임마다: 반투명한 동안에는 원래대로
    if (this.gone) return;
    const a = this.char.fadeA, on = a == null || a >= 0.999;
    if (on !== this.on) { this.on = on; for (const o of this.parts) o.layers.mask = on ? 0 : 1; }
    this.mesh.visible = on && this.char.root.visible;
    if (this.mesh.visible) this.mesh.boundingSphere.center.setFromMatrixPosition(this.char.root.matrixWorld).y = 0.9;
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.skeleton.dispose(); for (const o of this.parts) o.geometry.dispose(); }
}

// ---------- 실사 몸을 입은 사람 ----------
// 화면은 그대로 두고 자리 계산만 덜 함: 안 보이는 도형 몸(40여 조각)의 자리는 계산하지 않고, 뼈 방향을 물을 때마다 방·자리까지 거슬러 올라가 다시 곱하던 것은 한 장에 한 번만
export function quickBody(char) {
  const up = THREE.Object3D.prototype, root = char.root, body = char.body; let busy = false, fresh = false;
  root.traverse(m => { if (m.isMesh && !m.isSkinnedMesh && !m.visible && !m.children.length) m.updateMatrixWorld = function (f) { if (this.visible) up.updateMatrixWorld.call(this, f); }; });
  root.updateWorldMatrix = function (a, b, f) { if (busy && fresh && a === true && b !== true) return; up.updateWorldMatrix.call(this, a, b, f); if (a === true) fresh = true; }; // 자세를 잡는 동안 사람의 자리는 안 바뀜
  const drive = body.drive; body.drive = function (...a) { busy = true; fresh = false; try { return drive.apply(this, a); } finally { busy = false; } };
  char.batch?.retire();
}

// ---------- 같은 물건 여러 개 (잔 9개, 엎어 놓은 카드들) ----------
export class Copies {
  // items: 그리지 않고 자리만 쓰는 물건들. values: 물건마다 더 넘길 값 이름과 읽는 함수 { 이름: [개수, (o, 배열, 자리) => {}] }
  constructor(scene, geo, mat, items, { cast = false, recv = false, order = 0, values = {}, near = false, show = null } = {}) {
    Object.assign(this, { scene, items, near, show, values }); const n = items.length;
    const m = this.mesh = new THREE.InstancedMesh(geo, mat, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (const k in values) geo.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(n * values[k][0]), values[k][0]));
    m.castShadow = cast; m.receiveShadow = recv; m.renderOrder = order; m.frustumCulled = false; m.matrixAutoUpdate = false; m.name = '묶음'; scene.add(m);
  }
  fill(cam) {
    let L = this.items.filter(o => shownIn(o, this.scene) && (!this.show || this.show(o)));
    if (this.near && L.length > 1) { const p = _v.setFromMatrixPosition(cam.matrixWorld).clone(), q = new THREE.Vector3(), d = new Map(L.map(o => [o, q.setFromMatrixPosition(o.matrixWorld).distanceToSquared(p)])); L = L.sort((a, b) => d.get(b) - d.get(a)); } // 반투명: 먼 것부터
    const m = this.mesh, A = m.instanceMatrix.array, g = m.geometry; let same = L.length === m.count;
    L.forEach((o, i) => { const e = o.matrixWorld.elements; if (same) for (let k = 0; k < 16; k++) if (A[i * 16 + k] !== Math.fround(e[k])) { same = false; break; } if (!same) o.matrixWorld.toArray(A, i * 16); });
    if (!same) { L.forEach((o, i) => o.matrixWorld.toArray(A, i * 16)); m.instanceMatrix.needsUpdate = true; }
    for (const k in this.values) { const a = g.attributes[k], [n, f] = this.values[k]; let ch = false; L.forEach((o, i) => { for (let j = 0; j < n; j++) { const v = Math.fround(f(o, j)); if (a.array[i * n + j] !== v) { a.array[i * n + j] = v; ch = true; } } }); if (ch) a.needsUpdate = true; }
    m.count = L.length; m.visible = L.length > 0;
  }
}
export { off as hideOriginal };
