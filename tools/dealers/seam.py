# 목 밑 경계(머리 메시가 끝나고 몸 메시가 시작하는 둘레선)를 안 보이게: 머리 텍스처의 목 피부색을 둘레선에서 몸 피부색과 같게 맞추고
# (둘레선에서 5cm 위로 갈수록 원래 색), 둘레선 바로 양쪽 0.8cm는 잔무늬를 눌러 가는 줄이 안 생기게 함.
# 몸 텍스처는 얼굴 두 벌이 같이 쓰므로 머리 쪽만 몸에 맞추고, 몸 쪽은 둘레선 줄 누르기와 머리 밑에 가려진 곳 채우기만 함.
# 사용: seam.py body <body in> <body out>
#       seam.py head <head in> <body in> <head out>
# 원래 모델(F08) 메시 정보: bk/hg_F08.json(머리 삼각형), bk/b08/uv_*_pos.f32(텍스처 칸 → 3D 위치), bk/f08_hairmask.png
import sys, json, numpy as np, cv2
from scipy.spatial import cKDTree
B = '/home/user/dz/bk/'
S = 1024

def ring():
    g = json.load(open(B + 'hg_F08.json')); P = np.array(g['P']).reshape(-1, 3)
    uq, inv = np.unique(np.round(P, 3), axis=0, return_inverse=True); inv = inv.reshape(-1, 3)
    E = np.sort(np.concatenate([inv[:, [0, 1]], inv[:, [1, 2]], inv[:, [2, 0]]]), 1)
    e, c = np.unique(E, axis=0, return_counts=True); b = e[c == 1]; b = b[uq[b].mean(1)[:, 2] < 150]
    pts = []
    for i, j in b:
        a, q = uq[i], uq[j]
        for t in np.linspace(0, 1, int(np.ceil(np.linalg.norm(a - q) / 0.15)) + 1): pts.append(a * (1 - t) + q * t)
    r = np.array(pts); return np.stack([r[:, 0], r[:, 2], -r[:, 1]], 1)  # 월드 좌표(y 위)

def posmap(n):
    M = np.fromfile(f'{B}b08/uv_{n}_pos.f32', np.float32).reshape(1024, 1024, 4)[::-1]
    return M[..., :3], M[..., 3] > 0

def lab(p):
    im = cv2.imread(p); sz = im.shape[0]
    if sz != S: im = cv2.resize(im, (S, S), interpolation=cv2.INTER_AREA)
    return cv2.cvtColor(im, cv2.COLOR_BGR2LAB).astype(np.float32), sz

def put(L, p, sz):
    im = cv2.cvtColor(np.clip(L, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
    if sz != S: im = cv2.resize(im, (sz, sz), interpolation=cv2.INTER_CUBIC)
    cv2.imwrite(p, im, [cv2.IMWRITE_JPEG_QUALITY, 95])

def mblur(L, m, s):  # 가려진 칸을 빼고 흐리기
    w = cv2.GaussianBlur(m.astype(np.float32), (0, 0), s)
    return cv2.GaussianBlur(L * m[..., None], (0, 0), s) / np.maximum(w, 1e-4)[..., None]

def pad(L, valid, n=14):
    # 텍스처 조각 바깥 여백을 조각 가장자리 색으로 다시 채움: 여백이 어두우면 게임에서 가장자리가 가는 줄로 보임
    L = L.copy(); v = valid.copy(); k = np.ones((3, 3), np.uint8)
    for _ in range(n):
        g = cv2.dilate(v.astype(np.uint8), k).astype(bool) & ~v
        if not g.any(): break
        avg = cv2.blur(L * v[..., None], (3, 3)) / np.maximum(cv2.blur(v.astype(np.float32), (3, 3)), 1e-4)[..., None]
        L[g] = avg[g]; v |= g
    return L

ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
R = ring(); TR = cKDTree(R)
HPp, hv = posmap('head'); BPp, bv = posmap('body')
dH = np.full((S, S), 99.0); dH[hv] = TR.query(HPp[hv])[0]
dB = np.full((S, S), 99.0); dB[bv] = TR.query(BPp[bv])[0]
# 머리 밑에 가려진 몸(목 안쪽): 머리 표면에서 0.3cm 안이고 둘레선에서 0.5cm 넘게 안쪽
TH = cKDTree(HPp[hv][::3])
near = np.zeros((S, S), bool); near[bv] = TH.query(BPp[bv], distance_upper_bound=0.3)[0] < 0.3
covered = near & (dB > 0.5)

def body_side(BL):
    """둘레선 점마다 바로 바깥 몸 피부색(1.5cm 안 중앙값)과 피부 여부"""
    sel = bv & ~covered & (dB < 1.5)
    pos, col = BPp[sel], BL[sel]
    # 피부 기준색: 사진에서 잰 피부색(skin.json, 몸 텍스처 옆에 있으면). 목 밑이 옷(깃·검은 옷·흰 셔츠)이면 맞추지 않음
    import os
    sj = os.path.join(os.path.dirname(os.path.abspath(sys.argv[2])), 'skin.json')
    ref = np.array(json.load(open(sj))['skinLab'], np.float32) if os.path.exists(sj) else np.median(col, 0)
    skin = (np.linalg.norm(col[:, 1:] - ref[1:], axis=1) < 10) & (col[:, 0] > 100)
    T = cKDTree(pos); out = np.zeros((len(R), 3), np.float32); ok = np.zeros(len(R), bool)
    for i, idx in enumerate(T.query_ball_point(R, 1.5)):
        idx = np.array(idx, int); k = idx[skin[idx]] if len(idx) else idx
        if len(k) > 0.4 * max(len(idx), 1) and len(k) > 8: out[i] = np.median(col[k], 0); ok[i] = True
    return out, ok

if sys.argv[1] == 'body':
    BL, sz = lab(sys.argv[2])
    Bc, ok = body_side(BL)
    skin = bv & ~covered
    low = mblur(BL, skin, 6)
    w = (1 - ss(0.1, 0.8, dB)) * 0.7 * skin  # 둘레선 바로 바깥 잔무늬 눌러 줄 없애기
    out = BL * (1 - w[..., None]) + low * w[..., None]
    # 가려진 목 안쪽: 가장 가까운 둘레선 바깥 피부색으로 채움(틈으로 보여도 같은 색)
    if ok.any():
        Tk = cKDTree(R[ok]); _, j = Tk.query(BPp[covered]); out[covered] = Bc[ok][j]
    put(pad(out, bv), sys.argv[3], sz)
    print('body seam', int(ok.sum()), '/', len(R), 'ring points on skin')
else:
    HL, sz = lab(sys.argv[2]); BL, _ = lab(sys.argv[3])
    Bc, ok = body_side(BL)
    hair = cv2.resize(cv2.imread(B + 'f08_hairmask.png', 0), (S, S)) > 100
    hair = cv2.dilate(hair.astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool)
    yy, xx = np.mgrid[0:S, 0:S] / S
    skin = hv & ~hair & ~((xx < 0.36) & (yy > 0.83))
    sel = skin & (dH < 1.5)
    T = cKDTree(HPp[sel]); hcol = HL[sel]
    Hc = np.zeros((len(R), 3), np.float32); hok = np.zeros(len(R), bool)
    for i, idx in enumerate(T.query_ball_point(R, 1.5)):
        if len(idx) > 8: Hc[i] = np.median(hcol[idx], 0); hok[i] = True
    good = ok & hok
    if good.sum() < 0.3 * len(R):
        put(pad(HL, hv), sys.argv[4], sz); print('head seam skipped (neck base not bare skin), edges padded'); sys.exit()
    D = np.clip((Bc - Hc)[good], [-25, -8, -8], [25, 8, 8])  # 사진 그림자 한 점 때문에 크게 튀지 않게
    # 둘레선을 따라 차이를 부드럽게 (이웃 3cm 중앙값)
    Tg = cKDTree(R[good]); D = np.array([np.median(D[ix], 0) for ix in Tg.query_ball_point(R[good], 3.0)])
    m = skin & (dH < 5)
    dist, j = Tg.query(HPp[m], k=8)
    wt = 1 / (dist + 0.3); delta = (D[j] * wt[..., None]).sum(1) / wt.sum(1)[:, None]
    w = 1 - ss(0, 5, dH[m])
    out = HL.copy(); out[m] += delta * w[:, None]
    # 목에 남은 사진 그림자 얼룩(주변보다 확 어두운 곳)은 둘레선 근처에서만 주변 밝기로 올림
    big = mblur(out, skin, 14); dl = big[..., 0] - out[..., 0]
    lift = np.clip((dl - 10) / 20, 0, 1) * (1 - ss(3, 6, dH)) * skin
    out[..., 0] += lift * (dl - 6).clip(0)
    low = mblur(out, skin, 6)
    w2 = (1 - ss(0.1, 0.8, dH)) * 0.7 * skin
    out = out * (1 - w2[..., None]) + low * w2[..., None]
    put(pad(out, hv), sys.argv[4], sz)
    print('head seam: mean shift L/a/b', D.mean(0).round(1), 'max', np.abs(D).max(0).round(1))
