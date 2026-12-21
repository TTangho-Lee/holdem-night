# 몸을 머리(얼굴·두피, 자기 텍스처)와 몸(목 아래, 손·발 포함)으로 나눔. UV 섬 기준
import numpy as np, scipy.sparse as sp
from scipy.sparse.csgraph import connected_components
import mhbody
def islands():
    t = mhbody.topology(); TT, VT = t['TT'], t['VT']
    n = len(VT); E = np.concatenate([TT[:, [0, 1]], TT[:, [1, 2]], TT[:, [2, 0]]])
    _, lab = connected_components(sp.coo_matrix((np.ones(len(E)), (E[:, 0], E[:, 1])), shape=(n, n)), directed=False)
    return lab[TT[:, 0]]
def split():
    """→ head_tris (bool), body_tris, head UV 바꾸는 함수"""
    t = mhbody.topology(); TT, VT = t['TT'], t['VT']
    tl = islands(); ids, cnt = np.unique(tl, return_counts=True)
    # 머리 섬: 가장 큰 두 섬 중 uv x 가 오른쪽(>0.6)인 것
    big = ids[np.argsort(-cnt)[:2]]
    hid = [i for i in big if VT[TT[tl == i]].reshape(-1, 2)[:, 0].mean() > 0.6][0]
    head = tl == hid
    uv = VT[TT[head]].reshape(-1, 2); lo, hi = uv.min(0) - 0.004, uv.max(0) + 0.004
    remap = lambda u: (u - lo) / (hi - lo)
    return head, ~head, remap
