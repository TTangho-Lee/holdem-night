# 몸·치마·모자 텍스처를 얼굴(stylize.py)과 같은 그림체로 다시 칠함
# 사진 투영에서 남은 명암·얼룩·번짐은 빼고, 옷감마다 한 가지 고른 색으로 칠한 뒤 옷감의 잔무늬(트위드 짜임, 레이스, 털, 진주)만 얹음.
# 피부는 무늬 없이 한 톤(얼굴 목 색과 같은 색), 손에는 원래 모델(F08)의 손톱·손가락 선만 옅게.
# 사용: bodysty.py <n> <part body|skirt|hat> <in.jpg> <out.jpg> [labels.jpg]
#   옷감 목록(색 이름, 분류 중심색, 잔무늬 세기)은 bodysty.json 에 딜러별로 있음.
#   피부 칠 색은 bodysty.json 의 skin (딜러별 Lab), 없으면 대체 얼굴 목 색.
import sys, os, json, numpy as np, cv2
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
n, part, src, dst = sys.argv[1:5]
dbg = sys.argv[5] if len(sys.argv) > 5 else None
CFG = json.load(open(f'{HERE}/bodysty.json'))
cfg = CFG['dealers'][n][part]
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

im = cv2.imread(src); S0 = im.shape[0]
S = 1024 if part == 'body' else 512
if S0 != S: im = cv2.resize(im, (S, S), interpolation=cv2.INTER_CUBIC)
lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB).astype(np.float32); lab[..., 1:] -= 128
k = S / 1024

def nblur(a, w, s):
    w = w.astype(np.float32)
    num = cv2.GaussianBlur(a * w[..., None] if a.ndim == 3 else a * w, (0, 0), s); den = cv2.GaussianBlur(w, (0, 0), s)
    return num / np.maximum(den, 1e-4)[..., None] if a.ndim == 3 else num / np.maximum(den, 1e-4)

# 쓰는 칸: 몸은 원래 모델(F08) 텍스처에서 검은 여백이 아닌 곳, 치마·모자는 전부
if part == 'body':
    f08 = cv2.imread(f'{REPO}/client/avatars/Female_Adult_08/body_color.jpg')
    used = f08.max(2) > 10
    flab = cv2.cvtColor(f08, cv2.COLOR_BGR2LAB).astype(np.float32); flab[..., 1:] -= 128
    yy, xx = np.mgrid[0:S, 0:S]
    hs = used & (flab[..., 1] > 5) & (flab[..., 1] < 30) & (flab[..., 2] > 3) & (flab[..., 2] < 30) & (flab[..., 0] > 110) & (yy < 0.3 * S)
    hand = np.zeros((S, S), bool)
    for side in (xx < 0.3 * S, xx > 0.7 * S):   # 손: 위쪽 양 끝의 가장 큰 피부 덩어리
        cnt, cl, st, _ = cv2.connectedComponentsWithStats((hs & side).astype(np.uint8))
        if cnt > 1: hand |= cl == 1 + np.argmax(st[1:, 4])
    hand = cv2.morphologyEx(hand.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8)).astype(bool) & used
    # F08 텍스처 배치: 가운데 세로 칸 = 몸통(위쪽이 등, 가운데 목 구멍, 아래쪽이 앞), 양옆 가로 띠 = 팔(바깥 끝이 손목),
    # 아래 양 끝 = 다리(위가 엉덩이, 아래가 발목), 손 옆 갈색 조각 = 신발, 가운데 아래 작은 조각 = 손목 시계줄
    side = (xx < 0.336 * S) | (xx > 0.664 * S)
    PART = {'legs': used & side & (yy >= 0.555 * S), 'arms': used & side & (yy >= 0.255 * S) & (yy < 0.52 * S) & ~hand,
            'torso': used & ~side & (yy < 0.775 * S), 'watch': used & ~side & (yy >= 0.775 * S)}
    PART['shoes'] = used & side & (yy < 0.3 * S) & ~hand & ~PART['arms']
else:
    used = np.ones((S, S), bool); hand = np.zeros((S, S), bool); PART = {}

# 1) 옷감 나누기: 흐린 색으로 가장 가까운 옷감(명암 차이는 덜 보고 색 차이를 더 봄)
pal = cfg['pal']; wL = cfg.get('wL', 0.15)
F = cv2.GaussianBlur(lab, (0, 0), cfg.get('cb', 2.5) * k)
D = []
for p in pal:
    ms = p['m'] if isinstance(p['m'][0], list) else [p['m']]
    d = np.min([np.sqrt(wL * (F[..., 0] - m[0]) ** 2 + (F[..., 1] - m[1]) ** 2 + (F[..., 2] - m[2]) ** 2) for m in ms], 0)
    D.append(d * p.get('w', 1.0))
D = np.stack(D)
names = [p['n'] for p in pal]
for i, p in enumerate(pal):   # zone: 이 옷감이 있을 수 있는 칸 (예: 진주 목걸이는 가슴 앞만)
    if 'zone' in p:
        z = np.zeros((S, S), bool); u0, v0, u1, v1 = p['zone']; z[int(v0 * S):int(v1 * S), int(u0 * S):int(u1 * S)] = True; D[i][~z] = 1e6
for pn, allow in cfg.get('parts', {}).items():   # 부위마다 있을 수 있는 옷감만 (예: 민소매 팔은 피부만)
    for i, nm in enumerate(names):
        if nm not in allow: D[i][PART[pn]] = 1e6
P = np.exp(-(D - D.min(0)) ** 2 / (2 * 6.0 ** 2))
lb = np.argmax(np.stack([cv2.GaussianBlur(P[i], (0, 0), 3 * k) for i in range(len(pal))]), 0)
for pn, allow in cfg.get('parts', {}).items():   # 흐린 뒤에도 부위 밖 옷감이 번져 들지 않게
    bad = PART[pn] & ~np.isin(lb, [names.index(a) for a in allow])
    if bad.any(): lb[bad] = np.argmin(D, 0)[bad]
# 직접 정한 칸 (u0 v0 u1 v1 이름, 0~1)
for u0, v0, u1, v1, nm in cfg.get('fix', []):
    sel = np.zeros((S, S), bool); sel[int(v0 * S):int(v1 * S), int(u0 * S):int(u1 * S)] = True
    if nm.startswith('!'):   # !이름: 그 칸 안에서 그 옷감을 다른 이웃으로(가장 가까운 두 번째 옷감)
        j = names.index(nm[1:]); m2 = sel & (lb == j)
        D2 = D.copy(); D2[j] = 1e9; lb[m2] = np.argmin(D2, 0)[m2]
    else: lb[sel & used] = names.index(nm)
# 직접 정한 타원 (cx cy rx ry 이름, 0~1): 목둘레처럼 둥근 경계를 깔끔하게
yy, xx = np.mgrid[0:S, 0:S] / S
for cx, cy, rx, ry, nm in cfg.get('ell', []):
    lb[(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2 <= 1) & used] = names.index(nm)
if 'skin' in names: lb[hand] = names.index('skin')
# 작은 조각 정리: 하나씩 보면서 흐린 다수결
one = np.stack([(lb == i).astype(np.float32) for i in range(len(pal))])
lb = np.argmax(np.stack([cv2.GaussianBlur(one[i], (0, 0), 1.5 * k) for i in range(len(pal))]), 0)
minA = int(cfg.get('minA', 120) * k * k)
for i in range(len(pal)):
    cnt, cl, st, _ = cv2.connectedComponentsWithStats(((lb == i) & used).astype(np.uint8))
    for c in range(1, cnt):
        if st[c, 4] < minA and not pal[i].get('keepSmall'):
            m = cl == c; ring = cv2.dilate(m.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool) & ~m & used
            if ring.any():
                v = np.bincount(lb[ring], minlength=len(pal)); v[i] = 0
                if v.max() > 0: lb[m] = np.argmax(v)
for pn, allow in cfg.get('parts', {}).items():
    bad = PART[pn] & ~np.isin(lb, [names.index(a) for a in allow])
    if bad.any(): lb[bad] = np.argmin(D, 0)[bad]
# 가는 무늬(진주 목걸이, 가는 끈)는 흐리지 않은 색으로 바로 찾음: raw = 이 거리 안이면 그 옷감 (부위 제한은 지킴)
R0 = cv2.GaussianBlur(lab, (0, 0), 0.7 * k)
for i, p in enumerate(pal):
    if 'raw' not in p: continue
    ms = p['m'] if isinstance(p['m'][0], list) else [p['m']]
    d = np.min([np.sqrt(wL * (R0[..., 0] - m[0]) ** 2 + (R0[..., 1] - m[1]) ** 2 + (R0[..., 2] - m[2]) ** 2) for m in ms], 0)
    sel = (d < p['raw']) & used
    for pn, allow in cfg.get('parts', {}).items():
        if p['n'] not in allow: sel &= ~PART[pn]
    if 'zone' in p:
        z = np.zeros((S, S), bool); u0, v0, u1, v1 = p['zone']; z[int(v0 * S):int(v1 * S), int(u0 * S):int(u1 * S)] = True; sel &= z
    lb[sel] = i
for u0, v0, u1, v1, wd, nm in cfg.get('lines', []):   # 사진 투영에서 끊긴 가는 끈은 곧은 줄로 다시 그림
    m = np.zeros((S, S), np.uint8); cv2.line(m, (int(u0 * S), int(v0 * S)), (int(u1 * S), int(v1 * S)), 1, max(1, int(round(wd * k))))
    lb[m.astype(bool) & used] = names.index(nm)
if 'skin' in names: lb[hand] = names.index('skin')
if os.environ.get('LABELS'):   # 옷감 칸 번호(F08 몸 텍스처 좌표)를 따로 저장: real/mat.py 가 실사풍 몸 옷감 재질 지도로 씀
    np.savez(os.environ['LABELS'], lb=np.where(used, lb, -1).astype(np.int8), names=np.array(names))

# 2) 옷감마다 칠하기
skin_col = np.array(CFG['dealers'][n].get('skin') or CFG['skin'][n], np.float32)
out = np.zeros_like(lab); wsum = np.zeros((S, S), np.float32)
info = {}
for i, p in enumerate(pal):
    M = (lb == i) & used
    if not M.any(): continue
    soft = cv2.GaussianBlur(M.astype(np.float32), (0, 0), 0.9 * k)
    if p['n'] == 'skin':
        base = np.broadcast_to(skin_col, lab.shape).copy()
        if part == 'body':   # 손: F08 손의 손톱·손가락 선만 옅게
            fL = flab[..., 0]; hf = fL - nblur(fL, hand, 3 * k)
            base[..., 0] += np.where(hand, np.clip(hf, -18, 10) * 0.45, 0)
        col = base
    else:
        sel = lab[M]
        # 기본색: 색은 가운데값, 밝기는 조금 밝은 쪽(사진 그늘이 섞여 탁해지지 않게, 명암은 게임 조명이 만듦)
        c = np.array(p['p'], np.float32) if 'p' in p else np.concatenate([[np.percentile(sel[:, 0], p.get('pct', 62))], np.median(sel[:, 1:], 0) * p.get('cs', 1.08)])
        if 'dl' in p: c[0] += p['dl']
        g = p.get('g', 0.3); s = p.get('s', 3.0) * k
        hf = lab - nblur(lab, M, s)
        hf[..., 0] = np.clip(hf[..., 0], -p.get('hc', 30), p.get('hc', 30))
        col = c + g * hf * np.array([1, p.get('gc', 0.5), p.get('gc', 0.5)], np.float32)
        lf = p.get('lf', 0.0)
        if lf: col = col + lf * (nblur(lab, M, 14 * k) - c)
        info[p['n']] = [round(float(x), 1) for x in c]
    out += col * soft[..., None]; wsum += soft
res = out / np.maximum(wsum, 1e-4)[..., None]
res[wsum < 1e-3] = lab[wsum < 1e-3]

# 3) 쓰지 않는 여백: 칸 가장자리 색으로 채움 (흐린 단계 밉맵에서 가장자리 줄이 안 생기게)
v = used & (wsum > 0.5); L = res.copy(); kk = np.ones((3, 3), np.uint8)
for _ in range(int(24 * k)):
    gm = cv2.dilate(v.astype(np.uint8), kk).astype(bool) & ~v
    if not gm.any(): break
    avg = cv2.blur(L * v[..., None], (3, 3)) / np.maximum(cv2.blur(v.astype(np.float32), (3, 3)), 1e-4)[..., None]
    L[gm] = avg[gm]; v |= gm
if (~v).any():
    fill = nblur(L, v, 30 * k); L[~v] = fill[~v]
L[..., 1:] += 128
bgr = cv2.cvtColor(np.clip(L, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
if S0 != S: bgr = cv2.resize(bgr, (S0, S0), interpolation=cv2.INTER_AREA)
cv2.imwrite(dst, bgr, [cv2.IMWRITE_JPEG_QUALITY, 95])
if dbg:
    rng = np.random.RandomState(3); cols = rng.randint(40, 255, (len(pal), 3)); cols[names.index('skin') if 'skin' in names else 0] = (150, 190, 240) if 'skin' in names else cols[0]
    vis = cols[lb].astype(np.uint8); vis[~used] = 0
    for i, nm in enumerate(names): cv2.putText(vis, nm, (8, 26 + 24 * i), cv2.FONT_HERSHEY_SIMPLEX, 0.7, tuple(int(x) for x in cols[i]), 2)
    cv2.imwrite(dbg, np.concatenate([cv2.resize(im, (512, 512)), cv2.resize(vis, (512, 512)), cv2.resize(bgr, (512, 512))], 1))
print(n, part, info)
