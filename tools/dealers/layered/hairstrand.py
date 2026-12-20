# 머리카락 v3: 두피 위 뿌리에서 자라 중력으로 늘어지는 리본(카드) 여러 겹 + 두피 덮개.
#  - 뿌리: 머리 겉면 중 사진에서 머리카락으로 보이는 곳, 겹마다 약 2cm 간격
#  - 결: 가르마에서 멀어지는 쪽 → 중력으로 아래, 몸(팔 제외)과는 겹 두께만큼 떨어짐, 어깨에서 앞/뒤로 미끄러짐
#  - 길이: 리본이 내려가며 그 자리를 잘 보는 사진에서 머리카락이 아니면 끝 (2.5cm 넘게 이어질 때)
#  - 텍스처: 카드마다 한 줄씩(아틀라스), 색은 사진, 알파는 가닥 무늬(끝이 가늘고 들쭉날쭉)
# 결과는 hairshell.npz 와 같은 모양 (P, UV, I, layer, eye_y, hc) + tex_hair.png → pack.py 그대로 씀
import sys, numpy as np, cv2, trimesh
sys.argv = sys.argv[:2]
exec(open('/home/user/ly/hairbase.py').read())
from scipy.spatial import cKDTree
cz = hc[2]; part_x = float(st.get('part', 0.0))
OFFS = st.get('offs', [0.35, 0.85, 1.35]); SP = float(st.get('spacing', 2.0)); HW = float(st.get('card_w', 3.0)) / 2
STEP = 0.7
# ---- 충돌: 몸(팔 제외) 겉면 촘촘한 점 + 법선
pts_, fid = trimesh.sample.sample_surface_even(coll, 400000, seed=1)
nrm_ = coll.face_normals[fid]; tree = cKDTree(pts_)
def closest(p):
    _, i = tree.query(p); return pts_[i], nrm_[i]
# ---- 사진 보기
views = {'face': (face_proj, cR @ np.array([0, 0, 1.0]), fimg, fcls), **{v_: (cams[v_].proj, cams[v_].vdir, imgs[v_], cls[v_]) for v_ in cams}}
blur = {k_: cv2.GaussianBlur(v_[2], (0, 0), 0.8).astype(np.float32) for k_, v_ in views.items()}
# 머리색다움: 머리 칸(가장자리 3px 깎음) 중 머리색 분포(ab 중앙값 근처, 너무 밝지 않음)만 → 살·옷·배경 색이 카드에 묻지 않게
def _lab(im): return cv2.cvtColor(np.clip(im, 0, 255).astype(np.uint8), cv2.COLOR_BGR2LAB).astype(np.float32)
_er = {k_: cv2.erode((v_[3] == 1).astype(np.uint8), np.ones((7, 7), np.uint8)) > 0 for k_, v_ in views.items()}
_hp = np.concatenate([_lab(blur[k_])[_er[k_]] for k_ in views if _er[k_].any()])
_abm = np.median(_hp[:, 1:], 0); _abd = np.median(np.linalg.norm(_hp[:, 1:] - _abm, axis=1)); _tau = max(6.0, 2.5 * _abd)
_Lhi = np.percentile(_hp[:, 0], 92)
print('머리색 ab', _abm.round(1), 'tau', round(_tau, 1), 'L상한', round(_Lhi, 1))
HLM = {}
for k_ in views:
    lb_ = _lab(blur[k_]); d_ = np.linalg.norm(lb_[..., 1:] - _abm, axis=2)
    m_ = _er[k_] * np.exp(-(d_ / _tau) ** 2) * np.clip(1 - (lb_[..., 0] - _Lhi) / 25, 0, 1)
    m_ = np.where(m_ > 0.35, m_, 0)
    HLM[k_] = m_.astype(np.float32)
def classes(name, p):
    proj, _, _, c = views[name]; q, _ = proj(p); H, W = c.shape
    ins = (q[:, 0] >= 0) & (q[:, 0] < W - 1) & (q[:, 1] >= 0) & (q[:, 1] < H - 1)
    return bake.sample(c.astype(np.float32), q[:, 0] - 0.5, q[:, 1] - 0.5, cv2.INTER_NEAREST).astype(int), ins, q
def isH(c, p): return (c == 1) | ((c == 5) & (p[:, 1] > eye_y - 2))
def hair_here(p):
    """점마다 그 자리를 가장 잘 보는 사진에서 머리카락인지 (얼굴 높이 앞쪽은 얼굴 사진)"""
    o = p - np.array([0, 0, cz]); o[:, 1] = 0; o /= np.maximum(np.linalg.norm(o, axis=1, keepdims=True), 1e-6)
    out = np.zeros(len(p), bool); known = np.zeros(len(p), bool)
    vf = o[:, 2] > 0.45; vb = o[:, 2] < -0.45; vs = ~(vf | vb)
    for name, m in (('front', vf), ('back', vb)):
        if m.any(): c, ins, _ = classes(name, p[m]); out[m] = isH(c, p[m]); known[m] = ins
    if vs.any():
        q = p[vs].copy(); q[:, 0] = np.abs(q[:, 0]); c, ins, _ = classes('side', q); out[vs] = isH(c, q); known[vs] = ins
    ff = (o[:, 2] > -0.1) & (p[:, 1] > eye_y - 15)
    if ff.any():
        c, ins, _ = classes('face', p[ff]); r = out[ff].copy(); r[ins] = isH(c, p[ff])[ins]; out[ff] = r
    return out, known
OFFS_S = np.arange(-7.0, 7.01, 0.5)
def steer(p):
    """사진에서 그 점이 머리카락이 아니면 가까운 머리카락 쪽(앞뒤 사진은 x, 옆 사진은 z)으로 옮길 양. 7cm 안에 없으면 nan"""
    o = p - np.array([0, 0, cz]); o[:, 1] = 0; o /= np.maximum(np.linalg.norm(o, axis=1, keepdims=True), 1e-6)
    m = len(p); K = len(OFFS_S); mv = np.zeros((m, 3)); here = np.zeros(m, bool); found = np.zeros(m, bool)
    vf = o[:, 2] > 0.45; vb = o[:, 2] < -0.45; vs = ~(vf | vb)
    face = vf & (p[:, 1] > eye_y - 15)
    groups = [('face', face, 0, False), ('front', vf & ~face, 0, False), ('back', vb, 0, False), ('side', vs, 2, True)]
    for name, msk, ax, mir in groups:
        if not msk.any(): continue
        q = np.repeat(p[msk], K, 0); q[:, ax] += np.tile(OFFS_S, msk.sum())
        if mir: q[:, 0] = np.abs(q[:, 0])
        c, ins, _ = classes(name, q); hh = ((c == 1) & ins).reshape(-1, K)
        j0 = K // 2; here[msk] = hh[:, j0]
        dist = np.where(hh, np.abs(OFFS_S)[None], 99); jb = dist.argmin(1); ok = dist.min(1) < 99
        found[msk] = ok; d = OFFS_S[jb]; mvv = np.zeros((msk.sum(), 3)); mvv[:, ax] = np.clip(d, -0.3, 0.3) * ok * (0.0 if mir else 1.0)
        mv[msk] = mvv
    return here, found, mv
def hair_col(p, o):
    """사진 머리색: 점을 정면으로 보는 사진 중 머리카락 칸만, 잘 보는 만큼 가중"""
    acc = np.zeros((len(p), 3)); w_ = np.zeros(len(p))
    for name, (proj, vd, img, c) in views.items():
        q_ = p.copy(); oq = o.copy(); mirror = np.zeros(len(p), bool)
        if name == 'side': mirror = q_[:, 0] < 0; q_[mirror, 0] *= -1; oq[mirror, 0] *= -1
        cc, ins, q = classes(name, q_)
        f = np.clip(oq @ np.asarray(vd, float), 0, 1)
        w = f ** 3 * ins * (cc == 1) * bake.sample(HLM[name], q[:, 0] - 0.5, q[:, 1] - 0.5) * np.where(mirror, 0.4, 1.0) * (0.7 if name == 'side' else 1.0)
        if name == 'face': w = w * 4.0 * (p[:, 1] > eye_y - 15)
        acc += w[:, None] * bake.sample(blur[name], q[:, 0] - 0.5, q[:, 1] - 0.5); w_ += w
    return acc / np.maximum(w_, 1e-6)[:, None], w_
# ---- 두피: 머리 정점 중 머리카락 자리
hv = np.unique(T[(wh[T] > 0.5).all(1)])
HN = trimesh.Trimesh(Va, T[(wh[T] > 0.5).all(1)], process=False).vertex_normals
Ph = Va[hv]; Nh = HN[hv]
hh, _ = hair_here(Ph + Nh * 0.6)
scalp = hh & (Ph[:, 1] > eye_y - 4) & ~((Ph[:, 2] > cz + 6) & (Ph[:, 1] < eye_y + 3.5))
# 정수리(머리 꼭대기 근처)는 사진과 상관없이 두피
scalp |= Ph[:, 1] > top_y - 3
print('두피 정점', scalp.sum())
SP_, SN_ = Ph[scalp], Nh[scalp]
# 앞머리: 얼굴 사진 이마 가운데가 머리카락이면
bang_pts = np.array([[x_, eye_y + 3.5, cz + 30] for x_ in (-2.0, 0.0, 2.0)])
loc, ri, _ = headm.ray.intersects_location(bang_pts, np.tile([0, 0, -1.0], (3, 1)))
bangs = False
if len(loc):
    c, ins, _ = classes('face', loc + np.array([0, 0, 0.5])); bangs = bool((c[ins] == 1).mean() > 0.6) if ins.any() else False
bangs = bool(st.get('bangs', bangs)); print('앞머리', bangs)
z_front = SP_[:, 2].max()
def fps(P, sp, seed):
    r = np.random.default_rng(seed); order = r.permutation(len(P)); taken = []; tr = None; pts = []
    for i in order:
        if pts and np.min(np.linalg.norm(np.array(pts) - P[i], axis=1)) < sp: continue
        pts.append(P[i]); taken.append(i)
    return np.array(taken)
roots, rnorm, rlay = [], [], []
for li, off in enumerate(OFFS):
    idx = fps(SP_, SP * (1.0 if li else 1.15), n * 13 + li)
    roots.append(SP_[idx] + SN_[idx] * 0.2); rnorm.append(SN_[idx]); rlay.append(np.full(len(idx), li))
roots = np.concatenate(roots); rnorm = np.concatenate(rnorm); rlay = np.concatenate(rlay)
offv = np.array(OFFS)[rlay]
N = len(roots); print('카드', N)
# ---- 처음 결 방향: 가르마 선(x = part, 앞 머리선~정수리 뒤)에서 멀어지는 쪽, 앞머리는 앞으로
z_crown = cz - 3.0
zz = np.clip(roots[:, 2], z_crown, z_front); near = np.stack([np.full(N, part_x), roots[:, 1], zz], 1)
d0 = roots - near; d0[:, 1] = 0
wa = np.clip((roots[:, 1] - (eye_y + 2)) / 7, 0, 1)[:, None]
d0 = d0 / np.maximum(np.linalg.norm(d0, axis=1, keepdims=True), 1e-6) * wa + np.array([0, -0.7, 0])
isbang = np.zeros(N, bool)
if bangs:
    isbang = (roots[:, 2] > cz + 3.5) & (np.abs(roots[:, 0] - part_x * 0.5) < 5.5) & (roots[:, 1] < top_y - 0.5)
    d0[isbang] = np.array([0, -0.4, 1.0])
d0 -= rnorm * (d0 * rnorm).sum(1, keepdims=True); d0 /= np.linalg.norm(d0, axis=1, keepdims=True)
# ---- 사진 머리 윤곽 반지름 (높이·둘레각): 앞·뒤·얼굴 사진의 좌우 폭, 옆 사진의 앞뒤 폭 → 초타원
EX = np.array([[np.nan if v is None else v for v in e] for e in ext], float)  # (len(ys), 4): xl, xr, zb, zf
for k_ in range(4):
    ok = ~np.isnan(EX[:, k_])
    if ok.any(): EX[:, k_] = np.interp(np.arange(len(ys)), np.where(ok)[0], EX[ok, k_])
    else: EX[:, k_] = [-8, 8, cz - 10, cz + 8][k_]
yv = ys[::-1]; EXv = EX[::-1]
def sil_r(p):
    e = np.stack([np.interp(p[:, 1], yv, EXv[:, k_]) for k_ in range(4)], 1)
    ph = np.arctan2(p[:, 0], p[:, 2] - cz); sx_, cx_ = np.sin(ph), np.cos(ph)
    a = np.where(sx_ >= 0, np.maximum(e[:, 1], 1.5), np.maximum(-e[:, 0], 1.5)); b = np.where(cx_ >= 0, np.maximum(e[:, 3] - cz, 1.5), np.maximum(cz - e[:, 2], 1.5))
    return 1 / ((np.abs(sx_) / a) ** 2.4 + (np.abs(cx_) / b) ** 2.4) ** (1 / 2.4), ph
LFR = np.array(st.get('fill', [0.6, 0.82, 0.97]))[rlay]
low = roots[:, 1] < eye_y + 1.5
d0[low] = d0[low] * 0.3 + np.array([0, -1.0, 0]); d0 /= np.linalg.norm(d0, axis=1, keepdims=True)
# ---- 자라기
sh_y = R.bind['Bip01_L_UpperArm'][1, 3]; sh_z = R.bind['Bip01_L_UpperArm'][2, 3]
P = roots.copy(); D_ = d0.copy(); paths = [P.copy()]; alive = np.ones(N, bool); miss = np.zeros(N); fb = np.zeros(N)  # 어깨 앞(+1)/뒤(-1)
grav = np.array([0, -1.0, 0]); nmax = int((roots[:, 1].max() - 55) / STEP)
for it in range(nmax):
    D_ = D_ + grav * (0.25 if it > 3 else 0.12); D_ /= np.linalg.norm(D_, axis=1, keepdims=True)
    Q = P + STEP * D_
    c, nn = closest(Q); d = ((Q - c) * nn).sum(1)
    offe = 0.2 + (offv - 0.2) * min(1.0, (it + 1) * STEP / 3.0)
    snap = (Q[:, 1] > eye_y - 1) & (d < offe + 2.5) & ~isbang  # 두피 위는 겉면을 따라 붙음
    inside = (d < offe) | snap
    Q[inside] = c[inside] + nn[inside] * offe[inside, None] + (Q[inside] - c[inside]) - nn[inside] * d[inside, None]
    # 어깨 위(위를 보는 면)에 닿으면 앞/뒤로 미끄러짐: 처음 닿을 때 정함
    up = inside & (nn[:, 1] > 0.35) & (Q[:, 1] < eye_y - 12)
    new = up & (fb == 0)
    if new.any():
        probe = Q[new].copy(); probe[:, 1] -= 8; probe[:, 2] = sh_z + 10
        cf, insf, _ = classes('front', probe)
        az = np.degrees(np.arctan2(roots[new, 0], roots[new, 2] - cz))
        fb[np.where(new)[0]] = np.where((cf == 1) & insf & (np.abs(az) < 105), 1, -1)
    Q[up] += np.stack([np.zeros(up.sum()), np.zeros(up.sum()), fb[up] * 0.5], 1)
    # 사진 윤곽 쪽으로 부풀림 (눈 높이 아래, 겹마다 윤곽의 일정 비율까지)
    below = Q[:, 1] < eye_y + 1
    if below.any():
        rt, ph = sil_r(Q); rc = np.hypot(Q[:, 0], Q[:, 2] - cz)
        want = rt * LFR; push = below & (rc < want) & ~isbang
        k2 = np.clip((eye_y + 1 - Q[:, 1]) / 6, 0, 1) * 0.35
        rn = rc + np.minimum((want - rc) * k2, 0.45)
        Q[push, 0] = np.sin(ph[push]) * rn[push]; Q[push, 2] = cz + np.cos(ph[push]) * rn[push]
    # 얼굴(얼굴 사진의 얼굴 피부 칸) 앞으로 내려오면 옆으로 비킴: 앞머리 아닌 가닥은 얼굴을 가리지 않음
    fz = alive & ~isbang & (Q[:, 1] < eye_y + 7) & (Q[:, 1] > eye_y - 16) & (Q[:, 2] > cz + 1)
    if fz.any():
        cfc, insf, _ = classes('face', Q[fz]); inface = insf & np.isin(cfc, [2, 3])
        m_ = np.where(fz)[0][inface]
        sgn = np.sign(Q[m_, 0] - part_x); sgn = np.where(sgn == 0, np.sign(roots[m_, 0] - part_x + 1e-3), sgn)
        Q[m_, 0] += sgn * 0.6; Q[m_, 2] -= 0.15
    nd = Q - P; nd /= np.maximum(np.linalg.norm(nd, axis=1, keepdims=True), 1e-6)
    if it > 6:
        upw = nd[:, 1] > 0
        nd[upw, 1] = 0; nd /= np.maximum(np.linalg.norm(nd, axis=1, keepdims=True), 1e-6); Q = np.where(upw[:, None], P + STEP * nd, Q)
    D_ = np.where(alive[:, None], nd, D_); P = np.where(alive[:, None], Q, P)
    # 길이: 뿌리에서 4cm 아래부터 사진 확인
    chk = alive & (roots[:, 1] - P[:, 1] > 4) | (alive & isbang)
    if chk.any():
        m_ = np.where(chk)[0]
        if it % 1 == 0:
            h_, f_, mv_ = steer(P[m_])
            if isbang.any(): mv_[isbang[m_]] = 0; f_ = np.where(isbang[m_], h_, f_)
            P[m_] += mv_ * (~h_)[:, None]
            miss[m_] = np.where(f_, 0, miss[m_] + STEP)
    alive &= (miss < (1.6 if bangs else 2.5)) & (P[:, 1] > 55)
    paths.append(P.copy())
    if not alive.any(): break
paths = np.array(paths)  # (S, N, 3)
# 카드마다 끝(마지막으로 살아있던 단계)
alive_hist = np.zeros(paths.shape[:2], bool)
# 다시 계산: 경로가 멈춘 단계 = 연속 같은 점이 시작된 곳
mv = np.linalg.norm(np.diff(paths, axis=0), axis=2) > 1e-6
nseg = mv.sum(0)
keepc = nseg >= 3
print('짧아서 버린 카드', (~keepc).sum())
# ---- 카드 메시 + 아틀라스
TW, TH = 2048, 2048; PXW = 24; PXCM = float(st.get('pxcm', 8.0)); CAPW = 512
cards = [i for i in np.where(keepc)[0]]
lens = [nseg[i] + 1 for i in cards]
tot = sum(l * STEP * PXCM for l in lens)
cols_avail = (TW - CAPW) // PXW
PXCM = min(PXCM, cols_avail * TH * 0.9 / max(tot / PXCM, 1))
print('px/cm', round(PXCM, 2))
Vs, UVs, Is, Ls, TEX = [], [], [], [], []
cx, cy = 0, 0; nv = 0
rng2 = np.random.default_rng(n * 31)
atlas = np.zeros((TH, TW, 4), np.float32)
for ci, i in enumerate(cards):
    L = nseg[i] + 1; path = paths[:L, i]
    # 부드럽게
    for _ in range(2): path[1:-1] = path[1:-1] * 0.5 + (path[:-2] + path[2:]) * 0.25
    t = np.gradient(path, axis=0); t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-6)
    c, nn = closest(path); o = path - c; o /= np.maximum(np.linalg.norm(o, axis=1, keepdims=True), 1e-6)
    o = o - t * (o * t).sum(1, keepdims=True); o /= np.maximum(np.linalg.norm(o, axis=1, keepdims=True), 1e-6)
    w = np.cross(t, o); w /= np.maximum(np.linalg.norm(w, axis=1, keepdims=True), 1e-6)
    s = np.linspace(0, 1, L)[:, None]
    hw = HW * (1.0 - 0.25 * s) * np.minimum(1, 0.5 + s * 6)  # 뿌리 쪽은 좁게, 끝은 조금 가늘게
    # 물결: 옆으로 살짝
    amp, wl = st.get('wave', [0.0, 6.0]); ph0 = rng2.random() * 6.28
    arc = np.arange(L) * STEP
    path2 = path + w * (amp * np.sin(arc / wl * 6.28 + ph0) * np.clip(arc / 10, 0, 1))[:, None]
    left = path2 - w * hw; right = path2 + w * hw; mid = path2 + o * (0.25 * hw / HW)
    V = np.stack([left, mid, right], 1).reshape(-1, 3)
    hpx = int(np.ceil(L * STEP * PXCM))
    if cy + hpx > TH: cx += PXW; cy = 0
    if cx + PXW > TW - CAPW: raise SystemExit('아틀라스 부족')
    u = (cx + np.array([1, PXW / 2, PXW - 1])) / TW
    v = (cy + np.arange(L) * STEP * PXCM) / TH
    UV = np.stack([np.tile(u, L), 1 - np.repeat(v, 3)], 1)
    a_ = np.arange(L - 1)[:, None] * 3 + np.array([0, 1])[None]  # 왼쪽 두 칸
    tri = []
    for k_ in (0, 1):
        a0 = np.arange(L - 1) * 3 + k_; tri.append(np.stack([a0, a0 + 3, a0 + 1], 1)); tri.append(np.stack([a0 + 1, a0 + 3, a0 + 4], 1))
    Vs.append(V); UVs.append(UV); Is.append(np.concatenate(tri) + nv); Ls.append(np.full(len(V), 0)); nv += len(V)
    # 굽기: 텍셀 줄마다 경로 보간
    rows_ = np.clip((np.arange(hpx) + 0.5) / PXCM / STEP, 0, L - 1.001); r0 = rows_.astype(int); fr = rows_ - r0
    pc = path2[r0] * (1 - fr[:, None]) + path2[r0 + 1] * fr[:, None]
    wc = w[r0] * (1 - fr[:, None]) + w[r0 + 1] * fr[:, None]; oc = o[r0] * (1 - fr[:, None]) + o[r0 + 1] * fr[:, None]
    hwc = hw[r0, 0] * (1 - fr) + hw[r0 + 1, 0] * fr
    xs_ = (np.arange(PXW) + 0.5) / PXW * 2 - 1
    pt = pc[:, None] + wc[:, None] * (xs_[None, :, None] * hwc[:, None, None])
    col, wsum = hair_col(pt.reshape(-1, 3), np.repeat(oc, PXW, 0))
    col = col.reshape(hpx, PXW, 3); known = (wsum > 1e-4).reshape(hpx, PXW)
    # 가닥 무늬
    ns = 14; sx_ = rng2.random(ns) * PXW; swd = 0.7 + rng2.random(ns) * 1.0; sb = 0.8 + rng2.random(ns) * 0.4
    tip = hpx * (1 - rng2.random(ns) * 0.22 * min(1, 40 / max(1, L * STEP)) - 0.01)
    yy = np.arange(hpx)[:, None]; xx = np.arange(PXW)[None, :] + 0.5
    al = np.zeros((hpx, PXW)); br = np.zeros((hpx, PXW))
    for k_ in range(ns):
        prof = np.exp(-((xx - sx_[k_]) / swd[k_]) ** 2)
        taper = np.clip((tip[k_] - yy) / (0.12 * hpx + 4), 0, 1)
        a = prof * taper; al = np.maximum(al, a); br = np.where(a >= al, sb[k_], br)
    edge = np.clip(1.6 - np.abs(xx / PXW * 2 - 1) * 1.6, 0, 1)  # 카드 옆 가장자리는 옅게
    base = np.clip((tip.max() - yy) / (0.3 * hpx + 4), 0, 1) * 0.85 * edge
    al = np.clip(np.maximum(al, base), 0, 1) * np.clip((yy + 1) / (1.5 * PXCM), 0, 1)  # 뿌리 쪽은 서서히 나타남
    shade = (0.72 + 0.14 * rlay[i]) * br  # 안쪽 겹은 어둡게
    atlas[cy:cy + hpx, cx:cx + PXW, :3][known] = (col * shade[..., None])[known]
    atlas[cy:cy + hpx, cx:cx + PXW, 3] = al * 255
    cy += hpx + 2
# 모르는 색 채우기: 머리 평균색
known_all = atlas[..., :3].sum(2) > 0
mean_col = atlas[..., :3][known_all & (atlas[..., 3] > 128)].mean(0) if known_all.any() else np.array([40, 30, 25])
atlas[..., :3][~known_all] = mean_col
# ---- 두피 덮개 (머리 겉면 + 0.15cm, 사진에서 머리카락 자리)
headT = T[(wh[T] > 0.5).all(1)]
vsc = np.zeros(len(Va), bool); vsc[hv[scalp]] = True
capT = headT[vsc[headT].sum(1) >= 2]
cv_ = np.unique(capT); remap = -np.ones(len(Va), int); remap[cv_] = np.arange(len(cv_))
Pc = Va[cv_] + HN[cv_] * 0.15; Ic = remap[capT]
cdome = np.array([0, eye_y - 2, cz])
dd = Pc - cdome; phi_ = np.arctan2(dd[:, 0], dd[:, 2]); el = np.arcsin(np.clip(dd[:, 1] / np.linalg.norm(dd, axis=1), -1, 1))
uc = (phi_ + np.pi) / (2 * np.pi); vc = np.clip((np.pi / 2 - el) / (np.pi * 0.75), 0, 1)
UVc = np.stack([(TW - CAPW + uc * (CAPW - 2) + 1) / TW, 1 - (vc * (CAPW - 2) + 1) / TH], 1)
# 덮개 텍스처: 각 텍셀 방향의 머리 겉면 점
CS = 128; gy, gx = np.mgrid[0:CS, 0:CS]; ph_t = (gx + 0.5) / CS * 2 * np.pi - np.pi; el_t = np.pi / 2 - (gy + 0.5) / CS * np.pi * 0.75
dirs = np.stack([np.cos(el_t) * np.sin(ph_t), np.sin(el_t), np.cos(el_t) * np.cos(ph_t)], -1).reshape(-1, 3)
loc, ri, _ = headm.ray.intersects_location(np.tile(cdome, (len(dirs), 1)), dirs, multiple_hits=False)
pcap = cdome + dirs * 9.0; pcap[ri] = loc
ccol, cw = hair_col(pcap + dirs * 0.5, dirs)
ccol = cv2.resize(bake.fill(ccol.reshape(CS, CS, 3), (cw > 1e-4).reshape(CS, CS)), (CAPW, CAPW), interpolation=cv2.INTER_CUBIC)
noise = cv2.GaussianBlur(rng2.random((CAPW, CAPW)).astype(np.float32), (0, 0), sigmaX=0.6, sigmaY=4)
noise = (noise - noise.mean()) / (noise.std() + 1e-6)
atlas[:CAPW, TW - CAPW:, :3] = ccol * np.clip(0.68 + 0.08 * noise, 0.5, 0.9)[..., None]
atlas[:CAPW, TW - CAPW:, 3] = 255
cv2.imwrite(f'{D}/tex_hair.png', np.clip(atlas, 0, 255).astype(np.uint8))
Pall = np.concatenate(Vs + [Pc]); UVall = np.concatenate(UVs + [UVc]); Iall = np.concatenate(Is + [Ic + nv]); Lall = np.concatenate(Ls + [np.zeros(len(Pc), int)])
print('머리 점', len(Pall), '삼각형', len(Iall))
np.savez(f'{D}/hairshell.npz', P=Pall, UV=UVall, I=Iall, layer=Lall, eye_y=eye_y, hc=hc)
