# 딜러 공통 도우미: 목 조정(게임 dealer.json neck 과 같게), 라플라시안, 머리 가중치
import json, numpy as np, scipy.sparse as sp
from rig import Rig
_R = None
def rig():
    global _R
    if _R is None: _R = Rig()
    return _R
def head_weight(si, sw, names):
    R = rig(); under = set()
    for nm in R.names:
        p = nm
        while p:
            if p == 'Bip01_Head': under.add(nm); break
            p = R.parent[p]
    hb = np.array([nm in under for nm in names], float)
    return (sw * hb[si.astype(int)]).sum(1)
def neck(n):
    try: j = json.load(open(f'/home/user/ly/d{n}/neck.json')); return j['k'], j.get('s', 1.0)
    except FileNotFoundError: return 1.0, 1.0
def neck_adjust(P, wh, k, s, inverse=False):
    """게임: 머리뼈 위치(목뼈 기준) × k, 머리뼈 기준 크기 s. 머리 가중치 wh 만큼 옮김 (inverse=True 면 되돌림)"""
    R = rig(); Jh = R.bind['Bip01_Head'][:3, 3]; Jn = R.bind['Bip01_Neck'][:3, 3]; J2 = Jn + k * (Jh - Jn)
    w = wh[:, None]
    if not inverse: return P + w * ((J2 + s * (P - Jh)) - P)
    return (P - w * (J2 - s * Jh)) / (1 - w + w * s)
def laplacian(T, n):
    E = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); E = np.concatenate([E, E[:, ::-1]])
    A = sp.coo_matrix((np.ones(len(E)), (E[:, 0], E[:, 1])), shape=(n, n)).tocsr(); A.data[:] = 1
    deg = np.asarray(A.sum(1)).ravel()
    return sp.diags(np.where(deg > 0, 1.0, 0.0)) - sp.diags(1 / np.maximum(deg, 1)) @ A, A
def lap_edit(V0, T, free, C, tgt, wl=1.0, wc=1.0, wr=0.02):
    """free 점만 움직여 ||L V - L V0||² wl + ||C V - tgt||² wc 최소"""
    import scipy.sparse.linalg as spl
    n = len(V0); L, _ = laplacian(T, n); delta = L @ V0
    fi = np.where(free)[0]; fx = np.where(~free)[0]
    Lf, Lx = L[:, fi], L[:, fx]; Cf, Cx = C[:, fi], C[:, fx]
    M = (wl * (Lf.T @ Lf) + wc * (Cf.T @ Cf) + wr * sp.eye(len(fi))).tocsc(); solve = spl.factorized(M); V = V0.copy()
    for k in range(3):
        V[fi, k] = solve(wl * (Lf.T @ (delta[:, k] - Lx @ V0[fx, k])) + wc * (Cf.T @ (tgt[:, k] - Cx @ V0[fx, k])) + wr * V0[fi, k])
    return V
