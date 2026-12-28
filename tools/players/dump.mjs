// FBX → rig.json + geo.bin (파이썬에서 다듬기 위해 그대로 꺼냄)
import fs from 'fs'; import path from 'path'; import { createRequire } from 'module'; import { pathToFileURL } from 'url';
const REPO = process.argv[2], OUT = process.argv[4], src = process.argv[3];
const three = pathToFileURL(path.join(REPO, 'node_modules/three/build/three.module.js')).href;
const THREE = await import(three);
globalThis.window = globalThis; globalThis.document = { createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {}, set src(v) {} }) };
const { FBXLoader } = await import(pathToFileURL(path.join(REPO, 'node_modules/three/examples/jsm/loaders/FBXLoader.js')).href);
const b = fs.readFileSync(src), obj = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '');
obj.updateMatrixWorld(true);
const nodes = [], id = new Map(); obj.traverse(o => { if (o.isLight) return; id.set(o, nodes.length); nodes.push({ name: o.name, type: o.type, bone: !!o.isBone, parent: o.parent ? id.get(o.parent) ?? -1 : -1, p: o.position.toArray(), q: o.quaternion.toArray(), s: o.scale.toArray() }); });
const meshes = []; const bufs = []; let off = 0;
const put = a => { const u = Buffer.from(a.buffer, a.byteOffset, a.byteLength); const r = [off, a.length]; bufs.push(u); off += u.length; return r; };
obj.traverse(m => { if (!m.isMesh) return; const g = m.geometry, A = g.attributes, e = { node: id.get(m), name: m.name, mats: [].concat(m.material).map(x => x.name), groups: g.groups, count: A.position.count, idx: !!g.index, bones: m.skeleton?.bones.map(x => id.get(x)), inv: m.skeleton?.boneInverses.map(x => x.toArray()), bind: m.bindMatrix?.toArray(), world: m.matrixWorld.toArray() };
  e.pos = put(new Float32Array(A.position.array)); e.nrm = put(new Float32Array(A.normal.array)); e.uv = put(new Float32Array(A.uv.array)); e.sw = put(new Float32Array(A.skinWeight.array)); e.si = put(new Uint32Array(A.skinIndex.array)); meshes.push(e); console.log(m.name, e.count / 3, 'tris', e.mats, JSON.stringify(e.groups), e.bones.length, Object.keys(A), 'unskinned scale', m.scale.toArray()); });
fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(OUT + '/rig.json', JSON.stringify({ nodes, meshes })); fs.writeFileSync(OUT + '/geo.bin', Buffer.concat(bufs));
