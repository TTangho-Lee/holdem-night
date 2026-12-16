# F08 머리 껍데기(머리카락 덩어리 모양 메시)를 기증 머리 모양에 맞게 줄이는 변위 계산
import json, sys, numpy as np, trimesh
from PIL import Image
from scipy.sparse.csgraph import connected_components
from scipy.sparse import coo_matrix
BK = '/home/user/dz/bk/'
def load(n):
    r = json.load(open(BK + f'hg_{n}.json'))
    return np.array(r['P']).reshape(-1, 3), np.array(r['U']).reshape(-1, 2), np.array(r['N']).reshape(-1, 3)
P, U, N = load('F08')
T = len(P) // 3
# UV 섬 나누기: 같은 uv 좌표를 공유하는 삼각형끼리 연결
uk = [tuple(np.round(u, 5)) for u in U]
ids = {}; vid = np.array([ids.setdefault(k, len(ids)) for k in uk])
tri = vid.reshape(-1, 3)
rows = np.concatenate([tri[:, 0], tri[:, 1], tri[:, 2]]); cols = np.concatenate([tri[:, 1], tri[:, 2], tri[:, 0]])
nc, lab = connected_components(coo_matrix((np.ones(len(rows)), (rows, cols)), shape=(len(ids), len(ids))), directed=False)
tl = lab[tri[:, 0]]
tex = np.asarray(Image.open('/home/user/dz/src/Female_Adult_08/head_color.png').convert('RGB')).astype(float)
H = tex.shape[0]
cu = U.reshape(-1, 3, 2).mean(1)
px = np.clip((cu[:, 0] % 1) * H, 0, H - 1).astype(int); py = np.clip((1 - cu[:, 1] % 1) * H, 0, H - 1).astype(int)
col = tex[py, px]
hair_isl = []
for k in range(nc):
    m = tl == k
    if m.sum() < 8: continue
    c = col[m].mean(0); lum = c.mean()
    # 머리카락 섬: 어둡고 붉은기 적음
    isHair = lum < 75 and c[1] / c[0] > 0.62
    print(k, m.sum(), np.round(c), 'hair' if isHair else '')
    if isHair: hair_isl.append(k)
hairT = np.isin(tl, hair_isl)
key = lambda p: tuple(np.round(p, 2))
hk = set(key(p) for p in P.reshape(-1, 3)[np.repeat(hairT, 3)])
fk = set(key(p) for p in P.reshape(-1, 3)[np.repeat(~hairT, 3)])
inner = hk - fk; edge = hk & fk
print('shell verts', len(inner), 'edge', len(edge))
# 미리보기
im = Image.fromarray(tex.astype(np.uint8)).resize((512, 512)); a = np.asarray(im).copy()
for t in np.where(hairT)[0]:
    x, y = int(cu[t, 0] % 1 * 512), int((1 - cu[t, 1] % 1) * 512); a[max(0,y-1):y+2, max(0,x-1):x+2] = (0, 255, 0)
Image.fromarray(a).save('/tmp/shell_cls.jpg')
np.save(BK + 'f08_shellkeys.npy', np.array(sorted(inner)))
np.save(BK + 'f08_edgekeys.npy', np.array(sorted(edge)))
# 머리카락 섬 마스크(UV, 1024) — hairtex.py가 머리 덩어리 색에 가닥 색을 맞출 때 씀
import cv2
mk = np.zeros((1024, 1024), np.uint8)
for t in np.where(hairT)[0]:
    uv = U[t * 3:t * 3 + 3]; pts = np.stack([(uv[:, 0] % 1) * 1024, (1 - uv[:, 1] % 1) * 1024], 1).astype(np.int32)
    cv2.fillPoly(mk, [pts], 255)
cv2.imwrite(BK + 'f08_hairmask.png', cv2.erode(mk, np.ones((5, 5), np.uint8)))
