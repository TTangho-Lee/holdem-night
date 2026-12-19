# 실사풍 몸 옷 칸 다듬기 (얼굴 묶음 real/ 후처리): skin.jpg 의 옷·피부 경계와 옷 칸 지도(clothlb.npz, mat.py 가 씀)를 함께 고침
#  1) 경계 톱니: 몸 표면(3D)에서 반지름 약 1cm 안의 칸 다수결로 경계를 고름 (텍스처 조각 이음새를 넘어서도 이어짐)
#  2) 작은 섬: 옷 안의 작은 피부 구멍·피부 위의 작은 옷 얼룩(10cm² 미만)을 둘레 칸으로 메움
#  3) 딜러별 (CFG): 옷 윗선 올리기(raise), 안에 입은 옷 채우기(inner), 가는 어깨끈 그리기(straps)
#  4) 바뀐 곳 색: 같은 칸 색을 둘레에서 끌어와 채움(당겨 채우기), 경계는 1~2텍셀만 부드럽게
# 사용: cloth.py <n> <real 폴더>   (BAKE=bake_tex.npz, LB=lb<n>.npz: mat.py 와 같은 입력. skin.jpg 를 덮어씀, 원본은 skin_orig.jpg 로 한 번만 남김)
# 사진에서 나온 텍스처를 고치므로 결과는 얼굴 묶음에만 둠
import sys, os, json, shutil, numpy as np, cv2
from scipy.spatial import cKDTree
HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
n, rd = sys.argv[1], sys.argv[2]
R = 2048
CFG = {  # 딜러별 손질 (cm, 몸 기준 자세: y 위, z 앞, x 왼쪽+)
    '7': dict(raise_=dict(cls='blue', up=2.6, span=7.0)),                              # 코르셋 윗선이 사진보다 낮음 → 위로 늘림
    '9': dict(inner=dict(color=(236, 230, 220), neck=139.6, curve=0.035, xmax=9.0)),    # 재킷 안 베이지 니트(라운드넥)
    '8': dict(raise_=dict(cls='red', up=2.2, span=6.0),                                # 커진 가슴에 드레스 윗선이 낮아 위태로움 → 2.2cm 올림
              straps=dict(cls='red', front=(9.2, 0.0), back=(8.6, 0.0), width=0.75, top=9.6, clean_old=True)),  # 가는 끈: 앞 가슴 위 → 어깨 → 등 (끊긴 예전 끈 조각은 지움)
}.get(n, {})
PROTECT = {'pearl'}   # 가는 무늬는 다수결에서 지켜 줌(진주 목걸이)

# --- 몸 메시를 텍스처 칸에 그림: 텍셀마다 삼각형·무게중심 → 3D 위치 ---
j = json.load(open(rd + '/body.json')); buf = open(rd + '/body.bin', 'rb').read()
def at(k, dt, w):
    o, nb = j['layout'][k]; return np.frombuffer(buf[o:o + nb], dt).reshape(-1, w)
P = at('pos', np.float32, 3).astype(np.float64); U = at('uv', np.float32, 2); I = at('ind', np.uint32, 3)
tri = np.full((R, R), -1, np.int32); bar = np.zeros((R, R, 3), np.float32)
uvp = np.stack([U[:, 0] * R - 0.5, (1 - U[:, 1]) * R - 0.5], 1)
for t, (a, b, c) in enumerate(I):
    pa, pb, pc = uvp[a], uvp[b], uvp[c]
    x0, x1 = int(max(np.floor(min(pa[0], pb[0], pc[0])), 0)), int(min(np.ceil(max(pa[0], pb[0], pc[0])), R - 1))
    y0, y1 = int(max(np.floor(min(pa[1], pb[1], pc[1])), 0)), int(min(np.ceil(max(pa[1], pb[1], pc[1])), R - 1))
    if x1 < x0 or y1 < y0: continue
    xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
    d = (pb[1] - pc[1]) * (pa[0] - pc[0]) + (pc[0] - pb[0]) * (pa[1] - pc[1])
    if abs(d) < 1e-12: continue
    l0 = ((pb[1] - pc[1]) * (xs - pc[0]) + (pc[0] - pb[0]) * (ys - pc[1])) / d
    l1 = ((pc[1] - pa[1]) * (xs - pc[0]) + (pa[0] - pc[0]) * (ys - pc[1])) / d
    l2 = 1 - l0 - l1; m = (l0 >= -1e-4) & (l1 >= -1e-4) & (l2 >= -1e-4)
    tri[ys[m], xs[m]] = t; bar[ys[m], xs[m]] = np.stack([l0[m], l1[m], l2[m]], 1)
cov = tri >= 0
pos = np.zeros((R, R, 3)); tt = tri[cov]
pos[cov] = (P[I[tt]] * bar[cov][:, :, None]).sum(1)

# --- 지금 칸 (mat.py 와 같은 방법) ---
b = np.load(os.environ.get('BAKE', '/home/user/rt/bake_tex.npz')); L = np.load(os.environ.get('LB', f'/home/user/mat/lb{n}.npz'))
X, Y, M, UV = b['X'], b['Y'], b['mat'], b['uv8']; lb, names = L['lb'], [str(x) for x in L['names']]
head = np.zeros((R, R), bool); head[Y[M == 1], X[M == 1]] = True
bm = M == 0; S8 = lb.shape[0]
xx = np.clip((UV[bm, 0] * S8).astype(int), 0, S8 - 1); yy = np.clip(((1 - UV[bm, 1]) * S8).astype(int), 0, S8 - 1)
L0 = np.full((R, R), -1, np.int16); L0[Y[bm], X[bm]] = lb[yy, xx]
body = cov & ~head & (L0 >= 0)
if 'inner' in CFG and 'inner' not in names: names.append('inner')
K = len(names); SK = names.index('skin'); prot = [i for i, nm in enumerate(names) if nm in PROTECT]
L1 = L0.copy()
print('칸', names, '몸 텍셀', int(body.sum()))

# --- 1) 경계 고르기: 3D 반지름 약 1cm 다수결 ---
oh = [((L1 == c) & body).astype(np.uint8) for c in range(K)]
edge = np.zeros((R, R), bool); k9 = np.ones((9, 9), np.uint8)
for c in range(K): edge |= (cv2.dilate(oh[c], k9) > 0) & (cv2.erode(oh[c], k9) == 0) & body
band = (cv2.dilate(edge.astype(np.uint8), np.ones((17, 17), np.uint8)) > 0) & body
sub = np.zeros((R, R), bool); sub[::2, ::2] = True; sub &= body
sp_ = np.argwhere(sub); tree = cKDTree(pos[sub]); slab = L1[sub]
q = np.argwhere(band); NB = int(os.environ.get('NB', '96'))
_, nb = tree.query(pos[band], k=NB, workers=-1)
votes = np.zeros((len(q), K), np.float32)
for c in range(K):
    if c in prot: continue
    votes[:, c] = (slab[nb] == c).mean(1)
newl = votes.argmax(1).astype(np.int16)
keep = np.isin(L1[band], prot); newl[keep] = L1[band][keep]
L1[band] = newl
print('경계 고름', int((L1 != L0).sum()), '텍셀')

# --- 2) 작은 섬 메우기 ---
AMIN = float(os.environ.get('AMIN', '10')) / (0.083 ** 2)
for it in range(2):
    nfix = 0
    for c in range(K):
        if c in prot: continue
        mk = ((L1 == c) & body).astype(np.uint8)
        cnt, cc, st, _ = cv2.connectedComponentsWithStats(mk, connectivity=8)
        for i in range(1, cnt):
            if st[i, cv2.CC_STAT_AREA] >= AMIN: continue
            x, y, w, h = st[i, :4]; x0, y0 = max(x - 3, 0), max(y - 3, 0)
            reg = cc[y0:y + h + 3, x0:x + w + 3] == i
            ring = (cv2.dilate(reg.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0) & ~reg & body[y0:y + h + 3, x0:x + w + 3]
            lab = L1[y0:y + h + 3, x0:x + w + 3][ring]; lab = lab[(lab >= 0) & (lab != c)]
            if not len(lab): continue
            L1[y0:y + h + 3, x0:x + w + 3][reg] = np.bincount(lab).argmax(); nfix += 1
    print('작은 섬', it, nfix)

# --- 3) 딜러별 ---
over = {}   # 칸별로 정해 준 색(덮어쓰기): (마스크, 색 배열)
front = body & (pos[..., 2] > 1.0)
S0 = cv2.cvtColor(cv2.imread(rd + '/skin.jpg'), cv2.COLOR_BGR2RGB)
if os.path.exists(rd + '/skin_orig.jpg'): S0 = cv2.cvtColor(cv2.imread(rd + '/skin_orig.jpg'), cv2.COLOR_BGR2RGB)
else: shutil.copy(rd + '/skin.jpg', rd + '/skin_orig.jpg')
if 'raise_' in CFG:
    r = CFG['raise_']; c = names.index(r['cls'])
    # 목·윗가슴 피부는 F08 머리 텍스처 자리(head)라 body 에서 빠짐 → 올릴 곳은 head 자리도 포함 (턱 밑 ymax 까지)
    reg = cov & (pos[..., 2] > 1.0) & (np.abs(pos[..., 0]) < 16) & (pos[..., 1] > 112) & (pos[..., 1] < r.get('ymax', 142))
    cm = reg & (L1 == c) & body
    # 앞 몸통 x 0.5cm 칸마다 옷 윗선 높이 → 고르게
    xb = np.arange(-16, 16.01, 0.5); topy = np.full(len(xb), np.nan)
    px_, py_ = pos[cm][:, 0], pos[cm][:, 1]
    for i, xv in enumerate(xb):
        s = np.abs(px_ - xv) < 0.5
        if s.sum() > 20: topy[i] = np.percentile(py_[s], 98)
    ok = ~np.isnan(topy); topy = np.interp(xb, xb[ok], topy[ok]); topy = np.convolve(np.pad(topy, 4, mode='edge'), np.ones(9) / 9, 'valid')
    T = np.interp(pos[..., 0], xb, topy); up, span = r['up'], r['span']; print('윗선 높이', np.round(topy[::8], 1))
    tgt = reg & (pos[..., 1] < T + up) & (pos[..., 1] > T - span) & ((L1 == c) | (L1 == SK) | head)
    # 늘이기: 새 윗선(T+up)까지 [T-span, T] 줄을 [T-span, T+up] 로 → 각 텍셀은 아래쪽 점의 색을 가져옴
    ysrc = (T - span) + (pos[..., 1] - (T - span)) * span / (span + up)
    srcp = pos[tgt].copy(); srcp[:, 1] = ysrc[tgt]
    cl = np.argwhere(cm); ct = cKDTree(pos[cm]); _, ii = ct.query(srcp, workers=-1); sy, sx = cl[ii].T
    col = S0[sy, sx]; L1[tgt] = c
    body = body | tgt  # 목 쪽(head 자리)까지 칠하고 다듬게
    over[c] = (tgt, col); print('윗선 올림', int(tgt.sum()))
if 'inner' in CFG:
    r = CFG['inner']; c = names.index('inner')
    xv, yv = pos[..., 0], pos[..., 1]
    tgt = front & (L1 == SK) & (np.abs(xv) < r['xmax']) & (yv < r['neck'] + r['curve'] * xv ** 2) & (yv > 100)
    rng = np.random.default_rng(int(n)); base = np.array(r['color'], np.float32)
    noise = cv2.GaussianBlur(rng.normal(0, 1, (R, R)).astype(np.float32), (0, 0), 1.2) * 9
    col = np.clip(base[None] + noise[tgt][:, None] - 0.0, 0, 255).astype(np.uint8)
    L1[tgt] = c; over[c] = (tgt, col); print('안에 입은 옷', int(tgt.sum()))
if 'straps' in CFG:
    r = CFG['straps']; c = names.index(r['cls'])
    st_mask = np.zeros((R, R), bool); allp = pos[body]; at_ = cKDTree(allp); ab = np.argwhere(body)
    for sx in (1, -1):
        # 앞 끝: 옷 윗선(가슴 위)에서 x=±front, 뒤 끝: 등 옷 윗선에서 x=±back, 가운데: 어깨 위 (목 옆에서 바깥쪽으로 top cm)
        cm = (L1 == c) & body
        # 옷 윗선(앞·뒤 따로): 끈 조각은 가늘어서 높은 쪽 백분위에 거의 안 들어감
        def top_line(zsign):
            s_ = cm & (pos[..., 2] * zsign > 0) & (np.abs(pos[..., 0]) > 4) & (np.abs(pos[..., 0]) < 14) & (pos[..., 1] > 105) & (pos[..., 1] < 150) & (pos[..., 0] * sx > 0)
            return np.percentile(pos[s_][:, 1], 90) if s_.any() else None
        Tf, Tb = top_line(1), top_line(-1)
        if Tf is None or Tb is None: print('끈 자리 못 찾음', sx); continue
        def edge_pt(zsign, xv, T):
            s_ = cm & (np.abs(pos[..., 0] - sx * xv) < 0.6) & (pos[..., 2] * zsign > 0) & (pos[..., 1] < T + 1.0) & (pos[..., 1] > T - 6)
            if not s_.any(): return None
            p = pos[s_]; return p[np.argmax(p[:, 1])]
        F, B = edge_pt(1, r['front'][0], Tf), edge_pt(-1, r['back'][0], Tb)
        if F is None or B is None: print('끈 자리 못 찾음', sx); continue
        # 예전 끈 조각(어깨 위에 끊겨 남은 옷 칸)은 지움: 이쪽 어깨에서 앞·뒤 옷 윗선보다 2cm 넘게 위
        if r.get('clean_old'):
            old_ = cm & (pos[..., 0] * sx > 3) & (((pos[..., 2] > 0) & (pos[..., 1] > Tf + 2)) | ((pos[..., 2] <= 0) & (pos[..., 1] > Tb + 2)))
            L1[old_] = SK; print('예전 끈 조각 지움', sx, int(old_.sum()), '윗선', round(Tf, 1), round(Tb, 1))
        sh = pos[body & (np.abs(pos[..., 0] - sx * r['top']) < 0.5) & (np.abs(pos[..., 2]) < 3)]
        Mid = sh[np.argmax(sh[:, 1])] if len(sh) else (F + B) / 2
        ts = np.linspace(0, 1, 120); pts = []
        for t in ts:  # 앞 → 어깨 → 뒤 (2차 베지어), 매번 몸 표면으로 붙임
            p = (1 - t) ** 2 * F + 2 * (1 - t) * t * (Mid + np.array([0, 2.0, 0])) + t ** 2 * B
            _, k = at_.query(p); pts.append(allp[k])
        pts = np.array(pts)
        # 끈 둘레 텍셀: 꺾은선까지 거리 < 폭/2
        near = at_.query_ball_point(pts, r=r['width'] * 1.5)
        cand = np.unique(np.concatenate([np.array(v, int) for v in near if len(v)]))
        cp = allp[cand]; dmin = np.full(len(cand), 1e9)
        for a_, b_ in zip(pts[:-1], pts[1:]):
            ab_ = b_ - a_; tt_ = np.clip(((cp - a_) @ ab_) / max(ab_ @ ab_, 1e-9), 0, 1)
            dmin = np.minimum(dmin, np.linalg.norm(cp - (a_ + tt_[:, None] * ab_), axis=1))
        sel = cand[dmin < r['width'] / 2]; yy_, xx_ = ab[sel].T; st_mask[yy_, xx_] = True
        print('끈', sx, 'F', F.round(1), 'mid', Mid.round(1), 'B', B.round(1), int(len(sel)))
    L1[st_mask] = c
    # 끈 색: 옷 윗부분 가운데값
    top_c = (L1 == c) & body & ~st_mask & (pos[..., 1] > 120) & (pos[..., 1] < 135)
    colm = np.median(S0[top_c], 0) if top_c.any() else np.median(S0[(L1 == c) & body], 0)
    col = np.tile(colm.astype(np.uint8), (int(st_mask.sum()), 1)); over[(c, 'strap')] = (st_mask, col)

# --- 4) 색 다시 칠하기 ---
def pullpush(img, msk):  # 빈칸을 둘레 값으로 채움 (피라미드)
    lv = [(img.astype(np.float32) * msk[..., None], msk.astype(np.float32))]
    while lv[-1][1].shape[0] > 4:
        a, w = lv[-1]; lv.append((cv2.resize(a, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA), cv2.resize(w, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)))
    a, w = lv[-1]; out = a / np.maximum(w, 1e-6)[..., None]
    for a, w in reversed(lv[:-1]):
        up = cv2.resize(out, (w.shape[1], w.shape[0]), interpolation=cv2.INTER_LINEAR)
        cur = a / np.maximum(w, 1e-6)[..., None]; k = np.clip(w * 4, 0, 1)[..., None]
        out = cur * k + up * (1 - k)
    return out
changed = (L1 != L0) & body
for v in over.values(): changed |= v[0]
# 경계 둘레 2cm 안은 다시 칠함: 칸과 안 맞는 색(피부 칸에 남은 흰 옷 줄무늬, 옷 칸에 묻은 살색)은 같은 칸의 맞는 색으로 채움
bd = np.zeros((R, R), bool)
for c in range(K):
    mk = ((L1 == c) & body).astype(np.uint8); bd |= (cv2.dilate(mk, np.ones((3, 3), np.uint8)) > 0) & (mk == 0) & body
BW = int(os.environ.get('BAND', '25'))
upd = ((cv2.dilate((bd | changed).astype(np.uint8), np.ones((2 * BW + 1, 2 * BW + 1), np.uint8)) > 0) | changed) & body
lab0 = cv2.cvtColor(S0, cv2.COLOR_RGB2LAB).astype(np.float32)
# 옷 칸 안의 살색 얼룩(사진에서 손·팔이 옷 위에 찍혀 들어온 자리, 40cm² 미만)도 다시 칠함
skmed = np.median(lab0[(L1 == SK) & body], 0); leak = np.zeros((R, R), bool)
for c in range(K):
    if c == SK or c in prot: continue
    mc = (L1 == c) & body; cmed = np.median(lab0[mc], 0); dsk = np.linalg.norm(lab0 - skmed, axis=2)
    lk = (mc & (dsk < 18) & (dsk < np.linalg.norm(lab0 - cmed, axis=2) - 6)).astype(np.uint8)  # 옷 색보다 살색에 확실히 가까운 곳만
    lk = cv2.morphologyEx(lk, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)) & mc.astype(np.uint8)
    cnt, cc, st, _ = cv2.connectedComponentsWithStats(lk, connectivity=8)
    small = np.zeros(cnt, bool); small[1:] = st[1:, cv2.CC_STAT_AREA] < 40 / 0.083 ** 2
    leak |= small[cc] & (cc > 0)
leak = (cv2.dilate(leak.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0) & body & (L1 != SK)
print('옷 안 살색 얼룩', int(leak.sum()), '텍셀')
changed |= leak; upd |= leak
# 피부 칸인데 피부색과 많이 다른 곳(지운 끈 조각·옷 번짐)은 경계에서 멀어도 다시 칠함
sk_out = (L1 == SK) & body & (np.linalg.norm(lab0 - skmed, axis=2) > 22) & (pos[..., 1] > 105) & (np.abs(pos[..., 0]) < 40)   # 몸통·윗팔만 (손톱 등은 그대로)
sk_out = (cv2.dilate(sk_out.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0) & (L1 == SK) & body
print('피부 칸 얼룩', int(sk_out.sum()), '텍셀'); changed |= sk_out; upd |= sk_out
acc = np.zeros((R, R, 3), np.float32); wsum = np.zeros((R, R), np.float32)
for c in range(K):
    oh1 = ((L1 == c) & body).astype(np.float32)
    if not oh1[upd].any(): continue
    mc = (L1 == c) & body
    med = np.median(lab0[mc], 0); dist = np.linalg.norm(lab0 - med, axis=2)
    sig = 1.4826 * np.median(dist[mc]); thr = max(18.0 if c == SK else 14.0, 2.5 * sig)
    # 옷 칸은 경계에서 1.2cm 넘게 들어간 안쪽 색만 씀 (경계 바로 옆은 사진 번짐·찢긴 줄무늬가 많음), 피부는 0.4cm
    din = cv2.distanceTransform(mc.astype(np.uint8), cv2.DIST_L2, 5)
    src = mc & (dist < thr) & ~changed & (din > (5 if c == SK else float(os.environ.get('EDGEIN', '15'))))
    colc = pullpush(S0, src)
    colc[src] = S0[src]
    for key, (mk, col) in over.items():
        if (key == c) or (isinstance(key, tuple) and key[0] == c): colc[mk] = col
    a = cv2.GaussianBlur(oh1, (0, 0), 1.1)
    acc += colc * a[..., None]; wsum += a
    print(f'{names[c]}: 맞는 색 기준 {thr:.0f}, 다시 칠한 텍셀 {int((mc & upd & ~src).sum())}')
out = S0.astype(np.float32).copy(); m = upd & (wsum > 1e-3)
out[m] = acc[m] / wsum[m][:, None]
cv2.imwrite(rd + '/skin.jpg', cv2.cvtColor(np.clip(out, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 90])
np.savez_compressed(rd + '/clothlb.npz', lb=np.where(body, L1, -1).astype(np.int8), names=np.array(names))
print('바뀐 텍셀', int(changed.sum()), '다시 칠함', int(m.sum()))
