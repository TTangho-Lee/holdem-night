# 손질한 몸·옷 텍스처 통째로 넣기 (texexport.py 로 뽑은 dNN_옷.png 를 밖에서 다시 그린 것)
# build 순서: cloth.py 바로 다음 (그 뒤 mat.py·polish.py 가 새 옷 칸으로 옷감 지도·경계·높이 지도를 다시 만듦)
#  1) 워터마크 지움 → 원래 칸(1344×1728)으로 크기 맞춤 → ECC 아핀으로 위치 맞춤
#  2) 몸 조각 안(clothlb ≥ 0)은 고친 그림으로 통째로 바꿈 (경계도 고친 그림 그대로)
#  3) 옷 칸 다시 매김: 고친 그림의 피부색에 가까우면 피부, 아니면 옷 — 옷은 원래 칸별 대표색 중 가장 가까운 칸 번호
#  4) 피부 부분만 원래 몸 피부 평균색으로 옮김 (얼굴·목과 이어지게)
# 사용: clothimport.py <real 폴더> <고친 png>
import sys, os, numpy as np, cv2
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from wmark import unmark
rd, ep = sys.argv[1:3]
CY0, CY1, CX0, CX1 = 64, 1792, 0, 1344
SKT = float(os.environ.get('SKT', '16'))  # 피부로 볼 색 거리
skin = cv2.imread(rd + '/skin.jpg'); z = np.load(rd + '/clothlb.npz'); LBF = z['lb'].copy(); lb = LBF[CY0:CY1, CX0:CX1]
org = skin[CY0:CY1, CX0:CX1].copy(); H, W = org.shape[:2]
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
body = lb >= 0
le = cv2.cvtColor(cv2.GaussianBlur(ed, (0, 0), 1.5), cv2.COLOR_BGR2LAB).astype(np.float32)
lo = cv2.cvtColor(org, cv2.COLOR_BGR2LAB).astype(np.float32)
wL = np.array([0.5, 1, 1], np.float32)
sk0 = body & (lb == 0)
eref = np.median(le[sk0], 0) if sk0.sum() > 1000 else np.median(le[body], 0)
dsk = np.linalg.norm((le - eref) * wL, axis=2)
# 칸 매기기: 피부 기준색과 원래 칸별 대표색(고친 그림에서 원래 칸 자리 중앙값) 중 가장 가까운 것. 원래 칸을 조금 우대
ids = [k for k in np.unique(lb[lb >= 1]) if (lb == k).sum() > 300]
cens = [eref] + [np.median(le[lb == k], 0) for k in ids]; labs = [0] + ids
d = np.stack([np.linalg.norm((le - c) * wL, axis=2) for c in cens], 0)
for i, k in enumerate(labs): d[i] -= 5 * (lb == k)
lb2 = np.where(body, np.array(labs, np.int16)[np.argmin(d, 0)], -1)
k7 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
# 피부: 가장 가까운 게 피부이고, (원래도 피부였거나 피부색과 아주 가까움). 옷과 옷 사이 섞인 색 띠(흰 퍼+빨강 = 분홍)가 피부로 잡히지 않게 가는 줄은 지움
k13 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))
sk_raw = (lb2 == 0) & ((lb == 0) | (dsk < 8))
sm = cv2.morphologyEx(cv2.morphologyEx(sk_raw.astype(np.uint8), cv2.MORPH_OPEN, k13), cv2.MORPH_CLOSE, k7).astype(bool)
cl = body & ~sm
lb2 = np.where(cl & (lb2 == 0), np.array(labs, np.int16)[1 + np.argmin(d[1:], 0)] if ids else 1, lb2)
lb2 = np.where(sm & body, 0, lb2)
lb2 = np.where(cl, cv2.medianBlur(np.clip(lb2, 0, 255).astype(np.uint8), 5).astype(np.int16), lb2)
lb2 = np.where(cl & (lb2 <= 0), labs[1] if ids else 1, lb2).astype(np.int8)
isskin = sm & body
# 피부색 맞춤 (부드러운 가중치)
L2 = cv2.cvtColor(ed, cv2.COLOR_BGR2LAB).astype(np.float32)
sref = np.median(lo[sk0], 0) if sk0.sum() > 1000 else eref
ws = (cv2.GaussianBlur(isskin.astype(np.float32), (0, 0), 2) / np.maximum(cv2.GaussianBlur(body.astype(np.float32), (0, 0), 2), 1e-3) * body)[..., None]  # 몸 조각 가장자리에서 덜 옮겨져 선이 생기지 않게
L2 += ws * (sref - eref)
ein = cv2.cvtColor(np.clip(L2, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
m = body.astype(np.float32)[..., None]
skin[CY0:CY1, CX0:CX1] = np.clip(org * (1 - m) + ein * m, 0, 255).astype(np.uint8)
cv2.imwrite(rd + '/skin.jpg', skin, [cv2.IMWRITE_JPEG_QUALITY, 95, cv2.IMWRITE_JPEG_SAMPLING_FACTOR, cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])
LBF[CY0:CY1, CX0:CX1] = lb2; np.savez_compressed(rd + '/clothlb.npz', lb=LBF, names=z['names'])
cv2.imwrite(os.environ.get('DBG', '/tmp/ci_dbg.jpg'), cv2.resize((np.array([[0, 0, 0], [80, 80, 80], [0, 0, 255], [0, 255, 0], [255, 0, 0], [0, 255, 255], [255, 0, 255]], np.uint8)[np.clip(lb2 + 1, 0, 6)]), None, fx=0.25, fy=0.25))
names = [str(x) for x in z['names']]
print('옷 텍스처 통째로 넣음', {names[k]: int((lb2 == k).sum()) for k in range(len(names))}, 'warp', np.round(warp, 3).tolist())
