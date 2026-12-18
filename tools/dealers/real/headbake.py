# 펼친 머리 그림(밖에서 원통처럼 펼쳐 그린 얼굴: 가운데 얼굴, 양옆 귀, 아래 턱)을 3D 머리에 맞춰 텍스처로 굽기
#  - 텍스처의 머리 텍셀마다 3D 위치를 구하고, 머리 둘레 각도(앞=0, 귀=±90°)와 높이로 그림의 자리를 찾음
#  - 각도·높이 → 그림 좌표는 눈·코·입·턱·귀 기준점을 맞춰 구간별로 이음 (그림 기준점: LM 환경변수 또는 기본값)
#  - 얼굴·귀 살갗만 넣고(그림에서 피부색인 곳), 머리카락·목은 원래 것
# 사용: headbake.py <real 폴더> <펼친 머리 png>          (그림 → 텍스처)
#       headbake.py export <real 폴더> <out png>          (지금 텍스처 → 같은 배치의 펼친 머리 그림 1024×1024, 밖에서 손질용)
import sys, os, json, numpy as np, cv2
from scipy.interpolate import PchipInterpolator as Pchip
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from wmark import unmark
EXPORT = sys.argv[1] == 'export'
rd, ip = sys.argv[2:4] if EXPORT else sys.argv[1:3]; R = 2048
sst = lambda e0, e1, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - e0) / (e1 - e0), 0, 1))
j = json.load(open(rd + '/body.json')); buf = open(rd + '/body.bin', 'rb').read()
def at(k, dt, w):
    o, nb = j['layout'][k]; return np.frombuffer(buf[o:o + nb], dt).reshape(-1, w).astype(np.float64 if dt == np.float32 else dt)
P = at('pos', np.float32, 3); U = at('uv', np.float32, 2); I = at('ind', np.uint32, 3); SW = at('sw', np.float32, 4); SI = at('si', np.uint16, 4)
bones = j['bones']
def wsum(pred):
    m = np.array([pred(b) for b in bones], float); return (SW * m[SI]).sum(1)
head = wsum(lambda b: b == 'Bip01_Head' or not any(k in b for k in ('Spine', 'Pelvis', 'Clavicle', 'Arm', 'Thigh', 'Calf', 'Foot', 'Toe', 'Hand', 'Finger', 'Forearm', 'Neck')))
def cen(*names):
    w = wsum(lambda b: b in names); return P[w > 0.4].mean(0)
eL, eR = cen('Bip01_LEye', 'Bip01_LEyeBlinkTop', 'Bip01_LEyeBlinkBottom'), cen('Bip01_REye', 'Bip01_REyeBlinkTop', 'Bip01_REyeBlinkBottom')
eye = (eL + eR) / 2
mouth = cen('Bip01_MUpperLip', 'Bip01_MBottomLip')
wn = wsum(lambda b: b == 'Bip01_MNose'); nose = P[wn > 0.3][np.argmax(P[wn > 0.3][:, 2])]
hv = head > 0.9
front = hv & (np.abs(P[:, 0]) < 1.5) & (P[:, 2] > eye[2] - 4)
chin = P[front & (P[:, 1] < mouth[1])][np.argmin(P[front & (P[:, 1] < mouth[1])][:, 1])]
band = hv & (P[:, 1] < eye[1] - 0.5) & (P[:, 1] > eye[1] - 5)
earL = P[band & (P[:, 0] > 0)][np.argmax(P[band & (P[:, 0] > 0)][:, 0])]; earR = P[band & (P[:, 0] < 0)][np.argmin(P[band & (P[:, 0] < 0)][:, 0])]
cz = (earL[2] + earR[2]) / 2 + 1.0
th = lambda p: np.arctan2(p[..., 0], p[..., 2] - cz)
# 그림 기준점 (1024 기준): 눈 x 오프셋, 귀 x 오프셋, 눈·코·입·턱 y
LM = json.loads(os.environ.get('LM', '{"cx":512,"eye_dx":93,"ear_dx":297,"eye_y":375,"nose_y":470,"mouth_y":560,"chin_y":660}'))
img = None if EXPORT else unmark(cv2.imread(ip)[:, :, :3])[0]; S = 1.0 if EXPORT else img.shape[1] / 1024.0
te, ta = abs(th(eL) - th(eR)) / 2, abs(th(earL) - th(earR)) / 2
fx = Pchip([0, te, ta, ta + 0.6], [0, LM['eye_dx'], LM['ear_dx'], LM['ear_dx'] + 0.6 * (LM['ear_dx'] - LM['eye_dx']) / (ta - te)], extrapolate=True)
ys = [chin[1], mouth[1], nose[1], eye[1]]; vs = [LM['chin_y'], LM['mouth_y'], LM['nose_y'], LM['eye_y']]
k_top = (vs[3] - vs[2]) / (ys[3] - ys[2])
fy = Pchip([ys[0] - 4] + ys + [eye[1] + 12], [vs[0] + 4 * (vs[0] - vs[1]) / (ys[1] - ys[0])] + vs + [vs[3] + 12 * k_top], extrapolate=True)
print('기준점 3D: 눈', np.round(eye, 1), '코', np.round(nose, 1), '입', np.round(mouth, 1), '턱', np.round(chin, 1), '귀', np.round(earL, 1), '각도 눈/귀', round(float(te), 2), round(float(ta), 2))
# 머리 삼각형 텍셀 래스터
uvp = np.stack([U[:, 0] * R - 0.5, (1 - U[:, 1]) * R - 0.5], 1)
tri_h = head[I].mean(1) > 0.5
POS = np.zeros((R, R, 3), np.float32); HW = np.zeros((R, R), np.float32); COV = np.zeros((R, R), bool)
for t in np.nonzero(tri_h)[0]:
    a, b, c = I[t]; pa, pb, pc = uvp[a], uvp[b], uvp[c]
    x0, x1 = int(np.floor(min(pa[0], pb[0], pc[0]))), int(np.ceil(max(pa[0], pb[0], pc[0])))
    y0, y1 = int(np.floor(min(pa[1], pb[1], pc[1]))), int(np.ceil(max(pa[1], pb[1], pc[1])))
    x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, R - 1), min(y1, R - 1)
    if x1 < x0 or y1 < y0: continue
    xs, ysg = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
    d = (pb[1] - pc[1]) * (pa[0] - pc[0]) + (pc[0] - pb[0]) * (pa[1] - pc[1])
    if abs(d) < 1e-12: continue
    l0 = ((pb[1] - pc[1]) * (xs - pc[0]) + (pc[0] - pb[0]) * (ysg - pc[1])) / d
    l1 = ((pc[1] - pa[1]) * (xs - pc[0]) + (pa[0] - pc[0]) * (ysg - pc[1])) / d
    l2 = 1 - l0 - l1; m = (l0 >= -1e-3) & (l1 >= -1e-3) & (l2 >= -1e-3)
    if not m.any(): continue
    L = np.stack([l0[m], l1[m], l2[m]], 1); yy, xx = ysg[m], xs[m]
    POS[yy, xx] = L @ P[[a, b, c]]; HW[yy, xx] = L @ head[[a, b, c]]; COV[yy, xx] = True
pp = POS[COV]; t_ = th(pp)
u = (LM['cx'] + np.sign(t_) * fx(np.abs(t_))) * S
v = fy(pp[:, 1]) * S
if EXPORT:
    sk0 = cv2.imread(rd + '/skin.jpg'); ci = np.argwhere(COV); colx = sk0[ci[:, 0], ci[:, 1]]
    out = np.zeros((1024, 1024, 3), np.uint8); zb = np.full((1024, 1024), -1e9, np.float32); hit = np.zeros((1024, 1024), np.uint8)
    r_ = np.hypot(pp[:, 0], pp[:, 2] - cz)  # 바깥(겉) 면이 이김
    ui, vi = np.round(u).astype(int), np.round(v).astype(int); ok = (ui >= 0) & (ui < 1024) & (vi >= 0) & (vi < 1024) & (HW[COV] > 0.5)
    order = np.argsort(r_[ok]); ui, vi, cc = ui[ok][order], vi[ok][order], colx[ok][order]
    out[vi, ui] = cc; hit[vi, ui] = 1
    hole = (cv2.dilate(hit, np.ones((9, 9), np.uint8)) > 0) & (hit == 0)
    out = cv2.inpaint(out, hole.astype(np.uint8), 3, cv2.INPAINT_TELEA); out = cv2.medianBlur(out, 5)
    valid = cv2.morphologyEx(hit, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8)) > 0
    out[~valid] = (64, 64, 64)
    cv2.imwrite(ip, out)
    g = out.copy()  # 안내도: 기준선
    for yv, nm in ((LM['eye_y'], 'eyes'), (LM['nose_y'], 'nose tip'), (LM['mouth_y'], 'mouth'), (LM['chin_y'], 'chin')):
        cv2.line(g, (0, yv), (1023, yv), (0, 255, 255), 1); cv2.putText(g, nm, (8, yv - 4), 0, 0.5, (0, 255, 255), 1, cv2.LINE_AA)
    for xv, nm in ((LM['cx'], 'center'), (LM['cx'] - LM['eye_dx'], 'eye'), (LM['cx'] + LM['eye_dx'], 'eye'), (LM['cx'] - LM['ear_dx'], 'ear'), (LM['cx'] + LM['ear_dx'], 'ear')):
        cv2.line(g, (xv, 0), (xv, 1023), (255, 200, 0), 1); cv2.putText(g, nm, (xv + 3, 1015), 0, 0.45, (255, 200, 0), 1, cv2.LINE_AA)
    cv2.imwrite(ip.replace('.png', '_안내.png'), g)
    print('펼친 머리 그림 저장', ip); sys.exit(0)
# 그림 피부 칸 (얼굴·귀 살갗): 얼굴 가운데 색에 가까운 곳
lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB).astype(np.float32)
c0 = np.median(lab[int((LM['eye_y'] + 20) * S):int((LM['mouth_y'] - 20) * S), int((LM['cx'] - 60) * S):int((LM['cx'] + 60) * S)].reshape(-1, 3), 0)
dsk = np.linalg.norm((lab - c0) * np.array([0.35, 1, 1]), axis=2)
skm = (dsk < 22).astype(np.uint8); k9 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
skm = cv2.morphologyEx(cv2.morphologyEx(skm, cv2.MORPH_OPEN, k9), cv2.MORPH_CLOSE, k9)
skm = cv2.GaussianBlur(cv2.erode(skm.astype(np.float32), k9), (0, 0), 3)
nn = len(u); Wd = 1024; Hd = (nn + Wd - 1) // Wd
def grid(a): b = np.zeros(Hd * Wd, np.float32); b[:nn] = a; return b.reshape(Hd, Wd)
mx, my = grid(u), grid(v)
col = cv2.remap(img, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT).reshape(-1, 3)[:nn].astype(np.float32)
wsk = cv2.remap(skm, mx, my, cv2.INTER_LINEAR, borderValue=0).reshape(-1)[:nn]
inb = (u >= 0) & (u < img.shape[1]) & (v >= 0) & (v < img.shape[0])
w = wsk * inb * sst(0.5, 0.8, HW[COV]) * sst(chin[1] - 2.5, chin[1] - 0.5, pp[:, 1])
skin = cv2.imread(rd + '/skin.jpg').astype(np.float32); ci = np.argwhere(COV)
org = skin[ci[:, 0], ci[:, 1]]
# 원래 텍스처에서 머리카락 색(두피)인 곳은 그대로: 머리카락 카드 사이로 살갗이 비치지 않게
Lo = cv2.cvtColor(org[None].astype(np.uint8), cv2.COLOR_BGR2LAB)[0][:, 0].astype(np.float32)
fm0 = (pp[:, 1] < eye[1]) & (pp[:, 1] > mouth[1]) & (np.abs(pp[:, 0]) < 4) & (HW[COV] > 0.8)
Ls = np.median(Lo[fm0]) if fm0.sum() > 50 else 170
w = w * (1 - sst(Ls - 30, Ls - 55, Lo) * sst(eye[1] + 1.5, eye[1] + 3.5, pp[:, 1]))
# 색 맞춤: 얼굴 가운데(눈~입) 평균을 원래 텍스처 평균에 (밝기 80%)
fm = (w > 0.8) & (pp[:, 1] < eye[1]) & (pp[:, 1] > mouth[1]) & (np.abs(pp[:, 0]) < 4)
if fm.sum() > 100:
    lo = cv2.cvtColor(org[None].astype(np.uint8), cv2.COLOR_BGR2LAB)[0].astype(np.float32); ln = cv2.cvtColor(col[None].astype(np.uint8), cv2.COLOR_BGR2LAB)[0].astype(np.float32)
    ln += (np.median(lo[fm], 0) - np.median(ln[fm], 0)) * np.array([float(os.environ.get('LMATCH', '0.5')), 0.7, 0.7], np.float32)
    col = cv2.cvtColor(np.clip(ln, 0, 255).astype(np.uint8)[None], cv2.COLOR_LAB2BGR)[0].astype(np.float32)
skin[ci[:, 0], ci[:, 1]] = org * (1 - w[:, None]) + col * w[:, None]
cv2.imwrite(rd + '/skin.jpg', np.clip(skin, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 95, cv2.IMWRITE_JPEG_SAMPLING_FACTOR, cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])
print('머리 그림 구움 텍셀', int((w > 0.5).sum()))
