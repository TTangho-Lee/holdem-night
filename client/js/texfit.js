// 그림을 화면에 실제로 읽히는 크기까지만 그래픽 메모리에 둠. 화면은 그대로
//   그래픽카드는 큰 그림 한 장마다 절반씩 줄인 단계(밉)를 갖고 있다가, 멀리 있는 것은 작은 단계에서만 읽음. 그런데 한 번도 안 읽는 큰 단계가 메모리의 3/4 을 차지함
//   → 그림이 입혀진 곳마다 1m 에 몇 칸인지와 카메라까지 가장 가까운 거리로 "읽힐 수 있는 가장 큰 단계"를 구하고, 그보다 큰 단계만 버림(남은 단계는 한 칸도 안 바꾸고 그대로 복사)
//   가까워져서 큰 단계가 필요해지면(자리 이동, 연출 카메라) 그리기 전에 원래 그림을 다시 올림
import * as THREE from 'three';

const MIN = 256 * 512, TRIS = 3000, KEEP = 0.15, PX = 24, SOFT = 0.2; // 이보다 작은 그림은 그대로 / 넓이를 재는 삼각형 수 / 뼈에서 살갗까지(m) / lod() 설명
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _p = new THREE.Vector3(), _m = new THREE.Matrix4(), _s = new THREE.Vector2();
const LEG = /Thigh|Calf|Foot|Toe/;
const WRAP = { 1000: 10497, 1001: 33071, 1002: 33648 }, FILT = { 1003: 9728, 1004: 9984, 1005: 9986, 1006: 9729, 1007: 9985, 1008: 9987 };

// 모양의 묶음 하나에서: 뼈마다(뼈가 없으면 삼각형마다) "그림이 1m 에 몇 칸인지"(가장 늘어난 방향, log2 를 1/8 칸으로)와 그 넓이. W,H = 그림 칸 수 × 반복
function density(o, gr, W, H, An) {
  const g = o.geometry, P = g.attributes.position, U = g.attributes.uv, ix = g.index?.array, si = o.isSkinnedMesh ? g.attributes.skinIndex : null, sw = g.attributes.skinWeight;
  const n = Math.floor(gr.count / 3), step = Math.max(1, Math.ceil(n / TRIS)), B = new Map(), M = si ? o.bindMatrix : _m.identity();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), x = new THREE.Vector3(), y = new THREE.Vector3(), N = new THREE.Vector3();
  for (let t = 0; t < n; t += step) {
    const i = gr.start + t * 3, A = ix ? ix[i] : i, Bi = ix ? ix[i + 1] : i + 1, C = ix ? ix[i + 2] : i + 2;
    a.fromBufferAttribute(P, A).applyMatrix4(M); b.fromBufferAttribute(P, Bi).applyMatrix4(M).sub(a); c.fromBufferAttribute(P, C).applyMatrix4(M).sub(a);
    const ar = N.crossVectors(b, c).length(); if (ar < 1e-12) continue;
    // 삼각형 평면 좌표(x,y)로 본 그림 좌표의 기울기 → 가장 작은 늘어남(특잇값). 비스듬 거르기(An 배)가 메워 주는 만큼까지만
    const lb = b.length(); x.copy(b).divideScalar(lb); y.crossVectors(N.divideScalar(ar), x); const cx = c.dot(x), cy = c.dot(y);
    const u1 = (U.getX(Bi) - U.getX(A)) * W, v1 = (U.getY(Bi) - U.getY(A)) * H, u2 = (U.getX(C) - U.getX(A)) * W, v2 = (U.getY(C) - U.getY(A)) * H;
    const ux = u1 / lb, vx = v1 / lb, uy = (u2 - ux * cx) / cy, vy = (v2 - vx * cx) / cy, E = ux * ux + vx * vx + uy * uy + vy * vy, D = Math.abs(ux * vy - uy * vx), R = Math.sqrt(Math.max(0, E * E - 4 * D * D)), s = Math.max(Math.sqrt(Math.max(0, (E - R) / 2)), Math.sqrt((E + R) / 2) / An);
    let k = t; if (si) { let w = -1; for (let q = 0; q < 4; q++) { const z = sw.getComponent(A, q); if (z > w) { w = z; k = si.getComponent(A, q); } } }
    let e = B.get(k); if (!e) B.set(k, e = { k, l: new Map() }); const h = Math.floor(Math.log2(Math.max(s, 1e-6)) * 8); e.l.set(h, (e.l.get(h) || 0) + ar * step / (si && LEG.test(o.skeleton.bones[k]?.name) ? 10 : 2)); // 다리·발은 테이블 밑이라 거의 안 보임 → 넓이를 1/5 로
    if (!si) { e.c = a.clone().addScaledVector(b, 1 / 3).addScaledVector(c, 1 / 3); e.r = Math.max(e.c.distanceTo(a), e.c.distanceTo(b.add(a)), e.c.distanceTo(c.add(a))); }
  }
  return [...B.values()].map(e => ({ ...e, l: [...e.l] }));
}

export class TexFit {
  constructor(renderer, scene, camera) {
    const gl = renderer.getContext(); this.ok = !!renderer.properties && typeof gl.texStorage2D === 'function' && !/[?&]fit=0/.test(location.search);
    Object.assign(this, { R: renderer, gl, scene, cam: camera, got: new Map(), seen: new WeakMap(), n: 0, at: new THREE.Vector3(1e9, 0, 0), tan: 0, jobs: [] });
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic'); this.maxA = renderer.capabilities.getMaxAnisotropy();
  }
  // 그리기 바로 전에 부름. 장면을 마흔 장에 나눠 조금씩 훑고(한 장에 몰리면 멈칫함), 카메라가 훌쩍 옮겨졌을 때만 한꺼번에
  before() {
    if (!this.ok) return;
    for (const [t, r] of this.got) if (t.version !== r.v) this.back(t); // 그림 내용이 바뀜 → 통째로 다시 올리게
    this.cam.getWorldPosition(_p); this.R.getDrawingBufferSize(_s);
    const tan = Math.tan(this.cam.fov * Math.PI / 360), px = _s.y / tan, jump = _p.distanceToSquared(this.at) > 0.16 || Math.abs(px / this.px - 1) > 0.15 || this.n < 0; // px: 1m 앞의 1m 가 몇 화소인지의 2배
    if (jump) { this.list = null; this.n = 0; }
    if (!this.list) {
      this.list = []; this.scene.traverse(o => { if ((o.isMesh || o.isSprite || o.isPoints || o.isLine) && o.material) this.list.push(o); });
      this.need = new Map(); this.i = 0; this.id = (this.id || 0) + (_p.distanceToSquared(this.at) > 1e-4 || px !== this.px); this.at.copy(_p); this.px = px;
      this.cos = Math.cos(Math.atan(tan * Math.hypot(1, this.cam.aspect)) / 2); // 화면 가장자리의 물체는 거리보다 앞뒤 깊이가 얕아 더 크게 보임 → 가운데와 구석의 중간에 있는 것으로 침
    }
    const L = this.list, end = jump ? L.length : Math.min(L.length, this.i + Math.ceil(L.length / 40)); for (; this.i < end; this.i++) this.look(L[this.i], this.need);
    if (this.i < L.length) return;
    this.list = null; this.decide(jump);
  }
  decide(jump) {
    let job = 0;
    for (const [t, k] of this.need) {
      if (k >= 99) continue; // 입혀진 삼각형이 없음 (안 그리니 올라가지도 않음)
      const r = this.got.get(t), e = t.image.getContext ? -0.25 : SOFT; // 글씨·숫자가 있는 그림(카드·테이블)은 넉넉하게
      if (r && r.k > Math.floor(k + e + 0.2)) { this.back(t, jump || r.k - (k + e) > 1.5); continue; } // 큰 단계가 필요해짐
      const q = Math.min(Math.floor(k + e), 6); if (q <= (r ? r.k : 0)) continue; // (경계에서 왔다 갔다 하지 않게 여유를 둠)
      const P = this.R.properties.get(t), up = P.__webglTexture && P.__version === t.version; if (up && job >= 4) continue;
      if (!up) this.R.initTexture(t); // 이번 장에 어차피 올라갈 그림: 올리자마자 줄여서 큰 그림 여러 장이 한꺼번에 쌓이지 않게
      if (this.trim(t, q) && up) job++;
    }
  }
  // 이 물체가 쓰는 그림마다 읽힐 수 있는 가장 큰 단계(소수)
  look(o, need) {
    const mats = Array.isArray(o.material) ? o.material : [o.material], g = o.geometry, plain = o.isMesh && !o.isInstancedMesh && !o.isBatchedMesh && g?.attributes.uv;
    mats.forEach((m, mi) => {
      if (!m || m.visible === false) return; const U = this.R.properties.get(m).uniforms, T = new Set();
      for (const k in m) if (m[k]?.isTexture) T.add(m[k]);
      for (const k in U) if (U[k]?.value?.isTexture) T.add(U[k].value);
      for (const t of T) {
        if (!this.can(t)) continue;
        let k = 0;
        if (plain && !t.channel && need.get(t) !== 0) {
          const W = t.image.width * t.repeat.x, H = t.image.height * t.repeat.y, key = mi + '|' + W + '|' + H; let S = this.seen.get(g); if (!S) this.seen.set(g, S = {});
          if (!S[key]) { S[key] = []; for (const gr of mats.length > 1 ? g.groups.filter(x => x.materialIndex === mi) : [{ start: g.drawRange.start, count: Math.min(g.index ? g.index.count : g.attributes.position.count, g.drawRange.count) }]) S[key].push(...density(o, gr, W, H, Math.max(1, Math.min(t.anisotropy, this.maxA)))); }
          k = this.lod(o, S[key]);
        }
        need.set(t, Math.min(need.get(t) ?? 99, Math.max(0, k)));
      }
    });
  }
  // 넓이의 10%(또는 PX 화소)가 안 되는 만큼(입안·솔기처럼 그림이 찌그러진 조각)은 한 단계 작게 읽혀도 되는 것으로 침
  lod(o, S) {
    const sk = o.isSkinnedMesh ? o.skeleton : null, hid = !(o.layers.mask & this.cam.layers.mask), H = this.hist ||= new Float64Array(200); // hid: 1인칭 내 몸(그림자만) → 연출 카메라가 볼 때쯤의 거리로
    if (!sk) { const E = o.matrixWorld.elements, c = S.memo; if (c && c.id === this.id && c.x === E[12] && c.y === E[13] && c.z === E[14] && c.a === E[0]) return c.v; }
    H.fill(0);
    for (const e of S) {
      let d, sc;
      if (sk) { const b = sk.bones[e.k]; if (!b) return 0; const M = b.matrixWorld.elements; e.f ??= sk.boneInverses[e.k].getMaxScaleOnAxis(); sc = Math.hypot(M[0], M[1], M[2]) * e.f; d = _w.setFromMatrixPosition(b.matrixWorld).distanceTo(_p) - KEEP; }
      else { const M = o.matrixWorld; sc = M.getMaxScaleOnAxis(); d = _w.copy(e.c).applyMatrix4(M).distanceTo(_p) - e.r * sc; }
      if (hid) d = Math.max(d, 1.2);
      const z = Math.max(d, 0.1) * this.cos, add = Math.log2(2 * z / this.px / sc) * 8, px = (this.px / 2 / z * sc) ** 2;
      for (const [h, a] of e.l) H[Math.max(0, Math.min(199, Math.round(h + add) + 80))] += a * px;
    }
    let n = 0, i = 0, all = 0; for (const q of H) all += q; if (!all) return 99; const cut = Math.max(PX, all * 0.1); while (i < 199 && (n += H[i]) < cut) i++;
    const v = (i - 80) / 8; if (!sk) { const E = o.matrixWorld.elements; S.memo = { id: this.id, x: E[12], y: E[13], z: E[14], a: E[0], v }; }
    return v;
  }
  can(t) {
    if (t.isRenderTargetTexture || t.isCubeTexture || t.isDataTexture || t.isDataArrayTexture || t.isVideoTexture || t.isCompressedTexture || t.format !== THREE.RGBAFormat || t.type !== THREE.UnsignedByteType || t.minFilter !== THREE.LinearMipmapLinearFilter || !t.generateMipmaps) return false;
    const im = t.image; return !!im && im.width * im.height >= MIN;
  }
  // 앞의 k 단계를 버림
  trim(t, k) {
    const { R, gl } = this, P = R.properties.get(t), src = P.__webglTexture; if (!src || P.__version !== t.version) return false; // 아직 안 올라간 그림
    const old = this.got.get(t), W0 = old ? old.w : t.image.width, H0 = old ? old.h : t.image.height, off = k - (old ? old.k : 0), full = Math.floor(Math.log2(Math.max(W0, H0))) + 1;
    if (off < 1 || off >= full - 3) return false;
    const w = Math.max(1, W0 >> off), h = Math.max(1, H0 >> off), dst = gl.createTexture(), S = R.state;
    S.activeTexture(gl.TEXTURE0); S.bindTexture(gl.TEXTURE_2D, dst);
    gl.texStorage2D(gl.TEXTURE_2D, full - off, t.colorSpace === THREE.SRGBColorSpace ? gl.SRGB8_ALPHA8 : gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, WRAP[t.wrapS]); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, WRAP[t.wrapT]); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, FILT[t.magFilter]); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, FILT[t.minFilter]);
    if (this.aniso && t.anisotropy > 1) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(t.anisotropy, this.maxA));
    const back = R.getRenderTarget(); this.fb ||= gl.createFramebuffer(); S.bindFramebuffer(gl.FRAMEBUFFER, this.fb); let good = true;
    for (let i = 0; i < full - off; i++) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, src, off + i);
      if (!i && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { good = false; break; }
      gl.copyTexSubImage2D(gl.TEXTURE_2D, i, 0, 0, 0, 0, Math.max(1, w >> i), Math.max(1, h >> i));
    }
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0); S.bindFramebuffer(gl.FRAMEBUFFER, null); S.unbindTexture(); R.setRenderTarget(back);
    if (!good) { gl.deleteTexture(dst); this.ok = false; return false; }
    if (!old) { t.source = new THREE.TextureSource(t.source.data); } // three.js 의 "같은 그림은 한 번만 올림" 장부에서 떼어 냄: 나중에 같은 그림을 복제해 써도 원래 크기로 새로 올라감
    P.__webglTexture = dst; gl.deleteTexture(src);
    const r = { k, w, h, v: t.version, gl: dst, off: old?.off };
    if (!old) { r.off = () => { t.removeEventListener('dispose', r.off); const q = this.got.get(t); if (q) { gl.deleteTexture(q.gl); this.got.delete(t); } }; t.addEventListener('dispose', r.off); }
    this.got.set(t, r); return true;
  }
  // 원래 그림을 다시 올림 (비우면 다음에 그릴 때 three.js 가 올림). 급하지 않으면 그림을 먼저 풀어 두고 올려서 화면이 멈칫하지 않게
  back(t, now = true) {
    const r = this.got.get(t), im = t.image; this.backs = (this.backs || 0) + 1;
    if (now || !im.decode) return t.dispose();
    if (r.wait) return; r.wait = true; im.decode().catch(() => {}).then(() => { if (this.got.get(t) === r) t.dispose(); });
  }
}

// 그림자 지도: three.js 는 깊이(그림자에 쓰는 값) 말고도 아무도 안 읽는 색 칸(RGBA)을 똑같은 크기로 하나 더 만듦 → 한 칸짜리(R8)로. 그림자는 그대로, 메모리와 매 장 써 넣는 양이 줄어듦
export function leanShadow(light) {
  const S = light.shadow, w = S.mapSize.x, h = S.mapSize.y, map = S.map = new THREE.WebGLRenderTarget(w, h, { format: THREE.RedFormat });
  const d = map.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedShortType); d.name = light.name + '.shadowMap'; d.format = THREE.DepthFormat; d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter;
  S.camera.updateProjectionMatrix();
}
