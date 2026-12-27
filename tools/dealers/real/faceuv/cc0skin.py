# CC0(MakeHuman) 피부로 바꾸기: cc0skin.py <pack dir> <MH diffuse png>
# 우리 몸 UV 는 MakeHuman 기본 UV 와 같은 배치라 같은 자리에서 바로 가져옴. 얼굴·턱밑·손·발 칸 전부 + 몸 칸의 맨살(라벨 0)
import sys, json, numpy as np, cv2
d, mh = sys.argv[1:3]
S = cv2.imread(d + '/real/skin.jpg'); M = cv2.imread(mh); R = S.shape[0]
assert M.shape == S.shape
cc = np.load('/home/claude/work/tx/cc.npy'); lb = np.load(d + '/real/clothlb.npz')['lb']
print({int(k): int((cc == k).sum()) for k in np.unique(cc)}, S.shape)
j = json.load(open(d + '/real/body.json')); b = open(d + '/real/body.bin', 'rb').read()
o, n = j['layout']['uv']; U = np.frombuffer(b[o:o + n], np.float32).reshape(-1, 2); print('uv', U.min(0), U.max(0))
dbg = M.copy()
for u, v in U[:14517]: cv2.circle(dbg, (int(u * R), int((1 - v) * R)), 2, (0, 255, 0), -1)
cv2.imwrite('/tmp/uvchk.jpg', cv2.resize(np.hstack([dbg, S]), (1600, 800)))
M = M.astype(np.float32)
# 두피는 머리카락 색 쪽으로 어둡게 (가르마·틈 사이로 살색이 안 비치게). 두피 = 머리 칸에서 MH 짧은 머리 자국이 있는 어두운 곳
head = cc == 2
L = cv2.cvtColor(M.astype(np.uint8), cv2.COLOR_BGR2LAB)[..., 0].astype(np.float32)
Ls = cv2.GaussianBlur(L, (0, 0), 14)
yy, xx = np.mgrid[0:R, 0:R]
sc = np.clip((172 - Ls) / 22, 0, 1) * head * (xx < 1640)
sc = cv2.GaussianBlur(sc.astype(np.float32), (0, 0), 5)[..., None]
hairc = np.array([22, 26, 38], np.float32)   # BGR
M = M * (1 - 0.9 * sc) + (hairc + (M - cv2.GaussianBlur(M, (0, 0), 6)) * 0.35) * 0.9 * sc
# 전체 톤: 노란기 조금 빼고 밝게 (게임 조명이 붉고 노래서)
lab = cv2.cvtColor(np.clip(M, 0, 255).astype(np.uint8), cv2.COLOR_BGR2LAB).astype(np.float32)
lab[..., 0] = np.clip(lab[..., 0] * 1.04 + 4, 0, 255); lab[..., 2] -= 5
M = cv2.cvtColor(np.clip(lab, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR).astype(np.float32)
cv2.imwrite('/tmp/uvb/cc0_full.png', np.clip(M, 0, 255).astype(np.uint8))
use = np.isin(cc, [2, 3, 4, 5, 6, 9]) | ((cc == 1) & (lb == 0))
use = use.astype(np.uint8)
# 칸 바깥 여백까지 (이음새 번짐 방지). 단 옷 칸은 안 침범
cloth = (cc == 1) & (lb > 0) | np.isin(cc, [7, 8])
use = cv2.dilate(use, np.ones((9, 9), np.uint8)).astype(bool) & ~cloth
acc = np.zeros((R, R), bool); acc[:80, :80] = True  # 머리띠 색 칸
use &= ~acc
a = use.astype(np.float32); ab = cv2.GaussianBlur(a, (0, 0), 1.5); ab[~use & ~cloth] = 0; ab[np.isin(cc, [2, 5, 6])] = 1; ab[acc] = 0
O = S * (1 - ab[..., None]) + M * ab[..., None]
out = np.clip(O, 0, 255).astype(np.uint8)
cv2.imwrite(d + '/real/skin.jpg', out, [cv2.IMWRITE_JPEG_QUALITY, 95])
cv2.imwrite(d + '/real/skin_s.jpg', cv2.resize(out, (1024, 1024), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 88])
cv2.imwrite('/tmp/cc0skin.jpg', cv2.resize(out, (900, 900)))
