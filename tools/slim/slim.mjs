// 딜러·플레이어 모양 파일 줄이기:  node tools/slim/slim.mjs [폴더 또는 파일 ...]      (안 적으면 client/avatars 전체)
//   real/body.json+body.bin → real/body.slim,  real/hair.json+hair.bin → real/hair.slim (hair_lite 도 같게),  model.fbx → model.slim (딜러 뼈대 몸은 model.raw.slim)
//   원래 파일은 그대로 두고 옆에 만듦. 줄인 파일에는 원래 파일의 지문이 들어 있어, 원래 파일이 바뀌면 서버가 옛 줄인 파일을 쓰지 않음 → 다시 돌리면 됨
//   바뀐 것만 다시 만듦(--all 이면 전부). --check 는 만들지 않고 낡은 것만 알려 줌
// 쓰는 도구: meshoptimizer (MIT, https://github.com/zeux/meshoptimizer), three.js FBXLoader (MIT)
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
import * as THREE from 'three'; import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'; import { MeshoptEncoder } from 'meshoptimizer/encoder';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..'), args = process.argv.slice(2), opt = f => args.includes(f), DEALER_BASE = 'Female_Adult_08';
const hash = f => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 10), MB = n => (n / 1e6).toFixed(2), br = b => zlib.brotliCompressSync(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 10 } }).length;
globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(v) {} }) }; globalThis.self ??= globalThis; // FBXLoader 가 그림을 읽으려는 것 막기
await MeshoptEncoder.ready;

class Out {
  constructor() { this.parts = []; this.n = 0; }
  put(b) { const s = { o: this.n, n: b.length }; this.parts.push(b, Buffer.alloc(-b.length & 3)); this.n += b.length + (-b.length & 3); return s; }
  save(file, H) { const j = Buffer.from(JSON.stringify(H)), h = Buffer.alloc(8); h.write('HNS1', 0, 'latin1'); h.writeUInt32LE(j.length, 4); const b = Buffer.concat([h, j, Buffer.alloc(-j.length & 3), ...this.parts]); fs.writeFileSync(file, b); return b; }
}
const vb = (a, n, stride) => Buffer.from(MeshoptEncoder.encodeVertexBufferLevel(u8(a), n, stride, 3, 1));
const u8 = a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
// A: { position:Float32, normal:Float32, uv:Float32, skinIndex, skinWeight, strand? }, ix: Uint32Array, groups: 순서를 지킬 묶음
function encode(out, A, ix, count, groups, { order = false } = {}) {
  // 삼각형 순서를 그래픽카드가 점을 덜 계산하게 바꿈(묶음 안에서만). order: true = 순서를 지켜야 하는 것(머리카락), 숫자 = 그 뒤(비치는 천)만 순서대로
  ix = Uint32Array.from(ix);
  // 숫자가 아닌 값(NaN)이 든 점: 그 점을 쓰는 삼각형은 그래픽카드가 어차피 못 그림(기기에 따라 깨져 보일 수 있음) → 넓이 0 으로
  const bad = new Uint8Array(count); let nb = 0; for (const k in A) { const S = A[k].length / count; for (let i = 0; i < A[k].length; i++) if (!Number.isFinite(A[k][i]) && !bad[(i / S) | 0]) { bad[(i / S) | 0] = 1; nb++; } }
  if (nb) { let ok = 0, nt = 0; while (bad[ok]) ok++; for (let t = 0; t < ix.length; t += 3) if (bad[ix[t]] || bad[ix[t + 1]] || bad[ix[t + 2]]) { ix[t] = ix[t + 1] = ix[t + 2] = ok; nt++; } console.log(`  주의: 원래 파일에 숫자가 아닌 값이 든 점 ${nb}개 → 삼각형 ${nt}개를 뺌`); }
  if (order !== true && order !== 'hair') for (const [s, c] of groups?.length ? groups : [[0, order || ix.length]]) { const part = ix.slice(s, s + c); ix.set(cacheOrder(part, count), s); }
  if (order === 'hair') { let n; [ix, n] = outerFirst(ix, A.position, A.normal); encode.cards = n; order = true; }
  // 점을 처음 쓰이는 순서로
  const map = new Int32Array(count).fill(-1); let n = 0; for (let i = 0; i < ix.length; i++) { const v = ix[i]; if (map[v] < 0) map[v] = n++; ix[i] = map[v]; }
  const pick = (a, S) => { const o = new Float32Array(n * S); for (let v = 0; v < count; v++) if (map[v] >= 0) for (let k = 0; k < S; k++) o[map[v] * S + k] = a[v * S + k]; return o; };
  const M = { count: n, index: ix.length, attrs: {}, groups }, put = (k, arr, t, stride, extra = {}) => { M.attrs[k] = { ...out.put(vb(arr, n, stride)), t, stride, ...extra }; };
  const P = pick(A.position, 3), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); }
  const s = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1, p = new Uint16Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) p[i * 4 + k] = Math.round((P[i * 3 + k] - lo[k]) / s * 65535);
  M.dq = [s, ...lo]; put('position', p, 'u16', 8, { norm: 1 });
  const N = pick(A.normal, 3), nf = new Float32Array(n * 4); for (let i = 0; i < n; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) nf[i * 4 + k] = N[i * 3 + k] / l; }
  M.attrs.normal = { ...out.put(vb(MeshoptEncoder.encodeFilterOct(nf, n, 8, 12), n, 8)), t: 'i16', stride: 8, norm: 1, filter: 'OCTAHEDRAL' };
  const U = pick(A.uv, 2); if (U.every(x => x >= 0 && x <= 1)) put('uv', Uint16Array.from(U, x => Math.round(x * 65535)), 'u16', 4, { norm: 1 }); else put('uv', U, 'f32', 8);
  const I = pick(A.skinIndex, 4), W = pick(A.skinWeight, 4), si = new Uint8Array(n * 4), sw = new Uint16Array(n * 4);
  for (let i = 0; i < n; i++) {
    const q = [0, 1, 2, 3].map(k => [I[i * 4 + k], W[i * 4 + k]]).sort((a, b) => b[1] - a[1]), t = q.reduce((a, x) => a + x[1], 0) || 1, w = q.map(x => Math.round(Math.round(x[1] / t * 4095) / 4095 * 65535)); w[0] += 65535 - w.reduce((a, x) => a + x, 0);
    for (let k = 0; k < 4; k++) { if (q[k][0] > 255) throw new Error('뼈가 255개를 넘음'); si[i * 4 + k] = w[k] ? q[k][0] : 0; sw[i * 4 + k] = w[k]; }
    if (Math.abs(t - 1) > 0.02) M.oddWeights = (M.oddWeights || 0) + 1;
  }
  put('skinIndex', si, 'u8', 4); put('skinWeight', sw, 'u16', 8, { norm: 1 });
  if (A.strand) { // 가닥 방향·그늘: 1 을 조금 넘는 값(그늘 1.1)이 있어 가장 큰 값으로 나눠 담고, 읽을 때 되돌림
    const S = pick(A.strand, 4), k = S.reduce((m, x) => Math.max(m, Math.abs(x)), 1e-6);
    put('strand', Int16Array.from(S, x => Math.round(x / k * 2047) * 16), 'i16', 8, { half: k / (2047 * 16) });
  }
  const wide = n > 65535, arr = wide ? ix : Uint16Array.from(ix);
  M.ix = order === true ? { ...out.put(Buffer.from(MeshoptEncoder.encodeIndexSequence(u8(arr), ix.length, wide ? 4 : 2))), mode: 'INDICES' } : { ...out.put(Buffer.from(MeshoptEncoder.encodeIndexBuffer(u8(arr), ix.length, wide ? 4 : 2))), mode: 'TRIANGLES' };
  return M;
}
// 머리카락: 이어진 카드(가닥 묶음)마다 바깥쪽에 있는 것부터 그리게 함 → 안쪽 가닥은 가려져서 칠하지 않음. 카드 안의 순서는 그대로
function outerFirst(ix, P, N) {
  const n = P.length / 3, up = Int32Array.from({ length: n }, (_, i) => i), find = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < ix.length; i += 3) { up[find(ix[i])] = find(ix[i + 1]); up[find(ix[i + 1])] = find(ix[i + 2]); }
  const parts = new Map(), C = [0, 0, 0]; let all = 0;
  for (let t = 0; t < ix.length; t += 3) {
    const r = find(ix[t]); let q = parts.get(r); if (!q) parts.set(r, q = { t: [], c: [0, 0, 0], n: [0, 0, 0] }); q.t.push(t);
    for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) { const v = ix[t + j]; q.c[k] += P[v * 3 + k]; q.n[k] += N[v * 3 + k]; }
  }
  for (const q of parts.values()) { const m = q.t.length * 3; for (let k = 0; k < 3; k++) { C[k] += q.c[k]; q.c[k] /= m; } all += m; }
  for (let k = 0; k < 3; k++) C[k] /= all;
  const L = [...parts.values()].map(q => { const l = Math.hypot(...q.n) || 1; return [q.c.reduce((a, x, k) => a + (x - C[k]) * q.n[k] / l, 0), q.t]; }).sort((a, b) => b[0] - a[0]), out = new Uint32Array(ix.length); let o = 0;
  for (const [, T] of L) for (const t of T) { out.set(ix.subarray(t, t + 3), o); o += 3; }
  return [out, L.length];
}
// 점 캐시에 맞춘 삼각형 순서 (Tom Forsyth 방식). 점 번호는 그대로 둠
function cacheOrder(ix, count) {
  const T = ix.length / 3, S = 32, adj = new Uint32Array(count + 1), val = new Int32Array(count); for (const v of ix) { adj[v + 1]++; val[v]++; } for (let i = 0; i < count; i++) adj[i + 1] += adj[i];
  const at = adj.slice(), list = new Uint32Array(ix.length); for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) list[at[ix[t * 3 + k]]++] = t;
  const pos = new Int32Array(count).fill(-1), sv = new Float32Array(count), st = new Float32Array(T), done = new Uint8Array(T), out = new Uint32Array(ix.length);
  const sc = v => { if (!val[v]) return -1; const p = pos[v]; return (p < 0 ? 0 : p < 3 ? 0.75 : Math.pow(1 - (p - 3) / (S - 3), 1.5)) + 2 / Math.sqrt(val[v]); };
  for (let v = 0; v < count; v++) sv[v] = sc(v); for (let t = 0; t < T; t++) st[t] = sv[ix[t * 3]] + sv[ix[t * 3 + 1]] + sv[ix[t * 3 + 2]];
  let cache = [], best = -1, scan = 0;
  for (let o = 0; o < T; o++) {
    if (best < 0) { while (done[scan]) scan++; best = scan; }
    const t = best; done[t] = 1; const vs = [ix[t * 3], ix[t * 3 + 1], ix[t * 3 + 2]]; out.set(vs, o * 3); for (const v of vs) val[v]--;
    const next = [...vs, ...cache.filter(v => !vs.includes(v))]; const gone = next.splice(S); for (const v of gone) { pos[v] = -1; sv[v] = sc(v); } cache = next; cache.forEach((v, i) => { pos[v] = i; sv[v] = sc(v); });
    let bs = -1; best = -1; for (const v of [...cache, ...gone]) for (let e = adj[v]; e < adj[v + 1]; e++) { const q = list[e]; if (done[q]) continue; st[q] = sv[ix[q * 3]] + sv[ix[q * 3 + 1]] + sv[ix[q * 3 + 2]]; if (st[q] > bs) { bs = st[q]; best = q; } }
  }
  return out;
}
const misses = (ix, S = 32) => { const c = []; let m = 0; for (const v of ix) if (!c.includes(v)) { m++; c.push(v); if (c.length > S) c.shift(); } return m / (ix.length / 3); };

const from = (file, names) => Object.fromEntries(names.map(n => [n, hash(path.join(path.dirname(file), n))]));
export function readHead(f) { try { const b = fs.readFileSync(f); return JSON.parse(b.subarray(8, 8 + b.readUInt32LE(4)).toString()); } catch (e) { return null; } }
const VER = 3, fresh = (out, names) => { const H = fs.existsSync(out) && readHead(out); return !!H && H.v === VER && Object.entries(from(out, names)).every(([k, v]) => H.from[k] === v); };
let before = 0, after = 0, made = 0, stale = 0;
const report = (out, names, b, note = '') => { const o = names.reduce((a, n) => a + br(fs.readFileSync(path.join(path.dirname(out), n))), 0), x = br(b); before += o; after += x; made++; console.log(`${path.relative(ROOT, out)}  받는 양 ${MB(o)} → ${MB(x)}MB ${note}`); };
const todo = (out, names) => { if (!opt('--all') && fresh(out, names)) return false; if (opt('--check')) { stale++; console.log('낡음', path.relative(ROOT, out)); return false; } return true; };

// 실사 딜러 몸·머리카락
function real(json) {
  const dir = path.dirname(json), nm = path.basename(json, '.json'), j = JSON.parse(fs.readFileSync(json)), bin = j.bin || nm + '.bin', out = path.join(dir, nm + '.slim'), names = [nm + '.json', bin];
  if (!j.layout || !fs.existsSync(path.join(dir, bin)) || !todo(out, names)) return;
  const raw = fs.readFileSync(path.join(dir, bin)), buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), at = (k, T) => { const [o, n, c] = j.layout[k]; if (!c) return new T(buf, o, n / T.BYTES_PER_ELEMENT); const S = { u8: Uint8Array, u16: Uint16Array, i8: Int8Array }[c.t]; return T.from(new S(buf, o, n / S.BYTES_PER_ELEMENT), (x, i) => x * c.k[i % c.k.length] + c.b[i % c.k.length]); }; // c: 눌러 담은 형식(값 = 정수 × k + b, dealers.js unpackAttr)
  const A = { position: at('pos', Float32Array), normal: at('nrm', Float32Array), uv: at('uv', Float32Array), skinWeight: at('sw', Float32Array), skinIndex: at('si', Uint16Array) }; if (j.layout.str) A.strand = at('str', Float32Array);
  const o = new Out(), ix = at('ind', Uint32Array), s0 = j.sheer ? j.sheer[0] * 3 : 0, M = encode(o, A, ix, A.position.length / 3, null, { order: nm.startsWith('hair') ? 'hair' : (j.sheer ? s0 || true : false) }), { layout, ...info } = j; void layout;
  report(out, names, o.save(out, { v: VER, from: from(out, names), info, meshes: [M] }), `점 ${A.position.length / 3}→${M.count}, 점 계산/삼각형 ${misses(ix).toFixed(2)}`);
}
// 사람 모델 (FBX)
async function model(fbx) {
  const { tidyMesh } = await import('../../client/js/tidy.js'), name = path.basename(path.dirname(fbx)), names = [path.basename(fbx)];
  for (const raw of name === DEALER_BASE ? [true] : [false]) {
    const out = fbx.replace(/\.fbx$/, raw ? '.raw.slim' : '.slim'); if (!todo(out, names)) continue;
    const b = fs.readFileSync(fbx), obj = new FBXLoader(new THREE.LoadingManager()).parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), ''), nodes = [], ids = new Map(), o = new Out(), meshes = [];
    const lights = []; obj.traverse(m => { if (m.isLight) lights.push(m); }); lights.forEach(l => l.removeFromParent());
    obj.traverse(m => { ids.set(m, nodes.length); nodes.push({ n: m.name, p: m.parent ? ids.get(m.parent) : undefined, b: m.isBone ? 1 : undefined, t: [...m.position, ...m.quaternion, ...m.scale] }); });
    obj.traverse(m => {
      if (!m.isMesh) return; if (!m.isSkinnedMesh) throw new Error('뼈 없는 메시: ' + m.name);
      m.geometry.deleteAttribute('color'); // 게임이 쓰지 않는 값
      const q = nodes[ids.get(m)];
      if (!raw) { const part = {}; m.material = Array.isArray(m.material) ? m.material.map(x => { const k = /opacity/i.test(x.name) ? 'opacity' : /head/i.test(x.name) ? 'head' : 'body'; return (part[k] ||= Object.assign(new THREE.MeshBasicMaterial(), { name: k })); }) : m.material; }
      const keep = raw ? { g: m.geometry.groups.map(x => [x.start, x.count, x.materialIndex]), mats: [m.material].flat().map(x => x.name) } : null, single = raw && m.geometry.groups.length; if (single) { m.geometry.clearGroups(); m.material = m.material[0] || m.material; } // raw: 삼각형 순서·묶음을 그대로
      tidyMesh(m); const g = m.geometry, a = g.attributes;
      q.mesh = meshes.length; q.mats = keep ? keep.mats : [m.material].flat().map(x => x.name || 'body');
      // 머리카락 카드처럼 겹쳐 있는 면은 그리는 순서에 따라 앞뒤가 달라 보임 → 삼각형 순서 그대로(order)
      meshes.push(encode(o, { position: a.position.array, normal: a.normal.array, uv: a.uv.array, skinIndex: a.skinIndex.array, skinWeight: a.skinWeight.array }, g.index.array, a.position.count, keep ? keep.g : g.groups.map(x => [x.start, x.count, x.materialIndex]), { order: true }));
      q.bones = m.skeleton.bones.map(x => ids.get(x)); q.inv = o.put(Buffer.from(Float32Array.from(m.skeleton.boneInverses.flatMap(x => x.elements)).buffer)); q.bind = m.bindMatrix.elements;
    });
    report(out, names, o.save(out, { v: VER, from: from(out, names), expand: raw || undefined, nodes, meshes }), `점 ${meshes.map(m => m.count)}`);
  }
}
const visit = async f => { const s = fs.statSync(f); if (s.isDirectory()) { for (const x of fs.readdirSync(f).sort()) await visit(path.join(f, x)); return; } if (/real[\\/](body|hair|hair_lite)\.json$/.test(f)) real(f); else if (/model\.fbx$/.test(f)) await model(f); };
const list = args.filter(a => !a.startsWith('--')); for (const f of list.length ? list : [path.join(ROOT, 'client/avatars')]) await visit(path.resolve(f));
if (opt('--check')) { console.log(stale ? `낡은 파일 ${stale}개. node tools/slim/slim.mjs 를 돌려 주세요` : '모두 최신'); process.exitCode = stale ? 1 : 0; } else console.log(made ? `${made}개 만듦. 받는 양(압축해서 보낼 때) ${MB(before)} → ${MB(after)}MB` : '모두 최신이라 만든 것이 없음');
