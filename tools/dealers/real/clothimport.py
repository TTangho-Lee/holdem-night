# 손질한 몸·옷 텍스처 다시 넣기 (texexport.py 로 뽑은 dNN_옷.png 를 밖에서 고친 것)
#  - 크기가 다르면 원래 칸(1344×1728)에 맞추고 ECC 아핀으로 살짝 어긋난 위치를 맞춤 (크게 틀어지면 맞춤 없이 씀)
#  - 기본은 옷 칸(clothlb ≥ 1)만, 경계는 3px 부드럽게. AREA=all 이면 몸 피부도 넣음 (얼굴·손·발 자리는 칸 밖이라 안 바뀜)
#  - MATCH(기본 0.5): 옷 칸별 Lab 평균·편차를 원래 쪽으로 당기는 정도 (색을 일부러 바꿨으면 0)
# 사용: clothimport.py <real 폴더> <고친 png>
import sys, os, numpy as np, cv2
rd, ep = sys.argv[1:3]
CY0, CY1, CX0, CX1 = 64, 1792, 0, 1344
AREA = os.environ.get('AREA', 'cloth'); MATCH = float(os.environ.get('MATCH', '0.5'))
skin = cv2.imread(rd + '/skin.jpg'); lb = np.load(rd + '/clothlb.npz')['lb'][CY0:CY1, CX0:CX1]
org = skin[CY0:CY1, CX0:CX1].copy(); H, W = org.shape[:2]
ed = cv2.resize(cv2.imread(ep)[:, :, :3], (W, H), interpolation=cv2.INTER_AREA)
sel = (lb >= 1) if AREA == 'cloth' else (lb >= 0)
g0 = cv2.GaussianBlur(cv2.cvtColor(org, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 2)
g1 = cv2.GaussianBlur(cv2.cvtColor(ed, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 2)
warp = np.eye(2, 3, dtype=np.float32)
try:
    _, warp = cv2.findTransformECC(g0, g1, warp, cv2.MOTION_AFFINE, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 150, 1e-5), (lb >= 0).astype(np.uint8), 5)
    if np.abs(warp[:, :2] - np.eye(2)).max() > 0.05 or np.abs(warp[:, 2]).max() > 40: warp = np.eye(2, 3, dtype=np.float32); print('맞춤 버림(너무 틀어짐)')
except cv2.error: print('맞춤 실패, 그대로 씀')
ed = cv2.warpAffine(ed, warp, (W, H), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REFLECT)
if MATCH > 0:
    lo, le = cv2.cvtColor(org, cv2.COLOR_BGR2LAB).astype(np.float32), cv2.cvtColor(ed, cv2.COLOR_BGR2LAB).astype(np.float32)
    for k in np.unique(lb[sel]):
        m = lb == k
        if m.sum() < 500: continue
        mo, so, me, se = lo[m].mean(0), lo[m].std(0) + 1e-3, le[m].mean(0), le[m].std(0) + 1e-3
        tgt = (le[m] - me) / se * so + mo; le[m] = le[m] * (1 - MATCH) + tgt * MATCH
    ed = cv2.cvtColor(np.clip(le, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
w = cv2.GaussianBlur(cv2.erode(sel.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(np.float32), (0, 0), 1.5)[..., None]
skin[CY0:CY1, CX0:CX1] = np.clip(org * (1 - w) + ed * w, 0, 255).astype(np.uint8)
cv2.imwrite(rd + '/skin.jpg', skin, [cv2.IMWRITE_JPEG_QUALITY, 95, cv2.IMWRITE_JPEG_SAMPLING_FACTOR, cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])
print('옷 텍스처 넣음', AREA, 'warp', np.round(warp, 3).tolist())
