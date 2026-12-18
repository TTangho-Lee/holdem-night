# 손질한 몸·옷 텍스처 다시 넣기 (texexport.py 로 뽑은 dNN_옷.png 를 밖에서 고친 것) — 옷 칸 경계가 바뀌어도 따라감
#  1) 원래 칸(1344×1728)으로 크기 맞춤, 오른쪽 아래 구석의 작은 밝은 워터마크 지움, ECC 아핀으로 위치 맞춤
#  2) 새 옷 칸 찾기: 원래 피부 자리인데 고친 그림이 원래 피부와 크게 다르면 → 옷 (가까운 옷 칸 번호를 이어받음)
#                   원래 옷 자리인데 고친 그림이 피부색에 가까우면 → 피부
#  3) 옷 칸은 고친 그림으로, 피부는 원래 것 그대로 (고친 그림의 피부에 그려진 음영은 안 씀). 옷이 빠진 자리만 고친 그림 피부를 원래 피부색에 맞춰 씀
#  4) 칸이 바뀐 텍셀은 옷감 지도(mat.png)·높이(det.png)를 같은 칸의 가장 가까운 텍셀 값으로 채우고 clothlb.npz 도 고침
#  MATCH(기본 0): 옷 칸별 Lab 평균·편차를 원래 쪽으로 당기는 정도
# 사용: clothimport.py <real 폴더> <고친 png>
import sys, os, numpy as np, cv2
from scipy.ndimage import distance_transform_edt as edt
rd, ep = sys.argv[1:3]
CY0, CY1, CX0, CX1 = 64, 1792, 0, 1344
MATCH = float(os.environ.get('MATCH', '0'))
skin = cv2.imread(rd + '/skin.jpg'); z = np.load(rd + '/clothlb.npz'); LBF = z['lb'].copy(); lb = LBF[CY0:CY1, CX0:CX1]
org = skin[CY0:CY1, CX0:CX1].copy(); H, W = org.shape[:2]
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from wmark import unmark
ed, wmk = unmark(cv2.imread(ep)[:, :, :3]); print('워터마크', wmk)
ed = cv2.resize(ed, (W, H), interpolation=cv2.INTER_AREA)
g0 = cv2.GaussianBlur(cv2.cvtColor(org, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 2)
g1 = cv2.GaussianBlur(cv2.cvtColor(ed, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 2)
warp = np.eye(2, 3, dtype=np.float32)
try:
    _, warp = cv2.findTransformECC(g0, g1, warp, cv2.MOTION_AFFINE, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 150, 1e-5), (lb >= 0).astype(np.uint8), 5)
    if np.abs(warp[:, :2] - np.eye(2)).max() > 0.05 or np.abs(warp[:, 2]).max() > 40: warp = np.eye(2, 3, dtype=np.float32); print('맞춤 버림(너무 틀어짐)')
except cv2.error: print('맞춤 실패, 그대로 씀')
ed = cv2.warpAffine(ed, warp, (W, H), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REFLECT)
lo = cv2.cvtColor(cv2.GaussianBlur(org, (0, 0), 2), cv2.COLOR_BGR2LAB).astype(np.float32); le = cv2.cvtColor(cv2.GaussianBlur(ed, (0, 0), 2), cv2.COLOR_BGR2LAB).astype(np.float32)
body = lb >= 0; sk = lb == 0
sref = np.median(lo[sk & body], 0) if (sk & body).sum() > 1000 else np.array([170, 140, 145], np.float32)
wL = np.array([0.5, 1, 1], np.float32)
eref = np.median(le[sk & body], 0)   # 고친 그림의 피부색 (고친 쪽이 피부 톤을 바꿨을 수 있어서 따로)
dE_org = np.linalg.norm((le - lo) * wL, axis=2); dE_skin = np.linalg.norm((le - eref) * wL, axis=2)
k5 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
clean = lambda m: cv2.morphologyEx(cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, k5), cv2.MORPH_CLOSE, k5).astype(bool)
newc = clean(sk & (dE_skin > 18))
news = clean((lb >= 1) & (dE_skin < 8) & (dE_org > 15))
cl = lb >= 1
lb2 = lb.copy()
if newc.any() and cl.any():
    _, idx = edt(~cl, return_indices=True); lb2[newc] = lb[idx[0][newc], idx[1][newc]]
lb2[news] = 0
cv2.imwrite(os.environ.get('DBG', '/tmp/ci_dbg.jpg'), cv2.resize(np.dstack([newc * 255, (lb2 >= 1) * 120, news * 255]).astype(np.uint8), None, fx=0.25, fy=0.25))
print('새 옷 텍셀', int(newc.sum()), '옷→피부', int(news.sum()))
ein = ed.copy()
if MATCH > 0:
    L1, L2 = cv2.cvtColor(org, cv2.COLOR_BGR2LAB).astype(np.float32), cv2.cvtColor(ed, cv2.COLOR_BGR2LAB).astype(np.float32)
    for k in np.unique(lb2[lb2 >= 1]):
        m = (lb2 == k) & (lb == k)
        if m.sum() < 500: continue
        mo, so, me, se = L1[m].mean(0), L1[m].std(0) + 1e-3, L2[m].mean(0), L2[m].std(0) + 1e-3
        mm = lb2 == k; L2[mm] = L2[mm] * (1 - MATCH) + ((L2[mm] - me) / se * so + mo) * MATCH
    ein = cv2.cvtColor(np.clip(L2, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
if news.any():  # 옷이 빠진 자리 피부: 원래 피부 평균색으로
    L2 = cv2.cvtColor(ein, cv2.COLOR_BGR2LAB).astype(np.float32); L2[news] += sref - np.median(L2[news], 0); ein = cv2.cvtColor(np.clip(L2, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
use = (lb2 >= 1) | news
w = cv2.GaussianBlur(cv2.erode(use.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(np.float32), (0, 0), 1.5)[..., None]
skin[CY0:CY1, CX0:CX1] = np.clip(org * (1 - w) + ein * w, 0, 255).astype(np.uint8)
cv2.imwrite(rd + '/skin.jpg', skin, [cv2.IMWRITE_JPEG_QUALITY, 95, cv2.IMWRITE_JPEG_SAMPLING_FACTOR, cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])
# 칸이 바뀐 텍셀의 옷감 지도·높이: 같은 칸의 가까운 텍셀 값
chg = lb2 != lb
if chg.any():
    for fn, flag in (('mat.png', cv2.IMREAD_UNCHANGED), ('det.png', cv2.IMREAD_UNCHANGED)):
        p = rd + '/' + fn
        if not os.path.exists(p): continue
        im = cv2.imread(p, flag); f = im.shape[0] / 2048; a0, a1, b0, b1 = int(CY0 * f), int(CY1 * f), int(CX0 * f), int(CX1 * f)
        sub = im[a0:a1, b0:b1]; sz = (sub.shape[1], sub.shape[0])
        l1 = cv2.resize(lb, sz, interpolation=cv2.INTER_NEAREST); l2 = cv2.resize(lb2, sz, interpolation=cv2.INTER_NEAREST); ch = l1 != l2
        for k in np.unique(l2[ch]):
            tgt = ch & (l2 == k); src = (l1 == k) & ~ch
            if not src.any() or not tgt.any(): continue
            _, idx = edt(~src, return_indices=True); sub[tgt] = sub[idx[0][tgt], idx[1][tgt]]
        im[a0:a1, b0:b1] = sub; cv2.imwrite(p, im)
    LBF[CY0:CY1, CX0:CX1] = lb2; np.savez_compressed(rd + '/clothlb.npz', lb=LBF, names=z['names'])
print('옷 텍스처 넣음 warp', np.round(warp, 3).tolist())
