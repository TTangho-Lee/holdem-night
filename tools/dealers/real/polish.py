# 실사풍 몸 마무리 (얼굴 묶음 real/ 후처리, mat.py 다음): Gemini 1회차 의견 반영
#  모양: 겉옷·티셔츠(DRAPE)는 가슴 끝에서 아래로 천이 떨어지게 가슴 밑을 채움 / 위팔 가늘게 / 옷 칸을 법선 방향으로 2mm 띄워 피부와 단차
#  색: 옷 바로 옆 피부에 옅은 그림자(AO) / 얼굴 피부색을 목·가슴 피부색에 맞춤, 얼굴에 박힌 어두운 그늘을 조금 밝힘 / 입술 채도
#      아주 어두운 옷(검정)은 바닥 밝기를 올려 조명 아래 덩어리로 안 뭉개지게 / 눈알에 작은 반사점
#  옷감 지도(mat.png): 눈알은 매끈하게(R 0.12 → 게임 셰이더가 투명 코팅을 얹음), 입술 조금 더 매끈
#  치마(dealer.json skirt): SKIRT_TOP 이 있으면 치마 윗단을 그 높이로 올리고 고리 크기를 몸 단면에 맞춤 (한복 가슴 밑 치마)
# 사용: polish.py <n> <real 폴더> <dealer.json> [치마·모자 원본 텍스처 폴더]   값은 아래 CFG·환경 변수
import sys, os, json, numpy as np, cv2
from scipy.spatial import cKDTree
from scipy.ndimage import distance_transform_edt
n, rd, djp = sys.argv[1:4]; shelldir = sys.argv[4] if len(sys.argv) > 4 else None
E = lambda k, v: float(os.environ.get(k, v))
DRAPE = {'4', '5', '6', '9', '10'}             # 가슴 밑이 들어가면 안 되는 옷 (한복 저고리·재킷·코트·티셔츠)
SKIRT_TOP = {'4': 125.0}.get(n)                # 치마 윗단 높이 (cm)
TINT = {'8': (0.90, 0.92, 1.02)}.get(n)        # 옷 색 손질 (RGB 곱): 8번 새틴을 깊은 와인 레드로
ARM = E('ARM', -0.10)  # 위팔 둘레 줄이는 비율 (음수 = 굵게): 옆에서 팔이 가늘고 납작해 보여서 10% 굵게 (0.13 줄였을 땐 빨대 팔)
R = 2048
sst = lambda e0, e1, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - e0) / (e1 - e0), 0, 1))

j = json.load(open(rd + '/body.json')); buf = bytearray(open(rd + '/body.bin', 'rb').read())
def at(k, dt, w):
    o, nb = j['layout'][k]; return np.frombuffer(bytes(buf[o:o + nb]), dt).reshape(-1, w).copy()
P = at('pos', np.float32, 3).astype(float); N = at('nrm', np.float32, 3).astype(float); U = at('uv', np.float32, 2)
I = at('ind', np.uint32, 3); SW = at('sw', np.float32, 4); SI = at('si', np.uint16, 4); bones = j['bones']
def wsum(pred):
    m = np.array([pred(b) for b in bones], float); return (SW * m[SI]).sum(1)
arm = wsum(lambda b: any(k in b for k in ('UpperArm', 'Forearm', 'Hand', 'Finger')))
head = wsum(lambda b: b not in ('Bip01_Neck',) and (b == 'Bip01_Head' or not any(k in b for k in ('Spine', 'Pelvis', 'Clavicle', 'Arm', 'Thigh', 'Calf', 'Foot', 'Toe', 'Hand', 'Finger', 'Forearm'))))
neck = wsum(lambda b: b == 'Bip01_Neck')
eye = {s: (wsum(lambda b, s=s: b == f'Bip01_{s}EyeBlinkTop'), wsum(lambda b, s=s: b == f'Bip01_{s}EyeBlinkBottom')) for s in 'LR'}  # 눈알 메시는 없음: 눈꺼풀 뼈 점 사이가 눈
hands = wsum(lambda b: 'Hand' in b or 'Finger' in b)
skin = cv2.imread(rd + '/skin.jpg'); assert skin.shape[0] == R
matp = cv2.imread(rd + '/mat.png'); fab = cv2.resize(matp, (R, R), interpolation=cv2.INTER_LINEAR)[:, :, ::-1].astype(np.float32) / 255
C = np.load(rd + '/clothlb.npz'); LB, names = C['lb'], [str(x) for x in C['names']]
SK = names.index('skin')

# 같은 자리 점(텍스처 이음새) 묶음
key = np.round(P * 100).astype(np.int64); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel(); G = inv.max() + 1
def grp_max(v): g = np.full(G, -np.inf); np.maximum.at(g, inv, v); return g[inv]
vfab = fab[np.clip(((1 - U[:, 1]) * R).astype(int), 0, R - 1), np.clip((U[:, 0] * R).astype(int), 0, R - 1)]
cloth_v = grp_max(np.clip((vfab[:, 2] - 0.05) / 0.4, 0, 1) * (1 - sst(0.2, 0.5, head)) * (1 - sst(0.2, 0.6, hands)))

D = np.zeros_like(P)
x, y, z = P[:, 0], P[:, 1], P[:, 2]
# 1) 가슴 밑 채우기 (천이 가슴 끝에서 아래로 떨어짐)
if n in DRAPE:
    F = sst(-1.0, 3.0, z) * (1 - sst(0.05, 0.3, arm)) * (1 - sst(0.05, 0.3, head)) * sst(-16.5, -12.0, -np.abs(x))
    sel = np.where((F > 0) & (y > 92) & (y < 136))[0]
    top = np.where((F > 0.5) & (y > 119) & (y < 134))[0]
    xs = np.arange(-16, 16.5, 0.5); ya = np.zeros(len(xs)); za = np.full(len(xs), -99.0)
    for i, xb in enumerate(xs):
        c = top[np.abs(x[top] - xb) < 0.6]
        if len(c): k = c[np.argmax(z[c])]; ya[i], za[i] = y[k], z[k]
    ok = za > -99; ya = np.interp(xs, xs[ok], ya[ok]); za = np.interp(xs, xs[ok], za[ok])
    # 가슴 사이는 천이 걸쳐 건너감: ±5cm 안 최댓값에서 조금 뺀 값
    zb = np.array([za[np.abs(xs - xb) <= 5].max() for xb in xs]); zb = np.maximum(za, zb - 0.6 - 0.04 * np.abs(xs))
    yb = np.array([ya[np.abs(xs - xb) <= 5][np.argmax(za[np.abs(xs - xb) <= 5])] for xb in xs])
    Za, Ya = np.interp(x[sel], xs, zb), np.interp(x[sel], xs, yb)
    slope = E('DRAPE_SLOPE', 0.10)
    zt = Za - slope * (Ya - y[sel])
    low = sst(Ya - 30, Ya - 22, y[sel]) * (y[sel] < Ya + 0.5)
    _sk = json.load(open(djp)).get('skirt'); skt = SKIRT_TOP or (_sk[0][0] if _sk else None)
    if skt: low = low * sst(skt - 2.0, skt + 1.0, y[sel])  # 치마 안(윗단 아래)은 그대로: 치마를 뚫지 않게
    mid = np.where(y[sel] < Ya, 1.0, 1 - sst(Ya, Ya + 4, y[sel]))  # 가슴 끝 위(가슴 사이 윗부분)도 조금
    dz = np.clip(zt - z[sel], 0, E('DRAPE_MAX', 2.6)) * low * mid * F[sel]
    # 3D 가까운 점끼리 고르게 (주름·턱 없이)
    tr = cKDTree(P[sel]); dd = dz.copy()
    for _ in range(2):
        nb = tr.query_ball_point(P[sel], 1.6); dd = np.array([dd[b].mean() for b in nb])
    D[sel, 2] += np.maximum(dd, 0)
    print('가슴 밑 채움', int((dd > 0.05).sum()), '점, 최대', round(float(dd.max()), 2), 'cm')
# 2) 위팔 굵기 고르게: 어깨에서 팔꿈치까지 같은 굵기(어깨 쪽 위팔 둘레 기준)로 맞추고, 팔뚝은 팔꿈치에서 그 굵기로 시작해 손목 쪽 원래 굵기로 줄어듦
#    (예전 ARM 은 ARM>0 일 때만 돌아서 굵게 하는 설정이 먹지 않았음)
AFIT = E('AFIT', 1.0)  # 0 = 끔, 1 = 어깨 쪽 둘레 그대로 팔꿈치까지
def ring_r(Q, idx, c, d):  # 축 위치 t 마다 둘레 반지름(중앙값)
    rel = Q[idx] - c; t = rel @ d; r = np.linalg.norm(rel - np.outer(t, d), axis=1); return t, r
if AFIT > 0:
    for s in 'LR':
        wU = wsum(lambda b, s=s: b == f'Bip01_{s}_UpperArm'); wF = wsum(lambda b, s=s: b == f'Bip01_{s}_Forearm')
        cU, cF = np.where(wU > 0.85)[0], np.where(wF > 0.85)[0]
        if len(cU) < 20 or len(cF) < 20: continue
        def axis(core, toward):
            c = P[core].mean(0); _, _, vt = np.linalg.svd(P[core] - c); d = vt[0]
            return c, (d if (toward - c) @ d > 0 else -d)
        cU_, dU = axis(cU, P[cF].mean(0)); cF_, dF = axis(cF, P[cF].mean(0) + (P[cF].mean(0) - cU_))
        tU, rU = ring_r(P, cU, cU_, dU); tF, rF = ring_r(P, cF, cF_, dF)
        u0, u1 = np.percentile(tU, 3), np.percentile(tU, 97); f0, f1 = np.percentile(tF, 3), np.percentile(tF, 97)
        # 어깨→팔꿈치→손목 꺾은선 하나로 팔 전체를 이어서 다룸 (뼈 두 개를 따로 하면 팔꿈치에 이음 턱이 생김)
        A_ = cU_ + dU * u0; C_ = cF_ + dF * f1; B_ = 0.5 * ((cU_ + dU * u1) + (cF_ + dF * f0))
        Lab, Lbc = np.linalg.norm(B_ - A_), np.linalg.norm(C_ - B_)
        arm_ = np.where((wU + wF) > 0.02)[0]
        def proj(Q):
            out_s = np.zeros(len(Q)); out_r = np.zeros_like(Q); best = np.full(len(Q), np.inf)
            for X0, X1, s0 in ((A_, B_, 0.0), (B_, C_, Lab)):
                dv = X1 - X0; L_ = np.linalg.norm(dv); dv = dv / L_
                tt = np.clip((Q - X0) @ dv, -3.0, L_ + 3.0); foot = X0 + np.outer(tt, dv); rv = Q - foot; dist = np.linalg.norm(rv, axis=1)
                take = dist < best; best[take] = dist[take]; out_s[take] = s0 + tt[take]; out_r[take] = rv[take]
            return out_s, out_r
        sv, rv = proj(P[arm_]); rr = np.linalg.norm(rv, axis=1)
        # 앞에서 본 팔 너비(어깨~팔꿈치)를 ARMW cm 이상으로 고르게: 어깨 쪽(삼각근)이 더 넓으면 그대로 두고 이어지게
        ARMW = E('ARMW', 7.6) * AFIT
        dAB = (B_ - A_) / Lab; d2 = dAB[:2] / np.linalg.norm(dAB[:2]); perp = np.array([-d2[1], d2[0], 0.0])
        allv = np.where(np.linalg.norm(P - A_, axis=1) < Lab + Lbc + 12)[0]
        sA, rA = proj(P[allv]); near = (np.linalg.norm(rA, axis=1) < 6.5) & ((wU[allv] + wF[allv]) > 0.35)  # 겨드랑이·몸통 점은 빼고 팔 점만으로 너비를 잼
        Ltot = Lab + Lbc; e = np.arange(-6.0, Ltot + 1.0, 1.0); m_ = 0.5 * (e[1:] + e[:-1]); Wd = np.full(len(m_), np.nan)
        for i in range(len(m_)):
            sel_ = near & (sA >= e[i] - 1.0) & (sA < e[i + 1] + 1.0)  # 앞뒤 1cm 더 넓게 (점 고리 사이 빈 곳이 없게)
            if sel_.sum() >= 4: q_ = rA[sel_] @ perp; Wd[i] = q_.max() - q_.min()
        ok_ = ~np.isnan(Wd); Wd = np.interp(m_, m_[ok_], Wd[ok_])
        Wd = np.convolve(np.pad(Wd, 2, mode='edge'), np.ones(5) / 5, mode='valid')  # 너비 곡선 매끈하게
        Wt = np.maximum(Wd, ARMW)
        q_ = np.clip((m_ - Lab) / 7.0, 0, 1); q_ = q_ * q_ * (3 - 2 * q_)  # 팔꿈치 지나 7cm 동안 원래 팔뚝 너비로
        Wt = Wt * (1 - q_) + Wd * q_; Wt = np.maximum(Wt, Wd)
        sc_ = Wt / np.maximum(Wd, 1e-3)  # (배율을 따로 흐리게 하면 어깨 쪽 1배가 번져 들어와 바로 아래가 잘록해짐)
        scale = np.clip(np.interp(sv, m_, sc_), 1.0, 1.8)
        scale = 1 + (scale - 1) * (1 - sst(0.1, 0.4, head[arm_]))
        D[arm_] += (sst(0.1, 0.5, wU[arm_] + wF[arm_]) * (scale - 1))[:, None] * rv  # 팔 뼈 가중치가 절반만 넘어도 다 움직임 (어깨 이음부가 덜 움직여 잘록해지지 않게)
        print('  앞에서 본 위팔 너비(cm) 원래', np.round(Wd[(m_ >= 0) & (m_ <= Lab)][::2], 1).tolist(), '→ 목표', ARMW)
        T_ = np.array([ARMW / 2]); G_ = np.array([[1.0]])
        Rt = ARMW / 2; r0f = lambda x: np.interp(x, m_, Wd / 2)
        vU = r0f(np.linspace(0, Lab, 8))
        print('위팔 고르게', s, '목표 반지름', round(float(Rt), 2), 'cm, 원래 위팔 둘레(어깨→팔꿈치)', np.round(vU, 2).tolist())
# 3) 옷 칸 2mm 띄움 (피부와 단차)
OFF = E('CLOTH_OFF', 0.0)  # 점을 띄우면 격자 따라 계단이 생겨서 0: 턱은 높이 지도(det.png)로
D += (OFF * cloth_v)[:, None] * N
P2 = P + D
moved = np.linalg.norm(D, axis=1) > 1e-4
# 법선: 옮긴 점과 이웃만, 원래 법선 + (새 면 법선 − 옛 면 법선)
def fnorm(Q):
    fn = np.cross(Q[I[:, 1]] - Q[I[:, 0]], Q[I[:, 2]] - Q[I[:, 0]]); g = np.zeros((G, 3)); [np.add.at(g, inv[I[:, k]], fn) for k in range(3)]
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-12)
mg = np.zeros(G, bool); mg[inv[moved]] = True
for _ in range(2): t = mg[inv[I]].any(1); mg[inv[I[t]].ravel()] = True
upd = mg[inv]; G1, G0 = fnorm(P2), fnorm(P)
N2 = N.copy(); N2[upd] += G1[inv[upd]] - G0[inv[upd]]; N2 /= np.maximum(np.linalg.norm(N2, axis=1, keepdims=True), 1e-12)
for k, arr in (('pos', P2.astype(np.float32)), ('nrm', N2.astype(np.float32))):
    o, nb = j['layout'][k]; buf[o:o + nb] = arr.tobytes()
open(rd + '/body.bin', 'wb').write(buf)
print('점 옮김', int(moved.sum()))

# --- 텍셀 ↔ 3D (옮긴 뒤 모양) ---
tri = np.full((R, R), -1, np.int32); bar = np.zeros((R, R, 3), np.float32)
uvp = np.stack([U[:, 0] * R - 0.5, (1 - U[:, 1]) * R - 0.5], 1)
for t, (a, b, c) in enumerate(I):
    pa, pb, pc = uvp[a], uvp[b], uvp[c]
    x0, x1 = int(max(np.floor(min(pa[0], pb[0], pc[0])), 0)), int(min(np.ceil(max(pa[0], pb[0], pc[0])), R - 1))
    y0, y1 = int(max(np.floor(min(pa[1], pb[1], pc[1])), 0)), int(min(np.ceil(max(pa[1], pb[1], pc[1])), R - 1))
    if x1 < x0 or y1 < y0: continue
    xs_, ys_ = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
    d = (pb[1] - pc[1]) * (pa[0] - pc[0]) + (pc[0] - pb[0]) * (pa[1] - pc[1])
    if abs(d) < 1e-12: continue
    l0 = ((pb[1] - pc[1]) * (xs_ - pc[0]) + (pc[0] - pb[0]) * (ys_ - pc[1])) / d
    l1 = ((pc[1] - pa[1]) * (xs_ - pc[0]) + (pa[0] - pc[0]) * (ys_ - pc[1])) / d
    l2 = 1 - l0 - l1; m = (l0 >= -1e-4) & (l1 >= -1e-4) & (l2 >= -1e-4)
    tri[ys_[m], xs_[m]] = t; bar[ys_[m], xs_[m]] = np.stack([l0[m], l1[m], l2[m]], 1)
cov = tri >= 0; tt = tri[cov]; bw = bar[cov][:, :, None]
def tex(v):  # 점 값 → 텍셀 값
    out = np.zeros((R, R) + v.shape[1:]); out[cov] = (v[I[tt]] * (bw if v.ndim > 1 else bw[:, :, 0])).sum(1); return out
pos = tex(P2); nrm = tex(N2); headT = tex(head); neckT = tex(neck); armT = tex(arm)
img = skin.astype(np.float32) / 255
lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)  # L 0~100, a/b ±
L_, A_, B_ = lab[:, :, 0], lab[:, :, 1], lab[:, :, 2]

# 눈 가운데 (눈꺼풀 뼈 점): 얼굴 얼룩 지우기·눈 반사점에 씀
EYEC = {}
for s_ in 'LR':
    t_, b_ = eye[s_]
    if (t_ > 0.5).sum() < 5: continue
    ct = P2[t_ > 0.5].mean(0); cb = (P2 * b_[:, None])[b_ > 0.15].sum(0) / b_[b_ > 0.15].sum() if (b_ > 0.15).sum() >= 5 else ct - np.array([0, 0.9, 0])
    EYEC[s_] = (ct, cb)
# 4) 얼굴 피부색 → 목·가슴 피부색
hw = sst(0.3, 0.8, headT) * cov
ref = np.median(lab[(hw > 0.9) & (nrm[:, :, 2] > 0.6) & (pos[:, :, 1] > 150)], 0)  # 얼굴 앞
hairness = np.clip((ref[0] - L_ - 10) / 8, 0, 1) * np.clip((ref[1] + 6 - A_) / 4, 0, 1)
lip = np.clip((A_ - ref[1] - 8) / 6, 0, 1) * hw
skinlike = (1 - hairness) * (1 - lip)
fm = (hw > 0.9) & (skinlike > 0.9) & (nrm[:, :, 2] > 0.5)
nm_ = cov & ((LB == SK) | (LB < 0)) & (hw < 0.25) & (L_ > 35) & (nrm[:, :, 2] > 0.3) & (pos[:, :, 1] > 128) & (np.abs(pos[:, :, 0]) < 14) & (armT < 0.2)
print('얼굴 칸', int(fm.sum()), '목·가슴 칸', int(nm_.sum()))
fref = np.median(lab[fm], 0); nref = np.median(lab[nm_], 0) if nm_.sum() > 300 else fref
# 얼굴 조명 평탄화: 사진에 박힌 큰 명암(이마·코끝 빛, 코 옆·눈 밑 그늘)을 얼굴 평균 쪽으로 (σ≈7텍셀 흐름만, 잔무늬는 그대로)
wt = hw * skinlike
msk = (fm | ((hw > 0.5) & (skinlike > 0.5))).astype(np.float32)
Lb = cv2.GaussianBlur(L_ * msk, (0, 0), 7) / np.maximum(cv2.GaussianBlur(msk, (0, 0), 7), 1e-3)
flat = (fref[0] - Lb) * E('DELIGHT', 0.45) + np.clip(fref[0] - Lb, 0, 25) * E('SHADE', 0.45)  # 팔자·다크서클·광대 밑 그늘을 반 가까이
L2 = L_ + flat * wt; A2 = A_.copy(); B2 = B_.copy()
print('얼굴', fref.round(1), '목·가슴', nref.round(1))
# 입술 채도
ls = E('LIP', 0.18); A2 = A2 + (A2 - 0) * ls * lip; B2 = B2 + (B2 - 0) * ls * lip * 0.5
lab2 = np.stack([np.clip(L2, 0, 100), A2, B2], 2)
img2 = cv2.cvtColor(lab2.astype(np.float32), cv2.COLOR_LAB2BGR)
img = np.where(cov[:, :, None], img2, img).astype(np.float32)

# 4a) 얼굴 얼룩 지우기: 눈·눈썹·입술·머리카락 자리가 아닌데 둘레(σ≈4텍셀)보다 많이 어두운 점·줄(멍·긁힘·번진 립라인)을 둘레 색으로 메움
labf = cv2.cvtColor(img, cv2.COLOR_BGR2LAB); Lf = labf[:, :, 0]
fz = (hw > 0.85) & cov & (nrm[:, :, 2] > 0.2)
loc_ = cv2.GaussianBlur(Lf * fz, (0, 0), 11) / np.maximum(cv2.GaussianBlur(fz.astype(np.float32), (0, 0), 11), 1e-3)
prot = np.zeros((R, R), bool)
eyY = np.mean([v[0][1] for v in EYEC.values()]) if EYEC else 161.3
for s_, (ct, cb) in EYEC.items():
    c_ = (ct + cb) / 2
    prot |= (((pos[:, :, 0] - c_[0]) / 1.9) ** 2 + ((pos[:, :, 1] - c_[1]) / 0.95) ** 2 < 1)            # 눈·속눈썹
    prot |= (np.abs(pos[:, :, 0] - c_[0] * 1.05) < 2.6) & (pos[:, :, 1] > c_[1] + 0.6) & (pos[:, :, 1] < c_[1] + 2.6)  # 눈썹
prot |= cv2.dilate((lip > 0.25).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0                        # 입술
prot |= (np.abs(pos[:, :, 0]) < 1.1) & (pos[:, :, 1] < eyY - 3.6) & (pos[:, :, 1] > eyY - 4.7) & (pos[:, :, 2] > 5.0)  # 콧구멍
prot |= (pos[:, :, 1] > eyY + 4.5) | (nrm[:, :, 2] < 0.35)                                               # 이마 위 머리·옆머리
stain = fz & ~prot & (Lf < loc_ - E('STAIN', 8))
stain = cv2.dilate(stain.astype(np.uint8), np.ones((5, 5), np.uint8))
stain &= (fz & ~prot).astype(np.uint8)
if stain.sum():
    u8 = (np.clip(img, 0, 1) * 255).astype(np.uint8)
    img = cv2.inpaint(u8, stain, 6, cv2.INPAINT_TELEA).astype(np.float32) / 255
print('얼굴 얼룩 메움', int(stain.sum()), '텍셀')

# 4c) 정수리·가르마·뒤통수 빈틈(살색·황토 얼룩)을 머리카락 색으로: 눈보다 CROWN cm 위, 또는 뒤쪽
from PIL import Image as _Im
opp = os.path.join(os.path.dirname(os.path.abspath(rd)), 'opacity.webp')
if os.path.exists(opp):
    oa = np.array(_Im.open(opp).convert('RGBA')); hc_ = oa[oa[:, :, 3] > 160][:, :3].astype(np.float32) / 255
    if len(hc_) > 100:
        hmed = np.median(hc_, 0)[::-1]  # BGR
        crown = cov & (hw > 0.5) & ((pos[:, :, 1] > eyY + E('CROWN', 6.8)) | ((nrm[:, :, 2] < -0.25) & (pos[:, :, 1] > eyY - 3)))
        rnd = cv2.GaussianBlur(np.random.default_rng(int(n)).standard_normal((R, R)).astype(np.float32), (0, 0), 1.5) * 0.35
        tgt = hmed[None, None, :] * (1 + rnd[:, :, None] * 0.5)
        Lc = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)[:, :, 0]; Lh = cv2.cvtColor(hmed[None, None, :].astype(np.float32), cv2.COLOR_BGR2LAB)[0, 0, 0]
        wcr = crown * np.clip((Lc - Lh - 4) / 10, 0, 1)  # 머리색보다 밝은(살색) 곳만
        img = (img * (1 - wcr[:, :, None]) + tgt * wcr[:, :, None]).astype(np.float32)
        print('정수리 빈틈 메움', int((wcr > 0.5).sum()), '텍셀')

# 4b) 몸 피부(목·팔·어깨·가슴·손) → 얼굴 피부색: 3D 반지름 5cm 이웃 평균과 얼굴 기준색의 차이를 줄임 (부위마다 누렇거나 어두운 것까지 고름)
#     목은 머리 뼈 가중치만큼 섞어서 턱 밑에서 끊기지 않게
lab3 = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
bs = cov & ((LB == SK) | (LB < 0)) & (hw < 0.95) & (lab3[:, :, 0] > 25) & (1 - np.clip((fref[0] - lab3[:, :, 0] - 18) / 8, 0, 1) > 0.5)
bi = np.argwhere(bs); bp = pos[bs]; bl = lab3[bs]
sub = np.arange(0, len(bi), 25); st = cKDTree(bp[sub])
nbs = st.query_ball_point(bp[sub], 5.0, workers=-1)
loc = np.array([np.median(bl[sub][nb], 0) for nb in nbs])
_, k4 = st.query(bp, k=4, workers=-1); lm = loc[k4].mean(1)
corr = (fref - lm) * np.array([E('BODY_L', 0.7), E('BODY_C', 0.8), E('BODY_C', 0.8)])
corr[:, 0] = np.clip(corr[:, 0], -8, 14); corr[:, 1:] = np.clip(corr[:, 1:], -7, 7)
w = (1 - hw[bs])[:, None]
lab3[bi[:, 0], bi[:, 1]] = bl + corr * w
img = np.where(bs[:, :, None], cv2.cvtColor(lab3, cv2.COLOR_LAB2BGR), img).astype(np.float32)
print('몸 피부 → 얼굴색', int(bs.sum()), '텍셀, 평균 보정', corr.mean(0).round(1))
SAT = {'2': 0.86, '8': 0.82, '9': 0.86, '7': 0.85, '10': 0.88}.get(n, 0.9)  # 몸 피부 채도 (주황·살구 페인트 느낌 줄임)

# 5) 어두운 옷 바닥 밝기 / 옷 색 손질
lift_cls = []; big_dark = False
for c, nm in enumerate(names):
    if c == SK: continue
    mk = cov & (LB == c) & (hw < 0.05)
    if mk.sum() < 500: continue
    med = np.median(L_[mk])
    if med < 22 and nm not in ('pearl',):
        a = E('BLACK', 26) / 255; img[mk] = a + img[mk] * (1 - a); lift_cls.append(nm); big_dark = big_dark or nm == 'black'
    if TINT: img[mk] *= np.array(TINT[::-1], np.float32)
if lift_cls: print('어두운 옷 밝힘', lift_cls)
if n == '6' and 'pearl' in names and 'black' in names:  # 지우다 만 진주 목걸이 자리(누런 얼룩) → 검정 코트·니트
    pm = cov & (LB == names.index('pearl')); bm_ = cov & (LB == names.index('black')) & (hw < 0.05)
    if pm.sum() and bm_.sum():
        bl_ = np.argwhere(bm_); _, k = cKDTree(pos[bm_][::3]).query(pos[pm], workers=-1); src = bl_[::3][k]
        pi_ = np.argwhere(pm); img[pi_[:, 0], pi_[:, 1]] = img[src[:, 0], src[:, 1]]; LB[pm] = names.index('black')
        print('진주 자리 검정으로', int(pm.sum()))

# 5b) 옷 칸 경계를 3D 에서 부드럽게: 텍스처에선 매끈한 선도 삼각형마다 늘어나는 정도가 달라 3D 에선 톱니가 됨
#     → 경계 근처 텍셀의 칸을 3D 반지름 LBR cm 이웃 다수결로 다시 정하고, 칸이 바뀐 텍셀은 같은 칸의 가장 가까운 텍셀 색으로
LBR = E('LBR', 0.9)
if LBR > 0:
    Bm = cov & (LB >= 0) & (hw < 0.05)
    for it in range(2):
        lbm = np.where(Bm, LB, -9).astype(np.float32)
        edg = (cv2.morphologyEx(lbm, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)) > 0) & Bm
        cand = cv2.dilate(edg.astype(np.uint8), np.ones((31, 31), np.uint8)).astype(bool) & Bm
        ref = np.argwhere(Bm)[::2]; rp = pos[ref[:, 0], ref[:, 1]]; rl = LB[ref[:, 0], ref[:, 1]]
        ci_c = np.argwhere(cand); cp = pos[cand]
        dd, kk = cKDTree(rp).query(cp, k=40, distance_upper_bound=LBR, workers=-1)
        ok = np.isfinite(dd); kk = np.where(ok, kk, 0); w = np.where(ok, np.exp(-(dd / (0.6 * LBR)) ** 2), 0)
        labs = np.unique(rl); sc = np.stack([(w * (rl[kk] == l)).sum(1) for l in labs], 1)
        nl = labs[np.argmax(sc, 1)]; old = LB[cand]; ch = (nl != old) & (sc.max(1) > 0)
        LB[ci_c[ch, 0], ci_c[ch, 1]] = nl[ch]
        print('옷 칸 3D 다듬기', it, '바뀐 텍셀', int(ch.sum()))
        if not ch.any(): break
        chm = np.zeros((R, R), bool); chm[ci_c[ch, 0], ci_c[ch, 1]] = True
        for l in np.unique(nl[ch]):
            dst = np.argwhere(chm & (LB == l)); srcm = Bm & ~chm & (LB == l)
            if not len(dst) or not srcm.any(): continue
            sr = np.argwhere(srcm)[::2]; _, k2 = cKDTree(pos[sr[:, 0], sr[:, 1]]).query(pos[dst[:, 0], dst[:, 1]], workers=-1)
            img[dst[:, 0], dst[:, 1]] = img[sr[k2, 0], sr[k2, 1]]
    np.savez_compressed(rd + '/clothlb.npz', lb=LB, names=np.array(names))
# 6) 옷-살 경계 칼같이: 경계 0.5cm 안의 색을 같은 칸 안쪽(경계에서 0.7cm 이상) 가장 가까운 색으로 바꿔 번짐을 없앰 → 1텍셀만 섞음
clothT = cov & (LB != SK) & (LB >= 0) & (hw < 0.05)
skinT = cov & (LB == SK) & (hw < 0.3)
tc, ts = cKDTree(pos[clothT][::2]), cKDTree(pos[skinT][::2])
ds_c, _ = ts.query(pos[clothT], distance_upper_bound=1.5, workers=-1); ds_c = np.where(np.isfinite(ds_c), ds_c, 9)  # 옷 → 피부까지
dc_s, _ = tc.query(pos[skinT], distance_upper_bound=1.5, workers=-1); dc_s = np.where(np.isfinite(dc_s), dc_s, 9)  # 피부 → 옷까지
EB = E('EDGEB', 0.5); IN = EB + 0.2
ci_ = np.argwhere(clothT); si_ = np.argwhere(skinT)
for c in range(len(names)):  # 옷 쪽: 같은 칸 안쪽 색
    if c == SK: continue
    sel = LB[clothT] == c
    if sel.sum() < 50: continue
    ins = sel & (ds_c > IN); bnd = sel & (ds_c <= EB)
    if ins.sum() < 20 or bnd.sum() == 0: continue
    _, k = cKDTree(pos[clothT][ins]).query(pos[clothT][bnd], workers=-1)
    src = ci_[ins][k]; dst = ci_[bnd]; img[dst[:, 0], dst[:, 1]] = img[src[:, 0], src[:, 1]]
ins = dc_s > IN; bnd = dc_s <= EB  # 피부 쪽: 피부 안쪽 색
if ins.sum() > 20 and bnd.sum():
    _, k = cKDTree(pos[skinT][ins]).query(pos[skinT][bnd], workers=-1)
    src = si_[ins][k]; dst = si_[bnd]; img[dst[:, 0], dst[:, 1]] = img[src[:, 0], src[:, 1]]
edge1 = (cv2.morphologyEx(np.where(cov, LB, -9).astype(np.float32), cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)) > 0) & cov
img = np.where(edge1[:, :, None], cv2.GaussianBlur(img, (3, 3), 0.7), img)
print('경계 칼같이: 옷', int((ds_c <= EB).sum()), '피부', int(bnd.sum()), '텍셀')
# 옷 옆 피부 그림자: 좁고(0.15cm) 조금 진하게, 피부색을 어둡게 (회색 테두리 아님)
ao = E('AO', 0.3) * np.exp(-dc_s / 0.15) * (dc_s < 0.8)
img[si_[:, 0], si_[:, 1]] *= 1 - ao[:, None] * np.array([1.2, 1.0, 0.8], np.float32)
print('옷 옆 그림자 텍셀', int((ao > 0.03).sum()))
# 몸 피부 채도·잔결 (사진 얼굴과 매끈한 몸의 질감 차이 줄임)
lab4 = cv2.cvtColor(img, cv2.COLOR_BGR2LAB); bsk = skinT & (hw < 0.6)
wsk = (1 - np.clip(hw / 0.6, 0, 1))[bsk]
lab4[bsk, 1] *= 1 - (1 - SAT) * wsk; lab4[bsk, 2] *= 1 - (1 - SAT) * wsk
REPO_ = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
# 6b) 높이 지도 det.png (게임 셰이더가 bump 로 씀, 0.5 = 0, ±0.5 = ±1cm... 1 단위 = 1cm):
#     옷 경계 턱(옷 쪽이 0.2cm 높고 0.3cm 안에서 올라감) + 옷감별 주름·직조. 모두 3D 위치로 만들어 텍스처 조각 이음새에서 끊기지 않음
FABN = json.load(open(f'{REPO_}/tools/dealers/bodysty.json'))['dealers'][n].get('fabric', {})
def vnoise(p, cell, seed=0):  # 3D 값 노이즈 (-1~1)
    q = p / cell; i0 = np.floor(q).astype(np.int64); f = q - i0; f = f * f * (3 - 2 * f)
    def h(ix, iy, iz):
        v = (ix * 73856093) ^ (iy * 19349663) ^ (iz * 83492791) ^ (seed * 2654435761)
        v = (v ^ (v >> 13)) * 1274126177; return ((v ^ (v >> 16)) & 0xffff) / 32767.5 - 1
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                out = out + w * h(i0[:, 0] + dx, i0[:, 1] + dy, i0[:, 2] + dz)
    return out
bp_ = pos[bsk]
lab4[bsk, 0] += (0.5 * vnoise(bp_, 0.12, 21) + 0.6 * vnoise(bp_, 0.6, 22)) * wsk  # 아주 옅게 (진하면 사포처럼 지저분)
img = np.where(bsk[:, :, None], cv2.cvtColor(lab4, cv2.COLOR_LAB2BGR), img).astype(np.float32)
H = np.zeros((R, R), np.float32)
ci = np.argwhere(clothT); cpos = pos[clothT]
dsk, _ = cKDTree(pos[skinT][::2]).query(cpos, distance_upper_bound=0.6, workers=-1); dsk = np.where(np.isfinite(dsk), dsk, 0.6)
hc = E('EDGE', 0.2) * sst(0.0, 0.15, dsk)
X_, Y_, Z_ = cpos[:, 0], cpos[:, 1], cpos[:, 2]; ax_ = np.abs(X_)
kind = np.array([FABN.get(names[c], 'jersey') for c in range(len(names))], object)[LB[clothT]]
F = {}
nz = vnoise(cpos, 3.0, 1)
F['satin'] = 0.12 * np.sin(2 * np.pi * (0.8 * Y_ + 0.55 * ax_) / 5.5 + 1.5 * nz) * (0.6 + 0.4 * vnoise(cpos, 6.0, 2))
F['silk'] = 0.5 * F['satin']
F['jersey'] = (0.10 * np.sin(2 * np.pi * (Y_ - 0.9 * ax_) / 3.4 + nz) * sst(6, 12, ax_) * sst(108, 116, Y_) * (1 - sst(128, 133, Y_))
               + 0.06 * np.sin(2 * np.pi * Y_ / 2.6 + nz) * sst(96, 100, Y_) * (1 - sst(108, 112, Y_)) + 0.02 * vnoise(cpos, 0.6, 3))
arc = np.arctan2(X_, Z_) * 14.0
F['tulle'] = 0.06 * np.sin(2 * np.pi * arc / 1.2 + 0.8 * nz) + 0.02 * vnoise(cpos, 0.5, 4)
F['lace'] = 0.03 * vnoise(cpos, 0.35, 5)
F['tweed'] = 0.06 * vnoise(cpos, 0.28, 6) + 0.04 * vnoise(cpos, 0.9, 7)
F['wool'] = 0.03 * vnoise(cpos, 0.5, 8) + 0.03 * vnoise(cpos, 2.5, 9)
F['velvet'] = 0.04 * vnoise(cpos, 1.2, 10)
F['fur'] = 0.10 * vnoise(cpos, 0.45, 11) + 0.05 * vnoise(cpos, 0.2, 12)
fold = np.zeros(len(cpos), np.float32)
for k_, v_ in F.items(): fold = np.where(kind == k_, v_, fold)
fold *= sst(0.0, 0.5, dsk)  # 경계 바로 옆은 턱만
H[ci[:, 0], ci[:, 1]] = hc + fold
_, (iy2, ix2) = distance_transform_edt(~cov, return_indices=True); H = H[iy2, ix2]
cv2.imwrite(rd + '/det.png', np.clip((0.5 + H) * 255 + 0.5, 0, 255).astype(np.uint8))
j2 = json.load(open(rd + '/body.json')); j2['det'] = 'det.png'; json.dump(j2, open(rd + '/body.json', 'w'))
print('높이 지도: 옷감', sorted(set(kind)), '범위', round(float(H.min()), 2), round(float(H.max()), 2))

# 7) 눈알 반사점 + 지도
fabout = cv2.resize(matp, (R, R), interpolation=cv2.INTER_NEAREST).astype(np.float32) / 255  # BGR: R 거칠기 = [..2]
for s in 'LR':
    if s not in EYEC: print('눈', s, '없음'); continue
    ct, cb = EYEC[s]; c = (ct + cb) / 2
    # 눈 칸: 눈꺼풀 사이 타원 (가로 ±1.3, 세로 ±0.45cm), 얼굴 앞쪽
    dx_, dy_ = (pos[:, :, 0] - c[0]) / 1.3, (pos[:, :, 1] - c[1]) / max(0.45, abs(ct[1] - cb[1]) * 0.45)
    em = cov & (hw > 0.5) & (dx_ ** 2 + dy_ ** 2 < 1) & (nrm[:, :, 2] > 0.3)
    if em.sum() < 30: print('눈', s, '칸 없음'); continue
    # 눈동자: 눈 칸에서 가장 어두운 곳들의 가운데
    Lg = cv2.cvtColor(img.astype(np.float32), cv2.COLOR_BGR2LAB)[:, :, 0]; v = Lg[em]; pe = pos[em]
    dk = v < np.percentile(v, 30); ic = pe[dk].mean(0) if dk.sum() > 5 else c
    # 눈동자 색 차분하게 (7번 파란 눈은 많이: 부릅뜬 플라스틱 구슬 느낌)
    img = img.astype(np.float32); iris = em & (np.linalg.norm(pos - ic, axis=2) < 0.6); lb5 = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    ks = 0.6 if n == '7' else 0.88; lb5[iris, 1] *= ks; lb5[iris, 2] *= ks
    if n == '7': lb5[iris, 0] *= 0.85
    img = np.where(iris[:, :, None], cv2.cvtColor(lb5, cv2.COLOR_LAB2BGR), img).astype(np.float32)
    hl = ic + np.array([0.10, 0.12, 0.05])
    d = np.linalg.norm(pos - hl, axis=2)
    a = np.clip(1 - (d - 0.035) / 0.05, 0, 1) * em * E('CATCH', 0.8)
    img = img * (1 - a[:, :, None]) + a[:, :, None] * np.array([0.97, 0.98, 1.0], np.float32)
    fabout[em, 2] = np.minimum(fabout[em, 2], 0.14)  # 매끈 (게임에서 투명 코팅)
    print('눈', s, '눈동자', ic.round(2), '칸', int(em.sum()))
# 입술 조금 매끈
fabout[:, :, 2] = np.where(lip > 0.5, np.minimum(fabout[:, :, 2], E('LIPR', 0.30)), fabout[:, :, 2])
cv2.imwrite(rd + '/mat.png', (cv2.resize(fabout, (matp.shape[1], matp.shape[0]), interpolation=cv2.INTER_AREA) * 255 + 0.5).astype(np.uint8))
# 덮이지 않은 칸 번짐 방지: 덮인 칸 색을 바깥으로 끌어옴
_, (iy, ix) = distance_transform_edt(~cov, return_indices=True)
img = img[iy, ix]
cv2.imwrite(rd + '/skin.jpg', (np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 95, cv2.IMWRITE_JPEG_SAMPLING_FACTOR, cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])  # 색 번짐 없게 4:4:4

# 8) 치마 윗단 / 어두운 치마·모자 텍스처
dj = json.load(open(djp))
if SKIRT_TOP and dj.get('skirt'):
    sk = dj['skirt']; nb_ = (np.abs(P2[:, 1] - SKIRT_TOP) < 1.0) & (arm < 0.2)
    q = P2[nb_]; m = 0.7
    ring = [SKIRT_TOP, round(float(np.abs(q[:, 0]).max() + m), 2), round(float(q[:, 2].max() + m), 2), round(float(-q[:, 2].min() + m), 2), 0, 0]
    mid_y = (SKIRT_TOP + sk[0][0]) / 2; q2 = P2[(np.abs(P2[:, 1] - mid_y) < 1.0) & (arm < 0.2)]
    mid = [round(mid_y, 2), max(round(float(np.abs(q2[:, 0]).max() + m), 2), sk[0][1]), max(round(float(q2[:, 2].max() + m), 2), sk[0][2]), max(round(float(-q2[:, 2].min() + m), 2), sk[0][3]), 0, 0]
    old0 = list(sk[0]); old0[1:4] = [max(old0[k], mid[k]) for k in (1, 2, 3)]
    dj['skirt'] = [ring, mid, old0] + sk[1:]
    print('치마 윗단', ring)
if shelldir and big_dark:  # 옷 대부분이 검정일 때만 치마·모자도
    for part in ('skirt', 'hat'):
        if not dj.get(part): continue
        for suf in ('', '_s'):
            p = f'{shelldir}/{part}{suf}.jpg'
            if not os.path.exists(p): continue
            im = cv2.imread(p).astype(np.float32) / 255; L = cv2.cvtColor(im, cv2.COLOR_BGR2LAB)[:, :, 0]
            dark = np.clip((22 - cv2.GaussianBlur(L, (0, 0), 3)) / 6, 0, 1)[:, :, None]
            a = E('BLACK', 26) / 255; im = im * (1 - dark) + (a + im * (1 - a)) * dark
            cv2.imwrite(f'{os.path.dirname(rd.rstrip("/"))}/{part}{suf}.jpg', (np.clip(im, 0, 1) * 255 + 0.5).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 92])
            print('어두운', part, suf)
dj['hairPuff'] = {'4': 0.15}.get(n, E('PUFF', 0.25))  # 머리 볼륨 (cm, 게임에서 기증 머리를 부풀림)
json.dump(dj, open(djp, 'w'), ensure_ascii=False)
print('polish done', n)
