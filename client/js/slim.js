// 줄인 모양 파일(.slim) 읽기. 만드는 쪽은 tools/slim/slim.mjs
// 파일 = 'HNS1' + 머리말 길이 + 머리말(JSON) + 압축한 값들(meshoptimizer, MIT). 점 값은 16비트로 줄여 그대로 그래픽카드에 올림(메모리·점 읽기 절반)
// 위치는 0~1 로 적혀 있어 원래 크기로 되돌리는 행렬(dq)을 뼈 붙임 행렬에 곱해 씀 → 화면 위치 오차 0.03mm 아래
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { asset, hasFile } from './assets.js';

const KIND = { f32: Float32Array, u16: Uint16Array, i16: Int16Array, u8: Uint8Array, u32: Uint32Array };
export async function parseSlim(buf) {
  const dv = new DataView(buf); if (dv.getUint32(0) !== 0x484e5331) throw new Error('slim 파일이 아님');
  const n = dv.getUint32(4, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))), base = 8 + n + (-n & 3);
  await MeshoptDecoder.ready;
  const src = s => new Uint8Array(buf, base + s.o, s.n);
  const geos = H.meshes.map(M => {
    const g = new THREE.BufferGeometry();
    for (const k in M.attrs) {
      const a = M.attrs[k], out = new Uint8Array(M.count * a.stride);
      MeshoptDecoder.decodeGltfBuffer(out, M.count, a.stride, src(a), 'ATTRIBUTES', a.filter || 'NONE');
      const d = new KIND[a.t](out.buffer), S = a.stride / d.BYTES_PER_ELEMENT;
      g.setAttribute(k, a.half ? new THREE.Float16BufferAttribute(Uint16Array.from(d, x => THREE.DataUtils.toHalfFloat(x * a.half)), S) : new THREE.BufferAttribute(d, S, !!a.norm));
    }
    const wide = M.count > 65535, ix = new Uint8Array(M.index * (wide ? 4 : 2));
    MeshoptDecoder.decodeGltfBuffer(ix, M.index, wide ? 4 : 2, src(M.ix), M.ix.mode);
    g.setIndex(new THREE.BufferAttribute(wide ? new Uint32Array(ix.buffer) : new Uint16Array(ix.buffer), 1));
    for (const [s, c, m] of M.groups || []) g.addGroup(s, c, m);
    const [s, x, y, z] = M.dq, dq = new THREE.Matrix4().makeScale(s, s, s).setPosition(x, y, z);
    g.userData = { dq, unit: s };
    return g;
  });
  return { H, geos, floats: s => new Float32Array(buf.slice(base + s.o, base + s.o + s.n)) };
}

const get = u => fetch(asset(u)).then(r => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.arrayBuffer(); });
// 줄인 파일이 있으면(서버 목록에 있고 원래 파일과 짝이 맞는 것만 올라옴) 읽고, 없거나 못 읽으면 원래 읽던 방법(orig)으로
const slimOr = (u, read, orig) => (hasFile(u) ? get(u).then(read).catch(e => { console.warn('slim', u, e); return orig(); }) : orig());
// 실사 딜러의 몸·머리카락: [적힌 정보(json), 모양]
export const slimGeo = (u, orig) => slimOr(u, b => parseSlim(b).then(({ H, geos }) => [H.info, geos[0]]), orig);
export const slimObj = (u, orig) => slimOr(u, slimModel, orig);

// 원래 모양(FBX 를 읽은 결과)으로 되돌림: 뼈 나무, 재질 이름, 묶음. expand 면 점을 풀어 예전과 똑같은 배열(삼각형마다 점 3개, 32비트)로
export async function slimModel(buf) {
  const { H, geos, floats } = await parseSlim(buf), nodes = [];
  H.nodes.forEach((q, i) => {
    let o;
    if (q.mesh != null) {
      const g = H.expand ? unpack(geos[q.mesh]) : geos[q.mesh], mats = q.mats.map(name => Object.assign(new THREE.MeshBasicMaterial(), { name }));
      o = new THREE.SkinnedMesh(g, mats.length > 1 ? mats : mats[0]);
    } else o = q.b ? new THREE.Bone() : i ? new THREE.Object3D() : new THREE.Group();
    o.name = q.n; o.position.fromArray(q.t, 0); o.quaternion.fromArray(q.t, 3); o.scale.fromArray(q.t, 7);
    nodes.push(o); if (q.p != null) nodes[q.p].add(o);
  });
  nodes[0].updateMatrixWorld(true);
  H.nodes.forEach((q, i) => {
    if (q.mesh == null) return;
    const inv = floats(q.inv), sk = new THREE.Skeleton(q.bones.map(k => nodes[k]), q.bones.map((_, k) => new THREE.Matrix4().fromArray(inv, k * 16))), b = new THREE.Matrix4().fromArray(q.bind);
    nodes[i].bind(sk, H.expand ? b : b.multiply(geos[q.mesh].userData.dq));
  });
  return nodes[0];
}
function unpack(g) {
  const ix = g.index.array, n = ix.length, out = new THREE.BufferGeometry(), { dq } = g.userData, v = new THREE.Vector3(), v4 = new THREE.Vector4();
  for (const k in g.attributes) {
    const a = g.attributes[k], S = k === 'position' || k === 'normal' ? 3 : k === 'uv' ? 2 : 4, d = new (k === 'skinIndex' ? Uint16Array : Float32Array)(n * S);
    for (let i = 0; i < n; i++) {
      if (S === 3) { v.fromBufferAttribute(a, ix[i]); if (k === 'position') v.applyMatrix4(dq); else v.normalize(); d[i * 3] = v.x; d[i * 3 + 1] = v.y; d[i * 3 + 2] = v.z; }
      else if (S === 2) { d[i * 2] = a.getX(ix[i]); d[i * 2 + 1] = a.getY(ix[i]); }
      else { v4.fromBufferAttribute(a, ix[i]); d[i * 4] = v4.x; d[i * 4 + 1] = v4.y; d[i * 4 + 2] = v4.z; d[i * 4 + 3] = v4.w; }
    }
    out.setAttribute(k, new THREE.BufferAttribute(d, S));
  }
  for (const x of g.groups) out.addGroup(x.start, x.count, x.materialIndex);
  return out;
}
