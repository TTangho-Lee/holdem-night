# 산타 옷 흰 털 장식 두께 지도: 몸 텍스처에서 빨간 천 바로 옆의 흰 털 띠(가슴·어깨)를 찾아, 털 띠 안쪽일수록 높게(가장자리는 0으로 둥글게)
# 털 결(밝기 잔무늬)을 조금 섞어 울퉁불퉁하게. 게임은 이 값만큼 몸 표면을 바깥으로 띄운 털 껍데기를 만듦 (dealers.js trimMesh)
# 사용: trim.py <body_color.jpg> <out trim.png>
import sys, numpy as np, cv2
from scipy.spatial import cKDTree
src, out = sys.argv[1:3]
im = cv2.imread(src); im = cv2.resize(im, (1024, 1024), interpolation=cv2.INTER_AREA)
lab = cv2.cvtColor(cv2.GaussianBlur(im, (0, 0), 2.5), cv2.COLOR_BGR2LAB).astype(np.float32)
BP = np.fromfile('/home/user/dz/bk/b08/uv_body_pos.f32', np.float32).reshape(1024, 1024, 4)[::-1]
P = BP[..., :3]; v = BP[..., 3] > 0; Y = P[..., 1]
a = lab[..., 1] - 128; b = lab[..., 2] - 128
red = v & (a > 20) & (lab[..., 0] < 170)
cand = v & ~red & (lab[..., 0] > 120) & (Y > 118) & (Y < 146)  # 가슴 높이만 (치마 밑단은 치마 껍데기가 덮음)
d = np.full(Y.shape, 99.0); d[cand] = cKDTree(P[red][::4]).query(P[cand])[0]
fur = (d < 10) & (b < 10.5) & (a < 11)  # 빨간 천에서 10cm 안, 피부보다 덜 노란 흰색
fur = cv2.morphologyEx(fur.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
fur = cv2.morphologyEx(fur, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
n, lb, st, _ = cv2.connectedComponentsWithStats(fur, connectivity=8)  # 작은 조각(떠 보이는 털 부스러기) 버림
fur = np.isin(lb, [i for i in range(1, n) if st[i, cv2.CC_STAT_AREA] >= 600]).astype(np.uint8)
dist = cv2.distanceTransform(fur, cv2.DIST_L2, 5)
prof = np.clip(dist / 9, 0, 1); prof = prof * prof * (3 - 2 * prof)
L = cv2.cvtColor(im, cv2.COLOR_BGR2LAB)[..., 0].astype(np.float32)
hf = cv2.GaussianBlur((L - cv2.GaussianBlur(L, (0, 0), 4)) / 20, (0, 0), 1.5)
m = np.clip(prof * (0.9 + 0.15 * np.clip(hf, -1, 1)), 0, 1)
m = cv2.GaussianBlur(m, (0, 0), 2.5)
m = cv2.resize(m, (256, 256), interpolation=cv2.INTER_AREA)
cv2.imwrite(out, (m * 255).round().astype(np.uint8))
print('trim texels', int(fur.sum()))
