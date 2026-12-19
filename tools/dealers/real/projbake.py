# 사진 4장(앞·뒤·왼쪽·오른쪽)을 3D 몸에 비춰 텍스처로 굽기
#  views: 3D 몸(맨 마네킹)을 정해진 카메라 4대로 찍은 그림 + 각 화면 픽셀의 깊이를 저장 (밖에서 이 자세 그대로 사진을 그려 받음)
#  bake : 받은 사진 4장을 같은 카메라로 몸에 비춰 텍셀마다 색을 가져옴 (가려진 곳은 깊이로 거름, 몸이 카메라를 정면으로 볼수록 가중치 큼)
# 사용: projbake.py views <real 폴더> <out 폴더>
#       projbake.py bake  <real 폴더> <views 폴더> <front.png> <back.png> <left.png> <right.png>
import sys, os, json, numpy as np, cv2
mode, rd = sys.argv[1], sys.argv[2]
R = 2048; W, H = 1024, 1536; PX = 7.8; Y0 = 190.0  # 1cm = 7.8px, 화면 맨 위 = 높이 190cm
# 카메라: views 는 환경변수 PX(1cm 당 픽셀)·TOP(머리 위 여백 cm, 주면 화면 맨 위 = 머리끝 + TOP)로 바꿀 수 있음. bake 는 views 폴더의 cam.json 을 따름
_cj = (sys.argv[3] + '/cam.json') if len(sys.argv) > 3 else ''
ROT = 0.0; OX = OY = None  # 화면 돌림(라디안)·원점 (얼굴 사진 구도에 맞출 때)
if mode == 'bake' and os.path.exists(_cj): _c = json.load(open(_cj)); W, H, PX, Y0 = _c['W'], _c['H'], _c['PX'], _c['Y0']; ROT, OX, OY = _c.get('ROT', 0.0), _c.get('OX'), _c.get('OY'); _org = _c.get('ORG', {})
elif mode == 'views':
    PX = float(os.environ.get('PX', PX)); W = int(os.environ.get('W', W)); H = int(os.environ.get('H', H)); ROT = float(os.environ.get('ROT', 0))
    if os.environ.get('OX'): OX, OY = float(os.environ['OX']), float(os.environ['OY'])
j = json.load(open(rd + '/body.json')); buf = open(rd + '/body.bin', 'rb').read()
def at(k, dt, w):
    o, nb = j['layout'][k]; return np.frombuffer(buf[o:o + nb], dt).reshape(-1, w).astype(np.float64 if dt == np.float32 else dt)
P = at('pos', np.float32, 3); N = at('nrm', np.float32, 3); U = at('uv', np.float32, 2); I = at('ind', np.uint32, 3)
if 'acc' in j: I = I[:26756]  # 덧붙인 장식(토끼귀 등)은 빼고 몸만
# 목 줄이기 (게임 dealers.js 의 NECK_K 와 같게): 머리 뼈 아래로 달린 점들을 목뼈→머리뼈 방향으로 (1-K) 만큼 당김
NECKK = float(_c.get('NECKK', 1.0)) if (mode == 'bake' and os.path.exists(_cj)) else float(os.environ.get('NECKK', 1.0))
HEADS = float(_c.get('HEADS', 1.0)) if (mode == 'bake' and os.path.exists(_cj)) else float(os.environ.get('HEADS', 1.0))  # 머리 크기 (머리 뼈 기준 배율)
if NECKK != 1.0 or HEADS != 1.0:
    _sw = at('sw', np.float32, 4); _si = at('si', np.uint8, 4) if j['layout']['si'][1] == len(P) * 4 else at('si', np.uint16, 4)
    _f = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'f08_bones.json')))
    _under = {n for n in _f['parent'] if (lambda n: any(x == 'Bip01_Head' for x in _f['chain'][n]))(n)} | {'Bip01_Head'}
    _hb = np.array([n in _under for n in j['bones']], float)
    _wh = (_sw * _hb[_si.astype(int)]).sum(1)
    _J = np.array(_f['head']); _J2 = _J - (1 - NECKK) * np.array(_f['neck_to_head'])
    P = P + _wh[:, None] * ((_J2 + HEADS * (P - _J)) - P)
if mode == 'views' and os.environ.get('TOP'): Y0 = float(P[np.unique(I), 1].max()) + float(os.environ['TOP'])  # 토르소: 머리끝 기준
N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
# 카메라: 방위 a(도, 0 = 딜러 앞, 90 = 딜러 왼쪽, 반시계) · 높이 e(도, + 위에서 내려다봄). 화면 오른쪽 r, 화면 위 u, 보는 방향 f
def _axes(a, e):
    a, e = np.radians(a), np.radians(e)
    c = np.array([np.cos(e) * np.sin(a), np.sin(e), np.cos(e) * np.cos(a)]); f = -c
    r = np.array([np.cos(a), 0.0, -np.sin(a)]); u = np.cross(r, f)
    return r, f, u
_OLD = {'front': 0, 'front_left': 45, 'left': 90, 'back_left': 135, 'back': 180, 'back_right': 225, 'right': 270, 'front_right': 315}
VIEWS = {k: _axes(a, 0) for k, a in _OLD.items()}  # 예전 이름 (수평 8방향)
for _a in range(0, 360, 45): VIEWS[f'h{_a}'] = _axes(_a, 0)
for _a in range(0, 360, 90): VIEWS[f'u{_a}'] = _axes(_a, 45); VIEWS[f'd{_a}'] = _axes(_a, -45)
VIEWS['top'] = _axes(0, 90); VIEWS['bot'] = _axes(0, -90)  # 위: 화면 아래 = 딜러 앞 / 아래: 화면 위 = 딜러 앞
DEFAULT_VIEWS = list(_OLD)
ORG = {}  # 뷰별 화면 원점 (FIT 으로 맞춘 것)
if mode == 'bake' and os.path.exists(_cj): ORG.update({k: tuple(v) for k, v in _org.items()})
def scr(p, v):
    r, f, up = VIEWS[v]
    u, w = (p @ r) * PX, -(p @ up) * PX; c, s_ = np.cos(ROT), np.sin(ROT)
    ox, oy = ORG[v] if v in ORG else ((W / 2, Y0 * PX) if OX is None else (OX, OY))
    return np.stack([ox + c * u - s_ * w, oy + s_ * u + c * w, p @ f], -1)  # x, y, 깊이(클수록 멀다)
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
    for v in [x for x in os.environ.get('VIEWS_ONLY', ','.join(DEFAULT_VIEWS)).split(',') if x]:
        if os.environ.get('FIT'):  # 이 높이(cm)보다 위의 몸을 화면 가운데에 (위·아래·대각선 뷰)
            _q = P[np.unique(I)]; _q = _q[_q[:, 1] > float(os.environ['FIT'])]; _r, _f, _u = VIEWS[v]
            _x, _y = _q @ _r * PX, -(_q @ _u) * PX; ORG[v] = (W / 2 - (_x.min() + _x.max()) / 2, H / 2 - (_y.min() + _y.max()) / 2)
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
    if os.path.exists(f'{od}/cam.json'): ORG = {**json.load(open(f'{od}/cam.json')).get('ORG', {}), **ORG}  # 같은 폴더에 나눠 찍은 뷰들의 원점 합침
    json.dump({'W': W, 'H': H, 'PX': PX, 'Y0': Y0, 'ROT': ROT, 'OX': OX, 'OY': OY, 'NECKK': NECKK, 'HEADS': HEADS, 'ORG': ORG}, open(f'{od}/cam.json', 'w'))
    sys.exit(0)
# ---- bake ----
vd = sys.argv[3]; args_ = sys.argv[4:]
photos = dict(a.split('=', 1) for a in args_) if all('=' in a and a.split('=', 1)[0] in VIEWS for a in args_) else dict(zip(['front', 'back', 'left', 'right'], args_))
sst = lambda e0, e1, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - e0) / (e1 - e0), 0, 1))
# 텍셀마다 3D 위치·노멀
uvp = np.stack([U[:, 0] * R - 0.5, (1 - U[:, 1]) * R - 0.5], 1)
POS = np.zeros((R, R, 3), np.float32); NRM = np.zeros((R, R, 3), np.float32); COV = np.zeros((R, R), bool); TT = np.full((R, R), -1, np.int32); BB = np.zeros((R, R, 3), np.float32)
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
    POS[yy, xx] = L_ @ P[[a, b, c]]; NRM[yy, xx] = L_ @ N[[a, b, c]]; COV[yy, xx] = True; TT[yy, xx] = t; BB[yy, xx] = L_
ci = np.argwhere(COV); pp = POS[COV].astype(np.float64); nn = NRM[COV].astype(np.float64)
nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
acc = np.zeros((len(pp), 3)); wacc = np.zeros(len(pp))
def remap1(img, x, y, interp=cv2.INTER_LINEAR, border=0):
    n = len(x); Wd = 1024; Hd = (n + Wd - 1) // Wd
    def g(a): b = np.zeros(Hd * Wd, np.float32); b[:n] = a; return b.reshape(Hd, Wd)
    o = cv2.remap(img, g(x), g(y), interp, borderMode=cv2.BORDER_CONSTANT, borderValue=border)
    return o.reshape(Hd * Wd, -1)[:n] if o.ndim == 3 else o.reshape(-1)[:n]
tt_ = TT[COV]; bb_ = BB[COV].astype(np.float64)
SW = at('sw', np.float32, 4); SI = at('si', np.uint16, 4); bones = j['bones']
def wsum(pred):
    m = np.array([pred(b) for b in bones], float); return (SW * m[SI]).sum(1)
handw = wsum(lambda b: 'Hand' in b or 'Finger' in b)
handT = np.einsum('pk,pk->p', bb_, handw[I[tt_]])
ARM = {s_: wsum(lambda b, s_=s_: any(k in b for k in (f'{s_}_UpperArm', f'{s_}_Forearm', f'{s_}_Hand', f'{s_}_Finger'))) for s_ in 'LR'}
def joint(s_):
    w = wsum(lambda b, s_=s_: b == f'Bip01_{s_}_UpperArm'); sel = (w > 0.35) & (w < 0.65) & (ARM[s_] < 0.8)
    return P[sel].mean(0) if sel.sum() > 5 else P[ARM[s_] > 0.5].mean(0)
def _keep(m):
    m = m.astype(np.uint8); n_, cc, st, _ = cv2.connectedComponentsWithStats(m)
    if n_ > 1: k = 1 + np.argmax(st[1:, 4]); m = (cc == k).astype(np.uint8)
    ff = m.copy(); msk = np.zeros((m.shape[0] + 2, m.shape[1] + 2), np.uint8); cv2.floodFill(ff, msk, (0, 0), 1)
    return (m | (ff == 0)).astype(bool)
def mask_cands(img):  # 사진 속 사람 칸 후보 2개: 행마다 바탕색과의 차이 / 그걸 씨앗으로 한 GrabCut
    sm = cv2.resize(img, (W // 2, H // 2), interpolation=cv2.INTER_AREA)
    lab = cv2.cvtColor(sm, cv2.COLOR_BGR2LAB).astype(np.float32)
    bgrow = np.median(np.concatenate([lab[:, :20], lab[:, -20:]], 1), 1)
    dd = lab - bgrow[:, None, :]; d = np.linalg.norm(dd * np.array([0.6, 1, 1]), axis=2); ch = np.hypot(dd[..., 1], dd[..., 2])
    simple = cv2.morphologyEx(cv2.morphologyEx((d > 9).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8)), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    gm = np.full(sm.shape[:2], cv2.GC_PR_BGD, np.uint8); gm[d > 9] = cv2.GC_PR_FGD
    sure = cv2.erode(((ch > 14) | (dd[..., 0] < -45) | (dd[..., 0] > 30)).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    gm[sure] = cv2.GC_FGD; gm[:6] = cv2.GC_BGD; gm[:, :6] = cv2.GC_BGD; gm[:, -6:] = cv2.GC_BGD; gm[d < 4] = cv2.GC_BGD
    bgd, fgd = np.zeros((1, 65)), np.zeros((1, 65))
    try:
        cv2.grabCut(sm, gm, None, bgd, fgd, 4, cv2.GC_INIT_WITH_MASK); gc = (gm == cv2.GC_FGD) | (gm == cv2.GC_PR_FGD)
    except cv2.error: gc = simple > 0
    up = lambda m: cv2.resize(_keep(m).astype(np.uint8), (W, H), interpolation=cv2.INTER_NEAREST).astype(bool)
    return [up(simple), up(cv2.morphologyEx(gc.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)))]
def bbox_align(src_m, dst_m):  # 사진 사람 칸을 마네킹 칸에 맞추는 초기 아핀: 키(위·아래 끝)와 몸통 가운데
    ys_s = np.nonzero(src_m.any(1))[0]; ys_d = np.nonzero(dst_m.any(1))[0]
    sc = (ys_d[-1] - ys_d[0]) / max(ys_s[-1] - ys_s[0], 1)
    def cx(m, ys): r0, r1 = int(ys[0] + 0.3 * (ys[-1] - ys[0])), int(ys[0] + 0.5 * (ys[-1] - ys[0])); return np.nonzero(m[r0:r1])[1].mean()
    tx = cx(dst_m, ys_d) - sc * cx(src_m, ys_s); ty = ys_d[0] - sc * ys_s[0]
    return np.array([[sc, 0, tx], [0, sc, ty]], np.float32)
def arm_angle(m, jx, jy, side_sign, torso_half):  # 어깨에서 손끝 쪽 팔 픽셀들의 주 방향 각도
    ys, xs = np.nonzero(m); d = (xs - jx) * side_sign
    sel = (d > torso_half * 0.6) & (ys < jy + 400) & (ys > jy - 60)
    if sel.sum() < 200: return None
    vx, vy = (xs[sel] - jx) * side_sign, ys[sel] - jy
    far = np.hypot(vx, vy) > np.percentile(np.hypot(vx, vy), 40)
    return np.arctan2(np.median(vy[far]), np.median(vx[far]))
for v, ph in photos.items():
    if ph in ('-', ''): continue
    flip = ph.startswith('flip:'); ph = ph[5:] if flip else ph
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from wmark import unmark
    img = unmark(cv2.imread(ph)[:, :, :3])[0]; img = cv2.resize(img, (W, H), interpolation=cv2.INTER_AREA)
    if flip: img = img[:, ::-1].copy()
    Z0, T0_, _ = raster(v); man = T0_ >= 0
    best = None
    for cand in mask_cands(img):  # 마네킹과 가장 잘 겹치는 후보 사용
        for A_ in (bbox_align(cand, man), np.float32([[1, 0, 0], [0, 1, 0]])):  # 키 맞춤 / 그대로 (마네킹 그림을 그대로 편집해 온 경우)
            pmw = cv2.warpAffine(cand.astype(np.uint8), A_, (W, H)) > 0
            iou = (pmw & man).sum() / max((pmw | man).sum(), 1)
            if best is None or iou > best[0]: best = (iou, A_, pmw)
    iou, A, pm = best; img = cv2.warpAffine(img, A, (W, H), borderMode=cv2.BORDER_REPLICATE); print(v, '실루엣 겹침', round(float(iou), 2))
    Pv = P.copy()
    if v in ('front', 'back') and PX < 10:  # 팔 각도를 사진에 맞춰 3D 팔을 돌림 (어깨 기준, 화면 면 안에서)
        f = np.array(VIEWS[v][1], float); r_ = np.array(VIEWS[v][0], float)
        tsel = man[int(H * 0.3):int(H * 0.45)]; torso_half = 0.5 * np.median([np.ptp(np.nonzero(rw)[0]) if rw.any() else 0 for rw in tsel]) * 0.5
        for s_ in 'LR':
            J = joint(s_); js = scr(J[None], v)[0]; sgn = np.sign(js[0] - W / 2) or 1
            a_m, a_p = arm_angle(man, js[0], js[1], sgn, torso_half), arm_angle(pm, js[0], js[1], sgn, torso_half)
            if a_m is None or a_p is None: continue
            dlt = (a_p - a_m) * sgn  # 화면 각도 차 → 3D 회전 (화면 x 축 = r_, y 축 = -up)
            dlt = float(np.clip(dlt, -0.6, 0.6))
            ax = -f  # 카메라 쪽 축으로 회전
            K = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]])
            Rm = np.eye(3) + np.sin(-dlt) * K + (1 - np.cos(-dlt)) * K @ K
            w = np.clip(ARM[s_], 0, 1)[:, None]
            Pv = Pv * (1 - w) + (J + (Pv - J) @ Rm.T) * w
            print(v, s_, '팔 각도 마네킹/사진(도)', round(np.degrees(a_m), 1), round(np.degrees(a_p), 1))
    Pk = P; P = Pv; Z, T_, _ = raster(v); P = Pk; man2 = T_ >= 0
    warp = np.eye(2, 3, dtype=np.float32)
    try:
        _, warp = cv2.findTransformECC(cv2.GaussianBlur(man2.astype(np.float32), (0, 0), 5), cv2.GaussianBlur(pm.astype(np.float32), (0, 0), 5), warp, cv2.MOTION_AFFINE, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-6), None, 5)
        if np.abs(warp[:, :2] - np.eye(2)).max() > 0.15 or np.abs(warp[:, 2]).max() > 80: warp = np.eye(2, 3, dtype=np.float32)
    except cv2.error: pass
    img = cv2.warpAffine(img, warp, (W, H), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
    pm = cv2.warpAffine(pm.astype(np.uint8), warp, (W, H), flags=cv2.INTER_NEAREST | cv2.WARP_INVERSE_MAP) > 0
    if os.environ.get('FACEFIX') == '1' and os.path.exists(f'{vd}/{v}_지금.png'):  # 얼굴을 마네킹 얼굴 자리로 휨 (Gemini 가 얼굴 크기·위치를 바꿔 그린 경우)
        from facewarp import warp_face
        img, msg = warp_face(img, cv2.imread(f'{vd}/{v}_지금.png')); print(v, msg)
    cv2.imwrite(f'/tmp/pb_{v}_align.jpg', cv2.addWeighted(img, 0.6, (np.dstack([man2, man2 & 0, man2 & 0]) * 255).astype(np.uint8), 0.4, 0))
    ppv = np.einsum('pk,pkc->pc', bb_, Pv[I[tt_]])
    S = scr(ppv, v)
    zs = remap1(np.where(man2, Z, 1e9).astype(np.float32), S[:, 0] - 0.5, S[:, 1] - 0.5, cv2.INTER_NEAREST, 1e9)
    vis = np.abs(S[:, 2] - zs) < 0.6
    f = np.array(VIEWS[v][1], float); facing = np.clip(-(nn @ f), 0, 1)
    both = (man2 & pm).astype(np.uint8)  # 마네킹과 사진 사람이 겹치는 곳만 (밖은 바탕색이 묻음)
    edge = cv2.distanceTransform(both, cv2.DIST_L2, 5)
    ew = sst(2, 10, remap1(edge.astype(np.float32), S[:, 0] - 0.5, S[:, 1] - 0.5))
    w = vis * facing ** float(os.environ.get("FPOW", "8")) * ew * (1 - sst(0.2, 0.5, handT))
    if os.environ.get('YMIN'): _y0 = float(os.environ['YMIN']); w = w * sst(_y0, _y0 + 3, pp[:, 1])
    if os.environ.get('YMAX'): _y1 = float(os.environ['YMAX']); w = w * (1 - sst(_y1 - 3, _y1, pp[:, 1]))  # 이 높이 위는 안 씀  # 이 높이(cm) 아래는 안 씀 (토르소: 가슴은 몸통 그림 것을 그대로)  # 손은 원래 피부. 정면에 가까운 사진 하나가 주로 쓰이게(여러 장이 섞이면 어긋난 곳이 겹쳐 보임)
    col = remap1(img, S[:, 0] - 0.5, S[:, 1] - 0.5).astype(np.float64)
    acc += col * w[:, None]; wacc += w
    print(v, '보이는 텍셀', int((w > 0.05).sum()), 'warp', np.round(warp, 3).tolist())
skin = cv2.imread(rd + '/skin.jpg').astype(np.float64)
org = skin[ci[:, 0], ci[:, 1]]
new = acc / np.maximum(wacc, 1e-9)[:, None]
# 어느 사진에서도 잘 안 보인 텍셀(어깨 윗면·겨드랑이 등)은 3D 로 가장 가까운 잘 보인 텍셀 색으로 (3cm 안)
from scipy.spatial import cKDTree
if os.environ.get('WACC_OUT'):  # 사진별 가중치 합을 텍스처 모양으로 저장 (어디가 안 보였는지 확인용)
    _m = np.zeros((R, R), np.float32); _m[ci[:, 0], ci[:, 1]] = wacc; np.save(os.environ['WACC_OUT'], _m)
good = wacc > 0.15; weak = (~good) & ((ci[:, 1] < 1344) if os.environ.get('BODYONLY', '1') == '1' else True)
if os.environ.get('YMIN'): weak &= pp[:, 1] > float(os.environ['YMIN']) + 3  # 안 쓰기로 한 높이 아래는 채우지도 않음
if os.environ.get('YMAX'): weak &= pp[:, 1] < float(os.environ['YMAX']) - 3
if good.sum() > 100 and weak.any():
    dq, kq = cKDTree(pp[good][::2]).query(pp[weak], distance_upper_bound=3.0, workers=-1)
    okq = np.isfinite(dq); idx = np.nonzero(weak)[0][okq]
    new[idx] = new[good][::2][kq[okq]]; wacc[idx] = np.maximum(wacc[idx], 0.15 * (1 - dq[okq] / 3.0) + 0.02)
    print('안 보인 텍셀 채움', int(okq.sum()))
BODYONLY = os.environ.get('BODYONLY', '1') == '1'  # 1: 몸 펼침 칸(x<1344)만 — 얼굴은 사진 해상도가 낮아 펼친 머리 그림 쪽을 씀
a = (sst(0.0, 0.1, wacc) * ((ci[:, 1] < 1344) if BODYONLY else 1))[:, None]
if os.environ.get('WPREV'):  # 앞 단계(수평 사진)에서 이미 잘 보인 곳은 건드리지 않고, 덜 보인 곳만 이번 사진으로 채움
    a = a * (1 - sst(0.05, 0.35, np.load(os.environ['WPREV'])[ci[:, 0], ci[:, 1]]))[:, None]
skin[ci[:, 0], ci[:, 1]] = org * (1 - a) + new * a
# 텍셀 사이 빈틈 메움 없이 저장 (조각 가장자리는 원래 색)
cv2.imwrite(rd + '/skin.jpg', np.clip(skin, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 95, cv2.IMWRITE_JPEG_SAMPLING_FACTOR, cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])
print('사진으로 구운 텍셀', int((a[:, 0] > 0.5).sum()), '/', len(pp))
