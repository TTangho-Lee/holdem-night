# 윗눈꺼풀 내리기: 사진 점 그대로면 눈을 크게 뜬 것처럼 보여서(눈알 위 흰자가 보임) 윗눈꺼풀을 아랫눈꺼풀 쪽으로 K 만큼 내림.
# 눈꺼풀 끝이 눈알 속으로 들어가지 않게 눈알(F08 눈알 구) 바깥으로 밀어 냄. 텍스처는 점과 같이 움직이므로 그대로.
# python3 lid.py <in npz> <out npz> [K 0.25]
import sys; sys.path.insert(0, '/home/user/rt'); sys.path.insert(0, '/home/user/dz/tools')
import numpy as np
from scipy.interpolate import RBFInterpolator
from scipy.spatial import cKDTree
from f08 import load
src, dst = sys.argv[1:3]; K = float(sys.argv[3]) if len(sys.argv) > 3 else 0.25
d = dict(np.load(src)); V = d['V'].copy()
LM = np.load('/home/user/rt/fit1w_ph.npz')['LMf']   # 사진 모양의 얼굴 점 (lmwarp 목표)
UP = [[246, 161, 160, 159, 158, 157, 173], [466, 388, 387, 386, 385, 384, 398]]
DN = [[7, 163, 144, 145, 153, 154, 155], [249, 390, 373, 374, 380, 381, 382]]
FIX = [33, 133, 263, 362, 70, 63, 105, 66, 107, 336, 296, 334, 293, 300, 6, 197, 168, 50, 280, 101, 330, 123, 352, 46, 53, 52, 65, 55, 276, 283, 282, 295, 285]
P, D = [], []
for u, dn in zip(UP, DN):
    for a, b in zip(u, dn):
        # 가운데일수록 많이 (눈꼬리·눈머리 쪽은 적게)
        P.append(LM[a]); D.append((LM[b] - LM[a]) * K)
P = np.array(P); D = np.array(D)
mid = np.array([np.sin(np.pi * (i % 7 + 1) / 8) for i in range(len(P))]); D *= mid[:, None]
P = np.concatenate([P, LM[FIX], LM[DN[0] + DN[1]]]); D = np.concatenate([D, np.zeros((len(FIX) + 14, 3))])
ok = ~np.isnan(P).any(1)
rbf = RBFInterpolator(P[ok], D[ok], kernel='thin_plate_spline', smoothing=0.01)
eyeC = [LM[UP[0] + DN[0]].mean(0), LM[UP[1] + DN[1]].mean(0)]
dist = np.min([np.linalg.norm(V - c, axis=1) for c in eyeC], 0)
wv = np.clip((2.4 - dist) / 0.8, 0, 1)
sel = wv > 0
V[sel] += rbf(V[sel]) * wv[sel, None]
# 눈알 구 (F08 눈알 점) 바깥으로
F8 = load(); names = [b['name'] for b in F8['bones']]; si, sw = F8['si'], F8['sw']; Pf = F8['P'].astype(float)
for bn in ('Bip01_LEye', 'Bip01_REye'):
    ev = Pf[(si[:, 0] == names.index(bn)) & (sw[:, 0] > 0.9)]
    A_ = np.c_[2 * ev, np.ones(len(ev))]; sol = np.linalg.lstsq(A_, (ev ** 2).sum(1), rcond=None)[0]  # 구 맞추기
    c = sol[:3]; r = np.sqrt(sol[3] + (c ** 2).sum())
    q = V - c; ln = np.linalg.norm(q, axis=1); l0 = np.linalg.norm(d['V'] - c, axis=1)
    m = (np.linalg.norm(V - d['V'], axis=1) > 0.005) & (ln < l0) & (l0 < r + 0.6)
    V[m] = c + q[m] / ln[m, None] * l0[m, None]   # 눈알 둘레를 따라 미끄러지게 (중심까지 거리는 원래대로)
    print(bn, 'r', r.round(2), 'pushed', int(m.sum()))
print('lid verts moved', int((np.linalg.norm(V - d['V'], axis=1) > 0.01).sum()), 'max', np.linalg.norm(V - d['V'], axis=1).max().round(3))
d['V'] = V; np.savez(dst, **d)
