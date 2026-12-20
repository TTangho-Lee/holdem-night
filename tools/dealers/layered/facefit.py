# 얼굴 모양을 사진 얼굴 점에 맞춤: 라플라시안 편집 (표면 굴곡은 지키고 얼굴 점만 목표로, 목 밑은 고정) → 이음 자국 없이 머리 전체가 부드럽게 따라감
# python3 facefit.py <n>   (face_geo.sh 가 만든 d<n>/fit1w.npz 의 LMf 목표 사용) → d<n>/head.npz (V)
import sys, numpy as np, scipy.sparse as sp, scipy.sparse.linalg as spl, trimesh
sys.path.insert(0, '/home/user/ly')
import mhbody
n = int(sys.argv[1]); D = f'/home/user/ly/d{n}'
t = mhbody.topology(); T = t['T']; bv = t['bv']
f1 = np.load('/home/user/rt/fit1.npz'); V0 = f1['V'].copy(); Wg = f1['Wg']; groups = list(f1['groups'])
w = np.load(f'{D}/fit1w.npz'); Pm = w['LMm']; Pf = w['LMf']; use = w['use'].copy()
NV = len(V0)
# 머리 영역: 머리·목 뼈 가중치
hw = Wg[:, groups.index('Head')] + Wg[:, groups.index('Neck')]
inb = np.zeros(NV, bool); inb[bv] = True
free = inb & (hw > 0.02) & (V0[:, 1] > 135)
# 얼굴 점 → 삼각형 위 무게
mesh = trimesh.Trimesh(V0, T, process=False)
ok = use & ~np.isnan(Pm).any(1) & ~np.isnan(Pf).any(1)
ok &= ~((Pf[:, 2] - Pm[:, 2] > 1.5) & (np.linalg.norm(Pf - Pm, axis=1) > 2.0))  # 눈·입 구멍 너머 안쪽에 맞은 점은 뺌
ok[468:] = False
# 눈·입 구멍 테두리(머리 UV 섬과 눈구멍·입안 섬이 만나는 점들)를 사진 눈·입 윤곽에 맞춤
import parts as _parts
tl = _parts.islands(); hv_ = set(T[tl == 0].ravel())
REYE = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]
LEYE = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466]
UPIN = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308]; LOIN = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308]
def poly_at_angle(Q, c, ang):  # 닫힌 다각형 Q(앞에서 본 x,y)를 c 에서 ang 방향으로 쏜 반직선과 만나는 점
    out = []
    for a in ang:
        d = np.array([np.cos(a), np.sin(a)]); best = None
        for i in range(len(Q)):
            p, q = Q[i, :2] - c, Q[(i + 1) % len(Q), :2] - c; e = q - p
            M_ = np.array([[d[0], -e[0]], [d[1], -e[1]]])
            if abs(np.linalg.det(M_)) < 1e-9: continue
            r, s_ = np.linalg.solve(M_, p)
            if r > 0 and -1e-6 <= s_ <= 1 + 1e-6: best = Q[i] + s_ * (Q[(i + 1) % len(Q)] - Q[i]); break
        out.append(best if best is not None else Q[np.argmin(np.abs(np.arctan2(Q[:, 1] - c[1], Q[:, 0] - c[0]) - a))])
    return np.array(out)
rim_v, rim_t = [], []
for isl, ids_ in ((3, None), (6, None)):
    rim = np.array(sorted(hv_ & set(T[tl == isl].ravel())))
    side = np.sign(V0[rim, 0].mean())
    Q = Pf[LEYE if side > 0 else REYE]
    c = Q[:, :2].mean(0); cm = V0[rim, :2].mean(0)
    ang = np.arctan2(V0[rim, 1] - cm[1], V0[rim, 0] - cm[0])
    tg = poly_at_angle(Q, c, ang)
    rim_v += list(rim); rim_t += list(tg)
rim = np.array(sorted(hv_ & set(T[tl == 1].ravel())))
cm = V0[rim, :2].mean(0); xs = V0[rim, 0]; x0, x1 = xs.min(), xs.max()
U_, L_ = Pf[UPIN], Pf[LOIN]
for v_ in rim:
    f_ = (V0[v_, 0] - x0) / (x1 - x0); Qd = U_ if V0[v_, 1] >= cm[1] else L_
    xq = Qd[0, 0] + f_ * (Qd[-1, 0] - Qd[0, 0]); o = np.argsort(Qd[:, 0])
    tg = np.array([np.interp(xq, Qd[o, 0], Qd[o, k]) for k in range(3)])
    rim_v.append(v_); rim_t.append(tg)
rim_i = None
print('landmarks', ok.sum(), 'rim', len(rim_v))
for k_ in [i for i in REYE + LEYE + UPIN + LOIN]: ok[k_] = False
cp, dist, tid = trimesh.proximity.closest_point(mesh, Pm[ok])
bc = trimesh.triangles.points_to_barycentric(V0[T[tid]], cp)
rows = np.repeat(np.arange(ok.sum()), 3); cols = T[tid].ravel()
C = sp.coo_matrix((bc.ravel(), (rows, cols)), shape=(ok.sum(), NV)).tocsr()
tgt = Pf[ok]
if rim_v:
    R_ = sp.coo_matrix((np.ones(len(rim_v)), (np.arange(len(rim_v)), rim_v)), shape=(len(rim_v), NV)).tocsr()
    C = sp.vstack([C, 3 * R_]).tocsr(); tgt = np.concatenate([tgt, 3 * np.array(rim_t)])
# 라플라시안 (균일 가중, 머리 점만 미지수)
E = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); E = np.concatenate([E, E[:, ::-1]])
A = sp.coo_matrix((np.ones(len(E)), (E[:, 0], E[:, 1])), shape=(NV, NV)).tocsr(); A.data[:] = 1
deg = np.asarray(A.sum(1)).ravel(); L = sp.diags(np.where(deg > 0, 1.0, 0.0)) - sp.diags(1 / np.maximum(deg, 1)) @ A
delta = L @ V0
fi = np.where(free)[0]; fx = np.where(~free)[0]
WL, WC = 1.0, float(sys.argv[2]) if len(sys.argv) > 2 else 0.5
# 최소화: WL||L V - delta||² + WC||C V - tgt||², V[fx] 고정
Lf, Lx = L[:, fi], L[:, fx]; Cf, Cx = C[:, fi], C[:, fx]
Vn = V0.copy()
M = (WL * (Lf.T @ Lf) + WC * (Cf.T @ Cf)).tocsc()
solve = spl.factorized(M)
for k in range(3):
    rhs = WL * (Lf.T @ (delta[:, k] - Lx @ V0[fx, k])) + WC * (Cf.T @ (tgt[:, k] - Cx @ V0[fx, k]))
    Vn[fi, k] = solve(rhs)
err = np.linalg.norm(C @ Vn - tgt, axis=1)
print('landmark err cm mean %.2f max %.2f' % (err.mean(), err.max()), 'moved max %.2f' % np.linalg.norm(Vn - V0, axis=1).max())
np.savez(f'{D}/head.npz', V=Vn)
