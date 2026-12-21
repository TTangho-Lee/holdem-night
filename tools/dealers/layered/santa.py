# 산타 모자 (모양은 손으로 정한 틀, 색은 사진에서): 머리 둘레를 감싼 흰 털 띠 + 한쪽으로 늘어진 빨간 원뿔 + 방울
# python3 santa.py <n> → d<n>/acc.npz, d<n>/tex_acc.png    설정 d<n>/acc.json {"tip": [x, dy, dz], "band_y": 눈 위 cm, "tilt": cm}
import sys, json, numpy as np, cv2
sys.argv = sys.argv[:2]
exec(open('/home/user/ly/hairbase.py').read())
cz = hc[2]
cfg = {'tip': [13.0, -1.0, -2.0], 'band_y': 4.2, 'band_h': 4.5, 'tilt': 2.0, 'fur': 1.3, 'cone_h': 13.0}
try: cfg.update(json.load(open(f'{D}/acc.json')))
except FileNotFoundError: pass
# 색: 얼굴 사진 장식 칸에서 빨강/흰색
pix = fimg[fcls == 5].astype(float)
hsv = cv2.cvtColor(pix.astype(np.uint8)[None], cv2.COLOR_BGR2HSV)[0].astype(float)
white = np.median(pix[(hsv[:, 1] < 60) & (hsv[:, 2] > 150)], 0) if ((hsv[:, 1] < 60) & (hsv[:, 2] > 150)).sum() > 50 else np.array([235, 235, 235])
red = np.median(pix[hsv[:, 1] > 120], 0) if (hsv[:, 1] > 120).sum() > 50 else np.array([30, 30, 180])
print('흰', white.round(), '빨강', red.round())
NPH = 48; PH = np.linspace(0, 2 * np.pi, NPH + 1)
def head_r(y, ph):
    o = np.stack([np.zeros_like(ph), np.full_like(ph, y), np.full_like(ph, cz)], 1); d = np.stack([np.sin(ph), 0 * ph, np.cos(ph)], 1)
    loc, ri, _ = headm.ray.intersects_location(o, d, multiple_hits=False)
    r = np.full(len(ph), 8.0); r[ri] = np.linalg.norm(loc - o[ri], axis=1); return r
Ps, UVs, Is = [], [], []
def grid(Pg, u0, u1, v0, v1):
    nr, nc = Pg.shape[:2]; base = sum(len(p) for p in Ps)
    uu, vv = np.meshgrid(np.linspace(u0, u1, nc), np.linspace(v0, v1, nr))
    idx = np.arange(nr * nc).reshape(nr, nc) + base
    a, b, c, d = idx[:-1, :-1], idx[:-1, 1:], idx[1:, :-1], idx[1:, 1:]
    Is.append(np.concatenate([np.stack([a, b, c], -1).reshape(-1, 3), np.stack([b, d, c], -1).reshape(-1, 3)]))
    Ps.append(Pg.reshape(-1, 3)); UVs.append(np.stack([uu, vv], -1).reshape(-1, 2))
# 털 띠: 아래 끝 높이 = 눈 + band_y (뒤쪽은 tilt 만큼 높게)
yb = eye_y + cfg['band_y'] + cfg['tilt'] * (1 - np.cos(PH)) / 2
T_ = np.linspace(0, 1, 9)
band = []
for t in T_:
    y = yb + t * cfg['band_h']
    r = np.array([head_r(yy, np.array([p]))[0] for yy, p in zip(y, PH)]) + 0.6 + cfg['fur'] * np.sin(np.pi * t) + 0.4
    band.append(np.stack([np.sin(PH) * r, y, cz + np.cos(PH) * r], 1))
band = np.array(band)
grid(band, 0.52, 0.98, 0.02, 0.48)  # 흰 칸
# 원뿔: 띠 위 고리에서 끝(tip)까지 휘어진 축
top_ring = band[-3] * np.array([1.0, 1, 1]) + 0; c0 = top_ring.mean(0); top_ring = c0 + (top_ring - c0) * 1.06; r0 = np.linalg.norm(top_ring - c0, axis=1)
tip = np.array([cfg['tip'][0], c0[1] + cfg['tip'][1], cz + cfg['tip'][2]])
ctrl = c0 + np.array([0, cfg['cone_h'], -1.0])
S = np.linspace(0, 1, 22)
cone = []
for s in S:
    c = (1 - s) ** 2 * c0 + 2 * (1 - s) * s * ctrl + s * s * tip
    tg = 2 * (1 - s) * (ctrl - c0) + 2 * s * (tip - ctrl); tg /= np.linalg.norm(tg)
    # 고리 평면: 처음엔 띠 고리와 같게(수평), 점점 축에 수직으로
    e1 = np.array([1.0, 0, 0]); e1 -= tg * (e1 @ tg); e1 /= np.linalg.norm(e1); e2 = np.cross(tg, e1)
    sc = (1 - s) ** 1.1 * 0.97 + 0.03
    if s < 1e-6: ring = top_ring - np.array([0, 0.2, 0])
    else:
        rr = r0 * sc; ring = c + (np.outer(np.sin(PH), e1) + np.outer(np.cos(PH), e2) * -1) * 0 + np.outer(rr * np.sin(PH), np.array([1.0, 0, 0]) * 0)
        # 띠 고리 모양을 축 둘레로 옮기고 줄임
        loc2 = top_ring - c0; ring = c + (loc2 @ np.stack([np.array([1.0, 0, 0]), np.array([0, 0, 1.0])], 1)) @ np.stack([e1, -e2]) * sc
    cone.append(ring)
cone = np.array(cone)
grid(cone, 0.02, 0.48, 0.02, 0.98)  # 빨간 칸
# 방울
pc = tip + (tip - ctrl) / np.linalg.norm(tip - ctrl) * 1.5; rp = float(cfg.get("pom", 2.7))
th = np.linspace(0, np.pi, 12)[:, None]; ph = PH[None]
sph = np.stack([np.sin(th) * np.sin(ph), np.cos(th) + 0 * ph, np.sin(th) * np.cos(ph)], -1) * rp + pc
grid(sph, 0.52, 0.98, 0.52, 0.98)
P = np.concatenate(Ps); UV = np.concatenate(UVs); I = np.concatenate(Is)
# 텍스처: 빨강(왼쪽 절반, 천 결) / 흰 털(오른쪽)
R_ = 512; tex = np.zeros((R_, R_, 3), np.float32)
rng_ = np.random.default_rng(1)
nz = cv2.GaussianBlur(rng_.random((R_, R_)).astype(np.float32), (0, 0), 1.2); nz = (nz - nz.mean()) / nz.std()
tex[:, :R_ // 2] = red * (1 + 0.05 * nz[:, :R_ // 2, None])
fz = cv2.GaussianBlur(rng_.random((R_, R_)).astype(np.float32), (0, 0), 0.8); fz = (fz - fz.mean()) / fz.std()
tex[:, R_ // 2:] = white * (0.93 + 0.07 * fz[:, R_ // 2:, None])
cv2.imwrite(f'{D}/tex_acc_hat.png', np.clip(tex, 0, 255).astype(np.uint8))
np.savez(f'{D}/acc_hat.npz', P=P, I=I, UV=UV)
print('산타 모자 점', len(P), '삼각형', len(I))
