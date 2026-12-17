# move MH face features onto the F08 face features (MediaPipe landmarks: MH from a render, F08 from the texture's uv_lm.json)
import sys, json; sys.path.insert(0, '/home/user/rt'); sys.path.insert(0, '/home/user/dz/tools')
from mhlib import load_obj; from f08 import load; from f8filt import inner
import numpy as np, trimesh
from scipy.interpolate import RBFInterpolator
d = np.load('/home/user/rt/fit1.npz'); V = d['V'].copy()
_, VT, FA, FT, G = load_obj(); Q = np.array([FA[k] for k, g in enumerate(G) if g == 'body'])
Tm = np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]])
L2 = np.array(json.load(open('/tmp/mhlm.json')))
cam = np.array([0, 157, 60.]); fov = 24; W = 800
t = np.tan(np.radians(fov / 2))
nd = np.stack([(L2[:, 0] / W) * 2 - 1, 1 - (L2[:, 1] / W) * 2], 1)
dirs = np.stack([nd[:, 0] * t, nd[:, 1] * t, -np.ones(len(nd))], 1); dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
mesh = trimesh.Trimesh(V, Tm, process=False)
loc, ri, _ = mesh.ray.intersects_location(np.repeat(cam[None], len(dirs), 0), dirs, multiple_hits=False)
Pm = np.full((len(dirs), 3), np.nan); Pm[ri] = loc
F8 = load(); uv8 = F8['uv'].astype(float); P8 = F8['P'].astype(float)
t8 = np.arange(len(P8)).reshape(-1, 3); tm = F8['mat'][t8[:, 0]]
names = [b['name'] for b in F8['bones']]; si, sw = F8['si'], F8['sw']
eyeb = {names.index('Bip01_LEye'), names.index('Bip01_REye')}
ise = np.array([all(si[v, 0] in eyeb and sw[v, 0] > 0.9 for v in tt) for tt in t8])
hT = t8[(tm == 1) & ~ise & ~inner(uv8, t8)]
LU = np.array(json.load(open('/home/claude/holdem-night/tools/dealers/uv_lm.json')))
LU = np.stack([LU[:, 0] / 1024, 1 - LU[:, 1] / 1024], 1)
Pf = np.full((len(LU), 3), np.nan)
A = uv8[hT]
for i, u in enumerate(LU):
    v0 = A[:, 1] - A[:, 0]; v1 = A[:, 2] - A[:, 0]; v2 = u - A[:, 0]
    den = v0[:, 0] * v1[:, 1] - v1[:, 0] * v0[:, 1]
    with np.errstate(all='ignore'):
        b1 = (v2[:, 0] * v1[:, 1] - v1[:, 0] * v2[:, 1]) / den; b2 = (v0[:, 0] * v2[:, 1] - v2[:, 0] * v0[:, 1]) / den
    ok = np.where((b1 >= -1e-4) & (b2 >= -1e-4) & (b1 + b2 <= 1 + 1e-4))[0]
    if len(ok):
        k = ok[0]; Pf[i] = P8[hT[k, 0]] * (1 - b1[k] - b2[k]) + P8[hT[k, 1]] * b1[k] + P8[hT[k, 2]] * b2[k]
# TARGET=<npy>: F08 얼굴 점 대신 사진에서 얻은 목표 점(phtarget.py)으로 휨
import os
if os.environ.get('TARGET'):
    Tt = np.load(os.environ['TARGET']); n_ = min(len(Tt), len(Pf)); okt = ~np.isnan(Tt[:n_]).any(1)
    Pf[:n_][okt] = Tt[:n_][okt]; print('photo targets', okt.sum())
MOUTH = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95]
use = ~np.isnan(Pm).any(1) & ~np.isnan(Pf).any(1); use[MOUTH] = False
# silhouette landmarks from the front render are unreliable: keep ones whose MH normal faces the camera
fn = mesh.face_normals
print('landmarks used', use.sum(), 'mean offset', np.linalg.norm(Pf[use] - Pm[use], axis=1).mean())
Dl = Pf[use] - Pm[use]
rbf = RBFInterpolator(Pm[use], Dl, kernel='thin_plate_spline', smoothing=2.0)
from scipy.spatial import cKDTree
dist, _ = cKDTree(Pm[use]).query(V)
w = np.exp(-(np.maximum(dist - 1.0, 0) / 3.0) ** 2)
sel = w > 1e-3
Dv = np.zeros_like(V); Dv[sel] = rbf(V[sel]) * w[sel, None]
V2 = V + Dv
print('max move', np.linalg.norm(Dv, axis=1).max())
np.savez('/home/user/rt/fit1w.npz', V=V2, Wg=d['Wg'], groups=d['groups'], bv=d['bv'], LMm=Pm, LMf=Pf, use=use)
