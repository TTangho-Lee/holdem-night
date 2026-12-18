# 사진 4장(앞·뒤·왼쪽·오른쪽)을 3D 몸에 비춰 텍스처로 굽기
#  views: 3D 몸(맨 마네킹)을 정해진 카메라 4대로 찍은 그림 + 각 화면 픽셀의 깊이를 저장 (밖에서 이 자세 그대로 사진을 그려 받음)
#  bake : 받은 사진 4장을 같은 카메라로 몸에 비춰 텍셀마다 색을 가져옴 (가려진 곳은 깊이로 거름, 몸이 카메라를 정면으로 볼수록 가중치 큼)
# 사용: projbake.py views <real 폴더> <out 폴더>
#       projbake.py bake  <real 폴더> <views 폴더> <front.png> <back.png> <left.png> <right.png>
import sys, os, json, numpy as np, cv2
mode, rd = sys.argv[1], sys.argv[2]
R = 2048; W, H = 1024, 1536; PX = 7.8; Y0 = 190.0  # 1cm = 7.8px, 화면 맨 위 = 높이 190cm
j = json.load(open(rd + '/body.json')); buf = open(rd + '/body.bin', 'rb').read()
def at(k, dt, w):
    o, nb = j['layout'][k]; return np.frombuffer(buf[o:o + nb], dt).reshape(-1, w).astype(np.float64 if dt == np.float32 else dt)
P = at('pos', np.float32, 3); N = at('nrm', np.float32, 3); U = at('uv', np.float32, 2); I = at('ind', np.uint32, 3)
if 'acc' in j: I = I[:26756]  # 덧붙인 장식(토끼귀 등)은 빼고 몸만
N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
VIEWS = {  # 이름: (오른쪽 벡터, 앞 벡터(카메라가 보는 방향))
    'front': ((1, 0, 0), (0, 0, -1)), 'back': ((-1, 0, 0), (0, 0, 1)),
    'left': ((0, 0, -1), (-1, 0, 0)),   # 딜러 왼쪽(+x)에서 봄
    'right': ((0, 0, 1), (1, 0, 0)),
}
def scr(p, v):
    r, f = np.array(VIEWS[v][0], float), np.array(VIEWS[v][1], float)
    return np.stack([W / 2 + (p @ r) * PX, (Y0 - p[..., 1]) * PX, p @ f], -1)  # x, y, 깊이(클수록 멀다)
def raster(v):
    S = scr(P, v); Z = np.full((H, W), np.inf, np.float32); T = np.full((H, W), -1, np.int32); B = np.zeros((H, W, 3), np.float32)
    for t, (a, b, c) in enumerate(I):
        pa, pb, pc = S[a], S[b], S[c]
        x0, x1 = int(max(np.floor(min(pa[0], pb[0], pc[0])), 0)), int(min(np.ceil(max(pa[0], pb[0], pc[0])), W - 1))
        y0, y1 = int(max(np.floor(min(pa[1], pb[1], pc[1])), 0)), int(min(np.ceil(max(pa[1], pb[1], pc[1])), H - 1))
        if x1 < x0 or y1 < y0: continue
        d = (pb[1] - pc[1]) * (pa[0] - pc[0]) + (pc[0] - pb[0]) * (pa[1] - pc[1])
        if abs(d) < 1e-9: continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        l0 = ((pb[1] - pc[1]) * (xs - pc[0]) + (pc[0] - pb[0]) * (ys - pc[1])) / d
        l1 = ((pc[1] - pa[1]) * (xs - pc[0]) + (pa[0] - pc[0]) * (ys - pc[1])) / d
        l2 = 1 - l0 - l1; m = (l0 >= -1e-4) & (l1 >= -1e-4) & (l2 >= -1e-4)
        if not m.any(): continue
        z = l0 * pa[2] + l1 * pb[2] + l2 * pc[2]
        yy, xx = (ys[m] - 0.5).astype(int), (xs[m] - 0.5).astype(int); zz = z[m]
        closer = zz < Z[yy, xx]
        yy, xx = yy[closer], xx[closer]; Z[yy, xx] = zz[closer]; T[yy, xx] = t
        B[yy, xx] = np.stack([l0[m][closer], l1[m][closer], l2[m][closer]], 1)
    return Z, T, B
if mode == 'views':
    od = sys.argv[3]; os.makedirs(od, exist_ok=True)
    for v in VIEWS:
        Z, T, B = raster(v); m = T >= 0
        nrm = np.zeros((H, W, 3)); nrm[m] = np.einsum('pk,pkc->pc', B[m], N[I[T[m]]])
        f = np.array(VIEWS[v][1], float); r = np.array(VIEWS[v][0], float)
        L = -f * 0.8 + np.array([0, 0.5, 0]) + r * 0.25; L /= np.linalg.norm(L)
        sh = np.clip(nrm @ L, 0, 1) * 0.75 + 0.25
        img = np.full((H, W, 3), 235, np.uint8)  # 밝은 회색 바탕
        img[m] = np.clip(sh[m, None] * np.array([200, 200, 205]), 0, 255).astype(np.uint8)
        cv2.imwrite(f'{od}/{v}.png', img)
        skin_ = cv2.imread(rd + '/skin.jpg'); uvx = np.einsum('pk,pkc->pc', B[m], U[I[T[m]]])
        tx = np.full((H, W, 3), 235, np.uint8)
        tx[m] = skin_[np.clip(((1 - uvx[:, 1]) * R).astype(int), 0, R - 1), np.clip((uvx[:, 0] * R).astype(int), 0, R - 1)]
        cv2.imwrite(f'{od}/{v}_지금.png', tx)  # 지금 텍스처를 입힌 모습 (조명 없음)
        np.savez_compressed(f'{od}/{v}_z.npz', z=Z.astype(np.float32))
        print(v, '마네킹 픽셀', int(m.sum()))
    json.dump({'W': W, 'H': H, 'PX': PX, 'Y0': Y0}, open(f'{od}/cam.json', 'w'))
    sys.exit(0)
# ---- bake ----
vd = sys.argv[3]; photos = dict(zip(['front', 'back', 'left', 'right'], sys.argv[4:8]))
sst = lambda e0, e1, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - e0) / (e1 - e0), 0, 1))
# 텍셀마다 3D 위치·노멀
uvp = np.stack([U[:, 0] * R - 0.5, (1 - U[:, 1]) * R - 0.5], 1)
POS = np.zeros((R, R, 3), np.float32); NRM = np.zeros((R, R, 3), np.float32); COV = np.zeros((R, R), bool)
for t, (a, b, c) in enumerate(I):
    pa, pb, pc = uvp[a], uvp[b], uvp[c]
    x0, x1 = int(max(np.floor(min(pa[0], pb[0], pc[0])), 0)), int(min(np.ceil(max(pa[0], pb[0], pc[0])), R - 1))
    y0, y1 = int(max(np.floor(min(pa[1], pb[1], pc[1])), 0)), int(min(np.ceil(max(pa[1], pb[1], pc[1])), R - 1))
    if x1 < x0 or y1 < y0: continue
    d = (pb[1] - pc[1]) * (pa[0] - pc[0]) + (pc[0] - pb[0]) * (pa[1] - pc[1])
    if abs(d) < 1e-12: continue
    xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
    l0 = ((pb[1] - pc[1]) * (xs - pc[0]) + (pc[0] - pb[0]) * (ys - pc[1])) / d
    l1 = ((pc[1] - pa[1]) * (xs - pc[0]) + (pa[0] - pc[0]) * (ys - pc[1])) / d
    l2 = 1 - l0 - l1; m = (l0 >= -1e-3) & (l1 >= -1e-3) & (l2 >= -1e-3)
    if not m.any(): continue
    L_ = np.stack([l0[m], l1[m], l2[m]], 1); yy, xx = ys[m], xs[m]
    POS[yy, xx] = L_ @ P[[a, b, c]]; NRM[yy, xx] = L_ @ N[[a, b, c]]; COV[yy, xx] = True
ci = np.argwhere(COV); pp = POS[COV].astype(np.float64); nn = NRM[COV].astype(np.float64)
nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
acc = np.zeros((len(pp), 3)); wacc = np.zeros(len(pp))
def remap1(img, x, y, interp=cv2.INTER_LINEAR, border=0):
    n = len(x); Wd = 1024; Hd = (n + Wd - 1) // Wd
    def g(a): b = np.zeros(Hd * Wd, np.float32); b[:n] = a; return b.reshape(Hd, Wd)
    o = cv2.remap(img, g(x), g(y), interp, borderMode=cv2.BORDER_CONSTANT, borderValue=border)
    return o.reshape(Hd * Wd, -1)[:n] if o.ndim == 3 else o.reshape(-1)[:n]
for v, ph in photos.items():
    if ph in ('-', ''): continue
    Z = np.load(f'{vd}/{v}_z.npz')['z']; man = np.isfinite(Z)
    img = cv2.imread(ph)[:, :, :3]; img = cv2.resize(img, (W, H), interpolation=cv2.INTER_AREA)
    # 사진 사람 칸(바탕 밝은 회색이 아닌 곳)을 마네킹 실루엣에 맞춤 (아핀)
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB).astype(np.float32); bg = np.median(np.concatenate([lab[:40].reshape(-1, 3), lab[:, :40].reshape(-1, 3)]), 0)
    pm = (np.linalg.norm(lab - bg, axis=2) > 12).astype(np.float32)
    warp = np.eye(2, 3, dtype=np.float32)
    try:
        _, warp = cv2.findTransformECC(cv2.GaussianBlur(man.astype(np.float32), (0, 0), 6), cv2.GaussianBlur(pm, (0, 0), 6), warp, cv2.MOTION_AFFINE, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-6), None, 5)
        if np.abs(warp[:, :2] - np.eye(2)).max() > 0.25 or np.abs(warp[:, 2]).max() > 200: warp = np.eye(2, 3, dtype=np.float32)
    except cv2.error: pass
    img = cv2.warpAffine(img, warp, (W, H), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
    S = scr(pp, v)
    zs = remap1(np.where(man, Z, 1e9).astype(np.float32), S[:, 0] - 0.5, S[:, 1] - 0.5, cv2.INTER_NEAREST, 1e9)
    vis = np.abs(S[:, 2] - zs) < 0.6
    f = np.array(VIEWS[v][1], float); facing = np.clip(-(nn @ f), 0, 1)
    edge = cv2.distanceTransform(man.astype(np.uint8), cv2.DIST_L2, 5)  # 실루엣 가장자리는 믿기 어려움
    ew = sst(2, 10, remap1(edge.astype(np.float32), S[:, 0] - 0.5, S[:, 1] - 0.5))
    w = vis * facing ** 3 * ew
    col = remap1(img, S[:, 0] - 0.5, S[:, 1] - 0.5).astype(np.float64)
    acc += col * w[:, None]; wacc += w
    print(v, '보이는 텍셀', int((w > 0.05).sum()), 'warp', np.round(warp, 3).tolist())
skin = cv2.imread(rd + '/skin.jpg').astype(np.float64)
org = skin[ci[:, 0], ci[:, 1]]
new = acc / np.maximum(wacc, 1e-9)[:, None]
a = sst(0.02, 0.15, wacc)[:, None]
skin[ci[:, 0], ci[:, 1]] = org * (1 - a) + new * a
# 텍셀 사이 빈틈 메움 없이 저장 (조각 가장자리는 원래 색)
cv2.imwrite(rd + '/skin.jpg', np.clip(skin, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 95, cv2.IMWRITE_JPEG_SAMPLING_FACTOR, cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])
print('사진으로 구운 텍셀', int((a[:, 0] > 0.5).sum()), '/', len(pp))
