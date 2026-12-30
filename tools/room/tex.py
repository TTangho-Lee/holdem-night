"""바닥·나무·의자 가죽 그림을 계산해서 그림:  python3 tools/room/tex.py <나갈 폴더(client/avatars/room)>
  floor(마루 2.75m 타일), wood(테이블 나무 타일, 평균 밝기 고정), chair(의자 한 장: 등받이 앞·뒤, 앉는 판, 옆면 띠, 나무) + 각각 노멀맵(_n)"""
import sys, math, cv2, numpy as np
OUT = sys.argv[1]; R = np.random.RandomState(21)
def noise(h, w, gy, gx, wrap=False):   # gy×gx 칸짜리 매끈한 잡음 (-1~1). wrap: 타일로 이어지게
    gy, gx = max(2, int(gy)), max(2, int(gx)); g = R.rand(gy, gx).astype(np.float32) * 2 - 1
    if wrap: g = np.pad(g, 2, mode='wrap'); a = cv2.resize(g, (int(w * (gx + 4) / gx), int(h * (gy + 4) / gy)), interpolation=cv2.INTER_CUBIC); y, x = int(h * 2 / gy), int(w * 2 / gx); return a[y:y + h, x:x + w]
    g = np.pad(g, 1, mode='edge'); a = cv2.resize(g, (int(w * (gx + 2) / gx) + 1, int(h * (gy + 2) / gy) + 1), interpolation=cv2.INTER_CUBIC); y, x = int(h / gy), int(w / gx); return a[y:y + h, x:x + w]
def fbm(h, w, gy, gx, o=4, k=.5, wrap=False): return sum(noise(h, w, gy * 2 ** i, gx * 2 ** i, wrap) * k ** i for i in range(o)) / sum(k ** i for i in range(o))
lerp = lambda a, b, t: a + (b - a) * t
hexc = lambda s: np.array([int(s[i:i + 2], 16) for i in (5, 3, 1)], np.float32) / 255   # BGR
def ramp(f, stops): return np.stack([np.interp(f, [p for p, _ in stops], [c[i] for _, c in stops]) for i in range(3)], -1).astype(np.float32)
def board(h, w, cols, figure=1., wrap=False, pk=.42):
    """결이 가로로 흐르는 판 하나. 나이테를 비스듬히 자른 무늬(산 모양)와 가는 물관"""
    y = np.linspace(-.5, .5, h, dtype=np.float32)[:, None]; asp = w / h
    c0 = 0 if wrap else R.uniform(-.9, .9); wob = noise(h, w, 2, max(2, asp * .5), wrap) * .55 + noise(h, w, 3, max(2, asp * 1.6), wrap) * .14
    if wrap: d = noise(h, w, 5, 2, True) * 1.6 + noise(h, w, 9, 4, True) * .35 + wob * .5
    else: d = np.sqrt((y - c0) ** 2 * 3.2 + (.30 + .5 * R.rand() + noise(1, w, 2, max(2, asp * .35))) ** 2) + wob * .32
    ring = d * (7.5 if wrap else 9) * figure; ring = ring - np.floor(ring); ring = np.where(ring < .82, ring / .82, (1 - ring) / .18) ** 1.8   # 천천히 짙어졌다가 뚝 끊김
    fine = fbm(h, w, max(4, h / 5), max(2, asp * 3), 3, .6, wrap); pore = noise(h, w, max(4, h / 2.2), max(4, asp * 14), wrap); pore = np.clip(pore * 1.9 - .72, 0, 1)
    f = .52 + fine * .30 - ring * .30 + fbm(h, w, 2, max(2, asp * .8), 3, .5, wrap) * .16; col = ramp(np.clip(f, 0, 1), cols) * (1 - pk * pore)[..., None]
    return col, np.clip(f, 0, 1) * .5 - pore * .9 - ring * .12
def normal(H, st, wrap=True):
    bt = cv2.BORDER_WRAP if wrap else cv2.BORDER_REPLICATE; P = np.pad(H, 1, mode='wrap' if wrap else 'edge'); dx = (P[1:-1, 2:] - P[1:-1, :-2]) * st; dy = (P[2:, 1:-1] - P[:-2, 1:-1]) * st; l = np.sqrt(dx * dx + dy * dy + 1); return np.stack([1 / l, dy / l, -dx / l], -1) * .5 + .5   # BGR = z,y,x
def save(n, a, q): cv2.imwrite(f'{OUT}/{n}.webp', (np.clip(a, 0, 1) * 255 + .5).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, q])
half = lambda a: cv2.resize(a, (a.shape[1] // 2, a.shape[0] // 2), interpolation=cv2.INTER_AREA)
def floor(S=1024, rows=20):
    A, H = np.zeros((S, S, 3), np.float32), np.zeros((S, S), np.float32); e = np.linspace(0, S, rows + 1).round().astype(int); cols = [(0, hexc('#2a170c')), (.35, hexc('#4f2f1a')), (.62, hexc('#74492a')), (1, hexc('#93653f'))]
    for r in range(rows):
        h = e[r + 1] - e[r]; x = R.randint(S); x0 = x
        while x < x0 + S:
            L = int(R.uniform(.25, .6) * S); L = min(L, x0 + S - x); L = L if x0 + S - x - L > .16 * S else x0 + S - x; c, b = board(h, L, cols, R.uniform(.6, 1.2), pk=.24); t = R.uniform(.78, 1.12); c = c * t * np.array([R.uniform(.9, 1.04), 1, 1], np.float32)
            y, z = np.mgrid[0:h, 0:L].astype(np.float32); ed = np.minimum(np.minimum(y, h - 1 - y), np.minimum(z, L - 1 - z) * .9); c *= (1 - .75 * np.exp(-ed * 1.3) - .18 * np.exp(-ed / 5))[..., None]; b = b * .45 - 1.9 * np.exp(-ed * .9) + R.uniform(-.1, .1)
            ix = (np.arange(L) + x) % S; A[e[r]:e[r + 1], ix] = c; H[e[r]:e[r + 1], ix] = b; x += L
    wear = np.clip(fbm(S, S, 3, 3, 5, .6, True) * 1.7 + .1, 0, 1)[..., None]; g = A.mean(-1, keepdims=True); A = lerp(A, lerp(A, g, .30) * 1.22 + .015, wear * .32)   # 닳아서 허옇게 뜬 곳
    st = np.clip(fbm(S, S, 5, 5, 4, .55, True) * 2.6 - .75, 0, 1)[..., None]; A *= 1 - .10 * st
    for _ in range(150): # 긁힌 자국
        x, y, a, l = R.rand() * S, R.rand() * S, R.normal(0, .5), R.uniform(12, 90); p = [(int(x), int(y)), (int(x + l * math.cos(a)), int(y + l * math.sin(a)))]; m = np.zeros((S, S), np.float32); cv2.line(m, *p, 1., 1, cv2.LINE_AA); k = R.uniform(.05, .16) * R.choice([-1, 1]); A += (m * k)[..., None] * A * 2.4; H -= m * .25
    save('floor', A, 80); lo = cv2.GaussianBlur(np.tile(A, (3, 3, 1)), (0, 0), 14)[S:2 * S, S:2 * S]; save('floor_s', half(lerp(A, lo, .34)), 80); save('floor_n', half(normal(H, .8)), 84); return A
def wood(W=1024, Hh=512):
    a, b = board(Hh, W, [(0, hexc('#5e5248')), (.35, hexc('#94836f')), (.65, hexc('#b8a68e')), (1, hexc('#d8c8b0'))], 1., True); sc = np.clip(fbm(Hh, W, 4, 6, 5, .6, True) * 2 - .5, 0, 1)[..., None]; a = lerp(a, a * 1.16 + .02, sc * .6)
    for _ in range(60): x, y, an, l = R.rand() * W, R.rand() * Hh, R.normal(0, .25), R.uniform(8, 60); m = np.zeros((Hh, W), np.float32); cv2.line(m, (int(x), int(y)), (int(x + l * math.cos(an)), int(y + l * math.sin(an))), 1., 1, cv2.LINE_AA); a += (m * R.uniform(-.10, .07))[..., None]; b -= m * .15
    lin = lambda x: np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4); m = lin(np.clip(a, 0, 1)).mean((0, 1)); a = half(a); save('wood', a, 82); save('wood_n', half(normal(b, 1.6)), 82); print('나무 평균(선형 RGB)', m[::-1].round(4).tolist())
# ---------- 의자 한 장 (1024×512). 칸 자리는 room.js 의 CELL 과 같음 ----------
CELL = dict(back=(0, 0, 400, 480), rear=(400, 0, 300, 360), seat=(700, 0, 324, 298), strip=(0, 484, 1024, 28), wood=(700, 302, 324, 178), frame=(400, 364, 296, 116))
def leather(h, w, seed=0):
    n = fbm(h, w, h / 40, w / 40, 4, .55); pts = R.rand(int(h * w / 26), 2) * (h, w); lab = np.zeros((h, w), np.uint8); lab[pts[:, 0].astype(int), pts[:, 1].astype(int)] = 255; d = cv2.distanceTransform(255 - lab, cv2.DIST_L2, 3); d = np.minimum(d / 3.2, 1)   # 자잘한 가죽 주름
    return n, -d
def tuft(h, w, wm, hm, nx=4, ny=4, y0=.10, y1=.80):   # 단추로 눌러 박은 마름모 누빔: 높이(m)와 단추 자리
    y, x = np.mgrid[0:h, 0:w].astype(np.float32); X, Y = (x / w - .5) * wm, (1 - y / h) * hm; B = []; sx, sy = wm * .80 / (nx - .5), hm * (y1 - y0) / (ny - 1)
    for j in range(ny):
        k = nx if j % 2 == 0 else nx - 1
        for i in range(k): B.append(((i - (k - 1) / 2) * sx, hm * (y0 + (y1 - y0) * j / (ny - 1))))
    Z = np.full((h, w), .0, np.float32); dm = np.full((h, w), 9., np.float32)
    for bx, by in B: q = np.hypot(X - bx, Y - by); dm = np.minimum(dm, q)
    Z -= .020 * np.exp(-(dm / .020) ** 1.1)
    cr = np.full((h, w), 9., np.float32)
    for bx, by in B:   # 마름모 주름: 대각선으로 이웃한 단추끼리
        for cx, cy in B:
            if 0 < cy - by < sy * 1.2 and abs(abs(cx - bx) - sx / 2) < sx * .1:
                ux, uy = cx - bx, cy - by; L = math.hypot(ux, uy); t = np.clip(((X - bx) * ux + (Y - by) * uy) / L ** 2, 0, 1); cr = np.minimum(cr, np.hypot(X - bx - ux * t, Y - by - uy * t))
        if by > hm * y1 - .01: t = np.clip(Y - by, 0, .16); cr = np.minimum(cr, np.hypot(X - bx, Y - by - t) + t * .02)
        if by < hm * y0 + .01: t = np.clip(by - Y, 0, .10); cr = np.minimum(cr, np.hypot(X - bx, Y - by + t) + t * .02)
    Z -= .009 * np.exp(-(cr / .011) ** 1.2); return Z, dm, X, Y
def chair():
    W, H = 1024, 512; A = np.zeros((H, W, 3), np.float32); N = np.zeros((H, W, 3), np.float32) + np.array([1, .5, .5], np.float32); base = hexc('#4a2220')
    def put(cell, col, Z, px):  # Z: 높이(화소 단위로 바꾼 것)
        x, y, w, h = CELL[cell]; A[y:y + h, x:x + w] = col; N[y:y + h, x:x + w] = normal(Z * px, .5, False)
    def finish(Z, n, d, px, k=1.):  # 색: 골은 어둡고 도드라진 곳은 닳아서 밝게
        big = cv2.GaussianBlur(Z, (0, 0), .016 * px); cav = np.clip((big - Z) * 230, -.6, 1); c = base * (1 + .10 * n[..., None]); c = c * (1 - .62 * np.clip(cav, 0, 1))[..., None]; hi = np.clip(-cav * 1.5, 0, 1) * np.clip(.5 + n, 0, 1); c = lerp(c, hexc('#7a4638'), (hi * .42 * k)[..., None]); return c * (1 + .06 * d)[..., None]
    x, y, w, h = CELL['back']; px = w / .5; Z, dm, X, Y = tuft(h, w, .5, .6); n, d = leather(h, w); eg = np.minimum(.25 - abs(X), np.minimum(Y, .6 - Y)); Z -= .010 * np.exp(-(eg / .016) ** 2); c = finish(Z, n, d, px); b = np.clip((.0072 - dm) / .0012, 0, 1); c = lerp(c, base * .72, b[..., None]); Z = Z + b * .016 * np.sqrt(np.clip(1 - (dm / .0074) ** 2, 0, 1)); put('back', c, Z + d * .00022 + n * .0012, px)
    x, y, w, h = CELL['rear']; px = w / .5; yy, xx = np.mgrid[0:h, 0:w].astype(np.float32); X, Y = (xx / w - .5) * .5, (1 - yy / h) * .6; n, d = leather(h, w); eg = np.minimum(.25 - abs(X), np.minimum(Y, .6 - Y)); Z = -.004 * np.exp(-((eg - .030) / .0035) ** 2) + noise(h, w, 4, 3) * .0018; c = finish(Z, n, d, px, .5)
    # 놋쇠 못 장식: 테두리를 따라
    per = []; r = .030; s = .0165
    for t in np.arange(-.25 + r + .05, .25 - r - .049, s): per += [(t, .6 - r), (t, r)]
    for t in np.arange(r + .05, .6 - r - .049, s): per += [(-.25 + r, t), (.25 - r, t)]
    for cx, cy, a0 in ((.25 - r - .05, .6 - r - .05, 0), (-.25 + r + .05, .6 - r - .05, 90), (-.25 + r + .05, r + .05, 180), (.25 - r - .05, r + .05, 270)): per += [(cx + .05 * math.cos(math.radians(a0 + q)), cy + .05 * math.sin(math.radians(a0 + q))) for q in (18, 45, 72)]
    dm = np.full((h, w), 9., np.float32)
    for bx, by in per: dm = np.minimum(dm, np.hypot(X - bx, Y - by))
    b = np.clip((.0056 - dm) / .0016, 0, 1); c = lerp(c * (1 - .45 * np.exp(-(dm / .008) ** 2))[..., None], hexc('#a37a3a'), b[..., None]); Z += b * .004; put('rear', c, Z + d * .00022 + n * .001, px)
    x, y, w, h = CELL['seat']; px = w / .5; yy, xx = np.mgrid[0:h, 0:w].astype(np.float32); X, Y = (xx / w - .5) * .5, (yy / h - .5) * .46; n, d = leather(h, w); eg = np.minimum(.25 - abs(X), .23 - abs(Y)); Z = -.006 * np.exp(-((eg - .028) / .0045) ** 2) + noise(h, w, 4, 5) * .003 + np.abs(fbm(h, w, 6, 9, 3)) * .003; c = finish(Z, n, d, px, 1.2); c = lerp(c, hexc('#7a4638') * 1.02, (np.exp(-((X / .16) ** 2 + (Y / .13) ** 2)) * .20 * np.clip(.6 + n, 0, 1))[..., None]); put('seat', c, Z + d * .00022, px)
    x, y, w, h = CELL['strip']; n, d = leather(h, w); yy = np.mgrid[0:h, 0:w][0].astype(np.float32) / h; Z = -.004 * np.exp(-((yy - .5) / .09) ** 2) + noise(h, w, 2, 40) * .0012; put('strip', finish(Z, n, d, 640, .6) * .92, Z + d * .0002, 640)
    dk = [(0, hexc('#160b06')), (.4, hexc('#321a0e')), (.7, hexc('#4a2816')), (1, hexc('#633a22'))]
    for k in ('wood', 'frame'): x, y, w, h = CELL[k]; c, b = board(h, w, dk, .8); put(k, c, b * .0012, 640)
    save('chair', A, 84); save('chair_s', half(A), 84); save('chair_n', N, 86)
if __name__ == '__main__': floor(); wood(); chair()
