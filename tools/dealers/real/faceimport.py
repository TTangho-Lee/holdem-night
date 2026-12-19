# 손질한 얼굴 텍스처 다시 넣기 (얼굴 묶음 real/ 마지막 단계): skin.jpg 의 얼굴 자리(2048 텍스처의 x 1500~2040, y 560~1360)를
# 시계 방향으로 돌려 뽑은 800×540 그림을 밖에서(사람·이미지 AI) 고친 것을 같은 자리에 되돌려 넣음.
#  - 크기가 다르면 800×540 으로 맞추고, 원래 그림에 맞춰 살짝 어긋난 위치를 맞춤(ECC 아핀)
#  - 얼굴 앞쪽 피부만(머리 뼈 가중치·앞을 보는 면·눈썹 위 5cm 아래) 부드러운 경계로 섞음. 머리카락·목·몸은 그대로
#  - 밝기·색 평균은 원래 얼굴에 맞춤 (몸 피부색과 이어지게)
#  - KEEP=eyes,lips: 고친 그림의 눈·입이 이상하면 그 자리는 원래 것을 씀
# 사용: faceimport.py <n> <real 폴더> <고친 png>
import sys, os, json, numpy as np, cv2
n, rd, ep = sys.argv[1:4]
KEEP = set(filter(None, os.environ.get('KEEP', '').split(',')))
R = 2048; Y0, Y1, X0, X1 = 560, 1360, 1500, 2040
sst = lambda e0, e1, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - e0) / (e1 - e0), 0, 1))
j = json.load(open(rd + '/body.json')); buf = open(rd + '/body.bin', 'rb').read()
def at(k, dt, w):
    o, nb = j['layout'][k]; return np.frombuffer(buf[o:o + nb], dt).reshape(-1, w).astype(np.float64 if dt == np.float32 else dt)
P = at('pos', np.float32, 3); N = at('nrm', np.float32, 3); U = at('uv', np.float32, 2); I = at('ind', np.uint32, 3); SW = at('sw', np.float32, 4); SI = at('si', np.uint16, 4)
bones = j['bones']
def wsum(pred):
    m = np.array([pred(b) for b in bones], float); return (SW * m[SI]).sum(1)
head = wsum(lambda b: b == 'Bip01_Head' or not any(k in b for k in ('Spine', 'Pelvis', 'Clavicle', 'Arm', 'Thigh', 'Calf', 'Foot', 'Toe', 'Hand', 'Finger', 'Forearm', 'Neck')))
# 얼굴 자리 텍셀만 래스터 (빠르게: 텍스처 좌표가 잘라낸 칸에 걸친 삼각형만)
uvp = np.stack([U[:, 0] * R - 0.5, (1 - U[:, 1]) * R - 0.5], 1)
H, W = Y1 - Y0, X1 - X0
hw = np.zeros((H, W)); nz = np.zeros((H, W)); py = np.zeros((H, W)); cov = np.zeros((H, W), bool)
for t, (a, b, c) in enumerate(I):
    pa, pb, pc = uvp[a], uvp[b], uvp[c]
    x0, x1 = int(max(np.floor(min(pa[0], pb[0], pc[0])), X0)), int(min(np.ceil(max(pa[0], pb[0], pc[0])), X1 - 1))
    y0, y1 = int(max(np.floor(min(pa[1], pb[1], pc[1])), Y0)), int(min(np.ceil(max(pa[1], pb[1], pc[1])), Y1 - 1))
    if x1 < x0 or y1 < y0: continue
    xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
    d = (pb[1] - pc[1]) * (pa[0] - pc[0]) + (pc[0] - pb[0]) * (pa[1] - pc[1])
    if abs(d) < 1e-12: continue
    l0 = ((pb[1] - pc[1]) * (xs - pc[0]) + (pc[0] - pb[0]) * (ys - pc[1])) / d
    l1 = ((pc[1] - pa[1]) * (xs - pc[0]) + (pa[0] - pc[0]) * (ys - pc[1])) / d
    l2 = 1 - l0 - l1; m = (l0 >= -1e-4) & (l1 >= -1e-4) & (l2 >= -1e-4)
    if not m.any(): continue
    L = np.stack([l0[m], l1[m], l2[m]], 1); yy, xx = ys[m] - Y0, xs[m] - X0
    hw[yy, xx] = L @ head[[a, b, c]]; nz[yy, xx] = L @ N[[a, b, c], 2]; py[yy, xx] = L @ P[[a, b, c], 1]; cov[yy, xx] = True
def cen(name):
    w = wsum(lambda b: b == name); return P[w > 0.4].mean(0) if (w > 0.4).sum() >= 3 else None
eyes = [c for c in (cen('Bip01_LEyeBlinkTop'), cen('Bip01_REyeBlinkTop')) if c is not None]
eyY = np.mean([e[1] for e in eyes]) - 0.4 if eyes else 161.0
# 섞을 자리: 얼굴 앞쪽 피부 (눈썹 위 5cm 아래, 턱 아래 목은 머리 뼈 가중치로 자연히 빠짐)
wmask = cov * sst(0.55, 0.9, hw) * sst(0.05, 0.3, nz) * (1 - sst(eyY + 4.5, eyY + 6.0, py))
# 눈·입을 원래 것으로 둘 때: 높이(눈·입 높이 띠)로 칸 만들기
if KEEP:
    keep = np.zeros((H, W))
    if 'eyes' in KEEP: keep = np.maximum(keep, 1 - sst(0.5, 1.4, np.abs(py - eyY - 0.3)))   # 눈 높이 띠 (눈썹 아래~눈 밑)
    if 'lips' in KEEP: keep = np.maximum(keep, 1 - sst(0.9, 1.8, np.abs(py - (eyY - 6.4))))  # 입 높이 띠
    wmask *= 1 - keep
wstat = cv2.GaussianBlur(wmask.astype(np.float32), (0, 0), 3)  # 위치·색 맞춤 기준 (얼굴 앞쪽)
FULL = os.environ.get('FULL', '1') == '1'  # 1: 얼굴 칸 전체(머리 밑그림·귀·턱 밑 포함)를 고친 그림으로 통째로
if FULL:
    full = (cov * sst(0.45, 0.75, hw)).astype(np.float32)  # 머리 쪽만 (목은 몸 텍스처와 이어져 있어서 원래 것)
    if KEEP: full *= 1 - keep
    wmask = cv2.GaussianBlur(cv2.erode(full, np.ones((3, 3), np.uint8)), (0, 0), 1.0)
else:
    wmask = wstat
skin = cv2.imread(rd + '/skin.jpg'); crop = skin[Y0:Y1, X0:X1].copy()
rot = cv2.rotate(crop, cv2.ROTATE_90_CLOCKWISE); mrot = cv2.rotate(wmask, cv2.ROTATE_90_CLOCKWISE); srot = cv2.rotate(wstat, cv2.ROTATE_90_CLOCKWISE)
ed = cv2.imread(ep)[:, :, :3]; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from wmark import unmark; ed, _wm = unmark(ed); print('워터마크', _wm); ed = cv2.resize(ed, (rot.shape[1], rot.shape[0]), interpolation=cv2.INTER_AREA)
# 위치 맞춤 (얼굴 칸 안에서만)
g0 = cv2.GaussianBlur(cv2.cvtColor(rot, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 1.5)
g1 = cv2.GaussianBlur(cv2.cvtColor(ed, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 1.5)
warp = np.eye(2, 3, dtype=np.float32)
try:
    _, warp = cv2.findTransformECC(g0, g1, warp, cv2.MOTION_AFFINE, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-5), (srot > 0.2).astype(np.uint8), 5)
    if np.abs(warp[:, 2]).max() > 25 or np.abs(warp[:, :2] - np.eye(2)).max() > 0.08: warp = np.eye(2, 3, dtype=np.float32)
except cv2.error:
    pass
ed = cv2.warpAffine(ed, warp, (rot.shape[1], rot.shape[0]), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
print('위치 맞춤', np.round(warp, 3).tolist())
# 색 평균 맞춤
l0_ = cv2.cvtColor(rot, cv2.COLOR_BGR2LAB).astype(np.float32); l1_ = cv2.cvtColor(ed, cv2.COLOR_BGR2LAB).astype(np.float32)
mm = srot > 0.5
if mm.sum() > 100: l1_ += (np.median(l0_[mm], 0) - np.median(l1_[mm], 0)) * np.array([0.8, 1, 1], np.float32)
ed = cv2.cvtColor(np.clip(l1_, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
out = (rot * (1 - mrot[:, :, None]) + ed * mrot[:, :, None]).astype(np.uint8)
skin[Y0:Y1, X0:X1] = cv2.rotate(out, cv2.ROTATE_90_COUNTERCLOCKWISE)
cv2.imwrite(rd + '/skin.jpg', skin, [cv2.IMWRITE_JPEG_QUALITY, 95, cv2.IMWRITE_JPEG_SAMPLING_FACTOR, cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])
print('얼굴 넣음', n, '섞은 텍셀', int((mrot > 0.5).sum()), 'KEEP', sorted(KEEP))
