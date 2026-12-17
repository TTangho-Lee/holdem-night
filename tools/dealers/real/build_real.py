# export the fitted MakeHuman body as a skinned mesh bound to the F08 (Rocketbox) bones: positions in F08 bind/world space (cm), bind = identity
import sys, json; sys.path.insert(0, '/home/user/rt'); sys.path.insert(0, '/home/user/dz/tools')
from f08 import load; from f8filt import inner
import numpy as np, trimesh
OUT = sys.argv[1]
d = np.load('/home/user/rt/fit2.npz'); V = d['V']; Wg = d['Wg']; groups = list(d['groups']); hm = d['hmask']
import os
VG = np.load(os.environ['GEO'])['V'] if os.environ.get('GEO') else V  # GEO=<npz>: 모양은 이 파일, 뼈 가중치는 fit2.npz(F08 얼굴 점 기준, 입·눈꺼풀 뼈가 제자리)
m = np.load('/home/user/rt/mhbody.npz'); T, TT, VT = m['T'], m['TT'], m['VT']
F8 = load(); names = [b['name'] for b in F8['bones']]; nb = len(names)
# MH group weights -> F08 bone weights
Wb = np.zeros((len(V), nb))
for i, g in enumerate(groups): Wb[:, names.index('Bip01_' + g)] += Wg[:, i]
# face: F08 head weights by closest point (face bones: jaw, lips, lids, brows ...)
P8 = F8['P'].astype(float); t8 = np.arange(len(P8)).reshape(-1, 3); tm = F8['mat'][t8[:, 0]]
si, sw = F8['si'], F8['sw']
W8 = np.zeros((len(P8), nb)); np.add.at(W8, (np.repeat(np.arange(len(P8)), 4), si.ravel()), sw.ravel())
eyeb = {names.index('Bip01_LEye'), names.index('Bip01_REye')}
ise = np.array([all(si[v, 0] in eyeb and sw[v, 0] > 0.9 for v in t) for t in t8])
hT = t8[(tm == 1) & ~ise & ~inner(F8['uv'], t8)]
sel = np.where(hm > 0.01)[0]
cp, dist, tid = trimesh.proximity.closest_point(trimesh.Trimesh(P8, hT, process=False), V[sel])
bc = trimesh.triangles.points_to_barycentric(P8[hT[tid]], cp)
Wf = (W8[hT[tid]] * bc[:, :, None]).sum(1)
Wb[sel] = hm[sel, None] * Wf + (1 - hm[sel, None]) * Wb[sel]
# top 4
used = np.unique(T)
order = np.argsort(-Wb, 1)[:, :4]; ww = np.take_along_axis(Wb, order, 1); ww /= np.maximum(ww.sum(1, keepdims=True), 1e-9)
print('unweighted', np.sum(Wb[used].sum(1) < 0.5))
# normals on welded positions
fn = np.cross(VG[T[:, 1]] - VG[T[:, 0]], VG[T[:, 2]] - VG[T[:, 0]]); N = np.zeros_like(VG)
for k in range(3): np.add.at(N, T[:, k], fn)
N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
# split by uv seams
key = T.ravel().astype(np.int64) * 100000 + TT.ravel(); _, first, inv = np.unique(key, return_index=True, return_inverse=True)
vi = T.ravel()[first]; ui = TT.ravel()[first]
pos = VG[vi].astype(np.float32); nrm = N[vi].astype(np.float32); uv = VT[ui].astype(np.float32)
siO = order[vi].astype(np.uint16); swO = ww[vi].astype(np.float32); ind = inv.astype(np.uint32)
parts = [('pos', pos), ('nrm', nrm), ('uv', uv), ('sw', swO), ('si', siO), ('ind', ind)]
lay = {}; buf = b''
for k, a in parts:
    b = a.tobytes(); lay[k] = [len(buf), len(b)]; buf += b
    buf += b'\0' * ((-len(buf)) % 4)
import os; os.makedirs(OUT, exist_ok=True)
open(f'{OUT}/body.bin', 'wb').write(buf)
json.dump({'count': len(pos), 'tris': len(ind) // 3, 'layout': lay, 'bones': names, 'keep': np.load('/home/user/rt/f08_hairtris2.npy').tolist(), 'note': 'MakeHuman base mesh (CC0) fitted to Rocketbox Female_Adult_08 bones; positions in bind space cm'}, open(f'{OUT}/body.json', 'w'))
print('verts', len(pos), 'tris', len(ind) // 3, 'bytes', len(buf))
