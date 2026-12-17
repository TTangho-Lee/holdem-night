import sys; sys.path.insert(0, '/home/user/rt'); import numpy as np, colorsys
from prev import weld; from view import show
import scipy.sparse as sp
b = np.load('bake_tex.npz'); m = np.load('mhbody.npz'); d = np.load('fit2.npz')
V, T, TT, VT = m['V'], m['T'], m['TT'], m['VT']; hm = d['hmask']; n = len(V)
col = b['raw'] / 255.0; tri = b['tri']; bary = b['bary']
acc = np.zeros((n, 3)); w = np.zeros(n)
for k in range(3):
    np.add.at(acc, T[tri, k], col * bary[:, k:k + 1]); np.add.at(w, T[tri, k], bary[:, k])
vc = acc / np.maximum(w, 1e-9)[:, None]
mx = vc.max(1); mn = vc.min(1); S = (mx - mn) / np.maximum(mx, 1e-6); Vv = mx
r, g, bb = vc.T; H = np.where(mx == r, ((g - bb) / np.maximum(mx - mn, 1e-6)) % 6, 0) / 6
cloth = (S > 0.55) & (Vv > 0.18) & ((H < 0.06) | (H > 0.92))
hair = (hm > 0.3) & (Vv < 0.33)
import os
if os.environ.get('HAIRUV'):  # 색 대신 F08 머리 텍스처의 머리카락 칸으로 (금발·밝은 머리)
    from PIL import Image as _I
    hmk = np.asarray(_I.open('/home/user/dz/bk/f08_hairmask.png').convert('L')).astype(np.float32) / 255
    uv8 = b['uv8']; H_, W_ = hmk.shape
    tx = hmk[np.clip(((1 - uv8[:, 1]) * H_).astype(int), 0, H_ - 1), np.clip((uv8[:, 0] * W_).astype(int), 0, W_ - 1)] * (b['mat'] == 1)
    ah = np.zeros(n)
    for k in range(3): np.add.at(ah, T[tri, k], tx * bary[:, k])
    hair = (hm > 0.3) & (ah / np.maximum(w, 1e-9) > 0.5)
    # 기증 머리(묶은 머리 등) 틈으로 보이는 정수리·뒤통수: 눈썹보다 6cm 위, 귀보다 뒤는 머리카락으로
    LM = np.load('/home/user/rt/fit1w_f08.npz')['LMf']
    yb = LM[[105, 334], 1].mean(); ye = LM[[234, 454], 1].mean(); ze = LM[[234, 454], 2].mean()
    scalp = (hm > 0.5) & ((V[:, 1] > yb + 6.0) | ((V[:, 2] < ze - 1.5) & (V[:, 1] > ye - 4)))
    print('scalp verts', int(scalp.sum()), 'uv hair', int(hair.sum()))
    hair |= scalp
E = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); E = np.concatenate([E, E[:, ::-1]])
A = sp.coo_matrix((np.ones(len(E)), (E[:, 0], E[:, 1])), shape=(n, n)).tocsr(); A.data[:] = 1
L = sp.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
def smooth(x, k):
    for _ in range(k): x = 0.5 * x + 0.5 * (L @ x)
    return x
c = smooth(cloth.astype(float), 6); h = smooth(hair.astype(float), 3)
np.savez('cls.npz', cloth=c, hair=h, vc=vc)
vis = np.stack([np.clip(c, 0, 1), np.clip(h, 0, 1), 0.3 + 0 * c], 1)
P, U, I, vi = weld(V, T, TT, VT)
import json
# per-vertex color via flat colored? view supports 'color' only; write a tiny texture instead: use vertex index→uv trick
# render vertex classes as a texture: one texel per vertex
N = int(np.ceil(np.sqrt(n))); img = np.zeros((N, N, 3), np.uint8); idx = np.arange(n)
img[idx // N, idx % N] = (vis * 255).astype(np.uint8)
from PIL import Image; Image.fromarray(img).save('/home/user/dz/real/cls.png')
uvv = np.stack([(vi % N + 0.5) / N, 1 - (vi // N + 0.5) / N], 1)
cams = [{'pos': [0, 120, 260], 'at': [0, 115, 0], 'fov': 40}, {'pos': [0, 120, -260], 'at': [0, 115, 0], 'fov': 40}]
show([{'pos': P, 'idx': I.ravel(), 'uv': uvv, 'tex': '/dz/real/cls.png'}], cams, '/tmp/cl_%d.png', 500, 500)
