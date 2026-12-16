# pull the MH head onto the F08 head surface (smoothed displacement, so MH detail stays) so the photo texture lands on matching features
import sys; sys.path.insert(0, '/home/user/rt'); sys.path.insert(0, '/home/user/dz/tools')
from mhlib import load_obj; from f08 import load
import numpy as np, trimesh
F8 = load(); d = np.load('/home/user/rt/fit1w.npz'); V = d['V'].copy(); Wg = d['Wg']; groups = list(d['groups'])
_, VT, FA, FT, G = load_obj()
Q = np.array([FA[k] for k, g in enumerate(G) if g == 'body'])
n = len(V)
# adjacency
E = np.concatenate([Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 3]], Q[:, [3, 0]]]); E = np.concatenate([E, E[:, ::-1]])
import scipy.sparse as sp
A = sp.coo_matrix((np.ones(len(E)), (E[:, 0], E[:, 1])), shape=(n, n)).tocsr(); A.data[:] = 1
deg = np.asarray(A.sum(1)).ravel(); Lm = sp.diags(1 / np.maximum(deg, 1)) @ A
names = [b['name'] for b in F8['bones']]; si, sw = F8['si'], F8['sw']
eyeb = {names.index('Bip01_LEye'), names.index('Bip01_REye')}
P8 = F8['P'].astype(float); t8 = np.arange(len(P8)).reshape(-1, 3); tm = F8['mat'][t8[:, 0]]
ise = np.array([all(si[v, 0] in eyeb and sw[v, 0] > 0.9 for v in t) for t in t8])
from f8filt import inner
headT = t8[(tm == 1) & ~ise & ~inner(F8['uv'], t8)]
hm = trimesh.Trimesh(P8, headT, process=False)
h = Wg[:, groups.index('Head')].copy()
h0 = h.copy()
inb = np.zeros(n, bool); inb[np.unique(Q)] = True
h[~inb] = 0
# face (inside the landmark face oval, front): keep the landmark-warped MH face; only the scalp/back of head is pulled out to the hair volume
from PIL import Image, ImageDraw
w1 = np.load('/home/user/rt/fit1w.npz'); lm = w1['LMf']
OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
ov = lm[OVAL]; c0 = ov[:, :2].mean(0); ov2 = c0 + (ov[:, :2] - c0) * 1.12
mk = Image.new('L', (800, 800)); sc = lambda p: [((x + 20) * 20, (180 - y) * 20) for x, y in p]
ImageDraw.Draw(mk).polygon(sc(ov2), fill=1); mk = np.asarray(mk)
q = np.array(sc(V[:, :2])); qi = np.clip(q.astype(int), 0, 799)
face = ((mk[qi[:, 1], qi[:, 0]] > 0) & (V[:, 2] > ov[:, 2].min() - 1.0) & (V[:, 1] > 135)).astype(float)
for _ in range(6): face = 0.5 * face + 0.5 * (Lm @ face)
h = h * (1 - np.clip(face * 1.5, 0, 1))
# soften mask edge (neck)
for _ in range(4): h = 0.5 * h + 0.5 * (Lm @ h)
SMS = tuple(int(x) for x in (sys.argv[1] if len(sys.argv) > 1 else "12,6,2").split(","))
sel = np.where(h > 0.02)[0]; print('verts', len(sel))
def vnorm(V):
    T2 = np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]]); fn = np.cross(V[T2[:, 1]] - V[T2[:, 0]], V[T2[:, 2]] - V[T2[:, 0]]); N = np.zeros_like(V)
    for k in range(3): np.add.at(N, T2[:, k], fn)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
for it, sm in enumerate(SMS):
    cp, dist, tid = trimesh.proximity.closest_point(hm, V[sel])
    nV = vnorm(V)[sel]; nT = hm.face_normals[tid]
    wv = np.zeros(n); wv[sel] = np.clip((np.einsum('ij,ij->i', nV, nT) - 0.3) / 0.4, 0, 1) * np.clip(1.5 - dist / 3, 0, 1)
    D = np.zeros_like(V); D[sel] = (cp - V[sel]) * wv[sel, None]; ww = wv.copy()
    for _ in range(sm): D = 0.5 * D + 0.5 * (Lm @ D); ww = 0.5 * ww + 0.5 * (Lm @ ww)
    D = D / np.maximum(ww, 0.05)[:, None] * np.clip(ww / 0.05, 0, 1)[:, None]
    V = V + D * h[:, None]
    print(it, 'mean dist', dist.mean(), 'max', dist.max(), 'excluded', np.sum(wv[sel] < 0.01))
cp, dist, _ = trimesh.proximity.closest_point(hm, V[sel]); print('final mean', dist.mean(), np.percentile(dist, 95))
np.savez('/home/user/rt/fit2.npz', V=V, Wg=Wg, groups=d['groups'], bv=d['bv'], hmask=h0)
