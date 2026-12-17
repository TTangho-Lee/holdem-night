# stage 1: MH body faces + uvs, F08 surface samples, bake d8 photo textures onto MH UV layout
import sys; sys.path.insert(0, '/home/user/rt'); sys.path.insert(0, '/home/user/dz/tools')
from mhlib import *; from f08 import load
import numpy as np
from scipy.spatial import cKDTree
from PIL import Image
D = sys.argv[1] if len(sys.argv) > 1 else 'd8'
RES = 2048
F8 = load(); d = np.load(sys.argv[2] if len(sys.argv) > 2 else '/home/user/rt/fit2.npz'); V = d['V']; HM = d['hmask'] if 'hmask' in d else np.zeros(len(V))
_, VT, FA, FT, G = load_obj()
body = [k for k, g in enumerate(G) if g == 'body']
Q = np.array([FA[k] for k in body]); QT = np.array([FT[k] for k in body])
# triangles
T = np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]]); TT = np.concatenate([QT[:, [0, 1, 2]], QT[:, [0, 2, 3]]])
def vnormals(P, T):
    fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); N = np.zeros_like(P)
    for k in range(3): np.add.at(N, T[:, k], fn)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
NM = vnormals(V, T)
# F08 surface samples (body + head; skip eyeballs and opacity)
P8 = F8['P'].astype(float); uv8 = F8['uv'].astype(float); mat8 = F8['mat']; si, sw = F8['si'], F8['sw']
names = [b['name'] for b in F8['bones']]
eyeb = {names.index('Bip01_LEye'), names.index('Bip01_REye')}
t8 = np.arange(len(P8)).reshape(-1, 3)
tm = mat8[t8[:, 0]]
ise = np.array([all(si[v, 0] in eyeb and sw[v, 0] > 0.9 for v in t) for t in t8])
from f8filt import inner
keep = (tm < 2) & ~ise & ~inner(F8['uv'], t8)
t8 = t8[keep]; tm = tm[keep]
A = P8[t8]; area = np.linalg.norm(np.cross(A[:, 1] - A[:, 0], A[:, 2] - A[:, 0]), axis=1) / 2
fn8 = np.cross(A[:, 1] - A[:, 0], A[:, 2] - A[:, 0]); fn8 /= np.maximum(np.linalg.norm(fn8, axis=1, keepdims=True), 1e-9)
rng = np.random.default_rng(0)
NS = 3_000_000
ti = rng.choice(len(t8), NS, p=area / area.sum())
r1, r2 = rng.random(NS), rng.random(NS); s = np.sqrt(r1); b = np.stack([1 - s, s * (1 - r2), s * r2], 1)
SP = (A[ti] * b[:, :, None]).sum(1); SU = (uv8[t8[ti]] * b[:, :, None]).sum(1); SM = tm[ti]; SN = fn8[ti]
KN = 3.0  # cm per unit normal
tree = cKDTree(np.concatenate([SP, KN * SN], 1))
import os  # HEAD=<jpg>: 얼굴 텍스처(F08 UV)를 바꿔 굽기 (사진 얼굴, photo.sh)
src_ = lambda k: os.environ['HEAD'] if k == 'head' and os.environ.get('HEAD') else f'/home/user/dz/old/{D}_{k}.jpg'
imgs = [np.asarray(Image.open(src_(k)).convert('RGB')).astype(np.float32) for k in ('body', 'head')]
def sample(img, uv):
    h, w = img.shape[:2]; x = np.clip(uv[:, 0] * w - 0.5, 0, w - 1.001); y = np.clip((1 - uv[:, 1]) * h - 0.5, 0, h - 1.001)
    x0, y0 = x.astype(int), y.astype(int); fx, fy = (x - x0)[:, None], (y - y0)[:, None]
    return (img[y0, x0] * (1 - fx) * (1 - fy) + img[y0, x0 + 1] * fx * (1 - fy) + img[y0 + 1, x0] * (1 - fx) * fy + img[y0 + 1, x0 + 1] * fx * fy)
# raster MH UV
out = np.zeros((RES, RES, 3), np.float32); cov = np.zeros((RES, RES), bool); own = np.full((RES, RES), -1, np.int32)
pix_p, pix_n, pix_xy, pix_h, pix_t, pix_b = [], [], [], [], [], []
UVt = VT[TT] * RES
for k in range(len(T)):
    u = UVt[k]; x0, y0 = np.floor(u.min(0)).astype(int); x1, y1 = np.ceil(u.max(0)).astype(int)
    xs, ys = np.meshgrid(np.arange(max(x0, 0), min(x1 + 1, RES)), np.arange(max(y0, 0), min(y1 + 1, RES)))
    px = np.stack([xs.ravel() + 0.5, ys.ravel() + 0.5], 1)
    M = np.array([[u[1, 0] - u[0, 0], u[2, 0] - u[0, 0]], [u[1, 1] - u[0, 1], u[2, 1] - u[0, 1]]])
    if abs(np.linalg.det(M)) < 1e-12: continue
    l = np.linalg.solve(M, (px - u[0]).T).T; bb = np.stack([1 - l.sum(1), l[:, 0], l[:, 1]], 1)
    ok = (bb > -0.02).all(1)
    if not ok.any(): continue
    bb = bb[ok]; pp = px[ok]
    pix_p.append((V[T[k]] * bb[:, :, None]).sum(1)); pix_n.append((NM[T[k]] * bb[:, :, None]).sum(1)); pix_xy.append(pp.astype(int)); pix_h.append(np.full(len(pp), HM[T[k]].min() > 0.6)); pix_t.append(np.full(len(pp), k, np.int32)); pix_b.append(bb.astype(np.float32))
pp = np.concatenate(pix_p); nn = np.concatenate(pix_n); xy = np.concatenate(pix_xy)
nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
print('texels', len(pp))
_, j = tree.query(np.concatenate([pp, KN * nn], 1), workers=-1)
col = np.zeros((len(pp), 3), np.float32); mm = SM[j].copy(); uvq = SU[j].copy()
hh = np.concatenate(pix_h)
import trimesh
from f8filt import inner
hT = t8[(tm == 1) & ~inner(uv8, t8)]; hmesh = trimesh.Trimesh(P8, hT, process=False)
cp, dist, tid = trimesh.proximity.closest_point(hmesh, pp[hh])
bc = trimesh.triangles.points_to_barycentric(P8[hT[tid]], cp)
uvq[hh] = (uv8[hT[tid]] * bc[:, :, None]).sum(1); mm[hh] = 1
print('head texels', hh.sum(), 'mean dist', dist.mean())
for m in (0, 1):
    s_ = mm == m; col[s_] = sample(imgs[m], uvq[s_])
X = np.clip(xy[:, 0], 0, RES - 1); Y = np.clip(RES - 1 - xy[:, 1], 0, RES - 1)
out[Y, X] = col; cov[Y, X] = True
sty = np.asarray(Image.open(f'/home/claude/holdem-night/client/avatars/dealers/{D}/body.jpg').convert('RGB')).astype(np.float32)
scol = np.zeros_like(col); s0 = mm == 0; scol[s0] = sample(sty, uvq[s0]); scol[~s0] = -1
np.savez('/home/user/rt/bake_tex.npz', X=X, Y=Y, mat=mm, tri=np.concatenate(pix_t), bary=np.concatenate(pix_b), raw=col, sty=scol, uv8=uvq.astype(np.float32))
# dilate uncovered texels
from scipy.ndimage import distance_transform_edt
_, (iy, ix) = distance_transform_edt(~cov, return_indices=True)
out = out[iy, ix]
Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(f'/home/user/dz/real/{D}_skin.png')
np.savez('/home/user/rt/mhbody.npz', V=V, T=T, TT=TT, VT=VT, Q=Q, QT=QT)
print('done')
