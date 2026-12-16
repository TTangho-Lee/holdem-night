# Catmull-Clark on a quad mesh, attributes smoothed like positions; face-varying UVs interpolated linearly
import numpy as np
def cc(P, Q, UVc):
    # P: (n,d) per-vertex attributes (pos + extra); Q: (m,4) quads; UVc: (m,4,2) corner uvs
    n, m = len(P), len(Q)
    e = np.sort(np.stack([Q, np.roll(Q, -1, 1)], 2).reshape(-1, 2), 1)
    ek, einv = np.unique(e[:, 0] * n + e[:, 1], return_inverse=True)
    E = np.stack([ek // n, ek % n], 1); nE = len(E)
    fe = einv.reshape(m, 4)  # edge id for edge (i, i+1)
    ecount = np.bincount(einv, minlength=nE)
    fp = P[Q].mean(1)
    efsum = np.zeros((nE, P.shape[1])); np.add.at(efsum, einv, np.repeat(fp, 4, 0))
    mid = (P[E[:, 0]] + P[E[:, 1]]) / 2
    bnd = ecount == 1
    ep = np.where(bnd[:, None], mid, (P[E[:, 0]] + P[E[:, 1]] + efsum / np.maximum(ecount, 1)[:, None]) / 4)
    # vertex points
    val = np.bincount(E.ravel(), minlength=n).astype(float)
    Fs = np.zeros_like(P); Fc = np.zeros(n); np.add.at(Fs, Q.ravel(), np.repeat(fp, 4, 0)); np.add.at(Fc, Q.ravel(), 1)
    Rs = np.zeros_like(P); np.add.at(Rs, E[:, 0], mid); np.add.at(Rs, E[:, 1], mid)
    vb = np.zeros(n, bool); vb[E[bnd].ravel()] = True
    nn = val[:, None]
    vp = (Fs / np.maximum(Fc, 1)[:, None] + 2 * Rs / np.maximum(val, 1)[:, None] + (nn - 3) * P) / np.maximum(nn, 1)
    # boundary verts: 3/4 P + 1/8 (two boundary neighbours)
    Bs = np.zeros_like(P); Bc = np.zeros(n); be = E[bnd]
    np.add.at(Bs, be[:, 0], P[be[:, 1]]); np.add.at(Bs, be[:, 1], P[be[:, 0]]); np.add.at(Bc, be.ravel(), 1)
    vbm = vb & (Bc == 2)
    vp[vbm] = 0.75 * P[vbm] + Bs[vbm] / 8
    vp[vb & (Bc != 2)] = P[vb & (Bc != 2)]
    NP = np.concatenate([vp, ep, fp])
    vi = lambda i: i; ei = lambda i: n + i; fi = lambda i: n + nE + i
    newQ = []; newUV = []
    for k in range(4):
        a = Q[:, k]; eab = fe[:, k]; eprev = fe[:, (k - 1) % 4]
        newQ.append(np.stack([vi(a), ei(eab), fi(np.arange(m)), ei(eprev)], 1))
        ua = UVc[:, k]; uab = (UVc[:, k] + UVc[:, (k + 1) % 4]) / 2; uf = UVc.mean(1); upr = (UVc[:, k] + UVc[:, (k - 1) % 4]) / 2
        newUV.append(np.stack([ua, uab, uf, upr], 1))
    return NP, np.concatenate(newQ), np.concatenate(newUV)
