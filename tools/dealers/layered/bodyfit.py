# 맨몸 윤곽을 사진에 맞춤 (피부가 보이는 곳만: 팔·어깨·목·다리). 앞·옆·뒤 사진에서 몸 윤곽 픽셀마다 사진 경계까지의 차이를 재고
# 라플라시안 편집으로 몸을 부드럽게 옮김. 옷에 덮인 곳은 사진 옷 윤곽 밖으로 나온 만큼만 안으로 당김
# python3 bodyfit.py <n> → d<n>/body.npz (V: 목 조정 전 바인드 좌표), 확인 그림 /tmp/bf<n>.jpg
import sys, numpy as np, cv2, scipy.sparse as sp
sys.path.insert(0, '/home/user/ly')
import mhbody, photocam, gl, common
n = int(sys.argv[1]); D = f'/home/user/ly/d{n}'; IN = f'/home/user/dz/in/{n}'
t = mhbody.topology(); T = t['T']; bv = t['bv']
V0 = np.load(f'{D}/head.npz')['V']; si, sw, names = mhbody.weights()
wh = common.head_weight(si, sw, names); k, s = common.neck(n)
Va = common.neck_adjust(V0, wh, k, s)
R = common.rig(); rot = photocam.PhotoCam(n, 'front').rot; Wp = R.pose(rot)
S = np.stack([Wp[nm] @ R.inv[nm] for nm in names])
Mv = np.einsum('nk,nkij->nij', sw, S[si.astype(int)])[:, :3, :3]  # 점별 섞인 회전(+늘림)
armw_ = (sw * np.isin(si.astype(int), [names.index(x) for x in names if any(a in x for a in ('UpperArm', 'Forearm', 'Clavicle'))])).sum(1)
hands = np.isin(si.astype(int), [names.index(x) for x in names if 'Hand' in x or 'Finger' in x or 'Foot' in x or 'Toe' in x])
handw = (sw * hands).sum(1)
cams = {v: photocam.PhotoCam(n, v) for v in ('front', 'side', 'back')}
imgs = {v: cv2.imread(f'{IN}/{v}.png') for v in cams}; clss = {v: cv2.imread(f'{IN}/{v}_cls.png', 0) for v in cams}
NV = len(V0); inb = np.zeros(NV, bool); inb[bv] = True
free = inb & (wh < 0.3)
V = Va.copy()
for it in range(4):
    P = R.skin(V, si.astype(int), sw, Wp, names)
    rows, tg = [], []
    vis = []
    for v, cam in cams.items():
        cls = clss[v]; H, W = cls.shape
        q, d = cam.proj(P)
        clip = np.stack([q[:, 0] / W * 2 - 1, 1 - q[:, 1] / H * 2, (d - d.min()) / (np.ptp(d) + 1) * 2 - 1, np.ones(len(q))], 1)
        _, tid = gl.raster(clip, T, d[:, None], W, H)
        m = (tid >= 0).astype(np.uint8)
        edge = m & (1 - cv2.erode(m, np.ones((3, 3), np.uint8)))
        dt = cv2.distanceTransform(m, cv2.DIST_L2, 5); gx = cv2.Sobel(dt, cv2.CV_32F, 1, 0, ksize=5); gy = cv2.Sobel(dt, cv2.CV_32F, 0, 1, ksize=5)
        person = (cls > 0) & (cls != 1)
        hair = cls == 1
        ys, xs = np.where(edge > 0)
        acc = {}
        # 사진 속 손 둘레(12cm)는 몸통·다리에 맞추지 않음 (손 피부를 엉덩이로 착각)
        hj = np.array([Wp[b][:3, 3] for b in ('Bip01_L_Hand', 'Bip01_R_Hand', 'Bip01_L_Finger2', 'Bip01_R_Finger2', 'Bip01_L_Finger21', 'Bip01_R_Finger21')])
        hq, _ = cam.proj(hj)
        for y, x in zip(ys, xs):
            nx, ny = -gx[y, x], -gy[y, x]; l = np.hypot(nx, ny)
            if l < 1e-6: continue
            nx, ny = nx / l, ny / l
            tri = tid[y, x]; vv = T[tri][np.argmin(np.hypot(q[T[tri], 0] - x, q[T[tri], 1] - y))]
            if wh[vv] > 0.3 or handw[vv] > 0.3: continue
            shy = Wp['Bip01_L_UpperArm'][1, 3]
            if armw_[vv] < 0.5 and V[vv, 1] > 95 and V[vv, 1] < shy + 1.0: continue  # 가슴·배는 맞추지 않음 (머리카락·옷 경계 착각)
            if armw_[vv] < 0.5 and np.min(np.hypot(hq[:, 0] - x, hq[:, 1] - y)) < 12 * cam.s: continue
            # 사진에서 경계 찾기: 모델 경계에서 바깥/안쪽으로 ±30px
            prof = []
            for k_ in range(-30, 31):
                xx, yy = int(round(x + nx * k_)), int(round(y + ny * k_))
                if not (0 <= xx < W and 0 <= yy < H): prof.append(-1); continue
                prof.append(2 if hair[yy, xx] else (1 if person[yy, xx] else 0))
            prof = np.array(prof)
            if (prof == 2).any() or (prof == -1).any(): continue  # 머리카락에 가린 곳은 건너뜀
            # 안(사람)에서 밖(바탕)으로 바뀌는 자리, 0 에 가장 가까운 것
            ch = [k_ - 30 for k_ in range(60) if prof[k_] == 1 and prof[k_ + 1] == 0]
            if not ch: continue
            off = min(ch, key=abs) + 0.5
            yy, xx = int(round(y + ny * (off - 2))), int(round(x + nx * (off - 2)))
            c = cls[np.clip(yy, 0, H - 1), np.clip(xx, 0, W - 1)]
            skin = c in (2, 3)
            if not skin: continue
            if V[vv, 1] > R.bind['Bip01_Neck'][1, 3] - 4 and c != 2: continue
            if V[vv, 1] > R.bind['Bip01_Neck'][1, 3]: continue  # 목 위쪽(턱 밑)은 맞추지 않고 머리와 목 아래 사이를 부드럽게 이음 (턱 밑 턱짐 방지)  # 목 점은 목 피부(2)에만: 턱·귀(얼굴 3) 윤곽에 끌려 목 앞·옆이 튀어나와 날개처럼 보였음  # 옷·신발: 맨몸은 맞추지 않음 (옷 만들 때 옷 쪽에서 맞춤)
            off = float(np.clip(off, -2.5 * cam.s, 2.5 * cam.s))
            dpx = np.array([nx * off, ny * off])
            dm = (dpx[0] * cam.r - dpx[1] * cam.u) / cam.s  # 자세 좌표 cm
            a = acc.setdefault(vv, [np.zeros(3), 0]); a[0] += dm; a[1] += 1
        for vv, (dm, c) in acc.items():
            db = np.linalg.solve(Mv[vv], dm / c)
            rows.append(vv); tg.append(V[vv] + db)
        vis.append((v, q, m))
    rows = np.array(rows, int); tg = np.array(tg).reshape(-1, 3)
    if len(rows) < 5: print('맞출 점 없음'); break
    # 같은 점이 여러 보기에서 나오면 평균
    u_, inv = np.unique(rows, return_inverse=True); tgm = np.zeros((len(u_), 3)); np.add.at(tgm, inv, tg); tgm /= np.bincount(inv)[:, None]
    C = sp.coo_matrix((np.ones(len(u_)), (np.arange(len(u_)), u_)), shape=(len(u_), NV)).tocsr()
    mv = np.linalg.norm(tgm - V[u_], axis=1)
    print(f'it {it}: 맞춘 점 {len(u_)}, 평균 차이 {mv.mean():.2f}cm, 최대 {mv.max():.2f}')
    V = common.lap_edit(V, T, free, C, tgm, wl=1.0, wc=0.6)
np.savez(f'{D}/body.npz', V=common.neck_adjust(V, wh, k, s, inverse=True))
# 확인: 윤곽 겹치기
P = R.skin(V, si.astype(int), sw, Wp, names); outs = []
for v, cam in cams.items():
    img = imgs[v].copy(); H, W = img.shape[:2]; q, d = cam.proj(P)
    clip = np.stack([q[:, 0] / W * 2 - 1, 1 - q[:, 1] / H * 2, (d - d.min()) / (np.ptp(d) + 1) * 2 - 1, np.ones(len(q))], 1)
    _, tid = gl.raster(clip, T, d[:, None], W, H); cnt, _ = cv2.findContours((tid >= 0).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    cv2.drawContours(img, cnt, -1, (0, 255, 0), 1); outs.append(img)
cv2.imwrite(f'/tmp/bf{n}.jpg', cv2.resize(np.concatenate(outs, 1), None, fx=0.6, fy=0.6))
