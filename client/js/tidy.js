// 모양 정리: 화면은 그대로 두고 그리기 횟수·점 수·메모리만 줄임
import * as THREE from 'three';

// 한 메시의 재질 묶음을 재질마다 하나로 모으고(FBX 는 같은 재질이 여러 조각으로 나뉘어 있어 조각마다 따로 그림),
// 모든 값이 똑같은 점은 하나로 합침(FBX 는 삼각형마다 점 3개를 따로 가짐). 삼각형 모양·순서(재질 안에서)는 그대로
export function tidyMesh(m) {
  const g = m.geometry, mats = [m.material].flat(), A = Object.entries(g.attributes), n = g.attributes.position.count, src = g.index ? g.index.array : null, N = src ? src.length : n;
  if (A.some(([, a]) => a.isInterleavedBufferAttribute) || Object.keys(g.morphAttributes).length) return m;
  const groups = Array.isArray(m.material) && g.groups.length ? g.groups : [{ start: 0, count: N, materialIndex: 0 }];
  const list = [], uniq = []; // 처음 나온 순서대로
  for (const gr of groups) { const x = mats[gr.materialIndex]; if (!x) return m; let k = uniq.indexOf(x); if (k < 0) { k = uniq.length; uniq.push(x); list.push([]); } list[k].push(gr); }
  // 점 합치기: 점 하나의 모든 바이트를 열쇠로
  const bytes = A.map(([, a]) => ({ u: new Uint8Array(a.array.buffer, a.array.byteOffset, a.array.byteLength), s: a.itemSize * a.array.BYTES_PER_ELEMENT }));
  const tot = bytes.reduce((x, b) => x + b.s, 0), size = 1 << Math.ceil(Math.log2(n * 2 + 1)), table = new Int32Array(size).fill(-1), map = new Int32Array(n).fill(-1), first = [];
  const same = (i, j) => { for (const { u, s } of bytes) for (let k = 0, p = i * s, q = j * s; k < s; k++) if (u[p + k] !== u[q + k]) return false; return true; };
  const idOf = i => {
    if (map[i] >= 0) return map[i];
    let h = 2166136261; for (const { u, s } of bytes) for (let k = 0, p = i * s; k < s; k++) h = Math.imul(h ^ u[p + k], 16777619);
    for (let q = (h >>> 0) & (size - 1); ; q = (q + 1) & (size - 1)) { const j = table[q]; if (j < 0) { table[q] = first.length; first.push(i); return (map[i] = first.length - 1); } if (same(first[j], i)) return (map[i] = j); }
  };
  const idx = new Uint32Array(groups.reduce((a, x) => a + Math.min(x.count, N - x.start), 0)), out = new THREE.BufferGeometry(); let o = 0;
  list.forEach((L, k) => { const s = o; for (const gr of L) for (let i = gr.start, e = Math.min(gr.start + gr.count, N); i < e; i++) idx[o++] = idOf(src ? src[i] : i); if (uniq.length > 1) out.addGroup(s, o - s, k); });
  for (const [name, a] of A) { const S = a.itemSize, d = new a.array.constructor(first.length * S); for (let i = 0; i < first.length; i++) for (let k = 0; k < S; k++) d[i * S + k] = a.array[first[i] * S + k]; const b = new a.constructor(d, S, a.normalized); b.name = a.name; out.setAttribute(name, b); }
  out.setIndex(new THREE.BufferAttribute(first.length < 65536 ? Uint16Array.from(idx) : idx, 1)); out.name = g.name; out.userData = g.userData;
  g.dispose(); m.geometry = out; m.material = uniq.length > 1 ? uniq : uniq[0];
  return m;
}
