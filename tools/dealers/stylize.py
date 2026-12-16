# 얼굴 텍스처를 게임 그림체로: 사진 명암·모공·잡티는 빼고, 사진에서 특징(눈썹, 눈매 선, 입술, 콧구멍, 점)만 깨끗하게 다시 칠함
# 사용: stylize.py <head in.jpg> <out.jpg> [debug.jpg]
# 사진 얼굴은 face.py 가 Female_Adult_08 앞모습 랜드마크에 맞춰 붙이므로, 이목구비 자리는 모든 딜러가 같은 UV 자리(uv_lm.json)
import sys, json, os, numpy as np, cv2
HERE = os.path.dirname(os.path.abspath(__file__))
src, dst = sys.argv[1:3]
T = cv2.imread(src); S = T.shape[0]
k = S / 1024
LM = np.array(json.load(open(f'{HERE}/uv_lm.json')), np.float32) * k
SK = cv2.resize(cv2.imread(f'{HERE}/f08_skin.png', 0), (S, S)) > 127   # Female_Adult_08 자체의 피부 자리 (머리카락·눈알 섬 제외)
lab = cv2.cvtColor(T, cv2.COLOR_BGR2LAB).astype(np.float32)
L = lab[..., 0]
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def poly(idx, grow=0, close=True):
    m = np.zeros((S, S), np.uint8); cv2.fillPoly(m, [np.int32(LM[idx])], 1)
    if grow > 0: m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * grow + 1, 2 * grow + 1)))
    if grow < 0: m = cv2.erode(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (-2 * grow + 1, -2 * grow + 1)))
    return m.astype(bool)
def _hull_idx(idx):
    h = cv2.convexHull(LM[idx].astype(np.float32), returnPoints=False).reshape(-1)
    return [idx[i] for i in h]
BROW_L = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46]; BROW_R = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276]
EYE_L = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]
EYE_R = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466]
UP_L = [33, 246, 161, 160, 159, 158, 157, 173, 133]; UP_R = [263, 466, 388, 387, 386, 385, 384, 398, 362]
LIP_O = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
LIP_I = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95]
NOSE = [98, 97, 2, 326, 327, 294, 278, 344, 440, 275, 4, 45, 220, 115, 48, 64]
OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
g = lambda r: max(1, int(round(r * k)))
brow = poly(_hull_idx(BROW_L), g(7)) | poly(_hull_idx(BROW_R), g(7))
eye_in = poly(EYE_L, g(1)) | poly(EYE_R, g(1))           # 눈꺼풀 안쪽(눈알 둘레): 원래 그대로
eye_band = (poly(EYE_L, g(9)) | poly(EYE_R, g(9))) & ~eye_in
lips = poly(LIP_O, g(1)); lip_in = poly(LIP_I, 0)
nose = poly(_hull_idx(NOSE), g(6))
corner = np.zeros((S, S), np.uint8)
for c in LM[[61, 291]]: cv2.circle(corner, (int(c[0]), int(c[1])), g(18), 1, -1)
face = poly(_hull_idx([46, 276, 50, 280, 205, 425, 152, 148, 377]), g(30)) & ~poly(LIP_O, g(10)) & ~poly(EYE_L, g(22)) & ~poly(EYE_R, g(22)) & ~corner.astype(bool) & ~poly(_hull_idx([55, 285, 133, 362, 6, 168, 193, 417]), g(12))  # 점 찾을 얼굴 앞쪽
feat = brow | eye_band | eye_in | lips | nose
# 1) 피부 바탕: 뺨 색을 기준으로, 큰 얼룩(갈색 띠, 사진 그림자)은 눌러 한 톤으로
CHEEK = [50, 280, 205, 425, 101, 330, 118, 347, 187, 411]
pts = np.concatenate([lab[int(y) - g(8):int(y) + g(8), int(x) - g(8):int(x) + g(8)].reshape(-1, 3) for x, y in LM[CHEEK]])
ref = np.median(pts, 0)
d = lab - ref
d[..., 0] = np.clip(d[..., 0], -9, 7); d[..., 1:] = np.clip(d[..., 1:], -3.5, 3.5)
w = (SK & ~feat).astype(np.float32)
def nblur(a, w, s):
    num = cv2.GaussianBlur(a * w[..., None] if a.ndim == 3 else a * w, (0, 0), s); den = cv2.GaussianBlur(w, (0, 0), s)
    return num / np.maximum(den, 1e-4)[..., None] if a.ndim == 3 else num / np.maximum(den, 1e-4)
field = ref + nblur(d, w, 22 * k)
# 아주 약한 굴곡만 남김 (사진 명암의 1/5)
Lb = cv2.bilateralFilter(L, g(9), 18, 6 * k)
mid = np.clip(Lb - cv2.GaussianBlur(Lb, (0, 0), 10 * k), -8, 8)
skin = field.copy(); skin[..., 0] += 0.2 * mid
# 볼 터치: 뺨에 옅은 분홍 (사진 뺨이 붉을수록 조금 더)
blush = np.zeros((S, S), np.float32)
for c in (LM[205], LM[425]):
    cv2.circle(blush, (int(c[0]), int(c[1])), g(24), 1, -1)
blush = cv2.GaussianBlur(blush, (0, 0), 12 * k)
bk = np.clip((np.median(lab[..., 1][blush > 0.5]) - ref[1]) / 5, 0.35, 1.0) if (blush > 0.5).any() else 0.5
skin[..., 1] += 5.5 * bk * blush; skin[..., 0] -= 1.5 * bk * blush
out = lab.copy()
m = cv2.GaussianBlur(SK.astype(np.float32), (0, 0), 1.2 * k)[..., None]
out = out * (1 - m) + skin * m
# 2) 어두운 특징(눈썹, 눈매 선, 콧구멍)을 사진에서 뽑아 깨끗한 모양으로
#    넓은 그늘(눈두덩, 코 옆)은 빼고 가는 선·점만: 주변(σ 6)보다 어두운 정도로 찾음
Ls = cv2.bilateralFilter(L, g(7), 25, 3 * k)
Dl = cv2.GaussianBlur(Ls, (0, 0), 6 * k) - Ls
D = np.minimum(Dl * 1.6, field[..., 0] - Ls)
def shape(a, lo, hi, blur=0.8, op=2):
    a = ss(lo, hi, a)
    a = cv2.morphologyEx(a, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (g(op), g(op))))
    a = cv2.GaussianBlur(a, (0, 0), blur * k)
    return ss(0.25, 0.75, a)
def paint(region, a, strength, dl=0, col=None):
    global out
    a = a * cv2.GaussianBlur(region.astype(np.float32), (0, 0), 2 * k)
    sel = a > 0.6
    if sel.sum() < 5: return
    if col is None: col = np.median(lab[sel], 0); col[0] += dl
    out = out * (1 - (a * strength)[..., None]) + col * (a * strength)[..., None]
def keep(a, n=1, seed=None, minfrac=0.0):
    # 조각 정리: 가장 큰 덩어리 n개만 (seed 가 있으면 seed 에 닿는 덩어리만)
    b = (a > 0.4).astype(np.uint8)
    cnt, cl, st, _ = cv2.connectedComponentsWithStats(b)
    if cnt <= 1: return a
    ids = list(range(1, cnt))
    if seed is not None: ids = [i for i in ids if (seed & (cl == i)).any()]
    ids = sorted(ids, key=lambda i: -st[i, 4])[:n] if n else ids
    mk = np.isin(cl, ids).astype(np.float32)
    mk = cv2.dilate(mk, np.ones((g(3), g(3)), np.uint8))
    return a * mk
def smooth(a, r=2.0):
    a = cv2.morphologyEx(a, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (g(5), g(5))))
    return ss(0.35, 0.65, cv2.GaussianBlur(a, (0, 0), r * k))
ba = []
for side in (BROW_L, BROW_R):
    reg = poly(_hull_idx(side), g(7))
    a = keep(shape(D, 7, 20, 1.0, 3) * reg, 1)
    ba.append((reg, cv2.GaussianBlur(smooth(a, 1.8), (0, 0), 0.6 * k)))
bsel = (ba[0][1] + ba[1][1]) > 0.6
bcol = np.median(lab[bsel], 0) + [6, 0, 0] if bsel.sum() > 5 else None
for reg, a in ba: paint(reg, a, 0.88, col=bcol)
# 눈매: 윗눈꺼풀 쪽은 또렷하게, 아래쪽은 옅게
cy = np.zeros((S, S), bool)
for E in (EYE_L, EYE_R):
    P = LM[E]; up = poly(E, g(9)); yy = np.mgrid[0:S, 0:S][0]; cy |= up & (yy < P[:, 1].mean())
ea = keep(shape(D, 10, 26, 0.6), 0, seed=cv2.dilate(eye_in.astype(np.uint8), np.ones((g(5), g(5)), np.uint8)).astype(bool))
paint(eye_band & cy, ea, 0.9, dl=-8)
paint(eye_band & ~cy, ea, 0.3, dl=-2)
# 콧구멍: 사진에서 찾은 두 덩어리를 깨끗한 타원으로
na = keep(shape(D, 14, 30, 0.9, 4) * nose, 2)
cnts, _ = cv2.findContours((na > 0.5).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
ell = np.zeros((S, S), np.float32)
fits = [cv2.fitEllipse(c) for c in cnts if len(c) >= 6]
if len(fits) == 2:  # 두 콧구멍은 같은 크기로
    mw, mh = np.mean([f[1][0] for f in fits]), np.mean([f[1][1] for f in fits])
    fits = [(f[0], (mw, mh), f[2]) for f in fits]
for (cx, cy_), (ew, eh), ang in fits:
    a1, a2 = ew * 0.75, eh * 0.75
    if a1 >= a2: a1, a2 = min(a1, 15 * k), min(a2, 9 * k)
    else: a1, a2 = min(a1, 9 * k), min(a2, 15 * k)
    cv2.ellipse(ell, ((cx, cy_), (a1, a2), ang), 1.0, -1, cv2.LINE_AA)
paint(nose & ~lips, cv2.GaussianBlur(ell, (0, 0), 1.7 * k), 0.45)
# 윗눈꺼풀 선: 가늘고 깨끗한 선을 하나 더 (바깥 끝으로 갈수록 두껍게)
liner = np.zeros((S, S), np.float32)
for up in (UP_L, UP_R):
    P = LM[up]; n = len(P)
    for i in range(n - 1):
        t = i / (n - 2)
        outer = 1 - t   # 33, 263 이 바깥 눈꼬리 (목록 처음)
        cv2.line(liner, tuple(np.int32(P[i])), tuple(np.int32(P[i + 1])), 1.0, max(1, int(round((1.2 + 1.4 * outer) * k))), cv2.LINE_AA)
liner = cv2.GaussianBlur(liner, (0, 0), 0.6 * k) * ~eye_in
sel = eye_band & cy & (D > 18)
lc = np.median(lab[sel], 0) if sel.sum() > 10 else np.array([60, 135, 135], np.float32)
lc = np.array([min(lc[0], 70), lc[1], lc[2]], np.float32)
out = out * (1 - (liner * 0.7)[..., None]) + lc * (liner * 0.7)[..., None]
# 3) 입술: 사진의 입술 모양(뺨보다 붉은 곳)을 그대로 따서 한 톤 + 약한 그러데이션, 가운데 선
zone = poly(LIP_O, g(4))
lab_s = cv2.GaussianBlur(lab, (0, 0), 1.2 * k)
red = (lab_s[..., 1] - field[..., 1]) + 0.5 * (field[..., 0] - lab_s[..., 0]) * 0.3
core = poly(LIP_O, -g(2)) & ~lip_in
if core.sum() > 20:
    rthr = np.percentile(red[core], 25)
    la = ss(0.45 * rthr, 0.85 * rthr, red) * zone
    la = cv2.morphologyEx(la, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (g(5), g(5))))
    la = cv2.morphologyEx(la, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (g(3), g(3))))
    la = ss(0.3, 0.7, cv2.GaussianBlur(la, (0, 0), 1.6 * k))
    hb = (la > 0.5).astype(np.uint8); ff = hb.copy(); h_, w_ = ff.shape
    fm = np.zeros((h_ + 2, w_ + 2), np.uint8); cv2.floodFill(ff, fm, (0, 0), 1)
    la = np.maximum(la, (ff == 0).astype(np.float32))  # 입술 안 반사 구멍 메움
    la = keep(la, 1)
    la = cv2.GaussianBlur(la, (0, 0), 0.7 * k)
    lc2 = np.median(lab[core], 0)
    soft = cv2.GaussianBlur(lab, (0, 0), 3 * k)
    lp = lc2 + np.clip(soft - lc2, [-10, -4, -4], [10, 4, 4]) * [0.45, 0.4, 0.4]
    out = out * (1 - la[..., None]) + lp * la[..., None]
    # 입술 사이 선: 사진에서 입술 안쪽 어두운 선
    li = shape(D, 10, 26, 0.7, 2) * poly(LIP_I, g(1)) * la
    out = out * (1 - (li * 0.6)[..., None]) + (lc2 - [28, -4, 0]) * (li * 0.6)[..., None]
# 4) 점: 얼굴 안의 작고 또렷한 어두운 점 몇 개만 깨끗한 점으로 다시 찍음
Dm = cv2.GaussianBlur(L, (0, 0), 6 * k) - cv2.medianBlur(L.astype(np.uint8), 3).astype(np.float32)
cand = ((Dm > 16) & (field[..., 0] - L > 45) & face & ~cv2.dilate(feat.astype(np.uint8), np.ones((g(6), g(6)), np.uint8)).astype(bool)).astype(np.uint8)
n, cl, st, cen = cv2.connectedComponentsWithStats(cand)
moles = []; nm = 0
for i in range(1, n):
    a = st[i, 4]
    if not (4 * k * k <= a <= 70 * k * k): continue
    bw, bh = st[i, 2], st[i, 3]
    if max(bw, bh) > 1.5 * min(bw, bh) + 1: continue
    cyy = cen[i][1]
    if cyy < LM[BROW_L + BROW_R][:, 1].min() + 6 * k: continue   # 이마 위 머리선 조각은 점이 아님
    if (field[..., 0] - L)[cl == i].mean() < 60: continue   # 진짜 점은 아주 진함 (입꼬리·눈꼬리 그늘은 옅음)
    moles.append((Dm[cl == i].mean() * a, i))
for _, i in sorted(moles, reverse=True)[:3]:
    nm += 1; print('  mole at', cen[i].round(0), int(st[i, 4]))
    mm = cv2.GaussianBlur(cv2.dilate((cl == i).astype(np.uint8), np.ones((2, 2), np.uint8)).astype(np.float32), (0, 0), 0.8 * k)
    col = np.median(lab[cl == i], 0)
    out = out * (1 - (mm * 0.9)[..., None]) + col * (mm * 0.9)[..., None]
# 눈꺼풀 안쪽은 원래 그대로 (눈알 둘레)
ei = cv2.GaussianBlur(eye_in.astype(np.float32), (0, 0), 0.8 * k)[..., None]
out = out * (1 - ei) + lab * ei
res = cv2.cvtColor(np.clip(out, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
cv2.imwrite(dst, res, [cv2.IMWRITE_JPEG_QUALITY, 95])
print('stylize', os.path.basename(src), 'skin ref', ref.round(1), 'moles', nm)
if len(sys.argv) > 3:
    dbg = res.copy()
    for mk, c in [(brow, (0, 255, 0)), (eye_band, (255, 0, 0)), (lips, (0, 0, 255)), (nose, (0, 255, 255))]:
        cnt, _ = cv2.findContours(mk.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE); cv2.drawContours(dbg, cnt, -1, c, 1)
    cv2.imwrite(sys.argv[3], dbg)
