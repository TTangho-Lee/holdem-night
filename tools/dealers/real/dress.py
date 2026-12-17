# 옷 밑 몸 펴기: MakeHuman 몸은 맨몸 굴곡(가슴 끝·배꼽·갈비·발가락)이 있어 옷 텍스처를 칠하면 몸에 그린 것처럼 보임.
# 옷 덮인 점만 부피를 지키는 평활(Taubin)로 잔굴곡을 지움. 손·얼굴·머리는 그대로.
# python3 dress.py <in npz> <out npz> [반복 40]
import sys; sys.path.insert(0, '/home/user/rt')
import numpy as np, scipy.sparse as sp
from mhlib import load_obj
src, dst = sys.argv[1:3]; TIP = int(__import__('os').environ.get('TIP', '60')); IT = int(sys.argv[3]) if len(sys.argv) > 3 else 30
d = dict(np.load(src)); V = d['V'].copy(); n = len(V)
f2 = np.load('/home/user/rt/fit2_f08.npz'); Wg = f2['Wg']; groups = [str(g) for g in f2['groups']]; hm = f2['hmask']
_, VT, FA, FT, G = load_obj(); Q = np.array([FA[k] for k, g in enumerate(G) if g == 'body'])
E = np.concatenate([Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 3]], Q[:, [3, 0]]]); E = np.concatenate([E, E[:, ::-1]])
A = sp.coo_matrix((np.ones(len(E)), (E[:, 0], E[:, 1])), shape=(n, n)).tocsr(); A.data[:] = 1
L = sp.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
w = np.load('/home/user/rt/clothv.npy')
# 옷 사이 구멍 메우기(닫힘): 이웃 최댓값으로 넓혔다가 최솟값으로 좁힘 → 옷으로 둘러싸인 점(가슴 끝 등)도 옷
Ab = A.tocsr()
def nbmax(x): return np.maximum(x, np.asarray([x[Ab.indices[Ab.indptr[i]:Ab.indptr[i + 1]]].max() if Ab.indptr[i + 1] > Ab.indptr[i] else x[i] for i in range(n)]))
def nbmin(x): return np.minimum(x, np.asarray([x[Ab.indices[Ab.indptr[i]:Ab.indptr[i + 1]]].min() if Ab.indptr[i + 1] > Ab.indptr[i] else x[i] for i in range(n)]))
w0 = w.copy()
for _ in range(5): w = nbmax(w)
for _ in range(5): w = nbmin(w)
print('closing filled', int(((w > 0.5) & (w0 <= 0.5)).sum()))
for _ in range(3): w = 0.5 * w + 0.5 * (L @ w)
w = np.clip(w * 1.6 - 0.2, 0, 1)
hand = sum(Wg[:, i] for i, g in enumerate(groups) if 'Hand' in g or 'Finger' in g)
w *= np.clip(1 - hand * 2, 0, 1) * np.clip(1 - hm * 3, 0, 1)
for _ in range(2): w = 0.5 * w + 0.5 * (L @ w)
# 1) 옷 덮인 곳은 Rocketbox F08 몸 표면(옷 입은 모양이라 매끈함) 쪽으로 당김: 변위를 이웃끼리 섞어 큰 모양은 MH 그대로
import trimesh
sys.path.insert(0, '/home/user/dz/tools'); from f08 import load
F8 = load(); P8 = F8['P'].astype(float); t8 = np.arange(len(P8)).reshape(-1, 3); tm = F8['mat'][t8[:, 0]]
bm = trimesh.Trimesh(P8, t8[tm == 0], process=False)
def vnorm(V):
    T2 = np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]]); fn = np.cross(V[T2[:, 1]] - V[T2[:, 0]], V[T2[:, 2]] - V[T2[:, 0]]); N = np.zeros_like(V)
    for k in range(3): np.add.at(N, T2[:, k], fn)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
sel = np.where(w > 0.02)[0]
cp, dist, tid = trimesh.proximity.closest_point(bm, V[sel])
ok = np.clip((np.einsum('ij,ij->i', vnorm(V)[sel], bm.face_normals[tid]) - 0.3) / 0.4, 0, 1) * np.clip(float(__import__('os').environ.get('PULLD', '1.5')) - dist / 3, 0, 1)
Dp = np.zeros_like(V); Dp[sel] = (cp - V[sel]) * ok[:, None]; wo = np.zeros(n); wo[sel] = ok
for _ in range(int(sys.argv[4]) if len(sys.argv) > 4 else 3): Dp = 0.5 * Dp + 0.5 * (L @ Dp); wo = 0.5 * wo + 0.5 * (L @ wo)
Dp = Dp / np.maximum(wo, 0.05)[:, None] * np.clip(wo / 0.05, 0, 1)[:, None]
V += Dp * w[:, None]
print('pulled to F08 clothes', len(sel), 'mean dist', dist.mean().round(2))
# 2) 남은 잔굴곡을 부피를 지키며 평활
for _ in range(IT):
    V += 0.6 * w[:, None] * (L @ V - V)
    V -= 0.63 * w[:, None] * (L @ V - V)
# 3) 몸통 앞(옷 덮인 곳): 많이 편 면 S 위의 높이(법선 방향)만 이웃끼리 섞어서, 큰 볼륨은 두고 작은 끝(가슴 끝 등)을 둥글게
spine = sum(Wg[:, i] for i, g in enumerate(groups) if g.startswith('Spine') or 'Clavicle' in g)
wc = w * np.clip(spine * 2, 0, 1)
for _ in range(4): wc = 0.5 * wc + 0.5 * (L @ wc)
# 몸통 앞은 F08(옷 입은 몸) 표면에 거의 붙임: 옷 입은 가슴 모양(넓고 둥긂)이 되게
SNAP = float(__import__('os').environ.get('SNAP', '0.8'))
ss = np.where(wc > 0.02)[0]
cps, _, _ = trimesh.proximity.closest_point(bm, V[ss])
V[ss] += (cps - V[ss]) * (wc[ss] * SNAP)[:, None]
S = V.copy()
for _ in range(int(__import__('os').environ.get('HS', '40'))): S += 0.5 * (L @ S - S)
NS = vnorm(S); h = ((V - S) * NS).sum(1)
for _ in range(int(__import__('os').environ.get('HH', '40'))): h = 0.5 * h + 0.5 * (L @ h)
V = V + wc[:, None] * (S + h[:, None] * NS - V)
print('chest smooth verts', int((wc > 0.5).sum()))
# 4) 가슴 끝(MH 맨몸의 꼭지: 아주 작은 면이 촘촘히 모인 곳)을 찾아 반지름 2cm 안을 막처럼 평평하게 (둘레는 고정, 이웃 평균으로 여러 번)
inbv = np.zeros(n, bool); inbv[np.unique(Q)] = True
Eg = np.concatenate([Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 3]], Q[:, [3, 0]]])
el = np.linalg.norm(V[Eg[:, 0]] - V[Eg[:, 1]], axis=1); sl = np.zeros(n); cl = np.zeros(n)
np.add.at(sl, Eg[:, 0], el); np.add.at(sl, Eg[:, 1], el); np.add.at(cl, Eg[:, 0], 1); np.add.at(cl, Eg[:, 1], 1); ml = sl / np.maximum(cl, 1)
for sx in (1, -1):
    cand = np.where(inbv & (V[:, 1] > 116) & (V[:, 1] < 136) & (V[:, 0] * sx > 4) & (V[:, 0] * sx < 15) & (V[:, 2] > 3))[0]
    if not len(cand): continue
    i0 = cand[np.argmin(ml[cand])]
    if ml[i0] > 0.5 * np.median(ml[cand]) or w[i0] < 0.5: continue   # 옷이 안 덮었거나 촘촘한 곳이 없으면 그대로
    rr = np.linalg.norm(V - V[i0], axis=1); tw = np.clip((4.0 - rr) / 2.5, 0, 1) ** 1.5 * inbv
    for _ in range(300): V += tw[:, None] * 0.5 * (L @ V - V)
    print('tip', sx, 'at', V[i0].round(1), 'verts', int((tw > 0).sum()))
for _ in range(6):   # 이음새 부드럽게
    V += 0.5 * (wc * 0.6)[:, None] * (L @ V - V); V -= 0.52 * (wc * 0.6)[:, None] * (L @ V - V)
mv = np.linalg.norm(V - d['V'], axis=1)
print('dressed verts', int((w > 0.5).sum()), 'mean move', mv[w > 0.5].mean().round(3), 'max', mv.max().round(2))
d['V'] = V; np.savez(dst, **d)
