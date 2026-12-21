# 머리카락 v4: 가르마(정수리)에서 두피를 따라 내려와, 사진 머리 윤곽 안쪽의 "안내 면"을 타고 같은 둘레각(φ)으로 늘어지는 리본(카드) 여러 겹.
#  - 안내 면 반지름: 몸(팔 제외) 겉면 + 간격 ~ 사진 머리 윤곽 사이, 겹마다 비율 (0.55 / 0.78 / 0.97)
#  - 있음 지도 pres(y, φ): 그 자리를 가장 잘 보는 사진(얼굴·앞·옆·뒤)에서 머리카락인지 → 각 φ 줄기가 끝나는 높이
#  - 어깨 등에서 줄기가 끊기면 가까운 φ(±24°)에 이어지는 줄기가 있으면 그쪽으로 옮겨 감
#  - 텍스처·두피 덮개는 hairstrand.py 와 같음 → d<n>/hairshell.npz, tex_hair.png
import sys, numpy as np, cv2, trimesh
_src = open('/home/user/ly/hairstrand.py').read()
exec(_src[:_src.index('# 앞머리: 얼굴 사진')])
from scipy.ndimage import gaussian_filter1d
DPHI = 2.0; PHI = np.radians(np.arange(0, 360, DPHI)); NP = len(PHI); sx, cxp = np.sin(PHI), np.cos(PHI)
y0 = eye_y + float(st.get('ring_top', 3.0))  # 이 높이부터 아래는 안내 면, 위는 두피
valid = [i for i, e in enumerate(ext) if e[0] is not None and e[2] is not None]
y_bot = ys[valid[-1]]
rows = np.arange(y0, max(y_bot - 3, 55), -0.5)
def body_r_all(y):
    o = np.tile([0.0, y, cz], (NP, 1)); d = np.stack([sx, np.zeros(NP), cxp], 1)
    loc, ri, _ = coll.ray.intersects_location(o, d, multiple_hits=True)
    r = np.zeros(NP)
    if len(ri): np.maximum.at(r, ri, np.linalg.norm(loc - o[ri], axis=1))
    return r
RB = np.array([body_r_all(y) for y in rows])
RB = np.maximum(RB, gaussian_filter1d(RB, 1.0, axis=1, mode='wrap'))
# 사진 윤곽 (hairstrand 의 sil_r 과 같은 초타원)
EX = np.array([[np.nan if v is None else v for v in e] for e in ext], float)
for k_ in range(4):
    ok = ~np.isnan(EX[:, k_])
    EX[:, k_] = np.interp(np.arange(len(ys)), np.where(ok)[0], EX[ok, k_]) if ok.any() else [-8, 8, cz - 10, cz + 8][k_]
yv = ys[::-1]; EXv = EX[::-1]
RR = np.zeros_like(RB)
for i, y in enumerate(rows):
    xl, xr, zb, zf = [np.interp(y, yv, EXv[:, k_]) for k_ in range(4)]
    a = np.where(sx >= 0, max(xr, 1.5), max(-xl, 1.5)); b = np.where(cxp >= 0, max(zf - cz, 1.5), max(cz - zb, 1.5))
    RR[i] = 1 / ((np.abs(sx) / a) ** 2.4 + (np.abs(cxp) / b) ** 2.4) ** (1 / 2.4)
RR = gaussian_filter1d(gaussian_filter1d(RR, 2, axis=0, mode='nearest'), 2, axis=1, mode='wrap')
G0 = np.where(rows[:, None] > eye_y - 12, 0.35, 0.6) * np.ones((1, NP))
RR = np.maximum(RR, RB + G0 + 0.6)
# ---- 있음 지도: 바깥 겹(윤곽 위) 점을 사진에서
Pout = np.stack([sx[None] * RR, np.repeat(rows[:, None], NP, 1), cz + cxp[None] * RR], -1)
hh, kn = hair_here(Pout.reshape(-1, 3)); pres = hh.reshape(len(rows), NP).astype(np.float32)
# 안쪽 겹 위치(몸에 가까운 곳)에서도 확인 (앞에서 보면 몸 옆 머리)
Pin = np.stack([sx[None] * (RB + G0 + 0.5), np.repeat(rows[:, None], NP, 1), cz + cxp[None] * (RB + G0 + 0.5)], -1)
hi_, _ = hair_here(Pin.reshape(-1, 3)); pres = np.maximum(pres, hi_.reshape(len(rows), NP) * 0.8)
presb = cv2.GaussianBlur(np.concatenate([pres[:, -6:], pres, pres[:, :6]], 1), (0, 0), sigmaX=1.2, sigmaY=1.5)[:, 6:-6]
PR = presb > 0.45
# ---- 두피 길: 정수리(가르마 뒤끝)에서 φ 방향으로 머리 겉면을 따라 y0 고리까지
c_top = np.array([part_x, top_y + 2, cz - 1.0])
def head_hit(o, d):
    loc, ri, _ = headm.ray.intersects_location(o, d, multiple_hits=False)
    out = o + d * 9.0; out[ri] = loc; return out
cdome = np.array([0, y0 - 1.0, cz])
def scalp_path(phi, off):
    """정수리 → φ 방향 고리 y0 까지 두피 위 점들 (겉면 + off)"""
    ring = np.array([np.sin(phi) * RB[0, int(round(np.degrees(phi) / DPHI)) % NP], y0, cz + np.cos(phi) * RB[0, int(round(np.degrees(phi) / DPHI)) % NP]])
    a = c_top - cdome; b = ring - cdome; a /= np.linalg.norm(a); b /= np.linalg.norm(b)
    ang = np.arccos(np.clip(a @ b, -1, 1)); L = max(3, int(ang * 9.5 / STEP))
    t = np.linspace(0, 1, L)[:, None]
    d = (np.sin((1 - t) * ang) * a + np.sin(t * ang) * b) / np.sin(ang)
    hp = head_hit(np.tile(cdome, (L, 1)), d)
    return hp + d * off
# 두피 머리카락 자리 (두피 덮개와 같은 판정): 길 위 점이 머리카락 자리인지
sc_tree = cKDTree(SP_)
def on_scalp_hair(p):
    dd, _ = sc_tree.query(p); return dd < 1.6
# ---- 앞쪽 가닥은 얼굴 사진 이마 높이에서 머리카락이 처음 나오는 곳(옆)으로 넘김: 이마 위에 가닥 끝이 줄지어 서지 않게
y_fh = eye_y + float(st.get('fh_y', 4.0))
xs_f = np.arange(0, 14, 0.25)
def front_z(x):
    loc, ri, _ = headm.ray.intersects_location(np.stack([x, np.full_like(x, y_fh), np.full_like(x, cz + 40)], 1), np.tile([0, 0, -1.0], (len(x), 1)), multiple_hits=False)
    z = np.full(len(x), cz + 4.0); z[ri] = loc[:, 2]; return z
zf_ = front_z(xs_f)
def sweep(phi):
    ph = (phi + np.pi) % (2 * np.pi) - np.pi
    if abs(ph) > np.radians(75): return phi
    sg = 1.0 if ph >= 0 else -1.0
    x0 = abs(np.sin(ph)) * 8.0
    k0 = int(np.searchsorted(xs_f, x0)); xx = xs_f[k0:]
    if not len(xx): return phi
    c_, ins_, _ = classes('face', np.stack([sg * xx, np.full_like(xx, y_fh), zf_[k0:] + 0.4], 1))
    hit = np.where((c_ == 1) & ins_)[0]
    if not len(hit) or hit[0] == 0: return phi
    xh = xx[hit[0]] + 0.6
    return np.arctan2(sg * xh, np.interp(xh, xs_f, zf_) - cz) % (2 * np.pi)
# ---- 카드 만들기: 겹마다 φ 를 엇갈려
LFR = st.get('fill', [0.55, 0.78, 0.97]); OFF = st.get('offs', [0.25, 0.6, 0.95])
CARDW = float(st.get('card_w', 3.0))
card_paths, card_lay, card_end = [], [], []
for li in range(len(LFR)):
    r_mid = np.median(RR[len(rows) // 3]); dphi = np.degrees(CARDW * 0.7 / r_mid)
    phis = np.radians(np.arange(0, 360, dphi) + li * dphi / 3 + (n % 5))
    for phi in phis:
        phi = sweep(phi)
        sp = scalp_path(phi, OFF[li])
        hs = on_scalp_hair(sp - (sp - cdome) / np.linalg.norm(sp - cdome, axis=1, keepdims=True) * OFF[li])
        # 정수리에서 시작해서 두피 머리카락 자리가 끝나면(이마 머리선) 거기서 끝
        if not hs[: max(2, len(hs) // 3)].any(): continue
        first = int(np.argmax(hs)); cut = len(hs)
        miss = 0
        for k_ in range(first, len(hs)):
            miss = 0 if hs[k_] else miss + 1
            if miss * STEP > 1.5: cut = k_ - int(1.5 / STEP); break
        path = list(sp[first:cut]); end_sc = cut < len(hs)
        if end_sc and len(path) >= 3:
            # 이마·관자 머리선에서 끝나는 카드: 끝 3cm 를 두피 쪽(0.15cm)으로 내려 붙임 (머리선에 카드 끝이 떠서 앞머리처럼 보이던 것)
            pa = np.array(path); dh = (pa - cdome) / np.linalg.norm(pa - cdome, axis=1, keepdims=True)
            wr = np.clip((np.arange(len(pa)) - (len(pa) - 1 - 3.0 / STEP)) / (3.0 / STEP), 0, 1); wr = wr * wr * (3 - 2 * wr)
            path = list(pa - dh * ((OFF[li] - 0.15) * wr)[:, None])
        if cut == len(hs):
            # 안내 면 줄기
            j = int(round(np.degrees(phi) / DPHI)) % NP; jf = float(j); gapc = 0; col_ = []
            for i in range(len(rows)):
                jj = int(round(jf)) % NP
                if not PR[i, jj]:
                    # 가까운 φ 로 옮김 (±24°, 아래 3cm 에 줄기가 이어지는 곳)
                    i2 = min(len(rows) - 1, i + 6); cand = [(abs(dj), dj) for dj in range(-12, 13) if PR[i, (jj + dj) % NP] and PR[i2, (jj + dj) % NP]]
                    if cand: jf += np.clip(min(cand)[1], -1.0, 1.0)  # 줄마다 2° 까지
                    else:
                        gapc += 1
                        if gapc * 0.5 > 2.0: break
                else: gapc = 0
                jj = int(round(jf)) % NP; phj = np.radians(jf * DPHI)
                ramp = np.clip((y0 - rows[i]) / float(st.get('ramp', 9.0)), 0, 1); ramp = ramp * ramp * (3 - 2 * ramp)
                lb = RB[i, jj] + G0[i, jj] + OFF[li] * 0.5
                col_.append((phj, rows[i], lb + (RR[i, jj] - RB[i, jj] - G0[i, jj]) * LFR[li] * ramp, lb))
            while gapc > 0 and len(col_) > 1: col_.pop(); gapc -= 1
            if col_:
                ph_c, y_c, r_c, lb_c = map(np.array, zip(*col_)); r_c = np.maximum(r_c, lb_c)
                # 줄마다 반지름이 갑자기 바뀌지 않게: 아래가 넓어지면 위에서부터 미리 (기울기 1.1), 안으로는 천천히 (0.5)
                for k_ in range(len(r_c) - 2, -1, -1): r_c[k_] = max(r_c[k_], r_c[k_ + 1] - 1.1 * 0.5)
                for k_ in range(1, len(r_c)): r_c[k_] = max(r_c[k_], r_c[k_ - 1] - 0.5 * 0.5)
                # 두피 길 끝(머리 겉면)에서 시작하므로 첫 줄도 두피 쪽으로 이어지게
                path += list(np.stack([np.sin(ph_c) * r_c, y_c, cz + np.cos(ph_c) * r_c], 1))
        path = np.array(path)
        if len(path) < 4: continue
        # 같은 간격(STEP)으로 다시 나눔
        seg = np.linalg.norm(np.diff(path, axis=0), axis=1); s_ = np.concatenate([[0], np.cumsum(seg)])
        ss = np.arange(0, s_[-1], STEP)
        path = np.stack([np.interp(ss, s_, path[:, k_]) for k_ in range(3)], 1)
        card_paths.append(path); card_lay.append(li); card_end.append(end_sc)
# 외톨이 가닥 끝 자르기: 어깨 아래에서 다른 카드가 3cm 안에 둘 미만이면 거기서 끝
allp = np.concatenate(card_paths); cid = np.concatenate([np.full(len(p), i) for i, p in enumerate(card_paths)])
tr_ = cKDTree(allp); sh_cut = R.bind['Bip01_L_UpperArm'][1, 3] + 2
for i, p in enumerate(card_paths):
    low = np.where(p[:, 1] < sh_cut)[0]
    if not len(low): continue
    nb = tr_.query_ball_point(p[low], 3.0)
    cnt = np.array([len(set(cid[b]) - {i}) for b in nb])
    bad = np.where(cnt < 2)[0]
    if len(bad): card_paths[i] = p[:max(4, low[bad[0]])]
print('카드', len(card_paths), '평균 길이 cm', round(np.mean([len(p) for p in card_paths]) * STEP, 1))
rlay = np.array(card_lay); N = len(card_paths)
nseg = np.array([len(p) - 1 for p in card_paths]); keepc = nseg >= 3
Lmax = nseg.max() + 1; paths = np.zeros((Lmax, N, 3))
for i, p in enumerate(card_paths): paths[:len(p), i] = p; paths[len(p):, i] = p[-1]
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
TXP, TXC, TXK, TXS, TXA = [], [], [], [], []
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
    MS = int(st.get('mesh_every', 2)); rsel = np.unique(np.concatenate([np.arange(0, L, MS), [L - 1]])); Lm = len(rsel)
    V = np.stack([left, mid, right], 1)[rsel].reshape(-1, 3)
    hpx = int(np.ceil(L * STEP * PXCM))
    if cy + hpx > TH: cx += PXW; cy = 0
    if cx + PXW > TW - CAPW: raise SystemExit('아틀라스 부족')
    u = (cx + np.array([1, PXW / 2, PXW - 1])) / TW
    v = (cy + rsel * STEP * PXCM) / TH
    UV = np.stack([np.tile(u, Lm), 1 - np.repeat(v, 3)], 1)
    tri = []
    for k_ in (0, 1):
        a0 = np.arange(Lm - 1) * 3 + k_; tri.append(np.stack([a0, a0 + 3, a0 + 1], 1)); tri.append(np.stack([a0 + 1, a0 + 3, a0 + 4], 1))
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
    ns = int(st.get('strands', 22)); sx_ = rng2.random(ns) * PXW; swd = 0.5 + rng2.random(ns) * 0.8; sb = 0.7 + rng2.random(ns) * 0.6
    tip = hpx * (1 - rng2.random(ns) * 0.22 * min(1, 40 / max(1, L * STEP)) - 0.01)
    if card_end[i]: tip = hpx - 1 - rng2.random(ns) * 0.35 * PXCM  # 머리선 끝: 가닥 끝이 들쭉날쭉하지 않게 거의 같은 길이
    yy = np.arange(hpx)[:, None]; xx = np.arange(PXW)[None, :] + 0.5
    al = np.zeros((hpx, PXW)); br = np.zeros((hpx, PXW))
    for k_ in range(ns):
        prof = np.exp(-((xx - sx_[k_]) / swd[k_]) ** 2)
        taper = np.clip((tip[k_] - yy) / ((0.5 * PXCM + 2) if card_end[i] else (0.12 * hpx + 4)), 0, 1)
        a = prof * taper; al = np.maximum(al, a); br = np.where(a >= al, sb[k_], br)
    edge = np.clip(1.6 - np.abs(xx / PXW * 2 - 1) * 1.6, 0, 1)  # 카드 옆 가장자리는 옅게
    base = np.clip((tip.max() - yy) / (0.3 * hpx + 4), 0, 1) * float(st.get('fill_a', 0.55)) * edge
    al = np.clip(np.maximum(al, base), 0, 1) * np.clip((yy + 1) / (1.5 * PXCM), 0, 1)  # 뿌리 쪽은 서서히 나타남
    shade = (0.72 + 0.14 * rlay[i]) * br  # 안쪽 겹은 어둡게
    atlas[cy:cy + hpx, cx:cx + PXW, :3][known] = (col * shade[..., None])[known]
    TXP.append(pt.reshape(-1, 3)); TXC.append(col.reshape(-1, 3)); TXK.append(known.ravel()); TXS.append(shade.ravel()); TXA.append((cy, cx, hpx))
    atlas[cy:cy + hpx, cx:cx + PXW, 3] = al * 255
    cy += hpx + 2
# 모르는 색 채우기: 머리 평균색
# 사진에서 색을 못 읽은 텍셀: 3D 로 가장 가까운 읽은 텍셀 색 (평균색으로 칠하면 어두운 판처럼 보임)
_P = np.concatenate(TXP); _C = np.concatenate(TXC); _K = np.concatenate(TXK)
if _K.any() and (~_K).any():
    _kt = cKDTree(_P[_K][::3]); _, _j = _kt.query(_P[~_K]); _C[~_K] = _C[_K][::3][_j]
_o = 0
for (cy_, cx_, hp_), sh_ in zip(TXA, TXS):
    m_ = hp_ * PXW; cb_ = _C[_o:_o + m_].reshape(hp_, PXW, 3).astype(np.float32)
    # 카드 안 색은 길이 방향으로 부드럽게 (사진마다 밝기가 달라 덩어리 얼룩으로 보이던 것), 가닥 무늬는 shade 가 맡음
    cb_ = cv2.GaussianBlur(cb_, (0, 0), sigmaX=float(st.get('col_blur_x', 4.0)), sigmaY=float(st.get('col_blur_y', 1.2)) * PXCM, borderType=cv2.BORDER_REFLECT)
    atlas[cy_:cy_ + hp_, cx_:cx_ + PXW, :3] = cb_ * sh_.reshape(hp_, PXW)[..., None]; _o += m_
known_all = atlas[..., :3].sum(2) > 0
mean_col = atlas[..., :3][known_all & (atlas[..., 3] > 128)].mean(0) if known_all.any() else np.array([40, 30, 25])
atlas[..., :3][~known_all] = mean_col
# ---- 두피 덮개 (머리 겉면 + 0.15cm, 사진에서 머리카락 자리)
headT = T[(wh[T] > 0.5).all(1)]
vsc = np.zeros(len(Va), bool); vsc[hv[scalp]] = True
# 두피 판정을 머리 겉면에서 부드럽게 (삼각형 계단 모양 머리선 → 둥근 선), 덮개 삼각형은 조금 넓게 잡고 경계는 텍스처 알파로
import scipy.sparse as _sp
_hv = np.unique(headT); _e = np.concatenate([headT[:, [0, 1]], headT[:, [1, 2]], headT[:, [2, 0]]])
_A = _sp.coo_matrix((np.ones(len(_e) * 2), (np.concatenate([_e[:, 0], _e[:, 1]]), np.concatenate([_e[:, 1], _e[:, 0]]))), shape=(len(Va), len(Va))).tocsr()
_A.data[:] = 1; _deg = np.maximum(np.asarray(_A.sum(1)).ravel(), 1)
scs = vsc.astype(float)
for _ in range(int(st.get('cap_smooth', 5))): scs = 0.5 * scs + 0.5 * (_A @ scs) / _deg
scs[Va[:, 1] > top_y - 3] = 1.0
capT = headT[(scs[headT] > 0.2).any(1)]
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
atlas[:CAPW, TW - CAPW:, :3] = ccol * np.clip(0.68 + 0.16 * noise, 0.4, 0.95)[..., None]
_ht = cKDTree(Va[_hv]); _dq, _iq = _ht.query(pcap, k=4); _wq = 1 / np.maximum(_dq, 1e-3)
_sa = (scs[_hv][_iq] * _wq).sum(1) / _wq.sum(1); _sa[np.setdiff1d(np.arange(len(dirs)), ri)] = 0
_sa = cv2.resize(_sa.reshape(CS, CS).astype(np.float32), (CAPW, CAPW), interpolation=cv2.INTER_LINEAR)
atlas[:CAPW, TW - CAPW:, 3] = np.clip((_sa - 0.3) / 0.25, 0, 1) * 255
cv2.imwrite(f'{D}/tex_hair.png', np.clip(atlas, 0, 255).astype(np.uint8))
Pall = np.concatenate(Vs + [Pc]); UVall = np.concatenate(UVs + [UVc]); Iall = np.concatenate(Is + [Ic + nv]); Lall = np.concatenate(Ls + [np.zeros(len(Pc), int)])
print('머리 점', len(Pall), '삼각형', len(Iall))
np.savez(f'{D}/hairshell.npz', P=Pall, UV=UVall, I=Iall, layer=Lall, eye_y=eye_y, hc=hc)
