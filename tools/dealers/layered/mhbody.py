# MakeHuman 몸(CC0)을 F08 뼈에 맞춘 것: 삼각형·UV·뼈 가중치 (딜러 공통), 딜러별 모양은 V 만 바꿈
import sys, os, json, numpy as np
sys.path.insert(0, '/home/user/rt'); sys.path.insert(0, '/home/user/dz/tools'); sys.path.insert(0, '/home/user/ly')
from mhlib import load_obj
COMMON = '/home/user/ly/common'; os.makedirs(COMMON, exist_ok=True)

def topology():
    f = COMMON + '/topo.npz'
    if os.path.exists(f):
        d = np.load(f); return {k: d[k] for k in d.files}
    V0, VT, FA, FT, G = load_obj()
    body = [k for k, g in enumerate(G) if g == 'body']
    Q = np.array([FA[k] for k in body]); QT = np.array([FT[k] for k in body])
    T = np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]]); TT = np.concatenate([QT[:, [0, 1, 2]], QT[:, [0, 2, 3]]])
    bv = np.unique(Q)
    out = dict(T=T, TT=TT, VT=np.array(VT), Q=Q, bv=bv)
    np.savez(f, **out); return out

def weights():
    """MH 그룹 가중치 → F08 뼈, 얼굴은 F08 머리 가중치(입·눈꺼풀·눈썹 뼈)를 가까운 점으로. F08 얼굴 점 기준 모양(fit2_f08)에서 계산"""
    f = COMMON + '/weights.npz'
    if os.path.exists(f):
        d = np.load(f); return d['si'], d['sw'], list(d['names'])
    import trimesh
    from f08 import load; from f8filt import inner
    d = np.load('/home/user/rt/fit2_f08.npz'); V = d['V']; Wg = d['Wg']; groups = list(d['groups']); hm = d['hmask']
    F8 = load(); names = [b['name'] for b in F8['bones']]; nb = len(names)
    Wb = np.zeros((len(V), nb))
    for i, g in enumerate(groups): Wb[:, names.index('Bip01_' + g)] += Wg[:, i]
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
    order = np.argsort(-Wb, 1)[:, :4]; ww = np.take_along_axis(Wb, order, 1); ww /= np.maximum(ww.sum(1, keepdims=True), 1e-9)
    np.savez(f, si=order.astype(np.uint16), sw=ww.astype(np.float32), names=np.array(names))
    return order.astype(np.uint16), ww.astype(np.float32), names

def write_part(out_dir, name, P, I, UV, si, sw, N=None, extra=None):
    """게임용 부위 파일: <name>.bin (pos nrm uv sw si ind) + 레이아웃 (dict 로 돌려줌)"""
    import gl
    if N is None: N = gl.vnormals(P, I)
    parts = [('pos', P.astype(np.float32)), ('nrm', N.astype(np.float32)), ('uv', UV.astype(np.float32)), ('sw', sw.astype(np.float32)), ('si', si.astype(np.uint16)), ('ind', I.astype(np.uint32).ravel())]
    if extra:
        for k, a in extra: parts.append((k, a))
    lay = {}; buf = b''
    for k, a in parts:
        b = np.ascontiguousarray(a).tobytes(); lay[k] = [len(buf), len(b)]; buf += b; buf += b'\0' * ((-len(buf)) % 4)
    os.makedirs(out_dir, exist_ok=True)
    open(f'{out_dir}/{name}.bin', 'wb').write(buf)
    return {'bin': f'{name}.bin', 'count': len(P), 'tris': len(I), 'layout': lay}

def split_uv(V, T, TT, VT, keepT=None):
    """UV 이음새에서 점을 나눔 → (점 원래 번호, uv, 새 삼각형)"""
    if keepT is not None: T, TT = T[keepT], TT[keepT]
    key = T.ravel().astype(np.int64) * 100000 + TT.ravel(); _, first, inv = np.unique(key, return_index=True, return_inverse=True)
    vi = T.ravel()[first]; ui = TT.ravel()[first]
    return vi, VT[ui], inv.reshape(-1, 3)
